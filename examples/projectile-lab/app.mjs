import {verify} from '../../src/verify.mjs'

const el=id=>document.getElementById(id)
const canvas=el('plot'),ctx=canvas.getContext('2d')
const rationalNumber=x=>{
  const [n,d='1']=String(x).split('/'),a=Number(n),b=Number(d)
  if(Number.isFinite(a)&&Number.isFinite(b))return a/b
  // Approximate a large rational for display without Infinity/Infinity.
  const parts=t=>{const s=t.replace('-','');return [Number(s.slice(0,15))/10**(Math.min(15,s.length)-1),s.length-1]}
  const [an,ae]=parts(n),[bn,be]=parts(d)
  return (n.startsWith('-')!==d.startsWith('-')?-1:1)*(an/bn)*10**(ae-be)
}
const pretty=x=>{
  const n=rationalNumber(x)
  return Number.isFinite(n)?n.toLocaleString('pt-BR',{maximumFractionDigits:4}):String(x)
}
function scene(){
  const mode=el('scene').value,boxes=[]
  if(mode!=='none')boxes.push({id:'piso',min:['-50','-1','-1'],max:['70','0','1']})
  if(mode==='wall')boxes.push({id:'parede',min:['15','0','-1'],max:['15','8','1']})
  return boxes
}
function draw(points,boxes,witness){
  const W=canvas.width,H=canvas.height,pad=38
  const path=points.map(s=>s.position.slice(0,2).map(rationalNumber))
  const wall=boxes.find(b=>b.id==='parede')
  const xs=[0,1,...path.map(p=>p[0]),...(wall?[15]:[])]
  const ys=[0,1,...path.map(p=>p[1]),...(wall?[8]:[])]
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys)
  const dx=Math.max(1,x1-x0),dy=Math.max(1,y1-y0)
  const scale=Math.min((W-2*pad)/(dx*1.12),(H-2*pad)/(dy*1.12))
  const X=x=>W/2+(x-(x0+x1)/2)*scale,Y=y=>H/2-(y-(y0+y1)/2)*scale
  ctx.clearRect(0,0,W,H);ctx.fillStyle='#f7fafc';ctx.fillRect(0,0,W,H)
  ctx.strokeStyle='#e1e8ef';ctx.lineWidth=1
  for(let i=0;i<=10;i++){
    const x=pad+(W-2*pad)*i/10,y=pad+(H-2*pad)*i/10
    ctx.beginPath();ctx.moveTo(x,pad);ctx.lineTo(x,H-pad);ctx.stroke()
    ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(W-pad,y);ctx.stroke()
  }
  ctx.strokeStyle='#8fa3b7';ctx.beginPath();ctx.moveTo(pad,Y(0));ctx.lineTo(W-pad,Y(0));ctx.stroke()
  ctx.beginPath();ctx.moveTo(X(0),pad);ctx.lineTo(X(0),H-pad);ctx.stroke()
  ctx.fillStyle='#64768a';ctx.font='12px system-ui'
  ctx.fillText('X',W-pad+10,Y(0)+4);ctx.fillText('Y',X(0)+4,pad-9)
  ctx.fillText(`X: ${pretty(x0)} … ${pretty(x1)}  |  Y: ${pretty(y0)} … ${pretty(y1)}`,pad,H-10)
  if(boxes.some(b=>b.id==='piso')){
    const left=Math.max(pad,X(-50)),right=Math.min(W-pad,X(70)),height=Math.max(0,Math.min(7,H-pad-Y(0)))
    if(right>left){ctx.fillStyle='#e8cfad';ctx.fillRect(left,Y(0),right-left,height)}
  }
  if(wall){ctx.strokeStyle='#b35426';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(X(15),Y(0));ctx.lineTo(X(15),Y(8));ctx.stroke()}
  if(path.length){
    ctx.strokeStyle='#087f87';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(X(path[0][0]),Y(path[0][1]))
    for(const p of path.slice(1))ctx.lineTo(X(p[0]),Y(p[1]));ctx.stroke()
    ctx.fillStyle='#087f87';const p=path.at(-1);ctx.beginPath();ctx.arc(X(p[0]),Y(p[1]),5,0,2*Math.PI);ctx.fill()
    if(witness){ctx.fillStyle='#b35426';ctx.beginPath();ctx.arc(X(p[0]),Y(p[1]),7,0,2*Math.PI);ctx.fill()}
  }
}
function calculate(){
  const boxes=scene(),s={position:['0','1','0'],velocity:[el('vx').value.trim(),el('vy').value.trim(),'0']},
    env={gravity:['0',el('gravity').value.trim(),'0'],wind:[el('wind').value.trim(),'0','0'],drag:el('drag').value.trim()}
  const report=verify({version:1,op:'projectileTrace',args:[s,[env],el('dt').value.trim(),Number(el('count').value),{boxes,depth:18}]})
  el('json').textContent=JSON.stringify(report,null,2)
  const status=el('status')
  if(report.status!=='verified'){
    status.textContent='Entrada inválida';status.dataset.state='invalid'
    for(const id of ['time','position','speed','completed'])el(id).textContent='—'
    el('diagnostic').textContent=report.diagnostic;draw([],boxes,false);return
  }
  const r=report.result,w=r.impact?.witness,end=w?.state??r.samples.at(-1)
  status.dataset.state=r.status
  status.textContent={clear:'Trajetória livre',hit:'Contato detectado',review:'Revisão necessária'}[r.status]
  el('time').textContent=w?pretty(w.time):pretty(r.samples.at(-1).time)
  el('position').textContent=end.position.slice(0,2).map(pretty).join(', ')
  el('speed').textContent=typeof end.speed==='string'?pretty(end.speed):pretty(Math.sqrt(rationalNumber(end.speed.sqrt)))
  el('completed').textContent=String(r.completed)
  if(r.impact){
    const [a,b]=r.impact.range
    const bracket=a===b?'Tempo exato: '+a:'Faixa de tempo: '+a+' a '+b
    el('diagnostic').textContent=(w?'Contato com '+w.obstacles.join(', ')+'. ':'Possível contato; não avançar sem revisão. ')+bracket+'.'
  }else el('diagnostic').textContent=r.status==='review'?(r.diagnostic==='collision_trace_budget'?'Limite de trabalho de colisões atingido; diminua a duração.':'Orçamento de precisão atingido; diminua a duração ou use frações menores.'):'Nenhum contato no intervalo calculado. O gráfico é uma prévia em ponto flutuante; os dados JSON são racionais.'
  draw(w?[...r.samples,w.state]:r.samples,boxes,Boolean(w))
}
el('controls').addEventListener('submit',e=>{e.preventDefault();calculate()})
function preset(values){for(const [id,value] of Object.entries(values))el(id).value=String(value);calculate()}
el('free').addEventListener('click',()=>preset({vx:8,vy:6,gravity:-4,wind:0,drag:0,dt:'1/12',count:48,scene:'none'}))
el('windy').addEventListener('click',()=>preset({vx:12,vy:7,gravity:-5,wind:3,drag:'1/4',dt:'1/12',count:48,scene:'wall'}))
el('thin').addEventListener('click',()=>preset({vx:30,vy:0,gravity:0,wind:0,drag:0,dt:1,count:1,scene:'wall'}))
calculate()
