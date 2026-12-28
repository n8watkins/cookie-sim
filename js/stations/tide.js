// tide.js: butter into brown sugar, one egg, and the whisk. One long drag, one knock, then circles, until the sugar stops grating.
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo, Mesh, tube, lathe, curveProfile } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, damp, noise1, Spring, rng } from '../core/mathx.js';
import { BOWL } from '../world/layout.js';
import { PAN_OFF, chestnut } from '../world/pan.js';
import { lookOf, wall, FULL_W, BOWL_IN } from '../world/bowl.js';
import { STEEL } from '../world/stuff.js';
import { Bits, crumbGeo } from '../world/bits.js';
import { Wet, stuffOf } from '../sim/wet.js';

const RIM = { r: 10.74, y: 9.27 }, W = (x, y, z) => [BOWL[0] + x, y, BOWL[2] + z], FULL = 82, YOLK = 1.52, SPOT = [0.7, 1.3]; // SPOT: where the egg lands, bowl cm
const SHOT = {
  pour: { at: W(1.2, 4.6, 0.2), yaw: 0.02, pitch: 0.86, dist: 44, w: 21, h: 15.5, focus: W(0.6, 4.2, 2.6), ap: 0.30, ex: 0.58, rise: 0.02 },
  egg: { at: W(5.6, 6.9, 0.4), yaw: -0.16, pitch: 0.66, dist: 40, w: 20, h: 14, focus: W(7.6, 9.4, 1.0), ap: 0.34, ex: 0.58, rise: 0.0 },
  land: { at: W(1.4, 4.6, 0.8), yaw: 0.10, pitch: 0.80, dist: 36, w: 15, h: 10.5, focus: W(SPOT[0], 4.6, SPOT[1] + 1.2), ap: 0.34, ex: 0.58, rise: 0.0 },
  whisk: { at: W(0.4, 3.4, 0.7), yaw: 0.0, pitch: 0.90, dist: 42, w: 19.5, h: 13.6, focus: W(0, 3.3, 0.6), ap: 0.26, ex: 0.58, rise: 0.02 },
  next: { at: W(4.6, 3.4, 0.7), yaw: 0.0, pitch: 0.90, dist: 46, w: 31, h: 17, focus: W(0, 3.3, 0.6), ap: 0.26, ex: 0.58, rise: 0.02 },
};

// ------------------------------------------------------------------ surfaces
const POURED = `
uniform sampler2D uRefr; uniform vec3 uTintC; uniform vec4 uKind; // uKind: glow, milkiness, 0, 0
void surface(inout Surf s,in V v){ // a falling sheet of something clear: what is behind it, bent and tinted by how thick it is here
  vec3 V=normalize(F_cam.xyz-v.P); float nv=max(abs(dot(v.N,V)),0.16); float th=v.aux.x/nv*0.8; vec2 px=gl_FragCoord.xy*F_res.zw; vec3 vn=mat3(F_view)*v.N; vec3 beh=textureLod(uRefr,clamp(px-vn.xy*vec2(0.055,0.08),0.002,0.998),0.6).rgb; vec3 k=exp(-uTintC*(th*2.6+0.05));
  vec3 L=F_lPos[0].xyz; float back=pow(clamp(dot(-V,L)*0.5+0.5,0.0,1.0),2.0); float gob=windowGobo(v.P,L); vec3 glow=F_lCol[0].rgb*gob*exp(-uTintC*(th*2.0+0.22))*(0.10+0.30*back)*uKind.x; vec3 amb=shIrr(-V)*exp(-uTintC*(th*1.2+0.1));
  vec3 R=reflect(-V,v.N); float f=0.035+0.965*pow(1.0-abs(dot(v.N,V)),5.0); f=min(f,0.6); vec3 H=normalize(L+V); float sp=pow(clamp(dot(v.N,H),0.0,1.0),420.0)*30.0; s.albedo=vec3(0); s.spec=0.0; s.rough=1.0;
  s.emit=beh*k*(1.0-f)*(1.0-uKind.y)+glow+amb*uKind.y*0.9+envSpec(v.P,R,0.05)*f+F_lCol[0].rgb*sp*gob*0.05; float a=smoothstep(0.0,0.02,v.aux.x)*v.aux.y; s.emit*=a; s.alpha=a; }`;
const SHELL = `
uniform vec4 uHit; uniform float uSide; // uHit: where it was struck (object space), how far it has cracked. uSide: which half
void surface(inout Surf s,in V v){ vec3 p=v.O; vec4 a=N3(p*0.10+0.3),b=N3(p*0.42+0.1),c=N3(p*1.9+0.6); if(v.aux.x<0.5){ // outside: matte, pored, a few freckles
    vec3 col=mix(vec3(0.50,0.275,0.160),vec3(0.38,0.180,0.096),smoothstep(0.30,0.75,a.r+0.25*(b.r-0.5))); float fr=smoothstep(0.24,0.15,N3(p*0.55+0.5).b+0.05*(c.r-0.5))*smoothstep(0.38,0.6,a.g+0.03*p.x); col=mix(col,vec3(0.17,0.065,0.030),fr*0.75); float pore=smoothstep(0.26,0.12,N3(p*2.0+0.2).b); col*=1.0-0.22*pore; col*=0.93+0.14*c.g; col=mix(col,vec3(0.66,0.47,0.34),0.16*smoothstep(0.55,0.8,N3(p*0.8+0.9).r)); s.albedo=col; s.rough=0.50+0.10*(c.r-0.5); s.spec=0.42; s.sss=vec3(0.30,0.22,0.17); s.thin=0.07; s.thinCol=vec3(1.0,0.34,0.11);
    vec2 e=vec2(0.03,0.0); vec3 g=vec3(N3((p+e.xyy)*2.0+0.2).b,N3((p+e.yxy)*2.0+0.2).b,N3((p+e.yyx)*2.0+0.2).b)-N3(p*2.0+0.2).b; s.N=normalize(v.N+mat3(uModel)*g*0.55); s.Nd=v.N;
    if(uHit.w>0.0){ vec3 q=p-uHit.xyz; float d=length(q); vec3 n=N3(p*0.55+0.4).rgb-0.5,n2=N3(p*1.7+0.2).rgb-0.5; float w=0.022; float seam=abs(p.y-0.25*n.x-0.10*n2.x-0.35*0.0); float ln=smoothstep(w,w*0.25,seam)*smoothstep(uHit.w*4.6,uHit.w*4.6-0.5,d); float an=atan(q.z,q.y+0.4*n.y); float ray=abs(sin(an*2.5+n.z*5.0))*d; float rr=smoothstep(w*2.2,w*0.4,ray+0.10*n2.y*d)*smoothstep(uHit.w*1.25,uHit.w*0.8,d); float dent=smoothstep(0.42,0.10,d+0.25*n.y)*uHit.w; float cr=max(ln,rr); s.albedo=mix(s.albedo,vec3(0.05,0.022,0.012),cr*0.92); s.albedo=mix(s.albedo,vec3(0.62,0.50,0.40),dent*0.35*(1.0-cr)); s.thin*=1.0-cr; s.N=normalize(s.N+mat3(uModel)*(n2*0.7)*dent); s.rough=mix(s.rough,0.25,cr*0.5); } }
  else { s.albedo=mix(vec3(0.80,0.73,0.64),vec3(0.70,0.52,0.38),0.3*a.r); s.rough=0.16+0.2*b.r; s.coat=0.8; s.coatRough=0.08; s.sss=vec3(0.4,0.25,0.15); s.thin=0.4; s.thinCol=vec3(1.0,0.40,0.15); } }`;
