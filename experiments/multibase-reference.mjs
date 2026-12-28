// Expanded integer-root reference ONLY for finite experiments, plus fixtures.
import {integerRoot} from '../src/roots.mjs'
import {finiteDifference} from './symbolic-moment-reference.mjs'
export const term=(mantissa,exponent,offset=0,count=1)=>({mantissa:String(mantissa),exponent,offset:String(offset),count:String(count)})
export function expandedMultiDyadic(raw,maxBits=32768){
  if(!Number.isSafeInteger(maxBits)||maxBits<1||maxBits>131072)throw new RangeError('reference_budget')
  const counts=new Map()
  for(const [rows,s] of [[raw.left,1n],[raw.right,-1n]])for(const r of rows){
    if(r.exponent>2000)throw new RangeError('reference_exponent_budget')
    const n=BigInt(r.mantissa)*10n**BigInt(r.exponent)+BigInt(r.offset)
    counts.set(n,(counts.get(n)??0n)+s*BigInt(r.count))
  }
  const terms=[...counts].filter(([,c])=>c!==0n)
  if(!terms.length)return {sign:0,bits:0,roots:0}
  let roots=0
  for(let bits=Math.min(8,maxBits);;bits=Math.min(bits*2,maxBits)){
    let lo=0n,hi=0n
    for(const [n,c] of terms){
      const scaled=n<<BigInt(2*bits),f=integerRoot(scaled),ceil=f*f===scaled?f:f+1n
      lo+=c*(c>0n?f:ceil);hi+=c*(c>0n?ceil:f);roots++
    }
    if(lo>0n||hi<0n||lo===0n&&hi===0n)return {sign:lo>0n?1:hi<0n?-1:0,bits,roots}
    if(bits===maxBits)return {sign:null,bits,roots}
  }
}
export function previousDispersedCases(){
  let seed=20261228
  const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  return Array.from({length:300},()=>{
    const list=()=>Array.from({length:4},()=>({offset:String(rnd()%1000),count:String(1+rnd()%5)}))
    return {baseExponent:(rnd()>>>16)%5,left:list(),right:list(),maxDegree:12}
  })
}
export function fromCommon(raw,maxBits=256){
  const list=rows=>rows.map(t=>({mantissa:'1',exponent:raw.baseExponent,...t}))
  return {left:list(raw.left),right:list(raw.right),maxDegree:raw.maxDegree,maxBits}
}
// Oppose two classical finite differences at different bases; the
// smaller base dominates (absolute kth derivative is decreasing for k>=1).
export function opposingDifferences(order,E,{gap=2,offset=0n,step=1n,mantissaA=2,mantissaB=3,reverse=false}={}){
  const A=finiteDifference(order,E,{offset,step,reverse}),B=finiteDifference(order,E-gap,{offset,step,reverse:!reverse})
  const to=(rows,e,m)=>rows.map(t=>({mantissa:String(m),exponent:e,...t}))
  return {left:[...to(A.left,E,mantissaA),...to(B.left,E-gap,mantissaB)],
    right:[...to(A.right,E,mantissaA),...to(B.right,E-gap,mantissaB)],maxDegree:order,maxBits:128}
}
