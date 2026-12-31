// Geo Notebook — original CPU instruction interpreter, independent logical lanes.
import {requireInput as check} from '../rational.mjs'
const unary=new Set(['abs','sqrt'])
const binary=new Set(['add','sub','mul','div','min','max'])
export const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Number.isFinite(Math.fround(v))
const shape=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
export function compileKernel(spec){
  check(shape(spec,['version','registers','inputCount','outputCount','instructions'])&&spec.version===1,'invalid_vgpu_kernel')
  const {registers,inputCount,outputCount,instructions}=spec
  check(integer(registers,1,64)&&integer(inputCount,0,16)&&integer(outputCount,1,16)&&
    Array.isArray(instructions)&&integer(instructions.length,1,256),'invalid_vgpu_kernel_limits')
  const initialized=new Set(),stored=new Set()
  const reg=r=>check(integer(r,0,registers-1),'invalid_vgpu_register')
  const read=r=>{reg(r);check(initialized.has(r),'vgpu_uninitialized_register')}
  const dst=r=>{reg(r);initialized.add(r)}
  let arithmetic=0,loads=0,stores=0
  const code=[]
  for(const ins of instructions){
    check(ins!==null&&typeof ins==='object','invalid_vgpu_instruction')
    const {op}=ins
    if(op==='load'){
      check(shape(ins,['op','dst','buffer'])&&integer(ins.buffer,0,inputCount-1),'invalid_vgpu_load')
      dst(ins.dst);loads++
    }else if(op==='store'){
      check(shape(ins,['op','src','buffer'])&&integer(ins.buffer,0,outputCount-1)&&!stored.has(ins.buffer),'invalid_vgpu_store')
      read(ins.src);stored.add(ins.buffer);stores++
    }else if(op==='const'){
      check(shape(ins,['op','dst','value'])&&finite(ins.value),'invalid_vgpu_constant')
      dst(ins.dst)
    }else if(op==='index'){
      check(shape(ins,['op','dst']),'invalid_vgpu_index');dst(ins.dst)
    }else if(unary.has(op)){
      check(shape(ins,['op','dst','src']),'invalid_vgpu_unary')
      read(ins.src);dst(ins.dst);arithmetic++
    }else if(binary.has(op)){
      check(shape(ins,['op','dst','a','b']),'invalid_vgpu_binary')
      read(ins.a);read(ins.b);dst(ins.dst);arithmetic++
    }else throw new RangeError('unsupported_vgpu_instruction')
    code.push({...ins})
  }
  check(stored.size===outputCount,'vgpu_missing_output')
  return {registers,inputCount,outputCount,code,arithmetic,loads,stores}
}
export function f32(value,lane,pc){
  const rounded=Math.fround(value)
  if(!Number.isFinite(rounded))throw new RangeError('vgpu_nonfinite_result:lane='+lane+':pc='+pc)
  return rounded
}
export function runRange(kernel,inputs,outputs,start,end,groupSize){
  const r=new Float32Array(kernel.registers),{code}=kernel
  // Logical workgroups; active lanes execute in order, without padded-lane writes.
  for(let base=start;base<end;base+=groupSize){
    for(let i=base;i<Math.min(base+groupSize,end);i++){
      for(let pc=0;pc<code.length;pc++){
        const s=code[pc];let v
        switch(s.op){
          case 'load':r[s.dst]=inputs[s.buffer][i];continue
          case 'store':outputs[s.buffer][i]=r[s.src];continue
          case 'const':v=s.value;break
          case 'index':v=i;break
          case 'add':v=r[s.a]+r[s.b];break
          case 'sub':v=r[s.a]-r[s.b];break
          case 'mul':v=r[s.a]*r[s.b];break
          case 'div':
            if(r[s.b]===0)throw new RangeError('vgpu_division_by_zero:lane='+i+':pc='+pc)
            v=r[s.a]/r[s.b];break
          case 'min':v=Math.min(r[s.a],r[s.b]);break
          case 'max':v=Math.max(r[s.a],r[s.b]);break
          case 'abs':v=Math.abs(r[s.src]);break
          case 'sqrt':
            if(r[s.src]<0)throw new RangeError('vgpu_negative_sqrt:lane='+i+':pc='+pc)
            v=Math.sqrt(r[s.src]);break
          default:throw new RangeError('unsupported_vgpu_instruction')
        }
        r[s.dst]=f32(v,i,pc)
      }
    }
  }
}
