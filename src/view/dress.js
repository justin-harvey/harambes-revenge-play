// What each man wears. Purely cosmetic: art may change anything here without touching the fight.
import { vrnd as rnd, vpick as pick } from '../sim/math.js';
const SHIRTS = [[.52,.055,.055],[.045,.15,.38],[.055,.26,.12],[.68,.64,.57],[.72,.44,.07],[.055,.055,.065],[.08,.31,.33],[.38,.09,.25],[.58,.22,.075],[.22,.25,.29],[.44,.36,.25],[.12,.30,.52]];
const LIGHT_SHIRTS = [[.72,.70,.64],[.74,.68,.46],[.56,.68,.76],[.62,.70,.56]];
const SUITS = [[.055,.058,.068],[.04,.065,.12],[.11,.105,.10],[.14,.095,.075],[.16,.05,.065],[.085,.095,.105]];
const PANTS = [[.055,.085,.16],[.09,.12,.19],[.045,.045,.05],[.24,.19,.12],[.14,.15,.105],[.18,.18,.195]], HAIR = [[.018,.014,.012],[.042,.024,.014],[.085,.046,.024],[.24,.15,.072],[.18,.175,.168],[.13,.042,.018]];
const STRIPED = new Set([2, 4]), DARK_HAIR = new Set([1, 2, 4, 6, 9]); // variant numbers, see tools/build_men.py
// Variant-aware tinting: Tyler (7) tints cleanly; Gary (5) wears classy suits; Big Ron (3) keeps light shirts for his dark slogan ink; overalls (6) keep their texture
export function dress(mesh, men) { for (const m of men) { const v = m.variant, suit = v === 5, ron = v === 3;
  const shirt = suit ? pick(SUITS) : ron ? pick(LIGHT_SHIRTS) : pick(SHIRTS);
  const amt = suit ? .88 : v === 6 ? 0 : ron ? (rnd() < .55 ? .82 : 0) : STRIPED.has(v) ? .32 * (rnd() < .65) : (rnd() < .88 ? .90 : 0);
  const hair = suit ? pick([HAIR[4], HAIR[1], HAIR[2]]) : DARK_HAIR.has(v) ? pick([HAIR[0], HAIR[1], HAIR[4]]) : pick(HAIR);
  mesh.setLook(m.i, { shirt, amt, hair, skin: rnd(.88, 1.06), pants: suit ? shirt.map(x => x * .95) : pick(PANTS), dirt: rnd(.05) }); } }
export const muddy = (mesh, m, d) => mesh.setDirt(m.i, Math.min(1, mesh.look[m.i*12+11] + d));
