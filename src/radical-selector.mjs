// Geo Notebook — Rodrigo Lopes (Softdown / Softload). See LICENSE.md.
// Strategy selection is deterministic; heuristics never establish a sign.
import {format,compare,mul} from './rational.mjs'
import {integerRoot} from './roots.mjs'
import {compareRadicalSums,readPrecision} from './radicals.mjs'
import {compareMomentSigns} from './moment-sign.mjs'
import {tryMomentComparison} from './radical-moments.mjs'

function residual(left,right,args) {
  const map=new Map()
  for(const [values,keys,sign] of [[left,args[0],1n],[right,args[1],-1n]]) {
    for(let i=0;i<values.length;i++) {
      const value=values[i],key=keys[i]
      if(!value.n)continue
      const row=map.get(key)??{value,key,count:0n}
      row.count+=sign
      map.set(key,row)
    }
  }
  return [...map.values()].filter(t=>t.count!==0n)
}
const signedTerms=rows=>rows.map(t=>({radicand:t.key,count:String(t.count)}))
const sign=x=>x>0n?1:x<0n?-1:0
const absolute=x=>x<0n?-x:x

// All terms on one side are positive; for one distinct term on each
// side, monotonicity on nonnegative numbers permits squaring exactly.
function algebraic(rows) {
  if(!rows.length)return {result:0,proof:{kind:'identical',terms:[]}}
  if(rows.every(t=>t.count>0n)||rows.every(t=>t.count<0n)) {
    return {result:sign(rows[0].count),proof:{kind:'one_side',terms:signedTerms(rows)}}
  }
  if(rows.length!==2)return null
  const [a,b]=rows[0].count>0n?rows:[rows[1],rows[0]]
  const square=t=>mul(t.value,{n:t.count*t.count,d:1n})
  const l=square(a),r=square(b)
  return {result:compare(l,r),proof:{kind:'squared_single_components',
    terms:signedTerms(rows),leftSquared:format(l),rightSquared:format(r)}}
}

function quickInterval(rows,bits) {
  let lower=0n,upper=0n
  const bounds=[]
  for(const {value,key,count} of rows) {
    const scaled=value.n<<BigInt(2*bits)
    const floor=integerRoot(scaled/value.d)
    const ceiling=floor*floor*value.d===scaled?floor:floor+1n
    lower+=count*(count>0n?floor:ceiling)
    upper+=count*(count>0n?ceiling:floor)
    bounds.push({radicand:key,count:String(count),floor:String(floor),ceiling:String(ceiling)})
  }
  const result=lower>0n?1:upper<0n?-1:lower===0n&&upper===0n?0:null
  return {result,proof:{kind:'signed_dyadic',bits,lower:String(lower),upper:String(upper),bounds}}
}

// The moment implementation accepts canonical integers up to 128 digits
// and 64 terms per side. Base/width gates only allocate work, not signs.
function momentWindow(rows) {
  if(rows.some(t=>t.value.d!==1n||t.key.length>128))return null
  let min=rows[0].value.n,max=min,positive=0n,negative=0n
  for(const t of rows) {
    if(t.value.n<min)min=t.value.n
    if(t.value.n>max)max=t.value.n
    if(t.count>0n)positive+=t.count;else negative-=t.count
  }
  if(positive>64n||negative>64n)return null
  const width=max-min
  if(width*4n>min&&width>512n)return null
  return {early:positive===negative&&min>=2n**32n&&width*4n<=min}
}

function directed(rows) {
  const left=[],right=[]
  for(const t of rows) {
    const target=t.count>0n?left:right
    for(let i=0n;i<absolute(t.count);i++)target.push(t.key)
  }
  return compareMomentSigns(left,right,12)
}

/**
 * Parsed nonnegative rational radicands. Public NPC input is validated by
 * readWorld/readNpc; maxBits limits only dyadic refinement, not exact algebra
 * or the separate fixed moment-degree budget.
 */
export function selectRadicalComparison(left,right,maxBits) {
  readPrecision(maxBits)
  const args=[left.map(format),right.map(format)]
  const rows=residual(left,right,args),attempts=[]
  const finish=(result,strategy,proof,extra={})=>({result,strategy,args,proof,selection:{attempts:[...attempts]},...extra})
  attempts.push('exact_residual')
  const exact=algebraic(rows)
  if(exact)return finish(exact.result,'radical_exact',[exact.proof])
  const window=momentWindow(rows)
  const momentProof=()=> {
    attempts.push('directed_moments')
    const r=directed(rows)
    if(r.status!=='verified')return null
    return finish(r.result,'radical_moments',[{kind:'cancel_identical',terms:signedTerms(rows)}],{
      moment:{method:'directed-taylor',status:'verified',order:r.certificate.firstNonzeroOrder,
        sign:r.result,certificate:r.certificate}})
  }
  if(window?.early) {
    const result=momentProof()
    if(result)return result
  }
  attempts.push('quick_dyadic')
  const quick=quickInterval(rows,Math.min(8,maxBits))
  if(quick.result!==null)return finish(quick.result,'radical_interval',[quick.proof])
  if(window&&!window.early) {
    const result=momentProof()
    if(result)return result
  }
  // Keep the earlier successful domain available, including internally
  // constructed integers wider than 128 digits. It is never a guess.
  attempts.push('legacy_moments')
  const moment=tryMomentComparison(left,right)
  if(moment&&moment.sign!==null)return finish(moment.sign,'radical_moments',[quick.proof],{
    moment:{...moment,method:'legacy-taylor'}})
  attempts.push('square_classes_and_dyadic')
  const proof=[]
  const result=compareRadicalSums(left,right,maxBits,proof)
  return finish(result,result===null?'inconclusive':'radical_refined',proof,
    moment?{moment:{...moment,method:'legacy-taylor'}}:{})
}
