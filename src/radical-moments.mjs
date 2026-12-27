import * as q from './rational.mjs'

export const moments=(a,p)=>a.reduce((sum,x)=>sum+BigInt(x)**BigInt(p),0n)
const asQ=n=>({n,d:1n})
const abs=x=>x.n<0n?{n:-x.n,d:x.d}:x
function binomialHalf(p) {
  let c=asQ(1n)
  for(let j=1;j<=p;j++) c=q.mul(c,{n:1n-2n*BigInt(j-1),d:2n*BigInt(j)})
  return c
}

// Inputs: equal nonempty arrays of at most eight nonnegative integer
// offsets, N>0. Bounds are rational multipliers of sqrt(N).
export function momentCertificate(left,right,N) {
  let p=1,delta=0n
  const differences=[]
  for(;p<=left.length;p++){
    delta=moments(left,p)-moments(right,p)
    differences.push(String(delta))
    if(delta!==0n) break
  }
  if(delta===0n) return {order:null,momentDifferences:differences,status:'identical',sign:0}
  const coefficient=q.mul(binomialHalf(p),asQ(delta))
  const leading=q.div(coefficient,asQ(N**BigInt(p)))
  const remainder=q.div(q.mul(abs(binomialHalf(p+1)),
    asQ(moments(left,p+1)+moments(right,p+1))),asQ(N**BigInt(p+1)))
  const lower=q.sub(leading,remainder),upper=q.add(leading,remainder)
  const sign=lower.n>0n?1:upper.n<0n?-1:null
  return {order:p,momentDifferences:differences,
    leadingCoefficient:q.format(coefficient),
    lowerMultiplier:q.format(lower),upperMultiplier:q.format(upper),
    relativeRemainder:q.format(q.div(remainder,abs(leading))),
    status:sign===null?'inconclusive':'verified',sign}
}

/** Find a small integer window after cancelling common terms. */
export function tryMomentComparison(left,right) {
  const counts=new Map()
  for(const [terms,sign] of [[left,1],[right,-1]]) for(const v of terms) {
    if(!v.n) continue
    const key=q.format(v),item=counts.get(key)??{value:v,count:0}
    item.count+=sign
    counts.set(key,item)
  }
  const a=[],b=[]
  for(const {value,count} of counts.values()) {
    if(!count) continue
    if(value.d!==1n||value.n<=0n) return null
    const target=count>0?a:b
    for(let i=0;i<Math.abs(count);i++) target.push(value.n)
  }
  if(!a.length||a.length!==b.length||a.length>8) return null
  let N=a[0],max=a[0]
  for(const v of [...a,...b]) {
    if(v<N) N=v
    if(v>max) max=v
  }
  if(max-N>512n) return null
  const offsets=v=>v.map(x=>Number(x-N))
  const l=offsets(a),r=offsets(b)
  return {base:String(N),left:l,right:r,...momentCertificate(l,r,N)}
}
