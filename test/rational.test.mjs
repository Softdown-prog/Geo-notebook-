import test from 'node:test'
import assert from 'node:assert/strict'
import {parse, format, add, sub, mul, div, compare} from '../src/rational.mjs'

test('sinal, redução e zero', () => {
  assert.equal(format(parse('10/-15')), '-2/3')
  assert.equal(format(parse('-0/-4')), '0')
})
test('operações e comparação exatas', () => {
  const a = parse('1/3'), b = parse('1/2')
  assert.equal(format(add(a,b)), '5/6')
  assert.equal(format(sub(a,b)), '-1/6')
  assert.equal(format(mul(a,b)), '1/6')
  assert.equal(format(div(a,b)), '2/3')
  assert.equal(compare(a,b), -1)
  assert.equal(compare(a,parse('2/6')), 0)
  assert.equal(compare(parse('9007199254740993'),parse('9007199254740992')), 1)
})
test('entradas inválidas e divisão por zero', () => {
  for (const bad of [0, null, '1.3','/2','1/0',' 1','1'.repeat(129)]) {
    assert.throws(() => parse(bad), RangeError)
  }
  assert.throws(() => div(parse('1'),parse('0')), /division_by_zero/)
})
