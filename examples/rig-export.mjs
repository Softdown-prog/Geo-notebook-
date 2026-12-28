import {readFile} from 'node:fs/promises'
import {compileRigJob,prepareRig,deformRig} from '../src/queue/rig-job.mjs'
import {unitNormal9} from '../src/smooth.mjs'
import * as q from '../src/rational.mjs'

const [path,index='0',format='json']=process.argv.slice(2)
function decimal(raw){
  const {n,d}=q.parse(raw),factor=1000000000n
  const scaled=((n<0n?-n:n)*factor*2n+d)/(2n*d)
  const whole=scaled/factor,frac=String(scaled%factor).padStart(9,'0')
  return (n<0n&&scaled?'-':'')+whole+'.'+frac
}
try{
  if(!path||!['json','obj'].includes(format))throw Error('usage: node examples/rig-export.mjs job.json frame [json|obj]')
  const job=compileRigJob(JSON.parse(await readFile(path,'utf8')))
  const i=Number(index)
  if(!job.rig||!Number.isSafeInteger(i)||!job.poses[i])throw Error('invalid_rig_frame_index')
  const meshes=deformRig(prepareRig(job),job.poses[i])
  if(format==='json')console.log(JSON.stringify({frame:job.poses[i],parts:meshes.map((mesh,k)=>({name:job.parts[k].name,mesh}))}))
  else{
    console.log('# Geo Notebook | rounded OBJ, inspect exported mesh separately')
    let offset=1,normalOffset=1
    for(const [k,mesh] of meshes.entries()){
      console.log('o part_'+k)
      for(const p of mesh.vertices)console.log('v '+p.map(decimal).join(' '))
      const smooth=mesh.smoothNormals
      if(smooth){
        if(smooth.decision!=='candidate')throw Error('smooth_normals_require_review')
        for(const n of smooth.directions)console.log('vn '+unitNormal9(n).join(' '))
      }
      for(const f of mesh.faces)console.log('f '+f.map(j=>smooth?(j+offset)+'//'+(j+normalOffset):j+offset).join(' '))
      if(smooth)normalOffset+=mesh.vertices.length
      offset+=mesh.vertices.length
    }
  }
}catch(error){
  console.error(error.message);process.exitCode=2
}
