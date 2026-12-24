// shaderlib.js: shared GLSL. Everything visible in the game is lit by the functions in here.
import { chunk } from './gl.js';

// ------------------------------------------------------------------ per-view constants (std140)
export const FRAME_FIELDS = [
  ['view', 'mat4'], ['proj', 'mat4'], ['viewProj', 'mat4'], ['invViewProj', 'mat4'], ['prevViewProj', 'mat4'],
  ['cam', 'vec4'],        // xyz eye position, w: 1 = orthographic (directional shadow pass)
  ['camDir', 'vec4'],     // xyz forward, w: tan(fov/2)
  ['res', 'vec4'],        // render width, height, 1/w, 1/h
  ['jit', 'vec4'],        // jitter in pixels xy, frame index, time in seconds
  ['lPos', 'vec4', 2],    // light i: xyz = direction TO light (w=0) or position (w=1)
  ['lAxis', 'vec4', 2],   // spot axis xyz (pointing away from lamp), w: cos(outer) (or -2 for none)
  ['lCol', 'vec4', 2],    // rgb radiance/intensity, w: source radius (tan of angular radius if directional, cm if spot)
  ['lInfo', 'vec4', 2],   // shadow: 1/size, near, far, frustum width in cm (ortho) or 2*tan(fov/2) (spot)
  ['lMat', 'mat4', 2],    // world -> shadow clip
  ['pPos', 'vec4', 3],    // small unshadowed glow lights: xyz, w radius
  ['pCol', 'vec4', 3],
  ['sh', 'vec4', 9],      // ambient irradiance (spherical harmonics, already divided by pi)
  ['env', 'vec4'],        // x: blend A->B, y: intensity, z: max lod, w: near-field ambient floor
  ['envPos', 'vec4'],     // capture position (parallax correction), w: 1 = correct
  ['envMin', 'vec4'], ['envMax', 'vec4'],
  ['win', 'vec4'],        // window for the light gobo: x = spacing of the upright bars (0: one in the middle), y = half width, z = half height, w = enabled
  ['winC', 'vec4'],       // window centre xyz, w: axis (0 = plane faces +x/-x, 1 = plane faces z)
  ['misc', 'vec4'],       // x: quality 0..2, y: pass (0 main, 1 shadow, 2 env capture), z: warmth, w: exposure
];
const glslFrame = 'layout(std140) uniform Frame {\n' + FRAME_FIELDS.map(([n, k, c]) => `  ${k} F_${n}${c ? `[${c}]` : ''};`).join('\n') + '\n};\n';

chunk('frame', glslFrame + `
uniform sampler2D uShadow0;
uniform sampler2D uShadow1;
uniform samplerCube uEnvA;
uniform samplerCube uEnvB;
uniform sampler3D uNoise;
uniform sampler2D uDetail;
#define PI 3.14159265359
#ifndef sat
#define sat(x) clamp(x,0.0,1.0)
#endif
`);

// ------------------------------------------------------------------ hashing + analytic noise
chunk('hash', `
#ifndef sat
#define sat(x) clamp(x,0.0,1.0)
#endif
uint hashu(uint x){ x^=x>>16; x*=0x7feb352du; x^=x>>15; x*=0x846ca68bu; x^=x>>16; return x; }
float hash1(uint x){ return float(hashu(x))*(1.0/4294967296.0); }
uint hu2(ivec2 p){ return hashu(uint(p.x)*1597334673u ^ hashu(uint(p.y)*3812015801u)); }
uint hu3(ivec3 p){ return hashu(uint(p.x)*1597334673u ^ hashu(uint(p.y)*3812015801u ^ hashu(uint(p.z)*2798796415u))); }
float h21(ivec2 p){ return float(hu2(p))*(1.0/4294967296.0); }
vec2 h22(ivec2 p){ uint h=hu2(p); return vec2(float(h&0xffffu),float(h>>16))*(1.0/65535.0); }
vec3 h23(ivec2 p){ uint h=hu2(p); return vec3(float(h&0x7ffu)/2047.0,float((h>>11)&0x7ffu)/2047.0,float(h>>22)/1023.0); }
float h31(ivec3 p){ return float(hu3(p))*(1.0/4294967296.0); }
vec3 h33(ivec3 p){ uint h=hu3(p); return vec3(float(h&0x7ffu)/2047.0,float((h>>11)&0x7ffu)/2047.0,float(h>>22)/1023.0); }
float ign(vec2 px,float f){ px+=5.588238*mod(f,64.0); return fract(52.9829189*fract(dot(px,vec2(0.06711056,0.00583715)))); }
`);

