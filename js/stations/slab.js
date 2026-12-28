// slab.js: being rude to some chocolate. Slide to place the knife, draw down to lean on it. Slowly it creaks and parts a clean block;
// stab, and it bursts. Loose pieces can be pushed, picked up and eaten; bare wood turns the board. The board itself (world/board.js)
// keeps the pieces and what the knife did to the wood.
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo, roundedBox } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, noise1, rng } from '../core/mathx.js';
import { BOARD, BOWL } from '../world/layout.js';
import { BOARD_TOP, BOARD_SIZE, SLAB_AT } from '../world/board.js';
import { WOOD } from '../world/stuff.js';
import { mould, MOULD } from '../sim/shards.js';

const PIVOT = [BOARD[0] + SLAB_AT[0], BOARD[2] + SLAB_AT[1]];          // the board turns around here
const AT = [BOARD[0] - 3.5, BOARD_TOP + 0.5, BOARD[2] + 0.4];   // what the lens looks at
const WORK = { at: AT, yaw: -0.10, pitch: 0.87, dist: 34, w: 17, h: 11, ap: 0.20, ex: 0.86, rise: 0.02, focus: [AT[0], BOARD_TOP + 0.7, AT[2] + 0.6], tall: { at: [AT[0] + 0.6, AT[1], AT[2]], w: 14.5, pitch: 1.15, rise: -0.02 } };
const LEAN = 0.31, HAND = [Math.sin(LEAN), Math.cos(LEAN)];      // which way the handle points, in plan (x, z): lower right in the picture
const TALL = 4.3, HOVER = 0.85 + 1.25, HEEL = 15.5, TIP = -25;   // blade height, how high it waits over the wood, and where it ends along its own length
const BITE = 0.026, FULL = 0.150;                                // how far down the finger goes (in screen widths of a phone, or heights of a wide screen) before it bites, and until it gives
const STAB = 1.75;                                               // finger speed, in the same measure per second, that is a stab

// Carbon steel that has been sharpened for thirty years: fine lines from the stone along the blade, a grey bloom, a bright ground edge.
// It mirrors what lies under it: uCover is the board seen from above, uPlace the board's place and turn.
const BLADE = `
uniform sampler2D uCover; uniform vec4 uPlace; uniform vec3 uMirror;
void surface(inout Surf s,in V v){ vec3 p=v.O; float edge=v.aux.x,h=v.aux.y; vec4 a=N3(vec3(p.x*0.035,p.y*0.05,0.3)),b=N3(vec3(p.x*0.11,p.y*0.17,0.7)); float g1=N3(vec3(p.x*0.045,p.y*2.7,p.z*0.4+0.2)).g,g2=N3(vec3(p.x*0.021+0.3,p.y*7.1,0.6)).r; float pat=smoothstep(0.35,0.75,a.r*0.65+b.r*0.4)*smoothstep(0.05,0.30,h);
  vec3 c=mix(vec3(0.72,0.715,0.70),vec3(0.56,0.565,0.575),pat); c*=0.95+0.5*(g1-0.5)+0.45*(g2-0.5); float ro=0.25+0.08*pat+0.16*(g1-0.5)+0.08*(g2-0.5); vec3 up=mat3(uModel)*vec3(0,1,0),al=mat3(uModel)*vec3(1,0,0); vec3 N=v.N+up*((g1-0.5)*0.055+(g2-0.5)*0.045);
  for(int i=0;i<3;i++){ float an=0.25+float(i)*0.33; vec2 q=mat2(cos(an),-sin(an),sin(an),cos(an))*p.xy; float l=abs(gn2(vec2(q.x*0.13+float(i)*5.0,q.y*1.9+float(i)*3.0))); float sc=smoothstep(0.013,0.0,l)*smoothstep(0.12,0.4,gn2(q*0.22+float(i)*9.0)); N+=up*sc*0.12; ro+=0.08*sc; }
  if(edge>0.5){ c=vec3(0.80,0.79,0.77); ro=0.15+0.10*g1; N=v.N+al*(N3(vec3(p.x*3.3,p.y*0.5,0.2)).g-0.5)*0.10; } else { float wet=smoothstep(0.34,0.10,p.y-0.25*b.r)*0.6; ro=mix(ro,0.12,wet); }
  s.N=normalize(N); s.Nd=v.N; s.metal=1.0; s.rough=clamp(ro,0.08,0.7); vec3 V=normalize(v.P-F_cam.xyz),R=reflect(V,s.N); float k=0.0; vec3 rad=vec3(0.0); 
  if(R.y<-0.02){ vec3 sun=F_lCol[0].rgb*max(F_lPos[0].y,0.0)*0.75+shIrr(vec3(0,1,0)); float ca=cos(uPlace.z),sa=sin(uPlace.z); float cv=0.0,on=0.0; vec3 w=vec3(0.0); for(int i=0;i<4;i++){ vec3 Q=normalize(R+(vec3(h31(ivec3(i,1,0)),h31(ivec3(i,2,0)),h31(ivec3(i,3,0)))-0.5)*ro*0.30); if(Q.y>-0.02) continue; float t=(uPlace.w+0.78-v.P.y)/Q.y; vec2 H=v.P.xz+Q.xz*max(t,0.0)-uPlace.xy; vec2 u=vec2(H.x*ca-H.y*sa,H.x*sa+H.y*ca)/vec2(${BOARD_SIZE[0].toFixed(1)},${BOARD_SIZE[2].toFixed(1)}); float c1=t>0.0?textureLod(uCover,u+0.5,0.0).r:0.0; float in1=step(max(abs(u.x),abs(u.y)),0.49); vec3 wd=uMirror; w+=mix(wd,vec3(0.062,0.030,0.019)*0.9+0.012,c1)*in1; on+=in1; } rad=w*0.25*sun; rad=mix(rad,vec3(dot(rad,vec3(0.3,0.55,0.15))),0.45); k=on*0.25*smoothstep(0.02,0.16,-R.y)*0.80; }
  float str=0.55+0.9*(g1-0.5)+0.8*(g2-0.5); s.emit=rad*c*k*0.45+vec3(0.80,0.92,1.08)*shIrr(vec3(0,1,0)).g*c*sat(str)*(0.10+0.42*h*h*h); s.albedo=c*(1.0-0.85*k); s.spec=0.5; }`;

