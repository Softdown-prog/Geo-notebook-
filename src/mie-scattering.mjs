// Geo Notebook / Softdown — bounded numerical Mie series for nonabsorbing spheres.
// Classical Riccati–Bessel identities; original implementation, no external code.
import * as q from './rational.mjs'
const check=q.requireInput
function number(v,lo,hi,code){
  if(typeof v==='string'){const r=q.parse(v);v=Number(r.n)/Number(r.d)}
  check(typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi,code)
  return v===0?0:v
}
function list(v,lo,hi,max,code){
  check(Array.isArray(v)&&v.length>=1&&v.length<=max,code)
  return Array.from(v,x=>number(x,lo,hi,code))
}
// Miller downward recurrence for psi_n(z)=z*j_n(z). The n=0/1 pair
// fixes normalization without dividing by a near-zero sine at resonances.
function regular(z,n){
  const top=Math.max(n+32,Math.ceil(z)+48),v=Array(top+2).fill(0)
  v[top]=1
  for(let k=top;k>0;k--){
    v[k-1]=(2*k+1)*v[k]/z-v[k+1]
    if(Math.abs(v[k-1])>1e140)for(let j=k-1;j<=top+1;j++)v[j]*=1e-140
  }
  const p0=Math.sin(z),p1=p0/z-Math.cos(z)
  const scale=Math.abs(p0)>=Math.abs(p1)?p0/v[0]:p1/v[1]
  return v.slice(0,n+1).map(a=>a*scale)
}
// chi_n=-z*y_n(z), growing solution. Recurrence upward is stable here.
function irregular(z,n){
  const v=[Math.cos(z),Math.cos(z)/z+Math.sin(z)]
  for(let k=1;k<n;k++)v.push((2*k+1)*v[k]/z-v[k-1])
  return v
}
// With xi=psi+i*chi, the real numerator is the real denominator.
// Scale by hypot before squaring to avoid avoidable overflow.
function coefficient(real,imag){
  const d=Math.hypot(real,imag)
  check(Number.isFinite(d)&&d>0,'mie_numerical_failure')
  const r=real/d
  return [r*r,-r*(imag/d)]
}
const abs2=a=>a[0]*a[0]+a[1]*a[1]
const inner=(a,b)=>a[0]*b[0]+a[1]*b[1]
function series(x,m){
  const order=Math.ceil(x+4*Math.cbrt(x)+2)+8
  const p=regular(x,order),c=irregular(x,order),s=regular(m*x,order)
  const a=[],b=[]
  let sca=0,ext=0,tail=0
  for(let n=1;n<=order;n++){
    const dp=p[n-1]-n*p[n]/x,dc=c[n-1]-n*c[n]/x,ds=s[n-1]-n*s[n]/(m*x)
    const an=coefficient(m*s[n]*dp-p[n]*ds,m*s[n]*dc-c[n]*ds)
    const bn=coefficient(s[n]*dp-m*p[n]*ds,s[n]*dc-m*c[n]*ds)
    a.push(an);b.push(bn)
    const term=(2*n+1)*(abs2(an)+abs2(bn))
    sca+=term;ext+=(2*n+1)*(an[0]+bn[0])
    if(n>order-4)tail+=term
  }
  const qSca=2*sca/(x*x),qExt=2*ext/(x*x)
  check(Number.isFinite(qSca)&&qSca>0&&Number.isFinite(qExt)&&Math.abs(qExt-qSca)<=1e-10*Math.max(qExt,qSca)&&tail/sca<=1e-8,'mie_numerical_failure')
  let moment=0
  for(let i=0;i<order;i++){
    const n=i+1
    moment+=(2*n+1)/(n*(n+1))*inner(a[i],b[i])
    if(i+1<order)moment+=n*(n+2)/(n+1)*(inner(a[i],a[i+1])+inner(b[i],b[i+1]))
  }
  const asymmetry=4*moment/(x*x*qSca)
  check(Number.isFinite(asymmetry)&&Math.abs(asymmetry)<=1+1e-10,'mie_numerical_failure')
  return {a,b,order,qSca,qExt,tailFraction:tail/sca,asymmetry}
}
function phase(x,{a,b,qSca},mu){
  let previous=0,current=1
  const s1=[0,0],s2=[0,0]
  for(let i=0;i<a.length;i++){
    const n=i+1,tau=n*mu*current-(n+1)*previous,k=(2*n+1)/(n*(n+1))
    for(let j=0;j<2;j++){
      s1[j]+=k*(a[i][j]*current+b[i][j]*tau)
      s2[j]+=k*(a[i][j]*tau+b[i][j]*current)
    }
    const next=((2*n+1)*mu*current-(n+1)*previous)/n
    previous=current;current=next
  }
  // Normalized unpolarized phase function per steradian.
  return (abs2(s1)+abs2(s2))/(2*Math.PI*x*x*qSca)
}
export function mieScatter(raw,steps=[]){
  const keys=['wavelengthsNm','radiusNm','relativeIndex','cosTheta','numberDensity','pathLength']
  check(raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).length===keys.length&&keys.every(k=>Object.hasOwn(raw,k)),'invalid_mie_input')
  const waves=list(raw.wavelengthsNm,200,2000,32,'invalid_mie_wavelength'),
    radius=number(raw.radiusNm,1,10000,'invalid_mie_radius'),
    m=number(raw.relativeIndex,1.01,2.5,'invalid_mie_relative_index'),
    angles=list(raw.cosTheta,-1,1,64,'invalid_mie_cosine'),
    density=number(raw.numberDensity,0,1e18,'invalid_mie_density'),
    path=number(raw.pathLength,0,1e6,'invalid_mie_path')
  const area=Math.PI*(radius*1e-9)**2
  const channels=waves.map(wavelengthNm=>{
    const x=2*Math.PI*radius/wavelengthNm
    check(x>=.05&&x<=20,'mie_size_parameter_out_of_range')
    const s=series(x,m),crossSectionM2=area*s.qSca,betaPerMeter=density*crossSectionM2
    const phaseSamples=angles.map(cosTheta=>({cosTheta,phasePerSteradian:phase(x,s,cosTheta)}))
    check(phaseSamples.every(p=>Number.isFinite(p.phasePerSteradian)&&p.phasePerSteradian>=0),'mie_numerical_failure')
    steps.push({wavelengthNm,sizeParameter:x,terms:s.order,tailFraction:s.tailFraction,energyRelativeResidual:Math.abs(s.qExt-s.qSca)/s.qSca})
    return {wavelengthNm,sizeParameter:x,scatteringEfficiency:s.qSca,extinctionEfficiency:s.qExt,
      crossSectionM2,betaPerMeter,opticalDepth:betaPerMeter*path,asymmetry:s.asymmetry,phaseSamples,terms:s.order,tailFraction:s.tailFraction}
  })
  return {channels,approximate:true,model:'mie_series_nonabsorbing_sphere',relativeIndex:m}
}
export function registerMie(rules){
  rules.set('mieScatter',['approx_mie_spherical_partial_wave_series',[x=>x],mieScatter])
}
