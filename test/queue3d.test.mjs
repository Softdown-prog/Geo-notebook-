import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspect,localAgent} from '../src/queue/coordinator.mjs'
import {creature,frame,organic} from '../examples/organic.mjs'
import {torus} from '../examples/torus.mjs'

async function state(t){
  const dir=await mkdtemp(join(tmpdir(),'queue-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return join(dir,'checkpoint.json')
}
test('retomada após pausa e ordem inversa produzem o mesmo relatório',async t=>{
  const checkpoint=await state(t),job=creature(),blockSize=64
  const paused=await inspect(job,{checkpoint,workers:2,blockSize,maxBlocks:5})
  assert.equal(paused.completed,5)
  assert.equal(paused.decision,'review')
  const saved=JSON.parse(await readFile(checkpoint,'utf8'))
  const agent=async({pending})=>{
    assert.ok(pending.every(t=>!saved.done[t.id]))
    return {ids:pending.slice(-6).reverse().map(t=>t.id)}
  }
  const resumed=await inspect(job,{checkpoint,workers:3,blockSize,agent})
  const serial=await inspect(job,{workers:1,blockSize})
  assert.deepEqual(resumed,serial)
  assert.deepEqual(serial.poses.map(p=>p.decision),['candidate','candidate','reject'])
  assert.deepEqual(serial.poses[2].contacts.map(h=>h.kind),['surface_contact','inside_sample'])
  assert.deepEqual(await inspect(job,{checkpoint,blockSize,agent:()=>assert.fail()}),serial)
})
test('checksum, troca de pose e exclusividade de escrita',async t=>{
  const checkpoint=await state(t),job=creature()
  await inspect(job,{checkpoint,maxBlocks:1})
  const original=JSON.parse(await readFile(checkpoint,'utf8'))
  job.poses[0][0]=frame(1,1)
  await assert.rejects(inspect(job,{checkpoint}),/checkpoint_mismatch/)
  original.done[0].pairs++
  await writeFile(checkpoint,JSON.stringify(original))
  await assert.rejects(inspect(creature(),{checkpoint}),/checkpoint_corrupt/)
  await writeFile(checkpoint+'.lock','test')
  await assert.rejects(inspect(job,{checkpoint}),{code:'EEXIST'})
})
test('plano de IA limitado a blocos pendentes e pausa',async()=>{
  const job=creature()
  for(const ids of [[0,0],[-1],[999],[]])await assert.rejects(
    inspect(job,{agent:()=>({ids})}),/invalid_agent_plan/)
  const paused=await inspect(job,{agent:()=>({pause:true})})
  assert.equal(paused.completed,0)
  assert.equal(paused.decision,'review')
  const tasks=[0,1].map(id=>({id,start:0,part:id,pose:1}))
  const plan=localAgent({pending:tasks,history:[{...tasks[1],pose:0,risk:2}]})
  assert.deepEqual(plan.ids,[1,0])
})
test('blocos separados preservam a detecção de autointerseção',async()=>{
  const mesh=torus(16,8)
  mesh.vertices[0]=['1800','0','100']
  const job={parts:[{name:'anel',mesh}],poses:[[frame(0,0)]]}
  const r=await inspect(job,{blockSize:4})
  assert.equal(r.decision,'reject')
  const hit=r.poses[0].contacts[0]
  assert.equal(hit.kind,'self_intersection')
  assert.notEqual(Math.floor(hit.faces[0]/4),Math.floor(hit.faces[1]/4))
})
test('contenção total sem contato entre superfícies',async()=>{
  const parts=[{name:'corpo',mesh:organic(16,16,6000,1600)},
    {name:'interno',mesh:organic(6,8,500,100)}]
  const r=await inspect({parts,poses:[[frame(0,0),frame(2700,0)]]})
  assert.deepEqual(r.poses[0].contacts,[{parts:['interno','corpo'],kind:'inside_sample'}])
})
test('erros de hierarquia, limites e falha geométrica do worker',async()=>{
  const job=creature()
  await assert.rejects(inspect(job,{workers:0}),/invalid_limits/)
  job.parts[1].parent=1
  await assert.rejects(inspect(job),/invalid_parent/)
  job.parts[1].parent=0
  job.parts[0].mesh.faces[0][1]=-1
  await assert.rejects(inspect(job),/invalid_vertex_index/)
})
