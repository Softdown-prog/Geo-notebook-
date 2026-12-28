// Cache comparison reports, not guesses. The key binds ordered, exact
// radicands and precision; it is independent of the geometric world.
import {costTerms,compareCosts} from '../cost-comparison.mjs'
import {selectRadicalComparison} from '../radical-selector.mjs'
import {format} from '../rational.mjs'
import {createVerifiedCache} from './verified-cache.mjs'

export function createCostMemo({entries=0,bytes=0}={}) {
  const cache=createVerifiedCache({entries,bytes})
  return {
    compare(a,b,bits){
      if(!entries||!bytes)return compareCosts(a,b,bits)
      const left=costTerms(a),right=costTerms(b)
      const key=JSON.stringify([bits,left.map(format),right.map(format)])
      const hit=cache.get(key)
      if(hit!==null)return hit
      const result=selectRadicalComparison(left,right,bits)
      if(result.result!==null)cache.put(key,result)
      return result
    },
    stats:cache.stats
  }
}
