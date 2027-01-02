// Gorilla surface: CC-BY photoscan silverback albedo + sculpted snarling face/fangs/eyes + groomed shell fur.
import * as THREE from 'three';
import { BoneTexture, makeGeometries, patch, depthMaterial } from './rig.js?v=215ef1a';

export async function loadGorillaTex(url = './assets/gorilla.webp') {
  const im = new Image();
  im.src = url;
  await im.decode();
  const t = new THREE.Texture(im);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // glTF UV origin is top-left
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Analytical rest-pose masks (CPU & GLSL kept aligned) so bare face/brow/nose/lips/ears/hands/feet/chest stay fur-free
function cpuMasks(x, y, z, meta) {
  const ax = Math.abs(x);
  const st = (a, b, q) => { const t = Math.max(0, Math.min(1, (q - a) / (b - a))); return t * t * (3 - 2 * t); };
  const eyeY = meta.eyeC?.[1] ?? 1.55;
  const mouthY = meta.mouthC?.[1] ?? 1.374;
  const browY = meta.browY ?? 1.605;
  let fur = 0.82;
  // Bare face mask: smooth organic Gaussian falloff (eliminates hard square forehead patch)
  const faceEll = Math.hypot(ax / 0.132, (y - (eyeY + mouthY) * 0.5) / 0.165);
  const browBare = Math.exp(-(Math.pow(ax / 0.125, 2.2) + Math.pow((y - (browY - 0.01)) / 0.042, 2.2))) * st(0.84, 0.92, z);
  const muzzleBare = Math.exp(-(Math.pow(ax / 0.118, 2.4) + Math.pow((y - mouthY) / 0.088, 2.4))) * st(0.84, 0.92, z);
  const face = Math.max((1 - st(0.76, 1.06, faceEll)) * st(0.84, 0.92, z), Math.max(browBare, muzzleBare));
  fur *= 1 - Math.min(1, face);
  // Bare ears
  const ear = Math.exp(-(Math.pow((ax - 0.215) / 0.042, 2) + Math.pow((y - (eyeY + 0.06)) / 0.058, 2) + Math.pow((z - 0.68) / 0.052, 2)));
  fur *= 1 - st(0.18, 0.58, ear);
  // Bare hands (knuckles/palms/fingers) and feet (soles/toes)
  fur *= 1 - st(0.28, 0.18, y) * st(0.12, 0.26, z);
  fur *= 1 - st(0.20, 0.11, y) * (1 - st(-0.48, -0.34, z));
  // Bare dark leathery pectoral chest shield
  const chest = Math.exp(-(Math.pow(ax / 0.30, 2.4) + Math.pow((y - 1.15) / 0.18, 2) + Math.pow((z - 0.52) / 0.22, 2)));
  fur *= 1 - 0.95 * st(0.18, 0.62, chest);
  return fur;
}

const MASKS = `
  // Returns (furLength 0..1.25, silverSaddle 0..1) in rest-pose meters
  vec2 gorMasks(vec3 p, vec3 eyeC, vec3 mouthC, float browY) {
    float ax = abs(p.x);
    float fur = .82;
    float wob = .03 * sin(p.x * 75.) + .025 * sin(p.y * 60. + p.x * 40.);
    float fMid = (eyeC.y + mouthC.y) * .5;
    float faceEll = length(vec2(ax / .132, (p.y - fMid) / .165));
    float browBare = exp(-(pow(ax / .125, 2.2) + pow((p.y - (browY - .01)) / .042, 2.2))) * smoothstep(.84, .92, p.z);
    float muzzleBare = exp(-(pow(ax / .118, 2.4) + pow((p.y - mouthC.y) / .088, 2.4))) * smoothstep(.84, .92, p.z);
    float face = max((1. - smoothstep(.76, 1.06, faceEll + wob)) * smoothstep(.84, .92, p.z), max(browBare, muzzleBare));
    fur *= 1. - clamp(face, 0., 1.);
    // Bare ears
    float ear = exp(-(pow((ax - .215) / .042, 2.) + pow((p.y - (eyeC.y + .06)) / .058, 2.) + pow((p.z - .68) / .052, 2.)));
    fur *= 1. - smoothstep(.18, .58, ear);
    // Bare hands & feet
    float lw = .018 * sin(p.x * 50. + p.z * 40.);
    fur *= 1. - smoothstep(.28, .18, p.y + lw) * smoothstep(.12, .26, p.z);
    fur *= 1. - smoothstep(.20, .11, p.y + lw * .6) * (1. - smoothstep(-.48, -.34, p.z));
    // Bare dark leathery chest shield
    float cw = .04 * sin(p.x * 24.) * cos(p.y * 20.);
    float chest = exp(-(pow(ax / .30, 2.4) + pow((p.y - 1.15) / .18, 2.) + pow((p.z - .52) / .22, 2.)));
    fur *= 1. - .95 * smoothstep(.18, .62, chest + cw);
    // Longer cape & forearm fringes, shorter neater fur along sagittal crest & cheeks
    float arm = smoothstep(.24, .42, ax) * smoothstep(1.30, .40, p.y) * smoothstep(-.02, .16, p.z);
    fur += .28 * arm;
    fur *= 1. - .22 * smoothstep(1.70, 1.90, p.y) * (1. - smoothstep(.05, .14, ax));
    // Silverback saddle softly feathered across mid-back, rump & upper flanks
    float sz = exp(-pow(abs((p.z + .44) / .52), 2.1));
    float sy = smoothstep(.78, 1.18, p.y) * (1. - smoothstep(1.42, 1.62, p.y));
    float sx = 1. - smoothstep(.28, .58, ax) * .72;
    float sil = sz * sy * sx;
    float sv = .08 * sin(p.z * 14. + ax * 11.) + .04 * cos(p.x * 20. - p.y * 15.);
    sil = smoothstep(.08, .92, clamp(sil + sv * step(.04, sil), 0., 1.));
    return vec2(clamp(fur, 0., 1.25), sil);
  }`;

const NOISE = `
  float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
  float h21(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
  float vn(vec3 p){
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(
      mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),
      f.z);
  }
  vec2 strandCell(vec2 uv, float freq, float seed){
    vec2 g = uv * freq, ci = floor(g), cf = fract(g) - .5;
    float rn = h21(ci + seed);
    vec2 jit = (vec2(h21(ci + seed + 17.3), h21(ci + seed + 41.7)) - .5) * .46;
    return vec2(length(cf - jit), rn);
  }` + MASKS;

// Filter shell triangles to furred body faces only (zero overdraw or bleed on bare face/eyes/fangs/hands/feet)
function buildFurIndices(geo, meta) {
  const idx = geo.index.array;
  const pos = geo.attributes.position;
  const part = geo.attributes.part;
  const mn = geo.userData.min, rg = geo.userData.range;
  const vAt = i => [
    pos.getX(i) * rg.x + mn.x,
    pos.getY(i) * rg.y + mn.y,
    pos.getZ(i) * rg.z + mn.z,
  ];
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (part.getX(a) > 0.5 || part.getX(b) > 0.5 || part.getX(c) > 0.5) continue;
    const pa = vAt(a), pb = vAt(b), pc = vAt(c);
    if (
      cpuMasks(pa[0], pa[1], pa[2], meta) > 0.08 ||
      cpuMasks(pb[0], pb[1], pb[2], meta) > 0.08 ||
      cpuMasks(pc[0], pc[1], pc[2], meta) > 0.08
    ) {
      keep.push(a, b, c);
    }
  }
  return new Uint16Array(keep);
}

