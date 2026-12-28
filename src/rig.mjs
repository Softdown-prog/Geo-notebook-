import * as q from './rational.mjs'
import {vector,format3,add3,sub3,scale3,dot3,det3} from './geometry3d.mjs'
import {readMesh,meshVolume} from './mesh3d.mjs'
import {smoothDirections} from './smooth.mjs'

const zero=q.parse('0'),one=q.parse('1'),two=q.parse('2')
const check=q.requireInput
const axes=[0,1,2]
const identity=()=>axes.map(i=>axes.map(j=>i===j?one:zero))
const eq=(a,b)=>q.compare(a,b)===0
const lerp=(a,b,t)=>q.add(a,q.mul(q.sub(b,a),t))
const mv=(m,v)=>m.map(row=>dot3(row,v))
const mm=(a,b)=>a.map(row=>axes.map(i=>dot3(row,b.map(r=>r[i]))))
const transpose=m=>axes.map(i=>m.map(r=>r[i]))
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max

function axis(value){
  const k=['x','y','z'].indexOf(value)
  check(k>=0,'invalid_arc_axis');return k
}
function parameter(v){
  const x=q.parse(v)
  check(q.compare(x,q.parse('-4'))>=0&&q.compare(x,q.parse('4'))<=0,'arc_parameter_out_of_range')
  return x
}
function fraction(v){
  const x=q.parse(v)
  check(q.compare(x,zero)>=0&&q.compare(x,one)<=0,'invalid_arc_time')
  return x
}
function rotation(k,u){
  const u2=q.mul(u,u),d=q.add(one,u2)
  const c=q.div(q.sub(one,u2),d),s=q.div(q.mul(two,u),d)
  const r=identity(),i=(k+1)%3,j=(k+2)%3
  r[i][i]=r[j][j]=c;r[i][j]=q.sub(zero,s);r[j][i]=s
  return r
}
function matrix4(r,p){
  return [...r.map((row,i)=>[...row,p[i]].map(q.format)),['0','0','0','1']]
}

function readRotation(rows){
  check(Array.isArray(rows)&&rows.length===3,'invalid_bind_rotation')
  const m=Array.from(rows,vector)
  check(m.every((row,i)=>m.every((other,j)=>eq(dot3(row,other),i===j?one:zero)))
    &&eq(det3(...m),one),'invalid_bind_rotation')
  return m
}

export function bindingMatrices(rig){
  return rig.bindings.map(({R,p,inverse},i)=>({name:rig.bones[i].name,
    bind:matrix4(R,p),inverseBind:matrix4(inverse,scale3(mv(inverse,p),q.parse('-1')))}))
}

export function readRig(input){
  check(input&&Array.isArray(input.bones)&&integer(input.bones.length,1,64)
    &&Array.isArray(input.keys)&&integer(input.keys.length,1,32)
    &&integer(input.steps,1,32),'invalid_rig')
  check((input.keys.length-1)*input.steps+1<=256,'too_many_rig_frames')
  const names=new Set(),bind=[],bindings=[]
  const bones=Array.from(input.bones,(b,i)=>{
    check(b&&typeof b.name==='string'&&b.name.length>0&&b.name.length<=128&&!names.has(b.name),'invalid_bone_name')
    names.add(b.name)
    check(i===0?b.parent==null:integer(b.parent,0,i-1),'invalid_bone_parent')
    const offset=vector(b.offset)
    const k=b.axis===undefined?null:axis(b.axis)
    const lo=k===null?zero:parameter(b.min),hi=k===null?zero:parameter(b.max)
    check(q.compare(lo,zero)<=0&&q.compare(hi,zero)>=0,'bind_outside_joint_limits')
    const rest=b.bindRotation===undefined?identity():readRotation(b.bindRotation)
    const parent=i===0?null:bindings[b.parent]
    const R=parent?mm(parent.R,rest):rest
    const p=parent?add3(parent.p,mv(parent.R,offset)):offset
    bind.push(p);bindings.push({R,p,inverse:transpose(R)})
    return {name:b.name,parent:b.parent??null,offset,k,lo,hi,rest}
  })
  const keys=Array.from(input.keys,key=>{
    check(key&&Array.isArray(key.angles)&&key.angles.length===bones.length,'invalid_rig_key')
    const angles=Array.from(key.angles,(v,i)=>{
      const x=parameter(v),b=bones[i]
      check(q.compare(x,b.lo)>=0&&q.compare(x,b.hi)<=0,'rig_joint_limit')
      return x
    })
    return {angles,root:vector(key.root)}
  })
  return {bones,bind,bindings,keys,steps:input.steps}
}

