// tray.js: a tray of dough as physics. One height field for the whole tray, so cookies that touch truly merge.
// Units: cm, degrees C, and oven seconds (not wall-clock seconds). The equations and constants are in dough.js.
import { gl, caps, tex2D, fbo, pass, fullProgram, PingPong, Program, bindFbo, emptyVAO, chunk, freeFbo } from '../core/gl.js';
import { rng } from '../core/mathx.js';
import { D, KMAX, DOUGH, factors } from './dough.js';

export const TRAY_W = 36, TRAY_D = 27;

const num = (v) => { const s = String(+v); return /[.e]/.test(s) ? s : s + '.0'; };
const CONST = Object.entries(D).map(([k, v]) => `#define c_${k} ${num(v)}\n`).join('') + `#define c_KMAX ${num(KMAX)}\n`;

chunk('tray', `
#include <hash>
${CONST}
uniform vec2 uSize;   // tray extent in cm
uniform vec2 uPx;     // 1/resolution
uniform float uDx;    // cell size in cm
#define S01(x) clamp(x,0.0,1.0)
#define SS(a,b,x) smoothstep(a,b,x)
`);

// State. A: thickness, mobility, yield, 1+gas   D: displacement this tick   B: core T, surface T, set, body dryness
//        C: top brown, bottom brown, crust strain, gas   E: skin dryness, highest puff, lump id, wetness when salted   M: where this bit of dough came from
const STAMP_FS = `
#include <tray>
#include <noise>
uniform sampler2D uA,uB,uC,uE; uniform vec4 uBall; uniform vec4 uBall2; uniform vec4 uBall3; // x z r h | seed T id rough | squash axis, amount
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oE;
void main(){
  oA=texelFetch(uA,ivec2(gl_FragCoord.xy),0); oB=texture(uB,uv); oC=texture(uC,uv); oE=texture(uE,uv);
  vec2 p=(uv-0.5)*uSize-uBall.xy; float sd=uBall2.x, k=uBall2.w; vec2 ax=vec2(cos(uBall3.x),sin(uBall3.x)); p=p+ax*dot(p,ax)*(1.0/(1.0+uBall3.y)-1.0); p*=sqrt(1.0+uBall3.y);
  float j=clamp((k-1.0)*1.4,0.0,1.0); k=min(k,1.6); // rough above 1: torn off by hand, no two alike
  float ang=atan(p.y,p.x); vec2 a=vec2(cos(ang),sin(ang));
  float R=uBall.z*(1.0+(0.05*gn2(a*1.3+sd)+0.035*(1.0-0.7*j)*gn2(a*3.6+sd*3.1))*(0.4+k)+j*(0.17*gn2(a*0.8+sd*1.7)+0.12*gn2(a*2.1+sd*5.3))); float r=length(p)/R;
  float dome=r<1.0?pow(1.0-pow(r,mix(2.5,2.1,j)),mix(0.56,0.60,j)):0.0;
  float rough=k*uBall.w*(0.085*fbm2(p*1.15+sd*7.0,3)+0.05*(0.5-abs(gn2(p*vec2(0.7,1.9)+sd*2.0))));
  if(j>0.0){ vec2 q=p/R; for(int i=0;i<4;i++){ float t=sd*2.7+float(i)*1.9+1.3*sin(sd*9.1+float(i)*4.7),c=0.05+0.45*fract(sd*3.71+float(i)*0.618),m=0.35+0.9*fract(sd*5.13+float(i)*0.377); float f=1.06-m*max(0.0,dot(q,vec2(cos(t),sin(t)))-c)*1.25; float e=clamp(0.5+0.5*(f-dome)/0.10,0.0,1.0); dome=mix(dome,mix(f,dome,e)-0.10*e*(1.0-e),j*step(0.001,dome)); } // where it came away: slanting faces with soft edges
    rough+=j*uBall.w*(0.16*fbm2(p*0.62+sd*3.0,2)+0.11*(0.45-abs(gn2(p*1.35+sd*4.0)))); }
  float h=max(0.0,uBall.w*dome+rough*smoothstep(0.0,0.35,dome));
  if(h>0.01){ if(oA.x<0.01){ oB=vec4(uBall2.y,uBall2.y,0.0,0.0); oC=vec4(0.0); oE=vec4(0.0,0.0,uBall2.z,0.0); } oA.x+=h; }
}`;

