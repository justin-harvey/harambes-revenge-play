// Level 3, the street (docs/SPEC-NYC-RUN.md): an always-forward run down one New York avenue, with cars parked along both kerbs,
// men waiting at every cross street, and a fork at the end. The match owns one of these while the level has `run`.
// Everything is in the street frame of STREET in rules.js: +z is forward, his left is +x. The sim keeps him near z = 0: every
// STREET.shift metres it moves everyone back by that much (the ragdoll grid only reaches about 280 m), and `off` says how far in all,
// so a thing at street z = Z is at sim z = Z - off. Cars (and later the items) are kept in the street frame, because they never move.
import { STREET as S, GORILLA } from './rules.js?v=5cb7b3e';
import { NB } from './skeleton.js?v=5cb7b3e';
import { clamp, lerp, rnd, random } from './math.js?v=5cb7b3e';
const { abs, sign, max, min, floor, round } = Math;
const ROOTED = new Set(['roar', 'shake', 'land', 'eat']);   // standing still on purpose is not being stopped

export class Street {
  constructor() { this.cars = []; this.rows = { 1: [], '-1': [] }; this.crossings = []; this.items = []; this.pickups = []; this.off = 0; this.d = 0; this.side = ''; }

  // lay the street out (the match has already seeded the rng) and put the men at their posts
  reset(crowd) {
    Object.assign(this, { off: 0, d: 0, side: '', forked: false, done: false, stallT: 0, outrun: 0, wasAir: false, items: [], pickups: [] });
    this.crossings = []; for (let z = S.block; z <= S.fork.at - S.cross; z += S.block) this.crossings.push(z);
    // parked cars nose to tail along each kerb, between one crossing and the next; after the last crossing, all the way to the finish
    this.cars = []; this.rows = { 1: [], '-1': [] }; const ends = [0, ...this.crossings, S.length], share = S.cars.reduce((a, c) => a + c[1], 0);
    const kind = () => { let u = random() * share; for (const c of S.cars) if ((u -= c[1]) <= 0) return c; return S.cars[0]; };
    for (let k = 0; k + 1 < ends.length; k++) {
      const z0 = ends[k] + (k ? S.cross / 2 : 3), z1 = ends[k + 1] - (k + 2 < ends.length ? S.cross / 2 : 0);
      for (const sd of [1, -1]) { let z = z0 + rnd(0, 1.2); for (;;) { const [name, , l, h] = kind(); if (z + l > z1) break; const c = { x: sd * (S.road + S.car.w / 2), z: z + l / 2, l, h, kind: name, tint: random() * 8 | 0, side: sd };
        this.cars.push(c); this.rows[sd].push(c); z += l + S.car.gap * rnd(.7, 1.3); } }
    }
    for (const sd of [1, -1]) this.rows[sd].sort((a, b) => a.z - b.z);
    this.place(crowd);
  }
  // 100 men over the cross streets: a few at the first, more at each one after. Some stand in the road, the rest wait just up the
  // side street and pour out when he comes. They face back up the avenue, at him
  place(crowd) {
    const K = this.crossings.length, raw = this.crossings.map((_, k) => lerp(S.men[0], S.men[1], K > 1 ? k / (K - 1) : 0)), sum = raw.reduce((a, b) => a + b, 0);
    const n = raw.map(r => r * crowd.n / sum), cnt = n.map(floor); let left = crowd.n - cnt.reduce((a, b) => a + b, 0);
    n.map((v, k) => [v - cnt[k], k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, k]) => { if (left > 0) { cnt[k]++; left--; } });
    let i = 0; const half = S.cross / 2;
    this.crossings.forEach((zc, k) => { for (let j = 0; j < cnt[k]; j++, i++) { const m = crowd.men[i], road = random() < .55;
      const x = road ? rnd(-S.road + .8, S.road - .8) : (random() < .5 ? 1 : -1) * (S.road + S.car.w + rnd(1, S.spill)), z = zc + rnd(-half + (road ? 1 : 2.2), half - (road ? 1 : 2.2));
      m.post = { x, z }; m.x = m.cx = x; m.z = m.cz = z; m.yaw = Math.PI; } });
  }
  // the roof at street z on one side of the road (0 if no car is parked there): the gap between two cars counts as the nearer car
  top(sd, Z) { const r = this.rows[sd]; let lo = 0, hi = r.length - 1; while (lo <= hi) { const k = (lo + hi) >> 1, c = r[k], h = c.l / 2 + S.car.gap * .75; if (Z < c.z - h) hi = k - 1; else if (Z > c.z + h) lo = k + 1; else return c.h; } return 0; }
  // the car he would be on (or hit), for the alarm
  carAt(sd, Z) { const r = this.rows[sd]; let lo = 0, hi = r.length - 1; while (lo <= hi) { const k = (lo + hi) >> 1, c = r[k]; if (Z < c.z - c.l / 2) hi = k - 1; else if (Z > c.z + c.l / 2) lo = k + 1; else return c; } return null; }
  floorAt(x, z) { const a = abs(x); if (a < S.road + .2 || a > S.road + S.car.w + .3) return 0; return this.top(x > 0 ? 1 : -1, z + this.off); }
  crossingAt(Z) { const zc = round(Z / S.block) * S.block; return zc >= S.block && zc <= this.crossings[this.crossings.length - 1] && abs(Z - zc) < S.cross / 2 - .4 ? zc : 0; }
  // his edges: the road between the cars, the car roofs if he is up there, and the barriers down the middle after the fork
  bound(g) {
    const Z = g.z + this.off, sd = g.x >= 0 ? 1 : -1, edge = S.road - S.edge, outer = S.road + S.car.w - .45;
    if (abs(g.x) > edge) { const h = this.top(sd, Z); if (h > 0 && g.y + S.step < h) { g.x = sd * edge; if (g.vx * sd > 0 && !g.air) g.vx = 0; } }   // in a leap he keeps his way across, and is over the car once he is high enough
    if (abs(g.x) > outer) { g.x = sd * outer; if (g.vx * sd > 0) g.vx = 0; }
    if (Z > S.fork.at && g.y < 1.1) { const m = S.fork.median + S.edge; if (abs(g.x) < m) { g.x = sd * m; if (g.vx * sd < 0) g.vx = 0; } }
    if (Z < 0) g.z = -this.off;   // the park wall behind the start line
  }
  // the men's: the road, or up a cross street; nobody walks through a parked car
  boundMan(m) {
    const Z = m.z + this.off, lim = S.road - .35; if (abs(m.x) <= lim) return;
    const zc = this.crossingAt(Z); if (zc) { const w = S.road + S.car.w + S.spill + 2; if (abs(m.x) > w) m.x = sign(m.x) * w; return; }
    if (abs(m.x) > S.road + .5) { const near = this.crossings.reduce((b, z) => abs(z - Z) < abs(b - Z) ? z : b, this.crossings[0]), e = S.cross / 2 - .5; m.z = clamp(Z, near - e, near + e) - this.off; }   // still up the side street: stay in it
    else m.x = sign(m.x) * lim;
  }
  // a banana, a little way ahead in the road
  bananaSpot(g) { return { x: rnd(-S.road + 1.2, S.road - 1.2), z: g.z + rnd(14, 26) }; }

  // every frame of the level. M: the match. Returns nothing; ends the level through M.finish
  step(M, dt) {
    const g = M.g, c = M.crowd, play = M.mode === 'play'; this.d = g.z + this.off;
    if (g.run) g.run.pace = lerp(S.pace[0], S.pace[1], clamp(this.d / S.length, 0, 1));
    if (g.z > S.shift) this.shift(M, S.shift);
    // men this far behind him have given up (and bodies that far back are put away: nobody looks back there)
    for (const m of c.men) { if (m.hidden || m.z > g.z - S.behind || m === g.holding) continue; if (c.rag.on[m.i]) c.rag.leave(m.i); if (m.state !== 'ko') { m.state = 'ko'; c.left--; this.outrun++; M.stats.outrun = this.outrun; } m.hidden = true; }
    // he came down on a parked car: it goes off
    if (this.wasAir && !g.air && g.y > .5) { const car = this.carAt(g.x >= 0 ? 1 : -1, this.d); if (car) M.emit('alarm', { car }); } this.wasAir = g.air;
    if (!play) return;
    // he has been stopped: held below a walk for long enough by the men in his way or on his back
    if (!g.air && !ROOTED.has(g.act) && g.vz < S.stall.speed) this.stallT += dt; else this.stallT = max(0, this.stallT - dt * 2);
    if (this.stallT > S.stall.time) { M.stats.stalled = true; M.emit('stalled'); M.finish(false); return; }
    if (!this.forked && this.d > S.fork.at) { this.forked = true; this.side = g.x >= 0 ? 'left' : 'right'; M.emit('fork', { side: this.side }); }
    if (this.forked) this.side = g.x >= 0 ? 'left' : 'right';
    if (this.d >= S.length && !this.done) { this.done = true; M.stats.side = this.side; M.stats.escaped = true; M.emit('finished', { side: this.side }); M.finish(true); }
  }
  // how much the men standing in front of him hold back a cruise (0 .. 1). Only on the road: up on the cars, nobody is in the way
  drag(g, c) { if (g.air || g.y > .5) return 0; let n = 0; for (const m of c.men) { if (!c.standing(m) || m.state === 'jump') continue; const dz = m.z - g.z; if (dz > 0 && dz < 1.7 && abs(m.x - g.x) < 1.15) n++; } return min(.92, n * S.blocker); }

  // move everything back by `by` metres along z: him, the men, their bodies, every bone matrix already handed to the view, bananas
  shift(M, by) {
    const g = M.g, c = M.crowd, r = c.rag; this.off += by; g.z -= by;
    if (g.gait) for (const q of g.gait) q.Z -= by; for (let b = 0; b < NB; b++) { g.W[b*3+2] -= by; g.Wp[b*3+2] -= by; g.rig.matrices[b*12+11] -= by; }
    for (const m of c.men) { m.z -= by; m.cz -= by; if (m.post) m.post.z -= by; if (m.from) m.from[1] -= by; if (m.rp) m.rp[2] -= by; const mo = c.rig.row(m.i); for (let b = 0; b < NB; b++) c.rig.matrices[mo + b*12 + 11] -= by; }
    for (let k = 2; k < c.JP.length; k += 3) c.JP[k] -= by; for (let k = 2; k < r.p.length; k += 3) { r.p[k] -= by; r.q[k] -= by; } for (let k = 2; k < r.pinPos.length; k += 3) r.pinPos[k] -= by;
    for (const b of M.bananas) b.z -= by; for (const p of this.pickups) p.z -= by;
    M.emit('shift', { by, off: this.off });
  }
}
