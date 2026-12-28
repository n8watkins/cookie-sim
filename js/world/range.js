// range.js: an old enamel range. One knob, one flame, and the oven under it. Everything here is turned, bent or folded.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile, roundedBox, tube, plane } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, TAU, kelvin } from '../core/mathx.js';
import { loftRect, fillRect, roundRect } from './props.js';
import { RANGE, RING, REST, KNOB, OVEN, PAN_Y } from './layout.js';

export const ENAMEL = `
uniform vec3 uCol; uniform float uSpeck,uWear;
void surface(inout Surf s,in V v){ // vitreous enamel: glass on iron. Slight orange peel, a few pinholes, iron at the worn edges
  vec3 p=v.O; vec4 a=N3(p*0.055+0.2),b=N3(p*0.21+0.6); float sp=smoothstep(0.10,0.045,N3(p*0.42+0.3).b)*uSpeck; s.albedo=mix(uCol*(0.94+0.12*a.r),vec3(0.62,0.60,0.55),sp); float wipe=N3(vec3(p.x*0.012+0.02*p.z,p.y*0.03,p.z*0.075)+0.3).r; s.rough=0.105+0.030*wipe+0.012*(b.r-0.5); s.spec=0.55;
  vec2 e=vec2(0.12,0.0); vec3 g=vec3(N3((p+e.xyy)*0.12).r-N3((p-e.xyy)*0.12).r,N3((p+e.yxy)*0.12).r-N3((p-e.yxy)*0.12).r,N3((p+e.yyx)*0.12).r-N3((p-e.yyx)*0.12).r); s.N=normalize(v.N-g*0.035); s.Nd=v.N;
  float w=smoothstep(0.80,0.96,uWear*v.aux.x+0.35*(b.g-0.5)+0.2*(a.r-0.5)); s.albedo=mix(s.albedo,vec3(0.045,0.035,0.030),w); s.rough=mix(s.rough,0.62,w); s.metal=w*0.6;
  float side=step(v.N.x,-0.5)*step(v.P.x,37.6)*step(v.P.y,-1.0); s.spec*=1.0-side; s.rough=mix(s.rough,1.0,side); s.ao*=1.0-0.8*side; }`; // the flank under the counter's end faces cupboards nobody built: without this it mirrors the window
