import { GORILLA } from '../src/sim/rules.js?v=314a2c5';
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
export function play(M, bot, { dt = 1/60, max = 600 } = {}) { const b = makeBot(bot); M.start(); while ((M.mode === 'intro' || M.mode === 'play') && M.t < max) { b(M, dt); M.step(dt); } return M; }
