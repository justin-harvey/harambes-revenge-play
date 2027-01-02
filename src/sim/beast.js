// One big animal with its own skeleton (the art team's native packs, assets/dinos.json, docs/HANDOFF-DINOS.md): a body that
// walks on legs whose feet really plant, a neck and head that aim, a jaw, and a tail. No ragdoll: a blow rocks it on a spring
// (knock), and a beaten beast falls over on its side (fall, fallS), lies there with its legs out, gets up and sits down.
//   const b = new Beast(animal, i)   animal: one entry of a native pack (bones, parents, joints, min, max, meta)
//   the pit moves it (x, z, yaw, v) and sets what the pose wants (head, jaw, tail, lean, sit); b.animate(dt) steps the feet,
//   solves the legs and fills W: one 3x4 row-major matrix per bone, rest pose to world, the same as animalmesh.js computeBoneMatrices,
//   so the view copies W straight into its bone texture. J holds each joint in the world, P the tips (snout, jaw, tail, feet).
// Frame: +y up, +z forward at yaw 0 (forward is (sin yaw, cos yaw), as for the gorilla), rotations are YXZ Euler about each rest joint.
import { clamp, lerp, damp, wrap } from './math.js?v=db918de';
import { PIT } from './rules.js?v=db918de';
const { sin, cos, atan2, hypot, acos, asin, max, min, PI, abs } = Math;
const PO = PIT.pose, RC = PIT.recoil, DN = PIT.down;

// 3x4 row-major affine matrices: [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz]
function rotYXZ(o, i, x, y, z) { const a = cos(x), b = sin(x), c = cos(y), d = sin(y), e = cos(z), f = sin(z), ce = c*e, cf = c*f, de = d*e, df = d*f;
  o[i] = ce + df*b; o[i+1] = de*b - cf; o[i+2] = a*d; o[i+4] = a*f; o[i+5] = a*e; o[i+6] = -b; o[i+8] = cf*b - de; o[i+9] = df + ce*b; o[i+10] = a*c; }
function mul(o, oi, A, ai, B, bi) { for (let r = 0; r < 3; r++) { const a0 = A[ai+r*4], a1 = A[ai+r*4+1], a2 = A[ai+r*4+2], a3 = A[ai+r*4+3];
  o[oi+r*4] = a0*B[bi] + a1*B[bi+4] + a2*B[bi+8]; o[oi+r*4+1] = a0*B[bi+1] + a1*B[bi+5] + a2*B[bi+9]; o[oi+r*4+2] = a0*B[bi+2] + a1*B[bi+6] + a2*B[bi+10]; o[oi+r*4+3] = a0*B[bi+3] + a1*B[bi+7] + a2*B[bi+11] + a3; } }
function xf(M, mi, x, y, z, o, oi) { o[oi] = M[mi]*x + M[mi+1]*y + M[mi+2]*z + M[mi+3]; o[oi+1] = M[mi+4]*x + M[mi+5]*y + M[mi+6]*z + M[mi+7]; o[oi+2] = M[mi+8]*x + M[mi+9]*y + M[mi+10]*z + M[mi+11]; }
const L12 = new Float32Array(12), T12 = new Float32Array(12), v3 = new Float32Array(3);
const ease = u => u * u * (3 - 2 * u);
// how thick each part is, times the beast's body radius (by the bone a segment belongs to)
const THICK = [[/^(hips|spine|chest)$/, 1], [/^neck$/, .62], [/^neck\d/, .5], [/^head$/, .55], [/^jaw$/, .3], [/^tail1$/, .78], [/^tail2$/, .6], [/^tail3$/, .45], [/^tail4$/, .34], [/^tail5$/, .25],
  [/^upper/, .42], [/^lower/, .3], [/^foot/, .24], [/^paw/, .22], [/^arm/, .12], [/^hand/, .1]];
const thick = n => (THICK.find(([re]) => re.test(n)) || [0, .3])[1];

