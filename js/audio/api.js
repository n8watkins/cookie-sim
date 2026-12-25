// api.js: the words the scenes use to talk to the sound. Scenes never touch Web Audio; they say what is happening and how hard.
//
//   g.audio.pan.pop(0.6, -0.3)
//
// Two kinds of word. A HIT is one event: call it in the frame the thing happens. A FLOW is something that lasts: call it every frame
// with what is true now (it fades by itself about 0.2 s after you stop calling, so nothing can get stuck). Amounts are 0..1 unless
// a unit is given. x is left..right on the screen, -1..1, and always optional. Anything not implemented yet is silent.
export const WORDS = {
  fire: { tick: 'hit(k) one click of the igniter as the knob turns; k = how far round', whoomp: 'hit(fire) the gas catches', level: 'state(v) the breath of the flame; stays until changed, 0 = out' },
  room: { day: 'state(t) 0 afternoon .. 1 dusk: what is outside the window', at: "state(name) which corner the lens is in: 'hob' 'bowl' 'board' 'tray' 'oven' 'dark'" },
  pan: { slide: 'flow(cm per s) enamel dragged over iron', knock: 'hit(k) pan set down', lift: 'hit(k) pan taken up', boil: 'flow({level, pops, foam, hiss}) level = loudness of the crackle bed, pops = single pops per second, foam = soft fizz', pop: 'hit(size, x) one bubble you can see bursting', bump: 'hit(k, x) the block hits the wall', press: 'hit(k) thumb into cold butter', swirl: 'flow(v) liquid going round', tick: 'hit(k) hot iron shrinking' },
  bowl: { pour: 'flow(v) butter falling into sugar', slump: 'hit(k) the sandcastle sits down', tap: 'hit(k) egg against the rim', crack: 'hit(k) the shell opens', shell: 'hit(k) a chip falls in', plop: 'hit(k) the egg lands', whisk: 'flow({speed, grit, wet}) grit 1 = gravel .. 0 = silk', scrape: 'flow(v) spoon along the bowl', flour: 'flow(v) soft landslide', chips: 'hit(n, k) chocolate falls in', fold: 'flow({speed, stiff, dry}) the spoon through dough', notch: 'hit(k) the bowl turned a notch', knock: 'hit(k) the bowl set down or bumped' },
  slab: { knife: 'flow(cm per s) blade sliding along the chocolate', line: 'hit(k) the edge drops over a moulded line while it slides', rest: 'hit(k) the edge comes down on the chocolate with no weight on it', load: 'flow(k) the creak while it takes the weight', snap: 'hit({size, clean, force}) it gives', stab: 'hit(k) it bursts', tap: 'hit(k) blade meets the board', skitter: 'hit(n, k) splinters bouncing', turn: 'flow(v) the board turning on stone', eat: 'hit(size) a piece in your mouth', sweep: 'flow(v) pieces pushed over wood' },
  dough: { press: 'flow(k) fingers going in', stretch: 'flow(k) the neck pulling thin', tear: 'hit(k) it lets go', drop: 'hit({mass, height}) a lump lands on paper', pick: 'hit(k) a lump taken up again', slide: 'flow(cm per s) the tray on stone' },
  oven: { door: 'flow(v) hinge moving, signed: + opening', shut: 'hit(k) the door meets the frame', open: 'hit(k) the door at the bottom of its swing', rack: 'flow(cm per s) tray along the wires', home: 'hit(k) the tray knocks the back', gap: 'flow(k) how far open the door is: the roar and the room come in', crackle: 'hit({size, gain, x}) one bubble in the cookie you are looking at', fizz: 'flow({rate, gain, x}) the other cookies, underneath', glass: 'state(k) 0 = in the room .. 1 = ear against the glass: everything but the oven goes dull' },
  tray: { lift: 'hit(k)', thud: 'hit({height, mass}) dropped on stone, height in cm', tick: 'hit(k) cooling steel', salt: 'hit({n, k, stuck}) flakes landing; stuck = share that stuck' },
  eat: { flop: 'hit(k) it hangs like a wet sock', crack: 'hit({k, dry, thick}) the rim gives', tear: 'flow({k, wet}) crumb coming apart', string: 'hit(k) a strand of chocolate parts', crumb: 'hit(k) crumbs landing', close: 'hit({u0, u1, dry, thick, cold, size}) teeth through a band of cookie: u0..u1 = 0 middle .. 1 rim', open: 'hit(k) the jaw lets go', chew: 'hit(k)' },
  time: { run: 'flow({fizz, back}) the turn: how loud the cookie would be at this second; back = running backwards' },
  card: { paper: 'hit(k) the card set down' },
};
const quiet = () => {}, told = new Set();
/** Wrap an object of sounds so that anything it does not have is silent. Words that are not in WORDS are reported once. */
export const group = (impl, name = '') => new Proxy(impl || {}, { get: (t, k) => { if (k in t) return t[k]; if (typeof k === 'string' && WORDS[name] && !WORDS[name][k] && !told.has(name + k)) { told.add(name + k); console.warn(`audio.${name}.${k} is not a word yet: add it to js/audio/api.js`); } return quiet; } });
export class SilentAudio {
  constructor() { this.ready = false; this.time = 0; for (const n of Object.keys(WORDS)) this[n] = group(null, n); return new Proxy(this, { get: (t, k) => { if (k in t) return t[k]; if (typeof k === 'string' && k !== 'then') console.warn('audio.' + k + ' is not a group in js/audio/api.js'); return t[k] = group(); } }); }
  unlock() {} update(dt, g) {} pause() {} resume() {}
  /** Everything goes dull and close: 0 open air .. 1 underwater. Used when eyes shut. */
  muffle(k) {}
}
