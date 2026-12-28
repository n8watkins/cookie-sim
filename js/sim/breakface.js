// breakface.js: the inside of a cookie, painted from the simulation. Give it a tray simulation and it works out where the cookie
// comes apart (a wandering path that goes through some pieces of chocolate and round others) and paints what is seen there: once for
// each half, and once along the bite. One atlas, three rows: right face, left face, bite.
//
// Which numbers come from where:
//   bottom crust    colour C.y (brown underneath), thickness from the dryness B.w
//   top skin        colour C.x, height from the painted skin, so its cracks run into the break
//   crumb           pores from set B.z, colour from the butter (look.tint), browner and more open where B.w is dry
//   wet heart       where B.w is still low (or B.z has not set at all): its width is the second the door was opened
//   chocolate       the real shards out of the simulation's chunk table, cut in three dimensions
//   flour, dust     look.under, look.dust; a tight crumb with long tunnels is look.over
import { gl, caps, tex2D, fbo, fullProgram, genMips, bindFbo, readPixels, Program, emptyVAO } from '../core/gl.js';
import { TRAY_W, TRAY_D } from './tray.js';
import { clamp } from '../core/mathx.js';

export const THRU = 6;   // most pieces of chocolate the path is drawn through
const ROWS = 3;

// where a point of the cut lies in the cookie. Rows 0 and 1 follow the path, row 2 the arc of the bite.
const CUT = `
uniform vec4 uCen;   // middle of the cookie on its tray, cos and sin of the way it is held
uniform vec4 uFace;  // half length of the cut in cm, lowest y, highest y, side (+1 right, -1 left)
uniform vec4 uArc;   // bite: centre x z, radius, 4 + the way it faces (0: this row is not the bite)
uniform sampler2D uPath;
vec2 toTray(vec2 l){ return uCen.xy+vec2(uCen.z*l.x+uCen.w*l.y,-uCen.w*l.x+uCen.z*l.y); }
vec2 toHand(vec2 p){ p-=uCen.xy; return vec2(uCen.z*p.x-uCen.w*p.y,uCen.w*p.x+uCen.z*p.y); }
float yAt(vec2 uv){ return mix(uFace.y,uFace.z,uv.y); }
vec2 cutAt(vec2 uv){ float s=(uv.x*2.0-1.0)*uFace.x; if(uArc.w>0.5){ float a=s/uArc.z+uArc.w-4.0; return uArc.xy+vec2(cos(a)*uFace.w,sin(a))*uArc.z; } return vec2(textureLod(uPath,uv,0.0).r,s); }
`;

const PATH_FS = `
#include <noise>
uniform sampler2D uP; uniform vec4 uCen,uFace; uniform vec4 uThru[${THRU}]; uniform float uSeed; out vec4 o; // uThru: chunk, weight, reach in cm, how far off its middle
vec2 toHand(vec2 p){ p-=uCen.xy; return vec2(uCen.z*p.x-uCen.w*p.y,uCen.w*p.x+uCen.z*p.y); }
void main(){ float z=(uv.x*2.0-1.0)*uFace.x,y=mix(uFace.y,uFace.z,uv.y); float s=0.0,w=0.30,calm=0.0;
  for(int i=0;i<${THRU};i++){ vec4 t=uThru[i]; if(t.y<=0.0) continue; vec4 p=texelFetch(uP,ivec2(int(t.x+0.5),0),0); if(p.w<0.5) continue; vec2 l=toHand(p.xy); float d=(z-l.y)/t.z,k=t.y*exp(-d*d*1.4)*4.0; s+=(l.x+t.w)*k; w+=k; calm=max(calm,exp(-pow(d*t.z/(t.z-0.3)*1.45,4.0))*clamp(p.w-1.0,0.0,1.0)); } calm=1.0-0.85*calm; // melted chocolate parts in one smooth sheet
  float b=s/w+0.30*gn2(vec2(z*0.55+uSeed,3.0))+calm*(0.10*gn2(vec2(z*1.7+uSeed,9.0))+0.10*gn2(vec2(z*0.9+uSeed,y*1.1+4.0))+0.045*gn2(vec2(z*2.9-uSeed,y*3.1))); o=vec4(b,0,0,1); }`;

