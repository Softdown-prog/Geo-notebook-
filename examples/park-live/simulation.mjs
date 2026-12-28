import {initNeeds,growNeeds,priorities} from './needs.mjs'
import {verify} from '../../src/verify.mjs'
import * as q from '../../src/rational.mjs'

export const HZ=10
export const SPEED=72
export const MAX_VISITORS=128
const HEADWAY=2, RETRY=5, DECISION_LIMIT=12
const pos=(id,x,y)=>({id,x,y,point:[String(x),String(y)]})
const road=(id,a,b,label)=>({id,a,b,label,closed:false})
const shop=(id,node,kind,label,price,capacity,seconds)=>({
  id,node,kind,label,price:String(price),capacity,serviceTicks:seconds*HZ,
  open:true,queue:[],serving:[],served:0,revenue:'0',maxQueue:0
})
export function parkLayout(){
  return {
    nodes:[
      pos('entry',480,542),pos('south',480,420),pos('cross',480,300),
      pos('west',265,300),pos('east',695,300),pos('nw',265,128),
      pos('ne',695,128),pos('top',480,128),pos('lw',265,420),pos('le',695,420),
      pos('bistro',118,128),pos('snack',842,128),pos('water',118,420),pos('ride',842,420)
    ],
    roads:[
      road('entry-south','entry','south','Entrada'),
      road('south-cross','south','cross','Alameda central'),
      road('west-cross','cross','west','Travessia oeste'),
      road('east-cross','cross','east','Travessia leste'),
      road('cross-top','cross','top','Alameda norte'),
      road('south-lw','south','lw','Sul oeste'),
      road('south-le','south','le','Sul leste'),
      road('lw-west','lw','west','Caminho oeste'),
      road('le-east','le','east','Caminho leste'),
      road('west-nw','west','nw','Norte oeste'),
      road('east-ne','east','ne','Norte leste'),
      road('nw-top','nw','top','Jardim norte oeste'),
      road('top-ne','top','ne','Jardim norte leste'),
      road('nw-bistro','nw','bistro','Acesso bistrô'),
      road('ne-snack','ne','snack','Acesso lanchonete'),
      road('lw-water','lw','water','Acesso bebidas'),
      road('le-ride','le','ride','Acesso atração')
    ],
    facilities:[
      shop('bistro','bistro','food','Bistrô Verde',5,2,4),
      shop('snack','snack','food','Lanche da Praça',2,2,3),
      shop('water','water','drink','Fonte Azul',2,1,3),
      shop('ride','ride','fun','Carrossel',7,2,5)
    ]
  }
}
const laneKey=(from,to)=>from+'>'+to
const types=['food','drink','fun','food']
function makeVisitor(index,releaseTick){
  const kind=types[index%types.length]
  return {id:'NPC-'+String(index+1).padStart(3,'0'),kind,preferredBudget:index%4===3?'3':'10',
    budget:index%4===3?'3':'10',needs:{food:'0',drink:'0',fun:'0',[kind]:'90'},
    status:'pending',node:'entry',releaseTick,readyAt:releaseTick,plan:null,
    previous:null,move:null,facility:null,visited:[],decisions:0,reroutes:0,waitSince:null}
}
function requireInt(n,min,max,name){
  if(!Number.isInteger(n)||n<min||n>max) throw new RangeError(name)
}
function minIndex(values){
  let index=0
  for(let i=1;i<values.length;i++)if(values[i]<values[index])index=i
  return index
}
/** Predicted ticks before another visitor could start service. */
export function predictedWait(f,tick){
  const remaining=f.serving.map(s=>Math.max(0,s.endTick-tick))
  while(remaining.length<f.capacity)remaining.push(0)
  // Capacity may be reduced while service is underway; do not preempt.
  remaining.sort((a,b)=>a-b)
  const slots=remaining.slice(Math.max(0,remaining.length-f.capacity))
  for(let i=0;i<f.queue.length;i++)slots[minIndex(slots)]+=f.serviceTicks
  return Math.min(...slots)
}

