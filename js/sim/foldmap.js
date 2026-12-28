// foldmap.js: what one fold does to the inside of the dough, as an exact map. The dough is treated as a disc of radius FOLD_R with a depth
// s from 0 (on the bowl) to 1 (the surface). A pull turns a strip of it over like a plough and rolls the near end over on itself. Both are
// rotations along nested squares inside a slice, so they keep volume exactly and can be undone exactly: to know what is at a point now, walk
// it back through every fold to where it was when the flour landed. Threads therefore stay sharp however thin they get. The same code
// exists twice, once here for the pieces of chocolate and for counting, once in GLSL for the picture.
import { clamp, smooth } from '../core/mathx.js';

export const FOLD_R = 7.7, OPS = 40; // cm; how many folds are kept
/** One pull. (x, z) start and (dx, dz) direction in the bowl's frame; L how far the spoon has come; w half width; turn, roll: eighths of a turn, times two; soft: how far the front reaches past the spoon. */
export const newOp = (x, z, dx, dz, seed, w = 2.9) => ({ x, z, dx, dz, L: 0, w, turn: 4, roll: 0, seed, soft: 0.4 });
const wave = (u, k) => 0.42 * Math.sin(u * 0.62 + k) + 0.20 * Math.sin(u * 1.55 + k * 2.1) + 0.08 * Math.sin(u * 3.7 + k * 5.3);
const mod8 = t => t - 8 * Math.floor(t / 8);
/** Go round the nested squares: the top moves toward +a, the +a side goes down. sh = 8 is all the way round. */
function twist(a, b, sh) {
  const r = Math.max(Math.abs(a), Math.abs(b)); if (r < 1e-4) return [a, b]; let t = Math.abs(b) >= Math.abs(a) ? (b > 0 ? a / r + 1 : 5 - a / r) : (a > 0 ? 3 - b / r : 7 + b / r);
  t = mod8(t + sh * (1.28 - 0.30 * r)); return t < 2 ? [(t - 1) * r, r] : t < 4 ? [r, (3 - t) * r] : t < 6 ? [(5 - t) * r, -r] : [-r, (t - 7) * r];
}
export const cover = (o, u) => smooth(-0.9, 1.3, u) * smooth(o.L + o.soft, o.L + o.soft - 2.4, u);
const chord = x => Math.sqrt(Math.max(0, FOLD_R * FOLD_R - x * x));
// p = {x, z, s, rx: turned about the pull, rz: turned about the axis across it}. dir +1: do it, -1: undo it
function plough(o, p, dir) { const qx = p.x - o.x, qz = p.z - o.z, u = qx * o.dx + qz * o.dz, A = cover(o, u); if (A <= 0) return; let v = -qx * o.dz + qz * o.dx; const b0 = o.x * o.dx + o.z * o.dz, e0 = -o.x * o.dz + o.z * o.dx, hv = chord(u + b0), n = wave(u, o.seed), lo = Math.max(n - o.w, -hv - e0), hi = Math.min(n + o.w, hv - e0); if (hi - lo < 0.4 || v <= lo || v >= hi) return; const sh = dir * o.turn * A, q = twist((v - lo) / (hi - lo) * 2 - 1, p.s * 2 - 1, sh); v = lo + (q[0] * 0.5 + 0.5) * (hi - lo); p.x = o.x + u * o.dx - v * o.dz; p.z = o.z + u * o.dz + v * o.dx; p.s = q[1] * 0.5 + 0.5; p.rx = sh; }
function rollover(o, p, dir) { if (o.roll <= 0) return; const qx = p.x - o.x, qz = p.z - o.z, v = -qx * o.dz + qz * o.dx, g = 1 - smooth(0.5, 1, Math.abs(v - wave(o.L, o.seed)) / o.w); if (g <= 0) return; let u = qx * o.dx + qz * o.dz; const b0 = o.x * o.dx + o.z * o.dz, e0 = -o.x * o.dz + o.z * o.dx, hu = chord(v + e0), wob = 0.5 * Math.sin(v * 1.7 + o.seed) + 0.25 * Math.sin(v * 4.1 + o.seed * 3), lo = Math.max(o.L - 5 + wob, -hu - b0), hi = Math.min(o.L + 0.9 + wob * 0.4, hu - b0); if (hi - lo < 0.4 || u <= lo || u >= hi) return; const sh = dir * o.roll * g, q = twist((u - lo) / (hi - lo) * 2 - 1, p.s * 2 - 1, sh); u = lo + (q[0] * 0.5 + 0.5) * (hi - lo); p.x = o.x + u * o.dx - v * o.dz; p.z = o.z + u * o.dz + v * o.dx; p.s = q[1] * 0.5 + 0.5; p.rz = sh; }
/** Where something that was at p goes. */
export function forth(o, p) { p.rx = p.rz = 0; plough(o, p, 1); rollover(o, p, 1); return p; }
/** Where whatever is at p came from, through all the folds. */
export function back(ops, p) { for (let i = ops.length - 1; i >= 0; i--) { rollover(ops[i], p, -1); plough(ops[i], p, -1); } return p; }
export function packOps(ops, A, B, C) { ops.forEach((o, i) => { A.set([o.x, o.z, o.dx, o.dz], i * 4); B.set([o.L, o.w, o.turn, o.roll], i * 4); C.set([o.seed, o.soft, clamp(o.fresh ?? 1), 0], i * 4); }); }

