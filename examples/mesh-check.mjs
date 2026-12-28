import {readFileSync,statSync} from 'node:fs'
import {verify} from '../src/verify.mjs'

function decimal(s){
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)||s.length>120)throw Error('invalid_obj_decimal')
  const [whole,fraction='']=s.replace(/^\+/,'').split('.')
  return whole+fraction+'/1'+'0'.repeat(fraction.length)
}

function obj(source){
  const vertices=[],faces=[],normals=[],refs=[]
  for(const [i,line] of source.split(/\r?\n/).entries()){
    const [tag,...args]=line.split('#')[0].trim().split(/\s+/)
    if(['','vt','s','g','o','usemtl','mtllib'].includes(tag))continue
    if(tag==='vn'&&args.length===3)normals.push(args.map(decimal))
    else if(tag==='v'&&args.length===3)vertices.push(args.map(decimal))
    else if(tag==='f'&&args.length===3)faces.push(args.map(token=>{
      if(!/^-?\d+(?:\/-?\d+|\/(?:-?\d+)?\/-?\d+)?$/.test(token))throw Error('invalid_obj_index')
      const [position,,normal]=token.split('/')
      const n=Number(position),k=Number(normal)
      refs.push(normal===undefined?null:k<0?normals.length+k:k-1)
      return n<0?vertices.length+n:n-1
    }))
    else throw Error('unsupported_obj_line_'+(i+1))
  }
  if(refs.every(i=>i===null))return {vertices,faces}
  if(refs.some(i=>i===null||!normals[i]))throw Error('invalid_obj_normal_index')
  const cornerNormals=faces.map((_,i)=>refs.slice(3*i,3*i+3).map(k=>normals[k]))
  return {vertices,faces,cornerNormals}
}

if(process.argv.length===2){
  console.error('node examples/mesh-check.mjs arquivo.obj [arquivo.json ...]')
  process.exitCode=1
}
for(const file of process.argv.slice(2)){
  try{
    if(statSync(file).size>16000000)throw Error('file_too_large')
    const source=readFileSync(file,'utf8')
    const mesh=/\.obj$/i.test(file)?obj(source):JSON.parse(source)
    const {status,diagnostic,rule,steps,result}=verify({version:1,op:'renderCheck',args:[mesh]})
    const decision=result?.screening??'reject'
    console.log(JSON.stringify({file,decision,status,diagnostic,rule,steps,result}))
    if(decision!=='candidate')process.exitCode=1
  }catch(e){
    console.log(JSON.stringify({file,decision:'reject',diagnostic:e.code??e.message}))
    process.exitCode=1
  }
}