function bladeGeo() {
  const g = new Geo(), n = 90, S = [[0, 0.004, 1], [0.085, 0.020, 1], [0.085, 0.020, 0], [1.2, 0.052, 0], [2.8, 0.088, 0], [3.95, 0.118, 0], [4.22, 0.120, 0], [4.3, 0.098, 0]]; // height over the edge, half thickness, ground edge?
  const low = x => { const t = clamp((-9 - x) / 16, 0, 1); return 0.10 * smooth(4, -9, x) * 0 + 3.4 * Math.pow(t, 2.3); }, high = x => { const t = clamp((-14 - x) / 11, 0, 1); return TALL - 0.9 * t * t; }; // belly towards the tip, spine dropping to meet it
  for (const sd of [1, -1]) for (let k = 0; k < S.length - 1; k++) { if (S[k][0] === S[k + 1][0]) continue; const a = S[k], b = S[k + 1], base = g.n, ny = -(b[1] - a[1]), nz = b[0] - a[0], l = Math.hypot(ny, nz), N = [0, ny / l, sd * nz / l]; for (let i = 0; i <= n; i++) { const x = lerp(HEEL, TIP, i / n), lo = low(x), hi = high(x), taper = 1 - 0.45 * clamp((HEEL - x) / (HEEL - TIP), 0, 1); for (const q of [a, b]) { const y = q[0] < 0.5 ? lo + q[0] : lerp(lo, hi, q[0] / TALL); g.vert([x, y, sd * q[1] * taper], N, [x, y], [q[2] && a[2] ? 1 : 0, q[0] / TALL, 0, 0]); } } for (let i = 0; i < n; i++) { const p = base + i * 2; sd > 0 ? g.quad(p, p + 2, p + 3, p + 1) : g.quad(p, p + 1, p + 3, p + 2); } }
  const base = g.n; for (let i = 0; i <= n; i++) { const x = lerp(HEEL, TIP, i / n), taper = 1 - 0.45 * i / n; for (const sd of [1, -1]) g.vert([x, high(x), sd * 0.098 * taper], [0, 1, 0], [x, TALL], [0, 1, 0, 0]); } for (let i = 0; i < n; i++) { const p = base + i * 2; g.quad(p, p + 1, p + 3, p + 2); } // the spine
  const h = g.n; [[0, 0.004], [TALL, 0.1], [TALL, -0.1], [0, -0.004]].forEach(([y, z]) => g.vert([HEEL, y, z], [1, 0, 0], [HEEL, y], [0, y / TALL, 0, 0])); g.quad(h, h + 3, h + 2, h + 1); return g;
}

