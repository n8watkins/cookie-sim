// oven.js: the door, the long wait at the glass, and setting the tray down. Three scenes, one tray.
// Everything the ear is told here comes from the same small numbers that wet, crack and brown the dough (sim/dough.js).
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo, plane } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, damp, noise1, rng } from '../core/mathx.js';
import { CookieTwin, Oven } from '../sim/dough.js';
import { Bits, Vapour, crumbGeo } from '../world/bits.js';
import { Lifted, limp } from '../world/lifted.js';
import { FOOD_Y } from '../world/food.js';
import { TRAY_W, TRAY_D } from '../sim/tray.js';
import { dayAt } from '../world/room.js';
import { TRAY, TRAY_IN, OVEN, RANGE, ROOM } from '../world/layout.js';
import { haste, ovenFor, chunksOf } from '../game/batch.js';

export const QUIET = 12;        // seconds of quiet at a middling fire before the good part is over. The pan uses the same number.
export const WAIT = 85;         // seconds behind the glass until it goes quiet, at a middling fire
const EBB = 16;                 // seconds, out of those, in which the crackle thins out to nothing
const HUSH = 0.57, STIR = 0.10; // share of its loudest boil at which a cookie falls silent, and at which it first speaks up
const O = OVEN;

// ------------------------------------------------------------------ what a cookie sounds like
/** How loud this lump will get, before it has got there: read off the simulation for many sizes. */
const loudest = l => 0.0238 * Math.pow(l.mass / 48.6, 0.60);
/** Is the good part over? Either the heart has set, or the rim has gone past gold. */
const spent = k => k.set > 0.75 || k.rimBrown > 0.55;
/**
 * The voice of one lump. x: 0 silent .. 1 the thick of it. Rising, it speaks early and seldom; once past its loudest it stops
 * for good when less than HUSH of that is left. There is still a coin of shine in the middle then, and it closes over in the quiet.
 */
const gapAt = (x, past) => Math.max(0.055, past ? 9 * Math.exp(-5.1 * x) : 4.4 * Math.exp(-6.3 * x));
class Voice {
  constructor(l) { this.l = l; this.s = 0; this.hi = 0; this.top = loudest(l); this.past = false; this.quiet = false; this.over = false; this.x = 0; this.acc = 0; this.due = 1; this.last = 0; this.n = 0; this.still = 0; this.turn = 1; this.since = 0; }
  /** sec: oven seconds that went by */
  hear(k, sec) {
    this.s += (k.boil - this.s) * (1 - Math.exp(-sec / 14)); if (!this.past) { this.hi = Math.max(this.hi, this.s); this.top = Math.max(this.top * 0.9997, this.s); if (this.s < this.hi * 0.87 && (k.coin < 0.55 || (k.coin < 0.80 && this.hi > loudest(this.l) * 0.7))) { this.past = true; this.top = this.hi; this.turn = Math.max(this.s / this.top, HUSH + 0.05); } }
    const r = this.s / this.top, lo = this.past ? HUSH : STIR; this.x = clamp((r - lo) / (this.turn - lo)); if (!this.past) this.x = Math.pow(this.x, 1.15) * 0.98; if (this.past && r <= HUSH) this.quiet = true; if (this.quiet) { this.x = 0; this.since += sec; if (spent(k)) this.over = true; } return this.x;
  }
  /** Seconds to the next crackle when nothing changes. Near the end every gap is longer than the one before. */
  get gap() { return gapAt(this.x, this.past); }
  /** One real step. Returns true when a bubble bursts. */
  tick(dt, hush, R) { if (this.x <= 0) return false; this.acc += dt * hush / this.gap; this.last += dt; if (this.acc < this.due) return false; this.acc = 0; this.due = this.past && this.x < 0.42 ? R.range(0.90, 1.10) : clamp(-Math.log(1 - R() * 0.98), 0.12, 2.6); this.last = 0; this.n++; return true; }
}
/** Bake one lump ahead of time, on the CPU, to learn when it will go quiet and when the good part is over. Oven seconds. */
function foresee(food, l, fire) {
  const t = new CookieTwin(l.r, l.h, food.f), o = new Oven(ovenFor(fire)), v = new Voice(l); for (let i = 0; i < t.N; i++) if (t.h[i] > 0) t.T[i] = t.Ts[i] = l.twin.time > 0 ? food.f.T0 : l.twin.T[0]; o.inside = true; o.air = o.cav = o.set; let first = 0, peak = 0, quiet = 0, over = 0, burnt = 0; const X = [];
  for (let s = 0; s < 3000; s += STEP) { o.step(STEP); t.step(STEP, o.air + 2, o.tray + 1, false); const k = t.look(); v.hear(k, STEP); X.push([v.past, v.x, v.since]); if (!first && v.x > 0.02) first = s; if (v.past && !peak) peak = s; if (v.quiet && !quiet) quiet = s; if (v.over && !over) { over = s; break; } }
  return { first, peak, quiet: quiet || 700, over: over || (quiet || 700) + 100, X };
}
const STEP = 1;
/**
 * How many oven seconds go by in a real one. Until it goes quiet takes WAIT seconds (a fierce fire less, a gentle one more): quickly while there is
 * nothing to hear yet, and slowly through the last EBB seconds, when every gap is longer than the one before. From the last crackle on, the rate is
 * whatever makes the good part last exactly as long as it did in the pan. After that nothing holds the oven back, and it does not take long.
 */
function pace(food, l, fire) {
  const f = foresee(food, l, fire), good = QUIET / haste(fire), k = 1 / Math.pow(haste(fire), 0.7), want = WAIT * k, thin = f.X.filter(([p, x]) => p && x > 0 && x < 0.8).length; let loud = f.quiet / want, calm = (f.over - f.quiet) / good; const ebb = clamp(thin * STEP / (EBB * k), 0.8, 30);
  const at = (past, x, since) => !past ? loud * lerp(2.1, 1, smooth(0.05, 0.40, x)) : x > 0 ? lerp(ebb * lerp(0.85, 1, smooth(0, 0.4, x)), loud, smooth(0.70, 1, x)) : lerp(ebb * 0.85, calm, smooth(0, 25, since));
  for (let i = 0; i < 14; i++) { let t = 0, last = 0, acc = 0; for (const [p, x, since] of f.X) { const dt = STEP / at(p, x, since); t += dt; if (p && x > 0) { acc += dt / gapAt(x, true); if (acc >= 1) { acc = 0; last = t; } } } last = last || t * 0.9; loud = clamp(loud * Math.pow(last / want, 0.8), 2, 30); calm = clamp(calm * Math.pow((t - last) / good, 0.7), 0.8, 30); }
  return { ...f, loud, calm, ebb, rate: (v, late = 0, rim = 0) => v.over ? lerp(calm, Math.max(calm, loud * 3), smooth(0, 6, late) * smooth(5, 3.8, rim)) : at(v.past, v.x, v.since) }; // late: seconds since it was over. rim: how brown the rims are
}
export { Voice, foresee, pace, spent, kit, element, bulb, sunOff, cap };

// ------------------------------------------------------------------ surfaces
// Hot air. It bends what is behind it, so it hangs behind whatever is sharp. When things burn it carries smoke.
const AIR = `
uniform sampler2D uRefr; uniform float uHot,uSmoke; uniform vec4 uAir; // x, y of the foot, half width, height
void surface(inout Surf s,in V v){ vec2 q=(v.P.xy-uAir.xy)/uAir.zw; float t=F_jit.w; vec3 n=vec3(v.P.x*0.030,v.P.y*0.017-t*0.115,t*0.030+0.2); vec4 a=N3(n),b=N3(n*2.3+0.4); vec2 d=vec2((a.r-0.5)+0.55*(b.r-0.5),(a.g-0.5)*0.55); float k=smoothstep(0.0,0.12,q.y)*smoothstep(1.0,0.55,q.y)*smoothstep(1.0,0.75,abs(q.x)); vec2 u=gl_FragCoord.xy*F_res.zw+d*k*uHot*0.030; vec3 c=textureLod(uRefr,clamp(u,vec2(0.002),vec2(0.998)),0.6).rgb;
  float sm=uSmoke*smoothstep(0.30,0.75,N3(vec3(v.P.x*0.021,v.P.y*0.016-t*0.045,0.6)).r*0.7+0.35*b.g+0.25*uSmoke)*k; vec3 l=F_lCol[1].rgb*0.00035+shIrr(vec3(0,1,0))*0.25; c=mix(c,l*vec3(0.75,0.72,0.70),sm*0.9); s.albedo=vec3(0.0); s.spec=0.0; s.rough=1.0; s.emit=c*k; s.alpha=k; }`;
