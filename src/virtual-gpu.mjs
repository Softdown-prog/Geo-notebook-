// CPU-only programmable virtual compute device; no external hardware or runtime.
import {Worker} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {performance} from 'node:perf_hooks'
import {requireInput as check} from './rational.mjs'
import {compileKernel,integer,runRange} from './virtual-gpu/kernel.mjs'
import {VirtualGPUWorkerPool} from './virtual-gpu/pool.mjs'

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
async function dispatchInternal(spec,inputs,{size,groupSize=64,workers=1,memoryLimitBytes=MEMORY_LIMIT}={},pool=null,maxWorkers=maxWorkerCount()){
  const startTime=performance.now(),kernel=compileKernel(spec)
  check(integer(size,1,10_000_000)&&integer(groupSize,1,1024)&&(pool&&workers==='auto'||integer(workers,1,maxWorkers)),'invalid_vgpu_dispatch')
  check(kernel.version!==2||kernel.groupSize===groupSize,'vgpu_group_size_mismatch')
  const requestedWorkers=workers
  if(workers==='auto')workers=selectVirtualGPUWorkers({size,groupSize,instructions:kernel.code.length,maxWorkers})
  check(integer(memoryLimitBytes,1,MEMORY_LIMIT),'invalid_vgpu_memory_limit')
  check(Array.isArray(inputs)&&inputs.length===kernel.inputCount&&Array.from(inputs).every(v=>v instanceof Float32Array&&v.length===size),'invalid_vgpu_input_buffers')
  // Shared external inputs cannot provide a consistent snapshot under concurrent mutation.
  check(inputs.every(v=>!(v.buffer instanceof SharedArrayBuffer)),'vgpu_external_shared_input')
  const groups=Math.ceil(size/groupSize),usedWorkers=Math.min(workers,groups)
  const logicalBytes=size*4*(kernel.inputCount+kernel.outputCount)
  const collective=kernel.version===2
  const registerBytes=usedWorkers*kernel.registers*4*(collective?groupSize:1)
  const localMemoryBytes=collective?usedWorkers*kernel.localBanks*groupSize*4:0
  check(logicalBytes+registerBytes+localMemoryBytes<=memoryLimitBytes,'vgpu_memory_budget_exceeded')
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
      jobs.push(data)
    }
    if(pool)await pool.run(jobs)
    else{
      const settled=await Promise.allSettled(jobs.map(data=>Promise.resolve().then(()=>runWorker(data))))
      const failure=settled.find(x=>x.status==='rejected')
      if(failure)throw failure.reason
    }
  }
  const finished=performance.now()
  return {outputs,report:{version:kernel.version,kind:'cpu_virtual_compute_execution',status:'executed',precision:'float32_per_instruction',
    activeLanes:size,groupSize,workgroups:groups,paddedLanes:groups*groupSize-size,requestedWorkers,usedWorkers,
    scheduler:requestedWorkers==='auto'?'instruction_threshold_v1':'explicit',workerLifecycle:pool?'persistent':'per_dispatch',
    ...(collective?{localBanks:kernel.localBanks,localMemoryBytes,localMemoryBytesPerGroup:kernel.localBanks*groupSize*4,
      groupBarriers:groups*kernel.barriers,barrierLaneArrivals:size*kernel.barriers,localReadBytes:size*kernel.localLoads*4,localWriteBytes:size*kernel.localStores*4,
      schedulingSemantics:'uniform_instruction_order_per_group'}:{}),
    instructionCount:size*kernel.code.length,arithmeticOperations:size*kernel.arithmetic,logicalReadBytes:size*kernel.loads*4,
    logicalWriteBytes:size*kernel.stores*4,logicalBufferBytes:logicalBytes,registerBytes,
    memoryBudgetBytes:memoryLimitBytes,setupMs:computeStarted-startTime,executionMs:finished-computeStarted,totalMs:finished-startTime}}
}

// Compatibility: one-shot dispatch retains original defaults.
export function dispatchVirtualGPU(spec,inputs,options){return dispatchInternal(spec,inputs,options)}

// Conservative, deterministic starting heuristic. Counts logical instructions, not CPU cycles.
export function selectVirtualGPUWorkers({size,groupSize,instructions,maxWorkers}){
  check(integer(size,1,10_000_000)&&integer(groupSize,1,1024)&&integer(instructions,1,256)&&integer(maxWorkers,1,maxWorkerCount()),'invalid_vgpu_scheduler')
  const work=size*instructions, groups=Math.ceil(size/groupSize)
  const target=work<2_000_000?1:work<12_000_000?2:4
  return Math.min(target,maxWorkers,groups)
}
export function createVirtualGPUDevice({maxWorkers=Math.min(4,maxWorkerCount())}={}){
  check(integer(maxWorkers,1,maxWorkerCount()),'invalid_vgpu_device_workers')
  const pool=new VirtualGPUWorkerPool()
  let busy=false,closed=false
  async function exclusive(fn){
    check(!closed,'vgpu_device_closed');check(!busy,'vgpu_device_busy')
    busy=true
    try{return await fn()}finally{busy=false}
  }
  return {
    warmup:()=>exclusive(()=>maxWorkers>1?pool.warmup(maxWorkers):Promise.resolve()),
    dispatch:(spec,inputs,options={})=>exclusive(()=>dispatchInternal(spec,inputs,{workers:'auto',...options},pool,maxWorkers)),
    get workerCount(){return pool.count},
    async close(){
      check(!busy,'vgpu_device_busy')
      if(closed)return
      closed=true;await pool.close()
    }
  }
}
