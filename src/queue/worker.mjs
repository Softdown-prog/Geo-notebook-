import {processSkinContacts} from './skin-contact.mjs'
import {prepareSkinInterval,processSkinInterval} from './skin-interval.mjs'
import {parentPort,workerData} from 'node:worker_threads'
import {prepare,prepareMeshes,processBlock} from './pose.mjs'
import {prepareMotion,processMotion} from './motion.mjs'
import {prepareRig,deformRig} from './rig-job.mjs'

let cache,current='',rig
parentPort.on('message',task=>{
  try{
    const key=(task.skinInterval?'skin:':task.motion?'motion:':'pose:')+task.pose
    if(current!==key){
      cache=null;current=''
      if(workerData.rig){
        rig??=prepareRig(workerData)
        try{
          if(task.skinInterval)cache=prepareSkinInterval(rig,workerData.poses,task.pose)
          else {
            const meshes=deformRig(rig,workerData.poses[task.pose])
            const smooth=meshes.map(m=>m.smoothNormals?{zero:m.smoothNormals.zeroVertices.length,
              misaligned:m.smoothNormals.misalignedCorners.length}:null)
            cache=prepareMeshes(meshes,m=>({vertices:m.vertices,faces:m.faces}))
            cache.smooth=smooth
          }
        }
        catch(error){
          if(!(error instanceof RangeError))throw error
          // Keep inspecting other sampled frames, but never accept this one.
          cache={invalid:error.message}
        }
      }else cache=task.motion?prepareMotion(workerData,task.pose):prepare(workerData,task.pose)
      current=key
    }
    const result=cache.invalid?{pairs:0,contacts:[],uncertain:[],partial:false,invalid:cache.invalid}:
      task.skinInterval?processSkinInterval(cache,task):task.motion?processMotion(cache,task):processBlock(cache,task)
    if(task.skinInterval&&!result.invalid&&workerData.rig.continuousContacts)result.skinContacts=processSkinContacts(cache,task,result.skin)
    if(!task.motion&&!result.invalid&&task.start===0&&cache.smooth?.[task.part])result.smooth=cache.smooth[task.part]
    parentPort.postMessage({result,heapMB:Math.ceil(process.memoryUsage().heapUsed/1048576)})
  }catch(e){parentPort.postMessage({error:e.message})}
})
