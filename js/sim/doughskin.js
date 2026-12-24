// doughskin.js: turns simulation state into a surface you want to touch.
// Runs in texture space (once per change, not per screen pixel), so it can afford real detail.
import { gl, caps, tex2D, fbo, pass, fullProgram, genMips, chunk, freeTex, freeFbo } from '../core/gl.js';
import { TRAY_W, TRAY_D } from './tray.js';

// distance to the edge of the dough, by jump flooding
const SEED_FS = `uniform sampler2D uA; out vec4 o; void main(){ o=texture(uA,uv).x>0.03?vec4(-9.0,-9.0,0,0):vec4(uv,0,0); }`;
const JUMP_FS = `uniform sampler2D uS; uniform vec2 uStep; uniform vec2 uAsp; out vec4 o; void main(){ vec2 b=texture(uS,uv).xy; float d=b.x<-1.0?9e9:length((b-uv)*uAsp); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 q=texture(uS,uv+vec2(i,j)*uStep).xy; if(q.x<-1.0) continue; float e=length((q-uv)*uAsp); if(e<d){ d=e; b=q; } } o=vec4(b,0,0); }`;
const DIST_FS = `uniform sampler2D uS; uniform vec2 uAsp; out vec4 o; void main(){ vec2 b=texture(uS,uv).xy; o=vec4(b.x<-1.0?9.0:length((b-uv)*uAsp),0,0,1); }`;

chunk('doughcolour', `
#include <colour>
// raw -> baked -> golden -> brown -> dark -> charcoal, in CIELAB, tinted by how much brown sugar went in
vec3 doughLab(float b,float tint){
  vec3 c0=mix(vec3(80.0,3.5,24.0),vec3(70.0,8.0,31.0),tint), c1=mix(vec3(77.0,6.0,33.0),vec3(69.0,10.0,37.0),tint), c2=vec3(66.0,14.0,42.0), c3=vec3(53.0,19.0,40.0), c4=vec3(37.0,17.0,27.0), c5=vec3(17.0,6.0,8.0), c6=vec3(7.0,1.5,2.0);
  vec3 c=mix(c0,c1,smoothstep(0.0,0.12,b)); c=mix(c,c2,smoothstep(0.10,0.34,b)); c=mix(c,c3,smoothstep(0.30,0.66,b)); c=mix(c,c4,smoothstep(0.62,1.10,b)); c=mix(c,c5,smoothstep(1.05,1.8,b)); return mix(c,c6,smoothstep(1.7,2.7,b)); }
`);

