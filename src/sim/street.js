// Level 3, the street (docs/SPEC-NYC-RUN.md): an always-forward run down one New York avenue, with cars parked along both kerbs,
// men waiting at every cross street, and a fork at the end. The match owns one of these while the level has `run`.
// Everything is in the street frame of STREET in rules.js: +z is forward, his left is +x. The sim keeps him near z = 0: every
// STREET.shift metres it moves everyone back by that much (the ragdoll grid only reaches about 280 m), and `off` says how far in all,
// so a thing at street z = Z is at sim z = Z - off. Cars (and later the items) are kept in the street frame, because they never move.
import { STREET as S, GORILLA, damageToGorilla } from './rules.js?v=b422ca1';
import { NB } from './skeleton.js?v=b422ca1';
import { clamp, lerp, rnd, random } from './math.js?v=b422ca1';
const { abs, sign, max, min, floor, round } = Math;
const ROOTED = new Set(['roar', 'shake', 'land', 'eat']);   // standing still on purpose is not being stopped
const T = S.traffic, W = S.wreck, HALF = S.car.w / 2;   // a crossing car lies across the avenue: its length along x, its width along z

export class Street {
  constructor() { this.cars = []; this.rows = { 1: [], '-1': [] }; this.crossings = []; this.items = []; this.pickups = []; this.traffic = []; this.lights = []; this.off = 0; this.d = 0; this.side = ''; }
  // quiet: no traffic (tests that want an empty street)

