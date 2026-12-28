import {pathToFileURL} from 'node:url'
import {verify} from '../src/verify.mjs'
import * as q from '../src/rational.mjs'
import {createNpcDecisionPool} from '../src/queue/npc-batch.mjs'
import {createNpcDispatcher} from '../src/queue/npc-dispatch.mjs'

const node=(id,x,y)=>({id,point:[String(x),String(y)]})
const link=(from,to,traffic='0')=>({from,to,traffic})
const both=(a,b)=>[link(a,b),link(b,a)]
export function parkWorld() {
  return {
    nodes:[node('entry',0,-4),node('cross',0,0),node('west',-3,0),node('east',3,0),
      node('bistro',-6,4),node('snack',6,4),node('water',-3,-3),node('ride',6,0)],
    edges:[...both('entry','cross'),...both('cross','west'),...both('cross','east'),
      ...both('west','bistro'),...both('east','snack'),...both('west','water'),...both('east','ride')],
    facilities:[
      {id:'bistro',node:'bistro',kind:'food',price:'5',queue:'0'},
      {id:'snack',node:'snack',kind:'food',price:'2',queue:'2'},
      {id:'water',node:'water',kind:'drink',price:'2',queue:'1'},
      {id:'ride',node:'ride',kind:'fun',price:'7',queue:'3'}
    ]
  }
}

export function visitor(index) {
  const types=['food','drink','fun','food']
  const type=types[index%types.length]
  const needs={food:'10',drink:'10',fun:'10',[type]:'90'}
  const budget=index%4===3?'3':'10'
  return {id:'npc-'+String(index+1).padStart(2,'0'),start:'entry',needs,budget}
}

// Discrete demonstration: one edge per tick, all requests use the same
// snapshot. Extra traffic derives from occupancy; extra queue cost from
// prior arrivals. Service is instantaneous upon reaching a chosen facility.
function* parkTicks(count=24,maxTicks=10,maxBits=128,arrivalWaves=1) {
  if(!Number.isInteger(count)||count<1||count>128||
    !Number.isInteger(maxTicks)||maxTicks<1||maxTicks>32||
    !Number.isInteger(arrivalWaves)||arrivalWaves<1||arrivalWaves>4) throw new RangeError('simulation_domain')
  const base=parkWorld(),npcs=Array.from({length:count},(_,i)=>({...visitor(i),done:false,releaseTick:1+i%arrivalWaves}))
  const events=[],snapshots=[],stats={decisions:0,verified:0,inconclusive:0,comparisons:{},arrivals:0}
  let arrivalsByFacility=new Map()
  for(let tick=1;tick<=maxTicks&&!npcs.every(n=>n.done);tick++){
    const occupancy=new Map()
    for(const n of npcs) if(!n.done&&n.releaseTick<=tick) occupancy.set(n.start,(occupancy.get(n.start)??0)+1)
    const world={...base,edges:base.edges.map(e=>({...e,traffic:q.format(q.add(q.parse(e.traffic),
      {n:BigInt(occupancy.get(e.to)??0),d:4n}))})),
      facilities:base.facilities.map(f=>({...f,queue:String(Number(f.queue)+(arrivalsByFacility.get(f.id)??0))}))}
    snapshots.push({tick,occupancy:Object.fromEntries(occupancy),queues:Object.fromEntries(world.facilities.map(f=>[f.id,f.queue]))})
    const newArrivals=new Map()
    const active=npcs.filter(n=>!n.done&&n.releaseTick<=tick)
    const inputs=active.map(({id,done,releaseTick,...input})=>input)
    // All decisions see the same snapshot; apply only after the full barrier.
    const responses=inputs.length?yield {world,npcs:inputs,maxBits}:[]
    for(let i=0;i<active.length;i++) {
      const n=active[i],id=n.id,response=responses[i]
      stats.decisions++
      for(const step of response.steps) if(step.strategy) {
        stats.comparisons[step.strategy]=(stats.comparisons[step.strategy]??0)+1
      }
      if(response.status==='inconclusive') {
        stats.inconclusive++
        events.push({tick,id,at:n.start,status:response.status,action:'wait'})
        continue
      }
      if(response.status!=='verified') throw new Error('simulation_invalid_decision:'+response.diagnostic)
      stats.verified++
      const r=response.result
      events.push({tick,id,at:n.start,status:'verified',action:r.action,target:r.target,next:r.nextNode,
        intent:r.intention})
      if(r.action==='go') n.start=r.nextNode
      if(r.action==='arrived'){
        n.budget=r.remainingBudget
        n.needs[r.intention]='0'
        n.done=true
        n.destination=r.target
        stats.arrivals++
        newArrivals.set(r.target,(newArrivals.get(r.target)??0)+1)
      }
      if(r.action==='idle') n.done=true
    }
    arrivalsByFacility=newArrivals
  }
  const visitors=npcs.map(({id,start,budget,done,destination})=>({id,position:start,budget,done,destination:destination??null}))
  const byFacility={}
  for(const n of visitors) if(n.destination) byFacility[n.destination]=(byFacility[n.destination]??0)+1
  return {count,maxTicks,arrivalWaves,stats,byFacility,visitors,events,snapshots}
}

export function simulatePark(count=24,maxTicks=10,maxBits=128,arrivalWaves=1) {
  const ticks=parkTicks(count,maxTicks,maxBits,arrivalWaves)
  let state=ticks.next()
  while(!state.done) {
    const {world,npcs,maxBits}=state.value
    state=ticks.next(npcs.map(npc=>verify({version:1,op:'decideNpc',args:[world,npc,maxBits]})))
  }
  return state.value
}

export async function simulateParkWorkers(count=24,maxTicks=10,maxBits=128,arrivalWaves=1,workers=2) {
  const ticks=parkTicks(count,maxTicks,maxBits,arrivalWaves)
  const pool=createNpcDecisionPool({workers})
  try {
    let state=ticks.next()
    while(!state.done)state=ticks.next(await pool.run(state.value))
    return state.value
  }finally{await pool.close()}
}

export async function simulateParkAuto(count=24,maxTicks=10,maxBits=128,arrivalWaves=1,options={}) {
  const ticks=parkTicks(count,maxTicks,maxBits,arrivalWaves),dispatcher=createNpcDispatcher(options)
  const dispatch=[]
  try {
    let state=ticks.next()
    while(!state.done){
      const batch=await dispatcher.run(state.value)
      dispatch.push(batch.dispatch)
      state=ticks.next(batch.reports)
    }
    return {simulation:state.value,dispatch,cache:dispatcher.stats()}
  }finally{await dispatcher.close()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(simulatePark(Number(process.argv[2]??24),Number(process.argv[3]??10),128,Number(process.argv[4]??1)),null,2))
}
