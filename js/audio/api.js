// api.js: the words the scenes use to talk to the sound. Scenes never touch Web Audio; they call these. Anything that is not
// implemented yet is silent, so a scene can be built before its sound exists.
const quiet = () => {};
const group = impl => new Proxy(impl || {}, { get: (t, k) => k in t ? t[k] : quiet });
export class SilentAudio {
  constructor() { this.ready = false; this.time = 0; this.log = null; return new Proxy(this, { get: (t, k) => k in t ? t[k] : (t[k] = group()) }); }
  unlock() {} update() {} pause() {} resume() {} muffle() {}
}
export { group };
