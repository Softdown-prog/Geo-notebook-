// Exact rational continuous geometry for translating virtual spheres/triangles.
import * as q from './rational.mjs'
import {vector,format3,add3,sub3,scale3,dot3,cross3} from './geometry3d.mjs'
import {integerRoot} from './roots.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1'),half=q.parse('1/2')
const neg=x=>q.sub(zero,x)
const min=(a,b)=>q.compare(a,b)<=0?a:b
const max=(a,b)=>q.compare(a,b)>=0?a:b
const clamp=(x,a,b)=>max(a,min(b,x))
const norm2=v=>dot3(v,v)
const origin=()=>[zero,zero,zero]
const at=(p,v,t)=>add3(p,scale3(v,t))
const inRange=(x,a,b)=>q.compare(x,a)>=0&&q.compare(x,b)<=0

export function readNonnegative(raw){
  const x=q.parse(raw);check(x.n>=0n,'negative_physics_parameter');return x
}
export function readRestitution(raw){
  const x=readNonnegative(raw);check(q.compare(x,one)<=0,'invalid_restitution');return x
}
export function readSphere(raw){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'invalid_sphere')
  const radius=q.parse(raw.radius);check(radius.n>0n,'invalid_sphere_radius')
  return {type:'sphere',position:vector(raw.position),velocity:raw.velocity===undefined?origin():vector(raw.velocity),radius}
}
export function readTriangle(raw){
  check(raw&&Array.isArray(raw.vertices)&&raw.vertices.length===3,'invalid_triangle')
  const vertices=Array.from(raw.vertices,vector)
  check(norm2(cross3(sub3(vertices[1],vertices[0]),sub3(vertices[2],vertices[0]))).n>0n,'degenerate_physics_triangle')
  return {type:'triangle',vertices,velocity:raw.velocity===undefined?origin():vector(raw.velocity)}
}
export function readShape(raw){
  check(raw&&(raw.type==='sphere'||raw.type==='triangle'),'invalid_physics_shape')
  return raw.type==='sphere'?readSphere(raw):readTriangle(raw)
}
export function readSweepBits(raw){
  check(Number.isSafeInteger(raw)&&raw>=0&&raw<=40,'invalid_sweep_bits');return raw
}

