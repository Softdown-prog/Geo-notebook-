import {torus} from './torus.mjs'
import {verify} from '../src/verify.mjs'
for(const name of ['torus','pierced','reversed','dense','budget']){
  const mesh=name==='budget'?torus(96,48):name==='dense'?torus(64,32):torus()
  if(name==='pierced')mesh.vertices[0]=['1800','0','100']
  if(name==='reversed')mesh.faces.forEach(f=>f.reverse())
  const {status,diagnostic,result,steps}=verify({version:1,op:'renderCheck',args:[mesh]})
  console.log(JSON.stringify({name,vertices:mesh.vertices.length,faces:mesh.faces.length,
    status,diagnostic,decision:result?.screening??'reject',volume:result?.volume,contacts:steps.at(-1)?.contacts}))
}
