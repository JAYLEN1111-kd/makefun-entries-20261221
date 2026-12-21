import {blend,clamp,dot,randomSource,smooth,TAU} from './math.js'
import {Mesh} from './raster.js'

const light=[.41,.163,.9]
// Sample the gradient by angular height, independent of camera pitch.
const zenith=Uint32Array.from({length:1024},(_,i)=>{
  const t=i/1536
  const high=blend(0x78d4ef,0x183574,smooth(.04,.52,t))
  return blend(0xffc289,high,smooth(.008,.27,t))
})
const sine=Float32Array.from({length:2048},(_,i)=>Math.sin(i*TAU/2048))
const waveAt=t=>sine[(t*(2048/TAU))&2047]
export function clouds() {
  const rng=randomSource(9408)
  const tiles=[]
  for(let i=0;i<137;i++) {
    const m=new Mesh(11000)
    const x=rng()*12600-6300, z=rng()*14000-4600,y=i<105?790+1090*rng():410+220*rng()
    const low=i>=105,size=low?68+95*rng():65+150*rng()
    for(let k=-3;k<=3;k++) {
      const a=x+size*k*.79,b=z+rng()*size
      const r=size*(1.48-.23*Math.abs(k))*(.58+.5*rng())
      const height=r*(low?.24:1.21)
      const top=[a-r*.19,y+height*.8,b],bottom=[a,y-height*.19,b]
      const lo=[],hi=[]
      for(let j=0;j<8;j++) {
        const u=Math.cos(TAU*j/8)*r, v=Math.sin(TAU*j/8)*r
        lo.push([a+u,y,b+v])
        hi.push([a+.76*u,y+height*.54,b+.76*v])
      }
      for(let j=0;j<8;j++) {
        const n=(j+1)%8
        m.face(j<4?0xffffed:0xffeac6,top,hi[j],hi[n])
        m.face([0xfff4d7,0xffe6bb,0xffd6af,0xe7af98,0xdca3a0,0xeeb3a0,0xffcf9c,0xffdfab][j],hi[j],lo[j],lo[n],hi[n])
        m.face(low?0xdec0b8:0xc4b1c8,lo[n],lo[j],bottom)
      }
    }
    m.cloud=true
    tiles.push(m.finish())
  }
  return tiles
}

export function sky(r) {
  const {width:w,height:h,cam,pixels}=r
  const {right,up,forward,f,cx,cy}=cam
  const sun=cam.screen([dot(light,right),dot(light,up),dot(light,forward)])
  for(let y=0;y<h;y++) {
    if(r.live&&y%2) {
      pixels.copyWithin(y*w,(y-1)*w,y*w)
      continue
    }
    if(forward[1]+((cy-y)*up[1]+cx*Math.abs(right[1]))/f<-.04) {
      pixels.fill(0xffc48e,y*w,(y+1)*w)
      continue
    }
    // Interpolate between angular samples to avoid visible vertical bands.
    const chunk=r.live?16:4
    let last=0
    for(let x=0;x<w+chunk;x+=chunk) {
      const t=forward[1]+((cy-y)*up[1]+(x-cx)*right[1])/f
      let col=zenith[clamp(t*1536|0,0,1023)]
      if(sun[2]>0) {
        const d=((x-sun[0])**2+(y-sun[1])**2)/(f*f)
        col=blend(col,0xffc272,.89/(1+13*d))
      }
      if(x) {
        const stop=y*w+Math.min(x,w),start=y*w+x-chunk
        if(last===col) pixels.fill(col,start,stop)
        else for(let i=start;i<stop;i++) pixels[i]=blend(last,col,(i-start)/chunk)
      }
      last=col
    }
  }
  return sun
}
export function sunlight(r,[sx,sy,q]) {
  if(q<0) return
  const {width:w,height:h,cam,pixels,depth}=r
  const radius=.031*cam.f
  if(sx<0||sx>w||sy<0||sy>h||depth[(sy|0)*w+(sx|0)]>1/2400) return
  if(r.live) {
    // Evaluate the broad halo once per short span. Keep the sun disk sharp.
    const extent=radius*17
    for(let y=Math.max(0,Math.ceil(sy-extent));y<Math.min(h,sy+extent);y++) {
      const v=1-((y-sy)/extent)**2
      const dx=extent*Math.sqrt(v)
      const end=Math.min(w,Math.ceil(sx+dx))
      for(let x=Math.max(0,Math.ceil(sx-dx));x<end;x+=8) {
        const d=v-((x+3.5-sx)/extent)**2
        const alpha=.38*d*d*d*d
        if(alpha<1/256) continue
        for(let i=y*w+x,stop=y*w+Math.min(end,x+8);i<stop;i++) pixels[i]=blend(pixels[i],0xff9440,alpha)
      }
    }
  } else r.glow(sx,sy,radius*17,0xff9440,.42)
  // Shafts of warm light through gaps in the high cloud.
  for(let j=0;j<15;j++) {
    const a=.35+j*.19,w=.012+.046*Math.sin(j*49)**2
    const end=t=>[sx+Math.cos(t)*radius*19,sy+Math.sin(t)*radius*19]
    r.poly([[sx,sy],end(a),end(a+w)],0xffdc96,.044)
  }
  for(let y=Math.max(0,sy-radius*9|0);y<h&&y<sy+radius*9;y++) {
    for(let x=Math.max(0,sx-radius*9|0);x<w&&x<sx+radius*9;x++) {
      const i=y*w+x, a=(x-sx)/radius,b=(y-sy)/radius,d=a*a+b*b
      if(r.live&&d>20) {
        const length=Math.min(4,w-x)
        const glow=clamp(1.55/(1+d)+.25/(1+d*.13)+.15/(1+a*a*.2+b*b*96)-.038)
        if(glow) for(let j=i;j<i+length;j++) pixels[j]=blend(pixels[j],0xfff3bc,glow)
        x+=length-1
      }
      else if(d<=1) pixels[i]=0xfffff6
      else {
        const glow=clamp(1.55/(1+d)+.25/(1+d*.13)+.15/(1+a*a*.2+b*b*96)-.038)
        pixels[i]=blend(pixels[i],0xfff3bc,glow)
      }
    }
  }
}

