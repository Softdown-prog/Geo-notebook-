import * as q from './rational.mjs'
import {integerRoot} from './roots.mjs'
import {sqrtInterval, readRadicands, readPrecision} from './radicals.mjs'
import {point, readPolygon, squaredDistance} from './geometry.mjs'
import {checkCertificate} from './certificate-check.mjs'

export {checkCertificate}

/**
 * Certificado exportável do Geo Notebook (degrau 2 do roteiro).
 *
 * `certify(report)` recebe um relatório `verified` do contrato v1
 * (saída de `verify`) e devolve um objeto JSON puro e autocontido:
 * um verificador independente — `checkCertificate`, em
 * src/certificate-check.mjs, que só importa rational.mjs — confere
 * cada afirmação elementar e recompõe a conclusão sem reexecutar o
 * motor nem confiar nele.
 *
 * Só relatórios `verified` de operações cobertas ganham certificado.
 * Qualquer outro status é recusado ('status_not_certifiable') e
 * operação fora da cobertura também ('op_not_certifiable'): um
 * certificado atesta uma conclusão verificada, nunca um status.
 * `angleMeasure` ficou fora do v1 de propósito: certificar a medida
 * exigiria do verificador confiar no teorema do resto da série
 * alternada e na identidade de Machin, que não são identidades
 * racionais elementares. Ver docs/nucleo.md.
 *
 * Antes de devolver, `certify` confere o próprio certificado com o
 * verificador independente; se ele rejeitar, lança
 * 'uncertifiable_result' em vez de emitir certificado inválido.
 */

const FORMAT = 'geo-notebook-certificate'
const PERIMETER_INTERVAL_BITS = 64
const clone = value => JSON.parse(JSON.stringify(value))
const absolute = x => x.n < 0n ? q.sub({n: 0n, d: 1n}, x) : x

function rationalRoot(value) {
  const n = integerRoot(value.n), d = integerRoot(value.d)
  return n * n === value.n && d * d === value.d ? {n, d} : null
}

const arith = (op, a, b, result) => ({kind: 'arith', op, a, b, result})

function buildArith(op) {
  return (args, result) => [arith(op, args[0], args[1], result)]
}

function buildCompare(args, result) {
  return [{kind: 'compare', a: args[0], b: args[1], sign: result}]
}

function buildPythagoras(args) {
  const [a, b, c] = args.map(x => q.parse(x))
  const a2 = q.mul(a, a), b2 = q.mul(b, b), c2 = q.mul(c, c)
  return [
    arith('mul', args[0], args[0], q.format(a2)),
    arith('mul', args[1], args[1], q.format(b2)),
    arith('mul', args[2], args[2], q.format(c2)),
    arith('add', q.format(a2), q.format(b2), q.format(q.add(a2, b2)))
  ]
}

function buildDistance(args, result) {
  const [a, b] = args.map(point)
  const squared = squaredDistance(a, b)
  const claims = [{kind: 'squaredDistance', from: args[0], to: args[1], value: q.format(squared)}]
  if (typeof result === 'string') {
    claims.push(arith('mul', result, result, q.format(squared)))
  } else {
    // sqrt(N/D) = sqrt(N*D)/D: não é quadrado racional exatamente
    // quando N*D cai entre dois quadrados inteiros consecutivos.
    const product = squared.n * squared.d
    claims.push({kind: 'notSquare', radicand: result.sqrt, below: String(integerRoot(product))})
  }
  return claims
}

function buildLine(args, result) {
  return [{kind: 'line', from: args[0], to: args[1], coefficients: result}]
}

const detOf = (vertex, a, c) => {
  const u = [q.sub(a[0], vertex[0]), q.sub(a[1], vertex[1])]
  const v = [q.sub(c[0], vertex[0]), q.sub(c[1], vertex[1])]
  return q.sub(q.mul(u[0], v[1]), q.mul(u[1], v[0]))
}

