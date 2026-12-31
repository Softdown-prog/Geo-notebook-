// Geo Notebook — original CPU instruction interpreter, independent logical lanes.
import {requireInput as check} from '../rational.mjs'
const unary=new Set(['abs','sqrt'])
const binary=new Set(['add','sub','mul','div','min','max'])
export const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Number.isFinite(Math.fround(v))
const shape=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
export function compileKernel(spec){
  const collective=spec?.version===2
  const fields=['version','registers','inputCount','outputCount','instructions']
  check(shape(spec,collective?[...fields,'localBanks','groupSize']:fields)&&(collective||spec.version===1),'invalid_vgpu_kernel')
  if(collective){
    check(integer(spec.localBanks,1,16),'invalid_vgpu_local_banks')
    check(integer(spec.groupSize,1,1024),'invalid_vgpu_group_size')
  }
  const {registers,inputCount,outputCount,instructions}=spec
  check(integer(registers,1,64)&&integer(inputCount,0,16)&&integer(outputCount,1,16)&&
    Array.isArray(instructions)&&integer(instructions.length,1,256),'invalid_vgpu_kernel_limits')
  const initialized=new Set(),stored=new Set()
  const reg=r=>check(integer(r,0,registers-1),'invalid_vgpu_register')
  const read=r=>{reg(r);check(initialized.has(r),'vgpu_uninitialized_register')}
  const dst=r=>{reg(r);initialized.add(r)}
  let arithmetic=0,loads=0,stores=0,localLoads=0,localStores=0,barriers=0
  const published=new Set(),dirty=new Set()
  const bank=b=>check(integer(b,0,spec.localBanks-1),'invalid_vgpu_local_bank')
  const readable=b=>{bank(b);check(!dirty.has(b),'vgpu_local_read_requires_barrier');check(published.has(b),'vgpu_uninitialized_local_bank')}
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
    }else if(op==='index'||collective&&['local_index','group_index','group_length'].includes(op)){
      check(shape(ins,['op','dst']),'invalid_vgpu_index');dst(ins.dst)
    }else if(collective&&op==='local_store'){
      check(shape(ins,['op','bank','src']),'invalid_vgpu_local_store');bank(ins.bank);read(ins.src)
      check(!dirty.has(ins.bank),'vgpu_duplicate_local_write_before_barrier');dirty.add(ins.bank);localStores++
    }else if(collective&&op==='local_load'){
      check(shape(ins,['op','bank','dst','offset'])&&integer(ins.offset,-1023,1023),'invalid_vgpu_local_load')
      readable(ins.bank);dst(ins.dst);localLoads++
    }else if(collective&&op==='local_broadcast'){
      check(shape(ins,['op','bank','dst','edge'])&&['first','last'].includes(ins.edge),'invalid_vgpu_local_broadcast')
      readable(ins.bank);dst(ins.dst);localLoads++
    }else if(collective&&op==='barrier'){
      check(shape(ins,['op']),'invalid_vgpu_barrier')
      for(const b of dirty)published.add(b);dirty.clear();barriers++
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
  check(dirty.size===0,'vgpu_local_write_requires_final_barrier')
  return {version:spec.version,registers,inputCount,outputCount,code,arithmetic,loads,stores,
    ...(collective?{localBanks:spec.localBanks,groupSize:spec.groupSize,localLoads,localStores,barriers}:{})}
}
export function f32(value,lane,pc){
  const rounded=Math.fround(value)
  if(!Number.isFinite(rounded))throw new RangeError('vgpu_nonfinite_result:lane='+lane+':pc='+pc)
  return rounded
}
export function runRange(kernel,inputs,outputs,start,end,groupSize){
  if(kernel.version===2)return runWorkgroupRange(kernel,inputs,outputs,start,end,groupSize)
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

// Each instruction runs across every active lane before advancing. A local bank has
// one exclusive cell per lane. Static validation prevents any reads of an unpublished
// bank or a bank with pending writes, so a barrier publishes without a physical copy.
// Registers and banks are reused across groups; no reads can precede initialization.
function runWorkgroupRange(kernel,inputs,outputs,start,end,groupSize){
  const r=new Float32Array(kernel.registers*groupSize)
  const local=new Float32Array(kernel.localBanks*groupSize)
  for(let base=start;base<end;base+=groupSize){
    const active=Math.min(groupSize,end-base)
    for(let pc=0;pc<kernel.code.length;pc++){
      const s=kernel.code[pc],d=s.dst*groupSize,a=s.a*groupSize,b=s.b*groupSize,src=s.src*groupSize,bank=s.bank*groupSize
      switch(s.op){
        case 'barrier':continue
        case 'load':r.set(inputs[s.buffer].subarray(base,base+active),d);continue
        case 'store':outputs[s.buffer].set(r.subarray(src,src+active),base);continue
        case 'const':r.fill(Math.fround(s.value),d,d+active);continue
        case 'local_store':local.set(r.subarray(src,src+active),bank);continue
        case 'local_broadcast':r.fill(local[bank+(s.edge==='first'?0:active-1)],d,d+active);continue
        case 'local_load':
          for(let lane=0;lane<active;lane++){const n=lane+s.offset;r[d+lane]=n>=0&&n<active?local[bank+n]:0}
          continue
        case 'index':for(let lane=0;lane<active;lane++)r[d+lane]=base+lane;continue
        case 'local_index':for(let lane=0;lane<active;lane++)r[d+lane]=lane;continue
        case 'group_index':r.fill(Math.floor(base/groupSize),d,d+active);continue
        case 'group_length':r.fill(active,d,d+active);continue
      }
      for(let lane=0;lane<active;lane++){
        let v
        switch(s.op){
          case 'add':v=r[a+lane]+r[b+lane];break
          case 'sub':v=r[a+lane]-r[b+lane];break
          case 'mul':v=r[a+lane]*r[b+lane];break
          case 'div':
            if(r[b+lane]===0)throw new RangeError('vgpu_division_by_zero:lane='+(base+lane)+':pc='+pc)
            v=r[a+lane]/r[b+lane];break
          case 'min':v=Math.min(r[a+lane],r[b+lane]);break
          case 'max':v=Math.max(r[a+lane],r[b+lane]);break
          case 'abs':v=Math.abs(r[src+lane]);break
          case 'sqrt':
            if(r[src+lane]<0)throw new RangeError('vgpu_negative_sqrt:lane='+(base+lane)+':pc='+pc)
            v=Math.sqrt(r[src+lane]);break
          default:throw new RangeError('unsupported_vgpu_instruction')
        }
        r[d+lane]=f32(v,base+lane,pc)
      }
    }
  }
}
