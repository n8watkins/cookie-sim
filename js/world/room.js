// room.js: the kitchen shell. Mostly seen out of focus and in reflections, so it is built from light more than detail.
// One long counter under one wide window. The sun is low and behind the food, always.
import { Material, Item } from '../core/renderer.js';
import { Geo, plane, roundedBox } from '../core/mesh.js';
import { m4, v3, lerp, clamp, smooth } from '../core/mathx.js';

export const COUNTER = { x0: -112, x1: 36, z0: -57, z1: 17 }; // the counter top is y = 0; the range stands at its right-hand end
export const ROOM = { x0: -170, x1: 190, y0: -92, y1: 170, z0: -58, z1: 210 };
export const WINDOW = { x: -24, y: 43, hx: 60, hy: 31, pitch: 40 };

const WALL = `
uniform vec3 uColA,uColB; uniform float uTile;
void surface(inout Surf s,in V v){
  vec2 q=abs(v.N.x)>0.5?v.P.zy:abs(v.N.y)>0.5?v.P.xz:v.P.xy; s.albedo=uColA; s.rough=0.85;
  if(uTile>0.5&&abs(v.N.y)<0.5){ // handmade tile: every one a slightly different glaze and angle
    vec2 sz=vec2(15.0,7.4); vec2 g=q/sz; g.x+=0.5*mod(floor(g.y),2.0); vec2 c=floor(g),f=(fract(g)-0.5)*sz; vec2 e=sz*0.5-abs(f); float gr=smoothstep(0.10,0.28,min(e.x,e.y)); vec3 r=h23(ivec2(c)); s.albedo=mix(vec3(0.30,0.28,0.25),mix(uColA,uColB,r.x*0.8+0.2*gn2(q*0.35)),gr); s.albedo*=0.90+0.18*r.y;
    s.rough=mix(0.9,0.13+0.10*r.z,gr); vec2 t=(r.yz-0.5)*0.05+0.03*vec2(gn2(q*0.55+c*3.1),gn2(q*0.55+c*5.7+9.0)); vec2 bev=sign(f)*(1.0-smoothstep(vec2(0.1),vec2(0.55),e))*0.45*gr; vec3 T=abs(v.N.x)>0.5?vec3(0,0,1):vec3(1,0,0); s.N=normalize(v.N+T*(t.x+bev.x)+vec3(0,1,0)*(t.y+bev.y)); s.Nd=s.N; }
  else { s.albedo*=0.96+0.08*gn2(q*0.05); }
}`;
// what is outside: a cold valley, a tree line, the last of the sun
const GLOW = `
uniform vec3 uSkyTop,uSkyLow,uGround,uSunCol; uniform float uEmitScale,uLamps; uniform vec4 uWinRect; uniform vec3 uSunDir;
void surface(inout Surf s,in V v){ s.albedo=vec3(0.02); s.rough=0.4; vec2 q=(v.P.xy-uWinRect.xy)/uWinRect.zw; float h=q.y*0.5+0.5; float ax=q.x*uWinRect.z/30.0;
  vec3 c=mix(uSkyLow,uSkyTop,smoothstep(0.22,1.05,h)); vec3 d=normalize(v.P-vec3(-10.0,14.0,40.0)); float sd=max(0.0,dot(d,uSunDir)); c+=uSunCol*(pow(sd,900.0)*26.0+pow(sd,40.0)*1.3+pow(sd,8.0)*0.35);
  float hill=0.27+0.05*gn2(vec2(ax*0.9,1.0))+0.025*gn2(vec2(ax*3.0,4.0)); vec3 snow=uGround*(0.75+0.5*smoothstep(0.0,hill,h)); c=mix(snow,c,smoothstep(hill-0.012,hill+0.03,h));
  float tr=0.27+0.15*gn2(vec2(ax*1.3+4.0,7.0))+0.07*gn2(vec2(ax*8.0,3.0))+0.03*gn2(vec2(ax*31.0,5.0)); c=mix(c*vec3(0.26,0.27,0.33),c,smoothstep(tr-0.02,tr+0.07,h+0.01));
  if(uLamps>0.0){ for(int i=0;i<5;i++){ vec2 r=h22(ivec2(i,3)); vec2 p=vec2(mix(-0.9,0.9,r.x),mix(0.18,0.30,r.y)); float e=length((vec2(q.x,h)-p)*vec2(uWinRect.z/uWinRect.w*0.5,1.0)); c+=vec3(9.0,4.6,1.7)*uLamps*smoothstep(0.014,0.004,e)*(0.5+r.y); } }
  s.emit=c*uEmitScale; }`;
