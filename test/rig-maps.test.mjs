import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {inspect} from '../src/queue/coordinator.mjs'
import {unitNormal9} from '../src/smooth.mjs'
import {ribbonCreature,blendedCreature} from '../examples/rig-maps-creatures.mjs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){
  const r=run(op,...args);assert.equal(r.status,'verified',r.diagnostic);return r.result
}
const zero=['0','0','0']
const tetra={vertices:[['0','0','0'],['1','0','0'],['0','1','0'],['0','0','1']],
  faces:[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]}
const identity4=[['1','0','0','0'],['0','1','0','0'],['0','0','1','0'],['0','0','0','1']]
const turn=[['0','-1','0'],['1','0','0'],['0','0','1']]
const rig={bones:[{name:'root',offset:['1','2','0'],bindRotation:turn},
  {name:'child',parent:0,offset:['3','0','0'],axis:'x',min:'-1',max:'1',bindRotation:turn}],
  keys:[{angles:['0','0'],root:zero},{angles:['0','1'],root:['2','0','0']}],steps:1}
test('bind orientado, pivôs mundiais e inversas em ambas as ordens',()=>{
  const b=calc('boneBindings',rig)
  assert.deepEqual(b[1].bind,[['-1','0','0','1'],['0','-1','0','5'],['0','0','1','0'],['0','0','0','1']])
  for(const m of b){
    assert.deepEqual(calc('compose4',m.bind,m.inverseBind),identity4)
    assert.deepEqual(calc('compose4',m.inverseBind,m.bind),identity4)
  }
  const part={mesh:tetra,weights:tetra.vertices.map(()=>[[0,'1/3'],[1,'2/3']])}
  assert.deepEqual(calc('skinFrame',rig,part,{segment:0,t:'0'}),tetra)
  const rigid={mesh:tetra,weights:tetra.vertices.map(()=>[[1,'1']])}
  // Joint axis x in child rest coordinates, i.e. negative world x.
  assert.deepEqual(calc('skinFrame',rig,rigid,{segment:0,t:'1'}).vertices[0],['2','5','5'])
})
test('bind rejeita reflexão, escala, cisalhamento e matriz malformada',()=>{
  for(const m of [[['-1','0','0'],['0','1','0'],['0','0','1']],
    [['2','0','0'],['0','1','0'],['0','0','1']],
    [['1','1','0'],['0','1','0'],['0','0','1']],[]]){
    const bad=structuredClone(rig);bad.bones[0].bindRotation=m
    assert.equal(run('boneBindings',bad).status,'invalid')
  }
})
test('normais suaves exatas, unitárias apenas por aproximação de exportação',()=>{
  const n=calc('smoothNormals3',tetra)
  assert.deepEqual(n.directions[0],['-1','-1','-1'])
  assert.deepEqual(n.directions[1],['1','0','0'])
  assert.equal(n.decision,'review')
  assert.ok(n.misalignedCorners.length>0)
  assert.deepEqual(unitNormal9(n.directions[0]),['-0.577350269','-0.577350269','-0.577350269'])
  assert.throws(()=>unitNormal9(zero),/zero_normal/)
  const r=calc('skinFrame',rig,{mesh:tetra,smooth:true,weights:tetra.vertices.map(()=>[[1,'1']])},{segment:0,t:'1'})
  assert.deepEqual(r.smoothNormals,calc('smoothNormals3',{vertices:r.vertices,faces:r.faces}))
  const invalid=structuredClone(tetra);invalid.faces[0][0]=100
  assert.equal(run('smoothNormals3',invalid).status,'invalid')
})
test('deformação afim comum certificada em todo intervalo, colapso oculto rejeitado',async()=>{
  const good=await inspect(blendedCreature(),{blockSize:128})
  assert.equal(good.decision,'candidate')
  assert.equal(good.rig.intervals[0].reason,'shared_positive_affine')
  assert.equal(good.rig.intervals[0].deformation.certified,288)
  const bad=await inspect(blendedCreature(true),{blockSize:128})
  assert.deepEqual(bad.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(bad.decision,'reject')
  assert.equal(bad.rig.intervals[0].reason,'continuous_zero_area')
  assert.ok(bad.rig.intervals[0].deformation.witnesses.every(w=>w.t==='1/2'))
  // One vertex on the joint origin has different weights; a general
  // variable-weight path still has the same unsampled collapse.
  const mixed=blendedCreature(true);mixed.parts[0].weights[0]=[[0,'1']]
  const general=await inspect(mixed,{blockSize:128})
  assert.deepEqual(general.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(general.rig.intervals[0].reason,'continuous_zero_area')
})
test('uma singularidade não diádica sem testemunha continua em revisão',async()=>{
  const job=blendedCreature(true)
  job.rig.keys[0].angles=['0','0','0']
  const r=await inspect(job,{blockSize:128})
  assert.deepEqual(r.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(r.decision,'review')
  assert.ok(r.rig.intervals[0].deformation.unresolved>0)
  assert.equal(r.rig.intervals[0].deformation.witnesses.length,0)
})
test('pele com pesos variáveis: prova local, sem prometer ausência de contatos; retomada',async t=>{
  const job=ribbonCreature(10,10),dir=await mkdtemp(join(tmpdir(),'geo-rig-map-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const checkpoint=join(dir,'state.json'),opts={checkpoint,blockSize:128}
  const paused=await inspect(job,{...opts,maxBlocks:45})
  assert.equal(paused.complete,false)
  assert.equal(paused.completed,45)
  assert.ok(paused.rig.intervals.some(i=>i.deformation.blocks>0))
  assert.equal(paused.decision,'review')
  const resumed=await inspect(job,{...opts,workers:2})
  assert.deepEqual(resumed,await inspect(job,{workers:1,blockSize:128,agent:({pending})=>({ids:pending.slice(-8).reverse().map(x=>x.id)})}))
  assert.equal(resumed.rig.sampleDecision,'candidate')
  assert.equal(resumed.decision,'review')
  assert.ok(resumed.rig.intervals.every(i=>i.deformation.pending===0&&i.deformation.certified+i.deformation.unresolved===680))
  assert.ok(resumed.rig.intervals.some(i=>i.reason==='continuous_faces_nonzero_contacts_unresolved'))
  assert.ok(resumed.poses.every(p=>p.smooth.every(s=>!s.zero&&!s.misaligned)))
})
test('OBJ com normais exporta índices corretos e componentes aproximados',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'geo-smooth-'));t.after(()=>rm(dir,{recursive:true,force:true}))
  const job=blendedCreature(),p=join(dir,'job.json'),obj=join(dir,'frame.obj')
  await writeFile(p,JSON.stringify(job))
  const cwd=new URL('../',import.meta.url)
  const result=spawnSync(process.execPath,['examples/rig-export.mjs',p,'1','obj'],{cwd,encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  assert.equal(result.stdout.split('\n').filter(l=>l.startsWith('vn ')).length,job.parts[0].mesh.vertices.length)
  assert.match(result.stdout,/^f \d+\/\/\d+ \d+\/\/\d+ \d+\/\/\d+$/m)
  await writeFile(obj,result.stdout)
  const check=spawnSync(process.execPath,['examples/mesh-check.mjs',obj],{cwd,encoding:'utf8'})
  const report=JSON.parse(check.stdout)
  // Older geometry checker intentionally reports rounded nonunit normals for review.
  assert.equal(report.status,'verified')
  assert.equal(report.result.normals.source,'provided')
  assert.equal(report.decision,'review')
})
const iso={origin:['640','360'],x:['32','16'],y:['-32','16'],z:['0','-24']}
test('projeção isométrica e volta exata com altitude conhecida',()=>{
  const p=['5/2','-7/3','3/4'],screen=calc('mapProject',iso,p)
  assert.deepEqual(screen,['2384/3','1034/3'])
  assert.deepEqual(calc('mapUnproject',iso,screen,p[2]),p)
  const basis={origin:['10','-5'],x:['2','0'],y:['0','-3']}
  assert.deepEqual(calc('mapUnproject',basis,calc('mapProject',basis,p),p[2]),p)
  assert.equal(run('mapUnproject',{...iso,y:iso.x},screen,'0').diagnostic,'singular_map_basis')
})
test('tiles e chunks: limites negativos, frações e origem arbitrária',()=>{
  const grid={origin:['0','0'],tileSize:['32','16'],chunkSize:['16','16']}
  assert.deepEqual(calc('mapCell',grid,['-1/2','256']),{tile:['-1','16'],chunk:['-1','1'],
    inChunk:['15','0'],fraction:['63/64','0'],tileOrigin:['-32','256']})
  assert.deepEqual(calc('mapCell',grid,['-512','-256']).inChunk,['0','0'])
  assert.deepEqual(calc('mapCell',{...grid,origin:['10','20']},['10','20']).fraction,['0','0'])
  assert.equal(run('mapCell',{...grid,chunkSize:['1/2','16']},['0','0']).diagnostic,'invalid_chunk_size')
  assert.equal(run('mapCell',{...grid,tileSize:['0','16']},['0','0']).diagnostic,'invalid_tile_size')
})
test('altura baricêntrica, aresta compartilhada, fora do triângulo e parede vertical',()=>{
  const a=['0','0','0'],b=['4','0','4'],c=['0','4','8']
  assert.deepEqual(calc('mapHeightAt',a,b,c,['1','1']),{inside:true,weights:['1/2','1/4','1/4'],height:'3'})
  assert.equal(calc('mapHeightAt',c,b,a,['2','2']).height,'6')
  assert.equal(calc('mapHeightAt',a,b,c,['4','4']).height,null)
  assert.equal(run('mapHeightAt',a,b,['4','0','0'],['1','0']).diagnostic,'degenerate_terrain_projection')
})
