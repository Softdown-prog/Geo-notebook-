import {readFile} from 'node:fs/promises'
import {inspect} from '../src/queue/coordinator.mjs'
const [input,checkpoint,workers='2',max='Infinity',memory='2048']=process.argv.slice(2)
try{
  if(!input||!checkpoint)throw Error('usage: node examples/queue-check.mjs job.json checkpoint.json [workers] [maxBlocks] [memoryBudgetMB]')
  const job=JSON.parse(await readFile(input,'utf8'))
  const result=await inspect(job,{checkpoint,workers:Number(workers),maxBlocks:Number(max),memoryBudgetMB:Number(memory)})
  console.log(JSON.stringify(result))
  if(result.decision!=='candidate')process.exitCode=1
}catch(e){
  console.error(JSON.stringify({decision:'reject',diagnostic:e.message}))
  process.exitCode=2
}
