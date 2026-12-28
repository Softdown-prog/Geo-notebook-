// Geo Notebook — reproducible multibase campaign; no external assets/deps.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {performance} from 'node:perf_hooks'
import {availableParallelism,cpus} from 'node:os'
import {writeFileSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import {term,expandedMultiDyadic,previousDispersedCases,fromCommon,opposingDifferences} from './multibase-reference.mjs'
const call=raw=>verify({version:1,op:'compareMultiBaseRadicalSums',args:[raw]})
const common=raw=>verify({version:1,op:'compareSymbolicRadicalSums',args:[raw]})
const bytes=v=>Buffer.byteLength(JSON.stringify(v))
const round=n=>Number(n.toFixed(3))
const median=x=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]
const certificates=[]
const replay={cases:300,previousVerified:0,previousInconclusive:0,newVerified:0,newInconclusive:0,recovered:0,disagreements:0,finiteFallbackCases:0}
for(const raw of previousDispersedCases()){
  const old=common(raw),next=fromCommon(raw),r=call(next),ref=expandedMultiDyadic(next,256)
  if(old.status==='verified')replay.previousVerified++;else replay.previousInconclusive++
  if(r.status==='verified'){
    replay.newVerified++;if(old.status==='inconclusive')replay.recovered++
    if(r.result.sign!==ref.sign)replay.disagreements++
    if(r.steps[0].symbolicTerms===0)replay.finiteFallbackCases++
    certificates.push(r.result.certificate)
  }else replay.newInconclusive++
}
assert.equal(replay.previousInconclusive,215);assert.equal(replay.recovered,215);assert.equal(replay.disagreements,0)
const scales=[399,999,999999,999999999,9999999999,999999999999],groups=[]
const cases=(k,E)=>[
  opposingDifferences(k,E,{mantissaA:1,mantissaB:1}),
  opposingDifferences(k,E,{mantissaA:2,mantissaB:3,offset:1n,step:2n,reverse:true})
]
for(const E of scales)for(const k of [6,16,32,64]){
  const input=cases(k,E),times=[];let first
  for(let i=0;i<3;i++){
    const t=performance.now(),r=input.map(call);times.push(round(performance.now()-t))
    assert.ok(r.every((v,j)=>v.status==='verified'&&v.result.sign===(j? -1:1)&&v.result.certificate.degree===k))
    assert.ok(r.every(v=>v.steps[0].giganticBaseExpanded===false&&v.steps[0].finiteTerms===0))
    if(!first)first=r;else assert.deepEqual(r,first)
  }
  certificates.push(...first.map(r=>r.result.certificate))
  groups.push({baseExponent:E,largestRadicandDigits:E+1,order:k,cases:input.length,verified:input.length,medianMs:median(times),samplesMs:times,
    maxCertificateBytes:Math.max(...first.map(r=>bytes(r.result.certificate))),
    maxAlignmentShift:Math.max(...first.map(r=>r.steps[0].maxAlignmentShift)),smallRootCalls:first.map(r=>r.steps[0].smallRootCalls)})
}
const identities=[]
for(const E of scales){
  const fixtures=[
    {name:'cross_exponent_exact',left:[term(1,E)],right:[term(1,E-2,0,10)],sign:0},
    {name:'scaled_offset_exact',left:[term(4,E,4)],right:[term(1,E,1,2)],sign:0},
    {name:'cross_exponent_scaled_offset_exact',left:[term(1,E,100)],right:[term(1,E-2,1,10)],sign:0},
    {name:'perturbed_scaled_offset',left:[term(1,E,101)],right:[term(1,E-2,1,10)],sign:1},
    {name:'different_classes',left:[term(2,E),term(3,E)],right:[term(5,E)],sign:1},
    {name:'far_scale',left:[term(1,E)],right:[term(999,0,1,9999)],sign:1}
  ]
  for(const f of fixtures){
    const r=call({left:f.left,right:f.right,maxDegree:16,maxBits:128})
    assert.equal(r.status,'verified');assert.equal(r.result.sign,f.sign)
    certificates.push(r.result.certificate)
    identities.push({E,case:f.name,sign:r.result.sign,degree:r.result.certificate.degree,bytes:bytes(r.result.certificate),
      maxAlignmentShift:r.steps[0].maxAlignmentShift,dominanceProofs:r.steps[0].dominanceProofs})
  }
}
const wideOffsets=[]
for(const E of [999999999,999999999999])for(const k of [6,16]){
  const raw=opposingDifferences(k,E,{offset:7n,step:10n**120n})
  const start=performance.now(),r=call(raw),ms=round(performance.now()-start)
  assert.equal(r.status,'verified',r.diagnostic);assert.equal(r.result.sign,1)
  certificates.push(r.result.certificate)
  wideOffsets.push({baseExponent:E,maxOffsetDigits:Math.max(...[...raw.left,...raw.right].map(t=>t.offset.length)),order:k,ms,certificateBytes:bytes(r.result.certificate),maxAlignmentShift:r.steps[0].maxAlignmentShift})
}
const direct=[]
for(const E of [399,999])for(const k of [6,7,16]){
  const input=cases(k,E),timesS=[],timesD=[]
  let maxBits=0,roots=0
  for(let run=0;run<3;run++){
    let t=performance.now(),S=input.map(call);timesS.push(round(performance.now()-t))
    t=performance.now();const D=input.map(r=>expandedMultiDyadic(r,65536));timesD.push(round(performance.now()-t))
    assert.ok(S.every((r,i)=>r.result.sign===D[i].sign))
    roots=D.reduce((s,r)=>s+r.roots,0);maxBits=Math.max(...D.map(r=>r.bits))
  }
  direct.push({radicandDigits:E+1,order:k,cases:input.length,verified:input.length,
    symbolicMedianMs:median(timesS),symbolicSamplesMs:timesS,dyadicMedianMs:median(timesD),dyadicSamplesMs:timesD,
    dyadicMaxBits:maxBits,dyadicRootEvaluations:roots})
}
const unresolved=[]
for(const [name,raw,improved] of [
  ['insufficient_degree',{left:[term(1,999999999,101)],right:[term(1,999999997,1,10)],maxDegree:0,maxBits:128},{maxDegree:1}],
  ['insufficient_root_precision',{left:[term(2,0)],right:[term(3,0)],maxDegree:0,maxBits:1},{maxBits:128}],
  ['order_64_at_degree_32',{...opposingDifferences(64,999999999),maxDegree:32},{maxDegree:64}]
]){
  const r=call(raw),next=call({...raw,...improved})
  assert.equal(r.status,'inconclusive');assert.equal(next.status,'verified')
  certificates.push(next.result.certificate)
  unresolved.push({name,initialDiagnostic:r.diagnostic,initialBudget:{maxDegree:raw.maxDegree,maxBits:raw.maxBits},improvedBudget:improved,verifiedSign:next.result.sign})
}
const start=performance.now(),p=spawnSync('python3',[new URL('./check-multibase-certificate.py',import.meta.url).pathname],{
  input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:8*1024*1024})
