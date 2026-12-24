// mesh.js: every object in the kitchen is turned, extruded or beveled here. No model files.
import { gl } from './gl.js';
import { v3, TAU, rng } from './mathx.js';

/** Collects triangles, then uploads. Attributes: position(3) normal(3) uv(2) aux(4) */
export class Geo {
  constructor() { this.v = []; this.i = []; }
  get n() { return this.v.length / 12; }
  vert(p, n, uv = [0, 0], aux = [0, 0, 0, 0]) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], aux[0], aux[1], aux[2], aux[3]); return this.n - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  /** append another Geo with a transform function on points and one on normals */
  add(g, m = null) {
    const o = this.n;
    for (let k = 0; k < g.v.length; k += 12) {
      let p = g.v.slice(k, k + 3), nn = g.v.slice(k + 3, k + 6);
      if (m) { const q = p; p = [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12], m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13], m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]]; const r = nn; nn = v3.norm([m[0] * r[0] + m[4] * r[1] + m[8] * r[2], m[1] * r[0] + m[5] * r[1] + m[9] * r[2], m[2] * r[0] + m[6] * r[1] + m[10] * r[2]]); }
      this.v.push(...p, ...nn, ...g.v.slice(k + 6, k + 12));
    }
    for (const t of g.i) this.i.push(t + o);
    return this;
  }
  setAux(aux) { for (let k = 0; k < this.v.length; k += 12) for (let j = 0; j < 4; j++) if (aux[j] != null) this.v[k + 8 + j] = aux[j]; return this; }
  /** recompute smooth normals from faces, welding by position within eps and crease angle */
  smooth(creaseDeg = 40) {
    const cos = Math.cos(creaseDeg * Math.PI / 180), V = this.v, I = this.i, P = k => [V[k * 12], V[k * 12 + 1], V[k * 12 + 2]];
    const faceN = [], map = new Map(), key = p => p.map(x => Math.round(x * 2000)).join();
    for (let t = 0; t < I.length; t += 3) { const a = P(I[t]), b = P(I[t + 1]), c = P(I[t + 2]); const n = v3.cross(v3.sub(b, a), v3.sub(c, a)); faceN.push(n); for (let j = 0; j < 3; j++) { const k = key(P(I[t + j])); if (!map.has(k)) map.set(k, []); map.get(k).push(t / 3); } }
    const out = [], idx = [];
    for (let t = 0; t < I.length; t += 3) { const fn = v3.norm(faceN[t / 3]); for (let j = 0; j < 3; j++) { const vi = I[t + j], p = P(vi); let n = [0, 0, 0]; for (const f of map.get(key(p))) if (v3.dot(v3.norm(faceN[f]), fn) >= cos) n = v3.add(n, faceN[f]); n = v3.norm(n); out.push(...p, ...n, ...V.slice(vi * 12 + 6, vi * 12 + 12)); idx.push(idx.length); } }
    this.v = out; this.i = idx; return this;
  }
  build(dynamic = false) {
    const m = new Mesh(); m.upload(new Float32Array(this.v), this.n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), dynamic); return m;
  }
}

export class Mesh {
  constructor() { this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer(); this.ibo = gl.createBuffer(); this.count = 0; this.itype = 0x1403; }
  upload(v, i, dynamic = false) {
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, v, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    Mesh.attribs(); gl.bindVertexArray(null);
    this.count = i.length; this.itype = i instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT; return this;
  }
  static attribs() { const S = 48; [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 4, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, S, o); }); for (let l = 4; l < 7; l++) gl.vertexAttrib4f(l, 0, 0, 0, 1); }
  free() { gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vbo); gl.deleteBuffer(this.ibo); }
}

/** Per-instance data: A = position + scale, B = quaternion, C = free (vec4). */
export class Instances {
  constructor(mesh, max) {
    this.max = max; this.count = 0; this.data = new Float32Array(max * 12); this.vao = gl.createVertexArray(); this.buf = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo); Mesh.attribs(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(4 + k); gl.vertexAttribPointer(4 + k, 4, gl.FLOAT, false, 48, k * 16); gl.vertexAttribDivisor(4 + k, 1); }
    gl.bindVertexArray(null);
  }
  set(i, p, s, q, c) { const d = this.data, o = i * 12; d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = s; d[o + 4] = q[0]; d[o + 5] = q[1]; d[o + 6] = q[2]; d[o + 7] = q[3]; if (c) { d[o + 8] = c[0]; d[o + 9] = c[1]; d[o + 10] = c[2]; d[o + 11] = c[3]; } }
  upload(n = this.count) { this.count = Math.min(n, this.max); if (!this.count) return; gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * 12); }
}

