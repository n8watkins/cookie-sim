// props.js: the things that live on the counter. Turned, lofted and folded here; no model files.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile, roundedBox, gridXZ } from '../core/mesh.js';
import { m4, v3, rng } from '../core/mathx.js';

/** Points of a rounded rectangle, counter-clockwise seen from above, with outward normals. */
export function roundRect(w, d, r, seg = 8) {
  const out = []; const hx = w / 2 - r, hz = d / 2 - r; const cs = [[hx, hz, 0], [-hx, hz, 1], [-hx, -hz, 2], [hx, -hz, 3]];
  for (const [cx, cz, q] of cs) for (let k = 0; k <= seg; k++) { const a = (q + k / seg) * Math.PI / 2; const c = Math.cos(a), s = Math.sin(a); out.push([cx + c * r, cz + s * r, c, s]); } return out;
}
/** Sweep a profile [[outward offset, y], ...] round a rounded rectangle. */
export function loftRect(profile, w, d, r, seg = 8) {
  const g = new Geo(), R = roundRect(w, d, r, seg), n = R.length, P = profile, N = P.length; const nr = P.map((_, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(N - 1, i + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
  for (let i = 0; i < N; i++) for (let k = 0; k <= n; k++) { const [x, z, nx, nz] = R[k % n]; g.vert([x + nx * P[i][0], P[i][1], z + nz * P[i][0]], v3.norm([nx * nr[i][0], nr[i][1], nz * nr[i][0]]), [k / n, i / (N - 1)]); }
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < n; k++) { const a = i * (n + 1) + k, b = a + 1, c = a + n + 2, e = a + n + 1; g.quad(a, e, c, b); } return g;
}
export function fillRect(w, d, r, y, up = 1, seg = 8) { const g = new Geo(), R = roundRect(w, d, r, seg); const c = g.vert([0, y, 0], [0, up, 0], [0.5, 0.5]); const b = R.map(([x, z]) => g.vert([x, y, z], [0, up, 0], [x / w + 0.5, z / d + 0.5])); for (let i = 0; i < b.length; i++) up > 0 ? g.tri(c, b[(i + 1) % b.length], b[i]) : g.tri(c, b[i], b[(i + 1) % b.length]); return g; }

// ------------------------------------------------------------------ surfaces
export const STEEL_DARK = `
void surface(inout Surf s,in V v){ // a sheet pan that has seen a thousand trays: blued steel under baked-on oil
  vec3 p=v.O; float a=nfbm(vec3(p.xz*0.035,p.y*0.1+0.3)),b=N3(vec3(p.xz*0.12,0.7)).r,c=N3(vec3(p.xz*0.9,p.y*0.6)).g; float oil=smoothstep(-0.10,0.30,a+0.35*(b-0.5)); float edge=smoothstep(0.2,1.6,p.y);
  s.albedo=mix(vec3(0.21,0.20,0.20),vec3(0.055,0.036,0.026),oil); s.albedo*=0.75+0.5*c; s.metal=mix(0.85,0.25,oil); s.rough=mix(0.36,0.30,oil)+0.22*(c-0.3)+0.08*(b-0.5); s.spec=0.55;
  float sc=0.0; for(int i=0;i<3;i++){ float an=float(i)*2.1+0.4; vec2 q=mat2(cos(an),-sin(an),sin(an),cos(an))*p.xz; float l=abs(gn2(vec2(q.x*0.06+float(i)*9.0,q.y*2.6))); sc=max(sc,smoothstep(0.018,0.0,l)*smoothstep(0.15,0.5,gn2(q*0.11+float(i)*4.0))); } s.albedo=mix(s.albedo,vec3(0.42,0.40,0.38),sc*0.45*(1.0-edge)); s.metal=mix(s.metal,0.95,sc*0.5); s.coat=oil*0.35; s.coatRough=0.22; }`;
// Baking parchment. uDough: the tray height map, so grease can creep out from under each cookie
export const PARCHMENT = `
uniform sampler2D uDough,uMarks; uniform float uMarksOn; uniform vec4 uHover; uniform vec4 uDoughR; uniform float uGrease; uniform vec3 uPaper;
float creased(vec2 p){ float a=0.0; vec2 q=p; a+=abs(gn2(q*0.085+1.7))*1.0; a+=abs(gn2(vec2(q.x*0.21+q.y*0.10,q.y*0.19-q.x*0.06)+5.0))*0.42; a+=abs(gn2(q*0.55+11.0))*0.13; return a; }
void surface(inout Surf s,in V v){
  vec2 p=v.O.xz; float e=0.10; float h=creased(p); vec2 g=vec2(creased(p+vec2(e,0))-h,creased(p+vec2(0,e))-h)/e; vec4 f0=N3(vec3(p*0.65,0.3)),f1=N3(vec3(p*2.2,0.6)); vec2 fb=vec2(N3(vec3(p*vec2(0.5,2.2),0.4)).r,N3(vec3(p*vec2(2.4,0.45),0.9)).r)-0.5;
  s.N=normalize(v.N+vec3(-g.x,0.0,-g.y)*0.34+vec3(fb.x,0.0,fb.y)*0.09); s.Nd=normalize(mix(v.N,s.N,0.7));
  s.albedo=uPaper*(0.90+0.10*f0.r+0.10*(f1.r-0.5)+0.09*(fb.x+fb.y)); s.rough=0.55+0.15*(f0.g-0.5); s.spec=0.5; s.thin=0.25; s.thinCol=uPaper; s.sss=vec3(0.25,0.2,0.15);
  if(uMarksOn>0.0){ vec2 mu=p/vec2(40.0,30.0)+0.5,me=vec2(0.16,0.0); vec4 m=textureLod(uMarks,mu,0.0); vec2 mg=vec2(textureLod(uMarks,mu+me.xy/vec2(40.0,30.0),0.0).g-textureLod(uMarks,mu-me.xy/vec2(40.0,30.0),0.0).g,textureLod(uMarks,mu+me.yx/vec2(40.0,30.0),0.0).g-textureLod(uMarks,mu-me.yx/vec2(40.0,30.0),0.0).g)/(2.0*me.x);
    s.N=normalize(s.N-vec3(mg.x,0.0,mg.y)*1.2); s.ao*=1.0-0.75*m.b; s.albedo*=1.0-0.45*m.b; if(uGrease<=0.0){ float k=m.r; s.albedo*=mix(vec3(1.0),vec3(0.62,0.54,0.42),k); s.rough=mix(s.rough,0.36,k); s.thin*=1.0+k; } } // what the lumps have done to it: grease, dents, the dark line where they stand
  if(uHover.w>0.0){ float d=length(p-uHover.xy),q=uHover.w+0.55*uHover.z,o=min(0.9,0.95*uHover.z*uHover.z*q/pow(q*q+d*d,1.5)); s.ao*=1.0-o; s.albedo*=1.0-0.80*o; } // something held over it takes its share of the sky
  if(uGrease>0.0){ vec2 u=(p-uDoughR.xy)/uDoughR.zw+0.5; float k=0.0,kn=0.0; for(int i=0;i<10;i++){ float a=float(i)*2.4,r=0.12+0.075*float(i); r*=1.0+0.6*gn2(p*1.4+float(i)); vec4 d=textureLod(uDough,u+vec2(cos(a),sin(a))*r/uDoughR.zw,0.0); k+=step(0.03,d.x)*(1.0-0.07*float(i)); kn+=1.0; } k=smoothstep(0.10,0.62,k/kn)*uGrease; if(uMarksOn>0.0) k=max(k,textureLod(uMarks,p/vec2(40.0,30.0)+0.5,0.0).r); s.albedo*=mix(vec3(1.0),vec3(0.62,0.54,0.42),k); s.rough=mix(s.rough,0.36,k); s.thin*=1.0+k; }
}`;
export const PARCH_VERT = `
#include <noise>
uniform vec4 uSheet; // half w, half d, curl, seed
uniform sampler2D uMarks; uniform float uMarksOn;
float lift0(vec2 p){ vec2 q=abs(p/uSheet.xy); float e=max(0.0,max(q.x,q.y)-0.86)/0.14; float n=gn2(p*0.075+uSheet.w)*1.1+gn2(p*0.19+uSheet.w*3.0)*0.5; float corner=smoothstep(1.55,2.0,q.x+q.y); return 0.030*gn2(p*0.16+7.0)*smoothstep(0.2,0.9,max(q.x,q.y))+e*e*uSheet.z*max(0.0,0.30+n)+corner*corner*uSheet.z*1.3; }
float lift(vec2 p){ return max(-0.035,lift0(p)+(uMarksOn>0.0?textureLod(uMarks,p/vec2(40.0,30.0)+0.5,0.0).g:0.0)); } // the pan is 0.055 below: paper never dips through steel
void vertex(inout vec3 p,inout vec3 n){ float h=lift(p.xz); vec2 e=vec2(0.4,0.0); n=normalize(vec3(h-lift(p.xz+e.xy),0.4,h-lift(p.xz+e.yx))); p.y+=h; }`;

/** The baking tray with its parchment. Move it by setting group.model. */
export function buildTray(r) {
  const steel = new Material('sheetpan', STEEL_DARK, {}); const paper = new Material('parchment', PARCHMENT, { vert: PARCH_VERT, twoSided: true, uniforms: { uGrease: 0, uPaper: [0.47, 0.36, 0.245], uDoughR: [0, 0, 36, 27], uMarksOn: 0, uHover: [0, 0, 0, 0], uSheet: [19.1, 14.6, 0.5, 1.3] } });
  const g = loftRect([[-0.2, 0.0], [0.15, 0.02], [0.5, 0.16], [0.80, 0.50], [1.02, 1.05], [1.18, 1.62], [1.30, 1.92], [1.48, 2.05], [1.70, 2.02], [1.84, 1.86], [1.84, 1.66], [1.70, 1.52], [1.50, 1.50], [1.36, 1.10], [1.14, 0.45], [0.80, 0.02], [0.3, -0.12], [-0.2, -0.14]], 38.4, 29.4, 2.0, 7); g.add(fillRect(38.0, 29.0, 1.8, 0.0, 1, 7)); g.add(fillRect(38.0, 29.0, 1.8, -0.14, -1, 7));
  const pan = r.add(new Item(g.build(), steel, { name: 'pan' })); const sheet = r.add(new Item(gridXZ(38.2, 29.2, 56, 44).build(), paper, { name: 'parchment', shadow: true }));
  const G = { items: [pan, sheet], pan, sheet, steel, paper, floor: 0.10, setModel(m) { pan.model = m; sheet.model = m4.mul(m, m4.trs([0, 0.055, 0])); }, visible(on) { pan.visible = sheet.visible = on; } }; G.setModel(m4.trs([0, 0.16, 0])); return G;
}
