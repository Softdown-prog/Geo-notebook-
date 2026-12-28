import test from 'node:test'
import assert from 'node:assert/strict'
import {minimumSeparation} from '../experiments/radical-separation.mjs'
import {minimumSeparationBatch,squareClass} from '../experiments/radical-separation-batch.mjs'
import {findMomentPair,momentFamily} from '../experiments/radical-separation-moments.mjs'
import {separationBound} from '../experiments/radical-separation-rank.mjs'
import {verify} from '../src/verify.mjs'

const compare=(left,right,bits=128)=>verify({version:1,op:'compareRadicalSums',args:[left,right,bits]})

test('square classes reconstruct all inputs and leave square-free bases',()=>{
  for(let n=1;n<=512;n++){
    const {base,factor}=squareClass(n)
    assert.equal(factor*factor*base,n)
    for(let d=2;d*d<=base;d++) assert.notEqual(base%(d*d),0)
  }
  assert.throws(()=>squareClass(513),/square_class_domain/)
})

test('batch minimum equals the previous exhaustive reference on varied small instances',()=>{
  for(const [n,k] of [[2,1],[2,2],[5,3],[10,2],[12,3],[13,4],[20,3],[21,3]]){
    const old=minimumSeparation(n,k), batch=minimumSeparationBatch(n,k)
    assert.equal(batch.combinations,old.combinations)
    assert.equal(batch.distinct,old.distinct)
    const r=compare([...batch.minimum.upper,...old.minimum.lower],[...old.minimum.upper,...batch.minimum.lower])
    assert.equal(r.status,'verified')
    assert.equal(r.result,0)
    assert.equal(batch.rounds.at(-1).overlaps,0)
    assert.ok(batch.witness.result>0)
  }
})

test('batch fails closed on overlaps and oversized searches',()=>{
  assert.throws(()=>minimumSeparationBatch(20,3,1),/batch_unresolved_order/)
  assert.throws(()=>minimumSeparationBatch(512,8),/batch_domain/)
  assert.throws(()=>minimumSeparationBatch(5,2,0),/invalid_precision_budget/)
})

test('batch with 292825 combinations and two global precision rounds',()=>{
  const result=minimumSeparationBatch(50,4)
  assert.equal(result.combinations,292825)
  assert.equal(result.distinct,257573)
  assert.ok(result.rounds[0].overlaps>0)
  assert.equal(result.rounds[1].overlaps,0)
  assert.deepEqual(result.minimum.upper,['16','34','41','46'])
  assert.deepEqual(result.minimum.lower,['24','30','37','43'])
  assert.equal(result.candidates,1)
  assert.equal(result.fallbackComparisons,0)
  const {bits,lower,upper,terms}=result.refinement
  let L=0n,U=0n
  for(const {radicand,sign,floor,ceiling} of terms){
    const a=BigInt(floor),b=BigInt(ceiling),x=BigInt(radicand)<<BigInt(2*bits)
    assert.ok(a*a<=x && b*b>=x && b-a<=1n)
    if(sign>0){L+=a;U+=b}else{L-=b;U-=a}
  }
  assert.equal(String(L),lower)
  assert.equal(String(U),upper)
  assert.ok(L>0n)

})

test('batch resolves competing gap candidates using the exact comparator',()=>{
  const r=minimumSeparationBatch(100,3)
  assert.equal(r.combinations,171700)
  assert.equal(r.distinct,164645)
  assert.ok(r.fallbackComparisons>=1)
  assert.deepEqual(r.minimum.upper,['31','48','98'])
  assert.deepEqual(r.minimum.lower,['42','42','89'])
})

test('moment construction finds equal first k-1 power sums through k=6',()=>{
  for(const [k,limit] of [[2,6],[3,10],[4,16],[5,25],[6,18]]){
    const pair=findMomentPair(k,limit)
    assert.ok(pair.left)
    for(let p=1;p<k;p++){
      const sum=a=>a.reduce((s,x)=>s+BigInt(x)**BigInt(p),0n)
      assert.equal(sum(pair.left),sum(pair.right))
    }
    const r=momentFamily(pair.left,pair.right,'1000000',256)
    assert.equal(r.order,k)
    assert.notEqual(r.momentDifferences.at(-1),'0')
    assert.equal(r.status,'verified')
    assert.equal(r.direct.status,'verified')
    assert.equal(r.sign,r.direct.result)
  }
})

test('sixth-order Taylor bound resolves an instance beyond 128 dyadic bits',()=>{
  const {left,right}=findMomentPair(6,18)
  const base='1'+'0'.repeat(60)
  const low=momentFamily(left,right,base,128)
  assert.equal(low.order,6)
  assert.equal(low.leadingCoefficient,'14175/8')
  assert.equal(low.sign,1)
  assert.equal(low.direct.status,'inconclusive')
  const high=momentFamily(left,right,base,2048)
  assert.equal(high.direct.result,1)
  assert.equal(high.direct.status,'verified')
  assert.equal(momentFamily(right,left,base,128).sign,-1)
})

test('moment experiment validates inputs and distinguishes unproved sign and equality',()=>{
  assert.equal(momentFamily([0,2],[1,1],'1',1).status,'inconclusive')
  assert.equal(momentFamily([2,1],[1,2],'1').status,'identical')
  assert.equal(findMomentPair(2,1,2).left,null)
  assert.throws(()=>findMomentPair(3,5,4),/moment_search_domain/)
  assert.throws(()=>momentFamily([0],[1],'0'),/moment_base_domain/)
  assert.throws(()=>momentFamily([0,1],[2],'10'),/moment_family_domain/)
})

// Independent enumeration of prime-sign assignments for small examples.
function signsOf(bound) {
  const bits=bound.primes.length
  const patterns=new Set()
  for(let assignment=0;assignment<2**bits;assignment++){
    let pattern=''
    for(const term of bound.terms) {
      let x=BigInt(assignment)&BigInt(term.mask),parity=0
      while(x){parity^=1;x&=x-1n}
      pattern+=parity?'1':'0'
    }
    patterns.add(pattern)
  }
  return patterns
}

test('square-class rank and simultaneous sign flip match explicit sign assignments',()=>{
  for(const [a,b] of [[[2,3],[6]],[[2,3],[5,30]],[[6,21,21],[14,15,16]],[[4],[9]],[[2],[8]]]){
    const r=separationBound(a,b)
    const patterns=signsOf(r)
    assert.equal(BigInt(patterns.size),BigInt(r.degree))
    assert.equal(patterns.has('1'.repeat(r.terms.length)),r.signSymmetry)
    const bits=Number(r.sufficientBits)
    const checked=compare(a.map(String),b.map(String),bits)
    assert.equal(checked.status,'verified')
    assert.notEqual(checked.result,0)
  }
  assert.equal(separationBound([2,8],[18]).status,'identical')
  assert.equal(separationBound([6,21,21],[14,15,16]).rank,3)
  assert.equal(separationBound([6,21,21],[14,15,16]).sufficientBits,'32')
  assert.equal(separationBound([2,3],[5,30]).normFactors,'4')
  assert.throws(()=>separationBound([513],[]),/rank_bound_domain/)
})
