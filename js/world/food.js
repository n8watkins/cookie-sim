// food.js: the tray, the dough on it, and everything the oven does to them. There is exactly one of these in the kitchen, and it
// is the same dough from the moment a lump lands until the last bite. Scenes move the tray, choose what the lens looks at,
// and let time pass; they never draw a cookie themselves.
import { TraySim, TRAY_W, TRAY_D, makeBall, mound } from '../sim/tray.js';
import { DoughSkin, SkinMaps } from '../sim/doughskin.js';
import { reliefMaterial, reliefBox } from '../sim/relief.js';
import { CookieTwin, Oven, factors, D } from '../sim/dough.js';
import { Item, Material } from '../core/renderer.js';
import { Geo } from '../core/mesh.js';
import { gl, readPixels, tex2D } from '../core/gl.js';
import { shardGeo, CHOCOLATE } from '../sim/shards.js';
import { m4, v3, quat, clamp, lerp, smooth } from '../core/mathx.js';
import { buildTray } from './props.js';
import { doughOf, ovenFor } from '../game/batch.js';
import { TRAY } from './layout.js';

export const FOOD_Y = 0.19;       // height of the paper's surface above the tray's origin
export const TICK = 0.5;          // oven seconds per physics tick

/** Chocolate that has been through dough: a smear on the faces, and a rag of dough climbing up from where it goes in (uv.x: height above the dough, uv.y: above the middle of the piece, cm; the top half stays chocolate however deep it sits). */
export const STUCK = CHOCOLATE.replace('void surface(', 'void choc(') + `
#include <doughcolour>
uniform float uTint,uOven;
void surface(inout Surf s,in V v){ choc(s,v); vec3 q=v.O+v.aux.z*7.3; vec4 a=N3(q*0.36+0.2),b=N3(q*1.1+0.5); if(uOven>0.0){ s.rough=max(s.rough,mix(0.52,0.24,uMelt)); s.spec*=mix(0.6,1.0,uMelt); s.N=normalize(s.N+(vec3(N3(q*0.13).g,N3(q.yzx*0.13+0.4).g,N3(q.zxy*0.13+0.7).g)-0.5)*1.3*uMelt); s.Nd=normalize(mix(s.N,v.N,0.5)); } /* a flat face must not mirror the element like a sheet of paper: dull at first, then soft and wavy */
  if(uMelt>0.98) return; s.N=normalize(mix(v.N,s.N,mix(0.42,1.0,uMelt))); vec4 c=N3(q*3.1+0.1); float n=(a.r-0.5)*0.55+(b.g-0.5)*0.24+(c.r-0.5)*0.05; float k=smoothstep(0.05,-0.08,v.uv.x-n*0.75)*smoothstep(0.16,-0.10,v.uv.y-n*0.8); k=max(k,smoothstep(0.15,0.36,n)*0.55); k*=1.0-uMelt; if(k<=0.0) return;
  vec3 d=lab2lin(doughLab(0.0,uTint)-vec3(11.0-16.0*(c.r-0.5)-9.0*(b.r-0.5),0.0,-2.0)); s.albedo=mix(s.albedo,d,k); s.rough=mix(s.rough,0.62,k); s.sss=mix(s.sss,d*0.35,k); vec3 g=vec3(b.r-0.5,c.r-0.5,c.g-0.5); s.N=normalize(s.N+g*0.9*k); s.Nd=normalize(mix(s.Nd,v.N,0.5*k)); }`;
/**
 * The solid shards sticking out of raw dough: one mesh, one transform per shard. They ride the dough down as it slumps, and as
 * each one melts it settles to exactly where the skin draws it, and the skin takes over.
 */
