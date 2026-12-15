import { describe, expect, it } from 'vitest';
import { findWorldPath, MAX_ASTAR_ITERATIONS } from '../Pathfinder.ts';
import {
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  GATE_POS,
  START_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WEST_BRIDGE_POS,
  WorldMap,
  Z2_BRIDGE_POS,
} from '../WorldMap.ts';

describe('Gate 3.0D 800x1120m Canon Blueprint Pathfinder & Pinch-Free Diagonal Bridges', () => {
  const map = new WorldMap();

  it('uses straight line-of-sight fast path on open valley road', () => {
    const res = findWorldPath(
      map,
      { x: START_POS.x, z: START_POS.z },
      { x: START_POS.x, z: START_POS.z - 12 },
      'backpack',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(res.reachable).toBe(true);
    expect(res.waypoints.length).toBe(1);
    expect(res.totalDistanceM).toBeCloseTo(12, 0);
  });

  it('routes smoothly from inside Ashenford Garrison-Town out through North Gate (400, 980)', () => {
    const startPt = { x: 400, z: 1020 };
    const res = findWorldPath(
      map,
      startPt,
      { x: START_POS.x, z: START_POS.z },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(res.reachable).toBe(true);
    const pts = [startPt, ...res.waypoints];
    let crossedGateAperture = false;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if ((a.z >= GATE_POS.z && b.z <= GATE_POS.z) || (b.z >= GATE_POS.z && a.z <= GATE_POS.z)) {
        const t = Math.abs(b.z - a.z) < 1e-6 ? 0 : (GATE_POS.z - a.z) / (b.z - a.z);
        const crossX = a.x + (b.x - a.x) * t;
        if (Math.abs(crossX - GATE_POS.x) <= 5.5) crossedGateAperture = true;
      }
    }
    expect(crossedGateAperture).toBe(true);
  });

  it('allows crossing the canonical 2-arch Broken Bridge (510, 920) over its emergency timber planks toward Watchtower (505, 882)', () => {
    expect(map.isSolidAt(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z, 0.2)).toBe(false);
    expect(map.isSolidAt(510, 926, 0.3)).toBe(false);
    const watchtower = map.pois.find((p) => p.id === 'poi_watchtower')!;
    expect(Math.hypot(watchtower.x - 510, watchtower.z - 923)).toBeLessThanOrEqual(42);
    const bridgeRoute = findWorldPath(
      map,
      { x: 511, z: 932 },
      { x: watchtower.x, z: watchtower.z },
      'backpack',
      ['vanguard', 'hunter'],
      { z1: false, z2: false }
    );
    expect(bridgeRoute.reachable).toBe(true);
    expect(bridgeRoute.totalDistanceM).toBeLessThan(80);

    for (const tier of ['backpack', 'cart'] as const) {
      const directBroken = findWorldPath(
        map,
        { x: 510, z: 926 },
        { x: 508, z: 906 },
        tier,
        ['vanguard', 'hunter'],
        { z1: false, z2: false }
      );
      expect(directBroken.reachable).toBe(true);
      expect(directBroken.totalDistanceM).toBeLessThan(30);
    }
  });

  it('explicitly crosses BOTH 8-10m wide diagonal bridges (West Bridge & Z2 Bridge) with Expedition Cart with zero pinching and solid bridge parapets', () => {
    const westBridge = map.bridges.find((b) => b.id === 'west_bridge')!;
    const nx = Math.cos(westBridge.yaw);
    const nz = -Math.sin(westBridge.yaw);
    expect(map.isSolidAt(westBridge.x, westBridge.z, 0.25)).toBe(false);
    expect(map.isSolidAt(westBridge.x + nx * 4.2, westBridge.z + nz * 4.2, 0.25)).toBe(true);
    expect(map.isSolidAt(westBridge.x - nx * 4.2, westBridge.z - nz * 4.2, 0.25)).toBe(true);

    const westLocal = findWorldPath(
      map,
      { x: 235, z: 868 },
      { x: 165, z: 760 },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    if (!westLocal.reachable) throw new Error(`westLocal failed: ${westLocal.blockedReason}`);
    const westRes = findWorldPath(
      map,
      START_POS,
      { x: 195, z: 700 },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(westRes.reachable).toBe(true);
    const pts1 = [START_POS, ...westRes.waypoints];
    const minDistWestBridge = Math.min(
      ...pts1.map((p) => Math.hypot(p.x - WEST_BRIDGE_POS.x, p.z - WEST_BRIDGE_POS.z))
    );
    expect(minDistWestBridge).toBeLessThanOrEqual(22);

    const z2Bridge = map.bridges.find((b) => b.id === 'z2_bridge')!;
    expect(z2Bridge.broken).toBe(false);
    const z2Res = findWorldPath(
      map,
      { x: 540, z: 520 },
      WAYSTATION_2_POS,
      'cart',
      ['vanguard'],
      { z1: true, z2: false }
    );
    expect(z2Res.reachable).toBe(true);
    const pts2 = [{ x: 540, z: 520 }, ...z2Res.waypoints];
    const minDistZ2Bridge = Math.min(
      ...pts2.map((p) => Math.hypot(p.x - Z2_BRIDGE_POS.x, p.z - Z2_BRIDGE_POS.z))
    );
    expect(minDistZ2Bridge).toBeLessThanOrEqual(16);

    // Off-road Waystation 1 & 2 palisade sanctuaries remain cleanly reachable via their South openings
    expect(map.isSolidAt(WAYSTATION_1_POS.x, WAYSTATION_1_POS.z, 0.4, { z1: false, z2: false })).toBe(false);
    expect(map.isSolidAt(WAYSTATION_2_POS.x, WAYSTATION_2_POS.z, 0.4, { z1: true, z2: false })).toBe(false);
  });

  it('confirms Sunken Alchemy Outpost (450, 555) is dry walkable ground & reachable from Z2 road', () => {
    const outpost = map.pois.find((p) => p.id === 'poi_outpost')!;
    expect(outpost.x).toBe(450);
    expect(outpost.z).toBe(555);
    expect(map.riverInfoAt(outpost.x, outpost.z).inRiver).toBe(false);
    expect(map.isSolidAt(outpost.x, outpost.z, 0.4, { z1: true, z2: true })).toBe(false);

    const reachOutpost = findWorldPath(
      map,
      { x: 540, z: 520 },
      { x: outpost.x, z: outpost.z },
      'cart',
      ['vanguard'],
      { z1: true, z2: false }
    );
    expect(reachOutpost.reachable).toBe(true);
  });

  it('performs Locked-Zone Early-Out and prevents canyon bypass at off-center Gatekeepers (670, 660) & (140, 360)', () => {
    expect(MAX_ASTAR_ITERATIONS).toBe(5000);

    // Locked Z1 canyon prevents sneaking past Boss Maw
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z - 2, 0.4, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z - 2, 0.4, { z1: true, z2: false })).toBe(true);

    const lockedZ1 = findWorldPath(
      map,
      WAYSTATION_1_POS,
      { x: 540, z: 520 },
      'cart',
      ['vanguard'],
      { z1: false, z2: false }
    );
    expect(lockedZ1.reachable).toBe(true);
    expect(lockedZ1.redirectedByGatekeeper).toBe('z1');
    const last1 = lockedZ1.waypoints[lockedZ1.waypoints.length - 1];
    expect(last1.z).toBeGreaterThan(CHOKEPOINT_1_POS.z);

    const lockedZ2 = findWorldPath(
      map,
      { x: 240, z: 410 },
      BOSS_CRATER_POS,
      'cart',
      ['vanguard'],
      { z1: true, z2: false }
    );
    expect(lockedZ2.reachable).toBe(true);
    expect(lockedZ2.redirectedByGatekeeper).toBe('z2');
    const last2 = lockedZ2.waypoints[lockedZ2.waypoints.length - 1];
    expect(last2.z).toBeGreaterThan(CHOKEPOINT_2_POS.z);
  });

  it('connects full 800x1120m blueprint highway from Start (400, 968) to Boss Crater (535, 105) once Gatekeepers fall', () => {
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
    expect(res.totalDistanceM).toBeGreaterThan(950);
  });
});
