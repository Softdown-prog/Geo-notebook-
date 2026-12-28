// Closed axial rings, tapered tips and asymmetric curvature.
export function organic(rings,sides,length,radius,bend=0){
  const vertices=[['0','0','0']],faces=[]
  const id=(i,j)=>1+i*sides+j%sides
  for(let i=0;i<rings;i++){
    const t=(i+1)/(rings+1),angle=t*Math.PI
    const r=radius*Math.sin(angle)*(1.15-.35*t)
    for(let j=0;j<sides;j++){
      const a=2*Math.PI*j/sides
      vertices.push([length*t,r*Math.cos(a)+bend*t*t,.8*r*Math.sin(a)].map(x=>String(Math.round(x))))
      const u=id(i,j),v=id(i,j+1)
      if(i===0)faces.push([0,v,u])
      else faces.push([id(i-1,j),id(i-1,j+1),v],[id(i-1,j),v,u])
      if(i===rings-1)faces.push([u,v,1+rings*sides])
    }
  }
  vertices.push([String(length),String(bend),'0'])
  return {vertices,faces}
}
export function frame(x,y,c=1,s=0){
  return [[c,-s,0,x],[s,c,0,y],[0,0,1,0],[0,0,0,1]].map(row=>row.map(String))
}
export function creature(rings=12,sides=12){
  return {parts:[
    {name:'tronco',mesh:organic(rings,sides,6000,1400,300)},
    {name:'cauda',parent:0,mesh:organic(10,12,3400,420,250)},
    {name:'ponta',parent:1,mesh:organic(8,10,1600,260,180)}
  ],poses:[frame(6300,300),frame(6300,300,0,1),frame(6300,300,-1,0)]
    .map(tail=>[frame(240,-160),tail,frame(3600,250)])}
}
