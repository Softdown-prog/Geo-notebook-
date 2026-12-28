import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {selectRadicalComparison} from '../src/radical-selector.mjs'
import {compareRadicalSums,readRadicands} from '../src/radicals.mjs'
import {compareCosts} from '../src/cost-comparison.mjs'
import {previousCosts} from '../experiments/npc-selector-reference.mjs'
import * as q from '../src/rational.mjs'
const select=(a,b,bits=128)=>selectRadicalComparison(readRadicands(a),readRadicands(b),bits)
const sixth=[[1,1,8,8,15,15],[0,3,5,11,13,16]]
const family=(base,a,b)=>[a,b].map(x=>x.map(v=>({n:base+BigInt(v),d:1n})))
const cost=radicals=>({radicals,penalty:q.parse('0')})
const checkPython=certificates=>{
  const p=spawnSync('python3',[fileURLToPath(new URL('../experiments/check-moment-certificate.py',import.meta.url))],
    {input:certificates.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8'})
  assert.equal(p.status,0,p.stderr)
  const results=p.stdout.trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(results.length,certificates.length)
  assert.ok(results.every((r,i)=>r.valid&&r.sign===certificates[i].sign))
}

test('exact residual cancellation, one-sided sums and weighted squared comparisons',()=>{
  for(const [a,b,result,kind] of [
    [['0','1/2','2'],['2','1/2'],0,'identical'],
    [['0','2','2'],['2'],1,'one_side'],
    [[],['1/7','5'],-1,'one_side'],
    [['2','2'],['8'],0,'squared_single_components'],
    [['100000000000000000000000000001/3'],['100000000000000000000000000000/3'],1,'squared_single_components']
  ]){
    const r=select(a,b,1)
    assert.equal(r.result,result);assert.equal(r.strategy,'radical_exact')
    assert.equal(r.proof[0].kind,kind)
    assert.deepEqual(r.selection.attempts,['exact_residual'])
  }
})

test('wide-window quick dyadic filter has replayable signed integer inequalities',()=>{
  const r=select(['2/3','10000','2/3'],['5/7','20000'])
  assert.equal(r.strategy,'radical_interval')
  assert.deepEqual(r.selection.attempts,['exact_residual','quick_dyadic'])
  const {bits,bounds,lower,upper}=r.proof[0]
  let lo=0n,hi=0n
  for(const row of bounds){
    const {n,d}=q.parse(row.radicand),c=BigInt(row.count)
    const a=BigInt(row.floor),b=BigInt(row.ceiling),scaled=n<<BigInt(2*bits)
    assert.ok(a>=0n&&a*a*d<=scaled&&b*b*d>=scaled&&b-a<=1n)
    lo+=c*(c>0n?a:b);hi+=c*(c>0n?b:a)
  }
  assert.equal(String(lo),lower);assert.equal(String(hi),upper);assert.ok(hi<0n)
})

test('sixth and seventh cancellation order: directed certificates and residual binding',()=>{
  const seventh=[[],[]]
  for(const [j,c] of [1,7,21,35,35,21,7,1].entries())seventh[j%2].push(...Array(c).fill(j))
  const certs=[]
  for(const [p,pair] of [[6,sixth],[7,seventh]]){
    const [a,b]=family(10n**120n,...pair)
    // A common noninteger term cancels even though the moment verifier
    // accepts only integer radicands in the residual.
    a.push(q.parse('1/3'));b.push(q.parse('1/3'))
    const r=selectRadicalComparison(a,b,16)
    assert.equal(r.strategy,'radical_moments')
    assert.equal(r.moment.method,'directed-taylor')
    assert.equal(r.moment.order,p)
    assert.deepEqual(r.selection.attempts,['exact_residual','directed_moments'])
    const certificate=r.moment.certificate
    assert.equal(r.result,compareRadicalSums(a,b,4096))
    const counts=new Map()
    for(const [list,sign] of [[r.args[0],1],[r.args[1],-1],[certificate.args.left,-1],[certificate.args.right,1]])
      for(const n of list)counts.set(n,(counts.get(n)??0)+sign)
    assert.ok([...counts.values()].every(n=>n===0))
    certs.push(certificate)
  }
  checkPython(certs)
})

test('legacy moment domain beyond 128 digits remains accessible',()=>{
  const [a,b]=family(10n**180n,...sixth)
  const r=selectRadicalComparison(a,b,16)
  assert.equal(r.result,1)
  assert.equal(r.moment.method,'legacy-taylor')
  assert.ok(r.selection.attempts.includes('legacy_moments'))
})

test('fallback proves nontrivial equalities and refuses unresolved comparisons',()=>{
  const equal=select(['2','8'],['18'],1)
  assert.equal(equal.result,0)
  assert.equal(equal.strategy,'radical_refined')
  const a=['100000000000000000000000000001/3','100000000000000000000000000004/3']
  const b=['100000000000000000000000000002/3','100000000000000000000000000003/3']
  const low=select(a,b,1)
  assert.equal(low.result,null);assert.equal(low.strategy,'inconclusive')
  assert.notEqual(select(a,b,512).result,null)
  assert.throws(()=>select(['1'],['2'],0),/invalid_precision_budget/)
})

test('deterministic differential campaign versus legacy selector and independent high-budget square classes',()=>{
  let seed=0x53534c34
  const next=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n}
  for(let i=0;i<1600;i++){
    const make=()=>({radicals:Array.from({length:next(9)},()=>q.parse(next(200)+'/'+(1+next(17)))),
      penalty:q.parse(next(30)+'/'+(1+next(11)))})
    const a=make(),b=make(),bits=[1,8,32,128][i%4]
    const r=compareCosts(a,b,bits),old=previousCosts(a,b,bits)
    const reference=compareRadicalSums(readRadicands(r.args[0]),readRadicands(r.args[1]),1024)
    assert.notEqual(reference,null)
    if(old.result!==null)assert.equal(r.result,old.result)
    if(r.result!==null)assert.equal(r.result,reference)
    assert.deepEqual(compareCosts(a,b,bits),r)
    const reverse=compareCosts(b,a,bits).result
    if(r.result!==null&&reverse!==null)assert.equal(reverse===0?0:-reverse,r.result)
  }
})
