import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {compareCosts} from '../src/cost-comparison.mjs'
import * as q from '../src/rational.mjs'
import {parkWorld,simulatePark} from '../examples/npc-park.mjs'

const call=(world,npc,bits=128)=>verify({version:1,op:'decideNpc',args:[world,npc,bits]})
const npc=(want='food',budget='10',extra={})=>({
  start:'cross',needs:{food:'10',drink:'10',fun:'10',[want]:'90'},budget,...extra})
const verified=r=>{assert.equal(r.status,'verified');return r.result}
const node=(id,x,y)=>({id,point:[String(x),String(y)]})
const road=(from,to,traffic='0',closed=false)=>({from,to,traffic,closed})
const goal={id:'facility',node:'goal',kind:'food',price:'1',queue:'0'}
const lanes=()=>({
  nodes:[node('cross',0,0),node('a',1,0),node('b',1,2),node('goal',2,0)],
  edges:[road('cross','a'),road('a','goal'),road('cross','b'),road('b','goal')],
  facilities:[{...goal}]
})

test('visitors at the same intersection choose their own intentions and budget',()=>{
  for(const [want,budget,target,next] of [['food','10','bistro','west'],['drink','10','water','west'],
    ['fun','10','ride','east'],['food','3','snack','east']]){
    const r=verified(call(parkWorld(),npc(want,budget)))
    assert.equal(r.target,target)
    assert.equal(r.nextNode,next)
    assert.equal(r.intention,want)
  }
})
test('explicit intention overrides urgency; no reachable eligible facility means idle',()=>{
  const r=verified(call(parkWorld(),npc('food','10',{intent:'fun'})))
  assert.equal(r.target,'ride')
  assert.equal(verified(call(parkWorld(),npc('food','1'))).action,'idle')
  const none=npc('food','10',{needs:{food:'0',drink:'0',fun:'0'}})
  assert.equal(verified(call(parkWorld(),none)).action,'idle')
  assert.equal(verified(call(parkWorld(),{...none,intent:'food'})).target,'bistro')
  assert.equal(verified(call(parkWorld(),npc('food','3',{intent:'fun'}))).action,'idle')
})
test('unavailable urgent target falls back to the next reachable need when no explicit intent',()=>{
  const world=parkWorld()
  world.facilities.find(f=>f.id==='ride').open=false
  const r=verified(call(world,npc('fun','10',{needs:{food:'40',drink:'20',fun:'100'}})))
  assert.equal(r.target,'bistro')
})
test('queue and price weights can change destination at the same urgency',()=>{
  const world=parkWorld()
  verified(call(world,npc()))
  world.facilities.find(f=>f.id==='bistro').queue='5'
  assert.equal(verified(call(world,npc())).target,'snack')
  assert.equal(verified(call(parkWorld(),npc('food','10',{weights:{distance:'1',wait:'1',price:'1'}}))).target,'snack')
})
test('road congestion and closure change the next edge to the same facility',()=>{
  const world=lanes()
  assert.deepEqual(verified(call(world,npc())).path,['cross','a','goal'])
  world.edges[0].traffic='10'
  assert.deepEqual(verified(call(world,npc())).path,['cross','b','goal'])
  world.edges[2].closed=true
  assert.deepEqual(verified(call(world,npc())).path,['cross','a','goal'])
  world.edges[0].closed=true
  assert.equal(verified(call(world,npc())).action,'idle')
})
test('visited facility returns arrived with purchase forecast, state remains immutable',()=>{
  const world=parkWorld(),input=npc('food','10',{start:'bistro'})
  const before=JSON.stringify([world,input])
  const r=verified(call(world,input))
  assert.equal(r.action,'arrived')
  assert.equal(r.nextNode,null)
  assert.equal(r.remainingBudget,'5')
  assert.equal(JSON.stringify([world,input]),before)
})
test('certified ties are deterministic even when input order changes',()=>{
  const world=lanes()
  world.nodes[2].point=['1','0']
  const a=call(world,npc())
  world.nodes.reverse();world.edges.reverse();world.facilities.reverse()
  const b=call(world,npc())
  assert.deepEqual(verified(a),verified(b))
  assert.deepEqual(a.result.path,['cross','a','goal'])
  assert.ok(a.steps.some(s=>s.strategy&&s.result===0))
})
test('directed graph and zero length edges do not create cycles',()=>{
  const world=lanes()
  world.nodes[1].point=['0','0']
  world.edges.push(road('a','cross'))
  assert.deepEqual(verified(call(world,npc())).path,['cross','a','goal'])
  assert.equal(verified(call(world,npc('food','10',{start:'goal'}))).action,'arrived')
  world.facilities[0].node='cross'
  assert.equal(verified(call(world,npc('food','10',{start:'goal'}))).action,'idle')
})
function nearWorld(rational=false){
  const M=10n**60n
  return {nodes:[node('cross',0,0),node('a-high',M,rational?'1/2':2),
    node('z-low',M,rational?'1/3':1),node('goal',2n*M,0)],
    edges:[road('cross','a-high'),road('a-high','goal'),road('cross','z-low'),road('z-low','goal')],
    facilities:[{...goal}]}
}
test('single radical routes compare exactly even at low precision',()=>{
  for(const rational of [false,true]){
    const r=call(nearWorld(rational),npc(),1)
    assert.equal(r.status,'verified')
    assert.deepEqual(r.result.path,['cross','z-low','goal'])
    assert.ok(r.steps.some(s=>s.strategy==='radical_exact'&&s.proof[0].kind==='squared_single_components'))
  }
})
function multiNearWorld(rational=false){
  const M=10n**60n
  return {nodes:[node('cross',0,0),node('a-high',M,rational?'1/2':1),
    node('z-low',M,rational?'1/3':2),node('goal',2n*M,rational?'5/4':5)],
    edges:[road('cross','a-high'),road('a-high','goal'),road('cross','z-low'),road('z-low','goal')],
    facilities:[{...goal}]}
}
test('near-equal sums of distinct geometric segments use directed moments',()=>{
  const r=call(multiNearWorld(),npc(),16)
  assert.deepEqual(verified(r).path,['cross','z-low','goal'])
  const comparison=r.steps.find(s=>s.phase==='relaxation'&&s.strategy==='radical_moments')
  assert.ok(comparison)
  assert.equal(comparison.moment.method,'directed-taylor')
  assert.equal(comparison.moment.order,1)
  assert.equal(comparison.moment.certificate.sign,comparison.result)
})
test('nontrivial unresolved rational geometry fails closed then refines',()=>{
  const low=call(multiNearWorld(true),npc(),16)
  assert.equal(low.status,'inconclusive')
  assert.equal(low.diagnostic,'precision_budget_exhausted')
  assert.equal(low.result,null)
  const high=call(multiNearWorld(true),npc(),512)
  assert.deepEqual(verified(high).path,['cross','a-high','goal'])
  assert.ok(high.steps.some(s=>s.strategy==='radical_refined'))
})
test('adaptive cost comparator uses the earlier sixth-order family',()=>{
  const N=10n**60n
  const cost=xs=>({radicals:xs.map(x=>({n:N+BigInt(x),d:1n})),penalty:q.parse('0')})
  const r=compareCosts(cost([1,1,8,8,15,15]),cost([0,3,5,11,13,16]),128)
  assert.equal(r.strategy,'radical_moments')
  assert.equal(r.moment.order,6)
  assert.equal(r.moment.method,'directed-taylor')
  assert.equal(r.result,1)
})
test('invalid worlds and NPC states produce explicit diagnostics',()=>{
  for(const mutate of [
    w=>w.nodes.push(w.nodes[0]),w=>w.edges.push(w.edges[0]),w=>w.edges[0].to='missing',
    w=>w.edges[0].traffic='-1',w=>w.edges[0].closed=null,w=>w.facilities[0].price='-2',
    w=>w.facilities[0].queue=null,w=>w.facilities[0].kind='unknown',w=>w.facilities[0].open='no']){
    const w=parkWorld();mutate(w);assert.equal(call(w,npc()).status,'invalid')
  }
  for(const input of [npc('food','-1'),npc('food','1',{start:'missing'}),
    npc('food','1',{needs:{food:'101',drink:'0',fun:'0'}}),
    npc('food','1',{weights:{distance:'-1',wait:'1',price:'0'}})])
    assert.equal(call(parkWorld(),input).status,'invalid')
  assert.equal(call(parkWorld(),npc(),0).status,'invalid')
})
test('24 visitors pass intersection and satisfy their selected need in discrete ticks',()=>{
  const r=simulatePark(24,10)
  assert.equal(r.stats.arrivals,24)
  assert.equal(r.stats.decisions,96)
  assert.equal(r.stats.verified,96)
  assert.deepEqual(r.byFacility,{bistro:6,water:6,ride:6,snack:6})
  assert.ok(r.events.some(e=>e.at==='cross'&&e.next==='west'))
  assert.ok(r.events.some(e=>e.at==='cross'&&e.next==='east'))
  assert.ok(r.visitors.every(n=>q.parse(n.budget).n>=0n))
  assert.deepEqual(simulatePark(24,10),r)
})
test('128 visitors all arrive with dynamic congestion and queue snapshots',()=>{
  const r=simulatePark(128,10)
  assert.equal(r.stats.arrivals,128)
  assert.equal(r.stats.verified,512)
  assert.equal(r.stats.inconclusive,0)
  assert.deepEqual(r.byFacility,{bistro:32,water:32,ride:32,snack:32})
})

