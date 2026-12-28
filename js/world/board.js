// board.js: an old board with the chocolate on it. The slab scene cuts here; the fold sweeps what is left into the bowl.
// The board keeps everything that happened to it: the pieces as real bodies (sim/scatter.js), knife lines, cocoa dust, splinters.
import { Material, Item } from '../core/renderer.js';
import { Geo, Mesh, roundedBox } from '../core/mesh.js';
import { m4, v3, quat, rng, clamp, lerp, smooth } from '../core/mathx.js';
import { gl, tex2D, fbo, bindFbo, fullProgram, emptyVAO } from '../core/gl.js';
import { Bits } from './bits.js';
import { BOARD } from './layout.js';
import { piecesOf } from '../game/batch.js';
import { Scatter } from '../sim/scatter.js';
import { slabGeo, wholeSlab, split, sixSides, burst, outline, polyArea, centreOf, mould, MOULD, SLAB_X, SLAB_Z } from '../sim/shards.js';

export const BOARD_SIZE = [25, 2.3, 19], BOARD_TOP = 2.3;
export const SLAB_AT = [-3.1, 0.2], SLAB_YAW = 0.13, THICK = 0.85; // where the slab lies on the board, and how thick it is
const N1 = BOARD_SIZE[0], N2 = BOARD_SIZE[2], CW = 128, CH = 96;

// End of the line for a lot of dinners: oiled hardwood, planks glued along x, every cut it ever took. uMarks: cocoa dust, fresh knife lines, melted smears.
const PLANK = `
uniform sampler2D uMarks,uCover; uniform vec3 uWoodA,uWoodB;
void surface(inout Surf s,in V v){ vec3 p=v.O; bool top=v.N.y>0.6; vec2 u=p.xz/vec2(${N1.toFixed(1)},${N2.toFixed(1)})+0.5; float pl=floor((p.z+20.0)/4.7),sd=h21(ivec2(int(pl),7)); vec3 g=vec3(p.x*0.018+sd*3.0,p.y*0.10+sd*5.0,p.z*0.10+sd*7.0);
  float bend=nfbm(g); float w=p.z*1.0+p.y*(0.7+sd)+bend*3.4; float ring=N3(vec3(p.x*0.004+sd,w*0.34,sd)).r; float line=N3(vec3(p.x*0.010+sd,w*1.25,0.3+sd)).g; float fib=N3(vec3(p.x*0.055,p.y*2.6,p.z*2.6)+sd).g,fine=N3(vec3(p.x*0.17,p.y*6.3,p.z*6.3)+0.7).r;
  float pore=smoothstep(0.60,0.80,N3(vec3(p.x*0.14+sd,p.z*3.4,p.y*3.4)).g)*smoothstep(0.42,0.62,line);
  float k=clamp(0.42+1.5*(ring-0.5)+1.0*(line-0.5)+0.55*(fib-0.5)+0.28*(fine-0.5)+0.35*(sd-0.5),0.0,1.0); vec3 c=mix(uWoodA,uWoodB,k); c*=1.0-0.42*pore; vec4 st=N3(vec3(p.xz*0.021,0.6)),st2=N3(vec3(p.xz*0.075,0.15)); c*=0.80+0.42*st.r; c=mix(c,c*vec3(0.55,0.50,0.48),smoothstep(0.60,0.74,st2.r)*0.55);
  float seam=smoothstep(0.035,0.0,abs(fract((p.z+20.0)/4.7+0.5)-0.5)*4.7); c*=1.0-0.5*seam*(top?1.0:0.6);
  float sc=0.0,deep=0.0; vec2 tilt=vec2(0.0); if(top){ // years of knife marks, most of them the way people stand
    for(int i=0;i<6;i++){ float an=-1.02+0.16*float(i)+(i>3?1.3:0.0); vec2 d=vec2(cos(an),sin(an)),n=vec2(-d.y,d.x); vec2 q=vec2(dot(p.xz,d),dot(p.xz,n)); float a=gn2(vec2(q.x*0.055+float(i)*7.0,q.y*2.3+float(i)*3.0)); float l=abs(a); float on=smoothstep(0.02,0.40,gn2(q*vec2(0.085,0.16)+float(i)*5.0)); float m=smoothstep(0.034,0.004,l)*on; if(m>sc){ sc=m; tilt=n*sign(a); } } deep=smoothstep(0.45,0.7,N3(vec3(p.xz*0.06,0.8)).g); }
  c=mix(c,mix(uWoodA*1.25,uWoodB*0.40,deep),sc*0.50);
  s.rough=0.44+0.20*(fib-0.5)+0.14*(st.g-0.5)+0.12*sc+0.10*pore; s.spec=0.42; vec3 N=v.N;
  if(top){ N+=vec3(0.0,0.0,(fine-0.5)*0.13+(fib-0.5)*0.10-pore*0.10)+vec3(tilt.x,0.0,tilt.y)*sc*0.28; vec2 px=vec2(1.0)/vec2(textureSize(uMarks,0)); vec4 m=texture(uMarks,u); float cx=texture(uMarks,u+vec2(px.x,0)).g-texture(uMarks,u-vec2(px.x,0)).g,cz=texture(uMarks,u+vec2(0,px.y)).g-texture(uMarks,u-vec2(0,px.y)).g;
    N+=vec3(-cx,0.0,-cz)*0.9; c=mix(c,uWoodA*1.7,sat(m.g*0.75)); // a new cut shows raw wood
    float gr=N3(vec3(p.xz*1.7,0.4)).g,gr2=N3(vec3(p.xz*0.42,0.9)).r; float gr3=N3(vec3(p.xz*4.3,0.2)).g; float du=sat(m.r*0.55+smoothstep(0.62,0.95,m.r*0.65+0.45*gr+0.45*gr3)*0.8*sat(m.r*3.0)); c=mix(c,vec3(0.066,0.030,0.017)*(0.75+0.6*gr),du*0.90); s.rough=mix(s.rough,0.82,du); N+=vec3(gr-0.5,0.0,N3(vec3(p.xz*1.7,0.7)).g-0.5)*0.35*du;
    float me=smoothstep(0.25,0.6,m.b+0.25*(gr2-0.5)); c=mix(c,vec3(0.040,0.016,0.009),me*0.9); s.rough=mix(s.rough,0.17,me); s.spec=mix(s.spec,0.55,me);
    float cv=0.0; for(int i=0;i<8;i++){ float a=float(i)*2.4+0.3,r=0.07+0.045*float(i); cv+=textureLod(uCover,u+vec2(cos(a),sin(a))*r/vec2(${N1.toFixed(1)},${N2.toFixed(1)}),0.0).r*(1.0-0.09*float(i)); } s.ao=1.0-0.80*smoothstep(0.05,0.85,cv/5.5); }
  s.albedo=c; s.sss=c*0.4; s.N=normalize(N); s.Nd=v.N; }`;

