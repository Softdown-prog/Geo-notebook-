import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {inspect} from '../src/queue/coordinator.mjs'
import {gentleSkin,organicSkin,terrainFixture,foldedSkin} from '../examples/terrain-fixtures.mjs'
import {sweepingCreature} from '../examples/skinned-creatures.mjs'
import {blendedCreature} from '../examples/rig-maps-creatures.mjs'
import {readTerrain,indexTerrain,terrainSummary,terrainAt,routeTerrain} from '../src/terrain.mjs'
import {buildTerrainIndex} from '../src/queue/terrain-index.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as q from '../src/rational.mjs'
const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){const r=run(op,...args);assert.equal(r.status,'verified',r.diagnostic);return r.result}

test('continuidade com pesos variáveis: certificado completo de pares incidentes',async()=>{
  const r=await inspect(gentleSkin(),{blockSize:4})
  assert.equal(r.decision,'candidate')
  const i=r.rig.intervals[0]
  assert.equal(i.reason,'continuous_surface_separation')
  assert.equal(i.deformation.affine,false)
  assert.equal(i.deformation.contacts.certified,6)
  assert.equal(i.deformation.contacts.unresolved,0)
})
test('pele orgânica: faces incidentes e não incidentes, checkpoint e ordem determinística',async t=>{
  const job=organicSkin(),dir=await mkdtemp(join(tmpdir(),'geo-contact-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const opts={blockSize:32,checkpoint:join(dir,'checkpoint.json')}
  const paused=await inspect(job,{...opts,workers:1,maxBlocks:7})
  assert.equal(paused.complete,false)
  assert.equal(paused.decision,'review')
  assert.equal(paused.rig.intervals[0].deformation.blocks,1)
  const r=await inspect(job,{...opts,workers:2})
  assert.deepEqual(r,await inspect(job,{blockSize:32,workers:1,agent:({pending})=>({ids:pending.slice(-8).reverse().map(x=>x.id)})}))
  assert.equal(r.decision,'candidate')
  const c=r.rig.intervals[0].deformation.contacts
  assert.ok(c.pairs>100);assert.equal(c.pairs,c.certified);assert.equal(c.partial,false)
})
test('contato entre peças oculto pelos extremos, detecção em tempo racional',async()=>{
  const job=sweepingCreature()
  job.rig.steps=1;job.rig.continuous=true;job.rig.continuousContacts=true
  const r=await inspect(job,{blockSize:128})
  assert.deepEqual(r.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(r.decision,'reject')
  const i=r.rig.intervals[0]
  assert.equal(i.reason,'continuous_contact')
  assert.ok(i.deformation.contacts.witnesses.some(w=>w.kind==='continuous_surface_contact'&&w.t==='1/2'))
})
test('autointerseção contínua em uma única pele ponderada, extremos válidos',async()=>{
  const r=await inspect(foldedSkin(),{blockSize:4})
  assert.deepEqual(r.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(r.decision,'reject')
  assert.ok(r.rig.intervals[0].deformation.contacts.witnesses.some(w=>w.kind==='continuous_self_intersection'&&w.parts[0]===w.parts[1]))
})
test('limite de subdivisão: amostras válidas não liberam pares inconclusivos',async()=>{
  const job=organicSkin();job.rig.keys[1].angles[1]='1/4'
  const r=await inspect(job,{blockSize:64})
  assert.equal(r.rig.sampleDecision,'candidate')
  assert.equal(r.decision,'review')
  const c=r.rig.intervals[0].deformation.contacts
  assert.ok(c.unresolved>0);assert.equal(c.witnesses.length,0)
})
test('certificado afim preservado, opção inválida rejeitada',async()=>{
  const job=blendedCreature();job.rig.continuousContacts=true
  const r=await inspect(job,{blockSize:128})
  assert.equal(r.decision,'candidate')
  assert.equal(r.rig.intervals[0].reason,'shared_positive_affine')
  assert.ok(r.rig.intervals[0].deformation.contacts.affineBlocks>0)
  job.rig.continuous=false
  await assert.rejects(inspect(job),/continuous_contacts_require_intervals/)
})
const ramp={vertices:[['-1','-1','0'],['0','-1','0'],['-1','0','0'],['0','0','1']],
  faces:[[0,1,2],[1,3,2]],chunkSize:['1','1']}
test('índice fechado: limites negativos e ponto na aresta compartilhada',()=>{
  const r=calc('terrainChunks',ramp)
  assert.equal(r.chunks,4)
  assert.equal(r.references,8)
  const a=calc('terrainAt',ramp,['-1/2','-1/2'])
  assert.equal(a.chunk,'-1,-1')
  assert.deepEqual(a.hits.map(h=>h.point),[['-1/2','-1/2','0'],['-1/2','-1/2','0']])
  assert.equal(calc('terrainAt',ramp,['0','0']).hits[0].point[2],'1')
  assert.equal(calc('terrainAt',ramp,['1','1']).hits.length,0)
})
test('camadas de terreno distintas: não escolher andar ou ligação por coincidência XY',()=>{
  const stacked={...ramp,vertices:[...ramp.vertices,...ramp.vertices.slice(0,3).map(([x,y])=>[x,y,'9'])],faces:[ramp.faces[0],[4,5,6]]}
  const r=calc('terrainAt',stacked,['-3/4','-3/4'])
  assert.deepEqual(r.hits.map(h=>h.point[2]),['9','0'])
  assert.equal(calc('terrainRoute',stacked,{face:0,xy:['-3/4','-3/4']},{face:1,xy:['-3/4','-3/4']},'1').status,'unreachable')
})
test('rota 3D respeita inclinação, bloqueios, portais e avanço sobre a superfície',()=>{
  const a={face:0,xy:['-9/10','-9/10']},b={face:1,xy:['-1/10','-1/10']}
  assert.equal(calc('terrainRoute',ramp,a,b,'1').status,'blocked_endpoint')
  assert.equal(calc('terrainRoute',{...ramp,blocked:[1]},a,b,'2').status,'blocked_endpoint')
  const r=calc('terrainRoute',ramp,a,b,'2')
  assert.equal(r.status,'found')
  assert.deepEqual(r.faces,[0,1])
  assert.deepEqual(r.segmentFaces,[0,0,1,1])
  assert.equal(r.cost,'12/5')
  for(let i=0;i<=24;i++){
    const step=calc('terrainAdvance',r.points,String(i)+'/10')
    const on=calc('terrainAt',ramp,step.point.slice(0,2)).hits
    assert.ok(on.some(h=>h.face===r.segmentFaces[step.segment]&&h.point[2]===step.point[2]))
  }
  assert.equal(calc('terrainAdvance',r.points,'100').arrived,true)
  assert.equal(run('terrainAdvance',r.points,'-1').diagnostic,'negative_travel_distance')
})
test('malha inválida e explosão de referências são rejeitadas',()=>{
  assert.equal(run('terrainChunks',{...ramp,faces:[[0,1,1]]}).diagnostic,'invalid_terrain_face')
  assert.equal(run('terrainChunks',{...ramp,faces:[[0,1,2],[2,1,0]]}).diagnostic,'duplicate_terrain_face')
  assert.equal(run('terrainChunks',{...ramp,chunkSize:['1/10000','1/10000']}).diagnostic,'face_chunk_limit')
  assert.equal(run('terrainChunks',{...ramp,vertices:[['0','0','0'],['0','0','1'],['0','1','0']],faces:[[0,1,2]]}).diagnostic,'degenerate_terrain_projection')
  assert.equal(run('terrainRoute',ramp,{face:0,xy:['0','0']},{face:1,xy:['0','0']},'2').diagnostic,'point_outside_face')
})
test('workers de chunks produzem índice idêntico e rota contorna parede de faces bloqueadas',async()=>{
  const raw=terrainFixture(16),terrain=readTerrain(raw),serial=indexTerrain(terrain)
  const parallel=await buildTerrainIndex(raw,{workers:3,blockSize:71})
  assert.deepEqual(terrainSummary(parallel.terrain,parallel.index),terrainSummary(terrain,serial))
  const route=routeTerrain(parallel.terrain,{face:0,xy:['-31/4','-63/8'].map(q.parse)},
    {face:raw.faces.length-1,xy:['61/8','63/8'].map(q.parse)},q.parse('1'))
  assert.equal(route.status,'found')
  assert.ok(route.faces.every(i=>!raw.blocked.includes(i)))
  assert.equal(route.segmentFaces.length,route.points.length-1)
  for(let i=0;i<route.segmentFaces.length;i++){
    const p=route.points[i].map(q.parse),r=terrainAt(terrain,serial,p.slice(0,2))
    assert.ok(r.hits.some(h=>h.face===route.segmentFaces[i]&&q.compare(h.point[2],p[2])===0))
  }
  await assert.rejects(buildTerrainIndex(raw,{workers:0}),/invalid_terrain_workers/)
})
