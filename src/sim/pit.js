// Level 4a of classic, the museum basement (docs/SPEC-NYC-RUN.md, rules.js PIT): a round pit, a few big dinosaurs, and the
// service lift as the way out. The men stay upstairs: their crowd is benched offstage. Each beast has one job:
//   the T. rex stalks, charges, and snaps (and is open for a moment after a snap), the triceratops paws the ground and rams in a
//   straight line (the wall stops it, and it is dazed), the stegosaurus backs its tail towards him and swings it, and the
//   brachiosaurus stands outside the pit and puts its head down where he is standing.
// Every blow knocks a beast about (it slides and rocks away from it). A beaten beast falls over on its side, lies there with its
// legs in the air for a moment, then gets up, walks off, sits down and sulks. Nothing breaks and there is no blood.
import { Beast } from './beast.js?v=db918de';
import { PIT, MOVES, damageToGorilla } from './rules.js?v=db918de';
import { clamp, lerp, damp, wrap, rnd, pick } from './math.js?v=db918de';
import { SULK, PIT_LINES } from './names.js?v=db918de';
const { sin, cos, atan2, hypot, max, min, abs, sign, PI } = Math, OFFSTAGE = 200, o2 = new Float32Array(2);
const ease = u => u * u * (3 - 2 * u), ATTACK = new Set(['wind', 'strike', 'charge', 'aim', 'ram', 'tossWind', 'toss', 'swing']);

export class Pit {
  // animals: the native pack's entries (assets/dinos.json animals: bones, parents, joints, min, max, meta)
  constructor(animals) { this.byName = {}; for (const a of animals || []) this.byName[a.name] = a; this.pool = []; this.geo = {}; }
  reset(M) { const c = M.crowd;
    for (const m of c.men) { m.state = 'ko'; m.hidden = true; m.x = m.cx = OFFSTAGE; m.z = m.cz = 0; } c.left = 0;   // upstairs
    this.beasts = PIT.beasts.map(([k, x, z, yaw], i) => { const a = this.byName[k]; if (!a) throw new Error('no ' + k + ' in the dinosaur pack given to the match');
      const b = this.pool[i] && this.pool[i].kind === k ? this.pool[i] : (this.pool[i] = new Beast(a, i)); this.measure(b); const K = b.K, j = k === 'brachiosaurus' ? 0 : .6;
      b.reset(x + rnd(-j, j), z + rnd(-j, j), yaw); Object.assign(b, { hp: K.hp ?? 1, st: 'exhibit', T: 0, cd: rnd(.4, 1.4), wakeT: rnd(...PIT.wake), hit: false, open: false, dir: 1, armsT: 0, tx: 0, tz: 0, sx: 0, sz: 0, line: '', down: 0, fv: 0, landed: false });
      if (k === 'brachiosaurus') { b.st = 'wait'; b.T = rnd(...K.every); } return b; });
    this.fighters = this.beasts.filter(b => b.kind !== 'brachiosaurus'); this.neck = this.beasts.find(b => b.kind === 'brachiosaurus') || null;
    this.lift = { st: 'idle', T: 0, blockT: 0 }; this.knocked = false; this.left = this.fighters.length; this.cleared = false; }
  // what the skeleton can reach, worked out once per kind with the beast's own bones: where the T. rex's jaw closes, where a
  // triceratops's horns are when it rams, how far the stegosaurus's tail reaches, and how far down the brachiosaurus's neck goes
  measure(b) { if (this.geo[b.kind]) { b.geo = this.geo[b.kind]; return; } const G = {}, at = (f) => { b.reset(0, 0, 0); f(); b.animate(0); };
    if (b.kind === 'trex') { let lo = 0, hi = 3; const Q = PIT.pose.snap; for (let n = 0; n < 24; n++) { const s = (lo + hi) / 2; at(() => { b.nod = s; b.lean = s * Q.lean; }); if (b.P[4] > Q.at) lo = s; else hi = s; } G.strike = lo; G.lean = lo * Q.lean; at(() => { b.nod = lo; b.lean = G.lean; }); G.snap = b.P[5]; }
    if (b.kind === 'triceratops') { at(() => { b.nod = .5; b.lean = .06; }); G.horn = b.P[2]; }
    if (b.kind === 'stegosaurus') { at(() => {}); G.tail = -b.P[8]; }
    if (b.kind === 'brachiosaurus') { let lo = 0, hi = 3; const N = PIT.pose.neck; for (let n = 0; n < 24; n++) { const s = (lo + hi) / 2; at(() => { b.dip = s; b.lean = N.lean; }); if (b.P[1] > N.at) lo = s; else hi = s; } G.dip = lo; at(() => { b.dip = lo; b.lean = N.lean; }); G.reach = b.P[2]; }
    this.geo[b.kind] = b.geo = G; }

