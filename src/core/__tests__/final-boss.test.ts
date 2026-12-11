import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildEnemySquadForEncounter, MONSTER_PROFILES } from '../../data/combatData.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { GridInventory } from '../GridInventory.ts';
import { ASHENFORD_BOUNDS, BOSS_CRATER_POS } from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';

function makeBossParty(level = 7) {
  return [
    { id: 'vanguard' as const, name: 'Torin', level, xp: 0, hp: 220, maxHp: 220, stamina: 100, blighted: false },
    { id: 'hunter' as const, name: 'Rowan', level, xp: 0, hp: 180, maxHp: 180, stamina: 100, blighted: false },
    { id: 'scout' as const, name: 'Pip', level, xp: 0, hp: 180, maxHp: 180, stamina: 100, blighted: false },
    { id: 'tinker' as const, name: 'Tamsin', level, xp: 0, hp: 190, maxHp: 190, stamina: 100, blighted: false },
  ];
}

function makeFinalBossEngine(enemies: Parameters<typeof buildEnemySquadForEncounter>[3] extends never ? never : ('boss_mutant' | 'parasite' | 'drake' | 'warzombie')[] = ['boss_mutant']) {
  return new CombatEngine({
    zone: 3,
    arenaType: 'ash_crater',
    riskTier: 'final_boss',
    encounterTitle: 'The Hollowed Progenitor',
    isFinalBoss: true,
    enemies,
    party: makeBossParty(7),
    valorPoints: 6,
    transportTier: 'cart',
    wheelIntegrity: 100,
    muleCalmness: 100,
    seed: 90210,
    rng: () => 0.99,
  });
}

