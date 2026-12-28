import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import {opposingDifferences,fromCommon,previousDispersedCases} from './multibase-reference.mjs'
const certs=[],groups=[]
function run(raw){
  const r=verify({version:1,op:'multiBaseMagnitude',args:[raw]})
  assert.equal(r.status,'verified',r.diagnostic)
  certs.push(r.result.certificate)
  return r
}
for(const digits of [400,1000,1e6,1e9,1e10,1e12])for(const k of [6,16,32,64]){
  const start=performance.now()
  const r=run(opposingDifferences(k,digits-1))
  const ms=performance.now()-start
  const {sign,magnitude,certificate}=r.result
  assert.equal(sign,1)
  assert.ok(Number.isSafeInteger(magnitude.order))
  assert.equal(r.steps[0].finiteTerms,0)
  groups.push({digits,k,sign,magnitude,ms:+ms.toFixed(3),bytes:Buffer.byteLength(JSON.stringify(certificate)),
    thresholdChecks:r.steps[0].thresholdChecks,maxAlignmentShift:r.steps[0].maxAlignmentShift})
}
const example=certs.at(-1)
let unique=0
for(const raw of previousDispersedCases()){
  const r=run(fromCommon(raw))
  if(Number.isInteger(r.result.magnitude?.order))unique++
}
const checker=spawnSync('python3',['experiments/check-multibase-certificate.py'],{
  input:certs.map(c=>JSON.stringify(c)).join('\n')+'\n',encoding:'utf8'})
assert.equal(checker.status,0,checker.stderr)
const verdicts=checker.stdout.trim().split('\n').map(x=>JSON.parse(x))
assert.equal(verdicts.length,certs.length)
assert.ok(verdicts.every((v,i)=>v.valid&&v.sign===certs[i].sign))
const report={node:process.version,platform:process.platform,groups,replay:{cases:300,unique},accepted:verdicts.length}
const dir=new URL('../docs/matematica/dados/',import.meta.url)
writeFileSync(new URL('multibase-magnitude.json',dir),JSON.stringify(report,null,2)+'\n')
writeFileSync(new URL('multibase-magnitude-certificado.json',dir),JSON.stringify(example)+'\n')
console.log(report.replay,report.accepted,groups.at(-1))
