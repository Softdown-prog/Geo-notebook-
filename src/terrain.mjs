import * as q from './rational.mjs'
import {point} from './geometry.mjs'
import {vector,sub3,add3,scale3,cross3,dot3,format3} from './geometry3d.mjs'

const check=q.requireInput,zero=q.parse('0'),one=q.parse('1'),half=q.parse('1/2'),third=q.parse('1/3')
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const abs=x=>x.n<0n?q.sub(zero,x):x
const floor=a=>a.n/a.d-(a.n<0n&&a.n%a.d!==0n?1n:0n)
const floorChunk=(p,origin,size)=>p.map((v,i)=>floor(q.div(q.sub(v,origin[i]),size[i])))
const key=p=>p.map(String).join(',')
const min=a=>a.reduce((x,y)=>q.compare(x,y)<=0?x:y)
const max=a=>a.reduce((x,y)=>q.compare(x,y)>=0?x:y)
const det2=(a,b)=>q.sub(q.mul(a[0],b[1]),q.mul(a[1],b[0]))
const delta2=(a,b)=>[q.sub(a[0],b[0]),q.sub(a[1],b[1])]
const edgeKey=(a,b)=>a<b?a+':'+b:b+':'+a
const length1=(a,b)=>sub3(a,b).reduce((s,x)=>q.add(s,abs(x)),zero)
const center=p=>scale3(p.reduce(add3),third)
const portal=(a,b)=>scale3(add3(a,b),half)

// Terrain is an open, indexed surface. Distinct triangles sharing exactly
// two vertex IDs are adjacent. Layers may project onto the same XY point.
export function readTerrain(raw){
  check(raw&&Array.isArray(raw.vertices)&&Array.isArray(raw.faces)&&
    integer(raw.vertices.length,3,100000)&&integer(raw.faces.length,1,100000),'invalid_terrain')
  const origin=point(raw.origin??['0','0']),size=point(raw.chunkSize)
  check(size.every(v=>v.n>0n),'invalid_chunk_size')
  const vertices=Array.from(raw.vertices,vector),faces=[],seen=new Set(),edges=new Map()
  for(const [id,face] of raw.faces.entries()){
    check(Array.isArray(face)&&face.length===3&&new Set(face).size===3&&Array.from(face).every(i=>integer(i,0,vertices.length-1)),'invalid_terrain_face')
    const k=face.slice().sort((a,b)=>a-b).join(',')
    check(!seen.has(k),'duplicate_terrain_face');seen.add(k)
    const p=face.map(i=>vertices[i]),n=cross3(sub3(p[1],p[0]),sub3(p[2],p[0]))
    check(n[2].n!==0n,'degenerate_terrain_projection')
    const neighbors=[]
    faces.push({ids:face.slice(),p,n,center:center(p),neighbors})
    for(let j=0;j<3;j++){
      const a=face[j],b=face[(j+1)%3],edge=edgeKey(a,b)
      const uses=edges.get(edge)??[]
      check(uses.length<2,'nonmanifold_terrain_edge')
      if(uses.length){
        const other=uses[0],mid=portal(vertices[a],vertices[b])
        const cost=q.add(length1(faces[other].center,mid),length1(faces[id].center,mid))
        neighbors.push({face:other,mid,cost});faces[other].neighbors.push({face:id,mid,cost})
      }
      uses.push(id);edges.set(edge,uses)
    }
  }
  for(const f of faces)f.neighbors.sort((a,b)=>a.face-b.face)
  const blocked=raw.blocked??[]
  check(Array.isArray(blocked)&&new Set(blocked).size===blocked.length&&Array.from(blocked).every(i=>integer(i,0,faces.length-1)),'invalid_blocked_faces')
  return {vertices,faces,origin,size,blocked:new Set(blocked)}
}

