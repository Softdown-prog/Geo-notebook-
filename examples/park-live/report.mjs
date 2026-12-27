// Deterministic scenario report; no wall-clock performance claims.
import {ParkSimulation} from './simulation.mjs'
function scenario(count,intervene=false){
  const sim=new ParkSimulation({count})
  let peakWaiting=0,closure=null
  while(sim.stats.served<count&&sim.tick<1800){
    sim.step()
    peakWaiting=Math.max(peakWaiting,sim.counts().queued)
    if(intervene){
      if(sim.tick===36)sim.setRoad('west-cross',true)
      if(sim.tick===96)sim.setRoad('west-cross',false)
      const f=sim.facilities.get('bistro')
      if(!closure&&f.queue.length&&f.open){
        closure={tick:sim.tick,waitingReleased:f.queue.map(n=>n.id),active:f.serving.map(s=>s.npc.id)}
        sim.setFacility('bistro',false)
      }
    }
  }
  return {count,intervene,peakWaiting,closure,...sim.snapshot(),
    recentReroutes:sim.events.filter(e=>e.type==='reroute').slice(-3)}
}
console.log(JSON.stringify({version:1,ticksPerSecond:10,scenarios:[
  scenario(24),scenario(48),scenario(128),scenario(48,true)]},null,2))