const COUNTERF = `
uniform float uWet;
void surface(inout Surf s,in V v){
  vec3 p=v.P; vec2 q=p.xz; // honed soapstone: soft charcoal, chalky veins, the odd flour-catching scratch
  float w=nfbm(vec3(q*0.012,0.2)); vec2 qq=q+vec2(w,nfbm(vec3(q*0.012+3.0,0.6)))*34.0; float ve=abs(gn2(qq*0.035)+0.35*gn2(qq*0.09+4.0)); float vein=pow(1.0-smoothstep(0.0,0.060,ve),2.2)*smoothstep(-0.2,0.5,gn2(q*0.03+8.0)); float fine=pow(1.0-smoothstep(0.0,0.035,abs(gn2(qq*0.13+20.0))),3.0)*0.35;
  float cloud=0.5+0.9*nfbm(vec3(q*0.03,0.8)); vec3 c=mix(vec3(0.030,0.033,0.036),vec3(0.062,0.066,0.068),cloud); c=mix(c,vec3(0.30,0.31,0.30),sat(vein*0.55+fine*0.35)); float sp=N3(vec3(q*0.55,0.4)).g; c*=0.86+0.28*sp; s.albedo=c;
  s.rough=0.42+0.16*N3(vec3(q*0.021,0.3)).r+0.10*(sp-0.5)-0.02*vein; float a0=N3(vec3(q*0.35,0.9)).g; s.N=normalize(v.N+0.010*vec3(N3(vec3(q*0.35+vec2(0.02,0),0.9)).g-a0,0.0,N3(vec3(q*0.35+vec2(0,0.02),0.9)).g-a0)*6.0); s.Nd=v.N; s.spec=0.5; }`;

/** The day, from mid-afternoon (0) to blue dusk (1). Everything about the light comes from here. */
export const DAY = [
  // t, sun direction, sun colour, sky top, sky low, snow outside, exposure, tint, lamps in the valley
  { t: 0.00, sun: [-0.40, 0.46, -0.79], col: [7.0, 6.0, 4.8], top: [1.5, 2.4, 4.3], low: [3.6, 3.7, 3.6], gnd: [2.0, 2.2, 2.6], ex: 0.92, tint: [1, 1, 1], lamps: 0 },
  { t: 0.35, sun: [-0.52, 0.34, -0.78], col: [7.2, 5.1, 3.0], top: [1.2, 1.8, 3.2], low: [4.4, 3.3, 2.1], gnd: [1.9, 1.7, 1.8], ex: 1.0, tint: [1.02, 1, 0.97], lamps: 0 },
  { t: 0.62, sun: [-0.62, 0.22, -0.75], col: [6.2, 3.0, 1.15], top: [0.75, 0.95, 2.0], low: [4.2, 2.1, 1.0], gnd: [1.3, 0.95, 1.1], ex: 1.12, tint: [1.03, 1, 0.98], lamps: 0.15 },
  { t: 0.82, sun: [-0.68, 0.13, -0.72], col: [2.0, 0.8, 0.34], top: [0.36, 0.44, 1.10], low: [2.0, 0.92, 0.75], gnd: [0.55, 0.50, 0.80], ex: 1.45, tint: [1.0, 1, 1.03], lamps: 0.6 },
  { t: 1.00, sun: [-0.72, 0.09, -0.69], col: [0, 0, 0], top: [0.16, 0.24, 0.66], low: [0.62, 0.52, 0.86], gnd: [0.24, 0.29, 0.58], ex: 1.9, tint: [0.98, 1, 1.05], lamps: 1 },
];
export function dayAt(t) {
  t = clamp(t, 0, 1); let i = 0; while (i < DAY.length - 2 && t > DAY[i + 1].t) i++; const a = DAY[i], b = DAY[i + 1], k = smooth(a.t, b.t, t) * 0.35 + 0.65 * clamp((t - a.t) / (b.t - a.t), 0, 1); const mix = (p, q) => p.map((x, n) => lerp(x, q[n], k));
  return { t, sun: v3.norm(mix(a.sun, b.sun)), col: mix(a.col, b.col), top: mix(a.top, b.top), low: mix(a.low, b.low), gnd: mix(a.gnd, b.gnd), ex: lerp(a.ex, b.ex, k), tint: mix(a.tint, b.tint), lamps: lerp(a.lamps, b.lamps, k) };
}

