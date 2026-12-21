import {clamp,mix,wrap} from './math.js'

// SI point mass. q is dynamic pressure times wing area divided by mass.
// thrust is full-power acceleration in m/s², roll is the rate limit in deg/s.
export const gravity=9.81, rad=Math.PI/180
export const kits=[
  {name:'Interceptor',span:12.78,q:.0067,max:1.38,cd:.28,k:.095,thrust:14,roll:92,run:69,maxG:5,minG:-2.7,bank:58,flap:.31},
  {name:'Agility',span:15,q:.008,max:1.65,cd:.30,k:.09,thrust:13,roll:156,run:54,maxG:6,minG:-3.6,bank:65,flap:.43},
  {name:'STOL',span:16.8,q:.0095,max:1.95,cd:.36,k:.085,thrust:12.3,roll:112,run:43,maxG:3.6,minG:-1.8,bank:54,flap:.70}
]
export const critical=16*rad
export const maxCL=(kit,flaps)=>kit.max+(flaps?kit.flap:0)
export const stallSpeed=(kit,flaps=false)=>Math.sqrt(gravity/(kit.q*maxCL(kit,flaps)))
export const rotateSpeed=p=>Math.ceil(1.22*stallSpeed(p.kit,p.flaps))
export const zeroLift=flaps=>(flaps?-6:-3)*rad
export function liftCoefficient(alpha,kit,flaps=false) {
  const a0=zeroLift(flaps),t=(alpha-a0)/(critical-a0)
  const peak=maxCL(kit,flaps)
  // Attached flow followed by rapid separation over about six degrees.
  return peak*(t>1 ? .34+.66*Math.exp(-5*(t-1)) : Math.max(-.8,t))
}
export function forces(kit,speed,alpha,beta,height,flaps=false,brake=false,gear=false) {
  const q=kit.q*speed*speed
  const groundEffect=clamp(1-height/kit.span)**2
  const cl=liftCoefficient(alpha,kit,flaps)*Math.cos(beta)**2
  const induced=kit.k*cl*cl*(1-.54*groundEffect)
  const cd=kit.cd+induced+1.2*Math.sin(beta)**2+.95*Math.max(0,alpha-critical)
    +(flaps?.108:0)+(brake?.56:0)+(gear?.073:0)
  return {cl,cd,lift:q*cl*(1+.16*groundEffect),drag:q*cd}
}
export function topSpeed(kit) {
  // Solve thrust = q * CD0 + k * weight² / q in level clean flight.
  const q=(kit.thrust+Math.sqrt(kit.thrust**2-4*kit.cd*kit.k*gravity**2))/(2*kit.cd)
  return Math.sqrt(q/kit.q)
}
export const thrust=p=>p.kit.thrust*p.throttle**1.65*(p.burning?1.10:1)
export function windAt(mission,t) {
  const [steady,gust]=mission.wind
  // Incommensurate oscillations give repeatable gusts and short vertical bumps.
  return {
    x:steady+gust*(Math.sin(t*.71)+.38*Math.sin(t*2.31)+.09*Math.sin(t*11.7)),
    z:gust*(.54*Math.sin(t*.45)+.21*Math.sin(t*3.17)),
    y:gust*(.21*Math.sin(t*1.91)+.12*Math.sin(t*7.31)+.055*Math.sin(t*15.5))
  }
}

export function fly(p,controls,dt,height,demand) {
  const {kit,speed:v,flaps}=p
  const wind=windAt(p.mission,p.elapsed)
  // Resolve changes in wind against the previous air velocity. Steady wind
  // advects the whole trajectory, whereas gusts also perturb alpha and beta.
  const dx=p.wind.x-wind.x,dz=p.wind.z-wind.z
  const sin=Math.sin(p.track),cos=Math.cos(p.track)
  const horizontal=v*Math.cos(p.gamma)+dx*sin+dz*cos
  const vertical=v*Math.sin(p.gamma)+p.wind.y-wind.y
  const slip=Math.atan2(dx*cos-dz*sin,horizontal)
  p.track=wrap(p.track+slip)
  const gamma=Math.atan2(vertical,horizontal)
  const speed=Math.hypot(horizontal,vertical)
  p.wind=wind
  p.beta=wrap(p.track-p.yaw)
  const rock=p.stalled?.26*Math.sin(p.elapsed*9):0
  const targetBank=controls.bank*kit.bank*rad+rock
  const rate=kit.roll*rad
  p.bank+=dt*clamp((targetBank-p.bank)*(kit===kits[2]?5:6),-rate,rate)
  const q=kit.q*speed*speed
  const limit=maxCL(kit,flaps)
  // Fly-by-wire trim requests normal acceleration to follow a flight path.
  // At low dynamic pressure even level flight can exceed critical AoA.
  const required=(gravity*Math.cos(gamma)+2.6*speed*(demand-gamma))/Math.cos(p.bank)
  // Limit commanded load as airspeed builds. STOL trades snap response
  // for finer pitch control, especially when the pilot taps a key.
  const normal=clamp(required,kit.minG*gravity,kit.maxG*gravity)
  const stall=stallSpeed(kit,flaps)
  // Keep a small AoA margin in gusts during high-speed pull-ups.
  const ceiling=speed<stall*1.03?1.45:1-.015*Math.min(1,p.mission.wind[1])
  const fraction=clamp(normal/(q*limit),-.72,ceiling)
  const a0=zeroLift(flaps)
  let command=mix(a0,critical,fraction)
  if(p.stalled) {
    // Unload without forcing negative lift. Lowering the nose permits
    // reattachment before the wing can support full level-flight weight.
    command=controls.pitch<0 ? .045 : .075
    p.shake=.74
  }
  const alpha=p.aoa+p.gamma-gamma
  p.aoa=mix(alpha,command,1-Math.exp(-dt*11))
  if(p.aoa>critical+.009) p.stalled=true
  if(p.stalled&&p.aoa<.105&&speed>stall*(controls.pitch<0?.94:1.04)) p.stalled=false
  p.brake=!!controls.brake
  const f=forces(kit,speed,p.aoa,p.beta,height,flaps,p.brake,p.gear)
  p.cl=f.cl
  p.cd=f.cd
  p.g=f.lift/gravity
  p.stress=mix(p.stress,clamp((p.g-3)/2.8)-clamp((-p.g-1)/2),1-Math.exp(-dt*5.5))
  p.speed=clamp(speed+dt*(thrust(p)-f.drag-gravity*Math.sin(gamma)),8,130)
  p.gamma=clamp(gamma+dt*(f.lift*Math.cos(p.bank)-gravity*Math.cos(gamma))/speed,-1.25,1.18)
  p.pitch=p.gamma+p.aoa-.065
  const turn=(f.lift*Math.sin(p.bank)-q*.65*p.beta)/Math.max(8,horizontal)
  p.track=wrap(p.track+dt*turn)
  // Fin stability weathervanes the nose into the relative airflow.
  p.yaw=wrap(p.yaw+dt*(turn*.73+p.beta*3.8))
  const forward=p.speed*Math.cos(p.gamma)
  p.vx=forward*Math.sin(p.track)+wind.x
  p.vz=forward*Math.cos(p.track)+wind.z
  p.vy=p.speed*Math.sin(p.gamma)+wind.y
  p.x+=p.vx*dt
  p.z+=p.vz*dt
  p.y+=p.vy*dt
  p.distance+=Math.hypot(p.vx,p.vz)*dt
  p.peak=Math.max(p.peak,p.g)
}
