// 3D rigid-body dirt clods, mud chunks, and uprooted turf clumps with terrain-normal bouncing.
import * as THREE from 'three';
import { clamp, lerp, vrnd as rnd } from '../sim/math.js?v=5cb7b3e';

const { sin, cos, hypot, max, min, sqrt, exp, PI } = Math;

// the glacier: packed snow, dirty snow, clear ice, grey slush
const SNOW_PAL = [[0.62, 0.68, 0.76], [0.86, 0.90, 0.95], [0.70, 0.82, 0.92], [0.76, 0.80, 0.86]];
// the street: fluttering newspapers, windblown scraps, and bursting letters (no dirt rocks or grass)
const PAVE_PAL = [[0.84, 0.82, 0.76], [0.92, 0.90, 0.84], [0.76, 0.78, 0.82], [0.95, 0.94, 0.90]];
const LETTER_PAL = [[0.96, 0.95, 0.91], [0.95, 0.92, 0.84], [0.89, 0.93, 0.97], [0.96, 0.89, 0.85]];
const CLOD_PAL = [
  [0.14, 0.088, 0.052], // wet dark mud
  [0.24, 0.16, 0.095],  // rich brown loam
  [0.32, 0.22, 0.135],  // dry clay
  [0.25, 0.22, 0.18],   // warm earthy pebble
];

// Deterministic local PRNG so ambient scatter matches across resets
function makePRNG(seed = 1337) {
  let s = seed;
  return (a = 1, b) => {
    s = (s * 16807) % 2147483647;
    const r = s / 2147483647;
    return b === undefined ? r * a : a + r * (b - a);
  };
}

function buildClodGeo() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n1 = sin(x * 3.1 + y * 2.4 + z * 1.9);
    const n2 = cos(x * 5.7 - z * 4.3 + y * 2.8);
    const n3 = sin(y * 7.2 + x * 4.9 - z * 6.1);
    const s = 0.86 + 0.16 * n1 + 0.10 * n2 + 0.06 * n3;
    pos.setXYZ(i, x * s, y * s * 0.78, z * s * 1.08);
  }
  g.computeVertexNormals();
  return g;
}

function buildTurfGeo() {
  // Small jagged root lump + 5 flared grass blades merged into one BufferGeometry with vertex colors.
  const bp = [], bc = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, c0, c1, c2) => {
    bp.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    bc.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
  };

  // Root ball (slightly flattened jagged sphere)
  const root = new THREE.IcosahedronGeometry(0.55, 0);
  const rp = root.attributes.position;
  for (let i = 0; i < rp.count; i += 3) {
    const d0 = [0.16, 0.10, 0.055];
    const d1 = [0.22, 0.14, 0.08];
    const d2 = [0.13, 0.08, 0.045];
    pushTri(
      rp.getX(i) * 1.1, rp.getY(i) * 0.55 - 0.18, rp.getZ(i) * 1.05,
      rp.getX(i + 1) * 1.05, rp.getY(i + 1) * 0.55 - 0.18, rp.getZ(i + 1) * 1.1,
      rp.getX(i + 2) * 1.08, rp.getY(i + 2) * 0.55 - 0.18, rp.getZ(i + 2) * 1.0,
      d0, d1, d2
    );
  }
  root.dispose();

  // 5 flared grass blades erupting from top of root ball
  const bladeBase = [0.11, 0.21, 0.035];
  const bladeTip = [0.26, 0.44, 0.06];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * PI * 2 + 0.3;
    const dx = cos(a), dz = sin(a);
    const px = -dz, pz = dx;
    const r0 = 0.14;
    const bx = dx * r0, bz = dz * r0;
    const w = 0.15;
    const h = 0.95 + (k % 2) * 0.35;
    const tx = bx + dx * 0.62, tz = bz + dz * 0.62;
    pushTri(
      bx - px * w, 0.0, bz - pz * w,
      bx + px * w, 0.0, bz + pz * w,
      tx, h, tz,
      bladeBase, bladeBase, bladeTip
    );
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3));
  g.computeVertexNormals();
  return g;
}

