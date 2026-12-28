// Rounded procedural coordinates only. Verification uses the integer mesh.
export function torus(rings=32,sides=16){
  const vertices=[],faces=[]
  const id=(i,j)=>(i%rings)*sides+j%sides
  for(let i=0;i<rings;i++)for(let j=0;j<sides;j++){
    const u=2*Math.PI*i/rings,v=2*Math.PI*j/sides
    const r=3000+800*Math.cos(v)
    vertices.push([r*Math.cos(u),r*Math.sin(u),800*Math.sin(v)].map(x=>String(Math.round(x))))
    const a=id(i,j),b=id(i+1,j),c=id(i+1,j+1),d=id(i,j+1)
    faces.push([a,b,c],[a,c,d])
  }
  return {vertices,faces}
}
