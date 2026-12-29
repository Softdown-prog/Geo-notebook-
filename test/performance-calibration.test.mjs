import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
function sample(workers,units,wallNs,phase='train',more={}){
  return {backend:'cpu',workload:'compute',workers,units:String(units),wallNs:String(wallNs),phase,
    cycles:null,instructions:null,referenceTicks:null,...more}
}
const run=(op,x)=>verify({version:1,op,args:[x]})
const get=(op,x)=>{const r=run(op,x);assert.equal(r.status,'verified',r.diagnostic);return r.result}
const three=(workers,unit,time,extra)=>[sample(workers,unit,time,'train',extra),sample(workers,unit,time,'train',extra),sample(workers,unit,time,'train',extra)]
test('median rate ignores outlier; holdout cannot leak into fit',()=>{
  const base=[sample(1,100,100),sample(1,100,200),sample(1,100,10000)]
  const result=get('calibratePerformance',{samples:[...base,sample(1,150,600,'holdout')]})
  const p=result.profiles[0]
  assert.equal(p.ratePerSecond,'500000000')
  assert.equal(p.holdout[0].predictedNs,'300')
  assert.equal(p.holdout[0].absoluteRelativeError,'1/2')
  assert.equal(p.medianAbsoluteRelativeError,'1/2')
  assert.equal(p.cpi,null);assert.equal(p.cyclesPerUnit,null)
  assert.equal(get('calibratePerformance',{samples:[...base,sample(1,150,1,'holdout')]}).profiles[0].ratePerSecond,p.ratePerSecond)
})
test('paired physical counters and reference ticks are separate',()=>{
  const s={cycles:'500',instructions:'400',referenceTicks:'1000'}
  const p=get('calibratePerformance',{samples:three(1,100,200,s)}).profiles[0]
  assert.equal(p.cpi,'5/4');assert.equal(p.cyclesPerUnit,'5');assert.equal(p.instructionsPerUnit,'4')
  assert.equal(p.referenceTickHz,'5000000000');assert.equal(p.pmuSampleCount,3)
})
test('reference clock never fills absent core cycles',()=>{
  const p=get('calibratePerformance',{samples:three(1,100,250,{referenceTicks:'650'})}).profiles[0]
  assert.equal(p.referenceTickHz,'2600000000');assert.equal(p.cyclesPerUnit,null);assert.equal(p.pmuSampleCount,0)
})
test('concurrency speedup and recommendation are workload-specific',()=>{
  const samples=[...three(1,100,200),...three(2,100,100),...three(4,100,125),
    ...three(1,100,50,{workload:'mutex'}),...three(2,100,300,{workload:'mutex'}),
    ...three(1,100,75,{backend:'gpu',workload:'mix'})]
  const r=get('calibratePerformance',{samples})
  assert.equal(r.profiles.find(x=>x.key==='cpu/compute/2').speedupVsOneWorker,'2')
  assert.equal(r.profiles.find(x=>x.key==='cpu/compute/4').efficiency,'2/5')
  assert.equal(r.recommendations.find(x=>x.key==='cpu/compute').fastestTrainingWorkers,2)
  assert.equal(r.recommendations.find(x=>x.key==='cpu/compute').recommendedWorkers,null)
  assert.equal(r.recommendations.find(x=>x.key==='cpu/mutex').fastestTrainingWorkers,1)
  assert.equal(r.profiles.find(x=>x.backend==='gpu').cpi,null)
})
test('prediction returns exact fractional nanoseconds and budget',()=>{
  const r=get('predictCalibrated',{units:'3',ratePerSecond:'2000000000',deadlineNs:'2'})
  assert.deepEqual(r,{kind:'empirical_model',predictedNs:'3/2',deadlineNs:'2',marginNs:'1/2',fitsModel:true})
})
test('invalid and insufficient training are diagnosed',()=>{
  const cases=[
    [{samples:[sample(1,100,100)]},'insufficient_training_samples'],
    [{samples:three(1,0,1)},'invalid_calibration_quantity'],
    [{samples:three(1,100,0)},'invalid_calibration_quantity'],
    [{samples:three(1,100,1,{cycles:'20'})},'unpaired_hardware_counters'],
    [{samples:three(1,100,1,{backend:'gpu',workload:'mix',referenceTicks:'8'})},'unsupported_gpu_counter'],
    [{samples:three(1,100,1,{units:'1/2'})},'invalid_calibration_integer'],
    [{samples:three(1,100,1,{units:'18446744073709551616'})},'invalid_calibration_integer'],
    [{samples:three(65,100,1)},'invalid_calibration_workers'],
    [{samples:three(1,100,1,{phase:'holdout'})},'insufficient_training_samples']
  ]
  for(const [x,diagnostic] of cases){const r=run('calibratePerformance',x);assert.equal(r.status,'invalid');assert.equal(r.diagnostic,diagnostic)}
  assert.equal(run('predictCalibrated',{units:'1',ratePerSecond:'0',deadlineNs:'1'}).status,'invalid')
})

test('validation gate can reject the faster training configuration',()=>{
  const samples=[...three(1,100,200),...three(2,100,100),
    ...[1,2,3].map(()=>sample(1,150,300,'holdout')),
    ...[1,2,3].map(()=>sample(2,150,400,'holdout'))]
  const r=get('calibratePerformance',{samples})
  assert.equal(r.profiles.find(p=>p.workers===2).validationStatus,'outside_tolerance')
  assert.equal(r.recommendations[0].fastestTrainingWorkers,2)
  assert.equal(r.recommendations[0].recommendedWorkers,1)
  assert.equal(r.recommendations[0].status,'empirical_candidate')
})

test('validated slower profile does not become a concurrency recommendation if serial is not validated',()=>{
  const samples=[...three(1,100,100),...three(2,100,200),
    ...[1,2,3].map(()=>sample(1,150,600,'holdout')),
    ...[1,2,3].map(()=>sample(2,150,300,'holdout'))]
  const r=get('calibratePerformance',{samples}).recommendations[0]
  assert.equal(r.fastestTrainingWorkers,1);assert.equal(r.validatedProfileWorkers,2)
  assert.equal(r.recommendedWorkers,null);assert.equal(r.optimizationStatus,'serial_baseline_not_validated')
})
