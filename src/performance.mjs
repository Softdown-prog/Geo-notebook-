// Original Geo Notebook performance models: exact arithmetic, conditional estimates.
import * as q from './rational.mjs'

const zero=q.parse('0'), one=q.parse('1')
const format=q.format, add=q.add, sub=q.sub, mul=q.mul, div=q.div, cmp=q.compare
const max=(a,b)=>cmp(a,b)>=0?a:b
const integer=n=>q.parse(String(n))
const sum=values=>values.reduce(add,zero)
const check=q.requireInput
function shape(x,keys){
  check(x!==null&&typeof x==='object'&&!Array.isArray(x)&&
    Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)), 'invalid_performance_fields')
}
function scalar(value, positive=false){
  const n=q.parse(value)
  check(positive?cmp(n,zero)>0:cmp(n,zero)>=0,'invalid_performance_quantity')
  return n
}
function fraction(value,positive=false){
  const n=scalar(value,positive)
  check(cmp(n,one)<=0,'invalid_performance_fraction')
  return n
}
function count(value){
  check(Number.isInteger(value)&&value>=1&&value<=4096,'invalid_worker_count')
  return value
}
function laneCount(value){
  check(Number.isInteger(value)&&value>=1&&value<=10000000,'invalid_gpu_lane_count')
  return value
}
function quantities(x,keys){
  return Object.fromEntries(keys.map(k=>[k,scalar(x[k])]))
}
function bottleneck(a,b,an,bn){return cmp(a,b)>0?an:cmp(a,b)<0?bn:'balanced'}
function budget(time,deadline){return {deadlineSeconds:format(deadline),marginSeconds:format(sub(deadline,time)),fitsModel:cmp(time,deadline)<=0}}
function split(work,p,workers){return add(mul(work,sub(one,p)),div(mul(work,p),integer(workers)))}

function readCpu(x){
  shape(x,['instructions','cpi','frequencyHz','cores','parallelFraction','overheadCycles','memoryBytes','memoryBandwidthBytesPerSecond','deadlineSeconds'])
  return {...quantities(x,['instructions','overheadCycles','memoryBytes']),
    cpi:scalar(x.cpi,true),frequencyHz:scalar(x.frequencyHz,true),cores:count(x.cores),
    parallelFraction:fraction(x.parallelFraction),
    memoryBandwidthBytesPerSecond:scalar(x.memoryBandwidthBytesPerSecond,true),
    deadlineSeconds:scalar(x.deadlineSeconds,true)}
}
export function cpuBudget(x,steps=[]){
  const work=mul(x.instructions,x.cpi)
  const cycles=add(split(work,x.parallelFraction,x.cores),x.overheadCycles)
  const compute=div(cycles,x.frequencyHz),memory=div(x.memoryBytes,x.memoryBandwidthBytesPerSecond)
  const optimistic=max(compute,memory), noOverlap=add(compute,memory)
  steps.push({workCycles:'instructions*cpi',computeCycles:'work*(1-p+p/cores)+overheadCycles',
    timeModel:'max(computeSeconds,memorySeconds) assumes full overlap; sum assumes none'})
  return {kind:'conditional_model',workCycles:format(work),computePathCycles:format(cycles),
    deadlineCyclesPerCore:format(mul(x.deadlineSeconds,x.frequencyHz)),
    computeSeconds:format(compute),memorySeconds:format(memory),
    optimisticSeconds:format(optimistic),noOverlapSeconds:format(noOverlap),
    bottleneck:bottleneck(compute,memory,'compute','memory'),
    optimisticBudget:budget(optimistic,x.deadlineSeconds),noOverlapBudget:budget(noOverlap,x.deadlineSeconds)}
}

