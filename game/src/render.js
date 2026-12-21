// Emberfall Valley — software renderer.
// Canvas 2D polygons, painter-sorted, golden-hour palette. The chase
// camera sits behind and above the jet; the whole valley is projected
// from the analytic terrain in physics.js, so the picture and the
// collision model can never disagree.

import {
  terrainHeight, riverCenterX, isWater, LAKE, RUNWAY,
  headingDeg, compassPoint, stallSpeedOf,
} from './physics.js';
import { SCENERY, MODES, formatClock } from './world.js';

const SUN = normalize({ x: 0.72, y: 0.34, z: 0.28 }); // dawn, east
const FOG = [238, 166, 116];

function normalize(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}
function css(c, a) {
  return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0)
    + ',' + (a === undefined ? 1 : a) + ')';
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1280; this.h = 720;
    this.camHeading = 0; this.camPitch = 0; this.camRoll = 0;
    this.shake = 0;
    this.backdrop = null;
    this.planeArt = null;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
  }

  // Build the camera basis from the jet's attitude, damped so the
  // world does not snap around with every stick input.
  updateCamera(plane, dt, snap) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 4.2);
    let dh = plane.heading - this.camHeading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.camHeading += dh * k;
    const wantPitch = plane.pitch * 0.72 - 0.055;
    this.camPitch += (wantPitch - this.camPitch) * k;
    this.camRoll += (plane.roll * 0.42 - this.camRoll) * k;

    const ch = this.camHeading, cp = this.camPitch;
    const fwd = {
      x: Math.sin(ch) * Math.cos(cp),
      y: Math.sin(cp),
      z: Math.cos(ch) * Math.cos(cp),
    };
    let right = { x: Math.cos(ch), y: 0, z: -Math.sin(ch) };
    // up = fwd x right, so northbound flight keeps sky on top.
    let up = {
      x: fwd.y * right.z - fwd.z * right.y,
      y: fwd.z * right.x - fwd.x * right.z,
      z: fwd.x * right.y - fwd.y * right.x,
    };
    // Apply partial roll so banking tilts the horizon, gently.
    const cr = Math.cos(this.camRoll), sr = Math.sin(this.camRoll);
    const r2 = {
      x: right.x * cr + up.x * sr,
      y: right.y * cr + up.y * sr,
      z: right.z * cr + up.z * sr,
    };
    const u2 = {
      x: up.x * cr - right.x * sr,
      y: up.y * cr - right.y * sr,
      z: up.z * cr - right.z * sr,
    };
    right = r2; up = u2;
    const back = 30 + plane.speed * 0.045;
    this.cam = {
      x: plane.x - fwd.x * back + up.x * 7.5,
      y: plane.y - fwd.y * back + 7.5,
      z: plane.z - fwd.z * back + up.z * 7.5,
      fwd, right, up,
    };
    // Speed widens the lens a touch: velocity you can feel.
    this.focal = this.h * (1.06 - clamp(plane.speed / 900, 0, 0.16));
  }

  project(x, y, z) {
    const c = this.cam;
    const dx = x - c.x, dy = y - c.y, dz = z - c.z;
    const f = dx * c.fwd.x + dy * c.fwd.y + dz * c.fwd.z;
    if (f < 2.5) return null;
    const r = dx * c.right.x + dy * c.right.y + dz * c.right.z;
    const u = dx * c.up.x + dy * c.up.y + dz * c.up.z;
    return {
      x: this.w / 2 + (r / f) * this.focal,
      y: this.h / 2 - (u / f) * this.focal,
      f,
      scale: this.focal / f,
    };
  }

  fogMix(color, dist) {
    const t = clamp(1 - Math.exp(-dist / 3300), 0, 0.92);
    return mix(color, FOG, t);
  }

  drawSky(plane) {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, this.h);
    grad.addColorStop(0, '#2c2a5e');
    grad.addColorStop(0.34, '#6d4a7d');
    grad.addColorStop(0.55, '#c96f5e');
    grad.addColorStop(0.72, '#f2a65e');
    grad.addColorStop(1, '#f7c489');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.w, this.h);

    // The sun: a low disc with a wide warm halo, east over the rim.
    if (!this.cam) return;
    const sunPos = this.project(
      this.cam.x + SUN.x * 9000,
      this.cam.y + SUN.y * 9000,
      this.cam.z + SUN.z * 9000);
    if (sunPos) {
      const halo = ctx.createRadialGradient(
        sunPos.x, sunPos.y, 0, sunPos.x, sunPos.y, this.h * 0.62);
      halo.addColorStop(0, 'rgba(255,224,160,0.85)');
      halo.addColorStop(0.16, 'rgba(255,180,105,0.42)');
      halo.addColorStop(1, 'rgba(255,150,80,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.fillStyle = '#fff3d0';
      ctx.beginPath();
      ctx.arc(sunPos.x, sunPos.y, this.h * 0.038, 0, Math.PI * 2);
      ctx.fill();
    }
    void plane;
  }

  terrainColor(x, z, h, slope) {
    if (isWater(x, z) && h < 104) return [62, 118, 148];
    let c;
    if (h > 820) c = mix([214, 196, 205], [248, 240, 238], clamp((h - 820) / 420, 0, 1));
    else if (h > 560) c = mix([128, 104, 96], [205, 182, 180], (h - 560) / 260);
    else if (h > 330) c = mix([86, 104, 66], [138, 116, 88], (h - 330) / 230);
    else if (h > 170) c = mix([74, 116, 62], [104, 128, 66], (h - 170) / 160);
    else c = mix([96, 140, 70], [128, 156, 78], clamp((h - 100) / 70, 0, 1));
    if (slope > 0.55) c = mix(c, [122, 98, 88], clamp((slope - 0.55) * 1.4, 0, 0.75));
    return c;
  }

  drawTerrain(plane, quality) {
    const ctx = this.ctx;
    const cell = quality === 2 ? 95 : quality === 1 ? 135 : 190;
    const radius = quality === 2 ? 3400 : quality === 1 ? 2900 : 2300;
    const gx = Math.round(plane.x / cell) * cell;
    const gz = Math.round(plane.z / cell) * cell;
    const n = Math.ceil(radius / cell);
    const quads = [];
    // Sample heights once into a lattice, then emit two triangles
    // per cell with a sun-lit flat shade.
    const heights = new Map();
    const heightAt = (ix, iz) => {
      const key = ix + ':' + iz;
      let v = heights.get(key);
      if (v === undefined) {
        v = terrainHeight(gx + ix * cell, gz + iz * cell);
        heights.set(key, v);
      }
      return v;
    };
    for (let iz = -n; iz <= n; iz++) {
      for (let ix = -n; ix <= n; ix++) {
        const cx = gx + ix * cell, cz = gz + iz * cell;
        const dist = Math.hypot(cx - plane.x, cz - plane.z);
        if (dist > radius) continue;
        const h00 = heightAt(ix, iz), h10 = heightAt(ix + 1, iz);
        const h01 = heightAt(ix, iz + 1), h11 = heightAt(ix + 1, iz + 1);
        quads.push({ cx, cz, dist, h00, h10, h01, h11 });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    for (const q of quads) {
      const x0 = q.cx, x1 = q.cx + cell, z0 = q.cz, z1 = q.cz + cell;
      const p00 = this.project(x0, q.h00, z0);
      const p10 = this.project(x1, q.h10, z0);
      const p01 = this.project(x0, q.h01, z1);
      const p11 = this.project(x1, q.h11, z1);
      if (!p00 || !p10 || !p01 || !p11) continue;
      const midH = (q.h00 + q.h10 + q.h01 + q.h11) / 4;
      const slope = Math.max(
        Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / cell;
      // Lighting: how much this facet leans toward the dawn sun.
      const dhx = (q.h10 + q.h11 - q.h00 - q.h01) / (2 * cell);
      const dhz = (q.h01 + q.h11 - q.h00 - q.h10) / (2 * cell);
      const nrm = normalize({ x: -dhx, y: 1, z: -dhz });
      const light = 0.58 + 0.62 * Math.max(0,
        nrm.x * SUN.x + nrm.y * SUN.y + nrm.z * SUN.z);
      let base = this.terrainColor(q.cx + cell / 2, q.cz + cell / 2, midH, slope);
      base = [base[0] * light, base[1] * light, base[2] * light];
      ctx.fillStyle = css(this.fogMix(base, q.dist));
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y);
      ctx.lineTo(p01.x, p01.y);
      ctx.closePath();
      ctx.fill();
      // A hairline overdraw hides seams between neighbouring facets.
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  poly(points, fill) {
    const ctx = this.ctx;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.fill();
  }

  groundQuad(x0, z0, x1, z1, lift) {
    const pts = [
      this.project(x0, terrainHeight(x0, z0) + lift, z0),
      this.project(x1, terrainHeight(x1, z0) + lift, z0),
      this.project(x1, terrainHeight(x1, z1) + lift, z1),
      this.project(x0, terrainHeight(x0, z1) + lift, z1),
    ];
    return pts.every(Boolean) ? pts : null;
  }

  drawRunway(mode) {
    const ctx = this.ctx;
    const y = RUNWAY.elevation + 0.35;
    const corners = [
      this.project(-RUNWAY.halfWidth, y, RUNWAY.z0),
      this.project(RUNWAY.halfWidth, y, RUNWAY.z0),
      this.project(RUNWAY.halfWidth, y, RUNWAY.z1),
      this.project(-RUNWAY.halfWidth, y, RUNWAY.z1),
    ];
    if (corners.every(Boolean)) {
      this.poly(corners, '#3d3a44');
      // Apron and taxiway to the hangars.
      const apron = [
        this.project(-190, y - 0.05, -330), this.project(-RUNWAY.halfWidth, y - 0.05, -330),
        this.project(-RUNWAY.halfWidth, y - 0.05, 10), this.project(-190, y - 0.05, 10),
      ];
      if (apron.every(Boolean)) this.poly(apron, '#4a4653');
    }
    // Centreline dashes and threshold piano keys.
    ctx.fillStyle = 'rgba(245,240,225,0.92)';
    for (let z = RUNWAY.z0 + 40; z < RUNWAY.z1 - 30; z += 72) {
      const a = this.project(-1.1, y + 0.06, z);
      const b = this.project(1.1, y + 0.06, z);
      const c = this.project(1.1, y + 0.06, z + 34);
      const d = this.project(-1.1, y + 0.06, z + 34);
      if (a && b && c && d) this.poly([a, b, c, d], 'rgba(245,240,225,0.92)');
    }
    for (const zEnd of [RUNWAY.z0 + 16, RUNWAY.z1 - 46]) {
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const x = i * 6.4;
        const a = this.project(x - 1.6, y + 0.06, zEnd);
        const b = this.project(x + 1.6, y + 0.06, zEnd);
        const c = this.project(x + 1.6, y + 0.06, zEnd + 30);
        const d = this.project(x - 1.6, y + 0.06, zEnd + 30);
        if (a && b && c && d) this.poly([a, b, c, d], 'rgba(245,240,225,0.85)');
      }
    }
    // Precision target zone glows amber.
    if (mode && mode.targetZone) {
      const tz = mode.targetZone;
      const zone = [
        this.project(-RUNWAY.halfWidth + 3, y + 0.1, tz.z0),
        this.project(RUNWAY.halfWidth - 3, y + 0.1, tz.z0),
        this.project(RUNWAY.halfWidth - 3, y + 0.1, tz.z1),
        this.project(-RUNWAY.halfWidth + 3, y + 0.1, tz.z1),
      ];
      if (zone.every(Boolean)) this.poly(zone, 'rgba(255,176,66,0.34)');
    }
    // Edge lights: small warm points that read at dusk distance.
    for (const light of SCENERY.lights) {
      const p = this.project(light.x, RUNWAY.elevation + 1.1, light.z);
      if (!p || p.f > 2600) continue;
      const r = clamp(p.scale * 0.55, 1, 4.2);
      ctx.fillStyle = 'rgba(255,214,140,0.95)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawWater(time) {
    const ctx = this.ctx;
    // Lake surface with a dawn glint.
    const lakePts = [];
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const p = this.project(
        LAKE.x + Math.cos(a) * LAKE.radius * 0.94,
        LAKE.level,
        LAKE.z + Math.sin(a) * LAKE.radius * 0.94);
      if (!p) { lakePts.length = 0; break; }
      lakePts.push(p);
    }
    if (lakePts.length) {
      const grad = ctx.createLinearGradient(0, this.h * 0.3, 0, this.h);
      grad.addColorStop(0, 'rgba(120,170,196,0.88)');
      grad.addColorStop(1, 'rgba(52,96,138,0.94)');
      this.poly(lakePts, grad);
    }
    // River ribbon following its carved bed.
    ctx.lineCap = 'round';
    for (let z = -4200; z < 4200; z += 160) {
      const a = this.project(riverCenterX(z), 94.5, z);
      const b = this.project(riverCenterX(z + 160), 94.5, z + 160);
      if (!a || !b || a.f > 4200) continue;
      const wdt = clamp(46 * a.scale, 1, 90);
      ctx.strokeStyle = 'rgba(86,140,172,0.9)';
      ctx.lineWidth = wdt;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      if (Math.sin(z * 0.05 + time * 2) > 0.55) {
        ctx.strokeStyle = 'rgba(255,205,150,0.35)';
        ctx.lineWidth = Math.max(1, wdt * 0.24);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }

  drawScenery(plane, time) {
    const ctx = this.ctx;
    const items = [];
    for (const t of SCENERY.trees) {
      const d = Math.hypot(t.x - plane.x, t.z - plane.z);
      if (d < 2100) items.push({ kind: 'tree', d, o: t });
    }
    for (const hs of SCENERY.houses) {
      const d = Math.hypot(hs.x - plane.x, hs.z - plane.z);
      if (d < 2600) items.push({ kind: 'house', d, o: hs });
    }
    for (const lm of SCENERY.landmarks) {
      const d = Math.hypot(lm.x - plane.x, lm.z - plane.z);
      if (d < 3200) items.push({ kind: 'landmark', d, o: lm });
    }
    items.sort((a, b) => b.d - a.d);
    const cap = 620;
    for (let i = 0; i < Math.min(items.length, cap); i++) {
      const it = items[i];
      if (it.kind === 'tree') this.drawPine(it.o, it.d);
      else if (it.kind === 'house') this.drawHouse(it.o, it.d, time);
      else this.drawLandmark(it.o, it.d);
    }
  }

  drawPine(tree, dist) {
    const base = this.project(tree.x, tree.y, tree.z);
    if (!base) return;
    const hgt = 17 * tree.s * base.scale;
    if (hgt < 2.2) return;
    const wdt = hgt * 0.34;
    const tone = tree.tone;
    const green = this.fogMix(
      [34 + tone * 26, 78 + tone * 34, 44 + tone * 18], dist);
    const ctx = this.ctx;
    ctx.fillStyle = css(green);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y - hgt);
    ctx.lineTo(base.x - wdt, base.y);
    ctx.lineTo(base.x + wdt, base.y);
    ctx.closePath();
    ctx.fill();
    // Sunlit eastern flank.
    ctx.fillStyle = css(this.fogMix(
      [86 + tone * 40, 128 + tone * 36, 58], dist), 0.85);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y - hgt);
    ctx.lineTo(base.x + wdt, base.y);
    ctx.lineTo(base.x + wdt * 0.18, base.y);
    ctx.closePath();
    ctx.fill();
  }

  box(x, y, z, w, d, hgt, rot, wall, roof) {
    const cos = Math.cos(rot || 0), sin = Math.sin(rot || 0);
    const corner = (lx, lz, ly) => this.project(
      x + lx * cos - lz * sin, y + ly, z + lx * sin + lz * cos);
    const b = [
      corner(-w / 2, -d / 2, 0), corner(w / 2, -d / 2, 0),
      corner(w / 2, d / 2, 0), corner(-w / 2, d / 2, 0),
    ];
    const t = [
      corner(-w / 2, -d / 2, hgt), corner(w / 2, -d / 2, hgt),
      corner(w / 2, d / 2, hgt), corner(-w / 2, d / 2, hgt),
    ];
    if (!b.every(Boolean) || !t.every(Boolean)) return;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.poly([b[i], b[j], t[j], t[i]],
        css(mix(wall, [40, 30, 44], i % 2 ? 0.34 : 0.05)));
    }
    this.poly(t, css(roof));
  }

  drawHouse(house, dist, time) {
    const wall = this.fogMix([196, 168, 146], dist);
    const roof = this.fogMix([112, 62, 58], dist);
    this.box(house.x, house.y, house.z, house.w, house.d, house.hgt,
      house.rot, wall, roof);
    if (dist < 1500 && house.lit > 0.35) {
      const p = this.project(house.x, house.y + house.hgt * 0.55, house.z);
      if (p) {
        const flicker = 0.75 + 0.25 * Math.sin(time * 3 + house.lit * 40);
        this.ctx.fillStyle = 'rgba(255,196,110,' + (0.8 * flicker) + ')';
        const r = clamp(p.scale * 1.1, 0.8, 3.4);
        this.ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
      }
    }
  }

  drawLandmark(lm, dist) {
    const wall = this.fogMix([210, 196, 178], dist);
    const roof = this.fogMix([96, 58, 66], dist);
    if (lm.kind === 'spire') {
      this.box(lm.x, lm.y, lm.z, 18, 30, 22, 0.2, wall, roof);
      const tip = this.project(lm.x, lm.y + 58, lm.z);
      const bl = this.project(lm.x - 6, lm.y + 22, lm.z);
      const br = this.project(lm.x + 6, lm.y + 22, lm.z);
      if (tip && bl && br) this.poly([bl, br, tip], css(roof));
    } else if (lm.kind === 'hangar') {
      this.box(lm.x, lm.y, lm.z, 64, 92, 20, 0,
        this.fogMix([148, 156, 168], dist), this.fogMix([88, 96, 112], dist));
    } else {
      this.box(lm.x, lm.y, lm.z, 16, 16, 44, 0, wall, roof);
      const cap = this.project(lm.x, lm.y + 52, lm.z);
      const bl = this.project(lm.x - 10, lm.y + 44, lm.z);
      const br = this.project(lm.x + 10, lm.y + 44, lm.z);
      if (cap && bl && br) this.poly([bl, br, cap], css(roof));
    }
  }

  drawClouds(time) {
    const ctx = this.ctx;
    const sorted = SCENERY.clouds
      .map((c) => ({ c, d: Math.hypot(c.x - this.cam.x, c.z - this.cam.z) }))
      .sort((a, b) => b.d - a.d);
    for (const { c } of sorted) {
      const driftX = c.x + ((time * c.drift) % 900);
      const p = this.project(driftX, c.y, c.z);
      if (!p || p.f > 9000) continue;
      const r = c.r * p.scale;
      if (r < 6) continue;
      for (let i = 0; i < 4; i++) {
        const ox = (i - 1.5) * r * 0.42;
        const oy = Math.sin(i * 2.3 + c.warm * 9) * r * 0.1;
        const grad = ctx.createRadialGradient(
          p.x + ox, p.y + oy, 0, p.x + ox, p.y + oy, r * 0.62);
        grad.addColorStop(0, 'rgba(255,214,182,0.20)');
        grad.addColorStop(0.65, 'rgba(240,170,150,0.09)');
        grad.addColorStop(1, 'rgba(240,170,150,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(p.x + ox, p.y + oy, r * 0.62, r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawRings(rings, nextIndex, time) {
    const ctx = this.ctx;
    const order = rings
      .map((ring, i) => ({
        ring, i,
        d: Math.hypot(ring.x - this.cam.x, ring.z - this.cam.z),
      }))
      .sort((a, b) => b.d - a.d);
    for (const { ring, i } of order) {
      const done = i < nextIndex;
      const isNext = i === nextIndex;
      const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
      const rx = nz, rz = -nx; // ring's local right
      const pts = [];
      const segs = 36;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const px = ring.x + rx * Math.cos(a) * ring.radius;
        const py = ring.y + Math.sin(a) * ring.radius;
        const pz = ring.z + rz * Math.cos(a) * ring.radius;
        const p = this.project(px, py, pz);
        if (!p) { pts.length = 0; break; }
        pts.push(p);
      }
      if (!pts.length) continue;
      const pulse = isNext ? 0.75 + 0.25 * Math.sin(time * 5) : 1;
      ctx.lineWidth = clamp(2.6 * (pts[0].scale || 1), 1.6, 13);
      ctx.strokeStyle = done
        ? 'rgba(120,220,170,0.30)'
        : isNext
          ? 'rgba(255,190,80,' + (0.95 * pulse) + ')'
          : 'rgba(255,150,90,0.42)';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      if (isNext) {
        // Beacon pillar so the next gate reads across the valley.
        const top = this.project(ring.x, ring.y + 260, ring.z);
        const mid = this.project(ring.x, ring.y, ring.z);
        if (top && mid) {
          const grad = ctx.createLinearGradient(mid.x, mid.y, top.x, top.y);
          grad.addColorStop(0, 'rgba(255,196,92,0.5)');
          grad.addColorStop(1, 'rgba(255,196,92,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = clamp(3 * mid.scale, 2, 10);
          ctx.beginPath(); ctx.moveTo(mid.x, mid.y);
          ctx.lineTo(top.x, top.y); ctx.stroke();
        }
      }
    }
  }

  // The jet itself: a twin-tail dawn-patrol fighter drawn as layered
  // vector shapes, banked and pitched with the real attitude.
  drawAircraft(plane, time) {
    const ctx = this.ctx;
    const cx = this.w / 2;
    const cy = this.h * 0.585 - plane.pitch * this.h * 0.10
      + Math.sin(time * 2.1) * (plane.airborne ? 1.6 : 0);
    const s = this.h / 720 * 1.12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-(plane.roll - this.camRoll) * 0.92);
    ctx.scale(s, s);

    // Afterburner flames first, behind everything.
    if (plane.burner || plane.throttle > 0.72) {
      const power = plane.burner ? 1 : (plane.throttle - 0.72) * 2.2;
      for (const nx of [-13, 13]) {
        const flick = 0.85 + Math.random() * 0.35;
        const len = (46 + 74 * power) * flick;
        const grad = ctx.createLinearGradient(0, 34, 0, 34 + len);
        grad.addColorStop(0, 'rgba(190,230,255,0.95)');
        grad.addColorStop(0.25, 'rgba(110,180,255,0.8)');
        grad.addColorStop(0.6, 'rgba(255,150,60,0.55)');
        grad.addColorStop(1, 'rgba(255,90,30,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(nx - 7.5, 34);
        ctx.lineTo(nx, 34 + len);
        ctx.lineTo(nx + 7.5, 34);
        ctx.closePath();
        ctx.fill();
      }
    }

    const body = '#46506b';
    const bodyDark = '#323b52';
    const bodyLight = '#6d7ea6';
    const accent = '#e8763a';

    // Swept main wings with ember tips.
    for (const side of [-1, 1]) {
      ctx.fillStyle = bodyDark;
      ctx.beginPath();
      ctx.moveTo(side * 16, -6);
      ctx.lineTo(side * 118, 40);
      ctx.lineTo(side * 124, 52);
      ctx.lineTo(side * 20, 34);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(side * 102, 33);
      ctx.lineTo(side * 118, 40);
      ctx.lineTo(side * 124, 52);
      ctx.lineTo(side * 106, 47);
      ctx.closePath();
      ctx.fill();
      // Tailplanes.
      ctx.fillStyle = bodyDark;
      ctx.beginPath();
      ctx.moveTo(side * 14, 26);
      ctx.lineTo(side * 58, 46);
      ctx.lineTo(side * 60, 54);
      ctx.lineTo(side * 16, 40);
      ctx.closePath();
      ctx.fill();
      // Twin fins, canted outward.
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.moveTo(side * 17, 34);
      ctx.lineTo(side * 30, -34);
      ctx.lineTo(side * 40, -30);
      ctx.lineTo(side * 27, 36);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(side * 28, -22);
      ctx.lineTo(side * 30, -34);
      ctx.lineTo(side * 40, -30);
      ctx.lineTo(side * 37, -18);
      ctx.closePath();
      ctx.fill();
    }

    // Fuselage: a tapered spine from nose to nozzles.
    const fus = ctx.createLinearGradient(-24, 0, 24, 0);
    fus.addColorStop(0, bodyDark);
    fus.addColorStop(0.42, bodyLight);
    fus.addColorStop(0.58, body);
    fus.addColorStop(1, bodyDark);
    ctx.fillStyle = fus;
    ctx.beginPath();
    ctx.moveTo(0, -86);
    ctx.quadraticCurveTo(15, -58, 19, -18);
    ctx.quadraticCurveTo(23, 12, 20, 38);
    ctx.lineTo(-20, 38);
    ctx.quadraticCurveTo(-23, 12, -19, -18);
    ctx.quadraticCurveTo(-15, -58, 0, -86);
    ctx.closePath();
    ctx.fill();

    // Canopy glass catching the dawn.
    const glass = ctx.createLinearGradient(-9, -62, 9, -24);
    glass.addColorStop(0, '#ffd9a3');
    glass.addColorStop(0.45, '#7fb4d8');
    glass.addColorStop(1, '#2c4a6e');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.ellipse(0, -42, 8.6, 21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-3, -52, 2.6, 8, -0.25, 0, Math.PI * 2);
    ctx.fill();

    // Spine stripe and nozzles.
    ctx.fillStyle = accent;
    ctx.fillRect(-2.4, -20, 4.8, 52);
    for (const nx of [-13, 13]) {
      ctx.fillStyle = '#1d2230';
      ctx.beginPath();
      ctx.ellipse(nx, 38, 8.4, 5.4, 0, 0, Math.PI * 2);
      ctx.fill();
      const glow = plane.throttle;
      ctx.fillStyle = 'rgba(255,' + Math.round(120 + glow * 110)
        + ',60,' + (0.25 + glow * 0.7) + ')';
      ctx.beginPath();
      ctx.ellipse(nx, 38, 4.6, 2.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Navigation lights: red left, green right, strobing white tail.
    const strobe = (time % 1.1) < 0.07;
    ctx.fillStyle = 'rgba(255,70,60,0.95)';
    ctx.beginPath(); ctx.arc(-122, 48, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(80,255,140,0.95)';
    ctx.beginPath(); ctx.arc(122, 48, 3.4, 0, Math.PI * 2); ctx.fill();
    if (strobe) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(0, 40, 3, 0, Math.PI * 2); ctx.fill();
    }

    // Flaps visibly droop when deployed.
    if (plane.flaps) {
      ctx.fillStyle = 'rgba(30,36,54,0.9)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 24, 34);
        ctx.lineTo(side * 84, 48);
        ctx.lineTo(side * 84, 58);
        ctx.lineTo(side * 24, 44);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawContrails(plane, time) {
    if (!plane.airborne || plane.gLoad < 1.7) return;
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(255,240,225,0.4)';
    ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      const tipX = this.w / 2 + side * this.h * 0.185;
      const tipY = this.h * 0.66;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.quadraticCurveTo(
        tipX - side * 30, tipY + this.h * 0.1,
        tipX - side * 90, tipY + this.h * 0.24 + Math.sin(time * 6 + side) * 4);
      ctx.stroke();
    }
  }

  // ----------------------------------------------------------------
  // HUD: instruments that look flown, not pasted on.
  // ----------------------------------------------------------------
  panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(16,14,34,0.52)';
    ctx.strokeStyle = 'rgba(255,205,150,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 9);
    ctx.fill();
    ctx.stroke();
  }

  drawHud(state) {
    const ctx = this.ctx;
    const p = state.plane;
    const w = this.w, h = this.h;
    const u = h / 720;
    ctx.textBaseline = 'middle';

    // Heading tape across the top.
    const tapeW = Math.min(460 * u, w * 0.44);
    this.panel(w / 2 - tapeW / 2, 14 * u, tapeW, 40 * u);
    const hdg = headingDeg(p.heading);
    ctx.save();
    ctx.beginPath();
    ctx.rect(w / 2 - tapeW / 2 + 4, 14 * u, tapeW - 8, 40 * u);
    ctx.clip();
    ctx.font = '600 ' + 15 * u + 'px "Segoe UI", Arial';
    ctx.textAlign = 'center';
    for (let d = -60; d <= 60; d += 10) {
      const deg = Math.round((hdg + d) / 10) * 10;
      const off = ((deg - hdg + 540) % 360) - 180;
      const x = w / 2 + off * (tapeW / 130);
      const norm = ((deg % 360) + 360) % 360;
      const label = norm % 90 === 0
        ? ['N', 'E', 'S', 'W'][norm / 90]
        : norm % 30 === 0 ? String(norm / 10).padStart(2, '0') : '';
      ctx.fillStyle = deg % 90 === 0 ? '#ffd9a0' : 'rgba(255,230,200,0.75)';
      ctx.fillText(label, x, 30 * u);
      ctx.fillRect(x - 0.75, 42 * u, 1.5, 7 * u);
    }
    ctx.restore();
    ctx.fillStyle = '#ffb054';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 7 * u, 14 * u);
    ctx.lineTo(w / 2 + 7 * u, 14 * u);
    ctx.lineTo(w / 2, 23 * u);
    ctx.closePath();
    ctx.fill();
    ctx.font = '700 ' + 17 * u + 'px "Segoe UI", Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9c4';
    ctx.fillText(
      String(Math.round(hdg)).padStart(3, '0') + '° ' + compassPoint(p.heading),
      w / 2, 70 * u);

    // Left: altitude + vertical speed. Right: speed.
    const altFt = Math.round((p.y - RUNWAY.elevation) * 3.281);
    const agl = Math.max(0, Math.round(p.y - terrainHeight(p.x, p.z)));
    this.panel(16 * u, h * 0.34, 128 * u, 118 * u);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,217,160,0.8)';
    ctx.font = '600 ' + 12 * u + 'px "Segoe UI", Arial';
    ctx.fillText('ALTITUDE', 28 * u, h * 0.34 + 20 * u);
    ctx.fillStyle = '#fff3dc';
    ctx.font = '700 ' + 30 * u + 'px "Segoe UI", Arial';
    ctx.fillText(String(Math.max(0, altFt)), 28 * u, h * 0.34 + 50 * u);
    ctx.font = '600 ' + 13 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = agl < 60 && p.airborne ? '#ff9d6b' : 'rgba(255,230,200,0.85)';
    ctx.fillText('AGL ' + agl + ' m', 28 * u, h * 0.34 + 80 * u);
    const vsi = p.vy;
    ctx.fillStyle = vsi < -6 ? '#ff9d6b' : '#bfe8c8';
    ctx.fillText(
      (vsi >= 0 ? '▲ +' : '▼ ') + vsi.toFixed(1) + ' m/s',
      28 * u, h * 0.34 + 102 * u);

    const knots = Math.round(p.speed * 1.944);
    this.panel(w - 144 * u, h * 0.34, 128 * u, 118 * u);
    ctx.fillStyle = 'rgba(255,217,160,0.8)';
    ctx.font = '600 ' + 12 * u + 'px "Segoe UI", Arial';
    ctx.fillText('AIRSPEED', w - 132 * u, h * 0.34 + 20 * u);
    ctx.fillStyle = p.stall ? '#ff7a5c' : '#fff3dc';
    ctx.font = '700 ' + 30 * u + 'px "Segoe UI", Arial';
    ctx.fillText(String(knots), w - 132 * u, h * 0.34 + 50 * u);
    ctx.font = '600 ' + 13 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = 'rgba(255,230,200,0.85)';
    ctx.fillText('KT · Mach ' + (p.speed / 343).toFixed(2), w - 132 * u, h * 0.34 + 80 * u);
    ctx.fillText('G ' + p.gLoad.toFixed(1), w - 132 * u, h * 0.34 + 102 * u);

    // Score and clock, top corners.
    this.panel(16 * u, 14 * u, 168 * u, 62 * u);
    ctx.fillStyle = 'rgba(255,217,160,0.8)';
    ctx.font = '600 ' + 11 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.mode.name, 28 * u, 30 * u);
    ctx.fillStyle = '#fff3dc';
    ctx.font = '700 ' + 24 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.score.toLocaleString('en-US'), 28 * u, 57 * u);

    this.panel(w - 184 * u, 14 * u, 168 * u, 62 * u);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,217,160,0.8)';
    ctx.font = '600 ' + 11 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.mode.par ? 'TIME · PAR ' + formatClock(state.mode.par) : 'TIME',
      w - 28 * u, 30 * u);
    ctx.fillStyle = state.mode.par && state.timer > state.mode.par
      ? '#ff9d6b' : '#fff3dc';
    ctx.font = '700 ' + 24 * u + 'px "Segoe UI", Arial';
    ctx.fillText(formatClock(state.timer), w - 28 * u, 57 * u);
    ctx.textAlign = 'left';

    // Throttle + burner heat, bottom centre.
    const barW = 300 * u, barX = w / 2 - barW / 2, barY = h - 52 * u;
    this.panel(barX - 12 * u, barY - 26 * u, barW + 24 * u, 58 * u);
    ctx.fillStyle = 'rgba(255,217,160,0.85)';
    ctx.font = '600 ' + 11 * u + 'px "Segoe UI", Arial';
    ctx.fillText('THR', barX, barY - 13 * u);
    ctx.textAlign = 'right';
    ctx.fillText(
      (p.flaps ? 'FLAPS · ' : '') + (p.brake ? 'BRAKE · ' : '')
      + (p.burner ? 'BURNER' : Math.round(p.throttle * 100) + '%'),
      barX + barW, barY - 13 * u);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(barX, barY, barW, 9 * u);
    const thrGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    thrGrad.addColorStop(0, '#7fd4a8');
    thrGrad.addColorStop(0.75, '#ffc46b');
    thrGrad.addColorStop(1, '#ff7a4d');
    ctx.fillStyle = thrGrad;
    ctx.fillRect(barX, barY, barW * p.throttle, 9 * u);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(barX, barY + 13 * u, barW, 5 * u);
    ctx.fillStyle = p.heatLock ? '#ff5c48' : '#ff9d54';
    ctx.fillRect(barX, barY + 13 * u, barW * p.heat, 5 * u);

    // Flight-path marker and boresight.
    ctx.strokeStyle = 'rgba(190,255,205,0.9)';
    ctx.lineWidth = 2;
    const fpmY = h * 0.5 - p.pitch * h * 0.16;
    ctx.beginPath();
    ctx.arc(w / 2, fpmY, 13 * u, 0, Math.PI * 2);
    ctx.moveTo(w / 2 - 26 * u, fpmY); ctx.lineTo(w / 2 - 13 * u, fpmY);
    ctx.moveTo(w / 2 + 13 * u, fpmY); ctx.lineTo(w / 2 + 26 * u, fpmY);
    ctx.moveTo(w / 2, fpmY - 13 * u); ctx.lineTo(w / 2, fpmY - 22 * u);
    ctx.stroke();

    // Next-gate arrow with distance.
    if (state.nextRing) {
      const ring = state.nextRing;
      const dist = Math.hypot(ring.x - p.x, ring.y - p.y, ring.z - p.z);
      const bearing = Math.atan2(ring.x - p.x, ring.z - p.z);
      let rel = bearing - p.heading;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      const ax = w / 2, ay = 118 * u;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(rel);
      ctx.fillStyle = '#ffb054';
      ctx.beginPath();
      ctx.moveTo(0, -15 * u);
      ctx.lineTo(9 * u, 8 * u);
      ctx.lineTo(0, 3 * u);
      ctx.lineTo(-9 * u, 8 * u);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe9c4';
      ctx.font = '700 ' + 15 * u + 'px "Segoe UI", Arial';
      ctx.fillText(
        'GATE ' + (state.ringIndex + 1) + '/' + state.mode.rings.length
        + ' · ' + Math.round(dist) + ' m', ax, ay + 30 * u);
      ctx.textAlign = 'left';
    }

    // Warnings and centre messages.
    if (p.stall) {
      ctx.textAlign = 'center';
      ctx.font = '800 ' + 30 * u + 'px "Segoe UI", Arial';
      ctx.fillStyle = Math.sin(state.time * 10) > 0 ? '#ff6b4d' : '#ffd9a0';
      ctx.fillText('STALL — NOSE DOWN', w / 2, h * 0.30);
      ctx.textAlign = 'left';
    } else if (!p.airborne && p.speed > 8 && state.phase === 'roll') {
      ctx.textAlign = 'center';
      ctx.font = '700 ' + 20 * u + 'px "Segoe UI", Arial';
      ctx.fillStyle = p.speed >= 46 ? '#9fe8b0' : 'rgba(255,233,196,0.9)';
      ctx.fillText(
        p.speed >= 46 ? 'ROTATE — PULL UP (↓ / S-mouse)' : 'ROLLING… ' + knots + ' KT',
        w / 2, h * 0.30);
      ctx.textAlign = 'left';
    }
    if (state.message && state.time < state.messageUntil) {
      ctx.textAlign = 'center';
      ctx.font = '700 ' + 25 * u + 'px "Segoe UI", Arial';
      ctx.fillStyle = 'rgba(20,12,30,0.55)';
      const tw = ctx.measureText(state.message).width;
      ctx.beginPath();
      ctx.roundRect(w / 2 - tw / 2 - 18 * u, h * 0.205, tw + 36 * u, 44 * u, 10 * u);
      ctx.fill();
      ctx.fillStyle = '#ffe9c4';
      ctx.fillText(state.message, w / 2, h * 0.205 + 23 * u);
      ctx.textAlign = 'left';
    }

    this.drawMinimap(state);
  }

  drawMinimap(state) {
    const ctx = this.ctx;
    const u = this.h / 720;
    const size = 148 * u;
    const x0 = this.w - size - 16 * u;
    const y0 = this.h - size - 16 * u;
    this.panel(x0, y0, size, size);
    const map = (wx, wz) => ({
      x: x0 + size / 2 + (wx / 5200) * (size / 2 - 8 * u),
      y: y0 + size / 2 - (wz / 5200) * (size / 2 - 8 * u),
    });
    // Valley tint, river, lake, runway.
    ctx.fillStyle = 'rgba(90,130,80,0.35)';
    ctx.fillRect(x0 + size * 0.36, y0 + 6 * u, size * 0.28, size - 12 * u);
    ctx.strokeStyle = 'rgba(110,170,205,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let z = -4200; z <= 4200; z += 300) {
      const pt = map(riverCenterX(z), z);
      if (z === -4200) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    const lake = map(LAKE.x, LAKE.z);
    ctx.fillStyle = 'rgba(110,170,205,0.75)';
    ctx.beginPath();
    ctx.arc(lake.x, lake.y, size * 0.075, 0, Math.PI * 2);
    ctx.fill();
    const r0 = map(0, RUNWAY.z0), r1 = map(0, RUNWAY.z1);
    ctx.strokeStyle = '#ffe9c4';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y); ctx.stroke();
    // Gates: done green, next amber, rest faint.
    state.mode.rings.forEach((ring, i) => {
      const pt = map(ring.x, ring.z);
      ctx.fillStyle = i < state.ringIndex ? '#7fe0a8'
        : i === state.ringIndex ? '#ffb054' : 'rgba(255,200,150,0.45)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, i === state.ringIndex ? 4.4 * u : 3 * u, 0, Math.PI * 2);
      ctx.fill();
    });
    // The jet as a heading wedge.
    const p = state.plane;
    const pt = map(p.x, p.z);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(p.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7 * u);
    ctx.lineTo(4.6 * u, 5 * u);
    ctx.lineTo(0, 2.4 * u);
    ctx.lineTo(-4.6 * u, 5 * u);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,217,160,0.85)';
    ctx.font = '600 ' + 10 * u + 'px "Segoe UI", Arial';
    ctx.fillText('N', x0 + size / 2 - 3 * u, y0 + 11 * u);
  }

  // ----------------------------------------------------------------
  // Screens
  // ----------------------------------------------------------------
  drawTitle(state) {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    const u = h / 720;
    if (this.backdrop && this.backdrop.complete && this.backdrop.naturalWidth) {
      const img = this.backdrop;
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      this.drawSky(state.plane);
    }
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(18,10,36,0.42)');
    shade.addColorStop(0.55, 'rgba(18,10,36,0.18)');
    shade.addColorStop(1, 'rgba(14,8,28,0.78)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.font = '600 ' + 15 * u + 'px "Segoe UI", Arial';
    ctx.fillText('D A W N   P A T R O L   O V E R   T H E   V A L L E Y', w / 2, h * 0.115);
    ctx.font = '800 ' + 84 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = '#fff3dc';
    ctx.shadowColor = 'rgba(255,140,60,0.65)';
    ctx.shadowBlur = 34 * u;
    ctx.fillText('EMBERFALL', w / 2, h * 0.225);
    ctx.shadowBlur = 0;
    ctx.font = '600 ' + 21 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = '#ffc98f';
    ctx.fillText('VALLEY FLIGHT', w / 2, h * 0.275);

    if (this.planeArt && this.planeArt.complete && this.planeArt.naturalWidth) {
      const pw = 330 * u;
      const ph = pw * this.planeArt.naturalHeight / this.planeArt.naturalWidth;
      ctx.drawImage(this.planeArt, w / 2 - pw / 2, h * 0.30, pw, ph);
    }

    // Mode cards.
    const cardW = Math.min(268 * u, w * 0.225);
    const cardH = 118 * u;
    const gap = 14 * u;
    const totalW = cardW * MODES.length + gap * (MODES.length - 1);
    const startX = w / 2 - totalW / 2;
    const cardY = h * 0.585;
    MODES.forEach((mode, i) => {
      const x = startX + i * (cardW + gap);
      const selected = i === state.selectedMode;
      ctx.fillStyle = selected ? 'rgba(255,150,70,0.30)' : 'rgba(16,14,34,0.58)';
      ctx.strokeStyle = selected ? '#ffb054' : 'rgba(255,205,150,0.35)';
      ctx.lineWidth = selected ? 2.4 : 1;
      ctx.beginPath();
      ctx.roundRect(x, cardY, cardW, cardH, 12 * u);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = selected ? '#fff3dc' : '#ffd9a0';
      ctx.font = '800 ' + 17 * u + 'px "Segoe UI", Arial';
      ctx.fillText((i + 1) + ' · ' + mode.name, x + cardW / 2, cardY + 26 * u);
      ctx.fillStyle = 'rgba(255,238,218,0.88)';
      ctx.font = '400 ' + 13.5 * u + 'px "Segoe UI", Arial';
      wrapText(ctx, mode.blurb, x + cardW / 2, cardY + 52 * u, cardW - 26 * u, 18 * u);
    });

    ctx.fillStyle = '#ffe9c4';
    ctx.font = '700 ' + 19 * u + 'px "Segoe UI", Arial';
    const blink = 0.65 + 0.35 * Math.sin(state.time * 3.2);
    ctx.globalAlpha = blink;
    ctx.fillText('PRESS ENTER OR CLICK TO FLY', w / 2, h * 0.815);
    ctx.globalAlpha = 1;
    ctx.font = '400 ' + 14.5 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = 'rgba(255,233,196,0.85)';
    ctx.fillText(
      'W/S throttle · ↑↓ pitch · ←→ bank · Shift burner · F flaps · B brake · mouse steers · M mute · P pause',
      w / 2, h * 0.875);
    ctx.fillText(
      'Take off north, thread the amber gates, land gentle on the strip. Mind the stall.',
      w / 2, h * 0.915);
    ctx.textAlign = 'left';
  }

  drawDebrief(state) {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    const u = h / 720;
    ctx.fillStyle = 'rgba(14,8,28,0.55)';
    ctx.fillRect(0, 0, w, h);
    const cardW = 520 * u, cardH = 380 * u;
    const x = w / 2 - cardW / 2, y = h / 2 - cardH / 2;
    ctx.fillStyle = 'rgba(22,16,42,0.92)';
    ctx.strokeStyle = '#ffb054';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 16 * u);
    ctx.fill(); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.font = '600 ' + 14 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.mode.name + ' — DEBRIEF', w / 2, y + 42 * u);
    ctx.fillStyle = '#fff3dc';
    ctx.font = '800 ' + 38 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.debrief.headline, w / 2, y + 92 * u);
    ctx.font = '400 ' + 17 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = 'rgba(255,238,218,0.9)';
    state.debrief.lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, y + 140 * u + i * 30 * u);
    });
    ctx.fillStyle = '#ffc98f';
    ctx.font = '800 ' + 30 * u + 'px "Segoe UI", Arial';
    ctx.fillText('SCORE ' + state.score.toLocaleString('en-US'), w / 2, y + cardH - 86 * u);
    ctx.font = '600 ' + 16 * u + 'px "Segoe UI", Arial';
    ctx.fillStyle = '#ffe9c4';
    ctx.fillText('ENTER — fly again · ESC — title screen', w / 2, y + cardH - 40 * u);
    ctx.textAlign = 'left';
  }

  drawOverlay(state) {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    const u = h / 720;
    ctx.fillStyle = 'rgba(14,8,28,0.62)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3dc';
    ctx.font = '800 ' + 40 * u + 'px "Segoe UI", Arial';
    ctx.fillText(state.paused ? 'PAUSED' : 'CONTROLS', w / 2, h * 0.24);
    const rows = [
      ['W / S', 'throttle up / down'],
      ['↑ ↓ or mouse', 'pitch (pull to climb)'],
      ['← → or A / D', 'bank and turn'],
      ['Shift', 'afterburner — watch the heat bar'],
      ['F', 'flaps: slower stall, more drag'],
      ['B', 'air brake / wheel brake'],
      ['R', 'restart sortie'],
      ['M', 'mute'],
      ['P or Esc', 'pause'],
      ['1 – 4', 'pick a mission on the title screen'],
    ];
    ctx.font = '400 ' + 18 * u + 'px "Segoe UI", Arial';
    rows.forEach((row, i) => {
      const y = h * 0.33 + i * 34 * u;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffc98f';
      ctx.fillText(row[0], w / 2 - 18 * u, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,238,218,0.92)';
      ctx.fillText(row[1], w / 2 + 18 * u, y);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9c4';
    ctx.font = '600 ' + 16 * u + 'px "Segoe UI", Arial';
    ctx.fillText('P or Esc to resume', w / 2, h * 0.33 + rows.length * 34 * u + 26 * u);
    ctx.textAlign = 'left';
  }

  // Air streaking past the canopy at speed: short radial lines whose
  // length and opacity track velocity, strongest with the burner lit.
  drawSpeedStreaks(plane) {
    if (!plane.airborne || plane.speed < 95) return;
    const ctx = this.ctx;
    const intensity = clamp((plane.speed - 95) / 110, 0, 1)
      * (plane.burner ? 1.25 : 1);
    ctx.strokeStyle = 'rgba(255,240,220,' + (0.34 * intensity) + ')';
    ctx.lineWidth = 2;
    const cx = this.w / 2, cy = this.h * 0.52;
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + (i % 5) * 0.13;
      const r0 = this.h * (0.34 + (i % 7) * 0.045);
      const len = this.h * 0.05 * intensity * (0.6 + (i % 4) * 0.22);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0 * 0.72);
      ctx.lineTo(
        cx + Math.cos(angle) * (r0 + len),
        cy + Math.sin(angle) * (r0 + len) * 0.72);
      ctx.stroke();
    }
  }

  drawWorld(state) {
    const plane = state.plane;
    if (this.shake > 0.01) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(
        (Math.random() - 0.5) * this.shake * 22,
        (Math.random() - 0.5) * this.shake * 22);
    }
    this.drawSky(plane);
    this.drawTerrain(plane, state.quality);
    this.drawWater(state.time);
    this.drawRunway(state.mode);
    this.drawScenery(plane, state.time);
    this.drawRings(state.mode.rings, state.ringIndex, state.time);
    this.drawClouds(state.time);
    this.drawContrails(plane, state.time);
    this.drawAircraft(plane, state.time);
    this.drawSpeedStreaks(plane);
    if (this.shake > 0.01) this.ctx.restore();
  }
}

function wrapText(ctx, text, cx, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, cx, yy);
      yy += lineHeight;
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) ctx.fillText(line, cx, yy);
}

export { clamp, stallSpeedOf };
