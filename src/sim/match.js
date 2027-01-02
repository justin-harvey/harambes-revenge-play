// A whole match with no graphics: owns the gorilla, the men, the bananas, the score and the clock.
//   const m = new Match({ gorilla, men, difficulty, seed });  m.listen((name, data) => ...);
//   m.start();  every frame: m.input = {...}; m.step(dt);  on a button: m.act('punch')
// Modes (docs/RULES.md "Modes"): kind 'classic' | 'daily' | 'endless'. Anything from outside (today's date, remembered
// rivals) comes in as plain options; what the view should remember goes out in m.stats (stats.rivals).
// The view reads positions and bone matrices, and reacts to events. It never changes anything in here.
import { Gorilla } from './gorilla.js?v=8759b28';
import { Crowd } from './crowd.js?v=8759b28';
import { Street } from './street.js?v=8759b28';
import { Pit } from './pit.js?v=8759b28';
import { KO, PENGUIN_KO } from './names.js?v=8759b28';
import { PLANS, Mind } from './mind.js?v=8759b28';
import { makeNames } from './names.js?v=8759b28';
import { NB } from './skeleton.js?v=8759b28';
import * as R from './rules.js?v=8759b28';
import { clamp, rnd, random, pick, wrap, seedRng, rngState } from './math.js?v=8759b28';
const { sin, cos, hypot, atan2, max, min, abs } = Math, { MOVES, GORILLA, MEN, MATCH, BANANA, COMBO } = R;
const o3 = new Float32Array(3), o2 = new Float32Array(2), OFFSTAGE = 200; // benched endless men wait this far away, hidden
// what the feed says about rivals and reinforcements; picked by grudge or wave number, never by dice
export const RIVAL_BACK = ['is back. He brought a friend.', 'is back, and he has been practising.', 'is back. He says it is personal now.', 'is back. His wife has stopped asking.'];
export const RIVAL_DONE = ['has retired from the rivalry', 'will not be back. Probably.', 'is taking up golf instead', 'has finally let it go'];
export const REINFORCE = ['{n} more men heard about this', '{n} more men from the group chat', '{n} men who took the afternoon off', 'Somebody posted about it. {n} more men', '{n} men who said they could do better'];
// the daily crowd: the same UTC date gives the same seed everywhere (FNV-1a)
export const dailySeed = date => { let h = 2166136261; for (const ch of 'daily:' + date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) || 1; };
const cleanRivals = a => (Array.isArray(a) ? a : []).filter(r => r && typeof r.name === 'string' && r.name.trim()).slice(0, R.RIVALS.keep).map(r => ({ name: r.name.trim().slice(0, R.RIVALS.nameMax), variant: max(0, r.variant | 0), grudge: max(1, r.grudge | 0) }));
const num = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','), mmss = t => (t / 60 | 0) + ':' + String(t % 60 | 0).padStart(2, '0');
// one plain-text line to paste anywhere: Harambe's Revenge · Daily 2026-12-31 · Won 1:34 · 82 hp · 24,310 pts · Silverback
export function resultLine(s) {
  const C = R.CROWDS[s.crowd] || R.CROWDS.men, p = ["Harambe's Revenge", s.level && s.level !== R.FIGHT_LEVEL ? R.LEVELS[s.level]?.label : s.crowd && s.crowd !== 'men' ? 'vs ' + C.label : ''], how = s.won ? [(s.escaped ? 'Escaped ' : 'Won ') + mmss(s.t), Math.round(s.hp) + ' hp'] : ['Lost ' + mmss(s.t), s.left + ' ' + (R.LEVELS[s.level]?.word || C.word) + ' left'];
  if (s.kind === 'endless') p.push('Endless', R.DIFFICULTY[s.difficulty]?.label, 'Wave ' + (s.waves + 1), s.kos + ' flattened', mmss(s.t)); else if (s.kind === 'daily') p.push('Daily ' + s.date, ...how); else p.push(R.DIFFICULTY[s.difficulty]?.label, ...how);
  p.push(num(s.total || s.score) + ' pts', s.rank || R.rank(s.total || s.score)); return p.filter(Boolean).join(' · ');
}

