import * as q from '../rational.mjs'
import {sub3,add3,scale3,dot3,cross3,det3} from '../geometry3d.mjs'
import {tree,overlaps,conflict} from '../surface.mjs'
import {vector} from '../geometry3d.mjs'
import {worldMatrices} from './pose.mjs'
import {affine} from './skeleton.mjs'

const z=q.parse('0'),o=q.parse('1'),half=q.parse('1/2')
const axes=[0,1,2]
const eq=(a,b)=>q.compare(a,b)===0
const same=(a,b)=>a.every((x,i)=>eq(x,b[i]))
const lerp=(a,b,t)=>add3(a,scale3(sub3(b,a),t))
const min=(a,b)=>q.compare(a,b)<0?a:b
const max=(a,b)=>q.compare(a,b)>0?a:b
function bounds(points){
  return {min:axes.map(k=>points.reduce((x,p)=>min(x,p[k]),points[0][k])),
    max:axes.map(k=>points.reduce((x,p)=>max(x,p[k]),points[0][k]))}
}
function shape(p,ids){
  return {p,ids,n:cross3(sub3(p[1],p[0]),sub3(p[2],p[0]))}
}
function axesFor(a,b){
  const es=t=>axes.map(i=>sub3(t.p[(i+1)%3],t.p[i]))
  const ea=es(a),eb=es(b)
  return [a.n,b.n,...ea.flatMap(x=>eb.map(y=>cross3(x,y))),
    ...ea.map(x=>cross3(a.n,x)),...eb.map(x=>cross3(b.n,x))]
    .filter(v=>v.some(x=>x.n))
}
function project(points,axis){
  const values=points.map(p=>dot3(p,axis))
  return [values.reduce(min),values.reduce(max)]
}
// Exact time interval for two translating triangles.
function translate(a,b,da,db){
  let low=z,high=o
  const relative=sub3(da,db)
  for(const axis of axesFor(a,b)){
    const [a0,a1]=project(a.p,axis),[b0,b1]=project(b.p,axis)
    const v=dot3(relative,axis)
    if(!v.n){if(q.compare(a1,b0)<0||q.compare(b1,a0)<0)return {status:'clear'};continue}
    const x=q.div(q.sub(b0,a1),v),y=q.div(q.sub(b1,a0),v)
    low=max(low,min(x,y));high=min(high,max(x,y))
    if(q.compare(low,high)>0)return {status:'clear'}
  }
  // Verify a witness, including coplanar/tangent cases.
  const ap=a.p.map(p=>add3(p,scale3(da,low))),bp=b.p.map(p=>add3(p,scale3(db,low)))
  return conflict(shape(ap,a.ids),shape(bp,b.ids))?
    {status:'collision',time:q.format(low)}:{status:'uncertain'}
}
// All point projections vary linearly over a time interval. A separating
// projection of the union of endpoint vertices proves no contact there.
function general(a,b,depth,lo=z,hi=o){
  const am=a.p.map((p,i)=>lerp(p,a.end[i],lo)),an=a.p.map((p,i)=>lerp(p,a.end[i],hi))
  const bm=b.p.map((p,i)=>lerp(p,b.end[i],lo)),bn=b.p.map((p,i)=>lerp(p,b.end[i],hi))
  if(!overlaps(bounds([...am,...an]),bounds([...bm,...bn])))return {status:'clear'}
  const mid=q.mul(q.add(lo,hi),half)
  const at=shape(a.p.map((p,i)=>lerp(p,a.end[i],mid)),a.ids)
  const bt=shape(b.p.map((p,i)=>lerp(p,b.end[i],mid)),b.ids)
  for(const axis of axesFor(at,bt)){
    const [x,y]=project([...am,...an],axis),[u,v]=project([...bm,...bn],axis)
    if(q.compare(y,u)<0||q.compare(v,x)<0)return {status:'clear'}
  }
  if(at.n.some(x=>x.n)&&bt.n.some(x=>x.n)&&conflict(at,bt))
    return {status:'collision',time:q.format(mid)}
  if(!depth)return {status:'uncertain'}
  const left=general(a,b,depth-1,lo,mid)
  if(left.status==='collision')return left
  const right=general(a,b,depth-1,mid,hi)
  return right.status==='collision'?right:left.status==='clear'&&right.status==='clear'?left:{status:'uncertain'}
}
export function movingPair(a,b,depth=5){
  const da=sub3(a.end[0],a.p[0]),db=sub3(b.end[0],b.p[0])
  if(a.p.every((p,i)=>same(sub3(a.end[i],p),da))&&b.p.every((p,i)=>same(sub3(b.end[i],p),db)))
    return translate(a,b,da,db)
  return general(a,b,depth)
}
// Determinant of A(t) has degree 3. Its Bernstein coefficients' sign
// bounds the determinant over the entire interpolation interval.
function positive(a,b){
  const d0=det3(...a),d3=det3(...b)
  const mid=[1,2].map(count=>{
    let sum=z
    for(let mask=1;mask<7;mask++){
      if(axes.filter(k=>mask&(1<<k)).length!==count)continue
      sum=q.add(sum,det3(...axes.map(k=>mask&(1<<k)?b[k]:a[k])))
    }
    return sum // three times the corresponding Bernstein coefficient
  })
  return [d0,...mid,d3].every(x=>x.n>0n)
}
function vertices(mesh,m){
  return mesh.vertices.map(raw=>{
    const p=vector(raw)
    return axes.map(k=>q.add(dot3(m[k].slice(0,3),p),m[k][3]))
  })
}
export function prepareMotion(job,pose){
  const a=worldMatrices(job,pose).map(affine),b=worldMatrices(job,pose+1).map(affine)
  const parts=[];let offset=0
  for(const [part,item] of job.parts.entries()){
    const start=vertices(item.mesh,a[part]),end=vertices(item.mesh,b[part])
    const valid=positive(a[part].slice(0,3).map(r=>r.slice(0,3)),b[part].slice(0,3).map(r=>r.slice(0,3)))
    const triangles=item.mesh.faces.map((f,index)=>{
      q.requireInput(f.length===3&&f.every(i=>Number.isSafeInteger(i)&&start[i]),'invalid_vertex_index')
      const p=f.map(i=>start[i]),qend=f.map(i=>end[i])
      const t={...shape(p,f.map(i=>i+offset)),end:qend,...bounds([...p,...qend]),part,index}
      return t
    })
    offset+=start.length
    parts.push({triangles,valid,root:tree(triangles.slice())})
  }
  return {parts}
}
export function processMotion({parts},{part,start,end}){
  const contacts=new Map(),uncertain=new Set()
  let pairs=0,visits=0
  // An invertible affine deformation preserves all internal incidence.
  // Endpoint self-intersection checks are still mandatory in the queue.
  if(!parts[part].valid)uncertain.add(part)
  for(let i=start;i<end;i++){
    const a=parts[part].triangles[i],stack=parts.slice(part+1).map(p=>p.root).reverse()
    while(stack.length){
      const node=stack.pop()
      if(++visits>500000)return {pairs,contacts:[...contacts.values()],partial:true,uncertain:[...uncertain]}
      if(!overlaps(a,node))continue
      if(!node.items){stack.push(node.right,node.left);continue}
      for(const b of node.items){
        if(b.part<=part||contacts.has(b.part)||!overlaps(a,b))continue
        if(++pairs>10000)return {pairs:pairs-1,contacts:[...contacts.values()],partial:true,uncertain:[...uncertain]}
        if(!parts[part].valid||!parts[b.part].valid){uncertain.add(b.part);continue}
        const r=movingPair(a,b)
        if(r.status==='collision')contacts.set(b.part,{parts:[part,b.part],faces:[i,b.index],kind:'continuous_contact',time:r.time})
        else if(r.status==='uncertain')uncertain.add(b.part)
      }
    }
  }
  return {pairs,contacts:[...contacts.values()],partial:false,uncertain:[...uncertain]}
}
