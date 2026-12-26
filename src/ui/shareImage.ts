import { clock } from '../game/run.ts';
import { lineX, lineZ, SAMPLES } from '../world/trail.ts';

/** A picture with your time and the shape of the trail, ready to post. */
export async function shareImage(picture: HTMLCanvasElement | null, time: number, crashes: number, phone: boolean): Promise<void> {
  const [w, h] = [1200, 630];
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#171a1d';
  g.fillRect(0, 0, w, h);
  if (picture) {
    const scale = Math.max(w / picture.width, h / picture.height);
    g.drawImage(picture, (w - picture.width * scale) / 2, (h - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
  }
  const shade = g.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgb(12 14 16 / 0.86)'); shade.addColorStop(1, 'rgb(12 14 16 / 0.25)');
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  // The trail, turned on its side.
  let left = Infinity; let right = -Infinity;
  for (let i = 0; i < SAMPLES; i++) { left = Math.min(left, lineX[i]!); right = Math.max(right, lineX[i]!); }
  const long = lineZ[0]! - lineZ[SAMPLES - 1]!;
  g.strokeStyle = '#ff8a3c'; g.lineWidth = 5; g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < SAMPLES; i += 4) g.lineTo(70 + ((lineZ[0]! - lineZ[i]!) / long) * 1060, 520 + ((lineX[i]! - left) / (right - left) - 0.5) * 110);
  g.stroke();
  g.fillStyle = '#f4f2ee';
  g.font = '600 34px system-ui, sans-serif'; g.fillText('Ridgeline', 70, 100);
  g.font = '700 150px system-ui, sans-serif'; g.fillText(clock(time), 62, 270);
  g.font = '400 32px system-ui, sans-serif';
  g.fillText(`2.5 km down the mountain, ${crashes === 0 ? 'no crashes' : crashes === 1 ? '1 crash' : `${crashes} crashes`}`, 70, 335);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const name = `ridgeline-${clock(time).replace(/[:.]/g, '-')}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (phone && navigator.canShare?.({ files: [file] })) {
    // Closing the share sheet counts as an error there, but not here.
    await navigator.share({ files: [file] }).catch(() => undefined);
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
