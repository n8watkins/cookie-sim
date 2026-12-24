// tray.js: six lumps of dough on parchment, as physics.
// One height field for the whole tray, so cookies that touch truly merge.
// Units: cm, seconds, degrees C. Time here is oven time, not wall-clock time.
import { gl, caps, tex2D, fbo, pass, fullProgram, PingPong, genMips, Program, bindFbo, emptyVAO, chunk } from '../core/gl.js';
import { clamp, lerp, smooth, rng } from '../core/mathx.js';

export const TRAY_W = 36, TRAY_D = 27;

chunk('tray', `
#include <hash>
uniform vec2 uSize;   // tray extent in cm
uniform vec2 uPx;     // 1/resolution
uniform float uDx;    // cell size in cm
#define S01(x) clamp(x,0.0,1.0)
`);

const DEFAULT_DOUGH = {
  temp: 20,        // starting temperature of the dough
  mobility: 1.0,   // how freely it flows once the butter melts
  yieldS: 1.0,     // stiffness: resists slumping (flour, chill)
  lift: 1.0,       // gas and air
  setT: 1.0,       // how soon the structure sets
  brown: 1.0,      // browning speed
  gluten: 0.0,     // overmixing: domed, tight
  sugarGloss: 0.5, // thin shiny crust
  tint: 0.35,      // brown sugar / molasses 0..1
};

const STAMP_FS = `
#include <tray>
#include <noise>
uniform sampler2D uA,uB,uC,uM; uniform vec4 uBall; uniform vec4 uBall2;
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oM;
void main(){
  oA=texture(uA,uv); oB=texture(uB,uv); oC=texture(uC,uv); oM=texture(uM,uv);
  vec2 p=(uv-0.5)*uSize-uBall.xy; float sd=uBall2.x; float ang=atan(p.y,p.x); vec2 a=vec2(cos(ang),sin(ang));
  float R=uBall.z*(1.0+0.045*gn2(a*1.3+sd)+0.03*gn2(a*4.0+sd*3.1)); float r=length(p)/R;
  float dome=r<1.0?pow(1.0-pow(r,2.5),0.56):0.0;
  // the scoop leaves ridges and torn patches
  float rough=0.055*fbm2(p*2.4+sd*7.0,4)+0.05*abs(gn2(p*vec2(1.1,3.2)+sd*2.0));
  float skirt=smoothstep(1.16,0.96,r+0.09*gn2(p*3.0+sd*5.0))*0.16;
  float h=max(uBall.w*dome+(dome>0.02?rough*smoothstep(0.0,0.3,dome):0.0),skirt);
  if(h>0.004){ float add=max(0.0,h); if(oA.x<0.01){ oB=vec4(uBall2.y,uBall2.y,0.0,0.0); oC=vec4(0.0); oM=vec4(0.0); } oA.x=max(oA.x,0.0)+add*step(oA.x,0.01)+max(0.0,h-oA.x)*step(0.01,oA.x); }
}`;

// dough creeping under its own weight: Bingham fluid in a thin layer
const FLOW_FS = `
#include <tray>
#include <noise>
uniform sampler2D uA,uB,uC,uM,uChunk; uniform float uDt; uniform vec4 uD0; // mobility, yield, kmax, _
out vec4 oA;
float mobility(vec2 u,vec4 b){ float T=b.x; float melt=0.06*S01((T-14.0)/14.0)+0.94*smoothstep(27.0,41.0,T); float thin=exp(0.016*(clamp(T,30.0,90.0)-40.0)); float s=1.0-b.z; return melt*thin*s*s*s; }
void main(){
  vec4 a=texture(uA,uv); vec4 b=texture(uB,uv); vec4 c=texture(uC,uv); float Hc=a.x*(1.0+c.w); float mc=mobility(uv,b); float dh=0.0; vec2 q=vec2(0);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; vec2 d=vec2(i,j); vec2 u=uv+d*uPx; vec4 an=texture(uA,u); if(an.x<=0.0&&a.x<=0.0) continue; vec4 bn=texture(uB,u); vec4 cn=texture(uC,u);
    float Hn=an.x*(1.0+cn.w); float dH=Hn-Hc; bool in_=dH>0.0; float hu=in_?an.x:a.x; float mn=mobility(u,bn); float m=in_?mn:mc; float L=length(d);
    vec2 pm=(u+uv)*0.5*uSize; float het=1.0+0.75*gn2(pm*0.9+3.0)+0.45*gn2(pm*2.6+9.0);
    float slope=abs(dH)/(uDx*L); float ty=uD0.y*(0.6+1.6*max(b.z,bn.z)+0.8*(1.0-smoothstep(24.0,40.0,in_?bn.x:b.x)));
    float ex=max(0.0,slope-ty/max(hu,0.05))/max(slope,1e-4);
    float K=min(uD0.x*m*max(het,0.15)*hu*hu*hu,uD0.z); float w=(L>1.2)?(1.0/6.0):(4.0/6.0); float f=w*K*ex*dH; dh+=f; q-=0.5*f*d; }
  float k=uDt/(uDx*uDx); a.x=max(0.0,a.x+dh*k); vec2 v=1.35*q*k*uDx/max(a.x,0.08); a.yz+=clamp(v,-uDx*0.45,uDx*0.45); oA=a; }`;