export const RIDE = `uniform sampler2D uXf; void ride(inout vec3 p,inout vec3 n){ int id=int(aAux.w+0.5); vec4 a=texelFetch(uXf,ivec2(0,id),0),q=texelFetch(uXf,ivec2(1,id),0),h=texelFetch(uXf,ivec2(2,id),0); p=qrot(q,p*a.w)+a.xyz; n=qrot(q,n); vUV=vec2(p.y-(h.x+h.y*dot(p.xz-a.xz,h.zw)),p.y-a.y); }`;
/** One shard c of the lump b (as makeBall made it, standing at x, z): where it sticks out, and how far it has slid and melted so far. */
export function shardOf(b, c, x, z, lump) {
  const R = (k, s) => { const v = Math.sin((k + s * 57.3) * 127.1) * 43758.5453; return v - Math.floor(v); }, r = Math.hypot(c.x, c.z), rr = Math.min(1, r / b.r), H = b.h * Math.pow(Math.max(0, 1 - Math.pow(rr, 2.5)), 0.56), k = c.seed || 0.5, lean = 0.62 + 0.55 * rr, flat = quat.axis([0, 1, 0], -c.rot);
  return { R: b.r, sink: (c.size || 0.5) * (0.10 + 0.14 * R(k, 5)) + Math.max(0, (b.rough ?? 1) - 1) * 0.11 * b.h, push: R(k, 6) < 0.72 && rr > 0.3 ? clamp(b.r * Math.pow(Math.max(0, 1 - Math.pow(clamp((c.z01 * H + 0.1) / b.h, 0, 1), 1.786)), 0.4) - 0.14 - 0.30 * (c.size || 0.5) - r, 0, 1.6) : 0, x, z, r, cx: r > 1e-4 ? c.x / r : 1, cz: r > 1e-4 ? c.z / r : 0, z01: c.z01, out: 0.10 + 0.16 * R(k, 3), thick: c.thick, H, q: quat.mul(quat.axis([Math.cos(k * 40), 0, Math.sin(k * 40)], lean * (R(k, 1) > 0.42 ? 0.35 + 1.1 * (R(k, 1) - 0.42) : -0.9 + 1.5 * R(k, 1)) * 1.45), flat), flat, lump, m: 0, w: 0 };
}
/** What one step of its CookieTwin does to a shard. */
export function rideOn(s, t) { if (s.m >= 1) return; const i = clamp(Math.floor(s.r / t.dr), 0, t.N - 1); s.H = t.h[i] * (1 + t.g[i]); s.r += t.vc[i] / 1.35 * 1.5 * s.z01 * (2 - s.z01) * 0.95; const T = lerp(t.T[i], t.Ts[i], 0.38 * s.z01); s.m = Math.max(s.m, smooth(40, 52, T)); s.w = Math.max(s.w, smooth(31, 48, T)); } // w shines long before m lets go: handed over while the lump still stands, it would smear down the wall. Same numbers in sim/tray.js
export class Shards {
  /** mat: (the transforms' texture) -> another material to draw them with (the hand has its own). */
  constructor(max, mat = null) {
    this.max = max; this.xf = new Float32Array(max * 12); this.tex = tex2D(3, max, 'rgba32f', { filter: 'nearest' }); this.list = []; this.geo = new Geo();
    this.mat = mat ? mat(this.tex) : new Material('shards', STUCK, { vert: RIDE + 'void vertex(inout vec3 p,inout vec3 n){ ride(p,n); }', defines: { KEEP_LOCAL: true }, noEnv: true, uniforms: { uMelt: 0, uTint: 0.6, uOven: 0, uXf: this.tex } });
    this.item = new Item(this.geo.build(), this.mat, { name: 'shards' });
  }
  clear() { this.list = []; this.geo = new Geo(); this.item.mesh.count = 0; }
  /** b: the lump as makeBall made it, standing at (x, z). lump: its number, handed back to step(). */
  add(b, x, z, lump) {
    for (const c of b.chunks) { if (this.list.length >= this.max) break; const id = this.list.length; this.list.push(shardOf(b, c, x, z, lump)); this.geo.add(shardGeo(c, id)); }
    const m = this.geo.build(); this.item.mesh.free(); this.item.mesh = m; this.write();
  }
  /** One tick. twins: lump number -> CookieTwin. Returns true while anything is still solid. */
  step(twins) {
    let solid = false; for (const s of this.list) { rideOn(s, twins[s.lump]); if (s.m < 1) solid = true; }
    this.write(); return solid;
  }
  write() {
    let mx = 0; this.list.forEach((s, i) => { const k = smooth(0.1, 0.9, s.m), y0 = clamp(s.z01 * s.H + s.out, s.thick * 0.42, s.H - s.thick * (0.02 + s.out) * (s.push > 0 ? 0 : 1)), y1 = Math.max(Math.min(s.z01 * s.H + s.thick * 0.5, s.H + s.thick * 0.42), s.thick * 0.75) - s.thick * 0.5; const deep = (1 - k) * s.sink, r = s.r + (1 - k) * s.push - deep * 0.8 * Math.min(1, s.r / Math.max(s.R, 0.1)); this.xf.set([s.x + s.cx * r, lerp(y0, y1, k) - deep * 0.75, s.z + s.cz * r, s.m >= 1 || s.gone ? 0 : 1 - 0.08 * k, ...quat.slerp(s.q, s.flat, k), s.H - s.push * 2.2, -s.H * 0.9 * Math.pow(Math.min(1, s.r / Math.max(s.R, 0.1)), 1.5) / Math.max(s.R, 0.1) * 1.4, s.cx, s.cz], i * 12); if (s.m < 1) mx = Math.max(mx, s.w); });
    gl.bindTexture(gl.TEXTURE_2D, this.tex.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, this.max, gl.RGBA, gl.FLOAT, this.xf); gl.bindTexture(gl.TEXTURE_2D, null); this.mat.uniforms.uMelt = mx;
  }
}

