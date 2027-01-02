// Street props in GaT-prep's box/cyl kit style (S2, docs/SPEC-NYC-RUN.md).
// Shared by the dressed street world (src/view/street.js) and tools/viewer.html (?m=props).
// All dimensions follow STREET in src/sim/rules.js.
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=8759b28';

const { PI, sin, cos, max, min } = Math;

export const CAR_PALETTE = [
  0x9a2b2b, 0x2d4f7c, 0xd8d8d2, 0x2b2d32,
  0x6d7478, 0x3f6b4a, 0x8a6a3c, 0xb7b9bb,
];
export const TAXI_COLOR = 0xf2c230;

// ---------- Small GaT-prep geometry helpers ----------
function paintGeo(g, c) {
  const q = g.index ? g.toNonIndexed() : g;
  if (!q.attributes.normal) q.computeVertexNormals();
  const n = q.attributes.position.count;
  if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const col = new THREE.Color(c);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b;
  }
  q.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return q;
}

export function mergeColoredGeos(list) {
  let total = 0;
  const flat = list.map(g => {
    const q = g.index ? g.toNonIndexed() : g;
    if (!q.attributes.normal) q.computeVertexNormals();
    if (!q.attributes.color) paintGeo(q, 0xffffff);
    total += q.attributes.position.count;
    return q;
  });
  const P = new Float32Array(total * 3);
  const N = new Float32Array(total * 3);
  const C = new Float32Array(total * 3);
  const U = new Float32Array(total * 2);
  let o = 0, uo = 0;
  for (const g of flat) {
    const p = g.attributes.position.array;
    const cnt = g.attributes.position.count;
    P.set(p, o);
    N.set(g.attributes.normal.array, o);
    C.set(g.attributes.color.array, o);
    if (g.attributes.uv) U.set(g.attributes.uv.array, uo);
    o += p.length;
    uo += cnt * 2;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  return out;
}

const gBox = (w, h, d, x, y, z, c, sx = 1, sy = 1, sz = 1) =>
  paintGeo(new THREE.BoxGeometry(w, h, d, sx, sy, sz).translate(x, y, z), c);
const gCyl = (rt, rb, h, x, y, z, c, seg = 10) => paintGeo(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), c);
const gWheelParts = (r, w, x, y, z) => [
  paintGeo(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(PI / 2).translate(x, y, z), 0x202226),
  paintGeo(new THREE.CylinderGeometry(r * 0.56, r * 0.56, w + 0.02, 10).rotateZ(PI / 2).translate(x, y, z), 0xb8bec6),
  gBox(w + 0.032, r * 0.92, r * 0.16, x, y, z, 0x383c42),
  gBox(w + 0.032, r * 0.16, r * 0.92, x, y, z, 0x383c42),
];
const gWheel = (r, w, x, y, z) => [
  paintGeo(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(PI / 2).translate(x, y, z), 0x202226),
  paintGeo(new THREE.CylinderGeometry(r * 0.56, r * 0.56, w + 0.02, 10).rotateZ(PI / 2).translate(x, y, z), 0xb8bec6),
];
const makeSingleWheelGeo = (r = 0.32, w = 0.22) => mergeColoredGeos(gWheelParts(r, w, 0, 0, 0));

// Bake alternating charcoal checker squares directly onto an outer side panel (taxi identity survives dents & wrecks)
function taxiCheckerBoxes(xOuter, yCenter, z0, z1, side, thickness = 0.014) {
  const out = [];
  const step = 0.22;
  const n = max(1, Math.floor((z1 - z0) / step));
  const w = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    const zc = z0 + (i + 0.5) * w;
    if ((Math.round(zc / step) & 1) === 0) {
      out.push(gBox(thickness, 0.095, w * 0.94, xOuter + side * 0.008, yCenter, zc, 0x1b1c20));
    }
  }
  return out;
}

