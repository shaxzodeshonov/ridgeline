import { PCFShadowMap, WebGPURenderer } from 'three/webgpu';
import { GameSound, type SoundFrame } from './audio/gameSound.ts';
import { BikeSim, createBikeState, initPhysics } from './bike/physics.ts';
import { attachKeyboard, createControls, Input } from './core/input.ts';
import { FixedLoop } from './core/loop.ts';
import { RollingStats } from './core/stats.ts';
import { TrailPilot } from './debug/autopilot.ts';
import type { RidgelineHooks } from './debug/hooks.ts';
import { RideHelp } from './game/rideHelp.ts';
import { browserStore, QUALITIES, Saves, type Quality } from './game/saves.ts';
import { Session } from './game/session.ts';
import { el } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { graphicsProblem, Loading, showProblem } from './ui/loading.ts';
import { MenuPad } from './ui/menuPad.ts';
import { RiderCamera } from './view/camera.ts';
import { Cockpit } from './view/cockpit.ts';
import { DynamicResolution, LEVELS, pickQuality } from './view/quality.ts';
import { Stage } from './view/stage.ts';
import { courseWorld } from './world/course.ts';
import './ui/style.css';

/** Enough for 30 s at 144 Hz. */
const STATS_SIZE = 4400;
const BENCHMARK_SECONDS = 3;
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const perfMode = params.has('perf');
/** Free riding with sliders and numbers, without menu or clock. */
const debugMode = params.has('debug') || params.has('editor');
const hooks: RidgelineHooks = { ready: false, error: null, gpuName: 'unknown', freezes: [] };
window.ridgeline = hooks;
const loading = new Loading();

function fail(title: string, text: string): void {
  hooks.error = text;
  loading.remove();
  showProblem(title, text);
}

/** Names the chip really in use: laptops often have a slow and a fast one. */
function describeGpu(renderer: WebGPURenderer): string {
  const backend = renderer.backend as unknown as {
    device?: { adapterInfo?: { vendor?: string; architecture?: string; description?: string } };
    gl?: WebGL2RenderingContext;
  };
  const info = backend.device?.adapterInfo;
  if (info) {
    return `${info.description || [info.vendor, info.architecture].filter(Boolean).join(' ') || 'unknown'} (WebGPU)`;
  }
  if (backend.gl) {
    const extension = backend.gl.getExtension('WEBGL_debug_renderer_info');
    const name = extension ? backend.gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'unknown';
    return `${String(name)} (WebGL 2)`;
  }
  return 'unknown';
}

/** Starts again with another quality. The address carries it, so this works without storage too. */
function reloadWith(quality: Quality): void {
  const next = new URLSearchParams(location.search);
  next.set('quality', quality);
  location.search = next.toString();
}

