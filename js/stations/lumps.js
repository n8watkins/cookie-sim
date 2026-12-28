// lumps.js: two scenes round one tray. Lumps: press into the bowl, draw up until the neck tears, let go over the paper. Day: drag an
// afternoon across them. The dough on the paper belongs to world/food.js, the dough in the bowl to world/bowl.js; this file moves it from one to the other.
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo } from '../core/mesh.js';
import { gl, tex2D, fbo, pass, fullProgram } from '../core/gl.js';
import { m4, v3, quat, clamp, lerp, smooth, damp, rng, Spring } from '../core/mathx.js';
import { Bits, crumbGeo } from '../world/bits.js';
import { TRAY, BOWL, BOWL_NEAR } from '../world/layout.js';
import { mound } from '../sim/tray.js';
import { FOOD_Y } from '../world/food.js';
import { FULL_W, wall } from '../world/bowl.js';
import { deal, chunksOf } from '../game/batch.js';

const PAPER = TRAY[1] + FOOD_Y, HOVER = 2.4, MOST = 30; // height of the paper, how far over it a lump hangs (cm), and how many lumps a tray takes
const off0 = { pos: [0, 0, 0], color: [0, 0, 0], radius: 2 };

// ------------------------------------------------------------------ what lumps do to paper
const MARKS = `
#include <noise>
uniform vec4 uM[40],uK[40]; uniform float uN; out vec4 o; // x z radius, how far the grease has crept (cm) | 1 = still standing there, seed, how hard it landed, how long ago (s)
void main(){ vec2 p=(uv-0.5)*vec2(40.0,30.0); o=vec4(0.0); int n=int(uN); for(int i=0;i<40;i++){ if(i>=n) break; vec4 m=uM[i],k=uK[i]; vec2 e=p-m.xy; float r=length(e); if(r>m.z+3.5) continue; float a=atan(e.y,e.x); vec2 c=vec2(cos(a),sin(a)); float rag=gn2(c*1.7+k.y)*0.55+gn2(c*4.5+k.y*2.0)*0.30+gn2(p*2.6+k.y)*0.22;
    float d=r-m.z*(0.97+0.05*gn2(c*1.3+k.y)), w=m.w*(1.0+0.75*rag); o.r=max(o.r,smoothstep(w+0.05,w*0.35-0.05,d)*(0.45+0.45*smoothstep(0.0,0.8,m.w))); if(k.x<0.5) continue;
    o.b=max(o.b,exp(-max(d,0.0)/0.13)*smoothstep(-0.5,0.0,d)); float hit=k.z*exp(-k.w*5.0); // the paper is pinned under the lump and stands off the steel in short creases round it
    float crease=pow(0.5+0.5*sin(a*(6.0+2.0*fract(k.y))+gn2(c*2.0+k.y)*5.0),2.0); o.g+=smoothstep(0.1,0.7,d)*exp(-max(d-0.7,0.0)/1.0)*(0.035+0.085*crease)*(1.0+1.6*hit)-0.05*smoothstep(0.35,-0.3,d); } }`;
class Paper {
  constructor(g) { this.g = g; this.t = tex2D(256, 192, 'rgba16f'); this.f = fbo({ color: [this.t] }); this.p = fullProgram('lumps/marks', MARKS); this.M = new Float32Array(160); this.K = new Float32Array(160); this.list = []; this.clear(); }
  get u() { return this.g.food.tray.paper.uniforms; }
  clear() { this.list = []; this.wait = 0; this.dirty = true; this.u.uMarks = this.t; this.u.uMarksOn = 0; this.u.uHover = [0, 0, 0, 0]; }
  /** A lump lands. hit: 0 laid down .. 1 thrown. age: seconds it has been there. */
  land(l, hit = 0.3, age = 0) { const same = this.list.filter(s => !s.on); if (this.list.length >= 40) this.list.splice(this.list.indexOf(same[0] || this.list[0]), 1); this.list.push({ lump: l, x: l.x, z: l.z, r: mound(l.mass).r * (1 + (l.flat || 0)), on: true, age, hit: age ? 0 : hit, seed: (l.seed * 1.37) % 50 }); this.dirty = true; }
  lift(l) { for (const s of this.list) if (s.lump === l) s.on = false; this.dirty = true; }
  /** The grease goes on creeping for a minute or two, slower and slower. */
  update(dt) {
    if (!this.list.length && !this.dirty) return; let busy = this.dirty; this.wait -= dt; for (const s of this.list) if (s.on) { if (s.age < 1.2) busy = true; if (s.age < 240) { s.age += dt; if (this.wait <= 0) busy = true; } } if (!busy) return;
    this.wait = 0.5; this.dirty = false; this.list.forEach((s, i) => { this.M.set([s.x, s.z, s.r, 0.05 + 0.50 * (1 - Math.exp(-s.age / 55))], i * 4); this.K.set([s.on ? 1 : 0, s.seed, s.hit, s.age], i * 4); }); pass(this.p, this.f, { uM: this.M, uK: this.K, uN: this.list.length }); this.u.uMarks = this.t; this.u.uMarksOn = this.list.length ? 1 : 0;
  }
}

// ------------------------------------------------------------------ the neck: dough between the bowl and the lump, until it parts
const DOUGH = `
#include <doughcolour>
uniform float uTint,uDampK;
void surface(inout Surf s,in V v){ vec3 q=v.O; vec4 a=N3(q*0.30+0.17),b=N3(q*0.83+0.61),c=N3(q*2.3+0.29); float t=0.5+(0.5-abs(a.g-0.5)*2.2)*0.6+(0.35-abs(b.g-0.5)*2.0)*0.45+(c.r-0.5)*0.16; vec3 lab=doughLab(0.0,uTint); lab.x+=(b.r-0.5)*9.0+(c.r-0.5)*8.0-5.0; lab.z+=2.0; s.albedo=max(lab2lin(lab),vec3(0.002))*mix(0.70,1.05,smoothstep(0.2,0.7,t)); s.rough=0.58; s.sss=vec3(0.30,0.26,0.20); s.powder=0.3; s.spec=0.42; s.N=normalize(v.N+(vec3(b.r,c.r,b.g)-0.5)*vec3(0.9)+(vec3(a.g,a.r,c.g)-0.5)*0.6); s.Nd=normalize(mix(s.N,v.N,0.6)); s.ao=mix(0.55,1.0,smoothstep(0.15,0.6,t)); s.coat=0.3*uDampK*smoothstep(0.5,0.9,t); s.coatRough=0.3; }`;
class Neck {
  constructor(st) {
    const g = new Geo(), U = 40, W = 24; for (let half = 0; half < 2; half++) { const o = g.n; for (let j = 0; j <= W; j++) for (let i = 0; i <= U; i++) g.vert([i / U, j / W, half], [0, 1, 0]); for (let j = 0; j < W; j++) for (let i = 0; i < U; i++) { const a = o + j * (U + 1) + i; g.quad(a, a + U + 1, a + U + 2, a + 1); } } // two stubs, tip to tip
    const vert = `
#include <noise>
uniform vec3 uA,uB,uBend; uniform vec4 uRad; uniform vec4 uCut; // radii: at the bowl, at the waist, at the lump, seed | length of each stub 0..1 (1 = they meet), 1 = parted, material length
vec3 lump(float u,float s,float lo){ float w=lo>0.5?s*0.5:1.0-s*0.5; float len=lo>0.5?uCut.x:uCut.y; float t=lo>0.5?0.5*s*len:1.0-0.5*s*len; float r=mix(lo>0.5?uRad.x:uRad.z,uRad.y,pow(s,mix(0.62,1.25,uCut.z))); r*=mix(1.0,sqrt(max(0.0,1.0-pow(s,5.0))),uCut.z); float a=u*6.2831853; vec2 c=vec2(cos(a),sin(a));
  float n=gn2(c*1.1+vec2(w*4.0*uCut.w,uRad.w))*0.26+gn2(c*2.6+vec2(w*9.0*uCut.w,uRad.w+7.0))*0.17+gn2(vec2(a*1.6,w*17.0*uCut.w)+uRad.w)*0.07; r*=1.0+n*(1.0-0.3*s); vec3 d=normalize(uB-uA+vec3(0.0,1e-3,0.0)),x=normalize(cross(d,vec3(0.02,0.03,1.0))),y=cross(x,d); return mix(uA,uB,t)+uBend*4.0*t*(1.0-t)+(x*c.x+y*c.y)*r; }
void vertex(inout vec3 p,inout vec3 n){ float u=p.x,w=p.y,lo=1.0-p.z; vec3 q=lump(u,w,lo); float h=w>0.985?-0.02:0.02; vec3 du=lump(u+0.012,w,lo)-q,dw=(lump(u,w+h,lo)-q)/h; vec3 m=cross(dw,du)*(lo*2.0-1.0); n=normalize(length(m)>1e-6?m:vec3(0.0,1.0,0.0)); p=q; }`;
    this.mat = new Material('neck', DOUGH, { vert, twoSided: true, noEnv: true, uniforms: { uTint: 0.6, uDampK: 1 } }); this.item = st.add(new Item(g.build(), this.mat, { name: 'neck', visible: false }));
  }
  set(A, B, bend, rad, cut) { const u = this.mat.uniforms; u.uA = A; u.uB = B; u.uBend = bend; u.uRad = rad; u.uCut = cut; this.item.visible = true; const c = v3.lerp(A, B, 0.5); this.item.bound = [...c, v3.dist(A, B) / 2 + 5]; }
  hide() { this.item.visible = false; }
}

