import {parse, add, sub, mul, div, compare, format, requireInput} from './rational.mjs'
import {integerRoot} from './roots.mjs'
import {sqrtInterval} from './radicals.mjs'

const square = x => mul(x, x)
const vector = (a, b) => [sub(b[0], a[0]), sub(b[1], a[1])]
const dot = (u, v) => add(mul(u[0], v[0]), mul(u[1], v[1]))
const absolute = x => x.n < 0n ? sub(parse('0'), x) : x

export function point(pair) {
  requireInput(Array.isArray(pair) && pair.length === 2, 'invalid_point')
  return [parse(pair[0]), parse(pair[1])]
}

export function squaredDistance(a, b) {
  const delta = vector(a, b)
  return dot(delta, delta)
}

export function distance(a, b, steps) {
  const q = squaredDistance(a,b)
  steps.push({squaredLength: format(q)})
  const n = integerRoot(q.n), d = integerRoot(q.d)
  return n*n === q.n && d*d === q.d ? format({n,d}) : {sqrt: format(q)}
}

// Ax + By + C = 0
export function line(a, b, steps) {
  const A = sub(a[1], b[1]), B = sub(b[0], a[0])
  requireInput(A.n !== 0n || B.n !== 0n, 'coincident_points')
  const C = sub(mul(a[0], b[1]), mul(b[0], a[1]))
  steps.push({normal: [format(A), format(B)]})
  return [A,B,C].map(format)
}

export function triangle(a, b, c, steps) {
  const u = vector(a,b), v = vector(a,c)
  const det = sub(mul(u[0],v[1]), mul(u[1],v[0]))
  steps.push({determinant: format(det)})
  requireInput(det.n !== 0n, 'degenerate_triangle')
  return format(mul(absolute(det), parse('1/2')))
}

export function angle(a, b, c, steps) {
  const u = vector(b,a), v = vector(b,c)
  requireInput(dot(u,u).n > 0n && dot(v,v).n > 0n, 'zero_vector')
  const product = dot(u,v)
  steps.push({dot: format(product)})
  if (product.n === 0n) return 'right'
  const parallel = compare(mul(u[0],v[1]), mul(u[1],v[0])) === 0
  if (product.n > 0n) return parallel ? 'zero' : 'acute'
  return parallel ? 'straight' : 'obtuse'
}

export function circle(center, radius, steps) {
  requireInput(radius.n > 0n, 'invalid_radius')
  const factor = format(square(radius))
  steps.push({center: center.map(format), radiusSquared: factor})
  return {piTimes: factor}
}

// Circumference is 2*pi*r: irrational, so the exact result is the
// rational coefficient of pi, in the same spirit as circleArea.
export function circumference(center, radius, steps) {
  requireInput(radius.n > 0n, 'invalid_radius')
  const diameter = mul(radius, parse('2'))
  steps.push({center: center.map(format), diameter: format(diameter)})
  return {piTimes: format(diameter)}
}

export function readPolygon(input) {
  requireInput(Array.isArray(input) && input.length >= 3 && input.length <= 4096, 'invalid_polygon')
  return input.map(point)
}

// Shoelace sum over the closed polygon: exact signed area times two.
// The result is its absolute half; for self-intersecting polygons the
// signed sum is the net area, and it stays visible in the steps.
export function polygonArea(points, steps) {
  let sum = parse('0')
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    sum = add(sum, sub(mul(x1, y2), mul(x2, y1)))
  }
  steps.push({signedSum: format(sum), vertices: points.length})
  requireInput(sum.n !== 0n, 'degenerate_polygon')
  return format(mul(absolute(sum), parse('1/2')))
}

function rationalSqrt(value) {
  const n = integerRoot(value.n), d = integerRoot(value.d)
  return n*n === value.n && d*d === value.d ? {n,d} : null
}

// Fixed dyadic budget for the certified interval that accompanies a
// radical-sum perimeter; the formal sum itself is exact at any budget.
const PERIMETER_INTERVAL_BITS = 64

// Exact perimeter of the closed polygon. Each side is sqrt of its
// rational squared length; sides are grouped by rational-square ratio
// classes (the normal form of radicals.mjs: squared lengths sorted,
// the smallest of each class is the base, no prime factorization),
// rational sides fold into a rational total, and the remaining value
// is the formal sum rational + sum(coefficient * sqrt(base)). When
// every side is rational the result collapses to the plain rational
// string, like `distance`. Otherwise a certified interval at
// PERIMETER_INTERVAL_BITS accompanies the formal sum.
export function polygonPerimeter(points, steps) {
  const squared = []
  for (let i = 0; i < points.length; i++) {
    squared.push(squaredDistance(points[i], points[(i + 1) % points.length]))
  }
  steps.push({squaredLengths: squared.map(format)})
  squared.sort(compare)
  let rationalTotal = parse('0')
  const groups = []
  for (const side of squared) {
    if (!side.n) continue
    const root = rationalSqrt(side)
    if (root) {
      rationalTotal = add(rationalTotal, root)
      continue
    }
    let group = null, factor = null
    for (const candidate of groups) {
      factor = rationalSqrt(div(side, candidate.base))
      if (factor) {
        group = candidate
        break
      }
    }
    if (!group) {
      group = {base: side, coefficient: parse('0')}
      groups.push(group)
      factor = parse('1')
    }
    group.coefficient = add(group.coefficient, factor)
  }
  groups.sort((a, b) => compare(a.base, b.base))
  if (!groups.length) return format(rationalTotal)
  let lower = rationalTotal, upper = rationalTotal
  for (const {base, coefficient} of groups) {
    const bracket = sqrtInterval(base, PERIMETER_INTERVAL_BITS)
    lower = add(lower, mul(coefficient, bracket.lower))
    upper = add(upper, mul(coefficient, bracket.upper))
  }
  const result = {
    radicalSum: groups.map(({base, coefficient}) => ({
      base: format(base), coefficient: format(coefficient)
    })),
    interval: {lower: format(lower), upper: format(upper), bits: PERIMETER_INTERVAL_BITS}
  }
  if (rationalTotal.n) result.rational = format(rationalTotal)
  return result
}

export function pythagoras(a, b, c, steps) {
  requireInput([a,b,c].every(x => x.n > 0n), 'invalid_length')
  const sides = [a,b,c].sort(compare)
  requireInput(compare(add(sides[0],sides[1]), sides[2]) > 0, 'degenerate_triangle')
  const left = add(square(a), square(b)), right = square(c)
  steps.push({sumOfSquares: format(left), candidateSquared: format(right)})
  return compare(left,right) === 0
}
