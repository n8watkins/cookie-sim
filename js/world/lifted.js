// lifted.js: one cookie taken off the tray. It keeps the very skin it had on the paper, but now it hangs from two fingers at its
// rim, so it can bend: over like a wet sock, sag at the edge, or stay flat. The bend is a curve worked out on the CPU.
import { Material, Item } from '../core/renderer.js';
import { Geo, Instances } from '../core/mesh.js';
import { SkinMaps } from '../sim/doughskin.js';
import { v3, quat, clamp, lerp, smooth } from '../core/mathx.js';

const KNOTS = 33;
const VERT = `
uniform sampler2D uLH; uniform vec4 uCurve[33]; uniform vec4 uAt; uniform vec4 uGrip; // uCurve: along, up, cos, sin of the droop. uAt: where the middle lay, width of the patch. uGrip: side, radius, thinning at the fingers, cup
void vertex(inout vec3 p,inout vec3 n){ vec2 xz=p.xz*uAt.w; float top=aAux.x; float s=uGrip.y-uGrip.x*xz.x; float k=clamp(s/(uGrip.y*2.0),0.0,1.0)*32.0; int i=int(min(floor(k),31.0)); vec4 c=mix(uCurve[i],uCurve[i+1],k-float(i)); vec2 cs=normalize(c.zw); float over=s<0.0?s:s>uGrip.y*2.0?s-uGrip.y*2.0:0.0;
  float h=textureLod(uLH,aUV,0.0).r; h*=1.0-uGrip.z*smoothstep(uGrip.y*0.9,0.0,s); float y=top>0.5?h:min(0.03,h*0.5); vec2 q=c.xy-vec2(cs.x,cs.y)*over+vec2(-cs.y,cs.x)*y; q.y-=uGrip.w*xz.y*xz.y; p=uAt.xyz+vec3(uGrip.x*q.x,q.y,xz.y); n=vec3(-cs.y*uGrip.x,cs.x,0.0)*(top>0.5?1.0:-1.0); vAux=vec4(cs,top,h); }`;
const FRAG = `
uniform sampler2D uLN,uLC,uLP; uniform vec4 uGrip; uniform vec4 uUnder; // colour underneath, how much steam-damp gloss it has
void surface(inout Surf s,in V v){
  if(v.aux.w<0.016) discard; vec2 cs=normalize(v.aux.xy); vec3 up=vec3(-cs.y*uGrip.x,cs.x,0.0),al=vec3(cs.x,cs.y*uGrip.x,0.0); // al: local +x after bending
  if(v.aux.z>0.5){ vec4 nm=texture(uLN,v.uv),n3=textureLod(uLN,v.uv,3.0),c=texture(uLC,v.uv),pr=texture(uLP,v.uv); vec2 g=clamp(nm.xy,-2.2,2.2),g3=clamp(n3.xy,-1.6,1.6); s.N=normalize(up-al*g.x-vec3(0,0,1)*g.y); s.Nd=normalize(mix(s.N,normalize(up-al*g3.x-vec3(0,0,1)*g3.y),0.6)); s.albedo=c.rgb; s.rough=clamp(c.a,0.06,1.0); s.sss=mix(vec3(0.46,0.40,0.32),vec3(0.60,0.42,0.27),pr.a)*pr.r; s.powder=0.35*(1.0-pr.b)*(1.0-pr.g); s.ao=nm.z; s.spec=mix(0.42,0.55,pr.b); s.coat=pr.g*0.75; s.coatRough=0.24; s.coatN=normalize(mix(s.N,s.Nd,0.55)); s.thin=pr.r*0.25*smoothstep(0.9,0.2,v.aux.w); s.thinCol=c.rgb*vec3(1.15,0.80,0.50); }
  else { vec3 p=vec3(v.uv*3.1,0.4); vec4 a=N3(p),b=N3(p*3.7+0.2); float pit=smoothstep(0.28,0.10,b.b); s.albedo=uUnder.rgb*(0.80+0.5*(a.r-0.3)+0.35*(b.g-0.4))*(1.0-0.45*pit); s.N=normalize(-up+al*(b.r-0.5)*0.35+vec3(0,0,1)*(b.g-0.5)*0.35); s.Nd=-up; s.rough=0.62-0.30*uUnder.a+0.2*(b.r-0.5); s.sss=vec3(0.25,0.16,0.10); }
}`;

