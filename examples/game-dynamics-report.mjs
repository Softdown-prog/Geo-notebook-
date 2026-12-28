import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {physicsBatch} from '../src/queue/projectile-batch.mjs'
const req=(op,...args)=>({version:1,op,args})
function calc(op,...args){const r=verify(req(op,...args));assert.equal(r.status,'verified',r.diagnostic);return r.result}
const elapsed=t=>Math.round(performance.now()-t)/1000
const close=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<=tol,`${x} != ${y}`)
const body=(id,p,v,extra={})=>({id,position:p,velocity:v,radius:1,mass:1,...extra})
function pairs(n){
  return Array.from({length:n*2},(_,i)=>{
    const j=Math.floor(i/2),side=i%2?1:-1
    return body('p'+String(i).padStart(4,'0'),[(j%32)*6+side*1.005,Math.floor(j/32)*4,4],[-side,0,0],{restitution:1})
  })
}
let start=performance.now()
const large=calc('physicsRigidSceneStep',{bodies:pairs(1024),gravity:[0,0,0]},0.01,2,8)
const largeSeconds=elapsed(start)
assert.equal(large.status,'complete');assert.equal(large.bodies.length,2048);assert.equal(large.statistics.contactCount,1024)
for(let i=0;i<large.bodies.length;i++)close(large.bodies[i].velocity[0],i%2?1:-1)
const jobs=Array.from({length:16},(_,j)=>{
  const ground=Array.from({length:128},(_,i)=>body('g'+String(i).padStart(4,'0'),[(i%32)*3,20+Math.floor(i/32)*3,1],[1+j/64,0,0]))
  return req('physicsRigidSceneStep',{bodies:[...pairs(64),...ground],gravity:[0,0,-9.8],planes:[{id:'floor',normal:[0,0,1],offset:0}]},0.01,16,8)
})
start=performance.now()
const serial=await physicsBatch(jobs,{workers:1}),serialSeconds=elapsed(start)
start=performance.now()
const parallel=await physicsBatch(jobs,{workers:4}),parallelSeconds=elapsed(start)
assert.deepEqual(serial,parallel)
let contactCount=0,candidatePairs=0,maxResidual=0,maxFrictionExcess=0
for(const [j,r] of parallel.entries()){
  assert.equal(r.status,'verified');assert.equal(r.result.status,'complete')
  const s=r.result.statistics;contactCount+=s.contactCount;candidatePairs+=s.candidatePairs
  maxResidual=Math.max(maxResidual,s.maxNormalResidual);maxFrictionExcess=Math.max(maxFrictionExcess,s.maxFrictionExcess)
  for(const b of r.result.bodies){
    close(Math.hypot(...b.orientation),1)
    if(b.id.startsWith('g')){close(b.velocity[0],(1+j/64)*5/7);close(b.velocity[2],0)}
    else close(b.velocity[0],Number(b.id.slice(1))%2?1:-1)
  }
}
start=performance.now()
for(let i=1;i<=256;i++){
  const r=calc('physicsJump',{position:['0','0','0'],velocity:['2','0',String(i)],gravity:String(2*i)})
  assert.equal(r.apexTime,'1/2');assert.equal(r.flightTime,'1');assert.deepEqual(r.landingPosition,['2','0','0'])
}
const jumpSeconds=elapsed(start)
const flightConfig={position:[0,0,0],velocity:[3,0,4],mass:1,gravity:[0,0,-8],landingZ:0}
const trace=calc('physicsFlightTrace',flightConfig,0.02,100)
assert.equal(trace.status,'landed');close(trace.time,1);close(trace.position[0],3)
const windy=calc('physicsFlightTrace',{...flightConfig,aero:{wind:[1,0,0],drag:0.08,lift:0.04}},0.01,200)
assert.equal(windy.status,'landed')
const flightSummary=r=>({time:r.time,position:r.position,velocity:r.velocity,status:r.status})
const flightCases=[]
for(let i=1;i<=64;i++){
  const s={...flightConfig,landingZ:null,gravity:[0,0,0],velocity:[3,0,0],aero:{drag:i/256}}
  const r=calc('physicsFlightTrace',s,0.01,100)
  assert.equal(r.status,'complete');assert.ok(r.velocity[0]<3&&r.velocity[0]>0)
  flightCases.push(r.velocity[0])
}
const track={mass:2,speed:3,gravity:[0,0,-8],segments:[
  ...Array.from({length:16},()=>({length:0.25,tangent:[1,0,-0.5]})),
  ...Array.from({length:16},()=>({length:0.25,tangent:[1,0,0],curvature:[0,0,0.08]})),
  ...Array.from({length:16},()=>({length:0.25,tangent:[1,0,0.2]}))
]}
const ideal=calc('physicsCoasterTrace',track)
const resistant=calc('physicsCoasterTrace',{...track,rolling:0.02,aero:{drag:0.04,lift:0.01,wind:[-0.5,0,0]}})
assert.equal(ideal.status,'complete');assert.equal(resistant.status,'complete');assert.ok(resistant.speed<ideal.speed)
const summary=r=>({distance:r.distance,time:r.time,speed:r.speed,segments:r.segments.length,maxApparentLoad:Math.max(...r.segments.map(x=>x.apparentLoad)),status:r.status})
console.log(JSON.stringify({node:process.version,
  singleScene:{bodies:large.bodies.length,steps:large.completedSteps,...large.statistics,seconds:largeSeconds},
  workers:{scenes:jobs.length,bodies:jobs.length*256,bodySteps:jobs.length*256*16,contactCount,candidatePairs,maxResidual,maxFrictionExcess,
    workers:4,serialSeconds,parallelSeconds,identical:true},
  jumps:{cases:256,seconds:jumpSeconds},
  flight:{dragCases:flightCases.length,noAir:flightSummary(trace),windDragLift:flightSummary(windy)},
  coaster:{ideal:summary(ideal),resistant:summary(resistant)},
  model:'virtual_game_dynamics_not_engineering_certification'},null,2))
