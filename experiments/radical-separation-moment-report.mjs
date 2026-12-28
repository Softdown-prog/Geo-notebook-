// Reproduce the directed-moment research campaign without external packages.
// Run node experiments/radical-separation-moment-report.mjs [--legacy]
import {performance} from 'node:perf_hooks'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {cpus} from 'node:os'
import {compareMomentSigns} from '../src/moment-sign.mjs'
import {dyadicReference} from './radical-separation-moment-reference.mjs'

const family=(base,a,b)=>[a,b].map(v=>v.map(x=>String(base+BigInt(x))))
const pair=[[1,1,8,8,15,15],[0,3,5,11,13,16]]
const seventh=[[],[]]
for(const [j,count] of [1,7,21,35,35,21,7,1].entries()) seventh[j%2].push(...Array(count).fill(j))
let seed=0x53463333
const next=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n}
const cohorts=[
  {name:'typical_small_window',cases:Array.from({length:300},()=>{
    const base=BigInt(1+next(500)),span=1+next(100),k=2+next(7)
    return family(base,Array.from({length:k},()=>next(span)),Array.from({length:k},()=>next(span)))
  })},
  {name:'wide_window',cases:Array.from({length:300},()=>{
    const span=1000+next(100000),k=2+next(7)
    return family(1n,Array.from({length:k},()=>next(span)),Array.from({length:k},()=>next(span)))
  })},
  ...[30,60,120].map(d=>({name:'order6_base_1e'+d,cases:Array.from({length:300},(_,i)=>
    family(10n**BigInt(d)+BigInt(i*17),...(i%2?[pair[1],pair[0]]:pair)))})),
  {name:'order7_64terms_base_1e120',cases:Array.from({length:300},(_,i)=>
    family(10n**120n+BigInt(i*17),...(i%2?[seventh[1],seventh[0]]:seventh)))}
]
const algorithms={
  directed_moments:(a,b)=>compareMomentSigns(a,b,12).result,
  reference_128:(a,b)=>dyadicReference(a,b,128).result,
  reference_4096:(a,b)=>dyadicReference(a,b,4096).result,
}
const legacy=process.argv.includes('--legacy')
if(legacy){
  const {tryMomentComparison}=await import('../src/radical-moments.mjs')
  const {readRadicands,compareRadicalSums}=await import('../src/radicals.mjs')
  algorithms.previous_moments=(a,b)=>tryMomentComparison(readRadicands(a),readRadicands(b))?.sign??null
  algorithms.previous_direct_4096=(a,b)=>compareRadicalSums(readRadicands(a),readRadicands(b),4096)
}

const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]
const round=x=>Math.round(x*1000)/1000
const certs=[]
const results=[]
for(const {name,cases} of cohorts){
  const reference=cases.map(([a,b])=>dyadicReference(a,b,4096))
  const methods={}
  for(const [label,fn] of Object.entries(algorithms)){
    // Warmup, then five samples including input parsing and proof construction.
    const expected=cases.map(([a,b])=>fn(a,b))
    for(let i=0;i<expected.length;i++){
      if(expected[i]!==null && reference[i].result!==null && expected[i]!==reference[i].result)
        throw new Error('differential_mismatch '+name+' '+label+' '+i)
    }
    const times=[]
    for(let t=0;t<5;t++){
      const start=performance.now()
      const repeat=cases.map(([a,b])=>fn(a,b))
      times.push(performance.now()-start)
      if(repeat.some((x,i)=>x!==expected[i]))throw new Error('nondeterministic_result')
    }
    methods[label]={decided:expected.filter(x=>x!==null).length,
      inconclusive:expected.filter(x=>x===null).length,medianMs:round(med(times)),samplesMs:times.map(round)}
  }
  let degrees={}, orders={}, unconfirmed=0
  for(let i=0;i<cases.length;i++){
    const r=compareMomentSigns(...cases[i],12)
    if(r.certificate){
      certs.push(r.certificate)
      const key=r.certificate.degree??'identity',order=r.certificate.firstNonzeroOrder??'identity'
      degrees[key]=(degrees[key]??0)+1;orders[order]=(orders[order]??0)+1
      if(reference[i].result===null)unconfirmed++
    }
  }
  const resolvedBits=reference.filter(r=>r.result!==null).map(r=>r.bits)
  results.push({name,cases:cases.length,methods,certificatesWithoutDyadicDecision:unconfirmed,
    degrees,orders,referenceMaxBits:resolvedBits.length?Math.max(...resolvedBits):null})
}
const input=certs.map(c=>JSON.stringify(c)).join('\n')+'\n'
const start=performance.now()
const proc=spawnSync('python3',[fileURLToPath(new URL('./check-moment-certificate.py',import.meta.url))],
  {input,encoding:'utf8',maxBuffer:8*1024*1024})
const checkMs=performance.now()-start
if(proc.status!==0)throw new Error(proc.stderr)
const checks=proc.stdout.trim().split('\n').map(s=>JSON.parse(s))
if(checks.length!==certs.length||checks.some((c,i)=>!c.valid||c.sign!==certs[i].sign))throw new Error('independent_verification_failed')
const sample=compareMomentSigns(...family(10n**120n,...pair)).certificate
const report={schema:'geo-notebook-moment-study-v1',
  environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model},
  options:{seed:'0x53463333',samples:5,degreeBudget:12,legacy,cohortSize:300},
  results,independentCheck:{certificates:checks.length,valid:checks.length,
    totalMs:round(checkMs),jsonlBytes:Buffer.byteLength(input),pythonVersion:spawnSync('python3',['--version'],{encoding:'utf8'}).stdout.trim()},
  example:sample}
console.log(JSON.stringify(report,null,2))
