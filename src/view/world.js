// The clearing: a splat-mapped 3D displaced mud pit, instanced shockwave-reactive grass, and a wall of jungle.
import * as THREE from 'three';
import { vrnd as rnd, vpick as pick, clamp, smooth } from '../sim/math.js?v=5cb7b3e';
import { GroundField, GROUND_SPAN, WAVE_GLSL } from './ground.js?v=5cb7b3e';
const { sin, cos, PI, hypot, max, min, abs, sign } = Math;
let seed = 7; const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const tex = (u, srgb = true, rep = true) => new Promise((ok, no) => new THREE.TextureLoader().load(u, t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; ok(t); }, undefined, no));
const hash = (x, y) => { const s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f*f*(3-2*f); g = g*g*(3-2*g); return (hash(i, j)*(1-f) + hash(i+1, j)*f)*(1-g) + (hash(i, j+1)*(1-f) + hash(i+1, j+1)*f)*g; };
const fbm = (x, y) => noise(x, y)*.5 + noise(x*2.1+9, y*2.1)*.28 + noise(x*4.3, y*4.3+5)*.15 + noise(x*9, y*9)*.07;
// 0 grass .. 1 mud; and puddles
export const mudAt = (x, z) => smooth(.44, .62, 1.02 - hypot(x * .95, z) / 17 + (fbm(x*.22+30, z*.22+30) - .5) * 1.15);
export const wetAt = (x, z) => smooth(.60, .68, fbm(x*.3+80, z*.3+11)) * mudAt(x, z) * smooth(15, 9, hypot(x, z));

const DISP_GLSL = `
uniform sampler2D tDisp;
${WAVE_GLSL}
float dispH(vec2 w) {
  float e = clamp((22.5 - max(abs(w.x), abs(w.y))) / 1.5, 0.0, 1.0);
  float h = (texture2D(tDisp, clamp(w / ${GROUND_SPAN}.0 + 0.5, 0.0, 1.0)).r - 128.0 / 255.0) * 1.10 * e;
  return h + waveH(w);
}
`;

const FOL_WAVE_GLSL = `
${WAVE_GLSL}
vec3 wavePush(vec2 b, float h) {
  vec3 off = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 wp = uWPos[i];
    vec4 pr = uWPar[i];
    if (pr.w < 0.5 || wp.w <= 0.001) continue;
    vec2 d = b - wp.xy;
    float dist = length(d) + 0.001;
    float dr = dist - wp.z;
    float iw = 1.0 / max(pr.x * 1.35, 0.15);
    float f = exp(-(dr * dr) * (iw * iw)) * wp.w * pr.z;
    vec2 dir = d / dist;
    off.xz += dir * f * min(h, 4.0) * 0.22;
    off.y -= f * min(h, 4.0) * 0.06;
  }
  return off;
}
`;

const SUN_DIR = new THREE.Vector3(11, 24, 9).normalize();

