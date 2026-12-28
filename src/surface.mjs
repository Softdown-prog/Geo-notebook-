import * as q from './rational.mjs'
import {vector,sub3,cross3,dot3} from './geometry3d.mjs'
import {readMesh,meshVolume} from './mesh3d.mjs'

const zero=q.parse('0'),one=q.parse('1')
const axes=[0,1,2]
function triangle(vertices,ids,index){
  const p=ids.map(i=>vertices[i])
  const n=cross3(sub3(p[1],p[0]),sub3(p[2],p[0]))
  const min=p[0].slice(),max=min.slice()
  for(const v of p)for(const k of axes){
    if(q.compare(v[k],min[k])<0)min[k]=v[k]
    if(q.compare(v[k],max[k])>0)max[k]=v[k]
  }
  return {p,n,min,max,ids,index}
}

// Clip a segment parameter against the plane equality and three inward
// half-spaces. Keeping a closed interval includes coplanar tangencies.
function intersects(a,b,t){
  let lo=zero,hi=one
  function clip(x,y){
    if(x.n<0n&&y.n<0n)return false
    if(x.n>=0n&&y.n>=0n)return true
    const root=q.div(x,q.sub(x,y))
    if(x.n<0n&&q.compare(root,lo)>0)lo=root
    if(y.n<0n&&q.compare(root,hi)<0)hi=root
    return q.compare(lo,hi)<=0
  }
  const x=dot3(t.n,sub3(a,t.p[0])),y=dot3(t.n,sub3(b,t.p[0]))
  if(!clip(x,y)||!clip(q.sub(zero,x),q.sub(zero,y)))return false
  for(const i of axes){
    const v=t.p[i],edge=sub3(t.p[(i+1)%3],v)
    const inward=cross3(t.n,edge)
    if(!clip(dot3(inward,sub3(a,v)),dot3(inward,sub3(b,v))))return false
  }
  return true
}
export function conflict(a,b){
  const shared=a.ids.filter(i=>b.ids.includes(i))
  if(shared.length===2){
    // Noncoplanar neighbors share only their edge. In the same plane,
    // consistently wound triangles overlap iff their normals oppose.
    const third=b.p[b.ids.findIndex(i=>!shared.includes(i))]
    return dot3(a.n,sub3(third,a.p[0])).n===0n&&dot3(a.n,b.n).n<0n
  }
  // Beyond a common vertex, any extra overlap reaches an opposite edge.
  for(const [s,t] of [[a,b],[b,a]])for(const i of axes){
    const j=(i+1)%3
    if(shared.includes(s.ids[i])||shared.includes(s.ids[j]))continue
    if(intersects(s.p[i],s.p[j],t))return true
  }
  return false
}
export function tree(items){
  const min=items[0].min.slice(),max=items[0].max.slice()
  for(const t of items)for(const k of axes){
    if(q.compare(t.min[k],min[k])<0)min[k]=t.min[k]
    if(q.compare(t.max[k],max[k])>0)max[k]=t.max[k]
  }
  if(items.length<=4)return {min,max,items}
  const extent=sub3(max,min)
  const k=axes.reduce((best,i)=>q.compare(extent[i],extent[best])>0?i:best,0)
  items.sort((a,b)=>q.compare(a.min[k],b.min[k]))
  const mid=Math.floor(items.length/2)
  return {min,max,left:tree(items.slice(0,mid)),right:tree(items.slice(mid))}
}
export function overlaps(a,b){
  return axes.every(k=>q.compare(a.min[k],b.max[k])<=0&&q.compare(b.min[k],a.max[k])<=0)
}
export function scan(tris,limit=500000){
  const root=tree(tris.slice())
  let comparisons=0,pairs=0
  for(const a of tris){
    const stack=[root]
    while(stack.length){
      const node=stack.pop()
      if(comparisons>=limit)return {status:'partial',comparisons,pairs}
      comparisons++
      if(!overlaps(a,node))continue
      if(!node.items){stack.push(node.right,node.left);continue}
      for(const b of node.items){
        if(b.index<=a.index||!overlaps(a,b))continue
        if(pairs>=50000)return {status:'partial',comparisons,pairs}
        pairs++
        if(conflict(a,b))return {status:'intersection',faces:[a.index,b.index],comparisons,pairs}
      }
    }
  }
  return {status:'clear',comparisons,pairs}
}
export function readSurface(input){
  q.requireInput(input&&typeof input==='object'&&Object.keys(input).every(k=>['vertices','faces','cornerNormals'].includes(k)),'invalid_mesh')
  const {vertices,faces,cornerNormals}=input
  const mesh=readMesh({vertices,faces})
  if(cornerNormals!==undefined){
    q.requireInput(Array.isArray(cornerNormals)&&cornerNormals.length===faces.length,'invalid_normals')
    mesh.normals=Array.from(cornerNormals,row=>{
      q.requireInput(Array.isArray(row)&&row.length===3,'invalid_normals')
      return Array.from(row,vector)
    })
  }
  return mesh
}
export function prepareSurface(mesh,steps){
  const result=meshVolume(mesh,steps)
  const triangles=mesh.faces.map((ids,i)=>triangle(mesh.vertices,ids,i))
  let nonUnit=0
  if(mesh.normals)for(const t of triangles)for(const j of axes){
    const n=mesh.normals[t.index][j],length=dot3(n,n)
    if(!length.n||dot3(n,t.n).n<=0n){
      steps.push({face:t.index,corner:j})
      throw new RangeError(!length.n?'zero_normal':'misaligned_normal')
    }
    if(q.compare(length,one)!==0)nonUnit++
  }
  const normals={source:mesh.normals?'provided':'geometric',nonUnit}
  return {result,triangles,normals}
}
export function renderCheck(mesh,steps){
  const {result,triangles,normals}=prepareSurface(mesh,steps)
  const contacts=scan(triangles)
  steps.push({normals,contacts})
  q.requireInput(contacts.status!=='intersection','self_intersection')
  // Closed connected oriented manifolds may be concave or have handles.
  const screening=contacts.status==='clear'&&result.orientation==='positive'&&!normals.nonUnit?'candidate':'review'
  return {...result,normals,contacts,screening}
}
