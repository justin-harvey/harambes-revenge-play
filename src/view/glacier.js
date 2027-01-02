// Level 2, the penguin glacier: a snow bowl with polished ice, ice cliffs, the concrete wall of his own exhibit behind him
// (jungle spilling over the top), and the staff door out. Same interface as world.js, so main.js can swap one for the other.
// Stand-in art, all built in code: the art team can replace any of it.
import * as THREE from 'three';
import { smooth } from '../sim/math.js?v=fa1484d';
import { LEVELS } from '../sim/rules.js?v=fa1484d';
import { GroundField, GROUND_SPAN, WAVE_GLSL } from './ground.js?v=fa1484d';
const { sin, cos, PI, hypot, max, min, abs, sign, atan2 } = Math;
let seed = 11; const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const hash = (x, y) => { const s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f*f*(3-2*f); g = g*g*(3-2*g); return (hash(i, j)*(1-f) + hash(i+1, j)*f)*(1-g) + (hash(i, j+1)*(1-f) + hash(i+1, j+1)*f)*g; };
const fbm = (x, y) => noise(x, y)*.5 + noise(x*2.1+9, y*2.1)*.28 + noise(x*4.3, y*4.3+5)*.15 + noise(x*9, y*9)*.07;
const DOOR = LEVELS[2].door, DOOR_Z = DOOR.z + 2.3;   // the wall the door is set in, just outside his reach
// polished ice: 0 snow .. 1 ice. Frozen pools, worn glossy where the penguins toboggan
export const iceAt = (x, z) => smooth(.56, .66, fbm(x * .11 + 40, z * .11 + 7) + .08 * sin(x * .35 + z * .12)) * smooth(19.5, 16, hypot(x, z));
const warp = u => { const a = abs(u); if (a <= .82) return u / .82 * 21.5; const t = (a - .82) / .18; return sign(u) * (21.5 + 23.5 * (.2 * t + .8 * t * t)); };
const DISP = `uniform sampler2D tDisp;\n${WAVE_GLSL}\nfloat dispH(vec2 w) { float e = clamp((22.5 - max(abs(w.x), abs(w.y))) / 1.5, 0.0, 1.0); return (texture2D(tDisp, clamp(w / ${GROUND_SPAN}.0 + 0.5, 0.0, 1.0)).r - 128.0 / 255.0) * 0.9 * e + waveH(w); }\n`;

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
// a lumpy, faceted chunk of ice rock
function rockGeo(k) { const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = .78 + .45 * noise(x * 1.7 + k * 5, y * 1.7 + z * 1.3 + k); p.setXYZ(i, x * n, max(-.35, y) * n, z * n); } g.computeVertexNormals(); return g; }