// heat, water, gas, crust, colour
const REACT_FS = `
#include <tray>
#include <noise>
uniform sampler2D uA,uB,uC,uM; uniform float uDt; uniform vec4 uEnv; // tray T, air T, radiant, cooling 0/1
uniform vec4 uD1; // lift, set speed, brown speed, gluten
layout(location=0) out vec4 oB; layout(location=1) out vec4 oC; layout(location=2) out vec4 oM;
void main(){
  vec4 a=texture(uA,uv); vec2 disp=a.yz; vec2 src=uv-disp/uSize; vec4 b=texture(uB,src),c=texture(uC,src),m=texture(uM,src); float h=a.x;
  if(h<0.004){ // bare parchment just outside the dough borrows its neighbour's state, so the front never mixes with cold nothing
    float w=0.0; vec4 sb=vec4(0),sc=vec4(0),sm=vec4(0); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; vec2 u=uv+vec2(i,j)*uPx; vec4 nb=texture(uB,u); if(texture(uA,u).x>0.004||nb.w<-0.5){ vec4 q=nb; q.w=max(q.w,0.0); sb+=q; sc+=texture(uC,u); sm+=texture(uM,u); w+=1.0; } }
    if(w>0.0){ oB=sb/w; oC=sc/w; oM=sm/w; } else { oB=vec4(22.0,22.0,0.0,0.0); oC=vec4(0); oM=vec4(0); } return; }
  if(b.x<1.0) b.xy=vec2(22.0);
  float H=clamp(h,0.16,3.5); float T=b.x,Ts=b.y,st=b.z,dry=b.w; float Tt=uEnv.x,Ta=uEnv.y;
  // lateral conduction, only through dough
  float lap=0.0; for(int k=0;k<4;k++){ vec2 d=k==0?vec2(1,0):k==1?vec2(-1,0):k==2?vec2(0,1):vec2(0,-1); vec4 an=texture(uA,src+d*uPx*2.0); if(an.x>0.03) lap+=texture(uB,src+d*uPx*2.0).x-T; }
  float Ub=1.0/(115.0+H*150.0), Ut=1.0/(300.0+H*150.0)*(1.0+uEnv.z);
  float edge=smoothstep(0.9,0.15,h); // exposed rim takes heat from the side as well
  float dT=(Ub*(Tt-T)+Ut*(1.0+0.7*edge)*(Ta-T))/(2.9*H)+0.0012*lap/(4.0*uDx*uDx);
  T+=dT*uDt; float cap=99.0+62.0*smoothstep(0.55,1.0,dry); if(T>cap) T=mix(T,cap,0.85);
  float teq=T+(Ta-T)*(0.20+0.46*dry+0.10*edge); Ts+=(teq-Ts)*(1.0-exp(-uDt/38.0));
  dry+=uDt*0.0042*smoothstep(52.0,112.0,Ts)*(1.08-dry)/(0.38+0.62*H)*(1.0+0.9*edge); dry=clamp(dry,0.0,1.0);
  // structure: egg protein and starch lock up, thin edge first
  st+=uDt*uD1.y*0.0105*smoothstep(66.0,97.0,T)*(1.0-st)*(1.0+0.7*edge); st=clamp(st,0.0,1.0);
  // gas
  float g=c.w, gt; float Gm=0.62*uD1.x;
  if(uEnv.w<0.5){ gt=Gm*smoothstep(40.0,80.0,T)*(1.0-0.30*smoothstep(86.0,98.0,T)*(1.0-st)); g+=(gt-g)*(1.0-exp(-uDt/34.0))*(1.0-0.88*st); }
  else { gt=c.w*mix(0.45,0.96,st*st); float fall=(1.0-exp(-uDt/52.0))*smoothstep(99.0,62.0,T)*(1.05-0.8*st); g+=(Gm*mix(0.14,0.62,st)-g)*fall*step(Gm*mix(0.14,0.62,st),g); }
  // the crust: once dry it cannot stretch, so growth underneath opens cracks
  vec4 ar=texture(uA,src+vec2(uPx.x,0)),al=texture(uA,src-vec2(uPx.x,0)),at=texture(uA,src+vec2(0,uPx.y)),ab=texture(uA,src-vec2(0,uPx.y));
  float div=(ar.y-al.y+at.z-ab.z)/(2.0*uDx); float crust=smoothstep(0.05,0.30,dry); float e=c.z+crust*(max(0.0,div)*1.5+max(0.0,g-c.w)*1.9);
  // colour
  float kb=uD1.z*0.0036; float bt=c.x+uDt*kb*exp((Ts-150.0)/15.5)*(0.12+0.88*dry); float Tb=T+(Tt-T)*(0.42+0.40*dry); float bb=c.y+uDt*kb*0.9*exp((Tb-152.0)/16.0)*(0.25+0.75*dry);
  oB=vec4(T,Ts,st,dry); oC=vec4(min(bt,3.0),min(bb,3.0),min(e,4.0),g);
  oM=vec4(m.xy+disp,crust>0.35?m.zw+disp:vec2(0.0));
}`;