// Intersect each view ray with the lake at y=0. Break reflections into ripples.
export function water(r,time) {
  const {cam,width:w,height:h,pixels,depth}=r
  const {right,forward,up,eye,cx,cy,f}=cam
  // March up the reflected view ray against the opaque depth buffer at
  // reduced resolution. Use the sky tint where the ray leaves the frame.
  const stride=r.live?(r.high?5:7):3
  const reflection=r.reflection??=new Uint32Array(w)
  const slope=-right[1]/f/eye[1]
  for(let y=0;y<h;y++) {
    if(y%stride===0) reflection.fill(0)
    const v=(cy-y)/f
    const base=-(forward[1]+v*up[1])/eye[1]
    if(base+Math.abs(slope)*Math.max(cx,w-cx)<1/6200) continue
    for(let x=0;x<w;x++) {
      const i=y*w+x,q=base+(x-cx)*slope
      if(q<=depth[i]||q<1/6200) continue
      const u=(x-cx)/f
      const dx=forward[0]+right[0]*u+up[0]*v,dz=forward[2]+right[2]*u+up[2]*v
      const a=eye[0]+dx/q,b=eye[2]+dz/q
      const swell=waveAt(a*.18+b*.065)
      const wave=waveAt(b*.39+time+2*swell)+.7*waveAt(a*.19+b*.96-time*2+swell)
      const shallow=clamp(1-(q-depth[i])*eye[1]/(q*.16))
      const key=x-x%stride
      if(!reflection[key]) {
        const rise=eye[1]*q*f
        let reflected=0xa9d5fa
        for(let j=1;j<=12;j++) {
          const t=j/12,yy=Math.round(y-2*rise*t)
          if(yy<0) break
          const k=yy*w+x
          if(depth[k]>q*(1-t)&&depth[k]<q) {
            reflected=pixels[k]
            break
          }
        }
        reflection[key]=reflected||1
      }
      let col=blend(0x024c78,0x30edd1,shallow*.58+.21+wave*.091)
      col=blend(col,reflection[key],clamp(.52-eye[1]*q*.68+wave*.085,.1,.61))
      col=blend(col,0xffdbb1,.69*smooth(640,2800,1/q))
      if(r.high&&shallow>.68) col=blend(col,0xd5fff4,(shallow-.68)*1.8)
      const shine=dx*.9-dz*.41
      col=blend(col,0xffb459,.49/(1+shine*shine*72))
      const sparkle=wave+.59*waveAt(a*1.8+b*3.7+time*4)
      if(sparkle>2.14||sparkle>1.19+shine*shine*23)
        col=blend(col,0xfff8cd,Math.max(.36,.99-shine*shine*8))
      depth[i]=q
      pixels[i]=col
      // Share shading along short ripples, but depth test every shore pixel.
      if(r.live) {
        const end=Math.min(w-1,x+(r.high?2:3))
        while(x<end && depth[y*w+x+1]<base+(x+1-cx)*slope) {
          x++
          pixels[y*w+x]=col
          depth[y*w+x]=base+(x-cx)*slope
        }
      }
    }
  }
}
