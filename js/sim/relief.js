// relief.js: draws a patch of food by marching each pixel's ray through its height map, so silhouettes, pits and
// crack walls are exact at macro distance.
import { Material } from '../core/renderer.js';
import { box } from '../core/mesh.js';

export const RELIEF_FRAG = `
uniform sampler2D uH,uNm,uCm,uPm; uniform vec4 uBoxS; uniform mat4 uInv; uniform vec4 uRel; uniform vec4 uRegionR; // box size xyz (y = max height), texel cm
float hAt(vec2 xz){ return textureLod(uH,(xz-uRegionR.xy)/uBoxS.xz+0.5,0.0).r; }
#ifndef MAXS
#define MAXS 72
#endif
bool march(vec3 o,vec3 d,float j,out vec3 hit){
  vec3 inv=1.0/(d+vec3(equal(d,vec3(0.0)))*1e-6); vec3 b0=vec3(uRegionR.x-uBoxS.x*0.5,0.004,uRegionR.y-uBoxS.z*0.5),b1=vec3(uRegionR.x+uBoxS.x*0.5,uBoxS.y,uRegionR.y+uBoxS.z*0.5); vec3 ta=(b0-o)*inv,tb=(b1-o)*inv; vec3 tn=min(ta,tb),tx=max(ta,tb); float t0=max(max(tn.x,tn.y),max(tn.z,0.0)),t1=min(tx.x,min(tx.y,tx.z)); if(t1<=t0) return false;
  float hz=length(d.xz)*(t1-t0); float n=clamp(ceil(hz/(uBoxS.w*2.2)),10.0,float(MAXS)); float dt=(t1-t0)/n; float tp=t0,t=t0+dt*j; bool ok=false;
  for(int i=0;i<=MAXS;i++){ if(float(i)>n) break; vec3 p=o+d*min(t,t1); float h=hAt(p.xz); if(h>0.004&&p.y<=h){ ok=true; break; } tp=t; t+=dt; }
  if(!ok) return false; float a=tp,b=min(t,t1); for(int i=0;i<6;i++){ float m=0.5*(a+b); vec3 p=o+d*m; float h=hAt(p.xz); if(h>0.004&&p.y<=h) b=m; else a=m; } hit=o+d*b; return true; }
// a second, finer look toward the light so chips and crack walls shade each other
float reliefShadow(vec3 p,vec3 l,float soft,float j){ if(l.y<=0.02) return 1.0; float v=1.0; float reach=min(1.5,(uBoxS.y-p.y)/l.y); const int N=14; for(int i=0;i<N;i++){ float t=reach*(float(i)+0.35+0.65*j)/float(N); t*=t/reach*0.85+0.15; vec3 q=p+l*t; float dh=q.y-hAt(q.xz); v=min(v,0.5+0.5*dh/(soft*t+0.006)); if(v<=0.0) return 0.0; } v=clamp(v,0.0,1.0); return v*v*(3.0-2.0*v); }
#ifndef PASS_SHADOW
#ifndef FOOD_SHADE
#define FOOD_SHADE
void foodShade(inout Surf s,vec2 uvm,vec4 c,vec4 pr,vec4 nm,vec3 lp){}
#endif
#endif
void surface(inout Surf s,in V v){
  vec3 ro,rd; viewRay(ro,rd); vec3 o=(uInv*vec4(ro,1.0)).xyz, d=normalize(mat3(uInv)*rd); vec3 lp; float j=ign(gl_FragCoord.xy,F_jit.z);
  if(!march(o,d,j,lp)) discard; s.P=(uModel*vec4(lp,1.0)).xyz;
  #ifndef PASS_SHADOW
  vec2 u=(lp.xz-uRegionR.xy)/uBoxS.xz+0.5; float dist=length(s.P-F_cam.xyz); float foot=dist*2.0*F_camDir.w*F_res.w/uBoxS.w; float lod=max(0.0,log2(foot));
  vec4 nm=textureLod(uNm,u,lod), n3=textureLod(uNm,u,max(lod,2.6)), n4=textureLod(uNm,u,max(lod,3.8)); vec4 c=textureLod(uCm,u,lod), pr=textureLod(uPm,u,lod);
  // sub-texel grain so extreme close-ups never go smooth
  float gk=(1.0-pr.b)*clamp(1.6-foot*0.7,0.0,1.0); if(gk>0.0){ vec3 q=vec3(lp.xz*5.2,0.37); vec2 e=vec2(0.012,0); float a0=N3(q).r; nm.xy+=gk*0.16*vec2(N3(q+e.xyy).r-a0,N3(q+e.yxy).r-a0)/e.x*0.05; }
  mat3 M=mat3(uModel); s.N=normalize(M*vec3(-nm.x,1.0,-nm.y)); vec3 nd=normalize(vec3(-mix(n3.xy,n4.xy,0.45),1.0).xzy); s.Nd=normalize(mix(s.N,normalize(M*nd),clamp(pr.r*1.25,0.0,0.9)));
  // specular that a pixel cannot resolve becomes roughness
  float var=clamp(length(textureLod(uNm,u,lod).xy-textureLod(uNm,u,lod+1.5).xy)*0.22,0.0,0.25);
  s.albedo=c.rgb; s.rough=clamp(c.a+var*(1.0-pr.b*0.5),0.06,1.0); s.sss=vec3(0.75,0.42,0.20)*pr.r; s.powder=0.35*(1.0-pr.b)*(1.0-pr.g); s.ao=nm.z; s.spec=mix(0.42,0.55,pr.b);
  s.coat=pr.g*0.75; s.coatRough=0.24; s.coatN=normalize(mix(s.N,normalize(M*vec3(-n3.x,1.0,-n3.y)),0.55));
  s.thin=pr.r*0.18*smoothstep(0.7,0.1,lp.y); s.thinCol=c.rgb*vec3(1.2,0.75,0.4);
  vec3 Lw=F_lPos[0].w>0.5?normalize(F_lPos[0].xyz-s.P):F_lPos[0].xyz; s.micro=reliefShadow(lp+vec3(0.0,0.006,0.0),normalize(mat3(uInv)*Lw),mix(0.10,0.35,clamp(F_lCol[0].w*2.0,0.0,1.0)),j);
  foodShade(s,u,c,pr,nm,lp);
  #endif
}`;

export function reliefMaterial(name, extra = '', opts = {}) {
  const frag = extra ? RELIEF_FRAG.replace('#ifndef FOOD_SHADE\n#define FOOD_SHADE\nvoid foodShade(inout Surf s,vec2 uvm,vec4 c,vec4 pr,vec4 nm,vec3 lp){}\n#endif', extra) : RELIEF_FRAG;
  return new Material(name, frag, { customDepth: true, cullFront: true, noEnv: true, ...opts });
}
export const reliefBox = (w, h, d, cx = 0, cz = 0) => box([cx - w / 2, 0, cz - d / 2], [cx + w / 2, h, cz + d / 2]).build();
