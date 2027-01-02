// Level 1: Zoo Exhibit Escape Room — pure deterministic simulation (zero browser or renderer deps).
// Three escape routes:
//   1. Lockpick: gather Bent Fence Wire + smash Supply Crate for Tension Wrench, pick 3 padlock pins at North Gate.
//   2. Ramp: gather any 3 of 4 timbers (log1, log2, plank, pallet) and stack them at East Wall, climb out.
//   3. Glass: grab Granite Boulder and hurl it at the fractured West Viewing Glass (or finish weakened glass with a punch/slam).
import { Gorilla } from './gorilla.js?v=4a2126e';
import { clamp, damp, lerp } from './math.js?v=4a2126e';

const { sin, cos, abs, max, min, hypot, atan2 } = Math;
const o3 = new Float32Array(3);

export const ZOO = {
  halfX: 9.0,
  halfZ: 7.0,
  wallH: 3.2,
  eastCrestH: 2.6,
  gate: { x: 0, z: 7.0, halfW: 1.2 },
  ramp: { x0: 4.2, x1: 8.8, halfW: 1.55, heights: [0, 0.85, 1.65, 2.45] },
  glass: { x: -9.0, z: 1.0, halfW: 1.5 },
  crate: { x: -5.4, z: -4.0, r: 0.95 },
  tirePost: { x: 3.4, z: -2.6, r: 0.45 },
  rockShelf: { x: -0.6, z: -5.5, r: 1.55, h: 0.72 },
  sign: { x: 2.6, z: 6.4 },
};

const PICK_ZONES = [
  [0.26, 0.74],
  [0.30, 0.70],
  [0.34, 0.66],
];

function initialItems() {
  return [
    { id: 'wire', kind: 'tool', name: 'Bent Fence Wire', x: 5.4, y: 0, z: -4.8, vx: 0, vy: 0, vz: 0, yaw: 0.4, state: 'world' },
    { id: 'wrench', kind: 'tool', name: 'Tension Wrench', x: -5.4, y: 0, z: -4.0, vx: 0, vy: 0, vz: 0, yaw: 1.1, state: 'hidden' },
    { id: 'log1', kind: 'ramp', name: 'Fallen Log', x: 2.0, y: 0, z: -4.4, vx: 0, vy: 0, vz: 0, yaw: 0.3, state: 'world' },
    { id: 'log2', kind: 'ramp', name: 'Enrichment Log', x: -2.6, y: 0, z: -4.8, vx: 0, vy: 0, vz: 0, yaw: -0.45, state: 'world' },
    { id: 'plank', kind: 'ramp', name: 'Timber Plank', x: -5.4, y: 0, z: -4.0, vx: 0, vy: 0, vz: 0, yaw: 0.15, state: 'hidden' },
    { id: 'pallet', kind: 'ramp', name: 'Shipping Pallet', x: 6.0, y: 0, z: 4.4, vx: 0, vy: 0, vz: 0, yaw: -0.35, state: 'world' },
    { id: 'boulder', kind: 'heavy', name: 'Granite Boulder', x: -6.0, y: 0, z: -0.6, vx: 0, vy: 0, vz: 0, yaw: 0.0, state: 'world' },
  ];
}

export class ZooLevel {
  constructor({ gorilla }) {
    this.g = new Gorilla(gorilla);
    this.fans = [];
    this.input = { mx: 0, mz: 0, run: false, aim: 0, pitch: 0 };
    this.hooks = this.makeHooks();
    this.reset();
  }

  listen(fn) { this.fans.push(fn); }
  emit(name, data = {}) { for (const f of this.fans) f(name, data); }

