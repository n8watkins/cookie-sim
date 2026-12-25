// foley.js: everything hands and teeth do: bowl, slab, dough, eat, card. How to make a word is at the top of synth.js.
// Three families: things that break (a crowd of tiny cracks, one of them first and largest), things that rub (a rain of small contacts),
// and things that are wet (slow, low, round). The eat group goes on the 'head' bus: on the table while the eyes are open, inside your head when they shut.
import { clamp, lerp, smooth } from '../core/mathx.js';
import { SR, ms, bake, baked, fresh, slowly, grain, bed, dense, strike, elsewhere, ping, snap, rain, loopify, power, rnd, zeros, noise, filt, wander, mix } from './synth.js';

const lin = k => 20 * Math.log10(Math.max(1e-4, k)), K = (k, d = 0.6) => clamp(Number.isFinite(+k) ? +k : d), raw = name => baked(name).map(b => b.getChannelData(0));
/** One grain chosen from a list, with a power-law loudness: many faint, few loud. */
const some = (G, lo = 0.12, hi = 1.2, k = 2) => () => [G[Math.floor(rnd(0, G.length))], power(lo, hi, k)];
/** A short breath of coloured noise inside an array: attack a, 1/e fall d, both in ms. */
const hush = (x, at, f, q, a, d, amp) => { const n = noise(Math.min((x.length - at) / SR, (a + d * 6) / 1000)); filt(n, 'bp', f, q); for (let i = 0; i < n.length; i++) n[i] *= Math.min(1, i / ms(a)) * Math.exp(-Math.max(0, i - ms(a)) / ms(d)); return mix(x, n, amp, at); };

// ---- bodies: [Hz, seconds to fall 60 dB, amount]
const BOWL = [[395, 0.13, 1], [820, 0.17, 0.95], [1460, 0.15, 0.7], [2310, 0.11, 0.5], [3420, 0.07, 0.32], [4900, 0.04, 0.18]]; // stoneware, thick, with something soft in it
const WOOD = [[122, 0.1, 0.6], [187, 0.09, 0.85], [292, 0.08, 1], [455, 0.065, 1], [730, 0.045, 0.8], [1180, 0.028, 0.5], [1950, 0.015, 0.26]]; // an end-grain board, five centimetres of it
const BLADE = [[1730, 0.16, 0.6], [2890, 0.2, 1], [4510, 0.15, 0.7], [6650, 0.08, 0.35]];
const BLOCK = [[720, 0.05, 1], [985, 0.05, 0.9], [1240, 0.038, 0.7], [1910, 0.022, 0.45], [3050, 0.012, 0.3]]; // two centimetres of tempered chocolate lying on wood
const EGG = [[1180, 0.014, 0.7], [2650, 0.011, 1], [3900, 0.009, 0.9], [5700, 0.006, 0.5]];

