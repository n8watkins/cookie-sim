// hero.js: the cookie in your hands. A real solid in two halves, marched like the food on the tray, but with an underside, a broken face
// on each half and a bite. It takes everything it shows from a tray simulation, so the same call paints the cookie as it is, as it was
// in the bowl, and as charcoal.
//
//   hero.from(food, i)                          the cookie that lies at number i, as it is now
//   hero.source({ sim, skin, twin, lump })      the same cookie in any other state. Nothing about the way it is held changes
//   hero.pose({ model, open, tip, ... })        both halves held together (see pose)
//   hero.half(k).place(matrix)                  one half by itself, k = 0 left, 1 right. The frame: cm, y up from the underside, the broken face
//                                               looks to +x on the left half and to -x on the right one, the near rim is at +z
//   hero.bite = 0..1, hero.open (read), hero.visible(on), hero.strings
import { Material, Item } from '../core/renderer.js';
import { box, Geo } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth, rng } from '../core/mathx.js';
import { readPixels } from '../core/gl.js';
import { TRAY_W, TRAY_D } from '../sim/tray.js';
import { SkinMaps } from '../sim/doughskin.js';
import { BreakFace, THRU } from '../sim/breakface.js';
import { Strings } from '../sim/strings.js';
import { Shards, STUCK, RIDE } from './food.js';

