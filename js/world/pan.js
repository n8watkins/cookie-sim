// pan.js: the white enamel pan with the dark blue rim. It melts the butter, carries it to the bowl and pours it.
import { Material, Item } from '../core/renderer.js';
import { Geo, lathe, curveProfile, tube } from '../core/mesh.js';
import { m4, v3, quat, clamp, lerp, smooth } from '../core/mathx.js';
import { RING, REST, PAN_Y } from './layout.js';
import { BED, POOL_W } from '../sim/butter.js';

export const PAN = { floor: 0.22, r0: 8.7, r1: 10.35, h: 4.1 }; // inside: floor height, radius at the floor, radius at the rim, rim height (cm)
/** Inside radius at a height above the pan's underside. */
export const panRadius = y => lerp(PAN.r0, PAN.r1, Math.pow(clamp((y - PAN.floor) / (PAN.h - PAN.floor), 0, 1), 0.62));
/** Height of the inside above the pan's underside, at radius r. */
export const panFloor = r => r <= PAN.r0 ? PAN.floor : PAN.floor + (PAN.h - PAN.floor) * Math.pow((r - PAN.r0) / (PAN.r1 - PAN.r0), 1 / 0.62);
const ENAMEL = `vec3 panWhite(vec3 p,float a){ return mix(vec3(0.74,0.725,0.68),vec3(0.80,0.79,0.755),a); }`;
const PANMAT = `
${ENAMEL}
uniform vec4 uLip; uniform vec3 uTintL; // butter running over the lip: which way (in the pan), half as wide as, how much. What it absorbs
void surface(inout Surf s,in V v){ // two coats of white glass on iron, a blue lip, and one place where somebody dropped it
  vec3 p=v.O; vec4 a=N3(p*0.05+0.2),b=N3(p*0.23+0.6),c=N3(p*0.9+0.1); float rim=smoothstep(0.35,0.60,v.aux.x+0.10*(b.r-0.5)); vec3 white=panWhite(p,a.r); s.albedo=mix(white,vec3(0.013,0.022,0.066),rim);
  float scuff=v.aux.y*smoothstep(0.50,0.80,N3(vec3(p.xz*0.10,0.4)).r+0.3*(c.g-0.5)); s.albedo*=1.0-0.10*scuff; float chip=smoothstep(0.90,0.97,v.aux.x+0.34*(b.g-0.5)+0.25*(a.g-0.45)); s.albedo=mix(s.albedo,vec3(0.030,0.022,0.018),chip); s.rough=mix(0.10+0.07*b.r+0.12*scuff,0.6,chip); s.spec=0.55; s.metal=chip*0.5;
  vec2 e=vec2(0.12,0.0); vec3 g=vec3(N3((p+e.xyy)*0.12).r-N3((p-e.xyy)*0.12).r,N3((p+e.yxy)*0.12).r-N3((p-e.yxy)*0.12).r,N3((p+e.yyx)*0.12).r-N3((p-e.yyx)*0.12).r); s.N=normalize(v.N-g*0.03); s.Nd=v.N; s.sss=vec3(0.12,0.11,0.09)*(1.0-rim);
  if(uLip.w>0.0){ float r=length(p.xz),al=dot(p.xz,uLip.xy),ac=abs(dot(p.xz,vec2(-uLip.y,uLip.x)))+0.10*(b.r-0.5),w=uLip.z*mix(2.0,1.0,smoothstep(8.7,10.4,al)),in1=max(step(r,mix(8.7,10.35,pow(clamp((p.y-0.22)/3.88,0.0,1.0),0.62))+0.12),smoothstep(4.12,4.2,p.y)); float k=in1*smoothstep(8.5,9.3,al)*clamp(1.0-ac*ac/(w*w),0.0,1.0),t=0.16*sqrt(k)*uLip.w; float on=smoothstep(0.0,0.03,t); s.albedo*=exp(-uTintL*t*5.0)*(1.0-0.12*on*(1.0-smoothstep(0.03,0.09,t))); s.rough=mix(s.rough,0.05,on); s.metal*=1.0-on; vec3 sd=mat3(uModel)*vec3(-uLip.y,0.0,uLip.x)*sign(dot(p.xz,vec2(-uLip.y,uLip.x))); s.N=normalize(s.N+sd*on*0.35*ac/max(w,0.1)); } }`;
