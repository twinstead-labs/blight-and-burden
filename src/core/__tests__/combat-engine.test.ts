import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyCrewXpToState,
  getCrewCombatStats,
  MONSTER_PROFILES,
  SPECIALIST_COMBAT_KITS,
  XP_TO_NEXT_LEVEL,
} from '../../data/combatData.ts';
import { getItemDef } from '../../data/items.ts';
import { AudioManager } from '../AudioManager.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { GridInventory } from '../GridInventory.ts';
import { findWorldPath } from '../Pathfinder.ts';
import { getLeadPartitionOffer, installLeadLinedPartition } from '../VillageEconomy.ts';
import { evaluateMapClick } from '../WorldMapTravel.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { isQaHotkeyAllowed } from '../../scenes/DioramaScene.ts';
import { mapClientPointToWorld } from '../../ui/WorldMapModal.ts';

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

    // Ranged bow shot NEVER receives melee flanking bonus even with Torin adjacent
    const hpBeforeBow = enemy.hp;
    expect(engine.selectAlly(rowan.id)).toBe(true);
    const arrowRes = engine.executeSkill(rowan.id, 0, enemy.col, enemy.row);
    expect(arrowRes.ok).toBe(true);
    expect(hpBeforeBow - enemy.hp).toBe(Math.max(2, Math.round(16 * 1.0 - 4 * 0.6)));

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
    expect(MONSTER_PROFILES.boss_maw.maxHp).toBe(380);
    expect(MONSTER_PROFILES.boss_maw.atk).toBe(25);
    expect(MONSTER_PROFILES.boss_maw.def).toBe(9);
    expect(MONSTER_PROFILES.boss_warrok.maxHp).toBe(680);
    expect(MONSTER_PROFILES.boss_warrok.atk).toBe(35);
    expect(MONSTER_PROFILES.boss_warrok.def).toBe(14);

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

  it('grants +1 VP on Tactical Hold (0 VP after move/act), routes BFS AI around obstacles & revives downed crew at 15% HP', () => {
    const holdEngine = new CombatEngine({
      zone: 1,
      arenaType: 'forest_clearing',
      riskTier: 'road',
      encounterTitle: 'VP Hold & BFS',
      enemies: ['wolf', 'romero'],
      party: makeParty(1, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    expect(holdEngine.arenaType).toBe('forest_clearing');

    // Holding without moving or acting grants +1 VP
    const holdRes = holdEngine.endAllyTurn();
    expect(holdRes.vpGained).toBe(1);
    expect(holdEngine.valorPoints).toBe(5);

    // Advance enemy turn, then move an ally -> ending turn must grant 0 VP
    const es1 = holdEngine.getCurrentTurnSlot();
    if (es1?.team === 'enemy') holdEngine.executeEnemyTurn(es1.enemyId);
    for (let r = 0; r < holdEngine.obstacles.length; r++) {
      for (let c = 0; c < holdEngine.obstacles[r].length; c++) holdEngine.obstacles[r][c] = 'none';
    }
    const rowan = holdEngine.units.find((u) => u.specialistId === 'hunter')!;
    holdEngine.selectAlly(rowan.id);
    const rowanReach = holdEngine.getReachableTiles(rowan.id);
    expect(rowanReach.length).toBeGreaterThan(0);
    holdEngine.moveUnit(rowan.id, rowanReach[0].col, rowanReach[0].row);
    const afterMoveHold = holdEngine.endAllyTurn();
    expect(afterMoveHold.vpGained).toBe(0);
    expect(holdEngine.valorPoints).toBe(5);

    // Capped at 6 VP
    const capEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'VP Cap',
      enemies: ['wolf'],
      party: makeParty(1, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    expect(capEngine.endAllyTurn().vpGained).toBe(0);
    expect(capEngine.valorPoints).toBe(6);

    // Full BFS AI navigates cleanly around horizontal rock barrier (cols 2..8 at row 4) + passes through friendly ally
    const bfsEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'BFS Detour',
      enemies: ['wolf', 'romero'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 1, xp: 0, hp: 115, maxHp: 115, stamina: 100, blighted: false },
      ],
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) bfsEngine.obstacles[r][c] = 'none';
    for (let c = 2; c <= 8; c++) bfsEngine.obstacles[4][c] = 'rock';
    const bTorin = bfsEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const bWolf = bfsEngine.units.find((u) => u.monsterKind === 'wolf')!;
    const bRomero = bfsEngine.units.find((u) => u.monsterKind === 'romero')!;
    bTorin.col = 5;
    bTorin.row = 6;
    bWolf.col = 5;
    bWolf.row = 2;
    bRomero.col = 5;
    bRomero.row = 3; // directly between wolf and rock wall -> wolf passes through romero & routes around col 1 or 9!
    bfsEngine.turnSlots = [{ team: 'enemy', enemyId: bWolf.id }];
    bfsEngine.turnCursor = 0;
    const stepWolf = bfsEngine.executeEnemyTurn(bWolf.id);
    expect(stepWolf.stepsTaken).toBeGreaterThan(0);
    expect(bWolf.col !== 5 || bWolf.row !== 2).toBe(true);

    // Target preview helper detects in_range, flank, and blocked_los accurately
    const prevEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Preview',
      enemies: ['romero'],
      party: makeParty(1, 100),
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) prevEngine.obstacles[r][c] = 'none';
    const pTorin = prevEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const pRowan = prevEngine.units.find((u) => u.specialistId === 'hunter')!;
    const pFoe = prevEngine.units.find((u) => u.team === 'enemy')!;
    pFoe.col = 5;
    pFoe.row = 3;
    pTorin.col = 4;
    pTorin.row = 3;
    prevEngine.obstacles[4][5] = 'tree';
    // From (5, 7) Rowan is blocked by tree at (5,4)
    expect(prevEngine.evaluateTargetPreviewFrom(pRowan.id, 5, 7, 0)[0]?.status).toBe('blocked_los');
    // From (7, 3) Rowan's ranged bow shot has clear LOS -> 'in_range' (ranged never gets melee flank!)
    expect(prevEngine.evaluateTargetPreviewFrom(pRowan.id, 7, 3, 0)[0]?.status).toBe('in_range');
    // Melee Bramwell on opposite tile (6, 3) gets PINCER +25% against pFoe (5, 3) with Torin at (4, 3)
    const pBram = prevEngine.units.find((u) => u.specialistId === 'cook')!;
    const meleePrev = prevEngine.evaluateTargetPreviewFrom(pBram.id, 6, 3, 0)[0];
    expect(meleePrev?.status).toBe('flank');
    expect(meleePrev?.positionKind).toBe('pincer');
    expect(meleePrev?.positionLabel).toBe('PINCER +25%');

    // Downed ally (0 HP) revives at 15% Max HP after victory + Bait preserves remaining Provisions stack
    const state = new WorldProofState();
    expect(state.inventory.countItem('provisions')).toBe(4);
    expect(state.provisions).toBe(4);
    const revEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Revive & Bait Sync',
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
      valorPoints: 4,
      transportTier: state.transport,
      wheelIntegrity: 100,
      muleCalmness: 100,
      inventory: state.inventory,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) revEngine.obstacles[r][c] = 'none';
    const rTorin = revEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const rRowan = revEngine.units.find((u) => u.specialistId === 'hunter')!;
    const rWolf = revEngine.units.find((u) => u.team === 'enemy')!;
    rTorin.hp = 0; // Downed mid-fight
    rWolf.hp = 1;
    rRowan.col = 5;
    rRowan.row = 6;
    rWolf.col = 5;
    rWolf.row = 3;
    revEngine.selectAlly(rRowan.id);
    revEngine.executeSkill(rRowan.id, 0, rWolf.col, rWolf.row);
    expect(revEngine.outcome).toBe('victory');
    const torinOutcome = revEngine.lastResult!.crewOutcomes.find((c) => c.id === 'vanguard')!;
    expect(torinOutcome.revived).toBe(true);
    expect(torinOutcome.hp).toBe(Math.max(1, Math.round(rTorin.maxHp * 0.15)));
    state.applyCombatResult(revEngine.lastResult!);
    expect(state.party[0].hp).toBe(Math.max(1, Math.round(state.party[0].maxHp * 0.15)));
    expect(state.provisions).toBeGreaterThanOrEqual(4);
  });

  it('Gate 3.2C: enforces rescaled bosses, Thick Hide / Iron Wall / <50% Enrage, Level-Gap Suppression, faction-only BFS & Blight Lair 1.4x loot', () => {
    // 1. Boss Maw (380/25/9, 5-enemy squad) & Boss Warrok (680/35/14, 5-enemy squad)
    expect(MONSTER_PROFILES.boss_maw.maxHp).toBe(380);
    expect(MONSTER_PROFILES.boss_maw.atk).toBe(25);
    expect(MONSTER_PROFILES.boss_maw.def).toBe(9);
    expect(MONSTER_PROFILES.boss_warrok.maxHp).toBe(680);
    expect(MONSTER_PROFILES.boss_warrok.atk).toBe(35);
    expect(MONSTER_PROFILES.boss_warrok.def).toBe(14);

    // 2. Lv.1 attacking Rec. Lv.3 Boss Maw triggers Level-Gap Suppression (-35% DMG, GLANCING!) + Thick Hide (-20%) + Enrage (<50% HP)
    const suppressEngine = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      gatekeeperId: 'z1',
      encounterTitle: 'The Mire-Tusk Sovereign',
      enemies: ['boss_maw', 'romero', 'romero', 'wolf', 'wolf'],
      party: makeParty(1, 100), // Lv.1 vs Rec. Lv.3 (gap >= 2)
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    expect(suppressEngine.units.filter((u) => u.team === 'enemy').length).toBe(5);
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) suppressEngine.obstacles[r][c] = 'none';
    const lv1Torin = suppressEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const lv3RefEngine = new CombatEngine({
      zone: 1,
      riskTier: 'gatekeeper',
      gatekeeperId: 'z1',
      encounterTitle: 'The Mire-Tusk Sovereign',
      enemies: ['boss_maw'],
      party: makeParty(3, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) lv3RefEngine.obstacles[r][c] = 'none';
    const lv3Torin = lv3RefEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const refMaw = lv3RefEngine.units.find((u) => u.monsterKind === 'boss_maw')!;
    const supMaw = suppressEngine.units.find((u) => u.monsterKind === 'boss_maw')!;
    lv1Torin.col = 5;
    lv1Torin.row = 4;
    supMaw.col = 5;
    supMaw.row = 3;
    lv3Torin.col = 5;
    lv3Torin.row = 4;
    refMaw.col = 5;
    refMaw.row = 3;

    const supBefore = supMaw.hp;
    suppressEngine.executeSkill(lv1Torin.id, 0, supMaw.col, supMaw.row);
    const lv1Dmg = supBefore - supMaw.hp;
    expect(suppressEngine.logs.some((l) => l.glancing)).toBe(true);

    const refBefore = refMaw.hp;
    lv3RefEngine.executeSkill(lv3Torin.id, 0, refMaw.col, refMaw.row);
    const lv3Dmg = refBefore - refMaw.hp;
    expect(lv1Dmg).toBeLessThan(lv3Dmg);

    // Enrage < 50% HP adds +15% ATK once
    refMaw.hp = Math.ceil(refMaw.maxHp * 0.5) + 1;
    const baseMawAtk = lv3RefEngine.getEffectiveAtk(refMaw);
    const lv3Rowan = lv3RefEngine.units.find((u) => u.specialistId === 'hunter')!;
    lv3Rowan.col = 5;
    lv3Rowan.row = 7;
    lv3RefEngine.endAllyTurn();
    const es = lv3RefEngine.getCurrentTurnSlot();
    if (es?.team === 'enemy') lv3RefEngine.executeEnemyTurn(es.enemyId);
    lv3RefEngine.selectAlly(lv3Rowan.id);
    lv3RefEngine.executeSkill(lv3Rowan.id, 0, refMaw.col, refMaw.row);
    expect(refMaw.hp).toBeLessThan(refMaw.maxHp * 0.5);
    expect(refMaw.enraged).toBe(true);
    expect(lv3RefEngine.getEffectiveAtk(refMaw)).toBeCloseTo(baseMawAtk * 1.15, 2);

    // 3. Strict Faction-Only BFS: enemy CANNOT pass through allied player tiles!
    const wallEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Frontline Choke',
      enemies: ['wolf'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 1, xp: 0, hp: 115, maxHp: 115, stamina: 100, blighted: false },
        { id: 'hunter', name: 'Rowan', level: 1, xp: 0, hp: 75, maxHp: 75, stamina: 100, blighted: false },
      ],
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) wallEngine.obstacles[r][c] = 'none';
    const wTorin = wallEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const wRowan = wallEngine.units.find((u) => u.specialistId === 'hunter')!;
    const wWolf = wallEngine.units.find((u) => u.monsterKind === 'wolf')!;
    // Seal off corner (0,0)-(1,1) with walls + Torin guarding (1,0), Rowan behind at (2,0)
    wallEngine.obstacles[1][0] = 'rock';
    wallEngine.obstacles[1][1] = 'rock';
    wTorin.col = 1;
    wTorin.row = 0;
    wRowan.col = 3;
    wRowan.row = 0;
    wWolf.col = 0;
    wWolf.row = 0;
    const wolfReach = wallEngine.getReachableTiles(wWolf.id);
    // Wolf is trapped behind Torin at (1,0) and rocks at (0,1)/(1,1): cannot walk THROUGH Torin to reach (2,0)
    expect(wolfReach.some((t) => t.col >= 2 && t.row === 0)).toBe(false);

    // 4. Blight Lair victory awards 1.4x XP, +20-35 Silver, and 2x War Salvage
    const lairEngine = new CombatEngine({
      zone: 1,
      riskTier: 'lair',
      lairId: 'lair_z1_west',
      encounterTitle: 'Thorn-Hollow Wolf Den',
      enemies: ['wolf', 'wolf'],
      party: makeParty(1, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) lairEngine.obstacles[r][c] = 'none';
    const lRowan = lairEngine.units.find((u) => u.specialistId === 'hunter')!;
    const wolves = lairEngine.units.filter((u) => u.team === 'enemy');
    wolves[0].hp = 1;
    wolves[1].hp = 1;
    lRowan.col = 5;
    lRowan.row = 6;
    wolves[0].col = 5;
    wolves[0].row = 3;
    wolves[1].col = 5;
    wolves[1].row = 4;
    lairEngine.selectAlly(lRowan.id);
    lairEngine.executeSkill(lRowan.id, 0, wolves[0].col, wolves[0].row);
    lairEngine.endAllyTurn();
    const s2 = lairEngine.getCurrentTurnSlot();
    if (s2?.team === 'enemy') lairEngine.executeEnemyTurn(s2.enemyId);
    const lTorin = lairEngine.units.find((u) => u.specialistId === 'vanguard')!;
    lTorin.col = 5;
    lTorin.row = 5;
    lairEngine.selectAlly(lTorin.id);
    lairEngine.executeSkill(lTorin.id, 0, wolves[1].col, wolves[1].row);
    expect(lairEngine.outcome).toBe('victory');
    expect(lairEngine.lastResult!.lairId).toBe('lair_z1_west');
    expect(lairEngine.lastResult!.xpMultiplier).toBeCloseTo(1.4, 2);
    expect(lairEngine.lastResult!.silverReward).toBe(25);
    expect(lairEngine.lastResult!.lootItems).toContainEqual({ itemId: 'war_salvage', qty: 2 });
  });

  it('Gate 4.1C: enforces BACKSTAB/PINCER/SURROUNDED, 1/round FREE STRIKE! + OVERWATCH, QA hotkey guard, 5:7 map projection, and combat audio mix', () => {
    // 1. Melee positioning: BACKSTAB (+25%), PINCER (+25%), SURROUNDED (+15% / +30%), +40% cap, Boss Thick Hide negation
    const posEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Positioning Rules',
      enemies: ['boss_maw'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 3, xp: 0, hp: 130, maxHp: 130, stamina: 100, blighted: false },
        { id: 'cook', name: 'Bramwell', level: 3, xp: 0, hp: 110, maxHp: 110, stamina: 100, blighted: false },
        { id: 'scout', name: 'Pip', level: 3, xp: 0, hp: 90, maxHp: 90, stamina: 100, blighted: false },
        { id: 'hunter', name: 'Rowan', level: 3, xp: 0, hp: 90, maxHp: 90, stamina: 100, blighted: false },
      ],
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) posEngine.obstacles[r][c] = 'none';

    const torin = posEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const bram = posEngine.units.find((u) => u.specialistId === 'cook')!;
    const pip = posEngine.units.find((u) => u.specialistId === 'scout')!;
    const rowan = posEngine.units.find((u) => u.specialistId === 'hunter')!;
    const maw = posEngine.units.find((u) => u.monsterKind === 'boss_maw')!;
    maw.col = 5;
    maw.row = 4;
    maw.facingYaw = 0; // Facing South (+Z, toward Row 8)

    // Front & side tiles have NO backstab
    torin.col = 5;
    torin.row = 5; // South (in front of maw)
    rowan.col = 7;
    rowan.row = 6; // Ranged
    expect(posEngine.evaluateMeleePositioning(torin, maw).kind).toBe('none');
    expect(posEngine.evaluateMeleePositioning(rowan, maw, rowan.col, rowan.row, true).kind).toBe('none');

    // Move allies off adjacent tiles to test solo rear (North, (5,3)) -> BACKSTAB +25%
    torin.col = 0;
    torin.row = 6;
    bram.col = 0;
    bram.row = 7;
    pip.col = 1;
    pip.row = 7;
    expect(posEngine.evaluateMeleePositioning(pip, maw, 5, 3)).toEqual({
      kind: 'backstab',
      bonusMult: 1.25,
      label: 'BACKSTAB +25%',
    });

    // Side vs opposite side without rear: Torin West (4,4), Bram East (6,4) -> PINCER +25%
    torin.col = 4;
    torin.row = 4;
    bram.col = 6;
    bram.row = 4;
    expect(posEngine.evaluateMeleePositioning(bram, maw)).toEqual({
      kind: 'pincer',
      bonusMult: 1.25,
      label: 'PINCER +25%',
    });

    // Non-opposite adjacent allies: Torin West (4,4), Pip South (5,5) -> SURROUNDED +15%
    torin.col = 4;
    torin.row = 4;
    bram.col = 5;
    bram.row = 5;
    expect(posEngine.evaluateMeleePositioning(bram, maw)).toEqual({
      kind: 'surrounded',
      bonusMult: 1.15,
      label: 'SURROUNDED +15%',
    });

    // Rear + ally adjacent -> BACKSTAB +40% (combined cap)
    pip.col = 5;
    pip.row = 3;
    expect(posEngine.evaluateMeleePositioning(pip, maw)).toEqual({
      kind: 'backstab',
      bonusMult: 1.4,
      label: 'BACKSTAB +40%',
    });

    // Execute Pip rear backstab vs Maw: Thick Hide negated & log records BACKSTAB +40%
    const hpBeforeBackstab = maw.hp;
    expect(posEngine.selectAlly(pip.id)).toBe(true);
    expect(posEngine.executeSkill(pip.id, 0, maw.col, maw.row).ok).toBe(true);
    expect(hpBeforeBackstab - maw.hp).toBeGreaterThan(0);
    const dmgLog = [...posEngine.logs].reverse().find((l) => l.type === 'damage');
    expect(dmgLog?.positionKind).toBe('backstab');
    expect(dmgLog?.positionLabel).toBe('BACKSTAB +40%');

    // 2. FREE STRIKE! Reaction & Overwatch rules (1/round limit)
    const fsEngine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Free Strike Rules',
      enemies: ['romero'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 2, xp: 0, hp: 120, maxHp: 120, stamina: 100, blighted: false },
        { id: 'cook', name: 'Bramwell', level: 2, xp: 0, hp: 100, maxHp: 100, stamina: 100, blighted: false },
        { id: 'scout', name: 'Pip', level: 2, xp: 0, hp: 85, maxHp: 85, stamina: 100, blighted: false },
      ],
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 12; c++) fsEngine.obstacles[r][c] = 'none';

    const fTorin = fsEngine.units.find((u) => u.specialistId === 'vanguard')!;
    const fBram = fsEngine.units.find((u) => u.specialistId === 'cook')!;
    const fPip = fsEngine.units.find((u) => u.specialistId === 'scout')!;
    const rom = fsEngine.units.find((u) => u.team === 'enemy')!;
    rom.col = 5;
    rom.row = 4;
    fTorin.col = 4;
    fTorin.row = 4;
    fBram.col = 6;
    fBram.row = 4;
    fPip.col = 5;
    fPip.row = 5;

    // Enemy has not acted yet -> hasReaction === true. Pip Quick Dirks gives free_disengage -> NO Free Strike!
    expect(rom.hasReaction).toBe(true);
    fsEngine.selectAlly(fPip.id);
    expect(fsEngine.executeSkill(fPip.id, 0, rom.col, rom.row).ok).toBe(true);
    const pipHp = fPip.hp;
    const pipMv = fsEngine.moveUnit(fPip.id, 5, 7);
    expect(pipMv.moved).toBe(true);
    expect(pipMv.aooTriggered).toBe(false);
    expect(fPip.hp).toBe(pipHp);

    // Torin disengages WITHOUT free_disengage -> provokes FREE STRIKE! AND immediately consumes rom.hasReaction!
    const torinHp = fTorin.hp;
    const torinMv = fsEngine.moveUnit(fTorin.id, 2, 4);
    expect(torinMv.moved).toBe(true);
    expect(torinMv.aooTriggered).toBe(true);
    expect(fTorin.hp).toBeLessThan(torinHp);
    expect(rom.hasReaction).toBe(false);
    expect(rom.isOverwatching).toBe(false);

    // 2nd ally (Bramwell) moving away in the SAME round does NOT get struck!
    const bramHp = fBram.hp;
    const bramMv = fsEngine.moveUnit(fBram.id, 8, 4);
    expect(bramMv.moved).toBe(true);
    expect(bramMv.aooTriggered).toBe(false);
    expect(fBram.hp).toBe(bramHp);

    // Acted enemy that holds position (cannot reach target) enters OVERWATCH and CAN Free Strike once;
    // acted enemy that ALREADY attacked does NOT hold Overwatch and CANNOT Free Strike.
    rom.hasReaction = false;
    rom.isOverwatching = false;
    rom.col = 1;
    rom.row = 1;
    fTorin.col = 8;
    fTorin.row = 7;
    fBram.col = 10;
    fBram.row = 7;
    fPip.col = 11;
    fPip.row = 7;
    fsEngine.turnSlots = [{ team: 'enemy', enemyId: rom.id }, { team: 'ally' }];
    fsEngine.turnCursor = 0;
    fsEngine.executeEnemyTurn(rom.id);
    expect(rom.hasReaction).toBe(false);
    expect(rom.isOverwatching).toBe(true);
    fTorin.col = rom.col + 1;
    fTorin.row = rom.row;
    fTorin.movedThisTurn = false;
    fTorin.actedThisRound = false;
    expect(fsEngine.getMovePath(fTorin.id, rom.col + 3, rom.row)?.triggersAoO).toBe(true);

    // 3. QA Hotkey Strict Ctrl+Shift+Alt Guard (ALL Modes)
    expect(isQaHotkeyAllowed(false, { ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
    expect(isQaHotkeyAllowed(false, { ctrlKey: true, shiftKey: true, altKey: true })).toBe(true);
    expect(isQaHotkeyAllowed(true, { ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);

    // 4. WorldMapModal 5:7 Coordinate Mapping Calibration
    const rect = { left: 100, top: 50, width: 350, height: 490 }; // exact 5:7 aspect
    const mid = mapClientPointToWorld(275, 295, rect);
    expect(mid.wx).toBeCloseTo(400, 1);
    expect(mid.wz).toBeCloseTo(560, 1);
    const br = mapClientPointToWorld(450, 540, rect);
    expect(br.wx).toBeCloseTo(800, 1);
    expect(br.wz).toBeCloseTo(1120, 1);

    // 5. AudioManager combat bus levels (normalized headroom mix)
    const am = new AudioManager(new WorldProofState());
    const snap = am.getBusStructureSnapshot();
    expect(snap.combatMusicNominal).toBeCloseTo(0.92, 2);
    expect(snap.combatSfxNominal).toBeCloseTo(0.56, 2);
    am.destroy();
  });

  it('Gate 4.2A: verifies 18 renamed medieval skills with preserved IDs, canonical 2x2 Blight Core, Lead-Lined Partition, Zone 3 Ash Scar burn, Lair relic loot & [M] Map routing', () => {
    // 1. All 18 medieval skill display names & preserved internal IDs
    expect(SPECIALIST_COMBAT_KITS.vanguard.skills.map((s) => [s.id, s.name])).toEqual([
      ['torin_shield_strike', 'Shield Bash'],
      ['torin_bulwark', 'Iron Bulwark'],
      ['torin_ramming_cleave', 'Sundering Cleave'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.hunter.skills.map((s) => [s.id, s.name])).toEqual([
      ['rowan_longbow_shot', 'Bodkin Shot'],
      ['rowan_vital_snipe', 'Heartseeker'],
      ['rowan_pinning_volley', 'Pinning Volley'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.scout.skills.map((s) => [s.id, s.name])).toEqual([
      ['pip_quick_dirks', 'Twin Dirks'],
      ['pip_expose_weakness', 'Mark Prey'],
      ['pip_shadow_flank', 'Shadowstep'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.cook.skills.map((s) => [s.id, s.name])).toEqual([
      ['bram_cleaver_sweep', 'Cleaver Hew'],
      ['bram_pitch_oil_flare', 'Hearth Brew'],
      ['bram_hearty_rally', 'Bonebreaker'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.herbalist.skills.map((s) => [s.id, s.name])).toEqual([
      ['oona_blight_lancet', 'Bitterthorn'],
      ['oona_field_triage', 'Field Poultice'],
      ['oona_bitterleaf_mist', 'Purging Censer'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.tinker.skills.map((s) => [s.id, s.name])).toEqual([
      ['tamsin_wrench_smash', "Sapper's Maul"],
      ['tamsin_shrapnel_trap', 'Iron Snare'],
      ['tamsin_breaching_charge', 'Powder Keg'],
    ]);
    expect(SPECIALIST_COMBAT_KITS.tinker.skills[1].summary.toLowerCase()).toContain('spiked snare');
    expect(SPECIALIST_COMBAT_KITS.tinker.skills[1].summary.toLowerCase()).not.toContain('mine');

    // 2. Canonical 2x2 Blight Core definition + icon on disk
    const core = getItemDef('blight_core')!;
    expect(core.w).toBe(2);
    expect(core.h).toBe(2);
    expect(core.weightKg).toBe(14);
    expect(core.category).toBe('quest');
    expect(core.contagious).toBe(true);
    const coreIconDisk = path.resolve(process.cwd(), 'public', core.iconPath.replace(/^\.\//, ''));
    expect(existsSync(coreIconDisk), `Missing icon ${coreIconDisk}`).toBe(true);

    // 3. Lead-Lined Partition prerequisites, Outpost Schematic discount (55s+3 -> 25s+1), SaveManager backward compatibility
    const vState = new WorldProofState();
    vState.silver = 100;
    vState.inventory.addItem('war_salvage', 5);
    expect(getLeadPartitionOffer(vState).prereqMet).toBe(false);
    expect(installLeadLinedPartition(vState).ok).toBe(false);

    vState.villageLevels.blacksmith = 1;
    vState.villageLevels.stables = 1;
    vState.transport = 'mule';
    vState.inventory.setTransportTier('mule');

    const stdOffer = getLeadPartitionOffer(vState);
    expect(stdOffer.prereqMet).toBe(true);
    expect(stdOffer.silverCost).toBe(55);
    expect(stdOffer.salvageCost).toBe(3);

    // Scavenge existing Zone 2 POI Sunken Alchemy Outpost (450, 555) -> unlocks Lead-Lining Schematic
    const outpostPoi = vState.map.pois.find((p) => p.id === 'poi_outpost')!;
    expect(outpostPoi).toBeTruthy();
    expect(vState.lootNearbyPoiOrSalvage(outpostPoi.x, outpostPoi.z)).toBe(true);
    expect(vState.leadLiningSchematicFound).toBe(true);

    const discOffer = getLeadPartitionOffer(vState);
    expect(discOffer.schematicFound).toBe(true);
    expect(discOffer.silverCost).toBe(25);
    expect(discOffer.salvageCost).toBe(1);

    const silverBeforeInstall = vState.silver;
    const salvageBeforeInstall = vState.inventory.countItem('war_salvage');
    const instRes = installLeadLinedPartition(vState);
    expect(instRes.ok).toBe(true);
    expect(vState.leadLinedPartitionInstalled).toBe(true);
    expect(vState.silver).toBe(silverBeforeInstall - 25);
    expect(vState.inventory.countItem('war_salvage')).toBe(salvageBeforeInstall - 1);
    expect(vState.inventory.leadPartitionRect).toEqual({ x: 0, y: 0, w: 2, h: 2 });

    // Preserved across transport switches and SaveManager round-trip
    vState.cycleTransport(true);
    expect(vState.inventory.leadPartitionRect).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    const saved = vState.buildSavePayload('');
    expect(saved.leadLinedPartitionInstalled).toBe(true);
    expect(saved.leadLiningSchematicFound).toBe(true);

    const loaded = new WorldProofState();
    loaded.applySavedState(saved);
    expect(loaded.leadLinedPartitionInstalled).toBe(true);
    expect(loaded.leadLiningSchematicFound).toBe(true);
    expect(loaded.inventory.leadPartitionRect).toEqual({ x: 0, y: 0, w: 2, h: 2 });

    // Legacy save without partition/schematic fields defaults safely to false
    const legacy = new WorldProofState().buildSavePayload('');
    delete legacy.leadLinedPartitionInstalled;
    delete legacy.leadLiningSchematicFound;
    loaded.applySavedState(legacy);
    expect(loaded.leadLinedPartitionInstalled).toBe(false);
    expect(loaded.leadLiningSchematicFound).toBe(false);
    expect(loaded.inventory.leadPartitionRect).toBeNull();

    // 4. Zone 3 Ash Scar +15% Sustenance burn (protected by Apothecary Lv.2 or Waterskin Refreshed)
    const runZ3March = (apothecaryLv: number, useWaterskin: boolean) => {
      const st = new WorldProofState();
      st.villageLevels.apothecary = apothecaryLv;
      if (useWaterskin) st.activateWaterskinBuff(140);
      st.partyX = 260;
      st.partyZ = 220;
      st.advanceMovement(260, 140, false); // 80m march along Z3 road
      return st.party[0].sustenance;
    };
    const unprotectedSust = runZ3March(0, false);
    const apothecarySust = runZ3March(2, false);
    const waterskinSust = runZ3March(0, true);
    expect(unprotectedSust).toBeLessThan(apothecarySust);
    expect(waterskinSust).toBe(apothecarySust);

    // 5. Zone 2 & 3 Blight Lairs drop Broken Grand Relic (+80s)
    const z2Lair = new CombatEngine({
      zone: 2,
      riskTier: 'lair',
      lairId: 'lair_z2_1',
      encounterTitle: 'Spore Den',
      enemies: ['parasite'],
      party: makeParty(4, 100),
      valorPoints: 6,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
      rng: () => 0.99,
    });
    const lairEnemy = z2Lair.units.find((u) => u.team === 'enemy')!;
    const lairTorin = z2Lair.units.find((u) => u.specialistId === 'vanguard')!;
    lairTorin.col = lairEnemy.col - 1;
    lairTorin.row = lairEnemy.row;
    lairEnemy.hp = 2;
    z2Lair.selectAlly(lairTorin.id);
    z2Lair.executeSkill(lairTorin.id, 0, lairEnemy.col, lairEnemy.row);
    expect(z2Lair.outcome).toBe('victory');
    expect(z2Lair.lastResult?.lootItems.some((i) => i.itemId === 'broken_grand_relic')).toBe(true);

    // 6. [M] World Map Zone 2 click-to-march & Gatekeeper-blocked feedback
    const mapState = new WorldProofState();
    mapState.gatekeepersDefeated = { z1: true, z2: false };
    mapState.partyX = 485;
    mapState.partyZ = 520;
    const z2Click = evaluateMapClick(mapState, () => 1.0, 354, 428);
    expect(z2Click.kind).toBe('waypoint');
    if (z2Click.kind === 'waypoint') {
      const z2Path = findWorldPath(
        mapState.map,
        { x: mapState.partyX, z: mapState.partyZ },
        { x: z2Click.x, z: z2Click.z },
        mapState.transport,
        mapState.getPartyClasses(),
        mapState.gatekeepersDefeated
      );
      expect(z2Path.reachable).toBe(true);
      expect(z2Path.waypoints.length).toBeGreaterThan(0);
    }
    expect(evaluateMapClick(mapState, () => 0.0, 485, 520).kind).toBe('unexplored');
    expect(evaluateMapClick(mapState, () => 1.0, 140, 356).kind).toBe('blocked_gatekeeper');
  });
});
