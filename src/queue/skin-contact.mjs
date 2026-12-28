// Conservative continuous surface contact certificates for the skinning queue.
import * as q from '../rational.mjs'
import {sub3,add3,scale3,dot3,cross3} from '../geometry3d.mjs'
import {conflict} from '../surface.mjs'
import {intervalMath as I,vertexBounds,relativeData,edgeBounds,exactVertex} from './skin-interval.mjs'

const axes=[0,1,2],zero=q.parse('0'),one=q.parse('1')
const min=a=>a.reduce((x,y)=>x<y?x:y)
const max=a=>a.reduce((x,y)=>x>y?x:y)
const cmp=(a,b)=>a<b?-1:a>b?1:0
const abs=x=>x.n<0n?q.sub(zero,x):x
const unit=axes.map(i=>axes.map(j=>i===j?one:zero))
function box(points){
  return {min:axes.map(k=>min(points.map(p=>p[k][0]))),max:axes.map(k=>max(points.map(p=>p[k][1])))}
}
const overlap=(a,b)=>axes.every(k=>a.min[k]<=b.max[k]&&b.min[k]<=a.max[k])
function bvh(items){
  const bounds={min:axes.map(k=>min(items.map(p=>p.min[k]))),max:axes.map(k=>max(items.map(p=>p.max[k])))}
  if(items.length<=8)return {...bounds,items}
  const k=axes.reduce((a,b)=>bounds.max[a]-bounds.min[a]>=bounds.max[b]-bounds.min[b]?a:b)
  items.sort((a,b)=>cmp(a.min[k]+a.max[k],b.min[k]+b.max[k])||a.part-b.part||a.face-b.face)
  const mid=Math.floor(items.length/2)
  return {...bounds,left:bvh(items.slice(0,mid)),right:bvh(items.slice(mid))}
}
const key=(p,i)=>p+':'+i
function geometry(ctx,face,node){
  node.exact??=new Map()
  const p=face.ids.map(id=>{
    const k=key(face.part,id)
    if(!node.exact.has(k))node.exact.set(k,exactVertex(ctx,ctx.skins[face.part],id,node))
    return node.exact.get(k)
  })
  const edges=p.map((v,i)=>sub3(p[(i+1)%3],v))
  return {p,edges,n:cross3(edges[0],sub3(p[2],p[0])),ids:face.ids.map(id=>key(face.part,id))}
}
function rawBox(ctx,face,node){
  return box(face.ids.map(id=>vertexBounds(ctx,face.part,id,node)))
}
function rootTree(ctx){
  if(ctx.contactTree)return ctx.contactTree
  const node=ctx.node(ctx.lo,ctx.hi)
  const parts=ctx.skins.map((s,part)=>s.faces.map((ids,face)=>{
    const data={ids,part,face}
    return {...data,...rawBox(ctx,data,node)}
  }))
  ctx.contactTree={parts,root:bvh(parts.flat())}
  return ctx.contactTree
}
function sameBone(ctx,a,b){
  const rows=[a,b].flatMap(f=>f.ids.map(id=>ctx.skins[f.part].weights[id]))
  return rows.every(r=>r.length===1&&r[0].bone===rows[0][0].bone)
}
function differences(ctx,a,b){
  // Difference q-p, with root translation and equal-weight terms cancelled.
  const data=new Map()
  return (p,i,r,j)=>{
    const id=key(p.part,p.ids[i])+'>'+key(r.part,r.ids[j])
    if(!data.has(id))data.set(id,relativeData(ctx.skins[p.part],p.ids[i],ctx.skins[r.part],r.ids[j]))
    return data.get(id)
  }
}
function projection(axis){
  // Positive scaling keeps signs and makes outward rounding independent
  // of very large/small exact midpoint normals.
  const size=axis.map(abs).reduce((a,b)=>q.compare(a,b)>=0?a:b)
  return size.n?axis.map(x=>q.div(x,size)):null
}
function candidates(a,b){
  const result=[...unit,a.n,b.n,...a.edges.flatMap(x=>b.edges.map(y=>cross3(x,y)))]
  // In-plane edge normals are required for coplanar triangles.
  result.push(...a.edges.map(e=>cross3(a.n,e)),...b.edges.map(e=>cross3(b.n,e)))
  return result
}
// If four signed rays admit a strict separator, their convex hull
// excludes the origin. Its closest point lies on a vertex, edge or
// triangular face. Enumerate affine projections as candidate normals;
// the subsequent exact sign and interval tests are the actual proof.
function* closestSeparators(rays){
  const r=rays.map(projection).filter(Boolean)
  yield* r
  for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){
    const d=sub3(r[j],r[i]),den=dot3(d,d)
    if(den.n)yield sub3(r[i],scale3(d,q.div(dot3(r[i],d),den)))
    for(let k=j+1;k<r.length;k++){
      const n=cross3(d,sub3(r[k],r[i])),den=dot3(n,n)
      if(den.n)yield scale3(n,q.div(dot3(n,r[i]),den))
    }
  }
}
function clearPair(ctx,a,b,A,B,node,diff){
  const shared=A.ids.filter(id=>B.ids.includes(id))
  const D=(f,i,g,j)=>edgeBounds(diff(f,i,g,j),node)
  if(shared.length===2){
    // Noncoplanar neighbors can meet only along their common edge.
    // Coplanar consistently wound faces with aligned normals are also safe.
    const n=I.cross(D(a,0,a,1),D(a,0,a,2))
    const m=I.cross(D(b,0,b,1),D(b,0,b,2))
    const other=B.ids.findIndex(id=>!shared.includes(id))
    return I.excluded(I.dot(n,D(a,0,b,other)))||I.dot(n,m)[0]>0n
  }
  const directions=candidates(A,B)
  if(shared.length===1){
    const i=A.ids.indexOf(shared[0]),j=B.ids.indexOf(shared[0])
    const aa=axes.filter(k=>k!==i),bb=axes.filter(k=>k!==j)
    // A moving plane through the exact shared vertex: fixed normal,
    // strict opposite halfspaces for all four remaining corners.
    const u=aa.map(k=>sub3(A.p[k],A.p[i])),v=bb.map(k=>sub3(B.p[k],B.p[j]))
    const norm=p=>projection(p)??unit[0]
    directions.unshift(sub3(add3(...v.map(norm)),add3(...u.map(norm))))
    function* allDirections(){yield* directions;yield* closestSeparators([...u.map(e=>scale3(e,q.parse('-1'))),...v])}
    for(const axis of allDirections()){
      const p=projection(axis);if(!p)continue
      const x=u.map(e=>dot3(e,p).n),y=v.map(e=>dot3(e,p).n)
      const sign=x.every(n=>n<0n)&&y.every(n=>n>0n)?1:x.every(n=>n>0n)&&y.every(n=>n<0n)?-1:0
      if(!sign)continue
      const ax=p.map(I.bound),left=aa.map(k=>I.dot(D(a,i,a,k),ax)),right=bb.map(k=>I.dot(D(b,j,b,k),ax))
      if(sign===1?left.every(z=>z[1]<0n)&&right.every(z=>z[0]>0n):left.every(z=>z[0]>0n)&&right.every(z=>z[1]<0n))return true
    }
    return false
  }
  // Strict separation along a fixed axis implies no touching,
  // including coplanar or isolated tangential contacts.
  for(const axis of directions){
    const p=projection(axis);if(!p)continue
    const x=A.p.map(v=>dot3(v,p)),y=B.p.map(v=>dot3(v,p))
    const xMin=x.slice().sort(q.compare)[0],xMax=x.slice().sort(q.compare)[2]
    const yMin=y.slice().sort(q.compare)[0],yMax=y.slice().sort(q.compare)[2]
    const sign=q.compare(xMax,yMin)<0?1:q.compare(yMax,xMin)<0?-1:0
    if(!sign)continue
    const ax=p.map(I.bound)
    // All nine vertex differences must retain their strict sign.
    if(axes.every(i=>axes.every(j=>{
      const z=I.dot(D(a,i,b,j),ax)
      return sign===1?z[0]>0n:z[1]<0n
    })))return true
  }
  return false
}
export function processSkinContacts(ctx,{part,start,end},area){
  // The old common affine certificate already preserves every incidence.
  if(area.affine)return {pairs:0,certified:0,unresolved:0,visits:0,partial:false,witnesses:[],commonAffine:true,stoppedOnWitness:false}
  const {parts,root}=rootTree(ctx)
  let pairs=0,certified=0,unresolved=0,visits=0,comparisons=0,partial=false
  const witnesses=[]
  function inspect(a,b){
    if(sameBone(ctx,a,b))return 'clear' // Requires candidate sampled endpoints.
    const diff=differences(ctx,a,b),stack=[[ctx.lo,ctx.hi,0]]
    let uncertain=false
    while(stack.length){
      if(visits>=20000){partial=true;return 'review'}
      const [lo,hi,depth]=stack.pop(),node=ctx.node(lo,hi);visits++
      if(!overlap(rawBox(ctx,a,node),rawBox(ctx,b,node)))continue
      const A=geometry(ctx,a,node),B=geometry(ctx,b,node)
      // A collapsed triangle is already invalid; do not run contact clipping
      // with a zero normal, which could manufacture a false witness.
      if(!A.n.some(x=>x.n)||!B.n.some(x=>x.n)){uncertain=true;continue}
      if(conflict(A,B)){
        witnesses.push({parts:[a.part,b.part],faces:[a.face,b.face],segment:ctx.segment,t:q.format(node.mid),
          kind:a.part===b.part?'continuous_self_intersection':'continuous_surface_contact'})
        return 'hit'
      }
      if(clearPair(ctx,a,b,A,B,node,diff))continue
      if(depth>=4){uncertain=true;continue}
      stack.push([node.mid,hi,depth+1],[lo,node.mid,depth+1])
    }
    return uncertain?'review':'clear'
  }
  outer:for(let i=start;i<end;i++){
    const a=parts[part][i],stack=[root]
    while(stack.length){
      if(++comparisons>200000){partial=true;break outer}
      const node=stack.pop()
      if(!overlap(a,node))continue
      if(!node.items){stack.push(node.right,node.left);continue}
      for(const b of node.items){
        if(b.part<part||(b.part===part&&b.face<=i)||!overlap(a,b))continue
        if(pairs>=50000){partial=true;break outer}
        pairs++
        const state=inspect(a,b)
        if(state==='hit')break outer
        if(state==='clear')certified++;else unresolved++
        if(partial)break outer
      }
    }
  }
  return {pairs,certified,unresolved,visits,comparisons,partial,witnesses,commonAffine:false,stoppedOnWitness:witnesses.length>0}
}