chunk('noise', `
#include <hash>
vec2 g2(ivec2 p){ float a=h21(p)*6.2831853; return vec2(cos(a),sin(a)); }
float gn2(vec2 p){ vec2 i=floor(p),f=p-i; ivec2 c=ivec2(i); vec2 u=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(dot(g2(c),f),dot(g2(c+ivec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(c+ivec2(0,1)),f-vec2(0,1)),dot(g2(c+ivec2(1,1)),f-vec2(1,1)),u.x),u.y)*1.41; }
float fbm2(vec2 p,int o){ float a=0.5,s=0.0; mat2 r=mat2(0.8,0.6,-0.6,0.8); for(int i=0;i<o;i++){ s+=a*gn2(p); p=r*p*2.03+17.3; a*=0.5; } return s; }
// distance to nearest cell border, with an id that is the same from both sides of the border
// returns x: border distance, y: hash of the border, z: F1 distance, w: hash of the cell
vec4 cells2(vec2 p,float jitter){
  ivec2 n=ivec2(floor(p)); vec2 f=fract(p); ivec2 mg=ivec2(0); vec2 mr=vec2(0); float md=9.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 g=ivec2(i,j); vec2 o=mix(vec2(0.5),h22(n+g),jitter); vec2 r=vec2(g)+o-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
  float bd=9.0; ivec2 bg=ivec2(0);
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ ivec2 g=mg+ivec2(i,j); if(g==mg) continue; vec2 o=mix(vec2(0.5),h22(n+g),jitter); vec2 r=vec2(g)+o-f; vec2 e=r-mr; float d=dot(0.5*(mr+r),normalize(e)); if(d<bd){ bd=d; bg=g; } }
  uint ha=hu2(n+mg), hb=hu2(n+bg);
  return vec4(bd, hash1(ha^hb), sqrt(md), hash1(ha));
}
// sparse round dents/bumps: x: signed-ish profile 0..1 at centre, y: random
vec2 dots2(vec2 p,float density,float rmin,float rmax){
  ivec2 n=ivec2(floor(p)); vec2 f=fract(p); vec2 best=vec2(0);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 g=ivec2(i,j); vec3 r=h23(n+g); float k=h21(n+g+ivec2(71,13)); if(k>density) continue;
    float rad=mix(rmin,rmax,r.z*r.z); float d=length(vec2(g)+r.xy-f)/rad; float v=sat(1.0-d*d); if(v>best.x) best=vec2(v,k/density); }
  return best;
}
`);

// Cheap lookups into the baked tiling 3D noise: r,g gradient noise (8 and 16 cells per tile), b worley F1, a worley F2-F1
chunk('noisetex', `
vec4 N3(vec3 p){ return textureLod(uNoise,p,0.0); }
vec4 N3l(vec3 p,float l){ return textureLod(uNoise,p,l); }
float nfbm(vec3 p){ return (N3(p).r-0.5)+0.5*(N3(p*2.03+0.37).r-0.5)+0.25*(N3(p*4.11+0.71).r-0.5)+0.125*(N3(p*8.3+0.13).r-0.5); }
`);

