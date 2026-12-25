// listen.scene.js: what a real scene sounds like. Lets the scene's bot play without drawing, writes down every word it says and when, then says the
// same words to the real mix and measures and draws that:
//   node tools/drive.js run=tools/listen.scene.js at=slab style=good out=shots/slab_sound [max=60]
// It ends with a list of the words, how often each was said, and between which numbers.
const fs = require('fs'), path = require('path');
module.exports = async ({ page, A }) => {
  const said = await page.evaluate(async ([st, style, max]) => {
    const { WORDS } = await import('/js/audio/api.js'), g = window.game, log = window.LOG = [], sound = g.audio; let t = 0; const note = (n, k, a) => log.push([t, n, k, JSON.parse(JSON.stringify(a))]);
    const pen = { unlock() {}, update(dt) { t += dt; }, pause() {}, resume() {}, muffle: k => note('', 'muffle', [k]) }; for (const n of Object.keys(WORDS)) pen[n] = new Proxy({}, { get: (_, k) => typeof k === 'string' ? (...a) => note(n, k, a) : undefined });
    if (sound.states) for (const [name, [, a]] of sound.states) note(...name.split('.'), a); // what was already true: the fire, the hour, the corner
    if (!log.some(l => l[1] === 'fire') && st !== 'knob') note('fire', 'level', [g.batch.fire]); // jumped in: nobody has turned the knob
    g.audio = pen; g.noDraw = true; const bot = g.stations[st].bot(style); while (t < max && !bot.next().done) g.frame(1 / 60); for (let i = 0; i < 60; i++) g.frame(1 / 60); window.LONG = t; g.audio = sound;
    const sum = {}; for (const [, n, k, a] of log) { const s = sum[n + '.' + k] ||= { said: 0, lo: {}, hi: {}, known: !n || !!(WORDS[n] && WORDS[n][k]) }; s.said++; const see = (key, v) => { if (typeof v !== 'number') return; s.lo[key] = Math.min(s.lo[key] ?? v, v); s.hi[key] = Math.max(s.hi[key] ?? v, v); }; a.forEach((v, i) => v && typeof v === 'object' ? Object.entries(v).forEach(([q, w]) => see(q, w)) : see(i, v)); } return { t, sum };
  }, [A.at, A.style || 'good', +(A.max || 60)]);
  for (const [w, s] of Object.entries(said.sum)) console.log((s.known ? '  ' : '? ') + w.padEnd(16), String(s.said).padStart(5), ' ', Object.keys(s.lo).map(k => `${k} ${+s.lo[k].toFixed(2)}..${+s.hi[k].toFixed(2)}`).join('  '));
  const r = await page.evaluate(async title => { const Ear = await import('/tools/ear.js'); return Ear.listen({ t: window.LONG, script: 'function (A, a, b, S) { S.i ||= 0; const L = window.LOG; while (S.i < L.length && L[S.i][0] < b) { const [, n, k, v] = L[S.i++]; n ? A[n][k](...v) : A[k](...v); } }' }, { picture: true, sound: true, title }); }, `${A.at}, played ${A.style || 'good'}`);
  const f = path.resolve(A.out || 'shots/scene'); fs.writeFileSync(f + '.png', Buffer.from(r.png, 'base64')); fs.writeFileSync(f + '.wav', Buffer.from(r.wav, 'base64')); const { oct, gaps, warn, ...n } = r.num; console.log(JSON.stringify(n)); console.log(warn.length ? 'WARN ' + warn.join('\n').slice(0, 1500) : 'no warnings');
};