const SKIN = `
#include <noise>
#include <noisetex2>
#include <doughcolour>
uniform sampler2D uA,uB,uC,uM,uChunk,uDist,uGrease; uniform vec2 uSize,uSimPx; uniform vec4 uRegion; uniform float uTime,uDetailK,uBang,uCool; uniform vec4 uSkin; // tint, gloss, salt/sugar sparkle, seed
layout(location=0) out vec4 oH; layout(location=1) out vec4 oC; layout(location=2) out vec4 oP;
#define S01(x) clamp(x,0.0,1.0)
vec4 bic(sampler2D t,vec2 u){ vec2 p=u/uSimPx-0.5; vec2 i=floor(p),f=p-i; vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0,w3=f*f*f/6.0,w2=1.0-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 h0=(i-0.5+w1/g0)*uSimPx+uSimPx*0.0,h1=(i+1.5+w3/g1)*uSimPx; h0+=uSimPx*0.0; vec2 a=h0+uSimPx*0.0,b=h1; a=(i+w1/g0-0.5)*uSimPx; b=(i+w3/g1+1.5)*uSimPx; return (textureLod(t,vec2(a.x,a.y),0.0)*g0.x+textureLod(t,vec2(b.x,a.y),0.0)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.0)*g0.x+textureLod(t,vec2(b.x,b.y),0.0)*g1.x)*g1.y; }
// one family of cracks: returns x = opening 0..1 at this point, y = raised lip, z = distance (cm)
vec3 crackle(vec2 q,float cell,float e,float width,float sd){ vec4 c=cells2(q/cell+sd,0.96); float d=c.x*cell; float along=gn2(q*2.1/cell*0.6+sd*3.0)*0.5+0.5; float th=mix(0.18,1.45,c.y); float open=S01((e-th)*1.7)*mix(0.35,1.15,along); float w=width*open; float v=open>0.0?1.0-smoothstep(w*0.25,w+0.012,d):0.0; float lip=open*exp(-pow((d-w*1.15)/(0.035+width*0.35),2.0)); return vec3(v,lip,d); }
void main(){
  vec2 p=uRegion.xy+(uv-0.5)*uRegion.zw; vec2 u=p/uSize+0.5;
  vec4 a0=texture(uA,u); float d2e=texture(uDist,u).x;
  if(a0.x<=0.0&&d2e<=0.0){ bool far=true; for(int k=0;k<4;k++){ vec2 o=vec2(k==0?1:k==1?-1:0,k==2?1:k==3?-1:0)*uSimPx*2.0; if(texture(uA,u+o).x>0.0) far=false; } if(far){ oH=vec4(0); oC=vec4(0.8,0.7,0.5,0.6); oP=vec4(0); return; } }
  vec4 a=bic(uA,u),b=bic(uB,u),c=bic(uC,u); vec4 m=texture(uM,u);
  float T=b.x,st=S01(b.z),dry=S01(b.w),g=max(c.w,0.0); float H=max(0.0,a.x)*(1.0+g); float melted=smoothstep(29.0,42.0,T); float everHot=max(melted,smoothstep(0.02,0.2,st)); melted=mix(everHot,melted,step(st,0.02));
  vec2 pm=p-m.xy+vec2(uSkin.w*13.0,uSkin.w*7.0), pl=p-m.zw+vec2(uSkin.w*13.0,uSkin.w*7.0);
  float inner=smoothstep(0.0,0.5,d2e);
  // ---- raw dough: torn, lumpy, sugary
  float raw=1.0-everHot; float lumps=fbm2(pm*1.7,4)*0.085+abs(gn2(pm*vec2(3.1,2.6)+4.0))*0.045; float grain=(N3(vec3(pm*0.62,0.3)).g-0.5)*0.05+(N3(vec3(pm*1.9,0.7)).r-0.5)*0.022;
  float hd=H+raw*(lumps+grain)*smoothstep(0.05,0.5,H);
  // ---- melted body keeps a soft unevenness
  hd+=everHot*(fbm2(pl*0.95+7.0,3)*0.13+gn2(pl*2.3+1.0)*0.035)*smoothstep(0.12,0.7,H)*(0.6+0.4*st);
  // ---- crust
  float crust=smoothstep(0.05,0.35,dry); float e=max(0.0,c.z); vec2 wp=vec2(fbm2(pl*0.9+3.0,3),fbm2(pl*0.9+21.0,3))*0.55+vec2(gn2(pl*3.7),gn2(pl*3.7+9.0))*0.10; float eN=e*1.25*(0.65+0.9*S01(fbm2(pl*0.55+31.0,2)+0.5));
  vec3 k1=crackle(pl+wp,1.55,eN,0.135,0.0), k2=crackle(pl*1.03+wp*0.7,0.72,eN*0.72,0.062,17.0), k3=crackle(pl+wp*0.4,0.27,eN*0.62,0.018,41.0);
  float crackDepth=min(0.24,H*0.30); float crk=max(k1.x,k2.x*0.8); float thinK=smoothstep(0.18,0.55,H);
  float dome=smoothstep(0.0,0.45,k1.z)*0.050*S01(eN*0.9);
  hd+=crust*thinK*(dome+k1.y*0.030+k2.y*0.014-k1.x*crackDepth-k2.x*crackDepth*0.42-k3.x*0.018);
  // ---- it sighs and wrinkles as the steam leaves
  float fall=max(0.0,a.w-g); float ring=d2e+gn2(p*0.85+uSkin.w)*0.34+gn2(p*2.2+5.0)*0.10; float env=smoothstep(0.10,0.42,d2e)*(1.0-smoothstep(0.9+uBang*1.6,1.7+uBang*2.2,d2e)); float wv=sin(ring*mix(9.6,8.2,S01(uBang))); wv=sign(wv)*pow(abs(wv),0.75); float brk=0.45+0.55*S01(gn2(p*0.8+13.0)*1.6+0.5);
  hd+=wv*env*brk*min(0.13,(fall*0.26+uBang*0.055)*everHot)*thinK; hd-=smoothstep(0.7,2.4,d2e)*fall*0.13*everHot;
  // ---- pits where bubbles broke, fine grain everywhere
  vec2 pt1=dots2(pl*2.1+3.0,0.36*crust,0.12,0.42), pt2=dots2(pl*5.3+11.0,0.42*crust,0.14,0.46); float pit=pt1.x*0.062+pt2.x*0.030; hd-=pit*crust*thinK;
  float fz=(N3(vec3(pl*0.95,0.21)).g-0.5)*0.034+(N3(vec3(pl*2.6,0.53)).r-0.5)*0.017+(N3(vec3(pl*6.1,0.83)).r-0.5)*0.0085; hd+=everHot*fz*(0.35+0.65*crust)*smoothstep(0.06,0.3,H);
  // butter bubbling at the hot wet edge while it bakes
  float sizz=(1.0-uCool)*smoothstep(58.0,90.0,T)*(1.0-smoothstep(0.25,0.6,dry))*smoothstep(0.9,0.1,d2e); float bub=0.0; if(sizz>0.01){ vec2 bq=p*5.5; ivec2 bc=ivec2(floor(bq)); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ ivec2 cc=bc+ivec2(i,j); float ph=h21(cc); float tt=uTime*(0.5+ph)+ph*9.0; float life=fract(tt); vec2 o=h22(cc+ivec2(int(floor(tt))*7,3)); float r=0.38*sqrt(life)*step(life,0.86); float dd=length(vec2(cc)+o-bq); if(r>0.01) bub=max(bub,sqrt(max(0.0,1.0-dd*dd/(r*r)))*r); } hd+=bub*0.075*sizz; }
  // ---- chocolate
  vec4 ch=texture(uChunk,u); float sdc=ch.x+gn2(p*3.3+2.0)*0.045*everHot+gn2(p*9.0)*0.012*everHot; float mT=max(smoothstep(31.0,38.0,-ch.z),smoothstep(0.02,0.25,st)); sdc-=0.075*mT; float zt=-ch.y; float over=zt-hd+gn2(p*2.7+40.0)*0.10; float vis=smoothstep(-0.16,0.05,over)*step(ch.x,0.4);
  float lumpC=smoothstep(0.32,-0.12,ch.x)*(1.0-vis)*smoothstep(-0.75,-0.05,zt-hd); hd+=lumpC*0.10; // hidden pieces still push the skin up
  float cmask=smoothstep(0.022,-0.022,sdc)*vis; float rim=exp(-pow((sdc-0.055)/0.055,2.0))*vis; hd+=rim*mix(0.02,0.055,everHot)*smoothstep(0.1,0.4,H);
  float insideC=S01(-sdc/0.30); float solidTop=zt-0.10*smoothstep(-0.10,0.02,sdc)+(N3(vec3(p*0.8,ch.w)).r-0.5)*0.045+gn2(p*4.0+ch.w*30.0)*0.018; float pool=hd-0.055+0.125*sqrt(insideC+0.0004)+gn2(p*1.6+ch.w*20.0)*0.03*insideC; pool=mix(pool,zt,0.22*(1.0-0.5*mT));
  float hc=mix(solidTop,pool,mT); float hh=mix(hd,hc,cmask);
  float cov=smoothstep(0.012,0.05,H); hh=max(0.0,hh)*step(0.004,H);
  // ---------------------------------------------------------------- colour
  float relief=hd-H; float bn=c.x*(0.84+0.42*(fbm2(pl*1.3+50.0,3)+0.12))*(1.0+0.30*gn2(pl*3.4+60.0)); float expo=S01(c.x*3.0);
  bn+=expo*(relief*0.95+0.10*smoothstep(0.55,0.08,d2e)-0.055*smoothstep(0.5,1.6,d2e)); bn+=expo*0.16*(k1.y+k2.y*0.6)*crust; bn=max(0.0,bn);
  float inC=S01(k1.x*1.1+k2.x*0.7)*crust; float bIn=min(bn,c.x*0.30+0.03);
  vec3 lab=doughLab(mix(bn,bIn,inC),uSkin.x); lab.x+=raw*(gn2(pm*2.2)*2.2+(N3(vec3(pm*1.7,0.1)).g-0.5)*7.0); lab.x-=everHot*(1.0-crust)*5.0; lab.x+=(N3(vec3(pl*3.1,0.9)).r-0.5)*6.5*crust; lab.x-=S01(pit*14.0)*4.5*crust; lab.x-=inC*S01((k1.x-0.55)*2.0)*11.0;
  // toasted freckles
  float fr=dots2(pl*3.3+70.0,0.22,0.10,0.40).x*crust*expo; lab.x-=fr*5.0; lab.y+=fr*2.0;
  float stain=exp(-max(sdc,0.0)*15.0)*vis*mT*0.55; lab=mix(lab,vec3(30.0,13.0,17.0),stain*(1.0-cmask));
  vec3 alb=lab2lin(lab); float rough=mix(0.60,0.36,everHot*(1.0-crust)); float gloss=uSkin.y*S01(fbm2(pl*0.8+90.0,3)+0.62)*(1.0-inC); rough=mix(rough,mix(0.70,0.43,gloss),crust); rough=mix(rough,0.86,inC*0.9); rough+=S01(pit*10.0)*0.12; rough-=sizz*0.12;
  // chocolate: dark, satin when set, mirror-wet when molten
  vec3 cAlb=mix(vec3(0.058,0.026,0.0155),vec3(0.040,0.0165,0.0095),mT); cAlb*=0.88+0.35*N3(vec3(p*0.7,0.4)).r; float hot=smoothstep(31.0,39.0,T); float cR=mix(0.37,mix(0.30,0.15,hot),mT)+(N3(vec3(p*1.9,0.6)).g-0.5)*0.12; float crumb=dots2(p*7.0+5.0,0.05*mT,0.12,0.40).x; cAlb=mix(cAlb,alb,S01(crumb*3.0)*0.8); cR=mix(cR,0.8,S01(crumb*3.0));
  alb=mix(alb,cAlb,cmask); rough=mix(rough,cR,cmask);
  oH=vec4(hh,0,0,1); oC=vec4(alb,clamp(rough,0.05,1.0));
  float sss=mix(0.62,0.30,crust); sss=mix(sss,0.62,inC); sss*=1.0-0.75*S01(bn*0.8); sss=mix(sss,0.05,cmask);
  float wet=mix(everHot*(1.0-smoothstep(0.10,0.45,dry)),0.0,cmask); wet=max(wet,S01(0.30*everHot*smoothstep(0.7,0.0,d2e)*(1.0-0.6*uCool))*(1.0-cmask));
  oP=vec4(sss,wet,cmask,cov); }`;

