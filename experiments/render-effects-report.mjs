// Synthetic deterministic reference inputs; no external assets.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'
const results={}
function run(name,op,arg,summary=r=>r) {
  const request={version:1,op,args:[arg]},start=performance.now(),report=verify(request),ms=performance.now()-start
  assert.equal(report.status,'verified',report.diagnostic)
  assert.deepEqual(verify(request),report)
  results[name]={op,ms:Number(ms.toFixed(3)),result:summary(report.result)}
  return report.result
}
let seed=0x45524f53
const heights=Array.from({length:64},()=>Array.from({length:64},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return String(seed%2000-500)}))
const erosion=run('erosion','terrainErosion',{heights,talus:'3',rate:'3/4',iterations:16},({heightmap,...rest})=>({...rest,min:Math.min(...heightmap.flat().map(Number)),max:Math.max(...heightmap.flat().map(Number))}))
assert.equal(erosion.sumBefore,erosion.sumAfter)
const triangle=[['0','0','0'],['2','0','2'],['0','2','2']]
const left=run('tileLeft','mapClipTriangle',{triangle,bounds:{min:['0','0'],max:['1','2']}})
const right=run('tileRight','mapClipTriangle',{triangle,bounds:{min:['1','0'],max:['2','2']}})
assert.equal(q.format(q.add(q.parse(left.areaXY),q.parse(right.areaXY))),'2')
run('texture','textureBlend',{width:2,height:1,layers:[[['1','0','0','1'],['1','0','0','1']],[['0','0','1','0'],['0','0','1','1']]],weights:[['1/2','1/4'],['1/2','3/4']]})
const spectral=run('rayleigh','rayleighScatter',{wavelengthsNm:['450','550','650'],referenceNm:'550',referenceBeta:'1/10',cosTheta:'0',pathLength:'10'})
const ratio=q.format(q.div(q.parse(spectral.channels[0].beta),q.parse(spectral.channels[2].beta)))
const cone={apex:['0','0','0'],baseCenter:['0','0','4'],radius:'2',peakDensity:'1'}
const densities=[]
for(const z of ['1/2','3/2','5/2','7/2'])densities.push(run('cone-'+z,'vaporCone',{...cone,point:['0','0',z]}).density)
const width=128,height=64
const ibl=run('environment','imageBasedLighting',{width,height,pixels:Array.from({length:width*height},()=>[2,3,4]),normal:[0,1,0],albedo:[1,.5,0]})
const segments=densities.map(density=>({length:1,density,extinction:1,scattering:.5,visibility:1,light:[2,1,.5]}))
const ray={segments,background:[0,0,0],phase:'rayleigh',cosTheta:0}
const lit=run('shaftLit','crepuscularRay',ray)
const blocked=run('shaftBlocked','crepuscularRay',{...ray,segments:segments.map(s=>({...s,visibility:0}))})
assert.ok(lit.inScattered[0]>0);assert.deepEqual(blocked.inScattered,[0,0,0])
const report={schema:'geo-notebook-render-effects-v1',node:process.version,synthetic:true,replayEqual:true,results,checks:{terrainConserved:true,tilesArea:'2',rayleigh450Over650:ratio,environmentSolidAngleError:Math.abs(ibl.solidAngle-4*Math.PI),shaftSameTransmittance:lit.transmittance===blocked.transmittance}}
writeFileSync(new URL('../docs/render-effects-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))
