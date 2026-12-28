import {organic} from './organic.mjs'
const zero=['0','0','0']
export function gentleSkin(){
  const mesh={vertices:[zero,['4','0','0'],['0','4','0'],['0','0','4']],faces:[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]}
  return {rig:{bones:[{name:'root',offset:zero},{name:'move',parent:0,offset:zero,axis:'z',min:'-1',max:'1'}],
    keys:[{angles:['0','0'],root:zero},{angles:['0','1/100'],root:['4','1','0']}],steps:1,continuous:true,continuousContacts:true},
    parts:[{name:'skin',mesh,weights:[[[0,'1']],[[0,'1/2'],[1,'1/2']],[[1,'1']],[[0,'1']]]}]}
}
export function organicSkin(rings=6,sides=8){
  const job=gentleSkin(),mesh=organic(rings,sides,6000,500,120)
  job.rig.bones[1].offset=['3000','0','0'];job.rig.keys[1].angles[1]='1/1000'
  job.rig.keys[1].root=['5','-7','2']
  const weights=mesh.vertices.map(([x])=>Number(x)<=1500?[[0,'1']]:Number(x)>=4500?[[1,'1']]:[[0,'1/2'],[1,'1/2']])
  job.parts=[{name:'pele_organica',mesh,weights,smooth:true}]
  return job
}
// Procedural height field of a sloped map; a rectangular blocked strip
// contains a gap. Faces share indexed edges across chunk boundaries.
export function terrainFixture(n=64){
  const vertices=[],faces=[],blocked=[]
  const width=n+1,id=(x,y)=>y*width+x
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
    vertices.push([String(x-Math.floor(n/2)),String(y-Math.floor(n/2)),String(x+Math.floor(y/8))+'/4'])
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(x===Math.floor(n/2)&&Math.abs(y-Math.floor(n/2))>1)blocked.push(faces.length,faces.length+1)
    faces.push([id(x,y),id(x+1,y),id(x+1,y+1)],[id(x,y),id(x+1,y+1),id(x,y+1)])
  }
  return {vertices,faces,blocked,chunkSize:['8','8']}
}

// Fixed regression obtained by a local deterministic search over small
// bone rigs. Bind box is closed and oriented; endpoints are candidates;
// the midpoint has a self-intersection in the single weighted mesh.
export function foldedSkin(){
  const mesh={vertices:[[0,0,0],[2,0,0],[2,3,0],[0,3,0],[0,0,4],[2,0,4],[2,3,4],[0,3,4]].map(v=>v.map(String)),
    faces:[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]]}
  return {rig:{bones:[{name:'base',offset:zero},
    {name:'a',parent:0,offset:['-1','0','-2'],axis:'x',min:'-4',max:'4'},
    {name:'b',parent:0,offset:['0','-1','0'],axis:'z',min:'-4',max:'4'}],
    keys:[{angles:['0','-2','-1/2'],root:zero},{angles:['0','-1/2','-1'],root:zero}],steps:1,
    continuous:true,continuousContacts:true},
    parts:[{name:'skin',mesh,weights:[[[2,'1']],[[0,'1/2'],[1,'1/2']],[[1,'1']],[[0,'1/2'],[1,'1/2']],
      [[2,'1']],[[0,'1']],[[1,'1/2'],[2,'1/2']],[[0,'1/2'],[2,'1/2']]]}]}
}
