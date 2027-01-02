// The street's pedestrians: New Yorkers on the pavements beyond the parked cars. They are scenery, not the fight: the sim does
// not know about them, they never touch him or the men, and they live only in the view (vrnd, not the match's dice).
// They walk, wait at the corners, and when he comes past (or roars, or slams) they run for it or cover their heads.
// Drawn with a second copy of the men's mesh, posed with the men's own clips (src/sim/manpose.js) into its own bone texture.
import { CrowdMesh, MAX } from './menmesh.js?v=b422ca1';
import { dress } from './dress.js?v=b422ca1';
import { CLIPS, makeAlign, fkQuats, solve } from '../sim/manpose.js?v=b422ca1';
import { NB, B } from '../sim/skeleton.js?v=b422ca1';
import { STREET as S } from '../sim/rules.js?v=b422ca1';
import { vrnd as rnd, damp, wrap } from '../sim/math.js?v=b422ca1';
const { abs, sign, min, max, round, PI } = Math;
// how many, and the stretch of pavement they fill, from behind him to well ahead (street metres)
const N = Math.min(72, MAX), BACK = 22, AHEAD = [70, 140];
const IN = S.road + S.car.w + .7, OUT = S.road + S.car.w + S.pave - .6;   // the pavement, across
const CORNER = S.cross / 2 + .4;   // they keep out of the cross streets (the traffic): they wait at the corner instead

export class Pedestrians {
  constructor(pack, atlas) {
    this.mesh = new CrowdMesh(pack, atlas); this.group = this.mesh.group; this.group.visible = false; this.on = false;
    this.variants = this.mesh.variants; this.align = this.variants.map(v => makeAlign(v.joints));
    this.Q = new Float32Array(NB * 4); this.E = new Float32Array(N * NB * 3); this.E0 = new Float32Array(NB * 3); this.JP = new Float32Array(NB * 3);
    this.list = Array.from({ length: N }, (_, i) => ({ i, variant: i % this.variants.length, hidden: true, state: 'walk', clip: 'walk', cx: 0, cy: 1, cz: 0, Z: 0, x: 0, yaw: 0, seed: rnd(), phase: rnd(6.28), act: 0, scale: rnd(.95, 1.06), sp: 0, dir: 1, timer: 0 }));
    this.t = 0;
  }
  show(on) { this.on = on; this.group.visible = on; }
  // the nearest cross street to street z Z, or 0 if Z is mid-block
  corner(st, Z) { const zc = round(Z / S.block) * S.block; return st.crossings.includes(zc) && abs(Z - zc) < CORNER ? zc : 0; }
  put(p, st, Z) {
    const zc = this.corner(st, Z); if (zc) Z = zc + sign(Z - zc || 1) * CORNER;   // a spot in a cross street: the corner next to it
    const side = rnd() < .5 ? 1 : -1; Object.assign(p, { Z, x: side * rnd(IN, OUT), side, hidden: false, dir: rnd() < .5 ? 1 : -1, speed: rnd(1.1, 1.6), state: rnd() < .7 ? 'walk' : 'idle', timer: rnd(2, 7), seed: rnd() });
    p.yaw = p.state === 'walk' ? (p.dir > 0 ? 0 : PI) : (side > 0 ? -PI / 2 : PI / 2) + rnd(-.6, .6);   // standing about: facing the road, more or less
    this.E.fill(0, p.i * NB * 3, (p.i + 1) * NB * 3);
  }
  // a fresh street: spread them out from just behind the start to well ahead
  reset(st) { dress(this.mesh, this.list); for (const p of this.list) this.put(p, st, rnd(-BACK * .5, AHEAD[1])); }
  // he roared or slammed here (sim x, street Z): everyone near enough runs for it
  startle(x, Z, r = 20) { for (const p of this.list) if (!p.hidden && abs(p.Z - Z) < r) this.scare(p, Z, 1); }
  scare(p, Z, k) { if (p.state === 'flee' || p.state === 'cower') { p.timer = max(p.timer, 1.5); return; } p.state = rnd() < .72 * k ? 'flee' : 'cower'; p.timer = rnd(2.2, 4); p.dir = p.Z >= Z ? 1 : -1; p.speed = rnd(3.8, 5); }
  update(dt, st, g) {
    if (!this.on || !st) return; this.t += dt; const D = st.d, off = st.off, gx = g.x, t = this.t;
    for (const p of this.list) {
      if (p.Z < D - BACK) this.put(p, st, D + rnd(...AHEAD));   // left behind: someone new, further on
      const dz = p.Z - D, close = abs(dz) < 11 && (abs(gx - p.x) < 7 || g.y > .5);
      if (close && (p.state === 'walk' || p.state === 'idle')) this.scare(p, D, 1);
      p.timer -= dt; let v = 0;
      if (p.state === 'walk') { v = p.speed; if (p.timer < 0) { p.state = 'idle'; p.timer = rnd(2, 6); } }
      else if (p.state === 'idle') { if (p.timer < 0) { p.state = 'walk'; p.dir = rnd() < .5 ? 1 : -1; p.timer = rnd(4, 9); } }
      else if (p.state === 'flee') { v = p.speed; if (p.timer < 0) { p.state = abs(dz) > 14 ? 'idle' : 'cower'; p.timer = rnd(1.5, 3); } }
      else if (p.state === 'cower') { if (p.timer < 0 && abs(dz) > 9) { p.state = 'idle'; p.timer = rnd(2, 5); } }
      if (v) { const Z = p.Z + p.dir * v * dt; if (this.corner(st, Z)) { if (p.state === 'flee') { p.state = 'cower'; p.timer = rnd(1.5, 3); } else { p.dir = -p.dir; } } else p.Z = Z; }
      const face = v ? (p.dir > 0 ? 0 : PI) : p.state === 'cower' ? p.yaw : (p.side > 0 ? -PI / 2 : PI / 2);
      p.yaw += wrap(face - p.yaw) * min(1, 6 * dt); p.sp = v; p.phase += v * dt * (v > 2.6 ? 3.1 : 4.2); p.clip = p.state === 'flee' ? 'flee' : p.state === 'cower' ? 'cower' : v ? 'walk' : 'idle';
      this.pose(p, dt, t, off);
    }
    this.mesh.bones.flush();
  }
  pose(p, dt, t, off) {
    const E = this.E, E0 = this.E0, eo = p.i * NB * 3, rest = this.variants[p.variant].joints, al = this.align[p.variant], Q = this.Q, J = this.JP;
    E0.fill(0); CLIPS[p.clip](E0, t, p); for (let b = 0; b < NB * 3; b++) E[eo + b] = damp(E[eo + b], E0[b], 10, dt);
    fkQuats(E, eo, Q, 0, p.yaw); solve(Q, 0, rest, al, p.scale, 0, 0, 0, J, 0, null, 0);
    let py = -min(J[B.footL * 3 + 1], J[B.footR * 3 + 1]) + rest[B.footL][1] * p.scale; if (p.clip === 'flee') py += abs(Math.cos(p.phase)) * .05;
    p.cx = p.x; p.cy = py; p.cz = p.Z - off; solve(Q, 0, rest, al, p.scale, p.cx, py, p.cz, J, 0, this.mesh.bones.data, this.mesh.bones.row(p.i));
  }
}