export class Slab extends Station {
  build() {
    const g = this.g; this.about = 'A slab of dark chocolate lies on a board, with a heavy knife over it. Slide sideways to place the knife, draw down to lean on it.'; this.grab = { pos: [BOARD[0] + SLAB_AT[0], BOARD_TOP + 0.4, BOARD[2] + SLAB_AT[1]], r: 7.5 };
    this.steel = new Material('knifesteel', BLADE, { uniforms: { uCover: g.board.cover, uPlace: [BOARD[0], BOARD[2], 0, BOARD_TOP], uMirror: [0.105, 0.062, 0.036] }, noEnv: true }); this.grip = new Material('knifegrip', WOOD, { uniforms: { uWoodA: [0.075, 0.034, 0.020], uWoodB: [0.022, 0.011, 0.008], uUse: 0 }, noEnv: true });
    this.knife = this.add(new Item(bladeGeo().build(), this.steel, { name: 'knife', visible: false })); const hg = new Geo().add(roundedBox([15, 2.7, 1.9], 0.72, 5), m4.trs([HEEL + 8.6, 3.1, 0], quat.axis([0, 0, 1], -0.05))); this.hilt = this.add(new Item(hg.build(), this.grip, { name: 'hilt', visible: false }));
    this.handle = () => { const s = this.line(); const L = g.board.local(s.x, s.z), d = g.board.ldir(-HAND[0], -HAND[1]), U = g.board.under(L[0], L[1], d[0], d[1]); let t = 0, m = 0; for (const h of U.hits) if (h[2] - h[1] > m) { m = h[2] - h[1]; t = (h[1] + h[2]) / 2; } return [s.x - HAND[0] * t, BOARD_TOP + this.y + 0.8, s.z - HAND[1] * t]; };
    this.n = [HAND[1], -HAND[0]]; this.s = 0; this.sT = 0; this.y = HOVER; this.vy = 0; this.pose = { pitch: 0, roll: 0, vp: 0, vr: 0 }; this.reset();
  }
  reset() { this.mode = 'away'; this.away = 1; this.drag = null; this.load = 0; this.t1 = 0; this.vd = 0; this.spin = 0; this.held = null; this.meal = null; this.eatenAny = false; this.stabbed = false; this.dip = 0; this.ticks = null; this.ready = false; this.under = null; this.glide = 0; }
  begin(batch) { this.reset(); this.g.board.whole(); this.R = rng(batch.seed ^ 0x51ab7); this.show(false); }
  settle(batch) { super.settle(batch); this.show(false); this.mode = 'away'; }

  enter() {
    const g = this.g, b = g.batch; if (!b.pieces.length && g.board.sim.list.length) g.board.sync(b); this.show(true); this.mode = 'hover'; this.away = 1; this.s = this.sT = 0.6; this.y = HOVER; this.ready = b.cuts >= 3;
    this.toward = [BOWL[0] + (g.w < g.h ? 8.8 : 7), 8.5, BOWL[2] + 2]; this.calm = 6; /* people stop to choose a cut: leave them be, and then show no more of the bowl than its near side */ g.cam.to(WORK, 1.5); this.work = g.cam.shot; g.r.camera.aoRadius = 1.3; g.r.camera.aoStrength = 1.7;
    const d = g.setDay(b.day, { center: [AT[0] + 1, BOARD_TOP, AT[2]], extent: 15 }), L = g.r.lights[0]; L.pos = v3.norm([d.sun[0] - 0.08, d.sun[1] + 0.06, d.sun[2] + 0.16]); L.color = v3.mul(d.col, 0.86); L.radius = 0.010; this.shades(false); g.lamp({ color: [0, 0, 0] }); g.audio.room.at('board'); g.relight();
  }
  /** The bowl stands between the sun and the board. Its shadow would lie across half the slab, so while you cut it throws none. */
  shades(on) { const w = this.g.bowl; for (const i of [w.item, w.full]) if (i) i.noShadowFrom = on ? undefined : 0; }
  leave() { const g = this.g; this.shades(true); this.letGo(); this.drag = null; this.load = 0; this.mode = 'leaving'; g.board.sim.blade = null; g.board.pieces.mat.uniforms.uStress = [0, 0, 0, 0]; g.r.camera.aoRadius = 4; g.r.camera.aoStrength = 1.5; g.r.lights[0].radius = 0.018; g.board.sync(g.batch); }

  // ---------------------------------------------------------------- where the blade is
  /** A point of the blade's line on the wood, in world cm. The blade always lies the same way; it is the board that turns. */
  line(s = this.s) { const r = this.g.cam.right || [1, 0, 0]; return { x: AT[0] + r[0] * s, z: AT[2] + r[2] * s }; }
  /** How far along the picture the blade has to go to pass through a place. */
  through(x, z) { const r = this.g.cam.right || [1, 0, 0], n = this.n; return ((x - AT[0]) * n[0] + (z - AT[2]) * n[1]) / (r[0] * n[0] + r[2] * n[1]); }
  look(s = this.s) { const B = this.g.board, p = this.line(s), L = B.local(p.x, p.z), d = B.ldir(-HAND[0], -HAND[1]); const U = B.under(L[0], L[1], d[0], d[1]); U.x = L[0]; U.z = L[1]; U.dx = d[0]; U.dz = d[1]; return U; }
  /** Is this finger on the blade? */
  onBlade(f) { const { o, d } = f.ray(), p = this.line(), n = this.n, k = d[0] * n[0] + d[2] * n[1]; if (Math.abs(k) < 1e-4) return false; const t = ((p.x - o[0]) * n[0] + (p.z - o[2]) * n[1]) / k; if (t < 0) return false; const y = o[1] + d[1] * t - BOARD_TOP - this.y; return y > -0.7 && y < TALL + 0.5; }
  get M() { return Math.min(this.g.w, this.g.h); }

