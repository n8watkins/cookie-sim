// audio.js: the instrument. Opens the sound when a finger lifts, keeps the room it happens in, plays grains and flows, and never gets
// louder than it should. What each word sounds like is in house.js and foley.js; what the sounds are made of is in synth.js.
//
//   near ─┐            ┌─ glass (dull and far when an ear is on the oven) ─┐
//   fire ─┼─ + kitchen ┘                                                  ├─ lids (dull when the eyes are shut) ─ + ─ low cut ─ glue ─ limiter ─ ceiling
//   far  ─┘                                              oven, very near ─┘                       your own head ─┘
import { clamp, lerp, rng } from '../core/mathx.js';
import { WORDS, SilentAudio, group } from './api.js';
import { baked, bakeSome, kitchen, dB, SR } from './synth.js';
import { house } from './house.js';
import { foley } from './foley.js';

const VOICES = 48, CEIL = 0.83, KNEE = 0.68, HOLD = 0.17;
/** How each corner of the kitchen sounds: room = how much of it answers, fire and far = how near those are, in dB. */
const PLACES = { hob: { room: -15, fire: 0, far: 0 }, bowl: { room: -17, fire: -1.5, far: 1 }, board: { room: -14, fire: -1, far: 0 }, tray: { room: -14, fire: -2, far: 2.5 }, oven: { room: -18, fire: 0, far: -2 }, dark: { room: -40, fire: -3, far: -3 } };
const SEND = { near: 0, door: 0, fire: -3, far: 9, oven: -12, head: -60 };

/** One thing that lasts. Its volume is told to fall again every time it is set, so if nobody calls, it goes by itself. */
class Flow {
  constructor(S, name, bus) { this.S = S; this.name = name; this.parts = []; this.drops = new Map(); this.level = -1; this.last = S.now; this.armed = -1; this.hold = HOLD; this.out = S.node('Gain'); this.out.gain.value = 0; this.x = 0; this.bus = bus; this.pan = S.node('StereoPanner'); this.out.connect(this.pan).connect(S.bus[bus].in); }
  /** A looped bed inside this flow, starting somewhere else every time. Returns {gain(dB), rate(k), tone(Hz)}. */
  loop(name, { db = 0, rate = 1, lp = 0, hp = 0, bp = 0, q = 0.7 } = {}) {
    const S = this.S, t = S.now, b = baked(name)[0], s = S.node('BufferSource'), g = S.node('Gain'); s.buffer = b; s.loop = true; s.playbackRate.value = rate; g.gain.value = dB(db); let end = s, f = null; for (const [type, v] of [['highpass', hp], ['bandpass', bp], ['lowpass', lp]]) if (v) { f = S.node('BiquadFilter'); f.type = type; f.frequency.value = v; f.Q.value = type === 'bandpass' ? q : q; end = end.connect(f); this.parts.push(f); }
    end.connect(g).connect(this.out); s.start(t, S.rnd() * b.duration); this.parts.push(s, g); return { gain: d => S.glide(g.gain, dB(d)), rate: v => S.glide(s.playbackRate, v), tone: v => S.glide(f.frequency, Math.min(v, 20000)), node: s };
  }
  /** Say it is true now, this loud (dB), and here. */
  on(db, x) { const S = this.S, t = S.now, g = this.out.gain, v = db > -90 ? dB(db) : 0; this.last = t; if (Math.abs(v - this.level) > this.level * 0.01 || t - this.armed > this.hold * 0.3) { this.level = v; this.armed = t; g.cancelScheduledValues(t); g.setTargetAtTime(v, t, 0.018); g.setTargetAtTime(0, t + Math.max(this.hold, S.beat * 2.5), 0.03); } if (x !== undefined && Math.abs(x - this.x) > 0.02) { this.x = x; S.glide(this.pan.pan, clamp(x, -1, 1) * 0.6); } return this; }
  /** Stop now, falling by 1/e every tc seconds, without waiting to be forgotten. */
  off(tc = 0.02) { const t = this.S.now, g = this.out.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, tc); this.level = -1; this.armed = -1; this.last = Math.min(this.last, t - this.hold); return this; }
  /** Single grains at `rate` a second on average, at truly random moments (a Poisson process, with little runs if cluster > 0). play(at) gets the exact time. */
  rain(rate, play, cluster = 0, key = 0) { let d = this.drops.get(key); const S = this.S, now = S.now; if (!d) this.drops.set(key, d = { t: now, need: -Math.log(1 - S.rnd()) }); const end = now + 0.012; let from = Math.max(d.t, end - S.beat * 1.5), left = rate * (end - from), n = 0; const span = end - from; if (left <= 0) return; d.t = end; let used = 0; while (d.need <= left - used && n++ < 40) { used += d.need; const at = from + used / rate + S.beat; play(at); let c = at; while (S.rnd() < cluster && n++ < 40) play(c += 0.003 + 0.02 * S.rnd()); d.need = -Math.log(1 - S.rnd()); } d.need -= left - used; if (d.need < 0) d.need = 0; }
  stop() { const S = this.S; for (const p of this.parts) { if (p.stop) p.stop(); S.free(p); } S.free(this.out); S.free(this.pan); }
}