const PREP_FS = `
#include <tray>
uniform sampler2D uA,uB,uC; uniform vec4 uF; // mk, yk
layout(location=0) out vec4 oA; layout(location=1) out vec4 oD;
void main(){ float h=texelFetch(uA,ivec2(gl_FragCoord.xy),0).x; vec4 b=texture(uB,uv); float s=1.0-b.z;
  float m=uF.x*c_M*SS(c_Tm0,c_Tm1,b.x)*exp(c_thin*(clamp(b.x,30.0,90.0)-40.0))*s*s*s; float ty=uF.y*(c_yraw+(c_ymelt-c_yraw)*SS(20.0,c_Tm1,b.x))*(1.0+3.0*b.z);
  oA=vec4(h,m,ty,1.0+texture(uC,uv).w); oD=vec4(0.0); }`;

// dough creeping under its own weight: a Bingham fluid in a thin layer
const FLOW_FS = `
#include <tray>
uniform sampler2D uA,uD,uHet; uniform float uDt;
layout(location=0) out vec4 oA; layout(location=1) out vec4 oD;
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy),mx=textureSize(uA,0)-1; vec4 a=texelFetch(uA,c,0); float Hc=a.x*a.w,dh=0.0; vec2 q=vec2(0); float hc=texelFetch(uHet,c,0).r;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; ivec2 u=clamp(c+ivec2(i,j),ivec2(0),mx); vec4 n=texelFetch(uA,u,0); if(n.x<=0.0&&a.x<=0.0) continue;
    float dH=n.x*n.w-Hc; vec4 up=dH>0.0?n:a; if(up.x<=0.0) continue; float L=(i!=0&&j!=0)?1.41421356:1.0; float het=0.5*(hc+texelFetch(uHet,u,0).r);
    float slope=abs(dH)/(uDx*L); float ex=max(0.0,slope-up.z/max(up.x,0.05))/max(slope,1e-4); float K=min(up.y*het*up.x*up.x*up.x,c_KMAX);
    float f=((L>1.2)?(1.0/6.0):(4.0/6.0))*K*ex*dH; dh+=f; q-=0.5*f*vec2(i,j); }
  float k=uDt/(uDx*uDx); a.x=max(0.0,a.x+dh*k); oA=a; oD=texelFetch(uD,c,0)+vec4(q*k*uDx/max(a.x,0.08),0.0,0.0); }`;

