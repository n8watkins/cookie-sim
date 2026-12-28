// pan.js: the pan goes quiet. A block of cold butter to press and play hockey with, until it melts, boils, and stops talking.
// It teaches the only rule of the game: noise is water leaving, and when it goes quiet the good part has started and does not last.
import { Station } from '../game/game.js';
import { Material, Item } from '../core/renderer.js';
import { Geo, Instances, sphere } from '../core/mesh.js';
import { tex2D, fbo, pass, fullProgram, bindFbo, gl, resetProgramCache } from '../core/gl.js';
import { m4, v3, quat, clamp, lerp, smooth, rng, noise1, TAU } from '../core/mathx.js';
import { Cook, Block, Liquid, BLOCK, QUIET, quietOf } from '../sim/butter.js';
import { PAN, PAN_ON, PAN_OFF, panRadius } from '../world/pan.js';
import { lookOf } from '../world/bowl.js';
import { Bits, Vapour } from '../world/bits.js';
import { RING } from '../world/layout.js';
export { QUIET, quietOf };

const PRINT = [576, 416]; // texels over the top of the block: about a ninth of a millimetre each
// a thumb going in: what is under it goes down, what was there comes up round it, and the skin leaves its whorl
const PRESS = `
#include <noise>
uniform sampler2D uOld; uniform vec4 uAt; uniform float uSeed; out vec4 o; // uAt: x z (cm) depth (cm) angle. out: height (cm), ridges, how much of the top has been touched
void main(){ vec4 b=textureLod(uOld,uv,0.0); vec2 p=(uv*2.0-1.0)*vec2(${BLOCK.hx.toFixed(2)},${BLOCK.hz.toFixed(2)}); float c=cos(uAt.w),s=sin(uAt.w); vec2 q=p-uAt.xy; q=vec2(q.x*c-q.y*s,q.x*s+q.y*c); q.x+=0.10*q.y*q.y; vec2 e=q/vec2(0.94,1.24); float w=dot(e,e)*(1.0+0.05*gn2(p*1.7+uSeed)); float bowl=0.50*pow(w,1.35); float D=uAt.z; float cut=D-bowl;
  float re=pow(max(D,1e-3)/0.50,1.0/2.7); float d=sqrt(w)-re; float an=atan(e.y,e.x); float lip=0.125*pow(D/0.55,1.2)*exp(-pow(max(d,0.0)/0.21,1.5))*(1.0+0.42*sin(an-0.7)+0.22*gn2(vec2(an*2.3,uSeed)))*smoothstep(-0.07,0.05,d); lip*=1.0-0.35*smoothstep(0.35,0.6,abs(gn2(p*4.0+uSeed*3.0)))*smoothstep(0.3,0.6,D);
  float h=b.r+lip; float ridge=b.g; float touched=b.b; if(-cut<h){ float in1=smoothstep(0.0,0.07,h+cut); vec2 k=q-vec2(0.05,-0.16); k+=0.050*vec2(gn2(k*2.1+uSeed),gn2(k*2.1+uSeed+9.0)); float low=smoothstep(0.05,1.0,k.y); vec2 kk=k*vec2(mix(1.10,0.62,low),mix(0.86,1.12,low)); float r=length(kk),th=atan(kk.y,kk.x); float ph=r/0.050*6.2832+th; float line=0.5+0.5*cos(ph); line=smoothstep(0.12,0.88,line); line*=1.0-0.55*smoothstep(0.42,0.62,gn2(k*5.5+uSeed*2.0)); float pr=smoothstep(0.02,0.14,cut)*(1.0-smoothstep(0.55,1.0,w)*0.75); ridge=mix(ridge,line*pr,in1); h=mix(h,-cut,in1); touched=max(touched,in1*smoothstep(0.0,0.1,cut)); } 
  o=vec4(h,ridge,touched,1.0); }`;
// the block: the shape is worked out here from a cube, so it can shrink, round over, slump and lean without a new mesh
const BLOCK_VERT = `
#include <noise>
uniform vec4 uB,uB2,uB3; uniform sampler2D uPrint; // uB: half x, half z, height, edge radius. uB2: corner radius, melted, lean x z. uB3: foot
vec2 plan(vec2 b,vec2 he,float cr,out vec2 nn){ vec2 a=abs(b)*he,sg=vec2(b.x<0.0?-1.0:1.0,b.y<0.0?-1.0:1.0); vec2 i=he-cr,d=a-i; if(d.x>0.0&&d.y>0.0){ float l=length(d); d*=max(d.x,d.y)/max(l,1e-5); a=i+d; nn=normalize(d)*sg; } else nn=(b.x*b.x>b.y*b.y?vec2(1,0):vec2(0,1))*sg; return a*sg; }
void vertex(inout vec3 p,inout vec3 n){ vec3 c=p; float H=uB.z,r=uB.w,cr=uB2.x,rb=min(r*0.45,H*0.3); vec2 nn; float rho=max(abs(c.x),abs(c.z)); vec3 P,N;
  const float K=0.84; if(c.y>0.999){ if(rho<K){ vec2 q=plan(c.xz/max(rho,1e-5),uB.xy-r,max(cr-r,0.02),nn)*(rho/K); P=vec3(q.x,H,q.y); N=vec3(0,1,0); } else { float f=(rho-K)/(1.0-K)*0.7854,sf=sin(f); vec2 q=plan(c.xz/rho,uB.xy-r*(1.0-sf),max(cr-r*(1.0-sf),0.02),nn); P=vec3(q.x,H-r+r*cos(f),q.y); N=vec3(nn.x*sf,cos(f),nn.y*sf); } }
  else { float y=c.y; float f=y>0.7?1.5708-(y-0.7)/0.3*0.7854:1.5708; float sf=sin(f); float g=y<-0.8?(-0.8-y)/0.2:0.0; float ins=r*(1.0-sf)+rb*(1.0-sqrt(max(0.0,1.0-g*g))); vec2 q=plan(c.xz,uB.xy-ins,max(cr-ins,0.02),nn); float yy=y>0.7?H-r+r*cos(f):y<-0.8?rb*(1.0-g):mix(rb,H-r,(y+0.8)/1.5); P=vec3(q.x,yy,q.y); N=normalize(vec3(nn.x*sf,cos(f)-g*0.8,nn.y*sf)); }
  vec2 nu=P.xz/uB.xy; float yh=P.y/max(H,1e-3),m=uB2.y; vec4 pr=textureLod(uPrint,clamp(nu,-0.97,0.97)*0.5+0.5,0.0); float keep=(1.0-0.5*m)*(1.0-smoothstep(0.60,0.93,m)); float dz=pr.r*keep; dz=max(dz,-0.62*H); float tp=smoothstep(0.25,0.9,N.y);
  vec4 bl=textureLod(uPrint,clamp(nu,-0.8,0.8)*0.5+0.5,0.0); P.y+=dz*tp; P.xz+=nn*0.17*max(-bl.r-0.12,0.0)*(1.0-tp)*smoothstep(0.1,0.8,yh);
  float crush=smoothstep(0.55,1.3,dot(abs(nu),vec2(1.0))-0.7)*smoothstep(0.55,1.0,yh)+0.5*smoothstep(0.9,1.0,yh)*(1.0-tp); float cn=gn2(P.xz*1.7+P.y*0.9+3.0); P-=N*crush*(0.05+0.10*max(cn,0.0))*min(1.0,H);
  float sag=gn2(P.xz*0.55+7.0)*0.55+gn2(vec2(P.x*0.8+P.z*0.7,P.y*0.7)+17.0)*0.45; P+=N*sag*(0.035+0.20*smoothstep(0.05,0.6,m))*min(1.0,H*0.7)*smoothstep(0.0,0.25,yh+0.05); P.xz*=1.0+uB3.x*(1.0-yh)*(1.0-yh); N=normalize(N+vec3(0,0.35*uB3.x*(1.0-yh)*4.0,0)*(1.0-tp)); P.xz+=uB2.zw*yh*yh; vAux=vec4(nu,tp,yh); p=P; n=N; }`;