export function canvasSignTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- Parked Cars (GaT-prep box kit: sedan, NYC yellow taxi, tall delivery van) ----------
export function makeVehicleGeos(kind) {
  const W = S.car.w;
  const spec = S.cars.find(c => c[0] === kind) || S.cars[0];
  const L = spec[2];
  const H = spec[3];
  const body = []; // low-poly intact chassis (tinted per instance)
  const trim = []; // low-poly intact trim + glass + mirrors + wheels
  const trimNoWheels = []; // intact trim minus wheels (for spinning wheels in traffic.js)
  const parts = []; // named pre-segmented parts for src/view/wrecks.js
  const wheelPos = [];
  const lights = { head: [], tail: [] };

  const addPart = (part, geo, {
    tinted = false,
    role = 'bit',
    pivot = [0, 0, 0],
    axis = [0, 1, 0],
    swing = 0,
    glassHex = 0,
    radius = 0,
    side = 0,
  } = {}) => {
    parts.push({ part, geo, tinted, role, pivot, axis, swing, glassHex, radius, side });
  };

  if (kind === 'van') {
    // Tall boxy step-van flush at roof height H (1.95 m) so Harambe stands cleanly on the roof
    const baseY = 0.36;
    const cargoH = H - baseY;
    const midY = baseY + cargoH * 0.5;
    const wr = 0.36, ww = 0.24;

    body.push(
      gBox(W, cargoH, L * 0.96, 0, midY, -L * 0.02, 0xffffff),
      gBox(W * 0.96, 0.56, L * 0.14, 0, 0.64, L * 0.44, 0xffffff),
    );
    const vanTrimBase = [
      gBox(W * 0.88, 0.62, 0.08, 0, 1.38, L * 0.46, 0x283848),
      gBox(W * 0.80, 0.48, 0.06, 0, 1.38, L * 0.49, 0x8bb4d0),
      gBox(0.06, 0.52, 0.95, -W * 0.5 - 0.01, 1.36, L * 0.28, 0x3b4e60),
      gBox(0.06, 0.52, 0.95, W * 0.5 + 0.01, 1.36, L * 0.28, 0x3b4e60),
      // Side mirrors
      gBox(0.10, 0.24, 0.10, W * 0.54, 1.24, L * 0.34, 0x2a2d32),
      gBox(0.10, 0.24, 0.10, -W * 0.54, 1.24, L * 0.34, 0x2a2d32),
      // Rear double-door seam & bumpers
      gBox(0.05, cargoH * 0.82, 0.05, 0, baseY + cargoH * 0.46, -L * 0.5 + 0.08, 0x454a52),
      gBox(W * 1.03, 0.20, 0.22, 0, 0.36, L * 0.49, 0x3c4148),
      gBox(W * 1.03, 0.20, 0.22, 0, 0.36, -L * 0.49, 0x3c4148),
      // Grille, headlights, taillights
      gBox(W * 0.52, 0.30, 0.06, 0, 0.66, L * 0.51, 0x26292e),
      gBox(0.32, 0.18, 0.06, -W * 0.34, 0.68, L * 0.51, 0xfff0c4),
      gBox(0.32, 0.18, 0.06, W * 0.34, 0.68, L * 0.51, 0xfff0c4),
      gBox(0.24, 0.36, 0.06, -W * 0.40, 0.78, -L * 0.505, 0xc82a2a),
      gBox(0.24, 0.36, 0.06, W * 0.40, 0.78, -L * 0.505, 0xc82a2a),
      // Roof rack ribs
      gBox(W * 0.86, 0.05, 0.12, 0, H + 0.01, -L * 0.25, 0x5c626b),
      gBox(W * 0.86, 0.05, 0.12, 0, H + 0.01, L * 0.05, 0x5c626b),
    ];
    trimNoWheels.push(...vanTrimBase);
    trim.push(...vanTrimBase);

    const wCoords = [
      [W * 0.47, wr, L * 0.31, 1, 'wheelFL'],
      [-W * 0.47, wr, L * 0.31, -1, 'wheelFR'],
      [W * 0.47, wr, -L * 0.31, 1, 'wheelRL'],
      [-W * 0.47, wr, -L * 0.31, -1, 'wheelRR'],
    ];
    for (const [wx, wy, wz, sd, name] of wCoords) {
      trim.push(...gWheel(wr, ww, wx, wy, wz));
      wheelPos.push([wx, wy, wz, wr]);
      addPart(name, mergeColoredGeos(gWheelParts(wr, ww, wx, wy, wz)), {
        role: 'wheel', pivot: [wx, wy, wz], radius: wr, side: sd,
      });
    }
    lights.head.push([W * 0.34, 0.68, L * 0.54], [-W * 0.34, 0.68, L * 0.54]);
    lights.tail.push([W * 0.40, 0.78, -L * 0.53], [-W * 0.40, 0.78, -L * 0.53]);

    // Named pre-segmented wreck parts
    // Recessed dark chassis, engine block, cab bulkhead & seats
    addPart('chassis', mergeColoredGeos([
      gBox(W * 0.88, 0.14, L * 0.90, 0, baseY + 0.06, -L * 0.02, 0x202226, 2, 1, 4),
      gBox(W * 0.46, 0.36, L * 0.12, 0, baseY + 0.24, L * 0.41, 0x3b3f47),
      gBox(W * 0.78, 0.42, 0.10, 0, baseY + 0.42, L * 0.12, 0x25272b),
      gBox(0.50, 0.34, 0.46, W * 0.24, baseY + 0.28, L * 0.24, 0x363940),
      gBox(0.50, 0.34, 0.46, -W * 0.24, baseY + 0.28, L * 0.24, 0x363940),
    ]), { role: 'core', pivot: [0, baseY + 0.06, 0] });

    // Short front nose bonnet
    addPart('bonnet', gBox(W * 0.94, 0.18, L * 0.16, 0, 0.86, L * 0.43, 0xffffff, 4, 1, 2), {
      tinted: true, role: 'hinged', pivot: [0, 0.92, L * 0.36], axis: [1, 0, 0], swing: -0.85,
    });
    // Roof slab flush with H
    addPart('roof', gBox(W * 0.98, 0.12, L * 0.94, 0, H - 0.06, -L * 0.02, 0xffffff, 4, 1, 6), {
      tinted: true, role: 'roof', pivot: [0, H - 0.06, -L * 0.02],
    });
    // Front cab doors
    addPart('doorFL', gBox(0.10, 0.74, L * 0.24, W * 0.47, 0.76, L * 0.26, 0xffffff, 1, 3, 3), {
      tinted: true, role: 'hinged', pivot: [W * 0.49, 0.76, L * 0.38], axis: [0, 1, 0], swing: -1.05, side: 1,
    });
    addPart('doorFR', gBox(0.10, 0.74, L * 0.24, -W * 0.47, 0.76, L * 0.26, 0xffffff, 1, 3, 3), {
      tinted: true, role: 'hinged', pivot: [-W * 0.49, 0.76, L * 0.38], axis: [0, 1, 0], swing: 1.05, side: -1,
    });
    // Cargo side walls (pre-segmented for clean crumpling)
    addPart('sideL', gBox(0.10, cargoH - 0.08, L * 0.62, W * 0.47, midY, -L * 0.17, 0xffffff, 1, 3, 5), {
      tinted: true, role: 'panel', pivot: [W * 0.47, midY, -L * 0.17], side: 1,
    });
    addPart('sideR', gBox(0.10, cargoH - 0.08, L * 0.62, -W * 0.47, midY, -L * 0.17, 0xffffff, 1, 3, 5), {
      tinted: true, role: 'panel', pivot: [-W * 0.47, midY, -L * 0.17], side: -1,
    });
    // Cab front fascia & windshield surround + rear frame
    addPart('wingFL', gBox(0.12, 0.56, L * 0.12, W * 0.44, 0.64, L * 0.44, 0xffffff, 1, 2, 2), {
      tinted: true, role: 'panel', pivot: [W * 0.44, 0.64, L * 0.44], side: 1,
    });
    addPart('wingFR', gBox(0.12, 0.56, L * 0.12, -W * 0.44, 0.64, L * 0.44, 0xffffff, 1, 2, 2), {
      tinted: true, role: 'panel', pivot: [-W * 0.44, 0.64, L * 0.44], side: -1,
    });
    addPart('wingRL', gBox(0.12, 0.56, L * 0.24, W * 0.46, 0.64, -L * 0.38, 0xffffff, 1, 2, 2), {
      tinted: true, role: 'panel', pivot: [W * 0.46, 0.64, -L * 0.38], side: 1,
    });
    addPart('wingRR', gBox(0.12, 0.56, L * 0.24, -W * 0.46, 0.64, -L * 0.38, 0xffffff, 1, 2, 2), {
      tinted: true, role: 'panel', pivot: [-W * 0.46, 0.64, -L * 0.38], side: -1,
    });
    addPart('frontValance', gBox(W * 0.96, 0.42, 0.10, 0, 0.57, L * 0.46, 0xffffff, 4, 2, 1), {
      tinted: true, role: 'panel', pivot: [0, 0.57, L * 0.46],
    });
    // Hinged rear double doors (right-hand rule: left swings -1.25 around +Y, right swings +1.25 around +Y)
    addPart('rearDoorL', mergeColoredGeos([
      gBox(W * 0.47, cargoH - 0.10, 0.10, W * 0.245, midY, -L * 0.47, 0xffffff, 2, 3, 1),
      gBox(0.05, cargoH * 0.80, 0.04, 0.03, baseY + cargoH * 0.46, -L * 0.50 + 0.06, 0x454a52),
    ]), {
      tinted: true, role: 'hinged', pivot: [W * 0.49, midY, -L * 0.48], axis: [0, 1, 0], swing: -1.25, side: 1,
    });
    addPart('rearDoorR', mergeColoredGeos([
      gBox(W * 0.47, cargoH - 0.10, 0.10, -W * 0.245, midY, -L * 0.47, 0xffffff, 2, 3, 1),
      gBox(0.05, cargoH * 0.80, 0.04, -0.03, baseY + cargoH * 0.46, -L * 0.50 + 0.06, 0x454a52),
    ]), {
      tinted: true, role: 'hinged', pivot: [-W * 0.49, midY, -L * 0.48], axis: [0, 1, 0], swing: 1.25, side: -1,
    });
    // Bumpers, mirrors, grille, lights, roof racks, glass
    addPart('bumperF', gBox(W * 1.03, 0.20, 0.22, 0, 0.36, L * 0.49, 0x3c4148), {
      role: 'bumper', pivot: [W * 0.44, 0.36, L * 0.49], axis: [0, 0, 1], swing: -0.26,
    });
    addPart('bumperR', gBox(W * 1.03, 0.20, 0.22, 0, 0.36, -L * 0.49, 0x3c4148), {
      role: 'bumper', pivot: [-W * 0.44, 0.36, -L * 0.49], axis: [0, 0, 1], swing: 0.26,
    });
    addPart('mirrorL', gBox(0.10, 0.24, 0.10, W * 0.54, 1.24, L * 0.34, 0x2a2d32), { role: 'bit', pivot: [W * 0.50, 1.24, L * 0.34], side: 1 });
    addPart('mirrorR', gBox(0.10, 0.24, 0.10, -W * 0.54, 1.24, L * 0.34, 0x2a2d32), { role: 'bit', pivot: [-W * 0.50, 1.24, L * 0.34], side: -1 });
    addPart('grille', gBox(W * 0.52, 0.30, 0.06, 0, 0.66, L * 0.51, 0x26292e), { role: 'bit', pivot: [0, 0.66, L * 0.51] });
    addPart('headlightL', gBox(0.32, 0.18, 0.06, W * 0.34, 0.68, L * 0.51, 0xfff0c4), { role: 'bit', pivot: [W * 0.34, 0.68, L * 0.51], side: 1 });
    addPart('headlightR', gBox(0.32, 0.18, 0.06, -W * 0.34, 0.68, L * 0.51, 0xfff0c4), { role: 'bit', pivot: [-W * 0.34, 0.68, L * 0.51], side: -1 });
    addPart('taillightL', gBox(0.24, 0.36, 0.06, W * 0.40, 0.78, -L * 0.505, 0xc82a2a), { role: 'bit', pivot: [W * 0.40, 0.78, -L * 0.505], side: 1 });
    addPart('taillightR', gBox(0.24, 0.36, 0.06, -W * 0.40, 0.78, -L * 0.505, 0xc82a2a), { role: 'bit', pivot: [-W * 0.40, 0.78, -L * 0.505], side: -1 });
    addPart('roofRackF', gBox(W * 0.86, 0.05, 0.12, 0, H + 0.01, L * 0.05, 0x5c626b), { role: 'bit', pivot: [0, H + 0.01, L * 0.05] });
    addPart('roofRackR', gBox(W * 0.86, 0.05, 0.12, 0, H + 0.01, -L * 0.25, 0x5c626b), { role: 'bit', pivot: [0, H + 0.01, -L * 0.25] });
    addPart('windshield', mergeColoredGeos([
      gBox(W * 0.88, 0.62, 0.08, 0, 1.38, L * 0.46, 0x283848),
      gBox(W * 0.80, 0.48, 0.06, 0, 1.38, L * 0.49, 0x8bb4d0),
    ]), { role: 'glass', glassHex: 0x8bb4d0, pivot: [0, 1.38, L * 0.47] });
    addPart('sideGlassL', gBox(0.06, 0.52, 0.95, W * 0.5 + 0.01, 1.36, L * 0.28, 0x3b4e60), {
      role: 'glass', glassHex: 0x3b4e60, pivot: [W * 0.5, 1.36, L * 0.28], side: 1,
    });
    addPart('sideGlassR', gBox(0.06, 0.52, 0.95, -W * 0.5 - 0.01, 1.36, L * 0.28, 0x3b4e60), {
      role: 'glass', glassHex: 0x3b4e60, pivot: [-W * 0.5, 1.36, L * 0.28], side: -1,
    });
  } else {
    // Sedan or NYC yellow taxi
    const isTaxi = kind === 'taxi';
    const baseY = 0.32;
    const lowH = isTaxi ? 0.58 : 0.56;
    const beltY = baseY + lowH;
    const cabH = H - beltY;
    const midDoorY = baseY + lowH * 0.5;
    const wr = 0.32, ww = 0.22;

    body.push(
      gBox(W, lowH, L, 0, midDoorY, 0, 0xffffff),
      gBox(W * 0.86, cabH, L * 0.52, 0, beltY + cabH * 0.5 - 0.01, -L * 0.04, 0xffffff),
    );
    const carTrimBase = [
      paintGeo(new THREE.BoxGeometry(W * 0.82, cabH * 0.88, 0.08).rotateX(-0.42).translate(0, beltY + cabH * 0.46, L * 0.24), 0x8bb6d4),
      paintGeo(new THREE.BoxGeometry(W * 0.82, cabH * 0.84, 0.08).rotateX(0.46).translate(0, beltY + cabH * 0.44, -L * 0.32), 0x7094b0),
      gBox(W * 0.88, cabH * 0.72, L * 0.44, 0, beltY + cabH * 0.48, -L * 0.04, 0x35495c),
      gBox(W * 0.895, cabH * 0.78, 0.14, 0, beltY + cabH * 0.46, -L * 0.04, 0x2a2d32),
      // Side mirrors
      gBox(0.10, 0.10, 0.14, W * 0.49, beltY + 0.07, L * 0.20, 0x282b30),
      gBox(0.10, 0.10, 0.14, -W * 0.49, beltY + 0.07, L * 0.20, 0x282b30),
      // Bumpers
      gBox(W * 1.03, 0.18, 0.18, 0, 0.35, L * 0.50, 0x363a40),
      gBox(W * 1.03, 0.18, 0.18, 0, 0.35, -L * 0.50, 0x363a40),
      // Grille, headlights, taillights
      gBox(W * 0.46, 0.22, 0.05, 0, 0.58, L * 0.505, 0x24262b),
      gBox(0.32, 0.16, 0.06, -W * 0.34, 0.62, L * 0.505, 0xfff2c6),
      gBox(0.32, 0.16, 0.06, W * 0.34, 0.62, L * 0.505, 0xfff2c6),
      gBox(0.34, 0.16, 0.06, -W * 0.34, 0.64, -L * 0.505, 0xc82a2a),
      gBox(0.34, 0.16, 0.06, W * 0.34, 0.64, -L * 0.505, 0xc82a2a),
    ];
    if (isTaxi) {
      for (let i = 0; i < 8; i++) {
        const z = -L * 0.32 + i * (L * 0.09);
        const col = i % 2 ? 0x1b1c20 : 0xf2c230;
        carTrimBase.push(gBox(W + 0.02, 0.10, L * 0.085, 0, 0.66, z, col));
      }
      carTrimBase.push(
        gBox(0.62, 0.20, 0.26, 0, H + 0.08, -L * 0.02, 0xfff6d1),
        gBox(0.66, 0.05, 0.30, 0, H + 0.0, -L * 0.02, 0x222428),
      );
    }
    trimNoWheels.push(...carTrimBase);
    trim.push(...carTrimBase);

    const wCoords = [
      [W * 0.46, wr, L * 0.30, 1, 'wheelFL'],
      [-W * 0.46, wr, L * 0.30, -1, 'wheelFR'],
      [W * 0.46, wr, -L * 0.30, 1, 'wheelRL'],
      [-W * 0.46, wr, -L * 0.30, -1, 'wheelRR'],
    ];
    for (const [wx, wy, wz, sd, name] of wCoords) {
      trim.push(...gWheel(wr, ww, wx, wy, wz));
      wheelPos.push([wx, wy, wz, wr]);
      addPart(name, mergeColoredGeos(gWheelParts(wr, ww, wx, wy, wz)), {
        role: 'wheel', pivot: [wx, wy, wz], radius: wr, side: sd,
      });
    }
    lights.head.push([W * 0.34, 0.62, L * 0.535], [-W * 0.34, 0.62, L * 0.535]);
    lights.tail.push([W * 0.34, 0.64, -L * 0.535], [-W * 0.34, 0.64, -L * 0.535]);

    // Named pre-segmented wreck parts
    const panelWithTaxiBelt = (baseBoxes, xOuter, z0, z1, sd) => {
      if (!isTaxi) return baseBoxes.length === 1 ? baseBoxes[0] : mergeColoredGeos(baseBoxes);
      return mergeColoredGeos([...baseBoxes, ...taxiCheckerBoxes(xOuter, 0.66, z0, z1, sd)]);
    };

    // Recessed dark chassis, engine block & cabin seats (revealed when bonnet/doors open)
    addPart('chassis', mergeColoredGeos([
      gBox(W * 0.88, 0.14, L * 0.92, 0, baseY + 0.07, 0, 0x202226, 2, 1, 4),
      gBox(W * 0.48, 0.32, L * 0.20, 0, baseY + 0.26, L * 0.35, 0x3b3f47),
      gBox(W * 0.66, 0.08, L * 0.16, 0, baseY + 0.42, L * 0.33, 0x2c3038),
      // Cabin dashboard & seats
      gBox(W * 0.78, 0.36, 0.20, 0, baseY + 0.38, L * 0.19, 0x24262b),
      gBox(0.46, 0.30, 0.44, W * 0.22, baseY + 0.24, L * 0.04, 0x363940),
      gBox(0.46, 0.30, 0.44, -W * 0.22, baseY + 0.24, L * 0.04, 0x363940),
      gBox(W * 0.74, 0.32, 0.42, 0, baseY + 0.25, -L * 0.17, 0x32353c),
      // Dark boot interior cavity
      gBox(W * 0.80, 0.12, L * 0.20, 0, baseY + 0.18, -L * 0.38, 0x1d1f24),
    ]), { role: 'core', pivot: [0, baseY + 0.07, 0] });

    // Bonnet (pivot at rear edge so front +Z tilts UP when rotated by negative X angle)
    addPart('bonnet', gBox(W * 0.90, 0.11, L * 0.27, 0, beltY - 0.055, L * 0.355, 0xffffff, 4, 1, 3), {
      tinted: true, role: 'hinged', pivot: [0, beltY, L * 0.22], axis: [1, 0, 0], swing: -0.92,
    });
    // Boot / trunk lid (pivot at front edge so rear -Z tilts UP when rotated by positive X angle)
    addPart('boot', gBox(W * 0.90, 0.11, L * 0.22, 0, beltY - 0.055, -L * 0.38, 0xffffff, 4, 1, 3), {
      tinted: true, role: 'hinged', pivot: [0, beltY, -L * 0.27], axis: [1, 0, 0], swing: 0.88,
    });
    // Roof panel + A/B/C pillars
    addPart('roof', mergeColoredGeos([
      gBox(W * 0.86, 0.10, L * 0.50, 0, H - 0.05, -L * 0.04, 0xffffff, 4, 1, 4),
      gBox(0.08, cabH, 0.10, W * 0.40, beltY + cabH * 0.5, L * 0.19, 0xffffff),
      gBox(0.08, cabH, 0.10, -W * 0.40, beltY + cabH * 0.5, L * 0.19, 0xffffff),
      gBox(0.08, cabH, 0.14, W * 0.41, beltY + cabH * 0.5, -L * 0.04, 0x2a2d32),
      gBox(0.08, cabH, 0.14, -W * 0.41, beltY + cabH * 0.5, -L * 0.04, 0x2a2d32),
      gBox(0.10, cabH, 0.12, W * 0.40, beltY + cabH * 0.5, -L * 0.27, 0xffffff),
      gBox(0.10, cabH, 0.12, -W * 0.40, beltY + cabH * 0.5, -L * 0.27, 0xffffff),
    ]), { tinted: true, role: 'roof', pivot: [0, H - 0.05, -L * 0.04] });

    // Front & rear doors (front-edge hinges: left swings -1.05 around +Y, right swings +1.05 around +Y)
    addPart('doorFL', panelWithTaxiBelt([
      gBox(0.10, lowH - 0.02, L * 0.26, W * 0.45, midDoorY, L * 0.11, 0xffffff, 1, 2, 3),
    ], W * 0.5, -L * 0.02, L * 0.24, 1), {
      tinted: true, role: 'hinged', pivot: [W * 0.49, midDoorY, L * 0.24], axis: [0, 1, 0], swing: -1.05, side: 1,
    });
    addPart('doorFR', panelWithTaxiBelt([
      gBox(0.10, lowH - 0.02, L * 0.26, -W * 0.45, midDoorY, L * 0.11, 0xffffff, 1, 2, 3),
    ], -W * 0.5, -L * 0.02, L * 0.24, -1), {
      tinted: true, role: 'hinged', pivot: [-W * 0.49, midDoorY, L * 0.24], axis: [0, 1, 0], swing: 1.05, side: -1,
    });
    addPart('doorRL', panelWithTaxiBelt([
      gBox(0.10, lowH - 0.02, L * 0.25, W * 0.45, midDoorY, -L * 0.145, 0xffffff, 1, 2, 3),
    ], W * 0.5, -L * 0.27, -L * 0.02, 1), {
      tinted: true, role: 'hinged', pivot: [W * 0.49, midDoorY, -L * 0.02], axis: [0, 1, 0], swing: -1.05, side: 1,
    });
    addPart('doorRR', panelWithTaxiBelt([
      gBox(0.10, lowH - 0.02, L * 0.25, -W * 0.45, midDoorY, -L * 0.145, 0xffffff, 1, 2, 3),
    ], -W * 0.5, -L * 0.27, -L * 0.02, -1), {
      tinted: true, role: 'hinged', pivot: [-W * 0.49, midDoorY, -L * 0.02], axis: [0, 1, 0], swing: 1.05, side: -1,
    });

    // Wings / fenders (segmented, with taxi checker belt baked onto outer face)
    addPart('wingFL', panelWithTaxiBelt([
      gBox(0.12, lowH, L * 0.26, W * 0.44, midDoorY, L * 0.365, 0xffffff, 1, 2, 3),
    ], W * 0.5, L * 0.24, L * 0.49, 1), {
      tinted: true, role: 'panel', pivot: [W * 0.44, midDoorY, L * 0.365], side: 1,
    });
    addPart('wingFR', panelWithTaxiBelt([
      gBox(0.12, lowH, L * 0.26, -W * 0.44, midDoorY, L * 0.365, 0xffffff, 1, 2, 3),
    ], -W * 0.5, L * 0.24, L * 0.49, -1), {
      tinted: true, role: 'panel', pivot: [-W * 0.44, midDoorY, L * 0.365], side: -1,
    });
    addPart('wingRL', panelWithTaxiBelt([
      gBox(0.12, lowH, L * 0.23, W * 0.44, midDoorY, -L * 0.38, 0xffffff, 1, 2, 3),
    ], W * 0.5, -L * 0.49, -L * 0.27, 1), {
      tinted: true, role: 'panel', pivot: [W * 0.44, midDoorY, -L * 0.38], side: 1,
    });
    addPart('wingRR', panelWithTaxiBelt([
      gBox(0.12, lowH, L * 0.23, -W * 0.44, midDoorY, -L * 0.38, 0xffffff, 1, 2, 3),
    ], -W * 0.5, -L * 0.49, -L * 0.27, -1), {
      tinted: true, role: 'panel', pivot: [-W * 0.44, midDoorY, -L * 0.38], side: -1,
    });

    // Front & rear valances
    addPart('frontValance', gBox(W * 0.94, lowH - 0.08, 0.10, 0, baseY + (lowH - 0.08) * 0.5, L * 0.455, 0xffffff, 4, 2, 1), {
      tinted: true, role: 'panel', pivot: [0, baseY + 0.24, L * 0.455],
    });
    addPart('rearValance', gBox(W * 0.94, lowH - 0.08, 0.10, 0, baseY + (lowH - 0.08) * 0.5, -L * 0.455, 0xffffff, 4, 2, 1), {
      tinted: true, role: 'panel', pivot: [0, baseY + 0.24, -L * 0.455],
    });

    // Bumpers, mirrors, grille, lights, glass
    addPart('bumperF', gBox(W * 1.03, 0.18, 0.18, 0, 0.35, L * 0.50, 0x363a40), {
      role: 'bumper', pivot: [W * 0.44, 0.35, L * 0.50], axis: [0, 0, 1], swing: -0.26,
    });
    addPart('bumperR', gBox(W * 1.03, 0.18, 0.18, 0, 0.35, -L * 0.50, 0x363a40), {
      role: 'bumper', pivot: [-W * 0.44, 0.35, -L * 0.50], axis: [0, 0, 1], swing: 0.26,
    });
    addPart('mirrorL', gBox(0.10, 0.10, 0.14, W * 0.49, beltY + 0.07, L * 0.20, 0x282b30), { role: 'bit', pivot: [W * 0.46, beltY + 0.07, L * 0.20], side: 1 });
    addPart('mirrorR', gBox(0.10, 0.10, 0.14, -W * 0.49, beltY + 0.07, L * 0.20, 0x282b30), { role: 'bit', pivot: [-W * 0.46, beltY + 0.07, L * 0.20], side: -1 });
    addPart('grille', gBox(W * 0.46, 0.22, 0.05, 0, 0.58, L * 0.505, 0x24262b), { role: 'bit', pivot: [0, 0.58, L * 0.505] });
    addPart('headlightL', gBox(0.32, 0.16, 0.06, W * 0.34, 0.62, L * 0.505, 0xfff2c6), { role: 'bit', pivot: [W * 0.34, 0.62, L * 0.505], side: 1 });
    addPart('headlightR', gBox(0.32, 0.16, 0.06, -W * 0.34, 0.62, L * 0.505, 0xfff2c6), { role: 'bit', pivot: [-W * 0.34, 0.62, L * 0.505], side: -1 });
    addPart('taillightL', gBox(0.34, 0.16, 0.06, W * 0.34, 0.64, -L * 0.505, 0xc82a2a), { role: 'bit', pivot: [W * 0.34, 0.64, -L * 0.505], side: 1 });
    addPart('taillightR', gBox(0.34, 0.16, 0.06, -W * 0.34, 0.64, -L * 0.505, 0xc82a2a), { role: 'bit', pivot: [-W * 0.34, 0.64, -L * 0.505], side: -1 });
    addPart('windshield', paintGeo(new THREE.BoxGeometry(W * 0.82, cabH * 0.88, 0.08).rotateX(-0.42).translate(0, beltY + cabH * 0.46, L * 0.24), 0x8bb6d4), {
      role: 'glass', glassHex: 0x8bb6d4, pivot: [0, beltY + cabH * 0.46, L * 0.24],
    });
    addPart('rearGlass', paintGeo(new THREE.BoxGeometry(W * 0.82, cabH * 0.84, 0.08).rotateX(0.46).translate(0, beltY + cabH * 0.44, -L * 0.32), 0x7094b0), {
      role: 'glass', glassHex: 0x7094b0, pivot: [0, beltY + cabH * 0.44, -L * 0.32],
    });
    addPart('sideGlassL', gBox(0.06, cabH * 0.72, L * 0.44, W * 0.41, beltY + cabH * 0.48, -L * 0.04, 0x35495c), {
      role: 'glass', glassHex: 0x35495c, pivot: [W * 0.41, beltY + cabH * 0.48, -L * 0.04], side: 1,
    });
    addPart('sideGlassR', gBox(0.06, cabH * 0.72, L * 0.44, -W * 0.41, beltY + cabH * 0.48, -L * 0.04, 0x35495c), {
      role: 'glass', glassHex: 0x35495c, pivot: [-W * 0.41, beltY + cabH * 0.48, -L * 0.04], side: -1,
    });
    if (isTaxi) {
      addPart('taxiSign', mergeColoredGeos([
        gBox(0.62, 0.20, 0.26, 0, H + 0.08, -L * 0.02, 0xfff6d1),
        gBox(0.66, 0.05, 0.30, 0, H + 0.0, -L * 0.02, 0x222428),
      ]), { role: 'bit', pivot: [0, H + 0.05, -L * 0.02] });
    }
  }

  return {
    body: mergeColoredGeos(body),
    trim: mergeColoredGeos(trim),
    trimNoWheels: mergeColoredGeos(trimNoWheels),
    wheelGeo: makeSingleWheelGeo(0.32, 0.22),
    wheelPos,
    lights,
    pieces: { body, trim, parts },
    W, L, H,
  };
}

