// bowl.js: the mixing bowl, and one surface for whatever is in it. Sugar, butter, egg, flour and dough all live in the same set of
// maps (a height map in the bowl's own frame, drawn by sim/relief.js), so nothing is swapped when one becomes the other.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile } from '../core/mesh.js';
import { tex2D, fbo, pass, fullProgram, gl } from '../core/gl.js';
import { m4, v3, quat, clamp, lerp, smooth, rng } from '../core/mathx.js';
import { reliefMaterial, reliefBox } from '../sim/relief.js';
import { SkinMaps } from '../sim/doughskin.js';
import { FOLD_GLSL, FOLD_R, OPS, newOp, forth, back, packOps } from '../sim/foldmap.js';
import { CHOCOLATE } from '../sim/shards.js';
import { ShardSet } from './stuff.js';
import { BOWL } from './layout.js';

export const BOWL_IN = { r: 10.4, h: 8.9, floor: 0.9, flat: 2.5 }; // inside: radius at the rim, rim height, floor height, radius of the flat part (cm)
export const FULL_W = 21.6;                                        // the contents' maps cover this many cm, centred on the bowl
/** Height of the bowl's inside wall at radius r. */
export const wall = r => { const b = BOWL_IN; return b.floor + (b.h - b.floor) * Math.pow(clamp((r - b.flat) / (b.r - b.flat), 0, 1.2), 2.4); };
export const WALL_GLSL = `float bowlWall(float r){ return ${BOWL_IN.floor.toFixed(3)}+${(BOWL_IN.h - BOWL_IN.floor).toFixed(3)}*pow(clamp((r-${BOWL_IN.flat.toFixed(2)})/${(BOWL_IN.r - BOWL_IN.flat).toFixed(3)},0.0,1.2),2.4); }`;
// millilitres: wet mix, flour once it is wet; and how much bigger flour is while it is dry
export const WET_ML = 215, FLOUR_ML = 78, LOFT = 2.5, DOUGH_G = 340;
const knots = (K, x) => { let i = 0; while (i < K.length - 2 && x > K[i + 1][0]) i++; const [a, b] = [K[i], K[i + 1]]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]))); };
/** White left, and toughness, after n good folds. */
export const underAt = n => knots([[0, 1], [1, 0.86], [2, 0.70], [3, 0.55], [4.5, 0.41], [6, 0.30], [8, 0.215], [11, 0.12], [13, 0.068], [15, 0.03], [17, 0.010], [19, 0]], n), overAt = n => Math.pow(clamp((n - 12) / 28), 0.85);
const mix3 = (a, b, k) => a.map((x, i) => lerp(x, b[i], k));
const ramp = (S, t) => { let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++; return mix3(S[i][1], S[i + 1][1], clamp((t - S[i][0]) / (S[i + 1][0] - S[i][0]), 0, 1)); };
/** Colours that depend on how far the butter went (0 straw .. 0.6 hazelnut .. 1 chestnut .. 1.6 burnt). tint: what the clear liquid absorbs per cm. wet: linear colour of butter + sugar + egg, whisked. */
export const lookOf = brown => ({ tint: ramp([[0, [0.09, 0.30, 1.25]], [0.35, [0.16, 0.58, 2.1]], [0.65, [0.34, 1.15, 3.2]], [1.0, [0.85, 2.3, 5.0]], [1.6, [2.4, 4.6, 7.5]]], brown), wet: ramp([[0, [0.39, 0.200, 0.056]], [0.6, [0.255, 0.110, 0.026]], [1.0, [0.175, 0.071, 0.019]], [1.6, [0.105, 0.045, 0.016]]], brown) });

/** The whisked mix, for everything that draws it (sim/wet.js while the whisk is in it, this file afterwards): one shape, one colour, one shine, so that nothing changes when one takes over from the other. */
export const BATTER_PAINT = `
vec2 batterSw(vec2 p){ float an=length(p)*0.22; return mat2(cos(an),sin(an),-sin(an),cos(an))*p; }
float batterSwell(vec2 p,float deep,float seed){ vec2 sw=batterSw(p); return smoothstep(0.2,1.5,deep)*(0.10*gn2(sw*vec2(0.30,0.42)+seed)+0.035*gn2(sw*vec2(0.5,1.1)+7.0)); }
vec3 batterCol(vec2 p,vec3 wet,float deep){ vec4 a=N3(vec3(p*0.62,0.3)),b=N3(vec3(p*1.9,0.7)); return wet*(0.92+0.22*(a.r-0.5)+0.10*(b.r-0.5))*mix(0.62,1.0,smoothstep(0.0,0.35,deep)); }`;
export const BATTER_SHADE = `
void batter(inout Surf s,vec3 lp,float k){ // k: how much of it is still a wet mix. One thin clear coat does the shining; the brown under it hardly mirrors anything, or the window would lie over it as a veil
  s.rough=mix(s.rough,0.30,k); s.spec=mix(s.spec,0.05,k); s.coat=0.25*k; s.coatRough=mix(0.34,0.075,smoothstep(0.2,0.9,k));
  vec3 rl=mat3(uInv)*reflect(normalize(s.P-F_cam.xyz),s.coatN); float a=max(dot(rl.xz,rl.xz),1e-4),b=dot(lp.xz,rl.xz),t=(-b+sqrt(max(0.0,b*b-a*(dot(lp.xz,lp.xz)-104.0))))/a,see=smoothstep(8.2,9.5,lp.y+rl.y*t); // a mirror this deep in a bowl mostly sees the bowl
  float fr=0.04+0.96*pow(1.0-max(dot(s.coatN,normalize(F_cam.xyz-s.P)),0.0),5.0); s.emit+=vec3(0.62,0.56,0.45)*shIrr(vec3(0.0,1.0,0.0))*fr*s.coat*(1.0-see)*0.17; s.coat*=mix(1.0,mix(0.10,1.0,see),k); s.spec*=mix(1.0,mix(0.35,1.0,see),k);
  vec3 up=shIrr(vec3(0.0,1.0,0.0)),e=envSpec(s.P,reflect(normalize(s.P-F_cam.xyz),s.coatN),s.coatRough); float win=smoothstep(0.8,3.4,dot(e,vec3(1.0))/max(dot(up,vec3(1.0)),1e-3)); // the cream glaze all round throws warm light in and fills most of what the coat sees: only the window itself is left as a gleam
  s.emit+=k*(s.albedo*vec3(1.0,0.60,0.20)*up*0.62*s.ao+e*fr*s.coat*(vec3(1.0,0.89,0.68)*win*1.6-1.0));
}`;

