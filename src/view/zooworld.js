// 3D Zoo Gorilla Exhibit for Level 1: sunken concrete enclosure, Keeper's Gate with padlock,
// 3-stage buildable timber ramp, fractured viewing glass gallery, supply crate, rock cave & tire swing.
import * as THREE from 'three';
import { ZOO } from '../sim/zoo.js?v=8759b28';

const { sin, PI } = Math;

function canvasTex(w, h, draw, srgb = true, rep = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function concreteTex() {
  return canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#8d8c84';
    ctx.fillRect(0, 0, w, h);
    // Subtle speckle grain
    for (let i = 0; i < 4200; i++) {
      const x = (i * 97) % w, y = (i * 223 + (i >> 3) * 17) % h;
      const v = 112 + ((i * 31) % 52);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 8},0.26)`;
      ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i * 7) % 3));
    }
    // Panel seam lines & form-tie holes
    ctx.strokeStyle = 'rgba(42,40,36,0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.fillStyle = 'rgba(35,33,30,0.6)';
    for (const tx of [64, 192, 320, 448]) {
      for (const ty of [64, 192, 320, 448]) {
        ctx.beginPath(); ctx.arc(tx, ty, 5, 0, PI * 2); ctx.fill();
      }
    }
    // Bottom damp moss/grime gradient
    const g = ctx.createLinearGradient(0, h * 0.6, 0, h);
    g.addColorStop(0, 'rgba(36,42,28,0)');
    g.addColorStop(1, 'rgba(30,36,22,0.52)');
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.6, w, h * 0.4);
  }, true, true);
}

function cautionTex() {
  return canvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#383834';
    ctx.fillRect(0, 0, w, h);
    // Yellow/black diagonal hazard border
    ctx.save();
    ctx.strokeStyle = '#e5a823';
    ctx.lineWidth = 18;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = '#1d1d1b';
    ctx.setLineDash([28, 28]);
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.restore();
    ctx.fillStyle = '#e8b93a';
    ctx.font = 'bold 56px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RAMP ZONE', w / 2, h / 2 - 20);
    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#ddd6c5';
    ctx.fillText('STACK 3 TIMBERS TO CLIMB', w / 2, h / 2 + 34);
  });
}

function plaqueTex(title, lines, bg = '#1e2c20', border = '#d6a444', fg = '#f2ede0') {
  return canvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = border;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, w / 2, 58);
    ctx.fillStyle = fg;
    ctx.font = '600 22px sans-serif';
    lines.forEach((ln, i) => ctx.fillText(ln, w / 2, 108 + i * 36));
  });
}

function crateTex() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9a7144';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5c3f20';
    ctx.lineWidth = 4;
    for (let y = 0; y < h; y += 42) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.lineWidth = 18;
    ctx.strokeStyle = '#75532e';
    ctx.strokeRect(9, 9, w - 18, h - 18);
    ctx.beginPath(); ctx.moveTo(16, 16); ctx.lineTo(w - 16, h - 16); ctx.stroke();
    ctx.fillStyle = '#24180d';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ZOO MAINT.', w / 2, h / 2 - 14);
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('TOOLS INSIDE', w / 2, h / 2 + 22);
  });
}

function glassCrackTex(stage) {
  return canvasTex(512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // Subtle blue-green tint
    ctx.fillStyle = stage === 2 ? 'rgba(155, 210, 218, 0.24)' : 'rgba(180, 224, 232, 0.34)';
    ctx.fillRect(0, 0, w, h);
    // Frosty edge condensation
    const eg = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.65);
    eg.addColorStop(0, 'rgba(255,255,255,0)');
    eg.addColorStop(1, 'rgba(215,240,245,0.36)');
    ctx.fillStyle = eg;
    ctx.fillRect(0, 0, w, h);

    // Warning sticker
    ctx.fillStyle = '#d94826';
    ctx.fillRect(28, 30, 178, 56);
    ctx.fillStyle = '#fff5e6';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('CRACKED GLASS', 38, 54);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('DO NOT THROW ROCKS', 38, 76);

    // Hairline or spiderweb fractures
    const cx = w * 0.52, cy = h * 0.52;
    ctx.strokeStyle = stage === 2 ? 'rgba(240,252,255,0.82)' : 'rgba(255,255,255,0.95)';
    const rays = stage === 2 ? 7 : 16;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * PI * 2 + (i % 3) * 0.17;
      const len = stage === 2 ? (85 + (i % 4) * 28) : (180 + (i % 5) * 42);
      ctx.lineWidth = stage === 2 ? 2.5 : 4.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      const mx = cx + Math.cos(a) * len * 0.55 + Math.sin(i * 3) * 16;
      const my = cy + Math.sin(a) * len * 0.55 + Math.cos(i * 2) * 16;
      ctx.lineTo(mx, my);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }
    if (stage === 1) {
      for (const r of [42, 92, 148, 200]) {
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.beginPath(); ctx.arc(cx, cy, 34, 0, PI * 2); ctx.fill();
    }
  });
}

function exitSignTex() {
  return canvasTex(256, 96, (ctx, w, h) => {
    ctx.fillStyle = '#0f3f22';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#6cf096';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#9cffb9';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STAFF EXIT', w / 2, h / 2);
  });
}

export async function buildZooWorld(scene, q) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const tl = new THREE.TextureLoader();
  const load = (u) => new Promise((ok) => tl.load(u, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    ok(t);
  }, undefined, () => ok(null)));

  const [dirtT, grassT, barkT] = await Promise.all([
    load('./assets/dirt.webp'),
    load('./assets/grass.webp'),
    load('./assets/bark.webp'),
  ]);
  if (dirtT) dirtT.repeat.set(6, 5);
  if (grassT) grassT.repeat.set(10, 10);
  if (barkT) barkT.repeat.set(2, 4);

  const concT = concreteTex();
  concT.repeat.set(3, 1);
  const concMat = new THREE.MeshStandardMaterial({ map: concT, roughness: 0.9, metalness: 0.04 });
  const darkConcMat = new THREE.MeshStandardMaterial({ color: 0x5c5d58, roughness: 0.92, metalness: 0.05 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2d3338, roughness: 0.45, metalness: 0.72 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b6238, map: barkT || null, roughness: 0.9 });
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xa47c4a, roughness: 0.85 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xe6b43c, roughness: 0.28, metalness: 0.85, emissive: 0x3b2600, emissiveIntensity: 0.4 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6c6a64, roughness: 0.95 });

  // Enclosure floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ZOO.halfX * 2 + 0.6, ZOO.halfZ * 2 + 0.6).rotateX(-PI / 2),
    new THREE.MeshStandardMaterial({ map: dirtT, color: 0x9b876a, roughness: 0.96 }),
  );
  floor.receiveShadow = true;
  group.add(floor);

  // Inner grassy turf patches for authentic zoo exhibit look
  const turfMat = new THREE.MeshStandardMaterial({ map: grassT, color: 0x6f9446, roughness: 0.92 });
  for (const [x, z, rx, rz] of [[-4.2, -3.5, 3.8, 2.8], [3.5, -3.8, 3.4, 2.6], [3.2, 3.5, 3.6, 2.3], [-4.5, 4.2, 3.2, 2.1]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-PI / 2), turfMat);
    p.scale.set(rx, 1, rz);
    p.position.set(x, 0.015, z);
    p.receiveShadow = true;
    group.add(p);
  }

  // Concrete wall builder helper
  const addWall = (x, y, z, w, h, d, mat = concMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const W = ZOO.wallH, HX = ZOO.halfX, HZ = ZOO.halfZ, T = 0.6;

  // North wall (z = +7.0) with doorway gap x in [-1.2, +1.2]
  const nSideW = HX - ZOO.gate.halfW + 0.4;
  addWall(-(ZOO.gate.halfW + nSideW / 2), W / 2, HZ + T / 2, nSideW, W, T);
  addWall(+(ZOO.gate.halfW + nSideW / 2), W / 2, HZ + T / 2, nSideW, W, T);
  // Lintel above North gate
  addWall(0, W - 0.35, HZ + T / 2, ZOO.gate.halfW * 2 + 0.2, 0.7, T + 0.1, darkConcMat);

  // North Keeper's Gate hinged steel door
  const gatePivot = new THREE.Group();
  gatePivot.position.set(-ZOO.gate.halfW, 0, HZ + 0.18);
  const gW = ZOO.gate.halfW * 2, gH = W - 0.7;
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(gW, 0.12, 0.12), steelMat);
  topBar.position.set(gW / 2, gH - 0.06, 0);
  const midBar = new THREE.Mesh(new THREE.BoxGeometry(gW, 0.12, 0.12), steelMat);
  midBar.position.set(gW / 2, gH * 0.48, 0);
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(gW, 0.12, 0.12), steelMat);
  botBar.position.set(gW / 2, 0.08, 0);
  gatePivot.add(topBar, midBar, botBar);
  for (let i = 0; i <= 8; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, gH, 8), steelMat);
    bar.position.set((i / 8) * gW, gH / 2, 0);
    bar.castShadow = true;
    gatePivot.add(bar);
  }
  const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.14), steelMat);
  lockPlate.position.set(gW - 0.22, 1.25, -0.02);
  gatePivot.add(lockPlate);
  group.add(gatePivot);

  // Bright gold Brass Padlock on North gate
  const padlockMesh = new THREE.Group();
  const pBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.11), brassMat);
  const pShackle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 16, PI), steelMat);
  pShackle.position.y = 0.14;
  padlockMesh.add(pBody, pShackle);
  padlockMesh.position.set(gW - 0.22, 1.22, -0.11);
  gatePivot.add(padlockMesh);

  // Glowing green STAFF EXIT sign above North gate
  const exitSign = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.56, 0.12),
    new THREE.MeshStandardMaterial({ map: exitSignTex(), emissive: 0x1e6638, emissiveIntensity: 0.9, roughness: 0.4 }),
  );
  exitSign.position.set(0, W - 0.35, HZ - 0.06);
  group.add(exitSign);

  // Lit escape corridor beyond North gate
  const corrFloor = new THREE.Mesh(new THREE.PlaneGeometry(5, 8).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f6458, roughness: 0.85 }));
  corrFloor.position.set(0, 0.02, HZ + 4.0);
  group.add(corrFloor);

  // South wall (z = -7.0)
  addWall(0, W / 2, -(HZ + T / 2), HX * 2 + T * 2, W, T);

  // East wall (x = +9.0) with lowered parapet section in z in [-1.8, +1.8]
  const eSideD = HZ - 1.8 + 0.4;
  addWall(HX + T / 2, W / 2, -(1.8 + eSideD / 2), T, W, eSideD);
  addWall(HX + T / 2, W / 2, +(1.8 + eSideD / 2), T, W, eSideD);
  addWall(HX + T / 2, ZOO.eastCrestH / 2, 0, T, ZOO.eastCrestH, 3.6, darkConcMat);

  // East Ramp Zone hazard floor decal (facing center of exhibit)
  const rampDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(ZOO.ramp.halfW * 2, ZOO.ramp.x1 - ZOO.ramp.x0).rotateX(-PI / 2).rotateY(PI / 2),
    new THREE.MeshStandardMaterial({ map: cautionTex(), roughness: 0.85 }),
  );
  rampDecal.position.set((ZOO.ramp.x0 + ZOO.ramp.x1) / 2, 0.025, 0);
  rampDecal.receiveShadow = true;
  group.add(rampDecal);

  // 3-Stage Buildable Timber Ramp meshes on East wall
  const rampMeshes = [0, 1, 2].map(() => {
    const rg = new THREE.Group();
    rg.visible = false;
    group.add(rg);
    return rg;
  });
  const rx0 = ZOO.ramp.x0, rx1 = ZOO.ramp.x1, rLen = rx1 - rx0, rW = ZOO.ramp.halfW * 2 - 0.15;
  // Stage 1: stacked base logs & wedge
  for (let i = 0; i < 4; i++) {
    const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, rW, 10).rotateX(PI / 2), woodMat);
    lg.position.set(rx1 - 0.45 - i * 0.52, 0.22 + (3 - i) * 0.16, 0);
    lg.castShadow = lg.receiveShadow = true;
    rampMeshes[0].add(lg);
  }
  const s1Slope = new THREE.Mesh(new THREE.BoxGeometry(rLen * 0.72, 0.18, rW), plankMat);
  s1Slope.position.set(rx1 - rLen * 0.36, 0.42, 0);
  s1Slope.rotation.z = 0.24;
  s1Slope.castShadow = s1Slope.receiveShadow = true;
  rampMeshes[0].add(s1Slope);

  // Stage 2: taller mid-ramp trestle & angled timber deck
  const s2Deck = new THREE.Mesh(new THREE.BoxGeometry(rLen * 0.92, 0.2, rW), plankMat);
  s2Deck.position.set((rx0 + rx1) / 2 + 0.1, 0.85, 0);
  s2Deck.rotation.z = 0.35;
  s2Deck.castShadow = s2Deck.receiveShadow = true;
  rampMeshes[1].add(s2Deck);
  for (const sz of [-1.05, 1.05]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.4, 0.26), woodMat);
    post.position.set(rx1 - 0.7, 0.7, sz);
    post.castShadow = true;
    rampMeshes[1].add(post);
  }

  // Stage 3: full cleated escape ramp up to parapet top (2.45m)
  const fullLen = Math.hypot(rLen, 2.45);
  const fullAng = Math.atan2(2.45, rLen);
  const s3Deck = new THREE.Mesh(new THREE.BoxGeometry(fullLen, 0.2, rW), plankMat);
  s3Deck.position.set((rx0 + rx1) / 2, 1.22, 0);
  s3Deck.rotation.z = fullAng;
  s3Deck.castShadow = s3Deck.receiveShadow = true;
  rampMeshes[2].add(s3Deck);
  for (let i = 1; i <= 7; i++) {
    const t = i / 8;
    const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, rW - 0.1), woodMat);
    cleat.position.set(rx0 + rLen * t, 2.45 * t + 0.08, 0);
    cleat.rotation.z = fullAng;
    rampMeshes[2].add(cleat);
  }
  for (const sz of [-1.15, 1.15]) {
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.35, 0.26), woodMat);
    p1.position.set(rx1 - 0.35, 1.175, sz);
    p1.castShadow = true;
    const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.25, 0.24), woodMat);
    p2.position.set(rx0 + rLen * 0.52, 0.625, sz);
    p2.castShadow = true;
    rampMeshes[2].add(p1, p2);
  }

  // West wall (x = -9.0) with viewing glass gallery opening at z in [-0.5, +2.5] (center z = 1.0, halfW = 1.5)
  const gz = ZOO.glass.z, ghw = ZOO.glass.halfW;
  const wSouthLen = (gz - ghw) - (-HZ);
  addWall(-(HX + T / 2), W / 2, -HZ + wSouthLen / 2, T, W, wSouthLen);
  const wNorthLen = HZ - (gz + ghw);
  addWall(-(HX + T / 2), W / 2, HZ - wNorthLen / 2, T, W, wNorthLen);
  // Header above viewing glass
  addWall(-(HX + T / 2), W - 0.3, gz, T + 0.1, 0.6, ghw * 2 + 0.4, darkConcMat);
  // Steel mullions framing the center glass pane + 2 flanking decorative glass panes
  for (const mz of [gz - ghw, gz + ghw]) {
    addWall(-(HX + 0.12), W / 2, mz, 0.28, W, 0.2, steelMat);
  }
  const glassTex2 = glassCrackTex(2);
  const glassTex1 = glassCrackTex(1);
  const glassMat = new THREE.MeshStandardMaterial({
    map: glassTex2,
    transparent: true,
    opacity: 0.92,
    roughness: 0.08,
    metalness: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(ghw * 2, W - 0.6), glassMat);
  glassPane.rotation.y = PI / 2;
  glassPane.position.set(-HX - 0.05, (W - 0.6) / 2, gz);
  group.add(glassPane);

  // Shattered perimeter glass shards (shown when glassHp <= 0)
  const shardGroup = new THREE.Group();
  shardGroup.visible = false;
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xbce6ef, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.2, side: THREE.DoubleSide });
  for (let i = 0; i < 14; i++) {
    const sh = new THREE.Mesh(new THREE.ConeGeometry(0.16 + (i % 3) * 0.06, 0.42 + (i % 4) * 0.1, 3), shardMat);
    const edge = i % 4;
    if (edge === 0) { sh.position.set(-HX - 0.05, 0.15, gz - ghw + 0.35 + (i % 4) * 0.72); }
    else if (edge === 1) { sh.position.set(-HX - 0.05, W - 0.78, gz - ghw + 0.4 + (i % 4) * 0.72); sh.rotation.z = PI; }
    else if (edge === 2) { sh.position.set(-HX - 0.05, 0.5 + (i % 3) * 0.75, gz - ghw + 0.15); sh.rotation.x = PI / 2; }
    else { sh.position.set(-HX - 0.05, 0.5 + (i % 3) * 0.75, gz + ghw - 0.15); sh.rotation.x = -PI / 2; }
    shardGroup.add(sh);
  }
  group.add(shardGroup);

  // Visitor gallery floor behind West glass
  const galFloor = new THREE.Mesh(new THREE.PlaneGeometry(8, 12).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x767a74, roughness: 0.8 }));
  galFloor.position.set(-HX - 4.0, 0.02, gz);
  group.add(galFloor);

  // Raised visitor concourse deck & safety railings around perimeter walls (y = 3.2m)
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xb1aea4, roughness: 0.88 });
  const addDeck = (x, z, w, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, d), deckMat);
    m.position.set(x, W - 0.16, z);
    m.receiveShadow = true;
    group.add(m);
  };
  addDeck(0, -(HZ + 2.4), HX * 2 + 8, 4.2);
  addDeck(-(HX + 2.4), 0, 4.2, HZ * 2 + 1.2);
  // Split East deck around the ramp opening (z in [-1.8, +1.8]) so climbing over sees open sky
  addDeck(+(HX + 2.4), -4.5, 4.2, 5.4);
  addDeck(+(HX + 2.4), +4.5, 4.2, 5.4);
  // Safety tubular railings with vertical posts on all 3 sides
  const addRail = (x, z, w, d) => {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, d), steelMat);
    r.position.set(x, W + 0.92, z);
    group.add(r);
  };
  const addPost = (x, z) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6), steelMat);
    p.position.set(x, W + 0.47, z);
    group.add(p);
  };
  addRail(0, -(HZ + 0.3), HX * 2, 0.07);
  addRail(-(HX + 0.3), 0, 0.07, HZ * 2);
  addRail(+(HX + 0.3), -4.5, 0.07, 5.4);
  addRail(+(HX + 0.3), +4.5, 0.07, 5.4);
  for (let x = -HX; x <= HX; x += 3) addPost(x, -(HZ + 0.3));
  for (let z = -HZ; z <= HZ; z += 3.5) addPost(-(HX + 0.3), z);
  for (const z of [-7.0, -4.4, -1.9, 1.9, 4.4, 7.0]) addPost(+(HX + 0.3), z);

  // Surrounding park lawn & simple clustered zoo trees outside enclosure
  const parkLawn = new THREE.Mesh(
    new THREE.RingGeometry(11.5, 48, 32).rotateX(-PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x5c8044, roughness: 0.95 }),
  );
  parkLawn.position.y = W - 0.25;
  group.add(parkLawn);

  const treeTrunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 6.5, 7);
  const treeCrownGeo = new THREE.DodecahedronGeometry(2.3, 1);
  const treeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.95 });
  const treeCrownMat = new THREE.MeshStandardMaterial({ color: 0x3f6e33, roughness: 0.9 });
  const treeCrownMat2 = new THREE.MeshStandardMaterial({ color: 0x4e803b, roughness: 0.9 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    const r = 16.5 + (i % 3) * 3.5;
    const tg = new THREE.Group();
    const tr = new THREE.Mesh(treeTrunkGeo, treeTrunkMat);
    tr.position.y = 3.25;
    const sc = 0.85 + (i % 3) * 0.2;
    const cr1 = new THREE.Mesh(treeCrownGeo, treeCrownMat);
    cr1.position.y = 6.9 + (i % 2) * 0.9;
    cr1.scale.set(sc * 1.15, sc * 0.85, sc);
    const cr2 = new THREE.Mesh(treeCrownGeo, treeCrownMat2);
    cr2.position.set(1.1 * sc, 7.6 + (i % 2) * 0.6, 0.6 * sc);
    cr2.scale.setScalar(sc * 0.78);
    const cr3 = new THREE.Mesh(treeCrownGeo, treeCrownMat);
    cr3.position.set(-1.0 * sc, 6.6 + (i % 2) * 0.6, -0.5 * sc);
    cr3.scale.setScalar(sc * 0.72);
    tg.add(tr, cr1, cr2, cr3);
    tg.position.set(Math.cos(a) * r, W - 0.25, Math.sin(a) * r);
    group.add(tg);
  }

  // Keeper's Memo board & Exhibit Plaque
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 8), steelMat);
  signPost.position.set(ZOO.sign.x, 0.75, ZOO.sign.z);
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.35, 0.72, 0.08),
    new THREE.MeshStandardMaterial({
      map: plaqueTex('KEEPER MEMO', [
        '1. Gate lock rusty (wire + wrench!)',
        '2. Keep logs off East wall!',
        '3. Glass #2 cracked — NO ROCKS!',
      ], '#eee4ca', '#6d4b24', '#2a1f12'),
      roughness: 0.65,
    }),
  );
  signBoard.position.set(ZOO.sign.x, 1.55, ZOO.sign.z);
  signBoard.rotation.y = -0.35;
  group.add(signPost, signBoard);

  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.95, 0.08),
    new THREE.MeshStandardMaterial({
      map: plaqueTex('HARAMBE', [
        'Western Lowland Silverback',
        'Please do not climb railing',
      ]),
      roughness: 0.55,
    }),
  );
  plaque.position.set(-4.2, 1.8, HZ - 0.02);
  plaque.rotation.y = PI;
  group.add(plaque);

  // South Rock Shelf (climbable ledge)
  const shelf = new THREE.Mesh(
    new THREE.CylinderGeometry(ZOO.rockShelf.r * 0.94, ZOO.rockShelf.r * 1.08, ZOO.rockShelf.h, 11),
    rockMat,
  );
  shelf.position.set(ZOO.rockShelf.x, ZOO.rockShelf.h / 2, ZOO.rockShelf.z);
  shelf.castShadow = shelf.receiveShadow = true;
  group.add(shelf);
  // Faux-rock outcrop backdrop on South wall
  for (const [ox, oy, oz, sx, sy, sz] of [
    [-2.4, 1.2, -6.5, 2.2, 1.4, 1.1],
    [1.2, 1.4, -6.5, 2.0, 1.6, 1.2],
    [-0.5, 2.1, -6.7, 2.6, 1.2, 0.9],
  ]) {
    const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockMat);
    rk.position.set(ox, oy, oz);
    rk.scale.set(sx, sy, sz);
    rk.castShadow = rk.receiveShadow = true;
    group.add(rk);
  }

  // Enrichment Tire Swing post
  const tPost = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.6, 10), woodMat);
  tPost.position.set(ZOO.tirePost.x, 1.8, ZOO.tirePost.z);
  tPost.castShadow = true;
  const tArm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 0.22), woodMat);
  tArm.position.set(ZOO.tirePost.x + 0.65, 3.45, ZOO.tirePost.z);
  tArm.castShadow = true;
  group.add(tPost, tArm);

  const tirePivot = new THREE.Group();
  tirePivot.position.set(ZOO.tirePost.x + 1.15, 3.38, ZOO.tirePost.z);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0xb69c6d, roughness: 0.95 }));
  rope.position.y = -0.9;
  const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.14, 10, 18), new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.88 }));
  tire.position.y = -2.1;
  tire.castShadow = true;
  tirePivot.add(rope, tire);
  group.add(tirePivot);

  // Smashable Keeper's Supply Crate
  const crateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 1.08, 1.18),
    new THREE.MeshStandardMaterial({ map: crateTex(), roughness: 0.85 }),
  );
  crateMesh.position.set(ZOO.crate.x, 0.54, ZOO.crate.z);
  crateMesh.rotation.y = 0.22;
  crateMesh.castShadow = crateMesh.receiveShadow = true;
  group.add(crateMesh);

  // Interactive prop meshes & pulsing beacon rings
  const itemMeshes = {};
  const beaconGeo = new THREE.RingGeometry(0.55, 0.72, 24).rotateX(-PI / 2);
  const beacons = {};

  const makeProp = (id) => {
    const g = new THREE.Group();
    if (id === 'wire') {
      const m = new THREE.MeshStandardMaterial({ color: 0xc8d0d6, roughness: 0.25, metalness: 0.92, emissive: 0x203038, emissiveIntensity: 0.35 });
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24 - i * 0.02, 0.024, 8, 20), m);
        ring.rotation.x = PI / 2 + i * 0.18;
        ring.position.y = 0.12 + i * 0.06;
        g.add(ring);
      }
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 6), m);
      tail.position.set(0.22, 0.22, 0);
      tail.rotation.z = -0.5;
      g.add(tail);
    } else if (id === 'wrench') {
      const m = new THREE.MeshStandardMaterial({ color: 0xe6edf2, roughness: 0.2, metalness: 0.95, emissive: 0x26323a, emissiveIntensity: 0.4 });
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.62), m);
      shaft.position.y = 0.1;
      const head = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.036, 8, 12, PI * 1.4), m);
      head.rotation.x = PI / 2;
      head.position.set(0, 0.1, 0.34);
      g.add(shaft, head);
    } else if (id === 'log1' || id === 'log2') {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.23, 1.85, 10).rotateZ(PI / 2), woodMat);
      log.position.y = 0.22;
      log.castShadow = log.receiveShadow = true;
      g.add(log);
    } else if (id === 'plank') {
      const pl = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.56), plankMat);
      pl.position.y = 0.12;
      pl.castShadow = pl.receiveShadow = true;
      g.add(pl);
    } else if (id === 'pallet') {
      for (const sz of [-0.42, 0, 0.42]) {
        const runner = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.14), woodMat);
        runner.position.set(0, 0.06, sz);
        g.add(runner);
      }
      for (let i = -2; i <= 2; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.1), plankMat);
        slat.position.set(i * 0.25, 0.145, 0);
        slat.castShadow = slat.receiveShadow = true;
        g.add(slat);
      }
    } else if (id === 'boulder') {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), new THREE.MeshStandardMaterial({ color: 0x7b7870, roughness: 0.92 }));
      b.position.y = 0.42;
      b.scale.set(1.1, 0.92, 1.0);
      b.castShadow = b.receiveShadow = true;
      g.add(b);
    }
    group.add(g);
    itemMeshes[id] = g;

    const bm = new THREE.MeshBasicMaterial({ color: 0xffc84a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    const beacon = new THREE.Mesh(beaconGeo, bm);
    beacon.position.y = 0.04;
    group.add(beacon);
    beacons[id] = { mesh: beacon, mat: bm };
  };

  for (const id of ['wire', 'wrench', 'log1', 'log2', 'plank', 'pallet', 'boulder']) makeProp(id);

  // Route beacons visible during roar instinct pulse (senseT > 0)
  const routeBeaconMat = new THREE.MeshBasicMaterial({ color: 0x6cf096, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const gateBeacon = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.25, 24).rotateX(-PI / 2), routeBeaconMat);
  gateBeacon.position.set(0, 0.06, 6.2);
  const rampBeacon = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 24).rotateX(-PI / 2), routeBeaconMat);
  rampBeacon.position.set(6.4, 0.06, 0);
  const glassBeacon = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.32, 24).rotateX(-PI / 2), routeBeaconMat);
  glassBeacon.position.set(-7.9, 0.06, ZOO.glass.z);
  group.add(gateBeacon, rampBeacon, glassBeacon);

  const sun = new THREE.DirectionalLight(0xfff0cf, 4.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  const sh = sun.shadow.camera;
  sh.left = sh.bottom = -14;
  sh.right = sh.top = 14;
  sh.near = 1;
  sh.far = 60;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.035;
  sun.shadow.intensity = 0.85;
  const hemi = new THREE.HemisphereLight(0xd9ecff, 0x4b463a, 0.72);
  sun.visible = hemi.visible = false;
  scene.add(sun, sun.target, hemi);
  const fog = new THREE.Fog(0xa8c8e6, 28, 86);
  const skyCol = new THREE.Color(0xa8c8e6);

  return {
    group,
    show(on) {
      group.visible = sun.visible = hemi.visible = on;
      if (on) { scene.fog = fog; scene.background = skyCol; }
    },
    follow(x, z) {
      const t = 28 / q.shadow * 8;
      x = Math.round(x / t) * t;
      z = Math.round(z / t) * t;
      sun.target.position.set(x, 0, z);
      sun.position.set(x + 9, 24, z + 11);
    },
    sync(zoo, T) {
      gatePivot.rotation.y = -zoo.gateAngle;
      padlockMesh.visible = !zoo.gateOpen;

      rampMeshes[0].visible = zoo.rampStage >= 1;
      rampMeshes[1].visible = zoo.rampStage >= 2;
      rampMeshes[2].visible = zoo.rampStage >= 3;

      crateMesh.visible = zoo.crateHp > 0;
      if (zoo.crateHp === 1) {
        crateMesh.rotation.z = sin(T * 1.8) * 0.03;
        crateMesh.scale.set(0.96, 0.92, 0.96);
      } else {
        crateMesh.rotation.z = 0;
        crateMesh.scale.set(1, 1, 1);
      }

      if (zoo.glassHp <= 0) {
        glassPane.visible = false;
        shardGroup.visible = true;
      } else {
        glassPane.visible = true;
        shardGroup.visible = false;
        glassMat.map = zoo.glassHp === 1 ? glassTex1 : glassTex2;
      }

      tirePivot.rotation.z = zoo.tireSwing;

      const sense = zoo.senseT > 0 ? 1 : 0;
      for (const it of zoo.items) {
        const m = itemMeshes[it.id];
        const b = beacons[it.id];
        if (!m || !b) continue;
        const vis = it.state === 'world' || it.state === 'carried' || it.state === 'thrown';
        m.visible = vis;
        if (vis) {
          m.position.set(it.x, it.y, it.z);
          m.rotation.y = it.yaw + (it.state === 'world' && it.kind === 'tool' ? T * 0.9 : 0);
        }
        b.mesh.visible = it.state === 'world';
        if (b.mesh.visible) {
          b.mesh.position.set(it.x, it.y + 0.04, it.z);
          const pulse = 0.5 + 0.5 * sin(T * (sense ? 7.5 : 3.2) + it.x);
          b.mesh.scale.setScalar((sense ? 1.35 : 1.0) + pulse * 0.25);
          b.mat.opacity = sense ? 0.55 + pulse * 0.4 : 0.22 + pulse * 0.22;
        }
      }

      if (sense) {
        const pulse = 0.5 + 0.5 * sin(T * 6.0);
        routeBeaconMat.opacity = 0.35 + pulse * 0.45;
      } else {
        routeBeaconMat.opacity = 0;
      }
    },
  };
}
