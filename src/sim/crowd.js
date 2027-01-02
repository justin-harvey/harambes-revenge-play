// 100 men as bodies: carries out what mind.js decides, keeps them out of each other's pockets, and hands limp ones to Ragdolls.
// rig: { variants: [{ joints }], matrices, row(i) } – rest joints in, bone matrices out. No graphics here.
import { B, NB } from './skeleton.js?v=8759b28';
import { Ragdolls, P } from './ragdoll.js?v=8759b28';
import { CLIPSETS, makeAlign, fkQuats, solve } from './manpose.js?v=8759b28';
import { clamp, lerp, damp, rnd, random, pick, wrap, qnlerp, qframe, qrot, smooth } from './math.js?v=8759b28';
import { makeNames } from './names.js?v=8759b28';
import { Mind, Mob, assignRoles, perceive, reflex, decide, willing, chooseSide, rushCall, bestDecoy, firstName, SAY } from './mind.js?v=8759b28';
import { MATCH, MEN, MOVES, DIFFICULTY, COOP, CROWDS, STREET, canTrample, strikeGap } from './rules.js?v=8759b28';
const { hypot, atan2, sin, cos, max, min, abs, PI } = Math;
const ATTACKING = new Set(['charge', 'flank', 'attack', 'rescue']);   // these hold an attack slot
// men who can drop what they are doing to help a mate, and captains still in a position to give orders
const FREE = new Set(['ring', 'back', 'flank', 'charge', 'muster', 'feint', 'attack']), COMMAND = new Set(['ring', 'rally', 'freeze', 'dodge', 'back', 'charge', 'attack', 'flank', 'rescue']);
// seats on the gorilla for climbers: bone, rest-space point, outward normal
const SEATS = [[B.chest, [.16,1.60,-.02], [.2,1,-.35]], [B.chest, [-.16,1.60,-.02], [-.2,1,-.35]], [B.spine, [0,1.44,-.34], [0,1,-.5]], [B.chest, [.48,1.38,.02], [1,.35,-.3]], [B.chest, [-.48,1.38,.02], [-1,.35,-.3]], [B.pelvis, [.14,1.20,-.66], [.2,.5,-1]], [B.pelvis, [-.14,1.20,-.66], [-.2,.5,-1]]];
const v3 = new Float32Array(3), w3 = new Float32Array(3), QT = new Float32Array(NB*4), E0 = new Float32Array(NB*3);

