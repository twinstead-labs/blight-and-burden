import { getCrewCombatStats } from '../data/combatData.ts';
import { BASE_MOVE_SPEED_MPS, COST_UNIT_M, TERRAIN_CATALOG } from '../data/terrain.ts';
import { findNearestNavigablePoint } from './Pathfinder.ts';
import { DAY_LENGTH_SECONDS, projectTimeAfterHours, type ProjectedClock } from './TimeSystem.ts';
import {
  ASHENFORD_BOUNDS,
  GATE_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  type ZoneId,
} from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export type HavenId = 'ashenford' | 'waystation_1' | 'waystation_2';

export interface HavenDef {
  id: HavenId;
  name: string;
  shortName: string;
  zone: ZoneId;
  x: number;
  z: number;
  iconX: number;
  iconZ: number;
}

export const HAVEN_DEFS: readonly HavenDef[] = [
  {
    id: 'ashenford',
    name: 'Ashenford Fortress',
    shortName: 'Ashenford',
    zone: 1,
    x: GATE_POS.x,
    z: GATE_POS.z + 8,
    iconX: GATE_POS.x,
    iconZ: 1014,
  },
  {
    id: 'waystation_1',
    name: 'Waystation 1 · Mossy Fringe',
    shortName: 'Waystation 1',
    zone: 1,
    x: WAYSTATION_1_POS.x,
    z: WAYSTATION_1_POS.z + 4.2,
    iconX: WAYSTATION_1_POS.x,
    iconZ: WAYSTATION_1_POS.z,
  },
  {
    id: 'waystation_2',
    name: 'Waystation 2 · Spore Mire',
    shortName: 'Waystation 2',
    zone: 2,
    x: WAYSTATION_2_POS.x,
    z: WAYSTATION_2_POS.z + 4.2,
    iconX: WAYSTATION_2_POS.x,
    iconZ: WAYSTATION_2_POS.z,
  },
];

export type MapClickEvaluation =
  | { kind: 'unexplored'; hint: string }
  | { kind: 'impassable'; hint: string }
  | { kind: 'blocked_gatekeeper'; hint: string }
  | { kind: 'haven'; haven: HavenDef }
  | { kind: 'waypoint'; x: number; z: number };

export interface FastTravelPreview {
  canTravel: boolean;
  reason?: string;
  haven: HavenDef;
  distM: number;
  hours: number;
  stamCost: number;
  sustCost: number;
  projectedClock: ProjectedClock;
}

export interface FastTravelResult {
  ok: boolean;
  reason?: string;
  summary: string;
  hoursElapsed: number;
  dawnsCrossed: number;
}

export function getHavenById(id: string): HavenDef | undefined {
  return HAVEN_DEFS.find((h) => h.id === id);
}

export function isPartyAtHaven(state: WorldProofState, haven: HavenDef): boolean {
  if (haven.id === 'ashenford') {
    return state.isInsideAshenford();
  }
  return Math.hypot(state.partyX - haven.iconX, state.partyZ - haven.iconZ) <= 22;
}

export function evaluateMapClick(
  state: WorldProofState,
  getExploredFn: (x: number, z: number) => number,
  worldX: number,
  worldZ: number
): MapClickEvaluation {
  // Check discovered havens first
  for (const h of HAVEN_DEFS) {
    if (!state.discoveredHavens.has(h.id)) continue;
    const hitHaven =
      h.id === 'ashenford'
        ? worldX >= ASHENFORD_BOUNDS.minX - 10 &&
          worldX <= ASHENFORD_BOUNDS.maxX + 10 &&
          worldZ >= ASHENFORD_BOUNDS.minZ - 10 &&
          worldZ <= ASHENFORD_BOUNDS.maxZ + 10
        : Math.hypot(worldX - h.iconX, worldZ - h.iconZ) <= 24;
    if (hitHaven && (h.id === 'ashenford' || getExploredFn(h.iconX, h.iconZ) >= 0.18)) {
      return { kind: 'haven', haven: h };
    }
  }

  if (
    worldX < 8 ||
    worldX > WORLD_WIDTH - 8 ||
    worldZ < 8 ||
    worldZ > WORLD_DEPTH - 8
  ) {
    return { kind: 'impassable', hint: 'Impassable terrain' };
  }

  if (getExploredFn(worldX, worldZ) < 0.18) {
    return { kind: 'unexplored', hint: 'Unexplored territory — scout nearer first' };
  }

  if (state.map.isBarricadeBlocking(worldX, worldZ, state.gatekeepersDefeated)) {
    return {
      kind: 'blocked_gatekeeper',
      hint: 'Route blocked by undefeated Gatekeeper — clear the canyon pass first',
    };
  }

  if (state.transport !== 'backpack' && state.map.terrainAt(worldX, worldZ) === 'roots') {
    return { kind: 'impassable', hint: 'Impassable terrain (Narrow Roots require Backpack)' };
  }

  const terrain = state.map.terrainAt(worldX, worldZ);
  if (terrain === 'wall' || terrain === 'river' || state.map.isChokepointRidgeAt(worldX, worldZ)) {
    return { kind: 'impassable', hint: 'Impassable terrain' };
  }

  const snapped = findNearestNavigablePoint(
    state.map,
    worldX,
    worldZ,
    state.transport,
    state.gatekeepersDefeated,
    2
  );
  if (!snapped) {
    return { kind: 'impassable', hint: 'Impassable terrain' };
  }

  return { kind: 'waypoint', x: Number(snapped.x.toFixed(1)), z: Number(snapped.z.toFixed(1)) };
}