// ------------------------------------------------------------------ BRDF + lights
chunk('brdf', `
float D_GGX(float a2,float nh){ float d=(nh*a2-nh)*nh+1.0; return a2/(PI*d*d); }
float V_Smith(float a2,float nv,float nl){ float gv=nl*sqrt(nv*(nv-nv*a2)+a2); float gl=nv*sqrt(nl*(nl-nl*a2)+a2); return 0.5/max(gv+gl,1e-5); }
vec3 F_Schlick(vec3 f0,float vh){ float f=pow(1.0-vh,5.0); return f0+(1.0-f0)*f; }
vec3 envBRDF(vec3 f0,float rough,float nv){ const vec4 c0=vec4(-1.0,-0.0275,-0.572,0.022); const vec4 c1=vec4(1.0,0.0425,1.04,-0.04); vec4 r=rough*c0+c1; float a004=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y; vec2 ab=vec2(-1.04,1.04)*a004+r.zw; return f0*ab.x+ab.y; }
// matte powders and crumb scatter light back at you: qualitative Oren-Nayar (Fujii form), returns multiplier on N.L/pi
float orenNayar(float nl,float nv,float lv,float sigma){ float s=lv-nl*nv; float t=s>0.0?max(nl,nv):1.0; float A=1.0/(1.0+(0.5-0.6666/PI)*sigma); return A*(1.0+sigma*s/max(t,1e-3)); }
`);

chunk('shadow', `
#include <hash>
vec2 vogel(int i,int n,float phi){ float r=sqrt((float(i)+0.5)/float(n)); float t=float(i)*2.39996323+phi; return r*vec2(cos(t),sin(t)); }
// Contact-hardening soft shadow. Returns 0 (shadowed) .. 1 (lit)
float softShadow(sampler2D sm,int li,vec3 P,vec3 N,float noise){
  vec4 info=F_lInfo[li]; bool spot=F_lPos[li].w>0.5; float srcR=F_lCol[li].w;
  vec3 toL=spot?F_lPos[li].xyz-P:F_lPos[li].xyz; vec3 L=normalize(toL); float nl=dot(N,L);
  float texel=info.x*info.w*(spot?length(toL):1.0);
  vec3 Q=P+N*(texel*2.0+0.015)*sqrt(max(0.0,1.0-nl*nl))+L*0.012;
  vec4 c=F_lMat[li]*vec4(Q,1.0); vec3 s=c.xyz/c.w*0.5+0.5;
  if(any(lessThan(s.xy,vec2(0.0)))||any(greaterThan(s.xy,vec2(1.0)))||s.z>1.0||c.w<=0.0) return 1.0;
  float n=info.y,f=info.z; float dr=spot?(2.0*n*f)/(f+n-(s.z*2.0-1.0)*(f-n)):s.z*(f-n);
  float phi=noise*6.2831853;
  #if QUALITY >= 2
  const int NB=12, NF=20;
  #elif QUALITY == 1
  const int NB=8, NF=12;
  #else
  const int NB=5, NF=7;
  #endif
  // search radius: how wide the source looks from here
  float maxD=spot?dr*0.6:26.0; float sr=(spot?srcR*maxD/(dr*max(dr-maxD,1.0)):2.0*srcR*maxD)/info.w*0.5; sr=min(sr,0.06);
  float sum=0.0,cnt=0.0; float bias=0.02+texel*1.2;
  for(int i=0;i<NB;i++){ vec2 u=s.xy+vogel(i,NB,phi)*sr; float z=textureLod(sm,u,0.0).r; float db=spot?(2.0*n*f)/(f+n-(z*2.0-1.0)*(f-n)):z*(f-n); if(db<dr-bias-sr*info.w*0.35){ sum+=db; cnt+=1.0; } }
  if(cnt<0.5) return 1.0;
  float db=sum/cnt; float pen=spot?srcR*(dr-db)/db:(dr-db)*srcR; float r=clamp(pen/(info.w*(spot?dr:1.0)),info.x*1.2,0.06);
  float lit=0.0; float kb=bias+r*info.w*(spot?dr:1.0)*0.45*sqrt(max(0.0,1.0-nl*nl))/max(nl,0.25);
  for(int i=0;i<NF;i++){ vec2 u=s.xy+vogel(i,NF,phi+1.7)*r; float z=textureLod(sm,u,0.0).r; float d=spot?(2.0*n*f)/(f+n-(z*2.0-1.0)*(f-n)):z*(f-n); lit+=step(dr-kb,d); }
  return lit/float(NF);
}
// Light arriving through the kitchen window: panes, mullions, a hint of old wavy glass.
float windowGobo(vec3 P,vec3 L){
  if(F_win.w<0.5) return 1.0;
  vec3 C=F_winC.xyz; bool zf=F_winC.w>0.5; float den=zf?L.z:L.x; float t=((zf?C.z:C.x)-(zf?P.z:P.x))/den; if(t<0.0) return 1.0;
  vec3 H=P+L*t; vec2 q=(zf?vec2(H.x-C.x,H.y-C.y):vec2(H.z-C.z,H.y-C.y));
  float pen=max(0.25,t*F_lCol[0].w*1.1);
  vec2 e=smoothstep(vec2(-pen),vec2(pen),F_win.yz-abs(q)); float g=e.x*e.y;
  float pitch=F_win.x>0.5?F_win.x:1e4; float mx=abs(q.x-pitch*(floor(q.x/pitch)+0.5)); mx=F_win.x>0.5?pitch*0.5-mx:abs(q.x); float mw=1.5; g*=1.0-(1.0-smoothstep(mw-pen,mw+pen,mx))*0.92*min(1.0,2.0*mw/pen*0.5+0.35);
  float my=abs(q.y-F_win.z*0.22); g*=1.0-(1.0-smoothstep(mw*0.7-pen,mw*0.7+pen,my))*0.92*min(1.0,2.0*mw/pen*0.5+0.35);
  return g;
}
`);

