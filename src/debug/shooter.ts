import type { WebGPURenderer } from 'three/webgpu';
import { BikeSim } from '../bike/physics.ts';
import { PHYSICS_DT } from '../core/config.ts';
import { createControls } from '../core/input.ts';
import type { RiderCamera } from '../view/camera.ts';
import type { Cockpit } from '../view/cockpit.ts';
import { look } from '../view/look.ts';
import type { Stage } from '../view/stage.ts';
import { courseWorld } from '../world/course.ts';
import { createShotPilot, MAX_SHOT_STEPS, shots } from './shots.ts';

/** Enough for the smoothing over time to settle: twice its pattern of 32. */
const SETTLE_FRAMES = 64;
/** The dark-corner effect repeats after 12 frames. Starting on the same beat gives the same picture. */
const BEAT = 12;

/** Makes the function that takes screenshots. Each starts from scratch, so their order cannot matter. */
export function createShooter(renderer: WebGPURenderer, stage: Stage, rider: RiderCamera, cockpit: Cockpit): (name: string) => Promise<void> {
  const eachFrame = (draw: () => boolean): Promise<void> => new Promise((resolve, reject) => {
    void renderer.setAnimationLoop(() => {
      try {
        if (!draw()) return;
        void renderer.setAnimationLoop(null);
        resolve();
      } catch (error) {
        void renderer.setAnimationLoop(null);
        reject(error as Error);
      }
    });
  });

  return async (name) => {
    const shot = Object.hasOwn(shots, name) ? shots[name] : undefined;
    if (!shot) throw new Error(`No screenshot called "${name}". Try: ${Object.keys(shots).join(', ')}`);
    const sim = new BikeSim(courseWorld);
    const controls = createControls();
    const pilot = createShotPilot();
    sim.goTo(shot.checkpoint ?? 0);
    stage.reset();
    rider.reset();
    look.time.value = 0;
    for (let i = 0, after = 0; after <= (shot.steps ?? 0); i++) {
      if (i > MAX_SHOT_STEPS) throw new Error(`The screenshot "${name}" never reached its moment.`);
      stage.weather.step(sim, PHYSICS_DT);
      pilot.drive(sim, controls);
      if (pilot.at.s >= shot.until) after++;
      shot.drive?.(i, controls, sim);
      if (shot.wipe && after === 1) stage.visor.wipe();
      sim.step(controls, PHYSICS_DT);
      stage.visor.step(sim.current, sim.surfaceName, sim.grounded, stage.weather.now, PHYSICS_DT);
      rider.update(sim.current, sim.crashed, PHYSICS_DT);
      // Rain and dust follow the wind of this moment, not of the last picture.
      stage.weather.apply(stage.sky, stage.headlight);
      stage.follow(sim.current, sim.surfaceName, sim.grounded, PHYSICS_DT);
    }
    cockpit.reset(sim.current);
    cockpit.update(sim.current, 0);
    cockpit.group.visible = !shot.from;
    if (shot.from) {
      const [x, y, z, lookX, lookY, lookZ] = shot.from;
      rider.camera.position.set(x, y, z);
      rider.camera.lookAt(lookX, lookY, lookZ);
    }
    rider.camera.updateMatrixWorld();
    stage.resize();
    // First the ground, then a clean start for everything that remembers earlier frames.
    await eachFrame(() => {
      stage.render(0);
      return stage.complete && renderer.info.frame % BEAT === 0;
    });
    stage.post.restart();
    let drawn = 0;
    await eachFrame(() => {
      stage.render(0);
      return ++drawn === SETTLE_FRAMES;
    });
  };
}