// ---- bowl
bake('bowlknock', 4, i => { const x = strike(elsewhere(BOWL), { sec: 0.3, contact: 0.7, hits: [[0, 1], [rnd(34, 60), 0.3]] }); mix(x, strike([[142, 0.07, 1], [228, 0.07, 0.9]], { sec: 0.3, contact: 2.2 }), 0.9); return grain(dense(x, 2)); });
bake('eggtap', 4, i => { const x = strike(elsewhere(EGG), { sec: 0.16, contact: 0.25, rough: 0.3 }); mix(x, strike([[310, 0.03, 1], [560, 0.028, 0.8]], { sec: 0.16, contact: 1.2 }), 0.8); mix(x, strike(elsewhere(BOWL), { sec: 0.16, contact: 0.4 }), 0.55); return grain(dense(x, 1.4)); });
/** The shell goes in one place and the cracks run round it: a first break, five to nine more in thirty milliseconds, and the skin under it tearing. */
bake('eggcrack', 5, i => { const x = zeros(0.26), n = 6 + i % 4; let t = 0; for (let k = 0; k < n; k++) { const a = k ? power(0.15, 0.7, 1.5) : 1; snap(x, ms(t), rnd(0.2, 0.7), a * 0.8, 0.8); mix(x, strike(elsewhere(EGG, 0.8, 0.12), { sec: 0.03, contact: rnd(0.12, 0.3), rough: 0.6 }), a * 0.9, ms(t)); t += -Math.log(1 - rnd()) * lerp(1.6, 8, k / n); } hush(x, ms(9), 1500, 0.8, 5, 26, 0.5); for (let k = 0; k < 9; k++) ping(x, ms(rnd(25, 150)), rnd(1800, 5200), rnd(0.3, 0.9), power(0.03, 0.2, 1.6)); mix(x, strike([[270, 0.03, 1], [470, 0.03, 0.8]], { sec: 0.12, contact: 1.4 }), 0.6); return grain(dense(x, 1.6)); });
/** An egg landing on wet sugar: a hole opens and shuts (the pitch climbs), and the white slaps down round it. */
bake('plop', 4, i => { const x = zeros(0.24), f = rnd(270, 360); ping(x, ms(6), f, 17, 1, 0.55, 5); ping(x, ms(6), f * 2.1, 9, 0.35, 0.5, 4); hush(x, 0, 620, 0.7, 3, 14, 1.6); for (let k = 0; k < 4; k++) ping(x, ms(rnd(40, 140)), rnd(600, 1500), rnd(2, 5), rnd(0.04, 0.14), 0.3, 1); return grain(x); });
bake('slump', 3, function* (i) { const s = 0.7, x = noise(s); filt(x, 'lp', 850, 0.6); filt(x, 'hp', 130); const w = wander(s, 38); for (let j = 0; j < x.length; j++) { const t = j / SR; x[j] *= (0.5 + 0.5 * Math.abs(w[j])) * Math.min(1, t / 0.03) * Math.exp(-Math.max(0, t - 0.05) / 0.11) * 3; } yield; const G = raw('sugar'); for (let k = 0; k < 260; k++) { const u = rnd(), t = 0.02 + 0.5 * u * u; mix(x, G[Math.floor(rnd(0, G.length))], power(0.02, 0.2, 1.8) * (1 - t), Math.floor(t * SR)); } yield; mix(x, strike([[96, 0.12, 1], [158, 0.1, 0.9], [245, 0.08, 0.7]], { sec: 0.4, contact: 6 }), 1.4, ms(35)); return grain(dense(x, 1.5)); });
/** One sugar crystal, half a millimetre, scraped over glaze or over another crystal. */
bake('sugar', 24, i => { const x = zeros(0.006), f = power(1700, 6200, 1.1); snap(x, 0, rnd(0.1, 0.3), 0.6, 0.9); ping(x, 0, f, rnd(0.22, 0.6), 1, 0, 0.03); ping(x, ms(rnd(0, 0.8)), f * rnd(0.55, 0.8), 0.4, 0.4, 0, 0.03); return grain(x); });
bake('whiskwire', 8, i => { const f = [910, 1130, 1420, 1690, 2080, 2530, 3110, 3870][i]; return grain(strike([[f, 0.14, 1], [f * 2.76, 0.07, 0.35]], { sec: 0.16, contact: 0.3, rough: 0.4 })); });
bake('gravel', function* () { const x = yield* rain(5.3, 1500, some(raw('sugar'), 0.1, 1.5, 2), 0.35), w = wander(5.3, 11); for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.4 * w[i]; filt(x, 'peak', 3000, 0.8, 3); filt(x, 'hp', 500); return bed(loopify(x, 0.1)); });
/** Thin hot butter going into sugar: many small bubbles dragged under, none of them ringing for long. */
bake('pour', function* () { const G = []; for (let i = 0; i < 40; i++) { const f = power(420, 2600, 1.3), g = zeros(0.03); ping(g, 0, f, lerp(4.5, 1.6, (f - 420) / 2200), 1, rnd(0.1, 0.4), 0.7); G.push(g); } yield; const x = yield* rain(5.7, 230, some(G, 0.1, 1, 1.9), 0.35); const h = noise(5.7); yield; filt(h, 'bp', 1300, 0.5); mix(x, h, 0.09); yield; return bed(loopify(x)); });
/** Powder sliding over powder: soft clods, no clicks at all. */
bake('powder', function* () { const G = []; for (let i = 0; i < 14; i++) { const n = noise(rnd(0.006, 0.02)); filt(n, 'bp', power(500, 2800, 1), 0.6); for (let j = 0; j < n.length; j++) n[j] *= Math.sin(Math.PI * j / n.length) ** 2; G.push(n); } yield; const x = yield* rain(4.9, 420, some(G, 0.2, 1, 1.6), 0.2); filt(x, 'lp', 4200, 0.6); return bed(loopify(x)); });
/** Stiff wet dough being pushed: skins of it letting go of each other, low and close, with a small wet tick now and then. */
bake('sticky', function* () { const G = []; for (let i = 0; i < 18; i++) { const n = noise(rnd(0.014, 0.05)); filt(n, 'bp', power(210, 900, 1.2), 1.4); for (let j = 0; j < n.length; j++) { const u = j / n.length; n[j] *= Math.sin(Math.PI * Math.pow(u, 0.6)) ** 2; } G.push(n); } yield; const x = yield* rain(5.9, 46, some(G, 0.2, 1, 1.4), 0.45), T = Array.from({ length: 12 }, () => { const g = zeros(0.012); return ping(g, 0, power(500, 1900, 1.4), rnd(0.8, 2), 1, 0.25, 0.3); }); yield; const y = yield* rain(5.9, 26, some(T, 0.03, 0.22, 1.7), 0.5); mix(x, y); filt(x, 'hp', 120); return bed(loopify(x)); });
/** A wooden spoon along glaze. */
bake('spoon', function* () { const G = []; for (let i = 0; i < 14; i++) { G.push(strike(elsewhere([[640, 0.016, 1], [1120, 0.014, 0.9], [1820, 0.01, 0.6], [2950, 0.006, 0.35]], 0.7, 0.12), { sec: 0.022, contact: rnd(0.3, 0.7), rough: 0.8 })); yield; } const x = yield* rain(4.7, 620, some(G, 0.1, 1, 1.9), 0.3), w = wander(4.7, 9); for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.3 * w[i]; filt(x, 'hp', 160); return bed(loopify(x, 0.1)); });
/** A piece of chocolate landing in a bowl of flour and sugar: a knuckle on a pillow, and sometimes the glaze. */
bake('chipin', 6, i => { const x = strike(elsewhere(BLOCK, 0.6, 0.1), { sec: 0.12, contact: 0.7 }); hush(x, 0, rnd(500, 900), 0.8, 1, 9, 0.7); mix(x, strike([[230, 0.03, 1], [360, 0.03, 0.8]], { sec: 0.1, contact: 2.5 }), 0.9); if (i % 3 === 0) mix(x, strike(elsewhere(BOWL), { sec: 0.12, contact: 0.5 }), 0.45); return grain(dense(x, 1.4)); });

