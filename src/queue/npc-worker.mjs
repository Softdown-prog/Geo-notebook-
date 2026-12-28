import {parentPort} from 'node:worker_threads'
import {verify} from '../verify.mjs'

parentPort.on('message',({id,snapshot})=>{
  try {
    const {world,npcs,maxBits}=snapshot
    parentPort.postMessage({id,results:npcs.map(npc=>verify({version:1,op:'decideNpc',args:[world,npc,maxBits]}))})
  } catch(error) {parentPort.postMessage({id,error:error.message})}
})
