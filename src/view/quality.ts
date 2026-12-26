import type { ShadowQuality } from '../weather/sky.ts';
import type { PlantQuality } from '../world/vegetation.ts';

export const PRESETS = ['low', 'medium', 'high'] as const;
export type Preset = (typeof PRESETS)[number];
export interface Quality {
  shadows: ShadowQuality;
  plants: PlantQuality;
  rain: number;
  /** Second ground texture that hides repeats. */
  detailedGround: boolean;
  /** Shading in corners and under things. */
  occlusion: boolean;
  bloom: boolean;
  /** Smooth edges from several frames; otherwise each frame by itself. */
  temporal: boolean;
  /** Most pixels per screen pixel. */
  sharpness: number;
}
/** Low, made lighter still. Phones have small screens, so the missing grass and pixels show less. */
export const phoneQuality = (q: Quality): Quality => ({ ...q, plants: { ...q.plants, grass: 0.22, middle: 50 }, rain: 600, sharpness: 0.75 });

export const QUALITY: Record<Preset, Quality> = {
  low: { shadows: 'off', plants: { grass: 0.35, near: 0, middle: 70, treeShadows: false }, rain: 900, detailedGround: false, occlusion: false, bloom: false, temporal: false, sharpness: 0.8 },
  medium: { shadows: 'one', plants: { grass: 0.7, near: 45, middle: 110, treeShadows: true }, rain: 1800, detailedGround: true, occlusion: false, bloom: true, temporal: false, sharpness: 1 },
  high: { shadows: 'three', plants: { grass: 1, near: 60, middle: 150, treeShadows: true }, rain: 3200, detailedGround: true, occlusion: true, bloom: true, temporal: true, sharpness: 1 },
};