// ---- slab
/** One crack in chocolate: three or four breaks inside three milliseconds, 1.5 to 6 kHz. */
function crack(x, at, a, hi = 1) { const n = 2 + Math.floor(rnd(0, 3)); for (let k = 0; k < n; k++) { const t = at + (k ? ms(rnd(0.2, 2.6)) : 0), b = a * (k ? rnd(0.25, 0.7) : 1); snap(x, t, rnd(0.14, 0.4), b * 0.8, 0.9); ping(x, t, power(1500, 6000, 1.1) * hi, rnd(0.35, 0.95), b, 0, 0.03); } return x; }
bake('slip', 8, i => { const x = strike(elsewhere(BLOCK, 0.6, 0.1), { sec: 0.04, contact: rnd(0.3, 0.6), rough: 0.7 }); snap(x, 0, 0.3, 0.02); return grain(x); });
/** Clean: it goes all at once. The block rings for a moment, and the board under it says it has been hit. */
bake('chocsnap', 5, i => { const x = zeros(0.2); crack(x, 0, 1); crack(x, ms(rnd(0.6, 1.6)), 0.6); mix(x, strike(elsewhere(BLOCK, 0.4, 0.05), { sec: 0.2, contact: 0.2 }), 6); mix(x, strike(elsewhere(WOOD.slice(2), 0.4), { sec: 0.2, contact: 0.7 }), 1.6, ms(0.6)); return grain(dense(x, 4.5)); });
/** Ragged: the crack stops, thinks, and goes on. */
bake('chocrag', 5, i => { const x = zeros(0.24); let t = 0; for (let k = 0; k < 6; k++) { const a = k === 0 ? 0.7 : k === 2 ? 1 : rnd(0.2, 0.6); crack(x, ms(t), a, 0.85); mix(x, strike(elsewhere(BLOCK, 0.8, 0.1), { sec: 0.08, contact: 0.35 }), 3 * a, ms(t)); t += rnd(2, 14); } mix(x, strike(elsewhere(WOOD.slice(1), 0.5), { sec: 0.2, contact: 1 }), 1.3, ms(4)); return grain(dense(x, 3.4)); });
/** The knife point goes in and the slab bursts: a dozen cracks in 60 ms, and all of it is standing on a board. */
bake('burst', 4, i => { const x = zeros(0.5), n = 9 + i; for (let k = 0; k < n; k++) { const t = k ? 60 * Math.pow(rnd(), 1.4) : 0, a = k ? power(0.3, 0.9, 1) : 1.2; crack(x, ms(t), a, rnd(0.7, 1)); mix(x, strike(elsewhere(BLOCK, 0.8, 0.14), { sec: 0.09, contact: rnd(0.2, 0.5), rough: 0.4 }), 3 * a, ms(t)); } mix(x, strike(elsewhere(WOOD.map(([f, t, a]) => [f, t * 1.7, a]), 0.3), { sec: 0.4, contact: 0.8, hits: [[0, 1], [rnd(16, 24), 0.55], [rnd(40, 55), 0.35]] }), 3); return grain(dense(x, 5)); });
bake('woodtap', 4, i => { const x = strike(elsewhere(WOOD), { sec: 0.26, contact: 0.8, hits: [[0, 1], [rnd(22, 40), 0.25]] }); mix(x, strike(elsewhere(BLADE), { sec: 0.26, contact: 0.2 }), 0.1); return grain(dense(x, 1.8)); });
bake('steeltick', 4, i => { const x = strike(elsewhere(BLOCK, 0.6, 0.08), { sec: 0.12, contact: 0.5 }); mix(x, strike(elsewhere(BLADE), { sec: 0.12, contact: 0.18 }), 0.22); return grain(x); });
bake('splinter', 8, i => { const x = strike([[power(1500, 4600, 1.2), 0.009, 1], [power(3000, 7000, 1), 0.006, 0.6], [780, 0.012, 0.5], [420, 0.014, 0.35]], { sec: 0.03, contact: 0.2, rough: 0.5 }); return grain(x); });
/** One splinter thrown across a board: it hops, each hop sooner and softer than the last, the way a dropped coin does, and turns in the air, so no two landings ring alike. */
bake('skitter', 10, i => { const G = raw('splinter'), x = zeros(0.62); let t = 0, a = 1, gap = rnd(70, 170); while (t < 560 && a > 0.02) { mix(x, G[Math.floor(rnd(0, G.length))], a, ms(t)); t += gap; gap *= rnd(0.62, 0.8); a *= rnd(0.5, 0.72); if (gap < 9) break; } return grain(x); });
bake('edge', function* () { const G = Array.from({ length: 20 }, () => { const g = zeros(0.004); snap(g, 0, rnd(0.1, 0.25), 0.5, 1); return ping(g, 0, power(1900, 6400, 1.2), rnd(0.2, 0.5), 1, 0, 0.03); }); yield; const x = yield* rain(4.3, 900, some(G, 0.1, 1.2, 2.2), 0.3); const w = wander(4.3, 14); for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.35 * w[i]; return bed(loopify(x, 0.1)); });