const GLAZE = `
uniform sampler2D uFilm; uniform float uFullW;
void surface(inout Surf s,in V v){ // stoneware: a thick oat-white glaze that breaks to rust where it runs thin, over iron-speckled clay
  vec3 p=v.O; vec4 a=N3(p*0.045+0.2),b=N3(p*0.21+0.6),c=N3(p*0.8+0.1); float edge=clamp(v.aux.x+0.22*(b.r-0.5)+0.18*(a.g-0.5),0.0,1.0); vec3 gl=mix(vec3(0.60,0.555,0.46),vec3(0.70,0.665,0.575),a.r); gl=mix(gl,vec3(0.30,0.135,0.055),smoothstep(0.34,0.72,edge)); gl=mix(gl,vec3(0.085,0.038,0.022),smoothstep(0.78,1.0,edge));
  float sp=smoothstep(0.17,0.05,N3(p*0.36+0.3).b)*(1.0-smoothstep(0.3,0.6,edge)); gl=mix(gl,vec3(0.16,0.082,0.040),sp*0.85); float halo=smoothstep(0.30,0.10,N3(p*0.36+0.3).b); gl*=1.0-0.10*halo; float bare=smoothstep(0.42,0.58,v.aux.y+0.06*(b.g-0.5)); vec3 clay=vec3(0.30,0.205,0.135)*(0.8+0.4*c.r);
  s.albedo=mix(gl,clay,bare); s.rough=mix(0.13+0.08*b.g+0.05*edge,0.86,bare); s.spec=0.52; s.sss=vec3(0.10,0.09,0.07)*(1.0-bare); vec2 e=vec2(0.15,0.0); vec3 g=vec3(N3((p+e.xyy)*0.10).r-N3((p-e.xyy)*0.10).r,N3((p+e.yxy)*0.10).r-N3((p-e.yxy)*0.10).r,N3((p+e.yyx)*0.10).r-N3((p-e.yyx)*0.10).r); s.N=normalize(v.N-g*mix(0.07,0.12,bare)); s.Nd=v.N;
  if(v.aux.z>0.5){ vec4 f=textureLod(uFilm,p.xz/uFullW+0.5,0.0); float k=f.a; if(k>0.003){ s.albedo=mix(s.albedo,f.rgb,clamp(k*1.6,0.0,0.96)); s.rough=mix(s.rough,0.30,clamp(k*1.2,0.0,1.0)); s.N=normalize(s.N+(vec3(b.g,c.r,c.g)-0.5)*0.35*k); } } }`; // aux: rim, bare clay, inside