const YOLKM = `
uniform float uPop;
void surface(inout Surf s,in V v){ vec3 p=v.O; vec4 a=N3(p*0.22+0.4),b=N3(p*1.1+0.2); vec3 V=normalize(F_cam.xyz-v.P); float nv=clamp(dot(v.N,V),0.0,1.0); vec3 deep=vec3(0.70,0.150,0.003),lit=vec3(0.88,0.300,0.010); s.albedo=mix(deep,lit,smoothstep(0.15,0.9,nv)*0.65+0.30*(a.r-0.4)); s.rough=0.10+0.05*b.g; s.spec=0.38; s.sss=vec3(0.62,0.40,0.10); s.thin=0.10; s.thinCol=vec3(1.0,0.36,0.015); float ves=smoothstep(0.02,0.0,abs(N3(p*0.33+0.7).r-0.5)); s.albedo*=1.0-0.07*ves;
  s.N=normalize(v.N+(vec3(a.r,a.g,b.r)-0.45)*0.035); s.Nd=v.N; s.coat=0.25; s.coatRough=0.045; s.coatN=s.N; float spot=smoothstep(0.17,0.10,length(p.xz-vec2(0.42,-0.30)))*step(0.0,p.y); s.albedo=mix(s.albedo,vec3(0.93,0.55,0.16),spot*0.35); float und=smoothstep(0.15,-0.55,v.N.y); s.coat*=1.0-und; s.spec*=1.0-und; s.thin*=1.0-und; s.sss*=1.0-0.8*und; s.albedo*=mix(vec3(1.0),vec3(0.55,0.38,0.3),und); }`;

// ------------------------------------------------------------------ something clear, falling
/** A stream rebuilt every frame from what left the lip a moment ago, so when the flow stops its tail falls away by itself. */
class Stream {
  constructor(st, name, tint, kind, order) {
    this.n = 30; this.m = 14; this.mat = new Material(name, POURED, { blend: 'premul', refract: true, noEnv: true, uniforms: { uTintC: tint, uKind: kind } }); this.mesh = new Mesh(); this.v = new Float32Array((this.n + 1) * (this.m + 1) * 12); const I = []; for (let j = 0; j < this.n; j++) for (let i = 0; i < this.m; i++) { const a = j * (this.m + 1) + i, b = a + 1, c = a + this.m + 2, d = a + this.m + 1; I.push(a, d, c, a, c, b); } this.idx = new Uint16Array(I);
    this.mesh.upload(this.v, this.idx, true); this.item = st.add(new Item(this.mesh, this.mat, { name, visible: false, order })); this.log = []; this.t = 0; this.wob = 0; this.G = 620;
  }
  clear() { this.log = []; this.item.visible = false; }
  /** One frame: from: world point it leaves, v: its speed there, q: ml per second, wide: cm across at the lip, y: height it lands on. Returns ml per second landing now, and where. */
  step(dt, from, v, q, wide, landY) {
    this.t += dt; this.log.unshift({ t: this.t, p: from.slice(), v: v.slice(), q, w: wide }); while (this.log.length > 2 && this.t - this.log[this.log.length - 1].t > 0.75) this.log.pop(); const L = this.log, G = this.G;
    let last = 0, hit = null; const at = age => { const T = this.t - age; let i = 0; while (i < L.length - 2 && L[i + 1].t > T) i++; const a = L[i], b = L[Math.min(i + 1, L.length - 1)], k = clamp((a.t - T) / Math.max(a.t - b.t, 1e-4)); const mix = (x, y) => lerp(x, y, k); return { p: [0, 1, 2].map(j => mix(a.p[j], b.p[j]) + mix(a.v[j], b.v[j]) * age - (j === 1 ? G * age * age / 2 : 0)), q: mix(a.q, b.q), w: mix(a.w, b.w), vy: Math.abs(mix(a.v[1], b.v[1])) + G * age, vx: Math.abs(mix(a.v[0], b.v[0])), born: T, old: age > this.t - L[L.length - 1].t }; };
    let T = 0.02; while (T < 0.7 && at(T).p[1] > landY) T += 0.004; const end = at(T); hit = end.p; last = end.old ? 0 : end.q; let any = false; const V = this.v, n = this.n, m = this.m;
    for (let j = 0; j <= n; j++) { const age = T * Math.pow(j / n, 0.8), s = at(age), u = j / n, sp = Math.hypot(s.vy, s.vx) + 6, area = s.old ? 0 : s.q / sp, round = Math.sqrt(area / Math.PI) * 2, w0 = Math.max(round, s.w * (s.q > 0 ? 1 : 0)), pinch = Math.pow(smooth(0, 1.05, u), 0.8), pulse = 1 + 0.16 * noise1(s.born * 17, 4) + 0.08 * noise1(s.born * 41, 5); let w = lerp(w0, round * 1.25, pinch) * pulse, th = area > 1e-6 ? area * 1.27 / Math.max(w, 1e-3) : 0; if (u > 0.93) { const f = (u - 0.93) / 0.07; w *= 1 + 0.8 * f * f; th *= 1 + 0.5 * f; } if (area > 1e-5) any = true;
      const tw = (noise1(s.born * 2.1, 6) * 1.5 + 0.5) * u * 2.2 + 0.25 * noise1(s.born * 5, 8), c = Math.cos(tw), si = Math.sin(tw), dir = v3.norm([s.vx * Math.sign(L[0].v[0] || -1), -s.vy, 0.0]); let side = [0, 0, 1]; const nr = v3.norm(v3.cross(side, dir)), A = v3.add(v3.mul(side, c), v3.mul(nr, si)), B = v3.cross(dir, A);
      for (let i = 0; i <= m; i++) { const a = i / m * 6.28318, ca = Math.cos(a), sa = Math.sin(a), bead = 0.62 + 0.75 * Math.pow(Math.abs(ca), 3) * (1 - pinch) + 0.38 * pinch, hx = ca * w / 2, hy = sa * th / 2 * bead; const p = v3.add(s.p, v3.add(v3.mul(A, hx), v3.mul(B, hy))), nn = v3.norm(v3.add(v3.mul(A, ca / Math.max(w, 0.02)), v3.mul(B, sa / Math.max(th * bead, 0.02)))); const o = (j * (m + 1) + i) * 12; V[o] = p[0]; V[o + 1] = p[1]; V[o + 2] = p[2]; V[o + 3] = nn[0]; V[o + 4] = nn[1]; V[o + 5] = nn[2]; V[o + 6] = i / m; V[o + 7] = age; V[o + 8] = Math.max(th * bead * Math.sqrt(Math.max(0, 1 - ca * ca * 0.9)), area > 1e-5 ? 0.012 : 0); V[o + 9] = area > 1e-5 ? 1 : 0; } }
    this.item.visible = any; if (any) { this.mesh.upload(V, this.idx, true); const p = L[0].p; this.item.bound = [p[0], (p[1] + landY) / 2, p[2], 12]; } return { q: last, at: hit, any };
  }
}
/** An egg, 5.7 by 4.4 cm, long axis x, in two halves with a torn edge between. half: -1 or 1 */
function eggHalf(half) {
  const g = new Geo(), n = 30, m = 56, prof = t => { const x = Math.cos(t), r = Math.sin(t); return [2.85 * x, 2.2 * r * (1 + 0.11 * x * -1)]; }, tear = a => 0.13 * Math.sin(a * 5 + 1) + 0.09 * Math.sin(a * 11 + 2) + 0.07 * Math.sin(a * 19) + 0.05 * Math.sin(a * 31 + 4);
  for (const inside of [0, 1]) { const o = g.n, k = inside ? 0.965 : 1; for (let j = 0; j <= n; j++) for (let i = 0; i <= m; i++) { const a = i / m * 6.28318, cut = Math.PI / 2 - tear(a) / 2.85, t = half > 0 ? cut * j / n : Math.PI - (Math.PI - cut) * j / n; const [x, r] = prof(t), [x2, r2] = prof(t + 0.01), [x0, r0] = prof(t - 0.01); let nx = r0 - r2, nr = x2 - x0; const l = Math.hypot(nx, nr) || 1; nx /= -l; nr /= -l; if (x * nx + r * nr < 0) { nx = -nx; nr = -nr; } const s = inside ? -1 : 1; g.vert([x * k, r * k * Math.cos(a), r * k * Math.sin(a)], [nx * s, nr * Math.cos(a) * s, nr * Math.sin(a) * s], [i / m, j / n], [inside, 0, 0, 0]); }
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const a = o + j * (m + 1) + i, b = a + 1, c = a + m + 2, d = a + m + 1; (half > 0) !== !!inside ? g.quad(a, d, c, b) : g.quad(a, b, c, d); } }
  const N = m + 1, e0 = n * N, e1 = (n + 1) * N + n * N; for (let i = 0; i < m; i++) { g.quad(e0 + i, e0 + i + 1, e1 + i + 1, e1 + i); g.quad(e0 + i, e1 + i, e1 + i + 1, e0 + i + 1); } return g;
}

