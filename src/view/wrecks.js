// Cars that get smashed (STREET.wreck, src/sim/street.js dent()/wreck()): the view's side. From the first blow a car, parked
// or crossing, is drawn here instead of in the instanced rows, as named pre-segmented kit parts (streetprops.js pieces.parts):
//   hinged panels (doors, bonnet, boot, van rear doors) pop open with damped spring bounce and hang slightly ajar/sagging;
//   panels & roof crumple smoothly without runtime subdivision, scraping paint toward bare metal, with a crinkled normal map;
//   bumpers first drop at one end and dangle before coming off on a heavier hit;
//   wheels can burst flat (squashed & cambered, tilting the car body toward that corner) or detach and roll away;
//   glass shatters into shards in each window's exact kit glass colour;
//   heavy front damage / wrecks vent deadpan radiator steam (white/grey smoke, NO fire).
// When a car is wrecked its roof comes down to car.h (no attached piece stands taller than car.h), and a taxi stays unmistakably yellow.
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=98da37d';
import { makeVehicleGeos, CAR_PALETTE, TAXI_COLOR } from './streetprops.js?v=98da37d';
import { vrnd as rnd } from '../sim/math.js?v=98da37d';
const { sin, cos, abs, min, max, hypot, PI, floor, exp } = Math;
const MAX_DEBRIS = 180, KEEP_BEHIND = 60, GRAV = 14;
const DEFORMABLE = new Set(['panel', 'roof', 'hinged', 'core']);
const BARE_METAL = [0.58, 0.60, 0.63];

const hash = (x, y, z) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - floor(s); };

// One shared 256x256 procedural crinkled sheet-metal + scrape-scratch normal map
let _dentNormalTex = null;
function getDentNormalMap() {
  if (_dentNormalTex) return _dentNormalTex;
  const N = 256, H = new Float32Array(N * N);
  const f = (x, y, s) => {
    const xi = floor(x * s), yi = floor(y * s), xf = x * s - xi, yf = y * s - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    // Isotropic crinkled sheet-metal dimples (avoids wood-grain stretching on boxes)
    const crinkle = f(u, v, 4) * 0.50 + f(u, v, 9) * 0.32 + f(u, v, 19) * 0.18;
    const scratch = Math.pow(f(u + v * 0.65, v - u * 0.35, 14), 6) * 0.25;
    H[y * N + x] = crinkle - scratch;
  }
  const data = new Uint8Array(N * N * 4);
  const str = 2.4;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const xm = (x - 1 + N) % N, xp = (x + 1) % N, ym = (y - 1 + N) % N, yp = (y + 1) % N;
    const dx = (H[y * N + xp] - H[y * N + xm]) * str;
    const dy = (H[yp * N + x] - H[ym * N + x]) * str;
    const len = hypot(dx, dy, 1);
    const o = (y * N + x) * 4;
    data[o] = (( -dx / len) * 0.5 + 0.5) * 255;
    data[o + 1] = (( -dy / len) * 0.5 + 0.5) * 255;
    data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  _dentNormalTex = tex;
  return tex;
}

// Each kind of car, indexed once with geometries pre-shifted around their hinge/mount pivot
const kits = {};
function kit(kind) {
  if (kits[kind]) return kits[kind];
  const v = makeVehicleGeos(kind);
  const parts = v.pieces.parts.map(p => {
    const g = p.geo.clone().translate(-p.pivot[0], -p.pivot[1], -p.pivot[2]);
    g.computeBoundingBox();
    const cLocal = g.boundingBox.getCenter(new THREE.Vector3());
    const c = cLocal.clone().add(new THREE.Vector3(...p.pivot));
    return {
      ...p,
      g,
      c,
      deform: DEFORMABLE.has(p.role),
    };
  });
  return kits[kind] = { parts, H: v.H, L: v.L, W: v.W };
}

