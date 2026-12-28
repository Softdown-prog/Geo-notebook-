// Virtual jump, simplified flight and constrained track dynamics.
import * as q from './rational.mjs'
import {vector,format3,add3,scale3} from './geometry3d.mjs'
import {zero3,scalar,vector3,positive,nonnegative,fraction,integer,duration,add,sub,scale,dot,norm,unit,tangent,stateVector,canonical} from './dynamics-math.mjs'
const check=q.requireInput
// Z-up, uniform downward acceleration, landing at launch height.
function readJump(s){
  check(s&&typeof s==='object','invalid_jump')
  const position=vector(s.position),velocity=vector(s.velocity),gravity=q.parse(s.gravity)
  check(gravity.n>0n&&velocity[2].n>0n,'invalid_jump_domain')
  return {position,velocity,gravity}
}
function jump(s){
  const {position:p,velocity:v,gravity:g}=s
  const half=q.parse('1/2'),two=q.parse('2'),apex=q.div(v[2],g),landing=q.mul(apex,two)
  const height=q.mul(half,q.mul(v[2],apex))
  const landingPoint=add3(p,scale3([v[0],v[1],q.parse('0')],landing))
  const apexPoint=add3(p,[q.mul(v[0],apex),q.mul(v[1],apex),height])
  return {model:'exact_constant_gravity_equal_height',apexTime:q.format(apex),flightTime:q.format(landing),
    heightAboveLaunch:q.format(height),apexPosition:format3(apexPoint),landingPosition:format3(landingPoint),
    landingVelocity:format3([v[0],v[1],q.sub(q.parse('0'),v[2])])}
}
function readAero(a={}){
  check(a&&typeof a==='object','invalid_virtual_aerodynamics')
  return {wind:vector3(a.wind??zero3()),drag:nonnegative(a.drag??0),
    lift:nonnegative(a.lift??0),liftAxis:unit(vector3(a.liftAxis??[0,0,1]))}
}
// Coefficients combine virtual area, density and magnitude; no fluid solver.
// Force perpendicular to air-relative velocity; no lift if parallel to axis.
function aero(v,a){
  const relative=sub(v,a.wind),speed=norm(relative),drag=scale(relative,-a.drag*speed)
  if(speed<=1e-12)return {relative,drag,lift:zero3()}
  const dir=tangent(a.liftAxis,scale(relative,1/speed)),n=norm(dir)
  return {relative,drag,lift:n<=1e-12?zero3():scale(dir,a.lift*speed*speed/n)}
}
function readFlight(s){
  check(s&&typeof s==='object','invalid_virtual_flight')
  return {position:vector3(s.position),velocity:vector3(s.velocity),mass:positive(s.mass),
    gravity:vector3(s.gravity??[0,0,-9.8]),thrust:vector3(s.thrust??zero3()),
    acceleration:vector3(s.acceleration??zero3()),aero:readAero(s.aero),
    landingZ:s.landingZ===undefined||s.landingZ===null?null:scalar(s.landingZ)}
}
const readFlightSteps=x=>integer(x,1,512)
function flightForces(v,s){
  const f=aero(v,s.aero),force=add(add(f.drag,f.lift),s.thrust)
  return {...f,acceleration:add(add(s.gravity,s.acceleration),scale(force,1/s.mass))}
}
function flightTrace(s,h,n){
  let p=s.position,v=s.velocity,t=0,done=0
  check(s.landingZ===null||p[2]>=s.landingZ,'flight_below_landing_plane')
  const samples=[{time:0,position:canonical(p),velocity:canonical(v)}]
  const finish=(status,diagnostic)=>({status,model:'approximate_midpoint_virtual_flight',...(diagnostic?{diagnostic}:{}),
    time:t,completedSteps:done,position:canonical(p),velocity:canonical(v),samples})
  if(s.landingZ!==null&&p[2]===s.landingZ&&v[2]<=0)return finish('landed')
  for(let i=0;i<n;i++){
    const f0=flightForces(v,s),mid=add(v,scale(f0.acceleration,h/2)),fm=flightForces(mid,s)
    // Reject stiff drag steps rather than allow a spurious numerical reversal.
    if(2*(s.aero.drag+s.aero.lift)*Math.max(norm(f0.relative),norm(fm.relative))*h/s.mass>0.5||
      ![mid,fm.acceleration].every(stateVector))return finish('review','flight_substep_or_numeric_budget')
    const np=add(p,scale(mid,h)),nv=add(v,scale(fm.acceleration,h))
    if(![np,nv].every(stateVector))return finish('review','flight_numeric_budget')
    if(s.landingZ!==null){
      // Dense output for the RK2 position polynomial (constant start acceleration).
      // Clip to its descending interval, including an interior minimum.
      // The resulting contact is approximate, not a geometric CCD certificate.
      const az=f0.acceleration[2],vz=v[2],zAt=dt=>p[2]+vz*dt+az*dt*dt/2
      let lo=0,hi=h
      if(az<0)lo=Math.max(0,Math.min(h,-vz/az))
      if(az>0)hi=Math.max(0,Math.min(h,-vz/az))
      if(az===0&&vz>=0)hi=0
      if(hi>lo&&zAt(hi)<=s.landingZ){
        for(let k=0;k<40;k++){
          const m=(lo+hi)/2
          if(zAt(m)>s.landingZ)lo=m;else hi=m
        }
        const dt=(lo+hi)/2,ratio=dt/h
        p=add(p,add(scale(v,dt),scale(f0.acceleration,dt*dt/2)));p[2]=s.landingZ
        v=add(v,scale(sub(nv,v),ratio));t+=dt
        samples.push({time:t,position:canonical(p),velocity:canonical(v)})
        return finish('landed')
      }
    }
    p=np;v=nv;t=(i+1)*h;done++
    samples.push({time:t,position:canonical(p),velocity:canonical(v)})
  }
  return finish('complete')
}
function readTrack(s){
  check(s&&Array.isArray(s.segments)&&s.segments.length>=1&&s.segments.length<=256,'invalid_virtual_track')
  const gravity=vector3(s.gravity??[0,0,-9.8])
  check(norm(gravity)>1e-9,'zero_track_gravity')
  const segments=Array.from(s.segments,x=>{
    check(x&&typeof x==='object','invalid_virtual_track_segment')
    const direction=unit(vector3(x.tangent)),curvature=vector3(x.curvature??zero3()),length=positive(x.length)
    check(Math.abs(dot(direction,curvature))<=1e-8*Math.max(1,norm(curvature)),'track_curvature_not_perpendicular')
    // Tangent and curvature are local samples, not a reconstructed 3D spline.
    check(length*norm(curvature)<=0.25,'track_segment_too_coarse')
    return {length,direction,curvature:tangent(curvature,direction)}
  })
  return {segments,mass:positive(s.mass),speed:nonnegative(s.speed),gravity,
    rolling:fraction(s.rolling??0),aero:readAero(s.aero)}
}
function trackTrace(s){
  let speed=s.speed,distance=0,time=0
  const segments=[]
  const finish=(status,diagnostic)=>({status,model:'approximate_local_virtual_track_energy',...(diagnostic?{diagnostic}:{}),
    speed,distance,time,segments})
  for(const x of s.segments){
    const v=scale(x.direction,speed),f=aero(v,s.aero),air=scale(add(f.drag,f.lift),1/s.mass)
    const centripetal=scale(x.curvature,speed*speed),free=add(s.gravity,air)
    const support=sub(centripetal,tangent(free,x.direction)),load=norm(support)
    const drive=dot(free,x.direction),rolling=s.rolling*load
    // Rolling opposes permitted forward motion. No spontaneous reverse.
    const a=drive-rolling
    const next2=speed*speed+2*a*x.length
    if(![speed,distance,time,a,next2,load].every(Number.isFinite)||![centripetal,support].every(stateVector))
      return finish('review','track_numeric_budget')
    if(speed===0&&a<=0)return finish('stalled')
    const stalled=next2<=0,ds=stalled?speed*speed/(-2*a):x.length
    const next=stalled?0:Math.sqrt(next2),dt=2*ds/(speed+next)
    if(![ds,next,dt,time+dt,distance+ds].every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8))
      return finish('review','track_numeric_budget')
    segments.push({distance:ds,time:dt,speedIn:speed,speedOut:next,tangentialAcceleration:a,
      centripetalAcceleration:canonical(centripetal),supportAcceleration:canonical(support),
      apparentLoad:load/norm(s.gravity),drag:canonical(f.drag),lift:canonical(f.lift),rollingAcceleration:rolling})
    time+=dt;distance+=ds;speed=next
    if(stalled)return finish('stalled')
  }
  return finish('complete')
}
export function registerGameMotion(rules){
  rules.set('physicsJump',['exact_uniform_gravity_equal_height',[readJump],(s,steps)=>{
    const r=jump(s);steps.push({model:r.model,axis:'z'});return r
  }])
  rules.set('physicsFlightTrace',['approximate_virtual_aero_midpoint',[readFlight,duration,readFlightSteps],(s,h,n,steps)=>{
    const r=flightTrace(s,h,n);steps.push({model:r.model,dt:h,completedSteps:r.completedSteps});return r
  }])
  rules.set('physicsCoasterTrace',['approximate_local_track_energy',[readTrack],(s,steps)=>{
    const r=trackTrace(s);steps.push({model:r.model,segments:r.segments.length});return r
  }])
}
