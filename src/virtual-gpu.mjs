// CPU-only programmable virtual compute device; no external hardware or runtime.
import {Worker} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {performance} from 'node:perf_hooks'
import {requireInput as check} from './rational.mjs'
import {compileKernel,integer,runRange} from './virtual-gpu/kernel.mjs'

export const MEMORY_LIMIT=256*1024*1024
const maxWorkerCount=()=>Math.min(32,availableParallelism())
function runWorker(workerData){
  const worker=new Worker(new URL('./virtual-gpu/worker.mjs',import.meta.url),{workerData})
  return new Promise((resolve,reject)=>{
    let message
    worker.on('message',m=>{message=m})
    worker.once('error',reject)
    worker.once('exit',code=>{
      if(code!==0||message?.status!=='ok')reject(new Error(message?.diagnostic??'vgpu_worker_failed'))
      else resolve()
    })
  })
}
export async function dispatchVirtualGPU(spec,inputs,{size,groupSize=64,workers=1,memoryLimitBytes=MEMORY_LIMIT}={}){
  const startTime=performance.now(),kernel=compileKernel(spec)
  check(integer(size,1,10_000_000)&&integer(groupSize,1,1024)&&integer(workers,1,maxWorkerCount()),'invalid_vgpu_dispatch')
  check(integer(memoryLimitBytes,1,MEMORY_LIMIT),'invalid_vgpu_memory_limit')
  check(Array.isArray(inputs)&&inputs.length===kernel.inputCount&&Array.from(inputs).every(v=>v instanceof Float32Array&&v.length===size),'invalid_vgpu_input_buffers')
  // Shared external inputs cannot provide a consistent snapshot under concurrent mutation.
  check(inputs.every(v=>!(v.buffer instanceof SharedArrayBuffer)),'vgpu_external_shared_input')
  const groups=Math.ceil(size/groupSize),usedWorkers=Math.min(workers,groups)
  const logicalBytes=size*4*(kernel.inputCount+kernel.outputCount)
  const registerBytes=usedWorkers*kernel.registers*4
  check(logicalBytes+registerBytes<=memoryLimitBytes,'vgpu_memory_budget_exceeded')
  const snapshot=inputs.map(input=>{
    const copy=new Float32Array(new SharedArrayBuffer(size*4))
    copy.set(input)
    for(const v of copy)check(Number.isFinite(v),'vgpu_nonfinite_input')
    return copy
  })
  const outputs=Array.from({length:kernel.outputCount},()=>new Float32Array(new SharedArrayBuffer(size*4)))
  const computeStarted=performance.now()
  if(usedWorkers===1)runRange(kernel,snapshot,outputs,0,size,groupSize)
  else{
    const jobs=[]
    for(let worker=0;worker<usedWorkers;worker++){
      const first=Math.floor(worker*groups/usedWorkers),last=Math.floor((worker+1)*groups/usedWorkers)
      const data={kernel,inputBuffers:snapshot.map(x=>x.buffer),outputBuffers:outputs.map(x=>x.buffer),
        start:first*groupSize,end:Math.min(last*groupSize,size),groupSize}
      // Defer construction so all created tasks are accounted for even on synchronous failure.
      jobs.push(Promise.resolve().then(()=>runWorker(data)))
    }
    const settled=await Promise.allSettled(jobs)
    const failure=settled.find(x=>x.status==='rejected')
    if(failure)throw failure.reason
  }
  const finished=performance.now()
  return {outputs,report:{version:1,kind:'cpu_virtual_compute_execution',status:'executed',precision:'float32_per_instruction',
    activeLanes:size,groupSize,workgroups:groups,paddedLanes:groups*groupSize-size,requestedWorkers:workers,usedWorkers,
    instructionCount:size*kernel.code.length,arithmeticOperations:size*kernel.arithmetic,logicalReadBytes:size*kernel.loads*4,
    logicalWriteBytes:size*kernel.stores*4,logicalBufferBytes:logicalBytes,registerBytes,
    memoryBudgetBytes:memoryLimitBytes,setupMs:computeStarted-startTime,executionMs:finished-computeStarted,totalMs:finished-startTime}}
}
