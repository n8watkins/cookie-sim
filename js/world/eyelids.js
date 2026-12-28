// eyelids.js: what you see with your eyes closed. Never black: daylight comes through the lids, dim and red and uneven, warmer on the side
// the light is on, breathing slowly. One quad in front of the lens.
//   eyes.shut(sec) eyes.open(sec)     how fast they move. eyes.k: 0 open .. 1 closed
//   eyes.bite(k)                      a jolt through the jaw: the red dips and comes back
import { Material, Item } from '../core/renderer.js';
import { Geo } from '../core/mesh.js';
import { clamp } from '../core/mathx.js';

const RED = `
uniform float uK,uDip,uPress; uniform vec2 uWarm; // where the light comes from on the screen
void surface(inout Surf s,in V v){ vec2 q=v.uv*2.0-1.0; float t=F_jit.w; q+=vec2(0.012*sin(t*0.9),0.02*sin(t*0.7))*uK;
  float a=N3(vec3(q*0.055+0.2,t*0.0045)).r-0.5,b=N3(vec3(q*vec2(0.10,0.16)+0.6,t*0.008+0.3)).r-0.5,c=N3(vec3(q*0.33+0.1,t*0.004)).g-0.5; // clouds that drift the way they do when you look at nothing
  float vein=pow(1.0-abs(gn2(q*vec2(1.5,2.3)+vec2(b*3.0,a*3.0))),9.0)*(0.5+a); float side=exp(-dot(q-uWarm,q-uWarm)*0.42); float br=0.90+0.10*sin(t*1.25); float g=(0.32+0.85*side+0.75*a+0.45*b+0.12*c-0.13*vein)*br*(1.0-0.62*uDip); g=max(g,0.10)*(1.0-0.30*dot(q,q)*0.5);
  vec3 col=mix(vec3(0.030,0.0022,0.0018),vec3(0.135,0.0165,0.0062),clamp(g,0.0,1.3)); col*=0.55+0.55*g; col+=vec3(0.020,0.004,0.001)*uPress*side;
  // the lids meet a little below the middle, dark lashes first
  float lid=(1.0-uK)*1.55; float edge=q.y+0.22+0.10*q.x*q.x; float up=smoothstep(lid-0.45,lid+0.25,edge+0.001),dn=smoothstep(lid*0.6-0.35,lid*0.6+0.25,-edge); float al=uK>=1.0?1.0:clamp(max(up,dn)+smoothstep(0.55,1.0,uK),0.0,1.0)*smoothstep(0.0,0.08,uK); col*=mix(0.35,1.0,smoothstep(0.6,1.0,uK));
  s.emit=col/max(F_misc.w,0.05); s.alpha=al; }`;
export class Eyelids {
  constructor(r) {
    const g = new Geo(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => g.vert([a, b, 0], [0, 0, 1], [a * 0.5 + 0.5, b * 0.5 + 0.5])); g.quad(0, 1, 2, 3);
    this.mat = new Material('eyelids', RED, { blend: 'alpha', unlit: true, twoSided: true, world: `void world(inout vec3 w,inout vec3 n){ vec4 q=F_invViewProj*vec4(aPos.xy*1.02,-0.80,1.0); w=q.xyz/q.w; n=-F_camDir.xyz; }`, uniforms: { uK: 0, uDip: 0, uPress: 0, uWarm: [-0.9, 0.7] } });
    this.item = r.add(new Item(g.build(), this.mat, { name: 'eyelids', order: 1000, visible: false })); this.k = 0; this.to = 0; this.rate = 5; this.dip = 0; this.dipV = 0; this.press = 0; this.pressTo = 0;
  }
  shut(sec = 0.2) { this.to = 1; this.rate = 1 / Math.max(sec, 0.01); } open(sec = 1.2) { this.to = 0; this.rate = 1 / Math.max(sec, 0.01); this.pressTo = 0; }
  set(k) { this.k = this.to = k; this.dip = this.dipV = 0; this._push(); }
  bite(k) { this.dipV += k * 26; }
  update(dt) { if (this.k === 0 && this.to === 0) { this.item.visible = false; return; } this.k += clamp(this.to - this.k, -dt * this.rate, dt * this.rate); this.dipV += (-this.dip * 90 - this.dipV * 13) * dt; this.dip = clamp(this.dip + this.dipV * dt, -0.15, 1); this.press += (this.pressTo - this.press) * (1 - Math.pow(0.001, dt)); this._push(); }
  _push() { const U = this.mat.uniforms; U.uK = this.k * this.k * (3 - 2 * this.k); U.uDip = this.dip; U.uPress = this.press; this.item.visible = this.k > 0; }
}
