import {clamp} from './math.js'
import {layout,titleHit} from './hud.js'
import {hitControl} from './device.js'

const actions={Enter:'start',Space:'start',KeyR:'restart',KeyH:'help',Slash:'help',
  KeyT:'menu',KeyE:'finish',KeyF:'flaps',KeyP:'pause',Escape:'escape',KeyC:'retry',KeyM:'mute',
  ShiftLeft:'burner',ShiftRight:'burner',KeyG:'fullscreen',KeyV:'touch'}
const keys=['KeyB','KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown']

export function input(canvas,mode,action,canFinish,view,airborne,unlock=()=>{}) {
  const held=new Set(),pointers=new Map()
  let bank=0,pitch=0,brake=0,wheel=0
  function reset() {
    held.clear()
    pointers.clear()
    bank=pitch=brake=wheel=0
  }
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey) return
    if(!e.repeat) unlock()
    if(mode()==='title'&&/^(Arrow(Left|Right|Up|Down)|Digit[1-8])$/.test(e.code)) {
      e.preventDefault()
      if(!e.repeat) action(e.code)
      return
    }
    if(!actions[e.code]&&!keys.includes(e.code)) return
    e.preventDefault()
    if(e.repeat) return
    if(actions[e.code]) action(actions[e.code])
    else held.add(e.code)
  })
  window.addEventListener('keyup',e=>held.delete(e.code))
  function blur() {
    reset()
    if(mode()==='fly') action('pause')
  }
  window.addEventListener('blur',blur)
  document.addEventListener?.('visibilitychange',()=>{if(document.hidden) blur()})
  function hit(e) {
    const v=view()
    if(v.compact) return hitControl(v,mode(),canFinish(),e.clientX,e.clientY,airborne())
    const {s,w,h}=layout(v.width,v.height)
    const x=e.clientX/s,y=e.clientY/s
    let name
    if(mode()==='title') name=titleHit(w,h,x,y)
    else if(mode()==='fly') {
      if(x>=w-223&&x<w-77&&y>=23&&y<=84&&canFinish()) name='finish'
      else if(x>w-78&&y<100) name='pause'
      else if(y>h-64&&Math.abs(x-w/2)<173) name=x<w/2-74?'help':x<w/2+31?'pause':'mute'
    } else if(mode()==='help') name='help'
    else if(Math.abs(y-h/2-172)<20&&Math.abs(x-w/2)<155) name='menu'
    else name=mode()==='pause'?'pause':'start'
    return name?{name}:undefined
  }
  function move(e) {
    const p=pointers.get(e.pointerId)
    if(!p) {
      if(e.pointerType!=='touch') canvas.style.cursor=hit(e)?'pointer':mode()==='fly'?'crosshair':'default'
      return
    }
    const v=view()
    if(p.name==='throttle') {
      const y=(e.clientY-v.top)/v.scale
      action('throttle',clamp((p.box.y+p.box.height-16-y)/(p.box.height-49)))
    } else if(p.name==='stick') {
      const x=(e.clientX-p.x)/p.range,y=(p.y-e.clientY)/p.range
      const length=Math.hypot(x,y)
      const k=p.box?clamp((length-.08)/.92)/(length||1):1
      bank=clamp(x*k,-1,1)
      pitch=clamp(y*k,-1,1)
    }
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0) return
    unlock()
    e.preventDefault?.()
    const v=view()
    const {name,box}=hit(e)||{}
    if(name&&!['stick','throttle','brake'].includes(name)) return action(name)
    if(mode()!=='fly'||(!name&&v.touch&&e.pointerType==='touch')) return
    const p={name:name||'stick',box,x:e.clientX,y:e.clientY,range:Math.min(150,v.height*.2)}
    for(const active of pointers.values()) if(active.name===p.name) return
    if(name==='stick') {
      p.x=v.left+(box.x+box.width/2)*v.scale
      p.y=v.top+(box.y+box.height/2)*v.scale
      p.range=box.width*.37*v.scale
    }
    if(name==='brake') brake=1
    pointers.set(e.pointerId,p)
    canvas.setPointerCapture(e.pointerId)
    move(e)
  })
  canvas.addEventListener('pointermove',move)
  function release(e) {
    const id=e?.pointerId,p=pointers.get(id)
    if(p?.name==='stick') bank=pitch=0
    if(p?.name==='brake') brake=0
    pointers.delete(id)
  }
  for(const event of ['lostpointercapture','pointerup','pointercancel']) canvas.addEventListener(event,release)
  // Some mobile engines grant audio activation only on release.
  canvas.addEventListener('touchend',unlock)
  canvas.addEventListener('touchstart',e=>{
    unlock()
    e.preventDefault()
  },{passive:false})
  for(const event of ['touchmove','gesturestart','contextmenu'])
    canvas.addEventListener(event,e=>e.preventDefault(),{passive:false})
  canvas.addEventListener('wheel',e=>{
    if(mode()!=='fly'||e.ctrlKey) return
    e.preventDefault()
    // Accumulate fine trackpad deltas. A mouse detent changes power by 5%.
    const delta=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?100:1)
    if(delta*wheel<0) wheel=0
    wheel+=delta
    if(Math.abs(wheel)>=60) {
      action(wheel<0?'more':'less')
      wheel=0
    }
  },{passive:false})

  function read() {
    const down=(...keys)=>Number(keys.some(k=>held.has(k)))
    return {
      bank:down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')||bank,
      pitch:down('ArrowUp')-down('ArrowDown')||pitch,
      brake:brake||down('KeyB'),
      power:down('KeyW')-down('KeyS')
    }
  }
  return {read,reset}
}
