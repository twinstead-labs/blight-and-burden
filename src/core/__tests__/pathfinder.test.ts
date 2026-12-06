import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import { GATE_POS, START_POS, WorldMap } from '../WorldMap.ts';

describe('Checkpoint 2.0 Continuous 100x120 Pathfinder & LOS Smoothing', () => {
  const map = new WorldMap();

  it('uses straight line-of-sight fast path on clear terrain', () => {
    const res = findWorldPath(map, { x: START_POS.x, y: START_POS.y }, { x: START_POS.x, y: START_POS.y - 120 }, 'backpack', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.waypoints.length).toBe(1);
    expect(res.totalDistancePx).toBeCloseTo(120, 0);
  });

  it('routes smoothly from Ashenford Plaza out through Northern Gate', () => {
    const res = findWorldPath(map, { x: 1400, y: 3680 }, { x: START_POS.x, y: START_POS.y }, 'cart', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.waypoints.length).toBeGreaterThanOrEqual(2);
    // Waypoints should steer cleanly around palisade wall via Gate opening (~x=1600)
    const minDistToGate = Math.min(...res.waypoints.map((w) => Math.hypot(w.x - GATE_POS.x, w.y - GATE_POS.y)));
    expect(minDistToGate).toBeLessThan(120);
  });

  it('blocks non-bridge river tiles and routes around impassable water across Wooden Bridge', () => {
    const r1Y = map.river1CenterY(1100);
    const blockedWater = findWorldPath(map, { x: 1100, y: r1Y + 120 }, { x: 1100, y: r1Y }, 'backpack', ['vanguard']);
    expect(blockedWater.reachable).toBe(false);
    expect(blockedWater.blockedReason).toBe('Impassable River');

    const crossBridge = findWorldPath(map, { x: 1100, y: r1Y + 120 }, { x: 1100, y: r1Y - 120 }, 'cart', ['vanguard']);
    expect(crossBridge.reachable).toBe(true);
    expect(crossBridge.totalDistancePx).toBeGreaterThan(240);
  });

  it('blocks Narrow Roots goal when carrying Cart or Mule', () => {
    // Locate a real roots cell on the generated map
    let rootPt: { x: number; y: number } | null = null;
    for (let cy = 10; cy < 105 && !rootPt; cy++) {
      for (let cx = 6; cx < 94; cx++) {
        if (map.terrainGrid[cy * 100 + cx] === 'roots' && map.solidGrid[cy * 100 + cx] === 0) {
          rootPt = { x: cx * 32 + 16, y: cy * 32 + 16 };
          break;
        }
      }
    }
    expect(rootPt).not.toBeNull();

    const blockedCart = findWorldPath(map, START_POS, rootPt!, 'cart', ['vanguard']);
    expect(blockedCart.reachable).toBe(false);
    expect(blockedCart.blockedReason).toBe('Blocked: Cart');

    const allowedBackpack = findWorldPath(map, START_POS, rootPt!, 'backpack', ['scout']);
    expect(allowedBackpack.reachable).toBe(true);
  });
});
