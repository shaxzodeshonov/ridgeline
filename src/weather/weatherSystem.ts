import type { SpotLight } from 'three/webgpu';
import type { BikeSim } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { look } from '../view/look.ts';
import type { Sky } from '../view/sky.ts';
import { createTrailPoint, toTrail, trailHeading } from '../world/trail.ts';
import { createWeather, weatherAt, wetGrip, windNow } from './weather.ts';

/** Moves the weather along the trail and hands it to the light, the bike and the sound. */
export class WeatherSystem {
  readonly now = createWeather();
  /** Debug: -1 follows the trail, 0 to 3 forces one section's weather. */
  forced = -1;
  /** Called when lightning strikes, with its distance in metres and its direction. */
  onLightning: ((distance: number, angle: number) => void) | null = null;
  s = 0;
  private readonly point = createTrailPoint();
  private rng = new Rng(77);
  private untilStrike = 4;
  private flashAge = 10;
  private flashPower = 0;
  private time = 0;

  /** Back to the start of a ride. */
  reset(): void {
    this.s = 0;
    this.time = 0;
    this.rng = new Rng(77);
    this.untilStrike = 4;
    this.flashAge = 10;
  }

  /** Before every physics step. */
  step(sim: BikeSim, dt: number): void {
    this.time += dt;
    const { x, z } = sim.current;
    toTrail(x, z, this.point);
    if (this.point.near) this.s = this.point.s;
    weatherAt(this.s, this.now, this.forced);
    const wind = windNow(this.now, this.time);
    const h = trailHeading(this.s);
    sim.conditions.grip = wetGrip(this.now);
    sim.conditions.windX = Math.cos(h) * wind;
    sim.conditions.windZ = -Math.sin(h) * wind;
    this.strike(dt);
  }

  private strike(dt: number): void {
    this.flashAge += dt;
    this.untilStrike -= dt * this.now.lightning;
    if (this.untilStrike > 0) return;
    const w = config.weather;
    this.untilStrike = this.rng.range(w.lightningSeconds * 0.4, w.lightningSeconds * 1.6);
    const distance = this.rng.range(250, 2200);
    this.flashAge = 0;
    this.flashPower = Math.min(1, 1.15 - distance / 2600);
    // Somewhere ahead, so the rider sees it.
    this.onLightning?.(distance, trailHeading(this.s) + this.rng.range(-0.8, 0.8));
  }

  /** Brightness of the current bolt: two quick flickers and a fade. */
  private get flash(): number {
    const t = this.flashAge;
    if (t > 0.9) return 0;
    const flicker = t < 0.06 ? 1 : t < 0.12 ? 0.15 : t < 0.2 ? 0.8 : 0.5;
    return this.flashPower * flicker * Math.exp(-Math.max(0, t - 0.2) * 7);
  }

  /** Once per frame. */
  apply(sky: Sky, headlight: SpotLight): void {
    const w = this.now;
    look.sunColor.value.setRGB(w.sunR * w.sun, w.sunG * w.sun, w.sunB * w.sun);
    const flash = this.flash;
    // The bolt lights the land from above, with hard shadows.
    sky.sun.color.setRGB(w.sunR * w.sun + flash * 5, w.sunG * w.sun + flash * 6, w.sunB * w.sun + flash * 8);
    look.skyTint.value.setRGB(w.skyR, w.skyG, w.skyB);
    look.cloud.value = w.cloud;
    look.cloudColor.value.setRGB(w.cloudR, w.cloudG, w.cloudB);
    look.fogDensity.value = w.fog * config.weather.fog;
    look.fogColor.value.setRGB(w.fogR, w.fogG, w.fogB);
    look.fogGlow.value.setRGB(w.glowR, w.glowG, w.glowB);
    look.wetness.value = w.wetness;
    look.rain.value = w.rain;
    look.flash.value = flash;
    look.exposure.value = w.exposure * config.picture.exposure;
    const wind = windNow(w, this.time);
    const h = trailHeading(this.s);
    look.wind.value.set(Math.cos(h) * wind, -Math.sin(h) * wind);
    sky.fill.intensity = w.fill;
    headlight.intensity = w.headlight * config.weather.headlight;
    look.lampPower.value = w.headlight;
    headlight.getWorldPosition(look.lampPosition.value);
    headlight.target.getWorldPosition(look.lampDirection.value).sub(look.lampPosition.value).normalize();
  }
}
