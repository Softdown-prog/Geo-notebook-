import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {verify} from '../src/verify.mjs'
import {torus} from '../examples/torus.mjs'
const run=(op,...args)=>verify({version:1,op,args})
function calc(op,...args){
  const r=run(op,...args)
  assert.equal(r.status,'verified',r.diagnostic)
  return r.result
}
const point=['1','2','3']
const matrix=[['2','0','0','10'],['0','3','0','-1'],['0','0','-4','1/3'],['0','0','0','1']]
test('composição afim, ponto, vetor e normal com escala anisotrópica',()=>{
  const r=calc('rotation4','z','0','1')
  const m=calc('compose4',matrix,r)
  assert.deepEqual(calc('transformPoint3',m,point),['6','2','-35/3'])
  assert.deepEqual(calc('transformVector3',m,point),['-4','3','-12'])
  const n=calc('transformNormal3',m,['2','-1','0'])
  assert.deepEqual(n,['1/2','2/3','0'])
  assert.equal(calc('dot3',n,calc('transformVector3',m,point)),'0')
  assert.equal(run('rotation4','z','1','1').diagnostic,'invalid_rotation')
  const bad=structuredClone(matrix)
  bad[0][0]='0'
  assert.equal(run('transformNormal3',bad,point).diagnostic,'singular_linear_part')
  bad[3][0]='1'
  assert.equal(run('transformPoint3',bad,point).diagnostic,'not_affine')
})
test('toro de 4096 faces e reflexão com correção da ordem dos vértices',()=>{
  const original=torus(64,32)
  const base=calc('renderCheck',original)
  assert.equal(base.screening,'candidate')
  assert.equal(base.euler,0)
  const transformed=calc('transformMesh3',matrix,original)
  assert.deepEqual(transformed.faces[0],[0,33,32])
  const result=calc('renderCheck',transformed)
  assert.equal(result.volume,calc('mul',base.volume,'24'))
  assert.equal(result.screening,'candidate')
})
test('perfuração, inversão global e corte por orçamento',()=>{
  const m=torus()
  const inverted={vertices:m.vertices,faces:m.faces.map(f=>f.slice().reverse())}
  assert.equal(calc('renderCheck',inverted).screening,'review')
  m.vertices[0]=['1800','0','100']
  const r=run('renderCheck',m)
  assert.equal(r.diagnostic,'self_intersection')
  assert.equal(r.steps.at(-1).contacts.faces.length,2)
  const large=calc('renderCheck',torus(96,48))
  assert.equal(large.contacts.status,'partial')
  assert.equal(large.screening,'review')
})
test('normais por canto, direções tangentes, nulas e opostas',()=>{
  const m=torus(8,4)
  m.cornerNormals=m.faces.map(f=>{
    const [a,b,c]=f.map(i=>m.vertices[i])
    return Array(3).fill(calc('cross3',calc('vectorSub3',b,a),calc('vectorSub3',c,a)))
  })
  const result=calc('renderCheck',calc('transformMesh3',matrix,m))
  assert.equal(result.normals.nonUnit,192)
  assert.equal(result.screening,'review')
  const row=m.cornerNormals[0]
  row[0]=calc('vectorScale3',row[0],'-1')
  assert.equal(run('renderCheck',m).diagnostic,'misaligned_normal')
  row[0]=calc('vectorSub3',m.vertices[m.faces[0][0]],m.vertices[m.faces[0][1]])
  assert.equal(run('renderCheck',m).diagnostic,'misaligned_normal')
  row[0]=['0','0','0']
  assert.equal(run('renderCheck',m).diagnostic,'zero_normal')
})
test('CLI lê vn e índices relativos OBJ',()=>{
  const p=spawnSync(process.execPath,['examples/mesh-check.mjs','examples/meshes/normals.obj'],
    {cwd:new URL('../',import.meta.url),encoding:'utf8'})
  const r=JSON.parse(p.stdout)
  assert.equal(r.result.normals.nonUnit,3)
  assert.equal(r.decision,'review')
  assert.equal(p.status,1)
})
test('faces coplanares distinguem contato legítimo de sobreposição',()=>{
  const m={vertices:[[1,0,0],[0,1,0],[-1,0,0],[0,-1,0],[0,0,0],[0,0,-1]].map(v=>v.map(String)),
    faces:[[0,1,4],[1,2,4],[2,3,4],[3,0,4],[1,0,5],[2,1,5],[3,2,5],[0,3,5]]}
  assert.equal(calc('renderCheck',m).screening,'candidate')
  m.vertices[4]=['2','0','0']
  assert.equal(run('renderCheck',m).diagnostic,'self_intersection')
})
