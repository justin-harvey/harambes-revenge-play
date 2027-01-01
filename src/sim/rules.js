// THE RULEBOOK. Every number that decides who wins lives here, and every rule is a pure function.
// No graphics, no randomness, no state. docs/RULES.md explains the intent; test/rules.test.js holds them to it.
export const MATCH = { men: 100, arena: 19.5, menArena: 20, introTime: 1.9, victoryRoar: .6, endDelay: 3.6, buffer: .22 }; // buffer: a button pressed this early still counts

export const GORILLA = {
  hp: 100, regen: .25,               // hp per second while fighting
  stamina: 100, staminaRegen: 16, sprintCost: 19, leapCost: 35, recoverAt: 25, // run dry and you are "tired" until recoverAt
  // leapCost: stamina keeps regenerating through the ~1.3 s leap and landing (~21 back), so the cost must clearly beat that or slam-spam is free
  walk: 4.1, run: 9.2, slowPerClimber: .085, slowMaxClimbers: 7,
  armour: { roar: .4, leap: .4, shake: .5 },   // damage multiplier while doing this
  trampleSpeed: 6.3, trampleInto: 3.5,         // must be sprinting, and into the man rather than past him
};
// dmg against toughness (MEN.toughness). Anything short of a knockout still floors him; he gets up, and it adds up
export const MOVES = {
  punch:   { dmg: 2, splash: .5, reach: 1.20, maxMen: 3 },          // first man takes it in full, anyone else in the way is only floored
  club:    { dmg: 3, splash: 1, reach: 2.30, maxMen: 9, uses: 5 },            // swinging a man at other men; he lasts 5 swings
  grab:    { reach: 3.5, cone: .35 },
  throw:   { dmg: 4, speed: 21, bowlDmg: 2, bowlMax: 8, bowlMin: 3.4 },        // a thrown man flattens whoever he hits...
  bowl:    { dmg: .25, max: 2 },                                            // ...a merely flying one only floors them
  slam:    { radius: 5.4, core: 2.6, coreDmg: 2, edgeDmg: 1, cost: GORILLA.leapCost },
  trample: { dmg: 1 },
  shake:   { dmg: 1, cooldown: 1.4 },
  roar:    { radius: 11.5, cooldown: 12, fear: .62, time: 3.6 },
};
export const MEN = {
  toughness: { brawler: 3, flanker: 2, climber: 2, captain: 4, heckler: 2, coward: 1 }, seats: 7,
  punch: 1.9, kick: 3.0, climber: 1.0,         // hp off the gorilla per landed blow
  ring: [8, 14],                               // metres away the undecided ones keep
  commitGap: [.24, .07],                       // seconds between men stepping forward, from full crowd to last few
  strikeGap: [.50, .10],                       // the whole crowd lands at most one blow per this many seconds: polite at 100, feral at 10
  climberGap: [.7, 1.1],                       // seconds between one climber's blows
  rescueHits: 4, rescueFade: .8,               // blows by his mates that make the gorilla drop the man he is holding; the count fades per second
  charge: [4.8, 1.6], lunge: 5,                // run-in speed (plus nerve), and how fast he keeps closing while he winds up
  swingAt: 2.1, reach: 2.5,                    // starts his swing at this distance, still connects at that one
  crowded: 3,                                  // walk this close to a man with any nerve and he goes for you, slot or no slot
  lastStand: 5,                                // this few left and nobody runs away any more
};
export const BANANA = { everyKOs: 12, heal: 12, max: 3 };
export const COMBO = { time: 1.5 };
// The fight breathes: [name, seconds, share of the attack slots in use], looping after the opening probe
export const WAVES = [['probe', 7, .6], ['press', 13, 1], ['rush', 6, 1.5], ['regroup', 5, .45]];
export const waveAt = t => { if (t < WAVES[0][1]) return WAVES[0]; const loop = WAVES.slice(1); t = (t - WAVES[0][1]) % loop.reduce((s, w) => s + w[1], 0); for (const w of loop) { if (t < w[1]) return w; t -= w[1]; } return WAVES[1]; };

// How the three difficulties bend the men, never the gorilla. The player's moves always mean the same thing.
export const DIFFICULTY = {
  easy:   { label: 'Banana bread',   dmg: .70, pressure: .75, wits: .45, react: .50 },
  normal: { label: 'Gorilla warfare', dmg: 1.25, pressure: 1.0, wits: .75, react: .34 },
  hard:   { label: 'Natural selection', dmg: 1.7, pressure: 1.3, wits: 1.0, react: .22 },
};

