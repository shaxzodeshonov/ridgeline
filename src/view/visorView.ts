import { CanvasTexture, LinearFilter, SRGBColorSpace, type Node } from 'three/webgpu';
import { Fn, float, mix, screenUV, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import type { Visor } from '../weather/visor.ts';
import { look } from './look.ts';

const WIDTH = 640;
const HEIGHT = 360;

/** Draws dirt and water on the visor. The dirt is a small picture that changes only when something lands. */
export class VisorView {
  private readonly context: CanvasRenderingContext2D;
  private readonly picture: CanvasTexture;
  private readonly water = uniform(0);
  private readonly sweep = uniform(1);
  private readonly aspect = uniform(16 / 9);
  private rng = new Rng(9);
  private drawn = 1;
  private dirty = true;
  private wash = 0;

  private readonly visor: Visor;

  constructor(visor: Visor) {
    this.visor = visor;
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    // Drawn by the processor: on the graphics chip every new kind of brush stopped the game for 0.1 s.
    this.context = canvas.getContext('2d', { willReadFrequently: true })!;
    this.picture = new CanvasTexture(canvas);
    this.picture.colorSpace = SRGBColorSpace;
    this.picture.generateMipmaps = false;
    this.picture.minFilter = LinearFilter;
    visor.onSplat = (x, y, size, muddy) => this.splat(x, y, size, muddy);
  }

  clear(): void {
    this.context.clearRect(0, 0, WIDTH, HEIGHT);
    this.dirty = true;
    this.drawn = 1;
    this.wash = 0;
    this.rng = new Rng(9);
  }

  private splat(x: number, y: number, size: number, muddy: number): void {
    const { context: c, rng } = this;
    const [px, py, r] = [x * WIDTH, y * HEIGHT, size * HEIGHT];
    const shade = rng.range(0.8, 1.2);
    const alpha = muddy > 0.5 ? rng.range(0.75, 0.97) : 0.3;
    const color = muddy > 0.5 ? `${92 * shade | 0},${66 * shade | 0},${45 * shade | 0}` : `${150 * shade | 0},${122 * shade | 0},${96 * shade | 0}`;
    c.globalCompositeOperation = 'source-over';
    // A ragged blob with a few drops thrown further out.
    const drops = 5 + Math.floor(rng.range(0, 5));
    for (let i = 0; i <= drops; i++) {
      const a = rng.range(0, Math.PI * 2);
      const out = i === 0 ? 0 : r * rng.range(0.3, i < 4 ? 0.8 : 2);
      const size2 = i === 0 ? r : r * rng.range(0.15, i < 4 ? 0.7 : 0.3);
      const [cx, cy] = [px + Math.cos(a) * out, py + Math.sin(a) * out];
      const soft = c.createRadialGradient(cx, cy, size2 * 0.45, cx, cy, size2);
      soft.addColorStop(0, `rgba(${color},${alpha})`);
      soft.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = soft;
      c.beginPath();
      c.arc(cx, cy, size2, 0, Math.PI * 2);
      c.fill();
    }
    this.dirty = true;
  }

  /** Once per frame. */
  update(seconds: number, aspect: number): void {
    const { visor, context: c } = this;
    this.water.value = visor.water;
    this.sweep.value = visor.sweep;
    this.aspect.value = aspect;
    if (visor.sweep < this.drawn) this.drawn = 0;
    if (visor.sweep > this.drawn) {
      // The glove takes the dirt with it, but leaves thin streaks.
      const [from, to] = [this.drawn * 1.3 - 0.15, visor.sweep * 1.3 - 0.15];
      c.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 24; i++) {
        c.fillStyle = `rgba(0,0,0,${i % 7 === 3 ? 0.7 : 0.96})`;
        c.fillRect(from * WIDTH - 6, (i / 24) * HEIGHT, (to - from) * WIDTH + 12, HEIGHT / 24 + 1);
      }
      this.drawn = visor.sweep;
      this.dirty = true;
    }
    // Rain washes in small steps, so the picture is not sent every frame.
    this.wash += seconds * look.rain.value * config.visor.washPerSecond;
    if (this.wash > 0.02) {
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = `rgba(0,0,0,${this.wash})`;
      c.fillRect(0, 0, WIDTH, HEIGHT);
      this.wash = 0;
      this.dirty = true;
    }
    if (this.dirty) this.picture.needsUpdate = true;
    this.dirty = false;
  }

  /** How far drops bend the view at this point of the screen. */
  readonly bend = Fn(() => {
    const layer = (scale: number, speed: number, seed: number): Node<'vec2'> => {
      const p = screenUV.mul(vec2(this.aspect.mul(scale), scale)).add(seed).toVar();
      const cell = p.floor().toVar();
      const random = (k: number): Node<'float'> => cell.dot(vec2(127.1 + k, 311.7 - k * 3)).sin().mul(43758.5453).fract();
      const phase = look.time.mul(speed).add(random(1)).fract().toVar();
      const middle = vec2(random(2), random(3).add(phase.mul(0.25))).sub(vec2(0.5, 0.62)).mul(0.55);
      const from = p.fract().sub(0.5).sub(middle).toVar();
      const size = random(4).mul(0.17).add(0.13).mul(smoothstep(0, 0.08, phase)).mul(smoothstep(1, 0.6, phase)).add(0.001);
      // Bends most half way out and not at all at the rim, so drops have no hard rings.
      const r = from.length().div(size).min(1);
      const inside = r.mul(r).oneMinus().mul(this.water.mul(0.62).step(random(5).max(0.001)));
      return from.div(size).mul(inside).mul(0.16 / Math.sqrt(scale / 7));
    };
    // Behind the glove there is no water left.
    const cleaned = this.sweep.lessThan(1).and(screenUV.x.lessThan(this.sweep.mul(1.3).sub(0.15)));
    const bend = layer(7, 0.21, 0).add(layer(17, 0.34, 31.7));
    return cleaned.select(vec2(0), bend);
  });

  /** Puts dirt, the glove and the helmet edge over a picture. */
  cover(image: Node<'vec3'>): Node<'vec3'> {
    const dirt = texture(this.picture, vec2(screenUV.x, screenUV.y.oneMinus()));
    const light = look.fogColor.mul(1.5).add(look.sunColor.mul(0.03)).add(0.004).add(vec3(0.3).mul(look.flash));
    const dirty = mix(image, dirt.rgb.mul(light), dirt.a.mul(0.96));
    // The back of the glove, close to the eyes and out of focus.
    const across = this.sweep.mul(1.3).sub(0.15);
    const hand = vec2(screenUV.x.sub(across).add(screenUV.y.sub(0.5).mul(0.25)).mul(this.aspect), screenUV.y.sub(0.45).mul(0.42));
    const glove = smoothstep(0.24, 0.15, hand.length()).mul(this.sweep.lessThan(1).select(float(1), float(0)));
    const cloth = vec3(0.05, 0.053, 0.06).mul(light).mul(hand.y.mul(60).sin().mul(0.25).add(1));
    const covered = mix(dirty, cloth, glove);
    // The dark rim of the helmet opening, only in the corners.
    const c = screenUV.sub(0.5).mul(2).abs();
    const rim = smoothstep(1.46, 1.72, c.x.pow(3).add(c.y.pow(3)));
    return mix(covered, vec3(0.004), rim.mul(0.94));
  }
}
