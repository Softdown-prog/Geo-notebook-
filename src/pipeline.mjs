import {verify} from './verify.mjs'
import {report} from './contract.mjs'

/** @typedef {{version: 1, request: object|null, status: string, rule: string|null, steps: object[], result: unknown, diagnostic: string}} Report */
/** @typedef {{name: string, report: Report}} NamedCheck */

/**
 * Adaptador da etapa de Validação do pipeline de renders da Softdown:
 * Estudo/Planta -> Validação -> Receita -> Render -> Crítica.
 *
 * Cada checagem de planta é composta somente de pedidos do contrato JSON
 * v1 executados por `verify`; nenhuma operação matemática nova é
 * implementada aqui e o núcleo não é alterado. Relatórios compostos usam
 * o envelope de `report` (contract.mjs) com `request` nulo, regra
 * prefixada por `pipeline_` e as subverificações registradas nas etapas.
 * A semântica é a do contrato: `verified` com resultado `false` refuta a
 * relação checada; fora de `verified`, o resultado é nulo e o
 * diagnóstico explica o bloqueio.
 */

const SEVERITY = {verified: 0, hypothesis: 1, unsupported: 2, inconclusive: 3, invalid: 4}

const call = (op, args) => verify({version: 1, op, args})

/**
 * Proporção entre duas razões: a/b == c/d, por divisão exata e
 * comparação dos quocientes. `equivalent` não se aplica aqui: ele
 * compara expressões afins, não razões.
 * @returns {Report} verified com resultado booleano.
 */
export function checkProportion(a, b, c, d) {
  const left = call('div', [a, b])
  if (left.status !== 'verified') return left
  const right = call('div', [c, d])
  if (right.status !== 'verified') return right
  const cmp = call('compare', [left.result, right.result])
  if (cmp.status !== 'verified') return cmp
  const equal = cmp.result === 0
  return report(null, 'verified', 'pipeline_proportion',
    [{left: left.result}, {right: right.result}, {compare: cmp.result}],
    equal, equal ? 'ok' : 'proportion_mismatch')
}

/**
 * Inclinação dentro do teto: rise/run <= maxRise/maxRun, em racionais
 * exatos. Exemplo de teto: 8/100 (8%, NBR 9050). Denominador nulo volta
 * como o relatório `invalid` da própria divisão.
 * @returns {Report} verified com resultado booleano.
 */
export function checkSlopeWithin(rise, run, maxRise, maxRun) {
  const slope = call('div', [rise, run])
  if (slope.status !== 'verified') return slope
  const ceiling = call('div', [maxRise, maxRun])
  if (ceiling.status !== 'verified') return ceiling
  const cmp = call('compare', [slope.result, ceiling.result])
  if (cmp.status !== 'verified') return cmp
  const within = cmp.result <= 0
  return report(null, 'verified', 'pipeline_slope_within',
    [{slope: slope.result}, {ceiling: ceiling.result}, {compare: cmp.result}],
    within, within ? 'ok' : 'slope_above_max')
}

/**
 * Distância entre dois pontos da planta (op `distance`).
 * @returns {Report} resultado racional, ou {"sqrt": ...} se irracional.
 */
export function checkDistance(a, b) {
  return call('distance', [a, b])
}

/**
 * Área do triângulo de vértices a, b, c da planta (op `triangleArea`).
 * @returns {Report} resultado racional.
 */
export function checkTriangleArea(a, b, c) {
  return call('triangleArea', [a, b, c])
}

/**
 * Classe do ângulo ABC, com vértice em b (op `angle`): o contrato
 * classifica (zero, acute, right, obtuse, straight). A medida numérica
 * certificada, quando necessária, é a op `angleMeasure` do contrato.
 * @returns {Report} resultado com a classe do ângulo.
 */
export function checkAngleClass(a, b, c) {
  return call('angle', [a, b, c])
}

/**
 * Esquadro pitagórico: a^2 + b^2 == c^2, na ordem dada (op `pythagoras`).
 * @returns {Report} verified com resultado booleano.
 */
export function checkSquare(a, b, c) {
  return call('pythagoras', [a, b, c])
}

/**
 * Perímetro exato de polígono fechado (o último vértice liga ao
 * primeiro), pela op `polygonPerimeter` do contrato. Lado racional
 * soma no total racional; lado irracional entra na soma formal exata
 * de radicais, acompanhada de intervalo certificado — sem degradação
 * para `unsupported` e sem aproximação solta.
 * @returns {Report} verified com o perímetro racional (string) ou com
 * o objeto {"radicalSum": [...], "interval": {...}} (e "rational"
 * quando há parte racional não nula).
 */
export function checkPerimeter(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return report(null, 'invalid', 'pipeline_perimeter', [], null, 'invalid_polygon')
  }
  const exact = call('polygonPerimeter', [points])
  if (exact.status !== 'verified') return exact
  return report(null, 'verified', 'pipeline_perimeter',
    [{perimeter: exact.result}], exact.result, 'ok')
}

/**
 * Portão de planta: agrega checagens nomeadas num único relatório.
 * Só libera a receita com status `verified` e resultado `true`: basta
 * uma checagem refutada (`verified` com resultado `false`) para o
 * resultado ser `false`, e basta uma checagem não verificada para o
 * status geral ser o pior status presente (ordem de severidade:
 * verified, hypothesis, unsupported, inconclusive, invalid). As
 * checagens, com seus relatórios do contrato, ficam nas etapas.
 * @param {NamedCheck[]} checks
 * @returns {Report}
 */
export function gateReport(checks) {
  if (!Array.isArray(checks) || checks.length === 0) {
    return report(null, 'invalid', 'pipeline_gate', [], null, 'empty_check_list')
  }
  const entries = []
  for (const entry of checks) {
    const name = entry && typeof entry.name === 'string' && entry.name ? entry.name : null
    const rep = entry ? entry.report : null
    if (!name || !rep || typeof rep !== 'object' || !Object.hasOwn(SEVERITY, rep.status)) {
      return report(null, 'invalid', 'pipeline_gate', entries, null, 'invalid_check_entry')
    }
    entries.push({name, report: rep})
  }
  let status = 'verified'
  for (const entry of entries) {
    if (SEVERITY[entry.report.status] > SEVERITY[status]) status = entry.report.status
  }
  const refuted = entries
    .filter(e => e.report.status === 'verified' && e.report.result === false)
    .map(e => e.name)
  const passed = status === 'verified' && refuted.length === 0
  const diagnostic = passed ? 'ok'
    : status !== 'verified'
      ? entries.find(e => e.report.status === status).report.diagnostic
      : 'refuted:' + refuted.join(',')
  return report(null, status, 'pipeline_gate', entries,
    status === 'verified' ? passed : null, diagnostic)
}
