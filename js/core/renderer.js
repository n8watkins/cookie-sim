// renderer.js: the frame. Shadow maps -> lit scene -> ambient occlusion -> temporal supersampling -> lens -> film.
import { gl, caps, tex2D, tex3D, texCube, fbo, freeTex, freeFbo, bindFbo, pass, Program, fullProgram, UBO, chunk, reserveGlobals, setGlobalTexture, bindGlobals, genMips, readPixels, resetProgramCache } from './gl.js';
import { FRAME_FIELDS } from './shaderlib.js';
import { m4, v3, clamp, lerp } from './mathx.js';

// ------------------------------------------------------------------ materials
const VERT = `
#include <frame>
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUV; layout(location=3) in vec4 aAux;
layout(location=4) in vec4 iA; layout(location=5) in vec4 iB; layout(location=6) in vec4 iC;
uniform mat4 uModel; uniform float uInst;
out vec3 vP; out vec3 vN; out vec2 vUV; out vec4 vAux; out vec4 vI; out vec3 vO;
vec3 qrot(vec4 q,vec3 v){ return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
HOOK
void main(){
  vec3 p=aPos,n=aNrm; vI=iC; vAux=aAux; vUV=aUV;
  #ifdef VERTEX_HOOK
  vertex(p,n);
  #endif
  #ifdef KEEP_LOCAL
  vO=aPos;
  #else
  vO=p;
  #endif
  if(uInst>0.5){ p=qrot(iB,p*iA.w)+iA.xyz; n=qrot(iB,n); }
  #ifdef WORLD_HOOK
  vec4 w=uModel*vec4(p,1.0); vec3 wn=mat3(uModel)*n; world(w.xyz,wn); vP=w.xyz; vN=wn; gl_Position=F_viewProj*w;
  #else
  vec4 w=uModel*vec4(p,1.0); vP=w.xyz; vN=mat3(uModel)*n; gl_Position=F_viewProj*w;
  #endif
}`;

const FRAG_HEAD = `
#include <frame>
#include <noise>
#include <noisetex>
#include <colour>
#include <light>
in vec3 vP; in vec3 vN; in vec2 vUV; in vec4 vAux; in vec4 vI; in vec3 vO;
uniform mat4 uModel;
struct V { vec3 P; vec3 N; vec2 uv; vec4 aux; vec4 inst; vec3 O; bool front; };
// the ray this fragment lies on, valid for perspective and orthographic views alike
void viewRay(out vec3 ro,out vec3 rd){ if(F_cam.w>0.5){ rd=F_camDir.xyz; ro=vP-rd*120.0; } else { ro=F_cam.xyz; rd=normalize(vP-ro); } }
float depthOf(vec3 P){ vec4 c=F_viewProj*vec4(P,1.0); return clamp(c.z/c.w*0.5+0.5,0.0,1.0); }
`;
const FRAG_MAIN = `
#if defined(PASS_SHADOW)
void main(){
  #if defined(CUSTOM_DEPTH) || defined(ALPHA_TEST)
  V v; v.P=vP; v.N=normalize(vN); v.uv=vUV; v.aux=vAux; v.inst=vI; v.O=vO; v.front=gl_FrontFacing;
  Surf s=newSurf(v.P,v.N); surface(s,v);
  #ifdef CUSTOM_DEPTH
  gl_FragDepth=depthOf(s.P);
  #endif
  #endif
}
#elif defined(PASS_BLEND)
layout(location=0) out vec4 oCol;
void main(){
  V v; v.front=gl_FrontFacing; v.P=vP; v.N=normalize(vN)*(v.front?1.0:-1.0); v.uv=vUV; v.aux=vAux; v.inst=vI; v.O=vO;
  Surf s=newSurf(v.P,v.N); surface(s,v);
  Lit l=shade(s,normalize(F_cam.xyz-s.P),gl_FragCoord.xy);
  oCol=vec4(l.direct+l.indirect,s.alpha);
  #ifdef CUSTOM_DEPTH
  gl_FragDepth=depthOf(s.P);
  #endif
}
#elif defined(PASS_ENV)
layout(location=0) out vec4 oCol;
void main(){
  V v; v.front=gl_FrontFacing; v.P=vP; v.N=normalize(vN)*(v.front?1.0:-1.0); v.uv=vUV; v.aux=vAux; v.inst=vI; v.O=vO;
  Surf s=newSurf(v.P,v.N); surface(s,v);
  Lit l=shade(s,normalize(F_cam.xyz-s.P),gl_FragCoord.xy);
  oCol=vec4(l.direct+l.indirect,1.0);
}
#else
#include <output>
void main(){
  V v; v.front=gl_FrontFacing; v.P=vP; v.N=normalize(vN)*(v.front?1.0:-1.0); v.uv=vUV; v.aux=vAux; v.inst=vI; v.O=vO;
  Surf s=newSurf(v.P,v.N); surface(s,v);
  Lit l=shade(s,normalize(F_cam.xyz-s.P),gl_FragCoord.xy);
  emitLit(l,s.N,s.rough);
  #ifdef CUSTOM_DEPTH
  gl_FragDepth=depthOf(s.P);
  #endif
}
#endif`;

export class Material {
  /**
   * name; frag: GLSL defining void surface(inout Surf s, in V v) plus any uniforms/functions
   * vert: optional GLSL defining void vertex(inout vec3 p, inout vec3 n) (object space)
   * opts: { customDepth, alphaTest, blend:'alpha'|'add'|'premul', refract (needs blend; samples uRefr), twoSided, noShadow, noEnv, unlit (only s.emit), world (GLSL void world(inout vec3 w, inout vec3 n)), defines, uniforms }
   */
  constructor(name, frag, opts = {}) {
    this.name = name; this.frag = frag; this.opts = opts; this.vert = opts.vert || ''; this.uniforms = opts.uniforms || {};
    this.programs = {};
  }
  program(passName, quality) {
    const key = passName + quality;
    let p = this.programs[key];
    if (!p) {
      const d = { ['PASS_' + passName]: true, QUALITY: passName === 'ENV' ? 0 : quality, ...(this.opts.defines || {}) };
      if (this.opts.customDepth) d.CUSTOM_DEPTH = true;
      if (this.opts.alphaTest) d.ALPHA_TEST = true;
      if (this.vert) d.VERTEX_HOOK = true;
      if (this.opts.world) d.WORLD_HOOK = true;
      if (this.opts.unlit) d.UNLIT = true;
      if (passName === 'ENV') d.NO_ENVSPEC = true;
      const vs = VERT.replace('HOOK', () => (this.vert || '') + (this.opts.world || ''));
      p = this.programs[key] = new Program(`${this.name}/${passName}`, vs, FRAG_HEAD + this.frag + FRAG_MAIN, d);
    }
    return p;
  }
  warm(quality) { if (this.opts.blend) this.program('BLEND', quality); else { this.program('MAIN', quality); if (!this.opts.noShadow) this.program('SHADOW', quality); if (!this.opts.noEnv) this.program('ENV', quality); } }
}

