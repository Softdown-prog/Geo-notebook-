import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const cxx=process.env.CXX||'g++'
function command(bin,args){
  const r=spawnSync(bin,args,{encoding:'utf8',timeout:60000})
  assert.equal(r.status,0,r.stderr||String(r.error));return r.stdout
}
test('C++17 and C++20 compare all five mechanisms with identical serial-oracle checksums and bounded queue',t=>{
  if(spawnSync(cxx,['--version']).error){t.skip('C++ compiler unavailable');return}
  const directory=mkdtempSync(join(tmpdir(),'geo-concurrency-test-'))
  try{
    const source=fileURLToPath(new URL('../native/concurrency/lab.cpp',import.meta.url)),bins={}
    for(const standard of [17,20]){
      const bin=join(directory,'lab'+standard+(process.platform==='win32'?'.exe':''));bins[standard]=bin
      command(cxx,['-std=c++'+standard,'-O2','-Wall','-Wextra','-Wpedantic','-pthread',source,'-o',bin])
    }
    for(const [scenario,baseline,candidate] of [
      ['spawn','thread','jthread'],['fanin','cv_latch','latch'],['frame','cv_barrier','barrier'],
      ['queue','cv_queue','semaphore'],['handoff','cv_signal','atomic_wait']
    ]){
      for(const workers of scenario==='handoff'?[1]:[1,4]){
        const items=scenario==='handoff'?1:3,rounds=scenario==='handoff'?50:7
        const results=[[17,baseline],[20,baseline],[20,candidate]].map(([standard,mechanism])=>
          JSON.parse(command(bins[standard],[scenario,mechanism,String(workers),String(rounds),String(items),'1'])))
        assert.equal(new Set(results.map(r=>r.checksum)).size,1)
        for(const r of results){assert.ok(BigInt(r.wallNs)>0n);assert.equal(r.workers,workers);assert.equal(r.capacity,1)}
      }
      const r=spawnSync(bins[17],[scenario,candidate,'1','2','1','1'],{encoding:'utf8',timeout:10000})
      assert.equal(r.status,1)
    }
    assert.equal(spawnSync(bins[20],['handoff','atomic_wait','2','2','1','1']).status,1)
  }finally{rmSync(directory,{recursive:true,force:true})}
})