export class GorillaMesh {
  constructor(pack, tex = null, shells = 20) {
    const m = pack.info.men[0];
    this.rest = m.joints;
    this.meta = m.meta || {
      eyeC: [0.0766, 1.5493, 0.9121],
      noseC: [0.0, 1.462, 1.005],
      mouthC: [0.0, 1.374, 1.02],
      browY: 1.605,
    };
    this.bones = new BoneTexture(1);
    this.group = new THREE.Group();
    const [g0] = makeGeometries(pack, m, 1);
    g0.instanceCount = 1;

    // Fallback 1x1 dark charcoal texture if caller omitted albedo
    let map = tex;
    if (!map) {
      const d = new Uint8Array([18, 16, 15, 255]);
      map = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat);
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }

    this.u = {
      lag: { value: new THREE.Vector3() },
      flash: { value: 0 },
      mud: { value: 0 },
      rage: { value: 0 },
      yOff: { value: 0 },
      albedoMap: { value: map },
      uEyeC: { value: new THREE.Vector3(...this.meta.eyeC) },
      uNoseC: { value: new THREE.Vector3(...this.meta.noseC) },
      uMouthC: { value: new THREE.Vector3(...this.meta.mouthC) },
      uBrowY: { value: this.meta.browY ?? 1.605 },
    };

