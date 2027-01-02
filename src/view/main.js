import * as THREE from 'three';
import { loadPack } from './rig.js?v=db918de'; import { CrowdMesh, loadAtlases } from './menmesh.js?v=db918de'; import { PenguinMesh } from './penguinmesh.js?v=db918de'; import { GorillaMesh, loadGorillaTex } from './gorillamesh.js?v=db918de'; import { dress, muddy } from './dress.js?v=db918de';
import { buildWorld } from './world.js?v=db918de'; import { buildGlacier } from './glacier.js?v=db918de'; import { buildStreet } from './street.js?v=db918de'; import { buildTraffic } from './traffic.js?v=db918de'; import { buildWrecks } from './wrecks.js?v=db918de'; import { Pedestrians } from './pedestrians.js?v=db918de'; import { buildPit } from './pit.js?v=db918de'; import { buildBeasts } from './beasts.js?v=db918de'; import { loadNativeAnimalPack } from './animalmesh.js?v=db918de'; import { buildZooWorld } from './zooworld.js?v=db918de'; import { Debris } from './debris.js?v=db918de'; import { Fx } from './fx.js?v=db918de'; import { Post } from './post.js?v=db918de'; import { Audio } from './audio.js?v=db918de'; import { loadEnv } from './env.js?v=db918de';
import { Match, resultLine } from '../sim/match.js?v=db918de'; import { ZooLevel } from '../sim/zoo.js?v=db918de'; import { DIFFICULTY, GORILLA, MATCH, MOVES, MODES, CROWDS, LEVELS, FIGHT_LEVEL, STREET, PIT } from '../sim/rules.js?v=db918de';
import { BEAST_NAME } from '../sim/names.js?v=db918de';
import { clamp, damp, lerp, vrnd as rnd, smooth } from '../sim/math.js?v=db918de';
// Presentation only: reads the match, reacts to its events, sends it input. Nothing in src/view decides who wins.
const $ = id => document.getElementById(id), { sin, cos, hypot, atan2, max, min, PI } = Math, body = document.body, qs = new URLSearchParams(location.search), TEST = qs.has('test');
const touch = matchMedia('(pointer:coarse)').matches && !matchMedia('(pointer:fine)').matches || qs.has('touch'); body.classList.toggle('touch', touch); const calm = matchMedia('(prefers-reduced-motion:reduce)').matches; const NO_PED = qs.has('noped');
const Q = touch ? { grass: 2600, leaves: 620, plants: 46, shadow: 1024, shells: 11, near: 9, maxH: 560, groundSeg: 80, clods: 240, tufts: 48 } : { grass: 7000, leaves: 1150, plants: 74, shadow: 2048, shells: 20, near: 14, maxH: 900, groundSeg: 120, clods: 520, tufts: 96 };
const canvas = $('c'), R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, .08, 130), post = new Post(R), audio = new Audio();
let M, world, jungle, glacier, street, pitW, beasts, traffic, wrecks, peds, zooWorld, zoo, meshes = {}, debris, g, gm, crowd, men, fx, trans = 0, cardNext = 0, again = null, mode = 'title', pausedFrom = 'play', zooWinT = 0, difficulty = 'normal', T = 0, slow = 1, slowT = 0, freeze = 0, trauma = 0, punch = 0, hurtV = 0, endT = 0, mud = 0, best = 0, resH = min(Q.maxH, 720), fovK = 0, airPeak = 0, impactVy = 0;
const C = { yaw: PI, pitch: .16, x: 0, y: 2.2, z: 0, d: 5.4 }, keys = {}, foc = new THREE.Vector4(), frustum = new THREE.Frustum(), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), o3 = new Float32Array(3);
const bestKey = () => 'hr_best_' + difficulty + (M && M.level !== FIGHT_LEVEL ? '_l' + M.level : ''), loadBest = () => { try { best = +localStorage[bestKey()] || 0; } catch {} }; // one record per level
try { difficulty = localStorage.hr_diff || 'normal'; } catch {} if (!DIFFICULTY[difficulty]) difficulty = 'normal'; if (DIFFICULTY[qs.get('diff')]) difficulty = qs.get('diff'); loadBest();
// modes: the view knows the date and the grudges; the match only ever gets them as plain options
// every visit starts in classic, the full run from the zoo: daily and endless are one click away on the mode button (or ?mode=), but not remembered,
// so a player who tried them once does not land in the clearing from then on
let game = 'classic'; try { localStorage.removeItem('hr_mode'); } catch {} if (MODES[qs.get('mode')]) game = qs.get('mode'); if (!MODES[game]) game = 'classic';
// levels (rules.js LEVELS): classic runs 1 zoo exhibit -> 2 penguin glacier -> 3 the street. The clearing (100 men) is FIGHT_LEVEL:
// daily and endless, or ?level=clearing in classic.
// ?level=1|zoo, ?level=2 (or old ?crowd=penguins), ?level=3|street, ?level=4|pit|museum, ?level=clearing|humans pick the starting level.
const lvlQ = qs.get('level');
let startLevel = lvlQ === '1' || lvlQ === 'zoo' ? 1 : (lvlQ === '2' || qs.get('crowd') === 'penguins') ? 2 : (lvlQ === '3' || lvlQ === 'street') ? 3 : (lvlQ === '4' || lvlQ === 'pit' || lvlQ === 'museum') ? 4 : (lvlQ === String(FIGHT_LEVEL) || lvlQ === 'clearing' || lvlQ === 'humans') ? FIGHT_LEVEL : 1;
const fightOf = l => l === 2 || l === 3 || l === 4 ? l : FIGHT_LEVEL;   // the match level for a title choice (1, the zoo, is not a match)
const initMatchLevel = fightOf(startLevel);
const LEVEL_LABELS = { 1: 'Level 1: Zoo', 2: 'Level 2: Penguins', 3: 'Level 3: The street', 4: 'Level 4: The museum', [FIGHT_LEVEL]: 'The clearing' };
let crowdKind = LEVELS[initMatchLevel].crowd, WORD = 'men', ONE = 'Man';
const SUB = $('sub').textContent;
const inZoo = () => mode === 'zoo' || mode === 'zoo_win' || (mode === 'card' && cardNext === 2) || (mode === 'title' && game === 'classic' && startLevel === 1) || (mode === 'pause' && pausedFrom === 'zoo');
const activeG = () => inZoo() && zoo ? zoo.g : g;
function syncTitleUI() {
  const lb = $('level'); lb.textContent = LEVEL_LABELS[startLevel]; lb.hidden = game !== 'classic' || mode === 'pause';
  if (mode === 'title') {
    if (game === 'classic' && startLevel === 1) { $('sub').textContent = 'Break out of your exhibit, fight past 100 penguins, then run for it down a New York avenue.'; $('pl').textContent = 'Escape'; }
    else if (game === 'classic' && startLevel === 2) { $('sub').textContent = 'He is out of his exhibit. Next door: a hundred penguins, and the staff door.'; $('pl').textContent = 'Fight'; }
    else if (game === 'classic' && startLevel === 3) { $('sub').textContent = 'Out of the zoo and onto the avenue. A hundred men are waiting at the cross streets.'; $('pl').textContent = 'Run'; }
    else if (game === 'classic' && startLevel === 4) { $('sub').textContent = 'Through the museum doors, and straight through the floor. The exhibits in the basement are awake.'; $('pl').textContent = 'Fight'; }
    else { $('sub').textContent = SUB; $('pl').textContent = 'Fight'; }
  }
  const sb = document.querySelector('#btns [data-k=shake]'); if (sb) sb.textContent = inZoo() ? 'Use' : 'Shake';
}
function words() { crowdKind = crowd.kind; const K = CROWDS[crowdKind]; WORD = M.pit ? M.L.word : K.word; ONE = M.pit ? 'Dinosaur' : K.one[0].toUpperCase() + K.one.slice(1); document.querySelector('.side.r b').textContent = WORD[0].toUpperCase() + WORD.slice(1) + ' left'; syncTitleUI(); }
// the stage follows the match or the zoo escape puzzle: mesh, world lighting, snow/mud debris
function stage() {
  if (!zooWorld || !jungle || !glacier || !street || !pitW) return;
  if (inZoo()) {
    body.classList.add('zoo'); zooWorld.show(true); jungle.show(false); glacier.show(false); street.show(false); pitW.show(false); beasts.show(false);
    for (const k in meshes) meshes[k].group.visible = false; peds?.show(false);
    fx?.snow(false); syncTitleUI(); return;
  }
  body.classList.remove('zoo'); zooWorld.show(false);
  crowd = M.crowd; for (const k in meshes) meshes[k].group.visible = k === crowd.kind && !M.pit; men = meshes[crowd.kind]; beasts.show(!!M.pit);
  const w = M.pit ? pitW : M.L.run ? street : M.L.door ? glacier : jungle;
  if (w !== world) { world = w; jungle.show(w === jungle); glacier.show(w === glacier); street.show(w === street); pitW.show(w === pitW); debris.useWorld(w); fx.snow(!!w.snow); if (w.street) { fx.street(true); cam.near = .15; cam.far = 650; cam.updateProjectionMatrix(); } else { cam.near = .08; cam.far = 130; cam.updateProjectionMatrix(); } }
  peds?.show(!!M.street && !NO_PED); if (M.street) { street.dress(M.street); street.sync(M.street); peds?.reset(M.street); }
  words(); loadBest();
}
const today = () => new Date().toISOString().slice(0, 10), rivals = () => { try { return JSON.parse(localStorage.hr_rivals || '[]'); } catch { return []; } };

