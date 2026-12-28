// Geo Notebook / Softdown — bounded independent terrain/atmosphere jobs.
import {Worker} from 'node:worker_threads'
import {verify} from '../verify.mjs'
import {requireInput as check} from '../rational.mjs'

const ops=new Set(['terrainChunk','hydraulicErosion','sedimentTransport','mieScatter'])
const maxPayload=16*1024*1024
function charge(r){
  const a=r.args?.[0]
  if(!a||typeof a!=='object')return [1,1]
  if(r.op==='terrainChunk'){
    const n=Number.isSafeInteger(a.size)&&a.size>=1&&a.size<=64?(a.size+1)**2:1
    return [n*(Array.isArray(a.octaves)?Math.min(a.octaves.length,8):1),n*(a.mesh===true?6:1)]
  }
  if(r.op==='mieScatter'){
    const wavelengths=Array.isArray(a.wavelengthsNm)?Math.min(a.wavelengthsNm.length,32):1
    const angles=Array.isArray(a.cosTheta)?Math.min(a.cosTheta.length,64):1
    return [wavelengths*angles*48,wavelengths*angles]
  }
  const h=a.heights?.length,w=a.heights?.[0]?.length
  const n=Number.isSafeInteger(h)&&h>=1&&h<=128&&Number.isSafeInteger(w)&&w>=1&&w<=128?h*w:1
  const steps=r.op==='hydraulicErosion'&&Number.isSafeInteger(a.iterations)&&a.iterations>=0&&a.iterations<=64?Math.max(1,a.iterations):1
  return [n*steps,n*4]
}
function evaluate(requests){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./terrain-effects-worker.mjs',import.meta.url),{
      workerData:requests,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:128}})
    let delivered=false
    worker.once('message',m=>{
      delivered=true
      if(m.error)reject(new Error(m.error))
      else if(!Array.isArray(m.reports)||m.reports.length!==requests.length)reject(new Error('invalid_terrain_worker_report'))
      else resolve(m.reports)
    })
    worker.once('error',reject)
    worker.once('exit',code=>{if(!delivered)reject(new Error('terrain_worker_exit_'+code))})
  })
}
/** Batch of independent operations; not a distributed solver of one grid.
 * Serial and parallel preserve full envelopes and input order. */
export async function terrainEffectsBatch(input,{workers=2}={}){
  check(Array.isArray(input)&&input.length>=1&&input.length<=128&&
    Array.from(input).every(r=>r&&ops.has(r.op)),'invalid_terrain_effects_batch')
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8,'invalid_terrain_effects_workers')
  let serialized
  try{serialized=JSON.stringify(input)}catch{throw new RangeError('invalid_terrain_effects_payload')}
  check(typeof serialized==='string'&&Buffer.byteLength(serialized)<=maxPayload,'terrain_effects_payload_budget')
  const requests=structuredClone(input)
  let work=0,output=0
  for(const r of requests){const [w,o]=charge(r);work+=w;output+=o}
  check(work<=8388608,'terrain_effects_work_budget')
  check(output<=524288,'terrain_effects_output_budget')
  if(workers===1)return requests.map(verify)
  const size=Math.ceil(requests.length/workers),tasks=[]
  for(let i=0;i<requests.length;i+=size)tasks.push(evaluate(requests.slice(i,i+size)))
  const settled=await Promise.allSettled(tasks)
  const failed=settled.find(r=>r.status==='rejected')
  if(failed)throw failed.reason
  return settled.flatMap(r=>r.value)
}
