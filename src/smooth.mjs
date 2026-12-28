import * as q from './rational.mjs'
import {vector,add3,sub3,cross3,dot3,format3} from './geometry3d.mjs'
import {readMesh,meshVolume} from './mesh3d.mjs'
import {integerRoot} from './roots.mjs'

const zero=q.parse('0')
export function smoothDirections(mesh){
  // Area-weighted sum on the deformed geometry (not a blend of bind normals).
  const sums=mesh.vertices.map(()=>[zero,zero,zero])
  const normals=mesh.faces.map(ids=>{
    const [a,b,c]=ids.map(i=>mesh.vertices[i])
    const n=cross3(sub3(b,a),sub3(c,a))
    for(const i of ids)sums[i]=add3(sums[i],n)
    return n
  })
  const zeroVertices=[],misalignedCorners=[]
  for(const [i,n] of sums.entries())if(n.every(x=>!x.n))zeroVertices.push(i)
  for(const [i,face] of mesh.faces.entries())for(const [corner,v] of face.entries()){
    if(dot3(sums[v],normals[i]).n<=0n)misalignedCorners.push([i,corner])
  }
  // Preserve exact directions; unit lengths generally require square roots.
  return {directions:sums.map(format3),zeroVertices,misalignedCorners,
    decision:zeroVertices.length||misalignedCorners.length?'review':'candidate'}
}

// Component-wise truncation toward zero, with absolute error < 10^-9.
export function unitNormal9(raw){
  const n=vector(raw),length2=dot3(n,n),factor=1000000000n
  q.requireInput(length2.n>0n,'zero_normal')
  return n.map(x=>{
    const scaled2=q.div(q.mul(x,x),length2)
    const k=integerRoot(scaled2.n*factor*factor/scaled2.d)
    return (x.n<0n&&k?'-':'')+String(k/factor)+'.'+String(k%factor).padStart(9,'0')
  })
}
export function registerSmooth(rules){
  rules.set('smoothNormals3',['area_weighted_vertex_directions',[readMesh],(mesh,steps)=>{
    meshVolume(mesh,steps)
    return smoothDirections(mesh)
  }])
}