const WL = 10.6; // the balloon of the whisk, ferrule to tip (cm)
const wireR = s => { const t = clamp(s / WL); return 0.42 + 2.35 * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.45) * 0.5 + 0.0), 1.6) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 9))); };
function whiskGeo() { const wires = new Geo(); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4 + 0.2, c = Math.cos(a), s = Math.sin(a), P = [], M = 26; for (let i = 0; i <= M; i++) { const t = WL * (1 - Math.pow(1 - i / M, 1.7)), r = wireR(t); P.push([c * r, t, s * r]); } const Q = P.concat(P.slice(0, -1).reverse().map(p => [-p[0], p[1], -p[2]])); Q[M] = [0, WL + k * 0.10, 0]; wires.add(tube(Q, 0.068, 8, { up: [-s, 0, c] })); }
  const h = lathe(curveProfile([[0.02, -26], [0.95, -26], [0.98, -14], [0.86, -5], [0.74, -2.2], [0.70, -0.9], [0.80, -0.7], [0.80, -0.35], [0.72, -0.2], [0.72, 0.5], [0.60, 0.72], [0.02, 0.8]], 5), 32); return { wires, h }; }

/** How far the pan can be tipped with this much still in it (radians). Further, and the butter would have to stand higher than the lip: a heavy pan follows the hand only as fast as it empties. */
const spill = ml => { const T = [[0.4, 1.30], [3, 1.00], [8, 0.92], [20, 0.80], [40, 0.69], [82, 0.575]]; let i = 0; while (i < T.length - 2 && ml > T[i + 1][0]) i++; const [a, b] = [T[i], T[i + 1]]; return lerp(a[1], b[1], clamp((ml - a[0]) / (b[0] - a[0]))); };