  // ---------------------------------------------------------------- the finger
  down(f) {
    const g = this.g, B = g.board; this.dip = 0; if (this.meal) this.swallow(); if (this.onBlade(f)) return this.takeKnife(f, false); const G = f.onY(BOARD_TOP + 0.6); if (!G) return; const [x, z] = B.local(G[0], G[2]); let best = null, m = 0.45; for (const b of B.sim.list) { if (B.sim.inside(b, x, z)) { if (!best || best.y < b.y || m > 0) { best = b; m = 0; } } else { const d = Math.hypot(b.x - x, b.z - z) - b.r * 0.75; if (d < m && m > 0) { best = b; m = d; } } }
    if (best && best.area >= 8) return this.takeKnife(f, true); if (best) return this.pick(f, best, x, z); this.drag = 'board'; this.gx = G[0]; this.gz = G[2]; this.pull = 0;
  }
  takeKnife(f, come) { this.drag = 'knife'; this.mode = this.mode === 'through' ? 'through' : 'hold'; this.yTop = f.y; this.fx = f.x; if (come) { const G = f.onY(BOARD_TOP + 0.85); this.sT = clamp(this.through(G[0], G[2]), -6.5, 6.5); } else this.sT = this.s; this.s0 = this.sT; this.vd = 0; }
  pick(f, b, x, z) { const c = Math.cos(b.a), s = Math.sin(b.a), u = x - b.x, w = z - b.z; let p = [u * c - w * s, u * s + w * c]; const l = Math.hypot(...p); if (l > b.r * 0.8) p = p.map(q => q * b.r * 0.8 / l); this.drag = 'piece'; this.held = b; b.held = { p, x, z, y: 0 }; b.warm = 0; this.g.board.sim.wake(b); b.ux += 1.2; this.g.board.sim.awake = 1; }
  move(f, dx, dy) {
    const g = this.g; if (this.drag === 'knife') { if (this.mode === 'hold' || this.mode === 'through') { this.s0 += dx * g.cam.cmPerPx; this.s0 = clamp(this.s0, -6.8, 6.8); } if (f.y < this.yTop) this.yTop = f.y; }
    else if (this.drag === 'board') { const G = f.onY(BOARD_TOP); if (!G) return; const x = G[0] - PIVOT[0], z = G[2] - PIVOT[1], ex = G[0] - this.gx, ez = G[2] - this.gz; this.pull += clamp((z * ex - x * ez) / Math.max(x * x + z * z, 20), -0.5, 0.5); this.gx = G[0]; this.gz = G[2]; }
    else if (this.drag === 'piece') { this.carry(f); if (f.y > g.h - 5 && dy > 0) this.eat(); }
  }
  up(f) { if (this.drag && this.g.cam.shot !== this.work) { this.g.cam.to(WORK, 1.2); this.work = this.g.cam.shot; } /* back to the board, if the lens had drifted off to the bowl */ if (this.drag === 'piece' && f.y > this.g.h * 0.95) this.eat(); this.letGo(); if (this.drag === 'knife' && (this.mode === 'hold' || this.mode === 'bite')) this.mode = 'hover'; this.drag = null; }
  letGo() { const b = this.held, B = this.g.board; if (!b) return; this.held = null; b.held = null; B.sim.wake(b); if (b.y < 0.05) { const v = Math.hypot(b.vx, b.vz); if (v > 40) { b.vx *= 40 / v; b.vz *= 40 / v; } } if (b.touch && b.touch[2] > 0.35) { const a = this.R() * 6.283, q = b.r * 0.5, x = b.x + Math.cos(a) * q, z = b.z + Math.sin(a) * q; B.stamp([[x, z, x + Math.cos(a) * 0.9, z + Math.sin(a) * 0.9], [2, 0.24, b.touch[2] * 0.75, a * 9]]); } }
  /** The held piece goes where the finger is; towards the bottom of the picture it comes up to meet you. */
  carry(f) { const b = this.held; if (!b || !b.held) return; const H = b.held, k = smooth(0.70, 0.97, f.y / this.g.h); H.y = k * 5; const G = f.onY(BOARD_TOP + b.thick + H.y); if (!G) return; const p = this.g.board.local(clamp(G[0], AT[0] - 13, AT[0] + 14), clamp(G[2], BOARD[2] - 9.5, 40)); H.x = p[0]; H.z = p[1]; }
  eat() { const b = this.held; if (!b || this.meal) return; const g = this.g; this.meal = { b, t: 0 }; this.held = null; this.drag = null; g.audio.slab.eat(b.area); g.buzz(14); this.eatenAny = true; this.ready = true; const p = this.g.board.ldir(0, 1); b.held.x = b.x + p[0] * 22; b.held.z = b.z + p[1] * 22; b.held.y = 9; }
  swallow() { const B = this.g.board, b = this.meal.b; this.meal = null; B.sim.drop(b); B.sync(this.g.batch); this.g.tell(B.sim.list.length ? 'You ate a piece.' : 'You ate all of it.'); }

