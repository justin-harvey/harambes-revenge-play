// Level 4a, the museum basement: the dig pit under the natural history museum (our own museum, with no real name on it). A round pit of
// packed sand with a concrete wall, the service lift set in the far wall, the basement floor and its crates outside, a low ceiling
// with strip lights, and the hole in the floor above where he came through. Same interface as world.js and glacier.js.
// Stand-in art, all built in code: the art team can replace any of it (src/view/to-do.md, "The museum basement").
import * as THREE from 'three';
import { LEVELS, PIT } from '../sim/rules.js?v=db918de';
const { sin, cos, PI, hypot, max, min, floor } = Math;
let seed = 23; const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const DOOR = LEVELS[4].door, WALL = PIT.arena + .2, WALL_H = 3.2, CEIL = 15;
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
const hash = (x, y) => { const s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - floor(s); };

export async function buildPit(scene, q) {
  const time = { value: 0 }, group = new THREE.Group(); group.visible = false; scene.add(group);
  // the floor: raked sand in the pit, with old dig trenches, and concrete flags outside it
  const SPAN = 130, floorTex = canvasTex(2048, 2048, (x, w, h) => { const px = m => (m / SPAN + .5) * w;
    x.fillStyle = '#5d5a55'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) { const v = 84 + hash(i, j) * 18 | 0; x.fillStyle = `rgb(${v},${v - 3},${v - 8})`; x.fillRect(i * w / 26 + 1, j * h / 26 + 1, w / 26 - 2, h / 26 - 2); }
    x.save(); x.beginPath(); x.arc(px(0), px(0), (WALL / SPAN) * w, 0, PI * 2); x.clip(); x.fillStyle = '#b89a6c'; x.fillRect(0, 0, w, h);
    for (let k = 0; k < 9000; k++) { const a = R(PI * 2), r = Math.sqrt(R()) * WALL, s = R(1, 4); x.fillStyle = `rgba(${R() < .5 ? '90,70,45' : '230,210,170'},${R(.05, .16)})`; x.fillRect(px(sin(a) * r), px(cos(a) * r), s, s); }
    x.strokeStyle = 'rgba(80,60,40,.18)'; x.lineWidth = 3; for (let r = 3; r < WALL; r += 1.1) { x.beginPath(); x.arc(px(0), px(0), (r / SPAN) * w, 0, PI * 2); x.stroke(); }   // raked
    x.fillStyle = 'rgba(70,52,34,.35)'; for (const [cx, cz, ww, hh] of [[-9, 4, 5, 2.2], [7, -3, 3, 4], [3, 12, 6, 1.8]]) x.fillRect(px(cx - ww / 2), px(cz - hh / 2), (ww / SPAN) * w, (hh / SPAN) * w);   // old trenches
    x.restore(); });
  const floorM = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ map: floorTex, roughness: .95 }));
  floorM.receiveShadow = true; group.add(floorM);
  // the pit's wall, with a hazard stripe along the top and a rail
  const wallTex = canvasTex(2048, 128, (x, w, h) => { x.fillStyle = '#8d8a84'; x.fillRect(0, 0, w, h); for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(${R() < .5 ? '60,58,55' : '180,176,168'},${R(.05, .2)})`; x.fillRect(R(w), R(h), R(1, 3), R(1, 3)); }
    for (let i = 0; i < w; i += 64) { x.fillStyle = '#5f5c57'; x.fillRect(i, 0, 2, h); } x.fillStyle = '#e2b622'; x.fillRect(0, 0, w, 14); x.fillStyle = '#1d1b19'; for (let i = 0; i < w; i += 28) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 14, 0); x.lineTo(i + 4, 14); x.lineTo(i - 10, 14); x.fill(); } });
  wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(3, 1);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(WALL, WALL, WALL_H, 128, 1, true).translate(0, WALL_H / 2, 0), new THREE.MeshStandardMaterial({ map: wallTex, roughness: .9, side: THREE.DoubleSide }));
  wall.receiveShadow = wall.castShadow = true; group.add(wall);
  const cap = new THREE.Mesh(new THREE.RingGeometry(WALL, WALL + .6, 128).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: .9 })); cap.position.y = WALL_H; group.add(cap);
  const railMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: .5, metalness: .4 }), rail = new THREE.Mesh(new THREE.TorusGeometry(WALL + .3, .04, 6, 160).rotateX(PI / 2), railMat); rail.position.y = WALL_H + 1; group.add(rail);
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(.035, .035, 1, 6).translate(0, .5, 0), railMat, 72), M4 = new THREE.Matrix4(), Qt = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 72; i++) { const a = i / 72 * PI * 2; posts.setMatrixAt(i, M4.compose(V.set(sin(a) * (WALL + .3), WALL_H, cos(a) * (WALL + .3)), Qt.identity(), S1)); } group.add(posts);

  // the service lift, set in the far wall: a steel frame, two doors that slide apart, a car behind, and a floor counter over the top
  const lift = new THREE.Group(); lift.position.set(DOOR.x, 0, WALL); lift.rotation.y = PI; group.add(lift);
  const steel = new THREE.MeshStandardMaterial({ color: 0x8c949b, roughness: .35, metalness: .8 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: .6, metalness: .5 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, WALL_H + .4, .5), dark); frame.position.set(0, (WALL_H + .4) / 2, -.1); lift.add(frame);
  const carBox = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.9, 3), new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: .7, side: THREE.BackSide, emissive: 0x403a2c, emissiveIntensity: 0 })); carBox.position.set(0, 1.45, -1.6); lift.add(carBox);
  const doors = [-1, 1].map(s => { const d = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.9, .12), steel); d.position.set(s * .86, 1.45, .2); lift.add(d); return d; });
  const counter = canvasTex(256, 96, () => {}), cctx = counter.image.getContext('2d'), sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, .6), new THREE.MeshBasicMaterial({ map: counter })); sign.position.set(0, WALL_H + .05, .16); lift.add(sign);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .55), new THREE.MeshStandardMaterial({ map: canvasTex(512, 88, (x, w, h) => { x.fillStyle = '#e9e4d6'; x.fillRect(0, 0, w, h); x.fillStyle = '#23211d'; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.fillText('SERVICE LIFT', w / 2, 60); }) }));
  label.position.set(0, WALL_H - .45, .17); lift.add(label);
  const liftLight = new THREE.PointLight(0xffe2a8, 0, 9, 2); liftLight.position.set(0, 2.4, -1); lift.add(liftLight);
  let shown = '';
  const draw = (txt, lit) => { if (txt === shown) return; shown = txt; cctx.fillStyle = '#120d08'; cctx.fillRect(0, 0, 256, 96); cctx.fillStyle = lit ? '#ffb347' : '#6b4a22'; cctx.font = 'bold 64px monospace'; cctx.textAlign = 'center'; cctx.fillText(txt, 128, 72); counter.needsUpdate = true; };
  draw('B', false);

  // the basement outside the pit: crates of fossils nobody has catalogued, shelving, and a sign
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x9a7a4e, roughness: .9 }), crates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), crateMat, 60);
  for (let i = 0; i < 60; i++) { let a = R(PI * 2); if (Math.abs(((a - Math.atan2(DOOR.x, DOOR.z)) + PI * 3) % (PI * 2) - PI) < .25) a += .5; const r = R(WALL + 4, 44), s = R(.8, 1.8);
    crates.setMatrixAt(i, M4.compose(V.set(sin(a) * r, i % 4 === 0 ? 0 : 0, cos(a) * r), Qt.setFromEuler(E.set(0, R(PI), 0)), new THREE.Vector3(s * R(1, 1.6), s, s))); }
  crates.castShadow = crates.receiveShadow = true; group.add(crates);
  const closed = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), new THREE.MeshStandardMaterial({ map: canvasTex(768, 200, (x, w, h) => { x.fillStyle = '#f1ead8'; x.fillRect(0, 0, w, h); x.strokeStyle = '#7a1f14'; x.lineWidth = 10; x.strokeRect(6, 6, w - 12, h - 12); x.fillStyle = '#7a1f14'; x.font = 'bold 58px serif'; x.textAlign = 'center'; x.fillText('EXHIBIT CLOSED', w / 2, 88); x.font = 'italic 40px serif'; x.fillText('for cleaning', w / 2, 152); }) }));
  closed.position.set(-9, WALL_H + .85, -(WALL + .35)); closed.lookAt(0, WALL_H + .85, 0); group.add(closed);

  // the ceiling: strip lights in rows, and the hole he came through, over where he landed
  const [sx, sz] = LEVELS[4].start, ceil = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN).rotateX(PI / 2), new THREE.MeshStandardMaterial({ map: canvasTex(1024, 1024, (x, w, h) => { x.fillStyle = '#3a3733'; x.fillRect(0, 0, w, h); x.strokeStyle = '#2a2724'; x.lineWidth = 3; for (let i = 0; i < w; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); }
    const hx = (sx / SPAN + .5) * w, hz = (.5 - sz / SPAN) * h; x.fillStyle = '#d9d0bb'; x.beginPath(); for (let k = 0; k < 14; k++) { const a = k / 14 * PI * 2, r = (2.2 + hash(k, 3) * 1.2) / SPAN * w; x.lineTo(hx + cos(a) * r, hz + sin(a) * r); } x.fill(); }), roughness: 1 }));
  ceil.position.y = CEIL; group.add(ceil);
  const tube = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff2d6, emissiveIntensity: 1.6 }), tubes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, .12, .3), tube, 40);
  for (let i = 0; i < 40; i++) tubes.setMatrixAt(i, M4.compose(V.set(((i % 8) - 3.5) * 9, CEIL - .1, (floor(i / 8) - 2) * 11), Qt.identity(), S1)); group.add(tubes);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.6, CEIL, 24, 1, true).translate(0, CEIL / 2, 0), new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: .06, depthWrite: false, side: THREE.DoubleSide }));
  shaft.position.set(sx, 0, sz); group.add(shaft);

  const sun = new THREE.DirectionalLight(0xffe9c8, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); const sh = sun.shadow.camera; sh.left = sh.bottom = -30; sh.right = sh.top = 30; sh.near = 1; sh.far = 80; sun.shadow.bias = -.0005;
  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5a4a38, 1.05), fill = new THREE.PointLight(0xffe0b0, 40, 40, 1.6); fill.position.set(sx, CEIL - 2, sz);
  sun.visible = hemi.visible = fill.visible = false; scene.add(sun, sun.target, hemi, fill);
  const fog = new THREE.Fog(0x2d2824, 30, 95), bg = new THREE.Color(0x2d2824); let open = 0;
  return {
    time, group, sun, push: { value: new THREE.Vector4() }, pit: true, snow: false, street: false,
    mudAt: () => .35, wetAt: () => 0,
    show(on) { group.visible = sun.visible = hemi.visible = fill.visible = on; if (on) { scene.fog = fog; scene.background = bg; } },
    open() {}, shut() { open = 0; },
    follow(x, z) { sun.target.position.set(x * .5, 0, z * .5); sun.position.set(x * .5 - 8, 34, z * .5 - 12); },
    // the lift follows the pit: its counter counts down while it comes, the doors open when it is here
    sync(pit) { const L = pit?.lift; if (!L) return; const coming = L.st === 'coming', here = L.st === 'open'; draw(here ? 'B' : coming ? String(max(1, Math.ceil(L.T / PIT.lift.call * 4))) : '4', coming || here); open = here ? min(1, open + .02) : 0;
      doors[0].position.x = -.86 - open * 1.6; doors[1].position.x = .86 + open * 1.6; carBox.material.emissiveIntensity = open; liftLight.intensity = open * 6; },
    update(dt) {}, crater() {}, divot() {}, footprint() {}, shockwave() {}, stamp() {},
    heightAt() { return 0; }, normalAt(x, z, out) { if (out?.set) return out.set(0, 1, 0); out = out || [0, 0, 0]; out[0] = 0; out[1] = 1; out[2] = 0; return out; },
    clear() { open = 0; shown = ''; draw('4', false); },
  };
}
