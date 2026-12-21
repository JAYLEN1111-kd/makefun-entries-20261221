// Emberfall Valley — game shell: input, sortie state machine, the
// frame loop with adaptive resolution, and screenshot staging.

import {
  createPlane, stepPlane, ringPassed, terrainHeight, RUNWAY,
} from './physics.js';
import {
  MODES, modeById, ringScore, landingScore, timeBonus, formatClock,
  sortieGrade,
} from './world.js';
import { Renderer } from './render.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('view');
const boot = document.getElementById('boot');
const flash = document.getElementById('flash');
const renderer = new Renderer(canvas);
const sound = new SoundBank();

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');

const state = {
  screen: 'title',           // title | flying | debrief
  selectedMode: 0,
  mode: MODES[0],
  plane: createPlane(MODES[0].spawn),
  phase: 'roll',             // roll | air | done
  ringIndex: 0,
  score: 0,
  timer: 0,
  time: 0,
  message: '',
  messageUntil: 0,
  paused: false,
  help: false,
  quality: 2,
  debrief: { headline: '', lines: [] },
  finished: false,
  get nextRing() {
    return this.mode.rings[this.ringIndex] || null;
  },
};

const keys = new Set();
const mouse = { x: 0, y: 0, active: false, down: false };
const touch = { steerX: 0, steerY: 0, throttle: null };
let prevPos = { x: 0, y: 0, z: 0 };
let warnCooldown = 0;
let endTimer = -1;

// ------------------------------------------------------------------
// Sortie lifecycle
// ------------------------------------------------------------------
function startSortie(modeId) {
  state.mode = modeById(modeId);
  state.plane = createPlane(state.mode.spawn);
  if (state.mode.id === 'landing') state.plane.flaps = true;
  state.ringIndex = 0;
  state.score = 0;
  state.timer = 0;
  state.finished = false;
  state.phase = state.plane.airborne ? 'air' : 'roll';
  state.screen = 'flying';
  state.paused = false;
  endTimer = -1;
  prevPos = { x: state.plane.x, y: state.plane.y, z: state.plane.z };
  renderer.updateCamera(state.plane, 0, true);
  say(state.plane.airborne
    ? 'On final — flaps set, mind the crosswind'
    : 'Throttle up with W, rotate at the green cue', 4.2);
}

function say(text, seconds) {
  state.message = text;
  state.messageUntil = state.time + (seconds || 2.6);
}

function finishSortie(headline, lines) {
  if (state.finished) return;
  state.finished = true;
  const grade = sortieGrade(state.score, state.mode);
  let best = 0;
  try {
    const key = 'emberfall-best-' + state.mode.id;
    best = Number(localStorage.getItem(key) || 0);
    if (state.score > best) {
      best = state.score;
      localStorage.setItem(key, String(best));
      lines.push('New personal best for this sortie.');
    } else if (best > 0) {
      lines.push('Personal best: ' + best.toLocaleString('en-US'));
    }
  } catch (err) { /* storage unavailable: the flight still counts */ }
  lines.push('Sortie grade: ' + grade);
  state.debrief = { headline, lines };
  endTimer = 1.15; // let the landing/crash read before the card
}

function showDebrief() {
  state.screen = 'debrief';
}

// ------------------------------------------------------------------
// Per-step game logic on top of the physics step
// ------------------------------------------------------------------
function readInput(dt) {
  const p = state.plane;
  let pitch = 0;
  let roll = 0;
  if (keys.has('ArrowUp')) pitch -= 1;    // push: nose down
  if (keys.has('ArrowDown')) pitch += 1;  // pull: nose up
  if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
  if (mouse.active && p.airborne) {
    roll += mouse.x * 1.15;
    pitch += -mouse.y * 1.05;
  }
  roll += touch.steerX * 1.2;
  pitch += -touch.steerY * 1.1;

  let throttleDelta = 0;
  if (keys.has('KeyW')) throttleDelta += 0.55;
  if (keys.has('KeyS')) throttleDelta -= 0.7;
  const input = {
    pitch: Math.max(-1, Math.min(1, pitch)),
    roll: Math.max(-1, Math.min(1, roll)),
    throttleDelta,
    burner: keys.has('ShiftLeft') || keys.has('ShiftRight') || mouse.down,
  };
  if (touch.throttle !== null) input.throttleSet = touch.throttle;
  void dt;
  return input;
}

