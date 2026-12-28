// shards.js: pieces of chocolate. One piece is the same six cut faces everywhere: on the board, in the dough, in the oven, in
// the bite. {planes: [[angle, distance] x6], size, thick, seed}. Lengths in cm; the outline is the area inside every plane.
import { Geo } from '../core/mesh.js';
import { v3, rng } from '../core/mathx.js';

/** Corners of the outline, counter-clockwise in (x, z). */
export function outline(planes) {
  let P = [[-6, -6], [6, -6], [6, 6], [-6, 6]];
  for (const [a, d] of planes) { const nx = Math.cos(a), nz = Math.sin(a), out = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], dp = p[0] * nx + p[1] * nz - d, dq = q[0] * nx + q[1] * nz - d; if (dp <= 0) out.push(p); if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } } P = out; if (P.length < 3) return [[-.1, -.1], [.1, -.1], [0, .1]]; }
  return P.filter((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.004; });
}
export const polyArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
/** Cut a convex polygon along the line through (px, pz) with normal (nx, nz). Returns [this side, far side]; either can be null. */
export function cutPoly(P, px, pz, nx, nz) {
  const A = [], B = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], dp = (p[0] - px) * nx + (p[1] - pz) * nz, dq = (q[0] - px) * nx + (q[1] - pz) * nz; (dp <= 0 ? A : B).push(p); if (dp * dq < 0) { const t = dp / (dp - dq), c = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; A.push(c); B.push(c.slice()); } }
  const ok = Q => Q.length >= 3 && polyArea(Q) > 1e-4 ? Q : null; return [ok(A), ok(B)];
}
/** Six planes that fit round any convex polygon (used when the knife makes a shape). Returns {planes, size, centre}. */
export function planesOf(poly) {
  let cx = 0, cz = 0, A = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], c = p[0] * q[1] - q[0] * p[1]; A += c; cx += (p[0] + q[0]) * c; cz += (p[1] + q[1]) * c; } cx /= 3 * A || 1; cz /= 3 * A || 1;
  let E = poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; let nx = q[1] - p[1], nz = -(q[0] - p[0]); const l = Math.hypot(nx, nz) || 1e-6; nx /= l; nz /= l; if (nx * (p[0] - cx) + nz * (p[1] - cz) < 0) { nx = -nx; nz = -nz; } return { a: Math.atan2(nz, nx), d: nx * (p[0] - cx) + nz * (p[1] - cz), l }; });
  while (E.length > 6) { let k = 0; E.forEach((e, i) => { if (e.l < E[k].l) k = i; }); E.splice(k, 1); } const base = E.slice(); while (E.length < 6) E.push(base[E.length % base.length]);
  const planes = E.map(e => [e.a, e.d]); return { planes, size: Math.max(...outline(planes).map(p => Math.hypot(p[0], p[1]))), centre: [cx, cz] };
}
/**
 * A solid shard standing on y = -thick/2 .. thick/2. Moulded faces (top, bottom) are smooth; broken sides are faceted and a little
 * undercut. aux: (0 moulded .. 1 broken face, random per facet, seed, id).
 */
