// bits.js: small loose things that fall, bounce, roll and come to rest (crumbs, salt, splinters, sugar, a chip of shell), and steam.
import { Material, Item } from '../core/renderer.js';
import { Geo, Instances } from '../core/mesh.js';
import { quat, v3, clamp, noise1, rng } from '../core/mathx.js';

/**
 * A handful of small rigid things. owner: a Station (or the renderer): anything with add(item).
 * opts: {max, geos: [Geo, ...] (each bit picks one), mat, r: how far its middle rests above the ground at scale 1, bounce 0..1, slide 0..1, flat: lies flat when it rests, seed, name}
 * Set `ground = (x, z) => y` for what they land on (world cm; default the counter). `hit = (bit, speed) => 'stick' | 'gone' | undefined`.
 * Costs nothing once everything has come to rest.
 */
export class Bits {
  constructor(owner, { max = 200, geos, mat, r = 0.05, bounce = 0.32, slide = 0.45, flat = false, seed = 5, name = 'bits', shadow = true }) {
    this.R = rng(seed); this.o = { max, r, bounce, slide, flat }; this.list = []; this.ground = () => 0; this.hit = null; this.awake = 0; this.kinds = geos.map((g, i) => { const mesh = g.build ? g.build() : g, inst = new Instances(mesh, Math.ceil(max / geos.length) + 8); const item = owner.add(new Item(mesh, mat, { name: name + i, instances: inst, env: false, shadow })); return { inst, item, n: 0 }; }); this.items = this.kinds.map(k => k.item); this.dirty = true;
  }
  /** b: {p, v = [0,0,0], s = 1 scale, q?, w? spin in rad/s, c? four free numbers for the shader (v.inst)} */
  spawn(b) { if (this.list.length >= this.o.max) return null; const R = this.R, k = this.kinds[Math.floor(R() * this.kinds.length)]; if (k.n >= k.inst.max) return null; const e = { v: [0, 0, 0], s: 1, q: quat.norm([R() - .5, R() - .5, R() - .5, R() - .5]), w: [R.range(-9, 9), R.range(-9, 9), R.range(-9, 9)], c: [R(), R(), R(), 0], rest: false, age: 0, ...b, k, i: k.n++ }; e.p = b.p.slice(); this.list.push(e); this.awake++; this.dirty = true; return e; }
  clear() { this.list = []; this.awake = 0; for (const k of this.kinds) { k.n = 0; k.inst.count = 0; } this.dirty = false; }
  /** Forget one bit (it was eaten, or fell out of the world). */
  drop(e) { const i = this.list.indexOf(e); if (i < 0) return; this.list.splice(i, 1); const last = this.list.find(o => o.k === e.k && o.i === e.k.n - 1); e.k.n--; if (last) last.i = e.i; this.dirty = true; }
  /** Nudge everything near a point (a tray knock, a hand passing). */
  kick(p, r, v) { for (const e of this.list) { const d = v3.dist(e.p, p); if (d < r) { e.rest = false; e.v = v3.add(e.v, v3.mul(v, 1 - d / r)); e.w = [this.R.range(-9, 9), this.R.range(-9, 9), this.R.range(-9, 9)]; } } }
  update(dt) {
    const { r, bounce, slide, flat } = this.o, R = this.R; this.awake = 0; const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
    for (const e of this.list.slice()) { if (e.rest) continue; this.awake++; e.age += dt; this.dirty = true;
      for (let k = 0; k < n && !e.rest; k++) { e.v[1] -= 981 * h; e.p = v3.mad(e.p, e.v, h); const w = v3.len(e.w); if (w > 0.01) e.q = quat.mul(quat.axis(e.w, w * h), e.q); const y = this.ground(e.p[0], e.p[2], e) + r * e.s; if (e.p[1] < y) { const sp = -e.v[1]; e.p[1] = y; const a = this.hit && this.hit(e, sp); if (a === 'gone') { this.drop(e); break; } if (a === 'stick' || sp < 22) { e.rest = true; if (flat) { const q = e.q, up = quat.rot(q, [0, 1, 0]), ax = v3.cross(up, [0, up[1] < 0 ? -1 : 1, 0]), l = v3.len(ax); if (l > 1e-4) e.q = quat.mul(quat.axis(ax, Math.asin(clamp(l, 0, 1))), q); } } else { e.v = [e.v[0] * (1 - slide) + R.range(-6, 6) * sp * 0.012, sp * bounce * R.range(0.5, 1.1), e.v[2] * (1 - slide) + R.range(-6, 6) * sp * 0.012]; e.w = [R.range(-14, 14), R.range(-14, 14), R.range(-14, 14)]; } } if (e.p[1] < -95) { this.drop(e); break; } } }
    this.upload();
  }
  upload() { if (!this.dirty) return; this.dirty = false; for (const e of this.list) e.k.inst.set(e.i, e.p, e.s, e.q, e.c); for (const k of this.kinds) k.inst.upload(k.n); }
}
/** An irregular crumb, about 1 cm across at scale 1. */
export function crumbGeo(seed, rough = 0.35, seg = 7) { const g = new Geo(), R = rng(seed), rings = 5, P = []; for (let j = 0; j <= rings; j++) for (let i = 0; i < seg; i++) { const t = j / rings * Math.PI, a = i / seg * 6.2832 + j * 0.4, k = 0.5 * (1 + R.range(-rough, rough)); P.push([Math.sin(t) * Math.cos(a) * k, Math.cos(t) * k * 0.8, Math.sin(t) * Math.sin(a) * k]); } P.forEach(p => g.vert(p, v3.norm(p))); for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + (i + 1) % seg; g.quad(a, b, b + seg, a + seg); } return g.smooth(35); }

