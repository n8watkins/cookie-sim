// dial.js: every other cookie this one could have been. The bake is run again from the first second with the same fire and the same
// open doors, and carried on past the moment the door came down until there is only charcoal. Every so often the oven is stopped, one cookie is taken out and
// left on the stone for as long as they really waited, and what it has become is kept. at(t) shows any second in between.
//
// A few dozen stops are not enough to blend blindly: a rim that is in two places at once is a ghost. So both neighbours are stretched until their
// rims agree, and the note each bit of dough carries of where it came from is corrected by the same amount: cracks stay where they are and only open.
import { gl, tex2D, fbo, fullProgram, bindFbo, emptyVAO, caps } from '../core/gl.js';
import { TraySim, TRAY_W, TRAY_D } from './tray.js';
import { DoughSkin } from './doughskin.js';
import { CookieTwin, Oven, D } from './dough.js';
import { ovenFor } from '../game/batch.js';
import { shardOf, rideOn } from '../world/food.js';
import { clamp, lerp, smooth } from '../core/mathx.js';

const STEP = 2, P = 112, TW = 128, TH = 96;                          // oven seconds a step, cells in the patch round the cookie, cells of the small tray
const HEAD = `layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oE;`;
// a rectangle of one simulation, cell for cell
const COPY = `uniform sampler2D uA,uB,uC,uE; uniform ivec2 uOff; ${HEAD}
void main(){ ivec2 q=ivec2(gl_FragCoord.xy)+uOff,n=textureSize(uA,0); if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,n))){ oA=vec4(0,0,0,1); oB=vec4(22,22,0,0); oC=vec4(0); oE=vec4(0); return; } oA=texelFetch(uA,q,0); oC=texelFetch(uC,q,0); oA.w=1.0+oC.w; oB=texelFetch(uB,q,0); oE=texelFetch(uE,q,0); }`;
const COPYM = `uniform sampler2D uM; uniform ivec2 uOff; out vec4 o; void main(){ ivec2 q=ivec2(gl_FragCoord.xy)+uOff; o=any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,textureSize(uM,0)))?vec4(0):texelFetch(uM,q,0); }`;
// the whole tray at half size
const HALF = `uniform sampler2D uA,uB,uC,uE; uniform ivec2 uOff; ${HEAD}
void main(){ ivec2 q=(ivec2(gl_FragCoord.xy)+uOff)*2; vec4 a=vec4(0),b=vec4(0),c=vec4(0),e=vec4(0); for(int j=0;j<2;j++) for(int i=0;i<2;i++){ ivec2 u=q+ivec2(i,j); a+=texelFetch(uA,u,0); b+=texelFetch(uB,u,0); c+=texelFetch(uC,u,0); e+=texelFetch(uE,u,0); } oA=a*0.25; oB=b*0.25; oC=c*0.25; oA.w=1.0+oC.w; oE=e*0.25; oE.z=texelFetch(uE,q,0).z; }`;
const HALFM = `uniform sampler2D uM; uniform ivec2 uOff; out vec4 o; void main(){ ivec2 q=(ivec2(gl_FragCoord.xy)+uOff)*2; o=0.25*(texelFetch(uM,q,0)+texelFetch(uM,q+ivec2(1,0),0)+texelFetch(uM,q+ivec2(0,1),0)+texelFetch(uM,q+ivec2(1,1),0)); }`;
// between two stops. uSa, uSb: corner of each in the atlas. uSize: cells of a stop. uMid: the cookie's middle in it. uK: stretch of a, stretch of b, blend, cm per cell
const MIXH = `uniform vec2 uSa,uSb,uCells,uMid; uniform vec4 uK; uniform ivec2 uOrg; vec2 gA,gB; vec2 inA(vec2 q){ return clamp(q,vec2(0.5),uCells-0.5)+uSa; } vec2 inB(vec2 q){ return clamp(q,vec2(0.5),uCells-0.5)+uSb; }
void aim(){ vec2 p=gl_FragCoord.xy-vec2(uOrg); gA=(p-uMid)*uK.x+uMid; gB=(p-uMid)*uK.y+uMid; }
#define TWO(t) mix(textureLod(t,inA(gA)/vec2(textureSize(t,0)),0.0),textureLod(t,inB(gB)/vec2(textureSize(t,0)),0.0),uK.z)
`;
const MIX = `uniform sampler2D uA,uB,uC,uE; ${MIXH} ${HEAD}
void main(){ aim(); oA=TWO(uA); oB=TWO(uB); oC=TWO(uC); oE=TWO(uE); oE.z=uK.z<0.5?texelFetch(uE,ivec2(inA(gA)),0).z:texelFetch(uE,ivec2(inB(gB)),0).z; if(oA.x<0.006) oA.x=0.0; }`;
const MIXM = `uniform sampler2D uM; ${MIXH} out vec4 o; void main(){ aim(); vec2 p=gl_FragCoord.xy-vec2(uOrg); vec4 a=textureLod(uM,inA(gA)/vec2(textureSize(uM,0)),0.0),b=textureLod(uM,inB(gB)/vec2(textureSize(uM,0)),0.0); a.xy+=(p-gA)*uK.w; b.xy+=(p-gB)*uK.w; o=mix(a,b,uK.z); }`;
const ROW = `uniform sampler2D uP; out vec4 o; void main(){ o=texelFetch(uP,ivec2(int(gl_FragCoord.x),0),0); }`;
const ROWS = `uniform sampler2D uP; uniform vec3 uR; out vec4 o; void main(){ int x=int(gl_FragCoord.x); vec4 a=texelFetch(uP,ivec2(x,int(uR.x)),0),b=texelFetch(uP,ivec2(x,int(uR.y)),0); o=a.w<0.5||b.w<0.5?a:mix(a,b,uR.z); }`;

