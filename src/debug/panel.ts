import GUI from 'lil-gui';
import { config, configRanges } from '../core/config.ts';
import { exportChanges, loadTuning, resetTuning, saveTuning } from '../core/tuning.ts';

const STORAGE_KEY = 'ridgeline-tuning';

function store(text: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, text);
  } catch {
    // Private windows may refuse. The sliders still work until the page closes.
  }
}

function restore(): void {
  try {
    loadTuning(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Same as above.
  }
}

/** One slider for every number in config.ts. Toggle with the ` key. Changes survive a reload. */
export function createPanel(): GUI {
  restore();
  const gui = new GUI({ title: 'Tuning (` to hide)', width: 320 });

  const actions = {
    copy(): void {
      const text = exportChanges();
      if (!text) return say('Nothing changed yet');
      navigator.clipboard.writeText(text).then(() => say('Copied. Paste into config.ts'), () => {
        // Some browsers block copying; showing the text is the next best thing.
        window.prompt('Copy this into src/core/config.ts:', text);
      });
    },
    reset(): void {
      resetTuning();
      store('{}');
      for (const controller of gui.controllersRecursive()) controller.updateDisplay();
      say('Back to config.ts values');
    },
  };
  const copyLabel = 'Copy my changes for config.ts';
  const copyButton = gui.add(actions, 'copy').name(copyLabel);
  gui.add(actions, 'reset').name('Undo all my changes');
  let timer = 0;
  function say(message: string): void {
    copyButton.name(message);
    clearTimeout(timer);
    timer = window.setTimeout(() => copyButton.name(copyLabel), 2000);
  }

  for (const group of Object.keys(config) as (keyof typeof config)[]) {
    const folder = gui.addFolder(group);
    const values = config[group] as Record<string, number>;
    const ranges = configRanges[group] as Record<string, readonly [number, number, number]>;
    for (const key of Object.keys(values)) {
      const [min, max, step] = ranges[key]!;
      folder.add(values, key, min, max, step);
    }
    if (group !== 'comfort') folder.close();
  }
  gui.onFinishChange(() => store(saveTuning()));
  // A button that keeps the focus would be pressed again by Space, the rear brake.
  gui.domElement.addEventListener('click', () => {
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  });
  return gui;
}
