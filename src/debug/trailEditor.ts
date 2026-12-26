import GUI from 'lil-gui';
import type { BikeState } from '../bike/physics.ts';
import { DRAFT_KEY, PIECES, trailPreview, type Piece } from '../world/trail.ts';

/**
 * Open the game with ?editor to change the line of the trail. Pick a piece, move its sliders and
 * watch the map. "Try it" reloads with the new trail. "Copy" gives the text for PIECES in trail.ts.
 */
export function createTrailEditor(state: BikeState): { element: HTMLElement; update: () => void } {
  const pieces: Piece[] = PIECES.map((p) => [...p]);
  const box = document.createElement('div');
  box.className = 'trail-editor';
  const canvas = document.createElement('canvas');
  canvas.width = 260;
  canvas.height = 620;
  const note = document.createElement('p');
  const gui = new GUI({ title: 'Trail editor', container: box, width: 260 });
  const now = { piece: 1, length: 0, turn: 0, slope: 0 };

  let line = trailPreview(pieces);
  const shape = { minX: 0, minZ: 0, scale: 1 };
  const draw = (): void => {
    const c = canvas.getContext('2d')!;
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of line) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    shape.minX = minX;
    shape.minZ = minZ;
    shape.scale = Math.min(230 / Math.max(1, maxX - minX), 590 / Math.max(1, maxZ - minZ));
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.lineWidth = 2;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      c.strokeStyle = b.piece === now.piece - 1 ? '#ff7a2b' : '#d8dde2';
      c.beginPath();
      c.moveTo(15 + (a.x - minX) * shape.scale, 15 + (a.z - minZ) * shape.scale);
      c.lineTo(15 + (b.x - minX) * shape.scale, 15 + (b.z - minZ) * shape.scale);
      c.stroke();
    }
    const start = pieces.slice(0, now.piece - 1).reduce((sum, p) => sum + p[0], 0);
    const drop = pieces.reduce((sum, p) => sum - p[0] * p[2] / 100, 0);
    const radius = now.turn ? Math.abs(now.length / (now.turn * Math.PI / 180)).toFixed(0) + ' m radius' : 'straight';
    note.textContent = `${start} to ${start + now.length} m, ${radius}. Whole trail drops ${drop.toFixed(0)} m.`;
  };
  const pick = (): void => {
    [now.length, now.turn, now.slope] = pieces[now.piece - 1]!;
    for (const controller of gui.controllers) controller.updateDisplay();
    draw();
  };
  const change = (): void => {
    const i = now.piece - 1;
    // The trail stays 2500 m long: the next piece gives or takes the difference.
    const other = pieces[i + 1] ?? pieces[i - 1]!;
    const difference = Math.min(now.length - pieces[i]![0], other[0] - 10);
    now.length = pieces[i]![0] + difference;
    other[0] -= difference;
    pieces[i] = [now.length, now.turn, now.slope];
    line = trailPreview(pieces);
    draw();
  };
  gui.add(now, 'piece', 1, pieces.length, 1).onChange(pick);
  gui.add(now, 'length', 10, 150, 1).onChange(change);
  gui.add(now, 'turn', -110, 110, 1).name('turn (right is +)').onChange(change);
  gui.add(now, 'slope', -20, 5, 0.5).name('slope %').onChange(change);
  const copy = gui.add({ copy(): void {
    const text = pieces.map((p) => `[${p.join(', ')}]`).join(', ');
    navigator.clipboard.writeText(text).then(() => copy.name('Copied'), () => { window.prompt('Copy this into PIECES in src/world/trail.ts:', text); });
  } }, 'copy').name('Copy for trail.ts');
  gui.add({ try(): void { localStorage.setItem(DRAFT_KEY, JSON.stringify(pieces)); location.reload(); } }, 'try').name('Try it (reloads)');
  gui.add({ drop(): void { localStorage.removeItem(DRAFT_KEY); location.reload(); } }, 'drop').name('Throw my changes away');
  const dot = document.createElement('i');
  const map = document.createElement('div');
  map.className = 'trail-map';
  map.append(canvas, dot);
  box.append(note, map);
  pick();
  return {
    element: box,
    update: () => { dot.style.transform = `translate(${15 + (state.x - shape.minX) * shape.scale}px, ${15 + (state.z - shape.minZ) * shape.scale}px)`; },
  };
}
