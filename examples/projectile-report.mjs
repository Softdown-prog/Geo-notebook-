import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
import {projectileBatch} from '../src/queue/projectile-batch.mjs'
import * as q from '../src/rational.mjs'

const z=['0','0','0'],state=(v,p=z)=>({position:p,velocity:v})
const request=(op,...args)=>({version:1,op,args})
function calc(op,...args){const r=verify(request(op,...args));assert.equal(r.status,'verified',r.diagnostic);return r.result}
const scene=(...boxes)=>({boxes,depth:18}),box=(id,min,max)=>({id,min,max})
const clock=()=>performance.now(),elapsed=t=>Math.round(performance.now()-t)/1000
const f=(n,d)=>q.format(q.div(q.parse(String(n)),q.parse(String(d))))
let start=clock(),arcs=0,walls=0,windCases=0
for(let i=0;i<1024;i++){
  const s=state([f(i%19-9,2),f(i%17-8,3),f(i%11-5,4)],[String(i%7),'-2','1'])
  const a=[f(i%5-2,3),f(i%13-6,5),f(i%3-1,2)],h='1/8'
  const direct=calc('projectileAt',s,a,'1')
  const r=calc('projectileTrace',s,[{gravity:a}],h,8,scene())
  assert.equal(r.status,'clear')
  const {time,...last}=r.samples.at(-1)
  assert.deepEqual(last,direct);arcs++
}
const arcsSeconds=elapsed(start)
const requests=[]
start=clock()
for(let i=0;i<1024;i++){
  const v=10+i%29,x=1+i%8
  const s=state([String(v),f(i%7-3,2),'0'])
  const a=i%2?['0','-2','0']:z
  const b=scene(box('parede_virtual',[String(x),'-20','-1'],[String(x),'20','1']))
  const r=calc('projectileImpact',s,a,'1',b)
  assert.equal(r.status,'hit');assert.deepEqual(r.range,[f(x,v),f(x,v)])
  assert.equal(r.witness.state.position[0],String(x))
  requests.push(request('projectileImpact',s,a,'1',b));walls++
}
const wallsSeconds=elapsed(start)
start=clock()
for(let i=1;i<=256;i++){
  const vx=f(i,16),env={gravity:['0','-1','0'],wind:[vx,'0','0'],drag:'1/4'}
  const forward=calc('projectileTrace',state(z),[env],'1/8',16,scene())
  const reverse=calc('projectileTrace',state(z),[{...env,wind:[f(-i,16),'0','0']}],'1/8',16,scene())
  assert.equal(forward.status,'clear');assert.equal(reverse.status,'clear')
  for(let j=0;j<forward.samples.length;j++){
    const a=forward.samples[j],b=reverse.samples[j]
    assert.equal(calc('add',a.position[0],b.position[0]),'0')
    assert.equal(calc('add',a.velocity[0],b.velocity[0]),'0')
    assert.equal(a.position[1],b.position[1])
    assert.ok(q.compare(q.parse(a.velocity[0]),q.parse(vx))<0)
  }
  windCases++
}
const windSeconds=elapsed(start)
start=clock()
const serial=await projectileBatch(requests,{workers:1}),serialSeconds=elapsed(start)
start=clock()
const parallel=await projectileBatch(requests,{workers:4}),parallelSeconds=elapsed(start)
assert.deepEqual(serial,parallel)
const examples={
  curvedContact:calc('projectileImpact',state(z),['0','2','0'],'2',scene(box('zone',['-1','2','-1'],['1','3','1']))),
  uncertainContact:calc('projectileImpact',state(z),['0','2','0'],'2',scene(box('plane',['-1','2','-1'],['1','2','1']))),
  bounce:calc('projectileBounce',['4','-3','0'],['0','1','0'],'1/2','3/4'),
  windStep:calc('projectileStep',state(['4','0','0']),{gravity:['0','-2','0'],wind:['0','6','0'],drag:'1/2'},'1/2')
}
console.log(JSON.stringify({node:process.version,cases:{arcs,walls,windCases,arcSteps:arcs*8,windTrajectories:windCases*2},
  seconds:{arcs:arcsSeconds,walls:wallsSeconds,wind:windSeconds},
  workers:{requests:requests.length,workers:4,serialSeconds,parallelSeconds,identical:true},examples},null,2))
