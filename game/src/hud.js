import {clamp,TAU} from './math.js'
import {controlsFor} from './device.js'
import {label} from './lettering.js'
import {altitude,bearing,missions,onFinal,destination,radius,speed,target,approachSpeed,
  approachPower,trackError,averageError,deck,lowLimit} from './physics.js'
import {kits,topSpeed,stallSpeed,rotateSpeed,rad,critical} from './aero.js'

const white=0xfffef4, sky=0xb7d5e5, mint=0x61ffd6, gold=0xffcd32, ink=0x06162c, red=0xff5835
const pad=(n,k=2)=>String(n).padStart(k,'0')
const headings=['N','NE','E','SE','S','SW','W','NW']

export function layout(width,height) {
  const scale=Math.min(width/1024,height/700)
  return {s:scale,w:width/scale,h:height/scale}
}

// All overlays use one coordinate system, including the mouse hit areas.
function instruments(r) {
  const v=r.view
  const unit=v?.compact?r.width/v.width:1
  const {s,w,h}=v?.compact?{s:unit*v.scale,w:v.w,h:v.h}:layout(r.width,r.height)
  const ox=v?.compact?v.left*unit:0,oy=v?.compact?v.top*unit:0
  function text(str,x,y,size,c=white,align='left',weight=1.55,slant=0,spacing=1) {
    label(r,str,ox+x*s,oy+y*s,size*s,c,align,weight,slant,spacing)
  }
  const poly=(p,c,a)=>r.poly(p.map(([x,y])=>[ox+x*s,oy+y*s]),c,a)
  const rect=(x,y,u,v,c,a)=>r.rect(ox+x*s,oy+y*s,u*s,v*s,c,a)
  const line=(x,y,u,v,d,c,a)=>r.line(ox+x*s,oy+y*s,ox+u*s,oy+v*s,d*s,c,a)
  const disc=(x,y,d,c,a)=>r.disc(ox+x*s,oy+y*s,d*s,c,a)
  function plate(x,y,u,v,c=ink,a=.84,cut=9) {
    poly([[x+cut,y],[x+u,y],[x+u,y+v-cut],[x+u-cut,y+v],[x,y+v],[x,y+cut]],c,a)
  }
  function arc(x,y,d,start,end,width,c,a=1) {
    const n=Math.ceil((end-start)*d/(r.live?8:4))
    const point=(i,offset)=>[x+(d+offset)*Math.cos(i),y+(d+offset)*Math.sin(i)]
    for(let i=0;i<n;i++) {
      const t=start+(end-start)*i/n,b=t+(end-start)/n
      poly([point(t,width/2),point(b,width/2),point(b,-width/2),point(t,-width/2)],c,a)
    }
  }
  return {s,w,h,ox,oy,text,rect,poly,disc,line,plate,arc}
}

