// scatter.js: flat things lying on a board. Each is a convex outline that slides, spins, shoves its neighbours and comes to rest,
// with a little height and tilt on top of that so that it can hop, rattle down, or end up lying on a bigger one. Lengths in cm.
import { polyArea } from './shards.js';

const G = 981, STEP = 1 / 120, MU = 0.36, SLOP = 0.012;
export class Scatter {
  /** hx, hz: half the size of the board. land(body, speed): something came down. */
  constructor(hx, hz) { this.hx = hx; this.hz = hz; this.list = []; this.acc = 0; this.land = null; this.blade = null; this.rub = 0; this.ms = 0; this.awake = 0; }
  clear() { this.list = []; this.awake = 0; }
  /** P: outline round its own middle. Returns the body; its free fields are yours. */
  add(P, thick, o = {}) { const area = polyArea(P), m = area * thick, r = Math.max(...P.map(p => Math.hypot(p[0], p[1]))); const b = { P, W: P.map(p => [0, 0]), area, thick, r, m, im: 1 / m, ii: 1 / (m * r * r * 0.42), x: 0, z: 0, a: 0, vx: 0, vz: 0, w: 0, y: 0, vy: 0, tx: 0, tz: 0, ux: 0, uz: 0, still: 0, asleep: false, held: null, gone: false, ...o }; this.place(b); this.list.push(b); return b; }
  drop(b) { const i = this.list.indexOf(b); if (i >= 0) this.list.splice(i, 1); for (const o of this.list) if (Math.hypot(o.x - b.x, o.z - b.z) < o.r + b.r + 0.2) this.wake(o); }
  wake(b) { b.asleep = false; b.still = 0; }
  /** Work out where its corners are. A turn of a about the upright axis takes (x, z) to (x cos + z sin, z cos - x sin). */
  place(b) { const c = Math.cos(b.a), s = Math.sin(b.a); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < b.P.length; i++) { const p = b.P[i], w = b.W[i]; w[0] = b.x + p[0] * c + p[1] * s; w[1] = b.z - p[0] * s + p[1] * c; if (w[0] < x0) x0 = w[0]; if (w[0] > x1) x1 = w[0]; if (w[1] < z0) z0 = w[1]; if (w[1] > z1) z1 = w[1]; } b.x0 = x0; b.x1 = x1; b.z0 = z0; b.z1 = z1; }
  inside(b, x, z, grow = 0) { const W = b.W, n = W.length, s = this._turn(b); for (let i = 0; i < n; i++) { const p = W[i], q = W[(i + 1) % n], ex = q[0] - p[0], ez = q[1] - p[1]; if (((x - p[0]) * ez - (z - p[1]) * ex) * s > grow * Math.hypot(ex, ez)) return false; } return true; }
  _turn(b) { if (b.sg) return b.sg; const P = b.P; let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return b.sg = a > 0 ? 1 : -1; }
  /** The highest thing under a point: {y, b}. */
  top(x, z, not = null) { let y = 0, b = null; for (const o of this.list) { if (o === not || x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1 || o.y + o.thick <= y) continue; if (this.inside(o, x, z)) { y = o.y + o.thick; b = o; } } return { y, b }; }
  update(dt) { if (!this.awake && !this.list.some(b => !b.asleep || b.held)) { this.rub = 0; return false; } const t0 = performance.now(); this.acc = Math.min(this.acc + dt, 0.1); this.rub = 0; this.stale = true; /* somebody may have cut since */ while (this.acc >= STEP) { this.acc -= STEP; this.step(STEP); } this.ms = performance.now() - t0; return true; }
  step(h) {
    const L = this.list, n = L.length;
    for (const b of L) { if (b.asleep && !b.held) continue; const sup = this.support(b), up = b.y > sup + 0.004;
      if (b.held) { const H = b.held, c = Math.cos(b.a), s = Math.sin(b.a), rx = H.p[0] * c + H.p[1] * s, rz = -H.p[0] * s + H.p[1] * c; let dx = (H.x - b.x - rx) * 26, dz = (H.z - b.z - rz) * 26; const l = Math.hypot(dx, dz), cap = 190; if (l > cap) { dx *= cap / l; dz *= cap / l; } dx -= b.vx + b.w * rz; dz -= b.vz - b.w * rx; const cr = 1 / (b.im + b.ii * (rx * rx + rz * rz)); b.vx += dx * cr * b.im * 0.8; b.vz += dz * cr * b.im * 0.8; b.w += (dx * rz - dz * rx) * cr * b.ii * 0.8; b.w *= 0.90; b.vy = 0; b.y += (Math.max(H.y, H.y > 0.3 ? 0 : Math.min(sup, 0.05)) - b.y) * 0.16; b.ux += (-b.vz * 0.0016 * Math.min(1, b.y) - b.tx) * 60 * h * 8; b.uz += (b.vx * 0.0016 * Math.min(1, b.y) - b.tz) * 60 * h * 8; b.ux *= 0.8; b.uz *= 0.8; b.tx += b.ux * h; b.tz += b.uz * h; }
      else if (up || b.vy > 0) { b.vy -= G * h; b.y += b.vy * h; b.tx += b.ux * h; b.tz += b.uz * h; const k = Math.hypot(b.tx, b.tz); if (k > 0.7) { b.tx *= 0.7 / k; b.tz *= 0.7 / k; b.ux *= 0.5; b.uz *= 0.5; } if (b.y <= sup) { b.y = sup; const v = -b.vy; if (v > 14) { b.vy = v * 0.26; b.w = b.w * 0.6 + (Math.random() - 0.5) * v * 0.06 / b.r; b.ux += (Math.random() - 0.5) * v * 0.12; b.uz += (Math.random() - 0.5) * v * 0.12; b.vx *= 0.72; b.vz *= 0.72; } else b.vy = 0; if (v > 25 && this.land) this.land(b, v); } }
      else { b.y = sup; b.vy = 0; const v = Math.hypot(b.vx, b.vz), d = MU * G * h; if (v > 0) { const k = Math.max(0, 1 - d / v); b.vx *= k; b.vz *= k; } const dw = MU * G * h * 1.5 / Math.max(b.r, 0.25), w = Math.abs(b.w); b.w *= w > 0 ? Math.max(0, 1 - dw / w) : 0; b.ux += (-b.tx * 1500 - b.ux * 26) * h; b.uz += (-b.tz * 1500 - b.uz * 26) * h; b.tx += b.ux * h; b.tz += b.uz * h; if (v > 3) this.rub += v * b.m * h; }
    }
    // neighbours, found by sweeping along x
    const S = this._s || (this._s = []); if (this.stale || S.length !== n) { S.length = 0; S.push(...L); this.stale = false; } for (let i = 1; i < n; i++) { const b = S[i]; let j = i - 1; while (j >= 0 && S[j].x0 > b.x0) { S[j + 1] = S[j]; j--; } S[j + 1] = b; }
    const C = this._c || (this._c = []); C.length = 0; for (let i = 0; i < n; i++) { const a = S[i]; for (let j = i + 1; j < n && S[j].x0 < a.x1; j++) { const b = S[j]; if ((a.asleep && b.asleep) || a.z1 < b.z0 || b.z1 < a.z0) continue; const lo = Math.max(a.y, b.y), hi = Math.min(a.y + a.thick, b.y + b.thick); if (hi - lo < 0.12 * Math.min(a.thick, b.thick) + 0.02) continue; const c = this.meet(a, b); if (c) C.push(c); } }
    for (const c of C) { const v = Math.hypot(c.a.vx - c.b.vx, c.a.vz - c.b.vz); if (c.d > 0.03 || v > 4) { if (c.a.asleep) this.wake(c.a); if (c.b.asleep) this.wake(c.b); } }
    for (let k = 0; k < 5; k++) for (const c of C) for (const p of c.pts) this.push(c, p);
    for (const b of L) { if (b.asleep) continue; b.x += b.vx * h; b.z += b.vz * h; b.a += b.w * h; }
    for (const c of C) { const d = Math.min(0.12, (c.d - SLOP) * 0.45); if (d <= 0) continue; const ia = Math.sqrt(c.a.held ? c.a.im * 0.05 : c.a.im), ib = Math.sqrt(c.b.held ? c.b.im * 0.05 : c.b.im), k = d / (ia + ib); c.a.x -= c.nx * k * ia; c.a.z -= c.nz * k * ia; c.b.x += c.nx * k * ib; c.b.z += c.nz * k * ib; }
    this.awake = 0; for (const b of L) {
      if (b.asleep) continue; this.awake++; this.place(b); const mx = this.hx, mz = this.hz; if (!b.held) { const q = 0.22; if (b.x0 < -mx) { b.x += Math.min(q, -mx - b.x0); b.vx = Math.abs(b.vx) * 0.2; } if (b.x1 > mx) { b.x -= Math.min(q, b.x1 - mx); b.vx = -Math.abs(b.vx) * 0.2; } if (b.z0 < -mz) { b.z += Math.min(q, -mz - b.z0); b.vz = Math.abs(b.vz) * 0.2; } if (b.z1 > mz) { b.z -= Math.min(q, b.z1 - mz); b.vz = -Math.abs(b.vz) * 0.2; } }
      const K = this.blade; if (K && !b.held && b.y < 2) { let lo = 1e9, hi = -1e9; for (const w of b.W) { const d = (w[0] - K.x) * K.nx + (w[1] - K.z) * K.nz; lo = Math.min(lo, d); hi = Math.max(hi, d); } if (lo < K.half && hi > -K.half) { const side = (b.x - K.x) * K.nx + (b.z - K.z) * K.nz > 0 ? 1 : -1, d = Math.min(0.10, side > 0 ? K.half - lo : hi + K.half); b.x += K.nx * d * side; b.z += K.nz * d * side; const v = b.vx * K.nx + b.vz * K.nz; if (v * side < 0) { b.vx -= v * K.nx; b.vz -= v * K.nz; } } }
      this.place(b); const out = b.x0 < -mx - 0.02 || b.x1 > mx + 0.02 || b.z0 < -mz - 0.02 || b.z1 > mz + 0.02, v = Math.hypot(b.vx, b.vz) + Math.abs(b.w) * b.r + Math.abs(b.vy) * 0.3; b.still = !b.held && !out && v < 0.9 && b.y <= this.support(b) + 0.004 && Math.hypot(b.tx, b.tz) < 0.012 && Math.hypot(b.ux, b.uz) < 0.4 ? b.still + h : 0;
    }
    for (const c of C) if (c.d > 0.045) { c.a.still = Math.min(c.a.still, 0.02); c.b.still = Math.min(c.b.still, 0.02); } for (const b of L) if (!b.asleep && b.still > 0.14) { b.asleep = true; b.vx = b.vz = b.w = b.vy = b.ux = b.uz = b.tx = b.tz = 0; }
  }
  /** What it stands on: the board, or a bigger piece if its middle is well over that one. */
  support(b) { let y = 0; for (const o of this.list) { if (o === b || o.held || o.area < b.area * 1.15 || b.x < o.x0 || b.x > o.x1 || b.z < o.z0 || b.z > o.z1) continue; const t = o.y + o.thick; if (t > y && b.y > t - 0.16 && this.inside(o, b.x, b.z, -Math.min(0.10, b.r * 0.2))) y = t; } return y; }
  /** Do two outlines overlap? The shallowest way out, from a to b, and up to two places where they touch. */
  meet(a, b) {
    let d = 1e9, nx = 0, nz = 0; for (let k = 0; k < 2; k++) { const A = k ? b : a, B = k ? a : b, s = this._turn(A), W = A.W, V = B.W; for (let i = 0; i < W.length; i++) { const p = W[i], q = W[(i + 1) % W.length]; let ex = (q[1] - p[1]) * s, ez = -(q[0] - p[0]) * s; const l = Math.hypot(ex, ez); if (l < 1e-6) continue; ex /= l; ez /= l; let m = 1e9; for (let j = 0; j < V.length; j++) { const t = (V[j][0] - p[0]) * ex + (V[j][1] - p[1]) * ez; if (t < m) m = t; } if (m >= 0) return null; if (-m < d) { d = -m; nx = k ? -ex : ex; nz = k ? -ez : ez; } } }
    const pts = []; for (let k = 0; k < 2; k++) { const A = k ? b : a, B = k ? a : b; for (const w of A.W) if (w[0] >= B.x0 && w[0] <= B.x1 && w[1] >= B.z0 && w[1] <= B.z1 && this.inside(B, w[0], w[1], 0.004)) pts.push(w); }
    if (!pts.length) pts.push([(a.x * b.r + b.x * a.r) / (a.r + b.r), (a.z * b.r + b.z * a.r) / (a.r + b.r)]); else if (pts.length > 2) { let lo = pts[0], hi = pts[0], l = 1e9, h = -1e9; for (const p of pts) { const t = p[0] * nz - p[1] * nx; if (t < l) { l = t; lo = p; } if (t > h) { h = t; hi = p; } } pts.length = 0; pts.push(lo, hi); } return { a, b, d, nx, nz, pts };
  }
  push(c, p) { const { a, b, nx, nz } = c, ax = p[0] - a.x, az = p[1] - a.z, bx = p[0] - b.x, bz = p[1] - b.z; const ima = a.held ? a.im * 0.2 : a.im, imb = b.held ? b.im * 0.2 : b.im; let vx = b.vx + b.w * bz - a.vx - a.w * az, vz = b.vz - b.w * bx - a.vz + a.w * ax; const vn = vx * nx + vz * nz; if (vn >= 0) return; const ra = nx * az - nz * ax, rb = nx * bz - nz * bx, k = ima + imb + ra * ra * a.ii + rb * rb * b.ii, j = -vn * 1.12 / k; const tx = vx - vn * nx, tz = vz - vn * nz, tl = Math.hypot(tx, tz) || 1, f = Math.min(0.3 * j, tl / k), jx = nx * j - tx / tl * f, jz = nz * j - tz / tl * f; a.vx -= jx * ima; a.vz -= jz * ima; a.w -= (jx * az - jz * ax) * a.ii; b.vx += jx * imb; b.vz += jz * imb; b.w += (jx * bz - jz * bx) * b.ii; }
  /** Let it run until everything lies still (for scenes that skip ahead). */
  settle(sec = 3) { this.stale = true; for (let t = 0; t < sec; t += STEP) { this.step(STEP); if (!this.awake) break; } }
  /** The worst overlap between two pieces at the same height, in cm. */
  worst() { let d = 0; for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) { const a = this.list[i], b = this.list[j]; if (Math.min(a.y + a.thick, b.y + b.thick) - Math.max(a.y, b.y) < 0.05) continue; const c = this.meet(a, b); if (c) d = Math.max(d, c.d); } return d; }
}
