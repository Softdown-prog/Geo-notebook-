import test from 'node:test'
import assert from 'node:assert/strict'
import {npcDecisionBatch,createNpcDecisionPool} from '../src/queue/npc-batch.mjs'
import {verify} from '../src/verify.mjs'
import {parkWorld,visitor,simulatePark,simulateParkWorkers} from '../examples/npc-park.mjs'

const inputs=count=>Array.from({length:count},(_,i)=>{
  const {id,...npc}=visitor(i)
  return npc
})
const expected=({world,npcs,maxBits})=>npcs.map(npc=>verify({version:1,op:'decideNpc',args:[world,npc,maxBits]}))
function nearWorld(){
  const M=10n**60n
  return {nodes:[
    {id:'entry',point:['0','0']},{id:'a',point:[String(M),'1/2']},
    {id:'b',point:[String(M),'1/3']},{id:'goal',point:[String(2n*M),'5/4']}
  ],edges:[{from:'entry',to:'a'},{from:'entry',to:'b'},{from:'a',to:'goal'},{from:'b',to:'goal'}],
  facilities:[{id:'food',node:'goal',kind:'food',price:'1'}]}
}

test('64 visitors: serial, 2, 4 and 8 workers return identical full reports in input order',async()=>{
  const snapshot={world:parkWorld(),npcs:inputs(64),maxBits:128}
  const before=JSON.stringify(snapshot),reference=expected(snapshot)
  for(const workers of [1,2,4,8])
    assert.deepEqual(await npcDecisionBatch(snapshot,{workers}),reference)
  assert.equal(JSON.stringify(snapshot),before)
  assert.ok(reference.every(r=>r.status==='verified'))
})

test('workers preserve invalid, idle, exact and inconclusive reports independently',async()=>{
  const npc=inputs(1)[0]
  const snapshot={world:nearWorld(),npcs:[npc,{...npc,start:'missing'},
    {...npc,budget:'0'},{...npc,weights:{distance:'0',wait:'1',price:'0'}},null],maxBits:16}
  const reference=expected(snapshot)
  assert.deepEqual(reference.map(r=>r.status),['inconclusive','invalid','verified','verified','invalid'])
  assert.equal(reference[2].result.action,'idle')
  assert.equal(reference[0].result,null)
  assert.deepEqual(await npcDecisionBatch(snapshot,{workers:3}),reference)
  snapshot.maxBits=512
  const high=await npcDecisionBatch(snapshot,{workers:2})
  assert.equal(high[0].status,'verified')
  assert.deepEqual(high[0].result.path,['entry','a','goal'])
})

test('batch limits are validated before dispatch',async()=>{
  const snapshot={world:parkWorld(),npcs:inputs(1),maxBits:128}
  for(const workers of [0,9,1.5,'2'])await assert.rejects(npcDecisionBatch(snapshot,{workers}),/invalid_npc_workers/)
  await assert.rejects(npcDecisionBatch({...snapshot,npcs:[]}),/invalid_npc_batch_size/)
  await assert.rejects(npcDecisionBatch({...snapshot,npcs:inputs(1025)}),/invalid_npc_batch_size/)
  await assert.rejects(npcDecisionBatch({...snapshot,maxBits:0}),/invalid_precision_budget/)
  await assert.rejects(npcDecisionBatch({...snapshot,extra:true}),/invalid_npc_batch/)
  await assert.rejects(npcDecisionBatch({...snapshot,npcs:[{huge:'x'.repeat(2*1024*1024)}]}),/npc_batch_input_budget/)
  await assert.rejects(npcDecisionBatch({...snapshot,world:{nodes:Array(100).fill(null)},npcs:inputs(1024)}),/npc_batch_work_budget/)
  await assert.rejects(npcDecisionBatch({...snapshot,npcs:[1n]}),/invalid_npc_batch_json/)
})

test('128 visitors with three arrival waves: worker tick barrier reproduces serial simulation',async()=>{
  const serial=simulatePark(128,10,128,3)
  const parallel=await simulateParkWorkers(128,10,128,3,4)
  assert.deepEqual(parallel,serial)
  assert.equal(parallel.stats.arrivals,128)
  assert.equal(parallel.stats.verified,512)
  assert.equal(parallel.stats.inconclusive,0)
  assert.equal(parallel.snapshots.length,6)
})

test('resident pool: reusable snapshot barriers, concurrent dispatch rejected, close is idempotent',async()=>{
  const pool=createNpcDecisionPool({workers:3})
  try{
    const first={world:parkWorld(),npcs:inputs(49),maxBits:128}
    const running=pool.run(first)
    await assert.rejects(pool.run(first),/npc_pool_busy/)
    assert.deepEqual(await running,expected(first))
    const second={world:parkWorld(),npcs:inputs(17),maxBits:16}
    second.world.edges[0].traffic='40'
    second.world.facilities[0].queue='5'
    assert.deepEqual(await pool.run(second),expected(second))
    assert.deepEqual(await pool.run({...second,npcs:inputs(1)}),expected({...second,npcs:inputs(1)}))
  }finally{await pool.close();await pool.close()}
  await assert.rejects(pool.run({world:parkWorld(),npcs:inputs(1),maxBits:128}),/npc_pool_closed/)
})
