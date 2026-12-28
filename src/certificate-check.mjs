import * as q from './rational.mjs'

/**
 * Verificador independente de certificados do Geo Notebook.
 *
 * Este módulo importa SOMENTE src/rational.mjs. Ele não conhece o
 * motor (geometry, radicals, verify, pipeline): recebe um certificado
 * autocontido (JSON puro) e confere, só com aritmética racional
 * elementar, que cada afirmação elementar é verdadeira e que a
 * conclusão declarada (op, entradas, resultado) segue das afirmações.
 *
 * O que ele NÃO confere: que a op pedida era a certa para o problema
 * do solicitante, nem qualquer coisa fora do certificado. Ver
 * docs/nucleo.md, seção de certificados.
 *
 * Formato (versão 1):
 *   {format: 'geo-notebook-certificate', version: 1, op, args,
 *    result, status: 'verified', claims: [...]}
 *
 * Veredito: {valid: true, op, result, diagnostic: 'ok'} ou
 * {valid: false, diagnostic: <código>}. Nunca lança exceção.
 */

const MAX_CLAIMS = 20000
const RATIONAL_RE = /^-?[0-9]+(\/[0-9]+)?$/
const INTEGER_RE = /^-?[0-9]+$/

// Leitor racional sem o limite de 128 dígitos do contrato público:
// campos de certificado (cotas diádicas) podem exceder esse limite.
// Devolve {n, d} com d > 0, não necessariamente reduzido; as operações
// de rational.mjs aceitam essa forma.
function readValue(raw) {
  if (typeof raw !== 'string' || !RATIONAL_RE.test(raw)) return null
  const [ns, ds] = raw.split('/')
  let n = BigInt(ns)
  let d = ds === undefined ? 1n : BigInt(ds)
  if (d === 0n) return null
  if (d < 0n) { n = -n; d = -d }
  return {n, d}
}

const eq = (a, b) => q.compare(a, b) === 0
const isZero = a => a.n === 0n
const isPositive = a => a.n > 0n
const neg = a => ({n: -a.n, d: a.d})
const abs = a => a.n < 0n ? neg(a) : a
const TWO = {n: 2n, d: 1n}

function gcd(a, b) {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  while (b) [a, b] = [b, a % b]
  return a
}

// Chave canônica de um racional, só para agrupar radicandos iguais.
function canonKey(r) {
  if (r.n === 0n) return '0'
  const g = gcd(r.n, r.d)
  return (r.n / g) + '/' + (r.d / g)
}

function readPoint(raw) {
  if (!Array.isArray(raw) || raw.length !== 2) return null
  const x = readValue(raw[0]), y = readValue(raw[1])
  return x && y ? [x, y] : null
}

const pointEq = (p, r) => eq(p[0], r[0]) && eq(p[1], r[1])
const vector = (from, to) => [q.sub(to[0], from[0]), q.sub(to[1], from[1])]
const dot = (u, v) => q.add(q.mul(u[0], v[0]), q.mul(u[1], v[1]))
const cross = (u, v) => q.sub(q.mul(u[0], v[1]), q.mul(u[1], v[0]))

function hasFields(obj, fields) {
  return Boolean(obj) && typeof obj === 'object' && !Array.isArray(obj)
    && Object.keys(obj).length === fields.length
    && fields.every(f => Object.hasOwn(obj, f))
}

// --- Afirmações elementares: cada uma é conferida isoladamente. ---

function checkArith(c) {
  if (!hasFields(c, ['kind', 'op', 'a', 'b', 'result'])) return false
  if (!['add', 'sub', 'mul', 'div'].includes(c.op)) return false
  const a = readValue(c.a), b = readValue(c.b), r = readValue(c.result)
  if (!a || !b || !r) return false
  if (c.op === 'div' && isZero(b)) return false
  return eq(q[c.op](a, b), r)
}

function checkCompare(c) {
  if (!hasFields(c, ['kind', 'a', 'b', 'sign'])) return false
  const a = readValue(c.a), b = readValue(c.b)
  if (!a || !b || ![-1, 0, 1].includes(c.sign)) return false
  return q.compare(a, b) === c.sign
}