function racePanel(ui,p) {
  const {w,text,plate,rect,arc,line,poly}=ui
  const free=p.id==='free'
  plate(24,23,292,76)
  rect(24,35,3,49,gold)
  text(p.mission.name,41,43,p.id==='cross'?13:p.id==='precision'?14:15,gold,'left',1.95,.1)
  const label=free?(p.distance/1000).toFixed(2)+' KM':p.id==='precision'?
    (p.phase==='rollout'?Math.round(deck.end-p.z)+' M LEFT':'DECK 01'):
    (p.id==='canyon'?'GATES ':'RINGS ')+pad(p.rings)+'/'+pad(p.course.length)
  text(label,41,75,15,white,'left',1.9)
  text(free?p.kit.name:pad(p.score,5),299,74,free?13:21,mint,'right',1.92,.08)
  if(!free) text('SCORE',299,43,12,sky,'right')
  plate(w-223,23,146,61)
  if(free) {
    text('E   /   END LOG',w-150,53,13,mint,'center')
  } else {
    const tint=p.time<12?red:mint
    arc(w-197,54,10,0,TAU,2.4,tint)
    line(w-197,54,w-197,47,2,tint)
    line(w-197,54,w-192,56,2,tint)
    rect(w-201,39,8,2.5,tint)
    const seconds=p.mode==='won'?Math.floor(p.time):Math.ceil(p.time)
    text(pad(Math.floor(seconds/60))+':'+pad(seconds%60),w-175,55,23,p.time<12?red:white,'left',2,.08)
  }
  const error=p.id==='cross'?Math.round(trackError(p)):0
  const detail=p.id==='cross'?(onFinal(p)?'AVG ERROR  '+averageError(p).toFixed(1)+' M':
    error?Math.abs(error)+' M '+(error>0?'RIGHT':'LEFT')+' OF TRACK':'ON TRACK'):
    p.id==='canyon'?'LOW  '+p.low+'/11    BONUS  '+lowLimit+' M AGL':
    free?'CL '+p.cl.toFixed(2)+'   CD '+p.cd.toFixed(2)+'   BETA '+(p.beta/rad).toFixed(1)+'°':''
  if(detail) {
    plate(24,104,292,28,ink,.79)
    const outside=Math.abs(error)>24&&!onFinal(p)||p.id==='canyon'&&altitude(p)-1.5>lowLimit&&!onFinal(p)
    text(detail,39,118,free?12.5:p.id==='canyon'?13:14,outside?gold:mint)
  }
  plate(w-68,23,45,61)
  if(p.mode==='pause') poly([[w-52,44],[w-52,64],[w-37,54]],white)
  else for(const x of [w-53,w-43]) rect(x,45,5,18,white)
}
function compass(ui,p) {
  const {w,text,plate,rect,poly}=ui, x=w/2
  const degrees=(p.yaw*360/TAU+360)%360
  plate(x-176,23,352,43,ink,.63)
  for(let j=Math.ceil((degrees-38)/5);j<=(degrees+38)/5;j++) {
    const u=x+(j*5-degrees)*4.35
    if(Math.abs(u-x)<62) continue
    const major=j%3===0
    rect(u,30,major?2:1,major?10:6,white,major?1:.72)
    if(major) text(j%9?pad((j*5+360)%360,3):headings[(j/9+8)%8],u,53,10.5,white,'center')
  }
  plate(x-48,19,96,51,ink,1,6)
  text('HDG',x-38,45,10,mint)
  text(pad(Math.round(degrees)%360,3),x+13,45,19,white,'center',1.94)
  rect(x-41,66,82,2,mint)
  if(p.id==='free') return
  const offset=bearing(p)*180/Math.PI
  const b=x+clamp(offset*4.35,-165,165)
  if(Math.abs(offset)<38) poly([[b-7,76],[b,67],[b+7,76]],gold)
  else {
    const side=Math.sign(offset)
    poly([[b,56],[b+side*14,45],[b,34]],gold)
  }
}

function heatGauge({plate,text,rect},p,x,y,width=118) {
  const color=p.cooling||p.heat>.85?red:p.burning?gold:mint
  plate(x,y,width,35,ink,.86,6)
  text(p.cooling?'COOL':p.burning?'AB HEAT':p.dry?'DRY':'HEAT',x+9,y+12,11,color,'left',1.85)
  text(Math.round(p.heat*100)+'%',x+width-9,y+12,11,white,'right')
  rect(x+9,y+22,width-18,6,0x496071)
  rect(x+9,y+22,(width-18)*p.heat,6,color)
  rect(x+9+(width-18)*.3,y+21,1,8,white,.75)
}

function gauge(ui,p,left) {
  const {w,h,text,disc,arc,rect,line,poly,plate}=ui
  const x=left?102:w-102,y=h-106
  const value=left?speed(p):Math.max(0,Math.round(altitude(p)-1.5))
  const color=left?gold:mint
  const start=TAU*.375,end=TAU*1.125
  const t=start+clamp(value/(left?320:360))*(end-start)
  for(let i=4;i>=1;i--) arc(x,y,77+i,0,TAU,2,color,.042*(5-i))
  disc(x,y,77,ink,.87)
  arc(x,y,76,0,TAU,1.6,sky,.68)
  arc(x,y,73,3.4,5.8,1.4,white,.54)
  for(let i=1;i<4;i++) arc(x,y,66,start,t,5+i*3,color,.085)
  arc(x,y,66,start,end,5,sky,.29)
  arc(x,y,66,start,t,5,color)
  if(left) arc(x,y,66,start,start+stallSpeed(p.kit,p.flaps)*3.6/320*(end-start),5,red)
  for(let i=0;i<=32;i++) {
    const a=start+(end-start)*i/32, u=Math.cos(a),v=Math.sin(a), d=i%4?56:52
    line(x+u*d,y+v*d,x+u*60,y+v*60,i%4?1:2,white)
  }
  if(left&&p.phase==='takeoff') {
    const rotate=start+rotateSpeed(p)*3.6/320*(end-start)
    arc(x,y,66,rotate-.03,rotate+.03,12,mint)
  }
  const point=(a,d)=>[x+d*Math.cos(a),y+d*Math.sin(a)]
  poly([point(t,57),point(t-.073,73),point(t+.073,73)],white)
  text(left?'SPD':'ALT',x,y-29,13,color,'center',1.85,.05,1.2)
  text(value,x,y+2,32,white,'center',2.17,.13)
  text(left?'KM/H':'M AGL',x,y+31,11,sky,'center',1.54,0,1.08)
  const u=left?x+82:x-200
  if(left) heatGauge(ui,p,u,y-31)
  plate(u,y+10,118,49,ink,.84,6)
  text(left?'THR':'V/S',u+12,y+26,11,color,'left',1.8)
  text(left?Math.round(p.throttle*100)+'%':(p.vy>0?'+':'')+Math.round(p.vy)+' M/S',u+106,y+26,12,white,'right',1.65)
  for(let i=0;i<16;i++) {
    const active=left?i<p.throttle*16:Math.abs(i-7.5)<=Math.abs(p.vy*.34)+.5&&(i<8)===(p.vy<0)
    rect(u+12+i*6,y+38,4.3,10,active?color:0x496071)
  }
}

