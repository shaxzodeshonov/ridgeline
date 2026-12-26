# Progress

Phases 4 to 7 were built in one go on 26 Dec 2026, because the owner asked for all phases. Open boxes below need a person.

## Play-test list for the owner

1. Ride the whole trail once with sound on. Can you see each corner before you reach it?
2. Close your eyes on the ridge: can you hear throttle, gears, wheelspin and surface?
3. In the mud valley: is wiping (F) a real decision, or only annoying? Is there too much mud?
4. At night: fast enough to be exciting, bright enough to be fair?
5. Does the side wind on the ridge feel like wind, or like a mistake?
6. Give it to someone who has never seen it and say nothing. Do they finish, or crash and restart?
7. Try a real gamepad, and one ride on battery or on the Intel chip.
8. Open it in Firefox and, if you can, Safari.

## Easier controls (26 Dec 2026)

The owner rode the whole game and said it works but is hard to control. Measured with five simulated people who can only press
keys and react after 0.2 to 0.4 s (`tests/keyRider.ts`), each riding the whole trail in full weather:

| | Crashes, all five | Time beside the trail |
|---|---|---|
| Before | 76, and three never finished | 18% |
| Now, riding help at 80% | 1, all finish | 4% |
| Riding help off, new stones | 52, stopped after 320 s each | 20% |

- **Riding help** (`src/game/rideHelp.ts`, first slider in the settings): follows bends at half strength, makes key presses gentler,
  holds the bike back at the edge, and slows down for corners. Holding W alone still leaves the trail: the player has to steer.
- Solid stones now stand at least 2.6 m from the edge. It was 0.75 m, and a 20 cm stone was enough to crash.
- The bike itself did not change. Slower or smaller steering was tried and did not help.
- Best times ridden with and without help share one list.
- [ ] The owner says it is no longer too hard

## Phase 7: Polish (built 26 Dec 2026)

Gate:

- [x] Works in Chrome and Edge
- [ ] Works in Firefox and Safari (not installed here, not tested)
- [x] Meets all budgets in section 5 on the RTX 3050

Built: Low, Medium and High, a 3-second test on the first visit, dynamic resolution from 60 to 100%, loading screen,
messages for old browsers and driver resets, a finish picture with the time, credits read from ASSETS.md.

Top 5 costs, High at 1920x1080 in the forest, by switching parts off (`npm run perf -- --off trees`). Graphics chip,
median of a 6.6 ms frame:

| Part | Cost |
|---|---|
| Ground, sky, bike, smoothing, blur and visor together | about 3.8 ms |
| Trees | 1.2 ms |
| Ambient occlusion | 0.75 ms |
| Sun shadows | 0.65 ms, and 1.7 ms of processor time |
| Grass, ferns, stones | 0.15 ms |

Everything is inside the budget, so none of these was cut. The one real problem was a stop of 0.1 to 0.25 s in the mud
and at night: the mud splats were drawn on the graphics chip. They are now drawn by the processor and the stop is gone.

- **Analytics are not connected.** `src/game/analytics.ts` is called at start, crash, finish and restart but sends
  nothing. Connecting a service is the owner's decision.
- Download: 26 MB in total.
- WebGL 2 (`?webgl`) looks the same and runs at about 70 fps on the RTX 3050.

## Phase 6: Game loop (built 26 Dec 2026)

Gate:

- [ ] Someone who has never seen it finishes, or crashes and restarts, without help

Built: menu, 3-2-1, speed, gear and time, ten splits, crash and return to the last checkpoint, restart, results, ghost
of the best ride, settings, hints that disappear once used, credits. All menus work with mouse, keyboard and gamepad.

- **`npm run play`** plays the whole game with real key presses and checks every step. Pictures: `shots/play-*.png`.
- Restart takes about 0.7 s, back on the bike after a crash 1.2 s.
- A checkpoint that was not ridden through gives no split. The game then says how to go back.
- The sliders and numbers moved to **`?debug`**. The normal address shows the game as players see it.

## Phase 5: Extreme conditions (built 26 Dec 2026)

Gate:

- [ ] Each section makes you ride differently (owner decides)

| Condition | What it changes for the rider |
|---|---|
| Side wind on the ridge | Pushes the bike off its line; the rider has to lean against it |
| Wet ground | 12% less grip |
| Mud and puddles | Cover the visor. Wiping clears it, but takes almost half of the steering for 0.4 s |
| Rain and fog | Drops bend the view, fog hides far corners |
| Night | Only the headlight and lightning show the trail |

- With `?debug`: 1 to 9 and 0 jump to a place, T forces any weather.
- A test rides the whole trail in full weather and must finish with at most one crash.

## Phase 4: Full track (built 26 Dec 2026)

Gate:

- [ ] You finish it, and corners are readable before you reach them (owner decides)
- [x] Full run without loading pauses: 195 s in one go, 120.0 Hz, frame p95 14.0 ms, nothing dropped, no frame over 50 ms

- **Skipped:** the roadmap wanted the owner to approve the layout in grey before the visuals. That did not happen. If the
  layout is wrong, change it with `?editor`: move the sliders, "Try it", then copy the text into `PIECES` in `trail.ts`.
  Everything else follows the line of the trail by itself.
- 2.5 km, 201 m down, a checkpoint every 250 m. The test rider needs about 3:15.

## Phase 3: Final look (built 26 Dec 2026, waiting for the owner's judgement)

Gate:

- [ ] A screenshot looks like something you would post (owner decides; see `shots/`)
- [x] 60 fps on High on the RTX 3050 at 1920x1080

Built: photo sky with a low sun, three-step sun shadows, eight ground layers with height blending, trees with three
levels of detail, grass, ferns, stones, twigs, rocks, far peaks, a code-built cockpit with gloves and arms, flying
dirt and dust, ambient occlusion, smoothing over time, motion blur, bloom, grain. Everything was built for the whole
trail at once, not only the first 300 m.

