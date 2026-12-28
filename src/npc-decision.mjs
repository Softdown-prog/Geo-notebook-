import * as q from './rational.mjs'
import {point,squaredDistance} from './geometry.mjs'
import {compareCosts} from './cost-comparison.mjs'

const needs=['food','drink','fun']
const zero=()=>({n:0n,d:1n})
const one=()=>({n:1n,d:1n})
const byId=(a,b)=>a<b?-1:a>b?1:0
const square=x=>q.mul(x,x)
const optional=(obj,key,fallback)=>Object.hasOwn(obj,key)?obj[key]:fallback
function fields(value,required,optional,code) {
  q.requireInput(value!==null&&typeof value==='object'&&!Array.isArray(value)&&
    required.every(key=>Object.hasOwn(value,key))&&
    Object.keys(value).every(key=>required.includes(key)||optional.includes(key)),code)
}
function id(value) {
  q.requireInput(typeof value==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(value),'invalid_id')
  return value
}
function amount(value) {
  const x=q.parse(value)
  q.requireInput(x.n>=0n,'negative_cost')
  return x
}
function flag(value) {
  q.requireInput(typeof value==='boolean','invalid_flag')
  return value
}
function kind(value) {
  q.requireInput(needs.includes(value),'invalid_intention')
  return value
}
function list(value,max,code) {
  q.requireInput(Array.isArray(value)&&value.length<=max,code)
  return Array.from(value)
}

export function readWorld(input) {
  fields(input,['nodes','edges','facilities'],[],'invalid_world')
  const nodes=new Map()
  for(const node of list(input.nodes,32,'invalid_nodes')) {
    fields(node,['id','point'],[],'invalid_node')
    const key=id(node.id)
    q.requireInput(!nodes.has(key),'duplicate_node')
    nodes.set(key,point(node.point))
  }
  q.requireInput(nodes.size>0,'invalid_nodes')
  const edges=[],seen=new Set()
  for(const edge of list(input.edges,160,'invalid_edges')) {
    fields(edge,['from','to'],['traffic','closed'],'invalid_edge')
    const from=id(edge.from),to=id(edge.to)
    q.requireInput(from!==to&&nodes.has(from)&&nodes.has(to),'invalid_edge_endpoint')
    const key=from+'/'+to
    q.requireInput(!seen.has(key),'duplicate_edge')
    seen.add(key)
    edges.push({from,to,traffic:amount(optional(edge,'traffic','0')),
      closed:flag(optional(edge,'closed',false)),squared:squaredDistance(nodes.get(from),nodes.get(to))})
  }
  edges.sort((a,b)=>byId(a.from,b.from)||byId(a.to,b.to))
  const facilities=[],facilityIds=new Set()
  for(const f of list(input.facilities,32,'invalid_facilities')) {
    fields(f,['id','node','kind','price'],['queue','open'],'invalid_facility')
    const key=id(f.id),node=id(f.node)
    q.requireInput(nodes.has(node),'invalid_facility_node')
    q.requireInput(!facilityIds.has(key),'duplicate_facility')
    facilityIds.add(key)
    facilities.push({id:key,node,kind:kind(f.kind),price:amount(f.price),
      queue:amount(optional(f,'queue','0')),open:flag(optional(f,'open',true))})
  }
  facilities.sort((a,b)=>byId(a.id,b.id))
  return {nodes,edges,facilities}
}
export function readNpc(input) {
  fields(input,['start','needs','budget'],['intent','weights'],'invalid_npc')
  fields(input.needs,needs,[],'invalid_needs')
  const urgency=Object.fromEntries(needs.map(k=>{
    const n=amount(input.needs[k])
    q.requireInput(q.compare(n,q.parse('100'))<=0,'need_out_of_range')
    return [k,n]
  }))
  let weights={distance:one(),wait:one(),price:zero()}
  if(Object.hasOwn(input,'weights')) {
    fields(input.weights,['distance','wait','price'],[],'invalid_weights')
    weights=Object.fromEntries(Object.entries(input.weights).map(([k,v])=>[k,amount(v)]))
  }
  return {start:id(input.start),needs:urgency,budget:amount(input.budget),
    intent:input.intent==null?null:kind(input.intent),weights}
}
function reach(start,edges,reverse=false) {
  const reached=new Set([start]),queue=[start]
  for(let i=0;i<queue.length;i++) for(const e of edges) {
    const from=reverse?e.to:e.from,to=reverse?e.from:e.to
    if(from===queue[i]&&!reached.has(to)) {reached.add(to);queue.push(to)}
  }
  return reached
}
function plusEdge(label,e,npc) {
  const squared=q.mul(e.squared,square(npc.weights.distance))
  return {path:[...label.path,e.to],
    radicals:squared.n?[...label.radicals,squared]:label.radicals,
    penalty:q.add(label.penalty,q.mul(e.traffic,npc.weights.wait))}
}
function idle(reason) {
  return {action:'idle',reason,target:null,intention:null,nextNode:null,path:[],cost:null}
}
class Unresolved extends Error {}