const VAPOUR = `
uniform float uThick;
void surface(inout Surf s,in V v){ vec2 q=v.uv*2.0-1.0; float r=length(q); if(r>1.0) discard; float age=v.inst.x,sd=v.inst.y*9.0; vec3 n=vec3(q*0.17+sd,F_jit.w*0.05+sd); vec4 a=N3(n),b=N3(n*2.3+a.rgb*0.25); float d=smoothstep(0.34,0.86,a.r*0.62+b.g*0.42+0.10)*pow(1.0-r*r,1.6); float al=clamp(d*v.inst.z*uThick*smoothstep(0.0,0.14,age)*pow(1.0-age,1.3),0.0,1.0); if(al<0.002) discard;
  vec3 V=normalize(v.P-F_cam.xyz),L=F_lPos[0].xyz; vec3 c=shIrr(vec3(0.0,1.0,0.0))*0.9; if(F_lCol[0].r>0.0){ float ph=pow(clamp(dot(V,L)*0.5+0.5,0.0,1.0),6.0); c+=F_lCol[0].rgb*windowGobo(v.P,L)*(0.10+0.55*ph); } if(F_lCol[1].r>0.0&&F_lPos[1].w>0.5){ vec3 d1=F_lPos[1].xyz-v.P; float r2=max(dot(d1,d1),16.0),ca=dot(-d1/sqrt(r2),F_lAxis[1].xyz); c+=F_lCol[1].rgb/r2*smoothstep(F_lAxis[1].w,mix(F_lAxis[1].w,1.0,0.45),ca)*0.16; }
  s.emit=c*al; s.alpha=al*0.75; }`;
/** Steam, flour in a beam, breath. Soft camera-facing puffs lit from behind. puff({p, v, size, grow, life, a}) then update(dt) every frame. */
export class Vapour {
  constructor(owner, { max = 40, thick = 1, name = 'vapour', order = 30, curl = 6 } = {}) {
    const g = new Geo(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => g.vert([a, b, 0], [0, 0, 1], [a * 0.5 + 0.5, b * 0.5 + 0.5])); g.quad(0, 1, 2, 3); const mesh = g.build(); this.inst = new Instances(mesh, max); this.curl = curl;
    this.mat = new Material(name, VAPOUR, { blend: 'premul', twoSided: true, unlit: true, uniforms: { uThick: thick }, world: `void world(inout vec3 w,inout vec3 n){ vec3 c=(uModel*vec4(iA.xyz,1.0)).xyz; vec2 o=aPos.xy*iA.w; w=c+vec3(F_view[0][0],F_view[1][0],F_view[2][0])*o.x+vec3(F_view[0][1],F_view[1][1],F_view[2][1])*o.y; n=normalize(F_cam.xyz-c); }` });
    this.item = owner.add(new Item(mesh, this.mat, { name, instances: this.inst, order })); this.list = []; this.t = 0; this.max = max;
  }
  puff(o) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ v: [0, 8, 0], size: 2, grow: 2, life: 2, a: 0.5, age: 0, sd: Math.random(), ...o, p: o.p.slice() }); }
  clear() { this.list = []; this.inst.count = 0; }
  update(dt) { if (!this.list.length) { this.inst.count = 0; return; } this.t += dt; const c = this.curl; this.list = this.list.filter(e => (e.age += dt) < e.life); this.list.forEach((e, i) => { const y = e.p[1] * 0.12, t = this.t * 0.5 + e.sd * 40; e.p[0] += (e.v[0] + noise1(y + t, 1) * c) * dt; e.p[1] += e.v[1] * dt; e.p[2] += (e.v[2] + noise1(y + t, 2) * c) * dt; this.inst.set(i, e.p, e.size + e.grow * e.age, [0, 0, 0, 1], [e.age / e.life, e.sd, e.a, 0]); }); this.inst.upload(this.list.length); }
}
