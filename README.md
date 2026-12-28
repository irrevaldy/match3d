# @shared/match3d

Shared three.js renderer for the pitch, players, ball and broadcast camera. It is consumed
locally by both `football-game` and `touchline` so a visual improvement lands in both.

## Wiring

Both apps depend on a tagged release of this repository:

```json
"@shared/match3d": "git+https://github.com/irrevaldy/match3d.git#v0.1.0"
```

To release a change: commit, tag a new version (`git tag v0.1.1 && git push --tags`), then
bump the tag in each consumer's `package.json` and run `npm install`.

For live local editing, link the checkout into a consumer with `npm link`: run it once here,
then `npm link @shared/match3d` in the app. Run `npm install` in the app to go back to the
tagged version.

`three` is a peer dependency. Both Vite configs set `resolve.dedupe: ['three']` so the
symlinked package resolves to the app's single copy instead of looking for its own.

## API

```js
import {
  createPitchScene,
  createPlayerMesh,
  animatePlayerMesh,
  createBallMesh,
  createControlledRing,
  CameraRig,
  PITCH_LENGTH,
  PITCH_HALF_LENGTH,
} from '@shared/match3d'
```

- `createPitchScene({ adBoardText, sponsors, homeColors, awayColors, seatColor, seed })` →
  `{ scene, update(dt), cheer(strength), showScreen(lines), useHumanModel(model), dispose }`.
  Call `update` once a frame (crowd movement), `cheer(1)` on a goal, and `useHumanModel`
  once `loadHumanModel` resolves so the pitchside people wear the rigged body.
- `createPlayerMesh({ team, shirtColor, shortsColor, role, seed })` → player mesh handle
- `animatePlayerMesh(mesh, speed, dtSeconds, celebrate)` → run cycle / celebration
- `createBallMesh()` → ball mesh
- `createControlledRing()` → selection ring
- `new CameraRig(camera)` with `update(ballX, ballZ, spread, dtMs)` and `boost()`

### Turf, floodlights and nets (v0.5.0)

- The grass (`src/turf.js`) is coloured in the shader: blades, uneven growth, mowing bands that
  change with the angle of view, and lines worked out as distances, so they stay sharp up close.
- Two banks of floodlights cast the shadows. Call `follow(x, z)` with the ball each frame: the
  shadow maps only cover the play around it. Draw with `ACESFilmicToneMapping` for the intended look.
- `netHit(end, y, z, speed)` pushes the net out where the ball strikes it.
- `animateHumanPlayer(player, { speed, backwards: true }, dt)` runs the steps in reverse.

### Rigged human footballers (v0.2.0)

```js
import playerModelUrl from '@shared/match3d/assets/player.glb?url' // Vite
const model = await loadHumanModel(playerModelUrl)
const player = createHumanPlayer(model, { shirtColor, shortsColor, number: 9, role, seed })
scene.add(player.group)
// every frame:
animateHumanPlayer(player, { speed, action: 'kick', celebrate: 0 }, dt)
```

- The body is a 1.83 m humanoid with a 53-bone rig. Its clips cover idle, walk, jog, sprint, jump,
  catch and fall. Locomotion blends by speed, and each clip's time scale follows the ground covered.
- The kit is painted in the shader from each vertex's bind-pose position and driving bone, with no
  textures:
  - shirt and sleeves (keepers get long sleeves and gloves);
  - shorts, socks and boots;
  - skin tone, hair style and colour, an occasional beard, brows, eyes and a mouth;
  - a shirt number on the back, drawn from a shared canvas atlas.
- One-off moves: `kick` (back-lift, strike, follow-through), `header`, `diveLeft` and `diveRight`,
  `catch`, `fall` and `slide`. `celebrate` raises both arms.
- `assets/player.glb` comes from Quaternius's Universal Animation Library, released under **CC0**
  (see `assets/player.LICENSE.txt`). It is trimmed to the clips a match needs and simplified to about 1,300 vertices (650 KB), which keeps 22
  animated players cheap to draw.

`createPlayerMesh`, the low-poly figure from v0.1.0, is unchanged and still exported.

## Rules for changes here

1. Keep this package framework-agnostic: no React, no game-specific imports.
2. Anything that is purely a visual primitive belongs here; game logic stays in the app.
3. Update `types/index.d.ts` whenever the public API changes.
4. Verify both consumers after a change (see each app's README).

### Pitch markings to scale (v0.2.1)

The pitch texture is drawn in metres to the Laws of the Game: 16.5 m penalty areas
(earlier versions drew them 18.32 m deep), 5.5 m goal areas, penalty spots at 11 m,
penalty arcs and 1 m corner arcs.

### Football stadium (v0.3.0)

- The orange surround is gone: grass run-off to four roofed, raked stands with
  closed corners, a players' tunnel, a big screen and four floodlight masts.
  Distances keep every camera path clear (stands 6.5 m off the touchlines,
  8.5 m behind the goal lines).
- The crowd is one instanced mesh of seated spectators (head and hair, arms
  and hands, legs and shoes) in the home colours with an away end; they sway,
  and on `cheer` stand up and throw their arms up.
- Hoardings cycle through invented sponsors (`DEFAULT_SPONSORS`) in their own
  colours and layouts; `adBoardText` joins them. No boards in front of the dugouts.
- Pitchside people: dugouts with a row of seats and substitutes sitting in
  them, coaches in the technical areas, the fourth official, the VAR review
  monitor and its official, ball kids, kneeling photographers and stewards.
- Goals: white box nets on rear stanchions, a fine mesh that reads solid.
- `animateHumanPlayer` takes `pose` ('sit' | 'kneel' | 'crouch' | 'arms') and
  `flag` (an assistant's raised arm); `createHumanPlayer` takes `trousers`.
- Fix: simple keeper figures honour an explicit shirt colour.

### Lighter crowd, regular-fit kit (v0.3.1)

- The crowd has two levels of detail: the eight rows nearest the pitch get the
  full figure, the rest a lighter one (about 170 triangles); roughly half the
  triangles, and 60 fps again on a laptop GPU. Pitchside people cast no shadows
  and update their held poses at about 12 Hz.
- Kits fit like kits: the shirt, sleeves and shorts stand off the body and are
  shaded as smooth cloth, so the mannequin's muscles no longer show through.

### The app's own people (v0.4.0)

An app that has its own people can draw the staff and the supporters itself:

- `createPitchScene({ ownPeople: true })` builds the ground without the figures at the side
  of the pitch; `pitch.people` says where each one belongs, which way they look, their pose
  and their colours.
- `createPitchScene({ ownCrowd: true })` leaves the stands empty; `pitch.seats` lists the
  taken seats with the supporter's side and shirt colour.

Without these options nothing changes. The built-in staff no longer freeze with their arms
stretched out at some frame rates.
