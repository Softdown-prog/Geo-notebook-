import {organic} from './organic.mjs'
import * as q from '../src/rational.mjs'
const zero=['0','0','0']
const rotZ=[['3/5','-4/5','0'],['4/5','3/5','0'],['0','0','1']]
const rotX=[['1','0','0'],['0','4/5','-3/5'],['0','3/5','4/5']]
const translated=(mesh,offset)=>({vertices:mesh.vertices.map(p=>p.map((x,i)=>String(Number(x)+offset[i]))),faces:mesh.faces})
const bone=(name,parent,offset,axis,bindRotation)=>({name,parent,offset:offset.map(String),axis,min:'-2',max:'2',...(bindRotation?{bindRotation}:{})})
// Multi-branch creature with a chain of four bones, paired fins and up to four
// influences on the central transitions. Pieces are separated deliberately.
export function ribbonCreature(rings=24,sides=16){
  const body=organic(rings,sides,12000,700,320)
  const bones=[{name:'root',offset:zero},
    bone('neck',0,[2500,0,0],'z',rotX),bone('spine',1,[3000,0,0],'y'),
    bone('tail',2,[3500,0,0],'z',rotX),
    bone('finL',1,[0,2200,0],'x',rotZ),bone('finR',1,[0,-2200,0],'x',rotZ)]
  const weights=body.vertices.map(([x])=>{
    const n=Number(x),influences=[0,3500,7000,10500].map((center,i)=>[i,Math.max(0,6000-Math.abs(n-center))]).filter(row=>row[1]>0)
    const sum=influences.reduce((s,row)=>s+row[1],0)
    return influences.map(([i,w])=>[i,q.format(q.div(q.parse(String(w)),q.parse(String(sum))))])
  })
  const finL=translated(organic(10,12,2300,280,120),[2500,2300,0])
  const finR=translated(organic(10,12,2300,280,-120),[2500,-2300,0])
  return {rig:{bones,steps:3,continuous:true,keys:[
    {angles:['0','0','0','0','0','0'],root:zero},
    {angles:['0','1/120','-1/130','1/100','1/14','-1/14'],root:['20','10','0']},
    {angles:['0','-1/120','1/130','-1/100','-1/14','1/14'],root:['40','20','0']}
  ]},parts:[{name:'pele',mesh:body,weights,smooth:true},
    ...[[finL,4],[finR,5]].map(([mesh,i])=>({name:'fin'+i,mesh,weights:mesh.vertices.map(()=>[[i,'1']]),smooth:true}))]}
}

// Uniformly blended mesh: two moving bones form a common affine map.
// In the failure case the endpoints are nonsingular but the mid-arc
// rotation pair cancels both planar directions, collapsing triangles.
export function blendedCreature(collapse=false){
  const mesh=organic(12,12,3000,450,120)
  return {rig:{bones:[{name:'root',offset:zero},bone('a',0,[0,0,0],'z'),bone('b',0,[0,0,0],'z')],
    continuous:true,steps:1,keys:[
      {angles:collapse?['0','1/2','-1/2']:['0','0','0'],root:zero},
      {angles:collapse?['0','3/2','-3/2']:['0','1/8','-1/8'],root:zero}
    ]},parts:[{name:'pele',mesh,weights:mesh.vertices.map(()=>[[1,'1/2'],[2,'1/2']]),smooth:!collapse}]}
}
