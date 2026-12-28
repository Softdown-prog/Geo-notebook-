import {Worker} from 'node:worker_threads'
import {compileRigJob,rigCoverage} from './rig-job.mjs'
import {validateSkeleton} from './skeleton.mjs'
import {memoryPlan,memorySample} from './memory.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {readFile,writeFile,rename,unlink,open} from 'node:fs/promises'
import {requireInput as check} from '../rational.mjs'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max

function tasksFor(job,size){
  check(Array.isArray(job?.parts)&&integer(job.parts.length,1,32)&&
    Array.isArray(job.poses)&&integer(job.poses.length,1,256),'invalid_job')
  const names=new Set(),tasks=[]
  for(const [i,p] of job.parts.entries()){
    check(typeof p?.name==='string'&&p.name.length>0&&!names.has(p.name),'invalid_part')
    names.add(p.name)
    check(p.parent==null||integer(p.parent,0,i-1),'invalid_parent')
    check(Array.isArray(p.mesh?.faces)&&integer(p.mesh.faces.length,4,100000),'invalid_faces')
  }
  for(const [pose,matrices] of job.poses.entries()){
    check(job.rig||Array.isArray(matrices)&&matrices.length===job.parts.length,'invalid_pose')
    for(const [part,p] of job.parts.entries()){
      const count=p.mesh.faces.length
      for(let start=0;start<count;start+=size){
        check(tasks.length<50000,'too_many_blocks')
        tasks.push({id:tasks.length,pose,part,start,end:Math.min(start+size,count)})
      }
    }
  }
  check(job.motion===undefined||job.motion==='worldLinear','invalid_motion')
  validateSkeleton(job)
  if(job.motion)for(let pose=0;pose+1<job.poses.length;pose++){
    for(const [part,p] of job.parts.entries()){
      // Last part owns no cross-part pairs but must certify its transform.
      const count=part===job.parts.length-1?1:p.mesh.faces.length
      for(let start=0;start<count;start+=size){
        check(tasks.length<50000,'too_many_blocks')
        tasks.push({id:tasks.length,pose,part,start,end:part===job.parts.length-1?0:Math.min(start+size,count),motion:true})
      }
    }
  }
  if(job.rig?.continuous)for(let pose=0;pose+1<job.poses.length;pose++){
    for(const [part,p] of job.parts.entries())for(let start=0;start<p.mesh.faces.length;start+=size){
      check(tasks.length<50000,'too_many_blocks')
      tasks.push({id:tasks.length,pose,part,start,end:Math.min(start+size,p.mesh.faces.length),motion:true,skinInterval:true})
    }
  }
  return tasks
}

// Integer perceptron retrained in canonical order from completed blocks.
// Sparse features identify the part, the face interval and the pose.
export function localAgent({pending,history}){
  const weights=new Map()
  const features=t=>['part/'+t.part,'range/'+t.part+'/'+t.start,'pose/'+t.pose]
  const score=t=>features(t).reduce((n,key)=>n+(weights.get(key)??0),0)
  for(const t of history){
    const label=t.risk>0?1:-1
    if(label*score(t)<=0)for(const key of features(t)){
      weights.set(key,(weights.get(key)??0)+label)
    }
  }
  const pose=pending[0].pose
  const ranked=pending.filter(t=>t.pose===pose&&t.motion===pending[0].motion).map(t=>({id:t.id,score:score(t)}))
  ranked.sort((a,b)=>b.score-a.score||a.id-b.id)
  return {ids:ranked.slice(0,8).map(t=>t.id)}
}