const RESETDISP_FS = `uniform sampler2D uA,uC; out vec4 oA; void main(){ vec4 a=texture(uA,uv); oA=vec4(a.x,0.0,0.0,max(a.w,texture(uC,uv).w)); }`; // w remembers the highest puff

// ---- chocolate pieces: rigid bodies carried by the dough
const CHUNKMOVE_FS = `
uniform sampler2D uP,uA,uT; uniform vec2 uSize; out vec4 o;
void main(){ vec4 p=texelFetch(uP,ivec2(gl_FragCoord.xy),0); vec4 t=texelFetch(uT,ivec2(0,int(gl_FragCoord.x)),0); if(p.w<0.5){ o=p; return; } vec4 a=texture(uA,p.xy/uSize+0.5); float z=t.x; p.xy+=a.yz*(1.5*z*(2.0-z))*0.95; p.z+=a.y*0.03*(fract(t.y*7.0)-0.5); o=p; }`;
const CHUNK_VS = `
uniform sampler2D uP,uT,uA,uC,uB; uniform vec2 uSize; out vec2 vL; flat out vec4 vQ; flat out int vId; flat out vec4 vS;
void main(){ int id=gl_InstanceID; vec4 p=texelFetch(uP,ivec2(id,0),0); vec4 t=texelFetch(uT,ivec2(0,id),0); vec4 s=texelFetch(uT,ivec2(1,id),0); vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.0-1.0; float R=s.x+0.45; vec2 w=p.xy+c*R; vL=c*R; vId=id;
  vec2 u=p.xy/uSize+0.5; float H=textureLod(uA,u,0.0).x*(1.0+textureLod(uC,u,0.0).w); vec4 b=textureLod(uB,u,0.0); float top=min(t.x*H+s.y*0.5,H+s.y*0.42); top=max(top,s.y*0.75); vQ=vec4(top,H,p.z,b.x); vS=vec4(s.xy,t.y,p.w); gl_Position=p.w<0.5?vec4(9,9,9,1):vec4(w/uSize*2.0,0.0,1.0); }`;
const CHUNK_FS = `
uniform sampler2D uT; in vec2 vL; flat in vec4 vQ; flat in int vId; flat in vec4 vS; out vec4 o;
void main(){ float c=cos(vQ.z),s=sin(vQ.z); vec2 p=vec2(c*vL.x+s*vL.y,-s*vL.x+c*vL.y); float d=-9.0; float round_=0.05;
  for(int k=0;k<3;k++){ vec4 e=texelFetch(uT,ivec2(2+k,vId),0); d=max(d,dot(p,vec2(cos(e.x),sin(e.x)))-e.y); d=max(d,dot(p,vec2(cos(e.z),sin(e.z)))-e.w); }
  if(d>0.42) discard; o=vec4(d,-vQ.x,-(vQ.w),fract(vS.z*3.7)); }`;

