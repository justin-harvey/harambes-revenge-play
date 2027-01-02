// The street's pedestrians: New Yorkers on the pavements beyond the parked cars. They are scenery, not the fight: the sim does
// not know about them, they never touch him or the men, and they live only in the view (vrnd, not the match's dice).
// They walk, wait at the corners, stop to film him on their phones when he passes at mid-range, and scatter or cower when he gets
// close (or roars, or slams). Drawn with a second copy of the men's mesh in civilian NYC street wear, plus one shared InstancedMesh
// for glowing smartphones.
import * as THREE from 'three';
import { CrowdMesh, MAX } from './menmesh.js?v=db918de';
import { dressPedestrians } from './dress.js?v=db918de';
import { CLIPS, makeAlign, fkQuats, solve } from '../sim/manpose.js?v=db918de';
import { NB, B } from '../sim/skeleton.js?v=db918de';
import { STREET as S } from '../sim/rules.js?v=db918de';
import { vrnd as rnd, damp, wrap } from '../sim/math.js?v=db918de';
const { abs, sign, sin, min, max, round, atan2, PI } = Math;
// how many, and the stretch of pavement they fill, from behind him to well ahead (street metres)
const N = Math.min(72, MAX), BACK = 22, AHEAD = [70, 140];
const IN = S.road + S.car.w + .7, OUT = S.road + S.car.w + S.pave - .6;   // the pavement, across
const CORNER = S.cross / 2 + .4;   // they keep out of the cross streets (the traffic): they wait at the corner instead

// View-only phone-filming pose (keeps src/sim/manpose.js untouched)
const setE = (E, b, x, y = 0, z = 0) => { E[b * 3] = x; E[b * 3 + 1] = y; E[b * 3 + 2] = z; };
export function filmPose(E, t, p) {
  const bob = sin(t * 2.2 + p.seed * 11) * 0.025;
  const sway = sin(t * 1.1 + p.seed * 7) * 0.03;
  setE(E, B.pelvis, -0.02, sway, 0);
  setE(E, B.spine, -0.02 + bob * 0.3, 0, 0);
  setE(E, B.chest, -0.04, sway * 0.4, 0);
  setE(E, B.head, -0.05 + bob * 0.4, 0, 0); // looking right at the phone / gorilla
  setE(E, B.jaw, 0.10);
  // Both arms tucked slightly inward in front of the face/chest holding the phone horizontally/vertically
  setE(E, B.uarmR, -1.18 + bob, -0.25, 0.18);
  setE(E, B.farmR, -1.28 + bob * 0.5, 0.25, 0);
  setE(E, B.handR, 0.22, 0, 0);
  setE(E, B.uarmL, -1.12 - bob * 0.4, 0.25, -0.18);
  setE(E, B.farmL, -1.32, -0.28, 0);
  // Wide planted stance
  setE(E, B.thighL, -0.08, 0, 0.09); setE(E, B.shinL, 0.12); setE(E, B.footL, -0.04);
  setE(E, B.thighR, 0.05, 0, -0.09); setE(E, B.shinR, 0.08); setE(E, B.footR, -0.12);
}

