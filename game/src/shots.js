import {newFlight} from './physics.js'
import {kits,windAt,forces} from './aero.js'

const poses={
  runway:{x:6,y:46,z:4470,yaw:-.019,bank:-.088,pitch:-.061,vy:-2.9,rings:11,assist:true,time:25,elapsed:109,score:7750,speed:43,throttle:.46},
  rings:{x:-52,y:111,z:-145,yaw:.085,bank:.33,pitch:.031,gear:false,speed:71,vy:2.2,throttle:1,elapsed:10,time:95},
  valley:{phase:'takeoff',z:-369,speed:41,throttle:1,elapsed:6,time:99},
  deck:{id:'precision',kit:kits[2],x:213,y:28,z:1820,yaw:-.028,bank:-.055,assist:true,time:68,elapsed:17,speed:30,vy:-2.6,pitch:-.062,flaps:true},
  canyon:{id:'canyon',kit:kits[1],x:48,y:61,z:1610,yaw:.27,bank:.36,pitch:-.035,gear:false,rings:4,score:2600,low:2,speed:63,vy:-2,throttle:.9,elapsed:39,time:82},
  burner:{id:'free',x:185,y:172,z:1985,yaw:-.46,bank:-.48,pitch:.12,gear:false,speed:85,vy:4,throttle:1,elapsed:24,aoa:.139,distance:1530,close:true,heat:.68},
  airflow:{id:'free',kit:kits[1],x:185,y:172,z:1985,yaw:-.46,bank:-.73,pitch:.12,gear:false,speed:66,vy:4,throttle:1,elapsed:24,aoa:.139,distance:1530},
  title:{x:59,y:141,z:-315,yaw:.006,pitch:.054,bank:-.32,mode:'title',gear:false,speed:74,throttle:1}
}
export const hasShot=name=>Object.hasOwn(poses,name)||name==='select'
export function pose(name,id='race',kit=kits[0]) {
  const values=poses[name==='select'?'title':name]
  const p=Object.assign(newFlight(values.id||id,values.kit||kit),{phase:'air'},values)
  p.burning=p.throttle===1
  if(p.burning&&!p.heat) p.heat=.4
  p.track=p.yaw
  p.wind=windAt(p.mission,p.elapsed)
  p.gamma=Math.asin(p.vy/p.speed)
  p.vz=Math.cos(p.track)*p.speed+p.wind.z
  p.vx=Math.sin(p.track)*p.speed+p.wind.x
  p.aoa=values.aoa??(p.pitch-p.gamma+.065)
  const f=forces(p.kit,p.speed,p.aoa,0,p.y,p.flaps,false,p.gear)
  p.g=f.lift/9.81
  p.cl=f.cl
  p.cd=f.cd
  return p
}