function checkSquaredDistance(c) {
  if (!hasFields(c, ['kind', 'from', 'to', 'value'])) return false
  const from = readPoint(c.from), to = readPoint(c.to), value = readValue(c.value)
  if (!from || !to || !value) return false
  const d = vector(from, to)
  return eq(dot(d, d), value)
}

function checkDotCross(c, fn) {
  if (!hasFields(c, ['kind', 'vertex', 'a', 'c', 'value'])) return false
  const vertex = readPoint(c.vertex), a = readPoint(c.a), b = readPoint(c.c)
  const value = readValue(c.value)
  if (!vertex || !a || !b || !value) return false
  return eq(fn(vector(vertex, a), vector(vertex, b)), value)
}

function checkLine(c) {
  if (!hasFields(c, ['kind', 'from', 'to', 'coefficients'])) return false
  const from = readPoint(c.from), to = readPoint(c.to)
  if (!from || !to) return false
  if (!Array.isArray(c.coefficients) || c.coefficients.length !== 3) return false
  const declared = c.coefficients.map(readValue)
  if (declared.some(v => !v)) return false
  const expected = [
    q.sub(from[1], to[1]),
    q.sub(to[0], from[0]),
    q.sub(q.mul(from[0], to[1]), q.mul(to[0], from[1]))
  ]
  return declared.every((v, i) => eq(v, expected[i]))
}

function checkSum(c) {
  if (!hasFields(c, ['kind', 'terms', 'total'])) return false
  if (!Array.isArray(c.terms) || c.terms.length > MAX_CLAIMS) return false
  const total = readValue(c.total)
  if (!total) return false
  let acc = {n: 0n, d: 1n}
  for (const raw of c.terms) {
    const term = readValue(raw)
    if (!term) return false
    acc = q.add(acc, term)
  }
  return eq(acc, total)
}

function checkSqrtBounds(c) {
  if (!hasFields(c, ['kind', 'radicand', 'lower', 'upper'])) return false
  const radicand = readValue(c.radicand), lower = readValue(c.lower), upper = readValue(c.upper)
  if (!radicand || !lower || !upper) return false
  if (radicand.n < 0n || lower.n < 0n || q.compare(lower, upper) > 0) return false
  return q.compare(q.mul(lower, lower), radicand) <= 0
    && q.compare(q.mul(upper, upper), radicand) >= 0
}

// radicand não é quadrado de racional: com radicand = N/D (N, D > 0 na
// escrita), sqrt(N/D) = sqrt(N*D)/D, logo basta N*D estritamente entre
// dois quadrados inteiros consecutivos.
function checkNotSquare(c) {
  if (!hasFields(c, ['kind', 'radicand', 'below'])) return false
  if (typeof c.radicand !== 'string' || !RATIONAL_RE.test(c.radicand)) return false
  const [ns, ds] = c.radicand.split('/')
  const n = BigInt(ns), d = ds === undefined ? 1n : BigInt(ds)
  if (n <= 0n || d <= 0n) return false
  if (typeof c.below !== 'string' || !/^[0-9]+$/.test(c.below)) return false
  const k = BigInt(c.below), product = n * d
  return k * k < product && product < (k + 1n) * (k + 1n)
}

function checkRadicalTerm(c) {
  if (!hasFields(c, ['kind', 'radicand', 'count', 'base', 'factor'])) return false
  const radicand = readValue(c.radicand), base = readValue(c.base), factor = readValue(c.factor)
  if (!radicand || !base || !factor) return false
  if (typeof c.count !== 'string' || !INTEGER_RE.test(c.count) || BigInt(c.count) === 0n) return false
  if (!isPositive(radicand) || !isPositive(base) || !isPositive(factor)) return false
  return eq(q.mul(q.mul(factor, factor), base), radicand)
}

function checkSideClass(c) {
  if (!hasFields(c, ['kind', 'squared', 'base', 'factor'])) return false
  const squared = readValue(c.squared), factor = readValue(c.factor)
  if (!squared || !factor || !isPositive(squared) || !isPositive(factor)) return false
  const squaredFactor = q.mul(factor, factor)
  if (c.base === null) return eq(squaredFactor, squared)
  const base = readValue(c.base)
  return Boolean(base) && isPositive(base) && eq(q.mul(base, squaredFactor), squared)
}

