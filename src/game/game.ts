import { TimestampQuery } from 'three/webgpu';
import { GameSound } from '../audio/gameSound.ts';
import { BikeSim, createBikeState, initPhysics } from '../bike/physics.ts';
import { config, PHYSICS_DT } from '../core/config.ts';
import { attachKeyboard, createControls, Input, type Controls } from '../core/input.ts';
import { FixedLoop } from '../core/loop.ts';
import { createRenderer, hooks, showError } from '../core/renderer.ts';
import { RollingStats } from '../core/stats.ts';
import { TrailPilot } from '../debug/trailPilot.ts';
import { trailShots } from '../debug/trailShots.ts';
import { shareImage } from '../ui/shareImage.ts';
import { goFullScreen, isTouchDevice, TouchPad } from '../ui/touch.ts';
import { Ui } from '../ui/ui.ts';
import { RiderCamera } from '../view/camera.ts';
import { GhostBike } from '../view/ghostBike.ts';
import { Post } from '../view/post.ts';
import { phoneQuality, PRESETS, QUALITY, type Preset } from '../view/quality.ts';
import { pickPreset, ResolutionControl } from '../view/resolution.ts';
import { forced } from '../weather/weather.ts';
import { mountainWorld } from '../world/mountain.ts';
import { MountainScene } from '../world/mountainScene.ts';
import { along, createTrailPoint, lineHeading, lineX, lineZ, locate, TRAIL_LENGTH } from '../world/trail.ts';
import { startAnalytics, track } from './analytics.ts';
import { ghostAt, GhostRecorder, packGhost, unpackGhost, type GhostPose } from './ghost.ts';
import { Hints } from './hints.ts';
import { RideHelp } from './rideHelp.ts';
import { Run } from './run.ts';
import { openSaves, type Settings } from './saves.ts';

/** Enough for 30 s at 144 Hz. */
const STATS_SIZE = 4400;
/** Seconds of the first-visit graphics test. */
const TEST_SECONDS = 3;
/** Seconds between the finish line and the results. */
const FINISH_SECONDS = 1.6;

type Mode = 'menu' | 'testing' | 'riding' | 'paused' | 'results';

function applySettings(s: Settings): void {
  config.comfort.cameraShake = s.cameraShake;
  config.comfort.horizonLock = s.horizonLock;
  config.comfort.fieldOfView = s.fieldOfView;
  config.air.landingHelp = s.landingHelp;
  config.help.amount = s.ridingHelp;
  config.engine.automaticGears = s.automaticGears ? 1 : 0;
}

