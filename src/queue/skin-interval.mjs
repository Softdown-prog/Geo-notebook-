// Outward rounded dyadic interval arithmetic for continuous skinning.
// Every integer endpoint is in units of 2^-40. No floating-point bounds.
import * as q from '../rational.mjs'
import {sub3,scale3,add3,dot3,cross3} from '../geometry3d.mjs'
import {bonePose} from '../rig.mjs'

const Q=1n<<40n,zero=q.parse('0'),one=q.parse('1'),two=q.parse('2')
const axes=[0,1,2],Z=[0n,0n],O=[Q,Q]
const floor=(n,d)=>n/d-(n<0n&&n%d!==0n?1n:0n)
const ceil=(n,d)=>-floor(-n,d)
const min=a=>a.reduce((x,y)=>x<y?x:y)
const max=a=>a.reduce((x,y)=>x>y?x:y)
const bound=x=>[floor(x.n*Q,x.d),ceil(x.n*Q,x.d)]
const hull=(a,b)=>[min([a[0],b[0]]),max([a[1],b[1]])]
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]]
const neg=a=>[-a[1],-a[0]]
const sub=(a,b)=>add(a,neg(b))
function mul(a,b){
  if(a[0]===0n&&a[1]===0n||b[0]===0n&&b[1]===0n)return Z
  const p=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]]
  return [floor(min(p),Q),ceil(max(p),Q)]
}
const dot=(a,b)=>a.reduce((s,x,i)=>add(s,mul(x,b[i])),Z)
const mv=(m,v)=>m.map(row=>dot(row,v))
const mm=(a,b)=>a.map(row=>axes.map(i=>dot(row,b.map(r=>r[i]))))
const plus=(a,b)=>a.map((x,i)=>add(x,b[i]))
const cross=(a,b)=>axes.map(i=>sub(mul(a[(i+1)%3],b[(i+2)%3]),mul(a[(i+2)%3],b[(i+1)%3])))
const identity=()=>axes.map(i=>axes.map(j=>i===j?O:Z))
const excluded=x=>x[0]>0n||x[1]<0n
const lerp=(a,b,t)=>q.add(a,q.mul(q.sub(b,a),t))
const midpoint=(a,b)=>q.div(q.add(a,b),two)
const sameRow=(a,b)=>a.length===b.length&&a.every(x=>b.some(y=>x.bone===y.bone&&q.compare(x.w,y.w)===0))