const CLAIM_CHECKERS = {
  arith: checkArith,
  compare: checkCompare,
  squaredDistance: checkSquaredDistance,
  dot: c => checkDotCross(c, dot),
  cross: c => checkDotCross(c, cross),
  line: checkLine,
  sum: checkSum,
  sqrtBounds: checkSqrtBounds,
  notSquare: checkNotSquare,
  radicalTerm: checkRadicalTerm,
  sideClass: checkSideClass
}

// --- Composição por operação: a conclusão precisa seguir das afirmações. ---

const fail = diagnostic => ({diagnostic})
const OK = {diagnostic: 'ok'}

function readResultRational(result) {
  return typeof result === 'string' ? readValue(result) : null
}

function composeArith(op, args, result, claims) {
  if (args.length !== 2 || claims.length !== 1 || claims[0].kind !== 'arith' || claims[0].op !== op) {
    return fail('claim_mismatch')
  }
  const a = readValue(args[0]), b = readValue(args[1]), declared = readResultRational(result)
  if (!a || !b || !declared) return fail('invalid_certificate')
  const claim = claims[0]
  if (!eq(readValue(claim.a), a) || !eq(readValue(claim.b), b)) return fail('claim_mismatch')
  if (!eq(readValue(claim.result), declared)) return fail('conclusion_mismatch')
  return OK
}

function composeCompare(args, result, claims) {
  if (args.length !== 2 || claims.length !== 1 || claims[0].kind !== 'compare') {
    return fail('claim_mismatch')
  }
  const a = readValue(args[0]), b = readValue(args[1])
  if (!a || !b || ![-1, 0, 1].includes(result)) return fail('invalid_certificate')
  const claim = claims[0]
  if (!eq(readValue(claim.a), a) || !eq(readValue(claim.b), b)) return fail('claim_mismatch')
  if (claim.sign !== result) return fail('conclusion_mismatch')
  return OK
}

function composePythagoras(args, result, claims) {
  if (args.length !== 3 || typeof result !== 'boolean') return fail('invalid_certificate')
  const sides = args.map(readValue)
  if (sides.some(s => !s || !isPositive(s))) return fail('invalid_certificate')
  const [a, b, c] = sides
  const within = (x, y, z) => q.compare(q.add(x, y), z) > 0
  if (!within(a, b, c) || !within(a, c, b) || !within(b, c, a)) return fail('claim_mismatch')
  const muls = claims.filter(k => k.kind === 'arith' && k.op === 'mul')
  const adds = claims.filter(k => k.kind === 'arith' && k.op === 'add')
  if (claims.length !== 4 || muls.length !== 3 || adds.length !== 1) return fail('claim_mismatch')
  const used = new Set()
  const squareOf = side => {
    const index = muls.findIndex((m, i) => {
      if (used.has(i)) return false
      const x = readValue(m.a), y = readValue(m.b)
      return eq(x, side) && eq(y, side)
    })
    if (index < 0) return null
    used.add(index)
    return muls[index]
  }
  const [ma, mb, mc] = [squareOf(a), squareOf(b), squareOf(c)]
  if (!ma || !mb || !mc) return fail('claim_mismatch')
  const sum = adds[0]
  if (!eq(readValue(sum.a), readValue(ma.result)) || !eq(readValue(sum.b), readValue(mb.result))) {
    return fail('claim_mismatch')
  }
  const derived = eq(readValue(sum.result), readValue(mc.result))
  return derived === result ? OK : fail('conclusion_mismatch')
}