export class Tide extends Station {
  build() {
    this.grab = { pos: [BOWL[0], 5, BOWL[2]], r: 12 };
    const g = this.g; this.about = 'A bowl of brown sugar, and the pan of browned butter over it. Drag left or down to pour.'; this.wet = new Wet(g); this.handle = () => this.mode === 'egg' ? this.eggP : this.mode === 'whisk' ? [this.tip[0], this.wet.level + 0.2, this.tip[2]] : g.pan.lip();
    this.butter = new Stream(this, 'butterfall', [0.3, 1, 3], [0.45, 0, 0, 0], 12); this.white = new Stream(this, 'eggfall', [0.10, 0.12, 0.26], [0.12, 0.03, 0, 0], 13);
    this.shellMat = new Material('eggshell', SHELL, { uniforms: { uHit: [0, 0, 0, 0], uSide: 0 } }); this.halves = [-1, 1].map(k => this.add(new Item(eggHalf(k).build(), this.shellMat, { name: 'shell' + k, visible: false, env: false }))); const yg = new Geo(), sg = 44, rg = 26; for (let j = 0; j <= rg; j++) for (let i = 0; i <= sg; i++) { const t = j / rg * Math.PI, a = i / sg * 6.28318, n = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)]; yg.vert(v3.mul(n, YOLK), n, [i / sg, j / rg]); } for (let j = 0; j < rg; j++) for (let i = 0; i < sg; i++) { const a = j * (sg + 1) + i; yg.quad(a, a + 1, a + sg + 2, a + sg + 1); }
    this.yolkMat = new Material('yolk', YOLKM, { uniforms: { uPop: 0, uSh: [1, 1, 0, 0] }, vert: `uniform vec4 uSh; void vertex(inout vec3 p,inout vec3 n){ float k=uSh.x,w=1.0/sqrt(max(k,0.05)); float under=step(p.y,0.0); p.y*=k*mix(1.0,0.72,under); p.xz*=w*uSh.y; n=normalize(vec3(n.x*k,n.y*w,n.z*k)); p.xz+=uSh.zw*(p.y/${YOLK.toFixed(2)}+0.5); }` }); this.yolk = this.add(new Item(yg.build(), this.yolkMat, { name: 'yolk', visible: false, env: false }));
    const chip = new Geo(), R = rng(4), poly = Array.from({ length: 7 }, (_, i) => { const a = i / 7 * 6.283, r = 0.36 * (0.7 + 0.6 * R()); return [Math.cos(a) * r * 1.3, Math.sin(a) * r]; }); for (const up of [1, -1]) { const c = chip.vert([0, 0.07 + (up > 0 ? 0.03 : 0), 0], [0, up, 0], [0, 0], [up > 0 ? 0 : 1, 0, 0, 0]); const b = poly.map(([x, z]) => chip.vert([x, (up > 0 ? 0.03 : 0), z], v3.norm([x * 0.5 * up, up, z * 0.5 * up]), [0, 0], [up > 0 ? 0 : 1, 0, 0, 0])); for (let i = 0; i < 7; i++) up > 0 ? chip.tri(c, b[(i + 1) % 7], b[i]) : chip.tri(c, b[i], b[(i + 1) % 7]); }
    this.chipMat = new Material('shellchip', SHELL, { uniforms: { uHit: [0, 0, 0, 0], uSide: 0 }, twoSided: true }); this.chip = this.add(new Item(chip.build(), this.chipMat, { name: 'shellchip', visible: false, env: false }));
    const wg = whiskGeo(), bend = `uniform vec4 uBend; void vertex(inout vec3 p,inout vec3 n){ float s=max(p.y,0.0)/${WL.toFixed(1)}; p.xz+=uBend.xy*s*s; p.xz*=1.0+uBend.z*s*(1.0-s)*4.0*sign(p.xz)*vec2(1.0,-1.0); }`; this.steel = new Material('whiskwire', STEEL, { uniforms: { uTone: [0.66, 0.645, 0.62], uRough: 0.20, uBend: [0, 0, 0, 0] }, vert: bend }); this.whisk = [this.add(new Item(wg.wires.build(), this.steel, { name: 'whiskwires', visible: false, env: false })), this.add(new Item(wg.h.build(), new Material('whiskhandle', STEEL, { uniforms: { uTone: [0.60, 0.585, 0.56], uRough: 0.27 } }), { name: 'whiskhandle', visible: false, env: false }))];
    const grit = new Material('sugargrain', `void surface(inout Surf s,in V v){ s.albedo=vec3(0.56,0.31,0.125)*(0.7+0.7*v.inst.x); s.rough=0.42+0.4*v.inst.y; s.sss=vec3(0.4,0.28,0.16); s.spec=0.6; }`, {}); this.grains = new Bits(this, { max: 260, geos: [crumbGeo(3), crumbGeo(8), crumbGeo(12)], mat: grit, r: 0.35, bounce: 0.12, slide: 0.7, name: 'grain', seed: 9 }); this.grains.ground = (x, z) => Math.max(wall(Math.hypot(x - BOWL[0], z - BOWL[2])), this.wet.at(x - BOWL[0], z - BOWL[2])); this.grains.hit = (e, v) => v < 90 ? 'stick' : undefined;
    this.drop = this.add(new Item(yg.build(), new Material('drip', POURED, { blend: 'premul', refract: true, noEnv: true, uniforms: { uTintC: [0.3, 1, 3], uKind: [0.45, 0, 0, 0] }, vert: 'void vertex(inout vec3 p,inout vec3 n){ vAux=vec4(0.16,1.0,0.0,0.0); }' }), { name: 'drip', visible: false, order: 14 })); this.drips = [];
  }
  begin(b) {
    if (!this.hooked) { this.hooked = true; this.g.r.hooks.beforeMain.push(() => { if (this.stale) { this.stale = false; this.wet.paint(); } }); }
    const g = this.g; this.batch = b; this.mode = 'wait'; this.ready = false; this.t0 = 0; this.panK = 0; this.tilt = new Spring(0, 1.9, 1); this.want = 0; this.lead = 0; this.vol = 0; this.flow = 0; this.panOut = 0; this.wantPan = null; this.wet.begin(b.butter.brown); this.butter.clear(); this.white.clear(); this.grains.clear(); this.drips = []; this.drop.visible = false; g.bowl.empty(); g.bowl.full.mat = this.wet.mat; this.wet.paint(); this.painted = b.butter.brown;
    this.eggP = null; this.eggV = [0, 0, 0]; this.wet.mat.uniforms.uEgg = [0, 0, 0, 0.55]; this.hurt = 0; this.crack = 0; this.open = 0; this.hit = [0, 2, 0]; this.eggT = 0; this.bump = null; this.yk = null; for (const i of [...this.halves, this.yolk, this.chip, ...this.whisk]) i.visible = false; this.tip = W(0, 3, 0); this.wv = [0, 0, 0]; this.wIn = 0; this.wOut = 0; this.touched = false; this.hand = null; this.grab0 = null; this.localGrit = 1; this.smearD = 0; this.lean = new Spring([0, 0, 0], 3.2, 0.45); this.next2 = 0; this.shotNow = null; this.lit = 0; this.idles = 0; this.rung = 0; this.stirred = 0; this.seen = false; this.chipK = 0;
    // a few grains fell round the foot when the cup came off
    const R = rng(b.seed ^ 0x51), C = g.bowl.pos; for (let i = 0; i < 150; i++) { const a = R() * 6.283, r = 3.75 + 2.6 * Math.pow(R(), 2.2), x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.045 + 0.07 * R() * R() + (R() < 0.08 ? 0.12 : 0); this.grains.spawn({ p: [C[0] + x, wall(r) + s * 0.4, C[2] + z], s, rest: true }); } this.grains.awake = 0; for (const e of this.grains.list) e.rest = true; this.grains.upload();
  }
  enter(from) {
    const g = this.g, b = g.batch; g.audio.room.at('bowl'); if (Math.abs((this.painted ?? -1) - b.butter.brown) > 1e-3 && !this.wet.pour) { this.wet.begin(b.butter.brown); this.wet.paint(); this.painted = b.butter.brown; } const dark = this.dark = Math.min(1.6, b.butter.brown + 0.07); const tint = lookOf(dark).tint; this.butter.mat.uniforms.uTintC = this.drop.mat.uniforms.uTintC = chestnut(tint); g.bowl.full.mat = this.wet.mat; g.bowl.full.visible = true;
    this.mode = 'pour'; this.wOut = this.tail = 0; this.vol = g.pan.volume > 1 ? g.pan.volume : FULL; g.pan.fill(this.vol, tint); this.panFrom = g.pan.pos.slice(); this.panYaw0 = g.pan.yaw; this.panK = 0; g.setDay(b.day, { center: W(1, 4, 0), extent: 19 }); this.sun(); this.shoot('pour', 1.5); g.relight(W(0, 13, 7)); this.pourPan(0);
  }
  /** The same sun, a little higher, or the far rim would keep the whole bowl in its shadow. */
  sun() { const L = this.g.r.lights[0], d = v3.norm(L.pos); const k = 1 - this.g.batch.day; L.pos = v3.norm([d[0] * 0.92, d[1] + 0.40 * k, d[2]]); }
  shoot(n, sec) { this.shotNow = n; this.g.cam.to(SHOT[n], sec); }

  // ---------------------------------------------------------------- the pan
  pourPan(dt) {
    const g = this.g, pan = g.pan, tip = Math.max(0, this.tilt.x + this.lead), k = smooth(0, 1, this.panK), out = smooth(0, 1, this.panOut); const yaw = 0.86, up = smooth(0, 0.7, tip); const lip = W(lerp(7.2, 6.5, up), lerp(14.6, 10.9, up), 0.2); // the lip is what the hand steers: it comes down over the sugar as the pan tips
    const c = Math.cos(tip), s = Math.sin(tip), hover = [lip[0] + 10.85 * c + 4.4 * s, lip[1] - 4.4 * c + 10.85 * s, lip[2]]; const from = this.panFrom || PAN_OFF, lift = Math.sin(Math.PI * k) * 5; let p = v3.lerp(from, hover, k); p[1] = Math.max(p[1], lerp(from[1], hover[1], smooth(0, 0.55, k))) + lift; if (out > 0) p = v3.lerp(p, [PAN_OFF[0], 20, PAN_OFF[2]], out); pan.place(p, lerp(this.panYaw0 || 0, yaw, k), tip, Math.PI);
  }
  updatePour(dt) {
    const g = this.g, pan = g.pan, w = this.wet; this.panK = Math.min(1, this.panK + dt / 1.0); this.tilt.target = clamp(this.want, 0, spill(this.vol)); this.tilt.step(dt); this.lead *= Math.pow(0.02, dt); this.pourPan(dt); let q = 0; const over = pan.over;
    if (this.vol > 0.4 && this.panK > 0.9) { q = 17 * Math.pow(clamp((over + 0.02) / 0.42, 0, 1.75), 1.5); q = Math.min(q, 34); if (this.vol < 6) q = Math.min(q, 1.5 + this.vol * 4.2); if (over < 0.02) q = 0; } this.flow = lerp(this.flow, q, damp(0.045, dt)); if (this.flow < 0.35) this.flow = q > 0 ? this.flow : 0; const out = Math.min(this.vol, this.flow * dt); if (out > 0) { this.vol -= out; pan.fill(this.vol > 0.4 ? this.vol : 0); } pan.poolMat.uniforms.uDeep = 0.34;
    const lip = pan.lip(), f = this.flow; lip[1] -= 0.02; const at = w.at(lip[0] - BOWL[0] - 1.6, lip[2] - BOWL[2]); if (f > 0 || this.butter.item.visible) { const r = this.butter.step(dt, lip, [-(5 + f * 0.26), -3, 0], f, f > 0 ? clamp(0.25 + f * 0.085, 0.25, 2.2) : 0, at); if (r.q > 0.2) { w.butter(r.at[0] - BOWL[0], r.at[2] - BOWL[2], r.q * dt, clamp(r.q / 22)); g.audio.bowl.pour(clamp(r.q / 26)); this.tinkle(r, dt); } }
    pan.look.uThin = lerp(1, 0.5, smooth(0.1, 0.55, this.tilt.x)); this.wetLip = f > 0 ? Math.min(1, (this.wetLip || 0) + dt * 9) : Math.max(0, (this.wetLip || 0) - dt * 1.1); pan.run(clamp(0.5 + f * 0.09, 0.5, 2.4), this.wetLip); if (pan.look.uFoamK > 0.5) pan.look.uFoamK = lerp(1, 0.55, smooth(0.6, 0.95, this.tilt.x)); // foam stays behind in a pan that is almost empty
    if (f <= 0 && this.wasFlow) this.drip(lip); this.wasFlow = f > 0; const done = this.vol <= 0.4 && !this.butter.item.visible; if (done && w.fell && w.sat >= 1) { this.sitT = (this.sitT || 0) + dt; if (!g.finger.down && this.sitT > 0.45 || this.push > 60) this.mode = 'away'; }
    else this.sitT = 0;
  }
  /** Drops the stream throws up where it goes in. */
  tinkle(r, dt) { this.spl = (this.spl || 0) + r.q * dt * 0.8; while (this.spl > 1) { this.spl -= 1; const a = Math.random() * 6.283, v = 18 + Math.random() * 38; if (this.drips.length < 14) this.drips.push({ p: v3.add(r.at, [Math.cos(a) * 0.4, 0.2, Math.sin(a) * 0.4]), v: [Math.cos(a) * v * 0.6, 40 + Math.random() * 60, Math.sin(a) * v * 0.6], s: 0.035 + 0.05 * Math.random() }); } }
  drip(p, s = 0.13) { this.drips.push({ p: v3.add(p, [0, -0.12, 0]), v: [0, 0, 0], s, hang: 0.55 }); }
  updateDrips(dt) { // one mesh, drawn for the biggest of them; the small ones are only there for a few frames
    for (const d of this.drips) { if (d.hang > 0) { d.hang -= dt; d.p[1] -= 0.35 * dt; continue; } d.v[1] -= 981 * dt; d.p = v3.mad(d.p, d.v, dt); if (d.p[1] < this.wet.at(d.p[0] - BOWL[0], d.p[2] - BOWL[2])) { d.dead = true; if (d.s > 0.1 && !this.wet.stirring) { this.wet.butter(d.p[0] - BOWL[0], d.p[2] - BOWL[2], 0.08, 0.5); this.g.audio.bowl.pour(0.06); } } } this.drips = this.drips.filter(d => !d.dead); const b = this.drips.reduce((a, d) => !a || d.s > a.s ? d : a, null); this.drop.visible = !!b; if (b) { const st = clamp(Math.abs(b.v[1]) / 300, 0, 0.5) + (b.hang > 0 ? 0.35 : 0); this.drop.model = m4.trs(b.p, [0, 0, 0, 1], [b.s / YOLK, b.s / YOLK * (1 + st), b.s / YOLK]); this.drop.bound = [...b.p, 1]; }
  }

  // ---------------------------------------------------------------- the egg
  startEgg() { this.mode = 'egg'; this.eggT = 0; this.rest = W(RIM.r + 1.15, RIM.y + 2.12, 1.0); this.eggP = v3.add(this.rest, [3.5, 9, 0]); this.eggV = [0, 0, 0]; this.eggTo = this.rest.slice(); for (const h of this.halves) h.visible = true; this.eggQ = 0; this.g.tell('An egg leans on the rim of the bowl. Knock it on the rim.'); this.shoot('egg', 1.3); }
  updateEgg(dt) {
    const g = this.g, f = g.finger; this.eggT += dt; let to = this.eggTo; if (this.held) { const p = f.onZ(this.rest[2]); if (p) to = this.eggTo = [clamp(p[0] + this.off[0], BOWL[0] - 9, BOWL[0] + 16), clamp(p[1] + this.off[1], 5.6, 17), this.rest[2]]; this.off = v3.mul(this.off, Math.pow(0.2, dt)); }
    if (this.bump) { this.bump.t += dt; const t = this.bump.t; to = v3.add(this.rest, t < 0.16 ? [0.9, 1.7, 0] : [-0.55, -1.0, 0]); if (t > 0.34) { this.bump = null; this.eggTo = this.rest.slice(); } }
    const w = 44, z = 0.95; const n = Math.ceil(dt / 0.004), h = dt / n; for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { this.eggV[k] += (w * w * (to[k] - this.eggP[k]) - 2 * z * w * this.eggV[k]) * h; this.eggP[k] += this.eggV[k] * h; }
      for (const s of [1, -1]) { const rx = BOWL[0] + s * (RIM.r + 0.03), dx = this.eggP[0] - rx, dy = this.eggP[1] - RIM.y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx) - this.eggA(), R = 2.85 * 2.2 / Math.hypot(2.2 * Math.cos(a), 2.85 * Math.sin(a)) + 0.12; if (d < R && d > 1e-3) { const nx = dx / d, ny = dy / d, vn = this.eggV[0] * nx + this.eggV[1] * ny; this.eggP[0] = rx + nx * R; this.eggP[1] = RIM.y + ny * R; if (vn < 0) { if (vn < -9 && (this.held || this.bump) && (this.lastHit ?? 9) > 0.10) this.knock(-vn, [-nx, -ny], s); if (this.crack < 1) { this.eggV[0] -= vn * nx * 1.25; this.eggV[1] -= vn * ny * 1.25; } this.lastHit = 0; } } } }
    this.lastHit = (this.lastHit ?? 9) + dt; this.eggQ = lerp(this.eggQ, clamp(-this.eggV[0] * 0.012, -0.4, 0.4), damp(0.06, dt)); this.placeEgg(0);
  }
  eggA() { return 0.62 + (this.eggQ || 0); }
  placeEgg(open) { const base = quat.axis([0, 0, 1], this.eggA()); this.halves.forEach((h, i) => { const s = i ? 1 : -1, q = quat.mul(quat.axis([0, 0, 1], s * open * 1.15), quat.mul(quat.axis([0, 0, 1], -open * (this.eggA() - 0.05)), base)); const off = open > 0 ? [s * open * 1.7, open * 0.5, 0] : [0, 0, 0]; h.model = m4.trs(v3.add(this.eggP, off), q); h.bound = [...v3.add(this.eggP, off), 4]; }); }
  knock(v, dir, side) {
    const g = this.g, k = clamp(v / 190), x = side > 0 ? 0.55 : -0.7; const q = quat.axis([0, 0, 1], -this.eggA()), l = quat.rot(q, [dir[0], dir[1], 0]); if (!this.hurt) this.hit = [clamp(l[0] * 2.8, -0.9, 0.9), l[1] * 2.1, l[2] * 2.1]; const hard = v > 130, proper = v > 27;
    this.hurt += hard || proper ? 1 : v > 14 ? 0.5 : 0.34; g.buzz(proper ? 14 : 6); if (this.hurt >= 1) { this.crack = 1; g.audio.bowl.crack(clamp(0.4 + k * 0.6)); if (hard) { g.batch.shell = true; this.chipT = 0; g.in(0.35, () => { this.chipK = 1; g.audio.bowl.shell(0.6); }); } g.cam.shake = 0.03 + 0.05 * k; this.mode = 'open'; this.openT = 0; this.held = false; this.openFrom = this.eggP.slice(); g.tell('The shell opens.'); } else { this.crack = Math.max(this.crack, this.hurt * 0.55); g.audio.bowl.tap(clamp(k * 2 + 0.15)); g.cam.shake = 0.012; }
    this.shellMat.uniforms.uHit = [...this.hit, this.crack];
  }
  updateOpen(dt) {
    const g = this.g, t = this.openT += dt, w = this.wet, to = W(SPOT[0] + 0.2, 15.2, SPOT[1] - 0.4), k = smooth(0.14, 0.62, t); this.eggP = v3.lerp(this.openFrom, to, k); this.eggP[1] += Math.sin(Math.PI * k) * 1.2; this.eggQ = lerp(this.eggQ, 0, damp(0.1, dt)); const o = smooth(0.58, 0.92, t); this.placeEgg(o); if (t > 1.5) { const u = (t - 1.5) / 0.6; this.eggP = v3.add(to, [u * 9, u * 9, 0]); this.placeEgg(1); if (u > 1) for (const h of this.halves) h.visible = false; }
    const y0 = to[1] - 1.6, gy = w.at(SPOT[0], SPOT[1]); const fl = t > 0.66 && t < 1.12 ? 52 * Math.sin(Math.PI * (t - 0.66) / 0.46) + 6 : t < 1.5 && t >= 1.12 ? 3 * (1.5 - t) / 0.38 : 0;
    if (t > 0.66) { const r = this.white.step(dt, [to[0], y0, to[2]], [0.5, -6, 2], fl, clamp(fl * 0.034, 0, 1.9), gy); if (r.q > 1 && !w.egg.a) { w.white(SPOT[0], SPOT[1]); g.audio.bowl.plop(0.35); } }
    if (!this.yk && t > 0.82) this.yk = { y: y0 - 0.2, v: -10, k: 1.15, kv: 0, x: [0, 0], xv: [0, 0], fall: true };
    if (this.yk) this.updateYolk(dt); if (t > 0.9 && this.shotNow === 'egg' && !g.finger.down) this.shoot('land', 0.9);
    if (this.chipK > 0 && !this.chip.visible) { this.chip.visible = true; this.chipP = W(SPOT[0] - 2.1, 9, SPOT[1] + 1.5); this.chipV = 0; }
    if (this.chip.visible) { const y = w.at(this.chipP[0] - BOWL[0], this.chipP[2] - BOWL[2]) + 0.03; this.chipV -= 700 * dt; this.chipP[1] = Math.max(y, this.chipP[1] + this.chipV * dt); this.chip.model = m4.trs(this.chipP, quat.euler(0.25, 0.7, -0.2)); this.chip.bound = [...this.chipP, 1]; }
    if (t > 2.05 && !this.yk.fall && !g.finger.down) { for (const h of this.halves) h.visible = false; this.startWhisk(); }
  }
  updateYolk(dt) {
    const y = this.yk, g = this.g, w = this.wet; const n = Math.ceil(dt / 0.004), h = dt / n, flat = 0.60; const at = (a, b) => w.at(SPOT[0] + a, SPOT[1] + b), sx = (at(-1.2, 0) - at(1.2, 0)) / 2.4, sz = (at(0, -1.2) - at(0, 1.2)) / 2.4, rest = (at(-1.2, 0) + at(1.2, 0) + at(0, -1.2) + at(0, 1.2)) / 4 - 0.42 + YOLK * flat * 0.30; /* it lies along the slope it landed on */ if (y.fall) y.q = [0, 0, 0, 1]; else { const u = v3.norm([sx * 0.7, 1, sz * 0.7]); y.q = quat.axis([u[2], 0, -u[0]], Math.acos(Math.min(1, u[1]))); } for (let i = 0; i < n; i++) { if (y.fall) { y.v -= 560 * h; y.y += y.v * h; y.k = lerp(y.k, 1.12, 0.02); if (y.y - YOLK * 0.8 < rest) { y.fall = false; y.kv = -13; y.xv = [2.4, 1.3]; y.hit = true; } } else { y.kv += (-900 * (y.k - flat) - 11 * y.kv) * h; y.k += y.kv * h; for (let j = 0; j < 2; j++) { y.xv[j] += (-640 * y.x[j] - 7.5 * y.xv[j]) * h; y.x[j] += y.xv[j] * h; } y.y += (rest - y.y) * (1 - Math.exp(-h * 40)); } } if (y.hit) { y.hit = false; g.audio.bowl.plop(0.8); g.buzz(8); g.cam.shake = 0.015; }
    y.k = clamp(y.k, 0.32, 1.4); this.yolk.visible = true; this.yolk.model = m4.trs(W(SPOT[0], y.y, SPOT[1]), y.q); this.yolk.bound = [...W(SPOT[0], y.y, SPOT[1]), 3]; this.yolkMat.uniforms.uSh = [y.k, 1, y.x[0], y.x[1]]; w.mat.uniforms.uEgg = [SPOT[0], SPOT[1], y.fall ? 0 : YOLK / Math.sqrt(Math.max(y.k, 0.05)), 0.55];
  }

  // ---------------------------------------------------------------- the whisk
  startWhisk() { this.mode = 'whisk'; this.wIn = 0; this.wOut = 0; this.home = [2.9, -2.3]; this.tip = W(this.home[0], 3, this.home[1]); this.hand = this.tip.slice(); this.tv = [0, 0]; for (const i of this.whisk) i.visible = true; this.g.tell('A whisk stands in the bowl. Move in circles until the sugar stops grating.'); this.shoot('whisk', 1.1); }
  updateWhisk(dt) {
    const g = this.g, f = g.finger, w = this.wet; this.wIn = Math.min(1, this.wIn + dt / 0.75); if (this.yk && !this.popped) this.updateYolk(dt);
    if (this.wIn > 0.75 && this.mode === 'whisk') { const p = f.onY(w.level + 0.2); if (p && (f.down || (f.hover && !f.touch && this.moving))) { let x = p[0] - BOWL[0], z = p[2] - BOWL[2]; if (f.down && this.grab0) { x += this.grab0[0]; z += this.grab0[1]; } const r = Math.hypot(x, z), m = 5.4; if (r > m) { x *= m / r; z *= m / r; } this.hand = W(x, 3, z); if (this.grab0) { const k = Math.exp(-f.v * dt * 1.6); this.grab0 = [this.grab0[0] * k, this.grab0[1] * k]; } } }
    this.moving = false; const n = Math.ceil(dt / 0.008), h = dt / n; const sp0 = this.tip.slice(); const K = 23 - 6 * (1 - w.grit) * 0.6; for (let i = 0; i < n; i++) { for (const [a, k] of [[0, 0], [2, 1]]) { const d = this.hand[a] - this.tip[a]; this.tv[k] += (K * K * d - 2 * 0.80 * K * this.tv[k]) * h; const sp = Math.hypot(...this.tv); if (sp > 95) { this.tv[0] *= 95 / sp; this.tv[1] *= 95 / sp; } this.tip[a] += this.tv[k] * h; } const x = this.tip[0] - BOWL[0], z = this.tip[2] - BOWL[2], r = Math.hypot(x, z), m = 5.7; if (r > m) { const vn = (this.tv[0] * x + this.tv[1] * z) / r; if (vn > 14 && (this.rung || 0) <= 0) { g.audio.bowl.knock(clamp(vn / 90) * 0.35); this.rung = 0.12; } this.tip[0] = BOWL[0] + x * m / r; this.tip[2] = BOWL[2] + z * m / r; if (vn > 0) { this.tv[0] -= vn * x / r; this.tv[1] -= vn * z / r; } } } this.rung -= dt;
    const dx = this.tip[0] - sp0[0], dz = this.tip[2] - sp0[2], len = Math.hypot(dx, dz), sp = len / Math.max(dt, 1e-3); const lag = [this.hand[0] - this.tip[0], 0, this.hand[2] - this.tip[2]]; this.lean.target = [clamp(lag[0] * 0.10, -0.3, 0.3), 0, clamp(lag[2] * 0.10, -0.3, 0.3)]; this.lean.step(dt); this.poseWhisk(dt);
    if (len > 0.002 && this.wIn > 0.8 && sp > 1.0) { this.touched = true; if (!w.stirring) { w.start(); this.grains.clear(); } const x = this.tip[0] - BOWL[0], z = this.tip[2] - BOWL[2], ring = this.ring(dx, dz); if (this.yk && !this.popped && Math.hypot(x - SPOT[0], z - SPOT[1]) < 3.3) { this.popped = true; this.popT = 0; w.burst(SPOT[0], SPOT[1], YOLK * 1.18); g.audio.bowl.plop(0.3); }
      const here = w.stir(x, z, dx, dz, ring, dt); this.localGrit = lerp(this.localGrit, here, damp(0.08, dt)); this.stirred += len; const r = Math.hypot(x, z); this.smearD += len * smooth(2.0, 4.2, r); if (this.smearD > 3.2) { this.smearD = 0; w.smear(x, z, clamp(0.25 + sp / 110, 0, 0.65)); } }
    if (sp > 1 && w.stirring) g.audio.bowl.whisk({ speed: clamp(sp / 55), grit: Math.min(this.localGrit, w.grit * 1.35), wet: clamp(1 - w.grit * 0.7) });
    if (this.popped && this.yolk.visible) { this.popT += dt; const u = this.popT / 0.16; const s = this.yolkMat.uniforms.uSh; s[0] = Math.max(0.05, 0.60 * (1 - u)); s[1] = 1 - 0.25 * u; this.yolk.model = m4.trs(W(SPOT[0], this.yk.y - 0.3 * u, SPOT[1]), this.yk.q); w.mat.uniforms.uEgg = [0, 0, 0, 0.55]; if (u >= 1) this.yolk.visible = false; } if (this.chip.visible && this.stirred > 9) { this.chipP[1] -= dt * 1.2; this.chip.model = m4.trs(this.chipP, quat.euler(0.6, 0.7, -0.5)); if (this.chipP[1] < w.level - 0.6) this.chip.visible = false; }
    g.batch.gloss = clamp(1 - w.grit); if (!this.ready && w.grit < 0.75) this.ready = true; if (w.grit <= 0 && !this.seen) { this.seen = true; g.tell('The grating has stopped. The board is waiting on the right.'); } if (this.ready && this.shotNow === 'whisk' && !f.down && w.grit < 0.12 && f.sinceUp > 0.5) this.shoot('next', 1.6);
  }
  axis() { const l = this.lean.x; return v3.norm([0.44 + l[0], 1, -0.16 + l[2]]); }
  ring(dx, dz) { const u = this.axis(), out = [], s = WL - 1.5, r = wireR(s); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.2; out.push([this.tip[0] - BOWL[0] + Math.cos(a) * r * 1.0 + u[0] * 1.4, this.tip[2] - BOWL[2] + Math.sin(a) * r + u[2] * 1.4, dx, dz]); } return out; }
  poseWhisk(dt) {
    const u = this.axis(), inn = 1 - smooth(0, 1, this.wIn), out = this.wOut; const r = Math.hypot(this.tip[0] - BOWL[0], this.tip[2] - BOWL[2]), y = Math.max(wall(Math.max(0, r - 0.4)) + 0.28, 1.15) + (this.dip || 0); const t = [this.tip[0], y, this.tip[2]], far = inn * 13 + out * out * 24; const ferr = v3.add(v3.mad(t, u, WL + far), [far * 0.25, 0, 0]); const down = v3.mul(u, -1), ax = v3.cross([0, 1, 0], down), q = quat.axis(ax, Math.acos(clamp(down[1], -1, 1))); this.whisk[0].model = this.whisk[1].model = m4.trs(ferr, q); const c = v3.mad(ferr, u, -WL / 2); this.whisk[0].bound = [...c, 9]; this.whisk[1].bound = [...v3.mad(ferr, u, 13), 15];
    const v = this.tv || [0, 0], wd = v3.rotY([v[0], 0, v[1]], 0), iq = [-q[0], -q[1], -q[2], q[3]], lo = quat.rot(iq, wd), ring = this.shiver ? Math.sin(this.g.t * 90) * this.shiver : 0; this.shiver = (this.shiver || 0) * Math.pow(0.004, dt); this.steel.uniforms.uBend = [clamp(-lo[0] * 0.011, -0.8, 0.8) + ring, clamp(-lo[2] * 0.011, -0.8, 0.8), clamp(Math.hypot(...v) * 0.0009, 0, 0.09), 0];
  }

  // ---------------------------------------------------------------- the finger
  down(f) {
    if (this.mode === 'pour') { this.lead = 0.035; this.want0 = this.want; this.fx = f.x; this.fy = f.y; this.push = 0; }
    else if (this.mode === 'egg') { const p = f.onZ(this.rest[2]); if (p && this.eggT > 0.35) { this.held = true; this.bump = null; this.off = v3.sub(this.eggP, p); this.off[2] = 0; const far = Math.hypot(this.off[0], this.off[1]); if (far > 9) this.off = v3.mul(this.off, 9 / far); this.eggTo = this.eggP.slice(); this.eggV[1] += 11; this.eggV[0] += 5; this.g.buzz(4); } }
    else if (this.mode === 'whisk') { const p = f.onY(this.wet.level + 0.2); if (p && this.tip) this.grab0 = [this.tip[0] - p[0], this.tip[2] - p[2]]; this.shiver = 0.05; this.press = [f.x, f.y]; const w = f.x / this.g.w; this.board = this.ready && this.boardAt(f); }
  }
  move(f, dx, dy) { if (this.mode === 'pour') { const s = 0.46 * Math.min(this.g.w, this.g.h * 1.3); this.want = clamp(this.want + (-dx * 1.0 + dy * 0.9) / s * 1.15, 0, 1.30); this.push = Math.max(0, (this.push || 0) + dx - dy * 0.3); } else if (this.mode === 'whisk') this.moving = true; }
  up(f) { if (this.mode === 'pour') { this.want = this.vol > 0.4 ? 0.0 : this.want * 0.6; } else if (this.mode === 'egg' && this.held) { this.held = false; if (f.travel < 10 && f.held < 0.6) this.bump = { t: 0 }; else this.eggTo = this.rest.slice(); } else if (this.mode === 'whisk') { this.grab0 = null; if (this.board && f.travel < 14) this.g.go(this.next); } }
  /** Is the finger on the blurred board at the right? */
  boardAt(f) { const p = f.onY(2); return p && p[0] > BOWL[0] + 13.5; }
  idle(t) {
    if (t < 4) { this.idles = 0; return; } const k = Math.floor((t - 4) / 5.2); if (k < this.idles) return; this.idles = k + 1;
    if (this.mode === 'pour' && this.vol > 1) { this.nod = 0.7; } else if (this.mode === 'egg' && !this.bump) { this.eggV[0] += 16; this.eggV[1] += 13; this.g.in(0.16, () => this.mode === 'egg' && this.g.audio.bowl.tap(0.12)); } else if (this.mode === 'whisk' && !this.ready) { this.slip = 1; this.shiver = 0.12; this.g.audio.bowl.knock(0.12); }
  }
  update(dt, active) {
    const g = this.g, w = this.wet; if (this.mode === 'wait' || this.mode === 'gone') { if (this.wOut > 0 && this.wOut < 1) { this.wOut = Math.min(1, this.wOut + dt / 0.7); this.poseWhisk(dt); if (this.wOut >= 1) for (const i of this.whisk) i.visible = false; this.updateDrips(dt); } if (this.mode === 'gone' && g.bowl.full.mat === w.mat) { this.tail -= dt; if (w.update(dt)) this.paint(); if (this.tail <= 0 && w.swell >= 1) this.hand2bowl(); } return; }
    if (!active) return; const f = g.finger; if (this.mode === 'whisk' && f.hover && !f.down && !f.touch && Math.hypot(f.x - (this.lx ?? f.x), f.y - (this.ly ?? f.y)) > 0.5) { this.moving = true; this.g.idleFor = 0; } this.lx = f.x; this.ly = f.y;
    if (this.nod > 0) { const a = this.nod; this.nod -= dt; if (!f.down) this.want = this.nod > 0 ? 0.05 : 0; if (a > 0.35 && this.nod <= 0.35) this.drip(g.pan.lip(), 0.12); }
    if (this.slip > 0 && this.hand) { this.slip -= dt * 2.2; const x = this.hand[0] - BOWL[0], z = this.hand[2] - BOWL[2], r = Math.hypot(x, z) || 1, s = r < 3.4 ? 1.1 : -0.5; this.hand = W(x + x / r * s * dt * 2.2, 3, z + z / r * s * dt * 2.2 + 0.2 * dt); }
    if (this.mode === 'pour') this.updatePour(dt); else if (this.mode === 'away') { this.want = 0; this.tilt.target = 0; this.tilt.step(dt); this.panOut = Math.min(1, this.panOut + dt / 0.85); this.pourPan(dt); if (this.panOut > 0.35 && !this.eggStarted && !f.down) { this.eggStarted = true; } if (this.panOut >= 1) { g.pan.fill(0); g.pan.run(1, 0); g.pan.place(PAN_OFF); this.eggStarted = false; this.startEgg(); } }
    else if (this.mode === 'egg') this.updateEgg(dt); else if (this.mode === 'open') this.updateOpen(dt); else if (this.mode === 'whisk') this.updateWhisk(dt);
    w.onSlab = () => { g.audio.bowl.slump(0.35); this.shed(10); }; w.onSit = () => { g.audio.bowl.slump(1); g.buzz(18); g.cam.shake = 0.05; this.shed(46); };
    if (w.update(dt)) this.paint(); this.updateDrips(dt); if (this.grains.awake) this.grains.update(dt); if (w.pour > 1 && !w.stirring) this.drown();
  }
  /** Paint now, or, while time runs without a picture, just before the next one. */
  paint() { if (this.g.noDraw) this.stale = true; else { this.stale = false; this.wet.paint(); } }
  /** Grains that lie where the butter now stands are gone. */
  drown() { if (this.drownT > this.g.t) return; this.drownT = this.g.t + 0.1; for (const e of this.grains.list.slice()) { if (!e.rest) continue; const x = e.p[0] - BOWL[0], z = e.p[2] - BOWL[2]; if (this.wet.at(x, z) > e.p[1] + e.s * 0.2) this.grains.drop(e); } this.grains.upload(); }
  shed(n) { const R = Math.random; for (let i = 0; i < n; i++) { const a = n < 20 ? 1.15 + (R() - 0.5) * 0.9 : R() * 6.283, r = 3.2 + R() * 0.5, s = 0.05 + 0.10 * R() * R(); this.grains.spawn({ p: W(Math.cos(a) * r, 3.4 + R() * 2.4, Math.sin(a) * r), v: [Math.cos(a) * (6 + 16 * R()), 6 * R(), Math.sin(a) * (6 + 16 * R())], s }); } this.grains.awake = Math.max(1, this.grains.awake); }

  leave(to) {
    const g = this.g; g.batch.gloss = clamp(1 - this.wet.grit); if (this.mode !== 'whisk') { this.hand2bowl(); this.tidy(); return; } this.mode = 'gone'; this.wOut = 0.001; this.tail = 1.1; this.yolk.visible = this.chip.visible = false; this.drips.push({ p: v3.add(this.tip, [0, 1.6, 0]), v: [0, -20, 0], s: 0.16 }); g.audio.bowl.knock(0.18);
  }
  tidy() { for (const i of [...this.halves, this.yolk, this.chip, ...this.whisk, this.drop]) i.visible = false; this.butter.clear(); this.white.clear(); this.grains.clear(); this.mode = 'gone'; this.wOut = 1; this.tail = 0; const p = this.g.pan; p.fill(0); p.poolMat.uniforms.uDeep = 1.2; p.run(1, 0); p.look.uThin = 1; p.place(PAN_OFF); }
  /** From here on the bowl draws what is in it with its own surface. Nothing in the picture changes: by now it is all one wet mix. */
  hand2bowl() { const b = this.g.bowl; if (b.full.mat !== this.wet.mat) return; this.stale = false; if (this.wet.stirring) { this.wet.still = 9; this.wet.swell = 1; this.wet.paint(); } b.mat.uniforms.uCrag = 0; b.full.mat = b.mat; }
  settle(batch) { super.settle(batch); const g = this.g; this.tidy(); g.bowl.empty(); this.wet.finish(batch.butter.brown, 1 - batch.gloss); for (let i = 0; i < 26; i++) { const a = i * 0.77; this.wet.smear(Math.cos(a) * 5, Math.sin(a) * 5, 0.5); } g.bowl.mat.uniforms.uCrag = 0; g.bowl.full.mat = g.bowl.mat; g.bowl.full.visible = true; }

  *bot(style) {
    const g = this.g, f = g.finger, Wd = g.w, H = g.h, P = p => g.r.project(p, Wd, H); const wait = function* (s) { const t = g.t + s; while (g.t < t) yield; }, slow = style === 'slow' ? 1.5 : style === 'fast' ? 0.6 : 1; let x = Wd * 0.72, y = H * 0.36; yield* wait(0.8 * slow);
    if (style === 'silly') { for (let k = 0; k < 5; k++) { f.fake('down', Math.random() * Wd, Math.random() * H); yield; for (let i = 0; i < 12; i++) { f.fake('move', Math.random() * Wd * 1.4 - 50, Math.random() * H * 1.4 - 50); yield; } f.fake('up', x, y); yield* wait(0.2); } }
    let guard = g.t + 40; while (this.mode === 'pour' && g.t < guard) { f.fake('down', x, y); const T = 1.6 * slow, t0 = g.t, sx = 0.40 * Math.min(Wd, H * 1.3) * 1.45; let last = 0; while (this.vol > 0.4 && g.t < t0 + 9) { const k = smooth(0, T, g.t - t0), all = k * (style === 'fast' ? 1 : 0.86) + 0.14 * clamp((g.t - t0 - T) / 2); if (all !== last) { f.fake('move', x - sx * all, y + sx * 0.12 * all); last = all; } yield; } yield* wait(0.3); f.fake('up', x - sx, y); const e = g.t + 6; while (this.mode === 'pour' && g.t < e) yield; }
    while (this.mode !== 'egg') yield; yield* wait(0.9 * slow);
    guard = g.t + 20; while (this.mode === 'egg' && g.t < guard) { const c = P(this.eggP); f.fake('down', c[0], c[1]); yield; const up = H * 0.17, pw = style === 'slow' ? 0.35 : style === 'silly' ? 0.10 : 0.16; for (let t = 0; t < 0.35 * slow; t += 1 / 30) { const k = smooth(0, 0.35 * slow, t); f.fake('move', c[0] + up * 0.5 * k, c[1] - up * k); yield; } for (let t = 0; t < pw; t += 1 / 30) { const k = clamp(t / pw); f.fake('move', c[0] + up * 0.5 * (1 - k) - H * 0.05 * k, c[1] - up * (1 - k) + H * 0.12 * k); yield; } yield* wait(0.15); f.fake('up', c[0], c[1]); yield* wait(0.5); }
    while (this.mode !== 'whisk') yield; yield* wait(0.9 * slow); const mid = P(W(0, 3.4, 0)), R = P(W(3.4, 3.4, 0))[0] - mid[0]; let a = 0; const c = P(this.tip); f.fake('down', c[0], c[1]); yield; let px = c[0], py = c[1]; const lim = g.t + (style === 'fast' ? 5 : 40); let dtl = 1 / 30, tl = g.t; const goal = style === 'fast' ? 0.7 : 0;
    while (this.wet.grit > goal && g.t < lim) { dtl = Math.max(0.001, g.t - tl); tl = g.t; a += dtl * (style === 'slow' ? 5.6 : style === 'silly' ? 16 : 8.4); const rr = R * (0.72 + 0.32 * Math.sin(a * 0.23)); const tx = mid[0] + Math.cos(a) * rr + R * 0.25 * Math.sin(a * 0.11), ty = mid[1] + Math.sin(a) * rr * 0.72; px = lerp(px, tx, 0.35); py = lerp(py, ty, 0.35); f.fake('move', px, py); yield; } yield* wait(0.2); f.fake('up', px, py); yield* wait(2.4);
  }
}