function buildTriangleArea(args) {
  const [a, b, c] = args.map(point)
  return [{kind: 'cross', vertex: args[0], a: args[1], c: args[2], value: q.format(detOf(a, b, c))}]
}

function buildAngle(args) {
  const [a, b, c] = args.map(point)
  const u = [q.sub(a[0], b[0]), q.sub(a[1], b[1])]
  const v = [q.sub(c[0], b[0]), q.sub(c[1], b[1])]
  const product = q.add(q.mul(u[0], v[0]), q.mul(u[1], v[1]))
  return [
    {kind: 'dot', vertex: args[1], a: args[0], c: args[2], value: q.format(product)},
    {kind: 'cross', vertex: args[1], a: args[0], c: args[2], value: q.format(detOf(b, a, c))}
  ]
}

function buildCircleArea(args, result) {
  return [arith('mul', args[1], args[1], result.piTimes)]
}

function buildCircleCircumference(args, result) {
  return [arith('mul', '2', args[1], result.piTimes)]
}

function buildPolygonArea(args) {
  const points = readPolygon(args[0])
  const claims = []
  const terms = []
  let total = q.parse('0')
  for (let i = 0; i < points.length; i++) {
    const term = detOf([q.parse('0'), q.parse('0')], points[i], points[(i + 1) % points.length])
    terms.push(q.format(term))
    total = q.add(total, term)
    claims.push({
      kind: 'cross', vertex: ['0', '0'], a: args[0][i],
      c: args[0][(i + 1) % points.length], value: q.format(term)
    })
  }
  claims.push({kind: 'sum', terms, total: q.format(total)})
  return claims
}

// Agrupamento idêntico ao de geometry.polygonPerimeter: comprimentos
// quadrados ordenados, menor de cada classe de razão quadrada como
// base, sem fatoração em primos.
function groupSides(squaredLengths) {
  const sorted = [...squaredLengths].sort(q.compare)
  const assignment = new Map()
  const groups = []
  for (const side of sorted) {
    if (!side.n || assignment.has(q.format(side))) continue
    const root = rationalRoot(side)
    if (root) {
      assignment.set(q.format(side), {base: null, factor: root})
      continue
    }
    let group = null, factor = null
    for (const candidate of groups) {
      factor = rationalRoot(q.div(side, candidate.base))
      if (factor) {
        group = candidate
        break
      }
    }
    if (!group) {
      group = {base: side}
      groups.push(group)
      factor = q.parse('1')
    }
    assignment.set(q.format(side), {base: group.base, factor})
  }
  groups.sort((a, b) => q.compare(a.base, b.base))
  return {assignment, groups}
}

function buildPolygonPerimeter(args, result) {
  const points = readPolygon(args[0])
  const squared = points.map((p, i) => squaredDistance(p, points[(i + 1) % points.length]))
  const claims = squared.map((value, i) => ({
    kind: 'squaredDistance',
    from: args[0][i], to: args[0][(i + 1) % points.length],
    value: q.format(value)
  }))
  if (typeof result === 'string') {
    const sides = squared.map(value => {
      const root = rationalRoot(value)
      q.requireInput(root !== null, 'uncertifiable_result')
      return root
    })
    for (let i = 0; i < sides.length; i++) {
      claims.push(arith('mul', q.format(sides[i]), q.format(sides[i]), q.format(squared[i])))
    }
    claims.push({kind: 'sum', terms: sides.map(q.format), total: result})
    return claims
  }
  const {assignment, groups} = groupSides(squared)
  for (const value of squared) {
    if (!value.n) continue
    const {base, factor} = assignment.get(q.format(value))
    claims.push({
      kind: 'sideClass', squared: q.format(value),
      base: base === null ? null : q.format(base), factor: q.format(factor)
    })
  }
  for (const {base} of groups) {
    const bracket = sqrtInterval(base, PERIMETER_INTERVAL_BITS)
    claims.push({
      kind: 'sqrtBounds', radicand: q.format(base),
      lower: q.format(bracket.lower), upper: q.format(bracket.upper)
    })
  }
  return claims
}

