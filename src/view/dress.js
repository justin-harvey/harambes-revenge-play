// What each man wears. Purely cosmetic: art may change anything here without touching the fight.
import { vrnd as rnd, vpick as pick } from '../sim/math.js?v=db918de';
export const ROLE_CODE = { captain: 1, brawler: 2, flanker: 3, climber: 4, heckler: 5, coward: 6 };
const ROLE_SHIRTS = {
  captain: [[.62,.05,.05],[.48,.04,.07],[.68,.08,.04]],
  brawler: [[.28,.04,.05],[.06,.09,.18],[.08,.09,.10],[.12,.16,.07],[.22,.11,.06]],
  flanker: [[.045,.055,.065],[.04,.13,.15],[.06,.09,.12],[.035,.04,.05]],
  climber: [[.05,.28,.58],[.06,.42,.44],[.72,.24,.04],[.09,.38,.52]],
  heckler: [[.82,.64,.04],[.68,.08,.42],[.82,.26,.14],[.08,.62,.58]],
  coward:  [[.66,.63,.56],[.58,.58,.54],[.62,.56,.46],[.48,.50,.52]],
};
const SHIRTS = [[.52,.055,.055],[.045,.15,.38],[.055,.26,.12],[.68,.64,.57],[.72,.44,.07],[.055,.055,.065],[.08,.31,.33],[.38,.09,.25],[.58,.22,.075],[.22,.25,.29],[.44,.36,.25],[.12,.30,.52]];
const ROLE_PANTS = {
  captain: [[.055,.055,.075],[.08,.075,.09]],
  flanker: [[.04,.045,.055],[.05,.07,.085]],
  climber: [[.22,.19,.12],[.14,.16,.11]],
  coward:  [[.28,.24,.17],[.24,.23,.21]],
};
const PANTS = [[.055,.085,.16],[.09,.12,.19],[.045,.045,.05],[.24,.19,.12],[.14,.15,.105],[.18,.18,.195]];
const HAIR = [[.018,.014,.012],[.042,.024,.014],[.085,.046,.024],[.24,.15,.072],[.18,.175,.168],[.13,.042,.018]];
const STRIPED = new Set([2, 4]), DARK_HAIR = new Set([1, 2, 4, 6, 9]); // variant numbers, see tools/build_men.py

// Distinct NYC civilian street-wear palettes so pavement pedestrians never blend in with the 100 fight men
const PED_TOPS = [
  [.68, .54, .34], // camel trenchcoat
  [.84, .82, .76], // cream/ivory puffer
  [.32, .56, .78], // sky blue jacket
  [.44, .58, .42], // sage green coat
  [.82, .62, .14], // mustard parka
  [.72, .34, .22], // terracotta jacket
  [.46, .20, .30], // plum/burgundy coat
  [.36, .42, .48], // slate blazer
  [.82, .42, .38], // coral knit
  [.58, .48, .68], // dusty lavender
  [.24, .56, .52], // seafoam mac
  [.74, .68, .56], // oat cardigan
];
const PED_BOTTOMS = [
  [.14, .24, .42], // indigo denim
  [.28, .42, .58], // light-wash denim
  [.54, .48, .36], // khaki chinos
  [.20, .21, .23], // charcoal slacks
  [.42, .38, .32], // stone trousers
];

// Deterministic FNV-1a hash so named rivals wear the exact same outfit every match
function nameHash(s) {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function seededPick(arr, h, shift = 0) {
  return arr[((h >>> shift) + h * 7) % arr.length];
}

// Role-readable wardrobes (purely read-only on m.mind.role & m.rival); shader adds gold stripes/harness/armbands.
export function dress(mesh, men) {
  for (const m of men) {
    const v = m.variant, suit = v === 5, ron = v === 3, role = m.mind?.role || '';
    const rc = ROLE_CODE[role] || 0;
    const isRival = !!m.rival;
    const h = isRival ? nameHash(m.name) : 0;
    const shirtList = ROLE_SHIRTS[role] || SHIRTS;
    const pantsList = ROLE_PANTS[role] || PANTS;
    const hairList = suit ? [HAIR[4], HAIR[1], HAIR[2]] : DARK_HAIR.has(v) ? [HAIR[0], HAIR[1], HAIR[4]] : HAIR;

    const shirt = isRival ? seededPick(shirtList, h, 0) : pick(shirtList);
    const stripedFlag = isRival ? (((h >>> 3) & 1023) / 1023 < 0.65 ? 1 : 0) : (rnd() < 0.65 ? 1 : 0);
    const amt = role === 'captain' ? (v === 6 ? .55 : ron ? .85 : .92)
      : suit ? .88
      : v === 6 ? (role === 'climber' ? .45 : 0)
      : ron ? (role === 'heckler' || role === 'climber' ? .72 : .42)
      : STRIPED.has(v) ? (role ? .68 : .32 * stripedFlag)
      : .92;
    const hair = isRival ? seededPick(hairList, h, 5) : pick(hairList);
    const pants = suit && role !== 'captain' && role !== 'climber'
      ? shirt.map(x => x * .92)
      : (isRival ? seededPick(pantsList, h, 9) : pick(pantsList));
    const skin = isRival ? 0.88 + (((h >>> 13) & 255) / 255) * 0.18 : rnd(.88, 1.06);
    const flags = (isRival ? 1 : 0) | 2;
    mesh.setLook(m.i, { shirt, amt, hair, skin, pants, dirt: rnd(.04), role: rc, morale: m.mind?.morale ?? .6, flags });
  }
}

export function dressPedestrians(mesh, list) {
  for (const p of list) {
    const v = p.variant, suit = v === 5, ron = v === 3;
    const shirt = pick(PED_TOPS);
    const amt = suit ? 0.90 : v === 6 ? 0.82 : ron ? 0.86 : 0.94;
    const hair = suit ? pick([HAIR[4], HAIR[1], HAIR[2]]) : DARK_HAIR.has(v) ? pick([HAIR[0], HAIR[1], HAIR[4]]) : pick(HAIR);
    const pants = pick(PED_BOTTOMS);
    mesh.setLook(p.i, { shirt, amt, hair, skin: rnd(.88, 1.06), pants, dirt: 0, role: 0, morale: .6, flags: 2 });
  }
}

export const muddy = (mesh, m, d) => mesh.setDirt(m.i, Math.min(1, mesh.look[m.i*16+11] + d));