export function buildParkedCars(capPerKind = 520) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.20 });
  const flashGeo = mergeColoredGeos([
    gBox(0.38, 0.22, 0.12, -S.car.w * 0.34, 0.64, 0.50, 0xfff0a0),
    gBox(0.38, 0.22, 0.12, S.car.w * 0.34, 0.64, 0.50, 0xfff0a0),
    gBox(0.40, 0.22, 0.12, -S.car.w * 0.34, 0.64, -0.50, 0xff5a22),
    gBox(0.40, 0.22, 0.12, S.car.w * 0.34, 0.64, -0.50, 0xff5a22),
  ]);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffc84a });

  const sets = {};
  for (const kind of ['car', 'taxi', 'van']) {
    const geos = makeVehicleGeos(kind);
    const body = new THREE.InstancedMesh(geos.body, bodyMat, capPerKind);
    const trim = new THREE.InstancedMesh(geos.trim, trimMat, capPerKind);
    body.castShadow = body.receiveShadow = true;
    trim.castShadow = trim.receiveShadow = true;
    body.count = trim.count = 0;
    group.add(body, trim);
    sets[kind] = { body, trim, W: geos.W, L: geos.L, H: geos.H, list: [] };
  }

  const alarmMesh = new THREE.InstancedMesh(flashGeo, flashMat, 16);
  alarmMesh.count = 0;
  alarmMesh.frustumCulled = false;
  group.add(alarmMesh);

  const alarms = [];
  const obj = new THREE.Object3D();
  const col = new THREE.Color();
  const byCar = new Map();

  function dress(cars) {
    byCar.clear();
    alarms.length = 0;
    alarmMesh.count = 0;
    for (const k in sets) sets[k].list.length = 0;
    for (const car of cars) {
      const s = sets[car.kind] || sets.car;
      if (s.list.length >= capPerKind) continue;
      const idx = s.list.length;
      s.list.push(car);
      const facingZ = car.side > 0 ? 0 : PI; // right-hand kerb parks facing forward/south, opposite faces north
      const tint = car.kind === 'taxi' ? TAXI_COLOR : CAR_PALETTE[car.tint % CAR_PALETTE.length];
      obj.position.set(car.x, 0, car.z);
      obj.rotation.set(0, facingZ, 0);
      obj.scale.set(1, 1, 1);
      obj.updateMatrix();
      s.body.setMatrixAt(idx, obj.matrix);
      s.trim.setMatrixAt(idx, obj.matrix);
      s.body.setColorAt(idx, col.setHex(tint));
      byCar.set(car, { kind: car.kind, idx, base: tint, facingZ, x: car.x, z: car.z, l: car.l });
    }
    for (const k in sets) {
      const s = sets[k];
      s.body.count = s.trim.count = s.list.length;
      s.body.instanceMatrix.needsUpdate = s.trim.instanceMatrix.needsUpdate = true;
      if (s.body.instanceColor) s.body.instanceColor.needsUpdate = true;
    }
  }

  // a parked car that has been hit is drawn by src/view/wrecks.js from then on: take it out of the instanced rows
  function hide(car) {
    const info = byCar.get(car);
    if (!info || info.gone) return;
    info.gone = true;
    const i = alarms.findIndex(a => a.car === car);
    if (i >= 0) alarms.splice(i, 1);
    const s = sets[info.kind] || sets.car;
    obj.position.set(0, -50, 0); obj.rotation.set(0, 0, 0); obj.scale.set(0, 0, 0); obj.updateMatrix();
    s.body.setMatrixAt(info.idx, obj.matrix); s.trim.setMatrixAt(info.idx, obj.matrix);
    s.body.instanceMatrix.needsUpdate = s.trim.instanceMatrix.needsUpdate = true;
  }

  function triggerAlarm(car) {
    const info = byCar.get(car);
    if (!info || info.gone) return;
    const existing = alarms.find(a => a.car === car);
    if (existing) { existing.t = 1.6; return; }
    alarms.push({ car, info, t: 1.6 });
  }

  function update(dt) {
    if (!alarms.length) { if (alarmMesh.count) alarmMesh.count = 0; return; }
    let activeFlash = 0;
    for (let i = alarms.length - 1; i >= 0; i--) {
      const a = alarms[i];
      a.t -= dt;
      const { info } = a;
      const s = sets[info.kind] || sets.car;
      const blink = a.t > 0 && ((a.t * 8) | 0) % 2 === 0;
      const rock = a.t > 0 ? sin(a.t * 30) * 0.025 * min(1, a.t) : 0;

      obj.position.set(info.x, 0, info.z);
      obj.rotation.set(0, info.facingZ, rock);
      obj.scale.set(1, 1, 1);
      obj.updateMatrix();
      s.body.setMatrixAt(info.idx, obj.matrix);
      s.trim.setMatrixAt(info.idx, obj.matrix);
      s.body.setColorAt(info.idx, col.setHex(blink ? 0xffae34 : info.base));
      s.body.instanceMatrix.needsUpdate = s.trim.instanceMatrix.needsUpdate = true;
      if (s.body.instanceColor) s.body.instanceColor.needsUpdate = true;

      if (blink && activeFlash < 16) {
        obj.position.set(info.x, 0, info.z);
        obj.rotation.set(0, info.facingZ, rock);
        obj.scale.set(1, 1, info.l);
        obj.updateMatrix();
        alarmMesh.setMatrixAt(activeFlash++, obj.matrix);
      }
      if (a.t <= 0) {
        obj.position.set(info.x, 0, info.z);
        obj.rotation.set(0, info.facingZ, 0);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();
        s.body.setMatrixAt(info.idx, obj.matrix);
        s.trim.setMatrixAt(info.idx, obj.matrix);
        s.body.setColorAt(info.idx, col.setHex(info.base));
        alarms.splice(i, 1);
      }
    }
    alarmMesh.count = activeFlash;
    alarmMesh.instanceMatrix.needsUpdate = true;
  }

  return { group, dress, alarm: triggerAlarm, hide, update, clear: () => { alarms.length = 0; alarmMesh.count = 0; } };
}

