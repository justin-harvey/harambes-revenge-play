// THE RULEBOOK. Every number that decides who wins lives here, and every rule is a pure function.
// No graphics, no randomness, no state. docs/RULES.md explains the intent; test/rules.test.js holds them to it.
export const MATCH = { men: 100, arena: 19.5, menArena: 20, introTime: 1.9, victoryRoar: .6, endDelay: 3.6, buffer: .22 }; // buffer: a button pressed this early still counts

// The gorilla's gait. Walking is a lateral-sequence knuckle-walk; running is a transverse gallop: left foot, right foot,
// left hand, right hand, then one flight with all four gathered under him. Planted hands and feet are pinned to the ground.
export const GAIT = {
  walkOff: [0, .50, .22, .72], gallopOff: [.60, .50, 0, .90],   // per limb (hand L, hand R, foot L, foot R): 1 - touchdown time, as a share of the stride
  flight: .92,                                                   // the middle of the gallop's flight, as a share of the stride
  reach: [.62, .62, .52, .52],                                   // a planted limb this far (model units) from its home lifts early rather than stretch
  // the back, moving on its own rather than as one plank: [hips, withers, hump] lift in model units (x 1.3 for metres). The hips rise over the
  // feet's support and the withers over the hands' (in the walk, twice a stride, at the middle of each support). In the gallop the hips buck up
  // while he is on his hands (at[0]), the withers are high from the hands' push into the flight (at[1]), and the back rounds as the feet come
  // through under him (at[2], shares of the stride) and flattens as the hands reach. heave: all of him, highest in the flight. head: the head
  // rides this share of the withers' lift, so bending the back does not swing it
  back: { walk: [.026, .026, .030], gallop: [.050, .055, .090], at: [.55, .85, .95], heave: .028, head: .8,
          // not for tuning: how the skinned hips, withers, hump and head rise per unit of pelvis height, pelvis pitch, spine pitch and chest pitch,
          // measured from the rig and its skin weights (re-measure if the gorilla's mesh or joints change)
          rig: { py: [1, 1, 0, 1], pp: [.292, -.589, -.068, -1.201], sp: [.153, -.249, .145, -.860], cp: [.007, .079, .043, -.500] } },
  // the shoulder blade, in model units in the chest's frame: how far the shoulder joint slides forward with the hand's reach (glide; reach is
  // the hand's distance ahead of where it rests, over span), drops as it reaches (drop), comes round the ribs toward the middle (wrap), and
  // rises when that hand carries his weight (shrug)
  shoulder: { span: .45, glide: .07, drop: .03, wrap: .025, shrug: .035 },
};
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
  punch:   { dmg: 2, splash: .5, reach: 1.25, maxMen: 3, sweep: 2.5 },  // first man takes it in full, anyone else in its path is only floored. sweep: sideways push along the arm's path
  club:    { dmg: 3, splash: 1, maxMen: 9, uses: 5,                        // swinging a man at other men; he lasts 5 swings
             body: .9, top: 2.2, hand: 1.2,                                // the swung man's body hits whoever it passes within this of (below this height), all the way round; his hands-end hits within hand
             push: [14, .8, 30], out: .45, lift: .08, sweet: 11 },         // a windmill: men fly the way his body was moving (out: share bent away from the gorilla), at push[0] + body speed * push[1], up to push[2]. sweet: body speed (m/s) of a well-timed swing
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
export const moveSpeed = (run, climbers, act, carryingCar = false) => (run ? GORILLA.run : GORILLA.walk) * (1 - Math.min(climbers, GORILLA.slowMaxClimbers) * GORILLA.slowPerClimber) * (act === 'punch' || act === 'club' || act === 'throwCar' ? .55 : act === 'grabCar' ? .45 : act === 'grab' || act === 'throw' ? .6 : 1) * (carryingCar ? STREET.grab.carrySpeed : 1);
export const canTrample = (running, speed, into) => running && speed > GORILLA.trampleSpeed && into > GORILLA.trampleInto;
// may this move start? Returns '' for yes, otherwise the reason, so UI and tests can say why
export function refusal(move, g) {
  if (g.dead) return 'dead'; if (g.air) return 'airborne'; if (g.busy()) return 'busy';
  if (move === 'leap') return g.stam < GORILLA.leapCost ? 'no stamina' : '';
  if (move === 'shake') return g.shakeCd > 0 ? 'cooldown' : ''; if (move === 'roar') return g.roarCd > 0 ? 'cooldown' : '';
  return '';
}
// one button, different move depending on whether your hand is full of man
export const resolve = (button, g) => g.holdingCar ? (button === 'punch' || button === 'grab' ? 'throwCar' : button) : button === 'punch' ? (!g.holding ? 'punch' : g.holding.clubbed >= MOVES.club.uses ? 'throw' : 'club') : button === 'grab' ? (g.holding ? 'throw' : 'grab') : button;

