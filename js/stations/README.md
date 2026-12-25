# How a scene works

One evening is thirteen scenes in a row (`index.js`): knob, pan, tide, slab, fold, lumps, day, door, glass, down, break, turn, off.
Each is a class that extends `Station` (`js/game/game.js`). `EXPERIENCE.md` at the top of the repository says what every scene has to
feel like, and it wins any argument with this file.

No engine, no libraries, no downloaded models, photographs or recordings. Everything you see and hear is computed here.

## The shape of a scene

```js
export class Pan extends Station {
  build() {}               // once, at boot: meshes, materials, textures. Quick, and nothing visible yet
  begin(batch) {}          // a new batch: put this scene's things back to how they are before anyone has touched them
  enter(from) {}           // you have the finger now: set the shot, the light, the air
  update(dt, active) {}    // every frame, whether or not it is your turn. Next to nothing when nothing is changing
  down(f) {} move(f, dx, dy) {} up(f) {}   // the finger. dx, dy in CSS pixels
  idle(t) {}               // nobody has touched anything for t seconds
  leave(to) {}             // put away what the next scene should not see
  settle(batch) {}         // leave everything as if this scene had just been played well. Call super.settle(batch) first
  *bot(style) {}           // play yourself with g.finger.fake(type, x, y). One yield = one frame. good | fast | slow | silly
}
```

`this.g` is the game. `this.add(item)` adds something drawable that is yours. Three fields talk to the game:

- `ready`: true as soon as the player may leave. Nothing on screen ever says so.
- `grab = {pos: [x, y, z], r}`: the thing somebody touches to start **your** scene. When the scene before you is `ready`, a tap within `r`
  cm of it ends that scene and starts yours. You can also end your own scene with `g.go(this.next)` when the gesture itself carries on
  into the next one.
- `handle`: a point (or a function returning one) where a finger would naturally start. The keyboard uses it. `about`: one plain sentence
  for people who cannot see the picture; it is read out when the scene starts. Use `g.tell('...')` when something important changes.

`batch` (`js/game/batch.js`) is the only thing that outlives a scene. Write your marks into it. Anything the next scene needs must be there,
or in one of the shared props below, never in your own fields.

## The world

1 unit is 1 cm, y is up, the counter top is y = 0, the window is behind (-z) and the baker in front (+z). `js/world/layout.js` says where
everything stands: left to right on the counter are tray, bowl, board, range. The oven is inside the range.

| | |
|---|---|
| `g.food` | the tray and all the dough on it, from the first lump to the last bite (`js/world/food.js`). There is one, and only it draws cookies |
| `g.range` | hob, ring flame, oven, door, glass, knob (`js/world/range.js`): `setKnob setFire setGlow setDoor onDoor` |
| `g.pan` | the enamel pan (`js/world/pan.js`): `place(pos, yaw, tip, toward) fill(ml, tint) over lip()` |
| `g.bowl` | the bowl and whatever is in it (`js/world/bowl.js`): `place dough(batch) scoop(x, z, mass) at(x, z) maps film empty`, and `lookOf(brown)` |
| `g.board` | the board and the chocolate on it (`js/world/board.js`): `lay(batch) where(i) take(i) turn(yaw)` |
| `g.room` | counter, walls, window (`js/world/room.js`) |
| `js/world/bits.js` | `Bits`: crumbs, salt, splinters, anything small that falls and comes to rest. `Vapour`: steam, flour in a beam. `crumbGeo` |
| `js/world/stuff.js` | `WOOD STEEL TIN` surfaces so every tool is made of the same things, and `ShardSet` for many pieces of chocolate |
| `js/world/props.js`, `js/core/mesh.js` | `lathe curveProfile roundedBox tube loftRect extrude sphere`: tools are turned and bent in code |

What each scene can rely on when it starts (`js/game/played.js` builds exactly this when you jump into the middle):

- after **knob**: the fire is lit, `batch.fire` is set. The pan is on the ring
- after **pan**: the pan stands on the iron plate (`PAN_OFF`) with `batch.butter` in it
- after **tide**: the pan is empty and out of the way; the bowl holds the wet mix, coloured `lookOf(batch.butter.brown).wet`
- after **slab**: `batch.pieces`, and the same pieces lying on `g.board`; piece *i* there is `batch.pieces[i]`
- after **fold**: `g.bowl` holds the dough with the pieces in it; the board is bare; `batch.folds under over left`
- after **lumps**: `batch.lumps` are on `g.food` at `TRAY`; the bowl stands at `BOWL_NEAR` with the hollows left in it
- after **day**: `batch.day chill`, the light where the player left it
- after **door**: the tray is on the rack, the door is shut, `g.food.putIn()` has been called
- after **glass**: `batch.pulled quietFor peeks`; the tray is in the air on its way out
- after **down**: the tray is on the stone, `batch.bang salt waited`; `g.pick` is the index of the cookie in the hand
- after **break**: `g.hero` is that cookie, broken and bitten

## The finger

`g.finger`: `down x y x0 y0 vx vy` (pixels, pixels per second), `travel held`, `v` (screen heights per second), `ray()`, `onY(h)` and `onZ(z)`
(where the ray meets a horizontal plane, or one facing the baker), `touch`. Mouse, touch, pen and arrow keys arrive as the same thing.