export class Beast {
  constructor(animal, i = 0) {
    const A = this.a = animal, B = A.bones, n = this.nb = B.length, J0 = A.joints, ix = k => B.indexOf(k); this.kind = A.name; this.i = i; this.K = PIT.kinds[this.kind] || {};
    this.R = new Float32Array(n * 3); this.W = new Float32Array(n * 12); this.J = new Float32Array(n * 3); this.M0 = new Float32Array(12);
    this.bone = { head: ix('head'), jaw: ix('jaw'), chest: ix('chest'), hips: ix('hips') };
    this.necks = B.map((b, k) => /^neck/.test(b) ? k : -1).filter(k => k >= 0); this.tails = B.map((b, k) => /^tail\d/.test(b) ? k : -1).filter(k => k >= 0); this.armBones = B.map((b, k) => /^arm/.test(b) ? k : -1).filter(k => k >= 0);
    // the body, at rest: how far its nose and tail reach from the root, and how wide it is
    this.front = A.max[2]; this.rear = A.min[2]; this.mid = (this.front + this.rear) / 2; this.body = A.width * .36;
    // tips, in the rest pose, each carried by one bone: the snout, the jaw's tip, the tail's tip, and under each foot
    const h = J0[this.bone.head], jw = this.bone.jaw >= 0 ? J0[this.bone.jaw] : h, tl = this.tails[this.tails.length - 1];
    this.tips = [[this.bone.head, [0, (h[1] + jw[1]) / 2, this.front - .15]], [this.bone.jaw >= 0 ? this.bone.jaw : this.bone.head, [0, jw[1] - .15, this.front - .35]], [tl, [0, J0[tl][1] - .05, this.rear + .1]]];
    // the legs: upper, lower, (foot), paw. Solved in the body's own frame as two bones in the side-on plane, the rest keeps its angle
    this.legs = []; const biped = ix('upperFR') < 0;
    for (const s of ['FR', 'FL', 'HR', 'HL']) { const u = ix('upper' + s); if (u < 0) continue; const l = ix('lower' + s), f = ix('foot' + s), p = ix('paw' + s), e = f >= 0 ? f : p, U = J0[u], K = J0[l], E = J0[e], P = J0[p];
      const ph = (a, b) => atan2(b[2] - a[2], b[1] - a[1]), l1 = hypot(K[1] - U[1], K[2] - U[2]), l2 = hypot(E[1] - K[1], E[2] - K[2]), a0 = ph(U, E), p1 = ph(U, K);
      this.legs.push({ u, l, f, p, e, U, l1, l2, p1, p2: ph(K, E), bend: wrap(p1 - a0) >= 0 ? 1 : -1, ex: P[0], ez: P[2], py: P[1], oy: E[1] - P[1], oz: E[2] - P[2],
        group: biped ? (s === 'HR' ? 0 : 1) : (s === 'FR' || s === 'HL' ? 0 : 1), front: s[0] === 'F', px: 0, pz: 0, sw: false, su: 0, sx: 0, sz: 0, dur: .3, lift: 0 });
      this.tips.push([p, [P[0], .04, P[2] + .12]]); }
    this.P = new Float32Array(this.tips.length * 3);
    // the body as capsules for blows and shoves: [point a, point b, radius, part]. Points 0..nb-1 are joints, then the tips
    this.caps = []; const par = A.parents, tipOf = b => this.tips.findIndex(t => t[0] === b);
    for (let k = 0; k < n; k++) { const q = par[k]; if (q < 0 || /^lid/.test(B[k])) continue; this.caps.push([q, k, this.body * thick(B[q]), B[q] === 'head' || /^neck/.test(B[q]) ? 'head' : /^tail/.test(B[q]) ? 'tail' : 'body']); }
    this.caps.push([this.bone.head, n, this.body * thick('head'), 'head'], [tl, n + 2, this.body * thick(B[tl]), 'tail']);
    // the trunk (no legs): what it lies on when it has fallen over
    this.trunk = this.caps.filter(([a]) => /^(hips|spine|chest|neck|head|tail)/.test(B[a] ?? ''));
    for (const L of this.legs) this.caps.push([L.p, n + tipOf(L.p), this.body * thick('paw'), 'body']);
    this.stride = A.meta?.walk?.stride || 2; this.liftH = (A.meta?.walk?.lift || .3) * PO.lift;
    this.reset(0, 0, 0);
  }
  reset(x, z, yaw) { Object.assign(this, { run: 0, half: 0, x, z, yaw, v: 0, vx: 0, vz: 0, y: 0, pitch: 0, roll: 0, t: 0, head: 0, nod: 0, jaw: 0, tail: 0, tailUp: 0, lean: 0, sit: 0, arms: 0, dip: 0, hitT: 0, steps: 0, bob: 0, jp: 0, jpv: 0, jr: 0, jrv: 0, kx: 0, kz: 0, fall: 0, fallS: 1 });
    this.R.fill(0); this.place(); for (const L of this.legs) { this.home(L, 0, v3); L.px = v3[0]; L.pz = v3[2]; L.sw = false; L.lift = 0; } this.fk(); }
  // a blow: ux, uz the way it pushes (unit), dmg how hard. The beast slides that way and its body rocks away from it, on a spring
  knock(ux, uz, dmg) { const s = min(dmg, RC.cap) / (RC.mass[this.kind] || 1), fy = sin(this.yaw), fz = cos(this.yaw), fwd = ux * fy + uz * fz, lat = ux * fz - uz * fy;
    this.kx += ux * RC.push * s; this.kz += uz * RC.push * s;
    this.jpv = clamp(this.jpv + fwd * RC.spin * s, -RC.most, RC.most); this.jrv = clamp(this.jrv - lat * RC.spin * s, -RC.most, RC.most); }
  // where a foot wants to be: under its hip, a little ahead of where the body is going
  home(L, lead, o) { const c = cos(this.yaw), s = sin(this.yaw); o[0] = this.x + L.ex * c + L.ez * s + this.vx * lead; o[1] = 0; o[2] = this.z - L.ex * s + L.ez * c + this.vz * lead; return o; }
  place() { const M = this.M0; rotYXZ(M, 0, this.pitch, this.yaw, this.roll); M[3] = this.x; M[7] = this.y; M[11] = this.z; }
  // feet: a planted foot stays where it is until it is half a stride behind its home (under its hip); then it steps to half a stride
  // ahead, while the other group stands. Half a stride grows with speed, so that each foot stands for longer than the others swing
  gait(dt) { const sp = hypot(this.vx, this.vz), k = clamp(sp / (this.K.run || 4), 0, 1), dur = lerp(PO.swing[0], PO.swing[1], k) * (this.stride / 2.6) ** .5, A = max(PO.step * this.stride, sp * dur * PO.stance), lead = sp > .2 ? A / sp : 0;
    let up = 0; this.steps = 0; this.half = A;
    for (const L of this.legs) if (L.sw) { L.su += dt / L.dur; this.home(L, lead, v3); const u = min(1, L.su), e = ease(u); L.px = lerp(L.sx, v3[0], e); L.pz = lerp(L.sz, v3[2], e); L.lift = this.liftH * sin(PI * u) * (.5 + k * .6);
      if (u >= 1) { L.sw = false; L.lift = 0; L.px = v3[0]; L.pz = v3[2]; this.steps++; } else up += sin(PI * u); }
    for (let g = 0; g < 2; g++) { if (this.legs.some(L => L.sw && L.group !== g)) continue; let worst = 0;
      for (const L of this.legs) if (L.group === g && !L.sw) { this.home(L, 0, v3); worst = max(worst, hypot(L.px - v3[0], L.pz - v3[2])); }
      if (worst > A * 1.02 || worst > .08 && sp < .2 && this.t - (this.stillT ?? 0) > .5) { for (const L of this.legs) if (L.group === g && !L.sw) { L.sw = true; L.su = 0; L.sx = L.px; L.sz = L.pz; L.dur = dur; } break; } }
    if (sp > .2) this.stillT = this.t; this.bob = up / max(1, this.legs.length / 2); this.run = k; }
  // one leg, in the body's frame: the foot's world target into the root frame, then two bones in the side-on plane (and a little sideways)
  leg(L) { const M = this.M0, R = this.R, dx = L.px - M[3], dy = L.lift - M[7], dz = L.pz - M[11];
    // the root's rotation is orthonormal: its transpose takes world offsets into the body's frame
    const lx = M[0]*dx + M[4]*dy + M[8]*dz, ly = M[1]*dx + M[5]*dy + M[9]*dz + L.py + L.oy, lz = M[2]*dx + M[6]*dy + M[10]*dz + L.oz, U = L.U;
    let ty = ly - U[1], tz = lz - U[2], d = hypot(ty, tz); const lo = abs(L.l1 - L.l2) + 1e-3, hi = L.l1 + L.l2 - 1e-3; if (d > hi) { ty *= hi / d; tz *= hi / d; d = hi; } else if (d < lo) { const k = lo / max(d, 1e-4); ty *= k; tz *= k; d = lo; }
    const a = atan2(tz, ty), b = acos(clamp((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d), -1, 1)), p1 = a + L.bend * b, ky = L.l1 * cos(p1), kz = L.l1 * sin(p1), p2 = atan2(tz - kz, ty - ky);
    const ru = wrap(p1 - L.p1), c2 = wrap(p2 - L.p2), side = clamp(asin(clamp((lx - L.ex) / max(.5, U[1] - ly + L.py + L.oy), -1, 1)), -.35, .35);
    R[L.u*3] = ru; R[L.u*3+2] = side; R[L.l*3] = c2 - ru; R[L.e*3] = -c2 + (L.f >= 0 ? 0 : L.lift * .6); if (L.f >= 0) R[L.p*3] = -L.lift * .8; }
  // the pose the pit asked for, then the feet, the legs and the world matrices
  animate(dt) { this.t += dt; this.hitT = max(0, this.hitT - dt); const R = this.R, f = clamp(this.fall, 0, 1.2), hipY = this.a.joints[this.bone.hips][1];
    // the rock from blows, on a spring
    this.jpv += (-RC.k * this.jp - RC.c * this.jpv) * dt; this.jp += this.jpv * dt; this.jrv += (-RC.k * this.jr - RC.c * this.jrv) * dt; this.jr += this.jrv * dt;
    if (f > 0) { for (const L of this.legs) { this.home(L, 0, v3); L.px = v3[0]; L.pz = v3[2]; L.sw = false; L.lift = 0; } this.steps = 0; this.bob = 0; this.run = 0; } else this.gait(dt);
    const stand = -(this.bob * PO.bob + this.run * PO.crouch) * this.stride * (1 - this.sit) - this.sit * PO.sit * hipY, roll = this.fallS * f * DN.roll;
    this.y = stand * (1 - min(1, f)) + sin(abs(roll)) * this.body * DN.lift; this.pitch = this.lean - this.sit * .12 + this.jp * (1 - min(1, f)); this.roll = this.jr + roll; this.place();
    R.fill(0); if (f < 1) for (const L of this.legs) this.leg(L);
    // fallen over: the legs go stiff and stick out, with the odd twitch
    if (f > 0) { const k = 1 - min(1, f); for (const L of this.legs) { for (const b of [L.u, L.l, L.f, L.p]) if (b >= 0) { R[b*3] *= k; R[b*3+1] *= k; R[b*3+2] *= k; }
      R[L.l*3] += DN.twitch * min(1, f) * sin(this.t * 31 + L.u) * max(0, sin(this.t * 1.9 + L.u * 2.3)) ** 8; } }
    const nn = this.necks.length + 1, flinch = this.hitT > 0 ? sin(this.hitT * 40) * .06 : 0, throwN = this.jp * RC.head / nn, throwY = -this.jr * RC.head / nn;
    for (let j = 0; j < nn; j++) { const k = j < nn - 1 ? this.necks[j] : this.bone.head; R[k*3] = this.nod / nn + flinch + throwN; R[k*3+1] = this.head / nn + throwY; }
    if (this.dip) { const N = PO.neck; this.necks.forEach((k, j) => R[k*3] += this.dip * (N.bend[j] ?? 0)); R[this.bone.head*3] += this.dip * N.head; }
    if (this.bone.jaw >= 0) R[this.bone.jaw*3] = -this.jaw * (this.a.meta?.jaw || .6);
    const nt = this.tails.length, sway = PO.sway * (1 - this.sit) * (1 - min(1, f)) * (.4 + min(1, hypot(this.vx, this.vz) / 3));
    this.tails.forEach((k, j) => { R[k*3+1] = this.tail / nt + sway * sin(this.t * 2.1 - j * .7) * (j + 1) / nt + this.jr * (j + 1) / nt; R[k*3] = this.tailUp / nt + this.sit * .12; });
    for (const k of this.armBones) R[k*3] = this.arms * sin(this.t * 18 + k) * .5 + .15 * sin(this.t * 1.3);
    this.fk();
    // lying down: it rests on its trunk, whatever the shape of the animal
    if (f > 0) { let lo = 1e9; const P = this.J, T = this.P, nb = this.nb;
      for (const [a, b, r] of this.trunk) { const ay = a < nb ? P[a*3+1] : T[(a-nb)*3+1], by = b < nb ? P[b*3+1] : T[(b-nb)*3+1]; lo = min(lo, min(ay, by) - r); }
      this.y -= lo * min(1, f) ** 2; this.place(); this.fk(); } }
  fk() { const A = this.a, n = this.nb, par = A.parents, J0 = A.joints, W = this.W, J = this.J, R = this.R, M0 = this.M0;
    for (let k = 0; k < n; k++) { const j = J0[k], q = par[k]; rotYXZ(L12, 0, R[k*3], R[k*3+1], R[k*3+2]);
      L12[3] = j[0] - (L12[0]*j[0] + L12[1]*j[1] + L12[2]*j[2]); L12[7] = j[1] - (L12[4]*j[0] + L12[5]*j[1] + L12[6]*j[2]); L12[11] = j[2] - (L12[8]*j[0] + L12[9]*j[1] + L12[10]*j[2]);
      if (q < 0) mul(W, k*12, M0, 0, L12, 0); else mul(W, k*12, W, q*12, L12, 0); xf(q < 0 ? M0 : W, q < 0 ? 0 : q*12, j[0], j[1], j[2], J, k*3); }
    this.tips.forEach(([b, p], t) => xf(W, b*12, p[0], p[1], p[2], this.P, t*3)); }
  // a point of the body: a joint (k < nb) or a tip
  pt(k, o) { const S = k < this.nb ? this.J : this.P, i = (k < this.nb ? k : k - this.nb) * 3; o[0] = S[i]; o[1] = S[i+1]; o[2] = S[i+2]; return o; }
  // how far a point is outside the body (negative inside); parts: only these (head, tail, body). It changes nothing (the view uses it too)
  near(x, y, z, parts = null) { let best = 1e9; const P = this.J, T = this.P, nb = this.nb;
    for (const [a, b, r, kind] of this.caps) { if (parts && !parts.includes(kind)) continue; const A = a < nb ? P : T, ai = (a < nb ? a : a - nb) * 3, B = b < nb ? P : T, bi = (b < nb ? b : b - nb) * 3;
      const ax = A[ai], ay = A[ai+1], az = A[ai+2], ux = B[bi] - ax, uy = B[bi+1] - ay, uz = B[bi+2] - az, L = ux*ux + uy*uy + uz*uz, s = L > 1e-8 ? clamp(((x-ax)*ux + (y-ay)*uy + (z-az)*uz) / L, 0, 1) : 0;
      const d = hypot(x - ax - ux*s, y - ay - uy*s, z - az - uz*s) - r; if (d < best) best = d; }
    return best; }
  // the same, seen from above, for anything lower than top: how far (x, z) is outside it, and the way out
  shove(x, z, top, rad, out, parts = null) { let best = 1e9; const P = this.J, T = this.P, nb = this.nb;
    for (const [a, b, r, kind] of this.caps) { if (parts && !parts.includes(kind)) continue; const A = a < nb ? P : T, ai = (a < nb ? a : a - nb) * 3, B = b < nb ? P : T, bi = (b < nb ? b : b - nb) * 3; if (min(A[ai+1], B[bi+1]) - r > top) continue;
      const ax = A[ai], az = A[ai+2], ux = B[bi] - ax, uz = B[bi+2] - az, L = ux*ux + uz*uz, s = L > 1e-8 ? clamp(((x-ax)*ux + (z-az)*uz) / L, 0, 1) : 0, ex = x - ax - ux*s, ez = z - az - uz*s, e = hypot(ex, ez), d = e - r - rad;
      if (d < best) { best = d; out[0] = e > 1e-4 ? ex / e : sin(this.yaw + PI / 2); out[1] = e > 1e-4 ? ez / e : cos(this.yaw + PI / 2); } }
    return best; }
}