const SOLID = `
#include <doughcolour>
uniform sampler2D uH,uNm,uCm,uPm,uFH,uFN,uFC,uFP,uPath; // outside maps, face atlas, path of the break
uniform vec4 uCen,uReg;      // middle on its tray and how it is held (cos, sin). region of the outside maps
uniform vec3 uLo,uHi;        // the box it lives in
uniform mat4 uInv,uShare;    // world -> this half. this half -> where it was before the hands moved
uniform vec4 uCut;           // half length of the face, lowest y, highest y, side
uniform vec4 uTip;           // z the crack has reached, 1 = still joined behind it, sag per cm2, 0..1 how open
uniform vec4 uBite;          // centre x z, radius, way it faces. uGone: 0..1
uniform float uGone,uCrag,uCool; uniform vec4 uUnder; // brown underneath in the middle and at the rim, tint, seed
vec2 toTray(vec2 l){ return uCen.xy+vec2(uCen.z*l.x+uCen.w*l.y,-uCen.w*l.x+uCen.z*l.y); }
vec2 warp(vec3 p){ vec4 a=N3(p*0.115+0.13),b=N3(p*0.37+0.41); return ((a.rg-0.5)*1.5+(b.rg-0.5)*0.62)*uCrag; }
// hands bend it a little, and behind the crack both halves are still one cookie
vec3 back(vec3 h){ vec3 p=h; if(uTip.y>0.0){ vec3 q=(uShare*vec4(h,1.0)).xyz; float w=uTip.y*smoothstep(uTip.x+0.10,uTip.x-1.30,q.z)*exp(-0.55*max(q.x*uCut.w,0.0)); p=mix(h,q,w); } p.y+=uTip.z*p.x*p.x; return p; }
float topAt(vec3 p){ vec2 t=toTray(p.xz); vec2 u=(t+warp(vec3(t.x,p.y,t.y))-uReg.xy)/uReg.zw+0.5; return textureLod(uH,u,0.0).r; }
float underAt(vec3 p){ return 0.0; }
float rowV(float y,float r){ return (clamp((y-uCut.y)/(uCut.z-uCut.y),0.012,0.988)+r)/3.0; }
float pathAt(vec3 p){ return textureLod(uPath,vec2(p.z/uCut.x*0.5+0.5,(p.y-uCut.y)/(uCut.z-uCut.y)),0.0).r; }
vec2 faceUV(vec3 p){ vec2 o=(N3(vec3(p.z*0.21,p.y*0.21,p.x*0.55)+0.7).rg-0.5)*0.10*uTip.w; return vec2((p.z+o.x)/uCut.x*0.5+0.5,rowV(p.y+o.y,uCut.w>0.0?0.0:1.0)); }
float openAt(float z){ return uTip.y>0.0?smoothstep(uTip.x-0.05,uTip.x+0.55,z)*uTip.w:1.0; }
float faceD(vec3 p){ float b=pathAt(p),h=textureLod(uFH,faceUV(p),0.0).r; return uCut.w*(p.x-b)+h*openAt(p.z); }
// teeth: two rows of scallops that do not quite meet, and the ridge of crumb that tore between them
vec3 biteAt(vec3 p){ vec2 c=uBite.xy+vec2(0.0,1.0)*(1.0-uGone)*uBite.z*1.25; vec2 d=p.xz-c; d.x*=uCut.w; float r=length(d),a=atan(d.y,d.x)-uBite.w; if(a<-3.14159) a+=6.28318; return vec3(a*uBite.z,r,0.0); }
float biteD(vec3 p,out vec3 q){ q=biteAt(p); float y=p.y; float mid=0.50+0.05*sin(q.x*2.1); float up=smoothstep(mid-0.06,mid+0.06,y); float s=(q.x+(up>0.5?0.0:0.41))/0.74,f=fract(s)-0.5; float n=N3(vec3(floor(s)*0.17,up,0.3)).r-0.5; float r=uBite.z+0.10*n-0.62*f*f-0.10*(1.0-up); float tear=exp(-pow((y-mid)/0.16,2.0)); r-=tear*(0.10+0.24*N3(vec3(q.x*0.12,y*0.2,0.8)).r); r+=up*0.10*smoothstep(mid,mid+0.6,y); return q.y-r; }
vec2 biteUV(vec3 q,float y){ return vec2(q.x/(uBite.z*1.75)*0.5+0.5,rowV(y,2.0)); }
// how deep inside, and which surface is nearest. e: top, underside, broken face, bite
float solid(vec3 p,out vec4 e){ float squash=0.0; vec3 q; e.w=9.0; if(uGone>0.0){ e.w=biteD(p,q); if(e.w>-0.25&&e.w<0.12) e.w+=textureLod(uFH,biteUV(q,p.y),0.0).r*0.9; squash=0.10*exp(-max(e.w,0.0)/0.16)*uGone; } e.x=topAt(p)-squash-p.y; e.y=p.y-underAt(p); e.z=faceD(p); return min(min(e.x,e.y),min(e.z,e.w)); }
#ifndef MAXS
#define MAXS 72
#endif
bool march(vec3 o,vec3 d,float j,out vec3 hit,out vec3 mp,out vec4 e){
  vec3 inv=1.0/(d+vec3(equal(d,vec3(0.0)))*1e-6),ta=(uLo-o)*inv,tb=(uHi-o)*inv,tn=min(ta,tb),tx=max(ta,tb); float t=max(max(tn.x,tn.y),max(tn.z,0.0)),t1=min(tx.x,min(tx.y,tx.z)); if(t1<=t) return false;
  #ifdef PASS_SHADOW
  float mn=0.045;
  #else
  float mn=0.016;
  #endif
  float tp=t; bool ok=false; t+=mn*j; int n=0; for(int i=0;i<MAXS;i++){ n=i; mp=back(o+d*t); float s=solid(mp,e); if(s>0.0){ ok=true; break; } tp=t; t+=max(-s*0.58,mn); if(t>t1) break; }
  #ifdef COUNT_STEPS
  e=vec4(float(n)); return ok;
  #endif
  if(!ok) return false; float a=tp,b=t; for(int i=0;i<6;i++){ float m=0.5*(a+b); mp=back(o+d*m); if(solid(mp,e)>0.0) b=m; else a=m; } hit=o+d*b; mp=back(hit); solid(mp,e); return true; }
// the crumbs of the face shade each other, and the gap between the halves is dark
float nearShadow(vec3 p,vec3 l,float j){ float v=1.0; vec4 e; for(int i=0;i<7;i++){ float t=(float(i)+0.4+0.6*j)*0.085; t*=0.35+t; float s=solid(back(p+l*t),e); v=min(v,0.5-0.5*s/(0.24*t+0.022)); if(v<=0.0) return 0.0; } v=clamp(v,0.0,1.0); return v*v*(3.0-2.0*v); }
struct Skin { vec4 n,n3,n4,c,cc,c5,p; };
float lodOf(float cm,float texel){ return max(0.0,log2(max(cm,1e-4)/texel)); }
#define BF(o) (N3((q+o)*1.25+0.53).r+0.5*N3((q+o)*0.42+0.21).g-0.5*smoothstep(0.30,0.10,N3((q+o)*0.55+0.7).b))
void surface(inout Surf s,in V v){
  vec3 ro,rd; viewRay(ro,rd); vec3 o=(uInv*vec4(ro,1.0)).xyz,d=normalize(mat3(uInv)*rd),lp,mp; vec4 e; float j=ign(gl_FragCoord.xy,F_jit.z);
  #ifdef COUNT_STEPS
  { bool ok=march(o,d,j,lp,mp,e); s.P=ro+rd*20.0; s.albedo=vec3(0); s.emit=vec3(e.x/float(MAXS),ok?0.3:0.0,0.0); return; }
  #endif
  if(!march(o,d,j,lp,mp,e)) discard; s.P=(uModel*vec4(lp,1.0)).xyz;
  #ifdef PASS_SHADOW
  s.P+=rd*0.07; // near shadows are looked up below; this keeps the map from speckling what the light only grazes
  #endif
  #ifndef PASS_SHADOW
  float cm=length(s.P-F_cam.xyz)*2.0*F_camDir.w*F_res.w; float k=uCut.w; vec3 N,Nd; mat3 M=mat3(uModel);
  float wFace=smoothstep(-0.006,0.010,min(min(e.x,e.y),e.w)-e.z),wBite=uGone>0.0?smoothstep(-0.006,0.010,min(min(e.x,e.y),e.z)-e.w):0.0; float cut=max(wFace,wBite);
  // ---------------- outside
  if(cut<0.999){ if(e.x<e.y){
    vec2 t=toTray(mp.xz); vec3 tp=vec3(t.x,mp.y,t.y); vec2 xz=t+warp(tp),u=(xz-uReg.xy)/uReg.zw+0.5; float tx=uReg.z/float(textureSize(uH,0).x);
    vec4 nm=textureLod(uNm,u,lodOf(cm,tx)),n3=textureLod(uNm,u,lodOf(max(cm,0.080),tx)),n4=textureLod(uNm,u,lodOf(max(cm,0.19),tx)),c=textureLod(uCm,u,lodOf(cm,tx)),pr=textureLod(uPm,u,lodOf(cm,tx));
    float side=smoothstep(1.1,2.8,length(n3.xy))*(1.0-pr.b); vec3 bump=vec3(0.0); vec3 q=tp;
    if(side>0.002){ vec4 cc=textureLod(uCm,u,lodOf(max(cm,0.16),tx)),c5=textureLod(uCm,u,lodOf(max(cm,0.042),tx)); vec4 a0=N3(q*0.42+0.21),a1=N3(q*1.25+0.53),a2=N3(q*2.9+0.11); float pore=smoothstep(0.30,0.10,N3(q*0.55+0.7).b)*pr.a; float gr=(a0.g-0.5)*0.50+(a1.r-0.5)*0.55+(a2.r-0.5)*0.40; float low=smoothstep(0.55,0.05,mp.y);
      vec3 col=mix(cc.rgb,c5.rgb,0.25)*(1.0+gr*0.75-pore*0.35)*mix(vec3(1.0),vec3(0.80,0.70,0.58),low*pr.a); c.rgb=mix(c.rgb,max(col,vec3(0.002)),side*0.92); c.a=mix(c.a,clamp(0.72+gr*0.2,0.3,1.0),side*(1.0-pr.g)*0.8); nm.xy=mix(nm.xy,n3.xy,side*0.85); nm.z=mix(nm.z,n3.z*(1.0-pore*0.4),side);
      vec2 E=vec2(0.02,0.0); float b0=N3(q*1.25+0.53).r+0.5*a0.g-pore*0.5; bump=-vec3(BF(E.xyy)-b0,BF(E.yxy)-b0,BF(E.yyx)-b0)/E.x*0.030*side; }
    float gk=(1.0-pr.b)*clamp(1.6-cm*70.0,0.0,1.0); if(gk>0.0){ vec3 g=vec3(xz*5.2,0.37); vec2 E=vec2(0.012,0); float a0=N3(g).r; nm.xy+=gk*0.16*vec2(N3(g+E.xyy).r-a0,N3(g+E.yxy).r-a0)/E.x*0.05; }
    vec3 Nl=normalize(vec3(-nm.x,1.0,-nm.y))+bump,nd=normalize(vec3(-mix(n3.xy,n4.xy,0.45),1.0).xzy); float var=clamp(length(nm.xy-n3.xy)*0.16*smoothstep(0.004,0.03,cm),0.0,0.22); vec3 cn=vec3(-n3.x,1.0,-n3.y);
    #define RT(n) vec3(uCen.z*(n).x-uCen.w*(n).z,(n).y,uCen.w*(n).x+uCen.z*(n).z)
    N=normalize(RT(Nl)); Nd=normalize(RT(nd)); s.albedo=c.rgb; s.rough=clamp(max(c.a,0.40*pr.b*uCool)+var*(1.0-pr.b*0.5),0.06,1.0); s.sss=mix(vec3(0.46,0.40,0.32),vec3(0.60,0.42,0.27),pr.a)*pr.r; s.powder=0.35*(1.0-pr.b)*(1.0-pr.g); s.ao=nm.z; s.spec=mix(0.42,0.55*mix(0.18,1.0,smoothstep(0.12,0.50,Nl.y)),pr.b); s.coat=pr.g*0.75; s.coatRough=0.24; s.coatN=normalize(RT(normalize(cn)));
    s.thin=pr.r*0.30*pr.a*smoothstep(0.8,0.1,mp.y); s.thinCol=c.rgb*vec3(1.15,0.80,0.50); Nd=normalize(mix(N,Nd,clamp(pr.r*1.25,0.0,0.9)));
  } else { // the underside: flat, brown, with the pale places where a bubble held it off the paper, and the creases of the paper
    vec2 t=mp.xz+uUnder.w*3.0; float r=length(mp.xz)/uCut.x; float a=nfbm(vec3(t*0.045,0.3)),b=N3(vec3(t*0.13,0.7)).r-0.5,g=N3(vec3(t*0.55,0.2)).g-0.5,f=N3(vec3(t*1.7,0.4)).r-0.5; float air=smoothstep(0.10,0.30,a+0.42*b)*smoothstep(1.02,0.6,r); float rim=smoothstep(0.62,1.0,r+0.10*b);
    float bb=mix(uUnder.x,uUnder.y,rim); vec3 lab=doughLab((bb*1.35+0.74)*(1.0-0.40*air)*(1.0+0.20*b),uUnder.z); lab.x+=g*4.0+f*3.0; float cr=0.0; vec2 cg=vec2(0.0); for(int i=0;i<3;i++){ float an=0.5+float(i)*1.9; vec2 w=vec2(cos(an),sin(an)); float L=dot(t,w)*0.55+0.9*gn2(t*0.20+float(i)*7.0); float x=fract(L)-0.5; float on=smoothstep(0.05,0.5,gn2(t*0.24+float(i)*11.0)); cr+=exp(-x*x*900.0)*on; cg+=w*x*exp(-x*x*500.0)*on*6.0; }
    float pin=dots2(t*4.0,0.24,0.08,0.24).x; lab.x-=pin*7.0-cr*4.0; s.albedo=lab2lin(lab)*mix(vec3(1.0),vec3(0.72,0.66,0.55),1.0-smoothstep(0.0,0.35,bb+0.3)); s.rough=0.46+0.16*(g+0.5)+0.16*air; N=normalize(vec3(-cg.x+g*0.10,-1.0,-cg.y+f*0.10)); Nd=vec3(0,-1,0); s.ao=1.0-pin*0.5; s.spec=0.45; s.sss=vec3(0.16,0.10,0.06); s.coat=0.0; } }
  // ---------------- inside
  if(cut>0.001){ vec2 u; vec3 T1,T2,O; vec3 q=vec3(0.0); float tx=2.0*uCut.x/float(textureSize(uFH,0).x); float ot=1.0;
    if(wBite>wFace){ q=biteAt(mp); u=biteUV(q,mp.y); vec2 c=normalize((mp.xz-uBite.xy-vec2(0.0,1.0)*(1.0-uGone)*uBite.z*1.25)*vec2(1.0,1.0)); O=vec3(-c.x,0.0,-c.y); vec3 g; vec2 E=vec2(0.03,0.0); vec3 zz; float d0=biteD(mp,zz); g=vec3(biteD(mp+E.xyy,zz)-d0,biteD(mp+E.yxy,zz)-d0,biteD(mp+E.yyx,zz)-d0); O=-normalize(g); T2=normalize(vec3(0,1,0)-O*O.y); T1=normalize(vec3(c.y*-k,0.0,c.x*k)); T1=normalize(T1-O*dot(T1,O)); }
    else { u=faceUV(mp); ot=openAt(mp.z); float E=0.05; vec3 g=vec3(0.0,pathAt(mp+vec3(0,E,0))-pathAt(mp-vec3(0,E,0)),pathAt(mp+vec3(0,0,E))-pathAt(mp-vec3(0,0,E)))/(2.0*E); O=normalize(vec3(-k,k*g.y,k*g.z)); T1=vec3(0,0,1); T2=vec3(0,1,0); }
    float L=lodOf(cm,tx); vec4 nm=textureLod(uFN,u,L),n3=textureLod(uFN,u,lodOf(max(cm,0.06),tx)),c=textureLod(uFC,u,L),pr=textureLod(uFP,u,L); nm.xy*=ot;
    vec3 Ni=normalize(O-T1*nm.x-T2*nm.y),Ns=normalize(O-T1*n3.x*0.6-T2*n3.y*0.6); float var=clamp(length(nm.xy-n3.xy)*0.10*smoothstep(0.004,0.03,cm),0.0,0.15);
    float w=cut; N=cut>0.999?Ni:normalize(mix(N,Ni,w)); Nd=cut>0.999?normalize(mix(Ni,Ns,0.8*pr.r)):normalize(mix(Nd,Ns,w)); s.albedo=mix(s.albedo,c.rgb,w); s.rough=mix(s.rough,clamp(c.a+var,0.06,1.0),w); vec3 ss=mix(vec3(0.50,0.38,0.26),vec3(0.66,0.42,0.22),pr.g)*pr.r; s.sss=mix(s.sss,ss,w); s.ao=mix(s.ao,nm.z,w); s.coat=mix(s.coat,pr.g,w); s.coatRough=mix(0.42,0.16,pr.b); s.coatN=normalize(mix(s.coat>0.0?s.coatN:N,normalize(O-(T1*n3.x+T2*n3.y)*mix(0.35,0.8,pr.b)),w)); s.powder=mix(s.powder,0.30*(1.0-pr.g)*(1.0-pr.b),w); float open_=smoothstep(0.10,0.55,dot(Ni,O)); s.spec=mix(s.spec,mix(0.36,0.58,pr.b)*mix(0.12,1.0,open_),w); s.coat*=mix(1.0,open_,w); s.rough=mix(s.rough,max(s.rough,0.7),w*(1.0-open_)); s.ao*=mix(1.0,0.30+0.70*open_,w); s.thin*=1.0-w; }
  // the bend turns the light too
  vec3 bend=vec3(2.0*uTip.z*mp.x,0.0,0.0); N=normalize(N+bend*N.y); Nd=normalize(Nd+bend*Nd.y); s.N=normalize(M*N); s.Nd=normalize(M*Nd); s.coatN=s.coat>0.0?normalize(M*s.coatN):s.N;
  // whichever light does most here is the one looked up closely, and only for its share
  float best=0.0,all=0.0; vec3 Lw=vec3(0,1,0); for(int i=0;i<2;i++){ vec3 D=F_lPos[i].w>0.5?F_lPos[i].xyz-s.P:F_lPos[i].xyz; vec3 L=normalize(D); float g=dot(F_lCol[i].rgb,vec3(0.3,0.6,0.1))*smoothstep(0.0,0.5,dot(s.Nd,L)+0.12)*(F_lPos[i].w>0.5?1.0/dot(D,D):1.0); all+=g; if(g>best){ best=g; Lw=L; } }
  s.micro=best>1e-4?mix(1.0,nearShadow(lp+N*0.022,normalize(mat3(uInv)*Lw),j),best/all*smoothstep(-0.10,0.30,dot(s.Nd,Lw))):1.0;
  #endif
}`;
const SALT = `void surface(inout Surf s,in V v){ float a=N3(v.O*1.4+v.inst.x).r; s.albedo=vec3(0.80,0.79,0.77); s.rough=0.16+0.3*a; s.spec=0.55; s.sss=vec3(0.7,0.7,0.72); s.thin=0.5; s.thinCol=vec3(0.95,0.93,0.9); s.N=normalize(v.N+0.25*(vec3(a,N3(v.O*1.9).r,N3(v.O*2.3).g)-0.5)); s.Nd=v.N; }`;

