import { describe, expect, it } from 'vitest';
import { WAYSTATION_1_POS, WAYSTATION_2_POS } from '../WorldMap.ts';
import {
  calculateFastTravelPreview,
  evaluateMapClick,
  executeFastTravel,
} from '../WorldMapTravel.ts';
import { WorldProofState } from '../WorldProofState.ts';

describe('Gate 4.1A Interactive [M] World Map & Haven Fast-Travel', () => {
  it('evaluates explored waypoints, discovered havens, and rejects unexplored FoW or impassable terrain', () => {
    const state = new WorldProofState();
    const exploredRoad = (_x: number, z: number) => (z > 900 ? 1.0 : 0.0);

    const unexploredRes = evaluateMapClick(state, exploredRoad, 400, 500);
    expect(unexploredRes.kind).toBe('unexplored');

    const solidMountain = evaluateMapClick(state, () => 1.0, 400, state.map.ridge1CenterZ(400));
    expect(solidMountain.kind).toBe('impassable');
    const solidRiver = evaluateMapClick(state, () => 1.0, 400, state.map.river1CenterZ(400));
    expect(solidRiver.kind).toBe('impassable');

    const ashenfordClick = evaluateMapClick(state, () => 1.0, 400, 1014);
    expect(ashenfordClick.kind).toBe('haven');
    if (ashenfordClick.kind === 'haven') {
      expect(ashenfordClick.haven.id).toBe('ashenford');
    }

    const validWaypoint = evaluateMapClick(state, exploredRoad, 400, 940);
    expect(validWaypoint.kind).toBe('waypoint');
  });

  it('auto-discovers Waystations within 30m, enforces Gatekeeper seals, and applies 75% road Fast-Travel costs & Dawn-crossing Creep', () => {
    const state = new WorldProofState();
    expect([...state.discoveredHavens]).toEqual(['ashenford']);

    // Walk within 30m of Waystation 1 -> discovers 'waystation_1'
    state.partyX = WAYSTATION_1_POS.x + 28;
    state.partyZ = WAYSTATION_1_POS.z;
    state.advanceMovement(WAYSTATION_1_POS.x + 20, WAYSTATION_1_POS.z, false);
    expect(state.discoveredHavens.has('waystation_1')).toBe(true);

    // Save & load preserves discoveredHavens
    const payload = state.buildSavePayload('');
    expect(payload.discoveredHavens).toContain('ashenford');
    expect(payload.discoveredHavens).toContain('waystation_1');

    // Backward-compatible default ['ashenford'] when loading legacy save without discoveredHavens
    const legacyState = new WorldProofState();
    const legacyPayload = { ...payload };
    delete legacyPayload.discoveredHavens;
    legacyState.applySavedState(legacyPayload);
    expect([...legacyState.discoveredHavens]).toEqual(['ashenford']);

    // Fast-Travel back from Waystation 1 -> Ashenford during midday (no Dawn crossed -> 0 Daily Creep)
    state.time.day = 2;
    state.time.timeHours = 12.0;
    state.day = 2;
    const prevCreep = state.blightCreep;
    const preview = calculateFastTravelPreview(state, 'ashenford');
    expect(preview.canTravel).toBe(true);
    expect(preview.hours).toBeGreaterThan(0);
    expect(preview.stamCost).toBeGreaterThan(0);
    expect(preview.sustCost).toBeGreaterThan(0);

    const stamBefore = state.party[0].stamina;
    const sustBefore = state.party[0].sustenance;
    const ftRes = executeFastTravel(state, 'ashenford');
    expect(ftRes.ok).toBe(true);
    expect(state.isInsideAshenford()).toBe(true);
    expect(state.party[0].stamina).toBe(stamBefore - preview.stamCost);
    expect(state.party[0].sustenance).toBe(sustBefore - preview.sustCost);
    expect(state.blightCreep).toBe(prevCreep); // No 06:00 Dawn crossed

    // Gatekeeper 1 blocks Fast-Travel to Waystation 2 until defeated
    state.discoveredHavens.add('waystation_2');
    const blockedPreview = calculateFastTravelPreview(state, 'waystation_2');
    expect(blockedPreview.canTravel).toBe(false);
    expect(blockedPreview.reason).toContain('Gatekeeper');

    state.gatekeepersDefeated.z1 = true;
    state.time.timeHours = 5.0; // Crossing 06:00 Dawn triggers Daily Creep (+4.5%)
    const z2Preview = calculateFastTravelPreview(state, 'waystation_2');
    expect(z2Preview.canTravel).toBe(true);
    expect(z2Preview.projectedClock.dawnsCrossed).toBe(1);
    const ftZ2 = executeFastTravel(state, 'waystation_2');
    expect(ftZ2.ok).toBe(true);
    expect(ftZ2.dawnsCrossed).toBe(1);
    expect(Math.hypot(state.partyX - WAYSTATION_2_POS.x, state.partyZ - (WAYSTATION_2_POS.z + 4.2))).toBeLessThan(0.5);
    expect(state.blightCreep).toBeCloseTo(prevCreep + 4.5, 1);
  });
});
