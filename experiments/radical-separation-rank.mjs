import {pathToFileURL} from 'node:url'
import {canonicalTerms} from './radical-separation-batch.mjs'
import * as q from '../src/rational.mjs'

const ceilLog2=n=>n<=1n?0n:BigInt((n-1n).toString(2).length)

function primes(limit) {
  const result=[]
  for(let i=2;i<=limit;i++) {
    if(result.every(p=>i%p!==0)) result.push(i)
  }
  return result
}

function maskFor(base,ps) {
  let mask=0n
  for(let j=0;j<ps.length;j++) if(base%ps[j]===0) mask|=1n<<BigInt(j)
  return mask
}

// Row reduction over F2 with an augmented right-hand side of 1 for
// every active square class. Inconsistency means there is no character
// simultaneously taking value -1 on every radical term.
function rankAndPairing(masks) {
  const pivots=new Map()
  let symmetric=true
  for(const mask of masks) {
    let x=mask,rhs=1
    while(x) {
      const pivot=x.toString(2).length-1, row=pivots.get(pivot)
      if(!row) {pivots.set(pivot,{x,rhs});break}
      x^=row.x;rhs^=row.rhs
    }
    if(x===0n&&rhs===1) symmetric=false
  }
  return {rank:pivots.size,symmetric}
}

export function separationBound(left,right) {
  const valid=a=>Array.isArray(a)&&a.length<=8&&Array.from(a)
    .every(x=>Number.isSafeInteger(x)&&x>=1&&x<=512)
  if(!valid(left)||!valid(right)) throw new RangeError('rank_bound_domain')
  const terms=[...canonicalTerms(right,-1,canonicalTerms(left))].sort((a,b)=>a[0]-b[0])
  if(!terms.length) return {status:'identical',rank:0,terms:[]}
  const ps=primes(Math.max(...terms.map(([base])=>base)))
  const masks=terms.map(([base])=>maskFor(base,ps))
  const {rank,symmetric}=rankAndPairing(masks)
  const degree=1n<<BigInt(rank)
  const S=terms.reduce((acc,[base,c])=>acc+BigInt(base)*BigInt(c)**2n,0n)
  const M=symmetric?degree/2n:degree
  // |alpha|² >= ((M-1)/(M*S))^(M-1), or |alpha|² >= 1 for M=1.
  // Avoid enormous exact exponents: report a conservative dyadic bound
  // and materialize the exact rational only at small degrees.
  let exponent=0n,squaredLowerBound='1'
  if(M>1n){
    const ratio=q.div({n:M-1n,d:1n},{n:M*S,d:1n})
    const ceil=(ratio.d+ratio.n-1n)/ratio.n
    exponent=((M-1n)*ceilLog2(ceil)+1n)/2n
    squaredLowerBound=M<=64n?q.format({n:ratio.n**(M-1n),d:ratio.d**(M-1n)}):null
  }
  const bits=exponent+ceilLog2(BigInt(terms.length))+1n
  const m=BigInt(new Set([...left,...right]).size)
  const maxInput=BigInt(Math.max(...left,...right))
  const priorBits=((1n<<m)-1n)*ceilLog2(BigInt(left.length+right.length)*maxInput)+
    ceilLog2(m)+1n
  return {status:'nonzero',terms:terms.map(([base,c],i)=>({base,coefficient:c,mask:String(masks[i])})),
    primes:ps,rank,degree:String(degree),signSymmetry:symmetric,normFactors:String(M),
    sumOfSquares:String(S),squaredLowerBound,
    dyadicLowerExponent:String(exponent),sufficientBits:String(bits),
    priorCoarseBits:String(priorBits)}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [a,b]=process.argv.slice(2)
  console.log(JSON.stringify(separationBound(a.split(',').map(Number),b.split(',').map(Number)),null,2))
}
