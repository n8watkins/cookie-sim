// strings.js: chocolate pulled between two halves of a cookie. Each strand keeps its volume, so it thins as it gets longer; it hangs by
// its own weight, cools, parts at its thinnest place, and what is left curls back to the piece it came out of.
import { Material, Item } from '../core/renderer.js';
import { Mesh } from '../core/mesh.js';
import { gl } from '../core/gl.js';
import { v3, clamp, lerp, smooth } from '../core/mathx.js';

const MAX = 7, RINGS = 30, SEG = 9, PTS = 13;
const GOO = `void surface(inout Surf s,in V v){ float a=N3(v.P*0.35).r-0.5; s.albedo=vec3(0.036,0.0140,0.0075)*(1.0+0.3*a); s.rough=mix(0.13,0.34,v.aux.x)+0.05*a; s.spec=0.58; s.sss=vec3(0.10,0.04,0.02); s.N=normalize(v.N+0.05*(N3(v.P*0.6).rgb-0.5)); s.Nd=s.N; }`;

export class Strings {
  constructor(owner) {
    this.list = []; this.mesh = new Mesh(); this.nv = RINGS * (SEG + 1); this.v = new Float32Array(MAX * 2 * this.nv * 12); const idx = []; for (let s = 0; s < MAX * 2; s++) for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEG; j++) { const a = s * this.nv + i * (SEG + 1) + j, b = a + 1, c = a + SEG + 2, d = a + SEG + 1; idx.push(a, c, d, a, b, c); }
    this.mesh.upload(this.v, new Uint16Array(idx), true); this.item = owner.add(new Item(this.mesh, new Material('goo', GOO, { noEnv: true, twoSided: true }), { name: 'strings', env: false, visible: false })); this.on = true; this.onPart = null; this.full = idx.length; this.mesh.count = 0;
  }
  clear() { this.list = []; this.made = 0; this.mesh.count = 0; this.item.visible = false; }
  visible(on) { this.on = on; this.item.visible = on && this.list.length > 0; }
  get alive() { return this.list.filter(s => !s.cut).length; }
  /** a, b: functions that return where this strand is rooted (world cm) and which way it comes out: {p, n}. r: radius at the root (cm), stretch: cm it can be pulled before it parts. */
  add({ a, b, r = 0.14, stretch = 2.6, delay = 0 }) { if (this.list.length >= MAX) return null; const A = a(), B = b(), P = []; for (let i = 0; i < PTS; i++) P.push(v3.lerp(A.p, B.p, i / (PTS - 1))); const s = { a, b, r, stretch, slack: 0.012 + 0.10 * Math.abs(Math.sin(this.list.length * 2.3 + r * 40)), P, Q: P.map(p => p.slice()), L: 0.05, cut: null, warm: 1, thin: 1, bead: 0.5 + 0.13 * Math.sin(r * 300 + this.list.length), at: 0.4 + 0.2 * Math.sin(this.list.length * 7.1 + r * 90), delay }; this.list.push(s); return s; }
  /** cool: 0 hot .. 1 about to set. */
  update(dt, cool = 0) {
    if (!this.list.length) return; const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (const s of this.list) {
      const A = s.a(), B = s.b(), d = v3.dist(A.p, B.p); s.A = A; s.B = B; s.warm -= dt * (0.035 + 0.10 * cool); if (!s.cut) { s.max = Math.max(s.max || 0, d); s.L = Math.max(d, s.L - dt * 5); const hang = 1.004 + s.slack * smooth(0.3, 1.6, s.L); s.len = Math.max(d * 1.004, lerp(s.len || d, s.L * hang, 1 - Math.pow(0.02, dt))); const x = s.max / s.stretch; s.thin = Math.exp(-1.7 * x) * clamp(0.35 + s.warm); if (x > 1 || s.warm < 0.12) this.part(s); }
      else s.cut.t += dt;
      const sim = (P, Q, root, free, len) => { const m = P.length, seg = len / (m - 1); for (let k = 0; k < n; k++) { for (let i = 1; i < m; i++) { if (i === m - 1 && free) { P[i] = free.slice(); Q[i] = free.slice(); continue; } const p = P[i], v = v3.mul(v3.sub(p, Q[i]), 0.955); Q[i] = p; P[i] = [p[0] + v[0], p[1] + v[1] - 640 * h * h, p[2] + v[2]]; } P[0] = root.slice(); for (let it = 0; it < 9; it++) for (let i = 0; i < m - 1; i++) { const a = P[i], b = P[i + 1], e = v3.sub(b, a), l = v3.len(e) || 1e-6, f = (l - seg) / l, wa = i === 0 ? 0 : 0.5, wb = i === m - 2 && free ? 0 : 0.5, w = wa + wb || 1; if (wa) P[i] = v3.mad(a, e, f * wa / w); if (wb) P[i + 1] = v3.mad(b, e, -f * wb / w); } } };
      if (!s.cut) sim(s.P, s.Q, A.p, B.p, s.len); else for (const e of s.cut.ends) { e.len = Math.max(0.10, e.len * Math.pow(0.0025, dt * e.rate)); sim(e.P, e.Q, e.left ? A.p : B.p, null, e.len); }
    }
    this.list = this.list.filter(s => !s.cut || s.cut.ends.some(e => e.len > 0.101)); this.draw();
  }
  part(s) { const c = clamp(Math.round(s.at * (PTS - 1)), 3, PTS - 4), take = (from, to, step, left) => { const P = []; for (let i = from; i !== to + step; i += step) P.push(s.P[i].slice()); const m = P.length; return { P, Q: P.map((p, i) => v3.sub(p, v3.mul(v3.sub(P[0], p), 0.05 * i / m))), len: s.len * (m - 1) / (PTS - 1), left, r: s.r, rate: 0.8 + 0.4 * Math.abs(Math.sin(c + s.r * 70)) }; }; s.cut = { t: 0, ends: [take(0, c, 1, true), take(PTS - 1, c, -1, false)] }; if (this.onPart) this.onPart(s, s.P[c]); }
  /** Part the weakest one now. */
  snap() { let w = null; for (const s of this.list) if (!s.cut && (!w || s.thin < w.thin)) w = s; if (w) this.part(w); return !!w; }
  draw() {
    let k = 0; const V = this.v, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const tube = (P, rad, nA, nB) => {
      if (k >= MAX * 2) return; const m = P.length, at = t => { const x = clamp(t) * (m - 1), i = Math.min(m - 2, Math.floor(x)), f = x - i, g = j => P[clamp(j, 0, m - 1)], a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); return [0, 1, 2].map(q => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f)); };
      let U = [0, 1, 0.013]; for (let i = 0; i < RINGS; i++) { const x = i / (RINGS - 1), t = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x), p = at(t); let T = v3.sub(at(t + 0.01), at(t - 0.01)); T = v3.norm(v3.len(T) < 1e-6 ? nA : T); if (t < 0.12 && nA) T = v3.norm(v3.lerp(nA, T, smooth(0, 0.12, t))); if (t > 0.88 && nB) T = v3.norm(v3.lerp(v3.mul(nB, -1), T, smooth(0, 0.12, 1 - t))); const S = v3.norm(v3.cross(U, T)), B = v3.cross(T, S); U = B; const r = rad(t), dr = (rad(Math.min(1, t + 0.01)) - rad(Math.max(0, t - 0.01))) / Math.max(1e-3, v3.dist(at(t + 0.01), at(t - 0.01)));
        for (let j = 0; j <= SEG; j++) { const a = j / SEG * 6.28318, c = Math.cos(a), q = Math.sin(a), o = (k * this.nv + i * (SEG + 1) + j) * 12; for (let e = 0; e < 3; e++) { const nn = S[e] * c + B[e] * q; V[o + e] = p[e] + nn * r; V[o + 3 + e] = nn - T[e] * clamp(dr, -2, 2); lo[e] = Math.min(lo[e], V[o + e]); hi[e] = Math.max(hi[e], V[o + e]); } V[o + 8] = 0; } } k++; };
    for (const s of this.list) {
      if (!s.A) continue; if (!s.cut) { const mid = Math.max(0.013, s.r * 0.70 * s.thin), L = Math.max(0.05, s.len || s.L), q = clamp(0.55 / L, 0.05, 0.5); tube(s.P, t => { const e = Math.min(t, 1 - t); return mid * (1 + (0.22 * Math.sin(t * 19 + s.r * 60) + 0.12 * Math.sin(t * 41 + s.r * 90)) * smooth(0.08, 0.3, e) + 0.9 * Math.exp(-Math.pow((t - s.bead) / 0.022, 2))) + (s.r - mid) * Math.exp(-Math.pow(e / q, 0.85) * 1.7) + 0.09 * Math.exp(-e * L / 0.07); }, s.A.n, s.B.n); }
      else for (const e of s.cut.ends) { if (e.len < 0.11) continue; const f = smooth(0, 0.5, s.cut.t), g = smooth(0.10, 0.55, e.len), sr = lerp(s.r, 0.06 + 0.12 * s.r, f) * (0.3 + 0.7 * g), mid = lerp(Math.max(0.013, s.r * 0.7 * s.thin), 0.035 + 0.10 * s.r, f) * (0.3 + 0.7 * g), L = Math.max(0.05, e.len), q = clamp(0.30 / L, 0.05, 0.6); tube(e.P, t => (mid + (sr - mid) * Math.exp(-Math.pow(t / q, 0.85) * 1.7) + s.r * 0.20 * f * Math.exp(-Math.pow((t - 0.86) / 0.10, 2))) * Math.sqrt(clamp((1 - t) * 9)), e.left ? s.A.n : s.B.n, null); }
    }
    this.mesh.count = k * (RINGS - 1) * SEG * 6; this.item.visible = this.on && k > 0; if (!k) return; gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, V, 0, k * this.nv * 12); const c = v3.mul(v3.add(lo, hi), 0.5); this.item.bound = [...c, v3.dist(lo, hi) * 0.5 + 0.2];
  }
}