/** Everything the words need. S.play, S.puff, S.thump and S.flow are the whole vocabulary. */
export class Desk {
  constructor({ seed = (Math.random() * 1e9) | 0 } = {}) { this.rnd = rng(seed); this.ctx = null; this.on = false; this.live = 0; this.voices = []; this.flows = new Map(); this.beat = 1 / 60; this.late = []; this.lastOf = new Map(); this.place = 'hob'; this.glassK = 0; this.gapK = 0; this.lidsK = 0; this.flame = 0; this.day = 0; this.vol = 1; this.muted = false; this.fixed = []; this.chores = []; /* generators that make the next sounds in spare moments */ }
  get now() { return this.ctx.currentTime; }
  node(type, o) { this.live++; return new globalThis[type === 'BufferSource' ? 'AudioBufferSourceNode' : type + 'Node'](this.ctx, o); }
  free(n) { this.live--; n.disconnect(); }
  /** Move a dial without a click. Skips the work when nothing changed. */
  glide(p, v, tc = 0.03) { if (Math.abs((p._v ?? 1e9) - v) <= Math.abs(v) * 0.004 + 1e-6) return; p._v = v; p.setTargetAtTime(v, this.now, tc); }
  range(a, b) { return a + (b - a) * this.rnd(); }

  build(ctx) {
    this.ctx = ctx; const N = (t, o) => this.node(t, o), chain = (...n) => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n[n.length - 1]; };
    // the end of the line
    const sum = this.sum = N('Gain'), cut = N('BiquadFilter', { type: 'highpass', frequency: 35, Q: 0.7 }), T1 = -11, R1 = 1.5, T2 = -3.5, R2 = 20, mk = (t, r) => dB(0.6 * (t - t / r)); // the browser adds its own make-up gain to a compressor; mk takes it out again
    const glue = N('DynamicsCompressor', { threshold: T1, knee: 0, ratio: R1, attack: 0.03, release: 0.3 }), g1 = N('Gain', { gain: mk(T1, R1) }), lim = N('DynamicsCompressor', { threshold: T2, knee: 0, ratio: R2, attack: 0.001, release: 0.09 }), g2 = N('Gain', { gain: mk(T2, R2) / 8 });
    // straight up to the knee, then bends and never passes CEIL. Fed an eighth of the signal, because the curve ends at 1.
    const curve = new Float32Array(16385); for (let i = 0; i < curve.length; i++) { const x = (i / 8192 - 1) * 8, a = Math.abs(x); curve[i] = a < KNEE ? x : Math.sign(x) * (KNEE + (CEIL - KNEE) * Math.tanh((a - KNEE) / (CEIL - KNEE))); } const roof = N('WaveShaper', { curve, oversample: '4x' });
    this.out = N('Gain', { gain: this.muted ? 0 : this.vol }); chain(sum, cut, glue, g1, lim, g2, roof, this.out, ctx.destination);
    // two veils
    this.lids = [N('BiquadFilter', { type: 'lowpass', frequency: 20000, Q: 0.6 }), N('Gain')]; chain(...this.lids, sum); this.glass = [N('BiquadFilter', { type: 'lowpass', frequency: 20000, Q: 0.6 }), N('Gain')]; chain(...this.glass, this.lids[0]);
    // the room
    const wet = this.wet = N('Gain', { gain: dB(-15) }), conv = N('Convolver', { disableNormalization: true, buffer: kitchen(ctx) }); chain(wet, conv, this.glass[0]);
    this.bus = {}; // a panner takes 3 dB off a sound in the middle; every bus gives it back, so that a grain's db is its peak
    const bus = (name, to) => { const b = this.bus[name] = { in: N('Gain', { gain: Math.SQRT2 }), pans: new Map(), wide: name === 'head' ? 1 : 0.6 }; const s = N('Gain', { gain: dB(SEND[name]) }); b.in.connect(s).connect(wet); b.in.connect(to); return b; };
    this.fireGain = N('Gain'); chain(this.fireGain, N('BiquadFilter', { type: 'peaking', frequency: 3900, Q: 0.7, gain: -5 }), this.glass[0]); /* room in the fire for sparrows and crackles */ this.farGain = N('Gain'); const pane = N('BiquadFilter', { type: 'lowpass', frequency: 5200, Q: 0.5 }); chain(this.farGain, pane, this.glass[0]);
    bus('near', this.glass[0]); bus('door', this.lids[0]); bus('fire', this.fireGain); bus('far', this.farGain);
    // the oven's cavity: what is said in there comes out dry, with four short metal resonances round it
    this.cave = N('Gain'); this.cave.connect(this.lids[0]); bus('oven', this.cave); for (const [f, q, g] of [[180, 9, 0.5], [260, 10, 0.5], [410, 11, 0.45], [700, 11, 0.35]]) { const r = N('BiquadFilter', { type: 'bandpass', frequency: f, Q: q }), v = N('Gain', { gain: g }); chain(this.bus.oven.in, r, v, this.cave); }
    // your head: with the eyes open it is a thing on the table like any other; with them shut there is no air between it and you
    const head = this.bus.head = { in: N('Gain', { gain: Math.SQRT2 }), pans: new Map(), wide: 1 }; this.outside = N('Gain'); this.outside.gain.value = Math.SQRT1_2; head.in.connect(this.outside).connect(this.bus.near.in); this.inside = N('Gain', { gain: 0 }); const jaw = N('BiquadFilter', { type: 'peaking', frequency: 160, Q: 0.9, gain: 7 }), skull = N('BiquadFilter', { type: 'highshelf', frequency: 9000, gain: -2 }); chain(head.in, this.inside, jaw, skull);
    const split = N('ChannelSplitter', { numberOfOutputs: 2 }), join = N('ChannelMerger', { numberOfInputs: 2 }); skull.connect(split); [[560, 2800], [800, 4000]].forEach((f, c) => { let n = null; for (const q of f) { const a = N('BiquadFilter', { type: 'allpass', frequency: q, Q: 0.6 }); if (n) n.connect(a); else split.connect(a, c); n = a; } n.connect(join, 0, c); }); const bone = new Float32Array(8193); for (let i = 0; i < bone.length; i++) bone[i] = 0.8 * Math.tanh((i / 4096 - 1) * 8 / 0.8); chain(join, N('Gain', { gain: 1 / 8 }), N('WaveShaper', { curve: bone, oversample: '4x' }), sum); // turning the phases undoes the pressing a bite was made with, so bone presses it again, gently and without a clock: quiet things pass through as they are
    // the two ears get the same thing a little differently: wide, but never so far apart that they cancel on a single speaker
    this.on = true; this.settle(0.001);
  }
  /** Put the dials where the scene says things are. */
  settle(tc = 0.12) {
    if (!this.on) return; const P = PLACES[this.place] || PLACES.hob, g = this.glassK * (1 - 0.75 * this.gapK), m = this.lidsK; this.glide(this.wet.gain, dB(P.room), tc); this.glide(this.fireGain.gain, dB(P.fire), tc); this.glide(this.farGain.gain, dB(P.far), tc);
    this.glide(this.glass[0].frequency, 20000 * Math.pow(420 / 20000, g), tc); this.glide(this.glass[1].gain, dB(-14 * g), tc); this.glide(this.cave.gain, dB(-7 * (1 - this.glassK)), tc); this.glide(this.lids[0].frequency, 20000 * Math.pow(350 / 20000, m), tc); this.glide(this.lids[1].gain, dB(-10 * m), tc); this.glide(this.outside.gain, (1 - m) * Math.SQRT1_2, tc); this.glide(this.inside.gain, m, tc);
  }
  /** Where on a bus a sound at x goes in. Nine places from left to right, shared by every grain. */
  spot(bus, x = 0) { const b = this.bus[bus], i = Math.round(clamp(x || 0, -1, 1) * 4); if (!i) { if (!b.mid) { b.mid = this.node('StereoPanner'); b.mid.connect(b.in); this.fixed.push(b.mid); } return b.mid; } let p = b.pans.get(i); if (!p) { p = this.node('StereoPanner', { pan: i / 4 * b.wide }); p.connect(b.in); b.pans.set(i, p); this.fixed.push(p); } return p; }

  /** Play one grain, by name or a buffer from fresh(). db: its peak. at: seconds from now, or an exact time with `when`. rate: pitch and speed. lp: duller. pick: which variant. */
  play(name, { db = -20, at = 0, when, rate = 1, x = 0, bus = 'near', lp = 0, hp = 0, pick, cut = 0 } = {}) {
    const v = typeof name === 'string' ? baked(name) : [name]; let i = pick ?? Math.floor(this.rnd() * v.length); if (v.length > 1) { if (pick === undefined && i === this.lastOf.get(name)) i = (i + 1) % v.length; this.lastOf.set(name, i); } const b = v[i % v.length], t = when ?? this.now + 0.008 + at, len = (cut || b.duration) / rate, gain = dB(db); if (gain < 1e-4) return null; const voice = this.voice(gain, t, len); if (!voice) return null;
    const s = this.node('BufferSource', { buffer: b, playbackRate: rate }), g = this.node('Gain', { gain }); let n = s; for (const [type, f] of [['highpass', hp], ['lowpass', lp]]) if (f) { const q = this.node('BiquadFilter', { type, frequency: f, Q: 0.6 }); n = n.connect(q); voice.nodes.push(q); }
    n.connect(g).connect(this.spot(bus, x)); s.start(Math.max(t, this.now)); if (cut) { g.gain.setValueAtTime(gain, t + len * 0.6); g.gain.linearRampToValueAtTime(0, t + len); s.stop(t + len + 0.01); } voice.nodes.push(s, g); voice.src = s; voice.g = g; return voice;
  }
  /** A breath of noise. f: [from, to] Hz over its length, a: attack, d: time to fall by 1/e, q: how narrow. db: peak, near enough. */
  puff({ db = -30, at = 0, when, f = [500, 500], q = 0.7, a = 0.01, d = 0.1, hold = 0, x = 0, bus = 'near', bed = 'air', type = 'bandpass' } = {}) { const t = when ?? this.now + 0.008 + at, len = a + hold + d * 7, gain = dB(db + 9) , voice = this.voice(gain * 0.5, t, len); if (!voice) return null; const b = baked(bed)[0], s = this.node('BufferSource', { buffer: b, loop: true }), F = this.node('BiquadFilter', { type, Q: q, frequency: f[0] }), g = this.node('Gain', { gain: 0 }); F.frequency.setValueAtTime(f[0], t); F.frequency.exponentialRampToValueAtTime(f[1], t + a + hold + d * 1.5); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.setTargetAtTime(0, t + a + hold, d); s.connect(F).connect(g).connect(this.spot(bus, x)); s.start(t, this.rnd() * b.duration); s.stop(t + len); voice.nodes.push(s, F, g); voice.src = s; voice.g = g; return voice; }
  /** A soft push of low air with overtones, so that small speakers have something of it too. */
  thump({ db = -20, at = 0, when, f = [150, 80], d = 0.08, a = 0.004, x = 0, bus = 'near' } = {}) { const t = when ?? this.now + 0.008 + at, len = a + d * 7, gain = dB(db), voice = this.voice(gain, t, len); if (!voice) return null; this.wave ||= this.ctx.createPeriodicWave(new Float32Array([0, 0.62, 0.3, 0.2, 0.1, 0.05]), new Float32Array(6)); const o = this.node('Oscillator', { type: 'custom', periodicWave: this.wave, frequency: f[0] }), g = this.node('Gain', { gain: 0 }); o.frequency.setValueAtTime(f[0], t); o.frequency.setTargetAtTime(f[1], t, d * 0.6); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.setTargetAtTime(0, t + a, d); o.connect(g).connect(this.spot(bus, x)); o.start(t); o.stop(t + len); voice.nodes.push(o, g); voice.src = o; voice.g = g; return voice; }
  /** A place among the voices, or null if everything playing is louder than this would be. */
  voice(loud, t, len) { const V = this.voices; if (V.length >= VOICES) { const now = this.now; let q = null, m = loud; for (const v of V) { const l = v.loud * Math.exp(-Math.max(0, now - v.t) * 4 / v.len); if (l < m) { m = l; q = v; } } if (!q) return null; this.drop(q, true); } const v = { loud, t, len, end: t + len + 0.03, nodes: [] }; V.push(v); return v; }
  drop(v, early) { const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); if (early && v.g) { const t = this.now, p = v.g.gain; try { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.002); v.src.stop(t + 0.015); } catch {} v.end = t + 0.03; (this.dying ||= []).push(v); return; } for (const n of v.nodes) this.free(n); }
  /** The flow called `name`, made the first time by setup(flow). */
  flow(name, bus, setup) { let f = this.flows.get(name); if (!f) { f = new Flow(this, name, bus); this.flows.set(name, f); setup && setup(f); } return f; }

  update(dt) {
    if (!this.on) return; const now = this.now; this.beat += (clamp(dt, 0.004, 0.1) - this.beat) * 0.2; for (let i = this.voices.length - 1; i >= 0; i--) if (this.voices[i].end < now) this.drop(this.voices[i]); if (this.dying) { for (let i = this.dying.length - 1; i >= 0; i--) if (this.dying[i].end < now) { for (const n of this.dying[i].nodes) this.free(n); this.dying.splice(i, 1); } }
    if (this.chores.length) { const t = performance.now(); do if (this.chores[0].next().done) this.chores.shift(); while (this.chores.length && performance.now() - t < 1); }
    for (const [k, f] of this.flows) if (now - f.last > Math.max(f.hold, this.beat * 2.5) + 0.3) { f.stop(); this.flows.delete(k); }
  }
}