function leafTexture() { // one big tropical leaf, drawn: midrib, veins, torn edge
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, '#2a6318'); g.addColorStop(.48, '#1e4c12'); g.addColorStop(.5, '#6d8c32'); g.addColorStop(.52, '#1a420e'); g.addColorStop(1, '#2f6c1b');
  x.fillStyle = g; x.beginPath(); x.moveTo(128, 510); for (const s of [-1, 1]) { for (let i = 0; i <= 40; i++) { const t = s < 0 ? i/40 : 1 - i/40, w = Math.pow(sin(PI * Math.pow(t, .8)), .62) * 116 * (1 - (R() < .16 ? R(.35) : 0)); x.lineTo(128 + s*w, 505 - t*500); } } x.fill();
  x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 46; i++) { const y = 505 - i*11.5; for (const s of [-1, 1]) { x.strokeStyle = i & 1 ? 'rgba(12,30,4,.36)' : 'rgba(115,150,55,.18)'; x.lineWidth = 2; x.beginPath(); x.moveTo(128, y); x.quadraticCurveTo(128+s*60, y-22, 128+s*125, y-58); x.stroke(); } }
  for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(${55+R(40)|0},${45+R(30)|0},14,.32)`; x.beginPath(); x.arc(R(256), R(512), R(2, 9), 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function foliage(geo, map, list, wind, time, field, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: .45, side: THREE.DoubleSide, roughness: o.rough ?? .68 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uT: time, uWPos: field.uWPos, uWPar: field.uWPar, uSunDir: { value: SUN_DIR } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uT;\nuniform vec3 uSunDir;\nvarying float vWorldY;\nvarying vec3 vSunV;\n' + FOL_WAVE_GLSL)
      .replace('#include <project_vertex>', `vec4 wp = instanceMatrix * vec4(transformed, 1.); float ph = instanceMatrix[3].x*.7 + instanceMatrix[3].z*.9; float k = ${wind.toFixed(3)} * position.y; wp.xyz += vec3(sin(uT*1.3+ph), .4*sin(uT*1.9+ph*1.7), cos(uT*1.1+ph)) * k; wp.xyz += wavePush(instanceMatrix[3].xz, max(0.0, wp.y)); vWorldY = wp.y; vSunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); vec4 mvPosition = modelViewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`);
    // Directional backlit subsurface translucency + grounded height AO (no flat neon glow)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;\nvarying vec3 vSunV;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(mix(normal, (viewMatrix*vec4(0.,1.,0.,0.)).xyz, .24));')
      .replace('#include <emissivemap_fragment>', `float hAO = smoothstep(-0.3, 4.2, vWorldY); diffuseColor.rgb *= mix(0.42, 1.0, hAO); float back = pow(clamp(dot(-normalize(vViewPosition), vSunV), 0.0, 1.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.75, 0.92, 0.30) * (back * ${(o.glow ?? .26).toFixed(3)} * (0.45 + 0.55 * hAO) + mix(0.015, 0.065, hAO));`);
  };
  const me = new THREE.InstancedMesh(geo, m, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  list.forEach((l, i) => { e.set(l.rx || 0, l.ry || 0, l.rz || 0, 'YXZ'); q.setFromEuler(e); M.compose(p.set(l.x, l.y, l.z), q, sc.set(l.s, l.sy || l.s, l.s)); me.setMatrixAt(i, M); me.setColorAt(i, c.setRGB(...l.c)); }); me.frustumCulled = false; me.receiveShadow = !!o.recv; me.castShadow = !!o.cast; return me;
}

const warpGroundCoord = u => {
  const a = abs(u);
  if (a <= 0.82) return (u / 0.82) * 21.5;
  const t = (a - 0.82) / 0.18;
  return sign(u) * (21.5 + 23.5 * (0.20 * t + 0.80 * t * t));
};

export async function buildWorld(scene, q) {
  const [grass, dirt, dirtN, bark, ash, oak] = await Promise.all([tex('./assets/grass.webp'), tex('./assets/dirt.webp'), tex('./assets/dirt_n.webp', false), tex('./assets/bark.webp'), tex('./assets/leaf_ash.webp', true, false), tex('./assets/leaf_oak.webp', true, false)]);
  const time = { value: 0 }, group = new THREE.Group(); scene.add(group);
  const field = new GroundField();
  const N = 256, SZ = 64, md = new Uint8Array(N*N*4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i/(N-1)-.5)*SZ, z = (j/(N-1)-.5)*SZ, k = (j*N+i)*4;
    md[k] = mudAt(x, z)*255; md[k+1] = wetAt(x, z)*255; md[k+2] = fbm(x*.5, z*.5)*255; md[k+3] = 255;
  }
  const mask = new THREE.DataTexture(md, N, N); mask.magFilter = mask.minFilter = THREE.LinearFilter; mask.needsUpdate = true;

  // Subdivided 3D displaced ground (dense ~0.36m spacing across playable clearing, eases smoothly to ±45m)
  const seg = q.groundSeg || 120;
  const geo = new THREE.PlaneGeometry(2, 2, seg, seg).rotateX(-PI / 2);
  const ps = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < ps.count; i++) {
    const wx = warpGroundCoord(ps.getX(i));
    const wz = warpGroundCoord(ps.getZ(i));
    ps.setXYZ(i, wx, 0, wz);
    uv.setXY(i, wx * 0.3, wz * 0.3);
  }
  geo.computeBoundingSphere();

  const gm = new THREE.MeshStandardMaterial({ map: dirt, roughness: 1, normalMap: dirtN }); gm.normalScale.set(1.6, 1.6);
  gm.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tG: { value: grass }, tM: { value: mask }, tDisp: { value: field.tex }, uWPos: field.uWPos, uWPar: field.uWPar });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vW;\n' + DISP_GLSL)
      .replace('#include <beginnormal_vertex>', `
        vec3 objectNormal = vec3(normal);
        {
          float eps = 0.24;
          float h0 = dispH(position.xz);
          float hx1 = dispH(position.xz + vec2(eps, 0.0));
          float hz1 = dispH(position.xz + vec2(0.0, eps));
          objectNormal = normalize(vec3((h0 - hx1) / eps, 1.0, (h0 - hz1) / eps));
        }
      `)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position.xz;\ntransformed.y += dispH(vW);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D tG, tM; float wet, gRim, gH;\n' + DISP_GLSL)
      .replace('#include <map_fragment>', `
        vec2 w = vW;
        vec4 mk = texture2D(tM, w/${SZ}.0 + 0.5);
        float inDisp = clamp((23.5 - max(abs(w.x), abs(w.y))) / 1.5, 0.0, 1.0);
        vec4 dp = texture2D(tDisp, clamp(w / ${GROUND_SPAN}.0 + 0.5, 0.0, 1.0));
        gH = (dp.r - 128.0 / 255.0) * 1.10 * inDisp;
        float sr = dp.g * inDisp;
        float seep = dp.b * inDisp;
        gRim = dp.a * inDisp;
        vec3 d1 = texture2D(map, w * 0.30).rgb, d2 = texture2D(map, w.yx * 0.083 + 0.3).rgb;
        vec3 dt = d1 * (0.45 + d2 * 6.0) * vec3(2.25, 1.75, 1.25);
        vec3 gr = texture2D(tG, w * 0.35).rgb * (0.6 + texture2D(tG, w * 0.07).g * 4.2) * vec3(1.02, 1.38, 0.48);
        float m = smoothstep(0.32, 0.64, mk.r + (d1.r - 0.13) * 1.6 + sr * 1.15 + gRim * 0.65);
        vec3 c = mix(gr, dt, m);
        // Freshly turned dark loam in bowl & sunlit dry crumble on raised earthen berm
        c = mix(c, c * vec3(0.62, 0.56, 0.48), sr * 0.65);
        c = mix(c, c * vec3(1.18, 1.08, 0.96), gRim * (0.45 + 0.55 * d1.r) * 0.45);
        // Cavity darkening inside deep crater bowls
        c *= 1.0 - max(0.0, -gH) * 1.35;
        wet = smoothstep(0.25, 0.80, mk.g + (d1.g - 0.1) * 0.8 + seep * 0.85);
        c *= mix(1.0, 0.30, wet);
        c *= 1.0 - sr * 0.25;
        c *= 0.72 + mk.b * 0.55;
        diffuseColor.rgb = c;
      `)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        {
          float eps = 0.18;
          float h0 = gH + waveH(vW);
          float hx1 = dispH(vW + vec2(eps, 0.0));
          float hz1 = dispH(vW + vec2(0.0, eps));
          // Extra chunky micro-lump tilt on freshly displaced earthen rims
          float l1 = sin(vW.x * 13.7 + vW.y * 9.3) * 0.048 * gRim;
          float l2 = cos(vW.x * 11.1 - vW.y * 14.9) * 0.048 * gRim;
          vec3 wn = normalize(vec3((h0 - hx1) / eps + l1, 1.0, (h0 - hz1) / eps + l2));
          vec3 dn = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          normal = dn;
          nonPerturbedNormal = dn;
        }
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.95, 0.99, gRim * 0.6), 0.07, wet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, wet * 0.93));');
  };
  const ground = new THREE.Mesh(geo, gm);
  ground.receiveShadow = true;
  ground.frustumCulled = false;
  group.add(ground);

  // Terrain-following, crater-crushed, shockwave-reactive grass
  const blade = new THREE.BufferGeometry(), bp = [], bn = [], bi = [];
  for (let k = 0; k < 7; k++) { const a = R(6.28), r = R(.13), h = R(.55, 1), lean = R(.1, .45), x = cos(a)*r, z = sin(a)*r, w = .018, d = R(6.28), dx = cos(d), dz = sin(d), n = bp.length/3; bp.push(x-dz*w, 0, z+dx*w, x+dz*w, 0, z-dx*w, x+dx*lean*.35-dz*w*.7, h*.6, z+dz*lean*.35+dx*w*.7, x+dx*lean*.35+dz*w*.7, h*.6, z+dz*lean*.35-dx*w*.7, x+dx*lean, h, z+dz*lean); for (let i = 0; i < 5; i++) bn.push(0, 1, 0); bi.push(n, n+1, n+2, n+1, n+3, n+2, n+2, n+3, n+4); }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3)); blade.setIndex(bi);
  const gl = []; for (let i = 0; i < 40000 && gl.length < q.grass; i++) { const a = R(6.28), r = Math.sqrt(R())*25, x = cos(a)*r, z = sin(a)*r, m = mudAt(x, z); if (m > .55 || R() < m*1.3) continue; const t = R(), s = R(.22, .50) * (r > 17 ? 1.5 : 1); gl.push({ x, y: 0, z, ry: R(6.28), s: s*1.3, sy: s, c: [.07+t*.09, .15+t*.11, .02+t*.018] }); }
  const gmt = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .6 }); const pushU = { value: new THREE.Vector4(0, 0, 0, 1.4) };
  gmt.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uT: time, uP: pushU, tDisp: { value: field.tex }, uWPos: field.uWPos, uWPar: field.uWPar });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uT; uniform vec4 uP; varying float vH;\n' + DISP_GLSL)
      .replace('#include <project_vertex>', `
        vH = position.y;
        vec4 wp = instanceMatrix * vec4(transformed, 1.0);
        vec2 b = instanceMatrix[3].xz;
        float k = position.y * position.y;
        float gh = dispH(b);
        vec4 dp = texture2D(tDisp, clamp(b / ${GROUND_SPAN}.0 + 0.5, 0.0, 1.0));
        float crush = smoothstep(0.22, 0.85, dp.g);
        wp.xz += k * 0.07 * vec2(sin(uT * 2.0 + b.x * 1.1 + b.y * 0.6), cos(uT * 1.7 + b.y));
        vec2 d = b - uP.xy; float l = length(d) + 0.001, f = smoothstep(uP.w, 0.2, l) * (1.0 - uP.z);
        wp.xz += d / l * f * k * 0.35;
        float bendY = 1.0 - f * 0.75;
        // Shockwave rings flatten and whip blades outward
        for (int i = 0; i < 4; i++) {
          vec4 wvp = uWPos[i];
          vec4 wpr = uWPar[i];
          if (wpr.w < 0.5 || wvp.w <= 0.001) continue;
          vec2 wd = b - wvp.xy;
          float wl = length(wd) + 0.001;
          float wdr = wl - wvp.z;
          float iw = 1.0 / max(wpr.x, 0.1);
          float wf = exp(-(wdr * wdr) * (iw * iw)) * wvp.w * wpr.z;
          wp.xz += (wd / wl) * min(wf, 1.6) * k * 0.55;
          bendY *= 1.0 - min(wf * 0.55, 0.82);
        }
        // Mud scars/craters crush grass down into the dirt
        bendY *= 1.0 - crush * 0.88;
        wp.y = wp.y * max(0.08, bendY) + gh;
        vec4 mvPosition = modelViewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
      `);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .28 + vH*1.05;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); vec3 nonPerturbedNormal = normal;');
  };
  const gi = new THREE.InstancedMesh(blade, gmt, gl.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  gl.forEach((l, i) => { M.compose(new THREE.Vector3(l.x, 0, l.z), Q.setFromAxisAngle(Y, l.ry), new THREE.Vector3(l.s, l.sy, l.s)); gi.setMatrixAt(i, M); gi.setColorAt(i, C.setRGB(...l.c)); });
  gi.frustumCulled = false; gi.receiveShadow = true; group.add(gi);

  // jungle (ambient clods moved to dynamic Debris system in src/view/debris.js)
  const cross = (() => { const a = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), b = a.clone().rotateY(PI/2), p = [...a.attributes.position.array, ...b.attributes.position.array], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([...a.attributes.normal.array, ...b.attributes.normal.array], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([...a.attributes.uv.array, ...b.attributes.uv.array], 2)); g.setIndex([0,2,1,2,3,1,4,6,5,6,7,5]); return g; })();
  const mk = (n, r0, r1, y0, y1, s0, s1, dark) => Array.from({ length: n }, () => { const a = R(6.28), t = R(), r = r0 + (r1-r0)*t, h = R(), y = y0 + (y1-y0)*h*(.35 + t*.65), l = R(.52, .94) * (1 - t*dark) * (.68 + .32 * min(1, y / 5.5)); return { x: cos(a)*r, z: sin(a)*r, y, ry: R(6.28), rx: R(-.5, .7), rz: R(-.9, .9), s: R(s0, s1), c: [l*.64, l*.82, l*.38] }; });
  group.add(foliage(cross, ash, mk(q.leaves, 20.6, 28, -.3, 6.5, 1.5, 3.3, .52), .035, time, field, { glow: .32 }), foliage(cross, oak, mk(q.leaves*.8|0, 21, 29, 0, 9, 1.8, 3.9, .58), .035, time, field, { glow: .26 }), foliage(cross, ash, mk(q.leaves*.5|0, 19.5, 31, 8.5, 15, 3, 5.5, .24), .04, time, field, { glow: .24, cast: true }));
  const strip = new THREE.PlaneGeometry(.55, 1, 4, 9); strip.translate(0, .5, 0); { const p = strip.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setXYZ(i, x, y*.9 - y*y*y*.45, y*y*.62 + Math.abs(x)*.22*(1-y*.5)); } strip.computeVertexNormals(); }
  const big = []; for (let k = 0; k < q.plants; k++) { const a = k/q.plants*6.283 + R(.12), r = R(19.6, 24.5), x = cos(a)*r, z = sin(a)*r, h = R(1.3, 3.4), n = 6 + R(5)|0, l = R(.50, .86); for (let i = 0; i < n; i++) big.push({ x, y: R(.0, .25)*h, z, ry: i/n*6.28 + R(.5), rx: R(.05, .75), rz: R(-.2, .2), s: h*R(.8, 1.15), c: [l*R(.62, .80), l*R(.72, .88), l*R(.30, .42)] }); }
  group.add(foliage(strip, leafTexture(), big, .03, time, field, { glow: .28, rough: .46, recv: true }));
  const tg = new THREE.CylinderGeometry(.34, .55, 22, 11, 8, true); { const p = tg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i)+11, a = Math.atan2(p.getZ(i), p.getX(i)), f = 1 + Math.exp(-y*.9)*(.75+.45*sin(a*5)); p.setXYZ(i, p.getX(i)*f + sin(y*.35)*.18, y, p.getZ(i)*f); } tg.computeVertexNormals(); const u = tg.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i)*2, u.getY(i)*9); }
  const tr = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ map: bark, roughness: .95 }), 46); for (let i = 0; i < 46; i++) { const a = i*2.4 + R(.4), r = R(21.5, 33), s = R(.6, 1.7); M.compose(new THREE.Vector3(cos(a)*r, -.1, sin(a)*r), Q.setFromEuler(new THREE.Euler(R(-.07, .07), R(6), R(-.07, .07))), new THREE.Vector3(s, 1, s)); tr.setMatrixAt(i, M); tr.setColorAt(i, C.setScalar(R(.45, 1.1))); } tr.castShadow = true; tr.frustumCulled = false; group.add(tr);
  const bc = document.createElement('canvas'); bc.width = 1024; bc.height = 256; const bx = bc.getContext('2d'), bg = bx.createLinearGradient(0, 0, 0, 256); bg.addColorStop(0, '#6e8c58'); bg.addColorStop(.25, '#2a4d1e'); bg.addColorStop(.6, '#10240b'); bg.addColorStop(1, '#071105'); bx.fillStyle = bg; bx.fillRect(0, 0, 1024, 256); for (let i = 0; i < 2600; i++) { const y = R(256), b = R() * (1 - y/300); bx.fillStyle = `rgba(${18+b*72|0},${36+b*96|0},${10+b*28|0},.38)`; bx.beginPath(); bx.ellipse(R(1024), y, R(3, 16), R(3, 9), R(3), 0, 7); bx.fill(); } const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace; bt.wrapS = THREE.RepeatWrapping; bt.repeat.x = 3;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 26, 40, 1, true).translate(0, 11, 0), new THREE.MeshBasicMaterial({ map: bt, side: THREE.BackSide, fog: false })); group.add(wall);

  const sun = new THREE.DirectionalLight(0xfff0cf, 4.2); sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); const sh = sun.shadow.camera; sh.left = sh.bottom = -15; sh.right = sh.top = 15; sh.near = 1; sh.far = 60; sun.shadow.bias = -.0006; sun.shadow.normalBias = .035; sun.shadow.intensity = .88; scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xcfe3b8, 0x3a2b18, .55), fog = new THREE.Fog(0x5a764e, 20, 74), skyCol = new THREE.Color(0x9fb886); scene.add(hemi); scene.fog = fog; scene.background = skyCol;
  return {
    time,
    push: pushU,
    sun,
    group,
    field,
    follow(x, z) { const t = 30 / q.shadow * 8; x = Math.round(x/t)*t; z = Math.round(z/t)*t; sun.target.position.set(x, 0, z); sun.position.set(x + 11, 24, z + 9); },
    update(dt) { field.update(dt); },
    crater(x, z, opts) { field.crater(x, z, opts); },
    divot(x, z, opts) { field.divot(x, z, opts); },
    footprint(x, z, r, d, w) { field.footprint(x, z, r, d, w); },
    shockwave(x, z, opts) { field.shockwave(x, z, opts); },
    heightAt(x, z) { return field.heightAt(x, z); },
    normalAt(x, z, out) { return field.normalAt(x, z, out); },
    stamp(x, z, r, a = .5) { field.stamp(x, z, r, a); },
    clear() { field.clear(); },
    mudAt, wetAt,
    // level 2 swaps this world out for the glacier (glacier.js has the same interface)
    show(on) { group.visible = sun.visible = hemi.visible = on; if (on) { scene.fog = fog; scene.background = skyCol; } },
  };
}
