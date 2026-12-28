import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'

// Testes da op angleMeasure (src/angle-measure.mjs): medida de ângulo
// como intervalo racional certificado. As conferências usam só
// aritmética racional exata sobre os extremos devolvidos: largura do
// intervalo contra o orçamento de bits e contenção de valores
// conhecidos (45, 90, 135, 180 graus; cotas racionais em radianos).

const call = (a, b, c, bits = 64) => verify({version: 1, op: 'angleMeasure', args: [a, b, c, bits]})
const O = ['0', '0'], X = ['1', '0']

// Certificate fields may exceed the public input length limit.
function readBig(raw) {
  assert.match(raw, /^-?[0-9]+(?:\/[0-9]+)?$/)
  const [n, d = '1'] = raw.split('/')
  return {n: BigInt(n), d: BigInt(d)}
}
const width = iv => q.sub(readBig(iv.upper), readBig(iv.lower))
const budget = bits => ({n: 1n, d: 1n << BigInt(bits)})
const contains = (iv, value) =>
  q.compare(readBig(iv.lower), value) <= 0 && q.compare(readBig(iv.upper), value) >= 0
const inside = (iv, lo, hi) =>
  q.compare(readBig(iv.lower), lo) > 0 && q.compare(readBig(iv.upper), hi) < 0

test('angulo zero é exato, sem intervalo', () => {
  const r = call(X, O, ['2', '0'], 32)
  assert.equal(r.status, 'verified')
  assert.deepEqual(r.result, {
    radians: {lower: '0', upper: '0'},
    degrees: {lower: '0', upper: '0'}
  })
})

test('angulo reto: intervalo contém pi/2 e 90 graus, dentro do orçamento', () => {
  const r = call(X, O, ['0', '1'], 64)
  assert.equal(r.status, 'verified')
  assert.equal(r.rule, 'atan2_certified_interval')
  assert.ok(q.compare(width(r.result.radians), budget(64)) <= 0)
  assert.ok(q.compare(width(r.result.degrees), budget(64)) <= 0)
  assert.ok(inside(r.result.radians, q.parse('3/2'), q.parse('33/20')))
  assert.ok(contains(r.result.degrees, q.parse('90')))
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r)
})

test('45 graus: pi/4 em radianos e contenção exata em graus', () => {
  const r = call(X, O, ['1', '1'], 64)
  assert.ok(inside(r.result.radians, q.parse('7/10'), q.parse('4/5')))
  assert.ok(contains(r.result.degrees, q.parse('45')))
})

test('angulo raso: intervalo contém pi e 180 graus', () => {
  const r = call(X, O, ['-1', '0'], 64)
  assert.ok(inside(r.result.radians, q.parse('31/10'), q.parse('16/5')))
  assert.ok(contains(r.result.degrees, q.parse('180')))
})

test('obtuso de 135 graus: quadrante decidido pelo sinal do produto escalar', () => {
  const r = call(X, O, ['-1', '1'], 64)
  assert.ok(inside(r.result.radians, q.parse('23/10'), q.parse('12/5')))
  assert.ok(contains(r.result.degrees, q.parse('135')))
})

test('agudo pequeno: atan(1/10) entre 9/100 e 11/100 radianos', () => {
  const r = call(X, O, ['10', '1'], 64)
  assert.ok(inside(r.result.radians, q.parse('9/100'), q.parse('11/100')))
})

test('coordenadas fracionárias: mesmo ângulo de 45 graus', () => {
  const r = call(['1/2', '0'], O, ['1/2', '1/2'], 64)
  assert.equal(r.status, 'verified')
  assert.ok(contains(r.result.degrees, q.parse('45')))
})

test('refinamento: mais bits, intervalo estritamente mais estreito', () => {
  const coarse = call(X, O, ['1', '1'], 16)
  const fine = call(X, O, ['1', '1'], 128)
  assert.ok(q.compare(width(fine.result.radians), width(coarse.result.radians)) < 0)
  assert.ok(q.compare(width(fine.result.radians), budget(128)) <= 0)
  assert.ok(contains(coarse.result.degrees, q.parse('45')))
  assert.ok(contains(fine.result.degrees, q.parse('45')))
})

test('vértice degenerado e orçamento inválido são invalid', () => {
  for (const [a, b, c, bits, code] of [
    [O, O, X, 32, 'zero_vector'],
    [X, O, O, 32, 'zero_vector'],
    [X, O, ['0', '1'], 0, 'invalid_precision_budget'],
    [X, O, ['0', '1'], 4097, 'invalid_precision_budget'],
    [X, O, ['0', '1'], 1.5, 'invalid_precision_budget'],
    [X, O, ['0', '1'], '64', 'invalid_precision_budget']
  ]) {
    const r = call(a, b, c, bits)
    assert.equal(r.status, 'invalid')
    assert.equal(r.diagnostic, code)
    assert.equal(r.result, null)
  }
  assert.equal(verify({version: 1, op: 'angleMeasure', args: [X, O, ['0', '1']]}).diagnostic, 'wrong_arity')
})
