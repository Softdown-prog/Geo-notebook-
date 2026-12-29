import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
const row=(standard,mechanism,trial,wall,extra={})=>({standard,scenario:'frame',mechanism,workers:4,rounds:10,itemsPerRound:100,capacity:64,trial,
  wallNs:String(wall),cpuClockTicks:'1000',cpuClockTicksPerSecond:'1000000',checksum:'54',...extra})
const fixture=()=>[1,2,3].flatMap(i=>[row(17,'cv_barrier',i,100*i),row(20,'cv_barrier',i,100*i),row(20,'barrier',i,50*i)])
const run=samples=>verify({version:1,op:'compareConcurrency',args:[{samples}]})
test('matched medians, ratio and paired wins; overlapping ranges are not called significant',()=>{
  const r=run(fixture());assert.equal(r.status,'verified')
  const [p]=r.result.comparisons
  assert.equal(p.cpp17.medianWallNs,'200');assert.equal(p.cpp20Primitive.medianWallNs,'100')
  assert.equal(p.primitiveVs17.speedup,'2');assert.equal(p.primitiveVs17.medianPairedSpeedup,'2');assert.equal(p.primitiveVs17.pairedWins,3)
  assert.equal(p.primitiveVs20Control.observedRanges,'overlap_or_tie');assert.equal(p.controlVs17.speedup,'1')
  assert.equal(p.cpp17.medianProcessCpuSeconds,'1/1000')
})
test('non-overlapping ranges and missing CPU timing',()=>{
  const samples=fixture().map(r=>({...r,wallNs:r.mechanism==='barrier'?'20':r.standard===17?'100':'80',cpuClockTicks:null}))
  const p=run(samples).result.comparisons[0]
  assert.equal(p.primitiveVs17.observedRanges,'faster_nonoverlapping')
  assert.equal(p.primitiveVs20Control.speedup,'4');assert.equal(p.cpp20Primitive.medianProcessCpuSeconds,null)
})
test('invalid contracts reject mismatched checksum, trial, variant and workload',()=>{
  for(const [samples,diagnostic] of [
    [fixture().map((r,i)=>i===0?{...r,checksum:'55'}:r),'concurrency_checksum_mismatch'],
    [fixture().map((r,i)=>i===3?{...r,trial:1}:r),'unmatched_concurrency_trials'],
    [fixture().map((r,i)=>i===0?{...r,mechanism:'barrier'}:r),'invalid_concurrency_mechanism'],
    [fixture().map((r,i)=>i===0?{...r,wallNs:'0'}:r),'invalid_concurrency_integer'],
    [fixture().map((r,i)=>i===0?{...r,workers:65}:r),'invalid_concurrency_count'],
    [fixture().map((r,i)=>i===0?{...r,scenario:'unknown'}:r),'invalid_concurrency_scenario'],
    [fixture().map((r,i)=>i===0?{...r,checksum:'18446744073709551616'}:r),'invalid_concurrency_integer']
  ]){const r=run(samples);assert.equal(r.status,'invalid');assert.equal(r.diagnostic,diagnostic)}
})
test('independent workload groups do not mix different worker counts',()=>{
  const base=fixture();const r=run([...base,...base.map(x=>({...x,workers:2,checksum:'54'}))])
  assert.equal(r.status,'verified');assert.equal(r.result.comparisons.length,2)
})