  // ---------------------------------------------------------------- the cut
  give(stab) {
    const g = this.g, B = g.board, U = this.look(), len = U.hits.reduce((s, h) => s + h[2] - h[1], 0), clean = stab ? 0 : 1 - smooth(0.32, 1.25, this.vb), force = clamp(stab ? 0.55 + 0.45 * smooth(STAB, 4.5, this.vb) : 0.25 + 0.35 * smooth(0, 7, U.size) + 0.3 * (1 - clean));
    const f = g.finger, G = this.hitAt || f.onY(BOARD_TOP + 0.6), I = G ? B.local(G[0], G[2]) : [U.x, U.z], t = (I[0] - U.x) * U.dx + (I[1] - U.z) * U.dz; const r = B.chop({ x: U.x, z: U.z, dx: U.dx, dz: U.dz, ix: U.x + U.dx * t, iz: U.z + U.dz * t, clean, stab, force }); this.mode = 'through'; this.t1 = 0; this.landed = false; this.vy = -260; this.cutForce = force; this.mark = U; B.sim.blade = { x: U.x, z: U.z, nx: -U.dz, nz: U.dx, half: 0.045 };
    if (r.size > 0.04) { g.batch.cuts++; if (stab) { this.stabbed = true; g.audio.slab.stab(force); g.audio.slab.snap({ size: r.size, clean: 0, force }); } else g.audio.slab.snap({ size: r.size, clean, force }); if (r.dust) g.audio.slab.skitter(r.dust, stab ? 0.8 : 0.25 + 0.4 * (1 - clean)); g.cam.shake = Math.max(g.cam.shake, 0.012 + 0.055 * force * (stab ? 1.3 : clamp(len / 6, 0.3, 1))); g.buzz(stab ? 22 : 10); this.pose.vr += (stab ? 1.4 : 0.6) * (this.R() < 0.5 ? -1 : 1); this.pose.vp -= stab ? 0.8 : 0.35; this.scar = 1; }
    this.lastSize = r.size; this.load = 0; B.sync(g.batch); if (g.batch.cuts >= 3 || this.stabbed) this.ready = true; if (g.batch.cuts === 1) g.tell('The chocolate broke. Cut again, or drag a piece off the bottom of the picture to eat it.');
  }
  update(dt, active) {
    const g = this.g, B = g.board, f = g.finger, P = this.pose; if (this.mode === 'away') { if (B.sim.awake || B.bits.awake) B.update(dt); return; }
    // ---- the board swings under the finger, heavily
    if (this.drag === 'board') { const w = this.pull * 14; this.spin += (w - this.spin) * (1 - Math.exp(-dt * 26)); this.pull -= this.spin * dt; } else this.spin *= Math.exp(-dt * 4.5); if (Math.abs(this.spin) < 0.004 && this.drag !== 'board') this.spin = 0; if (this.spin) { B.turn(B.yaw + this.spin * dt); g.audio.slab.turn(clamp(Math.abs(this.spin) / 2.5)); }
    // ---- a piece in the hand
    if (this.held) { this.carry(f); const b = this.held; b.warm += dt; if (b.warm > 1.1) { const k = clamp((b.warm - 1.1) / 2.6), old = b.touch ? b.touch[2] : 0; b.touch = [b.held.p[0] + b.at[0], b.held.p[1] + b.at[1], Math.max(old, k), 0.3 + b.seed]; } }
    if (this.meal && (this.meal.t += dt) > 0.17) this.swallow();
    // ---- the knife
    const v0 = this.vd; this.vd = Math.max(f.down && this.drag === 'knife' ? f.vy / this.M : 0, v0 * Math.exp(-dt / 0.10)); const lean = this.drag === 'knife' ? (f.y - this.yTop) / this.M : 0; let goal = HOVER, stiff = 5; const s1 = this.s;
    if (this.mode === 'hold') { this.sT = this.s0; if (lean > 0.008) this.sT = lerp(this.sT, this.s, clamp(lean / BITE)); }
    if (this.mode === 'hold' || this.mode === 'hover') this.s += (this.sT - this.s) * (1 - Math.exp(-dt / 0.050)); const U = this.mode === 'leaving' ? null : this.under = this.look(), rest = U ? U.y : 0; const sv = (this.s - s1) / Math.max(dt, 1e-3);
    if (this.mode === 'hold') {
      goal = Math.max(rest, 0) + 0.02; stiff = 9; const on = this.y < rest + 0.06 && U.size > 0.05; if (on && !this.touching) { this.touching = true; g.audio.slab.rest(0.35); P.vp += 0.10; } if (this.y > rest + 0.3) this.touching = false; if (on && Math.abs(sv) > 0.4) { g.audio.slab.knife(Math.abs(sv)); this.tick(U, sv); }
      if (lean > BITE) { this.vb = this.vd; const stab = this.vd > STAB; if (stab || this.y < rest + 0.10) { this.mode = 'bite'; this.t1 = 0; this.stab = stab; const p = f.onY(BOARD_TOP + 0.6), q = this.line(); if (p) { const t = (p[0] - q.x) * -HAND[0] + (p[2] - q.z) * -HAND[1] - 1.2; this.hitAt = [q.x - HAND[0] * t, 0, q.z - HAND[1] * t]; } this.sd = this.R() * 30; } else stiff = 16; }
    }
    if (this.mode === 'bite') {
      this.t1 += dt; this.vb = Math.max(this.vb, this.vd); if (this.vd > STAB) this.stab = true; const S = clamp(0.62 + 0.075 * U.size, 0.62, 1.12), want = clamp((lean - BITE) / (FULL * S), 0, 1.05); this.load += (want - this.load) * (1 - Math.exp(-dt / 0.035)); if (lean < BITE * 0.5) { this.mode = 'hold'; this.load = 0; }
      const L = this.load, empty = U.size < 0.05; goal = rest - 0.02 - 0.07 * L * L + 0.004 * noise1(this.t * 40, 3) * L; stiff = 14; if (!empty) g.audio.slab.load(L); if (L > 0.55 && this.R() < dt * 9 * L && U.hits.length) { const h = U.hits[Math.floor(this.R() * U.hits.length)], t = lerp(h[1], h[2], this.R()); B.spray(U.x + U.dx * t, U.z + U.dz * t, 1, 0.22, 0.05); }
      if (this.stab) { this.vy = -330; if (this.y <= rest + 0.12) this.give(true); } else if (empty || (L > 0.975 && this.t1 > 0.06)) this.give(false);
    }
    if (this.mode === 'through') {
      this.t1 += dt; if (this.y <= 0.004) { this.y = 0; if (!this.landed) { this.landed = true; g.audio.slab.tap(clamp(0.25 + this.cutForce)); const m = this.mark, H = m.hits, R = () => this.R(), a = (H.length ? Math.min(...H.map(h => h[1])) : -3) - 0.2 - R() * 1.1, e = (H.length ? Math.max(...H.map(h => h[2])) : 3) + 0.1 + R() * 0.9, q = (R() - 0.5) * 0.22; /* the edge is a little curved: it only marks the wood where it bottoms out */ B.stamp([[m.x + m.dx * a - m.dz * q, m.z + m.dz * a + m.dx * q, m.x + m.dx * e + m.dz * q, m.z + m.dz * e - m.dx * q], [1, 0.050, 0.16 + 0.26 * this.cutForce, R() * 50]]); } } goal = 0; stiff = 0; if (this.t1 > 0.46) { B.sim.blade = null; this.mode = this.drag === 'knife' ? 'hold' : 'hover'; if (this.drag === 'knife') { this.yTop = f.y; this.s0 = this.sT = this.s; this.lifting = 0.34; } this.touching = false; this.vd = 0; }
    }
    if (this.lifting > 0) { this.lifting -= dt; goal = HOVER * 0.8; if (lean > BITE * 1.5) this.lifting = 0; }
    if (this.mode === 'hover') { if (this.dip > 0) { this.dip -= dt; const k = this.dip; if (k > 0.55) { goal = rest; stiff = 1.6; if (this.y < rest + 0.03 && !this.tapped) { this.tapped = true; g.audio.slab.rest(0.18); P.vp += 0.12; } } } if (this.held || this.drag === 'board') goal = HOVER + 1.1; goal += 0.03 * Math.sin(this.t * 0.9); if (rest > 1.2) goal += rest - 0.85; }
    if (stiff > 0) { const w = stiff * 6.283, n = Math.max(1, Math.ceil(dt * w / 0.4)), h = dt / n; for (let i = 0; i < n; i++) { this.vy += (w * w * (goal - this.y) - 2 * w * this.vy) * h; this.y += this.vy * h; } if (this.mode === 'hold' && this.y < rest) { this.y = rest; this.vy = Math.max(0, this.vy); } } else { this.vy -= 1500 * dt; this.y = Math.max(0, this.y + this.vy * dt); if (this.y === 0) this.vy = 0; }
    // the hand has give in it: the blade rocks and leans a little, and rings for a moment after it lands
    const pT = this.mode === 'bite' ? 0.012 + 0.030 * this.load : this.mode === 'through' ? 0 : 0.030, rT = this.mode === 'bite' ? 0.020 * this.load : clamp(sv * 0.004, -0.05, 0.05), hh = Math.min(dt, 0.05) / 4; for (let i = 0; i < 4; i++) { P.vp += (-900 * (P.pitch - pT) - 26 * P.vp) * hh; P.pitch += P.vp * hh; P.vr += (-1400 * (P.roll - rT) - 22 * P.vr) * hh; P.roll += P.vr * hh; }
    if (this.mode === 'leaving') { this.away += dt * 2.6; if (this.away >= 1) { this.show(false); this.mode = 'away'; } } else this.away = Math.max(0, this.away - dt * 1.5); this.draw();
    // ---- strain you can see
    const u = B.pieces.mat.uniforms; if (this.load > 0.01 && this.mode === 'bite') { const p = this.line(); u.uCut = [p.x, p.z, this.n[0], this.n[1]]; u.uStress = [this.load, smooth(0.3, 1.4, this.vb), this.sd, 0]; } else if (u.uStress[0]) u.uStress = [0, 0, 0, 0];
    B.update(dt); if (B.sim.rub > 0.5) g.audio.slab.sweep(clamp(B.sim.rub / 60)); if (!this.ready && this.t > 25) this.ready = true;
  }
  /** The edge drops over the lines of the mould as it slides. */
  tick(U, v) { let k = 0; for (const [b, t0, t1] of U.hits) { const c = Math.cos(b.a), s = Math.sin(b.a), t = (t0 + t1) / 2, px = U.x + U.dx * t - b.x, pz = U.z + U.dz * t - b.z, x = px * c - pz * s + b.at[0], z = px * s + pz * c + b.at[1]; for (const l of MOULD.x) if (x > l) k++; for (const l of MOULD.z) if (z > l) k += 100; } if (this.ticks !== null && k !== this.ticks) { this.g.audio.slab.line(clamp(0.25 + Math.abs(v) / 40)); this.vy -= 2.2; this.pose.vr += Math.sign(v) * 0.25; } this.ticks = k; }
  draw() {
    const p = this.line(), a = this.away * this.away, P = this.pose, base = quat.axis([0, 1, 0], -Math.atan2(HAND[1], HAND[0])); const q = quat.mul(base, quat.mul(quat.axis([0, 0, 1], P.pitch), quat.axis([1, 0, 0], P.roll))); const at = [p.x + HAND[0] * a * 26 + 6 * a, BOARD_TOP + this.y + a * 15 + Math.max(0, P.pitch) * 1.5, p.z + HAND[1] * a * 14]; this.steel.uniforms.uPlace = [this.g.board.mid[0], this.g.board.mid[1], this.g.board.yaw, BOARD_TOP]; this.knife.model = this.hilt.model = m4.trs(at, q);
  }
  idle(t) { if (this.mode !== 'hover' || t < 4) return; if (this.dip <= 0 && Math.floor((t - 4) / 5.2) !== this.lastIdle) { this.lastIdle = Math.floor((t - 4) / 5.2); this.dip = 1.5; this.tapped = false; } if (t < 4.1) this.lastIdle = -1; }