function composeDistance(args, result, claims) {
  if (args.length !== 2) return fail('invalid_certificate')
  const a = readPoint(args[0]), b = readPoint(args[1])
  if (!a || !b) return fail('invalid_certificate')
  const sd = claims.filter(k => k.kind === 'squaredDistance')
  if (sd.length !== 1 || !pointEq(readPoint(sd[0].from), a) || !pointEq(readPoint(sd[0].to), b)) {
    return fail('claim_mismatch')
  }
  const squared = readValue(sd[0].value)
  if (typeof result === 'string') {
    const r = readValue(result)
    const muls = claims.filter(k => k.kind === 'arith')
    if (!r || r.n < 0n || claims.length !== 2 || muls.length !== 1) return fail('claim_mismatch')
    const m = muls[0]
    if (m.op !== 'mul' || !eq(readValue(m.a), r) || !eq(readValue(m.b), r)
      || !eq(readValue(m.result), squared)) return fail('conclusion_mismatch')
    return OK
  }
  if (hasFields(result, ['sqrt'])) {
    const s = readValue(result.sqrt)
    const ns = claims.filter(k => k.kind === 'notSquare')
    if (!s || claims.length !== 2 || ns.length !== 1) return fail('claim_mismatch')
    if (!eq(s, squared) || !eq(readValue(ns[0].radicand), squared)) return fail('conclusion_mismatch')
    return OK
  }
  return fail('invalid_certificate')
}

function composeLine(args, result, claims) {
  if (args.length !== 2 || claims.length !== 1 || claims[0].kind !== 'line') {
    return fail('claim_mismatch')
  }
  const a = readPoint(args[0]), b = readPoint(args[1])
  if (!a || !b) return fail('invalid_certificate')
  const claim = claims[0]
  if (!pointEq(readPoint(claim.from), a) || !pointEq(readPoint(claim.to), b)) {
    return fail('claim_mismatch')
  }
  if (!Array.isArray(result) || result.length !== 3) return fail('invalid_certificate')
  const declared = result.map(readValue)
  if (declared.some(v => !v)) return fail('invalid_certificate')
  const coefficients = claim.coefficients.map(readValue)
  if (!declared.every((v, i) => eq(v, coefficients[i]))) return fail('conclusion_mismatch')
  if (isZero(coefficients[0]) && isZero(coefficients[1])) return fail('conclusion_mismatch')
  return OK
}

function composeTriangleArea(args, result, claims) {
  if (args.length !== 3 || claims.length !== 1 || claims[0].kind !== 'cross') {
    return fail('claim_mismatch')
  }
  const points = args.map(readPoint)
  if (points.some(p => !p)) return fail('invalid_certificate')
  const claim = claims[0]
  if (!pointEq(readPoint(claim.vertex), points[0]) || !pointEq(readPoint(claim.a), points[1])
    || !pointEq(readPoint(claim.c), points[2])) return fail('claim_mismatch')
  const det = readValue(claim.value), declared = readResultRational(result)
  if (!declared || isZero(det)) return fail('conclusion_mismatch')
  return eq(q.mul(declared, TWO), abs(det)) ? OK : fail('conclusion_mismatch')
}

function composeAngle(args, result, claims) {
  if (args.length !== 3) return fail('invalid_certificate')
  const points = args.map(readPoint)
  if (points.some(p => !p)) return fail('invalid_certificate')
  const dots = claims.filter(k => k.kind === 'dot')
  const crosses = claims.filter(k => k.kind === 'cross')
  if (claims.length !== 2 || dots.length !== 1 || crosses.length !== 1) return fail('claim_mismatch')
  for (const claim of [dots[0], crosses[0]]) {
    if (!pointEq(readPoint(claim.vertex), points[1]) || !pointEq(readPoint(claim.a), points[0])
      || !pointEq(readPoint(claim.c), points[2])) return fail('claim_mismatch')
  }
  const u = vector(points[1], points[0]), v = vector(points[1], points[2])
  if (!isPositive(dot(u, u)) || !isPositive(dot(v, v))) return fail('claim_mismatch')
  const product = readValue(dots[0].value), straight = isZero(readValue(crosses[0].value))
  const derived = isZero(product) ? 'right'
    : isPositive(product) ? (straight ? 'zero' : 'acute')
    : (straight ? 'straight' : 'obtuse')
  return derived === result ? OK : fail('conclusion_mismatch')
}