### Good to know

- **Shadows need `renderer.shadowMap.enabled`.** Without it nothing warns you.
- **`npm run shot`** takes all pictures in two pages, in opposite order, and they must match. Add `-- --look` for one
  quick pass without the comparison.
- **Things that place themselves in a shader need `still()`** (`src/view/still.ts`), or motion blur smears them.
  `npm run shot` has no motion blur; look at the pictures of `npm run play` too.
- **`a.step(b)` in TSL means "a is at least b"**, the other way round from `step(a, b)`.
- **`Stage.prepare`** draws one of everything while loading. Without it the first new tree froze the game for seconds.
- Shots, tests and perf must not run at the same time.

## Phase 2: Real sound (built 26 Dec 2026)

Gate, needs the owner's ears:

- [ ] With eyes closed: throttle, gear changes, wheelspin and surface can all be told apart

Built: engine loops at 6 rpm levels with throttle on and off, gear shift, exhaust pops, rev limiter,
a loop per surface, slides, chain, suspension, splashes, wind, storm, rain, forest, thunder, breathing,
grunts, gasps and groans, a mixer with a limiter, and a test page at `/audio.html`.

- **Every sound is made by `npm run sounds`**, not recorded. The voice is the weakest part. To use a
  bought pack, replace the engine files and put their rpm in `public/assets/audio/engine.json`.
- Checked by tests: no loop clicks at its seam, and each engine loop runs at its stated rpm.
  In Chrome the pitch follows the rpm from 1800 to 10900 and nothing clips.
- Not checked: whether it sounds good. Only a person can tell.

## Phase 1: Bike feel (done 26 Dec 2026)

Gate, passed by the owner:

- [x] 10 minutes on the grey field is fun
- [x] Slides can be held on purpose
- [x] Jumps feel fair

Built: bike physics, grey test field, box handlebars and rider camera, comfort settings, sine-wave
engine sound, telemetry, tuning panel with export. No textures or models.

### Measured

- All 84 tests pass, including every physics test in roadmap section 3.
- Perf on the RTX 3050 with the bike being ridden: physics 120.0 Hz, frame p95 7.1 ms, physics p95
  0.4 ms, 31 draw calls, 273 k triangles, nothing dropped.
- In simulation: 0 to 20 m/s in about 4.5 s, top speed about 32 m/s. Full throttle and full steering
  slides about 23° on packed, 26° on loose and 32° on mud, and straightens about 1 s after letting go.
  The big jump survives every speed tried with hands off. Leaning back with throttle at 20 m/s or
  more loops the bike.

### Not verified by the automatic checks

- Feel: judged by the owner (gate above), not by any test.
- How the engine sounds. Its pitch was measured to follow the rpm and it starts after a click.
- A real gamepad, motion sickness, and the frame rate on the Intel chip.

### Good to know

- **How the bike works.** One Rapier body with two wheel contacts of our own. Rapier only handles the
  posts and the wall: the ground is `heightAt()`, and the visible field is built from it too.
  Lean is set directly by a spring, not by balance. The rider helps with countersteer, throttle and
  landings. Every help has a value in config.ts.
- **Changed from the roadmap's starting values:** compression damping 640 to 800 and rebound 1000 to
  1500. With the originals the bike bounced and pitched over after fast landings.
- **Field of view** is measured from left to right on a 16:9 screen.
- **Slider changes are saved in the browser** and survive a reload. If the bike feels different from
  config.ts, press "Undo all my changes". Tests, shots and perf ignore saved changes.
- **`npm run perf`** rides a lap by itself (`src/debug/autopilot.ts`).
- Run tests, shots and perf one after another. Together they overload the laptop and tests time out.
- The game is one 5.2 MB script, mostly Rapier. The field takes about 0.8 s to build at load.

## Phase 0: Setup (done 26 Dec 2026)

Gate:

- [x] A cube moves at a stable 120 Hz
- [x] Tests run
- [x] The screenshot script saves an image
- [x] The preview link opens: https://ridgeline-wine.vercel.app
- [x] Play-test by the owner
- [ ] Real gamepad: only simulated input has been tested

### Good to know

- **Going online.** The GitHub repo `shaxzodeshonov/ridgeline` is private. Vercel builds every push:
  `main` goes to the address above, which anyone can open, and other branches get preview links that
  need a Vercel login. Push as `shaxzodeshonov`; the GitHub CLI may have another account active.
- **Two graphics chips.** `npm run perf` and `npm run shot` ask Chrome for the fast one. A normal
  Chrome window may still use the Intel chip: read the first line of the on-screen numbers.
- **Occasional freezes in perf.** Of the runs on 25 Dec, two had one freeze each (about 0.8 s, and
  83 ms). Neither came back in repeat runs, and the cause is not confirmed. Perf prints a `FREEZE`
  line for any frame over 50 ms. If they show up often, investigate before Phase 3.
- **WebGL 2 shots** can differ by one brightness level on a few pixels. That is GPU rounding, and
  `npm run shot` allows only that.
- `core/events.ts` from the roadmap does not exist yet, because nothing needs it.

### Useful addresses

- `?shot=jump-air`: fixed picture. Names are in `src/debug/shots.ts`. `&seed=` changes nothing on the
  test field, whose layout is fixed. It matters again when Phase 2 grows a world.
- `?webgl`: forces the WebGL 2 fallback.
- `?perf`: no panels, extra timing. Used by `npm run perf`.
- `?debug`: free riding with sliders and numbers. `?editor`: the same with the trail editor.
- `?quality=low`, `medium` or `high`: picks the graphics without the menu.
