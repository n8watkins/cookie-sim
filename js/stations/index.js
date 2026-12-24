// index.js: the evening in order. Each scene lives in its own file; this is the only place that knows them all.
const ORDER = [['knob', 'Knob'], ['pan', 'Pan'], ['tide', 'Tide'], ['slab', 'Slab'], ['fold', 'Fold'], ['lumps', 'Lumps'], ['day', 'Day'], ['door', 'Door'], ['glass', 'Glass'], ['down', 'Down'], ['break', 'Break'], ['turn', 'Turn'], ['off', 'Off']];
const FILE = { knob: 'knob', off: 'knob', pan: 'pan', tide: 'bowl', fold: 'bowl', slab: 'slab', lumps: 'lumps', day: 'lumps', door: 'oven', glass: 'oven', down: 'oven', break: 'hero', turn: 'hero' };
import { Station } from '../game/game.js';
import { TRAY, TRAY_IN, BOWL, BOARD, RING, KNOB } from '../world/layout.js';
// where to look while a scene is still unwritten
const SPOT = { knob: KNOB, pan: RING, tide: BOWL, slab: BOARD, fold: BOWL, lumps: TRAY, day: TRAY, door: [67, -30, 17], glass: TRAY_IN, down: TRAY, break: TRAY, turn: [67, -7, 34], off: KNOB };
/** Load every scene. A scene that is not written yet is replaced by an empty one, so the others can be worked on. */
export async function stations(g) {
  const mods = {}; await Promise.all([...new Set(Object.values(FILE))].map(async f => { try { mods[f] = await import(`./${f}.js`); } catch (e) { if (!/Failed to fetch|not found|404|importing|Importing/i.test(String(e))) { console.error('scene ' + f, e); throw e; } mods[f] = {}; } }));
  try { const a = await import('../audio/audio.js'); g.audio = new a.Audio(g); } catch (e) { if (!/Failed to fetch|not found|404|importing|Importing/i.test(String(e))) { console.error('audio', e); throw e; } }
  for (const [name, cls] of ORDER) { const C = mods[FILE[name]][cls]; const s = new (C || Station)(g); s.missing = !C; if (!C) { s.ready = true; s.enter = () => { g.cam.to({ at: SPOT[name], pitch: name === 'glass' ? 0.4 : 0.75, dist: 60, w: 40, h: 28, ap: 0.15 }); g.setDay(g.batch.day, { center: SPOT[name], extent: 30 }); g.relight(); }; } g.add(name, s); } for (let i = 0; i < ORDER.length; i++) { const s = g.stations[ORDER[i][0]]; if (s.next === undefined) s.next = ORDER[i + 1] ? ORDER[i + 1][0] : null; }
}
export { ORDER };
