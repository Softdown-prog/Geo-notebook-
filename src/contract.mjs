import {requireInput} from './rational.mjs'

/** @typedef {{version: 1, op: string, args: unknown[]}} Request */
/** @typedef {'verified'|'hypothesis'|'invalid'|'unsupported'|'inconclusive'} Status */

export function validate(request) {
  requireInput(request && typeof request === 'object' && !Array.isArray(request)
    && ['version','op','args'].every(key => Object.hasOwn(request, key))
    && Object.keys(request).length === 3
    && request.version === 1 && typeof request.op === 'string'
    && /^[a-z][a-zA-Z0-9]{0,47}$/.test(request.op)
    && Array.isArray(request.args), 'invalid_request')
}

/** @param {Status} status */
export function report(request, status, rule, steps, result, diagnostic) {
  return {version: 1, request: request ?? null, status, rule, steps, result, diagnostic}
}
