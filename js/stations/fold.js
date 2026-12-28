// fold.js: flour, chocolate, and long pulls with a wooden spoon until you decide the white is gone enough.
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, damp, noise1, rng } from '../core/mathx.js';
import { WOOD, TIN } from '../world/stuff.js';
import { Bits, Vapour, crumbGeo } from '../world/bits.js';
import { BOWL, BOARD } from '../world/layout.js';
import { BOARD_TOP } from '../world/board.js';
import { BOWL_IN, FLOUR_ML, LOFT, DOUGH_G, underAt } from '../world/bowl.js';

const C = BOWL, NOTCH = 0.873, HOME = [0.6, -5.4]; // a notch is 50 degrees. HOME: where the spoon waits, at the far side (cm from the middle of the bowl)
const WIDE = { at: [C[0] + 6.6, 5.4, C[2] + 0.8], yaw: 0.26, pitch: 0.64, dist: 54, w: 36, h: 21.5, focus: [C[0], 4.0, C[2]], ap: 0.30, ex: 0.92, rise: 0.02, tall: { w: 30, h: 40, pitch: 1.0, rise: -0.06 } };
const CLOSE = { at: [C[0] + 0.3, 3.6, C[2] + 0.2], yaw: 0.26, pitch: 0.80, dist: 36, w: 21.5, h: 13.8, focus: [C[0], 3.9, C[2] + 0.4], ap: 0.34, ex: 0.98, rise: 0.02, tall: { w: 16, h: 24, pitch: 1.1, rise: -0.05 } };

// ------------------------------------------------------------------ things
/** A worn beech spoon. The head's middle is the origin, the handle runs along +x, the hollow side faces +y. */
function spoonGeo() {
  const g = new Geo(), N = 84, M = 28; const W = x => x < 2.3 ? 2.28 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x + 0.35) / (x < -0.35 ? 3.05 : 3.9), 2.2)), 0.5) : 0, neck = x => lerp(0.47, 0.60, smooth(3, 22, x));
  for (let i = 0; i <= N; i++) { const q = i / N, x = q < 0.55 ? -3.4 + 7.4 * (q / 0.55) : 4 + 30 * Math.pow((q - 0.55) / 0.45, 1.3), k = smooth(1.2, 3.6, x), w = Math.max(0.02, lerp(W(x), neck(x), k)), th = Math.max(0.02, lerp(0.50 * Math.pow(Math.max(0, 1 - ((x + 0.1) / 3.4) ** 2), 0.4) + 0.12, neck(x) * 0.92, k)), hol = 0.62 * (1 - k) * Math.max(0, 1 - ((x + 0.3) / 2.7) ** 2), lift = 0.10 * (x < 0 ? x * x * 0.14 : 0);
    for (let j = 0; j <= M; j++) { const a = j / M * 6.28318, c = Math.cos(a), s = Math.sin(a), z = w * c; let y = th * s; if (s > 0) y -= hol * Math.pow(Math.max(0, 1 - c * c * 1.15), 0.8); g.vert([x, y + lift, z], [0, 1, 0], [j / M, x], [smooth(6.5, 1.5, x), k, 0, 0]); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j; g.quad(a, a + M + 1, a + M + 2, a + 1); } return g.smooth(70);
}
// Wood where it is bare, darker where it is wet, and dough in clots where it has been in
const SPOON = WOOD.replace('void surface(', 'void woodSurface(') + `
uniform vec3 uDoughC; uniform float uCaked,uWetTo; // how much sticks; how far up it is wet (cm from the middle of the head)
void surface(inout Surf s,in V v){ woodSurface(s,v); vec3 q=v.O; float n=N3(q*0.21).r+0.45*(N3(q*0.73+0.3).g-0.5)+0.2*(N3(q*2.1).r-0.5); float wet=smoothstep(uWetTo+0.9,uWetTo-0.7,q.x+(n-0.5)*3.0); s.albedo*=mix(vec3(1.0),vec3(0.50,0.42,0.33),wet); s.rough=mix(s.rough+0.08,0.24,wet); float worn=smoothstep(8.0,16.0,q.x); s.rough=mix(s.rough,0.36,worn*0.5);
  float d=smoothstep(0.0,0.05,v.aux.z+0.10*(N3(q*1.7).g-0.5)-0.02)*step(0.01,uCaked); s.albedo=mix(s.albedo,uDoughC*(0.82+0.42*N3(q*1.3+0.2).g),d); s.rough=mix(s.rough,0.55,d); s.sss=mix(s.sss,vec3(0.4,0.3,0.2),d); vec2 e=vec2(0.03,0.0); vec3 g=vec3(N3((q+e.xyy)*1.1).g-N3((q-e.xyy)*1.1).g,N3((q+e.yxy)*1.1).g-N3((q-e.yxy)*1.1).g,N3((q+e.yyx)*1.1).g-N3((q-e.yyx)*1.1).g); s.N=normalize(s.N-g*1.6*d); s.powder=0.3*d; }`;
const SPOON_VERT = `uniform float uCaked,uWetTo; void vertex(inout vec3 p,inout vec3 n){ vec4 a=textureLod(uNoise,p*0.13+0.3,0.0),b=textureLod(uNoise,p*0.41+0.1,0.0); float k=smoothstep(uWetTo+0.4,uWetTo-1.8,p.x)*uCaked; float h=max(0.0,(a.r-0.60+0.20*k)*1.3+(b.r-0.5)*0.5)*k; h*=mix(1.0,0.55,step(0.3,n.y)); vAux.z=h; p+=n*h*0.75; }`;
/** The tin cup and the flour in it. Origin at the middle of its bottom, y up. */
function cupGeo() { const p = curveProfile([[0.02, 0], [3.2, 0], [3.45, 0.10], [3.55, 0.4], [3.75, 3], [3.95, 6.2], [4.02, 7.0], [4.12, 7.22], [4.10, 7.40], [3.98, 7.42], [3.90, 7.28], [3.86, 6.9], [3.62, 3], [3.42, 0.5], [3.1, 0.22], [0.02, 0.2]], 4); return lathe(p, 72); }
const FLOUR = `
uniform float uHoles;
void surface(inout Surf s,in V v){ vec3 q=v.O*1.0+v.aux.xyz; vec4 a=N3(q*0.31),b=N3(q*1.1+0.3),c=N3(q*3.3+0.6); if(uHoles>0.0){ float e=abs(v.uv.y*2.0-1.0); float k=a.r*0.40+b.g*0.30+c.r*0.30; if(k<uHoles*(0.10+0.60*smoothstep(0.62,1.0,e)+0.35*smoothstep(0.80,1.0,uHoles))) discard; } s.albedo=vec3(0.80,0.765,0.685)*(0.90+0.16*(b.g-0.5)+0.16*(c.r-0.5)); s.rough=0.97; s.spec=0.22; s.powder=1.0; s.sheen=0.5; s.sss=vec3(0.32,0.28,0.23); s.thin=0.16; s.thinCol=vec3(0.95,0.85,0.68);
  vec2 e2=vec2(0.03,0.0); vec3 g=vec3(N3((q+e2.xyy)*0.9).g-N3((q-e2.xyy)*0.9).g,N3((q+e2.yxy)*0.9).g-N3((q-e2.yxy)*0.9).g,N3((q+e2.yyx)*0.9).g-N3((q-e2.yyx)*0.9).g); s.N=normalize(v.N-g*(uHoles>0.0?0.8:1.5)); s.Nd=normalize(mix(s.N,v.N,0.5)); }`;

