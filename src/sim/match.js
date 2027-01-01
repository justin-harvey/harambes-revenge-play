// A whole match with no graphics: owns the gorilla, the men, the bananas, the score and the clock.
//   const m = new Match({ gorilla, men, difficulty, seed });  m.listen((name, data) => ...);
//   m.start();  every frame: m.input = {...}; m.step(dt);  on a button: m.act('punch')
// The view reads positions and bone matrices, and reacts to events. It never changes anything in here.
import { Gorilla } from './gorilla.js';
import { Crowd } from './crowd.js';
import { KO } from './names.js';
import { PLANS } from './mind.js';
import * as R from './rules.js';
import { clamp, rnd, random, pick, wrap, seedRng, rngState } from './math.js';
const { sin, cos, hypot, atan2, max, min, abs } = Math, { MOVES, GORILLA, MEN, MATCH, BANANA, COMBO } = R;
const o3 = new Float32Array(3);

export class Match {
  // gorilla: { joints, matrices }, men: { variants: [{ joints }], matrices, row(i) }
  constructor({ gorilla, men, difficulty = 'normal', seed = 1 }) {
    this.hooks = this.makeHooks(); this.fans = []; this.input = { mx: 0, mz: 0, run: false, aim: 0, pitch: 0 }; seedRng(seed); this.g = new Gorilla(gorilla); this.crowd = new Crowd(men); this.reset({ difficulty, seed });
  }
  listen(fn) { this.fans.push(fn); }
  emit(name, data = {}) { for (const f of this.fans) f(name, data); }
  reset({ difficulty = this.difficulty, seed = this.seed } = {}) {
    this.difficulty = R.DIFFICULTY[difficulty] ? difficulty : 'normal'; this.diff = R.DIFFICULTY[this.difficulty]; this.seed = seed; seedRng(seed); this.g.reset(); this.crowd.reset(this.diff); this.rng = rngState();
    this.mode = 'ready'; this.t = 0; this.endT = 0; this.combo = 0; this.comboT = 0; this.want = null; this.wantT = 0; this.rescue = 0; this.wave = ''; this.bananas = []; this.bananaId = 0; this.thinkT = 0; this.lastWhy = ''; 
    this.stats = { t: 0, kos: 0, how: {}, combo: 0, grabs: 0, thrown: 0, bananas: 0, rescued: 0, hurt: 0, score: 0, won: false, hp: GORILLA.hp };
  }
  start() { this.mode = 'intro'; this.endT = 0; this.g.start('roar'); this.emit('start'); }
  get left() { return this.crowd.left; }

  // A button press. Returns '' if the move started, otherwise why not ("busy" presses are remembered for a moment)
  act(button) {
    if (this.mode !== 'play') return 'not playing'; const g = this.g, move = R.resolve(button, g), no = R.refusal(move, g);
    if (no) { if ((no === 'busy' || no === 'airborne') && (button === 'punch' || button === 'grab')) { this.want = button; this.wantT = MATCH.buffer; } return no; }
    if (move === 'punch') g.side = -g.side; if (move === 'leap') g.stam -= GORILLA.leapCost; if (move === 'shake') g.shakeCd = MOVES.shake.cooldown; if (move === 'roar') { if (g.holding) this.hooks.release(); g.roarCd = MOVES.roar.cooldown; }
    g.start(move); return '';
  }

