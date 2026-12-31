// Reproducible CPU-only measurements. Direct reference executes the same fround steps.
import {availableParallelism,cpus,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {verifyExactLanes} from '../src/virtual-gpu/exact-check.mjs'
import assert from 'node:assert/strict'
const f=Math.fround,L=(dst,buffer)=>({op:'load',dst,buffer}),S=(src,buffer=0)=>({op:'store',src,buffer}),
  C=(dst,value)=>({op:'const',dst,value}),B=(op,dst,a,b)=>({op,dst,a,b})
const spec=(registers,inputCount,outputCount,instructions)=>({version:1,registers,inputCount,outputCount,instructions})
const size=Number(process.argv[2]??500_000),repeats=Number(process.argv[3]??3)
if(!Number.isSafeInteger(size)||size<1||size>2_000_000||!Number.isSafeInteger(repeats)||repeats<3||repeats>9)throw Error('invalid benchmark size/repeats')
const vector=spec(3,2,1,[L(0,0),L(1,1),B('add',2,0,1),S(2)])
const matrix=[[2,-1,3,5],[1,4,-2,-7],[-3,1,2,9]]
const affineCode=[L(0,0),L(1,1),L(2,2)]
for(let row=0;row<3;row++){
  const [a,b,c,d]=matrix[row]
  affineCode.push(C(3,a),C(4,b),C(5,c),C(6,d),B('mul',7,0,3),B('mul',8,1,4),B('add',7,7,8),
    B('mul',8,2,5),B('add',7,7,8),B('add',7,7,6),S(7,row))
}
const affine=spec(9,3,3,affineCode)
const heavyCode=[L(0,0),C(1,0.5),C(2,1)]
for(let i=0;i<48;i++)heavyCode.push(B('mul',0,0,1),B('add',0,0,2))
heavyCode.push(S(0))
const heavy=spec(3,1,1,heavyCode)
const inputs=Array.from({length:3},(_,j)=>Float32Array.from({length:size},(_,i)=>(i*(j+3)%997)-498))
const cases=[
  {name:'vector_add',spec:vector,inputs:inputs.slice(0,2),reference:([a,b])=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++)o[i]=f(a[i]+b[i]);return [o]},exact:true},
  {name:'affine_3d',spec:affine,inputs,reference:([x,y,z])=>matrix.map(([a,b,c,d])=>{const o=new Float32Array(x.length);for(let i=0;i<x.length;i++)o[i]=f(f(f(f(x[i]*a)+f(y[i]*b))+f(z[i]*c))+d);return o}),exact:true},
  {name:'arithmetic_96',spec:heavy,inputs:inputs.slice(0,1),reference:([a])=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++){let v=a[i];for(let n=0;n<48;n++)v=f(f(v*0.5)+1);o[i]=v}return [o]},exact:false}
]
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
