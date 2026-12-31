import test from 'node:test'
import assert from 'node:assert/strict'
import {availableParallelism} from 'node:os'
import {dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {compileKernel} from '../src/virtual-gpu/kernel.mjs'
import {verifyExactLanes} from '../src/virtual-gpu/exact-check.mjs'
const spec=(instructions,{registers=4,inputCount=2,outputCount=1}={})=>({version:1,registers,inputCount,outputCount,instructions})
const load=(dst,buffer)=>({op:'load',dst,buffer})
const store=(src,buffer=0)=>({op:'store',src,buffer})
const binary=(op,dst,a,b)=>({op,dst,a,b})
const constant=(dst,value)=>({op:'const',dst,value})
const vec=spec([load(0,0),load(1,1),binary('mul',2,0,1),constant(3,2),binary('add',2,2,3),store(2)])
const input=[Float32Array.of(1,2,-3,0,10),Float32Array.of(4,5,6,7,-1)]
test('executes programmable vector arithmetic and counts partial groups',async()=>{
  const r=await dispatchVirtualGPU(vec,input,{size:5,groupSize:3})
  assert.deepEqual([...r.outputs[0]],[6,12,-16,2,-8])
  assert.equal(r.report.workgroups,2);assert.equal(r.report.paddedLanes,1)
  assert.equal(r.report.instructionCount,30);assert.equal(r.report.arithmeticOperations,10)
  assert.equal(r.report.logicalReadBytes,40);assert.equal(r.report.logicalWriteBytes,20)
  assert.equal(r.report.logicalBufferBytes,60)
  assert.deepEqual([...input[0]],[1,2,-3,0,10])
})
test('parallel CPU workers produce byte-identical output, including tail',async()=>{
  const n=10003,inputs=[Float32Array.from({length:n},(_,i)=>i%1024-512),Float32Array.from({length:n},(_,i)=>i%19)]
  const serial=await dispatchVirtualGPU(vec,inputs,{size:n,groupSize:63})
  const workers=Math.min(4,availableParallelism())
  const parallel=await dispatchVirtualGPU(vec,inputs,{size:n,groupSize:63,workers})
  assert.deepEqual(parallel.outputs,serial.outputs)
  assert.equal(parallel.report.usedWorkers,workers)
  assert.equal(verifyExactLanes(vec,inputs,parallel.outputs,[0,1,10002]).status,'equal_on_samples')
})
test('zero input logical index, constants and multiple outputs',async()=>{
  const k=spec([{op:'index',dst:0},constant(1,2),binary('mul',2,0,1),store(0,0),store(2,1)],{inputCount:0,outputCount:2})
  const r=await dispatchVirtualGPU(k,[],{size:7,groupSize:4,workers:Math.min(2,availableParallelism())})
  assert.deepEqual([...r.outputs[0]],[0,1,2,3,4,5,6]);assert.deepEqual([...r.outputs[1]],[0,2,4,6,8,10,12])
})
test('implements sub, min, max, abs, sqrt, div and float32 rounding',async()=>{
  const k=spec([load(0,0),load(1,1),binary('sub',2,0,1),{op:'abs',dst:2,src:2},binary('max',2,2,1),
    binary('min',2,2,0),{op:'sqrt',dst:2,src:2},binary('div',2,2,1),store(2)])
  const r=await dispatchVirtualGPU(k,[Float32Array.of(9),Float32Array.of(2)],{size:1})
  assert.equal(r.outputs[0][0],Math.fround(Math.fround(Math.sqrt(7))/2))
  assert.throws(()=>verifyExactLanes(k,[Float32Array.of(9),Float32Array.of(2)],r.outputs,[0]),/unsupported_vgpu_exact_sqrt/)
})
test('reports rational ideal differences instead of treating float rounding as exact',async()=>{
  const k=spec([constant(0,1),constant(1,3),binary('div',2,0,1),store(2)],{inputCount:0})
  const r=await dispatchVirtualGPU(k,[],{size:3})
  const ref=verifyExactLanes(k,[],r.outputs,[1]);assert.equal(ref.status,'differs_from_ideal')
  assert.equal(ref.samples[0].values[0].exact,'1/3')
  assert.equal(ref.samples[0].values[0].actual,'11184811/33554432')
})
test('rejects uninitialized registers, unknown op, duplicate and missing outputs',()=>{
  assert.throws(()=>compileKernel(spec([store(0)])),/uninitialized/)
  assert.throws(()=>compileKernel(spec([{op:'eval'}])),/unsupported/)
  assert.throws(()=>compileKernel(spec([constant(0,1),store(0),store(0)])),/invalid_vgpu_store/)
  assert.throws(()=>compileKernel(spec([constant(0,1)])),/missing_output/)
  assert.throws(()=>compileKernel(spec([constant(4,1),store(0)])),/invalid_vgpu_register/)
})
test('rejects invalid dispatch size, buffers and memory budget before execution',async()=>{
  await assert.rejects(dispatchVirtualGPU(vec,input,{size:0}),/invalid_vgpu_dispatch/)
  await assert.rejects(dispatchVirtualGPU(vec,input,{size:4}),/invalid_vgpu_input_buffers/)
  await assert.rejects(dispatchVirtualGPU(vec,input,{size:5,memoryLimitBytes:1}),/memory_budget_exceeded/)
  await assert.rejects(dispatchVirtualGPU(vec,input,{size:5,workers:999}),/invalid_vgpu_dispatch/)
  await assert.rejects(dispatchVirtualGPU(vec,[Float32Array.of(NaN,0,0,0,0),input[1]],{size:5}),/nonfinite_input/)
  await assert.rejects(dispatchVirtualGPU(vec,[new Float32Array(new SharedArrayBuffer(20)),input[1]],{size:5}),/external_shared_input/)
})
test('division by zero, negative sqrt, overflow reject the whole dispatch',async()=>{
  const d=spec([load(0,0),load(1,1),binary('div',2,0,1),store(2)])
  const options={size:5,groupSize:2,workers:Math.min(2,availableParallelism())}
  await assert.rejects(dispatchVirtualGPU(d,[input[0],Float32Array.of(1,1,1,1,0)],options),/division_by_zero/)
  const s=spec([load(0,0),{op:'sqrt',dst:0,src:0},store(0)],{inputCount:1})
  await assert.rejects(dispatchVirtualGPU(s,[input[0]],{size:5}),/negative_sqrt/)
  const m=spec([constant(0,3e38),binary('mul',0,0,0),store(0)],{inputCount:0})
  await assert.rejects(dispatchVirtualGPU(m,[],{size:1}),/nonfinite_result/)
})
test('exact checker validates indices and handles binary subnormal representations',async()=>{
  const k=spec([load(0,0),store(0)],{inputCount:1}),a=[Float32Array.of(2**-149,-0,2**127)]
  const r=await dispatchVirtualGPU(k,a,{size:3})
  assert.equal(verifyExactLanes(k,a,r.outputs,[0,1,2]).status,'equal_on_samples')
  assert.throws(()=>verifyExactLanes(k,a,r.outputs,[0,0]),/invalid_vgpu_samples/)
})
