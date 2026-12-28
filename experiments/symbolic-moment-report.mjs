// Geo Notebook — compact symbolic scale campaign, completely synthetic.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {performance} from 'node:perf_hooks'
import {availableParallelism,cpus} from 'node:os'
import {writeFileSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import {finiteDifference,expandedDyadic} from './symbolic-moment-reference.mjs'
const call=raw=>verify({version:1,op:'compareSymbolicRadicalSums',args:[raw]})
const bytes=x=>Buffer.byteLength(JSON.stringify(x))
const round=n=>Number(n.toFixed(3))
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]
const certificates=[]
const groups=[]
const cases=(order,E,n)=>Array.from({length:n},(_,i)=>finiteDifference(order,E,{offset:BigInt(i%11),step:BigInt(1+i%17),reverse:i%2===1}))
for(const E of [399,999,9999,999999])for(const order of [1,2,6,7,16,32,64]){
  const input=cases(order,E,48),times=[]
  let first
  for(let run=0;run<3;run++){
    const t=performance.now(),out=input.map(call)
    times.push(round(performance.now()-t))
    for(let i=0;i<out.length;i++){
      const r=out[i]
      assert.equal(r.status,'verified',r.diagnostic)
      assert.equal(r.result.sign,i%2===1?1:-1)
      assert.equal(r.result.certificate.firstNonzeroOrder,order)
      assert.equal(r.steps[0].rootsEvaluated,0)
      assert.equal(r.steps[0].baseExpanded,false)
    }
    if(!first)first=out
    else assert.deepEqual(out,first)
  }
  certificates.push(...first.map(r=>r.result.certificate))
  groups.push({radicandDigits:E+1,order,cases:input.length,verified:first.length,
    medianMs:median(times),samplesMs:times,maxRequestBytes:Math.max(...input.map(bytes)),
    maxCertificateBytes:Math.max(...first.map(r=>bytes(r.result.certificate))),exampleMagnitude:first[0].result.magnitude})
}
const wideOffsets=[]
for(const E of [399,999,9999,999999])for(const order of [6,16,64]){
  const raw=finiteDifference(order,E,{offset:3n,step:10n**120n})
  const t=performance.now(),r=call(raw),ms=round(performance.now()-t)
  assert.equal(r.status,'verified',r.diagnostic);assert.equal(r.result.sign,-1)
  certificates.push(r.result.certificate)
  wideOffsets.push({radicandDigits:E+1,order,maxOffsetDigits:Math.max(...[...raw.left,...raw.right].map(v=>v.offset.length)),
    ms,requestBytes:bytes(raw),certificateBytes:bytes(r.result.certificate),minimumExponent:r.result.certificate.minimumExponent,magnitude:r.result.magnitude})
}
const direct=[]
for(const E of [399,999])for(const order of [6,7,16]){
  const input=cases(order,E,4),timesS=[],timesD=[]
  let roots=0,maxBits=0
  for(let i=0;i<3;i++){
    let t=performance.now(),symbolic=input.map(call);timesS.push(round(performance.now()-t))
    t=performance.now();const full=input.map(x=>expandedDyadic(x,65536));timesD.push(round(performance.now()-t))
    for(let j=0;j<full.length;j++)assert.equal(full[j].sign,symbolic[j].result.sign)
    roots=full.reduce((sum,r)=>sum+r.roots,0);maxBits=Math.max(...full.map(r=>r.bits))
  }
  direct.push({radicandDigits:E+1,order,cases:input.length,verified:input.length,
    symbolicMedianMs:median(timesS),symbolicSamplesMs:timesS,dyadicMedianMs:median(timesD),dyadicSamplesMs:timesD,
    dyadicMaxBits:maxBits,dyadicRootEvaluations:roots,symbolicRootEvaluations:0})
}
let seed=20261228
const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
const dispersed={cases:300,verified:0,inconclusive:0,referenceInconclusive:0,disagreements:0}
for(let i=0;i<dispersed.cases;i++){
  const list=()=>Array.from({length:4},()=>({offset:String(rnd()%1000),count:String(1+rnd()%5)}))
  // Vary high bits of the deterministic generator for exponent distribution.
  const raw={baseExponent:(rnd()>>>16)%5,left:list(),right:list(),maxDegree:12}
  const r=call(raw),ref=expandedDyadic(raw,256)
  if(ref.sign===null)dispersed.referenceInconclusive++
  if(r.status==='verified'){dispersed.verified++;certificates.push(r.result.certificate);if(ref.sign!==r.result.sign)dispersed.disagreements++}
  else{assert.equal(r.status,'inconclusive');dispersed.inconclusive++}
}
assert.equal(dispersed.disagreements,0)
const t=performance.now(),checker=spawnSync('python3',[new URL('./check-symbolic-moment-certificate.py',import.meta.url).pathname],
  {input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:16*1024*1024})
const checkerMs=round(performance.now()-t)
assert.equal(checker.status,0,checker.stderr)
const verdicts=checker.stdout.trim().split('\n').map(s=>JSON.parse(s))
assert.equal(verdicts.length,certificates.length)
assert.ok(verdicts.every((v,i)=>v.valid&&v.sign===certificates[i].sign))
const example=call(finiteDifference(64,999999)).result
const report={schema:'geo-notebook-symbolic-moments-v1',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,availableParallelism:availableParallelism()},
  samples:3,groups,wideOffsets,direct,dispersed,verification:{certificates:certificates.length,accepted:verdicts.length,ms:checkerMs},
  example:{radicandDigits:1000000,order:64,requestBytes:bytes(example.certificate.args),certificateBytes:bytes(example.certificate),magnitude:example.magnitude},baseExpandedBySymbolic:false,rootsEvaluatedBySymbolic:0}
writeFileSync(new URL('../docs/pesquisa/dados/problema-33-simbolico-certificado.json',import.meta.url),JSON.stringify(example.certificate)+'\n')
writeFileSync(new URL('../docs/pesquisa/dados/problema-33-simbolico.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({groups:groups.length,finiteCases:groups.reduce((s,g)=>s+g.cases,0),wideOffsets:wideOffsets.length,direct,dispersed,verification:report.verification,example:report.example},null,2))