export function buildWrecks() {
  const group = new THREE.Group();
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const glassMats = new Map();
  const getGlassMat = hex => {
    const k = hex || 0x9cc4dc;
    let m = glassMats.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: k, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.8 });
      glassMats.set(k, m);
    }
    return m;
  };
  const dentNormal = getDentNormalMap();
  const shardGeo = new THREE.BoxGeometry(0.09, 0.07, 0.012);
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), inv = new THREE.Matrix4();
  group.name = 'wrecks';
  const cars = new Map(), debris = [];
  let off = 0;

  const place = (w, st) => {
    const c = w.car, cross = c.Z !== undefined;
    if (c.p && c.q) {
      w.g.quaternion.set(c.q[0], c.q[1], c.q[2], c.q[3]);
      tmp.set(0, -(c.cy0 ?? w.K.H * 0.45), 0).applyQuaternion(w.g.quaternion);
      w.g.position.set(c.p[0] + tmp.x, c.p[1] + tmp.y, c.p[2] + tmp.z);
    } else {
      w.g.position.set(c.x, w.dropY || 0, (cross ? c.Z : c.z) - st.off);
      w.g.rotation.set(w.tiltX || 0, cross ? S.traffic.dir * PI / 2 : c.side > 0 ? 0 : PI, w.tiltZ || 0);
    }
    w.g.updateMatrixWorld(true);
  };

  function make(car, st) {
    const K = kit(car.kind), g = new THREE.Group();
    const isTaxi = car.kind === 'taxi';
    const tint = isTaxi ? TAXI_COLOR : CAR_PALETTE[car.tint % CAR_PALETTE.length];
    const bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.42, metalness: 0.25, color: tint,
      normalMap: dentNormal, normalScale: new THREE.Vector2(0, 0),
    });
    const pieces = [];
    for (const p of K.parts) {
      const geo = p.deform ? p.g.clone() : p.g;
      const mat = p.tinted ? bodyMat : trimMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.pivot[0], p.pivot[1], p.pivot[2]);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      pieces.push({
        ...p,
        mesh,
        own: p.deform,
        gone: false,
        burst: false,
        hits: 0,
        ang: 0,
        vel: 0,
        target: 0,
        sag: 0,
        dangling: false,
        hingeSign: 1,
      });
    }
    group.add(g);
    const w = {
      car, g, pieces, bodyMat, K, isTaxi,
      crushed: false, steam: 0, steamT: 0,
      tiltX: 0, tiltZ: 0, dropY: 0,
    };
    cars.set(car, w);
    place(w, st);
    return w;
  }

  function applyHingeTransform(p) {
    const [ax, ay, az] = p.axis;
    p.mesh.rotation.set(
      ax * p.ang,
      ay * p.ang,
      az * p.ang + (p.role === 'hinged' && p.side && ay ? p.side * p.sag : 0),
    );
  }

  // Clamp bonnet/boot swing angle on wrecked cars so raised edge never exceeds car.h + 0.04
  function maxWreckAngle(p, maxH) {
    if (p.part !== 'bonnet' && p.part !== 'boot') return abs(p.swing);
    const avail = max(0.02, maxH - p.mesh.position.y + 0.04);
    const span = p.part === 'bonnet' ? 1.1 : 0.95;
    return min(abs(p.swing), Math.asin(min(1, avail / span)));
  }

  function popHinge(w, p, strength = 0.65, forceAngle = null) {
    if (p.gone || p.role !== 'hinged') return;
    p.hits++;
    if (forceAngle !== null) {
      p.target = forceAngle;
    } else {
      const want = p.swing * min(1, rnd(0.45, 0.95) * (0.6 + strength * 0.55));
      p.target = abs(want) > abs(p.target) ? want : p.target;
    }
    if (w.crushed && (p.part === 'bonnet' || p.part === 'boot')) {
      const lim = maxWreckAngle(p, w.car.h);
      p.target = Math.sign(p.swing) * min(abs(p.target), lim);
    }
    p.vel += (p.target - p.ang) * (5 + strength * 5);
    if (p.part.includes('door') || p.part.includes('Door')) {
      p.sag = min(0.11, p.sag + rnd(0.025, 0.055));
    }
  }

  // Drop one end of a bumper (pivoting around the end farther from the blow)
  function dangleBumper(w, p, lx) {
    if (p.gone || p.role !== 'bumper') return;
    p.hits++;
    if (!p.dangling) {
      p.dangling = true;
      // Repivot to the end farther from lx
      const endX = lx >= 0 ? -w.K.W * 0.44 : w.K.W * 0.44;
      const dx = endX - p.pivot[0];
      if (!p.own) { p.mesh.geometry = p.g.clone(); p.own = true; }
      p.mesh.geometry.translate(-dx, 0, 0);
      p.mesh.position.x = endX;
      p.pivot = [endX, p.pivot[1], p.pivot[2]];
      // Drop the loose end toward the ground (right-hand rule around +Z: +x goes down for -theta, -x goes down for +theta)
      p.hingeSign = endX > 0 ? 1 : -1;
      p.axis = [0, 0, 1];
      p.target = p.hingeSign * rnd(0.18, 0.28);
      p.vel = p.target * 6;
    }
  }

  function burstTyre(w, p, fx, st) {
    if (p.gone || p.burst || p.role !== 'wheel') return;
    p.burst = true;
    p.mesh.scale.set(1.06, 0.56, 1.14);
    p.mesh.position.y = p.radius * 0.56;
    p.mesh.rotation.z = p.side * 0.22;
    // Tilt the car body slightly toward the flat corner
    const fwd = p.pivot[2] > 0 ? 1 : -1;
    w.tiltZ = max(-0.07, min(0.07, w.tiltZ - p.side * 0.032));
    w.tiltX = max(-0.05, min(0.05, w.tiltX + fwd * 0.018));
    w.dropY = min(w.dropY, -0.02);
    if (fx && st) {
      p.mesh.getWorldPosition(tmp);
      fx.dust(tmp.x, tmp.y, tmp.z, 5, 1.4, 0.35);
    }
  }

  function fling(w, p, v) {
    if (p.gone) return;
    w.g.remove(p.mesh);
    p.gone = true;
    const m = p.mesh;
    m.getWorldPosition(tmp);
    if (p.role === 'glass') {
      const gm = getGlassMat(p.glassHex);
      for (let k = 0; k < 10; k++) {
        spawn(
          new THREE.Mesh(shardGeo, gm),
          tmp.x + rnd(-0.3, 0.3), tmp.y + rnd(-0.15, 0.15), tmp.z + off + rnd(-0.3, 0.3),
          v[0] * rnd(0.3, 0.8) + rnd(-1.5, 1.5), rnd(1, 4), v[2] * rnd(0.3, 0.8) + rnd(-1.5, 1.5), 3,
        );
      }
      return;
    }
    const geo = p.own ? p.mesh.geometry : p.g.clone();
    geo.computeBoundingBox();
    const gc = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-gc.x, -gc.y, -gc.z);
    const fly = new THREE.Mesh(geo, p.mesh.material);
    tmp2.copy(gc).add(p.mesh.position).applyMatrix4(w.g.matrixWorld);
    fly.position.copy(tmp2);
    fly.quaternion.copy(w.g.quaternion);
    spawn(fly, tmp2.x, tmp2.y, tmp2.z + off, v[0], v[1], v[2], p.role === 'wheel' ? 1.4 : 6);
  }

  function spawn(m, x, y, z, vx, vy, vz, spin) {
    group.add(m);
    m.castShadow = true;
    debris.push({ m, x, y, z, vx, vy, vz, ax: rnd(-1, 1) * spin, ay: rnd(-1, 1) * spin, az: rnd(-1, 1) * spin, t: 0, half: 0.08 });
    while (debris.length > MAX_DEBRIS) {
      const d = debris.shift();
      group.remove(d.m);
    }
  }

  // Push pre-segmented panels in round a blow (car-local coords) & scrape vertex colors toward bare metal
  function crumple(w, lx, ly, lz, ldx, ldz, depth, reach) {
    for (const p of w.pieces) {
      if (!p.own || p.gone || p.role === 'core' || p.role === 'bumper') continue;
      const a = p.mesh.geometry.attributes.position;
      const ca = p.mesh.geometry.attributes.color;
      const P = a.array, C = ca.array;
      const px = p.mesh.position.x, py = p.mesh.position.y, pz = p.mesh.position.z;
      let moved = false;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i] + px, y = P[i + 1] + py, z = P[i + 2] + pz;
        const d = hypot(x - lx, y - ly, z - lz);
        if (d > reach) continue;
        const k = (1 - d / reach) ** 2, n = hash(x, y, z), in_ = depth * k * (0.7 + 0.6 * n);
        P[i] += ldx * in_ + (n - 0.5) * 0.05 * k;
        P[i + 1] -= in_ * 0.35 + (hash(z, x, y) - 0.5) * 0.04 * k;
        P[i + 2] += ldz * in_ + (hash(y, z, x) - 0.5) * 0.05 * k;
        if (p.tinted && k > 0.14) {
          const sc = min(0.82, k * 0.92 * (0.65 + 0.5 * n));
          C[i] += (BARE_METAL[0] - C[i]) * sc;
          C[i + 1] += (BARE_METAL[1] - C[i + 1]) * sc;
          C[i + 2] += (BARE_METAL[2] - C[i + 2]) * sc;
        }
        moved = true;
      }
      if (moved) {
        a.needsUpdate = true;
        ca.needsUpdate = true;
        p.mesh.geometry.computeVertexNormals();
      }
    }
  }

  function updateDamageLook(w) {
    const k = min(1, w.car.dmg / max(0.01, w.car.hp));
    w.bodyMat.normalScale.set(k * 0.48, k * 0.48);
    w.bodyMat.roughness = 0.42 + k * 0.24;
  }

  // Clamp every attached deformable piece so no vertex rises above maxY in car-local space.
  // Core interior parts (engine block, dashboard, seats) are clamped slightly lower so they never poke through the crushed roof.
  function clampHeight(w, maxY) {
    for (const p of w.pieces) {
      if (p.gone || p.role === 'wheel') continue;
      const cap = p.role === 'core' ? maxY - 0.08 : maxY;
      if (!p.own) {
        if (p.c.y > cap - 0.05) p.mesh.position.y -= p.c.y - (cap - 0.05);
        continue;
      }
      const a = p.mesh.geometry.attributes.position, P = a.array;
      const py = p.mesh.position.y;
      let changed = false;
      for (let i = 0; i < P.length; i += 3) {
        if (P[i + 1] + py > cap) {
          P[i + 1] = cap - py;
          changed = true;
        }
      }
      if (changed) { a.needsUpdate = true; p.mesh.geometry.computeVertexNormals(); }
    }
  }

  return {
    group,
    has: car => cars.has(car),
    adopt(car, st, world) {
      let w = cars.get(car);
      if (!w) { w = make(car, st); if (car.wasParked || car.Z === undefined) world.hideCar?.(car); }
      place(w, st);
      return w;
    },
    dent(e, st, world) {
      const car = e.car;
      let w = cars.get(car);
      if (!w) { w = make(car, st); if (car.Z === undefined) world.hideCar?.(car); }
      place(w, st);
      inv.copy(w.g.matrixWorld).invert();
      const pt = tmp.set(e.x, e.y, e.z - st.off).applyMatrix4(inv);
      const lx = pt.x, ly = pt.y, lz = pt.z;
      const d = tmp2.set(e.dx, 0, e.dz).transformDirection(inv);
      const ldx = d.x, ldz = d.z;
      const s = min(1, e.d / car.hp * 1.6);

      if (e.how === 'stomp') this.squash(w, 1 - 0.18 * s, lx, lz);
      else crumple(w, lx, ly, lz, ldx, ldz, 0.16 + 0.30 * s, 0.8 + 0.65 * s);
      updateDamageLook(w);

      // Start radiator steam on heavy front damage
      if (car.dmg / car.hp > 0.55 && lz > w.K.L * 0.12) w.steam = max(w.steam, 16);

      const reach = 0.85 + 0.85 * s;
      const out = [e.dx * (3 + 4 * s), 1.5 + 2.5 * s, e.dz * (3 + 4 * s)];
      for (const pc of w.pieces) {
        if (pc.gone) continue;
        const d = hypot(pc.c.x - lx, pc.c.y - ly, pc.c.z - lz);
        if (d > reach) continue;
        if (pc.role === 'hinged') {
          if (pc.hits >= 2 && s > 0.45 && rnd() < 0.45) {
            fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0.5, 2), out[2] + rnd(-1, 1)]);
          } else {
            popHinge(w, pc, 0.45 + s * 0.6);
          }
        } else if (pc.role === 'bumper') {
          if (!pc.dangling && s < 0.75) dangleBumper(w, pc, lx);
          else fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0, 1.5), out[2] + rnd(-1, 1)]);
        } else if (pc.role === 'glass') {
          fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0, 2), out[2] + rnd(-1, 1)]);
        } else if (pc.role === 'wheel') {
          if (!pc.burst && rnd() < 0.55) burstTyre(w, pc);
          else if (rnd() < 0.28 * s) fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0, 1.5), out[2] + rnd(-1, 1)]);
        } else if (pc.role === 'bit') {
          if (rnd() < 0.42 + s) fling(w, pc, [out[0] + rnd(-1, 1), out[1] + rnd(0, 2), out[2] + rnd(-1, 1)]);
        }
      }
      return w;
    },
    squash(w, frac, lx = 0, lz = 0) {
      const yb = 0.42;
      for (const p of w.pieces) {
        if (p.gone || p.role === 'wheel') continue;
        if (!p.own) {
          if (p.c.y > yb + 0.2) p.mesh.position.y -= (p.c.y - yb) * (1 - frac);
          continue;
        }
        const a = p.mesh.geometry.attributes.position, P = a.array;
        const px = p.mesh.position.x, oldPy = p.mesh.position.y, pz = p.mesh.position.z;
        const newPy = p.role === 'hinged' && oldPy > yb ? yb + (oldPy - yb) * frac : oldPy;
        let changed = false;
        for (let i = 0; i < P.length; i += 3) {
          const y = P[i + 1] + oldPy;
          if (y <= yb) {
            if (newPy !== oldPy) { P[i + 1] = y - newPy; changed = true; }
            continue;
          }
          const near = max(0, 1 - hypot(P[i] + px - lx, P[i + 2] + pz - lz) / 3.2);
          const f = 1 - (1 - frac) * (0.65 + 0.35 * near);
          P[i + 1] = yb + (y - yb) * f - newPy;
          changed = true;
        }
        if (changed) { a.needsUpdate = true; p.mesh.geometry.computeVertexNormals(); }
        p.mesh.position.y = newPy;
      }
    },
    wrinkle(w) {
      const hw = w.K.W / 2;
      for (const p of w.pieces) {
        if (!p.own || p.gone || p.role === 'core') continue;
        const a = p.mesh.geometry.attributes.position, P = a.array;
        const px = p.mesh.position.x, py = p.mesh.position.y, pz = p.mesh.position.z;
        for (let i = 0; i < P.length; i += 3) {
          const x = P[i] + px, y = P[i + 1] + py, z = P[i + 2] + pz;
          const n = hash(x, y, z), up = y > 0.5 ? 1 : 0.4;
          P[i] += (n - 0.5) * 0.048 * up;
          P[i + 1] += (hash(z, x, y) - 0.5) * 0.032 * up - (y > 0.55 ? 0.03 * max(0, 1 - (x / hw) ** 2) : 0);
          P[i + 2] += (hash(y, z, x) - 0.5) * 0.048 * up;
        }
        a.needsUpdate = true;
        p.mesh.geometry.computeVertexNormals();
      }
    },
    wreck(e, st, world) {
      const car = e.car;
      const w = cars.get(car) || this.dent({ ...e, d: 0, x: car.x, y: car.h, z: car.Z ?? car.z, dx: 0, dz: 0, how: 'stomp' }, st, world);
      if (w.crushed) return;
      w.crushed = true;
      w.steam = 20;
      this.squash(w, max(0.08, (car.h - 0.42) / (w.K.H - 0.42)));
      this.wrinkle(w);
      clampHeight(w, car.h);
      let wheelsOff = 0, flat = 0;
      for (const p of w.pieces) {
        if (p.gone) continue;
        const out = [rnd(-3, 3), rnd(2, 5), rnd(-3, 3)];
        if (p.role === 'glass') {
          fling(w, p, out);
        } else if (p.part === 'taxiSign' || p.part === 'roofRackF' || p.part === 'roofRackR') {
          fling(w, p, [rnd(-2.5, 2.5), rnd(2.2, 4.2), rnd(-2.5, 2.5)]);
        } else if (p.role === 'wheel') {
          if (wheelsOff < 2 && rnd() < 0.45) { wheelsOff++; fling(w, p, [rnd(-4, 4), rnd(1, 2), rnd(-4, 4)]); }
          else if (flat < 2) { flat++; burstTyre(w, p); }
        } else if (p.role === 'hinged') {
          if (p.part === 'bonnet' || p.part === 'boot') {
            const lim = maxWreckAngle(p, car.h);
            popHinge(w, p, 0.7, Math.sign(p.swing) * min(lim, abs(p.swing) * rnd(0.25, 0.75)));
          } else {
            popHinge(w, p, 0.85, p.swing * rnd(0.35, 0.88));
          }
        } else if (p.role === 'bumper') {
          if (!p.dangling && rnd() < 0.65) dangleBumper(w, p, rnd(-1, 1));
          else fling(w, p, out);
        } else if (p.role === 'bit' && rnd() < 0.35) {
          fling(w, p, out);
        }
      }
      // Keep NYC yellow taxi unmistakably yellow even when wrecked
      w.bodyMat.color.multiplyScalar(w.isTaxi ? 0.86 : 0.74);
      updateDamageLook(w);
      w.tiltZ = max(-0.06, min(0.06, w.tiltZ + rnd(-0.03, 0.03)));
      place(w, st);
    },
    sync(st, dt, fx) {
      if (!st) return;
      off = st.off;
      for (const [car, w] of cars) {
        const Z = car.p ? car.p[2] + st.off : (car.Z ?? car.z);
        if (Z < st.d - KEEP_BEHIND || (!car.lifted && !car.flying && !car.landed && car.Z !== undefined && !st.traffic.includes(car))) {
          this.drop(car, w);
          continue;
        }
        place(w, st);
        // Animate damped spring bounce on hinged doors, bonnet, boot & dangling bumpers
        const dampK = exp(-dt * 4.5);
        for (const p of w.pieces) {
          if (p.gone || (p.role !== 'hinged' && !p.dangling)) continue;
          const acc = (p.target - p.ang) * 28;
          p.vel = (p.vel + acc * dt) * dampK;
          p.ang += p.vel * dt;
          applyHingeTransform(p);
        }
        // Radiator steam (deadpan white/grey puffs, NO fire)
        if (w.steam > 0 && fx && abs(Z - st.d) < 45) {
          w.steam -= dt;
          w.steamT -= dt;
          if (w.steamT <= 0) {
            w.steamT = w.crushed ? rnd(0.14, 0.28) : rnd(0.26, 0.48);
            const bonnet = w.pieces.find(p => p.part === 'bonnet');
            const sy = bonnet ? min(w.car.h, bonnet.mesh.position.y + 0.05) : min(w.car.h, 0.78);
            tmp.set(rnd(-0.22, 0.22), sy, w.K.L * 0.36).applyMatrix4(w.g.matrixWorld);
            fx.steam(tmp.x, tmp.y, tmp.z, 1);
          }
        }
      }
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.t += dt;
        if (d.z < st.d - KEEP_BEHIND || d.t > 14) { group.remove(d.m); debris.splice(i, 1); continue; }
        if (d.y > d.half || abs(d.vy) > 0.3) {
          d.vy -= GRAV * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
          d.m.rotation.x += d.ax * dt; d.m.rotation.y += d.ay * dt; d.m.rotation.z += d.az * dt;
          if (d.y < d.half) {
            d.y = d.half; d.vy *= -0.35; d.vx *= 0.6; d.vz *= 0.6; d.ax *= 0.5; d.ay *= 0.5; d.az *= 0.5;
            if (abs(d.vy) < 0.6) d.vy = 0;
          }
        } else if (hypot(d.vx, d.vz) > 0.05) {
          d.x += d.vx * dt; d.z += d.vz * dt; d.vx *= 1 - min(1, dt * 2.5); d.vz *= 1 - min(1, dt * 2.5);
          d.m.rotation.y += d.ay * dt * 0.3;
        }
        d.m.position.set(d.x, d.y, d.z - off);
      }
    },
    drop(car, w) {
      group.remove(w.g);
      for (const p of w.pieces) if (p.own) p.mesh.geometry.dispose();
      w.bodyMat.dispose();
      cars.delete(car);
    },
    clear() {
      for (const [car, w] of cars) this.drop(car, w);
      for (const d of debris) group.remove(d.m);
      debris.length = 0;
    },
  };
}