/** How a cookie hangs at a core temperature: how far it can droop (radians) and over what share of its width it gets there. */
export function limp(T) { const P = [[30, 0.03, 1.2], [45, 0.14, 1.1], [55, 0.38, 0.95], [66, 0.88, 0.62], [76, 1.36, 0.34], [90, 1.54, 0.17]]; if (T <= 30) return [P[0][1], P[0][2]]; for (let i = 1; i < P.length; i++) if (T <= P[i][0]) { const a = P[i - 1], b = P[i], k = (T - a[0]) / (b[0] - a[0]); return [lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; } return [1.55, 0.15]; }

export class Lifted {
  constructor(owner, size = 768, saltGeo, saltMat) {
    this.maps = new SkinMaps(size, size, { chunks: true }); const M = this.maps, n = size > 800 ? 176 : 128, g = new Geo(); for (const top of [1, 0]) { const o = g.n; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = i / n, w = j / n; g.vert([u - 0.5, 0, w - 0.5], [0, top ? 1 : -1, 0], [u, w], [top, 0, 0, 0]); } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = o + j * (n + 1) + i, b = a + 1, c = a + n + 2, d = a + n + 1; top ? g.quad(a, d, c, b) : g.quad(a, b, c, d); } }
    this.curve = new Float32Array(KNOTS * 4); this.mat = new Material('lifted', FRAG, { vert: VERT, noEnv: true, alphaTest: true, twoSided: true, uniforms: { uLH: M.H, uLN: M.N, uLC: M.C, uLP: M.P, uCurve: this.curve, uAt: [0, 0, 0, 1], uGrip: [1, 4, 0, 0], uUnder: [0.4, 0.2, 0.08, 0] } }); this.item = owner.add(new Item(g.build(), this.mat, { name: 'lifted', visible: false }));
    this.flakes = []; const mesh = saltGeo.build(); this.inst = new Instances(mesh, 64); this.salt = owner.add(new Item(mesh, saltMat, { name: 'liftedsalt', instances: this.inst, env: false, visible: false }));
  }
  /** Copy lump i's skin off the tray. side: +1 held by its right rim, -1 by its left. flakes: [[x, z, size, quat], ...] stuck to it, cm from its middle. */
  take(food, i, side, flakes = []) {
    const l = this.l = food.lumps[i], t = food.sim.lumpTab, keep = t.slice(), me = ((i + 1) & 31) * 4; for (let k = 0; k < 32; k++) if (k * 4 !== me) t[k * 4 + 2] = -1000; this.R = l.look.radius; const w = this.R * 2 * 1.22; food.skin.updateDistance(); food.skin.paint(this.maps, [l.x, l.z, w, w]); t.set(keep);
    this.side = side; this.w = w; const p = food.world(l.x, 0, l.z); this.base = p; const b = clamp(l.twin.bb[0] * 0.9, 0, 3), k = Math.exp(-b * 0.75); this.mat.uniforms.uUnder = [0.50 * k + 0.02, 0.27 * k * k + 0.014, 0.105 * k * k * k + 0.008, smooth(40, 75, l.look.core)]; this.flakes = flakes; this.item.visible = this.salt.visible = true; this.item.bound = [p[0], p[1] + 4, p[2], 18]; this.salt.bound = this.item.bound; this.wob = 0; this.wv = 0; this.pose(0, [0, 0], 0);
  }
  /**
   * lift: height of the fingers above the paper (cm). off: [x, z] they have moved sideways. free: 0 still stuck to the paper .. 1 in the air.
   * droop: extra radians (a wobble).
   */
  pose(lift, off = [0, 0], free = 1, droop = 0, T = this.l.look.core) {
    const R = this.R, L = R * 2, N = KNOTS - 1, ds = L / N, [mx, sp] = limp(T), C = this.curve, stuck = 1 - free; let x = R, y = lift; const lam = Math.max(0.05, sp) * R; let pts = [[x, y, 0]];
    // out from the fingers the cookie droops towards mx. Where that would go through the paper it lies on it, and the bend tightens to meet it.
    const bend = (m, l) => { const P = [[R, lift, 0]]; let x = R, y = lift, land = false; for (let k = 1; k <= N; k++) { const s = (k - 0.5) * ds; let a = clamp(m * (1 - Math.exp(-s / l)) + droop * Math.pow(s / L, 0.7), -0.5, 1.56); if (land || y <= 0.002) { land = true; a = 0; } let ny = y - Math.sin(a) * ds; if (ny < 0) { a = Math.asin(clamp(y / ds, 0, 1)); ny = 0; } x -= Math.cos(a) * ds; y = ny; P.push([x, y, a]); } return P; };
    let m = mx; if (stuck > 0 && lift > 0) m = Math.max(m, lerp(mx, Math.min(1.35, 0.25 + 1.9 * Math.sqrt(lift / L)), stuck)); pts = bend(m, stuck > 0 ? lerp(lam, R * 0.22, stuck) : lam); for (let it = 0; it < 3; it++) for (let k = 1; k < N; k++) pts[k][1] = pts[k][1] * 0.5 + (pts[k - 1][1] + pts[k + 1][1]) * 0.25;
    for (let k = 0; k <= N; k++) { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N, k + 1)], dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1; C[k * 4] = pts[k][0]; C[k * 4 + 1] = pts[k][1]; C[k * 4 + 2] = dx / l; C[k * 4 + 3] = dy / l; } this.pts = pts; const b = this.base, U = this.mat.uniforms; U.uAt = [b[0] + off[0], b[1], b[2] + off[1], this.w]; U.uGrip = [this.side, R, smooth(62, 88, T) * 0.45 * free, smooth(48, 85, T) * 0.030 * free * smooth(0, 3, lift)]; this.item.bound = [b[0] + off[0], b[1] + lift * 0.6, b[2] + off[1], R * 2.4]; this._flakes(U.uAt); return pts[N][1];
  }
  _flakes(at) { const R = this.R; this.flakes.forEach((f, i) => { const s = R - this.side * f[0], k = clamp(s / (2 * R), 0, 1) * (KNOTS - 1), j = Math.min(KNOTS - 2, Math.floor(k)), t = k - j, C = this.curve, q = n => lerp(C[j * 4 + n], C[j * 4 + 4 + n], t), c = q(2), n = q(3), h = f[4] + 0.02; this.inst.set(i, [at[0] + this.side * (q(0) - n * h), at[1] + q(1) + c * h, at[2] + f[1]], f[2], quat.mul(quat.axis([0, 0, 1], Math.atan2(n, c) * this.side), f[3]), [0.5, 0.5, 0.5, 0]); }); this.inst.upload(Math.min(64, this.flakes.length)); }
  hide() { this.item.visible = this.salt.visible = false; this.l = null; }
}
