import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'

const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){const r=run(op,...args);assert.equal(r.status,'verified',r.diagnostic);return r.result}
const z=['0','0','0'],state=(v,p=z)=>({position:p,velocity:v})
const box=(id,min,max)=>({id,min,max})
const scene=(...boxes)=>({boxes,depth:18})

test('direção unitária racional, velocidade e norma simbólica',()=>{
  assert.deepEqual(calc('projectileVelocity',['3/5','4/5','0'],'10'),{velocity:['6','8','0'],speedSquared:'100',speed:'10'})
  assert.equal(run('projectileVelocity',['1','1','0'],'10').diagnostic,'direction_not_unit')
  assert.equal(run('projectileVelocity',['1','0','0'],'-1').status,'invalid')
  assert.deepEqual(calc('projectileAt',state(['1','1','0']),z,'0').speed,{sqrt:'2'})
})
test('arco 3D de aceleração constante, identidade e composição exatas',()=>{
  const s=state(['3','4','1'],['2','1','0']),a=['1','-2','3']
  const at=calc('projectileAt',s,a,'2')
  assert.deepEqual(at.position,['10','5','8'])
  assert.deepEqual(at.velocity,['5','0','7'])
  const half=calc('projectileAt',s,a,'1')
  assert.deepEqual(calc('projectileAt',{position:half.position,velocity:half.velocity},a,'1'),at)
  assert.equal(run('projectileAt',s,a,'-1').status,'invalid')
})
test('vento relativo e gravidade no passo congelado; estabilidade declarada',()=>{
  const s=state(['4','0','0'])
  const r=calc('projectileStep',s,{gravity:['0','-2','0'],wind:['0','6','0'],drag:'1/2'},'1/2')
  assert.deepEqual(r.acceleration,['-2','1','0'])
  assert.deepEqual(r.position,['7/4','1/8','0'])
  assert.deepEqual(r.velocity,['3','1/2','0'])
  assert.equal(r.model,'frozen_drag')
  assert.equal(run('projectileStep',s,{drag:'2'},'1').diagnostic,'drag_step_too_large')
  assert.equal(run('projectileStep',s,{drag:'-1'},'1').status,'invalid')
  assert.equal(run('projectileStep',s,{},'0').diagnostic,'invalid_time_step')
  assert.deepEqual(calc('projectileStep',s,{wind:['5','5','5']},'1').acceleration,z)
  assert.deepEqual(calc('projectileStep',s,{windAcceleration:['0','1','-1']},'1').acceleration,['0','1','-1'])
})
test('slabs: parede fina atravessada entre quadros, múltiplas caixas e empate',()=>{
  const s=state(['12','0','0'])
  const wall=box('a',['5','-1','-1'],['5','1','1']),late=box('late',['9','-1','-1'],['10','1','1'])
  const r=calc('projectileImpact',s,z,'1',scene(late,wall,{...wall,id:'b'}))
  assert.equal(r.method,'linear_slabs');assert.equal(r.status,'hit')
  assert.deepEqual(r.range,['5/12','5/12'])
  assert.deepEqual(r.witness.obstacles,['a','b'])
  assert.deepEqual(r.witness.state.position,['5','0','0'])
  assert.equal(calc('projectileImpact',s,z,'1',scene(box('off',['5','2','-1'],['6','3','1']))).status,'clear')
})
test('contato no instante inicial e movimento para trás',()=>{
  const b=scene(box('wall',['-3','-1','-1'],['-2','1','1']))
  assert.deepEqual(calc('projectileImpact',state(['-8','0','0']),z,'1',b).range,['1/4','1/4'])
  assert.deepEqual(calc('projectileImpact',state(z,['-5/2','0','0']),z,'1',b).range,['0','0'])
  assert.equal(calc('projectileImpact',state(z),z,'0',b).status,'clear')
})
test('raiz racional: arco cruza parede virtual; uma tangência isolada conta',()=>{
  const r=calc('projectileImpact',state(['10','4','0']),['0','-2','0'],'1',
    scene(box('wall',['5','0','-1'],['5','5','1'])))
  assert.equal(r.status,'hit');assert.equal(r.method,'rational_boundary_roots')
  assert.deepEqual(r.range,['1/2','1/2']);assert.deepEqual(r.witness.state.position,['5','7/4','0'])
  const graze=calc('projectileImpact',state(['2','2','0']),['0','-2','0'],'2',
    scene(box('ceiling',['0','1','-1'],['4','1','1'])))
  assert.deepEqual(graze.range,['1','1'])
  assert.equal(calc('projectileImpact',state(['2','2','0']),['0','-2','0'],'2',
    scene(box('above',['0','2','-1'],['4','3','1']))).status,'clear')
})
test('raiz irracional: intervalo certificado com testemunha dentro e revisão sem testemunha',()=>{
  // y=t². Entry into the volume at sqrt(2), not a rational time.
  const volume=scene(box('zone',['-1','2','-1'],['1','3','1']))
  const r=calc('projectileImpact',state(z),['0','2','0'],'2',volume)
  assert.equal(r.status,'hit');assert.equal(r.method,'quadratic_interval')
  const [l,h]=r.range.map(q.parse),two=q.parse('2')
  assert.ok(q.compare(q.mul(l,l),two)<0)
  assert.ok(q.compare(q.mul(h,h),two)>=0)
  assert.ok(q.compare(q.sub(h,l),q.parse('1/131072'))<=0)
  assert.ok(q.compare(q.parse(r.witness.state.position[1]),two)>=0)
  const plane=calc('projectileImpact',state(z),['0','2','0'],'2',scene(box('plane',['-1','2','-1'],['1','2','1'])))
  assert.equal(plane.status,'review');assert.equal(plane.witness,null)
  assert.equal(plane.diagnostic,'collision_depth_budget')
})
test('intervalos separados no tempo: caixas de alcance não são falsas colisões',()=>{
  const r=calc('projectileImpact',state(['1','0','0']),['0','2','0'],'2',
    scene(box('off',['0','2','-1'],['1','3','1'])))
  assert.equal(r.status,'clear')
})
test('reflexão de bola virtual: restituição, componente tangente e normal não unitária',()=>{
  const v=['4','-3','0'],n=['0','2','0']
  const r=calc('projectileBounce',v,n,'1/2','3/4')
  assert.deepEqual(r.velocity,['3','3/2','0'])
  assert.equal(r.bounced,true)
  assert.equal(calc('projectileBounce',['0','1','0'],n,'1','1').bounced,false)
  assert.equal(run('projectileBounce',v,z,'1','1').diagnostic,'zero_contact_normal')
  assert.equal(run('projectileBounce',v,n,'2','1').diagnostic,'coefficient_out_of_range')
  assert.equal(calc('projectileBounce',v,n,'1','1').speedSquared,'25')
})
test('traçado de vento variável e impacto no segundo passo, tempo global',()=>{
  const s=state(['0','0','0'])
  const r=calc('projectileTrace',s,[{windAcceleration:['2','0','0']},{windAcceleration:['-2','0','0']}],'1',2,scene())
  assert.equal(r.status,'clear')
  assert.deepEqual(r.samples.at(-1).position,['2','0','0'])
  assert.deepEqual(r.samples.at(-1).velocity,z)
  const impact=calc('projectileTrace',state(['4','0','0']),[{}],'1',3,scene(box('wall',['6','-1','-1'],['7','1','1'])))
  assert.equal(impact.completed,1)
  assert.deepEqual(impact.impact.range,['3/2','3/2'])
  assert.equal(impact.impact.witness.time,'3/2')
  assert.equal(impact.samples.length,2)
})
test('traçado determinístico, limite de precisão e dados inválidos',()=>{
  const args=[state(['4','1','0']),[{wind:['2','0','0'],drag:'1/3'}],'1/10',512,scene()]
  const r=calc('projectileTrace',...args)
  assert.equal(r.status,'review');assert.equal(r.diagnostic,'projectile_precision_budget')
  assert.ok(r.completed>0&&r.completed<512)
  assert.deepEqual(r,calc('projectileTrace',...args))
  assert.equal(run('projectileTrace',state(z),[{},{}],'1',3,scene()).diagnostic,'environment_count_mismatch')
  assert.equal(run('projectileTrace',state(z),[{}],'1',0,scene()).diagnostic,'invalid_projectile_steps')
  assert.equal(run('projectileImpact',state(z),z,'1',scene(box('bad',['1','0','0'],z))).diagnostic,'invalid_collider_bounds')
  const b=box('a',z,z)
  assert.equal(run('projectileImpact',state(z),z,'1',scene(b,b)).diagnostic,'invalid_collider_id')
})
