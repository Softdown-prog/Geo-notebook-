import {readRig,readSkin,rigFrames,bonePose,skinMesh} from '../rig.mjs'
import {meshVolume} from '../mesh3d.mjs'
import {requireInput as check,compare} from '../rational.mjs'

export function compileRigJob(job){
  if(job.rig===undefined)return job
  check(job.poses===undefined&&job.motion===undefined&&job.skeleton===undefined,'rig_contract_conflict')
  check(Array.isArray(job.parts)&&job.parts.length>=1&&job.parts.length<=32,'invalid_job')
  const rig=readRig(job.rig)
  for(const part of job.parts){
    check(part&&part.parent==null,'rig_part_parent_forbidden')
    const skin=readSkin(part,rig.bones.length)
    // Bind topology must be valid even if the first animated key is bent.
    meshVolume(skin,[])
  }
  return {...job,poses:rigFrames(rig)}
}
export function prepareRig(job){
  const rig=readRig(job.rig)
  return {rig,skins:job.parts.map(part=>readSkin(part,rig.bones.length))}
}
export function deformRig(compiled,frame){
  const world=bonePose(compiled.rig,frame)
  return compiled.skins.map(skin=>skinMesh(compiled.rig,skin,world))
}
export function rigCoverage(job,poses){
  const rig=readRig(job.rig)
  const equal=(a,b)=>compare(a,b)===0
  // A single shared rigid transform or a common translation preserves
  // every spatial incidence of the model throughout the corresponding arc.
  const commonBone=job.parts[0].weights[0][0][0]
  const rigid=job.parts.every(part=>part.weights.every(row=>row.length===1&&row[0][0]===commonBone))
  const intervals=poses.slice(1).map((p,from)=>{
    const a=poses[from],key=job.poses[from].segment
    const start=rig.keys[key],end=rig.keys[key+1]??start
    const translation=start.angles.every((x,i)=>equal(x,end.angles[i]))
    const certified=rigid||translation
    const rejected=a.decision==='reject'||p.decision==='reject'
    const clear=certified&&a.decision==='candidate'&&p.decision==='candidate'
    return {from,to:from+1,decision:rejected?'reject':clear?'candidate':'review',
      reason:rejected?'sample_rejected':clear?(rigid?'shared_rigid_arc':'common_translation'):
        certified?'sample_pending_or_review':'continuous_skinning_not_certified'}
  })
  return {method:'rational_half_angle_lbs',sampleDecision:poses.some(p=>p.decision==='reject')?'reject':
    poses.every(p=>p.decision==='candidate')?'candidate':'review',intervals}
}