// ---------- Lamp Post (GaT-prep portland-sights.js style, bendable 0..1) ----------
const LAMP_SEG = 7;
export function createLampPost({ emissive = true } = {}) {
  const root = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2c2a35, roughness: 0.55, metalness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x454354, roughness: 0.5, metalness: 0.55 });
  const glowMat = emissive
    ? new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffd066, emissiveIntensity: 1.4, roughness: 0.2 })
    : new THREE.MeshStandardMaterial({ color: 0xffe9a8, roughness: 0.35 });

  // Ornate pedestal base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.85, 8).translate(0, 0.425, 0), ironMat);
  base.castShadow = true;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 8).translate(0, 0.85, 0), trimMat);
  root.add(base, collar);

  // Segmented shaft for smooth comic bending (`setLampBend`)
  const segs = [];
  const segLen = 3.55 / LAMP_SEG;
  let parent = root;
  let startY = 0.88;
  for (let i = 0; i < LAMP_SEG; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(0, i === 0 ? startY : segLen, 0);
    const r0 = 0.105 - (i / LAMP_SEG) * 0.032;
    const r1 = 0.105 - ((i + 1) / LAMP_SEG) * 0.032;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, segLen + 0.04, 8).translate(0, segLen * 0.5, 0), ironMat);
    cyl.castShadow = true;
    pivot.add(cyl);
    parent.add(pivot);
    segs.push(pivot);
    parent = pivot;
  }
  // GaT-prep cross-bar, cap & warm globe lantern on top segment
  const head = new THREE.Group();
  head.position.set(0, segLen, 0);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.10, 0.14), ironMat);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.56), ironMat);
  cap.position.y = 0.10;
  const lantern = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), glowMat);
  lantern.position.y = 0.36;
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 6).translate(0, 0.65, 0), ironMat);
  head.add(cross, cap, lantern, finial);
  parent.add(head);

  root.userData = { segs, glowMat, bent: -1 };
  setLampBend(root, 0);
  return root;
}