// ---- dough
/** Dough letting go: soft low clicks, close together and then not. */
bake('rip', 5, i => { const s = 0.3, x = zeros(s), n = 34; for (let k = 0; k < n; k++) { const u = Math.pow(rnd(), 1.5), a = power(0.12, 1, 1.4) * (1 - 0.7 * u), at = ms(3 + 200 * u); hush(x, at, power(300, 1800, 1.3), 1.2, 0.8, rnd(2, 6), a * 1.6); ping(x, at, power(300, 1500, 1.3), rnd(1, 2.4), a * 0.5, 0.2, 0.4); } filt(x, 'lp', 2600, 0.6); return grain(x); });
bake('pap', 4, i => { const x = strike([[104, 0.05, 0.5], [171, 0.05, 0.9], [268, 0.045, 1.1], [430, 0.035, 1], [640, 0.025, 0.7]], { sec: 0.2, contact: 1.4 }); hush(x, 0, 620, 0.6, 1.5, 16, 0.3); return grain(dense(x, 1.6)); });
/** Baking paper, giving a little under something: a few folds of it flicking over. */
bake('paper', 6, i => { const x = zeros(0.2); for (let k = 0; k < 9; k++) { const at = ms(170 * Math.pow(rnd(), 1.6)), a = power(0.08, 1, 1.5); snap(x, at, rnd(0.15, 0.5), a, 1); hush(x, at, power(1800, 5200, 1), 0.9, 0.1, rnd(0.5, 2), a * 1.2); } return grain(x); });
bake('jaw', 3, i => { const x = zeros(0.24); let p = 0; const f0 = rnd(168, 184); for (let j = 0; j < x.length; j++) { const t = j / SR; p += 2 * Math.PI * (118 + (f0 - 118) * Math.exp(-t / 0.05)) / SR; x[j] = (Math.sin(p) + 0.5 * Math.sin(2 * p + 0.6) + 0.22 * Math.sin(3 * p + 1)) * Math.min(1, t / 0.007) * Math.exp(-t / 0.042); } return grain(x); });

/** What a band of cookie does between teeth. Everything follows from how crisp it is (0 = cake, 1 = glass): how many walls there are to break,
 *  how fast they go one after the other, how high they ring, how much of it is just crushing. Never the same twice. It takes some milliseconds to work out, so it is a generator: the next bite is made while
 *  you chew this one. */
function* crunch(crisp) {
  const c = clamp(crisp), span = lerp(265, 235, c) * rnd(0.93, 1.07), sec = span / 1000 + 0.07, x = zeros(sec), n = Math.round(lerp(lerp(5, 20, clamp(c * 2)), 58, clamp(c * 2 - 1)) * rnd(0.88, 1.12)), lo = lerp(320, 950, c), hi = c < 0.5 ? lerp(1500, 3400, c * 2) : lerp(3400, 8000, c * 2 - 1);
  const wall = [0]; while (wall[wall.length - 1] < 0.64) wall.push(wall[wall.length - 1] + rnd(0.1, 0.27)); // the teeth stop on a wall, it goes, they fall to the next one
  const first = Math.round(1 + 6 * c), when = k => { const w = wall[Math.floor(rnd(0, wall.length - 0.01))]; const u = w - Math.log(1 - rnd()) * 0.05; return u < 1 ? u : rnd(0.3, 1); };
  for (let k = 0; k < n; k++) { const u = k < first ? rnd(0, 0.012) * (k > 0) : k < first + wall.length ? Math.min(0.99, wall[k - first]) : when(), at = ms(0.5 + span * u), top = c > 0.6 && k >= first + wall.length && rnd() < 0.15, f = top ? rnd(12000, 14000) : power(lo, hi, 1.25), a = (k < first ? rnd(0.9, 1.5) : k < first + wall.length ? rnd(0.8, 1.15) : power(0.12, 1, 1.2)) * (1 - 0.35 * u) * (top ? 0.4 : 1), tau = clamp(3300 / f, 0.35, 2.6);
    snap(x, at, lerp(0.9, 0.24, c) * rnd(0.7, 1.4), a * lerp(0.2, 0.7, c), 0.9); ping(x, at, f, tau, a, 0, lerp(0.35, 0.04, c)); ping(x, at, f * rnd(0.4, 0.65), tau * 1.4, a * 0.7, 0, lerp(0.4, 0.08, c)); if (k % 8 === 7) yield; }
  const m = zeros(sec), tiny = Math.round(420 * c * c + 30 * c); for (let k = 0; k < tiny; k++) { const f = power(lo * 1.3, hi * 1.1, 1.1); ping(m, ms(0.5 + span * when()), f, clamp(1700 / f, 0.2, 1), power(0.1, 0.6, 1.5) * (rnd() < 0.5 ? -1 : 1), 0, 0.03); if (k % 40 === 39) yield; } mix(x, m, 0.42); yield; // the crowd too small to count
  const h = noise(sec), w = wander(sec, lerp(55, 120, c)); yield; filt(h, 'bp', lerp(560, 1500, c), 0.6); yield; for (let j = 0; j < h.length; j++) { const u = j / SR * 1000 / span; h[j] *= Math.min(1, u / 0.03) * (u < 1 ? 1 - 0.6 * u : 0.4 * Math.exp((1 - u) * 14)) * Math.max(0.05, 0.4 + 0.8 * w[j]); } mix(x, h, lerp(0.22, 0.12, c)); // and what is only being squeezed
  yield; filt(x, 'lp', lerp(2300, 15000, c * c), 0.6); filt(x, 'hp', 75); yield; return grain(dense(x, lerp(1.4, 3.6, c)));
}
const CRISP = 7; // how many kinds of bite are kept ready, from cake to glass
for (let i = 0; i < CRISP; i++) bake('bite' + i, 2, () => crunch(i / (CRISP - 1)));
bake('warm', 2, i => part(0.8)); // never played: it is here so that the first real break does not cost a frame
/** A cookie parted by hand: a few ticks of warning, one main crack, crumbs. */
function part(c, { thick = 1, k = 1 } = {}) {
  const x = zeros(0.42), lead = k > 0.3 ? Math.round(rnd(1, 3) * c) : 0; let t = 0; const cell = (at, a) => { const f = power(lerp(400, 900, c), lerp(1400, 5200, c), 1.3) * lerp(1.15, 0.85, clamp(thick / 1.6)); snap(x, ms(at), lerp(1, 0.3, c), a * 0.6, 0.9); ping(x, ms(at), f, clamp(1800 / f, 0.3, 2), a, 0, lerp(0.4, 0.05, c)); ping(x, ms(at), f * 0.52, clamp(2600 / f, 0.5, 2.6), a * 0.7, 0, 0.2); };
  for (let i = 0; i < lead; i++) { cell(t, rnd(0.15, 0.4)); t += rnd(14, 38); } const main = t; for (let i = 0; i < lerp(3, 16, c * k); i++) cell(main + (i ? 14 * Math.pow(rnd(), 1.3) : 0), i ? rnd(0.3, 0.9) : 1.2); mix(x, strike([[340, 0.03, 1], [610, 0.03, 0.9], [1050, 0.02, 0.7]], { sec: 0.1, contact: lerp(2, 0.6, c) }), 1.5 * k, ms(main)); hush(x, ms(main), lerp(700, 1900, c), 0.6, 1, lerp(26, 15, c), 1.1 * k);
  for (let i = 0; i < 26 * c * k; i++) { const at = ms(main + 20 + 260 * Math.pow(rnd(), 1.6)); if (at < x.length - 400) ping(x, at, power(2000, 6000, 1.2), rnd(0.25, 0.6), power(0.02, 0.2, 1.7), 0, 0.04); }
  filt(x, 'lp', lerp(1900, 12000, c * c), 0.6); filt(x, 'hp', 75); return grain(dense(x, lerp(1.4, 3.6, c * k)));
}

