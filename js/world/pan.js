// pan.js: the white enamel pan with the dark blue rim. It melts the butter, carries it to the bowl and pours it.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile, tube } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth } from '../core/mathx.js';
import { RING, REST, PAN_Y } from './layout.js';

export const PAN = { floor: 0.22, r0: 8.7, r1: 10.35, h: 4.1 }; // inside: floor height, radius at the floor, radius at the rim, rim height (cm)
/** Inside radius at a height above the pan's underside. */
export const panRadius = y => lerp(PAN.r0, PAN.r1, Math.pow(clamp((y - PAN.floor) / (PAN.h - PAN.floor), 0, 1), 0.62));
const PANMAT = `
void surface(inout Surf s,in V v){ // two coats of white glass on iron, a blue lip, and one place where somebody dropped it
  vec3 p=v.O; vec4 a=N3(p*0.05+0.2),b=N3(p*0.23+0.6),c=N3(p*0.9+0.1); float rim=smoothstep(0.35,0.60,v.aux.x+0.10*(b.r-0.5)); vec3 white=mix(vec3(0.74,0.725,0.68),vec3(0.80,0.79,0.755),a.r); s.albedo=mix(white,vec3(0.013,0.022,0.066),rim);
  float scuff=v.aux.y*smoothstep(0.50,0.80,N3(vec3(p.xz*0.10,0.4)).r+0.3*(c.g-0.5)); s.albedo*=1.0-0.10*scuff; float chip=smoothstep(0.90,0.97,v.aux.x+0.34*(b.g-0.5)+0.25*(a.g-0.45)); s.albedo=mix(s.albedo,vec3(0.030,0.022,0.018),chip); s.rough=mix(0.10+0.07*b.r+0.12*scuff,0.6,chip); s.spec=0.55; s.metal=chip*0.5;
  vec2 e=vec2(0.12,0.0); vec3 g=vec3(N3((p+e.xyy)*0.12).r-N3((p-e.xyy)*0.12).r,N3((p+e.yxy)*0.12).r-N3((p-e.yxy)*0.12).r,N3((p+e.yyx)*0.12).r-N3((p-e.yyx)*0.12).r); s.N=normalize(v.N-g*0.03); s.Nd=v.N; s.sss=vec3(0.12,0.11,0.09)*(1.0-rim); }`;
// A level surface, wherever the pan is tipped: a flat sheet at one world height, cut to the inside of the pan
const POOL = `
uniform mat4 uPanInv; uniform vec4 uPanS; uniform vec3 uTint; uniform float uDeep; // uPanS: floor, r at floor, r at rim, rim height
void surface(inout Surf s,in V v){ vec3 l=(uPanInv*vec4(v.P,1.0)).xyz; float R=mix(uPanS.y,uPanS.z,pow(clamp((l.y-uPanS.x)/(uPanS.w-uPanS.x),0.0,1.0),0.62)); if(l.y<uPanS.x||length(l.xz)>R) discard;
  float d=min((l.y-uPanS.x)*1.0,uDeep); vec3 k=exp(-uTint*d*2.2); s.albedo=vec3(0.80,0.78,0.72)*k*0.85; float t=F_jit.w; vec4 n=N3(vec3(v.P.xz*0.035,t*0.06)); s.N=normalize(vec3((n.r-0.5)*0.05,1.0,(n.g-0.5)*0.05)); s.Nd=vec3(0,1,0); s.rough=0.05; s.spec=0.5; float men=smoothstep(R-0.28,R,length(l.xz)); s.N=normalize(s.N-vec3(l.x,0.0,l.z)/max(length(l.xz),1e-3)*men*0.8); }`;

