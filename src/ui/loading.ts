/** The loading screen is already in index.html, so it shows before any code has arrived. */
export class Loading {
  private readonly box = document.getElementById('loading');
  private readonly bar = this.box?.querySelector('progress') ?? null;
  private readonly text = this.box?.querySelector('span') ?? null;

  /** `share` from 0 to 1. */
  show(share: number, text: string): void {
    if (this.bar) this.bar.value = share;
    if (this.text && this.text.textContent !== text) this.text.textContent = text;
  }

  done(): void {
    this.box?.classList.add('gone');
    setTimeout(() => this.box?.remove(), 500);
  }

  remove(): void {
    this.box?.remove();
  }
}

/** Fills the page with a message when the game cannot run. */
export function showProblem(title: string, text: string): void {
  document.querySelector('.problem')?.remove();
  const box = document.createElement('div');
  box.className = 'problem';
  box.setAttribute('role', 'alert');
  const [h, p, again] = [document.createElement('h1'), document.createElement('p'), document.createElement('button')];
  h.textContent = title;
  p.textContent = text;
  again.textContent = 'Reload';
  again.onclick = () => location.reload();
  box.append(h, p, again);
  document.body.append(box);
}

/** Null when this browser can draw the game. */
export async function graphicsProblem(): Promise<string | null> {
  try {
    if (navigator.gpu && await navigator.gpu.requestAdapter()) return null;
  } catch {
    // WebGL 2 may still work.
  }
  if (document.createElement('canvas').getContext('webgl2')) return null;
  return 'This browser cannot draw 3D graphics. Use a current Chrome, Edge, Firefox or Safari on a computer, and check that hardware acceleration is switched on in the browser settings.';
}
