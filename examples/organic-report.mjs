import {creature,frame} from './organic.mjs'
import {torus} from './torus.mjs'
import {inspect} from '../src/queue/coordinator.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'geo-render-'))
try{
  const job=creature(96,48)
  if(process.argv.includes('--job'))console.log(JSON.stringify(job))
  else{
    const checkpoint=join(dir,'state.json')
    const pause=await inspect(job,{workers:2,checkpoint,maxBlocks:7})
    const resumed=await inspect(job,{workers:2,checkpoint})
    const serial=await inspect(job,{workers:1})
    assert.deepEqual(resumed,serial)
    const dense=await inspect({parts:[{name:'toro',mesh:torus(96,48)}],poses:[[frame(0,0)]]})
    console.log(JSON.stringify({faces:job.parts.map(p=>p.mesh.faces.length),
      pausedAt:pause.completed,identical:true,resumed,dense},null,2))
  }
}finally{await rm(dir,{recursive:true,force:true})}
