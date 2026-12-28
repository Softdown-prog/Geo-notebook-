import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'
const call=(op,arg)=>verify({version:1,op,args:[arg]})
const valid=(op,arg)=>{
  const r=call(op,arg);assert.equal(r.status,'verified',r.diagnostic);return r.result
}
const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol, a+' != '+b)
test('thermal erosion exact synchronous four-neighbor transfer and conservation',()=>{
  const input={heights:[['0','0','0'],['0','100','0'],['0','0','0']],talus:'0',rate:'1',iterations:1}
  const before=JSON.stringify(input),r=valid('terrainErosion',input)
  assert.deepEqual(r.heightmap,[['0','25','0'],['25','0','25'],['0','25','0']])
  assert.equal(r.sumBefore,r.sumAfter);assert.equal(r.sumBefore,'100')
  assert.equal(r.totalTransferred,'100');assert.equal(JSON.stringify(input),before)
})
test('erosion 4096 cells preserves total height and global bounds over 16 iterations',()=>{
  let seed=0x45524f53
  const grid=Array.from({length:64},()=>Array.from({length:64},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return String(seed%2000-500)}))
  const min=Math.min(...grid.flat().map(Number)),max=Math.max(...grid.flat().map(Number))
  const input={heights:grid,talus:'3',rate:'3/4',iterations:16}
  const r=valid('terrainErosion',input)
  assert.equal(r.sumBefore,r.sumAfter)
  assert.equal(r.sumAfter,String(grid.flat().reduce((a,b)=>a+BigInt(b),0n)))
  assert.ok(r.heightmap.flat().every(v=>Number(v)>=min&&Number(v)<=max))
  assert.deepEqual(valid('terrainErosion',input),r)
  const flat=valid('terrainErosion',{heights:[['2','2'],['2','2']],talus:'0',rate:'1',iterations:10})
  assert.equal(flat.converged,true);assert.equal(flat.iterations,1);assert.equal(flat.totalTransferred,'0')
})
test('triangle clip partitions adjacent tiles with exact seams and preserved Z',()=>{
  const triangle=[['0','0','0'],['2','0','2'],['0','2','2']]
  const left=valid('mapClipTriangle',{triangle,bounds:{min:['0','0'],max:['1','2']}})
  const right=valid('mapClipTriangle',{triangle,bounds:{min:['1','0'],max:['2','2']}})
  const seam=r=>r.vertices.filter(v=>v[0]==='1').map(v=>v.join(',')).sort()
  assert.equal(left.areaXY,'3/2');assert.equal(right.areaXY,'1/2')
  assert.deepEqual(seam(left),['1,0,1','1,1,2'])
  assert.deepEqual(seam(left),seam(right))
  assert.equal(q.format(q.add(q.parse(left.areaXY),q.parse(right.areaXY))),'2')
  for(const p of [...left.vertices,...right.vertices])assert.equal(q.format(q.add(q.parse(p[0]),q.parse(p[1]))),p[2])
  const reverse=valid('mapClipTriangle',{triangle:[...triangle].reverse(),bounds:{min:['0','0'],max:['1','2']}})
  assert.equal(reverse.areaXY,left.areaXY);assert.equal(reverse.winding,'cw')
  const touch=valid('mapClipTriangle',{triangle,bounds:{min:['2','0'],max:['3','2']}})
  assert.equal(touch.status,'outside');assert.equal(touch.touchOnly,true);assert.equal(touch.areaXY,'0')
})
test('linear-light texture blend is exact and avoids transparent RGB bleed',()=>{
  const raw={width:2,height:1,layers:[
    [['1','0','0','1'],['1','0','0','1']],
    [['0','0','1','0'],['0','0','1','1']]
  ],weights:[['1/2','1/4'],['1/2','3/4']]}
  const r=valid('textureBlend',raw)
  assert.deepEqual(r.pixels,[['1','0','0','1/2'],['1/4','0','3/4','1']])
  raw.layers[0][0][3]='0'
  assert.deepEqual(valid('textureBlend',raw).pixels[0],['0','0','0','0'])
})
test('Rayleigh beta ratio and symbolic phase are exact; short wavelengths scatter more',()=>{
  const raw={wavelengthsNm:['450','550','650'],referenceNm:'550',referenceBeta:'1/10',cosTheta:'0',pathLength:'10'}
  const r=valid('rayleighScatter',raw)
  assert.equal(r.channels[1].beta,'1/10');assert.equal(r.channels[1].opticalDepth,'1')
  const ratio=q.div(q.parse(r.channels[0].beta),q.parse(r.channels[2].beta))
  assert.equal(q.format(ratio),'28561/6561')
  assert.equal(r.phasePerPi,'3/16')
  assert.equal(valid('rayleighScatter',{...raw,cosTheta:'1'}).phasePerPi,'3/8')
  assert.equal(valid('rayleighScatter',{...raw,cosTheta:'-1'}).phasePerPi,'3/8')
})
test('finite cone exactly classifies apex, radial interior, boundary and exterior',()=>{
  const raw={apex:['0','0','0'],baseCenter:['0','0','4'],radius:'2',peakDensity:'1',point:['0','0','2']}
  assert.equal(valid('vaporCone',raw).density,'1/2')
  assert.equal(valid('vaporCone',{...raw,point:['1/2','0','2']}).density,'3/8')
  const side=valid('vaporCone',{...raw,point:['1','0','2']})
  assert.equal(side.inside,true);assert.equal(side.density,'0')
  assert.equal(valid('vaporCone',{...raw,point:['0','0','0']}).density,'1')
  assert.equal(valid('vaporCone',{...raw,point:['0','0','4']}).density,'0')
  assert.equal(valid('vaporCone',{...raw,point:['2','0','2']}).inside,false)
  assert.equal(valid('vaporCone',{...raw,point:['0','0','5']}).inside,false)
  // Arbitrary, non-axis-aligned cone axis.
  const rotated=valid('vaporCone',{...raw,baseCenter:['4','4','4'],point:['2','2','2']})
  assert.equal(rotated.density,'1/2')
})
test('uniform environment integrates diffuse irradiance near pi and total solid angle 4pi',()=>{
  const width=64,height=32
  const r=valid('imageBasedLighting',{width,height,pixels:Array.from({length:width*height},()=>[2,3,4]),normal:[0,1,0],albedo:[1,.5,0]})
  assert.equal(r.approximate,true)
  close(r.solidAngle,4*Math.PI,1e-10)
  close(r.irradiance[0],2*Math.PI,.02);close(r.diffuseRadiance[1],1.5,.01);assert.equal(r.diffuseRadiance[2],0)
  const dark=valid('imageBasedLighting',{width:4,height:2,pixels:Array.from({length:8},()=>[0,0,0]),normal:[1,0,0],albedo:[1,1,1]})
  assert.deepEqual(dark.irradiance,[0,0,0])
})
test('crepuscular single scattering matches homogeneous Beer-Lambert and segment subdivision',()=>{
  const s={length:2,density:.5,extinction:1,scattering:.5,visibility:1,light:[2,1,0]}
  const raw={segments:[s],background:[1,1,1],phase:'isotropic',cosTheta:0}
  const r=valid('crepuscularRay',raw)
  assert.equal(r.approximate,true);close(r.transmittance,Math.exp(-1))
  close(r.inScattered[0],(1-Math.exp(-1))/(4*Math.PI))
  const split=valid('crepuscularRay',{...raw,segments:[{...s,length:1},{...s,length:1}]})
  for(let i=0;i<3;i++)close(r.radiance[i],split.radiance[i])
  const blocked=valid('crepuscularRay',{...raw,segments:[{...s,visibility:0}]})
  close(blocked.transmittance,r.transmittance);assert.deepEqual(blocked.inScattered,[0,0,0])
  const vacuum=valid('crepuscularRay',{...raw,segments:[{...s,density:0}]})
  assert.equal(vacuum.transmittance,1);assert.deepEqual(vacuum.radiance,raw.background)
})
test('visual operation malformed and out-of-domain inputs are rejected',()=>{
  for(const [op,arg] of [
    ['terrainErosion',{heights:[['0'],['1','2']],talus:'0',rate:'1',iterations:1}],
    ['terrainErosion',{heights:[['0']],talus:'-1',rate:'1',iterations:1}],
    ['terrainErosion',{heights:[['1/2']],talus:'0',rate:'1',iterations:1}],
    ['mapClipTriangle',{triangle:[['0','0','0'],['1','0','0'],['2','0','1']],bounds:{min:['0','0'],max:['1','1']}}],
    ['textureBlend',{width:1,height:1,layers:[[['1','0','0','1']]],weights:[['1/2']]}],
    ['rayleighScatter',{wavelengthsNm:['0'],referenceNm:'550',referenceBeta:'1',cosTheta:'0',pathLength:'1'}],
    ['vaporCone',{apex:['0','0','0'],baseCenter:['0','0','0'],radius:'1',peakDensity:'1',point:['0','0','0']}],
    ['imageBasedLighting',{width:1,height:1,pixels:[[1,1,1]],normal:[0,0,0],albedo:[1,1,1]}],
    ['crepuscularRay',{segments:[{length:1,density:1,extinction:1,scattering:2,visibility:1,light:[1,1,1]}],background:[0,0,0],phase:'rayleigh',cosTheta:0}]
  ])assert.equal(call(op,arg).status,'invalid',op)
})