function buildCompareRadicalSums(args) {
  const left = readRadicands(args[0]), right = readRadicands(args[1])
  const maxBits = readPrecision(args[2])
  const counts = new Map()
  for (const [values, sign] of [[left, 1n], [right, -1n]]) {
    for (const value of values) {
      if (!value.n) continue
      const key = q.format(value)
      const row = counts.get(key) ?? {value, count: 0n}
      row.count += sign
      counts.set(key, row)
    }
  }
  const terms = [...counts.values()].filter(t => t.count !== 0n)
    .sort((a, b) => q.compare(a.value, b.value))
  const groups = [], assignments = new Map()
  for (const {value, count} of terms) {
    let group, factor
    for (const candidate of groups) {
      factor = rationalRoot(q.div(value, candidate.base))
      if (factor !== null) {
        group = candidate
        break
      }
    }
    if (!group) {
      factor = q.parse('1')
      group = {base: value, coefficient: q.parse('0')}
      groups.push(group)
    }
    group.coefficient = q.add(group.coefficient, q.mul({n: count, d: 1n}, factor))
    assignments.set(q.format(value), {base: group.base, factor})
  }
  const claims = terms.map(({value, count}) => {
    const {base, factor} = assignments.get(q.format(value))
    return {
      kind: 'radicalTerm', radicand: q.format(value), count: String(count),
      base: q.format(base), factor: q.format(factor)
    }
  })
  const active = groups.filter(g => g.coefficient.n !== 0n)
  if (!active.length) return claims
  let bits = Math.min(8, maxBits)
  for (;;) {
    let lower = q.parse('0'), upper = q.parse('0')
    const bounds = active.map(({base, coefficient}) => {
      const squared = q.mul(base, q.mul(coefficient, coefficient))
      const bracket = sqrtInterval(squared, bits)
      if (coefficient.n > 0n) {
        lower = q.add(lower, bracket.lower)
        upper = q.add(upper, bracket.upper)
      } else {
        lower = q.sub(lower, bracket.upper)
        upper = q.sub(upper, bracket.lower)
      }
      return {
        kind: 'sqrtBounds', radicand: q.format(squared),
        lower: q.format(bracket.lower), upper: q.format(bracket.upper)
      }
    })
    const decided = lower.n > 0n || upper.n < 0n
      || (lower.n === 0n && upper.n === 0n)
    if (decided) return [...claims, ...bounds]
    q.requireInput(bits < maxBits, 'uncertifiable_result')
    bits = Math.min(bits * 2, maxBits)
  }
}

const BUILDERS = {
  add: buildArith('add'),
  sub: buildArith('sub'),
  mul: buildArith('mul'),
  div: buildArith('div'),
  compare: buildCompare,
  pythagoras: buildPythagoras,
  distance: buildDistance,
  line: buildLine,
  triangleArea: buildTriangleArea,
  angle: buildAngle,
  circleArea: buildCircleArea,
  circleCircumference: buildCircleCircumference,
  polygonArea: buildPolygonArea,
  polygonPerimeter: buildPolygonPerimeter,
  compareRadicalSums: buildCompareRadicalSums
}

/** Emite o certificado exportável de um relatório `verified`. */
export function certify(report) {
  q.requireInput(
    report && typeof report === 'object' && !Array.isArray(report)
      && report.request && typeof report.request === 'object',
    'invalid_report')
  q.requireInput(report.status === 'verified', 'status_not_certifiable')
  const build = BUILDERS[report.request.op]
  q.requireInput(Boolean(build), 'op_not_certifiable')
  const cert = {
    format: FORMAT,
    version: 1,
    op: report.request.op,
    args: clone(report.request.args),
    result: clone(report.result),
    status: 'verified',
    claims: build(report.request.args, report.result)
  }
  q.requireInput(checkCertificate(cert).valid, 'uncertifiable_result')
  return cert
}
