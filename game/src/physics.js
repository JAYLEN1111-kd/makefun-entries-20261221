// Emberfall Valley — flight model and terrain shape.
// Pure module: no DOM, no canvas. The browser game and the Node sim
// test both import this file, so what is tested is what flies.
//
// World axes: x = east, z = north, y = up. Units are metres and
// seconds. Heading 0 faces north (+z), positive heading turns east.

export const RUNWAY = {
  x: 0, z0: -520, z1: 520, halfWidth: 26, elevation: 120,
};

export const WORLD = {
  bound: 5200,          // soft wall: the valley folds back on itself
  ceiling: 2400,
  gravity: 9.81,
};

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function smoothstep(a, b, t) {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

// Deterministic rolling noise from layered sines: same valley every
// load, no seed table to ship.
function rolling(x, z) {
  return Math.sin(x * 0.0011 + z * 0.0007) * 26
       + Math.sin(x * 0.0037 - z * 0.0021) * 13
       + Math.sin((x + z) * 0.0089) * 5
       + Math.cos(z * 0.0016 - x * 0.0004) * 18;
}

// The river wanders down the east side of the valley floor.
export function riverCenterX(z) {
  return 340 + Math.sin(z * 0.00055) * 170 + Math.sin(z * 0.0017) * 45;
}

export const LAKE = { x: -650, z: 3150, radius: 620, level: 96 };

// Height of the ground at a point. A broad U-shaped valley running
// north-south, snow peaks on both rims, a flattened airfield shelf
// around the runway and a carved river bed.
export function terrainHeight(x, z) {
  const ax = Math.abs(x);
  const rim = Math.pow(clamp((ax - 650) / 2100, 0, 1.6), 2.1);
  const ridgeNoise = 0.72
    + 0.28 * Math.sin(z * 0.0009 + Math.sign(x || 1) * 2.1)
    + 0.16 * Math.sin(z * 0.0026 - ax * 0.0006);
  let h = 118 + rolling(x, z) + rim * 980 * ridgeNoise;

  // Northern headwall closes the valley; southern mouth stays open.
  const head = smoothstep(3400, 5200, z);
  h += head * head * 620 * (0.7 + 0.3 * Math.sin(x * 0.0013));
  const south = smoothstep(-3600, -5400, z);
  h += south * south * 260;

  // River carve: pull the bed down toward water level near the line.
  const rd = Math.abs(x - riverCenterX(z));
  const riverCut = smoothstep(150, 26, rd);
  h = h * (1 - riverCut) + 92 * riverCut;

  // Lake basin.
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  const lakeCut = smoothstep(LAKE.radius + 260, LAKE.radius * 0.55, ld);
  h = h * (1 - lakeCut) + (LAKE.level - 14) * lakeCut;

  // Airfield shelf: dead flat around the strip so takeoffs are fair.
  const fx = smoothstep(300, 90, ax);
  const fz = smoothstep(1050, 640, Math.abs(z));
  const flat = fx * fz;
  h = h * (1 - flat) + RUNWAY.elevation * flat;
  return h;
}

export function isOnRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth
      && z >= RUNWAY.z0 && z <= RUNWAY.z1;
}

export function isWater(x, z) {
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius) return true;
  return Math.abs(x - riverCenterX(z)) < 34;
}

// ------------------------------------------------------------------
// Aircraft state
// ------------------------------------------------------------------

export const PLANE = {
  stallSpeed: 38,        // m/s, clean wing
  stallSpeedFlaps: 29,
  rotateSpeed: 46,
  maxSpeed: 212,
  thrustAccel: 13.5,     // m/s^2 at full throttle, sea level
  burnerAccel: 11,
  dragK: 0.00034,        // quadratic drag coefficient
  rollRate: 2.5,         // rad/s toward target bank
  maxBank: 1.25,
  pitchRate: 0.85,
  maxPitch: 0.72,
};

export function createPlane(spawn) {
  return {
    x: spawn.x, y: spawn.y, z: spawn.z,
    heading: spawn.heading || 0,
    pitch: spawn.pitch || 0,
    roll: 0,
    speed: spawn.speed || 0,
    vy: 0,
    throttle: spawn.throttle || 0,
    flaps: false,
    brake: false,
    burner: false,
    heat: 0,             // afterburner heat 0..1, locks out at 1
    heatLock: false,
    airborne: !!spawn.airborne,
    landed: false,
    crashed: false,
    stall: false,
    gLoad: 1,
    touchdown: null,     // filled on first ground contact
  };
}

