import { describe, expect, it } from 'vitest';
import { findPath, type PathableTile } from '../Pathfinder.ts';
import type { TerrainType } from '../../data/terrain.ts';

function makeGrid(layout: TerrainType[][], exploredAll = true): PathableTile[][] {
  return layout.map((row, y) =>
    row.map((terrain, x) => ({
      x,
      y,
      terrain,
      explored: exploredAll,
    }))
  );
}

describe('Headless A* Pathfinder', () => {
  it('picks the lowest Stamina path (Worn Trail over Mud/Forest)', () => {
    const g3 = makeGrid([
      ['trail', 'trail', 'trail', 'trail'],
      ['mud', 'mud', 'mud', 'trail'],
      ['forest', 'forest', 'forest', 'forest'],
    ]);
    // Direct Mud route (0,1)->(1,1)->(2,1)->(3,1) = 12+12+5 = 29 Stam
    // North Worn Trail detour (0,1)->(0,0)->(1,0)->(2,0)->(3,0)->(3,1) = 5*5 = 25 Stam
    const res = findPath(g3, { x: 0, y: 1 }, { x: 3, y: 1 }, 'backpack', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.path[0]).toEqual({ x: 0, y: 0 });
    expect(res.totalStam).toBe(25);
    expect(res.totalSust).toBe(20);
  });

  it('routes Backpack through Narrow Roots but blocks or detours Cart', () => {
    const grid = makeGrid([
      ['forest', 'forest', 'forest'],
      ['wall', 'roots', 'wall'],
      ['forest', 'forest', 'forest'],
    ]);

    const bp = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'backpack', ['scout']);
    expect(bp.reachable).toBe(true);
    expect(bp.path).toEqual([
      { x: 1, y: 1 },
      { x: 1, y: 0 },
    ]);
    expect(bp.totalStam).toBe(12); // roots w/ scout (4) + forest (8)

    const cartBlocked = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'cart', ['vanguard']);
    expect(cartBlocked.reachable).toBe(false);

    // If an alternate detour exists around Narrow Roots, Cart takes the detour
    grid[1][0].terrain = 'forest';
    const cartDetour = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'cart', ['vanguard']);
    expect(cartDetour.reachable).toBe(true);
    expect(cartDetour.path.some((p) => p.x === 1 && p.y === 1)).toBe(false);
  });

  it('fails cleanly on impassable Wall, out-of-bounds, and returns 0-step path for start===goal', () => {
    const grid = makeGrid([
      ['forest', 'wall'],
      ['forest', 'forest'],
    ]);

    const same = findPath(grid, { x: 0, y: 1 }, { x: 0, y: 1 }, 'backpack', ['vanguard']);
    expect(same.reachable).toBe(true);
    expect(same.path).toEqual([]);
    expect(same.totalStam).toBe(0);

    const wall = findPath(grid, { x: 0, y: 1 }, { x: 1, y: 0 }, 'backpack', ['vanguard']);
    expect(wall.reachable).toBe(false);
    expect(wall.blockedReason).toBe('Impassable Wall');

    const oob = findPath(grid, { x: 0, y: 1 }, { x: 9, y: 9 }, 'backpack', ['vanguard']);
    expect(oob.reachable).toBe(false);
    expect(oob.blockedReason).toBe('Out of bounds');
  });
});
