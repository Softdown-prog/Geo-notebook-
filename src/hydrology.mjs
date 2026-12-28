// Geo Notebook / Softdown — integer conservative visual terrain hydrology.
// Height, water and sediment are scaled integer volume units per equal-area cell.
import * as q from './rational.mjs'

const check=q.requireInput
const zero=q.parse('0'),one=q.parse('1'),sixteen=q.parse('16')
const min=(a,b)=>a<b?a:b
const sum=a=>a.reduce((s,v)=>s+v,0n)
const fields=(o,keys,code)=>check(o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),code)
const integer=(v,nonnegative=false)=>{
  check(typeof v==='string'&&/^-?(0|[1-9][0-9]{0,31})(?![\s\S])/.test(v),'invalid_hydrology_integer')
  const n=BigInt(v)
  check(!nonnegative||n>=0n,'negative_hydrology_material')
  return n
}
const rate=(v,upper=one)=>{
  const r=q.parse(v)
  check(q.compare(r,zero)>=0&&q.compare(r,upper)<=0,'invalid_hydrology_rate')
  return r
}
const scaled=(v,r)=>v*r.n/r.d
const bounded=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
function sizeOf(rows){
  check(Array.isArray(rows)&&bounded(rows.length,1,128)&&Array.isArray(rows[0])&&bounded(rows[0].length,1,128),'invalid_hydrology_grid')
  return {width:rows[0].length,height:rows.length}
}
function grid(rows,{width,height},nonnegative=false){
  check(Array.isArray(rows)&&rows.length===height&&Array.from(rows).every(r=>Array.isArray(r)&&r.length===width),'invalid_hydrology_grid')
  return rows.flatMap(r=>Array.from(r,v=>integer(v,nonnegative)))
}
const reshape=(a,{width,height})=>Array.from({length:height},(_,y)=>a.slice(y*width,(y+1)*width).map(String))
function neighbors(i,width,height){
  const x=i%width,y=Math.floor(i/width)
  return [y>0?i-width:-1,x+1<width?i+1:-1,y+1<height?i+width:-1,x>0?i-1:-1]
}
// Apportion an integer amount by cumulative weights. Exact total, with a
// deterministic rounding convention (north, east, south, west).
function allocate(amount,weights,total){
  let prefix=0n,previous=0n
  return weights.map(w=>{
    prefix+=w
    const current=amount*prefix/total,part=current-previous
    previous=current
    return part
  })
}
/** A synchronous, closed-domain conservative transport step. All fluxes
 * depend only on the pre-step state; incoming water cannot flow onward
 * within the same step. Sediment travels with the outgoing water. */
function transport(heights,water,sediment,{width,height},flowRate){
  const surface=heights.map((v,i)=>v+water[i])
  const dw=water.map(()=>0n),ds=sediment.map(()=>0n),activity=water.map(()=>0n)
  let waterMoved=0n,sedimentMoved=0n
  for(let i=0;i<water.length;i++){
    if(!water[i])continue
    const ns=neighbors(i,width,height)
    const drops=ns.map(j=>j>=0&&surface[i]>surface[j]?surface[i]-surface[j]:0n)
    const total=sum(drops)
    if(!total)continue
    const outgoing=min(water[i],total*flowRate.n/(4n*flowRate.d))
    if(!outgoing)continue
    const volumes=allocate(outgoing,drops,total)
    const load=sediment[i]*outgoing/water[i],loads=allocate(load,volumes,outgoing)
    dw[i]-=outgoing;ds[i]-=load;activity[i]+=outgoing
    waterMoved+=outgoing;sedimentMoved+=load
    for(let k=0;k<4;k++)if(volumes[k]){
      const j=ns[k]
      dw[j]+=volumes[k];ds[j]+=loads[k];activity[j]+=volumes[k]
    }
  }
  return {water:water.map((v,i)=>v+dw[i]),sediment:sediment.map((v,i)=>v+ds[i]),
    activity,waterMoved,sedimentMoved}
}

export function sedimentTransport(raw,steps=[]){
  fields(raw,['heights','water','sediment','flowRate'],'invalid_sediment_transport')
  const shape=sizeOf(raw.heights),heights=grid(raw.heights,shape),water=grid(raw.water,shape,true),sediment=grid(raw.sediment,shape,true)
  const beforeWater=sum(water),beforeSediment=sum(sediment),r=transport(heights,water,sediment,shape,rate(raw.flowRate))
  const afterWater=sum(r.water),afterSediment=sum(r.sediment)
  if(beforeWater!==afterWater||beforeSediment!==afterSediment||r.water.some(v=>v<0n)||r.sediment.some(v=>v<0n))
    throw new Error('sediment_conservation_failure')
  steps.push({waterBefore:String(beforeWater),waterAfter:String(afterWater),sedimentBefore:String(beforeSediment),sedimentAfter:String(afterSediment)})
  return {...shape,water:reshape(r.water,shape),sediment:reshape(r.sediment,shape),
    waterMoved:String(r.waterMoved),sedimentMoved:String(r.sedimentMoved),waterTotal:String(afterWater),sedimentTotal:String(afterSediment),
    exact:true,model:'integer_conservative_sediment_advection'}
}

