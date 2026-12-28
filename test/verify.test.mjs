import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'

const call = (op,...args) => verify({version:1, op, args})
const O = ['0','0'], X = ['3','0'], Y = ['0','4']
const terms = [['2','x'],['1',''],['-1/2','x'],['0','y']]
const normal = [['1',''],['3/2','x']]

for (const [op,args,expected] of [
  ['add',['9007199254740993','1'],'9007199254740994'],
  ['sub',['1','3/2'],'-1/2'],
  ['mul',['-2/7','7'],'-2'],
  ['div',['1/2','2'],'1/4'],
  ['compare',['1','2/2'],0],
  ['simplify',[terms],normal],
  ['simplify',[[['2','x'],['-2','x']]],[]],
  ['equivalent',[terms,normal],true],
  ['equivalent',[terms,[]],false],
  ['distance',[X,Y],'5'],
  ['distance',[O,['1','1']],{sqrt:'2'}],
  ['distance',[O,['3/7','4/7']],'5/7'],
  ['distance',[O,O],'0'],
  ['line',[X,Y],['-4','-3','12']],
  ['triangleArea',[O,Y,X],'6'],
  ['angle',[X,O,Y],'right'],
  ['angle',[X,O,['1','1']],'acute'],
  ['angle',[X,O,['-1','1']],'obtuse'],
  ['angle',[X,O,['-1','0']],'straight'],
  ['angle',[X,O,X],'zero'],
  ['circleArea',[O,'3/2'],{piTimes:'9/4'}],
  ['circleCircumference',[O,'3/2'],{piTimes:'3'}],
  ['circleCircumference',[O,'2'],{piTimes:'4'}],
  ['polygonArea',[[O,['2','0'],['2','2'],['0','2']]],'4'],
  ['polygonPerimeter',[[O,['3','0'],['0','4']]],'12'],
  ['polygonPerimeter',[[O,['2','0'],['2','2'],['0','2']]],'8'],
  ['pythagoras',['3','4','5'],true],
  ['pythagoras',['3','4','6'],false]
]) {
  test(op + ' → ' + JSON.stringify(expected), () => {
    const response = call(op,...args)
    assert.deepEqual(JSON.parse(JSON.stringify(response)), response)
    assert.equal(response.status,'verified')
    assert.ok(response.rule && response.steps.length)
    assert.deepEqual(response.result,expected)
  })
}

for (const [op,args,code] of [
  ['line',[O,O],'coincident_points'],
  ['distance',[O,[1,2]],'invalid_rational'],
  ['angle',[O,O,X],'zero_vector'],
  ['triangleArea',[O,X,['1','0']],'degenerate_triangle'],
  ['circleArea',[O,'-1'],'invalid_radius'],
  ['circleCircumference',[O,'-1'],'invalid_radius'],
  ['circleCircumference',[O,'0'],'invalid_radius'],
  ['polygonArea',[[O,['1','1']]],'invalid_polygon'],
  ['polygonArea',[[O,['1','1'],['2','2']]],'degenerate_polygon'],
  ['polygonPerimeter',[[O,['1','1']]],'invalid_polygon'],
  ['pythagoras',['1','1','2'],'degenerate_triangle'],
  ['simplify',[[['2','x*y']]],'invalid_variable'],
  ['div',['1','0'],'division_by_zero'],
  ['add',['1'],'wrong_arity'],
  ['hypothesis',[' '],'invalid_statement']
]) {
  test(op + ' rejeita ' + code, () => {
    const response = call(op,...args)
    assert.equal(response.status,'invalid')
    assert.equal(response.diagnostic, code)
    assert.equal(response.result,null)
  })
}

test('envelope, hipótese e regra ausente', () => {
  for (const request of [null, {}, {version:2, op:'add', args:[]},
    {version:1, op:'add', args:['1','2'], result:'4'}]) {
    assert.equal(verify(request).status,'invalid')
  }
  assert.equal(call('hypothesis','AB = CD').status,'hypothesis')
  assert.equal(call('constructor').status,'unsupported')
})
