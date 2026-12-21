// Emberfall Valley — headless flight-model checks.
// Run: node tools/sim.mjs
// Exercises takeoff, gate passes, stall behaviour and touchdown
// judging against the exact physics module the browser game loads.

import {
  createPlane, stepPlane, ringPassed, judgeTouchdown,
  terrainHeight, isOnRunway, RUNWAY, PLANE,
} from '../game/src/physics.js';
import { MODES, modeById } from '../game/src/world.js';

let passed = 0;
let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('ok   ' + name + (detail ? ' — ' + detail : ''));
  } else {
    failed++;
    console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
  }
}

const DT = 1 / 120;
function fly(plane, seconds, inputFn, wind) {
  const seen = new Set();
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const input = inputFn(plane, i * DT);
    for (const ev of stepPlane(plane, input, DT, wind)) seen.add(ev);
    if (plane.crashed) break;
  }
  return seen;
}

// 1. Takeoff roll: full throttle from the threshold, rotate at cue.
{
  const mode = modeById('rings');
  const p = createPlane(mode.spawn);
  let liftoffAt = -1;
  const seen = fly(p, 40, (pl, t) => {
    if (pl.airborne && liftoffAt < 0) liftoffAt = t;
    return {
      throttleDelta: 1,
      pitch: pl.speed >= PLANE.rotateSpeed ? 0.85 : 0,
      roll: 0,
    };
  });
  check('takeoff: leaves the ground', seen.has('liftoff') && p.airborne,
    'liftoff at ' + liftoffAt.toFixed(1) + 's, z=' + p.z.toFixed(0));
  check('takeoff: climbs above the shelf',
    p.y > RUNWAY.elevation + 120, 'y=' + p.y.toFixed(0));
  check('takeoff: speed builds past 90 m/s', p.speed > 90,
    p.speed.toFixed(0) + ' m/s');
}

// 2. Gate pass detection, including a fast tunnelling pass and a miss.
{
  const ring = MODES[0].rings[0];
  const through = ringPassed(
    { x: ring.x, y: ring.y, z: ring.z - 30 },
    { x: ring.x + 4, y: ring.y - 3, z: ring.z + 34 }, ring);
  check('ring: centred pass counts', through.passed,
    'offset ' + through.offset.toFixed(1) + ' m');
  const wide = ringPassed(
    { x: ring.x + 90, y: ring.y, z: ring.z - 30 },
    { x: ring.x + 90, y: ring.y, z: ring.z + 30 }, ring);
  check('ring: wide pass misses', !wide.passed,
    'offset ' + wide.offset.toFixed(0) + ' m');
  const backwards = ringPassed(
    { x: ring.x, y: ring.y, z: ring.z + 25 },
    { x: ring.x, y: ring.y, z: ring.z - 25 }, ring);
  check('ring: homebound pass counts', backwards.passed);
}

// 3. A scripted pilot flies the first two gates of the ring race.
//    Simple pursuit: steer heading toward the gate, hold its height.
{
  const mode = modeById('rings');
  const p = createPlane(mode.spawn);
  let gates = 0;
  let prev = { x: p.x, y: p.y, z: p.z };
  for (let t = 0; t < 150 && gates < 2 && !p.crashed; t += DT) {
    const target = mode.rings[gates];
    let pitch = 0;
    let roll = 0;
    if (!p.airborne) {
      pitch = p.speed >= PLANE.rotateSpeed ? 0.85 : 0;
    } else {
      // Aim through the hoop: lead the target along its own axis so
      // the jet arrives aligned, not just nearby.
      const leadX = target.x - Math.sin(target.heading) * 260;
      const leadZ = target.z - Math.cos(target.heading) * 260;
      const distToGate = Math.hypot(target.x - p.x, target.z - p.z);
      const aimX = distToGate > 420 ? leadX : target.x;
      const aimZ = distToGate > 420 ? leadZ : target.z;
      const wantHeading = Math.atan2(aimX - p.x, aimZ - p.z);
      let dh = wantHeading - p.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      roll = Math.max(-1, Math.min(1, dh * 2.6));
      const dist = Math.hypot(target.x - p.x, target.z - p.z);
      const wantPitch = Math.atan2(target.y - p.y, Math.max(dist, 60));
      pitch = Math.max(-1, Math.min(1, (wantPitch - p.pitch) * 2.4));
    }
    prev = { x: p.x, y: p.y, z: p.z };
    // Disciplined speed: gates are threaded at ~95 m/s, not flat out.
    const throttleSet = p.speed < 92 ? 0.85 : p.speed > 104 ? 0.3 : 0.55;
    stepPlane(p, { throttleSet, pitch, roll }, DT, mode.wind);
    if (p.airborne && ringPassed(prev, p, target).passed) gates++;
  }
  check('autopilot: threads first two gates', gates === 2,
    'gates=' + gates + ' pos=(' + p.x.toFixed(0) + ',' + p.y.toFixed(0)
    + ',' + p.z.toFixed(0) + ')');
}

