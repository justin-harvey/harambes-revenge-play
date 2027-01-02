// Cars that get smashed (STREET.wreck, src/sim/street.js dent()/wreck()): the view's side. From the first blow a car, parked
// or crossing, is drawn here instead of in the instanced rows, as its own pieces from the vehicle kit (streetprops.js pieces):
//   shells (the hull, the cabin, the cargo box) crumple: their vertices are pushed in round the point each blow landed;
//   bits (wheels, bumpers, lights, grille, mirrors, the taxi sign) come off and fly when a blow lands near them;
//   glass shatters into shards.
// When a car is wrecked its roof comes down to the sim's new height, the rest of its glass goes, and a wheel or two rolls away.
// Everything here is looks: the sim already decided what was hit and how hard. Debris lives in the street frame (z = Z - off).
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=b422ca1';
import { makeVehicleGeos, CAR_PALETTE, TAXI_COLOR } from './streetprops.js?v=b422ca1';
import { vrnd as rnd } from '../sim/math.js?v=b422ca1';
const { sin, cos, abs, min, max, hypot, PI, floor } = Math;
const MAX_DEBRIS = 180, KEEP_BEHIND = 60, GRAV = 14;
const SHELL = .22;   // m3: a piece bigger than this is a panel that crumples; smaller ones are bits that come off

// split every triangle of a non-indexed geometry into four, n times (a box has far too few vertices to dent)
function subdivide(geo, n) {
  let P = geo.attributes.position.array, C = geo.attributes.color.array;
  for (let k = 0; k < n; k++) {
    const T = P.length / 9, p = new Float32Array(T * 36), c = new Float32Array(T * 36);
    for (let t = 0; t < T; t++) {
      const v = i => [P[t * 9 + i * 3], P[t * 9 + i * 3 + 1], P[t * 9 + i * 3 + 2]], col = i => [C[t * 9 + i * 3], C[t * 9 + i * 3 + 1], C[t * 9 + i * 3 + 2]];
      const a = v(0), b = v(1), d = v(2), m = (x, y) => x.map((q, j) => (q + y[j]) / 2), ab = m(a, b), bd = m(b, d), da = m(d, a), ca = col(0);
      [[a, ab, da], [ab, b, bd], [da, bd, d], [ab, bd, da]].forEach((tri, q) => tri.forEach((pt, i) => { p.set(pt, t * 36 + q * 9 + i * 3); c.set(ca, t * 36 + q * 9 + i * 3); }));
    }
    P = p; C = c;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
}
// the same for every vertex that sits at one spot, so that triangles sharing a corner never come apart
const hash = (x, y, z) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - floor(s); };

// each kind of car, taken apart once: pieces with their centre, size and role
const kits = {};
function kit(kind) {
  if (kits[kind]) return kits[kind];
  const v = makeVehicleGeos(kind), parts = [];
  for (const [list, tinted] of [[v.pieces.body, true], [v.pieces.trim, false]]) for (const g of list) {
    g.computeBoundingBox(); const b = g.boundingBox, size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), col = g.attributes.color.array;
    const glass = col[2] > col[0] + .08 && col[2] > .2 && !tinted, vol = size.x * size.y * size.z;
    parts.push({ g, tinted, glass, shell: vol > SHELL && !glass, c, size, wheel: abs(c.y - .34) < .05 && size.y > .5 && size.y < .8 });
  }
  return kits[kind] = { parts, H: v.H, L: v.L, W: v.W };
}

