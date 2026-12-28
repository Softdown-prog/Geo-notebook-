import {organic} from './organic.mjs'
import * as q from '../src/rational.mjs'

const root=['0','0','0']
const key=(...angles)=>({angles,root:root.slice()})
const translate=(mesh,x,y=0,z=0)=>({faces:mesh.faces,vertices:mesh.vertices.map(p=>
  p.map((v,i)=>String(Number(v)+[x,y,z][i])))})
const rigidPart=(name,mesh,bone)=>({name,mesh,weights:mesh.vertices.map(()=>[[bone,'1']])})

export function swimmer(rings=24,sides=16,scale=1){
  const mesh=organic(rings,sides,6000*scale,350*scale,120*scale)
  const weights=mesh.vertices.map(([x])=>{
    const n=Number(x)
    const blend=(bone,start,end)=>{
      start*=scale;end*=scale
      const w=q.div(q.parse(String(n-start)),q.parse(String(end-start)))
      return [[bone,q.format(q.sub(q.parse('1'),w))],[bone+1,q.format(w)]]
    }
    if(n<=1250*scale)return [[0,'1']]
    if(n<2750*scale)return blend(0,1250,2750)
    if(n<=3250*scale)return [[1,'1']]
    if(n<4750*scale)return blend(1,3250,4750)
    return [[2,'1']]
  })
  return {rig:{bones:[
    {name:'base',offset:root},
    {name:'meio',parent:0,offset:[String(2000*scale),'0','0'],axis:'z',min:'-1',max:'1'},
    {name:'cauda',parent:1,offset:[String(2000*scale),'0','0'],axis:'y',min:'-1',max:'1'}],
    keys:[key('0','0','0'),key('0','1/3','-1/4'),key('0','-1/3','1/4')],steps:4},
    parts:[{name:'corpo_flexivel',mesh,weights}]}
}
// A hinged appendage sweeps into a stationary organic torso at the
// middle of the arc. Neither endpoint touches the body.
export function sweepingCreature(){
  const body=translate(organic(14,12,1400,350),2000)
  const limb=translate(organic(12,12,1200,220),1000)
  return {rig:{bones:[
    {name:'tronco',offset:root},
    {name:'junta',parent:0,offset:root,axis:'z',min:'-1',max:'1'}],
    keys:[key('0','-1'),key('0','1')],steps:4},
    parts:[rigidPart('corpo',body,0),rigidPart('membro',limb,1)]}
}
export function rigidCreature(){
  const mesh=organic(12,12,4000,400)
  return {rig:{bones:[{name:'raiz',offset:root,axis:'z',min:'-1',max:'1'}],
    keys:[key('-1'),key('1')],steps:4},parts:[rigidPart('criatura',mesh,0)]}
}
