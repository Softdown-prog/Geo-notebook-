// Reproducible CPU-only measurements. Direct reference executes the same fround steps.
import {availableParallelism,cpus,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {verifyExactLanes} from '../src/virtual-gpu/exact-check.mjs'
import assert from 'node:assert/strict'
import {benchmarkWorkloads} from './virtual-gpu-workloads.mjs'
const size=Number(process.argv[2]??500_000),repeats=Number(process.argv[3]??3)
if(!Number.isSafeInteger(size)||size<1||size>2_000_000||!Number.isSafeInteger(repeats)||repeats<3||repeats>9)throw Error('invalid benchmark size/repeats')
const cases=benchmarkWorkloads(size)
const hash=outputs=>{const h=createHash('sha256');for(const o of outputs)h.update(Buffer.from(o.buffer,o.byteOffset,o.byteLength));return h.digest('hex')}
const median=a=>{const s=a.slice().sort((a,b)=>a-b);return s[Math.floor(s.length/2)]}
const workers=[1,2,4].filter(n=>n<=availableParallelism()),report={version:1,date:new Date().toISOString(),node:process.version,cpu:cpus()[0]?.model,
  availableParallelism:availableParallelism(),hostMemoryBytes:totalmem(),size,repeats,groupSize:64,notes:'Wall clock, fresh workers per dispatch, setup included; direct control includes output allocation. No hardware GPU.',cases:[]}
for(const c of cases){
  const all=[]
  let reference=c.reference(c.inputs),expected=hash(reference),exactStatus
  for(const w of workers){
    const r=await dispatchVirtualGPU(c.spec,c.inputs,{size,groupSize:64,workers:w})
    assert.equal(hash(r.outputs),expected)
    if(c.exact)exactStatus=verifyExactLanes(c.spec,c.inputs,r.outputs,[...new Set([0,Math.floor(size/2),size-1])]).status
    assert.ok(!c.exact||exactStatus==='equal_on_samples')
  }
  const directTimes=[], measurements=Object.fromEntries(workers.map(w=>[w,[]]))
  for(let n=0;n<repeats;n++){
    const started=performance.now();reference=c.reference(c.inputs);directTimes.push(performance.now()-started)
    assert.equal(hash(reference),expected)
    // Rotate order to reduce systematic warm/cold and drift effects.
    for(let k=0;k<workers.length;k++){
      const w=workers[(n+k)%workers.length],r=await dispatchVirtualGPU(c.spec,c.inputs,{size,groupSize:64,workers:w})
      assert.equal(hash(r.outputs),expected)
      measurements[w].push(r.report)
    }
  }
  const base=median(measurements[1].map(r=>r.totalMs))
  for(const w of workers){
    const ms=measurements[w].map(r=>r.totalMs),time=median(ms),r=measurements[w][0]
    all.push({workers:w,actualWorkers:r.usedWorkers,totalMs:ms,medianMs:time,medianExecutionMs:median(measurements[w].map(r=>r.executionMs)),
      speedupVsVirtualSerial:base/time,arithmeticOperations:r.arithmeticOperations,arithmeticOpsPerSecond:r.arithmeticOperations/(time/1000),
      logicalBufferBytes:r.logicalBufferBytes})
  }
  report.cases.push({name:c.name,sha256:expected,exactStatus:exactStatus??'not_sampled',directTimesMs:directTimes,directMedianMs:median(directTimes),virtual:all})
  console.error(c.name,all.map(x=>x.workers+':'+x.medianMs.toFixed(2)+'ms').join(' '))
}
console.log(JSON.stringify(report,null,2))