export const IRON = `void surface(inout Surf s,in V v){ vec3 p=v.O; float a=N3(p*0.5).g,b=N3(p*1.7).r; float wear=N3(p*0.07+0.4).r; s.albedo=vec3(0.020,0.0185,0.018)*(0.8+0.5*a); s.rough=0.50+0.12*(b-0.5)-0.10*wear; s.metal=0.30; vec2 e=vec2(0.03,0.0); vec3 g=vec3(N3((p+e.xyy)*1.1).g-N3((p-e.xyy)*1.1).g,N3((p+e.yxy)*1.1).g-N3((p-e.yxy)*1.1).g,N3((p+e.yyx)*1.1).g-N3((p-e.yyx)*1.1).g); s.N=normalize(v.N-g*0.30); s.Nd=v.N; }`;
export const BRASS = `uniform vec3 uTone; void surface(inout Surf s,in V v){ vec3 p=v.O; vec4 a=N3(p*0.16+0.4),b=N3(p*0.9); float t=smoothstep(0.35,0.75,a.r+0.4*(b.g-0.5)); s.albedo=mix(uTone,uTone*vec3(0.42,0.34,0.30),t*0.7); s.metal=1.0; s.rough=0.24+0.22*t+0.12*(b.r-0.5); s.Nd=v.N; }`;
const CAVITY = `
uniform float uHeat;
void surface(inout Surf s,in V v){ vec3 p=v.P; vec4 a=N3(p*0.05),b=N3(p*0.33+0.4); float sp=smoothstep(0.16,0.07,N3(p*0.30+0.1).b); s.albedo=mix(vec3(0.030,0.034,0.042),vec3(0.34,0.34,0.36),sp*0.8); float burnt=smoothstep(0.45,0.75,a.r+0.35*(b.r-0.5)); s.albedo=mix(s.albedo,vec3(0.020,0.012,0.008),burnt*0.75); s.rough=0.28+0.35*burnt+0.15*(b.g-0.5); s.N=normalize(v.N+(vec3(b.r,b.g,a.g)-0.5)*0.10); s.Nd=v.N; }`;
// the element: a wide ribbed panel low on the back wall. It exists so that anything wet has something to be a mirror of.
const ELEMENT = `
uniform float uHeat,uEmitScale; uniform vec4 uElem;
void surface(inout Surf s,in V v){ vec2 q=(v.P.xy-uElem.xy)/uElem.zw; float rib=0.5+0.5*cos(v.P.x*3.1); float e=smoothstep(1.0,0.86,abs(q.x))*smoothstep(1.0,0.70,abs(q.y)); float br=1.0+0.03*sin(F_jit.w*0.7)+0.05*(N3(vec3(v.P.x*0.03,F_jit.w*0.05,0.2)).r-0.5); s.albedo=vec3(0.05); s.rough=0.5; vec3 c=mix(vec3(1.0,0.20,0.03),vec3(1.0,0.38,0.095),uHeat); s.emit=c*uHeat*uHeat*(3.2+8.6*rib*rib)*e*br*uEmitScale; s.N=v.N; }`;
const WIRE = `void surface(inout Surf s,in V v){ float a=N3(v.O*0.3).r; s.albedo=vec3(0.42,0.40,0.38)*(0.7+0.5*a); s.metal=0.9; s.rough=0.32+0.25*a; }`;
const GLASS = `
uniform float uFog; uniform sampler2D uRefr;
void surface(inout Surf s,in V v){ // old oven glass: a little grease, a lot of reflection at the edges
  vec3 V=normalize(F_cam.xyz-v.P); float nv=abs(dot(v.N,V)); float f=0.045+0.955*pow(1.0-nv,5.0); vec2 q=v.O.xy; float sm=smoothstep(0.50,0.80,N3(vec3(q*0.045,0.3)).r+0.25*(N3(vec3(q*vec2(0.10,0.9),0.6)).g-0.5)); float fog=uFog*smoothstep(0.15,0.85,0.55+0.5*N3(vec3(q*0.03,0.8)).r-0.25*length(q*vec2(0.03,0.05)));
  vec3 R=reflect(-V,v.N); s.albedo=vec3(0.0); s.spec=0.0; s.rough=1.0; vec3 c=envSpec(v.P,R,0.05+0.4*sm)*f*(0.7+0.8*sm); s.emit=c+vec3(0.55,0.52,0.50)*fog*shIrr(v.N)+vec3(0.8,0.6,0.4)*sm*0.004; s.alpha=clamp(fog*0.85+sm*0.03,0.0,1.0); }`;
const FLAME = `
uniform float uFire,uTime2; uniform float uPan;
void surface(inout Surf s,in V v){ // gas: a hard little blue cone in a soft violet one, thirty of them, never quite still
  float n=30.0; float a=v.uv.x*n; float id=floor(a),x=fract(a)-0.5; float r=h21(ivec2(int(id),3)); float t=F_jit.w; float fl=0.82+0.30*(N3(vec3(id*0.137,t*1.9,0.2)).r-0.5)+0.12*sin(t*23.0+r*40.0)*0.3; float h=v.uv.y/(max(uFire,0.02)*fl); float wob=(N3(vec3(v.uv.x*3.0,v.uv.y*0.6-t*1.3,r)).r-0.5)*0.35*v.uv.y; x+=wob;
  float outer=smoothstep(0.46*(1.0-h*0.72)+0.02,0.02,abs(x))*smoothstep(1.0,0.55,h); float inner=smoothstep(0.20*(1.0-h*2.1),0.0,abs(x))*smoothstep(0.48,0.30,h); float base=smoothstep(0.0,0.10,v.uv.y);
  vec3 c=vec3(0.10,0.22,1.0)*outer*0.55+vec3(0.35,0.75,1.0)*inner*2.2; float lick=smoothstep(0.62,0.95,N3(vec3(id*0.31,t*0.6,0.7)).r)*smoothstep(0.35,0.9,h)*outer; c+=vec3(1.0,0.36,0.06)*lick*2.4; s.albedo=vec3(0); s.spec=0.0; s.rough=1.0; s.emit=c*base*step(0.01,uFire)*1.6; s.alpha=1.0; }`;

