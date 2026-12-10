import { describe, expect, it } from 'vitest';
import {
  applyCampRecoveryAndDawn,
  beginCampNight,
  calculateCampPreview,
  createDefaultCampPlan,
  isAtWaystationCamp,
} from '../CampSystem.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { START_POS, WAYSTATION_1_POS, WAYSTATION_2_POS } from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';

describe('Gate 3.3 CampSystem & Defeat Respawn Lifecycle', () => {
  it('detects Waystation 0% ambush vs Wilderness ambush formula with Torch and Watchers', () => {
    const state = new WorldProofState();

    // Waystation 1 (<24m) -> always 0% Ambush
    state.partyX = WAYSTATION_1_POS.x + 8;
    state.partyZ = WAYSTATION_1_POS.z;
    expect(isAtWaystationCamp(state.partyX, state.partyZ)).toBe(true);
    const wsPlan = createDefaultCampPlan(state);
    expect(calculateCampPreview(state, wsPlan).ambushRiskPct).toBe(0);

    state.partyX = WAYSTATION_2_POS.x - 10;
    state.partyZ = WAYSTATION_2_POS.z;
    expect(isAtWaystationCamp(state.partyX, state.partyZ)).toBe(true);

    // Wilderness Z1 (z=860): base 35% - 15% torch - 25% Rowan watch + clamp 0..80
    state.partyX = 400;
    state.partyZ = 860;
    expect(isAtWaystationCamp(state.partyX, state.partyZ)).toBe(false);

    const noWatch = calculateCampPreview(state, {
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(noWatch.ambushRiskPct).toBe(35);

    const torchOnly = calculateCampPreview(state, {
      rationTier: 'standard',
      burnTorch: true,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(torchOnly.ambushRiskPct).toBe(20);

    const rowanWatch = calculateCampPreview(state, {
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'watch', cook: 'rest', herbalist: 'rest' },
    });
    expect(rowanWatch.ambushRiskPct).toBe(10); // 35 - 25 = 10%

    // Z3 wilderness (55%) + no torch + Torin watch (20%) = 35%
    state.partyZ = 220;
    const z3Preview = calculateCampPreview(state, {
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'watch', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(z3Preview.ambushRiskPct).toBe(35);
  });

  it('applies Bramwell -1p cook discount, Oona Tend Wounds cleanse/+20%, Tamsin tinker, and all 3 Ration tiers', () => {
    const state = new WorldProofState();
    state.partyX = WAYSTATION_1_POS.x;
    state.partyZ = WAYSTATION_1_POS.z;
    state.inventory.addItem('provisions', 4);
    state.inventory.addItem('war_salvage', 1);

    // Damage & blight party first
    for (const m of state.party) {
      m.hp = 20;
      m.stamina = 10;
      m.sustenance = 30;
      m.blighted = true;
    }
    state.valorPoints = 1;

    // Bramwell cooking cuts Standard 2p -> 1p; Oona tending cleanses all & heals +20% extra to others
    const plan = {
      rationTier: 'standard' as const,
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'watch', cook: 'cook_tinker', herbalist: 'tend' } as const,
    };
    const res = beginCampNight(state, plan);
    expect(res.ok).toBe(true);
    expect(res.ambushed).toBe(false);
    expect(state.inventory.countItem('provisions')).toBe(7); // 4+4 starter - 1p discounted
    expect(state.valorPoints).toBe(6);
    expect(state.day).toBe(2);
    expect(state.time.timeHours).toBe(6.0);
    expect(state.party.every((m) => !m.blighted)).toBe(true);
    expect(state.party.every((m) => m.sustenance === 100)).toBe(true);
    // Vanguard rested at Waystation (65% + 20% Oona tend = +85% of 115 = 98 + 20 -> capped 115)
    expect(state.party[0].hp).toBe(115);
    expect(state.party[0].stamina).toBe(100);
    // Hunter kept watch (20% + 20% Oona = +40% of 75 = 30 -> 50 HP, +50% stam -> 60)
    expect(state.party[1].hp).toBe(50);
    expect(state.party[1].stamina).toBe(60);

    // Non-herbalist Assist Rest grants +10% (ASSIST_REST_BONUS_PCT) HP healing to other crew
    state.party[0].hp = 20;
    state.party[2].hp = 20;
    applyCampRecoveryAndDawn(state, {
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'tend', cook: 'rest', herbalist: 'rest' },
      isWaystation: false,
      zone: 1,
    });
    // Wilderness Standard (45%) + Rowan Assist Rest (+10%) = 55% of 115 (63) + 20 = 83 HP
    expect(state.party[0].hp).toBe(20 + Math.round(115 * 0.55));
    // Bramwell Cook also receives +10% assist bonus (95 * 0.55 = 52 + 20 = 72)
    expect(state.party[2].hp).toBe(20 + Math.round(95 * 0.55));
    state.party[0].hp = 115;

    // No Rations drops HP -10%, Sust <= 20, Stamina = 0
    const starve = beginCampNight(state, {
      rationTier: 'none',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(starve.ok).toBe(true);
    expect(state.party[0].stamina).toBe(0);
    expect(state.party[0].sustenance).toBeLessThanOrEqual(20);
    expect(state.party[0].hp).toBe(115 - Math.round(115 * 0.10));

    // Tamsin converts 1 War Salvage -> 1 Field Bandage when no damaged Cart
    state.party.push({
      ...state.party[0],
      id: 'tinker',
      name: 'Tamsin',
      title: 'Tinker',
    });
    const bandBefore = state.inventory.countItem('field_bandage');
    applyCampRecoveryAndDawn(state, {
      rationTier: 'standard',
      burnTorch: false,
      roles: { tinker: 'cook_tinker' },
      isWaystation: true,
      zone: 1,
    });
    expect(state.inventory.countItem('war_salvage')).toBe(0);
    expect(state.inventory.countItem('field_bandage')).toBe(bandBefore + 1);
  });

  it('executes Wilderness Ambush order without double-deducting & applies Well-Fed for strictly 1 battle', () => {
    const state = new WorldProofState();
    state.partyX = 400;
    state.partyZ = 860;
    state.inventory.addItem('provisions', 2); // total 6p
    for (const m of state.party) {
      m.hp = 30;
      m.stamina = 20;
    }

    // Hearty meal (4p, zero Bramwell cook) + Burn Torch (1) triggers Ambush (rng=0.05 < 20%)
    const res = beginCampNight(
      state,
      {
        rationTier: 'hearty',
        burnTorch: true,
        roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
      },
      () => 0.05
    );
    expect(res.ok).toBe(true);
    expect(res.ambushed).toBe(true);
    expect(res.surprised).toBe(true);
    // Supplies deducted ONCE immediately
    expect(state.inventory.countItem('provisions')).toBe(2);
    expect(state.inventory.countItem('torch')).toBe(1);
    // Recovery has NOT been applied yet (pending Ambush victory)
    expect(state.party[0].hp).toBe(30);
    expect(state.pendingCampRecovery).not.toBeNull();
    expect(state.day).toBe(1);

    // Winning ambush triggers recovery + Well-Fed + Dawn 06:00
    const summary = applyCampRecoveryAndDawn(state, state.pendingCampRecovery!);
    expect(summary).toContain('Well-Fed');
    expect(state.pendingCampRecovery).toBeNull();
    expect(state.campBuff).toEqual({ wellFed: true });
    expect(state.day).toBe(2);
    expect(state.party[0].hp).toBe(state.party[0].maxHp);
    expect(state.party[0].stamina).toBe(100);

    // Next CombatEngine receives +10% Max HP and +1 Move from campBuff.wellFed
    const engine1 = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Road Test',
      enemies: ['wolf'],
      party: state.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: m.level,
        xp: m.xp,
        hp: m.hp,
        maxHp: m.maxHp,
        stamina: m.stamina,
        blighted: m.blighted,
      })),
      valorPoints: state.valorPoints,
      transportTier: state.transport,
      wheelIntegrity: state.wheelIntegrity,
      muleCalmness: state.muleCalmness,
      campBuff: state.campBuff,
    });
    const torinUnit1 = engine1.units.find((u) => u.specialistId === 'vanguard')!;
    expect(torinUnit1.maxHp).toBe(Math.round(115 * 1.1));
    expect(torinUnit1.baseMove).toBe(5); // 4 base + 1 Well-Fed

    // Concluding 1 battle resets campBuff = null so Well-Fed NEVER becomes permanent
    state.applyCombatResult({
      outcome: 'victory',
      zone: 1,
      riskTier: 'road',
      roundsElapsed: 1,
      vpRemaining: 6,
      xpEarnedLiving: 10,
      xpEarnedDowned: 5,
      xpMultiplier: 1,
      antiFarmApplied: false,
      silverReward: 10,
      lootItems: [],
      creepDelta: 0,
      wheelDelta: 0,
      calmDelta: 0,
      crewOutcomes: state.party.map((m) => ({
        id: m.id,
        hp: m.maxHp,
        blighted: false,
        xpAdded: 10,
        oldLevel: m.level,
        newLevel: m.level,
        unlockedMilestones: [],
      })),
      enemiesSlain: 1,
    });
    expect(state.campBuff).toBeNull();

    // Ambush Defeat / Retreat clears pendingCampRecovery cleanly
    beginCampNight(
      state,
      { rationTier: 'none', burnTorch: false, roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' } },
      () => 0.01
    );
    expect(state.pendingCampRecovery).not.toBeNull();
    state.applyCombatResult({
      outcome: 'fled',
      zone: 1,
      riskTier: 'stalker',
      roundsElapsed: 1,
      vpRemaining: 4,
      xpEarnedLiving: 0,
      xpEarnedDowned: 0,
      xpMultiplier: 1,
      antiFarmApplied: false,
      silverReward: 0,
      lootItems: [],
      creepDelta: 0,
      wheelDelta: 0,
      calmDelta: 0,
      crewOutcomes: state.party.map((m) => ({
        id: m.id,
        hp: m.hp,
        blighted: false,
        xpAdded: 0,
        oldLevel: m.level,
        newLevel: m.level,
        unlockedMilestones: [],
      })),
      enemiesSlain: 0,
    });
    expect(state.pendingCampRecovery).toBeNull();
  });

  it('recovers defeated party at Ashenford Gate with 35% HP, -10% Silver, and +4% clamped Blight', () => {
    const state = new WorldProofState();
    state.partyX = 650;
    state.partyZ = 400;
    state.silver = 105;
    state.blightCreep = 98;
    for (const m of state.party) {
      m.hp = 0;
      m.stamina = 15;
      m.blighted = true;
    }

    state.recoverPartyAtAshenfordGate();
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
    expect(state.silver).toBe(94); // floor(105 * 0.90)
    expect(state.blightCreep).toBe(100); // clamped 0..100
    expect(state.valorPoints).toBe(6);
    expect(state.party[0].hp).toBe(Math.round(115 * 0.35));
    expect(state.party.every((m) => !m.blighted && m.stamina === 100)).toBe(true);
  });
});