export class Fold extends Station {
  build() {
    const g = this.g; this.about = 'A bowl of glossy caramel batter, a tin cup of flour at the upper right, chopped chocolate on the board. Draw each towards the bowl, then pull the wooden spoon from the far side to the near side.'; this.next = 'lumps';
    this.grab = { pos: [C[0], 6, C[2]], r: 10 };
    this.spoonMat = new Material('spoon', SPOON, { vert: SPOON_VERT, uniforms: { uWoodA: [0.50, 0.315, 0.165], uWoodB: [0.27, 0.145, 0.066], uUse: 0, uDoughC: [0.45, 0.28, 0.12], uCaked: 0, uWetTo: 2.5 } }); this.spoon = this.add(new Item(spoonGeo().build(), this.spoonMat, { name: 'woodenspoon', env: false, visible: false }));
    this.cup = this.add(new Item(cupGeo().build(), new Material('flourcup', TIN), { name: 'flourcup', env: false, visible: false }));
    // the flour in the cup: a rough disc that sinks and tips as it leaves
    const f = new Geo(), R = 18, S = 48; for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) { const a = j / S * 6.28318, r = i / R; f.vert([Math.cos(a) * r, 0, Math.sin(a) * r], [0, 1, 0], [r, 0.5], [0, 0, 0, 0]); } for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j; f.quad(a, a + 1, a + S + 2, a + S + 1); }
    this.fill = this.add(new Item(f.build(), new Material('cupflour', FLOUR, { twoSided: true, vert: `uniform vec4 uCupF; float hh(vec2 p){ vec4 a=textureLod(uNoise,vec3(p*0.5,0.2),0.0),b=textureLod(uNoise,vec3(p*1.6,0.6),0.0); return (a.r-0.5)*0.8+(b.g-0.5)*0.22; } void vertex(inout vec3 p,inout vec3 n){ float r=length(p.xz); vec2 q=p.xz; float e=0.03; float h=hh(q),hx=hh(q+vec2(e,0.0)),hz=hh(q+vec2(0.0,e)); float R=mix(3.45,3.88,clamp(uCupF.x/7.0,0.0,1.0)); float dome=uCupF.y*(1.0-r*r); p=vec3(q.x*R,uCupF.x+dome+h*(1.0-r*r*r)+q.x*uCupF.z,q.y*R); n=normalize(vec3(-(hx-h)/e/R-uCupF.z/R+2.0*uCupF.y*q.x/R,1.0,-(hz-h)/e/R+2.0*uCupF.y*q.y/R)); }`, uniforms: { uHoles: 0, uCupF: [6.2, 0.9, 0, 0] } }), { name: 'cupflour', env: false, visible: false }));
    // flour on its way down: a tongue from the lip to the hill, broken at its edges
    const t = new Geo(), L = 40, W = 30; for (let i = 0; i <= L; i++) for (let j = 0; j <= W; j++) t.vert([j / W * 2 - 1, i / L, 0], [0, 1, 0], [i / L, j / W], [0, 0, 0, 0]); for (const sd of [0, 1]) { if (sd) { const n = t.n; for (let i = 0; i <= L; i++) for (let j = 0; j <= W; j++) t.vert([j / W * 2 - 1, i / L, 1], [0, 1, 0], [i / L, j / W], [0, 0, 0, 0]); for (let i = 0; i < L; i++) for (let j = 0; j < W; j++) { const a = n + i * (W + 1) + j; t.quad(a, a + W + 1, a + W + 2, a + 1); } } else for (let i = 0; i < L; i++) for (let j = 0; j < W; j++) { const a = i * (W + 1) + j; t.quad(a, a + 1, a + W + 2, a + W + 1); } }
    this.tongue = this.add(new Item(t.build(), new Material('flourfall', FLOUR, { twoSided: true, alphaTest: true, vert: `uniform vec4 uFrom,uTo,uFlow; // uFrom: lip and half width; uTo: hill and half width; uFlow: head, tail (0 lip .. 1 hill), slid so far, thickness
vec3 way(float q,float a,float side){ float y=mix(uFrom.y,uTo.y,q*q*0.75+q*0.25); vec3 c=vec3(mix(uFrom.x,uTo.x,sqrt(q)*0.35+q*0.65),y,mix(uFrom.z,uTo.z,q)); vec3 d=normalize(vec3(uTo.x-uFrom.x,0.0,uTo.z-uFrom.z)); vec3 s=vec3(-d.z,0.0,d.x); float w=mix(uFrom.w,uTo.w,q); vec3 k=vec3(a*0.34,q*0.34-uFlow.z*0.8,side*0.3+0.2); vec4 n=textureLod(uNoise,k,0.0),m=textureLod(uNoise,k*vec3(3.1,2.2,1.0),0.0),fi=textureLod(uNoise,k*vec3(8.0,5.0,1.0)+0.4,0.0); float th=uFlow.w*sqrt(max(0.0,1.0-a*a))*(0.80+0.8*(n.r-0.4)+0.30*(m.g-0.5)+0.16*(fi.g-0.5)); return c+s*a*w*(0.8+0.6*(n.g-0.3))+(d*0.8+vec3(0.0,0.6,0.0))*th*(side>0.5?1.0:-0.5); }
void vertex(inout vec3 p,inout vec3 n){ float q=mix(uFlow.y,uFlow.x,p.y),a=p.x,e=0.02; vec3 c=way(q,a,p.z),u=way(q+e,a,p.z)-c,v=way(q,a+(a>0.9?-e:e),p.z)-c; if(a>0.9) v=-v; n=normalize(cross(u,v)); if(p.z<0.5) n=-n; vAux.xyz=vec3(0.0,-uFlow.z*9.0,0.0); p=c; }`, uniforms: { uHoles: 0.75, uFrom: [0, 0, 0, 1], uTo: [0, 0, 0, 1], uFlow: [0, 0, 0, 1] } }), { name: 'flourfall', env: false, visible: false }));
    this.puffs = new Vapour(this, { max: 26, thick: 1, name: 'flourdust', curl: 5 });
    const clod = new Material('clod', `void surface(inout Surf s,in V v){ s.albedo=vec3(0.80,0.765,0.685)*(0.9+0.2*(N3(v.O*2.0+v.inst.x).g-0.5)); s.rough=0.97; s.powder=1.0; s.spec=0.2; s.sss=vec3(0.3); s.N=normalize(v.N+(N3(v.O*1.5+v.inst.y).rgb-0.5)*0.9); }`, { noEnv: true }); this.clods = new Bits(this, { max: 260, geos: [crumbGeo(3, 0.4), crumbGeo(8, 0.5), crumbGeo(21, 0.45)], mat: clod, r: 0.03, bounce: 0.12, slide: 0.7, seed: 12, name: 'clods' }); this.clods.items.forEach(i => i.bound = [C[0], 5, C[2], 26]);
    this.clods.ground = (x, z) => { const r = Math.hypot(x - C[0], z - C[2]); return r < BOWL_IN.r ? this.inBowl(x, z) : r < 11 ? 9.2 : 0; };
    this.show(false);
  }
  inBowl(x, z) { const l = this.g.bowl.local([x, 0, z]); return this.g.bowl.at(l[0], l[2]); }
  begin() {
    const g = this.g; if (g.stations.tide?.missing !== false) g.bowl.empty(); g.bowl.reset(); this.ready = false; this.show(false); this.clods.clear(); this.puffs.clear(); this.st = 'off'; this.tip = 0; this.tipTo = 0; this.poured = 0; this.flow = null; this.floured = false; this.chocced = false; this.swept = 0; this.fly = []; this.hold = null; this.yaw = this.yawTo = 0; this.liftBoard(0); this.nextIdle = 4; this.wasReady = false;
    this.sp = { p: [HOME[0], HOME[1]], y: 9, up: 1, lean: [0, 0], roll: 0, v: 0, in: 0 }; this.gone = 0;
  }

  // ---------------------------------------------------------------- the shot
  enter() {
    const g = this.g, b = g.batch, w = g.bowl; this.st = 'add'; this.ready = false; g.stations.tide?.hand2bowl?.(); w.place(C, this.yaw = this.yawTo = 0); if (!w.live) w.wet(b); if (!g.board.pieces.n && b.pieces.length) g.board.lay(b);
    g.cam.to(WIDE, 1.5); g.setDay(b.day, { center: [C[0], 4, C[2]], extent: 19 }); { const L = g.r.lights[0], c = L.color; L.color = [c[0] * 0.58, c[1] * 0.50, c[2] * 0.46]; } /* full sun would bleach the dough to lemon */ g.lamp({ color: [0, 0, 0] }); g.audio.room.at('bowl'); this.cup.visible = this.fill.visible = this.puffs.item.visible = true; this.clods.items.forEach(i => i.visible = true); this.pose(0); g.relight([C[0], 17, C[2] + 3]); this.board0 = b.pieces.map((_, i) => ({ i, on: true, ...g.board.where(i), v: [0, 0, 0] }));
  }
  handle = () => this.st === 'add' ? (!this.floured ? [C[0] + 11, 13, C[2] - 4] : [BOARD[0] - 6, 4, BOARD[2]]) : this.headAt();
  headAt() { const s = this.sp; return [C[0] + s.p[0], 4.5, C[2] + s.p[1]]; }

  // ---------------------------------------------------------------- the finger
  down(f) {
    this.nextIdle = 4.5; this.path = 0; const g = this.g;
    if (this.st === 'add') { const top = f.y < g.h * 0.52; this.hold = this.floured ? 'choc' : this.chocced ? 'flour' : f.x > g.w * 0.45 ? (top ? 'flour' : 'choc') : null; this.hold0 = this.hold === 'flour' ? this.tipTo : this.swept; if (this.hold === 'flour') { this.jolt = 0.05; g.buzz(4); } if (this.hold === 'choc') this.nudge = 1; }
    else if (this.st === 'fold') { const q = f.onY(3.6); if (!q) return; this.hold = 'spoon'; const s = this.sp; if (this.phase === 'lift' || this.phase === 'back') { if (this.op) { this.endOp(true); this.yawTo -= NOTCH; this.notched = false; } this.fly2 = 0.16; } this.off = this.fly2 ? [0, 0] : [C[0] + s.p[0] - q[0], C[2] + s.p[1] - q[2]]; this.wrist = 1; this.last = [f.x, f.y]; this.g.bowl.moving = Math.max(this.g.bowl.moving, 0.2); this.start = s.p.slice(); this.turnFast = 1; }
  }
  move(f, dx, dy) {
    this.nextIdle = 4.5; const g = this.g; if (this.st === 'add') { if (!this.hold) { if (Math.hypot(f.x - f.x0, f.y - f.y0) > 12) { this.hold = this.floured ? 'choc' : this.chocced ? 'flour' : 'flour'; this.hold0 = this.hold === 'flour' ? this.tipTo : this.swept; } else return; } const W = Math.min(g.w, g.h * 1.6); const d = Math.max((f.x0 - f.x) / W, this.hold === 'flour' ? (f.y - f.y0) / g.h * 0.8 : 0); if (this.hold === 'flour') this.tipTo = clamp(this.hold0 + d / 0.30, 0, 1); else this.swept = clamp(Math.max(this.swept, this.hold0 + d / 0.36), 0, 1); }
  }
  up(f) {
    const g = this.g; if (this.st === 'fold' && this.ready && f.travel < 10 && f.held < 0.5 && f.x < g.w * 0.13) { this.hold = null; g.go(this.next); return; }
    if (this.hold === 'spoon') this.release(); if (this.st === 'add') { if (this.hold === 'flour' && !this.flow && !this.floured) this.tipTo = Math.min(this.tipTo, 0.3); if (this.hold === 'choc' && this.swept > 0.42) this.swept = 1; } this.hold = null; this.turnFast = 0;
  }

  // ---------------------------------------------------------------- flour
  /** Where the cup is. k: 0 upright and waiting .. 1 emptied. */
  pose(dt) {
    const g = this.g, k = this.tip + (this.jolt || 0), out = smooth(0, 1, this.gone); const a = lerp(0.42, 1.95, k), lip = [C[0] + lerp(12.0, 8.0, k) + out * 16, lerp(15.2, 12.4, k) + out * 9, C[2] - lerp(4.4, 3.6, k) - out * 3], yaw = 0.42; // turned about its own lip, toward the bowl
    const q = quat.mul(quat.axis([0, 1, 0], yaw), quat.axis([0, 0, 1], a)), l = quat.rot(q, [-4.0, 7.3, 0]); this.lip = lip; const m = m4.trs(v3.sub(lip, l), q); this.cup.model = this.fill.model = m; const left = 1 - this.poured, slide = smooth(0.15, 0.5, k); this.fill.mat.uniforms.uCupF = [lerp(0.3, 6.1, left), 0.8 * left, -Math.min(1.6, k * 1.7) * left - 0.2 * slide, 0]; this.fill.visible = this.cup.visible && left > 0.02;
  }
  flour(dt) {
    const g = this.g, w = g.bowl; this.tip += (this.tipTo - this.tip) * damp(this.flow ? 0.05 : 0.07, dt); this.jolt = (this.jolt || 0) * Math.pow(0.02, dt);
    if (!this.floured && this.tip > 0.10 && !this.flow && this.tip < 0.42 && this.hold === 'flour' && Math.random() < dt * 34 * this.tip) this.crumble(1);
    if (!this.floured && !this.flow && this.tip > 0.42) { this.flow = { t: 0, ml: 0 }; this.tipTo = Math.max(this.tipTo, 0.8); g.buzz(12); }
    const F = this.flow; if (F) {
      F.t += dt; const D = 0.80, q = clamp((F.t - 0.13) / (D - 0.13)), total = FLOUR_ML * LOFT, want = total * (q < 1 ? smooth(-0.15, 1.05, q) * 0.98 : 1); this.poured = smooth(0, 0.62, F.t); this.tipTo = Math.max(this.tipTo, lerp(0.55, 1, clamp(F.t / 0.5))); const to = [lerp(C[0] + 2.6, C[0] - 1.5, smooth(0, 0.75, F.t)), 0, lerp(C[2] - 1.6, C[2] + 0.4, smooth(0, 0.75, F.t))]; to[1] = this.inBowl(to[0], to[2]);
      let ml = want - F.ml; if (ml > 0) { F.ml = want; const n = 3; for (let i = 0; i < n; i++) { const l = w.local([to[0] + (Math.random() - 0.5) * 4.5, 0, to[2] + (Math.random() - 0.5) * 5]); w.flour(l[0], l[2], ml / n, lerp(1.9, 2.9, q)); } }
      const U = this.tongue.mat.uniforms; U.uFrom = [this.lip[0] + 0.25, this.lip[1] - 0.1, this.lip[2], lerp(2.0, 3.3, smooth(0, 0.3, F.t)) * lerp(1, 0.5, smooth(0.55, 0.85, F.t))]; U.uTo = [to[0], to[1] - 0.4, to[2], 4.6 * lerp(1, 0.5, smooth(0.55, 0.85, F.t))]; U.uFlow = [smooth(0, 0.16, F.t), Math.pow(clamp((F.t - 0.60) / 0.20), 1.6), F.t * 1.9, 1.7 * lerp(1, 0.45, smooth(0.5, 0.85, F.t))]; U.uHoles = lerp(0.72, 1.05, smooth(0.5, 0.82, F.t)); this.tongue.visible = F.t < 0.82;
      g.audio.bowl.flour(smooth(0, 0.12, F.t) * smooth(1.25, 0.6, F.t)); if (F.t > 0.12 && F.t < 0.95) { this._pf = (this._pf || 0) + dt; while (this._pf > 0.075) { this._pf -= 0.075; const a = Math.random() * 6.28; this.puffs.puff({ p: [to[0] + Math.cos(a) * 3, to[1] + 1.2, to[2] + Math.sin(a) * 3], v: [Math.cos(a) * 5, 5 + Math.random() * 6, Math.sin(a) * 5 - 1], size: 2.6, grow: 2.6, life: 1.9 + Math.random() * 0.7, a: 0.21 }); } if (F.t < 0.75) for (let i = 0; i < 3; i++) if (Math.random() < dt * 40) { const s = Math.random() < 0.5 ? -1 : 1, d = v3.norm([to[0] - this.lip[0], 0, to[2] - this.lip[2]]); this.clods.spawn({ p: [this.lip[0] - d[2] * s * 2.3, this.lip[1] + 0.4, this.lip[2] + d[0] * s * 2.3], v: [d[0] * 42 - d[2] * s * 9 + Math.random() * 14, 8 + Math.random() * 14, d[2] * 42 + d[0] * s * 9], s: 0.12 + 0.42 * Math.random() ** 2 }); } if (Math.random() < dt * 60) { const a = Math.random() * 6.28, v = 12 + Math.random() * 22; this.clods.spawn({ p: [to[0] + Math.cos(a) * 2, to[1] + 0.8, to[2] + Math.sin(a) * 2], v: [Math.cos(a) * v, 22 + Math.random() * 38, Math.sin(a) * v], s: 0.13 + 0.30 * Math.random() ** 2 }); } }
      if (F.t > 1.4) { this.flow = null; this.floured = true; this.tongue.visible = false; g.tell('The flour lies on the batter in one white hill.'); }
    }
    if (this.floured && this.hold !== 'flour' && this.gone < 1) { this.gone = Math.min(1, this.gone + dt / 0.9); if (this.gone >= 1) this.cup.visible = this.fill.visible = false; } this.cup.bound = this.fill.bound = [this.lip[0], this.lip[1], this.lip[2], 13]; this.pose(dt);
  }
  crumble(n) { for (let i = 0; i < n; i++) { const e = this.clods.spawn({ p: [this.lip[0] - 0.1, this.lip[1] - 0.05, this.lip[2] + (Math.random() - 0.5) * 2.4], v: [-6 - Math.random() * 8, -2, 1 + Math.random() * 2], s: 0.07 + 0.16 * Math.random() ** 2 }); if (!e) break; } }

  // ---------------------------------------------------------------- chocolate
  /** A throw from the edge of the board that comes down somewhere on the pile: every piece its own place, the big one near the middle. */
  aim(p, c) { const h = k => { const v = Math.sin(c.seed * 91.7 + k * 12.99 + p[0] * 0.01) * 43758.5; return v - Math.floor(v); }, a = h(1) * 6.283, r = c.lead ? 0.6 : 5.9 * Math.sqrt(h(2)), x = C[0] + (c.lead ? -0.4 : 0.4) + Math.cos(a) * r, z = C[2] + Math.sin(a) * r, vy = 26, t = (vy + Math.sqrt(vy * vy + 2 * 981 * Math.max(1, p[1] - this.inBowl(x, z)))) / 981; return [(x - p[0]) / t, vy, (z - p[2]) / t]; }
  /** Lift the board, tip it over the rim. k 0..1 */
  liftBoard(k) { const B = this.g.board, e = smooth(0, 0.55, k), tilt = 0.80 * smooth(0.22, 0.9, k); if (k <= 0) { B.turn(B.yaw); B.pieces.item.bound = [BOARD[0], 3, BOARD[2], 18]; B.item.bound = [BOARD[0], 1, BOARD[2], 18]; return; } const q = quat.mul(quat.axis([0, 0, 1], tilt), quat.axis([0, 1, 0], B.yaw)), piv = [BOARD[0] - 12.4 - 5.4 * e, 9.7 * e, BOARD[2] - 1.5 * e], m = m4.trs(v3.add(piv, quat.rot(quat.axis([0, 0, 1], tilt), [12.4, 0, 0])), q); B.model = m; B.item.model = m4.mul(m, m4.trs([0, 1.15, 0])); B.pieces.item.model = m; this.edge = piv; B.item.bound = B.pieces.item.bound = [piv[0] + 11, piv[1] + 4, piv[2], 20]; }
  chocolate(dt) {
    const g = this.g, B = g.board, w = g.bowl, b = g.batch; this.sweepK = this.sweepK || 0; const k0 = this.sweepK; this.sweepK += (this.swept - this.sweepK) * damp(0.085, dt); if (this.nudge) { this.nudge *= Math.pow(0.001, dt); if (this.nudge < 0.01) this.nudge = 0; }
    const k = this.sweepK + (this.nudge || 0) * 0.02 * (this.chocced ? 0 : 1), tilt = 0.80 * smooth(0.22, 0.9, k); if (k > 0.002 || k0 > 0.002) this.liftBoard(k); let moved = 0, left = 0; const inv = m4.inv(B.model), acc = 981 * Math.sin(tilt), pr = B.pieces;
    if (tilt > 0.05 && !this.chocced) { const c0 = m4.point(inv, [C[0] + 1.5, 9, C[2]]); for (const e of this.board0) { if (!e.on) continue; const s = pr.get(e.i), c = b.pieces[e.i], hold = c.lead ? 0.66 : 0.22 + 0.30 * ((c.seed * 7.7) % 1); if (tilt > hold || e.go) { if (c.lead && this.board0.some(o => o.on && o !== e) && this.board0.filter(o => o.on).length > 3) { left++; continue; } e.go = true; e.v[0] -= (acc - 981 * 0.24 * (tilt > 0.1 ? 1 : 0)) * dt * 0.8; e.v[0] = Math.min(e.v[0], -6); const steer = clamp((c0[2] + (s.p[2] - c0[2]) * 0.30 - s.p[2]) * 5, -30, 30); s.p[0] += e.v[0] * dt; s.p[2] += steer * dt; moved++; const yb = BOARD_TOP + c.thick / 2; s.p[1] += (yb - s.p[1]) * damp(0.05, dt); pr.set(e.i, s.p, quat.norm(quat.mul(quat.axis([0, 1, 0.2], (c.seed - 0.5) * dt * 6), s.q)));
          if (s.p[0] < -12.6) { const W = B.where(e.i), qb = W.q; e.on = false; pr.hide(e.i); const vv = quat.rot(quat.axis([0, 0, 1], tilt), [e.v[0], 0, 0]); this.fly.push({ i: e.i, p: m4.point(B.model, s.p), v: this.aim(m4.point(B.model, s.p), c), q: qb, w: [(c.seed * 13 % 1 - 0.5) * 16, (c.seed * 29 % 1 - 0.5) * 10, 6 + 10 * (c.seed * 5 % 1)] }); } } if (e.on) left++; } pr.upload(); if (moved) g.audio.slab.sweep(clamp(moved / 14)); }
    if (this.hold === 'choc' && Math.abs(this.sweepK - k0) > dt * 0.05 && !moved) g.audio.slab.sweep(0.15);
    if (this.fly.length) { let hits = 0; for (const e of this.fly) { e.v[1] -= 981 * dt; e.p = v3.mad(e.p, e.v, dt); e.q = quat.norm(quat.mul(quat.axis(e.w, v3.len(e.w) * dt), e.q)); const c = b.pieces[e.i]; let rx = e.p[0] - C[0], rz = e.p[2] - C[2], r = Math.hypot(rx, rz); const lim = c.lead ? 2.2 : 6.6; if (e.p[1] < 9.5 && r > lim) { const q = lim / r; e.p[0] = C[0] + rx * lerp(1, q, 0.35); e.p[2] = C[2] + rz * lerp(1, q, 0.35); } const y = this.inBowl(e.p[0], e.p[2]); if (e.p[1] < y + c.thick * 0.2) { e.hit = true; hits++; const l = w.local(e.p), qi = quat.mul(quat.axis([0, 1, 0], -w.yaw), e.q), onF = this.floured || this.flow; w.land(e.i, l[0], l[2], c.lead ? quat.mul(quat.axis([-0.9, 0, 0.4], 0.32), quat.axis([0, 1, 0], 0.7)) : qi, c.lead ? 0.3 : 0.25 + 0.5 * (c.seed * 17 % 1)); if (onF && (c.lead || Math.random() < 0.3)) this.puffs.puff({ p: [e.p[0], y + 0.6, e.p[2]], v: [0, c.lead ? 9 : 6, 0], size: c.lead ? 2.2 : 1.2, grow: 2.4, life: c.lead ? 1.6 : 1.0, a: c.lead ? 0.22 : 0.10 }); if (onF) { const n = c.lead ? 12 : Math.random() < 0.6 ? 2 : 1; for (let z = 0; z < n; z++) { const a = Math.random() * 6.28, v = 10 + Math.random() * (c.lead ? 34 : 18); this.clods.spawn({ p: [e.p[0], y + 0.3, e.p[2]], v: [Math.cos(a) * v, 18 + Math.random() * 30, Math.sin(a) * v], s: 0.07 + 0.16 * Math.random() ** 2 }); } if (!w.stirred) { const ce = w.cell(l[0], l[2]); w.near(l[0], l[2], 1.1 + c.size * 0.5, (o, a, z) => { const d = Math.hypot(a - l[0], z - l[2]) / (0.6 + c.size * 0.45); const m = Math.min(w.loose[o] * 0.3, 0.07 * Math.exp(-d * d * 1.6)); w.loose[o] -= m; if (ce >= 0) this._sp = (this._sp || 0) + m; }); if (this._sp) { w.flour(l[0], l[2], this._sp * w.sd * w.sd, 1.5 + c.size * 0.6); this._sp = 0; } } } g.audio.bowl.chips(1, clamp(c.area * 0.6, 0.1, 1)); if (c.lead) g.buzz(10); } else w.chips.set(e.i, w.local(e.p), quat.mul(quat.axis([0, 1, 0], -w.yaw), e.q)); } this.fly = this.fly.filter(e => !e.hit); w.chips.upload(); w.chips.item.visible = w.item.visible; }
    if (!this.chocced && this.board0 && !left && !this.fly.length && this.swept >= 1) { this.chocced = true; g.board.clear(); this.back = 1; g.tell('The chocolate is in.'); } if (!b.pieces.length && this.swept >= 1) this.chocced = true;
    if (this.back > 0 && this.hold !== 'choc') { this.back = Math.max(0, this.back - dt / 0.8); this.sweepK = this.swept = smooth(0, 1, this.back); if (this.back <= 0) { this.liftBoard(0); this.sweepK = this.swept = 0; } }
  }

  // ---------------------------------------------------------------- the spoon
  begin2() { const g = this.g; g.bowl.left = DOUGH_G; this.st = 'fold'; this.foldT = 0; this.fly2 = 0; g.cam.to(CLOSE, 1.3); this.spoon.visible = true; this.sp = { p: HOME.slice(), y: 11, up: 1, lean: [3, -2], roll: 0, v: 0 }; this.air = 0.45; this.phase = 'back'; this.grab = null; this.toward = g.w < g.h ? [-26.5, 1.8, -12] : null; g.tell('Pull the spoon from the far side of the bowl towards you.'); }
  /** How the bowl sees a direction in the world. */
  toBowl(dx, dz) { const c = Math.cos(this.g.bowl.yaw), s = Math.sin(this.g.bowl.yaw); return [dx * c - dz * s, dx * s + dz * c]; }
  release() { const s = this.sp; this.fly2 = 0; if (this.op) { this.phase = 'lift'; this.liftT = 0; } else if (this.phase !== 'back') { this.phase = 'back'; this.air = 0.3; } this.wrist = 0; }
  endOp(rolled) { const w = this.g.bowl, o = this.op; if (!o) return; const q = clamp((o.L - 0.8) / 8.2) * (rolled ? 1 : 0.8); w.done(q); this.op = null; for (const e of this.clods.list) if (e.l) e.to *= lerp(1, 0.55, q); }
  /** Crumbs of flour that landed in the bowl belong to the dough from then on: they turn with it, ride on it, and every fold wets them through a little more, until the last ones are gone by about the fifth. */
  flecks(dt) {
    const w = this.g.bowl, L = this.clods.list; for (let i = L.length - 1; i >= 0; i--) { const e = L[i]; if (!e.rest) continue; if (!e.l) { if (Math.hypot(e.p[0] - C[0], e.p[2] - C[2]) > 9.8) continue; e.l = w.local(e.p); e.to = e.s; e.dy = w.yaw; }
      e.s += (e.to - e.s) * damp(0.12, dt); if (e.s < 0.05) { this.clods.drop(e); continue; } const y = w.at(e.l[0], e.l[2]) + 0.03 * e.s, p = w.world(e.l[0], 0, e.l[2]); if (w.yaw !== e.dy) { e.q = quat.mul(quat.axis([0, 1, 0], w.yaw - e.dy), e.q); e.dy = w.yaw; } e.p = [p[0], y, p[2]]; this.clods.dirty = true; }
  }
  fold(dt) {
    const g = this.g, w = g.bowl, s = this.sp, f = g.finger; const st = w.stiff; let speed = 0;
    if (this.hold === 'spoon') {
      const q = f.onY(3.6); let T = q ? [q[0] + this.off[0] - C[0], q[2] + this.off[1] - C[2]] : s.p.slice(); if (this.fly2 > 0) { /* an impatient hand: the spoon is still in the air, so it comes down where the finger already is */ this.fly2 -= dt; const l = Math.hypot(T[0], T[1]), m = l > 6 ? 6 / l : 1, a = damp(0.03, dt); s.p[0] += (T[0] * m - s.p[0]) * a; s.p[1] += (T[1] * m - s.p[1]) * a; s.roll *= 1 - a; s.up = Math.max(s.up, 0.5); if (this.fly2 <= 0) { this.fly2 = 0; if (q) this.off = [C[0] + s.p[0] - q[0], C[2] + s.p[1] - q[2]]; } T = s.p.slice(); } const r = Math.hypot(T[0], T[1]), R = 6.5; if (r > R) { T[0] *= R / r; T[1] *= R / r; } const D = [T[0] - s.p[0], T[1] - s.p[1]], d = Math.hypot(D[0], D[1]); s.lean = [lerp(s.lean[0], D[0], damp(0.02, dt)), lerp(s.lean[1], D[1], damp(0.02, dt))]; s.up = Math.max(0, s.up - dt / 0.10); this.phase = 'pull';
      const lb = this.toBowl(s.p[0], s.p[1]), dep = w.depth(lb[0], lb[1]), thick = 0.65 + 0.35 * clamp(dep / 3, 0, 1.6), slack = lerp(0.25, 1.55, st) * thick; // it does not move until you lean on it
      if (d > slack && s.up < 0.6) { speed = Math.min(60, (d - slack) * lerp(19, 6.5, st) / thick); let go = Math.min(speed * dt, d - slack * 0.8); this.path += go; const e = [D[0] / d, D[1] / d], n = Math.max(1, Math.ceil(go / 0.35)); for (let i = 0; i < n; i++) { const h = go / n; s.p[0] += e[0] * h; s.p[1] += e[1] * h; this.stroke(e, h); } const k = Math.exp(-go / 7); this.off[0] *= k; this.off[1] *= k; }
    } else if (this.phase === 'lift') { // half a second that belongs to the spoon: up, over, and what it carries goes down in front
      const t0 = this.liftT; this.liftT += dt; const k0 = smooth(0, 0.42, t0), k = smooth(0, 0.42, this.liftT), o = this.op; if (o) { const q = clamp((o.L - 1.5) / 6), go = Math.min(s.v * dt * 0.5, 0.25); if (Math.hypot(s.p[0] + s.lean[0] * 0.02, s.p[1]) < 6.4 && go > 0.005 && t0 < 0.2) { const l = Math.hypot(this.dirW[0], this.dirW[1]) || 1; s.p[0] += this.dirW[0] / l * go; s.p[1] += this.dirW[1] / l * go; this.stroke([this.dirW[0] / l, this.dirW[1] / l], go); } o.roll = 2.5 * q * k; o.soft = lerp(0.4, 1.5, k); const l = this.toBowl(s.p[0], s.p[1]); if (k > k0) w.lay(l[0] - o.dx * lerp(1, 4.2, k), l[1] - o.dz * lerp(1, 4.2, k), (k - k0) / Math.max(0.02, 1.001 - k0)); w.moving = 0.8; w.dirty = true; }
      s.up = 0.9 * k; s.roll = k; s.lean = [s.lean[0] * Math.pow(0.02, dt), s.lean[1] * Math.pow(0.02, dt)]; if (this.liftT >= 0.42) { const big = o && o.L > 3.5; this.endOp(true); this.phase = 'back'; this.air = 0; if (big && !f.down) { this.yawTo -= NOTCH; this.notched = false; } }
    } else if (this.phase === 'back') { this.air = (this.air || 0) + dt; const k = damp(0.075, dt); s.p[0] += (HOME[0] - s.p[0]) * k; s.p[1] += (HOME[1] - s.p[1]) * k; s.up += ((this.air < 0.38 ? 0.9 : 0.06) - s.up) * damp(0.05, dt); s.roll += -s.roll * damp(0.08, dt); s.lean = [s.lean[0] * Math.pow(0.02, dt), s.lean[1] * Math.pow(0.02, dt)]; if (this.air > 0.8) this.phase = 'wait'; }
    else if (this.phase === 'wait') { const want = 0.06 - (this.sag || 0); s.up += (want - s.up) * damp(0.3, dt); }
    s.v = lerp(s.v, speed, damp(0.03, dt)); if (speed > 0.6) { const lb = this.toBowl(s.p[0], s.p[1]); g.audio.bowl.fold({ speed: clamp(speed / 22), stiff: st, dry: w.under }); g.audio.bowl.scrape(clamp(speed / 26) * smooth(2.2, 0.8, w.depth(lb[0], lb[1]))); }
    // the bowl turns a notch by itself, and the dough with it
    const dy = this.yawTo - this.yaw; if (Math.abs(dy) > 1e-4) { this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), Math.max(0.12, Math.abs(dy) * 9) * dt * (this.turnFast ? 3 : 1)); if (!this.notched && Math.abs(this.yawTo - this.yaw) < 0.10) { this.notched = true; g.audio.bowl.notch(0.6); } w.place(C, this.yaw); }
    this.foldT += dt; if ((w.folded >= 3.5 || this.foldT > 40) && !this.ready) { this.ready = true; } if (this.ready && !this.wasReady && !f.down && this.phase === 'wait') { this.wasReady = true; g.cam.to({ ...CLOSE, at: [C[0] - 1.6, 3.7, C[2] - 0.1], w: 25, h: 15.6, yaw: 0.33, tall: { w: 18.5, h: 26, pitch: 1.05, rise: -0.05 } }, 2.6); g.tell('It is dough now. Fold as long as you like; the tray waits on the left.'); }
    this.flecks(dt); this.poseSpoon(dt);
  }
  /** One small step of the spoon along e (world), h cm. */
  stroke(e, h) {
    const w = this.g.bowl, s = this.sp, l = this.toBowl(s.p[0], s.p[1]), d = this.toBowl(e[0], e[1]); this.dirW = this.dirW ? [lerp(this.dirW[0], e[0], 0.12), lerp(this.dirW[1], e[1], 0.12)] : e.slice(); let o = this.op; if (o) { const al = (l[0] - o.x) * o.dx + (l[1] - o.z) * o.dz, off = Math.abs(-(l[0] - o.x) * o.dz + (l[1] - o.z) * o.dx); if (d[0] * o.dx + d[1] * o.dz < 0.35 || off > 2.6) { if (o.L > 1.2) { this.endOp(false); o = null; } else { w.ops.pop(); w.op = null; this.op = o = null; } } else o.L = Math.max(o.L, al); }
    if (!o) { this.op = o = w.pull(l[0] - d[0] * h, l[1] - d[1] * h, d[0], d[1]); this.n0 = w.folded; } if (s.up < 0.6) for (const e of this.clods.list) if (e.l) { const d = Math.hypot(e.l[0] - l[0], e.l[2] - l[1]); if (d < 2.8) e.to -= h * 0.30 * (1.2 - d / 2.8); } w.plough(l[0], l[1], h, smooth(0.6, 0, s.up) * lerp(0.25, 1, smooth(6.6, 2.8, l[0] * o.dx + l[1] * o.dz))); w.count(clamp((o.L - 0.8) / 8.2) * 0.75);
  }
  poseSpoon(dt) {
    const g = this.g, w = g.bowl, s = this.sp, r = Math.hypot(s.p[0], s.p[1]), lb = this.toBowl(s.p[0], s.p[1]), floor = BOWL_IN.floor + (BOWL_IN.h - BOWL_IN.floor) * Math.pow(clamp((r - 2.5) / 7.9), 2.4), top = w.at(lb[0], lb[1]); const y0 = floor + 2.3, y1 = Math.max(top, 3.2) + 4.6, y = lerp(y0, y1, smooth(0, 1, s.up)); s.y = lerp(s.y, y, damp(0.018, dt || 0.016));
    // the hand is low on the right, out of the picture. It answers at once; the head follows when the dough lets it
    const L = s.lean, wr = this.wr = lerp(this.wr || 0, this.wrist || 0, damp(0.03, dt || 0.016)), hand = [13 + L[0] * 2.6 - 1.2 * wr, 20.5 - 0.9 * wr - Math.hypot(L[0], L[1]) * 0.5, 17.5 - 0.3 * Math.max(0, s.p[1]) + L[1] * 2.6 + 0.6 * wr], ax = v3.norm(v3.sub(hand, [s.p[0], s.y, s.p[1]])); // which way the hollow faces: against the pull, then over
    let face = v3.sub([0.10, 0.12, 1], v3.mul(ax, v3.dot([0.10, 0.12, 1], ax))); face = v3.norm(face); const Q = basis(ax, face), roll = 0.25 + 1.5 * smooth(0, 1, s.roll) + 0.10 * noise1(g.t * 0.6, 3); const q = quat.mul(quat.axis(ax, roll), Q); this.spoon.model = m4.trs([C[0] + s.p[0], s.y, C[2] + s.p[1]], q); this.spoon.bound = [C[0] + s.p[0] + ax[0] * 14, s.y + ax[1] * 14, C[2] + s.p[1] + ax[2] * 14, 19];
    const u = this.spoonMat.uniforms; u.uCaked = smooth(0, 5, w.folded + (this.op ? 0.6 : 0)) * lerp(1, 0.6, w.over); u.uWetTo = 2.0; const c = w.doughColour; if (c) u.uDoughC = c;
  }

  update(dt, active) {
    const g = this.g, w = g.bowl; if (this.leaving > 0) { this.leaving -= dt; const s = this.sp; s.up = Math.min(2.2, s.up + dt * 3); s.p[0] += dt * 26; s.p[1] += dt * 14; this.poseSpoon(dt); if (this.leaving <= 0) this.show(false); }
    if (this.puffs.list.length || this.puffs.inst.count) this.puffs.update(dt); if (this.clods.awake || this.clods.dirty) this.clods.update(dt);
    if (active) { if (this.st === 'add') { this.flour(dt); this.chocolate(dt); if (this.floured && this.chocced && !g.finger.down && this.gone > 0.3) this.begin2(); } else if (this.st === 'fold') { if (this.gone < 1) this.flour(dt); if (this.back > 0) this.chocolate(dt); this.fold(dt); } }
    if (active || w.moving > 0) w.step(dt);
  }
  idle(t) {
    this.sag = this.st === 'fold' && t > 4 ? 0.16 * smooth(4, 7, t) : (this.sag || 0) * 0.9; if (t < 0.1) this.nextIdle = 4.2; if (t < this.nextIdle) return; this.nextIdle = t + 5; if (this.st !== 'add') return;
    if (!this.floured && !this.flow) { this.jolt = 0.07; this.crumble(9); this.g.audio.bowl.flour(0.06); } else if (!this.chocced && !this.back) this.nudge = 1.6;
  }
  leave() {
    const g = this.g, w = g.bowl, b = g.batch; if (this.op) this.endOp(false); this.hold = null; if (this.st === 'add') { this.st = 'off'; this.show(false); this.liftBoard(0); this.fly = []; return; } w.live = true; w.left = b.left = DOUGH_G; this.st = 'off'; this.cup.visible = this.fill.visible = false; this.liftBoard(0); this.leaving = 0.5; this.grab = { pos: [C[0], 6, C[2]], r: 10 };
  }
  settle(batch) { super.settle(batch); this.show(false); this.ready = true; }

  *bot(style) {
    const g = this.g, F = g.finger, W = g.w, H = g.h, wait = function* (s) { const t = g.t + s; while (g.t < t) yield; }, drag = function* (a, b, sec) { F.fake('down', a[0] * W, a[1] * H); yield; const t0 = g.t; for (;;) { const k = clamp((g.t - t0) / sec), e = k * k * (3 - 2 * k); F.fake('move', lerp(a[0], b[0], e) * W, lerp(a[1], b[1], e) * H); yield; if (k >= 1) break; } F.fake('up', b[0] * W, b[1] * H); yield; };
    const sp = { good: 1, fast: 0.5, slow: 2.2, silly: 0.7 }[style] || 1, R = rng(4); yield* wait(style === 'fast' ? 0.2 : 1.4);
    if (style === 'silly') { yield* drag([0.7, 0.8], [0.2, 0.7], 0.5); yield* wait(0.3); yield* drag([0.2, 0.2], [0.9, 0.3], 0.3); yield* drag([0.9, 0.3], [0.86, 0.3], 0.3); yield* drag([0.9, 0.3], [0.2, 0.5], 0.15); }
    else { yield* drag([0.86, 0.24], [0.45, 0.45], 0.9 * sp); yield* wait(1.0 * sp); yield* drag([0.88, 0.70], [0.35, 0.60], 0.9 * sp); }
    for (let k = 0; k < 400 && this.st !== 'fold'; k++) { yield; if (k > 90 && k % 60 === 0) yield* drag([0.88, 0.70], [0.3, 0.60], 0.6); } yield* wait(0.9);
    const n = { good: 12, fast: 14, slow: 5, silly: 30 }[style] || 12; for (let i = 0; i < n; i++) { if (style === 'silly') { const a = [R(), R()], b = [R() * 1.4 - 0.2, R() * 1.4 - 0.2]; yield* drag(a, b, R.range(0.05, 0.6)); if (i % 5 === 0) { F.fake('down', W / 2, H / 2); for (let k = 0; k < 40; k++) { F.fake('move', W * (0.5 + 0.3 * Math.cos(k * 0.4)), H * (0.5 + 0.3 * Math.sin(k * 0.4))); yield; } F.fake('up', W / 2, H / 2); yield; } } else { yield* drag([0.52 + R.range(-0.04, 0.04), 0.24], [0.50 + R.range(-0.06, 0.06), 0.84], 0.75 * sp); yield* wait(style === 'fast' ? 0.25 : 0.85); } }
    yield* wait(0.8);
  }
}
/** Rotation that takes x to a and y to b (b square to a). */
function basis(a, b) { const c = v3.cross(a, b), m = [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]], t = m[0] + m[4] + m[8]; if (t > 0) { const s = Math.sqrt(t + 1) * 2; return quat.norm([(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]); } if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return quat.norm([s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]); } if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return quat.norm([(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]); } const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; return quat.norm([(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]); }
