import {parentPort} from 'node:worker_threads'
import {runRange} from './kernel.mjs'
parentPort.on('message',({id,data})=>{
  const {kernel,inputBuffers,outputBuffers,start,end,groupSize}=data
  try{
    runRange(kernel,inputBuffers.map(b=>new Float32Array(b)),outputBuffers.map(b=>new Float32Array(b)),start,end,groupSize)
    parentPort.postMessage({id,status:'ok'})
  }catch(e){parentPort.postMessage({id,status:'error',diagnostic:e.message})}
})
parentPort.postMessage({status:'ready'})
