import { GORILLA } from '../src/sim/rules.js?v=db918de';
// Stand-ins for players, used to measure balance. They only use what a person has: look, move, six buttons, human delays.
const { hypot, atan2, sin, cos, PI } = Math, wrap = a => { a = (a + PI) % (2 * PI); return a < 0 ? a + PI : a - PI; };
// skill: seconds between decisions, how well it reads the crowd, camera speed (rad/s), aim error (rad)
export const BOTS = {
  masher: { every: .40, smart: 0, turn: 2.6, miss: .45 },   // walks at people and punches; panics off climbers late
  casual: { every: .33, smart: .5, turn: 3.4, miss: .30 },
  good:   { every: .22, smart: 1, turn: 6, miss: .14 },
};
export function makeBot(name) {
  const B = BOTS[name]; let T = 0, goal = 0, s = name.length * 97 + 1; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return (M, dt) => {
    const g = M.g, I = M.input; I.aim += Math.max(-B.turn * dt, Math.min(B.turn * dt, wrap(goal - I.aim))); if (M.mode !== 'play' || (T -= dt) > 0) return; T = B.every * (.7 + rand() * .6);
    if (M.pit) return pit(M, g, I, B, rand, a => { goal = a + (rand() - .5) * 2 * B.miss; });
    const men = M.crowd.men.filter(m => M.crowd.standing(m)).map(m => ({ m, d: hypot(m.x - g.x, m.z - g.z), a: atan2(m.x - g.x, m.z - g.z) })).sort((a, b) => a.d - b.d); const D = M.L?.door, dd = D ? hypot(D.x - g.x, D.z - g.z) : 0, da = D ? atan2(D.x - g.x, D.z - g.z) : 0;   // a door level: get out
    if (!men.length) { if (D) { goal = da; I.mx = sin(da); I.mz = cos(da); I.run = g.stam > 30; } M.act(g.holding ? 'grab' : 'shake'); return; }
    const near = r => men.filter(x => x.d < r).length, load = g.load, n = men[0], smart = rand() < B.smart;
    // pick the densest direction when being clever, else whoever is closest
    let aim = n.a; if (smart) { let b = 0; for (const c of men.slice(0, 12)) { const k = men.filter(x => x.d < 9 && Math.abs(wrap(x.a - c.a)) < .35).length - c.d * .3; if (k > b) { b = k; aim = c.a; } } if (n.d < 2.4) aim = n.a; }
    if (D && n.d > 5 && dd > 3) aim = da;   // nobody close: look where he is going
    const ban = M.bananas.length && g.hp < (smart ? 84 : 50) ? M.bananas[0] : null, mv = ban ? atan2(ban.x - g.x, ban.z - g.z) : D && n.d > 3.5 ? da : aim; goal = aim + (rand() - .5) * 2 * B.miss; I.pitch = .1; I.mx = sin(mv); I.mz = cos(mv); I.run = !!ban || n.d > 4 && g.stam > 50 && (smart || rand() < .4);
    if (load >= (smart ? 2 : 4) || load && load === M.left) return M.act('shake'); if (B.smart === 0) { const r = rand(); if (r < .06) M.act('leap'); else if (r < .10) M.act('roar'); else if (n.d < 3.4) M.act('punch'); return; }
    if (smart) { if (g.holding) return M.act(near(3) >= 3 ? 'punch' : 'grab'); if (near(4.2) >= 5 && g.stam > GORILLA.leapCost + 12) { M.act('leap'); return; } if (near(4) >= 7 && g.roarCd <= 0) return M.act('roar'); if (n.d < 3 && rand() < .22) return M.act('grab'); }
    if (n.d < 3.3) M.act('punch');
  };
}
// the museum basement: what a player watches is each beast's tell (a wind-up, a pawed foot, a cocked tail, a shadow), and the lift.
// Out of the way of anything winding up at him, otherwise to the lift; punch whatever is open or in the doorway
const STUCK = new WeakMap();
function pit(M, g, I, B, rand, look) { const P = M.pit, D = M.L.door, L = P.lift, smart = rand() < B.smart, dd = hypot(D.x - g.x, D.z - g.z), da = atan2(D.x - g.x, D.z - g.z), o = new Float32Array(2);
  const bs = P.fighters.filter(b => b.st !== 'sulk').map(b => { const dx = g.x - b.x, dz = g.z - b.z, fy = sin(b.yaw), fz = cos(b.yaw); return { b, gap: b.shove(g.x, g.z, 2.6, .55, o), d: hypot(dx, dz), ahead: dx * fy + dz * fz, lat: dx * fz - dz * fy, a: atan2(b.x - g.x, b.z - g.z) }; }).sort((x, y) => x.gap - y.gap);
  // stuck against something (a sitting beast): walk round it for a moment, as a player would
  const S = STUCK.get(M) || { t: 0, off: 0, dir: 1 }; STUCK.set(M, S); const real = S.lt == null ? 9 : hypot(g.x - S.px, g.z - S.pz) / Math.max(1e-3, M.t - S.lt); S.px = g.x; S.pz = g.z; S.lt = M.t;   /* how fast he really went (walking into a body still has speed) */
  S.t = real < .6 && (I.mx || I.mz) ? S.t + B.every : 0;
  if (S.t > 1) { const w = P.fighters.map(b => ({ b, d: b.shove(g.x, g.z, 2.6, .55, o) })).sort((a, b) => a.d - b.d)[0]?.b, wa = w ? atan2(w.x - g.x, w.z - g.z) : da; S.dir = wrap(wa - da) > 0 ? -1 : 1; S.off = 2.5; S.t = 0; }   // round the side away from it
  S.off = Math.max(0, S.off - B.every);
  const move = (a, run) => { if (S.off > 0) a += S.dir * PI / 2; I.mx = sin(a); I.mz = cos(a); I.run = run && g.stam > 20; };
  // danger first: run out of the line, away from the tail, off the shadow
  for (const x of bs) { const b = x.b, st = b.st, side = b.yaw + (x.lat >= 0 ? PI / 2 : -PI / 2);
    if (b.kind === 'trex' && (st === 'wind' || st === 'strike') && x.ahead > 0 && x.ahead < b.geo.snap + 2.5 && Math.abs(x.lat) < 2.6) return move(side, true);
    if (b.kind === 'triceratops' && (st === 'aim' || st === 'ram') && x.ahead > 0 && Math.abs(x.lat) < 2.8) { if (smart && st === 'aim' && g.roarCd <= 0 && x.d < 11) M.act('roar'); return move(side, true); }
    if (b.kind === 'triceratops' && st === 'tossWind' && x.d < 6) return move(x.a + PI, true);
    if (b.kind === 'stegosaurus' && (st === 'wind' || st === 'swing') && x.d < b.geo.tail + 2.5) return move(x.a + PI, true); }
  const n = P.neck; if (n && (n.st === 'look' || n.st === 'dip') && hypot(n.tx - g.x, n.tz - g.z) < n.K.bonk + 1.2) return move(atan2(g.x - n.tx, g.z - n.tz), true);
  const ban = M.bananas[0]; if (ban && g.hp < (smart ? 80 : 45)) { const a = atan2(ban.x - g.x, ban.z - g.z); look(a); return move(a, true); }
  // the lift: go to it; when it is open and something is in the doorway, that is who to hit
  const inWay = L.st === 'open' && dd < D.reach + 6 ? bs.find(x => x.b.shove(D.x, D.z, 9, 0, o) < D.clear) : null, open = bs.find(x => x.b.open && x.gap < 6), t = inWay || (open && smart ? open : null) || (bs[0] && bs[0].gap < 1.2 ? bs[0] : null);
  if (t) { look(t.a); if (t.gap < 1.1) { I.mx = I.mz = 0; M.act('punch'); } else move(t.a, t.gap > 4); return; }
  look(da); if (L.st !== 'open' && dd < D.reach + 1) { I.mx = I.mz = 0; return; } move(da, dd > 5); }
export function play(M, bot, { dt = 1/60, max = 600 } = {}) { const b = makeBot(bot); M.start(); while ((M.mode === 'intro' || M.mode === 'play') && M.t < max) { b(M, dt); M.step(dt); } return M; }
