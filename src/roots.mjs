// Integer square root by descending integer Newton iterations.
// Start at a power of two above sqrt(n), determined from its bit length.
export function integerRoot(n) {
  if (n < 0n) throw new RangeError('negative_radicand')
  if (n < 2n) return n
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}
