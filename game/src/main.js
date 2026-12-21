import {kits} from './aero.js'
import {budgets,Quality} from './quality.js'
import {Raster} from './raster.js'
import {buildWorld,render,resolve} from './render.js'
import {clamp} from './math.js'
import {newFlight,retryGate,update,missions,finishFree,toggleBurner} from './physics.js'
import {pose,hasShot} from './shots.js'
import {device} from './device.js'
import {input} from './input.js'
import {Sound} from './audio.js'
import {loadTitleArt} from './title.js'

const canvas=document.querySelector('canvas')
const status=document.querySelector('#status')
const context=canvas.getContext('2d',{alpha:false})
const shot=new URLSearchParams(location.search).get('shot')
const frozen=hasShot(shot)
const world=buildWorld()
const sound=new Sound()
let flight=pose(frozen?shot:'title')
let previous='title',best=0,dirty=true,last=0
let titleArt,lastStatus
let touch=!!(globalThis.navigator?.maxTouchPoints||window.matchMedia?.('(pointer: coarse)').matches)
const quality=new Quality(touch)
let view,dpr
function measure() {
  const style=window.getComputedStyle?.(document.body)
  const pad=side=>parseFloat(style?.['padding'+side])||0
  view=device(Math.max(1,innerWidth),Math.max(1,innerHeight),touch,{
    top:pad('Top'),left:pad('Left'),bottom:pad('Bottom'),right:pad('Right')
  })
  dpr=globalThis.devicePixelRatio||1
  quality.limit(touch,view.width*view.height*dpr*dpr)
}
measure()
async function fullscreen() {
  const root=document.documentElement
  try {
    if(document.fullscreenElement) await document.exitFullscreen()
    else if(root.requestFullscreen) await root.requestFullscreen()
    else if(document.webkitFullscreenElement) document.webkitExitFullscreen()
    else root.webkitRequestFullscreen?.()
  } catch { /* Embedded browsers may disallow fullscreen. Keep playing. */ }
}
// Keep flight buffers and glyphs across pause/help and menu transitions.
const cockpit={},menu={}
const bestKey=()=>flight.id==='race'?'alpine-rush-best':'alpine-rush-best-'+flight.id
function readBest() {
  best=0
  try { best=Number(localStorage.getItem(bestKey()))||0 } catch {}
}
readBest()
function select(name) {
  let m=missions.indexOf(flight.mission),k=kits.indexOf(flight.kit)
  if(name==='ArrowUp') m--
  if(name==='ArrowDown') m++
  if(name==='ArrowLeft') k--
  if(name==='ArrowRight') k++
  if(name.startsWith('Digit')) {
    const n=Number(name.slice(-1))
    if(n<=5) m=n-1
    else k=n-6
  }
  flight=pose('title',missions[(m+missions.length)%missions.length].id,kits[(k+kits.length)%kits.length])
  readBest()
}

