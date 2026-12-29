// Geo Notebook — original deterministic in-game economy, exact minor currency units.
import * as q from './rational.mjs'
const check=q.requireInput
const min=(a,b)=>a<b?a:b
const max=(a,b)=>a>b?a:b
const str=x=>String(x)
const cmp=(a,b)=>a<b?-1:a>b?1:0
function shape(x,keys){
  check(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)),'invalid_economy_fields')
}
function integer(x,{signed=false,positive=false}={}){
  check(typeof x==='string'&&/^-?[0-9]{1,24}$/.test(x),'invalid_economy_integer')
  const n=BigInt(x)
  check((signed||n>=0n)&&(!positive||n>0n),'invalid_economy_quantity')
  return n
}
function count(x,lo,hi){check(Number.isInteger(x)&&x>=lo&&x<=hi,'invalid_economy_count');return x}
function flag(x){check(typeof x==='boolean','invalid_economy_flag');return x}
function id(x){check(typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,64}$/.test(x),'invalid_economy_id');return x}
function list(x,lo,hi){check(Array.isArray(x)&&x.length>=lo&&x.length<=hi,'invalid_economy_list');return x}
function ratio(x,upper=null){
  check(typeof x==='string'&&/^[0-9]{1,24}(\/[0-9]{1,24})?$/.test(x),'invalid_economy_ratio')
  const v=q.parse(x)
  check(v.n>=0n&&(upper===null||v.n<=upper*v.d),'invalid_economy_ratio')
  return v
}
const frac=(n,d)=>d===0n?null:q.format(q.div(q.parse(str(n)),q.parse(str(d))))
const ratioCmp=(a,b)=>cmp(a.n*b.d,b.n*a.d)
const formatted=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,typeof v==='bigint'?str(v):v]))
function totals(cash,inventoryValue,initialAssets,revenue,costOfSales,expenses,purchases,minimumCash){
  const grossProfit=revenue-costOfSales,profit=grossProfit-expenses
  const identity=cash+inventoryValue-initialAssets-profit
  check(identity===0n,'economy_accounting_identity_failed')
  return {cash,inventoryValue,revenue,costOfSales,expenses,purchases,grossProfit,profit,minimumCash,
    fundingRequired:max(0n,-minimumCash),assets:cash+inventoryValue,initialAssets,identity}
}
function readLedger(x){
  shape(x,['initialCash','cashPolicy','openingStock','transactions','includeHistory'])
  check(x.cashPolicy==='strict'||x.cashPolicy==='allowNegative','invalid_cash_policy')
  const initialCash=integer(x.initialCash,{signed:x.cashPolicy==='allowNegative'})
  const openingStock=list(x.openingStock,0,1024).map(s=>{
    shape(s,['sku','quantity','unitCost'])
    return {sku:id(s.sku),quantity:integer(s.quantity,{positive:true}),unitCost:integer(s.unitCost)}
  })
  const transactions=list(x.transactions,0,10000).map(t=>{
    check(t&&typeof t==='object','invalid_economy_transaction')
    if(t.kind==='income'||t.kind==='expense'){
      shape(t,['kind','amount']);return {kind:t.kind,amount:integer(t.amount)}
    }
    check(t.kind==='purchase'||t.kind==='sale','invalid_economy_transaction')
    shape(t,['kind','sku','quantity','unitPrice'])
    return {kind:t.kind,sku:id(t.sku),quantity:integer(t.quantity,{positive:true}),unitPrice:integer(t.unitPrice)}
  })
  return {initialCash,cashPolicy:x.cashPolicy,openingStock,transactions,includeHistory:flag(x.includeHistory)}
}
export function economyLedger(x,steps=[]){
  const stores=new Map(),history=[]
  let cash=x.initialCash,minimumCash=cash,inventoryValue=0n,revenue=0n,costOfSales=0n,expenses=0n,purchases=0n
  function stock(sku){
    if(!stores.has(sku))stores.set(sku,{lots:[],head:0,quantity:0n,value:0n})
    return stores.get(sku)
  }
  function addLot(sku,quantity,unitCost){
    const s=stock(sku),value=quantity*unitCost
    s.lots.push({quantity,unitCost});s.quantity+=quantity;s.value+=value;inventoryValue+=value
  }
  for(const s of x.openingStock)addLot(s.sku,s.quantity,s.unitCost)
  const initialAssets=cash+inventoryValue
  let firstNegativeAction=cash<0n?0:null
  for(const [i,t] of x.transactions.entries()){
    let cost=0n,amount=0n
    if(t.kind==='purchase'){
      amount=t.quantity*t.unitPrice;cash-=amount;purchases+=amount;addLot(t.sku,t.quantity,t.unitPrice)
    }else if(t.kind==='sale'){
      const s=stores.get(t.sku)
      if(!s||s.quantity<t.quantity){steps.push({action:i+1,sku:t.sku});check(false,'insufficient_inventory')}
      let remaining=t.quantity
      while(remaining>0n){
        const lot=s.lots[s.head],used=min(lot.quantity,remaining)
        cost+=used*lot.unitCost;lot.quantity-=used;remaining-=used
        if(lot.quantity===0n)s.head++
      }
      s.quantity-=t.quantity;s.value-=cost;inventoryValue-=cost;costOfSales+=cost
      amount=t.quantity*t.unitPrice;cash+=amount;revenue+=amount
    }else if(t.kind==='income'){amount=t.amount;cash+=amount;revenue+=amount}
    else{amount=t.amount;cash-=amount;expenses+=amount}
    minimumCash=min(minimumCash,cash)
    if(cash<0n&&firstNegativeAction===null)firstNegativeAction=i+1
    if(x.cashPolicy==='strict'&&cash<0n){steps.push({action:i+1,cash:str(cash)});check(false,'insufficient_cash')}
    if(x.includeHistory)history.push(formatted({action:i+1,kind:t.kind,sku:t.sku??null,amount,costOfSales:cost,cash,inventoryValue,profit:revenue-costOfSales-expenses}))
  }
  const inventory=[...stores].sort(([a],[b])=>cmp(a,b)).map(([sku,s])=>({sku,quantity:str(s.quantity),value:str(s.value),
    lots:s.lots.slice(s.head).map(l=>formatted(l))}))
  steps.push({method:'FIFO, integer currency units',actions:x.transactions.length,identity:'closing cash + stock = opening assets + profit'})
  return {...formatted(totals(cash,inventoryValue,initialAssets,revenue,costOfSales,expenses,purchases,minimumCash)),
    netCashFlow:str(cash-x.initialCash),firstNegativeAction,inventory,history:x.includeHistory?history:null}
}
function readBreakEven(x){
  shape(x,['fixedCost','price','unitCost','capacity'])
  return {fixedCost:integer(x.fixedCost),price:integer(x.price),unitCost:integer(x.unitCost),capacity:integer(x.capacity)}
}
export function economyBreakEven(x,steps=[]){
  const contribution=x.price-x.unitCost
  const units=x.fixedCost===0n?0n:contribution>0n?(x.fixedCost+contribution-1n)/contribution:null
  steps.push({rule:'ceil(fixed cost / unit contribution), positive contribution required unless fixed cost is zero'})
  return {contribution:str(contribution),breakEvenUnits:units===null?null:str(units),feasibleAtCapacity:units!==null&&units<=x.capacity,
    profitAtCapacity:str(contribution*x.capacity-x.fixedCost),bestProfitWithinCapacity:str(max(0n,contribution*x.capacity)-x.fixedCost)}
}
function readDemand(d){
  shape(d,['referencePrice','unitsAtReference','sensitivity'])
  return {referencePrice:integer(d.referencePrice),unitsAtReference:integer(d.unitsAtReference),sensitivity:ratio(d.sensitivity)}
}
function readLine(x,type){
  shape(x,type==='service'?['id','price','unitCost','capacity','demand']:['id','price','unitCost','initialStock','restockTarget','demand'])
  return {id:id(x.id),type,price:integer(x.price),unitCost:integer(x.unitCost),demand:readDemand(x.demand),
    ...(type==='service'?{capacity:integer(x.capacity)}:{initialStock:integer(x.initialStock),restockTarget:integer(x.restockTarget)})}
}
function demand(line,factor,stress){
  const d=line.demand,k=d.sensitivity
  const baseline=d.unitsAtReference*k.d+(d.referencePrice-line.price)*k.n
  return baseline<=0n?0n:(baseline*factor.n*stress.n)/(k.d*factor.d*stress.d)
}
function readScenario(x){
  shape(x,['initialCash','fixedDailyCost','days','demandFactors','services','goods'])
  const lines=[...list(x.services,0,32).map(s=>readLine(s,'service')),...list(x.goods,0,32).map(g=>readLine(g,'good'))]
  check(lines.length>=1&&new Set(lines.map(l=>l.id)).size===lines.length,'invalid_economy_lines')
  return {initialCash:integer(x.initialCash,{signed:true}),fixedDailyCost:integer(x.fixedDailyCost),days:count(x.days,1,3650),
    factors:list(x.demandFactors,1,366).map(f=>ratio(f)),lines}
}
function readSimulation(x){
  shape(x,['scenario','stressFactor','includeDaily'])
  return {scenario:readScenario(x.scenario),stress:ratio(x.stressFactor),includeDaily:flag(x.includeDaily)}
}
function simulate(s,stress,detail=false,includeDaily=false){
  let cash=s.initialCash,minimumCash=cash,revenue=0n,costOfSales=0n,expenses=0n,purchases=0n,totalDemand=0n,totalSold=0n
  let firstNegativeDay=cash<0n?0:null
  const state=s.lines.map(line=>({line,stock:line.type==='good'?line.initialStock:0n,demanded:0n,sold:0n,revenue:0n,cost:0n,purchased:0n,
    demands:s.factors.slice(0,s.days).map(f=>demand(line,f,stress))}))
  const initialInventory=state.reduce((sum,t)=>sum+t.stock*t.line.unitCost,0n),initialAssets=cash+initialInventory
  const daily=includeDaily?[]:null
  for(let day=0;day<s.days;day++){
    let dayRevenue=0n,dayCosts=0n,dayPurchases=0n,serviceCost=0n
    expenses+=s.fixedDailyCost
    for(const t of state){
      const l=t.line,d=t.demands[day%s.factors.length]
      if(l.type==='good'){
        const restock=max(0n,l.restockTarget-t.stock),cost=restock*l.unitCost
        t.stock+=restock;dayPurchases+=cost;t.purchased+=restock
      }
      const sold=min(d,l.type==='service'?l.capacity:t.stock)
      if(l.type==='good')t.stock-=sold
      else serviceCost+=sold*l.unitCost
      const sales=sold*l.price,cost=sold*l.unitCost
      dayRevenue+=sales;dayCosts+=cost;t.demanded+=d;t.sold+=sold;t.revenue+=sales;t.cost+=cost
    }
    // All modeled daily costs must be funded before modeled daily revenue is received.
    cash-=s.fixedDailyCost+dayPurchases+serviceCost
    minimumCash=min(minimumCash,cash)
    if(cash<0n&&firstNegativeDay===null)firstNegativeDay=day+1
    cash+=dayRevenue;revenue+=dayRevenue;costOfSales+=dayCosts;purchases+=dayPurchases
    if(daily)daily.push(formatted({day:day+1,revenue:dayRevenue,costOfSales:dayCosts,expenses:s.fixedDailyCost,purchases:dayPurchases,
      profit:dayRevenue-dayCosts-s.fixedDailyCost,cash,minimumCash}))
  }
  let inventoryValue=0n
  for(const t of state){totalDemand+=t.demanded;totalSold+=t.sold;inventoryValue+=t.stock*t.line.unitCost}
  const result={...totals(cash,inventoryValue,initialAssets,revenue,costOfSales,expenses,purchases,minimumCash),
    netCashFlow:cash-s.initialCash,totalDemand,totalSold,lostDemand:totalDemand-totalSold,firstNegativeDay}
  if(detail){
    result.items=state.map(t=>formatted({id:t.line.id,type:t.line.type,price:t.line.price,unitCost:t.line.unitCost,
      demanded:t.demanded,sold:t.sold,lostDemand:t.demanded-t.sold,fulfillment:frac(t.sold,t.demanded),revenue:t.revenue,
      costOfSales:t.cost,grossProfit:t.revenue-t.cost,closingStock:t.line.type==='good'?str(t.stock):null,
      purchasedUnits:t.line.type==='good'?str(t.purchased):null}))
    result.daily=daily
  }
  return result
}
function publicScenario(r){return {...formatted(r),fulfillment:frac(r.totalSold,r.totalDemand)}}
export function economySimulate(x,steps=[]){
  const result=simulate(x.scenario,x.stress,true,x.includeDaily)
  steps.push({method:'deterministic daily demand, capacity, restocking and cash timing',demand:'floor(max(0, reference demand + (reference price - price)*sensitivity)*day factor*stress factor)',identity:'closing cash + stock = opening assets + profit'})
  return publicScenario(result)
}
function readSweep(x){
  shape(x,['scenario','axes','stressFactors','constraints','topLimit','includeCases'])
  const scenario=readScenario(x.scenario),lines=new Map(scenario.lines.map(l=>[l.id,l]))
  const axes=list(x.axes,1,8).map(a=>{
    shape(a,['id','field','values'])
    let target
    if(a.id==='*'&&a.field==='fixedDailyCost')target='*'
    else{
      target=id(a.id);const l=lines.get(target)
      check(l&&(['price','unitCost'].includes(a.field)||(l.type==='service'&&a.field==='capacity')||(l.type==='good'&&a.field==='restockTarget')),'invalid_economy_axis')
    }
    const values=list(a.values,1,200).map(v=>integer(v))
    check(new Set(values.map(str)).size===values.length,'duplicate_economy_axis_value')
    return {id:target,field:a.field,values}
  })
  check(new Set(axes.map(a=>a.id+'/'+a.field)).size===axes.length,'duplicate_economy_axis')
  const stresses=list(x.stressFactors,1,12).map(f=>ratio(f))
  check(new Set(stresses.map(q.format)).size===stresses.length,'duplicate_economy_stress')
  shape(x.constraints,['minCash','minProfit','minSoldUnits','minFulfillment'])
  const constraints={minCash:integer(x.constraints.minCash,{signed:true}),minProfit:integer(x.constraints.minProfit,{signed:true}),
    minSoldUnits:integer(x.constraints.minSoldUnits),minFulfillment:ratio(x.constraints.minFulfillment,1n)}
  const cases=axes.reduce((n,a)=>n*a.values.length,1)
  check(cases<=50000&&cases*stresses.length*scenario.days*scenario.lines.length<=8000000,'economy_sweep_budget_exceeded')
  const includeCases=flag(x.includeCases)
  check(!includeCases||cases<=20000,'economy_full_output_budget_exceeded')
  return {scenario,axes,stresses,constraints,cases,includeCases,topLimit:count(x.topLimit,1,100)}
}
function applyAxes(s,axes,values){
  const next={...s,lines:s.lines.map(l=>({...l}))}
  for(let i=0;i<axes.length;i++){
    const a=axes[i],target=a.id==='*'?next:next.lines.find(l=>l.id===a.id)
    target[a.field]=values[i]
  }
  return next
}
function shortCase(c,n){return {caseId:c.caseId,changes:c.changes,worstProfit:str(c.worstProfit),meanProfit:frac(c.sumProfit,BigInt(n)),
  worstCash:str(c.worstCash),fundingRequired:str(max(0n,-c.worstCash)),minimumSoldUnits:str(c.minimumSoldUnits),
  minimumFulfillment:c.minimumFulfillment===null?null:frac(c.minimumFulfillment.n,c.minimumFulfillment.d),feasible:c.feasible,
  failedConstraints:c.failedConstraints,stressResults:c.stressResults}}