// Breath on the lens. Drawn just in front of the eye; it closes from the edges and clears from the middle.
const MIST = `
uniform float uMist; uniform vec3 uMistCol;
void surface(inout Surf s,in V v){ vec2 q=(v.uv*2.0-1.0)*vec2(0.80,0.92); float r=length(q)+0.16*(N3(vec3(v.uv*1.3,0.3)).r-0.5); float k=smoothstep(1.55-1.75*uMist,1.95-1.55*uMist,r+0.02); k=max(k,smoothstep(0.80,1.0,uMist)); k*=smoothstep(0.0,0.06,uMist); if(k<0.003) discard; float dr=smoothstep(0.20,0.05,N3(vec3(v.uv*vec2(5.3,3.6),0.7)).b)*0.10*(1.0-uMist); vec3 c=uMistCol*(0.86+0.28*N3(vec3(v.uv*0.9,0.6)).r); s.emit=c*(k-dr*k); s.alpha=k*0.985; }`;
const MIST_WORLD = `void world(inout vec3 w,inout vec3 n){ vec4 p=F_invViewProj*vec4(aPos.xy,-0.985,1.0); w=p.xyz/p.w; }`;
// A salt flake: a thin hollow square of clear crystal, white where it is thick or scratched.
const SALT = `
void surface(inout Surf s,in V v){ vec2 q=abs(v.O.xz)*2.0; float e=max(q.x,q.y); float st=smoothstep(0.55,0.62,e)*0.5+smoothstep(0.80,0.86,e)*0.5; float a=N3(v.O*0.9+v.inst.x*7.0).r; s.albedo=mix(vec3(0.58,0.58,0.57),vec3(0.86,0.86,0.85),clamp(st+a*0.5,0.0,1.0)); s.rough=0.16+0.22*a; s.spec=0.55; s.sss=vec3(0.7); s.thin=0.5; s.thinCol=vec3(0.85,0.85,0.83); s.N=normalize(v.N+(N3(v.O*1.7+v.inst.y*5.0).rgb-0.5)*0.35); s.Nd=v.N; }`;
const CRUMB = `void surface(inout Surf s,in V v){ float a=N3(v.O*0.7+v.inst.x*3.0).r; s.albedo=mix(vec3(0.42,0.24,0.095),vec3(0.17,0.075,0.028),v.inst.y*0.8+0.3*(a-0.5)); s.rough=0.8; s.sss=vec3(0.3,0.2,0.1); s.Nd=v.N; }`;
function flakeGeo(k) { const g = new Geo(), P = [[1, 0.0], [0.98, 0.09], [0.82, 0.10], [0.78, 0.055], [0.56, 0.06], [0.50, 0.03], [0.0, 0.03]], ax = 1 - 0.22 * k; const ring = P.map(([r, y]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], c) => [a * r * 0.5 * (k === 2 && c === 2 ? 0.72 : 1), y, b * r * 0.5 * ax])); for (let i = 0; i < P.length - 1; i++) for (let c = 0; c < 4; c++) { const a = ring[i][c], b = ring[i][(c + 1) % 4], d = ring[i + 1][(c + 1) % 4], e = ring[i + 1][c], n = v3.norm(v3.cross(v3.sub(e, a), v3.sub(b, a))), q = [a, b, d, e].map(p => g.vert(p, n)); g.quad(q[0], q[3], q[2], q[1]); } const u = ring[0].map(p => g.vert(p, [0, -1, 0])); g.quad(u[0], u[1], u[2], u[3]); return g; }

/** What the three scenes share: the oven's own light, and the breath on the lens. */
const kit = g => g._ovenKit || (g._ovenKit = {
  mist: g.r.add(new Item((() => { const q = new Geo(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => q.vert([a, b, 0], [0, 0, 1], [a * 0.5 + 0.5, b * 0.5 + 0.5])); q.quad(0, 1, 2, 3); return q.build(); })(), new Material('mist', MIST, { blend: 'premul', twoSided: true, unlit: true, world: MIST_WORLD, uniforms: { uMist: 0, uMistCol: [0.66, 0.565, 0.46] } }), { name: 'mist', order: 90, visible: false })),
  fog(k) { this.mist.visible = k > 0.004; this.mist.mat.uniforms.uMist = clamp(k); },
});
/** The element as a light: wide, low, behind the food. k: how hot it is just now. */
function element(g, k = 1) { return g.lamp({ pos: [O.x, -28.6, -36], axis: [0, -0.35, 1], cosOuter: 0.02, color: [800 * k, 345 * k, 118 * k], radius: 9, near: 3, far: 120, fov: 2.2 }); }
/** The little bulb behind its glass up in the front of the oven, and what the hot walls send back. This is what shows how pale the dough still is. */
function bulb(g, k, gx = O.x, gz = -14, top = 0) { g.r.points[1] = { pos: [O.x - 7, -23.5, 12], color: [640 * k, 410 * k, 215 * k], radius: 3.2 }; g.r.points[2] = { pos: [gx, -19, gz], color: [230 * k * top, 125 * k * top, 50 * k * top], radius: 2.4 }; } // the second is the grill in the roof: a wet dome mirrors it, a dry one cannot
/** The window light has nothing to do in here. The next setDay() brings it back. */
const sunOff = g => { g.r.lights[0].color = [0, 0, 0]; };
/** Fewer frames while nothing moves but heat; all of them while the lens slides. */
const cap = (g, n) => { if (g.fpsCap !== n) { g.frameMs *= g.fpsCap / n; g.fpsCap = n; } };
const R0 = R => R() * 2 - 1;
const xOf = (g, p) => clamp(g.r.project(p, g.w, g.h)[0] / g.w * 2 - 1, -1, 1);

// ================================================================== the door
const HELD = [O.x, -25.2, 71];                 // where the tray waits, in somebody's hands
const shotDoor = { at: [O.x, -19.6, 20], yaw: 0, pitch: 0.27, dist: 88, w: 46, h: 43, focus: [O.x, -19, 20], ap: 0.55, ex: 1.15, rise: 0 };
const shotIn = { at: [O.x, -32, 8], yaw: 0, pitch: 0.36, dist: 84, w: 46, h: 41, focus: [O.x, -36, 0], ap: 0.5, ex: 1.05, rise: 0 };