export class Match {
  // gorilla: { joints, matrices }. crowds: { men: pack, penguins: pack }, each { variants: [{ joints }], matrices, row(i) }; the
  // level says which one is in the fight (R.LEVELS). The older form, men: pack with crowd: its kind, still works, and puts
  // that crowd in the level 1 clearing (the penguin pilot, ?crowd=penguins).
  // beasts: the dinosaurs' skeletons (assets/dinos.json animals), for the museum basement
  constructor({ gorilla, men, crowds = {}, beasts = [], difficulty = 'normal', seed = 1, kind = 'classic', date = '', rivals = [], crowd = 'men', level = R.FIGHT_LEVEL }) {
    this.hooks = this.makeHooks(); this.fans = []; this.input = { mx: 0, mz: 0, run: false, aim: 0, pitch: 0 }; this.packs = { ...(men ? { [crowd]: men } : {}), ...crowds }; this.pilot = men && crowd !== 'men' ? crowd : '';
    this.animals = beasts; this.crowds = {}; this.carry = { score: 0, kos: 0, t: 0 }; seedRng(seed); this.g = new Gorilla(gorilla); this.reset({ difficulty, seed, kind, date, rivals, level });
  }
  // the crowd for a kind, built the first time it is needed (its pack must have been given)
  crowdFor(kind) { if (!this.crowds[kind]) { const p = this.packs[kind]; if (!p) throw new Error('no ' + kind + ' pack was given to the match'); this.crowds[kind] = new Crowd(p, MATCH.men, kind); } return this.crowds[kind]; }
  listen(fn) { this.fans.push(fn); }
  emit(name, data = {}) { for (const f of this.fans) f(name, data); }
  reset({ difficulty = this.difficulty, seed = this.seed, kind = this.kind, date = this.date, rivals = this.rivalsIn, level = this.level, carry = null } = {}) {
    this.kind = R.MODES[kind] ? kind : 'classic'; this.level = R.MODES[this.kind].levels ? R.fightLevelOf(level) : R.FIGHT_LEVEL; this.L = R.LEVELS[this.level]; this.carry = carry || { score: 0, kos: 0, t: 0 };
    this.crowd = this.crowdFor(this.level === R.FIGHT_LEVEL ? this.pilot || this.L.crowd : this.L.crowd); this.crowdKind = this.crowd.kind; const K = R.MODES[this.kind], endless = this.kind === 'endless'; this.date = String(date || ''); this.rivalsIn = cleanRivals(rivals); this.rivals = []; this.waveN = 0; this.waveT = 0;
    if (K.difficulty) difficulty = K.difficulty; if (this.kind === 'daily') seed = dailySeed(this.date);
    this.difficulty = R.DIFFICULTY[difficulty] ? difficulty : 'normal'; this.diff = endless ? { ...R.DIFFICULTY[this.difficulty] } : R.DIFFICULTY[this.difficulty]; this.seed = seed; seedRng(seed); this.g.reset(); this.crowd.reset(this.diff, this.L); this.arrive(); this.runOn(); this.pitOn();
    if (endless) this.bench(); if (K.rivals !== false && this.crowd.K.rivals) this.placeRivals(); this.rng = rngState();
    this.mode = 'ready'; this.t = 0; this.endT = 0; this.combo = 0; this.comboT = 0; this.want = null; this.wantT = 0; this.rescue = 0; this.wave = ''; this.bananas = []; this.bananaId = 0; this.thinkT = 0; this.lastWhy = ''; 
    this.doorT = 0; this.stats = { level: this.level, total: 0, escaped: false, t: 0, kos: 0, how: {}, combo: 0, grabs: 0, thrown: 0, bananas: 0, rescued: 0, hurt: 0, score: 0, won: false, hp: GORILLA.hp,
      kind: this.kind, crowd: this.crowdKind, difficulty: this.difficulty, date: this.date, waves: 0, men: this.crowd.left, left: this.crowd.left, rivals: this.rivalsIn.map(r => ({ ...r })), rival: '' };
    if (this.street) Object.assign(this.stats, { outrun: 0, side: '', stalled: false, par: R.STREET.par, cars: 0, wrecks: 0, carsThrown: 0 });
    if (this.pit) Object.assign(this.stats, { beasts: 0, men: this.pit.left, left: this.pit.left });
  }
  // a level with `run` (the street): he always goes forward, inside the street's edges, and the street places the men. Otherwise none of it
  runOn() { const g = this.g, c = this.crowd, on = !!this.L.run, S = R.STREET;
    if (on) { this.street ||= new Street(); this.street.reset(c); g.run = { pace: S.pace[0], side: S.side, roof: S.roof }; } else this.street = null;
    g.bound = on ? q => this.street.bound(q) : null; g.floorAt = on ? (x, z) => this.street.floorAt(x, z, g.y) : null; c.bound = on ? m => this.street.boundMan(m) : null; c.home = on; }
  // a level with beasts (the museum basement): the men are benched, the pit is round, and the pit runs the beasts and the lift
  pitOn() { const g = this.g; if (!this.L.beasts) { this.pit = null; return; } this.pit ||= new Pit(this.animals); this.pit.reset(this);
    const lim = R.PIT.arena - .7; g.bound = q => { const r = hypot(q.x, q.z); if (r > lim) { q.x *= lim / r; q.z *= lim / r; } }; g.floorAt = null; }
  // a level with a drop: he comes in from above, facing the door
  arrive() { const L = this.L, g = this.g; g.grip = L.grip ?? 1; if (!L.start) return; g.x = L.start[0]; g.z = L.start[1]; g.yaw = atan2(L.door.x - g.x, L.door.z - g.z); g.y = L.drop; g.vy = 0; g.air = true; }
  // the next level of a run, once this one is won: he keeps his score and at least hpFloor of his health. False if there is none
  next() { const L = this.L; if (this.mode !== 'won' || !L.next || !R.MODES[this.kind].levels) return false; const s = this.stats, hp = this.g.hp, c = this.carry;
    this.reset({ level: L.next, seed: this.seed + 1, carry: { score: c.score + s.score, kos: c.kos + s.kos, t: c.t + s.t } }); this.g.hp = max(this.L.hpFloor || 0, hp); return true; }
  // endless: only the first few are in the clearing at the bell; the rest wait offstage as reinforcements
  bench() { const c = this.crowd; for (const m of c.men) if (m.i >= R.ENDLESS.start) { m.state = 'ko'; m.hidden = true; m.x = m.cx = OFFSTAGE; m.z = m.cz = 0; c.left--; } }
  // rivals take the place of a man with the same body, keep their name, and arrive with a little extra nerve
  placeRivals() { const men = this.crowd.men, nv = this.crowd.rig.variants.length, free = q => q.state !== 'ko' && !q.rival;
    for (const r of this.rivalsIn) { const m = men.find(q => free(q) && q.variant === r.variant % nv) || men.find(free); if (!m) continue; const x = { ...r, i: m.i, beaten: false }, b = R.rivalNerve(r.grudge); m.rival = x; m.name = r.name; m.mind.nerve = min(1, m.mind.nerve + b); m.mind.morale = min(1, m.mind.morale + b); this.rivals.push(x); } }
  // endless: bring back men who are out of the fight (the benched first, then the furthest bodies) as fresh men from the treeline
  reinforce() { const c = this.crowd, g = this.g, E = R.ENDLESS, n = this.waveN + 1, pool = c.men.filter(m => m.state === 'ko' && (m.hidden || !c.rag.on[m.i] || c.rag.asleep(m.i)));
    const k = min(R.endlessSize(n, c.left), pool.length); if (!k) { this.waveT = E.breather; return; } this.waveN = n; this.waveT = R.endlessGap(n + 1);
    const far = m => m.hidden ? 1e9 : hypot(m.cx - g.x, m.cz - g.z); pool.sort((a, b) => far(b) - far(a) || a.i - b.i); const base = R.DIFFICULTY[this.difficulty], k2 = R.endlessRamp(n); this.diff.dmg = base.dmg * k2; this.diff.pressure = base.pressure * k2;
    const names = makeNames(c.n, c.kind), a0 = rnd(6.28), came = pool.slice(0, k); came.forEach((m, j) => { const a = a0 + rnd(-E.spread, E.spread); this.revive(m, sin(a) * E.entry, cos(a) * E.entry, names[j]); });
    this.stats.waves = n; this.stats.men += k; this.emit('reinforce', { wave: n, count: k, men: came, line: REINFORCE[(n - 1) % REINFORCE.length].replace('{n}', k).replace(/\bmen\b/, c.K.word) }); }
  revive(m, x, z, name) { const c = this.crowd, i = m.i, role = m.mind.role; c.rag.leave(i); c.E.fill(0, i * NB * 3, (i + 1) * NB * 3);
    Object.assign(m, { name, mind: new Mind(role), x, z, cx: x, cy: 1, cz: z, yaw: atan2(-x, -z), vx: 0, vz: 0, state: 'ring', clip: 'walk', hp: MEN.toughness[role] * c.K.tough, timer: rnd(1, 3), hidden: false, settled: false, flying: false, thrown: false, wasKo: false, bowl: 0, bowled: 0, jaw: 0, act: 0, up: 0, seatId: -1, climber: false, hitT: 0, rival: null, dealt: 0,
      sq: null, mate: null, boostFor: null, boost: null, ready: false, lift: 0 }); c.left++; }   // stream C's teamwork links: a fresh man belongs to no squad or boost
  start() { this.mode = 'intro'; this.endT = 0; if (!this.g.air) this.g.start('roar'); this.emit('start', { level: this.level }); }
  get left() { return this.pit ? this.pit.left : this.crowd.left; }

