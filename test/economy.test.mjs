import test from 'node:test'
import assert from 'node:assert/strict'
import {verify} from '../src/verify.mjs'
const run=(op,x)=>verify({version:1,op,args:[x]})
function result(op,x){const r=run(op,x);assert.equal(r.status,'verified',r.diagnostic);assert.ok(r.steps.length);return r.result}
const ledger={initialCash:'10000',cashPolicy:'strict',openingStock:[{sku:'snack',quantity:'2',unitCost:'100'}],
  transactions:[{kind:'purchase',sku:'snack',quantity:'3',unitPrice:'200'},{kind:'sale',sku:'snack',quantity:'3',unitPrice:'400'},{kind:'expense',amount:'50'}],includeHistory:true}
const scenario={initialCash:'10000',fixedDailyCost:'100',days:2,demandFactors:['1','1/2'],
  services:[{id:'hour',price:'200',unitCost:'20',capacity:'3',demand:{referencePrice:'200',unitsAtReference:'4',sensitivity:'1/100'}}],
  goods:[{id:'food',price:'150',unitCost:'70',initialStock:'1',restockTarget:'4',demand:{referencePrice:'150',unitsAtReference:'3',sensitivity:'1/50'}}]}
const sweep={scenario,axes:[{id:'hour',field:'price',values:['100','200','300']},{id:'food',field:'price',values:['100','150','200']}],
  stressFactors:['1/2','1'],constraints:{minCash:'0',minProfit:'0',minSoldUnits:'1',minFulfillment:'1/2'},topLimit:4,includeCases:true}
