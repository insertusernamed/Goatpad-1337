# Goatpad 1337 in the Browser

The GOATPAD 1337 Launchpad from Goat MMO Simulator, rebuilt so it runs right in your browser. No downloads, no plugins, no game install. Open the page, drop in as the goat, and mess around.

## Why I made this

Goat Simulator was one of my favorite games growing up. I spent way too much time messing around in it, and the Goat MMO Simulator Launchpad always stuck with me. The pads lighting up, the music changing when you stepped on them, the whole weird soundboard setup, it was such a fun little thing to play with.

Years later I wanted to see how far I could take bringing that level back. Not a video, not a native mod, but something you could send to a friend as a link and have them playing in a few seconds. A lot of late nights went into this one. It is still a fan project at the end of the day, but I am really happy with how close it got to the original.

## Play it

**Live version:** https://insertusernamed.github.io/Goatpad-1337/

It works in current Chrome and Firefox with WebGL2. It also works on phones and tablets with touch controls.

## Running it locally

If you want to serve it yourself, the repo has two tiny zero dependency servers:

```bash
node server.mjs          # http://127.0.0.1:8080
# or
python3 server.py 8080   # http://127.0.0.1:8080
```

You can also set the port with `PORT=9000 node server.mjs`.

## Controls

**Soundboard**

- Click pads or use `1` through `0`, `-`, `=` to hit pad rows.
- Click the glowing Coffee Stain badge, or press `Enter`, to drop in as the goat.
- Press `G` to switch between the soundboard and goat mode.
- Use the game logo toggle in the top left to switch live between Classic and Goat Simulator Remastered visuals.

**Goat mode**

- `W` `A` `S` `D` to move, `Shift` to sprint, `Space` to jump.
- `Q` toggles ragdoll, `F` does a headbutt.
- Drag to orbit the camera, mouse wheel to zoom.
- On a phone, use the floating joystick on the left and the jump, headbutt, and ragdoll buttons on the right. The corner button takes you back to the soundboard.

## What is in here

- `index.html` and `main.js` hold the page, HUD, WebGL2 renderer, audio, gameplay, camera, and collision code.
- `ragdoll-lib.js` is the 27 body PhysX style goat ragdoll solver and rules.
- `static-build-core.js` and `static-build-worker.js` merge the static world geometry off the main thread.
- `assets/` has the scene and collision data, textures, rigs, audio, and HUD images.
- `assets/remastered/` has the optional Goat Simulator Remastered room, collision, lightmaps, and textures, loaded on demand when you switch styles.
- `tools/precompress.mjs` regenerates the `.br` sidecars.
- `tools/build_collision.mjs` rebuilds `assets/collision.bin` from `assets/scene.bin`.

## Credits and stuff

This is an unofficial fan project. Goat Simulator and all of its assets, characters, audio, and logos belong to Coffee Stain Studios. I am not affiliated with them and this is not endorsed by them. The code for the recreation itself is MIT licensed, see `LICENSE`.

If you want to poke at the internals, `?diag=1` turns on debug diagnostics, `?mode=goat` drops you straight into goat mode, and `?style=remastered` boots straight into the remastered visuals.
