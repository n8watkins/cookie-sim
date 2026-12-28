// wet.js: brown sugar standing in a bowl, the butter that climbs it, and the whisk that makes one thing of it all.
// A small height field on the CPU knows where everything is (so the finger and the sound can ask), a finer pair of textures on the
// GPU carries the colours the whisk pulls into ribbons, and one paint pass turns both into the bowl's own maps.
import { gl, tex2D, fbo, pass, fullProgram, PingPong, bindFbo, emptyVAO } from '../core/gl.js';
import { clamp, lerp, smooth, noise1 } from '../core/mathx.js';
import { reliefMaterial } from './relief.js';
import { wall, WALL_GLSL, FULL_W, BOWL_IN, lookOf, BATTER_PAINT, BATTER_SHADE } from '../world/bowl.js';

export const CASTLE = { r: 3.6, top: 3.24, h: 5.3, print: 2.35 }; // cm: radius at the foot and at the top, height, radius of the cup's printed ring
export const MIX_ML = 250;                                        // butter + sugar + egg once everything has dissolved
const N = 180, D = FULL_W / N, FLOOR = BOWL_IN.floor, TAU = Math.PI * 2, BINS = 96, WIRES = 9;
/** What each stuff looks like, in linear light, for a butter taken this far. */
export function stuffOf(brown) { const { tint, wet } = lookOf(brown), eat = k => tint.map(t => Math.exp(-t * k)), dry = [0.56, 0.305, 0.118], e = eat(0.20); return { tint, wet, dry, soaked: [dry[0] * 0.40 * e[0], dry[1] * 0.33 * e[1], dry[2] * 0.33 * e[2]], butter: [0.62, 0.50, 0.30].map((x, i) => x * eat(0.85)[i]) }; }
/** Height at which `ml` stands level in the bowl. */
export function levelOf(ml) { let lo = FLOOR, hi = 8; for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; let v = 0; for (let r = 0.05; r < BOWL_IN.r; r += 0.1) v += Math.max(0, m - wall(r)) * TAU * r * 0.1; if (v > ml) hi = m; else lo = m; } return hi; }

const COMMON = `
${WALL_GLSL}
uniform sampler2D uMa,uMb,uDye,uOff; uniform vec3 uDry,uSoak,uWetC,uTintC,uButterC; uniform vec4 uMix; // uMix: whisked yet 0/1, how much is one thing, brown, seconds
uniform float uFW; uniform vec2 uPh; // uPh: weights of the two sets of carried coordinates
vec4 cub(sampler2D t,vec2 u){ vec2 n=vec2(${N}.0),p=u*n-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(i+w1/g0-0.5)/n,b=(i+w3/g1+1.5)/n; return (textureLod(t,a,0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,b,0.0)*g1.x)*g1.y; }
// how dry is the sugar at height y above a column that is wet up to L? The line between is ragged: tongues of 3 mm, nibbles of 1
float dryAt(vec3 q,float y,float L){ return smoothstep(-0.035,0.035,y-L+(N3(q*0.21+0.3).r-0.5)*0.55+(N3(q*0.75+0.1).g-0.5)*0.30+(N3(q*2.1).r-0.5)*0.12); }
float dampAt(vec3 q,float y,float L){ return smoothstep(0.42,0.0,y-L+(N3(q*0.21+0.3).r-0.5)*0.55); }
// the sugar itself: loose clumps, then grains half a millimetre across. Returns a height in cm, about -0.1 .. 0.1
float lumpy(vec3 q){ return (N3(q*0.19+0.5).r-0.5)*0.17+(N3(q*0.47+0.2).r-0.5)*0.13+(N3(q*1.05+0.7).r-0.5)*0.07; }
`;

