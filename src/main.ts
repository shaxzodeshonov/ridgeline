import { PCFSoftShadowMap, WebGPURenderer } from 'three/webgpu';
import { GameSound, type SoundFrame } from './audio/gameSound.ts';
import { BikeSim, createBikeState, initPhysics } from './bike/physics.ts';
import { attachKeyboard, createControls, Input } from './core/input.ts';
import { FixedLoop } from './core/loop.ts';
import { RollingStats } from './core/stats.ts';
import { TrailPilot } from './debug/autopilot.ts';
import type { RidgelineHooks } from './debug/hooks.ts';
import { Overlay } from './debug/overlay.ts';
import { createPanel } from './debug/panel.ts';
import { createTrailEditor } from './debug/trailEditor.ts';
import { createShooter } from './debug/shooter.ts';
import { RiderCamera } from './view/camera.ts';
import { Cockpit } from './view/cockpit.ts';
import { Stage } from './view/stage.ts';
import { courseWorld } from './world/course.ts';
import './ui/style.css';

/** Enough for 30 s at 144 Hz. */
const STATS_SIZE = 4400;
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const perfMode = params.has('perf');
const hooks: RidgelineHooks = { ready: false, error: null, gpuName: 'unknown', freezes: [] };
window.ridgeline = hooks;

function showError(message: string): void {
  hooks.error = message;
  const box = document.createElement('div');
  box.className = 'error';
  box.textContent = message;
  document.body.append(box);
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

async function start(): Promise<void> {
  const renderer = new WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
    forceWebGL: params.has('webgl'),
    trackTimestamp: perfMode,
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  await Promise.all([renderer.init(), initPhysics()]);
  hooks.gpuName = describeGpu(renderer);
  renderer.onDeviceLost = () => showError('The graphics driver was reset. Reload the page to continue.');
  document.body.prepend(renderer.domElement);

  const rider = new RiderCamera();
  const stage = await Stage.create(renderer, rider.camera, { ambientOcclusion: true, bloom: true, motionBlur: !shotName });
  const cockpit = new Cockpit();
  stage.attachTo(cockpit.group);
  const sim = new BikeSim(courseWorld);
  const view = createBikeState();

  const resize = (): void => {
    // Fixed at 1 for tools, so image size and cost never depend on display scaling.
    renderer.setPixelRatio(shotName || perfMode ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    rider.resize(innerWidth, innerHeight);
    stage.resize();
  };
  resize();
  addEventListener('resize', resize);

  if (shotName) {
    hooks.shoot = createShooter(renderer, stage, rider, cockpit);
    await hooks.shoot(shotName);
    hooks.ready = true;
    return;
  }

  if (perfMode) sim.goTo(Math.min(courseWorld.checkpoints.length - 1, Number(params.get('from')) || 0));
  sim.interpolate(1, view);
  rider.update(view, false, 0);
  await stage.prepare(() => {});

  const input = new Input();
  attachKeyboard(input, window);
  const frameMs = new RollingStats(STATS_SIZE);
  const physicsMs = new RollingStats(STATS_SIZE);
  const cpuMs = new RollingStats(STATS_SIZE);
  const gpuMs = new RollingStats(STATS_SIZE);
  const sound = new GameSound();
  hooks.sound = sound;
  const heard: SoundFrame = {
    surface: 'packed', grounded: true, crashed: false, limiting: false, engineRunning: true, rain: 0, storm: 0, forest: 0,
  };
  // Measures a moving bike instead of a parked one.
  const pilot = perfMode ? new TrailPilot() : null;
  let controls = createControls();
  const loop = new FixedLoop((dt) => {
    controls = input.step(dt);
    stage.weather.step(sim, dt);
    pilot?.drive(sim, controls);
    sim.step(controls, dt);
    if (sim.jumped) rider.snap();
  });
  Object.assign(hooks, { loop, frameMs, physicsMs, cpuMs, gpuMs, render: renderer.info.render });

  let overlay: Overlay | null = null;
  if (!perfMode) {
    const panel = createPanel();
    const checkpointNames = courseWorld.checkpoints.map((c) => c.name);
    overlay = new Overlay({ loop, input, sim, checkpointNames, frameMs, physicsMs, gpuName: hooks.gpuName });
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.innerHTML = 'Click for sound<br>W throttle · S front brake · Space rear brake · A/D steer · Up/Down lean<br>'
      + 'C checkpoint · R restart · 1 to 9 checkpoints · ` hide panels';
    document.body.append(hint);
    if (params.has('editor')) {
      const editor = createTrailEditor(view);
      document.body.append(editor.element);
      setInterval(editor.update, 200);
    }
    addEventListener('pointerdown', () => {
      void sound.start();
      hint.innerHTML = hint.innerHTML.replace('Click for sound<br>', '');
    });
    addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
      const place = /^Digit([1-9])$/.exec(event.code);
      if (!place || Number(place[1]) > checkpointNames.length) return;
      sim.goTo(Number(place[1]) - 1);
      rider.snap();
    });
    const debugElements = [panel.domElement, overlay.element, hint];
    addEventListener('keydown', (event) => {
      if (event.code !== 'Backquote') return;
      for (const element of debugElements) element.hidden = !element.hidden;
    });
  }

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

    input.pollGamepads(navigator.getGamepads());
    const physicsBegan = performance.now();
    if (loop.advance(elapsed / 1000) > 0) physicsMs.push(performance.now() - physicsBegan);

    sim.interpolate(loop.alpha, view);
    rider.update(view, sim.crashed, elapsed / 1000);
    cockpit.update(view, elapsed / 1000);
    cockpit.setBrake(controls.frontBrake);
    stage.particles.update(view, sim.surfaceName, sim.grounded, stage.weather.now.wetness, elapsed / 1000);
    heard.surface = sim.surfaceName;
    heard.grounded = sim.grounded;
    heard.crashed = sim.crashed;
    heard.limiting = sim.engine.limiting;
    sound.update(view, heard, elapsed / 1000);
    stage.render(elapsed / 1000);
    cpuMs.push(performance.now() - began);

    if (perfMode && !gpuPending) {
      gpuPending = true;
      renderer.resolveTimestampsAsync('render').then(onGpuTime, () => onGpuTime(undefined));
    }
    overlay?.update(time);
    hooks.ready = true;
  });
}

start().catch((error: unknown) => {
  console.error(error);
  showError('The game could not start its graphics. Update your browser or graphics driver, then reload.');
});
