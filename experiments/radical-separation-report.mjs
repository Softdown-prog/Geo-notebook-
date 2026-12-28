// Reproducible research fixture. Run from the repository root with Node 24.
import {minimumSeparationBatch} from './radical-separation-batch.mjs'
import {minimumSeparation} from './radical-separation.mjs'
import {findMomentPair,momentFamily} from './radical-separation-moments.mjs'
import {separationBound} from './radical-separation-rank.mjs'

function benchmark(fn) {
  const elapsed=[]
  let last
  for(let i=0;i<5;i++){
    const start=process.hrtime.bigint()
    last=fn(21,3,128)
    elapsed.push(Number(process.hrtime.bigint()-start)/1e6)
  }
  elapsed.sort((a,b)=>a-b)
  return {medianMs:elapsed[2],samplesMs:elapsed,
    verifiedComparisons: last.comparisons??last.fallbackComparisons+1,
    // The batch count includes the final witness check; orderChecks
    // counts simple interval certification rather than verifier calls.
    orderChecks:last.orderChecks??null}
}

const performance={reference:benchmark(minimumSeparation),
  batch:benchmark(minimumSeparationBatch)}
const batch=[]
for(const [n,k] of [[21,3],[512,2],[100,3],[50,4],[32,5],[22,6],[17,7],[15,8]]) {
  const start=process.hrtime.bigint()
  const result=minimumSeparationBatch(n,k,128)
  batch.push({...result,elapsedMs:Number(process.hrtime.bigint()-start)/1e6,
    memoryAtEndBytes:process.memoryUsage().rss,
    bound:separationBound(result.minimum.upper.map(Number),result.minimum.lower.map(Number))})
}
const families=[]
for(const [k,limit] of [[2,6],[3,10],[4,16],[5,25],[6,18]]) {
  const pair=findMomentPair(k,limit)
  families.push({pair,result:momentFamily(pair.left,pair.right,'1000000',256)})
}
const pair=families.at(-1).pair,largeBase='1'+'0'.repeat(60)
const nearCancellation={
  lowBudget:momentFamily(pair.left,pair.right,largeBase,128),
  crossCheck:momentFamily(pair.left,pair.right,largeBase,2048)
}
console.log(JSON.stringify({schema:'geo-notebook-radical-study-2',node:process.version,
  performance,batch,families,nearCancellation},null,2))
