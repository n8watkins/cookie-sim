// words.js: the only two things with writing on them. A brass maker's badge at the beginning, and a card in ink at the end.
import { Material, Item } from '../core/renderer.js';
import { roundedBox } from '../core/mesh.js';
import { texImage, freeTex } from '../core/gl.js';
import { m4, quat, clamp, rng } from '../core/mathx.js';
import { KNOB, RANGE } from './layout.js';
import { lookOf } from './bowl.js';

const sheet = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return texImage(c, { filter: 'mip' }); };
const fonts = () => Promise.all(['700 80px "Playfair Display SC"', '500 60px Caveat'].map(f => document.fonts.load(f, 'When It Goes Quiet'))).catch(() => {});

export const BADGE = { w: 15, h: 1.9 };
export class Badge {
  constructor(g) {
    const paint = () => sheet(1536, 192, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 122px "Playfair Display SC", Georgia, serif'; x.fillText('When It Goes Quiet', w / 2, h * 0.49, w * 0.90); x.strokeStyle = '#fff'; x.lineWidth = 5; x.strokeRect(17, 17, w - 34, h - 34); });
    this.tex = paint(); this.mat = new Material('badge', `uniform sampler2D uInk; uniform vec2 uSize; void surface(inout Surf s,in V v){ vec3 p=v.O; vec2 q=p.xy/uSize+0.5,e=vec2(0.012)/uSize; vec4 a=N3(p*0.22+0.4),b=N3(p*vec3(0.25,2.4,2.4)); float on=step(0.5,v.N.z); float k=smoothstep(0.18,0.55,texture(uInk,q).r)*on; /* a rough half-inked edge would catch more light than the brass, and draw every letter as a pale outline */ vec2 d=vec2(texture(uInk,q+vec2(e.x,0.0)).r-texture(uInk,q-vec2(e.x,0.0)).r,texture(uInk,q+vec2(0.0,e.y)).r-texture(uInk,q-vec2(0.0,e.y)).r)*on;
      float tarn=smoothstep(0.35,0.8,a.r+0.3*(a.g-0.5)); s.albedo=mix(vec3(0.80,0.56,0.27)*mix(1.0,0.55,tarn*0.7),vec3(0.010,0.008,0.007),sqrt(k)); s.metal=1.0-k; s.rough=mix(0.27+0.16*tarn+0.12*(b.g-0.5),0.92,smoothstep(0.7,1.0,k)); s.spec=mix(0.5,0.03,k); s.N=normalize(v.N+vec3(d*0.10*(1.0-k),0.0)+vec3(0.0,(b.r-0.5)*0.05,0.0)); s.Nd=v.N; }`, { uniforms: { uInk: this.tex, uSize: [BADGE.w, BADGE.h] } });
    this.item = g.r.add(new Item(roundedBox([BADGE.w, BADGE.h, 0.24], 0.09, 3).build(), this.mat, { name: 'badge', model: m4.trs([KNOB[0], -2.52, RANGE.z1 + 0.10]), bound: [KNOB[0], -2.5, RANGE.z1, 9] }));
    fonts().then(() => { const old = this.tex; this.tex = this.mat.uniforms.uInk = paint(); freeTex(old); });
  }
}

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const num = n => NUM[n = Math.round(n)] ?? String(n), many = (n, one, more = one + 's') => `${num(n)} ${Math.round(n) === 1 ? one : more}`, cap = s => s[0].toUpperCase() + s.slice(1);
/** What was done, never how well. */
export function inkOf(b) {
  const L = [], q = Math.round(b.butter.quiet); L.push(q < 0 ? 'Butter, taken off while it was still talking.' : q < 1 ? 'Butter, off the moment it went quiet.' : `Butter, ${many(q, 'second')} into the quiet.`);
  L.push(b.cuts ? `${cap(many(b.cuts, 'cut'))}${b.pieces[0]?.area > 3 ? ', one left whole' : ''}.` : 'The chocolate, left whole.'); if (b.folds) L.push(b.under > 0.25 ? `${cap(many(b.folds, 'fold'))}, with flour still showing.` : `${cap(many(b.folds, 'fold'))}.`);
  L.push(b.day < 0.06 ? 'Straight in, no waiting.' : b.day < 0.3 ? 'A little of the afternoon.' : b.day < 0.6 ? 'An hour of light.' : b.day < 0.9 ? 'Most of the light.' : 'All of the light.');
  L.push(b.quietFor < 0.5 ? 'Out before the last crackle.' : b.quietFor < 1.5 ? 'Out as it went quiet.' : `Out after ${many(b.quietFor, 'second')} of quiet.`); return L;
}
export const CARD = { w: 12.6, h: 9.0 };
/** A plain card with the ring the butter left on it. Call write(batch) while nobody is looking. */
export class Card {
  constructor(g) {
    this.g = g; this.tex = sheet(16, 16, (x, w, h) => { x.fillStyle = '#e9dfca'; x.fillRect(0, 0, w, h); });
    this.mat = new Material('card', `uniform sampler2D uInk; uniform vec2 uSize; void surface(inout Surf s,in V v){ vec3 p=v.O; vec2 q=p.xy/uSize+0.5; float on=step(0.5,v.N.z); vec4 t=texture(uInk,q); vec4 a=N3(p*0.9),b=N3(p*3.1); vec3 c=pow(mix(vec3(0.91,0.87,0.79),t.rgb,on),vec3(2.2)); s.albedo=c*(0.95+0.10*a.g); s.rough=mix(0.42,0.86,t.a); s.spec=0.35; s.sss=c*0.4; s.N=normalize(v.N+(vec3(a.r,b.r,a.g)-0.5)*0.10*vec3(1.0,1.0,0.0)); s.Nd=v.N; }`, { uniforms: { uInk: this.tex, uSize: [CARD.w, CARD.h] } });
    this.item = g.r.add(new Item(roundedBox([CARD.w, CARD.h, 0.05], 0.022, 2).build(), this.mat, { name: 'card', visible: false }));
  }
  write(b) {
    if (!this.inked) { this.inked = true; fonts().then(() => this.write(b)); }
    const old = this.tex, R = rng(b.seed ^ 0xca4d); this.lines = inkOf(b);
    this.tex = this.mat.uniforms.uInk = sheet(1512, 1080, (x, w, h) => {
      x.fillStyle = '#e9dfca'; x.fillRect(0, 0, w, h); const c = lookOf(b.butter.brown).tint.map(k => Math.round(255 * Math.pow(Math.exp(-k * 0.42), 1 / 2.2) * 0.93)); // the ring: butter in paper
      const cx = w * 0.84, cy = h * 0.76, r0 = h * 0.30; x.globalCompositeOperation = 'multiply'; for (let k = 0; k < 26; k++) { x.beginPath(); const j = R() * 6.28, sp = (R() - 0.5) * 16, wd = 3 + R() * 9; for (let i = 0; i <= 90; i++) { const a = i / 90 * 6.283, r = r0 + sp + 9 * Math.sin(a * 2 + j) + 5 * Math.sin(a * 5 + j * 3); x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.97); } x.strokeStyle = `rgba(${c},${0.05 + R() * 0.09})`; x.lineWidth = wd; x.stroke(); } const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r0); gr.addColorStop(0, `rgba(${c},0.04)`); gr.addColorStop(1, `rgba(${c},0.13)`); x.fillStyle = gr; x.beginPath(); x.arc(cx, cy, r0, 0, 6.29); x.fill();
      x.globalCompositeOperation = 'source-over'; x.textBaseline = 'alphabetic'; const n = this.lines.length, step = h * 0.86 / (n + 0.35); let fs = 108; x.font = `500 ${fs}px Caveat, "Segoe Print", cursive`; const wide = Math.max(...this.lines.map(l => x.measureText(l).width)); if (wide > w * 0.86) fs *= w * 0.86 / wide; this.lines.forEach((l, i) => { x.save(); x.translate(w * 0.07 + R() * 10, h * 0.07 + step * (i + 0.8)); x.rotate(-0.012 + (R() - 0.5) * 0.012); x.font = `500 ${fs}px Caveat, "Segoe Print", cursive`; x.fillStyle = 'rgba(28,30,52,0.90)'; x.fillText(l, 0, 0); x.restore(); });
    }); freeTex(old);
  }
  place(p, yaw = 0, lean = 0.2) { this.item.model = m4.trs(p, quat.mul(quat.axis([0, 1, 0], yaw), quat.axis([1, 0, 0], -lean))); this.item.bound = [...p, 9]; }
}
export { fonts };
