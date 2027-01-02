// The player. Trunk is forward kinematics, all four limbs are two-bone IK, so knuckles and feet really plant
// while walking, and every attack is just a path for a fist.
import { B, NB, PARENT } from './skeleton.js?v=8759b28';
import { clamp, lerp, damp, smooth, wrap, qeuler, qmul, qrot, qframe, qnlerp, skinMat } from './math.js?v=8759b28';
import { GORILLA, GAIT, MATCH, moveSpeed } from './rules.js?v=8759b28';
export const GS = 1.3;
const { sin, cos, PI, abs, max, min, hypot, atan2 } = Math, TAU = PI * 2;
const t4 = new Float32Array(4), u4 = new Float32Array(4), w4 = new Float32Array(4), v3 = new Float32Array(3), t3 = new Float32Array(3), yq = new Float32Array(4);
const ease = u => u * u * (3 - 2 * u), seg = (u, a, b) => clamp((u - a) / (b - a), 0, 1);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// piecewise path [[time, point], ...]
const path = (u, k) => { for (let i = 1; i < k.length; i++) if (u <= k[i][0]) return mix3(k[i-1][1], k[i][1], ease(seg(u, k[i-1][0], k[i][0]))); return k[k.length-1][1]; };
const mir = (p, s) => [p[0] * s, p[1], p[2]];
// The gait: see GAIT in rules.js. Walking is the art team's lateral-sequence knuckle-walk; running blends into a transverse gallop.
const { walkOff: WALK_OFF, gallopOff: GALLOP_OFF, flight: FLIGHT, reach: REACH, back: BACK } = GAIT;
// the back's solve: BACK.rig says how [hips, withers, hump, head] move per unit of each of these; its inverse turns wanted lifts into them
const BACK_KEYS = ['py', 'pp', 'sp', 'cp'], BACK_INV = (() => { const n = 4, A = [0, 1, 2, 3].map(r => [...BACK_KEYS.map(k => BACK.rig[k][r]), ...[0, 1, 2, 3].map(c => +(c === r))]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; const d = A[c][c]; for (let k = 0; k < 2 * n; k++) A[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let k = 0; k < 2 * n; k++) A[r][k] -= f * A[c][k]; } }
  return A.map(r => r.slice(n)); })();
export const DUR = { punch: .52, club: .60, grab: .42, grabCar: .72, throw: .55, throwCar: .62, leap: 9, land: .55, shake: .85, roar: 1.9, eat: .9 };

export class Gorilla {
  // rig: { joints, matrices } – rest joints in, 18 3x4 bone matrices out
  constructor(rig) {
    this.rig = rig; this.rest = rig.joints; this.Q = new Float32Array(NB*4); this.P = new Float32Array(NB*3); this.W = new Float32Array(NB*3); this.Wq = new Float32Array(NB*4); this.Wp = new Float32Array(NB*3);
    this.T = { px: 0, py: 0, pz: 0, pp: 0, pw: 0, pr: 0, sp: 0, sy: 0, cp: 0, cy: 0, cr: 0, np: 0, hp: 0, hy: 0, jaw: 0 }; this.cur = { ...this.T };
    const d = (a, b) => hypot(...[0, 1, 2].map(k => this.rest[a][k] - this.rest[b][k])); this.arm = [d(B.uarmL, B.farmL), d(B.farmL, B.handL)]; this.leg = [d(B.thighL, B.shinL), d(B.shinL, B.footL)];
    this.handHome = this.rest[B.handL].slice(); this.footHome = this.rest[B.footL].slice();
    this.lim = [this.handHome.slice(), mir(this.handHome, -1), this.footHome.slice(), mir(this.footHome, -1)]; this.fol = [0, 0]; this.hpitch = [0, 0]; this.fpitch = [0, 0]; this.shLoad = [0, 0]; this.gait = null; this.reset();
  }
  reset() { this.hpitch = [0, 0]; this.fpitch = [0, 0]; this.shLoad = [0, 0]; this.gait = null; Object.assign(this, { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, phase: 0, hp: GORILLA.hp, stam: GORILLA.stamina, act: null, at: 0, side: 1, holding: null, holdingCar: null, carAim: 0, speed: 0, air: false, hurt: 0, roarCd: 0, shakeCd: 0, dead: false, t: 0, load: 0, hitSet: new Set(), grip: 1, lookYaw: 0, running: false, tired: false, deadT: 0, aimed: 0, run: null, drag: 0 }); }
  // a level can give him its own edges (bound(g), instead of the round arena), its own floor (floorAt(x, z), instead of flat ground at 0),
  // and a run: { pace, side, roof } (always forward down +z at pace, steering across at side: the street)
  bound = null; floorAt = null;
  start(name) { this.act = name; this.at = 0; this.hitSet.clear(); this.fired = false; }
  busy() { return this.act && !(this.act === 'punch' && this.at > .38) && !(this.act === 'grab' && this.at > .34) && !(this.act === 'land' && this.at > .28); }

