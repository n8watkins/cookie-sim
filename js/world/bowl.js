// bowl.js: the mixing bowl, and one surface for whatever is in it. Sugar, butter, egg, flour and dough all live in the same set of
// maps (a height map in the bowl's own frame, drawn by sim/relief.js), so nothing is swapped when one becomes the other.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile } from '../core/mesh.js';
import { tex2D, fbo, pass, fullProgram, gl } from '../core/gl.js';
import { m4, v3, quat, clamp, lerp, smooth, rng } from '../core/mathx.js';
import { reliefMaterial, reliefBox } from '../sim/relief.js';
import { SkinMaps } from '../sim/doughskin.js';
import { ShardSet } from './stuff.js';
import { BOWL } from './layout.js';

export const BOWL_IN = { r: 10.4, h: 8.9, floor: 0.9, flat: 2.5 }; // inside: radius at the rim, rim height, floor height, radius of the flat part (cm)
export const FULL_W = 21.6;                                        // the contents' maps cover this many cm, centred on the bowl
/** Height of the bowl's inside wall at radius r. */
export const wall = r => { const b = BOWL_IN; return b.floor + (b.h - b.floor) * Math.pow(clamp((r - b.flat) / (b.r - b.flat), 0, 1.2), 2.4); };
export const WALL_GLSL = `float bowlWall(float r){ return ${BOWL_IN.floor.toFixed(3)}+${(BOWL_IN.h - BOWL_IN.floor).toFixed(3)}*pow(clamp((r-${BOWL_IN.flat.toFixed(2)})/${(BOWL_IN.r - BOWL_IN.flat).toFixed(3)},0.0,1.2),2.4); }`;
const mix3 = (a, b, k) => a.map((x, i) => lerp(x, b[i], k));
const ramp = (S, t) => { let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++; return mix3(S[i][1], S[i + 1][1], clamp((t - S[i][0]) / (S[i + 1][0] - S[i][0]), 0, 1)); };
/** Colours that depend on how far the butter went (0 straw .. 0.6 hazelnut .. 1 chestnut .. 1.6 burnt). tint: what the clear liquid absorbs per cm. wet: linear colour of butter + sugar + egg, whisked. */
export const lookOf = brown => ({ tint: ramp([[0, [0.09, 0.30, 1.25]], [0.35, [0.16, 0.58, 2.1]], [0.65, [0.34, 1.15, 3.2]], [1.0, [0.85, 2.3, 5.0]], [1.6, [2.4, 4.6, 7.5]]], brown), wet: ramp([[0, [0.42, 0.225, 0.070]], [0.6, [0.30, 0.142, 0.040]], [1.0, [0.205, 0.088, 0.025]], [1.6, [0.105, 0.045, 0.016]]], brown) });

const GLAZE = `
uniform sampler2D uFilm; uniform float uFullW;
void surface(inout Surf s,in V v){ // stoneware: a thick oat-white glaze that breaks to rust where it runs thin, over iron-speckled clay
  vec3 p=v.O; vec4 a=N3(p*0.045+0.2),b=N3(p*0.21+0.6),c=N3(p*0.8+0.1); float edge=clamp(v.aux.x+0.22*(b.r-0.5)+0.18*(a.g-0.5),0.0,1.0); vec3 gl=mix(vec3(0.60,0.555,0.46),vec3(0.70,0.665,0.575),a.r); gl=mix(gl,vec3(0.30,0.135,0.055),smoothstep(0.34,0.72,edge)); gl=mix(gl,vec3(0.085,0.038,0.022),smoothstep(0.78,1.0,edge));
  float sp=smoothstep(0.17,0.05,N3(p*0.36+0.3).b)*(1.0-smoothstep(0.3,0.6,edge)); gl=mix(gl,vec3(0.16,0.082,0.040),sp*0.85); float halo=smoothstep(0.30,0.10,N3(p*0.36+0.3).b); gl*=1.0-0.10*halo; float bare=smoothstep(0.42,0.58,v.aux.y+0.06*(b.g-0.5)); vec3 clay=vec3(0.30,0.205,0.135)*(0.8+0.4*c.r);
  s.albedo=mix(gl,clay,bare); s.rough=mix(0.13+0.08*b.g+0.05*edge,0.86,bare); s.spec=0.52; s.sss=vec3(0.10,0.09,0.07)*(1.0-bare); vec2 e=vec2(0.15,0.0); vec3 g=vec3(N3((p+e.xyy)*0.10).r-N3((p-e.xyy)*0.10).r,N3((p+e.yxy)*0.10).r-N3((p-e.yxy)*0.10).r,N3((p+e.yyx)*0.10).r-N3((p-e.yyx)*0.10).r); s.N=normalize(v.N-g*mix(0.07,0.12,bare)); s.Nd=v.N;
  if(v.aux.z>0.5){ vec4 f=textureLod(uFilm,p.xz/uFullW+0.5,0.0); float k=f.a; if(k>0.003){ s.albedo=mix(s.albedo,f.rgb,clamp(k*1.6,0.0,0.96)); s.rough=mix(s.rough,0.30,clamp(k*1.2,0.0,1.0)); s.N=normalize(s.N+(vec3(b.g,c.r,c.g)-0.5)*0.35*k); } } }`; // aux: rim, bare clay, inside