export function setLampBend(post, bent = 0) {
  const b = max(0, min(1, bent));
  if (post.userData.bent === b) return;
  post.userData.bent = b;
  const segs = post.userData.segs;
  const totalAngle = b * 1.32; // ~75 degrees bent over at full wear
  for (let i = 0; i < segs.length; i++) {
    // Bend concentrates in the upper-middle shaft for a classic cartoon bend
    const w = (i + 0.4) / segs.length;
    segs[i].rotation.z = (totalAngle / segs.length) * (0.4 + 1.2 * w);
  }
  if (post.userData.glowMat && post.userData.glowMat.emissiveIntensity !== undefined) {
    post.userData.glowMat.emissiveIntensity = b > 0.7 ? 0.35 : 1.4 - b * 0.7;
  }
}

// Static kerbside street lamps placed along both pavements (instanced, 2 draw calls)
export function buildKerbLamps(positions) {
  const postGeo = mergeColoredGeos([
    gCyl(0.14, 0.22, 0.85, 0, 0.425, 0, 0x2c2a35, 8),
    gCyl(0.08, 0.11, 3.65, 0, 2.65, 0, 0x2c2a35, 8),
    gBox(0.92, 0.10, 0.14, 0, 4.45, 0, 0x2c2a35),
    gBox(0.56, 0.12, 0.56, 0, 4.55, 0, 0x2c2a35),
    paintGeo(new THREE.ConeGeometry(0.24, 0.22, 6).translate(0, 5.10, 0), 0x2c2a35),
  ]);
  const bulbGeo = new THREE.IcosahedronGeometry(0.26, 1).translate(0, 4.82, 0);
  const postMesh = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.6 }), max(1, positions.length));
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffd066, emissiveIntensity: 1.2, roughness: 0.25 }), max(1, positions.length));
  const o = new THREE.Object3D();
  positions.forEach(([x, z], i) => {
    o.position.set(x, 0.16, z);
    o.rotation.set(0, x > 0 ? 0 : PI, 0);
    o.scale.set(1, 1, 1);
    o.updateMatrix();
    postMesh.setMatrixAt(i, o.matrix);
    bulbMesh.setMatrixAt(i, o.matrix);
  });
  postMesh.count = bulbMesh.count = positions.length;
  postMesh.castShadow = true;
  const g = new THREE.Group();
  g.add(postMesh, bulbMesh);
  return g;
}

