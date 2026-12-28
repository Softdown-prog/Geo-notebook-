// Comparison baseline: the Geo Notebook cost selector at 4a9c326.
// Retained for research measurements only, not used by the game runtime.
import {compareRadicalSums} from '../src/radicals.mjs'
import {tryMomentComparison} from '../src/radical-moments.mjs'
import {format} from '../src/rational.mjs'
import {costTerms} from '../src/cost-comparison.mjs'

export function previousCosts(a,b,maxBits) {
  const left=costTerms(a),right=costTerms(b)
  const args=[left.map(format),right.map(format)]
  const proof=[],initialBits=Math.min(32,maxBits)
  let result=compareRadicalSums(left,right,initialBits,proof)
  if(result!==null)return {result,strategy:'radical_dyadic',args,proof}
  const moment=tryMomentComparison(left,right)
  if(moment&&moment.sign!==null)return {result:moment.sign,strategy:'radical_moments',args,proof,moment}
  if(maxBits>initialBits){
    const refined=[]
    result=compareRadicalSums(left,right,maxBits,refined)
    return {result,strategy:'radical_refined',args,proof:refined,moment}
  }
  return {result:null,strategy:'inconclusive',args,proof,moment}
}
