import * as q from './rational.mjs'
import {point} from './geometry.mjs'
import {vector} from './geometry3d.mjs'

const zero=q.parse('0'),one=q.parse('1'),check=q.requireInput
const add=(a,b)=>a.map((x,i)=>q.add(x,b[i]))
const sub=(a,b)=>a.map((x,i)=>q.sub(x,b[i]))
const scale=(a,s)=>a.map(x=>q.mul(x,s))
const det=(a,b)=>q.sub(q.mul(a[0],b[1]),q.mul(a[1],b[0]))
const show=a=>a.map(q.format)
function basis(raw){
  check(raw&&typeof raw==='object','invalid_map_basis')
  const origin=point(raw.origin),x=point(raw.x),y=point(raw.y),z=point(raw.z??['0','0'])
  const d=det(x,y)
  check(d.n!==0n,'singular_map_basis')
  return {origin,x,y,z,d}
}
function floor(a){return a.n/a.d-(a.n<0n&&a.n%a.d!==0n?1n:0n)}
function grid(raw){
  check(raw&&typeof raw==='object','invalid_map_grid')
  const origin=point(raw.origin),size=point(raw.tileSize),chunk=point(raw.chunkSize)
  check(size.every(x=>x.n>0n),'invalid_tile_size')
  check(chunk.every(x=>x.n>0n&&x.d===1n),'invalid_chunk_size')
  return {origin,size,chunk}
}
export function registerMaps(rules){
  rules.set('mapProject',['affine_map_projection',[basis,vector],(b,p,steps)=>{
    steps.push({determinant:q.format(b.d)})
    return show(add(b.origin,add(add(scale(b.x,p[0]),scale(b.y,p[1])),scale(b.z,p[2]))))
  }])
  rules.set('mapUnproject',['inverse_map_at_known_height',[basis,point,q.parse],(b,p,z,steps)=>{
    const v=sub(sub(p,b.origin),scale(b.z,z))
    steps.push({determinant:q.format(b.d),height:q.format(z)})
    return show([q.div(det(v,b.y),b.d),q.div(det(b.x,v),b.d),z])
  }])
  rules.set('mapCell',['euclidean_tile_chunk_index',[grid,point],(g,p,steps)=>{
    const local=sub(p,g.origin).map((x,i)=>q.div(x,g.size[i]))
    const tile=local.map(floor),chunk=tile.map((x,i)=>floor(q.div({n:x,d:1n},g.chunk[i])))
    const inChunk=tile.map((x,i)=>x-chunk[i]*g.chunk[i].n)
    const fraction=local.map((x,i)=>q.sub(x,{n:tile[i],d:1n}))
    const tileOrigin=add(g.origin,tile.map((x,i)=>q.mul({n:x,d:1n},g.size[i])))
    steps.push({continuousTile:show(local)})
    return {tile:tile.map(String),chunk:chunk.map(String),inChunk:inChunk.map(String),
      fraction:show(fraction),tileOrigin:show(tileOrigin)}
  }])
  rules.set('mapHeightAt',['barycentric_xy_terrain_height',[vector,vector,vector,point],(a,b,c,p,steps)=>{
    const x=a.slice(0,2),u=sub(b.slice(0,2),x),v=sub(c.slice(0,2),x),r=sub(p,x)
    const d=det(u,v)
    check(d.n!==0n,'degenerate_terrain_projection')
    const wb=q.div(det(r,v),d),wc=q.div(det(u,r),d),wa=q.sub(one,q.add(wb,wc))
    const weights=[wa,wb,wc],inside=weights.every(w=>q.compare(w,zero)>=0)
    steps.push({determinant:q.format(d)})
    const height=inside?weights.reduce((s,w,i)=>q.add(s,q.mul(w,[a,b,c][i][2])),zero):null
    return {inside,weights:show(weights),height:height===null?null:q.format(height)}
  }])
}