const KEEP = 0.15; // a hit this many seconds before the sound opens is still played when it does
export class Audio extends SilentAudio {
  /** opts.ctx: use this context (the listening tool passes an offline one). opts.seed: the same chances every time. */
  constructor(g, opts = {}) {
    super(); const S = new Desk(opts), told = new Set(), states = new Map(), last = new Map(), ctl = {}; this.desk = S; this.opts = opts; this.baking = true; this.asleep = false; this.cost = 0; this.ac = null; this._bad = false; this.states = states;
    const say = (name, fn, a) => { const t0 = performance.now(); try { fn(...a.map(v => v ?? undefined)); } catch (e) { if (!told.has(name)) { told.add(name); console.error('audio.' + name, e); } } this.desk.spent = (S.spent || 0) + performance.now() - t0; };
    const wrap = (impl, gname) => { const o = {}; for (const k of Object.keys(impl || {})) { if (k[0] === '_') continue; const name = gname + '.' + k, fn = impl[k], kind = (WORDS[gname][k] || 'hit').split('(')[0], many = /pop|crackle|tick|chirp/.test(k);
      o[k] = kind === 'state' ? (...a) => { states.set(name, [fn, a]); if (S.on) say(name, fn, a); } : kind === 'flow' ? (...a) => { if (S.on) say(name, fn, a); } : (...a) => { if (S.on && this._awake()) { const t = S.now; if (!many && t - (last.get(name) ?? -1) < 0.02) return; last.set(name, t); say(name, fn, a); } else { S.late.push({ name, fn, a, t: performance.now() }); if (S.late.length > 24) S.late.shift(); } }; } return group(o, gname); };
    this.house = house(S, g); const all = { ...this.house, ...foley(S, g) }; for (const n of Object.keys(WORDS)) this[n] = wrap(all[n], n); if (opts.ctx) { S.build(opts.ctx); this.ready = true; }
  }
  /** Call it whenever a finger lifts. The first time it opens the sound; after that it only checks that it is still open. */
  unlock() {
    const S = this.desk; if (this.opts.ctx) return; if (!this.ac) { try { const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; try { this.ac = new C({ latencyHint: 'interactive', sampleRate: SR }); } catch { this.ac = new C(); } this.ac.addEventListener('statechange', () => this._open()); } catch (e) { this.ac = null; return; } }
    this.asleep = false; if (this.ac.state !== 'running') { try { const p = this.ac.resume(); p && p.then(() => this._open(), () => {}); } catch {} } this._open();
  }
  _awake() { return !this.ac || this.ac.state === 'running'; }
  /** The context is running: build the room (once), tell it what is already true, and play what was said a moment ago. */
  _open() { const S = this.desk; if (!this.ac || this.ac.state !== 'running' || (S.on && !S.late.length)) return; if (!S.on) { try { S.build(this.ac); } catch (e) { console.error('audio', e); this.ac = null; return; } this.ready = true; for (const [fn, a] of this.states.values()) fn(...a); } const t = performance.now(); for (const h of S.late) if (t - h.t < (h.name === 'fire.whoomp' ? 900 : KEEP * 1000)) try { h.fn(...h.a); } catch (e) { console.error('audio.' + h.name, e); } S.late.length = 0; } // a slow phone can take most of a second to open its sound; the whoomp waits for it
  update(dt, g) { const S = this.desk, t0 = performance.now(); if (this.baking) this.baking = bakeSome(S.on ? 1.5 : 3); if (S.on) { try { this.house._every(dt); } catch (e) { if (!this._bad) { this._bad = true; console.error('audio.update', e); } } S.update(dt); } const c = performance.now() - t0 + (S.spent || 0); S.spent = 0; if (!this.baking) this.cost += (c - this.cost) * 0.05; }
  /** Hidden page: stop the clock. The words go on being ignored until it runs again. */
  pause() { this.asleep = true; try { this.ac && this.ac.state === 'running' && this.ac.suspend(); } catch {} }
  resume() { if (this.ac && this.asleep) { this.asleep = false; try { const p = this.ac.resume(); p && p.catch(() => {}); } catch {} } }
  muffle(k) { const S = this.desk; S.lidsK = clamp(k || 0); S.settle(0.05); }
  mute(on = !this.desk.muted) { const S = this.desk; S.muted = on; if (S.on) S.glide(S.out.gain, on ? 0 : S.vol, 0.02); return on; }
  volume(v) { const S = this.desk; S.vol = clamp(v, 0, 1); if (S.on && !S.muted) S.glide(S.out.gain, S.vol, 0.02); }
}
