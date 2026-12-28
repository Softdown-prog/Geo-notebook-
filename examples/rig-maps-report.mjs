import {inspect} from '../src/queue/coordinator.mjs'
import {verify} from '../src/verify.mjs'
import {ribbonCreature,blendedCreature} from './rig-maps-creatures.mjs'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

if(process.argv.includes('--job'))console.log(JSON.stringify(ribbonCreature(48,24)))
else{
  async function run(job){
    const start=performance.now()
    let rss=0,heap=0,workers=0
    const result=await inspect(job,{workers:2,blockSize:256,memoryBudgetMB:1024,onMemory:s=>{
      rss=Math.max(rss,s.rssMB);heap=Math.max(heap,...(s.heapMB??[]));workers=Math.max(workers,s.active??0)
    }})
    const weights=job.parts.flatMap(p=>p.weights),intervals=result.rig.intervals
    return {bones:job.rig.bones.length,parts:job.parts.length,vertices:weights.length,
      triangles:job.parts.reduce((n,p)=>n+p.mesh.faces.length,0),
      influences:Object.fromEntries([1,2,3,4].map(k=>[k,weights.filter(w=>w.length===k).length])),
      frames:result.poses.length,certifiedFaceIntervals:intervals.reduce((n,i)=>n+i.deformation.certified,0),
      unresolvedFaceIntervals:intervals.reduce((n,i)=>n+i.deformation.unresolved,0),
      seconds:Math.round(performance.now()-start)/1000,rssSampleMaxMiB:rss,workerHeapSampleMaxMiB:heap,
      maxActiveWorkers:workers,result}
  }
  const flexible=await run(ribbonCreature(48,24))
  assert.equal(flexible.result.complete,true)
  assert.equal(flexible.result.rig.sampleDecision,'candidate')
  const affine=await run(blendedCreature())
  assert.equal(affine.result.decision,'candidate')
  const collapsed=await run(blendedCreature(true))
  assert.equal(collapsed.result.rig.sampleDecision,'candidate')
  assert.equal(collapsed.result.decision,'reject')
  const dir=await mkdtemp(join(tmpdir(),'geo-rig-maps-report-'))
  let resume
  try{
    const checkpoint=join(dir,'state.json'),job=ribbonCreature(10,10)
    const paused=await inspect(job,{checkpoint,blockSize:128,maxBlocks:45})
    assert.ok(paused.rig.intervals.some(i=>i.deformation.blocks>0))
    const resumed=await inspect(job,{checkpoint,blockSize:128,workers:2})
    assert.deepEqual(resumed,await inspect(job,{blockSize:128,workers:1}))
    resume={pausedAt:paused.completed,total:resumed.total,identical:true}
  }finally{await rm(dir,{recursive:true,force:true})}
  const calc=(op,...args)=>{
    const r=verify({version:1,op,args});assert.equal(r.status,'verified',r.diagnostic);return r.result
  }
  const basis={origin:['640','360'],x:['32','16'],y:['-32','16'],z:['0','-24']}
  const grid={origin:['0','0'],tileSize:['32','32'],chunkSize:['16','16']}
  const map={projection:0,cells:0,terrain:0,examples:{}}
  for(let x=-32;x<=32;x++)for(let y=-32;y<=32;y++){
    const world=[String(x)+'/3',String(y)+'/5',String(x+y)+'/7']
    const projected=calc('mapProject',basis,world)
    const back=calc('mapUnproject',basis,projected,world[2])
    assert.deepEqual(back,world.map(r=>calc('add',r,'0')));map.projection++
    const cell=calc('mapCell',grid,world.slice(0,2))
    for(let k=0;k<2;k++){
      assert.equal(BigInt(cell.tile[k]),BigInt(cell.chunk[k])*16n+BigInt(cell.inChunk[k]))
      assert.equal(calc('add',cell.tileOrigin[k],calc('mul',cell.fraction[k],'32')),calc('add',world[k],'0'))
    }
    map.cells++
  }
  for(let x=0;x<=32;x++)for(let y=0;y<=32-x;y++){
    const a=['0','0','0'],b=['32','0','32'],c=['0','32','64']
    const h=calc('mapHeightAt',a,b,c,[String(x),String(y)])
    assert.equal(h.inside,true);assert.equal(h.height,String(x+2*y));map.terrain++
  }
  map.examples={screen:calc('mapProject',basis,['5/2','-7/3','3/4']),
    negativeTile:calc('mapCell',grid,['-1/2','512']),height:calc('mapHeightAt',['0','0','0'],['4','0','4'],['0','4','8'],['1','1'])}
  console.log(JSON.stringify({node:process.version,flexible,affine,collapsed,resume,map},null,2))
}