export async function buildGlacier(scene, q) {
  const time = { value: 0 }, group = new THREE.Group(); group.visible = false; scene.add(group); const field = new GroundField();
  const N = 256, SZ = 64, md = new Uint8Array(N*N*4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i/(N-1)-.5)*SZ, z = (j/(N-1)-.5)*SZ, k = (j*N+i)*4; md[k] = iceAt(x, z)*255; md[k+1] = fbm(x*.6+3, z*.6)*255; md[k+2] = fbm(x*2.3, z*2.3+8)*255; md[k+3] = 255; }
  const mask = new THREE.DataTexture(md, N, N); mask.magFilter = mask.minFilter = THREE.LinearFilter; mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping; mask.needsUpdate = true;

  // the floor: wind-packed snow, glossy ice pools; craters and footprints show the grey-blue compacted snow underneath
  const seg = q.groundSeg || 120, geo = new THREE.PlaneGeometry(2, 2, seg, seg).rotateX(-PI / 2), ps = geo.attributes.position;
  for (let i = 0; i < ps.count; i++) ps.setXYZ(i, warp(ps.getX(i)), 0, warp(ps.getZ(i))); geo.computeBoundingSphere();
  const gm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, metalness: 0 });
  gm.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tM: { value: mask }, tDisp: { value: field.tex }, uWPos: field.uWPos, uWPar: field.uWPar });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;\n' + DISP)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal); { float e = .24, h0 = dispH(position.xz); objectNormal = normalize(vec3((h0 - dispH(position.xz + vec2(e, 0.))) / e, 1., (h0 - dispH(position.xz + vec2(0., e))) / e)); }')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position.xz; transformed.y += dispH(vW);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D tM; float ice, sr;\n' + DISP)
      .replace('#include <map_fragment>', `
        vec4 mk = texture2D(tM, vW / ${SZ}.0 + 0.5);
        float inD = clamp((23.5 - max(abs(vW.x), abs(vW.y))) / 1.5, 0.0, 1.0);
        vec4 dp = texture2D(tDisp, clamp(vW / ${GROUND_SPAN}.0 + 0.5, 0.0, 1.0));
        float gH = (dp.r - 128.0 / 255.0) * 0.9 * inD; sr = dp.g * inD; float rim = dp.a * inD;
        ice = mk.r * (1.0 - sr);
        vec3 snow = vec3(0.84, 0.89, 0.95) * (0.9 + mk.g * 0.18 + mk.b * 0.08);
        vec3 c = mix(snow, vec3(0.50, 0.70, 0.86) * (0.85 + mk.b * 0.3), ice);
        c = mix(c, vec3(0.60, 0.68, 0.78), sr * 0.75);
        c = mix(c, vec3(0.93, 0.95, 0.98), rim * 0.5);
        c *= 1.0 - max(0.0, -gH) * 0.9;
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, 0.10, ice);')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { float e = .18, h0 = dispH(vW); vec3 wn = normalize(vec3((h0 - dispH(vW + vec2(e, 0.))) / e, 1., (h0 - dispH(vW + vec2(0., e))) / e));
          vec3 dn = normalize((viewMatrix * vec4(wn, 0.0)).xyz); normal = dn; nonPerturbedNormal = dn; }`);
  };
  const ground = new THREE.Mesh(geo, gm); ground.receiveShadow = true; ground.frustumCulled = false; group.add(ground);

  // ice cliffs all round, with a gap for the door and for his own exhibit's wall
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xe4eef7, roughness: .5, flatShading: true }), geos = [0, 1, 2].map(rockGeo), M4 = new THREE.Matrix4(), Qt = new THREE.Quaternion(), E = new THREE.Euler();
  const rocks = geos.map(() => []);
  for (let k = 0; k < 150; k++) { const a = R(-PI, PI), door = false, home = abs(abs(a) - PI) < .62; const r = R(20.9, 27) + (home ? 6 : 0); if (door && r < 24) continue; const t = (r - 20.9) / 6, s = min(R(1.6, 3.2) * (1 + t * .9), r - 19.6), h = R(1.2, 2.6) * (1 + t * 1.4); if (cos(a) > 0 && abs(sin(a) * r) < 4.4 + s) continue;   // keep the door and its wall clear
    rocks[k % 3].push(M4.clone().compose(new THREE.Vector3(sin(a) * r, -.3 + R(.4), cos(a) * r), Qt.setFromEuler(E.set(R(-.2, .2), R(6.28), R(-.2, .2))), new THREE.Vector3(s, h, s * R(.8, 1.2)))); }
  rocks.forEach((list, i) => { const m = new THREE.InstancedMesh(geos[i], rockMat, list.length); list.forEach((x, j) => m.setMatrixAt(j, x)); m.castShadow = m.receiveShadow = true; group.add(m); });

  // his exhibit, behind him: a tall concrete wall with the jungle spilling over the top
  const home = new THREE.Mesh(new THREE.CylinderGeometry(22.2, 22.2, 7.5, 28, 1, true, PI - .62, 1.24).translate(0, 3.5, 0), new THREE.MeshStandardMaterial({ color: 0x9b958b, roughness: .95, side: THREE.DoubleSide }));
  home.receiveShadow = true; group.add(home);
  const leaf = new THREE.MeshStandardMaterial({ color: 0x2f5a1f, roughness: .8, flatShading: true }), bush = new THREE.IcosahedronGeometry(1, 1), lm = new THREE.InstancedMesh(bush, leaf, 26);
  for (let i = 0; i < 26; i++) { const a = PI - .6 + i / 25 * 1.2, r = R(22.4, 23.6); lm.setMatrixAt(i, M4.compose(new THREE.Vector3(sin(a) * r, 7.1 + R(.9), cos(a) * r), Qt.setFromEuler(E.set(R(3), R(3), R(3))), new THREE.Vector3(R(.9, 1.7), R(.8, 1.4), R(.9, 1.7)))); }
  lm.castShadow = true; group.add(lm);

  // the way out: a concrete wall in the cliffs with a steel staff door
  const door = new THREE.Group(); door.position.set(DOOR.x, 0, DOOR_Z); door.rotation.y = PI; group.add(door);
  const conc = new THREE.MeshStandardMaterial({ color: 0x5e676e, roughness: .9 }), wall = new THREE.Mesh(new THREE.BoxGeometry(7.5, 4.8, 1.2), conc); wall.position.set(0, 2.4, -.6); wall.castShadow = wall.receiveShadow = true; door.add(wall);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.9, .12), new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: .6, metalness: .5 })); frame.position.set(0, 1.45, .02); door.add(frame);
  const hinge = new THREE.Group(); hinge.position.set(-.85, 0, .1); door.add(hinge);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x5f7284, roughness: .45, metalness: .6 }), slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.6, .08), leafMat); slab.position.set(.85, 1.3, 0); slab.castShadow = true; hinge.add(slab);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.3, .07, .07), new THREE.MeshStandardMaterial({ color: 0xb8c0c6, metalness: .9, roughness: .3 })); bar.position.set(.85, 1.15, .08); hinge.add(bar);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.2), new THREE.MeshStandardMaterial({ map: canvasTex(512, 170, (x, w, h) => { x.fillStyle = '#f2efe6'; x.fillRect(0, 0, w, h); x.fillStyle = '#b3261e'; x.fillRect(0, 0, w, 44); x.fillStyle = '#fff'; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.fillText('STAFF ONLY', w / 2, 34); x.fillStyle = '#1d2b36'; x.font = 'bold 40px sans-serif'; x.fillText('PENGUIN KEEPERS', w / 2, 100); x.font = '26px sans-serif'; x.fillText('Please close the door behind you', w / 2, 146); }), roughness: .6 }));
  sign.position.set(0, 3.55, .02); door.add(sign);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(.5, .2, .1), new THREE.MeshStandardMaterial({ color: 0x30d070, emissive: 0x30d070, emissiveIntensity: 2.2 })); lamp.position.set(0, 2.98, .06); door.add(lamp);
  const glow = new THREE.PointLight(0x9bffc0, 3, 7, 2); glow.position.set(0, 2.6, .8); door.add(glow);

  // painted zoo mural: icebergs and a cold sky, as far as the eye can see (about 45 metres)
  const mural = canvasTex(2048, 512, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8fb3d1'); g.addColorStop(.55, '#d8e6f0'); g.addColorStop(1, '#eef4f8'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let l = 0; l < 3; l++) { x.fillStyle = ['#b9cfe0', '#cddcea', '#e4edf4'][l]; x.beginPath(); x.moveTo(0, h); let y = h * (.5 + l * .1); for (let i = 0; i <= 64; i++) { y = h * (.42 + l * .12) - (noise(i * .4 + l * 9, l) * .22 + noise(i * 1.3, l + 3) * .06) * h; x.lineTo(i / 64 * w, y); } x.lineTo(w, h); x.fill(); } });
  mural.wrapS = THREE.RepeatWrapping; const sky = new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 30, 48, 1, true).translate(0, 11, 0), new THREE.MeshBasicMaterial({ map: mural, side: THREE.BackSide, fog: false })); group.add(sky);

  // falling snow round the camera
  const FL = q.grass > 4000 ? 1800 : 800, fp = new Float32Array(FL * 3); for (let i = 0; i < FL; i++) fp.set([R(-20, 20), R(0, 14), R(-20, 20)], i * 3);
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3)); const flakes = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xffffff, size: .06, transparent: true, opacity: .85, depthWrite: false })); flakes.frustumCulled = false; group.add(flakes);
  let fx0 = 0, fz0 = 0;

  const sun = new THREE.DirectionalLight(0xf1f5ff, 3.3); sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); const sh = sun.shadow.camera; sh.left = sh.bottom = -15; sh.right = sh.top = 15; sh.near = 1; sh.far = 60; sun.shadow.bias = -.0006; sun.shadow.normalBias = .035; sun.shadow.intensity = .75;
  const hemi = new THREE.HemisphereLight(0xe2efff, 0x7c8ea4, .85); sun.visible = hemi.visible = false; scene.add(sun, sun.target, hemi);
  const fog = new THREE.Fog(0xd2e1ed, 24, 82), bg = new THREE.Color(0xc5d9e8); let open = 0, opening = false;
  return {
    time, group, field, sun, push: { value: new THREE.Vector4() },
    mudAt: () => 1, wetAt: () => 0, snow: true,
    show(on) { group.visible = sun.visible = hemi.visible = on; if (on) { scene.fog = fog; scene.background = bg; } },
    open() { opening = true; }, shut() { opening = false; open = 0; hinge.rotation.y = 0; },
    follow(x, z) { const t = 30 / q.shadow * 8; x = Math.round(x/t)*t; z = Math.round(z/t)*t; sun.target.position.set(x, 0, z); sun.position.set(x - 9, 25, z - 11); fx0 = x; fz0 = z; },
    update(dt) { field.update(dt); if (opening) { open = min(1, open + dt * 1.6); hinge.rotation.y = -open * open * 1.9; }
      const p = fg.attributes.position, a = p.array, tt = time.value; for (let i = 0; i < FL; i++) { const k = i * 3; a[k+1] -= dt * (.7 + (i % 7) * .08); a[k] += sin(tt * .7 + i) * dt * .15; if (a[k+1] < 0) { a[k+1] += 14; a[k] = fx0 + R(-20, 20); a[k+2] = fz0 + R(-20, 20); } } p.needsUpdate = true; },
    crater(x, z, o) { field.crater(x, z, o); }, divot(x, z, o) { field.divot(x, z, o); }, footprint(x, z, r, d) { field.footprint(x, z, r, d * 1.5, 0); },
    shockwave(x, z, o) { field.shockwave(x, z, { ...o, height: (o?.height ?? .16) * .6 }); }, heightAt(x, z) { return field.heightAt(x, z); }, normalAt(x, z, out) { return field.normalAt(x, z, out); },
    stamp(x, z, r, a = .5) { field.stamp(x, z, r, a); }, clear() { field.clear(); this.shut(); },
  };
}
