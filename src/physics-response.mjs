// Frictionless normal impulses for a finite set of simultaneous contacts.
import * as q from './rational.mjs'
import {vector,format3,add3,sub3,scale3,dot3} from './geometry3d.mjs'
import {readNonnegative,readRestitution} from './physics-sweep.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1')
const neg=x=>q.sub(zero,x)
const norm2=v=>dot3(v,v)
const maxZero=x=>x.n>=0n?x:zero
const compareId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
export const rationalFits=x=>q.format(x).split('/').every(s=>s.replace('-','').length<=128)
const fitsList=a=>a.every(rationalFits)
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=64
export function readPhysicsId(id){check(validId(id),'invalid_physics_id');return id}
export function readImpulseBodies(raw){
  check(Array.isArray(raw)&&raw.length>=1&&raw.length<=64,'invalid_impulse_bodies')
  const seen=new Set()
  return Array.from(raw,b=>{
    check(b&&validId(b.id)&&!seen.has(b.id),'invalid_physics_id');seen.add(b.id)
    return {id:b.id,velocity:vector(b.velocity),inverseMass:readNonnegative(b.inverseMass)}
  }).sort(compareId)
}
export function readContacts(raw){
  check(Array.isArray(raw)&&raw.length<=64,'invalid_physics_contacts')
  const seen=new Set()
  return Array.from(raw,c=>{
    check(c&&validId(c.id)&&!seen.has(c.id),'invalid_contact_id');seen.add(c.id)
    check(validId(c.a)&&validId(c.b)&&c.a!==c.b,'invalid_contact_bodies')
    const normal=vector(c.normal);check(norm2(normal).n>0n,'zero_contact_normal')
    return {id:c.id,a:c.a,b:c.b,normal,restitution:readRestitution(c.restitution??'0')}
  }).sort(compareId)
}
export function readIterations(raw){
  check(Number.isSafeInteger(raw)&&raw>=1&&raw<=128,'invalid_contact_iterations');return raw
}
// Gaussian elimination on an active principal submatrix. Singular bases
// are skipped; no division by a zero pivot or float tolerance is used.
function linearSolve(A,b){
  const n=b.length,M=A.map((r,i)=>[...r,b[i]])
  for(let j=0;j<n;j++){
    const pivot=M.findIndex((r,i)=>i>=j&&r[j].n!==0n)
    if(pivot<0)return null
    ;[M[pivot],M[j]]=[M[j],M[pivot]]
    const d=M[j][j]
    M[j]=M[j].map(x=>q.div(x,d));if(!fitsList(M[j]))return null
    for(let i=0;i<n;i++)if(i!==j&&M[i][j].n){
      const f=M[i][j]
      M[i]=M[i].map((x,k)=>q.sub(x,q.mul(f,M[j][k])))
      if(!fitsList(M[i]))return null
    }
  }
  return M.map(r=>r[n])
}
const product=(A,x)=>A.map(row=>row.reduce((s,v,j)=>q.add(s,q.mul(v,x[j])),zero))
function complement(A,b,x){
  const residual=product(A,x).map((a,i)=>q.sub(a,b[i]))
  return x.every((a,i)=>a.n>=0n&&residual[i].n>=0n&&(!a.n||!residual[i].n))
}
function exactActiveSet(A,b){
  const n=b.length
  for(let mask=0;mask<2**n;mask++){
    const ids=Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i))
    const x=Array(n).fill(zero)
    if(ids.length){
      const y=linearSolve(ids.map(i=>ids.map(j=>A[i][j])),ids.map(i=>b[i]))
      if(!y||y.some(v=>v.n<0n))continue
      ids.forEach((id,i)=>{x[id]=y[i]})
    }
    if(complement(A,b,x))return {x,work:mask+1}
  }
  return null
}
function iterate(A,b,count){
  const x=b.map(()=>zero)
  for(let k=0;k<count;k++){
    for(let i=0;i<x.length;i++){
      const residual=q.sub(b[i],A[i].reduce((s,a,j)=>q.add(s,q.mul(a,x[j])),zero))
      x[i]=maxZero(q.add(x[i],q.div(residual,A[i][i])))
      if(!rationalFits(x[i]))return {diagnostic:'impulse_precision_budget',work:k+1}
    }
    if(complement(A,b,x))return {x,work:k+1}
  }
  return {diagnostic:'contact_iteration_budget',work:count}
}
function relativeVelocity(bodies,c){
  return dot3(sub3(bodies.get(c.a).velocity,bodies.get(c.b).velocity),c.normal)
}
function massCoefficient(bodies,a,b){
  let coefficient=zero
  for(const [id,sign] of [[a.a,1],[a.b,-1]]){
    const s=(id===b.a?1:id===b.b?-1:0)*sign
    if(s)coefficient=q.add(coefficient,s>0?bodies.get(id).inverseMass:neg(bodies.get(id).inverseMass))
  }
  return q.mul(coefficient,dot3(a.normal,b.normal))
}
function showBodies(bodies){
  return [...bodies.values()].sort(compareId).map(b=>({id:b.id,velocity:format3(b.velocity),inverseMass:q.format(b.inverseMass)}))
}
// A contact normal points from B to A. Normal target is fixed from the
// initial relative velocity, not recomputed after each impulse.
export function resolveContacts(input,rawContacts,iterations=64){
  const bodies=new Map(input.map(b=>[b.id,{...b}]))
  const contacts=rawContacts.slice().sort(compareId)
  for(const c of contacts){
    check(bodies.has(c.a)&&bodies.has(c.b),'unknown_contact_body')
    check(q.add(bodies.get(c.a).inverseMass,bodies.get(c.b).inverseMass).n>0n,'immovable_contact_pair')
  }
  const before=contacts.map(c=>relativeVelocity(bodies,c))
  const targets=contacts.map((c,i)=>before[i].n<0n?q.mul(neg(before[i]),c.restitution):zero)
  const b=targets.map((x,i)=>q.sub(x,before[i]))
  const A=contacts.map(c=>contacts.map(d=>massCoefficient(bodies,c,d)))
  const review=(diagnostic,method,work)=>({status:'review',diagnostic,method,work,bodies:showBodies(bodies),contacts:[]})
  // Enumeration is bounded at 8 contacts; projected iteration is used
  // for larger systems and is accepted only after an exact residual test.
  let solution,method
  if(contacts.length<=8){
    method='active_set_exact';solution=exactActiveSet(A,b)
    if(!solution)return review('no_certified_active_set',method,2**contacts.length)
  }else{
    method='projected_iterations_exact';solution=iterate(A,b,iterations)
    if(!solution.x)return review(solution.diagnostic,method,solution.work)
  }
  const updated=new Map([...bodies].map(([id,body])=>[id,{...body}]))
  const impulses=contacts.map((c,i)=>scale3(c.normal,solution.x[i]))
  for(let i=0;i<contacts.length;i++){
    const c=contacts[i],a=updated.get(c.a),b=updated.get(c.b),p=impulses[i]
    a.velocity=add3(a.velocity,scale3(p,a.inverseMass))
    b.velocity=sub3(b.velocity,scale3(p,b.inverseMass))
  }
  if(![...updated.values()].every(b=>fitsList(b.velocity))||!impulses.every(fitsList))
    return review('impulse_precision_budget',method,solution.work)
  // Independently verify the actual updated velocity and the complementarity
  // constraints instead of trusting the linear solver's internal solution.
  const after=contacts.map(c=>relativeVelocity(updated,c))
  check(after.every((v,i)=>q.compare(v,targets[i])>=0&&
    (!solution.x[i].n||q.compare(v,targets[i])===0)),'internal_impulse_certificate')
  return {status:'resolved',method,work:solution.work,bodies:showBodies(updated),
    contacts:contacts.map((c,i)=>({id:c.id,a:c.a,b:c.b,normal:format3(c.normal),
      before:q.format(before[i]),target:q.format(targets[i]),after:q.format(after[i]),
      multiplier:q.format(solution.x[i]),impulse:format3(impulses[i])}))}
}
