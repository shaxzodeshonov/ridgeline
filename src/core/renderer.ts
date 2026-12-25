import { WebGPURenderer } from 'three/webgpu';
import type { RidgelineHooks } from '../debug/hooks.ts';

export const hooks: RidgelineHooks = { ready: false, error: null, gpuName: 'unknown', freezes: [] };

export function showError(message: string): void {
  hooks.error = message;
  document.querySelector('.error')?.remove();
  const box = document.createElement('div');
  box.className = 'error';
  box.setAttribute('role', 'alert');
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
  if (info) return `${info.description || [info.vendor, info.architecture].filter(Boolean).join(' ') || 'unknown'} (WebGPU)`;
  if (backend.gl) {
    const extension = backend.gl.getExtension('WEBGL_debug_renderer_info');
    const name = extension ? backend.gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'unknown';
    return `${String(name)} (WebGL 2)`;
  }
  return 'unknown';
}

/** Neither kind of graphics works on some old or locked-down computers. */
export function graphicsSupported(): boolean {
  return 'gpu' in navigator || document.createElement('canvas').getContext('webgl2') !== null;
}

export async function createRenderer(options: { webgl: boolean; timing: boolean; antialias: boolean }): Promise<WebGPURenderer> {
  const renderer = new WebGPURenderer({
    antialias: options.antialias, powerPreference: 'high-performance', forceWebGL: options.webgl, trackTimestamp: options.timing,
  });
  await renderer.init();
  hooks.gpuName = describeGpu(renderer);
  renderer.onDeviceLost = () => showError('The graphics driver was reset. Reload the page to continue.');
  document.body.prepend(renderer.domElement);
  return renderer;
}
