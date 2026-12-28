// turn.js: every other cookie it could have been. The half you bit, held up in front of the oven where the knob was in the very first picture,
// and it turns like the knob. What turns is not the cookie but its time.
import { Station } from '../game/game.js';
import { TimeDial } from '../sim/dial.js';
import { m4, v3, clamp, lerp, smooth, damp, noise1 } from '../core/mathx.js';
import { KNOB, TRAY, TRAY_IN, OVEN, ROOM } from '../world/layout.js';
import { PAN_OFF, PAN_ASIDE } from '../world/pan.js';
import { TRAY_W } from '../sim/tray.js';
import { kit, element } from './oven.js';

export const SHOT = { at: [55.9, -14.75, 66.8], yaw: -0.18, pitch: 0.14, dist: 27, w: 13.6, h: 14.25, rise: 0.0, ap: 0.36, ex: 1.0 };
const SPAN = 5.24, HEAL = 0.175, RAD = Math.PI / 180;                 // raw to charcoal, and how much of it the bite takes to close (radians)
export class Turn extends Station {
  build() {
    this.dial = new TimeDial(this.g); this.about = 'The half you bit, in front of the oven. Turn it like the knob: back towards dough, on towards charcoal. Let go and it comes back to yours. The knob is above, for when you are done.'; this.handle = () => v3.add(SHOT.at, [-3, 1.6, 0]); this.begin();
  }
  begin() { this.off = 0; this.vis = 0; this.vel = 0; this.held = false; this.home = 0; this.drawn = null; this.bit = 1; this.trayT = null; this.trayWait = 9; this.lean = 0; this.size = 4; this.turned = false; this.wait = 0; this.gone = false; }
  /** Where the half is held: on the line from the lens to the knob's place, and so far out from the oven that it fills three fifths of a wide picture, four fifths of an upright one. */
  _where() { const asp = this.g.w / this.g.h, S = SHOT, need = Math.max(S.h, S.w / asp), dist = S.dist * clamp(Math.pow(need / S.h, 0.62), 1, 2.1), fill = lerp(0.82, 0.62, smooth(0.6, 1.4, asp)), y = S.yaw, p = S.pitch; return v3.mad(S.at, [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], clamp(dist * (1 - 2 * this.size / (fill * need * asp)), 0, 13)); }
  /** Broken face to the lens, tipped so the top shows too, held a little unevenly the way a hand does. k: how far it gives. */
  _hold(k = 0) {
    const h = this.g.hero, c = this.g.cam, half = h.half(h.eaten), s = half.side, t = this.g.t; const y = SHOT.yaw, p = SHOT.pitch, d = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], r = v3.norm(v3.cross([0, 1, 0], d)), u = v3.cross(d, r); const tilt = 0.35, a = k + 0.012 * noise1(t * 0.33, 5), n = v3.norm(v3.add(d, v3.mul(u, -tilt))), u1 = v3.norm(v3.sub(u, v3.mul(n, v3.dot(u, n)))), r1 = v3.cross(u1, n);
    const U = v3.add(v3.mul(u1, Math.cos(a)), v3.mul(r1, Math.sin(a))), X = v3.mul(n, -s), Z = v3.cross(X, U), o = v3.sub(v3.add(this._where(), [0.05 * noise1(t * 0.4, 1), 0.07 * noise1(t * 0.5, 2), 0]), v3.mul(U, h.top * 0.5)); half.item.uniforms.uTip = [h.R + 1, 0, 0.0015, 1]; h._fit(); half.place(new Float32Array([...X, 0, ...U, 0, ...Z, 0, ...o, 1]));
  }
  enter(from) {
    const g = this.g, h = g.hero, b = g.batch, F = g.food; this.begin(); if (!h || !h.R) { g.go(this.next); return; } if (this.dial.batch !== b || this.dial.ball !== g.pick || !this.dial.times) this.dial.prepare(b, g.pick);
    this.eyes = g.eyes; this.eyes?.set(1); this.eyes?.open(1.5); g.audio.muffle(0); g.audio.room.at('oven'); g.audio.oven.glass(0); g.audio.eat.open(0.3); h.strings.clear(); h.visible(true); const other = h.half(1 - h.eaten); other.item.visible = other.salt.visible = other.raw.visible = false; h.bite = 1; this.pulled = this.dial.pulled; this.back = Math.max(60 * RAD, SPAN * clamp(this.pulled / this.dial.end, 0.2, 0.8)); this.fwd = SPAN - this.back;
    this.ready = true; g.range.setDoor(0); g.pan.place(PAN_OFF, PAN_ASIDE); g.range.setGlow(0.75 + 0.25 * b.fire); g.range.mats.glass.uniforms.uFog = 0; kit(g).fog(0); this.at0 = F.pos.slice(); F.place(TRAY_IN); F.shards.item.visible = false; F.item.uniforms.uLensR = [0, 0, 1e-3, 1e-3]; this.size = h.R; this._light(); const shot = { ...SHOT, focus: this._where() }; g.cam.cut({ ...shot, ap: 1.4 }); g.cam.to(shot, 1.8); this._hold(); g.relight([57, -14, 58], true);
  }
  /** A plain white lamp that never changes and never lies, and the oven behind. */
  _light() {
    const g = this.g, p = this._where(); g.setDay(g.batch.day, { center: p, extent: 14 }); g.lamp({ pos: [p[0] - 33, p[1] + 18, p[2] + 29], axis: v3.norm([33, -18, -29]), cosOuter: 0.90, color: [4200, 3400, 2500], radius: 3.6, near: 16, far: 90, fov: 0.55 });
    const P = g.r.points; P[0].pos = [p[0] + 11, p[1] - 6, p[2] - 13]; P[0].color = [190, 78, 26]; P[1] = { pos: [OVEN.x - 7, -23.5, 12], color: [620, 390, 200], radius: 3.2 }; P[2] = { pos: [OVEN.x + 4, -20, -12], color: [300, 160, 66], radius: 2.4 };
  }
  leave(to) {
    const g = this.g, F = g.food, h = g.hero; if (this.off && h) { this.off = 0; } this.held = false; for (const p of g.r.points) p.color = [0, 0, 0]; g.lamp({}); if (h) h.visible(false); this.eyes?.set(0); F.place(this.at0 || TRAY); F.shards.item.visible = F.item.visible; F.flush(); g.audio.oven.glass(0); g.range.setGlow(0.75 + 0.25 * g.batch.fire);
  }
  settle(b) { super.settle(b); if (this.g.hero) this.g.hero.visible(false); }

  // ------------------------------------------------------------------ the hand
  down() { this.held = true; this.home = 0; this.lean = 0; this.vel = 0; this.wait = 0; this.g.buzz(4); }
  move(f, dx, dy) {
    if (!this.held) return; const g = this.g, c = g.r.project(SHOT.at, g.w, g.h), rx = f.x - c[0], ry = f.y - c[1], unit = 2.2 / g.cam.cmPerPx, r = Math.max(Math.hypot(rx, ry), unit); const was = this.off, d = clamp((rx * dy - ry * dx) / (r * r), -0.5, 0.5); this.off = clamp(this.off + d, ...this.range()); if (Math.abs(this.off) > 0.5) this.turned = true; if (Math.floor(was / 0.35) !== Math.floor(this.off / 0.35)) g.buzz(3);
  }
  up() { this.held = false; if (Math.abs(this.off) > 1e-3) { this.home = 1e-3; this.from = this.off; this.took = lerp(0.6, 1.5, smooth(0.1, 2.6, Math.abs(this.off))); } }
  /** Until the other cookies are ready it only gives as far as the bite. */
  range() { const D = this.dial; if (D.done >= D.n - 1) return [-this.back, this.fwd]; if (D.done < D.mine) return [-HEAL * 0.9, HEAL * 0.9]; return [-this.back, clamp((D.limit - this.pulled) / (D.end - this.pulled)) * this.fwd + 1e-3]; }
  time(a) { return a <= 0 ? this.pulled * (1 + a / this.back) : this.pulled + (this.dial.end - this.pulled) * a / this.fwd; }

  update(dt, active) {
    if (!active || !this.g.hero) return; const g = this.g, D = this.dial, h = g.hero, F = g.food; if (D.job) D.step(this.held || this.home ? 3 : g.frameMs > 24 ? 5 : 10);
    if (this.home > 0) { this.home += dt / this.took; const u = clamp(this.home), was = this.off; this.off = this.from * Math.pow(1 - u, 2.3); if (u >= 1) { this.off = 0; this.home = 0; } if (Math.abs(was) > HEAL * 0.45 && Math.abs(this.off) <= HEAL * 0.45) this._biteBack(); }
    const a = clamp(this.off + this.lean, ...this.range()); const was = this.vis; this.vis += (a - this.vis) * damp(this.held ? 0.035 : 0.02, dt); if (Math.abs(a - this.vis) < 2e-4) this.vis = a; this.vel = (this.vis - was) / Math.max(dt, 1e-3); const t = this.time(this.vis), bit = 1 - smooth(0.012, HEAL, Math.abs(this.vis));
    // only what changed is painted again, and no more often than an eye can tell
    this.wait += dt; const moved = this.drawn === null ? Math.abs(this.vis) > 0.004 : Math.abs(t - this.drawn) > (this.held || this.home ? 0.7 : 0.05) || Math.abs(bit - this.bit) > 0.03 || (this.vis === a && (t !== this.drawn || bit !== this.bit)); if (moved && this.wait >= 1 / 40 && D.done >= 0) { this.wait = 0; if (Math.abs(bit - this.bit) > 1e-4) { h._biteAt = 9; h._bite = bit; for (const q of h.halves) q.bite = q.k === h.eaten ? bit : 0; } if (D.done >= D.mine) h.source(D.at(t)); else { this.bit = bit; h._paint(); } this.bit = bit; this.drawn = t; h.half(h.eaten).salt.visible = h.half(h.eaten).salt.mesh.count > 0 && Math.abs(t - this.pulled) < 25; }
    this._hold(0.12 * Math.tanh(this.vis * 1.2)); if (D.warm && D.done >= D.mine) { this.trayWait += dt; if ((this.trayT === null || Math.abs(t - this.trayT) > 3) && this.trayWait > 0.1) { this.trayWait = 0; this.trayT = t; D.tray(t, F.wide); F.maxH = 4.2; F.item.uniforms.uLensR = [0, 0, 1e-3, 1e-3]; } }
    const fizz = Math.abs(this.vis) > 0.01 ? D.fizz(t) : 0; if (Math.abs(this.vis) > 0.01) g.audio.time.run({ fizz, back: this.vel < -0.02 }); this.loud = fizz;
  }
  _biteBack() { const g = this.g, h = g.hero, a = h.band(0.6, 0.95); g.audio.eat.close({ u0: 0.6, u1: 0.95, dry: a.dry, thick: a.thick, cold: 0.3, size: h.lump.mass / 48.6 }); g.cam.shake = 0.10; g.buzz(14); }
  /** The only hint there is: it leans a little into its own past, or future, and the bite half closes. */
  idle(t) { this.lean = 0; if (this.home || this.t < 2.5 || t < 3) return; const k = (t - 3) % 6, n = Math.floor((t - 3) / 6), side = n % 2 ? 1 : -1; if (k < 1.7) { const u = k / 1.7; this.lean = side * 0.115 * (u < 0.62 ? smooth(0, 0.62, u) : Math.exp(-(u - 0.62) * 14) * Math.cos((u - 0.62) * 34)); } }
  *bot(style = 'good') {
    const g = this.g, F = g.finger, wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }, c = () => g.r.project(SHOT.at, g.w, g.h), R = () => 5.5 / g.cam.cmPerPx, at = a => { const q = c(), r = R(); return [q[0] + Math.sin(a) * r, q[1] - Math.cos(a) * r]; };
    const arc = function* (a0, a1, sec, up) { F.fake('down', ...at(a0)); yield; const t0 = g.t; while (g.t < t0 + sec) { F.fake('move', ...at(lerp(a0, a1, smooth(0, 1, (g.t - t0) / sec)))); yield; } F.fake('move', ...at(a1)); yield; if (up) { F.fake('up', ...at(a1)); yield; } };
    yield* wait(style === 'fast' ? 0.3 : 2.2); for (let i = 0; i < 1500 && this.dial.job; i++) yield; if (style === 'silly') { for (let i = 0; i < 5; i++) { yield* arc(i, i + (i % 2 ? -5 : 6), 0.3, true); F.fake('down', 5, g.h - 5); yield; F.fake('up', 5, g.h - 5); yield; } yield* wait(1.6); }
    if (style !== 'fast') { yield* arc(0.4, 0.4 - 1.6, 1.6, false); yield* wait(0.5); const t0 = g.t; while (g.t < t0 + 2.4) { F.fake('move', ...at(lerp(-1.2, 2.3, smooth(0, 2.4, g.t - t0)))); yield; } F.fake('up', ...at(2.3)); yield; yield* wait(2.2); } if (style === 'slow') yield* wait(8);
    const n = g.stations[this.next], p = g.r.project(n.grab.pos, g.w, g.h); F.fake('down', p[0], p[1]); yield; F.fake('up', p[0], p[1]); yield; yield* wait(0.3); if (g.at === this) g.onNext();
  }
}
