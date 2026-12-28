import * as q from './rational.mjs'
import {vector,format3,add3,sub3,scale3,dot3} from './geometry3d.mjs'
import {integerRoot} from './roots.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1'),two=q.parse('2'),half=q.parse('1/2')
const axes=[0,1,2]
const origin=()=>[zero,zero,zero]
const isZero=v=>v.every(x=>x.n===0n)
const neg=x=>q.sub(zero,x)
const min=(a,b)=>q.compare(a,b)<=0?a:b
const max=(a,b)=>q.compare(a,b)>=0?a:b
const between=(x,a,b)=>q.compare(x,a)>=0&&q.compare(x,b)<=0
const integer=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b
const fits=x=>q.format(x).split('/').every(s=>s.replace('-','').length<=128)
const computed=x=>{const [n,d='1']=x.split('/');return {n:BigInt(n),d:BigInt(d)}}
const stateFits=s=>[...s.position,...s.velocity].every(fits)
function nonnegative(raw){
  const x=q.parse(raw);check(x.n>=0n,'negative_game_parameter');return x
}
function positive(raw){
  const x=q.parse(raw);check(x.n>0n,'invalid_time_step');return x
}
function fraction(raw){
  const x=nonnegative(raw);check(q.compare(x,one)<=0,'coefficient_out_of_range');return x
}
function duration(raw){
  const x=nonnegative(raw);return x
}
function stepsCount(n){
  check(integer(n,1,512),'invalid_projectile_steps');return n
}
function speed(v){
  const s=dot3(v,v),a=integerRoot(s.n),b=integerRoot(s.d)
  return {speedSquared:q.format(s),speed:a*a===s.n&&b*b===s.d?q.format({n:a,d:b}):{sqrt:q.format(s)}}
}
export function readProjectileState(raw){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'invalid_projectile_state')
  return {position:vector(raw.position),velocity:vector(raw.velocity)}
}
function showState(s){
  return {position:format3(s.position),velocity:format3(s.velocity),...speed(s.velocity)}
}
export function readProjectileEnvironment(raw){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'invalid_projectile_environment')
  const v=k=>raw[k]===undefined?origin():vector(raw[k])
  return {gravity:v('gravity'),wind:v('wind'),windAcceleration:v('windAcceleration'),
    drag:raw.drag===undefined?zero:nonnegative(raw.drag)}
}
function environments(raw){
  check(Array.isArray(raw)&&integer(raw.length,1,512),'invalid_projectile_environments')
  return Array.from(raw,readProjectileEnvironment)
}
function acceleration(s,env,h){
  // The explicit update for relative wind speed is non-oscillating
  // without other forces when 0 <= drag*h <= 1.
  check(q.compare(q.mul(env.drag,h),one)<=0,'drag_step_too_large')
  return add3(add3(env.gravity,env.windAcceleration),scale3(sub3(env.wind,s.velocity),env.drag))
}
// Exact constant-acceleration arc in arbitrary game units.
export function projectileAt(s,a,t){
  return {position:add3(add3(s.position,scale3(s.velocity,t)),scale3(a,q.mul(half,q.mul(t,t)))),
    velocity:add3(s.velocity,scale3(a,t))}
}
function readColliders(raw){
  check(Array.isArray(raw)&&raw.length<=64,'invalid_projectile_colliders')
  const ids=new Set()
  return Array.from(raw,b=>{
    check(b&&typeof b.id==='string'&&b.id.length>0&&b.id.length<=64&&!ids.has(b.id),'invalid_collider_id')
    const lo=vector(b.min),hi=vector(b.max)
    check(axes.every(i=>q.compare(lo[i],hi[i])<=0),'invalid_collider_bounds')
    ids.add(b.id);return {id:b.id,lo,hi}
  })
}
function readCollisionOptions(raw){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'invalid_collision_options')
  const depth=raw.depth??18
  check(integer(depth,0,24),'invalid_collision_depth')
  return {boxes:readColliders(raw.boxes),depth}
}
const inside=(p,b)=>axes.every(i=>between(p[i],b.lo[i],b.hi[i]))
function hitAt(s,a,t,boxes){
  const state=projectileAt(s,a,t),hits=boxes.filter(b=>inside(state.position,b))
  if(!hits.length)return null
  return {time:q.format(t),state:showState(state),obstacles:hits.map(b=>b.id),
    boundaries:hits.map(b=>({id:b.id,normals:axes.flatMap(i=>{
      const out=[]
      for(const [edge,sign] of [[b.lo[i],'-1'],[b.hi[i],'1']]){
        if(q.compare(state.position[i],edge)===0)out.push(axes.map(j=>j===i?sign:'0'))
      }
      return out
    })}))}
}
function exactHit(witness,visited){
  return {status:'hit',method:'rational_contact',range:[witness.time,witness.time],
    candidates:witness.obstacles,witness,visited}
}
// Linear segment versus closed AABBs. A point on an edge counts as contact.
function linearImpact(s,a,h,boxes){
  let first=null
  for(const b of boxes){
    let lo=zero,hi=h
    for(const i of axes){
      const v=s.velocity[i],p=s.position[i]
      if(!v.n){if(!between(p,b.lo[i],b.hi[i])){lo=one;hi=zero;break}continue}
      const r=q.div(q.sub(b.lo[i],p),v),t=q.div(q.sub(b.hi[i],p),v)
      lo=max(lo,min(r,t));hi=min(hi,max(r,t))
      if(q.compare(lo,hi)>0)break
    }
    if(q.compare(lo,hi)<=0&&(first===null||q.compare(lo,first)<0))first=lo
  }
  return first===null?{status:'clear',method:'linear_slabs',visited:boxes.length}:
    {...exactHit(hitAt(s,a,first,boxes),boxes.length),method:'linear_slabs'}
}
function coordinate(p,v,a,t){
  return q.add(q.add(p,q.mul(v,t)),q.mul(a,q.mul(half,q.mul(t,t))))
}
// Every extreme of a scalar quadratic is at an endpoint or its critical time.
function sweptBounds(s,a,l,h){
  return axes.map(i=>{
    const p=s.position[i],v=s.velocity[i],acc=a[i]
    const x=coordinate(p,v,acc,l),y=coordinate(p,v,acc,h)
    let lo=min(x,y),hi=max(x,y)
    if(acc.n){
      const t=q.div(neg(v),acc)
      if(between(t,l,h)){
        const z=coordinate(p,v,acc,t);lo=min(lo,z);hi=max(hi,z)
      }
    }
    return [lo,hi]
  })
}
const overlaps=(bounds,b)=>axes.every(i=>q.compare(bounds[i][0],b.hi[i])<=0&&q.compare(bounds[i][1],b.lo[i])>=0)
function rationalRoots(p,v,a,boundary){
  const c=q.sub(p,boundary)
  if(!a.n)return v.n?[q.div(neg(c),v)]:[]
  // a*t^2/2 + v*t + c = 0, discriminant v^2-2*a*c.
  const disc=q.sub(q.mul(v,v),q.mul(two,q.mul(a,c)))
  if(disc.n<0n)return []
  const n=integerRoot(disc.n),d=integerRoot(disc.d)
  if(n*n!==disc.n||d*d!==disc.d)return null
  const r={n,d}
  return [q.div(q.sub(neg(v),r),a),q.div(q.add(neg(v),r),a)]
}
function terminalWitness(s,a,l,h,boxes){
  const times=new Map()
  const add=t=>{if(between(t,l,h))times.set(q.format(t),t)}
  add(q.mul(half,q.add(l,h)));add(h)
  // Exact rational plane roots include isolated grazing/contact with a
  // zero-thickness virtual wall even when no sampled endpoint is inside.
  for(const b of boxes)for(const i of axes)for(const plane of [b.lo[i],b.hi[i]]){
    for(const t of rationalRoots(s.position[i],s.velocity[i],a[i],plane)??[])add(t)
  }
  for(const t of [...times.values()].sort(q.compare)){
    const witness=hitAt(s,a,t,boxes)
    if(witness)return witness
  }
  return null
}
// If every reachable box boundary has only rational roots (or is
// constant), the first contact of a continuous arc with a closed box
// must be at t=0 or one of those roots. No subdivision is necessary.
function rationalBoundaryImpact(s,a,h,boxes){
  const bounds=sweptBounds(s,a,zero,h)
  let first=null,visited=0
  for(const b of boxes){
    if(!overlaps(bounds,b))continue
    const times=new Map([['0',zero]])
    for(const i of axes)for(const plane of [b.lo[i],b.hi[i]]){
      if(!between(plane,...bounds[i]))continue
      const roots=rationalRoots(s.position[i],s.velocity[i],a[i],plane)
      if(roots===null)return null
      for(const t of roots)if(between(t,zero,h))times.set(q.format(t),t)
    }
    for(const t of [...times.values()].sort(q.compare)){
      visited++
      if(inside(projectileAt(s,a,t).position,b)){
        if(first===null||q.compare(t,first)<0)first=t
        break
      }
    }
  }
  return first===null?{status:'clear',method:'rational_boundary_roots',visited}:
    {...exactHit(hitAt(s,a,first,boxes),visited),method:'rational_boundary_roots'}
}
// Chronological branch-and-bound: every earlier returned-clear interval
// is certified disjoint. A bracket is never presented as an exact TOI.
export function projectileImpact(s,a,h,{boxes,depth}){
  if(!boxes.length)return {status:'clear',method:'empty_scene',visited:0}
  if(isZero(a))return linearImpact(s,a,h,boxes)
  const exact=rationalBoundaryImpact(s,a,h,boxes)
  if(exact)return exact
  const stack=[[zero,h,0,boxes]]
  let visited=0
  while(stack.length){
    const [l,r,level,possible]=stack.pop()
    if(++visited>8192)return {status:'review',method:'quadratic_interval',
      range:[q.format(l),q.format(r)],candidates:possible.map(b=>b.id),witness:null,visited:visited-1,diagnostic:'collision_visit_budget'}
    const bounds=sweptBounds(s,a,l,r),candidates=possible.filter(b=>overlaps(bounds,b))
    if(!candidates.length)continue
    const start=hitAt(s,a,l,candidates)
    if(start)return exactHit(start,visited)
    if(level===depth||q.compare(l,r)===0){
      const witness=terminalWitness(s,a,l,r,candidates)
      return {status:witness?'hit':'review',method:'quadratic_interval',
        range:[q.format(l),witness?.time??q.format(r)],candidates:candidates.map(b=>b.id),
        witness,visited,...(!witness?{diagnostic:'collision_depth_budget'}:{})}
    }
    const m=q.mul(half,q.add(l,r))
    stack.push([m,r,level+1,candidates],[l,m,level+1,candidates])
  }
  return {status:'clear',method:'quadratic_interval',visited}
}
function launch(direction,magnitude,steps){
  check(q.compare(dot3(direction,direction),one)===0,'direction_not_unit')
  steps.push({unitDirection:format3(direction),magnitude:q.format(magnitude)})
  const velocity=scale3(direction,magnitude)
  return {velocity:format3(velocity),...speed(velocity)}
}
function bounce(v,n,restitution,tangent,steps){
  const n2=dot3(n,n);check(n2.n>0n,'zero_contact_normal')
  const dot=dot3(v,n)
  if(dot.n>=0n){steps.push({incoming:false});return {velocity:format3(v),...speed(v),bounced:false}}
  const normal=scale3(n,q.div(dot,n2)),parallel=sub3(v,normal)
  const out=sub3(scale3(parallel,tangent),scale3(normal,restitution))
  steps.push({incoming:true,normalComponent:format3(normal),tangentComponent:format3(parallel)})
  return {velocity:format3(out),...speed(out),bounced:true}
}
export function projectileTrace(initial,envs,h,count,options){
  check(envs.length===1||envs.length===count,'environment_count_mismatch')
  // Validate every time step up front, even when a collision ends the trace early.
  check(envs.every(e=>q.compare(q.mul(e.drag,h),one)<=0),'drag_step_too_large')
  let s=initial,time=zero
  const samples=[{time:'0',...showState(s)}]
  let visited=0,completed=0
  for(let i=0;i<count;i++){
    const a=acceleration(s,envs.length===1?envs[0]:envs[i],h)
    const next=projectileAt(s,a,h)
    if(!a.every(fits)||!stateFits(next))return {status:'review',diagnostic:'projectile_precision_budget',completed,samples,visited,impact:null}
    const impact=projectileImpact(s,a,h,options);visited+=impact.visited
    if(impact.status!=='clear'){
      const globalRange=impact.range.map(t=>q.format(q.add(time,computed(t))))
      const witness=impact.witness?{...impact.witness,time:q.format(q.add(time,computed(impact.witness.time)))}:null
      // Do not accept a guessed endpoint as an authoritative post-contact state.
      return {status:impact.status,completed,samples,visited,impact:{...impact,range:globalRange,witness,step:i}}
    }
    if(visited>65536)return {status:'review',diagnostic:'collision_trace_budget',completed,samples,visited,impact:null}
    s=next;time=q.add(time,h);completed++
    samples.push({time:q.format(time),...showState(s)})
  }
  return {status:'clear',completed,samples,visited,impact:null}
}
export function registerProjectile(rules){
  rules.set('projectileVelocity',['rational_unit_direction_speed',[vector,nonnegative],launch])
  rules.set('projectileAt',['constant_acceleration_arc',[readProjectileState,vector,duration],(s,a,t,steps)=>{
    steps.push({acceleration:format3(a),time:q.format(t)})
    return showState(projectileAt(s,a,t))
  }])
  rules.set('projectileStep',['frozen_relative_wind_acceleration',[readProjectileState,readProjectileEnvironment,positive],(s,e,h,steps)=>{
    const a=acceleration(s,e,h)
    steps.push({step:q.format(h),acceleration:format3(a),drag:q.format(e.drag)})
    return {...showState(projectileAt(s,a,h)),acceleration:format3(a),model:e.drag.n?'frozen_drag':'constant_acceleration'}
  }])
  rules.set('projectileImpact',['continuous_aabb_point_arc',[readProjectileState,vector,duration,readCollisionOptions],(s,a,h,o,steps)=>{
    const r=projectileImpact(s,a,h,o);steps.push({method:r.method,visited:r.visited,depth:o.depth})
    return r
  }])
  rules.set('projectileTrace',['deterministic_fixed_step_arc_trace',[readProjectileState,environments,positive,stepsCount,readCollisionOptions],(s,e,h,n,o,steps)=>{
    const r=projectileTrace(s,e,h,n,o);steps.push({step:q.format(h),requested:n,completed:r.completed,
      model:e.some(x=>x.drag.n)?'frozen_drag':'piecewise_constant_acceleration',visited:r.visited})
    return r
  }])
  rules.set('projectileBounce',['normal_tangent_reflection',[vector,vector,fraction,fraction],bounce])
}