// ---------- hud
let hpShown = -1, leftShown = -1; const WRECKED = { car: 'Car totalled. +250', taxi: 'Taxi out of service. +250', van: 'Van delivered. +250' };
const STRUCK = { car: 'Hit by a car. Both are fine', taxi: 'Hit by a taxi. He did not tip', van: 'The van had right of way' };
const say = t => { const e = $('pop'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); };
const shout = t => { const e = $('shout'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); };
const feed = (name, what, kind = '') => { const d = document.createElement('div'); d.className = kind; const e = document.createElement('em'); e.textContent = name; d.append(e, ' ' + what); const f = $('feed'); f.append(d); while (f.children.length > 5) f.firstChild.remove(); setTimeout(() => d.remove(), 4600); };
function compass() { const D = M.L.door, e = $('door');
  if (M.street && mode === 'play') { const sr = M.street, fork = STREET.fork.at - sr.d; e.hidden = false; e.firstChild.style.transform = ''; e.lastChild.textContent = fork > 0 ? 'The fork in ' + Math.round(fork) + ' m' : (sr.side === 'left' ? 'Fish pier ' : 'Museum ') + max(0, Math.round(STREET.length - sr.d)) + ' m'; return; } if (!D || mode !== 'play') { e.hidden = true; return; } if (M.pit) { const L = M.pit.lift, d = hypot(D.x - g.x, D.z - g.z), a = atan2(D.x - g.x, D.z - g.z) - C.yaw; e.hidden = false; e.firstChild.style.transform = `rotate(${-a}rad)`; e.lastChild.textContent = L.st === 'open' ? 'The lift is here' : L.st === 'coming' ? 'Lift coming: ' + Math.ceil(L.T) + ' s' : 'Service lift ' + Math.round(d) + ' m'; return; } e.hidden = false; const d = hypot(D.x - g.x, D.z - g.z), a = atan2(D.x - g.x, D.z - g.z) - C.yaw; e.firstChild.style.transform = `rotate(${-a}rad)`; e.lastChild.textContent = d < D.reach + .5 ? 'Staff door' : 'Staff door ' + Math.round(d) + ' m'; }