function stepGame(dt) {
  const p = state.plane;
  prevPos = { x: p.x, y: p.y, z: p.z };
  const input = readInput(dt);
  p.brake = keys.has('KeyB');
  const events = stepPlane(p, input, dt, state.mode.wind);
  if (state.phase !== 'done') state.timer += dt;

  for (const ev of events) {
    if (ev === 'liftoff') {
      state.phase = 'air';
      say('Airborne — climb for the first gate', 2.6);
      sound.gearThump();
    } else if (ev === 'stall-start') {
      sound.warning();
    } else if (ev === 'burner-overheat') {
      say('Burner heat-soaked — let it cool', 2.4);
      sound.warning();
    } else if (ev === 'boundary') {
      if (state.time > warnCooldown) {
        say('Valley wall — turn back toward the river', 2.4);
        warnCooldown = state.time + 6;
      }
    } else if (ev === 'touchdown') {
      onTouchdown();
    }
  }

  // Gate check against the one ring that counts.
  const ring = state.nextRing;
  if (ring && p.airborne && !state.finished) {
    const res = ringPassed(prevPos, p, ring);
    if (res.passed) {
      const gained = ringScore(res.offset, ring.radius);
      state.score += gained;
      state.ringIndex += 1;
      const centred = 1 - res.offset / ring.radius;
      sound.ringChime(centred);
      flash.style.opacity = '1';
      setTimeout(() => { flash.style.opacity = '0'; }, 130);
      if (state.ringIndex >= state.mode.rings.length) {
        say('All gates clear +' + gained + ' — bring her home to the strip', 4);
      } else {
        say('Gate ' + state.ringIndex + ' clear +' + gained
          + (centred > 0.8 ? ' — dead centre!' : ''), 2.4);
      }
    }
  }

  // Stall warning beep and airframe buffet, throttled.
  if (p.stall && state.time > warnCooldown) {
    sound.warning();
    sound.stallBuffet();
    renderer.shake = Math.max(renderer.shake, 0.22);
    warnCooldown = state.time + 0.55;
  }

  // Rolling to a stop after a landing ends the sortie.
  if (state.phase === 'done' && !p.crashed && p.speed < 2.5 && endTimer < 0) {
    endTimer = 0.7;
  }
  if (endTimer > 0) {
    endTimer -= dt;
    if (endTimer <= 0) showDebrief();
  }
}

function onTouchdown() {
  const p = state.plane;
  const verdict = p.touchdown;
  renderer.shake = verdict.result === 'crash' ? 1.6
    : verdict.result === 'hard' ? 0.8 : 0.35;
  const gatesDone = state.ringIndex >= state.mode.rings.length;
  const lines = [];
  if (state.mode.rings.length) {
    lines.push('Gates ' + state.ringIndex + ' / ' + state.mode.rings.length
      + ' · time ' + formatClock(state.timer)
      + (state.mode.par ? ' (par ' + formatClock(state.mode.par) + ')' : ''));
  } else {
    lines.push('Flight time ' + formatClock(state.timer));
  }

  if (verdict.result === 'crash') {
    sound.crash();
    lines.push(verdict.inWater
      ? 'Ditched in the water at ' + Math.round(verdict.speed * 1.944) + ' kt.'
      : 'Impact at ' + verdict.sink.toFixed(1) + ' m/s sink. The valley wins this one.');
    lines.push('Tip: flaps (F) and a shallow flare make landings gentle.');
    finishSortie('CRASHED', lines);
    state.phase = 'done';
    return;
  }

  const landPts = landingScore(verdict, state.mode);
  state.score += landPts;
  const bonus = gatesDone ? timeBonus(state.timer, state.mode.par) : 0;
  if (bonus > 0) {
    state.score += bonus;
    lines.push('Under par: +' + bonus + ' time bonus');
  }
  lines.push('Touchdown ' + verdict.result + ' at '
    + verdict.sink.toFixed(1) + ' m/s sink, '
    + verdict.lateral.toFixed(0) + ' m off centreline: +' + landPts);
  if (verdict.result === 'smooth') sound.touchdownSmooth();
  else sound.gearThump();

  if (state.mode.id === 'landing') {
    const zone = state.mode.targetZone;
    const z = RUNWAY.z0 + verdict.along * (RUNWAY.z1 - RUNWAY.z0);
    const inZone = verdict.onStrip && z >= zone.z0 && z <= zone.z1;
    lines.push(inZone
      ? 'In the painted zone. Textbook approach.'
      : 'Outside the painted zone — aim for the amber paint.');
    finishSortie(verdict.result === 'smooth' ? 'GREASER!' : 'DOWN SAFE', lines);
  } else if (gatesDone || state.mode.rings.length === 0) {
    finishSortie(
      verdict.result === 'smooth' ? 'PERFECT SORTIE' : 'SORTIE COMPLETE',
      lines);
  } else {
    // Landed early with gates remaining: the run is over, kindly.
    lines.push('Landed with gates still standing — the clock stops here.');
    finishSortie('EARLY LANDING', lines);
  }
  state.phase = 'done';
}