// ------------------------------------------------------------------ the dough in the bowl, under a finger
/** Works on the bowl's own height field (bowl.S: height, white, torn, depth; one cell = FULL_W / bowl.sn). */
class Dig {
  constructor(g) { this.g = g; this.base = null; this.after = null; }
  get b() { return this.g.bowl; }
  /** The nearest spot to (x, z) with something worth pressing into. */
  spot(x, z) { let r = Math.hypot(x, z); if (r > 6.2) { x *= 6.2 / r; z *= 6.2 / r; } const deep = (a, c) => { const q = this.b.at(a, c) - wall(Math.hypot(a, c)); return q; }; if (deep(x, z) > 1.1) return [x, z]; let best = [x, z], bs = -1e9; for (let i = 0; i < 90; i++) { const a = i * 2.39996, q = Math.sqrt(i / 90) * 7, px = Math.cos(a) * q, pz = Math.sin(a) * q, s = Math.min(deep(px, pz), 2.4) - 0.22 * Math.hypot(px - x, pz - z); if (s > bs) { bs = s; best = [px, pz]; } } return best; }
  start(x, z) { this.x = x; this.z = z; this.base = this.b.S.slice(); this.after = null; this.y0 = this.b.at(x, z); this.show(0.2, 1.2, 0); }
  /** Where the lump will come from, once it starts to come. */
  scoop(mass, all) {
    const b = this.b, S = b.S, n = b.sn, d = FULL_W / n; S.set(this.base); const got = b.scoop(this.x, this.z, mass, false); this.R = got.r; this.y1 = Math.max(got.y, wall(Math.hypot(this.x, this.z)));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 4, px = (i + 0.5) * d - FULL_W / 2, pz = (j + 0.5) * d - FULL_W / 2, w = wall(Math.hypot(px, pz)); if (all) { const k = 0.32 * Math.max(0, Math.sin(px * 1.9 + pz * 0.7) * Math.sin(pz * 2.3 - px * 0.9) - 0.12); S[o] = Math.min(S[o], w + (S[o + 3] > 0.05 ? k - 0.04 : 0)); S[o + 2] = 1; } const r = Math.hypot(px - this.x, pz - this.z) / 0.95; if (!all && r < 2.6) { S[o] += 0.55 * Math.exp(-r * r) * (S[o] > w ? 1 : 0); } S[o + 3] = Math.max(0, S[o] - w); } // a torn tip stays where the neck was
    this.after = S.slice(); this.hurt = [this.x, this.z, got.r]; return got;
  }
  /** d: how deep the fingers are (cm), R: how much dough they have hold of (cm), k: 0 still pressed .. 1 the lump has come out, tip: the neck pulling the hollow's floor up (cm) */
  show(d, R, k, tip = 0) { if (!this.base) return;
    const b = this.b, S = b.S, B = this.base, A = this.after, n = b.sn, c = FULL_W / n, X = this.x, Z = this.z, reach = R * 1.7 + 1; const i0 = Math.max(0, Math.floor((X - reach) / c + n / 2)), i1 = Math.min(n - 1, Math.ceil((X + reach) / c + n / 2)), j0 = Math.max(0, Math.floor((Z - reach) / c + n / 2)), j1 = Math.min(n - 1, Math.ceil((Z + reach) / c + n / 2)); const all = A && k > 0;
    for (let j = all ? 0 : j0; j <= (all ? n - 1 : j1); j++) for (let i = all ? 0 : i0; i <= (all ? n - 1 : i1); i++) {
      const o = (j * n + i) * 4, px = (i + 0.5) * c - FULL_W / 2, pz = (j + 0.5) * c - FULL_W / 2, e = Math.hypot(px - X, pz - Z), a = Math.atan2(pz - Z, px - X), w = wall(Math.hypot(px, pz)); let h = B[o], t = B[o + 2];
      if (B[o + 3] > 0.02 && e < reach) { const r = e / (R * (1 + 0.07 * Math.sin(a * 3 + X * 5) + 0.05 * Math.sin(a * 7 + Z * 3))), f = Math.max(0, Math.cos(a * 2 - 0.4)) * 0.12; const push = Math.exp(-Math.pow(r / (0.50 + f), 2.4)), ring = Math.exp(-Math.pow((r - 0.86) / 0.20, 2)), seam = Math.exp(-Math.pow((r - 1.06) / 0.055, 2)); h += -d * push + d * 0.30 * ring * (0.8 + 0.4 * Math.sin(a * 5 + X)) - Math.min(0.5, d * 0.26) * seam; t = Math.max(t, clamp(d * 0.5, 0, 1) * Math.max(ring * 0.9, seam)); }
      if (all) { h = lerp(h, A[o], k); t = lerp(t, A[o + 2], k); if (tip) h += tip * Math.exp(-e * e / (R * R * 0.16)) * (A[o + 3] > 0.05 ? 1 : 0); }
      h = Math.max(h, Math.min(B[o], w - 0.02)); S[o] = h; S[o + 2] = t; S[o + 3] = Math.max(0, h - w);
    }
    b.repaint();
  }
  /** Nobody took it: the dough comes most of the way back and keeps a dent. */
  forget() { if (this.after) { this.b.left += this.took; this.after = null; } }
  /** Dough put back: it lands on what is there. */
  heap(x, z, mass, squash = 0) { const b = this.b, S = b.S, n = b.sn, c = FULL_W / n, m = mound(mass), R = m.r * 1.18, V = mass / 1.16; let sum = 0; const put = f => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const px = (i + 0.5) * c - FULL_W / 2, pz = (j + 0.5) * c - FULL_W / 2, r = Math.hypot(px - x, pz - z) / (R * (1 + 0.08 * Math.sin(Math.atan2(pz - z, px - x) * 5 + x))), w = wall(Math.hypot(px, pz)); if (r >= 1 || Math.hypot(px, pz) > 9.6) continue; const q = Math.pow(1 - Math.pow(r, 2.5), 0.56); if (!f) { sum += q * c * c; continue; } const o = (j * n + i) * 4; S[o] = Math.max(S[o], w) + q * f; S[o + 2] = Math.max(S[o + 2], 0.9); S[o + 3] = Math.max(0, S[o] - w); } }; put(0); put(V / Math.max(sum, 1)); b.left += mass; b.repaint(); }
  /** After a while without a finger, the last hollow's edge gives a millimetre. */
  sag() { const h = this.hurt; if (!h) return; const b = this.b, S = b.S, n = b.sn, c = FULL_W / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 4, px = (i + 0.5) * c - FULL_W / 2 - h[0], pz = (j + 0.5) * c - FULL_W / 2 - h[1], r = Math.hypot(px, pz) / h[2]; if (r > 1.6 || S[o + 3] <= 0.05) continue; S[o] += 0.010 * (Math.exp(-r * r * 3) - 1.3 * Math.exp(-Math.pow((r - 1.05) / 0.2, 2))); S[o + 3] = Math.max(0, S[o] - wall(Math.hypot(px + h[0], pz + h[1]))); } b.repaint(); }
}

const CRUMB = `
#include <doughcolour>
uniform float uTint; void surface(inout Surf s,in V v){ vec4 a=N3(v.O*0.9+v.inst.x*7.0); vec3 lab=doughLab(0.0,uTint); lab.x+=(a.r-0.5)*22.0-4.0; s.albedo=v.inst.y<0.10?vec3(0.05,0.022,0.012):max(lab2lin(lab),vec3(0.002)); s.rough=0.62; s.N=normalize(v.N+(a.rgb-0.5)*0.9); s.Nd=v.N; s.sss=vec3(0.25,0.2,0.14); }`;

