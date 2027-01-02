// Penguin crowd renderer for the penguin pilot (?crowd=penguins). A plain STAND-IN for the art team to replace or restyle:
// vertex colour and gloss straight from Justin's GaT-prep models (tools/animals.mjs), the shared GPU skinning from rig.js,
// and the same submit() as CrowdMesh so main.js can drive either. Two detail levels per body, one shadow caster per body.
import * as THREE from 'three';
import { BoneTexture, patch, depthMaterial } from './rig.js?v=fa1484d';
export const MAX = 101;

function geometries({ buf }, m) {
  const pos = new THREE.InterleavedBuffer(new Uint16Array(buf, m.pos, m.nv * 4), 4);
  const A = {
    position: new THREE.InterleavedBufferAttribute(pos, 3, 0, true), part: new THREE.InterleavedBufferAttribute(pos, 1, 3, false),
    normal: new THREE.BufferAttribute(new Int8Array(buf, m.nor, m.nv * 4), 4, true), col: new THREE.BufferAttribute(new Uint8Array(buf, m.col, m.nv * 4), 4, true),
    bIdx: new THREE.BufferAttribute(new Uint8Array(buf, m.bone, m.nv * 4), 4, false), bWgt: new THREE.BufferAttribute(new Uint8Array(buf, m.weight, m.nv * 4), 4, true) };
  const data = { min: new THREE.Vector3(...m.min), range: new THREE.Vector3(...m.max).sub(new THREE.Vector3(...m.min)) };
  const make = l => { const g = new THREE.InstancedBufferGeometry(); for (const k in A) g.setAttribute(k, A[k]); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.o, l.n), 1));
    for (const [k, n] of [['iId', 1], ['iYOff', 1]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
    g.instanceCount = 0; g.userData = data; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g; };
  return { lods: m.lods.map(make), shadow: make(m.lods[1]), data };
}

export class PenguinMesh {
  constructor(pack) {
    this.group = new THREE.Group(); this.bones = new BoneTexture(MAX); this.variants = pack.info.men; this.lods = []; this.shadow = [];
    this.look = new Float32Array(MAX * 16);   // the same layout as CrowdMesh.look, so dress.js muddy() works; only dirt (slot 11) is read
    this.dirt = new THREE.DataTexture(new Float32Array(MAX * 4), MAX, 1, THREE.RGBAFormat, THREE.FloatType); this.dirt.needsUpdate = true;
    const uniforms = { dirtTex: { value: this.dirt } };
    const h = {
      key: 'penguin1',
      vpars: 'attribute vec4 col; attribute float iYOff; uniform highp sampler2D dirtTex; varying vec4 vCol; varying float vPart, vDirt; varying vec3 vRest;',
      vert: 'transformed.y += iYOff; vCol = col; vPart = part; vRest = restP; vDirt = texelFetch(dirtTex, ivec2(int(iId + .5), 0), 0).x;',
      fpars: 'varying vec4 vCol; varying float vPart, vDirt; varying vec3 vRest;',
      frag: {
        // mud creeps up from the feet and along the belly, greyer on white feathers than on black
        color_fragment: `vec3 base = pow(vCol.rgb, vec3(2.2)); float mud = vDirt * smoothstep(.55, .0, vRest.y) * (.35 + .65 * dot(base, vec3(.33)));
          diffuseColor.rgb *= mix(base, vec3(.055, .042, .03), clamp(mud, 0., .85));`,
        roughnessmap_fragment: 'float roughnessFactor = vPart > .5 ? .12 : mix(.88, .32, vCol.a);',
      },
    };
    this.variants.forEach(m => {
      const { lods, shadow, data } = geometries(pack, m), mat = patch(new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0 }), data, this.bones, uniforms, h);
      this.lods.push(lods.map(g => { const me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.receiveShadow = true; this.group.add(me); return g; }));
      const sm = new THREE.Mesh(shadow, patch(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), data, this.bones, {}, { key: 'penguinnull', depth: true, vert: 'transformed = vec3(0.);' }));
      sm.customDepthMaterial = depthMaterial(data, this.bones, {}, { key: 'penguindepth', vpars: 'attribute float iYOff;', vert: 'transformed.y += iYOff;' }); sm.castShadow = true; sm.frustumCulled = false; this.group.add(sm); this.shadow.push(shadow);
    });
  }
  setLook() {}
  setDirt(i, d) { if (d > this.look[i*16+11] + .04) { this.look[i*16+11] = d; this.dirt.image.data[i*4] = d; this.dirt.needsUpdate = true; } }
  submit(men, cam, frustum, nearDist, heightAt) {
    for (const l of this.lods) for (const g of l) g.instanceCount = 0; for (const g of this.shadow) g.instanceCount = 0;
    const s = this._s ||= new THREE.Sphere(), put = (g, i, y) => { const k = g.instanceCount++; g.attributes.iId.array[k] = i; g.attributes.iYOff.array[k] = y; };
    for (const m of men) {
      if (m.hidden) continue;
      const d = Math.hypot(m.cx - cam.x, m.cy - cam.y, m.cz - cam.z), up = m.state === 'climb' || m.state === 'held' || m.state === 'jump';
      const y = !heightAt || up ? 0 : heightAt(m.cx, m.cz) * Math.max(0, Math.min(1, 1 - Math.max(0, m.cy - .6) * 1.2));
      if (d < 34) put(this.shadow[m.variant], m.i, y);
      s.center.set(m.cx, m.cy + y, m.cz); s.radius = 1; if (frustum.intersectsSphere(s)) put(this.lods[m.variant][d < nearDist ? 0 : 1], m.i, y);
    }
    for (const l of this.lods) for (const g of l) { g.attributes.iId.needsUpdate = true; g.attributes.iYOff.needsUpdate = true; }
    for (const g of this.shadow) { g.attributes.iId.needsUpdate = true; g.attributes.iYOff.needsUpdate = true; }
    this.bones.flush();
  }
}
