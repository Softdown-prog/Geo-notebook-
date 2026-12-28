// Geo Notebook / Softdown. Exact parameter algebra and explicitly numerical
// reference integrators for graphics. No external renderer or image decoder.
import * as q from './rational.mjs'
import {vector,sub3,dot3} from './geometry3d.mjs'
import {scalar,vector3,unit,dot} from './dynamics-math.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1')
const fields=(v,keys,code)=>check(v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),code)
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const qr=(v,lo,hi,code)=>{
  const x=q.parse(v)
  check(q.compare(x,lo)>=0&&(!hi||q.compare(x,hi)<=0),code)
  return x
}
const unitQ=v=>qr(v,zero,one,'invalid_texture_component')
const rgb=(v,limit=1e6)=>{
  check(Array.isArray(v)&&v.length===3,'invalid_light_rgb')
  return Array.from(v,x=>{const n=scalar(x);check(n>=0&&n<=limit,'invalid_light_rgb');return n})
}
const num=(v,lo,hi,code)=>{const n=scalar(v);check(n>=lo&&n<=hi,code);return n}
const pow4=x=>{const n=q.mul(x,x);return q.mul(n,n)}

/** Exact per-texel weighted linear-light RGBA blend, with premultiplication. */
export function blendTextureLayers(raw,steps=[]) {
  fields(raw,['width','height','layers','weights'],'invalid_texture_blend')
  const {width,height,layers,weights}=raw,count=width*height
  check(int(width,1,256)&&int(height,1,256)&&count<=4096&&Array.isArray(layers)&&int(layers.length,1,8)&&
    Array.isArray(weights)&&weights.length===layers.length,'invalid_texture_dimensions')
  check(Array.from(layers).every(l=>Array.isArray(l)&&l.length===count)&&Array.from(weights).every(l=>Array.isArray(l)&&l.length===count),'invalid_texture_length')
  const pixels=[]
  for(let i=0;i<count;i++){
    let sum=zero,alpha=zero;const color=[zero,zero,zero]
    for(let j=0;j<layers.length;j++){
      const rawPixel=layers[j][i]
      check(Array.isArray(rawPixel)&&rawPixel.length===4,'invalid_texture_pixel')
      const p=Array.from(rawPixel,unitQ),w=unitQ(weights[j][i]),wa=q.mul(w,p[3])
      sum=q.add(sum,w);alpha=q.add(alpha,wa)
      for(let k=0;k<3;k++)color[k]=q.add(color[k],q.mul(p[k],wa))
    }
    check(q.compare(sum,one)===0,'texture_weights_not_normalized')
    pixels.push([...color.map(v=>alpha.n?q.format(q.div(v,alpha)):'0'),q.format(alpha)])
  }
  steps.push({texels:count,layers:layers.length,space:'linear_rgba',weightSum:'1',alphaMode:'premultiplied_then_straight'})
  return {width,height,pixels,exact:true,colorSpace:'linear',alphaMode:'straight'}
}

/** Relative Rayleigh scattering: beta(lambda)=betaRef*(lambdaRef/lambda)^4.
 * Phase = phasePerPi / pi. Optical depth is exact beta*pathLength. */
export function rayleighCoefficients(raw,steps=[]) {
  fields(raw,['wavelengthsNm','referenceNm','referenceBeta','cosTheta','pathLength'],'invalid_rayleigh')
  check(Array.isArray(raw.wavelengthsNm)&&int(raw.wavelengthsNm.length,1,32),'invalid_wavelengths')
  const lo=q.parse('200'),hi=q.parse('2000'),ref=qr(raw.referenceNm,lo,hi,'invalid_wavelength'),
    beta=qr(raw.referenceBeta,zero,null,'negative_scattering'),distance=qr(raw.pathLength,zero,null,'negative_optical_path'),
    cosine=qr(raw.cosTheta,q.parse('-1'),one,'invalid_scattering_cosine')
  const phase=q.mul(q.parse('3/16'),q.add(one,q.mul(cosine,cosine)))
  const channels=Array.from(raw.wavelengthsNm,v=>{
    const w=qr(v,lo,hi,'invalid_wavelength'),ratio=pow4(q.div(ref,w)),b=q.mul(beta,ratio)
    return {wavelengthNm:q.format(w),relative:q.format(ratio),beta:q.format(b),opticalDepth:q.format(q.mul(b,distance))}
  })
  steps.push({referenceNm:q.format(ref),law:'inverse_fourth_power',phase:'3*(1+cosTheta^2)/(16*pi)'})
  return {channels,phasePerPi:q.format(phase),exact:true,model:'relative_rayleigh_single_scattering'}
}

