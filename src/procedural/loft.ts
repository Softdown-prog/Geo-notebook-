// Geometry kernel, independent of DOM, Node and engines.
export type Point2 = [number, number]
export type Layer = {z:number, scale:number, x:number, y:number}
export type LoftRecipe = {version:1, unitsPerWorld:number, profile:Point2[], layers:Layer[]}
export type Face = [number,number,number]
export type Mesh = {vertices:[string,string,string][],faces:Face[]}
type GridMesh = {grid:number, vertices:[number,number,number][],faces:Face[]}

function check(ok:unknown, code:string):asserts ok {if(!ok)throw new RangeError(code)}
function int(x:unknown,lo:number,hi:number):number {
  check(typeof x==='number'&&Number.isSafeInteger(x)&&x>=lo&&x<=hi,'loft_integer_domain')
  return x===0?0:x
}
export function readLoft(raw:unknown):LoftRecipe {
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'invalid_loft_recipe')
  const r=raw as Record<string,unknown>
  check(r.version===1,'invalid_loft_version')
  const unitsPerWorld=int(r.unitsPerWorld,1,1000000)
  check([1,10,100,1000,10000,100000,1000000].includes(unitsPerWorld),'loft_grid_power_of_ten')
  check(Array.isArray(r.profile)&&r.profile.length>=3&&r.profile.length<=128,'loft_profile_count')
  check(Array.isArray(r.layers)&&r.layers.length>=2&&r.layers.length<=256,'loft_layer_count')
  check(r.profile.length*r.layers.length<=16384,'loft_vertex_budget')
  const profile:Point2[]=Array.from(r.profile,p=>{
    check(Array.isArray(p)&&p.length===2,'invalid_loft_point')
    return [int(p[0],-10000,10000),int(p[1],-10000,10000)]
  })
  const layers=Array.from(r.layers,l=>{
    check(l&&typeof l==='object'&&!Array.isArray(l),'invalid_loft_layer')
    return {z:int(l.z,-100000000,100000000),scale:int(l.scale,1,10000),
      x:int(l.x,-100000000,100000000),y:int(l.y,-100000000,100000000)}
  })
  check(layers.every((l,i)=>i===0||l.z>layers[i-1].z),'loft_layer_order')
  return {version:1,unitsPerWorld,profile,layers}
}
const orient=(a:Point2,b:Point2,c:Point2)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function area2(p:Point2[]):number {
  return p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-a[1]*b[0]},0)
}
function between(a:number,x:number,b:number):boolean {return Math.min(a,b)<=x&&x<=Math.max(a,b)}
function on(a:Point2,b:Point2,c:Point2):boolean {
  return orient(a,b,c)===0&&between(a[0],c[0],b[0])&&between(a[1],c[1],b[1])
}
function intersects(a:Point2,b:Point2,c:Point2,d:Point2):boolean {
  const u=orient(a,b,c),v=orient(a,b,d),w=orient(c,d,a),x=orient(c,d,b)
  return (Math.sign(u)*Math.sign(v)<0&&Math.sign(w)*Math.sign(x)<0)||
    on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b)
}
function profileCCW(p:Point2[]):Point2[] {
  const n=p.length
  check(new Set(p.map(v=>v.join(','))).size===n,'loft_duplicate_profile_vertex')
  for(let i=0;i<n;i++){
    check(orient(p[(i+n-1)%n],p[i],p[(i+1)%n])!==0,'loft_collinear_profile_corner')
    for(let j=i+1;j<n;j++){
      const a=(i+1)%n,b=(j+1)%n
      if(a===j||b===i)continue
      check(!intersects(p[i],p[a],p[j],p[b]),'loft_profile_self_intersection')
    }
  }
  const a=area2(p);check(a!==0,'loft_zero_profile_area')
  // Preserve first vertex while normalizing winding.
  return a>0?p.slice():[p[0],...p.slice(1).reverse()]
}
function insideTriangle(p:Point2,a:Point2,b:Point2,c:Point2):boolean {
  return orient(a,b,p)>=0&&orient(b,c,p)>=0&&orient(c,a,p)>=0
}
function triangulate(p:Point2[]):Face[] {
  const live=p.map((_,i)=>i),out:Face[]=[]
  while(live.length>3){
    let found=false
    for(let j=0;j<live.length;j++){
      const a=live[(j+live.length-1)%live.length],b=live[j],c=live[(j+1)%live.length]
      if(orient(p[a],p[b],p[c])<=0)continue
      if(live.some(k=>k!==a&&k!==b&&k!==c&&insideTriangle(p[k],p[a],p[b],p[c])))continue
      out.push([a,b,c]);live.splice(j,1);found=true;break
    }
    check(found,'loft_triangulation_unresolved')
  }
  check(orient(p[live[0]],p[live[1]],p[live[2]])>0,'loft_degenerate_cap')
  out.push([live[0],live[1],live[2]])
  return out
}
function build(raw:unknown):GridMesh {
  const r=readLoft(raw),p=profileCCW(r.profile),cap=triangulate(p),n=p.length
  const vertices:GridMesh['vertices']=[],faces:Face[]=[]
  for(const l of r.layers)for(const v of p)vertices.push([l.x+l.scale*v[0],l.y+l.scale*v[1],l.z])
  for(const [a,b,c] of cap)faces.push([a,c,b])
  for(let j=0;j<r.layers.length-1;j++)for(let i=0;i<n;i++){
    const a=j*n+i,b=j*n+(i+1)%n,c=b+n,d=a+n
    faces.push([a,b,c],[a,c,d])
  }
  const end=(r.layers.length-1)*n
  for(const [a,b,c] of cap)faces.push([end+a,end+b,end+c])
  return {grid:r.unitsPerWorld,vertices,faces}
}
function gcd(a:number,b:number):number {a=Math.abs(a);while(b){const t=a%b;a=b;b=t}return a}
function rational(n:number,d:number):string{
  const k=gcd(n,d);return d===k?String(n/k):String(n/k)+'/'+String(d/k)
}
export function generateLoft(raw:unknown):Mesh {
  const m=build(raw)
  return {vertices:m.vertices.map(v=>[rational(v[0],m.grid),rational(v[1],m.grid),rational(v[2],m.grid)]),faces:m.faces}
}
function decimal(n:number,d:number):string {
  const sign=n<0?'-':'',a=Math.abs(n),whole=Math.floor(a/d),rest=a%d
  if(!rest)return sign+whole
  return sign+whole+'.'+String(rest).padStart(String(d).length-1,'0').replace(/0+$/,'')
}
export function loftOBJ(raw:unknown):string {
  const m=build(raw)
  return '# Geo Notebook procedural loft - Softdown\n'+
    m.vertices.map(v=>'v '+v.map(x=>decimal(x,m.grid)).join(' ')+'\n').join('')+
    m.faces.map(f=>'f '+f.map(x=>x+1).join(' ')+'\n').join('')
}
// Positive-quadrant rational circle samples; nearest lattice point, halves up.
export function radialProfile(radius:number,quarterSegments:number):Point2[] {
  const r=int(radius,1,10000),m=int(quarterSegments,1,32),out:Point2[]=[]
  for(let q=0;q<4;q++)for(let k=0;k<m;k++){
    const d=m*m+k*k
    const x=Math.floor((2*r*(m*m-k*k)+d)/(2*d)),y=Math.floor((4*r*m*k+d)/(2*d))
    out.push(q===0?[x,y]:q===1?[-y,x]:q===2?[-x,-y]:[y,-x])
  }
  // Small radii / excessive resolution can collapse or flatten corners.
  return profileCCW(out.map(([x,y])=>[x===0?0:x,y===0?0:y]))
}
export function encodeLoftRecipe(raw:unknown):string {
  const r=readLoft(raw)
  return 'GNLOFT1 '+r.unitsPerWorld+' '+r.profile.length+' '+r.layers.length+'\n'+
    r.profile.map(p=>p.join(' ')+'\n').join('')+
    r.layers.map(l=>[l.z,l.scale,l.x,l.y].join(' ')+'\n').join('')
}
export function parseLoftRecipe(text:string):LoftRecipe {
  check(typeof text==='string'&&text.length<=32768,'loft_recipe_text_budget')
  check(/^[\x09-\x0d\x20-\x7e]*$/.test(text),'invalid_loft_token')
  const tokens=text.trim().split(/\s+/),head=tokens.shift()
  check(head==='GNLOFT1','invalid_loft_version')
  function next():number {
    const s=tokens.shift();check(s!==undefined&&/^-?(0|[1-9][0-9]{0,8})$/.test(s),'invalid_loft_token')
    return Number(s)
  }
  const unitsPerWorld=next(),n=int(next(),3,128),m=int(next(),2,256)
  const profile:Point2[]=Array.from({length:n},()=>[next(),next()])
  const layers=Array.from({length:m},()=>({z:next(),scale:next(),x:next(),y:next()}))
  check(tokens.length===0,'loft_trailing_tokens')
  return readLoft({version:1,unitsPerWorld,profile,layers})
}
// Independent analytic volume of homothetic sections, using BigInt.
export function loftVolume(raw:unknown):string {
  const r=readLoft(raw),a=BigInt(area2(profileCCW(r.profile)))
  let volume=0n
  for(let i=1;i<r.layers.length;i++){
    const p=r.layers[i-1],s=r.layers[i],x=BigInt(p.scale),y=BigInt(s.scale)
    volume+=BigInt(s.z-p.z)*(x*x+x*y+y*y)
  }
  let n=a*volume,d=6n*BigInt(r.unitsPerWorld)**3n
  let u=n,v=d;while(v){const t=u%v;u=v;v=t}
  n/=u;d/=u
  return d===1n?String(n):String(n)+'/'+String(d)
}
