import * as q from './rational.mjs'
import {sqrtInterval} from './radicals.mjs'

/**
 * Medida numérica de ângulo com certificado, sem ponto flutuante.
 *
 * A op `angle` do núcleo só classifica (sinal do produto escalar). Esta
 * camada mede: devolve intervalos racionais [lower, upper] que contêm o
 * valor verdadeiro do ângulo, em radianos e em graus, com largura
 * <= 2^-bits para o orçamento de precisão pedido (leitor readPrecision,
 * 1..4096 bits). Nenhum float é produzido nem apresentado como exato:
 * os extremos são frações exatas e o refinamento é sempre possível
 * pedindo mais bits.
 *
 * Construção (só aritmética racional e a raiz inteira do núcleo):
 * - atan(t) para 0 <= t <= 1/4 pela série alternada de Taylor: somas
 *   parciais consecutivas enquadram o valor e a largura é o primeiro
 *   termo omitido.
 * - atan(t) para t <= 1 por redução de meio-ângulo
 *   atan(t) = 2*atan(t / (1 + sqrt(1 + t^2))), com a raiz enquadrada
 *   por sqrtInterval (malha diádica certificada de radicals.mjs).
 * - atan(t) para t > 1 por atan(t) = pi/2 - atan(1/t).
 * - pi pela fórmula de Machin, 16*atan(1/5) - 4*atan(1/239), com as
 *   mesmas séries certificadas.
 * - O ângulo ABC (vértice B) é atan2(|cross|, dot): quadrante decidido
 *   pelos sinais exatos de dot e cross; casos degenerados de cross = 0
 *   são exatos (0, ou o intervalo de pi quando o ângulo é raso).
 */

const zero = {n:0n, d:1n}
const one = {n:1n, d:1n}
const two = {n:2n, d:1n}
const rat = (n, d) => q.mul({n, d:1n}, {n:1n, d})
const absolute = x => x.n < 0n ? q.sub(zero, x) : x
const dot = (u, v) => q.add(q.mul(u[0], v[0]), q.mul(u[1], v[1]))

// Dyadic grid rounding, outward: keeps every series value on the
// grid 2^-K so numerators stay O(K) bits even for large epsBits,
// instead of compounding the denominators of the input rational.
function floorGrid(x, K) {
  const scaled = x.n << BigInt(K)
  return rat(scaled / x.d, 1n << BigInt(K))
}
function ceilGrid(x, K) {
  const scaled = x.n << BigInt(K)
  const f = scaled / x.d
  return rat(scaled % x.d === 0n ? f : f + 1n, 1n << BigInt(K))
}

// Alternating Taylor series for atan(t), 0 <= t <= 1/4, as a certified
// interval. Terms are intervals on a dyadic working grid, rounded
// outward at each multiplication; partial sums of grid values are
// exact. The alternating-series remainder is at most the first omitted
// term, so once that term drops to 2^-epsBits the true value lies in
// [sumLo - next, sumHi + next].
function atanSeries(t, epsBits) {
  const K = epsBits + 24
  const limit = rat(1n, 1n << BigInt(epsBits))
  let termLo = floorGrid(t, K)
  let termHi = ceilGrid(t, K)
  const t2Lo = floorGrid(q.mul(termLo, termLo), K)
  const t2Hi = ceilGrid(q.mul(termHi, termHi), K)
  let sumLo = zero, sumHi = zero
  let sign = 1n
  for (let j = 0; ; j++) {
    if (sign > 0n) {
      sumLo = q.add(sumLo, termLo)
      sumHi = q.add(sumHi, termHi)
    } else {
      sumLo = q.sub(sumLo, termHi)
      sumHi = q.sub(sumHi, termLo)
    }
    const ratio = rat(BigInt(2*j + 1), BigInt(2*j + 3))
    const nextLo = floorGrid(q.mul(q.mul(termLo, t2Lo), ratio), K)
    const nextHi = ceilGrid(q.mul(q.mul(termHi, t2Hi), ratio), K)
    if (q.compare(nextHi, limit) <= 0) {
      return [q.sub(sumLo, nextHi), q.add(sumHi, nextHi)]
    }
    termLo = nextLo
    termHi = nextHi
    sign = -sign
  }
}

