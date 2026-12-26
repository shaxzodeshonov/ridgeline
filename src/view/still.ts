import { Fn, positionPrevious } from 'three/tsl';
import type { Node } from 'three/webgpu';

/**
 * Use for every positionNode of things that stand still in the world. Without it three.js compares the
 * new place with the raw shape, sees a huge movement, and motion blur smears it across the screen.
 */
export const still = (place: () => Node<'vec3'>): Node<'vec3'> => Fn(() => {
  const at = place().toVar();
  positionPrevious.assign(at);
  return at;
})();