// heat, water, gas, crust, colour
const REACT_FS = `
#include <tray>
#include <noise>
uniform sampler2D uA,uD,uB,uC,uE; uniform float uDt; uniform vec4 uEnv; // tray T, air T, _, cooling 0/1
uniform vec4 uG; // gas, set, brown, skin
uniform vec4 uHot; // hot corner direction (u,v), strength
layout(location=0) out vec4 oB; layout(location=1) out vec4 oC; layout(location=2) out vec4 oE;
void main(){
  ivec2 ic=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(uA,ic,0); vec2 disp=clamp(1.35*texelFetch(uD,ic,0).xy,-0.2,0.2); vec2 src=uv-disp/uSize; vec4 b=texture(uB,src),c=texture(uC,src),e=texture(uE,src); float h=a.x;
  if(h<0.004){ // bare parchment just outside the dough borrows its neighbours' state, so the front never mixes with cold nothing
    float w=0.0; vec4 sb=vec4(0),sc=vec4(0),se=vec4(0); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; ivec2 q=clamp(ic+ivec2(i,j),ivec2(0),textureSize(uA,0)-1); vec4 eb=texelFetch(uE,q,0); if(texelFetch(uA,q,0).x>0.004||eb.w<-0.5){ sb+=texelFetch(uB,q,0); sc+=texelFetch(uC,q,0); eb.w=max(eb.w,0.0); se+=eb; w+=1.0; } }
    if(w>0.0){ oB=sb/w; oC=sc/w; oE=se/w; oE.w=texelFetch(uA,ic,0).x>0.0?-1.0:0.0; if(oE.w<0.0) oE.w=0.0; } else { oB=vec4(22.0,22.0,0.0,0.0); oC=vec4(0); oE=vec4(0); } return; }
  float H=clamp(h,c_Hmin,4.0),T=b.x,Ts=b.y,st=b.z,dry=b.w,sk=e.x; vec2 tuv=uv*2.0-1.0; float hot=uHot.z*(13.0*clamp(0.5+0.42*dot(tuv,uHot.xy),0.0,1.35)-4.0); float Tt=uEnv.x+hot*0.6,Ta=uEnv.y+hot;
  // the side of a cookie that faces the hot corner takes more of it
  float hr=texelFetch(uA,ic+ivec2(1,0),0).x,hl=texelFetch(uA,ic-ivec2(1,0),0).x,hu=texelFetch(uA,ic+ivec2(0,1),0).x,hd=texelFetch(uA,ic-ivec2(0,1),0).x; vec2 gr=vec2(hr-hl,hu-hd)/(2.0*uDx); float face=clamp(-dot(gr,normalize(uHot.xy+1e-4)),-1.0,1.0); Ta+=uHot.z*face*7.0*step(uEnv.w,0.5);
  float lap=0.0; for(int k=0;k<4;k++){ ivec2 d=k==0?ivec2(1,0):k==1?ivec2(-1,0):k==2?ivec2(0,1):ivec2(0,-1); if(texelFetch(uA,ic+d,0).x>0.02) lap+=texture(uB,src+vec2(d)*uPx).x-T; }
  float edge=1.0-SS(0.15,0.9,h); float Ub=1.0/(c_Rb+H*c_kk),Ut=1.25/(c_Rt+H*c_kk);
  float ev=1.0-c_evap*SS(70.0,100.0,T)*(1.0-dry); T+=uDt*(((Ub*(Tt-T)+Ut*(1.0+0.7*edge)*(Ta-T))/(c_cp*H))*ev+c_lat*lap/(uDx*uDx)); float cap=99.0+62.0*SS(0.55,1.0,dry); if(T>cap) T+=(cap-T)*0.85;
  // thin raised crags take heat faster than the mass beneath them
  float teq=T+(Ta-T)*(c_phi0+c_phiD*dry+c_phiE*edge); Ts+=(teq-Ts)*(1.0-exp(-uDt/c_taus));
  dry=S01(dry+uDt*c_dryR*SS(c_dT0,c_dT1,Ts)*(1.08-dry)/(c_dHk*0.7+0.62*H)*(1.0+c_dE*edge));
  sk=S01(sk+uDt*uG.w*c_skR*SS(c_skT0,c_skT1,Ts)*(1.0+c_skE*edge)*(1.1-sk));
  st=S01(st+uDt*uG.y*c_setR*SS(c_setT0,c_setT1,T)*(1.0-st)*(1.0+c_setE*edge));
  float g=c.w,g0=g,tg=0.45+0.55*SS(0.10,0.55,h);
  if(uEnv.w<0.5){ float gt=uG.x*c_Gm*SS(c_gT0,c_gT1,T)*tg*(1.0-0.12*SS(94.0,104.0,T)); g+=(gt-g)*(1.0-exp(-uDt/c_gtau))*(gt>g?1.0-0.85*st:0.10+0.2*(1.0-st)); }
  else { float gt=uG.x*c_Gm*(c_coolU+(c_coolG-c_coolU)*st*st)*tg; if(gt<g) g+=(gt-g)*(1.0-exp(-uDt/52.0)); }
  // the crust: once dry it cannot stretch, so growth underneath opens cracks
  float div=(texelFetch(uD,ic+ivec2(1,0),0).x-texelFetch(uD,ic-ivec2(1,0),0).x+texelFetch(uD,ic+ivec2(0,1),0).y-texelFetch(uD,ic-ivec2(0,1),0).y)*1.35/(2.0*uDx);
  float crust=SS(0.18,0.55,sk); float str=c.z+crust*(max(0.0,div)*1.5+max(0.0,g-g0)*1.1);
  float bt=c.x+uG.z*uDt*(0.014/60.0)*exp(0.0493*(Ts-120.0))*SS(0.35,0.8,sk); float Tb=T+(Tt-T)*(0.42+0.40*dry); float bb=c.y+uG.z*uDt*(0.014/60.0)*exp(0.0493*(Tb-120.0))*SS(0.02,0.3,dry);
  oB=vec4(T,Ts,st,dry); oC=vec4(min(bt,4.0),min(bb,4.0),min(str,4.0),g); oE=vec4(sk,max(e.y,g),e.z,e.w);
}`;
const MOVE_FS = `
#include <tray>
uniform sampler2D uA,uD,uE,uM; out vec4 oM; // xy: how far this dough has travelled. zw: how far since its skin set
void main(){ ivec2 ic=ivec2(gl_FragCoord.xy); vec2 d=clamp(1.35*texelFetch(uD,ic,0).xy,-0.2,0.2); vec4 m=texture(uM,uv-d/uSize);
  if(texelFetch(uA,ic,0).x<0.004){ float w=0.0; vec4 s=vec4(0); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ ivec2 q=clamp(ic+ivec2(i,j),ivec2(0),textureSize(uA,0)-1); if(texelFetch(uA,q,0).x>0.004){ s+=texelFetch(uM,q,0); w+=1.0; } } oM=w>0.0?s/w:vec4(0); return; }
  oM=vec4(m.xy+d,texture(uE,uv).x>0.30?m.zw+d:vec2(0.0)); }`;
