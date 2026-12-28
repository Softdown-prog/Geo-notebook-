// Geo Notebook — deterministic selector/worker benchmark. Run with Node 24.
import {performance} from 'node:perf_hooks'
import {cpus,availableParallelism} from 'node:os'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {verify} from '../src/verify.mjs'
import {report} from '../src/contract.mjs'
import {readWorld,readNpc,decideNpc} from '../src/npc-decision.mjs'
import {npcDecisionBatch,createNpcDecisionPool} from '../src/queue/npc-batch.mjs'
import {parkWorld,visitor,simulatePark,simulateParkWorkers} from '../examples/npc-park.mjs'
import {compareCosts} from '../src/cost-comparison.mjs'
import {compareRadicalSums} from '../src/radicals.mjs'
import {previousCosts} from './npc-selector-reference.mjs'
import * as q from '../src/rational.mjs'

const rounds=3
const round=n=>Math.round(n*1000)/1000
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const counts=(xs,key)=>{const out={};for(const x of xs){const k=key(x);out[k]=(out[k]??0)+1}return out}
async function measure(fn,hash=digest) {
  const warm=await fn(),signature=hash(warm),samples=[]
  for(let i=0;i<rounds;i++){
    const start=performance.now(),value=await fn()
    samples.push(performance.now()-start)
    if(hash(value)!==signature)throw new Error('nondeterministic_benchmark')
  }
  return {warm,signature,medianMs:round(median(samples)),samplesMs:samples.map(round)}
}
const times=({signature,medianMs,samplesMs})=>({signature,medianMs,samplesMs})
const cost=radicals=>({radicals,penalty:q.parse('0')})
let seed=0x53534c34
const next=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n}
const sixth=[[1,1,8,8,15,15],[0,3,5,11,13,16]]
const seventh=[[],[]]
for(const [j,c] of [1,7,21,35,35,21,7,1].entries())seventh[j%2].push(...Array(c).fill(j))
const pair=(N,offsets)=>offsets.map(list=>cost(list.map(o=>({n:N+BigInt(o),d:1n}))))
const comparisonCases=[
  {name:'ordinary_rational_costs',pairs:Array.from({length:500},()=>{
    const gen=()=>({radicals:Array.from({length:2+next(6)},()=>q.parse(next(200)+'/'+(1+next(17)))),
      penalty:q.parse(next(30)+'/'+(1+next(11)))})
    return [gen(),gen()]
  })},
  {name:'sixth_order_1e120',pairs:Array.from({length:300},(_,i)=>pair(10n**120n+BigInt(i*17),i%2?sixth.slice().reverse():sixth))},
  {name:'seventh_order_64_terms_1e120',pairs:Array.from({length:300},(_,i)=>pair(10n**120n+BigInt(i*17),i%2?seventh.slice().reverse():seventh))}
]
const comparisons=[]
for(const {name,pairs} of comparisonCases){
  const old=await measure(()=>pairs.map(([a,b])=>previousCosts(a,b,128)))
  const modern=await measure(()=>pairs.map(([a,b])=>compareCosts(a,b,128)))
  for(let i=0;i<pairs.length;i++){
    const a=modern.warm[i],b=old.warm[i]
    if(b.result!==null&&a.result!==b.result)throw new Error('legacy_regression')
    const parse=list=>list.map(s=>{const [n,d='1']=s.split('/');return {n:BigInt(n),d:BigInt(d)}})
    const reference=compareRadicalSums(parse(a.args[0]),parse(a.args[1]),4096)
    if(reference===null||a.result!==null&&a.result!==reference)throw new Error('comparison_reference_mismatch')
  }
  comparisons.push({name,cases:pairs.length,
    previous:{...times(old),resolved:old.warm.filter(r=>r.result!==null).length},
    selector:{...times(modern),resolved:modern.warm.filter(r=>r.result!==null).length,
      strategies:counts(modern.warm,r=>r.strategy)}})
}