export class Door extends Station {
  build() {
    this.about = 'The oven door. Pull it down, push the tray in until it knocks, then flick the door up.'; this.grab = { pos: [O.x, -19, 20], r: 26 };
    this.handle = () => this.stage === 'push' ? [O.x, -30, this.z + 6] : [O.x, -20, 21];
    this.air = this.add(new Item(plane([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]).build(), new Material('hotair', AIR, { blend: 'premul', refract: true, unlit: true, twoSided: true, uniforms: { uHot: 0, uSmoke: 0, uAir: [O.x, -44, 27, 46] } }), { name: 'doorair', order: 24, model: m4.trs([O.x, -21, 21], undefined, [27, 23, 1]), visible: false })); this.begin();
  }
  begin() { this.o = 0; this.v = 0; this.z = HELD[2]; this.vz = 0; this.stage = 'closed'; this.pull = 0; this.held = false; this.bounced = 0; this.hot = 0; this.sway = 0; this.air.visible = false; this.ready = false; this.kickT = 9; this.rang = 0; }
  enter() {
    const g = this.g; this.begin(); g.range.setDoor(0); g.food.place(HELD); g.food.rate = 0; g.food.oven.door = 0; g.pick = 0; g.cam.to(shotDoor, 1.7); g.setDay(g.batch.day, { center: [O.x, -10, 34], extent: 62 }); element(g, 0.55 + 0.45 * g.range.glow); g.r.points[0] = { pos: [73, 5.5, -13], color: [5, 9, 26], radius: 6 }; g.audio.room.at('oven'); g.audio.oven.glass(0); g.relight([O.x, -8, 60]); g.food.lens(0, -4, 14);
  }
  /** Where the tray is when it has been pushed to depth z: it comes down on to the wires as it goes over the sill. */
  tray(z, dy = 0, tilt = 0) { const k = smooth(HELD[2], 27, z), y = lerp(HELD[1], TRAY_IN[1], k); this.g.food.place([O.x, y + dy, z], 0, tilt); }
  down(f) { this.held = true; this.o0 = this.o; this.pull = 0; this.want = this.o; this.flick = 0; if (this.stage === 'closed') this.v += 0.10; else if (this.stage === 'push') { this.vz *= 0.3; this.z -= 0.15; this.zf = this.z; } else if (this.stage === 'home') this.v -= 0.15; }
  move(f, dx, dy) {
    const g = this.g, H = Math.min(g.w, g.h); this.flick = f.vy; if (this.stage === 'closed') { this.pull += dy / (0.40 * H); this.want = clamp(this.o0 + Math.max(0, this.pull - 0.035), 0, 1.05); }
    else if (this.stage === 'push') this.zf = clamp(this.zf + dy * (HELD[2] - TRAY_IN[2]) / (0.46 * H), TRAY_IN[2] - 4, HELD[2] + 4);
    else if (this.stage === 'home') { this.pull += dy / (0.40 * H); this.want = clamp(this.o0 + Math.min(0, this.pull + 0.03), 0, 1); }
  }
  up(f) { this.held = false; if (this.stage === 'home' && (f.vy < -260 || this.pull < -0.30)) { this.stage = 'shut'; this.v = Math.min(this.v, -1.4 - Math.min(2.6, -f.vy / 900)); } if (this.stage === 'push') this.vz = clamp(this.vz, -170, 90); }
  update(dt, active) {
    if (!active && !this.air.visible) return; const g = this.g, R = g.range, A = g.audio, U = this.air.mat.uniforms; if (!active) { this.air.visible = false; return; }
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { // the door: a heavy flap on a spring. The spring wins near the top, the weight wins past the middle
      const o = this.o; if (this.stage === 'closed' || this.stage === 'home' || this.stage === 'shut') { let a; const weight = 26 * Math.sin(o * 1.53), spring = 15.5 * (1 - o) - (this.stage === 'closed' ? 0 : 0); a = weight * 0.62 - spring; if (this.stage === 'shut') a = -16 - 9 * (1 - o); if (this.stage === 'home' && !this.held) a = weight; if (this.held && !(this.stage === 'home' && this.want > 0.97)) { const k = lerp(62, 130, smooth(0.15, 0.6, o)); a = (this.want - o) * k; } this.v += (a - this.v * (this.held ? 13 : 2.1)) * h; this.o += this.v * h; }
      if (this.o >= 1) { this.o = 1; if (this.v > 0.7) { const k = clamp(this.v / 5); if (!this.bounced++) { A.oven.open(0.45 + 0.55 * k); g.cam.shake = Math.max(g.cam.shake, 0.22 + 0.3 * k); g.buzz(14); } this.v *= -0.26; } else if (this.v > 0) this.v = 0; if (this.stage === 'closed' && Math.abs(this.v) < 1.2) { this.stage = 'push'; this.held = this.held && false; this.zf = this.z; } }
      if (this.o <= 0) { this.o = 0; if (this.stage === 'shut') { this._shut(clamp(-this.v / 4)); return; } if (this.v < -0.35) { A.oven.shut(clamp(-this.v / 5) * 0.6); this.v *= -0.12; } else this.v = Math.max(0, this.v); }
    }
    if (this.stage === 'push') { // the tray: heavy, on wires. It follows the hand a little late and coasts when thrown
      if (this.held) { const t = this.zf, a = (t - this.z) * 210 - this.vz * 25; this.vz += a * dt; } else { const mu = this.z < 40 ? 150 : 420; this.vz -= Math.sign(this.vz) * Math.min(Math.abs(this.vz), mu * dt); if (this.z > HELD[2]) this.vz -= (this.z - HELD[2]) * 60 * dt; } this.z += this.vz * dt;
      if (this.z < 42 && Math.abs(this.vz) > 0.6) A.oven.rack(Math.abs(this.vz)); if (this.z <= TRAY_IN[2]) { const k = clamp(-this.vz / 90, 0.15, 1); this.z = TRAY_IN[2]; this.vz = 0; this.stage = 'home'; this.held = false; this.want = 1; this.o0 = 1; this.pull = 0; this.kickT = 0; this.kickK = k; g.food.putIn(); g.food.rate = 1.5; A.oven.home(0.35 + 0.65 * k); g.cam.shake = 0.25 + 0.35 * k; g.buzz(18); g.tell('The tray is home. Flick the door up.'); }
    }
    this.kickT += dt; const kick = Math.exp(-this.kickT * 7) * Math.sin(this.kickT * 48) * (this.kickK || 0), low = this.z > 40 ? noise1(g.t * 0.5, 3) * 0.12 : 0; this.tray(this.z + (this.stage === 'home' ? Math.abs(kick) * 0.5 : 0), low + (this.z < 40 ? noise1(this.z * 0.8, 7) * 0.035 * clamp(Math.abs(this.vz) / 20) : 0), this.z > 40 ? 0.02 + noise1(g.t * 0.4, 9) * 0.008 : kick * 0.012); g.food.mat.uniforms.uTremble = Math.exp(-this.kickT * 5) * 0.9 * (this.kickK || 0);
    const strain = this.held && this.stage === 'closed' && this.o < 0.02 ? 0.006 * smooth(0, 0.05, this.pull) : 0; R.setDoor(this.o + strain); if (Math.abs(this.v) > 0.04) A.oven.door(this.v); g.food.oven.door = this.o; this.hot += (smooth(0.02, 0.35, this.o) - this.hot) * damp(0.35, dt); const flick = 1 + 0.03 * noise1(g.t * 1.7, 4); element(g, (0.62 + 0.38 * R.glow) * flick); A.oven.gap(clamp(this.o * 1.6)); U.uHot = this.hot * 0.34; bulb(g, smooth(0.05, 0.8, this.o) * 0.42); R.mats.element.uniforms.uEmitScale = 0.13; this.air.visible = this.hot > 0.02;
    if (this.stage === 'push' && !this.moved && !g.finger.down) { this.moved = true; g.cam.to(shotIn, 1.1); }
  }
  _shut(k) { const g = this.g; this.g.range.setDoor(0); this.g.range.items.door && (this.o = 0); this.v = 0; g.audio.oven.shut(0.6 + 0.4 * k); g.audio.oven.glass(1); g.cam.shake = 0.35 + 0.35 * k; g.buzz(24); this.stage = 'done'; g.go('glass'); }
  idle(t) { if (t < 4) return; const k = Math.floor((t - 4) / 5); if (k === this.lastIdle) return; this.lastIdle = k; if (this.stage === 'closed') this.v += 0.55; else if (this.stage === 'push') this.vz -= 14; else if (this.stage === 'home') this.v -= 0.6; }
  leave() { this.moved = false; this.g.range.mats.element.uniforms.uEmitScale = 1; bulb(this.g, 0); this.air.visible = false; this.g.food.mat.uniforms.uTremble = 0; this.g.r.points[0].color = [0, 0, 0]; }
  *bot(style) {
    const g = this.g, F = g.finger, X = g.w * 0.52, H = Math.min(g.w, g.h), n = { good: 14, fast: 5, slow: 40, silly: 9 }[style] || 14, wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }, drag = function* (x0, y0, x1, y1, n) { F.fake('down', x0, y0); yield; for (let i = 1; i <= n; i++) { F.fake('move', lerp(x0, x1, i / n), lerp(y0, y1, i / n)); yield; } F.fake('up', x1, y1); yield; };
    yield* wait(style === 'fast' ? 0.1 : 1.2); if (style === 'silly') { yield* drag(X, g.h * 0.3, X, g.h * 0.3 + H * 0.09, 8); yield* wait(0.8); yield* drag(X, g.h * 0.8, X, g.h * 0.2, 6); yield* wait(0.3); }
    let guard = 0; while (g.at === this && guard++ < 12) { if (this.stage === 'closed') { yield* drag(X, g.h * 0.35, X, g.h * 0.35 + H * 0.36, n); yield* wait(0.9); } else if (this.stage === 'push') { yield* drag(X, g.h * 0.82, X + (style === 'silly' ? 60 : 0), g.h * 0.82 - H * (style === 'silly' ? 0.25 : 0.50), n); yield* wait(0.5); } else if (this.stage === 'home') { yield* drag(X, g.h * 0.8, X, g.h * 0.8 - H * 0.3, Math.max(4, n >> 1)); yield* wait(0.8); } else yield* wait(0.2); }
  }
}