// Everything in the bowl from the wet mix to the finished dough, drawn from four things: the height of the pile, where every bit of flour has
// been carried (sim/foldmap.js), how thin a sheet of flour has to get before it is wet through, and how torn the surface is.
const PAINT = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
uniform sampler2D uS,uF; uniform float uW,uPx; uniform vec3 uWet; uniform vec4 uLook,uLook2,uLook3; // tint, gloss, crag, seed | under, over, dust, how far flour has soaked | soaked-through limit cm, even 0..1, column cm, 0
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
${BATTER_PAINT}
#define S01(x) clamp(x,0.0,1.0)
#define SS(a,b,x) smoothstep(a,b,x)
${WALL_GLSL}
${FOLD_GLSL}
vec4 bic(sampler2D t,vec2 u){ vec2 p=u/uPx-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)*uPx,b=(i+w3/g1+1.5)*uPx; return (textureLod(t,a,0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,b,0.0)*g1.x)*g1.y; }
vec2 crags(vec2 w){ vec2 wp=w+0.35*vec2(gn2(w*0.9+9.0),gn2(w*0.9+21.0)); float c1=0.5-abs(gn2(wp*vec2(0.85,1.05)+4.0)*1.35),c2=0.5-abs(gn2(wp*2.3+14.0)*1.2),pt=S01(0.5+1.6*gn2(w*0.45+40.0)); return vec2(gn2(w*0.55)*0.9+gn2(w*1.2+5.0)*0.35,c1*mix(0.85,0.6,pt)+(c2-0.2)*0.34*pt); }
float flour(vec3 q){ float f=textureLod(uF,q.xy/uW+0.5,0.0).r; if(f<0.004) return -3.0; vec4 n=N3(vec3(q.xy*0.11,q.z*0.3)),m=N3(vec3(q.xy*0.42,q.z*0.9)); return (q.z-1.0+f)*uLook3.z+((n.r-0.5)*0.55+(m.g-0.5)*0.24)*SS(0.0,0.25,f); }
void main(){ vec2 p=(uv-0.5)*uW,w=p+uLook.w; vec4 s=bic(uS,uv); float r=length(p),deep=s.w; // s: height, depth of the surface in the dough, torn, how much is under here
  if(s.x<=0.01||r>10.6||s.x<bowlWall(r)-0.275){ oH=vec4(0); oC=vec4(0.3,0.2,0.1,0.6); oP=vec4(0); return; }
  // every patch keeps the crags it was torn with: the last fold that went through here decides
  float left=1.0; vec2 cr=vec2(0); float ridge=0.0,seam=0.0; int hits=0; for(int i=uOn-1;i>=0;i--){ if(hits>=3||left<0.03) break; vec2 d=uOa[i].zw,n=vec2(-d.y,d.x),q=p-uOa[i].xy; float u=dot(q,d),v=dot(q,n); if(abs(v)>uOb[i].y+0.7) continue; float k=uOc[i].x,vv=abs(v-fWave(u,k))/uOb[i].y,c=fCover(i,u)*(1.0-SS(0.90,1.02,vv)); if(c<0.01) continue; vec2 o=vec2(k*3.17,k*7.31); cr+=left*c*crags(vec2(u*0.80,v*1.10)+o); ridge+=left*c*(gn2(vec2(u*0.16,v*1.05)+o)+0.45*gn2(vec2(u*0.24,v*2.3)+o)); seam+=left*c*exp(-pow((vv-0.93)/0.07,2.0)); left*=1.0-c; hits++; }
  if(left>0.02) cr+=left*crags(w);
  float rag=uLook.z,lumps=cr.x*0.42*(0.35+0.65*rag)+(cr.y-0.2)*0.50*rag*(0.45+0.75*s.z);
  float sd=s.y-0.02-0.11*S01(0.35-cr.y)*rag; vec3 q=foldBack(vec3(p*min(1.0,(FR-0.02)/max(r,1e-3)),clamp(sd,0.01,0.995))),q2=foldBack(vec3(p*min(1.0,(FR-0.02)/max(r,1e-3)),clamp(sd-0.03,0.01,0.995)));
  float f=flour(q),f2=flour(q2),px=uW*dFdx(uv.x); vec3 g=vec3(dFdx(f)/px,dFdy(f)/px,(f-f2)/(0.03*uLook3.z)); float T=f/clamp(length(g),0.35,60.0); if(f<-2.5) T=-3.0; // cm to the nearest edge of this sheet of flour, as thin as it is by now
  float lim=uLook3.x,rough0=(N3(vec3(w*0.9,0.2)).g-0.5)*0.05*(1.0-uLook2.w*0.4); float dry=SS(lim*0.62-0.01,lim*0.92+0.015,T+rough0)*step(0.0005,uLook2.x); float K=max(SS(uLook2.w*1.6+0.02,uLook2.w*0.35,-T),uLook3.y); K=max(K,dry);
  // ---- shape
  vec4 n0=N3(vec3(w*0.62,0.3)),n1=N3(vec3(w*1.9,0.7)); float thin=SS(0.0,0.7,deep),gr=(n0.g-0.5)*0.05+(n1.r-0.5)*0.032; float body=mix(K,1.0,0.35*rag); float h=s.x+lumps*thin*body+gr*SS(0.0,0.25,deep)*mix(0.9*(1.0-uLook.y)*(1.0-uLook.y),1.0,K)*(1.0-0.6*uLook2.y);
  h+=thin*rag*seam*0.10; h+=ridge*0.13*uLook2.y*thin; float puff=fbm2(w*1.1+30.0,3)*0.16+(n1.g-0.5)*0.05+(0.5-abs(gn2(w*2.3+7.0)))*0.05; h+=dry*(puff+0.05)*SS(0.0,0.5,deep)*(0.35+0.65*uLook2.x); float men=exp(-deep/0.10)*(1.0-K)*0.09; h+=men*step(0.004,deep); h+=(1.0-K)*batterSwell(p,deep,uLook.w);
  // ---- colour
  vec3 lab=doughLab(0.0,uLook.x); lab.x+=gn2(w*2.2)*2.0+(N3(vec3(w*1.7,0.1)).g-0.5)*8.0-4.5+lumps*8.0; lab.y+=2.0; lab.z+=1.5; float paler=dry>0.0?0.0:SS(-uLook2.w*0.6-0.02,0.0,T)*(1.0-uLook3.y); lab+=vec3(5.0,-1.0,-6.0)*paler; float sp=S01(uLook.x);
  float speck=dots2(w*4.1+70.0,0.10+0.16*sp,0.07,0.20).x; lab=mix(lab,vec3(38.0,16.0,26.0),speck*S01(uLook.x*1.1)*0.6); float dst=dots2(w*5.1+33.0,0.55*uLook2.z,0.08,0.26).x*SS(0.0,0.5,uLook2.w); lab=mix(lab,vec3(26.0,11.0,13.0),dst*0.85);
  float coc=SS(0.60,0.74,N3(vec3(q.xy*0.055,q.z*0.35+0.2)).r+0.10*(N3(vec3(w*0.5,0.4)).r-0.5))*S01(uLook2.z*4.0)*SS(0.1,0.8,uLook2.w); lab=mix(lab,vec3(46.0,15.0,24.0),coc*0.42);
  vec3 dough=lab2lin(lab),wet=batterCol(p,uWet,deep); vec3 c=exp(mix(log(max(wet,vec3(0.002))),log(max(dough,vec3(0.002))),SS(0.0,1.0,K))); float cav=S01(0.30-cr.y)*rag*K; c*=1.0-0.22*cav;
  vec3 fl=vec3(0.80,0.765,0.685)*(0.93+0.10*(n0.r-0.5)+0.10*(n1.g-0.5)); float edge=dry*(1.0-dry)*4.0; c=mix(c,fl,dry); c=mix(c,vec3(0.60,0.48,0.31),edge*0.30);
  float op=1.0-K; float satin=0.10*uLook.y+0.20*uLook2.y+0.22*uLook.y*(1.0-uLook2.x)*0.4; float ro=mix(mix(0.62,0.50,uLook2.y),0.22,op); oH=vec4(max(h,0.0),0,0,1); oC=vec4(max(c,vec3(0.002)),mix(ro,0.97,dry)); oP=vec4(0.46*(1.0-dry*0.6),mix(satin,0.95,op)*(1.0-dry),op*(1.0-dry),0.0); }`;
const BOWL_SHADE = `${BATTER_SHADE}
void foodShade(inout Surf s,vec2 xz,vec4 c,vec4 pr,vec4 nm,vec3 lp){ float d=smoothstep(0.80,0.95,c.a); s.powder=mix(s.powder,1.0,d); s.spec=mix(s.spec,0.25,d); s.sheen=0.5*d; s.sss=mix(s.sss,vec3(0.30,0.27,0.22),d); s.thin+=0.10*d; s.thinCol=mix(s.thinCol,vec3(0.9,0.8,0.62),d); batter(s,lp,clamp(pr.g/0.95,0.0,1.0)); }`;
// What dough leaves on the glaze: a thin smear with the marks of the spoon in it
const FILM = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
uniform sampler2D uTouch,uOld; uniform float uW; uniform vec4 uLook; uniform vec3 uWet; out vec4 o;
void main(){ vec2 p=(uv-0.5)*uW; vec4 t=textureLod(uTouch,uv,0.0),b=textureLod(uOld,uv,0.0); float r=length(p),a=atan(p.y,p.x); vec2 q=vec2(a*r,r); float st=0.5+0.5*gn2(vec2(q.x*0.35,q.y*2.6)+uLook.w)+0.5*gn2(vec2(q.x*0.9,q.y*6.0)+3.0),bl=fbm2(p*0.6+uLook.w,3); float k=smoothstep(0.02,0.75,t.r); k*=0.22+0.78*smoothstep(0.45,1.25,k*0.62+st*0.42+bl*0.40); k*=0.62; vec3 lab=doughLab(0.0,uLook.x); lab.x-=3.0; vec3 c=mix(uWet,lab2lin(lab),uLook.z); o=mix(b,vec4(c,1.0),k*0.80); o.a=max(b.a,k*0.80); }`;
// Chocolate that has been through flour and dough: a dusting on what looked up, a film of dough where it has been under
const CHOC_IN = CHOCOLATE.replace('void surface(', 'void chocSurface(') + `
uniform float uDusty,uSmear; uniform vec3 uDoughC;
void surface(inout Surf s,in V v){ chocSurface(s,v); s.rough=min(1.0,s.rough+0.16); s.spec*=0.8; vec3 q=v.O+v.aux.z*5.1; float a=N3(q*0.17).r+0.60*(N3(q*0.43+0.4).r-0.5)+0.22*(N3(q*1.0+0.7).r-0.5); float m=smoothstep(0.58-0.10*uSmear,0.88-0.10*uSmear,a)*step(0.01,uSmear); s.albedo=mix(s.albedo,uDoughC*(0.75+0.4*N3(q*1.7).r),m*0.90); s.rough=mix(s.rough,0.6,m); s.sss=mix(s.sss,vec3(0.4,0.3,0.2),m); s.N=normalize(mix(s.N,v.N,m*0.6)); float d=uDusty*smoothstep(0.35,0.75,N3(q*0.3+0.2).r+0.25*(N3(q*1.3).g-0.5)+0.25*v.N.y); s.albedo=mix(s.albedo,vec3(0.70,0.66,0.58),d*0.42); s.rough=mix(s.rough,0.9,d); }`;