const verificationMs=round(performance.now()-start)
assert.equal(p.status,0,p.stderr)
const verdicts=p.stdout.trim().split('\n').map(x=>JSON.parse(x))
assert.equal(verdicts.length,certificates.length)
assert.ok(verdicts.every((v,i)=>v.valid&&v.sign===certificates[i].sign))
const example=call(opposingDifferences(64,999999999999,{mantissaA:2,mantissaB:3})).result.certificate
const report={schema:'geo-notebook-multibase-v1',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,availableParallelism:availableParallelism()},samples:3,
  replay,groups,identities,wideOffsets,direct,unresolved,verification:{certificates:certificates.length,accepted:verdicts.length,ms:verificationMs},
  example:{largestRadicandDigits:1000000000000,order:64,certificateBytes:bytes(example),sign:example.sign},giganticBaseExpanded:false}
writeFileSync(new URL('../docs/pesquisa/dados/problema-33-multibase.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
writeFileSync(new URL('../docs/pesquisa/dados/problema-33-multibase-certificado.json',import.meta.url),JSON.stringify(example)+'\n')
console.log(JSON.stringify({replay,groupCount:groups.length,groupCases:groups.reduce((s,g)=>s+g.cases,0),direct,unresolved,verification:report.verification,example:report.example},null,2))