export class Food {
  constructor(g) {
    this.g = g; const q = g.quality; this.sim = new TraySim({ simW: 256, synW: q ? 1536 : 1024 }); this.skin = new DoughSkin(this.sim); this.tray = buildTray(g.r);
    const ww = q > 1 ? 2048 : q ? 1536 : 1024, fw = q > 1 ? 1536 : 1024; this.wide = new SkinMaps(ww, ww * 0.75); this.fine = new SkinMaps(fw, fw * 0.75, { chunks: true });
    this.mat = reliefMaterial('food', SHADE, { defines: { LENS: true, CRAGS: true, RAWCRAGS: true, MAXS: q > 1 ? 96 : q ? 64 : 48 }, uniforms: { uCrag: 0.3, uPop: this.pops = new Float32Array(16 * 4), uTremble: 0, uFilm: 0 } });
    this.item = new Item(reliefBox(TRAY_W, 5.2, TRAY_D), this.mat, { name: 'food', uniforms: { uH: this.wide.H, uNm: this.wide.N, uCm: this.wide.C, uPm: this.wide.P, uH2: this.fine.H, uNm2: this.fine.N, uCm2: this.fine.C, uPm2: this.fine.P, uBoxS: [TRAY_W, 5.2, TRAY_D, TRAY_W / ww], uRegionR: [0, 0, 0, 0], uLensR: [0, 0, 1e-3, 1e-3], uLensT: 14 / fw } }); g.r.add(this.item); this.shards = new Shards(320); g.r.add(this.shards.item); this.hand = null;
    this.finePeriod = 1 / 20; this.widePeriod = 1 / 5; this._f = this._w = 9; this._pop = 0; this.oven = new Oven(190); this.reset(g.batch);
  }
  /** A clean sheet of paper. */
  reset(batch) {
    this.batch = batch; const d = this.dough = doughOf(batch); this.f = factors(d); this.sim.reset(d, batch.seed % 9973); this.shards.clear(); this.letGo(); this.lumps = []; this.log = []; this.time = 0; this.acc = 0; this.maxH = 0.5; this.lensR = [0, 0, 14, 10.5]; this.cpu = null; this._molten = false; this.pops.fill(0); this.skin.bang = 0; this.skin.cool = 0; this.relook(); this.dirtyFine = this.dirtyWide = this.dirtyDist = true;
    this.place(TRAY); this.rate = 0; this.oven.inside = false; this.oven.lit = true; this.oven.air = this.oven.tray = 22; this.oven.door = 0; this.shards.mat.uniforms.uOven = 0; this.mat.uniforms.uTremble = 0;
  }
  /** Call when a choice that changes the dough's looks or behaviour has been made (after folding, after the afternoon). */
  relook() { const b = this.batch, d = this.dough = doughOf(b); this.f = factors(d); this.sim.dough = { ...this.sim.dough, ...d }; this.sim.f = this.f; Object.assign(this.skin.look, { tint: clamp(b.butter.brown, 0, 1.6), gloss: b.gloss, crag: lerp(1, 0.25, b.over), under: b.under, over: b.over, dust: b.dust, damp: 1 - b.chill, seed: (b.seed % 97) * 0.13 }); this.shards.mat.uniforms.uTint = clamp(b.butter.brown, 0, 1.6); for (const l of this.lumps) l.twin.f = this.f; this.dirtyFine = this.dirtyWide = true; }
  /**
   * Put a lump down. l: {x, z, mass, seed, axis?, squash?, flat? (0 as rolled .. 0.35 thrown down hard; below 0 = taller), rough?, chunks?} with x, z in tray cm (0,0 = middle, +z toward the baker).
   * chunks: [{x, z, z01, rot, size, thick, planes, seed, ref?}] relative to the lump; use chunksOf(batch, lump) from game/batch.js.
   */
  add(l) {
    const b = this._ball(l); this.sim.addBall(b); this.shards.add(b, l.x, l.z, this.lumps.length);
    const e = { ...l, r: b.r, h: b.h, chunks: b.chunks, twin: new CookieTwin(b.r, b.h, this.f), i: this.lumps.length }; e.twin.T.forEach((_, i) => { if (e.twin.h[i] > 0) e.twin.T[i] = e.twin.Ts[i] = b.T; }); e.look = e.twin.look(); this.lumps.push(e); this.maxH = Math.max(this.maxH, b.h * 1.25); this._touch(); return e;
  }
  /** Put every lump down again where it is: the dough's temperature is set when it lands, so do this when the afternoon has cooled it. */
  relay() { if (this.lumps.length && !this.log.length) this.unput(-1); }
  /** Take lump i off the paper again, before baking. Returns its description, ready for hold() or add(). The others keep their places. */
  unput(i) { const L = this.lumps.map(({ x, z, mass, seed, axis, squash, flat, rough, chunks, pieces, T }) => ({ x, z, mass, seed, axis, squash, flat, rough, chunks, pieces, T })), out = i >= 0 ? L.splice(i, 1)[0] : null; this.sim.reset(this.dough, this.batch.seed % 9973); this.shards.clear(); this.lumps = []; this.maxH = 0.5; for (const l of L) this.add(l); this._touch(); return out; }
  /** A baked cookie leaves the tray (somebody is holding it) or comes back. Its grease stays on the paper. */
  gone(i, on = true) { const l = this.lumps[i], o = ((i + 1) & 31) * 4; if (!l || !!l.gone === on) return; l.gone = on; const t = this.sim.lumpTab; if (on) { l._z = t[o + 2]; t[o + 2] = -1000; } else t[o + 2] = l._z; for (const s of this.shards.list) if (s.lump === i) s.gone = on; this.shards.write(); this.dirtyFine = this.dirtyWide = true; }
  _ball(l) { const b = makeBall(l.x || 0, l.z || 0, l.seed, { mass: l.mass, rough: l.rough ?? this.skin.look.crag }); if (l.chunks) b.chunks = l.chunks; if (l.axis != null) b.axis = l.axis; if (l.squash != null) b.squash = l.squash; if (l.flat) { b.r *= 1 + l.flat; b.h /= (1 + l.flat) * (1 + l.flat); } b.T = l.T ?? this.f.T0; return b; }