// chocolate cut by the break: one quad per piece, nearest piece wins. d: distance to the piece in three dimensions,
// off: how far this piece reaches across the cut (it came out whole on one side and left its hole in the other), melted, which one
const CHIP_VS = `
${CUT}
uniform sampler2D uP,uT,uS; uniform vec2 uSize; uniform int uFirst; uniform sampler2D uXf; uniform float uRaw; flat out vec4 vA,vB,vX,vQ; flat out int vId; out vec2 uv;
void main(){ int id=uFirst+gl_InstanceID; vId=id; vec4 p=texelFetch(uP,ivec2(id,0),0),t=texelFetch(uT,ivec2(0,id),0),s=texelFetch(uT,ivec2(1,id),0); vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
  vec4 sh=textureLod(uS,p.xy/uSize+0.5,0.0); float H=sh.x*sh.y; float top=max(min(t.x*H+s.y*0.5,H+s.y*0.42),s.y*0.75); vec2 l=toHand(p.xy); vA=vec4(l,top-s.y*0.5,s.y); vB=vec4(s.x,p.z,p.w-1.0,t.y);
  // a piece that is still solid stands where its shard stands (world/food.js), however it leans
  vX=vec4(0); vQ=vec4(0,0,0,1); vec2 r=vec2(s.x+0.45,s.y*0.5+0.40); if(uRaw>0.5){ vX=texelFetch(uXf,ivec2(0,gl_InstanceID),0); if(vX.w>0.0){ vQ=texelFetch(uXf,ivec2(1,gl_InstanceID),0); l=vec2(uCen.z*vX.x-uCen.w*vX.z,uCen.w*vX.x+uCen.z*vX.z); vA=vec4(l,vX.y,s.y); r=vec2(length(vec2(s.x,s.y*0.5))+0.42); } } vec2 a=(vec2(l.y,vA.z)-r-vec2(-uFace.x,uFace.y))/vec2(2.0*uFace.x,uFace.z-uFace.y),b=(vec2(l.y,vA.z)+r-vec2(-uFace.x,uFace.y))/vec2(2.0*uFace.x,uFace.z-uFace.y); if(uArc.w>0.5){ a=vec2(0); b=vec2(1); } else { a=clamp(a,0.0,1.0); b=clamp(b,0.0,1.0); }
  uv=mix(a,b,c); gl_Position=p.w<0.5||s.x<=0.0?vec4(9,9,9,1):vec4(uv*2.0-1.0,0.0,1.0); }`;
const CHIP_FS = `
${CUT}
uniform sampler2D uT; uniform float uLoose; flat in vec4 vA,vB,vX,vQ; flat in int vId; in vec2 uv; out vec4 o;
void main(){ vec2 q=cutAt(uv); float y=yAt(uv); vec2 h=q-vA.xy; vec2 dir=uArc.w>0.5?normalize(uArc.xy-q):vec2(1,0);
  float a=vB.y,c=cos(a),s=sin(a); vec2 pt=vec2(uCen.z*h.x+uCen.w*h.y,-uCen.w*h.x+uCen.z*h.y),dt=vec2(uCen.z*dir.x+uCen.w*dir.y,-uCen.w*dir.x+uCen.z*dir.y); vec2 p=vec2(c*pt.x+s*pt.y,-s*pt.x+c*pt.y),e=vec2(c*dt.x+s*dt.y,-s*dt.x+c*dt.y); float ly=y-vA.z; bool raw=vX.w>0.0; if(raw){ vec3 g=vec3(pt.x,ly,pt.y)/vX.w; g+=2.0*cross(-vQ.xyz,cross(-vQ.xyz,g)+vQ.w*g); p=g.xz; ly=g.y; }
  float d=-9.0,t1=9.0,t0=-9.0; for(int k=0;k<3;k++){ vec4 g=texelFetch(uT,ivec2(2+k,vId),0); for(int j=0;j<2;j++){ vec2 pl=j==0?g.xy:g.zw,n=vec2(cos(pl.x),sin(pl.x)); float v=dot(p,n)-pl.y,m=dot(e,n); d=max(d,v); if(m>1e-3) t1=min(t1,-v/m); else if(m<-1e-3) t0=max(t0,-v/m); } }
  float melt=clamp(vB.z,0.0,1.0),r=mix(0.05,vA.w*0.42,melt); float dy=abs(ly)-vA.w*0.5*mix(1.0,0.92,melt); vec2 w=vec2(d,dy)+r; float D=length(max(w,0.0))+min(max(w.x,w.y),0.0)-r;
  // a piece the crack only just touches comes out whole; one it hits square snaps
  float right=t1+t0>0.0?1.0:-1.0; float mid=abs(t1+t0)*0.5,half_=max((t1-t0)*0.5,1e-3); float whole=smoothstep(0.30,0.62,mid/half_)*uLoose*step(uArc.w,0.5)*(raw?0.0:1.0); float off=clamp((right>0.0?-t0:-t1)*whole,-0.75,0.75);
  if(D>0.42) discard; o=vec4(D,off,melt,float(vId)+0.5); gl_FragDepth=clamp(D*0.5+0.5,0.0,1.0); }`;

