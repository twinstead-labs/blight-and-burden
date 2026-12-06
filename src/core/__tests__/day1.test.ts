import { describe, expect, it } from 'vitest';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  GATE_POS,
  NAV_CELL_SIZE,
  SKIRT_SIZE,
  START_POS,
  WATER_LEVEL,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import {
  BASE_MOVE_SPEED_MPS,
  BLIGHT_CORE_CONTAGION_M,
  computeTerrainRates,
  COST_UNIT_M,
  WATERSKIN_REFRESHED_M,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Gate 2.6A GDD v2.1 260x380m World, Gatekeepers & Distance Pacing', () => {
  it('locks the 6 primary specialist names, recruit pool, Alden NPC, and v2.1 meter constants', () => {
    expect(SPECIALISTS.vanguard.primaryName).toBe('Torin');
    expect(SPECIALISTS.hunter.primaryName).toBe('Rowan');
    expect(SPECIALISTS.scout.primaryName).toBe('Pip');
    expect(SPECIALISTS.cook.primaryName).toBe('Bramwell');
    expect(SPECIALISTS.tinker.primaryName).toBe('Tamsin');
    expect(SPECIALISTS.herbalist.primaryName).toBe('Oona');
    expect(RECRUIT_NAME_POOL).toEqual(['Caleb', 'Fenna', 'Orin', 'Brynn', 'Hal', 'Mylo', 'Doren', 'Vesper']);
    expect(pickUniqueRecruitName('vanguard', ['Torin', 'Rowan'])).toBe('Caleb');
    expect(VILLAGE_RUINS.find((r) => r.id === 'stables')?.npcName).toBe('Alden');

    expect(COST_UNIT_M).toBe(20);
    expect(BLIGHT_CORE_CONTAGION_M).toBe(40);
    expect(WATERSKIN_REFRESHED_M).toBe(60);
    expect(BASE_MOVE_SPEED_MPS).toBe(6.5);
  });

  it('enforces GDD distance costs per 20m', () => {
    const fort = computeTerrainRates('village', 'cart', ['vanguard']);
    expect(fort.stamPer20M).toBe(0);
    expect(fort.sustPer20M).toBe(0);

    const road = computeTerrainRates('road', 'backpack', ['vanguard']);
    expect(road.stamPer20M).toBe(3.5);
    expect(road.sustPer20M).toBe(1.8);
    expect(road.speedMult).toBe(1.12);

    const forest = computeTerrainRates('forest', 'backpack', ['vanguard']);
    expect(forest.stamPer20M).toBe(5.0);
    expect(forest.sustPer20M).toBe(2.5);

    expect(computeTerrainRates('roots', 'backpack', ['vanguard']).stamPer20M).toBe(4.0);
    expect(computeTerrainRates('roots', 'backpack', ['scout']).stamPer20M).toBe(2.5);
    expect(computeTerrainRates('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeTerrainRates('mud', 'cart', ['hunter']);
    expect(mudCart.stamPer20M).toBe(14.0);
    expect(mudCart.wheelPer20M).toBe(-5);
    expect(computeTerrainRates('mud', 'cart', ['vanguard']).stamPer20M).toBe(10.0);

    expect(computeTerrainRates('spore', 'backpack', ['hunter']).blightChancePer15M).toBe(25);
    expect(computeTerrainRates('spore', 'backpack', ['cook']).blightChancePer15M).toBe(6);

    expect(computeTerrainRates('river', 'backpack', ['vanguard']).allowed).toBe(false);
    expect(computeTerrainRates('bridge', 'cart', ['vanguard']).allowed).toBe(true);
  });

  it('builds 260x380m world + 80m vista skirt, 56x42m Ashenford, Gatekeeper chokepoints, 6 bridges, 28 spawns & vista trees', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(260);
    expect(WORLD_DEPTH).toBe(380);
    expect(SKIRT_SIZE).toBe(80);
    expect(NAV_CELL_SIZE).toBe(2);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBe('crater');

    // Closed 4-sided 56x42m Ashenford perimeter walls except North Gate (130, 322)
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.minZ, 0.4)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 12, ASHENFORD_BOUNDS.minZ, 0.2)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.maxZ, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.minX, 344, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.maxX, 344, 0.2)).toBe(true);
    expect(map.getHeight(130, 344)).toBeCloseTo(0.6, 1);

    // Gatekeeper Barricades block Z1->Z2 (130, 222) and Z2->Z3 (130, 118) until unlocked
    expect(map.isBarricadeBlocking(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: true, z2: false })).toBe(false);

    expect(map.isBarricadeBlocking(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: true })).toBe(false);

    // Canyon walls flank chokepoints across x
    expect(map.isSolidAt(80, CHOKEPOINT_1_POS.z, 0.4, { z1: true, z2: true })).toBe(true);
    expect(map.isSolidAt(180, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: true })).toBe(true);

    // Debug Gatekeeper toggle flips z1 & z2 cleanly
    expect(state.gatekeepersDefeated).toEqual({ z1: false, z2: false });
    state.toggleGatekeepersDebug();
    expect(state.gatekeepersDefeated).toEqual({ z1: true, z2: true });

    // Smooth non-linear biome transition check along Zone 1/2 frontier (z = 222)
    const z2Samples: number[] = [];
    for (let sx = 20; sx <= 240; sx += 20) {
      const w = map.getBiomeWeights(sx, 222);
      expect(w.z1 + w.z2 + w.z3).toBeCloseTo(1, 3);
      z2Samples.push(w.z2);
    }
    expect(Math.max(...z2Samples) - Math.min(...z2Samples)).toBeGreaterThan(0.05);

    // Bridges span depressed riverbeds below WATER_LEVEL = -0.35
    expect(map.bridges.length).toBe(6);
    for (const b of map.bridges) {
      expect(map.isSolidAt(b.x, b.z, 0.4, { z1: true, z2: true })).toBe(false);
      expect(map.getHeight(b.x, b.z)).toBeLessThan(WATER_LEVEL);
      expect(map.getWalkHeight(b.x, b.z)).toBeGreaterThan(0.2);
      expect(map.canRefillWaterskinAt(b.x, b.z)).toBe(true);
    }

    // POIs, Salvages, Trees, Vista Skirt Trees, Tiered Patrols & Gatekeepers & Wildlife
    expect(map.pois.length).toBe(4);
    expect(map.salvageCaches.length).toBe(8);
    expect(map.trees.length).toBeGreaterThan(200);
    expect(map.vistaTrees.length).toBeGreaterThan(50);
    expect(map.patrols.length).toBe(28);
    expect(map.patrols.filter((p) => p.isGatekeeper).length).toBe(2);
    expect(map.patrols.filter((p) => p.isBoss && !p.isGatekeeper).length).toBe(1);
    expect(map.wildlife.length).toBeGreaterThanOrEqual(6);
    for (const p of map.patrols) {
      expect(map.isSolidAt(p.homeX, p.homeZ, 0.4, { z1: true, z2: true })).toBe(false);
    }
  });

  it('guarantees zero drain inside expanded Ashenford Fortress and accurate distance drain outside', () => {
    const state = new WorldProofState();
    const startStam = state.party[0].stamina;
    const startSust = state.party[0].sustenance;

    // Walk inside expanded Ashenford Fortress (102..158, 322..364)
    state.partyX = 130;
    state.partyZ = 344;
    for (let i = 1; i <= 25; i++) {
      state.advanceMovement(130 + (i % 2 === 0 ? 1 : -1), 344 + (i % 3) * 0.5);
    }
    expect(state.party[0].stamina).toBe(startStam);
    expect(state.party[0].sustenance).toBe(startSust);

    // March 20m outside Ashenford across open forest/road
    const wildState = new WorldProofState();
    wildState.partyX = 156;
    wildState.partyZ = 300;
    for (let i = 0; i < 40; i++) {
      wildState.advanceMovement(156 + (i + 1) * 0.5, 300);
    }
    expect(wildState.party[0].stamina).toBeLessThan(100);
    expect(wildState.party[0].sustenance).toBeLessThan(100);
  });
});