// The shards nobody has melted yet are the very ones the tray draws, moved with the half they are in and cut off where the cookie broke. What shows inside
// one is its cut face. A shard sits in the cookie as it was (vM); the picture is where the hands have taken that place, so back() is solved the other way round.
const HOLD = RIDE + `uniform vec4 uCen,uCut,uTip; uniform mat4 uShare; out vec3 vM;
void vertex(inout vec3 p,inout vec3 n){ ride(p,n); p.xz=vec2(uCen.z*p.x-uCen.w*p.z,uCen.w*p.x+uCen.z*p.z); n.xz=vec2(uCen.z*n.x-uCen.w*n.z,uCen.w*n.x+uCen.z*n.z); vM=p; vec3 q=p,h=p; mat4 A=mat4(1.0);
  for(int i=0;i<4;i++){ vec3 m=vM; m.y-=uTip.z*h.x*h.x; float w=uTip.y*smoothstep(uTip.x+0.10,uTip.x-1.30,q.z)*exp(-0.55*max(q.x*uCut.w,0.0)); A=mat4(1.0)*(1.0-w)+uShare*w; h=(inverse(A)*vec4(m,1.0)).xyz; q=(uShare*vec4(h,1.0)).xyz; } p=h; n=normalize(transpose(mat3(A))*n); }`;
