import {parentPort,workerData} from 'node:worker_threads'
import {chunkBlock} from '../terrain.mjs'
try{
  const {terrain,start,end}=workerData
  parentPort.postMessage({result:chunkBlock(terrain,start,end)})
}catch(e){parentPort.postMessage({error:e.message})}
