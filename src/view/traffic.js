// The street's cross traffic (STREET.traffic, src/sim/street.js drive()): cars driving across the avenue at the cross streets.
// Drawn with the art team's vehicle kit (streetprops.js makeVehicleGeos), in sim coordinates: a car at street Z is at z = Z - off.
// The view only reads M.street.traffic: a nose dip when a car brakes, a jolt when it hits something, hazards when he is on its roof.
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=b422ca1';
import { makeVehicleGeos, CAR_PALETTE, TAXI_COLOR } from './streetprops.js?v=b422ca1';
const { PI, sin, min, max, exp } = Math, CAP = 40;

export function buildTraffic() {
  const group = new THREE.Group(), obj = new THREE.Object3D(), col = new THREE.Color(), sets = {}, look = new Map(); group.name = 'traffic';
  obj.rotation.order = 'YXZ';
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .25 }), trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .2 });
  for (const [kind] of S.cars) { const geos = makeVehicleGeos(kind), body = new THREE.InstancedMesh(geos.body, bodyMat, CAP), trim = new THREE.InstancedMesh(geos.trim, trimMat, CAP);
    for (const m of [body, trim]) { m.castShadow = m.receiveShadow = true; m.count = 0; m.frustumCulled = false; group.add(m); } sets[kind] = { body, trim, n: 0 }; }
  // a little state of our own per car (by id): the dip and the jolt ease in and out
  const mine = c => { let s = look.get(c.id); if (!s) { s = { dip: 0, jolt: 0, struck: false, n: 0, t: 0 }; look.set(c.id, s); } return s; };
  return {
    group,
    sync(st, dt, skip) {   // skip(car): drawn elsewhere (a smashed car is drawn by wrecks.js)
      for (const k in sets) sets[k].n = 0; const seen = new Set(), yaw = S.traffic.dir * PI / 2;
      for (const c of st?.traffic || []) { const s = sets[c.kind] || sets.car; if (s.n >= CAP || skip?.(c)) continue; const L = mine(c); seen.add(c.id); L.t += dt;
        if (c.struck && !L.struck || c.hits.size > L.n) L.jolt = 1; L.struck = c.struck; L.n = c.hits.size;
        L.dip += ((c.brake && c.v > .3 ? 1 : 0) - L.dip) * (1 - exp(-dt * 8)); L.jolt = max(0, L.jolt - dt * 2.5);
        obj.position.set(c.x, 0, c.Z - st.off); obj.rotation.set(.035 * L.dip + sin(L.t * 40) * .02 * L.jolt, yaw, sin(L.t * 31) * .03 * L.jolt); obj.updateMatrix();
        const i = s.n++; s.body.setMatrixAt(i, obj.matrix); s.trim.setMatrixAt(i, obj.matrix);
        const base = c.kind === 'taxi' ? TAXI_COLOR : CAR_PALETTE[c.tint % CAR_PALETTE.length], blink = c.roof && ((L.t * 8) | 0) % 2 === 0;
        s.body.setColorAt(i, col.setHex(blink ? 0xffae34 : base)); }
      for (const k in sets) { const s = sets[k]; s.body.count = s.trim.count = s.n; s.body.instanceMatrix.needsUpdate = s.trim.instanceMatrix.needsUpdate = true; if (s.body.instanceColor) s.body.instanceColor.needsUpdate = true; }
      for (const id of look.keys()) if (!seen.has(id)) look.delete(id);
    },
    clear() { look.clear(); for (const k in sets) sets[k].body.count = sets[k].trim.count = 0; },
  };
}