  reset() {
    this.g.reset();
    this.g.x = 0;
    this.g.y = 0;
    this.g.z = -1.5;
    this.g.yaw = 0;
    this.t = 0;
    this.mode = 'ready';
    this.escaped = null;
    this.hasWire = false;
    this.hasWrench = false;
    this.carried = null;
    this.crateHp = 2;
    this.rampStage = 0;
    this.glassHp = 2;
    this.gateOpen = false;
    this.gateAngle = 0;
    this.lockPins = 0;
    this.picking = false;
    this.pickPos = 0.5;
    this.pickDir = 1;
    this.senseT = 0;
    this.tireSwing = 0;
    this.tireVel = 0;
    this.hint = '';
    this.hintT = 0;
    this._softDrop = false;
    this.items = initialItems();
    this.g.solve(0);
  }

  start() {
    this.mode = 'play';
    this.emit('zooStart');
  }

  setHint(msg, dur = 3.2) {
    this.hint = msg;
    this.hintT = dur;
    this.emit('hint', { text: msg });
  }

  item(id) {
    return this.items.find(it => it.id === id);
  }

  floorY(x, z) {
    if (this.rampStage > 0 && x >= ZOO.ramp.x0 && x <= ZOO.ramp.x1 + 0.3 && abs(z) <= ZOO.ramp.halfW) {
      return clamp((x - ZOO.ramp.x0) / (ZOO.ramp.x1 - ZOO.ramp.x0), 0, 1) * ZOO.ramp.heights[this.rampStage];
    }
    if (hypot(x - ZOO.rockShelf.x, z - ZOO.rockShelf.z) <= ZOO.rockShelf.r) {
      return ZOO.rockShelf.h;
    }
    return 0;
  }

  pickZone() {
    const idx = clamp(this.lockPins, 0, PICK_ZONES.length - 1);
    return PICK_ZONES[idx];
  }

  pickAttempt() {
    if (!this.picking) return;
    const [lo, hi] = this.pickZone();
    if (this.pickPos >= lo && this.pickPos <= hi) {
      this.lockPins++;
      this.emit('pickPin', { pins: this.lockPins });
      if (this.lockPins >= 3) {
        this.gateOpen = true;
        this.picking = false;
        this.setHint('Padlock sprung! Walk through the North Gate!', 4.0);
        this.emit('unlock');
      }
    } else {
      this.emit('pickMiss', { pins: this.lockPins });
    }
  }

  hitCrate(dmg) {
    if (this.crateHp <= 0) return;
    this.crateHp = max(0, this.crateHp - dmg);
    if (this.crateHp > 0) {
      this.emit('crateHit', { hp: this.crateHp, x: ZOO.crate.x, z: ZOO.crate.z });
      this.setHint('Crate cracking! Hit it again!', 2.2);
    } else {
      const wr = this.item('wrench');
      const pl = this.item('plank');
      if (wr && wr.state === 'hidden') {
        wr.state = 'world';
        wr.x = -4.8; wr.y = 0.2; wr.z = -3.5;
      }
      if (pl && pl.state === 'hidden') {
        pl.state = 'world';
        pl.x = -5.8; pl.y = 0.2; pl.z = -3.1;
      }
      this.emit('crateBreak', { x: ZOO.crate.x, z: ZOO.crate.z });
      this.setHint('Supply crate smashed! Grab the Tension Wrench & Timber Plank!', 3.6);
    }
  }

  hitGlass(dmg) {
    if (this.glassHp <= 0) return;
    this.glassHp = max(0, this.glassHp - dmg);
    if (this.glassHp === 1) {
      this.emit('glassCrack', { hp: this.glassHp, x: ZOO.glass.x, z: ZOO.glass.z });
      this.setHint('Viewing glass spider-webbed! Hit it again to shatter!', 3.2);
    } else {
      this.emit('glassShatter', { x: ZOO.glass.x, z: ZOO.glass.z });
      this.setHint('Glass shattered! Escape through the West Gallery!', 4.0);
    }
  }

