import { describe, expect, it } from 'vitest';
import { findWorldPath, MAX_ASTAR_ITERATIONS } from '../Pathfinder.ts';
import { BOSS_CRATER_POS, CHOKEPOINT_1_POS, CHOKEPOINT_2_POS, GATE_POS, START_POS, WorldMap } from '../WorldMap.ts';

describe('Gate 2.6A 260x380m 2m-Grid Pathfinder, Gatekeeper Early-Out & Bridges', () => {
  const map = new WorldMap();

  it('uses straight line-of-sight fast path on open valley road', () => {
    const res = findWorldPath(
      map,
      { x: START_POS.x, z: START_POS.z },
      { x: START_POS.x, z: START_POS.z - 8 },
      'backpack',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(res.reachable).toBe(true);
    expect(res.waypoints.length).toBe(1);
    expect(res.totalDistanceM).toBeCloseTo(8, 0);
  });

  it('routes smoothly from inside expanded Ashenford Plaza out through North Gate only', () => {
    const res = findWorldPath(
      map,
      { x: 118, z: 344 },
      { x: START_POS.x, z: START_POS.z },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(res.reachable).toBe(true);
    expect(res.waypoints.some((w) => Math.hypot(w.x - GATE_POS.x, w.z - GATE_POS.z) < 6)).toBe(true);
  });

  it('blocks non-bridge river cells and routes across Arched Wooden Bridge', () => {
    const midBridge = map.bridges[1];
    const startX = midBridge.x + 8;
    const r1Z = map.river1CenterZ(startX);
    const findClearZ = (x: number, baseZ: number, dir: 1 | -1) => {
      for (let dz = 0; dz < 8; dz++) {
        const z = baseZ + dz * dir;
        if (!map.isSolidAt(x, z, 0.4, { z1: true, z2: true })) return z;
      }
      return baseZ;
    };
    const sZ = findClearZ(startX, r1Z + 8, 1);
    const gZ = findClearZ(startX, r1Z - 8, -1);

    const blockedWater = findWorldPath(
      map,
      { x: startX, z: sZ },
      { x: startX, z: r1Z },
      'backpack',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(blockedWater.reachable).toBe(false);
    expect(blockedWater.blockedReason).toBe('Impassable River');

    const crossBridge = findWorldPath(
      map,
      { x: startX, z: sZ },
      { x: startX, z: gZ },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(crossBridge.reachable).toBe(true);
    expect(crossBridge.totalDistanceM).toBeGreaterThan(16);
  });

  it('performs Locked-Zone Early-Out to Gatekeeper Barricades when Z1 or Z2 Gatekeepers live', () => {
    expect(MAX_ASTAR_ITERATIONS).toBe(3500);

    // Zone 1 -> Zone 2 click stops cleanly at Chokepoint 1 apron without wasted A* flood
    const lockedZ1 = findWorldPath(
      map,
      { x: 130, z: 244 },
      { x: 130, z: 190 },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(lockedZ1.reachable).toBe(true);
    expect(lockedZ1.redirectedByGatekeeper).toBe('z1');
    const last1 = lockedZ1.waypoints[lockedZ1.waypoints.length - 1];
    expect(last1.z).toBeGreaterThanOrEqual(CHOKEPOINT_1_POS.z);
    expect(Math.hypot(last1.x - CHOKEPOINT_1_POS.x, last1.z - CHOKEPOINT_1_POS.z)).toBeLessThanOrEqual(10);

    // Zone 2 -> Zone 3 click stops cleanly at Chokepoint 2 apron when z1=true, z2=false
    const lockedZ2 = findWorldPath(
      map,
      { x: 130, z: 142 },
      BOSS_CRATER_POS,
      'cart',
      ['vanguard'],
      { z1: true, z2: false }
    );
    expect(lockedZ2.reachable).toBe(true);
    expect(lockedZ2.redirectedByGatekeeper).toBe('z2');
    const last2 = lockedZ2.waypoints[lockedZ2.waypoints.length - 1];
    expect(last2.z).toBeGreaterThanOrEqual(CHOKEPOINT_2_POS.z);
    expect(Math.hypot(last2.x - CHOKEPOINT_2_POS.x, last2.z - CHOKEPOINT_2_POS.z)).toBeLessThanOrEqual(10);
  });

  it('connects full S-curve Valley Road all the way to Boss Crater (130, 32) once both Gatekeepers fall', () => {
    const res = findWorldPath(
      map,
      START_POS,
      BOSS_CRATER_POS,
      'cart',
      ['vanguard'],
      { z1: true, z2: true }
    );
    expect(res.reachable).toBe(true);
    expect(res.redirectedByGatekeeper).toBeUndefined();
    expect(res.totalDistanceM).toBeGreaterThan(260);
  });
});
