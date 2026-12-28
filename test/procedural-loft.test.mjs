import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {generateLoft,loftVolume,loftOBJ,radialProfile,parseLoftRecipe,encodeLoftRecipe} from '../src/procedural/loft.ts'
import {proceduralBatch} from '../src/procedural/batch.mjs'
import {verify} from '../src/verify.mjs'

const square=[[-1,-1],[1,-1],[1,1],[-1,1]]
const concave=[[0,0],[3,0],[3,1],[1,1],[1,3],[0,3]]
const layer=(z,scale=100,x=0,y=0)=>({z,scale,x,y})
const recipe=(profile=square,layers=[layer(0),layer(100)],unitsPerWorld=100)=>({version:1,unitsPerWorld,profile,layers})
function calc(op,mesh){const r=verify({version:1,op,args:[mesh]});assert.equal(r.status,'verified',r.diagnostic);return r.result}
function inspect(r,full=true){
  const mesh=generateLoft(r),volume=calc(full?'renderCheck':'meshVolume',mesh)
  assert.equal(volume.orientation,'positive');assert.equal(volume.euler,2)
  assert.equal(volume.volume,loftVolume(r))
  assert.equal(mesh.vertices.length,r.profile.length*r.layers.length)
  assert.equal(mesh.faces.length,2*mesh.vertices.length-4)
  if(full)assert.equal(volume.contacts.status,'clear')
  return volume
}
test('loft: cuboide exato, winding positivo e caps fechados',()=>{
  const r=recipe(),v=inspect(r)
  assert.equal(v.volume,'4');assert.deepEqual(v.bounds.size,['2','2','1'])
})
test('loft: normalização do contorno horário preserva o primeiro vértice',()=>{
  const r=recipe(),cw=recipe([square[0],...square.slice(1).reverse()])
  assert.deepEqual(generateLoft(r),generateLoft(cw))
})
test('loft: extrusão côncava triangulada sem preencher a reentrância',()=>{
  const v=inspect(recipe(concave));assert.equal(v.volume,'5')
})
test('loft: tronco afunilado e deslocado, volume analítico de seções',()=>{
  const r=recipe(square,[layer(0,200,20,-30),layer(300,100,200,100)])
  assert.equal(inspect(r).volume,'28')
})
test('loft: várias camadas com mudança de escala e deslocamentos',()=>{
  const r=recipe(concave,[layer(-200,150,50,-20),layer(0,50,100,20),layer(70,200,-100,200),layer(100,100,0,0)])
  inspect(r)
})
test('loft: perfil radial determinístico, quatro quadrantes e precisão inteira',()=>{
  const p=radialProfile(1000,8)
  assert.equal(p.length,32);assert.deepEqual(p[0],[1000,0]);assert.deepEqual(p[8],[0,1000])
  assert.deepEqual(p[16],[-1000,0]);assert.deepEqual(p[24],[0,-1000])
  const r=recipe(p,[layer(0,20),layer(500,10,50,-100),layer(1000,5,200,300)],1000)
  inspect(r)
})
test('loft: rejeita cruzamentos, duplicatas, colinearidade, escalas e níveis inválidos',()=>{
  for(const [r,code] of [
    [recipe([[0,0],[2,2],[0,2],[2,0]]),'loft_profile_self_intersection'],
    [recipe([[0,0],[2,0],[2,2],[0,0]]),'loft_duplicate_profile_vertex'],
    [recipe([[0,0],[1,0],[2,0],[2,2],[0,2]]),'loft_collinear_profile_corner'],
    [recipe(square,[layer(0),layer(0)]),'loft_layer_order'],
    [recipe(square,[layer(0),layer(1,0)]),'loft_integer_domain'],
    [recipe(square,[layer(0),layer(1)],3),'loft_grid_power_of_ten'],
    [recipe(radialProfile(10000,32),Array.from({length:256},(_,i)=>layer(i))),'loft_vertex_budget']
  ])assert.throws(()=>generateLoft(r),new RegExp(code))
})
test('loft: receita canônica e OBJ decimal exato sem notação científica',()=>{
  const r=recipe(square,[layer(-5,1,-7,2),layer(13,2,1,-10)],1000)
  assert.deepEqual(parseLoftRecipe(encodeLoftRecipe(r)),r)
  const obj=loftOBJ(r);assert.ok(obj.includes('v -0.008 0.001 -0.005\n'))
  assert.ok(obj.includes('f 4 2 1\n'))
  for(const text of [encodeLoftRecipe(r)+'1','GNLOFT1 1 3 2 0.5','GNLOFT1\u00a01 3 2']){
    assert.throws(()=>parseLoftRecipe(text),RangeError)
  }
})
test('loft: milhares de faces e volume verificado pelo núcleo existente',()=>{
  const r=recipe(radialProfile(10000,16),Array.from({length:80},(_,i)=>layer(i*30,100+i%9,i*5,-i*3)),10000)
  assert.equal(inspect(r,false).euler,2)
})
test('loft: workers mantêm ordem, resultados idênticos e diagnósticos por item',async()=>{
  const requests=[recipe(),recipe(concave),recipe([[0,0],[2,2],[0,2],[2,0]]),{version:0},recipe(radialProfile(1000,8))]
  const a=await proceduralBatch(requests,{workers:1}),b=await proceduralBatch(requests,{workers:4})
  assert.deepEqual(a,b)
  assert.deepEqual(b.map(x=>x.status),['generated','generated','invalid','invalid','generated'])
  const r=recipe(radialProfile(10000,32),Array.from({length:128},(_,i)=>layer(i)))
  await assert.rejects(proceduralBatch(Array(9).fill(r),{workers:2}),/loft_batch_vertex_budget/)
})
const root=fileURLToPath(new URL('..',import.meta.url))
const compiler=process.env.CXX??'g++'
const compilerAvailable=spawnSync(compiler,['--version'],{encoding:'utf8'}).status===0
test('loft: paridade C++17/TypeScript em JSON, OBJ, receita, perfis e erros',{skip:!compilerAvailable},()=>{
  const dir=mkdtempSync(join(tmpdir(),'geo-loft-test-')),exe=join(dir,'loft')
  try{
    const compiled=spawnSync(compiler,['-std=c++17','-O2','-Wall','-Wextra','-Wpedantic','-Werror',join(root,'native/procedural/loft.cpp'),join(root,'native/procedural/main.cpp'),'-o',exe],{encoding:'utf8'})
    assert.equal(compiled.status,0,compiled.stderr)
    function native(args,input=''){
      const r=spawnSync(exe,args,{input,encoding:'utf8',maxBuffer:16*1024*1024});return r
    }
    for(const r of [recipe(),recipe(concave),recipe(radialProfile(10000,16),[layer(-2,7,-50,80),layer(1000,6,10,100)],10000),
      ...Array.from({length:48},(_,i)=>recipe(i%2?concave:square,Array.from({length:2+i%7},(_,j)=>layer(j*100-200,1+(i+j)%100,j*i,-i*j*2)),1000))]){
      const input=encodeLoftRecipe(r),mesh=native([],input)
      assert.equal(mesh.status,0,mesh.stderr);assert.deepEqual(JSON.parse(mesh.stdout),generateLoft(r))
      assert.equal(native(['--obj'],input).stdout,loftOBJ(r))
      assert.equal(native(['--recipe'],input).stdout,input)
    }
    for(const m of [1,2,4,8,16,32]){
      const r=native(['--radial','10000',String(m)])
      assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),radialProfile(10000,m))
    }
    const invalid=recipe([[0,0],[2,2],[0,2],[2,0]])
    const error=native([],encodeLoftRecipe(invalid));assert.equal(error.status,2);assert.equal(error.stderr.trim(),'loft_profile_self_intersection')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
