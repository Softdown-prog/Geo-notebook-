import {registerEconomy} from './economy.mjs'
import {registerConcurrencyLab} from './concurrency-lab.mjs'
import {registerCalibration} from './performance-calibration.mjs'
import {registerPerformance} from './performance.mjs'
import {registerRigid} from './rigid-dynamics.mjs'
import {registerGameMotion} from './game-motion.mjs'
import {registerPhysics} from './physics-scene.mjs'
import {registerProjectile} from './projectile.mjs'
import {registerTerrain} from './terrain.mjs'
import {registerTerrainEffects} from './terrain-effects.mjs'
import {registerHydrology} from './hydrology.mjs'
import {registerProceduralTerrain} from './procedural-terrain.mjs'
import {registerMie} from './mie-scattering.mjs'
import {registerSymbolicMoments} from './symbolic-moments.mjs'
import {registerMultiBaseMoments} from './multibase-symbolic.mjs'
import {registerRenderEffects} from './render-effects.mjs'
import {registerMaps} from './maps.mjs'
import {registerSmooth} from './smooth.mjs'
import {registerRig} from './rig.mjs'
import {registerAffine} from './affine.mjs'
import {readSurface,renderCheck} from './surface.mjs'
import {register3D} from './geometry3d.mjs'
import {readMesh,meshVolume} from './mesh3d.mjs'
import * as q from './rational.mjs'
import * as geo from './geometry.mjs'
import {simplify} from './algebra.mjs'
import {readRadicands,readPrecision,compareRadicalSums} from './radicals.mjs'
import {angleMeasure} from './angle-measure.mjs'
import {validate, report} from './contract.mjs'
import {readWorld,readNpc,decideNpc} from './npc-decision.mjs'

const rules = new Map()
registerPerformance(rules)
registerCalibration(rules)
registerConcurrencyLab(rules)
registerEconomy(rules)
register3D(rules)
registerRig(rules)
registerMaps(rules)
registerTerrain(rules)
registerTerrainEffects(rules)
registerHydrology(rules)
registerProceduralTerrain(rules)
registerMie(rules)
registerSymbolicMoments(rules)
registerMultiBaseMoments(rules)
registerRenderEffects(rules)
registerProjectile(rules)
registerPhysics(rules)
registerRigid(rules)
registerGameMotion(rules)
registerSmooth(rules)
registerAffine(rules,readSurface,meshVolume)
rules.set('renderCheck',['surface_contacts_and_normals',[readSurface],renderCheck])
rules.set('meshVolume',['oriented_triangle_sum_over_six',[readMesh],meshVolume])
for (const [op, formula] of Object.entries({
  add: 'a+b', sub: 'a-b', mul: 'a*b', div: 'a/b', compare: 'sign(a-b)'
})) {
  rules.set(op, [formula, [q.parse,q.parse], (a,b,steps) => {
    steps.push({reduced: [q.format(a),q.format(b)]})
    const value = q[op](a,b)
    return op === 'compare' ? value : q.format(value)
  }])
}

rules.set('simplify', ['collect_like_terms', [simplify], (terms,steps) => {
  steps.push({normalForm: terms})
  return terms
}])
rules.set('equivalent', ['equal_coefficients', [simplify,simplify], (a,b,steps) => {
  steps.push({normalForms: [a,b]})
  return JSON.stringify(a) === JSON.stringify(b)
}])

rules.set('compareRadicalSums', ['radical_square_classes_and_dyadic_bounds',
  [readRadicands,readRadicands,readPrecision], compareRadicalSums])

rules.set('decideNpc', ['npc_priority_and_exact_cost_routes',
  [readWorld,readNpc,readPrecision], decideNpc])

const p = geo.point
rules.set('distance', ['segment_length', [p,p], geo.distance])
rules.set('line', ['line_through_points', [p,p], geo.line])
rules.set('triangleArea', ['abs(det)/2', [p,p,p], geo.triangle])
rules.set('angle', ['dot_and_collinearity', [p,p,p], geo.angle])
rules.set('angleMeasure', ['atan2_certified_interval', [p,p,p,readPrecision], angleMeasure])
rules.set('circleArea', ['pi*r^2', [p,q.parse], geo.circle])
rules.set('circleCircumference', ['2*pi*r', [p,q.parse], geo.circumference])
rules.set('polygonArea', ['shoelace_abs_sum_over_2', [geo.readPolygon], geo.polygonArea])
rules.set('polygonPerimeter', ['radical_sum_of_sides', [geo.readPolygon], geo.polygonPerimeter])
rules.set('pythagoras', ['a^2+b^2=c^2', [q.parse,q.parse,q.parse], geo.pythagoras])

function runVerification(request,npcCompare) {
  const steps = []
  let rule = null
  try {
    validate(request)
    const {op,args} = request
    if (op === 'hypothesis') {
      q.requireInput(args.length === 1 && typeof args[0] === 'string' && args[0].trim(), 'invalid_statement')
      return report(request, 'hypothesis', null, steps, null, 'unproven')
    }
    const definition = rules.get(op)
    if (!definition) return report(request, 'unsupported', null, steps, null, 'unknown_rule')
    const [name, readers, calculate] = definition
    q.requireInput(args.length === readers.length, 'wrong_arity')
    const values = readers.map((read,i) => read(args[i]))
    rule = name
    const result = op==='decideNpc'&&npcCompare ? calculate(...values, steps,npcCompare) : calculate(...values, steps)
    if((op==='compareSymbolicRadicalSums'||op==='compareMultiBaseRadicalSums'||op==='multiBaseMagnitude')&&result===null)
      return report(request,'inconclusive',rule,steps,null,steps.at(-1)?.diagnostic??'symbolic_bound_inconclusive')
    if (['compareRadicalSums','decideNpc'].includes(op) && result === null) {
      return report(request, 'inconclusive', rule, steps, null, 'precision_budget_exhausted')
    }
    return report(request, 'verified', rule, steps, result, 'ok')
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    if(request?.op==='mieScatter'&&error.message==='mie_numerical_failure')
      return report(request,'inconclusive',rule,steps,null,error.message)
    return report(request, 'invalid', rule, steps, null, error.message)
  }
}

/** Public entry point for decoded JSON. */
export function verify(request) {return runVerification(request)}

/** Internal execution hook; the queue supplies only the exact cost memo. */
export function verifyWithNpcComparator(request,compare) {
  return runVerification(request,compare)
}