const BLOCK_FRAG = `
uniform vec4 uB,uB2,uB3; uniform sampler2D uPrint; uniform float uTrem;
void surface(inout Surf s,in V v){ vec2 nu=v.aux.xy; float tp=smoothstep(0.35,0.75,v.aux.z),yh=v.aux.w,m=uB2.y; vec3 p=v.O; vec2 u=clamp(nu,-0.995,0.995)*0.5+0.5,e=1.0/vec2(${PRINT[0]}.0,${PRINT[1]}.0); vec4 pr=textureLod(uPrint,u,0.0); float keep=(1.0-0.5*m)*(1.0-smoothstep(0.60,0.93,m)),sharp=1.0-smoothstep(0.10,0.45,m);
  vec4 px=textureLod(uPrint,u+vec2(e.x,0),0.0),mx=textureLod(uPrint,u-vec2(e.x,0),0.0),pz=textureLod(uPrint,u+vec2(0,e.y),0.0),mz=textureLod(uPrint,u-vec2(0,e.y),0.0); vec2 cm=4.0*e*uB.xy; vec2 g=vec2(px.r-mx.r,pz.r-mz.r)/cm*keep,rg=vec2(px.g-mx.g,pz.g-mz.g)/cm*0.0125*sharp;
  // what the paper left: soft wrinkles and two straight folds. One end was cut: fine drag lines from the knife
  vec4 a=N3(p*0.10+0.3),b=N3(p*0.33+0.15),c=N3(p*1.1+0.7); float fold1=p.z*0.9+0.03*p.x+0.62+0.03*gn2(vec2(p.x*0.8,2.0)),fold2=p.x+0.05*p.z-2.05+0.03*gn2(vec2(p.z*0.9,5.0)); float cold=1.0-smoothstep(0.02,0.30,m); vec2 fg=vec2(0.0); float cr1=exp(-fold1*fold1/0.0012),cr2=exp(-fold2*fold2/0.0010); fg.y+=-fold1*cr1*7.0; fg.x+=-fold2*cr2*6.0; float cutf=smoothstep(0.75,0.95,v.N.x*step(0.0,nu.x))*(1.0-tp)*cold; 
  float e1=0.12; vec2 wr=vec2(gn2(p.xz*vec2(0.55,1.1)+vec2(e1,0))-gn2(p.xz*vec2(0.55,1.1)),gn2(p.xz*vec2(0.55,1.1)+vec2(0,e1))-gn2(p.xz*vec2(0.55,1.1)))/e1*0.045;
  float untouched=1.0-pr.b; vec2 G=(g+rg)+((fg*0.5+wr)*cold+vec2(c.r-0.5,c.g-0.5)*0.045*mix(1.0,0.4,1.0-cold))*untouched; vec3 Nt=normalize(vec3(-G.x,1.0,-G.y)+vec3(v.N.x,0.0,v.N.z)*0.0); mat3 M=mat3(uModel); vec3 No=normalize(transpose(M)*v.N);
  vec3 Ns=No+(vec3(b.r,b.g,c.r)-0.5)*vec3(0.10,0.16,0.10)*(1.0-0.5*m); if(cutf>0.0){ float st=N3(vec3(p.z*1.9,p.y*0.05,0.3)).r+0.5*N3(vec3(p.z*4.7,p.y*0.08,0.6)).g; float st2=N3(vec3((p.z+0.03)*1.9,p.y*0.05,0.3)).r+0.5*N3(vec3((p.z+0.03)*4.7,p.y*0.08,0.6)).g; Ns+=vec3(0,0,(st-st2)*0.9)*cutf; } float side=1.0-tp; float vf=(p.z*0.9+0.62); Ns.y+=0.0;
  float hf=abs(yh-0.62-0.03*gn2(p.xz*0.7))*uB.z; Ns.y+=(yh-0.62)*uB.z*exp(-hf*hf/0.0014)*5.0*side*cold*(1.0-cutf);
  vec3 N=normalize(mix(normalize(Ns),normalize(vec3(-G.x,1.0,-G.y)+vec3(No.x,0.0,No.z)*(1.0-smoothstep(0.75,1.0,No.y))*1.2),tp)); if(uTrem>0.0){ vec4 q=N3(p*0.8+F_jit.w*vec3(1.7,2.1,1.3)); N=normalize(N+(q.rgb-0.5)*0.22*uTrem*smoothstep(0.15,0.5,m)); }
  s.N=normalize(M*N); s.Nd=normalize(mix(s.N,v.N,0.35));
  // gloss comes from the outside in: edges and foot first, then the top
  float rim=max(max(abs(nu.x),abs(nu.y)),1.0-yh*0.9); float wet=smoothstep(0.0,0.22,m*2.4-(1.0-rim)*0.9+0.22*(a.r-0.5)+0.02); wet=max(wet,smoothstep(0.10,0.0,yh)*smoothstep(0.0,0.02,m));
  vec3 col=mix(vec3(0.90,0.735,0.350),vec3(0.93,0.80,0.445),0.5*a.r+0.35*b.g); col*=0.97+0.06*c.r; col=mix(col,col*vec3(0.985,0.94,0.80),wet*0.55+0.35*pr.b*0.4); col=mix(col,col*vec3(0.97,0.90,0.72),smoothstep(0.25,0.0,yh)*0.5); col=mix(col,col*0.96,(cr1+cr2)*cold*tp*0.6*untouched);
  s.albedo=col; s.sss=vec3(0.42,0.34,0.17); s.powder=0.25*(1.0-wet); s.rough=mix(0.50+0.14*(b.r-0.5)-0.10*cutf-0.09*pr.b,0.13+0.06*b.r,wet); s.spec=mix(0.42,0.5,wet); s.sheen=0.0; s.micro=1.0-0.45*smoothstep(0.05,0.5,-pr.r*tp)*sharp; s.ao=(1.0-0.72*smoothstep(0.0,0.50,-pr.r*tp))*mix(0.62,1.0,smoothstep(0.0,0.22,yh)); s.ao*=1.0-0.18*sharp*pr.b*(1.0-pr.g); s.coat=wet*0.6; s.coatRough=0.07; s.coatN=normalize(mix(s.N,v.N,0.3)); float ed=smoothstep(0.62,1.0,max(abs(nu.x),abs(nu.y)))*smoothstep(0.5,1.0,yh); s.thin=0.20*ed+0.5*smoothstep(0.6,0.95,m); s.thinCol=vec3(0.95,0.70,0.24); }`;