function readGpu(x){
  shape(x,['operations','lanes','operationsPerLaneCycle','frequencyHz','utilization','deviceBytes','memoryBandwidthBytesPerSecond','transferBytes','transferBandwidthBytesPerSecond','launchSeconds','deadlineSeconds'])
  return {...quantities(x,['operations','deviceBytes','transferBytes','launchSeconds']),
    lanes:laneCount(x.lanes),operationsPerLaneCycle:scalar(x.operationsPerLaneCycle,true),
    frequencyHz:scalar(x.frequencyHz,true),utilization:fraction(x.utilization,true),
    memoryBandwidthBytesPerSecond:scalar(x.memoryBandwidthBytesPerSecond,true),
    transferBandwidthBytesPerSecond:scalar(x.transferBandwidthBytesPerSecond,true),
    deadlineSeconds:scalar(x.deadlineSeconds,true)}
}
export function gpuBudget(x,steps=[]){
  const peak=mul(mul(integer(x.lanes),x.operationsPerLaneCycle),x.frequencyHz)
  const effective=mul(peak,x.utilization)
  const compute=div(x.operations,effective),memory=div(x.deviceBytes,x.memoryBandwidthBytesPerSecond)
  const transfer=div(x.transferBytes,x.transferBandwidthBytesPerSecond)
  const external=add(transfer,x.launchSeconds)
  const optimistic=add(max(compute,memory),external),noOverlap=add(add(compute,memory),external)
  steps.push({effectiveThroughput:'lanes*operationsPerLaneCycle*frequencyHz*utilization',
    timeModel:'launch+transfer+max(compute,memory) or launch+transfer+compute+memory'})
  return {kind:'conditional_model',peakOperationsPerSecond:format(peak),effectiveOperationsPerSecond:format(effective),
    computeEquivalentCycles:format(mul(compute,x.frequencyHz)),
    deviceMemoryEquivalentCycles:format(mul(memory,x.frequencyHz)),
    computeSeconds:format(compute),deviceMemorySeconds:format(memory),transferSeconds:format(transfer),
    launchSeconds:format(x.launchSeconds),optimisticSeconds:format(optimistic),noOverlapSeconds:format(noOverlap),
    kernelBottleneck:bottleneck(compute,memory,'compute','device_memory'),
    arithmeticIntensityOperationsPerByte:cmp(x.deviceBytes,zero)>0?format(div(x.operations,x.deviceBytes)):null,
    optimisticBudget:budget(optimistic,x.deadlineSeconds),noOverlapBudget:budget(noOverlap,x.deadlineSeconds)}
}

function readParallel(x){
  shape(x,['serialSeconds','parallelFraction','workers','overheadSeconds'])
  const workers=count(x.workers)
  return {serialSeconds:scalar(x.serialSeconds,true),parallelFraction:fraction(x.parallelFraction),
    workers,overheadSeconds:scalar(x.overheadSeconds)}
}
export function parallelSpeedup(x,steps=[]){
  const ideal=split(x.serialSeconds,x.parallelFraction,x.workers), modeled=add(ideal,x.overheadSeconds)
  const speedup=div(x.serialSeconds,modeled)
  steps.push({law:'Amdahl: T(p)=T1*(1-f+f/p)+overhead',efficiency:'speedup/workers'})
  return {kind:'conditional_model',idealSeconds:format(ideal),modeledSeconds:format(modeled),
    speedup:format(speedup),efficiency:format(div(speedup,integer(x.workers))),
    breakEvenOverheadSeconds:format(sub(x.serialSeconds,ideal)),fasterThanSerial:cmp(modeled,x.serialSeconds)<0}
}

