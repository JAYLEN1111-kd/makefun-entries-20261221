import {kits} from './aero.js'
import {grade,particles,snow} from './effects.js'
import {clouds,sky,sunlight,water} from './sky.js'
import {landscape} from './terrain.js'
import {scenery,approachLights,landingDeck} from './scenery.js'
import {rings} from './rings.js'
import {aircraft} from './aircraft.js'
import {hud} from './hud.js'

export function buildWorld() {
  const hills=landscape()
  const world=[...clouds(),...hills,...scenery()]
  world.snow=hills.flatMap(tile=>tile.vertices.filter(([x,y,z])=>y>500&&(x+z*7)%37===0))
  world.deck=landingDeck()
  return world
}
export function render(r,world,p,muted,best,titleArt,mark) {
  r.begin(p)
  // Selection changes only the overlay until the aircraft or dimensions change.
  if(p.mode==='title'&&titleArt) {
    if(r.titleKit===p.kit&&r.titleArt===titleArt) {
      r.pixels.set(r.titlePixels)
      return hud(r,p,muted,best)
    }
    titleArt(r,p.kit===kits[0])
    if(p.kit!==kits[0]) aircraft(r,{...p,bank:0,pitch:0,yaw:0},0)
    grade(r)
    if(r.live) {
      r.titleKit=p.kit
      r.titleArt=titleArt
      r.titlePixels??=new Uint32Array(r.pixels.length)
      r.titlePixels.set(r.pixels)
    }
    return hud(r,p,muted,best)
  }
  const sun=sky(r)
  mark?.()
  for(const tile of world) r.tile(tile)
  if(p.id==='precision') r.tile(world.deck)
  mark?.()
  water(r,p.elapsed)
  mark?.()
  snow(r,p.elapsed,world.snow)
  sunlight(r,sun)
  mark?.()
  approachLights(r,p)
  rings(r,p)
  particles(r,p)
  aircraft(r,p,p.elapsed)
  mark?.()
  grade(r,p.stress)
  mark?.()
  hud(r,p,muted,best)
  mark?.()
}

// Box filtering for the static presentation frames.
export function resolve(r,bytes,scale) {
  if(scale===1) return r.rgba(bytes)
  let i=0
  for(let y=0;y<r.height;y+=scale) for(let x=0;x<r.width;x+=scale) {
    let red=0,green=0,blue=0
    for(let a=0;a<scale;a++) for(let b=0;b<scale;b++) {
      const c=r.pixels[(y+a)*r.width+x+b]
      red+=c>>16
      green+=c>>8&255
      blue+=c&255
    }
    bytes[i++]=red/(scale*scale)
    bytes[i++]=green/(scale*scale)
    bytes[i++]=blue/(scale*scale)
    bytes[i++]=255
  }
}
