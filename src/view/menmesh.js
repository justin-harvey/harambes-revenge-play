// Crowd renderer: 10 body variants x 2 LODs, atlas in one texture array, per-man tint. ~20 draw calls for 100 men.
import * as THREE from 'three';
import { BoneTexture, makeGeometries, patch, depthMaterial } from './rig.js';
export const MAX = 101;
export async function loadAtlases(n) {
  const S = 1024, data = new Uint8Array(S * S * 4 * n);
  await Promise.all([...Array(n).keys()].map(async i => {
    const im = new Image(); im.src = `./assets/man${i}.webp`; await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, S, S);
    data.set(x.getImageData(0, 0, S, S).data, i * S * S * 4);
  }));
  const t = new THREE.DataArrayTexture(data, S, S, n); t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export class CrowdMesh {
  constructor(pack, atlas) {
    this.group = new THREE.Group(); this.bones = new BoneTexture(MAX); this.variants = pack.info.men; this.lods = [];
    // per-man look: texel0 shirt rgb + shirt tint amount, texel1 hair rgb + skin gain, texel2 trousers rgb + dirt
    this.look = new Float32Array(MAX * 12); this.lookTex = new THREE.DataTexture(this.look, 3, MAX, THREE.RGBAFormat, THREE.FloatType); this.lookTex.needsUpdate = true;
    pack.info.men.forEach((m, v) => {
      const gs = makeGeometries(pack, m, MAX);
      const mat = patch(new THREE.MeshStandardMaterial({ roughness: .82, metalness: 0, side: THREE.DoubleSide }), gs[0].userData, this.bones, { atlas: { value: atlas }, layer: { value: v }, lookTex: { value: this.lookTex }, lum: { value: m.lum } }, {
        key: 'man', vpars: 'varying vec2 vU; varying float vPart; flat varying int vId; varying vec3 vRest;', vert: 'vU = uv; vPart = part; vId = int(iId + .5); vRest = restP;',
        fpars: `uniform highp sampler2DArray atlas; uniform float layer; uniform highp sampler2D lookTex; uniform float lum[6]; varying vec2 vU; varying float vPart; flat varying int vId; varying vec3 vRest; float gRough;
          float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); 
            #define H(o) fract(sin(dot(i+o, vec3(12.99,78.23,37.72)))*43758.5)
            return mix(mix(mix(H(vec3(0,0,0)),H(vec3(1,0,0)),f.x),mix(H(vec3(0,1,0)),H(vec3(1,1,0)),f.x),f.y),mix(mix(H(vec3(0,0,1)),H(vec3(1,0,1)),f.x),mix(H(vec3(0,1,1)),H(vec3(1,1,1)),f.x),f.y),f.z); }`,
        frag: {
          map_fragment: `vec4 tx = texture(atlas, vec3(vU, layer)); int part = int(vPart + .5);
            vec4 L0 = texelFetch(lookTex, ivec2(0, vId), 0), L1 = texelFetch(lookTex, ivec2(1, vId), 0), L2 = texelFetch(lookTex, ivec2(2, vId), 0);
            if (part == 4 && tx.a < .42) discard;
            vec3 c = tx.rgb; float y = dot(c, vec3(.2126,.7152,.0722)); gRough = .88;
            if (part == 1) c = mix(c, L0.rgb * clamp(y / max(lum[1], .02), 0., 2.2), L0.a);
            else if (part == 2) c = mix(c, L2.rgb * clamp(y / max(lum[2], .02), 0., 2.2), .65);
            else if (part == 4) { c = L1.rgb * (y / max(lum[4], .01)); gRough = .55; }
            else if (part == 0) { c *= L1.a; gRough = .52; }
            else if (part == 5) gRough = .12;
            float mud = smoothstep(.62 - L2.a*.5, .72 - L2.a*.3, n3(vRest*9.) * .6 + n3(vRest*31. + float(vId)) * .4) * min(L2.a*1.4, 1.);
            c = mix(c, vec3(.075,.045,.026) * (.6 + n3(vRest*60.)*.8), part == 5 ? 0. : mud * .9);
            diffuseColor.rgb = c;`,
          roughnessmap_fragment: 'float roughnessFactor = gRough;' } });
      const dep = depthMaterial(gs[0].userData, this.bones);
      this.lods.push(gs.map((g, l) => { const me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.receiveShadow = true; me.castShadow = false; this.group.add(me); return g; }));
      const sg = gs[1].clone(); sg.userData = gs[0].userData; sg.boundingSphere = gs[0].boundingSphere; const id = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); id.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('iId', id); sg.instanceCount = 0;
      const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); sm.customDepthMaterial = dep; sm.castShadow = true; sm.frustumCulled = false; sm.layers.set(0);
      sm.onBeforeRender = () => {}; this.group.add(sm); (this.shadow ||= []).push(sg); sm.material = patch(sm.material, gs[0].userData, this.bones, {}, { key: 'mannull', depth: true, vert: 'transformed = vec3(0.);' });
    });
  }
  setLook(i, { shirt, amt, hair, skin, pants, dirt }) { this.look.set([...shirt, amt, ...hair, skin, ...pants, dirt], i * 12); this.lookTex.needsUpdate = true; }
  setDirt(i, d) { if (d > this.look[i*12+11] + .04) { this.look[i*12+11] = d; this.lookTex.needsUpdate = true; } }
  // men: [{i, variant, x,y,z}] -> sort into LOD buckets and cull
  submit(men, cam, frustum, nearDist) {
    for (const l of this.lods) for (const g of l) g.instanceCount = 0; for (const g of this.shadow) g.instanceCount = 0;
    const s = this._s ||= new THREE.Sphere(); const put = (g, i) => { g.attributes.iId.array[g.instanceCount++] = i; };
    for (const m of men) { if (m.hidden) continue; const d = Math.hypot(m.cx - cam.x, m.cy - cam.y, m.cz - cam.z); if (d < 34) put(this.shadow[m.variant], m.i);
      s.center.set(m.cx, m.cy, m.cz); s.radius = 1.3; if (frustum.intersectsSphere(s)) put(this.lods[m.variant][d < nearDist ? 0 : 1], m.i); }
    for (const l of this.lods) for (const g of l) { g.attributes.iId.needsUpdate = true; } for (const g of this.shadow) g.attributes.iId.needsUpdate = true;
    this.bones.flush();
  }
}