export function shardGeo(piece, id = 0, detail = 1) {
  const g = new Geo(), R = rng(((piece.seed || 0.5) * 1e6) | 0), P = outline(piece.planes), n = P.length, h = piece.thick / 2, bev = Math.min(0.05, piece.size * 0.10); let cx = 0, cz = 0; P.forEach(p => { cx += p[0] / n; cz += p[1] / n; });
  const ring = (y, k, off) => P.map(([x, z], i) => { const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1; const t = k + (off ? off[i] : 0); return [x - dx / l * t, y, z - dz / l * t]; }); const jag = P.map(() => R.range(-0.02, 0.05) * detail), jag2 = P.map(() => R.range(-0.01, 0.06) * detail);
  const rings = [ring(-h, bev, jag2), ring(-h + bev * 0.8, 0, jag2), ring(R.range(-0.15, 0.15) * h, R.range(-0.02, 0.02), jag.map((a, i) => (a + jag2[i]) * 0.5 - 0.012)), ring(h - bev * 0.7, 0, jag), ring(h, bev, jag)];
  const face = (pts, aux) => { const nn = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]))); const c = pts.reduce((s, p) => v3.add(s, v3.mul(p, 1 / pts.length)), [0, 0, 0]); const flip = v3.dot(nn, v3.sub(c, [cx, 0, cz])) < 0; const N = flip ? v3.mul(nn, -1) : nn; const v = pts.map(p => g.vert(p, N, [p[0], p[2]], aux)); for (let i = 1; i < v.length - 1; i++) flip ? g.tri(v[0], v[i + 1], v[i]) : g.tri(v[0], v[i], v[i + 1]); };
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = rings[k][i], b = rings[k][j], c = rings[k + 1][j], d = rings[k + 1][i], r = R(); face([a, b, c], [1, r, piece.seed || 0, id]); face([a, c, d], [1, (r + 0.13) % 1, piece.seed || 0, id]); }
  face(rings[4], [0, R(), piece.seed || 0, id]); face(rings[0], [0, R(), piece.seed || 0, id]); return g;
}
/** Dark chocolate, solid. Uses aux from shardGeo. uMelt 0..1 softens the light on it. */
export const CHOCOLATE = `
uniform float uMelt;
void surface(inout Surf s,in V v){
  vec3 q=v.O+v.aux.z*7.3; float br=v.aux.x; vec4 a=N3(q*0.62),b=N3(q*1.9+0.3),c=N3(q*4.6+0.7); float grain=(a.g-0.5)*0.5+(b.r-0.5)*0.35+(c.r-0.5)*0.25;
  s.albedo=vec3(0.058,0.0245,0.0135)*(0.92+0.5*grain*br+0.12*(a.r-0.5)); s.albedo=mix(s.albedo,vec3(0.13,0.072,0.048),br*smoothstep(0.62,0.80,b.r+0.25*(c.g-0.5))*0.35); // pale scuffs on a broken face
  s.rough=mix(0.34+0.10*(a.r-0.5),0.54+0.25*grain,br); s.rough=mix(s.rough,0.14,uMelt); vec2 e=vec2(0.02,0.0); vec3 g=vec3(N3((q+e.xyy)*1.3).g-N3((q-e.xyy)*1.3).g,N3((q+e.yxy)*1.3).g-N3((q-e.yxy)*1.3).g,N3((q+e.yyx)*1.3).g-N3((q-e.yyx)*1.3).g); s.N=normalize(v.N-g*mix(0.14,1.5,br)*(1.0-uMelt)); s.Nd=normalize(mix(s.N,v.N,0.5)); s.spec=0.55; s.sss=vec3(0.10,0.05,0.03);
}`;