// ------------------------------------------------------------------
// Input wiring
// ------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']
      .includes(e.code)) e.preventDefault();
  sound.unlock();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);

  if (state.screen === 'title') {
    if (e.code >= 'Digit1' && e.code <= 'Digit4') {
      state.selectedMode = Number(e.code.slice(-1)) - 1;
      sound.uiClick();
    } else if (e.code === 'ArrowLeft') {
      state.selectedMode = (state.selectedMode + MODES.length - 1) % MODES.length;
    } else if (e.code === 'ArrowRight') {
      state.selectedMode = (state.selectedMode + 1) % MODES.length;
    } else if (e.code === 'Enter' || e.code === 'Space') {
      startSortie(MODES[state.selectedMode].id);
    }
    return;
  }
  if (state.screen === 'debrief') {
    if (e.code === 'Enter' || e.code === 'Space') startSortie(state.mode.id);
    else if (e.code === 'Escape') state.screen = 'title';
    return;
  }
  // Flying.
  if (e.code === 'KeyF') {
    state.plane.flaps = !state.plane.flaps;
    say(state.plane.flaps ? 'Flaps down' : 'Flaps up', 1.4);
    sound.uiClick();
  } else if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    say(sound.muted ? 'Sound off' : 'Sound on', 1.4);
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    state.paused = !state.paused;
  } else if (e.code === 'KeyH') {
    state.help = !state.help;
  } else if (e.code === 'KeyR') {
    startSortie(state.mode.id);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  // Dead zone in the middle so the jet holds still hands-off.
  if (Math.abs(mouse.x) < 0.09) mouse.x = 0;
  if (Math.abs(mouse.y) < 0.09) mouse.y = 0;
  mouse.active = true;
});
canvas.addEventListener('mousedown', (e) => {
  sound.unlock();
  if (state.screen === 'title') {
    // Clicking a card picks it; clicking elsewhere launches.
    const u = window.innerHeight / 720;
    const cardW = Math.min(268 * u, window.innerWidth * 0.225);
    const gap = 14 * u;
    const totalW = cardW * MODES.length + gap * (MODES.length - 1);
    const startX = window.innerWidth / 2 - totalW / 2;
    const cardY = window.innerHeight * 0.585;
    if (e.clientY >= cardY && e.clientY <= cardY + 118 * u) {
      const idx = Math.floor((e.clientX - startX) / (cardW + gap));
      if (idx >= 0 && idx < MODES.length) {
        if (state.selectedMode === idx) startSortie(MODES[idx].id);
        else { state.selectedMode = idx; sound.uiClick(); }
        return;
      }
    }
    startSortie(MODES[state.selectedMode].id);
  } else if (state.screen === 'debrief') {
    startSortie(state.mode.id);
  } else {
    mouse.down = true;
  }
});
window.addEventListener('mouseup', () => { mouse.down = false; });