/** Dark chocolate that remembers the mould. Uses slabGeo: uv is a place in the slab, aux (0 moulded .. 1 broken, height, seed, id). */
export const SLABCHOC = `
uniform sampler2D uXf; uniform vec4 uCut; uniform vec4 uStress; // uCut: a point on the blade's line and its normal, in world x, z. uStress: load 0..1, how torn, seed, half length
vec3 qr(vec4 q,vec3 v){ return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
float vly(float v,float a,float b,float c){ return min(abs(v-a),min(abs(v-b),abs(v-c))); }
float mld(vec2 u){ float dx=vly(u.x,${MOULD.x.map(v => v.toFixed(3)).join()}),dz=vly(u.y,${MOULD.z.map(v => v.toFixed(3)).join()}); vec2 t=sat((vec2(dx,dz)-${MOULD.floor})/${MOULD.slope}); t=t*t*(3.0-2.0*t); t=mix(sat((vec2(dx,dz)-${MOULD.floor})/${MOULD.slope}),t,0.55); vec2 e=sat((u+vec2(${SLAB_X.toFixed(2)},${SLAB_Z.toFixed(2)}))/0.16)*0.85+0.15; return -${MOULD.deep}*max(max(1.0-t.x,1.0-t.y),max(1.0-e.x,1.0-e.y)); }
vec2 finger(vec2 u,vec2 c,float a,float sz,float sd){ vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*(u-c)/sz; float r=length(q*vec2(1.0,0.76)); float m=smoothstep(0.86,0.45,r+0.35*(N3(vec3(q*0.09,sd)).r-0.5)); if(m<=0.0) return vec2(0.0); vec2 w=q+0.10*vec2(N3(vec3(q*0.10,sd+0.2)).r-0.5,N3(vec3(q*0.10,sd+0.6)).r-0.5)*2.0; vec2 lp=w-vec2(0.06,0.16); lp.x+=0.22*lp.y*lp.y+0.16*lp.y; float ph=(lp.y>0.0?length(lp*vec2(1.0,0.80)):abs(lp.x))*sz/0.047; float ri=0.5+0.5*sin(ph*6.2831)*(1.0-smoothstep(0.22,0.5,fwidth(ph))); return vec2(m,ri*smoothstep(0.42,0.72,N3(vec3(q*0.22,sd+0.4)).g+0.12)); }
void surface(inout Surf s,in V v){
  int id=int(v.aux.w+0.5); vec4 rot=texelFetch(uXf,ivec2(1,id),0),th=texelFetch(uXf,ivec2(2,id),0); vec2 u=v.uv; float br=smoothstep(0.3,0.7,v.aux.x),top=step(0.995,v.aux.y)*(1.0-step(0.01,v.aux.x)); mat3 M=mat3(uModel); vec3 X=M*qr(rot,vec3(1,0,0)),Y=M*qr(rot,vec3(0,1,0)),Z=M*qr(rot,vec3(0,0,1));
  vec3 q=vec3(u.x,v.aux.y*0.85,u.y); vec4 a=N3(q*0.085+0.1),b=N3(q*0.33+0.3),c=N3(q*1.15+0.7),d=N3(q*3.3+0.2);
  vec3 skin=vec3(0.032,0.0168,0.0098),snap=vec3(0.108,0.0625,0.0415); 
  // moulded: satin, breathed on, handled
  vec3 N=v.N; float film=0.0,ridge=0.0,val=0.0; if(top>0.5){ float e=0.018,h=mld(u); vec2 g=vec2(mld(u+vec2(e,0))-mld(u-vec2(e,0)),mld(u+vec2(0,e))-mld(u-vec2(0,e)))/(2.0*e); val=-h/${MOULD.deep}; g+=vec2(a.r-0.5,N3(q*0.085+0.6).r-0.5)*0.035+vec2(b.r-0.5,N3(q*0.33+0.8).r-0.5)*0.016; N=normalize(Y-X*g.x-Z*g.y);
    vec2 f=finger(u,vec2(-1.1,1.5),0.5,0.92,0.11); vec2 f2=finger(u,vec2(1.35,-0.6),-0.35,0.86,0.47),f3=finger(u,vec2(-3.4,-2.6),1.1,0.88,0.81),f4=finger(u,vec2(3.6,1.3),0.15,0.90,0.29),f5=finger(u,vec2(-3.5,3.1),0.8,0.80,0.63); film=max(max(f.x,f2.x),max(f3.x*0.7,max(f4.x,f5.x)))*(1.0-0.8*val); ridge=max(max(f.y*f.x,f2.y*f2.x),max(f3.y*f3.x*0.7,max(f4.y*f4.x,f5.y*f5.x)))*(1.0-0.8*val); }
  float cloud=smoothstep(0.38,0.72,a.g*0.6+b.r*0.45); vec3 alb=skin*(0.96+0.09*cloud+0.10*(c.r-0.5)); alb=mix(alb,vec3(0.100,0.062,0.046),0.03*cloud+0.10*ridge+0.03*film); float ro=0.225+0.05*cloud+0.05*(c.g-0.5)+0.09*film+0.10*ridge; float rub=smoothstep(0.60,0.72,N3(vec3(q.xz*vec2(0.9,0.06)+q.zx*0.05,0.4)).g)*0.5*top; ro+=0.05*rub;
  // broken: sugar and cocoa in set fat. A shell-like sweep, a fine grain on top, a glint here and there
  if(br>0.0){ float gr=d.g*0.6+c.g*0.4; vec3 n1=vec3(N3(q*1.15+vec3(0.02,0,0)+0.7).g-c.g,N3(q*1.15+vec3(0,0.02,0)+0.7).g-c.g,N3(q*1.15+vec3(0,0,0.02)+0.7).g-c.g)*1.6; vec3 n2=vec3(N3(q*3.3+0.45).r-0.5,N3(q*3.3+0.62).r-0.5,N3(q*3.3+0.81).r-0.5); float sweep=sin((length(q-vec3(floor(q.x*0.5)*2.0+1.0,1.6,q.z*0.35))+0.30*(b.r-0.5))*21.0)*smoothstep(0.42,0.62,b.g); vec3 n3=vec3(N3(q*0.20+0.15).r-0.5,N3(q*0.20+0.45).g-0.5,N3(q*0.20+0.75).r-0.5); vec3 nb=n3*1.15+n1*0.30+n2*0.62+vec3(0.0,1.0,0.0)*sweep*0.05; vec3 NB=normalize(v.N+X*nb.x+Y*nb.y+Z*nb.z);
    float pale=smoothstep(0.52,0.78,b.g*0.55+c.r*0.5+0.10*sweep); vec3 cb=snap*(0.84+0.32*gr); cb=mix(cb,vec3(0.205,0.138,0.102),0.40*pale); float hole=smoothstep(0.16,0.07,N3(q*0.62+0.5).b); cb*=1.0-0.45*hole; float rb=0.52+0.20*(gr-0.5); ivec3 gi=ivec3(floor(q*38.0)); vec3 hr=h33(gi); if(hr.x>0.965){ NB=normalize(NB+(X*(hr.y-0.5)+Y*(hr.z-0.5)+Z*(hr.y*hr.z-0.25))*0.9); rb=0.24; cb*=1.15; }
    N=normalize(mix(N,NB,br)); alb=mix(alb,cb,br); ro=mix(ro,rb,br); s.ao=1.0-0.35*hole*br; }
  s.ao*=1.0-0.45*smoothstep(0.25,1.0,val);
  // the edge about to give: pale where it is being crushed, and hairlines running off it
  if(uStress.x>0.0){ vec2 w=v.P.xz-uCut.xy; float al=dot(w,vec2(-uCut.w,uCut.z)),dd=dot(w,uCut.zw); float n0=gn2(vec2(al*1.6+uStress.z,2.0)),n1=gn2(vec2(al*6.0,uStress.z)); float wob=(0.035+0.09*uStress.y)*n0+0.018*n1; float L=uStress.x; float core=smoothstep(0.075+0.075*L,0.01,abs(dd-wob*L)); float halo=exp(-abs(dd)*mix(7.0,3.0,L))*(0.55+0.9*N3(vec3(al*0.5,dd*1.2,uStress.z)).g); float br1=0.0; for(int i=0;i<3;i++){ float sg=i==1?-1.0:1.0,o=al-(float(i)-1.0)*1.7-uStress.z*0.3; float t=dd*sg; br1=max(br1,smoothstep(0.060,0.010,abs(o-t*(0.6+0.5*float(i))-0.10*gn2(vec2(t*4.0,float(i)+uStress.z))))*step(0.0,t)*smoothstep(2.4*L*L*(0.5+0.8*float(i&1)),0.0,t)); } float k=sat(core*L*1.3+halo*1.0*L*L+br1*smoothstep(0.35,0.9,L)); alb=mix(alb,vec3(0.270,0.185,0.140),k*0.85); ro=mix(ro,0.62,k*0.8); }
  // somebody held it too long
  if(th.z>0.0){ vec2 f=finger(u,th.xy,th.w,0.95,0.37); float m=smoothstep(0.0,0.5,f.x)*th.z*(1.0-br*0.4); alb=mix(alb,vec3(0.036,0.0145,0.0082),m*0.85); ro=mix(ro,0.10+0.16*f.y,m); vec3 e=vec3(0.012,0.0,0.0); float rx=finger(u+e.xy,th.xy,th.w,0.95,0.37).y-f.y,rz=finger(u+e.yx,th.xy,th.w,0.95,0.37).y-f.y; N=normalize(N-(X*rx+Z*rz)*0.55*m); s.spec=0.5; }
  s.albedo=alb; s.rough=ro; s.spec=mix(0.42,0.36,br); s.N=N; s.Nd=normalize(mix(N,v.N,0.4)); s.sss=vec3(0.05,0.022,0.012); }`;
