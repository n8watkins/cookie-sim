// stuff.js: what the tools are made of. Wood, steel, tin and glaze, shared by every scene so the same spoon is the same spoon.
import { Material, Item } from '../core/renderer.js';
import { Geo } from '../core/mesh.js';
import { gl, tex2D } from '../core/gl.js';
import { shardGeo, CHOCOLATE } from '../sim/shards.js';

/** Long-grained wood. The grain runs along the object's x. uWoodA pale, uWoodB dark; uUse 0 new .. 1 an old board full of knife marks. */
export const WOOD = `
uniform vec3 uWoodA,uWoodB; uniform float uUse;
void surface(inout Surf s,in V v){ vec3 p=v.O; float bend=nfbm(vec3(p.x*0.012,p.z*0.030,p.y*0.030)+0.17)*4.6+0.5*(N3(vec3(p.x*0.03,p.z*0.10,p.y*0.10)+0.4).r-0.5);
  float r=length(vec2(p.y+11.0,p.z*0.62+3.5))+bend; float k=fract(r*1.15); float ring=smoothstep(0.05,0.80,k)*(1.0-smoothstep(0.90,1.0,k)); float fib=N3(vec3(p.x*0.035,p.y*1.15,p.z*1.15)+0.3).g, fine=N3(vec3(p.x*0.11,p.y*3.1,p.z*3.1)+0.7).r; float pore=smoothstep(0.30,0.12,N3(vec3(p.x*0.055,p.y*1.9,p.z*1.9)+0.6).b)*(0.35+0.65*ring);
  vec3 c=mix(uWoodA,uWoodB,clamp(ring*0.62+0.55*(fib-0.5)+0.25*(fine-0.5),0.0,1.0)); c*=1.0-0.45*pore; float worn=N3(vec3(p.xz*0.028,0.6)).r; c*=0.88+0.24*worn; float sc=0.0;
  if(uUse>0.0&&v.N.y>0.6){ for(int i=0;i<5;i++){ float an=1.35+float(i)*0.21+0.25*float(i&1); vec2 q=mat2(cos(an),-sin(an),sin(an),cos(an))*p.xz; float l=abs(gn2(vec2(q.x*0.09+float(i)*7.0,q.y*2.1+float(i)*3.0))); sc=max(sc,smoothstep(0.020,0.002,l)*smoothstep(0.05,0.45,gn2(q*vec2(0.10,0.05)+float(i)*5.0))); } }
  sc*=uUse; c=mix(c,mix(uWoodA*1.18,uWoodB*0.55,step(0.62,N3(vec3(p.xz*0.07,0.2)).g)),sc*0.55); s.albedo=c; s.rough=mix(0.50,0.66,fib)+0.10*(fine-0.5)+0.10*sc; s.spec=0.42; s.sss=c*0.5;
  s.N=normalize(v.N+vec3(0.0,0.0,(fine-0.5)*0.10-(pore)*0.05)*step(0.6,v.N.y)+vec3(0.0,(fine-0.5)*0.10,0.0)*step(v.N.y,0.6)); s.Nd=v.N; }`;
/** Bright steel. uTone: colour, uRough: 0.12 mirror .. 0.5 worn. Hairline scratches run along the object's x. */
export const STEEL = `
uniform vec3 uTone; uniform float uRough;
void surface(inout Surf s,in V v){ vec3 p=v.O; float h=N3(vec3(p.x*0.05,p.y*2.3,p.z*2.3)+0.2).g,g=N3(vec3(p.x*0.13,p.y*5.3,p.z*5.3)+0.5).r,a=N3(p*0.09+0.4).r; s.albedo=uTone*(0.90+0.16*a); s.metal=1.0; s.rough=clamp(uRough+0.10*(h-0.5)+0.10*(a-0.5)+0.05*(g-0.5),0.06,1.0); s.N=normalize(v.N+vec3(0.0,(h-0.5)*0.030+(g-0.5)*0.02,(g-0.5)*0.030)); s.Nd=v.N; }`;
/** Dull tinned steel, a little dented and clouded, for the flour cup. */
export const TIN = `
void surface(inout Surf s,in V v){ vec3 p=v.O; float a=nfbm(p*0.10+0.2),b=N3(p*0.45+0.6).g; float sp=smoothstep(0.25,0.62,N3(p*0.17+0.3).a); s.albedo=mix(vec3(0.42,0.41,0.39),vec3(0.60,0.59,0.56),sp)*(0.85+0.35*a); s.metal=0.95; s.rough=0.30+0.16*b+0.10*sp; vec2 e=vec2(0.25,0.0); vec3 g=vec3(N3((p+e.xyy)*0.07).r-N3((p-e.xyy)*0.07).r,N3((p+e.yxy)*0.07).r-N3((p-e.yxy)*0.07).r,N3((p+e.yyx)*0.07).r-N3((p-e.yyx)*0.07).r); s.N=normalize(v.N-g*0.35); s.Nd=v.N; }`;

/** Many shards of chocolate in one draw, each with its own place. Pieces are the ones in batch.pieces, so a shard is itself everywhere. */
export class ShardSet {
  constructor(owner, max = 140, name = 'pieces', opts = {}) {
    this.max = max; this.n = 0; this.xf = new Float32Array(max * 8); this.tex = tex2D(2, max, 'rgba32f', { filter: 'nearest' });
    this.mat = new Material(name, CHOCOLATE, { vert: `uniform sampler2D uXf; void vertex(inout vec3 p,inout vec3 n){ int id=int(aAux.w+0.5); vec4 a=texelFetch(uXf,ivec2(0,id),0),q=texelFetch(uXf,ivec2(1,id),0); p=qrot(q,p*a.w)+a.xyz; n=qrot(q,n); }`, defines: { KEEP_LOCAL: true }, noEnv: true, uniforms: { uMelt: 0, uXf: this.tex }, ...opts }); this.item = owner.add(new Item(new Geo().build(), this.mat, { name }));
  }
  /** Build the mesh for these pieces. Everything starts hidden; place each with set(). */
  fill(pieces, detail = 1) { const g = new Geo(); this.n = Math.min(pieces.length, this.max); for (let i = 0; i < this.n; i++) g.add(shardGeo(pieces[i], i, detail)); this.item.mesh.free(); this.item.mesh = g.build(); this.xf.fill(0); this.upload(); return this; }
  /** p: world cm (or the frame of item.model), q: quaternion, s: size, 0 = hidden. Call upload() after a round of these. */
  set(i, p, q, s = 1) { this.xf.set([p[0], p[1], p[2], s, q[0], q[1], q[2], q[3]], i * 8); }
  get(i) { const o = i * 8, x = this.xf; return { p: [x[o], x[o + 1], x[o + 2]], s: x[o + 3], q: [x[o + 4], x[o + 5], x[o + 6], x[o + 7]] }; }
  hide(i) { this.xf[i * 8 + 3] = 0; }
  upload() { gl.bindTexture(gl.TEXTURE_2D, this.tex.id); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2, this.max, gl.RGBA, gl.FLOAT, this.xf); gl.bindTexture(gl.TEXTURE_2D, null); }
}
