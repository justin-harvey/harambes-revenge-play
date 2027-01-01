// Shared GPU skinning: every character's 18 bone matrices live in one row of a float texture,
// so any number of instances of a mesh is a single draw call.
import * as THREE from 'three';
import { NB } from '../sim/skeleton.js?v=314a2c5';

export async function loadPack(url, onBytes) {
  const [info, buf] = await Promise.all([fetch(url + '.json').then(r => r.json()), fetch(url + '.bin').then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); })]);
  onBytes?.(); return { info, buf };
}
export class BoneTexture {
  constructor(rows) { this.rows = rows; this.data = new Float32Array(NB * 3 * 4 * rows); this.tex = new THREE.DataTexture(this.data, NB * 3, rows, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true; }
  row(i) { return i * NB * 12; }
  flush() { this.tex.needsUpdate = true; }
}
// one InstancedBufferGeometry per LOD, sharing vertex buffers
export function makeGeometries({ buf }, m, maxInst) {
  const pos = new THREE.InterleavedBuffer(new Uint16Array(buf, m.pos, m.nv * 4), 4);
  const A = {
    position: new THREE.InterleavedBufferAttribute(pos, 3, 0, true), part: new THREE.InterleavedBufferAttribute(pos, 1, 3, false),
    normal: new THREE.BufferAttribute(new Int8Array(buf, m.nor, m.nv * 4), 4, true), uv: new THREE.BufferAttribute(new Uint16Array(buf, m.uv, m.nv * 2), 2, true),
    bIdx: new THREE.BufferAttribute(new Uint8Array(buf, m.bone, m.nv * 4), 4, false), bWgt: new THREE.BufferAttribute(new Uint8Array(buf, m.weight, m.nv * 4), 4, true) };
  return m.lods.map(l => {
    const g = new THREE.InstancedBufferGeometry(); for (const k in A) g.setAttribute(k, A[k]);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.o, l.n), 1));
    const id = new THREE.InstancedBufferAttribute(new Float32Array(maxInst), 1); id.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iId', id); g.instanceCount = 0;
    g.userData = { min: new THREE.Vector3(...m.min), range: new THREE.Vector3(...m.max).sub(new THREE.Vector3(...m.min)) };
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g;
  });
}
export const SKIN_PARS = /* glsl */`
  attribute float part; attribute vec4 bIdx, bWgt; attribute float iId;
  uniform highp sampler2D boneTex; uniform vec3 pMin, pRange;
  mat3x4 _bone(float b, int row) { int x = int(b + .5) * 3; return mat3x4(texelFetch(boneTex, ivec2(x, row), 0), texelFetch(boneTex, ivec2(x+1, row), 0), texelFetch(boneTex, ivec2(x+2, row), 0)); }
  mat3x4 skinM(int row) { return _bone(bIdx.x, row)*bWgt.x + _bone(bIdx.y, row)*bWgt.y + _bone(bIdx.z, row)*bWgt.z + _bone(bIdx.w, row)*bWgt.w; }`;
// Patch a stock three material: {pars, vert, fragPars, frag...} are optional extra hooks
export function patch(mat, geoData, bones, uniforms = {}, h = {}) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { boneTex: { value: bones.tex }, pMin: { value: geoData.min }, pRange: { value: geoData.range } }, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SKIN_PARS + (h.vpars || ''))
      .replace('#include <beginnormal_vertex>', `vec3 restP = position*pRange + pMin; mat3x4 SM = skinM(int(iId + .5)); vec3 objectNormal = normalize(normal * mat3(SM[0].xyz, SM[1].xyz, SM[2].xyz));`)
      .replace('#include <begin_vertex>', `${h.depth ? 'vec3 restP = position*pRange + pMin; mat3x4 SM = skinM(int(iId + .5)); vec3 objectNormal = vec3(0.,1.,0.);' : ''}
        vec3 transformed = vec4(restP, 1.) * SM; ${h.vert || ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (h.fpars || ''));
    for (const [k, v] of Object.entries(h.frag || {})) s.fragmentShader = s.fragmentShader.replace(`#include <${k}>`, v);
  };
  mat.customProgramCacheKey = () => h.key || 'rig'; return mat;
}
export function depthMaterial(geoData, bones, uniforms = {}, h = {}) { return patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), geoData, bones, uniforms, { key: h.key || 'rigdepth', depth: true, vpars: h.vpars, vert: h.vert }); }
