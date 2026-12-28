import * as q from './rational.mjs'
import {vector,format3,det3,cross3,dot3} from './geometry3d.mjs'

function readMatrix(rows){
  q.requireInput(Array.isArray(rows)&&rows.length===4,'invalid_matrix4')
  const m=Array.from(rows,row=>{
    q.requireInput(Array.isArray(row)&&row.length===4,'invalid_matrix4')
    return Array.from(row,q.parse)
  })
  q.requireInput(m[3].map(q.format).join(',')==='0,0,0,1','not_affine')
  return m
}
const show=m=>m.map(row=>row.map(q.format))
const product=(row,v)=>row.reduce((s,x,i)=>q.add(s,q.mul(x,v[i])),q.parse('0'))
const linear=m=>m.slice(0,3).map(r=>r.slice(0,3))
function normalMap(m,steps){
  const rows=linear(m),det=det3(...rows)
  steps.push({determinant:q.format(det),reverseWinding:det.n<0n})
  q.requireInput(det.n!==0n,'singular_linear_part')
  const cofactors=rows.map((_,i)=>cross3(rows[(i+1)%3],rows[(i+2)%3]))
  return n=>{
    q.requireInput(n.some(x=>x.n!==0n),'zero_normal')
    return format3(cofactors.map(row=>q.div(dot3(row,n),det)))
  }
}
export function registerAffine(rules,readSurface,meshVolume){
  rules.set('compose4',['A_times_B',[readMatrix,readMatrix],(a,b,steps)=>{
    steps.push({order:['B','A']})
    const columns=b.map((_,i)=>b.map(row=>row[i]))
    return show(a.map(row=>columns.map(col=>product(row,col))))
  }])
  for(const [op,w] of [['transformPoint3','1'],['transformVector3','0']]){
    rules.set(op,['homogeneous_product',[readMatrix,vector],(m,v,steps)=>{
      steps.push({w})
      return format3(m.slice(0,3).map(row=>product(row,[...v,q.parse(w)])))
    }])
  }
  rules.set('transformNormal3',['inverse_transpose',[readMatrix,vector],(m,n,steps)=>{
    return normalMap(m,steps)(n)
  }])
  rules.set('transformMesh3',['affine_mesh',[readMatrix,readSurface],(m,mesh,steps)=>{
    meshVolume(mesh,steps)
    const normal=normalMap(m,steps)
    const reverse=steps.at(-1).reverseWinding
    const order=row=>reverse?[row[0],row[2],row[1]]:row.slice()
    const vertices=mesh.vertices.map(v=>format3(m.slice(0,3).map(row=>product(row,[...v,q.parse('1')]))))
    const result={vertices,faces:mesh.faces.map(order)}
    if(mesh.normals)result.cornerNormals=mesh.normals.map(row=>order(row.map(normal)))
    // Keep the result readable under the same rational input limits.
    readSurface(result)
    return result
  }])
  rules.set('rotation4',['rational_axis_rotation',[axis,q.parse,q.parse],(i,c,s,steps)=>{
    q.requireInput(q.format(q.add(q.mul(c,c),q.mul(s,s)))==='1','invalid_rotation')
    const m=Array.from({length:4},(_,r)=>Array.from({length:4},(_,k)=>q.parse(r===k?'1':'0')))
    const j=(i+1)%3,k=(i+2)%3
    m[j][j]=m[k][k]=c;m[j][k]=q.sub(q.parse('0'),s);m[k][j]=s
    steps.push({axis:'xyz'[i],cos:q.format(c),sin:q.format(s)})
    return show(m)
  }])
}
function axis(value){
  const i=['x','y','z'].indexOf(value)
  q.requireInput(i>=0,'invalid_axis')
  return i
}