const NRM_FS = `
#include <hash>
uniform sampler2D uH; uniform vec2 uTexel; uniform vec2 uCm; out vec4 o; // slopes, ao, cavity
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); ivec2 mx=textureSize(uH,0)-1;
  #define H(x,y) texelFetch(uH,clamp(c+ivec2(x,y),ivec2(0),mx),0).r
  float h=H(0,0); float gx=(H(1,0)-H(-1,0))*0.5+(H(1,1)-H(-1,1)+H(1,-1)-H(-1,-1))*0.25, gz=(H(0,1)-H(0,-1))*0.5+(H(1,1)-H(1,-1)+H(-1,1)-H(-1,-1))*0.25; vec2 s=vec2(gx/(2.0*uCm.x),gz/(2.0*uCm.y));
  float occ=0.0,cav=0.0; float a0=h21(c)*6.283; const int D=8; for(int i=0;i<D;i++){ float a=a0+float(i)*0.7853982; vec2 d=vec2(cos(a),sin(a)); float hz=0.0; for(int j=1;j<=5;j++){ float r=0.035*exp2(float(j)*0.92)*(0.75+0.5*h21(c+ivec2(i*7,j*13))); float q=textureLod(uH,uv+d*r/uCm*uTexel,0.0).r-h; hz=max(hz,q/length(vec2(r,q))*(1.0-r/1.3)); if(j<=2) cav+=q; } occ+=hz; }
  o=vec4(clamp(s,-12.0,12.0),clamp(1.0-occ/float(D)*1.05,0.06,1.0),cav); }`;