const PAINT = `
#include <noise>
#include <noisetex2>
uniform vec2 uSeed; uniform vec4 uLand; uniform vec4 uCastle; // uLand: where the butter lands, how hard, seconds. uCastle: how far it has come apart, radius of the print, final level, grit
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
${COMMON}${BATTER_PAINT}
void main(){
  vec2 p=(uv-0.5)*uFW; vec4 a=cub(uMa,uv),b=cub(uMb,uv); float base=bowlWall(length(p)); vec2 m=b.xy; vec4 dy=vec4(0); vec2 o1=vec2(0),o2=vec2(0);
  if(uMix.x>0.5) b.w=clamp((b.w-0.2)/0.8,0.0,1.0); // a fifth of the grit is too fine to see or hear
  if(uMix.x>0.5){ dy=textureLod(uDye,uv,0.0); vec4 of=textureLod(uOff,uv,0.0); o1=of.xy; o2=of.zw; }
  float hs=a.x,lq=a.y,L=a.z,e=a.w; vec3 q=vec3(m.x,0.3,m.y); float n,g;
  if(uMix.x<0.5){ n=lumpy(q); g=N3(q*2.5).b; }
  else { vec2 ma=textureLod(uMb,uv+o1/uFW,0.0).xy,mb=textureLod(uMb,uv+o2/uFW,0.0).xy; vec3 qa=vec3(ma.x,0.3,ma.y),qb=vec3(mb.x,0.3,mb.y); n=lumpy(qa)*uPh.x+lumpy(qb)*uPh.y; g=N3(qa*2.5).b*uPh.x+N3(qb*2.5).b*uPh.y; }
  float stirred=uMix.x*clamp(1.0-b.w,0.0,1.0); float dry=uMix.x>0.5?dy.r:dryAt(q,hs,L); float sand=smoothstep(0.02,0.25,hs-base); float still=smoothstep(0.0,0.05,min(e,b.z));
  // the cup's base, printed on top: a ring pressed in, with a little ridge of sugar squeezed up on each side
  float pr=length(m)-uCastle.y; float mark=exp(-pow(pr/0.085,2.0))*0.15-exp(-pow((abs(pr)-0.21)/0.09,2.0))*0.035+smoothstep(0.55,0.35,length(m))*0.05; mark*=(0.75+0.5*N3(q*0.3).r)*(1.0-uMix.x)*(1.0-0.55*uCastle.x);
  float crack=0.0; if(uCastle.x>0.01){ vec4 c=cells2(m*0.62+vec2(N3(q*0.12).r,N3(q*0.12+0.5).r)*1.2,0.95); crack=smoothstep(0.13*uCastle.x+0.04,0.0,c.x)*uCastle.x*smoothstep(0.35,0.60,N3(vec3(m*0.09,0.4)).r+0.1); crack=max(crack,0.40*smoothstep(0.16,0.0,cells2(m*1.9+3.0,0.95).x)*uCastle.x); }
  float grainy=mix(1.0,clamp(b.w*0.8+dry,0.0,1.0),uMix.x); float amp=mix(0.62,1.0,dry)*grainy*(1.0-0.80*still)*(1.0-0.62*uMix.x*uMix.y);
  float hd=hs+sand*((n-g*0.028)*amp-mark*dry-crack*0.36*dry*(1.0-uMix.x)*(1.0-0.9*still)); if(uMix.x<0.5) hd+=sand*n*0.8*uCastle.x*(1.0-still); hd+=e;
  // butter standing round it: level, with rings where the stream goes in and a curved edge where it touches anything
  float lr=length(p-uLand.xy); float ring=uLand.z*(sin(lr*7.5-uLand.w*34.0)*0.050*exp(-lr*0.62)*smoothstep(0.1,0.6,lr)-0.16*exp(-lr*lr/0.16)+0.05*exp(-pow((lr-0.62)/0.16,2.0))); float room=lq-max(hd,base);
  float le=lq+ring*smoothstep(0.02,0.4,room)+0.055*exp(-max(room,0.0)/0.05); float pool=smoothstep(-0.004,0.012,le-hd)*step(base-0.25,lq);
  float h=max(hd,step(base-0.25,lq)*le);
  float silk=uMix.x*smoothstep(0.45,1.0,uMix.y)*smoothstep(0.25,0.8,stirred)*(1.0-dry); // whisked: thick, glossy, and it keeps the last turns of the whisk as slow swells
  if(uMix.x>0.5) h+=dy.a;
  if(silk>0.0){ float deep=lq-base; h+=silk*uSeed.y*batterSwell(p,deep,uSeed.x)+silk*0.03*exp(-max(deep,0.0)/0.16); }
  if(h<base-0.22||max(hd,le)<base-0.05&&uMix.x<0.5){ oH=vec4(0); oC=vec4(uWetC,0.5); oP=vec4(0); return; }
  vec3 sug=mix(uSoak,uDry,dry)*(0.80+0.55*(N3(q*0.33).r-0.2)*0.8-0.30*g*amp); vec3 col=sug; float rough=mix(0.30,0.85,dry);
  if(uMix.x>0.5){ float one=uMix.y; vec3 bs=mix(uSoak*1.15,uWetC,smoothstep(0.0,0.75,max(stirred*0.7,one))); float st=clamp(dy.b,0.0,1.0)*(1.0-one)*smoothstep(0.02,0.30,stirred); bs=mix(bs,uButterC*vec3(0.62,0.50,0.40),st*0.85);
    float y=clamp(dy.g,0.0,1.0); bs=mix(bs,vec3(0.78,0.265,0.012),smoothstep(0.03,0.55,y)*(1.0-one*one)); float gr=b.w*(1.0-0.35*one); bs*=1.0+gr*(0.30*(0.42-g)+0.9*n); col=mix(bs,uDry*(0.86-0.25*g+0.9*n),clamp(dry*1.2,0.0,1.0)*(1.0-smoothstep(0.75,1.0,one))); col=mix(col,uWetC*(1.0+b.w*(1.1*(0.42-g)+0.8*n)),smoothstep(0.55,1.0,one));
    rough=mix(0.12+0.34*b.w,0.8,dry); col=mix(col,batterCol(p,uWetC,lq-base),silk); rough=mix(rough,mix(0.5,0.22,smoothstep(0.02,0.30,lq-base)),silk); }
  oH=vec4(h,0,0,1); oC=vec4(max(col,vec3(0.002)),rough); oP=vec4(uMix.x>0.5?mix(0.42,0.62,silk):0.55,max(clamp(still*(1.0-stirred),0.0,1.0),0.95*silk*smoothstep(0.02,0.30,lq-base)),1.0,pool*(1.0-smoothstep(0.05,0.5,stirred))); }`;