  // lay the street out (the match has already seeded the rng) and put the men at their posts
  reset(crowd) {
    Object.assign(this, { off: 0, d: 0, side: '', forked: false, done: false, stallT: 0, outrun: 0, wasAir: false, items: [], pickups: [], traffic: [], carId: 0, quiet: false, struck: 0, wrecks: 0 });
    this.crossings = []; for (let z = S.block; z <= S.fork.at - S.cross; z += S.block) this.crossings.push(z);
    // parked cars nose to tail along each kerb, between one crossing and the next; after the last crossing, all the way to the finish
    this.cars = []; this.rows = { 1: [], '-1': [] }; const ends = [0, ...this.crossings, S.length], share = S.cars.reduce((a, c) => a + c[1], 0);
    const kind = () => this.pick(share);
    for (let k = 0; k + 1 < ends.length; k++) {
      const z0 = ends[k] + (k ? S.cross / 2 : 3), z1 = ends[k + 1] - (k + 2 < ends.length ? S.cross / 2 : 0);
      for (const sd of [1, -1]) { let z = z0 + rnd(0, 1.2); for (;;) { const [name, , l, h] = kind(); if (z + l > z1) break; const c = { id: -(this.cars.length + 1), x: sd * (S.road + S.car.w / 2), z: z + l / 2, l, h, kind: name, tint: random() * 8 | 0, side: sd, hp: W.hp[name], dmg: 0, wrecked: false, hitBy: new Set() };
        this.cars.push(c); this.rows[sd].push(c); z += l + S.car.gap * rnd(.7, 1.3); } }
    }
    for (const sd of [1, -1]) this.rows[sd].sort((a, b) => a.z - b.z);
    this.lights = this.crossings.map((zc, k) => ({ zc, on: k === 0 || random() < T.busy, next: T.lanes.map(() => -1) }));   // the first always has traffic; next < 0: not started yet
    this.place(crowd);
  }
  pick(share = S.cars.reduce((a, c) => a + c[1], 0)) { let u = random() * share; for (const c of S.cars) if ((u -= c[1]) <= 0) return c; return S.cars[0]; }
  // 100 men over the cross streets: a few at the first, more at each one after. Some stand in the road, the rest wait just up the
  // side street and pour out when he comes. They face back up the avenue, at him
  place(crowd) {
    const K = this.crossings.length, raw = this.crossings.map((_, k) => lerp(S.men[0], S.men[1], K > 1 ? k / (K - 1) : 0)), sum = raw.reduce((a, b) => a + b, 0);
    const n = raw.map(r => r * crowd.n / sum), cnt = n.map(floor); let left = crowd.n - cnt.reduce((a, b) => a + b, 0);
    n.map((v, k) => [v - cnt[k], k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, k]) => { if (left > 0) { cnt[k]++; left--; } });
    // at a crossing they keep out of the traffic lanes: in the avenue just before or after them, or on a corner up the side street
    let i = 0; const half = S.cross / 2, lane = max(...T.lanes.map(abs)) + HALF + .6;
    this.crossings.forEach((zc, k) => { const mid = round(cnt[k] * S.mid); for (let j = 0; j < cnt[k]; j++, i++) { const m = crowd.men[i];
      let x, z; if (j < mid) { x = rnd(-S.road + .8, S.road - .8); z = zc - S.block / 2 + rnd(-4, 4); }   // halfway up the block before it
      else { const road = random() < .55, e = half - (road ? 1 : 1.6); x = road ? rnd(-S.road + .8, S.road - .8) : (random() < .5 ? 1 : -1) * (S.road + S.car.w + rnd(1, S.spill)); z = zc + (random() < .5 ? 1 : -1) * rnd(lane, e); }
      m.post = { x, z }; m.x = m.cx = x; m.z = m.cz = z; m.yaw = Math.PI; } });
  }
  // the roof at street z on one side of the road (0 if no car is parked there): the gap between two cars counts as the nearer car
  top(sd, Z) { const r = this.rows[sd]; let lo = 0, hi = r.length - 1; while (lo <= hi) { const k = (lo + hi) >> 1, c = r[k], h = c.l / 2 + S.car.gap * .75; if (Z < c.z - h) hi = k - 1; else if (Z > c.z + h) lo = k + 1; else return c.h; } return 0; }
  // the car he would be on (or hit), for the alarm
  carAt(sd, Z) { const r = this.rows[sd]; let lo = 0, hi = r.length - 1; while (lo <= hi) { const k = (lo + hi) >> 1, c = r[k]; if (Z < c.z - c.l / 2) hi = k - 1; else if (Z > c.z + c.l / 2) lo = k + 1; else return c; } return null; }
  // the floor under him: a parked car's roof, or the roof of a crossing car he is already as high as (y: his height, so that a car
  // driving into him does not lift him onto it)
  floorAt(x, z, y = 0) { const a = abs(x), Z = z + this.off; let f = a < S.road + .2 || a > S.road + S.car.w + .3 ? 0 : this.top(x > 0 ? 1 : -1, Z);
    for (const c of this.traffic) if (y + S.step >= c.h && abs(x - c.x) < c.l / 2 && abs(Z - c.Z) < HALF) f = max(f, c.h); return f; }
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
    this.drive(M, dt); this.flying(M);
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

  // ---- the traffic across the cross streets (T = STREET.traffic). Cars live in the street frame (Z), like the parked ones
  spawn(L, lane, x) { const [kind, , l, h] = this.pick(), v = rnd(...T.speed);
    this.traffic.push({ id: ++this.carId, kind, l, h, tint: random() * 8 | 0, x, Z: L.zc + T.lanes[lane], lane, L, v, cruise: v, wait: 0, honkT: 0, seen: 0, brake: 0, struck: false, roof: false, hits: new Set(), hp: W.hp[kind], dmg: 0, wrecked: false, hitBy: new Set() }); }
  drive(M, dt) {
    const g = M.g, c = M.crowd, D = this.d, dir = T.dir, off = this.off, play = M.mode === 'play', list = this.traffic;
    // a cross street has traffic while he is near it: cars already on the way when it starts, then one every gap seconds a lane
    if (!this.quiet) for (const L of this.lights) { const a = L.zc - D; if (!L.on || a > T.ahead || a < -T.behind) continue;
      for (let k = 0; k < T.lanes.length; k++) { if (L.next[k] < 0) { L.next[k] = rnd(...T.gap); this.spawn(L, k, dir * rnd(-T.from, T.from * .6)); continue; }
        if ((L.next[k] -= dt) > 0) continue; let near = 1e9; for (const o of list) if (o.L === L && o.lane === k) near = min(near, (o.x + dir * T.from) * dir - o.l / 2);
        if (near < 6) { L.next[k] = .4; continue; } L.next[k] = rnd(...T.gap); this.spawn(L, k, -dir * T.from); } }
    const R = T.radius, gZ = g.z + off;
    for (const car of list) {
      // what is in front of it in its lane: the car ahead, a man on his feet, or him (once the driver has taken it in)
      let free = 1e9, why = null; const inLane = (Z, r) => abs(Z - car.Z) < HALF + r, ahead = (x, r) => (x - car.x) * dir - car.l / 2 - r;
      for (const o of list) if (o !== car && o.L === car.L && o.lane === car.lane) { const d = ahead(o.x, o.l / 2); if (d > -.5 && d < free) { free = d; why = null; } }
      for (const m of c.men) { if (m.hidden || !c.standing(m) || !inLane(m.z + off, .35)) continue; const d = ahead(m.x, .35); if (d > 0 && d < free) { free = d; why = m; } }
      const dg = ahead(g.x, R), facing = inLane(gZ, R) && g.y + S.step < car.h && dg > 0 && dg < 14;
      car.seen = facing ? car.seen + dt : 0; if (facing && car.seen > T.react && dg < free) { free = dg; why = g; }
      if (facing && car.honkT <= 0) { car.honkT = T.honk; M.emit('honk', { car }); }
      const stop = car.v * car.v / (2 * T.brake) + T.space; car.honkT -= dt;
      if (car.wrecked) { car.v = 0; car.brake = 0; }
      else if (car.wait > 0) { car.wait -= dt; car.v = 0; car.brake = 1; }
      else if (free < stop + .5) { car.v = max(0, car.v - T.brake * dt); car.brake = 1; if (why && why !== g && car.honkT <= 0) { car.honkT = T.honk; M.emit('honk', { car }); } }
      else { car.v = min(car.cruise, car.v + T.accel * dt); car.brake = 0; }
      car.x += dir * car.v * dt;
      // him: on its roof it stops while he is up there; lower down, it runs into him (or, stopped, it is in his way)
      const dx = g.x - car.x, dz = gZ - car.Z, px = car.l / 2 + R - abs(dx), pz = HALF + R - abs(dz);
      if (px > 0 && pz > 0 && !g.dead) {
        if (g.y + S.step >= car.h) { if (!g.air && g.y >= car.h - .05) { car.wait = max(car.wait, .6); car.v = 0; if (!car.roof) { car.roof = true; M.emit('alarm', { car, moving: true }); } } }
        else { if (car.v > T.bowl.speed && !car.struck && play) this.strike(M, car);
          if (pz < px) g.z += sign(dz || -1) * pz; else { g.x += sign(dx || dir) * px; if (g.vx * dx < 0) g.vx = 0; } } }
      // the men: on their feet they get run over; a body in the road gets pushed out of the lane; slowly, they are just in the way
      for (const m of c.men) { if (m.hidden || m === g.holding || m.state === 'held' || m.state === 'climb' || m.cy > car.h + .6) continue;
        const mx = m.x - car.x, mz = m.z + off - car.Z, qx = car.l / 2 + .35 - abs(mx), qz = HALF + .35 - abs(mz); if (qx <= 0 || qz <= 0 || car.hits.has(m.i)) continue;
        const up = c.standing(m), out = sign(mz || 1);
        if (up && car.v > T.bowl.speed) { car.hits.add(m.i); c.hit(m, dir * (car.v * 1.2 + rnd(1, 3)), rnd(3, 5.5), out * rnd(1, 3), T.bowl.dmg, 'car', M.hooks, rnd(-8, 8)); car.v *= .75; M.emit('carHit', { car, man: m }); }
        else if (!up && car.v > 1) { car.hits.add(m.i); c.hit(m, dir * car.v * .6, 1.5, out * 2.5, 0, 'car', M.hooks); car.v *= .6; }
        else if (up) { if (qz < qx) m.z += out * qz; else m.x += sign(mx || dir) * qx; } }
    }
    // gone back into a side street, or left far behind
    for (let k = list.length - 1; k >= 0; k--) { const car = list[k]; if (car.x * dir > T.from + 3 || car.L.zc < D - T.behind - 40) list.splice(k, 1); }
  }
  // a car runs into him: it hurts (armour counts), knocks him its way and most of the run out of him, and the car stops dead
  strike(M, car) {
    const g = M.g, H = T.hit; car.struck = true; car.wait = H.wait; car.v = 0; g.vx = T.dir * H.shove; g.vz *= H.slow; if (!g.holding && !g.air) g.start('land');
    const d = damageToGorilla(H.dmg, g.act, M.diff); this.struck++; M.stats.cars = this.struck; M.wound(d); M.emit('struck', { car, damage: d });
    this.dent(M, car, W.crash, car.x + T.dir * car.l / 2, .6, car.Z, T.dir, 0, 'crash');   // and its front takes it too
  }

  // ---- smashing cars (W = STREET.wreck). A blow lands at a point (sim x, height y, street Z) going (dx, dz); the view crumples
  // the car there and breaks bits off it, from the 'dent' event, and the 'wreck' event when it is done for
  dent(M, car, d, x, y, Z, dx, dz, how) {
    if (car.wrecked || d <= 0) return; car.dmg = min(car.hp, car.dmg + d); const k = car.dmg / car.hp;
    M.emit('dent', { car, d, k, x, y, z: Z, dx, dz, how });
    if (car.dmg < car.hp) return; car.wrecked = true; car.h *= W.crush; car.v = 0; this.wrecks++; M.stats.wrecks = this.wrecks;
    if (M.mode === 'play') M.stats.score += W.points; M.emit('wreck', { car, how, points: W.points });
  }
  // every car whose box (grown by r) holds the point x, y, Z: the parked ones on that side and the crossing ones
  carsAt(x, y, Z, r, out = []) { out.length = 0; const a = abs(x);
    if (a > S.road - r && a < S.road + S.car.w + r) { const sd = x > 0 ? 1 : -1; for (const c of this.rows[sd]) { if (c.z + c.l / 2 < Z - r) continue; if (c.z - c.l / 2 > Z + r) break; if (y < c.h + r && abs(x - c.x) < HALF + r) out.push(c); } }
    for (const c of this.traffic) if (y < c.h + r && abs(x - c.x) < c.l / 2 + r && abs(Z - c.Z) < HALF + r) out.push(c); return out; }
  // a fist (or, swinging a man, the man) landing this frame: each car once per swing
  fist(M, x, y, z, club) {
    const g = M.g, Z = z + this.off, d = club ? W.club : W.punch, pts = [[x, y, Z]]; if (club && g.holding) { const m = g.holding; pts.push([m.cx, m.cy, m.cz + this.off]); }
    for (const [px, py, pz] of pts) for (const c of this.carsAt(px, py, pz, W.reach, this._hit ||= [])) { const key = 'car' + c.id; if (g.hitSet.has(key)) continue; g.hitSet.add(key);
      const f = M.aimed ?? g.yaw, ex = club ? px - g.x : Math.sin(f), ez = club ? pz - (g.z + this.off) : Math.cos(f), l = Math.hypot(ex, ez) || 1; this.dent(M, c, d, px, py, pz, ex / l, ez / l, club ? 'club' : 'punch'); }   // a punch goes in the way he aimed it; a swung man, outwards
  }
  // a ground slam at x, z: the car he came down on takes the worst of it, anything parked or crossing nearby is dented
  slam(M, x, z) {
    const g = M.g, Z = z + this.off, on = g.y > .5 ? this.carsAt(g.x, g.y - .1, g.z + this.off, S.car.gap * .75, []).sort((a, b) => b.h - a.h)[0] : null;   // the gap between two roofs counts as the nearer car, as in top()
    if (on) this.dent(M, on, W.stomp, g.x, on.h, g.z + this.off, 0, 0, 'stomp');
    const near = new Set(); for (const sd of [1, -1]) for (const c of this.rows[sd]) { if (c.z < Z - W.slamR - 3) continue; if (c.z > Z + W.slamR + 3) break; near.add(c); } for (const c of this.traffic) near.add(c);
    for (const c of near) { if (c === on) continue; const cz = c.z ?? c.Z, hx = c.Z === undefined ? HALF : c.l / 2, hz = c.Z === undefined ? c.l / 2 : HALF;
      const ex = clamp(x, c.x - hx, c.x + hx) - x, ez = clamp(Z, cz - hz, cz + hz) - Z, d = Math.hypot(ex, ez); if (d > W.slamR) continue;
      this.dent(M, c, W.slam * (1 - d / W.slamR), x + ex, .5, Z + ez, ex / (d || 1), ez / (d || 1), 'slam'); }
  }
  // men flying through the air (thrown, punched, bowled) dent whatever car they hit, once each
  flying(M) { const c = M.crowd, r = c.rag;
    for (const m of c.men) { if (!m.flying || m.hidden || !r.on[m.i]) continue; r.vel(m.i, this._v ||= new Float32Array(3)); const v = this._v, s = Math.hypot(v[0], v[1], v[2]); if (s < W.speed) continue;
      for (const car of this.carsAt(m.cx, m.cy, m.cz + this.off, .2, this._fly ||= [])) { if (car.hitBy.has(m.i)) continue; car.hitBy.add(m.i); this.dent(M, car, W.thrown * min(2, s / (W.speed * 1.5)), m.cx, m.cy, m.cz + this.off, v[0] / s, v[2] / s, 'thrown');
        const side = car.Z === undefined; r.kick(m.i, side ? -v[0] * .3 : v[0] * .5, max(1.5, v[1] * .4 + 1.5), side ? v[2] * .5 : -v[2] * .3, rnd(-4, 4)); break; } } }   // and he bounces off it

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
