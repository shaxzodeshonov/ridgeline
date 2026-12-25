# Progress

## Phase 0: Setup (built and checked locally on 25 Dec 2026)

Gate:

- [x] A cube moves at a stable 120 Hz
- [x] Tests run
- [x] The screenshot script saves an image
- [ ] The preview link opens: waiting, nothing is online yet
- [ ] Play-test by the owner, including a real gamepad

### Good to know

- **Two graphics chips.** `npm run perf` and `npm run shot` ask Chrome for the fast one. A normal
  Chrome window may still use the Intel chip: read the first line of the on-screen numbers.
- **Occasional freezes in perf.** Of the runs on 25 Dec, two had one freeze each (about 0.8 s, and
  83 ms). Neither came back in repeat runs, and the cause is not confirmed. Perf prints a `FREEZE`
  line for any frame over 50 ms. If they show up often, investigate before Phase 3.
- **WebGL 2 shots** can differ by one brightness level on a few pixels. That is GPU rounding, and
  `npm run shot` allows only that.
- `core/events.ts` from the roadmap does not exist yet, because nothing needs it.
- Rapier is installed but unused until Phase 1.
- `src/debug/cube.ts` and `src/debug/testScene.ts` are stand-ins that Phase 1 replaces.

### Useful addresses

- `?shot=cube-auto&seed=1`: fixed picture. Names are in `src/debug/shots.ts`.
- `?webgl`: forces the WebGL 2 fallback.
- `?perf`: no panels, extra timing. Used by `npm run perf`.
