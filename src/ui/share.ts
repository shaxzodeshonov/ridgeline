import { clock } from '../game/run.ts';

/** Copies the screen and writes the time on it. */
export function drawFinishPicture(screen: HTMLCanvasElement, time: number, crashes: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const c = canvas.getContext('2d')!;
  const scale = Math.max(1200 / screen.width, 630 / screen.height);
  c.drawImage(screen, (1200 - screen.width * scale) / 2, (630 - screen.height * scale) / 2, screen.width * scale, screen.height * scale);
  const shade = c.createLinearGradient(0, 250, 0, 630);
  shade.addColorStop(0, 'rgba(10,12,15,0)');
  shade.addColorStop(1, 'rgba(10,12,15,0.9)');
  c.fillStyle = shade;
  c.fillRect(0, 0, 1200, 630);
  c.fillStyle = '#ff7a2b';
  c.font = 'italic 900 44px system-ui, sans-serif';
  c.fillText('RIDGELINE', 60, 440);
  c.fillStyle = '#fff';
  c.font = 'italic 900 130px system-ui, sans-serif';
  c.fillText(clock(time, 2), 54, 556);
  c.font = '500 28px system-ui, sans-serif';
  c.fillText(crashes === 0 ? '2.5 km without a crash' : `2.5 km, ${crashes} ${crashes === 1 ? 'crash' : 'crashes'}`, 60, 600);
  return canvas;
}

/** Downloads the picture. Returns what to tell the player. */
export async function savePicture(canvas: HTMLCanvasElement | null, time: number): Promise<string> {
  if (!canvas) return 'The picture could not be made.';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return 'The picture could not be made.';
  const file = new File([blob], `ridgeline-${clock(time, 2).replace(/[:.]/g, '-')}.png`, { type: 'image/png' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'Saved to your downloads.';
}
