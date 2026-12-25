import { graphicsSupported, hooks, showError } from './core/renderer.ts';
import { trailShots } from './debug/trailShots.ts';
import './ui/style.css';

const params = new URLSearchParams(location.search);
window.ridgeline = hooks;

/** Test pages load their own code, so players never download it. */
async function boot(): Promise<void> {
  if (params.has('audio')) return (await import('./debug/audioPage.ts')).audioPage();
  if (params.has('editor')) return (await import('./debug/editorPage.ts')).editorPage();
  if (!graphicsSupported()) {
    return showError('This browser cannot draw 3D graphics. Try the newest Chrome, Edge, Firefox or Safari on a computer.');
  }
  const shot = params.get('shot');
  if (params.has('field') || (shot && !Object.hasOwn(trailShots, shot))) return (await import('./debug/fieldPage.ts')).fieldPage(params);
  if (params.has('custom')) (globalThis as { ridgelineTrail?: unknown }).ridgelineTrail = (await import('./debug/designStore.ts')).readDesign() ?? undefined;
  return (await import('./game/game.ts')).startGame(params);
}

boot().catch((error: unknown) => {
  console.error(error);
  showError('The game could not start its graphics. Update your browser or graphics driver, then reload.');
});
