# cookie-sim

A cookie-baking sim that runs in the browser, from the first touch of the oven dial to the last bite.

No game engine and no 3D library: the renderer, the dough and heat simulation and the sound are written
from scratch on top of WebGL2 and Web Audio. There are no downloaded models, photos or recordings.

**Status: in progress.** The rendering core and the dough simulation exist. The game around them is being built.

## Run it

It is plain ES modules, so any static file server works:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.
