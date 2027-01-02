// The street's cross traffic (STREET.traffic, src/sim/street.js drive()): cars driving across the avenue at the cross streets.
// Drawn with the art team's vehicle kit (streetprops.js makeVehicleGeos), in sim coordinates: a car at street Z is at z = Z - off.
// The view only reads M.street.traffic: spinning wheels, glowing headlights & road-glow cones, red brake lights,
// nose dip when braking, jolt on impact, and amber hazard flash when Harambe is on the roof.
import * as THREE from 'three';
import { STREET as S } from '../sim/rules.js?v=fa1484d';
import { makeVehicleGeos, CAR_PALETTE, TAXI_COLOR, mergeColoredGeos } from './streetprops.js?v=fa1484d';
const { PI, sin, min, max, exp } = Math, CAP = 40;

function makeHeadlightGlowGeo(headPts) {
  const parts = [];
  for (const [x, y, z] of headPts) {
    const lens = new THREE.BoxGeometry(0.30, 0.16, 0.08).translate(x, y, z);
    const cone = new THREE.CylinderGeometry(0.18, 0.95, 2.8, 8, 1, true)
      .rotateX(-PI / 2)
      .scale(1, 0.30, 1)
      .translate(x, max(0.16, y - 0.16), z + 1.42);
    parts.push(lens, cone);
  }
  return mergeColoredGeos(parts);
}

function makeBrakeGlowGeo(tailPts) {
  const parts = tailPts.map(([x, y, z]) => new THREE.BoxGeometry(0.34, 0.18, 0.09).translate(x, y, z));
  return mergeColoredGeos(parts);
}

export function buildTraffic() {
  const group = new THREE.Group();
  const obj = new THREE.Object3D();
  const wLocal = new THREE.Object3D();
  const wMat = new THREE.Matrix4();
  const col = new THREE.Color();
  const sets = {};
  const look = new Map();
  group.name = 'traffic';
  obj.rotation.order = 'YXZ';

  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff5d4, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0xff2218 });

  let wheelGeo = null;
  for (const [kind] of S.cars) {
    const geos = makeVehicleGeos(kind);
    if (!wheelGeo) wheelGeo = geos.wheelGeo;
    const body = new THREE.InstancedMesh(geos.body, bodyMat, CAP);
    const trim = new THREE.InstancedMesh(geos.trimNoWheels, trimMat, CAP);
    const head = new THREE.InstancedMesh(makeHeadlightGlowGeo(geos.lights.head), headMat, CAP);
    const brake = new THREE.InstancedMesh(makeBrakeGlowGeo(geos.lights.tail), brakeMat, CAP);
    body.castShadow = body.receiveShadow = true;
    trim.castShadow = trim.receiveShadow = true;
    for (const m of [body, trim, head, brake]) {
      m.count = 0;
      m.frustumCulled = false;
      group.add(m);
    }
    sets[kind] = { body, trim, head, brake, wheelPos: geos.wheelPos, n: 0, hn: 0, bn: 0 };
  }

  // One shared InstancedMesh for all spinning wheels across all crossing cars
  const wheels = new THREE.InstancedMesh(wheelGeo, trimMat, CAP * 4);
  wheels.castShadow = wheels.receiveShadow = true;
  wheels.count = 0;
  wheels.frustumCulled = false;
  group.add(wheels);

  const mine = c => {
    let s = look.get(c.id);
    if (!s) { s = { dip: 0, jolt: 0, struck: false, n: 0, t: 0, wheelA: 0 }; look.set(c.id, s); }
    return s;
  };

  return {
    group,
    sync(st, dt, skip) {
      for (const k in sets) { sets[k].n = sets[k].hn = sets[k].bn = 0; }
      let wn = 0;
      const seen = new Set(), yaw = S.traffic.dir * PI / 2;
      for (const c of st?.traffic || []) {
        const s = sets[c.kind] || sets.car;
        if (s.n >= CAP || skip?.(c)) continue;
        const L = mine(c);
        seen.add(c.id);
        L.t += dt;
        const wr = s.wheelPos[0]?.[3] || 0.32;
        L.wheelA += (c.v / wr) * dt;
        if (c.struck && !L.struck || c.hits.size > L.n) L.jolt = 1;
        L.struck = c.struck;
        L.n = c.hits.size;
        L.dip += ((c.brake && c.v > 0.3 ? 1 : 0) - L.dip) * (1 - exp(-dt * 8));
        L.jolt = max(0, L.jolt - dt * 2.5);

        obj.position.set(c.x, 0, c.Z - st.off);
        obj.rotation.set(0.035 * L.dip + sin(L.t * 40) * 0.02 * L.jolt, yaw, sin(L.t * 31) * 0.03 * L.jolt);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();

        const i = s.n++;
        s.body.setMatrixAt(i, obj.matrix);
        s.trim.setMatrixAt(i, obj.matrix);
        const base = c.kind === 'taxi' ? TAXI_COLOR : CAR_PALETTE[c.tint % CAR_PALETTE.length];
        const blink = c.roof && ((L.t * 8) | 0) % 2 === 0;
        s.body.setColorAt(i, col.setHex(blink ? 0xffae34 : base));

        // 4 spinning wheels placed relative to car transform (positive X rotation rolls forward along +Z)
        for (const [wx, wy, wz, r] of s.wheelPos) {
          if (wn >= CAP * 4) break;
          wLocal.position.set(wx, wy, wz);
          wLocal.rotation.set(L.wheelA, 0, 0);
          wLocal.scale.setScalar(r / 0.32);
          wLocal.updateMatrix();
          wMat.multiplyMatrices(obj.matrix, wLocal.matrix);
          wheels.setMatrixAt(wn++, wMat);
        }

        // Headlights & low road glow cones on every non-wrecked crossing car
        if (!c.wrecked && s.hn < CAP) {
          s.head.setMatrixAt(s.hn++, obj.matrix);
        }
        // Bright red brake lights when braking
        if (c.brake > 0 && !c.wrecked && s.bn < CAP) {
          s.brake.setMatrixAt(s.bn++, obj.matrix);
        }
      }
      for (const k in sets) {
        const s = sets[k];
        s.body.count = s.trim.count = s.n;
        s.head.count = s.hn;
        s.brake.count = s.bn;
        s.body.instanceMatrix.needsUpdate = s.trim.instanceMatrix.needsUpdate = true;
        s.head.instanceMatrix.needsUpdate = s.brake.instanceMatrix.needsUpdate = true;
        if (s.body.instanceColor) s.body.instanceColor.needsUpdate = true;
      }
      wheels.count = wn;
      wheels.instanceMatrix.needsUpdate = true;
      for (const id of look.keys()) if (!seen.has(id)) look.delete(id);
    },
    clear() {
      look.clear();
      for (const k in sets) {
        const s = sets[k];
        s.body.count = s.trim.count = s.head.count = s.brake.count = 0;
      }
      wheels.count = 0;
    },
  };
}
