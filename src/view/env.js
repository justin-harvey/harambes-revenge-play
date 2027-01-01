import * as THREE from 'three';
export async function loadEnv(renderer) {
  const b = await fetch('./assets/env.bin').then(r => r.arrayBuffer()); const t = new THREE.DataTexture(new Uint16Array(b), 128, 64, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  const p = new THREE.PMREMGenerator(renderer), e = p.fromEquirectangular(t).texture; p.dispose(); return e;
}
