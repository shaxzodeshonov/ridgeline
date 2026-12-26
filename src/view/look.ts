import { Color, Vector2, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';

/**
 * Values every material shares. The weather changes them; nothing else does.
 * `time` is our own clock, so screenshots repeat exactly.
 */
export const look = {
  time: uniform(0),
  /** From the ground towards the sun. */
  sunDirection: uniform(new Vector3(0, 1, 0)),
  sunColor: uniform(new Color(1, 1, 1)),
  /** Multiplies the photographed sky. */
  skyTint: uniform(new Color(1, 1, 1)),
  /** 0 = the photographed sky, 1 = all cloud. */
  cloud: uniform(0),
  cloudColor: uniform(new Color(0.5, 0.52, 0.55)),
  fogColor: uniform(new Color(0.6, 0.6, 0.65)),
  /** Colour of the fog when looking towards the sun. */
  fogGlow: uniform(new Color(1, 0.7, 0.4)),
  fogDensity: uniform(0.001),
  /** 0 dry, 1 soaked. */
  wetness: uniform(0),
  /** 0 to 1: how hard it rains, for ripples in puddles. */
  rain: uniform(0),
  /** Wind along x and z, in m/s. */
  wind: uniform(new Vector2(1, 0)),
  /** Light from a lightning bolt, 0 to 1. */
  flash: uniform(0),
  exposure: uniform(1),
  /** The headlight: where it is, where it points, 0 to 1. */
  lampPosition: uniform(new Vector3()),
  lampDirection: uniform(new Vector3(0, 0, -1)),
  lampPower: uniform(0),
};