// Scoring: KOs are worth more in a streak and in style; finishing fast and healthy multiplies it
export const KO_POINTS = { punch: 100, trample: 80, slam: 120, shake: 120, bowl: 200, throw: 150, club: 180, car: 60, carThrow: 220 };   // car: run over by the street's traffic (he only made them step into the road)
export const koScore = (how, combo) => Math.round((KO_POINTS[how] ?? 100) * (1 + Math.min(combo - 1, 20) * .1));
export const finalScore = s => Math.round(s.score * (s.won ? 1 + clamp01((240 - s.t) / 240) + Math.max(0, s.hp) / 200 : 1));
export const RANKS = [[0, 'Zoo exhibit'], [4000, 'Angry houseplant'], [8000, 'Mid-sized primate'], [13000, 'Silverback'], [20000, 'Natural disaster'], [30000, 'Harambe']];
export const rank = score => RANKS.reduce((r, [min, name]) => score >= min ? name : r, RANKS[0][1]);

// ---- Stream D: modes ----
// classic: the game above, untouched. daily: one crowd per UTC day, always on Normal, so results compare.
// endless: he starts against a smaller crowd and reinforcements keep coming; only his knockout ends it.
export const MODES = { classic: { label: 'Classic', levels: true }, daily: { label: 'Daily crowd', difficulty: 'normal', rivals: false }, endless: { label: 'Endless' } };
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

