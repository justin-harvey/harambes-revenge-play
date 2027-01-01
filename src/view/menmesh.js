// Crowd renderer: 10 body variants x 2 LODs, atlas in one texture array, per-man tint + SSS/fabric/eye/mud shaders. ~20 draw calls for 100 men.
import * as THREE from 'three';
import { BoneTexture, makeGeometries, patch, depthMaterial } from './rig.js?v=314a2c5';
import { ROLE_CODE } from './dress.js?v=314a2c5';
export const MAX = 101;
const STANDING_STATES = new Set(['ring', 'charge', 'flank', 'attack', 'rescue', 'muster', 'feint', 'rally', 'taunt', 'flee', 'cower', 'freeze', 'dodge', 'back']);

// Build one compact peaked Captain's Cap (crimson crown, dark visor pointing +Z, gold band & front badge).
function buildCapGeometry() {
  const pos = [], col = [], idx = [];
  const push = (x, y, z, r, g, b) => { pos.push(x, y, z); col.push(r, g, b); return pos.length / 3 - 1; };
  const seg = 16;
  const rx = 0.098, rz = 0.108;
  // Base sweatband (gold) -> lower crown (crimson) -> flared flat top (crimson)
  const rings = [
    { y: -0.004, sx: 1.00, sz: 1.00, c: [0.88, 0.66, 0.12] },
    { y:  0.016, sx: 1.02, sz: 1.02, c: [0.88, 0.66, 0.12] },
    { y:  0.018, sx: 1.02, sz: 1.02, c: [0.64, 0.05, 0.05] },
    { y:  0.068, sx: 1.18, sz: 1.22, c: [0.74, 0.07, 0.06] },
    { y:  0.088, sx: 1.10, sz: 1.14, c: [0.58, 0.04, 0.04] },
  ];
  const rows = rings.map(rg => {
    const row = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      // Subtle upward front peak on the crown
      const peak = Math.max(0, Math.cos(a)) * (rg.y > 0.04 ? 0.014 : 0);
      row.push(push(Math.sin(a) * rx * rg.sx, rg.y + peak, Math.cos(a) * rz * rg.sz, ...rg.c));
    }
    return row;
  });
  for (let r = 0; r < rows.length - 1; r++) {
    for (let i = 0; i < seg; i++) {
      const a = rows[r][i], b = rows[r][i + 1], c = rows[r + 1][i], d = rows[r + 1][i + 1];
      idx.push(a, b, c, b, d, c);
    }
  }
  const topC = push(0, 0.094, 0, 0.56, 0.04, 0.04);
  const topRow = rows[rows.length - 1];
  for (let i = 0; i < seg; i++) idx.push(topRow[i], topRow[i + 1], topC);
  // Front visor / brim facing +Z
  const vSeg = 8, vBase = [], vTip = [];
  for (let i = 0; i <= vSeg; i++) {
    const t = i / vSeg, ang = (t - 0.5) * 1.45;
    vBase.push(push(Math.sin(ang) * rx * 1.02, 0.002, Math.cos(ang) * rz * 0.98, 0.05, 0.05, 0.06));
    vTip.push(push(Math.sin(ang) * rx * 1.08, -0.022 + Math.cos(ang) * 0.006, Math.cos(ang) * (rz + 0.062), 0.03, 0.03, 0.04));
  }
  for (let i = 0; i < vSeg; i++) idx.push(vBase[i], vTip[i], vBase[i + 1], vBase[i + 1], vTip[i], vTip[i + 1]);
  // Gold front badge / emblem plate
  const b0 = push(-0.018, 0.032, rz * 1.15, 0.96, 0.78, 0.16);
  const b1 = push( 0.018, 0.032, rz * 1.15, 0.96, 0.78, 0.16);
  const b2 = push( 0.000, 0.066, rz * 1.22, 1.00, 0.86, 0.24);
  idx.push(b0, b1, b2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const id = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); id.setUsage(THREE.DynamicDrawUsage);
  const yo = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); yo.setUsage(THREE.DynamicDrawUsage);
  const ho = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); ho.setUsage(THREE.DynamicDrawUsage);
  const hc = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); hc.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iId', id); g.setAttribute('iYOff', yo); g.setAttribute('iHatOff', ho); g.setAttribute('iHatTint', hc);
  g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}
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
    // per-man look: texel0 shirt rgb + amt, texel1 hair rgb + skin gain, texel2 trousers rgb + dirt, texel3 (roleCode, morale, flags, panicState)
    this.look = new Float32Array(MAX * 16); this.lookTex = new THREE.DataTexture(this.look, 4, MAX, THREE.RGBAFormat, THREE.FloatType); this.lookTex.needsUpdate = true;
    this.uTime = { value: 0 };
    pack.info.men.forEach((m, v) => {
      const gs = makeGeometries(pack, m, MAX);
      for (const g of gs) { const yo = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); yo.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iYOff', yo); }
      const lum = m.lum.length >= 8 ? m.lum : [...m.lum, .4, .08];
      const eyeC = m.eyeC ? new THREE.Vector3(...m.eyeC) : new THREE.Vector3(.032, m.height * .915, .08);
      const uniforms = {
        atlas: { value: atlas }, layer: { value: v }, lookTex: { value: this.lookTex }, lum: { value: lum }, uTime: this.uTime,
        uEyeC: { value: eyeC }, uNeckY: { value: m.neckY ?? m.height * .84 }, uWaistY: { value: m.waistY ?? m.height * .57 },
        uMouthY: { value: m.mouthY ?? m.height * .88 },
      };
      const mat = patch(new THREE.MeshStandardMaterial({ roughness: .82, metalness: 0, side: THREE.DoubleSide }), gs[0].userData, this.bones, uniforms, {
        key: 'man3',
        vpars: 'attribute float iYOff; uniform highp sampler2D lookTex; uniform float uTime, uNeckY, uWaistY; varying vec2 vU; varying float vPart; flat varying int vId; varying vec3 vRest, vRN; varying vec4 vL3;',
        vert: `vL3 = texelFetch(lookTex, ivec2(3, int(iId + .5)), 0);
          float isStand = mod(floor(vL3.z * .5), 2.);
          float panicV = clamp((.38 - vL3.y) / .38, 0., 1.);
          panicV = max(panicV, vL3.w * .75);
          float braveV = clamp((vL3.y - .70) / .30, 0., 1.);
          float upperW = smoothstep(uWaistY - .05, uNeckY + .12, restP.y);
          transformed.x += sin(uTime * 36. + iId * 7.1) * panicV * .008 * isStand * upperW;
          transformed.y += (braveV * .020 - panicV * .030) * isStand * upperW;
          transformed.y += iYOff; vU = uv; vPart = part; vId = int(iId + .5); vRest = restP; vRN = normal;`,
        fpars: `uniform highp sampler2DArray atlas; uniform float layer; uniform highp sampler2D lookTex; uniform float lum[8];
          uniform vec3 uEyeC; uniform float uNeckY, uWaistY, uMouthY;
          varying vec2 vU; varying float vPart; flat varying int vId; varying vec3 vRest, vRN; varying vec4 vL3;
          float gRough, gBeard, gTintM; int gPart;
          float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
          float n3(vec3 p){
            vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            return mix(
              mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
              mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),
              f.z);
          }`,
        frag: {
          map_fragment: `
            vec4 tx = texture(atlas, vec3(vU, layer));
            gPart = int(vPart + .5);
            int part = gPart;
            vec4 L0 = texelFetch(lookTex, ivec2(0, vId), 0);
            vec4 L1 = texelFetch(lookTex, ivec2(1, vId), 0);
            vec4 L2 = texelFetch(lookTex, ivec2(2, vId), 0);
            int role = int(vL3.x + .5);
            float morale = vL3.y;
            float isRival = mod(floor(vL3.z), 2.);
            float panic = max(clamp((.38 - morale) / .38, 0., 1.), vL3.w * .70);
            float brave = clamp((morale - .70) / .30, 0., 1.);
            if (part == 4 && tx.a < .36) discard;
            if (part == 7 && tx.a < .24) discard;
            vec3 c = tx.rgb;
            float y = dot(c, vec3(.2126, .7152, .0722));
            gRough = .86; gBeard = 0.; gTintM = 1.;
            float ax = abs(vRest.x);

            if (part == 0) {
              // Skin + subtle beard/stubble matte mask + gentle anatomical cavity AO
              gBeard = 1. - smoothstep(.66, .88, tx.a);
              c *= mix(L1.a, mix(L1.a, 1., .72), gBeard);
              // Morale expression in face: pale/cold pallor when terrified, warm flush when charging/rallying
              float skL = dot(c, vec3(.2126, .7152, .0722));
              c = mix(c, vec3(skL * .90, skL * .97, skL * 1.06) * 1.12, panic * .42 * (1. - gBeard * .7));
              float cheek = exp(-pow((ax - .040) / .028, 2.) - pow((vRest.y - (uEyeC.y - .030)) / .028, 2.)) * smoothstep(.01, .06, vRest.z);
              c = mix(c, c * vec3(1.22, .86, .80), brave * (.22 + .35 * cheek) * (1. - gBeard * .6));
              // Soft socket, under-chin & nostril AO (no black smudge on exterior lips!)
              vec3 ep = (vec3(ax, vRest.y, vRest.z) - uEyeC) / vec3(.024, .016, .026);
              float eyeAO = exp(-dot(ep, ep));
              float chinAO = exp(-pow((vRest.y - (uNeckY + .022)) / .034, 2.)) * smoothstep(.00, .06, vRest.z) * (1. - smoothstep(.05, .09, ax));
              float nosAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.011, uEyeC.y - .038, uEyeC.z + .022)) / vec3(.010, .009, .014), (vec3(ax, vRest.y, vRest.z) - vec3(.011, uEyeC.y - .038, uEyeC.z + .022)) / vec3(.010, .009, .014)));
              float cav = clamp(1. - .22 * eyeAO - .16 * chinAO - .22 * nosAO, .68, 1.);
              c *= cav;
              // T-zone forehead/nose/lip subtle sheen vs matte facial hair; softened on LOD1 mid-distance faces
              float tzone = exp(-pow(ax / .028, 2.)) * smoothstep(uMouthY - .01, uEyeC.y + .06, vRest.y) * smoothstep(uEyeC.z - .01, uEyeC.z + .03, vRest.z);
              gRough = mix(mix(.54, .40, tzone * .60), .80, gBeard);
              gRough = mix(gRough, .72, smoothstep(5.0, 12.0, length(vViewPosition)));
            } else if (part == 1) {
              // Shirt / jacket: alpha mask protects slogan text, orange trim, dress shirt & tie!
              gTintM = smoothstep(.58, .92, tx.a);
              float k = clamp(y / max(lum[1], .025), 0., 2.05);
              k = mix(k, pow(max(k, .01), .92), .45);
              c = mix(c, L0.rgb * k, L0.a * gTintM);
              // Role-readable silhouette accents directly on torso/arms
              if (role == 1) {
                // Captain: reflective gold shoulder epaulets, chest chevron & armband!
                float bandY = uWaistY + .25;
                float armB = smoothstep(.18, .22, ax) * (1. - smoothstep(.022, .036, abs(vRest.y - (uNeckY - .14))));
                float chestS = (1. - smoothstep(.018, .028, abs(vRest.y - bandY))) * smoothstep(.01, .08, vRest.z);
                float goldM = clamp(max(armB, chestS * .92), 0., 1.);
                c = mix(c, vec3(.88, .66, .10), goldM);
                gRough = mix(.88, .28, goldM);
              } else if (role == 3) {
                // Flanker: sleek teal-silver athletic side stripes
                float flankS = smoothstep(.13, .16, ax) * (1. - smoothstep(.19, .22, ax)) * smoothstep(uWaistY - .02, uWaistY + .06, vRest.y) * smoothstep(uNeckY - .02, uNeckY - .08, vRest.y);
                c = mix(c, vec3(.10, .62, .68), flankS * .85);
              } else if (role == 4) {
                // Climber: high-contrast diagonal climbing harness straps across chest & shoulders
                float hD = min(abs(ax - .095), abs((vRest.y - uWaistY) - .14 * (ax / .16)));
                float strap = (1. - smoothstep(.015, .024, hD)) * smoothstep(uWaistY - .02, uWaistY + .04, vRest.y) * smoothstep(uNeckY, uNeckY - .06, vRest.y);
                float buck = step(abs(vRest.y - (uWaistY + .18)), .025) * step(abs(ax - .095), .022) * step(.02, vRest.z);
                c = mix(c, vec3(.045, .048, .052), strap * .92);
                c = mix(c, vec3(.95, .42, .06), buck * .95);
              }
              if (isRival > .5) {
                // Rival: fierce crimson armband / collar trim
                float rBand = (1. - smoothstep(.022, .036, abs(vRest.y - (uNeckY - .03))));
                c = mix(c, vec3(.85, .08, .08), rBand * .9);
              }
              // Subtle collar & waist/hem AO
              float colAO = exp(-pow((vRest.y - uNeckY) / .032, 2.)) * .12;
              float waistAO = exp(-pow((vRest.y - uWaistY) / .034, 2.)) * .11;
              c *= clamp(1. - colAO - waistAO, .76, 1.);
              if (role != 1) gRough = mix(.52, .88, gTintM);
            } else if (part == 2) {
              // Trousers / jeans / overalls: alpha mask protects metal buckles
              gTintM = smoothstep(.58, .92, tx.a);
              float k = clamp(y / max(lum[2], .025), 0., 2.0);
              c = mix(c, L2.rgb * k, .62 * gTintM);
              if (role == 4) {
                // Climber harness waist & thigh webbing
                float hBelt = 1. - smoothstep(.020, .030, abs(vRest.y - (uWaistY - .03)));
                float hLeg = (1. - smoothstep(.016, .024, abs(vRest.y - (uWaistY - .22)))) * smoothstep(.05, .09, ax);
                c = mix(c, vec3(.045, .048, .052), max(hBelt, hLeg) * .90);
              }
              float waistAO = exp(-pow((vRest.y - uWaistY) / .038, 2.)) * .15;
              float cuffAO = smoothstep(.10, .01, vRest.y) * .18;
              c *= clamp(1. - waistAO - cuffAO, .72, 1.);
              gRough = mix(.38, .84, gTintM);
            } else if (part == 3) {
              // Shoes: matte rubber sole vs semi-gloss upper + ground-contact AO
              float isSole = 1. - smoothstep(.022, .038, vRest.y);
              c *= mix(.84, 1., smoothstep(.0, .06, vRest.y));
              gRough = mix(.48, .86, isSole);
            } else if (part == 4) {
              // Hair: normalized safe tint + root AO, softer matte natural sheen
              float hy = pow(clamp(y / max(lum[4], .035), .14, 2.2), .85);
              c = L1.rgb * hy * mix(.72, 1.06, smoothstep(uEyeC.y - .02, uEyeC.y + .11, vRest.y));
              gRough = .62;
            } else if (part == 5) {
              // Real inner eyeball: crisp sclera/iris/pupil + subtle wet specular + gentle upper-eyelid rim shadow
              float lidAO = smoothstep(.012, .003, vRest.y - uEyeC.y);
              c *= mix(.70, 1.0, lidAO);
              gRough = .08;
            } else if (part == 6) {
              // Teeth & gums: darkened toward rear of mouth
              float depth = smoothstep(uEyeC.z - .025, uEyeC.z + .018, vRest.z);
              c *= mix(.36, 1.02, depth);
              gRough = .22;
            } else if (part == 7) {
              // Eyebrows: soft natural match to man's hair color
              float by = clamp(y / max(lum[7], .06), .35, 1.35);
              c = mix(L1.rgb * .82, c * .72, .32) * by;
              gRough = .74;
            }

            // Battle mud gated cleanly on L2.a > 0 (ZERO mud spots on clean men!)
            float mudOn = smoothstep(.02, .14, L2.a);
            if (mudOn > .001 && part != 5 && part != 6 && part != 7) {
              float hBias = mix(1.0, .28, smoothstep(.20, 1.30, vRest.y)) * (part == 0 ? .28 : 1.);
              float mn = n3(vRest * 7.0 + float(vId) * .37) * .60 + n3(vRest * 24. + float(vId)) * .40;
              float dAmt = min(L2.a * 1.35, 1.) * hBias;
              float mudEdge = smoothstep(.66 - dAmt * .46, .76 - dAmt * .30, mn) * mudOn;
              float mudCore = smoothstep(.73 - dAmt * .44, .84 - dAmt * .28, mn) * mudOn;
              vec3 dustCol = vec3(.14, .10, .062) * (.75 + n3(vRest * 45.) * .5);
              vec3 mudCol = vec3(.062, .038, .020) * (.65 + n3(vRest * 60.) * .7);
              c = mix(c, dustCol, mudEdge * .50);
              c = mix(c, mudCol, mudCore * .82);
              gRough = mix(gRough, .94, mudEdge * .35);
              gRough = mix(gRough, .42, mudCore * .70);
            }
            diffuseColor.rgb = c;
          `,
          normal_fragment_maps: `
            float distFade = smoothstep(15., 3.2, length(vViewPosition));
            if (distFade > .01) {
              if (gPart == 0 && gBeard < .6) {
                vec3 q = vRest * vec3(195., 225., 195.);
                float e = .30, n0 = n3(q);
                vec3 g = (vec3(n3(q+vec3(e,0,0)), n3(q+vec3(0,e,0)), n3(q+vec3(0,0,e))) - n0) / e;
                normal = normalize(normal + g * .038 * distFade * (1. - gBeard));
              } else if (gPart == 1) {
                // Subtle fine cotton weave (no screen-door polka dots)
                float wx = sin(vU.x * 2650.) * sin(vU.y * 2650.);
                normal = normalize(normal + vec3(wx, wx * .5, 0.) * .018 * distFade * gTintM);
              } else if (gPart == 2) {
                // Subtle diagonal denim twill weave
                float tw = sin((vU.x + vU.y * .85) * 2350.);
                normal = normalize(normal + vec3(tw, -tw * .5, 0.) * .026 * distFade * gTintM);
              } else if (gPart == 4) {
                // Hair strand micro-relief
                float hs = n3(vRest * vec3(120., 40., 120.)) - .5;
                normal = normalize(normal + vec3(hs, hs * .25, -hs * .5) * .075 * distFade);
              }
            }
          `,
          emissivemap_fragment: `
            vec3 nV = normalize(normal);
            vec3 vD = normalize(vViewPosition);
            float ndotv = abs(dot(nV, vD));
            if (gPart == 0) {
              // Subtle warm subsurface scattering / grazing wrap on skin
              float sss = pow(clamp(1. - ndotv, 0., 1.), 2.5) * (1. - gBeard * .85);
              totalEmissiveRadiance += diffuseColor.rgb * vec3(1.16, .52, .30) * sss * .14;
            } else if (gPart == 1 || gPart == 2) {
              // Soft cotton/denim grazing rim sheen
              float rim = pow(clamp(1. - ndotv, 0., 1.), 3.2);
              totalEmissiveRadiance += diffuseColor.rgb * rim * .14;
            } else if (gPart == 4) {
              // Soft subtle hair sheen
              float hRim = pow(clamp(1. - ndotv, 0., 1.), 3.0);
              totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(.45, .42, .38), .25) * hRim * .10;
            } else if (gPart == 5) {
              // Crisp small corneal catchlight glint
              vec3 glintDir = normalize(vec3(.28, .42, .86));
              float spec = pow(clamp(dot(reflect(-glintDir, nV), vD), 0., 1.), 96.);
              totalEmissiveRadiance += vec3(.9, .92, .95) * spec * .45;
            }
          `,
          roughnessmap_fragment: 'float roughnessFactor = clamp(gRough, .04, .98);',
        },
      });
      const dep = depthMaterial(gs[0].userData, this.bones, {}, { key: 'mandepth', vpars: 'attribute float iYOff;', vert: 'transformed.y += iYOff;' });
      this.lods.push(gs.map((g, l) => { const me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.receiveShadow = true; me.castShadow = false; this.group.add(me); return g; }));
      const sg = gs[1].clone(); sg.userData = gs[0].userData; sg.boundingSphere = gs[0].boundingSphere; const id = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); id.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('iId', id); const syo = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); syo.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('iYOff', syo); sg.instanceCount = 0;
      const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); sm.customDepthMaterial = dep; sm.castShadow = true; sm.frustumCulled = false; sm.layers.set(0);
      sm.onBeforeRender = () => {}; this.group.add(sm); (this.shadow ||= []).push(sg); sm.material = patch(sm.material, gs[0].userData, this.bones, {}, { key: 'mannull', depth: true, vert: 'transformed = vec3(0.);' });
    });
    // Single instanced Captain / Rival peaked cap mesh (1 draw call total!), skinned to bone 4 (head)
    this.hatGeo = buildCapGeometry();
    const hatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.18 });
    hatMat.onBeforeCompile = s => {
      s.uniforms.boneTex = { value: this.bones.tex };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float iId, iYOff; attribute vec3 iHatOff, iHatTint;
          uniform highp sampler2D boneTex; varying vec3 vHatTint;
          mat3x4 _headM(int row) { int x = 4 * 3; return mat3x4(texelFetch(boneTex, ivec2(x, row), 0), texelFetch(boneTex, ivec2(x+1, row), 0), texelFetch(boneTex, ivec2(x+2, row), 0)); }`)
        .replace('#include <beginnormal_vertex>', 'mat3x4 HM = _headM(int(iId + .5)); vec3 objectNormal = normalize(normal * mat3(HM[0].xyz, HM[1].xyz, HM[2].xyz));')
        .replace('#include <begin_vertex>', 'vec3 transformed = vec4(position + iHatOff, 1.) * HM; transformed.y += iYOff; vHatTint = iHatTint;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHatTint;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vHatTint;');
    };
    hatMat.customProgramCacheKey = () => 'mancap1';
    const hats = new THREE.Mesh(this.hatGeo, hatMat);
    hats.frustumCulled = false; hats.castShadow = true; hats.receiveShadow = true;
    this.group.add(hats);
  }
  setLook(i, { shirt, amt, hair, skin, pants, dirt, role = 0, morale = 0.6, flags = 2 }) {
    this.look.set([...shirt, amt, ...hair, skin, ...pants, dirt, role, morale, flags, 0], i * 16);
    this.lookTex.needsUpdate = true;
  }
  setDirt(i, d) { if (d > this.look[i*16+11] + .04) { this.look[i*16+11] = d; this.lookTex.needsUpdate = true; } }
  // men: [{i, variant, x,y,z}] -> sort into LOD buckets, update morale texel, submit hats, conform Y to craters, and cull
  submit(men, cam, frustum, nearDist, heightAt, time = 0) {
    this.uTime.value = time;
    for (const l of this.lods) for (const g of l) g.instanceCount = 0; for (const g of this.shadow) g.instanceCount = 0;
    const hg = this.hatGeo; hg.instanceCount = 0;
    const s = this._s ||= new THREE.Sphere();
    let lookDirty = false;
    const put = (g, i, yOff) => { const k = g.instanceCount++; g.attributes.iId.array[k] = i; g.attributes.iYOff.array[k] = yOff; };
    for (const m of men) {
      if (m.hidden) continue;
      // Read morale / role / state into lookTex L3 (strictly read-only on sim state!)
      const o = m.i * 16 + 12;
      const rc = ROLE_CODE[m.mind?.role] || this.look[o];
      const mor = m.mind?.morale ?? this.look[o + 1];
      const stand = STANDING_STATES.has(m.state) ? 2 : 0;
      const flg = (m.rival ? 1 : 0) | stand | (m.state === 'rally' ? 4 : 0);
      const pan = (m.state === 'flee' || m.state === 'cower') ? 1 : 0;
      if (Math.abs(this.look[o + 1] - mor) > 0.015 || this.look[o] !== rc || this.look[o + 2] !== flg || this.look[o + 3] !== pan) {
        this.look[o] = rc; this.look[o + 1] = mor; this.look[o + 2] = flg; this.look[o + 3] = pan;
        lookDirty = true;
      }
      const d = Math.hypot(m.cx - cam.x, m.cy - cam.y, m.cz - cam.z);
      const yOff = !heightAt || m.state === 'climb' || m.state === 'held' || m.state === 'jump'
        ? 0
        : heightAt(m.cx, m.cz) * Math.max(0, Math.min(1, 1 - Math.max(0, m.cy - 1.15) * .65));
      if (d < 34) put(this.shadow[m.variant], m.i, yOff);
      s.center.set(m.cx, m.cy + yOff, m.cz); s.radius = 1.3;
      if (frustum.intersectsSphere(s)) {
        put(this.lods[m.variant][d < nearDist ? 0 : 1], m.i, yOff);
        if (m.mind?.role === 'captain' || m.rival) {
          const vm = this.variants[m.variant];
          const k = hg.instanceCount++;
          hg.attributes.iId.array[k] = m.i;
          hg.attributes.iYOff.array[k] = yOff;
          const ey = vm.eyeY ?? (vm.eyeC ? vm.eyeC[1] : vm.height * 0.915);
          const ez = vm.eyeC ? vm.eyeC[2] : 0.08;
          hg.attributes.iHatOff.array[k * 3] = 0;
          hg.attributes.iHatOff.array[k * 3 + 1] = ey + 0.068;
          hg.attributes.iHatOff.array[k * 3 + 2] = ez - 0.068;
          // Captains wear classic crimson/gold; non-captain rivals wear fierce dark crimson/obsidian
          const isCap = m.mind?.role === 'captain';
          hg.attributes.iHatTint.array[k * 3] = isCap ? 1.0 : 0.55;
          hg.attributes.iHatTint.array[k * 3 + 1] = isCap ? 1.0 : 0.45;
          hg.attributes.iHatTint.array[k * 3 + 2] = isCap ? 1.0 : 0.55;
        }
      }
    }
    if (lookDirty) this.lookTex.needsUpdate = true;
    for (const l of this.lods) for (const g of l) { g.attributes.iId.needsUpdate = true; g.attributes.iYOff.needsUpdate = true; }
    for (const g of this.shadow) { g.attributes.iId.needsUpdate = true; g.attributes.iYOff.needsUpdate = true; }
    hg.attributes.iId.needsUpdate = true; hg.attributes.iYOff.needsUpdate = true;
    hg.attributes.iHatOff.needsUpdate = true; hg.attributes.iHatTint.needsUpdate = true;
    this.bones.flush();
  }
}