// A clipped feature domain is l<=t<=h and alpha+beta*t>=0.
function clip(range,alpha,beta){
  if(!range)return null
  if(!beta.n)return alpha.n>=0n?range:null
  const t=q.div(neg(alpha),beta)
  const l=beta.n>0n?max(range[0],t):range[0]
  const h=beta.n<0n?min(range[1],t):range[1]
  return q.compare(l,h)<=0?[l,h]:null
}
function barycentric(w,u,v,uu,uv,vv,den){
  const wu=dot3(w,u),wv=dot3(w,v)
  return [q.div(q.sub(q.mul(wu,vv),q.mul(wv,uv)),den),
    q.div(q.sub(q.mul(wv,uu),q.mul(wu,uv)),den)]
}
// Each feature supplies residual d(t)=d0+dv*t for the projection onto it,
// and a closed interval on which that projection lies in the feature.
function triangleFeatures(p,v,vertices,h){
  const features=[]
  for(let i=0;i<3;i++)features.push({id:'vertex_'+i,d0:sub3(p,vertices[i]),dv:v,range:[zero,h]})
  for(const [i,j] of [[0,1],[1,2],[2,0]]){
    const e=sub3(vertices[j],vertices[i]),w=sub3(p,vertices[i]),e2=norm2(e)
    const k=q.div(dot3(w,e),e2),dk=q.div(dot3(v,e),e2)
    const range=clip(clip([zero,h],k,dk),q.sub(one,k),neg(dk))
    if(range)features.push({id:'edge_'+i+'_'+j,d0:sub3(w,scale3(e,k)),dv:sub3(v,scale3(e,dk)),range})
  }
  const [a,b,c]=vertices,u=sub3(b,a),w=sub3(c,a),n=cross3(u,w),n2=norm2(n)
  const uu=norm2(u),uv=dot3(u,w),vv=norm2(w),r=sub3(p,a)
  const [s,t]=barycentric(r,u,w,uu,uv,vv,n2),[ds,dt]=barycentric(v,u,w,uu,uv,vv,n2)
  const range=clip(clip(clip([zero,h],s,ds),t,dt),q.sub(one,q.add(s,t)),neg(q.add(ds,dt)))
  if(range)features.push({id:'face',d0:scale3(n,q.div(dot3(r,n),n2)),dv:scale3(n,q.div(dot3(v,n),n2)),range})
  return features
}
function exactSqrt(x){
  if(x.n<0n)return null
  const a=integerRoot(x.n),b=integerRoot(x.d)
  return a*a===x.n&&b*b===x.d?{n:a,d:b}:null
}
// Minimize a convex quadratic over one exact feature domain. For a
// nonrational entry, the left endpoint is strictly outside and the right
// endpoint is a rational contact witness. Tangencies have rational minima.
function featureEntry(f,radius2,bits){
  const [l,h]=f.range,a=norm2(f.dv),b=dot3(f.d0,f.dv),c=q.sub(norm2(f.d0),radius2)
  const value=t=>q.add(q.mul(q.add(q.mul(a,t),q.add(b,b)),t),c)
  if(value(l).n<=0n)return {lo:l,hi:l,feature:f.id}
  if(!a.n)return null
  const t=clamp(q.div(neg(b),a),l,h),m=value(t)
  if(m.n>0n)return null
  if(!m.n)return {lo:t,hi:t,feature:f.id}
  const disc=q.sub(q.mul(b,b),q.mul(a,c)),root=exactSqrt(disc)
  if(root){
    const r=q.div(q.sub(neg(b),root),a)
    check(inRange(r,l,t),'internal_sweep_root')
    return {lo:r,hi:r,feature:f.id}
  }
  let lo=l,hi=t
  for(let i=0;i<bits;i++){
    const mid=q.mul(half,q.add(lo,hi))
    if(value(mid).n>0n)lo=mid;else hi=mid
  }
  return {lo,hi,feature:f.id}
}
export function moveShape(s,t){
  return s.type==='sphere'?{...s,position:at(s.position,s.velocity,t)}:
    {...s,vertices:s.vertices.map(p=>at(p,s.velocity,t))}
}
// Exact nearest point at a particular instant. The normalized direction is
// deliberately not computed: every response formula accepts any nonzero n.
export function sphereContact(a,b){
  let normal,point,feature,radius
  if(b.type==='sphere'){
    normal=sub3(a.position,b.position);radius=q.add(a.radius,b.radius);feature='sphere'
    point=q.compare(norm2(normal),q.mul(radius,radius))===0?add3(b.position,scale3(normal,q.div(b.radius,radius))):null
  }else{
    const features=triangleFeatures(a.position,origin(),b.vertices,zero)
    let best=features[0],d2=norm2(best.d0)
    for(const f of features.slice(1)){
      const d=norm2(f.d0)
      if(q.compare(d,d2)<0){best=f;d2=d}
    }
    normal=best.d0;point=sub3(a.position,normal);feature=best.id;radius=a.radius
  }
  const distanceSquared=norm2(normal),radiusSquared=q.mul(radius,radius)
  const cmp=q.compare(distanceSquared,radiusSquared)
  return {state:cmp<0?'overlap':cmp===0?'touching':'separate',normal,point,feature,distanceSquared,radiusSquared,
    relativeNormalVelocity:dot3(sub3(a.velocity,b.velocity),normal)}
}
// Merge intervals for different geometric features by minimum lower and
// minimum upper. Each upper is a witness; earliest actual entry lies in
// this merged interval. Exact only if lower and upper coincide.
export function sweepSphere(a,b,h,bits=24,ignoreSeparating=false){
  const relative=sub3(a.velocity,b.velocity),radius=b.type==='sphere'?q.add(a.radius,b.radius):a.radius
  // Swept center bounds against the closed expanded bounds of the shape in
  // its translating frame. This only rejects; exact feature tests decide.
  const vertices=b.type==='sphere'?[b.position]:b.vertices
  const end=at(a.position,relative,h)
  if(a.position.some((p,i)=>q.compare(max(p,end[i]),q.sub(vertices.map(v=>v[i]).reduce(min),radius))<0||
    q.compare(min(p,end[i]),q.add(vertices.map(v=>v[i]).reduce(max),radius))>0))
    return {status:'clear',checked:0,broadPhase:true}
  if(ignoreSeparating){
    const c=sphereContact(a,b)
    if(c.state==='touching'&&c.relativeNormalVelocity.n>=0n)return {status:'clear',checked:0,ignoredInitialTouch:true}
  }
  const features=b.type==='sphere'?[{id:'sphere',d0:sub3(a.position,b.position),dv:relative,range:[zero,h]}]:
    triangleFeatures(a.position,relative,b.vertices,h)
  const entries=features.map(f=>featureEntry(f,q.mul(radius,radius),bits)).filter(Boolean)
  if(!entries.length)return {status:'clear',checked:features.length}
  const lo=entries.map(x=>x.lo).reduce(min),hi=entries.map(x=>x.hi).reduce(min)
  const contact=sphereContact(moveShape(a,hi),moveShape(b,hi))
  check(contact.state!=='separate','internal_sweep_witness')
  return {status:'hit',lo,hi,contact,checked:features.length,features:entries.filter(e=>q.compare(e.lo,hi)<=0).map(e=>e.feature)}
}
export function showContact(c){
  return {state:c.state,normal:format3(c.normal),point:c.point?format3(c.point):null,feature:c.feature,
    distanceSquared:q.format(c.distanceSquared),radiusSquared:q.format(c.radiusSquared),
    relativeNormalVelocity:q.format(c.relativeNormalVelocity)}
}
export function showSweep(r){
  if(r.status==='clear')return {status:'clear',checked:r.checked,...(r.broadPhase?{broadPhase:true}:{})}
  return {status:'hit',range:[q.format(r.lo),q.format(r.hi)],exact:q.compare(r.lo,r.hi)===0,
    witness:{time:q.format(r.hi),...showContact(r.contact)},features:r.features,checked:r.checked}
}
