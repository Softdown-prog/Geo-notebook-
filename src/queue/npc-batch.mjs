// Deterministic NPC decisions over one immutable snapshot (Node worker_threads).
import {Worker} from 'node:worker_threads'
import {verifyWithNpcComparator} from '../verify.mjs'
import {createCostMemo} from './cost-memo.mjs'
import {readPrecision} from '../radicals.mjs'
import {requireInput as check} from '../rational.mjs'

function evaluate(snapshot,memo) {
  const {world,npcs,maxBits}=snapshot
  return npcs.map(npc=>verifyWithNpcComparator({version:1,op:'decideNpc',args:[world,npc,maxBits]},memo.compare))
}

function validateWorkers(workers) {
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8,'invalid_npc_workers')
}

export function validateNpcSnapshot(input) {
  check(input&&typeof input==='object'&&!Array.isArray(input)&&
    Object.keys(input).length===3&&Object.hasOwn(input,'world')&&
    Object.hasOwn(input,'npcs')&&Object.hasOwn(input,'maxBits'),'invalid_npc_batch')
  check(Array.isArray(input.npcs)&&input.npcs.length>=1&&input.npcs.length<=1024,'invalid_npc_batch_size')
  readPrecision(input.maxBits)
  // Reject oversized or non-JSON snapshots before dispatch.
  let encoded
  try{encoded=JSON.stringify(input)}catch{throw new RangeError('invalid_npc_batch_json')}
  check(Buffer.byteLength(encoded)<=2*1024*1024,'npc_batch_input_budget')
  const snapshot=JSON.parse(encoded)
  check(Object.hasOwn(snapshot,'world')&&Array.isArray(snapshot.npcs),'invalid_npc_batch_json')
  const nodes=Array.isArray(snapshot.world?.nodes)?snapshot.world.nodes.length:0
  const edges=Array.isArray(snapshot.world?.edges)?snapshot.world.edges.length:0
  const facilities=Array.isArray(snapshot.world?.facilities)?snapshot.world.facilities.length:0
  check(snapshot.npcs.length*Math.max(1,nodes*nodes+edges+facilities)<=1048576,'npc_batch_work_budget')
  return snapshot
}

function createSlot(mathCache) {
  const worker=new Worker(new URL('./npc-worker.mjs',import.meta.url),{
    execArgv:[],workerData:{mathCache},resourceLimits:{maxOldGenerationSizeMb:128}})
  let active=null,dead=false
  function fail(error) {
    const job=active;active=null;dead=true
    if(job)job.reject(error)
  }
  worker.on('error',fail)
  worker.on('exit',code=>fail(new Error('npc_worker_exit_'+code)))
  worker.on('message',msg=>{
    const job=active
    if(!job||msg?.id!==job.id) {
      fail(new Error('invalid_npc_worker_message'))
      void worker.terminate()
      return
    }
    active=null
    if(msg.error)job.reject(new Error(msg.error))
    else if(!Array.isArray(msg.results)||msg.results.length!==job.length)job.reject(new Error('invalid_npc_worker_result'))
    else job.resolve({reports:msg.results,mathCache:msg.mathCache})
  })
  return {
    dispatch(snapshot,id) {
      if(dead||active)return Promise.reject(new Error('npc_worker_unavailable'))
      return new Promise((resolve,reject)=>{
        active={id,length:snapshot.npcs.length,resolve,reject}
        try{worker.postMessage({id,snapshot})}
        catch(error){fail(error)}
      })
    },
    terminate:()=>worker.terminate()
  }
}

/**
 * Resident pool. One in-flight batch at a time; a caller must await the
 * barrier before mutating its world and close the pool in finally.
 * Workers are lazy, so invalid input does not create a thread.
 */
export function createNpcDecisionPool({workers=2,mathCache={entries:0,bytes:0}}={}) {
  validateWorkers(workers)
  const memo=createCostMemo(mathCache),slots=[],workerStats=[]
  let busy=false,closed=false,failed=false,id=0,closing=null
  return {
    async run(input) {
      check(!closed&&!failed,'npc_pool_closed')
      check(!busy,'npc_pool_busy')
      const snapshot=validateNpcSnapshot(input)
      if(workers===1)return evaluate(snapshot,memo)
      busy=true
      try{
        const size=Math.ceil(snapshot.npcs.length/workers),parts=[]
        const n=Math.ceil(snapshot.npcs.length/size)
        // Construct before dispatch: no orphan promise if a thread constructor fails.
        while(slots.length<n)slots.push(createSlot(mathCache))
        id++
        for(let offset=0,index=0;offset<snapshot.npcs.length;offset+=size,index++)
          parts.push(slots[index].dispatch({...snapshot,npcs:snapshot.npcs.slice(offset,offset+size)},id))
        const settled=await Promise.allSettled(parts)
        const error=settled.find(r=>r.status==='rejected')
        if(error)throw error.reason
        for(let i=0;i<settled.length;i++)workerStats[i]=settled[i].value.mathCache
        return settled.flatMap(r=>r.value.reports)
      }catch(error){failed=true;throw error}
      finally{busy=false}
    },
    async warm() {
      check(!closed&&!failed,'npc_pool_closed')
      check(!busy,'npc_pool_busy')
      if(workers===1)return
      busy=true
      try{
        while(slots.length<workers)slots.push(createSlot(mathCache))
        id++
        // Empty internal probe: brings each thread to its message loop.
        const settled=await Promise.allSettled(slots.map(slot=>slot.dispatch({world:null,npcs:[],maxBits:1},id)))
        const error=settled.find(r=>r.status==='rejected')
        if(error)throw error.reason
        for(let i=0;i<settled.length;i++)workerStats[i]=settled[i].value.mathCache
      }catch(error){failed=true;throw error}
      finally{busy=false}
    },
    stats(){return {serial:memo.stats(),workers:structuredClone(workerStats),resident:slots.length}},
    close() {
      if(!closing){
        closed=true
        closing=Promise.allSettled(slots.map(slot=>slot.terminate())).then(()=>undefined)
      }
      return closing
    }
  }
}

/**
 * One graph snapshot, up to 1024 visitors, stable input order. One-shot
 * wrapper for callers without a long-lived pool. Complete verify envelopes
 * include invalid and inconclusive decisions.
 */
export async function npcDecisionBatch(input,{workers=2}={}) {
  const pool=createNpcDecisionPool({workers})
  try{return await pool.run(input)}
  finally{await pool.close()}
}
