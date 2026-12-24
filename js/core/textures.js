// textures.js: tiling noise baked once on the GPU so materials can be rich without being slow.
import { gl, tex2D, tex3D, fbo, pass, fullProgram, genMips, setGlobalTexture, freeFbo } from './gl.js';

const NOISE3D_FS = `
#include <hash>
uniform float uZ; uniform float uN; out vec4 o;
ivec3 wrap(ivec3 p,int m){ return ivec3((p.x%m+m)%m,(p.y%m+m)%m,(p.z%m+m)%m); }
vec3 grad(ivec3 p,int m,int sd){ vec3 g=h33(wrap(p,m)+ivec3(sd*31,sd*17,sd*7))*2.0-1.0; return normalize(g+1e-4); }
float pn(vec3 p,int m,int sd){ vec3 i=floor(p),f=p-i; ivec3 c=ivec3(i); vec3 u=f*f*f*(f*(f*6.0-15.0)+10.0);
  #define G(x,y,z) dot(grad(c+ivec3(x,y,z),m,sd),f-vec3(x,y,z))
  return mix(mix(mix(G(0,0,0),G(1,0,0),u.x),mix(G(0,1,0),G(1,1,0),u.x),u.y),mix(mix(G(0,0,1),G(1,0,1),u.x),mix(G(0,1,1),G(1,1,1),u.x),u.y),u.z); }
void main(){ vec3 q=vec3(uv,uZ); int m=8; vec3 p=q*8.0; ivec3 c=ivec3(floor(p)); vec3 f=fract(p); float a=9.0,b=9.0;
  for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ ivec3 g=ivec3(i,j,k); vec3 r=vec3(g)+h33(wrap(c+g,m)+ivec3(5,9,13))-f; float d=dot(r,r); if(d<a){ b=a; a=d; } else if(d<b) b=d; }
  a=sqrt(a); b=sqrt(b); o=vec4(pn(q*8.0,8,1)*0.85+0.5,pn(q*16.0,16,2)*0.85+0.5,a,b-a); }`;

const DETAIL_FS = `
#include <hash>
out vec4 o;
ivec2 wr(ivec2 p,int m){ return ivec2((p.x%m+m)%m,(p.y%m+m)%m); }
vec3 vor(vec2 p,int m){ ivec2 c=ivec2(floor(p)); vec2 f=fract(p); float a=9.0,b=9.0; float id=0.0; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ ivec2 g=ivec2(i,j); vec2 r=vec2(g)+h22(wr(c+g,m))-f; float d=dot(r,r); if(d<a){ b=a; a=d; id=h21(wr(c+g,m)+ivec2(77,3)); } else if(d<b) b=d; } return vec3(sqrt(a),sqrt(b),id); }
float gn(vec2 p,int m,int s){ ivec2 c=ivec2(floor(p)); vec2 f=fract(p),u=f*f*f*(f*(f*6.0-15.0)+10.0);
  #define GG(x,y) dot(normalize(h22(wr(c+ivec2(x,y),m)+ivec2(s*13,s*29))*2.0-1.0+1e-4),f-vec2(x,y))
  return mix(mix(GG(0,0),GG(1,0),u.x),mix(GG(0,1),GG(1,1),u.x),u.y); }
void main(){ vec3 v=vor(uv*96.0,96); float g=0.0,a=0.5; int m=16; for(int i=0;i<6;i++){ g+=a*gn(uv*float(m),m,i); m*=2; a*=0.55; }
  float fib=0.0; a=0.5; m=8; for(int i=0;i<5;i++){ fib+=a*gn(vec2(uv.x*float(m)*8.0,uv.y*float(m)),m*8,i+9); m*=2; a*=0.6; }
  o=vec4(sat01(v.y-v.x),v.z,g*0.9+0.5,fib+0.5); }`.replace('#include <hash>', '#include <hash>\nfloat sat01(float x){ return clamp(x,0.0,1.0); }');

export function bakeSharedTextures(n3 = 96) {
  const noise = tex3D(n3, 'rgba16f', { mip: true });
  const p = fullProgram('noise3d', NOISE3D_FS);
  for (let z = 0; z < n3; z++) { const f = fbo({ color: [{ tex: noise, layer: z }] }); pass(p, f, { uZ: (z + 0.5) / n3, uN: n3 }); freeFbo(f); }
  genMips(noise); setGlobalTexture('uNoise', 4, noise);
  const det = tex2D(1024, 1024, 'rgba8', { filter: 'mip', wrap: 'repeat', aniso: true });
  const f = fbo({ color: [det] }); pass(fullProgram('detail2d', DETAIL_FS), f, {}); freeFbo(f); genMips(det); setGlobalTexture('uDetail', 5, det);
  return { noise, det };
}
