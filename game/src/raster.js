import {add,axes,blend,clamp,dot,smooth} from './math.js'

export function camera(plane,width,height,view) {
  if(plane.mode==='title'||plane.close) {
    const [right,up,forward]=plane.close?axes(plane.yaw+.79,-.24,-.03):axes(-.77,-.49,0)
    const eye=add([plane.x,plane.y,plane.z],forward,plane.close?-18:-21)
    const f=plane.close?Math.min(height*1.44,width*.88):view?.portrait?Math.min(height*.79,width*1.45):Math.min(height*1.37,width*.96)
    const cx=width*(plane.close?.435:view?.portrait?.46:.665),cy=height*(plane.close?.395:view?.portrait?.29:.40)
    const local=p=>{
      const v=add(p,eye,-1)
      return [dot(right,v),dot(up,v),dot(forward,v)]
    }
    const screen=([x,y,z])=>[cx+f*x/z,cy-f*y/z,1/z]
    return {eye,f,cx,cy,right,up,forward,local,screen,project:p=>screen(local(p))}
  }
  const {x,y,z,yaw,pitch,bank} = plane
  // Low, offset runway chase blends back to centre as the wheels come up.
  const runway=(1-smooth(18,43,y))*(1-smooth(-360,-180,z))
  const angle = pitch*(.82-.61*runway)
  const [right,up,forward] = axes(yaw+.226*runway,angle-.172+.194*runway,bank*.16)
  const f = Math.min(height*(view?.touch?1:1.08),width*(view?.portrait?1.05:.82))*(1-.16*smooth(.44,1.08,Math.abs(bank)))
  const follow = axes(yaw,angle,0)
  const eye = add(add(add([x,y,z],follow[2],-19.5),follow[1],6.35-3.38*runway),follow[0],bank*4-4.6*runway)
  eye[1]=Math.max(eye[1],y+1.9)
  const cx=width/2+bank*4*f/20
  const rumble=(plane.phase==='air'?0:plane.speed*.000056)+plane.shake*.02
  const cy=height*(.485+rumble*Math.sin(plane.elapsed*77))
  function local(p) {
    const v=add(p,eye,-1)
    return [dot(right,v),dot(up,v),dot(forward,v)]
  }
  function screen(v) {
    const q=1/v[2]
    return [cx+f*v[0]*q, cy-f*v[1]*q,q]
  }
  return {eye,f,cx,cy,right,up,forward,local,screen,project:p=>screen(local(p))}
}

// Precombine cool valley mist and warm distant haze at four altitude bands.
// Packed weights let every face use one multiply per channel pair.
const mist=Array.from({length:4},(_,band)=>{
  const lut=new Int32Array(3*1024)
  for(let j=0;j<1024;j++) {
    const d=j*8
    const blue=.48*smooth(80,2980,d)
    const low=(1-band/3)*.41*smooth(120,1820,d)
    const gold=.85*smooth(1700,7400,d)
    const k=Math.round(256*(1-blue)*(1-low)*(1-gold))
    const c=blend(blend(blend(0,0x88acd9,blue),0xffdfbc,low),0xffc395,gold)
    lut[j*3]=k
    lut[j*3+1]=(c&0xff00ff)<<8
    lut[j*3+2]=(c&0xff00)<<8
  }
  return lut
})