export const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
// damage the gorilla actually takes
export const damageToGorilla = (raw, act, diff) => raw * diff.dmg * (GORILLA.armour[act] ?? 1);
// damage a man takes from a ground slam at distance d (0 = missed)
export const slamDamage = d => d > MOVES.slam.radius ? 0 : d < MOVES.slam.core ? MOVES.slam.coreDmg : MOVES.slam.edgeDmg;
// how many men may be committed to the attack at once. Rises with time and with casualties: fewer men, more desperate
export const attackSlots = (t, left, diff) => left <= MEN.lastStand ? left : Math.min(left, Math.round((6 + t * .06 + (1 - left / MATCH.men) * 16) * diff.pressure * waveAt(t)[2]));
export const strikeGap = left => MEN.strikeGap[0] + (MEN.strikeGap[1] - MEN.strikeGap[0]) * (1 - left / MATCH.men);
export const climberSlots = (t, left, diff) => Math.min(MEN.seats, Math.floor((1 + t * .02 + (1 - left / MATCH.men) * 6) * diff.pressure));
// a banana drops on every 12th KO unless the arena already holds the maximum
export const bananaDue = (kos, left, onGround) => kos > 0 && left > 0 && kos % BANANA.everyKOs === 0 && onGround < BANANA.max;
export const moveSpeed = (run, climbers, act) => (run ? GORILLA.run : GORILLA.walk) * (1 - Math.min(climbers, GORILLA.slowMaxClimbers) * GORILLA.slowPerClimber) * (act === 'punch' || act === 'club' ? .55 : act === 'grab' || act === 'throw' ? .6 : 1);
export const canTrample = (running, speed, into) => running && speed > GORILLA.trampleSpeed && into > GORILLA.trampleInto;
// may this move start? Returns '' for yes, otherwise the reason, so UI and tests can say why
export function refusal(move, g) {
  if (g.dead) return 'dead'; if (g.air) return 'airborne'; if (g.busy()) return 'busy';
  if (move === 'leap') return g.stam < GORILLA.leapCost ? 'no stamina' : '';
  if (move === 'shake') return g.shakeCd > 0 ? 'cooldown' : ''; if (move === 'roar') return g.roarCd > 0 ? 'cooldown' : '';
  return '';
}
// one button, different move depending on whether your hand is full of man
export const resolve = (button, g) => button === 'punch' ? (!g.holding ? 'punch' : g.holding.clubbed >= MOVES.club.uses ? 'throw' : 'club') : button === 'grab' ? (g.holding ? 'throw' : 'grab') : button;

// Scoring: KOs are worth more in a streak and in style; finishing fast and healthy multiplies it
export const KO_POINTS = { punch: 100, trample: 80, slam: 120, shake: 120, bowl: 200, throw: 150, club: 180 };
export const koScore = (how, combo) => Math.round((KO_POINTS[how] ?? 100) * (1 + Math.min(combo - 1, 20) * .1));
export const finalScore = s => Math.round(s.score * (s.won ? 1 + clamp01((240 - s.t) / 240) + Math.max(0, s.hp) / 200 : 1));
export const RANKS = [[0, 'Zoo exhibit'], [4000, 'Angry houseplant'], [8000, 'Mid-sized primate'], [13000, 'Silverback'], [20000, 'Natural disaster'], [30000, 'Harambe']];
export const rank = score => RANKS.reduce((r, [min, name]) => score >= min ? name : r, RANKS[0][1]);

// ---- Stream D: modes ----
// classic: the game above, untouched. daily: one crowd per UTC day, always on Normal, so results compare.
// endless: he starts against a smaller crowd and reinforcements keep coming; only his knockout ends it.
export const MODES = { classic: { label: 'Classic' }, daily: { label: 'Daily crowd', difficulty: 'normal', rivals: false }, endless: { label: 'Endless' } };
export const ENDLESS = {
  start: 40, maxAlive: 60,                   // men standing at the bell, and never more than this at once (the meshes hold 100)
  size: 10, grow: 2,                         // reinforcement n brings size + grow * (n - 1) men, if there is room
  interval: 22, intervalMin: 11, intervalDrop: 1.5, // seconds between reinforcements, shrinking each time
  breather: 3,                               // clear the field and the next lot arrive this soon
  entry: 18.5, spread: .7,                   // they walk in from the treeline, in a clump this many radians wide
  ramp: .08, rampMax: 3,                     // the men's damage and pressure grow this much per reinforcement, up to this multiple: even Easy ends
};
export const RIVALS = { keep: 3, nerve: .07, grudgeMax: 4, nameMax: 60 }; // rivals remembered, nerve per grudge (capped), longest name accepted
export const endlessSize = (n, left) => Math.max(0, Math.min(ENDLESS.size + ENDLESS.grow * (n - 1), ENDLESS.maxAlive - left));
export const endlessGap = n => Math.max(ENDLESS.intervalMin, ENDLESS.interval - (n - 1) * ENDLESS.intervalDrop);
export const endlessRamp = n => Math.min(ENDLESS.rampMax, 1 + n * ENDLESS.ramp);
export const rivalNerve = grudge => RIVALS.nerve * Math.min(Math.max(1, grudge), RIVALS.grudgeMax);
