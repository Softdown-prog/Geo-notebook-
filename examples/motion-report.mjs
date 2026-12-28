import {inspect} from '../src/queue/coordinator.mjs'
import {organic,frame} from './organic.mjs'
import {torus} from './torus.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'geo-motion-'))
const observe=()=>{
  let rss=0,active=0,heap=0
  return {onMemory:s=>{rss=Math.max(rss,s.rssMB);active=Math.max(active,s.active??0);heap=Math.max(heap,...(s.heapMB??[]))},
    summary:()=>({rssSampleMaxMB:rss,maxActiveWorkers:active,workerHeapSampleMaxMB:heap})}
}
function crossing(){
  const mesh=organic(8,8,1000,300)
  return {motion:'worldLinear',
    parts:[{name:'corpo',mesh},{name:'cauda',mesh,parent:0}],
    skeleton:{joints:[{type:'root'},{type:'slider',axis:'y',anchor:['0','0','0'],min:'-1200',max:'1200'}]},
    poses:[[frame(0,0),frame(0,-1200)],[frame(0,0),frame(0,1200)]]}
}
try{
  const job=crossing(),checkpoint=join(dir,'motion.json')
  const partial=await inspect(job,{checkpoint,maxBlocks:3,blockSize:32})
  const resumed=await inspect(job,{checkpoint,workers:2,blockSize:32})
  assert.deepEqual(resumed,await inspect(job,{workers:1,blockSize:32}))
  assert.deepEqual(resumed.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(resumed.intervals[0].decision,'reject')
  const big={parts:[{name:'toro100k',mesh:torus(250,200)}],poses:[[frame(0,0)]]}
  const monitor=observe(),start=performance.now()
  const stress=await inspect(big,{workers:2,blockSize:1024,memoryBudgetMB:1280,onMemory:monitor.onMemory})
  const stressSeconds=Math.round(performance.now()-start)/1000
  assert.equal(stress.complete,true)
  assert.equal(stress.decision,'candidate')
  const integrated=crossing()
  integrated.parts[0].mesh=big.parts[0].mesh
  integrated.skeleton.joints[1].min='-5000';integrated.skeleton.joints[1].max='5000'
  integrated.poses=[[frame(0,0),frame(0,-5000)],[frame(0,0),frame(0,5000)]]
  const meter=observe(),t=performance.now()
  const largeMotion=await inspect(integrated,{workers:2,blockSize:2048,memoryBudgetMB:2304,onMemory:meter.onMemory})
  assert.equal(largeMotion.complete,true)
  assert.deepEqual(largeMotion.poses.map(p=>p.decision),['candidate','candidate'])
  assert.equal(largeMotion.intervals[0].decision,'reject')
  console.log(JSON.stringify({integrated:{faces:integrated.parts.map(p=>p.mesh.faces.length),
    seconds:Math.round(performance.now()-t)/1000,budgetMB:2304,requestedWorkers:2,
    ...meter.summary(),result:largeMotion},motion:{pausedAt:partial.completed,identical:true,resumed},
    stress:{vertices:big.parts[0].mesh.vertices.length,faces:big.parts[0].mesh.faces.length,
      seconds:stressSeconds,requestedWorkers:2,budgetMB:1280,
      ...monitor.summary(),result:stress}},null,2))
}finally{await rm(dir,{recursive:true,force:true})}
