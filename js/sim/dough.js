// dough.js: what dough does in heat, as numbers. One set of constants drives both the height field you see
// (tray.js, on the GPU) and the small per-cookie twin below (on the CPU) that tells the sound and the light what each
// cookie is up to. The constants were fitted to measured spread, height, temperature and colour curves; see tools/fit.
import { clamp, lerp } from '../core/mathx.js';

export const D = {
  M: 0.0031143, yraw: 0.64879, ymelt: 0.015, Tm0: 25.008, Tm1: 34.455, thin: 0.048391,           // flow
  Rb: 265.74, Rt: 695.2, kk: 40, cp: 3.5043, lat: 0.001, Hmin: 1.1, evap: 0.42762,   // heat
  setR: 0.023493, setT0: 82, setT1: 92.272, setE: 0.84758,                                   // structure
  Gm: 0.83604, gT0: 29.569, gT1: 82.817, gtau: 12.642, coolG: 0.50633, coolU: 0.23668,     // gas
  phi0: 0.29838, phiD: 0.15203, phiE: 0.23949, taus: 51.77,                                   // the top surface
  dryR: 0.0016694, dT0: 45.763, dT1: 127.38, dHk: 0.82179, dE: 1.8951,                             // water leaving the body
  skR: 0.003856, skT0: 92, skT1: 101.61, skE: 4.9514,                                       // water leaving the skin (shine)
};
export const KMAX = 0.03; // cap on the flow coefficient, cm^2/s; sets the time step

/** How the baker's choices bend the physics. Every field is a plain number so a batch can be stored and replayed. */
export const DOUGH = {
  chill: 0,     // 0 straight from the bowl .. 1 an afternoon on the cold sill
  gluten: 0,    // 0 stopped at the last white thread .. 1 folded far too long
  under: 0,     // 0 .. 1 stopped while there were still white sheets
  browned: 0.5, // butter: 0 pulled while loud, 0.5 hazelnut, 1 chestnut, 1.5 burnt
  gloss: 0.7,   // sugar dissolved: 0 gritty .. 1 whisked until quiet
  dust: 0.1,    // how much of the chocolate went to dust and splinters
};
export function factors(d) {
  return {
    T0: lerp(21, 7, d.chill), mk: (1 - 0.42 * d.gluten) * (1 - 0.18 * d.chill) * (1 + 0.10 * d.under), yk: (1 + 1.1 * d.gluten) * (1 + 0.35 * d.chill),
    gk: 1 + 0.10 * d.gluten, setk: 1 + 0.12 * d.gluten, brown: 1 + 0.12 * d.chill + 0.10 * d.browned, skk: 1,
  };
}

const ss = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

