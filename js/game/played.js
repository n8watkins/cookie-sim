// played.js: leave the kitchen as if a scene had just been played well. This covers what scenes share (the batch, the fire, the
// tray and its dough); a scene with things of its own puts those where they belong in its own settle().
import { MARKS, chunksOf } from './batch.js';
import { TRAY, TRAY_IN, BOWL } from '../world/layout.js';
import { PAN_OFF } from '../world/pan.js';
import { lookOf } from '../world/bowl.js';

export const WORLD = {
  knob(g, b) { g.range.setKnob(2.35 * b.fire + 0.35); g.range.setFire(0.25 + 0.75 * b.fire); g.range.setGlow(0.75 + 0.25 * b.fire); },
  pan(g, b) { g.pan.place(PAN_OFF); g.pan.fill(82, lookOf(b.butter.brown).tint); },
  tide(g) { g.pan.fill(0); },
  slab(g, b) { g.board.lay(b); },
  fold(g, b) { g.food.relook(); g.board.clear(); g.bowl.place(BOWL); g.bowl.dough(b); },
  lumps(g, b) { g.food.place(TRAY); for (const l of b.lumps) g.food.add({ ...l, chunks: chunksOf(b, l) }); g.bowl.dough(b); },
  day(g, b) { g.setDay(b.day); for (const l of g.food.lumps) l.twin.T.forEach((_, i) => { if (l.twin.h[i] > 0) l.twin.T[i] = l.twin.Ts[i] = 21 - 14 * b.chill; }); g.food.relook(); g.food.relay(); },
  door(g) { g.food.place(TRAY_IN); g.food.putIn(); g.range.setDoor(0); },
  glass(g, b) { while (g.food.time < b.pulled) g.food.tick(2); },
  down(g, b) { g.food.takeOut(); g.food.place(TRAY); g.food.skin.bang = b.bang; for (let t = 0; t < b.waited; t += 2) g.food.tick(2); const lead = b.pieces.findIndex(p => p.lead); g.pick = Math.max(0, b.lumps.findIndex(l => l.pieces.some(p => p[0] === lead))); },
};
export function played(g, name, b) { if (MARKS[name]) MARKS[name](b); if (WORLD[name]) WORLD[name](g, b); }
