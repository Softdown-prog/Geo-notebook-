import test from 'node:test'
import assert from 'node:assert/strict'
import {inspect} from '../src/queue/coordinator.mjs'
import {organic,frame} from '../examples/organic.mjs'
import {movingPair} from '../src/queue/motion.mjs'
import {memoryPlan} from '../src/queue/memory.mjs'
import {vector,cross3,sub3} from '../src/geometry3d.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const tri=(p,e,id)=>{
  p=p.map(v=>vector(v.map(String)));const end=e.map(v=>vector(v.map(String)))
  return {p,end,ids:[id,id+1,id+2],n:cross3(sub3(p[1],p[0]),sub3(p[2],p[0]))}
}
test('CCD exata em triângulos transladados, tangência e miss',()=>{
  const p=[[0,0,0],[2,0,0],[0,2,0]],a=tri(p,p,0)
  const b=p.map(([x,y,z])=>[x,y,z-1]),c=p.map(([x,y,z])=>[x,y,z+2])
  assert.deepEqual(movingPair(a,tri(b,c,3)),{status:'collision',time:'1/3'})
  assert.deepEqual(movingPair(a,tri(b.map(([x,y,z])=>[x+3,y,z]),c.map(([x,y,z])=>[x+3,y,z]),3)),{status:'clear'})
  assert.deepEqual(movingPair(a,tri([[4,0,0],[6,0,0],[4,2,0]],[[2,0,0],[4,0,0],[2,2,0]],3)),{status:'collision',time:'1'})
})
test('interpolação não translacional prova separação ou registra testemunha',()=>{
  const p=[[0,0,0],[2,0,0],[0,2,0]],a=tri(p,p,0)
  const b=[[0,0,-1],[2,0,-1],[0,2,-1]],c=[[0,0,1],[3,0,1],[0,3,1]]
  assert.deepEqual(movingPair(a,tri(b,c,3)),{status:'collision',time:'1/2'})
  assert.deepEqual(movingPair(a,tri(b,c.map(([x,y,z])=>[x+6,y,z]),3)),{status:'clear'})
})
function job(){
  const mesh=organic(6,8,1000,250)
  return {motion:'worldLinear',parts:[{name:'root',mesh},{name:'slider',mesh,parent:0}],
    skeleton:{joints:[{type:'root'},{type:'slider',axis:'y',anchor:['0','0','0'],min:'-1000',max:'1000'}]},
    poses:[[frame(0,0),frame(0,-1000)],[frame(0,0),frame(0,1000)]]}
}
test('checkpoint com intervalos e colisão ausente nos extremos',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'geom-motion-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const checkpoint=join(dir,'state.json')
  const input=job(),opts={blockSize:24,checkpoint}
  const partial=await inspect(input,{...opts,maxBlocks:17})
  assert.equal(partial.completed,17)
  assert.equal(partial.intervals[0].pending,4)
  const resumed=await inspect(input,{...opts,workers:3,agent:({pending})=>({ids:pending.slice(-4).map(t=>t.id)})})
  assert.deepEqual(resumed,await inspect(input,{blockSize:24,workers:1}))
  assert.equal(resumed.skeleton,'keyframes_validated')
  assert.deepEqual(resumed.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(resumed.intervals[0].contacts[0].kind,'continuous_contact')
  assert.equal(resumed.decision,'reject')
})
test('interpolação singular não libera malha',async()=>{
  const mesh=organic(5,8,1000,250)
  const r=await inspect({motion:'worldLinear',parts:[{name:'root',mesh}],poses:[[frame(0,0)],[frame(0,0,-1,0)]]})
  assert.deepEqual(r.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(r.intervals[0].decision,'review')
})
test('validar raiz, eixo, âncora, rigidez, limites do slider e dobradiça',async()=>{
  const j=job();j.skeleton.joints[1].max='999'
  await assert.rejects(inspect(j),/joint_limit_exceeded/)
  const k=job();k.poses[1][1][0][3]='1'
  await assert.rejects(inspect(k),/joint_anchor_mismatch/)
  k.poses[1][1][0][0]='2'
  await assert.rejects(inspect(k),/non_rigid_joint/)
  const l=job();delete l.parts[1].parent
  await assert.rejects(inspect(l),/skeleton_root_count/)
  const h=job();h.skeleton.joints[1]={type:'hinge',axis:'z',anchor:['2000','0','0'],min:'-1',max:'1'}
  h.poses=[[frame(0,0),frame(2000,0)],[frame(0,0),frame(2000,0,0,1)]]
  const r=await inspect(h)
  assert.equal(r.decision,'candidate')
  h.skeleton.joints[1].max='1/2'
  await assert.rejects(inspect(h),/joint_limit_exceeded/)
})
test('memória admite apenas o que cabe e pausa sem aprovar trabalho',async()=>{
  const base={requested:8,faces:100000,budgetMB:1024,rssMB:128,availableMB:4096,active:0}
  assert.equal(memoryPlan(base).count,1)
  assert.equal(memoryPlan({...base,budgetMB:512}).count,0)
  assert.equal(memoryPlan({...base,rssMB:1200}).count,0)
  const r=await inspect(job(),{memoryBudgetMB:128})
  assert.equal(r.complete,false);assert.equal(r.paused,'memory_budget')
  assert.equal(r.decision,'review')
  assert.equal(r.completed,0)
})
test('pressão de memória preserva blocos do checkpoint e permite retomada',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'geom-budget-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const checkpoint=join(dir,'state.json'),input=job()
  const first=await inspect(input,{checkpoint,maxBlocks:1,blockSize:64})
  const stopped=await inspect(input,{checkpoint,memoryBudgetMB:128,blockSize:64})
  assert.equal(stopped.completed,first.completed)
  assert.equal(stopped.paused,'memory_budget')
  assert.equal(stopped.complete,false)
  const resumed=await inspect(input,{checkpoint,blockSize:64})
  assert.deepEqual(resumed,await inspect(input,{blockSize:64,workers:1}))
})
test('junta fixa rejeita giro e movimento contínuo não reconhecido é inválido',async()=>{
  const j=job()
  j.skeleton.joints[1]={type:'fixed',anchor:['2000','0','0']}
  j.poses=[[frame(0,0),frame(2000,0)],[frame(0,0),frame(2000,0,0,1)]]
  await assert.rejects(inspect(j),/joint_rotation_forbidden/)
  j.motion='unknown'
  await assert.rejects(inspect(j),/invalid_motion/)
})