// what only exists on the way: dry grains that glint on a standing wall, clear butter you can see the bowl through, raw egg white
const SHADE = `
${COMMON.replace(WALL_GLSL, '')}${BATTER_SHADE}
uniform vec4 uLand,uEgg; // uEgg: where the yolk sits and how wide it is there, how milky the white
float grain(vec3 q){ return N3(q*2.5).b*0.55+N3(q*5.2+0.4).b*0.22+lumpy(q)*-4.0; }
void foodShade(inout Surf s,vec2 xz,vec4 c,vec4 pr,vec4 nm,vec3 lp){
  vec2 u=xz/uFW+0.5; vec4 a=cub(uMa,u),b=cub(uMb,u); mat3 M=mat3(uModel); float grit=1.0; vec2 m=b.xy; if(uMix.x>0.5){ vec4 of=textureLod(uOff,u,0.0); m=cub(uMb,u+(uPh.x>uPh.y?of.xy:of.zw)/uFW).xy; grit=clamp((b.w-0.2)/0.8,0.0,1.0)*uMix.z; }
  vec3 q=vec3(m.x,lp.y*(1.0-uMix.x)+0.3*uMix.x,m.y); s.powder=0.0; s.thin=0.0; float far=length(s.P-F_cam.xyz)*2.0*F_camDir.w*F_res.w;
  float dry=0.0,liq=pr.a,egg=pr.g;
  if(uMix.x<0.5){ dry=dryAt(q,lp.y,a.z)*(1.0-egg*mix(0.96,0.50,smoothstep(0.42,0.72,N3(q*0.42+0.8).r))); float damp=dampAt(q,lp.y,a.z)*(1.0-dry*0.35); vec4 g0=N3(q*2.5),g1=N3(q*0.33),g2=N3(q*1.3+0.6);
    vec3 dc=uDry*(0.74+0.62*g1.r+0.30*(g2.r-0.5)-0.34*smoothstep(0.25,0.75,g0.b)); dc=mix(dc,uDry*vec3(1.35,1.45,1.7),smoothstep(0.66,0.80,g0.r)*0.5); dc*=mix(vec3(1.0),vec3(0.62,0.52,0.42),damp*(1.0-0.3*g1.g)); vec3 wc=uSoak*(0.80+0.55*(g1.r-0.3)-0.25*smoothstep(0.25,0.75,g0.b)+0.35*smoothstep(0.62,0.80,g0.r));
    s.albedo=mix(wc,dc,dry); s.rough=mix(0.34+0.16*(g2.r-0.5),0.80,dry); s.sss=mix(vec3(0.34,0.20,0.09),vec3(0.40,0.28,0.16),dry); s.powder=0.45*dry; }
  else { dry=smoothstep(0.62,0.95,c.a); s.spec=mix(0.16,0.40,dry); }
  float gk=mix(1.0,max(clamp(grit*1.15,0.0,1.0),dry),uMix.x)*(1.0-liq)*(1.0-0.45*egg);
  if(gk>0.01){ float w=max(0.022,far*0.7); vec2 e=vec2(w,0.0); float g0=grain(q); vec3 gr=vec3(grain(q+e.xyy),grain(q+e.yxy),grain(q+e.yyx))-g0; gr/=w; vec3 wn=M*gr; wn-=s.N*dot(wn,s.N); vec3 n0=s.N; s.N=normalize(s.N+wn*mix(0.020,0.046,dry)*gk);
    // a crystal here and there faces the light like a tiny mirror
    vec4 f=N3(q*3.7+0.17); float face=smoothstep(0.60,0.72,N3(q*2.9+0.63).r)*gk; s.N=normalize(s.N+(vec3(f.r,N3(q*3.7+0.51).r,f.g)-0.5)*1.5*face); s.rough=mix(s.rough,0.20,face*0.9); s.spec=mix(s.spec,0.9,face*mix(0.35,1.0,dry)); s.ao*=1.0-0.30*gk*smoothstep(0.35,0.85,N3(q*2.5).b); }
  if(uMix.x<0.5){ float film=(1.0-dry)*(1.0-liq); float steep=1.0-smoothstep(0.35,0.85,s.N.y); s.ao*=1.0-0.75*steep*(1.0-dry)*(1.0-egg); s.spec=mix(s.spec,0.30,(1.0-dry)*steep); s.coat=max(0.26*film*(1.0-steep*0.8),egg); s.coatRough=mix(0.26,0.045,egg); vec3 sm=normalize(M*vec3(-nm.x,1.0,-nm.y)); s.coatN=normalize(mix(s.N,sm,mix(0.72,1.0,egg))); float lo=lumpy(q),cr=cells2(m*0.9+vec2(N3(q*0.12).r,N3(q*0.12+0.5).r)*1.2,0.95).x; s.albedo*=mix(vec3(1.0),vec3(1.10,0.98,0.80)*(1.0+3.0*lo)*(0.80+0.20*smoothstep(0.02,0.16,cr)),egg); }
  else { s.rough=max(s.rough,0.13); float raw=egg*(1.0-smoothstep(0.45,0.85,uMix.y)); batter(s,lp,clamp(egg/0.95,0.0,1.0)*(1.0-liq)); s.coat=mix(s.coat,1.0,raw); s.coatRough=mix(s.coatRough,0.045,raw); }
  float we=min(a.w,b.z); if(we>0.002&&liq<0.99){ // raw white: clear where it is thin, straw-coloured milk where it is thick, and the yolk shades what it sits in
    float op=(1.0-exp(-we*uEgg.w))*(0.86+0.28*N3(vec3(m*0.30,0.7)).r)*(1.0-liq); s.albedo=mix(s.albedo,vec3(0.80,0.58,0.29),clamp(op,0.0,0.55)); s.sss=mix(s.sss,vec3(0.55,0.50,0.38),op); vec2 wq=xz*0.17; vec3 jig=M*vec3(N3(vec3(wq,0.31)).r-0.5,0.0,N3(vec3(wq,0.77)).r-0.5)*0.9*egg; s.coatN=normalize(s.coatN+jig); s.N=normalize(mix(s.N,s.coatN,egg*0.75)); s.emit+=envSpec(s.P,reflect(normalize(s.P-F_cam.xyz),s.coatN),0.05)*0.16*egg*(1.0-liq)*(1.0-uMix.x*smoothstep(0.45,0.85,uMix.y)); s.spec=mix(s.spec,0.20,egg); s.ao=mix(s.ao,1.0,op*0.6); }
  if(uEgg.z>0.0){ float sh=smoothstep(uEgg.z*1.30,uEgg.z*0.86,length(xz-uEgg.xy)); s.ao*=1.0-0.55*sh; s.albedo*=mix(vec3(1.0),vec3(0.74,0.55,0.34),sh); }
  if(liq>0.004){ // look down through the butter: bend the ray, walk it to whatever is underneath, and let the butter eat the colours on the way
    vec3 V=normalize(F_cam.xyz-s.P); vec3 Ns=normalize(M*vec3(-nm.x,1.0,-nm.y)); vec3 T=refract(-V,Ns,1.0/1.45); vec3 t=transpose(M)*T; vec3 o=lp; float st=0.0,dep=0.0; vec4 k=a; float ground=0.0; 
    for(int i=0;i<9;i++){ vec3 x=o+t*st; k=textureLod(uMa,x.xz/uFW+0.5,0.0); float bw=bowlWall(length(x.xz)); ground=max(bw,k.x); dep=x.y-ground; if(dep<0.012) break; st+=max(dep*0.75,0.02); }
    vec3 x=o+t*st; vec3 fl=N3(vec3(x.x*0.45,x.y*0.45,x.z*0.45)+0.2).rgb; float sb=smoothstep(0.0,0.42,k.x-bowlWall(length(x.xz))+0.34*(N3(x*0.16).r-0.5)*(1.0-uMix.x*0.6)); vec3 bed=mix(vec3(0.66,0.62,0.53),uSoak*(0.75+0.7*(N3(x*0.6).r-0.2)),sb); vec3 col=bed*exp(-uTintC*(st*1.05+max(lp.y-x.y,0.0)*0.9)*0.82); float brown=uMix.z; col=mix(col,bed*vec3(0.50,0.27,0.085)*exp(-uTintC*0.10),1.0-exp(-st*0.42));
    float fk=smoothstep(0.17,0.10,N3(vec3(x.xz*0.62,0.3)).b)*clamp(brown*0.8,0.0,0.9); col=mix(col,vec3(0.045,0.016,0.006),fk*0.8);
    s.albedo=mix(s.albedo,col,liq); s.N=normalize(mix(s.N,Ns,liq)); s.Nd=normalize(mix(s.Nd,vec3(0,1,0),liq)); s.rough=mix(s.rough,0.055,liq); s.spec=mix(s.spec,0.32,liq); s.sss=mix(s.sss,vec3(0.30,0.18,0.06),liq); s.coat*=1.0-liq; s.ao=mix(s.ao,1.0,liq); s.micro=mix(s.micro,1.0,liq*0.6); }
}`;

