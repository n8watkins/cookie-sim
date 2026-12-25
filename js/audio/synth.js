// synth.js: sounds made of numbers. Everything here is plain arithmetic on arrays, done once in small slices while the game starts;
// audio.js plays the results and house.js / foley.js say when.
//
// HOW TO MAKE A NEW WORD
//   1. Name it in api.js (hit, flow or state, with its units).
//   2. Give it something to play. Add recipes with `bake('name', variants, i => Float32Array)`. A grain is made with ping (one ringing bubble),
//      strike (a thing with modes being hit) or by hand, and ends in grain(x, ms), which trims it, takes DC out and scales it to a peak of 1.
//      A texture that lasts is a bed: 4 to 8 s, made with rain (thousands of grains laid round a circle, so there is no seam) or noise + loopify,
//      and ends in bed(x), which scales it to an RMS of 0.1 (-20 dB). A recipe may be a generator that yields now and then if it is slow.
//   3. Say when. In foley.js a hit is `S.play('name', {db: -18, bus: 'near', x})`, a noise puff `S.puff({db, f: [200, 900], a: .02, d: .2})`,
//      a soft low push `S.thump({db, f: [160, 80], d: .09})`, and a flow
//        const f = S.flow('slab.sweep', f => { f.a = f.loop('grate', {lp: 4000}); });  f.on(-30 + 10 * v); f.a.rate(0.8 + v);
//      Call it every frame; it lets go by itself. Single grains inside a flow come from f.rain(rate, at => S.play(...)).
//   4. Measure it: `node tools/listen.js "slab.sweep .5 t=2" out=shots/sweep`, open the picture, and add a line to tools/listen.cases.js.
// `db` is the peak of a grain and roughly (RMS + 20) of a bed, so with grains you can write the number from the loudness table straight down.
import { clamp, lerp, rng } from '../core/mathx.js';

export const SR = 48000, dB = x => Math.pow(10, x / 20), ms = x => Math.max(1, Math.round(x * SR / 1000));
const TAU = Math.PI * 2;
let R = rng(1); // reset for every recipe, so a recipe always makes the same sound, whatever was made before it
/** A random number in lo..hi while baking. */
export const rnd = (lo = 0, hi = 1) => lo + (hi - lo) * R();
/** Power law between lo and hi: many small, few large. k = 1 gives as many per octave everywhere, larger k favours small. */
export const power = (lo, hi, k, u = R()) => { if (Math.abs(k - 1) < 1e-3) return lo * Math.pow(hi / lo, u); const a = 1 - k; return Math.pow(Math.pow(lo, a) + u * (Math.pow(hi, a) - Math.pow(lo, a)), 1 / a); };
export const zeros = sec => new Float32Array(Math.round(sec * SR));
export const noise = sec => { const x = zeros(sec); let s = (R() * 4294967296) | 1; for (let i = 0; i < x.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; x[i] = s * 4.656612873e-10; } return x; };

/** Filter an array in place. type: lp hp bp peak. The usual second-order sections. */
export function filt(x, type, f, q = 0.707, gain = 0) {
  const w = TAU * Math.min(f, SR * 0.47) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gain / 40); let b0, b1, b2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = -b1 / 2; } else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; } else { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; let z1 = 0, z2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; } return x;
}
/** Slow random wandering between about -1 and 1, slower than f Hz. For flutter. */
export function wander(sec, f) { const x = zeros(sec), n = SR / f; let a = 0, b = rnd(-1, 1), t = 0, len = n; for (let i = 0; i < x.length; i++) { if (t >= len) { t = 0; len = n * rnd(0.6, 1.6); a = b; b = rnd(-1, 1); } const k = t++ / len; x[i] = a + (b - a) * k * k * (3 - 2 * k); } return x; }
export const mix = (a, b, g = 1, at = 0) => { const n = Math.min(b.length, a.length - at); for (let i = 0; i < n; i++) a[at + i] += b[i] * g; return a; };

/** One ringing bubble: a sine that starts at once, falls by 1/e every tau ms and climbs by `rise` as the bubble shrinks. */
export function ping(x, at, f, tau, amp, rise = 0.1, soft = 0.05) { const n = Math.min(x.length - at, ms(tau * 7)), t = ms(tau), s = ms(soft); let p = 0; for (let i = 0; i < n; i++) { const e = Math.exp(-i / t); p += TAU * f * (1 + rise * (1 - e)) / SR; x[at + i] += amp * Math.sin(p) * e * (i < s ? i / s : 1); } return x; }
/** The film tearing: a pressure pulse with an over- and an undershoot, d ms long, a little rough. */
export function snap(x, at, d, amp, rough = 0.5) { const n = ms(d); for (let i = 0; i < n && at + i < x.length; i++) { const t = i / n; x[at + i] += amp * (Math.sin(TAU * t) * (1 - t) + rough * (R() * 2 - 1) * (1 - t) * (1 - t)); } return x; }

