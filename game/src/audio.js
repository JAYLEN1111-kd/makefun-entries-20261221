// All loops and one-shot voices share a master fader and are built once,
// in the gesture handler. The flight loop only updates AudioParams.
export class Sound {
  muted=false
  start() {
    const Context=window.AudioContext||window.webkitAudioContext
    if(!Context) return
    if(!this.ctx) {
      const a=this.ctx=new Context()
      const gain=dest=>{
        const g=a.createGain()
        g.gain.value=0
        g.connect(dest)
        return g
      }
      // Leave headroom for an impact over the engine and warning tones.
      const guard=a.createDynamicsCompressor()
      guard.threshold.value=-10
      guard.knee.value=8
      guard.ratio.value=12
      guard.attack.value=.003
      guard.release.value=.18
      guard.connect(a.destination)
      const master=gain(guard)
      this.master=master.gain
      this.master.value=this.muted?0:.62
      const filter=(hz,type='lowpass')=>{
        const f=a.createBiquadFilter()
        f.type=type
        f.frequency.value=hz
        return f
      }
      const noise=a.createBufferSource()
      noise.buffer=a.createBuffer(1,a.sampleRate*3,a.sampleRate)
      const samples=noise.buffer.getChannelData(0)
      for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1
      noise.loop=true
      noise.start()
      const voice=(source,dest=master)=>{
        const g=gain(dest)
        source.connect(g)
        return {pitch:source.frequency,level:g.gain}
      }
      const wash=(hz,type)=>{
        const f=filter(hz,type)
        noise.connect(f)
        return voice(f)
      }
      this.air=wash(800,'bandpass')
      this.roll=wash(140)
      this.roar=wash(500)
      this.jet=wash(260)
      this.buffet=wash(170)
      this.impact=wash(500)
      this.servo=wash(740,'bandpass')
      this.tire=wash(2200,'bandpass')
      const turbine=filter(320)
      this.gain=gain(master)
      turbine.connect(this.gain)
      this.engine=[1,1.024,2.01].map((ratio,i)=>{
        const osc=a.createOscillator()
        osc.type=i===0?'sawtooth':'triangle'
        osc.connect(turbine)
        osc.start()
        return {osc,ratio}
      })
      const tone=(type='sine')=>{
        const osc=a.createOscillator()
        osc.type=type
        osc.start()
        return voice(osc)
      }
      this.voices=Array.from({length:6},()=>tone())
      this.thump=tone()
      this.motor=tone('triangle')
      this.chirp=tone()
      this.button=tone()
      this.effects=[...this.voices,this.impact,this.servo,this.tire,this.thump,this.motor,this.chirp]
    }
    if(['suspended','interrupted'].includes(this.ctx.state)) this.ctx.resume()?.catch(()=>{})
  }
  fade(voices) {
    const now=this.ctx.currentTime
    for(const {level} of voices) {
      level.cancelScheduledValues(now)
      level.setTargetAtTime(0,now,.006)
    }
  }
  // Pitch sweeps work for both oscillator tones and filtered noise.
  play(voice,from,to,peak,duration,delay=0,attack=.008) {
    if(!this.ctx||this.muted) return
    const {pitch,level}=voice
    const now=this.ctx.currentTime,t=now+delay
    pitch.cancelScheduledValues(now)
    pitch.setValueAtTime(from,t)
    pitch.exponentialRampToValueAtTime(to,t+duration)
    level.cancelScheduledValues(now)
    level.setValueAtTime(0,now)
    level.setValueAtTime(0,t)
    level.linearRampToValueAtTime(peak,t+attack)
    level.exponentialRampToValueAtTime(.0001,t+duration)
    level.setValueAtTime(0,t+duration+.005)
  }
  click() {
    this.play(this.button,950,480,.052,.047)
  }
  chime(notes) {
    if(!this.ctx||this.muted) return
    // Cancel pending higher notes if the player restarts during a result.
    this.fade(this.voices)
    notes.forEach((hz,i)=>this.play(this.voices[i],hz,hz,.09,.38,i*.105))
  }
  sync(p) {
    if(!this.ctx) return
    const now=this.ctx.currentTime
    const same=this.flight===p,live=p.mode==='fly',active=live&&!this.muted
    if(this.muted!==this.silent) {
      this.master.setTargetAtTime(this.muted?0:.62,now,.008)
      if(this.muted) this.fade([...this.effects,this.button])
      this.silent=this.muted
    }
    if(!same||this.mode==='fly'&&(p.mode==='pause'||p.mode==='help')) this.fade(this.effects)
    if(!same&&live) this.chime([392,587,784])
    if(same&&!this.muted) {
      const lost=p.mode==='lost'&&this.mode==='fly'
      const crash=p.crashes>this.crashes||lost&&!['Time expired','Outside course','Course incomplete','Wrong runway'].includes(p.reason)
      if(crash) {
        this.play(this.impact,4100,110,.64,1.65)
        this.play(this.thump,127,27,.24,1.1)
      }
      if(lost) this.chime([196,155,98])
      else if(p.mode==='won'&&this.mode==='fly') this.chime([392,494,587,784,988,1175])
      else if(live&&this.mode==='fly'&&!crash) {
        if(p.burning&&!this.burning) {
          this.play(this.impact,2400,240,.44,.59)
          this.play(this.thump,112,36,.17,.43)
        }
        if(this.flaps!==p.flaps||this.gear!==p.gear) {
          const gear=this.gear!==p.gear,down=gear?p.gear:p.flaps
          this.play(this.motor,down?290:145,down?115:330,.055,gear?.94:.56,0,.13)
          this.play(this.servo,gear?580:1050,290,.26,.25,gear?.53:.28)
        }
        if(p.phase==='rollout'&&this.phase==='air') {
          this.play(this.chirp,1540,480,.078,.29)
          this.play(this.tire,3200,670,.24,.41)
        }
        if(p.rings>this.rings) this.chime([659,988])
        if(p.phase==='air'&&p.stalled&&!this.stalled) this.chime([206,206,206])
      }
    }
    this.flight=p
    this.mode=p.mode
    this.burning=p.burning
    this.gear=p.gear
    this.flaps=p.flaps
    this.phase=p.phase
    this.rings=p.rings
    this.stalled=p.stalled
    this.crashes=p.crashes
    const speed=Math.min(1,p.speed/100),power=p.throttle
    this.air.pitch.setTargetAtTime(610+1230*speed,now,.14)
    this.air.level.setTargetAtTime(active?.14*speed*speed:0,now,.12)
    this.roll.level.setTargetAtTime(active&&p.phase!=='air'?Math.min(.35,.27*speed+.24*p.shake):0,now,.04)
    this.roar.pitch.setTargetAtTime(310+1250*power*power+320*speed,now,.11)
    this.roar.level.setTargetAtTime(active?.052+.14*power+.03*speed:0,now,.09)
    this.jet.level.setTargetAtTime(active&&p.burning?.47:0,now,.07)
    const buffet=active&&p.phase==='air'&&p.stalled
    this.buffet.level.setTargetAtTime(buffet?.34+.27*Math.sin(p.elapsed*48):0,now,.016)
    this.gain.gain.setTargetAtTime(active?.044+power*.036:0,now,.055)
    for(const {osc,ratio} of this.engine)
      osc.frequency.setTargetAtTime((36+p.speed*.38+31*power)*ratio,now,.08)
  }
}