// Each face is indexed in every chunk touched by its closed XY AABB.
// False positive entries are allowed; height query uses exact barycentrics.
// Limits bound index amplification before materializing any large loop.
function chunkRange(terrain,f){
  const lo=floorChunk([min(f.p.map(v=>v[0])),min(f.p.map(v=>v[1]))],terrain.origin,terrain.size)
  const hi=floorChunk([max(f.p.map(v=>v[0])),max(f.p.map(v=>v[1]))],terrain.origin,terrain.size)
  const count=(hi[0]-lo[0]+1n)*(hi[1]-lo[1]+1n)
  check(count<=4096n,'face_chunk_limit')
  return {lo,hi,count:Number(count)}
}
export function countChunkReferences(terrain){
  let total=0
  for(const f of terrain.faces){
    total+=chunkRange(terrain,f).count
    check(total<=1000000,'chunk_reference_limit')
  }
  return total
}
export function chunkBlock(terrain,start,end){
  let references=0
  const entries=new Map()
  for(let i=start;i<end;i++){
    const {lo,hi,count}=chunkRange(terrain,terrain.faces[i])
    references+=count;check(references<=1000000,'chunk_reference_limit')
    for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++){
      const k=key([x,y]),row=entries.get(k)??[]
      row.push(i);entries.set(k,row)
    }
  }
  return {entries:[...entries],references}
}
export function mergeChunkBlocks(blocks){
  let references=0
  const chunks=new Map()
  for(const b of blocks){
    references+=b.references;check(references<=1000000,'chunk_reference_limit')
    for(const [k,ids] of b.entries){
      const row=chunks.get(k)??[]
      for(const id of ids)row.push(id)
      chunks.set(k,row)
    }
  }
  return {chunks:new Map([...chunks].sort(([a],[b])=>a<b?-1:a>b?1:0)),references}
}
export function indexTerrain(terrain){
  countChunkReferences(terrain)
  return mergeChunkBlocks([chunkBlock(terrain,0,terrain.faces.length)])
}
function height(face,xy){
  const [a,b,c]=face.p,u=delta2(b,a),v=delta2(c,a),r=delta2(xy,a)
  const d=det2(u,v),wb=q.div(det2(r,v),d),wc=q.div(det2(u,r),d),wa=q.sub(one,q.add(wb,wc))
  if([wa,wb,wc].some(w=>w.n<0n))return null
  return [xy[0],xy[1],q.add(q.add(q.mul(wa,a[2]),q.mul(wb,b[2])),q.mul(wc,c[2]))]
}
export function terrainAt(terrain,index,xy){
  const chunk=key(floorChunk(xy,terrain.origin,terrain.size)),ids=index.chunks.get(chunk)??[]
  const hits=[]
  for(const id of ids){
    const p=height(terrain.faces[id],xy)
    if(p)hits.push({face:id,point:p,blocked:terrain.blocked.has(id)})
  }
  // Highest first, face ID tie-break. Return all layers, never silently pick.
  hits.sort((a,b)=>q.compare(b.point[2],a.point[2])||a.face-b.face)
  return {chunk,checked:ids.length,hits}
}
function readLocation(raw){
  check(raw&&Number.isSafeInteger(raw.face)&&raw.face>=0,'invalid_terrain_location')
  return {face:raw.face,xy:point(raw.xy)}
}
function readSlope(x){
  const r=q.parse(x);check(r.n>=0n,'invalid_max_slope');return r
}
function walkable(terrain,id,maxSlope2){
  const f=terrain.faces[id],n=f.n
  return !terrain.blocked.has(id)&&q.compare(q.add(q.mul(n[0],n[0]),q.mul(n[1],n[1])),q.mul(maxSlope2,q.mul(n[2],n[2])))<=0
}
class Heap{
  constructor(){this.data=[]}
  less(a,b){return q.compare(a.cost,b.cost)<0||(q.compare(a.cost,b.cost)===0&&a.id<b.id)}
  push(v){
    const a=this.data;a.push(v);let i=a.length-1
    while(i){const p=(i-1)>>1;if(!this.less(v,a[p]))break;a[i]=a[p];i=p}a[i]=v
  }
  pop(){
    const a=this.data,top=a[0],v=a.pop()
    if(a.length){let i=0;while(2*i+1<a.length){let j=2*i+1;if(j+1<a.length&&this.less(a[j+1],a[j]))j++;if(!this.less(a[j],v))break;a[i]=a[j];i=j}a[i]=v}
    return top
  }
}
// Shortest path in the explicit centroid/portal graph. The polyline stays
// inside its selected triangular faces, even on slopes. No radius clearance.
export function routeTerrain(terrain,start,end,maxSlope){
  check(start.face<terrain.faces.length&&end.face<terrain.faces.length,'invalid_terrain_location')
  const a=height(terrain.faces[start.face],start.xy),b=height(terrain.faces[end.face],end.xy)
  check(a&&b,'point_outside_face')
  const slope2=q.mul(maxSlope,maxSlope)
  if(!walkable(terrain,start.face,slope2)||!walkable(terrain,end.face,slope2))return {status:'blocked_endpoint',visited:0}
  if(start.face===end.face)return {status:'found',faces:[start.face],points:[format3(a),format3(b)],segmentFaces:[start.face],cost:q.format(length1(a,b)),visited:1}
  const dist=new Map([[start.face,length1(a,terrain.faces[start.face].center)]]),prev=new Map(),done=new Set()
  const heap=new Heap();heap.push({id:start.face,cost:dist.get(start.face)})
  while(heap.data.length){
    const {id,cost}=heap.pop()
    if(done.has(id))continue
    done.add(id)
    if(id===end.face)break
    for(const edge of terrain.faces[id].neighbors){
      if(done.has(edge.face)||!walkable(terrain,edge.face,slope2))continue
      const next=q.add(cost,edge.cost),old=dist.get(edge.face)
      if(old===undefined||q.compare(next,old)<0){
        dist.set(edge.face,next);prev.set(edge.face,{id,mid:edge.mid});heap.push({id:edge.face,cost:next})
      }
    }
  }
  if(!done.has(end.face))return {status:'unreachable',visited:done.size}
  const ids=[end.face],mids=[]
  while(ids.at(-1)!==start.face){const p=prev.get(ids.at(-1));ids.push(p.id);mids.push(p.mid)}
  ids.reverse();mids.reverse()
  const points=[format3(a),format3(terrain.faces[ids[0]].center)],segmentFaces=[ids[0]]
  for(let i=1;i<ids.length;i++){
    points.push(format3(mids[i-1]),format3(terrain.faces[ids[i]].center));segmentFaces.push(ids[i-1],ids[i])
  }
  points.push(format3(b));segmentFaces.push(end.face)
  return {status:'found',faces:ids,points,segmentFaces,cost:q.format(q.add(dist.get(end.face),length1(terrain.faces[end.face].center,b))),visited:done.size}
}
function readPath(raw){
  check(Array.isArray(raw)&&integer(raw.length,2,200002),'invalid_terrain_path')
  return Array.from(raw,vector)
}
// Advances along the supplied polyline using exact L1 distance; the
// terrainRoute segmentFaces field supplies surface membership separately.
export function advanceTerrainPath(path,distance){
  check(distance.n>=0n,'negative_travel_distance')
  let total=zero,segment=path.length-2,position=path.at(-1),found=false
  for(let i=0;i+1<path.length;i++){
    const len=length1(path[i],path[i+1]),next=q.add(total,len)
    if(!found&&len.n&&q.compare(distance,next)<0){
      const t=q.div(q.sub(distance,total),len)
      position=add3(path[i],scale3(sub3(path[i+1],path[i]),t));segment=i;found=true
    }
    total=next
  }
  const arrived=q.compare(distance,total)>=0,traveled=arrived?total:distance
  return {point:format3(position),segment,traveled:q.format(traveled),remaining:q.format(q.sub(total,traveled)),arrived}
}
export function terrainSummary(terrain,index){
  return {faces:terrain.faces.length,chunks:index.chunks.size,references:index.references,
    entries:[...index.chunks].map(([chunk,faces])=>({chunk:chunk.split(','),faces}))}
}
export function registerTerrain(rules){
  rules.set('terrainChunks',['closed_aabb_chunk_index',[readTerrain],(terrain,steps)=>{
    const index=indexTerrain(terrain);steps.push({faces:terrain.faces.length,references:index.references})
    return terrainSummary(terrain,index)
  }])
  rules.set('terrainAt',['chunk_and_barycentric_layers',[readTerrain,point],(terrain,xy,steps)=>{
    const r=terrainAt(terrain,indexTerrain(terrain),xy)
    steps.push({chunk:r.chunk,checked:r.checked})
    return {...r,hits:r.hits.map(h=>({...h,point:format3(h.point)}))}
  }])
  rules.set('terrainAdvance',['polyline_l1_travel',[readPath,q.parse],(path,distance,steps)=>{
    const r=advanceTerrainPath(path,distance);steps.push({segment:r.segment,metric:'L1'});return r
  }])
  rules.set('terrainRoute',['centroid_portal_dijkstra_l1',[readTerrain,readLocation,readLocation,readSlope],(terrain,a,b,slope,steps)=>{
    const r=routeTerrain(terrain,a,b,slope);steps.push({visited:r.visited,costMetric:'L1',maxSlope:q.format(slope)})
    return r
  }])
}