function hud() {
  const ag = activeG(), h = max(0, ag.hp / GORILLA.hp); if (h !== hpShown) { hpShown = h; $('hp').style.transform = $('hpg').style.transform = `scaleX(${h})`; } $('st').style.transform = `scaleX(${ag.stam / GORILLA.stamina})`; $('st').style.opacity = ag.tired ? .4 : 1; $('rc').style.transform = `scaleX(${1 - ag.roarCd / MOVES.roar.cooldown})`;
  if (inZoo() && zoo) {
    $('door').hidden = true;
    $('ztime').textContent = mmss(zoo.t);
    $('zwire').classList.toggle('done', zoo.hasWire);
    $('zwrench').classList.toggle('done', zoo.hasWrench);
    $('zramp').textContent = `Ramp ${zoo.rampStage}/3`; $('zramp').classList.toggle('done', zoo.rampStage >= 3);
    $('zglass').textContent = 'Glass: ' + (zoo.glassHp === 2 ? 'Cracked' : zoo.glassHp === 1 ? 'Spiderweb' : 'Broken'); $('zglass').classList.toggle('done', zoo.glassHp <= 0);
    $('zcarry').textContent = zoo.carried ? 'Holding: ' + zoo.carried.name : 'Hands free';
    const pr = zoo.prompt(), pe = $('prompt');
    if (mode === 'zoo' && !pr.picking && pr.text) {
      pe.innerHTML = ''; pe.append(pr.text); if (pr.sub) { const sm = document.createElement('small'); sm.textContent = pr.sub; pe.append(sm); }
      pe.classList.add('on');
    } else pe.classList.remove('on');
    const lu = $('lockui');
    lu.hidden = !(mode === 'zoo' && pr.picking);
    if (!lu.hidden) {
      const [lo, hi] = pr.pickZone;
      $('lzone').style.left = (lo * 100) + '%'; $('lzone').style.width = ((hi - lo) * 100) + '%';
      $('lcur').style.left = (pr.pickPos * 100) + '%';
      [...$('lpins').children].forEach((dot, i) => dot.classList.toggle('set', i < pr.lockPins));
    }
    $('warn').classList.remove('on');
    return;
  }
  $('prompt').classList.remove('on'); $('lockui').hidden = true;
  compass();
  if (M.left !== leftShown) { const n = $('num'), all = M.pit ? M.pit.fighters.length : MATCH.men; n.textContent = M.left; if (leftShown > M.left) { n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit'); } leftShown = M.left; $('mb').style.clipPath = `inset(0 ${100 - M.left / all * 100}% 0 0)`; } $('warn').classList.toggle('on', mode === 'play' && g.load > 1 && g.act !== 'shake');
}

// ---------- impact events
const pan = (x, z) => { const a = atan2(x - cam.position.x, z - cam.position.z) - C.yaw; return -sin(a) * .8; }, near = (x, z) => clamp(1.25 - hypot(x - g.x, z - g.z) / 20, .15, 1);
const shake = a => trauma = min(1, trauma + a), stop = t => freeze = max(freeze, t), slomo = (k, t) => { slow = k; slowT = t; };
const bowled = new WeakSet(), on = { // one handler per match event; see docs/HANDOFF-ART.md for the full list
  step({ limb: i, gallop: k }) { const h = i < 2, p = g.W, b = [8, 11, 14, 17][i] * 3, bx = p[b], bz = p[b+2]; audio.play('step', { g: .25 + k * .3, r: .62, lp: 1800 }); if (k > .5) { const w = world.wetAt(bx, bz), m = world.mudAt(bx, bz); world.footprint(bx, bz, h ? .36 : .28, .042, w); debris.burst(bx, bz, { count: h ? 5 : 3, radius: .28, speed: 2.8, up: 2.6, dirX: -g.vx, dirZ: -g.vz, dirBias: .55, sizeMin: .02, sizeMax: .06, mud: m, wet: w }); fx.dust(bx, .08, bz, 3, 1.2, .5); fx.dirt(bx, .1, bz, 4, 2.2, 2.6); if (h) audio.thump(48, .28, .16); shake(.035); } else if (h) fx.dust(bx, .05, bz, 1, .5, .3); },
  swing({ club }) { audio.play('whoosh', { g: .5, r: club ? .7 : .85 }); audio.play('grunt', { g: .35, r: .8, gap: .5 }); },
  impact({ men: hits, club, sweet }) { const n = hits.length; for (const m of hits) { audio.play('heavy', { g: sweet ? 1 : .95, r: sweet ? .72 : .8, pan: pan(m.cx, m.cz) }); fx.spark(m.cx, m.cy + .35, m.cz, sweet ? 9 : 5); fx.dust(m.cx, 1, m.cz, sweet ? 5 : 3, sweet ? 3.2 : 2, sweet ? .7 : .5); } audio.thump(sweet ? 62 : 78, sweet ? .95 : .8, sweet ? .26 : .2); if (sweet) { audio.play('slap', { g: .95, r: 1.45, gap: 0 }); if (club && n >= 3) say('Clean sweep'); } stop(sweet ? .115 : n > 2 ? .09 : .055); shake((sweet ? .26 : .16) + n * .07); punch = min(1, punch + (sweet ? .55 : .35) + n * .12); },
  grab({ man: m }) { audio.play('slap', { g: .5, r: .8 }); audio.yelp(m.seed, .4, 0, .5); }, grabMiss() { audio.play('whoosh', { g: .3 }); },
  throw({ man: m }) { audio.play('whoosh', { g: .8, r: .7 }); if (rnd() < .28) audio.play('scream', { g: .5, r: lerp(.85, 1.3, m.seed) }); else audio.yelp(m.seed, .55, 0, 1.25); shake(.15); },
  rescued() { say('They got him back'); audio.play('applause', { g: .25 }); },
  jump() { audio.play('grunt', { g: .6, r: .7 }); const sp = hypot(g.vx, g.vz), dirX = sp > .3 ? -g.vx / sp : -sin(g.yaw), dirZ = sp > .3 ? -g.vz / sp : -cos(g.yaw), m = world.mudAt(g.x, g.z), w = world.wetAt(g.x, g.z); world.divot(g.x, g.z, { radius: 1.15, depth: .085, rim: .065, dirX, dirZ, wet: w }); debris.burst(g.x, g.z, { count: 16, radius: .9, speed: 4.5, up: 4.2, dirX, dirZ, dirBias: .65, mud: m, wet: w, tufts: 4 }); debris.blast(g.x, g.z, 2.2, 3.5, 3.0); fx.dust(g.x, .1, g.z, 10, 3, .7); fx.dirt(g.x, .1, g.z, 14, 3, 4); },
  slam({ x, z }) { const power = clamp(max(airPeak / 2.1, -impactVy / 9.4), .8, 1.4); airPeak = 0; impactVy = 0; const m = world.mudAt(x, z), w = world.wetAt(x, z); audio.play('slam', { g: 1, r: .6, gap: 0 }); audio.thump(46, 1, .6); shake(.75); punch = 1; stop(.07); world.crater(x, z, { radius: 2.35 * power, depth: .26 * power, rim: .21 * power, wet: w, yaw: g.yaw }); world.shockwave(x, z, { radius: 7.8 * power, speed: 15.5, width: 1.2, height: .16 * power, grassPush: 1.45, strength: power }); debris.slam(x, z, g.yaw, { power, mud: m, wet: w }); fx.shockRing(x, z, 6.4 * power, .48, power, world.heightAt(x, z)); fx.groundBillow(x, z, 28, 1.4, 8.5 * power); fx.dust(x, .1, z, 34, 9, 1.3, .8); fx.dirt(x, .1, z, 60, 6, 7.5); if (world.street) { debris.burstPapers(x, .2, z, 22, 7.2, 5.2); world.startle?.(x, z); peds.startle(x, z + M.street.off); } else if (!world.snow) fx.leaves(x, .2, z, 16, 6, 5); if (w > .15) fx.mudSplash(x, .12, z, 26, 6.5, 7.5); }, slammed({ kos }) { if (kos >= 5) { say(kos + ' man slam'); slomo(.35, .5); } },
  beat() { audio.play('drum', { g: .9, r: 1.05, v: .06, gap: 0 }); audio.thump(88, .5, .1); shake(.06); },
  roar({ scared: n }) { audio.play('roar', { g: 1, r: .8 }); audio.play('roar', { g: .6, r: .55, gap: 0, lp: 1200 }); shake(.6); punch = 1; world.shockwave(g.x, g.z, { radius: 12.5, speed: 22, width: 1.6, height: .025, grassPush: 1.35, strength: .9 }); if (world.street) { debris.burstPapers(g.x, .3, g.z, 18, 6.5, 4.4); world.startle?.(g.x, g.z); peds.startle(g.x, g.z + M.street.off, 26); } else if (!world.snow) fx.leaves(g.x, 2.4, g.z, 26, 9, 3); fx.dust(g.x, .2, g.z, 16, 10, .9); if (mode === 'play') { if (n > 9) say(n + ' ' + WORD + ' reconsider'); for (let k = 0; k < 4; k++) setTimeout(() => audio.yelp(rnd(), .22, rnd(-1, 1), rnd(.6, 1.2)), k * 130 + 80); } },
  shake({ men: n }) { audio.play('grunt', { g: .7 }); if (n) { shake(.35); audio.yelp(rnd(), .35, 0, .8); if (n > 2) say('Get off me'); } }, climb() { audio.play('soft', { g: .4 }); shake(.06); },
  hurt({ man: m, how }) { hurtV = min(1, hurtV + .28); if (how === 'tug') { audio.play('slap', { g: .42, r: 1.35, pan: pan(m.cx, m.cz), gap: .04 }); fx.dust(m.cx, .85, m.cz, 3, 1.4, .4); shake(.06); } else { audio.play('medium', { g: how === 'climber' ? .3 : .5, r: 1.1, pan: pan(m.cx, m.cz), gap: .05 }); shake(.04); } },
  trample({ man: m }) { audio.play('soft', { g: .9, r: .8, pan: pan(m.cx, m.cz) }); audio.yelp(m.seed, .3, pan(m.cx, m.cz), .5); shake(.12); debris.burst(m.cx, m.cz, { count: 6, radius: .4, speed: 3.4, up: 3.0, dirX: g.vx, dirZ: g.vz, dirBias: .5, sizeMin: .02, sizeMax: .065, mud: world.mudAt(m.cx, m.cz), wet: world.wetAt(m.cx, m.cz) }); fx.dust(m.cx, .5, m.cz, 3, 2, .6); },
  hit({ man: m }) { muddy(men, m, .22); },
  bowl({ thrown: m, victim: q, count }) { audio.play('medium', { g: .7 * near(q.cx, q.cz), r: .8, pan: pan(q.cx, q.cz) }); if (m.thrown && count >= 3 && !bowled.has(m)) { bowled.add(m); setTimeout(() => say(m.bowl >= 6 ? 'Strike!' : ONE + ' down ×' + m.bowl), 260); } },
  thud({ man: m, speed: s, x, z }) { const k = clamp(s / 14, .15, 1) * near(x, z); audio.play('soft', { g: k * .7, r: .75, pan: pan(x, z), gap: .05 }); fx.dust(x, .08, z, s > 7 ? 5 : 2, 1.6, .55); if (s > 9) { const tk = clamp((s - 6) / 9, .4, 1.1), w = world.wetAt(x, z), md = world.mudAt(x, z); debris.burst(x, z, { count: Math.round(7 * tk), radius: .45 * tk, speed: 3.4 * tk, up: 3.1 * tk, sizeMin: .022, sizeMax: .07, mud: md, wet: w }); if (w > .2) fx.mudSplash(x, .1, z, 6, 3.0 * tk, 3.2 * tk); } if (s > 7) fx.dirt(x, .1, z, 6, 2, 2.4); muddy(men, m, .12); },
  ko({ man: m, line, left, how, combo }) { feed(m.name, line); if (rnd() < .55) audio.yelp(m.seed, .28, pan(m.cx, m.cz), rnd(.4, .9)); if (how === 'punch' || how === 'club') { if (combo === 4) say('Quadruple punch'); else if (combo === 7) say('Silverback savage'); } if (combo === 12) { say('Endangered: them'); slomo(.4, .6); } if (M.kind !== 'endless') { if (left === 50) say('Half time'); if (left === 10) say('10 ' + WORD + ' left'); if (left === 1) { const last = crowd.men.find(q => q.state !== 'ko'); if (last) say('Just you and ' + last.name.split(' ')[0]); } } },
  thought({ man: m, why }) { feed(m.name, why, 'think'); }, plan({ label }) { shout(label); }, wave({ name }) { if (name === 'rush' && M.left < 90) shout('Now! Everyone!'); }, rally({ man: m }) { shout(m.name.split(' ')[0] + ': “There are ' + M.left + ' of us!”'); fx.commandRing(m.cx, m.cz, 0xf7b24a, 7.5); fx.rallyBurst(m.cx, 1.4, m.cz, 12); },
  order({ man: m }) { fx.commandRing(m.cx, m.cz, 0xf7b24a, 5.2); fx.rallyBurst(m.cx, 1.35, m.cz, 8); audio.play('soft', { g: .35, r: 1.5, pan: pan(m.cx, m.cz) }); },
  rush({ men: sq }) { for (const m of sq || []) fx.popDust(m.cx, 0, m.cz, 4); },
  leaderless({ men: sq }) { for (const m of sq || []) fx.popDust(m.cx, .1, m.cz, 2); },
  boosting({ by }) { for (const m of by || []) fx.popDust(m.cx, 0, m.cz, 4); },
  boost({ climber: c }) { if (c) fx.popDust(c.cx, 0, c.cz, 6); },
  decoy({ man: m }) { if (m) fx.popDust(m.cx, 0, m.cz, 3); },
  rescuing({ men: list }) { for (const m of list || []) fx.popDust(m.cx, 0, m.cz, 3); },
  banana(b) { fx.banana(b); }, eat(b) { fx.eaten(b); audio.play('eat', { g: .8 }); say('Potassium'); },
  start({ level }) { if (level === FIGHT_LEVEL) shout(LEVELS[level].label); else if (level > 1) shout('Level ' + level + ': ' + LEVELS[level].label.toLowerCase()); },
  fight() { mode = 'play'; say(M.L.run ? 'Run!' : M.pit ? 'Find the lift' : M.L.door ? 'Find the door' : 'Fight!'); },
  // the street (docs/SPEC-NYC-RUN.md): the world slid back under him, the road split, he got to the end, or they stopped him
  shift({ by }) { C.z -= by; fx.shift(by); debris.clear(); street.sync(M.street); },
  fork({ side }) { shout(side === 'left' ? 'Left, for the fish pier' : 'Right, for the museum'); }, finished({ side }) { say(side === 'left' ? 'The fish pier' : 'The museum'); },
  stalled() { say('Stopped in his tracks'); },
  // the cross traffic: horns (louder and nearer when a car is close), a car hitting him, a car hitting a man
  honk({ car }) { const Z = car.Z - M.street.off; audio.honk(.32 * near(car.x, Z) ** 2, pan(car.x, Z)); },
  struck({ car }) { hurtV = min(1, hurtV + .5); shake(.55); punch = 1; audio.thump(52, 1, .45); audio.play('slap', { g: .8, r: .75, gap: 0 }); audio.honk(.4, pan(car.x, car.Z - M.street.off), .5); say(STRUCK[car.kind] || STRUCK.car); },
  // smashing cars: every blow crumples it where it landed and knocks bits off; the last one totals it
  dent(e) { wrecks.dent(e, M.street, street); const Z = e.z - M.street.off, k = near(e.x, Z); audio.thump(90 - e.k * 30, .7 * k, .22); audio.play('slap', { g: .55 * k, r: .55, pan: pan(e.x, Z), gap: .02 }); audio.glass(.18 * k * min(1, e.d), pan(e.x, Z)); if (k > .6) shake(.12 + .1 * e.d); },
  wreck(e) { wrecks.wreck(e, M.street, street); const c = e.car, Z = (c.Z ?? c.z) - M.street.off, k = near(c.x, Z); audio.thump(48, k, .5); audio.glass(.35 * k, pan(c.x, Z), .6); fx.dust(c.x, .4, Z, 26, 3, 1.2); if (k > .5) { shake(.35); say(WRECKED[c.kind] || WRECKED.car); } },
  carHit({ car, man: m }) { audio.thump(64, .5 * near(m.cx, m.cz), .3); audio.play('slap', { g: .5 * near(m.cx, m.cz), r: .9, pan: pan(m.cx, m.cz) }); }, alarm({ car }) { street.alarm(car); audio.play('slap', { g: .5, r: 1.6 }); },
  carGrab({ car }) { wrecks.adopt(car, M.street, street); audio.thump(62, .75, .28); audio.play('slap', { g: .65, r: .7 }); shake(.14); say({ taxi: 'Cab hailed', van: 'Heavy lifting', car: 'Compact car' }[car.kind] || 'Compact car'); },
  carLift({ car }) { audio.play('grunt', { g: .85, r: .68 }); audio.thump(54, .7, .26); if (car?.p) fx.dust(car.p[0], .2, car.p[2], 12, 3.2, .7); shake(.18); },
  carThrow() { audio.play('whoosh', { g: 1, r: .55 }); audio.play('roar', { g: .55, r: 1.1 }); audio.thump(58, .85, .3); shake(.32); punch = min(1, punch + .45); },
  carDrop() { audio.thump(72, .55, .22); },
  carCrash({ x, z }) { const k = near(x, z); audio.play('slam', { g: .95 * k, r: .58, gap: .03 }); audio.thump(44, k, .55); audio.glass(.4 * k, pan(x, z), .55); fx.shockRing(x, z, 5.2, .42, .85, 0); fx.dust(x, .2, z, 28, 6.5, 1.1); if (world.street) { debris.burstPapers(x, .3, z, 18, 6.5, 4.5); world.startle?.(x, z); peds.startle(x, z + M.street.off, 24); } shake(.42 * k); punch = min(1, punch + .4 * k); },
  itemGrab({ item }) { audio.play('slap', { g: .55, r: .7 }); if (item?.kind === 'mailbox') say('Special delivery'); else if (item?.kind === 'lamp') say('Street light'); },
  itemBend() { audio.play('heavy', { g: .55, r: 1.3 }); shake(.12); },
  itemThrow({ item }) { audio.play('whoosh', { g: .85, r: .68 }); if (item?.kind === 'mailbox' && item.p) debris.burstLetters(item.p[0], item.p[1] + .6, item.p[2], 32); },
  itemDrop({ item }) { if (item?.kind === 'mailbox' && item.p) debris.burstLetters(item.p[0], item.p[1] + .4, item.p[2], 18); },
  pickup({ kind }) { audio.play('eat', { g: .75 }); if (kind === 'coffee') say('Extra hot'); },
  blocked({ count: n }) { shout(M.pit ? (n === 1 ? 'A dinosaur is in front of the lift' : n + ' dinosaurs in front of the lift') : n === 1 ? 'One penguin is still in the doorway' : n + ' penguins in the doorway'); }, cleared() { shout(M.pit ? 'Every exhibit is sulking. The lift is right there' : 'Nobody left. The door is right there'); },
  // the museum basement (src/sim/pit.js): who is coming, what they wind up, what lands, and who gives up
  beastWake({ beast: b, line }) { if (line) shout(line); audio.play('roar', { g: .35 * near(b.x, b.z), r: b.kind === 'trex' ? .42 : .6, lp: 900, pan: pan(b.x, b.z), gap: .4 }); },
  snapWind({ beast: b }) { audio.play('roar', { g: .5 * near(b.x, b.z), r: .45, lp: 1400, pan: pan(b.x, b.z), gap: .3 }); },
  snap({ beast: b, hit }) { audio.play('slap', { g: .9 * near(b.x, b.z), r: .5, pan: pan(b.x, b.z), gap: 0 }); audio.thump(60, .6 * near(b.x, b.z), .2); if (!hit && hypot(b.x - g.x, b.z - g.z) < 9 && rnd() < .5) say('Missed by a tooth'); },
  charge({ beast: b }) { audio.play('roar', { g: .6 * near(b.x, b.z), r: .4, lp: 1000, pan: pan(b.x, b.z) }); shake(.15); }, tinyArms({ line }) { feed(BEAST_NAME.trex, line.replace('The T. rex ', ''), 'think'); },
  roarBack({ beast: b, line }) { audio.play('roar', { g: 1, r: .38, lp: 900, gap: 0 }); shake(.5); say(line); },
  paw({ beast: b }) { audio.play('step', { g: .5 * near(b.x, b.z), r: .5, pan: pan(b.x, b.z), gap: .2 }); fx.dust(b.P[9] ?? b.x, .05, b.P[11] ?? b.z, 4, 1.4, .5); },
  ram({ beast: b }) { audio.play('whoosh', { g: .6 * near(b.x, b.z), r: .5, pan: pan(b.x, b.z) }); audio.play('grunt', { g: .5 * near(b.x, b.z), r: .45, pan: pan(b.x, b.z) }); },
  rammed({ beast: b, into, other, line }) { const k = near(b.x, b.z); audio.thump(44, k, .5); audio.play('heavy', { g: k, r: .55, pan: pan(b.x, b.z), gap: 0 }); shake(.5 * k); fx.dust(b.P[0], .8, b.P[2], 14, 2.4, 1); if (into === 'wall') say(line); else if (into === 'beast') feed(BEAST_NAME.triceratops, line); },
  tailWind({ beast: b }) { audio.play('whoosh', { g: .35 * near(b.x, b.z), r: .5, pan: pan(b.x, b.z) }); }, tail({ beast: b }) { audio.play('whoosh', { g: .8 * near(b.x, b.z), r: .62, pan: pan(b.x, b.z), gap: 0 }); },
  toss({ beast: b, hit }) { audio.play('whoosh', { g: .5 * near(b.x, b.z), r: .7 }); },
  mauled({ beast: b, how, damage }) { hurtV = min(1, hurtV + .55); shake(.6); punch = 1; audio.thump(50, 1, .45); audio.play('heavy', { g: 1, r: .6, gap: 0 }); audio.play('grunt', { g: .7, r: .65, gap: .2 });
    say({ snap: 'Bitten. Mostly fur', ram: 'Rammed', toss: 'Tossed', tail: 'Tail', bonk: 'Bonked from above' }[how] || 'Ouch'); },
  beastHit({ beast: b, d, x, y, z, open }) { audio.play('heavy', { g: .8, r: open ? .7 : .85, pan: pan(x, z), gap: .02 }); audio.thump(70, .5, .15); fx.spark(x, y, z, open ? 8 : 4); stop(open ? .07 : .04); shake(.12); },
  startled({ beast: b }) { fx.popDust(b.x, 0, b.z, 5); },
  beastDown({ beast: b, x, z, line }) { const k = near(x, z); audio.thump(34, k, .7); audio.play('heavy', { g: k, r: .42, pan: pan(x, z), gap: 0 }); fx.dust(x, .1, z, 26, 3.2, 1.3); fx.dust(b.x, .1, b.z, 12, 2.2, 1); shake(.55 * k); feed(BEAST_NAME[b.kind] || 'A dinosaur', line); },
  sulk({ beast: b, line, left }) { feed(BEAST_NAME[b.kind] || 'A dinosaur', line); audio.play('roar', { g: .5, r: .34, lp: 700, pan: pan(b.x, b.z), gap: 0 }); shake(.2); if (left) say(left === 1 ? 'One dinosaur left' : left + ' dinosaurs left'); },
  neck({ beast: b, phase, hit, line, x, z }) { if (phase === 'look') audio.play('roar', { g: .3, r: .3, lp: 600, gap: .5 }); else if (phase === 'bonk') { audio.thump(40, .9 * near(x, z), .6); fx.dust(x, .2, z, 18, 2.6, 1.1); shake(.4 * near(x, z)); } else if (line) feed(BEAST_NAME.brachiosaurus, line.replace('The brachiosaurus ', ''), 'think'); },
  lift({ phase, line }) { if (phase === 'called') { shout(line); audio.play('slap', { g: .4, r: 1.6 }); } else { say(line); audio.play('drum', { g: .6, r: 1.8, gap: 0 }); } },
  escaped() { world.open?.(); say('Out'); audio.play('slam', { g: .5, r: 1.3 }); }, rival({ man: m, line }) { feed(m.name, line); }, reinforce({ line }) { shout(line); }, won(s) { mode = 'won'; slomo(.2, 1.5); if (!best || s.t < best) { best = s.t; try { localStorage[bestKey()] = best; } catch {} } },
  victory() { say(M.stats.escaped ? 'Gorilla escapes' : 'Gorilla wins'); audio.play('win', { g: .7 }); audio.play('applause', { g: .3 }); }, lost() { mode = 'lost'; slomo(.3, 1.6); audio.play('lose', { g: .6 }); audio.play('roar', { g: .7, r: .5 }); say(M.pit ? 'Out-evolved' : crowdKind === 'penguins' ? 'Out-waddled' : 'Out-manned'); }, over({ won }) { try { localStorage.hr_rivals = JSON.stringify(M.stats.rivals); } catch {} if (won && M.L.next && MODES[M.kind].levels) return breakout(M.L.next); again = !won && M.kind === 'classic' && (M.level === 2 || M.level === 3 || M.level === 4 || (M.level === FIGHT_LEVEL && M.carry.score > 0)) ? { level: M.level, carry: M.carry } : null; menu(mode); },
};
// ---------- flow
function reset(level = initMatchLevel, carry = null) { M.reset({ difficulty, seed: +qs.get('seed') || (TEST ? 7 : Math.random() * 2**32 >>> 0), kind: game, date: today(), rivals: rivals(), level, carry }); fresh(); }
// a clean stage for whatever the match is now
function fresh() { stage(); dress(men, crowd.men); world.clear(); traffic?.clear(); wrecks?.clear(); debris.clear(); fx.clear(); airPeak = impactVy = 0; mud = 0; leftShown = hpShown = -1; $('feed').textContent = ''; $('pop').classList.remove('on'); }
function startZoo() {
  audio.init(); zoo.reset(); zoo.start(); zooWinT = 0; mode = 'zoo'; pausedFrom = 'zoo';
  airPeak = impactVy = 0; mud = 0; hpShown = -1; stage(); fx.clear(); debris.clear(); zooWorld.sync(zoo, T);
  $('feed').textContent = ''; $('pop').classList.remove('on');
  C.yaw = zoo.g.yaw; C.pitch = .18; C.x = zoo.g.x; C.y = 2.0; C.z = zoo.g.z;
  body.classList.add('playing'); lock(); say('Escape the Exhibit');
  feed('Exhibit', 'Three ways out: pick the north gate, build the east ramp, or smash the west glass', 'think');
}
function start() {
  audio.init(); const a = again; again = null;
  if (!a && game === 'classic' && startLevel === 1) return startZoo();
  reset(a ? a.level : (game === 'classic' ? fightOf(startLevel) : FIGHT_LEVEL), a ? a.carry : null);
  mode = 'intro'; pausedFrom = 'play'; M.start(); C.yaw = g.yaw; C.pitch = .12; body.classList.add('playing'); lock();
}
// won a level with another after it: a card while he climbs out, then he enters the next one. Runs on game time (see step)
function breakout(targetLevel) { cardNext = targetLevel; const L = LEVELS[targetLevel], c = $('card'); c.querySelector('b').textContent = 'Level ' + targetLevel + ': ' + L.label; c.querySelector('span').textContent = L.card || ''; c.classList.add('on'); mode = 'card'; trans = TEST ? .2 : 2.6; }
function nextLevel() {
  $('card').classList.remove('on'); const next = cardNext; cardNext = 0;
  if (next === 2) { mode = 'intro'; reset(2); }
  else { mode = 'intro'; M.next(); fresh(); }
  pausedFrom = 'play'; M.start(); C.yaw = g.yaw; C.pitch = .12;
}
function pickDiff(d) { difficulty = d; try { localStorage.hr_diff = d; } catch {} loadBest(); for (const b of $('diff').children) b.setAttribute('aria-pressed', b.dataset.d === d); } for (const d in DIFFICULTY) { const b = document.createElement('button'); b.type = 'button'; b.dataset.d = d; b.textContent = DIFFICULTY[d].label; b.onclick = () => pickDiff(d); $('diff').append(b); } pickDiff(difficulty);
function pickLevel(l) {
  startLevel = l;
  if (M && (l === 2 || l === 3 || l === 4) && (mode === 'title' || mode === 'won' || mode === 'lost')) {
    reset(l);
  }
  stage(); syncTitleUI();
}
$('level').onclick = () => pickLevel(startLevel % 4 + 1);
function pickGame(k) { game = k; $('mode').textContent = MODES[k].label + (k === 'daily' ? ' ' + today() : ''); $('diff').hidden = k === 'daily'; if (M && (mode === 'title' || mode === 'won' || mode === 'lost')) { if (k !== 'classic' && M.level !== FIGHT_LEVEL) reset(FIGHT_LEVEL); stage(); } syncTitleUI(); } $('mode').onclick = () => { const k = Object.keys(MODES); pickGame(k[(k.indexOf(game) + 1) % k.length]); }; pickGame(game);
$('share').onclick = () => { const t = resultLine(M.stats), b = $('share'); if (!navigator.clipboard) return prompt('Your result', t); navigator.clipboard.writeText(t).then(() => b.textContent = 'Copied', () => prompt('Your result', t)); };
const mmss = t => (t / 60 | 0) + ':' + String(t % 60 | 0).padStart(2, '0');
function menu(kind) {
  document.exitPointerLock?.(); body.classList.remove('playing');
  const h = document.querySelector('h1'), run = !!M.L.run, L = { won: run ? ['Gorilla<br>gets away', M.stats.side === 'left' ? 'All the way down the avenue to the fish pier. The whales are closed for repairs.' : 'All the way down the avenue to the museum. The basement is closed for repairs. For now.'] : M.stats.escaped && M.pit ? ['Gorilla<br>escapes', 'Up in the service lift. The exhibits are writing to the museum.'] : M.stats.escaped ? ['Gorilla<br>escapes', 'Out through the staff door. The penguins have filed a complaint.'] : ['Gorilla<br>wins', 'The debate is over. Please tell the internet.'], lost: [run && M.stats.stalled ? 'The ' + WORD + '<br>stop him' : 'The ' + WORD + '<br>win', run && M.stats.stalled ? 'They stood in the road until he stopped. It counts.' : 'They will never, ever stop talking about this.'], pause: ['Paused', pausedFrom === 'zoo' ? 'Take your time. Check the Keeper Memo.' : 'The ' + WORD + ' are using this time to stretch.'] }[kind];
  h.innerHTML = L[0]; $('sub').textContent = L[1];
  $('pl').textContent = kind === 'pause' ? 'Back to it' : again?.level === 2 ? 'Try the glacier again' : again?.level === 3 ? 'Try the street again' : again?.level === 4 ? 'Try the basement again' : again?.level === FIGHT_LEVEL ? 'Try the clearing again' : 'Rematch';
  $('diff').hidden = kind === 'pause' || game === 'daily'; $('mode').hidden = kind === 'pause'; $('level').hidden = kind === 'pause' || game !== 'classic';
  const stats = M.stats, line = kind !== 'pause' && M.kind !== 'classic' ? resultLine(stats) : ''; if (line) $('sub').textContent = line; $('share').hidden = !line; $('share').textContent = 'Copy result';
  const s = $('stats'); s.hidden = kind === 'pause' && pausedFrom === 'zoo'; s.textContent = '';
  if (!s.hidden) { const top = Object.entries(stats.how).sort((a, b) => b[1] - a[1])[0], lab = { punch: 'Punching', throw: 'Throwing', bowl: ONE + '-bowling', slam: 'Slamming', trample: 'Trampling', club: ONE + '-clubbing', shake: 'Shaking', carThrow: 'Car-throwing' }; for (const [a, b] of [...(kind === 'pause' ? [] : [[stats.rank, (stats.total || stats.score).toLocaleString() + ' points']]), ...(M.pit ? [[stats.beasts + ' of ' + M.pit.fighters.length, 'dinosaurs sulking'], [mmss(stats.t), 'fight time']] : [[stats.kos, WORD + ' flattened'], [mmss(stats.t), run ? 'run time' : 'fight time'], [stats.combo, 'best streak'], [stats.thrown, WORD + ' thrown']]), ...(top && lab[top[0]] ? [[lab[top[0]], 'signature move']] : []), ...(best ? [[mmss(best), 'fastest win']] : [])]) { const d = document.createElement('div'), x = document.createElement('strong'); x.textContent = a; d.append(x, b); s.append(d); } }
}
function pause() { if (mode !== 'play' && mode !== 'zoo') return; pausedFrom = mode; mode = 'pause'; for (const k in keys) keys[k] = false; menu('pause'); }
$('play').onclick = () => { if (mode === 'pause') { mode = pausedFrom; body.classList.add('playing'); lock(); last = performance.now(); } else start(); };
const muteUI = () => { $('mute').textContent = audio.muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', audio.muted); }; $('mute').onclick = () => { audio.mute(!audio.muted); muteUI(); }; muteUI();
// ---------- input
let locked = false, lockable = true; function lock() { if (touch || TEST || !canvas.requestPointerLock) return; try { const p = canvas.requestPointerLock(); p?.catch?.(() => lockable = false); } catch { lockable = false; } }
document.addEventListener('pointerlockerror', () => lockable = false); document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === canvas; if (locked && !l) pause(); locked = l; }); addEventListener('blur', pause);
const act = k => mode === 'zoo' ? zoo?.act(k) : M.act(k);
addEventListener('keydown', e => { if (e.target.closest?.('button') && mode !== 'play' && mode !== 'zoo') return; keys[e.code] = true; if (body.classList.contains('playing')) { if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault(); if (e.repeat) return; if (e.code === 'Space') act('leap'); if (e.code === 'KeyE') act(mode === 'zoo' ? 'interact' : 'shake'); if (e.code === 'KeyF') act('roar'); if (e.code === 'KeyP' || e.code === 'Escape') pause(); } if (e.code === 'KeyM') $('mute').click(); }); addEventListener('keyup', e => keys[e.code] = false);
addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('mousedown', e => { if (touch) return; if ((mode === 'play' || mode === 'zoo') && !locked && lockable) lock(); act(e.button === 2 ? 'grab' : 'punch'); });
addEventListener('mousemove', e => { if (touch || !body.classList.contains('playing')) return; look(e.movementX, e.movementY, .0023); }); const look = (x, y, k) => { C.yaw -= clamp(x, -200, 200) * k; C.pitch = clamp(C.pitch + clamp(y, -200, 200) * k * .8, -.35, .95); };
let sid = null, lid = null, lx = 0, ly = 0; const st = { x: 0, y: 0 }; const tp = (e, f) => { for (const t of e.changedTouches) f(t); };
canvas.addEventListener('touchstart', e => { e.preventDefault(); tp(e, t => { if (t.clientX < innerWidth * .42 && sid === null) { sid = t.identifier; stick(t); } else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; } }); }, { passive: false }); const stick = t => { const r = $('stick').getBoundingClientRect(); let x = (t.clientX - r.left - 66) / 54, y = (t.clientY - r.top - 66) / 54; const l = max(1, hypot(x, y)); st.x = x / l; st.y = y / l; st.run = l > 1.25; $('stick').firstChild.style.transform = `translate(${st.x*44}px,${st.y*44}px)`; };
canvas.addEventListener('touchmove', e => { e.preventDefault(); tp(e, t => { if (t.identifier === sid) stick(t); if (t.identifier === lid) { look(t.clientX - lx, t.clientY - ly, .0058); lx = t.clientX; ly = t.clientY; } }); }, { passive: false }); const tend = e => tp(e, t => { if (t.identifier === sid) { sid = null; st.x = st.y = 0; $('stick').firstChild.style.transform = ''; } if (t.identifier === lid) lid = null; }); canvas.addEventListener('touchend', tend); canvas.addEventListener('touchcancel', tend); $('btns').addEventListener('pointerdown', e => { const k = e.target.dataset.k; if (k) { e.preventDefault(); act(k); } });
// ---------- frame
function size() { const a = innerWidth / innerHeight; cam.aspect = a; const h = Math.round(min(resH, innerHeight * devicePixelRatio)), w = Math.round(h * a); post.size(w, h); const ch = min(innerHeight * devicePixelRatio, 1080) | 0; R.setSize(ch * a | 0, ch, false); fx?.mat && (fx.mat.uniforms.H.value = h); } addEventListener('resize', size);
function step(raw) {
  if (slowT > 0) { slowT -= raw; if (slowT <= 0) slow = 1; } if (freeze > 0) freeze -= raw; const dt = min(raw, 1/20) * slow * (freeze > 0 ? .06 : 1); T += dt; world.time.value = T;
  if (mode === 'card' && (trans -= raw) <= 0) nextLevel();
  if (inZoo() && zoo) {
    const zplay = mode === 'zoo', ZI = zoo.input; let x = 0, z = 0;
    if (zplay) { x = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0) - st.x; z = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - st.y; const l = max(1, hypot(x, z)); x /= l; z /= l; }
    ZI.mx = sin(C.yaw) * z + cos(C.yaw) * x; ZI.mz = cos(C.yaw) * z - sin(C.yaw) * x; ZI.run = !!(keys.ShiftLeft || keys.ShiftRight || st.run && sid !== null); ZI.aim = mode === 'title' ? zoo.g.yaw - .22 + sin(T * .55) * .24 : C.yaw; ZI.pitch = C.pitch;
    zoo.step(dt); zooWorld.sync(zoo, T); gm.follow(zoo.g, 0, dt, 0); fx.update(dt, T, () => 0);
    if (mode === 'zoo_win') { zooWinT += dt; if (zooWinT >= (TEST ? .2 : 1.6)) breakout(2); }
    camera(raw); hurtV = damp(hurtV, 0, 3, raw); trauma = max(0, trauma - raw * 1.7); punch = damp(punch, 0, 9, raw); zooWorld.follow(zoo.g.x, zoo.g.z); hud();
    return;
  }
  const playing = mode === 'play', I = M.input; let x = 0, z = 0; if (M.street && playing) C.yaw = clamp(damp(C.yaw, 0, 1.6, raw), -.9, .9); /* on the street the camera keeps looking down the avenue */ if (playing) { x = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0) - st.x; z = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - st.y; const l = max(1, hypot(x, z)); x /= l; z /= l; }
  I.mx = sin(C.yaw) * z + cos(C.yaw) * x; I.mz = cos(C.yaw) * z - sin(C.yaw) * x; I.run = !!(keys.ShiftLeft || keys.ShiftRight || st.run && sid !== null); I.aim = mode === 'title' ? g.yaw - .22 + sin(T * .55) * .24 : C.yaw; I.pitch = C.pitch;
  if (g.air) { airPeak = max(airPeak, g.y); impactVy = min(impactVy, g.vy); }
  M.step(dt); endT = M.endT; if (playing && g.act === 'punch') { const pr = g.at / MOVES.punch.duration; if (pr > .24 && pr < .62) { g.fistPos(g.side > 0 ? 0 : 1, o3); fx.swoosh(o3[0], o3[1], o3[2], true); } else fx.swoosh(0, 0, 0, false); } else fx.swoosh(0, 0, 0, false); if (M.street) { street.sync(M.street); traffic.sync(M.street, dt, wrecks.has); wrecks.sync(M.street, dt, fx); peds.update(dt, M.street, g); } if (M.pit) { beasts.sync(M.pit, dt); pitW.sync(M.pit); stomps(); } world.update(dt, g.x, g.z); debris.update(dt); gm.follow(g, mud = damp(mud, .8, .02, dt), dt, world.heightAt(g.x, g.z)); fx.update(dt, T, (x, z) => world.heightAt(x, z));
  const gone = M.pit ? 1 - M.left / M.pit.fighters.length : 1 - crowd.left / MATCH.men; audio.music(dt, clamp(gone * .7 + (1 - g.hp / 100) * .4, 0, 1), playing);
  camera(raw); hurtV = damp(hurtV, 0, 3, raw); trauma = max(0, trauma - raw * 1.7); punch = damp(punch, 0, 9, raw); world.follow(g.x, g.z); world.push.value.set(g.x, g.z, clamp(g.y, 0, 1), 1.5); hud();
}
function camera(dt) {
  const ag = activeG(), zmode = inZoo();
  let tx = ag.x, ty = zmode ? 2.15 + ag.y * .78 : 2.05 + ag.y * .55, tz = ag.z, yaw = C.yaw, pitch = C.pitch, d = zmode ? 5.6 : 5.5, off = .0; const portrait = cam.aspect < 1; fovK = damp(fovK, ag.running ? 1 : 0, 5, dt);
  if (mode === 'title') { yaw = ag.yaw + PI - (zmode ? .48 : .42) + sin(T * .12) * .10; pitch = zmode ? .04 : -.02; d = portrait ? (zmode ? 6.2 : 5.4) : (zmode ? 5.2 : 4.3); ty = zmode ? 2.0 : 1.95; off = portrait ? 0 : (zmode ? 1.05 : 1.15); }
  else if (mode === 'intro') { const k = smooth(.9, 1.9, endT); yaw = ag.yaw + PI * (1 - k) - .35 * (1 - k); pitch = lerp(-.05, C.pitch, k); d = lerp(4.6, 5.5, k); ty = lerp(2.3, 2.05, k); }
  else if (mode === 'won' || mode === 'lost') { C.yaw += dt * .22; d = 6.3; pitch = .2; }
  else if (mode === 'zoo_win') { yaw = ag.yaw + PI * .35 + sin(zooWinT * 1.6) * .2; pitch = .18; d = 6.2; }
  if (!zmode && ag.holding) { d += .5; ty += .2; } if (!zmode && ag.holdingCar) { d += 1.6; ty += .55; } const onStreet = !zmode && !!M?.street; if (onStreet && (mode === 'play' || mode === 'intro')) { d += 1.1; ty += .35; } const inPit = !zmode && !!M?.pit; if (inPit && mode !== 'title') { d += 2.4; ty += .9; }
  const s = calm ? 0 : trauma * trauma, j = f => (sin(T * f) + sin(T * f * 1.7 + 2)) * .5; yaw += j(41) * .035 * s; pitch += j(53) * .03 * s; C.x = damp(C.x, tx, 16, dt); C.y = damp(C.y, ty, 9, dt); C.z = damp(C.z, tz, 16, dt); if (mode === 'title') { C.x = tx; C.z = tz; }
  const cp = cos(pitch); let px = C.x - sin(yaw) * cp * d, py = max(.35, C.y + sin(pitch) * d + .25), pz = C.z - cos(yaw) * cp * d;
  let cpx = px + cos(yaw) * off, cpy = py, cpz = pz - sin(yaw) * off;
  if (zmode) {
    const clamped = cpx < -8.4 || cpx > 8.4 || cpz < -6.4 || cpz > 6.4;
    cpx = clamp(cpx, -8.4, 8.4); cpz = clamp(cpz, -6.4, 6.4);
    if (clamped) cpy = max(cpy, 2.75 + ag.y * .65);
  } else if (inPit) {
    // in the pit the camera keeps its distance: behind him would be through the wall, so it slides round the inside of the wall instead, and turns to match
    const lim = PIT.arena - .8, r = hypot(px, pz), D = hypot(C.x, C.z);
    if (r > lim && D > .5) { const dh = hypot(px - C.x, pz - C.z), a = (lim * lim - dh * dh + D * D) / (2 * D), h = Math.sqrt(max(0, lim * lim - a * a)), ux = C.x / D, uz = C.z / D, bx = ux * a, bz = uz * a;
      const p1x = bx - uz * h, p1z = bz + ux * h, p2x = bx + uz * h, p2z = bz - ux * h, one = hypot(p1x - px, p1z - pz) < hypot(p2x - px, p2z - pz); px = one ? p1x : p2x; pz = one ? p1z : p2z;
      yaw = atan2(C.x - px, C.z - pz); if (mode === 'play') C.yaw += Math.atan2(sin(yaw - C.yaw), cos(yaw - C.yaw)) * min(1, dt * 3); cpx = px + cos(yaw) * off; cpy = py; cpz = pz - sin(yaw) * off; }
  } else if (!onStreet) {
    const lim = 20.2, r = hypot(px, pz); if (r > lim) { px *= lim / r; pz *= lim / r; py += (r - lim) * .35; cpx = px + cos(yaw) * off; cpy = py; cpz = pz - sin(yaw) * off; }
  }
  if (inPit) for (let k = 0; k < 3; k++) for (const b of M.pit.beasts) { const e = b.near(cpx, cpy, cpz); if (e < .5) cpy += .5 - e; }   // never inside a dinosaur
  cam.position.set(cpx, cpy, cpz); v.set(C.x + sin(yaw) * 2 + cos(yaw) * off, C.y - sin(pitch) * 2, C.z + cos(yaw) * 2 - sin(yaw) * off); cam.lookAt(v); cam.rotation.z += j(37) * .03 * s; cam.fov = (portrait ? 74 : 58) + fovK * 9 + punch * 2; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); foc.set(ag.x, 1.2 + ag.y, ag.z, 1.75);
}
function stomps() { for (const b of M.pit.beasts) if (b.steps) { const k = near(b.x, b.z) * (b.kind === 'stegosaurus' ? .35 : b.kind === 'triceratops' ? .6 : 1); audio.thump(b.kind === 'trex' || b.kind === 'brachiosaurus' ? 36 : 52, .5 * k, .25); if (b.kind === 'trex' && k > .5) shake(.05); } }
function draw(dt) { frustum.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); if (!inZoo()) { men.submit(crowd.men, cam.position, frustum, Q.near, (x, z) => world.heightAt(x, z), T); if (peds?.on) peds.mesh.submit(peds.list, cam.position, frustum, Q.near, null, T); } const U = post.fin.uniforms; U.time.value = T % 10; U.hurt.value = mode === 'play' ? max(hurtV * .8, g.hp < 30 ? .28 + .12 * sin(T * 6) : 0) : 0; U.punch.value = calm ? 0 : punch; post.render(scene, cam, dt, foc); }
// resolution follows frame time: drops fast, climbs slowly
let last = 0, ema = 16, chk = 0; function loop(now) { requestAnimationFrame(loop); const raw = min(.1, (now - last) / 1000 || .016); last = now; if (document.hidden) return; if (mode !== 'pause') step(raw); draw(raw); ema += (raw * 1000 - ema) * .05; if ((chk += raw) > 1.2) { chk = 0; const o = resH; if (ema > 21 && resH > 380) resH = max(380, resH * .85 | 0); else if (ema < 15.5 && resH < Q.maxH) resH = min(Q.maxH, resH * 1.06 | 0); else if (ema > 30 && Q.shells > 9) { Q.shells -= 4; gm.setShells(Q.shells); } if (o !== resH) size(); } }
function portrait() { // the HUD mugshot is a real render of the roaring model
  const s = new THREE.Scene(); s.background = new THREE.Color(.05, .08, .04); s.environment = scene.environment; const l = new THREE.DirectionalLight(0xffe2b8, 5); l.position.set(3, 5, 6); s.add(l, gm.group); g.cur.jaw = g.T.jaw = .95; g.cur.hp = -.05; g.solve(0); gm.bones.flush(); const c = new THREE.PerspectiveCamera(32, 1, .05, 20); const mc = gm.meta?.mouthC || [0, 1.374, 1.02], ec = gm.meta?.eyeC || [0.077, 1.549, 0.912]; g.point(4, 0, (mc[1] + ec[1]) * .5 + .07, ec[2] - .06, o3); c.position.set(o3[0] + .34, o3[1] + .06, o3[2] + 1.48); c.lookAt(o3[0], o3[1] - .02, o3[2]); const n = 220, rt = new THREE.WebGLRenderTarget(n, n, { samples: 4 }); R.setRenderTarget(rt); R.render(s, c); const px = new Uint8Array(n*n*4); R.readRenderTargetPixels(rt, 0, 0, n, n, px); R.setRenderTarget(null); const im = new ImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let k = 0; k < 4; k++) im.data[(y*n+x)*4+k] = k === 3 ? 255 : 255 * Math.pow(min(1, px[((n-1-y)*n+x)*4+k] / 255 * 1.5), .46); $('face').getContext('2d').putImageData(im, 0, 0); rt.dispose(); scene.add(gm.group); g.reset(); g.cur.jaw = 0; }