// ================================================================== the glass
const CATCH = 0.042, TEAR = 0.23; // how far the door opens at the inch, and how far down (share of the screen) you must pull to mean it
export class Glass extends Station {
  build() {
    this.followCam = true; this.about = 'The oven glass. Slide along it and listen. When a cookie goes quiet it is ready, though it looks raw. Pull the door down to take them out.'; this.handle = () => this.cam ? [O.x + this.x, -36, TRAY_IN[2] + this.zc] : TRAY_IN; this.R = rng(77);
    this.air = this.add(new Item(plane([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]).build(), new Material('hotair', AIR, { blend: 'premul', refract: true, unlit: true, twoSided: true, uniforms: { uHot: 1, uSmoke: 0, uAir: [O.x, -40, 23, 24] } }), { name: 'ovenair', order: 12, visible: false })); this.smoke = new Vapour(this, { max: 26, thick: 1.0, name: 'smoke', order: 14, curl: 5 }); this.begin();
  }
  begin() { this.voices = []; this.pace = null; this.x = this.zc = 0; this.vx = this.vz = 0; this.o = 0; this.ov = 0; this.pullK = 0; this.over = 0; this.mode = null; this.quietT = 0; this.stir = 0; this.look = null; this.gapT = 0; this.cam = false; this.burn = 0; this.ready = false; this.clock = 0; this.late = 0; this.hint = 0; this.nudged = -1; this.breathed = 0; this.ax = undefined; this.events = null; }
  enter(from) {
    const g = this.g, b = g.batch, F = g.food; this.x = this.zc = this.vx = this.vz = this.o = this.ov = this.pullK = this.over = this.gapT = 0; this.mode = null; g.range.setDoor(0); F.place(TRAY_IN); if (!F.oven.inside) F.putIn(); F.oven.door = 0;
    if (this.voices.length !== F.lumps.length) { this.voices = F.lumps.map(l => new Voice(l)); const M = F.lumps.slice().sort((p, q) => p.mass - q.mass), ref = this.ref = M.length ? M[M.length >> 1].i : 0; this.pace = F.lumps.length ? pace(F, F.lumps[ref], b.fire) : null; this.quietT = 0; this.look = null; }
    // start with the cookie that has the big piece of chocolate in it, and one neighbour
    const lead = F.lumps.find(l => (l.pieces || []).some(p => b.pieces[p[0]] && b.pieces[p[0]].lead)) || F.lumps[0]; if (lead) { const near = F.lumps.filter(l => l !== lead).sort((p, q) => Math.hypot(p.x - lead.x, (p.z - lead.z) * 2.2) - Math.hypot(q.x - lead.x, (q.z - lead.z) * 2.2))[0]; const to = g.w < g.h ? 0.15 : 0.42; /* an upright screen has room for one */ this.x = near ? lerp(lead.x, near.x, to) : lead.x; this.zc = near ? lerp(lead.z, near.z, to) : lead.z; if (!this.look) this.look = lead; }
    this.bound = this._bounds(); this.x = clamp(this.x, -this.bound[0], this.bound[0]); this.zc = clamp(this.zc, -this.bound[1], this.bound[1]); const E = g.r.env; E.min = [O.x - O.hx, O.y0, O.z0]; E.max = [O.x + O.hx, O.y1, O.z1]; this.glow = 1; this.cam = true; this._shot(from === 'door' ? 1.9 : 0.01); cap(g, 30); g.setDay(b.day, { center: TRAY_IN, extent: 24 }); sunOff(g); element(g, 1); bulb(g, 1); g.food.mat.uniforms.uFilm = 1; g.range.mats.element.uniforms.uEmitScale = 1.9; g.range.mats.glass.uniforms.uFog = 0; g.audio.room.at('oven'); g.audio.oven.glass(1); g.relight([O.x, -31, -4]); this.air.visible = true; this.smoke.clear();
  }
  _bounds() { const L = this.g.food.lumps; return [clamp(Math.max(3, ...L.map(l => Math.abs(l.x))) + 0.5, 3, 15), clamp(Math.max(2, ...L.map(l => Math.abs(l.z))), 2, 9)]; }
  _shot(time) { const g = this.g, l = this.look, big = l ? l.look.radius : 4, tall = g.w < g.h, w = tall ? clamp(big * 2 * 1.45, 11, 15) : clamp(big * 2 * 2.5, 21, 27), P = [O.x + (tall && l ? lerp(this.x, this.ax ?? l.x, 0.65) : this.x), -38.0, TRAY_IN[2] + this.zc * 0.9]; const f = l ? g.food.world(lerp(this.x, l.x, 0.4), l.look.height * 0.8, l.z + l.look.radius * 0.25) : P; g.cam.to({ at: P, yaw: 0, pitch: 0.350, dist: 63, w, h: w * (tall ? 1.7 : 0.60), focus: f, ap: 0.42, ex: this.ex ?? 1.15, rise: tall ? 0.07 : -0.015 }, time); this.air.model = m4.trs([O.x, -28, clamp(f[2] - 5.5, -33, 0)], undefined, [23, 12, 1]); }
  down(f) { this.mode = 'press'; this.vx = this.vz = 0; this.pullK = 0; this.stir = Math.max(this.stir, 0.25); } // a touch on the glass: everything wet behind it shivers
  move(f, dx, dy) {
    if (this.over) return; const g = this.g, H = Math.min(g.w, g.h); if (this.mode === 'press' && f.travel > 9) { const X = Math.abs(f.x - f.x0), Y = f.y - f.y0; this.mode = Y > 0 && Y > X * 1.15 ? 'door' : 'lens'; if (this.mode === 'door') this.y0 = f.y0; }
    if (this.mode === 'lens') { const k = g.cam.cmPerPx * 1.05; this.x = clamp(this.x - dx * k, -this.bound[0] - 1.5, this.bound[0] + 1.5); this.zc = clamp(this.zc - dy * k * 1.5, -this.bound[1] - 1, this.bound[1] + 1); }
    if (this.mode === 'door') { this.pullK = Math.max(0, (f.y - this.y0) / H); if (this.pullK > TEAR) this._pull(); }
  }
  up(f) { if (this.mode === 'lens') { const k = this.g.cam.cmPerPx * 1.05; this.vx = clamp(-f.vx * k, -70, 70); this.vz = clamp(-f.vy * k * 1.5, -40, 40); } this.mode = null; this.pullK = 0; }
  _pull() { const g = this.g, b = g.batch, v = this.look && this.voices[this.look.i]; if (this.over) return; this.over = 1e-3; b.pulled = g.food.time; b.quietFor = v && v.quiet ? +this.quietT.toFixed(2) : 0; g.food.takeOut(); g.food.rate = 3; g.audio.oven.glass(0); g.audio.tray.lift(0.7); g.buzz(20); this.mode = null; g.tell('The door is down. The tray is coming out.'); }
  update(dt, active) {
    if (!active) return; const g = this.g, F = g.food, A = g.audio, R = this.R, U = F.mat.uniforms; this.clock += dt;
    // ---- time
    const ref = this.voices[this.ref]; if (!this.over) { if (ref && ref.over) this.late += dt; F.rate = this.pace ? this.pace.rate(ref, this.late, F.mean('rimBrown')) : 7; } const t0 = this.seen ?? F.time, sec = Math.max(0, F.time - t0); this.seen = F.time; const gap = this.gapT;
    cap(g, this.mode || this.over || Math.abs(this.vx) + Math.abs(this.vz) > 0.6 || this.t < 2.2 || this.gapT > 0.02 ? 60 : 30);
    // ---- the lens: heavy, glides on, stops softly at the ends of the tray
    if (this.mode !== 'lens') { this.x += this.vx * dt; this.zc += this.vz * dt; const fr = Math.exp(-dt * 2.6); this.vx *= fr; this.vz *= fr; for (const [k, v, i] of [['x', 'vx', 0], ['zc', 'vz', 1]]) { const B = this.bound[i]; if (Math.abs(this[k]) > B) { this[k] += (Math.sign(this[k]) * B - this[k]) * damp(0.12, dt); this[v] *= Math.exp(-dt * 12); } } }
    const cost = l => Math.hypot(l.x - this.x, (l.z - this.zc) * 1.25) - l.look.radius * 0.5 - (l === this.look ? 1.1 : 0); let best = null; for (const l of F.lumps) if (!best || cost(l) < cost(best)) best = l; this.look = best; const L = this.look; if (L) this.ax = (this.ax ?? L.x) + (L.x - (this.ax ?? L.x)) * damp(0.35, dt); if (L) F.lens(L.x * 0.62 + this.x * 0.38, L.z, clamp(L.look.radius * 2 + 6.5, 13.5, 22));
    // ---- every cookie has its own voice. You hear the one you look at
    let fr = 0, fx = 0; const hush = 1 - 0.45 * gap; F.lumps.forEach((l, i) => { const v = this.voices[i]; if (sec > 0) v.hear(l.look, sec); const hit = !this.over && v.tick(dt, hush, R); if (!this.over) v.still = !hit && (v.quiet || (v.past && v.x < 0.3)) ? v.still + dt : 0; if (l !== L) { if (v.x > 0) { const r = 1 / v.gap; fr += r; fx += r * clamp((l.x - this.x) / 12, -1, 1); } if (hit && v.n % 3 === 0) this._burst(l, v, 0.6, false); } else { if (hit) this._burst(l, v, 1, true); } }); if (L) this.quietT = this.voices[L.i].still; /* each cookie keeps its own count: a glance at a neighbour starts nothing over */
    if (fr > 0.05 && !this.over) A.oven.fizz({ rate: Math.min(60, fr), gain: clamp(0.10 + fr * 0.006, 0, 0.4) * hush, x: fx / fr });
    const V = L && this.voices[L.i]; this.stir *= Math.exp(-dt * 6); const live = V ? smooth(0, 0.5, V.x) : 0; U.uTremble += (Math.max(live * 0.9, this.stir) - U.uTremble) * damp(0.10, dt);
    // ---- the door: an inch, a catch, and then all the way
    let want = 0; if (this.hint > 0) { this.hint = Math.max(0, this.hint - dt / 0.9); if (!this.mode) want = CATCH * 0.35 * Math.sin(Math.PI * this.hint); } if (this.mode === 'door' && !this.over) want = this.pullK < 0.075 ? CATCH * smooth(0, 0.075, this.pullK) : CATCH + 0.010 * smooth(0.075, TEAR, this.pullK); const was = this.o; if (this.over) { this.ov += (30 * (1 - this.o * 0.6) - this.ov * 3) * dt; this.o = Math.min(1, this.o + this.ov * dt); } else this.o += (want - this.o) * damp(want > this.o ? 0.035 : 0.06, dt);
    if (Math.abs(this.o - was) > 1e-4) A.oven.door((this.o - was) / dt); if (!this.over && was > CATCH * 0.5 && this.o <= CATCH * 0.12 && want === 0) { if (!this.closed) { this.closed = true; A.oven.shut(0.25); } } if (this.o > CATCH * 0.6 && !this.over) { if (this.closed !== false) { this.closed = false; this.knows = true; g.batch.peeks++; g.buzz(8); } } const gk = this.over ? 1 : clamp(this.o / CATCH); this.gapT = gk; g.range.setDoor(this.o); F.oven.door = Math.max(this.o, gk * 0.34); if (gk > 0.02) A.oven.gap(this.over ? 1 : gk * 0.4); A.oven.glass(1 - 0.6 * gk);
    // ---- light. The element breathes as the thermostat clicks; the white hood lamp comes in through the inch and tells the truth
    const cyc = (this.clock * 0.085) % 1, on = smooth(0, 0.14, cyc) * (1 - smooth(0.52, 0.86, cyc)); const br = lerp(0.70, 1.0, on) * (0.985 + 0.015 * noise1(g.t * 2.3, 6)); const rim = F.mean('rimBrown'); this.burn = smooth(1.6, 4.5, rim); const lit = br * lerp(1, 0.07, this.burn) * (1 - 0.55 * gk * (this.over ? 0.3 : 1)); element(g, lit); bulb(g, 0.85 * lerp(1, 0.16, this.burn) * (1 - 0.5 * gk), O.x + this.x, TRAY_IN[2] + this.zc - 7, on * 0.3 + 0.9); g.range.setGlow((0.75 + 0.25 * g.batch.fire) * lerp(0.80, 1.0, on) * lerp(1, 0.62, this.burn)); const W = g.r.lights[0]; Object.assign(W, { spot: true, pos: [O.x - 6, -3, 32], axis: v3.norm([0.09, -0.62, -0.78]), cosOuter: 0.35, color: [2300 * gk, 2200 * gk, 2020 * gk], radius: 4, near: 26, far: 90, fov: 1.0, skipShadow: gk < 0.02 }); this.ex = lerp(1.12, 0.95, gk);
    // ---- air
    const AU = this.air.mat.uniforms; AU.uHot = 0.8 + 0.2 * on; AU.uSmoke = smooth(1.2, 3.2, rim); if (rim > 1.5 && R() < dt * 7 * smooth(1.5, 2.6, rim)) { const l = F.lumps[Math.floor(R() * F.lumps.length)]; if (l) { const a = R() * 6.283, p = F.world(l.x + Math.cos(a) * l.look.radius * 0.8, 1, l.z + Math.sin(a) * l.look.radius * 0.8); this.smoke.puff({ p, v: [0, 7, 0], size: 1.4, grow: 2.6, life: 2.6, a: 0.35 }); } } this.smoke.update(dt);
    // ---- and out it comes, by itself
    if (this.over) { this.over += dt; const t = this.over, k = smooth(0.10, 0.85, t), z = lerp(TRAY_IN[2], 40, k * k); F.place([O.x, TRAY_IN[1] + 6 * smooth(0.45, 0.85, t), z], 0, -0.02 * k); if (t < 0.7) A.oven.rack(90 * k); kit(g).fog(smooth(0.12, 0.62, t)); if (t > 0.66) { g.go('down'); return; } } else this._shot(this.t < 2 ? 0.7 : 0.16);
  }
  /** Left alone the lens slides a finger's width and back, and early on, twice, the heat lifts the door a hair. By the clock, never by what the cookies do: that would give the answer away. */
  idle(t) { const k = t < 6 ? -1 : Math.floor((t - 6) / 16); if (k !== this.nudged) { this.nudged = k; if (k >= 0 && !this.over) this.vx += (k & 1 ? -3 : 3) * (this.x > 0 ? -1 : 1); } const d = t < 14 || this.t > 40 ? 0 : t < 30 ? 1 : 2; if (d !== this.breathed) { if (d && !this.knows && !this.over) this.hint = 1; this.breathed = d; } }
  /** One bubble: the sound and the dimple are the same event. */
  _burst(l, v, k, near) {
    const g = this.g, R = this.R, c = l.look.coin, rad = l.look.radius, a = R() * 6.283, wet = Math.max(0.10, c), r = rad * (v.past ? wet * (0.55 + 0.45 * Math.sqrt(R())) * (c < 0.05 ? 1.6 * R() : 1) : R() < 0.5 ? 0.80 + 0.16 * R() : wet * Math.sqrt(R())); const size = clamp(0.42 * Math.pow(1 - R() * 0.985, -0.55), 0.42, 2.4) * lerp(1.25, 1, v.x), x = l.x + Math.cos(a) * r, z = l.z + Math.sin(a) * r; g.food.pop(x, z, size * k); if (!near) return; g.audio.oven.crackle({ size, gain: clamp(0.45 + 0.35 * v.x + 0.12 * size, 0, 1), x: xOf(g, g.food.world(x, 1, z)) }); this.stir = Math.max(this.stir, 0.18 * size); if (this.events) this.events.push(+g.t.toFixed(3));
  }
  leave(to) { const g = this.g, E = g.r.env, W = g.r.lights[0]; E.min = [ROOM.x0, ROOM.y0, ROOM.z0]; E.max = [ROOM.x1, ROOM.y1, ROOM.z1]; W.spot = false; W.skipShadow = false; W.cosOuter = -2; W.axis = [0, -1, 0]; cap(g, 60); g.food.rate = 0; g.food.mat.uniforms.uFilm = 0; g.range.mats.element.uniforms.uEmitScale = 1; bulb(g, 0); this.air.visible = false; this.smoke.clear(); this.smoke.update(0); g.food.mat.uniforms.uTremble = 0; this.seen = undefined; g.audio.oven.glass(0); g.range.setGlow(0.75 + 0.25 * g.batch.fire); }
  *bot(style) {
    const g = this.g, F = g.finger, H = Math.min(g.w, g.h), wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }, drag = function* (x0, y0, x1, y1, n, hold = 0) { F.fake('down', x0, y0); yield; for (let i = 1; i <= n; i++) { F.fake('move', lerp(x0, x1, i / n), lerp(y0, y1, i / n)); yield; } if (hold) yield* wait(hold); F.fake('up', x1, y1); yield; }; const cx = g.w / 2, cy = g.h * 0.45;
    if (style === 'silly') { for (let i = 0; i < 7; i++) yield* drag(cx, cy, cx + (i % 2 ? -1 : 1) * g.w * 0.45, cy - 30, 5); yield* drag(cx, cy, cx, cy + H * 0.13, 6, 0.6); } if (style === 'slow') { yield* wait(20); yield* drag(cx, cy, cx - g.w * 0.3, cy, 40); yield* drag(cx, cy, cx, cy + H * 0.12, 20, 2); }
    if (style === 'fast') yield* wait(25); else { while (g.at === this && (!this.look || !this.voices[this.look.i].quiet)) yield; yield* wait(style === 'slow' ? 40 : style === 'silly' ? 1 : 3); }
    let n = 0; while (g.at === this && n++ < 6) { yield* drag(cx, cy * 0.8, cx + 4, cy * 0.8 + H * 0.36, style === 'slow' ? 40 : 10); yield* wait(1); }
  }
}

