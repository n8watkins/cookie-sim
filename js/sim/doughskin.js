// doughskin.js: turns simulation state into a surface you want to touch.
// Runs in texture space (once per change, not once per screen pixel), so it can afford real detail. Sizes are in cm and
// come from measurements of real cookies: crack widths, pore counts, where cracks run, how colour moves as it browns.
import { gl, caps, tex2D, fbo, pass, fullProgram, genMips, chunk, freeTex, freeFbo } from '../core/gl.js';
import { TRAY_W, TRAY_D } from './tray.js';

// distance to the edge of the dough, by jump flooding
const SEED_FS = `uniform sampler2D uS; out vec4 o; void main(){ o=texelFetch(uS,ivec2(gl_FragCoord.xy),0).x>0.03?vec4(-9.0,-9.0,0,0):vec4(uv,0,0); }`;
const JUMP_FS = `uniform sampler2D uS; uniform vec2 uStep; uniform vec2 uAsp; out vec4 o; void main(){ vec2 b=texture(uS,uv).xy; float d=b.x<-1.0?9e9:length((b-uv)*uAsp); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 q=texture(uS,uv+vec2(i,j)*uStep).xy; if(q.x<-1.0) continue; float e=length((q-uv)*uAsp); if(e<d){ d=e; b=q; } } o=vec4(b,0,0); }`;
const DIST_FS = `uniform sampler2D uS; uniform vec2 uAsp; out vec4 o; void main(){ vec2 b=texture(uS,uv).xy; o=vec4(b.x<-1.0?9.0:length((b-uv)*uAsp),0,0,1); }`;

chunk('noisetex2', `uniform sampler3D uNoise; vec4 N3(vec3 p){ return textureLod(uNoise,p,0.0); }`);

chunk('doughcolour', `
#include <colour>
// Browning follows L* = 76 exp(-b). a* and b* were read off real cookies at each lightness.
// tint: how dark the butter was taken, 0 (pulled while loud) .. 1.5 (burnt)
vec3 doughLab(float b,float tint){
  float L=11.0+65.5*exp(-b*1.13); vec3 c;
  c=mix(vec3(L,2.5,4.0),vec3(L,13.0,17.0),smoothstep(12.0,27.0,L)); c=mix(c,vec3(L,16.5,30.0),smoothstep(25.0,41.0,L)); c=mix(c,vec3(L,15.0,37.5),smoothstep(39.0,52.0,L)); c=mix(c,vec3(L,10.0,37.0),smoothstep(51.0,63.0,L)); c=mix(c,vec3(L,5.4,30.0),smoothstep(62.0,75.0,L));
  c.x-=tint*5.0*smoothstep(20.0,60.0,L); c.y+=tint*2.2*smoothstep(30.0,60.0,L); c.z+=tint*2.0*smoothstep(30.0,60.0,L); return c; }
`);