// ---- Stream C: cooperation ----
// Men working together on purpose. mind.js decides who takes which job, crowd.js moves them. docs/RULES.md "Working together".
// like: how keen each role is on each job, times his morale, plus a little whim, must beat nerve
export const COOP = {
  like: {
    rescue: { brawler: 1.2, flanker: 1.0, climber: 1.0, captain: 1.3, heckler: .6, coward: .3 },
    decoy:  { brawler: .7, flanker: .5, climber: .5, captain: .6, heckler: 1.6, coward: .5 },
    boost:  { brawler: 1.2, flanker: .9, climber: .8, captain: .6, heckler: .8, coward: .5 },
    squad:  { brawler: 1.1, flanker: 1.1, climber: .9, captain: 1, heckler: .8, coward: .4 },
  },
  whim: .25,
  // a grabbed man shouts; the nearest mates with the nerve drop what they are doing, run in and pull on the gorilla's arm.
  // Their tugs have their own budget (like climbers), because the crowd's strike gap alone could never land rescueHits in time
  rescue: { nerve: .32, hear: 12, max: 6, speed: 7.4, close: 1.4, time: 6, gap: .1, tug: MEN.punch, at: .3, swing: .24, cheer: .1 },
  // hear: metres he is heard. max: most rescuers (times wits, rounded up). speed: how fast they run in, to close metres from him, giving up after time seconds. gap: seconds between tugs from all of them together.
  // tug: hp per tug, the same as a punch (a weaker tug made holding a man too safe). at, swing: a tug lands this far into a swing this long: a frantic yank at the arm, much quicker than a punch. cheer: morale for each rescuer when it works
  // a living captain, every so often, gathers the men near him, picks a side behind the gorilla, waits for them to be in place,
  // then calls it. Lose him and the squad stands about
  captain: { nerve: .34, every: [3.5, 6], retry: .5, reach: 10, squad: 4, muster: 6.5, apart: .32, walk: 4.8, spot: 1.2, ready: .75, back: .9, wait: 3.5, charge: 5 },
  // every: seconds between orders (retry: sooner if he could not give one). reach: metres he gathers from. squad: most men (times wits, rounded up, plus one). muster: metres from the gorilla they line up,
  // outside the slam, apart radians between them, walking this fast. spot: close enough to count as in place. ready: share in place before he waits for the gorilla's back (within back radians). wait: most seconds he waits
  // one man stands in front and makes a nuisance of himself so that the others can get behind
  decoy: { nerve: .3, dist: 4.6, step: 1, rate: 1.3, speed: 5.2, time: 3.5, bold: .75, max: 1, lone: .1, ask: 11, cone: 1.1 },
  // dist: metres in front he stands, just out of reach, stepping in by step rate times a second, for time seconds. Then he goes in himself if his morale beats bold. lone: chance a flanker with no captain asks for one.
  // ask, cone: the decoy is picked from men within this many metres and radians of the gorilla's front
  // two men make a step with their hands; the climber goes up from further out and lands on the high seats
  boost: { nerve: .32, reach: 6, from: 3.6, launch: 4.4, apart: .55, speed: 5.6, ready: .7, lift: .6, time: 4, chance: .4, seats: [2, 0, 1, 3, 4, 5, 6], jump: .6, arc: 1.3 },
  // reach: metres the helpers come from. from: the step is this far from the gorilla on the climber's line in, turned towards his back. launch: most metres away the climber can go up from
  // (a plain climb needs 2.9). apart: metres either side of the step the helpers stand, running this fast, in place within ready metres. lift: seconds the helpers heave. time: they give up after this. chance: share of climbers who ask.
  // seats: which seats he prefers (upper back and shoulders first). jump, arc: his flight takes this many seconds and goes this much higher than a plain jump's .5 m
};
MEN.tug = COOP.rescue.tug;   // hp off the gorilla per rescue tug. A new kind of blow: not 'climber', so it counts towards MEN.rescueHits

// ---- Crowd kinds: who the gorilla is up against. men is the game; penguins is the pilot ----
// docs/RULES.md "Penguins". Only the crowd changes: the gorilla's moves mean the same thing against anyone.
// scale: body size range. tough: times MEN.toughness. dmg: times their blows (MEN.punch and the rest). fly: times every knock they take.
// pace: times their walking and running speeds. rush: their charge speed, times MEN.charge. reach: times MEN.swingAt and MEN.reach.
// stride: steps per metre, times a man's. charge: the clip they charge in (slide = on the belly). belly: metres from the ground to the
// middle of a sliding body, per metre of head height. captain: the body (pack variant) every captain gets, -1 for none. rivals: named rivals return
export const CROWDS = {
  men: { label: '100 men', word: 'men', one: 'man', scale: [.95, 1.06], tough: 1, dmg: 1, fly: 1, pace: 1, rush: 1, reach: 1, stride: 1, charge: 'run', belly: 0, captain: -1, rivals: true, rag: null },
  penguins: { label: '100 penguins', word: 'penguins', one: 'penguin', scale: [.95, 1.1], tough: 1, dmg: 1.15, fly: 1.1, pace: .9, rush: 1.15, reach: .8, stride: 2.2, charge: 'slide', belly: .2, captain: 4, rivals: false,
    // ragdoll: particle radii (hips, shoulders, head, elbows, wrists, knees, ankles) and the head particle's lift above the head joint,
    // per metre of head height. bulk and limb scale a man's body-to-body and joint-limit distances, also per metre of head height
    rag: { rad: [.19, .15, .09, .035, .035, .035, .035], head: .05, bulk: 1.6, limb: .62 } },
};

