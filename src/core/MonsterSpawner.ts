import {
  buildEnemySquadForEncounter,
  type EncounterRiskTier,
} from '../data/combatData.ts';
import {
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WEST_BRIDGE_POS,
  WORLD_WIDTH,
  Z2_BRIDGE_POS,
  ZONE_1_MIN_Z,
  ZONE_2_MIN_Z,
  zoneForWorldZ,
  type MonsterArchetype,
  type WorldMap,
  type ZoneId,
} from './WorldMap.ts';

export const WAYSTATION_NO_SPAWN_RADIUS_M = 38;
export const WAYSTATION_REPEL_RADIUS_M = 24;
export const ASHENFORD_SAFE_MAX_Z = 940;
export const CROSSING_EXCLUSION_RADIUS_M = 22;
export const PLAYER_SPAWN_EXCLUSION_M = 50;
export const MIN_SQUAD_SPACING_M = 48;
export const DEFAULT_PATROL_LEASH_M = 38;
export const PURSUIT_SQUAD_LEASH_M = 40;

export function isInsideWaystationSanctuary(x: number, z: number): boolean {
  return (
    Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= WAYSTATION_REPEL_RADIUS_M ||
    Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= WAYSTATION_REPEL_RADIUS_M
  );
}

/**
 * Prevents patrols or pursuit squads from chasing infinitely across the map or into safe sanctuaries.
 */
export function shouldBreakPatrolPursuit(
  distFromHomeM: number,
  distToPartyM: number,
  leashRadiusM: number,
  partyInSafeZone: boolean,
  patrolInSafeZone: boolean
): boolean {
  if (partyInSafeZone || patrolInSafeZone) return true;
  if (distFromHomeM > leashRadiusM) return true;
  if (distToPartyM > leashRadiusM * 1.15) return true;
  return false;
}

export interface ActivePatrolRecord {
  id: string;
  slotKey: string;
  zone: ZoneId;
  name: string;
  displayLabel: string;
  riskTier: EncounterRiskTier;
  kind: MonsterArchetype;
  members: MonsterArchetype[];
  homeX: number;
  homeZ: number;
  patrolRadius: number;
  speed: number;
  isNightStalker?: boolean;
}

const ZONE_SLOT_COUNTS: Record<ZoneId, number> = {
  1: 5,
  2: 6,
  3: 6,
};

const ZONE_Z_RANGES: Record<ZoneId, { minZ: number; maxZ: number }> = {
  1: { minZ: ZONE_1_MIN_Z + 18, maxZ: ASHENFORD_SAFE_MAX_Z - 12 },
  2: { minZ: ZONE_2_MIN_Z + 18, maxZ: ZONE_1_MIN_Z - 18 },
  3: { minZ: 48, maxZ: ZONE_2_MIN_Z - 18 },
};

const CROSSING_EXCLUSION_CENTERS = [
  WEST_BRIDGE_POS,
  Z2_BRIDGE_POS,
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  BOSS_CRATER_POS,
] as const;

export class MonsterSpawner {
  private readonly map: WorldMap;
  private rngState: number;
  public activePatrols: ActivePatrolRecord[] = [];
  public defeatedSlotKeys = new Set<string>();
  private seq = 1;

