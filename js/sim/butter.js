// butter.js: a block of butter on a hot pan. Three small models that share one clock: Cook (what the heat does, and the only place that
// knows when it goes quiet), Block (a slab that is pushed, skates and bumps) and Liquid (the pool, its foam and its flecks, on the GPU).
// Everything here lives in the pan's own frame, in cm, with the floor of the pan at height 0.
import { gl, caps, tex2D, fbo, pass, fullProgram, genMips, bindFbo, Program, emptyVAO, resetProgramCache } from '../core/gl.js';
import { clamp, lerp, smooth, rng, TAU } from '../core/mathx.js';
import { haste } from '../game/batch.js';

export const QUIET = 12;      // seconds of good butter at a middling fire, from the last crackle to burnt. The oven gives the same.
export const LOUD = 28;       // seconds before that, at a middling fire, in which the water leaves
export const BLOCK = { hx: 3.2, hz: 2.3, h: 3.3 }, BUTTER_ML = 95, LEFT_ML = 82;
/** How long the good part lasts over this fire, in real seconds. */
export const quietOf = fire => QUIET / haste(fire);
const BROWN = [[0, 0], [3, 0.30], [6, 0.60], [10, 1.0], [12, 1.3], [14, 1.6], [22, 1.9]]; // middling seconds into the quiet -> colour
const ramp = (S, t) => { let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++; return lerp(S[i][1], S[i + 1][1], clamp((t - S[i][0]) / (S[i + 1][0] - S[i][0]))); };

/** What the heat does. Two clocks in middling-fire seconds: s runs while there is water, q once it is gone. */
export class Cook {
  constructor(fire = 0.5, seed = 1) { this.fire = fire; this.fast = haste(fire); this.R = rng(seed); this.reset(); }
  reset() { this.s = 0; this.q = 0; this.m = 0; this.real = 0; this.heat = 1; this.bub = 1; this.on = 1; this.quietAt = -1; this.due = 0.5; this.off = 0; }
  /** on: 1 over the flame .. 0 away from it. Returns how many single bubbles burst in this step. */
  step(dt, on) {
    const h = this.fast, loud = Math.pow(h, 0.7); this.real += dt; this.on = on; this.off = on > 0.5 ? 0 : this.off + dt;
    const go = (x, t) => x + (on - x) * (1 - Math.exp(-dt / t)); if (on >= 1 && this.heat > 0.995) this.heat = 1; else this.heat = go(this.heat, on > this.heat ? 0.5 : 1.5 / Math.pow(h, 0.8)); if (on >= 1 && this.bub > 0.995) this.bub = 1; else this.bub = go(this.bub, on > this.bub ? 0.5 : 1.45); if (this.heat < 0.01 && on <= 0) this.heat = 0;
    // iron holds its heat: a block taken off early still melts, and soon, or there would be nothing to pour
    this.m = Math.min(1, this.m + dt * loud * (on > 0.5 ? Math.max(this.heat, 0.8) : 0.8 + 1.5 * smooth(1.0, 3.0, this.off)) / 13); let d = dt * this.heat; if (this.s < LOUD) { const a = Math.min(LOUD - this.s, d * loud); this.s += a; d -= a / loud; if (this.s >= LOUD) this.quietAt = this.real - d; } if (this.s >= LOUD) this.q += d * h;
    this.due -= dt * this.pops; let n = 0; while (this.due <= 0) { n++; this.due += this.R.range(0.62, 1.38); } return n;
  }
  /** Seconds into the quiet, real time (negative: this much water time still to go). */
  get quietFor() { return this.quietAt >= 0 ? this.real - this.quietAt : -(LOUD - this.s) / Math.pow(this.fast, 0.7); }
  get wet() { return this.bub < 0.18 && this.on < 0.5 ? 0 : Math.pow(this.bub, 1.6); } // the water needs heat to leave
  get still() { return this.s >= LOUD || this.wet <= 0; }
  get level() { return this.s >= LOUD ? 0 : smooth(2.6, 9.5, this.s) * (1 - smooth(16, 25.5, this.s)) * this.wet; }
  get pops() { return this.s >= LOUD ? 0 : 26 * smooth(4.5, 10, this.s) * Math.exp(-Math.max(0, this.s - 15) / 3.3) * this.wet; }
  get hiss() { return this.s >= LOUD ? 0 : smooth(0.3, 2.5, this.s) * (1 - 0.7 * smooth(8, 14, this.s)) * (1 - smooth(20, 26, this.s)) * this.wet; }
  get fizz() { return this.s >= LOUD ? 0 : smooth(13, 19, this.s) * (1 - smooth(22, 27.6, this.s)) * this.wet; }
  /** Everything that trembles, trembles this much. Exactly 0 when no water is leaving. */
  get tremble() { return this.s >= LOUD ? 0 : Math.max(this.level, 0.6 * smooth(4, 9, this.s) * (1 - smooth(24, 27.9, this.s)) * this.wet, 0.12 * smooth(5, 9, this.s) * this.wet); }
  get boil() { return this.s >= LOUD ? 0 : smooth(6, 9.5, this.s) * (1 - smooth(16, 21, this.s)) * this.wet; } // the glassy part
  get foam() { return smooth(11.5, 21, this.s) * (1 - 0.30 * smooth(0, 5, this.q) - 0.16 * smooth(5, 14, this.q)); }
  get lace() { return smooth(24, 28, this.s) * 0.35 + 0.65 * smooth(0, 4, this.q); }
  get solids() { return smooth(12, 27, this.s); }
  get clear() { return smooth(18, 28, this.s); } // while there is water in it, it is a little milky
  get brown() { return ramp(BROWN, this.q); }
  get melt() { return clamp(Math.pow(clamp((this.m * 13 - 1.1) / 11.7), 1.35)); }
  get ml() { return this.melt * BUTTER_ML - (BUTTER_ML - LEFT_ML) * smooth(7, 28, this.s); }
}

