// hero.js: the break and the bite. A cookie closer than anything before it, held level by two hands outside the picture. Draw one side
// away: it strains, the rim gives, and the crack runs to the far side as far as the hand asks. Then a half goes down, out of the
// picture, and the eyes shut.
import { Station } from '../game/game.js';
import { HeroCookie } from '../world/hero.js';
import { Eyelids } from '../world/eyelids.js';
import { Bits, crumbGeo } from '../world/bits.js';
import { Material } from '../core/renderer.js';
import { TRAY } from '../world/layout.js';
import { m4, v3, quat, clamp, lerp, smooth, damp, rng, noise1 } from '../core/mathx.js';

const HOLD = [TRAY[0] + 1, 19, TRAY[2] + 14]; // where the hands hold it: high enough that what is behind it is the dark stone beyond the tray
const CRUMB = `uniform vec3 uCol; void surface(inout Surf s,in V v){ vec4 a=N3(v.O*0.9+v.inst.x*7.0),b=N3(v.O*2.6+v.inst.y*3.0); s.albedo=mix(uCol,uCol*vec3(0.42,0.26,0.16),smoothstep(0.55,0.9,v.inst.z))*(0.75+0.5*a.r); s.rough=0.88; s.N=normalize(v.N+0.9*(vec3(a.g,b.r,b.g)-0.5)); s.Nd=normalize(mix(s.N,v.N,0.6)); s.sss=vec3(0.45,0.32,0.18); s.powder=0.3; }`;
// the bands of cookie each bite goes through, from the rim to the middle (0 = middle, 1 = rim)
// how the hands present it, closed -> open: up on the screen and towards the lens in cm, tipped (radians, + shows more of the top), and how wide it opens
export const SHOW = { up: [0.30, 0.25], near: [0, -6], tilt: [0.16, -0.06], open: 2.10, pitch: 0.46, wide: 2.02 };
const BITES = [[0.80, 1.00], [0.56, 0.80], [0.32, 0.56], [0.10, 0.32], [0.00, 0.10]];

export class Break extends Station {
  build() {
    const g = this.g; this.about = 'A cookie, held in two hands. Draw one side away to break it. Then draw a half down, towards you, to eat it.'; this.hero = new HeroCookie(this, g.quality); g.eyes = this.eyes = new Eyelids(g.r);
    this.crumbs = new Bits(this, { max: 170, geos: [crumbGeo(3, 0.42, 7), crumbGeo(8, 0.5, 6), crumbGeo(21, 0.38, 8)], mat: new Material('heroCrumb', CRUMB, { noEnv: true, uniforms: { uCol: [0.55, 0.36, 0.17] } }), r: 0.35, bounce: 0.25, name: 'crumb' });
    this.crumbs.ground = (x, z) => Math.abs(x - TRAY[0]) < 18 && Math.abs(z - TRAY[2]) < 13.5 ? TRAY[1] + 0.2 : 0; this.crumbs.hit = (b, sp) => { if (sp > 40 && g.t - (this._pat || 0) > 0.05) { this._pat = g.t; g.audio.eat.crumb(clamp(b.s * 2.2)); } };
    this.hero.strings.onPart = s => { g.audio.eat.string(clamp(s.r * 4)); }; this.handle = () => this.hero.R && this.phase === 'break' ? m4.point(this.hero.model, [this.hero.R * 0.35, this.hero.top, this.hero.R * 0.4]) : this.phase === 'half' ? this.hero.half(1).centre() : HOLD; this.reset();
  }
  reset() { this.phase = 'off'; this.pull = this.want = this.vel = 0; this.tip = 0; this.cracked = false; this.free = 0; this.gap = 0; this.dragMode = null; this.sideHeld = 1; this.share = 0.5; this.off = [[0, 0, 0], [0, 0, 0]]; this.offV = [[0, 0, 0], [0, 0, 0]]; this.offWant = [null, null]; this.grab2 = 1; this.whole = false; this.n = 0; this.biteT = 0; this.shutT = 0; this.jaw = 0; this.autoT = 0; this.strain = 0; this.spawned = new Set(); this.breath = 0; this.sat = 0; this.ready = false; this.tick = 0; }
  begin() { this.reset(); this.hero.visible(false); this.hero.strings.clear(); this.crumbs.clear(); this.eyes.set(0); this.g.hero = null; }

