# Dirt bike game: build roadmap for Claude Code

First-person 3D dirt bike game in the browser. Working name: **Ridgeline** (change it freely).

**How to use this file**

1. Make an empty repo and put this file in it as `ROADMAP.md`.
2. Open Claude Code there and paste the Phase 0 prompt from section 9.
3. Do one phase per session. Do not start the next phase until its gate passes.
4. You play-test every gate yourself. Claude Code can measure frame rate and physics, but it cannot feel the bike or hear the engine.

---

## 1. The game

**One sentence:** ride a dirt bike down one mountain, in first person, while the weather gets worse the lower you go, and try to beat your best time.

**Why this mode:** it feels realistic because real enduro riding works this way. It gives a reason to retry. It needs no AI riders and no huge open world, so all effort goes into one great run.

**The run** (about 2.5 km, 3 to 4 minutes):

| Section | Distance | Conditions | What the player must do |
|---|---|---|---|
| 1. Ridge | 0 to 600 m | Clear sunset, packed dirt, side wind | Learn the bike, hold a line |
| 2. Forest | 600 to 1200 m | Fog, roots, loose dirt, small jumps | Read the ground, absorb bumps |
| 3. Mud valley | 1200 to 1900 m | Heavy rain, mud, ruts, puddles | Manage throttle, wipe the visor |
| 4. Night descent | 1900 to 2500 m | Storm, dark, wet rock, headlight only | React late, brake early |

**Core loop:** ride, crash or finish, see time and split times, restart in under 1 second.