// ================================================================== down
const AIRB = 9;                                                       // cm above the stone when the lens clears
const shotCarry = d => ({ at: [TRAY[0], 6.5, TRAY[2] + 1], yaw: 0, pitch: 0.50, dist: 74, w: 43, h: 31, focus: [TRAY[0], 8, TRAY[2] + 6], ap: 0.42, ex: d, rise: 0.0 });
const COOL = 15, HOLDS = 72;                                            // oven seconds in a real one on the stone, and the core temperature under which a cookie carries itself
const shotRest = (d, tall) => ({ at: [TRAY[0], 1.6, TRAY[2] + 0.5], yaw: 0, pitch: 0.60, dist: 62, w: tall ? 29 : 35, h: 24.5, focus: [TRAY[0], 1.6, TRAY[2] + 5.5], ap: 0.40, ex: d, rise: 0.02 });
export class Down extends Station {
  build() {
    this.about = 'The tray, out of the oven and in your hands. Let go to set it on the stone. Rub to salt it. Press a cookie and pull up to take one.'; this.R = rng(41); this.handle = () => { const g = this.g, l = g.food.lumps.find(l => !l.gone); return this.state === 'air' || !l ? g.food.world(0, 1, 6) : g.food.world(l.x, 1, l.z); };
    const G = [0, 1, 2].map(flakeGeo), sm = new Material('saltflake', SALT, {}); this.salt = new Bits(this, { max: 240, geos: G, mat: sm, r: 0.03, bounce: 0.34, slide: 0.35, flat: true, name: 'salt', seed: 9 }); this.salt.ground = (x, z) => this._ground(x, z); this.salt.hit = (e, sp) => this._land(e, sp);
    this.crumbs = new Bits(this, { max: 60, geos: [crumbGeo(3), crumbGeo(8, 0.45)], mat: new Material('traycrumb', CRUMB, {}), r: 0.3, bounce: 0.3, slide: 0.4, name: 'traycrumb', seed: 4 }); this.crumbs.ground = (x, z) => this._ground(x, z); this.steam = new Vapour(this, { max: 48, thick: 0.75, name: 'traysteam', order: 30, curl: 5 }); this.dust = new Vapour(this, { max: 20, thick: 0.6, name: 'traydust', order: 31, curl: 9 });
    this.held = new Lifted(this, this.g.quality > 1 ? 1024 : 768, flakeGeo(0), sm); this.begin();
  }
  begin() { this.state = 'air'; this.h = this.ht = AIRB; this.v = 0; this.sx = this.sz = 0; this.tx = this.tz = 0; this.vx = 0; this.rock = 0; this.rv = 0; this.fog = 0; this.landed = 0; this.waited = 0; this.map = null; this.mapT = 9; this.mode = null; this.pick = -1; this.rub = 0; this.tickT = 1; this.hot0 = 0; this.falling = null; this.flop = 0; this.sag = 0; this.sv = 0; this.ready = false; this.mark = 0; this.goT = 0; this.nerve = 0; if (this.salt) { this.salt.clear(); this.crumbs.clear(); this.steam.clear(); this.dust.clear(); this.held.hide(); for (const v of [this.steam, this.dust]) v.update(0); this.salt.items.concat(this.crumbs.items).forEach(i => { i.visible = true; }); } }
  enter(from) {
    const g = this.g, b = g.batch, F = g.food; this.begin(); if (F.oven.inside) F.takeOut(); F.rate = 0; g.range.setDoor(0); b.salt = []; b.waited = 0; this.fog = from === 'glass' ? 1 : 0; const d = this.dex = dayAt(b.day).ex * lerp(0.92, 1.05, b.day); g.setDay(b.day, { center: [TRAY[0], 3, TRAY[2]], extent: 27 }); g.hood(0); g.cam.cut(shotCarry(d)); this._place(); g.audio.room.at('tray'); g.relight([TRAY[0], 20, TRAY[2] + 14], true); F.lens(0, 3, 22); F.flush(); this.map = F.sync(); this.time0 = F.time; this.crumbBurst(0);
  }
  settle(batch) { super.settle(batch); this.begin(); this.state = 'rest'; }
  _place(yaw = 0) { this.g.food.place([TRAY[0] + this.sx, TRAY[1] + this.h, TRAY[2] + this.sz], yaw, this.rock * 0.05, -clamp(this.vx * 0.0016, -0.05, 0.05) + this.rock * 0.03); }
  // ---- what small things land on. A copy of the tray's shape, refreshed a few times a second
  _cell(x, z) { const m = this.map, s = this.g.food.sim; if (!m) return null; const i = Math.floor((x / TRAY_W + 0.5) * s.simW), j = Math.floor((z / TRAY_D + 0.5) * s.simH); return i < 0 || j < 0 || i >= s.simW || j >= s.simH ? null : (j * s.simW + i) * 4; }
  _top(x, z) { const o = this._cell(x, z); return o === null ? 0 : this.map.S[o] * this.map.S[o + 1]; }
  _ground(x, z) { const F = this.g.food, p = F.local([x, TRAY[1] + this.h, z]); if (Math.abs(p[0]) > 20.8 || Math.abs(p[2]) > 16.2) return 0; const rim = Math.max(Math.abs(p[0]) - 19.1, Math.abs(p[2]) - 14.6); if (rim > 0) return TRAY[1] + this.h + clamp(rim * 1.6, 0, 2); const l = F.lumpAt(p[0], p[2], 0), h = l && l.gone ? 0 : this._top(p[0], p[2]); return TRAY[1] + this.h + FOOD_Y + h; }
  _land(e, sp) {
    const F = this.g.food, p = F.local(e.p), o = this._cell(p[0], p[2]); if (o === null) return; const h = this._top(p[0], p[2]), dry = this.map.S[o + 3], hot = this.map.B[o]; if (!e.heard) { e.heard = true; const f = this.fell ||= { n: 0, stuck: 0, k: 0 }; f.n++; f.k = Math.max(f.k, e.s * 2.4); }
    if (h > 0.12) { const l = F.lumpAt(p[0], p[2], 0.3), wet = (1 - smooth(0.42, 0.66, dry)) * smooth(28, 38, hot); const cho = l && (l.chunks || []).some(c => Math.hypot(p[0] - l.x - c.x, p[2] - l.z - c.z) < (c.size || 1) * 0.42) && hot > 30 ? 0.9 : 0; if (l && !l.gone && this.R() < Math.max(wet * 1.15, cho)) { e.st = { i: l.i, x: p[0] - l.x, z: p[2] - l.z }; if (this.fell) this.fell.stuck++; this.g.batch.salt.push([l.i, +(p[0] - l.x).toFixed(2), +(p[2] - l.z).toFixed(2), +e.s.toFixed(3), +this.R().toFixed(3)]); return 'stick'; } }
    if (e.lie === undefined) e.lie = this.R() < 0.32; if (!e.lie && h > 0.25 && sp < 60 && (e.roll = (e.roll || 0) + 1) < 9) { const l = F.lumpAt(p[0], p[2], 0.6); if (l) { const dx = p[0] - l.x, dz = p[2] - l.z, r = Math.hypot(dx, dz) || 1; e.v[1] = -34; e.v[0] = dx / r * 30; e.v[2] = dz / r * 30; e.kick = true; } }
  }
  crumbBurst(k) { const R = this.R, F = this.g.food; if (!k) { for (let i = 0; i < 16; i++) { const l = F.lumps[Math.floor(R() * F.lumps.length)]; if (!l) break; const a = R() * 6.283, r = l.look.radius + 0.25 + R() * R() * 2.2, p = F.world(l.x + Math.cos(a) * r, 0.1, l.z + Math.sin(a) * r); this.crumbs.spawn({ p, s: 0.05 + 0.13 * R() * R() }); } return; } for (const e of this.crumbs.list) { e.rest = false; e.v = [R.range(-14, 14) * k, R.range(25, 95) * k, R.range(-14, 14) * k]; } for (const e of this.salt.list) if (!e.st) { e.rest = false; e.roll = 5; e.v = [R.range(-14, 14) * k, R.range(20, 90) * k, R.range(-14, 14) * k]; } }
  // ---- the finger
  down(f) {
    const g = this.g; if (this.falling) return; this.act = 0; this.pressT = 0; if (this.state === 'air' || this.state === 'fall') { this.mode = 'carry'; this.state = 'air'; this.v = 0; this.ht = this.h; this.tx = this.sx; this.tz = this.sz; this.rv += 0.5; return; } if (this.state !== 'rest' || this.goT) return;
    const p = g.food.hit(f.ray(), 0.9); this.p0 = p; this.mode = 'press'; if (this.pick >= 0) { this.mode = 'lift'; this.l0 = this.lift; this.pull = this.lift; return; } const l = p && g.food.lumpAt(p[0], p[1], 0.35); this.over = l; const edge = !p || Math.abs(p[0]) > 16.2 || Math.abs(p[1]) > 11.6; if (!l && edge) this.mode = 'edge'; if (l) { this.press = l; } this.rv += 0.12;
  }
  move(f, dx, dy) {
    const g = this.g, k = g.cam.cmPerPx; if (this.falling) return; if (this.mode === 'carry') { this.ht = clamp(this.ht - dy * k * 1.15, 0, 34); this.tx = clamp(this.tx + dx * k * 0.6, -5, 22); this.nerve = this.ht > 20 && this.tx > 10 ? this.nerve + 1 : 0; return; }
    if (this.mode === 'edge') { if (f.travel > 10) { if (f.y0 - f.y > Math.abs(f.x - f.x0) * 0.8 && f.y < f.y0) { this.mode = 'carry'; this.state = 'air'; this.ready = false; this.h = 0.02; this.ht = 0.3; this.tx = this.sx; this.tz = this.sz; g.audio.tray.lift(0.4); } else { this.mode = 'salt'; } } return; }
    if (this.mode === 'press' && f.travel > 9) { const up = f.y0 - f.y; this.mode = this.over && up > 0 && up > Math.abs(f.x - f.x0) * 1.1 ? 'lift' : 'salt'; if (this.mode === 'lift') { this._grip(this.over); this.l0 = 0; this.pull = up * k; } }
    if (this.mode === 'lift') { this.pull = Math.max(0, this.pull - dy * k * 1.05); this.px = clamp((this.px || 0) + dx * k, -9, 9); }
    if (this.mode === 'salt') { this.rub += Math.hypot(dx, dy); while (this.rub > 13) { this.rub -= 13; this._sprinkle(f, 1 + (this.R() < 0.45 ? 1 : 0), 1.0); } }
  }
  up(f) {
    const g = this.g; if (this.falling) return; if (this.mode === 'carry') { this.mode = null; if (this.state === 'air') { if (this.ht > 12 && this.tx > 10) return this._back(); this.state = 'fall'; this.v = 0; this.from = this.h; } return; }
    if (this.mode === 'press' || this.mode === 'edge') { if (f.travel < 9 && this.mode === 'press' && this.over && this.landed > 0.8) { this._grip(this.over); this.auto = true; this.pull = 0; } else if (f.travel < 9) this._sprinkle(f, 5, 1.5); } else if (this.mode === 'lift' && this.free > 0.5 && this.lift > 5) this._keep(); this.mode = null; this.press = null;
  }
  _back() { const g = this.g; this.state = 'back'; g.audio.tray.lift(0.3); g.food.putIn(); g.go('glass'); }
  _sprinkle(f, n, wide) { const g = this.g, R = this.R, p = g.food.hit(f.ray(), 1.2); if (!p) return; for (let i = 0; i < n; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * wide, w = g.food.world(p[0] + Math.cos(a) * r, 0, p[1] + Math.sin(a) * r); this.salt.spawn({ p: [w[0], w[1] + 11 + R() * 4, w[2] - 0.4], v: [clamp(f.vx * 0.01, -9, 9) + R.range(-3, 3), -60, R.range(-3, 3)], s: 0.17 + 0.21 * R() * R(), w: [R.range(-12, 12), R.range(-12, 12), R.range(-12, 12)] }); } }
  // ---- taking one
  _grip(l) {
    const g = this.g, F = g.food; this.pick = l.i; this.lift = 0; this.free = 0; this.sag = 0; this.sv = 0; this.px = 0; this.pull = 0; this.side = this.p0 && this.p0[0] < l.x - 0.3 ? -1 : 1; const mine = this.salt.list.filter(e => e.st && e.st.i === l.i); this.held.take(F, l.i, this.side, mine.map(e => [e.st.x, e.st.z, e.s, e.q, this._top(l.x + e.st.x, l.z + e.st.z)])); for (const e of mine) this.salt.drop(e); for (const e of this.salt.list) if (e.rest) { const p = F.local(e.p); if (Math.hypot(p[0] - l.x, p[2] - l.z) < l.look.radius + 0.3) { e.rest = false; e.roll = 9; e.v = [R0(this.R) * 9, 14, R0(this.R) * 9]; } } /* what only lay on it rolls off */ this.mine = mine.map(e => [e.st, e.s, e.q]); F.gone(l.i); F.flush(); this.T = l.look.core; g.audio.eat.tear({ k: 0.15, wet: smooth(40, 70, this.T) });
  }
  _keep() { const g = this.g, b = g.batch; if (this.goT) return; g.pick = this.pick; b.waited = Math.round(this.waited); this.goT = 1e-3; }
  /** It slid out of the fingers, or you thought better of it. */
  _drop(flop) { const g = this.g, F = g.food, i = this.pick, l = F.lumps[i]; F.gone(i, false); F.flush(); this.held.hide(); for (const [st, s, q] of this.mine) { const p = F.world(l.x + st.x, this._top(l.x + st.x, l.z + st.z) + 0.03, l.z + st.z), e = this.salt.spawn({ p, s, q }); if (e) { e.rest = true; e.st = st; } } if (flop) { g.audio.eat.flop(1); g.buzz(16); F.skin.bang = Math.min(1, F.skin.bang + 0.12); this.stirT = 0; this.flop++; } this.pick = -1; this.mode = null; this.auto = false; }
  update(dt, active) {
    const g = this.g, F = g.food, A = g.audio, R = this.R; if (!active) { if (this.salt.awake || this.crumbs.awake) { this.salt.update(dt); this.crumbs.update(dt); } return; }
    if (this.fog > 0) { this.fog = Math.max(0, this.fog - dt / 1.5); kit(g).fog(this.fog); }
    // ---- carrying, falling, landing
    const h0 = this.h, x0 = this.sx; if (this.state === 'air') { const sw = noise1(g.t * 0.45, 2) * 0.5; if (this.mode !== 'carry') { this.ht += (AIRB - this.ht) * 0; } this.v += ((this.ht + sw * smooth(0, 4, this.ht) - this.h) * 130 - this.v * 19) * dt; this.h = Math.max(0, this.h + this.v * dt); this.sx += (this.tx - this.sx) * damp(0.09, dt); this.sz = noise1(g.t * 0.3, 8) * 0.35 * smooth(0, 4, this.h); }
    else if (this.state === 'fall') { const n = 6, q = dt / n; for (let i = 0; i < n && this.state === 'fall'; i++) { this.v -= 981 * q; this.h += this.v * q; if (this.h <= 0) { this.h = 0; this._thud(-this.v); } } }
    else if (this.state === 'rest') { if (this.v > 0 || this.h > 0) { this.v -= 981 * dt; this.h += this.v * dt; if (this.h <= 0) { this.h = 0; if (this.v < -14) { A.tray.thud({ height: 0.4, mass: F.lumps.length }); this.v *= -0.2; } else this.v = 0; } } } this.vx = (this.sx - x0) / Math.max(dt, 1e-3);
    this.rv += (-this.rock * 1500 - this.rv * 16) * Math.min(dt, 0.02); this.rock += this.rv * Math.min(dt, 0.02); this.rock = clamp(this.rock, -1, 1); if (this.state !== 'rest' || Math.abs(this.rock) > 1e-4 || this.h !== h0 || !this.still) { this._place(); this.still = this.state === 'rest' && Math.abs(this.rock) < 1e-4; } if (this.state === 'air' && this.mode === 'carry' && this.h < 0.05 && this.ht < 0.05) { /* resting on the stone, still held */ }
    // ---- time on the stone
    if (this.state === 'rest') { this.landed += dt; if (this.landed > 1 && !this.ready) { this.ready = true; } if (this.settleT > 0) { this.settleT -= dt; F.rate = 7 + this.settleK * 70; } else F.rate = this.goT ? 0 : COOL; F.oven.tray += (24 - F.oven.tray) * (1 - Math.exp(-dt * 8 / 30)); /* the cold stone drinks the tray's heat */ this.waited += dt * F.rate; const T = F.mean('core'), hot = Math.max(0, ...F.lumps.map(l => l.gone ? 0 : l.look.core)); this.hot0 = Math.max(this.hot0, hot, HOLDS + 6); F.skin.cool = smooth(62, 30, T); /* it ticks for as long as any cookie on it is too soft to lift */ this.tickT -= dt; if (this.tickT <= 0 && hot > HOLDS - 1) { A.tray.tick(clamp(0.3 + 0.7 * R())); this.rv += 0.05; this.tickT = (0.22 + 4.5 * Math.pow(smooth(this.hot0, HOLDS - 2, hot), 1.7)) * R.range(0.85, 1.2); } } else F.rate = 3;
    // ---- a fresh look at the tray for small things, and flakes that stuck ride the dough as it sinks
    this.mapT += dt; const busy = this.salt.awake || this.crumbs.awake; if (this.mapT > (busy ? 0.35 : 0.9) && (busy || this.salt.list.length) && !F.cpu) { this.mapT = 0; this.map = F.sync(); }
    let dirty = this.h !== h0 || this.sx !== x0; for (const e of this.salt.list) if (e.st) { const l = F.lumps[e.st.i], x = l.x + e.st.x, z = l.z + e.st.z, y = F.world(x, this._top(x, z) + 0.012, z); if (dirty || Math.abs(e.p[1] - y[1]) > 0.004) { e.p = [y[0], lerp(e.p[1], y[1], dirty ? 1 : damp(0.12, dt)), y[2]]; this.salt.dirty = true; } } else if (e.kick) { e.kick = false; e.rest = false; if (e.v[1] < 12) e.v[1] = 12 + 10 * R(); } if (dirty) for (const e of this.crumbs.list) if (e.rest) { e.p[1] += this.h - h0; e.p[0] += this.sx - x0; this.crumbs.dirty = true; } this.salt.update(dt); this.crumbs.update(dt);
    if (this.fell) { const f = this.fell; A.tray.salt({ n: f.n, k: clamp(f.k), stuck: clamp(f.stuck / f.n) }); this.fell = null; }
    // ---- steam: a lot while they are wet, then a thread, then none
    const T = F.mean('core'), st = smooth(38, 92, T); if (F.lumps.length && R() < dt * 17 * st * st) { const l = F.lumps[Math.floor(R() * F.lumps.length)]; if (!l.gone) { const a = R() * 6.283, r = l.look.radius * Math.sqrt(R()) * 0.7, p = F.world(l.x + Math.cos(a) * r, l.look.height, l.z + Math.sin(a) * r); this.steam.puff({ p, v: [1.2, 7 + 5 * st, 0], size: 1.7 + 1.3 * R(), grow: 3.6, life: 1.5 + 1.2 * R(), a: 0.05 + 0.09 * st }); } } this.steam.update(dt); this.dust.update(dt);
    this._hold(dt); if (this.goT) { this.goT += dt; if (this.goT > 0.35 && !g.finger.down) g.go('break'); }
  }
  _thud(v) {
    const g = this.g, b = g.batch, F = g.food, H = v * v / (2 * 981), k = clamp(H / 30), R = this.R; this.state = 'rest'; this.landed = Math.min(this.landed, 0.2); this.still = false; this.v = v * 0.10 > 6 ? v * 0.10 : 0; this.rv += (R() < 0.5 ? -1 : 1) * (1.5 + 15 * k); b.bang = clamp(Math.sqrt(b.bang * b.bang * (this.drops ? 1 : 0) + k * k)); this.drops = (this.drops || 0) + 1; F.skin.bang = b.bang; F.dirtyFine = F.dirtyWide = true; this.settleT = 0.30; this.settleK = 0.25 + k;
    g.audio.tray.thud({ height: H, mass: F.lumps.reduce((s, l) => s + l.mass, 0) / 340 }); g.cam.shake = 0.10 + 0.75 * k; g.buzz(10 + 30 * k); this.map = F.sync(); this.crumbBurst(0.15 + 0.85 * Math.sqrt(k)); F.mat.uniforms.uTremble = 0.2 + k; this.shiver = 0.2 + k; const n = Math.round(3 + 13 * k); for (let i = 0; i < n; i++) { const a = i / n * 6.283, c = Math.cos(a), s = Math.sin(a), p = [TRAY[0] + c * 20.5, 0.6, TRAY[2] + s * 16]; this.dust.puff({ p, v: [c * 34 * k, 3 + 5 * k, s * 26 * k], size: 1.5, grow: 5, life: 0.7 + 0.5 * k, a: 0.10 + 0.22 * k }); } if (!this.closer) { this.closer = true; g.in(0.5, () => { if (g.at === this) this.zoom = true; }); }
  }
  /** The cookie between your fingers. */
  _hold(dt) {
    const g = this.g, F = g.food, A = g.audio, R = this.R; this.shiver = (this.shiver || 0) * Math.exp(-dt * 5); F.mat.uniforms.uTremble = this.shiver; if (this.zoom && !g.finger.down) { this.zoom = false; g.cam.to(shotRest(this.dex, g.w < g.h), 1.4); } if (this.press && this.mode === 'press') { this.shiver = Math.max(this.shiver, 0.15); }
    if (this.pick < 0) { const l = F.lumps.find(l => !l.gone); if (this.state === 'rest' && this.landed > 0.5) F.lens(...this._focus()); return; } const l = F.lumps[this.pick], T = this.T = l.look.core, [mx] = limp(T), stiff = 1 - smooth(45, 75, T);
    if (this.falling) { // out of the fingers: it opens as it comes down, and lands on its face with a slap
      const f = this.falling, n = 4, q = dt / n; for (let i = 0; i < n; i++) { f.v -= 620 * q; this.lift = Math.max(0, this.lift + f.v * q); } this.px *= Math.exp(-dt * 20); this.sag += (-0.25 - this.sag) * damp(0.05, dt); this.held.pose(this.lift, [this.px * 0.6 + this.side * this.lift * 0.10, this.lift * 0.32], 1, this.sag, T); if (this.lift > 0) return;
      const p = F.world(l.x, 0.15, l.z); this.falling = null; this._drop(true); this.rv += 2; this.shiver = 0.7; g.cam.shake = Math.max(g.cam.shake, 0.12); this.crumbBurst(0.18); for (let i = 0; i < 9; i++) { const a = R() * 6.283, c = Math.cos(a), s = Math.sin(a), d = l.look.radius * 0.95; this.crumbs.spawn({ p: [p[0] + c * d, p[1], p[2] + s * d], v: [c * R.range(8, 32), R.range(18, 60), s * R.range(8, 32)], s: 0.05 + 0.12 * R() * R() }); } return;
    }
    if (this.auto) this.pull += dt * (this.free > 0.5 ? 13 : 7); if (this.mode !== 'lift' && !this.auto && !this.goT) this.pull = Math.max(0, this.pull - dt * 40); if (this.goT) this.pull = Math.max(this.pull, 9.5);
    const tough = lerp(1.5, 0.95, stiff), was = this.free; let want; if (this.free < 0.5 && this.pull < tough * 1.9) { want = tough * 0.62 * (1 - Math.exp(-this.pull / tough * 0.9)); } else { if (this.free < 0.5) { this.free = 0.51; this.sv = 5 + 4 * (1 - stiff); A.eat.tear({ k: 0.7, wet: 1 - stiff }); A.tray.lift(0.12); g.buzz(9); } this.free = Math.min(1, this.free + dt * 5); want = this.pull; } if (this.free < 0.5 && this.pull > 0.3) A.eat.tear({ k: 0.12 + 0.2 * this.pull / tough, wet: 1 - stiff });
    const vl = (want - this.lift) * (1 - Math.exp(-dt * 16)); this.lift += vl; this.sv += (-this.sag * lerp(160, 700, stiff) - this.sv * lerp(5, 14, stiff) + clamp(vl / Math.max(dt, 1e-3), -40, 60) * 0.35 * (1 - stiff * 0.9)) * dt; this.sag += this.sv * dt; this.sag = clamp(this.sag, -0.5, 0.6);
    const tip = this.held.pose(this.lift, [(this.px || 0) * 0.6 + this.side * this.lift * 0.10, this.lift * 0.32], this.free, this.sag * (0.15 + 0.85 * mx), T); const c = F.world(l.x, this.lift * 0.5, l.z); if (this.free > 0.5) { const s = this.held.item.bound; g.cam.shot && (g.cam.s.focus.target = [s[0], s[1], s[2] + this.lift * 0.1]); }
    if (T > HOLDS && this.free > 0.9 && this.lift > 5.4 && !this.flop) { this.falling = { v: 0 }; this.auto = false; return; } // far too soon: the first time it simply slides out of your fingers
    if (this.lift > 7 && this.auto) { this.auto = false; this._keep(); } if (this.lift > 13 && !this.goT) this._keep(); if (!this.goT && !this.auto && this.mode !== 'lift' && this.lift < 0.12 && this.pull <= 0) this._drop(false);
  }
  _focus() { const F = this.g.food, a = this.over && !this.over.gone ? this.over : null, L = F.lumps.filter(l => !l.gone), f = a || L.slice().sort((p, q) => q.z - p.z || Math.abs(p.x) - Math.abs(q.x))[0]; return f ? [a ? f.x : f.x * 0.3, a ? f.z : f.z * 0.6, a ? clamp(f.look.radius * 2 + 7, 14, 24) : 24] : [0, 0, 24]; }
  idle(t) { if (t < 4) return; const k = Math.floor((t - 4) / 5); if (k === this.lastIdle) return; this.lastIdle = k; if (this.state === 'air') { this.v -= 26; this.rv += 1.2; } else if (this.state === 'rest' && this.pick < 0) { this.rv += 0.5; this.shiver = 0.25; } }
  leave() { const g = this.g; this.held.hide(); this.steam.clear(); this.dust.clear(); this.steam.update(0); this.dust.update(0); g.food.rate = 0; g.food.mat.uniforms.uTremble = 0; this.fog = 0; kit(g).fog(0); this.closer = this.zoom = false; this.drops = 0; this.lastIdle = -1; if (this.state === 'back') { this.salt.clear(); this.salt.update(0); } }
  *bot(style) {
    const g = this.g, F = g.finger, wait = function* (s) { for (let t = g.t + s; g.t < t;) yield; }, line = function* (x0, y0, x1, y1, n, up = true) { F.fake('down', x0, y0); yield; for (let i = 1; i <= n; i++) { F.fake('move', lerp(x0, x1, i / n), lerp(y0, y1, i / n)); yield; } if (up) { F.fake('up', x1, y1); yield; } }, at = p => g.r.project(p, g.w, g.h), k = () => 1 / g.cam.cmPerPx;
    yield* wait(style === 'fast' ? 0.3 : 1.6); const c = [g.w / 2, g.h * 0.55]; yield* line(c[0], c[1], c[0] + 6, c[1] + { good: 2, fast: -4, slow: 7.5, silly: -19 }[style] * k(), style === 'fast' ? 5 : 16); yield* wait(1.4); if (style === 'silly') { const e = at(g.food.world(18.5, 1, 9)); yield* line(e[0], e[1], e[0], e[1] - 14 * k(), 14); yield* wait(1.2); }
    const L = g.food.lumps, pickOne = () => L.length ? L[Math.min(L.length - 1, 1)] : null; if (style !== 'fast') { for (let i = 0; i < (style === 'silly' ? 4 : 2) && L[i]; i++) { const p = at(g.food.world(L[i].x - 3, 1, L[i].z)), q = at(g.food.world(L[i].x + 3, 1, L[i].z)); F.fake('down', p[0], p[1]); yield; for (let r = 0; r < 4; r++) for (let j = 0; j <= 8; j++) { F.fake('move', lerp(p[0], q[0], r & 1 ? 1 - j / 8 : j / 8), p[1] + 3 * Math.sin(j)); yield; } F.fake('up', p[0], p[1]); yield* wait(0.7); } }
    yield* wait({ good: 24, fast: 0.5, slow: 60, silly: 5 }[style]); let n = 0; while (g.at === this && n++ < 8) { const l = pickOne(); if (!l) { g.pick = 0; g.go('break'); return; } const p = at(g.food.world(l.x + 1.5, 1, l.z)); if (style === 'slow') { F.fake('down', p[0], p[1]); yield; F.fake('up', p[0], p[1]); yield* wait(3); } else { yield* line(p[0], p[1], p[0] + 8, p[1] - 10 * k(), style === 'fast' ? 8 : 26); yield* wait(1.2); } }
  }
}
