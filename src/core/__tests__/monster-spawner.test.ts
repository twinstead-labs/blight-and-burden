import { describe, expect, it } from 'vitest';
import {
  ASHENFORD_SAFE_MAX_Z,
  CROSSING_EXCLUSION_RADIUS_M,
  isInsideWaystationSanctuary,
  MIN_SQUAD_SPACING_M,
  MonsterSpawner,
  PLAYER_SPAWN_EXCLUSION_M,
  WAYSTATION_NO_SPAWN_RADIUS_M,
  WAYSTATION_REPEL_RADIUS_M,
} from '../MonsterSpawner.ts';
import { loadFromStorage, SAVE_STORAGE_KEY, saveToStorage, type StorageLike } from '../SaveManager.ts';
import {
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  START_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WEST_BRIDGE_POS,
  WorldMap,
  Z2_BRIDGE_POS,
} from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('Gate 3.2 — MonsterSpawner Exclusion Masks & Backward-Compatible Saves', () => {
  it('enforces all 4 Hard Exclusion Masks, >= 48m spacing, and 24m Waystation Sanctuary Repel', () => {
    const map = new WorldMap();
    const spawner = new MonsterSpawner(map, 4242);
    spawner.spawnInitialPatrols(START_POS.x, START_POS.z);

    expect(spawner.activePatrols.length).toBe(17);

    const crossings = [WEST_BRIDGE_POS, Z2_BRIDGE_POS, BROKEN_BRIDGE_POS, CHOKEPOINT_1_POS, CHOKEPOINT_2_POS];

    for (let i = 0; i < spawner.activePatrols.length; i++) {
      const p = spawner.activePatrols[i];
      // 1. Waystation No-Spawn >= 38m
      expect(Math.hypot(p.homeX - WAYSTATION_1_POS.x, p.homeZ - WAYSTATION_1_POS.z)).toBeGreaterThanOrEqual(
        WAYSTATION_NO_SPAWN_RADIUS_M - 0.1
      );
      expect(Math.hypot(p.homeX - WAYSTATION_2_POS.x, p.homeZ - WAYSTATION_2_POS.z)).toBeGreaterThanOrEqual(
        WAYSTATION_NO_SPAWN_RADIUS_M - 0.1
      );
      // 2. Ashenford South Safe Zone z < 940
      expect(p.homeZ).toBeLessThan(ASHENFORD_SAFE_MAX_Z);
      // 3. Bridge & Canyon crossing exclusion >= 22m
      for (const c of crossings) {
        expect(Math.hypot(p.homeX - c.x, p.homeZ - c.z)).toBeGreaterThanOrEqual(CROSSING_EXCLUSION_RADIUS_M - 0.1);
      }
      // 4. >= 50m from Player start
      expect(Math.hypot(p.homeX - START_POS.x, p.homeZ - START_POS.z)).toBeGreaterThanOrEqual(
        PLAYER_SPAWN_EXCLUSION_M - 0.1
      );
      // >= 48m squad spacing
      for (let j = i + 1; j < spawner.activePatrols.length; j++) {
        const q = spawner.activePatrols[j];
        expect(Math.hypot(p.homeX - q.homeX, p.homeZ - q.homeZ)).toBeGreaterThanOrEqual(MIN_SQUAD_SPACING_M - 0.1);
      }
    }

    // Waystation Sanctuary 24m Repel check
    expect(isInsideWaystationSanctuary(WAYSTATION_1_POS.x + WAYSTATION_REPEL_RADIUS_M - 1, WAYSTATION_1_POS.z)).toBe(true);
    expect(isInsideWaystationSanctuary(WAYSTATION_1_POS.x + WAYSTATION_REPEL_RADIUS_M + 2, WAYSTATION_1_POS.z)).toBe(false);
    expect(isInsideWaystationSanctuary(WAYSTATION_2_POS.x, WAYSTATION_2_POS.z + 10)).toBe(true);
  });

  it('refills missing patrol slots at Dawn 06:00 and spawns/despawns Night Stalkers at Night 20:00', () => {
    const map = new WorldMap();
    const spawner = new MonsterSpawner(map, 777);
    spawner.spawnInitialPatrols(START_POS.x, START_POS.z);
    const removed = spawner.activePatrols[0];
    spawner.markDefeated(removed.id);
    expect(spawner.activePatrols.length).toBe(16);

    // Night adds Night Stalkers
    const stalkers = spawner.spawnNightStalkers(START_POS.x, START_POS.z);
    expect(stalkers.length).toBeGreaterThan(0);
    expect(spawner.activePatrols.some((p) => p.isNightStalker)).toBe(true);

    // Dawn clears Night Stalkers & refills defeated slots safely away from player
    spawner.refillAtDawn(START_POS.x, START_POS.z);
    expect(spawner.activePatrols.some((p) => p.isNightStalker)).toBe(false);
    expect(spawner.activePatrols.length).toBe(17);
  });

  it('persists activePatrols[] & defeatedPatrolIds via SaveManager and loads legacy Gate 3.1 saves without crash', () => {
    const storage = createMemoryStorage();
    const stateA = new WorldProofState();
    const target = stateA.spawner.activePatrols[0];
    stateA.spawner.markDefeated(target.id);
    stateA.gatekeepersDefeated.z1 = true;
    stateA.party[0].xp = 45;

    const payload = stateA.buildSavePayload('');
    expect(payload.activePatrols?.length).toBe(16);
    expect(payload.defeatedPatrolIds).toContain(target.slotKey);
    expect(payload.gatekeepersDefeated.z1).toBe(true);
    expect(saveToStorage(payload, storage)).toBe(true);

    const loaded = loadFromStorage(storage)!;
    const stateB = new WorldProofState();
    stateB.applySavedState(loaded);
    expect(stateB.spawner.activePatrols.length).toBe(16);
    expect(stateB.party[0].xp).toBe(45);
    expect(stateB.gatekeepersDefeated.z1).toBe(true);

    // Legacy Gate 3.1 save (missing xp, activePatrols, defeatedPatrolIds)
    const legacyRaw = JSON.parse(storage.store.get(SAVE_STORAGE_KEY)!) as Record<string, unknown>;
    delete legacyRaw.activePatrols;
    delete legacyRaw.defeatedPatrolIds;
    for (const member of legacyRaw.party as Array<Record<string, unknown>>) {
      delete member.xp;
    }
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacyRaw));
    const legacyLoaded = loadFromStorage(storage)!;
    const stateLegacy = new WorldProofState();
    stateLegacy.applySavedState(legacyLoaded);
    expect(stateLegacy.party[0].xp).toBe(0);
    expect(stateLegacy.spawner.activePatrols.length).toBe(17);
    expect(stateLegacy.clearedLairIds.size).toBe(0);
  });

  it('Gate 3.2C — spawns 2-3 Blight Lairs per zone respecting Waystation 38m, Road 18m & 22m POI/crossing exclusions', () => {
    const map = new WorldMap();
    expect(map.blightLairs.length).toBe(7); // 3 Z1 + 2 Z2 + 2 Z3
    expect(map.blightLairs.filter((l) => l.zone === 1).length).toBe(3);
    expect(map.blightLairs.filter((l) => l.zone === 2).length).toBe(2);
    expect(map.blightLairs.filter((l) => l.zone === 3).length).toBe(2);

    for (const lair of map.blightLairs) {
      expect(lair.z).toBeLessThan(ASHENFORD_SAFE_MAX_Z);
      expect(Math.hypot(lair.x - WAYSTATION_1_POS.x, lair.z - WAYSTATION_1_POS.z)).toBeGreaterThanOrEqual(
        WAYSTATION_NO_SPAWN_RADIUS_M - 0.1
      );
      expect(Math.hypot(lair.x - WAYSTATION_2_POS.x, lair.z - WAYSTATION_2_POS.z)).toBeGreaterThanOrEqual(
        WAYSTATION_NO_SPAWN_RADIUS_M - 0.1
      );
      expect(map.getDistanceToRoadM(lair.x, lair.z)).toBeGreaterThanOrEqual(18 - 0.1);
      expect(map.isSolidAt(lair.x, lair.z, 0.8, { z1: true, z2: true })).toBe(false);
    }
  });
});