const HELD = STUCK.replace('void surface(', 'void stuck(') + `
uniform sampler2D uPath; uniform vec4 uCut,uTip,uBite; uniform float uGone; in vec3 vM;
void surface(inout Surf s,in V v){ float k=uCut.w,ot=uTip.y>0.0?smoothstep(uTip.x-0.05,uTip.x+0.55,vM.z)*uTip.w:1.0; if(k*(vM.x-textureLod(uPath,vec2(vM.z/uCut.x*0.5+0.5,(vM.y-uCut.y)/(uCut.z-uCut.y)),0.0).r)<0.045*ot*smoothstep(0.06,-0.04,v.uv.x)) discard; // under the dough it stays behind the painted face
  if(uGone>0.0&&length(vM.xz-uBite.xy-vec2(0.0,1.0)*(1.0-uGone)*uBite.z*1.25)<uBite.z+0.03) discard;
  #ifndef PASS_SHADOW
  if(v.front){ stuck(s,v); s.rough=max(s.rough,mix(0.52,0.2,uMelt)); s.spec*=0.85; s.albedo=max(s.albedo*1.5,vec3(0.074,0.035,0.021)*(0.7+0.6*N3(vM*1.3+0.2).r)); s.sss=max(s.sss,vec3(0.16,0.08,0.05)); s.N=normalize(s.N+0.35*(vec3(N3(vM*0.7).r,N3(vM*0.7+0.4).g,N3(vM*0.7+0.7).b)-0.5)); s.Nd=v.N; return; } // so near the lens a flat face must neither flash like glass nor go out like a hole: the bloom and the bruises of a real piece
  vec4 a=N3(vM*0.9+0.45),b=N3(vM*2.6+0.25); s.albedo=vec3(0.066,0.030,0.0175)*(0.75+0.5*a.r); s.rough=0.52+0.22*(b.g-0.5); s.spec=0.45; s.sss=vec3(0.06,0.03,0.02); s.N=normalize(mat3(uModel)*(vec3(-k,0.0,0.0)+0.55*vec3(0.0,a.g-0.5+0.6*(b.r-0.5),a.r-0.5+0.6*(b.g-0.5)))); s.Nd=normalize(mat3(uModel)*vec3(-k,0.0,0.0));
  #endif
}`;

