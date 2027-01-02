// Procedural animation for the men. Each clip writes 18 local Euler triples; the crowd damps towards them,
// which gives free cross-fades between every pair of states.
import { B, NB, PARENT } from './skeleton.js?v=fa1484d';
import { qeuler, qmul, qrot, qframe, skinMat } from './math.js?v=fa1484d';
const { sin, cos, max, abs, PI } = Math;
const s = (E, b, x, y = 0, z = 0) => { E[b*3] = x; E[b*3+1] = y; E[b*3+2] = z; };
// arm(E, isLeft, forward, out, elbow, twist) / leg(E, isLeft, forward, out, knee)
const arm = (E, L, f, o, e, t = 0) => { const k = L ? 1 : -1; s(E, L ? B.uarmL : B.uarmR, -f, t*k, o*k); s(E, L ? B.farmL : B.farmR, -e); };
const leg = (E, L, f, o, k) => { const d = L ? 1 : -1; s(E, L ? B.thighL : B.thighR, -f, 0, o*d); s(E, L ? B.shinL : B.shinR, k); s(E, L ? B.footL : B.footR, (f-k)*.9); };
const torso = (E, p, sp, ch, hd, yaw = 0, roll = 0) => { s(E, B.pelvis, p, yaw, roll); s(E, B.spine, sp); s(E, B.chest, ch); s(E, B.head, hd); };
const hit = (k, a, b) => k < a ? 0 : k < b ? (k-a)/(b-a) : 1-(k-b)/(1-b);
export const CLIPS = {
  idle(E, t, m) { const b = sin(t*2+m.seed*6); torso(E, 0, .05+b*.01, .04+b*.02, .05, 0, sin(t*.7+m.seed*9)*.04); E[B.head*3+1] = sin(t*.5+m.seed*20)*.3; arm(E, 1, .1, .14, .3); arm(E, 0, .1, .14, .3); leg(E, 1, .05, .09, .08); leg(E, 0, -.03, .09, .05); },
  guard(E, t, m) { const b = sin(t*7+m.seed*6); torso(E, .08, .12, .16+b*.02, -.15, -.45); E[B.spine*3+1] = .12; E[B.chest*3+1] = .15; E[B.head*3+1] = .18; arm(E, 1, 1+b*.06, .25, 1.75, .3); arm(E, 0, .75-b*.06, .2, 2, .35); leg(E, 1, .42, .14, .5+b*.06); leg(E, 0, -.18, .16, .42+b*.06); },
  run(E, t, m) { const p = m.phase, a = sin(p); torso(E, .18, .08, .08, -.25, a*.1); E[B.spine*3+1] = -a*.12; E[B.chest*3+1] = -a*.16; arm(E, 1, -a*.85+.15, .12, 1.45); arm(E, 0, a*.85+.15, .12, 1.45); leg(E, 1, a*.85+.2, .03, max(0, -cos(p))*1.3+.25); leg(E, 0, -a*.85+.2, .03, max(0, cos(p))*1.3+.25); },
  walk(E, t, m) { const p = m.phase, a = sin(p); torso(E, .05, .03, .06, 0, a*.08); E[B.chest*3+1] = -a*.12; arm(E, 1, -a*.45, .1, .5); arm(E, 0, a*.45, .1, .5); leg(E, 1, a*.45, .04, max(0, -cos(p))*.8+.1); leg(E, 0, -a*.45, .04, max(0, cos(p))*.8+.1); },
  flee(E, t, m) { CLIPS.run(E, t, m); const w = t*17+m.seed*9; s(E, B.spine, -.05); s(E, B.chest, -.1, 0, sin(w*.5)*.1); s(E, B.head, -.3, sin(w*.3)*.5); s(E, B.jaw, .45); arm(E, 1, 2.6+sin(w)*.35, .5+cos(w)*.25, .5+sin(w*1.3)*.4); arm(E, 0, 2.6+sin(w+2)*.35, .5+cos(w+2)*.25, .5+sin(w*1.2)*.4); },
  cower(E, t, m) { const w = sin(t*26+m.seed*9)*.03; torso(E, .2+w, .4, .45, .5+w); s(E, B.jaw, .3); arm(E, 1, 2.2, .25, 2.1, .7); arm(E, 0, 2.2, .25, 2.1, .7); leg(E, 1, 1.5, .15, 2.1); leg(E, 0, 1.35, .15, 2); },
  punch(E, t, m) { const k = m.act, w = k < .4 ? k/.4 : 0, h = hit(k, .4, .6); torso(E, .15+h*.15, .1+h*.1, .12+h*.1, -.1, -.5-w*.3+h*.9); E[B.chest*3+1] = -w*.5+h*.6; E[B.head*3+1] = .4+w*.5-h*1.2; s(E, B.jaw, h*.3); arm(E, 1, .9, .3, 1.8, .3); arm(E, 0, .5-w*.9+h*1.05, .35+w*.3-h*.25, 1.9*(1-h)+.08, .2); leg(E, 1, .55+h*.2, .1, .6+h*.2); leg(E, 0, -.35-h*.15, .12, .35); },
  kick(E, t, m) { const k = m.act, w = k < .4 ? k/.4 : 0, h = hit(k, .4, .62); torso(E, -.1-h*.25, .15, .1, .15, .2); arm(E, 1, .4, .8+h*.3, .8); arm(E, 0, .3, .9+h*.3, .8); leg(E, 1, .05, .1, .25); leg(E, 0, -w*.6+h*1.45, .1, w*1.3+(1-h)*.3); },
  climb(E, t, m) { const w = sin(t*9+m.seed*9); torso(E, .12, .15, .1, -.25, w*.12); E[B.head*3+1] = w*.2; s(E, B.jaw, .25+w*.15); arm(E, 1, 2.1+w*.15, .5, .7); arm(E, 0, 1.7-w*.6, .55, 1.2+w*.6); leg(E, 1, 1.15, .75, 1.5+w*.2); leg(E, 0, 1.15, .75, 1.5-w*.2); },
  jump(E) { torso(E, .35, .1, .05, -.4); s(E, B.jaw, .5); arm(E, 1, 2.5, .4, .3); arm(E, 0, 2.5, .4, .3); leg(E, 1, .7, .2, 1.3); leg(E, 0, -.2, .2, .9); },
  cheer(E, t, m) { const b = abs(sin(t*6+m.seed*6)); torso(E, 0, -.05, -.1, -.25, sin(t*2+m.seed*5)*.3); s(E, B.jaw, .35); arm(E, 1, 2.7+b*.2, .35, .4-b*.3); arm(E, 0, 2.7+b*.2, .35, .4-b*.3); leg(E, 1, b*.25, .1, b*.5); leg(E, 0, b*.25, .1, b*.5); },
  taunt(E, t, m) { const b = sin(t*9); torso(E, .02, .05, .05, -.15, -.2); E[B.head*3+1] = sin(t*5)*.25; s(E, B.jaw, .2+b*.15); arm(E, 1, .3, .25, .5); arm(E, 0, 1.35, .25, .5+abs(b)*.8); leg(E, 1, .15, .12, .15); leg(E, 0, -.1, .12, .1); },
};
// The penguin pilot (rules.js CROWDS.penguins). Same 18 bones: the arms are flippers (uarm, farm, hand along the flipper),
// and the legs are short. Each clip takes the place of the man's clip of the same name, plus slide: the belly toboggan they charge in.
const flip = (E, L, f, o, bend = 0) => arm(E, L, f, o, bend);
export const PENGUIN_CLIPS = {
  idle(E, t, m) { const b = sin(t*2.4+m.seed*6); torso(E, .02, .02, .03+b*.01, .06, 0, sin(t*.8+m.seed*9)*.05); E[B.head*3+1] = sin(t*.55+m.seed*20)*.55; flip(E, 1, .04, .12+b*.02); flip(E, 0, .04, .12-b*.02); leg(E, 1, .02, .05, .04); leg(E, 0, -.02, .05, .04); },
  guard(E, t, m) { const b = sin(t*7+m.seed*6); torso(E, .14, .06, .06, -.12, 0, b*.04); flip(E, 1, .45, .62+b*.1, .1); flip(E, 0, .45, .62-b*.1, .1); leg(E, 1, .12, .12, .2); leg(E, 0, -.08, .12, .2); },
  walk(E, t, m) { const p = m.phase, a = sin(p); torso(E, .04, .02, .03, .05+sin(p*2)*.04, a*.1, a*.17); flip(E, 1, .05, .34+abs(a)*.1); flip(E, 0, .05, .34+abs(a)*.1); leg(E, 1, a*.35, .03, max(0, -cos(p))*.5); leg(E, 0, -a*.35, .03, max(0, cos(p))*.5); },
  run(E, t, m) { const p = m.phase, a = sin(p), f = sin(p*2)*.25; torso(E, .16, .04, .04, -.12, a*.12, a*.22); flip(E, 1, -.35+f, .78+f); flip(E, 0, -.35-f, .78-f); leg(E, 1, a*.5+.1, .03, max(0, -cos(p))*.7); leg(E, 0, -a*.5+.1, .03, max(0, cos(p))*.7); },
  slide(E, t, m) { const p = m.phase, a = sin(p), w = sin(t*11+m.seed*9); torso(E, 1.42, .05, .04, -.75, a*.05, w*.05); s(E, B.neck, -.45); flip(E, 1, -.25+w*.35, .6+w*.1); flip(E, 0, -.25-w*.35, .6-w*.1); leg(E, 1, -.35+a*.45, .06, .25); leg(E, 0, -.35-a*.45, .06, .25); },
  flee(E, t, m) { CLIPS_P_RUN(E, t, m); const w = t*19+m.seed*9; s(E, B.head, -.35, sin(w*.3)*.5); flip(E, 1, .9+sin(w)*.7, 1.25+cos(w)*.2); flip(E, 0, .9+sin(w+2)*.7, 1.25+cos(w+2)*.2); },
  cower(E, t, m) { const w = sin(t*26+m.seed*9)*.03; torso(E, .28+w, .2, .2, .65+w); flip(E, 1, .7, -.08, .3); flip(E, 0, .7, -.08, .3); leg(E, 1, .9, .1, 1.5); leg(E, 0, .85, .1, 1.45); },
  punch(E, t, m) { const k = m.act, w = k < .4 ? k/.4 : 0, h = hit(k, .4, .6); torso(E, .15+h*.2, .05, .06+h*.06, -.1, -.5-w*.3+h*.95, h*.08); E[B.head*3+1] = .4+w*.4-h*1.1; flip(E, 1, .1, .55); flip(E, 0, -1.1*w+h*1.5+.1, .95-h*.6+w*.2, .1); leg(E, 1, .25+h*.15, .06, .25); leg(E, 0, -.15, .06, .2); },
  kick(E, t, m) { const k = m.act, w = k < .4 ? k/.4 : 0, h = hit(k, .4, .62); torso(E, .18-w*.15+h*.62, .04, .06+h*.12, -.45*w+h*.35); s(E, B.neck, -.35*w+h*.55); flip(E, 1, -.55, .65+h*.2); flip(E, 0, -.55, .65+h*.2); leg(E, 1, .1+h*.25, .06, .2); leg(E, 0, -.1, .06, .15); },
  climb(E, t, m) { const w = sin(t*10+m.seed*9); torso(E, .15, .08, .06, -.25, w*.12); flip(E, 1, 1.25+w*.5, .8); flip(E, 0, 1.25-w*.5, .8); leg(E, 1, .8+w*.4, .3, .6); leg(E, 0, .8-w*.4, .3, .6); },
  jump(E) { torso(E, .22, .06, .04, -.35); flip(E, 1, .3, 1.4); flip(E, 0, .3, 1.4); leg(E, 1, .6, .1, .9); leg(E, 0, .5, .1, .8); },
  cheer(E, t, m) { const b = abs(sin(t*9+m.seed*6)); torso(E, -.04, -.04, -.05, -.4, sin(t*2+m.seed*5)*.25); flip(E, 1, .15, .35+b*1.15); flip(E, 0, .15, .35+b*1.15); leg(E, 1, b*.2, .06, b*.4); leg(E, 0, b*.2, .06, b*.4); },
  taunt(E, t, m) { const b = sin(t*9); torso(E, -.06, -.08, -.12, -.55); s(E, B.neck, -.3); E[B.head*3+1] = sin(t*5)*.2; flip(E, 1, -.6, .5+abs(b)*.35); flip(E, 0, -.6, .5+abs(b)*.35); leg(E, 1, .06, .08, .06); leg(E, 0, -.04, .08, .05); },
};
const CLIPS_P_RUN = PENGUIN_CLIPS.run;
CLIPS.slide = CLIPS.run;   // a man never slides; if he is ever asked to, he runs
export const CLIPSETS = { men: CLIPS, penguins: PENGUIN_CLIPS };
// every limb bone gets a fixed pre-rotation so that "identity" means hanging straight down
export function makeAlign(J) {
  const A = new Float32Array(NB*4), t = new Float32Array(4); for (let b = 0; b < NB; b++) A[b*4+3] = 1;
  const dir = (b, a, c) => { const x = J[a][0]-J[c][0], y = J[a][1]-J[c][1], z = J[a][2]-J[c][2], l = Math.hypot(x, y, z); qframe(t, 0, x/l, y/l, z/l, 1, 0, 0); A.set([-t[0], -t[1], -t[2], t[3]], B[b]*4); };
  for (const S of ['L', 'R']) { dir('uarm'+S, B['uarm'+S], B['farm'+S]); dir('farm'+S, B['farm'+S], B['hand'+S]); dir('hand'+S, B['farm'+S], B['hand'+S]); dir('thigh'+S, B['thigh'+S], B['shin'+S]); dir('shin'+S, B['shin'+S], B['foot'+S]); }
  return A;
}
const loc = new Float32Array(4), qa = new Float32Array(4), v = new Float32Array(3);
export function fkQuats(E, eo, Q, qo, yaw, pitch = 0, roll = 0) {
  qeuler(qa, 0, pitch, yaw, roll);
  for (let b = 0; b < NB; b++) { qeuler(loc, 0, E[eo+b*3], E[eo+b*3+1], E[eo+b*3+2]); if (b) qmul(Q, qo+b*4, Q, qo+PARENT[b]*4, loc, 0); else qmul(Q, qo, qa, 0, loc, 0); }
}
// canonical quats + pelvis position -> joint positions (JP) and, if M is given, skin matrices
export function solve(Q, qo, rest, align, scale, px, py, pz, JP, jo, M, mo) {
  for (let b = 0; b < NB; b++) {
    const j = (jo+b)*3, r = rest[b];
    if (b) { const pr = PARENT[b], a = rest[pr], k = (jo+pr)*3; qmul(loc, 0, Q, qo+pr*4, align, pr*4); qrot(v, 0, loc, 0, (r[0]-a[0])*scale, (r[1]-a[1])*scale, (r[2]-a[2])*scale); JP[j] = JP[k]+v[0]; JP[j+1] = JP[k+1]+v[1]; JP[j+2] = JP[k+2]+v[2]; }
    else { JP[0+j] = px; JP[j+1] = py; JP[j+2] = pz; }
    if (M) { qmul(qa, 0, Q, qo+b*4, align, b*4); skinMat(M, mo+b*12, qa, 0, scale, JP[j], JP[j+1], JP[j+2], r[0], r[1], r[2]); }
  }
}
