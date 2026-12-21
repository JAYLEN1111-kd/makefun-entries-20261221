import {clamp} from './math.js'

// Keep safe-area geometry in CSS pixels. Hit testing and drawing use the
// same units even as adaptive resolution changes between pointer events.
export function device(width,height,touch,insets={}) {
  const {left=0,right=0,top=0,bottom=0}=insets
  const safeW=width-left-right,safeH=height-top-bottom
  const scale=Math.min(clamp(Math.min(safeW,safeH)/400,1,1.65),safeW/320,safeH/292)
  return {width,height,left,top,touch,scale,w:safeW/scale,h:safeH/scale,
    compact:touch||safeW<safeH*1.15,portrait:safeW<safeH*1.15}
}

export function controlsFor(view,mode,free,airborne=true) {
  const {w,h,portrait,touch}=view
  const boxes={}
  const center=w/2
  const add=(id,x,y,width,height=48)=>boxes[id]={x,y,width,height}
  if(mode==='title') {
    const width=Math.min(w-24,350)
    const x=portrait?center-width/2:14
    const y=portrait?Math.min(h-232,h-Math.min(342,h*.63)):h/2-102
    for(const [row,back,next] of [[0,'ArrowUp','ArrowDown'],[1,'ArrowLeft','ArrowRight']]) {
      const top=y+row*85
      add(back,x,top,48)
      add(next,x+width-48,top,48)
      add('cycle'+row,x+48,top,width-96)
    }
    add('help',x,y+174,104)
    add('start',x+112,y+174,width-112)
  } else if(mode==='help') add('help',center-91,h/2+Math.min(136,h/2-56),182)
  else if(mode==='fly') {
    add('pause',w-56,8,48)
    if(touch) {
      const d=clamp(Math.min(w*.39,h*.38),108,148)
      add('stick',12,h-d-14,d,d)
      add('throttle',w-65,h-d-17,54,d+6)
      add('brake',w-135,h-62,62)
      add('flaps',w-135,h-116,62)
    }
    if(free) add('finish',w-125,8,63)
  } else {
    const y=h/2+Math.min(h/2-58,132)
    const x=center-146
    add('menu',x,y,105)
    add('start',x+113,y,179)
    if(mode==='pause') {
      add('help',x,y-54,92)
      add('mute',x+100,y-54,92)
      add('restart',x+200,y-54,92)
      if(!free&&airborne) add('retry',x,y-108,292)
    }
  }
  return boxes
}

export function hitControl(view,mode,free,x,y,airborne) {
  x=(x-view.left)/view.scale
  y=(y-view.top)/view.scale
  for(const [name,b] of Object.entries(controlsFor(view,mode,free,airborne))) {
    if(x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height) {
      return {name:name==='cycle0'?'ArrowDown':name==='cycle1'?'ArrowRight':name,box:b}
    }
  }
}