// ---------- Mailbox (new model in GaT-prep box/cyl kit) ----------
export function buildMailboxGeometry() {
  const navy = 0x234a8a;
  const dark = 0x162d57;
  const silver = 0xdbe3ee;
  const accent = 0xc93a32;
  const parts = [
    // Four sturdy dark legs
    gBox(0.09, 0.26, 0.09, -0.22, 0.13, -0.22, dark),
    gBox(0.09, 0.26, 0.09, 0.22, 0.13, -0.22, dark),
    gBox(0.09, 0.26, 0.09, -0.22, 0.13, 0.22, dark),
    gBox(0.09, 0.26, 0.09, 0.22, 0.13, 0.22, dark),
    // Main rectangular body
    gBox(0.56, 0.72, 0.56, 0, 0.62, 0, navy),
    // Rounded barrel-vault roof
    paintGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 12, 1, false, 0, PI).rotateZ(PI / 2).rotateY(PI / 2).translate(0, 0.98, 0), navy),
    // Iconic horizontal stripe & red top trim
    gBox(0.575, 0.08, 0.575, 0, 0.80, 0, silver),
    gBox(0.575, 0.05, 0.575, 0, 0.86, 0, accent),
    // Front pull-down mail chute flap + silver handle
    paintGeo(new THREE.BoxGeometry(0.46, 0.24, 0.07).rotateX(-0.22).translate(0, 0.98, 0.27), dark),
    gBox(0.22, 0.035, 0.04, 0, 1.07, 0.30, silver),
    // Collection schedule placard on front
    gBox(0.26, 0.20, 0.025, 0, 0.58, 0.285, silver),
    // Raised bevel rim at base
    gBox(0.60, 0.05, 0.60, 0, 0.27, 0, dark),
  ];
  return mergeColoredGeos(parts);
}