export class ParkSimulation {
  constructor({count=48,maxBits=128,dynamic=false}={}){
    requireInt(count,1,MAX_VISITORS,'visitor_count')
    requireInt(maxBits,1,4096,'precision')
    if(typeof dynamic!=='boolean')throw new TypeError('dynamic')
    this.dynamic=dynamic
    this.finished=0
    this.changes=0
    const layout=parkLayout()
    this.nodes=new Map(layout.nodes.map(n=>[n.id,n]))
    this.roads=layout.roads
    this.facilities=new Map(layout.facilities.map(f=>[f.id,f]))
    this.visitors=[]
    this.tick=0;this.maxBits=maxBits;this.revision=0
    this.laneReady=new Map()
    this.events=[]
    this.stats={decisions:0,verified:0,inconclusive:0,reroutes:0,destinationChanges:0,
      served:0,maxQueue:0,comparisons:0,momentCertificates:0,spent:'0'}
    this.addVisitors(count)
  }
  log(type,text,npc=null,details={}){
    this.events.push({tick:this.tick,type,text,npc,...details})
    if(this.events.length>200)this.events.shift()
  }
  addVisitors(count){
    requireInt(count,1,MAX_VISITORS,'visitor_count')
    const available=MAX_VISITORS-this.visitors.length
    const n=Math.min(count,available)
    const last=this.visitors.at(-1)?.releaseTick??0
    const start=Math.max(this.tick+1,last+2)
    for(let i=0;i<n;i++){
      const index=this.visitors.length
      const visitor=makeVisitor(index,start+i*2)
      if(this.dynamic)initNeeds(visitor,index)
      this.visitors.push(visitor)
    }
    if(n)this.log('spawn',n+' novos visitantes')
    return n
  }
  setRoad(id,closed){
    const r=this.roads.find(r=>r.id===id)
    if(!r||typeof closed!=='boolean')throw new RangeError('road_state')
    if(r.closed===closed)return
    r.closed=closed;this.revision++
    this.log('road',r.label+(closed?' interditada':' liberada'),null,{road:id,closed})
  }
  setFacility(id,open){
    const f=this.facilities.get(id)
    if(!f||typeof open!=='boolean')throw new RangeError('facility_state')
    if(f.open===open)return
    f.open=open;this.revision++
    if(!open){
      for(const n of f.queue){
        n.status='node';n.facility=null;n.waitSince=null;n.readyAt=this.tick+1;n.plan=null
      }
      f.queue.length=0
    }
    this.log('facility',f.label+(open?' abriu':' fechou'),null,{facility:id,open})
  }
  setCapacity(id,capacity){
    const f=this.facilities.get(id)
    if(!f)throw new RangeError('facility_state')
    requireInt(capacity,1,4,'capacity')
    if(f.capacity===capacity)return
    f.capacity=capacity;this.revision++
    this.log('facility',f.label+' · '+capacity+' vagas',null,{facility:id,capacity})
  }
  edge(from,to){return this.roads.find(r=>(r.a===from&&r.b===to)||(r.b===from&&r.a===to))}
  world(){
    const load=new Map()
    for(const n of this.visitors)if(n.status==='walking'){
      const key=laneKey(n.move.from,n.move.to)
      load.set(key,(load.get(key)??0)+1)
    }
    const edges=this.roads.flatMap(r=>[[r.a,r.b],[r.b,r.a]].map(([from,to])=>({
      from,to,closed:r.closed,traffic:String((load.get(laneKey(from,to))??0)*9)
    })))
    const facilities=[...this.facilities.values()].map(f=>({
      id:f.id,node:f.node,kind:f.kind,price:f.price,open:f.open,
      // Convert waiting ticks to distance cost using the nominal walking speed.
      queue:q.format({n:BigInt(predictedWait(f,this.tick)*SPEED),d:BigInt(HZ)})
    }))
    return {nodes:[...this.nodes.values()].map(n=>({id:n.id,point:n.point})),edges,facilities}
  }
  completeServices(){
    for(const f of this.facilities.values()){
      const active=[]
      for(const service of f.serving){
        if(service.endTick>this.tick){active.push(service);continue}
        const n=service.npc
        n.budget=q.format(q.sub(q.parse(n.budget),q.parse(service.price)))
        n.needs[f.kind]='0';n.status='done';n.waitSince=null
        n.visited.push(f.id);f.served++;this.stats.served++
        if(this.dynamic&&n.visited.length<3&&q.compare(q.parse(n.budget),q.parse('2'))>=0){
          n.status='node';n.readyAt=this.tick;n.facility=null
          n.previous=null;n.plan=null
        }else this.finished++
        f.revenue=q.format(q.add(q.parse(f.revenue),q.parse(service.price)))
        this.stats.spent=q.format(q.add(q.parse(this.stats.spent),q.parse(service.price)))
        this.log('served',n.id+' atendido em '+f.label,n.id,{facility:f.id})
      }
      f.serving=active
    }
  }
  beginServices(){
    for(const f of this.facilities.values()){
      while(f.open&&f.serving.length<f.capacity&&f.queue.length){
        const n=f.queue.shift()
        n.status='service';n.waitSince=null
        f.serving.push({npc:n,startTick:this.tick,endTick:this.tick+f.serviceTicks,price:f.price})
        this.log('service',n.id+' iniciou atendimento',n.id,{facility:f.id})
      }
    }
  }
  arrive(n){
    n.node=n.move.to;n.move=null;n.status='node';n.readyAt=this.tick
    // Reevaluate even when a previously planned path remains traversable.
    n.plan=null
  }
  depart(n){
    const next=n.plan?.nextNode
    if(!next)return false
    const edge=this.edge(n.node,next)
    if(!edge||edge.closed){n.plan=null;n.readyAt=this.tick+1;return false}
    const key=laneKey(n.node,next)
    if((this.laneReady.get(key)??0)>this.tick)return false
    const a=this.nodes.get(n.node),b=this.nodes.get(next)
    const duration=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)*HZ/SPEED))
    this.laneReady.set(key,this.tick+HEADWAY)
    n.move={from:n.node,to:next,startTick:this.tick,endTick:this.tick+duration,road:edge.id}
    n.status='walking';return true
  }
  decide(n,world){
    const response=verify({version:1,op:'decideNpc',args:[world,{
      start:n.node,needs:this.dynamic?priorities(n):n.needs,budget:n.budget,intent:this.dynamic?null:n.kind
    },this.maxBits]})
    n.decisions++;this.stats.decisions++
    for(const s of response.steps)if(s.strategy){
      this.stats.comparisons++
      if(s.strategy==='radical_moments')this.stats.momentCertificates++
    }
    n.readyAt=this.tick+RETRY
    if(response.status==='inconclusive'){
      this.stats.inconclusive++;n.plan=null
      this.log('wait',n.id+' aguarda precisão suficiente',n.id);return
    }
    if(response.status!=='verified')throw new Error('park_decision:'+response.diagnostic)
    this.stats.verified++
    const r=response.result
    if(r.action==='idle'){n.plan=null;n.previous=null;return}
    if(this.dynamic&&n.kind!==r.intention){
      this.changes++;n.changes++
      const names={food:'fome',drink:'sede',fun:'diversão'}
      this.log('need',n.id+' · '+names[n.kind]+' → '+names[r.intention],n.id,
        {from:n.kind,to:r.intention,at:n.node,needs:{...n.needs}})
      n.kind=r.intention
    }
    if(n.previous){
      const index=n.previous.path.indexOf(n.node)
      const expected=index>=0?n.previous.path[index+1]:null
      const newTarget=n.previous.target!==r.target
      const newEdge=expected!=null&&expected!==r.nextNode
      if(newTarget||newEdge){
        n.reroutes++;this.stats.reroutes++
        if(newTarget)this.stats.destinationChanges++
        this.log('reroute',n.id+' recalculou o caminho',n.id,{
          at:n.node,oldTarget:n.previous.target,target:r.target,oldNext:expected??null,next:r.nextNode})
      }
    }
    n.previous={target:r.target,path:r.path.slice()}
    if(r.action==='arrived'){
      const f=this.facilities.get(r.target)
      if(!f.open){n.plan=null;return}
      n.status='queued';n.facility=f.id;n.waitSince=this.tick;n.plan=null
      f.queue.push(n)
      f.maxQueue=Math.max(f.maxQueue,f.queue.length)
      this.stats.maxQueue=Math.max(this.stats.maxQueue,f.queue.length)
      this.log('queue',n.id+' entrou na fila · '+f.label,n.id,{facility:f.id,position:f.queue.length})
      return
    }
    n.plan={nextNode:r.nextNode,revision:this.revision,target:r.target,path:r.path}
    this.depart(n)
  }
  step(){
    this.tick++
    if(this.dynamic)for(const n of this.visitors){
      if(n.status!=='pending'&&n.status!=='done'&&(this.tick-n.releaseTick)%HZ===0)growNeeds(n)
    }
    this.completeServices()
    for(const n of this.visitors){
      if(n.status==='pending'&&n.releaseTick<=this.tick){n.status='node';n.readyAt=this.tick}
      if(n.status==='walking'&&n.move.endTick<=this.tick)this.arrive(n)
    }
    this.beginServices()
    const world=this.world()
    let used=0
    const waiting=this.visitors.filter(n=>n.status==='node').sort((a,b)=>a.readyAt-b.readyAt||a.id.localeCompare(b.id))
    for(const n of waiting){
      if(n.plan&&(n.plan.revision!==this.revision||n.readyAt<=this.tick)){
        n.plan=null;n.readyAt=this.tick
      }
      if(n.plan){this.depart(n);continue}
      if(n.readyAt>this.tick||used>=DECISION_LIMIT)continue
      used++;this.decide(n,world)
    }
    this.beginServices()
  }
  counts(){
    const result={pending:0,node:0,walking:0,queued:0,service:0,done:0}
    for(const n of this.visitors)result[n.status]++
    return result
  }
  snapshot(){
    return {...(this.dynamic?{finished:this.finished,changes:this.changes}:{}),tick:this.tick,counts:this.counts(),stats:{...this.stats},
      facilities:[...this.facilities.values()].map(f=>({id:f.id,open:f.open,capacity:f.capacity,
        queue:f.queue.map(n=>n.id),serving:f.serving.map(s=>s.npc.id),served:f.served,
        revenue:f.revenue,maxQueue:f.maxQueue,waitTicks:predictedWait(f,this.tick)}))}
  }
  run(ticks){requireInt(ticks,0,100000,'tick_count');for(let i=0;i<ticks;i++)this.step();return this.snapshot()}
}