const CRUMBS = `void surface(inout Surf s,in V v){ vec3 q=v.O*0.9+v.inst.xyz*5.0; vec4 a=N3(q*0.7); s.albedo=mix(vec3(0.060,0.028,0.017),vec3(0.130,0.074,0.050),v.inst.x*0.55+0.35*a.g)*(0.8+0.4*a.r); s.rough=0.38+0.30*v.inst.y; s.N=normalize(v.N+(a.rgb-0.5)*0.5); s.Nd=v.N; s.sss=vec3(0.06,0.03,0.02); }`;
// Things rubbed, cut or spilled on the top. Each stamp: a = [x0, z0, x1, z1] in board cm, b = [kind 0 dust 1 knife 2 smear, width, amount, seed]
const STAMP = `
#include <noise>
uniform vec4 uA[16],uB[16]; uniform int uN; out vec4 o;
void main(){ vec2 p=(uv-0.5)*vec2(${N1.toFixed(1)},${N2.toFixed(1)}); vec4 s=vec4(0); for(int i=0;i<uN;i++){ vec2 a=uA[i].xy,d=uA[i].zw-a; float L=max(length(d),1e-4),t=clamp(dot(p-a,d)/(L*L),0.0,1.0); float r=length(p-a-d*t); vec4 b=uB[i];
  if(b.x<0.5){ float n=0.65+0.7*gn2(p*1.3+b.w)+0.35*gn2(p*4.1-b.w); s.r+=b.z*exp(-r*r/(b.y*b.y))*max(n,0.0); }
  else if(b.x<1.5){ float al=t*L; float w=b.y*(0.7+0.5*gn2(vec2(al*1.2,b.w))); float on=smoothstep(0.0,0.6,min(al,L-al))*smoothstep(-0.55,0.05,gn2(vec2(al*0.55,b.w+4.0))); s.g+=b.z*smoothstep(w,w*0.25,r)*on; }
  else { float n=0.8+0.6*gn2(p*3.0+b.w); s.b+=b.z*smoothstep(b.y,b.y*0.5,r*(1.0+0.35*gn2(p*vec2(6.0,2.0)+b.w)))*n; } } o=s; }`;