export function economySweep(x,steps=[]){
  const rows=x.includeCases?[]:null,top=[],failures={cash:0,profit:0,soldUnits:0,fulfillment:0}
  let caseId=0,feasibleCount=0,allProfitableCount=0,needsFundingCount=0
  function evalCase(values){
    const s=applyAxes(x.scenario,x.axes,values)
    const details=[];let worstProfit=null,worstCash=null,minimumSoldUnits=null,minimumFulfillment=null,noDemand=false,sumProfit=0n
    const failed=new Set()
    for(const stress of x.stresses){
      const r=simulate(s,stress),fill=r.totalDemand===0n?null:{n:r.totalSold,d:r.totalDemand}
      if(fill===null)noDemand=true
      else if(minimumFulfillment===null||ratioCmp(fill,minimumFulfillment)<0)minimumFulfillment=fill
      worstProfit=worstProfit===null?r.profit:min(worstProfit,r.profit)
      worstCash=worstCash===null?r.minimumCash:min(worstCash,r.minimumCash)
      minimumSoldUnits=minimumSoldUnits===null?r.totalSold:min(minimumSoldUnits,r.totalSold)
      sumProfit+=r.profit
      if(r.minimumCash<x.constraints.minCash)failed.add('cash')
      if(r.profit<x.constraints.minProfit)failed.add('profit')
      if(r.totalSold<x.constraints.minSoldUnits)failed.add('soldUnits')
      if((fill===null&&x.constraints.minFulfillment.n>0n)||(fill!==null&&ratioCmp(fill,x.constraints.minFulfillment)<0))failed.add('fulfillment')
      // The raw arithmetic remains exact; stringify only for retained cases.
      details.push({factor:stress,result:r})
    }
    caseId++
    if(worstProfit>0n)allProfitableCount++
    if(worstCash<0n)needsFundingCount++
    for(const f of failed)failures[f]++
    const feasible=failed.size===0
    if(feasible)feasibleCount++
    const c={caseId,changes:x.axes.map((a,i)=>({id:a.id,field:a.field,value:str(values[i])})),worstProfit,sumProfit,worstCash,minimumSoldUnits,
      minimumFulfillment:noDemand?null:minimumFulfillment,feasible,failedConstraints:[...failed]}
    const better=(a,b)=>cmp(b.worstProfit,a.worstProfit)||cmp(b.sumProfit,a.sumProfit)||a.caseId-b.caseId
    const retain=feasible&&(top.length<x.topLimit||better(c,top.at(-1))<0)
    if(rows||retain)c.stressResults=details.map(({factor,result:r})=>({factor:q.format(factor),profit:str(r.profit),cash:str(r.cash),minimumCash:str(r.minimumCash),totalSold:str(r.totalSold),fulfillment:frac(r.totalSold,r.totalDemand)}))
    if(rows)rows.push(shortCase(c,x.stresses.length))
    if(retain){top.push(c);top.sort(better);if(top.length>x.topLimit)top.pop()}
  }
  function enumerate(i,values){
    if(i===x.axes.length){evalCase(values);return}
    for(const value of x.axes[i].values){values.push(value);enumerate(i+1,values);values.pop()}
  }
  enumerate(0,[])
  steps.push({cases:x.cases,simulations:x.cases*x.stresses.length,method:'Cartesian grid; constraints hold in every tested stress; maximize worst profit, then equal-weight mean, then enumeration order'})
  const ranked=top.map(c=>shortCase(c,x.stresses.length))
  return {caseCount:caseId,simulationCount:caseId*x.stresses.length,feasibleCount,allProfitableCount,needsFundingCount,failedConstraintCounts:failures,
    objective:'maximize_worst_case_profit',best:ranked[0]??null,top:ranked,cases:rows}
}
export function registerEconomy(rules){
  rules.set('economyLedger',['fifo_exact_ledger',[readLedger],economyLedger])
  rules.set('economyBreakEven',['unit_contribution_break_even',[readBreakEven],economyBreakEven])
  rules.set('economySimulate',['deterministic_daily_game_economy',[readSimulation],economySimulate])
  rules.set('economySweep',['robust_economy_grid_search',[readSweep],economySweep])
}