/** A thing in the world: mesh + material + transform. */
export class Item {
  constructor(mesh, material, opts = {}) {
    this.mesh = mesh; this.mat = material; this.model = opts.model || m4.id(); this.visible = opts.visible !== false;
    this.uniforms = opts.uniforms || {}; this.shadow = opts.shadow !== false && !material.opts.noShadow && !material.opts.blend; this.env = opts.env !== false && !material.opts.noEnv && !material.opts.blend;
    this.main = opts.main !== false; this.order = opts.order || 0; this.name = opts.name || material.name; this.instances = opts.instances || null; // {vao?, count}
    this.update = opts.update || null; this.bound = opts.bound || null; // [x, y, z, radius] in world cm: skipped when outside the picture
  }
}

// ------------------------------------------------------------------ full-screen shaders
chunk('depthutil', `
uniform mat4 uInvVP; uniform vec2 uNF;
float linZ(float d){ float n=uNF.x,f=uNF.y; return 2.0*n*f/(f+n-(d*2.0-1.0)*(f-n)); }
vec3 worldAt(vec2 uv,float d){ vec4 p=uInvVP*vec4(uv*2.0-1.0,d*2.0-1.0,1.0); return p.xyz/p.w; }
vec3 octDec(vec2 e){ e=e*2.0-1.0; vec3 n=vec3(e,1.0-abs(e.x)-abs(e.y)); float t=max(-n.z,0.0); n.x+=n.x>=0.0?-t:t; n.y+=n.y>=0.0?-t:t; return normalize(n); }
`);

const AO_FS = `
#include <hash>
#include <depthutil>
uniform sampler2D uDepth,uNrm; uniform vec4 uRes; uniform vec4 uAO; uniform vec3 uCamP; uniform float uProjK;
out float o;
void main(){
  float d=textureLod(uDepth,uv,0.0).r; if(d>=0.99999){ o=1.0; return; }
  vec3 P=worldAt(uv,d); vec3 N=octDec(textureLod(uNrm,uv,0.0).xy); vec3 V=normalize(uCamP-P); float z=linZ(d);
  float rpx=clamp(uAO.x*uProjK/z,3.0,uRes.x*0.16); float n0=ign(gl_FragCoord.xy,uAO.z), n1=ign(gl_FragCoord.yx+37.0,uAO.z);
  float occ=0.0; const int DIRS=3; const int STEPS=5;
  P+=N*0.02+V*0.01*z*0.01;
  for(int i=0;i<DIRS;i++){ float a=(float(i)+n0)*3.14159265/float(DIRS); vec2 dir=vec2(cos(a),sin(a));
    for(int k=0;k<2;k++){ vec2 dd=k==0?dir:-dir; float h=0.0;
      for(int j=0;j<STEPS;j++){ float t=(float(j)+n1)/float(STEPS); t*=t; vec2 u=uv+dd*max(t*rpx,1.5*float(j+1))*uRes.zw; if(any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1)))) break;
        vec3 Q=worldAt(u,textureLod(uDepth,u,0.0).r)-P; float l2=dot(Q,Q); float f=sat1(1.0-l2/(uAO.x*uAO.x)); float c=dot(Q,N)*inversesqrt(l2+1e-4); h=max(h,c*f); }
      occ+=h; } }
  o=clamp(1.0-occ/float(DIRS*2)*uAO.y,0.0,1.0);
}`.replace('#include <hash>', '#include <hash>\nfloat sat1(float x){ return clamp(x,0.0,1.0); }');

const AOBLUR_FS = `
#include <depthutil>
uniform sampler2D uAOTex,uDepth; uniform vec4 uRes; uniform vec2 uDir; out float o;
void main(){ float z=linZ(textureLod(uDepth,uv,0.0).r); float s=0.0,w=0.0; for(int i=-3;i<=3;i++){ vec2 u=uv+uDir*float(i)*uRes.zw; float zz=linZ(textureLod(uDepth,u,0.0).r); float k=exp(-float(i*i)*0.16)*exp(-abs(zz-z)*8.0/max(z*0.05,0.4)); s+=k*textureLod(uAOTex,u,0.0).r; w+=k; } o=s/max(w,1e-4); }`;

const COMBINE_FS = `
uniform sampler2D uDirect,uIndirect,uAOTex; out vec4 o;
void main(){ vec3 d=textureLod(uDirect,uv,0.0).rgb,i=textureLod(uIndirect,uv,0.0).rgb; float a=textureLod(uAOTex,uv,0.0).r; vec3 alb=i/(max(i.r,max(i.g,i.b))+1e-4);
  vec3 ao=pow(vec3(a),1.0-0.35*alb*0.6); o=vec4(d*mix(1.0,a,0.25)+i*ao,1.0); if(any(isnan(o))||any(isinf(o))) o=vec4(0,0,0,1); o.rgb=min(o.rgb,vec3(600.0)); }`;

