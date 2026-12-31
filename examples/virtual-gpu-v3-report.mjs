// Original CPU-only workgroup benchmarks; end-to-end timing, no physical GPU.
import assert from 'node:assert/strict'
import {availableParallelism,cpus,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {createVirtualGPUDevice,dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {buildWorkgroupPrefixKernel,verifyIntegerGroupPrefixes} from '../src/virtual-gpu/collectives.mjs'
const size=Number(process.argv[2]??500003),repeats=Number(process.argv[3]??3),groupSize=Number(process.argv[4]??64)
assert.ok(Number.isSafeInteger(size)&&size>0&&size<=2000000&&Number.isSafeInteger(repeats)&&repeats>=3&&repeats<=9&&Number.isSafeInteger(groupSize)&&groupSize>=1&&groupSize<=1024)
const maxWorkers=Math.min(4,availableParallelism()),d=createVirtualGPUDevice({maxWorkers})
const data=Float32Array.from({length:size},(_,i)=>i%97-48),groups=Math.ceil(size/groupSize)
const opts={size,groupSize}
const hash=a=>createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex')
const median=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]
// Independent direct integer reference: Float32 exact for this bounded input.
function referencePrefix(broadcastTotal){
  const out=new Float32Array(size)
  for(let start=0;start<size;start+=groupSize){
    const end=Math.min(start+groupSize,size);let sum=0
    for(let i=start;i<end;i++){sum+=data[i];out[i]=sum}
    if(broadcastTotal)out.fill(sum,start,end)
  }
  return out
}
function referenceStencil(){
  const out=new Float32Array(size)
  for(let start=0;start<size;start+=groupSize){
    const end=Math.min(start+groupSize,size)
    for(let i=start;i<end;i++)out[i]=(i>start?data[i-1]:0)+data[i]+(i+1<end?data[i+1]:0)
  }
  return out
}
const stencil={version:2,registers:3,inputCount:1,outputCount:1,localBanks:1,groupSize,instructions:[
  {op:'load',dst:0,buffer:0},{op:'local_store',bank:0,src:0},{op:'barrier'},
  {op:'local_load',bank:0,dst:1,offset:-1},{op:'local_load',bank:0,dst:2,offset:1},
  {op:'add',dst:0,a:1,b:0},{op:'add',dst:0,a:0,b:2},{op:'store',src:0,buffer:0}]}
const cases=[
  {name:'group_prefix',kernel:buildWorkgroupPrefixKernel(groupSize),reference:()=>referencePrefix(false),broadcastTotal:false},
  {name:'group_sum_broadcast',kernel:buildWorkgroupPrefixKernel(groupSize,{broadcastTotal:true}),reference:()=>referencePrefix(true),broadcastTotal:true},
  {name:'group_stencil_3',kernel:stencil,reference:referenceStencil}
]
const report={version:3,date:new Date().toISOString(),node:process.version,cpu:cpus()[0]?.model,availableParallelism:availableParallelism(),hostMemoryBytes:totalmem(),size,repeats,groupSize,groups,
  notes:'Wall clock incl validation, buffers, and dispatch; pool warmup separately timed; direct reference is a specialized serial integer loop, not equivalent operation count. Group barriers are logical, not physical thread waits.',cases:[]}
try{
  const start=performance.now();await d.warmup();report.poolWarmupMs=performance.now()-start
  for(const c of cases){
    const expected=hash(c.reference()),modes={
      fresh4:()=>dispatchVirtualGPU(c.kernel,[data],{...opts,workers:maxWorkers}),
      persistent1:()=>d.dispatch(c.kernel,[data],{...opts,workers:1}),
      persistent2:()=>d.dispatch(c.kernel,[data],{...opts,workers:Math.min(2,maxWorkers)}),
      persistent4:()=>d.dispatch(c.kernel,[data],{...opts,workers:maxWorkers}),
      auto:()=>d.dispatch(c.kernel,[data],opts)}
    const keys=Object.keys(modes),samples=Object.fromEntries(keys.map(k=>[k,[]])),direct=[]
    let exactReference=null
    for(const k of keys){
      const r=await modes[k]();assert.equal(hash(r.outputs[0]),expected)
      if(c.broadcastTotal!==undefined){
        const ref=verifyIntegerGroupPrefixes(data,r.outputs[0],groupSize,[...new Set([0,Math.floor(groups/2),groups-1])],{broadcastTotal:c.broadcastTotal})
        assert.equal(ref.status,'equal_on_samples');exactReference=ref
      }
    }
    for(let n=0;n<repeats;n++){
      const t=performance.now(),out=c.reference();direct.push(performance.now()-t);assert.equal(hash(out),expected)
      for(let j=0;j<keys.length;j++){
        const k=keys[(n+j)%keys.length],r=await modes[k]();assert.equal(hash(r.outputs[0]),expected);samples[k].push(r.report)
      }
    }
    const base=median(samples.persistent1.map(r=>r.totalMs))
    const configs=keys.map(k=>{
      const s=samples[k],r=s[0],ms=s.map(x=>x.totalMs),m=median(ms)
      return {mode:k,totalMs:ms,medianMs:m,speedupVsPersistent1:base/m,workers:r.usedWorkers,arithmeticOperations:r.arithmeticOperations,
        groupBarriers:r.groupBarriers,barrierLaneArrivals:r.barrierLaneArrivals,localMemoryBytes:r.localMemoryBytes,registerBytes:r.registerBytes,
        localReadBytes:r.localReadBytes,localWriteBytes:r.localWriteBytes,lanesPerSecond:size/(m/1000)}
    })
    report.cases.push({name:c.name,sha256:expected,exactReference,directTimesMs:direct,directMedianMs:median(direct),configurations:configs})
    console.error(c.name,configs.map(x=>x.mode+':'+x.medianMs.toFixed(2)+'ms').join(' '))
  }
  console.log(JSON.stringify(report,null,2))
}finally{await d.close()}
