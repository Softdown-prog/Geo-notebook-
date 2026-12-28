// Local admission estimate. Resource limits cover V8 heap, not native RSS.
const MiB=1024*1024
export function memoryPlan({requested,faces,motion=false,budgetMB,rssMB,availableMB,active=0}){
  const workerMB=Math.ceil(96+faces*(motion?0.010:0.006))
  const reserveMB=64
  const room=Math.max(0,Math.min(budgetMB-rssMB,availableMB)-reserveMB)
  // RSS already includes active workers. Only admit additional estimates.
  const count=rssMB>budgetMB||availableMB<reserveMB?0:Math.min(requested,active+Math.floor(room/workerMB))
  return {count,workerMB,reserveMB}
}
export function memorySample(){
  return {rssMB:Math.ceil(process.memoryUsage.rss()/MiB),
    availableMB:Math.floor(process.availableMemory()/MiB)}
}