// ------------------------------------------------------------------ how much a press has hold of
const KNOT = [[0, 13], [0.56, 48], [1.3, 120], [2.55, 345]];
/** Grams after t seconds of pressing (travel down the screen counts as time). */
export const heft = (t, left) => { let i = 0; while (i < KNOT.length - 2 && t > KNOT[i + 1][0]) i++; const [a, p] = KNOT[i], [b, q] = KNOT[i + 1], k = clamp((t - a) / (b - a), 0, 1), m = p * Math.pow(q / p, k); return m > left - 13 ? left : m; };

/** The sun, softened while the lens is this near: at full strength it bleaches dough to lemon. k: 0 as it is .. 1 softened */
const soft = (c, k) => [c[0] * lerp(1, 0.66, k), c[1] * lerp(1, 0.59, k), c[2] * lerp(1, 0.55, k)];

export class Lumps extends Station {
  build() {
    const g = this.g; this.about = 'Shape the lumps. Press into the bowl, longer for a bigger one, draw it up until it tears, and let go over the tray.'; this.paper = new Paper(g); this.neck = new Neck(this); this.dig = new Dig(g); this.R = rng(41);
    this.crumbs = new Bits(this, { max: 150, geos: [crumbGeo(3), crumbGeo(8, 0.5), crumbGeo(21, 0.45)], mat: this.crumbMat = new Material('doughcrumb', CRUMB, { uniforms: { uTint: 0.6 }, noEnv: true }), r: 0.35, bounce: 0.22, slide: 0.6, name: 'doughcrumb' });
    this.crumbs.ground = (x, z) => Math.abs(x) < 18.9 && Math.abs(z) < 14.4 ? FOOD_Y - 0.05 : Math.abs(x) < 20.6 && Math.abs(z) < 16 ? 1.9 : -TRAY[1]; this.crumbs.hit = e => Math.abs(e.p[0]) > 20.6 || Math.abs(e.p[2]) > 16 ? 'gone' : undefined; // they live in the tray's frame and go where it goes
    this.grab = { pos: [-30.5, 1.8, -12], r: 9 }; this.handle = () => { const b = g.bowl, d = this.dig.spot(0, -1.5); return b.world(d[0], b.at(d[0], d[1]), d[1]); }; this.state = 'none'; this.sweep = 1;
  }
  begin(b) { this.batch = b; this.state = 'none'; this.lump = null; this.fall = null; this.ready = false; this.dig.base = this.dig.after = this.dig.hurt = null; this.neck.hide(); this.crumbs.clear(); this.paper.clear(); this.sweep = 1; this.tornFor = 9; this.near = false; this.rest = 0; this.nudge = 0; }
  look() { const b = this.batch, t = clamp(b.butter.brown, 0, 1.6); this.neck.mat.uniforms.uTint = this.crumbMat.uniforms.uTint = t; this.neck.mat.uniforms.uDampK = 1 - b.chill; }

  // ---------------------------------------------------------------- coming and going
  enter(from) {
    const g = this.g, b = this.batch; this.look(); g.audio.room.at('tray'); g.lamp({ color: [0, 0, 0] }); g.food.place(TRAY); g.food.visible(true); g.bowl.visible(true); if (!g.bowl.full.visible) { b.left = b.left || 340; g.bowl.dough(b); } this.dress();
    g.cam.to({ at: [-46.6, 1, -5.8], yaw: 0.03, pitch: 0.95, dist: 72, w: 47, h: 47, focus: [-48, 2, -17], ap: 0.12, ex: 0.92, rise: 0, tall: { at: [-47, 1, -10], pitch: 1.25, dist: 64, w: 35, h: 60 } }, 1.5);
    g.setDay(b.day, { center: [-46, 2, -9], extent: 31 }); g.r.lights[0].color = soft(g.r.lights[0].color, 1); g.relight([-46, 14, -8]); const to = BOWL_NEAR, d = v3.dist(g.bowl.pos, to); this.near = d < 0.5; this.sweep = this.near ? 1 : 0; this.from0 = g.bowl.pos.slice(); this.ready = b.lumps.length > 0;
  }
  dress() { const f = this.g.food; if (this.paper.list.length !== f.lumps.length && !this.paper.list.length) for (const l of f.lumps) this.paper.land(l, 0, 30); }
  leave() { this.finish(); if (this.state !== 'none') this.cancel(); this.g.food.tray.paper.uniforms.uHover = [0, 0, 0, 0]; if (this.sweep < 1) { this.sweep = 1; this.g.bowl.place(BOWL_NEAR); } }
  settle(b) { super.settle(b); this.batch = b; this.look(); this.g.bowl.place(BOWL_NEAR); this.paper.clear(); this.dress(); this.ready = true; this.sweep = 1; }
  cancel() { if (this.state === 'press') { this.relax(); } else if (this.state === 'pull') { this.dig.forget(); this.lump = null; this.g.food.letGo(); this.neck.hide(); this.bowlHolds(null); this.relax(); } else if (this.state === 'carry') { this.toBowl(this.lump); this.g.food.letGo(); } this.state = 'none'; this.lump = null; }

  // ---------------------------------------------------------------- where things are
  over(p) { const b = this.g.bowl.pos; return Math.hypot(p[0] - b[0], p[2] - b[2]) < 10.6; }
  /** How high a lump is carried for a finger at (x, y): low over the paper, up and over the bowl's rim. */
  height(x, y) { const g = this.g, b = [...BOWL_NEAR], c = g.r.project([b[0], 9.2, b[2]], g.w, g.h), e = g.r.project([b[0] + 11, 9.2, b[2]], g.w, g.h), t = g.r.project([b[0], 9.2, b[2] - 11], g.w, g.h), u = (x - c[0]) / ((e[0] - c[0]) * 1.2), rim = c[1] + (t[1] - c[1]) * Math.sqrt(Math.max(0, 1 - u * u)); return PAPER + lerp(HOVER, 11.4, smooth(rim - g.h * 0.14, rim + g.h * 0.005, y)); }
  /** Where a finger has to be to hold a lump over (x, z) on the tray. */
  aim(x, z) { const g = this.g, w = g.food.world(x, 0, z), q = g.r.project([w[0], PAPER + HOVER, w[2]], g.w, g.h); let X = q[0], Y = q[1]; for (let i = 0; i < 14; i++) { const p = this.target({ x: X, y: Y, touch: g.finger.touch }), a = g.r.project([p[0], PAPER, p[2]], g.w, g.h), b = g.r.project([w[0], PAPER, w[2]], g.w, g.h); X += (b[0] - a[0]) * 0.6; Y += (b[1] - a[1]) * 0.6; } return [X, Y]; }
  /** Where the lump wants to be for a finger at (x, y) on the screen: a little above the thumb, over whatever it is over. */
  target(f) { const g = this.g, Y = f.y - (f.touch ? 20 : 10), { o, d } = g.r.ray(f.x, Y, g.w, g.h); if (d[1] > -0.05) return this.last || [TRAY[0], PAPER + HOVER, TRAY[2] - 12]; const y = this.height(f.x, Y), p = v3.mad(o, d, (y - o[1]) / d[1]); p[0] = clamp(p[0], TRAY[0] - 34, TRAY[0] + 40); p[2] = clamp(p[2], TRAY[2] - 24, 17); return this.last = p; }
  bowlSpot(f) { const b = this.g.bowl; let y = 5, l = [0, 0, 0]; for (let i = 0; i < 4; i++) { const p = f.onY(b.pos[1] + y); if (!p) return null; l = b.local(p); y = b.at(clamp(l[0], -8, 8), clamp(l[2], -8, 8)); } return [l[0], l[2]]; }
  /** What a finger that comes down here is touching: 'bowl', a lump, 'rim' or 'paper'. */
  touches(f) {
    const g = this.g, F = g.food, b = g.bowl, s = this.bowlSpot(f), q = g.r.project(b.world(0, 4.5, 0), g.w, g.h), e = g.r.project(b.world(10.6, 8.5, 0), g.w, g.h), R = Math.abs(e[0] - q[0]);
    let hit = F.hit(f.ray(), 0.2), best = null, bd = 1e9; for (const l of F.lumps) { const c = g.r.project(F.world(l.x, l.h * 0.45, l.z), g.w, g.h), r = g.r.project(F.world(l.x + l.r, l.h * 0.45, l.z), g.w, g.h), d = Math.hypot(c[0] - f.x, c[1] - f.y) - Math.max(24, Math.abs(r[0] - c[0]) * 1.12); if (d < 0 && d < bd) { bd = d; best = l; } }
    const inBowl = s && Math.hypot(s[0], s[1]) < 10.8; if (inBowl) return { bowl: s }; if (best) return { lump: best }; if (hit && (Math.abs(hit[0]) > 18.4 || Math.abs(hit[1]) > 13.9) && Math.abs(hit[0]) < 24.5 && Math.abs(hit[1]) < 20 && hit[1] < 15) return { rim: true };
    if (Math.abs(f.x - q[0]) < R * 1.35 && f.y > q[1] - R * 0.9) return { bowl: s || [0, 0] }; return { paper: hit };
  }

