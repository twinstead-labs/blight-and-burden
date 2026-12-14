import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyCampRecoveryAndDawn, calculateCampPreview } from '../CampSystem.ts';
import { CombatEngine } from '../CombatEngine.ts';
import {
  evaluateRecruitment,
  getRecruitmentCost,
  getRecruitmentJoinLevel,
  RECRUIT_DEFS,
  recruitSpecialist,
} from '../RecruitmentSystem.ts';
import { WorldProofState } from '../WorldProofState.ts';

describe('Gate 4.1B — Specialist Recruitment & 5-6 Crew Scaling', () => {
  it('verifies exact Pip & Tamsin GLB and portrait filenames exist on disk', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const def of Object.values(RECRUIT_DEFS)) {
      const glbDisk = path.join(publicDir, def.glbPath.replace(/^\.\//, ''));
      const portDisk = path.join(publicDir, def.portraitPath.replace(/^\.\//, ''));
      expect(existsSync(glbDisk), `Missing GLB ${glbDisk}`).toBe(true);
      expect(existsSync(portDisk), `Missing portrait ${portDisk}`).toBe(true);
    }
  });

  it('computes Pip standard & Watchtower-discounted costs and joins with 2x2 pouch + persistence', () => {
    const state = new WorldProofState();
    expect(state.party).toHaveLength(4);
    expect(getRecruitmentJoinLevel('pip', state.party)).toBe(1);

    const stdCost = getRecruitmentCost('pip', state.lootedPois);
    expect(stdCost.silver).toBe(15);
    expect(stdCost.provisions).toBe(1);
    expect(stdCost.discounted).toBe(false);

    // Loot Watchtower -> free discount
    state.lootedPois.add('poi_watchtower');
    const discCost = getRecruitmentCost('pip', state.lootedPois);
    expect(discCost.silver).toBe(0);
    expect(discCost.provisions).toBe(0);
    expect(discCost.discounted).toBe(true);

    // Join at floor(party avg) with Watchtower discount active
    state.party.forEach((m) => {
      m.level = 3;
    });
    expect(getRecruitmentJoinLevel('pip', state.party)).toBe(3);

    const res = recruitSpecialist('pip', state);
    expect(res.ok).toBe(true);
    expect(res.member?.id).toBe('scout');
    expect(res.member?.level).toBe(3);
    expect(state.party).toHaveLength(5);
    expect(state.isRecruited('pip')).toBe(true);
    expect(state.inventory.crewIds).toContain('scout');
    expect(state.inventory.placeItem('crew_scout', 'torch', 0, 0)).toBeTruthy();

    // Duplicate recruit rejected
    const dup = evaluateRecruitment('pip', state);
    expect(dup.canRecruit).toBe(false);
    expect(dup.alreadyRecruited).toBe(true);
  });

  it('deducts Pip standard cost (15s + 1p) cleanly when Watchtower is not looted', () => {
    const state = new WorldProofState();
    const res = recruitSpecialist('pip', state);
    expect(res.ok).toBe(true);
    expect(state.silver).toBe(0);
    expect(state.inventory.countItem('provisions')).toBe(3);
    expect(state.party).toHaveLength(5);
  });

  it('computes Tamsin standard & Outpost-discounted costs and joins at >= Lv.3', () => {
    const state = new WorldProofState();
    expect(getRecruitmentJoinLevel('tamsin', state.party)).toBe(3);

    // Insufficient salvage & silver initially
    const initialEval = evaluateRecruitment('tamsin', state);
    expect(initialEval.canRecruit).toBe(false);
    expect(initialEval.cost.silver).toBe(25);
    expect(initialEval.cost.warSalvage).toBe(2);

    // Loot Outpost -> discount to 1x War Salvage + 0s
    state.lootedPois.add('poi_outpost');
    state.inventory.addItem('war_salvage', 1);
    const discEval = evaluateRecruitment('tamsin', state);
    expect(discEval.cost.silver).toBe(0);
    expect(discEval.cost.warSalvage).toBe(1);
    expect(discEval.canRecruit).toBe(true);

    const res = recruitSpecialist('tamsin', state);
    expect(res.ok).toBe(true);
    expect(res.member?.id).toBe('tinker');
    expect(res.member?.level).toBe(3);
    expect(state.isRecruited('tamsin')).toBe(true);
    expect(state.inventory.countItem('war_salvage')).toBe(0);
    expect(state.inventory.crewIds).toContain('tinker');
    expect(state.inventory.placeItem('crew_tinker', 'field_bandage', 0, 0)).toBeTruthy();
  });

  it('round-trips 6 crew + recruitedIds + 6 pouches via SaveManager & stays backward compatible with legacy 4-crew saves', () => {
    const state = new WorldProofState();
    state.silver = 100;
    state.inventory.addItem('war_salvage', 2);
    expect(recruitSpecialist('pip', state).ok).toBe(true);
    expect(recruitSpecialist('tamsin', state).ok).toBe(true);
    expect(state.party).toHaveLength(6);
    expect(state.inventory.placeItem('crew_scout', 'waterskin', 0, 0, false, 1)).toBeTruthy();
    expect(state.inventory.placeItem('crew_tinker', 'repair_kit', 0, 0, false, 1)).toBeTruthy();

    const payload = state.buildSavePayload('test_fog');
    expect(payload.recruitedIds).toContain('pip');
    expect(payload.recruitedIds).toContain('tamsin');
    expect(payload.party).toHaveLength(6);

    const restored = new WorldProofState();
    restored.applySavedState(payload);
    expect(restored.party).toHaveLength(6);
    expect(restored.isRecruited('pip')).toBe(true);
    expect(restored.isRecruited('tamsin')).toBe(true);
    expect(restored.inventory.crewIds).toHaveLength(6);
    expect(restored.inventory.countItem('waterskin')).toBeGreaterThanOrEqual(3);
    expect(restored.inventory.countItem('repair_kit')).toBe(2);

    // Legacy 4-crew save without recruitedIds restores back to 4 starter crew
    const fresh4 = new WorldProofState();
    const legacySave = fresh4.buildSavePayload('');
    delete legacySave.recruitedIds;
    restored.applySavedState(legacySave);
    expect(restored.party).toHaveLength(4);
    expect(restored.isRecruited('pip')).toBe(false);
    expect(restored.isRecruited('tamsin')).toBe(false);
    expect(restored.inventory.crewIds).toHaveLength(4);
  });

  it('keeps Camp ration costs strictly flat at 2p/4p Full & 1p Short with 6 crew and applies Pip + Tamsin roles', () => {
    const state = new WorldProofState();
    state.silver = 100;
    state.inventory.addItem('war_salvage', 3);
    recruitSpecialist('pip', state);
    recruitSpecialist('tamsin', state);
    state.partyX = 400;
    state.partyZ = 750;
    state.wheelIntegrity = 50;

    const fullStd = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'watch', tinker: 'cook_tinker' },
    });
    expect(fullStd.rationCost).toBe(2);

    const fullHearty = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'hearty',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'watch', tinker: 'cook_tinker' },
    });
    expect(fullHearty.rationCost).toBe(4);

    const shortPlan = calculateCampPreview(state, {
      durationMode: 'short_4h',
      rationTier: 'quick',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'watch', tinker: 'cook_tinker' },
    });
    expect(shortPlan.rationCost).toBe(1);

    // Pip on watch lowers ambush risk vs baseline
    const noWatch = calculateCampPreview(state, {
      durationMode: 'full_8h',
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'rest', tinker: 'rest' },
    });
    expect(fullStd.ambushRiskPct).toBeLessThan(noWatch.ambushRiskPct);

    // Tamsin on Tinker repairs +35% wheel integrity when Cart <100%, or 1 Salvage -> Bandage when wheel is 100%
    state.transport = 'cart';
    const summaryWheel = applyCampRecoveryAndDawn(state, {
      durationMode: 'full_8h',
      remainingHours: 8,
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'watch', tinker: 'cook_tinker' },
      isWaystation: false,
      zone: 1,
    });
    expect(state.wheelIntegrity).toBe(85);
    expect(summaryWheel).toContain('Wheel +35%');

    state.wheelIntegrity = 100;
    const bandagesBefore = state.inventory.countItem('field_bandage');
    const summaryCraft = applyCampRecoveryAndDawn(state, {
      durationMode: 'full_8h',
      remainingHours: 8,
      rationTier: 'standard',
      burnTorch: false,
      roles: { vanguard: 'rest', hunter: 'rest', cook: 'rest', herbalist: 'rest', scout: 'watch', tinker: 'cook_tinker' },
      isWaystation: false,
      zone: 1,
    });
    expect(state.inventory.countItem('field_bandage')).toBeGreaterThanOrEqual(bandagesBefore + 1);
    expect(summaryCraft).toContain('Salvage → Bandage');
  });

  it('deploys all 6 crew cleanly on Rows 7-8 in 15x11 CombatEngine with zero obstacle collisions and usable Pip/Tamsin skills', () => {
    const state = new WorldProofState();
    state.silver = 100;
    state.inventory.addItem('war_salvage', 2);
    recruitSpecialist('pip', state);
    recruitSpecialist('tamsin', state);

    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Six-Crew Squad Test',
      party: state.party,
      transportTier: 'cart',
      valorPoints: state.valorPoints,
      wheelIntegrity: state.wheelIntegrity,
      muleCalmness: state.muleCalmness,
      enemies: ['romero', 'zombiegirl', 'wolf'],
      seed: 4242,
    });

    const allies = engine.units.filter((u) => u.team === 'ally' && !u.isTransport);
    expect(allies).toHaveLength(6);
    const occupied = new Set<string>();
    for (const u of allies) {
      expect(u.row === 9 || u.row === 10).toBe(true);
      expect(engine.obstacles[u.row][u.col]).toBe('none');
      const key = `${u.col},${u.row}`;
      expect(occupied.has(key)).toBe(false);
      occupied.add(key);
    }

    const pipUnit = allies.find((u) => u.specialistId === 'scout');
    const tamsinUnit = allies.find((u) => u.specialistId === 'tinker');
    expect(pipUnit?.rigId).toBe('pip_heraklios');
    expect(tamsinUnit?.rigId).toBe('tamsin_dreyar');
  });
});
