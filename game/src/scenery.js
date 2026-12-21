import {deck} from './physics.js'
import {Mesh} from './raster.js'
import {atAirport,ground,river,strips,length} from './terrain.js'
import {blend,randomSource,shade} from './math.js'

function box(m,x,y,z,w,h,d,c) {
  const a=[x-w/2,y,z-d/2], b=[x+w/2,y,z-d/2], e=[x+w/2,y,z+d/2], f=[x-w/2,y,z+d/2]
  const top=[a,b,e,f].map(([x,y,z])=>[x,y+h,z])
  m.face(c,...top)
  const bottom=[a,b,e,f]
  for(let i=0;i<4;i++) {
    const j=(i+1)%4
    m.face(shade(c,[.76,1,.93,.6][i]),bottom[i],top[i],top[j],bottom[j])
  }
}
function shadow(m,x,z,w,d,l) {
  const p=(a,b)=>[a,ground(a,b)+.29,b]
  m.face(0x354b40,p(x+w,z),p(x-w,z+d*.6),p(x-w-l*.59,z+d*.6-l*1.38),p(x-l*.59,z-d*.6-l*1.38))
}
function chalet(m,trim,x,z,size,roof) {
  const y=ground(x,z), w=size*.58,d=size*.42,h=y+size*.61
  shadow(m,x,z,w,d*2,size*.99)
  box(m,x,y-4,z,w*2,h-y+4,d*2,0xffedcf)
  const a=[x-w-1,h,z-d-1],b=[x+w+1,h,z-d-1],c=[x+w+1,h,z+d+1],e=[x-w-1,h,z+d+1]
  const l=[x-w-1,h+size*.29,z], r=[x+w+1,h+size*.29,z]
  m.face(shade(roof,.88),a,b,r,l)
  m.face(shade(roof,1.25),l,r,c,e)
  m.face(0xc9aa90,l,a,e)
  m.face(0xfbe2ba,r,b,c)
  const timber=0x633632
  box(trim,x+w*.61,h+size*.11,z+.14*d,1.4,size*.3,1.4,timber)
  // Flat facade trim avoids boxes with hidden faces at street scale.
  const facade=(cx,cy,width,height,c,offset=.16)=>{
    const a=cx-width/2,b=cx+width/2,k=z-d-offset
    trim.face(c,[a,cy,k],[b,cy,k],[b,cy+height,k],[a,cy+height,k])
  }
  facade(x,h-3.3,2*w+.7,.6,timber)
  facade(x,h-.56,2*w+.5,.56,0x73432f)
  facade(x,h-3,2*w+.5,.17,0xffcd88,.18)
  facade(x,y-.4,2.1,4,timber)
  for(const s of [-1,1]) {
    const side=x+s*(w+.12)
    for(const dir of [-1,1]) {
      const u=z+dir*d*.54
      trim.face(0x203441,[side,h-1,u-1],[side,h-1,u+1],[side,h-3,u+1],[side,h-3,u-1])
      trim.face(0xffcb6e,[side,h-4,u-.8],[side,h-4,u+.8],[side,h-6,u+.8],[side,h-6,u-.8])
    }
    const pane=x+s*w*.56,front=z-d-.08
    trim.face(0xffbb60,[pane-.75,h-4,front],[pane+.75,h-4,front],[pane+.75,h-6,front],[pane-.75,h-6,front])
    facade(pane,h-3,3.4,2,0x7e3c2b,.04)
    facade(pane,h-1.98,2,.15,0xffd589)
    m.face(0x273b53,[pane-1,h-1,front],[pane+1,h-1,front],[pane+1,h-3,front],[pane-1,h-3,front])
  }
}
function pine(m,x,y,z,h,tint) {
  const r=h*.22
  const base=[[x-r,y-.7,z],[x,y-.7,z-r],[x+r,y-.7,z],[x,y-.7,z+r]]
  const apex=[x,y+h,z]
  for(let i=0;i<4;i++) m.face(shade(tint,[.62,.91,1.21,.87][i]),base[i],base[(i+1)%4],apex)
}
function road(m,path,width,paint) {
  let last
  for(const [x,z] of path) {
    const edges=[-1,1].map(s=>[x+s*width,ground(x+s*width,z)+.38,z])
    if(last) m.face(paint,last[0],last[1],edges[1],edges[0])
    last=edges
  }
}
function airport(start) {
  const m=new Mesh(3900)
  const white=0xfff7d9
  function paint(x,z,w,d,col=white,y=16.19) {
    z+=start
    m.face(col,[x-w/2,y,z],[x+w/2,y,z],[x+w/2,y,z+d],[x-w/2,y,z+d])
  }
  paint(0,0,62,length,0x867e74,16.06)
  paint(0,0,56,length,0x404653,16.11)
  paint(77,240,96,236,0x797c7c,16.08)
  for(const side of [-1,1]) {
    paint(side*27.4,0,.25,length,0xffbb42)
    for(let i=0;i<length;i+=48) paint(side*6,i,1.8,39,0x383c48,16.14)
    paint(side*26,0,.8,length)
    for(let i=0;i<5;i++) paint(side*(5+i*4.2),8,2.5,26)
    for(let i=0;i<3;i++) paint(side*14,98+i*53,4,22)
    for(let i=0;i<length;i+=24) box(m,side*29,16.2,start+i,1.25,.9,1.25,i<70?0x50ffbe:0xffdf6f)
  }
  for(let i=82;i<length-24;i+=32) paint(0,i,1.4,18)
  // Threshold numerals 36.
  for(const x of [-7,7]) {
    for(const z of [43,54,65]) paint(x,z,10,2.4)
    paint(x+4,43,2.2,x<0?24:12)
  }
  paint(3,43,2.2,24)
  for(let i=0;i<3;i++) {
    const z=start+285+i*68
    box(m,94,16,z,46,16,48,0xd7ddd9)
    box(m,94,32,z,48,2,50,0x587289)
    for(let k=-2;k<=2;k++) box(m,94+k*8,27,z-24.1,6,2,.3,0x27465a)
    box(m,70.8,16,z,.6,12,38,0x354453)
  }
  // Approach strobes, threshold bars and four precision approach indicators.
  for(let i=0;i<4;i++) box(m,-36-i*2.4,16,start+77,1.7,1.4,1.2,i<2?0xfffbe4:0xff2b0b)
  for(let i=1;i<=7;i++) {
    const z=start-i*12
    for(let j=-1;j<=1;j++) {
      box(m,j*2,16,z,.32,1.1,.32,0x563d2c)
      box(m,j*2,17.1,z,.82,.5,.65,0xffef9f)
    }
  }
  const z=start+214
  box(m,72,16,z,11,30,11,0xf6ebd7)
  box(m,72,42,z,16,2,16,0xe64921)
  box(m,72,44,z,15,6,15,0x21455d)
  for(let i=-2;i<=2;i++) box(m,72+3.3*i,44,z-7.6,.33,6,.3,0xbbd6e4)
  for(let i=0;i<4;i++) box(m,72,19+i*6,z-5.6,5,1.7,.3,0x345067)
  box(m,72,50,z,17,2,17,0xfcf7e0)
  box(m,72,52,z,1,8,1,0xe13c22)
  for(let i=0;i<6;i++) {
    box(m,-43,16+i*2,start+86,.6,2,.6,i%2?white:0xd83115)
    box(m,-43-i*1.6,27-i*.25,start+86,1.65,2-i*.2,1.2,i%2?white:0xff4917)
  }
  return m.finish()
}
// Add bloom after the opaque geometry, using the same runway lights and depth.
export function approachLights(r,p) {
  const {width:w,height:h,cam,depth}=r
  function light(x,y,z,c) {
    const [u,v,q]=cam.project([x,y,z])
    if(q<1/900||q>.2||u<0||v<0||u>=w||v>=h||depth[(v|0)*w+(u|0)]>q*1.03) return
    const radius=Math.min(.027*h,cam.f*q*2.35)
    r.glow(u,v,radius,c,.86)
    r.disc(u,v,Math.max(.00091*h,radius*.112),0xfff7de)
  }
  for(const start of strips) {
    if(p.z<start-940||p.z>start+length+940) continue
    for(let i=1;i<=7;i++) for(let j=-1;j<=1;j++) light(j*2,17.5,start-i*12,0xffbd34)
    for(let i=0;i<length;i+=24) for(const s of [-29,29]) light(s,17.1,start+i,i<70?0x13ffb5:0xffbc33)
    light(72,60,start+214,0xff4321)
  }
}

