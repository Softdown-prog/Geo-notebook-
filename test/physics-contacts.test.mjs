import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {projectileBatch} from '../src/queue/projectile-batch.mjs'
import * as q from '../src/rational.mjs'

const z=['0','0','0'],xyz=(x,y='0',z='0')=>[String(x),String(y),String(z)]
const sphere=(id,p,v=z,r='1',m='1',e='1')=>({type:'sphere',id,position:p,velocity:v,radius:r,inverseMass:m,restitution:e})
const triangle=(id,vertices,v=z,e='1')=>({type:'triangle',id,vertices,velocity:v,restitution:e})
const floor=triangle('floor',[xyz(0,0,0),xyz(4,0,0),xyz(0,4,0)])
const request=(op,...args)=>({version:1,op,args})
const run=(op,...args)=>verify(request(op,...args))
function calc(op,...args){const r=run(op,...args);assert.equal(r.status,'verified',r.diagnostic);return r.result}
const sweep=(a,b,h='1',bits=24)=>calc('physicsSphereSweep',a,b,h,bits)
const step=(scene,h='1',bits=24)=>calc('physicsSceneStep',scene,h,bits)
const resolve=(b,c,it=64)=>calc('physicsResolveContacts',b,c,it)
const body=(id,velocity,inverseMass='1')=>({id,velocity,inverseMass})
const contact=(id,a,b,normal,restitution='0')=>({id,a,b,normal,restitution})
const velocities=r=>Object.fromEntries(r.bodies.map(b=>[b.id,b.velocity]))

