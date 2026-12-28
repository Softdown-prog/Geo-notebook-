import {parentPort,workerData} from 'node:worker_threads'
import {verifyWithNpcComparator} from '../verify.mjs'
import {createCostMemo} from './cost-memo.mjs'
const memo=createCostMemo(workerData.mathCache)

parentPort.on('message',({id,snapshot})=>{
  try {
    const {world,npcs,maxBits}=snapshot
    parentPort.postMessage({id,results:npcs.map(npc=>verifyWithNpcComparator({version:1,op:'decideNpc',args:[world,npc,maxBits]},memo.compare)),mathCache:memo.stats()})
  } catch(error) {parentPort.postMessage({id,error:error.message})}
})
