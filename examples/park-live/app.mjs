import {ParkSimulation,HZ,MAX_VISITORS} from './simulation.mjs'
import {ParkRenderer} from './renderer.mjs'

const $=id=>document.getElementById(id)
const canvas=$('park'),renderer=new ParkRenderer(canvas)
let sim=new ParkSimulation({count:Number($('population').value),dynamic:$('mode').value!=='single'})
let selected=sim.visitors[0].id,running=true,speed=Number($('speed').value),accumulator=0,last=null
let uiTime=0
const tickMs=1000/HZ
const kindName={food:'Fome',drink:'Sede',fun:'Diversão'}
const stateName={pending:'Aguardando entrada',node:'No cruzamento',walking:'Caminhando',
  queued:'Na fila',service:'Em atendimento',done:'Atendido'}
const formatClock=t=>String(Math.floor(t/HZ/60)).padStart(2,'0')+':'+String(Math.floor(t/HZ)%60).padStart(2,'0')
function el(tag,cls,content){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(content!=null)node.textContent=content
  return node
}
function populate(){
  $('road-select').replaceChildren(...sim.roads.map(r=>{let o=el('option','',r.label);o.value=r.id;return o}))
  $('road-select').value='west-cross'
  $('facility-select').replaceChildren(...[...sim.facilities.values()].map(f=>{let o=el('option','',f.label);o.value=f.id;return o}))
  syncInterventions()
}
function syncInterventions(){
  const r=sim.roads.find(r=>r.id===$('road-select').value)
  $('road-toggle').textContent=r.closed?'Liberar':'Interditar'
  const f=sim.facilities.get($('facility-select').value)
  $('facility-toggle').textContent=f.open?'Fechar':'Abrir'
  $('capacity').value=String(f.capacity)
}
function facilityRow(f){
  const wrap=el('div','facility-item'),top=el('div','facility-top')
  top.append(el('b','',f.label),el('span',f.open?'open':'closed',f.open?'Aberto':'Fechado'))
  const detail=el('div','facility-details')
  detail.append(el('span','',f.queue.length+' na fila'),el('span','',f.serving.length+'/'+f.capacity+' em serviço'))
  const meter=el('div','queue-meter'),bar=el('div')
  bar.style.width=Math.min(100,f.queue.length*10)+'%';meter.append(bar)
  const footer=el('div','facility-details')
  footer.append(el('span','',f.served+' atendimentos'),el('span','','R$ '+f.revenue))
  wrap.append(top,detail,meter,footer);return wrap
}
function updateInspector(){
  const n=sim.visitors.find(n=>n.id===selected)
  if(!n){$('inspector').textContent='Nenhum selecionado.';return}
  const target=sim.facilities.get(n.previous?.target)
  const values=[['ID',n.id],['Intenção',kindName[n.kind]],['Estado',stateName[n.status]],
    ['Destino',target?.label??'—'],['Orçamento','R$ '+n.budget],
    ['Decisões',n.decisions],['Rotas alteradas',n.reroutes]]
  if(sim.dynamic)values.push(['Compras',n.visited.length+' / 3'],['Trocas de intenção',n.changes])
  if(n.status==='queued'){const f=sim.facilities.get(n.facility);values.push(['Posição na fila',f.queue.indexOf(n)+1])}
  $('inspector').replaceChildren(...values.map(([k,v])=>{let row=el('div','inspect-line');row.append(el('span','',k),el('b','',String(v)));return row}))
  if(sim.dynamic)for(const [key,value] of Object.entries(n.needs)){
    const label=el('label','need',kindName[key]+' '+value)
    const bar=el('progress',key)
    bar.max=100;bar.value=Number(value)
    label.append(bar);$('inspector').append(label)
  }
}
function update(){
  $('summary').textContent=sim.finished+' de '+sim.visitors.length+' visitas concluídas'+(sim.dynamic?' · '+sim.changes+' trocas de intenção':'')
  const counts=sim.counts(),s=sim.stats
  $('clock').textContent=formatClock(sim.tick)
  $('active').textContent=String(counts.node+counts.walking+counts.queued+counts.service)
  $('pending').textContent=counts.pending+' aguardando entrada'
  $('waiting').textContent=String(counts.queued)
  $('serving').textContent=counts.service+' em atendimento'
  $('served').textContent=String(s.served)
  $('revenue').textContent='R$ '+s.spent+' em vendas'
  $('reroutes').textContent=String(s.reroutes)
  $('switches').textContent=s.destinationChanges+' trocas de destino'
  $('verified').textContent=String(s.verified)
  $('uncertain').textContent=s.inconclusive+' inconclusivas · '+s.comparisons+' comparações'
  $('roadTag').textContent=sim.roads.filter(r=>!r.closed).length+' vias abertas'
  $('facilities').replaceChildren(...[...sim.facilities.values()].map(facilityRow))
  $('spawn').disabled=sim.visitors.length>=MAX_VISITORS
  updateInspector()
  $('events').replaceChildren(...sim.events.slice(-12).reverse().map(e=>{
    const row=el('div','event '+e.type);row.append(el('time','',formatClock(e.tick)),el('span','',e.text));return row
  }))
  const completed=sim.finished===sim.visitors.length
  $('status-text').textContent=completed?'Visita concluída':running?'Simulação em andamento':'Simulação pausada'
  $('status-dot').classList.toggle('paused',!running||completed)
  $('play').textContent=running?'Pausar':'Continuar'
}
function reset(){
  sim=new ParkSimulation({count:Number($('population').value),dynamic:$('mode').value!=='single'})
  renderer.smoothed.clear();selected=sim.visitors[0].id;accumulator=0;last=null;running=true
  populate();update();renderer.draw(sim,0,selected)
}
$('play').addEventListener('click',()=>{running=!running;accumulator=0;update()})
$('speed').addEventListener('change',e=>{speed=Number(e.target.value)})
$('mode').addEventListener('change',reset)
$('population').addEventListener('change',reset)
$('reset').addEventListener('click',reset)
$('spawn').addEventListener('click',()=>{sim.addVisitors(12);update()})
$('step').addEventListener('click',()=>{running=false;accumulator=0;sim.run(HZ);update();renderer.draw(sim,0,selected)})
$('road-select').addEventListener('change',syncInterventions)
$('road-toggle').addEventListener('click',()=>{
  const r=sim.roads.find(r=>r.id===$('road-select').value);sim.setRoad(r.id,!r.closed);syncInterventions();update()
})
$('facility-select').addEventListener('change',syncInterventions)
$('facility-toggle').addEventListener('click',()=>{
  const f=sim.facilities.get($('facility-select').value);sim.setFacility(f.id,!f.open);syncInterventions();update()
})
$('capacity-apply').addEventListener('click',()=>{sim.setCapacity($('facility-select').value,Number($('capacity').value));update()})
canvas.addEventListener('pointerdown',e=>{selected=renderer.hit(e);updateInspector()})
function frame(now){
  if(last===null)last=now
  const elapsed=Math.min(250,Math.max(0,now-last));last=now
  if(running&&sim.finished<sim.visitors.length){
    accumulator+=elapsed*speed
    let iterations=0
    // A bounded catch-up budget keeps interaction responsive even after a suspended tab.
    while(accumulator>=tickMs&&iterations<24){sim.step();accumulator-=tickMs;iterations++}
    if(iterations===24)accumulator=Math.min(accumulator,tickMs)
  }
  renderer.draw(sim,running?Math.min(1,accumulator/tickMs):0,selected)
  if(now-uiTime>=200){uiTime=now;update()}
  requestAnimationFrame(frame)
}
populate();update();requestAnimationFrame(frame)
