import test from 'node:test'
import assert from 'node:assert/strict'
import {ParkSimulation} from '../examples/park-live/simulation.mjs'
import {priorities} from '../examples/park-live/needs.mjs'

const park=count=>new ParkSimulation({count,dynamic:true})
test('mudança de sede no cruzamento, atendimento e retomada da fome',()=>{
  const s=park(1),n=s.visitors[0]
  s.run(59)
  assert.equal(n.kind,'food')
  assert.ok(Number(n.needs.drink)>Number(n.needs.food))
  s.step()
  assert.equal(n.node,'top')
  assert.equal(n.previous.target,'water')
  assert.equal(n.kind,'drink')
  assert.equal(n.needs.drink,'95')
  s.run(121)
  assert.equal(n.status,'service')
  assert.equal(n.budget,'15')
  s.step()
  assert.deepEqual(n.visited,['water'])
  assert.equal(n.needs.drink,'0')
  assert.equal(n.kind,'food')
  assert.equal(n.budget,'13')
  assert.equal(s.finished,0)
})
test('limiar de ativação e margem de estabilidade preservam valores brutos',()=>{
  const n={kind:'food',previous:{},needs:{food:'51',drink:'58',fun:'34'}}
  assert.deepEqual(priorities(n),{food:'51',drink:'50',fun:'0'})
  assert.equal(n.needs.drink,'58')
  assert.throws(()=>new ParkSimulation({dynamic:1}),TypeError)
})
test('bloqueio total, saturação, reabertura e congelamento após conclusão',()=>{
  const s=park(4)
  s.setRoad('entry-south',true)
  s.run(500)
  for(const n of s.visitors){
    assert.equal(n.node,'entry')
    assert.deepEqual(Object.values(n.needs),['100','100','100'])
    assert.equal(n.budget,n.preferredBudget)
  }
  s.setRoad('entry-south',false)
  s.run(1200)
  assert.equal(s.finished,4)
  const before=structuredClone(s.visitors)
  s.run(20)
  assert.deepEqual(s.visitors,before)
})
test('128 visitantes, filas, limites e reconciliação por compra',()=>{
  const s=park(128)
  let watched=false
  while(s.finished<128&&s.tick<4000){
    s.step()
    for(const f of s.facilities.values()){
      for(const n of f.queue){
        assert.equal(n.kind,f.kind)
        assert.equal(n.status,'queued')
        if(n.waitSince+10===s.tick)watched=true
      }
    }
  }
  assert.ok(watched)
  assert.equal(s.finished,128)
  let sales=0,spent=0
  for(const n of s.visitors){
    assert.ok(n.visited.length===3||Number(n.budget)<2)
    assert.ok(n.visited.length<=3&&Number(n.budget)>=0)
    const paid=n.visited.reduce((sum,id)=>sum+Number(s.facilities.get(id).price),0)
    assert.equal(Number(n.preferredBudget)-paid,Number(n.budget))
    spent+=paid;sales+=n.visited.length
  }
  assert.equal(s.stats.served,sales)
  assert.equal(Number(s.stats.spent),spent)
  assert.equal(s.stats.decisions,s.stats.verified)
})
test('fechar a fonte preserva quem já é atendido e libera os demais sem cobrar',()=>{
  function replay(){
    const s=park(48)
    s.run(200)
    const f=s.facilities.get('water'),queue=f.queue.slice(),active=f.serving.slice()
    assert.ok(queue.length>0&&active.length>0)
    const balances=queue.map(n=>n.budget)
    s.setFacility('water',false)
    assert.ok(queue.every(n=>n.status==='node'))
    assert.deepEqual(queue.map(n=>n.budget),balances)
    assert.deepEqual(f.serving,active)
    s.setRoad('south-lw',true)
    s.run(150)
    assert.equal(f.queue.length+f.serving.length,0)
    s.setFacility('water',true)
    s.setRoad('south-lw',false)
    s.setCapacity('water',3)
    s.run(1000)
    assert.equal(s.finished,48)
    return s.snapshot()
  }
  assert.deepEqual(replay(),replay())
})