chunk('light', `
#include <brdf>
#include <shadow>
struct Surf {
  vec3 P;        // world position
  vec3 N;        // shading normal
  vec3 Nd;       // smoother normal used by light that has scattered inside the material
  vec3 albedo;
  float rough;
  float metal;
  float spec;    // 0.5 = ordinary 4% reflection
  vec3 sss;      // per channel: how far light bleeds past the terminator (0..1)
  float thin;    // light coming through from behind (0..1)
  vec3 thinCol;
  float powder;  // 0 lambert .. 1 very dusty
  float coat;    // wet/glossy layer on top
  float coatRough;
  vec3 coatN;
  float sheen;
  vec3 emit;
  float ao;      // small-scale occlusion the material already knows about
  float micro;   // extra self-shadowing of the key light (0 dark .. 1 lit)
  float alpha;
};
Surf newSurf(vec3 P,vec3 N){ Surf s; s.P=P; s.N=N; s.Nd=N; s.albedo=vec3(0.5); s.rough=0.6; s.metal=0.0; s.spec=0.5; s.sss=vec3(0); s.thin=0.0; s.thinCol=vec3(1); s.powder=0.0; s.coat=0.0; s.coatRough=0.15; s.coatN=N; s.sheen=0.0; s.emit=vec3(0); s.ao=1.0; s.micro=1.0; s.alpha=1.0; return s; }

vec3 shIrr(vec3 n){
  vec3 r=F_sh[0].rgb+F_sh[1].rgb*n.y+F_sh[2].rgb*n.z+F_sh[3].rgb*n.x+F_sh[4].rgb*(n.x*n.y)+F_sh[5].rgb*(n.y*n.z)+F_sh[6].rgb*(3.0*n.z*n.z-1.0)+F_sh[7].rgb*(n.x*n.z)+F_sh[8].rgb*(n.x*n.x-n.y*n.y);
  return max(r,vec3(0.0));
}
vec3 envSpec(vec3 P,vec3 R,float rough){
  vec3 d=R;
  if(F_envPos.w>0.5){ vec3 inv=1.0/R; vec3 a=(F_envMin.xyz-P)*inv,b=(F_envMax.xyz-P)*inv; vec3 m=max(a,b); float t=min(m.x,min(m.y,m.z)); d=P+R*max(t,0.0)-F_envPos.xyz; }
  float lod=sqrt(clamp(rough,0.0,1.0))*F_env.z*0.96; lod=rough*(1.7-0.7*rough)*F_env.z;
  vec3 c=textureLod(uEnvA,d,lod).rgb; if(F_env.x>0.001) c=mix(c,textureLod(uEnvB,d,lod).rgb,F_env.x);
  return c*F_env.y;
}
struct Lit { vec3 direct; vec3 indirect; };

void addLight(inout Lit o,in Surf s,vec3 V,vec3 L,vec3 E,float sh,float nv,vec3 f0,float a){
  float nl=dot(s.N,L), nd=dot(s.Nd,L);
  vec3 H=normalize(L+V); float nh=sat(dot(s.N,H)),vh=sat(dot(V,H)); float nlc=sat(nl);
  // diffuse with per-channel wrap (light that wandered inside)
  vec3 w=s.sss; vec3 wrap=max(vec3(0.0),(vec3(nd)+w)/((1.0+w)*(1.0+w)));
  float on=mix(1.0,orenNayar(max(nlc,0.02),nv,dot(L,V),1.0),s.powder);
  vec3 shc=mix(vec3(sh),pow(vec3(max(sh,1e-4)),1.0/(1.0+1.6*w)),step(vec3(1e-3),w));
  shc*=mix(vec3(s.micro),vec3(1.0),w*0.6);
  o.direct+=s.albedo*(1.0-s.metal)*wrap*on*shc*E;
  // light through thin things (cookie edge, butter, egg, milk)
  if(s.thin>0.0){ float t=pow(sat(dot(V,-normalize(L+s.N*0.35))),3.0)*0.9+0.25*sat(-nd+0.2); o.direct+=s.thin*s.thinCol*t*E*mix(sh,1.0,0.35); }
  if(nlc>0.0){
    float shs=sh*s.micro; float a2=a*a; vec3 F=F_Schlick(f0,vh);
    float D=D_GGX(a2,nh)*V_Smith(a2,nv,nlc);
    float cf=0.0;
    if(s.coat>0.0){ float cn=sat(dot(s.coatN,H)),cl=sat(dot(s.coatN,L)),cv=max(dot(s.coatN,V),1e-3); float ca=max(s.coatRough*s.coatRough,0.004); float Fc=(0.04+0.96*pow(1.0-vh,5.0))*s.coat; cf=Fc; o.direct+=vec3(D_GGX(ca*ca,cn)*V_Smith(ca*ca,cv,cl)*Fc*PI)*cl*E*shs; }
    o.direct+=(F*D*PI*(1.0-cf))*nlc*E*shs;
    if(s.sheen>0.0){ float si=sqrt(max(0.0,1.0-nh*nh)); o.direct+=s.sheen*s.albedo*pow(si,3.0)*0.35*nlc*E*shs; }
  }
}
Lit shade(in Surf s,vec3 V,vec2 px){
  Lit o; o.direct=s.emit; o.indirect=vec3(0.0);
  #ifdef UNLIT
  return o;
  #endif
  float nv=max(dot(s.N,V),1e-3); vec3 f0=mix(vec3(0.08*s.spec),s.albedo,s.metal); float a=max(s.rough*s.rough,0.0025);
  float ns=ign(px,F_jit.z);
  // key light (sun through the window, or the oven lamp)
  for(int i=0;i<2;i++){
    vec3 E=F_lCol[i].rgb; if(E.r+E.g+E.b<=0.0) continue;
    vec3 L; float att=1.0;
    if(F_lPos[i].w>0.5){ vec3 d=F_lPos[i].xyz-s.P; float r2=dot(d,d); L=d/sqrt(r2); att=1.0/max(r2,16.0); if(F_lAxis[i].w>-1.5){ float ca=dot(-L,F_lAxis[i].xyz); att*=smoothstep(F_lAxis[i].w,mix(F_lAxis[i].w,1.0,0.45),ca); } }
    else { L=F_lPos[i].xyz; att=windowGobo(s.P,L); }
    if(att*max(E.r,max(E.g,E.b))<=0.0005) continue;
    float sh=1.0;
    #ifndef NO_SHADOW
    vec3 bn=normalize(mix(s.N,s.Nd,0.5));
    if(dot(bn,L)>-0.6){ if(i==0) sh=softShadow(uShadow0,0,s.P,bn,ns); else sh=softShadow(uShadow1,1,s.P,bn,ns); }
    #endif
    float srcA=F_lPos[i].w>0.5?F_lCol[i].w/max(length(F_lPos[i].xyz-s.P),1.0):F_lCol[i].w; 
    addLight(o,s,V,L,E*att,sh,nv,f0,min(1.0,a+srcA*0.35));
  }
  for(int i=0;i<3;i++){ vec3 E=F_pCol[i].rgb; if(E.r+E.g+E.b<=0.0) continue; vec3 d=F_pPos[i].xyz-s.P; float r2=dot(d,d)+F_pPos[i].w*F_pPos[i].w; float r=sqrt(r2); addLight(o,s,V,d/r,E/r2,1.0,nv,f0,min(1.0,a+F_pPos[i].w/r*0.5)); }
  // sky, walls, everything else
  vec3 irr=shIrr(s.Nd); vec3 dif=s.albedo*(1.0-s.metal);
  vec3 bleed=mix(vec3(s.ao),pow(vec3(max(s.ao,1e-3)),1.0-0.55*sat(dif+s.sss*0.6)),1.0); // coloured interreflection in cavities
  o.indirect+=dif*irr*bleed;
  if(s.thin>0.0) o.indirect+=s.thin*s.thinCol*shIrr(-s.Nd)*0.5;
  #ifndef NO_ENVSPEC
  vec3 R=reflect(-V,s.N); float hor=sat(1.0+1.2*dot(R,s.Nd)); float so=sat(pow(nv+s.ao,exp2(-16.0*s.rough-1.0))-1.0+s.ao)*hor*hor;
  float cf=0.0;
  if(s.coat>0.0){ float cv=max(dot(s.coatN,V),1e-3); vec3 Rc=reflect(-V,s.coatN); cf=(0.04+0.96*pow(1.0-cv,5.0))*s.coat; o.direct+=envSpec(s.P,Rc,s.coatRough)*cf*mix(1.0,so,0.7); }
  o.direct+=envSpec(s.P,R,s.rough)*envBRDF(f0,s.rough,nv)*so*(1.0-cf);
  #endif
  return o;
}
`);