  step(M, dt) { const g = M.g, play = M.mode === 'play'; this.busy = 0; for (const b of this.fighters) if (ATTACK.has(b.st)) this.busy++;
    for (const b of this.fighters) { this.think(M, b, dt, play); this.slide(b, dt); this.bound(b); }
    this.apart(); for (const b of this.fighters) b.animate(dt);
    if (this.neck) { this.crane(M, this.neck, dt, play); this.neck.animate(dt); }
    for (const b of this.fighters) this.attack(M, b);
    // he cannot walk through them (but he can walk under a T. rex)
    for (const b of this.beasts) { if (b.kind === 'brachiosaurus' && b.st !== 'stay') continue; const d = b.shove(g.x, g.z, g.y + 1.8, .55, o2); if (d < 0) { g.x -= o2[0] * d; g.z -= o2[1] * d; const into = g.vx * o2[0] + g.vz * o2[1]; if (into < 0) { g.vx -= o2[0] * into; g.vz -= o2[1] * into; } } }
    this.wall(g); if (!g.air) this.knocked = false; if (play) this.atLift(M, dt); }
  // knocked back by a blow: it slides until it stops
  slide(b, dt) { if (!b.kx && !b.kz) return; b.x += b.kx * dt; b.z += b.kz * dt; const k = Math.exp(-PIT.recoil.fade * dt); b.kx *= k; b.kz *= k; if (abs(b.kx) + abs(b.kz) < 1e-3) b.kx = b.kz = 0; }
  bound(b) { const lim = PIT.arena - PIT.margin, fx = sin(b.yaw), fz = cos(b.yaw);
    for (const e of [b.front, b.rear]) { const px = b.x + fx * e, pz = b.z + fz * e, r = hypot(px, pz); if (r > lim) { b.x -= px / r * (r - lim); b.z -= pz / r * (r - lim); b.wallHit = true; } } }
  wall(g) { const r = hypot(g.x, g.z), lim = PIT.arena - .7; if (r > lim) { g.x *= lim / r; g.z *= lim / r; } }
  apart() { const F = this.fighters; for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) { const a = F[i], b = F[j], ax = a.x + sin(a.yaw) * a.mid, az = a.z + cos(a.yaw) * a.mid, bx = b.x + sin(b.yaw) * b.mid, bz = b.z + cos(b.yaw) * b.mid;
    const dx = bx - ax, dz = bz - az, d = hypot(dx, dz) + 1e-4, R = a.K.rad + b.K.rad; if (d >= R) continue; const sa = a.st === 'sulk' && a.sit > .5, sb = b.st === 'sulk' && b.sit > .5, ka = sa ? 0 : sb ? 1 : .5, kb = sb ? 0 : sa ? 1 : .5, f = (R - d) / d;
    a.x -= dx * f * ka; a.z -= dz * f * ka; b.x += dx * f * kb; b.z += dz * f * kb; } }
  // nothing else in the line from a beast to him
  clear(b, g) { for (const o of this.fighters) { if (o === b) continue; const ox = o.x + sin(o.yaw) * o.mid - b.x, oz = o.z + cos(o.yaw) * o.mid - b.z, dx = g.x - b.x, dz = g.z - b.z, L = hypot(dx, dz) + 1e-4, t = (ox * dx + oz * dz) / L; if (t > 0 && t < L && abs(ox * dz - oz * dx) / L < o.K.rad + b.K.rad * .6) return false; } return true; }
  // turn towards a heading and go at a speed (negative: backwards), as fast as the beast can change
  go(b, yaw, speed, turn, dt, accel = b.K.accel) { const d = wrap(yaw - b.yaw); b.yaw = wrap(b.yaw + clamp(d, -turn * dt, turn * dt)); const want = speed * (abs(d) > 1.3 && speed > 0 && turn > .5 ? .3 : 1); /* it slows to turn round (not a ram: that keeps going) */ b.v += clamp(want - b.v, -accel * dt * 2, accel * dt);
    b.vx = sin(b.yaw) * b.v; b.vz = cos(b.yaw) * b.v; b.x += b.vx * dt; b.z += b.vz * dt; }
  pose(b, dt, nod, jaw, lean, k = 10) { b.nod = damp(b.nod, nod, k, dt); b.jaw = damp(b.jaw, jaw, k * 1.4, dt); b.lean = damp(b.lean, lean, k * .6, dt); }
  set(b, st, T) { b.st = st; b.T = T; b.hit = false; }
  tell(M, t) { return t * PIT.tell * (1 + M.diff.react); }

  think(M, b, dt, play) { const g = M.g, K = b.K, dx = g.x - b.x, dz = g.z - b.z, d = hypot(dx, dz), at = atan2(dx, dz), rel = wrap(at - b.yaw), fy = sin(b.yaw), fz = cos(b.yaw), ahead = dx * fy + dz * fz, lat = dx * fz - dz * fy;
    b.T -= dt; b.open = false; b.armsT = max(0, b.armsT - dt); b.arms = damp(b.arms, 0, 3, dt); b.head = damp(b.head, clamp(rel, -.9, .9) * (b.st === 'sulk' ? 0 : 1), 4, dt); b.wallHit = false;
    if (b.st === 'sulk' && (b.down > 0 || b.fall > 0)) { this.floor(M, b, dt); return; }
    if (b.st === 'sulk') { if (b.T > 0 && hypot(b.sx - b.x, b.sz - b.z) < 1.5) b.T = 0; b.T > 0 ? this.go(b, atan2(b.sx - b.x, b.sz - b.z), K.walk, K.turn, dt) : this.go(b, b.yaw, 0, 0, dt); b.sit = damp(b.sit, b.T > 0 ? 0 : 1, 2, dt); this.pose(b, dt, .35, 0, 0, 3); b.tail = damp(b.tail, 0, 2, dt); b.head = damp(b.head, 0, 2, dt); return; }
    if (!play || g.dead) { if (b.st !== 'exhibit') this.set(b, 'idle', 0); this.go(b, b.yaw, 0, 0, dt); this.pose(b, dt, 0, 0, 0, 3); b.tail = damp(b.tail, 0, 3, dt); return; }
    if (b.st === 'exhibit') { if ((b.wakeT -= dt) > 0) { this.go(b, b.yaw, 0, 0, dt); return; } this.set(b, 'hunt', 0); M.emit('beastWake', { beast: b, line: b.i === 0 ? pick(PIT_LINES.wake) : '' }); }
    b.cd -= dt * M.diff.pressure; if (b.cd <= 0 && !ATTACK.has(b.st) && this.busy >= PIT.busy) b.cd = .3;   // wait a turn
    if (b.st === 'startle') { this.go(b, b.yaw, -.8, 0, dt); this.pose(b, dt, -.15, .2, -.03); if (b.T <= 0) this.set(b, 'hunt', 0); return; }
    if (b.st === 'stagger') { this.go(b, b.yaw, 0, 0, dt); b.open = true; this.pose(b, dt, .15 + sin(b.t * 9) * .12, .3, 0); b.head = sin(b.t * 5) * .4; if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = max(b.cd, .5); } return; }
    if (b.kind === 'trex') this.rex(M, b, dt, d, rel, ahead, lat);
    else if (b.kind === 'triceratops') this.tri(M, b, dt, d, at, rel);
    else this.steg(M, b, dt, d, at, rel); }

  // beaten: it tips over on its side, bounces, lies there, then gets back up (the walk to its corner waits for it)
  floor(M, b, dt) { const D = PIT.down; b.T += dt; this.go(b, b.yaw, 0, 0, dt, b.K.accel * 3); b.sit = damp(b.sit, 0, 4, dt); b.head = damp(b.head, 0, 3, dt); b.tail = damp(b.tail, 0, 3, dt); b.arms = 0;
    if (b.down > 0) { this.pose(b, dt, .45, .6, 0, 4);   // mouth open, head on the floor
      if (b.fall < 1 || b.fv) { b.fv += D.acc * dt; b.fall += b.fv * dt;
        if (b.fall >= 1) { b.fall = 1; if (!b.landed) { b.landed = true; const c = b.bone.chest * 3; M.emit('beastDown', { beast: b, x: b.J[c], z: b.J[c + 2], line: pick(PIT_LINES.down) }); } b.fv = b.fv > .6 ? -b.fv * D.bounce : 0; } }
      else b.down -= dt; }
    else { b.fall = max(0, b.fall - dt / D.up); b.fv = 0; this.pose(b, dt, .2, 0, 0, 4); } }
  rex(M, b, dt, d, rel, ahead, lat) { const K = b.K, G = b.geo, at = b.yaw + rel, engage = abs(lat) < 1.7 && abs(ahead - G.snap) < 1.5;
    switch (b.st) {
      case 'hunt': case 'idle':
        if (b.cd <= 0 && engage) { this.set(b, 'wind', this.tell(M, K.wind)); M.emit('snapWind', { beast: b }); break; }
        if (ahead < G.snap - 2.4 && abs(lat) < 3.2) { this.go(b, b.yaw, K.walk, K.turn * .3, dt); if (b.armsT <= 0) { b.armsT = 7; M.emit('tinyArms', { beast: b, line: pick(PIT_LINES.arms) }); } b.arms = 1; this.pose(b, dt, .1, .2, 0); break; }   // he is underneath it
        if (b.cd <= 0 && d > K.near && d < K.far && abs(rel) < .6) { this.set(b, 'charge', K.charge); M.emit('charge', { beast: b }); break; }
        this.go(b, at, ahead > G.snap + .6 ? K.walk : 0, K.turn, dt); this.pose(b, dt, .05, .1, 0); break;
      case 'charge': this.go(b, at, K.run, K.turn * .6, dt); this.pose(b, dt, .2, .4, .08); if (b.cd <= 0 && engage) this.set(b, 'wind', this.tell(M, K.wind)), M.emit('snapWind', { beast: b }); else if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = .6; } break;
      case 'wind': this.go(b, at, 0, K.turn * .5, dt, K.accel * 2); this.pose(b, dt, -.45, 1, -.05, 8); if (b.T <= 0) this.set(b, 'strike', K.strike); break;
      case 'strike': this.go(b, b.yaw, 0, 0, dt, K.accel * 2); this.pose(b, dt, G.strike, b.T > K.strike * .3 ? 1 : 0, G.lean, 16); break;
      case 'recover': this.go(b, b.yaw, 0, 0, dt); b.open = true; this.pose(b, dt, G.strike * .8, .35, G.lean * .8, 3); if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = K.cd; } break;
      case 'roarBack': this.go(b, at, 0, K.turn, dt); this.pose(b, dt, -.4, 1, -.06, 6); if (b.T <= 0) this.set(b, 'hunt', 0); break;
    } }
  tri(M, b, dt, d, at, rel) { const K = b.K, T = K.toss;
    switch (b.st) {
      case 'hunt': case 'idle':
        if (b.cd <= 0 && d < K.from && abs(rel) < .8) { this.set(b, 'tossWind', this.tell(M, T.wind)); break; }
        if (b.cd <= 0 && d >= K.from && d < 19 && abs(rel) < .35 && this.clear(b, M.g)) { this.set(b, 'aim', this.tell(M, K.aim)); M.emit('paw', { beast: b }); break; }
        this.go(b, at, d > 13 ? K.run : d > K.from * .7 ? K.walk : 0, K.turn, dt); this.pose(b, dt, .12, 0, 0); break;
      case 'aim': this.go(b, at, 0, K.turn, dt, K.accel * 2); this.pose(b, dt, .5, .2, .06); if (b.T <= 0) { this.set(b, 'ram', K.ramT); M.emit('ram', { beast: b }); } break;
      case 'ram': this.go(b, at, K.ram, K.rturn, dt, K.accel * 3); this.pose(b, dt, .5, .2, .06, 14); if (b.T <= 0) this.set(b, 'recover', .7); break;
      case 'tossWind': this.go(b, at, 0, K.turn, dt, K.accel * 2); this.pose(b, dt, .45, .1, .04, 12); if (b.T <= 0) this.set(b, 'toss', T.strike); break;
      case 'toss': this.go(b, b.yaw, 0, 0, dt); this.pose(b, dt, -.5, .3, -.04, 18); break;
      case 'dazed': this.go(b, b.yaw, 0, 0, dt, K.accel * 4); b.open = true; b.head = sin(b.t * 6) * .5; this.pose(b, dt, .3, .4, 0, 4); if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = 1; } break;
      case 'recover': this.go(b, b.yaw, 0, 0, dt, K.accel * 2); this.pose(b, dt, .2, 0, 0); if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = K.cd; } break;
    } }
  steg(M, b, dt, d, at, rel) { const K = b.K, behind = wrap(at - b.yaw - PI), reach = b.geo.tail + 1.4;
    switch (b.st) {
      case 'hunt': case 'idle':
        if (b.cd <= 0 && d < reach && abs(behind) < K.side) { b.dir = behind >= 0 ? 1 : -1; this.set(b, 'wind', this.tell(M, K.wind)); M.emit('tailWind', { beast: b }); break; }
        if (d < K.keep) { const away = wrap(at + PI); this.go(b, away, abs(wrap(away - b.yaw)) < .6 && d > reach * .6 ? -K.back : 0, K.turn, dt); }   // turns its back, then backs up
        else this.go(b, at, K.walk, K.turn, dt);
        this.pose(b, dt, .1, 0, 0); b.tail = damp(b.tail, clamp(behind, -.6, .6) * .5, 3, dt); break;
      case 'wind': this.go(b, b.yaw, 0, K.turn * .3, dt, K.accel * 2); b.tail = damp(b.tail, -b.dir * K.arc / 2, 10, dt); b.tailUp = damp(b.tailUp, .25, 8, dt); if (b.T <= 0) { this.set(b, 'swing', K.swing); b.sw0 = b.tail; M.emit('tail', { beast: b }); } break;
      case 'swing': this.go(b, b.yaw, 0, 0, dt); b.tail = lerp(b.sw0, b.dir * K.arc / 2, ease(clamp(1 - b.T / K.swing, 0, 1))); if (b.T <= 0) this.set(b, 'recover', .45); break;
      case 'recover': this.go(b, b.yaw, 0, 0, dt); b.tailUp = damp(b.tailUp, 0, 4, dt); b.tail = damp(b.tail, 0, 3, dt); if (b.T <= 0) { this.set(b, 'hunt', 0); b.cd = K.cd; } break;
    } }

  // what lands on him, after the pose has moved
  attack(M, b) { const g = M.g, K = b.K, P = b.P; if (M.mode !== 'play' || g.dead || b.hit) return;
    if (b.kind === 'trex' && b.st === 'strike' && b.T <= 0) { b.hit = true; const d = hypot(P[3] - g.x, P[5] - g.z), on = d < K.bite && P[4] < 2.6 && g.y < 1.6; M.emit('snap', { beast: b, hit: on }); if (on) this.maul(M, b, K.dmg, K.knock, K.up, 'snap'); this.set(b, 'recover', K.recover); return; }
    if (b.kind === 'triceratops' && b.st === 'ram') {
      if (hypot(P[0] - g.x, P[2] - g.z) < K.horn && g.y < 2) { b.hit = true; M.emit('rammed', { beast: b, into: 'him' }); this.maul(M, b, K.dmg, K.knock, K.up, 'ram'); this.set(b, 'recover', .9); return; }
      for (const o of this.fighters) if (o !== b && o.shove(P[0], P[2], 3, .3, o2) < 0) { b.hit = true; if (o.st !== 'sulk') { this.hurt(M, o, K.bump, 'ram', P[0], P[1], P[2]); if (o.st !== 'sulk') this.set(o, 'stagger', K.stagger); } this.set(b, 'stagger', K.stagger); M.emit('rammed', { beast: b, into: 'beast', other: o, line: pick(PIT_LINES.bump) }); return; }
      if (b.wallHit) { b.hit = true; b.v = 0; this.set(b, 'dazed', K.dazed); M.emit('rammed', { beast: b, into: 'wall', line: pick(PIT_LINES.wall) }); } return; }
    if (b.kind === 'triceratops' && b.st === 'toss' && b.T <= K.toss.strike * .5) { b.hit = true; const on = hypot(P[0] - g.x, P[2] - g.z) < K.toss.reach && g.y < 2; M.emit('toss', { beast: b, hit: on }); if (on) this.maul(M, b, K.toss.dmg, K.toss.knock, K.toss.up, 'toss'); this.set(b, 'recover', .5); b.hit = true; return; }
    if (b.kind === 'stegosaurus' && b.st === 'swing') { if (b.shove(g.x, g.z, g.y + 1.9, .6, o2, ['tail']) < 0) { b.hit = true; this.maul(M, b, K.dmg, K.knock, K.up, 'tail'); } } }
  // a beast's blow on him: he is sent the way it was going (away from it), and hurt (armour and difficulty count)
  maul(M, b, raw, knock, up, how) { const g = M.g; if (g.dead) return; const dx = g.x - b.x, dz = g.z - b.z, d = hypot(dx, dz) + 1e-4, f = how === 'ram' ? .6 : .2, kx = (dx / d) * (1 - f) + sin(b.yaw) * f, kz = (dz / d) * (1 - f) + cos(b.yaw) * f, kl = hypot(kx, kz) + 1e-4;
    if (g.holding) M.hooks.release(); g.vx = kx / kl * knock; g.vz = kz / kl * knock; if (up) { g.vy = up; g.air = true; g.y = max(g.y, .05); g.act = null; this.knocked = true; } else g.start('land');   // knocked flying: the landing is not a slam
    const dmg = damageToGorilla(raw, g.act, M.diff); M.wound(dmg); M.emit('mauled', { beast: b, how, damage: dmg }); }

  // the brachiosaurus: outside the pit, round the rim to where its head reaches him, then the head comes down
  crane(M, b, dt, play) { const g = M.g, K = b.K, G = b.geo, A = PIT.arena; b.T -= dt; b.lean = PIT.pose.neck.lean * b.dip / G.dip; const face = (x, z) => atan2(x - b.x, z - b.z);
    const rim = (x, z, k) => { const r = hypot(x, z) + 1e-4, a = atan2(x, z), ba = atan2(b.x, b.z), br = hypot(b.x, b.z), na = ba + clamp(wrap(a - ba), -K.walk * dt / br, K.walk * dt / br), nr = lerp(br, r, min(1, dt * 1.5));
      const nx = sin(na) * nr, nz = cos(na) * nr; b.vx = (nx - b.x) / max(dt, 1e-4); b.vz = (nz - b.z) / max(dt, 1e-4); b.x = nx; b.z = nz; return hypot(x - b.x, z - b.z) < .4; };
    const still = () => { b.vx = damp(b.vx, 0, 6, dt); b.vz = damp(b.vz, 0, 6, dt); };
    switch (b.st) {
      case 'wait': still(); b.dip = damp(b.dip, 0, 2, dt); b.yaw = wrap(b.yaw + clamp(wrap(face(0, 0) - b.yaw), -K.turn * dt, K.turn * dt)); if (b.T > 0 || !play || g.dead) break;
        { const r = hypot(g.x, g.z) + 1e-4, ux = g.x / r, uz = g.z / r, stand = max(r + G.reach, A + K.out); if (stand - G.reach > r + K.bonk * .8) { b.T = 1.5; break; }   // his middle is out of its reach
          b.sx = ux * stand; b.sz = uz * stand; this.set(b, 'walk', K.give); } break;
      case 'walk': b.yaw = wrap(b.yaw + clamp(wrap(face(0, 0) - b.yaw), -K.turn * dt, K.turn * dt)); if (b.T <= 0) { this.set(b, 'wait', 1); break; } if (rim(b.sx, b.sz)) { b.tx = g.x; b.tz = g.z; this.set(b, 'look', this.tell(M, K.look)); M.emit('neck', { beast: b, phase: 'look', x: b.tx, z: b.tz }); } break;
      case 'look': still(); b.yaw = wrap(b.yaw + clamp(wrap(face(b.tx, b.tz) - b.yaw), -K.turn * 2 * dt, K.turn * 2 * dt)); b.dip = damp(b.dip, G.dip * .45, 3, dt); if (b.T <= 0) this.set(b, 'dip', K.dip); break;
      case 'dip': still(); b.dip = lerp(b.dip, G.dip, min(1, dt * 14)); if (b.T <= 0) { const P = b.P, on = play && !g.dead && hypot(P[0] - g.x, P[2] - g.z) < K.bonk && g.y < 2; M.emit('neck', { beast: b, phase: 'bonk', hit: on, x: P[0], z: P[2] }); if (on) this.maul(M, b, K.dmg, K.knock, K.up, 'bonk'); this.set(b, 'stay', K.stay); } break;
      case 'stay': still(); b.dip = G.dip; if (b.T <= 0) this.set(b, 'rise', K.rise); break;
      case 'rise': still(); b.dip = damp(b.dip, 0, 2.5, dt); if (b.T <= 0) this.set(b, 'wait', rnd(...K.every)); break;
    } }

  atLift(M, dt) { const g = M.g, D = M.L.door, L = this.lift, d = hypot(g.x - D.x, g.z - D.z); L.blockT -= dt;
    if (L.st === 'idle' && d < D.reach + 1.5) { L.st = 'coming'; L.T = PIT.lift.call; M.emit('lift', { phase: 'called', t: L.T, line: pick(PIT_LINES.called) }); }
    else if (L.st === 'coming' && (L.T -= dt) <= 0) { L.st = 'open'; M.emit('lift', { phase: 'open', line: pick(PIT_LINES.open) }); }
    if (L.st !== 'open' || g.air || d > D.reach) return; const n = this.blocking(D);
    if (!n) { M.stats.escaped = true; M.emit('escaped'); M.finish(true); } else if (L.blockT <= 0) { L.blockT = PIT.lift.blocked; M.emit('blocked', { count: n }); } }
  blocking(D = null) { let n = 0; for (const b of this.fighters) if (b.st !== 'sulk' && b.shove(D.x, D.z, 9, 0, o2) < D.clear) n++; return n; }

  // his blows. A fist lands on a beast once per swing; a beast that is open takes more
  fist(M, x, y, z, club) { const g = M.g; if (M.mode !== 'play') return;
    for (const b of this.beasts) { if (b.st === 'sulk' || g.hitSet.has('b' + b.i)) continue; if (b.kind === 'brachiosaurus') { if (b.st !== 'stay' || b.near(x, y, z, ['head']) > PIT.blow.reach) continue; g.hitSet.add('b' + b.i); this.set(b, 'rise', b.K.rise); b.hitT = .3; M.emit('neck', { beast: b, phase: 'punched', line: pick(PIT_LINES.curious) }); continue; }
      if (b.near(x, y, z) > PIT.blow.reach && b.shove(x, z, y + PIT.blow.up, 0, o2) > PIT.blow.reach) continue; g.hitSet.add('b' + b.i); /* or the belly just above his fist */ this.hurt(M, b, (club ? PIT.blow.club : PIT.blow.punch) * (b.open ? PIT.blow.open : 1), club ? 'club' : 'punch', x, y, z); } }
  slam(M, x, z) { if (M.mode !== 'play' || this.knocked) return; const S = MOVES.slam;
    for (const b of this.fighters) { if (b.st === 'sulk') continue; const d = b.shove(x, z, 2.5, 0, o2); if (d > S.radius) continue; this.hurt(M, b, PIT.blow.slam * (d < S.core ? 1 : .5) * (b.open ? PIT.blow.open : 1), 'slam', x, 0, z);
      if (b.st !== 'sulk' && (b.st === 'wind' || b.st === 'aim' || b.st === 'tossWind' || b.st === 'exhibit')) this.set(b, 'stagger', .7); } }
  roar(M) { const g = M.g; if (M.mode !== 'play') return; const R = MOVES.roar.radius;
    for (const b of this.fighters) { if (b.st === 'sulk' || hypot(b.x - g.x, b.z - g.z) - b.front > R) continue;
      if (b.kind === 'trex') { if (b.st !== 'strike' && b.st !== 'roarBack') { this.set(b, 'roarBack', 1.2); M.emit('roarBack', { beast: b, line: pick(PIT_LINES.roarBack) }); } continue; }
      if (b.st === 'ram' || b.st === 'dazed') continue; this.set(b, 'startle', PIT.startle); M.emit('startled', { beast: b }); }
    const n = this.neck; if (n && (n.st === 'look' || n.st === 'dip' || n.st === 'walk')) { this.set(n, 'rise', n.K.rise); M.emit('neck', { beast: n, phase: 'shooed', line: pick(PIT_LINES.curious) }); } }
  hurt(M, b, dmg, how, x, y, z) { if (b.st === 'sulk') return; if (b.st === 'exhibit') this.set(b, 'hunt', 0); this.recoil(M, b, dmg, how, x, z); b.hp -= dmg; b.hitT = .25; M.emit('beastHit', { beast: b, d: dmg, how, x, y, z, open: b.open }); if (b.hp <= 0) this.beat(M, b, how); }
  // the way a blow pushes: from him through where it landed (a slam or a ram: from where it landed through the beast's middle)
  recoil(M, b, dmg, how, x, z) { const g = M.g, mx = b.x + sin(b.yaw) * b.mid, mz = b.z + cos(b.yaw) * b.mid, from = how === 'slam' || how === 'ram';
    let ux = from ? mx - x : x - g.x, uz = from ? mz - z : z - g.z, l = hypot(ux, uz); if (l < .05) { ux = mx - g.x; uz = mz - g.z; l = hypot(ux, uz); } if (l < 1e-4) { ux = -sin(b.yaw); uz = -cos(b.yaw); l = 1; }
    b.lux = ux / l; b.luz = uz / l; b.knock(b.lux, b.luz, dmg); }
  beat(M, b, how) { const s = M.stats, D = M.L.door, g = M.g; b.hp = 0; this.set(b, 'sulk', PIT.sulk.walk); this.left--;
    const [x, z] = PIT.sulk.spots[b.i % PIT.sulk.spots.length], k = D.z >= 0 ? 1 : -1; b.sx = x; b.sz = z * k;   // its own corner, at the far end from the lift
    // it falls over the way the last blow pushed it (the top goes that way), unless the wall is there
    { const fy = sin(b.yaw), fz = cos(b.yaw), lat = (b.lux ?? 0) * fz - (b.luz ?? 0) * fy, h = b.a.joints[b.bone.hips][1]; b.fallS = lat >= 0 ? -1 : 1;
      if (hypot(b.x - b.fallS * fz * h, b.z + b.fallS * fy * h) > PIT.arena - 1.5) b.fallS = -b.fallS; }
    b.down = rnd(...PIT.down.lie); b.fall = .02; b.fv = .6; b.landed = false;
    if (M.mode === 'play') { s.kos++; s.beasts = (s.beasts || 0) + 1; s.how[b.kind] = (s.how[b.kind] || 0) + 1; s.score += PIT.points[b.kind] || 0; }
    M.emit('sulk', { beast: b, how, line: pick(SULK[b.kind] || ['sat down']), left: this.left });
    if (PIT.banana && M.mode === 'play') { const r = hypot(b.x, b.z), k = r > PIT.arena - 3 ? (PIT.arena - 3) / r : 1, bn = { id: ++M.bananaId, x: b.x * k, z: b.z * k, t: 0 }; M.bananas.push(bn); M.emit('banana', bn); }
    if (!this.left && !this.cleared) { this.cleared = true; M.emit('cleared'); } }
  // a punch leans towards the nearest beast he is roughly looking at (as it does towards men): the angle, or null
  assist(g, aim) { let best = null, bs = 1e9; for (const b of this.fighters) { if (b.st === 'sulk') continue; const d = b.shove(g.x, g.z, 2.6, .55, o2); if (d > 2.4) continue; const a = wrap(atan2(-o2[0], -o2[1]) - aim); if (abs(a) < .9 && d + abs(a) * 2 < bs) { bs = d + abs(a) * 2; best = a; } } return best; }
}
