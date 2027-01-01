// What each man wears. Purely cosmetic: art may change anything here without touching the fight.
import { vrnd as rnd, vpick as pick } from '../sim/math.js';
const SHIRTS = [[.55,.05,.05],[.04,.16,.42],[.05,.30,.13],[.75,.72,.66],[.80,.52,.08],[.05,.05,.06],[.10,.36,.38],[.42,.10,.30],[.65,.25,.08],[.25,.28,.32],[.50,.42,.30],[.13,.35,.62]];
const PANTS = [[.06,.09,.17],[.10,.13,.20],[.05,.05,.055],[.28,.22,.14],[.16,.17,.12],[.20,.20,.21]], HAIR = [[.02,.016,.014],[.05,.028,.016],[.10,.055,.028],[.30,.19,.09],[.20,.19,.18],[.16,.05,.02]];
const PLAIN = new Set([2, 4, 5, 6]); // variants whose shirt texture should mostly show through
export function dress(mesh, men) { for (const m of men) { const p = PLAIN.has(m.variant); mesh.setLook(m.i, { shirt: pick(SHIRTS), amt: p ? (m.variant === 5 ? .35 : .3) * (rnd() < .6) : rnd() < .9 ? .92 : 0, hair: pick(HAIR), skin: rnd(.86, 1.08), pants: pick(PANTS), dirt: rnd(.05) }); } }
export const muddy = (mesh, m, d) => mesh.setDirt(m.i, Math.min(1, mesh.look[m.i*12+11] + d));
