// room.js: the kitchen shell. Mostly seen out of focus and in reflections, so it is built from light more than detail.
import { Material, Item } from '../core/renderer.js';
import { Geo, plane, roundedBox, box } from '../core/mesh.js';
import { m4 } from '../core/mathx.js';

export const COUNTER = { w: 190, d: 74 }; // the counter top is y = 0

const WALL = `
uniform vec3 uColA,uColB; uniform float uTile;
void surface(inout Surf s,in V v){
  vec2 q=abs(v.N.x)>0.5?v.P.zy:abs(v.N.y)>0.5?v.P.xz:v.P.xy; s.albedo=uColA; s.rough=0.85;
  if(uTile>0.5&&abs(v.N.y)<0.5){ // handmade tile: every one a slightly different glaze and angle
    vec2 sz=vec2(15.0,7.4); vec2 g=q/sz; g.x+=0.5*mod(floor(g.y),2.0); vec2 c=floor(g),f=(fract(g)-0.5)*sz; vec2 e=sz*0.5-abs(f); float gr=smoothstep(0.10,0.28,min(e.x,e.y)); vec3 r=h23(ivec2(c)); s.albedo=mix(vec3(0.30,0.28,0.25),mix(uColA,uColB,r.x*0.8+0.2*gn2(q*0.35)),gr); s.albedo*=0.90+0.18*r.y;
    s.rough=mix(0.9,0.13+0.10*r.z,gr); vec2 t=(r.yz-0.5)*0.05+0.03*vec2(gn2(q*0.55+c*3.1),gn2(q*0.55+c*5.7+9.0)); vec2 bev=sign(f)*(1.0-smoothstep(vec2(0.1),vec2(0.55),e))*0.45*gr; vec3 T=abs(v.N.x)>0.5?vec3(0,0,1):vec3(1,0,0); s.N=normalize(v.N+T*(t.x+bev.x)+vec3(0,1,0)*(t.y+bev.y)); s.Nd=s.N; }
  else { s.albedo*=0.96+0.08*gn2(q*0.05); }
}`;
const GLOW = `
uniform vec3 uSkyTop,uSkyLow,uGround; uniform float uSnow,uEmitScale,uPane; uniform vec4 uWinRect;
void surface(inout Surf s,in V v){ s.albedo=vec3(0.02); s.rough=0.4; vec2 q=(v.P.zy-uWinRect.xy)/uWinRect.zw; if(abs(v.N.x)<0.5) q=(v.P.xy-uWinRect.xy)/uWinRect.zw;
  float h=q.y*0.5+0.5; vec3 c=mix(uSkyLow,uSkyTop,smoothstep(0.30,1.0,h)); float hill=0.30+0.06*gn2(vec2(q.x*2.1,1.0))+0.035*gn2(vec2(q.x*7.0,4.0)); c=mix(uGround,c,smoothstep(hill-0.015,hill+0.03,h));
  float tr=0.30+0.20*gn2(vec2(q.x*3.0+4.0,7.0))+0.09*gn2(vec2(q.x*17.0,3.0)); c=mix(c*vec3(0.34,0.37,0.44),c,smoothstep(tr-0.02,tr+0.05,h+0.02)); 
  s.emit=c*uEmitScale; }`;
const COUNTERF = `
uniform float uWet;
void surface(inout Surf s,in V v){
  vec3 p=v.P; vec2 q=p.xz; // honed soapstone: soft charcoal, chalky veins, the odd flour-catching scratch
  float w=nfbm(vec3(q*0.012,0.2)); vec2 qq=q+vec2(w,nfbm(vec3(q*0.012+3.0,0.6)))*34.0; float ve=abs(gn2(qq*0.035)+0.35*gn2(qq*0.09+4.0)); float vein=pow(1.0-smoothstep(0.0,0.060,ve),2.2)*smoothstep(-0.2,0.5,gn2(q*0.03+8.0)); float fine=pow(1.0-smoothstep(0.0,0.035,abs(gn2(qq*0.13+20.0))),3.0)*0.35;
  float cloud=0.5+0.9*nfbm(vec3(q*0.03,0.8)); vec3 c=mix(vec3(0.030,0.033,0.036),vec3(0.062,0.066,0.068),cloud); c=mix(c,vec3(0.30,0.31,0.30),sat(vein*0.55+fine*0.35)); float sp=N3(vec3(q*0.55,0.4)).g; c*=0.86+0.28*sp; s.albedo=c;
  s.rough=0.42+0.16*N3(vec3(q*0.021,0.3)).r+0.10*(sp-0.5)-0.02*vein; float a0=N3(vec3(q*0.35,0.9)).g; s.N=normalize(v.N+0.010*vec3(N3(vec3(q*0.35+vec2(0.02,0),0.9)).g-a0,0.0,N3(vec3(q*0.35+vec2(0,0.02),0.9)).g-a0)*6.0); s.Nd=v.N; s.spec=0.5; }`;