let _mailboxGeo = null;
let _mailboxMat = null;
export function createMailbox() {
  if (!_mailboxGeo) {
    _mailboxGeo = buildMailboxGeometry();
    _mailboxMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  }
  const m = new THREE.Mesh(_mailboxGeo, _mailboxMat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ---------- Coffee Cup Pickup (classic NYC blue-and-white diner cup) ----------
export function createCoffeePickup() {
  const g = new THREE.Group();
  const body = mergeColoredGeos([
    gCyl(0.20, 0.14, 0.46, 0, 0.23, 0, 0xf7f5ef, 14),
    // Blue diner accent bands
    gCyl(0.193, 0.175, 0.09, 0, 0.36, 0, 0x2260b8, 14),
    gCyl(0.165, 0.150, 0.08, 0, 0.16, 0, 0x2260b8, 14),
    gCyl(0.212, 0.205, 0.06, 0, 0.47, 0, 0xfffdf8, 14), // rim
    gCyl(0.19, 0.21, 0.05, 0, 0.52, 0, 0xf2efe8, 14),   // sip lid
    gBox(0.06, 0.025, 0.08, 0.11, 0.54, 0, 0x5c3c24),  // coffee sip tab
  ]);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: 0x223866, emissiveIntensity: 0.2 });
  const cup = new THREE.Mesh(body, mat);
  cup.scale.setScalar(1.35);
  cup.castShadow = true;
  g.add(cup);

  // Subtle ground glow ring (matches banana pickup readability)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.55, 32).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x5fc3ff, transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.position.y = 0.03;
  g.add(ring);
  g.userData = { cup, ring };
  return g;
}

