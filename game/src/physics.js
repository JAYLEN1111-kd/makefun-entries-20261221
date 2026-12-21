import {clamp,mix,wrap} from './math.js'
import {ground,strips,length} from './terrain.js'
import {fly,kits,rotateSpeed,stallSpeed,thrust,windAt} from './aero.js'

export const radius=43,lowLimit=45
export const gates=[
  [0,106,80],[0,106,530],[-96,125,980],[-62,159,1430],
  [125,175,1890],[286,143,2330],[235,105,2770],[64,105,3200],
  [-95,132,3610],[-52,96,3980],[0,65,4340]
]
const canyon=[[0,57,80],[-78,61,510],[-165,67,935],[-60,56,1370],[124,48,1810],
  [280,36,2250],[308,46,2680],[177,46,3100],[-5,77,3530],[-66,60,3960],[0,55,4340]]
const cross=[[0,105,120],[42,120,720],[-46,111,1320],[0,148,1920],[92,120,2520],
  [0,96,3120],[-67,115,3720],[0,68,4330]]
export const missions=[
  {id:'race',name:'Ring Race',course:gates,time:105,wind:[0,.26],hint:'Fly 11 rings and land on runway 36'},
  {id:'canyon',name:'Canyon Run',course:canyon,time:105,wind:[1,.55],hint:'11 gates and land / Fly low for a bonus'},
  {id:'precision',name:'Precision Landing',course:[],time:85,wind:[.6,.37],hint:'Touch down on green and stop on deck'},
  {id:'free',name:'Free Flight',course:[],time:Infinity,wind:[2,.89],hint:'Explore the valley / E ends your flight'},
  {id:'cross',name:'Crosswind Challenge',course:cross,time:120,wind:[9,3.2],hint:'Track 8 rings in gusts and land on 36'}
]
export const deck={x:210,y:6,start:1980,end:2300,half:21,aim:2070}
const wheels=17.5
export const runway=[0,wheels,strips[1]+320]
export const destination=p=>p.id==='precision'?[deck.x,deck.y+1.5,deck.aim]:runway
export const onFinal=p=>p.id!=='free'&&p.rings===p.course.length
export const target=p=>p.course[p.rings]||destination(p)
export function surface(p) {
  if(p.id==='precision'&&Math.abs(p.x-deck.x)<=deck.half&&p.z>=deck.start&&p.z<=deck.end) return deck.y
  return Math.max(0,ground(p.x,p.z))
}
export const altitude=p=>p.y-surface(p)
export const bonusHeight=(x,z)=>Math.max(0,ground(x,z))+1.5+lowLimit
export const bearing=p=>wrap(Math.atan2(target(p)[0]-p.x,target(p)[2]-p.z)-p.yaw)
export const speed=p=>Math.round(p.speed*3.6)
export const approachSpeed=p=>Math.round(1.32*stallSpeed(p.kit,p.flaps))
export function approachPower(p) {
  const v=approachSpeed(p),q=p.kit.q*v*v
  const drag=q*(p.kit.cd+.073+(p.flaps?.108:0))+p.kit.k*9.81**2/q
  return Math.round(100*((drag-.55)/p.kit.thrust)**(1/1.65))
}
export function newFlight(id='race',kit=kits[0]) {
  const mission=missions.find(m=>m.id===id)
  const p={
    mission,id,kit,course:mission.course,phase:'takeoff',x:0,y:wheels,z:strips[0]+14,
    yaw:0,track:0,pitch:0,gamma:0,bank:0,vy:0,vx:0,vz:0,speed:0,throttle:0,
    burning:false,heat:0,cooling:false,dry:false,
    strip:0,shake:0,grade:'',landingPoints:0,timePoints:0,goAround:false,lastThrottle:0,gear:true,
    score:0,rings:0,time:mission.time,elapsed:0,stalled:false,flash:0,note:'',
    mode:'fly',reason:'',missed:false,assist:false,wind:windAt(mission,0),
    aoa:0,beta:0,g:1,cl:0,cd:0,stress:0,flaps:false,brake:false,peak:1,
    distance:0,crashes:0,low:0,deviation:0,tracked:0,stop:0
  }
  if(id==='precision') approach(p)
  if(id==='free') soar(p)
  return p
}
// Clear transient motion and instrument readings when repositioning.
function resetMotion(p) {
  Object.assign(p,{vx:0,vz:0,beta:0,cl:0,cd:0,g:1,shake:0,stress:0,bank:0,track:0,yaw:0,
    burning:false,dry:false,assist:false,goAround:false,stalled:false,missed:false,brake:false})
}
function soar(p) {
  resetMotion(p)
  Object.assign(p,{phase:'air',x:0,y:168,z:100,speed:56,throttle:.78,gear:false,
    pitch:0,gamma:0,vy:0,aoa:.055,flaps:false})
}
function approach(p) {
  resetMotion(p)
  const [x,y,z]=destination(p)
  const deckRun=p.id==='precision'
  p.flaps=deckRun
  p.throttle=approachPower(p)/100
  Object.assign(p,{phase:'air',gear:true,x:x+(deckRun?12:0),y:y+65,z:z-760,
    speed:approachSpeed(p)+4,gamma:-.075,aoa:.105,pitch:-.035,
    vy:-2.6,lastThrottle:p.throttle})
}
function message(p,note) {
  p.note=note
  p.flash=1.8
}
function end(p,reason,success=false) {
  if(p.id==='free'&&!success) {
    p.crashes++
    soar(p)
    return message(p,'RESPAWN   /   '+reason)
  }
  p.mode=success?'won':'lost'
  p.reason=reason
  p.flash=0
}
export function finishFree(p) {
  if(p.id==='free') end(p,'Flight log',true)
}
export function retryGate(p) {
  if(p.phase!=='air'||p.id==='free') return
  if(onFinal(p)) approach(p)
  else {
    const [x,y,z]=target(p)
    const prev=p.course[p.rings-1]||[0,y,-280]
    const t=p.rings?.28:0
    soar(p)
    p.x=mix(prev[0],x,t)
    p.y=mix(prev[1],y,t)
    p.z=mix(prev[2],z,t)
    p.track=p.yaw=Math.atan2(x-p.x,z-p.z)-Math.asin(p.wind.x/p.speed)
    p.flaps=false
  }
  p.time=Math.max(0,p.time-5)
  message(p,'RETRY   -5 SEC')
}
export function trackError(p) {
  const [x,,z]=target(p),[a,,b]=p.course[p.rings-1]||[0,0,-280]
  return p.x-mix(a,x,clamp((p.z-b)/(z-b)))
}
export const averageError=p=>p.deviation/Math.max(.001,p.tracked)
function passGate(p,last,dt) {
  if(p.id==='cross') {
    p.deviation+=Math.abs(trackError(p))*dt
    p.tracked+=dt
  }
  const [x,y,z]=target(p)
  if(last.z>z||p.z<z||last.z===p.z) return
  const t=(z-last.z)/(p.z-last.z)
  const dx=mix(last.x,p.x,t)-x,dy=mix(last.y,p.y,t)-y
  const error=Math.hypot(dx,dy)
  const low=p.id==='canyon'
  if(low?Math.abs(dx)<=48&&Math.abs(dy)<=26:error<=radius) {
    let bonus=error<radius*.35?750:500
    let name=bonus===750?'PERFECT':'RING'
    if(low) {
      // Score at the interpolated plane crossing, even on a steep descent.
      const below=y+dy<=bonusHeight(x+dx,z)
      if(below) p.low++
      bonus=below?900:400
      name=below?'LOW PASS':'GATE'
    }
    p.score+=bonus
    p.rings++
    p.time+=4
    p.missed=false
    message(p,name+'  +'+bonus+'   +4 SEC')
  } else p.missed=true
}

