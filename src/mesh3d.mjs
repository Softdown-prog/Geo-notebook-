import * as q from './rational.mjs'
import {vector,format3,sub3,dot3,cross3,volumes} from './geometry3d.mjs'

const check=q.requireInput
export function readMesh(input){
  check(input&&typeof input==='object'&&Object.keys(input).length===2
    &&Array.isArray(input.vertices)&&Array.isArray(input.faces),'invalid_mesh')
  check(input.vertices.length>=4&&input.faces.length>=4,'mesh_too_small')
  check(input.vertices.length<=50000&&input.faces.length<=100000,'mesh_too_large')
  const vertices=Array.from(input.vertices,vector)
  const unique=new Set(vertices.map(v=>format3(v).join(',')))
  check(unique.size===vertices.length,'duplicate_vertex')
  return {vertices,faces:input.faces}
}

function connected(ids,neighbors){
  const seen=new Set([ids[0]])
  for(const id of seen)for(const next of neighbors(id))seen.add(next)
  return seen.size===ids.length
}

export function meshVolume({vertices,faces},steps){
  const edges=new Map(),unique=new Set()
  const incident=vertices.map(()=>[]),adjacent=faces.map(()=>[])
  const planes=[]
  const min=vertices[0].slice(),max=min.slice()
  for(const v of vertices)for(let i=0;i<3;i++){
    if(q.compare(v[i],min[i])<0)min[i]=v[i]
    if(q.compare(v[i],max[i])>0)max[i]=v[i]
  }
  const progress={vertices:vertices.length,faces:faces.length}
  steps.push(progress)
  let sum=q.parse('0')
  for(const [index,face] of faces.entries()){
    progress.face=index
    check(Array.isArray(face)&&face.length===3,'non_triangular_face')
    const ids=Array.from(face)
    check(ids.every(i=>Number.isSafeInteger(i)&&i>=0&&i<vertices.length),'invalid_vertex_index')
    check(new Set(ids).size===3,'repeated_index')
    const key=ids.slice().sort((a,b)=>a-b).join(',')
    check(!unique.has(key),'duplicate_face')
    unique.add(key)
    const [a,b,c]=ids.map(i=>vertices[i])
    const normal=cross3(sub3(b,a),sub3(c,a))
    check(normal.some(x=>x.n!==0n),'degenerate_face')
    const offset=dot3(normal,a)
    sum=q.add(sum,offset)
    // Bound growth for unrelated rational denominators.
    check(sum.d.toString(2).length<=8192,'mesh_precision_limit')
    if(vertices.length*faces.length<=100000)planes.push({normal,offset})
    for(let j=0;j<3;j++){
      const u=ids[j],v=ids[(j+1)%3]
      incident[u].push(index)
      const id=Math.min(u,v)+','+Math.max(u,v)
      const edge=edges.get(id)
      if(!edge)edges.set(id,{u,index,paired:false})
      else{
        check(!edge.paired,'non_manifold_edge')
        edge.paired=true
        edge.conflict=edge.u===u
        adjacent[index].push(edge.index)
        adjacent[edge.index].push(index)
      }
    }
  }
  delete progress.face
  for(const [key,e] of edges){
    progress.edge=key
    check(e.paired,'open_edge')
    check(!e.conflict,'inconsistent_winding')
  }
  delete progress.edge
  check(connected([...faces.keys()],i=>adjacent[i]),'disconnected_shells')
  for(const [v,fan] of incident.entries()){
    progress.vertex=v
    check(fan.length>0,'unused_vertex')
    check(connected(fan,i=>adjacent[i].filter(j=>faces[j].includes(v))),'non_manifold_vertex')
  }
  delete progress.vertex
  steps.push({edges:edges.size,sumOfDeterminants:q.format(sum)})
  check(sum.n!==0n,'zero_signed_volume')
  const outward=sum.n>0n
  // Conservative support-plane screen. No triangle intersection solver.
  const support=planes.length===0?'skipped':planes.every(({normal,offset})=>
    vertices.every(v=>q.compare(dot3(normal,v),offset)*(outward?1:-1)<=0))?'passed':'failed'
  const euler=vertices.length-edges.size+faces.length
  const screening=outward&&support==='passed'&&euler===2?'candidate':'review'
  return {...volumes(sum),orientation:outward?'positive':'negative',support,euler,screening,
    bounds:{min:format3(min),max:format3(max),size:format3(sub3(max,min))}}
}
