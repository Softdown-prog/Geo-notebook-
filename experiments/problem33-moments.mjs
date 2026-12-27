import {pathToFileURL} from 'node:url'
import * as q from '../src/rational.mjs'
import {verify} from '../src/verify.mjs'
import {readPrecision} from '../src/radicals.mjs'
import {combinationCount,multisets} from './problem33-batch.mjs'

const moments=(a,p)=>a.reduce((sum,x)=>sum+BigInt(x)**BigInt(p),0n)
const asQ=n=>({n,d:1n})
const abs=x=>x.n<0n?{n:-x.n,d:x.d}:x
function binomialHalf(p) {
  let c=asQ(1n)
  for(let j=1;j<=p;j++) c=q.mul(c,{n:1n-2n*BigInt(j-1),d:2n*BigInt(j)})
  return c
}

// First pair whose moments up to p-1 agree but moment p differs.
// This searches for a construction, not for an optimal pair.
export function findMomentPair(k,maxOffset,p=k) {
  if(!Number.isSafeInteger(k)||k<1||k>8||
     !Number.isSafeInteger(p)||p<1||p>k||
     !Number.isSafeInteger(maxOffset)||maxOffset<1||maxOffset>512||
     combinationCount(maxOffset+1,k)>400000n) throw new RangeError('moment_search_domain')
  const seen=new Map()
  let examined=0
  for(const values of multisets(maxOffset+1,k)) {
    const offsets=values.map(x=>x-1)
    examined++
    const key=Array.from({length:p-1},(_,i)=>String(moments(offsets,i+1))).join(',')
    const next=moments(offsets,p), first=seen.get(key)
    if(first&&first.next!==next) return {left:offsets,right:first.offsets,order:p,examined}
    if(!first) seen.set(key,{offsets,next})
  }
  return {left:null,right:null,order:p,examined}
}

/**
 * Taylor interval for D = sum sqrt(N+a) - sum sqrt(N+b).
 * Output lower/upper are rational multiples of sqrt(N). Classical Taylor
 * remainder uses f^(p+1) decreasing in magnitude on [N,infinity).
 */
export function momentFamily(left,right,base,maxBits=128) {
  const valid=a=>Array.isArray(a)&&a.length>=1&&a.length<=8&&
    Array.from(a).every(x=>Number.isSafeInteger(x)&&x>=0&&x<=512)
  if(!valid(left)||!valid(right)||left.length!==right.length) throw new RangeError('moment_family_domain')
  if(typeof base!=='string'||!(/^[1-9][0-9]{0,119}$/).test(base)) throw new RangeError('moment_base_domain')
  readPrecision(maxBits)
  const N=BigInt(base)
  let p=1,delta=0n
  const differences=[]
  for(;p<=left.length;p++){
    delta=moments(left,p)-moments(right,p)
    differences.push(String(delta))
    if(delta!==0n) break
  }
  if(delta===0n) return {order:null,momentDifferences:differences,status:'identical',sign:0}
  const leading=q.div(q.mul(binomialHalf(p),asQ(delta)),asQ(N**BigInt(p)))
  const remainder=q.div(q.mul(abs(binomialHalf(p+1)),
    asQ(moments(left,p+1)+moments(right,p+1))),asQ(N**BigInt(p+1)))
  const lower=q.sub(leading,remainder),upper=q.add(leading,remainder)
  const sign=lower.n>0n?1:upper.n<0n?-1:null
  // The rational multiplier representation avoids using a floating
  // approximation of sqrt(N), even for very large N.
  const radicands=a=>a.map(x=>String(N+BigInt(x)))
  const direct=verify({version:1,op:'compareRadicalSums',args:[radicands(left),radicands(right),maxBits]})
  if(sign!==null&&direct.status==='verified'&&sign!==direct.result) throw new Error('moment_certificate_disagrees')
  return {left,right,base,order:p,momentDifferences:differences,
    leadingCoefficient:q.format(q.mul(binomialHalf(p),asQ(delta))),
    lowerMultiplier:q.format(lower),upperMultiplier:q.format(upper),
    relativeRemainder:q.format(q.div(remainder,abs(leading))),
    status:sign===null?'inconclusive':'verified',sign,
    direct:{status:direct.status,result:direct.result,bits:direct.steps.at(-1)?.bits??0,
      interval:direct.steps.at(-1)?.bits?{lower:direct.steps.at(-1).lower,upper:direct.steps.at(-1).upper}:null}}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [k,maxOffset,base='1000000',bits='256',p=k]=process.argv.slice(2)
  const pair=findMomentPair(Number(k),Number(maxOffset),Number(p))
  console.log(JSON.stringify({pair,family:pair.left?momentFamily(pair.left,pair.right,base,Number(bits)):null},null,2))
}