/** One half. Move it with place(); everything about how it looks belongs to the cookie. */
class Half {
  constructor(hero, k) {
    this.hero = hero; this.k = k; this.side = k ? 1 : -1; this.model = m4.id(); this.share = m4.id();
    this.item = new Item(hero.boxMesh, hero.mat, { name: 'half' + k, env: false, uniforms: { uLo: [0, 0, 0], uHi: [1, 1, 1], uInv: m4.id(), uShare: m4.id(), uCut: [1, 0, 1, this.side], uTip: [0, 0, 0, 1], uGone: 0, uBite: [0, 0, 1, 0] }, bound: [0, 0, 0, 9] });
    this.salt = new Item(hero.noSalt, hero.saltMat, { name: 'salt' + k, env: false, visible: false, bound: [0, 0, 0, 9] }); this.raw = new Item(hero.noSalt, hero.raw.mat, { name: 'raw' + k, env: false, visible: false, uniforms: this.item.uniforms, bound: [0, 0, 0, 9] }); hero.owner.add(this.item); hero.owner.add(this.salt); hero.owner.add(this.raw);
  }
  /** Rigid: this half's own frame -> world. */
  place(m) { this.model = m; this.item.model = m; this.item.uniforms.uInv = m4.inv(m); this.salt.model = this.raw.model = m; const c = this.centre(); this.item.bound = [...c, this.hero.R * 1.25 + 0.6]; this.salt.bound = this.raw.bound = this.item.bound; return this; }
  /** World point of a spot in this half: x, y, z in cm in its own frame (sagging included). */
  at(x, y, z) { return m4.point(this.model, [x, y - this.item.uniforms.uTip[2] * x * x, z]); }
  centre() { return this.at(this.side * this.hero.R * 0.42, this.hero.top * 0.45, 0); }
  /** World direction the broken face looks in. */
  facing() { return v3.norm(m4.dir(this.model, [-this.side, 0, 0])); }
  get bite() { return this.item.uniforms.uGone; } set bite(v) { this.item.uniforms.uGone = clamp(v, 0, 1); }
}