/** The block: a rounded slab that slides on the pan's floor. x, z, yaw in the pan's frame. */
export class Block {
  constructor() { this.reset(); }
  reset() { this.x = -0.5; this.z = 0.3; this.yaw = -0.28; this.vx = this.vz = this.w = 0; this.lean = [0, 0]; this.lv = [0, 0]; this.size(0); this.gone = false; this.rub = 0; }
  /** melted 0..1: it goes from below, and what is left flattens into a lens. */
  size(melt) { const f = Math.max(0, 1 - melt), k = Math.pow(f, 0.20); this.f = f; this.gone = f < 0.012; this.hx = BLOCK.hx * k; this.hz = BLOCK.hz * k; this.h = BLOCK.h * Math.pow(f, 0.62); this.r = Math.min(this.h * 0.48, lerp(0.10, 1.25, smooth(0.0, 0.55, melt)), this.hz * 0.95); this.film = smooth(0.012, 0.09, melt); this.corner = Math.min(this.hz * 0.96, lerp(0.10, 1.9, smooth(0.05, 0.8, melt))); }
  /** ax, az: the pan's own acceleration. push: {x, z, k} a thumb in the butter wants this point (pan frame) at (x, z), from local (lx, lz). Returns the speed of a knock against the wall, and where. */
  step(dt, ax, az, wallR, push) {
    if (this.gone) return null; const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n, mu = lerp(330, 14, this.film), drag = lerp(0.2, 0.75, this.film) + 2.4 * smooth(0.55, 0.95, 1 - this.f), I = (this.hx * this.hx + this.hz * this.hz) / 3; let hit = null;
    for (let k = 0; k < n; k++) {
      this.vx -= ax * h; this.vz -= az * h;
      if (push) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), rx = push.lx * c + push.lz * s, rz = -push.lx * s + push.lz * c, pvx = this.vx + this.w * rz, pvz = this.vz - this.w * rx; let fx = (push.x - this.x - rx) * 900 - pvx * 48, fz = (push.z - this.z - rz) * 900 - pvz * 48; const l = Math.hypot(fx, fz), m = 5200; if (l > m) { fx *= m / l; fz *= m / l; } this.vx += fx * h; this.vz += fz * h; this.w += (rz * fx - rx * fz) / (I * 2.2) * h; this.w *= 1 - 9 * h; }
      const v = Math.hypot(this.vx, this.vz), f = Math.min(v, mu * h); if (v > 1e-6) { const q = (v - f) / v * (1 - drag * h); this.vx *= q; this.vz *= q; } const wr = Math.min(Math.abs(this.w), mu * 1.4 / Math.sqrt(I) * h); this.w -= Math.sign(this.w) * wr; this.w *= 1 - drag * h;
      this.x += this.vx * h; this.z += this.vz * h; this.yaw += this.w * h;
      // four round corners against the wall
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw), cr = this.corner, R = wallR - 0.05; for (let i = 0; i < 4; i++) {
        const lx = (i & 1 ? 1 : -1) * (this.hx - cr), lz = (i & 2 ? 1 : -1) * (this.hz - cr), rx0 = lx * c + lz * s, rz0 = -lx * s + lz * c, px = this.x + rx0, pz = this.z + rz0, d = Math.hypot(px, pz), over = d + cr - R; if (over <= 0) continue; const nx = -px / d, nz = -pz / d; this.x += nx * over; this.z += nz * over; const rx = rx0 - nx * cr, rz = rz0 - nz * cr, vn = (this.vx + this.w * rz) * nx + (this.vz - this.w * rx) * nz;
        if (vn < 0) { const rn = rz * nx - rx * nz, j = -(1 + 0.62) * vn / (1 + rn * rn / I); this.vx += j * nx; this.vz += j * nz; this.w += j * rn / I; if (!hit || -vn > hit.v) hit = { v: -vn, x: px - nx * cr, z: pz - nz * cr, nx, nz }; }
      }
      for (let a = 0; a < 2; a++) { const e = a ? -az : -ax; this.lv[a] += (-this.lean[a] * 900 - this.lv[a] * 16 + e * 0.12) * h; this.lean[a] += this.lv[a] * h; }
    }
    if (hit) { this.lv[0] += hit.nx * -hit.v * 0.16; this.lv[1] += hit.nz * -hit.v * 0.16; } return hit;
  }
  local(x, z) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), dx = x - this.x, dz = z - this.z; return [dx * c - dz * s, dx * s + dz * c]; }
  get moving() { return Math.hypot(this.vx, this.vz) + Math.abs(this.w) * 2 > 0.05; }
}

