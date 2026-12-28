import {inspect} from '../src/queue/coordinator.mjs'
import {swimmer,sweepingCreature,rigidCreature} from './skinned-creatures.mjs'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'geo-rig-report-'))
try{
  if(process.argv.includes('--job')){
    console.log(JSON.stringify(swimmer(96,48,10)))
  }else{
    const stats=job=>({bones:job.rig.bones.length,vertices:job.parts.reduce((n,p)=>n+p.mesh.vertices.length,0),
      triangles:job.parts.reduce((n,p)=>n+p.mesh.faces.length,0),
      blendedVertices:job.parts.reduce((n,p)=>n+p.weights.filter(w=>w.length>1).length,0)})
    const run=async job=>{
      let rss=0,heap=0,active=0
      const start=performance.now()
      const r=await inspect(job,{blockSize:512,workers:2,memoryBudgetMB:1024,onMemory:s=>{
        rss=Math.max(rss,s.rssMB);heap=Math.max(heap,...(s.heapMB??[]));active=Math.max(active,s.active??0)
      }})
      return {...stats(job),seconds:Math.round(performance.now()-start)/1000,
        rssSampleMaxMiB:rss,workerHeapSampleMaxMiB:heap,maxActiveWorkers:active,result:r}
    }
    const checkpoint=join(dir,'state.json'),small=swimmer(),options={blockSize:128,checkpoint}
    const paused=await inspect(small,{...options,maxBlocks:7})
    const resumed=await inspect(small,{...options,workers:2})
    assert.deepEqual(resumed,await inspect(small,{workers:1,blockSize:128}))
    const flexible=await run(swimmer(96,48,10))
    assert.equal(flexible.result.complete,true)
    assert.equal(flexible.result.rig.sampleDecision,'candidate')
    const collision=await run(sweepingCreature())
    assert.deepEqual(collision.result.poses.map(p=>p.decision),['candidate','candidate','reject','candidate','candidate'])
    const rigid=await run(rigidCreature())
    assert.equal(rigid.result.decision,'candidate')
    const input=join(dir,'creature.json'),obj=join(dir,'frame.obj')
    await writeFile(input,JSON.stringify(small))
    const cwd=new URL('../',import.meta.url)
    const exported=spawnSync(process.execPath,['examples/rig-export.mjs',input,'2','obj'],{cwd,encoding:'utf8'})
    assert.equal(exported.status,0,exported.stderr)
    await writeFile(obj,exported.stdout)
    const validated=spawnSync(process.execPath,['examples/mesh-check.mjs',obj],{cwd,encoding:'utf8'})
    const checked=JSON.parse(validated.stdout.trim())
    assert.equal(checked.decision,'candidate')
    console.log(JSON.stringify({resume:{pausedAt:paused.completed,total:resumed.total,identical:true},
      flexible,collision,rigid,exported:{frame:2,faces:small.parts[0].mesh.faces.length,
        decision:checked.decision,quantization:'decimal_9'}},null,2))
  }
}finally{await rm(dir,{recursive:true,force:true})}
