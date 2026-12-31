import {availableParallelism,cpus,totalmem,tmpdir} from 'node:os'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {dispatchVirtualGPU,createVirtualGPUDevice} from '../src/virtual-gpu.mjs'
import {dispatchNativeVirtualGPU} from '../src/virtual-gpu/native.mjs'
import {benchmarkWorkloads} from './virtual-gpu-workloads.mjs'
const size=Number(process.argv[2]??500000),repeats=Number(process.argv[3]??3)
if(!Number.isSafeInteger(size)||size<1||size>2000000||!Number.isSafeInteger(repeats)||repeats<3||repeats>9)throw Error('invalid benchmark size/repeats')
const dir=mkdtempSync(join(tmpdir(),'geo-vgpu-v2-')),compiler=process.env.CXX||'g++',source=fileURLToPath(new URL('../native/virtual-gpu/main.cpp',import.meta.url))
const device=createVirtualGPUDevice({maxWorkers:Math.min(4,availableParallelism())}),maxWorkers=Math.min(4,availableParallelism())
const digest=outputs=>{const h=createHash('sha256');for(const o of outputs)h.update(Buffer.from(o.buffer,o.byteOffset,o.byteLength));return h.digest('hex')}
const median=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]
const report={version:2,date:new Date().toISOString(),node:process.version,cpu:cpus()[0]?.model,availableParallelism:availableParallelism(),hostMemoryBytes:totalmem(),size,repeats,groupSize:64,
  notes:'Wall clock; persistent pool warmup separately timed; native fresh process, pipe transport and decode included. No GPU.',cases:[]}
try{
  const native={}
  for(const mode of ['scalar','simd']){
    const exe=join(dir,mode),args=['-O3','-std=c++17','-fno-fast-math','-ffp-contract=off',...(mode==='scalar'?['-DGEO_VGPU_FORCE_SCALAR']:[]),source,'-o',exe]
    const b=spawnSync(compiler,args,{encoding:'utf8',timeout:60000});assert.equal(b.status,0,b.stderr||String(b.error));native[mode]=exe
  }
  report.compiler=spawnSync(compiler,['--version'],{encoding:'utf8'}).stdout.split('\n')[0]
  const start=performance.now();await device.warmup();report.poolWarmupMs=performance.now()-start
  for(const c of benchmarkWorkloads(size)){
    const options={size,groupSize:64},expected=digest(c.reference(c.inputs)),modes={
      fresh4:()=>dispatchVirtualGPU(c.spec,c.inputs,{...options,workers:maxWorkers}),
      persistent1:()=>device.dispatch(c.spec,c.inputs,{...options,workers:1}),
      persistent2:()=>device.dispatch(c.spec,c.inputs,{...options,workers:Math.min(2,maxWorkers)}),
      persistent4:()=>device.dispatch(c.spec,c.inputs,{...options,workers:maxWorkers}),
      auto:()=>device.dispatch(c.spec,c.inputs,options),
      native_scalar:()=>dispatchNativeVirtualGPU(native.scalar,c.spec,c.inputs,options),
      native_simd:()=>dispatchNativeVirtualGPU(native.simd,c.spec,c.inputs,options)}
    const keys=Object.keys(modes),samples=Object.fromEntries(keys.map(k=>[k,[]])),direct=[]
    for(const k of keys)assert.equal(digest((await modes[k]()).outputs),expected)
    for(let n=0;n<repeats;n++){
      const t=performance.now(),o=c.reference(c.inputs);direct.push(performance.now()-t);assert.equal(digest(o),expected)
      for(let j=0;j<keys.length;j++){
        const k=keys[(n+j)%keys.length],r=await modes[k]();assert.equal(digest(r.outputs),expected);samples[k].push(r.report)
      }
    }
    const base=median(samples.fresh4.map(r=>r.totalMs))
    const configurations=keys.map(k=>{
      const s=samples[k],r=s[0],ms=s.map(x=>x.totalMs),m=median(ms)
      return {mode:k,totalMs:ms,medianMs:m,speedupVsFresh4:base/m,usedWorkers:r.usedWorkers,simdWidth:r.simdWidth??null,simdLanes:r.simdLanes??null,
        arithmeticOperations:r.arithmeticOperations,opsPerSecond:r.arithmeticOperations/(m/1000),samples:s}
    })
    report.cases.push({name:c.name,sha256:expected,directTimesMs:direct,directMedianMs:median(direct),configurations})
    console.error(c.name,configurations.map(x=>x.mode+':'+x.medianMs.toFixed(2)+'ms').join(' '))
  }
  console.log(JSON.stringify(report,null,2))
}finally{await device.close();rmSync(dir,{recursive:true,force:true})}
