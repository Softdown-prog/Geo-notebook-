// Compile identical source for 17 and 20, alternate matched test order, validate with Geo Notebook.
import {availableParallelism,cpus,platform,arch} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
function run(bin,args,timeout=60000){
  const r=spawnSync(bin,args,{encoding:'utf8',timeout,maxBuffer:4*1024*1024})
  if(r.error||r.status!==0)throw new Error(String(r.error||r.stderr||'exit '+r.status))
  return r.stdout
}
function bounded(s,min,max){if(!/^[0-9]+$/.test(s)||Number(s)<min||Number(s)>max)throw Error('invalid number');return Number(s)}
const maximum=bounded(process.argv[2]??String(Math.min(8,availableParallelism())),1,16)
const trials=bounded(process.argv[3]??'5',3,15)
const workers=[]
for(let n=1;n<=maximum;n*=2)workers.push(n)
if(workers.at(-1)!==maximum)workers.push(maximum)
const cxx=process.env.CXX||'g++',directory=mkdtempSync(join(tmpdir(),'geo-concurrency-'))
const source=fileURLToPath(new URL('../native/concurrency/lab.cpp',import.meta.url))
const exe=process.platform==='win32'?'.exe':''
const configs=[
  {scenario:'spawn',baseline:'thread',candidate:'jthread',rounds:24,items:16000},
  {scenario:'fanin',baseline:'cv_latch',candidate:'latch',rounds:24,items:16000},
  {scenario:'frame',baseline:'cv_barrier',candidate:'barrier',rounds:120,items:4000},
  {scenario:'queue',baseline:'cv_queue',candidate:'semaphore',rounds:48,items:256},
  {scenario:'handoff',baseline:'cv_signal',candidate:'atomic_wait',rounds:5000,items:1},
]
try{
  const binaries={}
  for(const standard of [17,20]){
    binaries[standard]=join(directory,'lab'+standard+exe)
    run(cxx,['-std=c++'+standard,'-O2','-Wall','-Wextra','-Wpedantic','-pthread',source,'-o',binaries[standard]])
  }
  const samples=[],capacity=64
  // A discarded warm-up per variant and configuration; rotate order in each matched trial.
  for(const config of configs){
    for(const w of config.scenario==='handoff'?[1]:workers){
      const variants=[[17,config.baseline],[20,config.baseline],[20,config.candidate]]
      const invoke=([standard,mechanism])=>JSON.parse(run(binaries[standard],[config.scenario,mechanism,String(w),String(config.rounds),String(config.items),String(capacity)]))
      for(const variant of variants)invoke(variant)
      for(let trial=1;trial<=trials;trial++){
        for(let i=0;i<3;i++){
          const variant=variants[(i+trial-1)%3]
          samples.push({...invoke(variant),trial})
        }
      }
    }
  }
  const report=verify({version:1,op:'compareConcurrency',args:[{samples}]})
  if(report.status!=='verified')throw Error(report.diagnostic)
  console.log(JSON.stringify({format:'geo-concurrency-lab-v1',collectedAt:new Date().toISOString(),
    hardware:{platform:platform(),architecture:arch(),cpuModel:cpus()[0]?.model??null,
      visibleLogicalCpus:cpus().length,availableParallelism:availableParallelism(),compiler:run(cxx,['--version']).split('\n')[0]},
    settings:{workers,trials,capacity,compileFlags:['-O2','-pthread'],warmup:'one per configuration and variant, discarded',trialOrder:'rotating triples'},
    rawSamples:samples,comparison:report.result},null,2))
}finally{rmSync(directory,{recursive:true,force:true})}
