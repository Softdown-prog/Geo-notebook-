// Geo Notebook original calibration: empirical, rational, no hardware access in the core.
import * as q from './rational.mjs'
const {parse,format,add,sub,mul,div,compare:cmp,requireInput:check}=q
const zero=parse('0'),billion=parse('1000000000'),two=parse('2')
const medianTolerance=parse('1/5'),maxTolerance=parse('1/2')
const keys=(x,k)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(n=>Object.hasOwn(x,n)),'invalid_calibration_fields')
function natural(x,positive=true){
  check(typeof x==='string'&&/^[0-9]{1,20}$/.test(x),'invalid_calibration_integer')
  check(BigInt(x)<=18446744073709551615n,'invalid_calibration_integer')
  const n=parse(x);check(!positive||cmp(n,zero)>0,'invalid_calibration_quantity');return n
}
function positive(x){const n=parse(x);check(cmp(n,zero)>0,'invalid_calibration_quantity');return n}
const abs=x=>cmp(x,zero)<0?sub(zero,x):x
function median(xs){
  if(!xs.length)return null
  const s=[...xs].sort(cmp),i=Math.floor(s.length/2)
  return s.length%2?s[i]:div(add(s[i-1],s[i]),two)
}
const fmt=x=>x===null?null:format(x)
function readSample(x){
  keys(x,['backend','workload','workers','phase','units','wallNs','cycles','instructions','referenceTicks'])
  check(x.backend==='cpu'||x.backend==='gpu','invalid_calibration_backend')
  check((x.backend==='cpu'?['compute','copy','mutex']:['copy','mix']).includes(x.workload),'invalid_calibration_workload')
  check(Number.isInteger(x.workers)&&x.workers>=1&&x.workers<=64&&(x.backend!=='gpu'||x.workers===1),'invalid_calibration_workers')
  check(x.phase==='train'||x.phase==='holdout','invalid_calibration_phase')
  check((x.cycles===null)===(x.instructions===null),'unpaired_hardware_counters')
  check(x.backend!=='gpu'||(x.cycles===null&&x.referenceTicks===null),'unsupported_gpu_counter')
  return {...x,units:natural(x.units),wallNs:natural(x.wallNs),
    cycles:x.cycles===null?null:natural(x.cycles),instructions:x.instructions===null?null:natural(x.instructions),
    referenceTicks:x.referenceTicks===null?null:natural(x.referenceTicks)}
}
function readCalibration(x){
  keys(x,['samples']);check(Array.isArray(x.samples)&&x.samples.length>0&&x.samples.length<=512,'invalid_calibration_samples')
  return x.samples.map(readSample)
}
function groupKey(s){return s.backend+'/'+s.workload+'/'+s.workers}
function rate(s){return div(mul(s.units,billion),s.wallNs)}
function prediction(units,r){return div(mul(units,billion),r)}
export function calibratePerformance(samples,steps=[]){
  const grouped=new Map()
  for(const s of samples){
    const k=groupKey(s);if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(s)
  }
  const profiles=[]
  for(const [k,rows] of [...grouped].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const train=rows.filter(r=>r.phase==='train'),holdout=rows.filter(r=>r.phase==='holdout')
    check(train.length>=3,'insufficient_training_samples')
    const measured=train.map(rate),r=median(measured),sorted=[...measured].sort(cmp)
    const pmu=train.filter(s=>s.cycles!==null),ticks=train.filter(s=>s.referenceTicks!==null)
    const errors=holdout.map(s=>{
      const predicted=prediction(s.units,r),relative=div(abs(sub(predicted,s.wallNs)),s.wallNs)
      return {units:format(s.units),observedNs:format(s.wallNs),predictedNs:format(predicted),absoluteRelativeError:format(relative)}
    })
    const relativeErrors=errors.map(e=>parse(e.absoluteRelativeError))
    const medianError=median(relativeErrors),maxError=relativeErrors.length?[...relativeErrors].sort(cmp).at(-1):null
    const validationStatus=holdout.length<3?'insufficient_holdout':
      cmp(medianError,medianTolerance)<=0&&cmp(maxError,maxTolerance)<=0?'within_tolerance':'outside_tolerance'
    profiles.push({key:k,backend:rows[0].backend,workload:rows[0].workload,workers:rows[0].workers,
      sampleCount:train.length,holdoutCount:holdout.length,ratePerSecond:format(r),
      minRatePerSecond:format(sorted[0]),maxRatePerSecond:format(sorted.at(-1)),
      pmuSampleCount:pmu.length,cyclesPerUnit:fmt(median(pmu.map(s=>div(s.cycles,s.units)))),
      instructionsPerUnit:fmt(median(pmu.map(s=>div(s.instructions,s.units)))),
      cpi:fmt(median(pmu.map(s=>div(s.cycles,s.instructions)))),
      referenceSampleCount:ticks.length,referenceTickHz:fmt(median(ticks.map(s=>div(mul(s.referenceTicks,billion),s.wallNs)))),
      holdout:errors,holdoutRatePerSecond:fmt(median(holdout.map(rate))),medianAbsoluteRelativeError:fmt(medianError),maxAbsoluteRelativeError:fmt(maxError),validationStatus})
  }
  const groups=new Map()
  for(const p of profiles){
    const k=p.backend+'/'+p.workload;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p)
  }
  const recommendations=[]
  for(const [key,ps] of groups){
    const base=ps.find(p=>p.workers===1)
    for(const p of ps){
      p.speedupVsOneWorker=base?format(div(parse(p.ratePerSecond),parse(base.ratePerSecond))):null
      p.efficiency=base?format(div(parse(p.speedupVsOneWorker),parse(String(p.workers)))):null
    }
    const ranked=[...ps].sort((a,b)=>cmp(parse(b.ratePerSecond),parse(a.ratePerSecond))||a.workers-b.workers)
    const fastest=ranked[0],qualified=ranked.find(p=>p.validationStatus==='within_tolerance')
    // A calibrated prediction profile is not proof that it is faster than serial.
    const comparable=base?.validationStatus==='within_tolerance'
    const beneficial=qualified&&comparable&&(qualified.workers===1||
      (cmp(parse(qualified.ratePerSecond),parse(base.ratePerSecond))>0&&
       cmp(parse(qualified.holdoutRatePerSecond),parse(base.holdoutRatePerSecond))>0))
    recommendations.push({key,fastestTrainingWorkers:fastest.workers,fastestTrainingRate:fastest.ratePerSecond,
      validatedProfileWorkers:qualified?.workers??null,ratePerSecond:qualified?.ratePerSecond??null,
      recommendedWorkers:beneficial?qualified.workers:null,
      medianAbsoluteRelativeError:qualified?.medianAbsoluteRelativeError??null,
      status:qualified?'empirical_candidate':'no_validated_candidate',
      optimizationStatus:beneficial?'validated_vs_serial':comparable?'no_validated_improvement':'serial_baseline_not_validated'})
  }
  steps.push({rule:'median of training units/wall time; holdout is never used in fitting',counterPolicy:'paired full-coverage PMU only; reference ticks are not core cycles'})
  return {kind:'empirical_workload_calibration',validationPolicy:{minHoldoutSamples:3,medianErrorLimit:'1/5',maxErrorLimit:'1/2'},profiles,recommendations}
}
function readPrediction(x){
  keys(x,['units','ratePerSecond','deadlineNs'])
  return {units:natural(x.units),rate:positive(x.ratePerSecond),deadline:natural(x.deadlineNs)}
}
export function predictCalibrated(x,steps=[]){
  const predicted=prediction(x.units,x.rate)
  steps.push({rule:'units*1e9 / measured rate',scope:'same hardware, workload, concurrency and comparable input sizes'})
  return {kind:'empirical_model',predictedNs:format(predicted),deadlineNs:format(x.deadline),
    marginNs:format(sub(x.deadline,predicted)),fitsModel:cmp(predicted,x.deadline)<=0}
}
export function registerCalibration(rules){
  rules.set('calibratePerformance',['empirical_median_and_holdout',[readCalibration],calibratePerformance])
  rules.set('predictCalibrated',['empirical_rate_projection',[readPrediction],predictCalibrated])
}