export class HeroCookie {
  /** owner: anything with add(item): a station or the renderer. */
  constructor(owner, quality = 1) {
    this.owner = owner; this.q = quality; const w = [1024, 1280, 1536][quality]; this.maps = new SkinMaps(w, w, { chunks: true }); this.face = new BreakFace(quality); this.R = 4; this.top = 1.3; this.held = 0; this.eaten = 1; this._bite = 0;
    this.boxMesh = box([0, 0, 0], [1, 1, 1]).build(); const f = this.face, m = this.maps;
    this.mat = new Material('hero', SOLID, { customDepth: true, cullFront: true, noEnv: true, vert: `uniform vec3 uLo,uHi; void vertex(inout vec3 p,inout vec3 n){ p=mix(uLo,uHi,p); }`, defines: { MAXS: [48, 64, 80][quality] }, uniforms: { uH: m.H, uNm: m.N, uCm: m.C, uPm: m.P, uFH: f.H, uFN: f.N, uFC: f.C, uFP: f.P, uPath: f.path, uCen: [0, 0, 1, 0], uReg: [0, 0, 1, 1], uCrag: 0.09, uCool: 0, uUnder: [0.2, 0.6, 0.5, 0] } });
    this.saltMat = new Material('flake', SALT, { noEnv: true }); this.noSalt = new Geo().build(); this.raw = new Shards(320, tex => new Material('handshards', HELD, { vert: HOLD, defines: { KEEP_LOCAL: true }, noEnv: true, alphaTest: true, twoSided: true, uniforms: { uMelt: 0, uTint: 0.6, uXf: tex, uPath: f.path, uCen: [0, 0, 1, 0] } })); this.solid = false; this.halves = [new Half(this, 0), new Half(this, 1)]; this.strings = new Strings(owner); this.model = m4.id(); this.open = 0; this.apart = false; this.visible(false);
  }
  half(k) { return this.halves[k]; }
  visible(on) { this.shown = on; for (const h of this.halves) { h.item.visible = on; h.salt.visible = on && h.salt.mesh.count > 0; h.raw.visible = on && this.solid; } this.strings.visible(on); }
  /** How much of the bite is there, 0..1, on the half that was eaten (hero.eaten). It is repainted as it moves. */
  get bite() { return this._bite; }
  set bite(v) { v = clamp(v, 0, 1); if (Math.abs(v - this._bite) < 1e-4 && this._painted) return; const was = this._bite; this._bite = v; for (const h of this.halves) h.bite = h.k === this.eaten ? v : 0; if (this.flakes && (was > 0.5) !== (v > 0.5)) this._salt(this.flakes, this.i); if (v > 0 && this._src && Math.abs(v - (this._biteAt ?? 9)) > (v === 1 ? 1e-3 : 0.04)) this._paint(); }

