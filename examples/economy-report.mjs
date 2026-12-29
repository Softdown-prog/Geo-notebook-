// Synthetic LAN-house economy: prices in minor units, NOT actual game balance.
import {verify} from '../src/verify.mjs'
import {performance} from 'node:perf_hooks'
const range=(first,count,step)=>Array.from({length:count},(_,i)=>String(first+i*step))
export const scenario={
  initialCash:'50000',fixedDailyCost:'25000',days:30,
  demandFactors:['1','1','1','1','1','6/5','6/5'],
  services:[{id:'hour',price:'350',unitCost:'45',capacity:'96',demand:{referencePrice:'350',unitsAtReference:'100',sensitivity:'1/5'}}],
  goods:[
    {id:'snack',price:'250',unitCost:'125',initialStock:'0',restockTarget:'35',demand:{referencePrice:'250',unitsAtReference:'34',sensitivity:'1/25'}},
    {id:'drink',price:'160',unitCost:'80',initialStock:'0',restockTarget:'30',demand:{referencePrice:'160',unitsAtReference:'28',sensitivity:'1/20'}}
  ]
}
const axes=[{id:'hour',field:'price',values:range(200,40,10)},
  {id:'snack',field:'price',values:range(150,25,10)},{id:'drink',field:'price',values:range(120,10,10)}]
const request={version:1,op:'economySweep',args:[{scenario,axes,stressFactors:['7/10','1','13/10'],
  constraints:{minCash:'0',minProfit:'0',minSoldUnits:'1',minFulfillment:'3/4'},topLimit:10,includeCases:process.argv.includes('--all')}]}
function run(req){const report=verify(req);if(report.status!=='verified')throw Error(report.diagnostic);return report}
const start=performance.now(),sweep=run(request),elapsedMs=performance.now()-start
const baseline=['7/10','1','13/10'].map(stressFactor=>({stressFactor,result:run({version:1,op:'economySimulate',args:[{scenario,stressFactor,includeDaily:false}]}).result}))
console.log(JSON.stringify({kind:'synthetic_game_economy_experiment',runtime:{node:process.version,elapsedMs},
  currency:'fictional minor units',request:sweep.request,result:sweep.result,baseline},null,2))