// Exact extrema of cos(u) and sin(u) on a closed rational parameter range.
function localRotation(k,a,b){
  const R=identity()
  if(k===null)return R
  const [lo,hi]=[a,b].sort(q.compare)
  const candidates=[lo,hi,...['-1','0','1'].map(q.parse).filter(x=>q.compare(lo,x)<=0&&q.compare(x,hi)<=0)]
  const values=candidates.map(u=>{
    const u2=q.mul(u,u),den=q.add(one,u2)
    return [bound(q.div(q.sub(one,u2),den)),bound(q.div(q.mul(two,u),den))]
  })
  const c=values.map(v=>v[0]).reduce(hull),s=values.map(v=>v[1]).reduce(hull)
  const i=(k+1)%3,j=(k+2)%3
  R[i][i]=R[j][j]=c;R[i][j]=neg(s);R[j][i]=s
  return R
}
function timeRange(frames,index){
  const a=frames[index],b=frames[index+1]
  return {segment:a.segment,lo:q.parse(a.t),hi:q.parse(b.segment===a.segment?b.t:'1')}
}
export function prepareSkinInterval(compiled,frames,index){
  const {rig,skins}=compiled,{segment,lo,hi}=timeRange(frames,index)
  const a=rig.keys[segment],b=rig.keys[segment+1]??a
  const rest=rig.bones.map((bone,i)=>({R:bone.rest.map(r=>r.map(bound)),offset:bone.offset.map(bound),
    inverse:rig.bindings[i].inverse.map(r=>r.map(bound)),origin:rig.bind[i].map(bound)}))
  const first=skins[0].weights[0]
  const uniform=skins.every(s=>s.weights.every(row=>sameRow(first,row)))
  const nodes=new Map()
  function node(l,h){
    const key=q.format(l)+':'+q.format(h)
    if(nodes.has(key))return nodes.get(key)
    const world=[]
    for(const [i,bone] of rig.bones.entries()){
      const r=rest[i],R=mm(r.R,localRotation(bone.k,lerp(a.angles[i],b.angles[i],l),lerp(a.angles[i],b.angles[i],h)))
      // Common root translation cancels in every edge (weights sum to one).
      const parent=bone.parent===null?null:world[bone.parent]
      world.push(parent?{R:mm(parent.R,R),p:plus(parent.p,mv(parent.R,r.offset))}:{R,p:r.offset})
    }
    const matrices=world.map((g,i)=>{
      const R=mm(g.R,rest[i].inverse)
      return {R,p:plus(g.p,mv(R,rest[i].origin).map(neg))}
    })
    const mid=midpoint(l,h)
    const n={l,h,mid,matrices}
    if(uniform){
      const M=axes.map(i=>axes.map(j=>first.reduce((s,{bone,w})=>add(s,mul(bound(w),matrices[bone].R[i][j])),Z)))
      n.positive=dot(M[0],cross(M[1],M[2]))[0]>0n
    }
    nodes.set(key,n);return n
  }
  return {rig,skins,segment,lo,hi,uniform,node}
}
function edgeData(skin,a,b){
  return relativeData(skin,a,skin,b)
}
export function relativeData(first,a,second,b){
  const v=new Map()
  for(const [skin,i,sign] of [[first,a,-1],[second,b,1]])for(const {bone,w} of skin.weights[i]){
    const weight=sign===1?w:q.sub(zero,w)
    const e=v.get(bone)??{w:zero,p:[zero,zero,zero]}
    e.w=q.add(e.w,weight);e.p=add3(e.p,scale3(skin.vertices[i],weight));v.set(bone,e)
  }
  return [...v].map(([bone,{w,p}])=>({bone,w:bound(w),p:p.map(bound)}))
}
export function edgeBounds(data,node){
  let result=[Z,Z,Z]
  for(const {bone,w,p} of data){
    const m=node.matrices[bone]
    result=plus(result,plus(mv(m.R,p),m.p.map(x=>mul(x,w))))
  }
  return result
}
export function vertexBounds(ctx,part,id,node){
  node.positions??=new Map()
  const key=part+':'+id
  if(node.positions.has(key))return node.positions.get(key)
  const skin=ctx.skins[part]
  const p=edgeBounds(skin.weights[id].map(({bone,w})=>({bone,w:bound(w),p:scale3(skin.vertices[id],w).map(bound)})),node)
  node.positions.set(key,p);return p
}
export const intervalMath={bound,add,sub,cross,dot,excluded,midpoint}
export function exactVertex(ctx,skin,id,node){
  node.world??=bonePose(ctx.rig,{segment:ctx.segment,t:q.format(node.mid)})
  let p=[zero,zero,zero]
  for(const {bone,w} of skin.weights[id]){
    const g=node.world[bone],bind=ctx.rig.bindings[bone]
    const local=bind.inverse.map(r=>dot3(r,sub3(skin.vertices[id],bind.p)))
    p=add3(p,scale3(add3(g.p,g.R.map(r=>dot3(r,local))),w))
  }
  return p
}
function degenerate(ctx,skin,face,node){
  const [a,b,c]=face.map(id=>exactVertex(ctx,skin,id,node))
  return cross3(sub3(b,a),sub3(c,a)).every(x=>!x.n)
}

// Depth and visit budgets are per task, independent of worker order.
// The common affine determinant certifies global injectivity only in the
// uniform-weight case. Area certificates alone never claim this.
export function processSkinInterval(ctx,{part,start,end}){
  const skin=ctx.skins[part],maxDepth=5,maxVisits=32768
  let visits=0,certified=0,unresolved=0,affine=ctx.uniform
  const witnesses=[]
  for(let f=start;f<end;f++){
    const ids=skin.faces[f],rows=ids.map(i=>skin.weights[i])
    if(!ctx.uniform&&rows.every(r=>r.length===1&&r[0].bone===rows[0][0].bone)&&rows[0].length===1){
      certified++;continue
    }
    const e=edgeData(skin,ids[0],ids[1]),g=edgeData(skin,ids[0],ids[2])
    const stack=[[ctx.lo,ctx.hi,0]]
    let clear=true,allAffine=ctx.uniform
    while(stack.length){
      if(visits>=maxVisits){clear=false;allAffine=false;break}
      const [lo,hi,depth]=stack.pop(),n=ctx.node(lo,hi);visits++
      if(n.positive)continue
      if(!ctx.uniform&&cross(edgeBounds(e,n),edgeBounds(g,n)).some(excluded))continue
      if(degenerate(ctx,skin,ids,n)){
        witnesses.push({face:f,segment:ctx.segment,t:q.format(n.mid),kind:'zero_area'})
        clear=false;allAffine=false;break
      }
      if(depth===maxDepth){
        // Uniform weights may have indeterminate determinant yet a local
        // triangle can still be certified nondegenerate.
        allAffine=false
        if(!cross(edgeBounds(e,n),edgeBounds(g,n)).some(excluded))clear=false
        continue
      }
      stack.push([n.mid,hi,depth+1],[lo,n.mid,depth+1])
    }
    if(clear)certified++;else unresolved++
    affine&&=allAffine
    // A witness suffices to reject this block; don't accumulate an unbounded list.
    if(witnesses.length){unresolved+=end-f-1;break}
  }
  return {pairs:0,contacts:[],uncertain:[],partial:false,skin:{certified,unresolved,visits,affine,witnesses}}
}