function cue(p,touch=false) {
  const land=onFinal(p),free=p.id==='free',runway=destination(p)
  const takeoff=p.phase==='takeoff',rollout=p.phase==='rollout'
  let msg='',color=gold
  const vr=Math.ceil(rotateSpeed(p)*3.6)+' KM/H'
  const ref=Math.round(approachSpeed(p)*3.6)
  const setting=approachPower(p)
  if(takeoff) {
    if(p.speed>=rotateSpeed(p)) {msg='ROTATE   /   HOLD UP TO CLIMB';color=mint}
    else if(p.stalled) msg='EARLY   /   WAIT FOR '+vr
    else msg=p.throttle<.9?'HOLD W   /   FULL THROTTLE':'TAKEOFF   /   ROTATE AT '+vr
  } else if(rollout) {
    msg=p.grade+' LANDING   /   B OR S TO BRAKE'
    if(p.grade==='Smooth') color=mint
  } else if(p.stalled) {msg='STALL   /   DOWN + W TO RECOVER';color=red}
  else if(p.speed<stallSpeed(p.kit,p.flaps)*1.12) msg='LOW SPEED   /   W TO ADD POWER'
  else if(p.goAround) msg='GO AROUND   /   C FOR RETRY'
  else if(p.missed) msg='MISSED   /   C TO RETRY   -5 SEC'
  else if(p.flaps&&speed(p)>185) {msg='FLAP LIMIT   /   F TO RETRACT';color=red}
  else if(p.gear&&speed(p)>225) {msg='GEAR LIMIT   /   S + B SLOW DOWN';color=red}
  else if(land) {
    if(Math.abs(p.throttle*100-setting)>6) msg=(p.throttle*100>setting?'S':'W')+'   /   SET '+setting+'% THR FOR '+ref+' KM/H'
    else if(speed(p)>ref+22) msg='B   /   SLOW TO '+ref+' KM/H'
    else if(speed(p)<ref-16) msg='W   /   TARGET '+ref+' KM/H'
    else if(Math.abs(p.x-runway[0])>9||Math.abs(Math.atan2(p.vx,p.vz))>.13||Math.abs(p.bank)>.18) msg='ALIGN   /   CENTER TRACK ON TARGET'
    else {
      color=mint
      msg=!p.assist?'RELEASE PITCH   /   AUTO GLIDE':
        altitude(p)<8?'FLARE   /   HOLD WINGS LEVEL':
        p.id==='precision'?'AUTO GLIDE   /   AIM FOR GREEN':'GEAR DOWN   /   GLIDE TO RUNWAY 36'
    }
  }
  else if(!free&&!p.rings&&p.gamma>.15&&p.y>target(p)[1]-20) msg='LEVEL OFF   /   RELEASE UP'
  else if(p.flash>0) {msg=p.note;color=mint}
  else if(p.id==='cross'&&!p.rings) msg='AIM WHITE MARKER INTO RING'
  else if(altitude(p)<24) {msg='PULL UP';color=red}
  else if(!free&&p.kit===kits[0]&&p.speed>67&&p.rings>0) msg='TIGHT TURNS   /   TRY 68% THR'
  if(touch) {
    msg=msg.replace('HOLD W   /   FULL THROTTLE','SLIDE THR TO 100%')
      .replace('HOLD UP TO CLIMB','STICK UP').replace('B OR S TO BRAKE','HOLD BRAKE')
      .replace('DOWN + W TO RECOVER','DIVE + FULL THR').replace('W TO ADD POWER','ADD POWER')
      .replace('C FOR RETRY','PAUSE TO RETRY').replace('C TO RETRY   -5 SEC','PAUSE TO RETRY')
      .replace('F TO RETRACT','TAP FLAPS').replace('S + B SLOW DOWN','BRAKE')
      .replace(/^[WS]   \/   SET /,'SET ').replace('B   /','BRAKE /').replace('W   /','POWER /')
  }
  return {msg,color}
}