  // ---------------------------------------------------------------- the finger
  down(f) {
    const g = this.g; if (this.sweep < 1) { this.sweep = Math.max(this.sweep, 0.999); } this.finish(); if (this.state !== 'none') this.cancel(); const t = this.touches(f);
    if (t.bowl) { if (g.bowl.left < 1 || g.food.lumps.length >= MOST) { this.nudge = 1; g.audio.bowl.knock(0.3); this.state = 'empty'; return; } const [x, z] = this.dig.spot(...t.bowl); this.settleBack = null; this.dig.start(x, z); this.state = 'press'; this.deep = 0; this.held = 0; this.y0 = f.y; g.audio.dough.press(0.35, f.nx); }
    else if (t.lump) this.pick(t.lump, f); else if (t.rim) { this.state = 'rim'; this.shove = new Spring([0, 0], 5, 0.7); this.shove.x = [0.10, -0.03]; } else { this.state = 'paper'; if (t.paper && Math.abs(t.paper[0]) < 18 && Math.abs(t.paper[1]) < 14) this.poke(t.paper); }
  }
  move(f, dx, dy) {
    if (this.state !== 'press') return; if (dy > 0) this.held += dy / Math.min(this.g.w, this.g.h) * 2.2; this.y0 = Math.max(this.y0, f.y); const up = this.y0 - f.y, side = Math.abs(f.x - f.x0); if (up > Math.max(9, this.g.h * 0.018) || side > Math.max(26, this.g.h * 0.05)) this.pull(f);
  }
  /** Nothing much is left to do here: the bowl is empty, or there is a proper tray of them. */
  get finished() { return this.ready && (this.g.bowl.left < 1 || this.g.batch.lumps.length >= 4); }
  up(f) {
    const s = this.state, g = this.g; if (s === 'press') { this.relax(); this.state = 'none'; } else if (s === 'pull') { if (this.over(this.target(f))) this.cancel(); else { this.tear(); this.dig.show(0, this.dig.R, 1, 1.7); this.drop(f); } } /* flicked out: it goes where it was sent */ else if (s === 'carry') this.drop(f); else if (s === 'rim') { this.state = 'none'; if (f.travel < 18 && this.ready) g.go(this.next); } else { if (s === 'paper' && f.travel < 10 && this.finished) g.go(this.next); /* enough on the tray: bare paper or the counter will do */ this.state = 'none'; }
  }
  /** Finger on bare paper: it gives, and comes back. */
  poke(p) { const l = { x: p[0], z: p[1], mass: 2, seed: 7 }; this.paper.land(l, 1.4); this.paper.list.at(-1).age = 0; const s = this.paper.list.at(-1); s.poke = true; this.g.in(0.5, () => { const i = this.paper.list.indexOf(s); if (i >= 0) { this.paper.list.splice(i, 1); this.paper.dirty = true; } }); }
  relax() { const D = this.dig; this.settleBack = { t: 0, d: this.deep * 1.0, R: this.Rnow || 2 }; D.after = null; }

  /** The fingers close: from here on it is one lump, and it wants to stay where it is. */
  pull(f) {
    const g = this.g, b = this.batch, D = this.dig, i = b.lumps.length, mass = heft(this.held, g.bowl.left), all = mass >= g.bowl.left - 0.01, m = mound(mass); const flat = Math.max(0, 0.16 * smooth(90, 340, mass)); const l = { mass, seed: ((b.seed % 1000) * 31 + (this.count = (this.count || 0) + 1) * 17 + 3) % 40000, axis: this.R() * 6.283, squash: 0.02, flat, rough: lerp(1, 0.25, b.over) * this.R.range(1.35, 1.8) }; // rough: how it came away; every one differently
    l.pieces = deal(b, mass, i); D.took = mass; this.all = all; const got = D.scoop(mass, all); this.lump = l; const s = g.food.hold({ ...l, chunks: chunksOf(b, l) }); this.size = s; const top = D.y0 - this.deep * 0.55, w = g.bowl.world(D.x, Math.max(got.y - 0.2, top - s.h), D.z); this.P0 = w; this.pos = w.slice(); this.vel = [0, 0, 0]; this.k = 0; this.state = 'pull'; this.f0 = this.target(f); this.Lmax = 4.2 + 0.72 * D.R; this.tornFor = 0; this.tilt = new Spring([0, 0], 2.1, 0.22); this.yaw = new Spring(0, 1.4, 0.5); this.pv = [0, 0, 0]; this.free = 0; this.pulling = 0; this.bowlHolds(l); this.pose();
  }
  /** While a lump is in the hand its chocolate is not in the bowl. */
  bowlHolds(l) { const b = this.batch; this.g.bowl.batch = l ? Object.assign(Object.create(b), { lumps: [...b.lumps, l] }) : b; }
  tear() {
    const g = this.g, l = this.lump; this.state = 'carry'; this.tornFor = 0; this.free = 0; this.deepIn = true; g.audio.dough.tear(clamp(Math.cbrt(l.mass / 340), 0.25, 1), clamp(this.scr(this.pos)[0] / g.w * 2 - 1, -1, 1)); g.buzz(12); this.batch.left = g.bowl.left; const u = v3.norm(v3.sub(this.pos, this.P0)); this.vel = v3.add(this.vel, v3.mul(u, 34)); this.vel[1] += 22; this.tilt.v = [this.R.range(-2.5, 2.5), this.R.range(-3, 3)]; this.nudge = 1;
    const mid = v3.lerp(this.P0, this.pos, 0.5); this.scatter(mid, 4 + Math.round(l.mass / 30), 14);
  }
  scr(p) { return this.g.r.project(p, this.g.w, this.g.h); }
  scatter(p, n, v, r = 0.3) { const F = this.g.food, q = F.local(p), R = this.R; q[1] += FOOD_Y; for (let i = 0; i < n; i++) { const a = R() * 6.283, k = R(); this.crumbs.spawn({ p: [q[0] + Math.cos(a) * r, q[1] + 0.1 + R() * 0.3, q[2] + Math.sin(a) * r], v: [Math.cos(a) * v * (0.4 + k), v * (0.5 + R()), Math.sin(a) * v * (0.4 + k)], s: 0.05 + 0.15 * k * k }); } }
  /** A lump taken up again. */
  pick(e, f) {
    const g = this.g, b = this.batch, F = g.food, i = F.lumps.indexOf(e), l = b.lumps[i]; b.lumps.splice(i, 1); F.unput(i); this.paper.lift(l); F._f = F._w = 99; this.lump = l; this.size = F.hold({ ...l, chunks: chunksOf(b, l) }); this.pos = F.world(l.x, 0, l.z); this.vel = [0, 26, 0]; this.pv = [0, 0, 0]; const t = this.target(f); this.off = v3.sub(this.pos, t); this.off[1] = -HOVER; this.state = 'carry'; this.free = 1; this.deepIn = false; this.tornFor = 9; this.tilt = new Spring([0, 0], 2.1, 0.22); this.tilt.v = [this.R.range(-1, 1), this.R.range(-1.5, 1.5)]; this.yaw = new Spring(0, 1.4, 0.5); this.ready = b.lumps.length > 0; g.audio.dough.pick(clamp(l.mass / 120, 0.2, 1)); g.buzz(6); this.scatter(this.pos, 3, 10, this.size.r); this.pose();
  }

