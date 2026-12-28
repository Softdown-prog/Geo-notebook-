import {readRig,readSkin,rigFrames,bonePose,skinMesh} from '../rig.mjs'
import {meshVolume} from '../mesh3d.mjs'
import {requireInput as check,compare} from '../rational.mjs'

export function compileRigJob(job){
  if(job.rig===undefined)return job
  check(job.poses===undefined&&job.motion===undefined&&job.skeleton===undefined,'rig_contract_conflict')
  check(Array.isArray(job.parts)&&job.parts.length>=1&&job.parts.length<=32,'invalid_job')
  check(job.rig&&typeof job.rig==='object','invalid_rig')
  check(job.rig.continuous===undefined||typeof job.rig.continuous==='boolean','invalid_continuous_flag')
  check(job.rig.continuousContacts===undefined||typeof job.rig.continuousContacts==='boolean','invalid_contacts_flag')
  check(!job.rig.continuousContacts||job.rig.continuous,'continuous_contacts_require_intervals')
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
export function rigCoverage(job,poses,deformation=[]){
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
    const proof=deformation[from]
    const contacts=proof?.contacts
    const separated=Boolean(contacts&&proof.pending===0&&proof.unresolved===0&&!contacts.partial&&!contacts.unresolved&&!contacts.witnesses.length&&!proof.invalid.length)
    const certified=rigid||translation||Boolean(proof?.affine&&proof.pending===0&&proof.unresolved===0)||separated
    const rejected=a.decision==='reject'||p.decision==='reject'||Boolean(proof?.witnesses.length||contacts?.witnesses.length)
    const clear=certified&&(!proof||proof.pending===0)&&a.decision==='candidate'&&p.decision==='candidate'
    return {from,to:from+1,decision:rejected?'reject':clear?'candidate':'review',
      reason:proof?.witnesses.length?'continuous_zero_area':contacts?.witnesses.length?'continuous_contact':rejected?'sample_rejected':clear?
        (rigid?'shared_rigid_arc':translation?'common_translation':proof?.affine?'shared_positive_affine':'continuous_surface_separation'):
        certified?'sample_pending_or_review':proof&&proof.pending===0&&proof.unresolved===0?
        'continuous_faces_nonzero_contacts_unresolved':'continuous_skinning_not_certified',
      ...(proof?{deformation:proof}:{})}
  })
  return {method:'rational_half_angle_lbs',sampleDecision:poses.some(p=>p.decision==='reject')?'reject':
    poses.every(p=>p.decision==='candidate')?'candidate':'review',intervals}
}