// ------------------------------------------------------------------ the pool
export const POOL_W = 19.6;                       // the liquid's maps cover this many cm, centred on the pan
/** Height of the pan's inside above its floor. Must match world/pan.js. */
export const BED = `float bedAt(float r){ return r<=8.7?0.0:3.88*pow((r-8.7)/1.65,1.6129); }
float blockSdf(vec2 p,vec4 b,vec4 c){ vec2 d=p-b.xy; d=vec2(d.x*c.x-d.y*c.y,d.x*c.y+d.y*c.x); vec2 q=abs(d)-(b.zw-c.z); return length(max(q,0.0))+min(max(q.x,q.y),0.0)-c.z; }
`; // block: x z half-width half-depth | cos sin corner height
const HEAD = `uniform sampler2D uS; uniform float uW,uN,uDt; uniform vec4 uBlk,uBlk2; ${BED}
vec4 S(ivec2 c){ return texelFetch(uS,clamp(c,ivec2(0),ivec2(int(uN)-1)),0); } vec2 at(ivec2 c){ return (vec2(c)+0.5)/uN*uW-0.5*uW; }
float bed(ivec2 c){ vec2 p=at(c); float b=bedAt(length(p)); if(uBlk2.w>0.0) b+=uBlk2.w*smoothstep(0.10,-0.16,blockSdf(p,uBlk,uBlk2)); return b; }
`;
// velocities live on the faces between cells (r: height, g: u on the left face, b: v on the near face, a: how recently it was wet)
const VEL = `${HEAD} uniform vec2 uA; uniform vec4 uSwirl; uniform vec2 uBv; out vec4 o;
const float G=800.0;
float face(ivec2 c,ivec2 d,float u,float a,float tgt,float ks,float bv){ float hl=S(c-d).r,hr=S(c).r,bl=bed(c-d),br=bed(c); float hf=max(hl+bl,hr+br)-max(bl,br); if(hf<0.0004) return 0.0; u+=uDt*(a-G*((hr+br)-(hl+bl))/(uW/uN)); u+=(tgt-u)*min(1.0,ks*uDt); float k=0.45+0.27/(hf*hf+1e-5); u/=1.0+uDt*k; if(uBlk2.w>0.0){ vec2 p=0.5*(at(c)+at(c-d)); u=mix(u,bv,smoothstep(0.12,-0.10,blockSdf(p,uBlk,uBlk2))); } float m=0.45*uW/uN/uDt; return clamp(u,-m,m); }
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 s=S(c); vec2 p=at(c); float cs=uW/uN*0.5; vec2 pu=p-vec2(cs,0),pv=p-vec2(0,cs); float ru=length(pu)+1e-3,rv=length(pv)+1e-3; 
  float fu=ru<9.2?1.0-pow(ru/9.2,6.0):0.0,fv=rv<9.2?1.0-pow(rv/9.2,6.0):0.0; float om=uSwirl.x; vec2 out2=vec2(pu.x,pv.y)*om*om*uSwirl.z;
  float u=face(c,ivec2(1,0),s.g,uA.x+out2.x*fu,-om*pu.y*fu,uSwirl.y,uBv.x),v=face(c,ivec2(0,1),s.b,uA.y+out2.y*fv,om*pv.x*fv,uSwirl.y,uBv.y); if(c.x==0) u=0.0; if(c.y==0) v=0.0; o=vec4(s.r,u,v,s.a); }`;
