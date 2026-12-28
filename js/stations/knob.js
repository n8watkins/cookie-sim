// knob.js: the first click and the last. One porcelain knob, one arc, and what it does to the room.
import { Station } from '../game/game.js';
import { clamp, lerp, smooth, v3, m4, quat } from '../core/mathx.js';
import { Item, Material } from '../core/renderer.js';
import { box } from '../core/mesh.js';
import { KNOB, RING } from '../world/layout.js';
import { PAN_OFF, PAN_ASIDE } from '../world/pan.js';
import { Badge, Card } from '../world/words.js';

export const FIRST = { at: [67, -5.6, 17.6], yaw: -0.24, pitch: 0.16, dist: 46, w: 27, h: 18, rise: 0.02, ap: 0.16, ex: 1.15 };
export const LIGHT = 0.35, FULL = 2.7;          // the igniter needs this much of a turn; the end stop is here (radians)
export const fireOf = a => clamp((a - LIGHT) / (FULL - LIGHT));
const FACE = v3.add(KNOB, [0, 0, 2.6]);

/** What both scenes share: a stiff knob that follows the finger round. */
class Dial extends Station {
  constructor(g) { super(g); this.a = 0; this.v = 0; this.push = 0; this.held = false; this.click = 0; this.handle = () => v3.add(FACE, [-1.2, 1.2, 0]); }
  _show() { const R = this.g.range; R.setKnob(this.a); const m = R.items.knob.model.slice(); m[14] -= this.push * 0.22; R.items.knob.model = m; }
  _centre() { return this.g.r.project(FACE, this.g.w, this.g.h); }
  down(f) { this.held = true; this.pull = null; this.want = 0; this.push = 1; this.v = 0; this.g.audio.fire.tick(0.15); this.g.buzz(5); this._show(); }
  /** Turning is what the finger does round the middle. A straight pull across the top or the side counts as the part of a circle it is.
   *  A straight pull through the middle has no way round, so it takes the knob the way it can still go: `pull` is that line, how nearly it meets the middle, and which way it turns. */
  move(f, dx, dy) {
    if (!this.held) return; const c = this._centre(), rx = f.x - c[0], ry = f.y - c[1], unit = Math.max(14, 1.3 / this.g.cam.cmPerPx), r = Math.max(Math.hypot(rx, ry), unit); const arc = (rx * dy - ry * dx) / (r * r); // clockwise on the screen is positive
    const cm = this.g.cam.cmPerPx, X = f.x - f.x0, Y = f.y - f.y0, L = Math.hypot(X, Y); if (!this.pull && L > 5) { const u = [X / L, Y / L], b = ((f.x0 - c[0]) * u[1] - (f.y0 - c[1]) * u[0]) * cm; this.pull = { u, k: 1 - smooth(0.6, 1.5, Math.abs(b)), s: Math.abs(b) > 0.35 ? Math.sign(b) : this.a < LIGHT ? 1 : -1 }; }
    const p = this.pull, k = p ? p.k * (1 - smooth(0.8, 1.8, Math.abs(X * p.u[1] - Y * p.u[0]) * cm)) : 0, d = k ? lerp(arc, p.s * (dx * p.u[0] + dy * p.u[1]) * cm / 2.3, k) : arc; // once the finger leaves the line it is an arc again
    const was = this.a; this.a = clamp(this.a + d, -0.06, FULL + 0.05); this.ticks(was); this._show();
  }
  ticks() {}
  spring(dt, to) { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.v += ((to - this.a) * 260 - this.v * 19) * h; this.a += this.v * h; } }
  update(dt, active) { if (!active) return; const p = this.held ? 1 : 0; if (this.push !== p) { this.push += (p - this.push) * Math.min(1, dt * 22); if (Math.abs(this.push - p) < 0.01) this.push = p; this._show(); } }
  /** Bots: run a fake finger along an arc of the knob. */
  *arc(from, to, sec, up = true) { const g = this.g, c = this._centre(), R = 2.3 / g.cam.cmPerPx, at = a => [c[0] + Math.sin(a) * R, c[1] - Math.cos(a) * R], n = Math.max(2, Math.round(sec * 30)); g.finger.fake('down', ...at(from)); yield; for (let i = 1; i <= n; i++) { g.finger.fake('move', ...at(lerp(from, to, smooth(0, 1, i / n)))); yield; } if (up) { g.finger.fake('up', ...at(to)); yield; } }
}