function guidance(ui,r,p,muted) {
  const {s,w,h,text,plate,poly,arc,line,disc}=ui
  const land=onFinal(p),free=p.id==='free',runway=destination(p)
  const waypoint=land?runway:target(p)
  const [a,b,d]=r.cam.project(waypoint)
  const takeoff=p.phase==='takeoff',rollout=p.phase==='rollout'
  const x=a/s,y=b/s, size=land?15:radius*r.cam.f*d/s
  const dist=Math.round(Math.hypot(...waypoint.map((u,i)=>u-[p.x,p.y,p.z][i])))
  if(!free&&!takeoff&&!rollout&&!p.missed&&(!land||p.z<runway[2]-70)&&d>0&&x>62&&x<w-62&&y>0&&y<h-45&&size<215) {
    const v=Math.max(!land&&!p.rings&&!p.flash&&!p.stalled&&x>365&&x<w-270?97:150,y-size*1.14-25)
    plate(x-43,v-12,86,24,ink,.83,5)
    text(dist+' M',x,v,13,white,'center',1.72)
    poly([[x-6,v+15],[x+6,v+15],[x,v+22]],gold)
    if(land) arc(x,y,15,0,TAU,3,mint)
  } else if((d<0||x<50||x>w-50)&&!p.missed&&!rollout&&!land&&!free) {
    const right=bearing(p)>0,u=right?w-44:44,sign=right?1:-1
    disc(u,h*.45,24,ink,.85)
    poly([[u+sign*12,h*.45],[u-sign*6,h*.45-12],[u-sign*6,h*.45+12]],gold)
  }
  const path=r.cam.project([p.x+9*p.vx,p.y+9*p.vy,p.z+9*p.vz])
  if(!takeoff&&!rollout&&path[2]>0&&(p.vx||p.vz)) for(const [c,width] of [[ink,4],[white,1.7]]) {
    const u=path[0]/s,v=path[1]/s
    arc(u,v,6,0,TAU,width,c,.88)
    for(const side of [-1,1]) line(u+side*6,v,u+side*17,v,width,c,.88)
    line(u,v-6,u,v-12,width,c,.88)
  }
  const {msg,color}=cue(p)
  if(msg) {
    plate(w/2-187,89,374,36)
    text(msg,w/2,107,14,color,'center',1.75,.07)
  }
  const u=w/2,v=h-91
  plate(u-198,v-19,396,38,ink,.92)
  text('AOA '+(p.aoa/rad).toFixed(1)+'°',u-184,v,14,p.aoa>critical*.95?red:mint)
  text(p.g.toFixed(1)+' G',u-69,v,14,Math.abs(p.g)>3?gold:white)
  text('F '+(p.flaps?'DOWN':'UP'),u+10,v,14,p.flaps?gold:sky)
  text('B BRAKE',u+102,v,14,p.brake?gold:sky)
  plate(w-223,91,146,32)
  const windAngle=Math.atan2(p.wind.x,p.wind.z)-p.yaw
  const pt=(d,o=0)=>[w-202+d*Math.sin(windAngle)+o*Math.cos(windAngle),107-d*Math.cos(windAngle)+o*Math.sin(windAngle)]
  poly([pt(11),pt(-6,6),pt(-3),pt(-6,-6)],mint)
  text(Math.hypot(p.wind.x,p.wind.z).toFixed(1)+' M/S',w-132,107,13,white,'center')
  plate(w/2-171,h-60,342,34,ink,.77,6)
  text('H',w/2-147,h-43,13,gold)
  text('HELP',w/2-125,h-43,13)
  text('P',w/2-57,h-43,13,gold)
  text('PAUSE',w/2-35,h-43,13)
  text('M',w/2+46,h-43,13,gold)
  text(muted?'MUTED':'SOUND',w/2+68,h-43,13,muted?gold:white)
}

