// Optional original C++ CPU executable. A caller supplies a trusted compiled path.
import {spawn} from 'node:child_process'
import {endianness} from 'node:os'
import {performance} from 'node:perf_hooks'
import {requireInput as check} from '../rational.mjs'
import {compileKernel,integer} from './kernel.mjs'
import {MEMORY_LIMIT} from '../virtual-gpu.mjs'
const MAGIC=0x3156474e,OPS=new Map([['load',1],['store',2],['const',3],['index',4],['add',5],['sub',6],['mul',7]])
function floatBits(v){const b=Buffer.alloc(4);b.writeFloatLE(Math.fround(v));return b.readUInt32LE()}
function execute(executable,chunks,maxOutput,timeoutMs){
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,[],{stdio:['pipe','pipe','pipe'],windowsHide:true})
    const output=[];let bytes=0,stderr='',failure
    const timer=setTimeout(()=>{failure=new Error('native_vgpu_timeout');child.kill('SIGKILL')},timeoutMs)
    child.stdout.on('data',b=>{
      bytes+=b.length
      if(bytes>maxOutput){failure=new Error('native_vgpu_output_limit');child.kill('SIGKILL');return}
      if(!failure)output.push(b)
    })
    child.stderr.on('data',b=>{if(stderr.length<4096)stderr+=(String(b)).slice(0,4096-stderr.length)})
    child.stdin.on('error',e=>{if(e.code!=='EPIPE')failure=e})
    child.once('error',e=>{failure=e})
    child.once('close',code=>{
      clearTimeout(timer)
      if(failure||code!==0){reject(failure??new Error(stderr.trim()||'native_vgpu_exit:'+code));return}
      resolve(Buffer.concat(output,bytes))
    })
    for(const b of chunks)child.stdin.write(b)
    child.stdin.end()
  })
}
export async function dispatchNativeVirtualGPU(executable,spec,inputs,{size,groupSize=64,memoryLimitBytes=MEMORY_LIMIT,timeoutMs=120000}={}){
  const started=performance.now(),kernel=compileKernel(spec)
  check(typeof executable==='string'&&executable.length>0&&endianness()==='LE','invalid_native_vgpu_executable_or_endian')
  check(integer(size,1,10_000_000)&&integer(groupSize,1,1024)&&integer(memoryLimitBytes,1,MEMORY_LIMIT)&&integer(timeoutMs,1,600000),'invalid_native_vgpu_dispatch')
  check(kernel.version===1&&kernel.code.every(s=>OPS.has(s.op)),'native_vgpu_unsupported_instruction')
  check(Array.isArray(inputs)&&inputs.length===kernel.inputCount&&Array.from(inputs).every(v=>v instanceof Float32Array&&v.length===size&&!(v.buffer instanceof SharedArrayBuffer)),'invalid_vgpu_input_buffers')
  const logicalBufferBytes=size*4*(kernel.inputCount+kernel.outputCount),registerBytes=kernel.registers*16
  check(logicalBufferBytes+registerBytes<=memoryLimitBytes,'vgpu_memory_budget_exceeded')
  const header=Buffer.alloc(32+kernel.code.length*16)
  const words=[MAGIC,size,groupSize,kernel.registers,kernel.inputCount,kernel.outputCount,kernel.code.length,memoryLimitBytes]
  words.forEach((v,i)=>header.writeUInt32LE(v,i*4))
  for(let i=0;i<kernel.code.length;i++){
    const s=kernel.code[i]
    const d=s.op==='store'?s.buffer:s.dst,a=s.op==='store'?s.src:s.op==='load'?s.buffer:s.op==='const'?floatBits(s.value):s.a??0
    ;[OPS.get(s.op),d,a,s.b??0].forEach((v,j)=>header.writeUInt32LE(v,32+i*16+j*4))
  }
  const chunks=[header,...inputs.map(v=>{
    for(const f of v)check(Number.isFinite(f),'vgpu_nonfinite_input')
    return Buffer.from(new Uint8Array(v.buffer,v.byteOffset,v.byteLength))
  })]
  const processStarted=performance.now(),bytes=await execute(executable,chunks,20+size*4*kernel.outputCount,timeoutMs)
  const processEnded=performance.now()
  check(bytes.length===20+size*4*kernel.outputCount&&bytes.readUInt32LE(0)===MAGIC&&bytes.readUInt32LE(4)===size&&bytes.readUInt32LE(8)===kernel.outputCount,'native_vgpu_invalid_output')
  const simdWidth=bytes.readUInt32LE(12),simdLanes=bytes.readUInt32LE(16),groups=Math.ceil(size/groupSize)
  const expectedSimd=(groups-1)*Math.floor(groupSize/4)*4+Math.floor((size-(groups-1)*groupSize)/4)*4
  check((simdWidth===1&&simdLanes===0)||(simdWidth===4&&simdLanes===expectedSimd),'native_vgpu_invalid_simd_report')
  const outputs=Array.from({length:kernel.outputCount},(_,i)=>{
    const a=new Float32Array(size)
    new Uint8Array(a.buffer).set(bytes.subarray(20+i*size*4,20+(i+1)*size*4))
    for(const v of a)check(Number.isFinite(v),'native_vgpu_nonfinite_output')
    return a
  })
  const finished=performance.now()
  return {outputs,report:{version:1,kind:'cpu_virtual_compute_native',status:'executed',precision:'float32_per_instruction',
    activeLanes:size,workgroups:groups,groupSize,paddedLanes:groups*groupSize-size,usedWorkers:1,
    simdWidth,simdLanes,scalarLanes:size-simdLanes,arithmeticOperations:size*kernel.arithmetic,
    instructionCount:size*kernel.code.length,logicalBufferBytes,registerBytes,setupMs:processStarted-started,
    processAndTransportMs:processEnded-processStarted,decodeMs:finished-processEnded,totalMs:finished-started}}
}
