import { trailShape, type Design, readDesign, storeDesign } from './trailDesign.ts';
import { layout, trailJumps, TRAIL_LENGTH } from '../world/trail.ts';

/** ?editor  Change the bends and jumps on a map, then ride the result. */
export function editorPage(): void {
  const design: Design = readDesign() ?? { layout: layout.map(([l, t]) => [l, t]), jumps: trailJumps.map((j) => ({ ...j })) };
  const page = document.createElement('main');
  page.className = 'editor';
  page.innerHTML = `<canvas width="1800" height="300"></canvas><div><h1>Trail editor</h1>
    <p>Positive turns go left. The lengths must add up to ${TRAIL_LENGTH} m.</p><p class="check"></p>
    <nav><button data-do="ride">Ride it</button> <button data-do="copy">Copy for trail.ts</button> <button data-do="undo">Back to the real trail</button></nav>
    <h2>Bends</h2><table class="bends"></table><h2>Jumps</h2><table class="jumps"></table></div>`;
  document.body.append(page);
  const g = page.querySelector('canvas')!.getContext('2d')!;
  let selected = -1;
  const get = (selector: string): HTMLElement => page.querySelector(selector)!;

  const draw = (): void => {
    const { x, z, problems, starts } = trailShape(design);
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < x.length; i++) { x0 = Math.min(x0, x[i]!); x1 = Math.max(x1, x[i]!); z0 = Math.min(z0, z[i]!); z1 = Math.max(z1, z[i]!); }
    // Lies on its side: the start is on the left, and left turns go up.
    const k = Math.min(1760 / (z1 - z0), 260 / (x1 - x0));
    const at = (i: number): [number, number] => [20 + (z1 - z[i]!) * k, 20 + (x[i]! - x0) * k];
    g.clearRect(0, 0, 1800, 300);
    const colors = ['#e8a33d', '#6fae5a', '#8c6b4c', '#6d83c9'];
    g.lineWidth = 5;
    for (let i = 1; i < x.length; i++) {
      const s = i - 40;
      const mine = selected >= 0 && s >= starts[selected]! && s < (starts[selected + 1] ?? TRAIL_LENGTH);
      g.strokeStyle = mine ? '#fff' : s < 0 || s > TRAIL_LENGTH ? '#555' : colors[s < 600 ? 0 : s < 1200 ? 1 : s < 1900 ? 2 : 3]!;
      g.beginPath(); g.moveTo(...at(i - 1)); g.lineTo(...at(i)); g.stroke();
    }
    g.fillStyle = '#ff5a36';
    for (const j of design.jumps) { g.beginPath(); g.arc(...at(Math.round(Math.min(TRAIL_LENGTH, Math.max(0, j.s))) + 40), 7, 0, 7); g.fill(); }
    get('.check').textContent = problems.length ? problems.join(' ') : 'No problems found.';
    page.querySelector<HTMLButtonElement>('[data-do=ride]')!.disabled = problems.some((p) => p.startsWith('The lengths'));
  };

  const number = (value: number, step: number, change: (v: number) => void, focus?: () => void): HTMLTableCellElement => {
    const cell = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'number'; input.step = String(step); input.value = String(value);
    input.oninput = () => { if (Number.isFinite(input.valueAsNumber)) { change(input.valueAsNumber); draw(); } };
    if (focus) input.onfocus = () => { focus(); draw(); };
    cell.append(input);
    return cell;
  };
  const fill = (): void => {
    const table = (selector: string, heads: string[], rows: HTMLTableCellElement[][]): void => {
      get(selector).replaceChildren(...[heads.map((h) => Object.assign(document.createElement('th'), { textContent: h })), ...rows].map((cells) => {
        const row = document.createElement('tr');
        row.append(...cells);
        return row;
      }));
    };
    table('.bends', ['Length m', 'Turn °'], design.layout.map((piece, i) => {
      const pick = (): void => { selected = i; };
      return [number(piece[0], 5, (v) => { piece[0] = Math.max(1, Math.round(v)); }, pick), number(piece[1], 5, (v) => { piece[1] = v; }, pick)];
    }));
    table('.jumps', ['At m', 'Ramp m', 'Top m', 'Landing m', 'Height m'], design.jumps.map((j) => (['s', 'ramp', 'top', 'landing', 'height'] as const)
      .map((key) => number(j[key], key === 'height' ? 0.1 : 1, (v) => { j[key] = v; }))));
    draw();
  };
  page.addEventListener('click', (event) => {
    const button = event.target as HTMLButtonElement;
    if (button.dataset.do === 'ride') { storeDesign(design); location.search = '?custom&debug'; }
    if (button.dataset.do === 'undo') { storeDesign(null); location.reload(); }
    if (button.dataset.do === 'copy') {
      const text = `LAYOUT = [\n  ${design.layout.map((p) => `[${p.join(', ')}]`).join(', ')},\n];\ntrailJumps = [\n${design.jumps.map((j) => `  { s: ${j.s}, ramp: ${j.ramp}, top: ${j.top}, landing: ${j.landing}, height: ${j.height} },`).join('\n')}\n];`;
      navigator.clipboard.writeText(text).then(() => { button.textContent = 'Copied'; }, () => { window.prompt('Copy this into src/world/trail.ts:', text); });
    }
  });
  fill();
}
