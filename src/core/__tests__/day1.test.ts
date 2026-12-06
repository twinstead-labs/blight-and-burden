import { describe, expect, it } from 'vitest';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  GATE_POS,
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

describe('Checkpoint 2.5 GDD v2.0 3D Diorama Overworld & Distance Pacing', () => {
  it('locks the 6 primary specialist names, recruit pool, Alden NPC, and v2.0 meter constants', () => {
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

  it('enforces GDD v2.0 distance costs per 20m', () => {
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

  it('builds 160x220 world, 4-sided Ashenford Fortress, 6 bridges, 4 POIs, 8 salvages, 13 patrols + Boss, and smooth biomes', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(160);
    expect(WORLD_DEPTH).toBe(220);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBe('crater');

    // Closed 4-sided Ashenford perimeter walls except North Gate (80, 184)
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.minZ, 0.4)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 10, ASHENFORD_BOUNDS.minZ, 0.2)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.maxZ, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.minX, 196, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.maxX, 196, 0.2)).toBe(true);
    expect(map.getHeight(80, 197)).toBeCloseTo(0.6, 1);

    // Smooth non-linear biome transition check (zero horizontal straight cutoff across x)
    const leftWeight = map.getBiomeWeights(24, 120);
    const rightWeight = map.getBiomeWeights(136, 120);
    expect(leftWeight.z2 + leftWeight.z1).toBeCloseTo(1, 3);
    expect(Math.abs(leftWeight.z2 - rightWeight.z2)).toBeGreaterThan(0.02);

    // Bridges span depressed riverbeds below WATER_LEVEL = -0.35
    expect(map.bridges.length).toBe(6);
    for (const b of map.bridges) {
      expect(map.isSolidAt(b.x, b.z, 0.4)).toBe(false);
      expect(map.getHeight(b.x, b.z)).toBeLessThan(WATER_LEVEL);
      expect(map.getWalkHeight(b.x, b.z)).toBeGreaterThan(0.2);
      expect(map.canRefillWaterskinAt(b.x, b.z)).toBe(true);
    }

    // POIs, Salvages, Patrols & Wildlife
    expect(map.pois.length).toBe(4);
    expect(map.salvageCaches.length).toBe(8);
    expect(map.trees.length).toBeGreaterThanOrEqual(700);
    expect(map.patrols.filter((p) => !p.isBoss).length).toBe(13);
    expect(map.patrols.filter((p) => p.isBoss).length).toBe(1);
    expect(map.wildlife.length).toBeGreaterThanOrEqual(4);
    for (const p of map.patrols) {
      expect(map.isSolidAt(p.homeX, p.homeZ, 0.4)).toBe(false);
    }
  });

  it('guarantees zero drain inside Ashenford Fortress and accurate distance drain outside', () => {
    const state = new WorldProofState();
    const startStam = state.party[0].stamina;
    const startSust = state.party[0].sustenance;

    // Walk inside Ashenford Fortress (62..98, 184..210)
    state.partyX = 80;
    state.partyZ = 197;
    for (let i = 1; i <= 25; i++) {
      state.advanceMovement(80 + (i % 2 === 0 ? 1 : -1), 197 + (i % 3) * 0.5);
    }
    expect(state.party[0].stamina).toBe(startStam);
    expect(state.party[0].sustenance).toBe(startSust);

    // March 20m outside Ashenford across open forest/road
    const wildState = new WorldProofState();
    wildState.partyX = 104;
    wildState.partyZ = 172;
    for (let i = 0; i < 40; i++) {
      wildState.advanceMovement(104 + (i + 1) * 0.5, 172);
    }
    expect(wildState.party[0].stamina).toBeLessThan(100);
    expect(wildState.party[0].sustenance).toBeLessThan(100);
  });
});
