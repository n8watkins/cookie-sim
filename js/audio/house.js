// house.js: what the kitchen itself says: fire, room, pan, oven, tray, and the sound of time being turned back.
// Numbers in dB are the loudness table in the design: the gas catching is the loudest thing before the tray, the last crackle is the faintest.
import { clamp, lerp, smooth } from '../core/mathx.js';
import { BUBBLES } from './synth.js';

const lin = k => 20 * Math.log10(Math.max(1e-4, k)), K = (k, d = 0.6) => clamp(Number.isFinite(k) ? k : d);
export function house(S, g) {
  const R = () => S.rnd(), spread = (a = 0.5) => (R() * 2 - 1) * a;
  /** A bubble of a given size (0 tiny .. 1 large) as one grain. fam: 'pop' in open fat, 'crumb' under a wet skin, 'unpop' backwards. */
  const bubble = (fam, size, o) => fam === 'unpop' ? S.play('unpop', { rate: lerp(1.35, 0.7, size) * S.range(0.94, 1.06), ...o }) : S.play(fam + Math.round(clamp(size) * (BUBBLES - 1)), { rate: S.range(0.94, 1.06), ...o });
  const soon = () => R() * S.beat; // somewhere inside this frame
  const size = () => Math.pow(R(), 1.35); // most bubbles are small

  // ---- fire: its breath is under everything until the last click of the knob
  const fire = {
    tick(k) { k = K(k, 0.3); S.play('spark', { db: -14.9 + spread(0.7), rate: 1 + 0.14 * k + spread(0.03) }); },
    whoomp(f) { f = K(f); S.play('whoomp', { pick: Math.round(f * 2), db: lerp(-4.6, -3.4, f), rate: lerp(0.97, 1.05, f) }); S.play('stone', { db: -30, at: 0.02, rate: 0.6 }); },
    level(v) { v = K(v, 0); const was = S.flame; S.flame = v; if (v <= 0.001 && was > 0.001) { for (const n of ['fire', 'cave']) { const f = S.flows.get(n); f && f.off(0.016); } } breath(); },
  };
  /** 400 Hz to 5 kHz, never a hum. Two copies of one bed at different speeds, a little left and right, so that it never comes round. */
  function breath() {
    const v = S.flame; if (v <= 0.001) return; const f = S.flow('fire', 'fire', f => { f.hold = 3; f.a = f.loop('flame', { lp: 2000, db: -3 }); f.b = f.loop('flame', { lp: 3000, rate: 0.83, db: -3 }); f.c = f.loop('flame', { hp: 2600, rate: 1.21, db: -20 }); });
    f.a.tone(lerp(1500, 3600, v)); f.b.tone(lerp(2100, 5200, v)); f.a.rate(lerp(0.9, 1.08, v)); f.c.gain(lerp(-22, -8, v)); f.on(lerp(-25, -21.4, v) + lin(Math.min(1, v / 0.06)));
  }

  // ---- room: what is there all the time and is only noticed when other things stop
  const near = (d, lo, hi, w = 0.08) => smooth(lo - w, lo + w, d) * (1 - smooth(hi - w, hi + w, d)); // how much of an hour it is
  const later = []; let bird = 1.2, merle = 6, car = 9, owl = 1e9, zone = '';
  const at = (sec, fn) => later.push({ t: S.now + sec, fn });
  /** A squabble: two or three birds in one bush, each with its own voice and place, talking over each other. */
  function squabble(much) { const n = 1 + Math.floor(R() * 2.6), who = Array.from({ length: n }, () => ({ rate: S.range(0.88, 1.12), x: S.range(-1, 0.3), db: S.range(-6, 0), word: Math.floor(R() * 14) })); let t = 0.05; const len = Math.round(lerp(2, 11, much * R())) + 1; for (let i = 0; i < len; i++) { const b = who[Math.floor(R() * n)]; const again = R() < 0.55; at(t, () => S.play('chirp', { pick: again ? b.word : Math.floor(R() * 14), db: -39.5 + b.db + spread(2.5), rate: b.rate * S.range(0.96, 1.04), x: b.x, bus: 'far' })); t += S.range(0.11, 0.3) + (R() < 0.12 ? S.range(0.2, 0.6) : 0); } return t; }
  function outside() {
    const t = S.now, d = S.day, busy = 1 - smooth(0.16, 0.54, d), z = near(d, 0.5, 0.72, 0.04) > 0.5 ? 'copper' : d > 0.9 ? 'blue' : d < 0.45 ? 'day' : 'rose';
    if (z !== zone) { zone = z; if (z === 'copper') merle = Math.min(merle, t + 0.5); if (z === 'blue') { car = Math.min(car, t + 1.5); owl = t + S.range(6, 9); } }
    if (t > bird) bird = busy > 0.03 ? t + squabble(busy) + lerp(5, 0.5, busy) + S.range(0, lerp(6, 2.6, busy)) : t + 1;
    if (z === 'copper' && t > merle) { S.play('merle', { db: -42.5, rate: S.range(0.96, 1.03), x: 0.5, bus: 'far' }); merle = t + S.range(11, 19); }
    if (z === 'blue' && t > owl) { S.play('owl', { db: -46, rate: S.range(0.98, 1.02), x: -0.8, bus: 'far' }); owl = t + S.range(24, 45); }
    if ((z === 'blue' || z === 'day') && t > car) { const a = S.range(3, 4.5); S.puff({ db: z === 'day' ? -50 : -45, f: [430, 620], q: 0.6, a, d: 1.3, x: spread(1), bus: 'far' }); car = t + S.range(22, 48); }
    for (let i = 0; i < later.length; i++) if (later[i].t <= t) later.splice(i--, 1)[0].fn();
    const f = S.flow('room', 'far', f => { f.hold = 3; f.a = f.loop('air', { bp: 520, q: 0.5, db: 0 }); f.b = f.loop('flame', { bp: 780, q: 1.1, rate: 0.7, db: -9 }); }); f.on(lerp(-27, -28, smooth(0.4, 0.9, d)));
  }
  const room = {
    day(t) { S.day = K(t, 0); },
    at(name) { S.place = name; S.settle(0.25); },
  };

  // ---- pan: enamel on iron, and water leaving butter
  const pan = {
    slide(v) { v = Math.abs(v) || 0; const k = clamp(v / 40), f = S.flow('pan.slide', 'near', f => { f.a = f.loop('grate', { lp: 5000 }); f.b = f.loop('groan', { lp: 900, rate: 1.7, db: -10 }); }); f.a.rate(lerp(0.75, 1.3, k)); f.a.tone(lerp(1800, 7000, k)); f.on(-13 + lin(Math.pow(k, 0.65))); },
    knock(k) { k = K(k); S.play('panset', { db: -4.5 + lin(k), rate: spread(0.02) + 1, lp: lerp(2500, 12000, k) }); S.thump({ db: -13 + lin(k), f: [170, 95], d: 0.035 }); },
    lift(k) { k = K(k); S.play('panset', { db: -26 + lin(k), rate: 1.05, lp: 2200, cut: 0.2 }); S.puff({ db: -44 + lin(k), f: [700, 1500], d: 0.05 }); },
    boil({ level = 0, pops = 0, foam = 0, hiss = 0 } = {}) {
      level = K(level, 0); foam = K(foam, 0); hiss = K(hiss, 0); const f = S.flow('pan.boil', 'near', f => { f.a = f.loop('boil', { lp: 9000, db: -90 }); f.b = f.loop('foam', { lp: 9000, db: -90 }); f.c = f.loop('air', { hp: 2600, db: -90 }); });
      f.a.gain(-6.2 + 30 * Math.log10(Math.max(1e-3, level))); f.a.tone(lerp(3000, 13000, level)); f.b.gain(-21 + lin(foam)); f.b.tone(lerp(5500, 12000, foam)); f.c.gain(-22 + lin(hiss)); f.on(0);
      f.rain(clamp(+pops || 0, 0, 160), when => { const s = size(); bubble('pop', s, { when, db: lerp(-32, -23, s) + spread(3), x: spread(0.8) }); }, 0.22);
    },
    pop(s, x) { s = K(s, 0.5); bubble('pop', s, { at: soon(), db: lerp(-29.5, -23, s), x }); },
    bump(k, x) { k = K(k); S.play('panbump', { db: -9.5 + 1.3 * lin(k), rate: S.range(0.95, 1.05), x }); S.puff({ db: -34 + lin(k), f: [500, 900], d: 0.05, x }); },
    press(k) { k = K(k); S.play('squish', { db: -23 + lin(k), rate: S.range(0.8, 1.05) }); },
    swirl(v) { v = K(Math.abs(v), 0); const f = S.flow('pan.swirl', 'near', f => { f.a = f.loop('slosh', { lp: 2400 }); }); f.a.rate(lerp(0.75, 1.25, v)); f.a.tone(lerp(1100, 3600, v)); f.on(-15 + 1.2 * lin(v)); },
    tick(k) { k = K(k, 0.5); S.play('hotiron', { db: lerp(-36, -28, k), rate: S.range(0.85, 1.15), at: soon() }); },
  };

  // ---- oven: a heavy door, and behind it the only thing worth hearing
  let crowd = 0, last = 0; // how many crackles a second lately: a crowd of them is held back a little, so that one alone can be as loud as the design wants
  const oven = {
    door(v) { v = +v || 0; const k = K(Math.abs(v), 0), f = S.flow('oven.door', 'door', f => { f.a = f.loop('groan', { lp: 3800 }); f.b = f.loop('grate', { bp: 700, q: 0.9, rate: 0.5, db: -9 }); }); f.a.rate(lerp(0.62, 1.05, k) * (v < 0 ? 0.88 : 1)); f.on(-7.6 + 0.7 * lin(k)); }, // shutting unloads the spring, so it groans lower
    shut(k) { k = K(k); const l = 1.1 * lin(k); S.play('door', { db: -0.7 + l, lp: lerp(1800, 9000, k), bus: 'door' }); S.thump({ db: -9 + l, f: [140, 72], d: 0.06, bus: 'door' }); S.puff({ db: -26 + l, f: [900, 300], a: 0.012, d: 0.07, bus: 'door' }); },
    open(k) { k = K(k); const l = 1.1 * lin(k); S.play('stop', { db: -8 + l, bus: 'door' }); },
    rack(v) {
      v = Math.abs(v) || 0; const k = clamp(v / 40), f = S.flow('oven.rack', 'door', f => { f.a = f.loop('grate', { hp: 900, lp: 5000 }); f.way = 0; f.t = S.now; }); f.a.rate(lerp(0.9, 1.5, k)); f.on(-12.5 + 0.55 * lin(k)); const dt = Math.min(0.1, S.now - f.t); f.t = S.now; f.way += v * dt;
      while (f.way > 0) { f.way -= 2.6 * S.range(0.85, 1.15); S.play('wire', { db: -14 + 0.65 * lin(k) + spread(3), rate: S.range(0.8, 1.2), at: soon(), x: spread(0.8), bus: 'door' }); } // one wire every 2.6 cm
    },
    home(k) { k = K(k); const l = lin(k); S.play('sheet', { db: -3.5 + l, lp: lerp(2500, 11000, k), bus: 'door' }); S.play('sheetsoft', { db: 2 + l, bus: 'door' }); S.play('stop', { db: -8 + l, rate: 0.94, bus: 'door' }); S.play('wire', { db: -20 + l, at: 0.012, bus: 'door' }); S.thump({ db: -10 + l, f: [185, 110], d: 0.06, bus: 'door' }); },
    gap(k) { k = K(k, 0); S.gapK = k; S.settle(0.06); const f = S.flow('oven.gap', 'door', f => { f.a = f.loop('flame', { lp: 1500, rate: 0.72 }); f.b = f.loop('air', { bp: 420, q: 0.6, db: -4 }); }); f.a.tone(lerp(700, 2600, k)); f.on(lerp(-27.5, -13.5, k) + lin(Math.min(1, k / 0.03)) + (S.flame > 0.001 ? 0 : -8)); },
    crackle({ size = 0.5, gain = 1, x = 0 } = {}) { const s = lerp(0.18, 0.84, K(size, 0.5)), t = S.now; crowd = crowd * Math.exp((last - t) / 0.5) + 2; last = t; bubble('crumb', s, { at: soon(), db: lerp(-30.4, -28, s) - 2.5 * Math.log10(1 + Math.max(0, crowd - 4) / 12) + lin(Math.min(2, gain)), x, bus: 'oven' }); },
    fizz({ rate = 0, gain = 1, x = 0 } = {}) {
      rate = clamp(+rate || 0, 0, 1500); gain = clamp(+gain || 0, 0, 2); const few = Math.min(rate, 45), rest = rate - few, f = S.flow('oven.fizz', 'oven', f => { f.a = f.loop('fizz', { lp: 5000, db: -90 }); }); f.a.gain(rest > 1 ? -20.5 + 10 * Math.log10(rest / 90) : -90); f.on(lin(gain), x);
      f.rain(few, when => { const s = size(); bubble('crumb', s, { when, db: lerp(-41, -33, s) + lin(gain) + spread(3), x: clamp(x + spread(0.7), -1, 1), bus: 'oven', lp: 5000 }); }, 0.2);
    },
    glass(k) { S.glassK = K(k, 0); S.settle(0.12); cave(); },
  };
  /** The flame heard from inside its box: only the four notes of the cavity get through. */
  function cave() { const k = S.glassK * Math.min(1, S.flame / 0.06); if (k < 0.01) return; const f = S.flow('cave', 'oven', f => { f.hold = 3; f.a = f.loop('flame', { lp: 520, rate: 0.55 }); f.b = f.loop('air', { bp: 560, q: 0.8, lp: 1000, db: -6 }); }); f.on(-26 + lin(k) + lerp(-1.5, 0.7, S.flame)); }

  // ---- tray: a thin sheet of steel
  const tray = {
    lift(k) { k = K(k); S.play('sheetsoft', { db: -16 + lin(k), rate: 1.08, lp: 3500 }); S.play('buckle', { db: -28 + lin(k), rate: 1.3 }); S.play('sheetsoft', { db: -30 + lin(k), at: S.range(0.05, 0.09), rate: 1.2, x: 0.5 }); },
    /** height in cm, mass of dough in g. The corner that lands first, the sheet snapping flat, and two or three smaller landings, each sooner than the last. */
    thud({ height = 5, mass = 300 } = {}) {
      const h = clamp(+height || 0, 0.3, 40), m = clamp((+mass || 0) / 300, 0, 1.6), k = clamp(Math.log(Math.max(h, 1.5) / 1.5) / Math.log(25 / 1.5), 0, 1.15), l = lerp(-14.4, 0, 0.7 * k + 0.3 * k * k) + (h < 1.5 ? lin(h / 1.5) : 0), hard = lerp(2200, 14000, k);
      S.play(k < 0.25 ? 'sheetsoft' : 'sheet', { db: 5 + l, lp: hard, rate: 1 - 0.03 * m }); S.play('stone', { db: -7 + l, rate: 0.9 }); S.thump({ db: -5 + l, f: [190, 88], d: lerp(0.03, 0.075, k), a: 0.003 }); S.play('buckle', { db: lerp(-22, -2.5, k) + l * 0.3, at: 0.006, rate: S.range(0.92, 1.04) });
      S.puff({ db: -16 + l, f: [380, 700], a: 0.004, d: 0.035 }); // the lumps and the paper
      let t = 0, gap = lerp(0.03, 0.1, Math.sqrt(k)) * S.range(0.9, 1.15), a = l; for (let i = 0; i < (k > 0.5 ? 3 : k > 0.12 ? 2 : 1); i++) { t += gap; gap *= S.range(0.5, 0.68); a -= lerp(9, 3.6, k) + R() * 2; S.play(i < 2 && k > 0.3 ? 'sheet' : 'sheetsoft', { db: 4 + a, at: t, rate: S.range(0.95, 1.1), lp: hard * 0.8, x: i & 1 ? 0.6 : -0.6 }); S.play('stone', { db: -10 + a, at: t, rate: S.range(0.9, 1.2) }); }
    },
    tick(k) { k = K(k, 0.5); S.play('coolsteel', { db: lerp(-36.3, -28.3, k), rate: S.range(0.9, 1.1), at: soon(), x: spread(0.8) }); },
    salt({ n = 6, k = 0.5, stuck = 0.5 } = {}) { n = Math.min(24, Math.round(n) || 0); k = K(k, 0.5); stuck = K(stuck, 0.5); for (let i = 0; i < n; i++) { const t = R() * 0.09, x = spread(1), l = lerp(-42, -32, k) + spread(4); if (R() < stuck) S.play('pat', { db: l - 8, at: t, rate: S.range(0.9, 1.3), x }); else { let u = t, a = l, gap = S.range(0.035, 0.06); for (let j = 0; j < 3; j++) { S.play('flake', { db: a, at: u, rate: S.range(0.85, 1.2), x }); u += gap; gap *= 0.55; a -= 5 + 3 * R(); if (a < -58) break; } } } },
  };

  // ---- time: the cookie's own noise at the second you have turned it to. Backwards, every bubble closes instead of opening.
  const time = {
    run({ fizz = 0, back = 0 } = {}) { fizz = K(fizz, 0); const f = S.flow('time', 'near', f => { f.a = f.loop('fizz', { lp: 6000, db: -90 }); }); f.a.gain(-16 + 34 * Math.log10(Math.max(1e-3, fizz)) - (back ? 3 : 0)); f.on(0); f.rain(70 * Math.pow(fizz, 1.6), when => { const s = size(); bubble(back ? 'unpop' : 'crumb', s, { when, db: lerp(-42, -32, s) + spread(3) + 8 * (fizz - 1), x: spread(0.6) }); }, 0.2); },
  };
  let slow = 0;
  /** Once a frame: things that go on without being told. */
  const _every = dt => { slow += dt; if (S.gapK && !S.flows.has('oven.gap')) { S.gapK = 0; S.settle(0.1); } outside(); if (S.flame > 0.001) { if (S.glassK > 0.01) cave(); if (slow > 0.4) { slow = 0; breath(); } } };
  return { fire, room, pan, oven, tray, time, _every };
}