export class Crowd {
  // kind: a key of CROWDS in rules.js. The rig must be that kind's pack (assets/men or assets/penguins)
  // a level can give the men its own edges (bound(m), instead of the round arena), and a home that moves with the gorilla (the street)
  bound = null; home = false;
  constructor(rig, n = MATCH.men, kind = 'men') {
    this.kind = CROWDS[kind] ? kind : 'men'; this.K = CROWDS[this.kind]; this.clips = CLIPSETS[this.kind] || CLIPSETS.men;
    this.rig = rig; this.n = n; this.rag = new Ragdolls(n); this.Q = new Float32Array(n*NB*4); this.JP = new Float32Array(n*NB*3); this.E = new Float32Array(n*NB*3); this.RQ = new Float32Array(n*NB*4); this.men = [];
    this.align = rig.variants.map(m => makeAlign(m.joints)); this.grid = new Map(); this.reset();
  }
  // stage: a level from LEVELS in rules.js, or nothing for the clearing (everyone in a loose ring round the middle)
  reset(diff = DIFFICULTY.normal, stage = null) {
    this.stage = stage?.door && !stage.beasts || stage?.run ? stage : null;   // the pit's door is the lift: no keepers
    const K = this.K, nv = this.rig.variants.length, cap = K.captain >= 0 && K.captain < nv ? K.captain : -1, pool = [...Array(nv).keys()].filter(v => v !== cap);
    const names = makeNames(this.n, this.kind), roles = assignRoles(this.n); this.men = []; this.t = this.t0 = 0; this.launch = 0; this.strikeT = 0; this.left = this.n; this.climbers = 0; this.attacking = 0; this.mob = new Mob(diff); this.seat = Array(SEATS.length).fill(-1); this.E.fill(0);
    this.squads = []; this.heldSeen = null; this.tugT = 0; this.feints = 0; this.coop = { calls: 0, rescuers: 0, orders: 0, rushes: 0, rushMen: 0, leaderless: 0, decoys: 0, boosts: 0, boosted: 0, blows: 0, behind: 0 };
    for (let i = 0; i < this.n; i++) {
      const variant = cap >= 0 && roles[i] === 'captain' ? cap : pool[i % pool.length], a = i * 2.39996 + rnd(.3), r = 8.5 + Math.sqrt((i+.5)/this.n) * 7.5, J = this.rig.variants[variant].joints, scale = rnd(...K.scale);
      const m = { i, variant, scale, name: names[i], mind: new Mind(roles[i]), x: sin(a)*r, z: cos(a)*r, yaw: a + PI, vx: 0, vz: 0, state: 'ring', clip: 'idle', seed: random(), phase: rnd(6.28), act: 0, hp: MEN.toughness[roles[i]] * K.tough, timer: rnd(1, 5), ringR: rnd(...MEN.ring), ringA: rnd(-.25, .25), y: 0, up: 0, cx: 0, cy: 1, cz: 0, ph: J[0][1] * scale, last: 'punch', hidden: false, seatId: -1, hitT: 0, jaw: 0, sp: 0 };
      m.first = firstName(m.name); m.orderT = lerp(...COOP.captain.every, m.seed); this.men.push(m); this.rag.leave(i); this.rag.setup(i, J, scale, K.rag);
    }
    if (this.stage?.door) this.placeOn(this.stage);   // the street places its men itself (street.js)
  }
  alive(m) { return m.state !== 'ko'; }
  standing(m) { const s = m.state; return s !== 'ko' && s !== 'rag' && s !== 'held' && s !== 'climb'; }
  // knock a man over. Returns true if it KO'd him
  hit(m, vx, vy, vz, dmg, how, ev, spin = 0, pitch = 0) {
    if (pitch === 0) {
      if (how === 'punch' || how === 'club') pitch = rnd(5, 10);
      else if (how === 'slam') pitch = rnd(-9, 9);
      else if (how === 'trample') pitch = rnd(-9, -5);
      else if (how === 'throw' || how === 'bowl') pitch = rnd(5, 11);
      else if (how === 'shake') pitch = rnd(-8, 8);
    }
    const f = this.K.fly; vx *= f; vy *= f; vz *= f; ev.hit?.(m, how); if (m.state === 'ko') { this.rag.kick(m.i, vx, vy, vz, spin, pitch); return false; }
    if (m.seatId >= 0) { this.seat[m.seatId] = -1; m.seatId = -1; }
    if (this.rag.on[m.i]) this.rag.kick(m.i, vx, vy, vz, spin, pitch); else this.rag.enter(m.i, this.JP, m.i*NB, this.Q, (m.i*NB+B.head)*4, vx, vy, vz, spin, pitch);
    m.hp -= dmg; m.last = how; if (dmg > 0) { this.mob.learn(how, dmg / 2); this.witness(m, .05 * dmg); } m.state = 'rag'; m.ragT = 0; m.flying = hypot(vx, vz) > 5; m.bowled = 0; m.jaw = .9;
    if (m.hp <= 0) { m.state = 'ko'; this.left--; ev.ko(m, how); return true; } return false;
  }
  // everyone close enough to see a mate go down thinks about it; losing a captain is far worse
  witness(v, x) { const cap = v.mind.role === 'captain' ? 3 : 1, r = cap > 1 ? 9 : 5; for (const m of this.men) if (m !== v && this.standing(m) && hypot(m.x-v.x, m.z-v.z) < r) m.mind.shock(x * cap); }
  // the roar: everyone in range loses morale; only men with nerve stand their ground. Returns how many broke
  scare(x, z, { radius, fear, time }) { let n = 0; for (const m of this.men) { if (!this.standing(m)) continue; const d = hypot(m.x-x, m.z-z); if (d > radius || d < .01) continue; m.mind.shock(fear * (1 - .5 * d / radius)); if (m.mind.morale > .42 && random() < m.mind.nerve * .6) { this.set(m, 'freeze', .7, 'is holding his ground, badly'); continue; } n++; this.set(m, random() < .22 ? 'cower' : 'flee', time * rnd(.7, 1.3), 'has left the group chat'); m.fa = atan2(m.x-x, m.z-z) + rnd(-.5, .5); } return n; }
  set(m, state, timer, why) { if (m.seatId >= 0) { this.seat[m.seatId] = -1; m.seatId = -1; } m.sq = m.mate = m.boostFor = m.boost = null; m.ready = false; m.lift = 0; m.state = state; m.timer = timer; if (why) { m.mind.why = why; m.mind.want = state; } m.act = 0; }
  update(dt, g, ev, mode) {
    this.t += dt; const t = this.t; if (mode === 'play') this.direct(dt, g, ev);
    const standing = this.st ||= []; standing.length = 0; for (const m of this.men) if (this.standing(m)) standing.push(m);
    for (const m of standing) this.think(m, dt, t, g, ev, mode);
    // personal space, and the gorilla's
    const cells = this.grid, pr = min(.98, .75 + this.mob.spread * .1); cells.clear(); for (const m of standing) { const k = (Math.floor(m.x)+64)*256 + Math.floor(m.z)+64, c = cells.get(k); if (c) c.push(m); else cells.set(k, [m]); }
    for (const [k, c] of cells) for (const o of [0, 1, 255, 256, 257]) { const e = o ? cells.get(k+o) : c; if (!e) continue; for (let a = 0; a < c.length; a++) for (let b = o ? 0 : a+1; b < e.length; b++) { const p = c[a], q = e[b], dx = q.x-p.x, dz = q.z-p.z, d = hypot(dx, dz) + 1e-4; const R = p.state === 'ring' && q.state === 'ring' ? pr : .75; if (d < R) { const f = (R-d)/d*.25; p.x -= dx*f; p.z -= dz*f; q.x += dx*f; q.z += dz*f; } } }
    if (!g.air || g.y < 1) for (const m of standing) { if (m.state === 'jump') continue; const dx = m.x-g.x, dz = m.z-g.z, d = hypot(dx, dz) + 1e-4; if (d < 1.25) { const into = (g.vx*dx + g.vz*dz)/d; if (canTrample(g.running, g.speed, into)) { const f = g.speed*.85; this.hit(m, g.vx*.7 + dx/d*f*.5, rnd(3, 6), g.vz*.7 + dz/d*f*.5, MOVES.trample.dmg, 'trample', ev, rnd(-9, 9)); ev.trample(m); } else { m.x = g.x + dx/d*1.25; m.z = g.z + dz/d*1.25; } } }
    // ragdolls (with alive limb flailing for held/airborne men)
    const S = g.spheres(), rag = this.rag; this.acc = min((this.acc || 0) + dt, .05);
    while (this.acc >= 1/60) {
      this.acc -= 1/60;
      for (const m of this.men) {
        if (!rag.on[m.i]) continue;
        if (m.state === 'held' && !m.wasKo) rag.flail(m.i, t, 1);
        else if (m.state === 'rag' && m.cy > .65 && m.ragT < 1.2) rag.flail(m.i, t, 2);
      }
      rag.step(S);
    }
    for (const i of rag.live) { const m = this.men[i], o = i*39, p = rag.p; if (rag.maxHit[i] > 4) { ev.thud(m, rag.maxHit[i], p[o], p[o+2]); rag.maxHit[i] = 0; } else rag.maxHit[i] = 0;
      if (m.flying && m.state !== 'held') { rag.vel(i, v3); const s = hypot(v3[0], v3[2]); if (s < MOVES.throw.bowlMin) { m.flying = false; continue; } for (const q of standing) if (m.bowled < (m.thrown ? MOVES.throw.bowlMax : MOVES.bowl.max) && this.standing(q) && (q.x-p[o])**2 + (q.z-p[o+2])**2 < .8 && p[o+1] < 1.7) { if (this.hit(q, v3[0]*.75, rnd(2, 4), v3[2]*.75, m.thrown ? MOVES.throw.bowlDmg : MOVES.bowl.dmg, 'bowl', ev, rnd(-8, 8))) m.bowl = (m.bowl || 0) + 1; m.bowled++; ev.bowl(m, q); } } }
    for (const m of this.men) this.animate(m, dt, t, g, ev, mode);
  }
  // the director: counts who is committed, lets the mob rethink, and turns on the tap a little at a time
  direct(dt, g, ev) {
    let busy = 0, climbing = 0, up = 0, low = 0, feints = 0; const caps = this.caps ||= []; caps.length = 0;
    for (const m of this.men) { if (ATTACKING.has(m.state) && !m.climber) busy++; if (m.state === 'feint') feints++; if (m.state === 'climb' || m.state === 'jump' || m.climber && m.state === 'charge') climbing++; if (this.standing(m)) { up++; if (m.mind.morale < .3) low++; if (m.mind.role === 'captain') caps.push(m); } }
    this.attacking = busy; this.climbers = climbing; this.feints = feints; this.mob.shaken = up ? low / up : 0; this.launch -= dt; this.strikeT -= dt; const plan = this.mob.update(dt); if (plan) ev.plan(plan);
    this.cooperate(dt, g, ev);
  }
  // ---- Working together (stream C): rescues, captains' squads, decoys, boosts. Who and when is decided in mind.js
  cooperate(dt, g, ev) {
    const h = g.holding; this.tugT -= dt; if (h !== this.heldSeen) { this.heldSeen = h; if (h && !h.wasKo) this.alarm(h, g, ev); }
    for (const c of this.caps) if (c.state === 'ring' && !c.sq && (c.orderT -= dt) <= 0) c.orderT = this.muster(c, g, ev) ? lerp(...COOP.captain.every, random()) : COOP.captain.retry;
    for (const sq of this.squads) this.lead(sq, dt, g, ev); if (this.squads.some(q => q.done)) this.squads = this.squads.filter(q => !q.done);
  }
  // a grabbed man shouts, and the nearest mates who still have the nerve run in to pull him off
  alarm(h, g, ev) {
    const R = COOP.rescue, most = Math.ceil(R.max * this.mob.diff.wits), far = m => hypot(m.x - g.x, m.z - g.z), c = [], go = [];
    for (const m of this.men) if (m !== h && FREE.has(m.state) && !m.climber && far(m) < R.hear) c.push(m);
    c.sort((a, b) => far(a) - far(b)); for (const m of c) { if (go.length >= most) break; if (willing(m.mind, 'rescue')) go.push(m); }
    go.forEach((m, k) => { if (m.state === 'attack') { m.kind = 'tug'; m.mind.why = SAY.rescue(h.first); } else this.set(m, 'rescue', COOP.rescue.time, SAY.rescue(h.first)); m.mate = h; m.slot = k; });   // a man already swinging just grabs the arm instead
    if (!go.length) return; this.coop.calls++; this.coop.rescuers += go.length; ev.coop?.('rescuing', { mate: h, men: go }); ev.mind?.(go[0], 'rescue', go[0].mind.why);
  }
  // one pull on the gorilla's arm per this many seconds, from all the rescuers together
  tug() { if (this.tugT > 0) return false; this.tugT = COOP.rescue.gap; return true; }
  // a captain gathers the willing men near him and has them line up behind the gorilla, and sends someone in front as a decoy. True if he managed it
  muster(c, g, ev) {
    const C = COOP.captain; if (!willing(c.mind, 'squad')) return false;   // mustering holds no attack slot: the rush waits for room instead
    const most = Math.ceil(C.squad * this.mob.diff.wits) + 1, near = m => hypot(m.x - c.x, m.z - c.z), pool = this.men.filter(m => m !== c && m.state === 'ring' && near(m) < C.reach).sort((a, b) => near(a) - near(b)), men = [];
    for (const m of pool) { if (men.length >= most) break; if (willing(m.mind, 'squad')) men.push(m); } if (men.length < 2) return false;
    const side = chooseSide(g, men), sq = { cap: c, men, side, t: 0, done: false }; men.forEach((m, k) => { this.set(m, 'muster', C.wait + 3, SAY.squad()); m.sq = sq; m.slot = k; }); const decoy = this.askDecoy(null, g, ev);
    c.sq = sq; this.squads.push(sq); this.coop.orders++; c.mind.why = SAY.order(); ev.mind?.(c, 'order', c.mind.why); ev.coop?.('order', { man: c, men, decoy, side }); return true;
  }
  // every frame of a squad's life: lose the captain and it falls apart; otherwise wait for his call
  lead(sq, dt, g, ev) {
    const c = sq.cap; sq.t += dt; sq.men = sq.men.filter(m => m.state === 'muster' && m.sq === sq); if (!sq.men.length) return this.disband(sq);
    if (!COMMAND.has(c.state)) { const men = sq.men; for (const m of men) this.set(m, 'ring', 1, SAY.lost(c.first)); this.coop.leaderless++; ev.coop?.('leaderless', { man: c, men }); ev.mind?.(men[0], 'lost', men[0].mind.why); return this.disband(sq); }
    const room = this.mob.slots(this.t - (this.t0 || 0), this.left, this.attacking, this.climbers).attack > 0, why = room ? rushCall(sq.side, g, sq.men.filter(m => m.ready).length / sq.men.length, sq.t) : null;
    if (!why) { if (sq.t > COOP.captain.wait + 1) { for (const m of sq.men) this.set(m, 'ring', 1, 'got bored of waiting'); this.disband(sq); } return; }   // no room in the fight, and he ran out of patience
    const men = sq.men; for (const m of men) { this.set(m, 'charge', COOP.captain.charge, SAY.rush()); m.climber = false; } this.coop.rushes++; this.coop.rushMen += men.length;
    c.mind.why = why; ev.mind?.(c, 'order', why); ev.coop?.('rush', { man: c, men }); this.disband(sq);
  }
  disband(sq) { sq.done = true; if (sq.cap.sq === sq) sq.cap.sq = null; }
  // stand in front of him at this bearing and be a nuisance until the others are round the back
  feint(m, side, ev) { this.set(m, 'feint', COOP.decoy.time, SAY.decoy()); m.side = side; this.feints++; this.coop.decoys++; ev.coop?.('decoy', { man: m }); }
  // someone already in front is asked to keep the gorilla looking the wrong way: by a captain for his squad, or by a flanker (f) on his own.
  // The keenest show-off of the men in front takes it, if he is willing. Returns him
  askDecoy(f, g, ev) {
    if (this.feints >= COOP.decoy.max) return null; const D = COOP.decoy, front = [];
    for (const m of this.men) { if (m.state !== 'ring' || m === f) continue; const dx = m.x - g.x, dz = m.z - g.z; if (hypot(dx, dz) < D.ask && abs(wrap(atan2(dx, dz) - g.yaw)) < D.cone) front.push(m); }
    const best = bestDecoy(front); if (!best || !willing(best.mind, 'decoy')) return null; this.feint(best, atan2(best.x - g.x, best.z - g.z), ev);
    if (f) { f.mind.why = SAY.flank(best.first); ev.mind?.(f, 'flank', f.mind.why); } return best;
  }
  // a climber on his way in asks the two nearest willing men for a leg up
  askBoost(c, g, ev) {
    const B = COOP.boost, near = m => hypot(m.x - c.x, m.z - c.z), pool = this.men.filter(m => m !== c && m.state === 'ring' && near(m) < B.reach).sort((a, b) => near(a) - near(b)), two = [];
    for (const m of pool) { if (two.length >= 2) break; if (willing(m.mind, 'boost')) two.push(m); } if (two.length < 2) return;
    two.forEach((m, k) => { this.set(m, 'boost', B.time, SAY.lift(c.first)); m.boostFor = c; m.slot = k; }); c.boost = { a: two[0], b: two[1], t: 0 }; this.coop.boosts++; ev.coop?.('boosting', { man: c, by: two });
  }
  // where the step is: on the climber's line in, turned a little towards the gorilla's back, so the helpers come to him
  stepAt(c, g) { const at = atan2(c.x - g.x, c.z - g.z), a = at + clamp(wrap(g.yaw + PI - at), -.6, .6), r = COOP.boost.from; return [g.x + sin(a) * r, g.z + cos(a) * r, a]; }
  // one man may start one blow-landing moment at a time: this is what keeps being surrounded survivable
  strike() { if (this.strikeT > 0) return false; this.strikeT = strikeGap(this.left); return true; }
  ponder(m, dt, d, g, ev) {
    const M = m.mind, cap = this.caps?.some(c => c !== m && abs(c.x-m.x) < 6 && abs(c.z-m.z) < 6), p = perceive(m, g, this.left, this.climbers, cap); M.drift(dt, p);
    if (m.state === 'rally' || m.state === 'dodge' || m.state === 'back' || m.state === 'jump' || m.state === 'attack') return p;
    const re = reflex(m, p, this.mob, dt); if (re) { const [kind, why] = re; if (kind === 'freeze') { if (m.state !== 'flee' && m.state !== 'cower') this.set(m, 'freeze', .55, why); } else { const ax = m.x - p.lx, az = m.z - p.lz, a = atan2(ax, az); this.set(m, 'dodge', p.threat === 'slam' ? .7 : .42, why); m.fa = kind === 'sidestep' ? atan2(g.vx, g.vz) + (wrap(a - atan2(g.vx, g.vz)) > 0 ? 1.45 : -1.45) : a; ev.dodge?.(m, p.threat); } return p; }
    if (m.state !== 'ring') return p; M.next -= dt; if (M.next > 0) return p; M.next = rnd(.7, 1.3);
    const s = this.mob.slots(this.t - (this.t0 || 0), this.left, this.attacking, this.climbers); if (this.launch > 0) s.attack = 0;
    const c = decide(m, p, this.mob, s), was = M.want; M.want = c.act; M.why = c.why; if (c.act !== was) ev.mind?.(m, c.act, c.why); if (c.act === 'hold' || c.act === 'taunt') return p;
    if (c.act === 'flee' || c.act === 'cower') { this.set(m, c.act, rnd(1.5, 3)); m.fa = atan2(m.x-g.x, m.z-g.z) + rnd(-.5, .5); return p; }
    if (c.act === 'rally') { this.set(m, 'rally', 1.8); return p; }
    if (c.act === 'rescue' && g.holding && !g.holding.wasKo) { this.set(m, 'rescue', COOP.rescue.time, M.why); m.mate = g.holding; m.slot = random() * 4 | 0; return p; }
    this.launch = lerp(...MEN.commitGap, 1 - this.left / this.n) / this.mob.diff.pressure; m.climber = c.act === 'climb'; if (m.climber) this.climbers++; else this.attacking++; this.set(m, c.act === 'flank' ? 'flank' : 'charge', 7);
    if (m.climber) { if (random() < COOP.boost.chance) this.askBoost(m, g, ev); } else if (c.act === 'flank' && random() < COOP.decoy.lone) this.askDecoy(m, g, ev); return p;
  }
  go(m, tx, tz, sp, dt, face) { const dx = tx-m.x, dz = tz-m.z, d = hypot(dx, dz), s = min(sp * this.K.pace, d*3); m.vx = damp(m.vx, d > .05 ? dx/d*s : 0, 7, dt); m.vz = damp(m.vz, d > .05 ? dz/d*s : 0, 7, dt); m.x += m.vx*dt; m.z += m.vz*dt; const v = hypot(m.vx, m.vz), ty = face ?? (v > .4 ? atan2(m.vx, m.vz) : m.yaw); m.yaw += wrap(ty-m.yaw) * min(1, 9*dt); m.sp = v; m.phase += v * dt * (v > 2.6 ? 3.1 : 4.2) * this.K.stride; return d; }
  // a level with a door: the crowd starts in a box between him and it, and the keepers take posts in an arc in front of it
  placeOn(S) { const D = S.door, k = min(S.keepers, this.n), step = this.n / max(1, k);
    for (const m of this.men) { m.x = rnd(...S.spawn.x); m.z = rnd(...S.spawn.z); m.post = null; }
    for (let j = 0; j < k; j++) { const m = this.men[Math.floor(j * step)], a = PI + (j / max(1, k - 1) - .5) * 2.4 + rnd(-.1, .1), r = rnd(...S.keepAt);
      m.post = { x: D.x + sin(a) * r, z: D.z + cos(a) * r }; m.x = m.post.x; m.z = m.post.z; }
    for (const m of this.men) m.yaw = atan2(-m.x, -15 - m.z); }
  // keepers hold the door until he comes close to it
  guarding(m, g) { const S = this.stage; return !!(S && m.post && (S.run ? m.post.z - g.z > STREET.wake : hypot(g.x - S.door.x, g.z - S.door.z) > S.keepWake)); }
  // how many are standing in the doorway
  inDoorway() { const S = this.stage; if (!S?.door) return 0; let n = 0; for (const m of this.men) if (this.standing(m) && hypot(m.x - S.door.x, m.z - S.door.z) < S.door.clear) n++; return n; }
  think(m, dt, t, g, ev, mode) {
    const dx = g.x-m.x, dz = g.z-m.z, d = hypot(dx, dz) + 1e-4, face = atan2(dx, dz), M = m.mind; m.timer -= dt; m.jaw = max(0, m.jaw-dt);
    if (mode === 'lost') { this.go(m, m.x, m.z, 0, dt, face); m.clip = 'cheer'; return; }
    const keep = this.guarding(m, g);
    if (mode === 'play' && !keep) this.ponder(m, dt, d, g, ev);
    if (m.state === 'ring' && keep) { this.go(m, m.post.x, m.post.z, 2.3, dt, face); m.clip = m.sp > .5 ? 'walk' : m.seed < .5 ? 'guard' : 'idle'; }
    else if (m.state === 'ring') { // hold the circle: shaken men stand further back, and plans can spread everyone out
      const a = atan2(-dx, -dz) + m.ringA*.15 + sin(t*.2+m.seed*50)*.05, r = min(17, m.ringR + this.mob.spread * (.4 + m.seed) + (1 - M.morale) * 2 - 1), close = d < 4; this.go(m, g.x + sin(a)*r, g.z + cos(a)*r, close ? 4.6 : 2.3, dt, close ? undefined : face);
      m.clip = m.sp > 3 ? 'run' : m.sp > .5 ? 'walk' : mode !== 'play' ? (m.seed < .5 ? 'idle' : 'guard') : M.want === 'taunt' ? 'taunt' : M.morale > .5 ? 'guard' : 'idle';
      if (d < MEN.crowded && mode === 'play' && M.morale > .3) { m.climber = false; this.set(m, 'charge', 2, 'had no choice'); } }
    else if (m.state === 'flank') { // circle at arm's length until his back is turned, then go in
      const a = atan2(-dx, -dz), back = wrap(g.yaw + PI - a); if (abs(back) < .8) { this.set(m, 'charge', 5); m.clip = 'run'; } else { const n = a + clamp(back, -.7, .7), r = 4.2; this.go(m, g.x + sin(n)*r, g.z + cos(n)*r, 4.6, dt); m.clip = m.sp > 1 ? 'run' : 'guard'; if (m.timer < 2.5) { m.state = 'charge'; m.timer = 4; } } }
    else if (m.state === 'charge') { const b = m.boost, a = m.climber ? g.yaw + PI + m.ringA : atan2(-dx, -dz), [tx, tz] = b ? this.stepAt(m, g) : [g.x + sin(a)*1.45, g.z + cos(a)*1.45]; const to = this.go(m, tx, tz, (MEN.charge[0] + M.nerve * MEN.charge[1]) * this.K.rush / this.K.pace, dt); m.clip = m.sp > 1 ? this.K.charge : 'guard'; m.jaw = .4;
      if (b && ((b.t += dt) > COOP.boost.time || b.a.state !== 'boost' || b.b.state !== 'boost' || b.a.boostFor !== m || b.b.boostFor !== m)) m.boost = null;   // the step fell through: climb the usual way
      if (M.morale < .12 && this.left > MEN.lastStand) { this.set(m, 'flee', 2, 'thought better of it'); m.fa = face + PI; }
      else if (m.boost && to < COOP.boost.ready + .2 && b.a.ready && b.b.ready && d < COOP.boost.launch && g.y < .5 && !g.air && g.act !== 'shake') { // up he goes, from further out, onto the high seats
        const s = COOP.boost.seats.filter(i => this.seat[i] < 0); if (s.length) { m.seatId = s[0]; this.seat[m.seatId] = m.i; m.state = 'jump'; m.act = 0; m.from = [m.x, m.z]; m.climber = false; m.boosted = true; m.boost = null; b.a.lift = b.b.lift = COOP.boost.lift; this.coop.boosted++; M.why = SAY.boosted(b.a.first, b.b.first); ev.mind?.(m, 'boost', M.why); ev.coop?.('boost', { man: m, by: [b.a, b.b] }); } else { m.climber = false; m.boost = null; } }
      else if (m.boost) { /* waiting at the step for his mates */ }
      else if (m.climber && d < 2.9 && g.y < .5) { const s = this.seat.map((x, i) => x < 0 ? i : -1).filter(x => x >= 0); if (s.length) { m.seatId = pick(s); this.seat[m.seatId] = m.i; m.state = 'jump'; m.act = 0; m.from = [m.x, m.z]; m.climber = false; m.boosted = false; } else m.climber = false; }
      else if (d < MEN.swingAt * this.K.reach && !m.climber && g.y < .8) { m.state = 'attack'; m.act = 0; m.kind = random() < .28 ? 'kick' : 'punch'; m.landed = false; m.combo = 1 + (random()*3|0); }
      else if (m.timer < 0) { m.climber = false; this.set(m, 'ring', 2); } }
    else if (m.state === 'attack') { const tug = m.kind === 'tug', mate = tug && m.mate && g.holding === m.mate; if (m.landed || d < 1.5) this.go(m, m.x, m.z, 0, dt, face); else this.go(m, g.x, g.z, MEN.lunge, dt, face); m.clip = tug ? 'punch' : m.kind; m.act += dt / (m.kind === 'kick' ? .75 : tug ? COOP.rescue.swing : .58);
      if (m.act > (tug ? COOP.rescue.at : .55) && !m.landed) { m.landed = true; if (d < MEN.reach * this.K.reach && g.y < 1 && (tug ? mate && this.tug() : this.strike())) { if (!tug) { this.coop.blows++; if (abs(wrap(atan2(-dx, -dz) - g.yaw)) > PI / 2) this.coop.behind++; } ev.hurt(m, m.kind); } }
      if (m.act >= 1) { m.act = 0; m.landed = false; if (tug && !mate) { const saved = m.mate && !m.mate.thrown && m.mate.state !== 'ko'; this.set(m, saved ? 'back' : 'charge', saved ? 1.2 : 3, saved ? SAY.saved() : undefined); if (saved) M.cheer(COOP.rescue.cheer); } else if (tug) { if (d > MEN.reach * this.K.reach) m.state = 'rescue'; } else if (--m.combo <= 0 || d > MEN.reach * this.K.reach) { m.state = random() < .5 ? 'back' : 'charge'; m.timer = m.state === 'back' ? rnd(.8, 1.6) : 5; } } }
    else if (m.state === 'rescue') { const h = m.mate; // run in and pull on his arm until he lets go
      if (!h || g.holding !== h) { const saved = h && !h.thrown && h.state !== 'ko'; this.set(m, saved ? 'back' : 'charge', saved ? 1.2 : 3, saved ? SAY.saved() : undefined); if (saved) M.cheer(COOP.rescue.cheer); }
      else { const k = COOP.rescue.close; this.go(m, g.x - dx/d*k, g.z - dz/d*k, COOP.rescue.speed * this.K.rush / this.K.pace, dt); m.clip = m.sp > 1 ? this.K.charge : 'guard'; m.jaw = .6;   /* straight in: there is no time to be clever */
        if (d < MEN.swingAt * this.K.reach && g.y < .8) { m.state = 'attack'; m.act = 0; m.kind = 'tug'; m.landed = false; } else if (m.timer < 0) this.set(m, 'ring', 1); } }
    else if (m.state === 'muster') { const sq = m.sq; // line up behind the gorilla where the captain said, and wait for "now"
      if (!sq || sq.done || m.timer < 0) this.set(m, 'ring', 1); else if (d < MEN.crowded) { m.climber = false; this.set(m, 'charge', 2, 'had no choice'); } else { const C = COOP.captain, a = sq.side + (m.slot - (sq.men.length - 1) / 2) * C.apart, r = C.muster; m.ready = this.go(m, g.x + sin(a)*r, g.z + cos(a)*r, C.walk, dt, m.sp > 1.5 ? undefined : face) < COOP.captain.spot; m.clip = m.sp > 3 ? 'run' : m.sp > .5 ? 'walk' : 'guard'; } }
    else if (m.state === 'feint') { const D = COOP.decoy, r = D.dist - D.step * max(0, sin(t * D.rate * 2 * PI + m.seed * 20)); // in front of him, stepping in and out, shouting
      this.go(m, g.x + sin(m.side)*r, g.z + cos(m.side)*r, D.speed, dt, face); m.clip = m.sp > 1.5 ? 'walk' : 'taunt'; m.jaw = .5; if (m.timer < 0) { if (M.morale > D.bold) { m.climber = false; this.set(m, 'charge', 3, 'got carried away'); } else this.set(m, 'back', 1); } }
    else if (m.state === 'boost') { const c = m.boostFor; // make a step with his hands where the climber is heading, then heave
      if (m.lift > 0) { this.go(m, m.x, m.z, 0, dt, face); m.clip = 'cheer'; m.jaw = .5; if ((m.lift -= dt) <= 0) this.set(m, 'back', 1); }
      else if (!c || !c.boost || c.state !== 'charge' || c.boost.a !== m && c.boost.b !== m || m.timer < 0) this.set(m, 'ring', 1);
      else { const B = COOP.boost, [x, z, a] = this.stepAt(c, g), k = m.slot ? B.apart : -B.apart; m.ready = this.go(m, x + cos(a)*k, z - sin(a)*k, B.speed, dt, m.sp > 1.5 ? undefined : face) < B.ready; m.clip = m.sp > 3 ? 'run' : m.sp > .5 ? 'walk' : 'guard'; } }
    else if (m.state === 'freeze') { this.go(m, m.x, m.z, 0, dt, face); m.clip = 'idle'; m.jaw = .5; if (m.timer < 0) this.set(m, 'ring', 1); }
    else if (m.state === 'dodge') { this.go(m, m.x + sin(m.fa)*4, m.z + cos(m.fa)*4, 6.2, dt); m.clip = 'run'; if (m.timer < 0) this.set(m, 'ring', 1); }
    else if (m.state === 'rally') { this.go(m, m.x, m.z, 0, dt, face); m.clip = 'cheer'; m.jaw = .5; for (const q of this.men) if (q !== m && abs(q.x-m.x) < 7 && abs(q.z-m.z) < 7) q.mind.cheer(.22 * dt); if (m.timer < 0) { this.set(m, 'ring', 1); M.next = rnd(4, 7); ev.rally?.(m); } }
    else if (m.state === 'back') { this.go(m, m.x - dx/d*3, m.z - dz/d*3, 2.8, dt, face); m.clip = 'walk'; if (m.timer < 0) { m.state = 'ring'; m.timer = 1; } }
    else if (m.state === 'flee') { m.fa += sin(t*3+m.seed*40)*dt*1.5; let tx = m.x + sin(m.fa)*6, tz = m.z + cos(m.fa)*6; if (this.home ? hypot(tx - g.x, tz - g.z) > 18 : hypot(tx, tz) > 18) { m.fa += dt*4*(m.seed > .5 ? 1 : -1); } this.go(m, tx, tz, 6.4, dt); m.clip = 'flee'; if (m.timer < 0) { m.state = 'ring'; m.timer = 2; } }
    else if (m.state === 'cower') { this.go(m, m.x, m.z, 0, dt, face + 2.6); m.clip = 'cower'; if (m.timer < 0) { m.state = 'flee'; m.timer = 1.6; m.fa = face + PI; } }
    else if (m.state === 'jump') { m.act += dt/(m.boosted ? COOP.boost.jump : .42); m.clip = 'jump'; if (m.act >= 1) { m.state = 'climb'; m.clip = 'climb'; ev.climb(m); } if (g.air || g.act === 'shake') this.set(m, 'back', 1); }
    if (this.bound) this.bound(m); else { const r = hypot(m.x, m.z), A = MATCH.menArena; if (r > A) { m.x *= A/r; m.z *= A/r; } }
  }
  seatPose(m, g, out) { const [b, p, n] = SEATS[m.seatId], l = hypot(...n), h = .24 / 1.3; g.point(b, p[0]+n[0]/l*h, p[1]+n[1]/l*h, p[2]+n[2]/l*h, out); qrot(w3, 0, g.Wq, b*4, n[0]/l, n[1]/l, n[2]/l); const ux = 0, q = QT; // front of the man faces -normal; his up leans to the gorilla's head
    qrot(v3, 0, g.Wq, b*4, 0, .75, .65); let zx = -w3[0], zy = -w3[1], zz = -w3[2]; const d = v3[0]*zx+v3[1]*zy+v3[2]*zz; let yx = v3[0]-zx*d, yy = v3[1]-zy*d, yz = v3[2]-zz*d; const k = 1/hypot(yx, yy, yz); yx *= k; yy *= k; yz *= k; qframe(q, 0, yx, yy, yz, yy*zz-yz*zy, yz*zx-yx*zz, yx*zy-yy*zx); return q; }
  animate(m, dt, t, g, ev, mode) {
    const i = m.i, qo = i*NB*4, rest = this.rig.variants[m.variant].joints, al = this.align[m.variant], M = this.rig.matrices, mo = this.rig.row(i), E = this.E, eo = i*NB*3; let px = m.x, py = m.ph, pz = m.z;
    if (this.rag.on[i]) {
      if (this.rag.asleep(i) && m.state === 'ko' && m.settled) { return; }
      this.rag.toPose(i, this.Q, qo, v3); px = v3[0]; py = v3[1]; pz = v3[2]; m.x = px; m.z = pz; if (m.jaw > 0 && m.state !== 'ko' || m.flying) { const a = -.28, j = (i*NB+B.jaw)*4; QT[0] = -a; QT[1] = QT[2] = 0; QT[3] = Math.sqrt(1-a*a); const h = (i*NB+B.head)*4, Q = this.Q; const ax = Q[h], ay = Q[h+1], az = Q[h+2], aw = Q[h+3]; Q[j] = ax*QT[3]+aw*QT[0]; Q[j+1] = ay*QT[3]+az*QT[0]; Q[j+2] = az*QT[3]-ay*QT[0]; Q[j+3] = aw*QT[3]-ax*QT[0]; }
      m.settled = this.rag.asleep(i); if (m.state === 'rag') { m.ragT += dt; if ((m.ragT > .9 && this.rag.speed(i) < .7 && py < .5) || m.ragT > 6) { m.state = 'up'; m.up = 0; this.RQ.set(this.Q.subarray(qo, qo+NB*4), qo); m.rp = [px, py, pz]; qrot(v3, 0, this.Q, qo, 0, 1, 0); m.yaw = atan2(v3[0], v3[2]); this.rag.leave(i); E.fill(0, eo, eo+NB*3); m.thrown = false; } }
    } else if (m.state === 'climb') { const r = m.hitT = max(0, m.hitT - dt); E0.fill(0); this.clips.climb(E0, t, m); for (let k = 0; k < NB*3; k++) E[eo+k] = damp(E[eo+k], E0[k], 12, dt); fkQuats(E, eo, this.Q, qo, 0); const q = this.seatPose(m, g, w3.length ? (this._o ||= new Float32Array(3)) : 0); this.rebase(qo, q); px = this._o[0]; py = this._o[1]; pz = this._o[2]; m.x = px; m.z = pz; if (r <= 0 && mode === 'play') { m.hitT = rnd(...MEN.climberGap); ev.hurt(m, 'climber'); } }
    else {
      E0.fill(0); let st = m.state === 'up' ? 'guard' : m.clip; this.clips[st](E0, t, m); if (m.jaw > 0) E0[B.jaw*3] = max(E0[B.jaw*3], .35); const k = m.state === 'attack' ? 28 : 13; for (let b = 0; b < NB*3; b++) E[eo+b] = damp(E[eo+b], E0[b], k, dt);
      fkQuats(E, eo, this.Q, qo, m.yaw); if (m.state === 'jump') { const u = clamp(m.act, 0, 1); const o = this._o ||= new Float32Array(3); this.seatPose(m, g, o); px = lerp(m.from[0], o[0], u); pz = lerp(m.from[1], o[2], u); py = lerp(m.ph, o[1], u) + sin(u*PI)*(m.boosted ? COOP.boost.arc : .5); m.x = px; m.z = pz; }
      else { // plant the lowest foot on the ground
        solve(this.Q, qo, rest, al, m.scale, 0, 0, 0, this.JP, i*NB, null, 0); const j = i*NB*3, J = this.JP, low = min(J[j+B.footL*3+1], J[j+B.footR*3+1]); py = -low + rest[B.footL][1]*m.scale;
        if (this.K.belly) { let b = 1e9; for (const k of [B.pelvis, B.spine, B.chest, B.neck, B.head]) b = min(b, J[j+k*3+1]); py = max(py, -b + this.K.belly * rest[B.head][1] * m.scale); }   // a penguin's belly never goes through the ground either
        if (m.clip === 'run' || m.clip === 'flee') py += Math.abs(cos(m.phase))*.05*(m.sp > 2); }
      if (m.state === 'up') { m.up += dt/.95; const u = smooth(0, 1, m.up), d = NB*4; for (let b = 0; b < d; b += 4) qnlerp(this.Q, qo+b, this.RQ, qo+b, this.Q, qo+b, u); px = lerp(m.rp[0], m.x, u); py = lerp(m.rp[1], py, u); pz = lerp(m.rp[2], m.z, u); if (m.up >= 1) { m.state = m.mind.morale < .3 || random() < .2 ? 'flee' : 'ring'; m.fa = rnd(6); m.timer = 2; } }
    }
    m.cx = px; m.cy = py; m.cz = pz; solve(this.Q, qo, rest, al, m.scale, px, py, pz, this.JP, i*NB, M, mo);
  }
  rebase(qo, q) { const Q = this.Q; for (let b = 0; b < NB; b++) { const o = qo+b*4, bx = Q[o], by = Q[o+1], bz = Q[o+2], bw = Q[o+3], ax = q[0], ay = q[1], az = q[2], aw = q[3]; Q[o] = ax*bw+aw*bx+ay*bz-az*by; Q[o+1] = ay*bw+aw*by+az*bx-ax*bz; Q[o+2] = az*bw+aw*bz+ax*by-ay*bx; Q[o+3] = aw*bw-ax*bx-ay*by-az*bz; } }
  // the gorilla grabs the best man in front: returns him
  grab(g, aim) { let best = null, bs = 1e9; const fx = sin(aim), fz = cos(aim); for (const m of this.men) { if (m.state === 'climb' || m.state === 'jump' || m.state === 'held') continue; const dx = m.x-g.x, dz = m.z-g.z, d = hypot(dx, dz), f = (dx*fx+dz*fz)/(d+1e-4); if (d > MOVES.grab.reach || f < MOVES.grab.cone) continue; const s = d - f*1.5 + (m.state === 'ko' ? 2.5 : 0); if (s < bs) { bs = s; best = m; } } if (best) { const m = best, i = m.i; if (!this.rag.on[i]) this.rag.enter(i, this.JP, i*NB, this.Q, (i*NB+B.head)*4, 0, 0, 0); m.wasKo = m.state === 'ko'; if (!m.wasKo) this.witness(m, .04); m.state = 'held'; m.jaw = 9; m.settled = false; this.rag.sleep[i] = 0; this.rag.pin[i] = random() < .6 ? P.anR : P.shL; } return best; }
  // the nearest point of man m's body (below top) to x, z: returns the distance and writes that point's ground velocity into out
  blade(m, x, z, top, out) { const r = this.rag, o = m.i*39; let best = 1e9, k = -1; for (let a = 0; a < 13; a++) { const j = o + a*3; if (r.p[j+1] > top) continue; const d = (r.p[j]-x)**2 + (r.p[j+2]-z)**2; if (d < best) { best = d; k = j; } } if (k < 0) return 1e9; out[0] = (r.p[k] - r.q[k]) * 60; out[1] = (r.p[k+2] - r.q[k+2]) * 60; return Math.sqrt(best); }
  holdAt(m, p) { const o = m.i*3, r = this.rag; r.pinPos[o] = p[0]; r.pinPos[o+1] = p[1]; r.pinPos[o+2] = p[2]; r.sleep[m.i] = 0; }
  release(m, vx, vy, vz, ev) { const r = this.rag; r.pin[m.i] = -1; m.state = m.wasKo ? 'ko' : 'rag'; m.ragT = 0; m.thrown = true; m.bowl = m.bowled = 0; if (m.wasKo) { r.kick(m.i, vx, vy, vz, rnd(-10, 10)); m.flying = true; } else { this.hit(m, vx, vy, vz, MOVES.throw.dmg, 'throw', ev, rnd(-10, 10)); m.flying = true; } }
  // his mates got him back: dropped, shaken, otherwise fine
  drop(m) { const r = this.rag; r.pin[m.i] = -1; r.kick(m.i, rnd(-2, 2), 1, rnd(-2, 2), 2); m.state = m.wasKo ? 'ko' : 'rag'; m.ragT = 0; m.flying = m.thrown = false; m.jaw = .5; }
}