/** All the pieces on the board in one draw. Same words as ShardSet (fill set get hide upload item), but every piece shows its own part of the slab. */
export class Chunks {
  constructor(owner, max = 140, name = 'chunks') {
    this.max = max; this.n = 0; this.xf = new Float32Array(max * 12); this.tex = tex2D(3, max, 'rgba32f', { filter: 'nearest' });
    this.mat = new Material(name, SLABCHOC, { vert: `vec3 qt(vec4 q,vec3 v){ return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v); } uniform sampler2D uXf; void vertex(inout vec3 p,inout vec3 n){ int id=int(aAux.w+0.5); vec4 a=texelFetch(uXf,ivec2(0,id),0),q=texelFetch(uXf,ivec2(1,id),0); p=qt(q,p*a.w)+a.xyz; n=qt(q,n); }`, defines: { KEEP_LOCAL: true }, noEnv: true, uniforms: { uXf: this.tex, uCut: [0, 0, 1, 0], uStress: [0, 0, 0, 0] } }); this.item = owner.add(new Item(new Geo().build(), this.mat, { name }));
  }
  /** geos: what slabGeo made, one per piece, in order. */
  build(geos) { let a = 0, b = 0; this.n = Math.min(geos.length, this.max); for (let i = 0; i < this.n; i++) { a += geos[i].v.length; b += geos[i].i.length; } const v = new Float32Array(a), ix = new Uint32Array(b); let o = 0, k = 0; for (let i = 0; i < this.n; i++) { const g = geos[i], base = o / 12; v.set(g.v, o); for (let j = o + 11, e = o + g.v.length; j < e; j += 12) v[j] = i; for (let j = 0; j < g.i.length; j++) ix[k++] = g.i[j] + base; o += g.v.length; } this.item.mesh.free(); this.item.mesh = new Mesh().upload(v, ix, true); this.xf.fill(0); }
  /** Pieces as batch.pieces has them. Everything starts hidden. */
  fill(pieces) { this.build(pieces.map(p => { const f = formOf(p); return slabGeo(f.form, f.at, p.thick, p.seed); })); this.upload(); return this; }
  set(i, p, q, s = 1) { this.xf.set([p[0], p[1], p[2], s, q[0], q[1], q[2], q[3]], i * 12); }
  /** Melted by a thumb: where on the slab, how much, which way it lay. */
  touch(i, x, z, k, a = 0) { this.xf.set([x, z, k, a], i * 12 + 8); }
  get(i) { const o = i * 12, x = this.xf; return { p: [x[o], x[o + 1], x[o + 2]], s: x[o + 3], q: [x[o + 4], x[o + 5], x[o + 6], x[o + 7]] }; }
  hide(i) { this.xf[i * 12 + 3] = 0; }
  upload() { gl.bindTexture(gl.TEXTURE_2D, this.tex.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, this.max, gl.RGBA, gl.FLOAT, this.xf); gl.bindTexture(gl.TEXTURE_2D, null); }
}
/** The outline of a piece in slab cm. A piece that was never cut on this board gets one from its planes. */
const formOf = p => { const at = p.at || [0, 0]; return { at, form: p.form || { p: outline(p.planes).map(q => [q[0] + at[0], q[1] + at[1]]), rag: p.planes.map(() => 0.45) } }; };
/** One splinter: the hull of a few points in a thin wedge, so it is a closed little solid from every side. */
function splinterGeo(seed) {
  const g = new Geo(), R = rng(seed), w = R.range(0.34, 0.55), h = R.range(0.26, 0.40), P = [[-0.5, -h / 2, 0], [0.5, -h / 2, R.range(-0.1, 0.1)]]; for (let i = 0; i < 7; i++) { const t = R.range(-0.42, 0.42), k = 1 - 0.7 * Math.abs(t) * 2; P.push([t, (i & 1 ? 0.5 : -0.5) * h * (i & 1 ? k : 1), (i & 2 ? 0.5 : -0.5) * w * k * R.range(0.7, 1)]); }
  for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) for (let c = b + 1; c < P.length; c++) { let n = v3.cross(v3.sub(P[b], P[a]), v3.sub(P[c], P[a])); if (v3.dot(n, n) < 1e-8) continue; n = v3.norm(n); let up = 0, dn = 0; for (const q of P) { const d = v3.dot(n, v3.sub(q, P[a])); if (d > 1e-5) up++; if (d < -1e-5) dn++; } if (up && dn) continue; if (up) n = v3.mul(n, -1); const i = [a, b, c].map(k => g.vert(P[k], n)); up ? g.tri(i[0], i[2], i[1]) : g.tri(...i); }
  return g;
}