  // ---------------------------------------------------------------- letting go
  drop(f) {
    const g = this.g, l = this.lump, F = g.food, vh = [clamp(this.vel[0], -90, 90), 0, clamp(this.vel[2], -90, 90)], p = this.pos.slice(), T = this.target(f), sent = this.over(p) && !this.over(T), late = sent ? 1 : this.over(T) ? 0 : 0.7 * smooth(0.5, 0.2, this.free), aim = [lerp(p[0] + vh[0] * 0.045, T[0], late), 0, lerp(p[2] + vh[2] * 0.045, T[2], late)]; // a quick hand is ahead of its lump: it lands nearer to the hand
    this.state = 'none'; this.lump = null; const s = this.size, J = this.fall = { l, p, v: [vh[0] * 0.5, Math.min(this.vel[1], 0), vh[2] * 0.5], s, t: 0, sy: null, q0: this.tilt.x.slice(), yaw: this.yaw.x, speed: Math.hypot(vh[0], vh[2]) };
    if (this.over(aim) && !(p[2] < -4 && !this.over(p))) { J.into = 'bowl'; const c = g.bowl.local(aim), r = Math.hypot(c[0], c[2]), k = r > 6 ? 6 / r : 1; J.bx = c[0] * k; J.bz = c[2] * k; const w = g.bowl.world(J.bx, g.bowl.at(J.bx, J.bz) - 0.4, J.bz); J.to = w; return; }
    const q = F.local(aim), m = s.r * 1.02 + 0.25, X = Math.max(0.5, 18 - m), Z = Math.max(0.5, 13.5 - m), x = clamp(q[0], -X, X), z = clamp(q[2], -Z, Z); J.x = x; J.z = z; J.miss = Math.hypot(q[0] - x, q[2] - z);
    // on top of another one: they become one tall one
    let on = null, bd = 1e9; F.lumps.forEach((e, i) => { const d = Math.hypot(e.x - x, e.z - z), r = d / (e.r + s.r); if (r < 0.52 && d < bd) { bd = d; on = i; } }); if (on != null) { J.on = this.batch.lumps[on]; const e = F.lumps[on]; J.x = lerp(e.x, x, 0.25); J.z = lerp(e.z, z, 0.25); J.top = e.h * 0.62; }
    J.to = F.world(J.x, J.top || 0, J.z); if (J.miss > 1.2) { J.hop = clamp(0.24 + J.miss * 0.016, 0.24, 0.55); J.from = p; }
    if (sent) { J.hop = clamp(0.20 + v3.dist(p, J.to) * 0.007, 0.26, 0.46); J.from = p; J.arc = Math.max(3, 13 - (p[1] + J.to[1]) / 2); } // still in the bowl when the hand let go: it flies out over the rim
  }
  /** One step of the lump that has been let go. */
  falling(dt) {
    const J = this.fall, g = this.g, F = g.food; if (!J) return; J.t += dt; const q0 = J.q0;
    if (!J.landed) {
      if (J.hop) { const k = clamp(J.t / J.hop, 0, 1), up = Math.sin(k * Math.PI) * (J.arc || 1.6 + J.miss * 0.10); J.p = v3.add(v3.lerp(J.from, J.to, k), [0, up, 0]); const ax = v3.norm([J.to[2] - J.from[2], 0, J.from[0] - J.to[0]]), a = Math.sin(k * Math.PI) * (J.arc ? -0.4 : -1.0); F.holdAt(this.matrix(J.p, quat.axis(ax, a), J.s.h * 0.5)); if (k >= 1) { J.v = [0, -110, 0]; this.land(); } return; }
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n && !J.landed; i++) { J.v[1] -= 981 * h; const left = Math.max(0.004, (J.p[1] - J.to[1]) / Math.max(20, -J.v[1])); const k = clamp(h / left, 0, 1); J.p = [lerp(J.p[0], J.to[0], k), J.p[1] + J.v[1] * h, lerp(J.p[2], J.to[2], k)]; if (J.p[1] <= J.to[1]) { J.p = J.to.slice(); this.land(); } }
      if (!J.landed) { const a = Math.exp(-J.t * 14); F.holdAt(this.matrix(J.p, this.swing(q0, J.yaw * a, a), J.s.h)); } return;
    }
    // squashed flat and then a little way back: dough has almost no spring in it
    J.sy.step(dt); const y = clamp(J.sy.x, 0.5, 1.5), w = 1 / Math.sqrt(y); F.holdAt(m4.trs(J.p, quat.axis([0, 1, 0], J.yaw * Math.exp(-J.t2 * 18)), [w, y, w])); J.t2 += dt; if (J.into && J.t2 > 0.08) return this.finish(); if (J.t2 > 0.42) this.finish();
  }
  land() {
    const J = this.fall, g = this.g, F = g.food, sp = -J.v[1], l = J.l, hit = clamp((sp + J.speed * 0.6 - 60) / 220, 0, 1), x = clamp(this.scr(J.p)[0] / g.w * 2 - 1, -1, 1); J.landed = true; J.t2 = 0; J.hit = hit; g.audio.dough.drop({ mass: l.mass, height: sp * sp / 1962 }, x); g.buzz(10);
    if (J.into) { J.sy = new Spring(0.9, 5, 0.6); J.sy.target = 0.7; J.sy.v = -4; this.nudge = 0.8; g.audio.bowl.knock(0.2); return; }
    let mass = l.mass; if (J.on) { const i = this.batch.lumps.indexOf(J.on), o = J.on; if (i >= 0) { this.batch.lumps.splice(i, 1); F.unput(i); this.paper.lift(o); const big = l.mass > o.mass ? l : o; l.mass = mass = l.mass + o.mass; l.seed = big.seed; const A = o.pieces.map(([k, a, b, c, r]) => [k, a * 1.08, b * 1.08, c * 0.62, r]), B = l.pieces.map(([k, a, b, c, r]) => [k, a, b, 0.45 + 0.55 * c, r]); l.pieces = [...A, ...B]; l.flat = -0.10; } }
    const give = 0.24 * hit + 0.02; l.flat = clamp(Math.max(l.flat || 0, l.flat < 0 ? l.flat + give * 0.5 : 0.16 * smooth(90, 340, mass)) + (l.flat < 0 ? 0 : give), -0.12, 0.34); l.axis = J.speed > 12 ? Math.atan2(J.v[2], J.v[0]) : l.axis ?? 0; l.squash = clamp(0.03 + J.speed * 0.0016 + 0.05 * this.R(), 0, 0.22); l.x = J.x; l.z = J.z;
    J.s = F.hold({ ...l, chunks: chunksOf(this.batch, l) }); J.p = F.world(J.x, 0, J.z); J.sy = new Spring(1, 4.2, 0.42); J.sy.x = clamp(Math.pow(1 + give, 2) * (J.on ? 1.3 : 1.04), 0.9, 1.45); J.sy.target = 1; J.sy.v = -(3 + sp * 0.055); this.paper.land(l, 0.4 + hit); this.scatter(v3.add(J.p, [0, 0.1, 0]), Math.round(2 + hit * 9 + mass / 60), 16 + 45 * hit, J.s.r * 0.95); this.crumbs.kick([J.x, FOOD_Y, J.z], J.s.r + 3, [0, 18 + 60 * hit, 0]);
  }
  /** Whatever is still in the air is on the paper now, and in the batch. */
  finish() {
    const J = this.fall; if (!J) return; const g = this.g, F = g.food, b = this.batch; if (!J.landed) { J.p = J.to.slice(); J.v = [0, -90, 0]; this.land(); } this.fall = null; F.letGo();
    if (J.into) { this.toBowl(J.l, J.bx, J.bz); return; }
    const l = J.l; l.squash = Math.min(l.squash, 0.22); const e = { x: l.x, z: l.z, mass: l.mass, seed: l.seed, axis: l.axis, squash: l.squash, flat: l.flat, rough: l.rough, pieces: l.pieces }; for (const s of this.paper.list) if (s.lump === l) s.lump = e; b.lumps.push(e); F.lens(e.x, e.z, clamp(J.s.r * 3.6, 14, 22)); F.add({ ...e, chunks: chunksOf(b, e) }); F._f = F._w = 99; b.left = g.bowl.left; this.bowlHolds(null); this.ready = true; if (b.lumps.length === 1) g.tell('One lump on the tray. Make as many as you like, then touch the tray’s rim.');
  }
  toBowl(l, x = 0, z = 0) { this.bowlHolds(null); this.dig.base = this.dig.after = null; this.settleBack = null; this.dig.heap(x, z, l.mass); this.batch.left = this.g.bowl.left; }

  // ---------------------------------------------------------------- the lump in the hand
  matrix(p, q, pivot) { return m4.mul(m4.trs([p[0], p[1] + pivot, p[2]], q), m4.trs([0, -pivot, 0])); }
  swing(x, yaw, k = 1) { return quat.mul(quat.mul(quat.axis([1, 0, 0], clamp(x[1], -0.45, 0.45) * k), quat.axis([0, 0, 1], clamp(-x[0], -0.45, 0.45) * k)), quat.axis([0, 1, 0], yaw)); }
  pose() { this.g.food.holdAt(this.matrix(this.pos, this.swing(this.tilt.x, this.yaw.x), this.size.h * 1.15)); }
  carry(dt, f) {
    const g = this.g, D = this.dig, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; let T = this.target(f);
    if (this.off) { this.off = v3.mul(this.off, Math.pow(0.004, dt)); T = v3.add(T, this.off); }
    if (this.state === 'pull') { // it comes with the finger, less and less, until it comes all at once
      const go = smooth(0, 7, v3.dist(T, this.f0)), want = v3.mul(v3.sub(T, this.P0), Math.max(go, clamp(f.travel / (g.h * 0.45), 0, 1))), x = v3.len(want), stay = this.Lmax * (1 - Math.exp(-x / (this.Lmax * 0.8))); T = v3.mad(this.P0, want, x > 1e-3 ? stay / x : 0);
    }
    else if (this.deepIn && !this.over(T)) T[1] = Math.max(T[1], 12.5); // up first, then out
    const w = (this.state === 'pull' ? 7.5 : lerp(3.2, 6.5, smooth(0, 0.35, this.free))) * 6.283 * lerp(1, 0.72, smooth(60, 300, this.lump.mass)); const v0 = this.vel.slice();
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { this.vel[c] += (w * w * (T[c] - this.pos[c]) - 2 * 0.82 * w * this.vel[c]) * h; this.pos[c] += this.vel[c] * h; }
    const b = g.bowl.pos, ex = this.pos[0] - b[0], ez = this.pos[2] - b[2], e = Math.hypot(ex, ez), r = this.size.r; if (this.state === 'pull' || this.deepIn) { const far = 10.2 - r * 0.75; if (this.pos[1] > 9.4) this.deepIn = false; else if (e > far) { const q = far / e; this.pos[0] = b[0] + ex * q; this.pos[2] = b[2] + ez * q; } } else this.pos[1] = Math.max(this.pos[1], lerp(9.4, 0, smooth(11 + r * 0.3, 11 + r, e))); this.free += dt; // the rim is in the way
    const acc = v3.mul(v3.sub(this.vel, v0), 1 / Math.max(dt, 1e-3)), a = this.tilt, kk = this.state === 'pull' ? 0.15 : 1; a.v[0] += clamp(acc[0], -2500, 2500) * 0.0055 * dt * 12 * kk; a.v[1] += clamp(acc[2], -2500, 2500) * 0.0055 * dt * 12 * kk; a.step(dt); this.yaw.target = clamp(this.vel[0] * 0.010, -0.4, 0.4); this.yaw.step(dt); this.pose();
  }
  /** Draw the neck between the hollow and the lump, whole or parted. */
  stretch(dt) {
    const D = this.dig, g = this.g, s = this.size; if (!this.lump && !this.fall) return this.neck.hide(); const A = this.P0; if (!A || !s) return; const base = g.bowl.world(D.x, Math.max(D.y1, 0) - 0.4, D.z), m = this.fall ? this.fall.p : this.pos, B = [m[0] + this.tilt.x[0] * 0.6, m[1] + Math.min(0.5, s.h * 0.15), m[2] + this.tilt.x[1] * 0.6], L = v3.dist(this.pos, A), k = clamp(L / this.Lmax, 0, 1), R = D.R, sd = (this.lump || this.fall.l).seed % 40;
    if (this.state === 'pull') { const waist = R * lerp(0.60, 0.15, Math.pow(k, 1.4)); this.neck.set(base, B, [0, -0.25 * k, 0.1 * k], [(this.all ? 1.6 : R * lerp(0.60, 0.42, k)), waist, s.r * lerp(0.74, 0.62, k), sd], [1, 1, 0, 0.6 + L * 0.16]); return; }
    const t = this.tornFor, a = Math.exp(-t * 9), e = Math.exp(-t * 13); if (t > 0.42 || this.fall && this.fall.landed) return this.neck.hide(); const hi = 0.36 * this.Lmax * e + 0.3; const len = Math.max(v3.dist(base, B), 0.1); this.neck.set(base, B, [0, 0, 0], [0.01, R * (0.17 + 0.10 * (1 - a)), s.r * 0.66 * (0.55 + 0.45 * e), sd], [0.02, clamp(2 * hi / len, 0.02, 1), 1, 0.6 + this.Lmax * 0.16]);
  }

  update(dt, active) {
    const g = this.g, f = g.finger; this.paper.update(dt); if (this.crumbs.awake || this.crumbs.dirty) this.crumbs.update(dt); const inside = g.food.oven.inside; for (const i of this.crumbs.items) { i.model = g.food.model; i.visible = !inside && !g.food.log.length && g.food.item.visible; }
    if (!active) return; const D = this.dig, b = this.batch;
    if (this.sweep < 1) { const s0 = this.sweep; this.sweep = s0 >= 0.999 ? 1 : Math.min(1, s0 + dt / 0.95); slide(g, this.from0, BOWL_NEAR, this.sweep); if (this.sweep >= 1) { g.audio.bowl.knock(0.55); this.nudge = 1; } }
    else if (this.nudge > 0.01 || this.lean) { this.nudge *= Math.pow(0.0004, dt); const u = this.state === 'pull' ? v3.mul(v3.norm(v3.sub(this.pos, this.P0)), 0.16 * clamp(v3.dist(this.pos, this.P0) / this.Lmax, 0, 1)) : [0, 0, 0]; const w = Math.sin(g.t * 52) * this.nudge * 0.05; this.lean = u[0] || u[2] ? 1 : 0; g.bowl.place([BOWL_NEAR[0] + u[0] + w, BOWL_NEAR[1], BOWL_NEAR[2] + u[2] + w * 0.5]); if (this.nudge <= 0.01) this.nudge = 0; }
    if (this.state === 'press') { this.held += dt; const m = heft(this.held, g.bowl.left), M = mound(m), full = D.y0 - wall(Math.hypot(D.x, D.z)); this.Rnow = Math.cbrt(m / 1.16 * 0.66) * 1.12; const goal = Math.min(0.55 + M.h * 0.62, full * 0.80 + 0.2); const d0 = this.deep; this.deep += (goal - this.deep) * damp(0.055, dt); D.show(this.deep, this.Rnow, 0); g.audio.dough.press(clamp(0.25 + (this.deep - d0) / Math.max(dt, 1e-3) * 0.12, 0, 1), f.nx); }
    if (this.settleBack) { const q = this.settleBack; q.t += dt; const e = 0.34 + 0.66 * Math.exp(-q.t * 7); D.show(q.d * e, q.R, 0); if (q.t > 0.6) this.settleBack = null; }
    if (this.state === 'pull' || this.state === 'carry') {
      const was = this.state; this.carry(dt, f); if (was === 'pull') { const L = v3.dist(this.pos, this.P0), k = L / this.Lmax; this.lean = 1; this.k = Math.max(this.k, smooth(0.02, 0.55, k)); D.show(this.deep * (1 - this.k), D.R, this.k, 0.9 * k * smooth(0.3, 0.9, k)); g.audio.dough.stretch(clamp(k, 0, 1), f.nx); if (k > 0.86 && (this.pulling += dt) > 0.05) { this.tear(); D.show(0, D.R, 1, 1.7); } }
      const p = g.food.local(this.pos), h = Math.max(0, this.pos[1] - PAPER); g.food.tray.paper.uniforms.uHover = [p[0], p[2], this.size.r, h + 0.05]; }
    else g.food.tray.paper.uniforms.uHover = this.fall && !this.fall.landed && !this.fall.into ? [...(q => [q[0], q[2]])(g.food.local(this.fall.p)), this.fall.s.r, Math.max(0.05, this.fall.p[1] - PAPER)] : [0, 0, 0, 0];
    if (this.tornFor < 0.5 && this.state !== 'pull') { const t0 = this.tornFor; this.tornFor += dt; if (D.after && t0 < 0.45) D.show(0, D.R, 1, 1.7 * Math.exp(-this.tornFor * 9) * Math.cos(this.tornFor * 22)); if (this.tornFor >= 0.5) { D.after = null; } }
    if (this.P0 && (this.lump || this.fall || this.tornFor < 0.5) && (this.state === 'pull' || this.tornFor < 0.6)) this.stretch(dt); else this.neck.hide(); this.falling(dt);
    if (this.shove) { const s = this.shove; if (this.state === 'rim') { s.target = [clamp((f.x - f.x0) * 0.02, -0.6, 0.6), clamp((f.y - f.y0) * 0.02, -0.5, 0.5)]; } else s.target = [0, 0]; s.step(dt); const v = Math.hypot(...s.v); if (v > 0.4) g.audio.dough.slide(v, f.nx); g.food.place([TRAY[0] + s.x[0], TRAY[1], TRAY[2] + s.x[1]]); if (this.state !== 'rim' && v < 0.02 && Math.hypot(...s.x) < 0.003) { g.food.place(TRAY); this.shove = null; } }
    if (this.sag > 0 && this.state === 'none') { this.sag -= dt; D.sag(); }
  }
  idle(t) {
    if (this.fall || this.state !== 'none' || this.settleBack) { this.rest = 0; return; } const k = Math.floor((t - 4) / 5.5); if (t < 4) { this.rest = -1; return; } if (k === this.rest) return; this.rest = k; if (k > 7) return;
    const b = this.batch, i = b.lumps.findIndex(l => { const m = mound(l.mass).r + 0.9; return !l.sat && (Math.abs(l.x) > 18 - m || Math.abs(l.z) > 13.5 - m); }); // one that was set down on the edge thinks better of it
    if (i >= 0) { const l = b.lumps[i], F = this.g.food, e = mound(l.mass).r + 1.4; b.lumps.splice(i, 1); F.unput(i); F._f = F._w = 99; this.paper.lift(l); const s = F.hold({ ...l, chunks: chunksOf(b, l) }), x = clamp(l.x, e - 18, 18 - e), z = clamp(l.z, e - 13.5, 13.5 - e), p = F.world(l.x, 0, l.z); l.sat = true; this.fall = { l, p, from: p, to: F.world(x, 0, z), x, z, v: [0, 0, 0], s, t: 0, q0: [0, 0], yaw: 0, speed: 0, miss: 0, hop: 0.34 }; F.holdAt(m4.trs(p)); this.crumbs.dirty = true; return; }
    if (this.finished && !this.shove) { // a proper tray of them: the tray itself shifts, and its near rim is sharp for a moment
      const g = this.g, S = g.cam.shot, rim = [TRAY[0], TRAY[1] + 1, TRAY[2] + 14.5]; this.shove = new Spring([0, 0], 3.2, 0.6); this.shove.v = [9, 0]; g.audio.tray.thud({ height: 0.25, mass: 0.6 }); g.cam.to({ ...S, focus: rim }, 0.9); g.in(1.9, () => { if (g.at === this && g.cam.shot.focus === rim) g.cam.to(S, 1.1); }); return; }
    if (this.dig.hurt && this.g.bowl.left > 5) this.sag = 0.5;
  }

  // ---------------------------------------------------------------- playing itself
  *bot(style) {
    const g = this.g, f = g.finger, wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }; const at = (x, z) => this.aim(x, z);
    const glide = function* (a, b, sec, bow = 0) { const t0 = g.t; for (;;) { const k = clamp((g.t - t0) / sec, 0, 1), e = k * k * (3 - 2 * k); f.fake('move', lerp(a[0], b[0], e) + Math.sin(k * 3.14) * bow, lerp(a[1], b[1], e)); yield; if (k >= 1) return; } };
    const bowl = (x = 0, z = -1) => { const s = this.dig.spot(x, z); return g.r.project(g.bowl.world(s[0], g.bowl.at(s[0], s[1]), s[1]), g.w, g.h).slice(0, 2); };
    const lump = function* (x, z, hold, sec = 0.9, spot = [0, -1], pause = 0.12) { const p = bowl(...spot); f.fake('down', ...p); yield; yield* wait(hold); const q = at(x, z); yield* glide(p, q, sec, (x > 0 ? 1 : -1) * 14); yield* wait(pause); f.fake('up', ...q); yield; };
    yield* wait(style === 'fast' ? 0.5 : 1.7);
    if (style === 'fast') { for (const [x, z, h] of [[-11, -6, 0.42], [1, -6.5, 0.5], [12, -5.5, 0.4], [-10, 6, 0.46], [2, 6, 0.4], [12, 6, 0.5]]) { yield* lump(x, z, h, 0.32, [this.R.range(-4, 4), this.R.range(-3, 3)], 0); yield* wait(0.08); } }
    else if (style === 'silly') {
      f.fake('down', ...bowl()); yield; f.fake('up', ...bowl()); yield* wait(0.5); yield* lump(-13, -9, 0.02, 0.25, [3, 0], 0); yield* wait(0.3); yield* lump(-12.4, -8.6, 0.05, 0.3, [-3, 1], 0); yield* wait(0.5); yield* lump(24, -4, 0.3, 0.5, [2, 3]); yield* wait(0.9); yield* lump(4, 2, 1.15, 1.1, [-1, -2]); yield* wait(0.7);
      const p = bowl(0, 0); f.fake('down', ...p); yield* wait(0.3); yield* glide(p, at(-4, 4), 0.7); yield* glide(at(-4, 4), p, 0.7); f.fake('up', ...p); yield* wait(0.8); for (let i = 0; i < 40; i++) { f.fake('move', g.w * this.R.range(-0.1, 1.1), g.h * this.R.range(-0.1, 1.1)); if (i % 9 === 0) f.fake(i % 2 ? 'up' : 'down', g.w * this.R(), g.h * this.R()); yield; } f.fake('up', g.w / 2, g.h / 2); yield* wait(1); if (!this.batch.lumps.length) yield* lump(0, 0, 0.4); yield* wait(0.6);
    } else {
      const S = [[-11.4, -5.6, 0.50], [0.6, -6.6, 0.56], [11.8, -5.2, 0.44], [-12.3, 6.2, 0.54], [-0.4, 5.4, 0.47], [11.2, 6.6, 0.60]], dig = [[-3.6, -2], [3.4, -2.4], [0, 2.6], [-4.4, 2.6], [4.2, 2.4], [0, 0]]; for (let i = 0; i < S.length; i++) { const [x, z, h] = S[i]; yield* lump(x, z, h, style === 'slow' ? 1.7 : 0.95, dig[i], style === 'slow' ? 0.9 : 0.15); yield* wait(style === 'slow' ? 2.6 : 0.75); }
      if (style === 'slow') { const l = this.batch.lumps[1], q = at(l.x + 1.4, l.z + 0.8); const c = g.r.project(g.food.world(l.x, 1.2, l.z), g.w, g.h); f.fake('down', c[0], c[1]); yield* wait(0.3); yield* glide(c, q, 0.8); f.fake('up', ...q); yield* wait(6); }
    }
    yield* wait(0.9);
  }
}
/** The bowl goes round the corner of the tray, never through it. */
function slide(g, a, b, k) { const e = k * k * (3 - 2 * k), far = Math.abs(a[0] - b[0]) > 12, out = b[2] > a[2], ez = far ? (out ? smooth(0, 0.62, k) : smooth(0.38, 1, k)) : e, ex = far ? (out ? smooth(0.16, 1, k) : smooth(0, 0.84, k)) : e; g.bowl.place([lerp(a[0], b[0], ex), 0.25 * Math.sin(k * 3.1416) + lerp(a[1], b[1], e), lerp(a[2], b[2], ez)]); }

