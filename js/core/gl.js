// gl.js: thin helpers over raw WebGL2. Not an engine: just the few things we need, named plainly.

export let gl = null;
export const caps = { float32: false, linear32: false, aniso: 0, parallel: null, timer: null };

export function initGL(canvas) {
  gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false, desynchronized: false,
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  const f32 = gl.getExtension('EXT_color_buffer_float');
  const f16 = f32 || gl.getExtension('EXT_color_buffer_half_float');
  if (!f16) throw new Error('This GPU cannot render to floating point textures.');
  gl.getExtension('EXT_float_blend');
  caps.float32 = !!f32;
  caps.linear32 = !!gl.getExtension('OES_texture_float_linear');
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  caps.aniso = an ? Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  caps.anisoEnum = an ? an.TEXTURE_MAX_ANISOTROPY_EXT : 0;
  caps.parallel = gl.getExtension('KHR_parallel_shader_compile');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  caps.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  caps.software = /swiftshader|llvmpipe|software/i.test(caps.renderer);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  _emptyVAO = gl.createVertexArray();
  return gl;
}

// ---------- textures ----------
const FMT = () => ({
  rgba8:   [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  srgb8:   [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE],
  rgb10a2: [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV],
  r8:      [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  rg8:     [gl.RG8, gl.RG, gl.UNSIGNED_BYTE],
  r16f:    [gl.R16F, gl.RED, gl.HALF_FLOAT],
  rg16f:   [gl.RG16F, gl.RG, gl.HALF_FLOAT],
  rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
  r11g11b10f: [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT],
  r32f:    [gl.R32F, gl.RED, gl.FLOAT],
  rg32f:   [gl.RG32F, gl.RG, gl.FLOAT],
  rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
  depth24: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
  depth32f:[gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
});
let _fmt = null;
const fmt = (f) => ((_fmt || (_fmt = FMT()))[f]);

/** Create a 2D texture. opts: {data, filter:'linear'|'nearest'|'mip', wrap:'clamp'|'repeat', levels, compare} */
export function tex2D(w, h, format = 'rgba8', opts = {}) {
  const [ifmt, efmt, type] = fmt(format);
  const t = { id: gl.createTexture(), w, h, format, target: gl.TEXTURE_2D, levels: 1, kind: '2d' };
  gl.bindTexture(gl.TEXTURE_2D, t.id);
  const mip = opts.filter === 'mip';
  t.levels = mip ? (opts.levels || Math.floor(Math.log2(Math.max(w, h))) + 1) : (opts.levels || 1);
  gl.texStorage2D(gl.TEXTURE_2D, t.levels, ifmt, w, h);
  if (opts.data) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, efmt, type, opts.data); }
  const nearest = opts.filter === 'nearest';
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
  const wr = opts.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  if (opts.compare) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  if (mip && caps.aniso && opts.aniso) gl.texParameterf(gl.TEXTURE_2D, caps.anisoEnum, caps.aniso);
  if (mip && opts.data) gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

export function texImage(source, opts = {}) { // canvas / ImageBitmap upload
  const w = source.width, h = source.height;
  const t = opts.into || tex2D(w, h, opts.format || 'srgb8', { filter: 'mip', aniso: true, ...opts, data: null });
  gl.bindTexture(gl.TEXTURE_2D, t.id);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!opts.premultiply);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  if (t.levels > 1) gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

export function tex3D(n, format = 'rgba8', opts = {}) {
  const [ifmt] = fmt(format);
  const t = { id: gl.createTexture(), w: n, h: n, d: n, format, target: gl.TEXTURE_3D, kind: '3d', levels: opts.mip ? Math.floor(Math.log2(n)) + 1 : 1 };
  gl.bindTexture(gl.TEXTURE_3D, t.id);
  gl.texStorage3D(gl.TEXTURE_3D, t.levels, ifmt, n, n, n);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, opts.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.REPEAT);
  gl.bindTexture(gl.TEXTURE_3D, null);
  return t;
}

export function texCube(n, format = 'rgba16f', levels = 1) {
  const [ifmt] = fmt(format);
  const t = { id: gl.createTexture(), w: n, h: n, format, target: gl.TEXTURE_CUBE_MAP, kind: 'cube', levels };
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, t.id);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, ifmt, n, n);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
  return t;
}

export function freeTex(t) { if (t && t.id) { gl.deleteTexture(t.id); t.id = null; } }
export function genMips(t) { gl.bindTexture(t.target, t.id); gl.generateMipmap(t.target); gl.bindTexture(t.target, null); }

