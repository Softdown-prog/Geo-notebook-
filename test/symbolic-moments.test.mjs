import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
import {finiteDifference,expandedDyadic} from '../experiments/symbolic-moment-reference.mjs'
const call=raw=>verify({version:1,op:'compareSymbolicRadicalSums',args:[raw]})
const root=(offset,count='1')=>({offset:String(offset),count:String(count)})
const verifyPython=certificates=>{
  const p=spawnSync('python3',[new URL('../experiments/check-symbolic-moment-certificate.py',import.meta.url).pathname],
    {input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:8*1024*1024})
  assert.equal(p.status,0,p.stderr)
  return p.stdout.trim().split('\n').map(s=>JSON.parse(s))
}
test('weighted identical cancellation does not expand a million-digit base',()=>{
  const raw={baseExponent:999999,left:[root(0,2),root(17,5),root(0,3)],right:[root(17,5),root(0,5)],maxDegree:0}
  const r=call(raw)
  assert.equal(r.status,'verified');assert.equal(r.result.sign,0)
  assert.equal(r.result.magnitude,null);assert.equal(r.result.certificate.method,'cancel-identical')
  assert.equal(verifyPython([r.result.certificate])[0].valid,true)
})
test('first nonzero moment determines finite-difference signs and magnitude at 400 to 1000000 digits',()=>{
  for(const E of [399,999,9999,999999])for(const k of [0,1,2,6,7,16,32,64]){
    for(const reverse of [false,true]){
      const r=call(finiteDifference(k,E,{reverse}))
      assert.equal(r.status,'verified',r.diagnostic)
      assert.equal(r.result.sign,(k===0?1:-1)*(reverse?-1:1))
      assert.equal(r.result.certificate.firstNonzeroOrder,k)
      assert.equal(r.steps[0].baseExpanded,false);assert.equal(r.steps[0].rootsEvaluated,0)
      assert.ok(r.result.magnitude.lowerPower10<r.result.magnitude.upperPower10Exclusive)
    }
  }
})
test('strict threshold rejects equality, and inconclusive is not an equal-sign result',()=>{
  const raw={baseExponent:1,left:[root(0)],right:[root(40)],maxDegree:1}
  const r=call(raw)
  assert.equal(r.status,'inconclusive');assert.equal(r.result,null);assert.equal(r.diagnostic,'symbolic_base_too_small')
  assert.equal(r.steps[0].minimumExponent,2)
  assert.equal(call({...raw,baseExponent:2}).result.sign,-1)
  const near=call({...raw,right:[root(30)]})
  assert.equal(near.status,'verified');assert.equal(near.result.magnitude,null)
  const short=call({...finiteDifference(7,399),maxDegree:6})
  assert.equal(short.status,'inconclusive');assert.equal(short.diagnostic,'symbolic_moment_budget_exhausted')
  const order65=call({...finiteDifference(65,999999),maxDegree:64})
  assert.equal(order65.status,'inconclusive')
})
test('independent Python validates varied signs, magnitudes, thresholds and refuses altered certificates',()=>{
  const certs=[]
  for(const E of [399,999,999999])for(const k of [1,2,6,7,32,64])
    certs.push(call(finiteDifference(k,E,{offset:13n,step:7n,reverse:k%2===0})).result.certificate)
  const verdicts=verifyPython(certs)
  assert.ok(verdicts.every((v,i)=>v.valid&&v.sign===certs[i].sign))
  const cert=certs[4],bad=[
    {...cert,sign:-cert.sign},{...cert,minimumExponent:cert.minimumExponent+1},{...cert,firstNonzeroMoment:'1'},
    {...cert,centerCoefficient:'0'},{...cert,upperCorrection:'-1'},{...cert,lowerCorrection:'0'},
    {...cert,magnitude:{...cert.magnitude,lowerPower10:cert.magnitude.lowerPower10+1}},
    {...cert,args:{...cert.args,baseExponent:0}},
    {...cert,firstNonzeroOrder:cert.firstNonzeroOrder-1},
    {...cert,coefficientNumerator:'999'},{...cert,version:2}
  ]
  assert.ok(verifyPython(bad).every(v=>!v.valid))
})
test('direct expanded integer-root intervals agree on 400 and 1000 digit bases',()=>{
  for(const E of [399,999])for(const k of [2,6,7,16]){
    const raw=finiteDifference(k,E,{offset:11n,step:3n,reverse:k%2===0}),r=call(raw)
    const d=expandedDyadic(raw,65536)
    assert.equal(r.status,'verified');assert.equal(d.sign,r.result.sign)
    assert.ok(d.bits>128)
    // Verify the certified absolute decade bracket against the independent
    // dyadic bracket (these test cases have ample bits after refinement).
    const den=1n<<BigInt(d.bits),lo=d.sign>0?BigInt(d.lower):-BigInt(d.upper),hi=d.sign>0?BigInt(d.upper):-BigInt(d.lower)
    const {lowerPower10:L,upperPower10Exclusive:U}=r.result.magnitude
    assert.ok(L<0&&U<0)
    assert.ok(lo*10n**BigInt(-L)>=den)
    assert.ok(hi*10n**BigInt(-U)<den)
  }
})
test('seeded dispersed cases resolve only when strict symbolic proof succeeds',()=>{
  let seed=1,verified=0,inconclusive=0
  const certs=[]
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  for(let i=0;i<300;i++){
    const raw={baseExponent:random()%5,left:Array.from({length:3},()=>root(random()%30,1+random()%3)),
      right:Array.from({length:3},()=>root(random()%30,1+random()%3)),maxDegree:8}
    const r=call(raw),ref=expandedDyadic(raw,256)
    if(r.status==='verified'){verified++;certs.push(r.result.certificate);assert.equal(r.result.sign,ref.sign)}
    else{inconclusive++;assert.equal(r.status,'inconclusive');assert.equal(r.result,null)}
  }
  assert.ok(verified>0&&inconclusive>0)
  assert.ok(verifyPython(certs).every(v=>v.valid))
})
test('offset and multiplicity bounds, sparse inputs and unknown fields rejected',()=>{
  const base=finiteDifference(2,399)
  const bad=[
    {...base,baseExponent:-1},{...base,baseExponent:1000001},{...base,maxDegree:65},
    {...base,left:[root('-1')]},{...base,left:[root('00')]},{...base,left:[root('1','0')]},
    {...base,left:[root('1','-1')]},{...base,left:[root('1','1'+'0'.repeat(32))]},
    {...base,left:[root('1'+'0'.repeat(128))]},{...base,right:Array(1)},{...base,unexpected:true},
    {...base,right:Array.from({length:129},()=>root(1))}
  ]
  for(const raw of bad)assert.equal(call(raw).status,'invalid',JSON.stringify(raw).slice(0,100))
})
test('symbolic width scales with offset/moment, not decimal exponent',()=>{
  const small=call(finiteDifference(64,399)).result.certificate,large=call(finiteDifference(64,999999)).result.certificate
  assert.equal(small.centerCoefficient,large.centerCoefficient)
  assert.equal(small.upperCorrection,large.upperCorrection)
  assert.equal(small.lowerCorrection,large.lowerCorrection)
  assert.ok(JSON.stringify(large).length-JSON.stringify(small).length<20)
  assert.ok(JSON.stringify(large).length<10000)
})
