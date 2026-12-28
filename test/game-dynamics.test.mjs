import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {physicsBatch} from '../src/queue/projectile-batch.mjs'

const req=(op,...args)=>({version:1,op,args})
const run=(op,...args)=>verify(req(op,...args))
function calc(op,...args){const r=run(op,...args);assert.equal(r.status,'verified',r.diagnostic);return r.result}
const close=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<=tol,`${x} != ${y}`)
const vec=(a,b,tol)=>a.forEach((x,i)=>close(x,b[i],tol))
const body=(id,p=[0,0,3],v=[0,0,0],extra={})=>({id,position:p,velocity:v,mass:1,radius:1,...extra})
const plane={id:'floor',normal:[0,0,1],offset:0,friction:0.5,restitution:0}
const rig=(bodies,extra={},h=0.01,n=1,it=16)=>calc('physicsRigidSceneStep',{gravity:[0,0,0],bodies,...extra},h,n,it)
const jump=(s)=>calc('physicsJump',s)
const flight=(s,h=0.05,n=20)=>calc('physicsFlightTrace',s,h,n)
const coaster=s=>calc('physicsCoasterTrace',s)

test('rigid: aceleração constante e força aplicada no centro',()=>{
  const r=rig([body('a',[0,0,5],[1,0,0],{mass:2,force:[4,0,0]})],{gravity:[0,0,-8],acceleration:[0,2,0]},0.01,10)
  assert.equal(r.status,'complete');vec(r.bodies[0].position,[0.11,0.01,4.96]);vec(r.bodies[0].velocity,[1.2,0.2,-0.8])
})
test('rigid: torque altera momento angular e mantém quatérnion unitário',()=>{
  const r=rig([body('a',[0,0,3],[0,0,0],{torque:[0,0,2],inertia:[2,2,2]})],{},0.01,50)
  assert.equal(r.status,'complete');const b=r.bodies[0]
  vec(b.angularMomentum,[0,0,1]);vec(r.angularVelocities[0].velocity,[0,0,0.5])
  close(Math.hypot(...b.orientation),1);assert.ok(b.orientation[3]>0.05)
})
test('rigid: carga deslocada gera força e torque pelo produto vetorial',()=>{
  const r=rig([body('a',[0,0,3],[0,0,0],{loads:[{offset:[1,0,0],force:[0,2,0]}]})])
  vec(r.bodies[0].velocity,[0,0.02,0]);vec(r.bodies[0].angularMomentum,[0,0,0.02])
})
test('rigid: inércia anisotrópica no referencial girado',()=>{
  const w=Math.SQRT1_2,r=rig([body('a',[0,0,3],[0,0,0],{orientation:[w,0,0,w],inertia:[1,2,2],angularVelocity:[0,1,0]})])
  vec(r.bodies[0].angularMomentum,[0,1,0]);vec(r.angularVelocities[0].velocity,[0,1,0])
})
test('rigid: momento angular conservado sem torque e estado reutilizável',()=>{
  const a=body('a',[0,0,3],[0.3,0,0],{inertia:[2,3,4],angularVelocity:[0.2,0.3,0.4]})
  const first=rig([a],{},0.01,10),second=rig(first.bodies,{},0.01,10),full=rig([a],{},0.01,20)
  assert.equal(second.status,'complete');vec(second.bodies[0].position,full.bodies[0].position)
  vec(second.bodies[0].orientation,full.bodies[0].orientation);vec(second.bodies[0].angularMomentum,[0.4,0.9,1.6])
})
test('rigid: atrito converte translação em rotação, sem atrito conserva tangente',()=>{
  const start=body('a',[0,0,1],[1,0,0])
  const rough=rig([start],{gravity:[0,0,-9.8],planes:[plane]},0.01,20)
  const smooth=rig([{...start,friction:0}],{gravity:[0,0,-9.8],planes:[plane]},0.01,20)
  assert.equal(rough.status,'complete');assert.equal(smooth.status,'complete')
  close(rough.bodies[0].velocity[0],5/7);close(rough.angularVelocities[0].velocity[1],5/7)
  close(smooth.bodies[0].velocity[0],1);vec(smooth.angularVelocities[0].velocity,[0,0,0])
  assert.ok(rough.statistics.maxFrictionExcess<1e-7)
})
test('rigid: choque elástico de esferas, conservação de momento',()=>{
  const r=rig([body('a',[-1.02,0,3],[2,0,0],{restitution:1}),body('b',[1.02,0,3],[-2,0,0],{restitution:1})],{},0.02)
  assert.equal(r.status,'complete');assert.equal(r.statistics.contactCount,1)
  vec(r.bodies[0].velocity,[-2,0,0]);vec(r.bodies[1].velocity,[2,0,0])
})
test('rigid: contatos simultâneos de três esferas, ordem canônica',()=>{
  const b=[body('a',[-2.01,0,3],[1,0,0],{restitution:1}),body('b'),body('c',[2.01,0,3],[-1,0,0],{restitution:1})]
  b[1].restitution=1
  const r=rig(b,{},0.02,1,32)
  assert.equal(r.status,'complete');assert.equal(r.statistics.contactCount,2)
  vec(r.bodies[0].velocity,[-1,0,0],1e-6);vec(r.bodies[1].velocity,[0,0,0],1e-6);vec(r.bodies[2].velocity,[1,0,0],1e-6)
  assert.deepEqual(r,rig(b.reverse(),{},0.02,1,32))
})
test('rigid: grade 2048 objetos esparsos sem busca quadrática',()=>{
  const bodies=Array.from({length:2048},(_,i)=>body('b'+String(i).padStart(4,'0'),[(i%64)*3,Math.floor(i/64)*3,2]))
  const r=rig(bodies,{},0.01,2)
  assert.equal(r.status,'complete');assert.equal(r.bodies.length,2048)
  assert.ok(r.statistics.candidatePairs<20000);assert.equal(r.statistics.contactCount,0)
})
test('rigid: orçamento de movimento, centros coincidentes e revisão sem avanço',()=>{
  const r=rig([body('a',[0,0,3],[100,0,0])],{},0.1)
  assert.equal(r.status,'review');assert.equal(r.completedSteps,0);vec(r.bodies[0].position,[0,0,3])
  const c=rig([body('a'),body('b')]);assert.equal(c.diagnostic,'coincident_rigid_centers')
})
test('rigid: entradas inválidas e duplicação de IDs',()=>{
  for(const bodies of [[body('a'),body('a')],[body('a',[0,0,0],[0,0,0],{mass:0})],[body('a',[0,0,0],[0,0,0],{inertia:[1,1,4]})],
    [body('a',[0,0,0],[0,0,0],{orientation:[0,0,0,0]})]]){
    assert.equal(run('physicsRigidSceneStep',{bodies},0.01,1,8).status,'invalid')
  }
})
test('jump: ápice, tempo e aterrissagem racionais, movimento horizontal',()=>{
  const r=jump({position:['1','2','3'],velocity:['3/2','-2','5'],gravity:'10'})
  assert.equal(r.apexTime,'1/2');assert.equal(r.flightTime,'1');assert.equal(r.heightAboveLaunch,'5/4')
  assert.deepEqual(r.apexPosition,['7/4','1','17/4']);assert.deepEqual(r.landingPosition,['5/2','0','3'])
  assert.deepEqual(r.landingVelocity,['3/2','-2','-5'])
  assert.equal(run('physicsJump',{position:['0','0','0'],velocity:['1','0','0'],gravity:'10'}).status,'invalid')
})
test('flight: sem ar reproduz salto e aterrissagem aproximada',()=>{
  const r=flight({position:[0,0,0],velocity:[2,0,4],gravity:[0,0,-8],mass:1,landingZ:0},0.05,40)
  assert.equal(r.status,'landed');close(r.time,1,1e-8);vec(r.position,[2,0,0]);vec(r.velocity,[2,0,-4])
})
test('flight: arrasto reduz rapidez, vento é relativo e sustentação atua transversalmente',()=>{
  const s={position:[0,0,10],velocity:[4,0,0],gravity:[0,0,0],mass:1}
  const no=flight(s),drag=flight({...s,aero:{drag:0.1}}),wind=flight({...s,aero:{drag:0.1,wind:[4,0,0]}})
  assert.ok(drag.velocity[0]<no.velocity[0]);vec(wind.velocity,no.velocity)
  const lift=flight({...s,aero:{lift:0.1}},0.01,20)
  assert.ok(lift.velocity[2]>0);assert.ok(lift.position[2]>10)
  const parallel=flight({...s,aero:{lift:0.1,liftAxis:[1,0,0]}})
  vec(parallel.velocity,no.velocity)
})
test('flight: passo rígido demais retorna review e dados inválidos são rejeitados',()=>{
  const s={position:[0,0,0],velocity:[10,0,0],mass:1,gravity:[0,0,0],aero:{drag:100}}
  assert.equal(flight(s).status,'review')
  assert.equal(run('physicsFlightTrace',{...s,mass:0},0.05,20).status,'invalid')
})
test('coaster: plano, descida, curva e carga aparente',()=>{
  const s={mass:1,speed:4,gravity:[0,0,-10],segments:[{length:1,tangent:[1,0,0]}]}
  const flat=coaster(s);close(flat.speed,4);close(flat.segments[0].apparentLoad,1)
  const down=coaster({...s,segments:[{length:1,tangent:[1,0,-1]}]})
  assert.ok(down.speed>4)
  const curve=coaster({...s,segments:[{length:1,tangent:[1,0,0],curvature:[0,0,0.1]}]})
  vec(curve.segments[0].centripetalAcceleration,[0,0,1.6]);close(curve.segments[0].apparentLoad,1.16)
})
test('coaster: arrasto, vento de cauda, rolamento, parada em subida',()=>{
  const s={mass:2,speed:4,gravity:[0,0,-10],segments:[{length:1,tangent:[1,0,0]}]}
  assert.ok(coaster({...s,aero:{drag:0.1}}).speed<4)
  assert.ok(coaster({...s,aero:{drag:0.1,wind:[5,0,0]}}).speed>4)
  assert.ok(coaster({...s,rolling:0.1}).speed<4)
  const stop=coaster({...s,speed:1,segments:[{length:1,tangent:[0,0,1]}]})
  assert.equal(stop.status,'stalled');close(stop.distance,0.05);close(stop.speed,0)
  assert.equal(run('physicsCoasterTrace',{...s,segments:[{length:1,tangent:[1,0,0],curvature:[1,0,0]}]}).status,'invalid')
})
test('workers: operações novas em lote determinístico e orçamento de trabalho',async()=>{
  const s={bodies:[body('a')],gravity:[0,0,0]}
  const requests=[req('physicsRigidSceneStep',s,0.01,5,8),req('physicsJump',{position:['0','0','0'],velocity:['0','0','4'],gravity:'8'}),
    req('physicsFlightTrace',{position:[0,0,0],velocity:[1,0,1],mass:1},0.01,5),
    req('physicsCoasterTrace',{mass:1,speed:2,segments:[{length:1,tangent:[1,0,0]}]})]
  assert.deepEqual(await physicsBatch(requests,{workers:1}),await physicsBatch(requests,{workers:4}))
  const huge=req('physicsRigidSceneStep',{bodies:Array(2048).fill(body('a'))},0.01,256,32)
  await assert.rejects(physicsBatch([huge],{workers:1}),/rigid_batch_work_budget/)
})

test('flight: detecta pouso anterior à reversão de velocidade no mesmo passo',()=>{
  // Both ends are above the plane; the approximate path descends through it.
  const r=flight({position:[0,0,0.1],velocity:[0,0,-2],gravity:[0,0,20],mass:1,landingZ:0},0.25,1)
  assert.equal(r.status,'landed');close(r.time,0.1,1e-8);close(r.position[2],0)
})
