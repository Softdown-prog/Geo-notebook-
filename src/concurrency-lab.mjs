// Geo Notebook: compare matched trials using exact rational arithmetic.
import * as q from './rational.mjs'
const {parse,format,add,mul,div,compare:cmp,requireInput:check}=q
const two=parse('2')
const mechanisms={spawn:['thread','jthread'],fanin:['cv_latch','latch'],frame:['cv_barrier','barrier'],queue:['cv_queue','semaphore'],handoff:['cv_signal','atomic_wait']}
function shape(x,keys){check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)),'invalid_concurrency_fields')}
function uint(s,positive=true){check(typeof s==='string'&&/^[0-9]{1,20}$/.test(s),'invalid_concurrency_integer');const v=BigInt(s);check(v<=18446744073709551615n&&(!positive||v>0n),'invalid_concurrency_integer');return parse(s)}
function bounded(n,max){check(Number.isInteger(n)&&n>=1&&n<=max,'invalid_concurrency_count');return n}
function med(xs){const sorted=[...xs].sort(cmp),i=Math.floor(sorted.length/2);return sorted.length%2?sorted[i]:div(add(sorted[i-1],sorted[i]),two)}
function readSample(s){
  shape(s,['standard','scenario','mechanism','workers','rounds','itemsPerRound','capacity','trial','wallNs','cpuClockTicks','cpuClockTicksPerSecond','checksum'])
  check(Object.hasOwn(mechanisms,s.scenario),'invalid_concurrency_scenario')
  const [baseline,candidate]=mechanisms[s.scenario]
  check((s.standard===17&&s.mechanism===baseline)||(s.standard===20&&(s.mechanism===baseline||s.mechanism===candidate)),'invalid_concurrency_mechanism')
  bounded(s.workers,64);bounded(s.rounds,100000);bounded(s.itemsPerRound,1000000);bounded(s.capacity,1024);bounded(s.trial,15)
  check(s.rounds*s.itemsPerRound<=10000000&&(s.scenario!=='handoff'||(s.workers===1&&s.itemsPerRound===1)),'invalid_concurrency_workload')
  const ticksPerSecond=uint(s.cpuClockTicksPerSecond)
  return {...s,wall:uint(s.wallNs),cpu:s.cpuClockTicks===null?null:div(uint(s.cpuClockTicks,false),ticksPerSecond),checksum:format(uint(s.checksum,false))}
}
function read(x){
  shape(x,['samples']);check(Array.isArray(x.samples)&&x.samples.length>=9&&x.samples.length<=1024,'invalid_concurrency_samples')
  return x.samples.map(readSample)
}
function summary(rows){
  const times=rows.map(r=>r.wall).sort(cmp),cpu=rows.filter(r=>r.cpu!==null).map(r=>r.cpu)
  return {standard:rows[0].standard,mechanism:rows[0].mechanism,count:rows.length,medianWallNs:format(med(times)),minWallNs:format(times[0]),maxWallNs:format(times.at(-1)),
    medianProcessCpuSeconds:cpu.length?format(med(cpu)):null,cpuSampleCount:cpu.length}
}
function compare(base,other,bs,os){
  const paired=base.map((r,i)=>div(r.wall,other[i].wall))
  return {speedup:format(div(parse(bs.medianWallNs),parse(os.medianWallNs))),medianPairedSpeedup:format(med(paired)),
    pairedWins:base.filter((r,i)=>cmp(other[i].wall,r.wall)<0).length,pairs:paired.length,
    observedRanges:cmp(parse(os.maxWallNs),parse(bs.minWallNs))<0?'faster_nonoverlapping':
      cmp(parse(os.minWallNs),parse(bs.maxWallNs))>0?'slower_nonoverlapping':'overlap_or_tie'}
}
export function compareConcurrency(samples,steps=[]){
  const groups=new Map()
  for(const s of samples){
    const key=[s.scenario,s.workers,s.rounds,s.itemsPerRound,s.capacity].join('/')
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(s)
  }
  const comparisons=[]
  for(const [key,rows] of [...groups].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const s=rows[0],[baseline,candidate]=mechanisms[s.scenario]
    check(rows.every(r=>r.checksum===s.checksum),'concurrency_checksum_mismatch')
    const a=rows.filter(r=>r.standard===17).sort((x,y)=>x.trial-y.trial)
    const b=rows.filter(r=>r.standard===20&&r.mechanism===baseline).sort((x,y)=>x.trial-y.trial)
    const c=rows.filter(r=>r.standard===20&&r.mechanism===candidate).sort((x,y)=>x.trial-y.trial)
    check(a.length>=3&&a.length===b.length&&a.length===c.length&&new Set(a.map(r=>r.trial)).size===a.length&&a.every((r,i)=>r.trial===b[i].trial&&r.trial===c[i].trial),'unmatched_concurrency_trials')
    const as=summary(a),bs=summary(b),cs=summary(c)
    comparisons.push({key,scenario:s.scenario,workers:s.workers,rounds:s.rounds,itemsPerRound:s.itemsPerRound,capacity:s.capacity,checksum:s.checksum,
      cpp17:as,cpp20Control:bs,cpp20Primitive:cs,
      controlVs17:compare(a,b,as,bs),primitiveVs17:compare(a,c,as,cs),primitiveVs20Control:compare(b,c,bs,cs)})
  }
  steps.push({rule:'matched workload, checksum and trial; median wall time ratios and paired wins',scope:'observed ranges are descriptive, not statistical significance or a universal speed guarantee'})
  return {kind:'empirical_concurrency_comparison',comparisons}
}
export function registerConcurrencyLab(rules){rules.set('compareConcurrency',['matched_concurrency_trial_medians',[read],compareConcurrency])}