  step(dt) {
    const outside = rngState(); seedRng(this.rng); this.t += dt; const { g, crowd, input } = this, play = this.mode === 'play';
    if (!play) { this._i ||= { mx: 0, mz: 0, run: false, aim: 0 }; this._i.aim = input.aim; }
    const inp = play ? input : this._i, aim = inp.aim;
    if (play) { this.stats.t += dt; g.hp = min(GORILLA.hp, g.hp + GORILLA.regen * dt); this.rescue = max(0, this.rescue - MEN.rescueFade * dt); const w = R.waveAt(crowd.t - this.t0)[0]; if (w !== this.wave) { this.wave = w; this.emit('wave', { name: w }); } }
    if (this.wantT > 0) { this.wantT -= dt; if (!g.busy() && !g.air) { this.wantT = 0; this.act(this.want); } }
    // punches lean towards the nearest man you are roughly looking at
    if (g.act === 'punch') { if (g.at < .15) { let b = null, bs = 1e9; for (const m of crowd.men) { if (!crowd.standing(m)) continue; const a = wrap(atan2(m.x - g.x, m.z - g.z) - aim), d = hypot(m.x - g.x, m.z - g.z), s = d + abs(a) * 2; if (d < 3.6 && abs(a) < .9 && s < bs) { bs = s; b = a; } } this.assist = b === null ? aim : aim + b * .8; } inp.aim = this.assist ?? aim; } this.aimed = inp.aim;
    g.load = 0; for (const s of crowd.seat) if (s >= 0) g.load++;
    g.update(dt, inp, this.hooks); inp.aim = aim; crowd.update(dt, g, this.hooks, this.mode); if (g.holding) { g.fistPos(1, o3); crowd.holdAt(g.holding, o3); }
    for (const b of this.bananas) b.t += dt; if (play && g.y < .6) { const i = this.bananas.findIndex(b => b.t > .5 && hypot(b.x - g.x, b.z - g.z) < 1.9); if (i >= 0) { const [b] = this.bananas.splice(i, 1); g.hp = min(GORILLA.hp, g.hp + BANANA.heal); this.stats.bananas++; if (!g.act) g.start('eat'); this.emit('eat', b); } }
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; } this.thinkT -= dt;
    if (this.mode === 'intro') { this.endT += dt; if (this.endT > MATCH.introTime) { this.mode = 'play'; this.t0 = crowd.t; crowd.t0 = crowd.t; this.emit('fight'); } }
    else if (this.mode === 'won' || this.mode === 'lost') { const p = this.endT; this.endT += dt; if (this.mode === 'won' && p < MATCH.victoryRoar && this.endT >= MATCH.victoryRoar) { g.start('roar'); this.emit('victory'); } if (p < MATCH.endDelay && this.endT >= MATCH.endDelay) this.emit('over', { won: this.mode === 'won' }); }
    this.rng = rngState(); seedRng(outside);
  }
  finish(won) { const s = this.stats; if (this.mode !== 'play') return; this.mode = won ? 'won' : 'lost'; this.endT = 0; s.won = won; s.hp = max(0, this.g.hp); s.score = R.finalScore(s); s.rank = R.rank(s.score); this.emit(won ? 'won' : 'lost', s); }

  makeHooks() { const self = this, H = {
    step(i, gallop) { self.emit('step', { limb: i, gallop }); },
    beat() { self.emit('beat'); },
    // called on every frame a fist is dangerous; each man can be hit once per swing
    fist(i, _, club) {
      const { g, crowd } = self, M = club ? MOVES.club : MOVES.punch; if (!g.hitSet.has('w')) { g.hitSet.add('w'); g.count = 0; self.emit('swing', { club: !!club }); } g.fistPos(i, o3); const [x, y, z] = o3, f = self.aimed ?? g.yaw, hits = [];
      for (const m of crowd.men) { if (g.count >= M.maxMen) break; if (m === g.holding || g.hitSet.has(m.i) || m.state === 'climb' || m.state === 'ko' && crowd.rag.asleep(m.i) && !club) continue; const dx = m.cx - x, dz = m.cz - z, gx = m.cx - g.x, gz = m.cz - g.z; if (dx*dx + dz*dz > M.reach * M.reach || m.cy > 2.5 || gx*sin(g.yaw) + gz*cos(g.yaw) < -.2) continue;
        g.hitSet.add(m.i); const was = m.state !== 'ko', big = rnd(.85, 1.25), side = club ? 9 : g.side * -2.5; const dmg = g.count ? M.splash : M.dmg; if (was) { g.count++; hits.push(m); } crowd.hit(m, sin(f) * 14 * big + cos(f) * side + gx * .8, rnd(3.5, 7.5), cos(f) * 14 * big - sin(f) * side + gz * .8, dmg, club ? 'club' : 'punch', H, rnd(-9, 9)); }
      if (hits.length) { if (club && g.holding && !g.hitSet.has('c')) { g.hitSet.add('c'); g.holding.clubbed++; } self.emit('impact', { men: hits, club: !!club }); } },
    grab() { const { g, crowd } = self, m = crowd.grab(g, self.input.aim); if (m) { g.holding = m; m.clubbed = 0; self.rescue = 0; self.stats.grabs++; } self.emit(m ? 'grab' : 'grabMiss', { man: m }); },
    release() { const { g, crowd, input } = self, m = g.holding; if (!m) return; g.holding = null; const a = input.aim, v = MOVES.throw.speed; self.stats.thrown++; crowd.release(m, sin(a) * v, clamp(4.8 - (input.pitch || 0) * 9, 2, 11), cos(a) * v, H); self.emit('throw', { man: m }); },
    jump() { const { g, input } = self, go = input.mx || input.mz, a = go ? atan2(input.mx, input.mz) : g.yaw, k = go ? (input.run ? 9 : 6.5) : 2; g.vy = 9.4; g.vx = sin(a) * k; g.vz = cos(a) * k; self.emit('jump'); },
    slam() { const { g, crowd } = self, S = MOVES.slam, x = g.x + sin(g.yaw) * .9, z = g.z + cos(g.yaw) * .9; let n = 0; self.emit('slam', { x, z }); for (const m of crowd.men) { if (m === g.holding || m.state === 'climb' || m.cy > 2) continue; const dx = m.cx - x, dz = m.cz - z, d = hypot(dx, dz) + .01, dmg = R.slamDamage(d); if (!dmg) continue; const k = 1 - d / S.radius; if (crowd.hit(m, dx/d * (5 + k*9), 4 + k*8, dz/d * (5 + k*9), dmg, 'slam', H, rnd(-7, 7))) n++; } self.emit('slammed', { kos: n }); },
    roar() { const { g, crowd } = self, n = self.mode === 'play' ? crowd.scare(g.x, g.z, MOVES.roar) : 0; self.emit('roar', { scared: n }); },
    shake() { const { g, crowd } = self; let n = 0; for (const m of crowd.men) if (m.state === 'climb') { const a = atan2(m.cx - g.x, m.cz - g.z) + rnd(-.5, .5), s = rnd(7, 12); crowd.hit(m, sin(a) * s, rnd(4, 8), cos(a) * s, MOVES.shake.dmg, 'shake', H, rnd(-12, 12)); m.thrown = true; n++; } self.emit('shake', { men: n }); },
    climb(m) { self.emit('climb', { man: m }); },
    hurt(m, how) { const { g } = self; if (self.mode !== 'play' || g.dead) return; const d = R.damageToGorilla(MEN[how], g.act, self.diff); g.hp -= d; g.hurt = 1; self.stats.hurt += d; m.mind.cheer(.06); self.emit('hurt', { man: m, how, damage: d });
      if (g.hp <= 0) { g.hp = 0; g.dead = true; g.act = null; if (g.holding) H.release(); for (const q of self.crowd.men) if (q.state === 'climb') self.crowd.hit(q, rnd(-3, 3), 3, rnd(-3, 3), 0, 'shake', H); self.finish(false); return; }
      if (g.holding && how !== 'climber' && g.act !== 'throw' && ++self.rescue >= MEN.rescueHits) { const v = g.holding; g.holding = null; self.rescue = 0; self.crowd.drop(v); if (g.act === 'club') g.act = null; self.stats.rescued++; self.emit('rescued', { man: v, by: m }); } },
    trample(m) { self.emit('trample', { man: m }); },
    hit(m, how) { self.emit('hit', { man: m, how }); },
    bowl(m, q) { self.emit('bowl', { thrown: m, victim: q, count: m.bowl || 0 }); },
    thud(m, speed, x, z) { self.emit('thud', { man: m, speed, x, z }); },
    dodge(m, threat) { self.emit('dodge', { man: m, threat }); H.mind(m, 'dodge', m.mind.why); },
    plan(name) { self.emit('plan', { name, label: PLANS[name].label }); },
    rally(m) { self.emit('rally', { man: m }); },
    // the kill feed also reports decisions, but only the funny ones, and not too many
    mind(m, act, why) { if (act === 'hold' || act === 'taunt' || act === 'charge' && random() < .8 || self.thinkT > 0 || why === self.lastWhy) return; self.thinkT = 2.6; self.lastWhy = why; self.emit('thought', { man: m, act, why }); },
    ko(m, how) { const s = self.stats, left = self.crowd.left; if (self.mode !== 'play') return; s.kos++; s.how[how] = (s.how[how] || 0) + 1; self.combo++; self.comboT = COMBO.time; s.combo = max(s.combo, self.combo); s.score += R.koScore(how, self.combo); self.emit('ko', { man: m, how, line: pick(KO[how] || KO.punch), left, combo: self.combo });
      if (R.bananaDue(MATCH.men - left, left, self.bananas.length)) { const a = rnd(6.28), r = rnd(4, 8), x = self.g.x + sin(a) * r, z = self.g.z + cos(a) * r, k = min(1, 15 / hypot(x, z)), b = { id: ++self.bananaId, x: x * k, z: z * k, t: 0 }; self.bananas.push(b); self.emit('banana', b); }
      if (left === 0) self.finish(true); },
  }; return H; }
}