// Touch: left half steers, right half is the throttle slider.
if ('ontouchstart' in window) document.body.classList.add('touch');
canvas.addEventListener('touchstart', (e) => {
  sound.unlock();
  if (state.screen !== 'flying') {
    if (state.screen === 'title') startSortie(MODES[state.selectedMode].id);
    else startSortie(state.mode.id);
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.clientX < window.innerWidth / 2) {
      touch.steerX = Math.max(-1, Math.min(1,
        (t.clientX / (window.innerWidth / 2)) * 2 - 1));
      touch.steerY = Math.max(-1, Math.min(1,
        1 - (t.clientY / window.innerHeight) * 2));
    } else {
      touch.throttle = Math.max(0, Math.min(1,
        1 - t.clientY / window.innerHeight));
    }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => {
  touch.steerX = 0; touch.steerY = 0; touch.throttle = null;
});

// ------------------------------------------------------------------
// Assets (title art only; the world itself is drawn, not textured)
// ------------------------------------------------------------------
function loadArt() {
  const backdrop = new Image();
  backdrop.src = 'assets/valley_backdrop.jpg';
  renderer.backdrop = backdrop;
  const planeArt = new Image();
  planeArt.src = 'assets/plane_sprite.png';
  renderer.planeArt = planeArt;
}

// ------------------------------------------------------------------
// Frame loop with adaptive resolution: cap internal pixels, step the
// terrain density down if frames run long, back up when they recover.
// ------------------------------------------------------------------
let renderScale = 1;
let slowFrames = 0;
let fastFrames = 0;

function fitCanvas() {
  const maxPixels = 1600 * 900;
  let w = window.innerWidth;
  let h = window.innerHeight;
  const pixels = w * h;
  if (pixels > maxPixels) {
    const k = Math.sqrt(maxPixels / pixels);
    w = Math.round(w * k); h = Math.round(h * k);
  }
  renderer.resize(
    Math.max(640, Math.round(w * renderScale)),
    Math.max(360, Math.round(h * renderScale)));
}
window.addEventListener('resize', fitCanvas);

let lastStamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastStamp) / 1000;
  lastStamp = now;
  if (dt > 0.1) dt = 0.1;
  if (dt <= 0) return;
  state.time += dt;

  // Adaptive quality: judge by sustained frame time, not spikes.
  if (dt > 0.026) { slowFrames++; fastFrames = 0; }
  else if (dt < 0.015) { fastFrames++; slowFrames = 0; }
  if (slowFrames > 45 && state.quality > 0) {
    state.quality -= 1;
    renderScale = Math.max(0.66, renderScale - 0.14);
    fitCanvas();
    slowFrames = 0;
  } else if (fastFrames > 420 && state.quality < 2) {
    state.quality += 1;
    renderScale = Math.min(1, renderScale + 0.14);
    fitCanvas();
    fastFrames = 0;
  }

  if (state.screen === 'flying' && !state.paused && !state.help) {
    // Fixed-step physics at 120 Hz, whatever the display does.
    const step = 1 / 120;
    let remaining = dt;
    while (remaining > 0) {
      const h = Math.min(step, remaining);
      stepGame(h);
      remaining -= h;
    }
    renderer.updateCamera(state.plane, dt, false);
    renderer.shake = Math.max(0, renderer.shake - dt * 2.4);
    sound.update(state.plane, true);
  } else {
    sound.update(state.plane, false);
  }

  if (state.screen === 'title') {
    renderer.drawTitle(state);
  } else {
    renderer.drawWorld(state);
    renderer.drawHud(state);
    if (state.screen === 'debrief') renderer.drawDebrief(state);
    else if (state.paused || state.help) renderer.drawOverlay(state);
  }
}

// ------------------------------------------------------------------
// Screenshot staging: ?shot=title|rings|runway|valley freezes a
// representative frame of real gameplay for the entry dossier.
// ------------------------------------------------------------------
function stageShot(name) {
  loadArt();
  fitCanvas();
  renderer.resize(1280, 720);
  state.time = 12.4;
  if (name === 'title') {
    state.screen = 'title';
    state.selectedMode = 0;
  } else if (name === 'rings') {
    startSortie('rings');
    const p = state.plane;
    Object.assign(p, {
      x: -46, y: 318, z: 618, heading: 0.05, pitch: 0.04,
      roll: -0.2, speed: 118, throttle: 0.82, airborne: true,
    });
    state.phase = 'air';
    state.timer = 38.6;
    state.score = 0;
    say('Gate 1 ahead — thread the amber hoop', 9);
    renderer.updateCamera(p, 0, true);
  } else if (name === 'runway') {
    startSortie('landing');
    const p = state.plane;
    Object.assign(p, {
      x: 18, y: 196, z: 840, heading: Math.PI + 0.02, pitch: -0.05,
      roll: 0.04, speed: 63, throttle: 0.3, airborne: true, flaps: true,
    });
    state.phase = 'air';
    state.timer = 41.2;
    say('Final approach — amber zone ahead', 9);
    renderer.updateCamera(p, 0, true);
  } else if (name === 'valley') {
    startSortie('canyon');
    const p = state.plane;
    Object.assign(p, {
      x: 210, y: 430, z: 2050, heading: -0.18, pitch: 0.02,
      roll: 0.38, speed: 132, throttle: 0.94, airborne: true,
      burner: true, heat: 0.4,
    });
    state.phase = 'air';
    state.ringIndex = 2;
    state.score = 1750;
    state.timer = 64.8;
    say('Gate 2 clear +880 — dead centre!', 9);
    renderer.updateCamera(p, 0, true);
  }
  // Draw a few frames so art assets and gradients settle.
  let frames = 0;
  const drawStaged = () => {
    if (state.screen === 'title') renderer.drawTitle(state);
    else { renderer.drawWorld(state); renderer.drawHud(state); }
    frames++;
    if (frames < 24) requestAnimationFrame(drawStaged);
    else document.title = 'shot-ready';
  };
  requestAnimationFrame(drawStaged);
  boot.style.display = 'none';
  void terrainHeight;
}

if (shotName) {
  stageShot(shotName);
} else {
  loadArt();
  fitCanvas();
  boot.style.display = 'none';
  requestAnimationFrame(frame);
}
