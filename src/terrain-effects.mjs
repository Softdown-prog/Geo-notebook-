// Geo Notebook / Softdown — exact, bounded terrain operations.
import * as q from './rational.mjs'
import {point} from './geometry.mjs'
import {vector,sub3,add3,scale3,format3} from './geometry3d.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1'),two=q.parse('2')
const fields=(v,keys,code)=>check(v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),code)
const boundedInt=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const heightInt=s=>{
  check(typeof s==='string'&&/^-?(0|[1-9][0-9]{0,31})(?![\s\S])/.test(s),'invalid_erosion_integer')
  return BigInt(s)
}
const sum=rows=>rows.reduce((a,b)=>a+b,0n)

/** Thermal relaxation in integer height units; closed boundaries, Jacobi
 * transfers, conservative mass. No water, combustion or hydraulic claims. */
export function thermalErosion(raw,steps=[]) {
  fields(raw,['heights','talus','rate','iterations'],'invalid_erosion')
  const rows=raw.heights
  check(Array.isArray(rows)&&boundedInt(rows.length,1,64)&&Array.isArray(rows[0])&&boundedInt(rows[0].length,1,64),'invalid_erosion_grid')
  const h=rows.length,w=rows[0].length
  check(boundedInt(raw.iterations,0,64)&&Array.from(rows).every(r=>Array.isArray(r)&&r.length===w),'invalid_erosion_grid')
  const talus=heightInt(raw.talus),rate=q.parse(raw.rate)
  check(talus>=0n&&q.compare(rate,zero)>=0&&q.compare(rate,one)<=0,'invalid_erosion_parameters')
  let heights=rows.flatMap(r=>Array.from(r,heightInt)),movedTotal=0n,executed=0,converged=false
  const initial=sum(heights)
  for(let iteration=0;iteration<raw.iterations;iteration++){
    const delta=Array(heights.length).fill(0n);let moved=0n
    function pair(a,b) {
      const diff=heights[a]-heights[b],abs=diff<0n?-diff:diff
      if(abs<=talus)return
      // Divide by maximum degree four: a cell cannot transfer more than
      // its height above the global minimum in a single synchronous step.
      const amount=(abs-talus)*rate.n/(4n*rate.d)
      if(!amount)return
      if(diff>0n){delta[a]-=amount;delta[b]+=amount}else{delta[a]+=amount;delta[b]-=amount}
      moved+=amount
    }
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x
      if(x+1<w)pair(i,i+1)
      if(y+1<h)pair(i,i+w)
    }
    heights=heights.map((v,i)=>v+delta[i])
    movedTotal+=moved;executed++
    const total=sum(heights)
    if(total!==initial)throw new Error('erosion_conservation_failure')
    steps.push({iteration:executed,moved:String(moved),sum:String(total)})
    if(!moved){converged=true;break}
  }
  return {heightmap:Array.from({length:h},(_,y)=>heights.slice(y*w,(y+1)*w).map(String)),
    width:w,height:h,iterations:executed,converged,sumBefore:String(initial),sumAfter:String(sum(heights)),
    totalTransferred:String(movedTotal),model:'integer_thermal_relaxation',exact:true}
}

const equal=(a,b)=>a.every((v,i)=>q.compare(v,b[i])===0)
const area2=(a,b,c)=>{
  const u=sub3(b,a),v=sub3(c,a)
  return q.sub(q.mul(u[0],v[1]),q.mul(u[1],v[0]))
}
const absQ=x=>x.n<0n?q.sub(zero,x):x
function dedup(polygon) {
  const out=[]
  for(const p of polygon)if(!out.length||!equal(p,out.at(-1)))out.push(p)
  if(out.length>1&&equal(out[0],out.at(-1)))out.pop()
  return out
}
function clipPlane(poly,axis,value,keepGreater) {
  if(!poly.length)return []
  const inside=p=>keepGreater?q.compare(p[axis],value)>=0:q.compare(p[axis],value)<=0
  const out=[]
  for(let i=0;i<poly.length;i++){
    const a=poly[(i+poly.length-1)%poly.length],b=poly[i],inA=inside(a),inB=inside(b)
    if(inA!==inB){
      const t=q.div(q.sub(value,a[axis]),q.sub(b[axis],a[axis]))
      out.push(add3(a,scale3(sub3(b,a),t)))
    }
    if(inB)out.push(b)
  }
  return dedup(out)
}

/** Clip a projected terrain triangle against a closed XY tile rectangle.
 * Rational plane intersections carry the original interpolated Z. */
export function clipMapTriangle(raw,steps=[]) {
  fields(raw,['triangle','bounds'],'invalid_map_clip')
  fields(raw.bounds,['min','max'],'invalid_map_clip_bounds')
  check(Array.isArray(raw.triangle)&&raw.triangle.length===3,'invalid_map_clip_triangle')
  const poly=Array.from(raw.triangle,vector),lo=point(raw.bounds.min),hi=point(raw.bounds.max)
  check(lo.every((x,i)=>q.compare(x,hi[i])<0),'invalid_map_clip_bounds')
  const orientation=area2(...poly)
  check(orientation.n!==0n,'degenerate_map_clip_triangle')
  const inside=p=>lo.every((x,i)=>q.compare(x,p[i])<=0&&q.compare(p[i],hi[i])<=0)
  let result=poly
  for(const [axis,v,greater] of [[0,lo[0],true],[0,hi[0],false],[1,lo[1],true],[1,hi[1],false]]){
    result=clipPlane(result,axis,v,greater)
    steps.push({axis,plane:q.format(v),keep:greater?'greater_or_equal':'less_or_equal',vertices:result.length})
  }
  const triangles=[];let signed=zero
  for(let i=1;i+1<result.length;i++){
    const a=area2(result[0],result[i],result[i+1])
    if(a.n){triangles.push([0,i,i+1]);signed=q.add(signed,a)}
  }
  if(!signed.n)return {status:'outside',touchOnly:result.length>0,vertices:[],triangles:[],areaXY:'0',exact:true}
  return {status:poly.every(inside)?'inside':'clipped',touchOnly:false,vertices:result.map(format3),
    triangles,areaXY:q.format(q.div(absQ(signed),two)),winding:orientation.n>0n?'ccw':'cw',exact:true}
}

export function registerTerrainEffects(rules) {
  const identity=x=>x
  rules.set('terrainErosion',['conservative_integer_thermal_relaxation',[identity],thermalErosion])
  rules.set('mapClipTriangle',['rational_clip_triangle_to_xy_tile',[identity],clipMapTriangle])
}