export function hydraulicErosion(raw,steps=[]){
  fields(raw,['heights','bedrock','water','sediment','rain','evaporation','flowRate','capacity','erosionRate','depositionRate','iterations'],'invalid_hydraulic_erosion')
  const shape=sizeOf(raw.heights),rock=grid(raw.bedrock,shape)
  let heights=grid(raw.heights,shape),water=grid(raw.water,shape,true),sediment=grid(raw.sediment,shape,true)
  check(rock.every((v,i)=>v<=heights[i]),'bedrock_above_terrain')
  check(bounded(raw.iterations,0,64),'invalid_hydrology_iterations')
  const rain=integer(raw.rain,true),evaporation=rate(raw.evaporation),flowRate=rate(raw.flowRate),
    capacity=rate(raw.capacity,sixteen),erosionRate=rate(raw.erosionRate),depositionRate=rate(raw.depositionRate)
  const initialWater=sum(water),initialTerrain=sum(heights),initialSediment=sum(sediment),initialSolid=initialTerrain+initialSediment
  let rainfall=0n,evaporated=0n,eroded=0n,deposited=0n,waterMoved=0n,sedimentMoved=0n
  for(let k=0;k<raw.iterations;k++){
    water=water.map(v=>v+rain)
    const added=rain*BigInt(water.length);rainfall+=added
    const r=transport(heights,water,sediment,shape,flowRate)
    water=r.water;sediment=r.sediment
    waterMoved+=r.waterMoved;sedimentMoved+=r.sedimentMoved
    let loss=0n,erosion=0n,deposition=0n
    for(let i=0;i<water.length;i++){
      const e=scaled(water[i],evaporation);water[i]-=e;loss+=e
      // Empirical carrying capacity: transported water volume (in+out)
      // times a tunable solid/water ratio. Dry cells deposit all sediment.
      const target=water[i]?scaled(r.activity[i],capacity):0n
      if(sediment[i]>target){
        const d=water[i]?scaled(sediment[i]-target,depositionRate):sediment[i]
        heights[i]+=d;sediment[i]-=d;deposition+=d
      }else if(sediment[i]<target&&water[i]){
        const d=min(heights[i]-rock[i],scaled(target-sediment[i],erosionRate))
        heights[i]-=d;sediment[i]+=d;erosion+=d
      }
    }
    evaporated+=loss;eroded+=erosion;deposited+=deposition
    const waterTotal=sum(water),solidTotal=sum(heights)+sum(sediment)
    if(waterTotal!==initialWater+rainfall-evaporated||solidTotal!==initialSolid||
       water.some(v=>v<0n)||sediment.some(v=>v<0n)||heights.some((v,i)=>v<rock[i]))
      throw new Error('hydraulic_conservation_failure')
    steps.push({iteration:k+1,rain:String(added),evaporated:String(loss),eroded:String(erosion),deposited:String(deposition),
      waterMoved:String(r.waterMoved),sedimentMoved:String(r.sedimentMoved),waterTotal:String(waterTotal),solidTotal:String(solidTotal)})
  }
  return {...shape,heights:reshape(heights,shape),water:reshape(water,shape),sediment:reshape(sediment,shape),
    balance:{waterBefore:String(initialWater),rain:String(rainfall),evaporated:String(evaporated),waterAfter:String(sum(water)),
      terrainBefore:String(initialTerrain),sedimentBefore:String(initialSediment),terrainAfter:String(sum(heights)),sedimentAfter:String(sum(sediment)),
      solidBefore:String(initialSolid),solidAfter:String(sum(heights)+sum(sediment)),eroded:String(eroded),deposited:String(deposited),
      waterMoved:String(waterMoved),sedimentMoved:String(sedimentMoved)},iterations:raw.iterations,
    exact:true,model:'integer_closed_grid_hydraulic_erosion'}
}
export function registerHydrology(rules){
  const identity=x=>x
  rules.set('sedimentTransport',['integer_conservative_sediment_advection',[identity],sedimentTransport])
  rules.set('hydraulicErosion',['integer_closed_grid_water_solid_balance',[identity],hydraulicErosion])
}