  /** Pick up cookie i of the tray as it is now: chooses where it will break, and paints it. */
  from(food, i) {
    const lump = food.lumps[i], b = food.batch, sim = food.sim; this.i = i; this.lump = lump; this.held = 0; this.eaten = 1; this._bite = 0; for (const h of this.halves) h.bite = 0; this.strings.clear(); food.skin.updateDistance(); sim.drawChunks();
    const first = this._first(sim, i), n = (lump.chunks || []).length, pos = readPixels(sim.cp.fa, 0, 0, sim.maxChunks, 1), C = []; for (let j = 0; j < n; j++) { const o = (first + j) * 4, c = lump.chunks[j]; C.push({ j, x: pos[o] - lump.x, z: pos[o + 1] - lump.z, size: c.size, lead: !!c.lead, melt: pos[o + 3] - 1 }); }
    this._plan(C, lump); const shellIn = b.shell ? b.seed % Math.max(1, food.lumps.length) : -1; const R = rng((lump.seed * 977 + b.seed) | 0); this.shell = shellIn === i ? [lump.look.radius * R.range(-0.35, 0.35), 0.62, 1] : [0, 0, 0]; this.batch = b;
    const P = this.raw; P.clear(); P.add(food._ball(lump), 0, 0, 0); for (const h of this.halves) h.raw.mesh = P.item.mesh; P.mat.uniforms.uTint = food.shards.mat.uniforms.uTint; this.source({ sim, skin: food.skin, twin: lump.twin, lump, ball: i, food, shards: food.shards.list.filter(s => s.lump === i) }); this.info = this.face.read(); this.flakes = b.salt || []; this._salt(this.flakes, i); return this;
  }
  /** First chunk of a ball in a simulation's table. */
  _first(sim, ball) { for (let k = 0; k < sim.nChunks; k++) if (sim.chunkData[k * 20 + 2] === ball) return k; return 0; }
  /** Where it breaks: through the biggest piece, held so that this piece is on the near side, and through whatever else is on the way. */
  _plan(C, lump) {
    const lead = C.find(c => c.lead); let ang = 0; if (lead && Math.hypot(lead.x, lead.z) > 0.5) ang = clamp(Math.atan2(lead.x, Math.abs(lead.z) < 0.2 ? 0.2 * Math.sign(lead.z || 1) : lead.z) + (lead.z < 0 ? (lead.x > 0 ? -Math.PI : Math.PI) : 0), -1.1, 1.1);
    else { let best = -1; for (let a = -0.9; a <= 0.9; a += 0.06) { const c = Math.cos(a), s = Math.sin(a); let k = 0; for (const q of C) { const lx = c * q.x - s * q.z; k += q.size * Math.max(0, 1 - Math.abs(lx) / (q.size * 0.8 + 0.15)); } k -= Math.abs(a) * 0.15; if (k > best) { best = k; ang = a; } } }
    this.angle = ang; const c = Math.cos(ang), s = Math.sin(ang), L = C.map(q => ({ ...q, lx: c * q.x - s * q.z, lz: s * q.x + c * q.z })).filter(q => q.lead || (q.size > 0.34 && Math.abs(q.lx) < q.size * 0.55 + 0.40)).sort((p, q) => (q.lead ? 9 : q.size) - (p.lead ? 9 : p.size)); const T = []; for (const q of L) { if (T.length >= THRU) break; if (T.some(t => Math.abs(t.lz - q.lz) < 0.55 * (t.size + q.size) && Math.abs(t.lx - q.lx) > 0.35)) continue; T.push(q); }
    this.cutThrough = T.map(q => ({ j: q.j, w: q.lead ? 1.6 : 1, reach: q.size * 0.75 + 0.30, off: (q.lead ? 0.04 : 0.10) * (q.j & 1 ? 1 : -1) }));
  }
  /**
   * Show this cookie in the state some simulation is in. sim: a TraySim, skin: its DoughSkin, twin: a CookieTwin at the same second (for the numbers that are not in
   * a texture), shards: [{r, m, H}, ...] where its pieces have got to and how far they have melted, lump: its description ({x, z, seed, chunks}), ball: its number in that simulation (default: 0, or the lump's own number on the tray).
   * All passes, no reading back. opts: fresh (false: the distance field is already up to date).
   */
  source({ sim, skin, twin, lump = this.lump, ball = 0, fresh = true, food = null, shards = [] }) {
    const P = this.raw; P.list.forEach((s, i) => { const f = shards[i]; if (f) { s.r = f.r; s.m = f.m; s.w = f.w; s.H = f.H; } else s.m = 1; }); P.write(); this.solid = P.list.some(s => s.m < 1); for (const h of this.halves) h.raw.visible = this.solid && h.item.visible; P.mat.uniforms.uCen = [0, 0, Math.cos(this.angle), Math.sin(this.angle)];
    const look = twin.look(), tab = sim.lumpTab, o4 = ((ball + 1) & 31) * 4, cx = food ? lump.x : tab[o4], cz = food ? lump.z : tab[o4 + 1]; let R = look.radius; const T = twin.T[0], N = twin.N; let mh = 0; for (let i = 0; i < N; i++) mh = Math.max(mh, twin.h[i] * (1 + twin.g[i]));
    this.R = R + 0.12; this.top = mh; this.T = T; this.look = look; this.twin = twin; const w = R * 2 * 1.14 + 0.7; if (fresh && !food) { skin.updateDistance(); sim.drawChunks(); }
    // only this cookie: whatever grew into it stays on the tray
    const keep = tab.slice(); for (let k = 0; k < 32; k++) if (k * 4 !== o4) tab[k * 4 + 2] = -1000; if (lump.gone && lump._z !== undefined && food) tab[o4 + 2] = lump._z; const lumpN = [cx, cz, tab[o4 + 2], tab[o4 + 3]]; skin.paint(this.maps, [cx, cz, w, w]); tab.set(keep);
    const U = this.mat.uniforms; this.liquid = smooth(31, 38, T); const first = this._first(sim, ball);
    this._src = { sim, skin, maps: this.maps, cen: [cx, cz, Math.cos(this.angle), Math.sin(this.angle)], half: this.R + 0.25, y0: -0.10, y1: mh * 1.12 + 0.32, seed: (lump.seed * 1.7) % 37, first, count: (lump.chunks || []).length, thru: this.cutThrough.map(t => [first + t.j, t.w, t.reach, t.off]), loose: 1 - this.liquid, liquid: this.liquid, cool: skin.cool, lumpN, shell: [...this.shell, 0], arc: null, xf: this.solid ? P.tex : null };
    U.uCen = this._src.cen; U.uReg = [cx, cz, w, w]; U.uCool = 1 - smooth(31, 38, Math.max(T, twin.Ts[Math.floor(N * 0.12)])); U.uCrag = lerp(0.30, 0.09, smooth(120, 420, twin.time)) * lerp(1, 0.45, skin.look.over || 0); const ri = clamp(Math.floor(0.92 * R / twin.dr), 0, N - 1); U.uUnder = [twin.bb[0], twin.bb[ri], skin.look.tint, (lump.seed % 11)];
    this.dry = u => twin.at(u).dry; this._paint(); this._fit();
  }
  /** Where the teeth went in: near rim, a little into the half. [x, z, radius, side, way it faces] in the cookie's frame. */
  get arc() { const s = this.halves[this.eaten].side, r = clamp(this.R * 0.58, 1.3, 2.9); return [s * this.R * 0.12, this.R * 0.90, r, s, -1.57]; }
  _paint() {
    const s = this._src, a = this.arc; s.arc = this._bite > 0 ? [a[0], a[1] + (1 - this._bite) * a[2] * 1.25, a[2], a[3], a[4]] : null; this.face.paint(s); this._biteAt = this._bite; this._painted = true; for (const h of this.halves) h.item.uniforms.uBite = [a[0], a[1], a[2], a[4]];
  }
  _fit() { const s = this._src; for (const h of this.halves) { const u = h.item.uniforms, sag = Math.max(0, u.uTip[2]) * this.R * this.R; u.uCut = [s.half, s.y0, s.y1, h.side]; const x0 = -1.0, x1 = this.R + 0.25; u.uLo = [h.side > 0 ? x0 : -x1, -sag - 0.35, -s.half]; u.uHi = [h.side > 0 ? x1 : -x0, s.y1, s.half]; } }

