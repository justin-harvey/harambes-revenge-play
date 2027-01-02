// Level 3, the street (S1-S3, docs/SPEC-NYC-RUN.md): GaT-prep's Sky Lab New York streamed in chunks along z,
// dressed with weathered asphalt, zebra crossings, scored pavements, GaT-prep shopfronts, kerbside lamps/hydrants/mailboxes,
// parked cars/taxis/vans, fork gantry, finish banners, median barriers, our own Natural History Museum (right), the Fish Pier (left),
// startled pigeon flocks, and dynamic held/thrown lamp posts & mailboxes + coffee pickups.
// Same interface as world.js and glacier.js so main.js can swap between them.
// Static street geometry lives in `group` at position.z = -M.street.off; moving items/pickups live in `root` (sim coordinates).
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=b422ca1';
import {
  buildParkedCars,
  buildKerbLamps,
  buildForkSign,
  buildFinishBanners,
  buildMedianBarriers,
  createLampPost,
  setLampBend,
  createMailbox,
  buildMailboxGeometry,
  createCoffeePickup,
  canvasSignTex,
  mergeColoredGeos,
} from './streetprops.js?v=b422ca1';

const { sin, cos, PI, max, min, abs, hypot } = Math;
let seed = 23;
const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };

// ---------- Decode assets/nyc.* binary pack ----------
function decodeMesh(buf, m) {
  if (!m) return null;
  const g = new THREE.BufferGeometry();
  const posQ = new Uint16Array(buf, m.pos, m.nv * 3);
  const pos = new Float32Array(m.nv * 3);
  const sx = (m.max[0] - m.min[0] || 1) / 65535;
  const sy = (m.max[1] - m.min[1] || 1) / 65535;
  const sz = (m.max[2] - m.min[2] || 1) / 65535;
  for (let i = 0; i < m.nv; i++) {
    pos[i * 3] = m.min[0] + posQ[i * 3] * sx;
    pos[i * 3 + 1] = m.min[1] + posQ[i * 3 + 1] * sy;
    pos[i * 3 + 2] = m.min[2] + posQ[i * 3 + 2] * sz;
  }
  const norQ = new Int8Array(buf, m.nor, m.nv * 3);
  const colQ = new Uint8Array(buf, m.col, m.nv * 3);
  const col = new Float32Array(m.nv * 3);
  // Convert packed sRGB bytes to linear RGB for Three.js vertexColors
  for (let i = 0; i < m.nv * 3; i++) {
    const v = colQ[i] / 255;
    col[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(norQ, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const idx = m.u32 ? new Uint32Array(buf, m.idx, m.ni) : new Uint16Array(buf, m.idx, m.ni);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(...m.min), new THREE.Vector3(...m.max));
  g.computeBoundingSphere();
  return g;
}

// Building material with GaT-prep's crisp procedural windows (look: 0 plain, 1 window grid, 2 curtainwall glass, 3 Art Deco stripes)
function makeBuildingMat() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.08 });
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLook;\nvarying vec2 vLook;\nvarying vec3 vLocal;\nvarying vec3 vBoxN;')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 _sx = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vLocal = position * _sx;
        vBoxN = normal;
        if (abs(normal.x) > 0.5) vLocal.x = vLocal.z;
        vLook = aLook;
      `);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vLook; varying vec3 vLocal; varying vec3 vBoxN;
        float nycBar(float x, float w, float e) { return smoothstep(w + e, w - e, abs(fract(x) - 0.5) * 2.0); }
        float nycHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y); }`)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float kx = vLook.x;
        if (abs(vBoxN.y) < 0.5 && kx > 0.5 && kx < 3.5) {
          vec2 cell = kx < 1.5 ? vec2(4.4, 4.8) : kx < 2.5 ? vec2(5.4, 4.4) : vec2(3.8, 28.0);
          vec2 q = vLocal.xy / cell;
          vec2 e = max(fwidth(q) * 1.4, vec2(0.02));
          float far = clamp(1.3 - max(e.x, e.y) * 1.4, 0.0, 1.0);
          float m = kx < 1.5 ? nycBar(q.x, 0.54, e.x) * nycBar(q.y, 0.56, e.y)
                  : kx < 2.5 ? nycBar(q.x, 0.88, e.x) * nycBar(q.y, 0.72, e.y)
                  : nycBar(q.x, 0.44, e.x) * nycBar(q.y, 0.96, e.y);
          float avg = kx < 1.5 ? 0.28 : kx < 2.5 ? 0.62 : 0.42;
          m = mix(avg, m, far) * step(1.8, vLocal.y);
          vec3 winCol = kx < 2.5 && kx > 1.5
            ? diffuseColor.rgb * vec3(0.55, 0.76, 1.04)
            : mix(vec3(0.08, 0.12, 0.18), diffuseColor.rgb * 0.35, 0.3);
          float streak = step(0.82, fract((vLocal.x * 0.5 + vLocal.y) * 0.015 + vLook.y));
          if (kx > 1.5 && kx < 2.5) winCol = mix(winCol, vec3(0.75, 0.88, 1.0), streak * 0.35);
          // Warm interior variation on a few windows even in daylight
          float lit = step(0.88, nycHash(floor(q) + vLook.y * 41.0)) * m * far;
          winCol = mix(winCol, vec3(0.95, 0.82, 0.52), lit * 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, winCol, m);
        }
        // Subtle vertical ambient darkening toward street level
        float ao = mix(0.78, 1.0, smoothstep(0.0, 22.0, vLocal.y));
        diffuseColor.rgb *= ao;
      `);
  };
  mat.customProgramCacheKey = () => 'nyc-buildings-v1';
  return mat;
}

const unitBoxGeo = () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

function makeBoxInstanced(buf, pack, mat) {
  if (!pack || !pack.count) return null;
  const n = pack.count;
  const xf = new Float32Array(buf, pack.xf, n * 7);
  const mt = new Uint8Array(buf, pack.mt, n * 4);
  const geo = unitBoxGeo();
  const lookArr = new Float32Array(n * 2);
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    o.position.set(xf[i * 7], xf[i * 7 + 1], xf[i * 7 + 2]);
    o.rotation.set(0, xf[i * 7 + 6] * PI / 180, 0);
    o.scale.set(xf[i * 7 + 3], xf[i * 7 + 4], xf[i * 7 + 5]);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    c.setRGB(
      mt[i * 4] / 255,
      mt[i * 4 + 1] / 255,
      mt[i * 4 + 2] / 255,
      THREE.SRGBColorSpace,
    );
    mesh.setColorAt(i, c);
    lookArr[i * 2] = mt[i * 4 + 3];
    lookArr[i * 2 + 1] = (i * 0.6180339) % 1;
  }
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(lookArr, 2));
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- Procedural street textures ----------
function makeAsphaltTex() {
  const t = canvasSignTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#36383d';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6500; i++) {
      const x = R(w), y = R(h), v = (42 + R(32)) | 0;
      ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
      ctx.fillRect(x, y, R(1, 3), R(1, 3));
    }
    for (const cx of [0.22, 0.36, 0.64, 0.78]) {
      const g = ctx.createLinearGradient(w * (cx - 0.08), 0, w * (cx + 0.08), 0);
      g.addColorStop(0, 'rgba(20,22,25,0)');
      g.addColorStop(0.5, 'rgba(18,20,23,0.22)');
      g.addColorStop(1, 'rgba(20,22,25,0)');
      ctx.fillStyle = g;
      ctx.fillRect(w * (cx - 0.08), 0, w * 0.16, h);
    }
    ctx.strokeStyle = 'rgba(24,25,28,0.45)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      let x = R(w), y = 0; ctx.moveTo(x, y);
      while (y < h) { x += R(-8, 8); y += R(18, 42); ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 62);
  return t;
}

function makeSidewalkTex() {
  const t = canvasSignTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#aba8a0';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      const v = (150 + R(40)) | 0;
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      ctx.fillRect(R(w), R(h), 2, 2);
    }
    ctx.strokeStyle = '#7e7b74';
    ctx.lineWidth = 3;
    for (let y = 0; y <= h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (let x = 0; x <= w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 20);
  return t;
}

function makeShopSignAtlas() {
  const words = [
    ['DELI', '#1b5e3c', '#f7f3e8'],
    ['COFFEE', '#5c3420', '#fff0cf'],
    ['BAGELS', '#a63429', '#fff7e6'],
    ['PIZZA', '#b82a2a', '#ffe885'],
    ['BOOKS', '#263d5e', '#f5efe0'],
    ['FLOWERS', '#2f6e52', '#ffd8e4'],
    ['NEWS', '#2c3038', '#f5f2e8'],
    ['BAKERY', '#8c5327', '#fff2d8'],
  ];
  return canvasSignTex(512, 512, (ctx, w, h) => {
    const rh = h / words.length;
    words.forEach(([text, bg, fg], i) => {
      const y = i * rh;
      ctx.fillStyle = bg; ctx.fillRect(0, y, w, rh);
      ctx.strokeStyle = fg; ctx.lineWidth = 4; ctx.strokeRect(6, y + 6, w - 12, rh - 12);
      ctx.fillStyle = fg; ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, y + rh * 0.54);
    });
  });
}

function instBoxes(list, mat, shadow = false) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, y, z, w, h, d, col], i) => {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.set(col ?? 0xffffff));
  });
  m.castShadow = shadow;
  m.receiveShadow = true;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  return m;
}

// ---------- Startled NYC Pigeons (box-kit) ----------
function buildPigeons(count = 48, crossings = []) {
  const bodyGeo = mergeColoredGeos([
    new THREE.BoxGeometry(0.14, 0.14, 0.24).translate(0, 0.14, 0),
    new THREE.BoxGeometry(0.09, 0.10, 0.10).translate(0, 0.24, 0.11),
    new THREE.BoxGeometry(0.04, 0.03, 0.07).translate(0, 0.23, 0.18),
    new THREE.BoxGeometry(0.11, 0.04, 0.16).translate(0, 0.12, -0.17),
  ]);
  const cArr = new Float32Array(bodyGeo.attributes.position.count * 3);
  const grey = new THREE.Color(0x88909c), dark = new THREE.Color(0x3a3f4a);
  const pos = bodyGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const col = pos.getZ(i) < -0.09 || pos.getY(i) > 0.21 ? dark : grey;
    cArr[i * 3] = col.r; cArr[i * 3 + 1] = col.g; cArr[i * 3 + 2] = col.b;
  }
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
  const wingGeo = new THREE.BoxGeometry(0.24, 0.025, 0.15).translate(0.12, 0, 0);
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x626973, roughness: 0.7 });

  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, count);
  const wingL = new THREE.InstancedMesh(wingGeo, wingMat, count);
  const wingR = new THREE.InstancedMesh(wingGeo, wingMat, count);
  bodies.frustumCulled = wingL.frustumCulled = wingR.frustumCulled = false;

  const birds = [];
  for (let i = 0; i < count; i++) {
    const flockZ = crossings.length ? crossings[i % crossings.length] + R(-10, 10) : R(30, S.length - 40);
    const side = i % 2 ? 1 : -1;
    birds.push({
      x: side * R(S.road - 2.5, S.road + S.car.w + 1.8),
      y: 0.04,
      z: flockZ + R(-2.2, 2.2),
      yaw: R(PI * 2),
      vx: 0, vy: 0, vz: 0,
      flying: false,
      t: R(10),
      phase: R(6.28),
    });
  }

  const group = new THREE.Group();
  group.add(bodies, wingL, wingR);
  const o = new THREE.Object3D();

  function startleNear(sx, sz, rad = 14) {
    for (const b of birds) {
      if (b.flying) continue;
      if (hypot(b.x - sx, b.z - sz) < rad) {
        b.flying = true;
        b.t = 0;
        const a = Math.atan2(b.x - sx, b.z - sz) + R(-0.6, 0.6);
        const sp = R(6.5, 11.5);
        b.vx = sin(a) * sp;
        b.vz = cos(a) * sp;
        b.vy = R(4.5, 8.2);
        b.yaw = a;
      }
    }
  }

  function update(dt, gx, gzStreet) {
    startleNear(gx, gzStreet, 11.5);
    for (let i = 0; i < count; i++) {
      const b = birds[i];
      b.t += dt;
      if (b.flying) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vy = min(b.vy + dt * 1.4, 9.0);
        if (b.y > 28) {
          o.scale.set(0, 0, 0);
          o.updateMatrix();
          bodies.setMatrixAt(i, o.matrix);
          wingL.setMatrixAt(i, o.matrix);
          wingR.setMatrixAt(i, o.matrix);
          continue;
        }
      }
      const flap = b.flying ? sin(b.t * 28 + b.phase) * 0.95 : 0.15;
      const peck = !b.flying && sin(b.t * 2.5 + b.phase) > 0.7 ? 0.25 : 0;
      o.position.set(b.x, b.y, b.z);
      o.rotation.set(peck, b.yaw, 0);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
      bodies.setMatrixAt(i, o.matrix);

      o.position.set(b.x, b.y + 0.16, b.z);
      o.rotation.set(0, b.yaw, flap);
      o.scale.set(b.flying ? 1 : 0.4, 1, 1);
      o.updateMatrix();
      wingL.setMatrixAt(i, o.matrix);

      o.rotation.set(0, b.yaw + PI, -flap);
      o.updateMatrix();
      wingR.setMatrixAt(i, o.matrix);
    }
    bodies.instanceMatrix.needsUpdate = wingL.instanceMatrix.needsUpdate = wingR.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    for (let i = 0; i < count; i++) {
      const b = birds[i];
      const flockZ = crossings.length ? crossings[i % crossings.length] + R(-10, 10) : R(30, S.length - 40);
      const side = i % 2 ? 1 : -1;
      b.x = side * R(S.road - 2.5, S.road + S.car.w + 1.8);
      b.y = 0.04;
      b.z = flockZ + R(-2.2, 2.2);
      b.flying = false;
      b.vx = b.vy = b.vz = 0;
      b.yaw = R(PI * 2);
    }
  }

  return { group, update, startle: startleNear, reset };
}

// ---------- Build the dressed street world ----------
export async function buildStreet(scene, q) {
  const time = { value: 0 };
  const root = new THREE.Group();
  const group = new THREE.Group();
  root.visible = false;
  scene.add(root);
  root.add(group);

  const [nycInfo, nycBuf] = await Promise.all([
    fetch('./assets/nyc.json').then(r => { if (!r.ok) throw new Error('assets/nyc.json'); return r.json(); }),
    fetch('./assets/nyc.bin').then(r => { if (!r.ok) throw new Error('assets/nyc.bin'); return r.arrayBuffer(); }),
  ]);

  const L = S.length;
  const kerb = S.road + S.car.w;       // 9.4
  const paveEdge = kerb + S.pave;      // 13.4
  const crossings = [];
  for (let z = S.block; z <= S.fork.at - S.cross; z += S.block) crossings.push(z);
  const inCross = z => crossings.some(c => abs(z - c) < S.cross / 2);

  // 1) NYC Sky Lab skyline, landmarks, land, Museum, and Fish Pier
  const bldMat = makeBuildingMat();
  const meshMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });

  const farGroup = new THREE.Group();
  const farBoxes = makeBoxInstanced(nycBuf, nycInfo.farBoxes, bldMat);
  if (farBoxes) farGroup.add(farBoxes);
  for (const [meta, sh] of [
    [nycInfo.farMesh, false],
    [nycInfo.landMesh, false],
    [nycInfo.museumMesh, true],
    [nycInfo.pierMesh, true],
  ]) {
    const geo = decodeMesh(nycBuf, meta);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, meshMat);
    m.castShadow = sh;
    m.receiveShadow = true;
    m.frustumCulled = false;
    farGroup.add(m);
  }
  group.add(farGroup);

  const chunks = nycInfo.chunks.map(ch => {
    const cg = new THREE.Group();
    const bm = makeBoxInstanced(nycBuf, ch.boxes, bldMat);
    if (bm) cg.add(bm);
    const geo = decodeMesh(nycBuf, ch.mesh);
    if (geo) {
      const m = new THREE.Mesh(geo, meshMat);
      m.receiveShadow = true;
      m.frustumCulled = false;
      cg.add(m);
    }
    group.add(cg);
    return { g: cg, z0: ch.z0, z1: ch.z1 };
  });

  // 2) Roadway, lane markings, zebra crossings, scored pavements & kerbs
  const asphaltTex = makeAsphaltTex();
  const asphaltMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92, metalness: 0.04 });
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(kerb * 2, L + 50).rotateX(-PI / 2).translate(0, 0, (L + 50) * 0.5 - 22),
    asphaltMat,
  );
  road.receiveShadow = true;
  group.add(road);

  const lines = [], sideStubs = [], curbs = [], hydrants = [], bins = [], mailboxesStatic = [];
  const shopWall = [], shopGlass = [], shopAwning = [], shopSigns = [];
  const lampPositions = [];
  const awningCols = [0xc94238, 0x266a4e, 0x28558c, 0xc98a2c, 0x7c3b5a, 0x2c6e6b];

  for (const zc of crossings) {
    for (const sd of [1, -1]) {
      sideStubs.push([sd * (kerb + 26), -0.005, zc, 52, 0.02, S.cross, 0x36383d]);
    }
    for (let x = -S.road + 0.55; x < S.road - 0.1; x += 1.1) {
      lines.push(
        [x, 0.016, zc - S.cross / 2 + 1.5, 0.52, 0.02, 2.3, 0xeae7df],
        [x, 0.016, zc + S.cross / 2 - 1.5, 0.52, 0.02, 2.3, 0xeae7df],
      );
    }
    lines.push(
      [-S.road * 0.5, 0.016, zc - S.cross / 2 - 0.9, S.road - 0.6, 0.02, 0.35, 0xeae7df],
      [S.road * 0.5, 0.016, zc + S.cross / 2 + 0.9, S.road - 0.6, 0.02, 0.35, 0xeae7df],
    );
  }
  for (let z = 4; z < S.fork.at - 2; z += 4) {
    if (inCross(z)) continue;
    lines.push([-0.14, 0.016, z, 0.12, 0.02, 3.9, 0xe6b532], [0.14, 0.016, z, 0.12, 0.02, 3.9, 0xe6b532]);
  }
  for (let z = 4; z < S.length - 4; z += 10) {
    if (inCross(z)) continue;
    lines.push([-S.road * 0.52, 0.016, z, 0.12, 0.02, 4.0, 0xdedbd2], [S.road * 0.52, 0.016, z, 0.12, 0.02, 4.0, 0xdedbd2]);
  }
  for (let z = 18; z < S.length - 20; z += 37) {
    lines.push([R(-3.2, 3.2), 0.010, z, 0.72, 0.015, 0.72, 0x26282c]);
  }

  const blockRanges = [];
  for (let k = 0; k < crossings.length; k++) {
    blockRanges.push([k ? crossings[k - 1] + S.cross / 2 : -18, crossings[k] - S.cross / 2]);
  }
  blockRanges.push([crossings[crossings.length - 1] + S.cross / 2, S.length + 2]);

  for (const [za, zb] of blockRanges) {
    const blen = zb - za;
    if (blen < 4) continue;
    for (const sd of [1, -1]) {
      curbs.push([sd * (kerb + S.pave * 0.5), 0.08, (za + zb) * 0.5, S.pave, 0.16, blen, 0xffffff]);
      lines.push([sd * (kerb + 0.12), 0.09, (za + zb) * 0.5, 0.24, 0.18, blen, 0x8f8c85]);

      for (let z = za + 6; z < zb - 5; z += 26) {
        lampPositions.push([sd * (kerb + 0.65), z]);
      }
      if (zb < S.length) {
        hydrants.push([sd * (kerb + 0.72), 0.48, zb - 2.4, 0.24, 0.68, 0.24, 0xc82c26]);
        bins.push([sd * (kerb + 0.85), 0.58, za + 2.8, 0.48, 0.88, 0.48, 0x2e4a38]);
      }
      if (R() < 0.35 && blen > 24) {
        mailboxesStatic.push([sd * (kerb + 0.95), za + blen * 0.5, sd > 0 ? -PI / 2 : PI / 2]);
      }

      const faceX = sd * paveEdge;
      for (let z = max(0, za + 1); z < min(S.length - 4, zb - 2);) {
        const sw = min(R(7.5, 13.5), zb - 1 - z);
        if (sw < 4.5) break;
        const cz = z + sw * 0.5;
        const tint = awningCols[R(awningCols.length) | 0];
        const baseCol = [0x9f8b75, 0x8d7f72, 0xb8ad9c, 0x7d8690, 0xa87d65, 0x87948c][R(6) | 0];
        shopWall.push([faceX + sd * 0.8, 2.55, cz, 1.6, 5.1, sw - 0.15, baseCol]);
        shopWall.push([faceX - sd * 0.18, 4.9, cz, 0.45, 0.35, sw, 0xd9d1c2]);
        shopGlass.push([faceX - sd * 0.02, 1.85, cz, 0.12, 2.4, sw - 1.4, R() < 0.55 ? 0xffe4ad : 0x5c7c94]);
        const nSeg = max(3, Math.round(sw / 1.5));
        for (let i = 0; i < nSeg; i++) {
          const sz = z + (i + 0.5) * (sw / nSeg);
          shopAwning.push([faceX - sd * 0.72, 3.35, sz, 1.45, 0.16, sw / nSeg - 0.02, i % 2 ? 0xf5f2e9 : tint]);
        }
        shopSigns.push({ x: faceX - sd * 0.14, y: 4.15, z: cz, w: sw - 1.2, sd, row: R(8) | 0 });
        z += sw;
      }
    }
  }

  const lm = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const sideTex = makeSidewalkTex();
  const curbMesh = instBoxes(curbs, new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.9 }));
  for (const m of [
    instBoxes(lines, lm, false),
    instBoxes(sideStubs, asphaltMat, false),
    curbMesh,
    instBoxes(shopWall, new THREE.MeshStandardMaterial({ roughness: 0.85 }), true),
    instBoxes(shopGlass, new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.35, emissive: 0x3a2c16, emissiveIntensity: 0.35 }), false),
    instBoxes(shopAwning, new THREE.MeshStandardMaterial({ roughness: 0.75 }), true),
    instBoxes(hydrants, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), true),
    instBoxes(bins, new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), true),
  ]) if (m) group.add(m);

  if (shopSigns.length) {
    const signAtlas = makeShopSignAtlas();
    const sp = [], sn = [], su = [], si = [];
    shopSigns.forEach((s, i) => {
      const h = 0.78, hw = s.w * 0.5;
      const v0 = (7 - s.row) / 8, v1 = v0 + 1 / 8;
      const nx = -s.sd;
      const base = i * 4;
      if (s.sd > 0) {
        sp.push(s.x, s.y - h / 2, s.z - hw, s.x, s.y - h / 2, s.z + hw, s.x, s.y + h / 2, s.z + hw, s.x, s.y + h / 2, s.z - hw);
      } else {
        sp.push(s.x, s.y - h / 2, s.z + hw, s.x, s.y - h / 2, s.z - hw, s.x, s.y + h / 2, s.z - hw, s.x, s.y + h / 2, s.z + hw);
      }
      for (let k = 0; k < 4; k++) sn.push(nx, 0, 0);
      su.push(0, v0, 1, v0, 1, v1, 0, v1);
      si.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    sg.setIndex(si);
    group.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: signAtlas })));
  }

  group.add(buildKerbLamps(lampPositions));
  if (mailboxesStatic.length) {
    const mbGeo = buildMailboxGeometry();
    const mbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
    const mbInst = new THREE.InstancedMesh(mbGeo, mbMat, mailboxesStatic.length);
    const mo = new THREE.Object3D();
    mailboxesStatic.forEach(([x, z, ry], i) => {
      mo.position.set(x, 0.16, z);
      mo.rotation.set(0, ry, 0);
      mo.scale.set(1, 1, 1);
      mo.updateMatrix();
      mbInst.setMatrixAt(i, mo.matrix);
    });
    mbInst.castShadow = mbInst.receiveShadow = true;
    mbInst.instanceMatrix.needsUpdate = true;
    group.add(mbInst);
  }

  const parkWall = [
    [0, 1.4, -7.2, kerb * 2 + S.pave * 2 + 8, 2.8, 0.9, 0x8c816d],
    [-4.6, 2.3, -6.6, 0.9, 4.6, 0.9, 0x9b907b],
    [4.6, 2.3, -6.6, 0.9, 4.6, 0.9, 0x9b907b],
    [0, 4.2, -6.6, 10.2, 0.35, 0.35, 0x2c342e],
  ];
  group.add(instBoxes(parkWall, new THREE.MeshStandardMaterial({ roughness: 0.88 }), true));
  const parkTrees = [];
  const treeGeo = new THREE.IcosahedronGeometry(1, 0);
  const treeMesh = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), 18);
  const to = new THREE.Object3D(), tc = new THREE.Color();
  for (let i = 0; i < 18; i++) {
    const x = R(-24, 24), z = R(-26, -10), s = R(2.6, 5.2);
    to.position.set(x, 3.2 + s * 0.65, z);
    to.scale.set(s, s * 1.15, s);
    to.updateMatrix();
    treeMesh.setMatrixAt(i, to.matrix);
    treeMesh.setColorAt(i, tc.setHex([0x3b7a44, 0x4d9448, 0x2e6638][i % 3]));
    parkTrees.push([x, 1.8, z, 0.45, 3.6, 0.45, 0x6b4e38]);
  }
  group.add(treeMesh, instBoxes(parkTrees, lm, false));

  // 3) Fork gantry signs (advance + main), median Jersey barriers, finish banners & white finish line
  group.add(buildForkSign(S.fork.at - 72, true));
  group.add(buildForkSign(S.fork.at - 10, false));
  const barriers = buildMedianBarriers();
  group.add(barriers);
  group.add(buildFinishBanners());
  const finLine = new THREE.Mesh(
    new THREE.PlaneGeometry(S.road * 2, 0.65).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf4f1e8 }),
  );
  finLine.position.set(0, 0.015, L);
  group.add(finLine);

  // 4) East River / New York Harbour water plane
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2a6988, roughness: 0.22, metalness: 0.16 });
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 2600).rotateX(-PI / 2).translate(0, nycInfo.waterY ?? -2.0, L + 500),
    waterMat,
  );
  group.add(water);

  // 5) Parked cars (GaT-prep box kit: sedan, NYC yellow taxi, step van) + alarm flasher
  const parked = buildParkedCars(520);
  group.add(parked.group);

  // 6) Dynamic street items (lamp posts & mailboxes) & coffee pickups (NY3-ready)
  const itemMeshes = new Map();
  const pickupMeshes = new Map();
  const dynRoot = new THREE.Group();
  root.add(dynRoot);

  function syncItems(st) {
    const items = st.items || [];
    const seen = new Set();
    for (const it of items) {
      seen.add(it.id);
      let mesh = itemMeshes.get(it.id);
      if (!mesh) {
        mesh = it.kind === 'lamp' ? createLampPost() : createMailbox();
        itemMeshes.set(it.id, mesh);
      }
      if (it.kind === 'lamp') setLampBend(mesh, it.bent || 0);
      if (it.state === 'up') {
        if (mesh.parent !== group) group.add(mesh);
        mesh.position.set(it.x, 0, it.z);
        mesh.quaternion.identity();
      } else {
        if (mesh.parent !== dynRoot) dynRoot.add(mesh);
        if (it.p) mesh.position.set(it.p[0], it.p[1], it.p[2]);
        if (it.q) mesh.quaternion.set(it.q[0], it.q[1], it.q[2], it.q[3]);
      }
    }
    for (const [id, mesh] of itemMeshes) {
      if (!seen.has(id)) {
        mesh.parent?.remove(mesh);
        itemMeshes.delete(id);
      }
    }

    const pickups = st.pickups || [];
    const seenP = new Set();
    for (const pk of pickups) {
      seenP.add(pk.id);
      let mesh = pickupMeshes.get(pk.id);
      if (!mesh) {
        mesh = createCoffeePickup();
        dynRoot.add(mesh);
        pickupMeshes.set(pk.id, mesh);
      }
      mesh.position.set(pk.x, 0.35 + sin(time.value * 3.4 + pk.id) * 0.08, pk.z);
      mesh.userData.cup.rotation.y = time.value * 1.9 + pk.id;
      mesh.userData.ring.position.y = -mesh.position.y + 0.03;
      mesh.userData.ring.scale.setScalar(1 + sin(time.value * 5) * 0.1);
    }
    for (const [id, mesh] of pickupMeshes) {
      if (!seenP.has(id)) {
        dynRoot.remove(mesh);
        pickupMeshes.delete(id);
      }
    }
  }

  // 7) Startled NYC pigeon flocks
  const pigeons = buildPigeons(48, crossings);
  group.add(pigeons.group);

  // 8) Daylight Manhattan atmosphere & lighting
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  const sh = sun.shadow.camera;
  sh.left = sh.bottom = -18;
  sh.right = sh.top = 18;
  sh.near = 1;
  sh.far = 90;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.035;
  sun.shadow.intensity = 0.68;
  const hemi = new THREE.HemisphereLight(0xdcebf7, 0x6f6a62, 0.95);
  sun.visible = hemi.visible = false;
  scene.add(sun, sun.target, hemi);

  const fog = new THREE.Fog(0xc6d5e3, 85, 520);
  const bg = new THREE.Color(0xb8cfe2);
  let off = 0, lastD = 0;

  return {
    time,
    group: root,
    streetGroup: group,
    sun,
    push: { value: new THREE.Vector4() },
    street: true,
    snow: false,
    nycInfo,
    mudAt: () => 0,
    wetAt: () => 0,
    show(on) {
      root.visible = sun.visible = hemi.visible = on;
      if (on) { scene.fog = fog; scene.background = bg; }
    },
    dress(st) {
      parked.dress(st.cars || []);
      syncItems(st);
    },
    alarm(car) {
      parked.alarm(car);
    },
    hideCar(car) {
      parked.hide(car);
    },
    startle(gx, gz) {
      pigeons.startle(gx, gz + off, 24);
    },
    sync(st) {
      off = st.off;
      lastD = st.d;
      group.position.z = -off;
      for (const ch of chunks) {
        ch.g.visible = ch.z1 >= lastD - 140 && ch.z0 <= lastD + 560;
      }
      syncItems(st);
    },
    follow(x, z) {
      const t = (30 / q.shadow) * 8;
      x = Math.round(x / t) * t;
      z = Math.round(z / t) * t;
      sun.target.position.set(x, 0, z + 6);
      sun.position.set(x - 14, 34, z - 10);
    },
    update(dt, gx = 0, gz = 0) {
      parked.update(dt);
      pigeons.update(dt, gx, gz + off);
      if (barriers.userData.beaconMat) {
        barriers.userData.beaconMat.emissiveIntensity = 0.7 + 1.2 * (0.5 + 0.5 * sin(time.value * 5.2));
      }
      waterMat.roughness = 0.20 + 0.04 * sin(time.value * 1.4);
    },
    crater() {}, divot() {}, footprint() {}, shockwave() {}, stamp() {},
    heightAt() { return 0; },
    normalAt(_x, _z, out) { out[0] = 0; out[1] = 1; out[2] = 0; return out; },
    clear() {
      parked.clear();
      pigeons.reset();
    },
  };
}