// ------------------------------------------------------------------ outputs of the main pass
chunk('output', `
layout(location=0) out vec4 oDirect;   // light that ambient occlusion must not touch
layout(location=1) out vec4 oIndirect; // bounced light, occluded later
layout(location=2) out vec4 oNormal;   // octahedral normal, roughness, flags
vec2 octEnc(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.z>=0.0?n.xy:(1.0-abs(n.yx))*vec2(n.x>=0.0?1.0:-1.0,n.y>=0.0?1.0:-1.0); return e*0.5+0.5; }
void emitLit(Lit l,vec3 N,float rough){ oDirect=vec4(max(l.direct,0.0),1.0); oIndirect=vec4(max(l.indirect,0.0),1.0); oNormal=vec4(octEnc(N),rough,1.0); }
`);

// ------------------------------------------------------------------ colour
chunk('colour', `
vec3 toLin(vec3 c){ return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(0.04045,c)); }
vec3 toSrgb(vec3 c){ c=max(c,0.0); return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c)); }
float luma(vec3 c){ return dot(c,vec3(0.2126,0.7152,0.0722)); }
vec3 lab2lin(vec3 lab){ float fy=(lab.x+16.0)/116.0; vec3 f=vec3(fy+lab.y/500.0,fy,fy-lab.z/200.0); vec3 f3=f*f*f; vec3 xyz=mix((f-16.0/116.0)/7.787,f3,step(0.008856,f3))*vec3(0.95047,1.0,1.08883);
  return max(vec3(0.0),vec3(3.2406*xyz.x-1.5372*xyz.y-0.4986*xyz.z,-0.9689*xyz.x+1.8758*xyz.y+0.0415*xyz.z,0.0557*xyz.x-0.2040*xyz.y+1.0570*xyz.z)); }
`);