- Something answers in the **same frame** as the touch, even if the heavy part lags behind. Load, give, after.
- Move things by where the finger *is* in the world, or by `g.cam.cmPerPx`, so that they stick to it at any screen size.
- Start a gesture anywhere sensible. Nobody should have to hit a small target: 44 px is the least.
- `g.buzz(ms)` is a tick you can feel on a phone. Only for things that knock.
- Every one-finger gesture must also work with the arrow keys and space, which is free if you only use `g.finger`.

## The lens

`g.cam.to({at, yaw, pitch, dist, w, h, focus, ap, ex, rise}, seconds)`. Describe a shot by what has to fit: `w` by `h` centimetres at `at`.
It works out the rest for a wide screen and for an upright phone. `ap` is how much blur (0.1 a little, 0.5 a lot), `focus` is what is sharp.
`cut` jumps, `nudge` changes part of a shot. `g.cam.shake` in cm. **The camera never moves while a finger is down** unless you set `followCam`.

A scene is one shot, or two. The next thing is already in the picture as a blur, so that reaching for it is a focus pull.

## The light

`g.setDay(t, {center, extent})` is the sun and the sky; `extent` is how many cm around `center` its shadow map covers, so keep it tight (15 to 30).
`g.lamp({pos, axis, cosOuter, color, radius, near, far, fov})` is the one other light with shadows. `g.hood(k)` is that lamp used as the small
white hood lamp. `g.r.points[0..2]` are weak glows without shadows. Call `g.relight()` when something big has changed: it re-photographs the
room so that wet things have something true to reflect. A few milliseconds: at most a few times in a scene, never every frame.

Exposure (`ex`) is set by hand per shot and does not drift by itself.

## Making a surface

```js
new Material('name', `uniform float uWet; void surface(inout Surf s, in V v){ s.albedo=...; s.rough=...; s.N=...; }`, {uniforms: {uWet: 0}})
new Item(mesh, mat, {model, uniforms, bound: [x, y, z, r], shadow, visible, order})
```

`V`: `P` world, `N`, `uv`, `aux`, `inst`, `O` object space. `Surf`: `P N Nd albedo rough metal spec sss thin thinCol powder coat coatRough coatN sheen
emit ao micro alpha`. Helpers in `js/core/shaderlib.js`: `N3(p)` (baked 3D noise: `r`, `g` gradient noise, `b` cell distance, `a` cell walls; one lookup,
use it first), `gn2 fbm2 cells2 dots2 h21 lab2lin`. `F_jit.w` is time. Options: `vert` (`void vertex(inout vec3 p, inout vec3 n)`), `blend`
(`alpha add premul`), `refract` (samples what is behind it), `customDepth`, `alphaTest`, `twoSided`, `noShadow`, `noEnv`, `defines`.

Food close to the lens is a height map drawn by `reliefMaterial` (`js/sim/relief.js`): run your simulation in textures, paint height, colour and
gloss into a `SkinMaps`, and it takes care of silhouettes, self-shadow and depth. `js/world/bowl.js` and `js/world/food.js` show both ways of using it.

Always give an item a `bound`. It is what keeps it out of shadow maps it cannot reach.

## The sound

`js/audio/api.js` lists every word a scene can say. A *hit* is one event, said in the frame it happens. A *flow* is said every frame while it is
true. If you need a word that is not there, add it to that table with its units. `x` is left to right on the screen, -1..1.

**Sound follows the picture's numbers.** One simulation drives both, in the same frame. Never play a sound for something that is not there.

`node tools/listen.js "pan.boil level=.8 pops=40 t=3" out=shots/a` renders any words through the real mix and draws and measures what comes out; `node tools/listen.js table` checks
every word against the loudness it should have. How to make a new word is at the top of `js/audio/synth.js`.

## Staging, in short

- What is sharp is what you touch. No arrows, no meters, no text, no interface.
- After about four quiet seconds the sharp thing does a tiny version of its own gesture, for a physical reason, and again every five or so.
- No tool's end is ever visible: every handle runs off the picture on the side you would be holding it from. No hands.
- Light comes from behind or from the side. Wet is a mirror, so give it something to mirror.
- Things that touch need the place where they touch: a dark line, a meniscus, crumbs, a ring of grease.
- Sizes in millimetres, never by eye.
- Sharp and quiet beats busy. One thing moves at a time.
- No failure, no praise. Odd choices are funny, never punished.

## Keeping it light

- Simulate at a fixed step, off the frame clock (`dt` can be anything up to 0.1 s), and stop when nothing is moving.
- A scene that is not on screen costs nothing: no passes, no uploads.
- Textures: 256 to 512 cells for a simulation, 768 to 1536 for a painted skin depending on `g.quality` (0, 1, 2).
- `readPixels` stalls. Keep a small CPU twin for anything the finger or the sound needs to know.
- Never allocate a GPU texture, buffer or program during play.

## Trying it

```bash
node tools/drive.js at=pan style=good out=shots/pan every=3 sheet=3
```

opens the real game without a window, jumps to a scene, lets its `bot` play it, and saves stills (`out_00.png`, `out_01.png`, ... and one sheet).
It prints the batch at the end, and any page errors. `through=pan,tide` plays on. `phone=1` is an upright phone. `look="{at:[..],yaw,pitch,dist,w,h,ap:0}"` puts
the camera somewhere else for the stills. `eval=` and `after=` run a line of code before and after. `run=my.js` hands over to your own script. The
machine that runs these draws without a graphics card, so a picture takes seconds; simulated time is free. Ask for several stills from one run.