export class TraySim {
  constructor(opts = {}) {
    this.simW = opts.simW || 512; this.simH = Math.round(this.simW * TRAY_D / TRAY_W); this.synW = opts.synW || 1024; this.synH = Math.round(this.synW * TRAY_D / TRAY_W);
    const F = caps.float32 && caps.linear32 ? 'rgba32f' : 'rgba16f'; const w = this.simW, h = this.simH;
    const mk = () => tex2D(w, h, F); const T = this.T = { A: [mk(), mk()], B: [mk(), mk()], C: [mk(), mk()], M: [mk(), mk()] };
    this.F = { A: T.A.map(t => fbo({ color: [t] })), BCM: [0, 1].map(i => fbo({ color: [T.B[i], T.C[i], T.M[i]] })), all: [0, 1].map(i => fbo({ color: [T.A[i], T.B[i], T.C[i], T.M[i]] })) };
    this.ia = 0; this.ib = 0;
    this.p = { stamp: fullProgram('tray/stamp', STAMP_FS), flow: fullProgram('tray/flow', FLOW_FS), react: fullProgram('tray/react', REACT_FS), rd: fullProgram('tray/rd', RESETDISP_FS), cmove: fullProgram('tray/cmove', CHUNKMOVE_FS), chunk: new Program('tray/chunk', CHUNK_VS, CHUNK_FS) };
    this.common = { uSize: [TRAY_W, TRAY_D], uPx: [1 / w, 1 / h], uDx: TRAY_W / w };
    this.maxChunks = 256; this.chunkData = new Float32Array(this.maxChunks * 5 * 4); this.chunkPos = new Float32Array(this.maxChunks * 4); this.nChunks = 0;
    this.chunkTab = tex2D(5, this.maxChunks, F, { filter: 'nearest' }); this.cp = new PingPong(this.maxChunks, 1, [F], { filter: 'nearest' });
    this.chunkMap = tex2D(this.synW, this.synH, 'rgba16f'); this.chunkFbo = fbo({ color: [this.chunkMap] }); this.fmt32 = F === 'rgba32f';
    this.reset();
  }
  reset(dough = {}) {
    this.dough = { ...DEFAULT_DOUGH, ...dough }; this.balls = []; this.nChunks = 0; this.time = 0; this.trayT = 22; this.airT = 22; this.cooling = false; this.banged = 0;
    for (const f of this.F.all) { bindFbo(f); for (let i = 0; i < 4; i++) gl.clearBufferfv(gl.COLOR, i, i === 1 ? [22, 22, 0, 0] : [0, 0, 0, 0]); }
    this.cp.clear(); this._clearChunkMap(); this.dirty = true;
  }
  _clearChunkMap() { bindFbo(this.chunkFbo); gl.clearBufferfv(gl.COLOR, 0, [0.42, 0, 0, 0]); }
  get A() { return this.T.A[this.ia]; } get B() { return this.T.B[this.ib]; } get C() { return this.T.C[this.ib]; } get M() { return this.T.M[this.ib]; }