const FACE_FS = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
${CUT}
uniform sampler2D uS,uB,uC,uM,uTopH,uDist,uChip; uniform vec2 uSize,uSimPx; uniform vec4 uRegion,uLumpN; uniform vec4 uSkin,uSkin2,uShell; // as in doughskin.js; uShell: z, y, 1 = there is a chip of eggshell here
uniform vec4 uHeat; // cooled 0..1, chocolate liquid 0..1, texel cm, 
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
#define S01(x) clamp(x,0.0,1.0)
#define SS(a,b,x) smoothstep(a,b,x)
vec4 bic(sampler2D t,vec2 u){ vec2 p=u/uSimPx-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)*uSimPx,b=(i+w3/g1+1.5)*uSimPx; return (textureLod(t,a,0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,b,0.0)*g1.x)*g1.y; }
void main(){
  vec2 l=cutAt(uv); float y=yAt(uv),s=(uv.x*2.0-1.0)*uFace.x,side=uFace.w+step(0.5,uArc.w)*3.0; vec2 p=toTray(l),u=p/uSize+0.5; float tx=uHeat.z;
  float H=max(textureLod(uTopH,(p-uRegion.xy)/uRegion.zw+0.5,0.0).r,0.02); vec4 b=bic(uB,u),c=bic(uC,u),sh=bic(uS,u),m=textureLod(uM,u,0.0); float d2e=max(bic(uDist,u).x,0.0);
  float T=b.x,st=S01(b.z),dry=S01(b.w),sk=S01(sh.w); float Hs=max(sh.x*sh.y,0.12),Hm=max(mix(H,Hs,0.6),0.1),v=S01(y/Hm); float everHot=max(max(SS(29.0,44.0,b.y),SS(0.02,0.25,sk)),SS(0.0,0.045,sh.z)),raw=1.0-everHot;
  vec2 along=normalize(vec2(uCen.w,uCen.z)); vec2 q=vec2(s-0.22*dot(m.zw,along),v*1.15*max(1.0,Hm/1.2))+vec2(uSkin.w*3.0+uLumpN.z,uLumpN.w); vec2 pr=q+vec2(side*7.3,0.0); // q: the same dough on both faces, in cm while it is a lump and squeezed with it once it lies lower. pr: torn differently on each
  float n0=N3(vec3(q*0.16,0.2)).r-0.5,n1=N3(vec3(q*0.42,0.6)).r-0.5;
  // ------------------------------------------------ how it is built, from the outside in
  float cooked=SS(0.25,0.85,st); float dv=(v-0.40)/0.60; float dryAt=dry+0.17*dv*dv*dv*dv+0.05*dv*dv+(n0*0.13+n1*0.05); float wet=max(1.0-SS(0.475,0.625,dryAt),1.0-cooked); float heart=wet*cooked; wet*=mix(0.75,1.0,cooked);
  float crisp=SS(0.62,0.95,dry)*cooked; float dT=H-y; float bn=max(c.x,0.0),bb=max(c.y,0.0);
  float crustB=(0.075+0.075*SS(0.40,0.85,dry)+0.030*S01(bb))*SS(0.02,0.14,bb)*(1.0+0.7*n1+0.5*n0),crustT=(0.032+0.040*S01(sk*dry*1.6)+0.03*crisp)*SS(0.15,0.6,sk)*(1.0+0.9*n1);
  // ------------------------------------------------ crumb: torn, shaggy, full of holes that are bigger near the top
  float over=uSkin2.y,A=cooked*(1.0-0.80*wet); float shade=0.0;
  vec4 w3=N3(vec3(pr*0.62,0.31)),w2=N3(vec3(pr*1.55,0.67)); float fine=N3(vec3(pr*3.4,0.13)).r-0.5; vec2 wob=(w3.rg-0.5)*0.20+(w2.rg-0.5)*0.07;
  float tear=fbm2(pr*vec2(1.0,1.25)+31.0,3); float clod=(0.62-w3.b)*0.115+(0.62-w2.b)*0.060; float h=-0.075+tear*0.16*(1.0-0.45*wet)+clod*(0.18+0.82*A)*(1.0-0.45*over)+fine*0.022*(0.4+A);
  float open=S01(0.55+1.5*fbm2(q*vec2(0.55,0.8)+60.0,2)+0.35*(v-0.45))*A*(1.0-0.75*over); vec2 qh=(q+wob)*vec2(1.0,1.30);
  float hole=SS(0.05,0.52,gn2(qh*2.3+5.0)+0.45*gn2(qh*4.9+9.0)-0.24+0.30*open)*open*SS(0.02,0.16,dT-crustT)*SS(0.0,0.10,y-crustB); // caves, one to three millimetres, flattened
  vec2 t1=dots2(qh*2.9+3.0,0.42*open+0.03,0.16,0.44),t2=dots2((q+wob*0.7)*vec2(6.6,8.4)+17.0,(0.30+0.40*open+0.25*over)*A,0.14,0.42),t3=dots2((q+wob*0.4)*vec2(14.0,17.0)+11.0,0.62*A,0.16,0.44);
  float inCr=SS(0.0,0.03,y-crustB)*SS(0.0,0.02,dT-crustT); float res=S01((0.012-tx)/0.006); float pit=max(hole*0.27,t1.x*0.17)*inCr+t2.x*0.055*inCr*(1.0-0.5*S01(hole*2.0))+t3.x*0.022*inCr*res; h-=pit; h+=((N3(vec3(pr*2.4,0.9)).r-0.5)*0.085+(N3(vec3(pr*5.6,0.4)).g-0.5)*0.034*res)*A*(1.0-hole*0.6); shade+=S01(hole*0.8+t1.x*0.6+t2.x*0.5+t3.x*0.35*inCr);
  float lt=1.0-abs(gn2(vec2(q.x*2.1+q.y*0.7,q.y*0.55)+90.0))*7.0; float worm=SS(0.45,1.0,lt)*SS(0.05,0.45,gn2(q*vec2(1.3,0.5)+44.0))*over*cooked*inCr*(1.0-wet*0.5); h-=worm*0.13; shade+=worm*0.7; // gluten holds long tunnels
  h+=wet*(0.035*gn2(pr*vec2(2.2,1.5)+3.0)+0.018*gn2(pr*5.0))+wet*(N3(vec3(pr*1.9,0.8)).g-0.5)*0.022*(1.0-0.5*heart);
  // ------------------------------------------------ colour. five different things: rim, crumb, heart, crust, chocolate
  float tint=uSkin.x; vec3 lab=vec3(79.0-tint*13.0,3.2+tint*5.8,20.5+tint*7.5); lab=mix(vec3(74.0-tint*12.0,4.5+tint*5.0,21.0+tint*5.5),lab,cooked);
  float nearTop=exp(-max(dT-crustT,0.0)/0.10),nearBot=exp(-max(y-crustB,0.0)/0.11); float bIn=0.35*bn*nearTop+0.38*bb*nearBot+0.10*crisp+0.26*SS(0.72,1.0,dry)*cooked+0.75*max(0.0,0.5*(bn+bb)-0.42)+0.30*max(0.0,bb-0.55)*SS(0.6,0.0,d2e);
  vec3 baked=doughLab(bIn,tint); lab=mix(lab,vec3(min(baked.x,lab.x),baked.yz),S01(bIn*4.0)*cooked);
  lab.x+=(clod*70.0+fine*12.0)*A-S01(shade)*(7.0+3.0*open)*A; lab.y+=S01(shade)*2.0*A; lab.z+=S01(shade)*3.0*A;
  lab=mix(lab,vec3(lab.x-17.0,lab.y+5.0,lab.z+6.5),heart); lab.x+=(N3(vec3(q*0.9,0.4)).g-0.5)*6.0*wet;
  lab.x+=raw*((N3(vec3(q*1.7,0.1)).g-0.5)*8.0-2.0); float sugar=dots2(pr*9.0+4.0,0.35*(raw+(1.0-cooked)*0.6),0.16,0.36).x; lab.x+=sugar*7.0; h+=sugar*0.018;
  float speck=max(dots2(q*5.2+70.0,0.05+0.55*S01(tint),0.07,0.26).x,dots2(q*11.0+7.0,0.06+0.62*S01(tint),0.10,0.30).x*0.8)*S01(tint*1.5); lab=mix(lab,vec3(33.0,17.0,25.0),speck*0.82); // browned milk
  float dst=max(dots2(q*4.4+33.0,1.5*uSkin2.z,0.06,0.25).x,dots2(q*9.3+13.0,1.7*uSkin2.z,0.10,0.33).x); lab=mix(lab,vec3(24.0,10.0,12.0),S01(dst*1.6)*0.88);
  float un=uSkin2.x; vec2 fq=q*vec2(0.75,2.1)+wob*1.5+vec2(0.0,0.7*gn2(q*0.8)); float vein=1.0-abs(gn2(fq*1.5+80.0)+0.35*gn2(fq*3.7))*mix(9.0,3.6,un); float pocket=SS(0.60-0.38*un,0.74-0.30*un,gn2(fq*0.95+20.0)*0.9+0.28*gn2(fq*2.7)); float fl=S01(max(S01(vein)*SS(-0.10,0.25,gn2(q*0.9+12.0)+0.35*un-0.12),pocket))*SS(0.04,0.35,un)*(1.0-0.5*S01(bIn*1.5)); lab=mix(lab,vec3(89.0,0.8,8.5),fl*0.86); wet*=1.0-fl*0.9; h+=fl*(0.02+0.05*(N3(vec3(q*2.2,0.7)).r-0.5)); // flour that never met the butter
  float rough=mix(0.90,0.46,wet); float coat=heart*0.34;
  float kB=SS(0.012,-0.014,y-crustB); vec3 cb=doughLab(bb*1.45+0.24+0.22*S01(1.0-y/max(crustB,0.01))*S01(bb*3.0),tint); cb.x+=(w2.g-0.5)*7.0; lab=mix(lab,cb,kB*cooked); h=mix(h,-0.045+tear*0.10+(w2.r-0.5)*0.05+fine*0.012,kB*0.80*cooked); rough=mix(rough,0.58,kB); coat*=1.0-kB; // bottom crust, a line you can point at
  float kT=SS(0.010,-0.010,dT-crustT)*S01(sk*1.6); vec3 ct=doughLab(bn*1.15+0.20*S01(dry*1.4),tint); lab=mix(lab,ct,kT*cooked); h=mix(h,-0.030+tear*0.09+(w2.r-0.5)*0.05,kT*0.75*cooked); rough=mix(rough,0.62,kT); coat*=1.0-kT;
  // ------------------------------------------------ chocolate
  vec4 ch=textureLod(uChip,uv,0.0); { float dp=pow(SS(-0.05,0.50,gn2(vec2(s*0.95+uLumpN.z*0.3+side*5.0,2.0))),2.0)*0.40*uHeat.y; vec4 c2=textureLod(uChip,uv+vec2(0.0,dp/(uFace.z-uFace.y)),0.0); if(c2.a>0.0&&abs(c2.g)<0.05&&dp>0.0){ float a=c2.r+dp*0.10,b=ch.a>0.0?ch.r:9.0; float k=S01(0.5+0.5*(b-a)/0.07); if(ch.a<=0.0) ch=vec4(a,c2.gba); else ch.r=mix(b,a,k)-0.07*k*(1.0-k)*SS(0.0,0.10,dp); } } // what is liquid runs down a little way
  float has=step(0.0005,ch.a),mt=ch.b,liq=uHeat.y*mt; float sd=has>0.5?ch.r+(gn2(q*3.3+2.0)*0.035+gn2(q*8.0)*0.014)*mt*(1.0-0.5*liq):1.0; float ink=SS(0.014,-0.014,sd-0.030*liq),deep=S01(-sd/0.24),dome=1.0-exp(min(sd,0.0)/0.085);
  float off=ch.g*ink*-uFace.w; // proud on the half it stayed in, a hole in the other
  float smear=exp(-max(sd,0.0)*mix(16.0,9.0,liq))*mt*has*(1.0-ink); lab=mix(lab,vec3(30.0,13.0,17.0),max(smear*(0.30+0.45*liq),0.92*exp(-pow(max(sd-0.02,0.0)/0.055,2.0))*mt*has*(1.0-ink))); lab=mix(lab,vec3(lab.x-7.0,lab.y,lab.z*0.72),exp(-max(sd,0.0)*7.0)*has*(1.0-ink)*0.75*everHot);
  float streak=SS(0.10,0.34,gn2(pr*vec2(2.0,3.4)+wob*3.0+71.0)+0.55*exp(-max(sd,0.0)*3.2)-0.36)*liq*has*(1.0-ink); lab=mix(lab,vec3(28.0,14.0,18.0),streak*0.8); rough=mix(rough,0.30,max(streak,smear*liq)); coat=max(coat,streak*0.6);
  vec3 alb=lab2lin(lab);
  vec4 f0=N3(vec3(pr*0.9,0.45)),f1=N3(vec3(pr*2.6,0.25)); float snap=(f0.r-0.5)*0.085+(0.5-f0.b)*0.05+(f1.r-0.5)*0.030+(N3(vec3(pr*5.0,0.5)).r-0.5)*0.014; float solidH=-0.030+snap+0.012*SS(0.05,0.0,-sd); float low=S01(0.5-(y-(crustB+0.3*Hs))*0.9);
  float bulge=(0.015+0.165*dome)*(0.70+0.45*low)+gn2(pr*1.8+6.0)*0.020*deep; float hc=mix(solidH,bulge,liq); vec3 cs=mix(vec3(0.066,0.030,0.0175),vec3(0.115,0.066,0.044),SS(0.50,0.78,f1.r+0.4*(f0.g-0.5))*0.45); cs*=0.80+0.5*f0.r; vec3 cAlb=mix(cs,vec3(0.036,0.0140,0.0075),liq); float cR=mix(0.52+0.22*(f1.g-0.5),0.13,liq);
  float hole2=SS(0.0,0.25,abs(off))*step(0.0,-off); // the socket a piece came out of is bare crumb, stained brown
  float wh=ink*(1.0-hole2); h=mix(h,hc,wh)+off*(off>0.0?1.0:0.92); alb=mix(alb,cAlb,wh); alb=mix(alb,alb*vec3(0.60,0.48,0.42),ink*hole2*0.8*everHot); rough=mix(rough,cR,wh); h-=exp(-pow(sd/0.022,2.0))*0.030*has*(1.0-liq);  coat*=1.0-wh;
  // ------------------------------------------------ a chip of shell, in the one cookie that got it
  if(uShell.z>0.5){ vec2 e=vec2(s,y)-uShell.xy; e=mat2(0.85,0.52,-0.52,0.85)*e; float bow=e.y-e.x*e.x*0.55; float sdS=max(abs(bow)-0.019,abs(e.x)-0.30-0.05*gn2(e*9.0)); float kS=SS(0.006,-0.006,sdS); alb=mix(alb,mix(vec3(0.60,0.36,0.22),vec3(0.86,0.80,0.70),SS(-0.004,0.006,bow)),kS); h=mix(h,0.11,kS); rough=mix(rough,0.42,kS); coat*=1.0-kS; wh=max(wh,kS); }
  oH=vec4(clamp(h,-0.95,0.75),0,0,1); oC=vec4(max(alb,vec3(0.002)),clamp(rough,0.06,1.0));
  float sss=mix(0.55,0.85,wet)*(1.0-0.75*S01(bIn*0.9))*(1.0-0.7*max(kB,kT)*cooked); oP=vec4(mix(sss,0.03,wh),coat,wh,everHot); }`;

// slopes, occlusion and hollows of one row, without looking into the next one
const FNRM_FS = `
#include <hash>
uniform sampler2D uH; uniform vec4 uRow; uniform vec2 uCm; out vec4 o; // uRow: first texel and size of this row
float at(ivec2 c){ return texelFetch(uH,clamp(c,ivec2(uRow.xy),ivec2(uRow.xy+uRow.zw)-1),0).r; }
float lin(vec2 p){ p=clamp(p,uRow.xy+0.5,uRow.xy+uRow.zw-0.5); return textureLod(uH,p/vec2(textureSize(uH,0)),0.0).r; }
void main(){ ivec2 c=ivec2(gl_FragCoord.xy);
  #define H(x,y) at(c+ivec2(x,y))
  float h=H(0,0); float gx=(H(1,0)-H(-1,0))*0.5+(H(1,1)-H(-1,1)+H(1,-1)-H(-1,-1))*0.25,gy=(H(0,1)-H(0,-1))*0.5+(H(1,1)-H(1,-1)+H(-1,1)-H(-1,-1))*0.25; vec2 s=vec2(gx/(2.0*uCm.x),gy/(2.0*uCm.y));
  float occ=0.0,cav=0.0; float a0=h21(c)*6.283; for(int i=0;i<8;i++){ float a=a0+float(i)*0.7853982; vec2 d=vec2(cos(a),sin(a)); float hz=0.0; for(int j=1;j<=5;j++){ float r=0.013*exp2(float(j)*0.92)*(0.75+0.5*h21(c+ivec2(i*7,j*13))); float q=lin(gl_FragCoord.xy+d*r/uCm)-h; hz=max(hz,q/length(vec2(r,q))*(1.0-r/0.6)); if(j<=2) cav+=q; } occ+=hz; }
  o=vec4(clamp(s,-9.0,9.0),clamp(1.0-occ/8.0*1.55,0.04,1.0),cav); }`;

export class BreakFace {
  /** q: 0, 1, 2 */
  constructor(q = 1) {
    this.w = [1280, 1536, 2048][q]; this.rh = [256, 352, 448][q]; this.h = this.rh * ROWS; const w = this.w, h = this.h, lv = 5;
    this.H = tex2D(w, h, caps.float32 && caps.linear32 ? 'r32f' : 'r16f'); this.C = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: lv }); this.P = tex2D(w, h, 'rgba8', { filter: 'mip', levels: lv }); this.N = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: lv });
    this.f = fbo({ color: [this.H, this.C, this.P] }); this.fn = fbo({ color: [this.N] }); const hw = w >> 1, hh = this.rh >> 1; this.chip = tex2D(hw, hh, 'rgba16f'); this.fc = fbo({ color: [this.chip], depth: tex2D(hw, hh, 'depth24', { filter: 'nearest' }) }); this.path = tex2D(512, 32, 'r16f'); this.fp = fbo({ color: [this.path] });
    this.small = tex2D(160, 64, 'rgba32f', { filter: 'nearest' }); this.fs = fbo({ color: [this.small], depth: tex2D(160, 64, 'depth24', { filter: 'nearest' }) }); this.pathOut = tex2D(512, 32, 'rgba32f', { filter: 'nearest' }); this.fpo = fbo({ color: [this.pathOut] });
    this.p = { path: fullProgram('break/path', PATH_FS), chip: new Program('break/chip', CHIP_VS, CHIP_FS), face: fullProgram('break/face', FACE_FS), nrm: fullProgram('break/normal', FNRM_FS) }; this.thru = new Float32Array(THRU * 4);
  }
  _row(prog, f, r, U) { bindFbo(f); gl.viewport(0, r * this.rh, this.w, this.rh); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); prog.use().set(U); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  _whole(prog, f, U) { bindFbo(f); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); prog.use().set(U); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  _chips(f, sim, o, U) { bindFbo(f); gl.clearBufferfv(gl.COLOR, 0, [0.42, 0, 0, 0]); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); if (!o.count) return; gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); this.p.chip.use().set({ ...U, uP: sim.cp.read[0], uT: sim.chunkTab, uS: sim.S, uSize: [TRAY_W, TRAY_D], uFirst: o.first, uLoose: o.loose, uRaw: o.xf ? 1 : 0, uXf: o.xf || sim.cp.read[0] }); gl.bindVertexArray(emptyVAO()); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, o.count); gl.disable(gl.DEPTH_TEST); }
  /**
   * o: {sim, skin, maps (the painted outside), cen: [x, z, cos, sin], half (cm), y0, y1, seed, thru: [[chunk, weight, reach, off], ...], first, count (this cookie's
   * chunks in the simulation), xf (the transforms of the shards that are still solid, or null), loose 0..1 (do whole pieces come out), liquid 0..1, cool 0..1, lumpN, shell: [z, y, on], arc: [x, z, r, side, way it faces] or null}
   */
  paint(o) {
    const { sim, skin, maps } = o, k = skin.look; this.thru.fill(0); o.thru.slice(0, THRU).forEach((t, i) => this.thru.set(t, i * 4)); const F = s => [o.half, o.y0, o.y1, s];
    const P = { uP: sim.cp.read[0], uCen: o.cen, uFace: F(1), uThru: this.thru, uSeed: o.seed }; this._whole(this.p.path, this.fp, P); this.last = { o, P };
    const texel = 2 * o.half / this.w, U = { uS: sim.S, uB: sim.B, uC: sim.C, uM: sim.M, uTopH: maps.H, uDist: skin.dist, uChip: this.chip, uPath: this.path, uCen: o.cen, uSize: [TRAY_W, TRAY_D], uSimPx: [1 / sim.simW, 1 / sim.simH], uRegion: maps.region, uLumpN: o.lumpN, uSkin: [k.tint, k.gloss, k.crag, k.seed], uSkin2: [k.under, k.over, k.dust, 0], uHeat: [o.cool, o.liquid, texel, 0] };
    const none = [0, 0, 1, 0], arcLen = this.arcLen = o.arc ? o.arc[2] * 1.75 : 1; this._chips(this.fc, sim, o, { uPath: this.path, uCen: o.cen, uFace: F(1), uArc: none });
    for (let r = 0; r < 2; r++) this._row(this.p.face, this.f, r, { ...U, uFace: F(r ? -1 : 1), uArc: none, uShell: o.shell });
    if (o.arc) { const face = [arcLen, o.y0, o.y1, o.arc[3]], arc = [o.arc[0], o.arc[1], o.arc[2], 4 + o.arc[4]]; this._chips(this.fc, sim, o, { uPath: this.path, uCen: o.cen, uFace: face, uArc: arc }); this._row(this.p.face, this.f, 2, { ...U, uFace: face, uArc: arc, uShell: [0, 0, 0, 0] }); }
    const cy = (o.y1 - o.y0) / this.rh; for (let r = 0; r < (o.arc ? 3 : 2); r++) this._row(this.p.nrm, this.fn, r, { uH: this.H, uRow: [0, r * this.rh, this.w, this.rh], uCm: [2 * (r === 2 ? arcLen : o.half) / this.w, cy] });
    genMips(this.N); genMips(this.C); genMips(this.P);
  }
  /** Bring the path and the cut pieces to the CPU: once, when the cookie is picked up. {path(z), cuts: [{id, z, y, x, w, h, area}]} */
  read() {
    const { o, P } = this.last; this._whole(this.p.path, this.fpo, P); const a = readPixels(this.fpo, 0, 8, 512, 1); const path = z => { const t = clamp((z / o.half * 0.5 + 0.5) * 512 - 0.5, 0, 510.99), i = Math.floor(t), f = t - i; return a[i * 4] * (1 - f) + a[i * 4 + 4] * f; };
    this._chips(this.fs, o.sim, o, { uPath: this.path, uCen: o.cen, uFace: [o.half, o.y0, o.y1, 1], uArc: [0, 0, 1, 0] }); const W = 160, h = 64, px = readPixels(this.fs, 0, 0, W, h), by = {}, ca = 2 * o.half / W * (o.y1 - o.y0) / h;
    for (let j = 0; j < h; j++) for (let i = 0; i < W; i++) { const q = (j * W + i) * 4; if (px[q + 3] < 0.25 || px[q] > 0) continue; const id = Math.floor(px[q + 3]), z = ((i + 0.5) / W * 2 - 1) * o.half, y = o.y0 + (o.y1 - o.y0) * (j + 0.5) / h, c = by[id] || (by[id] = { id, z: 0, y: 0, n: 0, z0: 9, z1: -9, y0: 9, y1: -9, off: 0, melt: 0 }); c.z += z; c.y += y; c.n++; c.off += px[q + 1]; c.melt += px[q + 2]; c.z0 = Math.min(c.z0, z); c.z1 = Math.max(c.z1, z); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y); }
    return { path, cuts: Object.values(by).map(c => ({ id: c.id, z: c.z / c.n, y: c.y / c.n, x: path(c.z / c.n), w: c.z1 - c.z0, h: c.y1 - c.y0, area: c.n * ca, off: c.off / c.n, melt: c.melt / c.n })).sort((p, q) => q.area - p.area) };
  }
}
