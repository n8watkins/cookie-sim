// batch.js: everything one tray of cookies depends on, as plain numbers. The same numbers always bake the same tray.
import { rng, clamp, lerp } from '../core/mathx.js';
import { cutPoly, planesOf, polyArea } from '../sim/shards.js';
import { mound } from '../sim/tray.js';

export const DOUGH_MASS = 340; // grams in the bowl, enough for six or seven
export function newBatch(seed = (Math.random() * 1e9) | 0) {
  return {
    seed, startedAt: 0,
    fire: 0.5,          // how fierce: 0 lazy .. 1 fierce
    butter: { quiet: 0, brown: 0, print: [0.5, 0.5, 0] },  // seconds into the quiet when it left the flame (negative: still loud), colour 0..1.6, thumbprint [x, z on the block -1..1, depth 0..1]
    gloss: 0,           // sugar dissolved, 0 gritty .. 1 silent
    shell: false,       // a chip of eggshell went in
    pieces: [],         // chocolate, one per piece: {planes:[[angle, distance] x6], size, thick, seed, area, lead?}
    dust: 0,            // share of the slab that went to splinters
    cuts: 0,            // times the knife went through
    folds: 0, under: 1, over: 0,   // white left in the dough 1..0, then toughness 0..1
    day: 0,             // daylight spent, 0 afternoon .. 1 blue dusk
    chill: 0,           // what that did to the dough
    lumps: [],          // {x, z, mass, seed, axis, squash, flat?, rough?, pieces:[[index into pieces, x, z, z01, rot], ...]}
    left: 0,            // grams still in the bowl
    pulled: 0,          // oven seconds at the moment the door came down for good
    quietFor: 0,        // real seconds of quiet the player had listened to by then
    peeks: 0, bang: 0, salt: [], waited: 0, eaten: [],   // waited: oven seconds on the stone before a cookie was lifted
  };
}
/** Oven temperature for a flame, in degrees C, and how fast things happen compared with a middling fire. */
export const ovenFor = fire => 163 + 72 * fire;                       // 163 lazy .. 199 middling .. 235 fierce
export const haste = fire => Math.pow(3.3, (fire - 0.5));              // 0.55 .. 1 .. 1.82, shared by the pan and the oven
/** How dough made this way behaves (see sim/dough.js). */
export function doughOf(b) { return { chill: b.chill, gluten: b.over, under: b.under, browned: b.butter.brown, gloss: b.gloss, dust: b.dust }; }

// ------------------------------------------------------------------ chocolate
export const SLAB = { w: 9.6, d: 8.0, thick: 0.85 }; // cm
/** Turn cut outlines (convex polygons in cm) into pieces. Crumbs too small to be a piece become dust. at: where in the slab its middle was. An outline can bring fields it already has (outline.own: thick, seed, ...). */
export function piecesOf(polys, seed, thick = SLAB.thick) {
  const R = rng(seed ^ 0x51ab); let dust = 0, all = 0; const out = []; for (const P of polys) { const a = polyArea(P); all += a; if (a < 0.045) { dust += a; continue; } const q = planesOf(P); out.push({ planes: q.planes, size: q.size, thick: Math.min(thick, 0.35 + q.size * 0.9) * R.range(0.92, 1.0), seed: R(), area: a, at: q.centre, ...P.own }); }
  out.sort((a, b) => b.area - a.area); if (out.length > 130) { for (const p of out.splice(130)) dust += p.area; } if (out[0]) out[0].lead = true; return { pieces: out, dust: all ? dust / all : 0 };
}
/** A slab cut the way most people cut it, with one piece nobody wanted to cut. */
export function chop(seed) {
  const R = rng(seed ^ 0xc0c0a), W = SLAB.w / 2, D = SLAB.d / 2; const lead = [[-W, D], [-W, D - 2.0], [-W + 2.3, D - 1.8], [-W + 2.5, D]]; let P = [[[-W, -D], [W, -D], [W, D - 1.9], [-W, D - 1.9]], [[-W + 2.4, D - 1.9], [W, D - 1.9], [W, D], [-W + 2.5, D]]];
  const cut = (px, pz, a) => { const nx = Math.cos(a), nz = Math.sin(a), O = []; for (const q of P) for (const h of cutPoly(q, px, pz, nx, nz)) if (h) O.push(h); P = O; }; for (let i = 1; i < 8; i++) cut(-W + SLAB.w * (i + R.range(-0.25, 0.25)) / 8, 0, R.range(-0.22, 0.22)); for (let i = 1; i < 7; i++) cut(0, -D + SLAB.d * (i + R.range(-0.25, 0.25)) / 7, Math.PI / 2 + R.range(-0.26, 0.26));
  return piecesOf([lead, ...P], seed);
}
/**
 * Which pieces go into the next lump, and where they sit in it. i: how many lumps came before. Returns [[index, x, z, z01, rot], ...]
 * (cm from the middle of the lump, z01 = depth 0 bottom .. 1 top). The big one goes into the fourth and pokes out of its near side.
 */
