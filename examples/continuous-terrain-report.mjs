import assert from 'node:assert/strict'
import {inspect} from '../src/queue/coordinator.mjs'
import {readTerrain,indexTerrain,terrainSummary,terrainAt,routeTerrain,advanceTerrainPath} from '../src/terrain.mjs'
import {buildTerrainIndex} from '../src/queue/terrain-index.mjs'
import {organicSkin,foldedSkin,terrainFixture} from './terrain-fixtures.mjs'
import {sweepingCreature} from './skinned-creatures.mjs'
import * as q from '../src/rational.mjs'

const elapsed=start=>Math.round(performance.now()-start)/1000
async function run(job){
  const start=performance.now()
  let rss=0,heap=0,workers=0
  const result=await inspect(job,{workers:2,blockSize:64,memoryBudgetMB:1024,onMemory:s=>{
    rss=Math.max(rss,s.rssMB);heap=Math.max(heap,...(s.heapMB??[]));workers=Math.max(workers,s.active??0)
  }})
  return {triangles:job.parts.reduce((n,p)=>n+p.mesh.faces.length,0),bones:job.rig.bones.length,
    seconds:elapsed(start),rssSampleMaxMiB:rss,workerHeapSampleMaxMiB:heap,maxActiveWorkers:workers,result}
}
const organic=await run(organicSkin(12,16))
assert.equal(organic.result.decision,'candidate')
const folded=await run(foldedSkin())
assert.equal(folded.result.rig.sampleDecision,'candidate');assert.equal(folded.result.decision,'reject')
const between=sweepingCreature();between.rig.steps=1;between.rig.continuous=true;between.rig.continuousContacts=true
const crossPart=await run(between)
assert.equal(crossPart.result.rig.sampleDecision,'candidate');assert.equal(crossPart.result.decision,'reject')
const harder=organicSkin();harder.rig.keys[1].angles[1]='1/4'
const review=await run(harder);assert.equal(review.result.decision,'review')
const raw=terrainFixture(128)
let start=performance.now()
const serialTerrain=readTerrain(raw),serial=indexTerrain(serialTerrain),serialSeconds=elapsed(start)
start=performance.now()
const {terrain,index}=await buildTerrainIndex(raw,{workers:4,blockSize:2048}),parallelSeconds=elapsed(start)
assert.deepEqual(terrainSummary(terrain,index),terrainSummary(serialTerrain,serial))
const routes=[]
let positionsChecked=0
start=performance.now()
for(let i=0;i<8;i++){
  // Two rows of NPCs approach the wall from opposite directions. Routes
  // must use its gap; movement is checked at 17 rational distances.
  const row=8+i*15,side=i%2===0
  const ax=side?2:125,bx=side?125:2,ay=row,by=127-row
  const from={face:2*(ay*128+ax),xy:[q.parse(String(4*(ax-64)+3)+'/4'),q.parse(String(4*(ay-64)+1)+'/4')]}
  const to={face:2*(by*128+bx)+1,xy:[q.parse(String(4*(bx-64)+1)+'/4'),q.parse(String(4*(by-64)+3)+'/4')]}
  const r=routeTerrain(terrain,from,to,q.parse('1'))
  assert.equal(r.status,'found')
  assert.ok(r.faces.every(id=>!terrain.blocked.has(id)))
  const path=r.points.map(v=>v.map(q.parse))
  for(let k=0;k<=16;k++){
    const step=advanceTerrainPath(path,q.mul(q.parse(r.cost),q.parse(String(k)+'/16')))
    const p=step.point.map(q.parse),hits=terrainAt(terrain,index,p.slice(0,2)).hits
    assert.ok(hits.some(h=>h.face===r.segmentFaces[step.segment]&&!h.blocked&&q.compare(h.point[2],p[2])===0))
    positionsChecked++
  }
  routes.push({npc:i,from:from.face,to:to.face,faces:r.faces.length,visited:r.visited,cost:r.cost,waypoints:r.points.length})
}
const routeSeconds=elapsed(start)
console.log(JSON.stringify({node:process.version,organic,folded,crossPart,review,terrain:{
  vertices:raw.vertices.length,faces:raw.faces.length,chunks:index.chunks.size,references:index.references,
  blocked:raw.blocked.length,workers:4,blockSize:2048,serialSeconds,parallelSeconds,identical:true,
  routes,positionsChecked,routeSeconds}},null,2))