  /** A second, spare patch of dough simulation. The hand uses it while there are lumps to carry; the turn uses it after that. */
  get spare() { if (!this._spare) { const sim = new TraySim({ simW: 256, synW: 512 }); this._spare = { sim, skin: new DoughSkin(sim) }; } return this._spare; }
  /**
   * Hold a lump in the air: the very lump add(l) would put down, same crags, same shards. Move it with holdAt(). Hide it with letGo().
   * The lump stands on the origin of the matrix, y up, about {r, h} cm (returned).
   */
  hold(l) {
    const { sim, skin } = this.spare; if (!this.hand) { const maps = new SkinMaps(768, 768, { chunks: true }), mat = reliefMaterial('handful', '', { defines: { CRAGS: true, RAWCRAGS: true, MAXS: 64 }, uniforms: { uCrag: 0.3 } }); const item = new Item(reliefBox(1, 1, 1), mat, { name: 'handful', uniforms: { uH: maps.H, uNm: maps.N, uCm: maps.C, uPm: maps.P, uRegionR: [0, 0, 0, 0] } }); this.hand = { maps, mat, item, shards: new Shards(320) }; this.g.r.add(item); this.g.r.add(this.hand.shards.item); }
    const H = this.hand, b = this._ball({ ...l, x: 0, z: 0 }), w = b.r * 2 * 1.35 + 0.8; sim.reset(this.dough, this.batch.seed % 9973); sim.addBall(b); Object.assign(skin.look, this.skin.look); skin.bang = skin.cool = 0; skin.updateDistance(); skin.paint(H.maps, [0, 0, w, w]); if (H.item.mesh.w !== w) { H.item.mesh.free(); H.item.mesh = reliefBox(w, b.h * 1.4 + 0.3, w); H.item.mesh.w = w; }
    H.item.uniforms.uFrom = [l.x || 0, 0, l.z || 0]; H.shards.mat.uniforms.uTint = this.shards.mat.uniforms.uTint; H.item.uniforms.uBoxS = [w, b.h * 1.4 + 0.3, w, w / H.maps.w]; H.mat.uniforms.uCrag = 0.30 * lerp(1, 0.45, this.batch.over); H.shards.clear(); H.shards.add(b, 0, 0, 0); H.item.visible = H.shards.item.visible = true; H.lump = l; this.holdAt(m4.id()); return { r: b.r, h: b.h };
  }
  holdAt(m) { const H = this.hand; if (!H) return; H.item.model = H.shards.item.model = m; H.item.uniforms.uInv = m4.inv(m); }
  letGo() { if (this.hand) { this.hand.item.visible = this.hand.shards.item.visible = false; this.hand.lump = null; } }
  _touch() { this.sim.dirty = false; this.dirtyDist = this.dirtyFine = this.dirtyWide = true; this.cpu = null; }
  /** Move the tray and everything on it. pos = where the tray's underside centre is; angles in radians. */
  place(pos, yaw = 0, pitch = 0, roll = 0) { this.pos = pos.slice(); this.rot = quat.euler(pitch, yaw, roll); this.model = m4.trs(pos, this.rot); this.tray.setModel(this.model); this.item.model = this.shards.item.model = m4.mul(this.model, m4.trs([0, FOOD_Y, 0])); this.inv = this.item.uniforms.uInv = m4.inv(this.item.model); }
  /** tray cm -> world, and back */
  world(x, y, z) { return m4.point(this.item.model, [x, y, z]); }
  local(p) { return m4.point(this.inv, p); }
  /** Where a world ray meets the tray's paper, in tray cm: [x, z] */
  hit(ray, y = 0.4) { const o = m4.point(this.inv, ray.o), d = m4.dir(this.inv, ray.d); if (Math.abs(d[1]) < 1e-5) return null; const t = (y - o[1]) / d[1]; return t > 0 ? [o[0] + d[0] * t, o[2] + d[2] * t] : null; }
  visible(on) { this.tray.visible(on); this.item.visible = this.shards.item.visible = on; }
  /** What deserves fine detail: a patch centred on (x, z), w cm wide (3:4). Cheap to call every frame. */
  lens(x, z, w = 14) { const L = this.lensR; if (Math.abs(L[0] - x) > w * 0.07 || Math.abs(L[1] - z) > w * 0.07 || Math.abs(L[2] / w - 1) > 0.12) { this.lensR = [x, z, w, w * 0.75]; this.dirtyFine = true; } }