test('staggered arrivals exercise queue snapshots while every visitor reaches a target',()=>{
  const r=simulatePark(128,10,128,3)
  assert.equal(r.stats.arrivals,128)
  assert.equal(r.snapshots.length,6)
  assert.ok(r.snapshots.some(s=>Number(s.queues.bistro)>0))
  assert.ok(r.snapshots[0].occupancy.entry<128)
  assert.equal(r.stats.inconclusive,0)
})

test('shortest route agrees with exhaustive simple paths on 30 deterministic small graphs',()=>{
  let seed=123
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  for(let trial=0;trial<30;trial++){
    const ids=['cross','a','b','c','goal'],coords=[0,1,2,3,4]
    const world={nodes:ids.map((id,i)=>node(id,coords[i],0)),edges:[],facilities:[{...goal}]}
    for(let i=0;i<ids.length;i++)for(let j=0;j<ids.length;j++){
      if(i===j)continue
      const required=j===i+1
      if(required||next()%3===0)world.edges.push(road(ids[i],ids[j],String(next()%7)))
    }
    let best=Infinity
    const visit=(id,seen,cost)=>{
      if(id==='goal'){best=Math.min(best,cost);return}
      for(const e of world.edges) if(e.from===id&&!seen.has(e.to)){
        const value=Math.abs(coords[ids.indexOf(id)]-coords[ids.indexOf(e.to)])+Number(e.traffic)
        visit(e.to,new Set([...seen,e.to]),cost+value)
      }
    }
    visit('cross',new Set(['cross']),0)
    const result=verified(call(world,npc()))
    let actual=0
    for(let i=1;i<result.path.length;i++){
      const from=result.path[i-1],to=result.path[i]
      const e=world.edges.find(e=>e.from===from&&e.to===to)
      assert.ok(e)
      actual+=Math.abs(coords[ids.indexOf(from)]-coords[ids.indexOf(to)])+Number(e.traffic)
    }
    assert.equal(actual,best)
  }
})