/**
 * Something with a body being struck: modes [[Hz, seconds to fall by 60 dB, amount], ...] driven by a push. contact is how long the two
 * things touch, in ms: a hard corner 0.2, a pan 0.8, butter 5. Long contact cannot excite high modes, which is why soft things thud.
 * hits: [[ms, amount], ...] for several contacts. rough adds grit to the push.
 */
export function strike(modes, { sec = 0.5, contact = 0.6, rough = 0.15, hits = [[0, 1]] } = {}) {
  const x = zeros(sec), e = zeros(sec); let end = 0; for (const [at, a] of hits) { const n = ms(contact), i0 = ms(at) - 1; for (let i = 0; i < n && i0 + i < e.length; i++) { const s = Math.sin(Math.PI * i / n); e[i0 + i] += a * s * s * (1 + rough * (R() * 2 - 1)) / n; } end = Math.max(end, Math.min(e.length, i0 + n)); }
  for (const [f, t60, a] of modes) { const r = Math.pow(0.001, 1 / (t60 * SR)), w = TAU * f / SR, b = a * Math.sin(w), c1 = 2 * r * Math.cos(w), c2 = r * r, len = Math.min(x.length, end + Math.round(t60 * 1.2 * SR)); let y1 = 0, y2 = 0; for (let i = 0; i < len; i++) { const y = (i < end ? b * e[i] : 0) + c1 * y1 - c2 * y2; y2 = y1; y1 = y; x[i] += y; } }
  return x;
}
/** Hit the same thing in another place: every mode a little different, some hardly there. */
export const elsewhere = (modes, k = 0.6, detune = 0.012) => modes.map(([f, t, a]) => [f * (1 + rnd(-detune, detune)), t * rnd(0.85, 1.15), a * lerp(1, Math.abs(Math.cos(rnd(0, 3.14))), k)]);

/** Finish a grain: no DC, a 0.05 ms start, a soft end, peak 1. */
export function grain(x, len) { if (len) x = x.subarray(0, Math.min(x.length, ms(len))); let m = 0; const n = x.length; for (let i = 0; i < n; i++) m += x[i]; m /= n; const f = Math.min(n >> 2, ms(12)); let p = 1e-9; for (let i = 0; i < n; i++) { const w = i > n - f ? (n - i) / f : 1; x[i] = (x[i] - m) * w * w * Math.min(1, i / 3); p = Math.max(p, Math.abs(x[i])); } for (let i = 0; i < n; i++) x[i] /= p; return x; }
/** Press the first instant of a blow down into its body: every mode starts together there, which makes a spike that eats all the headroom and says nothing. */
export function dense(x, k = 2) { let p = 1e-9; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); const t = 1 / Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] / p * k) * t; return x; }
/** Finish a bed: no DC, RMS 0.1. */
export function bed(x) { let m = 0, e = 0; const n = x.length; for (let i = 0; i < n; i++) m += x[i]; m /= n; for (let i = 0; i < n; i++) e += (x[i] - m) * (x[i] - m); const k = 0.1 / Math.sqrt(e / n + 1e-20); for (let i = 0; i < n; i++) x[i] = (x[i] - m) * k; return x; }
/** Fold the last `sec` seconds back over the first, so that the end runs into the beginning. */
export function loopify(x, sec = 0.25) { const f = Math.round(sec * SR), n = x.length - f; for (let i = 0; i < f; i++) { const k = i / f * Math.PI / 2; x[i] = x[i] * Math.sin(k) + x[n + i] * Math.cos(k); } return x.subarray(0, n); }
/** Lay grains round a circle: n of them at random times (clustered: some come in quick little runs), each chosen by pick() -> [grain, amount]. A generator, so it can pause. */
export function* rain(sec, rate, pick, cluster = 0.2, x = zeros(sec)) { const n = Math.round(sec * rate), L = x.length; let at = 0; for (let k = 0; k < n; k++) { at = k && R() < cluster ? (at + ms(rnd(2, 22))) % L : Math.floor(R() * L); const [g, a] = pick(); const m = Math.min(g.length, L), h = Math.min(m, L - at); for (let i = 0; i < h; i++) x[at + i] += g[i] * a; for (let i = h; i < m; i++) x[i - h] += g[i] * a; if ((k & 255) === 255) yield; } return x; }

