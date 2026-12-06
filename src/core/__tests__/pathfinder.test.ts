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

describe('Headless A* Pathfinder (v1.2 Rebalance & Bridges)', () => {
  it('picks lowest Stamina path (Worn Trail 2/step over Mud 5/step)', () => {
    const g = makeGrid([
      ['trail', 'trail', 'trail', 'trail'],
      ['mud', 'mud', 'mud', 'trail'],
      ['forest', 'forest', 'forest', 'forest'],
    ]);
    // Direct mud (0,1)->(1,1)->(2,1)->(3,1) = 5+5+2 = 12 Stam
    // North trail detour (0,1)->(0,0)->(1,0)->(2,0)->(3,0)->(3,1) = 5 * 2 = 10 Stam
    const res = findPath(g, { x: 0, y: 1 }, { x: 3, y: 1 }, 'backpack', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.path[0]).toEqual({ x: 0, y: 0 });
    expect(res.totalStam).toBe(10);
    expect(res.totalSust).toBe(5);
  });

  it('blocks non-bridge River tiles and routes across Wooden Bridge', () => {
    const g = makeGrid([
      ['forest', 'forest', 'forest'],
      ['river', 'river', 'river_bridge'],
      ['forest', 'forest', 'forest'],
    ]);

    const blockedWater = findPath(g, { x: 0, y: 2 }, { x: 0, y: 1 }, 'backpack', ['vanguard']);
    expect(blockedWater.reachable).toBe(false);
    expect(blockedWater.blockedReason).toBe('Impassable River');

    const crossBridge = findPath(g, { x: 0, y: 2 }, { x: 0, y: 0 }, 'cart', ['vanguard']);
    expect(crossBridge.reachable).toBe(true);
    expect(crossBridge.path.some((p) => p.x === 2 && p.y === 1)).toBe(true);
  });

  it('routes Backpack through Narrow Roots but detours/blocks Cart', () => {
    const grid = makeGrid([
      ['forest', 'forest', 'forest'],
      ['wall', 'roots', 'wall'],
      ['forest', 'forest', 'forest'],
    ]);

    const bp = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'backpack', ['scout']);
    expect(bp.reachable).toBe(true);
    expect(bp.totalStam).toBe(4); // roots w/ scout (1) + forest (3)

    const cartBlocked = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'cart', ['vanguard']);
    expect(cartBlocked.reachable).toBe(false);

    grid[1][0].terrain = 'forest';
    const cartDetour = findPath(grid, { x: 1, y: 2 }, { x: 1, y: 0 }, 'cart', ['vanguard']);
    expect(cartDetour.reachable).toBe(true);
    expect(cartDetour.path.some((p) => p.x === 1 && p.y === 1)).toBe(false);
  });
});
