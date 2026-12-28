import {parentPort,workerData} from 'node:worker_threads'
import {prepare,prepareMeshes,processBlock} from './pose.mjs'
import {prepareMotion,processMotion} from './motion.mjs'
import {prepareRig,deformRig} from './rig-job.mjs'

let cache,current='',rig
parentPort.on('message',task=>{
  try{
    const key=(task.motion?'motion:':'pose:')+task.pose
    if(current!==key){
      cache=null;current=''
      if(workerData.rig){
        rig??=prepareRig(workerData)
        try{cache=prepareMeshes(deformRig(rig,workerData.poses[task.pose]))}
        catch(error){
          if(!(error instanceof RangeError))throw error
          // Keep inspecting other sampled frames, but never accept this one.
          cache={invalid:error.message}
        }
      }else cache=task.motion?prepareMotion(workerData,task.pose):prepare(workerData,task.pose)
      current=key
    }
    const result=cache.invalid?{pairs:0,contacts:[],uncertain:[],partial:false,invalid:cache.invalid}:
      task.motion?processMotion(cache,task):processBlock(cache,task)
    parentPort.postMessage({result,heapMB:Math.ceil(process.memoryUsage().heapUsed/1048576)})
  }catch(e){parentPort.postMessage({error:e.message})}
})
