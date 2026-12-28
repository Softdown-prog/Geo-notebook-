// Geo Notebook — Rodrigo Lopes (Softdown / Softload). See LICENSE.md.
// Compact, certified sign for weighted radicals around the common base 10^E.
// No expansion of 10^E, no root approximation, no enormous Taylor denominator.
import {requireInput} from './rational.mjs'
const check=requireInput
const FORMAT='geo-notebook-symbolic-moment-certificate'
const offsetPattern=/^(0|[1-9][0-9]{0,127})(?![\s\S])/
const countPattern=/^[1-9][0-9]{0,31}(?![\s\S])/
const abs=x=>x<0n?-x:x
const sign=x=>x>0n?1:x<0n?-1:0
const bounded=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi
const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))

function read(raw){
  check(fields(raw,['baseExponent','left','right','maxDegree']),'invalid_symbolic_moment_request')
  check(bounded(raw.baseExponent,0,1000000),'invalid_symbolic_exponent')
  check(bounded(raw.maxDegree,0,64),'invalid_symbolic_degree')
  function list(rows){
    check(Array.isArray(rows)&&rows.length<=128,'invalid_symbolic_terms')
    return Array.from(rows,r=>{
      check(fields(r,['offset','count'])&&typeof r.offset==='string'&&offsetPattern.test(r.offset)&&
        typeof r.count==='string'&&countPattern.test(r.count),'invalid_symbolic_term')
      return {offset:r.offset,count:r.count}
    })
  }
  return {baseExponent:raw.baseExponent,left:list(raw.left),right:list(raw.right),maxDegree:raw.maxDegree}
}

// Compare a*10^e with b exactly (a>0,b>=0). Only inspect the existing
// decimal strings: if lengths tie, compare the prefix then the suffix to 0.
function shiftedCompare(a,e,b){
  if(b===0n)return 1
  const x=String(a),y=String(b),length=x.length+e
  if(length!==y.length)return length>y.length?1:-1
  const prefix=y.slice(0,x.length)
  if(x!==prefix)return x>prefix?1:-1
  return /[1-9]/.test(y.slice(x.length))?-1:0
}
function strictThreshold(a,b){
  if(b===0n)return 0
  const e=Math.max(0,String(b).length-String(a).length)
  return shiftedCompare(a,e,b)>0?e:e+1
}
function floorLogRatio(n,d){
  const k=String(n).length-String(d).length
  const cmp=k>=0?-shiftedCompare(d,k,n):shiftedCompare(n,-k,d)
  return cmp<0?k-1:k
}
// Optional certified decimal orders of the ABSOLUTE difference,
// not the location of the first differing printed digit of the two sums.
function magnitudeBounds(E,k,A,lowerCorrection,upperCorrection){
  const error=abs(lowerCorrection)>abs(upperCorrection)?abs(lowerCorrection):abs(upperCorrection)
  if(shiftedCompare(4n*abs(A),E,2n*error)<0)return null
  const halfPower=E*(1-2*k),power=Math.floor(halfPower/2),odd=halfPower%2!==0
  // sqrt(10) strictly between 3 and 4 for odd half-powers (including negative ones).
  const den=2n*4n**BigInt(k),coefficient=abs(A)
  const lower=coefficient*(odd?3n:1n),upper=3n*coefficient*(odd?4n:1n)
  return {lowerPower10:power+floorLogRatio(lower,den),
    upperPower10Exclusive:power+floorLogRatio(upper,den)+1}
}

export function compareSymbolicRadicalSums(raw,steps=[]){
  const args=read(raw),counts=new Map()
  for(const [rows,s] of [[args.left,1n],[args.right,-1n]])for(const t of rows)
    counts.set(t.offset,(counts.get(t.offset)??0n)+s*BigInt(t.count))
  const terms=[...counts].filter(([,c])=>c!==0n).map(([x,c])=>({x:BigInt(x),c,power:1n}))
  const header={format:FORMAT,version:1,args}
  if(!terms.length){
    steps.push({diagnostic:'identical_weighted_offsets',activeTerms:0})
    return {sign:0,magnitude:null,certificate:{...header,method:'cancel-identical',sign:0}}
  }
  // For j>=1, binom(1/2,j) = k_j/4^j, k_j=2*(-1)^(j-1) Catalan(j-1).
  // First nonzero moment makes all earlier polynomial terms vanish.
  let catalan=1n,coefficient=1n
  for(let k=0;k<=args.maxDegree;k++){
    const moment=terms.reduce((s,t)=>s+t.c*t.power,0n)
    if(moment!==0n){
      const A=coefficient*moment
      const nextK=(k%2===0?2n:-2n)*catalan
      let positive=0n,negative=0n
      for(const t of terms){
        const weighted=t.c*t.power*t.x
        if(weighted>0n)positive+=weighted
        else negative-=weighted
      }
      const lowerCorrection=nextK>0n?-nextK*negative:nextK*positive
      const upperCorrection=nextK>0n?nextK*positive:-nextK*negative
      const s=sign(A),adverse=s>0?-lowerCorrection:upperCorrection
      const minimumExponent=strictThreshold(4n*abs(A),adverse)
      steps.push({diagnostic:args.baseExponent>=minimumExponent?'symbolic_strict_sign':'symbolic_base_too_small',
        activeTerms:terms.length,firstNonzeroOrder:k,firstNonzeroMoment:String(moment),minimumExponent,
        baseExpanded:false,rootsEvaluated:0})
      if(args.baseExponent<minimumExponent)return null
      const magnitude=magnitudeBounds(args.baseExponent,k,A,lowerCorrection,upperCorrection)
      return {sign:s,magnitude,certificate:{...header,method:'leading-moment-power-of-ten',sign:s,
        firstNonzeroOrder:k,firstNonzeroMoment:String(moment),coefficientNumerator:String(coefficient),
        centerCoefficient:String(4n*A),lowerCorrection:String(lowerCorrection),upperCorrection:String(upperCorrection),
        minimumExponent,magnitude}}
    }
    // Move from k to k+1. catalan at loop start = C_k.
    coefficient=(k%2===0?2n:-2n)*catalan
    catalan=catalan*2n*BigInt(2*k+1)/BigInt(k+2)
    for(const t of terms)t.power*=t.x
  }
  steps.push({diagnostic:'symbolic_moment_budget_exhausted',activeTerms:terms.length,maxDegree:args.maxDegree,
    baseExpanded:false,rootsEvaluated:0})
  return null
}
export function registerSymbolicMoments(rules){
  rules.set('compareSymbolicRadicalSums',['symbolic_power_of_ten_leading_moment_taylor',[x=>x],compareSymbolicRadicalSums])
}
