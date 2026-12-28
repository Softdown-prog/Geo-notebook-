import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'

// Testes das ops polygonArea e polygonPerimeter (src/geometry.mjs).
// O perímetro irracional é conferido por reprodução independente:
// elevando ao quadrado os extremos do intervalo certificado (um único
// radical) ou comparando a soma de radicais com os extremos via a op
// compareRadicalSums do próprio contrato (vários radicais).

const area = points => verify({version: 1, op: 'polygonArea', args: [points]})
const perimeter = points => verify({version: 1, op: 'polygonPerimeter', args: [points]})
const square = x => q.mul(x, x)

test('area: quadrado em ordem horária usa o módulo e expõe a soma com sinal', () => {
  const r = area([['0', '0'], ['0', '2'], ['2', '2'], ['2', '0']])
  assert.equal(r.status, 'verified')
  assert.equal(r.result, '4')
  assert.equal(r.steps[0].signedSum, '-8')
})

test('area: retângulo fracionário e pentágono casa', () => {
  assert.equal(area([['0', '0'], ['3/2', '0'], ['3/2', '1'], ['0', '1']]).result, '3/2')
  assert.equal(area([['0', '0'], ['4', '0'], ['4', '3'], ['2', '5'], ['0', '3']]).result, '16')
})

test('area: entradas inválidas e polígono degenerado', () => {
  for (const [points, code] of [
    [[['0', '0'], ['1', '1']], 'invalid_polygon'],
    ['não-lista', 'invalid_polygon'],
    [[['0', '0'], ['1', '1'], ['2', '2']], 'degenerate_polygon'],
    [[['0', '0'], ['1', '1'], 'x'], 'invalid_point'],
    [[['0', '0'], ['1', '1'], [1, 2]], 'invalid_rational']
  ]) {
    const r = area(points)
    assert.equal(r.status, 'invalid')
    assert.equal(r.diagnostic, code)
    assert.equal(r.result, null)
  }
})

test('perimetro: triângulo 3-4-5 e quadrado colapsam para racional', () => {
  assert.equal(perimeter([['0', '0'], ['3', '0'], ['0', '4']]).result, '12')
  assert.equal(perimeter([['0', '0'], ['2', '0'], ['2', '2'], ['0', '2']]).result, '8')
})

test('perimetro: 2 + sqrt(2) como soma formal, com intervalo reproduzível', () => {
  const r = perimeter([['0', '0'], ['1', '0'], ['0', '1']])
  assert.equal(r.status, 'verified')
  assert.equal(r.rule, 'radical_sum_of_sides')
  assert.deepEqual(r.result.radicalSum, [{base: '2', coefficient: '1'}])
  assert.equal(r.result.rational, '2')
  assert.equal(r.result.interval.bits, 64)
  const lower = q.sub(q.parse(r.result.interval.lower), q.parse('2'))
  const upper = q.sub(q.parse(r.result.interval.upper), q.parse('2'))
  assert.ok(lower.n > 0n && upper.n > 0n)
  assert.ok(q.compare(square(lower), q.parse('2')) < 0)
  assert.ok(q.compare(square(upper), q.parse('2')) > 0)
  assert.ok(q.compare(q.sub(upper, lower), q.parse('1/1000000000000')) < 0)
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r)
})

test('perimetro: losango de lados sqrt(5) vira um grupo só, sem parte racional', () => {
  const r = perimeter([['0', '0'], ['2', '1'], ['4', '0'], ['2', '-1']])
  assert.deepEqual(r.result.radicalSum, [{base: '5', coefficient: '4'}])
  assert.equal(r.result.rational, undefined)
  const lower = q.parse(r.result.interval.lower)
  const upper = q.parse(r.result.interval.upper)
  assert.ok(q.compare(square(lower), q.parse('80')) < 0)
  assert.ok(q.compare(square(upper), q.parse('80')) > 0)
})

test('perimetro: classes de razão quadrada fundem sqrt(2), sqrt(8) e sqrt(18)', () => {
  const r = perimeter([['0', '0'], ['1', '1'], ['3', '3']])
  assert.deepEqual(r.result.radicalSum, [{base: '2', coefficient: '6'}])
  const lower = q.parse(r.result.interval.lower)
  const upper = q.parse(r.result.interval.upper)
  assert.ok(q.compare(square(lower), q.parse('72')) < 0)
  assert.ok(q.compare(square(upper), q.parse('72')) > 0)
})

test('perimetro: dois radicais distintos conferidos por compareRadicalSums', () => {
  const r = perimeter([['0', '0'], ['1', '1'], ['3', '0']])
  assert.deepEqual(r.result.radicalSum, [
    {base: '2', coefficient: '1'},
    {base: '5', coefficient: '1'}
  ])
  assert.equal(r.result.rational, '3')
  // value = 3 + sqrt(2) + sqrt(5); the interval must satisfy
  // sqrt(2) + sqrt(5) between (lower - 3) and (upper - 3), both positive.
  const sign = (bound, offset) => {
    const rest = q.sub(q.parse(bound), q.parse(offset))
    assert.ok(rest.n > 0n)
    return verify({version: 1, op: 'compareRadicalSums',
      args: [['2', '5'], [q.format(square(rest))], 128]}).result
  }
  assert.equal(sign(r.result.interval.lower, '3'), 1)
  assert.equal(sign(r.result.interval.upper, '3'), -1)
})

test('perimetro: vértice repetido contribui lado zero e não quebra a soma', () => {
  // O lado irracional é sqrt(8) sozinho na sua classe: a forma normal
  // do núcleo (radicals.mjs) mantém o radicando como base, sem
  // fatoração — 1*sqrt(8), e não 2*sqrt(2).
  const r = perimeter([['0', '0'], ['2', '0'], ['2', '0'], ['0', '2']])
  assert.equal(r.status, 'verified')
  assert.deepEqual(r.result.radicalSum, [{base: '8', coefficient: '1'}])
  assert.equal(r.result.rational, '4')
})

test('perimetro: menos de três vértices é invalid', () => {
  const r = perimeter([['0', '0'], ['1', '1']])
  assert.equal(r.status, 'invalid')
  assert.equal(r.diagnostic, 'invalid_polygon')
})
