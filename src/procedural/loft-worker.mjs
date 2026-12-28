import {parentPort,workerData} from 'node:worker_threads'
import {evaluateLoft} from './batch.mjs'
try{parentPort.postMessage({results:workerData.map(evaluateLoft)})}
catch(e){parentPort.postMessage({error:e.message})}
