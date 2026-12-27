import {verify} from '../src/verify.mjs'
import {simulatePark} from './npc-park.mjs'

const node=(id,x,y)=>({id,point:[String(x),String(y)]})
function nearWorld(rational=false) {
  const m=10n**60n
  return {nodes:[node('cross',0,0),node('a-high',m,rational?'1/2':2),
    node('z-low',m,rational?'1/3':1),node('goal',2n*m,0)],
    edges:[{from:'cross',to:'a-high'},{from:'a-high',to:'goal'},
      {from:'cross',to:'z-low'},{from:'z-low',to:'goal'}],
    facilities:[{id:'food',node:'goal',kind:'food',price:'1'}]}
}
const npc={start:'cross',needs:{food:'100',drink:'0',fun:'0'},budget:'10'}
const park=[]
for(const [count,waves] of [[24,1],[128,1],[128,3]]){
  const r=simulatePark(count,10,128,waves)
  park.push({count,waves,stats:r.stats,byFacility:r.byFacility,snapshots:r.snapshots,
    sampleVisitors:r.visitors.slice(0,4),sampleEvents:r.events.filter(e=>['npc-01','npc-02','npc-03','npc-04'].includes(e.id))})
}
const near={
  integerWindow:verify({version:1,op:'decideNpc',args:[nearWorld(),npc,16]}),
  rationalLowBudget:verify({version:1,op:'decideNpc',args:[nearWorld(true),npc,16]}),
  rationalRefined:verify({version:1,op:'decideNpc',args:[nearWorld(true),npc,512]})
}
console.log(JSON.stringify({schema:'geo-notebook-npc-study-1',node:process.version,park,near}))