const HGT = `${HEAD} uniform sampler2D uMean; uniform vec4 uSrc; out vec4 o; // uSrc: cm of melt to add round the block, cm of depth there should be on average (0: leave it), dry-off
float lim(ivec2 c){ vec4 s=S(c); float R=S(c+ivec2(1,0)).g,T=S(c+ivec2(0,1)).b; float f=(max(-s.g,0.0)+max(R,0.0)+max(-s.b,0.0)+max(T,0.0))*uDt*uN/uW; return f>0.95?0.95/f:1.0; }
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 s=S(c),r=S(c+ivec2(1,0)),t=S(c+ivec2(0,1)),l=S(c-ivec2(1,0)),b=S(c-ivec2(0,1)); int n=int(uN); if(c.x==n-1) r=vec4(0); if(c.y==n-1) t=vec4(0);
  float me=lim(c); float fl=s.g>0.0?s.g*l.r*lim(c-ivec2(1,0)):s.g*s.r*me, fr=r.g>0.0?r.g*s.r*me:r.g*r.r*lim(c+ivec2(1,0)), fb=s.b>0.0?s.b*b.r*lim(c-ivec2(0,1)):s.b*s.r*me, ft=t.b>0.0?t.b*s.r*me:t.b*t.r*lim(c+ivec2(0,1));
  float h=max(0.0,s.r+(fl-fr+fb-ft)*uDt*uN/uW); if(h>0.02){ float e0=s.r+bed(c),a=0.0; ivec2 D[4]=ivec2[4](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1)); for(int i=0;i<4;i++){ float hn=S(c+D[i]).r; if(hn>0.02) a+=hn+bed(c+D[i])-e0; } h=max(0.0,h+0.008*a); } // butter is a little thick: ripples as fine as a cell die at once
  vec2 p=at(c); if(uSrc.x>0.0&&uBlk2.w>0.0){ float d=blockSdf(p,uBlk,uBlk2); h+=uSrc.x*exp(-d*d/0.05); } 
  if(uSrc.y>0.0){ float m=textureLod(uMean,vec2(0.5),20.0).r; if(m>1e-5) h*=clamp(uSrc.y/m,0.97,1.03); } 
  float w=max(s.a*(1.0-uSrc.z),smoothstep(0.006,0.05,h)); o=vec4(h,s.gb,w); }`;
