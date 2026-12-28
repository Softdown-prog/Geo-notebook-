import {selectRadicalComparison} from './radical-selector.mjs'
import {mul} from './rational.mjs'

export function costTerms(cost) {
  const terms=cost.radicals.slice()
  if(cost.penalty.n) terms.push(mul(cost.penalty,cost.penalty))
  return terms
}

/** Nonnegative route cost represented by sum(sqrt(radicals)) + penalty. */
export function compareCosts(a,b,maxBits) {
  return selectRadicalComparison(costTerms(a),costTerms(b),maxBits)
}
