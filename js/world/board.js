// board.js: an old board with the chocolate on it. The slab scene cuts here; the fold sweeps what is left into the bowl.
import { Material, Item } from '../core/renderer.js';
import { roundedBox } from '../core/mesh.js';
import { m4, quat, rng } from '../core/mathx.js';
import { WOOD, ShardSet } from './stuff.js';
import { BOARD } from './layout.js';

export const BOARD_SIZE = [25, 2.3, 19], BOARD_TOP = 2.3;
export class Board {
  constructor(g) {
    this.g = g; this.mat = new Material('board', WOOD, { uniforms: { uWoodA: [0.36, 0.215, 0.115], uWoodB: [0.17, 0.082, 0.040], uUse: 1 } }); this.item = g.r.add(new Item(roundedBox(BOARD_SIZE, 0.55, 4).build(), this.mat, { name: 'board', bound: [BOARD[0], 1, BOARD[2], 18] })); this.pieces = new ShardSet(g.r, 140, 'boardpieces'); this.pieces.item.bound = [BOARD[0], 3, BOARD[2], 18]; this.yaw = 0; this.turn(0);
  }
  /** Turn the board (and what is on it) on the counter. */
  turn(yaw) { this.yaw = yaw; this.model = m4.trs([BOARD[0], 0, BOARD[2]], quat.axis([0, 1, 0], yaw)); this.item.model = m4.mul(this.model, m4.trs([0, BOARD_SIZE[1] / 2, 0])); this.pieces.item.model = this.model; }
  /** Lay the pieces of a finished batch out on the board, the way a person leaves them. Piece i of batch.pieces is shard i. */
  lay(batch) { const P = this.pieces, R = rng(batch.seed ^ 0xb0a4d); P.fill(batch.pieces); batch.pieces.forEach((p, i) => { const a = i * 2.39996 + R() * 0.8, r = p.lead ? 0 : 0.9 + 0.62 * Math.sqrt(i + R()), y = BOARD_TOP + p.thick / 2 + (p.lead ? 0 : Math.max(0, 0.9 - r * 0.16) * R()); P.set(i, p.lead ? [-7.6, y, 5.2] : [1.2 + Math.cos(a) * r * 1.25, y, -0.5 + Math.sin(a) * r], quat.mul(quat.axis([0, 1, 0], R() * 6.283), quat.axis([1, 0, R() - 0.5], (R() - 0.5) * (p.lead ? 0 : 0.5)))); }); P.upload(); }
  /** Where piece i is in the world: {p, q, s} */
  where(i) { const e = this.pieces.get(i); return { p: m4.point(this.model, e.p), q: quat.mul(quat.axis([0, 1, 0], this.yaw), e.q), s: e.s }; }
  /** Somebody took it. */
  take(i) { this.pieces.hide(i); this.pieces.upload(); }
  clear() { this.pieces.xf.fill(0); this.pieces.upload(); }
}