/** Certified interval for pi: lower <= pi <= upper, width <= 2^-bits. */
export function piInterval(bits) {
  const [aLo, aHi] = atanSeries(rat(1n, 5n), bits + 6)
  const [bLo, bHi] = atanSeries(rat(1n, 239n), bits + 6)
  const sixteen = rat(16n, 1n), four = rat(4n, 1n)
  return [q.sub(q.mul(aLo, sixteen), q.mul(bHi, four)),
          q.sub(q.mul(aHi, sixteen), q.mul(bLo, four))]
}

/** Certified interval for atan(t), t a nonnegative rational. */
export function atanInterval(t, bits) {
  if (!t.n) return [zero, zero]
  if (q.compare(t, one) > 0) {
    const [lo, hi] = atanInterval(q.div(one, t), bits + 2)
    const [pLo, pHi] = piInterval(bits + 3)
    return [q.sub(q.div(pLo, two), hi), q.sub(q.div(pHi, two), lo)]
  }
  // Half-angle reduction until the argument is at most 1/4; at most two
  // reductions from t <= 1. atan is increasing and 1-Lipschitz, so the
  // interval maps endpointwise and widths do not grow beyond the
  // accumulated dyadic root brackets.
  let lo = t, hi = t, reductions = 0
  const quarter = rat(1n, 4n)
  while (q.compare(hi, quarter) > 0) {
    const sLo = sqrtInterval(q.add(one, q.mul(lo, lo)), bits + 16).lower
    const sHi = sqrtInterval(q.add(one, q.mul(hi, hi)), bits + 16).upper
    const nextLo = q.div(lo, q.add(one, sHi))
    const nextHi = q.div(hi, q.add(one, sLo))
    lo = nextLo
    hi = nextHi
    reductions++
  }
  const seriesLo = atanSeries(lo, bits + 6)[0]
  const seriesHi = atanSeries(hi, bits + 6)[1]
  const scale = {n:1n << BigInt(reductions), d:1n}
  return [q.mul(seriesLo, scale), q.mul(seriesHi, scale)]
}

/**
 * Angle ABC at vertex b as certified intervals in radians and degrees.
 * Both widths are <= 2^-bits: the radian interval is computed with
 * margin bits so the degree conversion (factor 180/pi, itself enclosed
 * by piInterval) stays inside the same budget.
 */
export function angleMeasure(a, b, c, bits, steps) {
  const u = [q.sub(a[0], b[0]), q.sub(a[1], b[1])]
  const v = [q.sub(c[0], b[0]), q.sub(c[1], b[1])]
  q.requireInput(dot(u, u).n > 0n && dot(v, v).n > 0n, 'zero_vector')
  const product = dot(u, v)
  const cross = q.sub(q.mul(u[0], v[1]), q.mul(u[1], v[0]))
  steps.push({dot: q.format(product), cross: q.format(cross), precisionBits: bits})
  const margin = bits + 8
  let rLo, rHi
  if (!cross.n) {
    if (product.n > 0n) {
      rLo = zero
      rHi = zero
    } else {
      [rLo, rHi] = piInterval(margin)
    }
  } else if (!product.n) {
    const [pLo, pHi] = piInterval(margin)
    rLo = q.div(pLo, two)
    rHi = q.div(pHi, two)
  } else {
    const t = q.div(absolute(cross), absolute(product))
    const [aLo, aHi] = atanInterval(t, margin)
    if (product.n > 0n) {
      rLo = aLo
      rHi = aHi
    } else {
      const [pLo, pHi] = piInterval(margin)
      rLo = q.sub(pLo, aHi)
      rHi = q.sub(pHi, aLo)
    }
  }
  const [pLo, pHi] = piInterval(bits + 10)
  const factorLo = q.div(rat(180n, 1n), pHi)
  const factorHi = q.div(rat(180n, 1n), pLo)
  return {
    radians: {lower: q.format(rLo), upper: q.format(rHi)},
    degrees: {lower: q.format(q.mul(rLo, factorLo)), upper: q.format(q.mul(rHi, factorHi))}
  }
}
