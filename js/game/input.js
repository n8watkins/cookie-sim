// input.js: one finger. Mouse, touch, pen and arrow keys all become the same thing: a point that presses, moves and lets go.
import { v3, clamp } from '../core/mathx.js';

export class Finger {
  constructor(el, game) {
    this.g = game; this.el = el; this.down = false; this.x = this.y = this.x0 = this.y0 = 0; this.vx = this.vy = 0; this.dx = this.dy = 0; this.t0 = 0; this.travel = 0; this.held = 0; this.sinceUp = 1e3; this.id = null; this.hover = false; this.touch = false; this.keys = new Set(); this._q = [];
    const at = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    el.addEventListener('pointerdown', e => { if (this.id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return; this.id = e.pointerId; this.touch = e.pointerType !== 'mouse'; try { el.setPointerCapture(e.pointerId); } catch {} const [x, y] = at(e); this._q.push(['down', x, y, e.timeStamp]); e.preventDefault(); });
    el.addEventListener('pointermove', e => { if (this.id !== null && e.pointerId !== this.id) return; const list = this.down && e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const c of (list.length ? list : [e])) { const [x, y] = at(c); this._q.push(['move', x, y, c.timeStamp]); } });
    const end = e => { if (e.pointerId !== this.id) return; this.id = null; const [x, y] = at(e); this._q.push(['up', x, y, e.timeStamp]); this.g.onRelease && this.g.onRelease(); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', e => { if (e.pointerId === this.id) end(e); });
    el.addEventListener('contextmenu', e => e.preventDefault()); el.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
    // keyboard: arrows move a virtual finger, space presses it, enter reaches for the next thing
    addEventListener('keydown', e => { if (e.repeat && !e.key.startsWith('Arrow')) return; if (e.key === 'Shift') this.keys.add(e.key); if (e.key === 'Enter') { this.g.onNext && this.g.onNext(); e.preventDefault(); } if (e.key.startsWith('Arrow') || e.key === ' ') { this.keys.add(e.key); if (e.key === ' ') { if (!this.down) { const c = this.g.keyFocus ? this.g.keyFocus() : null; if (c) { this.x = c[0]; this.y = c[1]; } this.keyDown = true; this._q.push(['down', this.x, this.y, e.timeStamp]); } } e.preventDefault(); } });
    addEventListener('keyup', e => { this.keys.delete(e.key); if (e.key === ' ') { if (this.keyDown) { this.keyDown = false; this._q.push(['up', this.x, this.y, e.timeStamp]); } this.g.onRelease && this.g.onRelease(); } });
    addEventListener('blur', () => { this.keys.clear(); if (this.down || this.keyDown || this.id !== null) { this.keyDown = false; this.id = null; this._q.push(['up', this.x, this.y, performance.now()]); } });
  }
  /** Test hook: queue an event as if a person had done it. */
  fake(type, x, y) { this._q.push([type, x, y, performance.now()]); }
  /** Deliver everything that happened since last frame. */
  pump(dt) {
    const g = this.g;
    if (this.keys.size && this.down) { const s = Math.min(this.g.w, this.g.h) * (this.keys.has('Shift') ? 0.25 : 0.7) * dt; let x = this.x, y = this.y; if (this.keys.has('ArrowLeft')) x -= s; if (this.keys.has('ArrowRight')) x += s; if (this.keys.has('ArrowUp')) y -= s; if (this.keys.has('ArrowDown')) y += s; if (x !== this.x || y !== this.y) this._q.push(['move', clamp(x, 0, this.g.w), clamp(y, 0, this.g.h), 0]); }
    this.dx = this.dy = 0; const q = this._q; this._q = [];
    for (const [type, x, y] of q) {
      if (type === 'down') { this.down = true; this.x = this.x0 = x; this.y = this.y0 = y; this.travel = 0; this.held = 0; this.vx = this.vy = 0; g.press(this); }
      else if (type === 'move') { const dx = x - this.x, dy = y - this.y; this.x = x; this.y = y; if (this.down) { this.dx += dx; this.dy += dy; this.travel += Math.hypot(dx, dy); this.mx = dx; this.my = dy; g.slide(this, dx, dy); } else this.hover = true; }
      else if (type === 'up') { if (!this.down) continue; this.x = x; this.y = y; this.down = false; this.sinceUp = 0; g.lift(this); }
    }
    const k = 1 - Math.pow(0.5, dt / 0.035); this.vx += (this.dx / Math.max(dt, 1e-3) - this.vx) * k; this.vy += (this.dy / Math.max(dt, 1e-3) - this.vy) * k; if (this.down) this.held += dt; else this.sinceUp += dt;
  }
  get speed() { return Math.hypot(this.vx, this.vy); }
  /** Position in -1..1 (x right, y up), and pointer speed in screen-heights per second. */
  get nx() { return this.x / this.g.w * 2 - 1; } get ny() { return 1 - this.y / this.g.h * 2; } get v() { return this.speed / Math.min(this.g.w, this.g.h); }
  ray() { return this.g.r.ray(this.x, this.y, this.g.w, this.g.h); }
  /** Where the finger's ray meets a horizontal plane (y = h), or a plane facing the baker (z = d). */
  onY(h) { const { o, d } = this.ray(); if (Math.abs(d[1]) < 1e-4) return null; const t = (h - o[1]) / d[1]; return t > 0 ? v3.mad(o, d, t) : null; }
  onZ(z) { const { o, d } = this.ray(); if (Math.abs(d[2]) < 1e-4) return null; const t = (z - o[2]) / d[2]; return t > 0 ? v3.mad(o, d, t) : null; }
}
