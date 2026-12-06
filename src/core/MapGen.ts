import type { TerrainType } from '../data/terrain.ts';

export const MAP_COLS = 24;
export const MAP_ROWS = 28;
export const GATE_X = 12;
export const GATE_Y = 27;
export const START_X = 12;
export const START_Y = 26;
export const BOSS_X = 12;
export const BOSS_Y = 2;

export type ZoneId = 1 | 2 | 3;

export type TileProp =
  | 'tree'
  | 'bush'
  | 'boulder'
  | 'crate'
  | 'chest'
  | 'barrel'
  | 'pillar'
  | 'altar'
  | 'bonfire'
  | 'mushroom'
  | 'crystal';

export interface MapTile {
  x: number;
  y: number;
  zone: ZoneId;
  terrain: TerrainType;
  passes: number;
  explored: boolean;
  visible: boolean;
  prop?: TileProp;
}

export function zoneForRow(y: number): ZoneId {
  if (y >= 18) return 1;
  if (y >= 9) return 2;
  return 3;
}

/**
 * Carves a continuous 4-connected east-west river from col 0 to col MAP_COLS-1,
 * placing Wooden Bridges (`river_bridge`) at the given columns.
 */
function carveContinuousRiver(
  grid: MapTile[][],
  rowAtCol: (x: number) => number,
  bridgeCols: readonly number[]
): void {
  const bridgeSet = new Set(bridgeCols);
  let prevY = rowAtCol(0);

  for (let x = 0; x < MAP_COLS; x++) {
    const targetY = rowAtCol(x);
    // Step vertically first at x to guarantee strict 4-neighbor water continuity (no diagonal gaps)
    if (targetY !== prevY) {
      const step = targetY > prevY ? 1 : -1;
      for (let y = prevY; y !== targetY; y += step) {
        const cur = grid[y][x];
        if (cur.terrain !== 'river_bridge') {
          cur.terrain = 'river';
          cur.prop = undefined;
        }
      }
    }
    const cell = grid[targetY][x];
    cell.terrain = bridgeSet.has(x) ? 'river_bridge' : 'river';
    cell.prop = undefined;
    prevY = targetY;
  }
}

export function generateWorldMap(): MapTile[][] {
  const grid: MapTile[][] = [];

  for (let y = 0; y < MAP_ROWS; y++) {
    const row: MapTile[] = [];
    const zone = zoneForRow(y);
    for (let x = 0; x < MAP_COLS; x++) {
      let terrain: TerrainType = 'forest';
      let prop: TileProp | undefined;

      const hash = (x * 73 + y * 139 + x * y * 17) % 100;
      const nearGate = Math.abs(x - GATE_X) + Math.abs(y - GATE_Y) <= 3;

      if (y === GATE_Y) {
        terrain = x === GATE_X ? 'gate' : 'wall';
      } else if (x === BOSS_X && y === BOSS_Y) {
        terrain = 'crater';
        prop = 'altar';
      } else if ((x === 12 && y === 18) || (x === 12 && y === 9)) {
        terrain = 'waystation';
        prop = 'bonfire';
      } else if (x === START_X && y === START_Y) {
        terrain = 'trail';
      } else if (x === 12 && y === 25) {
        terrain = 'forest';
      } else if (x === 12 && y === 24) {
        terrain = 'salvage';
        prop = 'chest';
      } else if (nearGate) {
        // Strict clearance around Gate (12, 27): keep open ground & starter road clear
        terrain = x === 12 ? 'trail' : 'forest';
      } else if (zone === 1) {
        if (hash < 12) terrain = 'mud';
        else if (hash < 21) terrain = 'roots';
        else if (hash < 27 && x !== 12) {
          terrain = 'salvage';
          prop = 'chest';
        } else {
          terrain = 'forest';
          if (hash > 80 && x !== 12) prop = 'tree';
          else if (hash > 68 && x !== 12) prop = 'bush';
        }
      } else if (zone === 2) {
        if (hash < 24) terrain = 'mud';
        else if (hash < 48) {
          terrain = 'spore';
          if (hash % 3 === 0) prop = 'mushroom';
        } else if (hash < 58) terrain = 'roots';
        else if (hash < 63 && x !== 12) {
          terrain = 'salvage';
          prop = 'crate';
        } else {
          terrain = 'forest';
          if (hash > 81 && x !== 12) prop = 'tree';
          else if (hash > 71 && x !== 12) prop = 'boulder';
        }
      } else {
        if (hash < 42) {
          terrain = 'spore';
          if (hash % 2 === 0) prop = 'crystal';
        } else if (hash < 60) terrain = 'mud';
        else if (hash < 65 && x !== 12) {
          terrain = 'salvage';
          prop = 'pillar';
        } else {
          terrain = 'forest';
          if (hash > 80 && x !== 12) prop = 'tree';
          else if (hash > 68 && x !== 12) prop = 'boulder';
        }
      }

      row.push({
        x,
        y,
        zone,
        terrain,
        passes: terrain === 'trail' ? 2 : 0,
        explored: y >= 26 && Math.abs(x - START_X) <= 2,
        visible: false,
        prop,
      });
    }
    grid.push(row);
  }

  // Carve 2 continuous east-west rivers with 3 Wooden Bridges each
  // River 1 (Zone 1, rows 21-22)
  carveContinuousRiver(
    grid,
    (x) => (x >= 7 && x <= 16 ? 22 : 21),
    [5, 12, 18]
  );

  // River 2 (Zone 2, rows 12-13)
  carveContinuousRiver(
    grid,
    (x) => (x >= 9 && x <= 18 ? 12 : 13),
    [6, 12, 19]
  );

  // Final guard: ensure Row 27 palisade & Gate radius <= 3 have ZERO trees/bushes/rocks
  for (let y = 0; y < MAP_ROWS; y++) {
    for (let x = 0; x < MAP_COLS; x++) {
      if (y === GATE_Y || Math.abs(x - GATE_X) + Math.abs(y - GATE_Y) <= 3) {
        grid[y][x].prop = undefined;
      }
    }
  }

  return grid;
}