/** One cookie, seen as a disc. Cheap enough to run for every lump, every tick. */
export class CookieTwin {
  constructor(r0, h0, f, N = 56) {
    this.N = N; this.dr = Math.max(6.4, r0 * 2.45) / N; this.f = f; const mk = () => new Float64Array(N);
    this.h = mk(); this.g = mk(); this.T = mk(); this.Ts = mk(); this.st = mk(); this.dry = mk(); this.sk = mk(); this.bt = mk(); this.bb = mk(); this.m = mk(); this.ty = mk(); this.q = mk(); this.disp = mk(); this.old = mk(); this.tmp = mk(); this.vc = mk();
    for (let i = 0; i < N; i++) { const x = (i + 0.5) * this.dr / r0; this.h[i] = x < 1 ? h0 * Math.pow(1 - Math.pow(x, 2.5), 0.56) : 0; this.T[i] = this.Ts[i] = x < 1 ? f.T0 : 22; }
    this.time = 0; this.boil = 0; this.boilPeak = 1e-6;
  }
  /** dt: oven seconds. Ta: air at this cookie, Tt: tray, cooling: out of the oven. */
  step(dt, Ta, Tt, cooling) {
    const { N, dr, h, g, T, Ts, st, dry, sk, bt, bb, m, ty, q, disp, old, tmp, vc, f } = this; const sub = Math.max(1, Math.ceil(dt * 4.6 * KMAX / (dr * dr))), hs = dt / sub;
    for (let i = 0; i < N; i++) { const s = 1 - st[i]; m[i] = f.mk * D.M * ss(D.Tm0, D.Tm1, T[i]) * Math.exp(D.thin * (clamp(T[i], 30, 90) - 40)) * s * s * s; ty[i] = f.yk * (D.yraw + (D.ymelt - D.yraw) * ss(20, D.Tm1, T[i])) * (1 + 3 * st[i]); disp[i] = 0; old[i] = h[i]; }
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N - 1; i++) { const d = h[i + 1] * (1 + g[i + 1]) - h[i] * (1 + g[i]); const j = d > 0 ? i + 1 : i, hu = h[j]; if (hu <= 0) { q[i] = 0; continue; } const sl = Math.abs(d) / dr; const ex = Math.max(0, sl - ty[j] / Math.max(hu, 0.05)) / Math.max(sl, 1e-4); q[i] = Math.min(m[j] * hu * hu * hu, KMAX) * ex * d / dr; disp[i] -= q[i] * hs; }
      q[N - 1] = 0; for (let i = 0; i < N; i++) { h[i] += hs * (q[i] * (i + 1) - (i ? q[i - 1] * i : 0)) / ((i + 0.5) * dr); if (h[i] < 0) h[i] = 0; }
    }
    vc[0] = 0; for (let i = 1; i < N; i++) vc[i] = clamp(1.35 * disp[i - 1] / Math.max(disp[i - 1] > 0 ? h[i - 1] : h[i], 0.08), -0.2, 0.2);
    for (const F of [T, Ts, st, dry, sk, g, bt, bb]) { for (let i = 0; i < N; i++) { const fi = clamp((i + 0.5) - vc[i] / dr, 0.5, N - 0.5) - 0.5; const i0 = Math.min(N - 2, Math.max(0, Math.floor(fi))), fr = fi - i0; tmp[i] = F[i0] * (1 - fr) + F[i0 + 1] * fr; } for (let i = 1; i < N; i++) if (h[i] > 0.004 && old[i] <= 0.004) tmp[i] = tmp[i - 1]; F.set(tmp); }
    tmp.set(T); let boil = 0;
    for (let i = 0; i < N; i++) {
      if (h[i] <= 0.004) { T[i] = Ts[i] = 22; st[i] = dry[i] = sk[i] = g[i] = bt[i] = bb[i] = 0; continue; }
      const H = clamp(h[i], D.Hmin, 4), e2 = 1 - ss(0.15, 0.9, h[i]);
      const Ub = 1 / (D.Rb + H * D.kk), Ut = 1.25 / (D.Rt + H * D.kk); let lap = 0; if (i < N - 1 && h[i + 1] > 0.004) lap += (tmp[i + 1] - tmp[i]) * (i + 1) / ((i + 0.5) * dr * dr); if (i > 0) lap += (tmp[i - 1] - tmp[i]) * i / ((i + 0.5) * dr * dr);
      const ev = 1 - D.evap * ss(70, 100, T[i]) * (1 - dry[i]); T[i] += dt * (((Ub * (Tt - T[i]) + Ut * (1 + 0.7 * e2) * (Ta - T[i])) / (D.cp * H)) * ev + D.lat * lap); const cap = 99 + 62 * ss(0.55, 1, dry[i]); if (T[i] > cap) T[i] += (cap - T[i]) * 0.85;
      const teq = T[i] + (Ta - T[i]) * (D.phi0 + D.phiD * dry[i] + D.phiE * e2); Ts[i] += (teq - Ts[i]) * (1 - Math.exp(-dt / D.taus));
      dry[i] = clamp(dry[i] + dt * D.dryR * ss(D.dT0, D.dT1, Ts[i]) * (1.08 - dry[i]) / (D.dHk * 0.7 + 0.62 * H) * (1 + D.dE * e2), 0, 1);
      const dsk = dt * f.skk * D.skR * ss(D.skT0, D.skT1, Ts[i]) * (1 + D.skE * e2) * (1.1 - sk[i]); if (sk[i] < 0.8) boil += dsk * (i + 0.5) * dr * dr; sk[i] = clamp(sk[i] + dsk, 0, 1);
      st[i] = clamp(st[i] + dt * f.setk * D.setR * ss(D.setT0, D.setT1, T[i]) * (1 - st[i]) * (1 + D.setE * e2), 0, 1);
      const tg = 0.45 + 0.55 * ss(0.10, 0.55, h[i]);
      if (!cooling) { const gt = f.gk * D.Gm * ss(D.gT0, D.gT1, T[i]) * tg * (1 - 0.12 * ss(94, 104, T[i])); g[i] += (gt - g[i]) * (1 - Math.exp(-dt / D.gtau)) * (gt > g[i] ? 1 - 0.85 * st[i] : 0.10 + 0.2 * (1 - st[i])); }
      else { const gt = f.gk * D.Gm * (D.coolU + (D.coolG - D.coolU) * st[i] * st[i]) * tg; if (gt < g[i]) g[i] += (gt - g[i]) * (1 - Math.exp(-dt / 52)); }
      bt[i] += f.brown * dt * 0.014 / 60 * Math.exp(0.0493 * (Ts[i] - 120)) * ss(0.35, 0.8, sk[i]); const Tb = T[i] + (Tt - T[i]) * (0.42 + 0.40 * dry[i]); bb[i] += f.brown * dt * 0.014 / 60 * Math.exp(0.0493 * (Tb - 120)) * ss(0.02, 0.3, dry[i]);
    }
    this.boil = boil / dt; if (this.boil > this.boilPeak) this.boilPeak = this.boil; this.time += dt;
  }
  /** What an experienced eye would notice. */
  look() {
    const { N, dr, h, g, sk, bt, dry, T, st } = this; let k = 0, coin = 0, vol = 0; for (let i = 0; i < N; i++) { if (h[i] > 0.05) k = i + 1; if (h[i] > 0.05 && sk[i] < 0.5) coin = i + 0.5; vol += h[i] * (1 + g[i]) * 2 * Math.PI * (i + 0.5) * dr * dr; }
    const ir = Math.max(0, k - 3); return { radius: k * dr, coin: k ? coin / k : 0, boil: this.boil, boilPeak: this.boilPeak, rimBrown: bt[ir], midBrown: bt[0], rimDry: dry[ir], midDry: dry[0], core: T[0], rimT: T[ir], set: st[0], height: h[0] * (1 + g[0]), rimHeight: h[ir] * (1 + g[ir]), volume: vol };
  }
  /** Dryness, browning and height along the radius, 0 = middle .. 1 = rim. Used by the crunch. */
  at(u) { const l = this.look(); const i = clamp(Math.floor(u * l.radius / this.dr), 0, this.N - 1); return { dry: this.dry[i], brown: this.bt[i], h: this.h[i] * (1 + this.g[i]), T: this.T[i], set: this.st[i], skin: this.sk[i] }; }
}

