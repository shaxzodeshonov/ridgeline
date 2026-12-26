import { buildPatch, buildTile, type SmallData, type TileData } from './terrainTile.ts';

/** Builds ground in the background, so the game never stops for it. */
export type TileJob = { kind: 'tile'; id: number; x: number; z: number; size: number } | { kind: 'patch'; id: number; x: number; z: number };
export type TileResult = { kind: 'tile'; id: number; tile: TileData } | { kind: 'patch'; id: number; patch: SmallData };

const scope = self as unknown as { onmessage: (event: MessageEvent<TileJob>) => void; postMessage: (message: unknown, transfer: Transferable[]) => void };
scope.onmessage = ({ data }) => {
  if (data.kind === 'tile') {
    const tile = buildTile(data.x, data.z, data.size);
    scope.postMessage({ kind: 'tile', id: data.id, tile } satisfies TileResult,
      [tile.position.buffer, tile.normal.buffer, tile.layersA.buffer, tile.layersB.buffer]);
  } else {
    const patch = buildPatch(data.x, data.z);
    scope.postMessage({ kind: 'patch', id: data.id, patch } satisfies TileResult, Object.values(patch).map((a) => a.buffer));
  }
};