const TAA_FS = `
#include <depthutil>
uniform sampler2D uCur,uHist,uDepth; uniform vec4 uRes; uniform vec4 uOut; uniform vec2 uJit; uniform mat4 uPrevVP; uniform vec4 uP; out vec4 o;
vec3 Y(vec3 c){ return vec3(0.25*c.r+0.5*c.g+0.25*c.b,0.5*c.r-0.5*c.b,-0.25*c.r+0.5*c.g-0.25*c.b); }
vec3 iY(vec3 c){ return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z); }
vec3 T(vec3 c){ return c/(1.0+max(c.r,max(c.g,c.b))*uP.w); } vec3 iT(vec3 c){ return c/max(1.0-max(c.r,max(c.g,c.b))*uP.w,1e-3); }
vec3 hist(vec2 u){ vec2 p=u*uOut.xy; vec2 c=floor(p-0.5)+0.5; vec2 f=p-c; vec2 w0=f*(-0.5+f*(1.0-0.5*f)),w1=1.0+f*f*(-2.5+1.5*f),w2=f*(0.5+f*(2.0-1.5*f)),w3=f*f*(-0.5+0.5*f); vec2 w12=w1+w2; vec2 t0=(c-1.0)*uOut.zw,t3=(c+2.0)*uOut.zw,t12=(c+w2/w12)*uOut.zw;
  vec4 r=vec4(0); r+=vec4(T(textureLod(uHist,vec2(t12.x,t0.y),0.0).rgb),1)*w12.x*w0.y; r+=vec4(T(textureLod(uHist,vec2(t0.x,t12.y),0.0).rgb),1)*w0.x*w12.y; r+=vec4(T(textureLod(uHist,t12,0.0).rgb),1)*w12.x*w12.y; r+=vec4(T(textureLod(uHist,vec2(t3.x,t12.y),0.0).rgb),1)*w3.x*w12.y; r+=vec4(T(textureLod(uHist,vec2(t12.x,t3.y),0.0).rgb),1)*w12.x*w3.y; return max(r.rgb/r.a,0.0); }
void main(){
  vec2 p=uv*uRes.xy; ivec2 c=ivec2(floor(p+uJit)); ivec2 mx=ivec2(uRes.xy)-1; vec3 m1=vec3(0),m2=vec3(0); vec3 acc=vec3(0); float wa=0.0,wmax=0.0; float cd=1.0; ivec2 cb=c; vec3 mn=vec3(1e9),mxx=vec3(-1e9);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 q=clamp(c+ivec2(i,j),ivec2(0),mx); vec3 s=Y(T(texelFetch(uCur,q,0).rgb)); vec2 d=(vec2(q)+0.5-uJit)-p; float w=exp(-2.4*dot(d,d)); acc+=s*w; wa+=w; if(i==0&&j==0) wmax=w; m1+=s; m2+=s*s; mn=min(mn,s); mxx=max(mxx,s); float z=texelFetch(uDepth,q,0).r; if(z<cd){ cd=z; cb=q; } }
  vec3 cur=acc/wa; m1/=9.0; m2/=9.0; vec3 sd=sqrt(max(m2-m1*m1,0.0)); 
  vec3 W=worldAt(uv,cd); vec4 pc=uPrevVP*vec4(W,1.0); vec2 pu=pc.xy/pc.w*0.5+0.5;
  float a=uP.x; if(any(lessThan(pu,vec2(0)))||any(greaterThan(pu,vec2(1)))||uP.y<0.5) a=1.0;
  vec3 h=Y(hist(pu)); vec3 lo=max(mn,m1-sd*uP.z),hi=min(mxx,m1+sd*uP.z); vec3 ce=0.5*(lo+hi),ex=0.5*(hi-lo)+1e-4; vec3 of=(h-ce)/ex; float k=max(abs(of.x),max(abs(of.y),abs(of.z))); if(k>1.0) h=ce+(h-ce)/k;
  float vel=length((pu-uv)*uOut.xy); a=mix(a,max(a,0.16),clamp(vel*0.25,0.0,1.0)); a=mix(a*clamp(wmax*1.6,0.25,1.0),1.0,step(0.999,a));
  o=vec4(iT(max(iY(mix(h,cur,a)),0.0)),1.0); }`;

const COCDOWN_FS = `
#include <depthutil>
uniform sampler2D uCol,uDepth; uniform vec4 uOut; uniform vec4 uLens; out vec4 o;
float coc(float z){ return clamp(uLens.x*(z-uLens.y)/z,-uLens.z,uLens.z); }
void main(){ vec3 s=vec3(0); float w=0.0; float cm=0.0,cn=1e9; for(int i=0;i<4;i++){ vec2 u=uv+(vec2(float(i&1),float(i>>1))-0.5)*uOut.zw; vec3 c=textureLod(uCol,u,0.0).rgb; float z=linZ(textureLod(uDepth,u,0.0).r); float k=1.0/(1.0+max(c.r,max(c.g,c.b))); s+=c*k; w+=k; float cc=coc(z); cn=min(cn,cc); cm+=cc; } o=vec4(s/w,cn<0.0?cn:cm*0.25); }`;

const BOKEH_FS = `
uniform sampler2D uHalf; uniform vec4 uRes; uniform vec4 uLens; uniform float uSeed; out vec4 o;
float hsh(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
void main(){ vec4 c=textureLod(uHalf,uv,0.0); float cs=abs(c.a)*0.5; vec3 col=c.rgb; float tot=1.0; float r=RADS; float ang=uSeed; float R=uLens.z*0.5; float cov=0.0,covw=0.0;
  for(int i=0;i<TAPS;i++){ if(r>R) break; ang+=2.39996323; vec2 u=uv+vec2(cos(ang),sin(ang))*uRes.zw*r; vec4 s=textureLod(uHalf,u,0.0); float ss=abs(s.a)*0.5; if(s.a>c.a) ss=min(ss,cs*2.0); float m=smoothstep(r-0.75,r+0.75,ss); col+=mix(col/tot,s.rgb,m); tot+=1.0; if(s.a<0.0){ cov+=m; } covw+=1.0; r+=RADS/r; }
  float near=clamp(cov/max(covw,1.0)*2.2,0.0,1.0); o=vec4(col/tot,max(smoothstep(0.4,1.6,cs*2.0)*step(0.0,c.a),max(near,c.a<0.0?smoothstep(0.4,1.6,cs*2.0):0.0))); }`;

const BOKFILL_FS = `uniform sampler2D uSrc; uniform vec4 uRes; out vec4 o; void main(){ vec4 s=vec4(0); float w=0.0; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec4 c=textureLod(uSrc,uv+vec2(i,j)*uRes.zw,0.0); float k=(i==0?2.0:1.0)*(j==0?2.0:1.0); s+=c*k; w+=k; } o=s/w; }`;