  constructor(map: WorldMap, seed = 90421) {
    this.map = map;
    this.rngState = seed | 0 || 90421;
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) | 0;
    return ((this.rngState >>> 0) % 100000) / 100000;
  }

  public isValidSpawnLocation(
    x: number,
    z: number,
    playerX: number,
    playerZ: number,
    existing: ReadonlyArray<{ homeX: number; homeZ: number }>,
    enforceSpacing = true
  ): boolean {
    if (x < 32 || x > WORLD_WIDTH - 32 || z < 36 || z >= ASHENFORD_SAFE_MAX_Z) return false;

    // Mask 1: 38m Waystation Sanctuary No-Spawn exclusion
    if (
      Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < WAYSTATION_NO_SPAWN_RADIUS_M ||
      Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < WAYSTATION_NO_SPAWN_RADIUS_M
    ) {
      return false;
    }

    // Mask 2: Ashenford perimeter (checked above z >= 940)
    // Mask 3: 22m exclusion around Bridges, Chokepoint canyons & Boss Crater
    for (const c of CROSSING_EXCLUSION_CENTERS) {
      if (Math.hypot(x - c.x, z - c.z) < CROSSING_EXCLUSION_RADIUS_M) return false;
    }
    for (const lair of this.map.blightLairs) {
      if (Math.hypot(x - lair.x, z - lair.z) < CROSSING_EXCLUSION_RADIUS_M) return false;
    }

    // Mask 4: Anti-pop-in >= 50m from caravan
    if (Math.hypot(x - playerX, z - playerZ) < PLAYER_SPAWN_EXCLUSION_M) return false;

    // Terrain walkability check
    if (this.map.riverInfoAt(x, z).bankDist < 2.2) return false;
    if (this.map.isSolidAt(x, z, 1.0, { z1: true, z2: true })) return false;
    if (this.map.isMountainHover(x, z)) return false;

    // >= 48m spacing between active squads
    if (enforceSpacing) {
      for (const other of existing) {
        if (Math.hypot(x - other.homeX, z - other.homeZ) < MIN_SQUAD_SPACING_M) {
          return false;
        }
      }
    }
    return true;
  }

  private pickRandomValidSpot(
    zone: ZoneId,
    playerX: number,
    playerZ: number,
    existing: ReadonlyArray<{ homeX: number; homeZ: number }>
  ): { x: number; z: number } | null {
    const range = ZONE_Z_RANGES[zone];
    for (let attempt = 0; attempt < 240; attempt++) {
      const x = 40 + this.rand() * (WORLD_WIDTH - 80);
      const z = range.minZ + this.rand() * (range.maxZ - range.minZ);
      if (zoneForWorldZ(z) !== zone) continue;
      if (this.isValidSpawnLocation(x, z, playerX, playerZ, existing, true)) {
        return { x: Number(x.toFixed(1)), z: Number(z.toFixed(1)) };
      }
    }
    return null;
  }

  private buildRecordForSpot(
    slotKey: string,
    zone: ZoneId,
    x: number,
    z: number,
    isNightStalker = false
  ): ActivePatrolRecord {
    const offRoadDist = this.map.getDistanceToRoadM(x, z);
    const riskTier: EncounterRiskTier = isNightStalker ? 'stalker' : offRoadDist > 38 ? 'veteran' : 'road';
    const seedVal = this.seq * 37 + Math.round(x + z);
    const squad = buildEnemySquadForEncounter(zone, riskTier, undefined, seedVal);
    const leadKind = squad.members[0];
    const badgeTag = isNightStalker
      ? 'Nocturnal'
      : riskTier === 'veteran'
        ? `Veteran Tier ${zone}`
        : `Tier ${zone}`;

    return {
      id: `${slotKey}_${this.seq++}`,
      slotKey,
      zone,
      name: squad.title,
      displayLabel: `${squad.title} · ${badgeTag}`,
      riskTier,
      kind: leadKind,
      members: squad.members,
      homeX: x,
      homeZ: z,
      patrolRadius: isNightStalker ? 14 : 18 + Math.round(this.rand() * 6),
      speed: isNightStalker ? 4.4 : leadKind === 'wolf' ? 2.8 : 2.25,
      isNightStalker,
    };
  }

  public spawnInitialPatrols(playerX: number, playerZ: number): ActivePatrolRecord[] {
    this.activePatrols = [];
    this.defeatedSlotKeys.clear();
    this.fillZoneSlots(playerX, playerZ, true);
    return this.activePatrols;
  }

  public refillAtDawn(playerX: number, playerZ: number): ActivePatrolRecord[] {
    // Clear nocturnal stalkers at Dawn and refill only missing day slots
    this.activePatrols = this.activePatrols.filter((p) => !p.isNightStalker);
    this.defeatedSlotKeys.clear();
    this.fillZoneSlots(playerX, playerZ, false);
    return this.activePatrols;
  }

  private fillZoneSlots(playerX: number, playerZ: number, forceAll: boolean): void {
    const zones: ZoneId[] = [1, 2, 3];
    for (const zone of zones) {
      const target = ZONE_SLOT_COUNTS[zone];
      for (let idx = 0; idx < target; idx++) {
        const slotKey = `z${zone}_slot_${idx}`;
        if (!forceAll && this.activePatrols.some((p) => p.slotKey === slotKey)) continue;
        if (!forceAll && this.defeatedSlotKeys.has(slotKey)) continue;
        const spot = this.pickRandomValidSpot(zone, playerX, playerZ, this.activePatrols);
        if (!spot) continue;
        this.activePatrols.push(this.buildRecordForSpot(slotKey, zone, spot.x, spot.z, false));
      }
    }
  }

  public spawnNightStalkers(playerX: number, playerZ: number): ActivePatrolRecord[] {
    this.clearNightStalkers();
    const zones: ZoneId[] = [1, 2, 3];
    zones.forEach((zone, idx) => {
      const spot = this.pickRandomValidSpot(zone, playerX, playerZ, this.activePatrols);
      if (spot) {
        this.activePatrols.push(this.buildRecordForSpot(`stalker_${idx}`, zone, spot.x, spot.z, true));
      }
    });
    return this.activePatrols.filter((p) => p.isNightStalker);
  }

  public clearNightStalkers(): void {
    this.activePatrols = this.activePatrols.filter((p) => !p.isNightStalker);
  }

  public markDefeated(patrolId: string): boolean {
    const idx = this.activePatrols.findIndex((p) => p.id === patrolId);
    if (idx < 0) return false;
    const [removed] = this.activePatrols.splice(idx, 1);
    this.defeatedSlotKeys.add(removed.slotKey);
    return true;
  }

  public getPatrolById(id: string): ActivePatrolRecord | undefined {
    return this.activePatrols.find((p) => p.id === id);
  }

  public serialize(): { activePatrols: ActivePatrolRecord[]; defeatedSlotKeys: string[] } {
    return {
      activePatrols: this.activePatrols.map((p) => ({ ...p, members: [...p.members] })),
      defeatedSlotKeys: [...this.defeatedSlotKeys],
    };
  }

  public restoreFromSave(
    savedPatrols: ActivePatrolRecord[] | undefined,
    defeatedKeys: string[] | undefined,
    playerX: number,
    playerZ: number
  ): void {
    if (!savedPatrols || savedPatrols.length === 0) {
      // Backward compatibility with Gate 3.1 saves
      this.spawnInitialPatrols(playerX, playerZ);
      return;
    }
    this.activePatrols = savedPatrols.map((p) => ({ ...p, members: [...p.members] }));
    this.defeatedSlotKeys = new Set(defeatedKeys ?? []);
    if (this.seq <= this.activePatrols.length + 1) {
      this.seq = this.activePatrols.length + 10;
    }
  }
}
