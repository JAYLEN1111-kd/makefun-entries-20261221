import {blend,clamp,randomSource,smooth,TAU} from './math.js'

// A fixed particle pool makes replay frames independent of frame rate.
const rng=randomSource(1518)
const motes=Array.from({length:84},()=>[rng()*TAU,rng(),rng()])
// Glints are attached to the snow mesh, so they move with the mountains.
export function snow(r,time,peaks) {
  const {width:w,height:h,cam,depth}=r
  for(let i=0;i<peaks.length*r.detail;i++) {
    const point=peaks[Math.floor(i/r.detail)]
    const pulse=Math.sin(time*2+point[0]+point[2])
    if(pulse<.79) continue
    const [x,y,q]=cam.project(point)
    if(q<1/5200||x<0||x>=w||y<0||y>=h||depth[(y|0)*w+(x|0)]>q*1.008) continue
    const s=(pulse-.79)*h*.027
    r.glow(x,y,s*2,0xffffff,.8)
    r.line(x-s*1.4,y,x+s*1.4,y,s*.26,0xffffff,.92)
    r.line(x,y-s,x,y+s,s*.3,0xffffff,.92)
  }
}

export function particles(r,p) {
  const {width:w,height:h}=r
  const burst=p.flash>1&&p.note.includes('+')
  const fast=smooth(45,74,p.speed)
  if(!fast&&!burst) return
  for(let i=0;i<motes.length*r.detail;i++) {
    const [angle,phase,speed]=motes[i]
    const dx=Math.cos(angle),dy=Math.sin(angle)
    let t=(phase+p.elapsed*(.52+speed)*p.speed/60)%1
    if(fast&&phase<.43) {
      const length=(.017+.07*speed)*t
      const point=d=>[w*(.5+dx*d*.75),h*(.35+dy*d)]
      const d=.43+t*t*.57
      r.line(...point(d),...point(d+length),h*.0017,0xfffaea,fast*t*.66)
    }
    if(burst) {
      t=clamp((1.8-p.flash)*1.25)
      const x=w*.5+dx*(.13+t*(.3+speed*.81))*h,y=h*(.48+dy*(.16+t*(.31+speed))+.28*t*t)
      const size=h*(.002+phase*.004)*(1-t)
      r.glow(x,y,size*5,0xffa20f,.58)
      r.line(x,y,x+dx*size*5,y+dy*size*5,size,phase<.4?0xffffff:0xffdf49,1-t)
    }
  }
}

// Cache channel curves by vignette strength. Preserve the ungraded HUD.
const looks=Array.from({length:64},(_,k)=>{
  const f=1-k/216
  return [1.105,1.055,1.03].map((gain,j)=>Uint32Array.from({length:256},(_,v)=>
    clamp((gain*v+[-8,-5,3][j]+5*Math.sin(v*.035-.9))*f,0,255)<<(16-8*j)))
})
export function grade(r,stress=0) {
  const {width:w,height:h,pixels}=r
  if(!r.vignette) {
    r.vignette=new Uint8Array(Math.ceil(w/8)*h)
    r.falloff=new Float32Array(r.vignette.length)
    let i=0
    // Consecutive blocks often share the same curve. Batch those runs
    // for the normal flight path, keeping individual falloffs for G effects.
    const ends=[],curves=[]
    let previous=-1
    for(let y=0;y<h;y++) {
      const v=(2*y/h-1)**2
      for(let x=0;x<w;x+=8) {
        const d=v+(2*x/w-1)**2
        r.vignette[i]=Math.min(63,d*d*17|0)
        if(previous!==r.vignette[i]) {
          if(i) ends.push(y*w+x)
          previous=r.vignette[i]
          curves.push(looks[previous])
        }
        r.falloff[i++]=d+.3
      }
    }
    ends.push(pixels.length)
    r.ends=Uint32Array.from(ends)
    r.curves=curves
  }
  if(Math.abs(stress)<=.015) {
    let i=0
    for(let j=0;j<r.ends.length;j++) {
      const end=r.ends[j],look=r.curves[j]
      const red=look[0],green=look[1],blue=look[2]
      for(;i<end;i++) {
        const c=pixels[i]
        pixels[i]=red[c>>16]|green[c>>8&255]|blue[c&255]
      }
    }
    return
  }
  const amount=Math.abs(stress)
  const target=stress>0?0x020511:0xb60e04
  let block=0
  for(let row=0;row<pixels.length;row+=w) {
    for(let x=0;x<w;x+=8,block++) {
      const look=looks[r.vignette[block]]
      const red=look[0],green=look[1],blue=look[2]
      const end=Math.min(row+x+8,row+w)
      const fade=Math.min(1,amount*r.falloff[block])
      for(let i=row+x;i<end;i++) {
        const c=pixels[i]
        let rgb=red[c>>16]|green[c>>8&255]|blue[c&255]
        if(stress>0) {
          const gray=((rgb>>16)+(rgb>>8&255)*2+(rgb&255))>>2
          rgb=blend(rgb,gray*0x10101,fade)
        }
        pixels[i]=blend(rgb,target,fade)
      }
    }
  }
}