const HET_FS = `
#include <noise>
uniform vec2 uSize; uniform float uSeed; out vec4 o; void main(){ vec2 p=(uv-0.5)*uSize+uSeed; o=vec4(max(0.2,1.0+0.62*gn2(p*0.85+3.0)+0.40*gn2(p*2.1+9.0)),0,0,1); }`;
// what the picture needs, in a filterable format: thickness, 1+gas, highest puff, skin dryness
const SHOW_FS = `uniform sampler2D uA,uE; out vec4 o; void main(){ vec4 a=texelFetch(uA,ivec2(gl_FragCoord.xy),0),e=texture(uE,uv); o=vec4(a.x,a.w,e.y,e.x); }`;

// ---- chocolate pieces: rigid bodies carried by the dough
// position, turn, and 1 + how far it has ever melted (0 = still the shard you cut). A chip near the top feels the oven, a buried one feels the dough.
const CHUNKMOVE_FS = `
uniform sampler2D uP,uD,uA,uB,uT; uniform vec2 uSize; out vec4 o;
void main(){ vec4 p=texelFetch(uP,ivec2(gl_FragCoord.xy),0); vec4 t=texelFetch(uT,ivec2(0,int(gl_FragCoord.x)),0); if(p.w<0.5){ o=p; return; } vec2 u=p.xy/uSize+0.5; vec2 d=texture(uD,u).xy; vec4 b=texture(uB,u); float z=t.x; p.xy+=clamp(d,-0.15,0.15)*(1.5*z*(2.0-z))*0.95; p.z+=d.x*0.35*(fract(t.y*7.0)-0.5); p.w=max(p.w,1.0+smoothstep(31.0,37.0,mix(b.x,b.y,0.38*z))); o=p; }`;
const CHUNK_VS = `
uniform sampler2D uP,uT,uS; uniform vec2 uSize; uniform vec4 uRegion; out vec2 vL; flat out vec4 vQ; flat out int vId; flat out vec4 vS;
void main(){ int id=gl_InstanceID; vec4 p=texelFetch(uP,ivec2(id,0),0); vec4 t=texelFetch(uT,ivec2(0,id),0); vec4 s=texelFetch(uT,ivec2(1,id),0); vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.0-1.0; float R=s.x+0.45; vec2 w=p.xy+c*R; vL=c*R; vId=id;
  vec2 u=p.xy/uSize+0.5; vec4 sh=textureLod(uS,u,0.0); float H=sh.x*sh.y; float top=min(t.x*H+s.y*0.5,H+s.y*0.42); top=max(top,s.y*0.75); vQ=vec4(top,H,p.z,p.w-1.0); vS=vec4(s.xy,t.y,p.w); gl_Position=p.w<0.5?vec4(9,9,9,1):vec4((w-uRegion.xy)/uRegion.zw*2.0,0.0,1.0); }`;
