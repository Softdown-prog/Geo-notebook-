import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const compiler=process.env.CXX||'g++'
test('C++ probe preserves checksum and distinguishes unavailable hardware counters',t=>{
  if(spawnSync(compiler,['--version']).error){t.skip('C++ compiler unavailable');return}
  const dir=mkdtempSync(join(tmpdir(),'geo-probe-'))
  try{
    const binary=join(dir,'probe')
    const source=fileURLToPath(new URL('../native/performance/probe.cpp',import.meta.url))
    const build=spawnSync(compiler,['-std=c++17','-Wall','-Wextra','-O2','-pthread',source,'-o',binary],{encoding:'utf8',timeout:60000})
    assert.equal(build.status,0,build.stderr||String(build.error))
    const run=spawnSync(binary,['100000','4'],{encoding:'utf8',timeout:30000})
    assert.equal(run.status,0,run.stderr||String(run.error))
    const rows=run.stdout.trim().split('\n').map(JSON.parse)
    assert.equal(rows.length,6)
    assert.equal(new Set(rows.map(r=>r.checksum)).size,1)
    for(const [i,row] of rows.entries()){
      assert.equal(row.workers,i%2===0?1:4)
      assert.ok(BigInt(row.wallNs)>0n)
      for(const counter of [row.cycles,row.instructions]){
        if(counter.raw===null)assert.ok(Object.hasOwn(counter,'errno')||Object.hasOwn(counter,'reason'))
        else{assert.ok(BigInt(counter.raw)>=0n);assert.ok(BigInt(counter.runningNs)>0n)}
      }
    }
    assert.equal(spawnSync(binary,['0','4'],{encoding:'utf8'}).status,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