// ------------------------------------------------------------------ cutting a real slab
// A form is a convex outline that remembers where in the slab it came from: {p: [[x, z], ...] in slab cm, rag: [how torn each side is]}.
// rag[i] belongs to the side from p[i] to p[i + 1]: -1 the smooth side from the factory, 0 a clean cut .. 1 a burst.
// Everything the eye sees on a piece (moulded squares, grain, the wander of a break) is worked out from slab cm, so both sides of a
// break fit each other and a piece keeps its own squares wherever it goes.
export const SLAB_X = 4.8, SLAB_Z = 4.0;
/** The slab nobody has touched: two sides from the factory (left and back), two where the big bar was broken. */
export const wholeSlab = () => ({ p: [[-SLAB_X, -SLAB_Z], [SLAB_X - 0.28, -SLAB_Z], [SLAB_X, SLAB_Z - 0.34], [-SLAB_X, SLAB_Z]], rag: [-1, 0.62, 0.7, -1] });
/** Cut a form along the line through (px, pz) with normal (nx, nz). Returns [this side, far side]; either can be null. */
export function split(F, px, pz, nx, nz, rag = 0.2) {
  const n = F.p.length, D = F.p.map(q => (q[0] - px) * nx + (q[1] - pz) * nz), A = { p: [], rag: [] }, B = { p: [], rag: [] };
  for (let i = 0; i < n; i++) { const p = F.p[i], q = F.p[(i + 1) % n], a = D[i], b = D[(i + 1) % n], r = F.rag[i]; const S = a <= 0 ? A : B, O = a <= 0 ? B : A; S.p.push(p); S.rag.push(r); if ((a <= 0) !== (b <= 0)) { const t = a / (a - b), c = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; S.p.push(c); S.rag.push(rag); O.p.push(c.slice()); O.rag.push(r); } }
  return [tidy(A), tidy(B)];
}
/** Drop corners that sit on top of each other. */
function tidy(F) { const p = [], rag = [], n = F.p.length; for (let i = 0; i < n; i++) { const a = F.p[i], b = F.p[(i + 1) % n]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.012) { p.push(a); rag.push(F.rag[i]); } } return p.length >= 3 && polyArea(p) > 1e-3 ? { p, rag } : null; }
/** The rest of the game knows a piece by six sides. A form with more loses its smallest corner, as a chip of its own. Returns [form, ...chips]. */
export function sixSides(F) {
  const out = []; while (F.p.length > 6) { const n = F.p.length, P = F.p; let k = 0, m = 1e9; for (let i = 0; i < n; i++) { const a = polyArea([P[(i + n - 1) % n], P[i], P[(i + 1) % n]]); if (a < m) { m = a; k = i; } } const a = (k + n - 1) % n; if (m > 1e-3) out.push({ p: [P[a], P[k], P[(k + 1) % n]], rag: [F.rag[a], F.rag[k], 0.7] }); const p = P.slice(), rag = F.rag.slice(); rag[a] = m > 1e-3 ? 0.7 : Math.max(rag[a], rag[k]); p.splice(k, 1); rag.splice(k, 1); F = { p, rag }; }
  return [F, ...out];
}
/** Burst a form into the shards nearest to each of these points. */
export function burst(F, points, rag = 1) { return points.map((a, i) => { let q = F; for (let j = 0; j < points.length && q; j++) { if (j === i) continue; const b = points[j], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; q = split(q, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, dx / l, dz / l, rag)[0]; } return q; }).filter(Boolean); }
export const centreOf = P => { let cx = 0, cz = 0, A = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; A += c; cx += (p[0] + q[0]) * c; cz += (p[1] + q[1]) * c; } return [cx / (3 * A || 1), cz / (3 * A || 1)]; };

// The mould: squares with sloping sides. Lines are where the valleys run, in slab cm.
export const MOULD = { x: [-2.42, 0.10, 2.62], z: [-1.86, 0.36, 2.58], floor: 0.035, slope: 0.20, deep: 0.17 };
const valley = (v, L) => { let d = 9; for (const l of L) d = Math.min(d, Math.abs(v - l)); return 1 - Math.min(1, Math.max(0, (d - MOULD.floor) / MOULD.slope)); };
/** How far the moulded top lies below its highest (0 .. -deep) at a place in the slab. */
export const mould = (x, z) => -MOULD.deep * Math.max(valley(x, MOULD.x), valley(z, MOULD.z), 0.85 * (1 - Math.min(1, (x + SLAB_X) / 0.16)), 0.85 * (1 - Math.min(1, (z + SLAB_Z) / 0.16)));

// smooth noise, -1..1, for the way a break wanders
const hsh = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 * 2 - 1; };
const vn = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h), L = (a, b, t) => a + (b - a) * t; return L(L(L(hsh(i, j, k), hsh(i + 1, j, k), u), L(hsh(i, j + 1, k), hsh(i + 1, j + 1, k), u), v), L(L(hsh(i, j, k + 1), hsh(i + 1, j, k + 1), u), L(hsh(i, j + 1, k + 1), hsh(i + 1, j + 1, k + 1), u), v), w); };
const cells = (a, b, L) => { const O = [a]; const S = [...L].filter(v => v > a + 0.01 && v < b - 0.01).sort((p, q) => p - q); for (const s of [...S, b]) { const from = O[O.length - 1], n = Math.max(1, Math.ceil((s - from) / 0.30)); for (let i = 1; i <= n; i++) O.push(from + (s - from) * i / n); } return O; };
const around = L => L.flatMap(l => [l - MOULD.floor - MOULD.slope, l - MOULD.floor, l + MOULD.floor, l + MOULD.floor + MOULD.slope]);
const GX = [...around(MOULD.x), -SLAB_X + 0.16], GZ = [...around(MOULD.z), -SLAB_Z + 0.16];
/**
 * The solid for a form, as plain arrays {v: 12 floats per corner, i}. Lengths in cm round `at` (the middle of the outline); y = -thick/2 .. thick/2.
 * uv: where in the slab. aux: (0 moulded .. 1 broken, height 0..1 in the slab, seed, id).
 */