function draw(start,interval) {
  const live=flight.mode==='fly'&&!frozen
  const budget=frozen?1600000:live?budgets[quality.tier]:touch?320000:580000
  const scale=Math.min(dpr,Math.sqrt(budget/(view.width*view.height)))
  const width=Math.max(1,Math.round(view.width*scale)),height=Math.max(1,Math.round(view.height*scale))
  const samples=frozen?2:1
  const buffer=live?cockpit:menu
  if(width!==canvas.width) canvas.width=width
  if(height!==canvas.height) canvas.height=height
  if(buffer.raster?.width!==width*samples||buffer.raster.height!==height*samples) {
    buffer.raster=new Raster(width*samples,height*samples)
    buffer.raster.live=!frozen
    buffer.frame=context.createImageData(width,height)
  }
  const {raster,frame}=buffer
  if(raster.view?.portrait!==view.portrait) raster.titleKit=null
  raster.view=view
  raster.stick=controls?.read()
  render(raster,world,flight,sound.muted,best,titleArt)
  resolve(raster,frame.data,samples)
  context.putImageData(frame,0,0)
  const message=flight.mode+' '+flight.rings+' rings. '+flight.reason+' '+flight.mission.name+' / '+flight.kit.name+' / '+(flight.flaps?'flaps down':'flaps up')
    +(flight.burning?' / afterburner on':flight.cooling?' / cooling':'')
  if(message!==lastStatus) status.textContent=lastStatus=message
  if(live) quality.record(performance.now()-start,view.width*view.height*dpr*dpr,interval)
  dirty=false
}
function action(name,value) {
  if(name!=='throttle'&&name!=='mute'&&name!=='more'&&name!=='less') sound.click()
  if(name==='fullscreen') return fullscreen()
  if(name==='touch') {
    touch=!touch
    resize()
    return
  }
  if(name==='throttle') {
    if(flight.mode==='fly') flight.throttle=value
    return
  }
  const mode=flight.mode
  if(name==='mute') sound.muted=!sound.muted
  else if(name==='retry'&&mode==='pause'&&flight.phase==='air'&&flight.id!=='free') {
    flight.mode='fly'
    retryGate(flight)
  }
  else if(name==='menu'||name==='escape'&&['pause','won','lost'].includes(mode)||
    mode==='title'&&/^(Arrow|Digit)/.test(name)) select(name)
  else if(name==='restart'||name==='start'&&['title','lost','won'].includes(mode)) {
    flight=newFlight(flight.id,flight.kit)
  } else if(name==='help'||mode==='help'&&['escape','start','pause'].includes(name)) {
    if(mode==='help') flight.mode=previous
    else {
      previous=mode
      flight.mode='help'
    }
  } else if(['pause','escape','start'].includes(name)&&['fly','pause'].includes(mode)) {
    flight.mode=mode==='fly'?'pause':'fly'
  } else if(mode==='fly') {
    if(name==='burner') toggleBurner(flight)
    if(name==='flaps') flight.flaps=!flight.flaps
    if(name==='finish') finishFree(flight)
    if(name==='retry') retryGate(flight)
    if(name==='more'||name==='less') flight.throttle=clamp(flight.throttle+(name==='more' ? .05 : -.05))
  }
  if(mode!==flight.mode||name==='restart') {
    controls.reset()
    canvas.style.cursor=flight.mode==='fly'?'crosshair':'default'
    last=0
  }
  sound.sync(flight)
  dirty=true
}
const controls=frozen?null:input(canvas,()=>flight.mode,action,()=>flight.id==='free',()=>view,()=>flight.phase==='air',()=>sound.start())
function tick(now) {
  const start=performance.now()
  if(dpr!==(globalThis.devicePixelRatio||1)) resize()
  // update() subdivides at 90 Hz. Never chase more than six missed steps.
  const interval=last?now-last:0
  const dt=clamp(interval*.001,0,6/90)
  last=now
  if(flight.mode==='fly') {
    update(flight,controls.read(),dt)
    if(flight.mode==='won'||flight.mode==='lost') {
      controls.reset()
      canvas.style.cursor='default'
      if(flight.mode==='won'&&flight.score>best) {
        best=flight.score
        try { localStorage.setItem(bestKey(),String(best)) } catch {}
      }
    }
    sound.sync(flight)
    dirty=true
  }
  if(dirty) draw(start,interval)
  requestAnimationFrame(tick)
}
function resize() {
  measure()
  controls?.reset()
  last=0
  if(frozen) draw()
  else dirty=true
}
window.addEventListener('resize',resize)
document.addEventListener?.('fullscreenchange',resize)
document.addEventListener?.('webkitfullscreenchange',resize)
if(flight.mode==='title') loadTitleArt().then(art=>{
  if(!art) return
  titleArt=art
  if(flight.mode!=='title') return
  if(frozen) draw()
  else dirty=true
})
if(frozen) draw()
else requestAnimationFrame(tick)
