import type { BikeSim, BikeState } from '../bike/physics.ts';
import type { Input } from '../core/input.ts';
import type { FixedLoop } from '../core/loop.ts';
import type { RollingStats } from '../core/stats.ts';
import type { RiderCamera } from '../view/camera.ts';
import type { Stage } from '../view/stage.ts';
import { courseWorld } from '../world/course.ts';
import { Overlay } from './overlay.ts';
import { createPanel } from './panel.ts';
import { createTrailEditor } from './trailEditor.ts';

export interface DebugParts {
  sim: BikeSim; view: BikeState; stage: Stage; rider: RiderCamera; loop: FixedLoop; input: Input;
  frameMs: RollingStats; physicsMs: RollingStats; gpuName: string;
}
const WEATHERS = ['follows the trail', 'ridge', 'forest', 'mud', 'night'];

/** Open the game with ?debug: free riding with sliders, numbers, jumps to every place and forced weather. */
export function startDebugMode({ sim, view, stage, rider, loop, input, frameMs, physicsMs, gpuName }: DebugParts): (time: number) => void {
  const panel = createPanel();
  const checkpointNames = courseWorld.checkpoints.map((c) => c.name);
  const overlay = new Overlay({ loop, input, sim, checkpointNames, frameMs, physicsMs, gpuName });
  const hint = document.createElement('div');
  hint.className = 'hint';
  const describe = (): void => {
    hint.innerHTML = 'W throttle · S front brake · Space rear brake · A/D steer · Up/Down lean<br>F wipe · C checkpoint · R restart<br>'
      + `1 to 9 and 0 jump to a place · T weather: ${WEATHERS[stage.weather.forced + 1]} · \` hide panels`;
  };
  describe();
  document.body.append(hint);
  const elements = [panel.domElement, overlay.element, hint];
  if (new URLSearchParams(location.search).has('editor')) {
    const editor = createTrailEditor(view);
    document.body.append(editor.element);
    setInterval(editor.update, 200);
    hint.hidden = overlay.element.hidden = true;
    elements.splice(1, 2, editor.element);
  }
  addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Backquote') for (const element of elements) element.hidden = !element.hidden;
    if (event.code === 'KeyT') {
      stage.weather.forced = stage.weather.forced >= 3 ? -1 : stage.weather.forced + 1;
      describe();
    }
    const place = /^Digit([0-9])$/.exec(event.code);
    if (!place) return;
    sim.goTo((Number(place[1]) + 9) % 10);
    rider.snap();
  });
  return (time) => overlay.update(time);
}
