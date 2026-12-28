import test from 'node:test'
import assert from 'node:assert/strict'
import {createNpcDispatcher} from '../src/queue/npc-dispatch.mjs'
import {createCostMemo} from '../src/queue/cost-memo.mjs'
import {createVerifiedCache} from '../src/queue/verified-cache.mjs'
import {verify} from '../src/verify.mjs'
import {compareCosts} from '../src/cost-comparison.mjs'
import {parkWorld,visitor,simulatePark,simulateParkAuto} from '../examples/npc-park.mjs'
import * as q from '../src/rational.mjs'

const profile=i=>{const {id,...npc}=visitor(i);return npc}
const input=(n=32)=>({world:parkWorld(),npcs:Array.from({length:n},(_,i)=>profile(i)),maxBits:128})
const expected=s=>s.npcs.map(npc=>verify({version:1,op:'decideNpc',args:[s.world,npc,s.maxBits]}))
function nearWorld() {
  const M=10n**60n
  return {nodes:[{id:'entry',point:['0','0']},{id:'a',point:[String(M),'1/2']},
    {id:'b',point:[String(M),'1/3']},{id:'goal',point:[String(M*2n),'5/4']}],
    edges:[{from:'entry',to:'a'},{from:'entry',to:'b'},{from:'a',to:'goal'},{from:'b',to:'goal'}],
    facilities:[{id:'food',node:'goal',kind:'food',price:'1'}]}
}
test('cold coalescing, warm exact cache and independent output copies',async()=>{
  const d=createNpcDispatcher()
  try{
    const s=input(128),ref=expected(s),cold=await d.run(s)
    assert.deepEqual(cold.reports,ref)
    assert.equal(cold.dispatch.path,'serial')
    assert.equal(cold.dispatch.computed,4)
    assert.equal(cold.dispatch.coalesced,124)
    cold.reports[0].result.path.push('corruption')
    assert.notDeepEqual(cold.reports[0],cold.reports[4])
    const warm=await d.run(s)
    assert.deepEqual(warm.reports,ref)
    assert.equal(warm.dispatch.path,'cache')
    assert.equal(warm.dispatch.computed,0)
    assert.equal(warm.dispatch.cacheHits,128)
  }finally{await d.close()}
})
test('world content changes invalidate decisions; precision and NPC content bind cache keys',async()=>{
  const d=createNpcDispatcher()
  try{
    const s=input(16)
    await d.run(s)
    s.world.edges[0].traffic='500'
    s.world.facilities[0].queue='33'
    const changed=await d.run(s)
    assert.equal(changed.dispatch.worldChanged,true)
    assert.equal(changed.dispatch.cacheHits,0)
    assert.deepEqual(changed.reports,expected(s))
    s.maxBits=64
    const bits=await d.run(s)
    assert.equal(bits.dispatch.worldChanged,false)
    assert.equal(bits.dispatch.cacheHits,0)
    s.npcs[0].budget='0'
    const npc=await d.run(s)
    assert.equal(npc.dispatch.computed,1)
    assert.deepEqual(npc.reports,expected(s))
    assert.equal(d.stats().totals.invalidations,1)
  }finally{await d.close()}
})
test('automatic heavy path, resident math memo, deterministic full report parity',async()=>{
  const d=createNpcDispatcher({coldWork:1,warmWork:1,minParallel:2})
  try{
    const s=input(16)
    s.npcs=s.npcs.map((npc,i)=>({...npc,budget:String(10+i)}))
    const first=await d.run(s)
    assert.equal(first.dispatch.path,'parallel')
    assert.deepEqual(first.reports,expected(s))
    s.world.facilities[0].queue='1'
    const second=await d.run(s)
    assert.equal(second.dispatch.path,'parallel')
    assert.deepEqual(second.reports,expected(s))
    assert.ok(d.stats().math.parallel.workers.some(x=>x.hits>0))
  }finally{await d.close()}
})
test('inconclusive is never persistent; higher precision can prove the same route',async()=>{
  const d=createNpcDispatcher({workers:1})
  try{
    const s={world:nearWorld(),npcs:[profile(0),profile(0)],maxBits:16}
    const first=await d.run(s),second=await d.run(s)
    assert.equal(first.reports[0].status,'inconclusive')
    assert.equal(second.dispatch.computed,1)
    assert.equal(second.dispatch.cacheHits,0)
    s.maxBits=512
    const high=await d.run(s)
    assert.equal(high.reports[0].status,'verified')
    assert.deepEqual(high.reports,expected(s))
    assert.equal((await d.run(s)).dispatch.path,'cache')
  }finally{await d.close()}
})
test('bounded LRU, oversized entries rejected and clones independent',()=>{
  const c=createVerifiedCache({entries:2,bytes:128})
  c.put('a',{v:1});c.put('b',{v:2});c.get('a');c.put('c',{v:3})
  assert.equal(c.get('b'),null)
  assert.equal(c.stats().evictions,1)
  assert.equal(c.put('huge',{x:'x'.repeat(128)}),false)
  const a=c.get('a');a.v=9;assert.equal(c.get('a').v,1)
  assert.ok(c.stats().bytes<=128)
  c.clear();assert.equal(c.stats().entries,0);assert.equal(c.stats().bytes,0)
})
test('exact cost memo binds precision and retains certificate without shared mutation',()=>{
  const c=createCostMemo({entries:2,bytes:8192})
  const a={radicals:['2','5'].map(q.parse),penalty:q.parse('1/3')}
  const b={radicals:['3','8'].map(q.parse),penalty:q.parse('1/7')}
  const ref=compareCosts(a,b,32)
  const first=c.compare(a,b,32);first.proof.length=0
  assert.deepEqual(c.compare(a,b,32),ref)
  assert.equal(c.stats().hits,1)
  c.compare(a,b,64)
  assert.equal(c.stats().misses,2)
})
test('auto park equals complete serial tick state and rejects bad options',async()=>{
  const r=await simulateParkAuto(128,10,128,3)
  assert.deepEqual(r.simulation,simulatePark(128,10,128,3))
  assert.equal(r.simulation.stats.arrivals,128)
  assert.ok(r.cache.totals.computed<r.cache.totals.requested)
  assert.throws(()=>createNpcDispatcher({mode:'guess'}),/invalid_dispatch_mode/)
  assert.throws(()=>createNpcDispatcher({coldWork:1,warmWork:2}),/invalid_dispatch_threshold/)
  const d=createNpcDispatcher({workers:1})
  await d.close();await d.close()
  await assert.rejects(d.run(input()),/npc_dispatch_closed/)
})

test('explicit worker prewarming changes only scheduling, not mathematical output',async()=>{
  const d=createNpcDispatcher({coldWork:400000,warmWork:1,minParallel:2})
  const s=input(12)
  try {
    const cold=await d.run(s)
    assert.equal(cold.dispatch.path,'serial')
    await d.warmWorkers()
    s.world.facilities[0].queue='2'
    const warm=await d.run(s)
    assert.equal(warm.dispatch.path,'parallel')
    assert.deepEqual(warm.reports,expected(s))
  }finally{await d.close()}
})