export function buildWrecks() {
  const group = new THREE.Group(), trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .2 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9cc4dc, roughness: .1, metalness: .3, transparent: true, opacity: .8 });
  const shardGeo = new THREE.BoxGeometry(.09, .07, .012), tmp = new THREE.Vector3(), inv = new THREE.Matrix4();
  group.name = 'wrecks';
  const cars = new Map(), debris = [];
  let off = 0;
  // the car's frame: where it stands and which way it faces (the kit's front is +z)
  const place = (w, st) => { const c = w.car, cross = c.Z !== undefined; w.g.position.set(c.x, 0, (cross ? c.Z : c.z) - st.off); w.g.rotation.set(0, cross ? S.traffic.dir * PI / 2 : c.side > 0 ? 0 : PI, 0); w.g.updateMatrixWorld(true); };
  function make(car, st) {
    const K = kit(car.kind), g = new THREE.Group(), tint = car.kind === 'taxi' ? TAXI_COLOR : CAR_PALETTE[car.tint % CAR_PALETTE.length];
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .25, color: tint }), pieces = [];
    for (const p of K.parts) { const geo = p.shell ? subdivide(p.g, 3) : p.g, mesh = new THREE.Mesh(geo, p.tinted ? bodyMat : p.glass ? trimMat : trimMat);
      mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); pieces.push({ ...p, mesh, own: p.shell }); }
    group.add(g); const w = { car, g, pieces, bodyMat, K, crushed: false }; cars.set(car, w); place(w, st); return w;
  }
  // a bit leaves the car and flies (world velocity v); glass goes as shards instead
  function fling(w, p, v) {
    w.g.remove(p.mesh); p.gone = true; const m = p.mesh; m.getWorldPosition(tmp);
    if (p.glass) { for (let k = 0; k < 10; k++) spawn(new THREE.Mesh(shardGeo, glassMat), tmp.x + rnd(-.3, .3), tmp.y + rnd(-.15, .15), tmp.z + off + rnd(-.3, .3), v[0] * rnd(.3, .8) + rnd(-1.5, 1.5), rnd(1, 4), v[2] * rnd(.3, .8) + rnd(-1.5, 1.5), 3); return; }
    m.position.copy(p.c).applyMatrix4(w.g.matrixWorld); m.quaternion.copy(w.g.quaternion); m.geometry = p.g.clone().translate(-p.c.x, -p.c.y, -p.c.z);
    spawn(m, m.position.x, m.position.y, m.position.z + off, v[0], v[1], v[2], p.wheel ? 1.2 : 6);
  }
  function spawn(m, x, y, z, vx, vy, vz, spin) {
    group.add(m); m.castShadow = true; debris.push({ m, x, y, z, vx, vy, vz, ax: rnd(-1, 1) * spin, ay: rnd(-1, 1) * spin, az: rnd(-1, 1) * spin, t: 0, half: .08 });
    while (debris.length > MAX_DEBRIS) { const d = debris.shift(); group.remove(d.m); }
  }
  // push the panels in round a blow: lx, ly, lz and the way it was going (ldx, ldz), all in the car's own frame; depth and reach in m
  function crumple(w, lx, ly, lz, ldx, ldz, depth, reach) {
    for (const p of w.pieces) { if (!p.own || p.gone) continue; const a = p.mesh.geometry.attributes.position, P = a.array; let moved = false;
      for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2], d = hypot(x - lx, y - ly, z - lz); if (d > reach) continue;
        const k = (1 - d / reach) ** 2, n = hash(x, y, z), in_ = depth * k * (.7 + .6 * n);
        P[i] += ldx * in_ + (n - .5) * .05 * k; P[i + 1] -= in_ * .35 + (hash(z, x, y) - .5) * .04 * k; P[i + 2] += ldz * in_ + (hash(y, z, x) - .5) * .05 * k; moved = true; }
      if (moved) { a.needsUpdate = true; p.mesh.geometry.computeVertexNormals(); } }
  }
  return {
    group,
    has: car => cars.has(car),
    // a blow (the sim's 'dent' event): e = { car, d, k, x, y, z (street), dx, dz, how }
    dent(e, st, world) {
      const car = e.car; let w = cars.get(car); if (!w) { w = make(car, st); if (car.Z === undefined) world.hideCar?.(car); }
      place(w, st); inv.copy(w.g.matrixWorld).invert(); const p = tmp.set(e.x, e.y, e.z - st.off).applyMatrix4(inv), lx = p.x, ly = p.y, lz = p.z;
      const q = w.g.rotation.y, ldx = e.dx * cos(q) - e.dz * sin(q), ldz = e.dx * sin(q) + e.dz * cos(q), s = min(1, e.d / car.hp * 1.6);
      // a stomp comes from above: the roof goes down, not in
      if (e.how === 'stomp') this.squash(w, 1 - .18 * s, lx, lz);
      else crumple(w, lx, ly, lz, ldx, ldz, .18 + .35 * s, .7 + .6 * s);
      const reach = .7 + .8 * s, out = [e.dx * (3 + 4 * s), 1.5 + 2.5 * s, e.dz * (3 + 4 * s)];
      for (const pc of w.pieces) { if (pc.own || pc.gone) continue; const d = hypot(pc.c.x - lx, pc.c.y - ly, pc.c.z - lz); if (d > reach) continue;
        if (pc.glass || (!pc.wheel && rnd() < .35 + s) || (pc.wheel && rnd() < .25 * s)) fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0, 2), out[2] + rnd(-1, 1)]); }
      return w;
    },
    // the roof coming down (frac of its height above the waist), heaviest near lx, lz
    squash(w, frac, lx = 0, lz = 0) {
      const yb = .6; for (const p of w.pieces) { if (p.gone) continue; if (!p.own) { if (p.c.y > yb + .3) { p.mesh.position.y -= (p.c.y - yb) * (1 - frac); } continue; }
        const a = p.mesh.geometry.attributes.position, P = a.array; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1]; if (y <= yb) continue; const near = max(0, 1 - hypot(P[i] - lx, P[i + 2] - lz) / 3), f = 1 - (1 - frac) * (.6 + .4 * near); P[i + 1] = yb + (y - yb) * f; }
        a.needsUpdate = true; p.mesh.geometry.computeVertexNormals(); }
    },
    // a totalled car is not a neat box: every panel buckles a little, and the roof sags in the middle
    wrinkle(w) { const hw = w.K.W / 2;
      for (const p of w.pieces) { if (!p.own || p.gone) continue; const a = p.mesh.geometry.attributes.position, P = a.array;
        for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2], n = hash(x, y, z), up = y > .5 ? 1 : .4;
          P[i] += (n - .5) * .1 * up; P[i + 1] += (hash(z, x, y) - .5) * .06 * up - (y > .55 ? .05 * max(0, 1 - (x / hw) ** 2) : 0); P[i + 2] += (hash(y, z, x) - .5) * .1 * up; }
        a.needsUpdate = true; p.mesh.geometry.computeVertexNormals(); } },
    // done for (the sim's 'wreck' event): the roof down to the sim's height, all the glass gone, a wheel or two off, the paint dull
    wreck(e, st, world) {
      const car = e.car, w = cars.get(car) || this.dent({ ...e, d: 0, x: car.x, y: car.h, z: car.Z ?? car.z, dx: 0, dz: 0, how: 'stomp' }, st, world); if (w.crushed) return; w.crushed = true;
      this.squash(w, max(.05, (car.h - .6) / (w.K.H - .6))); this.wrinkle(w);
      let wheels = 0; for (const p of w.pieces) { if (p.gone || p.own) continue; const out = [rnd(-3, 3), rnd(2, 5), rnd(-3, 3)];
        if (p.glass) fling(w, p, out); else if (p.wheel && wheels < 2 && rnd() < .6) { wheels++; fling(w, p, [rnd(-4, 4), rnd(1, 2), rnd(-4, 4)]); } else if (rnd() < .3) fling(w, p, out); }
      w.bodyMat.color.multiplyScalar(.72); w.bodyMat.roughness = .7; w.g.rotation.z = rnd(-.04, .04);
    },
    sync(st, dt) {
      if (!st) return; off = st.off;
      for (const [car, w] of cars) { const Z = car.Z ?? car.z; if (Z < st.d - KEEP_BEHIND || (car.Z !== undefined && !st.traffic.includes(car))) { this.drop(car, w); continue; } const rz = w.g.rotation.z; place(w, st); w.g.rotation.z = rz; }
      for (let i = debris.length - 1; i >= 0; i--) { const d = debris[i]; d.t += dt;
        if (d.z < st.d - KEEP_BEHIND || d.t > 14) { group.remove(d.m); debris.splice(i, 1); continue; }
        if (d.y > d.half || abs(d.vy) > .3) { d.vy -= GRAV * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.m.rotation.x += d.ax * dt; d.m.rotation.y += d.ay * dt; d.m.rotation.z += d.az * dt;
          if (d.y < d.half) { d.y = d.half; d.vy *= -.35; d.vx *= .6; d.vz *= .6; d.ax *= .5; d.ay *= .5; d.az *= .5; if (abs(d.vy) < .6) d.vy = 0; } }
        else if (hypot(d.vx, d.vz) > .05) { d.x += d.vx * dt; d.z += d.vz * dt; d.vx *= 1 - min(1, dt * 2.5); d.vz *= 1 - min(1, dt * 2.5); d.m.rotation.y += d.ay * dt * .3; }
        d.m.position.set(d.x, d.y, d.z - off); }
    },
    drop(car, w) { group.remove(w.g); for (const p of w.pieces) if (p.own) p.mesh.geometry.dispose(); w.bodyMat.dispose(); cars.delete(car); },
    clear() { for (const [car, w] of cars) this.drop(car, w); for (const d of debris) group.remove(d.m); debris.length = 0; },
  };
}
