import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){
  const r=run(op,...args)
  assert.equal(r.status,'verified',r.diagnostic)
  assert.ok(r.steps.length)
  return r.result
}
const O=['0','0','0'],X=['1','0','0'],Y=['0','1','0'],Z=['0','0','1']
const tetra=()=>({vertices:[O,X,Y,Z].map(v=>v.slice()),faces:[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]})
const mesh=m=>calc('meshVolume',m)
function invalid(m,code){
  const r=run('meshVolume',m)
  assert.equal(r.status,'invalid')
  assert.equal(r.result,null)
  assert.equal(r.diagnostic,code)
}
test('vetores racionais, produtos e orientação',()=>{
  const a=['1/2','-3','7']
  assert.deepEqual(calc('vectorAdd3',a,X),['3/2','-3','7'])
  assert.deepEqual(calc('vectorSub3',a,X),['-1/2','-3','7'])
  assert.deepEqual(calc('vectorScale3',a,'2'),['1','-6','14'])
  assert.equal(calc('dot3',a,a),'233/4')
  assert.deepEqual(calc('cross3',X,Y),Z)
  assert.equal(calc('dot3',calc('cross3',a,X),a),'0')
  assert.equal(calc('determinant3',X,Y,Z),'1')
  assert.equal(calc('determinant3',Y,X,Z),'-1')
  assert.equal(calc('determinant3',a,a,Z),'0')
})
test('tetraedro coplanar e precisão acima de 53 bits',()=>{
  assert.deepEqual(calc('tetrahedronVolume',O,X,Y,Y),{coplanar:true,volume:'0',signedVolume:'0'})
  const a=['9007199254740992','0','0'],b=['9007199254740993','0','0']
  assert.equal(calc('tetrahedronVolume',a,b,Y,Z).volume,'1/6')
  assert.equal(calc('tetrahedronVolume',O,X,Y,['0','0','1/7']).volume,'1/42')
  assert.equal(calc('tetrahedronVolume',O,Y,X,Z).signedVolume,'-1/6')
})
test('malha orientada, inversão global, translação e escala cúbica',()=>{
  const m=tetra()
  assert.equal(mesh(m).volume,'1/6')
  assert.equal(mesh(m).screening,'candidate')
  for(const f of m.faces)f.reverse()
  assert.equal(mesh(m).signedVolume,'-1/6')
  assert.equal(mesh(m).screening,'review')
  for(let k=1;k<=12;k++){
    m.vertices=tetra().vertices.map(v=>v.map(x=>String(Number(x)*k-91)))
    assert.equal(mesh(m).volume,calc('tetrahedronVolume',...m.vertices).volume)
    assert.deepEqual(mesh(m).bounds.size,Array(3).fill(String(k)))
  }
})
test('malha côncava com reentrância mantém a soma orientada e pede revisão',()=>{
  const m=tetra()
  m.vertices.push(['1/6','1/6','1/6'])
  m.faces.pop()
  m.faces.push([1,2,4],[2,3,4],[3,1,4])
  assert.equal(mesh(m).volume,'1/12')
  assert.equal(mesh(m).support,'failed')
  assert.equal(mesh(m).screening,'review')
})
test('entradas inválidas e defeitos de topologia',()=>{
  assert.equal(run('dot3',[1,2],Y).diagnostic,'invalid_vector3')
  assert.equal(run('cross3',[1,2,3],Y).diagnostic,'invalid_rational')
  for(const [code,edit] of [
    ['duplicate_face',m=>m.faces.push([1,2,0])],
    ['inconsistent_winding',m=>m.faces[0].reverse()],
    ['invalid_vertex_index',m=>m.faces[1][2]=12],
    ['non_triangular_face',m=>m.faces[1].push(2)],
    ['repeated_index',m=>m.faces[1][2]=0],
    ['degenerate_face',m=>m.vertices[3]=['2','0','0']],
    ['duplicate_vertex',m=>m.vertices.push(O)],
    ['unused_vertex',m=>m.vertices.push(['2','0','0'])],
    ['open_edge',m=>{m.vertices.push(['2','1','1']);m.faces[3][2]=4}],
    ['non_manifold_edge',m=>{m.vertices.push(['2','1','1']);m.faces.push([1,2,4])}],
    ['zero_signed_volume',m=>m.vertices[3]=['1','1','0']],
    ['disconnected_shells',m=>{
      m.vertices.push(...m.vertices.map(v=>v.map(x=>String(Number(x)+5))))
      m.faces.push(...m.faces.map(f=>f.map(i=>i+4)))
    }]
  ]){
    const m=tetra();edit(m);invalid(m,code)
  }
})
test('triagem OBJ em lote continua após falha',()=>{
  const p=spawnSync(process.execPath,['examples/mesh-check.mjs','examples/meshes/box.obj','inexistente.obj','examples/meshes/crystal.obj'],
    {cwd:new URL('../',import.meta.url),encoding:'utf8'})
  assert.equal(p.status,1)
  const rows=p.stdout.trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(rows.map(r=>r.decision),['candidate','reject','candidate'])
  assert.equal(rows[0].result.volume,'24')
  assert.equal(rows[2].result.volume,'5')
})
test('4096 triângulos preservam o volume após cinco subdivisões',()=>{
  const m=tetra()
  m.vertices=m.vertices.map(v=>v.map(x=>String(32*Number(x))))
  for(let level=0;level<5;level++){
    const cache=new Map()
    function middle(a,b){
      const key=[a,b].sort().join(',')
      if(!cache.has(key)){
        const p=m.vertices[a].map((x,i)=>String((Number(x)+Number(m.vertices[b][i]))/2))
        cache.set(key,m.vertices.push(p)-1)
      }
      return cache.get(key)
    }
    m.faces=m.faces.flatMap(([a,b,c])=>{
      const d=middle(a,b),e=middle(b,c),f=middle(c,a)
      return [[a,d,f],[d,b,e],[e,c,f],[d,e,f]]
    })
  }
  assert.equal(m.faces.length,4096)
  assert.equal(m.vertices.length,2050)
  const r=mesh(m)
  assert.equal(r.volume,'16384/3')
  assert.equal(r.support,'skipped')
  assert.equal(r.screening,'review')
})
