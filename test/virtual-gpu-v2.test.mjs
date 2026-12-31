import test from 'node:test'
import assert from 'node:assert/strict'
import {availableParallelism} from 'node:os'
import {createVirtualGPUDevice,dispatchVirtualGPU,selectVirtualGPUWorkers} from '../src/virtual-gpu.mjs'
const maxWorkers=Math.min(4,availableParallelism())
const spec={version:1,registers:3,inputCount:2,outputCount:1,instructions:[{op:'load',dst:0,buffer:0},{op:'load',dst:1,buffer:1},{op:'mul',dst:2,a:0,b:1},{op:'store',src:2,buffer:0}]}
const input=[Float32Array.of(1,2,3,4,5),Float32Array.of(9,8,7,6,5)]
test('persistent worker device warms and reuses pool across dispatches',async()=>{
  const d=createVirtualGPUDevice({maxWorkers})
  try{
    await d.warmup();const count=d.workerCount
    assert.equal(count,maxWorkers>1?maxWorkers:0)
    for(let i=0;i<3;i++){
      const r=await d.dispatch(spec,input,{size:5,groupSize:2,workers:maxWorkers})
      assert.deepEqual([...r.outputs[0]],[9,16,21,24,25]);assert.equal(r.report.workerLifecycle,'persistent')
    }
    assert.equal(d.workerCount,count)
  }finally{await d.close()}
  assert.equal(d.workerCount,0);await d.close();await assert.rejects(d.dispatch(spec,input,{size:5}),/device_closed/)
})
test('automatic scheduler uses serial for small and caps heavy by configured workers/groups',async()=>{
  const d=createVirtualGPUDevice({maxWorkers})
  try{
    const r=await d.dispatch(spec,input,{size:5,groupSize:2})
    assert.equal(r.report.usedWorkers,1);assert.equal(r.report.requestedWorkers,'auto')
    assert.equal(r.report.scheduler,'instruction_threshold_v1');assert.equal(d.workerCount,0)
    assert.equal(selectVirtualGPUWorkers({size:1000000,groupSize:64,instructions:64,maxWorkers}),maxWorkers)
    assert.equal(selectVirtualGPUWorkers({size:1,groupSize:64,instructions:256,maxWorkers}),1)
    assert.throws(()=>selectVirtualGPUWorkers({size:0,groupSize:64,instructions:1,maxWorkers}),/invalid_vgpu_scheduler/)
    await assert.rejects(d.dispatch(spec,input,{size:5,workers:maxWorkers+1}),/invalid_vgpu_dispatch/)
  }finally{await d.close()}
})
test('device rejects overlapping jobs and remains usable',async()=>{
  const d=createVirtualGPUDevice({maxWorkers})
  try{
    const p=d.dispatch(spec,input,{size:5,groupSize:2,workers:maxWorkers})
    await assert.rejects(d.dispatch(spec,input,{size:5}),/device_busy/)
    assert.deepEqual((await p).outputs,(await dispatchVirtualGPU(spec,input,{size:5})).outputs)
  }finally{await d.close()}
})
test('failed persistent kernel does not leak partial results or poison subsequent tasks',async()=>{
  const d=createVirtualGPUDevice({maxWorkers}),div={...spec,instructions:spec.instructions.map(s=>s.op==='mul'?{...s,op:'div'}:s)}
  try{
    await assert.rejects(d.dispatch(div,[input[0],Float32Array.of(1,1,1,1,0)],{size:5,groupSize:2,workers:maxWorkers}),/division_by_zero/)
    const r=await d.dispatch(spec,input,{size:5,groupSize:2,workers:maxWorkers})
    assert.deepEqual([...r.outputs[0]],[9,16,21,24,25])
  }finally{await d.close()}
})
