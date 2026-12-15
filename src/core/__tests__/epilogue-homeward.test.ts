import { describe, expect, it } from 'vitest';
import { CombatEngine } from '../CombatEngine.ts';
import {
  canLoadSafeCheckpoint,
  evaluateEpilogue,
  evaluateFallenReport,
  isQaHotkeyAllowed,
} from '../EpilogueSystem.ts';
import { EventBus } from '../EventBus.ts';
import { saveToStorage, loadFromStorage, type SavePayloadV1, type StorageLike } from '../SaveManager.ts';
import { calculateFastTravelPreview, executeFastTravel } from '../WorldMapTravel.ts';
import { WorldProofState } from '../WorldProofState.ts';
import {
  epilogueBannerArt,
  EPILOGUE_BANNER_ART,
  getEpilogueBannerUrl,
  type EpilogueBannerSlotId,
} from '../../data/combatArtSlots.ts';
import { HOMEWARD_PURSUIT_SQUADS } from '../../data/combatData.ts';
import { SPECIALISTS } from '../../data/specialists.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function addSpecialist(state: WorldProofState, recruitId: 'pip' | 'tamsin'): void {
  const specId = recruitId === 'pip' ? 'scout' : 'tinker';
  const bp = SPECIALISTS[specId];
  state.addRecruitedMember(recruitId, {
    id: specId,
    name: bp.primaryName,
    title: bp.title,
    tag: bp.tag,
    portraitPath: bp.portraitPath,
    spriteKey: bp.spriteKey,
    level: 4,
    xp: 0,
    hp: 80,
    maxHp: 80,
    sustenance: 100,
    maxSustenance: 100,
    stamina: 100,
    maxStamina: 100,
    blighted: false,
  });
}

