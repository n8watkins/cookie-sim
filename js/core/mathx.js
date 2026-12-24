// mathx.js: vectors, matrices, quaternions, springs and curves. Column-major matrices, right-handed, Y up, 1 unit = 1 cm.

export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const remap = (x, a, b, c, d) => c + (d - c) * clamp((x - a) / (b - a));
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
/** Frame-rate independent damping: fraction to move this frame for a given half-life in seconds. */
export const damp = (halfLife, dt) => 1 - Math.pow(0.5, dt / Math.max(1e-5, halfLife));

export const ease = {
  inOut: t => t * t * (3 - 2 * t),
  inOut5: t => t * t * t * (t * (t * 6 - 15) + 10),
  out: t => 1 - (1 - t) * (1 - t),
  out3: t => 1 - Math.pow(1 - t, 3),
  in: t => t * t,
  in3: t => t * t * t,
  back: t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

// vec3 as plain arrays
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  rotY: (a, r) => { const c = Math.cos(r), s = Math.sin(r); return [a[0] * c + a[2] * s, a[1], -a[0] * s + a[2] * c]; },
};

export const quat = {
  id: () => [0, 0, 0, 1],
  axis: (ax, r) => { const n = v3.norm(ax), s = Math.sin(r / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(r / 2)]; },
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  norm: q => { const l = Math.hypot(...q) || 1; return q.map(x => x / l); },
  slerp: (a, b, t) => {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = d < 0 ? -1 : 1; d = Math.abs(d);
    let w0 = 1 - t, w1 = t;
    if (d < 0.9995) { const th = Math.acos(d), si = Math.sin(th); w0 = Math.sin(w0 * th) / si; w1 = Math.sin(w1 * th) / si; }
    return quat.norm([a[0] * w0 + b[0] * w1 * s, a[1] * w0 + b[1] * w1 * s, a[2] * w0 + b[2] * w1 * s, a[3] * w0 + b[3] * w1 * s]);
  },
  rot: (q, v) => {
    const u = [q[0], q[1], q[2]], s = q[3];
    const c = v3.cross(u, v), d = v3.dot(u, v), uu = v3.dot(u, u);
    return [2 * d * u[0] + (s * s - uu) * v[0] + 2 * s * c[0], 2 * d * u[1] + (s * s - uu) * v[1] + 2 * s * c[1], 2 * d * u[2] + (s * s - uu) * v[2] + 2 * s * c[2]];
  },
  euler: (x, y, z) => quat.mul(quat.mul(quat.axis([0, 1, 0], y), quat.axis([1, 0, 0], x)), quat.axis([0, 0, 1], z)),
};

export const m4 = {
  id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b, o = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
  ortho(l, r, b, t, n, f) { const o = new Float32Array(16); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
  look(eye, at, up = [0, 1, 0]) {
    const z = v3.norm(v3.sub(eye, at)); let x = v3.cross(up, z); if (v3.len(x) < 1e-5) x = v3.cross([0, 0, 1], z); x = v3.norm(x); const y = v3.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -v3.dot(x, eye), -v3.dot(y, eye), -v3.dot(z, eye), 1]);
  },
  trs(t, q = [0, 0, 0, 1], s = 1) {
    const sx = s.length ? s[0] : s, sy = s.length ? s[1] : s, sz = s.length ? s[2] : s;
    const [x, y, z, w] = q;
    return new Float32Array([
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      t[0], t[1], t[2], 1]);
  },
  inv(m) {
    const o = new Float32Array(16);
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!d) return m4.id(); d = 1 / d;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
    return o;
  },
  point(m, p) { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) / w]; },
  dir(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]]; },
};

/** Critically damped-ish spring for scalars or arrays. */
export class Spring {
  constructor(value, freq = 3, damping = 1) { this.x = Array.isArray(value) ? value.slice() : value; this.v = Array.isArray(value) ? value.map(() => 0) : 0; this.target = Array.isArray(value) ? value.slice() : value; this.f = freq; this.d = damping; }
  step(dt) {
    const w = this.f * TAU, n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n;
    for (let k = 0; k < n; k++) {
      if (Array.isArray(this.x)) for (let i = 0; i < this.x.length; i++) { const a = -2 * this.d * w * this.v[i] - w * w * (this.x[i] - this.target[i]); this.v[i] += a * h; this.x[i] += this.v[i] * h; }
      else { const a = -2 * this.d * w * this.v - w * w * (this.x - this.target); this.v += a * h; this.x += this.v * h; }
    }
    return this.x;
  }
  snap(v) { if (Array.isArray(v)) { this.x = v.slice(); this.target = v.slice(); this.v = v.map(() => 0); } else { this.x = this.target = v; this.v = 0; } }
}

/** Small seeded random generator (mulberry32). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  const f = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.gauss = () => { let u = 0, v = 0; while (!u) u = f(); while (!v) v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  return f;
}

/** Smooth 1D noise, handy for handheld camera drift. */
export function noise1(x, seed = 0) {
  const h = n => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10);
  return lerp(h(i), h(i + 1), u) * 2 - 1;
}

// colour helpers
export const srgbToLinear = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
export const hex = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(srgbToLinear); };
/** Blackbody-ish colour (linear sRGB, normalised to luminance 1) for a temperature in kelvin. */
export function kelvin(k) {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = [r, g, b].map(x => srgbToLinear(clamp(x / 255)));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return c.map(x => x / l);
}