function composeCircle(op, args, result, claims) {
  if (args.length !== 2 || claims.length !== 1 || claims[0].kind !== 'arith' || claims[0].op !== 'mul') {
    return fail('claim_mismatch')
  }
  const center = readPoint(args[0]), radius = readValue(args[1])
  if (!center || !radius || !isPositive(radius)) return fail('invalid_certificate')
  if (!hasFields(result, ['piTimes'])) return fail('invalid_certificate')
  const declared = readValue(result.piTimes)
  if (!declared) return fail('invalid_certificate')
  const claim = claims[0], x = readValue(claim.a), y = readValue(claim.b)
  const operandsOk = op === 'circleArea'
    ? eq(x, radius) && eq(y, radius)
    : (eq(x, TWO) && eq(y, radius)) || (eq(x, radius) && eq(y, TWO))
  if (!operandsOk) return fail('claim_mismatch')
  return eq(readValue(claim.result), declared) ? OK : fail('conclusion_mismatch')
}

function readPolygonArgs(args) {
  if (args.length !== 1 || !Array.isArray(args[0])) return null
  if (args[0].length < 3 || args[0].length > 4096) return null
  const points = args[0].map(readPoint)
  return points.some(p => !p) ? null : points
}

const edgesOf = points => points.map((p, i) => [p, points[(i + 1) % points.length]])

function composePolygonArea(args, result, claims) {
  const points = readPolygonArgs(args)
  if (!points) return fail('invalid_certificate')
  const n = points.length
  const crosses = claims.filter(k => k.kind === 'cross')
  const sums = claims.filter(k => k.kind === 'sum')
  if (claims.length !== n + 1 || crosses.length !== n || sums.length !== 1) {
    return fail('claim_mismatch')
  }
  const origin = [{n: 0n, d: 1n}, {n: 0n, d: 1n}]
  const terms = []
  for (const [i, [from, to]] of edgesOf(points).entries()) {
    const claim = crosses[i]
    if (!pointEq(readPoint(claim.vertex), origin) || !pointEq(readPoint(claim.a), from)
      || !pointEq(readPoint(claim.c), to)) return fail('claim_mismatch')
    terms.push(readValue(claim.value))
  }
  const sum = sums[0]
  if (sum.terms.length !== n || !sum.terms.every((raw, i) => eq(readValue(raw), terms[i]))) {
    return fail('claim_mismatch')
  }
  const total = readValue(sum.total), declared = readResultRational(result)
  if (!declared || isZero(total)) return fail('conclusion_mismatch')
  return eq(q.mul(declared, TWO), abs(total)) ? OK : fail('conclusion_mismatch')
}

