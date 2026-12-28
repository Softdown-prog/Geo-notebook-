import * as q from './rational.mjs'

export function vector(input){
  q.requireInput(Array.isArray(input)&&input.length===3,'invalid_vector3')
  return Array.from(input,q.parse)
}
export const format3=v=>v.map(q.format)
export const add3=(a,b)=>a.map((x,i)=>q.add(x,b[i]))
export const sub3=(a,b)=>a.map((x,i)=>q.sub(x,b[i]))
export const scale3=(a,k)=>a.map(x=>q.mul(x,k))
export function dot3(a,b){
  return a.reduce((sum,x,i)=>q.add(sum,q.mul(x,b[i])),q.parse('0'))
}
export function cross3(a,b){
  return [0,1,2].map(i=>{
    const j=(i+1)%3,k=(i+2)%3
    return q.sub(q.mul(a[j],b[k]),q.mul(a[k],b[j]))
  })
}
export function det3(a,b,c){
  return dot3(a,cross3(b,c))
}
export function volumes(det){
  const signed=q.div(det,q.parse('6'))
  return {signedVolume:q.format(signed),volume:q.format({...signed,n:signed.n<0n?-signed.n:signed.n})}
}
export function register3D(rules){
  for(const [name,op,read] of [
    ['vectorAdd3',add3,vector],['vectorSub3',sub3,vector],
    ['vectorScale3',scale3,q.parse],['cross3',cross3,vector],['dot3',dot3,vector]
  ]){
    rules.set(name,[name,[vector,read],(a,b,steps)=>{
      steps.push({a:format3(a),b:read===vector?format3(b):q.format(b)})
      const result=op(a,b)
      return Array.isArray(result)?format3(result):q.format(result)
    }])
  }
  rules.set('determinant3',['scalar_triple_product',[vector,vector,vector],(a,b,c,steps)=>{
    const normal=cross3(b,c)
    steps.push({cross:format3(normal),first:format3(a)})
    return q.format(dot3(a,normal))
  }])
  rules.set('tetrahedronVolume',['det_edges_over_six',[vector,vector,vector,vector],(a,b,c,d,steps)=>{
    const edges=[b,c,d].map(p=>sub3(p,a))
    const det=det3(...edges)
    steps.push({edges:edges.map(format3),determinant:q.format(det)})
    return {...volumes(det),coplanar:det.n===0n}
  }])
}
