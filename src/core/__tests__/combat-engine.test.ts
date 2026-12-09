import { describe, expect, it } from 'vitest';
import {
  applyCrewXpToState,
  getCrewCombatStats,
  MONSTER_PROFILES,
  SPECIALIST_COMBAT_KITS,
  XP_TO_NEXT_LEVEL,
} from '../../data/combatData.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { GridInventory } from '../GridInventory.ts';
import { WorldProofState } from '../WorldProofState.ts';

function makeParty(level = 1, stamina = 100) {
  return [
    { id: 'vanguard' as const, name: 'Torin', level, xp: 0, hp: 999, maxHp: 999, stamina, blighted: false },
    { id: 'hunter' as const, name: 'Rowan', level, xp: 0, hp: 999, maxHp: 999, stamina, blighted: false },
    { id: 'cook' as const, name: 'Bramwell', level, xp: 0, hp: 999, maxHp: 999, stamina, blighted: false },
    { id: 'herbalist' as const, name: 'Oona', level, xp: 0, hp: 999, maxHp: 999, stamina, blighted: false },
  ];
}

describe('Gate 3.2 — Lv.1-8 Progression & CombatEngine (12x9)', () => {
  it('verifies cumulative 3,100 XP curve, stat growth, Lv.2 personal-only Stamina burn & Lv.3 Bramwell upgrade', () => {
    const totalXp = XP_TO_NEXT_LEVEL.reduce((s, v) => s + v, 0);
    expect(totalXp).toBe(3100);
    expect(XP_TO_NEXT_LEVEL).toEqual([100, 180, 280, 400, 540, 700, 900]);

    const lv1 = getCrewCombatStats('vanguard', 1);
    const lv4 = getCrewCombatStats('vanguard', 4);
    const lv8 = getCrewCombatStats('vanguard', 8);
    expect(lv4.atk).toBe(lv1.atk + 3);
    expect(lv4.def).toBe(lv1.def + 3);
    expect(lv4.maxHp).toBeGreaterThan(lv1.maxHp);
    expect(lv4.bossDmgMult).toBeCloseTo(1.15, 2);
    expect(lv8.allSkillDmgMult).toBeCloseTo(1.15, 2);
    expect(lv8.baseCritBonus).toBeCloseTo(0.15, 2);

    // Bramwell Lv.3 upgrades Pitch-Oil Flare
    expect(SPECIALIST_COMBAT_KITS.cook.skills[1].lv3Note).toContain('1.1');
    expect(SPECIALIST_COMBAT_KITS.cook.skills[1].lv3Note).toContain('Burn 3r');

    // Level-up helper unlocks milestones cleanly
    const member = { id: 'vanguard' as const, level: 1, xp: 0, hp: lv1.maxHp, maxHp: lv1.maxHp };
    const res = applyCrewXpToState(member, 290);
    expect(res.newLevel).toBe(3);
    expect(res.unlockedMilestones).toEqual([2, 3]);
    expect(member.maxHp).toBe(getCrewCombatStats('vanguard', 3).maxHp);

    // Lv.2 -15% Stamina burn applies ONLY per leveled individual, NOT stacked globally
    const state = new WorldProofState();
    state.party[0].level = 2; // Torin Lv.2 (-15% Stamina burn)
    state.party[1].level = 1; // Rowan Lv.1 (standard Stamina burn)
    state.partyX = 400;
    state.partyZ = 800; // Open road outside Ashenford
    state.advanceMovement(400, 740, false); // 60m march
    expect(state.party[0].stamina).toBeGreaterThan(state.party[1].stamina);
  });

  it('computes exact damage formula with DEF*0.6, Flank +30%, Exhausted -25% DMG, and Valor Points', () => {
    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Formula Skirmish',
      enemies: ['romero'],
      party: makeParty(1, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99, // zero crit
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) engine.obstacles[r][c] = 'none';

    const torin = engine.units.find((u) => u.specialistId === 'vanguard')!;
    const rowan = engine.units.find((u) => u.specialistId === 'hunter')!;
    const enemy = engine.units.find((u) => u.team === 'enemy')!;
    torin.col = 5;
    torin.row = 4;
    enemy.col = 6;
    enemy.row = 4;
    rowan.col = 6;
    rowan.row = 7;

    const startHp = enemy.hp;
    // Shield Strike = 1.0 * ATK (11) - DEF (4 * 0.6 = 2.4) -> round(8.6) = 9
    const strike = engine.executeSkill(torin.id, 0, enemy.col, enemy.row);
    expect(strike.ok).toBe(true);
    expect(startHp - enemy.hp).toBe(Math.max(2, Math.round(11 * 1.0 - 4 * 0.6)));
    engine.endAllyTurn();

    // Enemy takes its alternating slot, then next Ally slot opens for Rowan
    const slotAfterTorin = engine.getCurrentTurnSlot();
    if (slotAfterTorin?.team === 'enemy') {
      engine.executeEnemyTurn(slotAfterTorin.enemyId);
    }

    // Flank (+30%) because Torin is adjacent to enemy when Rowan shoots!
    const hpBeforeFlank = enemy.hp;
    expect(engine.selectAlly(rowan.id)).toBe(true);
    const arrowRes = engine.executeSkill(rowan.id, 0, enemy.col, enemy.row);
    expect(arrowRes.ok).toBe(true);
    // Rowan ATK 16 * 1.0 * 1.3 (Flank) - 4*0.6 = 20.8 - 2.4 = 18.4 -> 18
    expect(hpBeforeFlank - enemy.hp).toBe(Math.max(2, Math.round(16 * 1.0 * 1.3 - 4 * 0.6)));

    // Exhausted applies -25% DMG & -1 Move when party stamina is 0
    const exhEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Exhausted Skirmish',
      enemies: ['romero'],
      party: makeParty(1, 0),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    const exhTorin = exhEngine.units.find((u) => u.specialistId === 'vanguard')!;
    expect(exhTorin.exhausted).toBe(true);
    expect(exhEngine.getEffectiveAtk(exhTorin)).toBeCloseTo(exhTorin.atk * 0.75, 2);
    expect(exhEngine.getEffectiveMove(exhTorin)).toBe(3); // base 4 - 1
  });

  it('triggers Attack of Opportunity on engaged disengage unless Free Disengage active', () => {
    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'AoO Test',
      enemies: ['romero'],
      party: makeParty(1, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) engine.obstacles[r][c] = 'none';

    const torin = engine.units.find((u) => u.specialistId === 'vanguard')!;
    const enemy = engine.units.find((u) => u.team === 'enemy')!;
    torin.col = 5;
    torin.row = 4;
    enemy.col = 6;
    enemy.row = 4;

    const hpBefore = torin.hp;
    const mv = engine.moveUnit(torin.id, 3, 4);
    expect(mv.moved).toBe(true);
    expect(mv.aooTriggered).toBe(true);
    expect(torin.hp).toBeLessThan(hpBefore);
  });

  it('detonates 1-turn Orange Enemy Tell and supports Pip/Torin/Tamsin cancellation', () => {
    // 1) Boss Maw Tell detonation on Round+1 if uncanceled
    const mawEngine = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      encounterTitle: 'Maw Tell',
      gatekeeperId: 'z1',
      enemies: ['boss_maw'],
      party: makeParty(3, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) mawEngine.obstacles[r][c] = 'none';
    const maw = mawEngine.units.find((u) => u.monsterKind === 'boss_maw')!;
    const torin = mawEngine.units.find((u) => u.specialistId === 'vanguard')!;
    maw.col = 6;
    maw.row = 3;
    torin.col = 6;
    torin.row = 4;
    maw.pendingTell = {
      id: 'tell_maw_sweep',
      name: 'Rending Maw Sweep',
      tiles: [{ col: 6, row: 4 }],
      dmgMult: 1.55,
      statusEffect: 'bleed',
      statusRounds: 2,
    };
    mawEngine.turnSlots = [{ team: 'enemy', enemyId: maw.id }];
    mawEngine.turnCursor = 0;
    const hpBeforeDetonate = torin.hp;
    mawEngine.executeEnemyTurn(maw.id);
    expect(torin.hp).toBeLessThan(hpBeforeDetonate);
    expect(mawEngine.hasStatus(torin, 'bleed')).toBe(true);

    // 2) Cancel Tell with Torin [3] Ramming Cleave AND Pip [2] Expose Weakness AND Tamsin Shrapnel Trap
    const cancelEngine = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      encounterTitle: 'Tell Cancel',
      gatekeeperId: 'z1',
      enemies: ['boss_maw'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 3, xp: 0, hp: 120, maxHp: 120, stamina: 100, blighted: false },
        { id: 'scout', name: 'Pip', level: 3, xp: 0, hp: 85, maxHp: 85, stamina: 100, blighted: false },
        { id: 'tinker', name: 'Tamsin', level: 3, xp: 0, hp: 90, maxHp: 90, stamina: 100, blighted: false },
      ],
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) cancelEngine.obstacles[r][c] = 'none';
    const cMaw = cancelEngine.units.find((u) => u.monsterKind === 'boss_maw')!;
    const cTorin = cancelEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const cPip = cancelEngine.units.find((u) => u.specialistId === 'scout')!;
    const cTamsin = cancelEngine.units.find((u) => u.specialistId === 'tinker')!;
    cMaw.col = 6;
    cMaw.row = 3;
    cTorin.col = 6;
    cTorin.row = 4;
    cPip.col = 4;
    cPip.row = 2; // Within range 2 after Ramming Cleave pushes cMaw from (6,3) -> (6,2)
    cTamsin.col = 7;
    cTamsin.row = 3; // Within range 2 of (6,3)

    cMaw.pendingTell = { id: 't1', name: 'Sweep', tiles: [{ col: 6, row: 4 }], dmgMult: 1.5 };
    cancelEngine.selectAlly(cTorin.id);
    expect(cancelEngine.executeSkill(cTorin.id, 2, cMaw.col, cMaw.row).ok).toBe(true); // Ramming Cleave pushes cMaw -> (6,2)
    expect(cMaw.pendingTell).toBeNull();

    // Re-arm and cancel via Pip Expose Weakness
    cMaw.pendingTell = { id: 't2', name: 'Sweep', tiles: [{ col: 6, row: 4 }], dmgMult: 1.5 };
    cancelEngine.turnSlots = [{ team: 'ally' }];
    cancelEngine.turnCursor = 0;
    cancelEngine.selectAlly(cPip.id);
    expect(cancelEngine.executeSkill(cPip.id, 1, cMaw.col, cMaw.row).ok).toBe(true);
    expect(cMaw.pendingTell).toBeNull();

    // Tamsin Shrapnel Trap cancels enemy tell & stuns when stepped on
    cancelEngine.turnSlots = [{ team: 'ally' }];
    cancelEngine.turnCursor = 0;
    cancelEngine.selectAlly(cTamsin.id);
    expect(cancelEngine.executeSkill(cTamsin.id, 1, 6, 3).ok).toBe(true);
    expect(cancelEngine.traps.length).toBe(1);
    cMaw.pendingTell = { id: 't3', name: 'Sweep', tiles: [{ col: 6, row: 4 }], dmgMult: 1.5 };
    cMaw.movedThisTurn = false;
    const mv = cancelEngine.moveUnit(cMaw.id, 6, 3);
    expect(mv.trapped).toBe(true);
    expect(cMaw.pendingTell).toBeNull();
    expect(cancelEngine.hasStatus(cMaw, 'stunned')).toBe(true);
  });

  it('consumes real GridInventory items via [Q] Supply & [B] Bait (Retreat vs Boss Stun)', () => {
    const inv = new GridInventory(['vanguard', 'hunter']);
    inv.populateStarterLoadout();
    const startBandages = inv.getItemCount('field_bandage');
    const startProv = inv.getProvisionCount();
    expect(startBandages).toBeGreaterThanOrEqual(1);
    expect(startProv).toBeGreaterThanOrEqual(2);

    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Supply Skirmish',
      enemies: ['wolf'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 1, xp: 0, hp: 20, maxHp: 115, stamina: 100, blighted: false },
        { id: 'hunter', name: 'Rowan', level: 1, xp: 0, hp: 75, maxHp: 75, stamina: 100, blighted: false },
      ],
      valorPoints: 4,
      transportTier: 'mule',
      wheelIntegrity: 100,
      muleCalmness: 100,
      inventory: inv,
      rng: () => 0.99,
    });

    const sup = engine.useQuartermasterSupply('field_bandage');
    expect(sup.ok).toBe(true);
    expect(inv.getItemCount('field_bandage')).toBe(startBandages - 1);
    expect(engine.units[0].hp).toBe(48); // 20 + 28
    expect(engine.useQuartermasterSupply('waterskin').ok).toBe(false); // 1r cooldown

    // [B] Bait flees non-boss combat cleanly
    const bait = engine.dropQuartermasterBait();
    expect(bait.ok).toBe(true);
    expect(bait.outcome).toBe('fled');
    expect(inv.getProvisionCount()).toBe(startProv - 1);

    // [B] Bait on Boss Stuns Boss 1r (once per fight)
    const bossEngine = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      encounterTitle: 'Maw Boss',
      gatekeeperId: 'z1',
      enemies: ['boss_maw'],
      party: makeParty(3, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      inventory: inv,
    });
    const bossBait = bossEngine.dropQuartermasterBait();
    expect(bossBait.ok).toBe(true);
    expect(bossBait.outcome).toBe('boss_stunned');
    expect(bossEngine.hasStatus(bossEngine.units.find((u) => u.isBoss)!, 'stunned')).toBe(true);
    expect(bossEngine.dropQuartermasterBait().ok).toBe(false); // 1/fight limit
  });

  it('exercises all 4 AI archetypes, Gatekeepers Maw/Warrok (-12% Creep + pass unseal), and XP risk/anti-farm tiers', () => {
    expect(MONSTER_PROFILES.boss_maw.maxHp).toBe(210);
    expect(MONSTER_PROFILES.boss_maw.atk).toBe(18);
    expect(MONSTER_PROFILES.boss_maw.def).toBe(6);
    expect(MONSTER_PROFILES.boss_warrok.maxHp).toBe(420);
    expect(MONSTER_PROFILES.boss_warrok.atk).toBe(26);
    expect(MONSTER_PROFILES.boss_warrok.def).toBe(11);

    // 4 AI archetypes run without error or softlock
    const aiEngine = new CombatEngine({
      zone: 2,
      riskTier: 'veteran',
      encounterTitle: 'Mixed Squad AI',
      enemies: ['romero', 'wolf', 'brady', 'warzombie'],
      party: makeParty(4, 100),
      valorPoints: 6,
      transportTier: 'mule',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    expect(aiEngine.units.some((u) => u.isTransport && u.rigId === 'donkey')).toBe(true);
    for (let safety = 0; safety < 24 && aiEngine.outcome === 'active'; safety++) {
      const slot = aiEngine.getCurrentTurnSlot();
      if (!slot) break;
      if (slot.team === 'ally') {
        aiEngine.endAllyTurn();
      } else {
        const res = aiEngine.executeEnemyTurn(slot.enemyId);
        expect(res.acted).toBe(true);
      }
    }

    // Gatekeeper Boss Maw defeat reduces Blight Creep by -12% & unseals Z1->Z2 pass
    const state = new WorldProofState();
    state.blightCreep = 20;
    const bossCombat = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      encounterTitle: 'The Mire-Tusk Sovereign',
      gatekeeperId: 'z1',
      enemies: ['boss_maw'],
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
    });
    const mawUnit = bossCombat.units.find((u) => u.isBoss)!;
    mawUnit.hp = 1;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) bossCombat.obstacles[r][c] = 'none';
    const torin = bossCombat.units.find((u) => u.specialistId === 'vanguard')!;
    torin.col = mawUnit.col;
    torin.row = mawUnit.row + 1;
    bossCombat.selectAlly(torin.id);
    bossCombat.executeSkill(torin.id, 0, mawUnit.col, mawUnit.row);

    expect(bossCombat.outcome).toBe('victory');
    expect(bossCombat.lastResult?.creepDelta).toBe(-12);
    state.applyCombatResult(bossCombat.lastResult!);
    expect(state.gatekeepersDefeated.z1).toBe(true);
    expect(state.blightCreep).toBe(8);

    // Gatekeeper 2 Warrok defeat reduces Blight Creep by another -12% & unseals Z2->Z3 pass
    const z2Combat = new CombatEngine({
      zone: 2,
      riskTier: 'gatekeeper',
      encounterTitle: 'The Cinder-Bound Warlord',
      gatekeeperId: 'z2',
      enemies: ['boss_warrok'],
      party: makeParty(6, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    const warUnit = z2Combat.units.find((u) => u.isBoss)!;
    warUnit.hp = 1;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) z2Combat.obstacles[r][c] = 'none';
    const z2Torin = z2Combat.units.find((u) => u.specialistId === 'vanguard')!;
    z2Torin.col = warUnit.col;
    z2Torin.row = warUnit.row + 1;
    z2Combat.selectAlly(z2Torin.id);
    z2Combat.executeSkill(z2Torin.id, 0, warUnit.col, warUnit.row);
    expect(z2Combat.outcome).toBe('victory');
    expect(z2Combat.lastResult?.creepDelta).toBe(-12);

    // XP multipliers: veteran 1.25x, stalker 1.35x, anti-farm 0.5x
    const vetCombat = new CombatEngine({
      zone: 1,
      riskTier: 'veteran',
      encounterTitle: 'Vet',
      enemies: ['romero'],
      party: makeParty(1, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    vetCombat.units.find((u) => u.team === 'enemy')!.hp = 0;
    vetCombat.checkVictoryOrDefeat();
    expect(vetCombat.lastResult?.xpMultiplier).toBeCloseTo(1.25, 2);

    const stalkerCombat = new CombatEngine({
      zone: 1,
      riskTier: 'stalker',
      encounterTitle: 'Night Stalker',
      enemies: ['romero'],
      party: makeParty(1, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    stalkerCombat.units.find((u) => u.team === 'enemy')!.hp = 0;
    stalkerCombat.checkVictoryOrDefeat();
    expect(stalkerCombat.lastResult?.xpMultiplier).toBeCloseTo(1.35, 2);

    const lowZoneCombat = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Low Zone',
      enemies: ['romero'],
      party: makeParty(6, 100), // Lv.6 >= Rec Lv.3 + 3
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    lowZoneCombat.units.find((u) => u.team === 'enemy')!.hp = 0;
    lowZoneCombat.checkVictoryOrDefeat();
    expect(lowZoneCombat.lastResult?.antiFarmApplied).toBe(true);
    expect(lowZoneCombat.lastResult?.xpMultiplier).toBeCloseTo(0.5, 2);
  });
});
