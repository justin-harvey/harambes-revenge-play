// How a hundred men think. Three layers, all deterministic given the seed:
//   1. Mind     one man: role, nerve, morale, what he can see, what he wants to do next, and WHY.
//   2. Mob      the group: which of the gorilla's tricks keep working on them, and the counter-plan.
//   3. Director fairness: how many may commit at once (the limits themselves are in rules.js).
// Nothing here moves anybody. It returns an intent; crowd.js carries it out.
// Every reason is written to follow a name: "Gary the DJ" + "remembered an appointment".
import { clamp, rnd, random, wrap } from './math.js';
import { MOVES, MEN, GORILLA, attackSlots, climberSlots } from './rules.js';
const { hypot, atan2, max, min, abs, cos, sqrt } = Math;

// share of the crowd, base nerve, and how much each role likes each idea
export const ROLES = {
  brawler: { share: .40, nerve: .60, charge: 1.15, flank: .90, climb: .6, taunt: .8 },
  flanker: { share: .20, nerve: .50, charge: .75, flank: 1.45, climb: .8, taunt: .6 },
  climber: { share: .16, nerve: .62, charge: .70, flank: .80, climb: 1.6, taunt: .7 },
  captain: { share: .05, nerve: .88, charge: .80, flank: .80, climb: .4, taunt: 1.2 },  // steadies the men near him, gives speeches
  heckler: { share: .11, nerve: .40, charge: .55, flank: .65, climb: .3, taunt: 2.4 },  // mostly here to shout
  coward:  { share: .08, nerve: .16, charge: .50, flank: .80, climb: .1, taunt: .4 },   // told his mates he would come
};
export function assignRoles(n) {
  const out = []; for (const [r, d] of Object.entries(ROLES)) for (let k = 0; k < Math.round(d.share * n); k++) out.push(r);
  while (out.length < n) out.push('brawler'); out.length = n;
  for (let i = n - 1; i > 0; i--) { const j = random() * (i + 1) | 0; [out[i], out[j]] = [out[j], out[i]]; } return out;
}

export class Mind {
  constructor(role) { this.role = role; this.R = ROLES[role]; this.nerve = clamp(this.R.nerve + rnd(-.14, .14), .05, 1); this.morale = clamp(this.nerve + .1, 0, 1); this.next = rnd(1.2); this.want = 'hold'; this.why = 'is sizing him up'; this.threat = null; this.threatT = 0; }
  // events push morale about; nerve decides how hard bad news lands
  shock(x) { this.morale = clamp(this.morale - x * (1.35 - this.nerve), 0, 1); }
  cheer(x) { this.morale = clamp(this.morale + x, 0, 1); }
  // then it drifts home. Home is higher when the gorilla looks beatable, and a captain nearby doubles the pace.
  // The last few men have nothing left to lose, so a match never ends in a chase.
  drift(dt, { left, hp, climbers, captain }) {
    const last = left <= MEN.lastStand, home = last ? .95 : clamp(this.nerve * .75 + .12 + (1 - hp) * .3 + climbers * .03, 0, 1);
    this.morale += (home - this.morale) * min(1, dt * (captain ? .36 : .18) * (last ? 5 : 1));
  }
}

// What one man perceives. off = his bearing from the gorilla's point of view: 0 is dead ahead, PI is behind.
export function perceive(m, g, left, climbers, captain) {
  const dx = m.x - g.x, dz = m.z - g.z, d = hypot(dx, dz) + 1e-4, off = abs(wrap(atan2(dx, dz) - g.yaw)), a = g.act;
  const closing = (g.vx * dx + g.vz * dz) / d, p = { d, off, seen: cos(off) * .5 + .5, closing, left, climbers, captain, hp: clamp(g.hp / GORILLA.hp, 0, 1), threat: null, lx: g.x, lz: g.z };
  if (g.air) { const t = (g.vy + sqrt(max(0, g.vy * g.vy + 42 * g.y))) / 21; p.lx = g.x + g.vx * t; p.lz = g.z + g.vz * t; if (hypot(m.x - p.lx, m.z - p.lz) < MOVES.slam.radius + .5) p.threat = 'slam'; }
  else if (g.running && closing > 4 && d < 7 && off < .5) p.threat = 'trample';
  else if ((a === 'punch' || a === 'club' || a === 'grab' || a === 'throw') && off < 1.15 && d < (a === 'club' ? 4.6 : 3.4)) p.threat = a === 'throw' ? 'throw' : 'punch';
  p.open = a === 'land' || a === 'eat' || !!g.tired; p.holding = !!g.holding; return p;
}

