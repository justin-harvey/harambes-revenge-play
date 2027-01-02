// Real-time 3D ground displacement, organic cratering, moisture seepage, and traveling shockwave field.
import * as THREE from 'three';
import { clamp, vrnd as rnd } from '../sim/math.js?v=b422ca1';

export const GROUND_SPAN = 48;
export const MAX_H = 0.55;
const N = 256;
const HALF = GROUND_SPAN * 0.5;
const TEXEL = GROUND_SPAN / N;
const INV_TEXEL = N / GROUND_SPAN;
const H_MIN = -0.34;
const H_MAX = 0.32;
const WAVE_SLOTS = 4;

const { sin, cos, exp, sqrt, hypot, atan2, max, min, floor, abs, PI } = Math;

export const WAVE_GLSL = `
uniform vec4 uWPos[${WAVE_SLOTS}];
uniform vec4 uWPar[${WAVE_SLOTS}];
float waveH(vec2 w) {
  float h = 0.0;
  for (int i = 0; i < ${WAVE_SLOTS}; i++) {
    vec4 wp = uWPos[i];
    vec4 pr = uWPar[i];
    if (pr.w < 0.5 || wp.w <= 0.001) continue;
    float d = length(w - wp.xy);
    float dr = d - wp.z;
    float iw = 1.0 / max(pr.x, 0.1);
    float c1 = exp(-(dr * dr) * (iw * iw));
    float dr2 = dr + pr.x * 1.05;
    float c2 = exp(-(dr2 * dr2) * (iw * iw));
    h += (c1 - 0.35 * c2) * pr.y * wp.w;
  }
  return h;
}
`;