const CHUNK_FS = `
uniform sampler2D uT; in vec2 vL; flat in vec4 vQ; flat in int vId; flat in vec4 vS; out vec4 o;
void main(){ float c=cos(vQ.z),s=sin(vQ.z); vec2 p=vec2(c*vL.x+s*vL.y,-s*vL.x+c*vL.y); float d=-9.0;
  for(int k=0;k<3;k++){ vec4 e=texelFetch(uT,ivec2(2+k,vId),0); d=max(d,dot(p,vec2(cos(e.x),sin(e.x)))-e.y); d=max(d,dot(p,vec2(cos(e.z),sin(e.z)))-e.w); }
  if(d>0.42) discard; o=vec4(d,-vQ.x,-(vQ.w),fract(vS.z*3.7)); }`;

export class TraySim {
  /** simW: cells across the tray. */
  constructor(opts = {}) {
    const w = this.simW = opts.simW || 256, h = this.simH = Math.round(w * TRAY_D / TRAY_W); this.synW = opts.synW || 1024; this.synH = Math.round(this.synW * TRAY_D / TRAY_W);
    const F = caps.float32 ? 'rgba32f' : 'rgba16f', L = caps.float32 && caps.linear32 ? 'rgba32f' : 'rgba16f'; this.fmt = L;
    const mk = (f, o) => [0, 1].map(() => tex2D(w, h, f, o)); const T = this.T = { A: mk(F, { filter: 'nearest' }), D: mk('rgba16f'), B: mk(L), C: mk(L), E: mk(L), M: mk('rgba16f') };
    this.F = { AD: [0, 1].map(i => fbo({ color: [T.A[i], T.D[i]] })), BCE: [0, 1].map(i => fbo({ color: [T.B[i], T.C[i], T.E[i]] })), M: T.M.map(t => fbo({ color: [t] })), ABCE: [0, 1].map(i => fbo({ color: [T.A[i], T.B[i], T.C[i], T.E[i]] })) };
    this.i = { A: 0, B: 0, M: 0 }; this.S = tex2D(w, h, 'rgba16f'); this.fS = fbo({ color: [this.S] }); this.het = tex2D(w, h, 'r16f', { filter: 'nearest' }); this.fHet = fbo({ color: [this.het] });
    this.p = { stamp: fullProgram('tray/stamp', STAMP_FS), prep: fullProgram('tray/prep', PREP_FS), flow: fullProgram('tray/flow', FLOW_FS), react: fullProgram('tray/react', REACT_FS), move: fullProgram('tray/move', MOVE_FS), het: fullProgram('tray/het', HET_FS), show: fullProgram('tray/show', SHOW_FS), cmove: fullProgram('tray/cmove', CHUNKMOVE_FS), chunk: new Program('tray/chunk', CHUNK_VS, CHUNK_FS) };
    this.common = { uSize: [TRAY_W, TRAY_D], uPx: [1 / w, 1 / h], uDx: TRAY_W / w };
    this.lumpTab = new Float32Array(32 * 4); this.maxChunks = 320; this.chunkData = new Float32Array(this.maxChunks * 5 * 4); this.chunkPos = new Float32Array(this.maxChunks * 4); this.nChunks = 0;
    this.chunkTab = tex2D(5, this.maxChunks, F, { filter: 'nearest' }); this.cp = new PingPong(this.maxChunks, 1, [F], { filter: 'nearest' });
    this.chunkMap = tex2D(this.synW, this.synH, 'rgba16f'); this.chunkFbo = fbo({ color: [this.chunkMap] });
    this.reset();
  }
  reset(dough = {}, seed = 1) {
    this.dough = { ...DOUGH, ...dough }; this.f = factors(this.dough); this.balls = []; this.lumpTab.fill(0); this.nChunks = 0; this._uploaded = 0; this.time = 0; this.seed = seed;
    for (const i of [0, 1]) { bindFbo(this.F.AD[i]); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); bindFbo(this.F.BCE[i]); gl.clearBufferfv(gl.COLOR, 0, [22, 22, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0]); bindFbo(this.F.M[i]); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); }
    this.cp.clear(); pass(this.p.het, this.fHet, { uSize: this.common.uSize, uSeed: seed * 3.7 % 91 }); this._show(); this._clearChunkMap(); this.dirty = true;
  }
  _clearChunkMap() { bindFbo(this.chunkFbo); gl.clearBufferfv(gl.COLOR, 0, [0.42, 0, 0, 0]); }
  _show() { pass(this.p.show, this.fS, { uA: this.A, uE: this.E }); }
  get A() { return this.T.A[this.i.A]; } get Dt() { return this.T.D[this.i.A]; } get B() { return this.T.B[this.i.B]; } get C() { return this.T.C[this.i.B]; } get E() { return this.T.E[this.i.B]; } get M() { return this.T.M[this.i.M]; }

  /** ball: {x, z, r, h, seed, rough 0..1, axis, squash, chunks:[{x,z (relative), z01, rot, size, thick, planes:[[ang,d]x6], seed}]} */
  addBall(b) {
    const a = this.i.A, bb = this.i.B, idx = this.balls.length; const tgt = fbo({ color: [this.T.A[1 - a], this.T.B[1 - bb], this.T.C[1 - bb], this.T.E[1 - bb]] });
    pass(this.p.stamp, tgt, { ...this.common, uA: this.A, uB: this.B, uC: this.C, uE: this.E, uBall: [b.x, b.z, b.r, b.h], uBall2: [b.seed, b.T ?? this.f.T0, idx + 1, b.rough ?? 1], uBall3: [b.axis || 0, b.squash || 0, 0, 0] });
    freeFbo(tgt); this.i.A = 1 - a; this.i.B = 1 - bb; this.balls.push(b); this.lumpTab.set([b.x, b.z, (b.seed * 13.7) % 61, (b.seed * 7.3) % 47], ((idx + 1) & 31) * 4);
    for (const c of b.chunks || []) { if (this.nChunks >= this.maxChunks) break; const i = this.nChunks++; const Q = this.chunkData, o = i * 20; Q[o] = c.z01; Q[o + 1] = c.seed; Q[o + 2] = idx; Q[o + 3] = 0; Q[o + 4] = c.size; Q[o + 5] = c.thick; Q[o + 6] = 0; Q[o + 7] = 0; for (let k = 0; k < 6; k++) { const pl = c.planes[k % c.planes.length]; Q[o + 8 + k * 2] = pl[0]; Q[o + 9 + k * 2] = pl[1]; } this.chunkPos.set([b.x + c.x, b.z + c.z, c.rot, 1], i * 4); }
    this._uploadChunks(); this._show(); this.dirty = true; return idx;
  }
  _uploadChunks() {
    const up = (t, w, h, d) => { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, d); gl.bindTexture(gl.TEXTURE_2D, null); }; up(this.chunkTab, 5, this.maxChunks, this.chunkData);
    const from = this._uploaded || 0, n = this.nChunks - from; if (n > 0) { for (const t of [this.cp.a[0], this.cp.b[0]]) { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, from, 0, n, 1, gl.RGBA, gl.FLOAT, this.chunkPos, from * 4); } gl.bindTexture(gl.TEXTURE_2D, null); } this._uploaded = this.nChunks;
  }
  /** Advance by dt oven seconds (1 is right for play, 2 is fine for catching up). Set clip = [x, y, w, h] (cells) to let only one patch move on, and kmax when the dough is known to be stiffer than KMAX (fewer passes). env: {air, tray, cooling, hot:[u,v], hotK} */
  step(dt, env) {
    if (!this.balls.length || dt <= 0) return; this.time += dt; const f = this.f, U = this.common, dx = U.uDx; const clip = this.clip; if (clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(...clip); } const sub = Math.max(1, Math.ceil(dt * 4.6 * Math.min(KMAX, this.kmax ?? KMAX) / (dx * dx))), h = dt / sub; const flip = () => { this.i.A = 1 - this.i.A; };
    pass(this.p.prep, this.F.AD[1 - this.i.A], { ...U, uA: this.A, uB: this.B, uC: this.C, uF: [f.mk, f.yk, 0, 0] }); flip();
    for (let i = 0; i < sub; i++) { pass(this.p.flow, this.F.AD[1 - this.i.A], { ...U, uA: this.A, uD: this.Dt, uHet: this.het, uDt: h }); flip(); }
    pass(this.p.move, this.F.M[1 - this.i.M], { ...U, uA: this.A, uD: this.Dt, uE: this.E, uM: this.M }); this.i.M = 1 - this.i.M;
    pass(this.p.react, this.F.BCE[1 - this.i.B], { ...U, uDt: dt, uA: this.A, uD: this.Dt, uB: this.B, uC: this.C, uE: this.E, uEnv: [env.tray, env.air, 0, env.cooling ? 1 : 0], uG: [f.gk, f.setk, f.brown, f.skk], uHot: [...(env.hot || [-0.7, -0.7]), env.hotK ?? 1, 0] }); this.i.B = 1 - this.i.B;
    if (clip) gl.disable(gl.SCISSOR_TEST); if (this.nChunks) { pass(this.p.cmove, this.cp.writeFbo, { uP: this.cp.read[0], uD: this.Dt, uA: this.A, uB: this.B, uT: this.chunkTab, uSize: U.uSize }); this.cp.swap(); }
    this._show(); this.dirty = true;
  }
  /** Rasterise chocolate pieces to a distance map. region: [cx, cz, w, d] in tray cm; into: optional {fbo} of another size. */
  drawChunks(region = [0, 0, TRAY_W, TRAY_D], into = null) {
    const F = into || this.chunkFbo; bindFbo(F); gl.clearBufferfv(gl.COLOR, 0, [0.42, 0, 0, 0]); if (!this.nChunks) return;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendEquation(gl.MIN); gl.blendFunc(gl.ONE, gl.ONE);
    this.p.chunk.use().set({ uP: this.cp.read[0], uT: this.chunkTab, uS: this.S, uSize: this.common.uSize, uRegion: region });
    gl.bindVertexArray(emptyVAO()); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nChunks); gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
  }
}