const INIT = `
#include <noise>
#include <noisetex2>
layout(location=0) out vec4 oD; layout(location=1) out vec4 oO;
${COMMON}
void main(){ vec4 a=cub(uMa,uv),b=cub(uMb,uv); vec3 q=vec3(b.x,0.3,b.y); oD=vec4(dryAt(q,a.x,a.z)*(1.0-0.94*smoothstep(0.0,0.10,a.w))*smoothstep(0.02,0.2,a.x-bowlWall(length((uv-0.5)*uFW))),0.0,max(smoothstep(0.0,0.2,a.y-a.x),max(0.9*smoothstep(0.50,0.60,N3(q*0.13+0.6).r),smoothstep(0.03,0.30,a.w))),0.0); oO=vec4(0); }`;

// one short step of the whisk: every wire drags what is near it, and what it pushes away comes round behind it
const STIR = `
layout(location=0) out vec4 oD; layout(location=1) out vec4 oO;
uniform sampler2D uD,uO; uniform vec4 uWire[${WIRES}]; uniform vec4 uS; uniform vec4 uYolk; uniform vec4 uK; uniform float uFW; // uS: distance moved, thickness 0..1, seconds, swirl in radians. uYolk: x z radius amount. uK: reset which offsets, blur, time to close, texel
vec2 drag(vec2 r,vec2 d,float R){ float k=exp(-dot(r,r)/(R*R)); float c=(d.x*r.y-d.y*r.x)*2.0/(R*R); return k*(d+c*vec2(-r.y,r.x)); }
// Catmull-Rom, or fifty steps of carrying would blur the ribbons into fog
vec4 sharp(sampler2D t,vec2 u){ vec2 n=vec2(textureSize(t,0)),p=u*n,c=floor(p-0.5)+0.5,f=p-c; vec2 w0=f*(-0.5+f*(1.0-0.5*f)),w1=1.0+f*f*(-2.5+1.5*f),w2=f*(0.5+f*(2.0-1.5*f)),w3=f*f*(-0.5+0.5*f),w12=w1+w2; vec2 a=(c-1.0)/n,b=(c+w2/w12)/n,d=(c+2.0)/n; vec4 r=(texture(t,vec2(a.x,a.y))*w0.x+texture(t,vec2(b.x,a.y))*w12.x+texture(t,vec2(d.x,a.y))*w3.x)*w0.y+(texture(t,vec2(a.x,b.y))*w0.x+texture(t,b)*w12.x+texture(t,vec2(d.x,b.y))*w3.x)*w12.y+(texture(t,vec2(a.x,d.y))*w0.x+texture(t,vec2(b.x,d.y))*w12.x+texture(t,d)*w3.x)*w3.y; return vec4(clamp(r.rgb,0.0,1.0),r.a); }
void main(){
  vec2 p=(uv-0.5)*uFW; float rr=length(p); vec2 v=drag(p-uWire[0].xy,uWire[0].zw,2.5)*0.50; float near=exp(-dot(p-uWire[0].xy,p-uWire[0].xy)/5.6); float st=0.0,w0=0.0;
  for(int i=1;i<${WIRES};i++){ vec2 r=p-uWire[i].xy; v+=drag(r,uWire[i].zw,0.42)*0.62; float d=length(r); float wd=mix(0.13,0.17,uS.y); float cut=exp(-d*d/(wd*wd)); float lip=exp(-pow((d-wd*2.1)/(wd*0.95),2.0)); st+=lip*0.34-cut; w0=max(w0,exp(-d*d/(wd*wd*7.0))); }
  float sw=uS.w*smoothstep(9.0,5.0,rr); v+=vec2(-p.y,p.x)*sw; vec2 q=p-v; vec2 u=q/uFW+0.5; vec4 d=sharp(uD,u),o=texture(uO,u); o+=vec4(q-p,q-p);
  float t=uK.w*2.2; vec4 av=(texture(uD,u+vec2(t,0))+texture(uD,u-vec2(t,0))+texture(uD,u+vec2(0,t))+texture(uD,u-vec2(0,t)))*0.25; float mixk=clamp(uS.x*near*uK.y,0.0,0.6); d.rgb=mix(d.rgb,av.rgb,mixk); d.a=mix(d.a,av.a,clamp(uS.z*mix(26.0,2.2,uS.y),0.0,0.5));
  d.a*=exp(-uS.z/uK.z); float amt=clamp(uS.x*2.4,0.0,1.0); d.a=mix(d.a,clamp(st,-1.0,0.6)*mix(0.10,0.26,uS.y)*clamp(uS.x/max(uS.z,1e-4)/12.0,0.35,1.0),w0*amt); d.r*=1.0-clamp(uS.x*(near*0.030+w0*0.16),0.0,1.0); d.b*=1.0-clamp(uS.x*near*0.03,0.0,1.0);
  if(uYolk.w>0.0){ vec2 y=p-uYolk.xy; float yr=length(y)/uYolk.z*(1.0+0.10*sin(atan(y.y,y.x)*3.0+1.0)); float k=smoothstep(1.0,0.86,yr)*uYolk.w; d.g=max(d.g,k); d.r*=1.0-k; }
  if(uK.x>0.5&&uK.x<1.5) o.xy=vec2(0); if(uK.x>1.5) o.zw=vec2(0); oD=d; oO=o; }`;