async function restore(path,key,total){
  if(!path)return {}
  let raw
  try{raw=await readFile(path,'utf8')}catch(e){if(e.code==='ENOENT')return {};throw e}
  const saved=JSON.parse(raw)
  check(saved.key===key,'checkpoint_mismatch')
  check(saved.checksum===digest([key,saved.done])&&Object.keys(saved.done).every(k=>
    String(Number(k))===k&&integer(Number(k),0,total-1)),'checkpoint_corrupt')
  return saved.done
}
async function save(path,key,done){
  if(!path)return
  const tmp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(tmp,JSON.stringify({key,done,checksum:digest([key,done])}),{flag:'wx',flush:true})
    await rename(tmp,path)
  }finally{await unlink(tmp).catch(()=>{})}
}
function report(job,tasks,done){
  const poses=job.poses.map((_,pose)=>({pose,blocks:0,pairs:0,contacts:[],review:[],pending:0}))
  const intervals=job.motion?job.poses.slice(1).map((_,from)=>({from,to:from+1,blocks:0,pairs:0,contacts:[],review:[],pending:0})):[]
  const deformation=job.rig?.continuous?job.poses.slice(1).map(()=>({pending:0,blocks:0,certified:0,
    unresolved:0,visits:0,affine:true,witnesses:[],invalid:[]})):[]
  if(job.rig?.continuousContacts)for(const d of deformation)d.contacts={pairs:0,certified:0,unresolved:0,visits:0,
    comparisons:0,partial:false,witnesses:[],affineBlocks:0,witnessStoppedBlocks:0}
  const seen=new Set()
  for(const t of tasks){
    const r=done[t.id]
    if(t.skinInterval){
      const d=deformation[t.pose]
      if(!r){d.pending++;continue}
      d.blocks++
      if(r.invalid){d.unresolved+=t.end-t.start;d.affine=false;d.invalid.push({block:t.id,diagnostic:r.invalid});continue}
      const s=r.skin
      d.certified+=s.certified;d.unresolved+=s.unresolved;d.visits+=s.visits;d.affine&&=s.affine
      for(const w of s.witnesses)d.witnesses.push({...w,part:job.parts[t.part].name})
      if(r.skinContacts){
        const c=r.skinContacts,dst=d.contacts
        for(const k of ['pairs','certified','unresolved','visits','comparisons'])dst[k]+=c[k]??0
        dst.partial||=c.partial;dst.affineBlocks+=Number(c.commonAffine);dst.witnessStoppedBlocks+=Number(c.stoppedOnWitness)
        for(const w of c.witnesses)dst.witnesses.push({...w,parts:w.parts.map(i=>job.parts[i].name)})
      }
      continue
    }
    const p=(t.motion?intervals:poses)[t.pose]
    if(!r){p.pending++;continue}
    p.blocks++;p.pairs+=r.pairs
    if(r.invalid)(p.invalid??=[]).push({block:t.id,diagnostic:r.invalid})
    for(const hit of r.contacts){
      const key=[Boolean(t.motion),t.pose,...hit.parts,hit.kind].join('/')
      if(!seen.has(key)){
        seen.add(key)
        p.contacts.push({...hit,parts:hit.parts.map(i=>job.parts[i].name)})
      }
    }
    if(r.smooth)(p.smooth??=[]).push({part:job.parts[t.part].name,...r.smooth})
    if(r.partial||r.uncertain.length||r.nonUnit||r.orientation==='negative'||r.smooth?.zero||r.smooth?.misaligned)p.review.push(t.id)
  }
  for(const p of [...poses,...intervals])p.decision=p.contacts.length||p.invalid?.length?'reject':p.pending||p.review.length?'review':'candidate'
  for(const d of deformation)if(d.pending)d.affine=false
  const coverage=job.rig?rigCoverage(job,poses,deformation):null
  const decisions=[...poses,...intervals,...(coverage?.intervals??[])]
  const complete=tasks.every(t=>done[t.id])
  return {complete,total:tasks.length,completed:Object.keys(done).length,poses,
    ...(job.motion?{intervals}:{}),...(coverage?{rig:coverage,frames:job.poses}:{}),...(job.skeleton?{skeleton:'keyframes_validated'}:{}),
    decision:decisions.some(p=>p.decision==='reject')?'reject':
      decisions.every(p=>p.decision==='candidate')?'candidate':'review'}
}

