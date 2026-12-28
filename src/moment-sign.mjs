// Geo Notebook — Rodrigo Lopes (Softdown / Softload). See LICENSE.md.
// Experimental sign comparison via directed Taylor bounds. No external dependencies.
const MAX_TERMS = 64
const MAX_DEGREE = 32
const INPUT = /^(0|[1-9][0-9]{0,127})(?![\s\S])/
const FORMAT = 'geo-notebook-moment-certificate'

function validList(list) {
  return Array.isArray(list) && list.length <= MAX_TERMS &&
    Array.from(list).every(v => typeof v === 'string' && INPUT.test(v))
}

const invalid = diagnostic => ({status: 'invalid', result: null, diagnostic, certificate: null})

/**
 * Compare sum(sqrt(left)) - sum(sqrt(right)) for exact integer strings.
 * Degree is a work budget, not a decimal precision. A verified nonzero
 * sign has a bracket for the difference divided by sqrt(base).
 * General algebraic equalities and unresolved intervals are NOT guessed.
 */
export function compareMomentSigns(left, right, maxDegree = 12) {
  if (!validList(left) || !validList(right)) return invalid('invalid_integer_radical_list')
  if (!Number.isInteger(maxDegree) || maxDegree < 0 || maxDegree > MAX_DEGREE) {
    return invalid('invalid_degree_budget')
  }
  const args = {left: [...left], right: [...right]}
  const counts = new Map()
  for (const [list, sign] of [[left, 1n], [right, -1n]]) {
    for (const n of list) if (n !== '0') counts.set(n, (counts.get(n) ?? 0n) + sign)
  }
  const terms = [...counts].filter(([, count]) => count !== 0n)
    .map(([n, count]) => ({n: BigInt(n), count, power: 1n}))
  const finish = (certificate, diagnostic) => ({
    status: 'verified', result: certificate.sign, diagnostic, certificate
  })
  const header = {format: FORMAT, version: 1, args}
  if (!terms.length) return finish({
    ...header, method: 'cancel-identical', sign: 0
  }, 'identical_multisets_after_zero_removal')

  const base = terms.reduce((min, t) => t.n < min ? t.n : min, terms[0].n)
  const scale = 4n * base
  for (const t of terms) t.offset = t.n - base
  // Taylor coefficient at j>=1 = (-1)^(j-1)*2*Catalan(j-1)/4^j.
  // H_p = (4N)^p * the degree-p polynomial for D/sqrt(N).
  let H = terms.reduce((sum, t) => sum + t.count, 0n)
  let first = H === 0n ? null : 0
  let denominator = 1n, catalan = 1n
  for (let p = 0; p <= maxDegree; p++) {
    const j = p + 1
    const k = (j % 2 ? 2n : -2n) * catalan
    let positive = 0n, negative = 0n
    for (const t of terms) {
      t.power *= t.offset
      if (t.count > 0n) positive += t.count * t.power
      else negative -= t.count * t.power
    }
    const center = H * scale
    denominator *= scale
    // For x>=0, sqrt(1+x) lies between Taylor polynomials of
    // consecutive degrees p and p+1 (derivative sign of remainder).
    // Signed terms reverse their individual inequalities.
    const lower = center + (k > 0n ? -k * negative : k * positive)
    const upper = center + (k > 0n ? k * positive : -k * negative)
    const sign = lower > 0n ? 1 : upper < 0n ? -1 : null
    if (sign !== null) return finish({
      ...header, method: 'directed-taylor', base: String(base), degree: p,
      firstNonzeroOrder: first, lower: String(lower), upper: String(upper),
      denominator: String(denominator), sign
    }, 'strict_rational_interval')
    const moment = positive - negative
    if (first === null && moment !== 0n) first = j
    H = center + k * moment
    // C_j = C_(j-1) * 2*(2j-1)/(j+1), an exact integer recurrence.
    catalan = catalan * 2n * (2n * BigInt(j) - 1n) / BigInt(j + 1)
  }
  return {status: 'inconclusive', result: null, diagnostic: 'degree_budget_exhausted',
    certificate: null}
}