function worldNear(rational=false) {
  const M=10n**60n
  return {nodes:[
    {id:'entry',point:['0','0']},{id:'a',point:[String(M),rational?'1/2':'1000']},
    {id:'b',point:[String(M),rational?'1/3':'2000']},{id:'goal',point:[String(2n*M),rational?'5/4':'5000']}
  ],edges:[{from:'entry',to:'a'},{from:'entry',to:'b'},{from:'a',to:'goal'},{from:'b',to:'goal'}],
  facilities:[{id:'food',node:'goal',kind:'food',price:'1'}]}
}
const visitors=(n,near=false)=>Array.from({length:n},(_,i)=>{
  const {id,...npc}=visitor(i)
  return near?{...npc,needs:{food:'100',drink:'0',fun:'0'},budget:'10'}:
    {...npc,weights:{distance:'1',wait:String(1+i%4),price:i%3?'0':'1/2'}}
})
const cohorts=[
  {name:'park_1024',world:parkWorld(),npcs:visitors(1024),maxBits:128},
  {name:'near_wide_integer_512',world:worldNear(),npcs:visitors(512,true),maxBits:16},
  {name:'near_rational_256_low_budget',world:worldNear(true),npcs:visitors(256,true),maxBits:16},
  {name:'near_rational_256_refined',world:worldNear(true),npcs:visitors(256,true),maxBits:512},
]
const serial=({world,npcs,maxBits})=>npcs.map(npc=>verify({version:1,op:'decideNpc',args:[world,npc,maxBits]}))
function legacy({world,npcs,maxBits}) {
  return npcs.map(npc=>{
    const request={version:1,op:'decideNpc',args:[world,npc,maxBits]},steps=[]
    const result=decideNpc(readWorld(world),readNpc(npc),maxBits,steps,previousCosts)
    return report(request,result===null?'inconclusive':'verified','npc_priority_and_exact_cost_routes',
      steps,result,result===null?'precision_budget_exhausted':'ok')
  })
}
const batches=[],certificates=[]
for(const {name,...snapshot} of cohorts){
  const old=await measure(()=>legacy(snapshot))
  const normal=await measure(()=>serial(snapshot))
  const modes={},resident={}
  for(const workers of [1,2,4]){
    const m=await measure(()=>npcDecisionBatch(snapshot,{workers}))
    if(m.signature!==normal.signature)throw new Error('parallel_full_report_mismatch')
    modes[workers]=times(m)
    if(workers>1){
      const pool=createNpcDecisionPool({workers})
      try {
        const r=await measure(()=>pool.run(snapshot))
        if(r.signature!==normal.signature)throw new Error('resident_full_report_mismatch')
        resident[workers]=times(r)
      }finally{await pool.close()}
    }
  }
  for(let i=0;i<normal.warm.length;i++){
    const a=normal.warm[i],b=old.warm[i]
    if(b.status==='verified'&&(a.status!=='verified'||digest(a.result)!==digest(b.result)))
      throw new Error('legacy_route_regression')
    if(a.status==='verified'&&b.status!=='verified'){
      const reference=legacy({...snapshot,npcs:[snapshot.npcs[i]],maxBits:4096})[0]
      if(reference.status!=='verified'||digest(reference.result)!==digest(a.result))throw new Error('route_reference_mismatch')
    }
    for(const s of a.steps)if(s.moment?.certificate)certificates.push(s.moment.certificate)
  }
  const strategies=counts(normal.warm.flatMap(r=>r.steps.filter(s=>s.strategy)),s=>s.strategy)
  batches.push({name,npcs:snapshot.npcs.length,maxBits:snapshot.maxBits,
    previous:{...times(old),statuses:counts(old.warm,r=>r.status)},
    selector:{...times(normal),statuses:counts(normal.warm,r=>r.status),strategies},
    workers:modes,residentWorkers:resident,parity:'full_json_sha256'})
}
const py=spawnSync('python3',[fileURLToPath(new URL('./check-moment-certificate.py',import.meta.url))],
  {input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:8*1024*1024})
if(py.status!==0)throw new Error(py.stderr)
const verdicts=py.stdout.trim().split('\n').map(s=>JSON.parse(s))
if(verdicts.length!==certificates.length||verdicts.some((v,i)=>!v.valid||v.sign!==certificates[i].sign))throw new Error('npc_certificate_mismatch')
const park=await measure(()=>simulatePark(128,10,128,3))
const parallelPark=await measure(()=>simulateParkWorkers(128,10,128,3,4))
if(park.signature!==parallelPark.signature)throw new Error('tick_barrier_mismatch')
console.log(JSON.stringify({
  schema:'geo-notebook-npc-selector-study-v1',
  environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,availableParallelism:availableParallelism()},
  rounds,comparisons,batches,independentMomentChecks:{certificates:certificates.length,valid:verdicts.length},
  park:{count:128,waves:3,ticks:park.warm.snapshots.length,stats:park.warm.stats,
    serial:times(park),workers4:times(parallelPark),parity:'full_json_sha256'},
  sampleCertificate:certificates[0]
},null,2))
