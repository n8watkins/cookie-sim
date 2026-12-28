// main.js: put the kitchen together and turn the lights down.
import { Game } from './game/game.js';
import * as GL from './core/gl.js';
import { stations } from './stations/index.js';

const say = t => { document.getElementById('ember')?.remove(); const e = document.getElementById('say'); e.textContent = t; e.style.display = 'flex'; };
const canvas = document.getElementById('c'); const q = new URLSearchParams(location.search);
/** Ask for every shader at once while the kitchen is still dark, so that no scene has to stop and wait for one later. */
async function warm(g) {
  const seen = new Set(), t0 = performance.now(), next = () => new Promise(r => setTimeout(r, 0)); for (const it of g.r.items) { if (seen.has(it.mat)) continue; seen.add(it.mat); it.mat.warm(g.quality); if (seen.size % 6 === 0) await next(); }
  while (GL.pendingPrograms() && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 30));
}
export async function boot(saved = {}) {
  let g; try { g = new Game(canvas, { saved }); } catch (e) { console.error(e); say('This kitchen needs WebGL 2, and this browser will not start it. Try a current Chrome, Edge, Firefox or Safari.'); return; }
  window.game = g; window.r = g.r; window.GL = GL; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); say('The picture was lost. Reload to light the kitchen again; your oven is still your oven.'); });
  await stations(g); const glint = document.getElementById('glint'); let seen = 0;
  canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; glint.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; glint.style.opacity = 1; clearTimeout(seen); seen = setTimeout(() => glint.style.opacity = 0, 2600); }); canvas.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') glint.style.opacity = 0; });
  if (!q.has('manual')) await warm(g);
  g.begin(q.get('seed') ? +q.get('seed') : undefined); const at = q.get('at') || location.hash.slice(1); if (g.stations[at]) g.jump(at); else g.open(); // #glass and so on: start at that scene, as if everything before it had gone well
  window.ready = true; document.getElementById('ember').remove(); if (!q.has('manual')) g.start(); addEventListener('keydown', e => { if (e.key === 'm' && !e.repeat && !e.metaKey && !e.ctrlKey) { g.muted = !g.muted; if (typeof g.audio.mute === 'function') g.audio.mute(g.muted); g.tell(g.muted ? 'Sound off.' : 'Sound on.'); } });
  window.claude?.hot?.snapshot?.(() => ({ save: g.save }));
}
const hot = window.claude?.hot; if (hot?.ready) hot.ready(d => boot(d || {})); else boot(hot?.data || {});