const SHOW = `${HEAD} out vec4 o; void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 s=S(c); int n=int(uN); float r=c.x<n-1?S(c+ivec2(1,0)).g:0.0,t=c.y<n-1?S(c+ivec2(0,1)).b:0.0; o=vec4(s.r,s.a,0.5*(s.g+r),0.5*(s.b+t)); }`;
// how high the surface stands, carried a little way out over the dry part, so that the edge against the wall can be drawn finer than a cell
const LEVELS = `${HEAD} out vec4 o; void main(){ ivec2 c=ivec2(gl_FragCoord.xy); float a=0.0,w=0.0; for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ ivec2 e=c+ivec2(i,j); float h=S(e).r; if(h<0.02) continue; float k=exp(-float(i*i+j*j)*(S(c).r>0.02?6.0:0.5))*min(1.0,h*8.0); a+=k*(h+bedAt(length(at(e)))); w+=k; } o=vec4(w>1e-4?a/w:-0.3,0.0,0.0,1.0); }`;
// what floats on it: foam, and two sets of coordinates that travel with the flow so that fine detail can be hung on them
const RIDE = `
#include <noise>
#include <hash>
uniform sampler2D uT0,uT1,uD; uniform float uW,uDt,uFoam,uHeal,uTear,uTime; uniform vec2 uReset; uniform vec4 uHole[8]; uniform vec4 uBlk,uBlk2; ${BED}
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){ vec2 p=(uv-0.5)*uW; vec4 d=textureLod(uD,uv,0.0); float sp=length(d.zw); vec2 b=uv-d.zw*uDt/uW; vec4 a=textureLod(uT0,b,0.0),e=textureLod(uT1,b,0.0); e+=(b-uv).xyxy*uW; if(uReset.x>0.5) e.xy=vec2(0); if(uReset.y>0.5) e.zw=vec2(0);
  float f=a.r; float k=2.6/256.0; float ne=0.0; for(int i=0;i<6;i++){ float g=float(i)*1.0472+0.3; ne+=textureLod(uT0,b+vec2(cos(g),sin(g))*k,0.0).r; } ne/=6.0;
  float wet=smoothstep(0.02,0.07,d.x); float seed=smoothstep(0.05,0.55,gn2(p*0.75+3.0)+0.5*gn2(p*2.1+9.0)+0.10*length(p)*0.3); float want=uFoam*(0.78+0.44*gn2(p*0.55+20.0)+0.16*gn2(p*1.9)); f+=(ne-f)*min(1.0,uDt*2.0*uHeal);
  float grow=uHeal*(0.95*ne+0.10+0.55*seed*step(0.001,uFoam)*(1.0-smoothstep(0.75,1.0,uFoam)))*max(0.0,want-f); float sink=0.55*max(0.0,f-want)*(1.0-0.0*seed); f+=uDt*(grow-sink); f-=f*min(1.0,uDt*uTear*smoothstep(5.0,20.0,sp+4.0*gn2(p*0.8+uTime*0.7))*(1.25-0.9*smoothstep(0.55,0.95,ne)));
  for(int i=0;i<8;i++){ if(uHole[i].w<=0.0) continue; vec2 q=p-uHole[i].xy; float r=length(q)*(1.0+0.35*gn2(p*3.1+uHole[i].xy*7.0)); f-=f*min(1.0,uDt*uHole[i].w*smoothstep(uHole[i].z,uHole[i].z*0.45,r)); }
  if(uBlk2.w>0.0) f*=smoothstep(-0.15,0.05,blockSdf(p,uBlk,uBlk2)); f=mix(f*(1.0-uDt*0.12),f,wet); o0=vec4(clamp(f,0.0,1.4),sp,ne,0.0); o1=e; }`;
// milk solids: each one is a grain with its own place, dragged along the floor
const GRAINS = `
#include <hash>
uniform sampler2D uP,uD; uniform float uW,uDt,uStart,uTime; out vec4 o; 
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 r=vec4(h22(c+ivec2(3,71)),h22(c+ivec2(91,17))); if(uStart>0.5){ float a=r.x*6.2831853,q=sqrt(r.y)*8.5; o=vec4(cos(a)*q,sin(a)*q,r.z,r.w); return; }
  vec4 g=texelFetch(uP,c,0); vec2 u=g.xy/uW+0.5; vec4 d=textureLod(uD,u,0.0); float e=1.0/64.0; vec2 sg=vec2(length(textureLod(uD,u+vec2(e,0),0.0).zw)-length(textureLod(uD,u-vec2(e,0),0.0).zw),length(textureLod(uD,u+vec2(0,e),0.0).zw)-length(textureLod(uD,u-vec2(0,e),0.0).zw));
  float sp=length(d.zw),up=smoothstep(0.8,3.0,sp); vec2 v=d.zw*(0.42+0.30*g.w)*up*smoothstep(0.03,0.12,d.x); float rr=length(g.xy); v-=g.xy/max(rr,0.1)*smoothstep(4.0,14.0,sp)*1.4*smoothstep(0.5,3.0,rr); v-=sg*0.5*up; g.xy+=v*uDt; rr=length(g.xy); if(rr>8.75) g.xy*=8.75/rr; o=g; }`;
