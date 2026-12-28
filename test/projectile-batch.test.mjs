import test from 'node:test'
import assert from 'node:assert/strict'
import {projectileBatch} from '../src/queue/projectile-batch.mjs'
test('lote de projéteis: workers determinísticos, diagnósticos e limites',async()=>{
  const request={version:1,op:'projectileTrace',args:[
    {position:['0','0','0'],velocity:['4','2','0']},[{}],'1/2',2,{boxes:[]}]}
  const batch=Array.from({length:16},(_,i)=>({...request,args:[
    {...request.args[0],velocity:[String(i),'2','0']},...request.args.slice(1)]}))
  batch.push({...request,args:[...request.args.slice(0,3),0,request.args[4]]})
  const serial=await projectileBatch(batch,{workers:1})
  assert.deepEqual(await projectileBatch(batch,{workers:4}),serial)
  assert.equal(serial.at(-1).diagnostic,'invalid_projectile_steps')
  await assert.rejects(projectileBatch(batch,{workers:0}),/invalid_projectile_workers/)
  await assert.rejects(projectileBatch([{version:1,op:'add',args:['1','2']}]),/invalid_projectile_batch/)
  await assert.rejects(projectileBatch(Array.from({length:17},()=>({...request,args:[...request.args.slice(0,3),512,request.args[4]]}))),/projectile_batch_step_budget/)
})