export class Knob extends Dial {
  build() {
    const g = this.g; g.badge = new Badge(g); this.about = 'A stove knob in the dark, under a brass badge that says When It Goes Quiet. Turn it and let go to light the fire. How far you turn it is how fierce the fire will be.';
    this.dark = 1; this.slit = [[-60, -1.15], [1.15, 60]].map(([a, b]) => this.add(new Item(box([-60, a, -0.2], [60, b, 0.2]).build(), new Material('slit', 'void surface(inout Surf s,in V v){}', { noEnv: true, twoSided: true }), { name: 'slit', main: false, visible: false })));
  }
  begin() { this.a = 0; this.v = 0; this.lit = false; this.dark = 1; }
  enter(from) {
    const g = this.g; this.lit = false; this.v = 0; this.ready = false; this.dark = 1; this.fire = 0; this.want = 0; if (!from) { this.a = 0; g.range.setFire(0); g.range.setGlow(0); } g.range.setDoor(0); this._show(); g.setDay(g.batch.day, { center: KNOB, extent: 24 }); g.audio.room.at('hob'); this._light(); if (from) g.cam.to(FIRST, 1.8); else { g.cam.cut(FIRST); g.fade = 0; g.fadeIn(2.2); g.relight(undefined, true); }
  }
  /** A blade of late light from the side, and nothing else until the gas catches. */
  _light() {
    const g = this.g, k = this.dark, from = [-6, 24, 78], to = v3.add(KNOB, [0, 1.3, 1]), ax = v3.norm(v3.sub(to, from)); g.lamp({ pos: from, axis: ax, cosOuter: 0.970, color: [62000, 42000, 24000].map(c => c * k * k), radius: 0.3, near: 20, far: 190, fov: 0.52 });
    for (const s of this.slit) { s.visible = true; s.model = m4.trs(v3.mad(from, ax, 52), quat.mul(quat.axis([0, 1, 0], Math.atan2(-ax[0], -ax[2])), quat.axis([0, 0, 1], -0.62))); }
    g.exposure = lerp(1, 0.62, k); const P = g.r.points; const f = this.fire * (this.lit ? 1 - smooth(0.95, 1.33, this.t - this.at0) : 1); P[0].pos = [RING[0], 4.5, RING[2] + 6]; P[0].color = [16 * f, 30 * f, 90 * f]; P[1].pos = [KNOB[0], -24, 22]; P[1].color = [190 * f, 78 * f, 24 * f];
  }
  ticks(was) { const n = a => Math.floor((a - 0.08) / 0.21); if (n(this.a) > n(was)) { this.click++; this.g.audio.fire.tick(clamp(this.a / FULL)); if (this.held) this.g.buzz(4); this.spark = 1; } }
  up() {
    this.held = false; const g = this.g; if (this.a < LIGHT) { if (this.a < 0.1) this.v = 9; return; } const f = fireOf(this.a), b = g.batch; this.lit = true; this.at0 = this.t; b.fire = f; b.startedAt = g.t; g.audio.fire.whoomp(f); g.audio.fire.level(lerp(0.3, 1, f)); g.range.setFire(0.25 + 0.75 * f); g.cam.shake = 0.05 + 0.05 * f; g.buzz(20); g.tell('The gas catches.'); g.in(0.35, () => g.relight()); g.in(1.35, () => { if (g.at === this) g.go(this.skip || 'pan'); this.skip = null; });
  }
  update(dt, active) {
    super.update(dt, active); if (!active) return; const g = this.g; if (!this.held && !this.lit && (this.want || Math.abs(this.a) > 1e-3 || Math.abs(this.v) > 1e-3)) { const was = this.a; this.spring(dt, this.want); this.ticks(was); this._show(); }
    this.spark = Math.max(0, (this.spark || 0) - dt * 14); if (this.lit) { const k = this.t - this.at0, f = g.batch.fire; this.fire = lerp(0.35, 1, f) * smooth(0, 0.10, k) * (1 + 1.6 * Math.exp(-k * 9)); this.dark = 1 - smooth(0, 1.1, k); g.range.setGlow((0.75 + 0.25 * f) * smooth(0.1, 1.6, k)); g.range.setFire((0.25 + 0.75 * f) * (1 + 0.5 * Math.exp(-k * 8))); } else this.fire = 0; this._light(); if (this.spark > 0 && !this.lit) g.r.points[0].color = [60 * this.spark, 80 * this.spark, 130 * this.spark];
  }
  /** It gives a little, clicks, and falls back: not far enough to light. */
  idle(t) { this.want = !this.lit && t > 2.6 && (t - 2.6) % 5 < 0.42 ? 0.29 : 0; }
  leave() { for (const s of this.slit) s.visible = false; this.g.exposure = 1; const g = this.g, P = g.r.points; P[0].color = [0, 0, 0]; P[1].color = [0, 0, 0]; g.lamp({}); g.range.setFire(0.25 + 0.75 * g.batch.fire); g.range.setGlow(0.75 + 0.25 * g.batch.fire); }
  settle(b) { super.settle(b); this.a = g_angle(b.fire); this.g.audio.fire.level(lerp(0.3, 1, b.fire)); }
  *bot(style) { const pause = function* (s) { for (let i = 0; i < s * 30; i++) yield; }; if (style === 'silly') { yield* this.arc(0, 0.2, 0.2); yield* pause(0.6); yield* this.arc(0, -2, 0.4); yield* pause(0.4); this.g.finger.fake('down', 4, 4); yield; this.g.finger.fake('up', 4, 4); yield; } yield* pause(style === 'slow' ? 5 : 0.4); yield* this.arc(-0.9, style === 'fast' ? 2 : style === 'slow' ? -0.2 : 0.62, style === 'fast' ? 0.25 : 1.1); yield* pause(1.3); }
}
const g_angle = fire => LIGHT + (FULL - LIGHT) * fire, CARD_AT = [-34, 4.38, 0];

