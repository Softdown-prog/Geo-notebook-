import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkProportion, checkSlopeWithin, checkDistance, checkTriangleArea,
  checkAngleClass, checkSquare, checkPerimeter, gateReport,
} from '../src/pipeline.mjs'
import {verify} from '../src/verify.mjs'

// Testes do adaptador de pipeline (src/pipeline.mjs), escritos por Muse
// em 28/12/2026 a pedido de Rodrigo para a primeira execução da suíte com
// o adaptador incluído: 222 testes, 222 aprovados em Node 24.22.1,
// incluídos estes 15. Adicionados ao repositório em 28/12/2026.

test('proporcao: razoes iguais verificam true', () => {
  const r = checkProportion('1', '2', '2', '4')
  assert.equal(r.status, 'verified')
  assert.equal(r.result, true)
  assert.equal(r.diagnostic, 'ok')
})

test('proporcao: razoes diferentes verificam false sem bloquear', () => {
  const r = checkProportion('1', '2', '1', '3')
  assert.equal(r.status, 'verified')
  assert.equal(r.result, false)
  assert.equal(r.diagnostic, 'proportion_mismatch')
})

test('inclinação: no teto de 8/100 passa; acima refuta', () => {
  const dentro = checkSlopeWithin('8', '100', '8', '100')
  assert.equal(dentro.status, 'verified')
  assert.equal(dentro.result, true)
  const fora = checkSlopeWithin('9', '100', '8', '100')
  assert.equal(fora.status, 'verified')
  assert.equal(fora.result, false)
  assert.equal(fora.diagnostic, 'slope_above_max')
})

test('inclinação: corrida zero devolve o invalid da divisão', () => {
  const r = checkSlopeWithin('1', '0', '8', '100')
  assert.equal(r.status, 'invalid')
  assert.equal(r.result, null)
})

test('distancia: 3-4-5 exata e diagonal irracional como sqrt', () => {
  assert.equal(checkDistance(['0', '0'], ['3', '4']).result, '5')
  assert.deepEqual(checkDistance(['0', '0'], ['1', '1']).result, {sqrt: '2'})
})

test('area de triangulo 4 por 3 vale 6', () => {
  const r = checkTriangleArea(['0', '0'], ['4', '0'], ['0', '3'])
  assert.equal(r.status, 'verified')
  assert.equal(r.result, '6')
})

test('angulo em L classifica right', () => {
  const r = checkAngleClass(['1', '0'], ['0', '0'], ['0', '1'])
  assert.equal(r.status, 'verified')
  assert.equal(r.result, 'right')
})

test('esquadro: 3-4-5 true e 3-4-6 false', () => {
  assert.equal(checkSquare('3', '4', '5').result, true)
  assert.equal(checkSquare('3', '4', '6').result, false)
})

test('perimetro: quadrado de lado 2 soma 8', () => {
  const r = checkPerimeter([['0', '0'], ['2', '0'], ['2', '2'], ['0', '2']])
  assert.equal(r.status, 'verified')
  assert.equal(r.result, '8')
})

test('perimetro: lado irracional volta como soma formal exata com intervalo', () => {
  const r = checkPerimeter([['0', '0'], ['1', '0'], ['0', '1']])
  assert.equal(r.status, 'verified')
  assert.equal(r.diagnostic, 'ok')
  assert.deepEqual(r.result.radicalSum, [{base: '2', coefficient: '1'}])
  assert.equal(r.result.rational, '2')
  assert.equal(r.result.interval.bits, 64)
})

test('perimetro: menos de 3 pontos é invalid', () => {
  const r = checkPerimeter([['0', '0'], ['1', '1']])
  assert.equal(r.status, 'invalid')
  assert.equal(r.diagnostic, 'invalid_polygon')
})

test('portao: tudo verified true libera com ok', () => {
  const g = gateReport([
    {name: 'esquadro', report: checkSquare('3', '4', '5')},
    {name: 'rampa', report: checkSlopeWithin('8', '100', '8', '100')},
  ])
  assert.equal(g.status, 'verified')
  assert.equal(g.result, true)
  assert.equal(g.diagnostic, 'ok')
})

test('portao: uma refutada derruba o resultado e nomeia a checagem', () => {
  const g = gateReport([
    {name: 'esquadro', report: checkSquare('3', '4', '5')},
    {name: 'rampa', report: checkSlopeWithin('9', '100', '8', '100')},
  ])
  assert.equal(g.status, 'verified')
  assert.equal(g.result, false)
  assert.equal(g.diagnostic, 'refuted:rampa')
})

test('portao: perimetro irracional verificado não bloqueia o portão', () => {
  const g = gateReport([
    {name: 'esquadro', report: checkSquare('3', '4', '5')},
    {name: 'perimetro', report: checkPerimeter([['0', '0'], ['1', '0'], ['0', '1']])},
  ])
  assert.equal(g.status, 'verified')
  assert.equal(g.result, true)
  assert.equal(g.diagnostic, 'ok')
})

test('portao: checagem unsupported contamina o status e anula o resultado', () => {
  const desconhecida = verify({version: 1, op: 'regraInexistente', args: []})
  assert.equal(desconhecida.status, 'unsupported')
  const g = gateReport([
    {name: 'esquadro', report: checkSquare('3', '4', '5')},
    {name: 'desconhecida', report: desconhecida},
  ])
  assert.equal(g.status, 'unsupported')
  assert.equal(g.result, null)
  assert.equal(g.diagnostic, 'unknown_rule')
})

test('portao: lista vazia é invalid', () => {
  const g = gateReport([])
  assert.equal(g.status, 'invalid')
  assert.equal(g.diagnostic, 'empty_check_list')
})
