// Shared original benchmark kernels and independent direct CPU references.
const f=Math.fround,L=(dst,buffer)=>({op:'load',dst,buffer}),S=(src,buffer=0)=>({op:'store',src,buffer}),
  C=(dst,value)=>({op:'const',dst,value}),B=(op,dst,a,b)=>({op,dst,a,b})
const spec=(registers,inputCount,outputCount,instructions)=>({version:1,registers,inputCount,outputCount,instructions})
export function benchmarkWorkloads(size){
const vector=spec(3,2,1,[L(0,0),L(1,1),B('add',2,0,1),S(2)])
const matrix=[[2,-1,3,5],[1,4,-2,-7],[-3,1,2,9]]
const affineCode=[L(0,0),L(1,1),L(2,2)]
for(let row=0;row<3;row++){
  const [a,b,c,d]=matrix[row]
  affineCode.push(C(3,a),C(4,b),C(5,c),C(6,d),B('mul',7,0,3),B('mul',8,1,4),B('add',7,7,8),
    B('mul',8,2,5),B('add',7,7,8),B('add',7,7,6),S(7,row))
}
const affine=spec(9,3,3,affineCode)
const heavyCode=[L(0,0),C(1,0.5),C(2,1)]
for(let i=0;i<48;i++)heavyCode.push(B('mul',0,0,1),B('add',0,0,2))
heavyCode.push(S(0))
const heavy=spec(3,1,1,heavyCode)
const inputs=Array.from({length:3},(_,j)=>Float32Array.from({length:size},(_,i)=>(i*(j+3)%997)-498))
const cases=[
  {name:'vector_add',spec:vector,inputs:inputs.slice(0,2),reference:([a,b])=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++)o[i]=f(a[i]+b[i]);return [o]},exact:true},
  {name:'affine_3d',spec:affine,inputs,reference:([x,y,z])=>matrix.map(([a,b,c,d])=>{const o=new Float32Array(x.length);for(let i=0;i<x.length;i++)o[i]=f(f(f(f(x[i]*a)+f(y[i]*b))+f(z[i]*c))+d);return o}),exact:true},
  {name:'arithmetic_96',spec:heavy,inputs:inputs.slice(0,1),reference:([a])=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++){let v=a[i];for(let n=0;n<48;n++)v=f(f(v*0.5)+1);o[i]=v}return [o]},exact:false}
]

return cases
}