const identifier=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,64}$/.test(x)
function names(values){
  check(Array.isArray(values)&&values.length<=512&&values.every(identifier)&&
    new Set(values).size===values.length,'invalid_task_names')
  return [...values]
}
function readSchedule(x){
  shape(x,['workers','tasks'])
  const workers=count(x.workers)
  check(Array.isArray(x.tasks)&&x.tasks.length>=1&&x.tasks.length<=512,'invalid_task_count')
  const tasks=x.tasks.map(t=>{
    shape(t,['id','duration','dependsOn','resources'])
    check(identifier(t.id),'invalid_task_id')
    const resources=names(t.resources)
    check(resources.length<=32,'too_many_task_resources')
    return {id:t.id,duration:scalar(t.duration,true),dependsOn:names(t.dependsOn),resources}
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  const ids=new Set(tasks.map(t=>t.id))
  check(ids.size===tasks.length,'duplicate_task_id')
  check(tasks.every(t=>t.dependsOn.every(id=>ids.has(id))),'unknown_task_dependency')
  return {workers,tasks}
}
export function scheduleTasks({workers,tasks},steps=[]){
  // Topological dynamic programming gives the critical path independent of scheduling.
  const finish=new Map(), pending=new Set(tasks)
  while(pending.size){
    let progress=false
    for(const t of pending){
      if(!t.dependsOn.every(id=>finish.has(id)))continue
      finish.set(t.id,add(t.dependsOn.reduce((v,id)=>max(v,finish.get(id)),zero),t.duration))
      pending.delete(t);progress=true
    }
    check(progress,'cyclic_task_dependencies')
  }
  const criticalPath=[...finish.values()].reduce(max,zero),work=sum(tasks.map(t=>t.duration))
  const resourceLoads=new Map()
  for(const t of tasks)for(const r of t.resources)resourceLoads.set(r,add(resourceLoads.get(r)??zero,t.duration))
  const resourceBound=[...resourceLoads.values()].reduce(max,zero)
  const workBound=div(work,integer(workers))
  const lower=max(max(criticalPath,workBound),resourceBound)
  const waiting=new Set(tasks),completed=new Set(),active=[],busyResources=new Set(),busyWorkers=new Set()
  const schedule=[]
  let now=zero,peak=0
  while(waiting.size||active.length){
    for(let i=active.length-1;i>=0;i--){
      const entry=active[i]
      if(cmp(entry.end,now)!==0)continue
      completed.add(entry.t.id);busyWorkers.delete(entry.worker)
      for(const r of entry.t.resources)busyResources.delete(r)
      active.splice(i,1)
    }
    for(const t of waiting){
      if(active.length>=workers)break
      if(!t.dependsOn.every(id=>completed.has(id))||t.resources.some(r=>busyResources.has(r)))continue
      let worker=0
      while(busyWorkers.has(worker))worker++
      busyWorkers.add(worker)
      for(const r of t.resources)busyResources.add(r)
      const end=add(now,t.duration)
      active.push({t,worker,end});waiting.delete(t)
      schedule.push({id:t.id,worker,start:format(now),end:format(end)})
      peak=Math.max(peak,active.length)
    }
    if(!active.length)break
    now=active.reduce((v,e)=>cmp(v,e.end)<=0?v:e.end,active[0].end)
  }
  check(completed.size===tasks.length,'incomplete_schedule')
  steps.push({algorithm:'deterministic non-preemptive list scheduling; lexicographic task id; atomic exclusive resources',
    lowerBound:'max(critical path, total work/workers, largest exclusive resource load)'})
  return {kind:'deterministic_simulation',work:format(work),criticalPath:format(criticalPath),
    workBound:format(workBound),resourceBound:format(resourceBound),lowerBound:format(lower),
    makespan:format(now),gapToLowerBound:format(sub(now,lower)),optimalityCertified:cmp(now,lower)===0,
    workerUtilization:format(div(work,mul(now,integer(workers)))),peakConcurrentTasks:peak,schedule}
}

export function registerPerformance(rules){
  rules.set('cpuBudget',['cpu_cpi_parallel_bandwidth_model',[readCpu],cpuBudget])
  rules.set('gpuBudget',['gpu_throughput_bandwidth_transfer_model',[readGpu],gpuBudget])
  rules.set('parallelSpeedup',['amdahl_with_overhead',[readParallel],parallelSpeedup])
  rules.set('scheduleTasks',['dag_exclusive_resource_list_schedule',[readSchedule],scheduleTasks])
}
