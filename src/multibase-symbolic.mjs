// Geo Notebook — Rodrigo Lopes (Softdown / Softload). See LICENSE.md.
// Sparse, directed Taylor comparison for weighted sqrt(a*10^E + offset).
import * as q from './rational.mjs'
import {integerRoot} from './roots.mjs'
const check=q.requireInput
const FORMAT='geo-notebook-multibase-certificate'
const MAX_EXP=1000000000000
const MAX_DIGITS=12000
const MAX_SHIFT=24000
const MAX_MONOMIALS=16384
const Z={n:0n,d:1n},ONE={n:1n,d:1n}
const abs=x=>x<0n?-x:x
const sign=x=>x>0n?1:x<0n?-1:0
const neg=r=>({n:-r.n,d:r.d})
const absQ=r=>({n:abs(r.n),d:r.d})
const int=n=>({n,d:1n})
const digits=n=>String(abs(n)).length
const bounded=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b
const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const natural=/^(0|[1-9][0-9]{0,127})(?![\s\S])/
const positive=/^[1-9][0-9]{0,127}(?![\s\S])/
const multiplicity=/^[1-9][0-9]{0,31}(?![\s\S])/
class Budget extends Error{}
function guard(r){
  if(digits(r.n)>MAX_DIGITS||digits(r.d)>MAX_DIGITS)throw new Budget('multibase_coefficient_budget')
  return r
}
const add=(a,b)=>guard(q.add(a,b)),mul=(a,b)=>guard(q.mul(a,b)),div=(a,b)=>guard(q.div(a,b))
function read(raw){
  check(fields(raw,['left','right','maxDegree','maxBits']),'invalid_multibase_request')
  check(bounded(raw.maxDegree,0,64)&&bounded(raw.maxBits,1,4096),'invalid_multibase_budget')
  function list(rows){
    check(Array.isArray(rows)&&rows.length<=128,'invalid_multibase_terms')
    return Array.from(rows,r=>{
      check(fields(r,['mantissa','exponent','offset','count'])&&typeof r.mantissa==='string'&&positive.test(r.mantissa)&&
        bounded(r.exponent,0,MAX_EXP)&&typeof r.offset==='string'&&natural.test(r.offset)&&
        typeof r.count==='string'&&multiplicity.test(r.count),'invalid_multibase_term')
      return {mantissa:r.mantissa,exponent:r.exponent,offset:r.offset,count:r.count}
    })
  }
  return {left:list(raw.left),right:list(raw.right),maxDegree:raw.maxDegree,maxBits:raw.maxBits}
}
function shiftedCompare(a,e,b){
  if(b===0n)return 1
  const x=String(a),y=String(b),n=x.length+e
  if(n!==y.length)return n>y.length?1:-1
  const p=y.slice(0,x.length)
  if(x!==p)return x>p?1:-1
  return /[1-9]/.test(y.slice(x.length))?-1:0
}
function power10(e){
  if(e>MAX_SHIFT)throw new Budget('multibase_shift_budget')
  return 10n**BigInt(e)
}
function logRatio(r){
  const k=digits(r.n)-digits(r.d)
  const cmp=k>=0?-shiftedCompare(r.d,k,r.n):shiftedCompare(r.n,-k,r.d)
  return cmp<0?k-1:k
}
function normalizeRatio(o,a,E){
  const ratio=div(int(o),int(a)),k=logRatio(ratio)
  const value=k>=0?div(ratio,int(power10(k))):mul(ratio,int(power10(-k)))
  return {value,exponent:k-E}
}
function put(poly,e,r){
  if(!r.n)return
  const next=add(poly.get(e)??Z,r)
  if(next.n)poly.set(e,next);else poly.delete(e)
  if(poly.size>MAX_MONOMIALS)throw new Budget('multibase_sparse_budget')
}
// Exact sign of a sparse signed rational decimal polynomial. A huge gap
// is never filled: compare the leading scaled magnitude to a bound for
// all remaining coefficients at the next exponent.
function sparseSign(poly,metrics,hint){
  const rows=[...poly].filter(([,r])=>r.n).sort((a,b)=>b[0]-a[0])
  if(!rows.length)return 0
  if(!hint&&rows.every(([,r])=>r.n>0n))return 1
  if(!hint&&rows.every(([,r])=>r.n<0n))return -1
  let tail=Z
  for(const [,r] of rows)tail=add(tail,absQ(r))
  let [at,acc]=rows[0]
  tail=add(tail,neg(absQ(acc)))
  for(let i=1;i<rows.length;i++){
    const [e,r]=rows[i],gap=at-e
    if(acc.n){
      const cmp=shiftedCompare(abs(acc.n)*tail.d,gap,tail.n*acc.d)
      if(cmp>0){
        if(hint)hint.order=at+logRatio(absQ(acc))
        metrics.dominanceProofs++;return sign(acc.n)
      }
      metrics.maxAlignmentShift=Math.max(metrics.maxAlignmentShift,gap)
      acc=add(mul(acc,int(power10(gap))),r)
    }else acc=r
    at=e
    tail=add(tail,neg(absQ(r)))
  }
  if(hint&&acc.n)hint.order=at+logRatio(absQ(acc))
  return sign(acc.n)
}
function putClass(poly,rep,e,r){
  if(!r.n)return
  let p=poly.get(rep)
  if(!p){p=new Map();poly.set(rep,p)}
  put(p,e,r)
  if(!p.size)poly.delete(rep)
}
const cloneClasses=p=>new Map([...p].map(([r,m])=>[r,new Map(m)]))
function addScaled(target,rep,amplitude,coeff,shift){
  for(const [e,r] of amplitude)putClass(target,rep,e+shift,mul(r,coeff))
}
function countTerms(p){
  let n=0;for(const m of p.values())n+=m.size
  if(n>MAX_MONOMIALS)throw new Budget('multibase_sparse_budget')
  return n
}
function root(n,metrics){metrics.smallRootCalls++;return integerRoot(n)}
function classify(values,metrics){
  const reps=[1n],answer=new Map()
  for(const n of [...new Set(values)].sort((a,b)=>a<b?-1:a>b?1:0)){
    for(const rep of reps){
      const product=n*rep,v=root(product,metrics)
      if(v*v===product){answer.set(n,{rep,scale:div(int(v),int(rep))});break}
    }
    if(!answer.has(n)){reps.push(n);answer.set(n,{rep:n,scale:ONE})}
  }
  return answer
}
function prepare(args,metrics){
  const raw=[]
  for(const [rows,s] of [[args.left,1n],[args.right,-1n]])for(const r of rows){
    const a=BigInt(r.mantissa),o=BigInt(r.offset),E=r.exponent,c=s*BigInt(r.count)
    // The direct branch materializes only small radicands. An input with
    // a huge decimal exponent never enters power10 here.
    if(r.mantissa.length+E<=256){
      const n=a*power10(E)+o
      raw.push({radicand:n,c,shift:0,ratio:null})
      metrics.finiteTerms++
    }else{
      const radicand=a*(E%2?10n:1n),shift=Math.floor(E/2)
      raw.push({radicand,c,shift,ratio:o?normalizeRatio(o,a,E):null})
      metrics.symbolicTerms++
    }
  }
  const classes=classify(raw.map(t=>t.radicand),metrics),exact=new Map(),groups=new Map()
  for(const t of raw){
    const {rep,scale}=classes.get(t.radicand),weight=mul(int(t.c),scale)
    if(!t.ratio){putClass(exact,rep,t.shift,weight);continue}
    const {value,exponent}=t.ratio,key=String(rep)+'|'+q.format(value)+'|'+exponent
    let g=groups.get(key)
    if(!g){g={rep,ratio:value,exponent,amplitude:new Map()};groups.set(key,g)}
    put(g.amplitude,t.shift,weight)
  }
  // Cancel across distinct bases when their relative offset and radical
  // class are identical, e.g. sqrt(4N+4) == 2sqrt(N+1).
  const active=[]
  for(const g of groups.values()){
    const s=sparseSign(g.amplitude,metrics)
    if(s)active.push({...g,sign:s})
    else metrics.cancelledGroups++
  }
  return {exact,groups:active}
}
function intervals(prepared,degree){
  const center=cloneClasses(prepared.exact),corrections=[]
  for(const g of prepared.groups){
    let coeff=ONE
    for(let j=0;j<=degree;j++){
      addScaled(center,g.rep,g.amplitude,coeff,j*g.exponent)
      // binom(1/2,j+1) / binom(1/2,j) = (1-2j)/(2(j+1)).
      coeff=mul(mul(coeff,g.ratio),div(int(BigInt(1-2*j)),int(BigInt(2*(j+1)))))
    }
    corrections.push({g,coeff,shift:(degree+1)*g.exponent})
  }
  const lower=cloneClasses(center),upper=cloneClasses(center)
  for(const {g,coeff,shift} of corrections){
    const target=g.sign*sign(coeff.n)>0?upper:lower
    addScaled(target,g.rep,g.amplitude,coeff,shift)
  }
  countTerms(lower);countTerms(upper)
  return {lower,upper}
}
function rootBounds(rep,bits,cache,metrics){
  if(cache.has(rep))return cache.get(rep)
  const scaled=rep<<BigInt(2*bits),f=root(scaled,metrics),d=1n<<BigInt(bits)
  const range=[div(int(f),int(d)),div(int(f*f===scaled?f:f+1n),int(d))]
  cache.set(rep,range)
  return range
}
// Return the sign of a certified lower/upper rational surrogate, or
// exact sign if all remaining square-class polynomials have one sign.
function boundSign(poly,upper,bits,cache,metrics,endpoint){
  const active=[]
  for(const [rep,p] of poly){
    const s=sparseSign(p,metrics)
    if(s)active.push({rep,p,s})
  }
  if(!active.length)return 0
  if(!endpoint&&active.every(t=>t.s>0))return 1
  if(!endpoint&&active.every(t=>t.s<0))return -1
  const total=endpoint??new Map()
  for(const {rep,p,s} of active){
    const [lo,hi]=rootBounds(rep,bits,cache,metrics),r=upper===(s>0)?hi:lo
    for(const [e,c] of p)put(total,e,mul(c,r))
  }
  return sparseSign(total,metrics)
}
function degrees(max){
  const out=[0]
  for(let p=1;p<=max;p*=2)out.push(p)
  if(out.at(-1)!==max)out.push(max)
  return out
}
// Find floor(log10(abs(endpoint))) by exact sparse comparisons.
// The surviving leading coefficient gives a starting guess, never the proof.
// Exponential bracketing also handles near-total cancellation.
function decade(endpoint,s,metrics){
  const hint={}
  sparseSign(endpoint,metrics,hint)
  const guess=hint.order
  function atLeast(e){
    metrics.thresholdChecks++
    const delta=new Map(endpoint)
    put(delta,e,int(BigInt(-s)))
    return s*sparseSign(delta,metrics)>=0
  }
  let lo=guess,hi=guess+1
  for(let stride=1;!atLeast(lo);stride*=2){
    hi=lo;lo-=stride
    if(!Number.isSafeInteger(lo))throw new Budget('multibase_order_budget')
  }
  for(let stride=1;atLeast(hi);stride*=2){
    lo=hi;hi+=stride
    if(!Number.isSafeInteger(hi))throw new Budget('multibase_order_budget')
  }
  while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2)
    if(atLeast(mid))lo=mid
    else hi=mid
  }
  return lo
}
export function compareMultiBaseRadicalSums(raw,steps=[]){
  return solve(raw,steps,false)
}
function solve(raw,steps,wantMagnitude){
  const args=read(raw),metrics={finiteTerms:0,symbolicTerms:0,cancelledGroups:0,smallRootCalls:0,dominanceProofs:0,maxAlignmentShift:0,
    giganticBaseExpanded:false}
  let best=null
  if(wantMagnitude)metrics.thresholdChecks=0
  try{
    const prepared=prepare(args,metrics),attempts=[],cache=new Map()
    for(const degree of prepared.groups.length?degrees(args.maxDegree):[0]){
      const {lower,upper}=intervals(prepared,degree)
      const low=wantMagnitude?new Map():null,high=wantMagnitude?new Map():null
      const L=boundSign(lower,false,args.maxBits,cache,metrics,low)
      const U=boundSign(upper,true,args.maxBits,cache,metrics,high)
      attempts.push({degree,lowerBoundSign:L,upperBoundSign:U})
      const s=L>0?1:U<0?-1:L===0&&U===0?0:null
      if(s!==null&&wantMagnitude){
        let magnitude=null
        if(s!==0){
          const a=decade(s>0?low:high,s,metrics)
          const b=decade(s>0?high:low,s,metrics)
          if(b<a)throw new Error('inverted_magnitude_bounds')
          magnitude={lowerPower10:a,upperPower10Exclusive:b+1,order:a===b?a:null}
        }
        const certificate={format:FORMAT,version:2,args,method:'sparse-directed-taylor',degree,
          sign:s,lowerBoundSign:L,upperBoundSign:U,magnitude}
        if(!best||!magnitude||magnitude.upperPower10Exclusive-magnitude.lowerPower10<
            best.magnitude.upperPower10Exclusive-best.magnitude.lowerPower10)
          best={sign:s,magnitude,certificate}
        if(!magnitude||magnitude.order!==null)break
        continue
      }
      if(s!==null){
        steps.push({...metrics,activeGroups:prepared.groups.length,attempts,diagnostic:'multibase_certified'})
        return {sign:s,certificate:{format:FORMAT,version:1,args,method:'sparse-directed-taylor',degree,sign:s,lowerBoundSign:L,upperBoundSign:U}}
      }
    }
    if(best){
      steps.push({...metrics,activeGroups:prepared.groups.length,attempts,diagnostic:'multibase_magnitude_certified'})
      return best
    }
    steps.push({...metrics,activeGroups:prepared.groups.length,attempts,diagnostic:prepared.groups.length?'multibase_bounds_overlap':'multibase_root_precision_exhausted'})
    return null
  }catch(e){
    if(!(e instanceof Budget))throw e
    steps.push({...metrics,diagnostic:e.message})
    return best
  }
}
export function registerMultiBaseMoments(rules){
  rules.set('multiBaseMagnitude',['sparse_decimal_magnitude',[x=>x],(raw,steps)=>solve(raw,steps,true)])
  rules.set('compareMultiBaseRadicalSums',['sparse_multibase_directed_taylor',[x=>x],compareMultiBaseRadicalSums])
}