const menuOrigin=(w,h)=>[Math.max(32,w/2-566),h/2-350]
export function titleHit(w,h,x,y) {
  const [l,t]=menuOrigin(w,h)
  const row=Math.floor((y-t-143)/48),kit=Math.floor((y-t-522)/43)
  if(x>=l-4&&x<=l+358&&row>=0&&row<5) return 'Digit'+(row+1)
  if(x>=l&&x<=l+569&&kit>=0&&kit<3) return 'Digit'+(kit+6)
  if(x>=w-l-343&&x<w-l-179&&y>=t+621&&y<t+656) return 'fullscreen'
  if(x>=w-l-343&&x<=w-l&&y>=t+535&&y<t+613) return 'start'
  if(x>=w-l-170&&x<=w-l&&y>=t+621&&y<t+656) return 'help'
}
function title(ui,p,best) {
  const {w,h,plate,text,poly,rect}=ui
  const [l,t]=menuOrigin(w,h),right=w-l
  for(const [dy,c1,c2] of [[6,ink,ink],[0,white,gold]]) {
    text('ALPINE',l+4,t+63+dy,58,c1,'left',2.45,.22,1.13)
    text('RUSH',l+350,t+63+dy,58,c2,'left',2.45,.22,1.13)
  }
  for(let i=0;i<3;i++) {
    const x=l+588-i*4,y=t+40+i*17
    poly([[x,y],[x+57-i*12,y],[x+53-i*12,y+10],[x-4,y+10]],gold)
  }
  plate(l,t+112,354,274,ink,.89,14)
  text('SELECT MODE',l+18,t+130,14,mint,'left',1.75)
  text('UP / DOWN',l+334,t+130,13,sky,'right')
  missions.forEach((m,i)=>{
    const y=t+167+i*48,active=m===p.mission
    if(active) plate(l-4,y-21,362,42,gold,1,8)
    text(i+1,l+22,y,15,active?ink:gold)
    text(m.name,l+48,y,16,active?ink:white,'left',2,.08)
  })
  plate(l,t+395,463,54,ink,.93,7)
  text(p.mission.hint,l+17,t+411,13.5,white)
  const free=p.id==='free'
  text(free?'UNTIMED':p.mission.time+' SEC START',l+17,t+434,13,gold)
  text(free?'AUTO RESPAWN':best?'BEST  '+pad(best,5):p.course.length?'+4 SEC PER GATE':'320 M DECK',
    l+444,t+434,13,mint,'right')
  plate(l,t+458,569,198,ink,.92,14)
  text('AERO KIT',l+18,t+480,14,mint,'left',1.85)
  text(['HIGH SPEED','TIGHT TURNS','SHORT LANDINGS'][kits.indexOf(p.kit)],l+274,t+480,13,gold,'center')
  text('< LEFT / RIGHT >',l+545,t+480,13,sky,'right')
  const columns=[229,329,427,516]
  ;['TOP KM/H','STALL KM/H','ROLL °/S','RUN M'].forEach((a,i)=>text(a,l+columns[i],t+510,12,sky,'center'))
  kits.forEach((kit,i)=>{
    const y=t+543+i*43,active=kit===p.kit
    if(active) {
      rect(l,y-18,569,36,0x1a515c)
      rect(l,y-18,4,36,mint)
    }
    text(i+6,l+22,y,15,active?mint:sky)
    text(kit.name,l+48,y,14,active?mint:white,'left',1.92,.06)
    const row=[topSpeed(kit)*3.6,stallSpeed(kit)*3.6,kit.roll,kit.run]
    row.forEach((n,j)=>text(Math.round(n),l+columns[j],y,15,active?mint:white,'center',1.8))
  })
  plate(right-343,t+541,343,72,ink,1,13)
  plate(right-343,t+535,343,72,gold,1,13)
  poly([[right-315,t+558],[right-315,t+584],[right-296,t+571]],ink)
  text('FLY NOW',right-275,t+571,24,ink,'left',2.3,.12)
  plate(right-97,t+553,78,36,ink,1,6)
  text('ENTER',right-58,t+571,13,white,'center')
  plate(right-343,t+621,164,35)
  text('G / FULLSCREEN',right-261,t+639,13,white,'center',1.7,.05)
  plate(right-170,t+621,170,35)
  text('H   /   CONTROLS',right-85,t+639,13,white,'center',1.7,.05)
}
function overlay(ui,p,best) {
  const {w,h,rect,plate,text}=ui, x=w/2,y=h/2
  rect(0,0,w,h,ink,.51)
  if(p.mode==='help') {
    plate(x-320,y-285,640,570,ink,.97,24)
    text('FLIGHT SCHOOL',x,y-238,32,gold,'center',2.18,.16)
    const rows=[
      ['W / S   OR WHEEL','Throttle up / down'],['SHIFT / MAX THR','Afterburner / relight at 30%'],
      ['UP / DOWN','Climb / dive'],
      ['LEFT / RIGHT   A / D','Bank and turn'],['MOUSE DRAG','Steer from press point'],
      ['F / B','Toggle flaps / hold brake'],['C','Retry gate or final   -5 sec'],
      ['P / M / R','Pause / sound / restart'],['T / E','Menu / end free flight'],['G / V','Fullscreen / touch controls']
    ]
    rows.forEach(([key,desc],i)=>{
      text(key,x-274,y-192+i*24,14,mint)
      text(desc,x-13,y-192+i*24,13,white)
    })
    rect(x-273,y+46,546,1,sky,.5)
    const tips=[
      'Hold W. At ROTATE pull up. Gear is automatic.',
      p.id==='canyon'?'Green band earns 900 at or below '+lowLimit+' M AGL.':
      p.id==='cross'?'Bank into wind. Aim white marker at rings.':
      'Aim the white marker. Gates add 4 sec.',
      'On final set indicated power and level wings.',
      'Release pitch for glide and flare. W goes around.',
      'Brake to a stop with B or S. Stall / dive + W.'
    ]
    tips.forEach((tip,i)=>text(tip,x,y+76+i*27,13,i<2?white:gold,'center'))
    text('H   /   BACK',x,y+244,15,mint,'center',1.86)
    return
  }
  const paused=p.mode==='pause',won=p.mode==='won',free=p.id==='free'
  plate(x-283,y-214,566,428,ink,.96,24)
  text(p.mission.name+'   /   '+p.kit.name,x,y-183,14,sky,'center')
  text(paused?'PAUSED':won?free?'FLIGHT LOG':'MISSION COMPLETE':'FLIGHT OVER',
    x,y-140,27,won?mint:gold,'center',2.15,.12)
  let rows=[]
  if(free) rows=[['Distance',(p.distance/1000).toFixed(2)+' KM'],['Peak load',p.peak.toFixed(2)+' G'],['Respawns',p.crashes]]
  else if(won) {
    rows=p.breakdown?[...p.breakdown]:[
      [p.id==='canyon'?'Low passes   '+p.low+'/11':'Rings   '+p.rings+'/'+p.course.length,
        p.score-p.landingPoints-p.timePoints-(p.trackPoints||0)],
      [p.grade+' landing',p.landingPoints]]
    if(p.id==='cross') rows.push(['Track   '+averageError(p).toFixed(1)+' M AVG',p.trackPoints])
    rows.push(['Time   '+Math.floor(p.time)+' SEC',p.timePoints])
  } else {
    text(paused?'H   /   CONTROLS     R   /   RESTART':p.reason,x,y-69,16,white,'center')
    text(p.mission.hint,x,y-16,13,mint,'center')
  }
  rows.forEach(([label,value],i)=>{
    text(label,x-193,y-98+25*i,14,sky)
    text((free?'':'+')+value,x+193,y-98+25*i,15,white,'right')
  })
  if(!free) {
    text('SCORE   '+pad(p.score,5),x,y+42,21,gold,'center',2)
    text('BEST   '+pad(best,5),x,y+74,13,sky,'center')
  }
  plate(x-156,y+94,312,53,gold,1)
  text(paused?'P   /   RESUME':'ENTER   /   FLY AGAIN',x,y+121,16,ink,'center',2,.08)
  text('T   /   MODE SELECT',x,y+172,14,mint,'center')
}
export function hud(r,p,muted=false,best=0) {
  const ui=instruments(r)
  if(r.view?.compact) return compact(ui,r,p,muted,best)
  if(p.mode==='title') return title(ui,p,best)
  racePanel(ui,p)
  compass(ui,p)
  gauge(ui,p,true)
  gauge(ui,p,false)
  if(p.mode==='fly') guidance(ui,r,p,muted)
  else overlay(ui,p,best)
}