// 4. Stall: throttle idle and nose high must drop the nose and sink,
//    and lowering the nose must recover flying speed.
{
  const p = createPlane({
    x: 0, y: 900, z: 1500, heading: 0, speed: 80,
    airborne: true, throttle: 0,
  });
  const seen = fly(p, 14, () => ({ pitch: 1, roll: 0, throttleDelta: -1 }));
  check('stall: wing stalls when slow and nose-high', seen.has('stall-start'),
    'speed ' + p.speed.toFixed(0) + ' m/s');
  const sinkDuringStall = p.vy;
  fly(p, 8, () => ({ pitch: -1, roll: 0, throttleDelta: 1 }));
  check('stall: nose down recovers speed',
    p.speed > PLANE.stallSpeed + 12 && !p.stall,
    'speed now ' + p.speed.toFixed(0) + ' m/s, stall sink was '
    + sinkDuringStall.toFixed(1));
}

// 5. Touchdown judging across the outcome ladder.
{
  const base = {
    x: 2, y: RUNWAY.elevation + 1.6, z: 40, heading: Math.PI,
    pitch: 0.04, roll: 0.03, speed: 58, vy: -1.2,
  };
  check('landing: greaser on the strip is smooth',
    judgeTouchdown(base).result === 'smooth');
  check('landing: firm arrival is firm',
    judgeTouchdown({ ...base, vy: -3.6 }).result === 'firm');
  check('landing: heavy arrival is hard',
    judgeTouchdown({ ...base, vy: -6.4 }).result === 'hard');
  check('landing: dropping it in is a crash',
    judgeTouchdown({ ...base, vy: -13 }).result === 'crash');
  check('landing: banked touchdown is a crash',
    judgeTouchdown({ ...base, roll: 0.9 }).result === 'crash');
  check('landing: nose-first is a crash',
    judgeTouchdown({ ...base, pitch: -0.45 }).result === 'crash');
}

// 6. Precision approach: the landing-mode spawn, flown by a simple
//    glide-slope pilot, reaches the strip without crashing.
{
  const mode = modeById('landing');
  const p = createPlane(mode.spawn);
  p.flaps = true;
  let touched = null;
  for (let t = 0; t < 120 && !touched; t += DT) {
    // Track the centreline first, then the glide slope, then flare.
    const aimZ = 20;
    const crossTrack = p.x; // metres east of centreline
    const wantHeading = Math.PI + Math.max(-0.42, Math.min(0.42,
      crossTrack / 520));
    let dh = wantHeading - p.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const dist = Math.max(60, p.z - aimZ);
    const glideY = RUNWAY.elevation + 2 + dist * 0.068;
    const agl = p.y - RUNWAY.elevation;
    let wantPitch = Math.max(-0.15, Math.min(0.1, (glideY - p.y) / 300));
    if (agl < 26) wantPitch = 0.055;           // flare
    if (agl < 9) wantPitch = 0.02;             // hold it off
    const pitch = Math.max(-1, Math.min(1, (wantPitch - p.pitch) * 2.6));
    const roll = Math.max(-0.55, Math.min(0.55, dh * 3.2));
    const targetSpeed = agl < 30 ? 50 : 60;
    const throttleSet = p.speed < targetSpeed - 3 ? 0.45
      : p.speed > targetSpeed + 3 ? 0.08 : 0.26;
    const events = stepPlane(p,
      { pitch, roll, throttleSet }, DT, mode.wind);
    if (events.includes('touchdown')) touched = p.touchdown;
  }
  check('approach: reaches the ground', !!touched,
    touched ? touched.result + ' sink ' + touched.sink.toFixed(1) : 'never');
  check('approach: survives the landing',
    !!touched && touched.result !== 'crash' && !p.crashed);
  check('approach: lands on or near the strip',
    !!touched && (touched.onStrip || touched.lateral < 90),
    touched ? 'lateral ' + touched.lateral.toFixed(0) + ' m' : '');
}

// 7. Terrain sanity: runway shelf flat, rims high, lake low.
{
  const shelf = terrainHeight(0, 0);
  check('terrain: airfield shelf is flat',
    Math.abs(shelf - RUNWAY.elevation) < 1 && isOnRunway(0, 0),
    shelf.toFixed(1) + ' m');
  check('terrain: eastern rim rises high',
    terrainHeight(2900, 800) > 700,
    terrainHeight(2900, 800).toFixed(0) + ' m');
  check('terrain: valley floor stays low',
    terrainHeight(-200, 2200) < 320,
    terrainHeight(-200, 2200).toFixed(0) + ' m');
}

// 8. Afterburner heat locks out and recovers.
{
  const p = createPlane({
    x: 0, y: 1000, z: 0, heading: 0, speed: 130,
    airborne: true, throttle: 1,
  });
  const seen = fly(p, 9, () => ({ pitch: 0, roll: 0, burner: true }));
  check('burner: overheats and locks out',
    seen.has('burner-overheat') && p.heatLock);
  fly(p, 10, () => ({ pitch: 0, roll: 0, burner: false }));
  check('burner: cools and unlocks', !p.heatLock && p.heat < 0.35,
    'heat ' + p.heat.toFixed(2));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
