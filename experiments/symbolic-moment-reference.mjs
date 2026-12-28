// Independent finite-difference cases and expanded-root reference.
// Only the experimental reference constructs a base and approximates roots.
// The product symbolic comparator never imports this module.
function isqrt(n){
  if(n<2n)return n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for(;;){
    const y=(x+n/x)>>1n
    if(y>=x)return x
    x=y
  }
}
export function finiteDifference(order,baseExponent,{offset=0n,step=1n,reverse=false}={}){
  const left=[],right=[]
  let count=1n
  for(let j=0;j<=order;j++){
    (((j%2===1)!==reverse)?right:left).push({offset:String(offset+BigInt(j)*step),count:String(count)})
    count=count*BigInt(order-j)/BigInt(j+1)
  }
  return {baseExponent,left,right,maxDegree:order}
}
export function expandedDyadic(raw,maxBits){
  if(!Number.isSafeInteger(maxBits)||maxBits<1||maxBits>131072||raw.baseExponent>2000)throw new RangeError('reference_budget')
  const base=10n**BigInt(raw.baseExponent),counts=new Map()
  for(const [list,s] of [[raw.left,1n],[raw.right,-1n]])for(const r of list)
    counts.set(r.offset,(counts.get(r.offset)??0n)+s*BigInt(r.count))
  const terms=[...counts].filter(([,c])=>c).map(([x,c])=>[base+BigInt(x),c])
  if(!terms.length)return {sign:0,bits:0,roots:0}
  let roots=0
  for(let bits=Math.min(8,maxBits);;bits=Math.min(bits*2,maxBits)){
    let lo=0n,hi=0n
    for(const [n,c] of terms){
      const scaled=n<<BigInt(2*bits),floor=isqrt(scaled),ceil=floor*floor===scaled?floor:floor+1n
      roots++
      lo+=c*(c>0n?floor:ceil);hi+=c*(c>0n?ceil:floor)
    }
    if(lo>0n||hi<0n||lo===0n&&hi===0n)return {sign:lo>0n?1:hi<0n?-1:0,bits,roots,lower:String(lo),upper:String(hi)}
    if(bits===maxBits)return {sign:null,bits,roots}
  }
}
