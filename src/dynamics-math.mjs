// Bounded floating point arithmetic for explicitly approximate virtual dynamics.
import * as q from './rational.mjs'
const check=q.requireInput
export const zero3=()=>[0,0,0]
export function scalar(x){
  if(typeof x==='string'){const r=q.parse(x);x=Number(r.n)/Number(r.d)}
  check(typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e8,'invalid_dynamics_scalar')
  return x===0?0:x
}
export function vector3(x){
  check(Array.isArray(x)&&x.length===3,'invalid_dynamics_vector')
  return Array.from(x,scalar)
}
export function positive(x){x=scalar(x);check(x>=1e-6,'invalid_dynamics_positive');return x}
export function nonnegative(x){x=scalar(x);check(x>=0,'invalid_dynamics_nonnegative');return x}
export function fraction(x){x=nonnegative(x);check(x<=1,'invalid_dynamics_fraction');return x}
export function integer(x,min,max){check(Number.isSafeInteger(x)&&x>=min&&x<=max,'invalid_dynamics_count');return x}
export function duration(x){x=positive(x);check(x<=0.25,'invalid_dynamics_dt');return x}
export const add=(a,b)=>a.map((x,i)=>x+b[i])
export const sub=(a,b)=>a.map((x,i)=>x-b[i])
export const scale=(a,k)=>a.map(x=>x*k)
export const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export const norm=a=>Math.sqrt(dot(a,a))
export function unit(a){const n=norm(a);check(n>1e-12,'zero_dynamics_direction');return scale(a,1/n)}
export const tangent=(v,n)=>sub(v,scale(n,dot(v,n)))
export function quat(raw){
  check(Array.isArray(raw)&&raw.length===4,'invalid_quaternion')
  return unit(Array.from(raw,scalar))
}
// q = [w,x,y,z], maps local vectors to world coordinates.
export const conjugate=q=>[q[0],-q[1],-q[2],-q[3]]
export function multiply(a,b){
  const av=a.slice(1),bv=b.slice(1)
  return [a[0]*b[0]-dot(av,bv),...add(add(scale(bv,a[0]),scale(av,b[0])),cross(av,bv))]
}
export function rotate(q,v){
  const u=q.slice(1),t=scale(cross(u,v),2)
  return add(v,add(scale(t,q[0]),cross(u,t)))
}
export function inertiaWorld(q,diag,v,inverse=false){
  return rotate(q,rotate(conjugate(q),v).map((x,i)=>inverse?x/diag[i]:x*diag[i]))
}
// Normalized Cayley increment: unit orientation, second-order local angle.
export function advanceRotation(q,w,dt){
  const u=scale(w,dt/2),d=dot(u,u)
  const k=1/Math.sqrt(1+d)
  return unit(multiply([k,...scale(u,k)],q))
}
export const stateVector=v=>v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8)
export const canonical=v=>v.map(x=>x===0?0:x)
