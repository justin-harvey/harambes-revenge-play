// Gorilla surface: leathery skin / realistic eyes / wet gums & dentin teeth + groomed triplanar shell fur.
import * as THREE from 'three';
import { BoneTexture, makeGeometries, patch, depthMaterial } from './rig.js';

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
  }`;

// Filter shell triangles to furred body faces only (zero overdraw on bare face/eyes/teeth/hands/feet)
function buildFurIndices(geo) {
  const idx = geo.index.array;
  const uv = geo.attributes.uv;
  const part = geo.attributes.part;
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (
      (part.getX(a) < 0.5 && uv.getX(a) > 0.02) ||
      (part.getX(b) < 0.5 && uv.getX(b) > 0.02) ||
      (part.getX(c) < 0.5 && uv.getX(c) > 0.02)
    ) {
      keep.push(a, b, c);
    }
  }
  return new Uint16Array(keep);
}

export class GorillaMesh {
  constructor(pack, shells = 20) {
    const m = pack.info.men[0];
    this.rest = m.joints;
    this.bones = new BoneTexture(1);
    this.group = new THREE.Group();
    const [g0] = makeGeometries(pack, m, 1);
    g0.instanceCount = 1;
    this.u = { lag: { value: new THREE.Vector3() }, flash: { value: 0 }, mud: { value: 0 }, rage: { value: 0 }, yOff: { value: 0 } };

    const common = {
      vpars: 'uniform float yOff; varying float vFur, vSil, vPart; varying vec3 vRest, vRN;',
      vert: 'transformed.y += yOff; vFur = uv.x; vSil = uv.y; vPart = part; vRest = restP; vRN = normal;',
    };
    const pars = NOISE + 'varying float vFur, vSil, vPart; varying vec3 vRest, vRN; uniform float flash, mud, rage; float gR; int gPart;';

    const base = patch(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.02 }), g0.userData, this.bones, this.u, {
      key: 'gorbase4',
      ...common,
      fpars: pars,
      frag: {
        map_fragment: `
          gPart = int(vPart + .5);
          int part = gPart;
          float w = vn(vRest * vec3(145., 230., 145.));
          float w2 = vn(vRest * 30.);
          vec3 c;
          if (part == 0) {
            // Deep jet-black/obsidian weathered gorilla leather
            vec3 skinLo = vec3(.009, .008, .008);
            vec3 skinHi = vec3(.026, .022, .020);
            c = mix(skinLo, skinHi, w * .52 + w2 * .48);

            // Deep cavity darkening in eye sockets, oblique nostrils, brow furrow, lips, sternum & ears
            float ax = abs(vRest.x);
            float eyeAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.052, 1.694, .840)) / vec3(.034, .024, .036), (vec3(ax, vRest.y, vRest.z) - vec3(.052, 1.694, .840)) / vec3(.034, .024, .036)));
            float nosAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.030, 1.628, .942)) / vec3(.021, .016, .025), (vec3(ax, vRest.y, vRest.z) - vec3(.030, 1.628, .942)) / vec3(.021, .016, .025)));
            float lipAO = exp(-pow((vRest.y - 1.551) / .007, 2.)) * smoothstep(.82, .91, vRest.z) * (1. - smoothstep(.062, .102, ax));
            float frownAO = exp(-pow(ax / .015, 2.) - pow((vRest.y - 1.726) / .030, 2.)) * smoothstep(.85, .90, vRest.z);
            float earAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.176, 1.696, .650)) / vec3(.014, .024, .016), (vec3(ax, vRest.y, vRest.z) - vec3(.176, 1.696, .650)) / vec3(.014, .024, .016)));
            float sternAO = exp(-pow(ax / .030, 2.) - pow((vRest.y - 1.095) / .135, 2.)) * smoothstep(.48, .55, vRest.z);
            float cav = clamp(1. - .62 * eyeAO - .62 * nosAO - .54 * lipAO - .38 * frownAO - .38 * earAO - .34 * sternAO, .24, 1.);

            // Dark velvety interior inside oral cavity
            float inMouth = (1. - smoothstep(.054, .068, ax)) * (1. - smoothstep(.020, .034, abs(vRest.y - 1.551))) * (1. - smoothstep(.884, .910, vRest.z)) * smoothstep(.75, .79, vRest.z);
            c = mix(c, vec3(.020, .005, .007), inMouth);

            // Subtle natural skin sheen on brow ridge, nasal bridge, pec crests & dorsal knuckles
            float browHi = exp(-pow((vRest.y - 1.728) / .024, 2.)) * smoothstep(.84, .89, vRest.z) * (1. - smoothstep(.09, .132, ax));
            float noseHi = exp(-pow(ax / .038, 2.) - pow((vRest.y - 1.648) / .034, 2.)) * smoothstep(.89, .94, vRest.z);
            float knuckHi = smoothstep(.19, .14, vRest.y) * smoothstep(.46, .52, vRest.z) * smoothstep(.35, .42, ax);
            float oil = clamp(browHi * .52 + noseHi * .48 + knuckHi * .50, 0., 1.);
            c = mix(c, c * 1.18 + vec3(.004, .0035, .003), oil * .32) * cav;

            // Dark matte undercoat beneath furred body + subtle pewter roots under saddle
            float furM = smoothstep(.04, .32, vFur);
            c = mix(c, vec3(.006, .0055, .0055), furM);
            c = mix(c, vec3(.068, .070, .076), vSil * smoothstep(.08, .38, vFur) * .48);

            // Wet mud on lower limbs
            float md = mud * smoothstep(.75, .15, vRest.y) * smoothstep(.35, .62, vn(vRest * 11.));
            c = mix(c, vec3(.055, .035, .020) * (.6 + .5 * w2), md * .78);

            gR = mix(mix(.78, .58, oil) + (w - .5) * .16, .92, furM);
            gR = mix(gR, .34, md * .65);
          } else if (part == 2) {
            // Wet dusky plum-burgundy sculpted alveolar gum arches
            vec3 gumLo = vec3(.17, .038, .044);
            vec3 gumHi = vec3(.29, .084, .086);
            c = mix(gumLo, gumHi, w * .45 + w2 * .55);
            gR = .19;
          } else if (part == 3) {
            // Authentic deep espresso-mahogany gorilla eyes: (+-0.052, 1.694, 0.840)
            vec3 ec = vec3(sign(vRest.x) * .052, 1.694, .840);
            vec3 ed = normalize(vRest - ec);
            float ang = acos(clamp(ed.z, -1., 1.));
            float phi = atan(ed.y, ed.x);
            float fiber = .5 + .5 * sin(phi * 26. + vn(vRest * 240.) * 3.5);
            float irisR = .41, pupilR = .21;
            // Very dark charcoal-brown gorilla sclera (never white or orange marbles)
            vec3 sclera = mix(vec3(.016, .011, .008), vec3(.042, .028, .019), smoothstep(.68, .40, ang));
            // Deep espresso-mahogany iris with subtle radial striations + dark limbal ring
            vec3 irisCol = mix(vec3(.032, .014, .006), vec3(.115, .048, .014), fiber * .60 + .28 * smoothstep(irisR, pupilR, ang));
            float limbal = smoothstep(irisR - .055, irisR + .008, ang);
            irisCol = mix(irisCol, vec3(.008, .005, .003), limbal);
            vec3 pupil = vec3(.002);
            c = mix(pupil, irisCol, smoothstep(pupilR - .018, pupilR + .018, ang));
            c = mix(c, sclera, smoothstep(irisR - .012, irisR + .022, ang));
            // Restrained fierce warmth during roar/low HP
            float glow = (1. - smoothstep(irisR - .04, irisR + .05, ang)) * smoothstep(pupilR - .01, pupilR + .04, ang);
            c += rage * vec3(.22, .055, .009) * glow;
            gR = .038;
          } else if (part == 4) {
            // Dentin-to-ivory enamel teeth driven by root-to-tip UV (vFur = 0 root .. 1 tip)
            float tip = clamp(vFur, 0., 1.);
            vec3 dentin = vec3(.44, .33, .19);
            vec3 ivory = vec3(.84, .78, .64);
            c = mix(dentin, ivory, smoothstep(.04, .68, tip)) * (.92 + .12 * w2);
            gR = mix(.28, .14, tip);
          } else {
            // Damp grooved gorilla tongue
            float depth = smoothstep(.78, .87, vRest.z);
            float pap = vn(vRest * 360.);
            c = mix(vec3(.13, .028, .032), vec3(.32, .088, .086), depth) * (.86 + .20 * pap);
            gR = .25;
          }
          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .35);
        `,
        normal_fragment_maps: `
          if (gPart == 0) {
            float bare = 1. - smoothstep(.04, .38, vFur);
            if (bare > .02) {
              // Pebbled gorilla leather pores + sharp horizontal brow, orbital, nasal & vertical muzzle creases
              vec3 q = vRest * vec3(210., 310., 210.);
              float e = .30, n0 = vn(q);
              vec3 pBump = (vec3(vn(q + vec3(e, 0, 0)), vn(q + vec3(0, e, 0)), vn(q + vec3(0, 0, e))) - n0) / e;
              vec3 wq = vRest * vec3(26., 195., 26.);
              float wn0 = vn(wq);
              vec3 wBump = (vec3(vn(wq + vec3(e, 0, 0)), vn(wq + vec3(0, e, 0)), vn(wq + vec3(0, 0, e))) - wn0) / e;
              // Vertical muzzle & glabellar skin folds
              vec3 mq = vRest * vec3(155., 28., 155.);
              float mn0 = vn(mq);
              vec3 mBump = (vec3(vn(mq + vec3(e, 0, 0)), vn(mq + vec3(0, e, 0)), vn(mq + vec3(0, 0, e))) - mn0) / e;
              float wrkZone = smoothstep(.78, .86, vRest.z) * smoothstep(1.50, 1.76, vRest.y) + smoothstep(.20, .10, vRest.y) * smoothstep(.44, .52, vRest.z);
              float browCr = exp(-pow((vRest.y - 1.728) / .028, 2.)) * smoothstep(.82, .89, vRest.z) * .12;
              float muzCr = exp(-pow((vRest.y - 1.60) / .055, 2.)) * smoothstep(.86, .92, vRest.z) * .09;
              normal = normalize(normal + bare * (.22 * pBump + (.18 * clamp(wrkZone, 0., 1.) + browCr) * wBump + muzCr * mBump));
            }
          }
        `,
        emissivemap_fragment: `
          if (gPart == 3) {
            // Subtle wet corneal catchlight glint so brooding eyes look alive in close-up & portrait
            vec3 glintDir = normalize(vec3(.28, .44, .85));
            float spec = pow(clamp(dot(reflect(-glintDir, normalize(normal)), normalize(vViewPosition)), 0., 1.), 110.);
            totalEmissiveRadiance += vec3(.92, .90, .86) * spec * .62;
          }
        `,
        roughnessmap_fragment: 'float roughnessFactor = clamp(gR, .04, .98);',
      },
    });

    const me = new THREE.Mesh(g0, base);
    me.castShadow = me.receiveShadow = true;
    me.customDepthMaterial = depthMaterial(g0.userData, this.bones, { yOff: this.u.yOff }, { key: 'gordepth', vpars: 'uniform float yOff;', vert: 'transformed.y += yOff;' });
    me.frustumCulled = false;
    this.group.add(me);

    // Fur shells: reuse vertex buffers with filtered fur-only index buffer for higher detail & lower overdraw
    const gs = g0.clone();
    gs.userData = g0.userData;
    gs.boundingSphere = g0.boundingSphere;
    gs.setIndex(new THREE.BufferAttribute(buildFurIndices(g0), 1));
    gs.setAttribute('iId', new THREE.InstancedBufferAttribute(new Float32Array(32), 1));
    gs.instanceCount = shells;
    this.shellGeo = gs;
    this.u.nShell = { value: shells };

    const fur = patch(new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide }), g0.userData, this.bones, this.u, {
      key: 'gorfur4',
      vpars: common.vpars + 'varying float vT; uniform float nShell; uniform vec3 lag;',
      vert: common.vert + `
        vT = (float(gl_InstanceID) + 1.) / nShell;
        // uv.x packs 0..1.25 -> decode actual anatomical fur length (short ~2.2cm on back/neck, long ~7cm on arms)
        float furLen = vFur * 1.25;
        float headTaper = 1. - .18 * smoothstep(1.52, 1.80, restP.y) * smoothstep(.52, .80, restP.z);
        float L = .062 * furLen * headTaper;
        if (part > .5) L = 0.;
        // Smooth shingled tangential combing (no sharp shoulder-blade seam!)
        float backZone = smoothstep(.68, 1.32, restP.y) * (1. - smoothstep(.30, .50, abs(restP.x)));
        float armZone = smoothstep(.26, .46, abs(restP.x)) * smoothstep(1.32, .50, restP.y);
        float trapZone = smoothstep(1.22, 1.72, restP.y) * smoothstep(.08, .56, restP.z) * (1. - smoothstep(.66, .82, restP.z));
        float cheekZone = smoothstep(1.48, 1.74, restP.y) * smoothstep(.64, .84, restP.z);
        vec3 combDir = mix(vec3(0., -.88, -.28), vec3(0., -.46, -.84), backZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .16, -.64, -.68), trapZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .10, -.92, -.24), armZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .22, -.54, -.64), cheekZone);
        vec3 comb = normalize(objectNormal + combDir * (.70 + .90 * vT) + lag * vT * vT);
        transformed += comb * L * vT;
      `,
      fpars: pars + 'varying float vT;',
      frag: {
        map_fragment: `
          if (vFur < .04 || vPart > .5) discard;
          // Two-scale organic lock clumping: dark parted crevices between coarse bundles
          vec3 r = vRest;
          vec3 clump = vec3(vn(r * 8.5), vn(r * 8.5 + 7.1), vn(r * 8.5 + 19.3)) - .5;
          r += clump * .058 * vT;

          // Anisotropic directional strand stretching (3.2x along hair flow axis -> coarse locks, NOT round plush dots!)
          float backFlow = smoothstep(.78, 1.24, vRest.y) * (1. - smoothstep(.30, .46, abs(vRest.x))) * smoothstep(.15, -.25, vRest.z);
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
          float rad = mix(.48, .38, headZone) * (1. - pow(clamp(vT / max(ln, .05), 0., 1.), 1.45));
          if (vT > ln || dist > rad + .035) discard;

          // High-contrast salt-and-pepper frosted silverback guard hairs over jet-black/espresso undercoat
          vec3 blk = mix(vec3(.007, .006, .006), vec3(.024, .019, .016), rn * .55 + macroN * .45);
          vec3 sil = mix(vec3(.140, .144, .152), vec3(.340, .348, .362), rn * .68 + macroN * .32);
          float salt = smoothstep(.18, .82, vSil + (rn - .5) * .62 + (bundle - .5) * .30);
          vec3 c = mix(blk, sil, salt);

          // Deep parted-lock AO so hair looks coarse and layered, never smooth velvet
          float ao = mix(.16, 1.12, pow(vT, .88)) * (.68 + .42 * bundle);
          c *= ao;

          // Wet mud splash on lower legs
          float md = mud * smoothstep(.75, .14, vRest.y) * smoothstep(.34, .62, vn(vRest * 11.));
          c = mix(c, vec3(.065, .040, .022) * (.5 + .7 * rn), md * .82);

          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .3);
        `,
        emissivemap_fragment: `
          // Restrained anisotropic grazing sheen (eliminates broad pale plastic neck glare)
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
  // once per frame: upload bones, conform smoothly to crater height, and let the fur react to movement, damage and mood
  follow(g, mud, dt, groundY = 0) { this.bones.flush(); const U = this.u, c = (x, l) => Math.max(-l, Math.min(l, x)); U.flash.value = g.hurt * .5; U.mud.value = mud; U.lag.value.set(c(-g.vx * .07, .7), c(-g.vy * .05, .5), c(-g.vz * .07, .7)); const r = g.act === 'roar' ? 1 : g.hp < 30 ? .5 : 0; U.rage.value += (r - U.rage.value) * (1 - Math.exp(-5 * dt)); const ty = g.air ? 0 : groundY; U.yOff.value += (ty - U.yOff.value) * (1 - Math.exp(-14 * dt)); }
}
