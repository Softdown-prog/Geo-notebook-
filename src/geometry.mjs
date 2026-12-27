import {parse, add, sub, mul, compare, format, requireInput} from './rational.mjs'

const square = x => mul(x, x)
const vector = (a, b) => [sub(b[0], a[0]), sub(b[1], a[1])]
const dot = (u, v) => add(mul(u[0], v[0]), mul(u[1], v[1]))
const absolute = x => x.n < 0n ? sub(parse('0'), x) : x

export function point(pair) {
  requireInput(Array.isArray(pair) && pair.length === 2, 'invalid_point')
  return [parse(pair[0]), parse(pair[1])]
}

function integerRoot(n) {
  let low = 0n, high = n + 1n
  while (high - low > 1n) {
    const mid = (low + high) / 2n
    if (mid * mid <= n) low = mid
    else high = mid
  }
  return low
}

export function distance(a, b, steps) {
  const delta = vector(a, b)
  const q = dot(delta, delta)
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

export function pythagoras(a, b, c, steps) {
  requireInput([a,b,c].every(x => x.n > 0n), 'invalid_length')
  const sides = [a,b,c].sort(compare)
  requireInput(compare(add(sides[0],sides[1]), sides[2]) > 0, 'degenerate_triangle')
  const left = add(square(a), square(b)), right = square(c)
  steps.push({sumOfSquares: format(left), candidateSquared: format(right)})
  return compare(left,right) === 0
}
