import {parentPort,workerData} from 'node:worker_threads'
import {prepare,processBlock} from './pose.mjs'

let cache,current=-1
parentPort.on('message',task=>{
  try{
    if(current!==task.pose){
      cache=prepare(workerData,task.pose)
      current=task.pose
    }
    parentPort.postMessage({result:processBlock(cache,task)})
  }catch(e){parentPort.postMessage({error:e.message})}
})
