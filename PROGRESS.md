# Progress

## Picture for shared links (26 Dec 2026)

`public/share.jpg` (1200 x 630) shows when the link is posted on X, Telegram and others. The tags are in `index.html`.
They use the vercel.app address, which works whatever domain the link has. Apps keep old previews for a while:
after changing the picture, give the file a new name.

## Easier controls and a visor that cleans itself (26 Dec 2026)

The owner said the bike is hard to control, that a slight touch leans it all the way, and asked for the dirt to clear on a timer.

- **Taps are gentle.** A 0.09 s tap leaned the bike 13 degrees at speed, now 1.7. Holding the key builds up to full in 0.4 s
  (`steerRampMs`, `steerCurve`). Letting go is quick.
- **Riding help** (`src/game/rideHelp.ts`, "Help with steering and corners" in the settings, 80%): follows bends at half strength,
  holds the bike back at the edge, slows down for corners. Holding W alone still leaves the trail.
- **Two rows of bumps moved out of corners** (140 to 257 m, 1460 to 1546 m). They threw the wheels off the ground, so the bike
  could not turn however far it leaned. Best times start over (`TRACK_VERSION` 2).
- **The visor wipes itself** 5 s after the first mud, with a countdown. F still wipes at once.
  Turned off by default the same day, because the owner asked. It can be switched on in the settings ("Wipe the visor for me").

Five simulated people who press keys late and not exactly (`tests/keyRider.ts`), each over the whole trail: before, 0 of 5
finished, 39 crashes. Now all finish, 4 crashes in total. Three of those are in the root corner at about 820 m.

- [ ] The owner says it is no longer too hard
- Frame time in the forest on High is 21 ms (p95) on the RTX 3050, over the 16.6 ms budget. It was the same before this change.
- There is another full version of Phases 2 to 7 in the branch `easier-controls`. It has not been merged with this one.

## Phone version (built 26 Dec 2026, gate open)

Added early, at the owner's request.

- [ ] On a real phone: the whole trail can be ridden, and it stays smooth

Built: thumb stick (steer and lean), Gas, Brake, Slide, Wipe, Checkpoint and Pause buttons, gear buttons when
automatic gears are off, landscape layout, phone hints, sharing through the phone's own menu, home screen icon.
Code: `src/ui/touch.ts`. Tuning: `config.input.touch*`.

- `npm run play:phone` rides with two imitated thumbs. **No real phone has been tried yet.**
- Phones skip the 3-second test and start on a lighter Low (`phoneQuality` in `src/view/quality.ts`). About 165 draw
  calls and 1.09 M triangles at the start. If a phone is slow, thin out the ribbon and land in `src/world/terrain.ts` first.
- Android goes full screen when you tap Ride. An iPhone only does so from the home screen: Share, Add to Home Screen.
- `?touch` shows the phone controls on a computer.

## Phases 3 to 7: the mountain and the whole game (first full version, 25 Dec 2026, all gates open)

The owner asked for all remaining phases in one go, so no gate has been judged yet.

Gates, for the owner to judge:

- [ ] Phase 3: a screenshot looks like something you would post, at 60 fps on High
- [ ] Phase 4: full run without loading pauses; you finish it, and can read corners before you reach them
- [ ] Phase 5: each section makes you ride differently
- [ ] Phase 6: someone new finishes, or crashes and restarts, without help
- [ ] Phase 7: works in Chrome, Edge, Firefox and Safari, and meets the budgets

Built:

- **Look:** scanned ground and rock from Poly Haven (CC0). Plants, bike, gloves and sky are made in code. Shadows, corner shading, glow,
  grain, dust, mud and splashes.
- **Trail:** 2.5 km in four sections, 10 checkpoints, six jumps, roots, bumps, puddles. Editor at `?editor`.
- **Weather:** evening, side wind, fog, rain, night storm. Rain and mud land on the visor; F wipes it.
- **Game:** menu, 3-2-1, speed, gear and time, splits, results, ghost of your best run, settings, hints, credits.
- **Launch:** three quality levels, a 3-second test on the first visit, resolution that adapts, loading
  screen, message for unsupported browsers, picture to share, counters for start, crash, finish and restart.

### Measured (in a cloud container without a graphics card)

- On High, the busiest place has 221 draw calls (limit 300) and 1.30 M triangles (limit 2.5 M).
- The test rider finishes the trail in about 188 s without crashing.
- Restart takes 0.5 s, plus nothing to load.
- `npm run play` clicks through the whole game in a real browser.

### Not verified

- **Frame rate.** Run `npm run perf`, and `npm run perf -- --from 750` for the forest, on the PC.
- How riding the trail feels, how it sounds, a real gamepad, motion comfort.
- Firefox, Safari and Edge. WebGL 2 and WebGPU were both drawn in Chromium only.

### Good to know

- **Debug keys** at `?debug`: 1 to 4 jump to a section, 5 to 9 force a weather, 0 returns to normal,
  L is lightning. Your saved tuning sliders are only used at `?debug` and `?field`.
- **Phase 1 test field** is now at `?field`.
- **Counters are off.** To use them, enable Web Analytics in the Vercel project and add the
  environment variable `VITE_ANALYTICS=1`.
- **Changing the trail** makes old best times unfair: raise `TRACK_VERSION` in `src/game/saves.ts`.
- **WebGPU pictures are blank in the cloud container**, also for the old test field, because its software
  graphics cannot show them. Use `npm run shot -- --webgl` there.
- **Changing a ground texture:** edit the list in `tools/textures.sh` and run it (needs ImageMagick).
- The cloud environment `ridgeline` allows Poly Haven, ambientCG and OpenGameArt.
- `src/view/merge.ts` joins model parts. Without it the scene needs over 600 draw calls.

## Phase 2: Real sound (built 25 Dec 2026, gate open)

Gate, for the owner to judge:

- [ ] With eyes closed, you can tell throttle, gear changes, wheelspin and surface

Built: engine loops at 6 rpm levels in two sets, gear shift, exhaust pops, rev limiter, tyres per
surface, chain, suspension, wind, breathing and grunts, mixer with limiter, test page at `?audio`.

### Good to know

- **No sound is a recording yet.** `npm run sounds` calculates all 83 files. To use real ones, put WAV
  files with the same names in `public/assets/audio`, add the names to KEEP in `tools/sound/make.ts`,
  set their rpm in `src/audio/soundList.ts`, run `npm run sounds:check`, and update ASSETS.md.
- `npm run sounds:check` measured every loop: no clicks, and every engine loop is within 0.1% of its rpm.
- `npm run sounds:play` plays the sound in a real browser and checks the volume.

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

- `?shot=jump-air`: fixed picture. Names are in `src/debug/shots.ts` and `src/debug/trailShots.ts`. `&seed=` changes nothing on the
  test field, whose layout is fixed. It matters again when Phase 2 grows a world.
- `?webgl`: forces the WebGL 2 fallback.
- `?perf`: no panels, extra timing. Used by `npm run perf`.
