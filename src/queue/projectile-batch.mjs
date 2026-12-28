import {Worker} from 'node:worker_threads'
import {verify} from '../verify.mjs'
import {requireInput as check} from '../rational.mjs'

const ops=new Set(['projectileVelocity','projectileAt','projectileStep','projectileImpact','projectileTrace','projectileBounce','physicsSphereSweep','physicsResolveContacts','physicsSceneStep','physicsRigidSceneStep','physicsJump','physicsFlightTrace','physicsCoasterTrace'])
function evaluate(requests){
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL('./projectile-worker.mjs',import.meta.url),{
      workerData:requests,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:128}})
    let delivered=false
    w.once('message',msg=>{
      delivered=true
      if(msg.error)reject(new RangeError(msg.error));else resolve(msg.results)
    })
    w.once('error',reject)
    w.once('exit',code=>{if(!delivered)reject(new Error('projectile_worker_exit_'+code))})
  })
}
// Finite independent game calculations. Results remain in input order;
// failures of individual calculations retain their verify diagnostics.
export async function projectileBatch(input,{workers=2}={}){
  check(Array.isArray(input)&&input.length>=1&&input.length<=1024&&
    Array.from(input).every(r=>r&&ops.has(r.op)),'invalid_projectile_batch')
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8,'invalid_projectile_workers')
  const requests=structuredClone(input)
  const dynamicsWork=requests.reduce((n,r)=>{
    if(r.op==='physicsRigidSceneStep'){
      const bodies=r.args?.[0]?.bodies?.length,steps=r.args?.[2],iterations=r.args?.[3]
      if(Number.isSafeInteger(bodies)&&bodies>=1&&bodies<=2048&&Number.isSafeInteger(steps)&&steps>=1&&steps<=256&&Number.isSafeInteger(iterations)&&iterations>=1&&iterations<=32)
        return n+bodies*steps*iterations
    }
    return n
  },0)
  check(dynamicsWork<=4194304,'rigid_batch_work_budget')
  const total=requests.reduce((n,r)=>{
    const steps=r.args?.[3]
    if(r.op==='physicsFlightTrace'){const nSteps=r.args?.[2];return n+(Number.isSafeInteger(nSteps)&&nSteps>=1&&nSteps<=512?nSteps:1)}
    if(r.op==='physicsCoasterTrace'){const nSegments=r.args?.[0]?.segments?.length;return n+(Number.isSafeInteger(nSegments)&&nSegments>=1&&nSegments<=256?nSegments:1)}
    if(r.op==='physicsSceneStep'){const events=r.args?.[0]?.maxEvents??16;return n+(Number.isSafeInteger(events)&&events>=1&&events<=32?events+1:1)}
    return n+(r.op==='projectileTrace'&&Number.isSafeInteger(steps)&&steps>=1&&steps<=512?steps:1)
  },0)
  check(total<=8192,'projectile_batch_step_budget')
  if(workers===1)return requests.map(verify)
  const size=Math.ceil(requests.length/workers),tasks=[]
  for(let i=0;i<requests.length;i+=size)tasks.push(evaluate(requests.slice(i,i+size)))
  const results=await Promise.allSettled(tasks)
  const failed=results.find(r=>r.status==='rejected')
  if(failed)throw failed.reason
  return results.flatMap(r=>r.value)
}

// Same deterministic queue, with a domain-neutral name for orchestration.
export const physicsBatch=projectileBatch
