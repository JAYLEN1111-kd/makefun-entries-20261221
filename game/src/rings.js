import {clamp,TAU} from './math.js'
import {radius,bonusHeight} from './physics.js'

function hoop(r,p,gate,active) {
  const [x,y,z]=gate
  const center=r.cam.project(gate)
  const size=center[2]*radius*r.cam.f
  if(size<=0||size>r.width*6) return
  const n=!r.live||size>88?96:active||size>30?48:24
  const points=Array.from({length:n},(_,i)=>{
    const a=i*TAU/n
    return r.cam.project([x+radius*Math.cos(a),y+radius*Math.sin(a),z])
  })
  const thick=Math.max(size*.069,r.height*.003)
  const segment=(i,d)=>{
    const [u,v]=points[i%n]
    return [center[0]+(u-center[0])*d,center[1]+(v-center[1])*d]
  }
  function band(inner,outer,col,alpha=1,pattern=()=>true) {
    for(let i=0;i<n;i++) {
      if(points[i][2]<0||points[(i+1)%n][2]<0||!pattern(i*96/n)) continue
      const [u,v,q]=points[i]
      if(u>=0&&v>=0&&u<r.width&&v<r.height&&r.depth[(v|0)*r.width+(u|0)]>q+.00005) continue
      r.poly([segment(i,inner),segment(i,outer),segment(i+1,outer),segment(i+1,inner)],col,alpha)
    }
  }
  if(active) {
    for(let k=5;k>0;k--) band(1-.046*k,1+.046*k,0xff9500,.055*(6-k))
    band(.946,1.065,0xff7800)
    band(.957,1.049,0xffbf00)
    band(.98,1.026,0xffffb5)
    band(1.092,1.108,0xfff586,.97,i=>(i+2)%8<5)
    band(.911,.924,0xffeb60)
    band(.948,1.052,0xffffff,1,i=>(i+3)%24<6)
    for(let i=0;i<n;i+=n/4) {
      const [u,v,q]=points[i]
      if(q<=0) continue
      r.glow(u,v,Math.min(size*.36,r.height*.13),0xffef39,.58)
      r.glow(u,v,Math.min(size*.17,r.height*.065),0xfffff5,.92)
    }
  } else {
    const d=thick/size
    band(1-d,1+d,0xff8400)
    band(1-d*.61,1+d*.61,0xffde32)
    band(1-d*.24,1+d*.24,0xfff9d0)
  }
}
export function rings(r,p) {
  const gates=p.course
  for(let i=Math.min(p.rings+3,gates.length-1);i>=p.rings;i--) {
    if(Math.abs(gates[i][2]-p.z)>1600) continue
    if(p.id==='canyon') slalom(r,gates[i],p.rings===i)
    else hoop(r,p,gates[i],p.rings===i)
  }
}

function slalom(r,[x,y,z],active) {
  const color=active?0xffbc14:0x54f5e0
  function band(a,b,c,d,col,opacity=1) {
    r.face([[x+a,y+b,z],[x+c,y+b,z],[x+c,y+d,z],[x+a,y+d,z]],col,opacity)
  }
  for(const side of [-1,1]) {
    for(let i=-10;i<6;i++) {
      band(side*48,i*5,side*52,i*5+5,i%2?0xfffbe8:0xe24c18)
      band(side*47,i*5,side*48,i*5+5,color)
    }
    for(const h of [-26,26]) {
      const [u,v,d]=r.cam.project([x+side*48,y+h,z])
      if(d>0) r.glow(u,v,Math.min(r.height*.12,d*r.cam.f*14),color,.91)
    }
  }
  for(let i=-48;i<48;i+=8) {
    band(i,26,i+8,29,i%16?color:0xfff9c5)
    band(i,-26,i+5,-25,color)
  }
  if(active) {
    // Outline the low-pass bonus band against the terrain across the gate.
    const top=u=>clamp(bonusHeight(u,z),y-26,y+26)
    let a=top(x-48)
    for(let u=x-48;u<x+48;u+=8) {
      const b=top(u+8)
      if(Math.max(a,b)>y-26) {
        r.face([[u,y-26,z],[u+8,y-26,z],[u+8,b,z],[u,a,z]],0x26ffbc,.14)
        r.face([[u,a,z],[u+6,.25*a+.75*b,z],[u+6,.25*a+.75*b-1,z],[u,a-1,z]],0x60ffcc,.9)
      }
      a=b
    }
    band(-48,24,48,32,color,.19)
    for(const a of [-1,1]) r.face([[x+42*a,y+6,z],[x+35*a,y,z],[x+42*a,y-6,z]],color)
  }
}