  /** ball: {x, z, r, h, seed, chunks:[{x,z (relative), z01, rot, size, thick, planes:[[ang,d]x6], seed}]} */
  addBall(b) {
    // A lives in its own flip chain, so sync both sides around the stamp
    const ia = this.ia, ib = this.ib; const dst = 1 - ib; // write all four into 'dst' of each
    const tgt = fbo({ color: [this.T.A[1 - ia], this.T.B[dst], this.T.C[dst], this.T.M[dst]] });
    pass(this.p.stamp, tgt, { ...this.common, uA: this.A, uB: this.B, uC: this.C, uM: this.M, uBall: [b.x, b.z, b.r, b.h], uBall2: [b.seed, this.dough.temp, 0, 0] });
    gl.deleteFramebuffer(tgt.id); this.ia = 1 - ia; this.ib = dst;
    const idx = this.balls.length; this.balls.push(b);
    for (const c of b.chunks || []) { if (this.nChunks >= this.maxChunks) break; const i = this.nChunks++; const D = this.chunkData, o = i * 20; D[o] = c.z01; D[o + 1] = c.seed; D[o + 2] = idx; D[o + 3] = 0; D[o + 4] = c.size; D[o + 5] = c.thick; D[o + 6] = 0; D[o + 7] = 0; for (let k = 0; k < 6; k++) { const pl = c.planes[k % c.planes.length]; D[o + 8 + k * 2] = pl[0]; D[o + 9 + k * 2] = pl[1]; } this.chunkPos.set([b.x + c.x, b.z + c.z, c.rot, 1], i * 4); }
    this._uploadChunks(); this.dirty = true; return idx;
  }
  _uploadChunks() {
    const up = (t, w, h, d) => { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, d); gl.bindTexture(gl.TEXTURE_2D, null); };
    up(this.chunkTab, 5, this.maxChunks, this.chunkData); 
    // only touch positions of pieces added since the last upload: earlier ones may have drifted
    const from = this._uploaded || 0; const n = this.nChunks - from; if (n > 0 && this.nChunks) { for (const t of [this.cp.a[0], this.cp.b[0]]) { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, from, 0, n, 1, gl.RGBA, gl.FLOAT, this.chunkPos, from * 4); } gl.bindTexture(gl.TEXTURE_2D, null); } this._uploaded = this.nChunks;
  }
  /** Advance oven time by dt seconds. env: {oven: set temperature or null when out of the oven} */
  step(dt, env) {
    if (!this.balls.length || dt <= 0) return; const d = this.dough; this.time += dt; this.cooling = env.oven == null;
    if (!this.cooling) { this.airT += (env.oven - this.airT) * (1 - Math.exp(-dt / 25)); this.trayT += ((env.oven - 9) - this.trayT) * (1 - Math.exp(-dt / 105)); }
    else { this.airT += (23 - this.airT) * (1 - Math.exp(-dt / 6)); this.trayT += (24 - this.trayT) * (1 - Math.exp(-dt / (env.tauTray || 150))); }
    const dx = this.common.uDx, kmax = 0.085, sub = Math.max(1, Math.ceil(dt * 4.6 * kmax / (dx * dx))); const h = dt / sub;
    const flowU = { ...this.common, uDt: h, uD0: [0.16 * d.mobility, 0.052 * d.yieldS, kmax, 0], uB: this.B, uC: this.C, uM: this.M };
    pass(this.p.rd, this.F.A[1 - this.ia], { uA: this.A, uC: this.C }); this.ia = 1 - this.ia;
    for (let i = 0; i < sub; i++) { pass(this.p.flow, this.F.A[1 - this.ia], { ...flowU, uA: this.A }); this.ia = 1 - this.ia; }
    pass(this.p.react, this.F.BCM[1 - this.ib], { ...this.common, uDt: dt, uA: this.A, uB: this.B, uC: this.C, uM: this.M, uEnv: [this.trayT, this.airT, env.radiant ?? 0.25, this.cooling ? 1 : 0], uD1: [d.lift, d.setT, d.brown, d.gluten] }); this.ib = 1 - this.ib;
    if (this.nChunks) { pass(this.p.cmove, this.cp.writeFbo, { uP: this.cp.read[0], uA: this.A, uT: this.chunkTab, uSize: this.common.uSize }); this.cp.swap(); }
    this.dirty = true;
  }
  /** Rasterise chocolate pieces to a distance map at full detail. */
  drawChunks() {
    this._clearChunkMap(); if (!this.nChunks) return; bindFbo(this.chunkFbo);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendEquation(gl.MIN); gl.blendFunc(gl.ONE, gl.ONE);
    this.p.chunk.use().set({ uP: this.cp.read[0], uT: this.chunkTab, uA: this.A, uC: this.C, uB: this.B, uSize: this.common.uSize });
    gl.bindVertexArray(emptyVAO()); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nChunks); gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
  }
}

/** A plausible chopped-chocolate shard: convex outline as six half-planes. */
export function shard(rand, size) {
  const n = 6, planes = []; const base = rand() * 6.283, asp = rand.range(0.55, 1.0), arot = rand() * 6.283; for (let i = 0; i < n; i++) { const a = base + (i + rand.range(-0.32, 0.32)) * 6.283 / n; const k = Math.hypot(Math.cos(a - arot), Math.sin(a - arot) * asp); planes.push([a, size * rand.range(0.72, 1.05) * k]); } return planes;
}
export function makeBall(x, z, seed, opts = {}) {
  const rand = rng(seed * 7919 + 13); const r = (opts.r || 2.25) * rand.range(0.97, 1.03), h = (opts.h || 2.15) * rand.range(0.96, 1.05); const chunks = []; const n = opts.chunks ?? 11;
  for (let i = 0; i < n; i++) { const a = i * 2.39996 + rand() * 0.9, q = Math.sqrt((i + 0.35) / n) * r * 0.86; const size = rand.range(0.22, 0.58) * (opts.chunkSize || 1); chunks.push({ x: Math.cos(a) * q, z: Math.sin(a) * q, z01: rand.range(0.35, 1.0), rot: rand() * 6.283, size, thick: rand.range(0.5, 0.85), planes: shard(rand, size), seed: rand() }); }
  return { x, z, r, h, seed: rand() * 50, chunks };
}
