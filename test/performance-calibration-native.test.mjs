import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const cxx=process.env.CXX||'g++'
const native=fileURLToPath(new URL('../native/performance/',import.meta.url))
function command(bin,args){
  const r=spawnSync(bin,args,{encoding:'utf8',timeout:60000})
  assert.equal(r.status,0,r.stderr||String(r.error));return r.stdout
}
function nativeTest(t,file,extra,body){
  if(spawnSync(cxx,['--version']).error){t.skip('C++ compiler unavailable');return}
  const directory=mkdtempSync(join(tmpdir(),'geo-calibration-test-'))
  try{
    const bin=join(directory,'probe'+(process.platform==='win32'?'.exe':''))
    command(cxx,['-std=c++17','-O2','-pthread','-Wall','-Wextra',join(native,file),...extra,'-o',bin])
    body(bin)
  }finally{rmSync(directory,{recursive:true,force:true})}
}
const records=s=>s.trim().split('\n').map(JSON.parse)
test('native calibration preserves CPU checksums for all workloads and does not fake PMU',t=>{
  nativeTest(t,'calibrate.cpp',[],bin=>{
    for(const workload of ['compute','copy','mutex']){
      const rows=records(command(bin,[workload,'40000','2','3','60000']))
      assert.equal(rows.length,12)
      for(const phase of ['train','holdout'])assert.equal(new Set(rows.filter(r=>r.phase===phase).map(r=>r.checksum)).size,1)
      for(const row of rows){
        assert.ok(BigInt(row.wallNs)>0n)
        assert.equal(row.cycles===null,row.instructions===null)
        if(row.cycles!==null){assert.ok(BigInt(row.cycles)>0n);assert.ok(BigInt(row.instructions)>0n)}
        if(row.referenceTicks!==null)assert.ok(BigInt(row.referenceTicks)>0n)
        assert.equal(row.workload,workload)
      }
    }
    assert.equal(spawnSync(bin,['compute','0','2','3','1']).status,1)
  })
})
test('OpenCL probe reports absent runtime/platform or validated real GPU event samples',t=>{
  nativeTest(t,'gpu-opencl.cpp',process.platform==='linux'?['-ldl']:[],bin=>{
    const rows=records(command(bin,['10000','3','15000']))
    if(rows[0].status==='unavailable'){assert.equal(rows.length,1);assert.ok(rows[0].reason);return}
    assert.equal(rows[0].status,'device');assert.equal(rows.length,13)
    for(const row of rows.slice(1)){
      assert.equal(row.backend,'gpu');assert.equal(row.cycles,null)
      assert.ok(BigInt(row.wallNs)>0n);assert.ok(BigInt(row.checksum)>=0n)
    }
  })
})