// Levels. Classic is a run of them: win one and the next begins (MODES[kind].levels). Daily and endless are the clearing (FIGHT_LEVEL) only.
// Level 1: the zoo exhibit escape puzzle (src/sim/zoo.js): three ways out (lockpick, ramp, viewing glass).
// Level 2: he breaks out of his exhibit and drops into the penguin glacier next door, and has to get out of the staff door.
//   start, drop: where he lands (x, z) and from how high (m); he faces the door
//   door: where it is (x, z); he is out when he is within reach of it and no penguin is standing within clear of it
//   spawn: the box (x range, z range) the crowd starts in, between him and the door
//   keepers: how many stand guard round the door, between keepAt[0] and keepAt[1] metres from it; they only come off their
//   posts when he is within keepWake of the door
//   hpFloor: he arrives with at least this much health, whatever the last level left him
//   grip: how well he holds the ground, times the clearing's (ice: he takes longer to get going, stop and turn)
// Level 3: the street (run: true, STREET below): he runs down a New York avenue to the fork at the end.
// The clearing against 100 men (FIGHT_LEVEL).
export const LEVELS = [
  null,
  { id: 'zoo', label: 'The zoo exhibit', puzzle: true, next: 2 },
  { id: 'glacier', label: 'The penguin glacier', card: 'He broke out of his exhibit. Nobody had told him what was next door.', crowd: 'penguins', next: 3, start: [0, -15.5], drop: 8,
    door: { x: 0, z: 18.6, reach: 2.4, clear: 4.2 }, spawn: { x: [-13, 13], z: [-6, 15] },
    keepers: 20, keepAt: [1.6, 6], keepWake: 9, hpFloor: 60, grip: .4 },
  { id: 'street', label: 'The street', card: 'Out of the staff door and over the park wall. Then the avenue, and a hundred men who said they could stop him.', crowd: 'men', run: true, hpFloor: 60 },
  // level 4a: the museum basement (PIT below). The men stay upstairs: the crowd is benched, and the pit's beasts are the fight
  { id: 'pit', label: 'The museum basement', card: 'The exhibit was closed for cleaning. The exhibit did not agree.', crowd: 'men', beasts: true, word: 'dinosaurs', hpFloor: 60,
    start: [0, -17], drop: 8, door: { x: 0, z: 22.4, reach: 2.6, clear: 5.5 } },
  null, null, null, null,
  // the clearing is not part of classic any more: it is the fight for daily and endless (and ?level=clearing). It sits at 9 so
  // that classic can grow (4 the museum basement, 5 the whales) without moving it
  { id: 'clearing', label: 'The clearing', card: 'Out through the staff door. Beyond the fence: a hundred men who said they could take him.', crowd: 'men', hpFloor: 60 },
];
export const FIGHT_LEVEL = 9;
export const levelOf = n => LEVELS[n] ? n : 1;
export const fightLevelOf = n => LEVELS[n] && !LEVELS[n].puzzle ? n : FIGHT_LEVEL;