export function foley(S, g) {
  const R = () => S.rnd(), spread = (a = 0.5) => (R() * 2 - 1) * a, soon = () => R() * S.beat;
  /** Things that hop: each landing sooner and softer than the last, the way a dropped coin does. */
  const hop = (name, { db, at = 0, gap = 0.06, keep = 0.6, drop = 5, n = 5, floor = -60, ...o }) => { for (let j = 0, t = at, a = db; j < n && a > floor; j++) { S.play(name, { db: a, at: t, rate: S.range(0.85, 1.2), ...o }); t += gap; gap *= keep * S.range(0.9, 1.1); a -= drop * S.range(0.7, 1.3); } };

  // ---- bowl
  const bowl = {
    pour(v) { v = K(v, 0.5); const f = S.flow('bowl.pour', 'near', f => { f.a = f.loop('pour', { lp: 4000 }); f.b = f.loop('air', { bp: 380, q: 0.7, db: -8 }); }); f.a.rate(lerp(1.15, 0.85, v)); f.a.tone(lerp(1800, 4600, v)); f.on(-13.5 + 0.9 * lin(v)); },
    slump(k) { k = K(k, 1); S.play('slump', { db: -11.5 + 1.1 * lin(k), rate: lerp(1.25, 0.97, k) }); },
    tap(k) { k = K(k); const l = lin(k); S.play('eggtap', { db: -12.5 + 0.8 * l, rate: S.range(0.95, 1.06), lp: lerp(4500, 14000, k) }); },
    crack(k) { k = K(k); S.play('eggcrack', { db: lerp(-15.5, -11, k), rate: S.range(0.94, 1.05) }); },
    shell(k) { k = K(k); hop('flake', { db: -30 + lin(k), gap: 0.05, n: 3, rate: 0.6 }); S.play('eggtap', { db: -32 + lin(k), rate: 1.7 }); },
    plop(k) { k = K(k); S.play('plop', { db: -13 + 1.1 * lin(k), rate: lerp(1.35, 0.92, k) * S.range(0.96, 1.05) }); if (k > 0.5) S.thump({ db: -20 + lin(k), f: [150, 90], d: 0.03 }); },
    /** Gravel, then silk. Speed sets how many crystals are met in a second, grit how many there are left and how sharp. */
    whisk({ speed = 0.5, grit = 0, wet = 1 } = {}) {
      const v = K(speed, 0.5), q = K(grit, 0), w = K(wet, 1), go = 0.8 * lin(Math.pow(v, 0.65)) - 1.5, f = S.flow('bowl.whisk', 'near', f => { f.a = f.loop('gravel', { lp: 9000, db: -90 }); f.b = f.loop('slosh', { lp: 2600, db: -90 }); f.c = f.loop('pour', { lp: 1800, db: -90 }); });
      f.a.gain(-6.5 + 19 * Math.log10(Math.max(1e-3, q))); f.a.tone(lerp(2600, 11000, Math.sqrt(q))); f.a.rate(lerp(0.72, 1.08, v) * lerp(0.85, 1, q)); f.b.gain(-18 + lin(0.35 + 0.65 * w)); f.b.rate(lerp(0.8, 1.35, v)); f.b.tone(lerp(900, 3000, v)); f.c.gain(-25 + lin(w)); f.on(go);
      f.rain(70 * q * v, when => S.play('sugar', { when, db: lerp(-34, -19, q * R()) + go, rate: S.range(0.8, 1.2), x: spread(0.6) }), 0.3); // a few you can pick out
      f.rain(v * (4 + 20 * q), when => S.play('whiskwire', { when, db: lerp(-41, -24, q) + go + spread(3), rate: S.range(0.97, 1.03), x: spread(0.5) }), 0.2, 'wires');
    },
    scrape(v) { v = K(Math.abs(v), 0); const f = S.flow('bowl.scrape', 'near', f => { f.a = f.loop('spoon', { lp: 3500 }); }); f.a.rate(lerp(0.75, 1.15, v)); f.a.tone(lerp(1500, 5200, v)); f.on(-14 + 1.1 * lin(v)); },
    flour(v) { v = K(v, 0); const f = S.flow('bowl.flour', 'near', f => { f.a = f.loop('powder', { lp: 2600 }); f.b = f.loop('air', { bp: 300, q: 0.7, db: -7 }); }); f.a.tone(lerp(1000, 2400, v)); f.a.rate(lerp(1.05, 0.8, v)); f.on(-20 + 0.7 * lin(v)); },
    /** n pieces, k how big. One piece is a knock; a boardful is a short landslide. */
    chips(n, k) { n = clamp(Math.round(+n || 1), 1, 30); k = K(k, 0.6); const l = lerp(-23, -9, k) + (n > 1 ? 2 : 0), long = 0.03 * n; for (let i = 0; i < n; i++) S.play('chipin', { db: l - (i ? 7 * R() : 0), at: n > 1 ? long * Math.pow(R(), 0.8) : 0, rate: lerp(1.45, 0.85, k) * S.range(0.88, 1.15), x: spread(0.5) }); },
    fold({ speed = 0.5, stiff = 0.5, dry = 0 } = {}) {
      const v = K(speed, 0.5), s = K(stiff, 0.5), d = K(dry, 0), f = S.flow('bowl.fold', 'near', f => { f.a = f.loop('sticky', { lp: 1800 }); f.b = f.loop('powder', { lp: 3000, db: -90 }); f.c = f.loop('slosh', { lp: 900, db: -90 }); });
      f.a.rate(lerp(0.8, 1.35, v) * lerp(1.1, 0.85, s)); f.a.tone(lerp(900, 2300, v)); f.a.gain(lerp(-3, 0, s)); f.b.gain(-9 + lin(d)); f.c.gain(-8 + lin(1 - s)); f.on(-12.5 + 0.7 * lin(v));
    },
    notch(k) { k = K(k); S.play('bowlknock', { db: -20 + lin(k), rate: S.range(0.8, 0.93), lp: 1600 }); S.play('stone', { db: -26 + lin(k), rate: 0.8 }); },
    knock(k) { k = K(k); S.play('bowlknock', { db: -5.5 + 1.1 * lin(k), rate: S.range(0.97, 1.04), lp: lerp(1500, 9000, k) }); S.thump({ db: -17 + lin(k), f: [165, 100], d: 0.035 }); },
  };

  // ---- slab: dark, tempered, brittle. Nothing here thuds except the board
  let slipAt = 0, burstAt = -9;
  const slab = {
    knife(v) { const k = clamp(Math.abs(+v || 0) / 30), f = S.flow('slab.knife', 'near', f => { f.a = f.loop('edge', { hp: 900, lp: 5000 }); }); f.a.rate(lerp(0.7, 1.3, k)); f.a.tone(lerp(2600, 8500, k)); f.on(-14.5 + 0.8 * lin(k)); },
    line(k) { k = K(k); S.play('steeltick', { db: -23 + lin(k), rate: S.range(1, 1.25) }); },
    rest(k) { k = K(k); S.play('steeltick', { db: -16 + lin(k), rate: 0.85, lp: 5000 }); },
    /** Stick and slip: thirty catches a second at first, ninety when it is about to go. */
    load(k) { k = K(k, 0); const now = S.now, end = now + 0.012 + S.beat; if (now - slipAt > 0.1) slipAt = now + 0.004; if (k < 0.03) { slipAt = end; return; } while (slipAt < end) { if (R() < 0.86) S.play('slip', { when: slipAt, db: lerp(-37, -21.5, k) + spread(3.5), rate: lerp(0.72, 1.12, k) * S.range(0.93, 1.07) }); slipAt += S.range(0.82, 1.2) / lerp(30, 90, k); } },
    /** size: length of the cut in cm squared or so; clean 1 = one crack, 0 = ragged. */
    snap({ size = 6, clean = 1, force = 0.6 } = {}) {
      const c = K(clean, 1), f = K(force), big = clamp((+size || 0) / 10), l = lerp(-11, 2, Math.pow(f, 0.7)) + lerp(-3, 0, big) - (S.now - burstAt < 0.06 ? 14 : 0), rate = lerp(1.22, 0.94, big) * S.range(0.97, 1.04);
      if (c > 0.15) S.play('chocsnap', { db: l + lin(Math.sqrt(c)), rate }); if (c < 0.85) S.play('chocrag', { db: l - 2 + lin(Math.sqrt(1 - c)), rate, at: 0.002 });
    },
    stab(k) { k = K(k, 0.8); burstAt = S.now; const l = lerp(-12, 0, Math.pow(k, 0.7)); S.play('burst', { db: 1 + l, rate: S.range(0.95, 1.04) }); S.thump({ db: -13 + l, f: [178, 112], d: 0.075, a: 0.002 }); for (const [at, db] of [[0.085, -7], [0.15, -13]]) { S.play('chocrag', { db: db + l, at: at * S.range(0.9, 1.1), rate: 0.85, x: spread(0.8) }); S.play('woodtap', { db: db + 1 + l, at: at * S.range(0.95, 1.05), x: spread(0.8) }); } for (let i = 0; i < 6; i++) S.play('skitter', { db: -17 + l - 9 * R(), at: 0.06 + 0.2 * R(), rate: S.range(0.85, 1.2), x: spread(1) }); },
    tap(k) { k = K(k); S.play('woodtap', { db: -4 + 1.1 * lin(k), rate: S.range(0.97, 1.04), lp: lerp(2500, 12000, k) }); },
    skitter(n, k) { n = clamp(Math.round(+n || 5), 1, 10); k = K(k, 0.5); for (let i = 0; i < n; i++) S.play('skitter', { db: lerp(-38, -21, k) - 9 * R(), at: 0.02 + 0.25 * k * R(), rate: S.range(0.85, 1.25), x: spread(1) }); },
    turn(v) { v = K(Math.abs(v), 0); const f = S.flow('slab.turn', 'near', f => { f.a = f.loop('grate', { lp: 1100, rate: 0.45 }); f.b = f.loop('spoon', { lp: 1500, rate: 0.6, db: -6 }); }); f.a.rate(lerp(0.35, 0.62, v)); f.a.tone(lerp(600, 1700, v)); f.on(-11 + 0.9 * lin(v)); },
    /** Cold chocolate between back teeth: it gives in three or four dull steps, then it is paste. */
    eat(size) { const b = clamp((+size || 1) / 2, 0.2, 1); S.play(fresh(S.rnd, () => { const x = zeros(0.62); let t = 0; for (let i = 0; i < 4; i++) { const a = [1, 0.7, 0.45, 0.25][i]; crack(x, ms(t), 0.5 * a, 0.5); mix(x, strike(elsewhere(BLOCK, 0.7, 0.12), { sec: 0.09, contact: 0.8 }), 3 * a, ms(t)); hush(x, ms(t), 700 - 90 * i, 0.7, 2, 26, 0.9 * a); t += rnd(26, 60) + (i === 1 ? 190 : 0); } filt(x, 'lp', 3400, 0.6); return grain(dense(x, 2)); }), { db: lerp(-10, -4, b), bus: 'head', rate: lerp(1.15, 0.92, b) }); S.play('jaw', { db: -19, bus: 'head' }); S.play('jaw', { db: -23, at: 0.3, bus: 'head' }); },
    sweep(v) { v = K(Math.abs(v), 0); const f = S.flow('slab.sweep', 'near', f => { f.a = f.loop('powder', { lp: 3000 }); }); f.a.rate(lerp(0.9, 1.3, v)); f.on(-20 + lin(Math.pow(v, 0.7))); f.rain(6 + 55 * v, when => S.play('splinter', { when, db: lerp(-37, -20, v * R()) + spread(3), rate: S.range(0.45, 0.95), x: spread(0.8) }), 0.35); },
  };

  // ---- dough: damped and close
  const dough = {
    press(k, x) { k = K(k, 0.4); const f = S.flow('dough.press', 'near', f => { f.a = f.loop('sticky', { lp: 1100 }); }); f.a.rate(lerp(0.75, 1.1, k)); f.a.tone(lerp(600, 1700, k)); f.on(-17 + 0.75 * lin(k), x); },
    stretch(k, x) { k = K(k, 0.4); const f = S.flow('dough.stretch', 'near', f => { f.a = f.loop('sticky', { lp: 1500, hp: 260 }); }); f.a.rate(lerp(0.85, 1.6, k)); f.a.tone(lerp(900, 2600, k)); f.on(lerp(-28, -19, k), x); },
    tear(k, x) { k = K(k); S.play('rip', { db: -11 + lin(k), rate: lerp(1.25, 0.88, k) * S.range(0.96, 1.05), x }); S.puff({ db: -26 + lin(k), f: [260, 480], a: 0.01, d: 0.05, x }); },
    drop({ mass = 48, height = 4 } = {}, x) { const m = clamp((+mass || 0) / 120, 0.05, 1.6), h = clamp((+height || 0) / 6, 0.03, 2.5), l = 5 * Math.log10(h) + 5 * Math.log10(m / 0.4); S.play('pap', { db: -4.5 + l, rate: Math.pow(m / 0.4, -0.16) * S.range(0.96, 1.04), x }); S.play('paper', { db: -27 + 0.6 * l, at: 0.006, x }); S.play('sheetsoft', { db: -26 + l, lp: 1400, x }); },
    pick(k, x) { k = K(k); S.play('rip', { db: -22 + lin(k), rate: 1.3, x }); S.play('paper', { db: -28 + lin(k), at: 0.02, x }); S.play('paper', { db: -33 + lin(k), at: 0.12, x }); },
    slide(v, x) { v = Math.abs(+v) || 0; const k = clamp(v / 30), f = S.flow('dough.slide', 'near', f => { f.a = f.loop('grate', { hp: 350, lp: 2600, rate: 0.8 }); }); f.a.rate(lerp(0.65, 1.05, k)); f.a.tone(lerp(1400, 4500, k)); f.on(-13 + 0.7 * lin(k), x); },
  };

  // ---- eat
  let chews = 0, last = 0.5, heft0 = 1; const stock = Array.from({ length: CRISP }, () => []);
  /** Teeth through something this crisp. Each bite is used once; a new one is put in its place in spare moments. If somebody bites faster than that, an old one comes again at another pitch. */
  const refill = i => { const own = stock[i]; if (own.busy || own.length) return; own.busy = true; S.chores.push(slowly(S.rnd, crunch(i / (CRISP - 1)), b => { own.push(b); own.busy = false; })); };
  function bite(c, { db, heft = 1, soft = 0 }) { const i = Math.round(clamp(c) * (CRISP - 1)), own = stock[i].shift(); refill(i); return S.play(own || 'bite' + i, { db, bus: 'head', rate: lerp(1.16, 0.9, clamp(heft - 0.4)) * (1 - 0.15 * soft) * S.range(0.97, 1.03), lp: soft ? lerp(12000, 2400, soft) : 0 }); }
  const crispOf = d => smooth(0.36, 0.8, K(d, 0.5)); // in this oven a good cookie comes out with a rim about 0.75 to 0.85 dry, 0.5 inside that, and a heart under 0.2
  const eat = {
    flop(k) { k = K(k, 1); S.puff({ db: -25 + lin(k), f: [420, 190], a: 0.03, d: 0.06 }); S.play('squish', { db: -24 + lin(k), rate: 0.7, at: 0.05 }); S.play('pap', { db: -14 + lin(k), at: 0.11, rate: 0.9, lp: 900 }); },
    /** By hand. k is how hard it goes, so the ticks of warning are small k. */
    crack({ k = 0.7, dry = 0.7, thick = 1 } = {}) { k = K(k, 0.7); const c = crispOf(dry), l = lerp(-9, 0, c) + 19 * Math.log10(Math.max(0.05, k)); S.play(fresh(S.rnd, () => part(c, { k, thick: clamp(+thick || 0, 0, 3) })), { db: 1 + l }); },
    tear({ k = 0.4, wet = 0.3 } = {}) { k = K(k, 0.4); const w = K(wet, 0.3), f = S.flow('eat.tear', 'near', f => { f.a = f.loop('powder', { lp: 2600 }); f.b = f.loop('sticky', { lp: 1400, db: -90 }); }); f.a.tone(lerp(3400, 1000, w)); f.a.gain(lerp(-2, -10, w)); f.b.gain(lerp(-14, -3, w)); f.a.rate(lerp(0.8, 1.2, k)); f.on(lerp(-19.5, -16.5, w) + 0.7 * lin(k)); f.rain(lerp(70, 3, w) * k, when => S.play('crumb' + Math.floor(3 + 8 * R()), { when, db: lerp(-42, -29, R() * k), lp: lerp(6000, 1800, w), x: spread(0.3) }), 0.3); },
    string(k) { k = K(k, 0.4); S.play('splinter', { db: lerp(-34, -30, k), rate: lerp(1, 0.7, k), lp: 7000 }); },
    crumb(k) { k = K(k, 0.4); hop('splinter', { db: lerp(-40, -29, k), gap: S.range(0.03, 0.06), n: 2 + Math.round(R()), rate: lerp(1.5, 0.8, k), at: soon(), x: spread(0.7) }); },
    /** Teeth. The rim is the loudest thing in the game; every band further in is half as loud, and a wet heart makes no sound but the jaw. */
    close({ u0 = 0.8, u1 = 1, dry = 0.95 - 0.8 * (1 - (u0 + u1) / 2) ** 1.5, thick = 1, cold = 0, size = 1 } = {}) {
      const c = crispOf(dry), big = clamp(+size || 1, 0.2, 3), heft = clamp(Math.cbrt(big) * lerp(0.8, 1.2, clamp((+thick || 1) / 2)), 0.4, 1.6), wet = 1 - smooth(0.12, 0.34, K(dry, 0.5)); chews = 0; last = c; heft0 = heft;
      const l = lerp(-19, -1.5, Math.sqrt(c)); if (wet < 0.98) { bite(c, { heft, db: 10 + 5 * c ** 4 + l + lin(1 - wet) }); if (cold > 0.3 && c > 0.12) S.play('slip', { at: S.range(0.05, 0.14), db: -4 + l * 0.6 + lin(cold), rate: 0.9, bus: 'head' }); } // a set piece of chocolate in it cracks too
      S.play('jaw', { db: lerp(-19, -11, c), rate: lerp(1.1, 0.92, clamp(heft - 0.4)), bus: 'head' }); if (wet > 0.4) breathe(0.3, wet);
    },
    open(k) { k = K(k, 0.4); S.play(fresh(S.rnd, () => { const x = zeros(0.14); for (let i = 0; i < 5; i++) ping(x, ms(90 * Math.pow(rnd(), 1.4)), power(700, 2600, 1.4), rnd(0.8, 2.2), power(0.2, 1, 1.4), 0.3, 0.3); hush(x, 0, 480, 0.8, 8, 22, 0.8); return grain(x); }), { db: -22 + lin(Math.sqrt(k)), bus: 'head' }); },
    /** Each one finds less to break, and it is wetter. */
    chew(k) { k = K(k, 0.4); chews++; const c = last * Math.pow(0.72, chews), wet = 1 - smooth(0.02, 0.1, c); if (wet < 0.98) bite(c, { heft: heft0 * 0.7, soft: clamp(0.2 + 0.15 * chews), db: lerp(-15, 4, c) + lin(0.4 + 0.6 * k) + lin(1 - wet) }); S.play('jaw', { db: -20 + lin(0.4 + 0.6 * k), rate: 0.88, bus: 'head' }); S.play('squish', { db: -30, at: 0.03, rate: 0.7, lp: 900, bus: 'head' }); },
  };
  /** Out through the nose. You only hear it because nothing else is left. */
  function breathe(at, k) { S.puff({ db: -39 + lin(k), at, f: [520, 330], q: 0.6, a: 0.28, hold: 0.12, d: 0.16, bus: 'head' }); S.puff({ db: -47 + lin(k), at: at + 0.02, f: [1500, 1100], q: 0.7, a: 0.25, hold: 0.1, d: 0.13, bus: 'head' }); }

  // ---- card: thick paper laid on wood: the air under it leaves, then it is down
  const card = { paper(k) { k = K(k); S.puff({ db: -33 + lin(k), f: [1900, 700], a: 0.05, d: 0.02 }); S.play('pat', { db: -18 + lin(k), at: 0.055, rate: 0.7 }); S.play('woodtap', { db: -25 + lin(k), at: 0.055, rate: 1.5, lp: 1500 }); S.play('paper', { db: -34 + lin(k), at: 0.02, lp: 5000 }); } };
  return { bowl, slab, dough, eat, card };
}