  // A button press. Returns '' if the move started, otherwise why not ("busy" presses are remembered for a moment)
  act(button) {
    if (this.mode !== 'play') return 'not playing'; const g = this.g, move = R.resolve(button, g), no = R.refusal(move, g);
    if (no) { if ((no === 'busy' || no === 'airborne') && (button === 'punch' || button === 'grab')) { this.want = button; this.wantT = MATCH.buffer; } return no; }
    if (move === 'punch') g.side = -g.side; if (move === 'leap') g.stam -= GORILLA.leapCost; if (move === 'shake') g.shakeCd = MOVES.shake.cooldown; if (move === 'roar') { if (g.holding) this.hooks.release(); if (g.holdingCar && this.street) this.street.releaseCar(this, true); g.roarCd = MOVES.roar.cooldown; }
    if (move === 'grab' && this.street && !g.holding && !g.holdingCar) {
      const hitCar = this.street.findCar(g, this.input.aim);
      if (hitCar) {
        const fx = sin(this.input.aim), fz = cos(this.input.aim); let manD = 1e9;
        for (const m of this.crowd.men) { if (m.state === 'climb' || m.state === 'jump' || m.state === 'held' || m.hidden) continue; const dx = m.x - g.x, dz = m.z - g.z, d = hypot(dx, dz), f = (dx * fx + dz * fz) / (d + 1e-4); if (d <= MOVES.grab.reach && f >= MOVES.grab.cone && d < manD) manD = d; }
        if (hitCar.d < manD + .6) { this.street.grabCar(this, hitCar.car); g.start('grabCar'); return ''; }
      }
    }
    g.start(move); return '';
  }