  // input: {mx, mz (world dir), run, aim (yaw)}; ev receives callbacks at impact frames
  update(dt, input, ev) {
    this.t += dt; this.hurt = max(0, this.hurt - dt * 4); this.roarCd = max(0, this.roarCd - dt); this.shakeCd = max(0, this.shakeCd - dt); if (this.act) this.at += dt;
    const a = this.act, rooted = this.dead || a === 'roar' || a === 'shake' || a === 'land' || a === 'eat'; let mx = input.mx, mz = input.mz; const want = this.run ? 1 : hypot(mx, mz);
    const run = input.run && want > .1 && this.stam > 0 && !rooted && !this.tired; this.stam = clamp(this.stam + (run ? -GORILLA.sprintCost : GORILLA.staminaRegen) * dt, 0, GORILLA.stamina); if (this.stam <= 0) this.tired = true; if (this.stam > GORILLA.recoverAt) this.tired = false; this.running = run;
    const top = moveSpeed(run, this.load, a, !!this.holdingCar), U = this.run;
    // on a run he always goes forward: the stick only steers. Climbers and swings slow him as they slow a walk; men in the way (drag) only slow a cruise
    if (U && !this.dead) { const f = top / (run ? GORILLA.run : GORILLA.walk), up = this.y > .5 && !this.air ? U.roof : 1; mx = rooted ? 0 : clamp(mx, -1, 1) * U.side * f / top; mz = rooted ? 0 : (run ? GORILLA.run : U.pace * (1 - this.drag)) * f * up / top; }
    if (!this.air) { const k = (rooted ? 9 : 7) * this.grip, tx = rooted ? 0 : mx * top, tz = rooted ? 0 : mz * top; this.vx = damp(this.vx, tx, k, dt); this.vz = damp(this.vz, tz, k, dt); }
    else { this.vy -= 21 * dt; this.y += this.vy * dt; const fl = this.floorAt ? this.floorAt(this.x, this.z) : 0; if (this.y <= fl) { this.y = fl; this.air = false; this.vx *= .2; this.vz *= .2; if (U) this.vz = max(this.vz, U.pace * .5); this.start('land'); ev.slam(); } }
    this.x += this.vx * dt; this.z += this.vz * dt; if (this.bound) this.bound(this); else { const R = hypot(this.x, this.z), LIM = MATCH.arena; if (R > LIM) { this.x *= LIM / R; this.z *= LIM / R; } }
    if (this.floorAt && !this.air) { const fl = this.floorAt(this.x, this.z); if (fl < this.y - .05) { this.air = true; this.vy = 0; } else if (fl > this.y) this.y = fl; }   // off the end of a roof, or a step up
    this.speed = hypot(this.vx, this.vz); const attacking = a === 'punch' || a === 'club' || a === 'grab' || a === 'throw' || a === 'grabCar' || a === 'throwCar';
    if (!this.dead && !this.air) { const ty = a === 'grabCar' ? (this.at / DUR.grabCar < .35 ? this.carAim : input.aim) : attacking || (this.holding || this.holdingCar) && want < .1 ? input.aim : want > .1 && !rooted ? atan2(mx, mz) : a === 'roar' ? this.yaw : this.yaw; this.turn = wrap(ty - this.yaw); this.yaw += clamp(this.turn * (attacking ? 16 : 8) * dt, -7 * dt * (attacking ? 2 : 1), 7 * dt * (attacking ? 2 : 1)); }
    this.lookYaw = clamp(wrap(input.aim - this.yaw), -1, 1);
    this.pose(dt, ev); if (a && this.act === a && this.at >= DUR[a]) this.act = null; this.solve(dt);
  }
  pose(dt, ev) {
    const T = this.T, sp = this.speed / GS, amp = smooth(.15, .9, sp), gallop = smooth(4.2, 5.6, sp);
    const duty = lerp(.60, .34, gallop), targetStride = lerp(.54, .78, smooth(1.2, 5.5, sp)), per = clamp(targetStride / max(sp * duty, .65), .30, .90);
    const prev = this.phase; this.phase = (this.phase + dt / per) % 1; const f = this.phase, ph = f * TAU, idle = 1 - amp;
    for (const k in T) T[k] = 0;
    // living idle breathing & subtle weight shift
    const br = sin(this.t * 1.95) - .22 * sin(this.t * 3.9);
    T.cp = br * .024; T.sp = br * .012; T.py = -.008 + br * .010; T.jaw = (.02 + .025 * max(0, br)) * idle;
    const sw = sin(this.t * .55) * idle;
    T.px += sw * .028; T.pr += sw * .032; T.cy -= sw * .035;
    T.hy = this.lookYaw * .65 * (1 - gallop * .55); T.cy += this.lookYaw * lerp(.06, .14, amp);
    // athletic crouch, walk swagger & gallop spine wave
    T.py -= amp * lerp(.035, .065, gallop);
    T.px += amp * (1 - gallop) * .042 * sin(ph);
    T.pr += amp * (1 - gallop) * .065 * sin(ph);
    T.cr -= amp * (1 - gallop) * .045 * sin(ph);
    T.cy -= amp * (1 - gallop) * .11 * sin(ph);
    // gallop, a rocking horse: the feet push from behind his middle, tipping him nose-down until the hands land (most at .42 of the cycle);
    // the hands push from in front, tipping him back nose-up into the flight, where his front is high and all four gather under him.
    // He is lowest at the middle of each support and highest in the flight
    const bScale = this.holdingCar && !this.dead ? .25 : 1;
    const gf = (f - FLIGHT + 1) % 1, gk = amp * gallop * bScale, wk = amp * (1 - gallop) * bScale;
    T.py += gk * BACK.heave * (cos(gf * TAU) + .55 * cos(gf * 2 * TAU));
    // the back (GAIT.back): the hips, the withers and the middle of the back each have their own lift, from the limbs under them, and the
    // pelvis height, pelvis pitch and spine pitch are solved to give all three. The back bends between his hips and his shoulders
    const tw = 1 - WALK_OFF[0] + duty / 2, th = 1 - WALK_OFF[2] + duty / 2, [W0, W1, W2] = BACK.walk, [G0, G1, G2] = BACK.gallop, [a0, a1, a2] = BACK.at;
    const hip = wk * W0 * cos(2 * TAU * (f - th)) + gk * G0 * cos(TAU * (f - a0)), wit = wk * W1 * cos(2 * TAU * (f - tw)) + gk * G1 * cos(TAU * (f - a1));
    const hump = wk * W2 * cos(2 * TAU * (f - th)) + gk * G2 * cos(TAU * (f - a2)), want = [hip, wit, hump, wit * BACK.head];
    for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += BACK_INV[r][k] * want[k]; T[BACK_KEYS[r]] += v; }
    T.pz += gk * .03 * sin((f - .2) * TAU);
    T.pr += gk * .025 * sin((f - .05) * TAU);         // a little roll onto the leading side
    T.hp += .05 - (T.pp + T.sp + T.cp) * lerp(.65, .95, gallop) - gallop * .04;   // the head holds the horizon
    const trn = clamp(-this.turn || 0, -1, 1);
    T.pr += trn * lerp(.06, .16, amp); T.cr += trn * lerp(.04, .10, amp); T.sy -= trn * .08 * amp;
    if (amp < .25 && abs(this.turn) > .25) {
      const pt = sin(this.t * 9) * (1 - amp * 4) * min(1, abs(this.turn));
      T.py -= abs(pt) * .018; T.pr += pt * .035;
    }
    // gait: each limb is planted (pinned to its spot on the ground, in the world) or swinging (from where it left the ground to where it
    // will land: home plus half a stance of travel). Pinned limbs cannot skate, whatever the speed or the turn.
    const c = cos(this.yaw), s = sin(this.yaw), lx = (this.vx * c - this.vz * s) / GS, lz = (this.vx * s + this.vz * c) / GS, stance = duty * per;
    const off = WALK_OFF.map((w, i) => lerp(w, GALLOP_OFF[i], gallop)), home = [this.handHome, mir(this.handHome, -1), this.footHome, mir(this.footHome, -1)];
    const toLocal = (X, Z, out) => { const dx = (X - this.x) / GS, dz = (Z - this.z) / GS; out[0] = dx * c - dz * s; out[2] = dx * s + dz * c; return out; };
    const G = this.gait ||= home.map(o => ({ on: true, X: this.x + (o[0] * c + o[2] * s) * GS, Z: this.z + (-o[0] * s + o[2] * c) * GS, from: o.slice(), g0: 0, g: 0 }));
    const L = [], HP = [0, 0], FP = [0, 0];
    for (let i = 0; i < 4; i++) {
      const g = (f + off[i]) % 1, o = home[i], q = G[i], wx = i < 2 ? o[0] * (1 - .05 * gallop) : o[0] * (1 + .07 * gallop);
      const land = [wx + lx * stance * .5, o[1], o[2] + lz * stance * .5 + (i > 1 ? .06 : 0) * gallop];   // where the next touchdown will be
      if (q.on) { const p = toLocal(q.X, q.Z, [0, o[1], 0]); if (this.air || g >= duty || hypot(p[0] - o[0], p[2] - o[2]) > REACH[i]) { q.on = false; q.from = p; q.g0 = min(g, .999); } }
      else if (!this.air && (g < q.g - .3 || g < duty && g < q.g)) { q.on = true; const X = this.x + (land[0] * c + land[2] * s) * GS, Z = this.z + (-land[0] * s + land[2] * c) * GS; q.X = X; q.Z = Z; if (amp > .5) ev.step(i, gallop); }
      q.g = g;
      if (q.on) { const p = toLocal(q.X, q.Z, [0, o[1], 0]), push = smooth(duty * .72, duty, g); L.push(p); if (i < 2) HP[i] = -.10 * push * amp; else FP[i - 2] = .34 * push * amp; }
      else { const u = clamp((g - q.g0) / (1 - q.g0 || 1), 0, 1), e = ease(u), d = hypot(land[0] - q.from[0], land[2] - q.from[2]);
        const hMax = i < 2 ? lerp(.13, .22, gallop) : lerp(.11, .24, gallop), h = Math.pow(sin(u * PI), i < 2 ? .82 : .7) * hMax * max(amp, smooth(.03, .25, d));   // a step in place still lifts the limb
        L.push([lerp(q.from[0], land[0], e), lerp(q.from[1], land[1], e) + h, lerp(q.from[2], land[2], e)]);
        if (i < 2) HP[i] = sin(u * PI) * .26 * amp; else FP[i - 2] = lerp(.22, -.14, smooth(.15, .85, u)) * amp; }
    }
    const GL = L.slice();   // what the gait wanted, so a limb taken over by a move can be told apart
    let fl = 0, fr = 0; const u = this.at, a = this.act, sd = this.side; // sd = +1 left fist, -1 right
    const ready = (p) => { T.pp -= p * .32; T.py += p * .05; T.hp += p * .22; };
    if (this.holding && !a) { ready(1.25); const w = sin(this.t * 11) * .05; L[1] = [-.62 + w, 1.55 + w, .72]; fr = 1; }
    // a haymaker: the fist winds up behind the shoulder and sweeps round the side to the front, the whole body twisting into it
    if (a === 'punch') { const r = u / DUR.punch, w = ease(seg(r, 0, .18)) * (1 - seg(r, .18, .38)), h = ease(seg(r, .20, .42)) * (1 - ease(seg(r, .62, 1))); ready(ease(seg(r, 0, .25)) * (1 - ease(seg(r, .7, 1))) * 1.3); T.cy += (w * .80 - h * .85) * sd; T.pw += (w * .32 - h * .40) * sd; T.pz = h * .16; T.px -= h * .05 * sd; T.cr -= h * .08 * sd; T.jaw = h * .5; T.sp += h * .12;
      const H = path(r, [[0, [.48, .5, .5]], [.18, [.78, 1.25, -.85]], [.29, [1.02, 1.15, .42]], [.40, [.02, this.low ? .55 : 1.02, 1.42]], [.58, [-.46, .88, 1.05]], [1, [.48, .35, .45]]]); const i = sd > 0 ? 0 : 1; L[i] = mir(H, sd); if (i) fr = 1; else fl = 1; if (!this.holding) L[1 - i] = [.48 * -sd, .26, .48]; if (r > .26 && r < .60) ev.fist(i, 1.25, 0); if (this.holding && i === 0) { L[1] = [-.7, 1.5, .5]; fr = 1; } }
    if (a === 'club') { const r = u / DUR.club, h = ease(seg(r, .30, .58)); ready(ease(seg(r, 0, .25)) * (1 - ease(seg(r, .8, 1))) * 1.5); T.cy += lerp(-.75, .95, h) * (1 - seg(r, .8, 1)); T.pw += lerp(-.3, .35, h) * (1 - seg(r, .8, 1)); T.jaw = .5; L[1] = path(r, [[0, [-.62, 1.55, .72]], [.30, [-1.15, 1.45, .1]], [.44, [-.5, 1.05, 1.35]], [.60, [.75, 1.10, 1.0]], [1, [-.62, 1.55, .72]]]); fr = 1; if (r > .30 && r < .66) ev.fist(1, 2.3, 1); }
    if (a === 'grab') { const r = u / DUR.grab, h = ease(seg(r, .0, .38)) * (1 - ease(seg(r, .6, 1))); ready(h * .7); T.cy += h * .55; T.pz = h * .12; L[1] = path(r, [[0, [-.48, .4, .5]], [.4, [-.10, .80, 1.42]], [1, [-.6, 1.3, .7]]]); fr = 1; if (r > .34 && !this.fired) { this.fired = true; ev.grab(); } }
    if (a === 'grabCar') {
      const r = clamp(u / DUR.grabCar, 0, 1);
      const press = ease(seg(r, .54, .88));
      T.py = lerp(lerp(-.22, .04, ease(seg(r, .22, .62))), .06, press);
      T.pp = lerp(lerp(.25, -.68, ease(seg(r, .24, .62))), -.80, press);
      T.sp = lerp(lerp(.12, -.04, ease(seg(r, .24, .62))), -.05, press);
      T.cp = lerp(lerp(.10, -.04, ease(seg(r, .24, .62))), -.05, press);
      T.pz = lerp(0, .08, press);
      T.hp = lerp(lerp(-.25, .28, ease(seg(r, .24, .62))), .38, press);
      T.jaw = ease(seg(r, .22, .45)) * (1 - .5 * ease(seg(r, .75, 1))) * .60;
      if (r > .20 && r < .72) T.pr += sin(u * 48) * .014;
      const hx = path(r, [[0, [.56, .34, .96]], [.24, [.56, .34, .96]], [.44, [.62, .92, .92]], [.62, [.62, 1.48, .74]], [.84, [.58, 2.80, .18]], [1, [.58, 2.68, .16]]]);
      L[0] = hx; L[1] = mir(hx, -1); fl = fr = 1;
      const brace = smooth(0, .16, r) * (1 - smooth(.65, .95, r));
      L[2] = mix3(L[2], [.44, .16, -.68], brace); L[3] = mix3(L[3], [-.44, .16, -.68], brace);
      if (r > .20 && !this.fired) { this.fired = true; ev.liftCar?.(); }
    }
    if (a === 'throw') { const r = u / DUR.throw, h = ease(seg(r, .36, .56)); ready(1.6 * (1 - ease(seg(r, .75, 1)))); T.cy += lerp(-.6, .8, h) * (1 - seg(r, .75, 1)); T.jaw = h * .6; T.pz = h * .2; L[1] = path(r, [[0, [-.62, 1.55, .72]], [.36, [-.75, 1.95, -.35]], [.56, [-.1, 1.65, 1.35]], [1, [-.48, .4, .5]]]); fr = 1; if (r > .50 && !this.fired) { this.fired = true; ev.release(); } }
    if (a === 'throwCar') {
      const r = clamp(u / DUR.throwCar, 0, 1), back = ease(seg(r, 0, .36)), h = ease(seg(r, .36, .56)), rec = ease(seg(r, .64, 1));
      T.pp = lerp(lerp(-.78, -1.02, back), .18, h) * (1 - rec);
      T.sp = lerp(lerp(-.05, -.16, back), .16, h) * (1 - rec);
      T.cp = lerp(lerp(-.05, -.12, back), .14, h) * (1 - rec);
      T.pz = lerp(lerp(.06, -.12, back), .22, h) * (1 - rec);
      T.py = lerp(lerp(.05, .08, back), -.08, h) * (1 - rec);
      T.hp = lerp(lerp(.38, .42, back), -.15, h) * (1 - rec);
      T.jaw = max(lerp(.18, .55, back), h * .90) * (1 - rec);
      const hx = path(r, [[0, [.58, 2.68, .16]], [.36, [.56, 2.74, -.34]], [.46, [.54, 2.38, .62]], [.56, [.48, 1.45, 1.28]], [.78, [.46, .72, .92]], [1, [.48, .35, .45]]]);
      L[0] = hx; L[1] = mir(hx, -1); fl = fr = 1 - ease(seg(r, .74, 1));
      if (r > .48 && !this.fired) { this.fired = true; ev.releaseCar?.(); }
    }
    if (a === 'leap') { const k = clamp(u / .25, 0, 1); T.pp = -.55 * k + smooth(.3, -7, this.vy) * .5; T.jaw = .6; T.hp = .3; const up = 1 - smooth(2, -8, this.vy); for (const i of [0, 1]) { const m = i ? -1 : 1; L[i] = mix3([.44*m, 1.15, 1.15], [.58*m, 2.10, .44], ease(k) * (.35 + .65 * up)); L[2+i] = [.42*m, .44, -.64]; } fl = fr = 1; if (!this.air && !this.fired && u > .10) { this.fired = true; this.air = true; this.y += .01; ev.jump(); } if (!this.air && !this.fired) { T.py = -.25; T.pp = .1; for (let i = 0; i < 4; i++) L[i] = home[i]; } }
    if (this.holdingCar && a !== 'grabCar' && a !== 'throwCar' && !this.dead) {
      const cb = sin(ph * 2) * .04 * amp, cs = sin(ph) * .045 * amp;
      if (a === 'leap') { T.pp = -.66; T.hp = .34; }
      else { T.pp = -.78; T.py += .05 - abs(sin(ph)) * .032 * amp; T.pz += .06; T.sp = -.05; T.cp = -.05; T.hp = .38; T.jaw = max(T.jaw, .18); T.pr += sin(ph) * .075 * amp; T.px += sin(ph) * .038 * amp; }
      L[0] = [.58 + cs, 2.68 + cb, .16]; L[1] = [-.58 + cs, 2.68 + cb, .16]; fl = fr = 1;
    }
    if (a === 'land') { const r = 1 - ease(seg(u, .12, DUR.land)); T.py = -.28 * r; T.pp += .22 * r; T.jaw = .7 * r; T.hp -= .4 * r; for (const i of [0, 1]) { const m = i ? -1 : 1; L[i] = mix3(L[i], [.44*m, .24, .74], r); L[2+i] = mix3(L[2+i], [.39*m, .16, -.74], r); } }
    if (a === 'shake') { const r = sin(seg(u, 0, DUR.shake) * PI), w = sin(u * 36); T.pr += w * .30 * r; T.cr = -w * .25 * r; T.cy += cos(u * 36) * .3 * r; T.hy = w * .6 * r; T.hp += .25 * r; T.jaw = .5 * r; T.py -= .06 * r; if (u > .25 && !this.fired) { this.fired = true; ev.shake(); } }
    if (a === 'roar') { const on = ease(seg(u, 0, .22)) * (1 - ease(seg(u, 1.6, 1.9))), beat = u < .95; T.pp = -.92 * on; T.py = .10 * on; T.pz = .10 * on; T.sp = -.08 * on; T.hp = (beat ? .55 : .05) * on; T.jaw = beat ? .15 : .95 * ease(seg(u, .95, 1.1)) * on; T.hy = beat ? 0 : sin(u * 9) * .25; if (!beat) { T.cp = (-.18 + sin(u * 50) * .02) * on; }
      for (const i of [0, 1]) { const m = i ? -1 : 1, k = beat ? .5 + .5 * sin(u * 34 + (i ? PI : 0)) : 1; const P = beat ? [m * lerp(.15, .52, k), 1.50, lerp(.38, .64, k)] : [m * .94, 1.58 + sin(u * 40) * .02, .34]; L[i] = mix3(L[i], P, on); L[2+i] = mix3(L[2+i], [m * .39, .16, -.56], on); if (beat && u > .2) { const b = Math.floor((u * 34 + (i ? PI : 0) + PI / 2) / TAU); if (b !== (this.beat ||= [0, 0])[i]) { this.beat[i] = b; ev.beat(); } } } fl = fr = on; if (!beat && !this.fired) { this.fired = true; ev.roar(); } }
    if (a === 'eat') { const r = sin(seg(u, 0, DUR.eat) * PI); ready(r * 1.2); L[1] = mix3(L[1], [-.06, 1.42, .98], min(1, r * 1.6)); T.jaw = abs(sin(u * 18)) * .45 * r; fr = 1; }
    if (this.dead) { const r = ease(clamp(this.deadT = (this.deadT || 0) + dt * .9, 0, 1)); T.pr = 1.35 * r; T.py = -.62 * r; T.jaw = .35; T.hp = .25; T.hy = 0; L[0] = mix3(L[0], [.5, .15, .8], r); L[1] = mix3(L[1], [-.1, .2, 1.0], r); L[2] = mix3(L[2], [.55, .12, -.7], r); L[3] = mix3(L[3], [.2, .15, -.9], r); fl = fr = r; } else this.deadT = 0;
    if (this.hurt > 0) { T.cr += sin(this.t * 60) * .03 * this.hurt; T.jaw = max(T.jaw, this.hurt * .3); }
    if (fl) HP[0] = 0; if (fr) HP[1] = 0;
    const C = this.cur, kk = a ? 26 : 13; for (const k in T) C[k] = damp(C[k], T[k], k === 'jaw' ? 22 : kk, dt);
    const lk = a ? 45 : lerp(14, 34, amp); for (let i = 0; i < 4; i++) { const q = G[i]; if (L[i] === GL[i]) { for (let j = 0; j < 3; j++) this.lim[i][j] = L[i][j]; continue; }   // the gait's limbs go exactly where it says: a swing starts from wherever the limb was
      for (let j = 0; j < 3; j++) this.lim[i][j] = damp(this.lim[i][j], L[i][j], lk, dt); q.on = false; q.from = this.lim[i].slice(); q.g0 = min(q.g, .999); }   // a move has this limb: when it lets go, the limb swings back into the gait from here
    this.fol[0] = damp(this.fol[0], fl, 18, dt); this.fol[1] = damp(this.fol[1], fr, 18, dt);
    for (let i = 0; i < 2; i++) { this.hpitch[i] = damp(this.hpitch[i], HP[i], 18, dt); this.fpitch[i] = damp(this.fpitch[i], FP[i], 18, dt); }
  }
  solve(dt) {
    const { Q, P, rest, cur: C } = this; const fk = (b, x, y, z) => { qeuler(t4, 0, x, y, z); const p = PARENT[b]; if (p < 0) Q.set(t4, 0); else qmul(Q, b*4, Q, p*4, t4, 0); }; const at = b => { const p = PARENT[b], r = rest[b], a = rest[p]; qrot(v3, 0, Q, p*4, r[0]-a[0], r[1]-a[1], r[2]-a[2]); for (let k = 0; k < 3; k++) P[b*3+k] = P[p*3+k] + v3[k]; };
    P[0] = rest[0][0] + C.px; P[1] = rest[0][1] + C.py; P[2] = rest[0][2] + C.pz; fk(B.pelvis, C.pp, C.pw, C.pr); at(B.spine); fk(B.spine, C.sp, C.sy, 0); at(B.chest); fk(B.chest, C.cp, C.cy, C.cr); at(B.neck); fk(B.neck, C.np + C.hp * .4, C.hy * .4, 0); at(B.head); fk(B.head, C.hp * .6, C.hy * .6, 0); at(B.jaw); fk(B.jaw, C.jaw * .75, 0, 0);
    for (const i of [0, 1]) {
      const m = i ? -1 : 1; const A = i ? B.uarmR : B.uarmL; at(A);
      const cbi = B.chest * 4;
      w4[0] = -Q[cbi]; w4[1] = -Q[cbi+1]; w4[2] = -Q[cbi+2]; w4[3] = Q[cbi+3];
      qrot(v3, 0, w4, 0, this.lim[i][0] - P[A*3], this.lim[i][1] - P[A*3+1], this.lim[i][2] - P[A*3+2]);
      // the shoulder blade (GAIT.shoulder): there is no bone for it, so the shoulder joint itself slides round the chest, forward and down as
      // the hand reaches ahead, back and up as it passes behind, and up when the hand carries his weight. The shoulder's skin follows it.
      { const Sh = GAIT.shoulder, r = this.rest[B.handL][2] - this.rest[B.uarmL][2], reach = clamp((v3[2] - r) / Sh.span, -1, 1), load = this.gait?.[i]?.on && !this.air ? 1 : 0;
        const k = this.shLoad[i] = damp(this.shLoad[i], load, 10, dt), g = 1 - this.fol[i], dz = Sh.glide * reach * g, dy = (-Sh.drop * reach + Sh.shrug * k) * g, dx = -m * Sh.wrap * abs(reach) * g;   // not while a move has this arm (fol): the swing and the punch stay as they are
        qrot(t3, 0, Q, B.chest*4, dx, dy, dz); P[A*3] += t3[0]; P[A*3+1] += t3[1]; P[A*3+2] += t3[2];
        qrot(v3, 0, w4, 0, this.lim[i][0] - P[A*3], this.lim[i][1] - P[A*3+1], this.lim[i][2] - P[A*3+2]); }
      const ly = v3[1], up = smooth(-.10, .55, ly);
      const px = lerp(m * .80, m * .85, up), py = lerp(0, -.65, up), pz = lerp(-.60, .18, up);
      qrot(v3, 0, Q, cbi, px, py, pz);
      this.ik(A, A+1, A+2, this.lim[i], this.arm, [v3[0], v3[1], v3[2]], [m * .80, -.12, -.58]);
      qeuler(w4, 0, this.hpitch[i], 0, 0); qnlerp(t4, 0, w4, 0, Q, (A+1)*4, .22); qnlerp(Q, (A+2)*4, t4, 0, Q, (A+1)*4, this.fol[i]);
      const H = i ? B.thighR : B.thighL; at(H);
      this.ik(H, H+1, H+2, this.lim[2+i], this.leg, [m * .84, .08, .54], [m * .84, .08, .54]);
      qeuler(Q, (H+2)*4, this.fpitch[i], m * .06, 0);
    }
    // to world + GPU
    qeuler(yq, 0, 0, this.yaw, 0); const M = this.rig.matrices, c = cos(this.yaw), s = sin(this.yaw);
    for (let b = 0; b < NB; b++) { qmul(this.Wq, b*4, yq, 0, Q, b*4); const x = P[b*3] * GS, y = P[b*3+1] * GS, z = P[b*3+2] * GS; const X = this.x + x*c + z*s, Y = this.y + y, Z = this.z - x*s + z*c; this.Wp[b*3] = this.W[b*3]; this.Wp[b*3+1] = this.W[b*3+1]; this.Wp[b*3+2] = this.W[b*3+2]; this.W[b*3] = X; this.W[b*3+1] = Y; this.W[b*3+2] = Z; skinMat(M, b*12, this.Wq, b*4, GS, X, Y, Z, rest[b][0], rest[b][1], rest[b][2]); }
  }
  ik(a, b, c, T, [l1, l2], pole, rpole) {
    const { Q, P, rest } = this, sx = P[a*3], sy = P[a*3+1], sz = P[a*3+2]; let dx = T[0]-sx, dy = T[1]-sy, dz = T[2]-sz, d = hypot(dx, dy, dz) || 1e-6; const D = clamp(d, abs(l1-l2)+.02, l1+l2-.004); dx /= d; dy /= d; dz /= d;
    const k = pole[0]*dx + pole[1]*dy + pole[2]*dz; let ex = pole[0]-dx*k, ey = pole[1]-dy*k, ez = pole[2]-dz*k; const el = 1 / (hypot(ex, ey, ez) + 1e-6); ex *= el; ey *= el; ez *= el; const ca = (l1*l1 + D*D - l2*l2) / (2*l1*D), sa = Math.sqrt(max(0, 1-ca*ca));
    const E = [sx + (dx*ca + ex*sa)*l1, sy + (dy*ca + ey*sa)*l1, sz + (dz*ca + ez*sa)*l1], F = [sx + dx*D, sy + dy*D, sz + dz*D], S = [sx, sy, sz]; for (let j = 0; j < 3; j++) { P[b*3+j] = E[j]; P[c*3+j] = F[j]; }
    const nx = dy*ez-dz*ey, ny = dz*ex-dx*ez, nz = dx*ey-dy*ex; const cc = this.cache ||= {}; const rf = cc[a] ||= (() => {
      const s = rest[a], e = rest[b], w = rest[c]; let x = w[0]-s[0], y = w[1]-s[1], z = w[2]-s[2]; const l = hypot(x, y, z); x /= l; y /= l; z /= l;
      let rx = e[0]-s[0], ry = e[1]-s[1], rz = e[2]-s[2]; const rd = rx*x + ry*y + rz*z; rx -= rd*x; ry -= rd*y; rz -= rd*z; const rl = hypot(rx, ry, rz);
      const q = rl > 1e-4 ? [rx/rl, ry/rl, rz/rl] : rpole;
      const n = [y*q[2]-z*q[1], z*q[0]-x*q[2], x*q[1]-y*q[0]];
      const f = (o, p) => { const r = new Float32Array(4), m = hypot(o[0]-p[0], o[1]-p[1], o[2]-p[2]); qframe(r, 0, (o[0]-p[0])/m, (o[1]-p[1])/m, (o[2]-p[2])/m, ...n); return [-r[0], -r[1], -r[2], r[3]]; }; return [f(s, e), f(e, w)];
    })();
    qframe(u4, 0, (S[0]-E[0])/l1, (S[1]-E[1])/l1, (S[2]-E[2])/l1, nx, ny, nz); qmul(Q, a*4, u4, 0, rf[0], 0); const m = hypot(E[0]-F[0], E[1]-F[1], E[2]-F[2]); qframe(u4, 0, (E[0]-F[0])/m, (E[1]-F[1])/m, (E[2]-F[2])/m, nx, ny, nz); qmul(Q, b*4, u4, 0, rf[1], 0);
  }
  // world position of a point given in rest-pose coordinates, carried by a bone
  point(b, x, y, z, out) { const r = this.rest[b]; qrot(out, 0, this.Wq, b*4, (x-r[0])*GS, (y-r[1])*GS, (z-r[2])*GS); out[0] += this.W[b*3]; out[1] += this.W[b*3+1]; out[2] += this.W[b*3+2]; return out; }
  fistPos(i, out) { const b = i ? B.handR : B.handL, m = i ? -1 : 1; return this.point(b, .47 * m, .09, .47, out); }
  spheres() { const o = this._s ||= Array.from({ length: 7 }, () => [0, 0, 0, 0]), p = v3, set = (k, b, x, y, z, r) => { this.point(b, x, y, z, p); o[k][0] = p[0]; o[k][1] = p[1]; o[k][2] = p[2]; o[k][3] = r * GS; };
    set(0, B.chest, 0, 1.14, .14, .44); set(1, B.pelvis, 0, .92, -.45, .34); set(2, B.head, 0, 1.70, .70, .19); set(3, B.farmL, .50, .5, .38, .13); set(4, B.farmR, -.50, .5, .38, .13); set(5, B.shinL, .33, .3, -.38, .13); set(6, B.shinR, -.33, .3, -.38, .13); return o; }
}
