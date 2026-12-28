import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {inspect} from '../src/queue/coordinator.mjs'
import {swimmer,sweepingCreature,rigidCreature} from '../examples/skinned-creatures.mjs'
import {readRig,readSkin,bonePose,skinMesh} from '../src/rig.mjs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){
  const r=run(op,...args)
  assert.equal(r.status,'verified',r.diagnostic)
  return r.result
}
const zero=['0','0','0']
const tetra={vertices:[['2','0','0'],['3','0','0'],['2','1','0'],['2','0','1']],
  faces:[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]}
const rig={bones:[{name:'raiz',offset:zero},
  {name:'junta',parent:0,offset:['1','0','0'],axis:'z',min:'-1',max:'1'}],
  keys:[{angles:['0','0'],root:zero},{angles:['0','1'],root:['3','-2','0']}],steps:2}
const part={mesh:tetra,weights:tetra.vertices.map(()=>[[0,'1/4'],[1,'3/4']])}
test('arco racional conserva norma, determinante e quadrantes',()=>{
  const m=calc('arcRotation4','z','0','1','1/2')
  assert.deepEqual(calc('transformPoint3',m,['1','0','0']),['3/5','4/5','0'])
  assert.equal(calc('dot3',['3/5','4/5','0'],['3/5','4/5','0']),'1')
  assert.equal(calc('determinant3',...m.slice(0,3).map(r=>r.slice(0,3))),'1')
  const half=calc('arcRotation4','x','-1','1','1/2')
  assert.deepEqual(calc('transformPoint3',half,['0','1','0']),['0','1','0'])
  assert.equal(run('arcRotation4','z','0','1','2').diagnostic,'invalid_arc_time')
  assert.equal(run('arcRotation4','w','0','1','1/2').diagnostic,'invalid_arc_axis')
})
test('bind pose, translação da raiz, pivô e mistura 1/4 + 3/4 exatas',()=>{
  const rest=calc('skinFrame',rig,part,{segment:0,t:'0'})
  assert.deepEqual(rest,tetra)
  const bent=calc('skinFrame',rig,part,{segment:0,t:'1'})
  assert.deepEqual(bent.vertices[0],['17/4','-5/4','0'])
  assert.deepEqual(bent.faces,tetra.faces)
})
test('pesos inválidos, limite da junta e hierarquia',()=>{
  for(const [weights,diagnostic] of [
    [[[0,'1/4'],[1,'1/4']],'skin_weights_not_one'],
    [[[0,'1'],[0,'1']],'invalid_weight_bone'],
    [[[0,'-1'],[1,'2']],'nonpositive_skin_weight'],
    [[[2,'1']],'invalid_weight_bone']
  ]){
    assert.equal(run('skinFrame',rig,{...part,weights:tetra.vertices.map(()=>weights)},{segment:0,t:'0'}).diagnostic,diagnostic)
  }
  const bad=structuredClone(rig);bad.bones[1].parent=1
  assert.equal(run('skinFrame',bad,part,{segment:0,t:'0'}).diagnostic,'invalid_bone_parent')
  bad.bones[1].parent=0;bad.keys[1].angles[1]='2'
  assert.equal(run('skinFrame',bad,part,{segment:0,t:'1'}).diagnostic,'rig_joint_limit')
})
test('quatro influências, cadeia de três níveis e pose de repouso',()=>{
  const data={bones:Array.from({length:4},(_,i)=>({name:'osso'+i,...(i?{parent:i-1}:{}),offset:[String(i),'0','0']})),
    keys:[{angles:['0','0','0','0'],root:['5','0','0']}],steps:1}
  const r=readRig(data),s=readSkin({mesh:tetra,weights:tetra.vertices.map(()=>[[0,'1/4'],[1,'1/4'],[2,'1/4'],[3,'1/4']])},4)
  assert.deepEqual(skinMesh(r,s,bonePose(r,{segment:0,t:'0'})).vertices[0],['7','0','0'])
})
test('criatura flexível: checkpoint, trabalhadores e amostras iguais',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'geo-rig-'));t.after(()=>rm(dir,{recursive:true,force:true}))
  const checkpoint=join(dir,'rig.json'),job=swimmer(10,8),opts={checkpoint,blockSize:64}
  const paused=await inspect(job,{...opts,maxBlocks:4})
  assert.equal(paused.completed,4);assert.equal(paused.complete,false)
  const resumed=await inspect(job,{...opts,workers:2})
  assert.deepEqual(resumed,await inspect(job,{workers:1,blockSize:64,agent:({pending})=>({ids:pending.slice(-8).reverse().map(t=>t.id)})}))
  assert.equal(resumed.rig.sampleDecision,'candidate')
  assert.equal(resumed.decision,'review')
  assert.equal(resumed.frames.length,9)
  assert.ok(resumed.rig.intervals.every(i=>i.reason==='continuous_skinning_not_certified'))
})
test('arco com colisão no meio e arco rígido certificado',async()=>{
  const a=await inspect(sweepingCreature())
  assert.deepEqual(a.poses.map(p=>p.decision),['candidate','candidate','reject','candidate','candidate'])
  assert.equal(a.poses[2].contacts[0].kind,'surface_contact')
  assert.equal(a.decision,'reject')
  const b=await inspect(rigidCreature())
  assert.equal(b.decision,'candidate')
  assert.ok(b.rig.intervals.every(i=>i.reason==='shared_rigid_arc'))
})
test('colapso de skinning rejeita quadro sem abandonar os outros',async()=>{
  const job={rig:{bones:[{name:'root',offset:zero},
    {name:'a',parent:0,offset:zero,axis:'z',min:'-1',max:'1'},
    {name:'b',parent:0,offset:zero,axis:'z',min:'-1',max:'1'}],
    keys:[{angles:['0','0','0'],root:zero},{angles:['0','1','-1'],root:zero}],steps:2},
    parts:[{name:'pele',mesh:tetra,weights:tetra.vertices.map(()=>[[1,'1/2'],[2,'1/2']])}]}
  const r=await inspect(job)
  assert.equal(r.complete,true)
  assert.deepEqual(r.poses.map(p=>p.decision),['candidate','candidate','reject'])
  assert.equal(r.poses[2].invalid[0].diagnostic,'duplicate_vertex')
})
test('exporta quadro racional e OBJ quantizado',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'geo-export-'));t.after(()=>rm(dir,{recursive:true,force:true}))
  const p=join(dir,'job.json')
  await writeFile(p,JSON.stringify(swimmer(10,8)))
  const cwd=new URL('../',import.meta.url)
  const a=spawnSync(process.execPath,['examples/rig-export.mjs',p,'2','json'],{cwd,encoding:'utf8'})
  assert.equal(a.status,0,a.stderr)
  const r=JSON.parse(a.stdout)
  assert.deepEqual(r.frame,{segment:0,t:'1/2'})
  assert.equal(r.parts[0].mesh.faces.length,160)
  const b=spawnSync(process.execPath,['examples/rig-export.mjs',p,'2','obj'],{cwd,encoding:'utf8'})
  assert.equal(b.status,0,b.stderr)
  assert.equal(b.stdout.split('\n').filter(line=>line.startsWith('f ')).length,160)
})
test('a topologia da pose de ligação é validada antes da fila',async()=>{
  const job=rigidCreature()
  job.parts[0].mesh.faces[0]=job.parts[0].mesh.faces[1].slice()
  await assert.rejects(inspect(job),/duplicate_face|non_manifold_edge|inconsistent_winding/)
})