  step(dt) {
    const outside = rngState(); seedRng(this.rng); this.t += dt; const { g, crowd, input } = this, play = this.mode === 'play';
    if (!play) { this._i ||= { mx: 0, mz: 0, run: false, aim: 0 }; this._i.aim = input.aim; }
    const inp = play ? input : this._i, aim = inp.aim;
    if (play) { this.stats.t += dt; g.hp = min(GORILLA.hp, g.hp + GORILLA.regen * dt); this.rescue = max(0, this.rescue - MEN.rescueFade * dt); const w = R.waveAt(crowd.t - this.t0)[0]; if (w !== this.wave) { this.wave = w; this.emit('wave', { name: w }); } if (this.kind === 'endless' && (this.waveT -= dt) <= 0) this.reinforce(); if (this.L.door && !this.pit) this.atDoor(dt); }
    if (this.wantT > 0) { this.wantT -= dt; if (!g.busy() && !g.air) { this.wantT = 0; this.act(this.want); } }
    // punches lean towards the nearest man you are roughly looking at
    if (g.act === 'punch') { if (g.at < .15) { let b = null, bs = 1e9; for (const m of crowd.men) { if (!crowd.standing(m)) continue; const a = wrap(atan2(m.x - g.x, m.z - g.z) - aim), d = hypot(m.x - g.x, m.z - g.z), s = d + abs(a) * 2; if (d < 3.6 && abs(a) < .9 && s < bs) { bs = s; b = a; } } if (this.pit && b === null) b = this.pit.assist(g, aim); this.assist = b === null ? aim : aim + b * .8; } inp.aim = this.assist ?? aim; } this.aimed = inp.aim;
    g.load = 0; for (const s of crowd.seat) if (s >= 0) g.load++; if (this.street) g.drag = this.street.drag(g, crowd);
    g.update(dt, inp, this.hooks); inp.aim = aim; if (!this.pit) crowd.update(dt, g, this.hooks, this.mode); /* in the pit the men are all upstairs */ if (g.holding) { g.fistPos(1, o3); crowd.holdAt(g.holding, o3); } if (g.holdingCar && this.street) this.street.holdCar(g);
    if (this.street) this.street.step(this, dt);
    if (this.pit) this.pit.step(this, dt);
    for (const b of this.bananas) b.t += dt; if (play && g.y < .6) { const i = this.bananas.findIndex(b => b.t > .5 && hypot(b.x - g.x, b.z - g.z) < 1.9); if (i >= 0) { const [b] = this.bananas.splice(i, 1); g.hp = min(GORILLA.hp, g.hp + BANANA.heal); this.stats.bananas++; if (!g.act && !g.holdingCar) g.start('eat'); this.emit('eat', b); } }
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; } this.thinkT -= dt;
    if (this.mode === 'intro') { this.endT += dt; if (this.endT > MATCH.introTime) { this.mode = 'play'; this.t0 = crowd.t; crowd.t0 = crowd.t; this.emit('fight'); this.waveT = R.endlessGap(1); for (const r of this.rivals) this.emit('rival', { man: crowd.men[r.i], grudge: r.grudge, line: RIVAL_BACK[min(r.grudge, RIVAL_BACK.length) - 1] }); } }
    else if (this.mode === 'won' || this.mode === 'lost') { const p = this.endT; this.endT += dt; if (this.mode === 'won' && p < MATCH.victoryRoar && this.endT >= MATCH.victoryRoar) { g.start('roar'); this.emit('victory'); } if (p < MATCH.endDelay && this.endT >= MATCH.endDelay) this.emit('over', { won: this.mode === 'won' }); }
    this.rng = rngState(); seedRng(outside);
  }
  // damage from anything that is not a man (the street's traffic): the same end as a blow, if it is the last straw
  wound(d) { const g = this.g; if (this.mode !== 'play' || g.dead) return; g.hp -= d; g.hurt = 1; this.stats.hurt += d;
    if (g.hp <= 0) { g.hp = 0; g.dead = true; g.act = null; if (g.holding) this.hooks.release(); if (g.holdingCar && this.street) this.street.releaseCar(this, true); for (const q of this.crowd.men) if (q.state === 'climb') this.crowd.hit(q, rnd(-3, 3), 3, rnd(-3, 3), 0, 'shake', this.hooks); this.finish(false); } }
  // a door level: he is out when he reaches it and nobody is standing in the doorway
  atDoor(dt) { const g = this.g, D = this.L.door; this.doorT -= dt; if (g.air || hypot(g.x - D.x, g.z - D.z) > D.reach) return; const n = this.crowd.inDoorway();
    if (!n) { this.stats.escaped = true; this.emit('escaped'); this.finish(true); } else if (this.doorT <= 0) { this.doorT = 2.5; this.emit('blocked', { count: n }); } }
  finish(won) { const s = this.stats; if (this.mode !== 'play') return; this.mode = won ? 'won' : 'lost'; if (this.street) { this.g.run = null; s.d = this.street.d; } this.endT = 0; s.won = won; s.hp = max(0, this.g.hp); s.score = R.finalScore(s); s.total = this.carry.score + s.score; s.rank = R.rank(s.total); s.left = this.pit ? this.pit.left : this.crowd.left; this.rivalsOut(won); this.emit(won ? 'won' : 'lost', s); }
  // what the view should remember: beaten rivals retire, survivors hold a bigger grudge, and after a loss the man who hurt him most joins them
  rivalsOut(won) { const s = this.stats; let out = this.rivalsIn.map(r => { const x = this.rivals.find(p => p.name === r.name); return !x ? { ...r } : x.beaten ? null : { ...r, grudge: r.grudge + (won ? 0 : 1) }; }).filter(Boolean);
    if (!won) { let b = null; for (const m of this.crowd.men) if (m.state !== 'ko' && !m.rival && (m.dealt || 0) > (b?.dealt || 0)) b = m; if (b) { s.rival = b.name; out = [{ name: b.name, variant: b.variant, grudge: 1 }, ...out.filter(r => r.name !== b.name)]; } }
    s.rivals = out.slice(0, R.RIVALS.keep); }

  makeHooks() { const self = this, H = {
    step(i, gallop) { self.emit('step', { limb: i, gallop }); },
    beat() { self.emit('beat'); },
    // called on every frame a fist is dangerous; each man can be hit once per swing
    fist(i, _, club) {
      const { g, crowd } = self, M = club ? MOVES.club : MOVES.punch, held = club && g.holding; if (!g.hitSet.has('w')) { g.hitSet.add('w'); g.count = 0; self.emit('swing', { club: !!club }); } g.fistPos(i, o3); const [x, y, z] = o3, f = self.aimed ?? g.yaw, hits = []; let sweet = false;
      for (const m of crowd.men) { if (g.count >= M.maxMen) break; if (m === g.holding || g.hitSet.has(m.i) || m.state === 'climb' || m.state === 'ko' && crowd.rag.asleep(m.i) && !club) continue; const dx = m.cx - x, dz = m.cz - z, gx = m.cx - g.x, gz = m.cz - g.z; if (m.cy > 2.5) continue;
        // a club is a windmill: the swung man's body is the weapon, all the way round the gorilla
        let bs = 0; if (held) { const d = crowd.blade(held, m.cx, m.cz, M.top, o2); if (d < M.body) bs = hypot(o2[0], o2[1]); else if (dx*dx + dz*dz > M.hand * M.hand) continue; }
        else if (dx*dx + dz*dz > M.reach * M.reach || gx*sin(g.yaw) + gz*cos(g.yaw) < -.2) continue;
        g.hitSet.add(m.i); const was = m.state !== 'ko', big = rnd(.85, 1.25), gd = hypot(gx, gz) + 1e-4; const dmg = g.count ? M.splash : M.dmg; if (was) { g.count++; hits.push(m); }
        if (held) { const ox = gx / gd, oz = gz / gd, s = bs > .5, kx = (s ? o2[0] / bs : ox) * (1 - M.out) + ox * M.out, kz = (s ? o2[1] / bs : oz) * (1 - M.out) + oz * M.out, kl = hypot(kx, kz) + 1e-4, sp = clamp(M.push[0] + bs * M.push[1], M.push[0], M.push[2]) * big; if (bs >= M.sweet) sweet = true;
          crowd.hit(m, kx / kl * sp, rnd(3.5, 7.5) + bs * M.lift, kz / kl * sp, dmg, 'club', H, rnd(-9, 9)); }
        else { const side = g.side * -M.sweep; crowd.hit(m, sin(f) * 14 * big + cos(f) * side + gx * .8, rnd(3.5, 7.5), cos(f) * 14 * big - sin(f) * side + gz * .8, dmg, club ? 'club' : 'punch', H, rnd(-9, 9)); } }
      if (self.street) self.street.fist(self, x, y, z, club);   // and any car in the way
      if (self.pit) self.pit.fist(self, x, y, z, club);          // or any beast
      if (hits.length) { if (club && g.holding && !g.hitSet.has('c')) { g.hitSet.add('c'); g.holding.clubbed++; } self.emit('impact', { men: hits, club: !!club, sweet }); } },
    liftCar() { if (self.g.holdingCar) self.emit('carLift', { car: self.g.holdingCar }); },
    releaseCar() { if (self.g.holdingCar && self.street) self.street.releaseCar(self, false); },
    grab() { const { g, crowd } = self, m = crowd.grab(g, self.input.aim); if (m) { g.holding = m; m.clubbed = 0; self.rescue = 0; self.stats.grabs++; } self.emit(m ? 'grab' : 'grabMiss', { man: m }); },
    release() { const { g, crowd, input } = self, m = g.holding; if (!m) return; g.holding = null; const a = input.aim, v = MOVES.throw.speed; self.stats.thrown++; crowd.release(m, sin(a) * v, clamp(4.8 - (input.pitch || 0) * 9, 2, 11), cos(a) * v, H); self.emit('throw', { man: m }); },
    jump() { const { g, input } = self; if (g.run) { g.vy = 9.4; g.vx = clamp(input.mx, -1, 1) * g.run.side * 1.25; g.vz = max(g.vz, g.run.pace); self.emit('jump'); return; }   // on a run a leap carries on forward, steered
      const go = input.mx || input.mz, a = go ? atan2(input.mx, input.mz) : g.yaw, k = go ? (input.run ? 9 : 6.5) : 2; g.vy = 9.4; g.vx = sin(a) * k; g.vz = cos(a) * k; self.emit('jump'); },
    slam() { const { g, crowd } = self, S = MOVES.slam, x = g.x + sin(g.yaw) * .9, z = g.z + cos(g.yaw) * .9; let n = 0; self.emit('slam', { x, z }); for (const m of crowd.men) { if (m === g.holding || m.state === 'climb' || m.cy > 2) continue; const dx = m.cx - x, dz = m.cz - z, d = hypot(dx, dz) + .01, dmg = R.slamDamage(d); if (!dmg) continue; const k = 1 - d / S.radius; if (crowd.hit(m, dx/d * (5 + k*9), 4 + k*8, dz/d * (5 + k*9), dmg, 'slam', H, rnd(-7, 7))) n++; } self.emit('slammed', { kos: n }); if (self.street) self.street.slam(self, x, z); if (self.pit) self.pit.slam(self, x, z); },
    roar() { const { g, crowd } = self, n = self.mode === 'play' ? crowd.scare(g.x, g.z, MOVES.roar) : 0; self.emit('roar', { scared: n }); if (self.pit) self.pit.roar(self); },
    shake() { const { g, crowd } = self; let n = 0; for (const m of crowd.men) if (m.state === 'climb') { const a = atan2(m.cx - g.x, m.cz - g.z) + rnd(-.5, .5), s = rnd(7, 12); crowd.hit(m, sin(a) * s, rnd(4, 8), cos(a) * s, MOVES.shake.dmg, 'shake', H, rnd(-12, 12)); m.thrown = true; n++; } self.emit('shake', { men: n }); },
    climb(m) { self.emit('climb', { man: m }); },
    hurt(m, how) { const { g } = self; if (self.mode !== 'play' || g.dead) return; const d = R.damageToGorilla(MEN[how] * self.crowd.K.dmg, g.act, self.diff); g.hp -= d; g.hurt = 1; self.stats.hurt += d; m.dealt = (m.dealt || 0) + d; m.mind.cheer(.06); self.emit('hurt', { man: m, how, damage: d });
      if (g.hp <= 0) { g.hp = 0; g.dead = true; g.act = null; if (g.holding) H.release(); if (g.holdingCar && self.street) self.street.releaseCar(self, true); for (const q of self.crowd.men) if (q.state === 'climb') self.crowd.hit(q, rnd(-3, 3), 3, rnd(-3, 3), 0, 'shake', H); self.finish(false); return; }
      if (g.holding && how !== 'climber' && g.act !== 'throw' && ++self.rescue >= MEN.rescueHits) { const v = g.holding; g.holding = null; self.rescue = 0; self.crowd.drop(v); if (g.act === 'club') g.act = null; self.stats.rescued++; self.emit('rescued', { man: v, by: m }); } },
    trample(m) { self.emit('trample', { man: m }); },
    hit(m, how) { self.emit('hit', { man: m, how }); },
    bowl(m, q) { self.emit('bowl', { thrown: m, victim: q, count: m.bowl || 0 }); },
    thud(m, speed, x, z) { self.emit('thud', { man: m, speed, x, z }); },
    dodge(m, threat) { self.emit('dodge', { man: m, threat }); H.mind(m, 'dodge', m.mind.why); },
    plan(name) { self.emit('plan', { name, label: PLANS[name].label }); },
    rally(m) { self.emit('rally', { man: m }); },
    coop(name, data) { self.emit(name, data); },   // stream C: crowd.js cooperation events (rescuing, order, rush, leaderless, decoy, boosting, boost), passed straight through
    // the kill feed also reports decisions, but only the funny ones, and not too many
    mind(m, act, why) { if (act === 'hold' || act === 'taunt' || act === 'charge' && random() < .8 || self.thinkT > 0 || why === self.lastWhy) return; self.thinkT = 2.6; self.lastWhy = why; self.emit('thought', { man: m, act, why }); },
    ko(m, how) { const s = self.stats, left = self.crowd.left; if (self.mode !== 'play') return; s.kos++; s.how[how] = (s.how[how] || 0) + 1; self.combo++; self.comboT = COMBO.time; s.combo = max(s.combo, self.combo); s.score += R.koScore(how, self.combo); self.emit('ko', { man: m, how, line: (L => pick(L[how] || L.punch))(self.crowdKind === 'penguins' ? PENGUIN_KO : KO), left, combo: self.combo });
      if (m.rival && !m.rival.beaten) { m.rival.beaten = true; self.emit('rival', { man: m, grudge: m.rival.grudge, line: RIVAL_DONE[min(m.rival.grudge, RIVAL_DONE.length) - 1], done: true }); }
      if (R.bananaDue(self.kind === 'endless' || self.street ? s.kos : MATCH.men - left, left, self.bananas.length)) { let b; if (self.street) b = { id: ++self.bananaId, ...self.street.bananaSpot(self.g), t: 0 }; else { const a = rnd(6.28), r = rnd(4, 8), x = self.g.x + sin(a) * r, z = self.g.z + cos(a) * r, k = min(1, 15 / hypot(x, z)); b = { id: ++self.bananaId, x: x * k, z: z * k, t: 0 }; } self.bananas.push(b); self.emit('banana', b); }
      if (left === 0 && !self.street) { if (self.kind === 'endless') self.waveT = min(self.waveT, R.ENDLESS.breather); else if (self.L.door) self.emit('cleared'); else self.finish(true); } },
  }; return H; }
}