// ---------- Fork Sign Gantry, Finish Banners, and Median Jersey Barriers ----------
export function buildForkSign(z, isAdvance = false) {
  const g = new THREE.Group();
  const kerb = S.road + S.car.w;
  const span = kerb * 2 + 1.2;
  const h = isAdvance ? 6.4 : 6.0;
  const steel = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.55, metalness: 0.65 });

  // Steel truss uprights on each pavement
  for (const s of [-1, 1]) {
    const px = s * (kerb + 0.45);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.38, h + 1.2, 0.38), steel);
    pole.position.set(px, (h + 1.2) * 0.5, z);
    pole.castShadow = true;
    g.add(pole);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.32, 0.36), steel);
  beam.position.set(0, h + 0.6, z);
  g.add(beam);
  const beam2 = new THREE.Mesh(new THREE.BoxGeometry(span, 0.24, 0.30), steel);
  beam2.position.set(0, h - 0.6, z);
  g.add(beam2);

  const makePanel = (text, sub, bg, accent, x) => {
    const tex = canvasSignTex(512, 192, (ctx, w, hh) => {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, hh);
      ctx.strokeStyle = accent; ctx.lineWidth = 10; ctx.strokeRect(10, 10, w - 20, hh - 20);
      ctx.fillStyle = '#f8f4ea'; ctx.font = 'bold 62px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, hh * 0.42);
      ctx.font = '600 32px sans-serif'; ctx.fillStyle = '#e7decb';
      ctx.fillText(sub, w / 2, hh * 0.76);
    });
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(S.road - 0.4, (S.road - 0.4) * 0.375),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    m.position.set(x, h, z - 0.20);
    m.rotation.y = PI;
    g.add(m);
  };

  if (isAdvance) {
    makePanel('← FISH PIER', 'HARBOUR · 70 m', '#1c4d6e', '#93c8e6', S.road * 0.5 + 0.2);
    makePanel('MUSEUM →', 'BASEMENT · 70 m', '#543928', '#dfc49c', -S.road * 0.5 - 0.2);
  } else {
    makePanel('← FISH PIER', 'KEEP LEFT', '#195478', '#ffd23f', S.road * 0.5 + 0.2);
    makePanel('MUSEUM →', 'KEEP RIGHT', '#5e3d28', '#ffd23f', -S.road * 0.5 - 0.2);
  }
  return g;
}

export function buildFinishBanners() {
  const g = new THREE.Group();
  const z = S.length + 0.4;
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.7 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x4f3825, roughness: 0.85 });

  // Left (+x): Fish Pier nautical gateway
  for (const x of [S.fork.median + 0.4, S.road + 0.4]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.2, 0.32), timberMat);
    p.position.set(x, 2.6, z); p.castShadow = true; g.add(p);
  }
  const pierTex = canvasSignTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1b4e6e'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#f8f5ec'; ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('FISH PIER', w / 2, h / 2 + 3);
  });
  const pierBanner = new THREE.Mesh(new THREE.PlaneGeometry(S.road - 0.9, 1.75), new THREE.MeshBasicMaterial({ map: pierTex, side: THREE.DoubleSide }));
  pierBanner.position.set((S.fork.median + S.road) * 0.5 + 0.4, 4.3, z);
  pierBanner.rotation.y = PI;
  g.add(pierBanner);

  // Right (-x): Natural History Museum stone portal banner (NO real museum name)
  for (const x of [-(S.fork.median + 0.4), -(S.road + 0.4)]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.36, 5.2, 0.36), whiteMat);
    p.position.set(x, 2.6, z); p.castShadow = true; g.add(p);
  }
  const musTex = canvasSignTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#5a3c29'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#dfd0b4'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#f8f2e4'; ctx.font = 'bold 58px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('THE MUSEUM', w / 2, h / 2 + 3);
  });
  const musBanner = new THREE.Mesh(new THREE.PlaneGeometry(S.road - 0.9, 1.75), new THREE.MeshBasicMaterial({ map: musTex, side: THREE.DoubleSide }));
  musBanner.position.set(-(S.fork.median + S.road) * 0.5 - 0.4, 4.3, z);
  musBanner.rotation.y = PI;
  g.add(musBanner);

  return g;
}

export function buildMedianBarriers() {
  // Sloped Jersey concrete barriers + red/white reflective boards along x = 0 from fork.at to length
  const w = S.fork.median * 1.45;
  const barrierGeo = mergeColoredGeos([
    gBox(w, 0.38, 2.1, 0, 0.19, 0, 0x9fa1a6),
    gBox(w * 0.62, 0.62, 2.1, 0, 0.69, 0, 0xbec0c4),
    gBox(w * 0.68, 0.16, 1.9, 0, 0.92, 0, 0xd83b2d),
  ]);
  const stripeGeo = gBox(w * 0.72, 0.175, 0.62, 0, 0.925, 0, 0xf7f5ef);
  const beaconGeo = new THREE.IcosahedronGeometry(0.11, 0).translate(0, 1.12, 0);
  const count = Math.floor((S.length - S.fork.at) / 2.2) + 1;
  const bMesh = new THREE.InstancedMesh(barrierGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), count);
  const sMesh = new THREE.InstancedMesh(stripeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), count);
  const lMesh = new THREE.InstancedMesh(beaconGeo, new THREE.MeshStandardMaterial({ color: 0xffaa2b, emissive: 0xff8c1a, emissiveIntensity: 1.5, roughness: 0.3 }), Math.ceil(count / 4));
  const o = new THREE.Object3D();
  let li = 0;
  for (let i = 0; i < count; i++) {
    const z = S.fork.at + 1.0 + i * 2.2;
    o.position.set(0, 0, z);
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 1, 1);
    o.updateMatrix();
    bMesh.setMatrixAt(i, o.matrix);
    sMesh.setMatrixAt(i, o.matrix);
    if (i % 4 === 0 && li < lMesh.count) lMesh.setMatrixAt(li++, o.matrix);
  }
  lMesh.count = li;
  bMesh.castShadow = bMesh.receiveShadow = true;
  const g = new THREE.Group();
  g.add(bMesh, sMesh, lMesh);
  g.userData = { beaconMat: lMesh.material };
  return g;
}