export function buildRoom(r) {
  const mats = {
    wall: new Material('wall', WALL, { uniforms: { uColA: [0.52, 0.47, 0.40], uColB: [0.62, 0.58, 0.50], uTile: 0 }, noShadow: true, twoSided: true }),
    tile: new Material('tile', WALL, { uniforms: { uColA: [0.10, 0.20, 0.175], uColB: [0.17, 0.30, 0.255], uTile: 1 }, noShadow: true, twoSided: true }),
    glow: new Material('windowlight', GLOW, { uniforms: { uEmitScale: 1, uSkyTop: [2.2, 3.0, 4.4], uSkyLow: [5.0, 4.4, 3.6], uGround: [1.7, 2.0, 2.5], uSnow: 1, uPane: 1, uWinRect: [0, 62, 34, 42] }, noShadow: true, twoSided: true }),
    counter: new Material('counter', COUNTERF, { uniforms: { uWet: 0 } }),
    frame: new Material('paint', `uniform vec3 uColA; void surface(inout Surf s,in V v){ s.albedo=uColA*(0.94+0.1*gn2(v.P.xy*0.4+v.P.z)); s.rough=0.42; }`, { uniforms: { uColA: [0.60, 0.57, 0.51] } }),
  };
  const X0 = -120, X1 = 190, Z0 = -58, Z1 = 210, Y0 = -92, Y1 = 170;
  const g = new Geo(); // side walls, ceiling, floor
  g.add(plane([X1, (Y0 + Y1) / 2, (Z0 + Z1) / 2], [0, 0, (Z1 - Z0) / 2], [0, (Y1 - Y0) / 2, 0], [-1, 0, 0])); g.add(plane([(X0 + X1) / 2, (Y0 + Y1) / 2, Z1], [(X1 - X0) / 2, 0, 0], [0, (Y1 - Y0) / 2, 0], [0, 0, -1])); g.add(plane([(X0 + X1) / 2, Y1, (Z0 + Z1) / 2], [(X1 - X0) / 2, 0, 0], [0, 0, (Z1 - Z0) / 2], [0, -1, 0])); g.add(plane([(X0 + X1) / 2, Y0, (Z0 + Z1) / 2], [(X1 - X0) / 2, 0, 0], [0, 0, (Z1 - Z0) / 2], [0, 1, 0]));
  // left wall around the window
  const W = { z: 6, y: 62, hz: 40, hy: 44 }; const wx = X0;
  const wallRect = (z0, z1, y0, y1) => g.add(plane([wx, (y0 + y1) / 2, (z0 + z1) / 2], [0, 0, (z1 - z0) / 2], [0, (y1 - y0) / 2, 0], [1, 0, 0]));
  wallRect(Z0, W.z - W.hz, Y0, Y1); wallRect(W.z + W.hz, Z1, Y0, Y1); wallRect(W.z - W.hz, W.z + W.hz, Y0, W.y - W.hy); wallRect(W.z - W.hz, W.z + W.hz, W.y + W.hy, Y1);
  const items = {};
  items.walls = r.add(new Item(g.build(), mats.wall));
  items.back = r.add(new Item(plane([(X0 + X1) / 2, (Y0 + Y1) / 2, Z0], [(X1 - X0) / 2, 0, 0], [0, (Y1 - Y0) / 2, 0], [0, 0, 1]).build(), mats.tile));
  mats.glow.uniforms.uWinRect = [W.z, W.y, W.hz, W.hy];
  items.window = r.add(new Item(plane([wx - 14, W.y, W.z], [0, 0, W.hz + 12], [0, W.hy + 12, 0], [1, 0, 0]).build(), mats.glow));
  const fr = new Geo(); const bar = (cy, cz, sy, sz) => fr.add(roundedBox([5, sy, sz], 0.5, 2), m4.trs([wx - 2, cy, cz])); bar(W.y, W.z, W.hy * 2, 3.0); bar(W.y + W.hy * 0.15, W.z, 2.6, W.hz * 2); bar(W.y - W.hy, W.z, 5, W.hz * 2 + 6); bar(W.y + W.hy, W.z, 5, W.hz * 2 + 6); bar(W.y, W.z - W.hz, W.hy * 2, 5); bar(W.y, W.z + W.hz, W.hy * 2, 5); fr.add(roundedBox([18, 2.4, W.hz * 2 + 16], 0.6, 2), m4.trs([wx + 5, W.y - W.hy - 3, W.z]));
  items.frame = r.add(new Item(fr.build(), mats.frame));
  items.counter = r.add(new Item(roundedBox([COUNTER.w, 4, COUNTER.d], 0.35, 3).build(), mats.counter, { model: m4.trs([0, -2, -20]) }));
  r.window = { center: [wx, W.y, W.z], halfW: W.hz, halfH: W.hy, axis: 0, enabled: true };
  r.env.min = [X0, Y0, Z0]; r.env.max = [X1, Y1, Z1];
  return { mats, items, win: W };
}
