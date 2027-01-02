// Reusable GPU-skinned renderer for native-skeleton GaT-prep animal packs (assets/dinos.*, whales.*, birds.*).
// Unlike rig.js (fixed 18 bones), each animal keeps its own bone count, parent hierarchy, and rest joints.
// Format: assets/<name>.json has { native: true, animals: [{ name, kind, nv, bones, parents, joints, ... }] }.
// Skinning matrices are 3x4 row-major rest-pose-to-world matrices stored in a Float DataTexture (width = nb * 3).
import * as THREE from 'three';

export async function loadNativeAnimalPack(url) {
  const [info, buf] = await Promise.all([
    fetch(url + '.json').then(r => { if (!r.ok) throw new Error(url + '.json'); return r.json(); }),
    fetch(url + '.bin').then(r => { if (!r.ok) throw new Error(url + '.bin'); return r.arrayBuffer(); }),
  ]);
  if (!info.native || !Array.isArray(info.animals)) throw new Error(`${url}: not a native animal pack`);
  return { info, buf };
}

// Hierarchical forward kinematics helper: turns per-bone local Euler rotations [rx, ry, rz] (YXZ),
// optional per-bone uniform/vec3 scales, and a root world position/yaw into 3x4 rest-to-world bone matrices.
const _m4 = new THREE.Matrix4();
const _world = [];
const _local = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _tInv = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _rootM = new THREE.Matrix4();

export function computeBoneMatrices(animal, { rots = null, scales = null, pos = [0, 0, 0], yaw = 0, pitch = 0, roll = 0, scale = 1 } = {}, out) {
  const nb = animal.bones.length;
  const parents = animal.parents;
  const joints = animal.joints;
  while (_world.length < nb) _world.push(new THREE.Matrix4());

  _e.set(pitch, yaw, roll, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(pos[0], pos[1], pos[2]);
  _s.set(scale, scale, scale);
  _rootM.compose(_p, _q, _s);

  for (let i = 0; i < nb; i++) {
    const j = joints[i];
    const r = rots?.[i];
    const sc = scales?.[i];
    _e.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0, 'YXZ');
    _q.setFromEuler(_e);
    if (Array.isArray(sc)) _s.set(sc[0], sc[1], sc[2]);
    else if (typeof sc === 'number') _s.set(sc, sc, sc);
    else _s.set(1, 1, 1);

    // Local rotation/scale around this bone's rest joint position
    _t.makeTranslation(j[0], j[1], j[2]);
    _tInv.makeTranslation(-j[0], -j[1], -j[2]);
    _local.compose(new THREE.Vector3(0, 0, 0), _q, _s);
    _m4.copy(_t).multiply(_local).multiply(_tInv);

    const pi = parents[i];
    if (pi < 0) {
      _world[i].copy(_rootM).multiply(_m4);
    } else {
      _world[i].copy(_world[pi]).multiply(_m4);
    }

    // Write 3x4 row-major matrix directly for GPU skinning texture
    const e = _world[i].elements; // column-major
    const o = i * 12;
    out[o] = e[0]; out[o + 1] = e[4]; out[o + 2] = e[8]; out[o + 3] = e[12];
    out[o + 4] = e[1]; out[o + 5] = e[5]; out[o + 6] = e[9]; out[o + 7] = e[13];
    out[o + 8] = e[2]; out[o + 9] = e[6]; out[o + 10] = e[10]; out[o + 11] = e[14];
  }
  return out;
}

export class NativeAnimalMesh {
  constructor(pack, animalIndexOrName, { lod = 0, castShadow = true, receiveShadow = true } = {}) {
    const animal = typeof animalIndexOrName === 'string'
      ? pack.info.animals.find(a => a.name === animalIndexOrName)
      : pack.info.animals[animalIndexOrName];
    if (!animal) throw new Error(`Animal not found: ${animalIndexOrName}`);
    this.animal = animal;
    this.nb = animal.bones.length;
    this.boneData = new Float32Array(this.nb * 12);
    this.boneTex = new THREE.DataTexture(this.boneData, this.nb * 3, 1, THREE.RGBAFormat, THREE.FloatType);
    this.boneTex.minFilter = this.boneTex.magFilter = THREE.NearestFilter;
    this.boneTex.needsUpdate = true;

    const { buf } = pack;
    const posBuf = new THREE.InterleavedBuffer(new Uint16Array(buf, animal.pos, animal.nv * 4), 4);
    const l = animal.lods[Math.min(lod, animal.lods.length - 1)];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(posBuf, 3, 0, true));
    geo.setAttribute('part', new THREE.InterleavedBufferAttribute(posBuf, 1, 3, false));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, animal.nor, animal.nv * 4), 4, true));
    geo.setAttribute('col', new THREE.BufferAttribute(new Uint8Array(buf, animal.col, animal.nv * 4), 4, true));
    geo.setAttribute('bIdx', new THREE.BufferAttribute(new Uint8Array(buf, animal.bone, animal.nv * 4), 4, false));
    geo.setAttribute('bWgt', new THREE.BufferAttribute(new Uint8Array(buf, animal.weight, animal.nv * 4), 4, true));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.o, l.n), 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (animal.min[1] + animal.max[1]) * 0.5, 0), Math.max(animal.height, animal.length, animal.width) * 2.5);

    const pMin = new THREE.Vector3(...animal.min);
    const pRange = new THREE.Vector3(...animal.max).sub(pMin);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.0 });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, {
        boneTex: { value: this.boneTex },
        pMin: { value: pMin },
        pRange: { value: pRange },
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float part; attribute vec4 col, bIdx, bWgt;
          uniform highp sampler2D boneTex; uniform vec3 pMin, pRange;
          varying vec4 vCol; varying float vPart;
          mat3x4 _abone(float b) { int x = int(b + 0.5) * 3; return mat3x4(texelFetch(boneTex, ivec2(x, 0), 0), texelFetch(boneTex, ivec2(x + 1, 0), 0), texelFetch(boneTex, ivec2(x + 2, 0), 0)); }
          mat3x4 _askin() { return _abone(bIdx.x)*bWgt.x + _abone(bIdx.y)*bWgt.y + _abone(bIdx.z)*bWgt.z + _abone(bIdx.w)*bWgt.w; }`)
        .replace('#include <beginnormal_vertex>', `
          vec3 restP = position * pRange + pMin;
          mat3x4 SM = _askin();
          vec3 objectNormal = normalize(normal * mat3(SM[0].xyz, SM[1].xyz, SM[2].xyz));`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec4(restP, 1.0) * SM;
          vCol = col; vPart = part;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vCol; varying float vPart;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= pow(vCol.rgb, vec3(2.2));')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPart > 0.5 ? 0.12 : mix(0.86, 0.28, vCol.a);');
    };
    mat.customProgramCacheKey = () => 'native-animal-v1';

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = receiveShadow;
    this.mesh.frustumCulled = false;

    // Default to rest pose
    this.pose({});
  }

  pose(opts = {}) {
    computeBoneMatrices(this.animal, opts, this.boneData);
    this.boneTex.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.boneTex.dispose();
  }
}
