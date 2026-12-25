import type { MountainScene } from '../world/mountainScene.ts';
import { SECTIONS } from '../world/trail.ts';
import { mountainWorld } from '../world/mountain.ts';
import { forced, presets, type PresetName } from '../weather/weather.ts';
import { Overlay, type OverlaySources } from './overlay.ts';
import { createPanel } from './panel.ts';

/** ?debug  Tuning panel, live numbers, and keys that jump along the trail and force the weather. */
export class TrailTools {
  private readonly overlay: Overlay;

  constructor(sources: Omit<OverlaySources, 'checkpointNames'> & { scene: MountainScene; jumped: () => void }) {
    const { sim, scene, jumped } = sources;
    const panel = createPanel();
    this.overlay = new Overlay({ ...sources, checkpointNames: mountainWorld.checkpoints.map((c) => c.name) });
    const names = Object.keys(presets) as PresetName[];
    const note = document.createElement('div');
    note.className = 'hint';
    const write = (): void => {
      note.innerHTML = `1 to 4: ${SECTIONS.map((s) => s.name).join(', ')}<br>5 to 9: weather ${names.join(', ')} · 0: normal weather (now ${forced.name ?? 'normal'})<br>`
        + 'L: lightning · ` hide panels · <a href="?editor">trail editor</a>';
    };
    write();
    document.body.append(note);
    addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === 'Backquote') for (const e of [panel.domElement, this.overlay.element, note]) e.hidden = !e.hidden;
      if (event.code === 'KeyL') scene.lightning.strike(500);
      const digit = /^Digit(\d)$/.exec(event.code);
      if (!digit) return;
      const n = Number(digit[1]);
      if (n >= 1 && n <= 4) {
        sim.goTo(Math.round(SECTIONS[n - 1]!.from / 250));
        jumped();
      } else {
        forced.name = n === 0 ? null : names[n - 5]!;
        write();
      }
    });
  }

  update(now: number): void {
    this.overlay.update(now);
  }
}