function composePolygonPerimeter(args, result, claims) {
  const points = readPolygonArgs(args)
  if (!points) return fail('invalid_certificate')
  const edges = edgesOf(points)
  const n = points.length
  const sd = claims.filter(k => k.kind === 'squaredDistance')
  if (sd.length !== n) return fail('claim_mismatch')
  const squared = []
  for (const [i, [from, to]] of edges.entries()) {
    if (!pointEq(readPoint(sd[i].from), from) || !pointEq(readPoint(sd[i].to), to)) {
      return fail('claim_mismatch')
    }
    squared.push(readValue(sd[i].value))
  }
  if (typeof result === 'string') {
    const declared = readValue(result)
    const muls = claims.filter(k => k.kind === 'arith')
    const sums = claims.filter(k => k.kind === 'sum')
    if (!declared || claims.length !== 2 * n + 1 || muls.length !== n || sums.length !== 1) {
      return fail('claim_mismatch')
    }
    const sides = []
    for (let i = 0; i < n; i++) {
      const m = muls[i]
      if (m.op !== 'mul') return fail('claim_mismatch')
      const side = readValue(m.a)
      if (!eq(side, readValue(m.b)) || side.n < 0n || !eq(readValue(m.result), squared[i])) {
        return fail('conclusion_mismatch')
      }
      sides.push(side)
    }
    const sum = sums[0]
    if (sum.terms.length !== n || !sum.terms.every((raw, i) => eq(readValue(raw), sides[i]))) {
      return fail('claim_mismatch')
    }
    return eq(readValue(sum.total), declared) ? OK : fail('conclusion_mismatch')
  }
  // Forma soma de radicais: {radicalSum, rational?, interval}.
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || !Array.isArray(result.radicalSum) || !hasFields(result.interval ?? {}, ['lower', 'upper', 'bits'])) {
    return fail('invalid_certificate')
  }
  const classes = claims.filter(k => k.kind === 'sideClass')
  const bounds = claims.filter(k => k.kind === 'sqrtBounds')
  if (claims.length !== n + classes.length + bounds.length) return fail('claim_mismatch')
  const positiveEdges = squared.filter(s => isPositive(s))
  if (classes.length !== positiveEdges.length) return fail('claim_mismatch')
  let rationalTotal = {n: 0n, d: 1n}
  const coefficients = new Map()
  for (let i = 0; i < classes.length; i++) {
    const claim = classes[i]
    if (!eq(readValue(claim.squared), positiveEdges[i])) return fail('claim_mismatch')
    const factor = readValue(claim.factor)
    if (claim.base === null) {
      rationalTotal = q.add(rationalTotal, factor)
    } else {
      const key = canonKey(readValue(claim.base))
      const row = coefficients.get(key) ?? {base: readValue(claim.base), coefficient: {n: 0n, d: 1n}}
      row.coefficient = q.add(row.coefficient, factor)
      coefficients.set(key, row)
    }
  }
  if (bounds.length !== coefficients.size) return fail('claim_mismatch')
  let lower = rationalTotal, upper = rationalTotal
  for (const {base, coefficient} of coefficients.values()) {
    if (!isPositive(coefficient)) return fail('conclusion_mismatch')
    const bound = bounds.find(b => eq(readValue(b.radicand), base))
    if (!bound) return fail('claim_mismatch')
    lower = q.add(lower, q.mul(coefficient, readValue(bound.lower)))
    upper = q.add(upper, q.mul(coefficient, readValue(bound.upper)))
  }
  if (result.radicalSum.length !== coefficients.size) return fail('conclusion_mismatch')
  for (const entry of result.radicalSum) {
    if (!entry || typeof entry !== 'object') return fail('invalid_certificate')
    const base = readValue(entry.base), coefficient = readValue(entry.coefficient)
    if (!base || !coefficient) return fail('invalid_certificate')
    const row = coefficients.get(canonKey(base))
    if (!row || !eq(row.coefficient, coefficient)) return fail('conclusion_mismatch')
  }
  if (Object.hasOwn(result, 'rational')) {
    const declaredRational = readValue(result.rational)
    if (!declaredRational || !eq(declaredRational, rationalTotal)) return fail('conclusion_mismatch')
  } else if (!isZero(rationalTotal)) {
    return fail('conclusion_mismatch')
  }
  const intervalLower = readValue(result.interval.lower), intervalUpper = readValue(result.interval.upper)
  if (!intervalLower || !intervalUpper) return fail('invalid_certificate')
  if (!eq(lower, intervalLower) || !eq(upper, intervalUpper)) return fail('conclusion_mismatch')
  return OK
}