const SPLAT_VS = `
#include <hash>
uniform sampler2D uP; uniform float uW,uPx,uSolids; out vec3 vK; void main(){ int n=textureSize(uP,0).x; ivec2 c=ivec2(gl_VertexID%n,gl_VertexID/n); vec4 g=texelFetch(uP,c,0); float in1=step(g.z,uSolids*1.02); float big=pow(g.w,3.5); float r=mix(0.016,0.075,big)*(0.6+0.4*smoothstep(g.z,g.z+0.25,uSolids)); vK=vec3(g.z*37.0,h21(c),r/uW*uPx); gl_Position=vec4(g.xy/uW*2.0,0.0,1.0); if(in1<0.5) gl_Position=vec4(3.0,3.0,0.0,1.0); gl_PointSize=max(2.0,r*2.6/uW*uPx); }`;
const SPLAT_FS = `
#include <noise>
in vec3 vK; out vec4 o; void main(){ vec2 q=(gl_PointCoord-0.5)*2.6; float a=atan(q.y,q.x); float r=length(q)*(1.0+0.30*sin(a*2.0+vK.x)+0.22*sin(a*3.0+vK.x*2.3)+0.14*sin(a*5.0+vK.x*1.7)); float k=smoothstep(1.05,1.05-min(0.9,1.2/max(vK.z,0.7)),r); o=vec4(k*min(1.0,vK.z*1.1),k*vK.y,0.0,1.0); }`;

