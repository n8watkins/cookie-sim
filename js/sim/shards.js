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