/** Exact finite cone and tapered, illustrative vapor density field. */
export function vaporCone(raw,steps=[]) {
  fields(raw,['apex','baseCenter','radius','peakDensity','point'],'invalid_vapor_cone')
  const a=vector(raw.apex),b=vector(raw.baseCenter),p=vector(raw.point),axis=sub3(b,a),d=sub3(p,a)
  const axis2=dot3(axis,axis),radius=qr(raw.radius,zero,null,'invalid_cone_radius'),peak=qr(raw.peakDensity,zero,null,'invalid_vapor_density')
  check(axis2.n>0n&&radius.n>0n,'degenerate_vapor_cone')
  const projection=dot3(d,axis),t=q.div(projection,axis2),
    radial2=q.sub(dot3(d,d),q.div(q.mul(projection,projection),axis2)),
    crossRadius2=q.mul(q.mul(radius,radius),q.mul(t,t))
  const inside=q.compare(t,zero)>=0&&q.compare(t,one)<=0&&q.compare(radial2,crossRadius2)<=0
  let density=zero
  if(inside)density=t.n===0n?peak:q.mul(q.mul(peak,q.sub(one,t)),q.sub(one,q.div(radial2,crossRadius2)))
  steps.push({axisSquared:q.format(axis2),projection:q.format(projection),radialSquared:q.format(radial2),radiusSquaredAtHeight:q.format(crossRadius2)})
  return {inside,heightFraction:q.format(t),density:q.format(density),exact:true,model:'tapered_finite_cone'}
}

/** Midpoint equirectangular environment quadrature. Exact row solid-angle
 * formula evaluated in binary64; diffuse irradiance, not specular IBL. */
export function imageBasedLighting(raw,steps=[]) {
  fields(raw,['width','height','pixels','normal','albedo'],'invalid_environment_map')
  const {width,height,pixels}=raw
  check(int(width,1,256)&&int(height,1,128)&&width*height<=16384&&Array.isArray(pixels)&&pixels.length===width*height,'invalid_environment_dimensions')
  const n=unit(vector3(raw.normal)),albedo=rgb(raw.albedo,1),irradiance=[0,0,0],dphi=2*Math.PI/width
  let solidAngle=0
  for(let y=0;y<height;y++){
    const theta=Math.PI*(y+.5)/height,sin=Math.sin(theta),cos=Math.cos(theta),
      omega=dphi*(Math.cos(Math.PI*y/height)-Math.cos(Math.PI*(y+1)/height))
    for(let x=0;x<width;x++){
      const phi=dphi*(x+.5),direction=[sin*Math.cos(phi),cos,sin*Math.sin(phi)]
      const c=rgb(pixels[y*width+x]),weight=Math.max(0,dot(n,direction))*omega
      for(let k=0;k<3;k++)irradiance[k]+=c[k]*weight
      solidAngle+=omega
    }
  }
  steps.push({samples:pixels.length,solidAngle,quadrature:'latlong_pixel_center_exact_cell_solid_angle'})
  return {irradiance,diffuseRadiance:irradiance.map((c,i)=>c*albedo[i]/Math.PI),solidAngle,
    approximate:true,model:'lambertian_environment_quadrature'}
}

/** Segment-wise constant single scattering with a supplied visibility mask.
 * Beer-Lambert integration is analytic per segment, evaluated in binary64. */
export function integrateCrepuscularRay(raw,steps=[]) {
  fields(raw,['segments','background','phase','cosTheta'],'invalid_volume_ray')
  check(Array.isArray(raw.segments)&&int(raw.segments.length,1,256)&&['isotropic','rayleigh'].includes(raw.phase),'invalid_volume_segments')
  const cos=num(raw.cosTheta,-1,1,'invalid_scattering_cosine'),phase=raw.phase==='rayleigh'?3*(1+cos*cos)/(16*Math.PI):1/(4*Math.PI)
  const background=rgb(raw.background),scatter=[0,0,0];let tau=0,T=1
  for(const [i,s] of raw.segments.entries()){
    fields(s,['length','density','extinction','scattering','visibility','light'],'invalid_volume_segment')
    const length=num(s.length,0,1e6,'invalid_volume_length'),density=num(s.density,0,1e6,'invalid_volume_density'),
      extinction=num(s.extinction,0,1e6,'invalid_volume_extinction'),scattering=num(s.scattering,0,extinction,'invalid_volume_scattering'),
      visibility=num(s.visibility,0,1,'invalid_volume_visibility'),light=rgb(s.light)
    const depth=density*extinction*length,incoming=T,attenuation=Math.exp(-depth)
    // -expm1(-depth) avoids subtracting nearly equal floats in thin media.
    const factor=extinction===0?0:incoming*(-Math.expm1(-depth))*(scattering/extinction)*visibility*phase
    const contribution=light.map(c=>c*factor)
    for(let k=0;k<3;k++)scatter[k]+=contribution[k]
    tau+=depth;T*=attenuation
    steps.push({segment:i,opticalDepth:depth,incomingTransmittance:incoming,outgoingTransmittance:T,contribution})
  }
  return {radiance:scatter.map((c,i)=>c+T*background[i]),inScattered:scatter,transmittance:T,opticalDepth:tau,phaseValue:phase,
    approximate:true,model:'piecewise_constant_single_scattering'}
}

export function registerRenderEffects(rules) {
  const identity=x=>x
  rules.set('textureBlend',['exact_linear_premultiplied_texture_blend',[identity],blendTextureLayers])
  rules.set('rayleighScatter',['relative_rayleigh_inverse_fourth_power',[identity],rayleighCoefficients])
  rules.set('vaporCone',['exact_finite_cone_density',[identity],vaporCone])
  rules.set('imageBasedLighting',['approx_lambertian_latlong_quadrature',[identity],imageBasedLighting])
  rules.set('crepuscularRay',['approx_beer_lambert_single_scattering',[identity],integrateCrepuscularRay])
}
