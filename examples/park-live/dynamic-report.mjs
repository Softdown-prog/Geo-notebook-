import {ParkSimulation,HZ} from './simulation.mjs'

function study(count,intervention='baseline'){
  const park=new ParkSimulation({count,dynamic:true})
  let peakWaiting=0,firstSwitch=null,released=0
  const water=park.facilities.get('water')
  while(park.finished<count&&park.tick<6000){
    park.step()
    if(intervention==='capacity'&&park.tick===350)park.setCapacity('water',3)
    peakWaiting=Math.max(peakWaiting,park.counts().queued)
    firstSwitch??=park.events.find(e=>e.type==='need')
    if(intervention==='closure'){
      if(park.tick===200){
        released=water.queue.length
        park.setFacility('water',false)
        park.setRoad('south-lw',true)
      }
      if(park.tick===350){
        park.setRoad('south-lw',false)
        park.setFacility('water',true)
        park.setCapacity('water',3)
      }
    }
  }
  const purchases=[0,0,0,0]
  for(const n of park.visitors)purchases[n.visited.length]++
  return {count,intervention,peakWaiting,released,firstSwitch,purchases,...park.snapshot()}
}
console.log(JSON.stringify({ticksPerSecond:HZ,scenarios:[
  study(24),study(48),study(128),study(48,'closure'),study(48,'capacity')
]},null,2))