  /** The numbers of this cookie that decide how it breaks. */
  measure() {
    const h = this.hero, t = h.twin, T = t.T[0], dryMid = t.at(0.3).dry, rim = t.at(0.93); this.T = T; this.soft = smooth(32, 62, T); this.brittle = smooth(0.52, 0.74, dryMid); this.raw = 1 - smooth(0.2, 0.7, t.at(0.2).set);
    this.flop = clamp(Math.max(this.soft * (1 - 0.8 * this.brittle), this.raw * 0.9)); this.snap = clamp(Math.max(1 - smooth(30, 44, T), this.brittle) * (1 - this.raw)); this.rimDry = rim.dry; this.rimThick = rim.h; this.wet = clamp(1 - smooth(0.42, 0.58, t.at(0.15).dry));
    const s = clamp(h.R / 4.2, 0.55, 1.7); this.load = lerp(lerp(0.42, 0.85, this.flop), 0.55, this.snap) * s; this.fullPull = lerp(lerp(3.5, 4.6, this.flop), 2.7, this.snap) * s; this.runs = lerp(lerp(2.4, 1.1, this.flop), 16, this.snap); this.sagAt = 0.0035 + 0.030 * this.flop * smooth(40, 85, T) + 0.010 * this.flop + 0.012 * this.raw;
  }
  take() { // the cookie leaves the tray's drawing and becomes a solid
    const g = this.g, f = g.food; g.pick = clamp(g.pick | 0, 0, Math.max(0, f.lumps.length - 1)); if (!f.lumps.length) return false; this.hero.from(f, g.pick); f.gone(g.pick, true); g.hero = this.hero; this.measure(); const b = f.batch, t = b.butter.brown; this.crumbs.kinds[0].item.mat.uniforms.uCol = [0.60 - 0.10 * t, 0.40 - 0.13 * t, 0.19 - 0.07 * t]; return true;
  }
  enter(from) {
    const g = this.g; this.reset(); this.crumbs.clear(); this.eyes.set(0); if (!this.take()) { g.go(this.next); return; } this.phase = 'break'; const R = this.hero.R, w = Math.max(R * SHOW.wide, this.hero.top * 2.5) * (g.w < g.h ? 0.87 : 1); this.base = HOLD.slice(); this.hero.visible(true); g.audio.room.at('tray'); g.audio.muffle(0);
    g.setDay(g.batch.day, { center: HOLD, extent: Math.max(8, R * 1.9) }); g.lamp({ pos: [HOLD[0] + 24, HOLD[1] + 17, HOLD[2] + 17], axis: v3.norm([-24, -17, -17]), cosOuter: 0.86, color: this.fill(), radius: 3.2, near: 12, far: 70, fov: 0.62 });
    g.r.points[0].pos = [HOLD[0] - 13, HOLD[1] + 5, HOLD[2] + 15]; g.r.points[0].color = [150, 104, 66]; g.r.points[0].radius = 5; g.r.points[1].color = [0, 0, 0]; g.r.points[2].color = [0, 0, 0];
    this.pose(0); g.cam.to({ at: HOLD, yaw: 0.10, pitch: SHOW.pitch, dist: 23 + R * 1.2, w, h: w * 0.60, ap: 0.55, ex: 1.0, rise: 0.02, focus: [HOLD[0], HOLD[1] + 0.5, HOLD[2] + 0.8] }, from ? 1.3 : 0); g.relight([HOLD[0], HOLD[1] + 6, HOLD[2] + 8]); this.rise = from ? 1 : 0; this.lastTell = 0;
  }
  fill() { const d = this.g.batch.day, k = lerp(1500, 1000, d); return [k * 1.0, k * 0.72, k * 0.47]; } // a lamp somewhere in the room behind your shoulder, warm and low
  leave(to) { const g = this.g; g.lamp({}); for (const p of g.r.points) p.color = [0, 0, 0]; this.crumbs.clear(); if (g.stations[to] && g.stations[to].missing) { this.eyes.set(0); this.hero.visible(false); g.audio.muffle(0); } this.phase = 'done'; }
  settle(batch) { super.settle(batch); const g = this.g; if (!this.take()) return; this.finish(); this.hero.strings.clear(); this.phase = 'done'; this.gap = 1.2; this.tip = 1; this.base = HOLD; this.hero.pose({ model: m4.trs(HOLD), open: 1.4, roll: 0.2, tip: -9, joined: false, gap: 1.2 }); }
  finish() { const g = this.g; g.hero = this.hero; this.hero.eaten = this.grab2; this.hero.bite = 0; this.hero.bite = 1; if (!g.batch.eaten.includes(g.pick)) g.batch.eaten.push(g.pick); }

