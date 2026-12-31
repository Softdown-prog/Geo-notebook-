import {Worker} from 'node:worker_threads'
import {requireInput as check} from '../rational.mjs'
function createSlot(){
  const worker=new Worker(new URL('./persistent-worker.mjs',import.meta.url))
  let alive=true,pending,next=0,readyResolve,readyReject
  const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject})
  function fail(error){
    alive=false;readyReject(error)
    if(pending){const job=pending;pending=null;job.reject(error)}
  }
  worker.on('message',m=>{
    if(m?.status==='ready'){worker.unref();readyResolve();return}
    if(!pending||pending.id!==m?.id){fail(new Error('vgpu_pool_protocol_error'));void worker.terminate();return}
    const job=pending;pending=null;worker.unref()
    if(m.status==='ok')job.resolve()
    else job.reject(new Error(m.diagnostic??'vgpu_pool_worker_failed'))
  })
  worker.on('error',fail)
  worker.on('exit',code=>fail(new Error('vgpu_pool_worker_exit:'+code)))
  return {ready,get alive(){return alive},async run(data){
    await ready
    check(alive&&!pending,'vgpu_pool_slot_unavailable')
    worker.ref()
    return new Promise((resolve,reject)=>{
      const id=++next;pending={id,resolve,reject}
      try{worker.postMessage({id,data})}catch(e){pending=null;worker.unref();reject(e)}
    })
  },async close(){await worker.terminate()}}
}
export class VirtualGPUWorkerPool{
  #slots=[]
  #closed=false
  async warmup(count){
    check(!this.#closed,'vgpu_pool_closed')
    const tasks=[]
    for(let i=0;i<count;i++){
      if(!this.#slots[i]?.alive)this.#slots[i]=createSlot()
      tasks.push(this.#slots[i].ready)
    }
    const all=await Promise.allSettled(tasks)
    const failed=all.find(x=>x.status==='rejected')
    if(failed)throw failed.reason
  }
  async run(jobs){
    await this.warmup(jobs.length)
    const all=await Promise.allSettled(jobs.map((data,i)=>this.#slots[i].run(data)))
    const failed=all.find(x=>x.status==='rejected')
    if(failed)throw failed.reason
  }
  get count(){return this.#slots.filter(s=>s?.alive).length}
  async close(){this.#closed=true;await Promise.allSettled(this.#slots.map(s=>s.close()));this.#slots=[]}
}
