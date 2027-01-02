// Level 3, the street: one long New York avenue with cars parked along both kerbs, cross streets every block, barriers down the
// middle after the fork, the museum (right) and the fish pier (left) at the end. Same interface as world.js and glacier.js, so
// main.js can swap one for the other.
// STAND-IN ART, all plain boxes built in code: the art team replaces it (src/view/to-do.md "The street", S1 to S3). The layout comes
// from STREET in rules.js and the parked cars from M.street.cars, so nothing here decides where anything is.
// The static street is in `group`, at position.z = -M.street.off (see sync): a thing at street z = Z is drawn at Z - off.
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=4a2126e';
const { sin, cos, PI, max, min, abs } = Math;
let seed = 23; const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const CAR_COL = [0x9a2b2b, 0x2d4f7c, 0xd8d8d2, 0x2b2b2e, 0x6d7478, 0x3f6b4a, 0x8a6a3c, 0xb7b9bb], TAXI = 0xf2c230;
const BLD_COL = [0xb9a98f, 0x9c8f80, 0xc9bda7, 0x8d9aa5, 0xa58e78, 0x7f8c8f, 0xd2c6b0, 0x93a3b3];

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
const sign = (text, bg, fg) => canvasTex(512, 128, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = 'bold 64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 4); });
// many boxes of one material as one instanced mesh: list of [x, y, z, w, h, d, colour]
function boxes(list, mat, shadow = true) {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, max(1, list.length)), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, y, z, w, h, d, col], i) => { o.position.set(x, y, z); o.scale.set(w, h, d); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(col ?? 0xffffff)); });
  m.count = list.length; m.castShadow = m.receiveShadow = shadow; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; return m;
}

