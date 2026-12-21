// Emberfall Valley — procedural sound. No audio files: the engine,
// wind, chimes and the bad noises are all synthesised with WebAudio.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.burnerGain = null;
  }

  // Browsers insist on a user gesture; main.js calls this on the
  // first key press or click.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    // Engine: two detuned saws through a lowpass, pitch follows RPM.
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    engineFilter.connect(this.engineGain).connect(ctx.destination);
    this.engineFilter = engineFilter;
    this.engineOsc = [];
    for (const detune of [0, 7, -11]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      osc.detune.value = detune;
      osc.connect(engineFilter);
      osc.start();
      this.engineOsc.push(osc);
    }

    // Wind and burner share one looping noise buffer, filtered apart.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;   // pinkish, less hiss
      data[i] = last * 1.6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 650;
    windFilter.Q.value = 0.55;
    this.windFilter = windFilter;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter).connect(this.windGain).connect(ctx.destination);

    const burnerFilter = ctx.createBiquadFilter();
    burnerFilter.type = 'lowpass';
    burnerFilter.frequency.value = 300;
    this.burnerGain = ctx.createGain();
    this.burnerGain.gain.value = 0;
    noise.connect(burnerFilter).connect(this.burnerGain).connect(ctx.destination);
    noise.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && muted) {
      const t = this.ctx.currentTime;
      this.engineGain.gain.linearRampToValueAtTime(0, t + 0.1);
      this.windGain.gain.linearRampToValueAtTime(0, t + 0.1);
      this.burnerGain.gain.linearRampToValueAtTime(0, t + 0.1);
    }
  }

  // Called every frame with the live flight state.
  update(plane, flying) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpm = 42 + plane.throttle * 128 + (plane.burner ? 26 : 0);
    for (const osc of this.engineOsc) {
      osc.frequency.setTargetAtTime(rpm, t, 0.08);
    }
    this.engineFilter.frequency.setTargetAtTime(
      300 + plane.throttle * 1500, t, 0.1);
    this.engineGain.gain.setTargetAtTime(
      flying ? 0.028 + plane.throttle * 0.075 : 0, t, 0.12);
    const windLevel = flying
      ? Math.min(0.16, Math.pow(plane.speed / 190, 2) * 0.17) : 0;
    this.windGain.gain.setTargetAtTime(windLevel, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(
      420 + plane.speed * 4.4, t, 0.2);
    this.burnerGain.gain.setTargetAtTime(
      plane.burner ? 0.22 : 0, t, 0.09);
  }

  tone(freq, dur, type, gain, slideTo) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(
        slideTo, ctx.currentTime + dur);
    }
    g.gain.setValueAtTime(gain || 0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  ringChime(centred) {
    // A centred pass rings higher: the ear learns the line.
    const base = 660 + centred * 440;
    this.tone(base, 0.34, 'sine', 0.14);
    this.tone(base * 1.5, 0.42, 'sine', 0.09);
  }

  // The airframe buffets before the wing lets go: a low, uneven
  // rattle the pilot feels in the stick hand.
  stallBuffet() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.18;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1)
        * Math.sin((i / len) * Math.PI) * 0.8;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    const g = ctx.createGain();
    g.gain.value = 0.34;
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start();
  }

  uiClick() { this.tone(880, 0.07, 'triangle', 0.06); }
  warning() { this.tone(1180, 0.13, 'square', 0.045); }
  gearThump() { this.tone(88, 0.22, 'sine', 0.22, 46); }
  touchdownSmooth() {
    this.tone(392, 0.3, 'sine', 0.1);
    this.tone(587, 0.45, 'sine', 0.1);
  }

  crash() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.7;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 0.65);
    const g = ctx.createGain();
    g.gain.value = 0.5;
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start();
    this.tone(64, 0.8, 'sine', 0.3, 30);
  }
}
