import { describe, expect, it } from 'vitest';
import {
  applyCampRecoveryAndDawn,
  beginCampNight,
  calculateCampPreview,
  computeCrewCampPreviews,
  createDefaultCampPlan,
  isAtWaystationCamp,
} from '../CampSystem.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { projectTimeAfterHours } from '../TimeSystem.ts';
import { START_POS, WAYSTATION_1_POS, WAYSTATION_2_POS } from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';

describe('Gate 4.1A CampSystem (+8h/+4h, Honest Shifts, Half-Time Ambush & Dawn-Crossing Creep)', () => {
  it('detects Waystation 0% ambush vs rebalanced 55/65/75% Wilderness ambush formula with -15% Short Rest, -20% Torch & -30/-40% Watch', () => {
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

    // Wilderness Z1 (z=860): base 55% - 20% torch - 40% Rowan/Pip watch - 30% others, clamp 0..85
    state.partyX = 400;
    state.partyZ = 860;
    expect(isAtWaystationCamp(state.partyX, state.partyZ)).toBe(false);

    const noWatch = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(noWatch.ambushRiskPct).toBe(55);

    const torchOnly = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: true,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(torchOnly.ambushRiskPct).toBe(35); // 55 - 20

    const rowanWatch = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'watch', cook: 'rest', herbalist: 'rest' },
    });
    expect(rowanWatch.ambushRiskPct).toBe(15); // 55 - 40

    const shortNoWatch = calculateCampPreview(state, {
      durationMode: 'short_4h',
      rationTier: 'quick',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(shortNoWatch.ambushRiskPct).toBe(40); // 55 - 15

    // Z3 wilderness (75%) + no torch + Torin watch (-30%) = 45%
    state.partyZ = 220;
    const z3Preview = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'watch', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
    });
    expect(z3Preview.ambushRiskPct).toBe(45);
  });

  it('enforces 06:00 Dawn-Crossing Daily Creep, Bramwell >=1p floor, and honest Shift ST/HP bands matching live previews', () => {
    const state = new WorldProofState();
    state.partyX = 400;
    state.partyZ = 860;
    state.time.day = 2;
    state.time.timeHours = 11.0; // Midday 11:00 + 4h = 15:00 (0 dawns crossed)
    state.day = 2;
    state.inventory.addItem('provisions', 4);
    state.valorPoints = 1;

    for (const m of state.party) {
      m.hp = 20;
      m.stamina = 10;
      m.sustenance = 25;
      m.blighted = true;
    }

    // Bramwell on cook + Quick Rations (1p): cost MUST stay 1p (NEVER 0p free!)
    const shortQuickPlan = {
      durationMode: 'short_4h' as const,
      rationTier: 'quick' as const,
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'watch', cook: 'cook_tinker', herbalist: 'tend' } as const,
    };
    const shortPrev = calculateCampPreview(state, shortQuickPlan);
    expect(shortPrev.rationCost).toBe(1);
    expect(shortPrev.projectedClock.formattedTime).toBe('15:00');
    expect(shortPrev.projectedClock.dawnsCrossed).toBe(0);

    const creepBefore = state.blightCreep;
    const shortRes = beginCampNight(state, shortQuickPlan, () => 0.99);
    expect(shortRes.ok).toBe(true);
    expect(state.inventory.countItem('provisions')).toBe(7); // 8 - 1p
    expect(state.valorPoints).toBe(4); // 1 + 3
    expect(state.time.getFormattedTime()).toBe('15:00');
    expect(state.blightCreep).toBe(creepBefore); // NO Dawn crossed -> NO Daily Creep!
    // Honest Short Rest ST bands: Rest +45 (55%), Task +30 (40%), Watch +15 (25%)
    expect(state.party[0].stamina).toBe(55);
    expect(state.party[1].stamina).toBe(25);
    expect(state.party[2].stamina).toBe(40);
    expect(state.party[3].stamina).toBe(40);
    expect(state.party.every((m) => m.sustenance === 75)).toBe(true);
    expect(state.party.every((m) => !m.blighted)).toBe(true);

    // Short Rest No Rations: ZERO starvation penalty (-10% HP) and ZERO Exhausted penalty, 0% Sust gain
    const hpPreNoRat = state.party[0].hp;
    const shortNoRatRes = beginCampNight(
      state,
      {
        durationMode: 'short_4h',
        rationTier: 'none',
        burnTorch: false,
        roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
      },
      () => 0.99
    );
    expect(shortNoRatRes.ok).toBe(true);
    expect(state.party[0].hp).toBeGreaterThan(hpPreNoRat);
    expect(state.party[0].stamina).toBe(100); // 55 + 45
    expect(state.party[0].sustenance).toBe(75); // 0% gain

    // Full Camp (+8h) starting at 22:30 -> 06:30 next day (1 dawn crossed -> +4.5% Daily Creep)
    state.time.day = 2;
    state.time.timeHours = 22.5;
    state.day = 2;
    for (const m of state.party) {
      m.hp = 20;
      m.stamina = 10;
    }
    const fullPlan = {
      durationMode: 'full_8h' as const,
      rationTier: 'standard' as const,
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'watch', cook: 'cook_tinker', herbalist: 'tend' } as const,
    };
    const previews = computeCrewCampPreviews(state, fullPlan, false);
    const fullRes = beginCampNight(state, fullPlan, () => 0.99);
    expect(fullRes.ok).toBe(true);
    expect(state.day).toBe(3);
    expect(state.time.getFormattedTime()).toBe('06:30');
    expect(state.blightCreep).toBeCloseTo(creepBefore + 4.5, 1);
    // Live preview parity & honest ST shifts (100% REST / 80% TASK / 55% WATCH)
    expect(state.party[0].stamina).toBe(100);
    expect(state.party[1].stamina).toBe(55);
    expect(state.party[2].stamina).toBe(80);
    expect(state.party[3].stamina).toBe(80);
    expect(state.party[0].hp).toBe(previews.vanguard.hpAfter);
    expect(state.party[1].hp).toBe(previews.hunter.hpAfter);
    // Watch gets 50% meal HP recovery
    expect(state.party[1].hp - 20).toBe(Math.round(75 * 0.65 * 0.5));

    // Full Camp No Rations drops HP -10%, Sust <= 20, Stamina = 0
    const prevHp = state.party[0].hp;
    const starve = beginCampNight(
      state,
      {
        durationMode: 'full_8h',
        rationTier: 'none',
        burnTorch: false,
        roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
      },
      () => 0.99
    );
    expect(starve.ok).toBe(true);
    expect(state.party[0].stamina).toBe(0);
    expect(state.party[0].sustenance).toBeLessThanOrEqual(20);
    expect(state.party[0].hp).toBe(prevHp - Math.round(115 * 0.10));

    // Tamsin converts 1 War Salvage -> 1 Field Bandage at Waystation
    state.partyX = WAYSTATION_1_POS.x;
    state.partyZ = WAYSTATION_1_POS.z;
    state.inventory.addItem('war_salvage', 1);
    state.party.push({
      ...state.party[0],
      id: 'tinker',
      name: 'Tamsin',
      title: 'Tinker',
    });
    const bandBefore = state.inventory.countItem('field_bandage');
    applyCampRecoveryAndDawn(state, {
      durationMode: 'safe_dawn',
      remainingHours: 8,
      rationTier: 'standard',
      burnTorch: false,
      roles: { tinker: 'cook_tinker' },
      isWaystation: true,
      zone: 1,
    });
    expect(state.inventory.countItem('war_salvage')).toBe(0);
    expect(state.inventory.countItem('field_bandage')).toBe(bandBefore + 1);
  });

  it('executes exact Half-Time Ambush clock flow: Victory finishes second half; Defeat/Bait leaves half elapsed with zero recovery', () => {
    const state = new WorldProofState();
    state.partyX = 400;
    state.partyZ = 860;
    state.time.day = 2;
    state.time.timeHours = 22.0; // 22:00 + 8h -> half at Day 3 02:00 (0 dawns), second half at Day 3 06:00 (1 dawn!)
    state.day = 2;
    state.inventory.addItem('provisions', 2); // total 6p
    for (const m of state.party) {
      m.hp = 30;
      m.stamina = 20;
    }

    const p0 = projectTimeAfterHours(2, 22.0, 4);
    expect(p0.day).toBe(3);
    expect(p0.formattedTime).toBe('02:00');
    expect(p0.dawnsCrossed).toBe(0);

    // Hearty meal (4p) + Burn Torch (1) triggers Ambush (rng=0.05 < 35%)
    const res = beginCampNight(
      state,
      {
        durationMode: 'full_8h',
        rationTier: 'hearty',
        burnTorch: true,
        roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' },
      },
      () => 0.05
    );
    expect(res.ok).toBe(true);
    expect(res.ambushed).toBe(true);
    expect(res.surprised).toBe(true);
    expect(res.firstHalfHours).toBe(4);
    expect(res.remainingHours).toBe(4);
    // Supplies deducted ONCE immediately; clock advanced ONLY FIRST HALF (Day 3 02:00, 0 dawns -> 0% creep)
    expect(state.inventory.countItem('provisions')).toBe(2);
    expect(state.inventory.countItem('torch')).toBe(1);
    expect(state.day).toBe(3);
    expect(state.time.getFormattedTime()).toBe('02:00');
    expect(state.blightCreep).toBe(0);
    // Recovery NOT applied yet
    expect(state.party[0].hp).toBe(30);
    expect(state.pendingCampRecovery).not.toBeNull();

    // Winning ambush advances REMAINING HALF (+4h -> Day 3 06:00, 1 dawn -> +4.5% creep) + applies Well-Fed recovery
    const summary = applyCampRecoveryAndDawn(state, state.pendingCampRecovery!);
    expect(summary).toContain('Well-Fed');
    expect(state.pendingCampRecovery).toBeNull();
    expect(state.campBuff).toEqual({ wellFed: true });
    expect(state.day).toBe(3);
    expect(state.time.getFormattedTime()).toBe('06:00');
    expect(state.blightCreep).toBeCloseTo(4.5, 1);
    expect(state.party[0].hp).toBe(state.party[0].maxHp);
    expect(state.party[0].stamina).toBe(100);

    // Verify CombatEngine receives Well-Fed (+10% HP, +1 Move)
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
    expect(torinUnit1.baseMove).toBe(5);

    // Bait Retreat or Defeat clears pendingCampRecovery without advancing second half or applying recovery
    state.time.day = 3;
    state.time.timeHours = 12.0;
    state.party[0].hp = 40;
    const retreatCamp = beginCampNight(
      state,
      { durationMode: 'short_4h', rationTier: 'none', burnTorch: false, roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest' } },
      () => 0.01
    );
    expect(retreatCamp.ambushed).toBe(true);
    expect(retreatCamp.firstHalfHours).toBe(2);
    expect(state.time.getFormattedTime()).toBe('14:00'); // Half of 4h elapsed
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
    expect(state.time.getFormattedTime()).toBe('14:00'); // Second half NOT applied
    expect(state.party[0].hp).toBe(40); // Recovery NOT applied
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