// Reflexes. A man notices a threat, needs his reaction time, then gets exactly one chance to do the right thing.
// Having seen the trick before shortens the reaction and raises the odds: that is the crowd "learning" you.
const DODGE = { slam: ['dodge', 'saw the shadow'], trample: ['sidestep', 'did a little matador thing'], punch: ['dodge', 'saw the fist'], throw: ['dodge', 'ducked a colleague'] };
const FREEZE = { slam: 'is watching it happen', trample: 'is a deer in headlights', punch: 'did not see the fist', throw: 'tried to catch him' };
export function reflex(m, p, mob, dt) {
  const M = m.mind; if (p.threat !== M.threat) { M.threat = p.threat; M.threatT = p.threat ? mob.diff.react * rnd(.7, 1.5) * (1 - .55 * mob.wary(p.threat)) : 0; return null; }
  if (!p.threat || M.threatT <= 0) return null; M.threatT -= dt; if (M.threatT > 0) return null;
  const odds = mob.diff.wits * (.22 + .25 * M.nerve + .5 * mob.wary(p.threat)); return random() < odds ? DODGE[p.threat] : p.threat === 'punch' ? null : ['freeze', FREEZE[p.threat]];
}

// Deliberate choice, re-made about once a second. Highest score wins, and the reason travels with it.
export function decide(m, p, mob, slots) {
  const { morale: o, R, role } = m.mind, far = clamp((p.d - 6) / 8, 0, 1), last = p.left <= MEN.lastStand; let b = 0, act = 'hold', why = 'is sizing him up';
  const add = (a, score, y) => { const s = score + mob.bias(a) + rnd(.12); if (s > b) { b = s; act = a; why = y; } };
  add('hold', .42 + (1 - o) * .25, 'is sizing him up');
  if (!last) { add('cower', .85 - o * 4, 'has a family'); add('flee', .95 - o * 2.2, p.left < 40 ? 'did the maths' : 'remembered an appointment'); add('taunt', .34 * R.taunt * (p.d > 5 ? 1 : .2) * (.5 + o * .5), 'is helping from over here'); }
  if (role === 'captain' && mob.shaken > .25) add('rally', .5 + mob.shaken, 'is giving a speech');
  if (slots.attack > 0) {
    const numbers = min(1, slots.attack / 6) * .30, bold = o * .85 + numbers + (p.open ? .30 : 0) + (1 - p.hp) * .25 - far * .25, front = p.seen * mob.wary('punch');
    add('charge', bold * R.charge - front * .3 + .05, last ? 'has nothing left to lose' : p.open ? 'saw an opening' : 'thinks he can take him');
    add('flank', bold * R.flank + (1 - p.seen) * .15 + front * .2 - .05, p.seen < .4 ? 'noticed he is not looking' : 'is going round the back');
    if (p.holding && p.d < 9) add('rescue', bold + .18, 'is not leaving his mate');
    if (slots.climb > 0) add('climb', bold * R.climb + (1 - p.seen) * .2 + p.climbers * .03 - .12, p.climbers > 1 ? 'sees room for one more' : 'saw this in a film');
  }
  return { act, why, score: b };
}

// The group chat. Every trick that floors men raises wariness of that trick; wariness fades. The loudest worry sets the plan.
export const PLANS = {
  rush:    { counter: null,      spread: 0,   bias: {}, label: 'Everybody get him' },
  scatter: { counter: 'slam',    spread: 2.4, bias: {}, label: 'Spread out!' },
  flank:   { counter: 'punch',   spread: .6,  bias: { flank: .22, charge: -.15 }, label: 'Get behind him!' },
  weave:   { counter: 'trample', spread: 1.2, bias: { flank: .10 }, label: 'Stop standing in front of him!' },
  space:   { counter: 'throw',   spread: 2.0, bias: { rescue: .15 }, label: 'Stop standing in lines!' },
  hush:    { counter: 'shake',   spread: 0,   bias: { climb: -.45 }, label: 'Stop climbing him!' },
};
const FAMILY = { club: 'punch', bowl: 'throw', grab: 'throw' }, MEMORY = 24, FULL = 10, PLAN_TIME = 9; // seconds to fade, victims for full wariness, least time between plans
export class Mob {
  constructor(diff) { this.diff = diff; this.mem = { punch: 0, slam: 0, trample: 0, throw: 0, shake: 0 }; this.plan = 'rush'; this.planT = 0; this.shaken = 0; }
  learn(how, k = 1) { how = FAMILY[how] || how; if (how in this.mem) this.mem[how] = min(FULL * 1.5, this.mem[how] + k); }
  wary(how) { return clamp((this.mem[how] || 0) / FULL, 0, 1) * this.diff.wits; }
  // returns the new plan's name when the men change their minds, else null
  update(dt) {
    for (const k in this.mem) this.mem[k] *= Math.exp(-dt / MEMORY); this.planT += dt; if (this.planT < PLAN_TIME) return null;
    let best = 'rush', v = .38; for (const n in PLANS) { const c = PLANS[n].counter; if (c && this.wary(c) > v) { v = this.wary(c); best = n; } }
    if (best === this.plan) return null; this.plan = best; this.planT = 0; return best;
  }
  get spread() { return PLANS[this.plan].spread; }
  bias(act) { return PLANS[this.plan].bias[act] || 0; }
  slots(t, left, attacking, climbing) { return { attack: max(0, attackSlots(t, left, this.diff) - attacking - climbing), climb: max(0, climberSlots(t, left, this.diff) - climbing) }; }
}
