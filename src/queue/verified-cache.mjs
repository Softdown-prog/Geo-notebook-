// Process-local bounded LRU of JSON reports. Budget is serialized bytes,
// not RSS. Return fresh objects, never references to cached state.
import {requireInput as check} from '../rational.mjs'

export function createVerifiedCache({entries=1024,bytes=4*1024*1024}={}) {
  check(Number.isSafeInteger(entries)&&entries>=0&&entries<=8192,'invalid_cache_entries')
  check(Number.isSafeInteger(bytes)&&bytes>=0&&bytes<=32*1024*1024,'invalid_cache_bytes')
  const data=new Map()
  let used=0,hits=0,misses=0,stores=0,evictions=0,clears=0
  function remove(key) {
    const item=data.get(key)
    if(item){used-=item.size;data.delete(key)}
  }
  return {
    get(key) {
      const item=data.get(key)
      if(!item){misses++;return null}
      hits++
      data.delete(key);data.set(key,item)
      return JSON.parse(item.json)
    },
    put(key,value) {
      if(!entries||!bytes)return false
      const json=JSON.stringify(value),size=Buffer.byteLength(key)+Buffer.byteLength(json)
      if(size>bytes)return false
      remove(key)
      while(data.size>=entries||used+size>bytes){
        remove(data.keys().next().value);evictions++
      }
      data.set(key,{json,size});used+=size;stores++
      return true
    },
    clear(){data.clear();used=0;clears++},
    stats(){return {hits,misses,stores,evictions,clears,entries:data.size,bytes:used}}
  }
}