  // ------------------------------------------------------------------ hands
  down(f) {
    this.idleN = 0; if (this.phase === 'shut') { this.close(); return; } this.sat = 0; const c = this.g.r.project(this.hero.model ? m4.point(this.hero.model, [0, 0, 0]) : HOLD, this.g.w, this.g.h); this.startSide = f.x < c[0] ? -1 : 1; this.dragMode = null; this.pull0 = this.want; this.fx = f.x; this.fy = f.y; this.strain = 1;
    if (this.phase === 'half') { this.grab2 = this.startSide > 0 ? 1 : 0; this.g0 = this.off[this.grab2].slice(); }
  }
  move(f) {
    if (this.phase === 'shut' || this.phase === 'gone') return; const k = this.g.cam.cmPerPx, dx = (f.x - this.fx) * k, dy = (f.y - this.fy) * k;
    if (this.dragMode === 'eat' && dy < this.hero.R * 0.35 && Math.abs(dx) > Math.max(dy * 1.1, 0.5)) { this.dragMode = null; this.whole = false; this.offWant = [null, null]; } // it started crooked: they meant sideways after all
    if (!this.dragMode) { if (Math.hypot(f.x - this.fx, f.y - this.fy) < 7) return; this.dragMode = this.phase === 'half' ? 'half' : dy > Math.abs(dx) * 1.5 ? 'eat' : 'pull'; if (this.dragMode === 'eat' && dy < 0.35) { this.dragMode = null; return; } if (this.dragMode === 'pull') { this.sideHeld = this.want < 0.12 ? Math.sign(dx) || 1 : this.startSide; } if (this.dragMode === 'eat') { this.whole = true; this.grab2 = this.startSide > 0 ? 1 : 0; this.g0 = [0, 0, 0]; } }
    if (this.dragMode === 'pull') this.want = clamp(this.pull0 + dx * this.sideHeld, 0, this.fullPull * 1.5); else { const o = [this.g0[0] + dx * (this.whole ? 0.5 : 1), this.g0[1] - Math.max(dy, -2.5) * 0.92, this.g0[2] + Math.max(0, dy) * 1.5]; if (this.whole) this.offWant = [o, o]; else this.offWant[this.grab2] = o; }
  }
  up(f) {
    if (this.phase === 'shut') { this.release(); return; } if (this.dragMode === 'eat' || this.dragMode === 'half') { const o = this.off[this.grab2]; if (-o[1] > this.hero.R * 0.55 || (f.vy > 500 && -o[1] > 0.5)) this.go = true; else { this.offWant = [null, null]; if (this.whole) this.letBack = true; } } this.dragMode = null; this.strain = 0;
  }
  // ------------------------------------------------------------------ the break
  crack() {
    const g = this.g, h = this.hero; this.cracked = true; const k = clamp(0.45 + 0.55 * Math.max(this.snap, this.rimDry * 0.8) - 0.35 * this.raw); g.audio.eat.crack({ k, dry: this.rimDry, thick: this.rimThick }); g.buzz(12); g.cam.shake = 0.035 * k; this.vel += 3.2 * (0.3 + this.snap); this.kick = 1; this.drop(Math.round(lerp(4, 16, this.snap)), h.R * 0.93, 1.0); g.tell('The rim cracks.');
  }
  /** Crumbs let go of the break at z. */
  drop(n, z, v = 0.4) { const h = this.hero, R = this.R || (this.R = rng(77)); for (let i = 0; i < n; i++) { const k = R() < 0.5 ? 0 : 1, zz = z + R.range(-0.5, 0.35), s = Math.pow(R(), 2.6) * 0.34 + 0.05, p = h.half(k).at(h.info.path(zz) - h.half(k).side * 0.04, R.range(0.05, 0.9) * this.rimThick, zz); this.crumbs.spawn({ p, s, v: [h.half(k).side * -R.range(0, 16) * v, R.range(-4, 22) * v, R.range(-6, 14) * v], c: [R(), R(), R() * (0.7 + 0.6 * this.rimDry), 0] }); } }
  part() { const g = this.g; this.phase = 'half'; this.free = 0.001; this.ready = false; g.audio.eat.crack({ k: clamp(0.22 + 0.5 * this.snap), dry: this.rimDry, thick: this.rimThick * 0.8 }); g.buzz(8); if (this.flop > 0.75) g.audio.eat.flop(this.flop); this.drop(Math.round(lerp(3, 12, this.snap)), -this.hero.R * 0.9, 0.7); this.dragMode = null; this.offWant = [null, null]; const f = g.finger; if (f.down) { this.grab2 = this.sideHeld > 0 ? 1 : 0; this.fx = f.x; this.fy = f.y; this.g0 = [0, 0, 0]; this.dragMode = 'half'; } g.tell('It comes apart in two halves. Draw one down to eat it.'); }
  /** Where the hands are. e: extra pull from breathing. */
  pose(e) {
    const h = this.hero, R = h.R, p = clamp((this.pull + e - this.load) / (this.fullPull - this.load), 0, 1.3), ld = clamp((this.pull + e) / this.load, 0, 1), jn = this.phase === 'break' || this.phase === 'off'; const f = this.free, settleIn = f > 0 ? 1 - Math.pow(0.02, f) : 0;
    const zt = this.cracked ? lerp(R, -R * 0.96, this.tip) : lerp(R + 0.75, R - 0.55, ld * ld); let open = this.cracked ? 0.035 + (SHOW.open - 0.22) * Math.pow(p, 1.12) * smooth(0, 0.35, this.tip) + 0.05 * (this.kick || 0) : 0.018 * ld * ld; if (!jn) open = lerp(Math.max(open, SHOW.open - 0.25), SHOW.open, settleIn);
    const roll = lerp(lerp(0.03, 0.20, this.flop) * ld + (0.16 + 0.34 * this.flop) * Math.min(1, p), 0.34, settleIn), sag = this.sagAt * (0.35 * ld + 0.65 * smooth(0, 0.9, p)), present = smooth(0.05, 0.9, p);
    this.open = open; const t = this.g.t, low = this.rise > 0 ? -3.2 * this.rise * this.rise : 0, mv = this.whole ? this.off[0] : [0, 0, 0], P = SHOW.pitch, tilt = lerp(SHOW.tilt[0], SHOW.tilt[1], present) - 0.05 * ld * (1 - present) + 0.012 * noise1(t * 0.4, 8) + (this.whole ? 0.10 * -mv[1] : 0);
    const sh = lerp(0.5, this.sideHeld > 0 ? 0.70 : 0.30, this.shareK || 0), up = lerp(SHOW.up[0], SHOW.up[1], present), nr = lerp(SHOW.near[0], SHOW.near[1], present * present), o = { open, roll, tip: zt, joined: jn, gap: jn ? 0 : 0.06 + 0.16 * settleIn, sag, share: sh }, q = quat.axis([1, 0, 0], tilt);
    // the hands keep the break where you are looking, whatever the halves do
    h.pose({ model: m4.trs([0, 0, 0], q), ...o }); const c = v3.mul(v3.add(h.half(0).at(0, h.top * 0.5, 0), h.half(1).at(0, h.top * 0.5, 0)), 0.5), at = v3.add(this.base, [0.05 * noise1(t * 0.37, 1) + mv[0], up * Math.cos(P) + nr * Math.sin(P) + 0.10 * noise1(t * 0.5, 3) + low + mv[1], -up * Math.sin(P) + nr * Math.cos(P) + mv[2]]); h.pose({ model: m4.trs(v3.sub(at, c), q), ...o }); if (this.g.cam.s.focus && this.g.at === this) { const e = jn ? 0.35 : 0.1; this.g.cam.s.focus.target = v3.mul(v3.add(h.half(0).at(0, h.top * 0.6, h.R * e), h.half(1).at(0, h.top * 0.6, h.R * e)), 0.5); }
    // apart: one half comes to lie a little in front of the other, so both broken faces are in the picture
    if (!jn) for (const q of h.halves) { const fs = this.sideHeld > 0 ? 1 : -1, front = q.side === fs, e = settleIn * settleIn, b = h.R / 4.3; q.place(m4.mul(m4.trs(front ? [-q.side * 3.3 * b * e, -1.0 * e, 1.2 * settleIn] : [-q.side * 2.3 * b * e, 0.95 * settleIn, -1.8 * b * settleIn]), q.model)); }
    if (!jn && !this.whole) for (const q of h.halves) { const o = this.off[q.k]; if (Math.hypot(...o) < 1e-4) continue; const d = Math.max(0, -o[1]); q.place(m4.mul(m4.trs(v3.add(o, q.centre())), m4.mul(m4.trs([0, 0, 0], quat.mul(quat.axis([1, 0, 0], -0.05 * d), quat.axis([0, 0, 1], q.side * 0.045 * d))), m4.mul(m4.trs(v3.mul(q.centre(), -1)), q.model)))); }
  }
  /** Chocolate between the halves, once the crack has gone past a piece that is still liquid. */
  string() {
    const h = this.hero; if (h.liquid < 0.25) return; const zt = lerp(h.R, -h.R * 0.96, this.tip); for (const c of h.info.cuts) { if (this.spawned.has(c.id) || c.melt < 0.5 || c.area < 0.035 || c.w < 0.22 || c.z < zt + 0.12) continue; this.spawned.add(c.id); const lead = c === h.info.cuts[0], n = c.area > 0.30 ? 3 : c.area > 0.12 ? 2 : 1; for (let i = 0; i < n; i++) { if (h.strings.list.length >= 6) return; const u = n === 1 ? 0 : (i / (n - 1) - 0.5) * 0.62, z = c.z + u * c.w, y = c.y - c.h * (0.05 + 0.10 * (i % 2)), r = clamp(c.h * lerp(0.30, 0.20, i % 2), 0.05, 0.17) * (i === 1 && n > 1 ? 0.72 : 1);
      const root = k => () => { const q = h.half(k), x = h.info.path(z) - q.side * 0.07; return { p: q.at(x, y, z), n: v3.norm(m4.dir(q.model, [-q.side, -0.12, 0])) }; }; h.strings.add({ a: root(0), b: root(1), r, stretch: lerp(1.3, 7.2, h.liquid * smooth(33, 62, this.T)) * clamp(h.R / 4.2, 0.7, 1.7) * (lead ? 1.25 : 0.8 + 0.22 * ((c.id * 7 + i * 3) % 3)) }); } }
  }
  // ------------------------------------------------------------------ eyes closed
  shut() { const g = this.g; this.phase = 'shut'; this.shutT = 0; this.n = 0; this.jaw = 0; this.held = false; this.autoT = 0; this.eyes.shut(0.16); g.audio.room.at('dark'); g.audio.muffle(1); this.finish(); g.stations.turn.dial?.prepare(g.batch, g.pick); this.dragMode = null; g.tell('Your eyes close. Press to bite.'); }
  close(auto = false) { if (this.shutT < 0.12 || this.jaw) return; if (this.n >= BITES.length) { this.jaw = 1; this.jawT = 0; this.g.audio.eat.chew(0.4); this.eyes.bite(0.12); return; } const g = this.g, [u0, u1] = BITES[this.n], b = this.hero.band(u0, u1), k = [1, 0.62, 0.42, 0.28, 0.20][this.n]; this.n++; this.jaw = 1; this.jawT = 0; this.grindT = 0; this.autoT = 0; this.eyes.pressTo = 1; g.audio.eat.close({ u0, u1, dry: b.dry, thick: b.thick, cold: 1 - smooth(30, 40, this.T), size: this.hero.lump.mass / 48.6 }); g.cam.shake = 0.30 * k; this.eyes.bite(0.55 * k + 0.12); g.buzz(6 + 16 * k); }
  release() { if (!this.jaw) return; if (this.jawT < 0.09) { this.pend = true; return; } this.pend = false; this.jaw = 0; this.eyes.pressTo = 0; this.autoT = 0; this.g.audio.eat.open(clamp(0.6 - 0.1 * this.n)); }

