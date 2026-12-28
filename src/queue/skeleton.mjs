import * as q from '../rational.mjs'
import {vector,dot3,det3,sub3} from '../geometry3d.mjs'

const check=q.requireInput
const equal=(a,b)=>q.compare(a,b)===0
const zero=q.parse('0'),one=q.parse('1')
const axis=v=>['x','y','z'].indexOf(v)
export function affine(m){
  check(Array.isArray(m)&&m.length===4,'invalid_matrix4')
  const rows=Array.from(m,row=>{
    check(Array.isArray(row)&&row.length===4,'invalid_matrix4')
    return Array.from(row,q.parse)
  })
  check(rows[3].map(q.format).join(',')==='0,0,0,1','not_affine')
  return rows
}
function rigid(m){
  const r=m.slice(0,3).map(v=>v.slice(0,3))
  check(r.every((a,i)=>r.every((b,j)=>equal(dot3(a,b),i===j?one:zero)))&&
    equal(det3(...r),one),'non_rigid_joint')
  return r
}
export function validateSkeleton(job){
  if(job.skeleton===undefined)return
  const {joints}=job.skeleton??{}
  check(Array.isArray(joints)&&joints.length===job.parts.length,'invalid_skeleton')
  check(job.parts.filter(p=>p.parent==null).length===1,'skeleton_root_count')
  for(const [i,j] of joints.entries()){
    check(j&&['root','fixed','hinge','slider'].includes(j.type),'invalid_joint')
    const isRoot=job.parts[i].parent==null
    check((j.type==='root')===isRoot,'invalid_root_joint')
    const anchor=isRoot?null:vector(j.anchor)
    let k=-1,low,high
    if(j.type==='hinge'||j.type==='slider'){
      k=axis(j.axis);check(k>=0,'invalid_joint_axis')
      low=q.parse(j.min);high=q.parse(j.max)
      check(q.compare(low,high)<=0,'invalid_joint_limits')
      if(j.type==='hinge'){
        // A signed rational sine is monotone on [-90,+90] degrees.
        check(q.compare(low,q.parse('-1'))>=0&&q.compare(high,one)<=0,'invalid_joint_limits')
      }
    }
    for(const pose of job.poses){
      const m=affine(pose[i]),r=rigid(m)
      if(isRoot)continue
      const offset=sub3(m.slice(0,3).map(row=>row[3]),anchor)
      check(offset.every((x,n)=>j.type==='slider'&&n===k||!x.n),'joint_anchor_mismatch')
      if(j.type!=='hinge'){
        check(r.every((a,n)=>a.every((x,p)=>equal(x,n===p?one:zero))),'joint_rotation_forbidden')
      }else{
        check(r[k].every((x,n)=>equal(x,n===k?one:zero)),'joint_axis_mismatch')
        const u=(k+1)%3,v=(k+2)%3
        check(r[u][u].n>=0n,'hinge_outside_supported_arc')
        const s=r[v][u]
        check(q.compare(s,low)>=0&&q.compare(s,high)<=0,'joint_limit_exceeded')
      }
      if(j.type==='slider')check(q.compare(offset[k],low)>=0&&q.compare(offset[k],high)<=0,'joint_limit_exceeded')
    }
  }
}