function composeCompareRadicalSums(args, result, claims) {
  if (args.length !== 3 || !Array.isArray(args[0]) || !Array.isArray(args[1])) {
    return fail('invalid_certificate')
  }
  if (args[0].length > 64 || args[1].length > 64) return fail('invalid_certificate')
  if (!Number.isInteger(args[2]) || args[2] < 1 || args[2] > 4096) return fail('invalid_certificate')
  if (![-1, 0, 1].includes(result)) return fail('invalid_certificate')
  const counts = new Map()
  for (const [list, sign] of [[args[0], 1n], [args[1], -1n]]) {
    for (const raw of list) {
      const value = readValue(raw)
      if (!value || value.n < 0n) return fail('invalid_certificate')
      if (isZero(value)) continue
      const key = canonKey(value)
      const row = counts.get(key) ?? {value, count: 0n}
      row.count += sign
      counts.set(key, row)
    }
  }
  const expected = [...counts.values()].filter(t => t.count !== 0n)
  const terms = claims.filter(k => k.kind === 'radicalTerm')
  const bounds = claims.filter(k => k.kind === 'sqrtBounds')
  if (claims.length !== terms.length + bounds.length || terms.length !== expected.length) {
    return fail('claim_mismatch')
  }
  const groups = new Map()
  for (const term of expected) {
    const claim = terms.find(t => eq(readValue(t.radicand), term.value))
    if (!claim || BigInt(claim.count) !== term.count) return fail('claim_mismatch')
    const base = readValue(claim.base), factor = readValue(claim.factor)
    const key = canonKey(base)
    const row = groups.get(key) ?? {base, coefficient: {n: 0n, d: 1n}}
    row.coefficient = q.add(row.coefficient, q.mul({n: term.count, d: 1n}, factor))
    groups.set(key, row)
  }
  const active = [...groups.values()].filter(g => !isZero(g.coefficient))
  if (bounds.length !== active.length) return fail('claim_mismatch')
  if (!active.length) return result === 0 ? OK : fail('conclusion_mismatch')
  let lower = {n: 0n, d: 1n}, upper = {n: 0n, d: 1n}
  for (const {base, coefficient} of active) {
    const squared = q.mul(base, q.mul(coefficient, coefficient))
    const bound = bounds.find(b => eq(readValue(b.radicand), squared))
    if (!bound) return fail('claim_mismatch')
    const lo = readValue(bound.lower), hi = readValue(bound.upper)
    if (isPositive(coefficient)) {
      lower = q.add(lower, lo)
      upper = q.add(upper, hi)
    } else {
      lower = q.add(lower, neg(hi))
      upper = q.add(upper, neg(lo))
    }
  }
  const derived = isPositive(lower) ? 1 : upper.n < 0n ? -1
    : isZero(lower) && isZero(upper) ? 0 : null
  if (derived === null) return fail('insufficient_claims')
  return derived === result ? OK : fail('conclusion_mismatch')
}

const COMPOSERS = {
  add: (args, result, claims) => composeArith('add', args, result, claims),
  sub: (args, result, claims) => composeArith('sub', args, result, claims),
  mul: (args, result, claims) => composeArith('mul', args, result, claims),
  div: (args, result, claims) => composeArith('div', args, result, claims),
  compare: composeCompare,
  pythagoras: composePythagoras,
  distance: composeDistance,
  line: composeLine,
  triangleArea: composeTriangleArea,
  angle: composeAngle,
  circleArea: (args, result, claims) => composeCircle('circleArea', args, result, claims),
  circleCircumference: (args, result, claims) => composeCircle('circleCircumference', args, result, claims),
  polygonArea: composePolygonArea,
  polygonPerimeter: composePolygonPerimeter,
  compareRadicalSums: composeCompareRadicalSums
}

/** Confere um certificado exportável. Nunca lança exceção. */
export function checkCertificate(cert) {
  try {
    if (!hasFields(cert, ['format', 'version', 'op', 'args', 'result', 'status', 'claims'])) {
      return {valid: false, diagnostic: 'invalid_certificate'}
    }
    if (cert.format !== 'geo-notebook-certificate' || cert.version !== 1
      || cert.status !== 'verified' || typeof cert.op !== 'string'
      || !Array.isArray(cert.args) || !Array.isArray(cert.claims)
      || cert.claims.length > MAX_CLAIMS) {
      return {valid: false, diagnostic: 'invalid_certificate'}
    }
    const compose = COMPOSERS[cert.op]
    if (!compose) return {valid: false, diagnostic: 'unsupported_certificate_op'}
    for (const claim of cert.claims) {
      const checker = claim && typeof claim === 'object' ? CLAIM_CHECKERS[claim.kind] : null
      if (!checker) return {valid: false, diagnostic: 'invalid_certificate'}
      if (!checker(claim)) return {valid: false, diagnostic: 'false_claim'}
    }
    const {diagnostic} = compose(cert.args, cert.result, cert.claims)
    if (diagnostic !== 'ok') return {valid: false, diagnostic}
    return {valid: true, op: cert.op, result: cert.result, diagnostic: 'ok'}
  } catch {
    return {valid: false, diagnostic: 'invalid_certificate'}
  }
}