describe('Gate 4.3B — Homeward March, 100% Creep Loss & Dynamic Epilogue', () => {
  it('seals [M] Fast-Travel while carrying Blight Core and restores it after delivery', () => {
    const state = new WorldProofState();
    state.discoveredHavens.add('waystation_1');
    state.partyX = 400;
    state.partyZ = 350;
    state.gatekeepersDefeated = { z1: true, z2: true };
    state.carryingBlightCore = true;

    const preview = calculateFastTravelPreview(state, 'ashenford');
    expect(preview.canTravel).toBe(false);
    expect(preview.reason).toContain('Carrying the Blight Core — Fast-Travel sealed!');

    const res = executeFastTravel(state, 'ashenford');
    expect(res.ok).toBe(false);
    expect(res.summary).toContain('Fast-Travel sealed');

    state.completeBlightCoreDelivery();
    const afterDelivery = calculateFastTravelPreview(state, 'ashenford');
    expect(afterDelivery.canTravel).toBe(true);
  });

  it('defines 3 staged Homeward March pursuit squads on walkable ground & awards -5% Creep + salvage on victory', () => {
    expect(HOMEWARD_PURSUIT_SQUADS).toHaveLength(3);
    const state = new WorldProofState();
    for (const sq of HOMEWARD_PURSUIT_SQUADS) {
      const snapped = state.map.snapToWalkable(sq.x, sq.z);
      expect(Math.hypot(snapped.x - sq.x, snapped.z - sq.z)).toBeLessThan(12);
    }

    const p0 = HOMEWARD_PURSUIT_SQUADS[0];
    const engine = new CombatEngine({
      zone: p0.zone,
      riskTier: 'pursuit',
      encounterTitle: p0.name,
      pursuitId: p0.id,
      enemies: p0.members,
      party: state.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: 6,
        xp: 0,
        hp: 150,
        maxHp: 150,
        stamina: 100,
        blighted: false,
      })),
      valorPoints: 6,
      transportTier: 'cart',
      wheelIntegrity: 100,
      muleCalmness: 100,
      seed: 432,
    });

    for (const u of engine.units) {
      if (u.team === 'enemy') u.hp = 0;
    }
    engine.checkVictoryOrDefeat();
    expect(engine.outcome).toBe('victory');
    expect(engine.lastResult?.creepDelta).toBe(-5);
    expect(engine.lastResult?.pursuitId).toBe(p0.id);
    expect(engine.lastResult?.lootItems.some((l) => l.itemId === 'war_salvage' && l.qty === 2)).toBe(true);

    state.blightCreep = 42;
    state.applyCombatResult(engine.lastResult!);
    expect(state.blightCreep).toBe(37);
    expect(state.pursuitClearedIds.has(p0.id)).toBe(true);
  });

  it('triggers 100% Creep loss event once pre-victory, suppresses post-victory, and guards safe checkpoint loading', () => {
    const state = new WorldProofState();
    let failCount = 0;
    const unsub = EventBus.on('campaign:failed', () => {
      failCount++;
    });

    state.blightCreep = 97;
    state.advanceToDawn(); // +4.5 -> 100
    expect(state.blightCreep).toBe(100);
    expect(state.campaignFailed).toBe(true);
    expect(failCount).toBe(1);

    // Duplicate threshold checks do not spam or fail after victory
    expect(state.checkCampaignCreepLoss()).toBe(false);
    expect(failCount).toBe(1);

    const fallen = evaluateFallenReport(state);
    expect(fallen.title).toBe('ASHENFORD HAS FALLEN');

    const storage = makeMemoryStorage();
    expect(canLoadSafeCheckpoint(storage).canLoad).toBe(false);
    expect(canLoadSafeCheckpoint(storage).reason).toBe('No safe checkpoint below 100% Creep');

    // Save with 100% creep -> still blocked (prevents infinite Game Over loop)
    saveToStorage(state.buildSavePayload(''), storage);
    expect(canLoadSafeCheckpoint(storage).canLoad).toBe(false);
    expect(canLoadSafeCheckpoint(storage).reason).toBe('No safe checkpoint below 100% Creep');

    // Save with < 100% creep -> allowed
    const safeState = new WorldProofState();
    safeState.blightCreep = 64;
    saveToStorage(safeState.buildSavePayload(''), storage);
    const check = canLoadSafeCheckpoint(storage);
    expect(check.canLoad).toBe(true);
    expect(check.savedCreep).toBe(64);
    unsub();
  });

  it('evaluates all 3 Dynamic Ending Tiers and tailored Pip/Tamsin/Containment/Facility chronicles', () => {
    // 1. Golden Ending: DAWN OVER ASHENFORD
    const golden = new WorldProofState();
    golden.blightCreep = 24;
    golden.leadLinedPartitionInstalled = true;
    golden.villageLevels = { blacksmith: 1, apothecary: 1, stables: 0, wall: 0 };
    addSpecialist(golden, 'pip');
    addSpecialist(golden, 'tamsin');
    const rGold = evaluateEpilogue(golden);
    expect(rGold.tier).toBe('dawn');
    expect(rGold.title).toBe('DAWN OVER ASHENFORD');
    expect(rGold.chronicle[0]).toContain('Lead-Lined Partition');
    expect(rGold.chronicle[1]).toContain('Pip');
    expect(rGold.chronicle[1]).toContain('Tamsin');
    expect(rGold.chronicle[2]).toContain('Blacksmith (Lv.1)');

    // 2. Standard Victory: THE HARD-WON BASTION (<75 Creep, missing partition/crew)
    const bastion = new WorldProofState();
    bastion.blightCreep = 52;
    bastion.leadLinedPartitionInstalled = false;
    const rBastion = evaluateEpilogue(bastion);
    expect(rBastion.tier).toBe('bastion');
    expect(rBastion.title).toBe('THE HARD-WON BASTION');
    expect(rBastion.chronicle[0]).toContain('quarantine');
    expect(rBastion.chronicle[1]).not.toContain('Pip');

    // 3. Pyrrhic Victory: ASHES AT THE GATE (>=75 Creep)
    const ashes = new WorldProofState();
    ashes.blightCreep = 88;
    ashes.leadLinedPartitionInstalled = true;
    addSpecialist(ashes, 'pip');
    const rAshes = evaluateEpilogue(ashes);
    expect(rAshes.tier).toBe('ashes');
    expect(rAshes.title).toBe('ASHES AT THE GATE');
    expect(rAshes.chronicle[1]).toContain('Pip');
    expect(rAshes.chronicle[1]).not.toContain('Tamsin');
  });

  it('removes 2x2 blight_core cleanly on Ashenford delivery and disables daily Blight Creep post-victory', () => {
    const state = new WorldProofState();
    state.finalBossDefeated = true;
    state.carryingBlightCore = true;
    state.blightCreep = 31;
    state.inventory.addBlightCoreWithPriority(false);
    expect(state.inventory.countItem('blight_core')).toBe(1);

    const report = state.completeBlightCoreDelivery();
    expect(report.tier).toBe('bastion');
    expect(state.campaignCompleted).toBe(true);
    expect(state.carryingBlightCore).toBe(false);
    expect(state.endingTier).toBe('bastion');
    expect(state.inventory.countItem('blight_core')).toBe(0);
    expect(state.getDailyBlightCreepRate()).toBe(0);

    const dawn = state.advanceToDawn();
    expect(dawn.creepDelta).toBe(0);
    expect(state.blightCreep).toBe(31);
    expect(state.campaignFailed).toBe(false);
  });

  it('provides relative zero-404 epilogueBannerArt URLs backed by converted Gate 5.2 story WebPs', () => {
    const expected: Record<EpilogueBannerSlotId, string> = {
      dawn: 'assets/story/epilogue_04.webp',
      bastion: 'assets/story/epilogue_01.webp',
      ashes: 'assets/story/epilogue_08.webp',
      fallen: 'assets/story/epilogue_fallen.webp',
    };
    const keys: EpilogueBannerSlotId[] = ['dawn', 'bastion', 'ashes', 'fallen'];
    for (const k of keys) {
      expect(EPILOGUE_BANNER_ART[k]).toBeDefined();
      expect(epilogueBannerArt[k].activeUrl).toBe(expected[k]);
      expect(getEpilogueBannerUrl(k)).toBe(expected[k]);
      expect(epilogueBannerArt[k].activeUrl?.startsWith('assets/')).toBe(true);
      expect(epilogueBannerArt[k].expectedStem).not.toMatch(/\.(png|jpg|jpeg|webp)$/i);
    }
  });

  it('guards Ctrl+Shift+Alt+F5-F11 strictly across BOTH DEV and production modes', () => {
    expect(isQaHotkeyAllowed(false, { ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
    expect(isQaHotkeyAllowed(false, { ctrlKey: true, shiftKey: true, altKey: false })).toBe(false);
    expect(isQaHotkeyAllowed(false, { ctrlKey: true, shiftKey: true, altKey: true })).toBe(true);
    expect(isQaHotkeyAllowed(true, { ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
    expect(isQaHotkeyAllowed(true, { ctrlKey: true, shiftKey: true, altKey: true })).toBe(true);
  });

  it('maintains SaveManager backward compatibility and persists campaignCompleted, endingTier & pursuitClearedIds', () => {
    const state = new WorldProofState();
    state.pursuitClearedIds.add('pursuit_z3_ridge');
    state.campaignCompleted = true;
    state.endingTier = 'dawn';

    const storage = makeMemoryStorage();
    const payload = state.buildSavePayload('');
    saveToStorage(payload, storage);
    const loaded = loadFromStorage(storage)!;
    expect(loaded.pursuitClearedIds).toEqual(['pursuit_z3_ridge']);
    expect(loaded.campaignCompleted).toBe(true);
    expect(loaded.endingTier).toBe('dawn');

    const restored = new WorldProofState();
    restored.applySavedState(loaded);
    expect(restored.pursuitClearedIds.has('pursuit_z3_ridge')).toBe(true);
    expect(restored.campaignCompleted).toBe(true);
    expect(restored.endingTier).toBe('dawn');

    // Simulate older pre-4.3B save missing new optional fields
    const legacySave = { ...payload } as SavePayloadV1;
    delete legacySave.pursuitClearedIds;
    delete legacySave.campaignCompleted;
    delete legacySave.endingTier;
    const legacyRestored = new WorldProofState();
    legacyRestored.applySavedState(legacySave);
    expect(legacyRestored.pursuitClearedIds.size).toBe(0);
    expect(legacyRestored.campaignCompleted).toBe(false);
    expect(legacyRestored.endingTier).toBeNull();
  });
});
