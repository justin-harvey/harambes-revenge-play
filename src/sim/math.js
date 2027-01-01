// Tiny array-based vector/quaternion helpers. Quats are [x,y,z,w] at an offset in a Float32Array.
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
// Simulation randomness is seeded (same seed + same input = same fight). Visual code must use vrnd/vpick so that
// drawing more dust can never change who wins.
let S = 1; export const seedRng = s => { S = s >>> 0; }; export const rngState = () => S;
export const random = () => { S = (S + 0x6D2B79F5) >>> 0; let t = Math.imul(S ^ S >>> 15, 1 | S); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const rnd = (a = 1, b) => b === undefined ? random() * a : a + random() * (b - a);
export const pick = a => a[random() * a.length | 0];
export const vrnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const vpick = a => a[Math.random() * a.length | 0];
export const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
export function qmul(o, oi, a, ai, b, bi) {
  const ax = a[ai], ay = a[ai+1], az = a[ai+2], aw = a[ai+3], bx = b[bi], by = b[bi+1], bz = b[bi+2], bw = b[bi+3];
  o[oi] = ax*bw + aw*bx + ay*bz - az*by; o[oi+1] = ay*bw + aw*by + az*bx - ax*bz;
  o[oi+2] = az*bw + aw*bz + ax*by - ay*bx; o[oi+3] = aw*bw - ax*bx - ay*by - az*bz;
}
// out = q * v
export function qrot(o, oi, q, qi, x, y, z) {
  const a = q[qi], b = q[qi+1], c = q[qi+2], w = q[qi+3], tx = 2*(b*z - c*y), ty = 2*(c*x - a*z), tz = 2*(a*y - b*x);
  o[oi] = x + w*tx + b*tz - c*ty; o[oi+1] = y + w*ty + c*tx - a*tz; o[oi+2] = z + w*tz + a*ty - b*tx;
}
// Euler, applied Y * X * Z (yaw, then pitch, then roll)
export function qeuler(o, i, x, y, z) {
  const a = Math.cos(x/2), b = Math.sin(x/2), c = Math.cos(y/2), d = Math.sin(y/2), e = Math.cos(z/2), f = Math.sin(z/2);
  o[i] = c*b*e + d*a*f; o[i+1] = d*a*e - c*b*f; o[i+2] = c*a*f - d*b*e; o[i+3] = c*a*e + d*b*f;
}
// quaternion from an orthonormal basis given as three column vectors
export function qbasis(o, i, xx, xy, xz, yx, yy, yz, zx, zy, zz) {
  const t = xx + yy + zz; let s;
  if (t > 0) { s = .5 / Math.sqrt(t + 1); o[i+3] = .25/s; o[i] = (yz - zy)*s; o[i+1] = (zx - xz)*s; o[i+2] = (xy - yx)*s; }
  else if (xx > yy && xx > zz) { s = 2*Math.sqrt(1 + xx - yy - zz); o[i+3] = (yz - zy)/s; o[i] = .25*s; o[i+1] = (yx + xy)/s; o[i+2] = (zx + xz)/s; }
  else if (yy > zz) { s = 2*Math.sqrt(1 + yy - xx - zz); o[i+3] = (zx - xz)/s; o[i] = (yx + xy)/s; o[i+1] = .25*s; o[i+2] = (zy + yz)/s; }
  else { s = 2*Math.sqrt(1 + zz - xx - yy); o[i+3] = (xy - yx)/s; o[i] = (zx + xz)/s; o[i+1] = (zy + yz)/s; o[i+2] = .25*s; }
}
// basis whose Y axis is y (unit) and whose X axis is as close as possible to (x,0..)
export function qframe(o, i, yx, yy, yz, xx, xy, xz) {
  const d = xx*yx + xy*yy + xz*yz; xx -= d*yx; xy -= d*yy; xz -= d*yz; let l = Math.hypot(xx, xy, xz);
  if (l < 1e-5) { if (Math.abs(yx) < .9) { xx = 1 - yx*yx; xy = -yx*yy; xz = -yx*yz; } else { xx = -yy*yx; xy = 1 - yy*yy; xz = -yy*yz; } l = Math.hypot(xx, xy, xz); }
  xx /= l; xy /= l; xz /= l;
  qbasis(o, i, xx, xy, xz, yx, yy, yz, xy*yz - xz*yy, xz*yx - xx*yz, xx*yy - xy*yx);
}
export function qnlerp(o, i, a, ai, b, bi, t) {
  const s = a[ai]*b[bi] + a[ai+1]*b[bi+1] + a[ai+2]*b[bi+2] + a[ai+3]*b[bi+3] < 0 ? -t : t, r = 1 - t; let l = 0;
  for (let k = 0; k < 4; k++) { o[i+k] = a[ai+k]*r + b[bi+k]*s; l += o[i+k]**2; } l = 1/Math.sqrt(l); for (let k = 0; k < 4; k++) o[i+k] *= l;
}
// three texels (3x4 row-major) of M = T(p) * R(q) * S(s) * T(-rest)
export function skinMat(o, i, q, qi, s, px, py, pz, rx, ry, rz) {
  const x = q[qi], y = q[qi+1], z = q[qi+2], w = q[qi+3];
  const a = (1-2*(y*y+z*z))*s, b = 2*(x*y-z*w)*s, c = 2*(x*z+y*w)*s, d = 2*(x*y+z*w)*s, e = (1-2*(x*x+z*z))*s, f = 2*(y*z-x*w)*s, g = 2*(x*z-y*w)*s, h = 2*(y*z+x*w)*s, k = (1-2*(x*x+y*y))*s;
  o[i] = a; o[i+1] = b; o[i+2] = c; o[i+3] = px - a*rx - b*ry - c*rz;
  o[i+4] = d; o[i+5] = e; o[i+6] = f; o[i+7] = py - d*rx - e*ry - f*rz;
  o[i+8] = g; o[i+9] = h; o[i+10] = k; o[i+11] = pz - g*rx - h*ry - k*rz;
}