function compact(ui,r,p,muted,best) {
  const {w,h,text,rect,plate,poly,disc,line,arc,s,ox,oy}=ui
  const {touch,portrait}=r.view
  const free=p.id==='free',center=w/2
  const boxes=controlsFor(r.view,p.mode,free,p.phase==='air')
  function button(id,str,active=false,size=13) {
    const {x,y,width,height}=boxes[id]
    plate(x,y,width,height,active?gold:p.mode==='fly'||p.mode==='title'?ink:0x193752,active?1:.9,7)
    text(str,x+width/2,y+height/2,size,active?ink:white,'center',1.95,.07)
  }
  if(p.mode==='title') {
    const b=boxes.ArrowUp,x=b.x,y=b.y,m=(x+boxes.ArrowDown.x+48)/2
    const freeHint=touch&&free?'Explore the valley / End for flight log':p.mission.hint
    const logoY=portrait?Math.max(24,Math.min(y*.22,64)):Math.max(24,y-30)
    for(const dy of [3,0]) {
      text('ALPINE',m+16,logoY+dy,30,dy?ink:white,'right',2.45,.18)
      text('RUSH',m+32,logoY+dy,30,dy?ink:gold,'left',2.45,.18)
    }
    for(const [id,caption,value,c] of [['cycle0','MISSION',p.mission.name,gold],['cycle1','AERO KIT',p.kit.name,mint]]) {
      const b=boxes[id]
      rect(b.x,b.y,b.width,b.height,ink,.92)
      text(caption,m,b.y+12,10,c,'center')
      text(value,m,b.y+32,Math.min(16,(b.width-8)/(.86*value.length)),white,'center',2,.08)
    }
    for(const id of ['ArrowUp','ArrowLeft']) button(id,'<',false,23)
    for(const id of ['ArrowDown','ArrowRight']) button(id,'>',false,23)
    const stats=Math.round(topSpeed(p.kit)*3.6)+' KM/H   /   ROLL '+p.kit.roll+'°/S   /   RUN '+p.kit.run+' M'
    for(const [i,str] of [freeHint,stats].entries()) {
      plate(x,y+48+i*85,2*(m-x),30,ink,.8,4)
      text(str,m,y+63+i*85,Math.min(12,(m-x)*2.45/str.length),i?mint:white,'center')
    }
    button('help','CONTROLS')
    button('start','FLY NOW',true,18)
    return
  }
  if(p.mode!=='fly') {
    r.rect(0,0,r.width,r.height,ink,.6)
    const tall=Math.min(398,h-8),y=(h-tall)/2
    plate(center-155,y,310,tall,ink,.94,15)
    if(p.mode==='help') {
      text('FLIGHT SCHOOL',center,y+23,19,gold,'center',2,.11)
      const tips=touch?[
        'Stick up to climb / Down to dive',
        'Move sideways to bank and turn',
        'Max THR fires afterburners',
        'At ROTATE push the stick up',
        'Aim the white marker through gates',
        'On final set THR and center stick',
        'Tap FLAPS / Hold BRAKE to stop',
        'Pause for retry, sound or restart'
      ]:[
        'W / S power / Shift afterburner',
        'Arrows or mouse drag to steer',
        'At ROTATE hold up to climb',
        'Center stick on final for auto glide',
        'F flaps / B brake / C retry',
        'R restart / T menu / E end free flight',
        'P pause / M mute / G fullscreen',
        'V toggles touch controls'
      ]
      tips.forEach((tip,i)=>text(tip,center,y+53+i*(boxes.help.y-y-72)/7,11,i%2?white:mint,'center'))
      button('help','BACK',true)
    } else {
      const paused=p.mode==='pause',won=p.mode==='won'
      text(paused?'PAUSED':won?free?'FLIGHT LOG':'MISSION COMPLETE':'FLIGHT OVER',center,y+28,21,gold,'center',2,.1)
      text(p.mission.name+' / '+p.kit.name,center,y+59,11.5,mint,'center')
      text(free?(p.distance/1000).toFixed(2)+' KM / '+p.peak.toFixed(1)+' G':'SCORE '+p.score+' / BEST '+best,center,y+87,14,white,'center')
      if(paused) {
        button('help','HELP')
        button('mute',muted?'UNMUTE':'MUTE')
        button('restart','RESTART',false,12)
        if(boxes.retry) button('retry','RETRY   /   -5 SEC')
      } else {
        text(won?free?p.crashes+' RESPAWNS':p.grade+' LANDING':p.reason,center,y+122,14,gold,'center')
        const rows=p.breakdown||[]
        rows.forEach(([key,n],i)=>text(key+'   +'+n,center,y+148+20*i,12,sky,'center'))
      }
      button('menu','MENU')
      button('start',paused?'RESUME':'FLY AGAIN',true,16)
    }
    return
  }
  const end=free?boxes.finish.x:boxes.pause.x
  const width=Math.min(end-14,390)
  plate(8,8,width,48,ink,.86)
  const clock=Math.ceil(p.time)
  const progress=free?(p.distance/1000).toFixed(1)+' KM':p.id==='precision'?'DECK':
    (p.id==='canyon'?'GATE ':'RING ')+p.rings+'/'+p.course.length
  // Split the free-flight readout into two columns on very narrow phones.
  const narrow=free&&width<260
  text(progress,17,22,12,gold,'left',1.9)
  text(free?p.kit.name:'PTS '+p.score,17,42,11,white)
  text(speed(p)+' KM/H',8+width*(narrow?.74:.54),22,13,white,'center',2)
  text(Math.max(0,Math.round(altitude(p)-1.5))+' M AGL',8+width*(narrow?.74:.54),42,11,mint,'center')
  if(!narrow) text(free?'HDG':pad(Math.floor(clock/60))+':'+pad(clock%60),width-2,22,13,clock<12?red:white,'right',2)
  if(!narrow) text(free?pad((Math.round(p.yaw*360/TAU)%360+360)%360,3)+'°':Math.round(p.vy)+' M/S',width-2,42,11,sky,'right')
  if(free) button('finish','END')
  button('pause','')
  for(const x of [w-39,w-29]) rect(x,23,5,18,white)
  const {msg,color}=cue(p,touch)
  if(msg) {
    const y=portrait||w<(free?840:770)?74:32
    const x=y===74?center:(w+width-(free?117:48))/2
    const half=Math.min(154,w/2-8)
    plate(x-half,y-14,half*2,28)
    text(msg,x,y,Math.min(12,half*2.35/msg.length),color,'center',1.8)
  }
  const info=free&&portrait?'AOA '+(p.aoa/rad).toFixed(1)+'°   /   '+p.g.toFixed(1)+' G   /   BETA '+(p.beta/rad).toFixed(1)+'°':
    p.id==='cross'?'TRACK '+Math.round(trackError(p))+' M   /   WIND '+p.wind.x.toFixed(1)+' M/S':
    p.id==='canyon'?'LOW '+p.low+'/11   /   BELOW '+lowLimit+' M AGL':''
  if(info) {
    const y=portrait?(msg?106:74):h-22
    plate(center-115,y-13,230,26)
    text(info,center,y,11,mint,'center')
  }
  const project=point=>{
    const [x,y,q]=r.cam.project(point)
    return [(x-ox)/s,(y-oy)/s,q]
  }
  if(p.phase==='air') {
    const [x,y,d]=project([p.x+9*p.vx,p.y+9*p.vy,p.z+9*p.vz])
    if(d>0) for(const [c,t] of [[ink,3.6],[white,1.6]]) {
      arc(x,y,5,0,TAU,t,c)
      for(const side of [-1,1]) line(x+side*5,y,x+side*13,y,t,c)
      line(x,y-5,x,y-10,t,c)
    }
    if(!free&&!p.missed) {
      const [x,y,q]=project(target(p))
      if(q<0||x<15||x>w-15) {
        const sign=bearing(p)>0?1:-1,u=center+sign*(center-22)
        disc(u,h*.43,17,ink,.86)
        poly([[u+sign*9,h*.43],[u-sign*5,h*.43-8],[u-sign*5,h*.43+8]],gold)
      } else if(onFinal(p)) arc(x,y,11,0,TAU,2,mint)
    }
  }
  if(!touch) {
    heatGauge(ui,p,center-59,h-94)
    plate(center-128,h-54,256,40)
    text('THR '+Math.round(p.throttle*100)+'%  /  FLAPS '+(p.flaps?'DOWN':'UP')+'  /  B BRAKE',center,h-34,11,white,'center')
    return
  }
  const stick=boxes.stick,d=stick.width/2,x=stick.x+d,y=stick.y+d
  disc(x,y,d,ink,.57)
  arc(x,y,d-1,0,TAU,2,white,.86)
  for(const sign of [-1,1]) {
    line(x+sign*d*.35,y,x+sign*d*.86,y,2,white,.63)
    line(x,y+sign*d*.35,x,y+sign*d*.86,2,white,.63)
  }
  const u=x+(r.stick?.bank||0)*d*.74,v=y-(r.stick?.pitch||0)*d*.74
  disc(u,v,20,ink,.82)
  disc(u,v,17,mint,.86)
  disc(u,v,7,ink,.65)
  const b=boxes.throttle,cx=b.x+b.width/2,base=b.y+b.height-16
  plate(b.x,b.y,b.width,b.height,ink,.82)
  plate(b.x,b.y-21,b.width,21,ink,.82,4)
  const heat=p.cooling||p.heat>.85?red:p.burning?gold:mint
  text(p.cooling?'COOL':p.burning?'AB HEAT':'THR',cx,b.y-11,p.burning?9:11,heat,'center',1.8)
  rect(b.x+3,b.y+5,5,b.height-10,0x496071)
  rect(b.x+3,b.y+5+(b.height-10)*(1-p.heat),5,(b.height-10)*p.heat,heat)
  rect(b.x+2,b.y+5+(b.height-10)*.7,7,1,white)
  text(Math.round(p.throttle*100)+'%',cx+2,b.y+15,11,gold,'center',1.92)
  const top=base-(b.height-49)*p.throttle
  rect(cx-3,b.y+33,6,b.height-49,sky,.5)
  rect(cx-3,top,6,base-top,gold)
  for(let i=0;i<=4;i++) rect(cx-16,base-i*(b.height-49)/4,7,1,white)
  plate(cx-19,top-8,38,16,gold,1,4)
  rect(cx-11,top-1,22,2,ink)
  button('brake','BRAKE',p.brake,11.5)
  button('flaps','FLAPS',p.flaps,11.5)
}
