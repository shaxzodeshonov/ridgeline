import { WebGPURenderer } from 'three/webgpu';
import { PHYSICS_DT } from './core/config.ts';
import { attachKeyboard, createControls, Input } from './core/input.ts';
import { FixedLoop } from './core/loop.ts';
import { RollingStats } from './core/stats.ts';
import { CubeSim, type CubeState } from './debug/cube.ts';
import { Overlay } from './debug/overlay.ts';
import type { RidgelineHooks } from './debug/hooks.ts';
import { createPanel } from './debug/panel.ts';
import { shots } from './debug/shots.ts';
import { TestScene } from './debug/testScene.ts';
import './ui/style.css';

/** Enough for 30 s at 144 Hz. */
const STATS_SIZE = 4400;
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') ?? 1) || 1;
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
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: params.has('webgl'),
    trackTimestamp: perfMode,
  });
  await renderer.init();
  hooks.gpuName = describeGpu(renderer);
  renderer.onDeviceLost = () => showError('The graphics driver was reset. Reload the page to continue.');
  document.body.prepend(renderer.domElement);

  const world = new TestScene(seed);
  const cube = new CubeSim();
  const view: CubeState = { x: 0, z: 0, heading: 0, speed: 0 };

  const resize = (): void => {
    // Fixed at 1 for tools, so image size and cost never depend on display scaling.
    renderer.setPixelRatio(shotName || perfMode ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    world.resize(innerWidth, innerHeight);
  };
  resize();
  addEventListener('resize', resize);

  if (shotName) {
    const shot = Object.hasOwn(shots, shotName) ? shots[shotName] : undefined;
    if (!shot) {
      showError(`No screenshot called "${shotName}". Try: ${Object.keys(shots).join(', ')}`);
      return;
    }
    const controls = createControls();
    for (let i = 0; i < shot.steps; i++) {
      shot.drive?.(i, controls);
      cube.step(controls, PHYSICS_DT);
    }
    cube.interpolate(1, view);
    world.update(view);
    // Same picture every frame; a few frames let the browser show it.
    let frames = 0;
    void renderer.setAnimationLoop(() => {
      renderer.render(world.scene, world.camera);
      if (++frames === 4) hooks.ready = true;
    });
    return;
  }

  const input = new Input();
  attachKeyboard(input, window);
  const frameMs = new RollingStats(STATS_SIZE);
  const physicsMs = new RollingStats(STATS_SIZE);
  const cpuMs = new RollingStats(STATS_SIZE);
  const gpuMs = new RollingStats(STATS_SIZE);
  const loop = new FixedLoop((dt) => cube.step(input.step(dt), dt));
  Object.assign(hooks, { loop, frameMs, physicsMs, cpuMs, gpuMs, render: renderer.info.render });

  let overlay: Overlay | null = null;
  if (!perfMode) {
    const panel = createPanel();
    overlay = new Overlay({ loop, input, cube, frameMs, physicsMs, gpuName: hooks.gpuName });
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'W go · A/D steer · S or Space brake · R restart · ` hide panels';
    document.body.append(hint);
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

    cube.interpolate(loop.alpha, view);
    world.update(view);
    renderer.render(world.scene, world.camera);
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