function request(worker,task){
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{worker.off('message',reply);worker.off('error',fail);worker.off('exit',exit)}
    const reply=message=>{cleanup();message.error?reject(new RangeError(message.error)):resolve(message)}
    const fail=e=>{cleanup();reject(e)}
    const exit=code=>fail(new Error('worker_exit_'+code))
    worker.once('message',reply);worker.once('error',fail);worker.once('exit',exit)
    worker.postMessage(task)
  })
}
async function execute(input,{workers=2,blockSize=512,checkpoint,agent=localAgent,maxBlocks=Infinity,
  memoryBudgetMB=2048,onMemory=()=>{}}={}){
  check(integer(workers,1,8)&&integer(blockSize,1,8192)&&
    (maxBlocks===Infinity||integer(maxBlocks,0,50000))&&integer(memoryBudgetMB,128,65536)&&typeof onMemory==='function','invalid_limits')
  const job=compileRigJob(structuredClone(input)),tasks=tasksFor(job,blockSize)
  const extendedRig=job.rig&&(job.rig.continuous||job.parts.some(p=>p.smooth)||job.rig.bones.some(b=>b.bindRotation!==undefined))
  const key=digest([job.rig?(job.rig.continuousContacts?'geo-queue-rig-v3':extendedRig?'geo-queue-rig-v2':'geo-queue-rig-v1'):job.motion||job.skeleton?'geo-queue-v2':'geo-queue-v1',job,blockSize])
  const done=await restore(checkpoint,key,tasks.length),pool=[]
  const faces=job.parts.reduce((n,p)=>n+p.mesh.faces.length,0)
  let remaining=maxBlocks
  const planMemory=()=>{
    const sample=memorySample()
    return {...sample,...memoryPlan({...sample,requested:workers,faces,motion:Boolean(job.motion||job.rig),budgetMB:memoryBudgetMB,active:pool.length})}
  }
  try{
    while(remaining>0){
      const pending=tasks.filter(t=>!done[t.id])
      if(!pending.length)break
      const history=tasks.filter(t=>done[t.id]).map(t=>({...t,risk:done[t.id].invalid||done[t.id].contacts.length||done[t.id].skin?.witnesses.length||done[t.id].skinContacts?.witnesses.length?2:done[t.id].partial||done[t.id].skin?.unresolved||done[t.id].skinContacts?.unresolved||done[t.id].skinContacts?.partial?1:0}))
      const plan=await agent(structuredClone({pending,history,parts:job.parts.map(p=>p.name)}))
      if(plan?.pause===true)break
      check(Array.isArray(plan?.ids)&&integer(plan.ids.length,1,64)&&new Set(plan.ids).size===plan.ids.length&&
        plan.ids.every(i=>integer(i,0,tasks.length-1)&&!done[i]),'invalid_agent_plan')
      const ids=plan.ids.slice(0,remaining)
      for(let i=0;i<ids.length;){
        let memory=planMemory()
        if(!memory.count&&pool.length){
          await Promise.all(pool.splice(0).map(w=>w.terminate()))
          memory=planMemory()
        }
        onMemory({...memory,phase:'admission'})
        if(!memory.count)return {...report(job,tasks,done),paused:'memory_budget'}
        const batch=ids.slice(i,i+memory.count)
        try{
          const results=await Promise.all(batch.map(async(id,j)=>{
            const worker=pool[j]??=new Worker(new URL('./worker.mjs',import.meta.url),{
              workerData:job,execArgv:[],
              resourceLimits:{maxOldGenerationSizeMb:memory.workerMB,maxYoungGenerationSizeMb:64}})
            return request(worker,tasks[id])
          }))
          batch.forEach((id,j)=>{done[id]=results[j].result})
          remaining-=batch.length;i+=batch.length
          await save(checkpoint,key,done)
          onMemory({...memorySample(),phase:'batch',active:pool.length,heapMB:results.map(r=>r.heapMB)})
        }catch(error){
          if(error.code!=='ERR_WORKER_OUT_OF_MEMORY')throw error
          onMemory({...memorySample(),phase:'worker_memory_limit'})
          return {...report(job,tasks,done),paused:'worker_memory_limit'}
        }
      }
    }
    return report(job,tasks,done)
  }finally{await Promise.all(pool.map(w=>w.terminate()))}
}

// A single coordinator owns each local checkpoint during a run.
export async function inspect(input,options={}){
  if(!options.checkpoint)return execute(input,options)
  const path=options.checkpoint+'.lock'
  const handle=await open(path,'wx')
  try{
    await handle.writeFile(String(process.pid))
    return await execute(input,options)
  }finally{
    await handle.close()
    await unlink(path)
  }
}
