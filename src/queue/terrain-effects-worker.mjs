import {parentPort,workerData} from 'node:worker_threads'
import {verify} from '../verify.mjs'
try{parentPort.postMessage({reports:workerData.map(verify)})}
catch(e){parentPort.postMessage({error:e.message})}