export async function buildStreet(scene, q) {
  const time = { value: 0 }, group = new THREE.Group(), root = new THREE.Group(); group.visible = false; scene.add(root); root.add(group);
  const L = S.length, kerb = S.road + S.car.w, crossings = []; for (let z = S.block; z <= S.fork.at - S.cross; z += S.block) crossings.push(z);
  const inCross = z => crossings.some(c => abs(z - c) < S.cross / 2);
  const std = c => new THREE.MeshStandardMaterial({ color: c, roughness: .9 }), white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .85 });

  // asphalt: the road and the parking lanes, out past the end for the pier and museum; cross streets off to each side
  const asphalt = std(0x3a3b3e), road = new THREE.Mesh(new THREE.PlaneGeometry(kerb * 2, L + 140).rotateX(-PI / 2).translate(0, 0, (L + 140) / 2 - 40), asphalt); road.receiveShadow = true; group.add(road);
  const lines = [], walks = [], curbs = [], bld = [];
  for (const c of crossings) { for (const sd of [1, -1]) walks.push([sd * (kerb + 20), -.005, c, 40, .02, S.cross, 0x3a3b3e]); for (let k = -S.road + .5; k < S.road; k += 1.1) lines.push([k, .012, c - S.cross / 2 + 1.4, .55, .02, 2.2, 0xe8e6df], [k, .012, c + S.cross / 2 - 1.4, .55, .02, 2.2, 0xe8e6df]); }
  for (let z = 4; z < S.fork.at; z += 9) if (!inCross(z)) lines.push([0, .012, z, .16, .02, 4.5, 0xe3b53a]);   // the double yellow, dashed (it is a stand-in)
  for (const sd of [1, -1]) for (let k = 0; k + 1 <= crossings.length; k++) {   // pavement, kerb and a row of buildings for each block
    const a = k ? crossings[k - 1] + S.cross / 2 : -40, b = crossings[k] - S.cross / 2; curbs.push([sd * (kerb + S.pave / 2), .08, (a + b) / 2, S.pave, .16, b - a, 0x9e9b94]);
    for (let z = a; z < b - 2;) { const w = min(R(9, 22), b - z), h = R(12, 60), d = R(14, 24); bld.push([sd * (kerb + S.pave + d / 2), h / 2, z + w / 2, d, h, w - .3, BLD_COL[R(8) | 0]]); z += w; }
  }
  { const a = crossings[crossings.length - 1] + S.cross / 2, b = L + 30; for (const sd of [1, -1]) { curbs.push([sd * (kerb + S.pave / 2), .08, (a + b) / 2, S.pave, .16, b - a, 0x9e9b94]); for (let z = a; z < L - 50;) { const w = R(9, 22), h = R(14, 70), d = R(14, 24); bld.push([sd * (kerb + S.pave + d / 2), h / 2, z + w / 2, d, h, w - .3, BLD_COL[R(8) | 0]]); z += w; } } }
  // behind the start: the park wall and the gate he came over
  bld.push([0, 1.6, -6, kerb * 2 + S.pave * 2, 3.2, .8, 0x8b7f6a], [-4, 2.2, -5.4, .6, 4.4, .6, 0x2f3a2c], [4, 2.2, -5.4, .6, 4.4, .6, 0x2f3a2c]);
  // the far skyline, so the avenue does not end in fog (the art team's S1 map pack replaces this)
  for (let i = 0; i < 60; i++) { const sd = i % 2 ? 1 : -1, z = R(-30, L + 200), h = R(60, 160), w = R(14, 30); bld.push([sd * R(60, 160), h / 2, z, w, h, w, BLD_COL[R(8) | 0]]); }
  bld.push([-34, 110, 480, 22, 220, 22, 0xcfc8b8], [-34, 235, 480, 6, 30, 6, 0xcfc8b8]);   // a tall stone tower part way down: a stand-in, not a landmark
  const lm = new THREE.MeshStandardMaterial({ roughness: .85 }); group.add(boxes(lines, lm, false), boxes(walks, lm, false), boxes(curbs, lm), boxes(bld, new THREE.MeshStandardMaterial({ roughness: .8 })));

  // after the fork: barriers down the middle, and the two ends: the museum (right, -x) and the fish pier (left, +x)
  const bar = []; for (let z = S.fork.at; z < L + 2; z += 2.2) bar.push([0, .5, z, S.fork.median * 1.6, 1, 2, (z / 2.2 | 0) % 2 ? 0xd43a2f : 0xf2f2ee]); group.add(boxes(bar, new THREE.MeshStandardMaterial({ roughness: .6 })));
  const end = []; end.push([-S.road / 2 - 2, 1.2, L + 14, S.road + 10, 2.4, 10, 0xd9d2c3]);   // museum steps
  for (let k = 0; k < 6; k++) end.push([-S.road - 7 + k * 2.6, 7, L + 20, 1.1, 10, 1.1, 0xe7e1d4]); end.push([-S.road / 2 - 2, 13, L + 21, S.road + 12, 2.2, 5, 0xd9d2c3], [-S.road / 2 - 2, 8, L + 28, S.road + 14, 16, 12, 0xcfc7b6]);
  end.push([S.road / 2 + 2, -.05, L + 30, S.road + 4, .3, 50, 0x7a5a3a]); for (let z = L + 8; z < L + 56; z += 4) for (const x of [2.5, S.road + 1.5]) end.push([x, -1.2, z, .4, 2.6, .4, 0x4e3a28]);   // the pier and its posts
  group.add(boxes(end, new THREE.MeshStandardMaterial({ roughness: .8 })));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 300).rotateX(-PI / 2).translate(60, -.9, L + 180), new THREE.MeshStandardMaterial({ color: 0x3d6f86, roughness: .25, metalness: .1 })); group.add(water);
  for (const [x, t, bg] of [[S.road / 2 + .3, 'FISH PIER', '#1f4f6b'], [-S.road / 2 - .3, 'MUSEUM', '#5a3d2b']]) { const s = new THREE.Mesh(new THREE.PlaneGeometry(S.road - 1.5, (S.road - 1.5) / 4), new THREE.MeshBasicMaterial({ map: sign(t, bg, '#f4efe4'), side: THREE.DoubleSide })); s.position.set(x, 5.2, S.fork.at - 10); s.rotation.y = PI; group.add(s); const f = s.clone(); f.position.z = L + .2; f.position.y = 4.2; group.add(f); }
  for (const x of [-S.road + .2, -.6, .6, S.road - .2]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.2, 5, .2), white); p.position.set(x, 2.5, L + .2); group.add(p); }
  const line = new THREE.Mesh(new THREE.PlaneGeometry(S.road * 2, .6).rotateX(-PI / 2), white); line.position.set(0, .014, L); group.add(line);

  // the parked cars, from M.street.cars (set by dress at the start of every street): a body and a glasshouse each
  const CAP = 700, carBody = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .45, metalness: .35 }), CAP), carTop = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: .2, metalness: .6 }), CAP);
  carBody.castShadow = carBody.receiveShadow = carTop.castShadow = true; carBody.count = carTop.count = 0; group.add(carBody, carTop);
  const flash = []; let cars = [];

  const sun = new THREE.DirectionalLight(0xfff1dc, 3.1); sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); const sh = sun.shadow.camera; sh.left = sh.bottom = -16; sh.right = sh.top = 16; sh.near = 1; sh.far = 80; sun.shadow.bias = -.0006; sun.shadow.normalBias = .035; sun.shadow.intensity = .7;
  const hemi = new THREE.HemisphereLight(0xdfe8f2, 0x6f6a62, .9); sun.visible = hemi.visible = false; scene.add(sun, sun.target, hemi);
  const fog = new THREE.Fog(0xc9d3dc, 40, 260), bg = new THREE.Color(0xbfcad6); let off = 0;
  const o = new THREE.Object3D(), c = new THREE.Color();
  return {
    time, group, sun, push: { value: new THREE.Vector4() }, street: true,
    mudAt: () => 0, wetAt: () => 0, snow: false,
    show(on) { group.visible = sun.visible = hemi.visible = on; if (on) { scene.fog = fog; scene.background = bg; } },
    // the parked cars for this street
    dress(st) { cars = st.cars; const n = min(CAP, cars.length); cars.slice(0, n).forEach((k, i) => { const tall = k.h > 1.7;
      o.position.set(k.x, (tall ? k.h : k.h * .62) / 2 + .02, k.z); o.rotation.set(0, 0, 0); o.scale.set(S.car.w, tall ? k.h : k.h * .62, k.l); o.updateMatrix(); carBody.setMatrixAt(i, o.matrix); carBody.setColorAt(i, c.set(k.kind === 'taxi' ? TAXI : CAR_COL[k.tint % CAR_COL.length]));
      o.position.set(k.x, tall ? k.h - .2 : k.h * .81, k.z - (tall ? k.l * .32 : .1)); o.scale.set(S.car.w * .86, tall ? .4 : k.h * .38, tall ? k.l * .28 : k.l * .5); o.updateMatrix(); carTop.setMatrixAt(i, o.matrix); });
      carBody.count = carTop.count = n; carBody.instanceMatrix.needsUpdate = carTop.instanceMatrix.needsUpdate = true; if (carBody.instanceColor) carBody.instanceColor.needsUpdate = true; },
    alarm(car) { const i = cars.indexOf(car); if (i >= 0) flash.push({ i, t: 1.2 }); },
    sync(st) { off = st.off; group.position.z = -off; },
    follow(x, z) { const t = 30 / q.shadow * 8; x = Math.round(x / t) * t; z = Math.round(z / t) * t; sun.target.position.set(x, 0, z + 4); sun.position.set(x - 10, 28, z - 6); },
    update(dt) { for (let k = flash.length - 1; k >= 0; k--) { const f = flash[k]; f.t -= dt; const on = f.t > 0 && (f.t * 6 | 0) % 2; carBody.getColorAt(f.i, c); const base = cars[f.i].kind === 'taxi' ? TAXI : CAR_COL[cars[f.i].tint % CAR_COL.length]; carBody.setColorAt(f.i, c.set(on ? 0xffa230 : base)); carBody.instanceColor.needsUpdate = true; if (f.t <= 0) flash.splice(k, 1); } },
    crater() {}, divot() {}, footprint() {}, shockwave() {}, stamp() {},
    heightAt() { return 0; }, normalAt(x, z, out) { out[0] = 0; out[1] = 1; out[2] = 0; return out; },
    clear() { flash.length = 0; },
  };
}