describe('Gate 4.2B — North Boss Crater Final Boss & Blight Core Extraction', () => {
  it('verifies boss_mutant profile, final_boss squad composition, and physical assets', () => {
    const prof = MONSTER_PROFILES.boss_mutant;
    expect(prof.name).toBe('The Hollowed Progenitor');
    expect(prof.maxHp).toBe(920);
    expect(prof.atk).toBe(38);
    expect(prof.def).toBe(14);
    expect(prof.move).toBe(4);
    expect(prof.recommendedLevel).toBe(7);
    expect(prof.baseXp).toBe(520);
    expect(prof.isBoss).toBe(true);

    const squad = buildEnemySquadForEncounter(3, 'final_boss');
    expect(squad.isBossFight).toBe(true);
    expect(squad.title).toBe('The Hollowed Progenitor');
    expect(squad.members).toEqual(['boss_mutant', 'parasite', 'drake', 'warzombie', 'warzombie']);

    const worldRoot = path.resolve(process.cwd(), 'public', 'assets');
    expect(existsSync(path.join(worldRoot, 'world', 'characters', 'boss_mutant.glb'))).toBe(true);
    expect(existsSync(path.join(worldRoot, 'world', 'characters', 'mob_parasite.glb'))).toBe(true);
    expect(existsSync(path.join(worldRoot, 'world', 'characters', 'mob_drake.glb'))).toBe(true);
    expect(existsSync(path.join(worldRoot, 'world', 'characters', 'mob_warzombie.glb'))).toBe(true);
    expect(existsSync(path.join(worldRoot, 'audio', 'sfx_monster_boss_die.mp3'))).toBe(true);
  });

  it('executes Phase 1 Miasma Rupture 3x3 Tell and interrupts it cleanly with Mark Prey or Iron Snare', () => {
    const engine = makeFinalBossEngine(['boss_mutant']);
    const boss = engine.units.find((u) => u.monsterKind === 'boss_mutant')!;
    const pip = engine.units.find((u) => u.specialistId === 'scout')!;
    boss.roundCounter = 2; // Phase cycle 2 -> Miasma Rupture
    boss.col = 5;
    boss.row = 3;
    pip.col = 5;
    pip.row = 5;

    // Advance into enemy turn to cast Phase 1 Tell
    const bossSlot = engine.turnSlots.findIndex((s) => s.team === 'enemy');
    engine.turnCursor = bossSlot;
    engine.executeEnemyTurn(boss.id);

    expect(boss.pendingTell).not.toBeNull();
    expect(boss.pendingTell?.name).toBe('Miasma Rupture');
    expect(boss.pendingTell?.tiles.length).toBeGreaterThanOrEqual(4);
    expect(boss.pendingTell?.tiles.length).toBeLessThanOrEqual(9);

    // Put Pip into active ally turn and interrupt Tell with Mark Prey
    const allySlot = engine.turnSlots.findIndex((s) => s.team === 'ally');
    engine.turnCursor = allySlot;
    engine.selectAlly(pip.id);
    const res = engine.executeSkill(pip.id, 1, boss.col, boss.row);
    expect(res.ok).toBe(true);
    expect(boss.pendingTell).toBeNull();
    expect(engine.hasStatus(boss, 'marked')).toBe(true);
    expect(engine.logs.some((l) => l.type === 'tell_cancel' && l.targetId === boss.id)).toBe(true);

    // Also verify Iron Snare trap interruption applies Marked to Boss
    boss.pendingTell = {
      id: 'tell_mutant_miasma',
      name: 'Miasma Rupture',
      tiles: [{ col: 5, row: 5 }],
      dmgMult: 1.55,
      statusEffect: 'blighted',
      statusRounds: 2,
    };
    boss.statuses = boss.statuses.filter((s) => s.kind !== 'marked');
    boss.col = 5;
    boss.row = 3;
    boss.movedThisTurn = false;
    const tamsin = engine.units.find((u) => u.specialistId === 'tinker')!;
    engine.obstacles[4][5] = 'none';
    engine.traps.push({ id: 'tr1', col: 5, row: 4, ownerId: tamsin.id, dmgMult: 1.4, rounds: 2 });
    engine.moveUnit(boss.id, 5, 4);
    expect(boss.pendingTell).toBeNull();
    expect(engine.hasStatus(boss, 'marked')).toBe(true);
    expect(engine.logs.some((l) => l.type === 'tell_cancel' && l.targetId === boss.id)).toBe(true);
  });

  it('triggers Phase II once below 50% HP (+20% ATK, Core Vulnerable, cross Cataclysmic Pulse + push 1)', () => {
    const engine = makeFinalBossEngine(['boss_mutant']);
    const boss = engine.units.find((u) => u.monsterKind === 'boss_mutant')!;
    const pip = engine.units.find((u) => u.specialistId === 'scout')!;
    const baseAtk = engine.getEffectiveAtk(boss);
    expect(baseAtk).toBeCloseTo(38 * 1.2, 1);

    boss.hp = Math.round(boss.maxHp * 0.5) + 5;
    pip.col = boss.col;
    pip.row = boss.row + 1;
    engine.selectAlly(pip.id);
    const hitRes = engine.executeSkill(pip.id, 0, boss.col, boss.row);
    expect(hitRes.ok).toBe(true);
    expect(boss.hp).toBeLessThan(boss.maxHp * 0.5);
    expect(boss.phase2).toBe(true);
    expect(boss.coreVulnerable).toBe(true);

    const phaseLogs = engine.logs.filter((l) => l.type === 'phase_shift');
    expect(phaseLogs).toHaveLength(1);
    expect(phaseLogs[0].text).toContain('PHASE II: CORE EXPOSED!');

    // +20% ATK on Phase II
    expect(engine.getEffectiveAtk(boss)).toBeCloseTo(baseAtk * 1.2, 2);

    // Hit again below 50%: Phase II transition must NOT emit twice
    pip.actedThisTurn = false;
    pip.actedThisRound = false;
    engine.executeSkill(pip.id, 0, boss.col, boss.row);
    expect(engine.logs.filter((l) => l.type === 'phase_shift')).toHaveLength(1);

    // Phase II Tell upgrades to cross-pattern Cataclysmic Pulse with pushTiles = 1
    boss.roundCounter = 2;
    const bossSlot = engine.turnSlots.findIndex((s) => s.team === 'enemy');
    engine.turnCursor = bossSlot;
    engine.executeEnemyTurn(boss.id);
    expect(boss.pendingTell?.name).toBe('Cataclysmic Pulse');
    expect(boss.pendingTell?.pushTiles).toBe(1);
    expect(boss.pendingTell?.tiles.length).toBeGreaterThanOrEqual(5);
  });

  it('places Blight Core by strict priority (Lead Bay -> Cargo -> Overflow) and persists Final Boss victory', () => {
    // Priority 1: Lead-Lined Bay installed (relocating Cargo item cleanly)
    const inv1 = new GridInventory(['torin', 'rowan', 'bramwell', 'oona'], 'cart');
    inv1.leadPartitionRect = { x: 0, y: 0, w: 2, h: 2 };
    inv1.placeItem('cargo', 'provisions', 0, 0, false, 4);
    const p1 = inv1.addBlightCoreWithPriority(true);
    expect(p1.container).toBe('lead_bay');
    expect(p1.displacedCount).toBe(1);
    expect(inv1.getItemCount('blight_core')).toBe(1);
    expect(inv1.getItemCount('provisions')).toBe(4);
    const placedCore1 = inv1.items.find((i) => i.itemId === 'blight_core')!;
    expect(placedCore1.x).toBe(0);
    expect(placedCore1.y).toBe(0);

    // Priority 2: No Lead Bay -> open 2x2 Cargo
    const inv2 = new GridInventory(['torin', 'rowan', 'bramwell', 'oona'], 'cart');
    const p2 = inv2.addBlightCoreWithPriority(false);
    expect(p2.container).toBe('cargo');
    expect(inv2.items.some((i) => i.itemId === 'blight_core' && i.containerId === 'cargo')).toBe(true);

    // Priority 3: Full Cargo -> Overflow
    const inv3 = new GridInventory(['torin', 'rowan', 'bramwell', 'oona'], 'backpack'); // 4x2
    inv3.placeItem('cargo', 'broken_grand_relic', 0, 0, false, 1); // 2x2
    inv3.placeItem('cargo', 'broken_relic', 2, 0, false, 1); // 2x2 (fills 4x2 completely)
    const p3 = inv3.addBlightCoreWithPriority(false);
    expect(p3.container).toBe('overflow');
    expect(inv3.overflow.some((o) => o.itemId === 'blight_core')).toBe(true);

    // WorldProofState Final Boss result + Save/Load round-trip + backward compat
    const state = new WorldProofState();
    state.partyX = BOSS_CRATER_POS.x;
    state.partyZ = BOSS_CRATER_POS.z;
    state.blightCreep = 10;
    const engine = makeFinalBossEngine(['boss_mutant']);
    const boss = engine.units.find((u) => u.monsterKind === 'boss_mutant')!;
    const torin = engine.units.find((u) => u.specialistId === 'vanguard')!;
    boss.hp = 1;
    torin.col = boss.col;
    torin.row = boss.row + 1;
    engine.selectAlly(torin.id);
    const killRes = engine.executeSkill(torin.id, 0, boss.col, boss.row);
    expect(killRes.ok).toBe(true);
    expect(engine.outcome).toBe('victory');
    expect(engine.lastResult?.isFinalBoss).toBe(true);
    expect(engine.lastResult?.silverReward).toBe(120);
    expect(engine.lastResult?.creepDelta).toBe(-15);
    expect(engine.lastResult?.lootItems).toEqual([
      { itemId: 'blight_core', qty: 1 },
      { itemId: 'broken_grand_relic', qty: 1 },
    ]);

    state.applyCombatResult(engine.lastResult!);
    expect(state.finalBossDefeated).toBe(true);
    expect(state.carryingBlightCore).toBe(true);
    expect(state.blightCreep).toBe(0); // 10 - 15 clamped at 0
    expect(state.inventory.getItemCount('blight_core')).toBe(1);
    expect(state.inventory.getItemCount('broken_grand_relic')).toBe(1);

    const saved = state.buildSavePayload('Progenitor Slain');
    const reloaded = new WorldProofState();
    reloaded.applySavedState(saved);
    expect(reloaded.finalBossDefeated).toBe(true);
    expect(reloaded.carryingBlightCore).toBe(true);

    const legacy = { ...saved };
    delete legacy.finalBossDefeated;
    delete legacy.carryingBlightCore;
    const compat = new WorldProofState();
    compat.applySavedState(legacy);
    expect(compat.finalBossDefeated).toBe(false);
    expect(compat.carryingBlightCore).toBe(false);
  });

  it('applies unshielded Blight Core hourly radiation (+2%/hr Creep & -2 HP/hr floored at 1) strictly outside Ashenford', () => {
    // 1. Unshielded outside Ashenford
    const unshielded = new WorldProofState();
    unshielded.partyX = BOSS_CRATER_POS.x;
    unshielded.partyZ = BOSS_CRATER_POS.z;
    unshielded.carryingBlightCore = true;
    unshielded.leadLinedPartitionInstalled = false;
    unshielded.blightCreep = 99;
    for (const m of unshielded.party) m.hp = 3;

    const r1 = unshielded.applyBlightCoreRadiationHours(2);
    expect(r1.creepDelta).toBe(4);
    expect(unshielded.blightCreep).toBe(100); // clamped 0..100
    for (const m of unshielded.party) {
      expect(m.hp).toBe(1); // floored at 1 HP
    }

    // 2. Shielded outside Ashenford -> zero radiation
    const shielded = new WorldProofState();
    shielded.partyX = BOSS_CRATER_POS.x;
    shielded.partyZ = BOSS_CRATER_POS.z;
    shielded.carryingBlightCore = true;
    shielded.leadLinedPartitionInstalled = true;
    const startCreep = shielded.blightCreep;
    const startHps = shielded.party.map((m) => m.hp);
    const r2 = shielded.applyBlightCoreRadiationHours(5);
    expect(r2).toEqual({ creepDelta: 0, hpLossPerMember: 0 });
    expect(shielded.blightCreep).toBe(startCreep);
    expect(shielded.party.map((m) => m.hp)).toEqual(startHps);

    // 3. Unshielded inside Ashenford -> zero radiation
    const inTown = new WorldProofState();
    inTown.partyX = (ASHENFORD_BOUNDS.minX + ASHENFORD_BOUNDS.maxX) * 0.5;
    inTown.partyZ = (ASHENFORD_BOUNDS.minZ + ASHENFORD_BOUNDS.maxZ) * 0.5;
    inTown.carryingBlightCore = true;
    inTown.leadLinedPartitionInstalled = false;
    const townCreep = inTown.blightCreep;
    const r3 = inTown.applyBlightCoreRadiationHours(5);
    expect(r3).toEqual({ creepDelta: 0, hpLossPerMember: 0 });
    expect(inTown.blightCreep).toBe(townCreep);
  });
});