test('esferas móveis: movimento relativo, instante exato, ponto e normal',()=>{
  const a=sphere('a',xyz(0),xyz(4)),b=sphere('b',xyz(6),xyz(-4))
  const r=sweep(a,b)
  assert.equal(r.status,'hit');assert.equal(r.exact,true)
  assert.deepEqual(r.range,['1/2','1/2'])
  assert.deepEqual(r.witness.normal,xyz(-2));assert.deepEqual(r.witness.point,xyz(3))
  assert.equal(r.witness.state,'touching')
  const common=xyz(7,-3,2)
  const movedA={...a,velocity:calc('vectorAdd3',a.velocity,common)}
  const movedB={...b,velocity:calc('vectorAdd3',b.velocity,common)}
  assert.deepEqual(sweep(movedA,movedB).range,r.range)
})
test('esferas: separação, tangência, sobreposição inicial e limite fechado',()=>{
  const a=sphere('a',xyz(0),xyz(4))
  assert.equal(sweep(a,sphere('b',xyz(6),xyz(4))).status,'clear')
  assert.equal(sweep(a,sphere('b',xyz(4,3))).status,'clear')
  const tangent=sweep(a,sphere('b',xyz(4,2)))
  assert.deepEqual(tangent.range,['1','1']);assert.equal(tangent.witness.state,'touching')
  const overlap=sweep(a,sphere('b',xyz(1)))
  assert.deepEqual(overlap.range,['0','0']);assert.equal(overlap.witness.state,'overlap')
  assert.equal(sweep(a,sphere('b',xyz(2)), '0').witness.state,'touching')
})
test('raiz irracional: primeira entrada encerrada, testemunha e refinamento',()=>{
  const a=sphere('a',xyz(0),xyz(4)),b=sphere('b',xyz(5,1))
  const coarse=sweep(a,b,'1',8),fine=sweep(a,b,'1',24)
  assert.equal(fine.status,'hit');assert.equal(fine.exact,false)
  const [l,h]=fine.range.map(q.parse)
  const dist=t=>q.add(q.mul(q.sub(q.mul(q.parse('4'),t),q.parse('5')),q.sub(q.mul(q.parse('4'),t),q.parse('5'))),q.parse('1'))
  assert.ok(q.compare(dist(l),q.parse('4'))>0)
  assert.ok(q.compare(dist(h),q.parse('4'))<=0)
  assert.ok(q.compare(q.sub(h,l),q.parse('1/16777216'))<=0)
  assert.ok(q.compare(l,q.parse(coarse.range[0]))>=0&&q.compare(h,q.parse(coarse.range[1]))<=0)
})
test('triângulo: face, aresta, vértice, tangência e fora da região',()=>{
  const a=sweep(sphere('a',xyz(1,1,3),xyz(0,0,-4)),floor)
  assert.deepEqual(a.range,['1/2','1/2']);assert.equal(a.witness.feature,'face')
  assert.deepEqual(a.witness.point,xyz(1,1));assert.deepEqual(a.witness.normal,xyz(0,0,1))
  const edge=sweep(sphere('a',xyz(2,-3),xyz(0,4)),floor)
  assert.deepEqual(edge.range,['1/2','1/2']);assert.equal(edge.witness.feature,'edge_0_1')
  const vertex=sweep(sphere('a',xyz(-3,-4),xyz(3,4)),floor)
  assert.deepEqual(vertex.range,['4/5','4/5']);assert.equal(vertex.witness.feature,'vertex_0')
  const grazing=sweep(sphere('a',xyz(2,-2,1),xyz(0,4)),floor)
  assert.deepEqual(grazing.range,['1/2','1/2'])
  assert.equal(sweep(sphere('a',xyz(3,3,3),xyz(0,0,-6)),floor).status,'clear')
})
test('triângulo móvel e dupla face: orientação não altera tempo e normal',()=>{
  const a=sphere('a',xyz(1,1,3),xyz(0,0,-3)),b={...floor,velocity:xyz(0,0,1)}
  const r=sweep(a,b)
  assert.deepEqual(r.range,['1/2','1/2'])
  assert.deepEqual(r.witness.point,xyz(1,1,'1/2'))
  const rev=sweep(a,{...b,vertices:b.vertices.slice().reverse()})
  assert.deepEqual(rev.range,r.range);assert.deepEqual(rev.witness.normal,r.witness.normal)
  const below=sweep(sphere('a',xyz(1,1,-3),xyz(0,0,4)),floor)
  assert.deepEqual(below.witness.normal,xyz(0,0,-1))
})
test('validação de raios, triângulos, tempo e orçamento',()=>{
  const a=sphere('a',xyz(0))
  assert.equal(run('physicsSphereSweep',{...a,radius:'0'},floor,'1',24).diagnostic,'invalid_sphere_radius')
  assert.equal(run('physicsSphereSweep',a,{...floor,vertices:[z,z,z]},'1',24).diagnostic,'degenerate_physics_triangle')
  assert.equal(run('physicsSphereSweep',a,floor,'-1',24).status,'invalid')
  assert.equal(run('physicsSphereSweep',a,floor,'1',41).diagnostic,'invalid_sweep_bits')
})
test('impulsos de massas diferentes: conservação de momento e energia elástica',()=>{
  const b=[body('a',xyz(3,2),'1'),body('b',xyz(0,-1),'1/2')]
  const r=resolve(b,[contact('c','a','b',xyz(-2),'1')])
  assert.equal(r.status,'resolved')
  assert.deepEqual(velocities(r),{a:xyz(-1,2),b:xyz(2,-1)})
  assert.equal(r.contacts[0].before,'-6');assert.equal(r.contacts[0].after,'6')
  assert.deepEqual(r.contacts[0].impulse,xyz(-4))
})
test('contatos não ortogonais e restrição redundante: resultado canônico',()=>{
  const b=[body('a',xyz(-4,-1)),body('b',z,'0'),body('c',z,'0')]
  const c=[contact('c0','a','b',xyz(1)),contact('c1','a','c',xyz(1,1)),contact('c2','a','b',xyz(2))]
  const r=resolve(b,c)
  assert.equal(r.status,'resolved');assert.deepEqual(velocities(r).a,z)
  assert.deepEqual(r,resolve(b.slice().reverse(),c.slice().reverse()))
  assert.ok(r.contacts.every(x=>q.parse(x.after).n>=0n))
})
test('mais de oito contatos: iteração com certificado; paredes incompatíveis não inventam velocidade',()=>{
  const b=[body('wall',z,'0')],c=[]
  for(let i=0;i<9;i++){b.push(body('a'+i,xyz(-2)));c.push(contact('p'+i,'a'+i,'wall',xyz(1),'1'))}
  const r=resolve(b,c)
  assert.equal(r.status,'resolved');assert.equal(r.method,'projected_iterations_exact')
  assert.ok(r.contacts.every(x=>x.after==='2'))
  const blocked=resolve([body('a',z),body('left',xyz(1),'0'),body('right',xyz(-1),'0')],
    [contact('left','a','left',xyz(1)),contact('right','a','right',xyz(-1))])
  assert.equal(blocked.status,'review');assert.deepEqual(velocities(blocked).a,z)
  assert.equal(run('physicsResolveContacts',[body('a',z,'0'),body('b',z,'0')],[contact('c','a','b',xyz(1))],64).diagnostic,'immovable_contact_pair')
})
test('cena: três esferas em colisão simultânea, sem ordem artificial',()=>{
  const s=[sphere('a',xyz(-4),xyz(4)),sphere('b',xyz(0)),sphere('c',xyz(4),xyz(-4))]
  const r=step({spheres:s})
  assert.equal(r.status,'complete');assert.equal(r.events.length,1)
  assert.equal(r.events[0].time,'1/2');assert.equal(r.events[0].contacts.length,2)
  assert.deepEqual(r.scene.spheres.map(x=>x.velocity),[xyz(-4),z,xyz(4)])
  assert.deepEqual(r.scene.spheres.map(x=>x.position),[xyz(-4),z,xyz(4)])
  assert.deepEqual(r,step({spheres:s.slice().reverse()}))
})
test('cena: plano em movimento transmite velocidade, e eventos em sequência',()=>{
  const r=step({spheres:[sphere('a',xyz(1,1,3),xyz(0,0,-3))],triangles:[{...floor,velocity:xyz(0,0,1)}]})
  assert.equal(r.status,'complete');assert.equal(r.events[0].time,'1/2')
  assert.deepEqual(r.scene.spheres[0].velocity,xyz(0,0,5))
  assert.deepEqual(r.scene.spheres[0].position,xyz(1,1,4))
  const s=[sphere('a',xyz(0),xyz(4)),sphere('b',xyz(3)),sphere('c',xyz(6))]
  const chain=step({spheres:s})
  assert.equal(chain.status,'complete');assert.deepEqual(chain.events.map(e=>e.time),['1/4','1/2'])
  assert.deepEqual(chain.scene.spheres.map(x=>x.velocity),[z,z,xyz(4)])
})
const wallX=(id,x)=>triangle(id,[xyz(x,-20,-20),xyz(x,20,-20),xyz(x,0,20)])
const wallY=(id,y)=>triangle(id,[xyz(-20,y,-20),xyz(20,y,-20),xyz(0,y,20)])
test('cena: canto simultâneo e limite de eventos sem atravessar paredes',()=>{
  const r=step({spheres:[sphere('a',xyz(3,3),xyz(-4,-4))],triangles:[wallX('x',0),wallY('y',0)]})
  assert.equal(r.status,'complete');assert.equal(r.events[0].contacts.length,2)
  assert.deepEqual(r.scene.spheres[0].velocity,xyz(4,4));assert.equal(r.events[0].time,'1/2')
  const trapped=step({spheres:[sphere('a',xyz(2),xyz(4))],triangles:[wallX('left',0),wallX('right',4)],maxEvents:1})
  assert.equal(trapped.status,'review');assert.equal(trapped.diagnostic,'scene_event_budget')
  assert.equal(trapped.time,'1/4');assert.deepEqual(trapped.scene.spheres[0].position,xyz(3))
  assert.deepEqual(trapped.scene.spheres[0].velocity,xyz(-4))
})
test('cena: contato irracional e interpenetração bloqueiam avanço; tangência não repete evento',()=>{
  const a=sphere('a',xyz(0),xyz(4)),b=sphere('b',xyz(5,1))
  const r=step({spheres:[a,b]})
  assert.equal(r.status,'review');assert.equal(r.diagnostic,'nonrational_contact_time')
  assert.equal(r.time,'0');assert.deepEqual(r.scene.spheres[0].position,a.position)
  const overlap=step({spheres:[a,sphere('b',xyz(1))]})
  assert.equal(overlap.diagnostic,'initial_overlap');assert.equal(overlap.time,'0')
  const touch=step({spheres:[sphere('a',xyz(1,1,1),xyz(1,0,0))],triangles:[floor]})
  assert.equal(touch.status,'complete');assert.equal(touch.events.length,0)
})
test('lote de workers: novos cálculos determinísticos e limite de eventos',async()=>{
  const inputs=Array.from({length:12},(_,i)=>request('physicsSphereSweep',sphere('a',xyz(1,1,3+i),xyz(0,0,-20)),floor,'1',24))
  inputs.push(request('physicsSceneStep',{spheres:[sphere('a',xyz(0),xyz(4)),sphere('b',xyz(3))]},'1',24))
  const serial=await projectileBatch(inputs,{workers:1}),parallel=await projectileBatch(inputs,{workers:4})
  assert.deepEqual(serial,parallel);assert.ok(serial.every(r=>r.status==='verified'))
})