  nearestWorldItem(maxDist = 2.6) {
    const g = this.g;
    let best = null, bd = maxDist;
    for (const it of this.items) {
      if (it.state !== 'world') continue;
      const d = hypot(it.x - g.x, it.z - g.z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  win(route, label) {
    if (this.mode === 'escaped') return;
    this.mode = 'escaped';
    this.picking = false;
    this.escaped = { route, label, t: this.t };
    this.g.start('roar');
    this.emit('escape', this.escaped);
  }

  makeHooks() {
    const self = this;
    return {
      step(i, gallop) { self.emit('step', { limb: i, gallop }); },
      beat() { self.emit('beat'); },
      fist() {},
      grab() {},
      release() {},
      jump() {
        const { g, input } = self;
        const go = input.mx || input.mz;
        const a = go ? atan2(input.mx, input.mz) : g.yaw;
        const k = go ? (input.run ? 9 : 6.5) : 2;
        g.vy = 9.4;
        g.vx = sin(a) * k;
        g.vz = cos(a) * k;
        self.emit('jump');
      },
      slam() {
        const g = self.g;
        if (self._softDrop) { self._softDrop = false; return; }
        self.emit('slam', { x: g.x, z: g.z });
        if (self.crateHp > 0 && hypot(g.x - ZOO.crate.x, g.z - ZOO.crate.z) < 3.2) {
          self.hitCrate(1);
        }
        if (self.glassHp === 1 && hypot(g.x - ZOO.glass.x, g.z - ZOO.glass.z) < 3.4) {
          self.hitGlass(1);
        }
      },
      roar() { self.emit('zooRoar'); },
      shake() {},
    };
  }

  act(button) {
    if (this.mode !== 'play') return 'not playing';
    const g = this.g;
    if (button === 'shake') button = 'interact';

    if (button === 'punch') {
      if (this.picking) { this.pickAttempt(); return ''; }
      if (g.air || g.busy()) return 'busy';
      g.side = -g.side;
      g.start('punch');
      this.emit('swing', { club: false });
      const hx = g.x + sin(g.yaw) * 1.3;
      const hz = g.z + cos(g.yaw) * 1.3;
      if (this.crateHp > 0 && hypot(hx - ZOO.crate.x, hz - ZOO.crate.z) < 2.1) {
        this.hitCrate(1);
      } else if (this.glassHp > 0 && g.x < -6.4 && abs(g.z - ZOO.glass.z) < 2.2) {
        if (this.glassHp === 1) this.hitGlass(1);
        else {
          this.emit('glassThud', { x: ZOO.glass.x, z: ZOO.glass.z });
          this.setHint('Too thick bare-handed — throw the Granite Boulder at it!', 3.2);
        }
      } else if (hypot(hx - ZOO.tirePost.x, hz - ZOO.tirePost.z) < 2.0) {
        this.tireVel += 6.5;
        this.emit('tireHit', { x: ZOO.tirePost.x, z: ZOO.tirePost.z });
      }
      return '';
    }

    if (button === 'grab' || button === 'interact') {
      if (this.picking) { this.pickAttempt(); return ''; }
      // 1) North Gate lockpick
      if (hypot(g.x - ZOO.gate.x, g.z - 6.3) < 2.5 && !this.gateOpen) {
        if (this.hasWire && this.hasWrench) {
          this.picking = true;
          this.pickPos = 0.15;
          this.pickDir = 1;
          this.emit('pickStart');
          return '';
        }
        if (!this.carried) {
          if (!this.hasWire && !this.hasWrench) this.setHint('Locked! Gather Bent Wire + Tension Wrench (smash the supply crate)');
          else if (!this.hasWire) this.setHint('Need Bent Fence Wire from the South-East corner!');
          else this.setHint('Need Tension Wrench — smash the Supply Crate!');
          return '';
        }
      }
      // 2) East Wall Ramp build
      if (this.carried?.kind === 'ramp' && g.x > 3.2 && abs(g.z) < 2.8 && this.rampStage < 3) {
        const it = this.carried;
        it.state = 'used';
        this.carried = null;
        this.rampStage++;
        g.start('grab');
        this.emit('rampBuild', { stage: this.rampStage, needed: 3 });
        if (this.rampStage >= 3) this.setHint('Ramp complete! Climb up and over the East Wall!', 4.0);
        else this.setHint(`Ramp ${this.rampStage}/3 built — bring ${3 - this.rampStage} more timber!`, 2.8);
        return '';
      }
      // 3) Throw Granite Boulder at West Glass
      if (this.carried?.kind === 'heavy' && g.x < -4.2 && abs(g.z - ZOO.glass.z) < 3.2 && this.glassHp > 0) {
        const it = this.carried;
        this.carried = null;
        it.state = 'thrown';
        it.y = max(it.y, 1.15);
        const tx = ZOO.glass.x, tz = ZOO.glass.z;
        const dx = tx - it.x, dz = tz - it.z, d = hypot(dx, dz) || 1;
        const spd = 14.0;
        it.vx = (dx / d) * spd;
        it.vz = (dz / d) * spd;
        it.vy = clamp(d * 0.85, 2.8, 4.6);
        g.start('throw');
        this.emit('throwItem', { item: it });
        return '';
      }
      // 4) Throw/drop carried item along aim
      if (this.carried) {
        const it = this.carried;
        this.carried = null;
        it.state = 'thrown';
        it.y = max(it.y, 0.9);
        const a = this.input.aim ?? g.yaw;
        const spd = it.kind === 'heavy' ? 12.5 : 8.5;
        it.vx = sin(a) * spd;
        it.vz = cos(a) * spd;
        it.vy = 4.2;
        g.start('throw');
        this.emit('throwItem', { item: it });
        return '';
      }
      // 5) Pick up nearest world item
      const near = this.nearestWorldItem(2.6);
      if (near) {
        g.start('grab');
        if (near.kind === 'tool') {
          near.state = 'pocket';
          if (near.id === 'wire') this.hasWire = true;
          if (near.id === 'wrench') this.hasWrench = true;
          this.setHint(`Picked up ${near.name}!`, 2.6);
        } else {
          near.state = 'carried';
          this.carried = near;
          if (near.kind === 'ramp') this.setHint(`Carrying ${near.name} — bring it to the East Ramp Zone!`, 3.0);
          else this.setHint(`Carrying ${near.name} — hurl it at the West Cracked Glass!`, 3.0);
        }
        this.emit('pickup', { item: near });
        return '';
      }
      // 6) Contextual hints when empty-handed
      if (this.crateHp > 0 && hypot(g.x - ZOO.crate.x, g.z - ZOO.crate.z) < 2.8) {
        this.setHint('Punch or Slam [LMB / Space] to smash the Supply Crate!');
      } else if (g.x > 4.2 && abs(g.z) < 2.8 && this.rampStage < 3) {
        this.setHint(`East Wall Ramp (${this.rampStage}/3) — bring logs, planks, or pallet here!`);
      } else if (g.x < -5.8 && abs(g.z - ZOO.glass.z) < 2.8 && this.glassHp > 0) {
        this.setHint(this.glassHp === 2 ? 'Cracked viewing glass — grab the Granite Boulder and throw it!' : 'Glass weakened! Punch, slam, or throw the boulder to shatter!');
      } else if (hypot(g.x - ZOO.sign.x, g.z - ZOO.sign.z) < 2.6) {
        this.setHint('Keeper Memo: 1) Wire+Wrench picks gate  2) 3 timbers build East ramp  3) Cracked glass hates rocks!', 4.2);
      }
      return '';
    }

    if (button === 'leap') {
      if (this.picking) { this.pickAttempt(); return ''; }
      if (g.air || g.busy()) return 'busy';
      g.start('leap');
      return '';
    }

    if (button === 'roar') {
      if (this.picking) this.picking = false;
      if (g.air || g.busy()) return 'busy';
      g.start('roar');
      this.senseT = 5.5;
      this.emit('zooRoar');
      return '';
    }

    return '';
  }

  step(dt) {
    dt = min(dt, 1 / 20);
    this.t += dt;
    this.senseT = max(0, this.senseT - dt);
    this.hintT = max(0, this.hintT - dt);
    if (this.hintT <= 0) this.hint = '';
    this.gateAngle = damp(this.gateAngle, this.gateOpen ? 1.68 : 0, 5, dt);

    // Damped tire swing pendulum
    const kT = 11.0;
    this.tireVel += (-kT * this.tireSwing - 1.3 * this.tireVel) * dt;
    this.tireSwing += this.tireVel * dt;

    const g = this.g;
    const play = this.mode === 'play';
    const want = play ? hypot(this.input.mx, this.input.mz) : 0;

    if (this.picking) {
      if (!play || want > 0.25) {
        this.picking = false;
      } else {
        const speed = 1.15 + this.lockPins * 0.30;
        this.pickPos += this.pickDir * speed * dt;
        if (this.pickPos >= 1) { this.pickPos = 1; this.pickDir = -1; }
        else if (this.pickPos <= 0) { this.pickPos = 0; this.pickDir = 1; }
      }
    }

    const effInput = (play && !this.picking)
      ? this.input
      : { mx: 0, mz: 0, run: false, aim: this.input.aim, pitch: this.input.pitch };

    const wasAir = g.air, prevVy = g.vy;
    g.update(dt, effInput, this.hooks);

    // Elevated floor & ramp physics
    const fy = this.floorY(g.x, g.z);
    if (!g.air) {
      if (g.y > fy + 0.45) {
        g.air = true;
        g.vy = 0;
        this._softDrop = true;
      } else {
        g.y = damp(g.y, fy, 20, dt);
        this._softDrop = false;
      }
    } else if (g.y <= fy && g.vy <= 0 && fy > 0) {
      g.y = fy;
      g.air = false;
      g.vy = 0;
      if (!this._softDrop && prevVy < -5.5) {
        g.vx *= 0.25;
        g.vz *= 0.25;
        g.start('land');
        this.hooks.slam();
      }
      this._softDrop = false;
    }
    if (wasAir && !g.air && this._softDrop) this._softDrop = false;

    // Push out from intact supply crate & tire post
    if (this.crateHp > 0) {
      const dx = g.x - ZOO.crate.x, dz = g.z - ZOO.crate.z, d = hypot(dx, dz) || 1e-4;
      const minD = ZOO.crate.r + 0.65;
      if (d < minD && g.y < 1.3) {
        g.x = ZOO.crate.x + (dx / d) * minD;
        g.z = ZOO.crate.z + (dz / d) * minD;
      }
    }
    {
      const dx = g.x - ZOO.tirePost.x, dz = g.z - ZOO.tirePost.z, d = hypot(dx, dz) || 1e-4;
      const minD = ZOO.tirePost.r + 0.55;
      if (d < minD && g.y < 2.2) {
        g.x = ZOO.tirePost.x + (dx / d) * minD;
        g.z = ZOO.tirePost.z + (dz / d) * minD;
      }
    }

    // Wall containment & escape detection
    // North wall (Keeper's Gate)
    if (g.z > 6.55) {
      if (this.gateOpen && abs(g.x - ZOO.gate.x) < ZOO.gate.halfW + 0.05) {
        if (g.z > 7.25) this.win('lock', "Out the Keeper's Gate");
      } else {
        g.z = 6.55;
        if (g.vz > 0) g.vz = 0;
      }
    }
    // East wall (Buildable Ramp)
    if (g.x > 8.55) {
      if (this.rampStage >= 3 && abs(g.z) < ZOO.ramp.halfW && g.y >= 2.0) {
        if (g.x > 8.8) this.win('ramp', 'Over the East Wall');
      } else {
        g.x = 8.55;
        if (g.vx > 0) g.vx = 0;
      }
    }
    // West wall (Fractured Viewing Glass)
    if (g.x < -8.55) {
      if (this.glassHp <= 0 && abs(g.z - ZOO.glass.z) < ZOO.glass.halfW - 0.05) {
        if (g.x < -8.8) this.win('glass', 'Through the Viewing Glass');
      } else {
        g.x = -8.55;
        if (g.vx < 0) g.vx = 0;
      }
    }
    // South wall
    if (g.z < -6.55) {
      g.z = -6.55;
      if (g.vz < 0) g.vz = 0;
    }

    // Sync final bone matrices with clamped world coordinates
    g.solve(0);

    // Update thrown items
    for (const it of this.items) {
      if (it.state !== 'thrown') continue;
      it.vy -= 21 * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      if (it.kind === 'heavy' && this.glassHp > 0 && it.x <= -8.25 && abs(it.z - ZOO.glass.z) < 2.3) {
        this.hitGlass(1);
        it.x = -8.15;
        it.vx = 3.2;
        it.vy = 2.6;
        it.vz *= 0.3;
      }
      if (it.x < -8.3) { it.x = -8.3; it.vx = abs(it.vx) * 0.35; }
      if (it.x > 8.3) { it.x = 8.3; it.vx = -abs(it.vx) * 0.35; }
      if (it.z < -6.3) { it.z = -6.3; it.vz = abs(it.vz) * 0.35; }
      if (it.z > 6.3) { it.z = 6.3; it.vz = -abs(it.vz) * 0.35; }
      const ify = this.floorY(it.x, it.z);
      if (it.y <= ify) {
        it.y = ify;
        it.vx = it.vy = it.vz = 0;
        it.state = 'world';
        this.emit('itemLand', { item: it });
      }
    }

    // Track carried item position in Harambe's right hand
    if (this.carried) {
      g.fistPos(1, o3);
      this.carried.x = o3[0];
      this.carried.y = o3[1];
      this.carried.z = o3[2];
      this.carried.yaw = g.yaw;
    }
  }

  prompt() {
    const g = this.g;
    if (this.picking) {
      return {
        text: 'Pick in gold zone',
        sub: `Pin ${this.lockPins + 1} of 3`,
        picking: true,
        lockPins: this.lockPins,
        pickPos: this.pickPos,
        pickZone: this.pickZone(),
      };
    }
    if (this.mode !== 'play') return { text: '', sub: '', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };

    if (hypot(g.x - ZOO.gate.x, g.z - 6.3) < 2.5 && !this.gateOpen) {
      if (this.hasWire && this.hasWrench) return { text: 'Pick Padlock', sub: 'E / Right-Click', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
      return { text: 'Keeper Gate Locked', sub: 'Need Bent Wire + Wrench', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (this.carried?.kind === 'ramp' && g.x > 3.2 && abs(g.z) < 2.8 && this.rampStage < 3) {
      return { text: `Place ${this.carried.name}`, sub: `Ramp ${this.rampStage + 1}/3 · E / Right-Click`, picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (this.carried?.kind === 'heavy' && g.x < -4.2 && abs(g.z - ZOO.glass.z) < 3.2 && this.glassHp > 0) {
      return { text: 'Hurl Boulder at Glass', sub: 'E / Right-Click', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (this.carried) {
      return { text: `Throw ${this.carried.name}`, sub: 'E / Right-Click', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    const near = this.nearestWorldItem(2.6);
    if (near) {
      return { text: `Pick up ${near.name}`, sub: 'E / Right-Click', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (this.crateHp > 0 && hypot(g.x - ZOO.crate.x, g.z - ZOO.crate.z) < 2.8) {
      return { text: 'Smash Supply Crate', sub: `LMB / Space (${this.crateHp} hit${this.crateHp > 1 ? 's' : ''})`, picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (g.x < -5.8 && abs(g.z - ZOO.glass.z) < 2.8 && this.glassHp > 0) {
      return { text: this.glassHp === 2 ? 'Cracked Viewing Glass' : 'Shatter Weakened Glass', sub: this.glassHp === 2 ? 'Throw Granite Boulder here' : 'LMB / Space', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (hypot(g.x - ZOO.sign.x, g.z - ZOO.sign.z) < 2.6) {
      return { text: 'Read Keeper Memo', sub: 'E / Right-Click', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    if (this.hint) {
      return { text: this.hint, sub: '', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
    }
    return { text: '', sub: '', picking: false, lockPins: this.lockPins, pickPos: this.pickPos, pickZone: this.pickZone() };
  }
}
