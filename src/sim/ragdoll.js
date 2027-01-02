// Position-based ragdolls (Jakobsen-style Verlet). 13 particles per man, all men in flat typed arrays.
// Unconditionally stable, cheap enough for the whole crowd, and "grab him by the ankle" is just pinning a particle.
import { B } from './skeleton.js?v=4a2126e';
import { qframe, qrot, clamp, random } from './math.js?v=4a2126e';
export const NP = 13; // hipL hipR shL shR head elL elR wrL wrR knL knR anL anR
export const P = { hipL: 0, hipR: 1, shL: 2, shR: 3, head: 4, elL: 5, elR: 6, wrL: 7, wrR: 8, knL: 9, knR: 10, anL: 11, anR: 12 };
const JOINT = [B.thighL, B.thighR, B.uarmL, B.uarmR, B.head, B.farmL, B.farmR, B.handL, B.handR, B.shinL, B.shinR, B.footL, B.footR];
const RAD = [.13, .13, .12, .12, .125, .06, .06, .055, .055, .075, .075, .07, .07];
const IM = [.7, .7, .7, .7, 1.1, 1.3, 1.3, 1.6, 1.6, 1.1, 1.1, 1.4, 1.4];
// stiff bones
const LINK = [[0,1],[2,3],[0,2],[1,3],[0,3],[1,2],[4,2],[4,3],[2,5],[5,7],[3,6],[6,8],[0,9],[9,11],[1,10],[10,12]];
// keep-apart limits [a, b, fraction of rest distance]: crude but effective joint limits
const MINS = [[4,0,.86],[4,1,.86],[0,11,.42],[1,12,.42],[2,7,.28],[3,8,.28],[9,10,.7],[9,2,.45],[10,3,.45],[11,12,.5],[7,4,.3],[8,4,.3]];
const G = -15, H = 1 / 60, v = new Float32Array(3);

