import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {integerRoot} from '../src/roots.mjs'
import * as q from '../src/rational.mjs'
import {minimumSeparation} from '../experiments/radical-separation.mjs'

const call = (left,right,bits=128) => verify({
  version:1, op:'compareRadicalSums',args:[left,right,bits]
})

// Certificate fields may exceed the public input length limit.
function readCertificateRational(raw) {
  assert.match(raw,/^-?[0-9]+(?:\/[0-9]+)?$/)
  const [n,d='1'] = raw.split('/')
  assert.ok(BigInt(d)>0n)
  return {n:BigInt(n),d:BigInt(d)}
}

// Check the certificate using only rational arithmetic and integer
// inequalities. No use of the comparator or integer-root algorithm.
function replay(response) {
  const [left,right] = response.request.args
  const expected = new Map(), groups = new Map()
  const zero = q.parse('0')
  for (const [list,sign] of [[left,1n],[right,-1n]]) {
    for (const raw of list) {
      const x = q.parse(raw)
      if (!x.n) continue
      const key = q.format(x)
      expected.set(key,(expected.get(key) ?? 0n)+sign)
    }
  }
  for (const [key,count] of expected) if (!count) expected.delete(key)
  const {assignments,normalForm} = response.steps[0]
  for (const {radicand,count,base,factor} of assignments) {
    const c = BigInt(count), f = readCertificateRational(factor), b = readCertificateRational(base)
    assert.equal(expected.get(radicand),c)
    expected.delete(radicand)
    assert.ok(f.n > 0n && b.n > 0n)
    assert.equal(q.compare(q.mul(b,q.mul(f,f)),q.parse(radicand)),0)
    groups.set(base,q.add(groups.get(base) ?? zero,q.mul({n:c,d:1n},f)))
  }
  assert.equal(expected.size,0)
  const expectedGroups = [...groups.entries()].filter(([,v])=>v.n)
    .map(([base,coefficient])=>({base,coefficient:q.format(coefficient)}))
  assert.deepEqual(normalForm,expectedGroups)
  if (!normalForm.length) {
    assert.equal(response.result,0)
    return
  }
  for (const {bits,lower,upper,bounds} of response.steps.slice(1)) {
    assert.equal(bounds.length,normalForm.length)
    let sumLower = 0n, sumUpper = 0n
    bounds.forEach(({sign,squared,floor,ceiling},i)=>{
      const coeff = readCertificateRational(normalForm[i].coefficient)
      const radicand = readCertificateRational(normalForm[i].base)
      assert.equal(sign,coeff.n < 0n ? -1 : 1)
      const value = readCertificateRational(squared)
      assert.equal(q.compare(value,q.mul(radicand,q.mul(coeff,coeff))),0)
      const low = BigInt(floor), high = BigInt(ceiling)
      const scaled = value.n << BigInt(2*bits)
      assert.ok(low >= 0n && low <= high && high-low <= 1n)
      assert.ok(low*low*value.d <= scaled && high*high*value.d >= scaled)
      if (sign > 0) { sumLower += low; sumUpper += high }
      else { sumLower -= high; sumUpper -= low }
    })
    assert.equal(sumLower,BigInt(lower))
    assert.equal(sumUpper,BigInt(upper))
  }
  const {lower,upper} = response.steps.at(-1)
  if (response.status === 'inconclusive') {
    assert.ok(BigInt(lower) <= 0n && BigInt(upper) >= 0n)
    assert.equal(response.result,null)
  } else {
    assert.equal(response.result,BigInt(lower)>0n ? 1 : BigInt(upper)<0n ? -1 : 0)
    if (response.result === 0) assert.equal(lower+','+upper,'0,0')
  }
}

test('integer root brackets every small integer and enormous perfect squares',()=>{
  for (let n=0n;n<1000n;n++) {
    const r=integerRoot(n)
    assert.ok(r*r<=n && (r+1n)**2n>n)
  }
  const x=10n**127n+123456n
  assert.equal(integerRoot(x*x),x)
  assert.equal(integerRoot(x*x-1n),x-1n)
  assert.throws(()=>integerRoot(-1n),/negative_radicand/)
})

