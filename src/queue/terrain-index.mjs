import {Worker} from 'node:worker_threads'
import {readTerrain,mergeChunkBlocks,countChunkReferences} from '../terrain.mjs'
import {requireInput as check} from '../rational.mjs'

function run(terrain,start,end){
  return new Promise((resolve,reject)=>{
    // Only the selected faces and grid metadata are cloned per worker.
    const slice={faces:terrain.faces.slice(start,end).map(f=>({p:f.p})),origin:terrain.origin,size:terrain.size}
    const w=new Worker(new URL('./terrain-worker.mjs',import.meta.url),{
      workerData:{terrain:slice,start:0,end:end-start},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:128}})
    let settled=false
    w.once('message',msg=>{
      settled=true
      if(msg.error)return reject(new RangeError(msg.error))
      // Local row IDs are remapped to the global deterministic face order.
      resolve({...msg.result,entries:msg.result.entries.map(([k,ids])=>[k,ids.map(id=>id+start)])})
    })
    w.once('error',reject)
    w.once('exit',code=>{if(!settled)reject(new Error('terrain_worker_exit_'+code))})
  })
}
// Parallel bounded batches; merging in face-range order is independent of
// scheduling/worker count. No persistent map streaming or checkpoint yet.
export async function buildTerrainIndex(raw,{workers=2,blockSize=1024}={}){
  check(Number.isSafeInteger(workers)&&workers>=1&&workers<=8&&Number.isSafeInteger(blockSize)&&blockSize>=1&&blockSize<=8192,'invalid_terrain_workers')
  const terrain=readTerrain(raw),blocks=[]
  countChunkReferences(terrain)
  let references=0
  for(let i=0;i<terrain.faces.length;i+=workers*blockSize){
    const batch=[]
    for(let j=i;j<Math.min(i+workers*blockSize,terrain.faces.length);j+=blockSize)batch.push(run(terrain,j,Math.min(j+blockSize,terrain.faces.length)))
    const results=await Promise.allSettled(batch)
    for(const r of results){
      if(r.status==='rejected')throw r.reason
      references+=r.value.references;check(references<=1000000,'chunk_reference_limit')
      blocks.push(r.value)
    }
  }
  return {terrain,index:mergeChunkBlocks(blocks)}
}
