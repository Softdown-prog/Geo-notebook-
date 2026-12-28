import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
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
    check(Array.isArray(matrices)&&matrices.length===job.parts.length,'invalid_pose')
    for(const [part,p] of job.parts.entries()){
      const count=p.mesh.faces.length
      for(let start=0;start<count;start+=size){
        check(tasks.length<50000,'too_many_blocks')
        tasks.push({id:tasks.length,pose,part,start,end:Math.min(start+size,count)})
      }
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
  const ranked=pending.filter(t=>t.pose===pose).map(t=>({id:t.id,score:score(t)}))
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
  const seen=new Set()
  for(const t of tasks){
    const r=done[t.id],p=poses[t.pose]
    if(!r){p.pending++;continue}
    p.blocks++;p.pairs+=r.pairs
    for(const hit of r.contacts){
      const key=[t.pose,...hit.parts,hit.kind].join('/')
      if(!seen.has(key)){
        seen.add(key)
        p.contacts.push({...hit,parts:hit.parts.map(i=>job.parts[i].name)})
      }
    }
    if(r.partial||r.uncertain.length||r.nonUnit||r.orientation==='negative')p.review.push(t.id)
  }
  for(const p of poses)p.decision=p.contacts.length?'reject':p.pending||p.review.length?'review':'candidate'
  const complete=tasks.every(t=>done[t.id])
  return {complete,total:tasks.length,completed:Object.keys(done).length,poses,
    decision:poses.some(p=>p.decision==='reject')?'reject':poses.every(p=>p.decision==='candidate')?'candidate':'review'}
}

async function execute(input,{workers=2,blockSize=512,checkpoint,agent=localAgent,maxBlocks=Infinity}={}){
  check(integer(workers,1,8)&&integer(blockSize,1,8192)&&
    (maxBlocks===Infinity||integer(maxBlocks,0,50000)),'invalid_limits')
  const job=structuredClone(input),tasks=tasksFor(job,blockSize)
  const key=digest(['geo-queue-v1',job,blockSize])
  const done=await restore(checkpoint,key,tasks.length),pool=[]
  let remaining=maxBlocks
  try{
    while(remaining>0){
      const pending=tasks.filter(t=>!done[t.id])
      if(!pending.length)break
      const history=tasks.filter(t=>done[t.id]).map(t=>({...t,risk:done[t.id].contacts.length?2:done[t.id].partial?1:0}))
      const plan=await agent(structuredClone({pending,history,parts:job.parts.map(p=>p.name)}))
      if(plan?.pause===true)break
      check(Array.isArray(plan?.ids)&&integer(plan.ids.length,1,64)&&new Set(plan.ids).size===plan.ids.length&&
        plan.ids.every(i=>integer(i,0,tasks.length-1)&&!done[i]),'invalid_agent_plan')
      const ids=plan.ids.slice(0,remaining)
      for(let i=0;i<ids.length;i+=workers){
        const batch=ids.slice(i,i+workers)
        const results=await Promise.all(batch.map(async(id,j)=>{
          const worker=pool[j]??=new Worker(new URL('./worker.mjs',import.meta.url),{workerData:job,execArgv:[]})
          const reply=once(worker,'message')
          worker.postMessage(tasks[id])
          const [message]=await reply
          if(message.error)throw new RangeError(message.error)
          return message.result
        }))
        batch.forEach((id,j)=>{done[id]=results[j]})
        remaining-=batch.length
        await save(checkpoint,key,done)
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
