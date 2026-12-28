import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
import {term,expandedMultiDyadic,previousDispersedCases,fromCommon,opposingDifferences} from '../experiments/multibase-reference.mjs'
const call=raw=>verify({version:1,op:'compareMultiBaseRadicalSums',args:[raw]})
const common=raw=>verify({version:1,op:'compareSymbolicRadicalSums',args:[raw]})
const compare=(left,right,maxDegree=16,maxBits=128)=>call({left,right,maxDegree,maxBits})
const python=certs=>{
  const p=spawnSync('python3',[new URL('../experiments/check-multibase-certificate.py',import.meta.url).pathname],
    {input:certs.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:8*1024*1024})
  assert.equal(p.status,0,p.stderr)
  return p.stdout.trim().split('\n').map(s=>JSON.parse(s))
}
test('exact identities across mantissas, exponents and scaled offsets',()=>{
  const E=999999999999
  for(const r of [
    compare([term(1,E)],[term(1,E-2,0,10)]),
    compare([term(4,E,4)],[term(1,E,1,2)]),
    compare([term(1,E,100)],[term(1,E-2,1,10)]),
    compare([term(2,0),term(8,0)],[term(2,0,0,3)]),
    compare([term(100,E-2,700)],[term(1,E,700)])
  ]){assert.equal(r.status,'verified');assert.equal(r.result.sign,0)}
})
test('strict decisions after cancellation of different gigantic leading bases',()=>{
  for(const E of [399,999999,999999999,9999999999,999999999999]){
    const a=compare([term(1,E,101)],[term(1,E-2,1,10)])
    const b=compare([term(3,E,299)],[term(3,E-2,3,10)])
    assert.equal(a.result?.sign,1);assert.equal(b.result?.sign,-1)
    assert.equal(a.result.certificate.degree,1);assert.equal(b.result.certificate.degree,1)
    assert.equal(a.steps[0].giganticBaseExpanded,false);assert.equal(a.steps[0].finiteTerms,0)
  }
})
test('dominance crosses trillion-digit exponent gaps without materializing them',()=>{
  const r=compare([term(1,1000000000000)],[term(999,0,1,9999)])
  assert.equal(r.status,'verified');assert.equal(r.result.sign,1)
  assert.ok(r.steps[0].dominanceProofs>0);assert.equal(r.steps[0].maxAlignmentShift,0)
  assert.ok(JSON.stringify(r.result.certificate).length<700)
})
test('different square classes are bounded by small radical intervals',()=>{
  const E=999999999
  const r=compare([term(2,E),term(3,E)],[term(5,E)])
  assert.equal(r.status,'verified');assert.equal(r.result.sign,1)
  assert.ok(r.steps[0].smallRootCalls>0)
  const small=compare([term(2,0)],[term(3,0)],0,1)
  assert.equal(small.status,'inconclusive');assert.equal(small.diagnostic,'multibase_root_precision_exhausted')
  assert.equal(compare([term(2,0)],[term(3,0)],0,128).result.sign,-1)
})
test('higher Taylor budget resolves overlap after degree zero',()=>{
  const left=[term(1,999999999,101)],right=[term(1,999999997,1,10)]
  const r=compare(left,right,0)
  assert.equal(r.status,'inconclusive');assert.equal(r.diagnostic,'multibase_bounds_overlap')
  assert.equal(compare(left,right,1).result.sign,1)
})
test('opposing high-order differences at truly distinct bases are certified up to order 64',()=>{
  const certs=[]
  for(const E of [399,999999999,999999999999])for(const k of [6,16,32,64]){
    const raw=opposingDifferences(k,E,{reverse:k===32})
    const r=call(raw)
    assert.equal(r.status,'verified',r.diagnostic);assert.equal(r.result.sign,k===32?-1:1)
    assert.equal(r.result.certificate.degree,k)
    assert.equal(r.steps[0].giganticBaseExpanded,false)
    certs.push(r.result.certificate)
  }
  assert.ok(python(certs).every(v=>v.valid))
})
test('400 and 1000 digit multibase comparisons agree with direct scaled roots',()=>{
  for(const E of [399,999])for(const k of [6,7,16]){
    const raw=opposingDifferences(k,E,{offset:2n,step:3n})
    const r=call(raw),ref=expandedMultiDyadic(raw,65536)
    assert.equal(r.status,'verified');assert.equal(r.result.sign,ref.sign)
    assert.ok(ref.bits>128)
  }
})
test('replay recovers prior inconclusive dispersed cases and checks them against independent roots',()=>{
  let before=0,after=0,recovered=0
  for(const raw of previousDispersedCases()){
    const old=common(raw),nextRaw=fromCommon(raw),r=call(nextRaw),ref=expandedMultiDyadic(nextRaw,256)
    if(old.status==='verified')before++
    if(r.status==='verified'){after++;if(old.status==='inconclusive')recovered++;assert.equal(r.result.sign,ref.sign)}
  }
  assert.equal(before,85);assert.equal(after,300);assert.equal(recovered,215)
})
test('independent verifier rejects altered sign, interval witness, method and inputs',()=>{
  const cert=compare([term(1,999999999,101)],[term(1,999999997,1,10)]).result.certificate
  assert.equal(python([cert])[0].valid,true)
  const bad=[{...cert,sign:-cert.sign},{...cert,lowerBoundSign:0},{...cert,upperBoundSign:-1},{...cert,degree:0},
    {...cert,method:'invented'},{...cert,args:{...cert.args,left:[term(1,999999999,99)]}},{...cert,version:2}]
  assert.ok(python(bad).every(v=>!v.valid))
})
test('invalid input limits and malformed sparse arrays are rejected',()=>{
  const base={left:[term(1,399)],right:[term(1,398)],maxDegree:8,maxBits:128}
  for(const raw of [
    {...base,left:[term(0,1)]},{...base,left:[term(1,-1)]},{...base,left:[term(1,1000000000001)]},
    {...base,left:[term(1,3,-2)]},{...base,left:[term(1,3,0,0)]},{...base,left:[term('0'+'1',1)]},
    {...base,left:[term('1'.repeat(129),1)]},{...base,left:Array(1)},
    {...base,maxDegree:65},{...base,maxBits:0},{...base,maxBits:4097},{...base,extra:true}
  ])assert.equal(call(raw).status,'invalid')
})
test('seeded mixed small bases agree with direct roots whenever certified',()=>{
  let seed=20261228,verified=0
  const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  for(let i=0;i<200;i++){
    const list=()=>Array.from({length:4},()=>term(1+rnd()%13,(rnd()>>>16)%5,rnd()%40,1+rnd()%4))
    const raw={left:list(),right:list(),maxDegree:12,maxBits:256},ref=expandedMultiDyadic(raw,256),r=call(raw)
    if(r.status==='verified'){verified++;assert.equal(r.result.sign,ref.sign)}
    else assert.equal(r.status,'inconclusive')
  }
  assert.ok(verified>=195)
})