// ---------- framebuffers ----------
/** fbo({color:[tex|{tex,level,layer,face}], depth:tex}) */
export function fbo({ color = [], depth = null }) {
  const f = { id: gl.createFramebuffer(), color, depth, w: 0, h: 0 };
  gl.bindFramebuffer(gl.FRAMEBUFFER, f.id);
  const bufs = [];
  color.forEach((c, i) => {
    const t = c.tex || c, level = c.level || 0;
    const at = gl.COLOR_ATTACHMENT0 + i;
    if (t.kind === 'cube') gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_CUBE_MAP_POSITIVE_X + (c.face || 0), t.id, level);
    else if (t.kind === '3d') gl.framebufferTextureLayer(gl.FRAMEBUFFER, at, t.id, level, c.layer || 0);
    else gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t.id, level);
    bufs.push(at);
    f.w = Math.max(1, t.w >> level); f.h = Math.max(1, t.h >> level);
  });
  if (depth) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.id, 0);
    if (!color.length) { f.w = depth.w; f.h = depth.h; }
  }
  if (bufs.length) gl.drawBuffers(bufs); else { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete 0x' + st.toString(16) + ' ' + color.map(c => (c.tex || c).format).join(','));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return f;
}
export function bindFbo(f, w, h) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.id : null);
  gl.viewport(0, 0, w || (f ? f.w : gl.canvas.width), h || (f ? f.h : gl.canvas.height));
}
export function freeFbo(f) { if (f && f.id) { gl.deleteFramebuffer(f.id); f.id = null; } }

/** A ping-pong set of one or more textures updated by a full-screen pass. */
export class PingPong {
  constructor(w, h, formats, opts = {}) {
    const mk = () => formats.map(f => tex2D(w, h, f, opts));
    this.w = w; this.h = h;
    this.a = mk(); this.b = mk();
    this.fa = fbo({ color: this.a }); this.fb = fbo({ color: this.b });
  }
  get read() { return this.a; }
  get writeFbo() { return this.fb; }
  swap() { [this.a, this.b] = [this.b, this.a]; [this.fa, this.fb] = [this.fb, this.fa]; }
  clear(values) {
    for (const f of [this.fa, this.fb]) {
      bindFbo(f);
      this.a.forEach((_, i) => gl.clearBufferfv(gl.COLOR, i, (values && values[i]) || [0, 0, 0, 0]));
    }
  }
  free() { this.a.concat(this.b).forEach(freeTex); freeFbo(this.fa); freeFbo(this.fb); }
}

// ---------- programs ----------
const chunks = new Map();
/** Register a reusable GLSL chunk: #include <name> */
export function chunk(name, src) { chunks.set(name, src); }
function expand(src, seen = new Set()) {
  return src.replace(/^[ \t]*#include <([\w.-]+)>[ \t]*$/gm, (_, n) => {
    if (seen.has(n)) return '';
    if (!chunks.has(n)) throw new Error('Unknown GLSL chunk: ' + n);
    seen.add(n);
    return expand(chunks.get(n), seen);
  });
}
const FULL_VS = `out vec2 uv; void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); uv=p; gl_Position=vec4(p*2.0-1.0,0.0,1.0); }`;