// Triangles share an inverse-depth buffer. Clip at the near plane before division.
export class Raster {
  constructor(width,height) {
    this.width=width
    this.height=height
    this.detail=1
    this.high=width*height>=400000
    this.pixels = new Uint32Array(width*height)
    this.depth = new Float32Array(width*height)
  }
  begin(plane) {
    this.detail=this.live?clamp(Math.sqrt(this.pixels.length/580000),.45,1):1
    this.time=plane.elapsed
    this.cam=camera(plane,this.width,this.height,this.view)
    this.depth.fill(0)
    if(this.live) {
      const {cx,cy,f}=this.cam
      this.left=cx/f
      this.right=(this.width-cx)/f
      this.top=cy/f
      this.bottom=(this.height-cy)/f
      this.leftRadius=Math.hypot(1,this.left)
      this.rightRadius=Math.hypot(1,this.right)
      this.topRadius=Math.hypot(1,this.top)
      this.bottomRadius=Math.hypot(1,this.bottom)
    }
  }
  triangle(a,b,c,col,opacity=1,overlay=false) {
    if (a[1]>b[1]) { const t=a; a=b; b=t }
    if (b[1]>c[1]) { const t=c; c=b; b=t }
    if (a[1]>b[1]) { const t=a; a=b; b=t }
    const y0=Math.max(0,Math.ceil(a[1])), end=Math.min(this.height,Math.ceil(c[1]))
    if (end<=y0) return
    const w=this.width, pixels=this.pixels, depth=this.depth
    const dx=(c[0]-a[0])/(c[1]-a[1])
    const offset=b[0]-a[0]-dx*(b[1]-a[1])
    if (!offset) return
    const dq=overlay?0:(c[2]-a[2])/(c[1]-a[1])
    const slope=overlay?0:(b[2]-a[2]-dq*(b[1]-a[1]))/offset
    const k=opacity*256|0,rb=(col&0xff00ff)*k,g=(col&0xff00)*k
    for (let half=0;half<2;half++) {
      const p=half?b:a, next=half?c:b
      const limit=half?end:Math.min(end,Math.ceil(b[1]))
      const step=(next[0]-p[0])/(next[1]-p[1])
      for(let y=half?Math.max(y0,Math.ceil(b[1])):y0;y<limit;y++) {
        const x=a[0]+dx*(y-a[1]), xx=p[0]+step*(y-p[1])
        const left=Math.max(0,Math.ceil(Math.min(x,xx))), right=Math.min(w,Math.ceil(Math.max(x,xx)))
        const stop=y*w+right
        let i=y*w+left
        if(overlay) {
          // HUD plates, ring bands and sun shafts have constant opacity.
          if(k===256) for(;i<stop;i++) pixels[i]=col
          else for(;i<stop;i++) {
            const bg=pixels[i]
            pixels[i]=((((bg&0xff00ff)*(256-k)+rb)>>>8)&0xff00ff)|
              ((((bg&0xff00)*(256-k)+g)>>>8)&0xff00)
          }
        } else {
          let q=a[2]+dq*(y-a[1])+slope*(left-x)
          for(;i<stop;i++,q+=slope) {
            if(q<=depth[i]) continue
            if(opacity===1) depth[i]=q
            pixels[i]=opacity===1?col:blend(pixels[i],col,opacity)
          }
        }
      }
    }
  }
  // Opaque terrain is the hot path. Use a single incremental scanline loop.
  solid(a,b,c,col) {
    if(a[1]>b[1]) {const t=a; a=b; b=t}
    if(b[1]>c[1]) {const t=b; b=c; c=t}
    if(a[1]>b[1]) {const t=a; a=b; b=t}
    const low=Math.max(0,Math.ceil(a[1])), high=Math.min(this.height,Math.ceil(c[1]))
    if(high<=low) return
    const w=this.width, pixels=this.pixels, depth=this.depth
    const du=(c[0]-a[0])/(c[1]-a[1]), dz=(c[2]-a[2])/(c[1]-a[1])
    const span=b[0]-a[0]-du*(b[1]-a[1])
    if(span===0) return
    const dq=(b[2]-a[2]-dz*(b[1]-a[1]))/span
    let u=a[0]+du*(low-a[1]), z=a[2]+dz*(low-a[1]), y=low
    for(let part=0;part<2;part++) {
      const p=part?b:a, next=part?c:b
      const limit=part?high:Math.min(high,Math.ceil(b[1]))
      if(y>=limit) continue
      const dv=(next[0]-p[0])/(next[1]-p[1])
      let v=p[0]+dv*(y-p[1])
      const left=span>0
      for(;y<limit;y++,u+=du,v+=dv,z+=dz) {
        if((u<0&&v<0)||(u>=w&&v>=w)) continue
        const start=Math.max(0,Math.ceil(left?u:v))
        const end=y*w+Math.min(w,Math.ceil(left?v:u))
        let q=z+dq*(start-u)
        for(let i=y*w+start;i<end;i++,q+=dq) {
          if(q>depth[i]) {
            depth[i]=q
            pixels[i]=col
          }
        }
      }
    }
  }
  face(points,col,opacity=1) {
    const cam=this.cam
    // The many small aircraft faces normally never touch the near plane.
    const {eye,forward,right,up,f,cx,cy}=cam
    const scratch=this.facePoints??=Array.from({length:20},()=>[0,0,0])
    let count=0
    for(;count<points.length;count++) {
      const v=points[count],a=v[0]-eye[0],b=v[1]-eye[1],c=v[2]-eye[2]
      const d=a*forward[0]+b*forward[1]+c*forward[2]
      if(d<1) break
      const p=scratch[count]??=[0,0,0]
      p[2]=1/d
      p[0]=cx+f*(a*right[0]+b*right[1]+c*right[2])*p[2]
      p[1]=cy-f*(a*up[0]+b*up[1]+c*up[2])*p[2]
    }
    if(count===points.length) {
      for(let i=2;i<count;i++) this.triangle(scratch[0],scratch[i-1],scratch[i],col,opacity)
      return
    }
    let last=cam.local(points[points.length-1])
    const projected=[]
    for(const v of points) {
      const p=cam.local(v)
      if ((p[2]<1)!==(last[2]<1)) {
        const t=(1-last[2])/(p[2]-last[2])
        projected.push(cam.screen([last[0]+t*(p[0]-last[0]), last[1]+t*(p[1]-last[1]),1]))
      }
      if(p[2]>=1) projected.push(cam.screen(p))
      last=p
    }
    for(let i=2;i<projected.length;i++) {
      if(opacity===1) this.solid(projected[0],projected[i-1],projected[i],col)
      else this.triangle(projected[0],projected[i-1],projected[i],col,opacity)
    }
  }
  // Screen-aligned fir crowns. Keep the trunks vertical through camera roll.
  forest(trees) {
    const {cam,width,height}=this
    const {eye,forward,right,up,f}=cam
    for(const [x,y,z,h,green,dark,lit] of trees) {
      const a=x-eye[0],b=y-eye[1],c=z-eye[2]
      const d=a*forward[0]+b*forward[1]+c*forward[2]
      if(d<1||d>(this.live?1130*this.detail:2100)) continue
      const q=1/d,k=f*q,H=k*h
      const u=cam.cx+k*(a*right[0]+b*right[1]+c*right[2])
      const v=cam.cy-k*(a*up[0]+b*up[1]+c*up[2])
      if(u < -H||u>width+H||v < -H*.25||v>height+H) continue
      const fog=.75*smooth(80,2250,d)
      const point=(s,t)=>[u+H*(s+right[1]*t),v-H*up[1]*t,q]
      const shade=blend(dark,0x99b9d9,fog),sun=blend(lit,0xb2cbde,fog)
      if(H<(this.high?16:24)) {
        this.solid(point(-.21,-.06),point(.21,-.06),point(0,1),blend(green,0x99b9d9,fog))
        continue
      }
      this.solid(point(-.045,-.12),point(.045,-.12),point(0,.5),0x412b29)
      const tiers=H>40?(this.high?4:3):2
      for(let j=tiers-1;j>=0;j--) {
        const t=.087+j*.66/tiers,w=.23-j*.18/tiers
        const top=point(0,1-(tiers-1-j)*.72/tiers),mid=point(-.018,t-.05)
        this.solid(point(-w,t),mid,top,shade)
        this.solid(mid,point(w,t+.05),top,j===tiers-1?sun:blend(green,0x99b9d9,fog))
      }
    }
  }
  // Cull whole map tiles, then project each vertex once, even on shared edges.
  tile(tile) {
    const drift=tile.cloud?this.time*2.3:0
    const {cam}=this, r=tile.radius
    const a=tile.center[0]-cam.eye[0]+drift,b=tile.center[1]-cam.eye[1],c=tile.center[2]-cam.eye[2]
    const {right,up,forward}=cam
    const z=forward[0]*a+forward[1]*b+forward[2]*c
    if(z<-r||z>tile.range+r) return
    const x=right[0]*a+right[1]*b+right[2]*c,y=up[0]*a+up[1]*b+up[2]*c
    if(this.live) {
      // Signed distances to the four side planes, including an off-centre camera.
      if(x < -this.left*z-this.leftRadius*r||x>this.right*z+this.rightRadius*r||
         y < -this.bottom*z-this.bottomRadius*r||y>this.top*z+this.topRadius*r) return
      if(tile.range<3000&&z>Math.min(tile.range,1270)*this.detail+r) return
      if(tile.cloud&&z>6700) return
      if(tile.far&&z>720*this.detail+r) tile=tile.far
    } else if(Math.abs(x)>(this.width*.5+Math.abs(cam.cx-this.width*.5))*z/cam.f+2*r||Math.abs(y)>cam.cy*z/cam.f+2*r) return
    if(tile.trim&&!this.high&&z>r+145) return
    if(tile.trees) {
      this.forest(tile.trees)
      if(z>r+(this.live?480*this.detail:950)) return
    }
    const {xyz,vertices,faces,projected,clip,bands}=tile
    const cull=tile.terrain||tile.cloud
    const o=cam.eye,f=cam.forward
    for(let i=0,j=0;i<projected.length;i++,j+=3) {
      const a=xyz[j]-o[0]+drift,b=xyz[j+1]-o[1],c=xyz[j+2]-o[2],p=projected[i]
      const d=f[0]*a+f[1]*b+f[2]*c
      p[2]=d<1?-1:1/d
      p[0]=cam.cx+cam.f*p[2]*(right[0]*a+right[1]*b+right[2]*c)
      p[1]=cam.cy-cam.f*p[2]*(up[0]*a+up[1]*b+up[2]*c)
      clip[i]=d<1?16:(p[0]<0?1:p[0]>this.width?2:0)|(p[1]<0?4:p[1]>this.height?8:0)
    }
    for(let i=0;i<faces.length;i+=4) {
      const ia=faces[i],ib=faces[i+1],ic=faces[i+2]
      if(clip[ia]&clip[ib]&clip[ic]) continue
      const a=projected[ia],b=projected[ib],c=projected[ic]
      let col=faces[i+3]
      if(a[2]<0||b[2]<0||c[2]<0) {
        if(a[2]>0||b[2]>0||c[2]>0) {
          const poly=[vertices[faces[i]],vertices[faces[i+1]],vertices[faces[i+2]]]
          this.face(drift?poly.map(v=>add(v,[drift,0,0])):poly,col)
        }
        continue
      }
      if(cull&&(b[0]-a[0])*(c[1]-a[1])>=(c[0]-a[0])*(b[1]-a[1])) continue
      if(Math.ceil(a[1])===Math.ceil(b[1])&&Math.ceil(a[1])===Math.ceil(c[1])) continue
      if(!tile.cloud) {
        const fog=mist[bands[i>>2]]
        const j=3*Math.min(1023,.375/(a[2]+b[2]+c[2])|0),k=fog[j]
        col=(((col&0xff00ff)*k+fog[j+1])>>>8&0xff00ff)|
            (((col&0xff00)*k+fog[j+2])>>>8&0xff00)
      }
      this.solid(a,b,c,col)
    }
  }
  rect(x,y,w,h,col,alpha=1) {
    const start=Math.max(0,Math.round(x)),end=Math.min(this.width,Math.round(x+w))
    const limit=Math.min(this.height,Math.round(y+h))
    if(start>=end) return
    for(let j=Math.max(0,Math.round(y));j<limit;j++) {
      const k=j*this.width
      if(alpha===1) this.pixels.fill(col,k+start,k+end)
      else for(let i=k+start;i<k+end;i++) this.pixels[i]=blend(this.pixels[i],col,alpha)
    }
  }
  poly(points,col,alpha=1) {
    for(let i=2;i<points.length;i++) this.triangle(points[0],points[i-1],points[i],col,alpha,true)
  }
  line(x,y,u,v,width,col,alpha=1) {
    const scale=width/(2*Math.hypot(x-u,y-v)||1)
    const a=(y-v)*scale,b=(u-x)*scale
    this.poly([[x+a,y+b],[u+a,v+b],[u-a,v-b],[x-a,y-b]],col,alpha)
  }
  disc(x,y,r,col,alpha=1) {
    for(let j=Math.max(0,Math.ceil(y-r));j<=Math.min(this.height-1,y+r);j++) {
      const d=Math.sqrt(Math.max(0,r*r-(j-y)**2))
      this.rect(x-d,j,2*d,1,col,alpha)
    }
  }
  glow(x,y,r,col,alpha=1) {
    if(r<=0||!alpha) return
    const w=this.width,pixels=this.pixels,inv=1/(r*r)
    // Skip the invisible fringe. Large live blooms share one intensity
    // per pair without reducing the resolution of navigation lights.
    const edge=1-Math.sqrt(Math.sqrt(1/(256*alpha)))
    const stride=this.live&&r>30?2:1
    for(let j=Math.max(0,Math.ceil(y-r));j<Math.min(this.height,y+r);j++) {
      const row=1-(j-y)*(j-y)*inv
      if(row<=1-edge) continue
      const span=r*Math.sqrt(row+edge-1)
      const end=Math.min(w,Math.ceil(x+span))
      for(let i=Math.max(0,Math.ceil(x-span));i<end;i+=stride) {
        const d=row-(i-x)*(i-x)*inv
        const k=i+j*w,t=alpha*d*d*d*d
        pixels[k]=blend(pixels[k],col,t)
        if(stride===2&&i+1<end) pixels[k+1]=blend(pixels[k+1],col,t)
      }
    }
  }
  rgba(out) {
    if(this.output!==out) {
      this.output=out
      this.words=new Uint32Array(out.buffer,out.byteOffset,this.pixels.length)
    }
    const words=this.words
    for(let i=0;i<this.pixels.length;i++) {
      const c=this.pixels[i]
      words[i]=0xff000000|(c&255)<<16|(c&65280)|(c>>16)
    }
  }
}