const PAINT = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
uniform sampler2D uS; uniform float uW,uPx,uTexel; uniform vec4 uLook,uLook2; // tint, gloss, crag, seed | under, over, dust, how wet the mix still is
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
#define S01(x) clamp(x,0.0,1.0)
#define SS(a,b,x) smoothstep(a,b,x)
${WALL_GLSL}
vec4 bic(sampler2D t,vec2 u){ vec2 p=u/uPx-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)*uPx,b=(i+w3/g1+1.5)*uPx; return (textureLod(t,a,0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,b,0.0)*g1.x)*g1.y; }
void main(){ vec2 p=(uv-0.5)*uW,w=p+uLook.w; vec4 s=bic(uS,uv); // s: height, white, torn (0 smooth .. 1 freshly torn), depth over the bowl
  float cr1=0.5-abs(gn2(w*vec2(1.5,1.9)+4.0)*1.3),cr2=0.5-abs(gn2(w*3.7+14.0)*1.2); float crag=uLook.z*(0.55+0.65*s.z); float lumps=fbm2(w*1.35,3)*0.24+(cr1*0.17+cr2*0.08)*crag; float gr=(N3(vec3(w*0.62,0.3)).g-0.5)*0.05+(N3(vec3(w*1.9,0.7)).r-0.5)*0.032; float thin=SS(0.0,0.8,s.w);
  float h=s.x+(lumps*thin+gr*SS(0.0,0.25,s.w))*(1.0-0.6*uLook2.w); if(h<=0.01||h<bowlWall(length(p))-0.22){ oH=vec4(0); oC=vec4(0.3,0.2,0.1,0.6); oP=vec4(0); return; }
  vec3 lab=doughLab(0.0,uLook.x); lab.x+=gn2(w*2.2)*2.6+(N3(vec3(w*1.7,0.1)).g-0.5)*9.0-3.5+lumps*9.0; lab.z+=2.0; float speck=dots2(w*4.1+70.0,0.10+0.16*S01(uLook.x),0.07,0.20).x; lab=mix(lab,vec3(38.0,16.0,26.0),speck*S01(uLook.x*1.1)*0.6); float dst=dots2(w*5.1+33.0,0.55*uLook2.z,0.08,0.26).x; lab=mix(lab,vec3(26.0,11.0,13.0),dst*0.85);
  float wp=fbm2(w*0.9+3.0,3)*0.6; float fl=SS(0.30,0.62,fbm2(w*vec2(0.8,2.1)+wp+80.0,4)+0.55*s.y)*s.y; lab=mix(lab,vec3(88.0,0.8,9.0),fl*0.85);
  oH=vec4(h,0,0,1); oC=vec4(max(lab2lin(lab),vec3(0.002)),clamp(mix(0.62,0.30,uLook2.w),0.05,1.0)); oP=vec4(0.62*(1.0-fl*0.5),0.10*uLook.y+0.5*uLook2.w,0.0,0.0); }`;

export class Bowl {
  constructor(g) {
    this.g = g; const B = BOWL_IN, prof = []; prof.push([0.02, 0.12], [4.6, 0.12], [4.9, 0.0], [5.45, 0.0], [5.6, 0.25], [5.7, 0.62]); for (const [r, y] of [[6.6, 1.05], [7.9, 2.0], [9.0, 3.5], [9.9, 5.4], [10.65, 7.4], [10.98, 8.5], [11.05, 8.95], [10.98, 9.18], [10.74, 9.27], [10.50, 9.14]]) prof.push([r, y]); const out = curveProfile(prof, 5); for (let r = B.r; r > 0; r -= 0.32) out.push([r, wall(r)]); out.push([0.02, B.floor]);
    const geo = lathe(out, 120), cut = out.length; for (let i = 0; i < geo.n; i++) { const o = i * 12, y = geo.v[o + 1], r = Math.hypot(geo.v[o], geo.v[o + 2]), ring = Math.floor(i / 121), inside = ring >= prof.length * 5 - 6; geo.v[o + 8] = Math.max(smooth(8.55, 9.22, y), inside ? 0 : smooth(1.2, 0.5, y) * 0.8); geo.v[o + 9] = !inside && y < 0.60 ? 1 : 0; geo.v[o + 10] = inside ? 1 : 0; }
    this.film = tex2D(512, 512, 'rgba8', { data: new Uint8Array(512 * 512 * 4) }); this.filmFbo = fbo({ color: [this.film] }); // what is left smeared on the glaze: rgb colour, a amount. Paint into it with a pass.
    this.glaze = new Material('glaze', GLAZE, { uniforms: { uFilm: this.film, uFullW: FULL_W } }); this.item = g.r.add(new Item(geo.build(), this.glaze, { name: 'bowl' }));
    const q = g.quality, n = this.n = q > 1 ? 1536 : q ? 1280 : 768; this.maps = new SkinMaps(n, n); this.mat = reliefMaterial('bowlful', '', { under: WALL_GLSL + ' float under(vec2 q){ return bowlWall(length(q))-0.30; }', defines: { CRAGS: true, MAXS: q > 1 ? 96 : q ? 72 : 48 }, uniforms: { uCrag: 0.22 } });
    this.full = g.r.add(new Item(reliefBox(FULL_W, 9, FULL_W), this.mat, { name: 'bowlful', visible: false, uniforms: { uH: this.maps.H, uNm: this.maps.N, uCm: this.maps.C, uPm: this.maps.P, uRegionR: [0, 0, 0, 0], uBoxS: [FULL_W, 9, FULL_W, FULL_W / n] } }));
    this.chips = new ShardSet(g.r, 140, 'bowlchips'); this.sn = 160; this.S = new Float32Array(this.sn * this.sn * 4); this.sTex = tex2D(this.sn, this.sn, 'rgba16f'); this.p = fullProgram('bowl/dough', PAINT); this.left = 0; this.place(BOWL);
  }
  /** Stand the bowl somewhere and turn it. What is in it comes along. */
  place(pos, yaw = 0) { this.pos = pos.slice(); this.yaw = yaw; this.model = m4.trs(pos, quat.axis([0, 1, 0], yaw)); this.item.model = this.full.model = this.chips.item.model = this.model; this.full.uniforms.uInv = this.inv = m4.inv(this.model); const c = [pos[0], pos[1] + 4.5, pos[2], 13]; this.item.bound = this.full.bound = this.chips.item.bound = c; }
  local(p) { return m4.point(this.inv, p); } world(x, y, z) { return m4.point(this.model, [x, y, z]); }
  empty() { this.full.visible = false; this.chips.xf.fill(0); this.chips.upload(); this.left = 0; gl.bindTexture(gl.TEXTURE_2D, this.film.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(512 * 512 * 4)); gl.bindTexture(gl.TEXTURE_2D, null); }

  // ---------------------------------------------------------------- the dough, once there is dough
  /** Fill the bowl with finished dough, minus the lumps already taken. */
  dough(batch) {
    const n = this.sn, d = FULL_W / n, R = rng(batch.seed ^ 0xb0b1), taken = batch.lumps.reduce((s, l) => s + l.mass, 0); this.batch = batch; this.left = 340; const V = 340 / 1.16, bumps = Array.from({ length: 9 }, () => { const a = R() * 6.283, r = Math.sqrt(R()) * 5.2; return [Math.cos(a) * r, Math.sin(a) * r, 1.6 + R() * 1.8, (R() - 0.35) * 1.5]; });
    const top = (x, z, A) => { const r = Math.hypot(x, z); let y = A * Math.pow(Math.max(0, 1 - Math.pow(r / 7.9, 2.6)), 0.62); for (const [bx, bz, br, bh] of bumps) y += bh * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (br * br)) * smooth(8, 5, r); return y + BOWL_IN.floor - 0.7 * smooth(6.6, 9, r) * 3; };
    let lo = 0, hi = 9; for (let k = 0; k < 16; k++) { const A = (lo + hi) / 2; let v = 0; for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) { const x = (i + 0.5) * d - FULL_W / 2, z = (j + 0.5) * d - FULL_W / 2, r = Math.hypot(x, z); if (r < BOWL_IN.r) v += Math.max(0, top(x, z, A) - wall(r)) * d * d * 4; } if (v > V) hi = A; else lo = A; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = (i + 0.5) * d - FULL_W / 2, z = (j + 0.5) * d - FULL_W / 2, o = (j * n + i) * 4, h = top(x, z, lo); this.S[o] = h; this.S[o + 1] = batch.under; this.S[o + 2] = 0.25; this.S[o + 3] = Math.max(0, h - wall(Math.hypot(x, z))); }
    this.chips.fill(batch.pieces); this.full.visible = true; let k = 0; for (const l of batch.lumps) { const a = k++ * 2.4 + 1.2; this.scoop(Math.cos(a) * 3.2, Math.sin(a) * 3.2, l.mass, false); } if (taken > 0) this.left = Math.max(0, 340 - taken); this.repaint();
  }
  /** Take about `mass` grams at (x, z) in the bowl's own cm. The hollow stays. Returns {mass, r, y}: what came away, how wide, and how deep the hollow goes. */
  scoop(x, z, mass, paint = true) {
    const n = this.sn, d = FULL_W / n, V = Math.min(mass, this.left) / 1.16, S = this.S, R = Math.cbrt(V * 0.66) * 1.12; const at = (dy, write) => { let v = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const px = (i + 0.5) * d - FULL_W / 2 - x, pz = (j + 0.5) * d - FULL_W / 2 - z, r = Math.hypot(px, pz) / (R * (1 + 0.10 * Math.sin(Math.atan2(pz, px) * 3 + x * 5) + 0.06 * Math.sin(Math.atan2(pz, px) * 7 + z * 3))), o = (j * n + i) * 4; if (r > 1.35) continue; const w = wall(Math.hypot(px + x, pz + z)), cut = dy + R * 1.05 * Math.pow(r, 2.6), h = S[o]; if (h > cut) { v += Math.max(0, h - Math.max(cut, w)) * d * d; if (write) { S[o] = cut; S[o + 2] = 1; S[o + 3] = Math.max(0, cut - w); } } else if (write && r > 0.95) { const lip = 0.22 * Math.exp(-(((r - 1.08) / 0.12) ** 2)) * smooth(0, 0.6, S[o + 3]); S[o] += lip; S[o + 2] = Math.max(S[o + 2], 0.8 * Math.exp(-(((r - 1.02) / 0.15) ** 2))); } } return v; };
    let lo = -2, hi = 9; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (at(m) > V) lo = m; else hi = m; } const got = at(hi, true) * 1.16; this.left = Math.max(0, this.left - Math.min(mass, this.left)); if (paint) this.repaint(); return { mass: got, r: R, y: hi };
  }
  /** Height of the dough at a spot (bowl cm), or the bowl's own wall where there is none. */
  at(x, z) { const n = this.sn, i = Math.floor((x / FULL_W + 0.5) * n), j = Math.floor((z / FULL_W + 0.5) * n), w = wall(Math.hypot(x, z)); return i < 0 || j < 0 || i >= n || j >= n ? w : Math.max(w, this.S[(j * n + i) * 4]); }
  repaint() {
    const b = this.batch, n = this.sn; gl.bindTexture(gl.TEXTURE_2D, this.sTex.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.FLOAT, this.S); gl.bindTexture(gl.TEXTURE_2D, null); pass(this.p, this.maps.f, { uS: this.sTex, uW: FULL_W, uPx: 1 / n, uTexel: FULL_W / this.n, uLook: [b.butter.brown, b.gloss, lerp(1, 0.25, b.over), (b.seed % 97) * 0.13], uLook2: [b.under, b.over, b.dust, 0] }); this.maps.finish(FULL_W, FULL_W); this.stick();
  }
  /** The chocolate that shows on top. Pieces that have gone into a lump are gone from here. */
  stick() { const b = this.batch, used = new Set(b.lumps.flatMap(l => l.pieces.map(p => p[0]))), R = rng(b.seed ^ 0xc41b); b.pieces.forEach((c, i) => { const a = R() * 6.283, r = Math.sqrt(R()) * 7, t = R(), q = R(), x = Math.cos(a) * r, z = Math.sin(a) * r, y = this.at(x, z), deep = y - wall(r); if (used.has(i) || deep < 0.5 || t > 0.62) return this.chips.hide(i); this.chips.set(i, [x, y - c.thick * (0.05 + 0.45 * t), z], quat.mul(quat.axis([Math.cos(q * 40), 0, Math.sin(q * 40)], (q - 0.3) * 1.5), quat.axis([0, 1, 0], q * 6.283))); }); this.chips.upload(); }
  visible(on) { this.item.visible = on; this.full.visible = this.chips.item.visible = on && this.full.visible; }
}
