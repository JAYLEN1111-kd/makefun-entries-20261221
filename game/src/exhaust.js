import {blend,clamp,smooth} from './math.js'

// Longitudinal sections of the jet. Bake the radial falloff and shock
// pattern once, then shear the section along each projected nozzle axis.
function section(full,high) {
  const cells=new Uint32Array(256*96)
  for(let i=0;i<256;i++) {
    const t=i/255
    const wave=t*(high?3.25+t*1.52:3.24)
    const diamond=1-2*Math.abs(wave%1-.5)
    const fade=1-smooth(.24,1,t)
    for(let j=0;j<96;j++) {
      const d=j/48
      const jet=1-smooth(.43,1.13,d+t*.52-.07*diamond)
      const shock=full?smooth(-.12,.69,diamond-d*(1.98+t)):0
      const halo=high?.26*(1-smooth(.36,1.93,d)):0
      const core=1-smooth(.06,.72,d+t*.61-.11*diamond)
      let c=blend(0xff4d19,0xffb454,jet)
      c=blend(c,0x4e63ff,clamp(core*1.55))
      c=blend(c,0x93ddff,core*.86)
      c=blend(c,0xfffffd,clamp(shock+.92*(1-smooth(.02,.19,t+d*.16))))
      const alpha=clamp(halo+jet*.73+shock*.85+core*.4)*fade
      cells[i*96+j]=c|(Math.round(255*alpha)<<24)
    }
  }
  return cells
}
const hot=section(true,true),fast=section(true,false),dry=section(false,true)
const sparks=Array.from({length:12},(_,i)=>[Math.sin(i*71),Math.cos(i*71),(i*.618)%1])

// A soft footprint on the ground plane, depth-tested against scenery.
// Share the lighting sample across a short span on live frames.
export function spill(r,p,world,height) {
  const strength=(p.burning?.64:p.throttle**3*.24)*clamp(1-(p.y-height)/9)
  if(strength<.025) return
  const {cam,width:w,height:h,pixels,depth}=r
  const [x,,z]=world([0,0,-6.8])
  const [u,v,q]=cam.project([x,height,z])
  const distance=cam.eye[1]-height
  if(distance<=0||q<=0) return
  const radius=cam.f*q*3.85,minor=radius*clamp(distance*q*1.32,.17,1)
  const stride=r.live?(r.high?4:6):1
  const slope=-cam.right[1]/(cam.f*distance)
  const bottom=Math.min(h,Math.ceil(v+minor))
  for(let j=Math.max(0,Math.ceil(v-minor));j<bottom;j++) {
    const row=1-((j-v)/minor)**2,half=radius*Math.sqrt(row)
    const end=Math.min(w,Math.ceil(u+half))
    const base=-(cam.forward[1]+(cam.cy-j)*cam.up[1]/cam.f)/distance
    for(let i=Math.max(0,Math.ceil(u-half));i<end;i+=stride) {
      const d=row-((i-u)/radius)**2
      const color=blend(0xff491e,0xffb143,d*d)
      const stop=Math.min(i+stride,end)
      for(let k=i;k<stop;k++) {
        const index=j*w+k
        const plane=base+(k-cam.cx)*slope
        if(Math.abs(depth[index]-plane)<plane*.11)
          pixels[index]=blend(pixels[index],color,d*d*strength)
      }
    }
  }
}

export function exhaust(r,p,world,side) {
  if(!p.throttle) return
  const {cam,high}=r
  const time=p.elapsed,full=p.burning
  const power=full?1:.12+.46*p.throttle*p.throttle
  const pulse=Math.sin(time*43+side)+.45*Math.sin(time*73+side*3)
  const length=(full?3.76:.22+1.05*p.throttle**2)*(1+.034*pulse)
  const nozzle=(z,x=0,y=0)=>cam.project(world([side*.85+x,y-.05,-5.02-z]))
  const [x,y,q]=nozzle(0),[u,v]=nozzle(length)
  const R=cam.f*q*.49,dx=u-x,dy=v-y
  plume(r,x,y,u,v,R,side,time,power,full)
  if(!full) return
  const count=high?12:r.detail>.55?5:3
  for(let i=0;i<count;i++) {
    const [a,b,seed]=sparks[i],t=(time*(1.7+seed)+seed+side*.22+1)%1
    const d=.48+t*.72
    const [sx,sy]=nozzle(t*length*1.24,a*d,b*d)
    const streak=.019+.044*seed
    if(high) r.glow(sx,sy,R*.19,0xff651b,(1-t)*.8)
    r.line(sx,sy,sx+dx*streak,sy+dy*streak,Math.max(1,R*.048),0xffe398,1-t)
  }
}

// The hangar uses the same section with fixed, sprite-space endpoints.
export function plume(r,x,y,u,v,R,side,time,power,full) {
  const {width:w,height:h,pixels,high}=r
  const pulse=Math.sin(time*43+side)+.45*Math.sin(time*73+side*3)
  const dx=u-x,dy=v-y,L=Math.max(.01,Math.hypot(dx,dy))
  r.glow(x,y,R*(high?3.65:2.7),0xff5726,power*(.61+.035*pulse))
  r.disc(x,y,R,0xffad49,power*.92)
  r.disc(x,y,R*.79,0x99cdff,power)
  r.glow(x,y,R*1.35,0xf2ffff,power)
  const table=full?(high?hot:fast):dry
  const alongX=dx/(L*L),alongY=dy/(L*L),crossX=-dy/(L*R),crossY=dx/(L*R)
  const edge=high?2:1
  const left=Math.max(0,Math.floor(Math.min(x,u)-edge*R))
  const right=Math.min(w,Math.ceil(Math.max(x,u)+edge*R))
  const bottom=Math.min(h,Math.ceil(Math.max(y,v)+edge*R))
  const brightness=power*(.94+.029*pulse)
  const ripple=Math.sin(time*18+side)
  for(let j=Math.max(0,Math.floor(Math.min(y,v)-edge*R));j<bottom;j++) {
    const noise=Math.sin(j*5/R-time*28+side)+.55*Math.sin(j*13/R+time*37)
    // For a negative shift sample the next row so the displaced
    // background never feeds back through earlier pixels of this span.
    const offset=Math.round(noise*R*.135)
    const shift=offset<0?offset+w:offset
    let t=(left-x)*alongX+(j-y)*alongY,b=(left-x)*crossX+(j-y)*crossY
    for(let i=left;i<right;i++,t+=alongX,b+=crossX) {
      if(t<0||t>=1) continue
      const turbulence=noise*t*(.07+.09*t)
      const d=Math.abs(b+turbulence)
      if(d>=edge) continue
      const index=j*w+i
      let bg=pixels[index]
      if(high&&offset&&i+offset>=0&&i+offset<w&&j+1<h)
        bg=blend(bg,pixels[index+shift],power*(1-d*.5)*Math.min(.81,(1-t)*5))
      const phase=t+(t-t*t)*(.025*ripple+.02*noise)
      const c=table[(phase*255|0)*96+(d*48|0)]
      const opacity=brightness*(c>>>24)/255
      pixels[index]=blend(bg,c&0xffffff,opacity*(t<.1?t*10:1))
    }
  }
}