// ------------------------------------------------------------------ builders
/** Surface of revolution. profile: [[r, y, (smooth break?)], ...] from outside-bottom up and over; normals from the profile. */
export function lathe(profile, seg = 64, opts = {}) {
  const g = new Geo(), P = profile, N = P.length; const nr = [];
  for (let i = 0; i < N; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(N - 1, i + 1)]; let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; nr.push([dy / l, -dx / l]); }
  let len = 0; const L = [0]; for (let i = 1; i < N; i++) { len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); L.push(len); }
  for (let i = 0; i < N; i++) for (let s = 0; s <= seg; s++) { const a = s / seg * TAU, c = Math.cos(a), si = Math.sin(a); g.vert([P[i][0] * c, P[i][1], P[i][0] * si], [nr[i][0] * c, nr[i][1], nr[i][0] * si], [s / seg, L[i]], opts.aux || [0, 0, 0, 0]); }
  for (let i = 0; i < N - 1; i++) for (let s = 0; s < seg; s++) { const a = i * (seg + 1) + s, b = a + 1, c = a + seg + 2, d = a + seg + 1; g.quad(a, d, c, b); }
  return g;
}
/** Densify a profile with a Catmull-Rom curve, so turned objects have no visible facets. */
export function curveProfile(pts, sub = 8) {
  const out = []; const P = i => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < sub; k++) { const t = k / sub, p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2); const f = j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t * t * t); out.push([f(0), f(1)]); }
  out.push(pts[pts.length - 1].slice(0, 2)); return out;
}
/** Box with rounded edges. size: full extents; r: edge radius; seg: bevel segments. Centre at origin. */
export function roundedBox(size, r = 0.2, seg = 3) {
  const g = new Geo(), h = size.map(x => x / 2 - r); const n = seg + 1;
  // each face is a grid whose border verts curl around the edge
  const faces = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
  for (const [ax, u, v, s] of faces) {
    const steps = []; for (let k = 0; k < n; k++) steps.push([-1, -Math.PI / 4 * (1 - k / seg)]); for (let k = 0; k < n; k++) steps.push([1, Math.PI / 4 * (k / seg)]);
    const base = g.n, m = steps.length;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const tu = Math.tan(steps[i][1]), tv = Math.tan(steps[j][1]); const d = [0, 0, 0]; d[ax] = s; d[u] = tu; d[v] = tv; const nn = v3.norm(d); const p = [0, 0, 0];
      p[ax] = s * h[ax] + nn[ax] * r; p[u] = steps[i][0] * h[u] + nn[u] * r; p[v] = steps[j][0] * h[v] + nn[v] * r; g.vert(p, nn, [p[u], p[v]]);
    }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) { const a = base + j * m + i, b = a + 1, c = a + m + 1, e = a + m; if (s > 0) g.quad(a, b, c, e); else g.quad(a, e, c, b); }
  }
  return g;
}
/** Tube along a polyline of points with per-point radius. */
export function tube(pts, radii, seg = 12, opts = {}) {
  const g = new Geo(); const N = pts.length; let up = opts.up || [0, 1, 0]; let len = 0; const rAt = i => typeof radii === 'number' ? radii : radii[i];
  for (let i = 0; i < N; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)]; const T = v3.norm(v3.sub(b, a)); let S = v3.cross(up, T); if (v3.len(S) < 1e-3) S = v3.cross([1, 0, 0.1], T); S = v3.norm(S); const B = v3.cross(T, S); up = B; if (i) len += v3.dist(pts[i], pts[i - 1]);
    const r = rAt(i), r0 = rAt(Math.max(0, i - 1)), r1 = rAt(Math.min(N - 1, i + 1)), dl = v3.dist(a, b) || 1, sl = (r0 - r1) / dl; const fl = opts.flat || 1;
    for (let s = 0; s <= seg; s++) { const t = s / seg * TAU, c = Math.cos(t), si = Math.sin(t); const n = v3.norm(v3.add(v3.add(v3.mul(S, c * fl), v3.mul(B, si)), v3.mul(T, sl))); g.vert(v3.add(pts[i], v3.add(v3.mul(S, c * r), v3.mul(B, si * r * fl))), n, [s / seg, len], opts.aux || [0, 0, 0, 0]); }
  }
  for (let i = 0; i < N - 1; i++) for (let s = 0; s < seg; s++) { const a = i * (seg + 1) + s, b = a + 1, c = a + seg + 2, d = a + seg + 1; g.quad(a, b, c, d); }
  if (opts.caps !== false) for (const e of [0, N - 1]) { const T = v3.norm(v3.sub(pts[Math.min(N - 1, e + 1)], pts[Math.max(0, e - 1)])); const n = e ? T : v3.mul(T, -1); const c = g.vert(pts[e], n); const st = g.n; for (let s = 0; s <= seg; s++) { const k = (e * (seg + 1) + s) * 12; g.vert([g.v[k], g.v[k + 1], g.v[k + 2]], n); } for (let s = 0; s < seg; s++) e ? g.tri(c, st + s, st + s + 1) : g.tri(c, st + s + 1, st + s); }
  return g;
}
/** Flat grid in XZ facing +Y, centred, for displaced or ray-marched surfaces. */
export function gridXZ(w, d, nx = 1, nz = 1) {
  const g = new Geo(); for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) g.vert([(i / nx - 0.5) * w, 0, (j / nz - 0.5) * d], [0, 1, 0], [i / nx, j / nz]);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, e = a + nx + 1; g.quad(a, e, c, b); } return g;
}
export function plane(center, u, v, n) { const g = new Geo(); const p = (a, b) => v3.add(center, v3.add(v3.mul(u, a), v3.mul(v, b))); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => g.vert(p(a, b), n, [a * 0.5 + 0.5, b * 0.5 + 0.5])); const w = v3.cross(u, v); if (v3.dot(w, n) > 0) g.quad(0, 1, 2, 3); else g.quad(0, 3, 2, 1); return g; }
/** Simple closed box (sharp), used as the container volume for ray-marched things. */
export function box(min, max) {
  const g = new Geo(), c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], h = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
  for (const [n, u, v] of F) { const m = (a, b) => [c[0] + (n[0] + u[0] * a + v[0] * b) * h[0], c[1] + (n[1] + u[1] * a + v[1] * b) * h[1], c[2] + (n[2] + u[2] * a + v[2] * b) * h[2]]; const o = g.n; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => g.vert(m(a, b), n, [a * 0.5 + 0.5, b * 0.5 + 0.5])); if (v3.dot(v3.cross(u, v), n) > 0) g.quad(o, o + 1, o + 2, o + 3); else g.quad(o, o + 3, o + 2, o + 1); }
  return g;
}
/** Sphere with optional radial displacement f(dir)->radius multiplier. */
export function sphere(r = 1, seg = 32, rings = 16, f = null) {
  const g = new Geo(); for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) { const t = j / rings * Math.PI, a = i / seg * TAU; const n = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)]; const k = f ? f(n) : 1; g.vert(v3.mul(n, r * k), n, [i / seg, j / rings]); }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 2, d = a + seg + 1; g.quad(a, b, c, d); }
  return f ? g.smooth(80) : g;
}
/** Extrude a 2D convex/simple polygon (CCW in XZ) upwards with a small bevel. */
export function extrude(poly, y0, y1, bevel = 0, aux = [0, 0, 0, 0], sideAux = null) {
  const g = new Geo(), n = poly.length; const cx = poly.reduce((s, p) => s + p[0], 0) / n, cz = poly.reduce((s, p) => s + p[1], 0) / n;
  const inset = poly.map(([x, z]) => { const dx = cx - x, dz = cz - z, l = Math.hypot(dx, dz) || 1; const b = Math.min(bevel, l * 0.4); return [x + dx / l * b, z + dz / l * b]; });
  const top = inset.map(p => g.vert([p[0], y1, p[1]], [0, 1, 0], p, aux)); for (let i = 1; i < n - 1; i++) g.tri(top[0], top[i + 1], top[i]);
  const bot = poly.map(p => g.vert([p[0], y0, p[1]], [0, -1, 0], p, aux)); for (let i = 1; i < n - 1; i++) g.tri(bot[0], bot[i], bot[i + 1]);
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n], ai = inset[i], bi = inset[(i + 1) % n]; let nx = b[1] - a[1], nz = -(b[0] - a[0]); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; if (nx * (a[0] - cx) + nz * (a[1] - cz) < 0) { nx = -nx; nz = -nz; } const sa = sideAux || aux; const q = [g.vert([a[0], y0, a[1]], [nx, 0, nz], [0, 0], sa), g.vert([b[0], y0, b[1]], [nx, 0, nz], [l, 0], sa), g.vert([b[0], y1 - bevel, b[1]], [nx, 0, nz], [l, 1], sa), g.vert([a[0], y1 - bevel, a[1]], [nx, 0, nz], [0, 1], sa)]; const f = v3.dot(v3.cross(v3.sub([b[0], 0, b[1]], [a[0], 0, a[1]]), [0, 1, 0]), [nx, 0, nz]) > 0; f ? g.quad(...q) : g.quad(q[0], q[3], q[2], q[1]);
    if (bevel > 0) { const bn = v3.norm([nx, 1, nz]); const w = [g.vert([a[0], y1 - bevel, a[1]], bn, [0, 0], aux), g.vert([b[0], y1 - bevel, b[1]], bn, [1, 0], aux), g.vert([bi[0], y1, bi[1]], bn, [1, 1], aux), g.vert([ai[0], y1, ai[1]], bn, [0, 1], aux)]; f ? g.quad(...w) : g.quad(w[0], w[3], w[2], w[1]); } }
  return g;
}
