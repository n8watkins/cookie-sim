# cookie-sim

A cookie-baking sim that runs in the browser, from the first touch of the oven dial to the last bite.

No game engine and no 3D library: the renderer, the dough and heat simulation and the sound are written
from scratch on top of WebGL2 and Web Audio. There are no downloaded models, photos or recordings.

**Status: playable from start to finish, still being tuned.** Light the fire, brown the butter, whisk, chop, fold, tear the dough,
let the afternoon pass, listen at the oven glass, break one open, and turn it.

There is no text to read while playing. Drag whatever is in focus; when a scene has had enough, touch the next thing in the picture.
Enter also moves on, M mutes. Add a scene's name to skip ahead: `#pan`, `#tide`, `#slab`, `#fold`, `#lumps`, `#day`, `#door`, `#glass`, `#down`, `#break`, `#turn`.

[EXPERIENCE.md](EXPERIENCE.md) says what it is meant to feel like.

## Run it

It is plain ES modules, so any static file server works:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.
