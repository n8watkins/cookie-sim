// main.js: put the kitchen together and turn the lights down.
import { Game } from './game/game.js';
import * as GL from './core/gl.js';
import { stations } from './stations/index.js';

const say = t => { const e = document.getElementById('say'); e.textContent = t; e.style.display = 'flex'; };
const canvas = document.getElementById('c'); const q = new URLSearchParams(location.search);
export async function boot(saved = {}) {
  let g; try { g = new Game(canvas, { saved }); } catch (e) { console.error(e); say('This kitchen needs WebGL 2, and this browser will not start it. Try a current Chrome, Edge, Firefox or Safari.'); return; }
  window.game = g; window.r = g.r; window.GL = GL; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); say('The picture was lost. Reload to light the kitchen again; your oven is still your oven.'); });
  await stations(g); const glint = document.getElementById('glint'); let seen = 0;
  canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; glint.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; glint.style.opacity = 1; clearTimeout(seen); seen = setTimeout(() => glint.style.opacity = 0, 2600); }); canvas.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') glint.style.opacity = 0; });
  g.begin(q.get('seed') ? +q.get('seed') : undefined); if (q.get('at')) g.jump(q.get('at')); else g.open();
  window.ready = true; if (!q.has('manual')) g.start(); window.claude?.hot?.snapshot?.(() => ({ save: g.save }));
}
const hot = window.claude?.hot; if (hot?.ready) hot.ready(d => boot(d || {})); else boot(hot?.data || {});
