// Geo Notebook / Softdown — repeatable synthetic campaigns, no external assets.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {availableParallelism,cpus} from 'node:os'
import {writeFileSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import {terrainEffectsBatch} from '../src/queue/terrain-effects-batch.mjs'
const req=(op,raw)=>({version:1,op,args:[raw]})
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const valid=(op,raw)=>{const r=verify(req(op,raw));assert.equal(r.status,'verified',r.diagnostic);return r.result}
const base={seed:62026,chunkX:0,chunkY:0,size:64,baseHeight:'1000',octaves:[{period:53,amplitude:'400'},{period:19,amplitude:'120'},{period:7,amplitude:'32'},{period:3,amplitude:'8'}],mesh:true}
const terrainJobs=Array.from({length:16},(_,i)=>req('terrainChunk',{...base,chunkX:i%4-2,chunkY:Math.floor(i/4)-2}))
function hydroFor(heights,iterations=24){
  const zeros=heights.map(row=>row.map(()=> '0')),bedrock=heights.map(row=>row.map(v=>String(BigInt(v)-150n)))
  return {heights,bedrock,water:zeros,sediment:zeros,rain:'12',evaporation:'1/8',flowRate:'3/4',capacity:'3/2',
    erosionRate:'1/2',depositionRate:'1/2',iterations}
}
const hydroJobs=Array.from({length:8},(_,i)=>req('hydraulicErosion',hydroFor(valid('terrainChunk',{...base,seed:base.seed+i,chunkX:i-4,size:63,mesh:false}).heights,32)))
const mieInput=(x,m,angles)=>({wavelengthsNm:[500],radiusNm:x*500/(2*Math.PI),relativeIndex:m,cosTheta:angles,numberDensity:1e10,pathLength:1000})
const angles=Array.from({length:64},(_,i)=>-1+2*i/63)
const mieJobs=Array.from({length:96},(_,i)=>req('mieScatter',mieInput(.06+(19.9-.06)*(i%24)/23,[1.01,1.33,1.5,2.5][Math.floor(i/24)],angles)))
const round=n=>Number(n.toFixed(3))
async function campaign(jobs){
  let signature,first
  const times={}
  for(const workers of [1,2,4]){
    const samples=[]
    for(let i=0;i<3;i++){
      const t=performance.now(),r=await terrainEffectsBatch(jobs,{workers})
      samples.push(round(performance.now()-t))
      assert.ok(r.every(v=>v.status==='verified'))
      const sig=digest(r)
      if(signature===undefined){signature=sig;first=r}
      else assert.equal(sig,signature)
    }
    times[workers]={samplesMs:samples,medianMs:[...samples].sort((a,b)=>a-b)[1]}
  }
  return {first,summary:{requests:jobs.length,verified:first.length,signature,times}}
}
const terrain=await campaign(terrainJobs)
let seams=0,sharedSamples=0,vertices=0,triangles=0
const chunks=terrain.first.map(r=>r.result)
for(let i=0;i<chunks.length;i++){
  const a=chunks[i];vertices+=a.mesh.vertices.length;triangles+=a.mesh.triangles.length
  if(i%4<3){assert.deepEqual(a.heights.map(row=>row.at(-1)),chunks[i+1].heights.map(row=>row[0]));seams++;sharedSamples+=a.width}
  if(i<12){assert.deepEqual(a.heights.at(-1),chunks[i+4].heights[0]);seams++;sharedSamples+=a.width}
}
const hydro=await campaign(hydroJobs)
const totals={}
for(const r of hydro.first){
  const b=r.result.balance
  for(const k of Object.keys(b))totals[k]=(totals[k]??0n)+BigInt(b[k])
  assert.equal(b.solidBefore,b.solidAfter)
  assert.equal(BigInt(b.waterBefore)+BigInt(b.rain)-BigInt(b.evaporated),BigInt(b.waterAfter))
}
const materialTotals=Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,String(v)]))
// Erode four adjacent chunks as ONE domain, sharing vertex samples rather
// than treating internal borders as closed walls. Slice back after solving.
const tiles=Array.from({length:4},(_,i)=>valid('terrainChunk',{...base,size:63,chunkX:i%2-1,chunkY:Math.floor(i/2)-1,mesh:false}))
const stitched=Array.from({length:127},()=>Array(127))
for(let i=0;i<4;i++)for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  const wx=(i%2)*63+x,wy=Math.floor(i/2)*63+y,value=tiles[i].heights[y][x]
  if(stitched[wy][wx]!==undefined)assert.equal(stitched[wy][wx],value)
  stitched[wy][wx]=value
}
const start=performance.now(),region=valid('hydraulicErosion',hydroFor(stitched,24)),regionMs=round(performance.now()-start)
const split=Array.from({length:4},(_,i)=>region.heights.slice(Math.floor(i/2)*63,Math.floor(i/2)*63+64).map(row=>row.slice((i%2)*63,(i%2)*63+64)))
for(const [a,b] of [[0,1],[2,3]])assert.deepEqual(split[a].map(row=>row.at(-1)),split[b].map(row=>row[0]))
for(const [a,b] of [[0,2],[1,3]])assert.deepEqual(split[a].at(-1),split[b][0])
const mie=await campaign(mieJobs)
let maxTail=0,maxEnergyResidual=0
for(const r of mie.first)for(const c of r.result.channels){
  maxTail=Math.max(maxTail,c.tailFraction)
  maxEnergyResidual=Math.max(maxEnergyResidual,Math.abs(c.extinctionEfficiency/c.scatteringEfficiency-1))
}
const mieReferenceCases=[]
for(const m of [1.01,1.1,1.33,1.5,2,2.5])for(const x of [.051,.1,.2,.5,1,2,3,5,8,12,16,19.999]){
  const input=mieInput(x,m,[-1,-.5,0,.5,.9,1])
  mieReferenceCases.push({input,result:valid('mieScatter',input).channels[0]})
}
const report={schema:'geo-notebook-terrain-hydrology-v1',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,availableParallelism:availableParallelism()},samples:3,
  terrain:{...terrain.summary,chunks:16,verticesIncludingBorders:vertices,triangles,seams,sharedSamples},
  hydrology:{...hydro.summary,cells:8*64*64,iterationsPerRegion:32,cellIterations:8*64*64*32,materialTotals},
  stitchedRegion:{width:127,height:127,cells:127*127,iterations:24,ms:regionMs,postErosionSeams:4,balance:region.balance,signature:digest(region)},
  mie:{...mie.summary,phaseSamples:96*64,maxTail,maxEnergyResidual},mieReferenceCases}
writeFileSync(new URL('../docs/terrain-hydrology-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({...report,mieReferenceCases:mieReferenceCases.length},null,2))