export const FOLD_GLSL = `
uniform vec4 uOa[${OPS}],uOb[${OPS}],uOc[${OPS}]; uniform int uOn;
const float FR=${FOLD_R.toFixed(3)};
float fWave(float u,float k){ return 0.42*sin(u*0.62+k)+0.20*sin(u*1.55+k*2.1)+0.08*sin(u*3.7+k*5.3); }
float fChord(float x){ return sqrt(max(0.0,FR*FR-x*x)); }
vec2 fTwist(vec2 q,float sh){ float r=max(abs(q.x),abs(q.y)); if(r<1e-4) return q; float t=abs(q.y)>=abs(q.x)?(q.y>0.0?q.x/r+1.0:5.0-q.x/r):(q.x>0.0?3.0-q.y/r:7.0+q.y/r); t=mod(t+sh*(1.28-0.30*r),8.0); return t<2.0?vec2(t-1.0,1.0)*r:t<4.0?vec2(1.0,3.0-t)*r:t<6.0?vec2(5.0-t,-1.0)*r:vec2(-1.0,t-7.0)*r; }
float fCover(int i,float u){ float L=uOb[i].x+uOc[i].y; return smoothstep(-0.9,1.3,u)*(1.0-smoothstep(L-2.4,L,u)); }
vec3 foldBack(vec3 p){ // x, z, depth -> x, z, depth when the flour landed
  for(int i=uOn-1;i>=0;i--){ vec4 a=uOa[i],b=uOb[i]; vec2 d=a.zw,n=vec2(-d.y,d.x),q=p.xy-a.xy; float u=dot(q,d),v=dot(q,n); if(abs(v)>b.y+0.72||u<-0.9||u>b.x+1.6) continue; float k=uOc[i].x,b0=dot(a.xy,d),e0=dot(a.xy,n);
    if(b.w>0.0){ float g=1.0-smoothstep(0.5,1.0,abs(v-fWave(b.x,k))/b.y); if(g>0.0){ float hu=fChord(v+e0),wob=0.5*sin(v*1.7+k)+0.25*sin(v*4.1+k*3.0),lo=max(b.x-5.0+wob,-hu-b0),hi=min(b.x+0.9+wob*0.4,hu-b0); if(hi-lo>0.4&&u>lo&&u<hi){ vec2 t=fTwist(vec2((u-lo)/(hi-lo),p.z)*2.0-1.0,-b.w*g)*0.5+0.5; u=lo+t.x*(hi-lo); p.z=t.y; } } }
    float A=fCover(i,u); if(A>0.0){ float hv=fChord(u+b0),w=fWave(u,k),lo=max(w-b.y,-hv-e0),hi=min(w+b.y,hv-e0); if(hi-lo>0.4&&v>lo&&v<hi){ vec2 t=fTwist(vec2((v-lo)/(hi-lo),p.z)*2.0-1.0,-b.z*A)*0.5+0.5; v=lo+t.x*(hi-lo); p.z=t.y; } }
    p.xy=a.xy+d*u+n*v; } return p; }`;