/** The oven as a thing with its own temperature, that loses heat when you open the door. */
export class Oven {
  constructor(set = 190, hot = [-1, -1]) { this.set = set; this.lit = true; this.cav = set; this.air = 22; this.tray = 22; this.door = 0; this.inside = false; this.hot = hot; }
  /** cav: the oven itself. air: what the tray is standing in. */
  step(dt) {
    const d = clamp(this.door, 0, 1), target = this.lit ? lerp(this.set, this.set * 0.42, clamp(d * 1.3, 0, 1)) : 23, tau = d > 0.02 ? lerp(60, 16, d) : this.lit ? 25 : 700; this.cav += (target - this.cav) * (1 - Math.exp(-dt / tau));
    if (this.inside) { this.air = this.cav; this.tray += ((this.air - 9) - this.tray) * (1 - Math.exp(-dt / 105)); }
    else { this.air += (23 - this.air) * (1 - Math.exp(-dt / 6)); this.tray += (24 - this.tray) * (1 - Math.exp(-dt / 150)); }
  }
  /** Extra degrees at a spot on the tray (u, v in -1..1). */
  hotAt(u, v) { return 13 * clamp(0.5 + 0.42 * (u * this.hot[0] + v * this.hot[1]), 0, 1.35) - 4; }
}
