import {verify} from '../verify.mjs'
import {prepareSurface,readSurface,tree,overlaps,conflict} from '../surface.mjs'
import {sub3,cross3,dot3} from '../geometry3d.mjs'
import * as q from '../rational.mjs'

export function checked(op,...args){
  const r=verify({version:1,op,args})
  if(r.status!=='verified')throw new RangeError(r.diagnostic)
  return r.result
}

// Parent indices must precede children. A pose supplies local-to-parent matrices.
export function worldMatrices(job,pose){
  const world=[]
  for(const [id,part] of job.parts.entries()){
    const local=job.poses[pose][id]
    world.push(part.parent==null?local:checked('compose4',world[part.parent],local))
  }
  return world
}
export function prepare(job,pose){
  const world=worldMatrices(job,pose)
  return prepareMeshes(job.parts,(part,id)=>checked('transformMesh3',world[id],part.mesh))
}
export function prepareMeshes(meshes,convert=x=>x){
  const all=[],parts=[]
  let offset=0
  for(const [id,raw] of meshes.entries()){
    const mesh=readSurface(convert(raw,id))
    const {result,triangles,normals}=prepareSurface(mesh,[])
    for(const t of triangles){
      t.ids=t.ids.map(i=>i+offset)
      t.part=id
      all.push(t)
    }
    parts.push({triangles,result,normals})
    offset+=mesh.vertices.length
  }
  return {parts,root:tree(all)}
}

// Even-odd test for complete containment without crossing surfaces.
// Retry rays on edge/vertex hits. Ambiguous cases require review.
function inside(point,triangles){
  for(const d of [['1','0','0'],['0','1','0'],['0','0','1'],['1','7','13'],['13','-3','5']]){
    const ray=d.map(q.parse)
    let hits=0,ambiguous=false
    for(const t of triangles){
      const den=dot3(ray,t.n),num=dot3(sub3(t.p[0],point),t.n)
      if(!den.n){
        if(!num.n){ambiguous=true;break}
        continue
      }
      if(!num.n||(den.n<0n)!==(num.n<0n))continue
      const sides=t.p.map((v,i)=>dot3(cross3(sub3(v,point),sub3(t.p[(i+1)%3],point)),ray).n)
      if(sides.some(x=>x<0n)&&sides.some(x=>x>0n))continue
      if(sides.includes(0n)){ambiguous=true;break}
      hits++
    }
    if(!ambiguous)return hits%2===1
  }
  return null
}

export function processBlock({parts,root},{part,start,end}){
  const source=parts[part],contacts=new Map(),uncertain=[]
  let pairs=0
  for(let i=start;i<end;i++){
    const a=source.triangles[i],stack=[root]
    while(stack.length){
      const node=stack.pop()
      if(!overlaps(a,node))continue
      if(!node.items){stack.push(node.right,node.left);continue}
      for(const b of node.items){
        if(b.part<part||(b.part===part&&b.index<=i)||contacts.has(b.part)||!overlaps(a,b))continue
        if(++pairs>100000)return {pairs:pairs-1,contacts:[...contacts.values()],partial:true,uncertain}
        if(conflict(a,b))contacts.set(b.part,{parts:[part,b.part],faces:[i,b.index],
          kind:part===b.part?'self_intersection':'surface_contact'})
      }
    }
  }
  if(start===0)for(const [other,target] of parts.entries()){
    if(other===part)continue
    const p=source.triangles[0].p[0]
    const {min,max}=target.result.bounds
    if(p.some((x,i)=>q.compare(x,q.parse(min[i]))<=0||q.compare(x,q.parse(max[i]))>=0))continue
    const state=inside(p,target.triangles)
    if(state===null)uncertain.push(other)
    else if(state&&!contacts.has(other))contacts.set(other,{parts:[part,other],kind:'inside_sample'})
  }
  return {pairs,contacts:[...contacts.values()],partial:false,uncertain,
    ...(start===0?{orientation:source.result.orientation,nonUnit:source.normals.nonUnit}:{})}
}