  /** Push the tray home into the hot oven, or take it out. Only says what the dough is standing in; place() moves the picture. */
  putIn() { const o = this.oven; this.shards.mat.uniforms.uOven = 1; o.set = ovenFor(this.batch.fire); if (!this.log.length) o.cav = o.set; o.inside = true; }
  takeOut() { this.oven.inside = false; }
  /** Let `sec` oven seconds pass, in whole ticks. Heat or cooling follows putIn()/takeOut(). Returns how many ticks ran. */
  bake(sec, opts = {}) { this.acc += sec; let n = 0; while (this.acc >= TICK) { this.acc -= TICK; this.tick(TICK, opts); n++; } return n; }
  tick(dt, { cooling = !this.oven.inside } = {}) {
    const o = this.oven, hot = o.hot; o.set = ovenFor(this.batch.fire); o.step(dt); this.time += dt; this.sim.step(dt, { air: o.air, tray: o.tray, cooling, hot, hotK: this.g.hotK ?? 1 }); this.log.push([dt, o.air, o.tray, cooling ? 1 : 0]);
    let mh = 0; for (const l of this.lumps) { const k = (this.g.hotK ?? 1) * o.hotAt(l.x / (TRAY_W / 2), l.z / (TRAY_D / 2)); l.twin.step(dt, o.air + k, o.tray + k * 0.6, cooling); l.look = l.twin.look(); mh = Math.max(mh, l.look.height, l.look.rimHeight); }
    if (!this._molten) this._molten = !this.shards.step(this.lumps.map(l => l.twin));
    if (this.lumps.length) this.maxH = Math.max(0.6, mh * 1.22 + 0.45); this.sim.dirty = false; this.dirtyDist = this.dirtyFine = this.dirtyWide = true; this.cpu = null;
  }
  /** Average of what the lumps are doing, for anyone who needs one number. */
  mean(k) { const L = this.lumps; return L.length ? L.reduce((s, l) => s + l.look[k], 0) / L.length : 0; }
  /** A crackle bursts at tray position (x, z): the sound and this tiny dimple must happen in the same frame. */
  pop(x, z, size = 1) { const i = this._pop++ % 16; this.pops.set([x, z, 0, size], i * 4); }

