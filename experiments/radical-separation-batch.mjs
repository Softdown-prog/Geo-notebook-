import {pathToFileURL} from 'node:url'
import {integerRoot} from '../src/roots.mjs'
import {verify} from '../src/verify.mjs'
import {readPrecision} from '../src/radicals.mjs'

export function combinationCount(n,k) {
  let count=1n
  for(let i=1;i<=k;i++) count=count*BigInt(n+i-1)/BigInt(i)
  return count
}

export function* multisets(n,k,start=1,prefix=[]) {
  if(!k) { yield prefix; return }
  for(let i=start;i<=n;i++) yield* multisets(n,k-1,i,[...prefix,i])
}

// For bounded integer inputs only. The largest integer whose square
// divides value gives an exact decomposition value = factor²*base.
export function squareClass(value) {
  if(!Number.isSafeInteger(value)||value<1||value>512) throw new RangeError('square_class_domain')
  for(let factor=Number(integerRoot(BigInt(value)));factor>=1;factor--) {
    if(value%(factor*factor)===0) return {base:value/(factor*factor),factor}
  }
}

export function canonicalTerms(values, sign=1, terms=new Map()) {
  for(const value of values) {
    const {base,factor}=squareClass(value)
    const sum=(terms.get(base)??0)+sign*factor
    if(sum===0) terms.delete(base)
    else terms.set(base,sum)
  }
  return terms
}
function keyOf(values, classes) {
  const terms=new Map()
  for(const a of values) {
    const {base,factor}=classes[a]
    terms.set(base,(terms.get(base)??0)+factor)
  }
  return [...terms].sort((a,b)=>a[0]-b[0]).map(([b,c])=>b+':'+c).join(',')
}

// Calculate outward bounds with a common denominator 2^bits.
function rootBounds(n,bits) {
  const x=BigInt(n)<<BigInt(2*bits)
  const lo=integerRoot(x)
  return [lo,lo*lo===x?lo:lo+1n]
}
const cmpBig=(a,b)=>a<b?-1:a>b?1:0
const strings=values=>values.map(String)

export function minimumSeparationBatch(n,k,maxBits=128) {
  if(!Number.isSafeInteger(n)||n<2||n>512||
    !Number.isSafeInteger(k)||k<1||k>8||
    combinationCount(n,k)>400000n) throw new RangeError('batch_domain')
  readPrecision(maxBits)
  const classes=Array.from({length:n+1},(_,i)=>i?squareClass(i):null)
  let combinations=0
  const seen=new Set(), rows=[]
  for(const values of multisets(n,k)) {
    combinations++
    const key=keyOf(values,classes)
    if(seen.has(key)) continue
    seen.add(key)
    rows.push({values,lo:0n,hi:0n})
  }
  seen.clear()
  let bits=Math.min(32,maxBits), orderChecks=0
  const rounds=[]
  for(;;) {
    const bounds=Array.from({length:n+1},(_,i)=>rootBounds(i,bits))
    for(const row of rows) {
      let lo=0n,hi=0n
      for(const a of row.values) {
        lo+=bounds[a][0]
        hi+=bounds[a][1]
      }
      row.lo=lo;row.hi=hi
    }
    rows.sort((a,b)=>cmpBig(a.lo,b.lo))
    let overlaps=0
    for(let i=1;i<rows.length;i++) {
      orderChecks++
      if(rows[i-1].hi>=rows[i].lo) overlaps++
    }
    rounds.push({bits,overlaps,rootEvaluations:n+1})
    if(overlaps===0) break
    if(bits===maxBits) throw new RangeError('batch_unresolved_order')
    bits=Math.min(bits*2,maxBits)
  }
  // All rows now have strictly increasing disjoint intervals. A gap
  // between adjacent rows is enclosed by [next.lo-prev.hi,next.hi-prev.lo].
  let bestUpper=null
  for(let i=1;i<rows.length;i++) {
    const hi=rows[i].hi-rows[i-1].lo
    if(bestUpper===null||hi<bestUpper) bestUpper=hi
  }
  let best=null,candidates=0,fallbackComparisons=0,peakBits=bits
  for(let i=1;i<rows.length;i++) {
    const lo=rows[i].lo-rows[i-1].hi
    if(lo>bestUpper) continue
    candidates++
    const pair={upper:strings(rows[i].values),lower:strings(rows[i-1].values)}
    if(!best) {best=pair;continue}
    const r=verify({version:1,op:'compareRadicalSums',
      args:[[...pair.upper,...best.lower],[...best.upper,...pair.lower],maxBits]})
    fallbackComparisons++
    peakBits=Math.max(peakBits,r.steps.at(-1)?.bits??0)
    if(r.status!=='verified') throw new RangeError('batch_unresolved_gap')
    if(r.result<0) best=pair
  }
  const witness=verify({version:1,op:'compareRadicalSums',args:[best.upper,best.lower,maxBits]})
  if(witness.status!=='verified'||witness.result!==1) throw new Error('batch_invalid_witness')
  const final=witness.steps.at(-1)
  peakBits=Math.max(peakBits,final.bits)
  // Refine the selected gap directly at the requested budget for a
  // narrow measurement independent of cancellation in the comparator.
  let refinedLo=0n,refinedHi=0n
  const refinement=[]
  for(const [values,sign] of [[best.upper,1],[best.lower,-1]]) {
    for(const value of values) {
      const [lo,hi]=rootBounds(Number(value),maxBits)
      if(sign>0){refinedLo+=lo;refinedHi+=hi}
      else{refinedLo-=hi;refinedHi-=lo}
      refinement.push({radicand:value,sign,floor:String(lo),ceiling:String(hi)})
    }
  }
  if(refinedLo<=0n) throw new Error('batch_invalid_refinement')

  return {n,k,maxBits,combinations,distinct:rows.length,orderChecks,
    rounds,candidates,fallbackComparisons,peakBits,
    minimum:{...best,interval:{bits:final.bits,lower:final.lower,upper:final.upper}},
    witness,refinement:{bits:maxBits,lower:String(refinedLo),upper:String(refinedHi),terms:refinement}}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [n,k,bits='128']=process.argv.slice(2)
  const start=process.hrtime.bigint()
  const result=minimumSeparationBatch(Number(n),Number(k),Number(bits))
  const {rss,heapUsed}=process.memoryUsage()
  console.log(JSON.stringify({...result,elapsedMs:Number(process.hrtime.bigint()-start)/1e6,
    memoryAtEnd:{rssBytes:rss,heapUsedBytes:heapUsed}},null,2))
}
