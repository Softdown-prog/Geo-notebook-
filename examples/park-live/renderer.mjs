export const WIDTH=960
export const HEIGHT=600
export const COLORS={food:'#e78a28',drink:'#247fc4',fun:'#8b5cc7'}
const ART={
  bistro:{x:118,y:66,queueY:183,color:'#447c4b',label:'BISTRÔ VERDE'},
  snack:{x:842,y:66,queueY:183,color:'#d08c42',label:'LANCHE DA PRAÇA'},
  water:{x:118,y:358,queueY:472,color:'#427fa4',label:'FONTE AZUL'},
  ride:{x:842,y:355,queueY:472,color:'#8256a0',label:'CARROSSEL'}
}
const mix=(a,b,t)=>a+(b-a)*t
const clamp=x=>Math.max(0,Math.min(1,x))
function rounding(c,x,y,w,h,r=8){
  c.beginPath();c.roundRect(x,y,w,h,r)
}
function fillRound(c,x,y,w,h,r,color){rounding(c,x,y,w,h,r);c.fillStyle=color;c.fill()}
function line(c,a,b,color,width,dash=[]){
  c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.strokeStyle=color;c.lineWidth=width
  c.setLineDash(dash);c.stroke();c.setLineDash([])
}
function text(c,label,x,y,size,color='#263d2c',weight='600',align='center'){
  c.font=weight+' '+size+'px system-ui, sans-serif'
  c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;c.fillText(label,x,y)
}
function circle(c,x,y,r,color){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill()}
function tree(c,x,y,r=13){
  circle(c,x+3,y+5,r,'#55754c38');circle(c,x,y,r,'#58854b')
  circle(c,x-5,y-5,r*.7,'#78a65b');circle(c,x+4,y-5,r*.58,'#93b96d')
  circle(c,x-6,y-1,r*.35,'#a8c17d')
}
function bench(c,x,y){
  fillRound(c,x-10,y-5,20,10,3,'#75905f')
  fillRound(c,x-9,y-6,18,3,1,'#bd9c67')
  fillRound(c,x-9,y-1,18,4,1,'#a18150')
}
function pond(c,x,y){
  c.fillStyle='#b4c994';c.beginPath();c.ellipse(x,y,74,43,-.07,0,Math.PI*2);c.fill()
  c.fillStyle='#78b7b8';c.beginPath();c.ellipse(x,y,64,35,-.07,0,Math.PI*2);c.fill()
  c.fillStyle='#9ed0ca';c.beginPath();c.ellipse(x-8,y-7,45,17,-.1,0,Math.PI*2);c.fill()
  for(let i=0;i<4;i++)line(c,{x:x-28+i*16,y:y+9+i%2*6},{x:x-18+i*16,y:y+9+i%2*6},'#c5e2d8',2)
  circle(c,x-37,y+8,5,'#648e67');circle(c,x+30,y-10,4,'#648e67')
}
function scenery(c){
  c.fillStyle='#cddbb0';c.fillRect(0,0,WIDTH,HEIGHT)
  fillRound(c,17,17,926,566,24,'#b8cf99')
  fillRound(c,23,23,914,554,20,'#c7d9a8')
  for(let y=42;y<580;y+=27)for(let x=42;x<930;x+=29){
    const n=(x*31+y*17)%19
    if(n>12){c.fillStyle='#abc28b55';c.fillRect(x+n%6,y,2,3)}
  }
  pond(c,480,218)
  // Decorative garden beds in areas outside roads and queues.
  for(const [x,y] of [[365,67],[595,67],[365,355],[595,355],[360,507],[600,507]]){
    fillRound(c,x-43,y-21,86,42,17,'#b1c894')
    for(let i=0;i<8;i++){
      const px=x-28+(i%4)*19,py=y-9+Math.floor(i/4)*17
      circle(c,px,py,7,'#8fa66d')
      circle(c,px,py,3.1,['#e0b75c','#e8d8af','#d88b72'][i%3])
    }
  }
  for(const [x,y,r] of [[33,54,12],[192,52,15],[220,183,12],[26,274,15],[193,274,14],
      [221,355,12],[35,551,14],[205,551,13],[305,66,14],[422,67,11],[538,67,11],[650,66,13],
      [740,52,14],[928,54,12],[730,183,12],[928,274,14],[766,274,14],[735,355,12],
      [925,551,15],[755,551,13],[420,492,11],[540,492,11],[300,550,13],[660,550,13],
      [310,214,12],[650,214,12],[320,355,12],[640,355,12]])tree(c,x,y,r)
  for(const [x,y] of [[360,161],[600,161],[360,326],[600,326],[301,455],[659,455]])bench(c,x,y)
}
function roads(c,sim){
  c.lineCap='round';c.lineJoin='round'
  for(const r of sim.roads){
    const a=sim.nodes.get(r.a),b=sim.nodes.get(r.b)
    line(c,a,b,'#879a74',36);line(c,a,b,'#e3cfac',32);line(c,a,b,'#f0e0c3',27)
  }
  for(const n of sim.nodes.values())circle(c,n.x,n.y,13,'#f0e0c3')
  for(const r of sim.roads)if(r.closed){
    const a=sim.nodes.get(r.a),b=sim.nodes.get(r.b)
    line(c,a,b,'#bc6d5d65',25,[9,9])
    const x=(a.x+b.x)/2,y=(a.y+b.y)/2
    c.save();c.translate(x,y);c.rotate(Math.atan2(b.y-a.y,b.x-a.x)+Math.PI/2)
    fillRound(c,-19,-8,38,16,3,'#f3edf0')
    for(let k=-15;k<=15;k+=10)line(c,{x:k-3,y:-6},{x:k+3,y:6},'#b8483c',5)
    c.restore()
  }
  const cross=sim.nodes.get('cross')
  circle(c,cross.x,cross.y,8,'#b0c195')
  circle(c,cross.x,cross.y,4,'#5d8b58')
  text(c,'PRAÇA CENTRAL',cross.x,cross.y-24,9,'#5d7255','800')
  fillRound(c,426,563,108,18,5,'#4c704b')
  text(c,'ENTRADA',480,572,10,'#fff','800')
}
function building(c,f){
  const a=ART[f.id],x=a.x,y=a.y
  const w=124,h=54
  fillRound(c,x-w/2+4,y-h/2+7,w,h,9,'#677c5033')
  fillRound(c,x-w/2,y-h/2,w,h,8,f.id==='ride'?'#e1d4e9':'#f1dfbd')
  if(f.id==='ride'){
    circle(c,x,y,27,'#694d86')
    for(let i=0;i<8;i++){
      c.beginPath();c.moveTo(x,y);c.arc(x,y,25,i*Math.PI/4,(i+1)*Math.PI/4);c.closePath()
      c.fillStyle=i%2?'#ead9ae':'#a879c3';c.fill()
    }
    circle(c,x,y,6,'#f3e8c8')
  }else{
    fillRound(c,x-w/2+5,y-h/2-3,w-10,h-8,7,a.color)
    for(let i=0;i<5;i++) fillRound(c,x-w/2+9+i*21,y-h/2+1,12,h-19,3,'#ffffff13')
    fillRound(c,x-14,y+13,28,15,4,'#66806a')
    fillRound(c,x-w/2+12,y+13,17,8,3,'#a8cdd0')
    fillRound(c,x+w/2-29,y+13,17,8,3,'#a8cdd0')
  }
  fillRound(c,x-w/2+2,y-h/2-16,w-4,16,5,f.open?'#fff9e7':'#d4b7a8')
  text(c,a.label,x,y-h/2-7,10,'#35482e','800')
  if(!f.open){
    fillRound(c,x-28,y+20,56,17,4,'#a94e3f')
    text(c,'FECHADO',x,y+28,9,'#fff','800')
  }
  const qx=x-58,qy=a.queueY-13
  fillRound(c,qx,qy,116,78,9,'#e4e9c8')
  c.strokeStyle='#9da984';c.lineWidth=1.2;c.setLineDash([4,4]);rounding(c,qx,qy,116,78,9);c.stroke();c.setLineDash([])
  text(c,'FILA  '+f.queue.length,x,qy-7,10,'#536c46','800')
  for(let k=0;k<4;k++)line(c,{x:qx+9,y:qy+15+k*17},{x:qx+107,y:qy+15+k*17},'#bdc39e',1)
  fillRound(c,x-30,y+35,60,16,5,'#f5f3dd')
  text(c,f.serving.length+'/'+f.capacity+' serviço',x,y+43,10,'#42664b','700')
}
function queuePosition(f,index){
  const a=ART[f.id],cols=f.queue.length>28?12:7
  const row=Math.floor(index/cols),column=index%cols
  const spacing=Math.min(17,52/Math.max(1,Math.ceil(f.queue.length/cols)-1))
  return {x:a.x-49+(row%2?cols-1-column:column)*98/(cols-1),y:a.queueY+1+row*spacing}
}
function servicePosition(f,index){
  const a=ART[f.id];return {x:a.x+(index-(f.serving.length-1)/2)*14,y:a.y+13}
}
function visitorPosition(n,sim,alpha){
  if(n.status==='pending'||n.status==='done')return null
  if(n.status==='walking'){
    const a=sim.nodes.get(n.move.from),b=sim.nodes.get(n.move.to)
    const t=clamp((sim.tick+alpha-n.move.startTick)/(n.move.endTick-n.move.startTick))
    const len=Math.hypot(b.x-a.x,b.y-a.y)||1
    return {x:mix(a.x,b.x,t)-(b.y-a.y)/len*5,y:mix(a.y,b.y,t)+(b.x-a.x)/len*5}
  }
  if(n.status==='queued'){
    const f=sim.facilities.get(n.facility)
    return queuePosition(f,Math.max(0,f.queue.indexOf(n)))
  }
  if(n.status==='service'){
    const f=sim.facilities.get(n.facility)
    return servicePosition(f,Math.max(0,f.serving.findIndex(s=>s.npc===n)))
  }
  const p=sim.nodes.get(n.node),i=Number(n.id.split('-')[1])
  return {x:p.x+((i%5)-2)*6,y:p.y+(Math.floor(i/5)%5-2)*6}
}
function person(c,n,p,selected,tick){
  const color=COLORS[n.kind]
  const walk=n.status==='walking'?Math.sin(tick*1.2+Number(n.id.slice(4)))*2:0
  circle(c,p.x+1,p.y+4,5.6,'#253c2f38')
  if(selected){c.strokeStyle='#173e38';c.lineWidth=2.5;c.beginPath();c.arc(p.x,p.y,9.5,0,2*Math.PI);c.stroke();circle(c,p.x,p.y,8.5,'#fffcda')}
  fillRound(c,p.x-3.5,p.y+1,2.5,4+Math.abs(walk),1.2,'#4b564b')
  fillRound(c,p.x+1,p.y+1,2.5,4+Math.abs(-walk),1.2,'#4b564b')
  fillRound(c,p.x-4,p.y-3,8,8,2.5,color)
  circle(c,p.x,p.y-5,3.2,'#edc598')
}
export class ParkRenderer{
  constructor(canvas){
    this.canvas=canvas;this.ctx=canvas.getContext('2d')
    this.positions=new Map();this.smoothed=new Map()
  }
  draw(sim,alpha,selected){
    const canvas=this.canvas,c=this.ctx
    const width=Math.max(1,canvas.clientWidth||WIDTH)
    const dpr=Math.min(2,globalThis.devicePixelRatio||1)
    const w=Math.round(width*dpr),h=Math.round(width*HEIGHT/WIDTH*dpr)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    c.setTransform(w/WIDTH,0,0,h/HEIGHT,0,0)
    scenery(c);roads(c,sim)
    for(const f of sim.facilities.values())building(c,f)
    const sel=sim.visitors.find(n=>n.id===selected)
    if(sel?.previous&&sel.status!=='done'){
      const path=sel.previous.path,offset=Math.max(0,path.indexOf(sel.node))
      for(let i=offset;i<path.length-1;i++)line(c,sim.nodes.get(path[i]),sim.nodes.get(path[i+1]),'#277963',3,[7,5])
    }
    const active=[]
    this.positions.clear()
    for(const n of sim.visitors){
      const p=visitorPosition(n,sim,alpha)
      if(!p){this.smoothed.delete(n.id);continue}
      const old=this.smoothed.get(n.id)
      const v=old&&n.status!=='walking'?{x:mix(old.x,p.x,.22),y:mix(old.y,p.y,.22)}:p
      this.smoothed.set(n.id,v);this.positions.set(n.id,v);active.push({n,p:v})
    }
    active.sort((a,b)=>a.p.y-b.p.y)
    for(const {n,p} of active){
      const size=n.status==='queued'?sim.facilities.get(n.facility).queue.length:0
      if(size>28){
        const radius=Math.min(3.4,24/(Math.ceil(size/12)-1))
        if(n.id===selected)circle(c,p.x,p.y,radius+2,'#173e38')
        circle(c,p.x,p.y,radius,COLORS[n.kind])
      }else person(c,n,p,n.id===selected,sim.tick+alpha)
    }
  }
  hit(event){
    const r=this.canvas.getBoundingClientRect(),x=(event.clientX-r.left)*WIDTH/r.width,y=(event.clientY-r.top)*HEIGHT/r.height
    let id=null,best=16**2
    for(const [key,p] of this.positions){
      const d=(x-p.x)**2+(y-p.y)**2
      if(d<best){best=d;id=key}
    }
    return id
  }
}