export function calculateFastTravelPreview(
  state: WorldProofState,
  targetHavenId: HavenId
): FastTravelPreview {
  const haven = getHavenById(targetHavenId) ?? HAVEN_DEFS[0];
  const baseProjected = projectTimeAfterHours(state.time.day, state.time.timeHours, 0);

  if (state.carryingBlightCore && !state.campaignCompleted) {
    return {
      canTravel: false,
      reason: 'Carrying the Blight Core — Fast-Travel sealed! March south to Ashenford.',
      haven,
      distM: 0,
      hours: 0,
      stamCost: 0,
      sustCost: 0,
      projectedClock: baseProjected,
    };
  }

  if (!state.discoveredHavens.has(haven.id)) {
    return {
      canTravel: false,
      reason: 'Haven not yet discovered — scout it on foot first',
      haven,
      distM: 0,
      hours: 0,
      stamCost: 0,
      sustCost: 0,
      projectedClock: baseProjected,
    };
  }

  if (isPartyAtHaven(state, haven)) {
    return {
      canTravel: false,
      reason: 'Caravan is already at this haven',
      haven,
      distM: 0,
      hours: 0,
      stamCost: 0,
      sustCost: 0,
      projectedClock: baseProjected,
    };
  }

  const curZone = state.getCurrentZone();
  if (((curZone === 1 && haven.zone >= 2) || (curZone >= 2 && haven.zone === 1)) && !state.gatekeepersDefeated.z1) {
    return {
      canTravel: false,
      reason: 'Blocked by Bridge of Thorns Gatekeeper',
      haven,
      distM: 0,
      hours: 0,
      stamCost: 0,
      sustCost: 0,
      projectedClock: baseProjected,
    };
  }
  if (((curZone <= 2 && haven.zone === 3) || (curZone === 3 && haven.zone <= 2)) && !state.gatekeepersDefeated.z2) {
    return {
      canTravel: false,
      reason: 'Blocked by Ash-Gate Crossing Warlord',
      haven,
      distM: 0,
      hours: 0,
      stamCost: 0,
      sustCost: 0,
      projectedClock: baseProjected,
    };
  }

  const straightDistM = Math.hypot(haven.x - state.partyX, haven.z - state.partyZ);
  const distM = Math.round(straightDistM * 1.18);
  const roadSpeedMps = BASE_MOVE_SPEED_MPS * TERRAIN_CATALOG.road.speedMult;
  const metersPerInGameHour = roadSpeedMps * (DAY_LENGTH_SECONDS / 24);
  const hours = Math.max(0.5, Number((distM / metersPerInGameHour).toFixed(1)));

  // Fast-Travel burns 75% of equivalent road walking Stamina & Sustenance
  const stamCost = Math.max(
    1,
    Math.round(((TERRAIN_CATALOG.road.stamPer20M * 0.75) * distM) / COST_UNIT_M)
  );
  const sustCost = Math.max(
    1,
    Math.round(((TERRAIN_CATALOG.road.sustPer20M * 0.75) * distM) / COST_UNIT_M)
  );
  const projectedClock = projectTimeAfterHours(state.time.day, state.time.timeHours, hours);

  return {
    canTravel: true,
    haven,
    distM,
    hours,
    stamCost,
    sustCost,
    projectedClock,
  };
}

export function executeFastTravel(
  state: WorldProofState,
  targetHavenId: HavenId
): FastTravelResult {
  const preview = calculateFastTravelPreview(state, targetHavenId);
  if (!preview.canTravel) {
    return {
      ok: false,
      reason: preview.reason,
      summary: preview.reason ?? 'Cannot Fast-Travel right now.',
      hoursElapsed: 0,
      dawnsCrossed: 0,
    };
  }

  const adv = state.advanceByHours(preview.hours);
  for (const m of state.party) {
    if (m.hp <= 0) continue;
    const personalMult = getCrewCombatStats(m.id, m.level).personalStamMult;
    const drop = Math.max(1, Math.round(preview.stamCost * personalMult));
    m.stamina = Math.max(0, m.stamina - drop);
  }
  for (const m of state.party) {
    m.sustenance = Math.max(0, m.sustenance - preview.sustCost);
  }

  state.partyX = preview.haven.x;
  state.partyZ = preview.haven.z;
  state.refillValorPointsIfLow();
  state.syncInventoryChanges();

  const creepNote = adv.dawnsCrossed > 0 ? ` · +${adv.creepDelta}% Daily Creep` : '';
  return {
    ok: true,
    hoursElapsed: preview.hours,
    dawnsCrossed: adv.dawnsCrossed,
    summary: `Fast-Traveled to ${preview.haven.shortName} (+${preview.hours}h · -${preview.stamCost} Stam · -${preview.sustCost} Sust${creepNote}).`,
  };
}