export class Board {
  constructor(g) {
    this.g = g; const mw = g.quality ? 1024 : 768, mh = Math.round(mw * 0.76); this.marks = tex2D(mw, mh, 'rgba8'); this.marksF = fbo({ color: [this.marks] }); this.stampP = fullProgram('boardstamp', STAMP); this.cover = tex2D(CW, CH, 'r8'); this.cov = new Uint8Array(CW * CH); this.queue = [];
    const bound = [BOARD[0], 1, BOARD[2], 18]; this.mat = new Material('board', PLANK, { uniforms: { uWoodA: [0.225, 0.128, 0.068], uWoodB: [0.072, 0.035, 0.019], uMarks: this.marks, uCover: this.cover } }); this.item = g.r.add(new Item(roundedBox(BOARD_SIZE, 0.45, 4).build(), this.mat, { name: 'board', bound }));
    this.pieces = new Chunks(g.r, 140, 'boardpieces'); this.pieces.item.bound = [BOARD[0], 3, BOARD[2], 18];
    this.bits = new Bits(g.r, { max: 900, geos: [splinterGeo(3), splinterGeo(8), splinterGeo(21)], mat: new Material('splinters', CRUMBS, { noEnv: true }), r: 0.16, bounce: 0.34, slide: 0.35, flat: true, seed: 11, name: 'splinter' }); for (const i of this.bits.items) i.bound = [BOARD[0], 3, BOARD[2], 18]; this.bits.ground = (x, z) => Math.abs(x) < N1 / 2 && Math.abs(z) < N2 / 2 ? BOARD_TOP + this.sim.top(x, z).y : 0;
    this.sim = new Scatter(N1 / 2 - 0.35, N2 / 2 - 0.35); this.R = rng(9); this.lost = 0; this.whole0 = polyArea(wholeSlab().p); this.yaw = 0; this.turn(0); this.fresh = true;
  }
  /** Turn the board (and what is on it) on the counter, around the place where the slab lay, so the chocolate stays under the lens. */
  turn(yaw) { const c = Math.cos(yaw), s = Math.sin(yaw), [u, w] = SLAB_AT; this.yaw = yaw; this.mid = [BOARD[0] + u - u * c - w * s, BOARD[2] + w + u * s - w * c]; this.model = m4.trs([this.mid[0], 0, this.mid[1]], quat.axis([0, 1, 0], yaw)); this.item.model = m4.mul(this.model, m4.trs([0, BOARD_SIZE[1] / 2, 0])); this.pieces.item.model = this.model; for (const i of this.bits.items) i.model = this.model; }
  /** World x, z to the board's own, and a direction likewise. */
  local(x, z) { return this.ldir(x - this.mid[0], z - this.mid[1]); }
  ldir(x, z) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [x * c - z * s, x * s + z * c]; }

  // ---------------------------------------------------------------- what lies here
  /** One slab nobody has touched. */
  whole() { this.reset(); this._body(wholeSlab(), { x: SLAB_AT[0], z: SLAB_AT[1], a: SLAB_YAW, seed: 0.5, thick: THICK, asleep: true }); this.rebuild(); this.stamp([[SLAB_AT[0] - 3, 3.6, SLAB_AT[0] + 3.6, 4.2], [0, 0.8, 0.16, 3]]); }
  reset() { this.sim.clear(); this.bits.clear(); this.bits.upload(); this.lost = 0; this.queue = []; bindFbo(this.marksF); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); this.turn(0); }
  _body(form, o) { const at = centreOf(form.p); const b = this.sim.add(form.p.map(p => [p[0] - at[0], p[1] - at[1]]), o.thick, { ...o, form, at, touch: o.touch || null }); b.geo = null; return b; }
  /** Lay the pieces of a finished batch out on the board, the way a person leaves them. Piece i of batch.pieces is shard i. */
  lay(batch) {
    const R = rng(batch.seed ^ 0xb0a4d); this.reset(); batch.pieces.forEach((p, i) => { const { form, at } = formOf(p), c = Math.cos(SLAB_YAW), s = Math.sin(SLAB_YAW), x = at[0] * c + at[1] * s, z = -at[0] * s + at[1] * c, k = 1.28 + 0.25 * R(); const b = this._body(form, { x: SLAB_AT[0] + x * k + R.range(-0.35, 0.35) + 0.6, z: SLAB_AT[1] + z * k + R.range(-0.35, 0.35), a: SLAB_YAW + R.range(-0.7, 0.7) * (p.lead ? 0.2 : 1), thick: p.thick, seed: p.seed }); if (p.lead) { b.x = -8.4; b.z = 5.6; } }); this.sim.settle(2.5); for (const b of this.sim.list) { b.asleep = true; b.vx = b.vz = b.w = 0; }
    const S = []; for (let i = 0; i < 12; i++) { const x = SLAB_AT[0] + R.range(-4.4, 5), z = SLAB_AT[1] + R.range(-4, 4), a = R.range(0.8, 1.6); S.push([[x, z, x + Math.cos(a) * R.range(1, 3), z + Math.sin(a) * R.range(1, 3)], [0, R.range(0.5, 1.1), 0.35, i * 3.1]]); } this.stamp(...S); this.stamp(...Array.from({ length: 13 }, (_, i) => { const a = i < 7 ? 1.55 + R.range(-0.2, 0.2) : R.range(-0.2, 0.2), x = SLAB_AT[0] + R.range(-4, 4.5), z = SLAB_AT[1] + R.range(-3.5, 3.5), l = R.range(3, 5); return [[x - Math.cos(a) * l, z - Math.sin(a) * l, x + Math.cos(a) * l, z + Math.sin(a) * l], [1, 0.028, 0.7, i * 1.7]]; }));
    for (let i = 0; i < 240; i++) this.bits.spawn({ p: [SLAB_AT[0] + R.gauss() * 3.4, BOARD_TOP + 1.2 + R() * 2, SLAB_AT[1] + R.gauss() * 2.8], s: 0.05 + 0.22 * Math.pow(R(), 3) }); for (let i = 0; i < 30; i++) this.bits.update(0.05); this.rebuild();
  }
  /** Where piece i is in the world: {p, q, s} */
  where(i) { const e = this.pieces.get(i); return { p: m4.point(this.model, e.p), q: quat.mul(quat.axis([0, 1, 0], this.yaw), e.q), s: e.s }; }
  /** Somebody took it. */
  take(i) { const b = this.sim.list.find(o => o.i === i); if (b) this.sim.drop(b); this.pieces.hide(i); this.pieces.upload(); this.shade(); }
  clear() { this.sim.clear(); this.bits.clear(); this.pieces.xf.fill(0); this.pieces.upload(); this.shade(); }
  /** Write the pieces into the batch and draw them in the batch's order. Call after anything was cut or eaten. */
  sync(batch) {
    const L = this.sim.list; if (L.length > 130) { L.sort((a, b) => b.area - a.area); for (const b of L.slice(130)) this.crumble(b, 4); }
    const polys = L.map(b => { const p = b.P.map(q => q.slice()); p.own = { thick: b.thick, seed: b.seed, at: b.at, form: b.form, body: b }; return p; }), c = piecesOf(polys, batch.seed); L.length = 0; for (const p of c.pieces) { const b = p.body; delete p.body; L.push(b); } batch.pieces = c.pieces; batch.dust = clamp(this.lost / this.whole0); this.rebuild(); return batch;
  }
  rebuild() { const L = this.sim.list; L.forEach((b, i) => { b.i = i; b.geo = b.geo || slabGeo(b.form, b.at, b.thick, b.seed); }); this.pieces.build(L.map(b => b.geo)); this.write(); this.shade(); }
  write() { const P = this.pieces; for (const b of this.sim.list) { const k = Math.hypot(b.tx, b.tz), q = quat.axis([0, 1, 0], b.a); P.set(b.i, [b.x, BOARD_TOP + b.y + b.thick / 2 + b.r * Math.sin(Math.min(k, 1.2)) * 0.72, b.z], k > 1e-4 ? quat.mul(quat.axis([b.tx, 0, b.tz], k), q) : q); if (b.touch) P.touch(b.i, ...b.touch); } P.upload(); }
  /** A coarse picture of what is covered, seen from above. The wood is darker beside a piece, and the blade mirrors it. */
  shade() { const C = this.cov; C.fill(0); for (const b of this.sim.list) { if (b.y > 0.5) continue; const i0 = Math.max(0, Math.floor((b.x0 / N1 + 0.5) * CW)), i1 = Math.min(CW - 1, Math.ceil((b.x1 / N1 + 0.5) * CW)), j0 = Math.max(0, Math.floor((b.z0 / N2 + 0.5) * CH)), j1 = Math.min(CH - 1, Math.ceil((b.z1 / N2 + 0.5) * CH)), v = Math.round(255 * (1 - 0.8 * b.y)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.sim.inside(b, ((i + 0.5) / CW - 0.5) * N1, ((j + 0.5) / CH - 0.5) * N2)) C[j * CW + i] = v; } gl.bindTexture(gl.TEXTURE_2D, this.cover.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CW, CH, gl.RED, gl.UNSIGNED_BYTE, C); gl.bindTexture(gl.TEXTURE_2D, null); }
  /** Rub something into the wood: any number of [[x0, z0, x1, z1], [kind, width, amount, seed]] (see STAMP). */
  stamp(...S) { while (S.length) { const c = S.splice(0, 16), A = new Float32Array(64), B = new Float32Array(64); c.forEach(([a, b], i) => { A.set(a, i * 4); B.set(b, i * 4); }); bindFbo(this.marksF); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.stampP.use().set({ uA: A, uB: B, uN: c.length }); gl.bindVertexArray(emptyVAO()); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); } }

  // ---------------------------------------------------------------- the knife
  /** Highest chocolate under a line across the board (board cm), and what it touches there: {y, size: square cm of face to be cut, hits: [[body, from, to], ...]} */
  under(x, z, dx, dz) {
    const nx = -dz, nz = dx, hits = []; let y = 0, size = 0; for (const b of this.sim.list) { if (b.held) continue; let lo = 1e9, hi = -1e9, t0 = 1e9, t1 = -1e9; const W = b.W; for (let i = 0; i < W.length; i++) { const p = W[i], q = W[(i + 1) % W.length], d = (p[0] - x) * nx + (p[1] - z) * nz, e = (q[0] - x) * nx + (q[1] - z) * nz; lo = Math.min(lo, d); hi = Math.max(hi, d); if ((d <= 0) !== (e <= 0)) { const k = d / (d - e), t = (p[0] + (q[0] - p[0]) * k - x) * dx + (p[1] + (q[1] - p[1]) * k - z) * dz; t0 = Math.min(t0, t); t1 = Math.max(t1, t); } } if (lo > 0 || hi < 0 || t1 <= t0) continue;
      let h = -1; const c = Math.cos(b.a), s = Math.sin(b.a), n = Math.max(2, Math.ceil((t1 - t0) / 0.18)); for (let k = 0; k <= n; k++) { const t = t0 + (t1 - t0) * k / n, px = x + dx * t - b.x, pz = z + dz * t - b.z; h = Math.max(h, mould(px * c - pz * s + b.at[0], px * s + pz * c + b.at[1])); } y = Math.max(y, b.y + b.thick + h); hits.push([b, t0, t1, Math.min(-lo, hi)]); size += (t1 - t0) * b.thick; } return { y, size, hits };
  }
  /** Turn a body into splinters and dust. */
  crumble(b, n = 5, force = 0.5) { this.sim.drop(b); this.lost += b.area; this.spray(b.x, b.z, n, force, b.r); this.stamp([[b.x, b.z, b.x + 0.1, b.z], [0, 0.35 + b.r, 0.55 * Math.min(1, 0.3 + b.area * 3), this.R() * 40]]); }
  /** Splinters from a place on the board. */
  spray(x, z, n, force, r = 0.2, dir = null) { const R = this.R, B = this.bits; for (let i = 0; i < n; i++) { if (B.list.length > 860) B.drop(B.list[0]); const a = dir === null ? R() * 6.283 : dir + R.gauss() * 0.7, v = (14 + 90 * Math.pow(R(), 1.6)) * force, q = r * Math.sqrt(R()); B.spawn({ p: [x + Math.cos(a) * q, BOARD_TOP + 0.35 + R() * 0.6, z + Math.sin(a) * q], v: [Math.cos(a) * v, R.range(20, 130) * force, Math.sin(a) * v], s: 0.05 + 0.34 * Math.pow(R(), 2.0) }); } }
  /**
   * The blade goes through everything on a line. (x, z): a point on it, (dx, dz): along it, (ix, iz): where the hand pushed, all in board cm.
   * clean 1 = slow .. 0 = fast; stab: it bursts. force 0..1. Returns {size, parts, dust}: face cut in square cm, pieces made, splinters thrown.
   */
  chop({ x, z, dx, dz, ix, iz, clean: clean0 = 1, stab: burstIt = false, force = 0.5 }) {
    const R = this.R, U = this.under(x, z, dx, dz), nx = -dz, nz = dx; let parts = 0, dust = 0; const stamps = [], ti = (ix - x) * dx + (iz - z) * dz, near = h => burstIt && Math.max(h[1] - ti, ti - h[2]) < 1.6, crowd = Math.max(1, U.hits.filter(near).length); // a stab shatters what is near the hand; the rest of the row just breaks
    for (const hit of U.hits) {
      const [b, t0, t1, reach] = hit, stab = near(hit), clean = burstIt && !stab ? 0.45 : clean0;
      const c = Math.cos(b.a), s = Math.sin(b.a), inS = (px, pz) => { const u = px - b.x, w = pz - b.z; return [u * c - w * s + b.at[0], u * s + w * c + b.at[1]]; }, dS = (u, w) => [u * c - w * s, u * s + w * c]; const mid = (t0 + t1) / 2, len = t1 - t0, D = dS(dx, dz), N = dS(nx, nz);
      if (reach < 0.11 && !stab) continue; // the wedge just shoulders it aside
      if (b.area < (stab ? 0.40 : 0.13)) { this.crumble(b, stab ? 9 : 4, 0.35 + 0.6 * force); dust += stab ? 9 : 4; continue; }
      let forms = []; const seed = () => R();
      if (!stab) {
        const loose = 1 - clean, o = inS(x + dx * lerp(mid, clamp((ix - x) * dx + (iz - z) * dz, t0, t1), 0.5), z + dz * mid + (dz * 0)), q0 = inS(x + dx * mid, z + dz * mid), an = R.gauss() * 0.02 + (R() < 0.5 ? -1 : 1) * loose * R.range(0.08, 0.30), ca = Math.cos(an), sa = Math.sin(an), n = [N[0] * ca - N[1] * sa, N[0] * sa + N[1] * ca]; forms = split(b.form, q0[0], q0[1], n[0], n[1], 0.12 + 0.75 * loose).filter(Boolean);
        for (let k = loose > 0.75 ? 2 : loose > 0.35 ? 1 : 0; k > 0 && b.area > 1.4; k--) { let best = null; for (let j = 0; j < 14; j++) { const i = Math.floor(R() * forms.length), f = forms[i], t = R.range(-0.48, 0.48) * len, px = q0[0] + D[0] * t, pz = q0[1] + D[1] * t, th = R.range(0.45, 1.25) * (R() < 0.5 ? -1 : 1), m = [n[0] * Math.cos(th) - n[1] * Math.sin(th), n[0] * Math.sin(th) + n[1] * Math.cos(th)], h = split(f, px, pz, m[0], m[1], 0.85); if (!h[0] || !h[1]) continue; const a = Math.min(polyArea(h[0].p), polyArea(h[1].p)), sc = Math.abs(Math.log(a / 1.3)); if (a > 0.3 && (!best || sc < best.sc)) best = { sc, i, h }; } if (best) forms.splice(best.i, 1, ...best.h); }
      } else {
        const t = clamp((ix - x) * dx + (iz - z) * dz, t0 + 0.12 * len, t1 - 0.12 * len), I = inS(x + dx * t, z + dz * t), n = clamp(Math.round(3 + b.area * 0.6), 3, 11), S = []; for (let k = 0; k < n; k++) { const far = k > 5 ? 1.5 : 1, al = R.gauss() * Math.min(0.95 * far, len * 0.3), sd = (k & 1 ? 1 : -1) * R.range(0.22, 0.45 + 0.75 * far * Math.abs(R.gauss())); S.push([I[0] + D[0] * al + N[0] * sd, I[1] + D[1] * al + N[1] * sd]); }
        if (b.area > 9) for (let k = 0; k < 5; k++) { const a = k * 1.2566 + R.range(-0.35, 0.35), r = R.range(2.9, 4.4); S.push([I[0] + Math.cos(a) * r, I[1] + Math.sin(a) * r]); } forms = burst(b.form, S, 1);
      }
      forms = forms.flatMap(sixSides); if (forms.length < 2) continue; this.sim.list.splice(this.sim.list.indexOf(b), 1); const im = [ix, iz];
      for (const f of forms) {
        const A = polyArea(f.p), at = centreOf(f.p), rx = at[0] - b.at[0], rz = at[1] - b.at[1], px = b.x + rx * c + rz * s, pz = b.z - rx * s + rz * c, sx = px - im[0], sz = pz - im[1], ds = Math.hypot(sx, sz) || 1;
        if (A < 0.05 || (stab && A < 0.30 && ds < 0.7 && R() < 0.75)) { this.lost += A; const k = stab ? 6 : 2; this.spray(px, pz, k, 0.4 + 0.5 * force, 0.2); dust += k; stamps.push([[px, pz, px + 0.1, pz], [0, 0.5, 0.5, R() * 40]]); continue; }
        const size = Math.max(...f.p.map(p => Math.hypot(p[0] - at[0], p[1] - at[1]))), o = this._body(f, { x: px, z: pz, a: b.a, y: b.y, thick: Math.min(b.thick, (0.35 + size * 0.9) * R.range(0.92, 1)), seed: seed(), touch: b.touch }); parts++; const side = (px - x) * nx + (pz - z) * nz > 0 ? 1 : -1, light = clamp(1.5 - 0.035 * A, 0.45, 1.5);
        if (!stab) { const v = R.range(11, 13.5) * Math.max(light, 1) * (0.85 + 0.35 * force + 0.5 * (1 - clean)); o.vx = b.vx + nx * side * v; o.vz = b.vz + nz * side * v; o.w = side * R.range(-0.5, 0.9) * (1 + 4 * (1 - clean)) / (0.5 + o.r); if (clean < 0.6 && A < 3) { o.vy = R.range(18, 42); o.ux = R.range(-5, 5); o.uz = R.range(-5, 5); } else { o.uz = -nx * side * R.range(0.5, 1.4) / (0.6 + o.r * 0.4); o.ux = nz * side * R.range(0.5, 1.4) / (0.6 + o.r * 0.4); } }
        else { const near = 1 / (1 + ds * 0.45), v = R.range(30, 62) * near * light * (0.55 + 0.5 * force) * (A > 4 ? 0.6 : 1); o.vx = sx / ds * v + nx * side * v * 0.4; o.vz = sz / ds * v + nz * side * v * 0.4; o.w = R.range(-9, 9) * near / Math.max(o.r, 0.4); if (A < 6) { o.vy = R.range(35, 105) * near * Math.min(1.2, light); o.ux = R.range(-9, 9); o.uz = R.range(-9, 9); } }
      }
      const k = stab ? Math.round(170 / crowd) : Math.round(5 + len * (1.6 + 3 * (1 - clean))); this.lost += (stab ? 0.9 : 0.05 * len * (1 + 2 * (1 - clean))) * Math.min(1, b.area / 4); for (let j = 0; j < k; j++) { const t = stab ? clamp((ix - x) * dx + (iz - z) * dz + R.gauss() * 0.8, t0, t1) : R.range(t0, t1), sd = R() < 0.5 ? 1 : -1; this.spray(x + dx * t, z + dz * t, 1, stab ? 0.6 + 0.7 * force : 0.28 + 0.35 * (1 - clean), 0.1, Math.atan2(nz * sd, nx * sd)); } dust += k;
      stamps.push([[x + dx * t0, z + dz * t0, x + dx * t1, z + dz * t1], [0, stab ? 0.6 : 0.30, stab ? 0.5 : 0.42, R() * 40]]);
    }
    if (burstIt && parts) stamps.push([[ix, iz, ix + dx * 0.4, iz + dz * 0.4], [0, 1.1, 0.85, R() * 40]], [[ix, iz, ix + dx * 0.4, iz + dz * 0.4], [0, 2.6, 0.28, R() * 40]]);
    this.stamp(...stamps); for (const [b] of U.hits) for (const o of this.sim.list) if (Math.hypot(o.x - b.x, o.z - b.z) < o.r + b.r + 0.4) this.sim.wake(o); this.sim.awake = 1; this.stir(); this.fresh = true; return { size: U.size, parts, dust };
  }
  /** Splinters that lost what they were lying on fall down. */
  stir() { for (const e of this.bits.list) if (e.rest && e.p[1] > BOARD_TOP + 0.2) { e.rest = false; e.v = [this.R.range(-8, 8), this.R.range(0, 25), this.R.range(-8, 8)]; } }
  update(dt) { const go = this.sim.update(dt); if (go) { this.write(); this._k = (this._k || 0) + 1; this.shade(); if (this._k % 12 === 0) this.stir(); } this.bits.update(dt); return go; }
}
