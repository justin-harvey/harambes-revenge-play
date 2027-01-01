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
    this.u = { lag: { value: new THREE.Vector3() }, flash: { value: 0 }, mud: { value: 0 }, rage: { value: 0 } };

    const common = {
      vpars: 'varying float vFur, vSil, vPart; varying vec3 vRest, vRN;',
      vert: 'vFur = uv.x; vSil = uv.y; vPart = part; vRest = restP; vRN = normal;',
    };
    const pars = NOISE + 'varying float vFur, vSil, vPart; varying vec3 vRest, vRN; uniform float flash, mud, rage; float gR;';

    const base = patch(new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02 }), g0.userData, this.bones, this.u, {
      key: 'gorbase2',
      ...common,
      fpars: pars,
      frag: {
        map_fragment: `
          int part = int(vPart + .5);
          float w = vn(vRest * vec3(140., 220., 140.));
          float w2 = vn(vRest * 28.);
          float w3 = vn(vRest * vec3(60., 180., 60.));
          vec3 c;
          if (part == 0) {
            // Deep charcoal leathery gorilla skin with warm dark umber micro-variation
            vec3 skinLo = vec3(.022, .020, .020);
            vec3 skinHi = vec3(.056, .048, .045);
            c = mix(skinLo, skinHi, w * .55 + w2 * .45);

            // Subtle cavity darkening in eye sockets, nostrils, glabellar frown, ear concha & lip seam
            float ax = abs(vRest.x);
            float eyeAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.0505, 1.700, .838)) / vec3(.032, .024, .035), (vec3(ax, vRest.y, vRest.z) - vec3(.0505, 1.700, .838)) / vec3(.032, .024, .035)));
            float nosAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.026, 1.632, .935)) / vec3(.018, .016, .024), (vec3(ax, vRest.y, vRest.z) - vec3(.026, 1.632, .935)) / vec3(.018, .016, .024)));
            float lipAO = exp(-pow((vRest.y - 1.5535) / .010, 2.)) * smoothstep(.82, .90, vRest.z) * (1. - smoothstep(.055, .095, ax));
            float frownAO = exp(-pow(ax / .014, 2.) - pow((vRest.y - 1.742) / .028, 2.)) * smoothstep(.84, .88, vRest.z);
            float earAO = exp(-dot((vec3(ax, vRest.y, vRest.z) - vec3(.175, 1.706, .663)) / vec3(.016, .025, .018), (vec3(ax, vRest.y, vRest.z) - vec3(.175, 1.706, .663)) / vec3(.016, .025, .018)));
            float cav = clamp(1. - .52 * eyeAO - .58 * nosAO - .45 * lipAO - .28 * frownAO - .35 * earAO, .32, 1.);

            // Dark velvety interior inside oral cavity (smooth analytic darkening, zero jagged seam!)
            float inMouth = (1. - smoothstep(.050, .064, ax)) * (1. - smoothstep(.020, .034, abs(vRest.y - 1.554))) * (1. - smoothstep(.888, .912, vRest.z)) * smoothstep(.76, .80, vRest.z);
            c = mix(c, vec3(.028, .007, .009), inMouth);

            // Slight lighter warm slate sheen on brow ridge, nasal bridge, cheekbones & dorsal knuckles
            float browHi = exp(-pow((vRest.y - 1.744) / .026, 2.)) * smoothstep(.82, .87, vRest.z) * (1. - smoothstep(.08, .12, ax));
            float noseHi = exp(-pow(ax / .038, 2.) - pow((vRest.y - 1.652) / .034, 2.)) * smoothstep(.88, .93, vRest.z);
            float knuckHi = smoothstep(.18, .14, vRest.y) * smoothstep(.46, .52, vRest.z) * smoothstep(.35, .42, ax);
            float oil = clamp(browHi * .7 + noseHi * .8 + knuckHi * .6, 0., 1.);
            c = mix(c, c * 1.38 + vec3(.008, .007, .006), oil * .45) * cav;

            // Dark matte undercoat beneath furred body + subtle silver sheen at saddle roots
            float furM = smoothstep(.04, .45, vFur);
            c = mix(c, vec3(.008, .0075, .0075), furM);
            c = mix(c, vec3(.095, .098, .105), vSil * smoothstep(.10, .52, vFur) * .58);

            // Wet mud on lower limbs
            float md = mud * smoothstep(.75, .15, vRest.y) * smoothstep(.35, .62, vn(vRest * 11.));
            c = mix(c, vec3(.055, .035, .020) * (.6 + .5 * w2), md * .78);

            gR = mix(mix(.62, .38, oil) + (w - .5) * .20, .88, furM);
            gR = mix(gR, .34, md * .65);
          } else if (part == 2) {
            // Wet dusky plum-burgundy sculpted alveolar gum arches
            vec3 gumLo = vec3(.19, .046, .052);
            vec3 gumHi = vec3(.32, .095, .096);
            c = mix(gumLo, gumHi, w * .45 + w2 * .55);
            gR = .20;
          } else if (part == 3) {
            // Realistic dark gorilla eyes: spherical dir relative to eye center (+-0.0505, 1.700, 0.8375)
            vec3 ec = vec3(sign(vRest.x) * .0505, 1.700, .8375);
            vec3 ed = normalize(vRest - ec);
            float ang = acos(clamp(ed.z, -1., 1.)); // 0 at gaze center
            float phi = atan(ed.y, ed.x);
            float fiber = .5 + .5 * sin(phi * 26. + vn(vRest * 240.) * 3.5);
            float irisR = .40, pupilR = .19;
            // Dark pigmented gorilla sclera (charcoal-amber, NOT bright human white)
            vec3 sclera = mix(vec3(.042, .028, .020), vec3(.088, .062, .042), smoothstep(.68, .40, ang));
            // Rich deep chestnut-amber iris with radial striations + dark limbal ring
            vec3 irisCol = mix(vec3(.085, .034, .012), vec3(.25, .105, .026), fiber * .65 + .25 * smoothstep(irisR, pupilR, ang));
            float limbal = smoothstep(irisR - .055, irisR + .008, ang);
            irisCol = mix(irisCol, vec3(.015, .009, .005), limbal);
            vec3 pupil = vec3(.004);
            c = mix(pupil, irisCol, smoothstep(pupilR - .018, pupilR + .018, ang));
            c = mix(c, sclera, smoothstep(irisR - .012, irisR + .022, ang));
            // Subtle fierce ember glow during roar/low HP (not cartoon orange)
            float glow = (1. - smoothstep(irisR - .04, irisR + .05, ang)) * smoothstep(pupilR - .01, pupilR + .04, ang);
            c += rage * vec3(.38, .09, .015) * glow;
            gR = .045;
          } else if (part == 4) {
            // Dentin-to-ivory enamel teeth driven by root-to-tip UV (vFur = 0 root .. 1 tip)
            float tip = clamp(vFur, 0., 1.);
            vec3 dentin = vec3(.48, .37, .22);
            vec3 ivory = vec3(.87, .82, .70);
            c = mix(dentin, ivory, smoothstep(.04, .68, tip)) * (.92 + .12 * w2);
            gR = mix(.28, .14, tip);
          } else {
            // Damp grooved gorilla tongue
            float depth = smoothstep(.80, .885, vRest.z);
            float pap = vn(vRest * 360.);
            c = mix(vec3(.14, .030, .034), vec3(.34, .095, .092), depth) * (.86 + .20 * pap);
            gR = .25;
          }
          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .35);
        `,
        normal_fragment_maps: `
          if (int(vPart + .5) == 0) {
            float bare = 1. - smoothstep(.04, .42, vFur);
            if (bare > .02) {
              // Fine pores + horizontal brow/muzzle/knuckle wrinkle creases
              vec3 q = vRest * vec3(190., 280., 190.);
              float e = .32, n0 = vn(q);
              vec3 pBump = (vec3(vn(q + vec3(e, 0, 0)), vn(q + vec3(0, e, 0)), vn(q + vec3(0, 0, e))) - n0) / e;
              vec3 wq = vRest * vec3(28., 155., 28.);
              float wn0 = vn(wq);
              vec3 wBump = (vec3(vn(wq + vec3(e, 0, 0)), vn(wq + vec3(0, e, 0)), vn(wq + vec3(0, 0, e))) - wn0) / e;
              float wrkZone = smoothstep(.78, .86, vRest.z) * smoothstep(1.52, 1.76, vRest.y) + smoothstep(.20, .10, vRest.y) * smoothstep(.44, .52, vRest.z);
              normal = normalize(normal + bare * (.15 * pBump + .09 * clamp(wrkZone, 0., 1.) * wBump));
            }
          }
        `,
        roughnessmap_fragment: 'float roughnessFactor = clamp(gR, .04, .98);',
      },
    });

    const me = new THREE.Mesh(g0, base);
    me.castShadow = me.receiveShadow = true;
    me.customDepthMaterial = depthMaterial(g0.userData, this.bones);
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

    const fur = patch(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide }), g0.userData, this.bones, this.u, {
      key: 'gorfur2',
      vpars: common.vpars + 'varying float vT; uniform float nShell; uniform vec3 lag;',
      vert: common.vert + `
        vT = (float(gl_InstanceID) + 1.) / nShell;
        float headTaper = 1. - .18 * smoothstep(1.48, 1.78, restP.y) * smoothstep(.48, .75, restP.z);
        float L = .056 * vFur * (1. + .42 * vSil) * headTaper;
        if (part > .5) L = 0.;
        // Anatomical fur grooming flow: rearward along crown/back/saddle, downward-back on forearm fringes
        float backZone = smoothstep(.78, 1.18, restP.y);
        float armZone = smoothstep(.26, .42, abs(restP.x)) * smoothstep(1.22, .65, restP.y);
        float cheekZone = smoothstep(1.50, 1.76, restP.y) * smoothstep(.70, .86, restP.z);
        vec3 combDir = mix(vec3(0., -.72, -.22), vec3(0., -.42, -.66), backZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .12, -.78, -.32), armZone);
        combDir = mix(combDir, vec3(sign(restP.x) * .22, -.45, -.58), cheekZone);
        vec3 comb = normalize(objectNormal + combDir * vT + lag * vT * vT);
        transformed += comb * L * vT;
      `,
      fpars: pars + 'varying float vT;',
      frag: {
        map_fragment: `
          if (vFur < .04 || vPart > .5) discard;
          // Organic macro clumping offset in 3D rest space
          vec3 r = vRest;
          vec3 clump = vec3(vn(r * 13.), vn(r * 13. + 7.1), vn(r * 13. + 19.3)) - .5;
          r += clump * .048 * vT;

          // Seamless smooth triplanar strand evaluation (eliminates 45-deg axis-switch seams!)
          vec3 bw = pow(max(abs(vRN), vec3(.001)), vec3(4.));
          bw /= (bw.x + bw.y + bw.z);
          vec2 sX = vec2(0.), sY = vec2(0.), sZ = vec2(0.);
          float headZone = smoothstep(1.45, 1.72, vRest.y) * smoothstep(.42, .68, vRest.z);
          float freq = mix(240., 330., headZone);
          if (bw.x > .05) sX = strandCell(r.zy, freq, 3.1);
          if (bw.y > .05) sY = strandCell(r.xz, freq, 11.7);
          if (bw.z > .05) sZ = strandCell(r.xy, freq, 23.9);
          float dist = sX.x * bw.x + sY.x * bw.y + sZ.x * bw.z;
          float rn = sX.y * bw.x + sY.y * bw.y + sZ.y * bw.z;

          float macroN = vn(vRest * 16.);
          float ln = (.30 + .70 * rn) * (.68 + .54 * macroN);
          float rad = mix(.48, .38, headZone) * (1. - pow(clamp(vT / max(ln, .05), 0., 1.), 1.50));
          if (vT > ln || dist > rad + .038) discard;

          // Rich obsidian-charcoal coat with subtle dark-umber depth + luminous slate silverback saddle
          float n = vn(vRest * 8.5);
          vec3 blk = mix(vec3(.011, .010, .010), vec3(.039, .033, .030), rn * .58 + n * .42);
          vec3 sil = mix(vec3(.135, .140, .150), vec3(.385, .392, .405), rn * .62 + n * .38);
          float s = smoothstep(.22, .76, vSil + (rn - .5) * .36 + (n - .5) * .26);
          vec3 c = mix(blk, sil, s);

          // Volumetric root-to-tip AO + brighter guard-hair tips
          float ao = mix(.22, 1.15, pow(vT, .78));
          c *= ao;

          // Wet mud splash on lower legs
          float md = mud * smoothstep(.75, .14, vRest.y) * smoothstep(.34, .62, vn(vRest * 11.));
          c = mix(c, vec3(.065, .040, .022) * (.5 + .7 * rn), md * .82);

          diffuseColor.rgb = mix(c, vec3(.8, .08, .03), flash * .3);
        `,
        emissivemap_fragment: `
          // Grazing rim / anisotropic sheen in emissivemap_fragment (where normal & vViewPosition are both valid)
          float ndotv = abs(dot(normalize(normal), normalize(vViewPosition)));
          float rim = pow(clamp(1. - ndotv, 0., 1.), 2.7) * vT;
          float sRim = smoothstep(.22, .76, vSil);
          totalEmissiveRadiance += mix(vec3(.048, .046, .042), vec3(.14, .15, .17), sRim) * rim * .55;
        `,
        roughnessmap_fragment: 'float roughnessFactor = mix(.78, .56, vT);',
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
  // once per frame: upload bones and let the fur react to movement, damage and mood
  follow(g, mud, dt) { this.bones.flush(); const U = this.u, c = (x, l) => Math.max(-l, Math.min(l, x)); U.flash.value = g.hurt * .5; U.mud.value = mud; U.lag.value.set(c(-g.vx * .07, .7), c(-g.vy * .05, .5), c(-g.vz * .07, .7)); const r = g.act === 'roar' ? 1 : g.hp < 30 ? .5 : 0; U.rage.value += (r - U.rage.value) * (1 - Math.exp(-5 * dt)); }
}