const DOWN_FS = `
uniform sampler2D uSrc; uniform vec4 uRes; uniform float uFirst; out vec4 o; vec3 S(vec2 d){ return min(textureLod(uSrc,uv+d*uRes.zw,0.0).rgb,vec3(80.0)); }
void main(){ vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1)); o=vec4(e*0.125+(a+c+g+i)*0.03125+(b+d+f+h)*0.0625+(j+k+l+m)*0.125,1.0); }`;
const UP_FS = `
uniform sampler2D uSrc; uniform vec4 uRes; out vec4 o; 
void main(){ vec2 d=uRes.zw; vec3 s=textureLod(uSrc,uv,0.0).rgb*4.0; s+=(textureLod(uSrc,uv+vec2(d.x,0),0.0).rgb+textureLod(uSrc,uv-vec2(d.x,0),0.0).rgb+textureLod(uSrc,uv+vec2(0,d.y),0.0).rgb+textureLod(uSrc,uv-vec2(0,d.y),0.0).rgb)*2.0; s+=textureLod(uSrc,uv+d,0.0).rgb+textureLod(uSrc,uv-d,0.0).rgb+textureLod(uSrc,uv+vec2(d.x,-d.y),0.0).rgb+textureLod(uSrc,uv+vec2(-d.x,d.y),0.0).rgb; o=vec4(s/16.0,1.0); }`;

const FINAL_FS = `
#include <colour>
#include <hash>
uniform sampler2D uSharp,uBlur,uBloom,uBloomWide,uDepth; uniform vec4 uOut; uniform vec4 uGrade; uniform vec4 uGrade2; uniform vec3 uTint; uniform float uTime,uFade,uDof,uBloomNorm; uniform vec3 uFadeCol; out vec4 o;
// smooth filmic curve: gentle toe, long shoulder, keeps browns rich instead of grey
vec3 film(vec3 x){ const float A=0.22,B=0.30,C=0.10,D=0.20,E=0.012,F=0.30; vec3 n=((x*(A*x+C*B)+D*E)/(x*(A*x+B)+D*F))-E/F; const float W=9.0; float w=((W*(A*W+C*B)+D*E)/(W*(A*W+B)+D*F))-E/F; return n/w; }
vec3 smp(vec2 u){ vec3 c=textureLod(uSharp,u,0.0).rgb; if(uDof>0.5){ vec4 b=textureLod(uBlur,u,0.0); c=mix(c,b.rgb,b.a); } return c; }
void main(){
  vec2 q=uv-0.5; float r2=dot(q,q); vec2 ca=q*r2*uGrade2.x*uOut.zw*uOut.x*0.004;
  vec3 c=smp(uv); 
  if(uGrade2.x>0.0){ c.r=smp(uv+ca).r; c.b=smp(uv-ca).b; }
  // light sharpening, only where the lens is in focus
  if(uGrade2.y>0.0){ vec3 n=smp(uv+vec2(0,uOut.w)),s=smp(uv-vec2(0,uOut.w)),e=smp(uv+vec2(uOut.z,0)),w=smp(uv-vec2(uOut.z,0)); vec3 mn=min(c,min(min(n,s),min(e,w))),mx=max(c,max(max(n,s),max(e,w))); vec3 sh=c+(4.0*c-n-s-e-w)*uGrade2.y; c=clamp(sh,mn,mx); }
  vec3 bl=textureLod(uBloom,uv,0.0).rgb*uBloomNorm, bw=textureLod(uBloomWide,uv,0.0).rgb*uBloomNorm;
  c=mix(c,bl,uGrade.y)+bw*vec3(1.0,0.42,0.18)*uGrade.y*0.22; // halation: film glows red-orange around highlights
  c*=uGrade.x*uTint; c*=mix(1.0,1.0/(1.0+r2*r2*9.0+r2*0.9),uGrade.z);
  c=film(c*1.9);
  float l=luma(c); c=mix(vec3(l),c,uGrade2.z); c=mix(c,c*c*(3.0-2.0*c),uGrade2.w);
  c=mix(uFadeCol,c,uFade);
  vec3 s=toSrgb(sat3(c)); float g=(h21(ivec2(gl_FragCoord.xy)+ivec2(int(uTime*24.0)*131,int(uTime*24.0)*71))-0.5); float g2=(h21(ivec2(gl_FragCoord.xy)+ivec2(int(uTime*24.0)*37+911,7))-0.5);
  s+=(g+g2)*uGrade.w*(0.35+0.65*(1.0-l))*0.5; s+=(g2)/255.0; o=vec4(s,1.0); }`.replace('#include <hash>', '#include <hash>\nvec3 sat3(vec3 x){ return clamp(x,0.0,1.0); }');

const PREFILTER_FS = `
uniform samplerCube uSrc; uniform float uRough; uniform int uFace; uniform float uSize; out vec4 o;
vec3 dirOf(int f,vec2 p){ if(f==0) return vec3(1,-p.y,-p.x); if(f==1) return vec3(-1,-p.y,p.x); if(f==2) return vec3(p.x,1,p.y); if(f==3) return vec3(p.x,-1,-p.y); if(f==4) return vec3(p.x,-p.y,1); return vec3(-p.x,-p.y,-1); }
float rad(uint b){ b=(b<<16u)|(b>>16u); b=((b&0x55555555u)<<1u)|((b&0xAAAAAAAAu)>>1u); b=((b&0x33333333u)<<2u)|((b&0xCCCCCCCCu)>>2u); b=((b&0x0F0F0F0Fu)<<4u)|((b&0xF0F0F0F0u)>>4u); b=((b&0x00FF00FFu)<<8u)|((b&0xFF00FF00u)>>8u); return float(b)*2.3283064365386963e-10; }
void main(){ vec3 N=normalize(dirOf(uFace,uv*2.0-1.0)); if(uRough<0.01){ o=vec4(textureLod(uSrc,N,0.0).rgb,1.0); return; }
  vec3 up=abs(N.y)<0.99?vec3(0,1,0):vec3(1,0,0); vec3 X=normalize(cross(up,N)),Y=cross(N,X); float a=uRough*uRough; vec3 s=vec3(0); float w=0.0; const int NS=64;
  for(int i=0;i<NS;i++){ float u1=(float(i)+0.5)/float(NS),u2=rad(uint(i)); float ph=6.2831853*u2; float ct=sqrt((1.0-u1)/(1.0+(a*a-1.0)*u1)),st=sqrt(1.0-ct*ct); vec3 H=X*(st*cos(ph))+Y*(st*sin(ph))+N*ct; vec3 L=2.0*dot(N,H)*H-N; float nl=dot(N,L); if(nl>0.0){ float d=ct*ct*(a*a-1.0)+1.0; float D=a*a/(3.14159*d*d); float pdf=D*0.25+1e-4; float sa=1.0/(float(NS)*pdf),st2=4.0*3.14159/(6.0*uSize*uSize); float lod=max(0.0,0.5*log2(sa/st2)+0.7); s+=min(textureLod(uSrc,L,lod).rgb,vec3(60.0))*nl; w+=nl; } }
  o=vec4(s/max(w,1e-3),1.0); }`;