export class GroundField {
  constructor() {
    this.N = N;
    this.span = GROUND_SPAN;
    const len = N * N;
    this.h = new Float32Array(len);
    this.scar = new Float32Array(len);
    this.wet = new Float32Array(len);
    this.rim = new Float32Array(len);
    this.data = new Uint8Array(len * 4);

    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.ClampToEdgeWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.flipY = false;

    this.uWPos = { value: Array.from({ length: WAVE_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
    this.uWPar = { value: Array.from({ length: WAVE_SLOTS }, () => new THREE.Vector4(1, 0, 0, 0)) };
    this.waves = Array.from({ length: WAVE_SLOTS }, () => ({ active: false, x: 0, z: 0, r: 0, maxR: 1, speed: 1, width: 1, height: 0, grassPush: 0, baseStr: 0 }));
    this.waveIdx = 0;
    this.stamps = [];
    this.dirty = false;
    this.clear();
  }

  _packTexel(idx) {
    const k = idx * 4;
    const hv = clamp((this.h[idx] / (MAX_H * 2) + 128 / 255) * 255, 0, 255);
    this.data[k] = hv | 0;
    this.data[k + 1] = clamp(this.scar[idx] * 255, 0, 255) | 0;
    this.data[k + 2] = clamp(this.wet[idx] * 255, 0, 255) | 0;
    this.data[k + 3] = clamp(this.rim[idx] * 255, 0, 255) | 0;
  }

  clear() {
    this.h.fill(0);
    this.scar.fill(0);
    this.wet.fill(0);
    this.rim.fill(0);
    for (let i = 0; i < N * N; i++) {
      const k = i * 4;
      this.data[k] = 128;
      this.data[k + 1] = 0;
      this.data[k + 2] = 0;
      this.data[k + 3] = 0;
    }
    this.stamps.length = 0;
    for (let i = 0; i < WAVE_SLOTS; i++) {
      this.waves[i].active = false;
      this.uWPos.value[i].set(0, 0, 0, 0);
      this.uWPar.value[i].set(1, 0, 0, 0);
    }
    this.waveIdx = 0;
    this.tex.needsUpdate = true;
    this.dirty = false;
  }

  _applyCraterStep(s, delta) {
    const { x, z, radius, depth, rim, wet, yaw, ph } = s;
    const maxR = radius * 1.62;
    const i0 = max(0, floor((x - maxR + HALF) * INV_TEXEL - 0.5));
    const i1 = min(N - 1, Math.ceil((x + maxR + HALF) * INV_TEXEL - 0.5));
    const j0 = max(0, floor((z - maxR + HALF) * INV_TEXEL - 0.5));
    const j1 = min(N - 1, Math.ceil((z + maxR + HALF) * INV_TEXEL - 0.5));
    const fy = sin(yaw), fz = cos(yaw);

    for (let j = j0; j <= j1; j++) {
      const wz = ((j + 0.5) / N - 0.5) * GROUND_SPAN;
      const dz = wz - z;
      for (let i = i0; i <= i1; i++) {
        const wx = ((i + 0.5) / N - 0.5) * GROUND_SPAN;
        const dx = wx - x;
        const dist = hypot(dx, dz);
        if (dist > maxR) continue;
        const a = atan2(dx, dz);
        const mod = 1 + 0.14 * sin(3 * a + ph) + 0.10 * cos(5 * a - ph * 1.7) + 0.06 * sin(9 * a + ph * 2.3);
        const rn = dist / (radius * mod);
        if (rn > 1.42) continue;

        let dh = 0;
        let ds = 0;
        let dw = 0;
        let drim = 0;

        if (rn < 0.74) {
          const u = rn / 0.74;
          const ridge = 1 + 0.10 * sin(a * 7 + ph * 1.3) * u * u;
          dh -= depth * Math.pow(max(0, 1 - u * u), 1.25) * ridge;
          ds = max(ds, 0.96 * (1 - 0.18 * u * u));
          if (wet > 0) dw = wet * Math.pow(max(0, 1 - u * u), 0.9);
        }
        if (rn > 0.56 && rn < 1.38) {
          const g = (rn - 0.96) / 0.24;
          const lump = 0.78 + 0.34 * (0.5 + 0.5 * sin(4 * a - ph * 0.9)) + 0.22 * (0.5 + 0.5 * cos(7 * a + ph * 2.1));
          const fwd = dist > 0.01 ? (dx * fy + dz * fz) / dist : 0;
          const bias = 1 + 0.24 * max(0, fwd);
          const berm = exp(-g * g);
          dh += rim * berm * lump * bias;
          drim = berm * (0.65 + 0.35 * lump);
          ds = max(ds, berm * 0.88);
        }
        if (rn < 1.42) {
          const idx = j * N + i;
          this.h[idx] = clamp(this.h[idx] + dh * delta, H_MIN, H_MAX);
          this.scar[idx] = clamp(this.scar[idx] + ds * delta, 0, 1);
          this.wet[idx] = clamp(this.wet[idx] + dw * delta, 0, 1);
          this.rim[idx] = clamp(this.rim[idx] + drim * delta, 0, 1);
          this._packTexel(idx);
        }
      }
    }
    this.dirty = true;
  }

  _applyDivotStep(s, delta) {
    const { x, z, radius, depth, rim, dirX, dirZ, wet, ph } = s;
    const dl = hypot(dirX, dirZ);
    const hasDir = dl > 0.01;
    const nx = hasDir ? dirX / dl : 0;
    const nz = hasDir ? dirZ / dl : 0;
    const maxR = radius * 1.65;
    const i0 = max(0, floor((x - maxR + HALF) * INV_TEXEL - 0.5));
    const i1 = min(N - 1, Math.ceil((x + maxR + HALF) * INV_TEXEL - 0.5));
    const j0 = max(0, floor((z - maxR + HALF) * INV_TEXEL - 0.5));
    const j1 = min(N - 1, Math.ceil((z + maxR + HALF) * INV_TEXEL - 0.5));

    for (let j = j0; j <= j1; j++) {
      const wz = ((j + 0.5) / N - 0.5) * GROUND_SPAN;
      const dz = wz - z;
      for (let i = i0; i <= i1; i++) {
        const wx = ((i + 0.5) / N - 0.5) * GROUND_SPAN;
        const dx = wx - x;
        const dist = hypot(dx, dz);
        if (dist > maxR) continue;
        const a = atan2(dx, dz);
        const mod = 1 + 0.12 * sin(3 * a + ph) + 0.08 * cos(5 * a - ph);
        const rn = dist / (radius * mod);
        if (rn > 1.45) continue;

        let dh = 0;
        let ds = 0;
        let dw = 0;
        let drim = 0;

        if (rn < 0.78) {
          const u = rn / 0.78;
          dh -= depth * Math.pow(max(0, 1 - u * u), 1.35);
          ds = max(ds, 0.85 * (1 - u * u * 0.35));
          if (wet > 0) dw = wet * (1 - u * u) * 0.85;
        }
        if (rn > 0.45 && rn < 1.4) {
          const g = (rn - 0.92) / 0.28;
          const dot = hasDir && dist > 0.01 ? (dx * nx + dz * nz) / dist : 0;
          const bias = hasDir ? 0.45 + 1.15 * max(0, dot) : 1;
          const berm = exp(-g * g);
          dh += rim * berm * bias;
          drim = berm * min(1, 0.55 * bias);
          ds = max(ds, berm * 0.72 * min(1.2, bias));
        }
        const idx = j * N + i;
        this.h[idx] = clamp(this.h[idx] + dh * delta, H_MIN, H_MAX);
        this.scar[idx] = clamp(this.scar[idx] + ds * delta, 0, 1);
        this.wet[idx] = clamp(this.wet[idx] + dw * delta, 0, 1);
        this.rim[idx] = clamp(this.rim[idx] + drim * delta, 0, 1);
        this._packTexel(idx);
      }
    }
    this.dirty = true;
  }

  crater(x, z, { radius = 2.35, depth = 0.25, rim = 0.20, wet = 0, yaw = 0, duration = 0.11 } = {}) {
    const s = { kind: 0, x, z, radius, depth, rim, wet, yaw, ph: rnd(6.283), t: 0, dur: duration, done: 0 };
    if (duration <= 0) {
      this._applyCraterStep(s, 1);
    } else {
      const first = 0.28;
      s.done = first;
      this._applyCraterStep(s, first);
      this.stamps.push(s);
    }
  }

  divot(x, z, { radius = 0.85, depth = 0.09, rim = 0.065, dirX = 0, dirZ = 0, wet = 0, duration = 0.07 } = {}) {
    const s = { kind: 1, x, z, radius, depth, rim, dirX, dirZ, wet, ph: rnd(6.283), t: 0, dur: duration, done: 0 };
    if (duration <= 0) {
      this._applyDivotStep(s, 1);
    } else {
      const first = 0.35;
      s.done = first;
      this._applyDivotStep(s, first);
      this.stamps.push(s);
    }
  }

  footprint(x, z, radius = 0.34, depth = 0.042, wet = 0) {
    const maxR = radius * 1.6;
    const i0 = max(0, floor((x - maxR + HALF) * INV_TEXEL - 0.5));
    const i1 = min(N - 1, Math.ceil((x + maxR + HALF) * INV_TEXEL - 0.5));
    const j0 = max(0, floor((z - maxR + HALF) * INV_TEXEL - 0.5));
    const j1 = min(N - 1, Math.ceil((z + maxR + HALF) * INV_TEXEL - 0.5));
    for (let j = j0; j <= j1; j++) {
      const wz = ((j + 0.5) / N - 0.5) * GROUND_SPAN;
      const dz = wz - z;
      for (let i = i0; i <= i1; i++) {
        const wx = ((i + 0.5) / N - 0.5) * GROUND_SPAN;
        const dx = wx - x;
        const rn = hypot(dx, dz) / radius;
        if (rn > 1.5) continue;
        let dh = 0, ds = 0, dw = 0, drim = 0;
        if (rn < 0.8) {
          const u = rn / 0.8;
          dh -= depth * (1 - u * u);
          ds = 0.42 * (1 - u * u * 0.4);
          dw = wet * 0.35 * (1 - u * u);
        }
        if (rn > 0.55 && rn < 1.45) {
          const g = (rn - 0.98) / 0.28;
          const b = exp(-g * g);
          dh += depth * 0.48 * b;
          drim = 0.3 * b;
          ds = max(ds, 0.26 * b);
        }
        const idx = j * N + i;
        this.h[idx] = clamp(this.h[idx] + dh, H_MIN, H_MAX);
        this.scar[idx] = clamp(this.scar[idx] + ds, 0, 1);
        this.wet[idx] = clamp(this.wet[idx] + dw, 0, 1);
        this.rim[idx] = clamp(this.rim[idx] + drim, 0, 1);
        this._packTexel(idx);
      }
    }
    this.dirty = true;
  }

  stamp(x, z, r, a = 0.5) {
    this.divot(x, z, { radius: r * 0.7, depth: 0.03 * a, rim: 0.015 * a, duration: 0 });
  }

  shockwave(x, z, { radius = 7.5, speed = 15, width = 1.15, height = 0.16, grassPush = 1.35, strength = 1.0 } = {}) {
    const slot = this.waveIdx;
    this.waveIdx = (this.waveIdx + 1) % WAVE_SLOTS;
    const w = this.waves[slot];
    w.active = true;
    w.x = x;
    w.z = z;
    w.r = 0.35;
    w.maxR = radius;
    w.speed = speed;
    w.width = width;
    w.height = height;
    w.grassPush = grassPush;
    w.baseStr = strength;
    this.uWPos.value[slot].set(x, z, w.r, strength);
    this.uWPar.value[slot].set(width, height, grassPush, 1);
  }

  update(dt) {
    if (this.stamps.length) {
      for (let i = this.stamps.length - 1; i >= 0; i--) {
        const s = this.stamps[i];
        s.t += dt;
        const p = min(1, s.t / s.dur);
        const eased = 1 - Math.pow(1 - p, 2.4);
        const target = Math.max(s.done, eased);
        const delta = target - s.done;
        if (delta > 1e-4) {
          if (s.kind === 0) this._applyCraterStep(s, delta);
          else this._applyDivotStep(s, delta);
          s.done = target;
        }
        if (p >= 1) this.stamps.splice(i, 1);
      }
    }

    for (let i = 0; i < WAVE_SLOTS; i++) {
      const w = this.waves[i];
      if (!w.active) continue;
      w.r += w.speed * dt;
      if (w.r >= w.maxR) {
        w.active = false;
        this.uWPos.value[i].set(0, 0, 0, 0);
        this.uWPar.value[i].set(1, 0, 0, 0);
      } else {
        const u = w.r / w.maxR;
        const fade = Math.pow(1 - u, 1.35);
        this.uWPos.value[i].set(w.x, w.z, w.r, w.baseStr * fade);
      }
    }

    if (this.dirty) {
      this.tex.needsUpdate = true;
      this.dirty = false;
    }
  }

  heightAt(x, z) {
    let h = 0;
    const fx = (x / GROUND_SPAN + 0.5) * N - 0.5;
    const fz = (z / GROUND_SPAN + 0.5) * N - 0.5;
    if (fx >= 0 && fx <= N - 1 && fz >= 0 && fz <= N - 1) {
      const i = min(N - 2, max(0, floor(fx)));
      const j = min(N - 2, max(0, floor(fz)));
      const tx = fx - i;
      const tz = fz - j;
      const row0 = j * N;
      const row1 = row0 + N;
      const h00 = this.h[row0 + i];
      const h10 = this.h[row0 + i + 1];
      const h01 = this.h[row1 + i];
      const h11 = this.h[row1 + i + 1];
      h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
      const edge = min(1, max(0, (22.5 - max(abs(x), abs(z))) / 1.5));
      h *= edge;
    }
    for (let i = 0; i < WAVE_SLOTS; i++) {
      const w = this.waves[i];
      if (!w.active) continue;
      const str = this.uWPos.value[i].w;
      if (str <= 0.001) continue;
      const d = hypot(x - w.x, z - w.z);
      const dr = d - w.r;
      const iw = 1 / max(w.width, 0.1);
      const c1 = exp(-(dr * dr) * (iw * iw));
      const dr2 = dr + w.width * 1.05;
      const c2 = exp(-(dr2 * dr2) * (iw * iw));
      h += (c1 - 0.35 * c2) * w.height * str;
    }
    return h;
  }

  normalAt(x, z, out) {
    const e = 0.22;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const nx = -dx;
    const ny = 2 * e;
    const nz = -dz;
    const il = 1 / sqrt(nx * nx + ny * ny + nz * nz);
    out[0] = nx * il;
    out[1] = ny * il;
    out[2] = nz * il;
    return out;
  }
}
