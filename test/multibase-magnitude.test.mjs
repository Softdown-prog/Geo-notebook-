import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
import {integerRoot} from '../src/roots.mjs'
import {term,opposingDifferences} from '../experiments/multibase-reference.mjs'
const run=(raw,op='multiBaseMagnitude')=>verify({version:1,op,args:[raw]})
const raw=(left,right=[],maxBits=128)=>({left,right,maxBits,maxDegree:8})
const check=cs=>{
  const p=spawnSync('python3',['experiments/check-multibase-certificate.py'],{encoding:'utf8',input:cs.map(c=>JSON.stringify(c)).join('\n')+'\n'})
  assert.equal(p.status,0,p.stderr)
  return p.stdout.trim().split('\n').map(x=>JSON.parse(x).valid)
}
test('powers and neighbors even across a huge gap',()=>{
  const a=term(1,1e12),b=term(1,0)
  for(const [args,s,k] of [[raw([a]),1,5e11],[raw([a],[b]),1,5e11-1],[raw([b],[a]),-1,5e11-1],[raw([a,b]),1,5e11]]){
    const r=run(args)
    assert.equal(r.result.sign,s)
    assert.equal(r.result.magnitude.order,k)
    assert.deepEqual(check([r.result.certificate]),[true])
  }
})
test('exact zero has no magnitude, malformed inputs remain invalid',()=>{
  const r=run(raw([term(4,999999999,4)],[term(1,999999999,1,2)]))
  assert.equal(r.result.sign,0);assert.equal(r.result.magnitude,null)
  assert.deepEqual(check([r.result.certificate]),[true])
  assert.equal(run(raw([term(1,1e12+1)])).status,'invalid')
})
test('a boundary can leave two possible orders, and increasing precision resolves it',()=>{
  const args=raw([term(99,0)],[],1),r=run(args)
  assert.deepEqual(r.result.magnitude,{lowerPower10:0,upperPower10Exclusive:2,order:null})
  assert.deepEqual(check([r.result.certificate]),[true])
  assert.equal(run({...args,maxBits:128}).result.magnitude.order,0)
  assert.equal(run(raw([term(2,0)],[term(3,0)],1)).status,'inconclusive')
})
test('v1 still accepted, v2 rejects changed exponents, order and null',()=>{
  const args=raw([term(2,999999999)],[term(1,999999999)])
  const c=run(args).result.certificate,m=c.magnitude
  const v1=run(args,'compareMultiBaseRadicalSums').result.certificate
  assert.deepEqual(check([v1,c,...[null,{...m,order:null},{...m,lowerPower10:m.order-1,order:null},
    {...m,upperPower10Exclusive:m.order+2,order:null}].map(magnitude=>({...c,magnitude}))]),[true,true,false,false,false,false])
})
test('trillion digit cancellation of order 64 and reversal',()=>{
  const a=opposingDifferences(64,999999999999)
  const r=run(a),v=run({...a,left:a.right,right:a.left})
  assert.equal(r.result.magnitude.order,-63499999999754)
  assert.deepEqual(v.result.magnitude,r.result.magnitude)
  assert.equal(v.result.sign,-1)
  assert.deepEqual(check([r.result.certificate,v.result.certificate]),[true,true])
})
test('independent direct decimal integer-root intervals enclose the same decade',()=>{
  for(const E of [399,999])for(const k of [1,2,6,7,16]){
    const args=opposingDifferences(k,E,{step:3n,offset:2n,reverse:k%2===0})
    const {magnitude,sign}=run(args).result
    const p=E*k+40,scale=10n**BigInt(2*p)
    let lo=0n,hi=0n
    for(const [rows,s] of [[args.left,sign],[args.right,-sign]])for(const t of rows){
      const c=BigInt(s)*BigInt(t.count)
      const f=integerRoot((BigInt(t.mantissa)*10n**BigInt(t.exponent)+BigInt(t.offset))*scale)
      lo+=c*f+(c<0n?c:0n);hi+=c*f+(c>0n?c:0n)
    }
    assert.ok(lo>0n)
    for(const n of [lo,hi])assert.equal(String(n).length-1-p,magnitude.order)
  }
})