export class Bowl {
  constructor(g) {
    this.g = g; const B = BOWL_IN, prof = []; prof.push([0.02, 0.12], [4.6, 0.12], [4.9, 0.0], [5.45, 0.0], [5.6, 0.25], [5.7, 0.62]); for (const [r, y] of [[6.6, 1.05], [7.9, 2.0], [9.0, 3.5], [9.9, 5.4], [10.65, 7.4], [10.98, 8.5], [11.05, 8.95], [10.98, 9.18], [10.74, 9.27], [10.50, 9.14]]) prof.push([r, y]); const out = curveProfile(prof, 5); for (let r = B.r; r > 0; r -= 0.32) out.push([r, wall(r)]); out.push([0.02, B.floor]);
    const geo = lathe(out, 120), cut = out.length; for (let i = 0; i < geo.n; i++) { const o = i * 12, y = geo.v[o + 1], r = Math.hypot(geo.v[o], geo.v[o + 2]), ring = Math.floor(i / 121), inside = ring >= prof.length * 5 - 6; geo.v[o + 8] = Math.max(smooth(8.55, 9.22, y), inside ? 0 : smooth(1.2, 0.5, y) * 0.8); geo.v[o + 9] = !inside && y < 0.60 ? 1 : 0; geo.v[o + 10] = inside ? 1 : 0; }
    this.film = tex2D(512, 512, 'rgba8', { data: new Uint8Array(512 * 512 * 4) }); this.filmFbo = fbo({ color: [this.film] }); // what is left smeared on the glaze: rgb colour, a amount. Paint into it with a pass.
    this.glaze = new Material('glaze', GLAZE, { uniforms: { uFilm: this.film, uFullW: FULL_W } }); this.item = g.r.add(new Item(geo.build(), this.glaze, { name: 'bowl' }));
    const q = g.quality, n = this.n = q > 1 ? 1536 : q ? 1280 : 768; this.maps = new SkinMaps(n, n); this.mat = reliefMaterial('bowlful', BOWL_SHADE, { under: WALL_GLSL + ' float under(vec2 q){ return bowlWall(length(q))-0.30; }', defines: { CRAGS: true, MAXS: q > 1 ? 96 : q ? 72 : 48 }, uniforms: { uCrag: 0.22 } });
    this.full = g.r.add(new Item(reliefBox(FULL_W, 9, FULL_W), this.mat, { name: 'bowlful', visible: false, uniforms: { uH: this.maps.H, uNm: this.maps.N, uCm: this.maps.C, uPm: this.maps.P, uRegionR: [0, 0, 0, 0], uBoxS: [FULL_W, 9, FULL_W, FULL_W / n] } }));
    this.chips = new ShardSet(g.r, 140, 'bowlchips'); this.chips.item.mat = new Material('bowlchips', CHOC_IN, { ...this.chips.mat.opts, vert: this.chips.mat.vert, uniforms: { ...this.chips.mat.uniforms, uDusty: 0, uSmear: 0, uDoughC: [0.45, 0.28, 0.12] } });
    const N = this.sn = 160, d = this.sd = FULL_W / N, fl = () => new Float32Array(N * N); this.S = new Float32Array(N * N * 4); this.sTex = tex2D(N, N, 'rgba16f'); this.f0 = fl(); this.fTex = tex2D(N, N, 'r16f'); this.t8 = new Uint8Array(N * N); this.touchTex = tex2D(N, N, 'r8'); this.old = tex2D(512, 512, 'rgba8'); this.oldFbo = fbo({ color: [this.old] });
    // per cell: wall height, dough (cm), air in the flour (cm), dry flour before the first fold (cm, loose), height of the uncut dough, torn, been touched, a fixed unevenness
    Object.assign(this, { wl: fl(), th: fl(), air: fl(), loose: fl(), top: fl(), tear: fl(), been: fl(), un: fl() }); this.cells = []; const R = rng(77), ph = Array.from({ length: 14 }, () => [R.range(-3, 3), R.range(-3, 3), R() * 6.283]); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i, x = (i + 0.5) * d - FULL_W / 2, z = (j + 0.5) * d - FULL_W / 2, r = Math.hypot(x, z); this.wl[o] = wall(r); let u = 0; for (const [a, b, c] of ph) u += Math.sin(a * x + b * z + c); this.un[o] = u / 5.3 * 0.7 + (R() - 0.5) * 0.16; if (r < 10.1 && i > 0 && j > 0 && i < N - 1 && j < N - 1) this.cells.push(o); } this.cells = new Int32Array(this.cells);
    this.A = new Float32Array(OPS * 4); this.B = new Float32Array(OPS * 4); this.C = new Float32Array(OPS * 4); this.p = fullProgram('bowl/dough', PAINT); this.pf = fullProgram('bowl/film', FILM); this.left = 0; this.ops = []; this.pieces = []; this.reset(); this.place(BOWL);
  }
  /** Stand the bowl somewhere and turn it. What is in it comes along. */
  place(pos, yaw = 0) { this.pos = pos.slice(); this.yaw = yaw; this.model = m4.trs(pos, quat.axis([0, 1, 0], yaw)); this.item.model = this.full.model = this.chips.item.model = this.model; this.full.uniforms.uInv = this.inv = m4.inv(this.model); const c = [pos[0], pos[1] + 4.5, pos[2], 13]; this.item.bound = this.full.bound = this.chips.item.bound = c; }
  local(p) { return m4.point(this.inv, p); } world(x, y, z) { return m4.point(this.model, [x, y, z]); }
  empty() { this.full.visible = false; this.chips.xf.fill(0); this.chips.upload(); this.left = 0; gl.bindTexture(gl.TEXTURE_2D, this.film.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(512 * 512 * 4)); gl.bindTexture(gl.TEXTURE_2D, null); }

  // ---------------------------------------------------------------- what is in it, as numbers
  /** Forget everything about the last batch's dough (the picture stays until somebody paints it). */
  reset() { for (const a of [this.th, this.air, this.loose, this.tear, this.been, this.f0, this.top]) a.fill(0); this.ops = []; this.pieces = []; this.folded = 0; this.under = 1; this.over = 0; this.lim = 0; this.stirred = false; this.dirty = false; this.moving = 0; this.scoops = 0; this.batch = null; this.live = false; this._cutting = this._quiet = false; this.op = null; this.carry = 0; this.column = 3.2; this._pt = 9; }
  /** Keep whatever is smeared on the glaze already, and add to it from now on. */
  keepFilm() { this._copy = this._copy || fullProgram('bowl/copy', 'uniform sampler2D uSrc; out vec4 o; void main(){ o=textureLod(uSrc,uv,0.0); }'); pass(this._copy, this.oldFbo, { uSrc: this.film }); }
  /** Sugar, butter and egg, whisked: a level pool, ready for the flour. */
  wet(batch, ml = WET_ML) {
    this.full.mat = this.mat; this.reset(); this.batch = batch; const w = this.wl, C = this.cells, a = this.sd * this.sd; let lo = 0.9, hi = 8; for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; let v = 0; for (const o of C) if (m > w[o]) v += (m - w[o]) * a; if (v > ml) hi = m; else lo = m; } for (const o of C) this.th[o] = Math.max(0, lo - w[o]); this.level = lo;
    this.chips.fill(batch.pieces); this.keepFilm(); this.full.visible = this.chips.item.visible = this.item.visible; this.upF(); this.repaint();
  }
  cell(x, z) { const n = this.sn, i = Math.floor((x / FULL_W + 0.5) * n), j = Math.floor((z / FULL_W + 0.5) * n); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; }
  xz(o) { const n = this.sn, i = o % n; return [(i + 0.5) * this.sd - FULL_W / 2, ((o - i) / n + 0.5) * this.sd - FULL_W / 2]; }
  /** Height of whatever is in the bowl at a spot (bowl cm), or the bowl's own wall where there is nothing. */
  at(x, z) { const o = this.cell(x, z); return o < 0 ? wall(Math.hypot(x, z)) : this.wl[o] + this.th[o] + this.air[o] + this.loose[o]; }
  /** How much is under a spot, cm. */
  depth(x, z) { const o = this.cell(x, z); return o < 0 ? 0 : this.th[o] + this.air[o] + this.loose[o]; }
  /** Millilitres of dough in the bowl, not counting air. */
  volume() { let v = 0; for (const o of this.cells) v += this.th[o] + this.loose[o] / LOFT; return v * this.sd * this.sd; }
  /** Call f(cell, x, z) for every cell within r of a spot. */
  near(x, z, r, f) { const n = this.sn, d = this.sd, h = FULL_W / 2, i0 = Math.max(1, Math.floor((x - r + h) / d)), i1 = Math.min(n - 2, Math.ceil((x + r + h) / d)), j0 = Math.max(1, Math.floor((z - r + h) / d)), j1 = Math.min(n - 2, Math.ceil((z + r + h) / d)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * n + i, (i + 0.5) * d - h, (j + 0.5) * d - h); }

  // ---------------------------------------------------------------- flour and chocolate arrive
  /** Let ml of loose flour fall round (x, z). It lands where it lands and then slides (see step). */
  flour(x, z, ml, r = 2) { let s = 0; const W = []; this.near(x, z, r * 2, (o, a, b) => { const q = ((a - x) ** 2 + (b - z) ** 2) / (r * r), k = Math.exp(-q * 1.4) * (1 + 0.5 * this.un[o]); if (k > 0.02 && Math.hypot(a, b) < 9) { W.push(o, k); s += k; } }); if (!s) return; const k = ml / (s * this.sd * this.sd); for (let i = 0; i < W.length; i += 2) this.loose[W[i]] += W[i + 1] * k; this.moving = 1.2; this.dirty = true; }
  /** The first stroke: from here on flour and mix are one thing, and where the flour lay is what the folds carry about. */
  stir() {
    if (this.stirred) return; this.stirred = true; let v = 0, a = 0; for (const o of this.cells) { const l = this.loose[o], t = this.th[o] + l; if (t > 0.3) { v += t; a++; } this.f0[o] = t > 0.02 ? l / t : 0; this.th[o] += l / LOFT; this.air[o] += l * (1 - 1 / LOFT); this.loose[o] = 0; } this.column = clamp(v / Math.max(a, 1), 2.4, 4.6);
    // outside the pile the map still needs a value: the nearest rim, so that nothing grey bleeds in
    for (const p of this.pieces) if (p.in) { const T = Math.max(0.2, this.depth(p.x, p.z)); p.s = clamp((p.y - wall(Math.hypot(p.x, p.z))) / T, 0.03, 1); p.b = { x: p.x, z: p.z, s: p.s, q: p.q.slice() }; } this.upF(); this.measure();
  }
  /** Drop piece i in at a spot. It stays where it lies until a fold takes it. */
  land(i, x, z, q, sink = 0.35) { const c = this.batch.pieces[i], y = this.at(x, z) + c.thick * (0.5 - sink); const p = this.pieces[i] = { in: true, i, x, z, y, s: 1, q, c, b: null, sink }; if (this.stirred) { p.s = 1; p.b = { x, z, s: 0.98, q: q.slice() }; } this.show(p); this.chips.upload(); return p; }

  // ---------------------------------------------------------------- folding
  /** Start a pull at (x, z), towards (dx, dz). */
  pull(x, z, dx, dz) { this.stir(); if (this.ops.length >= OPS) this.forgetOne(); const l = Math.hypot(dx, dz) || 1, o = newOp(x, z, dx / l, dz / l, (this.ops.length * 1.93 + this.batch.seed % 91 * 0.37 + this.folded * 0.71) % 60, 2.9); o.turn = 3.6 + 0.8 * Math.sin(o.seed * 5.1); this.ops.push(o); this.op = o; this.carry = 0; return o; }
  /** The map holds so many folds. Drop the one that did least. */
  forgetOne() { let k = 0, b = 1e9; this.ops.forEach((o, i) => { const q = o.L * (1 + i * 0.05); if (i < this.ops.length - 2 && q < b) { b = q; k = i; } }); this.ops.splice(k, 1); }
  /** Move the spoon by ds along the pull, to (x, z). dig 0..1: how deep. Everything it takes away it puts somewhere. */
  plough(x, z, ds, dig = 1) {
    const o = this.op, { dx, dz } = o, { th, air, wl, tear, been, un } = this, W = []; let pool = 0, pa = 0, sw = 0; const st = this.stiff, R = 4.1;
    this.near(x, z, R, (c, a, b) => { const qx = a - x, qz = b - z, u = qx * dx + qz * dz, v = -qx * dz + qz * dx, f = Math.exp(-Math.pow(Math.abs(v - 0.15) / 1.45, 4)) * Math.exp(-(u * u) / 0.8); if (f > 0.02) { const k = Math.min(0.75, f * ds * 2.4 * dig), fl = 0.10 + 0.10 * (un[c] + 0.5), m = Math.max(0, th[c] - fl) * k, e = air[c] * k; th[c] -= m; air[c] -= e; pool += m; pa += e * 0.55; tear[c] = Math.min(1, tear[c] + f * ds * 1.2); }
      const r = Math.hypot(a, b); if (r > 9.4) return; const room = smooth(9.2, 7.0, r) * smooth(6.4, 4.4, wl[c] + th[c] + air[c]); let k = 0.62 * Math.exp(-(((v - 2.55) / 0.85) ** 2) - ((u + 0.2) / 1.3) ** 2) + 0.24 * Math.exp(-(((v + 2.35) / 0.65) ** 2) - (u / 1.2) ** 2) + 0.26 * Math.exp(-((v / 1.7) ** 2) - ((u - 1.9) / 0.85) ** 2); k *= room * Math.max(0.05, 1 + (0.4 + 1.3 * st) * un[c]); if (k > 0.004) { W.push(c, k); sw += k; if (k > 0.2) tear[c] = Math.min(1, tear[c] + ds * 0.7); } });
    const A = this.sd * this.sd, take = Math.min(pool * 0.34, Math.max(0, (12 + 34 * st) / A - this.carry)); this.carry += take; pool -= take; if (sw > 0) { const k = pool / sw, e = pa / sw; for (let i = 0; i < W.length; i += 2) { th[W[i]] += W[i + 1] * k; air[W[i]] += W[i + 1] * e; } } else this.near(x, z, 1, c => { th[c] += pool / 60; }); this.moving = Math.max(this.moving, 0.9); this.dirty = true;
  }
  /** Lay what the spoon carries over what is in front of it. k: share of it to put down now. */
  lay(x, z, k) { const o = this.op, { dx, dz } = o, W = []; let s = 0; const m = this.carry * k; if (m <= 0) return; this.near(x, z, 3.6, (c, a, b) => { const qx = a - x, qz = b - z, u = qx * dx + qz * dz, v = -qx * dz + qz * dx; const r = Math.hypot(a, b); if (r > 8.4) return; const e = Math.hypot((u + 0.2) / 1.7, (v - 0.2) / 2.3), f = smooth(1.12 + 0.22 * this.un[c], 0.55, e) * smooth(8.4, 6.6, r) * (1 + 0.5 * this.un[c]); if (f > 0.01) { W.push(c, f); s += f; } }); if (!s) return; this.carry -= m; for (let i = 0; i < W.length; i += 2) { this.th[W[i]] += W[i + 1] * m / s; this.tear[W[i]] = Math.min(1, this.tear[W[i]] + W[i + 1] * k * 0.6); } this.moving = 0.9; this.dirty = true; }
  /** The pull is over. q: how much of a proper fold it was, 0..1. */
  done(q) { const o = this.op; if (!o) return; if (this.carry > 0) { this.lay(o.x + o.dx * (o.L - 3.6), o.z + o.dz * (o.L - 3.6), 1); if (this.carry > 0) { this.th[this.cell(0, 0)] += this.carry; this.carry = 0; } } this.op = null; this.folded += q; for (const p of this.pieces) if (p.b) { this.carryPiece(p, o); p.b = { x: p.x, z: p.z, s: p.s, q: p.q.slice() }; } this.count(); if (!this._quiet) this.measure(); this.dirty = true; }
  /** The numbers the batch keeps, for n folds. */
  count(live = 0) { const n = this.folded + live, b = this.batch; this.under = Math.min(this.under, underAt(n)); this.over = Math.max(this.over, overAt(n)); if (b) { b.folds = Math.round(this.folded); b.under = this.under; b.over = this.over; } }
  /** 0 a wet mix .. 1 stiff dough */
  get stiff() { return smooth(-1, 13, this.folded) * 0.85 + 0.15 * this.over; }
  /** How thin does a sheet of flour have to be now to be wet through? Ask a few hundred bits of flour how far they are from the edge of their sheet, and let the right share of them stay dry. */
  measure(N = 520) {
    if (!this.stirred) { this.lim = this.limTo = 0; return; } const R = rng(911), T = []; const phi = p => { const o = this.cell(p.x, p.z), f = o < 0 ? 0 : this.f0[o]; return f < 0.004 ? -3 : (p.s - 1 + f) * this.column; }, at = (x, z, s) => phi(back(this.ops, { x, z, s })); if (this.under <= 0.0005) { this.limTo = 9; return; }
    for (let i = 0; i < N; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * (FOLD_R - 0.1), x = r * Math.cos(a), z = r * Math.sin(a), s = 0.03 + 0.965 * R(), f = at(x, z, s); if (f <= 0) continue; const e = 0.03, g = Math.hypot((at(x + e, z, s) - f) / e, (at(x, z + e, s) - f) / e, (f - at(x, z, s - 0.03 * (s > 0.06 ? 1 : -1))) / (0.03 * this.column)); T.push(f / clamp(g, 0.35, 60)); }
    T.sort((a, b) => b - a); this.flourShare = T.length / N; this.limTo = T.length ? T[clamp(Math.floor(this.under * T.length), 0, T.length - 1)] : 9; if (this.under > 0.985) this.limTo = 0;
  }
  /** What share of the dough is flour nobody has wetted yet, and how much flour there is in all. For checking, not for playing. */
  census(N = 20000) { const R = rng(5), phi = p => { const o = this.cell(p.x, p.z), f = o < 0 ? 0 : this.f0[o]; return f >= 0.004 && p.s > 1 - f; }; let a = 0, b = 0; for (let i = 0; i < N; i++) { const t = R() * 6.283, r = Math.sqrt(R()) * FOLD_R, p = { x: r * Math.cos(t), z: r * Math.sin(t), s: R() }; if (phi(p)) a++; if (phi(back(this.ops, { ...p }))) b++; } return { before: a / N, after: b / N, volume: this.volume(), under: this.under }; }
  carryPiece(p, o) { const f = forth(o, { x: p.b.x, z: p.b.z, s: p.b.s }); let { x, z, s } = f; let q = p.b.q; if (f.rx) q = quat.mul(quat.axis([o.dx, 0, o.dz], f.rx * Math.PI / 4), q); if (f.rz) q = quat.mul(quat.axis([o.dz, 0, -o.dx], f.rz * Math.PI / 4), q);
    if (p.c.lead) { const n = this.folded + (this.op ? 0.5 : 0); if (n < 2.6) { s = 0.99; q = p.b.q; } else s = Math.min(s, lerp(0.99, 0.42, smooth(2.6, 3.8, n))); } p.x = x; p.z = z; p.s = s; p.q = quat.norm(q); }
  show(p) {
    if (this.stirred) { for (let k = 0; k < 6 && !this._cutting && this.depth(p.x, p.z) < 0.5 && Math.hypot(p.x, p.z) > 1; k++) { p.x *= 0.95; p.z *= 0.95; } const w = wall(Math.hypot(p.x, p.z)), T = this.depth(p.x, p.z), t = p.c.thick; p.y = Math.max(w + t * 0.55, Math.min(w + p.s * T + (p.s > 0.9 ? t * 0.25 : 0), w + T + t * 0.22)); } this.chips.set(p.i, [p.x, p.y, p.z], p.q, p.gone ? 0 : 1);
  }

  // ---------------------------------------------------------------- time
  /** Things that are piled too steeply slide. Dry flour slides fast; dough gives slowly and keeps a steeper face the stiffer it is. */
  slump(dt) {
    const { th, air, loose, wl, un, cells: C, sn: n, sd: d, tear } = this, dry = !this.stirred; let mv = 0; this._it = (this._it || 0) + 1; const st = this.stiff, rnd = dry ? 0 : Math.min(0.1, dt * lerp(14, 5, st)), lim0 = (dry ? 0.50 : lerp(0.16, 0.86, st)) * d, rate = dry ? 0.24 : Math.min(0.24, dt * lerp(9, 2.6, st)), D = this._it & 1 ? [1, n] : [n + 1, n - 1], dl = this._it & 1 ? 1 : 1.414;
    for (let q = 0; q < C.length; q++) { const a = C[q], ta = th[a] + air[a] + loose[a]; for (const e of D) { const b = a + e, tb = th[b] + air[b] + loose[b]; if (ta + tb < 0.01) continue; let g = wl[a] + ta - wl[b] - tb; const lim = lim0 * dl * (1 + 0.55 * un[a]); const ag = Math.abs(g), s = g > 0 ? a : b, t = g > 0 ? b : a; let m = Math.max(0, ag - lim) * rate + ag * rnd; if (m < 1e-6) continue; if (dry) { m = Math.min(m, loose[s] * 0.45); if (m <= 0) continue; loose[s] -= m; loose[t] += m; } else { const T = th[s] + air[s]; m = Math.min(m, T * 0.3); if (m <= 1e-5) continue; const k = m / T, x = th[s] * k, y = air[s] * k; th[s] -= x; th[t] += x; air[s] -= y; air[t] += y; } mv = Math.max(mv, m); } }
    if (!dry) { const k = Math.pow(0.5, dt / lerp(1.2, 14, st)), au = Math.pow(lerp(0.86, 0.999, this.under), dt * (this.op ? 6 : 1)); for (let q = 0; q < C.length; q++) { tear[C[q]] *= k; air[C[q]] *= au; } } return mv;
  }
  /** Once a frame. Does nothing when nothing is moving. */
  step(dt) {
    if (this.moving > 0) { this.moving -= dt; const dry = !this.stirred, k = dry ? 5 : 2; let mv = 0; for (let i = 0; i < k; i++) mv = Math.max(mv, this.slump(dt / k)); this.dirty = true; if (dry && mv > 0.0015) this.moving = Math.max(this.moving, 0.1); if (dry) for (const p of this.pieces) if (p && p.in) p.y = Math.max(p.y, Math.min(p.y + dt * 3, this.at(p.x, p.z) - p.c.thick * 0.9)); }
    if (this.limTo !== undefined && Math.abs(this.limTo - this.lim) > 1e-4) { this.lim += (this.limTo - this.lim) * (1 - Math.pow(0.5, dt / 0.16)); this.dirty = true; }
    this._pt += dt; if (this.g.noDraw) return; if (this.dirty && this.batch && this._pt >= (this.g.quality > 1 ? 0.012 : 0.030)) this.repaint();
  }
  /** Paint now whatever has changed. */
  flush() { if (this.dirty && this.batch) this.repaint(); }
  upF() { gl.bindTexture(gl.TEXTURE_2D, this.fTex.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.sn, this.sn, gl.RED, gl.FLOAT, this.f0); gl.bindTexture(gl.TEXTURE_2D, null); }
  repaint() {
    const b = this.batch, n = this.sn, S = this.S, { th, air, loose, wl, tear, been, top, t8 } = this; this._pt = 0; this.dirty = false; if (!this.stirred) { for (const o of this.cells) this.f0[o] = loose[o] > 0.004 ? loose[o] / (th[o] + loose[o]) : 0; this.upF(); }
    for (const o of this.cells) { const T = th[o] + air[o] + loose[o], k = o * 4; S[k] = wl[o] + T - 0.28 * Math.exp(-T / 0.09); S[k + 1] = top[o] > 0 ? clamp(T / top[o]) : 1; S[k + 2] = tear[o]; S[k + 3] = T; if (T > 0.1) been[o] = 1; t8[o] = been[o] * 255; }
    const up = (t, f, y, d) => { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, f, y, d); }; up(this.sTex, gl.RGBA, gl.FLOAT, S); up(this.touchTex, gl.RED, gl.UNSIGNED_BYTE, t8); gl.bindTexture(gl.TEXTURE_2D, null); packOps(this.ops, this.A, this.B, this.C);
    const N = this.stirred ? this.folded + (this.op ? clamp(this.op.L / 9) * 0.8 : 0) : 0, rag = smooth(0.0, 4.5, N) * lerp(1, 0.22, this.over), wet = lookOf(b.butter.brown).wet, seed = (b.seed % 97) * 0.13, look = [b.butter.brown, b.gloss, rag, seed]; this.mat.uniforms.uCrag = 0.24 * rag * lerp(1, 0.5, this.over);
    pass(this.p, this.maps.f, { uS: this.sTex, uF: this.fTex, uW: FULL_W, uPx: 1 / n, uWet: wet, uLook: look, uLook2: [this.under, this.over, b.dust, 0.05 + 0.028 * N * N], uLook3: [this.lim, smooth(4, 11, N), this.column, 0], uOa: this.A, uOb: this.B, uOc: this.C, uOn: this.ops.length }); this.maps.finish(FULL_W, FULL_W);
    pass(this.pf, this.filmFbo, { uTouch: this.touchTex, uOld: this.old, uW: FULL_W, uLook: [b.butter.brown, b.gloss, smooth(1, 7, N), seed], uWet: wet }); this.stick();
  }
  /** Put the chocolate where the folds have carried it. */
  stick() { const u = this.chips.item.mat.uniforms; u.uDusty = this.pieces.length && !this.stirred ? 0.35 : 0.55 * this.under * smooth(0, 1, this.under); u.uSmear = smooth(1, 9, this.folded); for (const p of this.pieces) { if (!p || !p.in) continue; if (this.op && p.b) this.carryPiece(p, this.op); this.show(p); } this.chips.upload(); }

  // ---------------------------------------------------------------- the dough, once there is dough
  /** Fill the bowl with finished dough, minus the lumps already taken. If this very dough was folded here, it is left exactly as it is. */
  dough(batch) {
    if (this.live && this.batch === batch && this.scoops === batch.lumps.length) { this.full.visible = this.chips.item.visible = this.item.visible; return; }
    const old = batch.under, ov = batch.over, fo = batch.folds, R = rng(batch.seed ^ 0xb0b1); this.wet(batch); this.live = true; for (let k = 0; k < 9; k++) { const a = R() * 6.283, r = R() * 3.4; this.flour(Math.cos(a) * r, Math.sin(a) * r, FLOUR_ML * LOFT / 9, 2.6); } for (let k = 0; k < 24; k++) this.slump(0.02);
    batch.pieces.forEach((c, i) => { const a = R() * 6.283, r = c.lead ? 1.5 : Math.sqrt(R()) * 6.2; this.land(i, Math.cos(a) * r, Math.sin(a) * r, quat.norm([R() - 0.5, R() - 0.5, R() - 0.5, R() - 0.5])); });
    const N = clamp(Math.round(fo) || 11, 1, 30); let th = 1.57 + R.range(-0.2, 0.2); for (let k = 0; k < N; k++) { const dx = Math.cos(th), dz = Math.sin(th), off = R.range(-1.7, 1.7), x = -dx * 5.4 - dz * off, z = -dz * 5.4 + dx * off, o = this.pull(x, z, dx, dz); const shape = k < 2 || k >= N - 7; for (let u = 0; u < 11.2; u += 0.8) { o.L = u + 0.8; if (shape) { this.plough(x + dx * o.L, z + dz * o.L, 0.8, lerp(0.25, 1, smooth(6.6, 2.8, x * dx + z * dz + o.L))); this.slump(0.033); } } o.soft = 1.4; o.roll = 2.4; this._quiet = true; this.done(1); if (shape) for (let u = 0; u < 14; u++) this.slump(0.05); th += 0.873 + R.range(-0.12, 0.12); }
    this.folded = fo || 11; this.under = batch.under = old; this.over = batch.over = ov; batch.folds = fo; this.measure(900); this.lim = this.limTo; for (let k = 0; k < 6; k++) this.slump(0.08); for (const o of this.cells) this.tear[o] *= 0.4; this.moving = 0; this._quiet = false; this.left = DOUGH_G;
    const rest = !batch.lumps.length && batch.left > 0 && batch.left < DOUGH_G - 1; if (rest) this.gather(batch.left, R); batch.lumps.map(l => l.mass).forEach((m, k) => { const a = k * 2.4 + 1.2; this.scoop(Math.cos(a) * 3.4, Math.sin(a) * 3.4, m, false); }); this.scoops = batch.lumps.length; this.repaint();
  }
  /** What was left in the bowl after the last tray, scraped together into one heap: `left` grams of it, with the chocolate nobody has eaten. */
  gather(left, R) {
    const { th, air, wl, un, tear, top, been, cells: C } = this, A = this.sd * this.sd, a = R() * 6.283, hx = Math.cos(a) * 1.3, hz = Math.sin(a) * 1.3; let v = 0; for (const o of C) { v += th[o]; if (th[o] > 0.1) been[o] = 1; } const V = v * A * left / DOUGH_G, P = Array.from(C, o => this.xz(o));
    const lump = (q, i, o) => { const x = P[i][0] - hx, z = P[i][1] - hz, an = Math.atan2(z, x), r = Math.hypot(x, z) / (q * (1 + 0.10 * Math.sin(an * 2 + a) + 0.07 * Math.sin(an * 3 + 2) + 0.05 * Math.sin(an * 7 + a) + 0.10 * un[o])); return r < 1 ? Math.max(0, wall(Math.hypot(hx, hz)) - wl[o] + q * 0.62 * Math.pow(1 - Math.pow(r, 2.4), 0.6) * (1 + 0.22 * un[o])) : 0; };
    let lo = 0.8, hi = 9; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; let s = 0; C.forEach((o, i) => { s += lump(m, i, o); }); if (s * A > V) hi = m; else lo = m; } C.forEach((o, i) => { const T = lump(hi, i, o); th[o] = T; air[o] = 0; top[o] = T; tear[o] = T > 0 ? 0.55 : 0; }); for (let k = 0; k < 5; k++) this.slump(0.05);
    this.left = left; this.gone(); for (const p of this.pieces) { if (!p || p.gone) continue; const t = R() * 6.283, r = Math.sqrt(R()) * hi * 0.72; p.x = hx + Math.cos(t) * r; p.z = hz + Math.sin(t) * r; p.s = 0.45 + 0.55 * R(); }
  }
  /** Chocolate that is not in the bowl any more. */
  gone() { const b = this.batch, used = new Set([...(b && b.used || []), ...(b ? b.lumps : []).flatMap(l => l.pieces.map(p => p[0]))]); for (const p of this.pieces) if (p) p.gone = used.has(p.i) || this.left < 0.5; }
  /** Take about `mass` grams at (x, z) in the bowl's own cm. The hollow stays. Returns {mass, r, y}: what came away, how wide, and how deep the hollow goes. */
  scoop(x, z, mass, paint = true) {
    const { th, air, wl, un, tear, top } = this, A = this.sd * this.sd; if (!this._cutting) { let v = 0; for (const o of this.cells) { top[o] = th[o] + air[o]; v += th[o]; } this.perG = v * A / Math.max(1, this.left); this._cutting = true; } // millilitres to the gram, so that the last gram empties the bowl
    const want = Math.min(mass, this.left), V = want * this.perG; let R = Math.cbrt(want / 1.16 * 0.62) * 1.12, got = 0, y = 0; const rim = Math.hypot(x, z); if (rim > 7) { x *= 7 / rim; z *= 7 / rim; }
    for (let g = 0; g < 9; g++) { const L = []; this.near(x, z, R * 1.6, (o, a, b) => { const px = a - x, pz = b - z, an = Math.atan2(pz, px), r = Math.hypot(px, pz) / (R * (1 + 0.11 * Math.sin(an * 3 + x * 5) + 0.07 * Math.sin(an * 7 + z * 3) + 0.10 * un[o])); if (r < 1.5) L.push(o, r); });
      const vol = dy => { let v = 0; for (let i = 0; i < L.length; i += 2) { const o = L[i], r = L[i + 1]; if (r > 1.1) continue; const T = th[o] + air[o], keep = Math.max(0, dy + R * 1.0 * Math.pow(r, 3.0) + 0.10 * un[o] - wl[o]); if (keep < T) v += th[o] * (1 - keep / T); } return v * A; };
      if (vol(-3) < V && g < 8) { R *= 1.22; continue; } let lo = -3, hi = 9; for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (vol(m) > V * 1.06) lo = m; else hi = m; } y = hi; let rimv = 0; const E = [];
      for (let i = 0; i < L.length; i += 2) { const o = L[i], r = L[i + 1], T = th[o] + air[o]; if (r <= 1.1) { let keep = Math.max(0, y + R * Math.pow(r, 3.0) + 0.10 * un[o] - wl[o]); if (keep < 0.07) keep = 0; if (keep < T) { const k = keep / T; got += th[o] * (1 - k); th[o] *= k; air[o] *= k; tear[o] = 1; } } if (r > 0.86 && r < 1.35 && T > 0.4) { const k = Math.exp(-(((r - 1.04) / 0.11) ** 2)) * Math.max(0, 0.45 + 1.5 * un[o]); if (k > 0.03) { E.push(o, k); rimv += k; } tear[o] = Math.max(tear[o], Math.exp(-(((r - 1.0) / 0.2) ** 2))); } }
      got *= A; const spare = Math.max(0, got - V); if (rimv > 0 && spare > 0) { const k = Math.min(0.55, spare / A / rimv); for (let i = 0; i < E.length; i += 2) { th[E[i]] += E[i + 1] * k; top[E[i]] = Math.max(top[E[i]], th[E[i]]); } got -= k * rimv * A; } break; }
    this.left = Math.max(0, this.left - want); this.scoops++; if (this.left < 0.5) for (const o of this.cells) th[o] = air[o] = 0; this.gone(); for (const p of this.pieces) { if (!p) continue; if (this.depth(p.x, p.z) < 0.35 && p.s > 0.2) p.s = 0.2; } if (paint) this.repaint(); return { mass: got / this.perG, r: R, y };
  }
  visible(on) { this.item.visible = on; this.full.visible = this.chips.item.visible = on && this.full.visible; }
}