for (const [left,right,order] of [
  [['2','8'],['18'],0],
  [['1/2','1/2'],['2'],0],
  [['12','75','2'],['147','2'],0],
  [['4','9'],['25'],0],
  [['0','0'],[],0],
  [[],['1/100'], -1],
  [['3'],['2'],1],
  [['2'],['3'],-1],
  [['10','11'],['5','18'],1],
  [['5','18'],['10','11'],-1],
  [['5','6','18'],['4','12','12'],-1]
]) {
  test(JSON.stringify([left,right])+' → '+order,()=>{
    const r=call(left,right)
    assert.equal(r.status,'verified')
    assert.equal(r.result,order)
    assert.deepEqual(JSON.parse(JSON.stringify(r)),r)
    replay(r)
    const rev=call([...right].reverse(),[...left].reverse())
    assert.equal(rev.result,order === 0 ? 0 : -order)
    replay(rev)
  })
}

test('precision exhaustion never reports equality; near cancellation beyond binary64',()=>{
  const n=10n**60n
  const left=[String(n*n+1n)],right=[String(n*n)]
  const low=call(left,right,64)
  assert.equal(low.status,'inconclusive')
  assert.equal(low.diagnostic,'precision_budget_exhausted')
  replay(low)
  const high=call(left,right,512)
  assert.equal(high.status,'verified')
  assert.equal(high.result,1)
  assert.ok(high.steps.at(-1).bits>64)
  replay(high)
})

test('known rational squares across many exact integer sums',()=>{
  let seed=123456789
  const next=()=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return BigInt(seed%999+1) }
  for(let i=0;i<100;i++){
    const a=next(),b=next(),c=next(),d=next()
    const r=call([String(a*a),String(b*b)],[String(c*c),String(d*d)])
    assert.equal(r.result,a+b>c+d?1:a+b<c+d?-1:0)
    replay(r)
  }
})

test('invalid radicands, domain, arity and precision',()=>{
  for(const [a,b,bits] of [[['-1'],[],8],[['1/0'],[],8],[[1],[],8],
    ['2',[],8],[Array(65).fill('1'),[],8],[[],[],0],[[],[],4097],
    [[],[],'8'],[[],[],1.5]]){
    assert.equal(call(a,b,bits).status,'invalid')
  }
  assert.equal(verify({version:1,op:'compareRadicalSums',args:[[],[]]}).diagnostic,'wrong_arity')
})

test('finite minimum: n=2, k=2, three distinct sums',()=>{
  const r=minimumSeparation(2,2)
  assert.equal(r.combinations,3)
  assert.equal(r.distinct,3)
  assert.deepEqual(r.minimum.lower,['1','1'])
  assert.deepEqual(r.minimum.upper,['1','2'])
  replay(r.witness)
})

test('finite search refuses inconclusive ordering and oversized instances',()=>{
  assert.throws(()=>minimumSeparation(20,2,1),/experiment_unresolved_comparison/)
  assert.throws(()=>minimumSeparation(100,4),/experiment_domain/)
})

test('certificate with internal rational larger than the input digit limit',()=>{
  const a=10n**60n+1n,b=10n**60n+3n
  const result=call(['1/'+String(a*a),'1/'+String(b*b)],[],512)
  assert.equal(result.result,1)
  assert.ok(result.steps.at(-1).bounds[0].squared.length>128)
  replay(result)
})

test('finite benchmark: n=20, k=3 matches the documented witness',()=>{
  const r=minimumSeparation(20,3,128)
  assert.equal(r.combinations,1540)
  assert.equal(r.distinct,1445)
  assert.deepEqual(r.minimum.upper,['4','12','12'])
  assert.deepEqual(r.minimum.lower,['5','6','18'])
  replay(r.witness)
})

test('finite extension: n=21, k=3 separates a closer pair',()=>{
  const r=minimumSeparation(21,3,128)
  assert.equal(r.combinations,1771)
  assert.equal(r.distinct,1672)
  assert.deepEqual(r.minimum.upper,['6','21','21'])
  assert.deepEqual(r.minimum.lower,['14','15','16'])
  assert.ok(BigInt(r.minimum.interval.upper)*12n<20713n)
  assert.equal(r.minimum.interval.bits,32)
  replay(r.witness)
})
