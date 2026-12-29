import {verify} from '../src/verify.mjs'
const call=(op,x)=>{
  const report=verify({version:1,op,args:[x]})
  if(report.status!=='verified')throw new Error(report.diagnostic)
  return report
}
const cpu={instructions:'100000000',cpi:'2',frequencyHz:'2270000000',cores:4,
  parallelFraction:'9/10',overheadCycles:'100000',memoryBytes:'1000000',
  memoryBandwidthBytesPerSecond:'1000000000',deadlineSeconds:'1/60'}
const gpu={operations:'1000000000',lanes:2048,operationsPerLaneCycle:'2',frequencyHz:'1500000000',
  utilization:'1/2',deviceBytes:'10000000',memoryBandwidthBytesPerSecond:'100000000000',
  transferBytes:'1000000',transferBandwidthBytesPerSecond:'10000000000',launchSeconds:'1/100000',
  deadlineSeconds:'1/60'}
const tasks=[
  {id:'input',duration:'1',dependsOn:[],resources:[]},
  {id:'npc',duration:'4',dependsOn:['input'],resources:[]},
  {id:'physics',duration:'3',dependsOn:['input'],resources:[]},
  {id:'terrain',duration:'2',dependsOn:['input'],resources:['mesh']},
  {id:'render',duration:'2',dependsOn:['npc','physics','terrain'],resources:['mesh']}
]
console.log(JSON.stringify({kind:'hypothetical_inputs_not_hardware_measurement',cpu:call('cpuBudget',cpu),
  gpu:call('gpuBudget',gpu),
  scaling:[1,2,4,8,16].map(workers=>call('parallelSpeedup',{serialSeconds:'1',parallelFraction:'9/10',workers,overheadSeconds:'1/100'})),
  schedules:[1,2,4].map(workers=>call('scheduleTasks',{workers,tasks}))},null,2))