// ---- The street (level 3 of classic, docs/SPEC-NYC-RUN.md). This block is the layout the sim and the art team share.
// The street frame: he runs towards +z from the start line (z = 0) to the finish (z = length). x is across the road, and his
// left is +x (three.js: facing +z with y up, his right hand is -x). The sim keeps him near z = 0 by shifting everything back
// `shift` metres at a time (the ragdoll grid only reaches about 280 m), and tells the view how far it has shifted (M.street.off):
// a thing at street z = Z is at sim z = Z - off.
//   road: half the width of the road between the two rows of parked cars. He runs in |x| < road, unless he is up on a roof
//   car: a parked car's size (width across the road, length along it, roof height); they stand nose to tail, gap apart, in a
//     row along each kerb at |x| = road + car.w / 2, except across a cross street
//   pave: the pavement beyond the cars (view only: nobody runs on it)
//   block: from one cross street to the next; cross: how wide a cross street is (no parked cars across it). The first is at block
//   fork: from z = fork.at to the finish the road is split down the middle (|x| < fork.median is a line of barriers). Left (+x)
//     ends at the fish pier, right (-x) at the museum: the side he is on at the line picks the next level
//   map: where the street frame sits on GaT-prep's Sky Lab New York (orbit-lab/ocean-cities.js, [right, ahead] in metres, right
//     is east and ahead is north): sky right = map.x + x, sky ahead = map.ahead - z. He runs south down Manhattan
//   cars: what is parked, as [kind, share, length, roof height] (a van is taller, so it is a step up from a car roof)
// How it plays (the sim only):
//   pace: his cruising speed at the start and at the finish (m/s; sprinting is GORILLA.run); side: how fast he steers across
//   roof: times his speed up on the cars; step: the most he steps up without a leap (m); edge: how close to a car his middle gets
//   blocker: each man standing in his way takes this much off his cruising speed (sprinting tramples them instead)
//   stall: held below speed (m/s) for time (s) and he has been stopped: the men win
//   men: how many wait at the first and the last cross street (the rest in between, 100 in all); wake: they come for him when he
//   is this close (m); spill: how far up a cross street they may stand (m); behind: men this far behind him have given up
//   par: a good time for the whole street (s)
//   mid: the share of each crossing's men who wait instead halfway up the block before it, in the road, so the avenue is never empty
// traffic: cars drive across the avenue at every cross street, out of the side street on his left and into the one on his right
//   (dir -1: towards -x, left to right on screen). busy: the share of cross streets with traffic (the first always has some); lanes: each lane's z from the
//   middle of the cross street; from: they come out of (and go back into) the side streets this far from the middle of the avenue;
//   speed: a car's cruising speed (m/s), accel and brake (m/s2), space: how far they stop behind the car in front; gap: seconds
//   between cars in one lane; ahead, behind: a cross street has traffic while it is this close ahead of him, or behind him (m).
//   Drivers brake for men in the road, and for him once he has been in front of them for react seconds: nobody expects a gorilla.
//   radius: his half width to a car. hit: a car that runs into him (faster than bowl.speed) does dmg (armour counts), shoves him
//   shove m/s its way, keeps slow of his speed, and stops for wait s. bowl: a man it runs into loses dmg hp; a body in the road
//   gets pushed out of the lane. honk: seconds between one car's honks. Landing on a car's roof stops it while he is up there
// wreck: every car, parked or crossing, can be smashed. hp by kind; what each blow takes off it: punch, club (swinging a man),
//   thrown (a flying man hitting it faster than speed m/s), stomp (landing on its roof), slam (a ground slam within slamR m, less
//   further out), crash (a crossing car running into him). reach: how far outside a car's box a fist still lands. When it is
//   wrecked its roof comes down to crush of its height (low enough to step onto), a crossing car stops for good, and he scores points
// grab: grabbing a car (parked or crossing) with both hands, hoisting it overhead, and hurling it down the avenue. reach: max m from
//   the car's footprint; cone: min aim dot (relaxed when closer than close m); carrySpeed: speed multiplier while carrying; speed/up/grav:
//   throw launch and arc; hitR/dmg: flying hit on men; splashR/splashDmg: ground crash wave; carDmg: dent dealt to cars struck
export const STREET = {
  length: 1220, road: 7.5, car: { w: 1.9, l: 4.4, h: 1.45, gap: 1.1 }, pave: 4, block: 80, cross: 14,
  fork: { at: 1120, median: .6 }, shift: 100, map: { x: -40, ahead: 1700 },
  cars: [['car', .68, 4.4, 1.45], ['taxi', .22, 4.6, 1.5], ['van', .10, 5.2, 1.95]],
  pace: [5.4, 7.0], side: 5.2, roof: .8, step: .7, edge: .65, blocker: .28, stall: { speed: 1.5, time: 3.5 },
  men: [3, 11], mid: .3, wake: 26, spill: 6, behind: 45, par: 200,
  traffic: { dir: -1, busy: .85, lanes: [-1.7, 1.7], from: 24, speed: [7, 10], accel: 5, brake: 11, space: 1.6, gap: [2.6, 5.6], ahead: 75, behind: 30,
    react: .45, radius: .6, hit: { dmg: 8, shove: 5.5, slow: .35, wait: 1.3 }, bowl: { dmg: 2, speed: 2.5 }, honk: 1.6 },
  wreck: { hp: { car: 6, taxi: 6, van: 9 }, punch: 1.5, club: 2.5, thrown: 2, speed: 6, stomp: 3.5, slam: 2.5, slamR: 4.2, crash: 2, reach: .3, crush: .46, points: 250 },
  grab: { reach: 2.6, cone: .15, close: 1.3, carrySpeed: .82, speed: 22, up: 2.6, grav: 18, hitR: 2.4, dmg: 5, splashR: 4.0, splashDmg: 3, carDmg: 6 },
};

