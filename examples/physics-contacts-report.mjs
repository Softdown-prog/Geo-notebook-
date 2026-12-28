import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {projectileBatch} from '../src/queue/projectile-batch.mjs'
import * as q from '../src/rational.mjs'

const xyz=(x=0,y=0,z=0)=>[x,y,z].map(String)
const sphere=(id,position,velocity=xyz(),radius='1')=>({type:'sphere',id,position,velocity,radius,inverseMass:'1',restitution:'1'})
const triangle=(id,vertices,velocity=xyz())=>({type:'triangle',id,vertices,velocity,restitution:'1'})
const request=(op,...args)=>({version:1,op,args})
function calc(op,...args){const r=verify(request(op,...args));assert.equal(r.status,'verified',r.diagnostic);return r.result}
const elapsed=t=>Math.round(performance.now()-t)/1000
const f=(n,d)=>q.format(q.div(q.parse(String(n)),q.parse(String(d))))
const requests=[]
let start=performance.now()
for(let i=0;i<512;i++){
  const gap=1+i%17, speed=gap+1+i%13, drift=i%9-4
  const a=sphere('a',xyz(0),xyz(speed+drift)),b=sphere('b',xyz(gap+2),xyz(drift))
  const args=[a,b,'1',24],r=calc('physicsSphereSweep',...args)
  assert.equal(r.status,'hit');assert.deepEqual(r.range,Array(2).fill(f(gap,speed)))
  requests.push(request('physicsSphereSweep',...args))
}
const sphereSeconds=elapsed(start)
start=performance.now()
for(let i=0;i<512;i++){
  const gap=1+i%19,speed=gap+1+i%11,drift=i%7-3
  const a=sphere('a',xyz(1+i%3,1,gap+1),xyz(0,0,drift-speed))
  const b=triangle('floor',[xyz(),xyz(10),xyz(0,10)],xyz(0,0,drift))
  const args=[a,b,'1',24],r=calc('physicsSphereSweep',...args)
  assert.equal(r.status,'hit');assert.deepEqual(r.range,Array(2).fill(f(gap,speed)))
  assert.equal(r.witness.feature,'face')
  requests.push(request('physicsSphereSweep',...args))
}
const triangleSeconds=elapsed(start)
start=performance.now()
let eventCount=0
for(let i=1;i<=128;i++){
  const speed=2*i, gap=i
  const spheres=[sphere('a',xyz(-gap-2),xyz(speed)),sphere('b',xyz()),sphere('c',xyz(gap+2),xyz(-speed))]
  const r=calc('physicsSceneStep',{spheres},'1',24)
  assert.equal(r.status,'complete');assert.equal(r.events.length,1)
  assert.equal(r.events[0].time,'1/2');assert.equal(r.events[0].contacts.length,2)
  assert.deepEqual(r.scene.spheres.map(s=>s.velocity),[xyz(-speed),xyz(),xyz(speed)])
  eventCount+=r.events.length
}
const simultaneousSeconds=elapsed(start)
const spheres=Array.from({length:16},(_,i)=>sphere('s'+String(i).padStart(2,'0'),xyz(i*3,1,3),xyz(0,0,-4)))
const floor=triangle('floor',[xyz(-10,-10),xyz(80,-10),xyz(-10,80)])
const triangles=[floor,...Array.from({length:31},(_,i)=>triangle('far'+i,[xyz(0,100+i*3),xyz(1,100+i*3),xyz(0,101+i*3)]))]
start=performance.now()
const large=calc('physicsSceneStep',{spheres,triangles},'1',24)
const largeSeconds=elapsed(start)
assert.equal(large.status,'complete');assert.equal(large.events.length,1)
assert.equal(large.events[0].contacts.length,16);assert.equal(large.events[0].time,'1/2')
assert.ok(large.scene.spheres.every(s=>s.velocity[2]==='4'&&s.position[2]==='3'))
assert.equal(large.events[0].response.status,'resolved')
const uncertain=calc('physicsSceneStep',{spheres:[sphere('a',xyz(),xyz(4)),sphere('b',xyz(5,1))]},'1',24)
assert.equal(uncertain.status,'review');assert.equal(uncertain.diagnostic,'nonrational_contact_time');assert.equal(uncertain.time,'0')
const overlap=calc('physicsSceneStep',{spheres:[sphere('a',xyz()),sphere('b',xyz(1))]},'1',24)
assert.equal(overlap.diagnostic,'initial_overlap')
start=performance.now()
const serial=await projectileBatch(requests,{workers:1}),serialSeconds=elapsed(start)
start=performance.now()
const parallel=await projectileBatch(requests,{workers:4}),parallelSeconds=elapsed(start)
assert.deepEqual(serial,parallel)
console.log(JSON.stringify({node:process.version,cases:{movingSphere:512,movingTriangle:512,symmetricThreeSphereScenes:128,eventCount},
  seconds:{sphere:sphereSeconds,triangle:triangleSeconds,simultaneous:simultaneousSeconds,largeScene:largeSeconds},
  largeScene:{spheres:spheres.length,triangles:triangles.length,events:large.events.length,contacts:large.events[0].contacts.length,
    eventTime:large.events[0].time,method:large.events[0].response.method,featuresChecked:large.checked,status:large.status},
  reviews:{irrational:{range:uncertain.range,time:uncertain.time,diagnostic:uncertain.diagnostic},overlap:overlap.diagnostic},
  workers:{requests:requests.length,workers:4,serialSeconds,parallelSeconds,identical:true}},null,2))
