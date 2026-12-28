// game.js: the evening, from the first click of the knob to the last. Runs one station at a time, keeps the light, the lens,
// the sound and the batch in one place, and slows its own drawing down before it lets the machine get loud.
import * as GL from '../core/gl.js';
import '../core/shaderlib.js';
import { Renderer } from '../core/renderer.js';
import { bakeSharedTextures } from '../core/textures.js';
import { clamp, lerp, smooth, v3, damp, rng } from '../core/mathx.js';
import { buildRoom, dayAt } from '../world/room.js';
import { buildRange } from '../world/range.js';
import { Food } from '../world/food.js';
import { Pan } from '../world/pan.js';
import { Bowl } from '../world/bowl.js';
import { Board } from '../world/board.js';
import { RANGE } from '../world/layout.js';
import { CameraRig } from './camera.js';
import { Finger } from './input.js';
import { newBatch } from './batch.js';
import { played } from './played.js';
import { SilentAudio } from '../audio/api.js';

const KEY = 'when-it-goes-quiet';
/**
 * One scene. The player ends every scene by reaching for the next thing, so a scene only says when leaving is allowed (ready),
 * and where the thing you reach for to start it is (grab).
 */
export class Station {
  constructor(g) { this.g = g; this.items = []; this.t = 0; this.ready = false; this.grab = null; this.handle = null; this.about = ''; }
  // grab: {pos: [x, y, z], r: cm}. handle: where a finger would naturally start ([x, y, z], or a function), for the keyboard and for hints. about: one sentence for people who cannot see it
  /** Add a drawable that belongs to this scene. */
  add(item) { this.items.push(item); this.g.r.add(item); return item; }
  show(on) { for (const i of this.items) i.visible = on; }
  build() {}                 // make meshes and materials; called once, early, must be quick
  begin(batch) {}            // a new batch: put this scene's things back to how they look before anyone has touched them
  enter(from) {}             // you now have the finger. Set the shot.
  update(dt, active) {}      // every frame, active or not. Must cost next to nothing when nothing is changing.
  down(f) {} move(f, dx, dy) {} up(f) {}
  idle(t) {}                 // nobody has touched anything for t seconds: the sharp thing makes a tiny version of its own gesture
  leave(to) {}
  /** Jump: leave the world and the batch exactly as if this scene had just been played well. Override to place your own things, and call super.settle(batch) first. */
  settle(batch) { played(this.g, this.name, batch); }
  *bot(style) {}             // play this scene by itself with g.finger.fake(); one yield = one frame. style: 'good' | 'fast' | 'slow' | 'silly'
}

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; const q = new URLSearchParams(location.search); this.opts = { ...Object.fromEntries(q), ...opts }; this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    GL.initGL(canvas); const soft = GL.caps.software; this.quality = +(this.opts.q ?? (soft ? 0 : 1)); this.r = new Renderer(canvas, { quality: this.quality, maxPixels: [1280 * 720, 1920 * 1080, 2560 * 1440][this.quality], envSize: this.opts.env ? +this.opts.env : this.quality ? 128 : 64 });
    bakeSharedTextures(this.quality ? 96 : 64); this.room = buildRoom(this.r); this.cam = new CameraRig(this.r); if (this.reduced) { this.cam.sway = 0; this.cam.calm = 0.12; } this.finger = new Finger(canvas, this); this.audio = new SilentAudio();
    this.stations = {}; this.order = []; this.at = null; this.t = 0; this.idleFor = 0; this.fade = 1; this.fadeTo = 1; this.fadeRate = 1; this.fadeCol = [0, 0, 0]; this.exposure = 1; this.fire = 0; this.day = 0; this.dayShown = -1; this.after = []; this.frameMs = 16; this.scaleK = 1; this.fpsCap = 60;
    this.range = buildRange(this.r); this.save = this.load(); this.hot = this.corner(); this.batch = newBatch(this.opts.seed ? +this.opts.seed : undefined); this.w = canvas.clientWidth; this.h = canvas.clientHeight; this.food = new Food(this); this.food.oven.hot = this.hot; this.hotK = 1;
    this.pick = 0; this.hero = null; // the cookie in your hand: which one it was on the tray, and then the thing itself
    this.pan = new Pan(this); this.bowl = new Bowl(this); this.board = new Board(this);
  }
  load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
  /** Every oven has a hot corner. This one is dealt on the first visit and kept for good. */
  corner() { if (!this.save.hot) { const a = Math.random() * 6.283; this.save.hot = [Math.cos(a), Math.sin(a)]; this.store(); } return this.save.hot; }
  store() { try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch {} }
  add(name, station) { this.stations[name] = station; this.order.push(name); station.name = name; station.build(); return station; }

  /** Hand the finger to another station. Transitions are focus pulls: the new station only sets a new shot. */
  go(name) { const prev = this.at, next = this.stations[name]; if (!next) throw new Error('no station ' + name); if (prev) prev.leave(name); this.at = next; next.t = 0; this.idleFor = 0; this.finger.travel = 0; next.enter(prev ? prev.name : null); if (next.about) this.tell(next.about); this.onStation && this.onStation(name); return next; }
  begin(seed) { this.batch = newBatch(seed); this.food.reset(this.batch); for (const n of this.order) this.stations[n].begin(this.batch); }
  open() { this.go(this.order[0]); }
  /** Skip ahead: everything before `name` is left as if it had been played well. */
  jump(name) { this._lit = false; for (const n of this.order) { if (n === name) break; this.stations[n].settle(this.batch); } this.fade = 1; this.go(name); }
  /** A tap on the next thing is how a scene ends. Decided on release, so the picture never moves under a finger. */
  _reach(f) { const s = this.at, n = s && s.next && this.stations[s.next]; if (!n || !s.ready || !n.grab) return false; const p = n.grab.pos, a = this.r.project(p, this.w, this.h), b = this.r.project(v3.mad(p, this.cam.right || [1, 0, 0], n.grab.r), this.w, this.h); return a[2] < 1 && Math.hypot(f.x - a[0], f.y - a[1]) < Math.max(34, Math.hypot(a[0] - b[0], a[1] - b[1])); }
  /** When a scene has had enough, the next thing must be in the picture: the lens drifts until it is, and later, if nobody moves, looks at it for a moment. */
  _beckon(dt) {
    const s = this.at, n = s && s.next && this.stations[s.next]; if (!n || !s.ready || !n.grab || s.beckon === false || this.finger.down || !this.cam.shot) { this._calm = 0; return; } if (this._beckonAt !== s) { this._beckonAt = s; this._racked = 0; } this._calm = (this._calm || 0) + dt; const c = this.cam, p = s.toward || n.grab.pos; // a scene may say how long to wait (calm, seconds), and which side of the next thing is enough to see (toward)
    if (this._calm > (s.calm ?? 1.0) && !c.sees(c.shot, p, 0.06)) { c.to({ ...c.reveal(p, s.margin), focus: p }, 2.0); this._calm = -1; } else if (this._calm > 7 + this._racked * 6) { const S = c.shot; this._racked++; this._calm = 0; c.to({ ...S, focus: p }, 0.9); this.in(1.9, () => { if (this.at === s && c.shot && c.shot.focus === p) c.to(S, 1.1); }); }
  }
  press(f) { this.reaching = this._reach(f); if (!this.reaching && this.at) this.at.down(f); }
  slide(f, dx, dy) { if (this.reaching) { if (f.travel < 14) return; this.reaching = false; this.at.down(f); } if (this.at) this.at.move(f, dx, dy); }
  lift(f) { if (this.reaching) { this.reaching = false; this.go(this.at.next); } else if (this.at) this.at.up(f); }
  /** Keyboard: where the virtual finger goes down, and Enter to reach for the next thing. */
  keyFocus() { const s = this.at, h = s && (typeof s.handle === 'function' ? s.handle() : s.handle) || (this.cam.shot && this.cam.shot.at); if (!h) return null; const q = this.r.project(h, this.w, this.h); return [clamp(q[0], 8, this.w - 8), clamp(q[1], 8, this.h - 8)]; }
  onNext() { const s = this.at; if (s && s.ready && s.next && !this.finger.down) this.go(s.next); }
  /** A tick you can feel, on phones that have one. */
  buzz(ms = 8) { try { if (this.finger.touch && !this.reduced) navigator.vibrate?.(ms); } catch {} }
  /** Do something after a while, in game time (stops while the page is hidden). */
  in(sec, fn) { const e = { t: this.t + sec, fn }; this.after.push(e); return () => { const i = this.after.indexOf(e); if (i >= 0) this.after.splice(i, 1); }; }
  fadeOut(sec = 0.6, col = [0, 0, 0]) { this.fadeTo = 0; this.fadeRate = 1 / sec; this.fadeCol = col; } fadeIn(sec = 0.8) { this.fadeTo = 1; this.fadeRate = 1 / sec; }

  /** The sun and everything it touches. t: 0 afternoon .. 1 blue dusk */
  setDay(t, opts = {}) { this.day = t; this.audio.room.day(t); const d = this.room.setDay(t, opts); this.r.grade.tint = d.tint; this.dayEx = d.ex; return d; }
  /** Re-photograph the room for reflections and bounce light, and blend over to it. Costs a few milliseconds, so call it when something big changed (entering a scene, the fire catching), never every frame. */
  relight(pos, now = false) { const e = this.r.env, slot = this._slot = this._slot ? 0 : 1; this.r.captureEnv(slot, { pos: pos || v3.add(this.cam.shot ? this.cam.shot.at : [0, 0, 0], [0, 12, 8]), bounces: 2, windowInSH: 0.8 }); if (now || !this._lit || this.noDraw) e.blend = slot; this._lit = true; }
  /** The two lights that can throw shadows. 0 is the sun (setDay owns it). 1 is whatever this scene needs: pass fields of a renderer light. */
  lamp(o) { const L = this.r.lights[1]; Object.assign(L, { spot: true, axis: [0, -1, 0], cosOuter: 0.6, color: [0, 0, 0], radius: 3, near: 4, far: 200, fov: 1.2, skipShadow: false }, o); return L; }
  /** The small white lamp under the hood. It never changes, whatever the day and the fire are doing. k: 0 off .. 1 on */
  hood(k = 1) { return this.lamp({ pos: [RANGE.x - 4, 50, 14], axis: [0.06, -1, -0.10], cosOuter: 0.55, color: [5200 * k, 5000 * k, 4600 * k], radius: 4.5, near: 8, far: 160, fov: 1.5 }); }
  /** For people who listen to the page instead of looking at it. One plain sentence when something important changes. */
  tell(text) { const e = document.getElementById('now'); if (e && e.textContent !== text) e.textContent = text; }
  onRelease() { this.audio.unlock(); } // browsers allow sound from the moment a finger lifts

  resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.w = w; this.h = h; this.cam.viewH = h; this.r.scale = this.scaleK; this.r.resize(w, h, Math.min(devicePixelRatio || 1, this.quality > 1 ? 2 : 1.5)); }
  /** One step of the evening. Tests call this directly; the page calls it from requestAnimationFrame. */
  frame(dt) {
    dt = Math.min(dt, 0.1); this.t += dt; if (this.canvas.clientWidth !== this.w || this.canvas.clientHeight !== this.h || !this.r.t) this.resize();
    const s = this.at; this.finger.pump(dt); for (let i = 0; i < this.after.length; i++) if (this.after[i].t <= this.t) { const e = this.after.splice(i--, 1)[0]; e.fn(); }
    this.idleFor = this.finger.down ? 0 : this.idleFor + dt; if (this.at) this.at.t += dt; for (const n of this.order) this.stations[n].update(dt, this.stations[n] === this.at); if (this.at && !this.finger.down) this.at.idle(this.idleFor); this._beckon(dt);
    this.food.update(dt); this.cam.update(dt, this.finger.down && !(this.at && this.at.followCam)); this.fade += clamp(this.fadeTo - this.fade, -dt * this.fadeRate, dt * this.fadeRate); const e = this.r.env; if (e.blend !== this._slot && this._slot !== undefined) e.blend = clamp(e.blend + (this._slot ? dt : -dt) * 1.8, 0, 1); const G = this.r.grade; G.exposure = this.cam.exposure * this.exposure; G.fade = ease3(this.fade); G.fadeCol = this.fadeCol; this.audio.update(dt, this);
    if (this.noDraw) this.r.viewU = null; else this.r.render(dt);
  }
  start() {
    let last = 0, acc = 0; const loop = now => { this.raf = requestAnimationFrame(loop); if (document.hidden) { last = 0; return; } const dt = last ? (now - last) / 1000 : 1 / 60; if (dt < 1 / (this.fpsCap + 8)) return; last = now; const t0 = performance.now(); this.frame(dt); this.govern(dt, performance.now() - t0); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.audio.pause(); } else { last = 0; this.audio.resume(); } }); this.raf = requestAnimationFrame(loop);
  }
  /** Keep the frame rate by drawing fewer pixels, never by skipping what the food is doing. */
  govern(dt) {
    if (this.opts.scale) return; const ms = dt * 1000; if (ms > 250) return; this.frameMs += (ms - this.frameMs) * 0.05; this._hold = (this._hold || 0) - dt; if (this._hold > 0 || GL.pendingPrograms()) return;
    const lag = this.frameMs * this.fpsCap / 60; let k = this.scaleK; if (lag > 21) k = Math.max(0.5, k - (lag > 32 ? 0.12 : 0.06)); else if (lag < 17.2 && k < 1) k = Math.min(1, k + 0.04); else return; this._hold = lag > 21 ? 0.7 : 4; if (k !== this.scaleK) { this.scaleK = k; this.resize(); }
  }
  rand(salt = 0) { return rng((this.batch.seed ^ (salt * 2654435761)) >>> 0); }
}
const ease3 = t => t * t * (3 - 2 * t);
export { smooth, lerp, clamp, damp };
