import { describe, expect, it } from 'vitest';
import {
  BOSS_X,
  BOSS_Y,
  GATE_X,
  GATE_Y,
  MAP_COLS,
  MAP_ROWS,
  START_X,
  START_Y,
} from '../MapGen.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import {
  BLIGHT_CORE_CONTAGION_STEPS,
  canRefillWaterskinAt,
  computeStepCost,
  WATERSKIN_REFRESHED_STEPS,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Checkpoint 1.6 GDD v1.2 Rules, 24x28 Map & Rebalanced Costs', () => {
  it('locks the 6 primary specialist names, recruit pool, and Alden NPC', () => {
    expect(SPECIALISTS.vanguard.primaryName).toBe('Torin');
    expect(SPECIALISTS.hunter.primaryName).toBe('Rowan');
    expect(SPECIALISTS.scout.primaryName).toBe('Pip');
    expect(SPECIALISTS.cook.primaryName).toBe('Bramwell');
    expect(SPECIALISTS.tinker.primaryName).toBe('Tamsin');
    expect(SPECIALISTS.herbalist.primaryName).toBe('Oona');
    expect(RECRUIT_NAME_POOL).toEqual(['Caleb', 'Fenna', 'Orin', 'Brynn', 'Hal', 'Mylo', 'Doren', 'Vesper']);
    expect(pickUniqueRecruitName('vanguard', ['Torin', 'Rowan'])).toBe('Caleb');
    expect(VILLAGE_RUINS.find((r) => r.id === 'stables')?.npcName).toBe('Alden');
  });

  it('enforces v1.2 rebalanced movement costs and 6-step pacing constants', () => {
    expect(BLIGHT_CORE_CONTAGION_STEPS).toBe(6);
    expect(WATERSKIN_REFRESHED_STEPS).toBe(6);

    const trail = computeStepCost('trail', 'backpack', ['vanguard']);
    expect(trail.stamCost).toBe(2);
    expect(trail.sustCost).toBe(1);
    expect(trail.stamCost * 10).toBe(20);
    expect(trail.sustCost * 10).toBe(10);

    const forest = computeStepCost('forest', 'backpack', ['vanguard']);
    expect(forest.stamCost).toBe(3);
    expect(forest.sustCost).toBe(2);
    expect(forest.stamCost * 10).toBe(30);
    expect(forest.sustCost * 10).toBe(20);

    expect(computeStepCost('roots', 'backpack', ['vanguard']).stamCost).toBe(2);
    expect(computeStepCost('roots', 'backpack', ['scout']).stamCost).toBe(1);
    expect(computeStepCost('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeStepCost('mud', 'cart', ['hunter']);
    expect(mudCart.stamCost).toBe(9);
    expect(mudCart.wheelDelta).toBe(-4);
    expect(computeStepCost('mud', 'cart', ['vanguard']).stamCost).toBe(6);

    expect(computeStepCost('river', 'backpack', ['vanguard']).allowed).toBe(false);
    expect(computeStepCost('river_bridge', 'cart', ['vanguard']).allowed).toBe(true);
    expect(computeStepCost('river_bridge', 'cart', ['vanguard']).stamCost).toBe(3);
  });

  it('builds 24x28 grid, continuous Row 27 palisade, Gate (12, 27), and continuous rivers with 2-3 bridges', () => {
    const state = new WorldProofState();
    expect(state.grid.length).toBe(MAP_ROWS);
    expect(state.grid[0].length).toBe(MAP_COLS);
    expect(MAP_COLS).toBe(24);
    expect(MAP_ROWS).toBe(28);
    expect(state.partyX).toBe(START_X);
    expect(state.partyY).toBe(START_Y);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(state.grid[BOSS_Y][BOSS_X].terrain).toBe('crater');

    // Row 27 palisade impassable except Gate (12, 27); zero props on Row 27 or within Gate radius 3
    for (let x = 0; x < MAP_COLS; x++) {
      const tile = state.grid[GATE_Y][x];
      expect(tile.prop).toBeUndefined();
      if (x === GATE_X) {
        expect(tile.terrain).toBe('gate');
        expect(computeStepCost(tile.terrain, 'cart', ['vanguard']).allowed).toBe(true);
      } else {
        expect(tile.terrain).toBe('wall');
        expect(computeStepCost(tile.terrain, 'backpack', ['scout']).allowed).toBe(false);
      }
    }
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        if (Math.abs(x - GATE_X) + Math.abs(y - GATE_Y) <= 3) {
          expect(state.grid[y][x].prop).toBeUndefined();
        }
      }
    }

    // Verify 2 continuous east-west rivers (Z1 rows 21-22, Z2 rows 12-13) with 2-3 bridges each
    for (const [rStart, rEnd] of [
      [21, 22],
      [12, 13],
    ]) {
      let bridgeCount = 0;
      let sampleBridge: { x: number; y: number } | null = null;
      for (let x = 0; x < MAP_COLS; x++) {
        let colHasWater = false;
        for (let y = rStart; y <= rEnd; y++) {
          const t = state.grid[y][x].terrain;
          if (t === 'river' || t === 'river_bridge') {
            colHasWater = true;
            if (t === 'river_bridge') {
              bridgeCount++;
              sampleBridge = { x, y };
            }
          }
        }
        expect(colHasWater).toBe(true);
      }
      expect(bridgeCount).toBeGreaterThanOrEqual(2);
      expect(bridgeCount).toBeLessThanOrEqual(3);
      expect(sampleBridge).not.toBeNull();
      expect(canRefillWaterskinAt(state.grid, sampleBridge!.x, sampleBridge!.y)).toBe(true);
    }

    // Forest -> Worn Trail after 2 passes on (12, 25)
    expect(state.grid[25][12].terrain).toBe('forest');
    expect(state.moveTo(12, 25)).toBe(true);
    expect(state.grid[25][12].terrain).toBe('forest');
    expect(state.moveTo(12, 26)).toBe(true);
    expect(state.moveTo(12, 25)).toBe(true);
    expect(state.grid[25][12].terrain).toBe('trail');
  });
});