(async () => {
  let done = 0; const tick = p => p.then(r => { $('pb').style.transform = `scaleX(${++done / 10})`; return r; });
  try { const [a, gt, b, p, t, e] = await Promise.all([tick(loadPack('./assets/gorilla')), tick(loadGorillaTex()), tick(loadPack('./assets/men')), tick(loadPack('./assets/penguins')), tick(loadAtlases(10)), tick(loadEnv(R)), tick(buildWorld(scene, Q).then(w => world = jungle = w)), tick(buildGlacier(scene, Q).then(w => glacier = w)), tick(buildStreet(scene, Q).then(w => { street = w; traffic = buildTraffic(); wrecks = buildWrecks(); w.group.add(traffic.group, wrecks.group); })), tick(buildZooWorld(scene, Q).then(zw => zooWorld = zw)), tick(buildPit(scene, Q).then(w => pitW = w)), tick(loadNativeAnimalPack('./assets/dinos').then(d => { beasts = buildBeasts(d); scene.add(beasts.group); }))]); scene.environment = e; scene.environmentIntensity = .62; gm = new GorillaMesh(a, gt, Q.shells); scene.add(gm.group); meshes = { men: new CrowdMesh(b, t), penguins: new PenguinMesh(p) }; peds = new Pedestrians(b, t); scene.add(peds.group); const packs = {}; for (const k in meshes) { const m = meshes[k]; scene.add(m.group); packs[k] = { variants: m.variants, matrices: m.bones.data, row: i => m.bones.row(i) }; } M = new Match({ gorilla: { joints: gm.rest, matrices: gm.bones.data }, crowds: packs, beasts: beasts.animals, difficulty, level: initMatchLevel }); M.listen((n, e) => on[n]?.(e)); g = M.g; crowd = M.crowd; men = meshes[crowd.kind];
    zoo = new ZooLevel({ gorilla: { joints: gm.rest, matrices: gm.bones.data } });
    const onZoo = {
      step({ limb: i, gallop: k }) { audio.play('step', { g: .22 + k * .22, r: .68, lp: 1600 }); if (i < 2) fx.dust(zoo.g.x, .05, zoo.g.z, 1, .6, .3); },
      swing() { audio.play('whoosh', { g: .45, r: .85 }); audio.play('grunt', { g: .3, r: .85, gap: .4 }); },
      beat() { audio.play('drum', { g: .8, r: 1.05, gap: 0 }); shake(.05); },
      jump() { audio.play('grunt', { g: .55, r: .75 }); fx.dust(zoo.g.x, zoo.g.y + .1, zoo.g.z, 6, 2.4, .5); },
      slam({ x, z }) { audio.play('slam', { g: .75, r: .7, gap: .05 }); audio.thump(52, .75, .35); shake(.45); fx.dust(x, zoo.g.y + .1, z, 18, 5.5, .9); },
      pickup({ item }) { audio.play('slap', { g: .45, r: 1.25 }); say(item.kind === 'tool' ? item.name : 'Got ' + item.name); fx.spark(item.x, item.y + .3, item.z, 4); },
      crateHit({ x, z }) { audio.play('heavy', { g: .8, r: .9 }); shake(.22); fx.dust(x, .6, z, 8, 2.8, .55); fx.dirt(x, .6, z, 10, 3.5, 3.2); },
      crateBreak({ x, z }) { audio.play('heavy', { g: 1, r: .68 }); audio.thump(68, .8, .25); shake(.5); stop(.05); fx.dust(x, .5, z, 18, 4.5, .75); fx.dirt(x, .5, z, 28, 5.5, 4.8); say('Crate smashed!'); },
      rampBuild({ stage: rs, needed }) { audio.play('soft', { g: .9, r: .75 }); audio.thump(64, .65, .2); shake(.25); fx.dust(6.2, .4 + rs * .5, 0, 12, 3.0, .65); say(rs >= needed ? 'Ramp ready!' : `Ramp ${rs}/${needed}`); },
      glassThud({ x, z }) { audio.play('soft', { g: .6, r: 1.35 }); shake(.12); fx.spark(x + .3, 1.3, z, 3); },
      glassCrack({ x, z }) { audio.play('heavy', { g: .9, r: 1.35 }); audio.play('gasp', { g: .45 }); shake(.45); fx.spark(x + .3, 1.3, z, 16); say('Glass cracked!'); },
      glassShatter({ x, z }) { audio.play('heavy', { g: 1, r: 1.45 }); audio.play('scream', { g: .45 }); audio.thump(72, .85, .3); shake(.75); stop(.07); fx.spark(x + .3, 1.3, z, 36); fx.dust(x + .4, 1.1, z, 16, 5.0, .7); say('Glass shattered!'); },
      pickStart() { audio.play('slap', { g: .35, r: 1.5 }); },
      pickPin({ pins }) { audio.play('slap', { g: .55, r: 1.4 + pins * .18 }); fx.spark(0, 1.25, 6.8, 6); say(`Pin ${pins}/3 set!`); },
      pickMiss() { audio.play('soft', { g: .5, r: 1.7 }); shake(.1); say('Missed pin!'); },
      unlock() { audio.play('win', { g: .75 }); shake(.3); fx.spark(0, 1.3, 6.8, 18); say('Gate unlocked!'); },
      zooRoar() { audio.play('roar', { g: .9, r: .85 }); shake(.45); fx.dust(zoo.g.x, .2, zoo.g.z, 10, 7, .7); say('Scanning exhibit...'); },
      tireHit({ x, z }) { audio.play('soft', { g: .55, r: .9 }); fx.dust(x, 1.2, z, 3, 1.2, .35); },
      hint({ text }) { feed('Exhibit', text, 'think'); },
      escape({ label, t }) { mode = 'zoo_win'; zooWinT = 0; audio.play('roar', { g: 1, r: .8 }); audio.play('win', { g: .65 }); shake(.6); say(`Escaped! ${label} (${mmss(t)})`); feed('Harambe', `${label} in ${mmss(t)}`); },
    };
    zoo.listen((n, e) => onZoo[n]?.(e));
    fx = new Fx(scene); debris = new Debris(scene, world, Q, { onBounce: (x, y, z, sp, wet) => { fx.dust(x, y, z, 1, .8, .28, .35); if (wet > .3) fx.mudSplash(x, y, z, 2, 1.4, 1.8); } }); reset(initMatchLevel); size(); portrait(); zooWorld.sync(zoo, 0); step(.016); draw(.016);
    body.classList.remove('loading'); $('play').disabled = false; syncTitleUI();
    window.HR = { M, get g() { return activeG(); }, get crowd() { return crowd; }, zoo, C, keys, act, step, draw, R, get mode() { return mode; }, get startLevel() { return startLevel; }, start, startZoo, fx, get world() { return world; }, zooWorld, debris, peds, traffic, wrecks }; window.done = 1; if (!TEST) { last = performance.now(); requestAnimationFrame(loop); } }
  catch (e) { console.error(e); $('pl').textContent = 'Could not start'; $('sub').textContent = 'This game needs WebGL 2. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration on. (' + e.message + ')'; }
})();
