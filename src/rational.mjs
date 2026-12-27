/** @typedef {{n: bigint, d: bigint}} Rational */

/** @param {unknown} ok @returns {asserts ok} */
export function requireInput(ok, code = 'invalid_input') {
  if (!ok) throw new RangeError(code)
}

/** @returns {Rational} */
function reduce(n, d) {
  requireInput(d !== 0n, 'zero_denominator')
  if (d < 0n) return reduce(-n, -d)
  let a = n < 0n ? -n : n
  let b = d
  while (b) [a, b] = [b, a % b]
  return { n: n / a, d: d / a }
}

/** @param {unknown} input */
export function parse(input) {
  requireInput(typeof input === 'string' && /^-?[0-9]{1,128}(\/-?[0-9]{1,128})?$/.test(input), 'invalid_rational')
  const [n, d = '1'] = input.split('/')
  return reduce(BigInt(n), BigInt(d))
}

/** @param {Rational} a */
export const format = a => a.d === 1n ? String(a.n) : a.n + '/' + a.d
export const add = (a, b) => reduce(a.n * b.d + b.n * a.d, a.d * b.d)
export const sub = (a, b) => reduce(a.n * b.d - b.n * a.d, a.d * b.d)
export const mul = (a, b) => reduce(a.n * b.n, a.d * b.d)
export function div(a, b) {
  requireInput(b.n !== 0n, 'division_by_zero')
  return reduce(a.n * b.d, a.d * b.n)
}
export function compare(a, b) {
  const delta = a.n * b.d - b.n * a.d
  return delta === 0n ? 0 : delta < 0n ? -1 : 1
}