  update(dt, active) {
    this.eyes.update(dt); if (this.crumbs.awake || this.crumbs.dirty) this.crumbs.update(dt); if (!active || this.phase === 'off' || this.phase === 'done') return; const g = this.g, h = this.hero; if (this.rise > 0) this.rise = Math.max(0, this.rise - dt / 0.9);
    if (this.phase === 'shut') { this.shutT += dt; if (this.shutT > 0.3) g.stations.turn.dial?.step(g.frameMs > 24 ? 5 : 10); if (this.jaw) { this.jawT += dt; if (this.pend) this.release(); else if (!this.auto && this.jawT > 0.38 && (this.grindT += dt) > 0.26) { this.grindT = 0; g.audio.eat.chew(0.55 - 0.08 * this.n); this.eyes.bite(0.10); g.cam.shake = 0.03; } if (this.auto && this.jawT > 0.32) { this.auto = false; this.release(); } } else { this.autoT += dt; if (this.n === 0 && this.shutT > 0.20) { this.auto = true; this.close(); } else if (this.n >= BITES.length && this.autoT > 0.75) { g.go(this.next); return; } else if (this.n < BITES.length && this.autoT > (this.n < 2 ? 2.8 : 1.15)) { this.auto = true; this.close(); } } if (this.shutT > 0.3 && h.shown) h.visible(false); return; }
    // the hand leads, the cookie follows a moment later
    const w = lerp(26, 13, this.flop), n = Math.max(1, Math.ceil(dt / 0.01)); for (let i = 0; i < n; i++) { this.vel += ((this.want - this.pull) * w * w - this.vel * 1.8 * w) * dt / n; this.pull += this.vel * dt / n; } this.pull = Math.max(0, this.pull); this.kick = (this.kick || 0) * Math.pow(0.002, dt); this.shareK = lerp(this.shareK || 0, this.dragMode === 'pull' || this.pull > 0.3 ? 1 : 0, damp(0.12, dt));
    if (this.phase === 'break') {
      if (!this.cracked) { const l = this.pull / this.load; if (l > 0.45 && this.tick < 1) { this.tick = 1; g.audio.eat.crack({ k: 0.10, dry: this.rimDry, thick: this.rimThick * 0.4 }); } if (l > 0.78 && this.tick < 2) { this.tick = 2; g.audio.eat.crack({ k: 0.16, dry: this.rimDry, thick: this.rimThick * 0.5 }); this.drop(1, h.R * 0.95, 0.3); } if (l >= 1) this.crack(); }
      else { const p = clamp((this.pull - this.load) / (this.fullPull - this.load)), own = this.snap * 0.62 + 0.10, target = clamp(Math.max(Math.pow(p, 0.62), own)), was = this.tip; this.tip = Math.min(Math.max(this.tip, target), this.tip + dt * this.runs * (0.4 + 0.6 * Math.min(1, (target - this.tip) * 5))); const v = (this.tip - was) / Math.max(dt, 1e-3); if (v > 0.02) { g.audio.eat.tear({ k: clamp(v * 0.8 + Math.abs(this.vel) * 0.05), wet: Math.max(this.wet, this.raw) }); this.spill = (this.spill || 0) + (this.tip - was) * lerp(26, 60, this.snap) * (1 - 0.7 * this.raw); while (this.spill > 1) { this.spill--; this.drop(1, lerp(h.R, -h.R * 0.96, this.tip) + 0.25); } } this.string(); if (p >= 1 && this.tip > 0.94) this.part(); }
    } else if (this.phase === 'half') { const f0 = this.free; this.free += dt; if (this.free > 0.7 && Math.floor(this.free / 0.45) !== Math.floor(f0 / 0.45) && h.strings.alive > 1) h.strings.snap(); }
    for (let k = 0; k < 2; k++) { const o = this.off[k], v = this.offV[k]; let t = this.offWant[k]; if (this.go && (this.whole || k === this.grab2)) t = [o[0] * 0.98, o[1] - 5 - dt * 40, o[2] + 3]; const ww = t ? 17 : 8; if (!t && Math.hypot(...o) < 1e-3 && Math.hypot(...v) < 1e-2) { o.fill(0); v.fill(0); continue; } t = t || [0, 0, 0]; const m = Math.max(1, Math.ceil(dt / 0.01)); for (let i = 0; i < m; i++) for (let q = 0; q < 3; q++) { v[q] += ((t[q] - o[q]) * ww * ww - v[q] * 1.9 * ww) * dt / m; o[q] += v[q] * dt / m; } }
    if (this.letBack && Math.abs(this.off[0][1]) < 0.02) { this.letBack = false; this.whole = false; }
    this.pose(this.breath); if (h.strings.list.length) h.strings.update(dt, 1 - smooth(34, 52, this.T));
    const c = h.half(this.grab2).centre(), s = g.r.project(c, g.w, g.h); if (-this.off[this.grab2][1] > h.R * 0.5 && s[1] > g.h * 1.02) { this.go = false; this.shut(); }
  }
  idle(t) {
    if (this.phase === 'break') { const k = clamp((t - 1.5) / 2), x = this.g.t; this.breath = this.cracked ? 0.10 * k * Math.sin(x * 1.3) * this.load : k * this.load * (0.50 + 0.42 * Math.sin(x * 1.15)) * clamp(1 - this.pull / this.load); if (!this.cracked && t > 0.3 && !this.g.finger.down && this.want > 0) this.want *= 0.94; } else this.breath = 0;
    if ((this.cracked || this.phase === 'half') && t > 3.2 && t - (this.sat || 0) > 2.4) { this.sat = t; if (!this.hero.strings.snap() && this.phase === 'half') { this.offV[1][1] -= 4; } }
  }
  *bot(style = 'good') {
    const g = this.g, f = (t, x, y) => g.finger.fake(t, x * g.w, y * g.h), wait = function* (s) { const t = g.t + s; while (g.t < t) yield; }, drag = function* (x0, y0, x1, y1, sec, hold = 0) { f('down', x0, y0); yield; const t0 = g.t; while (g.t < t0 + sec) { const k = clamp((g.t - t0) / sec); f('move', lerp(x0, x1, k), lerp(y0, y1, k)); yield; } f('move', x1, y1); yield; yield* wait(hold); f('up', x1, y1); yield; };
    const S = { good: [0.8, 2.6, 0.5, 0.9], fast: [0.1, 0.35, 0.05, 0.25], slow: [6, 5.5, 5, 1.8], silly: [0.1, 0.8, 0.1, 0.4] }[style] || [0.8, 2.6, 0.5, 0.9]; yield* wait(S[0]);
    if (style === 'silly') { for (let i = 0; i < 6; i++) { yield* drag(0.5 + 0.4 * Math.sin(i * 9), 0.5 + 0.4 * Math.cos(i * 5), 0.5 + 0.9 * Math.sin(i * 4 + 1), 0.5 - 0.6 * Math.abs(Math.cos(i * 3)), 0.15); f('down', 0.01, 0.99); f('up', 0.99, 0.01); yield; } }
    for (let i = 0; i < 12 && this.phase === 'break'; i++) { if (style === 'good' && i === 0) { yield* drag(0.62, 0.55, 0.80, 0.56, S[1] * 0.6, 0.3); yield* wait(0.4); yield* drag(0.66, 0.55, 0.60, 0.55, 0.6, 0.2); } yield* drag(0.55, 0.55, 0.97, 0.55, S[1], S[2]); if (style === 'slow') yield* wait(6); }
    yield* wait(S[2] + 0.9); for (let i = 0; i < 6 && this.phase !== 'shut' && g.at === this; i++) yield* drag(0.72, 0.5, 0.60, 1.04, S[3], 0.1); yield* wait(0.8); for (let i = 0; i < 9 && g.at === this; i++) { f('down', 0.5, 0.6); yield; yield* wait(style === 'slow' ? 0.9 : style === 'fast' ? 0.05 : 0.22); f('up', 0.5, 0.6); yield; yield* wait(style === 'slow' && i > 1 ? 4 : style === 'fast' ? 0.08 : 0.5); }
    const t1 = g.t + 25; while (g.at === this && g.t < t1) yield;
  }
}
