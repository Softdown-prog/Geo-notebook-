import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

test('calculadora autônoma: presets, entrada inválida, contato sem atravessar parede',()=>{
  const html=readFileSync(new URL('../examples/projectile-lab/standalone.html',import.meta.url),'utf8')
  const calls=[],nodes=new Map()
  const ctx=new Proxy({}, {get:(o,k)=>o[k]??((...args)=>calls.push(k))})
  for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes.set(id,{value:'',textContent:'',dataset:{},handlers:{},width:880,height:470,
    addEventListener(type,fn){this.handlers[type]=fn},getContext(){return ctx}})
  for(const [id,v] of Object.entries({vx:'12',vy:'7',gravity:'-5',wind:'3',drag:'1/4',dt:'1/12',count:'48',scene:'wall'}))nodes.get(id).value=v
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{document:{getElementById:id=>nodes.get(id)}})
  const click=id=>nodes.get(id).handlers.click()
  const r=()=>JSON.parse(nodes.get('json').textContent)
  const submit=()=>nodes.get('controls').handlers.submit({preventDefault(){}})
  assert.equal(r().status,'verified')
  click('thin')
  assert.equal(r().result.status,'hit')
  assert.deepEqual(r().result.impact.range,['1/2','1/2'])
  assert.equal(nodes.get('status').dataset.state,'hit')
  assert.ok(calls.includes('arc')&&calls.includes('lineTo'))
  click('free')
  assert.equal(r().result.status,'clear')
  assert.equal(r().result.completed,48)
  nodes.get('dt').value='0';submit()
  assert.equal(nodes.get('status').dataset.state,'invalid')
  assert.equal(r().diagnostic,'invalid_time_step')
  click('windy');assert.equal(r().status,'verified')
})
