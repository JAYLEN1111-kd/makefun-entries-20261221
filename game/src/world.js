// Emberfall Valley — courses, scenery placement and mission rules.
// Everything here is deterministic: the valley, its pine forests, the
// riverside town and every ring sit in the same place each sortie.

import { terrainHeight, riverCenterX, LAKE, RUNWAY } from './physics.js';

// Small seeded generator so scenery is stable without storing a map.
function mulberry(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ring(x, y, z, heading, radius) {
  return { x, y, z, heading, radius: radius || 42 };
}

// The four ways to fly the valley at dawn.
export const MODES = [
  {
    id: 'rings',
    name: 'EMBER RING RACE',
    blurb: 'Ten hoops up the valley and home. Beat the clock, then grease the landing for the bonus.',
    spawn: { x: 0, y: RUNWAY.elevation + 1.6, z: -430, heading: 0, speed: 0 },
    wind: { x: 0, z: 0 },
    par: 150,
    rings: [
      ring(0, 300, 950, 0),
      ring(260, 380, 1750, 0.25),
      ring(-180, 470, 2550, -0.2),
      ring(-620, 520, 3250, -0.55),
      ring(-240, 640, 3950, 0.35),
      ring(420, 700, 4050, 1.15),
      ring(760, 560, 3300, 2.55),
      ring(520, 430, 2450, 3.0),
      ring(140, 330, 1550, 3.14),
      ring(0, 265, 760, 3.14),
    ],
  },
  {
    id: 'canyon',
    name: 'LOW RIVER RUN',
    blurb: 'Thread the river gates under the rim. A crosswind leans on you the whole way north.',
    spawn: { x: 0, y: RUNWAY.elevation + 1.6, z: -430, heading: 0, speed: 0 },
    wind: { x: -7.5, z: 1.5 },
    par: 165,
    rings: [
      ring(riverCenterX(1050), 215, 1050, 0.1, 36),
      ring(riverCenterX(1700), 205, 1700, -0.12, 36),
      ring(riverCenterX(2350), 225, 2350, 0.15, 36),
      ring(riverCenterX(3000), 245, 3000, -0.1, 36),
      ring(120, 300, 3680, -0.5, 38),
      ring(-520, 360, 3300, -1.9, 38),
      ring(-700, 330, 2620, 3.05, 38),
      ring(-260, 285, 1850, 2.9, 38),
      ring(60, 250, 1080, 3.14, 40),
    ],
  },
  {
    id: 'landing',
    name: 'PRECISION APPROACH',
    blurb: 'You start on final, gear down, wind gusting. Put it on the painted zone, gently, on the centreline.',
    spawn: { x: 150, y: 470, z: 2650, heading: Math.PI, speed: 74, airborne: true, throttle: 0.32 },
    wind: { x: 5.5, z: -2 },
    par: 95,
    rings: [],
    targetZone: { z0: -140, z1: 190 },
  },
  {
    id: 'free',
    name: 'FREE DAWN PATROL',
    blurb: 'No clock, no gates. Climb to the snowline, skim the lake, land when the light feels right.',
    spawn: { x: 0, y: RUNWAY.elevation + 1.6, z: -430, heading: 0, speed: 0 },
    wind: { x: 2, z: 0 },
    par: 0,
    rings: [],
  },
];

export function modeById(id) {
  return MODES.find((m) => m.id === id) || MODES[0];
}

// ------------------------------------------------------------------
// Scenery: pines on the lower slopes, a town by the river bend,
// clouds drifting over the rim, runway furniture.
// ------------------------------------------------------------------

export function buildScenery() {
  const rand = mulberry(20261221);
  const trees = [];
  for (let i = 0; i < 2600; i++) {
    const x = (rand() * 2 - 1) * 3600;
    const z = (rand() * 2 - 1) * 4600 + 200;
    const h = terrainHeight(x, z);
    if (h < 104 || h > 560) continue;              // not in water or snow
    if (Math.abs(x) < 190 && Math.abs(z) < 900) continue; // keep field clear
    if (Math.abs(x - riverCenterX(z)) < 70) continue;
    trees.push({ x, z, y: h, s: 0.75 + rand() * 0.9, tone: rand() });
  }

  // The town of Emberfall: warm windows along the west bank.
  const houses = [];
  for (let i = 0; i < 130; i++) {
    const z = 1250 + rand() * 1150;
    const x = riverCenterX(z) - 150 - rand() * 330;
    const h = terrainHeight(x, z);
    if (h < 104 || h > 300) continue;
    houses.push({
      x, z, y: h, w: 14 + rand() * 16, d: 12 + rand() * 14,
      hgt: 8 + rand() * 15, rot: (rand() - 0.5) * 0.7, lit: rand(),
    });
  }
  // A church spire and a water tower give the town a skyline.
  const landmarks = [
    { kind: 'spire', x: riverCenterX(1750) - 260, z: 1750 },
    { kind: 'tower', x: riverCenterX(2150) - 420, z: 2150 },
    { kind: 'hangar', x: -150, z: -240 },
    { kind: 'hangar', x: -150, z: -90 },
    { kind: 'tower', x: 130, z: 60 },
  ];
  for (const lm of landmarks) lm.y = terrainHeight(lm.x, lm.z);

  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rand() * 2 - 1) * 4200,
      y: 1050 + rand() * 750,
      z: (rand() * 2 - 1) * 4800,
      r: 260 + rand() * 420,
      drift: 1.5 + rand() * 2.5,
      warm: rand(),
    });
  }

  // Runway edge lights and threshold markers.
  const lights = [];
  for (let z = RUNWAY.z0; z <= RUNWAY.z1; z += 65) {
    lights.push({ x: -RUNWAY.halfWidth - 7, z });
    lights.push({ x: RUNWAY.halfWidth + 7, z });
  }
  return { trees, houses, landmarks, clouds, lights };
}

export const SCENERY = buildScenery();

// Scoring helpers shared by the HUD and the debrief card.
export function ringScore(offset, radius) {
  const centred = Math.max(0, 1 - offset / radius);
  return 400 + Math.round(600 * centred * centred);
}

export function landingScore(verdict, mode) {
  if (!verdict || verdict.result === 'crash') return 0;
  let score = { smooth: 1500, firm: 900, hard: 350 }[verdict.result] || 0;
  if (verdict.onStrip) {
    score += Math.max(0, 500 - Math.round(verdict.lateral * 18));
    if (mode && mode.targetZone) {
      const z = RUNWAY.z0 + verdict.along * (RUNWAY.z1 - RUNWAY.z0);
      if (z >= mode.targetZone.z0 && z <= mode.targetZone.z1) score += 800;
    }
  }
  return score;
}

export function timeBonus(seconds, par) {
  if (!par || seconds >= par) return 0;
  return Math.round((par - seconds) * 22);
}

// A letter grade for the debrief card, scaled by what the sortie
// could have earned: gates, a greaser and the par bonus.
export function sortieGrade(score, mode) {
  const ceiling = mode.rings.length * 1000 + 2000
    + (mode.par ? mode.par * 8 : 0);
  const ratio = ceiling > 0 ? score / ceiling : 0;
  if (ratio >= 0.82) return 'S';
  if (ratio >= 0.64) return 'A';
  if (ratio >= 0.46) return 'B';
  if (ratio >= 0.3) return 'C';
  return score > 0 ? 'D' : '—';
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const tenths = Math.floor((seconds - Math.floor(seconds)) * 10);
  return m + ':' + String(rest).padStart(2, '0') + '.' + tenths;
}

export { LAKE };