// ------------------------------------------------------------------ the renderer
const CUBE_DIRS = [ // forward, up for each cube face
  [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
];

export class Renderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.quality = opts.quality ?? 2; this.scale = opts.scale ?? 1; this.maxPixels = opts.maxPixels ?? 2560 * 1440;
    this.frame = 0; this.time = 0; this.items = []; this.historyValid = false;
    reserveGlobals(['uShadow0', 'uShadow1', 'uEnvA', 'uEnvB', 'uNoise', 'uDetail']);
    this.ubo = new UBO(0, FRAME_FIELDS);
    this.camera = { pos: [0, 30, 60], target: [0, 0, 0], up: [0, 1, 0], fov: 0.6, near: 1.5, far: 900, focus: 60, aperture: 0.0, aoRadius: 4, aoStrength: 1.5 };
    this.grade = { exposure: 1, bloom: 0.06, vignette: 0.7, grain: 0.035, chroma: 1, sharpen: 0.12, saturation: 1.06, contrast: 0.12, tint: [1, 1, 1], fade: 1, fadeCol: [0, 0, 0] };
    this.lights = [ // two shadow casters
      { pos: [0.4, 0.8, 0.3], spot: false, axis: [0, -1, 0], cosOuter: -2, color: [0, 0, 0], radius: 0.05, center: [0, 0, 0], extent: 60, fov: 1.0 },
      { pos: [0, 80, 0], spot: true, axis: [0, -1, 0], cosOuter: 0.5, color: [0, 0, 0], radius: 6, center: [0, 0, 0], extent: 60, fov: 1.2 },
    ];
    this.points = [{ pos: [0, 0, 0], color: [0, 0, 0], radius: 2 }, { pos: [0, 0, 0], color: [0, 0, 0], radius: 2 }, { pos: [0, 0, 0], color: [0, 0, 0], radius: 2 }];
    this.window = { center: [0, 0, 0], halfW: 1, halfH: 1, axis: 0, enabled: false };
    this.env = { blend: 0, intensity: 1, pos: [0, 12, 0], min: [-200, -90, -160], max: [200, 170, 200], correct: true, floor: 0 };
    this.sh = new Float32Array(36);
    this.shA = new Float32Array(36); this.shB = new Float32Array(36);
    const n = this.quality >= 1 ? 2048 : 1024;
    this.shadowTex = [0, 1].map(() => tex2D(n, n, 'depth32f', { filter: 'nearest' }));
    this.shadowFbo = this.shadowTex.map(t => fbo({ depth: t })); this.shadowSize = n;
    setGlobalTexture('uShadow0', 0, this.shadowTex[0]); setGlobalTexture('uShadow1', 1, this.shadowTex[1]);
    this.envSize = opts.envSize || 128; this.envLevels = this.envSize >= 128 ? 6 : 5;
    this.envCubes = [0, 1].map(() => texCube(this.envSize, 'rgba16f', this.envLevels));
    this.envFbos = this.envCubes.map(c => Array.from({ length: this.envLevels }, (_, l) => Array.from({ length: 6 }, (_, f) => fbo({ color: [{ tex: c, level: l, face: f }] }))));
    setGlobalTexture('uEnvA', 2, this.envCubes[0]); setGlobalTexture('uEnvB', 3, this.envCubes[1]);
    this.capCube = texCube(this.envSize, 'rgba16f', Math.log2(this.envSize) + 1);
    this.capDepth = tex2D(this.envSize, this.envSize, 'depth24', { filter: 'nearest' });
    this.capFbos = Array.from({ length: 6 }, (_, f) => fbo({ color: [{ tex: this.capCube, face: f }], depth: this.capDepth }));
    this.shCube = texCube(16, 'rgba16f', 1);
    this.shDepth = tex2D(16, 16, 'depth24', { filter: 'nearest' });
    this.shFbos = Array.from({ length: 6 }, (_, f) => fbo({ color: [{ tex: this.shCube, face: f }], depth: this.shDepth }));
    this.p = {
      ao: fullProgram('ao', AO_FS), aoBlur: fullProgram('aoBlur', AOBLUR_FS), combine: fullProgram('combine', COMBINE_FS), taa: fullProgram('taa', TAA_FS),
      coc: fullProgram('coc', COCDOWN_FS), bokeh: fullProgram('bokeh', BOKEH_FS, this.quality >= 2 ? { TAPS: 96, RADS: '1.3' } : { TAPS: 48, RADS: '2.2' }),
      bokFill: fullProgram('bokfill', BOKFILL_FS), down: fullProgram('down', DOWN_FS), up: fullProgram('up', UP_FS), final: fullProgram('final', FINAL_FS), prefilter: fullProgram('prefilter', PREFILTER_FS),
      copy: fullProgram('copy', 'uniform sampler2D uSrc; out vec4 o; void main(){ o=textureLod(uSrc,uv,0.0); }'),
    };
    this.stats = { draws: 0, tris: 0 };
    this.hooks = { beforeMain: [], afterOpaque: [] };
  }
  add(item) { this.items.push(item); return item; }
  remove(item) { const i = this.items.indexOf(item); if (i >= 0) this.items.splice(i, 1); }

  resize(cssW, cssH, dpr) {
    let ow = Math.max(2, Math.round(cssW * dpr)), oh = Math.max(2, Math.round(cssH * dpr));
    const px = ow * oh; if (px > this.maxPixels) { const k = Math.sqrt(this.maxPixels / px); ow = Math.round(ow * k); oh = Math.round(oh * k); }
    const rw = Math.max(2, Math.round(ow * this.scale)), rh = Math.max(2, Math.round(oh * this.scale));
    if (this.t && this.ow === ow && this.oh === oh && this.rw === rw && this.rh === rh) return;
    if (this.canvas.width !== ow || this.canvas.height !== oh) { this.canvas.width = ow; this.canvas.height = oh; }
    this.freeTargets(); this.ow = ow; this.oh = oh; this.rw = rw; this.rh = rh; this.historyValid = false;
    const t = this.t = {}, f = this.f = {};
    t.direct = tex2D(rw, rh, 'rgba16f', { filter: 'linear' }); t.indirect = tex2D(rw, rh, 'rgba16f', { filter: 'nearest' }); t.nrm = tex2D(rw, rh, 'rgb10a2', { filter: 'nearest' }); t.depth = tex2D(rw, rh, 'depth32f', { filter: 'nearest' });
    f.g = fbo({ color: [t.direct, t.indirect, t.nrm], depth: t.depth });
    const aw = Math.max(1, rw >> 1), ah = Math.max(1, rh >> 1);
    t.ao = tex2D(aw, ah, 'r8'); t.ao2 = tex2D(aw, ah, 'r8'); f.ao = fbo({ color: [t.ao] }); f.ao2 = fbo({ color: [t.ao2] });
    t.scene = tex2D(rw, rh, 'rgba16f'); f.scene = fbo({ color: [t.scene] }); f.sceneD = fbo({ color: [t.scene], depth: t.depth });
    t.refr = tex2D(rw >> 1 || 1, rh >> 1 || 1, 'rgba16f', { filter: 'mip', levels: 5 }); f.refr = fbo({ color: [t.refr] });
    t.lin = tex2D(rw, rh, 'r16f', { filter: 'nearest' }); 
    t.h0 = tex2D(ow, oh, 'rgba16f'); t.h1 = tex2D(ow, oh, 'rgba16f'); f.h0 = fbo({ color: [t.h0] }); f.h1 = fbo({ color: [t.h1] });
    const hw = Math.max(1, ow >> 1), hh = Math.max(1, oh >> 1);
    t.half = tex2D(hw, hh, 'rgba16f'); t.bok = tex2D(hw, hh, 'rgba16f'); t.bok2 = tex2D(hw, hh, 'rgba16f'); f.half = fbo({ color: [t.half] }); f.bok = fbo({ color: [t.bok] }); f.bok2 = fbo({ color: [t.bok2] });
    this.bloom = []; let bw = hw, bh = hh; for (let i = 0; i < 6 && Math.min(bw, bh) > 4; i++) { bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1); const a = tex2D(bw, bh, 'r11g11b10f'), b = tex2D(bw, bh, 'r11g11b10f'); this.bloom.push({ a, b, fa: fbo({ color: [a] }), fb: fbo({ color: [b] }) }); }
  }
  freeTargets() { if (!this.t) return; Object.values(this.t).forEach(freeTex); Object.values(this.f).forEach(freeFbo); this.bloom.forEach(l => { freeTex(l.a); freeTex(l.b); freeFbo(l.fa); freeFbo(l.fb); }); this.t = null; }

  // ---- per-view constants
  _writeView(v) {
    const u = this.ubo; u.set('view', v.view); u.set('proj', v.proj); u.set('viewProj', v.vp); u.set('invViewProj', v.inv); u.set('prevViewProj', v.prev || v.vp);
    u.set('cam', [...v.eye, v.ortho ? 1 : 0]); u.set('camDir', [...v.dir, v.tan || 1]); u.set('res', [v.w, v.h, 1 / v.w, 1 / v.h]); u.set('jit', [v.jx || 0, v.jy || 0, this.frame, this.time]);
    this.lights.forEach((l, i) => { u.set('lPos', [...(l.spot ? l.pos : v3.norm(l.pos)), l.spot ? 1 : 0], i); u.set('lAxis', [...v3.norm(l.axis), l.spot ? l.cosOuter : -2], i); u.set('lCol', [...l.color, l.radius], i); u.set('lInfo', l._info || [1 / this.shadowSize, 1, 100, 60], i); u.set('lMat', l._vp || m4.id(), i, 16); });
    this.points.forEach((p, i) => { u.set('pPos', [...p.pos, p.radius], i); u.set('pCol', [...p.color, 0], i); });
    for (let i = 0; i < 9; i++) u.set('sh', [this.sh[i * 4], this.sh[i * 4 + 1], this.sh[i * 4 + 2], 0], i);
    const e = this.env; u.set('env', [e.blend, e.intensity, this.envLevels - 1, e.floor]); u.set('envPos', [...e.pos, e.correct ? 1 : 0]); u.set('envMin', [...e.min, 0]); u.set('envMax', [...e.max, 0]);
    const w = this.window; u.set('win', [w.pitch || 0, w.halfW, w.halfH, w.enabled ? 1 : 0]); u.set('winC', [...w.center, w.axis]);
    u.set('misc', [this.quality, v.pass || 0, 0, this.grade.exposure]); u.upload();
  }
  mixSH() { const b = this.env.blend; for (let i = 0; i < 36; i++) this.sh[i] = this.shA[i] * (1 - b) + this.shB[i] * b; }

  _draw(item, passName, state) {
    const mat = item.mat, prog = mat.program(passName, this.quality);
    if (!prog.done && !this.blocking) return; // still compiling: skip rather than stall
    prog.use(); prog.set(mat.uniforms); if (state) prog.set(state); prog.set(item.uniforms); prog.set({ uModel: item.model, uInst: item.instances ? 1 : 0 });
    const o = mat.opts;
    if (o.twoSided) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(o.cullFront ? gl.FRONT : gl.BACK); }
    const m = item.mesh;
    if (m.draw) { m.draw(item); return; }
    if (item.instances) { const inst = item.instances; if (!inst.count) return; gl.bindVertexArray(inst.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.itype, 0, inst.count); this.stats.tris += m.count / 3 * inst.count; }
    else { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, m.itype, 0); this.stats.tris += m.count / 3; }
    this.stats.draws++;
  }

  renderShadows() {
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.colorMask(false, false, false, false);
    this.lights.forEach((l, i) => {
      const on = l.color[0] + l.color[1] + l.color[2] > 0; if (!on) { return; }
      let view, proj, near, far, info, eye, dir;
      if (l.spot) { near = l.near || 4; far = l.far || 400; eye = l.pos; dir = v3.norm(l.axis); view = m4.look(eye, v3.add(eye, dir), Math.abs(dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]); proj = m4.persp(l.fov, 1, near, far); info = [1 / this.shadowSize, near, far, 2 * Math.tan(l.fov / 2)]; }
      else { dir = v3.mul(v3.norm(l.pos), -1); const R = l.extent; near = 0; far = l.depth || R * 3; eye = v3.sub(l.center, v3.mul(dir, far * 0.6)); view = m4.look(eye, l.center, Math.abs(dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]);
        // snap to texels so the shadow does not shimmer when the camera moves
        proj = m4.ortho(-R, R, -R, R, near, far); info = [1 / this.shadowSize, near, far, 2 * R]; }
      l._vp = m4.mul(proj, view); l._info = info;
      if (l.skipShadow) { return; }
      bindFbo(this.shadowFbo[i]); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
      this._unbindShadow(i);
      this._writeView({ view, proj, vp: l._vp, inv: m4.inv(l._vp), eye, dir, ortho: !l.spot, w: this.shadowSize, h: this.shadowSize, pass: 1 });
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
      const tk = l.spot ? Math.tan(l.fov / 2) : 0, lit = it => { const b = it.bound; if (!b) return true; const p = m4.point(view, b), z = -p[2], R = (l.spot ? Math.max(z, 0) * tk : l.extent) + b[3] * (l.spot ? 1.5 : 1); return Math.abs(p[0]) < R && Math.abs(p[1]) < R && z + b[3] > near && z - b[3] < far; };
      for (const it of this.items) if (it.visible && it.shadow && !(it.noShadowFrom === i) && lit(it)) this._draw(it, 'SHADOW');
      gl.disable(gl.POLYGON_OFFSET_FILL);
    });
    gl.colorMask(true, true, true, true); bindGlobals();
  }
  _unbindShadow(i) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }

  /** Photograph the room from one point so shiny things have something true to reflect. slot 0 or 1. */
  captureEnv(slot, { pos = this.env.pos, bounces = 1, windowInSH = 0.2, filter = null } = {}) {
    const wasB = this.blocking; this.blocking = true; this.env.pos = pos;
    const eblend = this.env.blend; const saveSH = this.sh.slice();
    const draw = (fbos, n) => {
      for (let f = 0; f < 6; f++) {
        const [d, up] = CUBE_DIRS[f]; const view = m4.look(pos, v3.add(pos, d), up), proj = m4.persp(Math.PI / 2, 1, 1, 1200), vp = m4.mul(proj, view);
        bindFbo(fbos[f]); gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        this._writeView({ view, proj, vp, inv: m4.inv(vp), eye: pos, dir: d, w: n, h: n, pass: 2 });
        for (const it of this.items) if (it.visible && it.env && (!filter || filter(it))) this._draw(it, 'ENV', { uEmitScale: this._emitScale ?? 1 });
      }
    };
    // ambient first (window dimmed because its direct light is handled by a real shadowed light), with bounces
    this.sh.fill(0); this._emitScale = windowInSH;
    for (let b = 0; b <= bounces; b++) { draw(this.shFbos, 16); this._projectSH(this.sh); }
    (slot ? this.shB : this.shA).set(this.sh);
    this._emitScale = 1; draw(this.capFbos, this.envSize); genMips(this.capCube);
    for (let l = 0; l < this.envLevels; l++) for (let f = 0; f < 6; f++) pass(this.p.prefilter, this.envFbos[slot][l][f], { uSrc: this.capCube, uRough: l / (this.envLevels - 1), uFace: f, uSize: this.envSize });
    this.env.blend = eblend; this.sh.set(saveSH); this.mixSH(); this.blocking = wasB;
  }
  _projectSH(out) {
    const n = 16, acc = new Float64Array(27); let wsum = 0;
    for (let f = 0; f < 6; f++) {
      const px = readPixels(this.shFbos[f], 0, 0, n, n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1; const k = 1 / Math.pow(1 + u * u + v * v, 1.5);
        const d = [[1, -v, -u], [-1, -v, u], [u, 1, v], [u, -1, -v], [u, -v, 1], [-u, -v, -1]][f]; const [dx, dy, dz] = v3.norm(d);
        const basis = [0.282095, 0.488603 * dy, 0.488603 * dz, 0.488603 * dx, 1.092548 * dx * dy, 1.092548 * dy * dz, 0.315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, 0.546274 * (dx * dx - dy * dy)];
        const i = (y * n + x) * 4; for (let b = 0; b < 9; b++) for (let c = 0; c < 3; c++) { const q = px[i + c]; if (q > 0) acc[b * 3 + c] += Math.min(q, 40) * basis[b] * k; } wsum += k; // a NaN fails the test and is left out
      }
    }
    const norm = 4 * Math.PI / wsum; const A = [Math.PI, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398]; const B = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
    for (let b = 0; b < 9; b++) for (let c = 0; c < 3; c++) out[b * 4 + c] = acc[b * 3 + c] * norm * A[b] * B[b] / Math.PI;
  }

  // ---- the frame
  render(dt) {
    const c = this.camera, t = this.t, f = this.f; this.frame++; this.time += dt; this.stats.draws = 0; this.stats.tris = 0;
    resetProgramCache(); bindGlobals(); this.mixSH();
    this.renderShadows();
    // jittered projection: a different sub-pixel sample every frame, accumulated later
    const halton = (i, b) => { let r = 0, ff = 1; while (i > 0) { ff /= b; r += ff * (i % b); i = Math.floor(i / b); } return r; };
    const n = this.scale < 0.99 ? 24 : 12, k = this.frame % n + 1; const jx = halton(k, 2) - 0.5, jy = halton(k, 3) - 0.5;
    const asp = this.ow / this.oh; const view = m4.look(c.pos, c.target, c.up), proj = m4.persp(c.fov, asp, c.near, c.far); const vpU = m4.mul(proj, view);
    const pj = proj.slice(); pj[8] -= 2 * jx / this.rw; pj[9] -= 2 * jy / this.rh; const vp = m4.mul(pj, view); const dir = v3.norm(v3.sub(c.target, c.pos));
    this.viewU = { view, proj, vp: vpU, inv: m4.inv(vpU) };
    this._writeView({ view, proj: pj, vp, inv: m4.inv(vp), prev: this.prevVP || vpU, eye: c.pos, dir, w: this.rw, h: this.rh, jx, jy, tan: Math.tan(c.fov / 2) });
    for (const h of this.hooks.beforeMain) h(this);
    bindFbo(f.g); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 2, [0.5, 0.5, 1, 1]);
    const see = this._seer(c, view, asp); const opaque = this.items.filter(i => i.visible && i.main && !i.mat.opts.blend && see(i)).sort((a, b) => a.order - b.order);
    for (const it of opaque) this._draw(it, 'MAIN');
    const du = { uInvVP: m4.inv(vp), uNF: [c.near, c.far] };
    const projK = this.rh / (2 * Math.tan(c.fov / 2));
    pass(this.p.ao, f.ao, { ...du, uDepth: t.depth, uNrm: t.nrm, uRes: [this.rw, this.rh, 1 / this.rw, 1 / this.rh], uAO: [c.aoRadius, c.aoStrength, this.frame, 0], uCamP: c.pos, uProjK: projK });
    const ar = [t.ao.w, t.ao.h, 1 / t.ao.w, 1 / t.ao.h];
    pass(this.p.aoBlur, f.ao2, { ...du, uAOTex: t.ao, uDepth: t.depth, uRes: ar, uDir: [1, 0] }); pass(this.p.aoBlur, f.ao, { ...du, uAOTex: t.ao2, uDepth: t.depth, uRes: ar, uDir: [0, 1] });
    pass(this.p.combine, f.scene, { uDirect: t.direct, uIndirect: t.indirect, uAOTex: t.ao });
    for (const h of this.hooks.afterOpaque) h(this);
    const blend = this.items.filter(i => i.visible && i.mat.opts.blend && see(i)).sort((a, b) => a.order - b.order);
    if (blend.length) {
      if (blend.some(b => b.mat.opts.refract)) { pass(this.p.copy, f.refr, { uSrc: t.scene }); genMips(t.refr); }
      resetProgramCache(); bindFbo(f.sceneD); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND);
      for (const it of blend) { const bm = it.mat.opts.blend; if (bm === 'add') gl.blendFunc(gl.ONE, gl.ONE); else if (bm === 'premul') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(!!it.mat.opts.depthWrite); this._draw(it, 'BLEND', { uRefr: t.refr }); }
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    // temporal supersampling
    const cut = !this.historyValid; const hist = this.histFlip ? t.h1 : t.h0, out = this.histFlip ? f.h0 : f.h1, outT = this.histFlip ? t.h0 : t.h1; this.histFlip = !this.histFlip;
    const ro = [this.ow, this.oh, 1 / this.ow, 1 / this.oh];
    pass(this.p.taa, out, { ...du, uInvVP: m4.inv(vpU), uCur: t.scene, uHist: hist, uDepth: t.depth, uRes: [this.rw, this.rh, 1 / this.rw, 1 / this.rh], uOut: ro, uJit: [jx, jy], uPrevVP: this.prevVP || vpU, uP: [this.taaAlpha ?? 0.09, cut ? 0 : 1, this.taaClamp ?? 1.25, this.grade.exposure] });
    this.historyValid = true; this.prevVP = vpU; this.resolved = outT;
    // lens: circle of confusion in output pixels
    const dof = c.aperture > 0; const fpx = this.oh / (2 * Math.tan(c.fov / 2)); const maxC = Math.min(44, this.oh * 0.035); const cocK = c.aperture * fpx / Math.max(1, c.focus);
    const lens = [cocK, c.focus, maxC, 0];
    if (dof) { pass(this.p.coc, f.half, { ...du, uCol: outT, uDepth: t.depth, uOut: ro, uLens: lens }); pass(this.p.bokeh, f.bok, { uHalf: t.half, uRes: [t.half.w, t.half.h, 1 / t.half.w, 1 / t.half.h], uLens: lens, uSeed: 0.7 }); pass(this.p.bokFill, f.bok2, { uSrc: t.bok, uRes: [t.bok.w, t.bok.h, 1 / t.bok.w, 1 / t.bok.h] }); }
    // bloom pyramid
    let src = outT, sw = this.ow, sh = this.oh; this.bloom.forEach((l, i) => { pass(this.p.down, l.fa, { uSrc: src, uRes: [sw, sh, 1 / sw, 1 / sh], uFirst: i ? 0 : 1 }); src = l.a; sw = l.a.w; sh = l.a.h; });
    const L = this.bloom; for (let i = L.length - 2; i >= 0; i--) { const s = i === L.length - 2 ? L[i + 1].a : L[i + 1].b; pass(this.p.up, L[i].fb, { uSrc: s, uRes: [s.w, s.h, 1 / s.w, 1 / s.h] }); bindFbo(L[i].fb); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.p.copy.use().set({ uSrc: L[i].a }); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); }
    const g = this.grade, norm = 1 / Math.max(1, L.length); 
    pass(this.p.final, this.finalTarget || null, { uSharp: outT, uBlur: t.bok2, uBloom: L[0].b, uBloomWide: L[Math.min(2, L.length - 2)].b, uOut: ro, uGrade: [g.exposure, g.bloom, g.vignette, g.grain], uGrade2: [g.chroma, g.sharpen, g.saturation, g.contrast], uTint: g.tint, uTime: this.time, uFade: g.fade, uFadeCol: g.fadeCol, uDof: dof ? 1 : 0, uBloomNorm: norm }, this.ow, this.oh);
  }
  _seer(c, view, asp) { const ty = Math.tan(c.fov / 2), tx = ty * asp, ky = Math.hypot(1, ty), kx = Math.hypot(1, tx); return it => { const b = it.bound; if (!b) return true; const p = m4.point(view, b), z = -p[2], r = b[3]; return z + r > c.near && Math.abs(p[0]) - z * tx < r * kx && Math.abs(p[1]) - z * ty < r * ky; }; }
  /** Pointer position in CSS pixels (relative to canvas) -> world ray */
  ray(x, y, w, h) { const nx = x / w * 2 - 1, ny = 1 - y / h * 2; const inv = (this.viewU || this._viewNow()).inv; const a = m4.point(inv, [nx, ny, -1]), b = m4.point(inv, [nx, ny, 1]); return { o: a, d: v3.norm(v3.sub(b, a)) }; }
  _viewNow() { const c = this.camera; const vp = m4.mul(m4.persp(c.fov, this.ow / this.oh, c.near, c.far), m4.look(c.pos, c.target, c.up)); return { vp, inv: m4.inv(vp) }; }
  project(p, w, h) { const q = m4.point((this.viewU || this._viewNow()).vp, p); return [(q[0] * 0.5 + 0.5) * w, (0.5 - q[1] * 0.5) * h, q[2]]; }
  cut() { this.historyValid = false; }
}
