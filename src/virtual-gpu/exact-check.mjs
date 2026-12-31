// Independent exact ideal-arithmetic reference using the existing Geo Notebook core.
// A mismatch can be legitimate float32 rounding; not itself an execution failure.
import * as q from '../rational.mjs'
import {compileKernel,integer} from './kernel.mjs'
const bits=new DataView(new ArrayBuffer(4))
function exactF32(n){
  bits.setFloat32(0,n)
  const b=bits.getUint32(0),e=(b>>>23)&255
  q.requireInput(e!==255,'vgpu_nonfinite_reference')
  const m=BigInt((b&0x7fffff)+(e?0x800000:0))*(b>>>31?-1n:1n),p=(e||1)-150
  return q.parse(p>=0?String(m<<BigInt(p)):m+'/'+(1n<<BigInt(-p)))
}
export function verifyExactLanes(spec,inputs,outputs,indices){
  const k=compileKernel(spec),size=outputs?.[0]?.length
  q.requireInput(k.version===1,'unsupported_vgpu_exact_collective')
  q.requireInput(integer(size,1,10_000_000)&&Array.isArray(inputs)&&inputs.length===k.inputCount&&
    Array.isArray(outputs)&&outputs.length===k.outputCount&&[...inputs,...outputs].every(v=>v instanceof Float32Array&&v.length===size),'invalid_vgpu_verification_buffers')
  q.requireInput(Array.isArray(indices)&&integer(indices.length,1,4096)&&new Set(indices).size===indices.length&&Array.from(indices).every(i=>integer(i,0,size-1)),'invalid_vgpu_samples')
  q.requireInput(k.code.every(s=>s.op!=='sqrt'),'unsupported_vgpu_exact_sqrt')
  const samples=[]
  for(const i of indices){
    const r=Array(k.registers),values=[]
    for(const s of k.code){
      switch(s.op){
        case 'load':r[s.dst]=exactF32(inputs[s.buffer][i]);break
        case 'const':r[s.dst]=exactF32(s.value);break
        case 'index':r[s.dst]=q.parse(String(i));break
        case 'add':r[s.dst]=q.add(r[s.a],r[s.b]);break
        case 'sub':r[s.dst]=q.sub(r[s.a],r[s.b]);break
        case 'mul':r[s.dst]=q.mul(r[s.a],r[s.b]);break
        case 'div':r[s.dst]=q.div(r[s.a],r[s.b]);break
        case 'min':r[s.dst]=q.compare(r[s.a],r[s.b])<=0?r[s.a]:r[s.b];break
        case 'max':r[s.dst]=q.compare(r[s.a],r[s.b])>=0?r[s.a]:r[s.b];break
        case 'abs':r[s.dst]=r[s.src].n<0n?q.sub(q.parse('0'),r[s.src]):r[s.src];break
        case 'store':{
          const actual=exactF32(outputs[s.buffer][i]),expected=r[s.src]
          values.push({buffer:s.buffer,exact:q.format(expected),actual:q.format(actual),equal:q.compare(actual,expected)===0});break
        }
      }
      if(s.op!=='store'){
        const v=r[s.dst]
        q.requireInput(v.n.toString(2).length<=2048&&v.d.toString(2).length<=2048,'vgpu_exact_reference_budget_exceeded')
      }
    }
    samples.push({lane:i,values})
  }
  const equal=samples.every(s=>s.values.every(v=>v.equal))
  return {kind:'sampled_ideal_rational_reference',status:equal?'equal_on_samples':'differs_from_ideal',samples}
}