/** The same arc, back to nothing. Then one step back. */
export class Off extends Dial {
  build() { const g = this.g; this.card = new Card(g); this.next = null; this.grab = { pos: FACE, r: 4.2 }; this.about = 'The knob again, with the fire still on. Turn it back to put the fire out.'; }
  begin() { this.card.item.visible = false; this.out = false; }
  enter() { const g = this.g; this.out = this.back = this.stepped = this.fresh = false; this.a = this.rest = g_angle(g.batch.fire); this.v = 0; this._show(); g.pan.place(PAN_OFF, PAN_ASIDE); g.fadeIn(0.6); g.audio.muffle(0); g.audio.room.at('hob'); g.setDay(g.batch.day, { center: KNOB, extent: 24 }); g.hood(1); g.cam.to(FIRST, 1.4); this.card.write(g.batch); g.relight(); }
  move(f, dx, dy) { if (this.out) return; super.move(f, dx, dy); if (this.a < 0.1) this.kill(); else { const k = fireOf(this.a); this.g.range.setFire(0.25 + 0.75 * k); this.g.audio.fire.level(lerp(0.3, 1, k)); } }
  down(f) { if (!this.out) super.down(f); else this.fresh = this.back; }
  up() { if (this.held) { if (Math.abs(this.a - this.rest) < 0.03) this.v = -Math.min(7, this.rest * 20); else this.rest = this.a; } this.held = false; if (this.out && !this.stepped) this.stepSoon(); else if (this.fresh) { this.fresh = false; this.again(); } } // only a press that began on the card asks for another evening
  /** The view waits for the hand that put the fire out to let go. */
  stepSoon() { const g = this.g; g.in(Math.max(0.2, 1.1 - (g.t - this.outAt)), () => { if (g.at === this && this.out && !this.stepped && !g.finger.down) { this.stepped = true; this.step(); } }); }
  kill() {
    const g = this.g; this.out = true; this.held = false; this.a = 0; this.outAt = g.t; g.audio.fire.level(0); g.audio.fire.tick(0.1); g.range.setFire(0); g.buzz(12); g.tell('The fire is out. ' + this.card.lines.join(' '));
    g.save.bakes = (g.save.bakes || 0) + 1; g.save.last = { day: Date.now(), batch: g.batch }; g.store(); if (!g.finger.down) this.stepSoon();
  }
  /** One step back, along the counter: what you touched, as you left it, in what light there is. The card stands by the tray. */
  step() {
    const g = this.g, tall = g.w < g.h, p = CARD_AT; this.card.place(p, 0, 0.24); this.card.item.visible = true; this.stepAt = this.t; g.audio.card.paper(0.5);
    g.cam.to({ at: tall ? [-35.6, 7.6, -4] : [-40.5, 6.6, -4.4], focus: p, yaw: 0.10, pitch: tall ? 0.45 : 0.42, dist: tall ? 58 : 62, w: tall ? 17.6 : 34, h: 22, ap: 0.30, ex: 1.0, rise: 0.02 }, 3.4); g.in(2.5, () => g.at === this && g.relight()); g.in(3.6, () => { this.back = true; });
  }
  /** The hood lamp goes down behind you before the light by the tray comes up: one lamp throws both. The sun's shadows go along with the lens. */
  _walk() {
    const g = this.g, k = this.t - this.stepAt; if (k > 5) return; const x = g.cam.s.at.x[0], u = clamp((KNOB[0] - x) / (KNOB[0] + 40)); g.setDay(g.batch.day, { center: v3.lerp(KNOB, [-38, 2, -12], u), extent: lerp(24, 34, smooth(0, 0.25, u)) }); if (k < 0.9) { g.hood(1 - smooth(0, 0.9, k)); return; } const p = CARD_AT, from = [0, 44, 46], l = smooth(0.9, 2.6, k);
    g.lamp({ pos: from, axis: v3.norm(v3.sub(p, from)), cosOuter: 0.955, color: [5200 * l, 4900 * l, 4400 * l], radius: 5, near: 14, far: 140, fov: 0.62 });
  }
  update(dt, active) { super.update(dt, active); if (active && this.stepped) this._walk(); if (this.out && this.g.range.glow > 0) this.g.range.setGlow(Math.max(0, this.g.range.glow - dt * 0.09)); if (active && !this.out && this.held === false && this.v) { this.spring(dt, this.rest); if (Math.abs(this.v) + Math.abs(this.a - this.rest) < 1e-3) { this.a = this.rest; this.v = 0; } this._show(); } }
  idle(t) { if (!this.out && t > 4 && (t % 5) < 0.05) this.v = -Math.min(4, this.rest * 16); }
  /** On, and it is another batch. If there is dough in the bowl it starts at the lumps. */
  again() {
    const g = this.g, old = g.batch, left = old.left; this.card.item.visible = false; if (left >= 30) { const b = { ...old, lumps: [], salt: [], eaten: [], pulled: 0, quietFor: 0, peeks: 0, bang: 0, waited: 0, day: old.day, chill: Math.max(old.chill, 0.35), again: (old.again || 0) + 1, left0: left, used: [...(old.used || []), ...old.lumps.flatMap(l => (l.pieces || []).map(p => p[0]))] }; /* used: chocolate that has been eaten. The numbers of the rest stay as they were */ g.begin(old.seed); const fresh = g.batch; Object.assign(fresh, b); const S = g.stations; /* begin() laid out the scenes this evening skips: put them away again */ g.board.clear(); S.tide.tidy(); S.tide.hand2bowl(); S.pan.rest(); g.pan.fill(0); g.pan.place(PAN_OFF, PAN_ASIDE); S.knob.skip = 'lumps'; g.food.relook(); g.bowl.dough(fresh); } else g.begin(); g.go('knob');
  }
  settle(b) { super.settle(b); }
  *bot() { for (let i = 0; i < 50; i++) yield; yield* this.arc(0.9, -2.4, 1.6); for (let i = 0; i < 150; i++) yield; }
}
