import {pathToFileURL} from 'node:url'
import {verify} from '../src/verify.mjs'
import {readPrecision} from '../src/radicals.mjs'

function combinations(n,k) {
  let count = 1n
  for (let i=1; i<=k; i++) count = count*BigInt(n+i-1)/BigInt(i)
  return count
}

function* multisets(n,k,start=1,prefix=[]) {
  if (k === 0) {
    yield prefix
    return
  }
  for (let i=start; i<=n; i++) {
    yield* multisets(n,k-1,i,[...prefix,String(i)])
  }
}

// Finite research baseline. Refuse to claim a minimum if any comparison
// failed to obtain a certificate within the selected precision budget.
export function minimumSeparation(n,k,maxBits=128) {
  if (!Number.isSafeInteger(n) || n < 2 || n > 100 ||
      !Number.isSafeInteger(k) || k < 1 || k > 4 ||
      combinations(n,k) > 2000n) {
    throw new RangeError('experiment_domain')
  }
  readPrecision(maxBits)
  let comparisons = 0, peakBits = 0
  const cmp = (a,b) => {
    const response = verify({version:1,op:'compareRadicalSums',args:[a,b,maxBits]})
    comparisons++
    peakBits = Math.max(peakBits,response.steps.at(-1)?.bits ?? 0)
    if (response.status !== 'verified') {
      throw new RangeError('experiment_unresolved_comparison')
    }
    return response.result
  }
  const all = [...multisets(n,k)].sort(cmp)
  let distinct = 1, best = null, previous = all[0]
  for (const current of all.slice(1)) {
    const order = cmp(current,previous)
    if (order < 0) throw new Error('experiment_invalid_sort')
    if (order === 0) continue
    distinct++
    // Compare current-previous against best.upper-best.lower without
    // subtracting square roots by moving negative terms to the other sum.
    if (!best || cmp([...current,...best.lower],[...best.upper,...previous]) < 0) {
      best = {upper:current,lower:previous}
    }
    previous = current
  }
  const witness = verify({version:1,op:'compareRadicalSums',args:[best.upper,best.lower,maxBits]})
  const final = witness.steps.at(-1)
  return {
    n,k,maxBits, combinations:all.length, distinct, comparisons, peakBits,
    minimum:{...best, interval:{bits:final.bits,lower:final.lower,upper:final.upper}},
    witness
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [n,k,bits='128'] = process.argv.slice(2)
  console.log(JSON.stringify(minimumSeparation(Number(n),Number(k),Number(bits)),null,2))
}