export function readSkin(part,boneCount){
  check(part&&part.mesh&&part.mesh.cornerNormals===undefined,'skinning_requires_geometric_normals')
  const mesh=readMesh(part.mesh)
  check(Array.isArray(part.weights)&&part.weights.length===mesh.vertices.length,'invalid_skin_weights')
  const weights=Array.from(part.weights,row=>{
    check(Array.isArray(row)&&integer(row.length,1,4),'invalid_skin_influences')
    const seen=new Set();let sum=zero
    const r=Array.from(row,pair=>{
      check(Array.isArray(pair)&&pair.length===2&&integer(pair[0],0,boneCount-1)&&!seen.has(pair[0]),'invalid_weight_bone')
      const w=q.parse(pair[1])
      check(w.n>0n,'nonpositive_skin_weight')
      seen.add(pair[0]);sum=q.add(sum,w)
      return {bone:pair[0],w}
    })
    check(eq(sum,one),'skin_weights_not_one')
    return r
  })
  check(part.smooth===undefined||typeof part.smooth==='boolean','invalid_smooth_flag')
  return {...mesh,weights,smooth:part.smooth===true}
}

// An endpoint at a key appears only once in the sample list.
export function rigFrames(rig){
  const frames=[]
  if(rig.keys.length===1)return [{segment:0,t:'0'}]
  for(let i=0;i+1<rig.keys.length;i++)for(let j=0;j<rig.steps;j++){
    frames.push({segment:i,t:q.format(q.div(q.parse(String(j)),q.parse(String(rig.steps))))})
  }
  frames.push({segment:rig.keys.length-2,t:'1'})
  return frames
}

export function bonePose(rig,frame){
  check(frame&&integer(frame.segment,0,Math.max(0,rig.keys.length-2)),'invalid_rig_segment')
  const t=fraction(frame.t)
  const a=rig.keys[frame.segment],b=rig.keys[frame.segment+1]??a
  const root=a.root.map((x,i)=>lerp(x,b.root[i],t)),world=[]
  for(const [i,bone] of rig.bones.entries()){
    const u=lerp(a.angles[i],b.angles[i],t)
    const R=mm(bone.rest,bone.k===null?identity():rotation(bone.k,u))
    if(bone.parent===null)world.push({R,p:add3(root,bone.offset)})
    else{
      const parent=world[bone.parent]
      world.push({R:mm(parent.R,R),p:add3(parent.p,mv(parent.R,bone.offset))})
    }
  }
  return world
}

export function skinMesh(rig,skin,world){
  // G_i B_i^-1, with an orthogonal (possibly oriented) bind frame.
  const vertices=skin.vertices.map((p,i)=>{
    let v=[zero,zero,zero]
    for(const {bone,w} of skin.weights[i]){
      const g=world[bone]
      v=add3(v,scale3(add3(g.p,mv(g.R,mv(rig.bindings[bone].inverse,sub3(p,rig.bind[bone])))),w))
    }
    const result=format3(v)
    // Keep downstream rational parsing and checkpoint contracts valid.
    result.forEach(q.parse)
    return result
  })
  const mesh={vertices,faces:skin.faces}
  if(skin.smooth){
    const parsed=readMesh(mesh);meshVolume(parsed,[])
    mesh.smoothNormals=smoothDirections(parsed)
  }
  return mesh
}

export function registerRig(rules){
  rules.set('boneBindings',['orthogonal_bind_and_inverse',[readRig],(rig,steps)=>{
    steps.push({bones:rig.bones.length})
    return bindingMatrices(rig)
  }])
  rules.set('arcRotation4',['rational_circle_arc',[axis,parameter,parameter,fraction],(k,a,b,t,steps)=>{
    const u=lerp(a,b,t)
    steps.push({parameter:q.format(u),time:q.format(t)})
    return matrix4(rotation(k,u),[zero,zero,zero])
  }])
  rules.set('skinFrame',['hierarchical_weighted_skin',[readRig,x=>x,x=>x],(rig,part,frame,steps)=>{
    const skin=readSkin(part,rig.bones.length),world=bonePose(rig,frame)
    steps.push({bones:rig.bones.length,vertices:skin.vertices.length,frame})
    return skinMesh(rig,skin,world)
  }])
}