const SKIN = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
uniform sampler2D uS,uB,uC,uE,uM,uChunk,uDist; uniform vec2 uSize,uSimPx; uniform vec4 uRegion,uChunkR; uniform float uBang,uCool,uFlat,uDamp; uniform vec4 uSkin,uSkin2; // tint, gloss, crag, seed | under-mixed, over-mixed, dust, texel cm
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
#define S01(x) clamp(x,0.0,1.0)
#define SS(a,b,x) smoothstep(a,b,x)
vec4 bic(sampler2D t,vec2 u){ vec2 p=u/uSimPx-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)*uSimPx,b=(i+w3/g1+1.5)*uSimPx; return (textureLod(t,a,0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,b,0.0)*g1.x)*g1.y; }
uniform vec4 uLump[32]; // centre when it landed, noise offset
float slit(float d,float w){ return w>0.004?1.0-SS(w*0.22,w*0.58+0.012,d):0.0; }
float lipOf(float d,float w){ return w>0.004?exp(-pow((d-w*0.75-0.03)/(0.040+w*0.5),2.0)):0.0; }
void main(){
  vec2 p=uRegion.xy+(uv-0.5)*uRegion.zw; vec2 u=p/uSize+0.5; int id=int(texelFetch(uE,clamp(ivec2(u/uSimPx),ivec2(0),textureSize(uE,0)-1),0).z+0.5); vec4 own=uLump[clamp(id,0,31)]; if(own.z<-500.0){ oH=vec4(0); oC=vec4(0.70,0.62,0.45,0.6); oP=vec4(0); return; } vec2 w=p-own.xy+own.zw; // w: this lump's own coordinates, so it looks the same in the hand, on the tray and in the mouth
  float dj=bic(uDist,u).x; if(dj<=0.0){ bool far=true; for(int k=0;k<4;k++){ vec2 o=vec2(k==0?1:k==1?-1:0,k==2?1:k==3?-1:0)*uSimPx*2.0; if(textureLod(uS,u+o,0.0).x>0.0) far=false; } if(far){ oH=vec4(0); oC=vec4(0.70,0.62,0.45,0.6); oP=vec4(0); return; } }
  vec4 s=bic(uS,u); vec2 q=uSimPx*0.75; float hx=bic(uS,u+vec2(q.x,0)).x-bic(uS,u-vec2(q.x,0)).x,hz=bic(uS,u+vec2(0,q.y)).x-bic(uS,u-vec2(0,q.y)).x; vec2 gH=vec2(hx/(1.5*uSimPx.x*uSize.x),hz/(1.5*uSimPx.y*uSize.y)); float slp=length(gH);
  float thr=0.055+0.045*gn2(w*1.9+uSkin.w)+0.030*gn2(w*4.7); float de=(s.x-thr)/max(slp,0.16); float d2e=mix(de,max(dj-0.02,0.0),SS(0.25,0.6,dj)); if(de<=0.0&&dj<0.3){ oH=vec4(0); oC=vec4(0.70,0.62,0.45,0.6); oP=vec4(0); return; } d2e=max(d2e,0.0);
  // a cookie's side is a bullnose about 7 mm tall, much rounder than a 1.4 mm grid can hold: rebuild it from the height further in
  vec2 inw=slp>1e-3?gH/slp:vec2(0); vec2 uin=u+inw*0.42*(1.0-SS(0.0,1.0,d2e))/uSize; vec4 si=bic(uS,uin); float bull=sqrt(max(0.0,1.0-pow(1.0-S01(d2e/0.66),2.1)));
  vec4 b=bic(uB,u),c=bic(uC,uin); vec4 m=textureLod(uM,u,0.0); vec4 b1=bic(uB,uin);
  float T=b1.x,Ts=b1.y,st=S01(b1.z),dry=S01(b1.w),sk=S01(si.w),g=max(si.y-1.0,0.0); float H=mix(max(s.x-0.03,0.0)*s.y,max(si.x,0.0)*si.y*bull,0.58); float everHot=max(SS(29.0,44.0,Ts),max(SS(0.02,0.25,sk),SS(0.0,0.045,s.z))); float raw=1.0-everHot; // dough that has been warm never looks raw again
  vec2 pm=w-m.xy, pl=w-m.zw*0.75, pf=w-m.zw*0.22; float crag=uSkin.z;
  // wet or set? the front that crawls in from the rim is ragged, never a clean ring
  float skn=sk+0.13*gn2(pl*1.5+60.0)+0.06*gn2(pl*4.3+8.0); float set=SS(0.42,0.60,skn); float wet=everHot*(1.0-set);
  float heart=set*(1.0-SS(0.10,0.80,st+0.10*gn2(pl*1.3+20.0)))*(1.0-0.75*uCool),tan1=SS(0.45,0.98,st); // skinned over but not set underneath: still pale and damp to the eye. Gold comes as it sets, rim first
  float thick=SS(0.10,0.55,H);
  // ------------------------------------------------ raw dough: torn, craggy, grainy with sugar
  float cr1=0.5-abs(gn2(pm*vec2(1.5,1.9)+4.0)*1.3), cr2=0.5-abs(gn2(pm*3.7+14.0)*1.2); float lumps=fbm2(pm*1.35,3)*0.20+(cr1*0.16+cr2*0.07)*crag; float gr0=(N3(vec3(pm*0.62,0.3)).g-0.5)*0.05+(N3(vec3(pm*1.9,0.7)).r-0.5)*0.030;
  float side=SS(0.7,2.4,slp); float hd=H+raw*(lumps*SS(0.05,0.9,H)*(1.0-0.72*side)+gr0*SS(0.03,0.3,H)*(1.0-0.45*side)); /* on a steep side a bump in height is a long groove in the picture, so the sides stay plainer */ float hs=H;
  // ------------------------------------------------ once it has melted, a soft unevenness that travels with it
  float soft=fbm2(pl*0.80+7.0,3)*0.17+gn2(pf*2.0+1.0)*0.045; hd+=everHot*soft*SS(0.10,0.8,H)*(0.55+0.45*set)*(0.75+0.35*crag);
  vec4 ch=textureLod(uChunk,(p-uChunkR.xy)/uChunkR.zw+0.5,0.0); float zt=-ch.y, mT=-ch.z; float sdc=ch.x+gn2(w*3.3+2.0)*0.050*everHot+gn2(w*9.0)*0.014*everHot-0.05*mT; float over=zt-hd+gn2(w*2.7+40.0)*0.10; over-=0.35*SS(0.9,2.2,slp)*(1.0-set); /* a piece is drawn from above: on a wall it would run down like paint */ float vis=SS(-0.15,0.06,over)*step(ch.x,0.41)*mix(1.0,SS(0.12,0.46,d2e+0.10*gn2(w*2.9)),everHot); float buried=(1.0-vis)*SS(-0.65,-0.05,zt-hd)*step(ch.x,0.41); vis*=SS(0.45,0.90,mT); // until it melts, chocolate is drawn as solid shards (see world/food.js)
  hd+=raw*0.13*exp(-pow((ch.x-0.05)/0.11,2.0))*SS(-0.55,0.0,zt-hd)*(0.5+gn2(w*2.6+9.0)); // raw dough shoulders up against the pieces that stand in it
  hd+=SS(0.34,-0.15,ch.x)*buried*0.13*everHot; // hidden pieces hold the skin up in a dome
  // ------------------------------------------------ cracks. arcs round the rim, arcs round the domes, short splits between
  float crust=SS(0.45,0.80,sk); float e=max(0.0,c.z)*1.12*(0.55+0.95*S01(fbm2(pl*0.50+31.0,2)+0.5)); vec2 wp=vec2(fbm2(pl*0.85+3.0,3),fbm2(pl*0.85+21.0,3))*0.62+vec2(gn2(pf*3.9),gn2(pf*3.9+9.0))*0.085+vec2(gn2(pf*11.0),gn2(pf*11.0+5.0))*0.022;
  float along=gn2(pl*1.25+44.0)+0.5*gn2(pl*3.1+4.0); float fr=d2e+wp.x*0.62+wp.y*0.35;
  float dA=abs(fr-1.02), dB=abs(fr-2.25-0.35*gn2(pl*0.4)); float wA=0.105*S01(along*1.7+e*1.25-0.50)*S01(e*1.3), wB=0.095*S01(-along*1.8+e*1.6-0.42)*S01(e*1.5);
  vec4 pc=cells2((pl+wp)/1.75,0.95); float dC=pc.x*1.75; float wC=0.110*S01((e*1.35-mix(0.10,1.25,pc.y))*1.8)*(0.55+0.55*S01(along+0.6));
  float dD=abs(ch.x-0.20+wp.x*0.22+0.09*gn2(pl*1.9)); float wD=0.085*S01((e*0.9-0.25+0.9*gn2(pl*0.9+77.0))*1.6)*SS(0.35,0.8,buried);
  float cA=slit(dA,wA),cB=slit(dB,wB),cC=slit(dC,wC),cD=slit(dD,wD); float crk=max(max(cA,cB),max(cC,cD))*crust*thick; float lip=max(max(lipOf(dA,wA)*step(0.01,wA),lipOf(dB,wB)*step(0.01,wB)),max(lipOf(dC,wC)*step(0.01,wC),lipOf(dD,wD)*step(0.01,wD)))*crust*thick; float wmax=max(max(wA*cA,wB*cB),max(wC*cC,wD*cD));
  float plate=S01(min(min(dA,dB),dC)/0.55); hd+=crust*thick*(0.055*sqrt(plate)*S01(e*1.2)+0.020*lip); float stepE=(gn2(pf*6.5+wp*3.0)*0.5+0.5)*0.35; hd-=crk*min(0.30,H*0.36)*(0.45+0.55*S01(wmax*11.0))*(1.0-stepE*(1.0-crk)); 
  // ------------------------------------------------ it sighs, and the skin wrinkles
  float fall=max(0.0,s.z-g); float ring=fr*0.55+d2e*0.45+gn2(w*2.2+5.0)*0.06; float env=SS(0.18,0.55,d2e)*(1.0-SS(1.1+uBang*1.3,2.0+uBang*1.6,d2e)); float wv=sin(ring*mix(9.8,7.6,S01(uBang))); wv=sign(wv)*pow(abs(wv),0.8); float brk=S01(0.40+0.9*gn2(w*0.75+13.0)+0.35*uBang); hd+=wv*env*brk*min(0.13,(fall*0.13+uBang*0.050)*everHot)*thick; hd-=SS(0.9,2.6,d2e)*fall*0.05*everHot;
  // ------------------------------------------------ pores and damp-sand grain. A smooth cookie is a fake cookie.
  float fine=S01((0.040-uSkin2.w)/0.030); vec2 p1=dots2(pf*3.1+3.0,0.20*set,0.06,0.17),p2=dots2(pf*8.2+11.0,0.62*set*fine,0.09,0.27); float pit=p1.x*0.045+p2.x*0.022; hd-=pit*thick*(1.0-crk);
  vec4 n0=N3(vec3(pf*0.52,0.21)),n1=N3(vec3(pf*1.55,0.53)),n2=N3(vec3(pf*3.3,0.83)); float crm=mix(0.45,1.15,SS(-0.28,0.34,fbm2(pf*0.62+120.0,3)))*mix(1.0,1.35,S01(crk*2.0)); float grain=((n0.g-0.5)*0.030+(n1.r-0.5)*0.030+(n1.g-0.5)*0.026*fine+(n2.r-0.5)*0.018*fine)*crm; hd+=everHot*grain*(0.12+0.88*set)*SS(0.04,0.25,H)*(1.0-0.4*crk);
  float mic=SS(0.10,0.0,N3(vec3((pf+wp*0.1)*1.35,0.42)).a)*set*S01(e*0.9-0.1); hd-=mic*0.012*thick; // sugar skin, broken into tiny plates
  // ------------------------------------------------ chocolate
  float cmask=SS(0.020,-0.020,sdc)*vis; float men=exp(-pow((sdc-0.05)/0.060,2.0))*vis; hd+=men*mix(0.015,0.060,everHot)*SS(0.1,0.4,H); float inC=S01(-sdc/0.34);
  float solidTop=zt-0.10*SS(-0.10,0.02,sdc)+(N3(vec3(w*0.8,ch.w)).r-0.5)*0.05+gn2(w*4.0+ch.w*30.0)*0.018; hs+=everHot*soft*SS(0.10,0.8,H)*0.8; float pool=hs+mix(0.055+0.05*SS(0.4,1.4,slp),-0.060,set)+0.155*sqrt(inC+0.0004)+gn2(w*1.3+ch.w*20.0)*0.06*inC; pool=mix(pool,max(zt,hs-0.05),0.30*(1.0-0.4*mT)); float hair=SS(0.035,0.0,abs(gn2(w*1.7+ch.w*40.0)+0.35*gn2(w*4.0)))*uCool*mT*inC; pool-=hair*0.012;
  float hh=mix(hd,mix(solidTop,pool,mT),cmask); hh=max(hh,0.006);
  // ------------------------------------------------ colour
  float relief=hd-H; float bn=c.x*(0.82+0.50*(fbm2(pf*1.1+50.0,3)+0.15))*(1.0+0.35*gn2(pf*3.4+60.0)); float ex=S01(c.x*4.0); bn+=ex*(relief*0.85+0.045*lip+0.05*SS(0.45,0.05,d2e)); bn+=0.15*tan1*set; bn=max(0.0,bn);
  float floorB=min(bn,c.x*0.22+0.012); vec3 lab=doughLab(mix(bn,floorB,S01(crk*1.3)),uSkin.x); lab.x+=S01(crk*1.3)*2.0;
  lab.x+=raw*(gn2(pm*2.2)*2.6+(N3(vec3(pm*1.7,0.1)).g-0.5)*9.0-4.5); lab.y+=raw*2.0; lab.z+=raw*1.5; float peak=ex*(1.0-crk);
  lab.x+=set*((n1.r-0.5)*13.0+(n0.g-0.5)*9.0+(n2.r-0.5)*9.0*fine)*(1.0-0.5*crk); lab.y-=set*(n1.r-0.5)*2.5; lab.x-=S01(pit*22.0)*6.0*set; lab.y+=S01(pit*22.0)*1.6*set;
  lab.xyz-=wet*vec3(7.0,-1.0,-3.5)+heart*vec3(-2.0,1.0,-3.0); // wet is darker and yellower
  float speck=dots2(pf*4.1+70.0,0.10+0.16*S01(uSkin.x),0.07,0.20).x*(0.35+0.65*everHot); lab=mix(lab,vec3(38.0,16.0,26.0),speck*S01(uSkin.x*1.1)*0.75); // browned milk solids
  float dst=dots2(pm*5.1+33.0,0.55*uSkin2.z,0.08,0.26).x; lab=mix(lab,vec3(26.0,11.0,13.0),dst*0.85*(1.0-cmask));
  float fl=SS(0.30,0.62,fbm2(pm*vec2(1.1,2.3)+wp+80.0,4)+0.34*uSkin2.x)*uSkin2.x; lab=mix(lab,vec3(88.0,0.8,9.0),fl*(0.80*raw+0.45*everHot*(1.0-S01(bn*2.0)))); // flour that never got folded in
  float smear=exp(-max(sdc,0.0)*13.0)*vis*mT*0.60; lab=mix(lab,vec3(31.0,13.0,18.0),smear*(1.0-cmask));
  vec3 alb=lab2lin(lab); float rough=mix(0.62,0.30,wet); float sheen=uSkin.y*S01(fbm2(pf*0.7+90.0,3)*1.2+0.55)*(1.0-crk); rough=mix(rough,mix(0.80,0.47,sheen),set); rough=mix(rough,mix(0.42,0.85,uCool),crk*0.9); rough=mix(rough,0.34,heart*0.75); rough+=S01(pit*16.0)*0.15*set*(1.0-0.6*heart);
  vec3 cAlb=mix(vec3(0.066,0.030,0.0170),vec3(0.042,0.0170,0.0092),mT)*(0.86+0.40*N3(vec3(w*0.7,0.4)).r); float hot=SS(31.0,40.0,Ts); float cR=mix(0.42,mix(0.33,0.12,hot),mT)+(N3(vec3(w*1.9,0.6)).g-0.5)*0.08*(1.0-0.6*hot)+(N3(vec3(w*0.4,0.1)).r-0.5)*0.14*(1.0-hot); float crumb=dots2(w*6.0+5.0,0.07*mT,0.12,0.42).x; hh+=crumb*0.05*cmask; cAlb=mix(cAlb,alb,S01(crumb*4.0)); cR=mix(cR,0.8,S01(crumb*4.0));
  alb=mix(alb,cAlb,cmask); rough=mix(rough,cR,cmask); oH=vec4(hh,0,0,1); oC=vec4(max(alb,vec3(0.002)),clamp(rough,0.05,1.0));
  float sss=mix(0.50,0.42,set); sss=mix(sss,0.62,crk); sss*=1.0-0.80*S01(bn*0.75); sss=mix(sss,0.03,cmask);
  rough-=raw*uDamp*0.14*(1.0-cmask); float coat=max(wet,raw*uDamp*SS(0.35,0.75,N3(vec3(pm*0.30,0.6)).r+0.6*relief))*(1.0-cmask); coat=max(coat,heart*0.62*(1.0-cmask)); coat=max(coat,crk*0.55*(1.0-uCool)); coat=max(coat,S01(0.22*set*SS(0.8,0.0,d2e)*(1.0-0.7*uCool))*(1.0-cmask)); oP=vec4(sss,coat,cmask,everHot); }`;

const NRM_FS = `
#include <hash>
uniform sampler2D uH; uniform vec2 uTexel; uniform vec2 uCm; out vec4 o; // slopes, ao, cavity
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); ivec2 mx=textureSize(uH,0)-1;
  #define H(x,y) texelFetch(uH,clamp(c+ivec2(x,y),ivec2(0),mx),0).r
  float h=H(0,0); float gx=(H(1,0)-H(-1,0))*0.5+(H(1,1)-H(-1,1)+H(1,-1)-H(-1,-1))*0.25, gz=(H(0,1)-H(0,-1))*0.5+(H(1,1)-H(1,-1)+H(-1,1)-H(-1,-1))*0.25; vec2 s=vec2(gx/(2.0*uCm.x),gz/(2.0*uCm.y));
  float occ=0.0,cav=0.0; float a0=h21(c)*6.283; const int D=8; for(int i=0;i<D;i++){ float a=a0+float(i)*0.7853982; vec2 d=vec2(cos(a),sin(a)); float hz=0.0; for(int j=1;j<=5;j++){ float r=0.028*exp2(float(j)*0.95)*(0.75+0.5*h21(c+ivec2(i*7,j*13))); float q=textureLod(uH,uv+d*r/uCm*uTexel,0.0).r-h; hz=max(hz,q/length(vec2(r,q))*(1.0-r/1.3)); if(j<=2) cav+=q; } occ+=hz; }
  o=vec4(clamp(s,-12.0,12.0),clamp(1.0-occ/float(D)*1.05,0.05,1.0),cav); }`;

/** The set of maps that describe one visible patch of food. */
export class SkinMaps {
  constructor(w, h, opts = {}) {
    this.w = w; this.h = h; const hf = caps.float32 && caps.linear32 ? 'r32f' : 'r16f'; const lv = opts.levels || 6;
    this.H = tex2D(w, h, hf); this.C = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: lv }); this.P = tex2D(w, h, 'rgba8', { filter: 'mip', levels: lv }); this.N = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: lv + 1 });
    this.f = fbo({ color: [this.H, this.C, this.P] }); this.fn = fbo({ color: [this.N] }); this.region = [0, 0, 1, 1];
    if (opts.chunks) { this.K = tex2D(w, h, 'rgba16f'); this.fk = fbo({ color: [this.K] }); } // its own, sharper map of the chocolate
  }
  finish(cmW, cmH) { pass(DoughSkin.pn(), this.fn, { uH: this.H, uTexel: [1 / this.w, 1 / this.h], uCm: [cmW / this.w, cmH / this.h] }); genMips(this.N); genMips(this.C); genMips(this.P); }
  free() { [this.H, this.C, this.P, this.N, this.K].forEach(t => t && freeTex(t)); freeFbo(this.f); freeFbo(this.fn); if (this.fk) freeFbo(this.fk); }
}

export class DoughSkin {
  static pn() { return DoughSkin._pn || (DoughSkin._pn = fullProgram('skin/normal', NRM_FS)); }
  constructor(sim) {
    this.sim = sim; this.p = fullProgram('skin/dough', SKIN); this.ps = fullProgram('skin/seed', SEED_FS); this.pj = fullProgram('skin/jump', JUMP_FS); this.pd = fullProgram('skin/dist', DIST_FS); DoughSkin.pn();
    const w = this.dw = sim.simW, h = this.dh = sim.simH; this.s = [0, 1].map(() => tex2D(w, h, 'rg16f', { filter: 'nearest' })); this.sf = this.s.map(t => fbo({ color: [t] })); this.dist = tex2D(w, h, 'r16f'); this.df = fbo({ color: [this.dist] });
    this.look = { tint: 0.5, gloss: 0.7, crag: 1, seed: 0.0, under: 0, over: 0, dust: 0.1 }; this.bang = 0; this.cool = 0;
  }
  updateDistance() {
    const sim = this.sim, w = this.dw, h = this.dh; pass(this.ps, this.sf[0], { uS: sim.S }); let k = 0; for (let st = 64; st >= 1; st >>= 1) { pass(this.pj, this.sf[1 - k], { uS: this.s[k], uStep: [st / w, st / h], uAsp: [TRAY_W, TRAY_D] }); k = 1 - k; } pass(this.pd, this.df, { uS: this.s[k], uAsp: [TRAY_W, TRAY_D] });
  }
  /** region: [cx, cz, w, d] in tray cm */
  paint(maps, region = [0, 0, TRAY_W, TRAY_D]) {
    const s = this.sim, k = this.look; let ck = s.chunkMap, cr = [0, 0, TRAY_W, TRAY_D]; if (maps.K) { s.drawChunks(region, maps.fk); ck = maps.K; cr = region; }
    pass(this.p, maps.f, { uS: s.S, uB: s.B, uC: s.C, uE: s.E, uM: s.M, uChunk: ck, uChunkR: cr, uDist: this.dist, uSize: [TRAY_W, TRAY_D], uSimPx: [1 / s.simW, 1 / s.simH], uRegion: region, uBang: this.bang, uCool: this.cool, uDamp: k.damp || 0, uSkin: [k.tint, k.gloss, k.crag, k.seed], uSkin2: [k.under, k.over, k.dust, region[2] / maps.w], uLump: s.lumpTab });
    maps.region = region; maps.finish(region[2], region[3]);
  }
}
