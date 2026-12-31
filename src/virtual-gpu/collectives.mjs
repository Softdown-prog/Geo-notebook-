// Original group-local inclusive prefix and reduction programs.
// Parallel prefix by doubling the covered interval; no padding or branch ambiguity.
import * as q from '../rational.mjs'
import {integer} from './kernel.mjs'
export function buildWorkgroupPrefixKernel(groupSize,{broadcastTotal=false}={}){
  q.requireInput(integer(groupSize,1,1024)&&typeof broadcastTotal==='boolean','invalid_vgpu_collective_options')
  const instructions=[{op:'load',dst:0,buffer:0},{op:'local_store',bank:0,src:0},{op:'barrier'}]
  for(let stride=1;stride<groupSize;stride*=2)instructions.push(
    {op:'local_load',bank:0,dst:1,offset:-stride},{op:'add',dst:0,a:0,b:1},{op:'local_store',bank:0,src:0},{op:'barrier'})
  if(broadcastTotal)instructions.push({op:'local_broadcast',bank:0,dst:0,edge:'last'})
  instructions.push({op:'store',src:0,buffer:0})
  return {version:2,registers:2,inputCount:1,outputCount:1,localBanks:1,groupSize,instructions}
}
// Independent exact integer reference. Samples whole groups (bounded); not a generic
// verifier of arbitrary workgroup programs, nor a Float32-order reference for fractions.
export function verifyIntegerGroupPrefixes(input,output,groupSize,groupIndices,{broadcastTotal=false}={}){
  q.requireInput(input instanceof Float32Array&&output instanceof Float32Array&&input.length===output.length&&integer(input.length,1,10_000_000)&&integer(groupSize,1,1024)&&typeof broadcastTotal==='boolean','invalid_vgpu_collective_reference')
  const groups=Math.ceil(input.length/groupSize)
  q.requireInput(Array.isArray(groupIndices)&&integer(groupIndices.length,1,64)&&new Set(groupIndices).size===groupIndices.length&&Array.from(groupIndices).every(g=>integer(g,0,groups-1)),'invalid_vgpu_collective_samples')
  let checkedLanes=0,mismatches=0;const firstMismatches=[]
  for(const g of groupIndices){
    const start=g*groupSize,end=Math.min(start+groupSize,input.length),prefix=[]
    let sum=q.parse('0')
    for(let i=start;i<end;i++){
      q.requireInput(Number.isSafeInteger(input[i]),'vgpu_collective_reference_requires_safe_integers')
      sum=q.add(sum,q.parse(String(input[i])));prefix.push(sum)
    }
    for(let i=start;i<end;i++){
      const expected=q.format(broadcastTotal?sum:prefix[i-start]),actual=output[i]
      const equal=Number.isFinite(actual)&&Number.isInteger(actual)&&BigInt(actual).toString()===expected
      checkedLanes++
      if(!equal){mismatches++;if(firstMismatches.length<16)firstMismatches.push({lane:i,expected,actual:Number.isFinite(actual)?actual:String(actual)})}
    }
  }
  return {kind:'sampled_exact_integer_collective_reference',status:mismatches?'differs_from_ideal':'equal_on_samples',checkedGroups:groupIndices.length,checkedLanes,mismatches,firstMismatches}
}
