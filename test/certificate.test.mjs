import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import {certify} from '../src/certificate.mjs'
import {checkCertificate} from '../src/certificate-check.mjs'

// Certificado exportável: certify emite a partir de relatórios reais
// de verify; checkCertificate confere só com aritmética racional.
// Os casos de adulteração são obrigatórios: um verificador que aceita
// certificado mexido não verifica nada.

const call = (op, ...args) => verify({version: 1, op, args})
const O = ['0', '0'], X = ['3', '0'], Y = ['0', '4']

function certified(op, ...args) {
  const report = call(op, ...args)
  assert.equal(report.status, 'verified', op + ' deveria verificar')
  const cert = certify(report)
  assert.deepEqual(JSON.parse(JSON.stringify(cert)), cert)
  return cert
}

function expectValid(op, ...args) {
  const cert = certified(op, ...args)
  const verdict = checkCertificate(JSON.parse(JSON.stringify(cert)))
  assert.equal(verdict.valid, true, op + ': ' + verdict.diagnostic)
  assert.equal(verdict.diagnostic, 'ok')
  assert.deepEqual(verdict.result, cert.result)
  return cert
}

for (const [op, args] of [
  ['add', ['9007199254740993', '1']],
  ['add', ['1/2', '1/3']],
  ['sub', ['1', '3/2']],
  ['mul', ['-2/7', '7']],
  ['div', ['1/2', '2']],
  ['compare', ['1', '2/2']],
  ['compare', ['3', '2']],
  ['compare', ['2', '3']],
  ['pythagoras', ['3', '4', '5']],
  ['pythagoras', ['3', '4', '6']],
  ['pythagoras', ['5', '5', '7']],
  ['distance', [X, Y]],
  ['distance', [O, ['1', '1']]],
  ['distance', [O, ['2', '2']]],
  ['distance', [O, O]],
  ['distance', [O, ['3/7', '4/7']]],
  ['line', [X, Y]],
  ['triangleArea', [O, Y, X]],
  ['angle', [X, O, Y]],
  ['angle', [X, O, ['1', '1']]],
  ['angle', [X, O, ['-1', '1']]],
  ['angle', [X, O, ['-1', '0']]],
  ['angle', [X, O, X]],
  ['circleArea', [O, '3/2']],
  ['circleCircumference', [O, '3/2']],
  ['polygonArea', [[O, ['2', '0'], ['2', '2'], ['0', '2']]]],
  ['polygonArea', [[O, ['3/2', '0'], ['3/2', '1'], ['0', '1']]]],
  ['polygonPerimeter', [[O, ['3', '0'], ['0', '4']]]],
  ['polygonPerimeter', [[O, ['2', '0'], ['2', '2'], ['0', '2']]]],
  ['polygonPerimeter', [[O, ['1', '0'], ['0', '1']]]],
  ['polygonPerimeter', [[O, ['2', '0'], ['3', '1'], ['0', '1']]]],
  ['polygonPerimeter', [[O, ['1', '1'], ['2', '1'], ['3', '2'], ['0', '2']]]],
  ['compareRadicalSums', [['10', '11'], ['5', '18'], 128]],
  ['compareRadicalSums', [['2', '2'], ['8'], 64]],
  ['compareRadicalSums', [['9'], ['4'], 64]],
  ['compareRadicalSums', [['4'], ['9'], 64]],
  ['compareRadicalSums', [['2'], ['2'], 64]],
  ['compareRadicalSums', [['4'], ['1', '1', '1', '1'], 64]],
  ['compareRadicalSums', [[], [], 64]],
  ['compareRadicalSums', [['1/2'], ['1/3'], 64]]
]) {
  test('certificado válido: ' + op + ' ' + JSON.stringify(args).slice(0, 48), () => {
    expectValid(op, ...args)
  })
}

test('certify não altera o relatório nem o envelope v1', () => {
  const report = call('add', '1/2', '1/3')
  const before = JSON.stringify(report)
  certify(report)
  assert.equal(JSON.stringify(report), before)
})

for (const [op, args, code] of [
  ['hypothesis', ['AB = CD'], 'status_not_certifiable'],
  ['compareRadicalSums', [['10', '11'], ['5', '18'], 1], 'status_not_certifiable'],
  ['add', ['1'], 'status_not_certifiable'],
  ['angleMeasure', [X, O, Y, 64], 'op_not_certifiable'],
  ['decideNpc', [{}, {}, 64], 'status_not_certifiable']
]) {
  test('certify recusa ' + op + ' (' + code + ')', () => {
    assert.throws(() => certify(call(op, ...args)),
      error => error instanceof RangeError && error.message === code)
  })
}

test('certify recusa relatório malformado', () => {
  for (const bad of [null, {}, {status: 'verified'}, 'x']) {
    assert.throws(() => certify(bad),
      error => error instanceof RangeError && error.message === 'invalid_report')
  }
})

// --- Adulteração: cada certificado mexido precisa ser rejeitado. ---

const tamper = (cert, fn) => {
  const copy = JSON.parse(JSON.stringify(cert))
  fn(copy)
  return checkCertificate(copy)
}

test('adulteração: resultado alterado', () => {
  const cert = certified('add', '1/2', '1/3')
  assert.equal(tamper(cert, c => { c.result = '7/6' }).valid, false)
  const area = certified('polygonArea', [O, ['2', '0'], ['2', '2'], ['0', '2']])
  assert.equal(tamper(area, c => { c.result = '5' }).valid, false)
})