export function slabGeo(F, at, thick, seed = 0.5, id = 0) {
  const v = [], ix = [], P = F.p, n = P.length, T = thick / 2; let area2 = 0; for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; area2 += p[0] * q[1] - q[0] * p[1]; } const s = area2 > 0 ? 1 : -1;
  const E = P.map((p, i) => { const q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, tx = (q[0] - p[0]) / l, tz = (q[1] - p[1]) / l, nx = tz * s, nz = -tx * s, c = nx > 1e-6 || (Math.abs(nx) <= 1e-6 && nz > 0) ? 1 : -1; return { p, l, tx, tz, nx, nz, c, rag: F.rag[i] }; }); const small = Math.min(1, Math.sqrt(Math.abs(area2) / 2) / 0.9);
  // both sides of a break take the same wander: it depends on the place and on the direction of the line, not on which side asks
  const wander = (x, z, y, e, d) => { if (e.rag < 0) return 0; const t = (x - e.p[0]) * e.tx + (z - e.p[1]) * e.tz, w = Math.min(1, Math.min(t, e.l - t) / 0.22); if (w <= 0) return 0; const r = 0.25 + 0.75 * e.rag; return e.c * w * r * small * (0.085 * vn(x * 0.95 + 40, y * 1.1 + 9, z * 0.95) + 0.045 * vn(x * 2.6, y * 2.2, z * 2.6 + 30) + 0.022 * vn(x * 6.5 + 7, y * 4, z * 6.5)) * (d < 0.4 ? 1 - d / 0.4 : 0); };
  const chip = (x, z, e) => e.rag < 0 ? 0.035 : 0.014 + small * (0.4 + 0.6 * e.rag) * 0.16 * Math.max(0, vn(x * 3.1 + seed * 9, 3, z * 3.1) - 0.42);
  const put = (x, z, y, inset) => { let ox = 0, oz = 0; for (const e of E) { const d = -((x - e.p[0]) * e.nx + (z - e.p[1]) * e.nz); if (d > 0.4) continue; let k = wander(x, z, y, e, Math.max(0, d)); if (inset && d < 0.3) k -= chip(x, z, e) * inset * (1 - Math.max(0, d) / 0.3); if (e.rag < 0) k += (0.5 - y / thick) * 0.09 * (d < 0.05 ? 1 : 0) - 0.04 * (d < 0.05 ? 1 : 0); ox += e.nx * k; oz += e.nz * k; } return [x + ox - at[0], y, z + oz - at[1]]; };
  const vert = (p, N, u, br, h) => { v.push(p[0], p[1], p[2], N[0], N[1], N[2], u[0], u[1], br, h, seed, id); return v.length / 12 - 1; };
  const tri = (a, b, c, N) => { const A = a * 12, B = b * 12, C = c * 12, ux = v[B] - v[A], uy = v[B + 1] - v[A + 1], uz = v[B + 2] - v[A + 2], wx = v[C] - v[A], wy = v[C + 1] - v[A + 1], wz = v[C + 2] - v[A + 2]; const d = (uy * wz - uz * wy) * N[0] + (uz * wx - ux * wz) * N[1] + (ux * wy - uy * wx) * N[2]; d >= 0 ? ix.push(a, b, c) : ix.push(a, c, b); };
  // ---- the moulded top: the outline cut into the cells of the mould, so that every slope is a real slope
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const X = cells(x0, x1, GX), Z = cells(z0, z1, GZ), cols = E.map(() => []); const base = P.map((p, i) => ({ x: p[0], z: p[1], e: i })); // e: the side of the outline that starts here, or -1
  const half = (Q, k, c, sg) => { const O = []; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], da = ((k ? a.z : a.x) - c) * sg, db = ((k ? b.z : b.x) - c) * sg; if (da <= 0) O.push(da === 0 && db > 0 ? { ...a, e: -1 } : a); if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); O.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, e: da < 0 ? -1 : a.e }); } } return O; };
  const up = [0, 1, 0]; for (let i = 0; i < X.length - 1; i++) { let S = i ? half(base, 0, X[i], -1) : base; if (i < X.length - 2) S = half(S, 0, X[i + 1], 1); if (S.length < 3) continue; for (let j = 0; j < Z.length - 1; j++) { let Q = j ? half(S, 1, Z[j], -1) : S; if (j < Z.length - 2) Q = half(Q, 1, Z[j + 1], 1); if (Q.length < 3) continue; const id0 = Q.map(q => vert(put(q.x, q.z, T + mould(q.x, q.z), 1), up, [q.x, q.z], 0, 1)); Q.forEach((q, k) => { if (q.e >= 0) { cols[q.e].push([q.x, q.z]); const w = Q[(k + 1) % Q.length]; cols[q.e].push([w.x, w.z]); } }); for (let k = 1; k < id0.length - 1; k++) tri(id0[0], id0[k], id0[k + 1], up); } }
  // ---- the sides, and the edge where they meet the top
  const RY = [0, 0.16, 0.36, 0.58, 0.8, 0.96, 1]; E.forEach((e, k) => {
    const C = cols[k].map(([x, z]) => [(x - e.p[0]) * e.tx + (z - e.p[1]) * e.tz, x, z]).sort((a, b) => a[0] - b[0]).filter((c, i, A) => !i || c[0] - A[i - 1][0] > 1e-4); if (C.length < 2) return; const br = e.rag < 0 ? 0 : 1, m = C.length, R = RY.length, G = [], N = [e.nx, 0, e.nz], bevel = v3.norm([e.nx, 1.1, e.nz]);
    for (const [, x, z] of C) { const h = T + mould(x, z), c = chip(x, z, e), top = h - c * 0.9; G.push([put(x, z, h, 1), RY.map((r, q) => put(x, z, top + (-T - top) * r, q === R - 1 ? 0.8 : 0)), x, z]); }
    const g = G.map((c, i) => c[1].map((p, r) => { const a = G[Math.max(0, i - 1)][1][r], b = G[Math.min(m - 1, i + 1)][1][r], u = c[1][Math.max(0, r - 1)], w = c[1][Math.min(R - 1, r + 1)]; let q = v3.norm(v3.cross(v3.sub(b, a), v3.sub(u, w))); if (v3.dot(q, N) < 0) q = v3.mul(q, -1); return vert(p, q, [c[2], c[3]], br, (p[1] + T) / thick); }));
    const t = G.map(c => [vert(c[0], bevel, [c[2], c[3]], br * 0.8, 1), vert(c[1][0], bevel, [c[2], c[3]], br * 0.8, 1)]);
    for (let i = 0; i < m - 1; i++) { tri(t[i][0], t[i][1], t[i + 1][1], bevel); tri(t[i][0], t[i + 1][1], t[i + 1][0], bevel); for (let r = 0; r < R - 1; r++) { tri(g[i][r], g[i][r + 1], g[i + 1][r + 1], N); tri(g[i][r], g[i + 1][r + 1], g[i + 1][r], N); } }
  });
  // ---- the back of the bar
  const dn = [0, -1, 0], b = P.map(p => vert(put(p[0], p[1], -T, 0.8), dn, p, 0, 0)); for (let i = 1; i < n - 1; i++) tri(b[0], b[i], b[i + 1], dn);
  return { v: new Float32Array(v), i: new Uint32Array(ix) };
}