  // ---------------------------------------------------------------- playing by itself
  /** For the bots: put a finger on bare wood wherever there is some in the picture, and swing the board by a. */
  *_turnBy(a, px, wait) {
    const g = this.g, f = g.finger, B = g.board, at = (t, r) => px([PIVOT[0] + Math.cos(t) * r, BOARD_TOP, PIVOT[1] + Math.sin(t) * r]); let best = null;
    for (let r = 3; r < 14; r += 0.7) for (let t = 0; t < 6.28; t += 0.12) { const p = at(t, r), w = B.local(PIVOT[0] + Math.cos(t) * r, PIVOT[1] + Math.sin(t) * r); if (p[0] < 20 || p[1] < 20 || p[0] > g.w - 20 || p[1] > g.h - 20 || Math.abs(w[0]) > B.sim.hx - 0.5 || Math.abs(w[1]) > B.sim.hz - 0.5 || B.sim.list.some(b => B.sim.inside(b, w[0], w[1], 0.8) || Math.hypot(b.x - w[0], b.z - w[1]) < b.r * 0.75 + 0.6) || this.onBlade({ ray: () => g.r.ray(p[0], p[1], g.w, g.h) })) continue; const q = at(t - a, r), far = Math.hypot(clamp(q[0], 5, g.w - 5) - q[0], clamp(q[1], 5, g.h - 5) - q[1]); if (!best || far < best.far) best = { far, t, r }; }
    if (!best) return; f.fake('down', ...at(best.t, best.r)); yield; for (let i = 1; i <= 18; i++) { f.fake('move', ...at(best.t - a * i / 18, best.r)); yield; } f.fake('up', ...at(best.t - a, best.r)); yield* wait(20);
  }
  *bot(style) {
    const g = this.g, f = g.finger, px = p => g.r.project(p, g.w, g.h), wait = function* (n) { for (let i = 0; i < n; i++) yield; }, M = this.M; yield* wait(50);
    const cut = function* (s, dx, frames, reach = 0.30, hold = 6) { let [x, y] = px(s.handle()); f.fake('down', x, y); yield* wait(5); for (let i = 1; i <= 10; i++) { f.fake('move', x + dx * i / 10, y); yield; } yield* wait(3); x += dx; for (let i = 1; i <= frames; i++) { f.fake('move', x, Math.min(g.h - 8, y + M * reach * i / frames)); yield; } yield* wait(hold); f.fake('up', x, Math.min(g.h - 8, y + M * reach)); yield* wait(16); };
    const turn = a => this._turnBy(a, px, wait);
    const nab = function* (s, pickOne, to, frames = 24, hold = 0) { const L = g.board.sim.list.filter(b => b.area < 8 && b.area > 0.35); if (!L.length) return; const vis = L.filter(b => { const w = m4.point(g.board.model, [b.x, BOARD_TOP + 0.6, b.z]), q = px(w); return q[0] > 30 && q[0] < g.w - 30 && q[1] > 30 && q[1] < g.h * 0.93 && !s.onBlade({ ray: () => g.r.ray(q[0], q[1], g.w, g.h) }); }); if (!vis.length) return; const b = vis[Math.min(vis.length - 1, pickOne)], p = px(m4.point(g.board.model, [b.x, BOARD_TOP + 0.6, b.z])); f.fake('down', ...p); yield* wait(2 + hold); const q = to(p); for (let i = 1; i <= frames; i++) { f.fake('move', lerp(p[0], q[0], i / frames), lerp(p[1], q[1], i / frames)); yield; } f.fake('up', ...q); yield* wait(12); };
    const k = g.h / 450;
    if (style === 'silly') { yield* cut(this, 40 * k, 3, 0.34); for (let i = 0; i < 26; i++) { yield* cut(this, (this.R() - 0.5) * 260 * k, 2 + Math.floor(this.R() * 3), 0.36, 2); if (i % 6 === 3) yield* turn((this.R() - 0.5) * 2.4); if (i % 7 === 5) yield* nab(this, 2, p => [p[0], g.h + 30], 8); } for (let i = 0; i < 3; i++) yield* nab(this, i, p => [p[0] + 40, g.h + 40], 10); for (let i = 0; i < 40; i++) { f.fake(i ? 'move' : 'down', this.R() * g.w * 1.2 - 40, this.R() * g.h * 1.2 - 40); yield; } f.fake('up', -50, 90); yield* wait(40); return; }
    if (style === 'fast') { yield* cut(this, -50 * k, 5, 0.30, 2); yield* cut(this, 110 * k, 5, 0.30, 2); yield* cut(this, -60 * k, 2, 0.34, 2); yield* wait(20); return; }
    if (style === 'slow') { yield* wait(150); for (const x of [-70, 60, 60]) { yield* cut(this, x * k, 44, 0.26, 20); yield* wait(30); } yield* turn(1.2); yield* cut(this, -40 * k, 50, 0.26, 10); yield* wait(60); return; }
    for (const x of [-150, 62, 58, 64, 60, 58]) yield* cut(this, x * k, 16, 0.28, 2); yield* turn(1.45); for (const x of [-300, 62, 60, 62]) yield* cut(this, x * k, 14, 0.28, 2); yield* cut(this, 70 * k, 3, 0.34); yield* cut(this, 30 * k, 14, 0.28, 2); yield* turn(-0.7); yield* cut(this, 10 * k, 18); yield* nab(this, 6, p => [p[0] - 60 * k, p[1] + 40 * k], 24, 60); yield* nab(this, 9, p => [p[0], g.h + 30], 20); yield* wait(30);
  }
}