const FIELDS = ['h', 'g', 'T', 'Ts', 'st', 'dry', 'sk', 'bt', 'bb'];
/** How runny the dough is at most as the next step begins (its t.m is a step old, and on a hot tray that is long ago), with room for lumps that are ahead of this one. */
const runny = t => { let k = 0; for (let i = 0; i < t.N; i++) { const s = 1 - t.st[i]; k = Math.max(k, t.f.mk * D.M * smooth(D.Tm0, D.Tm1, t.T[i]) * Math.exp(D.thin * (clamp(t.T[i], 30, 90) - 40)) * s * s * s * t.h[i] ** 3); } return k * 4 + 2e-4; };
const keepTwin = t => { const o = Object.create(CookieTwin.prototype); Object.assign(o, { N: t.N, dr: t.dr, f: t.f, time: t.time, boil: t.boil, boilPeak: t.boilPeak }); for (const k of FIELDS) o[k] = t[k].slice(); o.R = rimOf(t); return o; };
/** The rim to a fraction of a cell. */
function rimOf(t) { let k = 0; for (let i = 0; i < t.N; i++) if (t.h[i] > 0.05) k = i + 1; if (!k) return t.dr; const a = t.h[k - 1], b = k < t.N ? t.h[k] : 0; return (k - 0.5 + clamp((a - 0.05) / Math.max(a - b, 1e-4))) * t.dr; }

export class TimeDial {
  constructor(g) { this.g = g; this.rough = /dial=coarse/.test(location.search); this.n = this.rough ? 16 : g.quality ? 40 : 28; this.done = -1; this.ready = 0; this.job = null; this.shown = -1; }
  /** Allocated the first time a cookie is eaten, and then kept. */
  _make() {
    if (this.cool) return; const L = caps.float32 && caps.linear32 ? 'rgba32f' : 'rgba16f'; this.hot = this.g.food.spare.sim; this.cool = new TraySim({ simW: 256, synW: 256 }); this.show = new TraySim({ simW: 256, synW: 256 }); this.small = new TraySim({ simW: TW, synW: 512 }); this.skin = new DoughSkin(this.show); this.skinS = new DoughSkin(this.small);
    const c = this.cols = 8, r = Math.ceil(this.n / c), at = (w, h) => { const t = [0, 1, 2, 3, 4].map(() => tex2D(w * c, h * r, 'rgba16f')); return { t, f: fbo({ color: t.slice(0, 4) }), m: fbo({ color: [t[4]] }), w, h }; }; this.one = at(P, P); this.all = at(TW, TH);
    this.chips = [0, 1].map(() => { const t = tex2D(this.cool.maxChunks, this.n, caps.float32 ? 'rgba32f' : 'rgba16f', { filter: 'nearest' }); return { t, f: fbo({ color: [t] }) }; }); const mk = (n, s) => fullProgram('dial/' + n, s); this.p = { copy: mk('copy', COPY), copym: mk('copym', COPYM), half: mk('half', HALF), halfm: mk('halfm', HALFM), mix: mk('mix', MIX), mixm: mk('mixm', MIXM), row: mk('row', ROW), rows: mk('rows', ROWS) }; this.bytes = this.n * 8 * 5 * (P * P + TW * TH);
  }
  _draw(prog, f, x, y, w, h, u) { bindFbo(f); gl.viewport(x, y, w, h); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); prog.use().set(u); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  _slot(A, k) { return [(k % this.cols) * A.w, Math.floor(k / this.cols) * A.h]; }

