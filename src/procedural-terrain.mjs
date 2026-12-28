// Geo Notebook / Softdown — deterministic global-coordinate heightfield tiles.
import {requireInput} from './rational.mjs'
const check=requireInput
const bounded=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi
const fields=(o,keys,code)=>check(o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),code)
function height(v,positive=false){
  check(typeof v==='string'&&/^-?(0|[1-9][0-9]{0,23})(?![\s\S])/.test(v),'invalid_procedural_height')
  const n=BigInt(v)
  check(!positive||n>=0n,'negative_terrain_amplitude')
  return n
}
// A stateless, non-cryptographic uint32 coordinate mixer. Math.imul and
// bitwise shifts specify modulo-2^32 operations independent of tile order.
function hash(seed,x,y,octave){
  let v=(seed+Math.imul(x,1597334677)+Math.imul(y,3812015801)+Math.imul(octave+1,3266489917))>>>0
  v=Math.imul(v^(v>>>16),27644437)>>>0
  v=Math.imul(v^(v>>>13),668265263)>>>0
  return (v^(v>>>15))>>>0
}
const floorDiv=(a,b)=>a>=0n?a/b:-((-a+b-1n)/b)
const sample=(seed,x,y,o,a)=>BigInt(hash(seed,x,y,o))*(2n*a)/4294967295n-a
function octaveHeight(seed,x,y,index,{period,amplitude}){
  const ix=Math.floor(x/period),iy=Math.floor(y/period),u=BigInt(x-ix*period),v=BigInt(y-iy*period),p=BigInt(period)
  // Cubic smoothstep on each lattice axis, evaluated as a rational.
  const den=p*p*p,fx=u*u*(3n*p-2n*u),fy=v*v*(3n*p-2n*v)
  const a=sample(seed,ix,iy,index,amplitude),b=sample(seed,ix+1,iy,index,amplitude),
    c=sample(seed,ix,iy+1,index,amplitude),d=sample(seed,ix+1,iy+1,index,amplitude)
  return floorDiv((a*(den-fx)+b*fx)*(den-fy)+(c*(den-fx)+d*fx)*fy,den*den)
}
export function terrainChunk(raw,steps=[]){
  fields(raw,['seed','chunkX','chunkY','size','baseHeight','octaves','mesh'],'invalid_terrain_chunk')
  const {seed,chunkX,chunkY,size}=raw
  check(bounded(seed,0,4294967295)&&bounded(chunkX,-1000000,1000000)&&bounded(chunkY,-1000000,1000000)&&bounded(size,1,64)&&typeof raw.mesh==='boolean','invalid_terrain_chunk_coordinates')
  check(Array.isArray(raw.octaves)&&bounded(raw.octaves.length,1,8),'invalid_terrain_octaves')
  const base=height(raw.baseHeight),octaves=Array.from(raw.octaves,o=>{
    fields(o,['period','amplitude'],'invalid_terrain_octave')
    check(bounded(o.period,1,1024),'invalid_terrain_period')
    return {period:o.period,amplitude:height(o.amplitude,true)}
  })
  const origin=[chunkX*size,chunkY*size],width=size+1,heights=[],vertices=[],triangles=[]
  let lowest=null,highest=null
  for(let y=0;y<width;y++){
    const row=[]
    for(let x=0;x<width;x++){
      const wx=origin[0]+x,wy=origin[1]+y
      let z=base
      for(let i=0;i<octaves.length;i++)z+=octaveHeight(seed,wx,wy,i,octaves[i])
      const value=String(z);row.push(value)
      if(raw.mesh)vertices.push([String(wx),String(wy),value])
      if(lowest===null||z<lowest)lowest=z
      if(highest===null||z>highest)highest=z
      if(raw.mesh&&x<size&&y<size){
        const a=y*width+x,b=a+1,c=a+width,d=c+1
        // CCW on XY, consistent diagonal and orientation across all tiles.
        triangles.push([a,b,d],[a,d,c])
      }
    }
    heights.push(row)
  }
  steps.push({seed,globalOrigin:origin,octaves:octaves.length,cells:size*size,samples:width*width,rounding:'floor_per_octave'})
  return {origin,size,width,height:width,heights,minHeight:String(lowest),maxHeight:String(highest),
    mesh:raw.mesh?{vertices,triangles}:null,exact:true,model:'global_integer_lattice_heightfield'}
}
export function registerProceduralTerrain(rules){
  rules.set('terrainChunk',['global_coordinate_integer_smooth_lattice',[x=>x],terrainChunk])
}