  /** Once a frame: let time pass if somebody set `rate` (oven seconds per second), and repaint whatever is out of date, a little at a time. */
  update(dt) {
    if (this.rate > 0) this.bake(dt * this.rate);
    this._f += dt; this._w += dt; const P = this.pops; for (let i = 0; i < 16; i++) if (P[i * 4 + 3] > 0) { P[i * 4 + 2] += dt; if (P[i * 4 + 2] > 0.5) P[i * 4 + 3] = 0; }
    this.mat.uniforms.uCrag = lerp(0.30, 0.09, smooth(120, 420, this.time)) * lerp(1, 0.45, this.batch.over); const U = this.item.uniforms; U.uBoxS[1] = Math.min(5.2, this.maxH); if (!this.item.visible) return;
    const fine = this.dirtyFine && this._f >= this.finePeriod, wide = this.dirtyWide && this._w >= this.widePeriod && (!fine || this._w > this.widePeriod * 2); if (!fine && !wide) return; if (this.dirtyDist) { this.skin.updateDistance(); this.sim.drawChunks(); this.dirtyDist = false; }
    if (fine) { this.skin.paint(this.fine, this.lensR); U.uLensR = this.lensR.slice(); U.uLensT = this.lensR[2] / this.fine.w; this.dirtyFine = false; this._f = 0; } if (wide) { this.skin.paint(this.wide); this.dirtyWide = false; this._w = 0; const pu = this.tray.paper.uniforms; pu.uDough = this.sim.S; pu.uGrease = smooth(60, 420, this.time); }
  }
  /** Repaint everything now (after a jump in time, or before a still). */
  flush() { this._f = this._w = 99; this.dirtyFine = this.dirtyWide = this.dirtyDist = true; this.update(0); this._w = 99; this.update(0); }

