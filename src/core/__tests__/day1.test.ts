import { describe, expect, it } from 'vitest';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import { computeStepCost } from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Day 1 Pre-Code Sync & Visual Proof Rules', () => {
  it('locks the 6 primary specialist names and unique recruit pool', () => {
    expect(SPECIALISTS.vanguard.primaryName).toBe('Torin');
    expect(SPECIALISTS.hunter.primaryName).toBe('Rowan');
    expect(SPECIALISTS.scout.primaryName).toBe('Pip');
    expect(SPECIALISTS.cook.primaryName).toBe('Bramwell');
    expect(SPECIALISTS.tinker.primaryName).toBe('Tamsin');
    expect(SPECIALISTS.herbalist.primaryName).toBe('Oona');
    expect(RECRUIT_NAME_POOL).toEqual(['Caleb', 'Fenna', 'Orin', 'Brynn', 'Hal', 'Mylo', 'Doren', 'Vesper']);

    const used = ['Torin', 'Rowan', 'Bramwell', 'Oona'];
    const dupVanguard = pickUniqueRecruitName('vanguard', used);
    expect(dupVanguard).toBe('Caleb');
    expect(used).not.toContain(dupVanguard);
  });

  it('renames Wainwright & Stables NPC to Alden', () => {
    const stables = VILLAGE_RUINS.find((r) => r.id === 'stables');
    expect(stables?.npcName).toBe('Alden');
  });

  it('enforces frozen terrain and transport cost rules', () => {
    // Narrow Roots: Backpack only, Scout reduces 6 -> 4
    expect(computeStepCost('roots', 'backpack', ['vanguard']).stamCost).toBe(6);
    expect(computeStepCost('roots', 'backpack', ['scout']).stamCost).toBe(4);
    expect(computeStepCost('roots', 'mule', ['scout']).allowed).toBe(false);
    expect(computeStepCost('roots', 'cart', ['vanguard']).allowed).toBe(false);

    // Mud with Cart: 2x (24 Stam) normally, 1.25x (15 Stam) with Vanguard, -8 Wheel
    const mudCart = computeStepCost('mud', 'cart', ['hunter']);
    expect(mudCart.stamCost).toBe(24);
    expect(mudCart.wheelDelta).toBe(-8);
    const mudCartVanguard = computeStepCost('mud', 'cart', ['vanguard']);
    expect(mudCartVanguard.stamCost).toBe(15);
    expect(mudCartVanguard.wheelDelta).toBe(-8);

    // Spore Fog: Cook cuts Blighted chance 40% -> 10%
    expect(computeStepCost('spore', 'backpack', ['vanguard']).blightChance).toBe(40);
    expect(computeStepCost('spore', 'backpack', ['cook']).blightChance).toBe(10);
  });

  it('starts at (7, 18) with 4 starter crew and converts Forest -> Worn Trail after 2 passes', () => {
    const state = new WorldProofState();
    expect(state.partyX).toBe(7);
    expect(state.partyY).toBe(18);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(state.party.map((c) => c.name)).toEqual(['Torin', 'Rowan', 'Bramwell', 'Oona']);

    expect(state.grid[17][7].terrain).toBe('forest');
    expect(state.moveTo(7, 17)).toBe(true);
    expect(state.grid[17][7].passes).toBe(1);
    expect(state.grid[17][7].terrain).toBe('forest');

    expect(state.moveTo(7, 18)).toBe(true);
    expect(state.moveTo(7, 17)).toBe(true);
    expect(state.grid[17][7].passes).toBe(2);
    expect(state.grid[17][7].terrain).toBe('trail');
  });
});
