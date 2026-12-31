import test from 'node:test'
import assert from 'node:assert/strict'
import {availableParallelism} from 'node:os'
import {createVirtualGPUDevice,dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {compileKernel} from '../src/virtual-gpu/kernel.mjs'
import {verifyExactLanes} from '../src/virtual-gpu/exact-check.mjs'
import {dispatchNativeVirtualGPU} from '../src/virtual-gpu/native.mjs'
import {buildWorkgroupPrefixKernel,verifyIntegerGroupPrefixes} from '../src/virtual-gpu/collectives.mjs'
const L=(dst,buffer=0)=>({op:'load',dst,buffer}),S=(src,buffer=0)=>({op:'store',src,buffer}),W=(src,bank=0)=>({op:'local_store',src,bank}),R=(dst,offset=0,bank=0)=>({op:'local_load',dst,offset,bank}),B={op:'barrier'}
const spec=(instructions,groupSize=4)=>({version:2,registers:4,inputCount:1,outputCount:1,localBanks:2,groupSize,instructions})
const input=[Float32Array.of(5,6,7,8,9,10,11)]
test('group-local banks publish at barrier, isolate groups and zero out-of-range loads',async()=>{
  const r=await dispatchVirtualGPU(spec([L(0),W(0),B,R(1,-1),S(1)]),input,{size:7,groupSize:4})
  assert.deepEqual([...r.outputs[0]],[0,5,6,7,0,9,10])
  assert.equal(r.report.version,2);assert.equal(r.report.localMemoryBytesPerGroup,32)
  assert.equal(r.report.groupBarriers,2);assert.equal(r.report.barrierLaneArrivals,7)
  assert.equal(r.report.localReadBytes,28);assert.equal(r.report.localWriteBytes,28)
  assert.equal(r.report.registerBytes,64);assert.equal(r.report.localMemoryBytes,32)
})
test('published bank remains readable while a different bank is dirty; several barriers',async()=>{
  const k=spec([L(0),W(0),B,R(1,1),W(1,1),R(2,0),B,R(3,0,1),{op:'add',dst:0,a:2,b:3},S(0)])
  assert.deepEqual([...(await dispatchVirtualGPU(k,input,{size:7,groupSize:4})).outputs[0]],[11,13,15,8,19,21,11])
})
test('unpublished, dirty, duplicate writes, uncommitted end and invalid banks are rejected',()=>{
  assert.throws(()=>compileKernel(spec([R(0),S(0)])),/uninitialized_local_bank/)
  assert.throws(()=>compileKernel(spec([L(0),W(0),R(1),S(1),B])),/read_requires_barrier/)
  assert.throws(()=>compileKernel(spec([L(0),W(0),W(0),B,S(0)])),/duplicate_local_write/)
  assert.throws(()=>compileKernel(spec([L(0),W(0),S(0)])),/requires_final_barrier/)
  assert.throws(()=>compileKernel(spec([L(0),W(0,2),B,S(0)])),/invalid_vgpu_local_bank/)
  assert.throws(()=>compileKernel(spec([L(0),W(0),B,R(0,1024),S(0)])),/invalid_vgpu_local_load/)
  assert.throws(()=>compileKernel(spec([L(0),{op:'barrier',ignored:true},S(0)])),/invalid_vgpu_barrier/)
  assert.throws(()=>compileKernel({version:1,registers:1,inputCount:1,outputCount:1,instructions:[L(0),W(0),B,S(0)]}),/unsupported_vgpu_instruction/)
})
test('prefix and total broadcast are exact for uneven and non-power-of-two groups',async()=>{
  for(const groupSize of [1,3,4,7,16]){
    for(const broadcastTotal of [false,true]){
      const data=Float32Array.from({length:31},(_,i)=>i%9-4),k=buildWorkgroupPrefixKernel(groupSize,{broadcastTotal})
      const r=await dispatchVirtualGPU(k,[data],{size:data.length,groupSize})
      const ref=verifyIntegerGroupPrefixes(data,r.outputs[0],groupSize,Array.from({length:Math.ceil(data.length/groupSize)},(_,i)=>i),{broadcastTotal})
      assert.equal(ref.status,'equal_on_samples');assert.equal(ref.checkedLanes,31)
    }
  }
})
test('edge broadcast uses first and real last lane; indices account for partial group',async()=>{
  const groupSize=4,k={...spec([L(0),W(0),B,{op:'local_broadcast',bank:0,dst:0,edge:'first'},S(0,0),{op:'local_broadcast',bank:0,dst:0,edge:'last'},S(0,1),{op:'group_index',dst:0},S(0,2),{op:'local_index',dst:0},S(0,3),{op:'group_length',dst:0},S(0,4)]),outputCount:5}
  const {outputs}=await dispatchVirtualGPU(k,input,{size:7,groupSize})
  assert.deepEqual(outputs.map(a=>[...a]),[[5,5,5,5,9,9,9],[8,8,8,8,11,11,11],[0,0,0,0,1,1,1],[0,1,2,3,0,1,2],[4,4,4,4,3,3,3]])
})
test('fresh and persistent workers preserve byte-exact prefix outputs, including tail',async()=>{
  const groupSize=65,size=10003,workers=Math.min(4,availableParallelism()),data=Float32Array.from({length:size},(_,i)=>i%37-18)
  const k=buildWorkgroupPrefixKernel(groupSize),opts={size,groupSize,workers}
  const serial=await dispatchVirtualGPU(k,[data],{...opts,workers:1})
  const fresh=await dispatchVirtualGPU(k,[data],opts)
  assert.deepEqual(fresh.outputs,serial.outputs)
  const d=createVirtualGPUDevice({maxWorkers:workers})
  try{await d.warmup();for(let i=0;i<2;i++){const r=await d.dispatch(k,[data],opts);assert.deepEqual(r.outputs,serial.outputs);assert.equal(r.report.localMemoryBytes,r.report.usedWorkers*groupSize*4)}}
  finally{await d.close()}
})
test('fixed group size and full local/register allocation count toward budget',async()=>{
  const k=buildWorkgroupPrefixKernel(64),data=[Float32Array.of(1,2,3)]
  await assert.rejects(dispatchVirtualGPU(k,data,{size:3,groupSize:32}),/group_size_mismatch/)
  await assert.rejects(dispatchVirtualGPU(k,data,{size:3,groupSize:64,memoryLimitBytes:791}),/memory_budget_exceeded/)
  const r=await dispatchVirtualGPU(k,data,{size:3,groupSize:64,memoryLimitBytes:792})
  assert.equal(r.report.registerBytes,512);assert.equal(r.report.localMemoryBytes,256);assert.equal(r.report.logicalBufferBytes,24)
})
test('legacy exact and native backend explicitly reject collective programs',async()=>{
  const k=buildWorkgroupPrefixKernel(4)
  assert.throws(()=>verifyExactLanes(k,input,[new Float32Array(7)],[0]),/unsupported_vgpu_exact_collective/)
  await assert.rejects(dispatchNativeVirtualGPU('/unused',k,input,{size:7,groupSize:4}),/native_vgpu_unsupported_instruction/)
})
test('exact integer verifier detects tampering and legitimate Float32 precision loss',async()=>{
  const data=Float32Array.of(16777216,1),k=buildWorkgroupPrefixKernel(2)
  const r=await dispatchVirtualGPU(k,[data],{size:2,groupSize:2})
  const ref=verifyIntegerGroupPrefixes(data,r.outputs[0],2,[0])
  assert.equal(ref.status,'differs_from_ideal');assert.equal(ref.firstMismatches[0].expected,'16777217')
  const wrong=verifyIntegerGroupPrefixes(Float32Array.of(1,2),Float32Array.of(1,9),2,[0])
  assert.equal(wrong.mismatches,1)
  assert.throws(()=>verifyIntegerGroupPrefixes(Float32Array.of(0.5),Float32Array.of(0.5),1,[0]),/requires_safe_integers/)
})
test('collective arithmetic errors are not published and persistent pool recovers',async()=>{
  const workers=Math.min(2,availableParallelism()),d=createVirtualGPUDevice({maxWorkers:workers})
  const k=spec([L(0),W(0),B,R(1,-1),{op:'div',dst:2,a:0,b:1},S(2)])
  try{
    await assert.rejects(d.dispatch(k,input,{size:7,groupSize:4,workers}),/division_by_zero/)
    assert.equal((await d.dispatch(buildWorkgroupPrefixKernel(4),input,{size:7,groupSize:4,workers})).outputs[0][3],26)
  }finally{await d.close()}
})
test('fractional prefixes match an independent Float32 doubling reference',async()=>{
  const groupSize=5,data=Float32Array.of(1e20,1,-1e20,0.1,0.2,-0,2**-149,3.5,-1)
  const expected=new Float32Array(data.length)
  for(let start=0;start<data.length;start+=groupSize){
    let previous=data.slice(start,start+groupSize)
    for(let stride=1;stride<groupSize;stride*=2){
      const old=previous;previous=Float32Array.from(old,(x,i)=>Math.fround(x+(i>=stride?old[i-stride]:0)))
    }
    expected.set(previous,start)
  }
  const r=await dispatchVirtualGPU(buildWorkgroupPrefixKernel(groupSize),[data],{size:data.length,groupSize})
  assert.deepEqual(Buffer.from(new Float32Array(r.outputs[0]).buffer),Buffer.from(expected.buffer))
})