const GRAIN = 56;
export class Liquid {
  constructor(q = 1) {
    const f32 = caps.float32, n = this.n = 128, m = this.m = q ? 256 : 192, near = { filter: 'nearest' }, fmt = f32 ? 'rgba32f' : 'rgba16f'; this.s = [0, 1].map(() => { const t = tex2D(n, n, fmt, near); return { t, f: fbo({ color: [t] }) }; });
    this.D = tex2D(n, n, 'rgba16f', { filter: 'mip' }); this.Df = fbo({ color: [this.D] }); this.E = tex2D(n, n, 'r16f'); this.Ef = fbo({ color: [this.E] }); this.ride = [0, 1].map(() => { const a = tex2D(m, m, 'rgba16f'), b = tex2D(m, m, 'rgba16f'); return { a, b, f: fbo({ color: [a, b] }) }; }); this.g = [0, 1].map(() => { const t = tex2D(GRAIN, GRAIN, fmt, near); return { t, f: fbo({ color: [t] }) }; });
    this.fn = q > 1 ? 1536 : q ? 1024 : 768; this.F = tex2D(this.fn, this.fn, 'rg8', { filter: 'mip', levels: 5 }); this.Ff = fbo({ color: [this.F] });
    this.p = { vel: fullProgram('butter/vel', VEL), hgt: fullProgram('butter/height', HGT), show: fullProgram('butter/show', SHOW), levels: fullProgram('butter/levels', LEVELS), ride: fullProgram('butter/ride', RIDE), grains: fullProgram('butter/grains', GRAINS), splat: new Program('butter/splat', SPLAT_VS, SPLAT_FS) };
    this.holes = Array.from({ length: 8 }, () => [0, 0, 0, 0]); this.hl = new Float32Array(32); this.acc = 0; this.phase = 0; this.stir = 0; this.owed = 0;
  }
  _swap(k) { this[k].reverse(); }
  clear() { for (const x of this.s) { bindFbo(x.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); } for (const x of this.ride) { bindFbo(x.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); } bindFbo(this.Df); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); bindFbo(this.Ef); gl.clearBufferfv(gl.COLOR, 0, [-0.3, 0, 0, 1]); genMips(this.D); resetProgramCache(); pass(this.p.grains, this.g[0].f, { uStart: 1 }); this.phase = 0; this.stir = 0; this.owed = 0; this.acc = 0; this.holes.forEach(h => h[3] = 0); this.splat(0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  /** A bubble that has just burst, or a breath: foam goes away here for a moment. k: per second. */
  hole(x, z, r, k, sec) { const h = this.holes.reduce((a, b) => (a[4] || 0) <= (b[4] || 0) ? a : b); h[0] = x; h[1] = z; h[2] = r; h[3] = k; h[4] = sec; }
  /** o: {ax, az (cm/s2 felt by the liquid), swirl (rad/s), block, melt (ml that ran off the block now), ml (what there should be), foam, heal, solids} */
  step(dt, o) {
    resetProgramCache(); const P = this.p, n = this.n, H = 1 / 300, B = o.block, on = B && !B.gone && B.f < 0.999; const uBlk = on ? [B.x, B.z, B.hx, B.hz] : [0, 0, 0, 0], uBlk2 = on ? [Math.cos(B.yaw), Math.sin(B.yaw), B.corner, Math.min(0.9, B.h) * smooth(0.0, 0.12, B.f - 0.012)] : [1, 0, 0, 0], U = { uW: POOL_W, uN: n, uDt: H, uBlk, uBlk2 };
    this.acc = Math.min(this.acc + dt, 0.1); let k = Math.floor(this.acc / H); this.acc -= k * H; const l = Math.hypot(o.ax, o.az), c = l > 420 ? 420 / l : 1, ds = POOL_W * POOL_W, sw = o.swirl || 0; let first = true;
    const per = on ? 2 * (B.hx + B.hz) * 2 * 0.396 : 1; while (k-- > 0) { pass(P.vel, this.s[1].f, { ...U, uS: this.s[0].t, uA: [o.ax * c, o.az * c], uSwirl: [sw, Math.min(3.2, Math.abs(sw) * 0.8), 0.28, 0], uBv: on ? [B.vx, B.vz] : [0, 0] }); this._swap('s'); pass(P.hgt, this.s[1].f, { ...U, uS: this.s[0].t, uMean: this.D, uSrc: [first && on ? o.melt / per : 0, first && o.ml > 1.5 ? o.ml / ds : 0, first ? 1 - Math.exp(-dt * 0.35) : 0, 0] }); this._swap('s'); first = false; }
    pass(P.show, this.Df, { ...U, uS: this.s[0].t }); pass(P.levels, this.Ef, { ...U, uS: this.s[0].t }); genMips(this.D);
    // detail coordinates are renewed as the liquid travels, never while it stands still, so a quiet pan has nothing moving in it
    this.stir += (clamp((l / 260 + Math.abs(sw) * 0.45 + (on ? Math.hypot(B.vx, B.vz) * 0.03 : 0)), 0, 2) - this.stir) * (1 - Math.exp(-dt / 0.5)); if (this.stir > 0.06) this.owed = 1.05; const go = Math.max(this.stir * 0.6, this.owed > 0 ? 0.55 : 0, (o.churn || 0) * 0.6), a0 = this.phase; this.phase += dt * go; this.owed -= dt * go; const r0 = this.phase >= 1, r1 = a0 < 0.5 && this.phase >= 0.5; if (r0) this.phase -= 1;
    this.holes.forEach((h, i) => { h[4] = (h[4] || 0) - dt; if (h[4] <= 0) h[3] = 0; this.hl.set(h.slice(0, 4), i * 4); });
    const R = this.ride; pass(P.ride, R[1].f, { uT0: R[0].a, uT1: R[0].b, uD: this.D, uW: POOL_W, uDt: dt, uFoam: o.foam, uHeal: o.heal ?? 0.5, uTear: o.tear ?? 3, uTime: o.t || 0, uReset: [r0 ? 1 : 0, r1 ? 1 : 0], uHole: this.hl, uBlk, uBlk2 }); this._swap('ride');
    if (o.solids > 0.01) { pass(P.grains, this.g[1].f, { uP: this.g[0].t, uD: this.D, uW: POOL_W, uDt: dt, uStart: 0 }); this._swap('g'); this.splat(o.solids); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  splat(solids) { bindFbo(this.Ff); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); if (solids > 0.01) { resetProgramCache(); this.p.splat.use().set({ uP: this.g[0].t, uW: POOL_W, uPx: this.fn, uSolids: solids }); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.POINTS, 0, GRAIN * GRAIN); gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); } genMips(this.F); }
  /** Straight to the end: a still pool of ml, with its lace and its flecks. */
  rest(ml, foam, solids) { this.clear(); const o = { ax: 0, az: 0, swirl: 0, block: null, melt: 0, ml: 0, foam, heal: 6, solids }; resetProgramCache(); pass(FILL(), this.s[0].f, { uW: POOL_W, uH: ml / 236 }); for (let i = 0; i < 40; i++) this.step(0.05, { ...o, ml }); }
  /** Coordinates for the two sets of detail, and how much each one counts. */
  get blend() { return 1 - Math.abs(2 * this.phase - 1); }
}
let _fill = null; const FILL = () => _fill || (_fill = fullProgram('butter/fill', `uniform float uW,uH; out vec4 o; ${BED} void main(){ float b=bedAt(length((uv-0.5)*uW)); float h=max(0.0,uH-b); o=vec4(h,0.0,0.0,h>0.0?1.0:0.0); }`));
export { TAU };
