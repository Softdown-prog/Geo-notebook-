// Independent dyadic reference for the integer study. No moment arithmetic.
// Cancels equal radicands, not general square classes; can be inconclusive.
function isqrt(n) {
  if (n < 2n) return n
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) >> 1n
    if (next >= x) return x
    x = next
  }
}

export function dyadicReference(left, right, maxBits = 4096) {
  if (!Number.isInteger(maxBits) || maxBits < 1 || maxBits > 4096) throw new RangeError('invalid_bits')
  const counts = new Map()
  for (const [values, sign] of [[left, 1n], [right, -1n]]) {
    for (const raw of values) {
      const n = BigInt(raw)
      if (n > 0n) counts.set(n, (counts.get(n) ?? 0n) + sign)
    }
  }
  const terms = [...counts].filter(([,count])=>count!==0n)
  if (!terms.length) return {result:0,bits:0}
  for (let bits = Math.min(8,maxBits);; bits = Math.min(bits*2,maxBits)) {
    let lo = 0n, hi = 0n
    for (const [n,c] of terms) {
      const scaled = n << BigInt(2*bits)
      const floor = isqrt(scaled), ceil = floor*floor===scaled?floor:floor+1n
      lo += c*(c>0n?floor:ceil)
      hi += c*(c>0n?ceil:floor)
    }
    if(lo>0n || hi<0n || lo===0n&&hi===0n) return {result:lo>0n?1:hi<0n?-1:0,bits}
    if(bits===maxBits) return {result:null,bits}
  }
}