  /**
   * Both halves in the hands. model: the unbroken cookie -> world. open: angle between the faces (radians), roll: how far the outer ends drop (radians), tip: z the
   * crack has reached (near rim R .. far rim -R), joined: true while the far rim still holds, gap: cm between the halves once it does not, sag: bend per cm2,
   * share: 0..1 how much of the movement the right half does.
   */
  pose({ model, open = 0, roll = 0, tip = this.R + 1, joined = true, gap = 0, sag = 0, share = 0.5 }) {
    this.model = model; this.open = open; this.apart = !joined; const z = clamp(tip, -this.R * 0.96, this.R + 1), bx = this.info ? this.info.path(clamp(z, -this.R, this.R)) : 0;
    for (const h of this.halves) { const k = h.side, sh = h.k ? share : 1 - share, q = quat.mul(quat.axis([0, 1, 0], k * open * sh), quat.axis([0, 0, 1], -k * roll * sh)); const P = [bx, 0, z]; const H = m4.mul(m4.trs(v3.add(P, [k * gap * sh * 2, 0, 0]), q), m4.trs(v3.mul(P, -1))); const u = h.item.uniforms; u.uShare = H; u.uTip = [z, joined ? 1 : 0, sag, joined ? smooth(0.0, 0.05, open + roll * 0.4) : 1]; h.place(m4.mul(model, H)); } this._fit();
  }
  /** Flakes that stuck, shared out between the halves. */
  _salt(list, i) {
    const g = [new Geo(), new Geo()], c = Math.cos(this.angle), s = Math.sin(this.angle); for (const [l, x, z, size, seed] of list) { if (l !== i) continue; const lx = c * x - s * z, lz = s * x + c * z, k = lx > this.info.path(lz) ? 1 : 0; if (Math.abs(lx - this.info.path(lz)) < 0.08) continue; const R = rng(((seed || 0.3) * 1e6) | 0), h = this.twin.at(clamp(Math.hypot(x, z) / this.look.radius, 0, 0.99)).h, w = clamp(size || 0.3, 0.1, 0.5); if (this._bite > 0 && k === this.eaten) { const a = this.arc; if (Math.hypot(lx - a[0], lz - a[1]) < a[2] + 0.05) continue; } const tilt = R.range(-0.3, 0.3), turn = R() * 6.28, lean = R.range(-0.3, 0.3); for (let j = 0; j < 2; j++) g[k].add(box([-w / 2, -0.022, -w * R.range(0.25, 0.42)], [w * R.range(0.3, 0.5), 0.022 + 0.008 * j, w * R.range(0.25, 0.42)]), m4.trs([lx, h + 0.02, lz], quat.euler(tilt, turn + j * R.range(0.2, 0.45), lean))); }
    this.halves.forEach((h, k) => { if (h.salt.mesh !== this.noSalt) h.salt.mesh.free(); h.salt.mesh = g[k].n ? g[k].build() : this.noSalt; h.salt.visible = this.shown && g[k].n > 0; });
  }
  /** What the teeth go through between u0 and u1 (0 middle .. 1 rim). */
  band(u0, u1) { const a = this.twin.at((u0 + u1) / 2), wet = 1 - smooth(0.42, 0.56, a.dry + 0.02); return { dry: clamp(a.dry * (1 - 0.6 * wet)), thick: a.h, wet }; }
}