chunk('noisetex2', `uniform sampler3D uNoise; vec4 N3(vec3 p){ return textureLod(uNoise,p,0.0); }`);

/** The set of maps that describe one visible patch of food. */
export class SkinMaps {
  constructor(w, h) {
    this.w = w; this.h = h; const hf = caps.float32 && caps.linear32 ? 'r32f' : 'r16f';
    this.H = tex2D(w, h, hf); this.C = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: 6 }); this.P = tex2D(w, h, 'rgba8', { filter: 'mip', levels: 6 }); this.N = tex2D(w, h, 'rgba16f', { filter: 'mip', aniso: true, levels: 7 });
    this.f = fbo({ color: [this.H, this.C, this.P] }); this.fn = fbo({ color: [this.N] });
  }
  finish(cmW, cmH) { pass(DoughSkin.pn(), this.fn, { uH: this.H, uTexel: [1 / this.w, 1 / this.h], uCm: [cmW / this.w, cmH / this.h] }); genMips(this.N); genMips(this.C); genMips(this.P); }
  free() { [this.H, this.C, this.P, this.N].forEach(freeTex); freeFbo(this.f); freeFbo(this.fn); }
}

export class DoughSkin {
  static pn() { return DoughSkin._pn || (DoughSkin._pn = fullProgram('skin/normal', NRM_FS)); }
  constructor(sim) {
    this.sim = sim; this.p = fullProgram('skin/dough', SKIN); this.ps = fullProgram('skin/seed', SEED_FS); this.pj = fullProgram('skin/jump', JUMP_FS); this.pd = fullProgram('skin/dist', DIST_FS);
    const w = this.dw = sim.simW >> 1, h = this.dh = sim.simH >> 1; this.s = [0, 1].map(() => tex2D(w, h, 'rg16f', { filter: 'nearest' })); this.sf = this.s.map(t => fbo({ color: [t] })); this.dist = tex2D(w, h, 'r16f'); this.df = fbo({ color: [this.dist] });
    this.look = { tint: 0.35, gloss: 0.5, sparkle: 0.3, seed: 0.0 }; this.bang = 0; this.time = 0;
  }
  updateDistance() {
    const sim = this.sim, w = this.dw, h = this.dh; pass(this.ps, this.sf[0], { uA: sim.A }); let k = 0; for (let st = Math.max(w, h) >> 2; st >= 1; st >>= 1) { pass(this.pj, this.sf[1 - k], { uS: this.s[k], uStep: [st / w, st / h], uAsp: [TRAY_W, TRAY_D] }); k = 1 - k; } pass(this.pd, this.df, { uS: this.s[k], uAsp: [TRAY_W, TRAY_D] });
  }
  /** region: [cx, cz, w, d] in tray cm */
  paint(maps, region = [0, 0, TRAY_W, TRAY_D]) {
    const s = this.sim; pass(this.p, maps.f, { uA: s.A, uB: s.B, uC: s.C, uM: s.M, uChunk: s.chunkMap, uDist: this.dist, uSize: [TRAY_W, TRAY_D], uSimPx: [1 / s.simW, 1 / s.simH], uRegion: region, uTime: this.time, uBang: this.bang, uCool: s.cooling ? 1 : 0, uSkin: [this.look.tint, this.look.gloss, this.look.sparkle, this.look.seed] });
    maps.finish(region[2], region[3]);
  }
}
