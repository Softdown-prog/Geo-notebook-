// Geo Notebook — automatic, deterministic dispatch over a JSON snapshot.
import {createNpcDecisionPool,validateNpcSnapshot} from './npc-batch.mjs'
import {createVerifiedCache} from './verified-cache.mjs'
import {requireInput as check} from '../rational.mjs'

function workScore(snapshot,unique) {
  const {world,maxBits}=snapshot
  const nodes=Array.isArray(world?.nodes)?world.nodes:[],edges=Array.isArray(world?.edges)?world.edges:[],
    facilities=Array.isArray(world?.facilities)?world.facilities:[]
  // Digits affect BigInt cost. A heuristic only; never part of a proof.
  let digits=1
  for(const node of nodes)if(Array.isArray(node?.point))
    for(const p of node.point)if(typeof p==='string')digits=Math.max(digits,Math.min(p.length,256))
  return unique*Math.max(1,nodes.length**2+edges.length+facilities.length)*
    Math.max(1,Math.ceil(maxBits/128))*Math.max(1,Math.ceil(digits/16))
}

/**
 * One snapshot per batch, exact-content decision cache, independent exact
 * math caches per serial/worker context. Deterministic policy; no timings
 * influence selection. Close the dispatcher after the final batch.
 */
export function createNpcDispatcher({
  workers=4,mode='auto',coldWork=400000,warmWork=60000,minParallel=64,
  decisionCache={entries:1024,bytes:8*1024*1024},
  mathCache={entries:1024,bytes:2*1024*1024}
}={}) {
  check(['auto','serial','parallel'].includes(mode),'invalid_dispatch_mode')
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8,'invalid_npc_workers')
  check(Number.isSafeInteger(coldWork)&&coldWork>=1&&Number.isSafeInteger(warmWork)&&warmWork>=1&&warmWork<=coldWork,'invalid_dispatch_threshold')
  check(Number.isSafeInteger(minParallel)&&minParallel>=2&&minParallel<=1024,'invalid_dispatch_minimum')
  const decisions=createVerifiedCache(decisionCache),serial=createNpcDecisionPool({workers:1,mathCache}),
    parallel=createNpcDecisionPool({workers,mathCache})
  let busy=false,closed=false,closing=null,worldKey=null
  const totals={batches:0,serial:0,parallel:0,cache:0,invalidations:0,requested:0,computed:0,cacheHits:0,coalesced:0}
  return {
    async run(input) {
      check(!closed,'npc_dispatch_closed');check(!busy,'npc_dispatch_busy')
      const snapshot=validateNpcSnapshot(input)
      const nextWorld=JSON.stringify(snapshot.world)
      const worldChanged=worldKey!==null&&worldKey!==nextWorld
      if(worldChanged){decisions.clear();totals.invalidations++}
      worldKey=nextWorld
      const reports=Array(snapshot.npcs.length),pending=new Map()
      let hits=0,coalesced=0
      for(let i=0;i<snapshot.npcs.length;i++){
        const npc=snapshot.npcs[i],key=JSON.stringify([snapshot.maxBits,npc])
        const hit=decisions.get(key)
        if(hit!==null){reports[i]=hit;hits++;continue}
        if(pending.has(key)){pending.get(key).indices.push(i);coalesced++;continue}
        pending.set(key,{npc,indices:[i]})
      }
      const unique=pending.size,score=workScore(snapshot,unique),resident=parallel.stats().resident,
        threshold=resident?warmWork:coldWork
      const path=!unique?'cache':workers>1&&(mode==='parallel'||mode==='auto'&&unique>=minParallel&&score>=threshold)?'parallel':'serial'
      busy=true
      try {
        if(unique){
          const jobs=[...pending.entries()]
          const resolved=await (path==='parallel'?parallel:serial).run({...snapshot,npcs:jobs.map(([,v])=>v.npc)})
          for(let j=0;j<jobs.length;j++){
            const [key,job]=jobs[j],r=resolved[j]
            if(r.status==='verified')decisions.put(key,r)
            const serialized=job.indices.length>1?JSON.stringify(r):null
            for(const [k,index] of job.indices.entries())reports[index]=k?JSON.parse(serialized):r
          }
        }
        totals.batches++;totals[path]++;totals.requested+=snapshot.npcs.length
        totals.computed+=unique;totals.cacheHits+=hits;totals.coalesced+=coalesced
        return {reports,dispatch:{path,requested:reports.length,computed:unique,cacheHits:hits,coalesced,worldChanged,score,threshold}}
      }finally{busy=false}
    },
    async warmWorkers(){
      check(!closed,'npc_dispatch_closed');check(!busy,'npc_dispatch_busy')
      busy=true
      try{await parallel.warm()}finally{busy=false}
    },
    stats(){return {totals:{...totals},decisions:decisions.stats(),math:{serial:serial.stats(),parallel:parallel.stats()}}},
    close(){
      check(!busy,'npc_dispatch_busy')
      if(!closing){closed=true;decisions.clear();closing=Promise.all([serial.close(),parallel.close()]).then(()=>undefined)}
      return closing
    }
  }
}
