// Reproducible native hardware collector and exact calibration report.
import {availableParallelism,cpus,platform,arch} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
const fields=['backend','workload','workers','phase','units','wallNs','cycles','instructions','referenceTicks']
function run(binary,args,timeout=120000){
  const r=spawnSync(binary,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024})
  if(r.error||r.status!==0)throw new Error(String(r.error||r.stderr||'exit '+r.status))
  return r.stdout
}
function lines(s){return s.trim().split('\n').filter(Boolean).map(JSON.parse)}
function validateChecksums(rows){
  const checksums=new Map()
  for(const s of rows){
    if(!/^[0-9]+$/.test(s.checksum))throw new Error('missing_checksum')
    const key=[s.backend,s.workload,s.units].join('/')
    if(checksums.has(key)&&checksums.get(key)!==s.checksum)throw new Error('checksum_mismatch:'+key)
    checksums.set(key,s.checksum)
  }
  return checksums.size
}
function boundedInteger(x,max){if(!/^[0-9]+$/.test(x)||Number(x)<1||Number(x)>max)throw new Error('invalid positive integer');return Number(x)}
const workers=boundedInteger(process.argv[2]??String(Math.min(16,availableParallelism())),64)
const scale=boundedInteger(process.argv[3]??'1',4)
const cxx=process.env.CXX||'g++',trials=5
const directory=mkdtempSync(join(tmpdir(),'geo-hardware-'))
const native=fileURLToPath(new URL('../native/performance/',import.meta.url))
const exe=process.platform==='win32'?'.exe':''
function compile(file,output,extra=[]){run(cxx,['-std=c++17','-O2','-pthread','-Wall','-Wextra',join(native,file),...extra,'-o',output])}
try{
  const cpuBin=join(directory,'cpu'+exe)
  compile('calibrate.cpp',cpuBin)
  const workloads=[['compute',3000000],['copy',2000000],['mutex',150000]]
  const cpuRows=workloads.flatMap(([name,n])=>lines(run(cpuBin,[name,String(n*scale),String(workers),String(trials),String(n*scale*3/2)])))
  let gpu={status:'unavailable',reason:'not_attempted'},gpuRows=[]
  try{
    const gpuBin=join(directory,'gpu'+exe)
    compile('gpu-opencl.cpp',gpuBin,process.platform==='linux'?['-ldl']:[])
    const output=lines(run(gpuBin,[String(500000*scale),String(trials),String(750000*scale)]))
    if(output[0]?.status==='device'){
      if(output.length!==1+2*(trials+3))throw new Error('gpu_sample_count')
      gpu={...output[0],status:'measured',timing:'opencl_kernel_event',physicalCyclesAvailable:false}
      gpuRows=output.slice(1)
    }else if(output.length===1&&output[0]?.status==='unavailable')gpu=output[0]
    else throw new Error('gpu_unrecognized_response')
  }catch(e){gpu={status:'failed',reason:String(e.message).slice(0,2000)};gpuRows=[]}
  const rows=[...cpuRows,...gpuRows],checksumGroups=validateChecksums(rows)
  const input={samples:rows.map(s=>Object.fromEntries(fields.map(k=>[k,s[k]])))}
  const calibration=verify({version:1,op:'calibratePerformance',args:[input]})
  if(calibration.status!=='verified')throw new Error(calibration.diagnostic)
  console.log(JSON.stringify({format:'geo-hardware-calibration-v1',collectedAt:new Date().toISOString(),
    hardware:{platform:platform(),architecture:arch(),cpuModel:cpus()[0]?.model??null,
      visibleLogicalCpus:cpus().length,availableParallelism:availableParallelism(),compiler:run(cxx,['--version']).split('\n')[0]},
    settings:{workers,scale,trials,holdoutTrials:3,holdoutSizeFactor:'3/2'},gpu,
    cpuCounterStatus:{fullCoverageSamples:cpuRows.filter(r=>r.cycles!==null).length,
      referenceTickSamples:cpuRows.filter(r=>r.referenceTicks!==null).length,
      pmuErrnos:[...new Set(cpuRows.filter(r=>r.cycles===null).map(r=>r.pmuErrno))]},
    checksumGroups,rawSamples:rows,calibration},null,2))
}finally{rmSync(directory,{recursive:true,force:true})}
