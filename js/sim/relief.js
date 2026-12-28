// relief.js: draws a patch of food by marching each pixel's ray through its height map, so silhouettes, pits and
// crack walls are exact at macro distance. With LENS defined there are two sets of maps: a wide one for the whole patch and a
// fine one for whatever the lens is looking at, blended over half a centimetre so nobody sees the join.
import { Material } from '../core/renderer.js';
import { box } from '../core/mesh.js';

export const RELIEF_FRAG = `
uniform sampler2D uH,uNm,uCm,uPm; uniform vec4 uBoxS; uniform mat4 uInv; uniform vec4 uRegionR; // uBoxS: width, max height, depth, texel cm. uRegionR: centre x z
#ifdef LENS
uniform sampler2D uH2,uNm2,uCm2,uPm2; uniform vec4 uLensR; uniform float uLensT; // fine patch: centre x z, width, depth; texel cm
float lensK(vec2 xz){ vec2 e=uLensR.zw*0.5-abs(xz-uLensR.xy); return smoothstep(0.05,0.55,min(e.x,e.y)); }
float hRaw(vec2 xz){ float k=lensK(xz); float a=k<1.0?textureLod(uH,(xz-uRegionR.xy)/uBoxS.xz+0.5,0.0).r:0.0; return k>0.0?mix(a,textureLod(uH2,(xz-uLensR.xy)/uLensR.zw+0.5,0.0).r,k):a; }
#else
float hRaw(vec2 xz){ return textureLod(uH,(xz-uRegionR.xy)/uBoxS.xz+0.5,0.0).r; }
#endif
#ifdef CRAGS
uniform vec3 uFrom; // cm. where this lump belongs in the noise, so that the one in the hand is the one on the tray
uniform float uCrag; // cm. bends the height map sideways with height, which gives steep sides real overhangs and crumbs
#ifdef RAWCRAGS
// raw sides lean and bulge; gone well before the dough is baked
#define RAWBEND +1.9*smoothstep(0.12,0.29,uCrag)
#else
#define RAWBEND
#endif
vec2 warp(vec3 p){ p+=uFrom; vec4 a=N3(p*0.115+0.13),b=N3(p*0.37+0.41); return ((a.rg-0.5)*(1.5 RAWBEND)+(b.rg-0.5)*0.62)*uCrag; }
float hAt3(vec3 p){ return hRaw(p.xz+warp(p)); }
#else
float hAt3(vec3 p){ return hRaw(p.xz); }
#endif
// read a map with the blur given in centimetres, whichever set of maps this spot belongs to
struct Food { vec4 n,n3,n4,c,cc,c5,p; };
float lodOf(float cm,float texel){ return max(0.0,log2(max(cm,1e-4)/texel)); }
Food foodAt(vec2 xz,float cm){ Food f; vec2 u=(xz-uRegionR.xy)/uBoxS.xz+0.5; float t=uBoxS.w;
  #ifdef LENS
  float k=lensK(xz); if(k<1.0){
  #endif
  f.n=textureLod(uNm,u,lodOf(cm,t)); f.n3=textureLod(uNm,u,lodOf(max(cm,0.080),t)); f.n4=textureLod(uNm,u,lodOf(max(cm,0.19),t)); f.c=textureLod(uCm,u,lodOf(cm,t)); f.cc=textureLod(uCm,u,lodOf(max(cm,0.16),t)); f.c5=textureLod(uCm,u,lodOf(max(cm,0.042),t)); f.p=textureLod(uPm,u,lodOf(cm,t));
  #ifdef LENS
  } if(k>0.0){ Food g; u=(xz-uLensR.xy)/uLensR.zw+0.5; t=uLensT; g.n=textureLod(uNm2,u,lodOf(cm,t)); g.n3=textureLod(uNm2,u,lodOf(max(cm,0.080),t)); g.n4=textureLod(uNm2,u,lodOf(max(cm,0.19),t)); g.c=textureLod(uCm2,u,lodOf(cm,t)); g.cc=textureLod(uCm2,u,lodOf(max(cm,0.16),t)); g.c5=textureLod(uCm2,u,lodOf(max(cm,0.042),t)); g.p=textureLod(uPm2,u,lodOf(cm,t));
    if(k>=1.0) f=g; else { f.n=mix(f.n,g.n,k); f.n3=mix(f.n3,g.n3,k); f.n4=mix(f.n4,g.n4,k); f.c=mix(f.c,g.c,k); f.cc=mix(f.cc,g.cc,k); f.c5=mix(f.c5,g.c5,k); f.p=mix(f.p,g.p,k); } }
  #endif
  return f; }
#define BF(o) (N3((q+o)*1.25+0.53).r+0.5*N3((q+o)*0.42+0.21).g-0.5*smoothstep(0.30,0.10,N3((q+o)*0.55+0.7).b))
#ifdef RAWCRAGS
float torn(vec3 q){ vec4 a=N3(q*0.30+0.17),b=N3(q*0.83+0.61),c=N3(q*2.3+0.29); return 0.5+(0.5-abs(a.g-0.5)*2.2)*0.55*1.25+(0.35-abs(b.g-0.5)*2.0)*0.40+(c.r-0.5)*0.13-0.30*smoothstep(0.24,0.06,a.b)-0.10*smoothstep(0.22,0.08,b.b); }
#endif
#ifndef MAXS
#define MAXS 72
#endif
#ifndef HAS_UNDER
float under(vec2 xz){ return -1.0; }
#endif
#define SOLID(p,h) ((h)>0.004&&(p).y<=(h)&&(p).y>under((p).xz))
bool march(vec3 o,vec3 d,float j,out vec3 hit){
  vec3 inv=1.0/(d+vec3(equal(d,vec3(0.0)))*1e-6); vec3 b0=vec3(uRegionR.x-uBoxS.x*0.5,0.004,uRegionR.y-uBoxS.z*0.5),b1=vec3(uRegionR.x+uBoxS.x*0.5,uBoxS.y,uRegionR.y+uBoxS.z*0.5); vec3 ta=(b0-o)*inv,tb=(b1-o)*inv; vec3 tn=min(ta,tb),tx=max(ta,tb); float t0=max(max(tn.x,tn.y),max(tn.z,0.0)),t1=min(tx.x,min(tx.y,tx.z)); if(t1<=t0) return false;
  #ifdef LENS
  float tex=uLensT;
  #else
  float tex=uBoxS.w;
  #endif
  float hz=length(d.xz)*(t1-t0); float n=clamp(ceil(hz/(tex*2.2)),10.0,float(MAXS)); float dt=(t1-t0)/n; float tp=t0,t=t0+dt*j; bool ok=false;
  for(int i=0;i<=MAXS;i++){ if(float(i)>n) break; vec3 p=o+d*min(t,t1); float h=hAt3(p); if(SOLID(p,h)){ ok=true; break; } tp=t; t+=dt; }
  if(!ok) return false; float a=tp,b=min(t,t1); for(int i=0;i<6;i++){ float m=0.5*(a+b); vec3 p=o+d*m; float h=hAt3(p); if(SOLID(p,h)) b=m; else a=m; } hit=o+d*b; return true; }
// a second, finer look toward the light so chips and crack walls shade each other
float reliefShadow(vec3 p,vec3 l,float soft,float j){ if(l.y<=0.02) return 1.0; float v=1.0; float reach=min(1.5,(uBoxS.y-p.y)/l.y); const int N=14; for(int i=0;i<N;i++){ float t=reach*(float(i)+0.35+0.65*j)/float(N); t*=t/reach*0.85+0.15; vec3 q=p+l*t; float dh=q.y-hAt3(q); v=min(v,0.5+0.5*dh/(soft*t+0.006)); if(v<=0.0) return 0.0; } v=clamp(v,0.0,1.0); return v*v*(3.0-2.0*v); }
#ifndef PASS_SHADOW
/*FOOD_SHADE*/
#ifndef HAS_FOOD_SHADE
void foodShade(inout Surf s,vec2 xz,vec4 c,vec4 pr,vec4 nm,vec3 lp){}
#endif
#endif
void surface(inout Surf s,in V v){
  vec3 ro,rd; viewRay(ro,rd); vec3 o=(uInv*vec4(ro,1.0)).xyz, d=normalize(mat3(uInv)*rd); vec3 lp; float j=ign(gl_FragCoord.xy,F_jit.z);
  if(!march(o,d,j,lp)) discard; s.P=(uModel*vec4(lp,1.0)).xyz;
  #ifndef PASS_SHADOW
  #ifdef CRAGS
  vec2 lxz=lp.xz+warp(lp);
  #else
  vec2 lxz=lp.xz;
  #endif
  float dist=length(s.P-F_cam.xyz); float cm=dist*2.0*F_camDir.w*F_res.w; Food f=foodAt(lxz,cm);
  vec4 nm=f.n,n3=f.n3,n4=f.n4,c=f.c,pr=f.p;
  // sub-texel grain so extreme close-ups never go smooth
  float gk=(1.0-pr.b)*clamp(1.6-cm*70.0,0.0,1.0); if(gk>0.0){ vec3 q=vec3(lp.xz*5.2,0.37); vec2 e=vec2(0.012,0); float a0=N3(q).r; nm.xy+=gk*0.16*vec2(N3(q+e.xyy).r-a0,N3(q+e.yxy).r-a0)/e.x*0.05; }
  // a height map smears on steep walls, so the sides of the food are textured in three dimensions instead
  float side=smoothstep(1.1,2.8,length(n3.xy))*(1.0-pr.b); vec3 bump=vec3(0.0);
  #ifdef CRAGS
  #define FROM +uFrom
  #else
  #define FROM
  #endif
  if(side>0.002){ vec3 q=lp FROM; vec4 a0=N3(q*0.42+0.21),a1=N3(q*1.25+0.53),a2=N3(q*2.9+0.11); float pore=smoothstep(0.30,0.10,N3(q*0.55+0.7).b); float gr=(a0.g-0.5)*0.50+(a1.r-0.5)*0.55+(a2.r-0.5)*0.40; float low=smoothstep(0.55,0.05,lp.y);
    float baked=pr.a; pore*=baked; vec3 col=mix(f.cc.rgb,f.c5.rgb,0.25)*(1.0+gr*0.75-pore*0.35)*mix(vec3(1.0),vec3(0.80,0.70,0.58),low*baked); c.rgb=mix(c.rgb,max(col,vec3(0.002)),side*0.92); c.a=mix(c.a,clamp(0.72+gr*0.2,0.3,1.0),side*(1.0-pr.g)*0.8); nm.xy=mix(nm.xy,n3.xy,side*0.85); nm.z=mix(nm.z,n3.z*(1.0-pore*0.4),side);
    vec2 e=vec2(0.02,0.0); float b0=N3(q*1.25+0.53).r+0.5*a0.g-pore*0.5;
    bump=-vec3(BF(e.xyy)-b0,BF(e.yxy)-b0,BF(e.yyx)-b0)/e.x*0.030*side; }
  #ifdef RAWCRAGS
  // raw dough is torn, not poured: crests where it parted, damp pits between them, sugar standing proud. Gone once it has been warm.
  float rw=(1.0-pr.a)*(1.0-pr.b); if(rw>0.01){ vec3 q=lp FROM; vec2 e=vec2(0.016,0.0); float t0=torn(q); bump-=vec3(torn(q+e.xyy)-t0,torn(q+e.yxy)-t0,torn(q+e.yyx)-t0)/e.x*mix(0.030,0.075,side)*rw; vec4 g1=N3(q*1.25+0.53),g2=N3(q*2.9+0.11),g3=N3(q*0.23+0.7); float dip=smoothstep(0.62,0.20,t0); c.rgb*=mix(1.0,0.80,dip*rw); c.rgb*=1.0+rw*((g1.r-0.5)*0.20+(g2.r-0.5)*0.22+(g3.r-0.5)*0.40); c.rgb*=mix(vec3(1.0),vec3(1.04,0.95,0.86),rw*smoothstep(0.40,0.62,g3.g)*0.6);
    float grit=smoothstep(0.17,0.09,N3(q*1.7+0.37).b)*rw; c.a=mix(c.a,0.30,grit*0.8); c.rgb=mix(c.rgb,c.rgb*1.25,grit); nm.z*=1.0-0.35*dip*rw; }
  #endif
  mat3 M=mat3(uModel); vec3 Nl=normalize(vec3(-nm.x,1.0,-nm.y))+bump;
  #ifdef CRAGS
  { vec2 e=vec2(max(0.018,cm),0.0); vec3 G=vec3(hAt3(lp+e.xyy)-hAt3(lp-e.xyy),hAt3(lp+e.yxy)-hAt3(lp-e.yxy)-2.0*e.x,hAt3(lp+e.yyx)-hAt3(lp-e.yyx)); Nl=normalize(mix(Nl,-normalize(G)+bump,smoothstep(0.5,1.6,length(n3.xy)))); }
  #endif
  s.N=normalize(M*Nl); vec3 nd=normalize(vec3(-mix(n3.xy,n4.xy,0.45),1.0).xzy); s.Nd=normalize(mix(s.N,normalize(M*nd),clamp(pr.r*1.25,0.0,0.9)));
  // detail a pixel cannot resolve becomes roughness
  float var=clamp(length(nm.xy-n3.xy)*0.16*smoothstep(0.004,0.03,cm),0.0,0.22);
  s.albedo=c.rgb; s.rough=clamp(c.a+var*(1.0-pr.b*0.5),0.06,1.0); s.sss=mix(vec3(0.46,0.40,0.32),vec3(0.60,0.42,0.27),pr.a)*pr.r; s.powder=0.35*(1.0-pr.b)*(1.0-pr.g); s.ao=nm.z; s.spec=mix(0.42,0.55,pr.b);
  s.coat=pr.g*0.75; s.coatRough=0.24; s.coatN=normalize(mix(s.N,normalize(M*vec3(-n3.x,1.0,-n3.y)),0.55));
  s.thin=pr.r*0.18*pr.a*smoothstep(0.7,0.1,lp.y); s.thinCol=c.rgb*vec3(1.15,0.80,0.50);
  int li=F_lCol[0].r+F_lCol[0].g>0.0?0:1; vec3 Lw=F_lPos[li].w>0.5?normalize(F_lPos[li].xyz-s.P):F_lPos[li].xyz; s.micro=reliefShadow(lp+vec3(0.0,0.006,0.0),normalize(mat3(uInv)*Lw),mix(0.10,0.35,clamp(F_lCol[li].w*(F_lPos[li].w>0.5?0.05:2.0),0.0,1.0)),j);
  foodShade(s,lxz,c,pr,nm,lp);
  #endif
}`;

/** opts.under: GLSL float under(vec2 xz), the underside: nothing is solid below it (food standing in a bowl). */
/** extra: GLSL that defines void foodShade(inout Surf s, vec2 xz, vec4 colour, vec4 props, vec4 normal, vec3 localPos). props = (scatter, wet coat, chocolate, baked). */
export function reliefMaterial(name, extra = '', opts = {}) {
  const frag = extra ? RELIEF_FRAG.replace('/*FOOD_SHADE*/', () => '#define HAS_FOOD_SHADE\n' + extra) : RELIEF_FRAG;
  return new Material(name, opts.under ? '#define HAS_UNDER\n' + opts.under + '\n' + frag : frag, { customDepth: true, cullFront: true, noEnv: true, ...opts });
}
export const reliefBox = (w, h, d, cx = 0, cz = 0) => box([cx - w / 2, 0, cz - d / 2], [cx + w / 2, h, cz + d / 2]).build();
