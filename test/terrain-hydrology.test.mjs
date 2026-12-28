import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {terrainEffectsBatch} from '../src/queue/terrain-effects-batch.mjs'
const req=(op,raw)=>({version:1,op,args:[raw]})
const call=(op,raw)=>verify(req(op,raw))
const valid=(op,raw)=>{const r=call(op,raw);assert.equal(r.status,'verified',r.diagnostic);return r.result}
const sum=a=>a.flat().reduce((s,v)=>s+BigInt(v),0n)
const close=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} vs ${b} (tol ${t})`)
const hydro={heights:[['10','0']],bedrock:[['0','0']],water:[['8','0']],sediment:[['4','0']],rain:'0',evaporation:'0',
  flowRate:'1',capacity:'1',erosionRate:'1',depositionRate:'1',iterations:1}
const tile={seed:4253,chunkX:0,chunkY:0,size:16,baseHeight:'100',octaves:[{period:19,amplitude:'100'},{period:7,amplitude:'30'},{period:3,amplitude:'10'}],mesh:true}
const mie=(x,m=1.5,cosTheta=[-1,0,1])=>({wavelengthsNm:[500],radiusNm:x*500/(2*Math.PI),relativeIndex:m,cosTheta,numberDensity:1e9,pathLength:100})

test('sediment follows outgoing water in exact synchronous step',()=>{
  const {heights,water,sediment,flowRate}=hydro
  const before=JSON.stringify({heights,water,sediment,flowRate})
  const r=valid('sedimentTransport',{heights,water,sediment,flowRate})
  assert.deepEqual(r.water,[['4','4']]);assert.deepEqual(r.sediment,[['2','2']])
  assert.equal(r.waterMoved,'4');assert.equal(r.sedimentMoved,'2')
  assert.equal(JSON.stringify({heights,water,sediment,flowRate}),before)
})
test('apportionment prevents overdraw; sediment cannot flow without water',()=>{
  const r=valid('sedimentTransport',{heights:[['0','0','0'],['0','1000','0'],['0','0','0']],
    water:[['0','0','0'],['0','3','0'],['0','0','0']],sediment:[['1','0','0'],['0','11','0'],['0','0','0']],flowRate:'1'})
  assert.equal(r.waterMoved,'3');assert.equal(r.sedimentMoved,'11')
  assert.equal(sum(r.water),3n);assert.equal(sum(r.sediment),12n)
  assert.equal(r.sediment[0][0],'1');assert.equal(r.sediment[1][1],'0')
  assert.ok(r.sediment.flat().every(v=>BigInt(v)>=0n))
})
test('erosion converts terrain into sediment with exact balance and bedrock floor',()=>{
  const r=valid('hydraulicErosion',hydro)
  assert.deepEqual(r.heights,[['8','0']]);assert.deepEqual(r.water,[['4','4']]);assert.deepEqual(r.sediment,[['4','2']])
  assert.equal(r.balance.eroded,'2');assert.equal(r.balance.solidBefore,'14');assert.equal(r.balance.solidAfter,'14')
  const capped=valid('hydraulicErosion',{...hydro,bedrock:[['9','0']]})
  assert.equal(capped.heights[0][0],'9');assert.equal(capped.balance.eroded,'1')
})
test('rain and evaporation are explicit; dry sediment is deposited',()=>{
  const r=valid('hydraulicErosion',{...hydro,heights:[['-2']],bedrock:[['-5']],water:[['4']],sediment:[['7']],rain:'2',evaporation:'1'})
  assert.deepEqual(r.heights,[['5']]);assert.deepEqual(r.sediment,[['0']]);assert.deepEqual(r.water,[['0']])
  assert.equal(r.balance.rain,'2');assert.equal(r.balance.evaporated,'6');assert.equal(r.balance.deposited,'7')
  const idle=valid('hydraulicErosion',{...hydro,iterations:0})
  assert.deepEqual(idle.heights,hydro.heights);assert.equal(idle.balance.eroded,'0')
})
test('large procedural region remains conserved at every step, includes both erosion and deposition',()=>{
  const h=valid('terrainChunk',{...tile,size:63,mesh:false}).heights
  const zeros=h.map(row=>row.map(()=> '0')),bedrock=h.map(row=>row.map(v=>String(BigInt(v)-20n)))
  const raw={...hydro,heights:h,bedrock,water:zeros,sediment:zeros,rain:'8',evaporation:'1/8',capacity:'3/2',erosionRate:'1/2',depositionRate:'1/2',iterations:16}
  const report=call('hydraulicErosion',raw),r=report.result,b=r.balance
  assert.equal(report.status,'verified')
  assert.equal(b.solidBefore,b.solidAfter)
  assert.equal(BigInt(b.waterBefore)+BigInt(b.rain)-BigInt(b.evaporated),BigInt(b.waterAfter))
  assert.equal(sum(r.heights)+sum(r.sediment),sum(h))
  assert.ok(BigInt(b.eroded)>0n&&BigInt(b.deposited)>0n&&BigInt(b.sedimentMoved)>0n)
  assert.ok(r.heights.every((row,y)=>row.every((v,x)=>BigInt(v)>=BigInt(bedrock[y][x]))))
  assert.ok(r.water.flat().every(v=>BigInt(v)>=0n))
  for(const s of report.steps)assert.equal(s.solidTotal,b.solidBefore)
  assert.deepEqual(call('hydraulicErosion',raw),report)
})
test('chunks share exact seams at negative coordinates, irrespective of generation order',()=>{
  const A=valid('terrainChunk',{...tile,chunkX:-1,chunkY:-1}),B=valid('terrainChunk',{...tile,chunkX:0,chunkY:-1}),
    C=valid('terrainChunk',{...tile,chunkX:-1,chunkY:0}),D=valid('terrainChunk',tile)
  assert.deepEqual(A.heights.map(row=>row.at(-1)),B.heights.map(row=>row[0]))
  assert.deepEqual(A.heights.at(-1),C.heights[0])
  assert.deepEqual(B.heights.at(-1),D.heights[0])
  assert.deepEqual(C.heights.map(row=>row.at(-1)),D.heights.map(row=>row[0]))
  assert.equal(A.heights.at(-1).at(-1),D.heights[0][0])
  assert.deepEqual(valid('terrainChunk',{...tile,chunkX:-1,chunkY:-1}),A)
  assert.notDeepEqual(valid('terrainChunk',{...tile,seed:tile.seed+1}).heights,D.heights)
})
test('chunk vertex grid has consistent CCW triangles and global-coordinate samples at different sizes',()=>{
  const r=valid('terrainChunk',{...tile,size:4}),v=r.mesh.vertices
  assert.equal(v.length,25);assert.equal(r.mesh.triangles.length,32)
  for(const t of r.mesh.triangles){
    assert.ok(t.every(i=>i>=0&&i<v.length))
    const [a,b,c]=t.map(i=>v[i].map(BigInt))
    assert.equal((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),1n)
  }
  const smaller=valid('terrainChunk',{...tile,size:2,chunkX:1,chunkY:1,mesh:false})
  assert.equal(smaller.mesh,null)
  assert.deepEqual(smaller.heights,r.heights.slice(2).map(row=>row.slice(2)))
  assert.ok(r.heights.flat().every(v=>BigInt(v)>=-40n&&BigInt(v)<=240n))
})
test('Mie converges toward Rayleigh for small nonabsorbing spheres and balances scattering/extinction',()=>{
  const x=.06,m=1.5,r=valid('mieScatter',mie(x,m)).channels[0]
  const rayleigh=8/3*x**4*((m*m-1)/(m*m+2))**2
  assert.ok(Math.abs(r.scatteringEfficiency/rayleigh-1)<.002)
  close(r.scatteringEfficiency,r.extinctionEfficiency,1e-14)
  assert.ok(Math.abs(r.phaseSamples[0].phasePerSteradian/(3/(8*Math.PI))-1)<.01)
  const large=valid('mieScatter',mie(10,1.33)).channels[0]
  assert.ok(large.phaseSamples[2].phasePerSteradian>10*large.phaseSamples[0].phasePerSteradian)
  assert.ok(large.asymmetry>0)
  close(large.opticalDepth,large.betaPerMeter*100,1e-15)
})
test('Mie phase integrates to one and its first moment agrees with asymmetry',()=>{
  const n=512,mu=Array.from({length:n+1},(_,i)=>-1+2*i/n),values=[]
  let g
  for(let i=0;i<mu.length;i+=64){
    const r=valid('mieScatter',mie(8,1.5,mu.slice(i,i+64))).channels[0]
    g=r.asymmetry;values.push(...r.phaseSamples.map(p=>p.phasePerSteradian))
  }
  const integrate=weighted=>2*Math.PI*(2/n)/3*values.reduce((s,v,i)=>s+v*(weighted?mu[i]:1)*(i===0||i===n?1:i%2?4:2),0)
  close(integrate(false),1,1e-4);close(integrate(true),g,1e-4)
})
test('Mie deterministic domain sweep includes resonance and bounded tail',()=>{
  for(const m of [1.01,1.33,1.5,2.5])for(const x of [.051,.2,1,Math.PI,5,10,19.999]){
    const r=valid('mieScatter',mie(x,m)).channels[0]
    assert.ok(r.tailFraction<=1e-8&&r.scatteringEfficiency>0&&Math.abs(r.asymmetry)<=1)
    assert.ok(Math.abs(r.extinctionEfficiency/r.scatteringEfficiency-1)<1e-10)
  }
})
test('invalid dimensions, material, rate and optical domains are rejected',()=>{
  for(const [op,raw] of [
    ['hydraulicErosion',{...hydro,bedrock:[['11','0']]}],
    ['hydraulicErosion',{...hydro,rain:'-1'}],
    ['hydraulicErosion',{...hydro,evaporation:'2'}],
    ['hydraulicErosion',{...hydro,iterations:65}],
    ['sedimentTransport',{heights:[['0']],water:[['-1']],sediment:[['0']],flowRate:'1'}],
    ['sedimentTransport',{heights:[['0','1']],water:[['0']],sediment:[['0','1']],flowRate:'1'}],
    ['terrainChunk',{...tile,seed:-1}],['terrainChunk',{...tile,size:65}],
    ['terrainChunk',{...tile,octaves:[{period:0,amplitude:'4'}]}],
    ['mieScatter',mie(21)],['mieScatter',mie(.01)],['mieScatter',mie(1,1)],['mieScatter',mie(1,1.5,[2])],
    ['mieScatter',{...mie(1),numberDensity:-1}]
  ])assert.equal(call(op,raw).status,'invalid',op)
})
test('workers preserve full reports and input order for mixed jobs and invalid individual requests',async()=>{
  const input=[req('hydraulicErosion',hydro),req('terrainChunk',tile),req('mieScatter',mie(4)),
    req('sedimentTransport',{heights:hydro.heights,water:hydro.water,sediment:hydro.sediment,flowRate:'1'}),
    req('terrainChunk',{...tile,seed:-1}),req('terrainChunk',{...tile,chunkX:1})]
  const serial=await terrainEffectsBatch(input,{workers:1}),parallel=await terrainEffectsBatch(input,{workers:4})
  assert.deepEqual(serial,parallel);assert.equal(serial[4].status,'invalid')
  assert.deepEqual(serial,input.map(verify))
  await assert.rejects(terrainEffectsBatch(input,{workers:9}),/invalid_terrain_effects_workers/)
  await assert.rejects(terrainEffectsBatch([req('add',{})]),/invalid_terrain_effects_batch/)
  await assert.rejects(terrainEffectsBatch(Array.from({length:25},()=>req('terrainChunk',{...tile,size:64}))),/terrain_effects_output_budget/)
})
test('generated chunk feeds the existing exact terrain index and height query',()=>{
  const generated=valid('terrainChunk',{...tile,size:4,chunkX:-1,chunkY:1})
  const terrain={vertices:generated.mesh.vertices,faces:generated.mesh.triangles,
    origin:generated.origin.map(String),chunkSize:['4','4']}
  const point=[String(generated.origin[0]+2),String(generated.origin[1]+1)]
  const r=verify({version:1,op:'terrainAt',args:[terrain,point]})
  assert.equal(r.status,'verified',r.diagnostic)
  assert.ok(r.result.hits.length>0)
  assert.ok(r.result.hits.every(hit=>hit.point[2]===generated.heights[1][2]))
})