/**
 * Deterministic target selection and directed shortest paths. Inputs already
 * validated by readWorld/readNpc. Returns null if exact ordering is undecided.
 */
export function decideNpc(world,npc,maxBits,steps=[],compare=compareCosts) {
  q.requireInput(world.nodes.has(npc.start),'unknown_start')
  const openEdges=world.edges.filter(e=>!e.closed)
  const reachable=reach(npc.start,openEdges)
  const eligibility=world.facilities.map(f=>{
    let reason=null
    if(!f.open) reason='closed'
    else if(!reachable.has(f.node)) reason='unreachable'
    else if(q.compare(f.price,npc.budget)>0) reason='unaffordable'
    else if(npc.intent!==null&&f.kind!==npc.intent) reason='different_intention'
    else if(npc.intent===null&&!npc.needs[f.kind].n) reason='no_need'
    return {id:f.id,kind:f.kind,priority:q.format(npc.needs[f.kind]),reason}
  })
  steps.push({phase:'eligibility',start:npc.start,reachable:[...reachable].sort(byId),facilities:eligibility})
  const eligible=world.facilities.filter((_,i)=>eligibility[i].reason===null)
  if(!eligible.length) return idle('no_eligible_destination')
  const highest=eligible.reduce((best,f)=>q.compare(npc.needs[f.kind],best)>0?npc.needs[f.kind]:best,zero())
  const targets=eligible.filter(f=>npc.intent!==null||q.compare(npc.needs[f.kind],highest)===0)
  steps.push({phase:'priority',intention:npc.intent,highestNeed:q.format(highest),targets:targets.map(f=>f.id)})
  // Ignore dead ends that cannot lead to any equally urgent destination.
  const relevant=new Set()
  for(const t of targets) for(const node of reach(t.node,openEdges,true)) relevant.add(node)
  const edges=openEdges.filter(e=>relevant.has(e.from)&&relevant.has(e.to))
  const labels=new Map([[npc.start,{path:[npc.start],radicals:[],penalty:zero()}]])
  const settled=new Set()
  const pending=new Set(targets.map(f=>f.node))
  function order(a,b,phase,first,second) {
    const result=compare(a,b,maxBits)
    steps.push({phase,first,second,...result})
    if(result.result===null) throw new Unresolved()
    return result.result
  }
  try {
    while(pending.size) {
      let node=null,label=null
      for(const key of [...labels.keys()].sort(byId)) {
        if(settled.has(key)) continue
        const current=labels.get(key)
        if(node===null||order(current,label,'frontier',key,node)<0) {node=key;label=current}
      }
      if(node===null) throw new Error('reachable_target_without_label')
      settled.add(node)
      pending.delete(node)
      steps.push({phase:'settled',node,path:label.path})
      if(!pending.size) break
      for(const e of edges) {
        if(e.from!==node||settled.has(e.to)) continue
        const next=plusEdge(label,e,npc),old=labels.get(e.to)
        if(!old||order(next,old,'relaxation',next.path,old.path)<0) labels.set(e.to,next)
      }
    }
    let chosen=null,chosenCost=null
    for(const f of targets) {
      const route=labels.get(f.node)
      const cost={...route,penalty:q.add(route.penalty,
        q.add(q.mul(npc.weights.wait,f.queue),q.mul(npc.weights.price,f.price)))}
      if(chosen===null||order(cost,chosenCost,'destination',f.id,chosen.id)<0) {
        chosen=f;chosenCost=cost
      }
    }
    const path=chosenCost.path
    const result={action:path.length===1?'arrived':'go',reason:'minimum_cost_at_priority',
      target:chosen.id,intention:chosen.kind,nextNode:path[1]??null,path,
      cost:{radicands:chosenCost.radicals.map(q.format),penalty:q.format(chosenCost.penalty)},
      price:q.format(chosen.price),remainingBudget:q.format(q.sub(npc.budget,chosen.price))}
    steps.push({phase:'decision',target:chosen.id,path,settledNodes:settled.size})
    return result
  } catch(error) {
    if(error instanceof Unresolved) return null
    throw error
  }
}
