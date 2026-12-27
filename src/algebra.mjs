import {parse, add, format, requireInput} from './rational.mjs'

// Each term is [coefficient, variable]. The empty name denotes a constant.
export function simplify(expression) {
  requireInput(Array.isArray(expression) && expression.length <= 64, 'invalid_expression')
  const sums = new Map()
  for (const term of expression) {
    requireInput(Array.isArray(term) && term.length === 2, 'invalid_term')
    const [coefficient, name] = term
    requireInput(typeof name === 'string' && /^(?:[a-zA-Z][a-zA-Z0-9_]{0,31})?$/.test(name), 'invalid_variable')
    const value = add(sums.get(name) ?? parse('0'), parse(coefficient))
    if (value.n === 0n) sums.delete(name)
    else sums.set(name, value)
  }
  return [...sums.keys()].sort().map(name => [format(sums.get(name)), name])
}
