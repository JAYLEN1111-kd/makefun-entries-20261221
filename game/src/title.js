import {plume} from './exhaust.js'
import {blend,smooth} from './math.js'

function localImage(file) {
  return new Promise((resolve,reject)=>{
    const image=new Image()
    image.onload=()=>{
      try {
        const canvas=document.createElement('canvas')
        const w=canvas.width=image.naturalWidth,h=canvas.height=image.naturalHeight
        const ctx=canvas.getContext('2d')
        ctx.drawImage(image,0,0)
        resolve(ctx.getImageData(0,0,w,h))
      } catch(error) { reject(error) }
    }
    image.onerror=reject
    image.src=new URL('../assets/'+file,import.meta.url).href
  })
}

// Keep the procedural scene until both layers can replace it in one frame.
export async function loadTitleArt() {
  if(typeof Image==='undefined') return null
  try {
    const [valley,plane]=await Promise.all([
      localImage('valley_backdrop.jpg'),localImage('plane_sprite.png')
    ])
    return (raster,sprite)=>paintScene(raster,valley,sprite?plane:null)
  } catch {
    return null
  }
}

// Sample native RGBA layers in the supersampled framebuffer, including in Node.
function layer(r,image,x,y,w,h,aircraft=false) {
  const {width,height,data}=image
  const endX=Math.min(r.width,x+w),endY=Math.min(r.height,y+h)
  for(let j=Math.max(0,Math.ceil(y));j<endY;j++) {
    const row=Math.floor((j-y)*height/h)*width
    for(let i=Math.max(0,Math.ceil(x));i<endX;i++) {
      const k=(row+Math.floor((i-x)*width/w))*4
      if(!data[k+3]) continue
      // Leave the backdrop visible behind the two baked peach cones.
      // Only the exhaust has a red channel this bright aft of the lips.
      if(aircraft&&data[k]>230) {
        const a=(i-x)/w,b=(j-y)/h
        if(b>.51&&((a<.225&&b<.61)||(b>.56&&a<.334))) continue
      }
      const c=data[k]<<16|data[k+1]<<8|data[k+2],idx=j*r.width+i
      r.pixels[idx]=data[k+3]===255?c:blend(r.pixels[idx],c,data[k+3]/255)
    }
  }
}
export function paintScene(r,valley,plane) {
  const {width:w,height:h}=r
  const scale=Math.max(w/valley.width,h/valley.height)
  const vw=valley.width*scale,vh=valley.height*scale
  layer(r,valley,(w-vw)/2,(h-vh)/2,vw,vh)
  for(let y=0;y<h;y++) {
    const t=y/h
    r.rect(0,y,w,1,0x041334,.67*(1-smooth(.12,.43,t))+.58*smooth(.67,1,t))
  }
  const sx=w*.5+vw*.226,sy=h*.5-vh*.39
  r.glow(sx,sy,h*.52,0xff9c48,.54)
  r.glow(sx,sy,h*.19,0xffffc8,.94)
  r.disc(sx,sy,h*.029,0xffffed)
  if(!plane) return true
  const portrait=r.view?.portrait
  const size=portrait?Math.min(h*.52,w*.94):Math.min(h*.91,w*.61)
  const x=w*(portrait?.46:.665)+size*.084,y=h*(portrait?.29:.40)
  r.glow(x,y,size*.57,0x092043,.6)
  layer(r,plane,x-size/2,y-size/2,size,size,true)
  const unit=size/768
  for(const [side,dx,dy,radius] of [[-1,-210,37,26],[1,-126,81,28]]) {
    const u=x+unit*dx,v=y+unit*dy
    plume(r,u,v,u-184*unit,v+64*unit,radius*unit,side,0,1,true)
  }
  for(const s of [-1,1]) {
    const u=x+s*size*.415,v=y+s*size*.184+size*.029
    r.glow(u,v,size*.04,s<0?0xff4a21:0x38ffea,.95)
    r.disc(u,v,h*.0035,0xffffff)
  }
  return true
}
