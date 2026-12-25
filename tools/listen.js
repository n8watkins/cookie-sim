// listen.js: hear the game without ears. Says words to the real sound system, renders them through the real mix, writes a WAV and a picture
// (waveform, loudness over time, spectrogram) and prints what it measured.
//   node tools/listen.js "pan.boil level=.8 pops=40 foam=.2 t=3" out=shots/a
//   node tools/listen.js "fire.whoomp .5 at=.1; fire.level .5 at=.1" "tray.thud height=25 mass=300" out=shots/b       several at once: b_0, b_1
//   node tools/listen.js table [pan.] [out=shots/table]        every line of listen.cases.js against its target; a word picks some of them
//   node tools/listen.js run=my.js out=shots/c                 my.js: module.exports = { t: 90, frame(A, a, b, S) {...} }, run in the page once a frame
// Words are separated by ;. at= when (s), t= how long a flow is said, times= and every= repeat a hit. a..b goes from a to b. key=value words get one
// object, bare numbers get plain arguments. room.at, glass and muffle work the same way: "oven.glass 1; muffle 0..1 t=2".
// Options: len=5 (seconds in all) tail=1 fps=60 seed=5 view=.1,.4 (part of the picture) fft=512 (smaller: sharper in time) from= to= (measure only this) nopic=1
// What it prints: M loudest 400 ms (LUFS), Mmid the usual 400 ms, S loudest 3 s, phone and phoneMid the same after a 300 Hz high-pass, peak and tp
// (true peak) in dB, b28 the peak between 2 and 8 kHz, oct dB per octave relative to all of it, fall20 / fall40 ms from the loudest moment,
// step the sharpest corner in the waveform, cost ms per frame.
const fs = require('fs'), path = require('path'), { open } = require('./shot.js');
const OPT = /^(out|len|tail|fps|seed|view|fft|from|to|nopic|run|curve)=/, argv = process.argv.slice(2), A = Object.fromEntries(argv.filter(a => OPT.test(a)).map(a => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)]; })), specs = argv.filter(a => !OPT.test(a));
const num = (k, d) => A[k] === undefined ? d : +A[k], opts = { t: num('len'), tail: num('tail', 1), fps: num('fps', 60), seed: num('seed', 5), fft: num('fft', 2048), from: num('from', 0), to: num('to', 1e9), view: A.view && A.view.split(',').map(Number) };
(async () => {
  const o = await open({ page: 'tools/listen.html', w: 320, h: 200, quiet: true }); let code = 0;
  try {
    await o.page.waitForFunction('window.ready'); if (specs[0] === 'table') await table(o.page, specs.slice(1)); else {
      const jobs = A.run ? [].concat(require(path.resolve(A.run))).map(m => ({ script: m.frame.toString().replace(/^frame/, 'function frame'), t: m.t, title: m.title || path.basename(A.run) })) : specs; const out = path.resolve(A.out || 'shots/listen'); fs.mkdirSync(path.dirname(out), { recursive: true });
      console.log('baking', JSON.stringify(await o.page.evaluate('Ear.bakeAll()')));
      for (let i = 0; i < jobs.length; i++) { const f = out + (jobs.length > 1 ? '_' + i : ''), r = await o.page.evaluate(([s, p]) => Ear.listen(s, p), [jobs[i], { ...opts, picture: !A.nopic, sound: !A.nopic, title: jobs[i].title, curve: num('curve', 0) }]); if (r.png) { fs.writeFileSync(f + '.png', Buffer.from(r.png, 'base64')); fs.writeFileSync(f + '.wav', Buffer.from(r.wav, 'base64')); } console.log('\n' + (jobs[i].title || jobs[i]) + (r.png ? '\n  -> ' + f + '.png .wav' : '')); show(r.num); if (r.curve) console.log('  curve', r.curve.join(' ')); }
    }
  } catch (e) { console.log('FAILED', String(e.stack || e).slice(0, 2500)); code = 1; }
  if (o.errors.length) { console.log('PAGE ERRORS', o.errors.slice(0, 5).join('\n').slice(0, 2500)); code = 1; } await o.close(); process.exit(code);
})();
function show(n) { const { oct, gaps, cost, warn, nodes, ...r } = n; console.log('  ' + Object.entries(r).map(([k, v]) => k + ' ' + v).join('  ')); console.log('  oct ' + ['31', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'].map(k => k + ':' + (oct[k] ?? '-')).join(' ') + `\n  gaps ${gaps.join(' ')}\n  cost ${cost.perFrame} ms a frame, worst ${cost.worst}; nodes ${nodes}`); if (warn.length) console.log('  WARN ' + warn.join('\n').slice(0, 1500)); }
/** Every case: what was wanted, what came out. Unless a case is about the room, it is dusk, when nothing sings outside. A case is [words, what to measure, target or [lo, hi], options]. */
async function table(page, only) {
  const cases = require('./listen.cases.js').filter(c => !only.length || only.some(w => c[0].includes(w))), rows = []; let bad = 0; console.log('want'.padStart(12), 'got'.padStart(6), '  ', 'M'.padStart(6), 'phone'.padStart(6), 'peak'.padStart(6), 'tp'.padStart(6), 'cent'.padStart(5), 'fall20'.padStart(6), ' octaves 125..16k');
  for (const [spec, what, target, op = {}] of cases) { const { num: n } = await page.evaluate(([s, p]) => Ear.listen(s, p), [/room\.day/.test(spec) ? spec : 'room.day .82; ' + spec, { ...op, seed: op.seed ?? 5 }]); const v = n[what], ok = target == null || (Array.isArray(target) ? v >= target[0] - 0.05 && v <= target[1] + 0.05 : Math.abs(v - target) <= 2.05); if (!ok) bad++; rows.push({ spec, what, target, ok, ...n }); console.log((target == null ? '' : what + ' ' + (Array.isArray(target) ? target.join('..') : target)).padStart(12), String(v).padStart(6), ok ? '  ' : '**', String(n.M).padStart(6), String(n.phone).padStart(6), String(n.peak).padStart(6), String(n.tp).padStart(6), String(n.centroid).padStart(5), String(n.fall20).padStart(6), ' ' + ['125', '250', '500', '1k', '2k', '4k', '8k', '16k'].map(k => String(n.oct[k] ?? '-').padStart(4)).join(''), ' ' + spec); if (n.warn.length) console.log('   WARN', n.warn[0].slice(0, 600)); }
  console.log(`${rows.length - bad} of ${rows.length} where they should be`); if (A.out) { fs.mkdirSync(path.dirname(path.resolve(A.out)), { recursive: true }); fs.writeFileSync(path.resolve(A.out) + '.json', JSON.stringify(rows)); }
}
