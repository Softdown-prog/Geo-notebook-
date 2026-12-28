import {radialProfile} from '../../src/procedural/loft.ts'

const l=(z,scale,x=0,y=0)=>({z,scale,x,y})
const shape=(profile,layers,unitsPerWorld=10000)=>({version:1,unitsPerWorld,profile,layers})
// Stylized architectural pillar, bent organic horn, and concave extrusion.
export const fixtures={
  column:shape([[-1,-1],[1,-1],[1,1],[-1,1]],[l(0,6500),l(900,6500),l(1600,4500),l(16000,4500),l(17000,6000),l(18000,6000)]),
  horn:shape(radialProfile(1000,8),Array.from({length:12},(_,i)=>l(i*1800,Math.max(1,12-i),i*i*130,-i*i*25))),
  concave:shape([[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]],[l(0,2500),l(15000,2500),l(16000,2200)])
}
export function campaign(){
  return Array.from({length:96},(_,i)=>{
    const profile=radialProfile(10000,4+i%9)
    return shape(profile,Array.from({length:8+i%13},(_,j)=>l(j*500,2+(j+i)%13,j*j*(i%7),-j*(i%11))),100000)
  })
}