// ------------------------------------------------------------------ the afternoon
const SWEEP = 0.42;                       // one hour, as a share of the light that is left (batch.day 0..1 is about two and a half hours)
const CREEP = SWEEP / 300;                // an hour in five minutes, if nobody touches it
export const chillOf = day => clamp(Math.pow(day, 1.06), 0, 1);
const EX = [[0, 0.76], [0.25, 0.90], [0.5, 1.10], [0.72, 1.62], [0.86, 2.6], [1, 4.4]];
const exOf = t => { let i = 0; while (i < EX.length - 2 && t > EX[i + 1][0]) i++; return lerp(EX[i][1], EX[i + 1][1], clamp((t - EX[i][0]) / (EX[i + 1][0] - EX[i][0]), 0, 1)); };
export class Day extends Station {
  build() { this.beckon = false; this.about = 'The afternoon. Drag to let time go by; it will not go back. Touch the rim of the tray to take it to the oven.'; this.ready = true; this.handle = () => this.g.food.world(-6, 0, 9); this.v = 0; this.sweep = 1; this.strain = new Spring(0, 3.2, 0.35); this.back = 0; }
  begin(b) { this.batch = b; this.ready = true; this.v = 0; this.mode = null; this.go = 0; this.sweep = 1; }
  enter() {
    const g = this.g, b = this.batch; g.audio.room.at('tray'); g.lamp({ color: [0, 0, 0] }); g.food.place(TRAY); this.day = b.day; this.v = 0; this.want = 0; this.mode = null; this.out = 0; this.gone = false; this.shown = b.chill; this.hints = 0; this.nextHint = 4; this.back = 0; this.strain.x = this.strain.v = this.strain.target = 0;
    g.cam.to({ at: [-47.5, 1.2, -18.8], yaw: 0.40, pitch: 0.49, dist: 62, w: 41, h: 21, focus: [-47, 1.8, -14.5], ap: 0.20, ex: exOf(this.day), rise: 0.03, tall: { at: [-48, 1.2, -17.5], yaw: 0.70, pitch: 0.88, w: 29, rise: -0.01 } }, 1.8); this.light(); this.lit = this.day; this.since = 0; g.relight([-46, 12, -14]); g.food.lens(0, 1, 26); this.from0 = g.bowl.pos.slice(); this.sweep = v3.dist(this.from0, BOWL) > 0.5 ? 0 : 1;
  }
  leave() { const g = this.g; if (this.sweep < 1) { this.sweep = 1; g.bowl.place(BOWL); } this.keep(true); Object.assign(g.r.points[1], off0); }
  settle(b) { super.settle(b); this.batch = b; this.g.bowl.place(BOWL); this.g.stations.lumps?.look?.(); }
  light() { const g = this.g, d = this.day, a = this.strain.x, u = g.setDay(d, { center: [-47, 2, -14], extent: 27 }).sun, L = g.r.lights[0], near = 1 - smooth(0, 2, this.t); if (near) L.color = soft(L.color, near); if (a) { const c = Math.cos(a), n = Math.sin(a), S = [u[0] * c + u[2] * n, u[1], u[2] * c - u[0] * n]; L.pos = S; g.room.mats.glow.uniforms.uSunDir = S; } /* pulled a little out of its place, never written down */ const s = g.cam.s.ex; if (s && this.at0) { s.x = s.target = exOf(d); s.v = 0; } if (g.cam.shot) g.cam.shot.ex = exOf(d); const k = smooth(0.30, 1, d) * (0.6 + 0.4 * this.batch.fire); g.r.points[1] = { pos: [-13, 10, -1], color: [36 * k, 12 * k, 3.2 * k], radius: 5 }; }
  /** Write the hour into the batch, and let the dough take it in: the look when it has changed enough to see, the temperature when the tray goes. */
  keep(last) { const g = this.g, b = this.batch; b.day = this.day ?? b.day; b.chill = Math.max(b.chill, chillOf(b.day)); if (Math.abs(b.chill - this.shown) > (last ? 0.001 : 0.05)) { this.shown = b.chill; g.food.relook(); } if (last) { for (const l of g.food.lumps) if (l.T == null) { l.twin.T.forEach((_, i) => { if (l.twin.h[i] > 0) l.twin.T[i] = l.twin.Ts[i] = 21 - 14 * b.chill; }); } g.food.relay(); g.stations.lumps?.look?.(); } }
  onTray(f) { const h = this.g.food.hit(f.ray(), 1.6); return h && Math.abs(h[0]) < 23.5 && Math.abs(h[1]) < 18.5; }
  rim(f) { const h = this.g.food.hit(f.ray(), 1.6); return h && (Math.abs(h[0]) > 18.3 || Math.abs(h[1]) > 13.8) && Math.abs(h[0]) < 23.5 && Math.abs(h[1]) < 18.5; }
  down(f) { if (this.gone) return; this.mode = this.rim(f) ? 'rim' : 'sun'; this.v = 0; if (this.mode === 'rim') { this.out = 0; this.lift = 0.12; this.g.food.place([TRAY[0], TRAY[1] + 0.12, TRAY[2]], 0, 0, 0.004); } }
  move(f, dx) { if (this.mode === 'sun') { if (dx > 0) this.want += dx / this.g.w * SWEEP; this.back = Math.max(0, this.back - dx / this.g.w); } } // the other way it only strains: the hour does not come back
  /** The light slips on by a few minutes, a little too far and back, so that its shadows are seen to move. Three times at most: the hour it spends is yours. */
  idle(t) {
    if (t < 0.1) this.nextHint = 4; if (t < this.nextHint || this.hints >= 3 || this.gone || this.sweep < 1) return; this.nextHint = t + 6; this.hints++; this.v = 0.07; this.strain.v += 2.0;
    if (this.hints === 2) { const g = this.g; g.food.place([TRAY[0], TRAY[1] + 0.12, TRAY[2]], 0, 0, 0.004); g.in(0.16, () => { if (g.at !== this || this.mode === 'rim' || this.gone) return; g.food.place(TRAY); g.audio.tray.thud({ height: 0.3, mass: 0.6 }); }); }
  }
  up(f) { if (this.mode === 'rim' && !this.gone) { if (f.travel < 18) this.away(); else { this.g.food.place(TRAY); this.g.audio.tray.thud({ height: 0.3, mass: 0.6 }); } } else if (this.mode === 'sun' && !this.gone && f.travel < 10 && f.held < 0.6 && this.onTray(f)) { this.out = 0; this.away(); } this.mode = null; this.back = 0; }
  away() { this.gone = true; this.t2 = 0; this.x0 = this.out; this.g.audio.tray.lift(0.6); }
  update(dt, active) {
    if (!active) return; const g = this.g, f = g.finger; this.since += dt; if (!this.at0 && this.t > 1.2) this.at0 = true; if (this.t < 0.05) this.at0 = false;
    if (this.sweep < 1) { this.sweep = Math.min(1, this.sweep + dt / 1.0); slide(g, this.from0, BOWL, this.sweep); if (this.sweep >= 1) g.audio.bowl.knock(0.35); }
    // light has weight: it takes up the drag over a tenth of a second and runs on a little after it
    let d = 0; if (this.want > 0) { d = this.want * damp(0.055, dt); this.want -= d; if (this.want < 1e-5) this.want = 0; const v = d / Math.max(dt, 1e-3); this.v = lerp(this.v, v, damp(0.05, dt)); } else if (this.v > 0) { d = this.v * dt; } if (!(this.mode === 'sun' && this.want > 0)) this.v *= Math.pow(0.5, dt / (this.mode === 'sun' ? 0.05 : 0.22)); if (this.v < 1e-4) this.v = 0;
    const s = this.strain; s.target = -0.07 * (1 - Math.exp(-this.back / 0.16)); s.f = this.back ? 9 : 3.2; s.d = this.back ? 0.9 : 0.35; s.step(dt); if (!this.back && Math.abs(s.x) < 1e-4 && Math.abs(s.v) < 1e-3) s.x = s.v = 0;
    const was = this.day; this.day = Math.min(1, this.day + d + CREEP * dt); if (this.day !== was || s.x) { this.light(); this.keep(false); } if (this.since > 0.6 && (Math.abs(this.day - this.lit) > 0.07 || this.v === 0 && !this.want && Math.abs(this.day - this.lit) > 0.02)) { this.lit = this.day; this.since = 0; g.relight([-46, 12, -14]); }
    if (this.mode === 'rim' && !this.gone) { const o0 = this.out; this.out = clamp((f.x - f.x0) * g.cam.cmPerPx, 0, 12); const v = Math.abs(this.out - o0) / Math.max(dt, 1e-3); if (v > 0.5) g.audio.dough.slide(v, f.nx); g.food.place([TRAY[0] + this.out, TRAY[1] + 0.12 + 0.12 * this.out, TRAY[2] + 0.1 * this.out], 0, 0, 0.004); if (this.out > 6) this.away(); }
    if (this.gone) { this.t2 += dt; const k = this.t2 / 0.62, e = k * k; g.food.place([TRAY[0] + this.x0 + 46 * e, TRAY[1] + 0.12 + 0.12 * this.x0 + 9 * smooth(0, 1, k), TRAY[2] + 0.1 * this.x0 + 14 * e], -0.10 * e, 0, -0.05 * Math.sin(Math.min(1, k) * 3.14)); if (k >= 1 && g.at === this) g.go(this.next); }
  }
  *bot(style) {
    const g = this.g, f = g.finger, wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }; const drag = function* (x0, x1, y, sec) { const t0 = g.t; f.fake('down', x0 * g.w, y * g.h); yield; for (;;) { const k = clamp((g.t - t0) / sec, 0, 1); f.fake('move', lerp(x0, x1, k * k * (3 - 2 * k)) * g.w, y * g.h); yield; if (k >= 1) break; } f.fake('up', x1 * g.w, y * g.h); yield; };
    yield* wait(style === 'fast' ? 0.3 : 2.4); if (style === 'fast') return; if (style === 'silly') { for (let i = 0; i < 5; i++) { yield* drag(0.05, 1.05, 0.5, 0.18); yield* drag(0.95, -0.1, 0.45, 0.15); } yield* wait(1.2); return; }
    const n = style === 'slow' ? 3 : 1; for (let i = 0; i < n; i++) { yield* drag(0.12, 0.9, 0.55, style === 'slow' ? 3.2 : 2.4); yield* wait(0.9); } yield* wait(1);
  }
}
