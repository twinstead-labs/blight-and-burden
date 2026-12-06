import { describe, expect, it } from 'vitest';
import {
  BOSS_CRATER_POS,
  GATE_POS,
  PALISADE_Y,
  START_POS,
  VILLAGE_TOP_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import {
  BLIGHT_CORE_CONTAGION_PX,
  computeTerrainRates,
  COST_UNIT_PX,
  PIXELS_PER_METER,
  WATERSKIN_REFRESHED_PX,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Checkpoint 2.0 GDD v1.3 Overworld, Continuous Pacing & Rules', () => {
  it('locks the 6 primary specialist names, recruit pool, Alden NPC, and v1.3 meter constants', () => {
    expect(SPECIALISTS.vanguard.primaryName).toBe('Torin');
    expect(SPECIALISTS.hunter.primaryName).toBe('Rowan');
    expect(SPECIALISTS.scout.primaryName).toBe('Pip');
    expect(SPECIALISTS.cook.primaryName).toBe('Bramwell');
    expect(SPECIALISTS.tinker.primaryName).toBe('Tamsin');
    expect(SPECIALISTS.herbalist.primaryName).toBe('Oona');
    expect(RECRUIT_NAME_POOL).toEqual(['Caleb', 'Fenna', 'Orin', 'Brynn', 'Hal', 'Mylo', 'Doren', 'Vesper']);
    expect(pickUniqueRecruitName('vanguard', ['Torin', 'Rowan'])).toBe('Caleb');
    expect(VILLAGE_RUINS.find((r) => r.id === 'stables')?.npcName).toBe('Alden');

    expect(PIXELS_PER_METER).toBe(32);
    expect(COST_UNIT_PX).toBe(640);
    expect(BLIGHT_CORE_CONTAGION_PX).toBe(640);
    expect(WATERSKIN_REFRESHED_PX).toBe(1280);
  });

  it('enforces v1.3 continuous distance costs per 640px (20m)', () => {
    const village = computeTerrainRates('village', 'cart', ['vanguard']);
    expect(village.stamPer640Px).toBe(0);
    expect(village.sustPer640Px).toBe(0);

    const road = computeTerrainRates('road', 'backpack', ['vanguard']);
    expect(road.stamPer640Px).toBe(5);
    expect(road.sustPer640Px).toBe(2.5);

    const forest = computeTerrainRates('forest', 'backpack', ['vanguard']);
    expect(forest.stamPer640Px).toBe(7.5);
    expect(forest.sustPer640Px).toBe(5);

    expect(computeTerrainRates('roots', 'backpack', ['vanguard']).stamPer640Px).toBe(5);
    expect(computeTerrainRates('roots', 'backpack', ['scout']).stamPer640Px).toBe(2.5);
    expect(computeTerrainRates('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeTerrainRates('mud', 'cart', ['hunter']);
    expect(mudCart.stamPer640Px).toBe(22.5);
    expect(mudCart.wheelPer640Px).toBe(-10);
    expect(computeTerrainRates('mud', 'cart', ['vanguard']).stamPer640Px).toBe(15);

    expect(computeTerrainRates('river', 'backpack', ['vanguard']).allowed).toBe(false);
    expect(computeTerrainRates('bridge', 'cart', ['vanguard']).allowed).toBe(true);
  });

  it('builds 3200x3840 world, palisade gate, 6 bridges, 8 salvages, 5 buildings, 13 patrols + Boss', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(3200);
    expect(WORLD_HEIGHT).toBe(3840);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyY).toBe(START_POS.y);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.y)).toBe('crater');

    // Palisade solid everywhere except Northern Gate (1600, 3456)
    expect(map.isSolidAt(GATE_POS.x, PALISADE_Y, 8)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 160, PALISADE_Y, 4)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x + 160, PALISADE_Y, 4)).toBe(true);

    // Bridges & Waterskin refill check
    expect(map.bridges.length).toBe(6);
    for (const b of map.bridges) {
      expect(map.isSolidAt(b.x, b.y, 4)).toBe(false);
      expect(map.canRefillWaterskinAt(b.x, b.y)).toBe(true);
    }

    // Structures & Patrol counts
    expect(map.buildings.length).toBe(5);
    expect(map.salvageCaches.length).toBe(8);
    expect(map.patrols.filter((p) => !p.isBoss).length).toBe(13);
    expect(map.patrols.filter((p) => p.isBoss).length).toBe(1);
    for (const p of map.patrols) {
      expect(map.isSolidAt(p.homeX, p.homeY, 8)).toBe(false);
    }
  });

  it('guarantees zero drain inside Ashenford Village and drains accurately outside', () => {
    const state = new WorldProofState();
    const startStam = state.party[0].stamina;
    const startSust = state.party[0].sustenance;

    // Move to Ashenford Village plaza (y > VILLAGE_TOP_Y) and march 640px inside Village
    state.partyX = 1600;
    state.partyY = VILLAGE_TOP_Y + 40;
    for (let i = 1; i <= 32; i++) {
      state.advanceMovement(1600 + (i % 2 === 0 ? 10 : -10), VILLAGE_TOP_Y + 40 + i);
    }
    expect(state.party[0].stamina).toBe(startStam);
    expect(state.party[0].sustenance).toBe(startSust);

    // Move back to Forest outside Gate and march 640px horizontally on woodland
    const wildState = new WorldProofState();
    let x = 2000;
    const y = 3200;
    wildState.partyX = x;
    wildState.partyY = y;
    for (let i = 0; i < 40; i++) {
      x += 16;
      wildState.advanceMovement(x, y);
    }
    // At least some measurable Stamina & Sustenance spent over 640px outside village
    expect(wildState.party[0].stamina).toBeLessThan(100);
    expect(wildState.party[0].sustenance).toBeLessThan(100);
  });
});
