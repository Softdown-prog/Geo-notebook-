// Node-only orchestration. Geometry stays in the platform-neutral TS kernel.
import {Worker} from 'node:worker_threads'
import {readLoft,generateLoft} from './loft.ts'
const check=(ok,code)=>{if(!ok)throw new RangeError(code)}
export function evaluateLoft(recipe){
  try{return {status:'generated',mesh:generateLoft(recipe)}}
  catch(e){if(!(e instanceof RangeError))throw e;return {status:'invalid',diagnostic:e.message}}
}
function evaluateChunk(recipes){
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL('./loft-worker.mjs',import.meta.url),{workerData:recipes,execArgv:[],
      resourceLimits:{maxOldGenerationSizeMb:128}})
    let delivered=false
    w.once('message',m=>{delivered=true;if(m.error)reject(new Error(m.error));else resolve(m.results)})
    w.once('error',reject)
    w.once('exit',code=>{if(!delivered)reject(new Error('loft_worker_exit_'+code))})
  })
}
export async function proceduralBatch(input,{workers=2}={}){
  check(Array.isArray(input)&&input.length>=1&&input.length<=256,'invalid_loft_batch')
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8,'invalid_loft_workers')
  const results=Array(input.length),recipes=[],indices=[]
  let total=0
  for(let i=0;i<input.length;i++){
    try{
      const r=readLoft(input[i]);total+=r.profile.length*r.layers.length
      recipes.push(r);indices.push(i)
    }catch(e){if(!(e instanceof RangeError))throw e;results[i]={status:'invalid',diagnostic:e.message}}
  }
  check(total<=131072,'loft_batch_vertex_budget')
  if(!recipes.length)return results
  let generated
  if(workers===1)generated=recipes.map(evaluateLoft)
  else{
    const size=Math.ceil(recipes.length/workers),tasks=[]
    for(let i=0;i<recipes.length;i+=size)tasks.push(evaluateChunk(recipes.slice(i,i+size)))
    const settled=await Promise.allSettled(tasks),failure=settled.find(r=>r.status==='rejected')
    if(failure)throw failure.reason
    generated=settled.flatMap(r=>r.value)
  }
  for(let i=0;i<generated.length;i++)results[indices[i]]=generated[i]
  return results
}