test('adulteração: conclusão inflada (falso vira verdadeiro, sinal trocado)', () => {
  const pyth = certified('pythagoras', '3', '4', '6')
  const flipped = tamper(pyth, c => { c.result = true })
  assert.equal(flipped.valid, false)
  assert.equal(flipped.diagnostic, 'conclusion_mismatch')
  const sums = certified('compareRadicalSums', ['9'], ['4'], 64)
  assert.equal(tamper(sums, c => { c.result = -1 }).valid, false)
})

test('adulteração: cota de radical trocada', () => {
  const sums = certified('compareRadicalSums', ['10', '11'], ['5', '18'], 128)
  const raised = tamper(sums, c => {
    const bound = c.claims.find(k => k.kind === 'sqrtBounds')
    bound.lower = bound.upper
    bound.upper = bound.lower
  })
  assert.equal(raised.valid, false)
  const per = certified('polygonPerimeter', [O, ['1', '0'], ['0', '1']])
  const swapped = tamper(per, c => {
    const bound = c.claims.find(k => k.kind === 'sqrtBounds')
    ;[bound.lower, bound.upper] = [bound.upper, bound.lower]
  })
  assert.equal(swapped.valid, false)
})

test('adulteração: afirmação removida', () => {
  const area = certified('polygonArea', [O, ['2', '0'], ['2', '2'], ['0', '2']])
  assert.equal(tamper(area, c => {
    c.claims = c.claims.filter(k => k.kind !== 'sum')
  }).valid, false)
  const sums = certified('compareRadicalSums', ['10', '11'], ['5', '18'], 128)
  assert.equal(tamper(sums, c => {
    c.claims = c.claims.filter(k => k.kind !== 'sqrtBounds')
  }).valid, false)
  const dist = certified('distance', O, ['1', '1'])
  assert.equal(tamper(dist, c => {
    c.claims = c.claims.filter(k => k.kind !== 'notSquare')
  }).valid, false)
})

test('adulteração: intervalo declarado estreitado no perímetro', () => {
  const per = certified('polygonPerimeter', [O, ['1', '0'], ['0', '1']])
  const narrowed = tamper(per, c => { c.result.interval.upper = c.result.interval.lower })
  assert.equal(narrowed.valid, false)
  assert.equal(narrowed.diagnostic, 'conclusion_mismatch')
})

test('adulteração: coeficiente da soma de radicais mexido', () => {
  const per = certified('polygonPerimeter', [O, ['2', '0'], ['3', '1'], ['0', '1']])
  assert.equal(tamper(per, c => { c.result.radicalSum[0].coefficient = '2' }).valid, false)
  const sums = certified('compareRadicalSums', ['2', '2'], ['8'], 64)
  assert.equal(tamper(sums, c => {
    c.claims.find(k => k.kind === 'radicalTerm').count = '1'
  }).valid, false)
})

test('adulteração: entrada trocada depois da emissão', () => {
  const area = certified('polygonArea', [O, ['2', '0'], ['2', '2'], ['0', '2']])
  assert.equal(tamper(area, c => { c.args[0][1] = ['3', '0'] }).valid, false)
  const angle = certified('angle', X, O, Y)
  assert.equal(tamper(angle, c => { c.args[2] = ['1', '1'] }).valid, false)
})

test('adulteração: identidade falsa injetada e afirmação extra', () => {
  const dist = certified('distance', O, ['1', '1'])
  assert.equal(tamper(dist, c => {
    c.claims.find(k => k.kind === 'notSquare').below = '2'
  }).valid, false)
  const sum = certified('add', '1/2', '1/3')
  const extra = tamper(sum, c => {
    c.claims.push({kind: 'arith', op: 'mul', a: '2', b: '3', result: '6'})
  })
  assert.equal(extra.valid, false)
})

test('adulteração: envelope do certificado mexido', () => {
  const cert = certified('add', '1/2', '1/3')
  assert.equal(tamper(cert, c => { c.status = 'hypothesis' }).valid, false)
  assert.equal(tamper(cert, c => { c.version = 2 }).valid, false)
  assert.equal(tamper(cert, c => { c.extra = true }).valid, false)
  assert.equal(tamper(cert, c => { c.op = 'angleMeasure' }).diagnostic, 'unsupported_certificate_op')
})

test('checkCertificate nunca lança exceção com lixo', () => {
  for (const junk of [null, undefined, 42, 'cert', [], {format: 'x'},
    {format: 'geo-notebook-certificate', version: 1, op: 'add', args: [], result: '0',
     status: 'verified', claims: [{kind: 'desconhecido'}]},
    {format: 'geo-notebook-certificate', version: 1, op: 'add', args: ['1', '2'], result: '3',
     status: 'verified', claims: [null]}]) {
    const verdict = checkCertificate(junk)
    assert.equal(verdict.valid, false)
    assert.ok(verdict.diagnostic)
  }
})

test('verificador é independente: certificate-check.mjs só importa rational.mjs', () => {
  const source = readFileSync(new URL('../src/certificate-check.mjs', import.meta.url), 'utf8')
  const imports = [...source.matchAll(/^import\s.+?from\s+'([^']+)'/gm)].map(m => m[1])
  assert.deepEqual(imports, ['./rational.mjs'])
  assert.ok(!/geometry|radicals|verify|pipeline|roots/.test(
    source.split('\n').filter(line => line.startsWith('import')).join('\n')))
})