export class Ragdolls {
  constructor(n) {
    this.n = n; this.p = new Float32Array(n * NP * 3); this.q = new Float32Array(n * NP * 3);
    this.len = new Float32Array(n * LINK.length); this.min = new Float32Array(n * MINS.length);
    this.on = new Uint8Array(n); this.sleep = new Float32Array(n); this.pin = new Int8Array(n).fill(-1);
    this.pinPos = new Float32Array(n * 3); this.maxHit = new Float32Array(n); this.cells = new Map(); this.live = [];
    this.rad = new Float64Array(n * NP); this.hu = new Float64Array(n).fill(.10); this.bulk = new Float64Array(n).fill(1); this.limb = new Float64Array(n).fill(1);   // doubles, so a man is exactly the man he was
    for (let i = 0; i < n; i++) this.rad.set(RAD, i * NP);
  }
  // body: null for a man; otherwise CROWDS[kind].rag, sized from this body's head height (rules.js)
  setup(i, J, s, body = null) {
    if (body) { const h = J[B.head][1] * s, r = body.rad, k = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6]; for (let a = 0; a < NP; a++) this.rad[i*NP+a] = r[k[a]] * h; this.hu[i] = body.head * h / s; this.bulk[i] = body.bulk * h; this.limb[i] = body.limb * h; }
    else { this.rad.set(RAD, i * NP); this.hu[i] = .10; this.bulk[i] = this.limb[i] = 1; }
    const hu = this.hu[i], at = a => { const j = J[JOINT[a]]; return a === 4 ? [j[0], j[1] + hu, j[2] + .01] : j; };
    const d = (a, b) => { const A = at(a), C = at(b); return Math.hypot(A[0]-C[0], A[1]-C[1], A[2]-C[2]) * s; };
    LINK.forEach(([a, b], k) => this.len[i*LINK.length+k] = d(a, b));
    MINS.forEach(([a, b, f], k) => this.min[i*MINS.length+k] = d(a, b) * f);
  }
  // go limp from the current animated pose with a world velocity; spin yaws, pitch flips forward/back
  enter(i, jp, jo, Q, headQ, vx, vy, vz, spin = 0, pitch = 0) {
    const { p } = this, o = i*NP*3;
    for (let a = 0; a < NP; a++) {
      const j = (jo + JOINT[a]) * 3, k = o + a*3; p[k] = jp[j]; p[k+1] = jp[j+1]; p[k+2] = jp[j+2];
      if (a === 4) { qrot(v, 0, Q, headQ, 0, this.hu[i], .01); p[k] += v[0]; p[k+1] += v[1]; p[k+2] += v[2]; }
      const r = this.rad[i*NP+a]; if (p[k+1] < r) p[k+1] = r;
    }
    this.on[i] = 1; this.pin[i] = -1; this.maxHit[i] = 0; this.kick(i, vx, vy, vz, spin, pitch);
  }
  leave(i) { this.on[i] = 0; this.pin[i] = -1; }
  asleep(i) { return this.sleep[i] > .7; }
  kick(i, vx, vy, vz, spin = 0, pitch = 0) {
    const { p, q } = this, o = i*NP*3, cx = p[o], cy = p[o+1], cz = p[o+2];
    const hl = Math.hypot(vx, vz), tx = hl > .05 ? vx / hl : 0, tz = hl > .05 ? vz / hl : 1;
    const r = () => (random() - .5) * (1.5 + Math.abs(spin) * .35 + Math.abs(pitch) * .2);
    for (let a = 0; a < NP; a++) {
      const k = o + a*3, dy = p[k+1] - cy, f = 1 + dy * .32, dx = p[k] - cx, dz = p[k+2] - cz;
      const fwd = dx * tx + dz * tz;
      q[k] = p[k] - (vx*f - dz*spin - dy*pitch*tx + r())*H;
      q[k+1] = p[k+1] - (vy + fwd*pitch*.65 + r())*H;
      q[k+2] = p[k+2] - (vz*f + dx*spin - dy*pitch*tz + r())*H;
    }
    this.sleep[i] = 0;
  }
  // Deterministic alive limb flailing (no RNG): mode 1 = held struggle, mode 2 = airborne windmill
  flail(i, t, mode) {
    const o = i * NP * 3, pin = this.pin[i], ph = i * 1.73, p = this.p;
    const s = (mode === 1 ? 1.0 : .62) * this.limb[i];
    const wAmp = 9.0 * s * H * H, aAmp = 12.0 * s * H * H;
    const f1 = mode === 1 ? 15.0 : 12.0, f2 = mode === 1 ? 17.5 : 13.5;
    for (let side = 0; side < 2; side++) {
      const sg = side ? -1 : 1, sp = ph + side * 2.1;
      const wi = 7 + side;
      if (pin !== wi) {
        const k = o + wi * 3;
        p[k] += Math.sin(t * f1 + sp) * wAmp * sg;
        p[k+1] += Math.cos(t * (f1 * 1.13) + sp) * wAmp * .85;
        p[k+2] += Math.cos(t * (f1 * .91) + sp) * wAmp * .65;
      }
      const ai = 11 + side;
      if (pin !== ai) {
        const k = o + ai * 3;
        p[k] += Math.cos(t * f2 + sp) * aAmp * .75 * sg;
        p[k+1] += Math.sin(t * (f2 * 1.07) + sp) * aAmp * .6;
        p[k+2] += Math.sin(t * f2 + sp + 1.0) * aAmp * .85;
      }
    }
    if (mode === 1) this.sleep[i] = 0;
  }
  speed(i) { const k = i*NP*3, { p, q } = this; return Math.hypot(p[k]-q[k], p[k+1]-q[k+1], p[k+2]-q[k+2]) * 60; }
  vel(i, out) { const k = i*NP*3, { p, q } = this; for (let c = 0; c < 3; c++) out[c] = (p[k+c] + p[k+c+6] - q[k+c] - q[k+c+6]) * 30; return out; }

  // spheres: [x,y,z,r] body parts of the gorilla that shove ragdolls around
  step(spheres) {
    const { p, q, len, min, live } = this, L = LINK.length, M = MINS.length; live.length = 0;
    for (let i = 0; i < this.n; i++) {
      if (!this.on[i]) continue; const o = i*NP*3;
      if (this.asleep(i)) { const x = p[o], z = p[o+2]; let w = false; for (const s of spheres) if (s[1] - s[3] < .5 && (s[0]-x)**2 + (s[2]-z)**2 < (s[3]+.5)**2) w = true; if (!w) continue; this.sleep[i] = .4; }
      live.push(i); let mv = 0;
      for (let a = 0; a < NP; a++) { const k = o + a*3; const dp = p[k+1] < this.rad[i*NP+a] + .04 ? .986 : .994; let dx = (p[k]-q[k])*dp, dy = (p[k+1]-q[k+1])*dp, dz = (p[k+2]-q[k+2])*dp; const sp = dx*dx + dy*dy + dz*dz;
        if (sp > .25) { const f = .5/Math.sqrt(sp); dx *= f; dy *= f; dz *= f; } mv += sp;
        q[k] = p[k]; q[k+1] = p[k+1]; q[k+2] = p[k+2]; p[k] += dx; p[k+1] += dy + G*H*H; p[k+2] += dz; }
      if (this.pin[i] < 0 && mv / NP < 2.5e-5) this.sleep[i] += H; else this.sleep[i] = Math.max(0, this.sleep[i] - H*2);
    }
    const cells = this.cells, C = .55; cells.clear();
    for (const i of live) { const o = i*NP*3, key = (Math.floor((p[o]+p[o+9])*.5/C)+512)*1024 + Math.floor((p[o+2]+p[o+11])*.5/C)+512, c = cells.get(key); if (c) c.push(i); else cells.set(key, [i]); }
    for (let it = 0; it < 5; it++) {
      for (const i of live) {
        const o = i*NP*3, pin = this.pin[i];
        for (let l = 0; l < L; l++) { const A = LINK[l][0], Z = LINK[l][1], a = o+A*3, b = o+Z*3, dx = p[b]-p[a], dy = p[b+1]-p[a+1], dz = p[b+2]-p[a+2], d = Math.sqrt(dx*dx+dy*dy+dz*dz) + 1e-6, wa = IM[A], wb = IM[Z], f = (d-len[i*L+l])/d/(wa+wb);
          p[a] += dx*f*wa; p[a+1] += dy*f*wa; p[a+2] += dz*f*wa; p[b] -= dx*f*wb; p[b+1] -= dy*f*wb; p[b+2] -= dz*f*wb; }
        for (let l = 0; l < M; l++) { const a = o+MINS[l][0]*3, b = o+MINS[l][1]*3, dx = p[b]-p[a], dy = p[b+1]-p[a+1], dz = p[b+2]-p[a+2], d2 = dx*dx+dy*dy+dz*dz, m = min[i*M+l];
          if (d2 < m*m) { const d = Math.sqrt(d2)+1e-6, f = (d-m)/d*.35; p[a] += dx*f; p[a+1] += dy*f; p[a+2] += dz*f; p[b] -= dx*f; p[b+1] -= dy*f; p[b+2] -= dz*f; } }
        this.hinges(o, this.limb[i]);
        if (pin >= 0) { const k = o+pin*3; p[k] = this.pinPos[i*3]; p[k+1] = this.pinPos[i*3+1]; p[k+2] = this.pinPos[i*3+2]; }
        for (let a = 0; a < NP; a++) { const k = o+a*3, r = this.rad[i*NP+a];
          if (p[k+1] < r) {
            const hit = (q[k+1]-p[k+1])*60;
            if (it === 0 && a < 5 && hit > this.maxHit[i]) this.maxHit[i] = hit;
            const hx = p[k] - q[k], hz = p[k+2] - q[k+2];
            const fric = hx*hx + hz*hz < 2.5e-4 ? .42 : .14;
            p[k+1] = r; q[k] += hx * fric; q[k+2] += hz * fric;
            if (hit > 3.2 && it === 0) {
              const e = clamp(.18 + (hit - 3.2) * .015, .18, .30);
              q[k+1] = r - hit * e * H;
              if (a < 5) { q[k] -= hx * .08; q[k+2] -= hz * .08; }
            } else {
              q[k+1] = Math.min(q[k+1], r);
            }
          }
          if (pin < 0) for (const s of spheres) { const dx = p[k]-s[0], dy = p[k+1]-s[1], dz = p[k+2]-s[2], R = s[3]+r*.6, d2 = dx*dx+dy*dy+dz*dz; if (d2 < R*R) { const d = Math.sqrt(d2)+1e-6, f = (R-d)/d*.6; p[k] += dx*f; p[k+1] += Math.max(dy*f, -.02); p[k+2] += dz*f; } } }
      }
      if (it & 1) for (const [key, c] of cells) for (const off of [0, 1, 1023, 1024, 1025]) { const e = off ? cells.get(key+off) : c; if (e) for (let a = 0; a < c.length; a++) for (let b = off ? 0 : a+1; b < e.length; b++) this.pair(c[a], e[b]); }
    }
  }
  // torso-vs-torso & head-vs-shoulder spheres with momentum transfer: makes weightier piles
  pair(i, j) {
    const { p, q } = this, a = i*NP*3, b = j*NP*3, z = (this.bulk[i] + this.bulk[j]) * .5, R = .28 * z;
    for (let s = 0; s < 2; s++) for (let t = 0; t < 2; t++) {
      const k = a+s*6, l = b+t*6;
      const dx = (p[l]+p[l+3]-p[k]-p[k+3])*.5, dy = (p[l+1]+p[l+4]-p[k+1]-p[k+4])*.5, dz = (p[l+2]+p[l+5]-p[k+2]-p[k+5])*.5;
      const d2 = dx*dx+dy*dy+dz*dz;
      if (d2 > R*R || d2 < 1e-9) continue;
      const d = Math.sqrt(d2), nx = dx/d, ny = dy/d, nz = dz/d, f = (d-R)/d*.4;
      const lift = dy > 0 ? .012 : -.012;
      for (let c = 0; c < 6; c += 3) { p[k+c] += dx*f; p[k+c+1] += dy*f - lift; p[k+c+2] += dz*f; p[l+c] -= dx*f; p[l+c+1] -= dy*f + lift; p[l+c+2] -= dz*f; }
      const vix = (p[k]-q[k]+p[k+3]-q[k+3])*.5, viy = (p[k+1]-q[k+1]+p[k+4]-q[k+4])*.5, viz = (p[k+2]-q[k+2]+p[k+5]-q[k+5])*.5;
      const vjx = (p[l]-q[l]+p[l+3]-q[l+3])*.5, vjy = (p[l+1]-q[l+1]+p[l+4]-q[l+4])*.5, vjz = (p[l+2]-q[l+2]+p[l+5]-q[l+5])*.5;
      const rv = (vjx-vix)*nx + (vjy-viy)*ny + (vjz-viz)*nz;
      if (rv < 0) {
        const imp = rv * .30;
        for (let c = 0; c < 6; c += 3) { q[k+c] -= nx*imp; q[k+c+1] -= ny*imp; q[k+c+2] -= nz*imp; q[l+c] += nx*imp; q[l+c+1] += ny*imp; q[l+c+2] += nz*imp; }
        if (-rv * 60 > 1.8) { this.sleep[i] = 0; this.sleep[j] = 0; }
      }
    }
    // head vs shoulder midpoint clearance
    const Rh = .22 * z;
    for (let dir = 0; dir < 2; dir++) {
      const hi = dir ? b+12 : a+12, si = dir ? a+6 : b+6;
      const dx = (p[si]+p[si+3])*.5 - p[hi], dy = (p[si+1]+p[si+4])*.5 - p[hi+1], dz = (p[si+2]+p[si+5])*.5 - p[hi+2];
      const d2 = dx*dx+dy*dy+dz*dz;
      if (d2 > Rh*Rh || d2 < 1e-9) continue;
      const f = (Math.sqrt(d2)-Rh)/Math.sqrt(d2)*.35;
      p[hi] += dx*f; p[hi+1] += dy*f; p[hi+2] += dz*f;
      p[si] -= dx*f*.5; p[si+1] -= dy*f*.5; p[si+2] -= dz*f*.5;
      p[si+3] -= dx*f*.5; p[si+4] -= dy*f*.5; p[si+5] -= dz*f*.5;
    }
  }
  // knees only fold back, elbows only fold forward, head won't snap back, arms clear chest
  hinges(o, L = 1) {
    const p = this.p, xx = p[o]-p[o+3], xy = p[o+1]-p[o+4], xz = p[o+2]-p[o+5], ux = p[o+6]+p[o+9]-p[o]-p[o+3], uy = p[o+7]+p[o+10]-p[o+1]-p[o+4], uz = p[o+8]+p[o+11]-p[o+2]-p[o+5];
    let fx = xy*uz-xz*uy, fy = xz*ux-xx*uz, fz = xx*uy-xy*ux; const l = 1/(Math.hypot(fx, fy, fz)+1e-6); fx *= l; fy *= l; fz *= l;
    const mid = (k, a, c) => (p[k]-(p[a]+p[c])*.5)*fx + (p[k+1]-(p[a+1]+p[c+1])*.5)*fy + (p[k+2]-(p[a+2]+p[c+2])*.5)*fz;
    const push = (k, d) => { p[k] += fx*d; p[k+1] += fy*d; p[k+2] += fz*d; };
    for (let s = 0; s < 2; s++) { const h = o+s*3, k = o+27+s*3, a = o+33+s*3, S = o+6+s*3, e = o+15+s*3, w = o+21+s*3;
      let d = mid(k, h, a); if (d < .01*L) { d = (.01*L-d)*.35; push(k, d); push(a, -d); }
      d = mid(k, h, h); if (d < -.14*L) push(k, (-.14*L-d)*.5);
      d = mid(e, S, w); if (d > -.005*L) { d = (-.005*L-d)*.3; push(e, d); push(w, -d); } }
    // Head/neck anti-hyperextension
    const ul = 1/(Math.hypot(ux, uy, uz)+1e-6), tx = ux*ul, ty = uy*ul, tz = uz*ul;
    const sx = (p[o+6]+p[o+9])*.5, sy = (p[o+7]+p[o+10])*.5, sz = (p[o+8]+p[o+11])*.5;
    const h = o+12, hdx = p[h]-sx, hdy = p[h+1]-sy, hdz = p[h+2]-sz;
    const hUp = hdx*tx + hdy*ty + hdz*tz;
    if (hUp < .08*L) { const c = (.08*L-hUp)*.45; p[h] += tx*c; p[h+1] += ty*c; p[h+2] += tz*c; }
    const hFwd = hdx*fx + hdy*fy + hdz*fz;
    if (hFwd < -.14*L) { push(h, (-.14*L-hFwd)*.45); }
    // Arm-vs-torso clearance so elbows & wrists splay outside the chest
    const cx = sx*.65 + (p[o]+p[o+3])*.175, cy = sy*.65 + (p[o+1]+p[o+4])*.175, cz = sz*.65 + (p[o+2]+p[o+5])*.175;
    const rc = .20 * L, rc2 = rc*rc;
    for (const a of [5, 6, 7, 8]) {
      const k = o + a*3, dx = p[k]-cx, dy = p[k+1]-cy, dz = p[k+2]-cz, d2 = dx*dx+dy*dy+dz*dz;
      if (d2 < rc2 && d2 > 1e-8) { const d = Math.sqrt(d2), f = (rc-d)/d*.45; p[k] += dx*f; p[k+1] += dy*f; p[k+2] += dz*f; }
    }
  }
  // read particles back as canonical bone quaternions + pelvis position
  toPose(i, Q, qo, pos) {
    const p = this.p, o = i*NP*3, hx = (p[o]+p[o+3])/2, hy = (p[o+1]+p[o+4])/2, hz = (p[o+2]+p[o+5])/2, sx = (p[o+6]+p[o+9])/2, sy = (p[o+7]+p[o+10])/2, sz = (p[o+8]+p[o+11])/2;
    pos[0] = hx; pos[1] = hy; pos[2] = hz; let ux = sx-hx, uy = sy-hy, uz = sz-hz, l = 1/(Math.hypot(ux, uy, uz)+1e-6); ux *= l; uy *= l; uz *= l;
    const px = p[o]-p[o+3], py = p[o+1]-p[o+4], pz = p[o+2]-p[o+5], cx = p[o+6]-p[o+9], cy = p[o+7]-p[o+10], cz = p[o+8]-p[o+11], q = b => qo+b*4;
    qframe(Q, q(B.pelvis), ux, uy, uz, px, py, pz); qframe(Q, q(B.chest), ux, uy, uz, cx, cy, cz); qframe(Q, q(B.spine), ux, uy, uz, px+cx, py+cy, pz+cz);
    const h = o+12; let nx = p[h]-sx, ny = p[h+1]-sy, nz = p[h+2]-sz; l = 1/(Math.hypot(nx, ny, nz)+1e-6); nx *= l; ny *= l; nz *= l;
    let mx = nx+ux, my = ny+uy, mz = nz+uz; l = 1/(Math.hypot(mx, my, mz)+1e-6); qframe(Q, q(B.neck), mx*l, my*l, mz*l, cx, cy, cz); qframe(Q, q(B.head), nx, ny, nz, cx, cy, cz);
    const cp = (a, b) => { for (let k = 0; k < 4; k++) Q[q(b)+k] = Q[q(a)+k]; }; cp(B.head, B.jaw);
    for (let s = 0; s < 2; s++) {
      limb(p, o+s*3, o+27+s*3, o+33+s*3, px, py, pz, 1, Q, q(s ? B.thighR : B.thighL), q(s ? B.shinR : B.shinL));
      limb(p, o+6+s*3, o+15+s*3, o+21+s*3, cx, cy, cz, -1, Q, q(s ? B.uarmR : B.uarmL), q(s ? B.farmR : B.farmL));
      cp(s ? B.shinR : B.shinL, s ? B.footR : B.footL); cp(s ? B.farmR : B.farmL, s ? B.handR : B.handL);
    }
  }
}
// two-segment limb -> frames whose X axis is the hinge (when bent) or the torso's side axis (when straight)
function limb(p, a, b, c, rx, ry, rz, sg, Q, q1, q2) {
  let ax = p[a]-p[b], ay = p[a+1]-p[b+1], az = p[a+2]-p[b+2], bx = p[b]-p[c], by = p[b+1]-p[c+1], bz = p[b+2]-p[c+2];
  let l = 1/(Math.hypot(ax, ay, az)+1e-6); ax *= l; ay *= l; az *= l; l = 1/(Math.hypot(bx, by, bz)+1e-6); bx *= l; by *= l; bz *= l; l = 1/(Math.hypot(rx, ry, rz)+1e-6); rx *= l; ry *= l; rz *= l;
  const hx = (ay*bz-az*by)*sg, hy = (az*bx-ax*bz)*sg, hz = (ax*by-ay*bx)*sg, m = Math.hypot(hx, hy, hz), w = hx*rx+hy*ry+hz*rz > -.1*m ? clamp((m-.1)*3, 0, 1) : 0;
  if (w > 0) { rx = rx*(1-w)+hx/m*w; ry = ry*(1-w)+hy/m*w; rz = rz*(1-w)+hz/m*w; }
  qframe(Q, q1, ax, ay, az, rx, ry, rz); qframe(Q, q2, bx, by, bz, rx, ry, rz);
}
