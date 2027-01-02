// The museum basement's dinosaurs: one skinned mesh per beast in the pit (the art team's native skins, assets/dinos.*, drawn with
// animalmesh.js). The sim poses every bone (src/sim/beast.js W: rest pose to world, the same as computeBoneMatrices), so this only
// copies the matrices in. Also the brachiosaurus's shadow where its head is about to come down, and a dust puff under big feet.
import * as THREE from 'three';
import { NativeAnimalMesh } from './animalmesh.js?v=8759b28';
import { PIT } from '../sim/rules.js?v=8759b28';
const { min, max } = Math;

export function buildBeasts(pack) {
  const group = new THREE.Group(); group.visible = false; const meshes = PIT.beasts.map(([k]) => { const m = new NativeAnimalMesh(pack, k, { lod: 0 }); group.add(m.mesh); return m; });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
  shadow.position.y = .02; shadow.renderOrder = 2; group.add(shadow);
  return { group, meshes, animals: pack.info.animals,
    show(on) { group.visible = on; },
    // every frame: the beasts' bones, and the shadow of a head on its way down
    sync(pit, dt) { if (!pit) return; pit.beasts.forEach((b, i) => { const m = meshes[i]; if (!m) return; m.boneData.set(b.W); m.boneTex.needsUpdate = true; });
      const n = pit.neck, on = n && (n.st === 'look' || n.st === 'dip'), k = on ? (n.st === 'dip' ? 1 : min(1, 1 - n.T / max(.01, n.K.look))) : 0, s = shadow.material;
      s.opacity += ((on ? .25 + .35 * k : 0) - s.opacity) * min(1, dt * 8); if (on) { shadow.position.x = n.tx; shadow.position.z = n.tz; shadow.scale.setScalar(n.K.bonk * (1.4 - .5 * k)); } },
  };
}