    const common = {
      vpars: 'uniform float yOff; varying vec2 vUv; varying float vPart; varying vec3 vRest, vRN;',
      vert: 'transformed.y += yOff; vUv = uv; vPart = part; vRest = restP; vRN = normal;',
    };
    const pars = NOISE + `
      uniform sampler2D albedoMap;
      uniform vec3 uEyeC, uNoseC, uMouthC;
      uniform float uBrowY, flash, mud, rage;
      varying vec2 vUv; varying float vPart; varying vec3 vRest, vRN;
      float gR; int gPart; float gBare; float gThroat;`;

    const base = patch(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.02 }), g0.userData, this.bones, this.u, {
      key: 'gorbase_scan1',
      ...common,
      fpars: pars,
      frag: {
        map_fragment: `
          gPart = int(vPart + .5);
          int part = gPart;
          float w = vn(vRest * vec3(145., 230., 145.));
          float w2 = vn(vRest * 30.);
          vec3 c;
          gBare = 0.; gThroat = 0.;
          if (part == 0) {
            // Real colour-graded photoscan albedo (crisp fur grooves, brow/nose/knuckle creases, silver saddle!)
            vec3 scan = texture2D(albedoMap, vUv).rgb;
            vec2 ms = gorMasks(vRest, uEyeC, uMouthC, uBrowY);
            float furLen = ms.x, sil = ms.y;
            float furM = smoothstep(.04, .34, furLen);
            gBare = 1. - furM;

            float ax = abs(vRest.x);
            vec3 pr = vec3(ax, vRest.y, vRest.z);
            // Deep cavity darkening in eye sockets, flared nostrils, angry V-frown, lip seam & ear concha
            float eyeAO = exp(-dot((pr - uEyeC) / vec3(.036, .026, .038), (pr - uEyeC) / vec3(.036, .026, .038)));
            float nosAO = exp(-dot((pr - vec3(.038, uNoseC.y, uNoseC.z)) / vec3(.026, .022, .030), (pr - vec3(.038, uNoseC.y, uNoseC.z)) / vec3(.026, .022, .030)));
            float frownAO = exp(-pow(ax / .016, 2.) - pow((vRest.y - (uBrowY - .01)) / .038, 2.)) * smoothstep(.86, .93, vRest.z);
            float lipAO = exp(-pow((vRest.y - (uMouthC.y + .01)) / .018, 2.)) * smoothstep(.88, .96, vRest.z) * (1. - smoothstep(.085, .135, ax));
            float earAO = exp(-dot((pr - vec3(.215, uEyeC.y + .06, .68)) / vec3(.022, .034, .028), (pr - vec3(.215, uEyeC.y + .06, .68)) / vec3(.022, .034, .028)));
            float cav = clamp(1. - .68 * eyeAO - .65 * nosAO - .52 * frownAO - .45 * lipAO - .40 * earAO, .22, 1.);

            // Deep weathered charcoal leather base blended with photoscan albedo
            vec3 leather = mix(vec3(.012, .010, .010), vec3(.030, .025, .023), w * .52 + w2 * .48);
            c = mix(leather, scan * 1.15, .78);

            // Slight natural skin oil sheen on angry brow bar, nasal bridge, flared wings & dorsal knuckles
            float browHi = exp(-pow((vRest.y - uBrowY) / .028, 2.)) * smoothstep(.86, .93, vRest.z) * (1. - smoothstep(.10, .145, ax));
            float noseHi = exp(-pow(ax / .052, 2.) - pow((vRest.y - (uNoseC.y + .015)) / .038, 2.)) * smoothstep(.93, .99, vRest.z);
            float knuckHi = smoothstep(.18, .12, vRest.y) * smoothstep(.38, .48, vRest.z);
            float oil = clamp(browHi * .58 + noseHi * .52 + knuckHi * .45, 0., 1.) * gBare;
            c = mix(c, c * 1.25 + vec3(.006, .005, .0045), oil * .42) * cav;

            // Undercoat subtly darkened beneath thick shell fur so parted locks show real depth
            c = mix(c, c * .72 + vec3(.004, .0035, .0035), furM * .55);
            c = mix(c, mix(c, vec3(.14, .148, .162), .30), sil * furM * .55);

            // Wet mud splash on lower limbs
            float md = mud * smoothstep(.75, .14, vRest.y) * smoothstep(.35, .62, vn(vRest * 11.));
            c = mix(c, vec3(.055, .035, .020) * (.6 + .5 * w2), md * .78);

            gR = mix(mix(.72, .46, oil) + (w - .5) * .16, .88, furM);
            gR = mix(gR, .34, md * .65);
          } else if (part == 2) {
            // Pitch-black matte throat backing & inner cheek webs (vUv.y > 0.5) vs dark mottled plum silverback gums
            float isBack = step(.5, vUv.y);
            float throat = max(isBack, 1. - smoothstep(.89, .965, vRest.z));
            float outer = smoothstep(.058, .082, abs(vRest.x));
            gThroat = clamp(max(isBack, throat * .85), 0., 1.);
            vec3 gumLo = vec3(.042, .009, .012);
            vec3 gumHi = vec3(.105, .022, .026);
            vec3 gum = mix(gumLo, gumHi, w * .45 + w2 * .55);
            c = mix(gum, vec3(.003, .001, .002), clamp(throat * .98 + outer * .85, 0., 1.));
            gR = mix(.38, 1.0, max(throat, outer));
          } else if (part == 3) {
            // Menacing glossy dark-sclera espresso-amber gorilla eyes (authentic brooding ape stare)
            vec3 ec = vec3(sign(vRest.x) * uEyeC.x, uEyeC.y, uEyeC.z);
            vec3 ed = normalize(vRest - ec);
            float ang = acos(clamp(ed.z, -1., 1.));
            float phi = atan(ed.y, ed.x);
            float fiber = .5 + .5 * sin(phi * 26. + vn(vRest * 240.) * 3.5);
            float irisR = .40, pupilR = .22;
            vec3 sclera = mix(vec3(.008, .006, .004), vec3(.024, .016, .011), smoothstep(.65, .38, ang));
            vec3 irisCol = mix(vec3(.022, .010, .004), vec3(.110, .044, .012), fiber * .58 + .26 * smoothstep(irisR, pupilR, ang));
            float limbal = smoothstep(irisR - .055, irisR + .008, ang);
            irisCol = mix(irisCol, vec3(.004, .003, .002), limbal);
            c = mix(vec3(.001), irisCol, smoothstep(pupilR - .018, pupilR + .018, ang));
            c = mix(c, sclera, smoothstep(irisR - .012, irisR + .022, ang));
            // Subtle warm rage glint only when roaring / low HP
            float glow = (1. - smoothstep(irisR - .04, irisR + .05, ang)) * smoothstep(pupilR - .01, pupilR + .04, ang);
            c += rage * vec3(.22, .052, .008) * glow;
            gR = .035;
          } else if (part == 4) {
            // Weathered stained-dentin-to-ivory enamel fangs & teeth (vUv.x = 0 root .. 1 sharp tip)
            float tip = clamp(vUv.x, 0., 1.);
            vec3 dentin = vec3(.28, .19, .09);
            vec3 ivory = vec3(.72, .65, .50);
            c = mix(dentin, ivory, smoothstep(.08, .66, tip)) * (.88 + .14 * w2);
            gR = mix(.32, .16, tip);
          } else {
            // Dark damp grooved gorilla tongue
            float depth = smoothstep(.86, .99, vRest.z);
            float pap = vn(vRest * 360.);
            c = mix(vec3(.045, .010, .013), vec3(.145, .038, .040), depth) * (.85 + .22 * pap);
            gR = .32;
          }
          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .35);
        `,
        normal_fragment_maps: `
          if (gPart == 0 && gBare > .02) {
            // Pebbled weathered leather pores + sharp angry brow & muzzle creases
            vec3 q = vRest * vec3(215., 310., 215.);
            float e = .30, n0 = vn(q);
            vec3 pBump = (vec3(vn(q + vec3(e, 0, 0)), vn(q + vec3(0, e, 0)), vn(q + vec3(0, 0, e))) - n0) / e;
            vec3 wq = vRest * vec3(28., 200., 28.);
            float wn0 = vn(wq);
            vec3 wBump = (vec3(vn(wq + vec3(e, 0, 0)), vn(wq + vec3(0, e, 0)), vn(wq + vec3(0, 0, e))) - wn0) / e;
            vec3 mq = vRest * vec3(165., 26., 165.);
            float mn0 = vn(mq);
            vec3 mBump = (vec3(vn(mq + vec3(e, 0, 0)), vn(mq + vec3(0, e, 0)), vn(mq + vec3(0, 0, e))) - mn0) / e;
            float browCr = exp(-pow((vRest.y - uBrowY) / .034, 2.)) * smoothstep(.86, .93, vRest.z) * .20;
            float muzCr = exp(-pow((vRest.y - (uNoseC.y + .02)) / .055, 2.)) * smoothstep(.90, .97, vRest.z) * .12;
            normal = normalize(normal + gBare * (.20 * pBump + (.12 + browCr) * wBump + muzCr * mBump));
          }
        `,
        emissivemap_fragment: `
          if (gPart == 3) {
            vec3 glintDir = normalize(vec3(.28, .44, .85));
            float spec = pow(clamp(dot(reflect(-glintDir, normalize(normal)), normalize(vViewPosition)), 0., 1.), 115.);
            totalEmissiveRadiance += vec3(.95, .92, .88) * spec * .72;
          }
        `,
        roughnessmap_fragment: 'float roughnessFactor = clamp(gR, .035, 1.0);',
        opaque_fragment: 'if (gThroat > .01) outgoingLight *= mix(1.0, .06, gThroat);\n#include <opaque_fragment>',
      },
    });

    const me = new THREE.Mesh(g0, base);
    me.castShadow = me.receiveShadow = true;
    me.customDepthMaterial = depthMaterial(g0.userData, this.bones, { yOff: this.u.yOff }, { key: 'gordepth', vpars: 'uniform float yOff;', vert: 'transformed.y += yOff;' });
    me.frustumCulled = false;
    this.group.add(me);

    // Groomed fur shells filtered strictly to furred body/crest/shoulder/limb faces
    const gs = g0.clone();
    gs.userData = g0.userData;
    gs.boundingSphere = g0.boundingSphere;
    gs.setIndex(new THREE.BufferAttribute(buildFurIndices(g0, this.meta), 1));
    gs.setAttribute('iId', new THREE.InstancedBufferAttribute(new Float32Array(32), 1));
    gs.instanceCount = shells;
    this.shellGeo = gs;
    this.u.nShell = { value: shells };

    const fur = patch(new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide }), g0.userData, this.bones, this.u, {
      key: 'gorfur_scan1',
      vpars: common.vpars + MASKS + 'uniform vec3 uEyeC, uMouthC, lag; uniform float uBrowY, nShell; varying float vT, vFur, vSil;',
      vert: common.vert + `
        vT = (float(gl_InstanceID) + 1.) / nShell;
        vec2 ms = gorMasks(restP, uEyeC, uMouthC, uBrowY);
        vFur = ms.x; vSil = ms.y;
        float headTaper = 1. - .26 * smoothstep(1.50, 1.82, restP.y) * smoothstep(.52, .80, restP.z);
        float L = .052 * vFur * headTaper;
        if (part > .5) L = 0.;
        // Smooth shingled tangential combing
        float backZone = smoothstep(.72, 1.32, restP.y) * (1. - smoothstep(.30, .52, abs(restP.x)));
        float armZone = smoothstep(.22, .44, abs(restP.x)) * smoothstep(1.32, .45, restP.y);
        float trapZone = smoothstep(1.24, 1.72, restP.y) * smoothstep(.10, .56, restP.z) * (1. - smoothstep(.66, .84, restP.z));
        vec3 combDir = mix(vec3(0., -.88, -.28), vec3(0., -.46, -.84), backZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .16, -.64, -.68), trapZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .10, -.92, -.24), armZone);
        vec3 comb = normalize(objectNormal + combDir * (.72 + .88 * vT) + lag * vT * vT);
        transformed += comb * L * vT;
      `,
      fpars: pars + 'varying float vT, vFur, vSil;',
      frag: {
        map_fragment: `
          if (vFur < .06 || vPart > .5) discard;
          vec3 r = vRest;
          vec3 clump = vec3(vn(r * 8.5), vn(r * 8.5 + 7.1), vn(r * 8.5 + 19.3)) - .5;
          r += clump * .054 * vT;
          float backFlow = smoothstep(.78, 1.24, vRest.y) * (1. - smoothstep(.30, .48, abs(vRest.x))) * smoothstep(.15, -.25, vRest.z);
          vec3 rFlow = r * mix(vec3(1.0, .32, 1.0), vec3(1.0, 1.0, .34), backFlow);
          vec3 bw = pow(max(abs(vRN), vec3(.001)), vec3(4.));
          bw /= (bw.x + bw.y + bw.z);
          vec2 sX = vec2(0.), sY = vec2(0.), sZ = vec2(0.);
          float headZone = smoothstep(1.48, 1.72, vRest.y) * smoothstep(.46, .70, vRest.z);
          float freq = mix(175., 245., headZone);
          if (bw.x > .05) sX = strandCell(rFlow.zy, freq, 3.1);
          if (bw.y > .05) sY = strandCell(rFlow.xz, freq, 11.7);
          if (bw.z > .05) sZ = strandCell(rFlow.xy, freq, 23.9);
          float dist = sX.x * bw.x + sY.x * bw.y + sZ.x * bw.z;
          float rn = sX.y * bw.x + sY.y * bw.y + sZ.y * bw.z;

          float bundle = vn(vRest * 8.5);
          float macroN = vn(vRest * 16.);
          float ln = (.26 + .74 * rn) * (.62 + .60 * macroN) * (.76 + .32 * bundle);
          float rad = mix(.48, .36, headZone) * (1. - pow(clamp(vT / max(ln, .05), 0., 1.), 1.45));
          if (vT > ln || dist > rad + .032) discard;

          // Blend real photoscan albedo coloration with coarse frosted silverback guard hairs
          vec3 scan = texture2D(albedoMap, vUv).rgb;
          vec3 blk = mix(vec3(.008, .007, .007), vec3(.026, .021, .018), rn * .55 + macroN * .45);
          vec3 sil = mix(vec3(.14, .146, .156), vec3(.34, .352, .368), rn * .68 + macroN * .32);
          float salt = smoothstep(.18, .82, vSil + (rn - .5) * .60 + (bundle - .5) * .28);
          vec3 c = mix(mix(blk, sil, salt), scan * 1.10, .42);

          float ao = mix(.18, 1.14, pow(vT, .86)) * (.68 + .42 * bundle);
          c *= ao;

          float md = mud * smoothstep(.75, .14, vRest.y) * smoothstep(.34, .62, vn(vRest * 11.));
          c = mix(c, vec3(.065, .040, .022) * (.5 + .7 * rn), md * .82);

          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .3);
        `,
        emissivemap_fragment: `
          float ndotv = abs(dot(normalize(normal), normalize(vViewPosition)));
          float rim = pow(clamp(1. - ndotv, 0., 1.), 3.4) * vT;
          float sRim = smoothstep(.22, .80, vSil);
          totalEmissiveRadiance += mix(vec3(.032, .029, .026), vec3(.095, .102, .112), sRim) * rim * .40;
        `,
        roughnessmap_fragment: 'float roughnessFactor = mix(.88, .70, vT);',
      },
    });

    const sm = new THREE.Mesh(gs, fur);
    sm.receiveShadow = true;
    sm.frustumCulled = false;
    this.group.add(sm);
    this.shell = sm;
  }

  setShells(n) {
    this.shellGeo.instanceCount = n;
    this.u.nShell.value = n;
  }
  follow(g, mud, dt, groundY = 0) {
    this.bones.flush();
    const U = this.u, c = (x, l) => Math.max(-l, Math.min(l, x));
    U.flash.value = g.hurt * 0.5;
    U.mud.value = mud;
    const totalYaw = g.yaw + (g.cur?.cy || 0);
    if (this._prevYaw === undefined) { this._prevYaw = totalYaw; this._angLag = 0; }
    const dyaw = ((totalYaw - this._prevYaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    this._prevYaw = totalYaw;
    const tAngLag = dt > 1e-4 ? c((-dyaw / dt) * 0.04, 0.28) : 0;
    this._angLag += (tAngLag - this._angLag) * (1 - Math.exp(-12 * Math.max(dt, 0)));
    U.lag.value.set(c(-g.vx * 0.07 + this._angLag, 0.7), c(-g.vy * 0.05, 0.5), c(-g.vz * 0.07, 0.7));
    const r = g.act === 'roar' ? 1 : g.hp < 30 ? 0.5 : 0;
    U.rage.value += (r - U.rage.value) * (1 - Math.exp(-5 * dt));
    const ty = g.air ? 0 : groundY;
    U.yOff.value += (ty - U.yOff.value) * (1 - Math.exp(-14 * dt));
  }
}
