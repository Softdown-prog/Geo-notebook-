import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'
const run=(op,x)=>verify({version:1,op,args:[x]})
const result=(op,x)=>{const r=run(op,x);assert.equal(r.status,'verified',r.diagnostic);assert.ok(r.steps.length);return r.result}
const cpu={instructions:'100000000',cpi:'2',frequencyHz:'2000000000',cores:4,
  parallelFraction:'9/10',overheadCycles:'0',memoryBytes:'1000000',
  memoryBandwidthBytesPerSecond:'1000000000',deadlineSeconds:'1/60'}
const gpu={operations:'1000000000',lanes:10000,operationsPerLaneCycle:'2',frequencyHz:'1000000000',
  utilization:'1/2',deviceBytes:'10000000',memoryBandwidthBytesPerSecond:'100000000000',
  transferBytes:'1000000',transferBandwidthBytesPerSecond:'10000000000',launchSeconds:'1/100000',
  deadlineSeconds:'1/60'}
const p={serialSeconds:'1',parallelFraction:'9/10',workers:4,overheadSeconds:'1/100'}
const task=(id,duration,dependsOn=[],resources=[])=>({id,duration,dependsOn,resources})
test('CPU exact cycles, frame budget, full overlap vs none',()=>{
  const r=result('cpuBudget',cpu)
  assert.equal(r.workCycles,'200000000');assert.equal(r.computePathCycles,'65000000')
  assert.equal(r.computeSeconds,'13/400');assert.equal(r.memorySeconds,'1/1000')
  assert.equal(r.optimisticSeconds,'13/400');assert.equal(r.noOverlapSeconds,'67/2000')
  assert.equal(r.deadlineCyclesPerCore,'100000000/3');assert.equal(r.optimisticBudget.fitsModel,false)
  assert.equal(r.bottleneck,'compute');assert.equal(r.kind,'conditional_model')
})
test('CPU memory bottleneck, serial and overhead, exact huge values',()=>{
  const r=result('cpuBudget',{...cpu,instructions:'0',overheadCycles:'1',memoryBytes:'1',memoryBandwidthBytesPerSecond:'1'})
  assert.equal(r.bottleneck,'memory');assert.equal(r.optimisticSeconds,'1')
  assert.equal(result('cpuBudget',{...cpu,parallelFraction:'0'}).computePathCycles,'200000000')
  assert.equal(result('cpuBudget',{...cpu,instructions:'1'+'0'.repeat(100),cpi:'2'}).workCycles,'2'+'0'.repeat(100))
})
test('GPU roofline and launch and transfer cost',()=>{
  const r=result('gpuBudget',gpu)
  assert.equal(r.peakOperationsPerSecond,'20000000000000')
  assert.equal(r.effectiveOperationsPerSecond,'10000000000000')
  assert.equal(r.computeEquivalentCycles,'100000');assert.equal(r.computeSeconds,'1/10000')
  assert.equal(r.kernelBottleneck,'balanced');assert.equal(r.optimisticSeconds,'21/100000')
  assert.equal(r.noOverlapSeconds,'31/100000');assert.equal(r.arithmeticIntensityOperationsPerByte,'100')
  assert.equal(r.optimisticBudget.fitsModel,true)
})
test('GPU no traffic and utilization penalty',()=>{
  const r=result('gpuBudget',{...gpu,deviceBytes:'0',transferBytes:'0',launchSeconds:'0',utilization:'1/4'})
  assert.equal(r.arithmeticIntensityOperationsPerByte,null)
  assert.equal(r.optimisticSeconds,'1/5000');assert.equal(r.kernelBottleneck,'compute')
})
test('Amdahl overhead and break-even',()=>{
  const r=result('parallelSpeedup',p)
  assert.equal(r.idealSeconds,'13/40');assert.equal(r.modeledSeconds,'67/200')
  assert.equal(r.speedup,'200/67');assert.equal(r.efficiency,'50/67')
  assert.equal(r.breakEvenOverheadSeconds,'27/40')
  assert.equal(result('parallelSpeedup',{...p,overheadSeconds:'27/40'}).fasterThanSerial,false)
  assert.equal(result('parallelSpeedup',{...p,workers:1,overheadSeconds:'0'}).speedup,'1')
})
test('DAG scheduling releases dependencies and shared resources',()=>{
  const tasks=[task('a','2',[],['mutex']),task('b','3',[],['mutex']),task('c','4'),task('d','1',['a','c'])]
  const r=result('scheduleTasks',{workers:2,tasks})
  assert.deepEqual(r.schedule,[{id:'a',worker:0,start:'0',end:'2'},{id:'c',worker:1,start:'0',end:'4'},
    {id:'b',worker:0,start:'2',end:'5'},{id:'d',worker:1,start:'4',end:'5'}])
  assert.equal(r.work,'10');assert.equal(r.makespan,'5');assert.equal(r.lowerBound,'5')
  assert.equal(r.optimalityCertified,true);assert.equal(r.workerUtilization,'1')
  assert.deepEqual(result('scheduleTasks',{workers:2,tasks:[...tasks].reverse()}),r)
})
test('DAG fractional durations, schedule gap and simultaneous release',()=>{
  const tasks=[task('a','1/2'),task('b','1/2'),task('z','3/2')]
  const r=result('scheduleTasks',{workers:2,tasks})
  assert.equal(r.makespan,'2');assert.equal(r.lowerBound,'3/2')
  assert.equal(r.gapToLowerBound,'1/2');assert.equal(r.optimalityCertified,false)
  assert.equal(result('scheduleTasks',{workers:1,tasks}).makespan,'5/2')
})
test('many tasks: verify invariants independently of scheduler',()=>{
  const tasks=Array.from({length:75},(_,i)=>task('t'+String(i).padStart(2,'0'),String(i%7+1),
    i>=5?['t'+String(i-5).padStart(2,'0')]:[],i%3===0?['io']:[]))
  const r=result('scheduleTasks',{workers:8,tasks})
  const entries=new Map(r.schedule.map(t=>[t.id,t]))
  assert.equal(entries.size,tasks.length)
  const lt=(a,b)=>q.compare(q.parse(a),q.parse(b))<0
  for(const a of tasks){
    const s=entries.get(a.id)
    assert.equal(q.format(q.sub(q.parse(s.end),q.parse(s.start))),a.duration)
    for(const dep of a.dependsOn)assert.ok(!lt(s.start,entries.get(dep).end))
    for(const b of tasks.filter(b=>b.id!==a.id)){
      const t=entries.get(b.id)
      if(s.worker===t.worker||a.resources.some(k=>b.resources.includes(k)))
        assert.ok(!lt(s.start,t.end)||!lt(t.start,s.end))
    }
  }
  assert.ok(!lt(r.makespan,r.lowerBound))
})
test('invalid inputs return diagnostics without exceptions',()=>{
  for(const [op,x,diagnostic] of [
    ['cpuBudget',{...cpu,frequencyHz:'0'},'invalid_performance_quantity'],
    ['cpuBudget',{...cpu,parallelFraction:'2'},'invalid_performance_fraction'],
    ['cpuBudget',{...cpu,cores:0},'invalid_worker_count'],
    ['gpuBudget',{...gpu,utilization:'0'},'invalid_performance_quantity'],
    ['gpuBudget',{...gpu,lanes:10000001},'invalid_gpu_lane_count'],
    ['gpuBudget',{...gpu,operations:'-1'},'invalid_performance_quantity'],
    ['parallelSpeedup',{...p,overheadSeconds:0},'invalid_rational'],
    ['parallelSpeedup',{...p,extra:1},'invalid_performance_fields'],
    ['scheduleTasks',{workers:2,tasks:[task('a','1',['b']),task('b','1',['a'])]},'cyclic_task_dependencies'],
    ['scheduleTasks',{workers:2,tasks:[task('a','1',['b'])]},'unknown_task_dependency'],
    ['scheduleTasks',{workers:2,tasks:[task('a','1'),task('a','2')]},'duplicate_task_id'],
    ['scheduleTasks',{workers:2,tasks:[task('a','0')]},'invalid_performance_quantity'],
    ['scheduleTasks',{workers:2,tasks:[task('a','1',[],['m','m'])]},'invalid_task_names']
  ]){const r=run(op,x);assert.equal(r.status,'invalid');assert.equal(r.diagnostic,diagnostic);assert.equal(r.result,null)}
})
