import {compareRadicalSums} from './radicals.mjs'
import {tryMomentComparison} from './radical-moments.mjs'
import {format,mul} from './rational.mjs'

export function costTerms(cost) {
  const terms=cost.radicals.slice()
  if(cost.penalty.n) terms.push(mul(cost.penalty,cost.penalty))
  return terms
}

/** Nonnegative route cost represented by sum(sqrt(radicals)) + penalty. */
export function compareCosts(a,b,maxBits) {
  const left=costTerms(a),right=costTerms(b)
  const args=[left.map(format),right.map(format)]
  const proof=[]
  const initialBits=Math.min(32,maxBits)
  let result=compareRadicalSums(left,right,initialBits,proof)
  if(result!==null) return {result,strategy:'radical_dyadic',args,proof}
  const moment=tryMomentComparison(left,right)
  if(moment&&moment.sign!==null) return {result:moment.sign,strategy:'radical_moments',args,proof,moment}
  if(maxBits>initialBits) {
    const refined=[]
    result=compareRadicalSums(left,right,maxBits,refined)
    return {result,strategy:'radical_refined',args,proof:refined,moment}
  }
  return {result:null,strategy:'inconclusive',args,proof,moment}
}