export function buildRange(r) {
  const X = RANGE.x, W = RANGE.w, items = {}, mats = {}; const add = (n, geo, mat, o = {}) => items[n] = r.add(new Item(geo.build ? geo.build() : geo, mat, { name: n, ...o })); const put = (g, b, p, q) => g.add(b, m4.trs(p, q));
  mats.body = new Material('enamel', ENAMEL, { uniforms: { uCol: [0.020, 0.050, 0.044], uSpeck: 0.0, uWear: 0 } }); mats.cream = new Material('enamel2', ENAMEL, { uniforms: { uCol: [0.72, 0.66, 0.54], uSpeck: 0, uWear: 0 } }); mats.iron = new Material('iron', IRON); mats.brass = new Material('brass', BRASS, { uniforms: { uTone: [0.78, 0.55, 0.26] } }); mats.cavity = new Material('cavity', CAVITY, { uniforms: { uHeat: 0 }, noShadow: true });
  mats.element = new Material('element', ELEMENT, { uniforms: { uHeat: 0, uEmitScale: 1, uElem: [X, -31.6, 19.5, 6.0] }, noShadow: true }); mats.wire = new Material('wire', WIRE); mats.glass = new Material('ovenglass', GLASS, { blend: 'premul', twoSided: true, uniforms: { uFog: 0 } }); mats.flame = new Material('flame', FLAME, { unlit: true, blend: 'add', twoSided: true, uniforms: { uFire: 0, uPan: 0 } });
  // ---- the shell
  const b = new Geo(), zc = (RANGE.z0 + RANGE.z1) / 2; put(b, roundedBox([W, 2.4, RANGE.z1 - RANGE.z0], 0.7, 4), [X, RANGE.top - 1.2, zc]); put(b, roundedBox([W, 13.6, 4.4], 0.6, 4), [X, -8.2, 14.8]); const O = OVEN;
  put(b, roundedBox([7, 45, 10], 0.4, 2), [X - 26.5, -37.2, 8.3]); put(b, roundedBox([7, 45, 10], 0.4, 2), [X + 26.5, -37.2, 8.3]); put(b, roundedBox([W, 3.4, 10], 0.4, 2), [X, -15.6, 8.3]); put(b, roundedBox([W, 4, 10], 0.4, 2), [X, -58, 8.3]); put(b, roundedBox([W, 27, 12], 0.8, 3), [X, -74.5, 11]); put(b, roundedBox([2, 90, 68], 0.4, 2), [X - W / 2 + 1, -45, zc]); put(b, roundedBox([2, 90, 68], 0.4, 2), [X + W / 2 - 1, -45, zc]);
  add('body', b, mats.body);
  // ---- the ring on top
  const well = lathe(curveProfile([[12.4, 0.02], [12.2, 0.30], [11.6, 0.42], [10.8, 0.24], [9.0, 0.04], [6.4, -0.02], [0.02, 0.0]], 5), 72), burner = lathe(curveProfile([[5.6, 0.0], [5.5, 0.7], [5.0, 1.1], [4.95, 1.55]], 5), 64); const cap = lathe(curveProfile([[4.95, 1.62], [5.05, 1.80], [4.9, 2.02], [4.2, 2.16], [2.0, 2.22], [0.02, 2.23]], 6), 64); const T = RING;
  add('well', well, mats.body, { model: m4.trs(T) }); const ir = new Geo(); put(ir, burner, T); put(ir, cap, T); const gy = PAN_Y - T[1];
  for (let k = 0; k < 4; k++) { const q = quat.axis([0, 1, 0], k * Math.PI / 2 + Math.PI / 4); ir.add(tube([[13.2, 0.05, 0], [13.0, gy - 0.9, 0], [12.4, gy - 0.42, 0], [9.5, gy - 0.38, 0], [4.4, gy - 0.38, 0], [3.6, gy - 0.5, 0]], [0.44, 0.44, 0.44, 0.40, 0.36, 0.28], 10), m4.trs(T, q)); } const ringP = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU; ringP.push([Math.cos(a) * 13.1, 0.46, Math.sin(a) * 13.1]); } ir.add(tube(ringP, 0.42, 10, { caps: false }), m4.trs(T)); { const y = REST[1] - RANGE.top; ir.add(lathe(curveProfile([[9.9, -0.1], [9.95, y * 0.5], [9.6, y - 0.08], [9.2, y], [7.0, y], [6.9, y - 0.07], [6.7, y - 0.07], [6.6, y], [3.4, y], [3.3, y - 0.07], [3.1, y - 0.07], [3.0, y], [0.02, y]], 4), 80), m4.trs([REST[0], RANGE.top, REST[2]])); } add('iron', ir, mats.iron);
  const fl = new Geo(), SG = 180, RN = 8; for (let j = 0; j <= RN; j++) for (let i = 0; i <= SG; i++) { const a = i / SG * TAU, t = j / RN, rr = 4.98 + 2.5 * Math.pow(t, 0.62), y = 1.60 + 2.3 * Math.pow(t, 1.5); fl.vert([Math.cos(a) * rr, y, Math.sin(a) * rr], [Math.cos(a), 0.3, Math.sin(a)], [i / SG, t]); } for (let j = 0; j < RN; j++) for (let i = 0; i < SG; i++) { const a = j * (SG + 1) + i; fl.quad(a, a + 1, a + SG + 2, a + SG + 1); } add('flame', fl, mats.flame, { model: m4.trs(T), order: 5 });
  // ---- the oven
  const c = new Geo(), hy = (O.y1 - O.y0) / 2, cy = (O.y0 + O.y1) / 2, hz = (O.z1 - O.z0) / 2, cz = (O.z0 + O.z1) / 2; c.add(plane([X - O.hx, cy, cz], [0, 0, hz], [0, hy, 0], [1, 0, 0])); c.add(plane([X + O.hx, cy, cz], [0, 0, hz], [0, hy, 0], [-1, 0, 0])); c.add(plane([X, cy, O.z0], [O.hx, 0, 0], [0, hy, 0], [0, 0, 1])); c.add(plane([X, O.y0, cz], [O.hx, 0, 0], [0, 0, hz], [0, 1, 0])); c.add(plane([X, O.y1, cz], [O.hx, 0, 0], [0, 0, hz], [0, -1, 0])); add('cavity', c, mats.cavity);
  const el = mats.element.uniforms.uElem; add('element', plane([el[0], el[1], O.z0 + 0.6], [el[2], 0, 0], [0, el[3], 0], [0, 0, 1]), mats.element);
  const wr = new Geo(), ry = O.rack - 0.35; for (let i = -8; i <= 8; i++) wr.add(tube([[X + i * 2.6, ry, O.z0 + 1], [X + i * 2.6, ry, O.z1 - 3]], 0.20, 8)); for (const z of [O.z0 + 1.2, -14, O.z1 - 3]) wr.add(tube([[X - O.hx + 0.4, ry - 0.42, z], [X + O.hx - 0.4, ry - 0.42, z]], 0.30, 8)); add('rack', wr, mats.wire);
  // ---- the door. Built round its hinge: x across, y up from the hinge, z toward the baker
  const dg = new Geo(), D = O.door, H = D.top - D.hinge, G = O.glass, gy0 = G.y - G.hy - D.hinge, gy1 = G.y + G.hy - D.hinge, th = 3.6; put(dg, roundedBox([59, H - gy1, th], 0.7, 4), [0, (H + gy1) / 2, th / 2]); put(dg, roundedBox([59, gy0, th], 0.7, 4), [0, gy0 / 2, th / 2]); for (const k of [-1, 1]) put(dg, roundedBox([29.5 - G.hx + 0.6, gy1 - gy0 + 1.6, th - 0.2], 0.5, 3), [k * (29.5 + G.hx - 0.6) / 2, (gy0 + gy1) / 2, th / 2]);
  add('door', dg, mats.body); const hd = new Geo(), hY = H - 4.0; hd.add(tube([[-24, hY, th + 3.4], [24, hY, th + 3.4]], 0.95, 18)); for (const k of [-1, 1]) { hd.add(tube([[k * 20.5, hY, th - 0.2], [k * 20.5, hY, th + 3.4]], [1.0, 0.75], 14)); put(hd, lathe(curveProfile([[1.25, -0.9], [1.35, 0], [1.25, 0.9]], 4), 20), [k * 24, hY, th + 3.4], quat.axis([0, 0, 1], Math.PI / 2)); } hd.add(loftRect([[0.45, th - 0.55], [0.55, th + 0.10], [0.20, th + 0.22], [-0.15, th - 0.15], [-0.2, th - 1.0]], G.hx * 2, G.hy * 2, 1.2, 6), m4.mul(m4.trs([0, (gy0 + gy1) / 2, 0]), m4.trs([0, 0, 0], quat.axis([1, 0, 0], Math.PI / 2)))); add('handle', hd, mats.brass);
  const gl = new Geo(); gl.add(plane([0, (gy0 + gy1) / 2, th * 0.72], [G.hx, 0, 0], [0, G.hy, 0], [0, 0, 1])); add('glass', gl, mats.glass, { order: 20 });
  // ---- the knob: porcelain, brass skirt, one black line
  const K = KNOB; mats.knob = new Material('knob', `uniform float uEmitScale; void surface(inout Surf s,in V v){ vec3 p=v.O; vec4 a=N3(p*0.13+0.3),b=N3(p*0.8+0.1); float line=smoothstep(0.17,0.12,abs(p.x))*smoothstep(0.55,0.75,p.y)*step(0.2,v.N.z)*smoothstep(2.62,2.50,p.y); float craz=smoothstep(0.030,0.008,N3(p*0.55+0.6).a)*0.35; s.albedo=mix(vec3(0.80,0.745,0.64)*(0.94+0.10*a.r),vec3(0.36,0.27,0.19),craz); s.albedo=mix(s.albedo,vec3(0.035,0.032,0.03),line); s.rough=0.12+0.10*b.r+0.12*smoothstep(0.5,0.8,a.g); s.spec=0.6; s.N=normalize(v.N+(b.rgb-0.5)*0.03); s.Nd=v.N; s.sss=vec3(0.18,0.15,0.11)*(1.0-line); }`);
  const kg = new Geo(), turn = quat.axis([1, 0, 0], Math.PI / 2); kg.add(lathe(curveProfile([[2.66, 0.12], [2.74, 0.42], [2.62, 0.80], [2.34, 1.04], [2.12, 1.18], [1.98, 1.42], [1.86, 1.62], [1.2, 1.74], [0.02, 1.76]], 6), 72), m4.trs([0, 0, 0], turn)); const gp = [[0, -2.55], [0, 2.62]]; put(kg, roundedBox([1.18, 5.2, 1.9], 0.52, 5), [0, 0.03, 1.72]); add('knob', kg, mats.knob); const sk = new Geo(); sk.add(lathe(curveProfile([[3.42, 0.0], [3.40, 0.16], [3.20, 0.26], [3.02, 0.20], [2.80, 0.12], [2.70, 0.12]], 4), 80), m4.trs([0, 0, 0], turn)); add('skirt', sk, mats.brass, { model: m4.trs([K[0], K[1], RANGE.z1]) });
  const R = { items, mats, angle: 0, fire: 0, door: 0, glow: 0,
    /** Knob angle in radians, clockwise from off. */
    setKnob(a) { R.angle = a; items.knob.model = m4.trs([K[0], K[1], RANGE.z1 + 0.05], quat.axis([0, 0, 1], -a)); },
    /** Flame height 0..1 (0 = out). */
    setFire(v) { R.fire = v; mats.flame.uniforms.uFire = v; items.flame.visible = v > 0.01; },
    /** How brightly the oven glows, 0..1. */
    setGlow(v) { R.glow = v; mats.element.uniforms.uHeat = v; mats.cavity.uniforms.uHeat = v; },
    /** 0 shut .. 1 flat open. */
    setDoor(o) { R.door = o; const m = m4.trs([X, D.hinge, D.z - th], quat.axis([1, 0, 0], o * 1.53)); items.door.model = items.handle.model = items.glass.model = m; },
    /** World position of a point on the door: x across, y up from the hinge, z out from its inner face. */
    onDoor(x, y, z) { return m4.point(items.door.model, [x, y, z]); },
    doorH: H, doorT: th, handleY: hY };
  R.setKnob(0); R.setFire(0); R.setGlow(0); R.setDoor(0); return R;
}