// Single dark smartphone body with a glowing blue-white screen face (oriented toward +Z)
function makePhoneGeo() {
  const body = new THREE.BoxGeometry(0.085, 0.16, 0.014).toNonIndexed();
  const screen = new THREE.BoxGeometry(0.072, 0.135, 0.004).translate(0, 0, -0.008).toNonIndexed();
  const nB = body.attributes.position.count, nS = screen.attributes.position.count;
  const P = new Float32Array((nB + nS) * 3);
  const Nrm = new Float32Array((nB + nS) * 3);
  const C = new Float32Array((nB + nS) * 3);
  P.set(body.attributes.position.array, 0);
  P.set(screen.attributes.position.array, nB * 3);
  Nrm.set(body.attributes.normal.array, 0);
  Nrm.set(screen.attributes.normal.array, nB * 3);
  for (let i = 0; i < nB; i++) { C[i * 3] = 0.06; C[i * 3 + 1] = 0.07; C[i * 3 + 2] = 0.09; }
  for (let i = 0; i < nS; i++) { const o = (nB + i) * 3; C[o] = 0.72; C[o + 1] = 0.90; C[o + 2] = 1.0; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return g;
}

export class Pedestrians {
  constructor(pack, atlas) {
    this.mesh = new CrowdMesh(pack, atlas);
    this.group = this.mesh.group;
    this.group.visible = false;
    this.on = false;
    this.variants = this.mesh.variants;
    this.align = this.variants.map(v => makeAlign(v.joints));
    this.Q = new Float32Array(NB * 4);
    this.E = new Float32Array(N * NB * 3);
    this.E0 = new Float32Array(NB * 3);
    this.JP = new Float32Array(NB * 3);
    this.list = Array.from({ length: N }, (_, i) => ({
      i, variant: i % this.variants.length, hidden: true, state: 'walk', clip: 'walk',
      cx: 0, cy: 1, cz: 0, Z: 0, x: 0, yaw: 0, seed: rnd(), phase: rnd(6.28), act: 0,
      scale: rnd(.95, 1.06), sp: 0, dir: 1, timer: 0, filming: false,
    }));
    // One InstancedMesh for all filming pedestrians' glowing smartphones (1 draw call)
    this.phoneMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.phones = new THREE.InstancedMesh(makePhoneGeo(), this.phoneMat, N);
    this.phones.count = 0;
    this.phones.frustumCulled = false;
    this.group.add(this.phones);
    this._pObj = new THREE.Object3D();
    this.t = 0;
  }
  show(on) { this.on = on; this.group.visible = on; }
  stats() {
    let filming = 0, fleeing = 0;
    for (const p of this.list) {
      if (p.hidden) continue;
      if (p.state === 'film') filming++;
      else if (p.state === 'flee' || p.state === 'cower') fleeing++;
    }
    return { total: this.list.length, filming, fleeing, visible: this.on };
  }
  // the nearest cross street to street z Z, or 0 if Z is mid-block
  corner(st, Z) { const zc = round(Z / S.block) * S.block; return st.crossings.includes(zc) && abs(Z - zc) < CORNER ? zc : 0; }
  put(p, st, Z) {
    const zc = this.corner(st, Z); if (zc) Z = zc + sign(Z - zc || 1) * CORNER;
    const side = rnd() < .5 ? 1 : -1;
    Object.assign(p, {
      Z, x: side * rnd(IN, OUT), side, hidden: false, dir: rnd() < .5 ? 1 : -1,
      speed: rnd(1.1, 1.6), state: rnd() < .7 ? 'walk' : 'idle', timer: rnd(2, 7),
      seed: rnd(), filming: false,
    });
    p.yaw = p.state === 'walk' ? (p.dir > 0 ? 0 : PI) : (side > 0 ? -PI / 2 : PI / 2) + rnd(-.6, .6);
    this.E.fill(0, p.i * NB * 3, (p.i + 1) * NB * 3);
  }
  // a fresh street: spread them out from just behind the start to well ahead, in civilian street wear
  reset(st) {
    dressPedestrians(this.mesh, this.list);
    this.phones.count = 0;
    for (const p of this.list) this.put(p, st, rnd(-BACK * .5, AHEAD[1]));
  }
  // he roared or slammed here (sim x, street Z): everyone near enough runs for it
  startle(x, Z, r = 20) { for (const p of this.list) if (!p.hidden && abs(p.Z - Z) < r) this.scare(p, Z, 1); }
  scare(p, Z, k) {
    if (p.state === 'flee' || p.state === 'cower') { p.timer = max(p.timer, 1.5); return; }
    p.filming = false;
    p.state = rnd() < .72 * k ? 'flee' : 'cower';
    p.timer = rnd(2.2, 4);
    p.dir = p.Z >= Z ? 1 : -1;
    p.speed = rnd(3.8, 5);
  }
  update(dt, st, g) {
    if (!this.on || !st) return;
    this.t += dt;
    const D = st.d, off = st.off, gx = g.x, t = this.t;
    let pn = 0;
    for (const p of this.list) {
      if (p.Z < D - BACK) this.put(p, st, D + rnd(...AHEAD));
      const dz = p.Z - D;
      const veryClose = abs(dz) < 5.5 && abs(gx - p.x) < 6.5;
      const close = abs(dz) < 11 && (abs(gx - p.x) < 7 || g.y > .5);
      const midRange = abs(dz) > 6 && abs(dz) < 22;

      if ((p.state === 'walk' || p.state === 'idle') && midRange && p.seed < 0.38) {
        p.state = 'film';
        p.timer = rnd(3.0, 5.5);
        p.filming = true;
      } else if (p.state === 'film' && (veryClose || (close && abs(gx - p.x) < 5.8))) {
        this.scare(p, D, 1);
      } else if (close && (p.state === 'walk' || p.state === 'idle')) {
        this.scare(p, D, 1);
      }

      p.timer -= dt;
      let v = 0;
      if (p.state === 'walk') { v = p.speed; if (p.timer < 0) { p.state = 'idle'; p.timer = rnd(2, 6); } }
      else if (p.state === 'idle') { if (p.timer < 0) { p.state = 'walk'; p.dir = rnd() < .5 ? 1 : -1; p.timer = rnd(4, 9); } }
      else if (p.state === 'film') {
        if (p.timer < 0 || abs(dz) > 26) { p.state = 'idle'; p.filming = false; p.timer = rnd(1.5, 3.5); }
      }
      else if (p.state === 'flee') { v = p.speed; if (p.timer < 0) { p.state = abs(dz) > 14 ? 'idle' : 'cower'; p.timer = rnd(1.5, 3); } }
      else if (p.state === 'cower') { if (p.timer < 0 && abs(dz) > 9) { p.state = 'idle'; p.timer = rnd(2, 5); } }

      if (v) {
        const Z = p.Z + p.dir * v * dt;
        if (this.corner(st, Z)) {
          if (p.state === 'flee') { p.state = 'cower'; p.timer = rnd(1.5, 3); }
          else p.dir = -p.dir;
        } else p.Z = Z;
      }

      const face = p.state === 'film'
        ? atan2(gx - p.x, D - p.Z)
        : v ? (p.dir > 0 ? 0 : PI)
        : p.state === 'cower' ? p.yaw
        : (p.side > 0 ? -PI / 2 : PI / 2);
      p.yaw += wrap(face - p.yaw) * min(1, 6 * dt);
      p.sp = v;
      p.phase += v * dt * (v > 2.6 ? 3.1 : 4.2);
      p.clip = p.state === 'film' ? 'film' : p.state === 'flee' ? 'flee' : p.state === 'cower' ? 'cower' : v ? 'walk' : 'idle';
      this.pose(p, dt, t, off);

      if (p.state === 'film' && pn < N) {
        const o = this._pObj;
        const hx = this.JP[B.handR * 3], hy = this.JP[B.handR * 3 + 1], hz = this.JP[B.handR * 3 + 2];
        o.position.set(hx + sin(p.yaw) * 0.06, hy + 0.05, hz + Math.cos(p.yaw) * 0.06);
        o.rotation.set(-0.18, p.yaw, 0);
        o.scale.setScalar(1);
        o.updateMatrix();
        this.phones.setMatrixAt(pn++, o.matrix);
      }
    }
    this.phones.count = pn;
    this.phones.instanceMatrix.needsUpdate = true;
    this.mesh.bones.flush();
  }
  pose(p, dt, t, off) {
    const E = this.E, E0 = this.E0, eo = p.i * NB * 3;
    const rest = this.variants[p.variant].joints, al = this.align[p.variant], Q = this.Q, J = this.JP;
    E0.fill(0);
    if (p.clip === 'film') filmPose(E0, t, p);
    else CLIPS[p.clip](E0, t, p);
    for (let b = 0; b < NB * 3; b++) E[eo + b] = damp(E[eo + b], E0[b], 10, dt);
    fkQuats(E, eo, Q, 0, p.yaw);
    solve(Q, 0, rest, al, p.scale, 0, 0, 0, J, 0, null, 0);
    let py = -min(J[B.footL * 3 + 1], J[B.footR * 3 + 1]) + rest[B.footL][1] * p.scale;
    if (p.clip === 'flee') py += abs(Math.cos(p.phase)) * .05;
    p.cx = p.x; p.cy = py; p.cz = p.Z - off;
    solve(Q, 0, rest, al, p.scale, p.cx, py, p.cz, J, 0, this.mesh.bones.data, this.mesh.bones.row(p.i));
  }
}