// ---- The museum basement (level 4a of classic, docs/SPEC-NYC-RUN.md). He falls through the museum floor into a round pit with a
// few big dinosaurs who resent the company, and gets out by the service lift (the level's door).
//   arena: the pit's radius (m). margin: how far inside the wall a beast's nose and tail stay
//   lift: reaching the door calls the lift; it comes after call s. Once it is open he is out when he is at the door and no standing
//     beast is within door.clear of it (a sulking one does not count). blocked: seconds between "blocked" lines
//   beasts: who is in the pit, [kind, x, z, yaw] each (the T. rex faces him as he lands). wake: each wakes this many s into the fight
//   blow: what his blows take off a beast: punch, club, slam (a ground slam within MOVES.slam.radius, less further out); open: times
//     that while a beast is open (recovering from a snap, or dazed by a wall). reach: how far outside a beast's body a fist still lands
//     (up: a belly no more than this above the fist counts, seen from above: he punches upwards into it)
//   points: what beating each kind scores. banana: each one beaten drops a banana
//   kinds: per beast. hp; walk, run (m/s); turn (rad/s); accel; rad: how wide it is to the others (m, round its middle); dmg: what its
//     attack does to him (armour and difficulty count); knock: how hard it sends him (m/s), up: and how high
//     trex: charge from a distance in [near, far] for up to charge s; wind, strike, recover: the snap's three parts (s); bite: how
//       close his middle must be to the tip of its jaw when it closes; cd: seconds between snaps (shorter under pressure)
//     triceratops: aim (it paws the ground, s), ram (m/s) for up to ramT s, rturn: how much it still turns while ramming; from: it rams
//       from at least this far, when no other beast is in the way; horn: how close the horns must pass him; toss: a flick of the horns when he is closer than that (dmg, wind, strike, reach: from the tip of its nose); dazed: after hitting the wall;
//       bump: what a rammed beast takes, and both stagger for stagger s
//     stegosaurus: it backs its tail towards him (back, m/s) once he is within keep; swings when he is within its tail's reach, behind
//       or beside it (side: how far round from straight behind, rad): wind, swing (s), arc (rad, the sweep)
//     brachiosaurus: it stands outside the pit and, every [every] s, walks round the rim (at walk, giving up after give s; at least out m outside the wall, so its feet clear it) and puts its
//       head down where he is (if its neck reaches): look (the
//       shadow, s), dip (s), stay (s, the head on the floor: punch it and it goes back up), rise (s); bonk: how close to the head; dmg
//   startle: a roar stops a beast for this long, and cancels what it was winding up (the T. rex roars back instead)
//   busy: at most this many beasts wind up or attack at once (the rest wait their turn)
//   tell: wind-ups take tell * (1 + the difficulty's react) of their time: longer warnings on easy
//   sulk: a beaten beast walks (for up to walk s) to its own spot at the far end of the pit from the lift ([x, z] with the lift at +z),
//     then sits down and stays there
// pose: the shape of the motion only (no effect on the fight). A foot steps from half a stride behind its hip to half a stride ahead:
//   at least step of the pack's stride, or stance of how far the body goes while a foot swings. swing: how long a step takes at a walk
//   and at a run; lift: how high a foot goes (times the pack's lift); bob: the body dips this much (times the stride) while feet swing,
//   crouch: and this much more at a run; sit: how far a sulking beast sits down (times its hip height); sway: the tail's sway.
//   snap: the T. rex leans lean of its nod into a snap, and nods until the tip of its jaw is down at (m): his chest
//   neck: the brachiosaurus bends each neck bone by bend (times how far down it is), the head by head, leans the body by lean, and
//     goes down until its nose is at (m)
export const PIT = {
  arena: 24, margin: .6, lift: { call: 10, blocked: 2.5 },
  beasts: [['trex', 0, 7, Math.PI], ['triceratops', -13, -2, 2.2], ['triceratops', 13, 11, -2.4], ['stegosaurus', 12, -9, -.6], ['stegosaurus', -10, 14, 2.6], ['brachiosaurus', 29, 6, -1.75]],
  wake: [.3, 2.6],
  blow: { punch: 2, club: 3, slam: 3, open: 2, reach: .35, up: .9 },
  points: { trex: 2500, triceratops: 1200, stegosaurus: 900 }, banana: true,
  kinds: {
    trex: { hp: 30, walk: 2.4, run: 6.6, turn: 1.5, accel: 4, rad: 1.6, dmg: 16, knock: 7, up: 4,
      near: 7, far: 15, charge: 2.2, wind: .55, strike: .22, recover: 1.6, bite: 1.5, cd: 2.2 },
    triceratops: { hp: 18, walk: 2.2, run: 4, turn: 1.9, accel: 5, rad: 1.5, dmg: 12, knock: 9.5, up: 5.5,
      aim: 1.1, ram: 11, ramT: 1.7, rturn: .2, from: 5, horn: 1.25, toss: { dmg: 6, wind: .4, strike: .25, reach: 1.6, knock: 5, up: 7 }, dazed: 2.6, bump: 3, stagger: 1.2, cd: 4 },
    stegosaurus: { hp: 14, walk: 1.5, run: 2.6, turn: 1.3, accel: 3, rad: 1.1, dmg: 11, knock: 8.5, up: 3.5,
      back: 1.1, keep: 9, side: 1.9, wind: .45, swing: .45, arc: 2.3, cd: 1.5 },
    brachiosaurus: { walk: 4.5, turn: .8, accel: 2, every: [6, 10], give: 12, out: 3.2, look: 1.5, dip: .4, stay: 2.2, rise: 1.3, bonk: 2.1, dmg: 9, knock: 6, up: 3 },
  },
  // recoil: every blow knocks a beast about. push: it slides away (m/s per point of damage, over its mass), fade: how fast the
  //   slide stops; spin: its body rocks away from the blow (rad/s per point, over its mass) on a spring of stiffness k and damping c,
  //   up to most, and no blow counts for more than cap points; head: its head is thrown back this much of the rock. mass: per kind (the T. rex is heaviest)
  // down: a beaten beast falls over on its side before it sulks. It tips with acc (per s^2, of the whole fall), bounces by bounce,
  //   lies there for lie (s) with its legs out, then takes up (s) to get back up and walk off to its corner
  recoil: { push: .6, fade: 5, spin: 1.6, k: 110, c: 11, most: 4, cap: 6, head: 1.4, mass: { trex: 1.6, triceratops: 1.1, stegosaurus: 1, brachiosaurus: 1.5 } },
  down: { acc: 7, roll: 1.45, bounce: .3, lie: [2.6, 3.6], up: 1.1, lift: 1.05, twitch: .1 },
  startle: 1.3, sulk: { walk: 15, spots: [[0, -12], [-13, -6], [13, -6], [-8, -17], [8, -17]] }, tell: .75, busy: 2,
  pose: { step: .2, stance: .6, swing: [.42, .26], lift: 1, bob: .03, crouch: .04, sit: .3, sway: .12, snap: { lean: .4, at: 1.3 },
    neck: { bend: [1, .6, .3, .1], head: -.3, lean: .08, at: 1.2 } },
};

