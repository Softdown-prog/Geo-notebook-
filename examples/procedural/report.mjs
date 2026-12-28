import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {fixtures,campaign} from './fixtures.mjs'
import {generateLoft,loftVolume,encodeLoftRecipe,loftOBJ} from '../../src/procedural/loft.ts'
import {proceduralBatch} from '../../src/procedural/batch.mjs'
import {verify} from '../../src/verify.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url)),here=fileURLToPath(new URL('.',import.meta.url))
const seconds=t=>Math.round(performance.now()-t)/1000
function check(r,mesh,full=false){
  const v=verify({version:1,op:full?'renderCheck':'meshVolume',args:[mesh]})
  assert.equal(v.status,'verified',v.diagnostic);assert.equal(v.result.volume,loftVolume(r))
  assert.equal(v.result.orientation,'positive');assert.equal(v.result.euler,2)
  if(full)assert.equal(v.result.contacts.status,'clear')
  return v.result
}
const assets=[]
for(const [name,r] of Object.entries(fixtures)){
  const mesh=generateLoft(r),v=check(r,mesh,true),text=encodeLoftRecipe(r),obj=loftOBJ(r)
  if(process.argv.includes('--write-fixtures')){
    writeFileSync(join(here,name+'.gnloft'),text);writeFileSync(join(here,name+'.obj'),obj)
  }else{
    assert.equal(readFileSync(join(here,name+'.gnloft'),'utf8'),text)
    assert.equal(readFileSync(join(here,name+'.obj'),'utf8'),obj)
  }
  assets.push({name,vertices:mesh.vertices.length,triangles:mesh.faces.length,volume:v.volume,contacts:v.contacts.status})
}
const recipes=campaign()
let start=performance.now()
const serial=await proceduralBatch(recipes,{workers:1}),serialSeconds=seconds(start)
start=performance.now()
const parallel=await proceduralBatch(recipes,{workers:4}),parallelSeconds=seconds(start)
assert.deepEqual(serial,parallel)
let vertices=0,triangles=0
for(const [i,r] of parallel.entries()){
  assert.equal(r.status,'generated');vertices+=r.mesh.vertices.length;triangles+=r.mesh.faces.length
  if(i%6===0)check(recipes[i],r.mesh)
}
const dir=mkdtempSync(join(tmpdir(),'geo-procedural-report-')),exe=join(dir,'loft')
try{
  const cxx=process.env.CXX??'g++'
  const compile=spawnSync(cxx,['-std=c++17','-O2','-Wall','-Wextra','-Wpedantic','-Werror',join(root,'native/procedural/loft.cpp'),join(root,'native/procedural/main.cpp'),'-o',exe],{encoding:'utf8'})
  assert.equal(compile.status,0,compile.stderr)
  const version=spawnSync(cxx,['--version'],{encoding:'utf8'}).stdout.split('\n')[0]
  start=performance.now()
  for(const [i,r] of recipes.entries()){
    const native=spawnSync(exe,[],{input:encodeLoftRecipe(r),encoding:'utf8',maxBuffer:16*1024*1024})
    assert.equal(native.status,0,native.stderr)
    assert.deepEqual(JSON.parse(native.stdout),parallel[i].mesh)
  }
  const nativeSeconds=seconds(start)
  console.log(JSON.stringify({node:process.version,compiler:version,fixtures:assets,
    campaign:{recipes:recipes.length,vertices,triangles,volumeChecks:16},
    workers:{workers:4,serialSeconds,parallelSeconds,identical:true},
    native:{cases:recipes.length,cliAndComparisonSeconds:nativeSeconds,identical:true}},null,2))
}finally{rmSync(dir,{recursive:true,force:true})}