export async function startGame(params: URLSearchParams): Promise<void> {
  const shotName = params.get('shot');
  const shot = shotName ? trailShots[shotName] : undefined;
  const perf = params.has('perf');
  const tool = shot !== undefined || perf;
  const debug = params.has('debug');
  const custom = params.has('custom');
  const phone = !tool && isTouchDevice();
  const saves = openSaves();
  let settings = saves.settings();
  // Tools measure the game as it ships, not with this player's settings.
  if (!tool) applySettings(settings);

  const asked = params.get('quality') as Preset;
  const chosen = PRESETS.includes(asked) ? asked : tool ? 'high' : settings.quality !== 'auto' ? settings.quality : phone ? 'low' : saves.picked();
  const preset: Preset = chosen ?? 'medium';
  const quality = phone && preset === 'low' ? phoneQuality(QUALITY.low) : QUALITY[preset];

  const ui = tool ? null : new Ui(settings, {
    start: () => { if (phone) goFullScreen(); void sound.start(); track('start', { quality: preset }); restart(true); },
    resume: () => resume(),
    restart: () => { track('restart', { place: Math.round(scene.s) }); restart(true); },
    menu: () => openMenu(),
    settings: (next) => changeSettings(next),
    share: () => void shareImage(finishPicture, run.time, run.crashes, phone),
    tick: () => { if (sound.mixer.running) sound.mixer.play('tick', 'ui', 0.5); },
  }, phone);
  if (!tool) startAnalytics();
  ui?.open('loading');
  ui?.progress(0.03, 'Starting graphics');

  const testing = !tool && chosen === null;
  const [renderer] = await Promise.all([createRenderer({ webgl: params.has('webgl'), timing: perf || testing, antialias: false }), initPhysics()]);
  const scene = await MountainScene.create(renderer, quality, (share, what) => ui?.progress(share, what));
  const rider = new RiderCamera();
  const { camera } = rider;
  const sim = new BikeSim(mountainWorld);
  const view = createBikeState();
  const post = new Post(renderer, scene.scene, camera, quality);
  const ghostBike = new GhostBike();
  scene.scene.add(ghostBike.group);
  const still = createControls();
  still.rearBrake = 1;

  const resize = (): void => {
    // Fixed at 1 for tools, so image size and cost never depend on display scaling.
    renderer.setPixelRatio(tool ? 1 : Math.min(devicePixelRatio, 1.5) * quality.sharpness);
    renderer.setSize(innerWidth, innerHeight);
    rider.resize(innerWidth, innerHeight);
    scene.visor.resize(innerWidth / innerHeight);
    scene.sky.resize();
  };
  resize();

  ui?.progress(0.88, 'Warming up');
  // The browser compiles physics code the first time it runs. Better here than at the start line.
  const push = createControls();
  push.throttle = 1;
  for (let i = 0; i < 360; i++) sim.step(push, PHYSICS_DT);
  sim.goTo(0);
  sim.interpolate(1, view);
  rider.update(view, false, 0);
  scene.update(view, sim, still, false, rider, 0);
  ghostBike.group.visible = true;
  // The corner shading turns with three's frame counter, which has been running since loading began.
  // Pictures must repeat exactly, so they set it.
  const fixFrameCounter = (to: number): void => {
    if (shot) (renderer as unknown as { _nodes: { nodeFrame: { frameId: number } } })._nodes.nodeFrame.frameId = to;
  };
  await scene.warm(() => post.compile(renderer), () => { fixFrameCounter(12_000); post.render(0); });

  if (shot) return takeShot();

  addEventListener('resize', resize);
  const input = new Input();
  attachKeyboard(input, window);
  const pad = phone && ui ? new TouchPad(ui.root, input, () => pause()) : null;
  // Without this an iPhone on silent plays nothing at all.
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  const sound = new GameSound();
  sound.mixer.volume = settings.volume;
  if (!perf) void sound.mixer.preload();
  const air = { gust: 0, rain: 0, forest: 0 };

  const frameMs = new RollingStats(STATS_SIZE);
  const physicsMs = new RollingStats(STATS_SIZE);
  const cpuMs = new RollingStats(STATS_SIZE);
  const gpuMs = new RollingStats(STATS_SIZE);

  const run = new Run(mountainWorld.checkpoints.length - 1);
  const recorder = new GhostRecorder();
  const spot = createTrailPoint();
  const pose: GhostPose = { x: 0, y: 0, z: 0, heading: 0, lean: 0 };
  const hints = new Hints(saves.hintsSeen() || tool);
  const resolution = new ResolutionControl();
  let best = custom ? null : saves.best();
  let ghost = best?.ghost ? unpackGhost(best.ghost) : null;
  let finishPicture: HTMLCanvasElement | null = null;
  let mode: Mode = 'menu';
  let afterFinish = 0;
  let testLeft = TEST_SECONDS;
  let lastCrashes = 0;
  let frame = 0;

  const testRider = new TrailPilot();
  const pilot = perf || testing ? testRider : null;
  const pilotControls = createControls();
  const help = new RideHelp();
  /** The player's controls after the riding help. */
  const helped = createControls();

  const loop = new FixedLoop((dt) => {
    let controls: Controls;
    if (pilot && mode !== 'riding') {
      pilot.drive(sim, pilotControls);
      if (pilot.s > TRAIL_LENGTH) sim.goTo(0);
      sim.step(pilotControls, dt);
      if (sim.jumped) rider.snap();
      return;
    }
    controls = input.step(dt);
    if (controls.restart) {
      track('restart', { place: Math.round(scene.s) });
      restart(false);
      return;
    }
    wiped ||= controls.wipe;
    if (hooks.autopilot) testRider.drive(sim, controls);
    Object.assign(helped, controls);
    if (!hooks.autopilot) help.step(sim, helped);
    sim.step(run.phase === 'riding' ? helped : still, dt);
    if (sim.jumped) {
      rider.snap();
      scene.visor.model.clear();
    }
    const s = locate(sim.current.x, sim.current.z, spot) ? spot.s : -1;
    run.step(sim.checkpoint, s, TRAIL_LENGTH, dt);
    if (sim.crashes > lastCrashes) {
      lastCrashes = sim.crashes;
      if (run.phase === 'riding') run.crashes++;
      track('crash', { place: Math.round(s), reason: sim.crashReason });
    }
    if (run.phase === 'riding') {
      const c = sim.current;
      pose.x = c.x; pose.y = c.y; pose.z = c.z; pose.lean = c.lean;
      pose.heading = Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
      recorder.step(pose, dt);
    }
    if (run.newSplit && !run.finishedNow) {
      const i = run.splits.length - 1;
      ui?.showSplit(run.splits[i]!, best?.splits[i] ?? null);
    }
    if (run.finishedNow) {
      afterFinish = FINISH_SECONDS;
      track('finish', { seconds: Math.round(run.time), crashes: run.crashes });
    }
  });
  /** A wipe pressed between two frames, kept until the picture uses it. */
  let wiped = false;
  Object.assign(hooks, { loop, frameMs, physicsMs, cpuMs, gpuMs, render: renderer.info.render, sim });

  function setMode(next: Mode): void {
    mode = next;
    input.clear();
    input.enabled = next === 'riding';
  }
  function restart(first: boolean): void {
    run.restart(first);
    afterFinish = 0;
    recorder.clear();
    sim.goTo(0);
    rider.snap();
    scene.s = 0;
    scene.reset();
    lastCrashes = sim.crashes;
    post.fade.value = first ? 1 : 0.6;
    finishPicture = null;
    setMode('riding');
    ui?.open(null);
  }
  function resume(): void {
    if (phone) goFullScreen();
    void sound.start();
    setMode('riding');
    ui?.open(null);
  }
  function openMenu(): void {
    sim.goTo(0);
    rider.snap();
    scene.s = 0;
    scene.reset();
    run.restart(true);
    ui?.countdown('');
    ui?.showBest(best);
    setMode('menu');
    ui?.open('menu');
  }
  function changeSettings(next: Settings): void {
    const reload = next.quality !== settings.quality && (next.quality === 'auto' ? (phone ? 'low' : saves.picked() ?? 'medium') : next.quality) !== preset;
    settings = next;
    saves.saveSettings(next);
    applySettings(next);
    sound.mixer.volume = next.volume;
    if (reload) location.reload();
  }
  function finish(): void {
    finishPicture = copyPicture();
    ui?.results(run.time, run.splits, best, run.crashes);
    setMode('results');
    if (custom || (best && best.time <= run.time)) return;
    best = { time: run.time, splits: [...run.splits], ghost: packGhost(recorder.data) };
    ghost = [...recorder.data];
    saves.saveBest(best);
  }
  /** Only works right after drawing, before the browser clears the picture. */
  function copyPicture(): HTMLCanvasElement {
    const copy = document.createElement('canvas');
    copy.width = 1200;
    copy.height = Math.round((1200 * innerHeight) / innerWidth);
    copy.getContext('2d')!.drawImage(renderer.domElement, 0, 0, copy.width, copy.height);
    return copy;
  }
  /** After the first-visit test: keeps this preset, or starts again with a better one. */
  function endTest(): void {
    const picked = pickPreset(frameMs.percentile(0.5), gpuMs.count > 10 ? gpuMs.percentile(0.5) : null);
    saves.savePicked(picked);
    // When nothing can be stored, a reload would only run the same test again.
    if (picked !== preset && saves.picked() === picked) location.reload();
    else openMenu();
  }

  const pads = new MenuPad();
  addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || !ui) return;
    if (mode === 'riding') pause();
    else if (ui.screen === 'pause') resume();
    else ui.escape();
  });
  function pause(): void {
    if (run.phase === 'finished') return;
    setMode('paused');
    ui?.open('pause');
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'riding' && !debug) pause(); });

  const tools = debug ? new (await import('../debug/trailTools.ts')).TrailTools({
    loop, input, sim, frameMs, physicsMs, gpuName: hooks.gpuName, scene,
    jumped: () => { rider.snap(); scene.reset(); run.countdown = 0; },
  }) : null;

  if (perf) {
    setMode('menu');
    const from = Number(params.get('from') ?? 0);
    sim.goTo(Math.round(from / 250));
  } else if (testing) {
    setMode('testing');
    ui?.progress(1, 'Testing your graphics for 3 seconds');
  } else openMenu();
  ui?.showBest(best);

  let lastTime = -1;
  let lastCount = '';
  let gpuPending = false;
  const onGpuTime = (ms: number | undefined): void => {
    gpuPending = false;
    if (ms) gpuMs.push(ms);
  };

  void renderer.setAnimationLoop((time) => {
    const began = performance.now();
    const elapsed = lastTime < 0 ? 0 : time - lastTime;
    lastTime = time;
    const seconds = Math.min(0.1, elapsed / 1000);
    if (elapsed > 0) frameMs.push(elapsed);
    if (perf && elapsed > 50) hooks.freezes.push({ at: time, ms: elapsed });

    const gamepads = navigator.getGamepads();
    const press = pads.poll(gamepads);
    if (press === 'menu') {
      if (mode === 'riding') pause();
      else if (ui?.screen === 'pause') resume();
    } else if (press && mode !== 'riding') ui?.pad(press);
    // Skips the frame of the press itself, so A in the menu does not also brake.
    if (mode === 'riding' && !press) input.pollGamepads(gamepads);

    // Held upright, a phone has no room to ride, so everything waits.
    const upright = phone && innerHeight > innerWidth;
    pad?.show(mode === 'riding' && !upright && !input.padConnected, settings.automaticGears);
    const moving = mode === 'riding' && !upright || pilot !== null && (mode === 'testing' || perf);
    if (moving) {
      const physicsBegan = performance.now();
      if (loop.advance(elapsed / 1000) > 0) physicsMs.push(performance.now() - physicsBegan);
    }
    const dt = moving ? seconds : 0;
    sim.interpolate(moving ? loop.alpha : 1, view);
    rider.update(view, sim.crashed, dt);

    const controls = perf || mode === 'testing' ? pilotControls : run.phase === 'riding' ? input.controls : still;
    const wiping = scene.cockpit.wiping;
    if (settings.wipeForMe && mode === 'riding' && scene.visor.model.wipeIn === 0) wiped = true;
    scene.update(view, sim, controls, wiped, rider, moving ? dt : mode === 'menu' ? seconds : 0);
    wiped = false;
    if (!wiping && scene.cockpit.wiping) sound.mixer.play('wipe', 'rider', 0.8);

    const w = scene.weather;
    air.gust = Math.abs(w.wind);
    air.rain = w.rain;
    air.forest = Math.max(0, 1 - Math.abs(scene.s - 900) / 420) * (1 - w.rain);
    sound.update(view, sim, air, mode !== 'riding' || upright, seconds);
    if (scene.lightning.struck > 0 && mode === 'riding') sound.ambience.thunder(scene.lightning.struck);

    if (ui && mode === 'riding') {
      const count = run.phase === 'countdown' && !sim.crashed ? (run.countdown > config.run.restartSeconds + 0.01 || lastCount ? String(Math.max(1, Math.ceil(run.countdown))) : '')
        : run.phase === 'riding' && run.time < 0.8 ? 'GO' : '';
      if (count !== lastCount) {
        if (count) sound.mixer.play(count === 'GO' ? 'go' : 'tick', 'ui', 0.8);
        ui.countdown(count);
        lastCount = count;
      }
      ui.update(view.speed, view.gear, run.time);
      if (run.phase === 'riding') {
        ui.showHint(hints.update(view, input.controls, sim.crashed, scene.visor.model.mud, input.padConnected ? 'pad' : phone ? 'touch' : 'keys', seconds, settings.wipeForMe ? scene.visor.model.wipeIn : null));
        if (hints.finished) { hints.finished = false; saves.saveHintsSeen(); }
      }
    } else ui?.showHint(null);
    const showGhost = settings.ghost && ghost && mode === 'riding' && run.phase !== 'finished' && ghostAt(ghost, run.time, pose);
    ghostBike.show(showGhost ? pose : null, w.light);

    post.fade.value *= Math.exp(-seconds * 7);
    post.hurt.value += ((sim.crashed ? 1 : 0) - post.hurt.value) * (1 - Math.exp(-seconds * 8));
    post.render(frame++);
    cpuMs.push(performance.now() - began);

    if (afterFinish > 0 && mode === 'riding' && (afterFinish -= seconds) <= 0) finish();
    if (mode === 'testing') {
      // The first moments still include loading.
      if (frame < 6) { frameMs.reset(); gpuMs.reset(); }
      // Real time, so a very slow computer is not kept waiting.
      else if ((testLeft -= elapsed / 1000) <= 0) endTest();
    } else if (!perf && resolution.frame(elapsed)) post.setScale(resolution.scale);

    if ((perf || mode === 'testing') && !gpuPending) {
      gpuPending = true;
      renderer.resolveTimestampsAsync(TimestampQuery.RENDER).then(onGpuTime, () => onGpuTime(undefined));
    }
    tools?.update(time);
    hooks.ready = true;
  });

  /** ?shot=<name>  The test rider rides to the place, then the same picture is drawn over and over. */
  function takeShot(): void {
    const { s: goal, from, weather, flash, air: wantAir } = shot!;
    if (weather) forced.name = weather;
    const rides = new TrailPilot();
    const controls = createControls();
    sim.goTo(Math.floor(Math.max(0, goal - 25) / 250));
    rider.snap();
    let steps = 0;
    const airborne = (): boolean => !wantAir || sim.current.airTime > 0.25;
    for (; goal > 0 && (rides.s < goal || !airborne()); steps++) {
      if (steps > 120 * 60) return showError(`The screenshot "${shotName}" never reached its moment.`);
      rides.drive(sim, controls);
      sim.step(controls, PHYSICS_DT);
      if (sim.jumped) rider.snap();
      rider.update(sim.current, sim.crashed, PHYSICS_DT);
      if (steps % 2 === 0) scene.update(sim.current, sim, controls, false, rider, PHYSICS_DT * 2);
    }
    if (goal === 0) for (let i = 0; i < 60; i++) { sim.step(still, PHYSICS_DT); rider.update(sim.current, false, PHYSICS_DT); }
    if (from) {
      const h = along(lineHeading, goal);
      const [right, up, ahead] = from;
      const x = along(lineX, goal) + Math.cos(h) * right - Math.sin(h) * ahead;
      const z = along(lineZ, goal) - Math.sin(h) * right - Math.cos(h) * ahead;
      camera.position.set(x, sim.current.y + up, z);
      camera.lookAt(sim.current.x, sim.current.y, sim.current.z);
      scene.visor.group.visible = false;
    }
    if (flash) scene.lightning.strike(400);
    scene.update(sim.current, sim, controls, false, rider, flash ? 0.001 : 0);
    let frames = 0;
    void renderer.setAnimationLoop(() => {
      if (frames === 0) fixFrameCounter(24_000);
      post.render(0);
      // Smoothing over time needs a few frames to settle.
      if (++frames < (quality.temporal ? 12 : 4)) return;
      // Then it stops, so two takes end on exactly the same frame.
      void renderer.setAnimationLoop(null);
      hooks.ready = true;
    });
  }
}

/** Works the menus with a gamepad. */
type PadPress = 'up' | 'down' | 'ok' | 'back' | 'menu' | null;
class MenuPad {
  private last: PadPress = null;

  poll(pads: readonly (Gamepad | null)[]): PadPress {
    const pad = pads.find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return null;
    const down = (i: number): boolean => pad.buttons[i]?.pressed ?? false;
    const [x, y] = [pad.axes[0] ?? 0, pad.axes[1] ?? 0];
    const now: PadPress = down(9) ? 'menu' : down(0) ? 'ok' : down(1) ? 'back'
      : down(12) || down(14) || y < -0.6 || x < -0.6 ? 'up' : down(13) || down(15) || y > 0.6 || x > 0.6 ? 'down' : null;
    const fresh = now !== this.last ? now : null;
    this.last = now;
    return fresh;
  }
}