test('FIFO distinguishes purchases, cost of goods sold, profit and cash',()=>{
  const r=result('economyLedger',ledger)
  assert.equal(r.cash,'10550');assert.equal(r.inventoryValue,'400');assert.equal(r.revenue,'1200')
  assert.equal(r.costOfSales,'400');assert.equal(r.purchases,'600');assert.equal(r.profit,'750')
  assert.equal(r.netCashFlow,'550');assert.equal(r.minimumCash,'9400');assert.equal(r.identity,'0')
  assert.deepEqual(r.inventory,[{sku:'snack',quantity:'2',value:'400',lots:[{quantity:'2',unitCost:'200'}]}])
  assert.equal(r.history[0].profit,'0');assert.equal(r.history[1].costOfSales,'400')
})
test('ledger exact amounts larger than JavaScript safe integer, free service and zero expense',()=>{
  const initial='999999999999999999999999'
  const r=result('economyLedger',{initialCash:initial,cashPolicy:'strict',openingStock:[],
    transactions:[{kind:'income',amount:'1'},{kind:'expense',amount:'0'}],includeHistory:false})
  assert.equal(r.cash,'1000000000000000000000000');assert.equal(r.profit,'1');assert.equal(r.history,null)
})
test('strict cash rejects deficit; allowNegative reports exact capital gap and action',()=>{
  const input={initialCash:'50',cashPolicy:'strict',openingStock:[],transactions:[{kind:'expense',amount:'80'},{kind:'income',amount:'100'}],includeHistory:true}
  const invalid=run('economyLedger',input)
  assert.equal(invalid.status,'invalid');assert.equal(invalid.diagnostic,'insufficient_cash');assert.equal(invalid.steps[0].action,1)
  const r=result('economyLedger',{...input,cashPolicy:'allowNegative'})
  assert.equal(r.cash,'70');assert.equal(r.minimumCash,'-30');assert.equal(r.fundingRequired,'30');assert.equal(r.firstNegativeAction,1)
})
test('overselling inventory rejected and no input mutation',()=>{
  const x={...ledger,transactions:[{kind:'sale',sku:'snack',quantity:'3',unitPrice:'100'}]},copy=structuredClone(x)
  const r=run('economyLedger',x);assert.equal(r.status,'invalid');assert.equal(r.diagnostic,'insufficient_inventory');assert.deepEqual(x,copy)
})
test('break-even rounds up to whole units and identifies capacity and losses',()=>{
  assert.deepEqual(result('economyBreakEven',{fixedCost:'101',price:'10',unitCost:'4',capacity:'16'}),
    {contribution:'6',breakEvenUnits:'17',feasibleAtCapacity:false,profitAtCapacity:'-5',bestProfitWithinCapacity:'-5'})
  // best feasible sales are 16; when contribution is negative, selling none is better.
  assert.equal(result('economyBreakEven',{fixedCost:'10',price:'2',unitCost:'3',capacity:'100'}).breakEvenUnits,null)
  assert.equal(result('economyBreakEven',{fixedCost:'10',price:'2',unitCost:'3',capacity:'100'}).bestProfitWithinCapacity,'-10')
  assert.equal(result('economyBreakEven',{fixedCost:'0',price:'0',unitCost:'0',capacity:'0'}).breakEvenUnits,'0')
})
test('daily simulation applies stock, demand pattern, capacity, timing and exact accounting',()=>{
  const r=result('economySimulate',{scenario,stressFactor:'1',includeDaily:true})
  // Day 1: 3 sessions and 3 goods, purchase 3. Day 2: 2 sessions and 1 good, purchase 3.
  assert.equal(r.revenue,'1600');assert.equal(r.costOfSales,'380');assert.equal(r.expenses,'200')
  assert.equal(r.purchases,'420');assert.equal(r.profit,'1020');assert.equal(r.inventoryValue,'210')
  assert.equal(r.cash,'10880');assert.equal(r.minimumCash,'9630');assert.equal(r.identity,'0')
  assert.equal(r.totalDemand,'10');assert.equal(r.totalSold,'9');assert.equal(r.fulfillment,'9/10')
  assert.equal(r.items[1].closingStock,'3');assert.equal(r.daily[1].profit,'340')
})
test('zero demand and cash shortfall reported without pretending sales are fulfilled',()=>{
  const s={...scenario,initialCash:'0',days:1,demandFactors:['0']}
  const r=result('economySimulate',{scenario:s,stressFactor:'1',includeDaily:false})
  assert.equal(r.totalDemand,'0');assert.equal(r.fulfillment,null);assert.equal(r.minimumCash,'-310')
  assert.equal(r.firstNegativeDay,1);assert.equal(r.fundingRequired,'310');assert.equal(r.profit,'-100')
})
test('demand curve and stress factors floor only after multiplying exact ratios',()=>{
  const s={initialCash:'0',fixedDailyCost:'0',days:1,demandFactors:['3/2'],
    services:[{id:'s',price:'101',unitCost:'0',capacity:'100',demand:{referencePrice:'100',unitsAtReference:'3',sensitivity:'1/2'}}],goods:[]}
  const r=result('economySimulate',{scenario:s,stressFactor:'3/2',includeDaily:false})
  assert.equal(r.totalDemand,'5');assert.equal(r.revenue,'505')
  assert.equal(result('economySimulate',{scenario:{...s,services:[{...s.services[0],price:'1000'}]},stressFactor:'1',includeDaily:false}).totalDemand,'0')
})
test('grid matches independent single scenarios and ranks by worst profit, then mean, then enumeration order',()=>{
  const r=result('economySweep',sweep)
  assert.equal(r.caseCount,9);assert.equal(r.simulationCount,18);assert.equal(r.cases.length,9)
  const independent=[]
  for(const hp of sweep.axes[0].values)for(const gp of sweep.axes[1].values){
    const s={...scenario,services:[{...scenario.services[0],price:hp}],goods:[{...scenario.goods[0],price:gp}]}
    const runs=sweep.stressFactors.map(stressFactor=>result('economySimulate',{scenario:s,stressFactor,includeDaily:false}))
    const profits=runs.map(x=>BigInt(x.profit)),cash=runs.map(x=>BigInt(x.minimumCash))
    const worst=profits.reduce((a,b)=>a<b?a:b),sum=profits.reduce((a,b)=>a+b,0n)
    const feasible=runs.every(x=>BigInt(x.minimumCash)>=0n&&BigInt(x.profit)>=0n&&BigInt(x.totalSold)>=1n&&BigInt(x.totalSold)*2n>=BigInt(x.totalDemand))
    const row=r.cases[independent.length]
    assert.equal(row.worstProfit,String(worst));assert.equal(row.worstCash,String(cash.reduce((a,b)=>a<b?a:b)));assert.equal(row.feasible,feasible)
    independent.push({caseId:independent.length+1,worst,sum,feasible})
  }
  const ranked=independent.filter(x=>x.feasible).sort((a,b)=>a.worst>b.worst?-1:a.worst<b.worst?1:a.sum>b.sum?-1:a.sum<b.sum?1:a.caseId-b.caseId)
  assert.equal(r.best.caseId,ranked[0].caseId);assert.equal(r.feasibleCount,ranked.length)
  assert.deepEqual(r.top.map(x=>x.caseId),ranked.slice(0,4).map(x=>x.caseId))
  const compact=result('economySweep',{...sweep,includeCases:false})
  assert.equal(compact.cases,null);assert.deepEqual(compact.best,r.best);assert.deepEqual(compact.top,r.top)
})
test('grid varies fixed costs, supplier cost, capacity and restock target',()=>{
  const r=result('economySweep',{...sweep,axes:[
    {id:'*',field:'fixedDailyCost',values:['0','100']},{id:'food',field:'unitCost',values:['70','50']},
    {id:'hour',field:'capacity',values:['3','4']},{id:'food',field:'restockTarget',values:['4','5']}
  ]})
  assert.equal(r.caseCount,16);assert.equal(r.simulationCount,32)
  assert.equal(r.best.changes.find(a=>a.field==='fixedDailyCost').value,'0')
  assert.equal(r.best.changes.find(a=>a.field==='unitCost').value,'50')
})
test('grid constraints have no fake winner when no case passes',()=>{
  const r=result('economySweep',{...sweep,constraints:{...sweep.constraints,minProfit:'999999999'}})
  assert.equal(r.feasibleCount,0);assert.equal(r.best,null);assert.deepEqual(r.top,[]);assert.equal(r.failedConstraintCounts.profit,9)
})
test('reject invalid fields, floats, duplicate axes, unknown ids and oversized grid',()=>{
  const cases=[
    ['economyLedger',{...ledger,initialCash:10000},'invalid_economy_integer'],
    ['economyLedger',{...ledger,openingStock:[{sku:'x',quantity:'-1',unitCost:'1'}]},'invalid_economy_quantity'],
    ['economyBreakEven',{fixedCost:'1',price:'1.5',unitCost:'0',capacity:'1'},'invalid_economy_integer'],
    ['economySimulate',{scenario:{...scenario,goods:[{...scenario.goods[0],id:'hour'}]},stressFactor:'1',includeDaily:false},'invalid_economy_lines'],
    ['economySimulate',{scenario,stressFactor:'1/0',includeDaily:false},'zero_denominator'],
    ['economySweep',{...sweep,axes:[sweep.axes[0],sweep.axes[0]]},'duplicate_economy_axis'],
    ['economySweep',{...sweep,axes:[{id:'missing',field:'price',values:['1']}]},'invalid_economy_axis'],
    ['economySweep',{...sweep,axes:[{id:'hour',field:'price',values:['1','01']}]},'duplicate_economy_axis_value'],
    ['economySweep',{...sweep,axes:[{id:'hour',field:'price',values:Array.from({length:200},(_,i)=>String(i))},{id:'food',field:'price',values:Array.from({length:200},(_,i)=>String(i))},{id:'hour',field:'capacity',values:['1','2']}]},'economy_sweep_budget_exceeded']
  ]
  for(const [op,x,diagnostic] of cases){const r=run(op,x);assert.equal(r.status,'invalid');assert.equal(r.diagnostic,diagnostic)}
})
