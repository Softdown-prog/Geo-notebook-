import {parentPort,workerData} from 'node:worker_threads'
import {prepare,processBlock} from './pose.mjs'
import {prepareMotion,processMotion} from './motion.mjs'

let cache,current=''
parentPort.on('message',task=>{
  try{
    const key=(task.motion?'motion:':'pose:')+task.pose
    if(current!==key){
      cache=null;current=''
      cache=task.motion?prepareMotion(workerData,task.pose):prepare(workerData,task.pose)
      current=key
    }
    parentPort.postMessage({result:task.motion?processMotion(cache,task):processBlock(cache,task),
      heapMB:Math.ceil(process.memoryUsage().heapUsed/1048576)})
  }catch(e){parentPort.postMessage({error:e.message})}
})
