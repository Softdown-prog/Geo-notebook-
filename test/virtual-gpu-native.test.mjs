import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir,endianness} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {dispatchNativeVirtualGPU} from '../src/virtual-gpu/native.mjs'
const compiler=process.env.CXX||'g++'
const source=fileURLToPath(new URL('../native/virtual-gpu/main.cpp',import.meta.url))
const spec={version:1,registers:4,inputCount:2,outputCount:2,instructions:[
  {op:'load',dst:0,buffer:0},{op:'load',dst:1,buffer:1},{op:'mul',dst:2,a:0,b:1},{op:'add',dst:2,a:2,b:1},
  {op:'sub',dst:2,a:2,b:1},{op:'store',src:2,buffer:0},{op:'index',dst:3},{op:'store',src:3,buffer:1}]}
const bits=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
test('native scalar and SSE2 backend match JS bytes across partial groups, signs and subnormals',async t=>{
  if(spawnSync(compiler,['--version']).error||endianness()!=='LE'){t.skip('native compiler or little-endian unavailable');return}
  const dir=mkdtempSync(join(tmpdir(),'geo-vgpu-'))
  try{
    const size=1031,inputs=[Float32Array.from({length:size},(_,i)=>i%7===0?-0:i%7===1?2**-149:(i%101)-50),Float32Array.from({length:size},(_,i)=>i%3===0?-1:0.5)]
    for(const scalar of [false,true]){
      const exe=join(dir,scalar?'scalar':'native')
      const build=spawnSync(compiler,['-O3','-std=c++17','-fno-fast-math','-ffp-contract=off','-Wall','-Wextra','-Werror',...(scalar?['-DGEO_VGPU_FORCE_SCALAR']:[]),source,'-o',exe],{encoding:'utf8',timeout:60000})
      assert.equal(build.status,0,build.stderr||String(build.error))
      for(const groupSize of [1,5,64,127]){
        const opts={size,groupSize},a=await dispatchVirtualGPU(spec,inputs,opts),b=await dispatchNativeVirtualGPU(exe,spec,inputs,opts)
        for(let j=0;j<a.outputs.length;j++)assert.deepEqual(bits(a.outputs[j]),bits(b.outputs[j]))
        if(scalar)assert.equal(b.report.simdWidth,1)
        assert.equal(b.report.simdLanes+b.report.scalarLanes,size)
        if(b.report.simdWidth===4&&groupSize>=4)assert.ok(b.report.simdLanes>0)
      }
      const overflow={version:1,registers:1,inputCount:0,outputCount:1,instructions:[{op:'const',dst:0,value:3e38},{op:'mul',dst:0,a:0,b:0},{op:'store',src:0,buffer:0}]}
      await assert.rejects(dispatchNativeVirtualGPU(exe,overflow,[],{size:5}),/nonfinite_result/)
      const div={...spec,instructions:spec.instructions.map(s=>s.op==='mul'?{...s,op:'div'}:s)}
      await assert.rejects(dispatchNativeVirtualGPU(exe,div,inputs,{size}),/unsupported_instruction/)
      await assert.rejects(dispatchNativeVirtualGPU(exe,spec,inputs,{size,memoryLimitBytes:4}),/memory_budget_exceeded/)
      const malformed=spawnSync(exe,[],{input:Buffer.alloc(3),timeout:5000})
      assert.equal(malformed.status,1)
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})