// what the whisk throws a little way up the glaze
const SMEAR = `
#include <noise>
uniform vec4 uAt; uniform vec4 uCol; uniform float uFW; out vec4 o; // x z radius seed
void main(){ vec2 p=(uv-0.5)*uFW; float r=length(p),a=atan(p.y,p.x),a0=atan(uAt.y,uAt.x); float da=abs(mod(a-a0+3.14159,6.28318)-3.14159)*r; float top=uAt.z+0.42*gn2(vec2(a*2.6,uAt.w))+0.16*gn2(vec2(a*7.0,uAt.w+3.0))-0.16*da*da; float wire=gn2(vec2(a*11.0+1.1*gn2(p*0.55),r*0.22+uAt.w)); float k=smoothstep(top+0.06,top-0.30,r)*smoothstep(uAt.z-3.6,uAt.z-2.6,r)*smoothstep(1.9,1.3,da); k*=mix(1.0,smoothstep(-0.60,0.45,wire),smoothstep(top-1.6,top,r)*0.8); if(k<0.01) discard; o=vec4(uCol.rgb*(1.12+0.12*wire),clamp(uCol.a*k*(0.80+0.25*smoothstep(top-0.5,top-0.08,r)+0.15*wire),0.0,1.0)); }`;

export class Wet {
  constructor(g) {
    this.g = g; const Q = g.quality, n = N * N; this.B = new Float32Array(n); this.R = new Float32Array(n); this.T = new Float32Array(n); this.A = new Float32Array(n * 4); this.M = new Float32Array(n * 4); // A: sugar top, liquid top, wet up to, egg white. M: where the sugar came from (x, z), free, grit left
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * D - FULL_W / 2, z = (j + 0.5) * D - FULL_W / 2, o = j * N + i; this.R[o] = Math.hypot(x, z); this.T[o] = Math.atan2(z, x); this.B[o] = wall(this.R[o]); }
    this.ta = tex2D(N, N, 'rgba16f'); this.tb = tex2D(N, N, 'rgba16f'); const dn = this.dn = Q > 1 ? 768 : Q ? 512 : 384; this.dye = new PingPong(dn, dn, ['rgba16f', 'rgba16f']);
    this.p = fullProgram('wet/paint', PAINT); this.pi = fullProgram('wet/init', INIT); this.ps = fullProgram('wet/stir', STIR); this.pf = fullProgram('wet/smear', SMEAR);
    this.mat = reliefMaterial('wetbowl', SHADE, { under: WALL_GLSL + ' float under(vec2 q){ return bowlWall(length(q))-0.30; }', defines: { CRAGS: true, MAXS: Q > 1 ? 110 : Q ? 84 : 60 }, uniforms: { uCrag: 0.12, uEgg: [0, 0, 0, 0.55] } }); this.u = {}; this.wires = new Float32Array(WIRES * 4); this.clb = new Float32Array(BINS); this.level3 = levelOf(MIX_ML); this.begin(0.6);
  }
  /** Turn the cup out: dry sugar, nothing else. */
  begin(brown) {
    this.brown = brown; this.stuff = stuffOf(brown); this.clb.fill(0); this.pour = 0; this.reach = 0; this.pool = FLOOR; this.poolV = 0; this.area = 40; this.soak = 0; this.slab = 0; this.sit = 0; this.sat = 0; this.creep = 0; this.high = 0; this.fell = false; this.stirring = false; this.grit = 1; this.one = 0; this.dryR = CASTLE.r + 0.6; this.egg = { x: 0, z: 0, r: 0, a: 0, v: 0 }; this.land = [5, 0.4, 0, 0]; this.t = 0; this.phase = 0; this.odd = 0; this.swirl = 0; this.moved = 0; this.dirty = true; this.level = this.level3; this.uCrag = 0.12;
    this._sand(); this.dye.clear(); this.mat.uniforms.uCrag = 0.12;
  }
  /** Where the butter lands (bowl cm) and how much arrives (ml). v: 0..1, how hard it lands. */
  butter(x, z, ml, v) { this.pour += ml; this.land[0] = x; this.land[1] = z; this.land[2] = lerp(this.land[2], v, 0.25); }
  /** Raw white: arrives at a spot and runs. */
  white(x, z) { const e = this.egg; e.x = x; e.z = z; e.y = this.at(x, z); e.a = 1; e.r = 0.6; this.dirty = true; }
  /** How far up the wall the butter has climbed, 0..1, on average. */
  get climbed() { return (this.high - FLOOR) / CASTLE.h; }

  /** Sand, sea and egg white. Returns true while something moves. */
  update(dt) {
    if (this.stirring) return this._settle(dt); const b = this; b.t += dt; b.land[3] = b.t; const free = b.pour - b.soak; let busy = b.dirty; b.dirty = false;
    b.land[2] *= Math.pow(0.02, dt); if (b.land[2] > 0.004) busy = true; if (b.pour <= 0 && !b.egg.a) { if (busy) b._sand(); return busy; }
    if (b.pour > 0) { b.reach += dt * 15 * clamp(b.pour / 9); const lim = clamp(free / 6); let s = 0;
      for (let k = 0; k < BINS; k++) { const a = k / BINS * TAU, da = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI), on = smooth(0, 3, b.reach - da * 4.4); if (on > 0 && !b.fell) b.clb[k] += dt * 0.62 * on * lim * (1 + 0.55 * noise1(k * 0.21, 3) * (k < 90 ? 1 : (96 - k) / 6)) / (b.clb[k] + 0.22); s += b.clb[k] * on; }
      for (let k = 0; k < BINS; k++) b.clb[k] = lerp(b.clb[k], (b.clb[(k + 1) % BINS] + b.clb[(k + BINS - 1) % BINS]) / 2, 0.04); const near = smooth(6, 14, b.reach); b.high = Math.max(b.high, FLOOR, (b.pool * near + FLOOR * (1 - near)) + s / BINS); b.soak = Math.min(b.pour * lerp(0.62, 0.9, b.sit), lerp(0.36 * TAU / 2 * 11.5 * (b.high - FLOOR), b.pour * (0.70 + 0.10 * b.creep), b.sit)); }
    if (!b.fell && b.climbed > 0.5) { b.fell = true; b.fallT = 0; } if (b.fell) { b.fallT += dt; const w = b.slab; b.slab = clamp(Math.pow(b.fallT / 0.40, 1.8)); if (w === 0 && b.slab > 0) b.onSlab && b.onSlab(); const q = clamp((b.fallT - 0.46) / 0.62); if (b.sit === 0 && q > 0) b.onSit && b.onSit(); b.sit = q * q * (3 - 2 * q) + (q >= 1 ? 0.020 * Math.exp(-(b.fallT - 1.08) * 5) * Math.sin((b.fallT - 1.08) * 22) : 0); b.sat = q; if (q >= 1) b.creep = 1 - Math.exp(-(b.fallT - 1.08) / 2.2); b.dryR = lerp(CASTLE.r + 0.6, 2.75, smooth(0, 1, q)) - 0.55 * b.creep; }
    const e = b.egg; if (e.a) { const r1 = 4.3; e.r += (r1 - e.r) * (1 - Math.exp(-dt * 3.2)); if (r1 - e.r > 0.03) busy = true; } busy = busy || b.pour > 0 && (b.creep < 0.97 || b.t < 1); if (busy || b.fallT < 9) { b._sand(); return true; } return false;
  }
  _sand() {
    const { A, M, B, R, T, clb, pool, reach, slab, sit, egg } = this, C = CASTLE, near = 0.30, cr = this.creep, e2 = egg.a; let vol = 0, area = 0; const front = this.pour > 0;
    for (let o = 0; o < N * N; o++) { const r = R[o], th = T[o], b = B[o], x = Math.cos(th), z = Math.sin(th); if (r > 10.5) { A[o * 4] = A[o * 4 + 1] = 0; A[o * 4 + 2] = 0; A[o * 4 + 3] = 0; M[o * 4] = x * r; M[o * 4 + 1] = z * r; M[o * 4 + 3] = 1; continue; }
      let q = r, det = 1; if (sit > 0) { const k = 1 + (0.20 * Math.sin(2 * th + 1.1) + 0.10 * Math.sin(5 * th + 2) + 0.05 * Math.sin(9 * th)) * smooth(0.4, 4.2, r), a = sit * k * (0.20 + 0.05 * cr), g = sit * k * (0.50 + 0.14 * cr) / 13; for (let n = 0; n < 5; n++) q -= (q * (1 + a + g * q * q) - r) / (1 + a + 3 * g * q * q); det = (1 + a + g * q * q) * (1 + a + 3 * g * q * q); }
      let wd = 0, scree = 0; if (slab > 0) { const dt = (th - 1.15) / 0.62; wd = Math.exp(-dt * dt * dt * dt) * (1 - 0.35 * sit); if (wd > 0.03) { const cut = C.r + 0.15 - 1.55 * wd, push = 1.45 * slab * (1 - sit); if (q > cut) { if (q < cut + push) { scree = 1.2 + 1.5 * (1 - slab) - 0.5 * (q - cut); q = cut + 0.01; } else q -= push; wd = slab; } else wd = 0; } else wd = 0; }
      const edge = 0.10 * Math.sin(th * 3 + 0.7) + 0.05 * Math.sin(th * 7 + 2) + 0.03 * Math.sin(th * 13); let h = C.h * clamp((C.r + edge * 0.6 - q) / (C.r - C.top)); if (scree) h = Math.min(h, scree); else if (wd) h *= 1 - 0.50 * wd * (1 - 0.35 * sit);
      const wet0 = this._wetAt(th, reach, pool) - FLOOR, f = clamp(wet0 / Math.max(C.h, 0.1)), s = h / det, top = s > 0.02 ? FLOOR + s : 0; let L = lerp(FLOOR + wet0, FLOOR + s * clamp(f * 1.12), clamp(sit * 2)); const dr = this.dryR + 0.42 * Math.sin(th * 2 + 0.4) * sit + 0.22 * Math.sin(th * 5) * sit, k = smooth(dr - 0.35, dr + 0.35, q) * (sit > 0 ? Math.min(1, sit * 1.6) : 0); L += (top + 0.5 - L) * Math.max(k, wd * 0.9);
      let lq = 0; if (front) { const da = Math.abs(th) * 4.4 + Math.abs(r - 5) * 0.45, fill = smooth(0, 3.2, reach - da); lq = pool - (1 - fill) * 1.6; } const g0 = Math.max(b, top); if (lq > g0) { vol += lq - g0; area++; }
      let e = 0, up = 0; if (e2) { const X = x * r - egg.x, Z = z * r - egg.z, a = Math.atan2(Z, X), rr = Math.hypot(X, Z) / (egg.r * (1 + 0.20 * Math.sin(a * 2 + 0.6) + 0.11 * Math.sin(a * 3 + 2) + 0.05 * Math.sin(a * 7))); if (rr < 1) { /* two whites: a thin one that runs and wets, and a thick one that keeps together round the yolk, finds its own level and so lies deepest on the downhill side */ const d = Math.hypot(X, Z), G = Math.max(g0, lq), k = smooth(1, 0.62, rr) ; up = smooth(0, 3, egg.r); e = (0.07 * (1 - rr * rr) * smooth(0.1, -0.1, lq - top) + k * (0.05 + clamp((egg.y || G) + 0.34 - 0.055 * d * d - G, 0, 0.75) * up) + 0.16 * up * Math.exp(-(((d - 1.75) / 0.30) ** 2))) * smooth(0.6, 0.0, lq - top); } }
      const i = o * 4; A[i] = top; A[i + 1] = lq; A[i + 2] = L; A[i + 3] = e > 0 ? e + Math.max(0, lq - Math.max(top, 0)) * (top > 0 ? 1 : 0) : 0; M[i] = x * q; M[i + 1] = z * q; M[i + 2] = e; M[i + 3] = 1; }
    if (slab > 0) this._soften(sit < 1 ? 2 : 1);
    if (front) { const want = Math.max(0, this.pour - this.soak), have = vol * D * D; this.pool = clamp(this.pool + clamp((want - have) / Math.max(area * D * D, 25), -0.06, 0.06), FLOOR, 6); } this.poolV = vol * D * D; this.tex();
  }
  /** Broken edges are finer than the grid: take the corners off so they do not show as stairs. */
  _soften(n) { const A = this.A, B = this.B, t = this._tmp || (this._tmp = new Float32Array(N * N)); for (; n > 0; n--) for (const c of [0, 2]) { for (let o = 0; o < N * N; o++) t[o] = c ? A[o * 4 + 2] : Math.max(A[o * 4], B[o] - 0.3); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const o = j * N + i; if (this.R[o] < 9) A[o * 4 + c] = t[o] * 0.36 + (t[o - 1] + t[o + 1] + t[o - N] + t[o + N]) * 0.12 + (t[o - N - 1] + t[o - N + 1] + t[o + N - 1] + t[o + N + 1]) * 0.04; } } }
  _wetAt(th, reach, pool) { let k = th / TAU * BINS; if (k < 0) k += BINS; const i = Math.floor(k) % BINS, f = k - Math.floor(k), c = lerp(this.clb[i], this.clb[(i + 1) % BINS], f), on = smooth(0, 3, reach - Math.abs(th) * 4.4); return on > 0 ? FLOOR + (Math.max(pool, this.high > pool ? pool : 0) - FLOOR + c) * on : FLOOR; }
  tex() { for (const [t, d] of [[this.ta, this.A], [this.tb, this.M]]) { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.FLOAT, d); } gl.bindTexture(gl.TEXTURE_2D, null); this.fresh = true; }
  /** Height of whatever is on top, at a spot in the bowl's own cm. */
  at(x, z) { const i = clamp(Math.floor((x / FULL_W + 0.5) * N), 0, N - 1), j = clamp(Math.floor((z / FULL_W + 0.5) * N), 0, N - 1), o = j * N + i; return Math.max(this.B[o], this.A[o * 4] + this.A[o * 4 + 3], this.A[o * 4 + 1]); }

  // ---------------------------------------------------------------- the whisk
  start() { if (this.stirring) return; this._common(); pass(this.pi, this.dye.writeFbo, this.u); this.dye.swap(); this.stirring = true; this.still = 0; this.swell = 0.4; }
  /** The yolk gives: its colour goes into the mix here. */
  burst(x, z, r) { this.yolk = [x, z, r, 1]; }
  /** The whisk went from its last place to (x, z): dx, dz cm. ring: the wires, [[x, z, dx, dz] x8]. Returns how gritty it is right here. */
  stir(x, z, dx, dz, ring, dt) {
    const len = Math.hypot(dx, dz), G = this.M, A = this.A, B = this.B; this.moved += len; const step = Math.min(6, Math.max(1, Math.ceil(len / 0.30))), thick = clamp(1 - this.grit); let here = 0, hw = 0, sum = 0, cnt = 0;
    this.swirl = lerp(this.swirl, clamp((x * dz - z * dx) / Math.max(x * x + z * z, 9) / Math.max(dt, 1e-3) * 0.10, -0.7, 0.7), 1 - Math.pow(0.35, dt));
    for (let k = 0; k < step; k++) { const f = (k + 1) / step, back = 1 - f, w = this.wires; w.set([x - dx * back, z - dz * back, dx / step, dz / step], 0); for (let i = 0; i < WIRES - 1; i++) { const q = ring[i]; w.set([q[0] - q[2] * back, q[1] - q[3] * back, q[2] / step, q[3] / step], 4 + i * 4); }
      this.phase += len / step / 26; let reset = 0; if (this.phase >= 1) { this.phase -= 1; this.odd ^= 1; reset = this.odd ? 2 : 1; } this._step(len / step, dt / step, reset); }
    const boil = len * 0.124, lv = this.level; for (let o = 0; o < N * N; o++) { const r = this.R[o]; if (r > 9.6) continue; const X = r * Math.cos(this.T[o]) - x, Z = r * Math.sin(this.T[o]) - z, k = Math.exp(-(X * X + Z * Z) / 6.2), i = o * 4; if (B[o] < lv) { sum += G[i + 3]; cnt++; here += G[i + 3] * k; hw += k; } if (k > 0.02 && len) { G[i + 3] *= 1 - Math.min(0.5, boil * k); const f = Math.min(0.6, len * 0.10 * k); A[i + 3] *= 1 - f; const top = Math.max(A[i], A[i + 1]) + (lv - Math.max(A[i], A[i + 1])) * f; A[i + 1] += (top - A[i + 1]) * f; A[i] += (top - A[i]) * f; } }
    const mean = sum / Math.max(cnt, 1); if (len) { const f = Math.min(0.5, len * 0.016); for (let o = 0; o < N * N; o++) G[o * 4 + 3] += (mean - G[o * 4 + 3]) * f; } this.grit = clamp((mean - 0.20) / 0.80); this.one = smooth(0.75, 0.08, this.grit); this.dirty = true; return clamp((here / Math.max(hw, 1e-3) - 0.20) / 0.80);
  }
  _step(len, dt, reset) { pass(this.ps, this.dye.writeFbo, { uD: this.dye.a[0], uO: this.dye.a[1], uWire: this.wires, uS: [len, clamp(1 - this.grit), dt, this.swirl * dt], uYolk: this.yolk || [0, 0, 1, 0], uK: [reset, lerp(0.022, 0.16, smooth(0.15, 1, 1 - this.grit)), lerp(0.16, 1.05, clamp(1 - this.grit)), 1 / this.dn], uFW: FULL_W }); this.dye.swap(); this.yolk = null; if (len > 0) this.still = 0; }
  _settle(dt) {
    const A = this.A, lv = this.level, k = 1 - Math.exp(-dt * lerp(0.05, 1.5, 1 - this.grit)); let off = 0; this.t += dt;
    if (this.still < 4) { if (this.quietFrame) this._step(0, dt, 0); this.quietFrame = true; this.still += dt; this.swell = clamp(this.swell + dt * (this.still > 0.25 ? 0.42 : -1.1), 0.4, 1); /* the slow swells come up while it rests, and go down under the whisk */ this.swirl *= Math.pow(0.35, dt); }
    for (let o = 0; o < N * N; o++) { if (this.R[o] > 9.8) continue; const i = o * 4, g = this.M[i + 3], f = k * (1.15 - g); const a = lv - A[i], b = lv - A[i + 1]; A[i] += a * f; A[i + 1] += (Math.max(A[i], lv) - A[i + 1]) * f; A[i + 3] *= 1 - f; off = Math.max(off, Math.abs(a) * (this.B[o] < lv ? 1 : 0)); }
    if (this.dirty || this.still < 4 || off > 0.01 && this.grit < 0.98) { this.dirty = false; this.tex(); return true; } return false;
  }
  /** A smear up the glaze where the whisk has been. Smears lie over each other: the thicker one wins, so there are no seams. */
  smear(x, z, k = 0.8) { const lv = this.level, r = 2.5 + 7.9 * Math.pow((lv - FLOOR) / 8, 1 / 2.4); const c = this.stuff.wet; bindFbo(this.g.bowl.filmFbo); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX); gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ONE, gl.ONE); this.pf.use().set({ uAt: [x, z, r + 0.35 + 0.8 * k * Math.random(), Math.random() * 40], uCol: [c[0], c[1], c[2], k], uFW: FULL_W }); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); }

  // ---------------------------------------------------------------- the picture
  _common() { const s = this.stuff, w = this.phase, tri = 0.5 - 0.5 * Math.cos(w * Math.PI); Object.assign(this.u, { uMa: this.ta, uMb: this.tb, uDye: this.dye.a[0], uOff: this.dye.a[1], uDry: s.dry, uSoak: s.soaked, uWetC: s.wet, uTintC: s.tint, uButterC: s.butter, uMix: [this.stirring ? 1 : 0, this.one, this.stirring ? this.gloss : this.brown, this.t], uFW: FULL_W, uPh: this.odd ? [tri, 1 - tri] : [1 - tri, tri], uLand: this.land, uCastle: [this.sat, CASTLE.print, this.level, this.grit], uSeed: [(this.g.batch.seed % 97) * 0.13, this.swell ?? 1] }); return this.u; }
  get gloss() { return this.stirring ? this.grit : 1; }
  /** Paint what there is into the bowl's maps. */
  paint() { const b = this.g.bowl; Object.assign(this.mat.uniforms, this._common()); this.mat.uniforms.uCrag = this.stirring ? 0.10 * this.grit * (1 - this.one) : lerp(0.12, 0.16, this.sat); pass(this.p, b.maps.f, this.u); b.maps.finish(FULL_W, FULL_W); b.full.visible = true; this.fresh = false; }
  /** Straight to the end: one level, glossy batter with `grit` left in it. */
  finish(brown, grit) { this.begin(brown); this.stirring = true; this.dye.clear(); this.grit = grit; this.one = smooth(0.75, 0.08, grit); this.still = 9; this.swell = 1; const n = N * N; for (let o = 0; o < n; o++) { const i = o * 4, g = this.R[o] < 9.8; this.A[i] = this.A[i + 1] = g ? this.level : 0; this.A[i + 2] = 0; this.A[i + 3] = 0; this.M[i + 3] = grit * 0.80 + 0.20; } this.dirty = false; this.tex(); this.paint(); }
}