**Not in version 1:** multiplayer, AI riders, bike shop, story, accounts, open world. (A phone version was added on 26 Dec 2026, at the owner's request.) If a task drifts into these, stop.

**Done means:**

- A new player opens a link and is riding within 10 seconds of pressing Start.
- Steady 60 fps at 1080p on the developer's laptop.
- Three out of five testers restart on their own after their first crash.

---

## 2. Technical decisions

| Area | Choice | Reason |
|---|---|---|
| Language and build | TypeScript (strict), Vite | Fast reload, small setup |
| Rendering | Three.js `WebGPURenderer`, shaders in TSL | New Three.js rendering work happens here; it can fall back to WebGL 2 |
| React | Not in the game loop. HTML and CSS for menus | React state at 60 to 120 updates per second adds problems and gives nothing back |
| Physics | Rapier (`@dimforge/rapier3d-compat`) for bodies and obstacles; custom wheel, tyre and lean code | Rapier's built-in vehicle controller is designed around cars, not leaning bikes |
| Ground contact | Own `heightAt(x, z)` function, not a physics mesh | Triangles in a mesh make wheels jitter; a smooth function does not |
| Audio | Web Audio API directly | Engine sound needs exact control of pitch and crossfades |
| Tests | Vitest for physics, Playwright for screenshots and frame time | Physics can run without a browser |
| Hosting | Vercel, static files | No backend in version 1 |
| Saves | localStorage in try/catch | Best time, ghost, settings |

Pin exact dependency versions. The WebGPU parts of Three.js change between releases, so before using any TSL or post-processing API, read the examples inside the **installed** version, not memory.

### Folder structure

```
src/
  main.ts            boot, renderer, loading
  core/              loop.ts, input.ts, config.ts, rng.ts, events.ts
  bike/              physics.ts, tyre.ts, engine.ts, suspension.ts, crash.ts
  world/             height.ts, trail.ts, terrain.ts, vegetation.ts, surfaces.ts
  weather/           weather.ts, rain.ts, fog.ts, lightning.ts, visor.ts
  view/              camera.ts, cockpit.ts, arms.ts, particles.ts, post.ts
  audio/             mixer.ts, engineSound.ts, tyreSound.ts, rider.ts, ambience.ts
  game/              state.ts, run.ts, ghost.ts, saves.ts
  ui/                menu, hud, results, settings
  debug/             tuning panel, telemetry, free camera
public/assets/       models/ textures/ audio/ hdri/
tools/               asset pipeline scripts
tests/
ASSETS.md            source, author, license and link of every asset
```

### Hard rules

- `bike/`, `world/height.ts`, `world/trail.ts` and `world/surfaces.ts` never import Three.js. They must run in Node for tests.
- Physics runs at a fixed 120 Hz. Rendering interpolates between the last two physics states. Cap catch-up at 5 steps per frame.
- No object creation inside the frame loop or physics step. Reuse vectors.
- Every tuning number lives in `core/config.ts` and appears in the debug panel.
- The same `heightAt()` drives both the physics and the visible terrain.
- Random numbers come from a seeded generator, so every run and screenshot repeats.

---

## 3. Bike physics (the most important part)

Do not simulate a real balancing motorcycle. Use one rigid body with two wheel contact points, and control the lean directly.

All units are metres, kilograms, seconds, newtons. **These are starting values to tune, not final ones.**

### Body

| Value | Start |
|---|---|
| Total mass (bike 110 + rider 75) | 185 kg |
| Wheelbase | 1.48 m |
| Wheel radius, front / rear | 0.35 / 0.34 m |
| Centre of mass above ground | 0.75 m |
| Rider eye height | 1.55 m |

### Suspension, per wheel

| Value | Start |
|---|---|
| Travel | 0.30 m |
| Spring | 9000 N/m (gives about 0.10 m sag) |
| Compression damping | 640 N·s/m |
| Rebound damping | 1000 N·s/m |
| Bump stop | Force rises steeply over the last 20% of travel |

Force = spring × compression + damping × compression speed. Never let it go below zero, because the ground cannot pull a wheel down.

### Engine and gears

- 450 cc four-stroke feel: idle 1800 rpm, limit 11000 rpm, peak torque about 48 N·m.
- 5 gears. Overall ratios: 32.6, 23.0, 17.8, 14.0, 11.5. At the rev limit these give about 12, 17, 22, 28 and 34 m/s.
- Drive force = torque(rpm) × throttle × ratio ÷ rear wheel radius, limited by grip.
- Automatic shifting by default, with a 90 ms torque cut. Manual as an option.
- Give the rear wheel its own spin speed and inertia. Wheelspin must raise the rpm, because the player hears it before seeing it.
- Closed throttle gives engine braking.

### Lean and steering

- Steering input sets a **target lean**, up to 48°. A spring-damper torque moves the bike to it in about 0.25 s, slower at high speed.
- Above about 4 m/s: turn rate = 9.81 × tan(lean) ÷ speed.
- Below about 4 m/s: blend to direct handlebar steering.
- The turn only happens if the tyres have grip for it. Otherwise the bike runs wide or slides.

### Tyre grip

Sideways and drive/brake forces share one limit: grip × wheel load. Too much of one leaves less of the other.

| Surface | Grip | Rolling drag | Notes |
|---|---|---|---|
| Packed dirt | 0.85 | low | Baseline |
| Loose dirt | 0.60 | medium | Rear steps out easily |
| Mud | 0.40 | high | Slows you, rear slides |
| Wet rock | 0.50 | low | Sudden loss of grip |
| Roots, wet | 0.35 | low | Short slips |
| Puddle | 0.45 | very high | Splash on visor |

Blend between surfaces over about 1 m. After the tyre passes its limit, reduce grip gradually to about 80%, so slides can be saved.

### In the air

- Rider lean forward and back turns the bike's pitch.
- Throttle lifts the nose, rear brake drops it.
- Small automatic help toward the landing slope, adjustable in settings.

### Crash rules

Crash when any of these is true:

- The frame or rider hits a solid object above 5 m/s
- Lean goes past 65° on the ground
- Landing angle differs from the slope by more than 40°
- Landing speed into the ground is above 11 m/s

On crash: the camera leaves the bike and tumbles for about 1.2 s, sound goes muffled, then restart from the last checkpoint. R restarts the full run instantly.

### Physics tests (run in Node)

- Standing bike settles at 0.08 to 0.12 m sag within 2 s and stays still.
- Full throttle on packed dirt reaches 20 m/s without NaN or flipping.
- Full brake from 20 m/s stops within the distance the grip allows, plus or minus 15%.
- Steady 30° lean at 12 m/s gives a turn radius near 25 m (12² ÷ (9.81 × tan 30°)).
- Mud gives a wider corner and slower acceleration than packed dirt.
- Two runs with the same recorded input end in the same position.
- 10 simulated minutes of random input never produce NaN or fall through the ground.

---

## 4. First-person view

The player sees handlebars, gloves, forearms, front fender, number plate, tank top and the visor edge. Never the full bike, except possibly in the menu.

- Base field of view 85°, rising to 95° with speed.
- The camera follows about 60% of the bike's lean and 50% of its pitch. Following 100% makes people sick.
- Smooth the head separately from the bike: neck spring at about 6 Hz, damped.
- Look slightly into the corner, up to 12°.
- Vibration from three sources: rpm (tiny, fast), ground roughness, landing impacts.
- Handlebars turn with steering, the fork visibly compresses, the throttle hand twists, fingers pull the levers.
- **Comfort settings from the start:** camera shake 0 to 100%, horizon lock, field of view, motion blur off.

**Visor:** water drops, mud spots and dust collect on it. F wipes it with a glove animation. Mud blocks real vision, so it is gameplay and not just decoration.

---

## 5. Graphics

Realism comes mostly from lighting, ground detail and motion, not from polygon count.

**Order of importance**

1. **Light:** one low sun, HDRI sky light, ACES or AgX tone mapping, shadows in 3 cascades. Match exposure across all sections.
2. **Ground:** 4 blended photo-scanned materials with normal, roughness and height maps. Blend by height so stones poke through mud. Wetness darkens colour and lowers roughness.
3. **Near-ground detail:** instanced stones, grass, roots and leaves within 40 m of the camera. At bike speed this creates the feeling of speed.
4. **Atmosphere:** distance fog, light shafts in the forest, dust in the air.
5. **Particles:** dirt thrown from the wheels, dust, splashes, rain.
6. **Post-processing:** temporal anti-aliasing, ambient occlusion, light bloom, slight motion blur, vignette, film grain.

**World building**

- The trail is a spline. The base mountain is a 1 m heightmap; `heightAt()` adds the trail cut, banked corners, jumps, bumps and ruts on top.
- Visible terrain within 40 m uses about 0.25 m spacing, then gets coarser with distance.
- Trees: 3 species, 4 variants each, instanced, with a simpler middle version and a flat image version far away.
- Physics colliders only for objects within 60 m of the bike.

**Budgets, 1080p on High**

| Item | Limit |
|---|---|
| Frame time | 16.6 ms (physics under 2 ms) |
| Draw calls | 300 |
| Visible triangles | 2.5 million |
| GPU texture memory | 1 GB |
| Download before riding | 40 MB |
| Total download | 120 MB, rest streams during section 1 |

Quality presets Low, Medium, High. Dynamic resolution from 60 to 100%. Pick the preset with a 3-second benchmark on first load.

---

## 6. Sound

**Engine** (`engineSound.ts`)

- Use recorded loops at several rpm levels, in two sets: throttle on and throttle off.
- Play the two loops nearest the current rpm. Shift pitch with `playbackRate = currentRpm / loopRpm` and keep it between 0.8 and 1.25. Crossfade with equal power.
- Mix on/off sets by engine load, smoothed over about 60 ms.
- Add one-shots: start, stop, gear shift, exhaust pops on closed throttle, rev limiter stutter.
- Low-pass filter around 5 kHz for the inside-a-helmet sound, plus a little low-frequency boost.

**Rider** (`rider.ts`)

- Breathing rate follows effort: calm, working, hard. Effort rises with speed, impacts and slides.
- Grunts on landings, in 3 strengths. Sharp inhale on a near crash. Groan on a crash.
- At least 5 variations of each. Never play the same one twice in a row.

**World**

- Tyre sound per surface, volume from slip and speed.
- Wind volume rises with the square of speed.
- Rain on the helmet, thunder delayed by distance, forest ambience, chain and suspension noises.

**Mixer:** groups for engine, tyres, rider, weather and UI, with a limiter at the end. Start audio only after the player clicks Start, because browsers block it before that.

---

## 7. Assets: what to get, and from where

Target total: **about $45**. Prices were seen on 25 Dec 2026; check them again before buying.

| Need | Recommendation | Cost |
|---|---|---|
| Dirt bike | Human-made game-ready model, for example "Motorcycle Dirt Bike" on CGTrader | about $28 |
| Engine sounds | "Motorbike Engines" pack on Construct or itch.io (rpm loops plus accelerate/decelerate) | about $15 |
| Ground textures, rocks, sky HDRIs | Poly Haven, ambientCG | free |
| Trees and plants | Poly Haven, or CC BY models on Sketchfab | free |
| Rider arms and gloves | CC BY first-person arms on Sketchfab, retextured | free |
| Breathing and grunts | Record yourself on a phone, or CC0 clips on Freesound | free |
| Small props: signs, barrels, fences, tape | Meshy free plan | free |

**Meshy: use it for props, not for the bike.** The bars, fork and fender fill the screen for the whole run, and AI meshes usually come as one fused piece with soft edges. This game needs separate, clean parts that move.

**Check before buying the bike:**

- Handlebars, fork, wheels and levers are separate objects
- GLB, glTF or FBX format, with PBR textures
- License allows use in a published game (not "Editorial use only")
- No real brand logos such as KTM or Honda; remove them if present

**Check before buying sounds:** loops at 4 or more rpm levels, with throttle-on and throttle-off versions. Listen to the demo first. The cheap license covers one commercial project.

**Free Meshy models are CC BY 4.0**, so the credits screen must name Meshy. Record every asset in `ASSETS.md` on the day you add it.

**Asset pipeline** (`tools/`): FBX to GLB in Blender, then `gltf-transform` for Meshopt geometry and KTX2 textures. Audio to 48 kHz; use a gapless format for loops and test each loop for clicks. Originals stay out of git.

---

## 8. CLAUDE.md for the repo

Phase 0 creates this file.

```markdown
# Ridgeline
First-person browser dirt bike game. Full plan: ROADMAP.md. Read the current phase before coding.

## Commands
npm run dev | npm test | npm run typecheck | npm run shot | npm run perf | npm run build

## Rules
- Work only on the current phase. Do not add features from later phases.
- bike/ and the height, trail and surface files in world/ never import three.
- Physics is fixed 120 Hz. No allocations in the step or frame loop.
- All tuning values live in src/core/config.ts and show in the debug panel.
- Read examples in the installed three version before using TSL or post-processing.
- Never add an asset without a license entry in ASSETS.md.
- Never copy real bike brands, logos or existing game content.

## Before saying a task is done
1. typecheck and tests pass
2. npm run shot: open the images and look at them
3. npm run perf: compare with the budget in ROADMAP.md
4. State what you could NOT verify (feel, sound) and give me a short play-test list
5. Update PROGRESS.md, then commit
```

---

## 9. Build phases

Phases 1 to 3 decide whether the game is good. Spend most of your time there.

### Phase 0: Setup

**Build:** project, folders, CLAUDE.md, fixed-step loop, input (keyboard and gamepad), debug panel, test scripts, deterministic screenshot mode (`?shot=name&seed=1`), Vercel preview.

**Gate:** a cube moves at a stable 120 Hz, tests run, the screenshot script saves an image, the preview link opens.

> Read ROADMAP.md fully. Do Phase 0 only. First explore and write a short plan, including exact dependency versions you checked on npm, and wait for my OK. Then implement, verify and commit.

### Phase 1: Bike feel in grey boxes

**Build:** all of section 3 on a grey test field with slopes, a bump row, two jumps, a banked corner and coloured patches for each surface. Simple first-person camera, box handlebars, a sine-wave engine sound that follows rpm, tuning panel with export to config.

**Gate (you):** 10 minutes on the test field is fun with no graphics. You can hold a slide on purpose. Jumps feel fair. **If not, stay in this phase.**

> Do Phase 1 from ROADMAP.md. Write the physics tests in section 3 first, then the code. No textures or models. Add a telemetry overlay: speed, rpm, gear, lean, wheel load, slip, surface. Then give me a list of 8 things to try on the test field and which config value to change for each complaint.

**Tuning guide**

| It feels | Change |
|---|---|
| Heavy, slow to turn | Shorter lean time, higher max lean |
| Twitchy | Longer lean time, smooth the input |
| Bouncy | More rebound damping |
| Slides cannot be saved | Raise grip after the limit from 80% to 90% |
| Boring, on rails | Lower grip, more engine torque |

### Phase 2: Real sound

**Build:** section 6 engine, tyres, wind and rider, using the bought or recorded files.

**Gate (you):** with eyes closed, you can tell throttle, gear changes, wheelspin and surface.

> Do Phase 2 from ROADMAP.md. Start with an audio test page: rpm and load sliders, a solo button per layer, a volume meter. Check every loop file for clicks and report the measured rpm of each. Then connect it to the bike.

### Phase 3: One perfect 300 metres

**Build:** final-quality graphics for only the first 300 m of section 1: terrain, materials, light, plants, dust, post-processing, real cockpit with arms, full camera.

**Gate:** a screenshot looks like something you would post, at 60 fps on High.

> Do Phase 3 from ROADMAP.md. Follow the "order of importance" list in section 5, one step at a time. After each step take the same 4 screenshots, look at them, name the weakest part and fix it before moving on. Report frame time after each step.

### Phase 4: Full track

**Build:** the whole 2.5 km, checkpoints every 250 m, streaming, all surfaces, a trail editor in debug mode.

**Gate:** full run without loading pauses. You finish it, and corners are readable before you reach them.

> Do Phase 4 from ROADMAP.md. Build the full trail in grey first with correct surfaces, and let me ride it. Only after I approve the layout, apply the Phase 3 visuals.

### Phase 5: Extreme conditions

**Build:** one weather system with values for fog, rain, wind, wetness, light and grip that blends along the track. Rain, puddles, visor dirt and wipe, side wind force, lightning, night and headlight.

**Gate:** each section makes you ride differently. If turning the visuals off makes no difference, it failed.

> Do Phase 5 from ROADMAP.md. Every condition must change physics or vision, not only looks. Add debug keys to jump to each section and to force any weather.

### Phase 6: Game loop

**Build:** menu, 3-2-1 start, minimal HUD (speed, gear, time), split times, crash and restart, results, best-time ghost, settings, short first-run hints, credits.

**Gate:** someone who has never seen it finishes or crashes and restarts without your help.

> Do Phase 6 from ROADMAP.md. Restart must take under 1 second with no reload. Ghost is recorded input or 20 Hz positions in localStorage. Show control hints only while they are needed.

### Phase 7: Polish and launch

**Build:** quality presets, benchmark, dynamic resolution, WebGL 2 fallback check, loading screen, error screen for unsupported devices, share image with time, analytics for start, crash place, finish and restart.

**Gate:** works in Chrome, Edge, Firefox and Safari on desktop, and meets all budgets in section 5.

> Do Phase 7 from ROADMAP.md. Profile first, list the top 5 costs with numbers, and fix them in that order. Test the WebGL 2 path separately. Check that ASSETS.md is complete and the credits screen matches it.

### Later, only if people keep playing

Online leaderboard, second mountain (snow and ice), more bikes, desktop app wrapper.

---

## 10. Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle | W | Right trigger |
| Front brake | S | Left trigger |
| Rear brake | Space | A |
| Steer | A / D | Left stick left/right |
| Rider lean forward/back | Up / Down arrows | Left stick up/down |
| Wipe visor | F | X |
| Shift, manual mode | Q / E | Bumpers |
| Checkpoint / full restart | C / R | Y / hold Y |

Keyboard steering is on or off, so ramp it over about 150 ms. Tune with keyboard first, because most web players will use it.

---

## 11. Risks

| Risk | What to do |
|---|---|
| Bike does not feel good | Never leave Phase 1 early |
| Graphics work eats all the time | Phase 3 covers 300 m only |
| Motion sickness | Comfort settings from Phase 1, test with 3 people |
| Three.js API confusion | Pin the version, read installed examples |
| Claude Code says "done" on something broken | Screenshots, perf numbers and the gates |
| Download too large | Check the size budget in every phase from 3 on |
| Work lost to a disk failure | Push to GitHub after every phase; keep original assets in cloud storage |