/**
 * Butter, seen from outside it. It is clear, so its colour is what it takes out of the light on the way to the enamel and back; on top of
 * that come milk while there is water in it, flecks on the floor, bubbles, and foam. q: place in the pan (cm), h: depth (cm), G: slope of the surface.
 */
const BUTTER = `
uniform vec3 uTint,uFoamCol,uFleckCol; uniform float uThin,uSim,uMix,uBoil,uTrem,uLace,uCloud,uFoamK; uniform sampler2D uD,uT0,uT1,uFl; uniform vec4 uBlk,uBlk2,uPanS; uniform mat4 uPanInv,uPanM;
${ENAMEL}
${BED}
#define BW ${POOL_W.toFixed(2)}
// one layer of boiling: every bubble has its own place, size and span, and a new one takes its cell when it bursts. xy slope, z height, w how close to its edge
vec4 domes(vec2 p,float sc,float rate,float dens,float seed){ vec2 w=p*sc; ivec2 n=ivec2(floor(w)); vec2 f=w-floor(w); vec4 best=vec4(0.0); float t=F_jit.w*rate;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 g=n+ivec2(i,j); float ph=h21(g+ivec2(int(seed),17)); float a=t*(0.7+0.6*ph)+ph*13.0; int k=int(floor(a)); float age=fract(a); vec3 r=h23(g*3+ivec2(k*7+int(seed),k*13)); if(r.z>dens) continue; float R=(0.26+0.44*r.x*r.x+0.10*ph)*smoothstep(0.0,0.35,age)*(1.0+0.10*age); vec2 d=vec2(ivec2(i,j))+0.22+0.56*r.xy-f; float q=dot(d,d)/(R*R); if(q<1.0){ float z=sqrt(1.0-q)*R; if(z>best.z) best=vec4(d/max(z,R*0.28),z,q); } }
  best.z/=sc; return best; }
// round bubbles lying side by side, always the same ones: x height (cells), y distance from the middle 0..1 (2 = none), z radius, w id
vec4 rounds(vec2 p,float dens,int seed){ ivec2 n=ivec2(floor(p)); vec2 f=p-floor(p); vec4 b=vec4(0.0,2.0,0.0,0.0); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 g=n+ivec2(i,j); vec3 r=h23(g+ivec2(seed,seed*3)); if(r.z>dens) continue; float R=0.24+0.42*r.z/dens; vec2 d=vec2(ivec2(i,j))+0.15+0.70*r.xy-f; float q=length(d)/R; if(q<1.0){ float h=sqrt(1.0-q*q)*R; if(h>b.x) b=vec4(h,q,R,fract(r.x*7.3+r.y*3.1)); } } return b; }
// foam at one place in its own coordinates: x height (cm), y crease (0 in the join between two bubbles), z how big the bubble is (0 froth .. 1 two millimetres), w id
vec4 froth(vec2 p){ p+=0.06*vec2(gn2(p*1.7),gn2(p*1.7+7.0)); float m=gn2(p*0.42+4.0),m2=gn2(p*1.05+14.0); vec4 c=textureLod(uDetail,p*0.33,0.0); float hc=smoothstep(0.0,0.42,c.r); vec4 o=vec4(0.012*hc+0.03*m2,0.55+0.45*hc,0.12+0.12*c.g,c.g);
  vec4 b=rounds(p*8.5,0.34+0.75*m2+0.25*m,5); if(b.y<1.0) o=vec4(b.x/8.5*0.9+0.012+0.03*m2,1.0-smoothstep(0.72,1.0,b.y),0.35+0.45*b.z,b.w); vec4 a=rounds(p*3.9,0.13+0.42*m,31); if(a.y<1.0) o=vec4(a.x/3.9*0.8+0.03,1.0-smoothstep(0.80,1.0,a.y),0.72+0.42*a.z,a.w); return o; }
vec4 frothB(vec2 p,vec4 dsp){ if(uMix>0.985) return froth(p+dsp.xy); if(uMix<0.015) return froth(p+dsp.zw+11.0); vec4 a=froth(p+dsp.xy),b=froth(p+dsp.zw+11.0); return mix(b,a,smoothstep(0.35,0.65,uMix)); }
float foamRaw(vec2 q){ return textureLod(uT0,q/BW+0.5,0.0).r*uFoamK; }
// how much of a spot is covered: thin foam goes first in the middle of its big cells and holds on along the joins
float cover(float f,vec4 c){ float bub=smoothstep(0.28,0.36,c.z); float fine=smoothstep(0.0,0.13,f-0.36-0.18*c.w*uLace-0.10*(1.0-uLace)*c.w); float has=smoothstep(0.0,0.06,f-0.10-0.34*c.w),full=smoothstep(0.55,0.80,f); float film=mix(1.0,0.12+0.35*c.w,max(uLace*smoothstep(0.25,0.75,c.w+0.25*(1.0-f)),1.0-full)); return mix(fine,has*mix(1.0,film,smoothstep(0.25,0.9,c.y)),bub); }
vec3 mirror(vec3 q,vec3 P,vec3 R,vec3 Rl,float rough){ // what the surface sees: the pan's own wall when it looks low, the block when it is in the way, the kitchen above
  float a=dot(Rl.xz,Rl.xz),b=dot(q.xz,Rl.xz),c=dot(q.xz,q.xz)-98.0; float t=(-b+sqrt(max(0.0,b*b-a*c)))/max(a,1e-4); float y=q.y+Rl.y*t; vec3 wn=normalize(mat3(uPanM)*vec3(-Rl.x,0.25,-Rl.z)); vec3 wall=vec3(0.76,0.745,0.70)*shIrr(wn)*mix(0.75,1.05,smoothstep(0.0,3.8,y)); float rim=smoothstep(3.55,3.75,y); wall=mix(wall,vec3(0.02,0.03,0.07),rim);
  vec3 o=mix(wall,envSpec(P,R,rough)*vec3(0.80,0.68,0.52),smoothstep(3.95-rough*4.0,4.15+rough*4.0,y));
  if(uBlk2.w>0.0){ vec2 d0=q.xz-uBlk.xy; vec2 o2=vec2(d0.x*uBlk2.x-d0.y*uBlk2.y,d0.x*uBlk2.y+d0.y*uBlk2.x),d2=vec2(Rl.x*uBlk2.x-Rl.z*uBlk2.y,Rl.x*uBlk2.y+Rl.z*uBlk2.x); vec3 oo=vec3(o2.x,q.y,o2.y),dd=vec3(d2.x,Rl.y,d2.y); vec3 iv=1.0/(dd+vec3(1e-5)); vec3 lo=(vec3(-uBlk.z,0.0,-uBlk.w)-oo)*iv,hi=(vec3(uBlk.z,uBlk2.w,uBlk.w)-oo)*iv; vec3 mn=min(lo,hi),mx=max(lo,hi); float t0=max(max(mn.x,mn.y),mn.z),t1=min(min(mx.x,mx.y),mx.z); if(t1>max(t0,0.0)) o=mix(o,vec3(0.80,0.66,0.33)*shIrr(wn)*0.85,smoothstep(0.0,0.35,t1-max(t0,0.0))); } return o; }
void butter(inout Surf s,vec2 q,float h,vec2 G,vec2 bedG,float film){
  float t=F_jit.w; vec2 u=q/BW+0.5; float bl=uBlk2.w>0.0?blockSdf(q,uBlk,uBlk2):9.0; vec4 a=N3(vec3(q.x,0.22,q.y)*0.05+0.2); vec3 white=panWhite(vec3(q,0.0),a.r);
  float px=length(fwidth(q))*0.7; vec4 dsp=uFoamK>0.5?textureLod(uT1,u,0.0):vec4(0.0); float f=foamRaw(q); float wet=smoothstep(0.004,0.03,h);
  // trembling: fine rings and shivers that exist only while water is leaving
  if(uTrem>0.001){ float m=uTrem*smoothstep(0.02,0.16,h); vec4 n0=N3(vec3(q*0.42,t*1.9)),n1=N3(vec3(q*0.95+0.3,t*3.1+0.4)); G+=m*((n0.rg-0.5)*0.75+(n1.rg-0.5)*0.42); }
  // boiling
  float dome=0.0,rimk=0.0; vec2 dg=vec2(0.0); if(uBoil>0.01){ float cov=uBoil*smoothstep(0.05,0.22,h); float patchy=0.55+0.9*gn2(q*0.42+vec2(0.0,t*0.35)); vec4 d1=domes(q,2.7,1.15,cov*(0.30+0.55*patchy),0.0),d2=domes(q,5.2,1.8,cov*(0.65+0.35*patchy),40.0),d3=domes(q+5.0,10.5,2.6,cov*0.97,90.0); vec4 d=d1.z>d2.z?d1:d2; if(d3.z>d.z) d=d3; dg=d.xy; dome=step(1e-4,d.z)*wet; rimk=d.w; }
  // the way down to the enamel
  vec3 V=normalize(F_cam.xyz-s.P); vec3 N=normalize(vec3(-G.x,1.0,-G.y)); vec3 Vl=normalize(mat3(uPanInv)*V); vec3 T=-refract(-Vl,N,1.0/1.46); float path=max(h*(0.5/max(T.y,0.35)+0.62),0.27*smoothstep(0.02,0.13,h)); /* the side it runs away from stays the colour it is */ path=min(path,0.55+0.42*(1.0-exp(-max(path-0.55,0.0)/0.42))); /* deep at the lip it goes amber, not black: the light also comes in from the side */ vec2 fq=q-T.xz/max(T.y,0.35)*h; vec3 k=exp(-uTint*path*2.5*uThin);
  vec3 base=mix(white,panWhite(vec3(fq,0.0),N3(vec3(fq.x,0.22,fq.y)*0.05+0.2).r),wet)*k; float edge=smoothstep(0.0,0.014,h)*(1.0-smoothstep(0.02,0.10,h)); base*=1.0-0.16*edge; base=mix(base,base*vec3(0.985,0.95,0.80),film*(1.0-wet)*0.8);
  // milk: as long as there is water in it, it is a little cloudy
  float cl=uCloud*(1.0-exp(-h*4.2)); vec3 milk=vec3(0.86,0.735,0.34)*mix(vec3(1.0),k,0.35); base=mix(base,milk,cl);
  if(uFoamK>0.5){ vec2 fl=textureLod(uFl,fq/BW+0.5,log2(max(px*float(textureSize(uFl,0).x)/BW,1.0))).rg; vec2 so=normalize(vec2(0.45,0.89))*0.022; float sh=textureLod(uFl,(fq-so)/BW+0.5,1.0).r; base*=1.0-0.30*sh*(1.0-fl.r)*wet; float id=fl.g/max(fl.r,0.02); base=mix(base,uFleckCol*(0.65+0.8*id)*mix(vec3(1.0),k,0.2),min(1.0,fl.r*1.35)*max(wet,film*0.8)); }
  float ao=1.0; if(uBlk2.w>0.0){ ao*=1.0-0.55*exp(-max(bl,0.0)*2.4); base*=1.0-0.35*exp(-max(bl,0.0)*7.0); float me=exp(-max(bl,0.0)*6.5)*smoothstep(0.01,0.12,h); vec2 e=vec2(0.02,0.0); vec2 bg=vec2(blockSdf(q+e.xy,uBlk,uBlk2)-bl,blockSdf(q+e.yx,uBlk,uBlk2)-bl)/e.x; G=mix(G,-bg*me*0.95,smoothstep(0.22,0.05,max(bl,0.0))*smoothstep(0.01,0.12,h)); }
  // the skin of the bubbles: bright rims, a paler inside
  if(uBoil>0.01){ float gap=uBoil*(1.0-dome)*smoothstep(0.05,0.2,h); base*=1.0-0.38*gap; ao*=1.0-0.3*gap; }
  if(dome>0.0){ float r=smoothstep(0.38,0.84,rimk)*(1.0-0.75*smoothstep(0.90,1.0,rimk)); vec3 skin=vec3(0.96,0.88,0.58)*mix(vec3(1.0),k,0.30); base=mix(base*mix(vec3(1.0),k,0.35),skin,0.16+0.74*r); base*=1.0-0.50*smoothstep(0.88,1.0,rimk); ao*=1.0-0.40*smoothstep(0.84,1.0,rimk); G=mix(G,dg*0.80,0.95); }
  // foam
  float mask=0.0; vec4 c=vec4(0.0); float thick=0.0; vec2 L2=vec2(0.0); { vec3 Ll=mat3(uPanInv)*F_lPos[0].xyz; L2=Ll.xz/max(Ll.y,0.2); }
  if(uFoamK>0.5&&f>0.02){ c=frothB(q,dsp); mask=cover(f,c)*max(smoothstep(0.004,0.05,h),0.55*film); }
  if(uFoamK>0.5){ // foam stands a millimetre or two above the liquid, so it shades it
    vec2 sq=q+L2*0.11; float fs=foamRaw(sq); if(fs>0.05){ float csh=smoothstep(0.22,0.62,fs); s.micro*=1.0-0.62*csh*(1.0-mask); ao*=1.0-0.22*csh*(1.0-mask); } }
  float rough=0.045+0.10*(1.0-wet)+0.03*uTrem; vec3 alb=base; vec3 nl; float spec=1.0;
  if(mask>0.001){ float e=0.018; vec2 g2v; if(px<0.05){ vec4 cx=frothB(q+vec2(e,0),dsp),cz=frothB(q+vec2(0,e),dsp); g2v=clamp(vec2(cx.x-c.x,cz.x-c.x)/e*0.9,-1.3,1.3); } else g2v=vec2(0.0); float e2=0.10; vec2 gf=vec2(smoothstep(0.1,0.75,foamRaw(q+vec2(e2,0)))-smoothstep(0.1,0.75,foamRaw(q-vec2(e2,0))),smoothstep(0.1,0.75,foamRaw(q+vec2(0,e2)))-smoothstep(0.1,0.75,foamRaw(q-vec2(0,e2))))/(2.0*e2)*0.16;
    float soft=gn2(q*0.9+dsp.xy)*0.5+0.5*gn2(q*2.3+dsp.xy+5.0); vec3 fc=uFoamCol*(0.94+0.16*soft+0.10*(c.w-0.5)); float thin=1.0-smoothstep(0.35,1.0,f+0.25*soft); fc=mix(fc,fc*mix(vec3(1.0),k,0.60),0.10+0.55*thin); float film1=smoothstep(0.45,0.95,c.z)*c.y; fc=mix(fc,mix(base,fc,0.45)*1.03,film1*0.8); fc*=mix(0.70,1.0,smoothstep(0.0,0.5,c.y)); float dirt=smoothstep(0.60,0.82,N3(vec3((q+dsp.xy)*0.9,0.4)).g)*0.45*uLace*uLace; fc=mix(fc,uFleckCol*0.6+fc*0.35,dirt);
    alb=mix(alb,fc,mask); vec2 Gf=G*0.5+g2v+gf; G=mix(G,Gf,mask); ao*=mix(1.0,0.80+0.20*smoothstep(0.0,0.5,c.y),mask); rough=mix(rough,mix(0.40,0.10,smoothstep(0.35,0.8,c.z)*c.y),mask); s.sss=mix(vec3(0.05),vec3(0.46,0.40,0.28),mask); }
  nl=normalize(vec3(-G.x,1.0,-G.y)); mat3 M=mat3(uPanM); s.N=normalize(M*nl); if(dot(s.N,V)<0.04) s.N=normalize(s.N+V*(0.05-dot(s.N,V))); s.Nd=normalize(M*normalize(vec3(-mix(bedG,G,0.35*mask+0.10),1.0).xzy)); s.albedo=max(alb,vec3(0.001)); s.rough=clamp(rough,0.04,1.0); s.spec=0.5*mix(1.0,0.75,mask); s.ao=ao;
  if(!(uFoamK>0.5)) s.sss=vec3(0.05);
  float nv=max(dot(s.N,V),0.02); vec3 R=reflect(-V,s.N); vec3 Rl=normalize(mat3(uPanInv)*R); float fr=0.035+0.965*pow(1.0-nv,5.0); fr=mix(fr,fr*0.55,mask*(1.0-smoothstep(0.35,0.8,c.z)*0.8)); vec3 ql=(uPanInv*vec4(s.P,1.0)).xyz; ql.y-=uPanS.x; s.emit+=mirror(ql,s.P,R,Rl,s.rough)*fr*mix(0.75,1.0,s.ao);
}`;
// the level pool: a flat sheet at one world height, cut to the inside of the pan
const LEVEL = `
void surface(inout Surf s,in V v){ vec3 l=(uPanInv*vec4(v.P,1.0)).xyz; float r=length(l.xz); float d=l.y-uPanS.x-bedAt(r); if(d<0.004||l.y>uPanS.w+0.30) discard; vec3 up=normalize(mat3(uPanInv)*vec3(0,1,0)); float bs=(bedAt(r+0.02)-bedAt(r-0.02))/0.04; vec2 dir=l.xz/max(r,1e-3); vec2 G=-up.xz/max(up.y,0.2)+dir*bs*(1.0-smoothstep(0.0,0.16,d))*0.8; float t=F_jit.w; vec4 n=N3(vec3(l.xz*0.035,t*0.06)); G+=(n.rg-0.5)*0.012; butter(s,l.xz,d,G,dir*bs*(1.0-smoothstep(0.0,0.2,d)),1.0); }`;
const BIC = `vec4 bic(sampler2D uD,vec2 u){ float N=128.0; vec2 p=u*N-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)/N,b=(i+w3/g1+1.5)/N; return (textureLod(uD,a,0.0)*g0.x+textureLod(uD,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(uD,vec2(a.x,b.y),0.0)*g0.x+textureLod(uD,b,0.0)*g1.x)*g1.y; }
// depth at a place. Against the wall it is worked out from the level, or the edge of the liquid would show the cells of the simulation
float deepAt(vec2 q,float h){ float r=length(q),k=smoothstep(8.45,8.85,r); return k>0.0?mix(h,bic(uE,q/19.6+0.5).r-bedAt(r),k):h; }
`;
const LIVE_VERT = `uniform sampler2D uD,uT0,uE; uniform float uFoamK; uniform vec4 uPanS; ${BED} ${BIC}
void vertex(inout vec3 p,inout vec3 n){ vec2 u=p.xz/${POOL_W.toFixed(2)}+0.5; float h=deepAt(p.xz,bic(uD,u).r); p.y=uPanS.x+bedAt(length(p.xz))+max(h,0.0)+0.006+0.07*smoothstep(0.2,0.8,textureLod(uT0,u,0.0).r)*smoothstep(0.05,0.2,h); }`;
// the pool while it is being cooked: depth and slope come from the simulation
const LIVE = `
uniform sampler2D uE;
${BIC}
float topAt(vec2 q){ return max(0.0,deepAt(q,bic(uD,q/BW+0.5).r))+bedAt(length(q)); }
void surface(inout Surf s,in V v){ vec2 q=(uPanInv*vec4(v.P,1.0)).xz; vec4 d=bic(uD,q/BW+0.5); float h=deepAt(q,d.r)-0.006,film=smoothstep(0.10,0.9,d.g); float r=length(q); film*=1.0-smoothstep(8.5,8.75,r); if(h<0.0025&&film<0.03) discard; h=max(h,0.0); float e=0.09; float bs=(bedAt(r+0.02)-bedAt(r-0.02))/0.04; vec2 dir=q/max(r,1e-3); 
  vec2 G=vec2(topAt(q+vec2(e,0))-topAt(q-vec2(e,0)),topAt(q+vec2(0,e))-topAt(q-vec2(0,e)))/(2.0*e); G=mix(dir*bs,G,smoothstep(0.0,0.02,h)); butter(s,q,h,G,dir*bs*(1.0-smoothstep(0.0,0.2,h)),film); }`;