function crossing(z) {
  const m=new Mesh(2400), center=river(z)
  const span=266
  box(m,center,21,z,span*2,3,13,0x566275)
  for(const s of [-1,1]) {
    box(m,center,24,z+s*6,span*2,1,1,0xffd384)
    for(let i=-5;i<=5;i++) {
      box(m,center+i*48,-1,z+s*5,4,22,3,0xb3a795)
      const x=center+i*48
      if(i<5) m.face(0xd59863,[x,11,z+s*6],[x+24,21,z+s*6],[x,21,z+s*6])
    }
  }
  return m.finish()
}
export function scenery() {
  const rng=randomSource(18752)
  const tiles=[...strips.map(airport),crossing(920),crossing(3680)]
  const towns=[[-225,280],[294,626],[490,1530],[-390,2250],[-240,3160],[386,3760],[-166,4770],[310,5100]]
  for(const [cx,cz] of towns) {
    const m=new Mesh(2600),trim=new Mesh(490)
    trim.trim=true
    for(let j=-3;j<=3;j++) {
      const x=cx+j*37
      road(m,Array.from({length:35},(_,i)=>[x-13,cz-166+i*10]),3,0xc8b78d)
      for(let k=-6;k<=6;k++) {
        const z=cz+k*24+rng()*7
        if(ground(x,z)<11||atAirport(x,z,15)||rng()<.13) continue
        chalet(m,trim,x,z,10+8*rng(),[0xb03b24,0xde652e,0x665864,0x423b41][Math.floor(rng()*4)])
      }
    }
    const y=ground(cx,cz)
    if(y>6) {
      box(m,cx,y,cz,10,31,10,0xfff2cb)
      pine(m,cx,y+31,cz,25,0x344664)
    }
    tiles.push(m.finish(),trim.finish())
  }
  for(let z=-768;z<6000;z+=288) {
    const track=new Mesh(2300)
    road(track,Array.from({length:37},(_,i)=>[145+28*Math.sin((z+i*8)/84),z+i*8]),4,0xb6aa8b)
    tiles.push(track.finish())
    for(let x=-1440;x<1440;x+=288) {
      const m=new Mesh(2050)
      m.trees=[]
      for(let i=0;i<29;i++) {
        const a=x+rng()*288,b=z+rng()*288
        if(Math.abs(a)<490&&rng()<.42) continue
        for(let k=0;k<7;k++) {
          const u=a+rng()*76-38,v=b+rng()*76-38,y=ground(u,v)
          if(y<5||y>390||(Math.abs(u)<75&&v>4250)||atAirport(u,v,7)||towns.some(([x,z])=>Math.abs(u-x)<120&&Math.abs(v-z)<156)) continue
          const h=7+17*rng()
          const tint=rng()<.08?0xb98531:blend(0x0b3940,0x538036,rng())
          m.trees.push([u,y,v,h,tint,shade(tint,.64),blend(tint,0xffdc70,.38)])
          m.include([u,y,v])
          m.include([u,y+h,v])
          if(y<95) {
            const root=(dx,dz)=>[u+dx*h,ground(u+dx*h,v+dz*h)+.36,v+dz*h]
            const tip=root(-.68,-1.64)
            const l=root(-.34,-.28),r=root(.02,-.41)
            m.face(0x304746,root(0,.01),l,r)
            m.face(0x456047,l,r,tip)
          }
        }
      }
      if(m.trees.length) tiles.push(m.finish())
    }
  }
  return tiles
}

// A floating strip with a marked 60 m touchdown zone and distance bars.
export function landingDeck() {
  const m=new Mesh(3600)
  const {x,y,half,start,end,aim}=deck
  box(m,x,-2,(start+end)/2,half*2,y+2,end-start,0x354052)
  function paint(offset,z,w,d,c,h=.08) {
    box(m,x+offset,y,z,w,h,d,c)
  }
  paint(0,aim,34,60,0x158177)
  for(const s of [-1,1]) {
    paint(s*18,(start+end)/2,1,end-start,0xffb617)
    for(let z=start;z<end;z+=12) {
      paint(s*20,z,1.5,1.5,z<aim+30?0x45ffbe:0xff8930,1.3)
      if(z<start+84) paint(s*12,z,4,6,0xffffff,.15)
    }
    for(let i=0;i<4;i++) paint(s*(3+4*i),start+6,2,11,0xffffff)
    paint(s*12,aim,7,9,0x80ffd2,.2)
  }
  for(let z=start+17;z<end;z+=17) paint(0,z,1.5,9,0xfffbe9,.17)
  for(const z of [aim-30,aim+30,end-2]) paint(0,z,36,2,z>end-10?0xff4225:0x62ffbd,.16)
  return m.finish()
}
