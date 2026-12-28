// camera.js: one macro lens on a slow arm. Shots are described by what must fit in the frame, not by field of view, so the
// same shot works on a phone held upright and on a wide screen.
import { v3, clamp, lerp, Spring, noise1, smooth } from '../core/mathx.js';

/**
 * A shot: { at:[x,y,z] look here, yaw, pitch (radians; pitch > 0 looks down), dist (cm), w, h (cm that must fit at `at`),
 *           focus:[x,y,z]? what is sharp (default: at), ap: aperture (cm of blur-disc size; 0 = everything sharp), ex: exposure, rise: 0..0.3 moves the subject up the frame,
 *           tall: {...}? what is different on an upright phone, where a shot fitted by its width alone would spend half the picture on counter }
 */
const KEYS = ['at', 'yaw', 'pitch', 'dist', 'w', 'h', 'focus', 'ap', 'ex', 'rise'];
export class CameraRig {
  constructor(r) { this.r = r; this.s = {}; this.shot = null; this.sway = 1; this.calm = 1; this._still = 1; this.t = 0; this.shake = 0; this.offset = [0, 0, 0]; this.speed = 1; }
  get asp() { const r = this.r, c = r.canvas; return (r.ow || (c && c.clientWidth) || 16) / (r.oh || (c && c.clientHeight) || 9); }
  _full(q) { if (q.tall) { q = this.asp < 0.8 ? { ...q, ...q.tall } : { ...q }; delete q.tall; } return { yaw: 0, pitch: 0.7, dist: 40, w: 24, h: 16, ap: 0.3, ex: 1, rise: 0.06, ...q, focus: q.focus || q.at }; }
  cut(shot) { const q = this.shot = this._full(shot); for (const k of KEYS) { this.s[k] = new Spring(k === 'dist' || k === 'w' || k === 'h' ? Math.log(q[k]) : q[k], 0.5); } this.r.cut && this.r.cut(); this.apply(); }
  /** Glide to a shot. time is roughly how long the move takes; the focus pull arrives first. */
  to(shot, time = 1.5) {
    if (!this.shot) return this.cut(shot); const q = this.shot = this._full(shot); const f = 0.78 / Math.max(0.05, time);
    for (const k of KEYS) { const s = this.s[k]; s.target = k === 'dist' || k === 'w' || k === 'h' ? Math.log(q[k]) : Array.isArray(q[k]) ? q[k].slice() : q[k]; s.f = k === 'focus' ? f * 1.7 : k === 'ap' ? f * 1.3 : f; }
  }
  /** Change part of the current shot without starting over. */
  nudge(part, time = 0.6) { this.to({ ...this.shot, focus: this.shot.focus, ...part }, time); }
  get settled() { const a = this.s.at, d = v3.dist(a.x, a.target); return d < 0.4 && v3.len(a.v) < 1.2; }
  update(dt, frozen = false) { if (!this.shot) return; this.t += dt; for (const k of KEYS) this.s[k].step(dt * this.speed); this.shake *= Math.pow(0.02, dt); this._still = lerp(this._still ?? 1, frozen ? 0 : 1, 1 - Math.pow(0.05, dt)); this.apply(); }
  apply() {
    const g = k => this.s[k].x, r = this.r, c = r.camera; const asp = (r.ow || 16) / (r.oh || 9); const at = g('at'), yaw = g('yaw'), pitch = g('pitch'); let dist = Math.exp(g('dist')); const w = Math.exp(g('w')), h = Math.exp(g('h'));
    // narrow screens need more height to fit the same width: step back a little rather than going wide-angle
    const need = Math.max(h, w / asp), over = need / h; const back = clamp(Math.pow(over, 0.62), 1, 2.1); dist *= back; const fov = 2 * Math.atan(need / 2 / dist);
    const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]; const fwd = v3.mul(dir, -1), right = v3.norm(v3.cross(fwd, [0, 1, 0])), up = v3.cross(right, fwd);
    const lift = -g('rise') * need; const base = v3.mad(at, up, lift); let pos = v3.mad(base, dir, dist); const k = this.sway * this._still * dist * 0.00085, t = this.t; pos = v3.add(pos, v3.add(v3.mul(right, k * noise1(t * 0.31, 1) * 2.2), v3.mul(up, k * noise1(t * 0.27, 2) * 1.8))); let target = v3.add(base, v3.add(v3.mul(right, k * noise1(t * 0.23, 3) * 0.8), v3.mul(up, k * noise1(t * 0.29, 4) * 0.8)));
    if (this.shake > 1e-3) { const s = this.shake * this.calm; const j = [noise1(t * 31, 5) * s, noise1(t * 37, 6) * s, 0]; pos = v3.add(pos, j); target = v3.add(target, v3.mul(j, 0.7)); }
    c.pos = v3.add(pos, this.offset); c.target = v3.add(target, this.offset); c.fov = clamp(fov, 0.05, 1.5); c.focus = Math.max(2, v3.dot(v3.sub(g('focus'), c.pos), v3.norm(v3.sub(c.target, c.pos)))); c.aperture = g('ap'); this.exposure = g('ex'); this.dist = dist; c.near = Math.max(0.6, dist * 0.06); this.right = right; this.up = up; this.fwd = fwd; this.span = [need * asp, need];
  }
  /** Would this point be inside the picture, with a margin (share of the frame), if the lens stood at `shot`? */
  sees(shot, p, margin = 0.1) {
    const q = this._full(shot), r = this.r, asp = (r.ow || 16) / (r.oh || 9), need = Math.max(q.h, q.w / asp), dist = q.dist * clamp(Math.pow(need / q.h, 0.62), 1, 2.1), d = [Math.sin(q.yaw) * Math.cos(q.pitch), Math.sin(q.pitch), Math.cos(q.yaw) * Math.cos(q.pitch)], fwd = v3.mul(d, -1), right = v3.norm(v3.cross(fwd, [0, 1, 0])), up = v3.cross(right, fwd), v = v3.sub(p, v3.mad(v3.mad(q.at, up, -q.rise * need), d, dist)), z = v3.dot(v, fwd), t = need / 2 / dist, k = 1 - 2 * margin;
    return z > 1 && Math.abs(v3.dot(v, up) / z) < t * k && Math.abs(v3.dot(v, right) / z) < t * asp * k;
  }
  /** The present shot, moved just far enough that this point is in it too. */
  reveal(p, margin = 0.13) { const S = this.shot; for (let k = 0; k < 1; k += 0.08) { const T = { ...S, at: v3.lerp(S.at, [p[0], S.at[1], p[2]], 0.8 * k), w: S.w * (1 + 0.6 * k), h: S.h * (1 + 0.6 * k), dist: S.dist * (1 + 0.4 * k) }; if (this.sees(T, p, margin)) return T; } return { ...S, at: [p[0], S.at[1], p[2]], w: S.w * 1.6, h: S.h * 1.6, dist: S.dist * 1.4 }; }
  /** Centimetres, at the subject, covered by one CSS pixel. */
  get cmPerPx() { return this.span[1] / (this.viewH || 700); }
}
