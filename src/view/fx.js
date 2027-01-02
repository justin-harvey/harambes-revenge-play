// One Points cloud for dust, dirt, wet mud and leaves, plus 3D shockwave dust rings and bananas.
import * as THREE from 'three';
import { vrnd as rnd } from '../sim/math.js?v=db918de';
const N = 1600;
const RING_SLOTS = 3;

function buildShockRingGeo() {
  // Flared low annular skirt hugging the ground with inner/outer rings for radial streaks.
  const seg = 48;
  const pos = [], uvs = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const a = u * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    // inner skirt base (flat near ground)
    pos.push(c * 0.45, 0.02, s * 0.45); uvs.push(u, 0.0);
    // raised mid crest
    pos.push(c * 0.78, 0.40, s * 0.78); uvs.push(u, 0.48);
    // leading outer lip (wide feathered skirt)
    pos.push(c * 1.12, 0.03, s * 1.12); uvs.push(u, 1.0);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 3, b = a + 3;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
    idx.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

export class Fx {
  constructor(scene) {
    this.p = new Float32Array(N*3); this.v = new Float32Array(N*3); this.c = new Float32Array(N*4); this.s = new Float32Array(N*2); this.life = new Float32Array(N); this.max = new Float32Array(N).fill(1); this.kind = new Uint8Array(N); this.size = new Float32Array(N); this.base = new Float32Array(N); this.i = 0;
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('col', new THREE.BufferAttribute(this.c, 4)); g.setAttribute('sz', new THREE.BufferAttribute(this.s, 2));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { H: { value: 720 } }, vertexShader: 'attribute vec4 col; attribute vec2 sz; varying vec4 vC; varying float vK; uniform float H; void main(){ vC=col; vK=sz.y; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(sz.x*H*projectionMatrix[1][1]*.5/-m.z, 420.); if(col.a<=0.) gl_Position=vec4(2.,2.,2.,1.); }',
      fragmentShader: 'varying vec4 vC; varying float vK; float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);} void main(){ vec2 q=gl_PointCoord-.5; float r=length(q)*2., a; if(vK<100.){ a=smoothstep(1.,.1,r)*(.35+.9*n(q*5.+vK)*n(q*11.+vK*3.)*2.); } else if(vK<200.){ a=step(r*(1.+.5*n(q*6.+vK)),.95); } else { float t=vK; q=mat2(cos(t),-sin(t),sin(t),cos(t))*q; a=step(length(q*vec2(1.,2.6))*2.,.95); } if(a<.01) discard; gl_FragColor=vec4(vC.rgb*(vK<100.?1.:.7+.5*(.5-q.y)),vC.a*min(a,1.)); }' });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5; scene.add(this.pts);

    // 3D expanding ground shockwave dust rings
    this.ringShockGeo = buildShockRingGeo();
    this.rings = Array.from({ length: RING_SLOTS }, () => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uAlpha: { value: 0 }, uSeed: { value: 0 }, uProg: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `
          varying vec2 vUv;
          uniform float uAlpha, uSeed, uProg;
          float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
          void main(){
            float a = vUv.x * 6.283185;
            vec2 cs = vec2(cos(a), sin(a));
            float streaks = n(cs * 6.0 + vec2(uSeed, uProg * 2.4)) * 0.55 + n(cs * 16.0 + vec2(uSeed * 2.3, vUv.y * 5.0)) * 0.45;
            float vn = clamp(vUv.y + (streaks - 0.5) * 0.22, 0.0, 1.0);
            float lead = smoothstep(0.96, 0.52, vn);
            float trail = smoothstep(0.02, 0.46, vn);
            float band = lead * trail * (0.38 + 0.90 * streaks);
            vec3 c = mix(vec3(0.22, 0.15, 0.10), vec3(0.40, 0.30, 0.20), vn * 0.75 + streaks * 0.25);
            float al = band * uAlpha;
            if (al < 0.01) discard;
            gl_FragColor = vec4(c, min(0.62, al));
          }
        `,
      });
      const mesh = new THREE.Mesh(this.ringShockGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      return { mesh, mat, active: false, t: 0, dur: 0.45, maxR: 6, str: 1, x: 0, z: 0, baseY: 0 };
    });
    this.ringIdx = 0;

    // banana: bent tapered tube
    const curve = new THREE.CatmullRomCurve3([[-.16,.10,0],[-.09,.02,0],[0,-.01,0],[.09,.02,0],[.16,.11,0],[.18,.15,0]].map(a => new THREE.Vector3(...a))), b = new THREE.TubeGeometry(curve, 18, .038, 7), bp = b.attributes.position, bc = []; for (let i = 0; i < bp.count; i++) { const t = Math.floor(i/8)/18, c = curve.getPoint(t), k = Math.pow(Math.sin(Math.PI*Math.min(.97, t*.94+.04)), .5); bp.setXYZ(i, c.x+(bp.getX(i)-c.x)*k, c.y+(bp.getY(i)-c.y)*k, c.z+(bp.getZ(i)-c.z)*k); const e = t < .05 || t > .93; bc.push(...(e ? [.10,.06,.02] : [.95,.62,.03])); } b.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3)); b.computeVertexNormals();
    this.bananas = []; this.bg = new THREE.Group(); scene.add(this.bg); this.banGeo = b; this.banMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4, emissive: 0x6a4a00, emissiveIntensity: .5 }); this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false }); this.ringGeo = new THREE.RingGeometry(.5, .58, 40).rotateX(-Math.PI/2);
    // Lightweight reusable gold/crimson command pulse rings for captain orders & rallies (max 2)
    this.cmdGeo = new THREE.RingGeometry(.76, .92, 32).rotateX(-Math.PI/2);
    this.cmds = Array.from({ length: 2 }, () => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf7b24a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(this.cmdGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4;
      scene.add(mesh);
      return { mesh, mat, active: false, t: 0, dur: 0.72, maxR: 5.5, x: 0, z: 0 };
    });
    this.cmdIdx = 0;

    // Haymaker punch swoosh ribbon (1 draw call, visible only during active punch swing window)
    this.SW_N = 10;
    this.swPts = Array.from({ length: this.SW_N }, () => [0, 0, 0]);
    this.swCount = 0;
    this.swAge = 0;
    this.swActive = false;
    const swPos = new Float32Array(this.SW_N * 2 * 3);
    const swCol = new Float32Array(this.SW_N * 2 * 4);
    const swIdx = [];
    for (let i = 0; i < this.SW_N - 1; i++) {
      const a = i * 2;
      swIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.swGeo = new THREE.BufferGeometry();
    this.swGeo.setAttribute('position', new THREE.BufferAttribute(swPos, 3));
    this.swGeo.setAttribute('color', new THREE.BufferAttribute(swCol, 4));
    this.swGeo.setIndex(swIdx);
    this.swMat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.65,
      side: THREE.DoubleSide, depthWrite: false,
    });
    this.swMesh = new THREE.Mesh(this.swGeo, this.swMat);
    this.swMesh.visible = false;
    this.swMesh.frustumCulled = false;
    this.swMesh.renderOrder = 6;
    scene.add(this.swMesh);
  }
  emit(kind, x, y, z, vx, vy, vz, size, life, r, g, b, a) { const i = this.i = (this.i+1) % N; this.p.set([x, y, z], i*3); this.v.set([vx, vy, vz], i*3); this.c.set([r, g, b, a], i*4); this.base[i] = a; this.life[i] = this.max[i] = life; this.kind[i] = kind; this.size[i] = size; this.s[i*2] = size; this.s[i*2+1] = kind*100 + rnd(6.28); }
  // dust, dirt and mud colours (rgb each); snow() turns them into powder, snow and slush for the glacier; street() into grey asphalt & concrete chips
  get tint() { return this._tint || (this._tint = [.36, .27, .18, .13, .08, .045, .075, .048, .028]); }
  snow(on) { this._tint = on ? [.92, .95, 1, .80, .86, .94, .60, .68, .78] : null; }
  street(on) { if (on) this._tint = [.62, .62, .64, .34, .34, .36, .48, .47, .45]; else this._tint = null; }
  dust(x, y, z, n, sp, size, up = .6) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = sp*rnd(.3, 1), t = rnd(.85, 1.1); this.emit(0, x+Math.cos(a)*.2, y+rnd(.15), z+Math.sin(a)*.2, Math.cos(a)*s, up*rnd(.4, 1.4), Math.sin(a)*s, size*rnd(.6, 1.3), rnd(.5, 1.3), this.tint[0]*t, this.tint[1]*t, this.tint[2]*t, rnd(.18, .42)); } }
  // Deadpan radiator steam for damaged/wrecked cars (white/light-grey puffs, NO fire)
  steam(x, y, z, n = 1) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = rnd(.15, .55), t = rnd(.92, 1.05); this.emit(0, x+Math.cos(a)*.22, y+rnd(.08), z+Math.sin(a)*.22, Math.cos(a)*s, rnd(1.5, 2.5), Math.sin(a)*s, rnd(.32, .56), rnd(.9, 1.6), .88*t, .90*t, .93*t, rnd(.24, .38)); } }
  // Haymaker punch fist trail ribbon (26%..60% window)
  swoosh(x, y, z, active) {
    if (active) {
      if (!this.swActive) { this.swCount = 0; this.swActive = true; }
      this.swAge = 0;
      for (let i = this.SW_N - 1; i > 0; i--) {
        this.swPts[i][0] = this.swPts[i - 1][0];
        this.swPts[i][1] = this.swPts[i - 1][1];
        this.swPts[i][2] = this.swPts[i - 1][2];
      }
      this.swPts[0][0] = x; this.swPts[0][1] = y; this.swPts[0][2] = z;
      if (this.swCount < this.SW_N) this.swCount++;
      this._rebuildSwoosh(1);
    } else if (this.swActive) {
      this.swAge = Math.max(this.swAge, 0.001);
    }
  }
  _rebuildSwoosh(fade) {
    const n = this.swCount;
    if (n < 2 || fade <= 0.01) { this.swMesh.visible = false; return; }
    const pos = this.swGeo.attributes.position.array;
    const col = this.swGeo.attributes.color.array;
    for (let i = 0; i < this.SW_N; i++) {
      const k = Math.min(i, n - 1);
      const t = i / (this.SW_N - 1);
      const p = this.swPts[k];
      const hw = (1 - t) * 0.24 * fade;
      pos[i * 6] = p[0]; pos[i * 6 + 1] = p[1] + hw; pos[i * 6 + 2] = p[2];
      pos[i * 6 + 3] = p[0]; pos[i * 6 + 4] = p[1] - hw; pos[i * 6 + 5] = p[2];
      const a = (1 - t) * (1 - t) * fade;
      const r = 1.0, g = 0.90 - t * 0.20, b = 0.65 - t * 0.25;
      col[i * 8] = r; col[i * 8 + 1] = g; col[i * 8 + 2] = b; col[i * 8 + 3] = a;
      col[i * 8 + 4] = r; col[i * 8 + 5] = g; col[i * 8 + 6] = b; col[i * 8 + 7] = a;
    }
    this.swGeo.setDrawRange(0, (n - 1) * 6);
    this.swGeo.attributes.position.needsUpdate = true;
    this.swGeo.attributes.color.needsUpdate = true;
    this.swMat.opacity = 0.62 * fade;
    this.swMesh.visible = true;
  }
  dirt(x, y, z, n, sp, up) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = sp*rnd(.2, 1), t = rnd(.5, 1.2); this.emit(1, x, y, z, Math.cos(a)*s, up*rnd(.4, 1.3), Math.sin(a)*s, rnd(.025, .09), rnd(.6, 1.4), this.tint[3]*t, this.tint[4]*t, this.tint[5]*t, 1); } }
  mudSplash(x, y, z, n, sp, up) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = sp*rnd(.25, 1), t = rnd(.6, 1.1); this.emit(1, x+Math.cos(a)*rnd(.35), y+rnd(.1), z+Math.sin(a)*rnd(.35), Math.cos(a)*s, up*rnd(.55, 1.35), Math.sin(a)*s, rnd(.035, .105), rnd(.55, 1.25), this.tint[6]*t, this.tint[7]*t, this.tint[8]*t, .95); } }
  groundBillow(x, z, n, radius, speed) { for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + rnd(-.18, .18), r = radius * rnd(.65, 1.15), s = speed * rnd(.6, 1.15), t = rnd(.85, 1.15); this.emit(0, x + Math.cos(a) * r, .18 + rnd(.16), z + Math.sin(a) * r, Math.cos(a) * s, rnd(.5, 1.8), Math.sin(a) * s, rnd(.75, 1.45), rnd(.55, 1.05), this.tint[0]*t, this.tint[1]*t, this.tint[2]*t, rnd(.28, .50)); } }
  leaves(x, y, z, n, sp, up) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = sp*rnd(.2, 1), t = rnd(.5, 1.3); this.emit(2, x, y, z, Math.cos(a)*s, up*rnd(.4, 1.3), Math.sin(a)*s, rnd(.06, .13), rnd(1.2, 2.6), .16*t, .30*t, .04*t, 1); } }
  spark(x, y, z, n) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = rnd(1, 4); this.emit(0, x, y, z, Math.cos(a)*s, rnd(-1, 3), Math.sin(a)*s, rnd(.10, .28), rnd(.10, .22), 1.6, 1.3, .8, .8); } }
  rallyBurst(x, y, z, n = 10) { for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + rnd(-.2, .2), s = rnd(1.5, 3.8); this.emit(0, x, y + rnd(.3), z, Math.cos(a)*s, rnd(1.2, 2.8), Math.sin(a)*s, rnd(.14, .26), rnd(.28, .55), 1.4, .95, .24, .75); } }
  popDust(x, y, z, n = 4) { for (let k = 0; k < n; k++) { const a = rnd(6.28), s = rnd(.6, 1.8); this.emit(0, x + Math.cos(a)*.18, y + .06, z + Math.sin(a)*.18, Math.cos(a)*s, rnd(.4, 1.2), Math.sin(a)*s, rnd(.28, .52), rnd(.35, .65), .38, .28, .19, rnd(.20, .38)); } }
  commandRing(x, z, colorHex = 0xf7b24a, maxR = 5.5) {
    const r = this.cmds[this.cmdIdx]; this.cmdIdx = (this.cmdIdx + 1) % this.cmds.length;
    r.active = true; r.t = 0; r.dur = 0.75; r.maxR = maxR; r.x = x; r.z = z;
    r.mat.color.setHex(colorHex); r.mat.opacity = 0.78;
    r.mesh.position.set(x, 0.06, z); r.mesh.scale.setScalar(0.6); r.mesh.visible = true;
  }
  shockRing(x, z, maxRadius = 6.2, duration = 0.45, strength = 1.0, baseY = 0) {
    const r = this.rings[this.ringIdx];
    this.ringIdx = (this.ringIdx + 1) % RING_SLOTS;
    r.active = true; r.t = 0; r.dur = duration; r.maxR = maxRadius; r.str = strength; r.x = x; r.z = z; r.baseY = baseY;
    r.mat.uniforms.uSeed.value = rnd(100);
    r.mat.uniforms.uProg.value = 0;
    r.mat.uniforms.uAlpha.value = 0.85 * Math.min(1.2, strength);
    r.mesh.position.set(x, baseY + 0.02, z);
    r.mesh.scale.set(0.7, 0.45 * strength, 0.7);
    r.mesh.visible = true;
  }
  banana({ id, x, z }) { const o = new THREE.Group(); for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(this.banGeo, this.banMat); m.rotation.set(0, k*.5-.5, k*.35-.3); m.scale.setScalar(1.9); m.castShadow = true; o.add(m); } const r = new THREE.Mesh(this.ringGeo, this.ringMat); o.add(r); o.userData = { id, r, x, z }; o.position.set(x, 4, z); this.bg.add(o); this.bananas.push(o); }
  update(dt, t, heightAt) {
    const { p, v, c, s, life, max, kind, size } = this;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) { c[i*4+3] = 0; continue; }
      life[i] -= dt;
      const k = i*3, u = Math.max(0, life[i]/max[i]);
      if (kind[i] === 0) {
        const d = Math.exp(-3*dt); v[k] *= d; v[k+1] *= d; v[k+2] *= d;
        s[i*2] = size[i]*(1+(1-u)*1.8); c[i*4+3] = this.base[i]*u;
      } else {
        v[k+1] -= (kind[i] === 1 ? 14 : 3.5)*dt;
        if (kind[i] === 2) { v[k] *= Math.exp(-1.6*dt); v[k+2] *= Math.exp(-1.6*dt); v[k+1] = Math.max(v[k+1], -1.1); s[i*2+1] = 200 + ((s[i*2+1]-200) + dt*4) % 6.28; }
        const gy = (heightAt ? heightAt(p[k], p[k+2]) : 0) + .03;
        if (p[k+1] < gy && v[k+1] < 0) { v[k] = v[k+1] = v[k+2] = 0; p[k+1] = gy; }
        c[i*4+3] = Math.min(1, u*4);
      }
      p[k] += v[k]*dt; p[k+1] += v[k+1]*dt; p[k+2] += v[k+2]*dt;
    }
    for (const a of ['position', 'col', 'sz']) this.g.attributes[a].needsUpdate = true;

    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const u = Math.min(1, r.t / r.dur);
      if (u >= 1) { r.active = false; r.mesh.visible = false; continue; }
      const ease = 1 - Math.pow(1 - u, 2.6);
      const rad = 0.7 + (r.maxR - 0.7) * ease;
      const sy = (0.45 + 1.15 * Math.sin(u * Math.PI)) * r.str;
      r.mesh.position.y = (heightAt ? heightAt(r.x, r.z) : r.baseY) + 0.02;
      r.mesh.scale.set(rad, sy, rad);
      r.mat.uniforms.uProg.value = u;
      r.mat.uniforms.uAlpha.value = Math.pow(1 - u, 1.45) * 0.85 * Math.min(1.2, r.str);
    }

    for (const r of this.cmds) {
      if (!r.active) continue;
      r.t += dt;
      const u = Math.min(1, r.t / r.dur);
      if (u >= 1) { r.active = false; r.mesh.visible = false; continue; }
      const ease = 1 - Math.pow(1 - u, 2.2);
      r.mesh.position.y = (heightAt ? heightAt(r.x, r.z) : 0) + 0.07;
      r.mesh.scale.setScalar(0.6 + (r.maxR - 0.6) * ease);
      r.mat.opacity = (1 - u) * 0.75;
    }

    for (let i = this.bananas.length-1; i >= 0; i--) {
      const o = this.bananas[i];
      const gy = heightAt ? heightAt(o.position.x, o.position.z) : 0;
      o.position.y = Math.max(gy + .55 + Math.sin(t*3)*.08, o.position.y - dt*6);
      o.rotation.y += dt*1.8;
      o.userData.r.position.y = (gy + .03) - o.position.y;
      o.userData.r.scale.setScalar(1 + Math.sin(t*5)*.12);
    }
    if (this.swAge > 0) {
      this.swAge += dt;
      const fade = Math.max(0, 1 - this.swAge / 0.16);
      if (fade <= 0) { this.swActive = false; this.swAge = 0; this.swCount = 0; this.swMesh.visible = false; }
      else this._rebuildSwoosh(fade);
    }
  }
  eaten({ id }) { const i = this.bananas.findIndex(o => o.userData.id === id); if (i >= 0) { this.bg.remove(this.bananas[i]); this.bananas.splice(i, 1); } }
  // the street moved everything back by `by` along z (the match's shift event): move what is on screen with it
  shift(by) { for (let k = 2; k < this.p.length; k += 3) this.p[k] -= by; for (const r of [...this.rings, ...this.cmds]) r.mesh.position.z -= by; for (const o of this.bananas) o.position.z -= by; for (const p of this.swPts) p[2] -= by; }
  clear() {
    this.life.fill(0);
    this.swActive = false; this.swAge = 0; this.swCount = 0; this.swMesh.visible = false;
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const r of this.cmds) { r.active = false; r.mesh.visible = false; }
    for (const o of this.bananas) this.bg.remove(o);
    this.bananas = [];
  }
}