/** Average frame time in ms while drawing as fast as the screen allows. */
function benchmark(draw: (seconds: number) => void, onProgress: (share: number) => void): Promise<number> {
  return new Promise((resolve) => {
    let [first, last, total, frames] = [-1, -1, 0, 0];
    const frame = (time: number): void => {
      if (first < 0) first = time;
      const ms = time - last;
      // The first half second still warms up. Long stops are a hidden tab, not a slow computer.
      if (last >= 0 && time - first > 500 && ms < 250) {
        total += ms;
        frames++;
      }
      last = time;
      draw(1 / 60);
      onProgress(Math.min(1, (time - first) / 1000 / BENCHMARK_SECONDS));
      if (time - first > BENCHMARK_SECONDS * 1000 && frames > 0) resolve(total / frames);
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

async function start(): Promise<void> {
  const problem = await graphicsProblem();
  if (problem) {
    fail('Your browser cannot run Ridgeline', problem);
    return;
  }
  const testing = shotName !== null || perfMode;
  const saves = new Saves(testing ? null : browserStore());
  const asked = QUALITIES.find((q) => q === params.get('quality'));
  if (asked) saves.settings.quality = asked;
  const quality = saves.settings.quality ?? 'high';
  // ?perf&off=shadows,ao,... shows what one part costs.
  const off = new Set(perfMode ? params.get('off')?.split(',') : []);
  const level = { ...LEVELS[quality] };
  if (off.has('ao')) level.ambientOcclusion = false;
  if (off.has('bloom')) level.bloom = false;
  if (off.has('plants')) level.plants = 0;
  if (off.has('trees')) level.treesNear = level.treesMiddle = level.treesFar = 0;

  const renderer = new WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
    forceWebGL: params.has('webgl'),
    trackTimestamp: perfMode,
  });
  renderer.shadowMap.enabled = !off.has('shadows');
  renderer.shadowMap.type = PCFShadowMap;
  await Promise.all([renderer.init(), initPhysics()]);
  hooks.gpuName = describeGpu(renderer);
  renderer.onDeviceLost = () => fail('The graphics driver was reset', 'Your best time and settings are safe. Reload to ride again.');
  document.body.prepend(renderer.domElement);
  loading.show(0.15, 'Loading the mountain');

  const rider = new RiderCamera();
  const stage = await Stage.create(renderer, rider.camera, level);
  const cockpit = new Cockpit();
  stage.attachTo(cockpit.group);
  const sim = new BikeSim(courseWorld);
  const view = createBikeState();
  const resolution = new DynamicResolution();

  const resize = (): void => {
    // Fixed at 1 for tools, so image size and cost never depend on display scaling.
    renderer.setPixelRatio(testing ? 1 : Math.min(devicePixelRatio, level.pixelRatio) * resolution.scale);
    renderer.setSize(innerWidth, innerHeight);
    rider.resize(innerWidth, innerHeight);
    stage.resize();
  };
  resize();
  addEventListener('resize', resize);

  if (shotName) {
    loading.remove();
    const { createShooter } = await import('./debug/shooter.ts');
    hooks.shoot = createShooter(renderer, stage, rider, cockpit);
    await hooks.shoot(shotName);
    hooks.ready = true;
    return;
  }

  if (perfMode) sim.goTo(Math.min(courseWorld.checkpoints.length - 1, Number(params.get('from')) || 0));
  sim.interpolate(1, view);
  rider.update(view, false, 0);
  cockpit.update(view, 0);
  await stage.prepare((share) => loading.show(0.3 + share * 0.5, 'Growing the forest'));

  if (!testing && !debugMode && saves.settings.quality === null) {
    const ms = await benchmark((seconds) => stage.render(seconds), (share) => loading.show(0.8 + share * 0.2, 'Testing your graphics'));
    const picked = pickQuality(ms);
    saves.settings.quality = picked;
    saves.write();
    if (picked !== quality) {
      reloadWith(picked);
      return;
    }
  }
  saves.apply();
  stage.post.motionBlur = saves.settings.motionBlur;

  const input = new Input();
  const frameMs = new RollingStats(STATS_SIZE);
  const physicsMs = new RollingStats(STATS_SIZE);
  const cpuMs = new RollingStats(STATS_SIZE);
  const gpuMs = new RollingStats(STATS_SIZE);
  const sound = new GameSound();
  hooks.sound = sound;
  stage.onThunder = (distance) => sound.thunder(distance);
  stage.visor.onWipe = () => sound.wipe();
  const heard: SoundFrame = {
    surface: 'packed', grounded: true, crashed: false, limiting: false, engineRunning: true, rain: 0, storm: 0, forest: 0,
  };

  // ---- the game around the ride. Tools and ?debug ride without it.
  let session: Session | null = null;
  let menuPad: MenuPad | null = null;
  const cover = el('div.cover');
  const blink = (): void => {
    cover.classList.remove('blink');
    // Starts the animation again.
    void cover.offsetWidth;
    cover.classList.add('blink');
  };
  if (!testing && !debugMode) {
    const hud = new Hud();
    const playing = new Session({
      sim, stage, sound, input, saves, hud, blink,
      settingsChanged: () => { stage.post.motionBlur = saves.settings.motionBlur; },
      qualityChanged: reloadWith,
    });
    session = playing;
    menuPad = new MenuPad(playing);
    document.body.append(cover, hud.element, playing.screens.element);
    addEventListener('keydown', (event) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code !== 'Escape' && event.code !== 'KeyP') return;
      event.preventDefault();
      playing.escape();
    });
    addEventListener('blur', () => playing.pause());
    document.addEventListener('visibilitychange', () => { if (document.hidden) playing.pause(); });
  }
  hooks.session = session;
  attachKeyboard(input, window, () => session === null || session.state === 'riding');
  // Browsers allow sound only after a click or a key.
  const wake = (): void => { void sound.start(); };
  addEventListener('pointerdown', wake);
  addEventListener('keydown', wake);

  // Measures a moving bike instead of a parked one.
  const pilot = new TrailPilot();
  hooks.autopilot = perfMode;
  hooks.timeScale = 1;
  const help = new RideHelp();
  /** What reaches the bike: the player's controls, changed by the riding help. */
  const controls = createControls();
  const loop = new FixedLoop((dt) => {
    const pressed = input.step(dt);
    stage.weather.step(sim, dt);
    if (hooks.autopilot) pilot.drive(sim, pressed);
    session?.before(pressed);
    Object.assign(controls, pressed);
    if (!hooks.autopilot) help.step(sim, controls);
    if (controls.wipe) stage.visor.wipe();
    controls.steer *= stage.visor.steering;
    sim.step(controls, dt);
    stage.visor.step(sim.current, sim.surfaceName, sim.grounded, stage.weather.now, dt);
    session?.after(pressed, dt);
    if (sim.jumped) {
      rider.snap();
      if (session) blink();
    }
  });
  Object.assign(hooks, { loop, frameMs, physicsMs, cpuMs, gpuMs, render: renderer.info.render });

  const debugUpdate = debugMode
    ? (await import('./debug/debugMode.ts')).startDebugMode({ sim, view, stage, rider, loop, input, frameMs, physicsMs, gpuName: hooks.gpuName })
    : null;
  session?.menu();
  loading.done();

  let lastTime = -1;
  let gpuPending = false;
  const onGpuTime = (ms: number | undefined): void => {
    gpuPending = false;
    if (ms) gpuMs.push(ms);
  };
  void renderer.setAnimationLoop((time) => {
    const began = performance.now();
    const elapsed = lastTime < 0 ? 0 : time - lastTime;
    lastTime = time;
    if (elapsed > 0) frameMs.push(elapsed);
    if (perfMode && elapsed > 50) hooks.freezes.push({ at: time, ms: elapsed });

    const pads = navigator.getGamepads();
    input.pollGamepads(pads);
    menuPad?.poll(pads);
    const paused = session?.state === 'paused';
    const seconds = paused ? 0 : elapsed / 1000;
    const physicsBegan = performance.now();
    if (!paused) {
      let steps = 0;
      for (let i = 0; i < hooks.timeScale!; i++) steps += loop.advance(seconds);
      if (steps > 0) physicsMs.push(performance.now() - physicsBegan);
    }

    sim.interpolate(loop.alpha, view);
    rider.update(view, sim.crashed, seconds);
    cockpit.update(view, seconds);
    cockpit.setBrake(controls.frontBrake);
    const { now } = stage.weather;
    cockpit.setWeather(now.headlight, sim.surfaceName, Math.max(0, view.speed), now.rain, seconds);
    stage.follow(view, sim.surfaceName, sim.grounded, seconds);
    heard.surface = sim.surfaceName;
    heard.grounded = sim.grounded;
    heard.crashed = sim.crashed;
    heard.rain = now.rain;
    heard.storm = now.storm;
    heard.forest = now.forest;
    heard.limiting = sim.engine.limiting;
    heard.engineRunning = session?.engineRunning ?? true;
    sound.update(view, heard, seconds);
    session?.frame();
    stage.render(seconds);
    session?.drawn(renderer.domElement);
    cpuMs.push(performance.now() - began);

    if (session?.state === 'riding' && resolution.frame(elapsed)) resize();
    if (perfMode && !gpuPending) {
      gpuPending = true;
      renderer.resolveTimestampsAsync('render').then(onGpuTime, () => onGpuTime(undefined));
    }
    debugUpdate?.(time);
    hooks.ready = true;
  });
}

start().catch((error: unknown) => {
  console.error(error);
  fail('The game could not start', 'Check your internet connection, update your browser or graphics driver, then reload.');
});
