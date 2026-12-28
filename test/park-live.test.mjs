import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {ParkSimulation, predictedWait} from '../examples/park-live/simulation.mjs'

function run(sim,limit=1800,observe=()=>{}){
  while(sim.tick<limit&&sim.stats.served<sim.visitors.length){
    sim.step();observe(sim)
  }
  return sim.snapshot()
}
function invariant(s){
  const members=new Set()
  for(const f of s.facilities.values()){
    for(const n of f.queue){
      assert.equal(n.status,'queued');assert.equal(n.facility,f.id)
      assert.ok(!members.has(n.id));members.add(n.id)
    }
    for(const {npc:n,startTick,endTick} of f.serving){
      assert.equal(n.status,'service');assert.equal(n.facility,f.id)
      assert.equal(endTick-startTick,f.serviceTicks);assert.ok(endTick>s.tick)
      assert.ok(!members.has(n.id));members.add(n.id)
    }
  }
  for(const n of s.visitors){
    assert.equal(members.has(n.id),['queued','service'].includes(n.status))
    assert.equal(n.visited.length,n.status==='done'?1:0)
    if(n.status!=='done')assert.equal(n.budget,n.preferredBudget)
    else assert.equal(Number(n.budget),Number(n.preferredBudget)-Number(s.facilities.get(n.visited[0]).price))
  }
}
test('parque: 24, 48 e 128 visitantes são atendidos, sem duplicação ou débito prematuro',()=>{
  for(const count of [24,48,128]){
    const s=new ParkSimulation({count})
    const snap=run(s,1800,invariant)
    assert.equal(snap.counts.done,count)
    assert.equal(snap.stats.verified,snap.stats.decisions)
    assert.equal(snap.stats.inconclusive,0)
    assert.ok(snap.stats.reroutes>0)
    assert.ok(snap.stats.maxQueue>0)
    assert.equal(Number(snap.stats.spent),snap.facilities.reduce((a,f)=>a+Number(f.revenue),0))
    assert.equal(snap.facilities.reduce((a,f)=>a+f.served,0),count)
  }
})
test('parque: repetição determinística, FIFO e intervalo entre entradas na mesma pista',()=>{
  const a=new ParkSimulation({count:48}),b=new ParkSimulation({count:48})
  const fifo=new Map([...a.facilities.keys()].map(id=>[id,[]]))
  const prior=new Map()
  const observed=run(a,1800,s=>{
    for(const event of s.events.filter(e=>e.tick===s.tick)){
      if(event.type==='queue')fifo.get(event.facility).push(event.npc)
      if(event.type==='service')assert.equal(fifo.get(event.facility).shift(),event.npc)
    }
    for(const f of s.facilities.values()){
      assert.ok(f.serving.length<=f.capacity)
      assert.deepEqual(f.queue.map(n=>n.id),fifo.get(f.id))
    }
    for(const n of s.visitors)if(n.status==='walking'&&n.move.startTick===s.tick){
      const key=n.move.from+'>'+n.move.to
      assert.ok(s.tick-(prior.get(key)??-2)>=2)
      prior.set(key,s.tick)
    }
  })
  assert.deepEqual(observed,run(b))
  assert.deepEqual(a.events,b.events)
})
test('parque: interdição durante travessia e recálculo em cruzamentos',()=>{
  const s=new ParkSimulation({count:48})
  s.run(10)
  const onRoad=s.visitors.filter(n=>n.move?.road==='entry-south')
  assert.ok(onRoad.length>0)
  s.setRoad('entry-south',true)
  s.run(20)
  assert.ok(onRoad.every(n=>n.move?.road!=='entry-south'))
  assert.ok(s.visitors.every(n=>n.move?.road!=='entry-south'))
  s.setRoad('entry-south',false)
  s.run(6)
  s.setRoad('west-cross',true)
  for(let i=0;i<60;i++){s.step();assert.ok(s.visitors.every(n=>n.move?.road!=='west-cross'||n.move.startTick<36))}
  s.setRoad('west-cross',false)
  const snap=run(s)
  assert.equal(snap.counts.done,48)
  assert.ok(snap.stats.reroutes>0)
})
test('parque: fechar bistrô libera fila, preserva atendimento e redireciona visitantes',()=>{
  const s=new ParkSimulation({count:48}),f=s.facilities.get('bistro')
  while(!f.queue.length&&s.tick<300)s.step()
  assert.ok(f.queue.length>0);assert.equal(f.serving.length,2)
  const queued=f.queue.slice(),active=f.serving.map(v=>v.npc)
  s.setFacility('bistro',false)
  assert.equal(f.queue.length,0);assert.equal(f.serving.length,2)
  for(const n of queued){assert.equal(n.status,'node');assert.equal(n.budget,n.preferredBudget)}
  const snap=run(s,1800,invariant)
  assert.equal(snap.counts.done,48)
  assert.ok(queued.every(n=>n.visited[0]==='snack'))
  assert.ok(active.every(n=>n.visited[0]==='bistro'))
  assert.ok(snap.stats.destinationChanges>0)
})
test('parque: capacidade reduzida sem cancelamento, previsão de espera e entradas inválidas',()=>{
  const s=new ParkSimulation({count:48}),f=s.facilities.get('bistro')
  while(f.serving.length<2&&s.tick<300)s.step()
  assert.equal(f.serving.length,2)
  s.setCapacity('bistro',1)
  assert.equal(f.serving.length,2)
  assert.equal(predictedWait(f,s.tick),Math.max(...f.serving.map(v=>v.endTick-s.tick))+f.queue.length*f.serviceTicks)
  assert.throws(()=>s.setCapacity('bistro',0),RangeError)
  assert.throws(()=>s.setRoad('missing',true),RangeError)
  assert.throws(()=>s.setFacility('bistro',1),RangeError)
  assert.throws(()=>s.run(-1),RangeError)
  assert.throws(()=>new ParkSimulation({count:129}),RangeError)
  assert.equal(s.addVisitors(128),80)
  assert.equal(s.addVisitors(1),0)
})
test('parque: HTML autônomo executa desenho e controles com DOM e Canvas simulados',()=>{
  const html=readFileSync(new URL('../examples/park-live/standalone.html',import.meta.url),'utf8')
  const callbacks=[],nodes=new Map(),calls=[]
  const ctx=new Proxy({}, {get:(o,k)=>o[k]??((...args)=>{calls.push(k)})})
  function node(tag='div'){
    return {tag,value:'',textContent:'',children:[],style:{},handlers:{},classList:{toggle(){}},
      append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items;if(items[0]?.tag==='option')this.value=items[0].value},
      addEventListener(type,fn){this.handlers[type]=fn},
      getContext(){return ctx},
      getBoundingClientRect(){return {left:0,top:0,width:960,height:600}},
      clientWidth:960}
  }
  for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes.set(id,node())
  nodes.get('population').value='48';nodes.get('speed').value='2'
  const document={getElementById:id=>nodes.get(id),createElement:node}
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1]
  vm.runInNewContext(script,{document,requestAnimationFrame:fn=>callbacks.push(fn)})
  const click=id=>nodes.get(id).handlers.click()
  assert.equal(nodes.get('pending').textContent,'48 aguardando entrada')
  click('play');assert.equal(nodes.get('play').textContent,'Continuar')
  click('step');assert.equal(nodes.get('clock').textContent,'00:01')
  assert.ok(Number(nodes.get('active').textContent)>0)
  click('road-toggle');assert.equal(nodes.get('roadTag').textContent,'16 vias abertas')
  click('facility-toggle');assert.equal(nodes.get('facility-toggle').textContent,'Abrir')
  nodes.get('capacity').value='4';click('capacity-apply')
  assert.ok(calls.includes('roundRect')&&calls.includes('arc')&&calls.includes('fillText'))
  click('spawn');assert.ok(Number.parseInt(nodes.get('pending').textContent)>40)
  click('reset');assert.equal(nodes.get('pending').textContent,'48 aguardando entrada')
  click('play');click('play')
  callbacks.shift()(0);callbacks.shift()(200)
  assert.ok(callbacks.length>0)
  const bars=()=>nodes.get('inspector').children.filter(row=>row.tag==='label')
  assert.equal(bars().length,3)
  const initial=bars()[1].children[0].value
  click('step')
  assert.ok(bars()[1].children[0].value>initial)
  nodes.get('mode').value='single'
  nodes.get('mode').handlers.change()
  assert.equal(bars().length,0)
  assert.equal(nodes.get('clock').textContent,'00:00')
})