export function stallSpeedOf(plane) {
  return plane.flaps ? PLANE.stallSpeedFlaps : PLANE.stallSpeed;
}

// One fixed step of the flight model. `input` carries pilot intent:
// pitch/roll in -1..1, throttleDelta, burner held, toggles handled by
// the caller. `wind` is {x, z} m/s. Returns event strings that fired
// this step ('rotate', 'touchdown', 'crash', 'stall-start', ...).
export function stepPlane(p, input, dt, wind) {
  const events = [];
  if (p.crashed) return events;
  wind = wind || { x: 0, z: 0 };

  // Throttle lever moves at a believable rate, not instantly.
  p.throttle = clamp(p.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  if (input.throttleSet !== undefined) {
    p.throttle = clamp(input.throttleSet, 0, 1);
  }

  // Afterburner: huge shove, but the tailpipe heat-soaks.
  const wantBurner = !!input.burner && p.throttle > 0.85 && !p.heatLock;
  p.burner = wantBurner;
  if (p.burner) {
    p.heat = Math.min(1, p.heat + dt / 6.5);
    if (p.heat >= 1) { p.heatLock = true; events.push('burner-overheat'); }
  } else {
    p.heat = Math.max(0, p.heat - dt / 9);
    if (p.heatLock && p.heat < 0.35) p.heatLock = false;
  }

  const groundY = terrainHeight(p.x, p.z);
  const agl = p.y - groundY;
  const stallSpeed = stallSpeedOf(p);
  const wasStalling = p.stall;
  p.stall = p.airborne && p.speed < stallSpeed;
  if (p.stall && !wasStalling) events.push('stall-start');
  if (!p.stall && wasStalling) events.push('stall-end');

  // Control authority grows with airspeed; a parked jet has none.
  const authority = clamp(p.speed / 70, 0, 1);
  const targetRoll = clamp(input.roll || 0, -1, 1) * PLANE.maxBank;
  const rollStep = PLANE.rollRate * (0.25 + 0.75 * authority) * dt;
  p.roll += clamp(targetRoll - p.roll, -rollStep, rollStep);

  if (p.airborne) {
    const pitchCmd = clamp(input.pitch || 0, -1, 1);
    p.pitch += pitchCmd * PLANE.pitchRate * (0.3 + 0.7 * authority) * dt;
    // The nose drops on its own in a stall; fighting it makes it worse.
    if (p.stall) p.pitch -= 0.55 * dt;
    p.pitch = clamp(p.pitch, -PLANE.maxPitch, PLANE.maxPitch);
    // Banked lift turns the jet; more speed, wider arc.
    const turn = Math.tan(p.roll) * WORLD.gravity / Math.max(p.speed, 24);
    p.heading += turn * dt * clamp(p.speed / stallSpeed, 0, 1);
    p.gLoad = 1 / Math.max(0.35, Math.cos(p.roll))
      + Math.max(0, (input.pitch || 0)) * authority * 1.6;
  } else {
    // On the ground: steer with rudder, pitch only once fast enough.
    p.heading += (input.roll || 0) * 0.35 * clamp(p.speed / 30, 0, 1) * dt;
    p.roll *= Math.max(0, 1 - 6 * dt);
    const canRotate = p.speed >= PLANE.rotateSpeed;
    const targetPitch = canRotate
      ? clamp(input.pitch || 0, -0.2, 1) * 0.30 : 0;
    p.pitch += clamp(targetPitch - p.pitch, -0.9 * dt, 0.9 * dt);
    p.gLoad = 1;
  }

  // Longitudinal forces: thrust, quadratic drag, gravity along path.
  let accel = p.throttle * PLANE.thrustAccel
    + (p.burner ? PLANE.burnerAccel : 0)
    - PLANE.dragK * p.speed * p.speed
    - (p.flaps ? 0.9 : 0)
    - (p.brake && !p.airborne ? 7.5 : 0)
    - (p.brake && p.airborne ? 2.2 : 0);
  if (p.airborne) accel -= Math.sin(p.pitch) * WORLD.gravity;
  if (!p.airborne && p.throttle < 0.05) accel -= 1.4; // rolling friction
  p.speed = clamp(p.speed + accel * dt, 0, PLANE.maxSpeed + 40);

  // Velocity: mostly along the nose, with lift sag when slow.
  const cosP = Math.cos(p.pitch);
  let vx = Math.sin(p.heading) * cosP * p.speed;
  let vz = Math.cos(p.heading) * cosP * p.speed;
  let vy = Math.sin(p.pitch) * p.speed;
  if (p.airborne) {
    const liftRatio = clamp(p.speed / (stallSpeed * 1.55), 0, 1);
    vy -= (1 - liftRatio) * 14;             // mushy, sinking wing
    if (p.stall) vy -= 9;                   // the floor drops out
    // Ground effect: the wing floats on its own cushion in the last
    // metres, which is what makes a held-off flare feel right.
    if (agl < 14 && vy < 0) vy *= 0.45 + 0.55 * (agl / 14);
    // Flaps add a little honest lift at approach speeds.
    if (p.flaps && p.speed < 78) vy += 1.1;
  }
  p.vy = vy;
  p.x += (vx + wind.x) * dt;
  p.z += (vz + wind.z) * dt;
  p.y += vy * dt;

  // Soft world edge: a gentle push back toward the valley.
  const distC = Math.hypot(p.x, p.z);
  if (distC > WORLD.bound) {
    const push = (distC - WORLD.bound) / distC;
    p.x -= p.x * push; p.z -= p.z * push;
    events.push('boundary');
  }
  if (p.y > WORLD.ceiling) { p.y = WORLD.ceiling; p.pitch = Math.min(p.pitch, 0); }

  // Liftoff: rotated, fast, and the wheels leave the shelf.
  if (!p.airborne && p.speed >= PLANE.rotateSpeed && p.pitch > 0.06) {
    p.airborne = true;
    p.landed = false;
    events.push('liftoff');
  }

  // Ground contact.
  const floorY = terrainHeight(p.x, p.z) + 1.6;
  if (p.airborne && p.y <= floorY) {
    p.y = floorY;
    const verdict = judgeTouchdown(p);
    p.touchdown = verdict;
    events.push('touchdown');
    if (verdict.result === 'crash') {
      p.crashed = true;
      events.push('crash');
    } else {
      p.airborne = false;
      p.landed = true;
      p.pitch = Math.min(p.pitch, 0.05);
      events.push(verdict.result === 'smooth' ? 'landing-smooth'
        : verdict.result === 'firm' ? 'landing-firm' : 'landing-hard');
    }
  } else if (!p.airborne) {
    p.y = floorY;
    // Rolling off the shelf edge at speed becomes a very short flight.
    if (agl > 26 && p.speed > 30) { p.airborne = true; events.push('liftoff'); }
  }
  return events;
}

// How a touchdown reads: sink rate, bank, pitch and surface decide
// between a greaser, a thump and a fireball.
export function judgeTouchdown(p) {
  const sink = -p.vy;
  const onStrip = isOnRunway(p.x, p.z);
  const inWater = isWater(p.x, p.z);
  let result;
  if (inWater || Math.abs(p.roll) > 0.62 || p.pitch < -0.30
      || sink > 11 || (sink > 7.5 && !onStrip)) {
    result = 'crash';
  } else if (!onStrip && sink > 4.5) {
    result = 'hard';
  } else if (sink <= 1.8 && Math.abs(p.roll) < 0.14 && onStrip) {
    result = 'smooth';
  } else if (sink <= 4.2) {
    result = 'firm';
  } else {
    result = 'hard';
  }
  // Distance from the runway centreline, for precision scoring.
  const lateral = Math.abs(p.x - RUNWAY.x);
  const along = clamp((p.z - RUNWAY.z0) / (RUNWAY.z1 - RUNWAY.z0), 0, 1);
  return { result, sink, onStrip, inWater, lateral, along, speed: p.speed };
}

// Ring pass test: the jet crosses the ring plane within the hoop.
// `prev` is last step's position so fast passes cannot tunnel.
export function ringPassed(prev, pos, ring) {
  const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
  const dPrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const dNow = (pos.x - ring.x) * nx + (pos.z - ring.z) * nz;
  if ((dPrev < 0 && dNow >= 0) || (dPrev > 0 && dNow <= 0)) {
    const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow) + 1e-9);
    const cx = prev.x + (pos.x - prev.x) * t;
    const cy = prev.y + (pos.y - prev.y) * t;
    const cz = prev.z + (pos.z - prev.z) * t;
    const off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
    return { passed: off <= ring.radius, offset: off };
  }
  return { passed: false, offset: Infinity };
}

export function headingDeg(heading) {
  const d = heading * 180 / Math.PI;
  return ((d % 360) + 360) % 360;
}

export function compassPoint(heading) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(headingDeg(heading) / 45) % 8];
}
