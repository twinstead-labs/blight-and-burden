import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import { GATE_POS, START_POS, WorldMap } from '../WorldMap.ts';

describe('Checkpoint 2.5 160x220 Pathfinder, Bridges & 4-Sided Fortress Gate', () => {
  const map = new WorldMap();

  it('uses straight line-of-sight fast path on open valley road', () => {
    const res = findWorldPath(map, { x: START_POS.x, z: START_POS.z }, { x: START_POS.x, z: START_POS.z - 8 }, 'backpack', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.waypoints.length).toBe(1);
    expect(res.totalDistanceM).toBeCloseTo(8, 0);
  });

  it('routes smoothly from inside Ashenford Plaza out through North Gate only', () => {
    const res = findWorldPath(map, { x: 74, z: 194 }, { x: START_POS.x, z: START_POS.z }, 'cart', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.waypoints.some((w) => Math.hypot(w.x - GATE_POS.x, w.z - GATE_POS.z) < 6)).toBe(true);
  });

  it('blocks non-bridge river cells and routes across Arched Wooden Bridge', () => {
    const midBridge = map.bridges[1];
    const startX = midBridge.x + 6;
    const r1Z = map.river1CenterZ(startX);
    const findClearZ = (x: number, baseZ: number, dir: 1 | -1) => {
      for (let dz = 0; dz < 6; dz++) {
        const z = baseZ + dz * dir;
        if (!map.isSolidAt(x, z, 0.4)) return z;
      }
      return baseZ;
    };
    const sZ = findClearZ(startX, r1Z + 8, 1);
    const gZ = findClearZ(startX, r1Z - 8, -1);

    const blockedWater = findWorldPath(map, { x: startX, z: sZ }, { x: startX, z: r1Z }, 'backpack', ['vanguard']);
    expect(blockedWater.reachable).toBe(false);
    expect(blockedWater.blockedReason).toBe('Impassable River');

    const crossBridge = findWorldPath(map, { x: startX, z: sZ }, { x: startX, z: gZ }, 'cart', ['vanguard']);
    expect(crossBridge.reachable).toBe(true);
    expect(crossBridge.totalDistanceM).toBeGreaterThan(16);
  });

  it('connects S-curve Valley Road all the way to Boss Crater (80, 22)', () => {
    const res = findWorldPath(map, START_POS, { x: 80, z: 22 }, 'cart', ['vanguard']);
    expect(res.reachable).toBe(true);
    expect(res.totalDistanceM).toBeGreaterThan(140);
  });
});
