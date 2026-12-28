import {performance} from 'node:perf_hooks'
import {cpus,availableParallelism} from 'node:os'
import {createHash} from 'node:crypto'
import {verify} from '../src/verify.mjs'
import {createNpcDecisionPool} from '../src/queue/npc-batch.mjs'
import {createNpcDispatcher} from '../src/queue/npc-dispatch.mjs'
import {parkWorld,visitor,simulatePark,simulateParkAuto} from '../examples/npc-park.mjs'

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const med=a=>Math.round([...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]*1000)/1000
const samples=3
const profile=i=>{const {id,...npc}=visitor(i);return npc}
const baseline=s=>s.npcs.map(npc=>verify({version:1,op:'decideNpc',args:[s.world,npc,s.maxBits]}))
const M=10n**60n
const near={nodes:[{id:'entry',point:['0','0']},{id:'a',point:[String(M),'1/2']},
  {id:'b',point:[String(M),'1/3']},{id:'goal',point:[String(2n*M),'5/4']}],
  edges:[{from:'entry',to:'a'},{from:'entry',to:'b'},{from:'a',to:'goal'},{from:'b',to:'goal'}],
  facilities:[{id:'food',node:'goal',kind:'food',price:'1'}]}
const cohorts=[
  {name:'park_repeated_1024',world:parkWorld(),npcs:Array.from({length:1024},(_,i)=>profile(i)),maxBits:128},
  {name:'park_distinct_384',world:parkWorld(),npcs:Array.from({length:384},(_,i)=>({...profile(i),budget:String(10+i)})),maxBits:128},
  {name:'rational_near_distinct_512',world:near,npcs:Array.from({length:512},(_,i)=>({...profile(0),weights:{distance:String(i+1),wait:'1',price:'0'}})),maxBits:512}
]
const timed=async fn=>{const t=performance.now(),value=await fn();return {value,ms:performance.now()-t}}
const results=[]
for(const {name,...snapshot} of cohorts){
  const ref=baseline(snapshot),signature=hash(ref)
  const changed=structuredClone(snapshot)
  changed.world.facilities[0].queue='3'
  const changedSig=hash(baseline(changed))
  const times={serial:[],resident4:[],autoCold:[],autoWarm:[],autoChanged:[],prewarmCost:[],autoPrewarmed:[]}
  let last=null,prewarmed=null
  const pool=createNpcDecisionPool({workers:4})
  try{
    await pool.run(snapshot)
    for(let i=0;i<samples;i++){
      const serial=await timed(()=>baseline(snapshot))
      const resident=await timed(()=>pool.run(snapshot))
      if(hash(serial.value)!==signature||hash(resident.value)!==signature)throw Error('baseline_parity')
      times.serial.push(serial.ms);times.resident4.push(resident.ms)
      const dispatcher=createNpcDispatcher()
      try{
        const cold=await timed(()=>dispatcher.run(snapshot))
        const warm=await timed(()=>dispatcher.run(snapshot))
        const update=await timed(()=>dispatcher.run(changed))
        if(hash(cold.value.reports)!==signature||hash(warm.value.reports)!==signature||hash(update.value.reports)!==changedSig)throw Error('dispatcher_parity')
        times.autoCold.push(cold.ms);times.autoWarm.push(warm.ms);times.autoChanged.push(update.ms)
        last={cold:cold.value.dispatch,warm:warm.value.dispatch,changed:update.value.dispatch,cache:dispatcher.stats()}
      }finally{await dispatcher.close()}
      const ready=createNpcDispatcher()
      try {
        const init=await timed(()=>ready.warmWorkers())
        const batch=await timed(()=>ready.run(snapshot))
        if(hash(batch.value.reports)!==signature)throw Error('prewarmed_parity')
        times.prewarmCost.push(init.ms);times.autoPrewarmed.push(batch.ms)
        prewarmed={dispatch:batch.value.dispatch,cache:ready.stats()}
      }finally{await ready.close()}
    }
  }finally{await pool.close()}
  results.push({name,npcs:snapshot.npcs.length,verified:ref.filter(r=>r.status==='verified').length,
    signature,changedSig,times:Object.fromEntries(Object.entries(times).map(([k,v])=>[k,{medianMs:med(v),samplesMs:v.map(n=>Math.round(n*1000)/1000)}])),...last,prewarmed})
}
const parkTimes={serial:[],auto:[]};let park
for(let i=0;i<samples;i++){
  const a=await timed(()=>simulatePark(128,10,128,3))
  const b=await timed(()=>simulateParkAuto(128,10,128,3))
  if(hash(a.value)!==hash(b.value.simulation))throw Error('park_parity')
  parkTimes.serial.push(a.ms);parkTimes.auto.push(b.ms)
  park={stats:b.value.simulation.stats,dispatch:b.value.dispatch,cache:b.value.cache,signature:hash(a.value)}
}
console.log(JSON.stringify({schema:'geo-notebook-npc-dispatch-v1',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,availableParallelism:availableParallelism()},
  samples,results,park:{...park,times:Object.fromEntries(Object.entries(parkTimes).map(([k,v])=>[k,{medianMs:med(v),samplesMs:v.map(n=>Math.round(n*1000)/1000)}]))}},null,2))