// What clear butter takes out of the light, given the tint of lookOf(): the longer it stays the more red goes too, or dark butter looks like orange soup.
// Keyed by how much red the plain tint takes: straw, gold, hazelnut, between, chestnut, burnt. Anything that shows the liquid itself uses this.
const NUT = [[0.09, [0.09, 0.32, 1.30]], [0.15, [0.15, 0.60, 2.00]], [0.31, [0.46, 1.32, 3.0]], [0.55, [0.95, 1.95, 3.4]], [0.85, [1.62, 2.50, 3.7]], [2.4, [3.1, 4.1, 4.9]]];
export const chestnut = t => { let i = 0; while (i < NUT.length - 2 && t[0] > NUT[i + 1][0]) i++; const [a, b] = [NUT[i], NUT[i + 1]], f = clamp((t[0] - a[0]) / (b[0] - a[0]), 0, 1); return a[1].map((x, n) => lerp(x, b[1][n], f)); };
export class Pan {
  constructor(g) {
    this.g = g; const P = PAN, prof = curveProfile([[0.02, 0], [6.0, 0], [8.6, 0.05], [9.15, 0.35], [9.7, 1.4], [10.2, 2.8], [10.55, 3.9], [10.85, 4.16], [10.95, 4.33], [10.80, 4.46], [10.58, 4.40], [P.r1, 4.1]], 6); for (let r = P.r1 - 0.06; r > P.r0 - 0.05; r -= 0.06) prof.push([r, panFloor(r)]); prof.push([7.9, P.floor], [5, P.floor], [0.02, P.floor]); const geo = lathe(prof, 112);
    for (let i = 0; i < geo.n; i++) { const o = i * 12, x = geo.v[o], y = geo.v[o + 1], z = geo.v[o + 2], r = Math.hypot(x, z); geo.v[o + 8] = smooth(4.02, 4.30, y); geo.v[o + 9] = y < 0.5 && geo.v[o + 4] > 0.5 ? 1 : 0; }
    // the handle leaves toward the baker's right hand and out of the picture
    const a = 1.02, d = [Math.sin(a), 0, Math.cos(a)], at = (t, y) => [d[0] * t, y, d[2] * t]; const hg = tube([at(10.3, 3.2), at(10.95, 3.36), at(12.4, 3.75), at(16, 4.5), at(22, 5.4), at(29, 6.1)], [1.15, 1.02, 0.86, 0.92, 1.05, 1.1], 20, { flat: 0.55, aux: [0, 0, 0, 0] }); geo.add(hg);
    this.mat = new Material('panenamel', PANMAT, { uniforms: { uLip: [1, 0, 1, 0], uTintL: [0.09, 0.30, 1.25] } }); this.item = g.r.add(new Item(geo.build(), this.mat, { name: 'pan' })); this.handle = d;
    // the butter. Two meshes, one surface: a sheet at world level for when it is carried and poured, and a disc that follows the simulation
    const look = this.look = { uTint: [0.09, 0.30, 1.25], uFoamCol: [0.80, 0.70, 0.48], uFleckCol: [0.5, 0.4, 0.2], uThin: 1, uSim: 0, uD: null, uE: null, uT0: null, uT1: null, uFl: null, uMix: 0, uBoil: 0, uTrem: 0, uLace: 1, uCloud: 0, uSmoke: 0, uBlk: [0, 0, 0, 0], uBlk2: [1, 0, 0, 0], uFoamK: 0, uPanInv: m4.id(), uPanM: m4.id(), uPanS: [P.floor, P.r0, P.r1, P.h] };
    this.poolMat = new Material('butterpool', BUTTER + LEVEL, { alphaTest: true, uniforms: look, noEnv: true, noShadow: true, defines: { NO_ENVSPEC: true } }); const q = new Geo(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, z]) => q.vert([x * 14, 0, z * 14], [0, 1, 0])); q.quad(0, 3, 2, 1); this.pool = g.r.add(new Item(q.build(), this.poolMat, { name: 'butterpool', visible: false }));
    this.liveMat = new Material('butterlive', BUTTER + LIVE, { vert: LIVE_VERT, alphaTest: true, uniforms: look, noEnv: true, noShadow: true, defines: { NO_ENVSPEC: true } }); const disc = new Geo(), RN = 84, SN = 144; for (let j = 0; j <= RN; j++) for (let i = 0; i <= SN; i++) { const r = 9.7 * j / RN, a = i / SN * Math.PI * 2; disc.vert([Math.cos(a) * r, 0, Math.sin(a) * r], [0, 1, 0]); } for (let j = 0; j < RN; j++) for (let i = 0; i < SN; i++) { const a = j * (SN + 1) + i; disc.quad(a, a + 1, a + SN + 2, a + SN + 1); } this.live = g.r.add(new Item(disc.build(), this.liveMat, { name: 'butterlive', visible: false }));
    this.volume = 0; this.place([RING[0], PAN_Y, RING[2]]);
  }
  /** pos: middle of the underside. yaw turns the handle. tip: radians, tipped toward direction `toward` (an angle; 0 = +x, pi = -x, pi/2 = +z). */
  place(pos, yaw = 0, tip = 0, toward = Math.PI) { this.pos = pos.slice(); this.yaw = yaw; this.tip = tip; this.toward = toward; const ax = [Math.sin(toward), 0, -Math.cos(toward)]; this.rot = quat.mul(quat.axis(ax, tip), quat.axis([0, 1, 0], yaw)); this.model = this.item.model = m4.trs(this.pos, this.rot); this.inv = m4.inv(this.model); if (this.live) { this.live.model = this.model; this.live.bound = [pos[0], pos[1] + 1, pos[2], 12]; this.look.uPanInv = this.inv; this.look.uPanM = this.model; } this.item.bound = [pos[0], pos[1] + 2, pos[2], 30]; this._level(); return this; }
  /** World position of the lowest point of the lip on the side it is tipped toward. */
  lip() { const l = v3.norm(quat.rot([-this.rot[0], -this.rot[1], -this.rot[2], this.rot[3]], [Math.cos(this.toward), 0, Math.sin(this.toward)])); const k = Math.hypot(l[0], l[2]) || 1; return m4.point(this.model, [l[0] / k * 10.85, 4.4, l[2] / k * 10.85]); }
  /** Butter running over the lip on the side the pan is tipped toward: a wet tongue on the enamel from the pool to the edge. wide: cm across at the lip, k: 0 none .. 1 */
  run(wide, k) { const l = quat.rot([-this.rot[0], -this.rot[1], -this.rot[2], this.rot[3]], [Math.cos(this.toward), 0, Math.sin(this.toward)]), n = Math.hypot(l[0], l[2]) || 1, u = this.mat.uniforms; u.uLip = [l[0] / n, l[2] / n, Math.max(0.2, wide / 2), k]; u.uTintL = this.look.uTint; }
  /** Butter in the pan, in ml (0 = empty). tint: how strongly it eats each colour (see lookOf in world/bowl.js). */
  fill(ml, tint) { this.volume = ml; if (tint) this.look.uTint = chestnut(tint); this.look.uSim = 0; this.live.visible = false; this.pool.visible = ml > 0.5; this._level(); }
  /** Lend the pan the maps of a running simulation (sim/butter.js). on: draw from them; off: they stay as the foam and the flecks of the level pool. */
  lend(liquid, on) { const u = this.look, r = liquid.ride[0]; u.uD = liquid.D; u.uE = liquid.E; u.uT0 = r.a; u.uT1 = r.b; u.uFl = liquid.F; u.uMix = liquid.blend; u.uFoamK = 1; u.uSim = on ? 1 : 0; this.live.visible = on; if (on) this.pool.visible = false; }
  /** What cooking does to the way it looks: tint, foam colour, fleck colour. */
  colour(brown, tint) { const k = clamp(brown, 0, 1.9), mix = (S) => { let i = 0; while (i < S.length - 2 && k > S[i + 1][0]) i++; const f = clamp((k - S[i][0]) / (S[i + 1][0] - S[i][0]), 0, 1); return S[i][1].map((x, n) => lerp(x, S[i + 1][1][n], f)); }; this.look.uTint = chestnut(tint);
    this.look.uFoamCol = mix([[0, [0.83, 0.735, 0.50]], [0.3, [0.79, 0.615, 0.33]], [0.6, [0.64, 0.455, 0.215]], [1.0, [0.40, 0.225, 0.080]], [1.6, [0.10, 0.050, 0.020]]]); this.look.uFleckCol = mix([[0, [0.80, 0.68, 0.42]], [0.3, [0.46, 0.235, 0.065]], [0.6, [0.215, 0.075, 0.018]], [1.0, [0.075, 0.022, 0.008]], [1.6, [0.010, 0.006, 0.005]]]); }
  /** Where the level surface sits for this volume and this tilt. */
  _level() { if (!(this.volume > 0.5)) return; const N = 28, c = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = ((i + 0.5) / N - 0.5) * 2 * PAN.r1, z = ((j + 0.5) / N - 0.5) * 2 * PAN.r1, r = Math.hypot(x, z); if (r > PAN.r1) continue; const y = r <= PAN.r0 ? PAN.floor : PAN.floor + (PAN.h - PAN.floor) * Math.pow((r - PAN.r0) / (PAN.r1 - PAN.r0), 1 / 0.62); c.push([m4.point(this.model, [x, y, z])[1], m4.point(this.model, [x, PAN.h, z])[1]]); }
    const da = Math.pow(2 * PAN.r1 / N, 2) * Math.cos(this.tip); let lo = 1e9, hi = -1e9; for (const [a, b] of c) { lo = Math.min(lo, a); hi = Math.max(hi, b); } for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; let v = 0; for (const [a, b] of c) v += clamp(m - a, 0, b - a); if (v * da > this.volume) hi = m; else lo = m; } this.level = hi; this.pool.model = m4.trs([this.pos[0], hi, this.pos[2]]); this.pool.bound = [this.pos[0], hi, this.pos[2], 15]; }
  /** How far the liquid stands above the lowest point of the lip, in cm. Positive = it runs out. */
  get over() { return this.volume > 0.5 ? this.level - this.lip()[1] + 0.20 : -9; }
  visible(on) { this.item.visible = on; this.live.visible = on && this.look.uSim > 0; this.pool.visible = on && !this.live.visible && this.volume > 0.5; }
}
export const PAN_ON = [RING[0], PAN_Y, RING[2]], PAN_OFF = [REST[0], REST[1], REST[2]], PAN_ASIDE = -2.59; // the yaw that sends the handle off to the left when the range is what you look at
