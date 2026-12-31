import {parentPort,workerData} from 'node:worker_threads'
import {runRange} from './kernel.mjs'
const {kernel,inputBuffers,outputBuffers,start,end,groupSize}=workerData
try{
  runRange(kernel,inputBuffers.map(b=>new Float32Array(b)),outputBuffers.map(b=>new Float32Array(b)),start,end,groupSize)
  parentPort.postMessage({status:'ok'})
}catch(e){parentPort.postMessage({status:'error',diagnostic:e.message})}