export class Pan {
  constructor(g) {
    this.g = g; const P = PAN, prof = curveProfile([[0.02, 0], [6.0, 0], [8.6, 0.05], [9.15, 0.35], [9.7, 1.4], [10.2, 2.8], [10.55, 3.9], [10.85, 4.16], [10.95, 4.33], [10.80, 4.46], [10.58, 4.40], [P.r1, 4.1], [9.95, 2.6], [9.45, 1.3], [9.05, 0.55], [P.r0 - 0.1, 0.28], [7.9, P.floor], [5.0, P.floor], [0.02, P.floor]], 6), geo = lathe(prof, 112); const n = prof.length;
    for (let i = 0; i < geo.n; i++) { const o = i * 12, x = geo.v[o], y = geo.v[o + 1], z = geo.v[o + 2], r = Math.hypot(x, z); geo.v[o + 8] = smooth(4.02, 4.30, y); geo.v[o + 9] = y < 0.5 && geo.v[o + 4] > 0.5 ? 1 : 0; }
    // the handle leaves toward the baker's right hand and out of the picture
    const a = 0.62, d = [Math.sin(a), 0, Math.cos(a)], at = (t, y) => [d[0] * t, y, d[2] * t]; const hg = tube([at(9.9, 3.1), at(10.9, 3.35), at(12.4, 3.75), at(16, 4.5), at(22, 5.4), at(29, 6.1)], [1.15, 1.02, 0.86, 0.92, 1.05, 1.1], 20, { flat: 0.55, aux: [0, 0, 0, 0] }); geo.add(hg);
    this.mat = new Material('panenamel', PANMAT); this.item = g.r.add(new Item(geo.build(), this.mat, { name: 'pan' })); this.handle = d;
    this.poolMat = new Material('butterpool', POOL, { alphaTest: true, uniforms: { uTint: [0.10, 0.35, 1.3], uDeep: 1.2 }, noEnv: true }); const q = new Geo(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, z]) => q.vert([x * 14, 0, z * 14], [0, 1, 0])); q.quad(0, 3, 2, 1); this.pool = g.r.add(new Item(q.build(), this.poolMat, { name: 'butterpool', visible: false, uniforms: { uPanS: [P.floor, P.r0, P.r1, P.h] } }));
    this.volume = 0; this.place([RING[0], PAN_Y, RING[2]]);
  }
  /** pos: middle of the underside. yaw turns the handle. tip: radians, tipped toward direction `toward` (an angle; 0 = +x, pi = -x, pi/2 = +z). */
  place(pos, yaw = 0, tip = 0, toward = Math.PI) { this.pos = pos.slice(); this.yaw = yaw; this.tip = tip; this.toward = toward; const ax = [Math.sin(toward), 0, -Math.cos(toward)]; this.rot = quat.mul(quat.axis(ax, tip), quat.axis([0, 1, 0], yaw)); this.model = this.item.model = m4.trs(this.pos, this.rot); this.inv = m4.inv(this.model); this.item.bound = [pos[0], pos[1] + 2, pos[2], 30]; this._level(); return this; }
  /** World position of the lowest point of the lip on the side it is tipped toward. */
  lip() { const l = v3.norm(quat.rot([-this.rot[0], -this.rot[1], -this.rot[2], this.rot[3]], [Math.cos(this.toward), 0, Math.sin(this.toward)])); const k = Math.hypot(l[0], l[2]) || 1; return m4.point(this.model, [l[0] / k * 10.85, 4.4, l[2] / k * 10.85]); }
  /** Butter in the pan, in ml (0 = empty). tint: how strongly it eats each colour (see lookOf in world/bowl.js). */
  fill(ml, tint) { this.volume = ml; if (tint) this.poolMat.uniforms.uTint = tint; this.pool.visible = ml > 0.5; this._level(); }
  /** Where the level surface sits for this volume and this tilt. */
  _level() { if (!(this.volume > 0.5)) return; const N = 28, c = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = ((i + 0.5) / N - 0.5) * 2 * PAN.r1, z = ((j + 0.5) / N - 0.5) * 2 * PAN.r1, r = Math.hypot(x, z); if (r > PAN.r1) continue; const y = r <= PAN.r0 ? PAN.floor : PAN.floor + (PAN.h - PAN.floor) * Math.pow((r - PAN.r0) / (PAN.r1 - PAN.r0), 1 / 0.62); c.push([m4.point(this.model, [x, y, z])[1], m4.point(this.model, [x, PAN.h, z])[1]]); }
    const da = Math.pow(2 * PAN.r1 / N, 2) * Math.cos(this.tip); let lo = 1e9, hi = -1e9; for (const [a, b] of c) { lo = Math.min(lo, a); hi = Math.max(hi, b); } for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; let v = 0; for (const [a, b] of c) v += clamp(m - a, 0, b - a); if (v * da > this.volume) hi = m; else lo = m; } this.level = hi; this.pool.model = m4.trs([this.pos[0], hi, this.pos[2]]); this.pool.uniforms.uPanInv = this.inv; this.pool.bound = [this.pos[0], hi, this.pos[2], 15]; }
  /** How far the liquid stands above the lowest point of the lip, in cm. Positive = it runs out. */
  get over() { return this.volume > 0.5 ? this.level - this.lip()[1] + 0.35 : -9; }
  visible(on) { this.item.visible = on; this.pool.visible = on && this.volume > 0.5; }
}
export const PAN_ON = [RING[0], PAN_Y, RING[2]], PAN_OFF = [REST[0], REST[1], REST[2]];