function touchdown(p,last) {
  const precision=p.id==='precision'
  const strip=strips.findIndex(start=>p.z>=start&&p.z<start+length)
  if(precision?surface(p)!==deck.y:strip<0||Math.abs(p.x)>28) return end(p,precision?'Missed deck':'Off runway')
  if(precision&&last.y<deck.y+1.5) return end(p,'Hit deck edge')
  if(!onFinal(p)&&p.id!=='free') return end(p,'Course incomplete')
  if(!precision&&p.id!=='free'&&strip!==1) return end(p,'Wrong runway')
  if(p.speed>50) return end(p,'Approach too fast')
  if(p.stalled||p.speed<stallSpeed(p.kit,p.flaps)*.93) return end(p,'Stalled on approach')
  if(p.vy < -8) return end(p,'Excessive sink rate')
  const heading=Math.abs(Math.atan2(p.vx,p.vz))
  if(Math.abs(p.bank)>.33||heading>.34||Math.abs(p.yaw)>.56) return end(p,'Wings or heading off level')
  const offset=Math.abs(p.x-(precision?deck.x:0))
  const smooth=p.vy>=-4.5&&Math.abs(p.bank)<.18&&heading<.19&&offset<17
  p.grade=smooth?'Smooth':'Hard'
  p.touch={z:p.z,sink:-p.vy,heading,offset,speed:p.speed}
  p.landingPoints=smooth?2000:0
  p.shake=smooth?.15:.95
  p.strip=strip
  p.burning=p.dry=false
  p.phase='rollout'
  p.assist=p.goAround=p.missed=false
  p.y=precision?deck.y+1.5:wheels
  p.yaw=Math.atan2(p.vx,p.vz)
  p.bank=p.pitch=p.vy=p.throttle=p.aoa=p.beta=p.stress=0
  p.g=1
}
function complete(p) {
  if(p.id==='free') {
    p.cl=p.cd=p.stop=0
    p.phase='takeoff'
    return message(p,'STOPPED   /   W TO DEPART')
  }
  p.timePoints=25*Math.floor(p.time)
  if(p.id==='precision') {
    const {z,sink,heading,offset}=p.touch
    const points=(max,t)=>Math.round(max*clamp(1-t))
    p.breakdown=[
      ['Zone   '+Math.round(z-deck.aim)+' M',points(3000,Math.abs(z-deck.aim)/90)],
      ['Sink   '+sink.toFixed(1)+' M/S',points(2000,sink/8)],
      ['Line   '+offset.toFixed(1)+' M',points(2000,offset/24+heading/.42)],
      ['Stop   '+Math.round(p.stop)+' M',points(2000,p.stop/205)]
    ]
    p.landingPoints=p.breakdown.reduce((s,row)=>s+row[1],0)
  }
  if(p.id==='cross') {
    p.trackPoints=Math.round(4000*clamp(1-averageError(p)/48))
    p.score+=p.trackPoints
  }
  p.score+=p.landingPoints+p.timePoints
  end(p,p.id==='precision'?'Deck secured':'Runway 36',true)
}
function groundRoll(p,controls,dt) {
  const departing=p.phase==='takeoff'
  p.brake=!!controls.brake||controls.power<0
  if(departing) {
    const v=rotateSpeed(p)
    const acceleration=thrust(p)-1-p.kit.q*(p.kit.cd+.038+(p.flaps?.06:0))*p.speed**2
    p.speed=Math.max(0,p.speed+dt*(p.brake?-12:acceleration))
    const early=controls.pitch>0&&p.speed<v
    if(early&&!p.stalled) p.pitch=.07*p.speed/v
    p.stalled=early
    p.pitch=mix(p.pitch,!early&&controls.pitch>0?.22*controls.pitch:0,1-Math.exp(-dt*6))
  } else {
    p.throttle=0
    p.speed=Math.max(0,p.speed-dt*(p.brake?(p.kit===kits[2]?15:12):3.1))
    p.yaw*=Math.exp(-dt*2)
    p.x+=Math.sin(p.yaw)*p.speed*dt
  }
  p.z+=Math.cos(p.yaw)*p.speed*dt
  const precision=p.id==='precision'
  if(precision?p.z>=deck.end||Math.abs(p.x-deck.x)>deck.half:
    p.z>=strips[p.strip]+length||Math.abs(p.x)>28) return end(p,'Runway overrun')
  if(departing&&p.speed>=rotateSpeed(p)&&p.pitch>.045&&controls.pitch>0) {
    p.phase='air'
    p.gamma=.05
    p.aoa=.17
    p.track=p.yaw
    p.vy=p.speed*Math.sin(p.gamma)
    message(p,'LIFTOFF   /   CLIMB')
  } else if(!departing) {
    p.stop=p.z-p.touch.z
    if(!p.speed) complete(p)
  }
}
// Shift can hold full dry thrust. Moving the lever back re-arms auto ignition.
export function toggleBurner(p) {
  if(p.mode!=='fly'||p.phase==='rollout') return
  p.dry=p.throttle===1&&!p.dry
  p.throttle=1
  burner(p,0)
}
function burner(p,dt) {
  if(p.throttle<1) p.dry=false
  const requested=p.throttle===1&&!p.dry&&p.phase!=='rollout'
  const heatRate=requested&&!p.cooling?1/8:-.1
  p.heat=clamp(p.heat+dt*heatRate)
  if(p.heat>=1-1e-10) {
    p.heat=1
    p.cooling=true
  } else if(p.heat<=.3+1e-10) p.cooling=false
  p.burning=requested&&!p.cooling
}
export function step(p,controls,dt) {
  if(p.mode!=='fly') return
  p.throttle=clamp(p.throttle+dt*controls.power*.36)
  if(p.phase==='takeoff'&&!p.speed&&!p.throttle&&!p.elapsed) return
  burner(p,dt)
  p.elapsed+=dt
  p.time=Math.max(0,p.time-dt)
  p.flash=Math.max(0,p.flash-dt)
  p.shake=Math.max(0,p.shake-dt*1.5)
  if(p.time<=0) return end(p,'Time expired')
  if(p.phase!=='air') {
    p.wind=windAt(p.mission,p.elapsed)
    return groundRoll(p,controls,dt)
  }
  const last={x:p.x,y:p.y,z:p.z}
  const landing=onFinal(p)
  if(landing&&p.throttle>=.72&&p.throttle>p.lastThrottle) p.goAround=true
  p.lastThrottle=p.throttle
  if(p.throttle<.63||!landing) p.goAround=false
  const [x,y,z]=destination(p)
  p.assist=landing&&!controls.pitch&&!p.goAround&&Math.abs(p.x-x)<112&&Math.abs(p.yaw)<.56
  let demand=controls.pitch*.415
  if(p.assist) {
    const flare=p.y-y<4
    const glide=Math.atan2(y-.7-p.y,Math.max(14,z-p.z))
    demand=clamp(glide,flare?-.055:-.145,-.032)
  } else if(p.goAround&&!controls.pitch) demand=.19
  fly(p,controls,dt,Math.max(0,altitude(p)-1.5),demand)
  if(!landing&&p.id!=='free') passGate(p,last,dt)
  if(landing) p.missed=p.z>(p.id==='precision'?deck.end:strips[1]+length)
  const agl=altitude(p)
  if(p.gear&&agl>25&&!landing) {
    p.gear=false
    message(p,'GEAR UP')
  } else if(landing||agl<10) p.gear=true
  if(agl<=1.5) touchdown(p,last)
  else if(p.id==='free') {
    // Turn back at the edge of the landscape without ending a sightseeing flight.
    if(Math.abs(p.x)>1230||p.z< -660||p.z>5610) {
      p.track=p.yaw=Math.atan2(-p.x,2200-p.z)
      p.x=clamp(p.x,-1225,1225)
      p.z=clamp(p.z,-650,5600)
      message(p,'RETURNING TO VALLEY')
    }
  } else if(Math.abs(p.x)>1280||p.z< -700||p.z>5700||p.y>820) end(p,'Outside course')
}

export function update(p,controls,seconds) {
  const n=Math.ceil(seconds*90)
  for(let i=0;i<n;i++) step(p,controls,seconds/n)
}