export function deal(b, mass, i) {
  const used = new Set([...(b.used || []), ...b.lumps.flatMap(l => l.pieces.map(p => p[0]))]), R = rng((b.seed ^ (i * 7919 + 77)) >>> 0), m = mound(mass), before = b.lumps.reduce((s, l) => s + l.mass, 0), left = Math.max(mass, (b.left0 || DOUGH_MASS) - before); const lead = b.pieces.findIndex(p => p.lead), rest = b.pieces.map((_, k) => k).filter(k => !used.has(k) && k !== lead);
  for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(R() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; } const n = Math.min(rest.length, Math.round((rest.length) * clamp(mass / left, 0, 1))), take = rest.slice(0, n).sort((x, y) => b.pieces[y].area - b.pieces[x].area); const out = [];
  if (lead >= 0 && !used.has(lead) && (i >= 3 || left - mass < 45)) { const a = Math.PI / 2 + R.range(-0.5, 0.5); out.push([lead, Math.cos(a) * m.r * 0.62, Math.sin(a) * m.r * 0.62, 0.62, R() * 6.283]); }
  take.forEach((k, j) => { const a = j * 2.39996 + R() * 0.9, q = Math.sqrt((j + 0.35) / Math.max(n, 1)) * m.r * 0.86; out.push([k, Math.cos(a) * q, Math.sin(a) * q, R() < 0.34 ? R.range(0.80, 1.0) : Math.pow(R(), 0.7) * 0.85, R() * 6.283]); }); return out;
}
/** The chunks of a stored lump, in the form Food.add and Food.hold want them. */
export const chunksOf = (b, l) => (l.pieces || []).filter(p => b.pieces[p[0]]).map(([ref, x, z, z01, rot]) => { const c = b.pieces[ref]; return { x, z, z01, rot, size: c.size, thick: c.thick, planes: c.planes, seed: c.seed, ref, lead: c.lead }; });

// ------------------------------------------------------------------ skipping ahead
/** Six lumps the way someone puts them down who has not measured anything. */
const SPOTS = [[-11.6, 6.0], [0.4, 6.6], [12.0, 5.6], [-12.2, -6.2], [-0.6, -5.9], [11.6, -6.7]];
/** What each scene writes in the batch when it goes well. Used to skip ahead: in tests, and when there is dough left over. */
export const MARKS = {
  knob: b => { b.fire = 0.5; }, pan: b => { b.butter = { quiet: 6, brown: 0.6, print: [0.12, -0.1, 0.9] }; }, tide: b => { b.gloss = 0.85; b.shell = false; }, slab: b => { const c = chop(b.seed); b.pieces = c.pieces; b.dust = Math.max(0.10, c.dust); b.cuts = 13; }, fold: b => { b.folds = 11; b.under = 0.12; b.over = 0.05; b.left = DOUGH_MASS; },
  lumps: b => { const R = rng(b.seed ^ 0x77); if (!b.pieces.length) MARKS.slab(b); SPOTS.forEach(([x, z], i) => { const mass = 48.6 * R.range(0.86, 1.14); b.lumps.push({ x: x + R.range(-0.4, 0.4), z: z + R.range(-0.4, 0.4), mass, seed: (b.seed % 1000) * 31 + i * 17 + 3, axis: R() * 6.283, squash: R.range(0, 0.16), pieces: deal(b, mass, i) }); b.left -= mass; }); },
  day: b => { b.day = 0.42; b.chill = 0.4; }, glass: b => { b.pulled = 690; b.quietFor = 9; }, down: b => { b.bang = 0.35; b.waited = 210; },
};
export { lerp };