export class Mesh {
  constructor(range=12000) {
    this.range=range
    this.vertices=[]
    this.projected=[]
    this.faces=[]
    this.index=new Map()
    this.min=[Infinity,Infinity,Infinity]
    this.max=this.min.map(x=>-x)
  }
  vertex(v) {
    let i=this.index.get(v)
    if(i!==undefined) return i
    this.include(v)
    i=this.vertices.push(v)-1
    this.projected.push([0,0,0])
    this.index.set(v,i)
    return i
  }
  include(v) {
    for(let j=0;j<3;j++) {
      this.min[j]=Math.min(this.min[j],v[j])
      this.max[j]=Math.max(this.max[j],v[j])
    }
  }
  face(col,...points) {
    const a=this.vertex(points[0])
    let b=this.vertex(points[1])
    for(let i=2;i<points.length;i++) {
      const c=this.vertex(points[i])
      this.faces.push(a,b,c,col)
      b=c
    }
  }
  finish() {
    this.center=this.min.map((v,i)=>(v+this.max[i])*.5)
    this.radius=Math.hypot(...add(this.center,this.min,-1))
    this.xyz=new Float64Array(this.vertices.length*3)
    for(let i=0;i<this.vertices.length;i++) this.xyz.set(this.vertices[i],3*i)
    this.clip=new Uint8Array(this.vertices.length)
    this.bands=new Uint8Array(this.faces.length/4)
    for(let i=0;i<this.faces.length;i+=4) {
      const y=j=>this.vertices[this.faces[i+j]][1]
      this.bands[i>>2]=clamp((y(0)+y(1)+y(2))/315,0,3)
    }
    this.faces=Uint32Array.from(this.faces)
    this.index=null
    return this
  }
}