  /** Get ready to show cookie i of the tray. Costs nothing yet: step() does the work. */
  prepare(batch, i) {
    this._make(); const F = this.g.food, l = this.lump = F.lumps[i]; this.ball = i; this.batch = batch; this.shown = this.shownAll = -1; this.done = -1; this.ready = 0;
    // the history, in steps: what stood in the oven up to the last moment it was hot, and what it stood in afterwards
    let last = -1; F.log.forEach((e, k) => { if (!e[3]) last = k; }); const join = (L, want) => { const o = []; let a = null; for (const [dt, air, tray, c] of L) { if (a && a[0] + dt <= want + 1e-6 && a[3] === c) { const n = a[0] + dt; a[1] = (a[1] * a[0] + air * dt) / n; a[2] = (a[2] * a[0] + tray * dt) / n; a[0] = n; } else o.push(a = [dt, air, tray, c]); } return o; };
    const S = this.rough ? 5 : STEP, past = join(F.log.slice(0, last + 1), S), rest = join(F.log.slice(last + 1), this.rough ? 12 : 3); this.pulled = past.reduce((s, e) => s + e[0], 0); const end = past[past.length - 1] || [0, 180, 24, 0]; const o = new Oven(ovenFor(batch.fire)); o.inside = true; o.cav = o.set; o.air = o.set; o.tray = end[2]; this.rest = rest;
    // a cookie of numbers goes first, to find out when there is nothing left to burn
    const k = (this.g.hotK ?? 1) * F.oven.hotAt(l.x / (TRAY_W / 2), l.z / (TRAY_D / 2)), twin = () => { const t = new CookieTwin(l.r, l.h, F.f), T = l.T ?? F.f.T0; for (let j = 0; j < t.N; j++) if (t.h[j] > 0) t.T[j] = t.Ts[j] = T; return t; }; const t = twin(), hist = past.slice(); this.boil = []; let time = 0, n = 0, peak = 1e-6; const lookT = [];
    while (time < 3600) { let e = hist[n]; if (!e) { o.step(S); hist.push(e = [S, o.air, o.tray, 0]); } t.step(e[0], e[1] + k, e[2] + k * 0.6, !!e[3]); time += e[0]; n++; const q = t.look(); peak = Math.max(peak, q.boil); this.boil.push([time, q.boil]); lookT.push([time, q]); if (time > this.pulled * 1.12 + 60 && q.midBrown > 2.4 && q.rimBrown > 3.4) break; } this.end = time; hist.length = n; for (const b of this.boil) b[1] /= peak;
    // where to stop: often where it changes fast, and exactly at the second they chose
    const fast = s => 1 + 1.6 * smooth(60, 130, s) * smooth(480, 330, s) + 0.9 * Math.exp(-Math.pow((s - this.pulled) / 110, 2)), W = [0]; for (let s = 0; s < time; s += 2) W.push(W[W.length - 1] + fast(s)); this.times = []; for (let j = 0; j < this.n; j++) { const w = W[W.length - 1] * j / (this.n - 1); let a = 0; while (a < W.length - 2 && W[a + 1] < w) a++; this.times.push((a + (w - W[a]) / Math.max(W[a + 1] - W[a], 1e-6)) * 2); } this.times[this.n - 1] = time;
    let b = 1; for (let j = 1; j < this.n; j++) if (Math.abs(this.times[j] - this.pulled) < Math.abs(this.times[b] - this.pulled)) b = j; this.mine = b; this.times[b] = this.pulled; this.hist = hist; this.k = k; this.cold = []; this.warm = []; this.pieces = []; const ball = F._ball(l); this.fresh = ball.chunks.map(c => shardOf(ball, c, 0, 0, 0));
    this.org = [Math.round((l.x / TRAY_W + 0.5) * 256 - P / 2), Math.round((l.z / TRAY_D + 0.5) * 192 - P / 2)]; this.mid = [(l.x / TRAY_W + 0.5) * 256 - this.org[0], (l.z / TRAY_D + 0.5) * 192 - this.org[1]];
    for (const [s, skin] of [[this.hot], [this.cool], [this.show, this.skin], [this.small, this.skinS]]) { s.clip = null; s.reset(F.dough, batch.seed % 9973); for (const q of F.lumps) s.addBall(F._ball(q)); if (skin) { Object.assign(skin.look, F.skin.look); skin.bang = F.skin.bang; skin.cool = F.skin.cool; } } for (const f of this.show.F.ABCE) { bindFbo(f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); } this.show.i = { A: 0, B: 0, M: 0 }; this.small.i = { A: 0, B: 0, M: 0 };
    const x0 = Math.max(0, this.org[0]), y0 = Math.max(0, this.org[1]); this.clip = [x0, y0, Math.min(256, this.org[0] + P) - x0, Math.min(192, this.org[1] + P) - y0]; this.cool.clip = this.clip; this.job = this._work(twin()); return this;
  }
  _keep(k, sim, twin, which) {
    const A = which ? this.all : this.one, [x, y] = this._slot(A, k), u = { uA: sim.A, uB: sim.B, uC: sim.C, uE: sim.E, uM: sim.M, uOff: which ? [-x, -y] : [this.org[0] - x, this.org[1] - y] }; this._draw(which ? this.p.half : this.p.copy, A.f, x, y, A.w, A.h, u); this._draw(which ? this.p.halfm : this.p.copym, A.m, x, y, A.w, A.h, u); const C = this.chips[which]; this._draw(this.p.row, C.f, 0, k, C.t.w, 1, { uP: sim.cp.read[0] }); (which ? this.warm : this.cold)[k] = twin;
  }
  /** The whole job, in crumbs. Each yield says about how much one step cost (1 = the full tray, once). */
  *_work(t) {
    const F = this.g.food, H = this.hot, C = this.cool, hot = F.oven.hot, hotK = this.g.hotK ?? 1; let time = 0, n = 0; const S = this.fresh, note = L => L.map(({ r, m, H }) => ({ r, m, H }));
    for (let k = 0; k < this.n; k++) {
      const to = this.times[k]; while (n < this.hist.length && time < to - 0.5) { const e = this.hist[n++]; H.kmax = time < 20 ? 1 : runny(t); H.step(e[0], { air: e[1], tray: e[2], cooling: !!e[3], hot, hotK }); t.step(e[0], e[1] + this.k, e[2] + this.k * 0.6, !!e[3]); for (const s of S) rideOn(s, t); time += e[0]; yield 1; } if (k !== this.mine) this.times[k] = time;
      this._keep(k, H, keepTwin(t), 1);
      if (k === this.mine) { this._keep(k, F.sim, keepTwin(this.lump.twin), 0); this.pieces[k] = note(F.shards.list.filter(s => s.lump === this.ball)); } // not a copy: the very cookie
      else { const P = S.map(s => ({ ...s })), c = keepTwin(t); for (const f of ['m', 'ty', 'q', 'disp', 'old', 'tmp', 'vc']) c[f] = new Float64Array(t.N); this._draw(this.p.copy, C.F.ABCE[0], 0, 0, 256, 192, { uA: H.A, uB: H.B, uC: H.C, uE: H.E, uOff: [0, 0] }); this._draw(this.p.copym, C.F.M[0], 0, 0, 256, 192, { uM: H.M, uOff: [0, 0] }); C.i = { A: 0, B: 0, M: 0 }; this._draw(this.p.row, C.cp.writeFbo, 0, 0, C.maxChunks, 1, { uP: H.cp.read[0] }); C.cp.swap(); for (const e of this.rest) { C.kmax = c.time === t.time ? 1 : runny(c); C.step(e[0], { air: e[1], tray: e[2], cooling: true, hot, hotK }); c.step(e[0], e[1] + this.k, e[2] + this.k * 0.6, true); for (const s of P) rideOn(s, c); yield 0.4; } this.pieces[k] = note(P); this._keep(k, C, keepTwin(c), 0); }
      H.kmax = undefined; this.done = k; this.ready = (k + 1) / this.n; yield 0.2;
    }
  }
  /** Do about `units` of work. */
  step(units = 8) { if (!this.job) return; while (units > 0) { const r = this.job.next(); if (r.done) { this.job = null; break; } units -= r.value; } }
  /** Wait for all of it (tests, and hands that are faster than the oven). */
  finish() { while (this.job) this.step(50); }
  /** The latest second that can be shown so far. Their own is there before its turn. */
  get limit() { return this.done < 0 ? 0 : this.times[this.done]; }
  _pair(t) { t = clamp(t, 0, this.times[Math.max(0, this.done)]); let a = 0; while (a < this.done - 1 && this.times[a + 1] <= t) a++; const b = Math.min(a + 1, Math.max(0, this.done)), f = b > a ? clamp((t - this.times[a]) / Math.max(this.times[b] - this.times[a], 1e-3)) : 0; return [a, b, f]; }
  _twin(A, B, f) { const o = keepTwin(A), R = lerp(A.R, B.R, f), N = A.N; const get = (F, T, i) => { const x = clamp((i + 0.5) * T.R / R - 0.5, 0, N - 1), j = Math.min(N - 2, Math.floor(x)); return lerp(F[j], F[j + 1], x - j); }; for (const k of FIELDS) for (let i = 0; i < N; i++) o[k][i] = lerp(get(A[k], A, i), get(B[k], B, i), f); o.R = R; o.time = lerp(A.time, B.time, f); o.boil = lerp(A.boil, B.boil, f); return o; }
  _blend(S, A, C, a, b, f, K, mid, org) {
    const u = { uA: A.t[0], uB: A.t[1], uC: A.t[2], uE: A.t[3], uM: A.t[4], uSa: this._slot(A, a), uSb: this._slot(A, b), uCells: [A.w, A.h], uMid: mid, uK: [K[0], K[1], f, S.common.uDx], uOrg: org }; const x = Math.max(0, org[0]), y = Math.max(0, org[1]), w = Math.min(S.simW, org[0] + A.w) - x, h = Math.min(S.simH, org[1] + A.h) - y;
    this._draw(this.p.mix, S.F.ABCE[0], x, y, w, h, u); this._draw(this.p.mixm, S.F.M[0], x, y, w, h, u); this._draw(this.p.rows, S.cp.writeFbo, 0, 0, S.maxChunks, 1, { uP: C.t, uR: [a, b, f] }); S.cp.swap(); S._show();
  }
  /** The cookie as it would be had the door come down at second t. Give the answer to hero.source(). */
  at(t) {
    const [a, b, f] = this._pair(t), A = this.cold[a], B = this.cold[b], T = this._twin(A, B, f); this._blend(this.show, this.one, this.chips[0], a, b, f, [A.R / T.R, B.R / T.R], this.mid, this.org); this.shown = t; const p = this.pieces[a], q = this.pieces[b], shards = p.map((s, i) => q[i] ? { r: lerp(s.r, q[i].r, f), m: lerp(s.m, q[i].m, f), H: lerp(s.H, q[i].H, f) } : s); return { sim: this.show, skin: this.skin, twin: T, lump: this.lump, ball: this.ball, shards };
  }
  /** The whole tray as it stood in the oven at second t, painted into maps. Small and soft: it is only ever seen out of focus. */
  tray(t, maps) { const [a, b, f] = this._pair(t); this._blend(this.small, this.all, this.chips[1], a, b, f, [1, 1], [0, 0], [0, 0]); this.skinS.updateDistance(); this.small.drawChunks(); this.skinS.paint(maps); this.shownAll = t; const A = this.warm[a], B = this.warm[b]; return Math.max(A.h[0] * (1 + A.g[0]), B.h[0] * (1 + B.g[0])); }
  /** How loud it was at that second, 0..1. */
  fizz(t) { const B = this.boil; if (!B || !B.length) return 0; let i = Math.min(B.length - 1, Math.floor(t / this.end * B.length)); while (i > 0 && B[i][0] > t) i--; while (i < B.length - 1 && B[i][0] < t) i++; const r = B[i][1], top = this.top || (this.top = 1), past = i > this._peak(); return clamp((r - (past ? 0.50 : 0.10)) / (past ? 0.50 : 0.90)) * top; }
  _peak() { if (this._pkOf !== this.boil) { this._pkOf = this.boil; let k = 0; this.boil.forEach((b, i) => { if (b[1] > this.boil[k][1]) k = i; }); this._pk = k; } return this._pk; }
}
