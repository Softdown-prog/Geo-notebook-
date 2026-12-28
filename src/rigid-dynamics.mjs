// Approximate game rigid bodies with spherical collision proxies.
import {requireInput} from './rational.mjs'
const check=requireInput
import {zero3,scalar,vector3,positive,nonnegative,fraction,integer,duration,add,sub,scale,dot,cross,norm,unit,tangent,quat,rotate,inertiaWorld,advanceRotation,stateVector,canonical} from './dynamics-math.mjs'
const id=x=>{check(typeof x==='string'&&x.length>0&&x.length<=64,'invalid_dynamics_id');return x}
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const EPS=1e-9
function readBody(b){
  check(b&&typeof b==='object','invalid_rigid_body')
  const mass=positive(b.mass),radius=positive(b.radius)
  check(radius>=1e-4,'rigid_radius_too_small')
  const inertia=b.inertia===undefined?Array(3).fill(0.4*mass*radius*radius):vector3(b.inertia)
  check(inertia.every(x=>x>=1e-12&&x<=1e8)&&inertia.every((x,i)=>x<=inertia[(i+1)%3]+inertia[(i+2)%3]+EPS),'invalid_principal_inertia')
  const orientation=quat(b.orientation??[1,0,0,0])
  check(!(Object.hasOwn(b,'angularMomentum')&&Object.hasOwn(b,'angularVelocity')),'ambiguous_angular_state')
  const L=b.angularMomentum===undefined?inertiaWorld(orientation,inertia,vector3(b.angularVelocity??zero3())):vector3(b.angularMomentum)
  check(stateVector(L),'invalid_angular_momentum')
  const loads=b.loads??[]
  check(Array.isArray(loads)&&loads.length<=8,'invalid_rigid_loads')
  return {id:id(b.id),mass,im:1/mass,radius,inertia,orientation,L,position:vector3(b.position),
    velocity:vector3(b.velocity??zero3()),force:vector3(b.force??zero3()),torque:vector3(b.torque??zero3()),
    loads:Array.from(loads,l=>{check(l&&typeof l==='object','invalid_rigid_load');return {offset:vector3(l.offset),force:vector3(l.force)}}),
    friction:fraction(b.friction??0.5),restitution:fraction(b.restitution??0)}
}
function readPlane(p){
  check(p&&typeof p==='object','invalid_rigid_plane')
  return {id:id(p.id),normal:unit(vector3(p.normal)),offset:scalar(p.offset),
    friction:fraction(p.friction??0.5),restitution:fraction(p.restitution??0)}
}
export function readRigidScene(s){
  check(s&&Array.isArray(s.bodies)&&s.bodies.length>=1&&s.bodies.length<=2048,'invalid_rigid_scene')
  const planes=s.planes??[]
  check(Array.isArray(planes)&&planes.length<=8,'invalid_rigid_planes')
  const bodies=Array.from(s.bodies,readBody).sort(order),walls=Array.from(planes,readPlane).sort(order)
  check(new Set([...bodies,...walls].map(b=>b.id)).size===bodies.length+walls.length,'duplicate_rigid_id')
  return {bodies,planes:walls,gravity:vector3(s.gravity??[0,0,-9.8]),acceleration:vector3(s.acceleration??zero3())}
}
const omega=b=>inertiaWorld(b.orientation,b.inertia,b.L,true)
const invI=(b,v)=>inertiaWorld(b.orientation,b.inertia,v,true)
function evolve(b,g,h){
  let F=b.force,T=b.torque
  for(const l of b.loads){F=add(F,l.force);T=add(T,cross(rotate(b.orientation,l.offset),l.force))}
  const a=add(g,scale(F,b.im)),velocity=add(b.velocity,scale(a,h)),L=add(b.L,scale(T,h))
  const p=add(b.position,add(scale(b.velocity,h),scale(a,h*h/2)))
  const w=omega({...b,L})
  if(![velocity,L,p,w].every(stateVector)||norm(w)*h>0.5||
    norm(sub(p,b.position))>b.radius*0.5+EPS)return null
  return {...b,velocity,L,position:p,orientation:advanceRotation(b.orientation,w,h)}
}
const contactVelocity=(b,r)=>b?add(b.velocity,cross(omega(b),r)):zero3()
const relative=c=>sub(contactVelocity(c.a,c.ra),contactVelocity(c.b,c.rb))
function effective(c,n){
  let k=c.a.im+dot(cross(invI(c.a,cross(c.ra,n)),c.ra),n)
  if(c.b)k+=c.b.im+dot(cross(invI(c.b,cross(c.rb,n)),c.rb),n)
  return k
}
function impulse(b,r,p){
  b.velocity=add(b.velocity,scale(p,b.im));b.L=add(b.L,cross(r,p))
}
function apply(c,p){impulse(c.a,c.ra,p);if(c.b)impulse(c.b,c.rb,scale(p,-1))}
function makeContact(a,b,plane,n,depth){
  const other=b??plane,c={a,b,plane,n,depth,ra:scale(n,-a.radius),rb:b?scale(n,b.radius):zero3(),
    mu:Math.min(a.friction,other.friction),lambda:0,jt:zero3()}
  const vn=dot(relative(c),n)
  c.target=-Math.min(vn,0)*Math.min(a.restitution,other.restitution)
  return c
}
// Any overlapping pair is within adjacent cells of width 2*maxRadius.
// Build once per substep. Canonical body IDs and neighbor loop order.
function contacts(bodies,planes){
  const width=2*Math.max(...bodies.map(b=>b.radius)),grid=new Map(),coords=[],out=[]
  let candidates=0
  const key=(i,j,k)=>i+','+j+','+k
  for(let i=0;i<bodies.length;i++){
    const v=bodies[i].position.map(x=>Math.floor(x/width));coords.push(v)
    const k=key(...v),bucket=grid.get(k)??[];bucket.push(i);grid.set(k,bucket)
  }
  for(let i=0;i<bodies.length;i++){
    const a=bodies[i],[x,y,z]=coords[i]
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
      for(const j of grid.get(key(x+dx,y+dy,z+dz))??[]){
        if(j<=i)continue
        if(++candidates>200000)return {diagnostic:'rigid_pair_budget'}
        const b=bodies[j],delta=sub(a.position,b.position),d=norm(delta),depth=a.radius+b.radius-d
        if(depth>=0){
          if(d<1e-12)return {diagnostic:'coincident_rigid_centers'}
          out.push(makeContact(a,b,null,scale(delta,1/d),depth))
          if(out.length>8192)return {diagnostic:'rigid_contact_budget'}
        }
      }
    }
    for(const plane of planes){
      const depth=a.radius-(dot(a.position,plane.normal)-plane.offset)
      if(depth>=0)out.push(makeContact(a,null,plane,plane.normal,depth))
      if(out.length>8192)return {diagnostic:'rigid_contact_budget'}
    }
  }
  return {out,candidates,cells:grid.size}
}
function solve(cs,iterations){
  for(let i=0;i<iterations;i++)for(const c of cs){
    const vn=dot(relative(c),c.n),old=c.lambda
    c.lambda=Math.max(0,old+(c.target-vn)/effective(c,c.n))
    apply(c,scale(c.n,c.lambda-old))
    const vt=tangent(relative(c),c.n),speed=norm(vt)
    if(speed>1e-12){
      const direction=scale(vt,1/speed)
      let next=add(c.jt,scale(direction,-speed/effective(c,direction)))
      const size=norm(next),limit=c.mu*c.lambda
      if(size>limit)next=scale(next,limit/size)
      apply(c,sub(next,c.jt));c.jt=next
    }else{
      const size=norm(c.jt),limit=c.mu*c.lambda
      if(size>limit){const next=scale(c.jt,limit/size);apply(c,sub(next,c.jt));c.jt=next}
    }
  }
  let normalResidual=0,frictionExcess=0,maxPenetration=0
  for(const c of cs){
    const vn=dot(relative(c),c.n)
    normalResidual=Math.max(normalResidual,Math.max(0,c.target-vn),c.lambda>EPS?Math.abs(vn-c.target):0)
    frictionExcess=Math.max(frictionExcess,norm(c.jt)-c.mu*c.lambda)
    maxPenetration=Math.max(maxPenetration,c.depth)
  }
  // Position-only stabilization; not a continuous collision certificate.
  for(const c of cs){
    const im=c.a.im+(c.b?.im??0),shift=scale(c.n,Math.max(0,c.depth-1e-7)*0.8/im)
    c.a.position=add(c.a.position,scale(shift,c.a.im))
    if(c.b)c.b.position=sub(c.b.position,scale(shift,c.b.im))
  }
  return {normalResidual,frictionExcess,maxPenetration}
}
function show(b){
  return {id:b.id,mass:b.mass,radius:b.radius,inertia:b.inertia,orientation:canonical(b.orientation),angularMomentum:canonical(b.L),
    position:canonical(b.position),velocity:canonical(b.velocity),force:b.force,torque:b.torque,loads:b.loads,
    friction:b.friction,restitution:b.restitution}
}
export const readRigidSteps=x=>integer(x,1,256)
export const readRigidIterations=x=>integer(x,1,32)
export function rigidScene(scene,h,steps,iterations){
  check(scene.bodies.length*steps<=131072,'rigid_body_step_budget')
  let b=scene.bodies,done=0,candidates=0,contactCount=0,maxCells=0,maxPenetration=0,maxResidual=0,maxFrictionExcess=0
  const g=add(scene.gravity,scene.acceleration)
  const finish=(status,diagnostic)=>({status,model:'approximate_discrete_sphere_rigid_dynamics',...(diagnostic?{diagnostic}:{}),
    time:done*h,completedSteps:done,bodies:b.map(show),angularVelocities:b.map(x=>({id:x.id,velocity:canonical(omega(x))})),
    statistics:{candidatePairs:candidates,contactCount,maxCells,maxPenetration,maxNormalResidual:maxResidual,maxFrictionExcess}})
  for(let i=0;i<steps;i++){
    const next=b.map(x=>evolve(x,g,h))
    if(next.some(x=>!x))return finish('review','rigid_substep_or_numeric_budget')
    const c=contacts(next,scene.planes)
    if(c.diagnostic)return finish('review',c.diagnostic)
    if(candidates+c.candidates>2000000||contactCount+c.out.length>65536)return finish('review','rigid_total_contact_budget')
    const r=solve(c.out,iterations)
    if(!Object.values(r).every(Number.isFinite)||r.normalResidual>1e-5||r.frictionExcess>1e-7||
      !next.every(x=>[x.position,x.velocity,x.L,omega(x),x.orientation].every(stateVector)))
      return finish('review','rigid_response_residual_or_numeric_budget')
    candidates+=c.candidates;contactCount+=c.out.length;maxCells=Math.max(maxCells,c.cells)
    maxPenetration=Math.max(maxPenetration,r.maxPenetration);maxResidual=Math.max(maxResidual,r.normalResidual)
    maxFrictionExcess=Math.max(maxFrictionExcess,r.frictionExcess)
    b=next;done++
  }
  return finish('complete')
}
export function registerRigid(rules){
  rules.set('physicsRigidSceneStep',['approximate_rigid_discrete_impulses',[readRigidScene,duration,readRigidSteps,readRigidIterations],(s,h,n,it,steps)=>{
    const r=rigidScene(s,h,n,it);steps.push({model:r.model,dt:h,steps:r.completedSteps,iterations:it,statistics:r.statistics});return r
  }])
}