class Pool {
  constructor(cap, mesh) {
    this.cap = cap;
    this.mesh = mesh;
    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pz = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.vz = new Float32Array(cap);
    this.rx = new Float32Array(cap);
    this.ry = new Float32Array(cap);
    this.rz = new Float32Array(cap);
    this.wx = new Float32Array(cap);
    this.wy = new Float32Array(cap);
    this.wz = new Float32Array(cap);
    this.sx = new Float32Array(cap);
    this.sy = new Float32Array(cap);
    this.sz = new Float32Array(cap);
    this.rest = new Float32Array(cap);
    this.wet = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap);
    this.state = new Uint8Array(cap); // 0 hidden, 1 flying, 2 settled dynamic, 3 ambient resting
    this.cursor = 0;
  }

  allocDynamic() {
    const cap = this.cap;
    // Prefer hidden slot first, then oldest settled dynamic, finally cycle non-ambient slots
    for (let k = 0; k < cap; k++) {
      const i = (this.cursor + k) % cap;
      if (this.state[i] === 0) {
        this.cursor = (i + 1) % cap;
        return i;
      }
    }
    let oldest = -1, bestLife = 1e9;
    for (let i = 0; i < cap; i++) {
      if (this.state[i] === 2 && this.life[i] < bestLife) {
        bestLife = this.life[i];
        oldest = i;
      }
    }
    if (oldest >= 0) return oldest;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % cap;
    return i;
  }
}