/** A plausible chopped-chocolate shard: convex outline as six half-planes. */
export function shard(rand, size) {
  const n = 6, planes = []; const base = rand() * 6.283, asp = rand.range(0.55, 1.0), arot = rand() * 6.283; for (let i = 0; i < n; i++) { const a = base + (i + rand.range(-0.32, 0.32)) * 6.283 / n; const k = Math.hypot(Math.cos(a - arot), Math.sin(a - arot) * asp); planes.push([a, size * rand.range(0.72, 1.05) * k]); } return planes;
}
/** Lump of a given mass (grams) as a mound: returns {r, h} in cm. 48.6 g is a fair cookie. */
export function mound(mass) { const k = Math.cbrt(mass / 48.6); return { r: 2.55 * k, h: 2.85 * k }; }
export function makeBall(x, z, seed, opts = {}) {
  const rand = rng(seed * 7919 + 13); const m = mound(opts.mass || 48.6 * rand.range(0.93, 1.07)); const chunks = []; const n = opts.chunks ?? 13;
  for (let i = 0; i < n; i++) { const a = i * 2.39996 + rand() * 0.9, q = Math.sqrt((i + 0.35) / n) * m.r * 0.86; const big = rand(); const size = (big > 0.72 ? rand.range(0.62, 0.92) : rand.range(0.26, 0.60)) * (opts.chunkSize || 1); chunks.push({ x: Math.cos(a) * q, z: Math.sin(a) * q, z01: rand() < 0.5 ? rand.range(0.8, 1) : Math.pow(rand(), 0.6) * 0.85, rot: rand() * 6.283, size, thick: rand.range(0.5, 0.85), planes: shard(rand, size), seed: rand() }); }
  return { x, z, r: m.r, h: m.h, seed: rand() * 50, rough: opts.rough ?? 1, axis: rand() * 6.283, squash: rand.range(0, 0.16), chunks };
}
