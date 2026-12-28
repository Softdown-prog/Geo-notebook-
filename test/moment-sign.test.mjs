import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {compareMomentSigns} from '../src/moment-sign.mjs'
import {dyadicReference} from '../experiments/radical-separation-moment-reference.mjs'

const direct = (a,b,bits=4096) => dyadicReference(a,b,bits).result
const family = (base,a,b) => [a,b].map(list=>list.map(x=>String(base+BigInt(x))))
const sixth = [[1,1,8,8,15,15],[0,3,5,11,13,16]]
const runChecker = certificates => {
  const proc = spawnSync('python3', [fileURLToPath(new URL('../experiments/check-moment-certificate.py', import.meta.url))],
    {input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8',maxBuffer:8*1024*1024})
  assert.equal(proc.status,0,proc.stderr)
  return proc.stdout.trim().split('\n').map(line=>JSON.parse(line))
}

test('directed bounds adapt beyond the first differing moment', ()=>{
  const a=['2','4'], b=['3','3']
  assert.equal(compareMomentSigns(a,b,2).status,'inconclusive')
  const r=compareMomentSigns(a,b,3)
  assert.equal(r.result,-1)
  assert.equal(r.certificate.firstNonzeroOrder,2)
  assert.equal(r.certificate.degree,3)
  assert.equal(r.result,direct(a,b))
  assert.equal(compareMomentSigns(b,a,3).result,1)
})

test('sixth-order cancellation: 30, 60 and 120-digit bases', ()=>{
  for(const digits of [30,60,120]){
    const [a,b]=family(10n**BigInt(digits),...sixth)
    const r=compareMomentSigns(a,b)
    assert.equal(r.status,'verified')
    assert.equal(r.result,1)
    assert.equal(r.certificate.firstNonzeroOrder,6)
    assert.equal(r.certificate.degree,6)
    assert.equal(compareMomentSigns(b,a).result,-1)
    assert.equal(direct(a,b,128),null)
    assert.equal(direct(a,b),1)
    assert.equal(compareMomentSigns(a,b,5).status,'inconclusive')
  }
})

test('seventh-order signed finite difference uses the full 64-term budget', ()=>{
  const even=[],odd=[],coeff=[1,7,21,35,35,21,7,1]
  for(let j=0;j<coeff.length;j++) (j%2===0?even:odd).push(...Array(coeff[j]).fill(j))
  assert.equal(even.length,64);assert.equal(odd.length,64)
  const [a,b]=family(10n**120n,even,odd)
  const r=compareMomentSigns(a,b)
  assert.equal(r.result,-1)
  assert.equal(r.certificate.firstNonzeroOrder,7)
  assert.equal(r.certificate.degree,7)
  assert.equal(compareMomentSigns(a,b,6).status,'inconclusive')
  assert.equal(direct(a,b),-1)
  assert.equal(runChecker([r.certificate])[0].valid,true)
})

test('identical inputs, zeros, unmatched lengths, exact nontrivial equality', ()=>{
  assert.equal(compareMomentSigns(['0','2','3'],['3','2']).result,0)
  assert.equal(compareMomentSigns([],[]).result,0)
  assert.equal(compareMomentSigns(['0','3'],[]).result,1)
  assert.equal(compareMomentSigns([],['0','3']).result,-1)
  const a=['2','2'], b=['8']
  assert.equal(compareMomentSigns(a,b).status,'inconclusive')
  assert.equal(direct(a,b),null) // the reference also does not group square classes
})

test('invalid entries, invalid budgets and canonical integer strings', ()=>{
  for(const a of [null,{},'1',[1],['-1'],['1/2'],['01'],['1\n'],['1e3'],['1'.repeat(129)],
    Array(65).fill('1'),Array(1)]){
    assert.equal(compareMomentSigns(a,[]).status,'invalid')
    assert.equal(compareMomentSigns([],a).status,'invalid')
  }
  for(const degree of [-1,33,1.5,'12',null,NaN]){
    assert.equal(compareMomentSigns([],[],degree).status,'invalid')
  }
})

test('exact bounds and signs at 128 digits and maximum list length', ()=>{
  const n=10n**127n, [a,b]=family(n,...sixth)
  a.push(...Array(58).fill(String(n)))
  b.push(...Array(58).fill(String(n)))
  const r=compareMomentSigns(a,b,32)
  assert.equal(r.result,1)
  assert.equal(runChecker([r.certificate])[0].valid,true)
})

test('independent Python verifier rejects altered certificate fields', ()=>{
  const [a,b]=family(10n**60n,...sixth)
  const cert=compareMomentSigns(a,b).certificate
  const identity=compareMomentSigns(['0','2'],['2']).certificate
  const mutations=[
    c=>{c.sign=-1},c=>{c.lower='0'},c=>{c.upper='1'},c=>{c.denominator='1'},
    c=>{c.args.left[0]='1'},c=>{c.base='1'},c=>{c.degree=5},
    c=>{c.firstNonzeroOrder=5},c=>{c.firstNonzeroOrder=6.0+0.5},
    c=>{c.version=2},c=>{c.sign=true},c=>{c.extra=1},c=>{delete c.args.right},
    c=>{c.method='cancel-identical'},c=>{c.lower='01'},c=>{delete c.upper}
  ]
  const bad=mutations.map(m=>{const c=structuredClone(cert);m(c);return c})
  const badId=structuredClone(identity);badId.args.left=['3']
  const verdicts=runChecker([cert,identity,...bad,badId,null,[],{format:'bad'}])
  assert.deepEqual(verdicts.slice(0,2).map(x=>x.valid),[true,true])
  assert.ok(verdicts.slice(2).every(v=>!v.valid))
})

test('deterministic differential campaign: every issued certificate agrees with dyadic comparison and Python', ()=>{
  let rng=0x53534333
  const next=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%n}
  const certs=[]
  let unresolved=0
  for(let i=0;i<1200;i++){
    const base=BigInt(1+next(1000)), span=1+next(100)
    const a=Array.from({length:next(9)},()=>String(base+BigInt(next(span))))
    const b=Array.from({length:next(9)},()=>String(base+BigInt(next(span))))
    const r=compareMomentSigns(a,b,12)
    const ref=direct(a,b,256)
    if(r.status==='verified'){
      assert.equal(r.result,ref,JSON.stringify({a,b,r,ref}))
      certs.push(r.certificate)
    }else{
      assert.equal(r.status,'inconclusive');assert.equal(r.certificate,null);unresolved++
    }
  }
  assert.ok(certs.length>1000)
  assert.equal(certs.length+unresolved,1200)
  const verdicts=runChecker(certs)
  assert.equal(verdicts.length,certs.length)
  assert.ok(verdicts.every((v,i)=>v.valid && v.sign===certs[i].sign))
})
