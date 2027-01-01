// Gorilla surface: skin/eyes/teeth base pass + instanced shells for fur.
import * as THREE from 'three';
import { BoneTexture, makeGeometries, patch, depthMaterial } from './rig.js';
const NOISE = `
  float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
  float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
export class GorillaMesh {
  constructor(pack, shells = 20) {
    const m = pack.info.men[0]; this.rest = m.joints; this.bones = new BoneTexture(1); this.group = new THREE.Group();
    const [g0, g1] = makeGeometries(pack, m, 1); g0.instanceCount = 1;
    this.u = { lag: { value: new THREE.Vector3() }, flash: { value: 0 }, mud: { value: 0 }, rage: { value: 0 } };
    const common = { vpars: 'varying float vFur, vSil, vPart; varying vec3 vRest, vRN;', vert: 'vFur = uv.x; vSil = uv.y; vPart = part; vRest = restP; vRN = normal;' };
    const pars = NOISE + 'varying float vFur, vSil, vPart; varying vec3 vRest, vRN; uniform float flash, mud, rage; float gR;';
    const base = patch(new THREE.MeshStandardMaterial({ roughness: .6 }), g0.userData, this.bones, this.u, { key: 'gorbase', ...common, fpars: pars, frag: {
      map_fragment: `int part = int(vPart + .5); float w = vn(vRest*vec3(130.,210.,130.)), w2 = vn(vRest*26.); vec3 c; 
        if (part == 0) { c = mix(vec3(.030,.026,.025), vec3(.062,.053,.050), w*.6 + w2*.5); c = mix(c, vec3(.012,.011,.011), smoothstep(.05,.5,vFur)); c = mix(c, vec3(.12,.12,.12), vSil*smoothstep(.1,.5,vFur)*.6); gR = mix(.58, .9, smoothstep(.05,.4,vFur)) + (w-.5)*.25; }
        else if (part == 2) { c = mix(vec3(.20,.035,.035), vec3(.34,.08,.075), w); gR = .28; } else if (part == 3) { float d = length(vRest.xy*vec2(1.)-vec2(sign(vRest.x)*.0505,1.700)); c = mix(vec3(.008), mix(vec3(.13,.055,.02), vec3(.035,.02,.012), smoothstep(.006,.011,d)), smoothstep(.0035,.0045,d)); c += rage*vec3(.5,.03,0.)*smoothstep(.0035,.0045,d)*(1.-smoothstep(.009,.012,d)); gR = .06; }
        else if (part == 4) { c = mix(vec3(.62,.53,.36), vec3(.80,.75,.62), smoothstep(0.,.03,abs(vRest.y-1.553))); gR = .25; } else { c = vec3(.40,.10,.11); gR = .35; }
        diffuseColor.rgb = mix(c, vec3(.8,.08,.03), flash*.35);`,
      normal_fragment_maps: `if (int(vPart+.5) == 0) { float k = (1.-smoothstep(.05,.4,vFur)); vec3 q = vRest*vec3(150.,260.,150.); float e=.35; float n0 = vn(q); normal = normalize(normal + k*.22*(vec3(vn(q+vec3(e,0,0)), vn(q+vec3(0,e,0)), vn(q+vec3(0,0,e)))-n0)/e); }`,
      roughnessmap_fragment: 'float roughnessFactor = gR;' } });
    const me = new THREE.Mesh(g0, base); me.castShadow = me.receiveShadow = true; me.customDepthMaterial = depthMaterial(g0.userData, this.bones); me.frustumCulled = false; this.group.add(me);
    // shells: gl_InstanceID is the shell index (iId stays 0 = bone row 0)
    const gs = g0.clone(); gs.userData = g0.userData; gs.boundingSphere = g0.boundingSphere; gs.setAttribute('iId', new THREE.InstancedBufferAttribute(new Float32Array(32), 1)); gs.instanceCount = shells;
    this.shellGeo = gs; this.u.nShell = { value: shells };
    const fur = patch(new THREE.MeshStandardMaterial({ roughness: .78, side: THREE.DoubleSide }), g0.userData, this.bones, this.u, { key: 'gorfur', vpars: common.vpars + 'varying float vT; uniform float nShell; uniform vec3 lag;', vert: common.vert + `
        vT = (float(gl_InstanceID) + 1.) / nShell; float L = .060 * vFur * (1. + .5*vSil); if (part > .5) L = 0.;
        vec3 comb = normalize(objectNormal + vec3(0.,-.75,0.)*vT + lag*vT*vT); transformed += comb * L * vT;`,
      fpars: pars + 'varying float vT;', frag: {
      map_fragment: `if (vFur < .05 || vPart > .5) discard;
        vec3 a = abs(vRN); vec2 p; vec3 r = vRest; r += (vec3(vn(r*14.), vn(r*14.+7.), vn(r*14.+19.))-.5)*.05*vT;   // clumps
        p = a.x > a.y && a.x > a.z ? r.zy : a.y > a.z ? r.xz : r.xy; 
        vec2 g = p*vec2(230.,175.), ci = floor(g), cf = fract(g)-.5; float rn = h31(vec3(ci, 3.)), ln = .35 + .65*rn; ln *= .72 + .5*vn(vRest*20.);
        vec2 jit = vec2(h31(vec3(ci,7.)), h31(vec3(ci,9.)))*.5-.25; float rad = .62*(1.-pow(vT/ln, 1.6));
        if (vT > ln || length(cf-jit) > rad + .05) discard;
        float n = vn(vRest*9.); vec3 blk = mix(vec3(.016,.014,.014), vec3(.050,.043,.040), rn*.6+n*.4), sil = mix(vec3(.15,.15,.155), vec3(.40,.395,.39), rn*.65+n*.35);
        float s = smoothstep(.25,.75, vSil + (rn-.5)*.45 + (n-.5)*.3); vec3 c = mix(blk, sil, s); c *= .28 + .95*vT; 
        float md = mud*smoothstep(.75,.15,vRest.y)*smoothstep(.35,.6,vn(vRest*11.)); c = mix(c, vec3(.07,.043,.025)*(.5+rn), md*.8);
        diffuseColor.rgb = mix(c, vec3(.8,.08,.03), flash*.3);`,
      roughnessmap_fragment: 'float roughnessFactor = .74;' } });
    const sm = new THREE.Mesh(gs, fur); sm.receiveShadow = true; sm.frustumCulled = false; this.group.add(sm); this.shell = sm;
  }
  // once per frame: upload bones and let the fur react to movement, damage and mood
  follow(g, mud, dt) { this.bones.flush(); const U = this.u, c = (x, l) => Math.max(-l, Math.min(l, x)); U.flash.value = g.hurt * .5; U.mud.value = mud; U.lag.value.set(c(-g.vx * .07, .7), c(-g.vy * .05, .5), c(-g.vz * .07, .7)); const r = g.act === 'roar' ? 1 : g.hp < 30 ? .5 : 0; U.rage.value += (r - U.rage.value) * (1 - Math.exp(-5 * dt)); }
  setShells(n) { this.shellGeo.instanceCount = n; this.u.nShell.value = n; }
}