// bubbles you can see one by one: a film with a bright rim and a window in it
const DOME = `
uniform vec3 uTint,uFoamCol; uniform float uMilk;
void surface(inout Surf s,in V v){ vec3 V=normalize(F_cam.xyz-v.P); float nv=abs(dot(s.N,V)); float fr=0.04+0.96*pow(1.0-nv,4.0); float rim=smoothstep(0.62,0.08,nv); vec3 body=mix(vec3(0.90,0.80,0.46),uFoamCol*1.05,uMilk); vec3 L=shIrr(vec3(0,1,0)); vec3 R=reflect(-V,s.N); float al=clamp(rim*0.62+0.10+0.12*uMilk,0.0,1.0)*v.inst.x; s.albedo=body*al; s.rough=0.06; s.spec=0.5*v.inst.x; s.sss=vec3(0.3)*v.inst.x; s.Nd=normalize(s.N+vec3(0,0.6,0)); s.alpha=al; }`;
const DROP = `uniform vec3 uTint; void surface(inout Surf s,in V v){ s.albedo=vec3(0.80,0.78,0.70)*exp(-uTint*0.16); s.rough=0.08; s.spec=0.5; s.sss=vec3(0.4,0.3,0.1); }`;

const RING_SHOT = { yaw: 0.36, pitch: 0.80, dist: 36, w: 17.4, h: 11.4, ap: 0.34, ex: 0.74, rise: 0.0 };
const HOVER = 1.65;      // how high it is carried, above where it stood
export class Pan extends Station {
  build() {
    this.calm = 5; this.margin = 0.27; /* seconds to watch it darken on the plate before the lens goes to look for the bowl, and how far in from the edge that comes */ const g = this.g; this.about = 'A block of butter in a white pan over the flame. Press it, or drag the pan about. When it stops crackling, drag the pan to the left, off the fire.'; this.handle = () => this.block.gone ? v3.add(this.at, [2, 1, 2]) : v3.add(this.at, [this.block.x, this.block.h, this.block.z]);
    this.cook = new Cook(0.5); this.block = new Block(); this.liquid = new Liquid(g.quality); this.at = PAN_ON.slice(); this.vel = [0, 0, 0]; this.acc = [0, 0]; this.R = rng(1); this.live = false;
    // a cube with five faces, finer toward its edges
    const N = 60, q = new Geo(), t = i => { const x = i / N * 2 - 1; return Math.sign(x) * (1 - Math.pow(1 - Math.abs(x), 1.25)); }; const face = f => { const b = q.n; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) q.vert(f(t(i), t(j)), [0, 1, 0]); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = b + j * (N + 1) + i; q.quad(a, a + N + 1, a + N + 2, a + 1); } };
    face((a, b) => [a, 1, b]); face((a, b) => [a, -b, 1]); face((a, b) => [-a, -b, -1]); face((a, b) => [1, -b, -a]); face((a, b) => [-1, -b, a]);
    this.prints = [0, 1].map(() => { const x = tex2D(PRINT[0], PRINT[1], 'rgba16f'); return { t: x, f: fbo({ color: [x] }) }; }); this.pressP = fullProgram('butter/press', PRESS);
    this.bm = new Material('butterblock', BLOCK_FRAG, { vert: BLOCK_VERT, noEnv: true, uniforms: { uB: [3.2, 2.3, 3.3, 0.1], uB2: [0.1, 0, 0, 0], uB3: [0, 0, 0, 0], uTrem: 0, uPrint: this.prints[0].t } }); this.blockItem = this.add(new Item(q.build(), this.bm, { name: 'butterblock' }));
    const dome = new Geo(), A = 16, B = 6; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const e = j / B * 1.38, a = i / A * TAU, n = [Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)]; dome.vert([n[0], n[1] - 0.16, n[2]], n); } for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i; dome.quad(a, a + 1, a + A + 2, a + A + 1); }
    const dm = dome.build(); this.domes = new Instances(dm, 64); this.domeMat = new Material('butterbubble', DOME, { blend: 'premul', uniforms: { uTint: [0.1, 0.3, 1.2], uFoamCol: [0.8, 0.7, 0.5], uMilk: 0 } }); this.domeItem = this.add(new Item(dm, this.domeMat, { name: 'butterbubble', instances: this.domes, order: 3 })); this.bubbles = [];
    this.dropMat = new Material('butterdrop', DROP, { uniforms: { uTint: [0.1, 0.3, 1.2] } }); this.spit = new Bits(this, { max: 46, geos: [sphere(1, 8, 6)], mat: this.dropMat, r: 0.5, bounce: 0, slide: 1, name: 'spit', shadow: false }); this.spit.ground = (x, z) => { const r = Math.hypot(x, z); return r < 8.9 ? PAN.floor + 0.3 : r < PAN.r1 ? PAN.floor + 3.88 * Math.pow((r - PAN.r0) / (PAN.r1 - PAN.r0), 1.613) : -200; }; this.spit.hit = (b) => { const r = Math.hypot(b.p[0], b.p[2]); if (r < 8.95 || r > PAN.r1) return 'gone'; b.s *= 1.15; return 'stick'; };
    this.steam = new Vapour(this, { max: 34, thick: 1, name: 'pansteam', curl: 5 }); this.smoke = new Vapour(this, { max: 16, thick: 1, name: 'pansmoke', curl: 4 });
  }
  begin(batch) {
    this.R = rng((batch.seed ^ 0x9a4) >>> 0); this.cook = new Cook(batch.fire, batch.seed ^ 0x77); this.block.reset(); this.live = false; this.where = 'ring'; this.at = PAN_ON.slice(); this.vel = [0, 0, 0]; this.pv = [0, 0]; this.acc = [0, 0]; this.tip = 0; this.jolt = 0; this.jv = 0; this.held = null; this.swirl = 0; this.press = null; this.printAt = [0, 0, 0]; this.bubbles = []; this.domes.count = 0; this.spit.clear(); this.steam.clear(); this.smoke.clear(); this.ready = false; this.plateFor = 0; this.leftAt = null; this.mlWas = 0; this.idles = 0; this.shotAt = null; this.kickA = [0, 0]; this.kickT = 0; this.puffT = 0; this.lastPop = 0;
    for (const p of this.prints) { bindFbo(p.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); } gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.bm.uniforms.uPrint = this.prints[0].t; this.liquid.clear(); const p = this.g.pan; p.fill(0); p.lend(this.liquid, false); p.visible(true); p.place(PAN_ON); this.blockItem.visible = true; this.pose(); batch.butter.print = [0, 0, 0];
  }
  enter(from) {
    const g = this.g; if (this.cook.fire !== g.batch.fire) this.cook = new Cook(g.batch.fire, g.batch.seed ^ 0x77); this.live = true; this.ready = false; this.lens(1.6, true); g.setDay(g.batch.day, { center: [RING[0], 4, RING[2]], extent: 15 }); g.audio.room.at('hob'); g.hood(0.30); this.p0 = g.r.points.slice(0, 2).map(p => ({ ...p })); Object.assign(g.r.points[1], { pos: [40, 42, -52], color: [1900, 1650, 1200], radius: 15 }); this.lightK = from === 'knob' ? 0 : 1; // the open window as a lamp: what gives everything wet its long soft highlight
    g.pan.lend(this.liquid, true); g.relight(); this.lightUp(0);
  }
  /** Coming from the knob, the light arrives with the lens. The room was photographed with it full on. */
  lightUp(dt) { if (this.lightK >= 1) return; const g = this.g, k = smooth(0, 1, this.lightK = Math.min(1, this.lightK + dt / 1.2)); g.hood(0.30 * k); g.r.points[1].color = [3300 * k, 2950 * k, 2300 * k]; }
  leave(to) {
    const g = this.g, b = g.batch.butter; this.held = this.press = null; while (this.cook.heat > 0.02 && this.where === 'plate') this.cook.step(0.1, 0); b.brown = +this.cook.brown.toFixed(3); if (this.leftAt === null) b.quiet = this.cook.quietFor; this.live = false; this.rest();
    for (const i of [0, 1]) Object.assign(g.r.points[i], this.p0 ? this.p0[i] : { color: [0, 0, 0] }); this.steam.clear(); this.smoke.clear();
  }
  /** The pan on its plate, at rest, drawn by the pan itself. */
  rest() { const g = this.g, b = g.batch.butter; this.block.size(1); this.blockItem.visible = false; this.bubbles = []; this.domes.count = 0; this.spit.clear(); this.where = 'plate'; this.at = PAN_OFF.slice(); g.pan.place(PAN_OFF); g.pan.lend(this.liquid, false); const u = g.pan.look; u.uBoil = u.uTrem = u.uCloud = 0; u.uLace = 1; u.uBlk2 = [1, 0, 0, 0]; const t = lookOf(b.brown).tint; g.pan.colour(b.brown, t); g.pan.fill(82, t); }
  settle(batch) { super.settle(batch); this.liquid.rest(82, 0.62, 1); this.rest(); }

  // ---------------------------------------------------------------- the lens
  lens(sec, cut) {
    const g = this.g, on = this.where === 'plate' ? 'plate' : 'ring'; if (this.shotAt === on) return; this.shotAt = on; const a = on === 'plate' ? PAN_OFF : PAN_ON; g.cam.to(on === 'plate' ? { ...RING_SHOT, at: [a[0] - 1.6, a[1] + 0.9, a[2] - 0.4], w: 20.5, h: 13.2, dist: 39, focus: [a[0], a[1] + 0.6, a[2]], ex: 0.74 } : { ...RING_SHOT, at: [a[0] - 1.7, a[1] + 0.9, a[2] - 0.75], w: 19.6, focus: [a[0], a[1] + 1.6, a[2] + 0.9] }, sec);
    if (on === 'plate') g.setDay(g.batch.day, { center: [a[0], 3, a[2]], extent: 15 }); else if (!cut) g.setDay(g.batch.day, { center: [a[0], 4, a[2]], extent: 15 });
  }

  // ---------------------------------------------------------------- the finger
  /** Where on the block a finger lands: block cm, or null. A small lens of butter is generous about being hit. */
  _onBlock(f) {
    const b = this.block; if (b.gone || this.where === 'glide') return null; const slack = 0.25 + 22 * this.g.cam.cmPerPx * smooth(0.5, 0.1, b.f); for (const k of [1, 0.55, 0.15]) { const p = f.onY(this.at[1] + PAN.floor + b.h * k); if (!p) continue; const [x, z] = b.local(p[0] - this.at[0], p[2] - this.at[2]); if (Math.abs(x) < b.hx + slack && Math.abs(z) < b.hz + slack) { const q = f.onY(this.at[1] + PAN.floor + b.h); return { x: clamp(x, -b.hx * 0.72, b.hx * 0.72), z: clamp(z, -b.hz * 0.66, b.hz * 0.66), from: [q[0] - this.at[0], q[2] - this.at[2]] }; } } return null;
  }
  down(f) {
    if (!this.live) return; this.idles = 0; const h = this._onBlock(f);
    if (h) { // butter: it gives in this very frame
      const b = this.block; this.press = { lx: h.x, lz: h.z, D: 0.13, from: h.from, home: [b.x + (h.x * Math.cos(b.yaw) + h.z * Math.sin(b.yaw)), b.z + (-h.x * Math.sin(b.yaw) + h.z * Math.cos(b.yaw))], x: 0, z: 0, seed: this.R.range(0, 50), ang: 0.36 - b.yaw + this.R.range(-0.12, 0.12) - 0.25 }; this.press.x = this.press.home[0]; this.press.z = this.press.home[1]; this._stamp(); this.g.audio.pan.press(0.4); return; }
    const p = f.onY(this.at[1] + 1); if (!p) return; this.lean = 0; this.held = { p0: p, at0: this.at.slice(), was: this.where, tap: true }; if (this.where === 'glide') { this.where = 'carry'; } this._nudge((p[0] - this.at[0]) * 22, (p[2] - this.at[2]) * 22, 0.045); this.jv -= 1.2;
  }
  move(f) { if (!this.live) { return; } if (this.press) { const q = f.onY(this.at[1] + PAN.floor + this.block.h); if (q) { this.press.x = this.press.home[0] + q[0] - this.at[0] - this.press.from[0]; this.press.z = this.press.home[1] + q[2] - this.at[2] - this.press.from[1]; } } else if (!this.held) this.down(f); if (this.held && f.travel > 9) this.held.tap = false; }
  up(f) {
    if (!this.live) return; if (this.press) { const p = this.press, b = this.block, d = clamp(p.D / 0.55, 0, 1); if (d >= (this.printAt[2] || 0) * 0.6) this.printAt = [+(p.lx / b.hx).toFixed(3), +(p.lz / b.hz).toFixed(3), +d.toFixed(3)]; this.g.batch.butter.print = this.printAt; this.prints.reverse(); this.press = null; return; }
    const h = this.held; if (!h) return; this.held = null; const dx = this.at[0] - PAN_ON[0];
    if (this.where === 'plate') { if (this.ready && (h.tap || this.at[0] < PAN_OFF[0] - 0.8)) return void this.g.go(this.next); this.where = 'plate'; }
    else if (this.where === 'carry') { const back = h.was === 'plate', gone = this.at[0] - PAN_OFF[0]; this.to = back ? (gone > 5 ? 'ring' : 'plate') : (dx < -6.6 || (dx < -4.6 && f.vx < -350) ? 'plate' : 'ring'); this.where = 'glide'; }
  }
  _nudge(x, z, sec) { this.kickA = [x, z]; this.kickT = sec; }
  _stamp() { const p = this.press, k = this.block; if (!p) return; resetProgramCache(); pass(this.pressP, this.prints[1].f, { uOld: this.prints[0].t, uAt: [p.lx / k.hx * BLOCK.hx, p.lz / k.hz * BLOCK.hz, p.D, p.ang], uSeed: p.seed }); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.bm.uniforms.uPrint = this.prints[1].t; }

  // ---------------------------------------------------------------- the pan in the hand
  /** Moves the pan. Heavy past 3 cm; to the left it gives way there, comes up over the iron and is yours. */
  _carry(dt) {
    const f = this.g.finger, A = PAN_ON, B = PAN_OFF, was = this.at.slice(), h = this.held; let x = this.at[0], y = this.at[1], z = this.at[2]; const heavy = (d, m, s) => { const a = Math.abs(d); return Math.sign(d) * (a < m ? a : m + s * (1 - Math.exp(-(a - m) / (s * 2.2)))); }, ez = (t, half) => 1 - Math.pow(0.5, dt / half);
    const over = X => { const k = (X - B[0]) / (A[0] - B[0]); return lerp(B[1] + 0.9, A[1] + HOVER, smooth(0.42, 0.62, k)); };
    if (h) { const p = f.onY(h.at0[1] + 1) || h.p0, dx = p[0] - h.p0[0], dz = p[2] - h.p0[2];
      if (this.where === 'ring') { const wx = h.at0[0] - A[0] + dx, wz = h.at0[2] - A[2] + dz, l = Math.hypot(wx, wz), k = l > 1e-4 ? heavy(l, 3, 1.1) / l : 1; x = lerp(x, A[0] + wx * k, ez(0, 0.011)); z = lerp(z, A[2] + wz * k, ez(0, 0.011)); if (wx < -4.7 && -wx > Math.abs(wz) * 0.9) { this.where = 'carry'; this.lifted = 0; this.g.audio.pan.lift(0.7); this.g.buzz(12); } y = lerp(y, A[1] + 0.35 * smooth(3.2, 4.7, -wx), ez(0, 0.03)); }
      else if (this.where === 'plate') { const wx = dx, wz = dz; x = lerp(x, h.at0[0] + heavy(wx, 1.0, 0.9), ez(0, 0.012)); z = lerp(z, h.at0[2] + heavy(wz, 0.7, 0.6), ez(0, 0.012)); if (wx > 3.2) { this.where = 'carry'; this.ready = false; this.g.audio.pan.lift(0.6); this.g.buzz(10); } }
      else { const X = clamp(h.at0[0] + dx, B[0] - 1.5, A[0] + 3), Z = clamp(h.at0[2] + dz * 0.45, A[2] - 5, A[2] + 4); x = lerp(x, X, ez(0, 0.035)); z = lerp(z, Z, ez(0, 0.035)); y = lerp(y, over(x), ez(0, 0.055)); }
    } else if (this.where === 'glide') { const T = this.to === 'plate' ? B : A, w = TAU * 0.62, n = Math.ceil(dt / 0.004), s = dt / n, v = this.vel; let vx = v[0], vz = v[2]; for (let i = 0; i < n; i++) { vx += (w * w * (T[0] - x) - 2 * w * 0.95 * vx) * s; vz += (w * w * (T[2] - z) - 2 * w * vz) * s; x += vx * s; z += vz * s; } const near = Math.abs(T[0] - x) < 0.55 && Math.abs(vx) < 9; if (near) { this.drop = (this.drop || 0) - 260 * dt; y += this.drop * dt; x = lerp(x, T[0], ez(0, 0.05)); z = lerp(z, T[2], ez(0, 0.05)); if (y <= T[1]) { y = T[1]; this._set(this.to, Math.min(1, -this.drop / 55)); } } else { this.drop = 0; y = lerp(y, over(x), ez(0, 0.06)); } }
    else { const T = this.where === 'plate' ? B : A; x = lerp(x, T[0] + clamp(x - T[0], -1.6, 1.6), ez(0, 0.08)); y = lerp(y, T[1], ez(0, 0.02)); if (this.lean > 0) { this.lean -= dt; x = this.lean0 - 1.5 * Math.sin(Math.PI * smooth(0, 1, 1 - this.lean / 0.9)); } if (this.where === 'ring') { const d = Math.hypot(x - A[0], z - A[2]); if (d > 2.2) { const k = lerp(1, 2.2 / d, ez(0, 0.09)); x = A[0] + (x - A[0]) * k; z = A[2] + (z - A[2]) * k; } } }
    this.at = [x, y, z]; this.vel = [0, 1, 2].map(i => (this.at[i] - was[i]) / dt); const ax = (this.vel[0] - this.pv[0]) / dt, az = (this.vel[2] - this.pv[1]) / dt; this.pv = [this.vel[0], this.vel[2]]; const k = 1 - Math.exp(-dt / 0.022); this.acc[0] += (clamp(ax, -2600, 2600) - this.acc[0]) * k; this.acc[1] += (clamp(az, -2600, 2600) - this.acc[1]) * k;
    const sp = Math.hypot(this.vel[0], this.vel[2]); if (sp > 0.6 && (this.where === 'ring' || this.where === 'plate')) this.g.audio.pan.slide(sp);
    // going round and round: how fast the hand turns
    const v2 = sp * sp, om = v2 > 9 ? clamp((this.vel[2] * -this.acc[0] + this.vel[0] * this.acc[1]) / (v2 + 25), -14, 14) : 0; const tgt = om * 0.52 * smooth(3, 11, sp); if (Math.abs(tgt) > 0.3) this.swirl += (tgt - this.swirl) * (1 - Math.exp(-dt / 0.24)); else this.swirl *= Math.exp(-dt / 0.75); if (Math.abs(this.swirl) < 0.02) this.swirl = 0;
    this.jv += (-this.jolt * 1500 - this.jv * 26) * dt; this.jolt += this.jv * dt; const lift = clamp((y - (x > 62 ? A[1] : B[1])) / HOVER, 0, 1); this.tip += ((this.where === 'carry' || this.where === 'glide' ? 0.010 * lift + clamp(-this.acc[0] * 0.00007, -0.012, 0.012) : 0) - this.tip) * ez(0, 0.07);
  }
  _set(where, k) { const g = this.g; this.where = where; this.drop = 0; this.jv -= 9 * k; this._nudge(120 * k, 60 * k, 0.03); g.audio.pan.knock(0.35 + 0.5 * k); g.buzz(18); g.cam.shake = Math.max(g.cam.shake, 0.05 * k); this.vel = [0, 0, 0]; this.pv = [0, 0]; this.plateFor = 0; this.lens(where === 'plate' ? 1.5 : 1.3); if (where === 'plate') g.tell('The pan stands on the cold plate. It goes on darkening for a moment.'); }

  // ---------------------------------------------------------------- every frame
  update(dt, active) {
    if (!this.live) return; const g = this.g, c = this.cook, b = this.block, F = this.liquid, pan = g.pan, u = pan.look; this._carry(dt); const at = this.at, onFlame = clamp(1 - Math.hypot(at[0] - PAN_ON[0], at[2] - PAN_ON[2]) / 9, 0, 1) * clamp(1 - (at[1] - PAN_ON[1]) / 5, 0, 1), on = this.where === 'ring' ? 1 : onFlame > 0.45 ? onFlame : 0;
    if (this.where !== 'ring' && this.leftAt === null && on < 0.6) { this.leftAt = c.quietFor; g.batch.butter.quiet = +c.quietFor.toFixed(2); } if (this.where === 'ring') this.leftAt = null;
    const bursts = c.step(dt, on), melt = c.melt; g.batch.butter.brown = +c.brown.toFixed(3); b.size(melt); if (c.still !== this.wasStill) { this.wasStill = c.still; if (c.still && c.s > 6) g.tell(this.where === 'ring' ? 'It has gone quiet. The butter is browning.' : 'It has gone quiet.'); }
    // the block, pushed by the pan under it or by a thumb in it
    if (this.kickT > 0) this.kickT -= dt; const kx = this.kickT > 0 ? this.kickA[0] : 0, kz = this.kickT > 0 ? this.kickA[1] : 0; if (this.press) { const p = this.press, soft = 0.55 + 0.35 * smooth(0.05, 0.4, melt); const D0 = p.D; p.D += (Math.min(soft, b.h * 0.6) - p.D) * (1 - Math.exp(-dt / 0.17)); if (Math.abs(p.D - D0) > 1e-4) { this._stamp(); g.audio.pan.press(clamp((p.D - D0) / dt * 0.3, 0, 1) * 0.25); } if (b.f < 0.05) { this.press = null; } }
    const hit = b.step(dt, this.acc[0], this.acc[1], panRadius(PAN.floor + Math.min(0.5, b.h * 0.5)), this.press); if (hit && hit.v > 2.5) { const k = clamp(hit.v / 55, 0.05, 1); g.audio.pan.bump(k, this.sx([hit.x, 0, hit.z])); if (hit.v > 14) g.buzz(8); this.jv += k * 1.2; this._nudge(-hit.nx * -140 * k, -hit.nz * -140 * k, 0.03); }
    // the pool
    const ml = c.ml, add = Math.max(0, melt * 95 - this.mlWas); this.mlWas = melt * 95; const g0 = 800, tx = -Math.sin(this.tip) * g0, tr = c.tremble, slop = this.where === 'carry' || this.where === 'glide' ? 0.34 : 0.62; /* lifted, the hand evens it out: nobody should see bare enamel just when they judge the colour */ F.step(dt, { ax: -this.acc[0] * slop + kx + tx, az: -this.acc[1] * slop + kz, swirl: this.swirl, block: b, melt: add, ml: b.f > 0.35 ? 0 : ml, foam: c.foam, heal: lerp(0.70, 0.55, smooth(26, 30, c.s)), tear: 1.7, churn: c.tremble, t: g.t, solids: c.solids });
    pan.place([at[0], at[1] + this.jolt * 0.12 + (tr > 0.3 ? (this.R() - 0.5) * 0.006 * tr : 0), at[2]], 0, Math.abs(this.tip), this.tip >= 0 ? Math.PI : 0); pan.lend(F, true); const brown = c.brown, tint = lookOf(brown).tint; pan.colour(brown, tint); if (brown < 0.02) { const k = c.solids * 0.5; u.uFleckCol = u.uFleckCol.map((x, i) => lerp(x, [0.62, 0.42, 0.18][i], k)); }
    u.uBoil = c.boil; u.uTrem = tr; u.uLace = c.lace; u.uCloud = 0.80 * (1 - c.clear) * (1 - 0.5 * c.boil); const seen = !b.gone; u.uBlk = seen ? [b.x, b.z, b.hx, b.hz] : [0, 0, 0, 0]; u.uBlk2 = seen ? [Math.cos(b.yaw), Math.sin(b.yaw), b.corner, b.h] : [1, 0, 0, 0]; if (Math.abs(this.swirl) > 0.2 && ml > 20) g.audio.pan.swirl(clamp(Math.abs(this.swirl) / 5, 0, 1));
    this.pose(); this.bubble(dt, bursts); this.air(dt); if (!c.still) g.audio.pan.boil({ level: c.level, pops: c.pops, foam: c.fizz, hiss: c.hiss });
    g.r.points[1].pos = [at[0] - 33, 42, -52]; /* the window's shine keeps its place on the butter, or carrying the pan slides it under a white veil */ const fi = g.batch.fire, P = g.r.points[0]; P.pos = [RING[0], 2.4, RING[2]]; P.radius = 3.5; const fl = (0.9 + 0.1 * noise1(g.t * 9, 3)) * (6 + 16 * fi); P.color = [0.10 * fl, 0.26 * fl, 1.0 * fl]; this.lightUp(dt);
    // a tick now and then once it burns, and while the iron cools
    if ((brown > 1.32 && this.where === 'ring') || (this.where === 'plate' && this.plateFor < 9)) { this.tickT = (this.tickT ?? 1) - dt; if (this.tickT <= 0) { g.audio.pan.tick(this.where === 'plate' ? 0.35 : 0.2); this.tickT = this.R.range(0.7, 2.4); } }
    if (this.where === 'plate' && !this.held) { this.plateFor += dt; this.ready = c.still && b.gone && this.plateFor > 0.25; } else if (this.where !== 'plate') this.ready = false;
  }
  sx(l) { const g = this.g, p = m4.point(g.pan.model, l); return clamp(g.r.project(p, g.w, g.h)[0] / g.w * 2 - 1, -1, 1); }
  /** Put the block where its numbers say. */
  pose() { const b = this.block, u = this.bm.uniforms; this.blockItem.visible = !b.gone; if (b.gone) return; const m = 1 - b.f; u.uB = [b.hx, b.hz, b.h, b.r]; u.uB2 = [b.corner, m, b.lean[0], b.lean[1]]; u.uB3 = [0.10 * smooth(0.02, 0.35, m) + 0.10 * smooth(0.5, 0.9, m), 0, 0, 0]; u.uTrem = this.live ? this.cook.tremble : 0; this.blockItem.model = m4.mul(this.g.pan.model, m4.trs([b.x, PAN.floor + 0.004, b.z], quat.axis([0, 1, 0], b.yaw))); this.blockItem.bound = [this.at[0], this.at[1] + 2, this.at[2], 11]; }
  /** Bubbles that can be seen one at a time. Every pop you hear is one of these going. */
  bubble(dt, bursts) {
    const c = this.cook, L = this.bubbles, R = this.R, b = this.block, foamy = smooth(15, 19, c.s), reach = b.gone ? 8.5 : Math.min(8.5, 2.6 + Math.sqrt(c.ml / 1.0)); const spot = () => { for (let i = 0; i < 8; i++) { const a = R() * TAU, r = Math.sqrt(R()) * reach, x = Math.cos(a) * r, z = Math.sin(a) * r; if (b.gone) return [x, z]; const [lx, lz] = b.local(x, z); if (Math.abs(lx) > b.hx + 0.2 || Math.abs(lz) > b.hz + 0.2) return [x, z]; } return null; };
    const born = (life) => { const p = spot(); if (!p) return null; const e = { x: p[0], z: p[1], r: lerp(0.075, 0.15, Math.pow(R(), 2)) * (1 + 0.75 * foamy * R()), age: 0, life: life || R.range(0.35, 1.3) * (1 + 0.6 * foamy) }; L.push(e); return e; };
    const want = Math.min(56, c.pops * lerp(1.7, 1.5, foamy) + (c.pops > 0.05 ? foamy * 1.2 : 0)); if (L.length < want && c.wet > 0) for (let i = 0; i < 4 && L.length < want; i++) born();
    for (const e of L) e.age += dt; for (let i = 0; i < bursts; i++) { let e = L.reduce((a, x) => !a || x.age / x.life > a.age / a.life ? x : a, null); if (!e) e = born(0.1); if (!e) break; L.splice(L.indexOf(e), 1); this.g.audio.pan.pop(clamp(e.r / 0.26, 0.15, 1), this.sx([e.x, 0.5, e.z])); this.lastPop = this.g.t; if (foamy > 0.3) this.liquid.hole(e.x, e.z, e.r * 2.1, 26, 0.10); if (R() < 0.20 + 0.15 * foamy && this.spit.list.length < 40) { const n = 1 + (R() < 0.3 ? 1 : 0); for (let k = 0; k < n; k++) { const a = R() * TAU, s = R.range(6, 30); this.spit.spawn({ p: [e.x, 0.8, e.z], v: [Math.cos(a) * s, R.range(45, 95), Math.sin(a) * s], s: R.range(0.022, 0.05) }); } } }
    if (c.still) for (let i = L.length - 1; i >= 0; i--) if (L[i].age > L[i].life) L.splice(i, 1); const top = PAN.floor + 0.02 + (b.gone || c.ml > 60 ? c.ml / 238 : 0.16); L.forEach((e, i) => { const k = Math.min(1, e.age / (e.life * 0.8)), s = e.r * (0.25 + 0.75 * Math.pow(k, 0.45)) * (1 + 0.035 * Math.sin(this.g.t * 60 + i * 2.1) * c.tremble), q = lerp(1, 0.7, 0); this.domes.set(i, [e.x, top + 0.03 * foamy, e.z], s, [0, 0, 0, 1], [smooth(0, 0.15, k) * q, k, e.r, 0]); }); this.domes.upload(L.length); this.domeItem.visible = L.length > 0; this.domeItem.model = this.g.pan.model; this.domeMat.uniforms.uMilk = foamy; const t = this.g.pan.look; this.domeMat.uniforms.uTint = this.dropMat.uniforms.uTint = t.uTint; this.domeMat.uniforms.uFoamCol = t.uFoamCol;
    for (const it of this.spit.items) it.model = this.g.pan.model; this.spit.update(dt); this.spit.items[0].visible = this.spit.list.length > 0;
  }
  air(dt) { const c = this.cook, R = this.R, at = this.at; const st = c.s >= 28 ? 0 : Math.max(0.25 * smooth(3, 7, c.s), smooth(6, 12, c.s)) * (1 - 0.75 * smooth(17, 27, c.s)) * c.wet; this.puffT -= dt * st; if (st > 0.02 && this.puffT <= 0) { this.puffT = 0.13; const a = R() * TAU, r = Math.sqrt(R()) * 7; this.steam.puff({ p: [at[0] + Math.cos(a) * r, at[1] + 1.2, at[2] + Math.sin(a) * r - 1], v: [1.5, R.range(9, 15), -2], size: R.range(1.4, 2.6), grow: 2.6, life: R.range(1.3, 2.1), a: 0.10 * (0.4 + st) }); }
    const sm = smooth(1.28, 1.7, c.brown); this.smokeT = (this.smokeT || 0) - dt * sm; if (sm > 0 && this.smokeT <= 0) { this.smokeT = 0.3; const a = R() * TAU, r = R() * 6; this.smoke.puff({ p: [at[0] + Math.cos(a) * r, at[1] + 1, at[2] + Math.sin(a) * r], v: [2, 7, -1], size: 1.2, grow: 2.2, life: 2.6, a: 0.16 * sm }); } this.steam.update(dt); this.smoke.update(dt); }
  idle(t) {
    const quiet = this.live && this.cook.still && this.where === 'ring'; if (!quiet) this.hushAt = null; else {
      // gone quiet and still on the iron: the pan leans the way it wants to go, and after a while the lens looks there too
      const g = this.g, now = g.t; if (this.hushAt == null) { this.hushAt = now; this.leanAt = now + 2.5; } if (t < 1.2) { this.leanAt = Math.max(this.leanAt, now + 1.2); return; }
      if (now >= this.leanAt) { this.leanAt = now + 4.5; this.lean = 0.9; this.lean0 = this.at[0]; } if (now - this.hushAt > 6 && this.shotAt === 'ring') { this.shotAt = 'hint'; g.cam.to({ ...g.cam.reveal(PAN_OFF, 0.05), focus: g.cam.shot.focus }, 2.4); } return;
    }
    if (!this.live || t < 4) { this.idles = 0; return; } const n = Math.floor((t - 4) / 5) + 1; if (n === this.idles) return; this.idles = n; const c = this.cook, R = this.R; if (this.where === 'plate') { this.jv -= 0.6; this.lean = 0.9; this.lean0 = this.at[0]; return; } // a pull towards the bowl
    if (!this.block.gone) { const a = R.range(-0.5, 0.5); this.block.vx += (4.5 + 5 * this.block.film) * Math.cos(a); this.block.vz += 5 * Math.sin(a) + 2; this.block.lv[0] += 2; } else if (c.still) { const a = R() * TAU, r = R.range(1, 4); this.liquid.hole(Math.cos(a) * r, Math.sin(a) * r + 1, R.range(1.3, 1.9), 5, 0.9); } else { this.jv -= 2.5; this._nudge(R.range(-90, 90), R.range(-90, 90), 0.05); }
  }

  // ---------------------------------------------------------------- playing itself
  *bot(style) {
    const g = this.g, f = g.finger, px = p => { const q = g.r.project(p, g.w, g.h); return [clamp(q[0], 2, g.w - 2), clamp(q[1], 2, g.h - 2)]; }, wait = function* (s) { const t = g.t + s; while (g.t < t) yield; }, me = this, R = rng(5); const cm = () => 1 / g.cam.cmPerPx, on = () => v3.add(me.at, [me.block.x, PAN.floor + me.block.h, me.block.z]), grip = () => px(v3.add(PAN_ON, [3.4, 0.6, 6.2]));
    const press = function* (sec, dx = 0, dy = 0) { const [x, y] = px(on()); f.fake('down', x, y); const t0 = g.t; while (g.t < t0 + sec) { yield; const k = smooth(0.4, 1, (g.t - t0) / sec); if (dx || dy) f.fake('move', x + dx * k, y + dy * k); } f.fake('up', x + dx, y + dy); yield; };
    const drag = function* (fn, sec, at) { const [x, y] = at || grip(); f.fake('down', x, y); yield; const t0 = g.t; let q = [0, 0]; while (g.t < t0 + sec) { q = fn(g.t - t0); f.fake('move', x + q[0] * cm(), y + q[1] * cm()); yield; } f.fake('up', x + q[0] * cm(), y + q[1] * cm()); yield; }; const circles = (r, hz) => t => { const a = t * hz * TAU, k = smooth(0, 0.4, t); return [Math.sin(a) * r * k, (1 - Math.cos(a)) * r * k * 0.7 - r * 0.7 * k]; };
    const off = function* (sec = 0.7) { const s = px(v3.add(me.at, [4.5, 0.6, 5.5])); do { yield* drag(t => [-12.5 * smooth(0, sec, t), 0], sec + 0.08, s); while (me.where === 'glide') yield; } while (me.where !== 'plate'); };
    if (style === 'silly') { for (let i = 0; i < 3; i++) { yield* press(0.5, R.range(-160, 160), R.range(-90, 90)); yield* drag(t => [Math.sin(t * 21) * 14, Math.cos(t * 17) * 11], 1.2); } yield* off(0.15); yield* wait(1); yield* drag(t => [12 * smooth(0, 0.4, t), 0], 0.5, px(v3.add(PAN_OFF, [-2, 0.5, 4]))); yield* wait(3); yield* drag(t => [Math.sin(t * 30) * 30, Math.cos(t * 26) * 25], 2); f.fake('down', 3, 3); yield; f.fake('move', g.w + 400, -300); yield; f.fake('up', g.w + 400, -300); yield* wait(14); yield* drag(circles(2.5, 2.2), 3); while (me.cook.q < 11) yield; yield* off(0.25); }
    else if (style === 'fast') { yield* wait(0.4); yield* press(0.25); yield* wait(3); yield* off(0.4); }
    else { const slow = style === 'slow'; yield* wait(slow ? 9 : 0.8); yield* press(slow ? 1.4 : 0.75); yield* wait(slow ? 3 : 0.8); for (let i = 0; i < 2; i++) { yield* drag(t => [2.6 * Math.sin(t * 7.5), 1.0 * Math.sin(t * 5)], 1.7); yield* wait(0.9); } while (me.cook.s < 14.5) yield; yield* drag(circles(1.5, 1.4), 2.2); while (me.cook.q < 1.2) yield; yield* drag(circles(1.7, 1.5), 2.0); while (me.cook.q < (slow ? 15 : 5.2)) yield; if (!slow) { yield* drag(circles(1.4, 1.4), 0.9); } yield* off(); }
    while (!me.ready) yield; yield* wait(slowEnd(style));
  }
}
const slowEnd = s => s === 'fast' ? 0.3 : 1.6;