const recipes = new Map(), done = new Map();
/** Register a recipe: n variants of one sound. Made on demand, or a slice at a time by bakeSome. */
export function bake(name, n, fn) { if (typeof n === 'function') { fn = n; n = 1; } recipes.set(name, { n, fn }); }
const seedOf = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
function* make(name) { const { n, fn } = recipes.get(name), out = []; for (let i = 0; i < n; i++) { let own = rng(seedOf(name) + i * 7919); R = own; let v = fn(i); if (v && v.next) { let r; for (;;) { R = own; r = v.next(); if (r.done) break; yield; } v = r.value; } const b = new AudioBuffer({ length: v.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(v, 0); out.push(b); yield; } done.set(name, out); return out; }
/** The finished buffers of a sound, made now if nobody has made them yet. */
export function baked(name) { let v = done.get(name); if (v) return v; if (!recipes.has(name)) throw new Error('no recipe ' + name); const keep = R, g = make(name); let r; do r = g.next(); while (!r.done); R = keep; return r.value; }
/** A sound made on the spot, for things that must never happen twice the same way: S.play(fresh(S.rnd, () => array), {db}). Keep it under half a second: it is made inside the frame. */
export function fresh(chance, fn) { const keep = R; R = chance; let v; try { v = fn(); } finally { R = keep; } const b = new AudioBuffer({ length: v.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(v, 0); return b; }
/** The same for something slow: gen is a generator, and this one yields whenever it does, so S.chores can make it a slice at a time. done(buffer) at the end. */
export function* slowly(chance, gen, done) { for (;;) { const keep = R; R = chance; let r; try { r = gen.next(); } finally { R = keep; } if (r.done) { const b = new AudioBuffer({ length: r.value.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(r.value, 0); return done(b); } yield; } }
let job = null, left = null;
/** Bake for about `budget` ms. Returns false when there is nothing left to do. */
export function bakeSome(budget = 2.5) { const t = performance.now(); for (;;) { if (!job) { left = [...recipes.keys()].filter(k => !done.has(k)); if (!left.length) return false; job = make(left[0]); } if (job.next().done) job = null; if (performance.now() - t > budget) return true; } }
export const recipeNames = () => [...recipes.keys()];

// ---- bubbles -------------------------------------------------------------------------------------------------------------------
// A bubble of radius r rings at 3.26 / r (Minnaert; Hz and metres). 0.3 mm squeaks at 11 kHz, 2 mm knocks at 1.6 kHz.
export const BUBBLES = 12; // sizes, small to large
export const radius = s => 0.3 * Math.pow(2 / 0.3, clamp(s)); // mm
/** Water flashing through hot fat: the film tears, the hole rings, and a few specks land after it. */
function pop(s, { wet = 0, spit = 1 } = {}) {
  const r = radius(s) * rnd(0.94, 1.06), f = 3260 / r, tau = lerp(0.8, 5.2, clamp((r - 0.3) / 1.7)) * rnd(0.8, 1.25) * (1 - 0.35 * wet), x = zeros(0.05); snap(x, 0, lerp(0.16, 0.6, s) * (1 + wet), lerp(0.9, 0.55, wet), 0.6);
  ping(x, ms(0.08), f, tau, 1, rnd(0.05, 0.2), wet ? 0.25 : 0.05); if (R() < 0.45) ping(x, ms(rnd(0.6, 3)), f * rnd(1.25, 1.9), tau * 0.6, rnd(0.2, 0.5), 0.1);
  if (spit) for (let k = Math.floor(rnd(0, 4)); k > 0; k--) { const at = ms(rnd(4, 24)); snap(x, at, 0.15, rnd(0.05, 0.2)); ping(x, at, rnd(5000, 11000), rnd(0.5, 1.2), rnd(0.05, 0.18)); }
  if (wet) filt(x, 'lp', 7500); return x;
}
bake('spark', 5, i => { const x = zeros(0.09); snap(x, 0, 0.12, 1, 0.3); for (let k = 0; k < 5; k++) ping(x, ms(rnd(0, 0.5)), rnd(3200, 9000), rnd(0.25, 0.8), rnd(0.3, 0.8), 0, 0.02); mix(x, strike([[540, 0.045, 1], [690, 0.04, 0.9], [905, 0.035, 0.7], [1480, 0.02, 0.4]], { sec: 0.09, contact: 0.5 }), 0.75, ms(0.3)); return grain(x); });
/** The gas catches. Fire runs round the ring from port to port (the flutter), the air it pushes is the bump, the breath blooms and settles. */
function catches(k) {
  const sec = 1.25, x = zeros(sec), n = x.length, jit = wander(sec, 70), low = filt(filt(noise(sec), 'lp', 190, 0.8), 'hp', 55), slow = wander(sec, 11), N = noise(sec), H = [1, 0.75, 0.6, 0.42, 0.3, 0.2, 0.13], f1 = lerp(1250, 1700, k), port = rnd(52, 60); let p = 0, l = 0, b = 0, f = 0, g = 0, e = 0, en = 0, run = 1; const C = 16; // the slow curves only need working out every 16 samples
  for (let j = 0; j < n; j++) {
    if (j % C === 0) { const t = j / SR; f = (lerp(66, 74, k) + lerp(70, 95, k) * Math.exp(-t / 0.075)) * (1 + 0.34 * jit[j]); e = (1 - Math.exp(-t / 0.014)) ** 1.5 * Math.exp(-t / lerp(0.085, 0.12, k)) * (1 + 0.25 * slow[j]); const fc = t < 0.13 ? 250 * Math.pow(f1 / 250, Math.sin(t / 0.13 * Math.PI / 2)) : 720 + (f1 - 720) * Math.exp(-(t - 0.13) / 0.2); g = 2 * Math.sin(Math.PI * fc / SR); en = (1 - Math.exp(-t / 0.028)) * (Math.exp(-t / lerp(0.16, 0.24, k)) + 0.05 * Math.exp(-t / 0.5)) * lerp(2.0, 2.7, k); run = 1 + 0.75 * Math.exp(-t / 0.16) * Math.sin(TAU * port * (t - 0.9 * t * t)) * (0.6 + 0.4 * slow[j]); }
    p += TAU * f / SR; let s = 0; if (e > 1e-4) for (let h = 0, d = 1, q = Math.exp(-j / SR * 3.2); h < 7; h++, d *= q) s += H[h] * d * Math.sin(p * (h + 1) + h * 1.3); l += g * b; b += g * (N[j] - l - 1.15 * b); // a state-variable band-pass that moves
    const v = (0.85 * s + 9 * low[j]) * e + b * en * run; x[j] = v / (1 + 0.45 * Math.abs(v));
  }
  filt(x, 'lp', 5200, 0.5); return grain(x);
}
bake('whoomp', 3, i => catches(i / 2));
/** The breath of the flame: turbulent, 400 Hz to 5 kHz, with a shallow flutter that never repeats itself in time to notice. */
bake('flame', function* () { const s = 7.3, x = noise(s); yield; filt(x, 'hp', 380, 0.8); yield; filt(x, 'lp', 2300, 0.5); yield; const a = wander(s, 9), b = wander(s, 3.2); yield; for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.16 * a[i] + 0.16 * b[i]; yield; filt(x, 'peak', 900, 0.8, 3); return bed(loopify(x)); });
/** Plain moving air, equal per octave, for puffs and far roads. */
bake('air', function* () { const x = zeros(5.6); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { const w = R() * 2 - 1; a = 0.997 * a + 0.0299 * w; b = 0.963 * b + 0.0967 * w; c = 0.57 * c + 0.3 * w; x[i] = a + b + c + 0.18 * w; if ((i & 65535) === 0) yield; } filt(x, 'hp', 60); return bed(loopify(x)); });

for (let s = 0; s < BUBBLES; s++) { bake('pop' + s, 4, () => grain(pop(s / (BUBBLES - 1)), lerp(26, 45, s / 11))); bake('crumb' + s, 4, () => grain(pop(s / (BUBBLES - 1), { wet: 1, spit: 0 }), lerp(12, 34, s / 11))); }
const raw = name => baked(name).map(b => b.getChannelData(0));
/** Pan full of boiling butter: hundreds of bubbles a second, a few big slow ones under them, and the enamel wall answering. */
bake('boil', function* () { const G = []; for (let s = 0; s < BUBBLES; s++) { G.push(raw('pop' + s).map(g => g.subarray(0, ms(14 + s)))); yield; } const x = yield* rain(6.1, 420, () => { const s = clamp(Math.floor(power(1, 12, 0.7)) - 1, 0, 11); return [G[s][Math.floor(R() * 4)], power(0.12, 1.6, 2.1)]; }, 0.3);
  const big = zeros(6.1); for (let i = 0; i < 6.1 * 34; i++) { const g = zeros(0.05), f = rnd(420, 1500); ping(g, 0, f, rnd(2.5, 5), 1, rnd(0.05, 0.25), 0.6); const at = Math.floor(R() * big.length), a = power(0.2, 1, 1.5); for (let j = 0; j < g.length; j++) big[(at + j) % big.length] += g[j] * a; } yield; mix(x, big, 0.42); yield; filt(x, 'peak', 640, 3, 4); yield; filt(x, 'peak', 1480, 3, 3); return bed(x); });
/** Foam: far more, far smaller bubbles. */
bake('foam', function* () { const G = Array.from({ length: 60 }, () => { const g = zeros(0.005); snap(g, 0, 0.15, 0.5); return ping(g, 0, power(4200, 13000, 1), rnd(0.4, 1), 1, 0.12, 0.05); }); yield; const x = yield* rain(4.7, 2600, () => [G[Math.floor(R() * G.length)], power(0.15, 1.1, 2.2)], 0.1); filt(x, 'hp', 2500, 0.6); return bed(x); });
/** The other cookies: the same bubbles as crumb, further off and softer. */
bake('fizz', function* () { const G = []; for (let s = 1; s < 9; s++) { G.push(...raw('crumb' + s)); yield; } const x = yield* rain(6.7, 90, () => [G[Math.floor(R() * G.length)], power(0.12, 1, 2.2)], 0.3); filt(x, 'lp', 6000, 0.6); return bed(x); });
/** The same grains played the wrong way round, for time going backwards. */
bake('unpop', 10, i => { const g = Float32Array.from(raw('crumb' + (1 + i))[i % 4]); g.reverse(); let k = 0; while (Math.abs(g[k]) < 0.004) k++; return grain(Float32Array.from([...g.subarray(k), ...new Float32Array(24)])); });

// ---- things with bodies --------------------------------------------------------------------------------------------------------
const PAN = [[318, 0.2, 1], [565, 0.26, 1], [842, 0.21, 1], [1240, 0.17, 0.9], [1715, 0.13, 0.75], [2360, 0.1, 0.6], [3190, 0.07, 0.45], [4300, 0.05, 0.3]]; // thick enamel on steel, full of butter: it clunks, it does not sing
const IRON = [[205, 0.07, 1], [430, 0.09, 0.8], [760, 0.1, 0.6], [1330, 0.12, 0.35], [2150, 0.1, 0.2]];
bake('panset', 3, i => { const x = strike(elsewhere(PAN), { sec: 0.42, contact: 0.45, hits: [[0, 1], [rnd(38, 60), 0.4], [rnd(85, 120), 0.16]] }); mix(x, strike(elsewhere(IRON), { sec: 0.42, contact: 1.1, hits: [[0.3, 1], [48, 0.3]] }), 1.3); return grain(dense(x, 2.2)); });
bake('panbump', 4, i => { const x = strike([[165, 0.05, 1.1], [290, 0.055, 1]], { sec: 0.22, contact: 5 }); mix(x, strike(elsewhere(PAN.map(([f, t, a]) => [f, t * 0.55, a])), { sec: 0.22, contact: 1.5 }), 0.9); return grain(dense(x, 2.5)); });
/** A 30 by 40 cm sheet of thin steel: many modes, none in tune with another, ringing longest in the middle of the range. */
const SHEET = [[182, 0.34, 1], [247, 0.42, 0.9], [331, 0.55, 1], [418, 0.62, 0.95], [547, 0.7, 0.9], [689, 0.74, 0.85], [823, 0.66, 0.8], [1012, 0.6, 0.72], [1190, 0.52, 0.7], [1437, 0.45, 0.6], [1702, 0.38, 0.52], [2055, 0.31, 0.46], [2410, 0.26, 0.4], [2890, 0.22, 0.34], [3350, 0.18, 0.28], [4020, 0.14, 0.22], [4870, 0.1, 0.16]];
const damped = (m, t, tilt = 0) => m.map(([f, d, a]) => [f, d * t, a * Math.pow(f / 700, tilt)]);
bake('sheet', 4, i => { const x = strike(elsewhere(damped(SHEET, 0.75, 0.75), 0.6, 0.01), { sec: 0.62, contact: rnd(0.14, 0.24), rough: 0.5, hits: [[0, 1], [rnd(4, 9), 0.5], [rnd(14, 22), 0.25]] }); return grain(dense(x, 2.6)); });
bake('sheetsoft', 3, i => grain(dense(strike(elsewhere(damped(SHEET, 0.32), 0.6), { sec: 0.3, contact: 0.9, hits: [[0, 1], [rnd(20, 34), 0.35]] }), 1.8)));
/** The middle of the sheet snapping from one side to the other: a low note that slides, with its overtones. */
bake('buckle', 3, i => { const x = zeros(0.32); let p = 0; const f0 = rnd(128, 150); for (let j = 0; j < x.length; j++) { const t = j / SR, f = f0 * (1 + 0.55 * Math.exp(-t / 0.03)); p += TAU * f / SR; x[j] = (Math.sin(p) + 0.7 * Math.sin(2.03 * p + 1) + 0.55 * Math.sin(3.1 * p) + 0.35 * Math.sin(4.7 * p + 2)) * (1 - Math.exp(-t / 0.0015)) * Math.exp(-t / 0.05); } return grain(x); });
bake('stone', 2, i => grain(strike([[240, 0.03, 1], [520, 0.025, 0.9], [910, 0.02, 0.7], [1650, 0.012, 0.5], [2700, 0.008, 0.3]], { sec: 0.09, contact: 0.5, rough: 0.6 })));
bake('coolsteel', 6, i => { const f = rnd(1600, 3800), x = strike([[f, 0.05, 1], [f * rnd(1.37, 1.62), 0.035, 0.6], [f * rnd(2.1, 2.5), 0.02, 0.3]], { sec: 0.12, contact: 0.12 }); mix(x, strike(elsewhere(SHEET.slice(3, 10).map(([a, , c]) => [a, 0.1, c])), { sec: 0.12, contact: 0.5 }), 0.12); return grain(x); });
bake('hotiron', 4, i => { const f = rnd(900, 2100); return grain(strike([[f, 0.05, 1], [f * 1.71, 0.04, 0.5], [f * 0.52, 0.06, 0.7]], { sec: 0.1, contact: 0.25 })); });
bake('wire', 6, i => { const f = rnd(900, 1500); return grain(strike([[f, 0.22, 1], [f * 1.83, 0.18, 0.7], [f * 2.71, 0.13, 0.5], [f * 3.9, 0.08, 0.3]], { sec: 0.26, contact: 0.3, rough: 0.4 })); });
/** Heavy enamelled door on a rope seal: it lands soft, then the catch, and the racks inside shiver. */
bake('door', 3, i => { const x = strike([[92, 0.12, 0.8], [148, 0.13, 0.9], [226, 0.13, 1], [345, 0.14, 1.2], [510, 0.13, 1.2], [780, 0.1, 1], [1180, 0.08, 0.8], [1760, 0.05, 0.5]], { sec: 0.5, contact: 1.2, rough: 0.3 }); mix(x, strike([[410, 0.06, 0.8], [960, 0.06, 0.8], [1540, 0.05, 0.7], [2430, 0.035, 0.4]], { sec: 0.3, contact: 0.4, rough: 0.4 }), 0.6, ms(rnd(26, 38))); for (let k = 0; k < 5; k++) mix(x, strike([[rnd(900, 1500), 0.2, 1], [rnd(2000, 3100), 0.14, 0.6]], { sec: 0.3, contact: 0.3 }), rnd(0.03, 0.09), ms(rnd(8, 130))); return grain(dense(x, 2.6)); });
bake('stop', 3, i => { const x = strike([[122, 0.1, 0.8], [205, 0.12, 1], [388, 0.14, 1.1], [640, 0.13, 1], [1120, 0.11, 0.8], [1890, 0.08, 0.5]], { sec: 0.6, contact: 0.7, hits: [[0, 1], [rnd(60, 80), 0.35], [rnd(120, 150), 0.15]] }); for (const f of [447, 893, 1376, 1931]) { const y = zeros(0.5); let p = 0; for (let j = 0; j < y.length; j++) { const t = j / SR; p += TAU * f * (1 + 0.03 * Math.sin(TAU * 13 * t) * Math.exp(-t * 6)) / SR; y[j] = Math.sin(p) * Math.exp(-t / 0.09) * Math.min(1, t / 0.004); } mix(x, y, 0.035 * 447 / f, ms(4)); } return grain(dense(x, 2.2)); });
/** Hinge under load: the pin sticks and slips a few dozen times a second, and each slip knocks the bracket. */
bake('groan', function* () { const s = 5.3, x = zeros(s), H = [[312, 0.05, 1], [548, 0.05, 0.9], [871, 0.04, 0.8], [1395, 0.03, 0.5], [2240, 0.02, 0.25]], G = []; for (let i = 0; i < 8; i++) { G.push(strike(elsewhere(H, 0.5, 0.02), { sec: 0.09, contact: 0.7, rough: 0.5 })); yield; } const w = wander(s, 1.6), v = wander(s, 3.1); let t = 0; while (t < s) { const j = Math.floor(t * SR), g = G[Math.floor(R() * 8)], a = rnd(0.5, 1) * (1 * Math.max(0.06, 0.5 + 0.75 * v[j])); for (let i = 0; i < g.length; i++) x[(j + i) % x.length] += g[i] * a; t += (1 / lerp(24, 46, 0.5 + 0.5 * w[j])) * rnd(0.9, 1.1); } return bed(x); });
/** Enamel or steel dragged over iron: countless small catches, each knocking both. */
bake('grate', function* () { const G = []; for (let i = 0; i < 16; i++) { G.push(strike(elsewhere([...PAN.slice(1), [5200, 0.02, 0.2]].map(([f, t, a]) => [f, t * 0.1, a]), 0.8, 0.18), { sec: 0.035, contact: rnd(0.12, 0.4), rough: 0.7 })); yield; } const x = yield* rain(5.1, 900, () => [G[Math.floor(R() * 16)], power(0.1, 1.4, 2)], 0.3); const w = wander(5.1, 7); for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.35 * w[i]; return bed(loopify(x, 0.1)); });
/** Liquid going round: slow large bubbles and a soft wash. */
bake('slosh', function* () { const s = 6.3, x = noise(s); filt(x, 'bp', 480, 0.6); yield; const w = wander(s, 2.4); for (let i = 0; i < x.length; i++) x[i] *= 0.10 * (1 + 0.6 * w[i]); yield; for (let i = 0; i < s * 26; i++) { const g = zeros(0.09); ping(g, 0, power(300, 1300, 1.2), rnd(5, 10), 1, rnd(0.04, 0.2), 2.5); const at = Math.floor(R() * x.length), a = power(0.02, 0.14, 1.6); for (let j = 0; j < g.length; j++) x[(at + j) % x.length] += g[j] * a; if ((i & 31) === 31) yield; } return bed(loopify(x)); });
/** Something soft and greasy giving way under a thumb. */
bake('squish', 4, i => { const s = 0.3, x = noise(s); filt(x, 'bp', rnd(380, 520), 0.9); const w = wander(s, 45); for (let j = 0; j < x.length; j++) { const t = j / SR; x[j] *= (0.35 + 0.65 * Math.max(0, w[j])) * Math.min(1, t / 0.02) * Math.exp(-t / 0.075); } for (let k = 0; k < 7; k++) ping(x, ms(rnd(8, 150)), rnd(500, 1500), rnd(1.5, 4), rnd(0.05, 0.18), 0.2, 0.6); return grain(x); });
bake('flake', 5, i => { const x = zeros(0.02), f = rnd(4600, 8200); snap(x, 0, 0.1, 0.5); ping(x, 0, f, rnd(0.6, 1.3), 1, 0, 0.03); ping(x, 0, f * rnd(1.3, 1.6), 0.5, 0.5, 0, 0.03); return grain(x); });
bake('pat', 4, i => { const x = noise(0.03); filt(x, 'bp', rnd(1300, 2300), 1.1); for (let j = 0; j < x.length; j++) x[j] *= Math.exp(-j / ms(3)); return grain(x); });

// ---- outside the window --------------------------------------------------------------------------------------------------------
/** One word of a house sparrow: up and over in a tenth of a second, a burr in it, harmonics. No two alike. */
bake('chirp', 14, i => { const s = rnd(0.055, 0.14), x = zeros(s + 0.02), f0 = rnd(2900, 4100), up = rnd(0.12, 0.6), pk = rnd(0.25, 0.6), end = rnd(-0.12, 0.25), burr = rnd(70, 150), bd = rnd(0.01, 0.06), two = R() < 0.4 ? rnd(0.35, 0.6) : 9; let p = 0; for (let j = 0; j < s * SR; j++) { const u = j / (s * SR), c = u < pk ? up * Math.sin(u / pk * Math.PI / 2) : end + (up - end) * Math.cos((u - pk) / (1 - pk) * Math.PI / 2); p += TAU * f0 * (1 + c) * (1 + bd * Math.sin(TAU * burr * j / SR)) / SR; const e = Math.min(1, u / 0.06) * Math.min(1, (1 - u) / 0.3) * (Math.abs(u - two) < 0.05 ? 0.15 : 1); x[j] = (Math.sin(p) + 0.28 * Math.sin(2 * p) + 0.07 * Math.sin(3 * p)) * e * e; } filt(x, 'lp', 9000); return grain(x); });
/** A blackbird, once, a garden away: a few slow round notes, and the scratchy bit it always ends on. */
bake('merle', 3, function* (i) { const x = zeros(2.6); let t = 0.02, f = rnd(1900, 2300); const n = 5 + i % 2; for (let k = 0; k < n; k++) { const d = rnd(0.12, 0.34), a = f, b = clamp(f * rnd(0.8, 1.25), 1800, 3000), bow = rnd(-0.06, 0.1); let p = 0; const j0 = Math.floor(t * SR), m = Math.floor(d * SR); for (let j = 0; j < m; j++) { const u = j / m, w = u * u * (3 - 2 * u); p += TAU * (a + (b - a) * w) * (1 + bow * Math.sin(Math.PI * u) + 0.008 * Math.sin(TAU * 27 * j / SR)) / SR; const e = Math.min(1, u / 0.15) * Math.min(1, (1 - u) / 0.35); x[j0 + j] += (Math.sin(p) + 0.05 * Math.sin(2 * p)) * e * e * (0.7 + 0.3 * (k & 1)); } f = clamp(b * rnd(0.8, 1.3), 1800, 2900); t += d + rnd(0.02, 0.11); yield; } for (let k = 0; k < 7; k++) { const j0 = Math.floor(t * SR), m = ms(rnd(18, 45)), a = rnd(4200, 6500), b = a * rnd(0.7, 1.35); let p = 0; for (let j = 0; j < m; j++) { const u = j / m; p += TAU * (a + (b - a) * u) / SR; x[j0 + j] += 0.13 * Math.sin(p) * Math.sin(Math.PI * u); } t += rnd(0.03, 0.07); } return grain(x, Math.min(2590, t * 1000 + 20)); });
/** A tawny owl across the valley: one long hoo, a held breath, then the one that shakes. It is winter out there: no crickets. */
bake('owl', 2, function* (i) { const x = zeros(3.4), f = 760 + 45 * i; const hoo = (at, d, trem, a) => { let p = 0; const j0 = Math.floor(at * SR), m = Math.floor(d * SR); for (let j = 0; j < m; j++) { const u = j / m; p += TAU * f * (0.95 + 0.07 * Math.sin(Math.PI * Math.min(1, u * 1.4)) - 0.03 * u) / SR; const e = Math.min(1, u / 0.18) * Math.min(1, (1 - u) / 0.3), t = trem ? 1 - 0.55 * (0.5 - 0.5 * Math.cos(TAU * 13 * u * d)) * Math.max(0, 1 - u * 0.9) : 1; x[j0 + j] += a * e * e * t * (Math.sin(p) + 0.12 * Math.sin(2 * p) + 0.05 * Math.sin(3 * p)); } }; hoo(0.02, 0.75, false, 0.9); yield; hoo(1.55, 0.13, false, 0.35); hoo(1.85, 1.4, true, 1); return grain(x); });

/** The kitchen: stone and window within 25 ms, then a third of a second of tail that gets darker as it goes. Two ears. */
export function kitchen(ctx) {
  R = rng(77); const n = Math.round(0.42 * SR), b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR }), E = [[1.7, 0.75, -0.2], [3.9, 0.5, 0.5], [6.1, -0.45, -0.7], [8.8, 0.4, 0.2], [12.7, -0.3, 0.8], [15.4, 0.26, -0.5], [19.2, 0.2, 0.3], [23.6, -0.18, -0.9]];
  for (let c = 0; c < 2; c++) { const x = new Float32Array(n); for (const [t, a, p] of E) { const at = ms(t + c * 0.21 * p), g = a * (1 + (c ? p : -p) * 0.5); x[at] += g * 0.7; x[at + 1] += g * 0.5; x[at + 2] += g * 0.2; } let l = 0; for (let i = ms(6); i < n; i++) { const t = i / SR, k = Math.exp(-TAU * lerp(7000, 900, Math.min(1, t / 0.3)) / SR); l = l * k + (R() * 2 - 1) * (1 - k); x[i] += 0.32 * l / Math.sqrt((1 - k) / (1 + k)) * Math.exp(-6.9 * t / 0.35) * Math.min(1, (i - ms(6)) / ms(14)) * 0.35; } let e = 0; for (const v of x) e += v * v; e = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) x[i] *= e; b.copyToChannel(x, c); }
  return b;
}