export class Debris {
  constructor(scene, world, q, { onBounce } = {}) {
    this.world = world; this.pal = CLOD_PAL; this.snow = false;
    this.onBounce = onBounce;
    this.clodCap = q.clods || 520;
    this.tuftCap = q.tufts || 96;
    this.ambientCount = Math.min(this.clodCap >> 1, q.clods > 300 ? 180 : 90);

    this.clodGeo = buildClodGeo();
    this.clodMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
    this.clodMesh = new THREE.InstancedMesh(this.clodGeo, this.clodMat, this.clodCap);
    this.clodMesh.castShadow = true;
    this.clodMesh.receiveShadow = true;
    this.clodMesh.frustumCulled = false;

    this.tuftGeo = buildTurfGeo();
    this.tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    this.tuftMesh = new THREE.InstancedMesh(this.tuftGeo, this.tuftMat, this.tuftCap);
    this.tuftMesh.castShadow = true;
    this.tuftMesh.receiveShadow = true;
    this.tuftMesh.frustumCulled = false;

    // Flat fluttering paper / letter sheets for the NYC street (used on slams, roars, footsteps, and thrown mailboxes)
    this.paperCap = 220;
    this.paperGeo = new THREE.BoxGeometry(0.24, 0.008, 0.16);
    this.paperMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.0 });
    this.paperMesh = new THREE.InstancedMesh(this.paperGeo, this.paperMat, this.paperCap);
    this.paperMesh.castShadow = false;
    this.paperMesh.receiveShadow = true;
    this.paperMesh.frustumCulled = false;

    this.group = new THREE.Group();
    this.group.add(this.clodMesh, this.tuftMesh, this.paperMesh);
    scene.add(this.group);

    this.clods = new Pool(this.clodCap, this.clodMesh);
    this.tufts = new Pool(this.tuftCap, this.tuftMesh);
    this.papers = new Pool(this.paperCap, this.paperMesh);

    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._n = new Float32Array(3);

    this.clear();
  }

  // follow the stage: its ground for bounces, and snow or mud for colour
  useWorld(world) { this.world = world; this.snow = !!world.snow; this.paved = !!world.street; this.pal = this.paved ? PAVE_PAL : this.snow ? SNOW_PAL : CLOD_PAL; this.clear(); }

  _writeHidden(pool, i) {
    this._m4.makeScale(0, 0, 0);
    pool.mesh.setMatrixAt(i, this._m4);
  }

  _writeMatrix(pool, i, scaleMul = 1) {
    this._e.set(pool.rx[i], pool.ry[i], pool.rz[i]);
    this._q.setFromEuler(this._e);
    this._p.set(pool.px[i], pool.py[i], pool.pz[i]);
    this._s.set(pool.sx[i] * scaleMul, pool.sy[i] * scaleMul, pool.sz[i] * scaleMul);
    this._m4.compose(this._p, this._q, this._s);
    pool.mesh.setMatrixAt(i, this._m4);
  }

  initScatter() {
    if (this.paved) return; // keep asphalt clean; street uses fluttering papers & letters
    const R = makePRNG(17);
    const p = this.clods;
    for (let i = 0; i < this.ambientCount; i++) {
      const a = R(PI * 2);
      const r = sqrt(R()) * 16;
      const x = cos(a) * r, z = sin(a) * r;
      const s = R() < 0.08 ? R(0.07, 0.14) : R(0.02, 0.055);
      const gh = this.world.heightAt(x, z);
      p.px[i] = x;
      p.py[i] = gh + s * 0.34;
      p.pz[i] = z;
      p.vx[i] = p.vy[i] = p.vz[i] = 0;
      p.rx[i] = R(PI);
      p.ry[i] = R(PI);
      p.rz[i] = R(PI);
      p.wx[i] = p.wy[i] = p.wz[i] = 0;
      p.sx[i] = s;
      p.sy[i] = s * R(0.62, 0.85);
      p.sz[i] = s * R(0.9, 1.3);
      p.rest[i] = R() < 0.2 ? 0.44 : 0.28;
      p.wet[i] = 0.15;
      p.life[i] = 999;
      p.maxLife[i] = 999;
      p.state[i] = 3;
      if (this.snow) this._c.setHSL(0.58, R(0.10, 0.22), R(0.78, 0.90)); else this._c.setHSL(0.07, R(0.28, 0.42), R(0.14, 0.30));
      p.mesh.setColorAt(i, this._c);
      this._writeMatrix(p, i, 1);
    }
    p.cursor = this.ambientCount % p.cap;
    p.mesh.instanceMatrix.needsUpdate = true;
    if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const pool of [this.clods, this.tufts, this.papers]) {
      pool.state.fill(0);
      pool.life.fill(0);
      for (let i = 0; i < pool.cap; i++) this._writeHidden(pool, i);
      pool.mesh.instanceMatrix.needsUpdate = true;
      pool.cursor = 0;
    }
    this.initScatter();
  }

  _spawnPaper(x, y, z, vx, vy, vz, scale, isLetter = false) {
    const p = this.papers;
    const i = p.allocDynamic();
    p.px[i] = x; p.py[i] = y; p.pz[i] = z;
    p.vx[i] = vx; p.vy[i] = vy; p.vz[i] = vz;
    p.rx[i] = rnd(PI * 2); p.ry[i] = rnd(PI * 2); p.rz[i] = rnd(PI * 2);
    p.wx[i] = rnd(-6, 6); p.wy[i] = rnd(-5, 5); p.wz[i] = rnd(-6, 6);
    p.sx[i] = scale * (isLetter ? 0.95 : rnd(1.0, 1.8));
    p.sy[i] = 1.0;
    p.sz[i] = scale * (isLetter ? 0.72 : rnd(1.0, 1.6));
    p.rest[i] = 0.05; p.wet[i] = 0;
    const pal = isLetter ? LETTER_PAL[(rnd(LETTER_PAL.length) | 0)] : PAVE_PAL[(rnd(PAVE_PAL.length) | 0)];
    this._c.setRGB(pal[0], pal[1], pal[2]);
    p.mesh.setColorAt(i, this._c);
    if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    const life = rnd(4.5, 9.0);
    p.life[i] = p.maxLife[i] = life;
    p.state[i] = 1;
    this._writeMatrix(p, i, 1);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  burstPapers(x, y, z, count = 18, speed = 5.5, up = 4.2) {
    for (let k = 0; k < count; k++) {
      const a = rnd(PI * 2), sp = speed * rnd(0.35, 1.15);
      this._spawnPaper(x + rnd(-0.6, 0.6), y + rnd(0.1, 0.6), z + rnd(-0.6, 0.6), sin(a) * sp, up * rnd(0.45, 1.2), cos(a) * sp, rnd(0.9, 1.3), false);
    }
  }

  burstLetters(x, y, z, count = 36) {
    for (let k = 0; k < count; k++) {
      const a = rnd(PI * 2), sp = rnd(2.2, 7.2);
      this._spawnPaper(x + rnd(-0.3, 0.3), y + rnd(0.2, 0.7), z + rnd(-0.3, 0.3), sin(a) * sp, rnd(2.8, 6.8), cos(a) * sp, 1.0, true);
    }
  }

  _spawnClod(x, y, z, vx, vy, vz, size, wet, mud) {
    const p = this.clods;
    const i = p.allocDynamic();
    p.px[i] = x; p.py[i] = y; p.pz[i] = z;
    p.vx[i] = vx; p.vy[i] = vy; p.vz[i] = vz;
    p.rx[i] = rnd(PI * 2); p.ry[i] = rnd(PI * 2); p.rz[i] = rnd(PI * 2);
    p.wx[i] = rnd(-14, 14); p.wy[i] = rnd(-14, 14); p.wz[i] = rnd(-14, 14);
    p.sx[i] = size * rnd(0.82, 1.25);
    p.sy[i] = size * rnd(0.60, 0.95);
    p.sz[i] = size * rnd(0.85, 1.32);

    const roll = rnd();
    let pal;
    if (wet > 0.3 && roll < 0.6) {
      pal = this.pal[0];
      p.rest[i] = 0.14;
      p.wet[i] = max(0.5, wet);
    } else if (roll < 0.18) {
      pal = this.pal[3]; // pebble
      p.rest[i] = 0.46;
      p.wet[i] = 0.05;
    } else if (roll < 0.55 || mud > 0.65) {
      pal = this.pal[1]; // rich loam
      p.rest[i] = 0.28;
      p.wet[i] = wet * 0.6;
    } else {
      pal = this.pal[2]; // dry clay
      p.rest[i] = 0.32;
      p.wet[i] = 0.1;
    }
    const shade = rnd(0.75, 1.25) * (wet > 0.3 ? 0.72 : 1);
    this._c.setRGB(pal[0] * shade, pal[1] * shade, pal[2] * shade);
    p.mesh.setColorAt(i, this._c);
    if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;

    const life = rnd(14, 22);
    p.life[i] = life;
    p.maxLife[i] = life;
    p.state[i] = 1;
    this._writeMatrix(p, i, 1);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  _spawnTuft(x, y, z, vx, vy, vz, size) {
    if (this.paved) return;   // no grass on the street
    const p = this.tufts;
    const i = p.allocDynamic();
    p.px[i] = x; p.py[i] = y; p.pz[i] = z;
    p.vx[i] = vx; p.vy[i] = vy; p.vz[i] = vz;
    p.rx[i] = rnd(-0.6, 0.6); p.ry[i] = rnd(PI * 2); p.rz[i] = rnd(-0.6, 0.6);
    p.wx[i] = rnd(-10, 10); p.wy[i] = rnd(-8, 8); p.wz[i] = rnd(-10, 10);
    p.sx[i] = size; p.sy[i] = size * rnd(0.85, 1.25); p.sz[i] = size;
    p.rest[i] = 0.16;
    p.wet[i] = 0;
    const life = rnd(10, 18);
    p.life[i] = life;
    p.maxLife[i] = life;
    p.state[i] = 1;
    this._writeMatrix(p, i, 1);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  blast(x, z, radius, force, upForce) {
    const r2 = radius * radius;
    let dirty = false;
    for (const pool of [this.clods, this.tufts]) {
      for (let i = 0; i < pool.cap; i++) {
        const st = pool.state[i];
        if (st !== 2 && st !== 3) continue;
        const dx = pool.px[i] - x;
        const dz = pool.pz[i] - z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const d = sqrt(d2) + 0.05;
        const k = 1 - d / radius;
        const f = force * k * rnd(0.7, 1.25);
        pool.vx[i] = (dx / d) * f + rnd(-1, 1);
        pool.vz[i] = (dz / d) * f + rnd(-1, 1);
        pool.vy[i] = upForce * (0.45 + 0.75 * k) * rnd(0.75, 1.25);
        pool.wx[i] = rnd(-14, 14);
        pool.wy[i] = rnd(-14, 14);
        pool.wz[i] = rnd(-14, 14);
        pool.state[i] = 1;
        if (st === 3) {
          pool.life[i] = 999; // ambient clods reset back to resting when settled
          pool.maxLife[i] = 999;
        }
        dirty = true;
      }
      if (dirty) dirty = false;
    }
  }

  slam(x, z, yaw, { power = 1, mud = 1, wet = 0 } = {}) {
    this.blast(x, z, 5.2 * power, 8.5 * power, 7.5 * power);
    const total = this.clodCap > 300 ? Math.round(56 * clamp(power, 0.85, 1.3)) : Math.round(28 * clamp(power, 0.85, 1.3));
    const inner = total >> 1;
    const fx = sin(yaw), fz = cos(yaw);

    // Inner ring: steep high-arcing big mud chunks
    for (let k = 0; k < inner; k++) {
      const a = rnd(PI * 2);
      const r = rnd(0.25, 1.1) * power;
      const sx = x + sin(a) * r, sz = z + cos(a) * r;
      const sy = this.world.heightAt(sx, sz) + rnd(0.08, 0.22);
      const vr = rnd(2.0, 4.8) * power;
      const bias = 1.4 * power;
      this._spawnClod(sx, sy, sz, sin(a) * vr + fx * bias, rnd(5.5, 10.5) * power, cos(a) * vr + fz * bias, rnd(0.06, 0.15), wet, mud);
    }

    // Outer rim: lower fast-sheeting rim clods & pebbles
    for (let k = inner; k < total; k++) {
      const a = rnd(PI * 2);
      const r = rnd(1.1, 2.1) * power;
      const sx = x + sin(a) * r, sz = z + cos(a) * r;
      const sy = this.world.heightAt(sx, sz) + rnd(0.06, 0.18);
      const vr = rnd(5.0, 10.5) * power;
      const bias = 2.0 * power;
      this._spawnClod(sx, sy, sz, sin(a) * vr + fx * bias, rnd(2.8, 6.2) * power, cos(a) * vr + fz * bias, rnd(0.035, 0.11), wet, mud);
    }

    // Uprooted turf clumps on grassy ground
    if (mud < 0.78) {
      const tn = Math.round((this.tuftCap > 60 ? 14 : 7) * (1 - mud * 0.65) * clamp(power, 0.8, 1.3));
      for (let k = 0; k < tn; k++) {
        const a = rnd(PI * 2);
        const r = rnd(0.6, 1.9) * power;
        const sx = x + sin(a) * r, sz = z + cos(a) * r;
        const sy = this.world.heightAt(sx, sz) + 0.12;
        const vr = rnd(3.2, 7.2) * power;
        this._spawnTuft(sx, sy, sz, sin(a) * vr + fx * 1.2, rnd(4.2, 8.2) * power, cos(a) * vr + fz * 1.2, rnd(0.11, 0.21));
      }
    }
  }

  burst(x, z, { count = 12, radius = 0.6, speed = 4, up = 3.8, dirX = 0, dirZ = 0, dirBias = 0, sizeMin = 0.03, sizeMax = 0.095, mud = 1, wet = 0, tufts = 0 } = {}) {
    const dl = hypot(dirX, dirZ);
    const nx = dl > 0.01 ? dirX / dl : 0;
    const nz = dl > 0.01 ? dirZ / dl : 0;
    for (let k = 0; k < count; k++) {
      const a = rnd(PI * 2);
      const r = rnd(0.05, radius);
      const sx = x + sin(a) * r, sz = z + cos(a) * r;
      const sy = this.world.heightAt(sx, sz) + 0.06;
      const vr = speed * rnd(0.45, 1.15);
      const bx = nx * speed * dirBias;
      const bz = nz * speed * dirBias;
      this._spawnClod(sx, sy, sz, sin(a) * vr + bx, up * rnd(0.5, 1.25), cos(a) * vr + bz, rnd(sizeMin, sizeMax), wet, mud);
    }
    if (tufts > 0 && mud < 0.78) {
      const tn = Math.max(1, Math.round(tufts * (1 - mud * 0.55)));
      for (let k = 0; k < tn; k++) {
        const a = rnd(PI * 2);
        const r = rnd(0.1, radius);
        const sx = x + sin(a) * r, sz = z + cos(a) * r;
        const sy = this.world.heightAt(sx, sz) + 0.08;
        const vr = speed * rnd(0.5, 1.0);
        this._spawnTuft(sx, sy, sz, sin(a) * vr + nx * speed * dirBias, up * rnd(0.6, 1.15), cos(a) * vr + nz * speed * dirBias, rnd(0.09, 0.16));
      }
    }
  }

  _stepPool(pool, dt, isTuft) {
    let dirty = false;
    const drag = exp(-0.4 * dt);
    const n3 = this._n;
    const world = this.world;

    for (let i = 0; i < pool.cap; i++) {
      const st = pool.state[i];
      if (st === 0 || st === 3) continue;

      if (st === 2) {
        pool.life[i] -= dt;
        if (pool.life[i] <= 0) {
          pool.state[i] = 0;
          this._writeHidden(pool, i);
          dirty = true;
        } else if (pool.life[i] < 1.5) {
          const mul = pool.life[i] / 1.5;
          this._writeMatrix(pool, i, mul);
          dirty = true;
        }
        continue;
      }

      // st === 1: flying/bouncing
      pool.vy[i] -= 18.5 * dt;
      pool.vx[i] *= drag;
      pool.vz[i] *= drag;
      pool.px[i] += pool.vx[i] * dt;
      pool.py[i] += pool.vy[i] * dt;
      pool.pz[i] += pool.vz[i] * dt;
      pool.rx[i] += pool.wx[i] * dt;
      pool.ry[i] += pool.wy[i] * dt;
      pool.rz[i] += pool.wz[i] * dt;

      const rad = (isTuft ? pool.sx[i] * 0.45 : pool.sy[i] * 0.58);
      const gh = world.heightAt(pool.px[i], pool.pz[i]);
      if (pool.py[i] - rad < gh) {
        pool.py[i] = gh + rad;
        world.normalAt(pool.px[i], pool.pz[i], n3);
        const vn = pool.vx[i] * n3[0] + pool.vy[i] * n3[1] + pool.vz[i] * n3[2];
        if (vn < 0) {
          const imp = -vn;
          const e = pool.rest[i];
          const tx = pool.vx[i] - vn * n3[0];
          const ty = pool.vy[i] - vn * n3[1];
          const tz = pool.vz[i] - vn * n3[2];
          pool.vx[i] = tx * 0.56 - vn * e * n3[0];
          pool.vy[i] = ty * 0.56 - vn * e * n3[1];
          pool.vz[i] = tz * 0.56 - vn * e * n3[2];
          pool.wx[i] = pool.wx[i] * 0.5 + pool.vz[i] * 3.2;
          pool.wy[i] *= 0.45;
          pool.wz[i] = pool.wz[i] * 0.5 - pool.vx[i] * 3.2;

          if (!isTuft && this.onBounce && imp > 3.6 && max(pool.sx[i], pool.sz[i]) > 0.055) {
            this.onBounce(pool.px[i], gh + 0.05, pool.pz[i], imp, pool.wet[i]);
          }
          const sp = hypot(pool.vx[i], pool.vy[i], pool.vz[i]);
          if (sp < 0.72 && imp < 1.25) {
            pool.vx[i] = pool.vy[i] = pool.vz[i] = 0;
            pool.wx[i] = pool.wy[i] = pool.wz[i] = 0;
            pool.state[i] = pool.maxLife[i] > 500 ? 3 : 2;
            pool.py[i] = gh + rad * 0.65;
          }
        }
      }

      if (pool.maxLife[i] < 500) {
        pool.life[i] -= dt;
        if (pool.life[i] <= 0) {
          pool.state[i] = 0;
          this._writeHidden(pool, i);
          dirty = true;
          continue;
        }
      }

      const mul = pool.maxLife[i] < 500 && pool.life[i] < 1.5 ? pool.life[i] / 1.5 : 1;
      this._writeMatrix(pool, i, mul);
      dirty = true;
    }

    if (dirty) pool.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    if (dt <= 0) return;
    this._stepPool(this.clods, dt, false);
    this._stepPool(this.tufts, dt, true);
    this._stepPapers(dt);
  }

  _stepPapers(dt) {
    const p = this.papers;
    let dirty = false;
    const drag = exp(-2.2 * dt);
    for (let i = 0; i < p.cap; i++) {
      const st = p.state[i];
      if (st === 0) continue;
      p.life[i] -= dt;
      if (p.life[i] <= 0) {
        p.state[i] = 0;
        this._writeHidden(p, i);
        dirty = true;
        continue;
      }
      if (st === 1) {
        // Gentle fluttering fall with side-to-side drift
        p.vy[i] -= 4.2 * dt;
        if (p.vy[i] < -1.35) p.vy[i] = -1.35;
        p.vx[i] = p.vx[i] * drag + sin(p.life[i] * 5.0 + i) * dt * 2.2;
        p.vz[i] = p.vz[i] * drag + cos(p.life[i] * 4.3 + i) * dt * 2.2;
        p.px[i] += p.vx[i] * dt;
        p.py[i] += p.vy[i] * dt;
        p.pz[i] += p.vz[i] * dt;
        p.rx[i] += p.wx[i] * dt;
        p.ry[i] += p.wy[i] * dt;
        p.rz[i] += p.wz[i] * dt;
        const gh = this.world.heightAt(p.px[i], p.pz[i]) + 0.025;
        if (p.py[i] <= gh) {
          p.py[i] = gh;
          p.vx[i] = p.vy[i] = p.vz[i] = 0;
          p.rx[i] = p.rz[i] = 0;
          p.state[i] = 2;
        }
      }
      const mul = p.life[i] < 1.2 ? p.life[i] / 1.2 : 1;
      this._writeMatrix(p, i, mul);
      dirty = true;
    }
    if (dirty) p.mesh.instanceMatrix.needsUpdate = true;
  }
}
