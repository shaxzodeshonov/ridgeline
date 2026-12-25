import { GameSound } from '../audio/gameSound.ts';
import { BikeSim, createBikeState, initPhysics } from '../bike/physics.ts';
import { PHYSICS_DT } from '../core/config.ts';
import { attachKeyboard, createControls, Input } from '../core/input.ts';
import { FixedLoop } from '../core/loop.ts';
import { createRenderer, hooks, showError } from '../core/renderer.ts';
import { RollingStats } from '../core/stats.ts';
import { RiderCamera } from '../view/camera.ts';
import { Cockpit } from '../view/cockpit.ts';
import { fieldWorld } from '../world/testField.ts';
import { FieldScene } from './fieldScene.ts';
import { Overlay } from './overlay.ts';
import { createPanel } from './panel.ts';
import { MAX_SHOT_STEPS, shots } from './shots.ts';

/** Enough for 30 s at 144 Hz. */
const STATS_SIZE = 4400;

/** ?field  The Phase 1 test field, with the tuning panel and the live numbers. */
export async function fieldPage(params: URLSearchParams): Promise<void> {
  const shotName = params.get('shot');
  const [renderer] = await Promise.all([createRenderer({ webgl: params.has('webgl'), timing: false, antialias: true }), initPhysics()]);

  const { scene } = new FieldScene(fieldWorld);
  const cockpit = new Cockpit();
  scene.add(cockpit.group);
  const rider = new RiderCamera();
  const sim = new BikeSim(fieldWorld);
  const view = createBikeState();

  const resize = (): void => {
    // Fixed at 1 for tools, so image size and cost never depend on display scaling.
    renderer.setPixelRatio(shotName ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    rider.resize(innerWidth, innerHeight);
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
    sim.goTo(shot.checkpoint ?? 0);
    let counting = !shot.after;
    for (let i = 0, left = shot.steps; left > 0 || !counting; i++) {
      if (i > MAX_SHOT_STEPS) {
        showError(`The screenshot "${shotName}" never reached its moment.`);
        return;
      }
      shot.drive?.(i, controls, sim);
      sim.step(controls, PHYSICS_DT);
      rider.update(sim.current, sim.crashed, PHYSICS_DT);
      if (counting) left--;
      else counting = shot.after!(sim);
    }
    cockpit.update(sim.current, 0, 1);
    if (shot.from) {
      const [x, y, z, lookX, lookY, lookZ] = shot.from;
      rider.camera.position.set(x, y, z);
      rider.camera.lookAt(lookX, lookY, lookZ);
      scene.fog = null;
    } else if (shot.beside) {
      const { x, y, z } = sim.current;
      rider.camera.position.set(x + shot.beside[0], y + shot.beside[1], z + shot.beside[2]);
      rider.camera.lookAt(x, y, z);
    }
    // Same picture every frame; a few frames let the browser show it.
    let frames = 0;
    void renderer.setAnimationLoop(() => {
      renderer.render(scene, rider.camera);
      if (++frames === 4) hooks.ready = true;
    });
    return;
  }

  const input = new Input();
  attachKeyboard(input, window);
  const frameMs = new RollingStats(STATS_SIZE);
  const physicsMs = new RollingStats(STATS_SIZE);
  const cpuMs = new RollingStats(STATS_SIZE);
    const sound = new GameSound();
  const air = { gust: 0, rain: 0, forest: 0 };
  void sound.mixer.preload();
  const loop = new FixedLoop((dt) => {
    const controls = input.step(dt);
    sim.step(controls, dt);
    if (sim.jumped) rider.snap();
  });
  Object.assign(hooks, { loop, frameMs, physicsMs, cpuMs, render: renderer.info.render });

  let overlay: Overlay | null = null;
  {
    const panel = createPanel();
    const checkpointNames = fieldWorld.checkpoints.map((c) => c.name);
    overlay = new Overlay({ loop, input, sim, checkpointNames, frameMs, physicsMs, gpuName: hooks.gpuName });
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.innerHTML = 'Click for sound<br>W throttle · S front brake · Space rear brake · A/D steer · Up/Down lean<br>'
      + 'C checkpoint · R restart · 1 to 7 places on the field · ` hide panels';
    document.body.append(hint);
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
  void renderer.setAnimationLoop((time) => {
    const began = performance.now();
    const elapsed = lastTime < 0 ? 0 : time - lastTime;
    lastTime = time;
    if (elapsed > 0) frameMs.push(elapsed);

    input.pollGamepads(navigator.getGamepads());
    const physicsBegan = performance.now();
    if (loop.advance(elapsed / 1000) > 0) physicsMs.push(performance.now() - physicsBegan);

    sim.interpolate(loop.alpha, view);
    rider.update(view, sim.crashed, elapsed / 1000);
    cockpit.update(view, input.controls.frontBrake, elapsed / 1000);
    sound.update(view, sim, air, false, elapsed / 1000);
    renderer.render(scene, rider.camera);
    cpuMs.push(performance.now() - began);

    overlay?.update(time);
    hooks.ready = true;
  });
}