const programs = [];
export class Program {
  /** defines: object of name->value. fs/vs without #version line. */
  constructor(name, vs, fs, defines = {}) {
    this.name = name;
    const def = Object.entries(defines).filter(([, v]) => v !== false && v != null).map(([k, v]) => `#define ${k} ${v === true ? 1 : v}\n`).join('');
    const head = `#version 300 es\n${def}precision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler3D;\nprecision highp samplerCube;\nprecision highp sampler2DShadow;\n`;
    this.srcV = head + '#define VERTEX\n' + expand(vs || FULL_VS);
    this.srcF = head + '#define FRAGMENT\n' + expand(fs);
    this.vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(this.vs, this.srcV); gl.compileShader(this.vs);
    this.fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(this.fs, this.srcF); gl.compileShader(this.fs);
    this.id = gl.createProgram();
    gl.attachShader(this.id, this.vs); gl.attachShader(this.id, this.fs);
    gl.linkProgram(this.id);
    this.linked = false; this.u = null;
    programs.push(this);
  }
  /** true once the driver has finished (never blocks when the parallel-compile extension exists) */
  get done() {
    if (this.linked) return true;
    if (caps.parallel) return gl.getProgramParameter(this.id, caps.parallel.COMPLETION_STATUS_KHR);
    return true;
  }
  finish() {
    if (this.linked) return this;
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) {
      const show = (sh, src, kind) => {
        const log = gl.getShaderInfoLog(sh);
        if (!log || !/error/i.test(log)) return '';
        const lines = src.split('\n');
        const hits = [...log.matchAll(/ERROR: \d+:(\d+)/g)].slice(0, 6).map(m => +m[1]);
        return `\n--- ${kind} ---\n${log}\n` + hits.map(n => lines.slice(Math.max(0, n - 3), n + 2).map((l, k) => `${Math.max(0, n - 3) + k + 1}: ${l}`).join('\n')).join('\n...\n');
      };
      const msg = `Program ${this.name} failed: ${gl.getProgramInfoLog(this.id)}` + show(this.vs, this.srcV, 'vertex') + show(this.fs, this.srcF, 'fragment');
      throw new Error(msg);
    }
    this.linked = true;
    const n = gl.getProgramParameter(this.id, gl.ACTIVE_UNIFORMS);
    this.u = {}; this.samplers = {}; let unit = GLOBAL_UNITS;
    gl.useProgram(this.id); _cur = this.id;
    for (let i = 0; i < n; i++) {
      const inf = gl.getActiveUniform(this.id, i);
      const loc = gl.getUniformLocation(this.id, inf.name);
      if (!loc) continue;
      const nm = inf.name.replace(/\[0\]$/, '');
      const T = inf.type;
      if (T === gl.SAMPLER_2D || T === gl.SAMPLER_3D || T === gl.SAMPLER_CUBE || T === gl.SAMPLER_2D_SHADOW) {
        const fixed = globalTextures.get(nm);
        const un = fixed ? fixed.unit : unit++;
        gl.uniform1i(loc, un);
        this.samplers[nm] = { unit: un, target: T === gl.SAMPLER_3D ? gl.TEXTURE_3D : T === gl.SAMPLER_CUBE ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, fixed: !!fixed };
      } else this.u[nm] = { loc, type: T, size: inf.size };
    }
    const bi = gl.getUniformBlockIndex(this.id, 'Frame');
    if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(this.id, bi, 0);
    return this;
  }
  use() { this.finish(); if (_cur !== this.id) { gl.useProgram(this.id); _cur = this.id; } return this; }
  set(vals) {
    for (const k in vals) {
      const v = vals[k];
      const s = this.samplers[k];
      if (s) { if (v && v.id) { gl.activeTexture(gl.TEXTURE0 + s.unit); gl.bindTexture(v.target, v.id); } continue; }
      const u = this.u[k]; if (!u || v == null) continue;
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.INT: case gl.BOOL: u.size > 1 ? gl.uniform1iv(u.loc, v) : gl.uniform1i(u.loc, v); break;
        case gl.INT_VEC2: gl.uniform2iv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        default: throw new Error('Unhandled uniform type for ' + k);
      }
    }
    return this;
  }
}
let _cur = null;
export function resetProgramCache() { _cur = null; }
export function pendingPrograms() { return programs.filter(p => !p.done).length; }
export function programCount() { return programs.length; }

// Texture units reserved for things every material may read (shadows, environment, noise).
const GLOBAL_UNITS = 6;
const globalTextures = new Map(); // name -> {unit, tex}
export function setGlobalTexture(name, unit, tex) { globalTextures.set(name, { unit, tex }); if (tex) bindGlobal(name); }
export function bindGlobal(name) { const g = globalTextures.get(name); if (g && g.tex && g.tex.id) { gl.activeTexture(gl.TEXTURE0 + g.unit); gl.bindTexture(g.tex.target, g.tex.id); } }
export function bindGlobals() { for (const n of globalTextures.keys()) bindGlobal(n); }
/** Reserve names before any program links, so samplers get their fixed units. */
export function reserveGlobals(names) { names.forEach((n, i) => { if (i >= GLOBAL_UNITS) throw new Error('too many globals'); if (!globalTextures.has(n)) globalTextures.set(n, { unit: i, tex: null }); }); }

/** Full-screen pass helper. */
let _emptyVAO = null;
export function pass(prog, target, uniforms, w, h) {
  bindFbo(target, w, h);
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  prog.use().set(uniforms || {});
  gl.bindVertexArray(_emptyVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
export const fullProgram = (name, fs, defines) => new Program(name, null, 'in vec2 uv;\n' + fs, defines);
export function emptyVAO() { return _emptyVAO; }

// ---------- uniform buffer with named std140 fields ----------
export class UBO {
  constructor(binding, fields) { // fields: [name, kind(vec4|mat4), count?]
    this.off = {}; let o = 0;
    for (const [n, k, c = 1] of fields) { this.off[n] = o; o += (k === 'mat4' ? 16 : 4) * c; }
    this.data = new Float32Array(o);
    this.id = gl.createBuffer(); this.binding = binding;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.id);
    gl.bufferData(gl.UNIFORM_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, binding, this.id);
  }
  set(name, arr, idx = 0, stride = 4) { this.data.set(arr, this.off[name] + idx * stride); }
  upload() { gl.bindBuffer(gl.UNIFORM_BUFFER, this.id); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data); gl.bindBufferBase(gl.UNIFORM_BUFFER, this.binding, this.id); }
}

// ---------- pixel readback (tests, thumbnails) ----------
export function readPixels(f, x, y, w, h, float = true) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.id : null);
  const out = float ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4);
  gl.readPixels(x, y, w, h, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return out;
}
