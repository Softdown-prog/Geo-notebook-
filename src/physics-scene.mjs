// Event-based linear translation of a bounded scene of virtual bodies.
import * as q from './rational.mjs'
import {format3,vector} from './geometry3d.mjs'
import {readSphere,readTriangle,readNonnegative,readRestitution,readShape,readSweepBits,moveShape,sweepSphere,sphereContact,showContact,showSweep} from './physics-sweep.mjs'
import {readPhysicsId,readImpulseBodies,readContacts,readIterations,resolveContacts,rationalFits} from './physics-response.mjs'

const check=q.requireInput,zero=q.parse('0')
const min=(a,b)=>q.compare(a,b)<=0?a:b
const compareId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
function readScene(raw){
  check(raw&&Array.isArray(raw.spheres)&&raw.spheres.length>=1&&raw.spheres.length<=16&&
    Array.isArray(raw.triangles??[])&&(raw.triangles??[]).length<=32,'invalid_physics_scene')
  const ids=new Set()
  const id=b=>{const x=readPhysicsId(b?.id);check(!ids.has(x),'duplicate_physics_id');ids.add(x);return x}
  const spheres=Array.from(raw.spheres,b=>({id:id(b),...readSphere(b),
    inverseMass:readNonnegative(b.inverseMass??'1'),restitution:readRestitution(b.restitution??'0')})).sort(compareId)
  const triangles=Array.from(raw.triangles??[],b=>({id:id(b),...readTriangle(b),
    inverseMass:zero,restitution:readRestitution(b.restitution??'0')})).sort(compareId)
  const maxEvents=raw.maxEvents??16,iterations=readIterations(raw.iterations??64)
  check(Number.isSafeInteger(maxEvents)&&maxEvents>=1&&maxEvents<=32,'invalid_physics_event_budget')
  return {spheres,triangles,maxEvents,iterations}
}
function pairs(scene){
  const out=[]
  for(let i=0;i<scene.spheres.length;i++){
    const a=scene.spheres[i]
    for(const b of [...scene.spheres.slice(i+1),...scene.triangles]){
      if(a.inverseMass.n||b.inverseMass.n)out.push({a,b,id:'pair_'+out.length})
    }
  }
  return out
}
function moveScene(scene,t){
  return {...scene,spheres:scene.spheres.map(s=>moveShape(s,t)),triangles:scene.triangles.map(s=>moveShape(s,t))}
}
const shapes=scene=>[...scene.spheres,...scene.triangles]
function fitsScene(scene){
  return shapes(scene).every(s=>[...s.velocity,...(s.type==='sphere'?s.position:s.vertices.flat())].every(rationalFits))
}
function showScene(scene){
  return {spheres:scene.spheres.map(s=>({id:s.id,position:format3(s.position),velocity:format3(s.velocity),
    radius:q.format(s.radius),inverseMass:q.format(s.inverseMass),restitution:q.format(s.restitution)})),
    triangles:scene.triangles.map(s=>({id:s.id,vertices:s.vertices.map(format3),velocity:format3(s.velocity),restitution:q.format(s.restitution)}))}
}
const describePair=(pair,contact)=>({a:pair.a.id,b:pair.b.id,...showContact(contact)})
// Each event is solved at an exact rational instant. A bounded algebraic
// time is useful for detection, but is not automatically used to integrate.
export function stepScene(initial,duration,bits){
  let scene=initial,time=zero,remaining=duration,checked=0
  const events=[]
  const result=(status,diagnostic,extra={})=>({status,...(diagnostic?{diagnostic}:{}),
    time:q.format(time),remaining:q.format(remaining),scene:showScene(scene),events,checked,...extra})
  while(true){
    const all=pairs(scene)
    const initialContacts=all.map(pair=>({pair,c:sphereContact(pair.a,pair.b)}))
    const overlap=initialContacts.find(x=>x.c.state==='overlap')
    if(overlap)return result('review','initial_overlap',{contact:describePair(overlap.pair,overlap.c)})
    const hits=[]
    for(const pair of all){
      const r=sweepSphere(pair.a,pair.b,remaining,bits,true)
      checked+=r.checked;if(r.status==='hit')hits.push({pair,r})
    }
    if(!hits.length){
      const next=moveScene(scene,remaining)
      if(!fitsScene(next)||!rationalFits(q.add(time,remaining)))return result('review','scene_precision_budget')
      scene=next;time=q.add(time,remaining);remaining=zero;return result('complete')
    }
    const lo=hits.map(x=>x.r.lo).reduce(min),hi=hits.map(x=>x.r.hi).reduce(min)
    if(q.compare(lo,hi)!==0)return result('review','nonrational_contact_time',{
      range:[q.format(q.add(time,lo)),q.format(q.add(time,hi))],
      candidates:hits.filter(x=>q.compare(x.r.lo,hi)<=0).map(x=>({a:x.pair.a.id,b:x.pair.b.id}))})
    if(events.length>=scene.maxEvents)return result('review','scene_event_budget')
    const next=moveScene(scene,hi)
    if(!fitsScene(next)||!rationalFits(q.add(time,hi))||!rationalFits(q.sub(remaining,hi)))return result('review','scene_precision_budget')
    const contacts=pairs(next).map(pair=>({pair,c:sphereContact(pair.a,pair.b)}))
    const invalid=contacts.find(x=>x.c.state==='overlap')
    if(invalid)return result('review','event_overlap',{contact:describePair(invalid.pair,invalid.c)})
    scene=next;time=q.add(time,hi);remaining=q.sub(remaining,hi)
    const active=contacts.filter(x=>x.c.state==='touching')
    check(active.length>0,'internal_scene_event')
    const constraints=active.map(({pair,c})=>({id:pair.id,a:pair.a.id,b:pair.b.id,
      normal:c.normal,restitution:min(pair.a.restitution,pair.b.restitution)}))
    if(constraints.length>64)return result('review','scene_contact_budget')
    const response=resolveContacts(shapes(scene),constraints,scene.iterations)
    if(response.status!=='resolved')return result('review','scene_contact_response',{response,contacts:active.map(x=>describePair(x.pair,x.c))})
    // The solver validates the rational output limit before serialization.
    const velocities=new Map(response.bodies.map(b=>[b.id,vector(b.velocity)]))
    scene={...scene,spheres:scene.spheres.map(s=>({...s,velocity:velocities.get(s.id)}))}
    events.push({time:q.format(time),contacts:active.map(x=>describePair(x.pair,x.c)),response})
    if(!remaining.n)return result('complete')
  }
}
export function registerPhysics(rules){
  rules.set('physicsSphereSweep',['continuous_relative_sphere_features',[readSphere,readShape,readNonnegative,readSweepBits],(a,b,h,bits,steps)=>{
    const r=sweepSphere(a,b,h,bits)
    steps.push({featuresChecked:r.checked,refinementBits:bits,trajectory:'linear_translation'})
    return showSweep(r)
  }])
  rules.set('physicsResolveContacts',['unilateral_normal_impulse_complementarity',[readImpulseBodies,readContacts,readIterations],(b,c,it,steps)=>{
    const r=resolveContacts(b,c,it);steps.push({contacts:c.length,method:r.method,work:r.work});return r
  }])
  rules.set('physicsSceneStep',['bounded_exact_contact_events',[readScene,readNonnegative,readSweepBits],(scene,h,bits,steps)=>{
    const r=stepScene(scene,h,bits);steps.push({events:r.events.length,featuresChecked:r.checked,trajectory:'linear_translation'});return r
  }])
}