export function buildRoom(r) {
  const mats = {
    wall: new Material('wall', WALL, { uniforms: { uColA: [0.50, 0.46, 0.40], uColB: [0.62, 0.58, 0.50], uTile: 0 }, noShadow: true, twoSided: true }),
    tile: new Material('tile', WALL, { uniforms: { uColA: [0.10, 0.20, 0.175], uColB: [0.17, 0.30, 0.255], uTile: 1 }, noShadow: true, twoSided: true }),
    glow: new Material('windowlight', GLOW, { uniforms: { uEmitScale: 1, uSkyTop: [2.2, 3.0, 4.4], uSkyLow: [5.0, 4.4, 3.6], uGround: [1.7, 2.0, 2.5], uSunCol: [4, 3, 2], uSunDir: [0, 0.4, -0.9], uLamps: 0, uWinRect: [0, 0, 1, 1] }, noShadow: true, twoSided: true }),
    counter: new Material('counter', COUNTERF, { uniforms: { uWet: 0 } }),
    frame: new Material('paint', `uniform vec3 uColA; void surface(inout Surf s,in V v){ s.albedo=uColA*(0.94+0.1*gn2(v.P.xy*0.4+v.P.z)); s.rough=0.42; }`, { uniforms: { uColA: [0.62, 0.59, 0.53] } }),
  };
  const { x0: X0, x1: X1, y0: Y0, y1: Y1, z0: Z0, z1: Z1 } = ROOM, W = WINDOW; const cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2, cz = (Z0 + Z1) / 2;
  const g = new Geo(); g.add(plane([X1, cy, cz], [0, 0, (Z1 - Z0) / 2], [0, (Y1 - Y0) / 2, 0], [-1, 0, 0])); g.add(plane([X0, cy, cz], [0, 0, (Z1 - Z0) / 2], [0, (Y1 - Y0) / 2, 0], [1, 0, 0])); g.add(plane([cx, cy, Z1], [(X1 - X0) / 2, 0, 0], [0, (Y1 - Y0) / 2, 0], [0, 0, -1])); g.add(plane([cx, Y1, cz], [(X1 - X0) / 2, 0, 0], [0, 0, (Z1 - Z0) / 2], [0, -1, 0])); g.add(plane([cx, Y0, cz], [(X1 - X0) / 2, 0, 0], [0, 0, (Z1 - Z0) / 2], [0, 1, 0]));
  // back wall around the window
  const b = new Geo(), rect = (x0, x1, y0, y1) => b.add(plane([(x0 + x1) / 2, (y0 + y1) / 2, Z0], [(x1 - x0) / 2, 0, 0], [0, (y1 - y0) / 2, 0], [0, 0, 1]));
  rect(X0, W.x - W.hx, Y0, Y1); rect(W.x + W.hx, X1, Y0, Y1); rect(W.x - W.hx, W.x + W.hx, Y0, W.y - W.hy); rect(W.x - W.hx, W.x + W.hx, W.y + W.hy, Y1);
  const items = {}; items.walls = r.add(new Item(g.build(), mats.wall, { name: 'walls' })); items.back = r.add(new Item(b.build(), mats.tile, { name: 'back' }));
  mats.glow.uniforms.uWinRect = [W.x, W.y, W.hx, W.hy]; items.window = r.add(new Item(plane([W.x, W.y, Z0 - 15], [W.hx + 14, 0, 0], [0, W.hy + 14, 0], [0, 0, 1]).build(), mats.glow, { name: 'window', shadow: false }));
  const fr = new Geo(), bar = (x, y, sx, sy, d = 5) => fr.add(roundedBox([sx, sy, d], 0.45, 2), m4.trs([x, y, Z0 - 2])); for (let i = -1; i <= 1; i += 2) bar(W.x + i * W.pitch / 2, W.y, 3.0, W.hy * 2); bar(W.x, W.y + W.hy * 0.22, W.hx * 2, 2.1, 4); bar(W.x, W.y - W.hy, W.hx * 2 + 6, 5); bar(W.x, W.y + W.hy, W.hx * 2 + 6, 5); bar(W.x - W.hx, W.y, 5, W.hy * 2); bar(W.x + W.hx, W.y, 5, W.hy * 2);
  fr.add(roundedBox([W.hx * 2 + 16, 2.2, 13], 0.6, 2), m4.trs([W.x, W.y - W.hy - 2.4, Z0 + 4.5])); items.frame = r.add(new Item(fr.build(), mats.frame, { name: 'frame', shadow: false }));
  const C = COUNTER; items.counter = r.add(new Item(roundedBox([C.x1 - C.x0, 4, C.z1 - C.z0], 0.35, 3).build(), mats.counter, { model: m4.trs([(C.x0 + C.x1) / 2, -2, (C.z0 + C.z1) / 2]), name: 'counter' }));
  r.window = { center: [W.x, W.y, Z0], halfW: W.hx, halfH: W.hy, axis: 1, pitch: W.pitch, enabled: true }; r.env.min = [X0, Y0, Z0]; r.env.max = [X1, Y1, Z1];
  const room = { mats, items, win: W, day: dayAt(0),
    /** Move the sun. Returns the day record so the caller can blend exposure. */
    setDay(t, opts = {}) { const d = room.day = dayAt(t), L = r.lights[0], u = mats.glow.uniforms; L.spot = false; L.pos = d.sun; L.color = d.col; L.radius = 0.018 + 0.05 * smooth(0.6, 1, t); if (opts.center) L.center = opts.center; if (opts.extent) L.extent = opts.extent; u.uSkyTop = d.top; u.uSkyLow = d.low; u.uGround = d.gnd; u.uSunDir = d.sun; u.uSunCol = v3.mul(d.col, 0.4); u.uLamps = d.lamps; return d; } };
  return room;
}