  /** Copy the tray's shape to the CPU so taps, salt and the hand know where the food is. Costs a millisecond or two; not every frame. */
  sync() { const s = this.sim, w = s.simW, h = s.simH; if (!this.cpu) { this.cpu = { S: readPixels(s.fS, 0, 0, w, h), B: readPixels(s.F.BCE[s.i.B], 0, 0, w, h) }; } return this.cpu; }
  /** {h: height in cm above the paper, T: core temperature, set, dry, skin} at tray position */
  at(x, z) { const c = this.sync(), s = this.sim; const i = Math.floor((x / TRAY_W + 0.5) * s.simW), j = Math.floor((z / TRAY_D + 0.5) * s.simH); if (i < 0 || j < 0 || i >= s.simW || j >= s.simH) return { h: 0, T: 22, set: 0, dry: 0, skin: 0 }; const o = (j * s.simW + i) * 4; return { h: c.S[o] * c.S[o + 1], T: c.B[o], set: c.B[o + 2], dry: c.B[o + 3], skin: c.S[o + 3] }; }
  /** The lump nearest to a tray position, or null when the finger is on bare paper. */
  lumpAt(x, z, slack = 0.6) { let best = null, bd = 1e9; for (const l of this.lumps) { if (l.gone) continue; const d = Math.hypot(l.x - x, l.z - z) - l.look.radius; if (d < bd) { bd = d; best = l; } } return bd < slack ? best : null; }
}

// While water is leaving, the food is never still: highlights tremble, and each crackle leaves a dimple that heals.
const SHADE = `
uniform vec4 uPop[16]; uniform float uTremble,uFilm; // uFilm: 1 = a real film of butter and syrup lies on what is wet, so it mirrors the element as one clean shape
void foodShade(inout Surf s,vec2 xz,vec4 c,vec4 pr,vec4 nm,vec3 lp){
  float fk=uFilm*smoothstep(0.25,0.85,pr.g)*(1.0-pr.b); if(fk>0.001){ s.albedo*=mix(vec3(1.0),vec3(0.80,0.70,0.56),fk); s.coat=mix(s.coat,1.0,fk); s.coatRough=mix(s.coatRough,0.10,fk); s.coatN=normalize(mix(s.coatN,s.Nd,0.85*fk)); }
  float k=uTremble*(0.35+0.65*pr.g); if(k>0.001){ float t=F_jit.w; vec4 a=N3(vec3(xz*0.32,t*0.9)),b=N3(vec3(xz*0.75+0.3,t*1.7)); vec2 d=((a.rg-0.5)*0.55+(b.rg-0.5)*0.35)*k; s.coatN=normalize(s.coatN+vec3(d.x,0.0,d.y)); s.N=normalize(s.N+vec3(d.x,0.0,d.y)*0.30*pr.g); }
  for(int i=0;i<16;i++){ vec4 p=uPop[i]; if(p.w<=0.0) continue; vec2 e=xz-p.xy; float r=length(e),R=0.055*p.w*(1.0+p.z*3.0); if(r>R*2.4) continue; float life=exp(-p.z*7.0); float ring=exp(-pow((r-R)/(R*0.45),2.0)); vec2 n=e/max(r,1e-3)*(r<R?1.0:-1.0)*ring*0.9*life; s.N=normalize(s.N+vec3(n.x,0.0,n.y)); s.coatN=normalize(s.coatN+vec3(n.x,0.0,n.y)); s.coat=max(s.coat,ring*life*0.9); s.ao*=1.0-0.5*life*smoothstep(R,0.0,r); }
}`;
