import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';

export const WORLD_WIDTH = 160; // x in [0, 160] meters
export const WORLD_DEPTH = 220; // z in [0, 220] meters, North = -Z
export const WATER_LEVEL = -0.35;

export const ASHENFORD_BOUNDS = {
  minX: 62,
  maxX: 98,
  minZ: 184,
  maxZ: 210,
} as const;

export const GATE_POS = { x: 80, z: 184 } as const;
export const START_POS = { x: 80, z: 178 } as const;
export const WAYSTATION_1_POS = { x: 80, z: 126 } as const;
export const WAYSTATION_2_POS = { x: 80, z: 64 } as const;
export const BOSS_CRATER_POS = { x: 80, z: 22 } as const;

export const ZONE_1_MIN_Z = 120;
export const ZONE_2_MIN_Z = 56;

export type ZoneId = 1 | 2 | 3;

export function zoneForWorldZ(z: number): ZoneId {
  if (z >= ZONE_1_MIN_Z) return 1;
  if (z >= ZONE_2_MIN_Z) return 2;
  return 3;
}

export interface RiverBridgeDef {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfLength: number;
}

export interface TreeSpawnDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  kind: 'pineTall' | 'pineRound' | 'oak' | 'oakDark' | 'dead' | 'forest';
}

export interface PropSpawnDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  kind: 'bush' | 'rock' | 'mushroom' | 'stump' | 'logs';
}

export interface SalvageCacheDef {
  id: string;
  x: number;
  z: number;
  zone: ZoneId;
  looted: boolean;
  label: string;
}

export interface PoiDef {
  id: string;
  name: string;
  loreText: string;
  x: number;
  z: number;
  spurJoinZ: number;
  zone: ZoneId;
  discovered: boolean;
  kind: 'watchtower' | 'convoy' | 'outpost' | 'battery';
}

export interface WildlifeSpawnDef {
  id: string;
  kind: 'stag' | 'fox';
  homeX: number;
  homeZ: number;
  patrolRadius: number;
  speed: number;
}

export interface MonsterSpawnDef {
  id: string;
  name: string;
  zone: ZoneId;
  kind: 'boar' | 'hound' | 'puffcap' | 'stalker' | 'leech' | 'pikeman' | 'ash_hound' | 'boss';
  isBoss: boolean;
  homeX: number;
  homeZ: number;
  patrolRadius: number;
  speed: number;
}

export interface BiomeWeights {
  z1: number;
  z2: number;
  z3: number;
  mud: number;
  spore: number;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

export class WorldMap {
  public readonly solidGrid = new Uint8Array(WORLD_WIDTH * WORLD_DEPTH);
  public readonly terrainGrid: TerrainType[] = new Array(WORLD_WIDTH * WORLD_DEPTH);
  public readonly bridges: RiverBridgeDef[] = [];
  public readonly pois: PoiDef[] = [];
  public readonly trees: TreeSpawnDef[] = [];
  public readonly props: PropSpawnDef[] = [];
  public readonly salvageCaches: SalvageCacheDef[] = [];
  public readonly patrols: MonsterSpawnDef[] = [];
  public readonly wildlife: WildlifeSpawnDef[] = [];
  public readonly buildingColliders: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];

  private readonly noiseH: (x: number, z: number) => number;
  private readonly noiseB: (x: number, z: number) => number;
  private readonly noiseC: (x: number, z: number) => number;

  constructor(seed = 20261206) {
    this.noiseH = createNoise2D(createMulberry32(seed));
    this.noiseB = createNoise2D(createMulberry32(seed + 1337));
    this.noiseC = createNoise2D(createMulberry32(seed + 7919));

    this.buildPois();
    this.buildBridges();
    this.buildVillageColliders();
    this.buildSalvageCaches();
    this.buildNavCells();
    this.buildTreesAndProps();
    this.buildEntities();
  }

  public roadCenterX(z: number): number {
    if (z >= ASHENFORD_BOUNDS.minZ - 2) return 80;
    const anchorPull =
      Math.exp(-Math.pow((z - START_POS.z) / 9, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_1_POS.z) / 10, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_2_POS.z) / 10, 2)) +
      Math.exp(-Math.pow((z - BOSS_CRATER_POS.z) / 11, 2));
    const pull = clamp(1 - anchorPull * 0.92, 0.05, 1);
    const wave =
      Math.sin((184 - z) * 0.058) * 14 +
      Math.sin((184 - z) * 0.125 + 1.0) * 6 +
      this.noiseH(0.5, z * 0.025) * 6;
    return clamp(80 + wave * pull, 34, 126);
  }

  public river1CenterZ(x: number): number {
    return 150 + Math.sin(x * 0.062) * 3.8 + this.noiseB(x * 0.028, 1.4) * 2.4;
  }

  public river2CenterZ(x: number): number {
    return 88 + Math.cos(x * 0.055 + 0.7) * 4.2 + this.noiseB(x * 0.025, 6.2) * 2.6;
  }

  public riverInfoAt(x: number, z: number): { inRiver: boolean; bankDist: number; depthFactor: number } {
    const r1Z = this.river1CenterZ(x);
    const d1 = Math.abs(z - r1Z);
    const half1 = 3.2;
    if (d1 < half1) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d1 / half1, 0, 1) };
    }

    const r2Z = this.river2CenterZ(x);
    const d2 = Math.abs(z - r2Z);
    const half2 = 3.4;
    if (d2 < half2) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d2 / half2, 0, 1) };
    }

    return { inRiver: false, bankDist: Math.min(d1 - half1, d2 - half2), depthFactor: 0 };
  }

  public bridgeAt(x: number, z: number): RiverBridgeDef | null {
    for (const b of this.bridges) {
      if (Math.abs(x - b.x) <= b.halfWidth && Math.abs(z - b.z) <= b.halfLength) {
        return b;
      }
    }
    return null;
  }

  public getRoadBlend(x: number, z: number): number {
    let blend = 0;
    if (z >= BOSS_CRATER_POS.z - 2 && z <= 204) {
      const dMain = Math.abs(x - this.roadCenterX(z));
      blend = Math.max(blend, 1 - smoothstep(1.9, 4.1, dMain));
    }

    for (const poi of this.pois) {
      const joinX = this.roadCenterX(poi.spurJoinZ);
      const dSq = distToSegmentSq(x, z, joinX, poi.spurJoinZ, poi.x, poi.z);
      const d = Math.sqrt(dSq);
      blend = Math.max(blend, (1 - smoothstep(1.3, 2.8, d)) * 0.92);
    }

    // Bridge approach aprons
    for (const b of this.bridges) {
      const dB = Math.hypot(x - b.x, (z - b.z) * 0.45);
      blend = Math.max(blend, (1 - smoothstep(2.0, 4.5, dB)) * 0.85);
    }
    return blend;
  }

  public getBiomeWeights(x: number, z: number): BiomeWeights {
    const warp = this.noiseB(x * 0.025, z * 0.025) * 9.0;
    const wz = z + warp;

    // Smooth 18m biome blend across Z1 -> Z2 -> Z3 (zero straight horizontal cutoffs)
    const toZ2 = smoothstep(ZONE_1_MIN_Z + 9, ZONE_1_MIN_Z - 9, wz);
    const toZ3 = smoothstep(ZONE_2_MIN_Z + 9, ZONE_2_MIN_Z - 9, wz);

    const z1 = clamp(1 - toZ2, 0, 1);
    const z3 = clamp(toZ3, 0, 1);
    const z2 = clamp(1 - z1 - z3, 0, 1);

    const road = this.getRoadBlend(x, z);
    const insideFort =
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2 &&
      z >= ASHENFORD_BOUNDS.minZ - 2;
    const landmarkMask = Math.max(
      insideFort ? 1 : 0,
      1 - smoothstep(5, 11, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(5, 11, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(7, 14, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z))
    );

    const rawMud = smoothstep(0.36, 0.62, this.noiseH(x * 0.045 + 14, z * 0.045) + z2 * 0.14);
    const rawSpore = z < 146 ? smoothstep(0.38, 0.64, this.noiseC(x * 0.048 + 31, z * 0.048) + z2 * 0.16) : 0;

    return {
      z1,
      z2,
      z3,
      mud: rawMud * (1 - road * 0.92) * (1 - landmarkMask),
      spore: rawSpore * (1 - road * 0.85) * (1 - landmarkMask),
    };
  }

  /**
   * Continuous contoured valley heightfield (m): flat 0.6m fortress plateau, framing hills up to 4.8m, carved rivers below -0.35m.
   */
  public getHeight(x: number, z: number): number {
    // 1. Riverbed depression first
    const rInfo = this.riverInfoAt(x, z);
    const r1Z = this.river1CenterZ(x);
    const r2Z = this.river2CenterZ(x);
    const bankDist = Math.min(Math.abs(z - r1Z) - 3.2, Math.abs(z - r2Z) - 3.4);

    if (rInfo.inRiver) {
      return WATER_LEVEL - 0.18 - rInfo.depthFactor * 1.15;
    }

    // 2. Ashenford flat plateau (0.6m) blending smoothly over 7m skirt outside walls
    const fxDist = Math.max(ASHENFORD_BOUNDS.minX - x, x - ASHENFORD_BOUNDS.maxX, 0);
    const fzDist = Math.max(ASHENFORD_BOUNDS.minZ - z, z - ASHENFORD_BOUNDS.maxZ, 0);
    const fortDist = Math.hypot(fxDist, fzDist);
    const fortMask = 1 - smoothstep(0.5, 8.0, fortDist);

    // 3. Undulating valley hills along flanks (0.35m..4.6m)
    const valleyWall = Math.pow(clamp(Math.abs(x - 80) / 68, 0, 1), 1.65) * 3.4;
    const ridgeNoise =
      this.noiseH(x * 0.022, z * 0.022) * 1.15 +
      this.noiseC(x * 0.052 + 8, z * 0.052) * 0.35;
    let hill = 0.55 + valleyWall + Math.max(-0.2, ridgeNoise);

    // Flatten slightly along S-curve road, POI clearings, Waystations, and Boss Crater
    const roadMask = this.getRoadBlend(x, z);
    const clearingMask = Math.max(
      roadMask * 0.8,
      1 - smoothstep(4, 10, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(4, 10, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(6, 13, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => (1 - smoothstep(3, 7, Math.hypot(x - p.x, z - p.z))) * 0.85)
    );
    hill = hill * (1 - clearingMask * 0.68) + 0.42 * (clearingMask * 0.68);
    // Subtle carved road rut dip
    hill -= roadMask * 0.14;

    // Gentle slope down to water banks along rivers
    if (bankDist < 5.0) {
      const shoreT = smoothstep(0, 5.0, bankDist);
      hill = (WATER_LEVEL + 0.25) * (1 - shoreT) + hill * shoreT;
    }

    return 0.6 * fortMask + hill * (1 - fortMask);
  }

  /**
   * Ground Y including parabolic wooden bridge decks for walking entities.
   */
  public getWalkHeight(x: number, z: number): number {
    const b = this.bridgeAt(x, z);
    if (b) {
      const t = clamp(1 - Math.abs(z - b.z) / b.halfLength, 0, 1);
      const arch = Math.sin(t * Math.PI * 0.5);
      return 0.28 + arch * 0.55;
    }
    return this.getHeight(x, z);
  }

  private buildPois(): void {
    this.pois.push(
      {
        id: 'poi_watchtower',
        name: 'Ruined Watchtower',
        loreText: 'Logbook fragment: Signal fires along the western ridge failed eighteen winters ago.',
        x: 42,
        z: 162,
        spurJoinZ: 166,
        zone: 1,
        discovered: false,
        kind: 'watchtower',
      },
      {
        id: 'poi_convoy',
        name: 'Overgrown Supply Convoy',
        loreText: 'Shattered royal wagons—their alchemical salt crates burst long before the moss took hold.',
        x: 120,
        z: 138,
        spurJoinZ: 138,
        zone: 1,
        discovered: false,
        kind: 'convoy',
      },
      {
        id: 'poi_outpost',
        name: 'Sunken Alchemy Outpost',
        loreText: 'Cracked alembic vats still hum with violet residue seeping north into the mire.',
        x: 44,
        z: 78,
        spurJoinZ: 76,
        zone: 2,
        discovered: false,
        kind: 'outpost',
      },
      {
        id: 'poi_battery',
        name: 'Shattered Siege Battery',
        loreText: 'Twin siege-boiler hulls split open toward the Ash Scar—their core marched into the crater.',
        x: 116,
        z: 38,
        spurJoinZ: 40,
        zone: 3,
        discovered: false,
        kind: 'battery',
      }
    );
  }

  private buildBridges(): void {
    const r1X = [42, Math.round(this.roadCenterX(150)), 118];
    const r2X = [40, Math.round(this.roadCenterX(88)), 120];

    r1X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r1_b${idx}`,
        x: bx,
        z: this.river1CenterZ(bx),
        halfWidth: 2.7,
        halfLength: 5.5,
      });
    });
    r2X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r2_b${idx}`,
        x: bx,
        z: this.river2CenterZ(bx),
        halfWidth: 2.7,
        halfLength: 5.7,
      });
    });
  }

  private buildVillageColliders(): void {
    // Colliders for Ashenford buildings inside [62..98, 184..210], leaving clear streets & North Gate open
    this.buildingColliders.push(
      { minX: 65, maxX: 73, minZ: 189, maxZ: 196 }, // NW Hall / Barracks
      { minX: 87, maxX: 95, minZ: 189, maxZ: 196 }, // NE Blacksmith Slot
      { minX: 65, maxX: 72, minZ: 200, maxZ: 207 }, // SW Apothecary Slot
      { minX: 88, maxX: 95, minZ: 200, maxZ: 207 }, // SE Stables + Livestock Pen
      { minX: 78.2, maxX: 81.8, minZ: 196.2, maxZ: 199.8 } // Central Stone Well
    );
  }

  private buildSalvageCaches(): void {
    const items: Array<[string, number, number, string]> = [
      ['sal_z1_a', 89, 170, 'Wrecked Supply Wagon'],
      ['sal_z1_b', 49, 160, 'Scout Drop Satchel'],
      ['sal_z1_c', 112, 134, 'Overturned Escort Chest'],
      ['sal_z2_a', 48, 104, 'Sunken Alchemy Crate'],
      ['sal_z2_b', 114, 102, 'Mire Outrider Pack'],
      ['sal_z2_c', 50, 74, 'Rusted War-Chest'],
      ['sal_z3_a', 52, 46, 'Ash-Scarred Lockbox'],
      ['sal_z3_b', 110, 34, 'Siege Caisson Salvage'],
    ];
    for (const [id, x, z, label] of items) {
      this.salvageCaches.push({ id, x, z, zone: zoneForWorldZ(z), looted: false, label });
    }
  }

  public terrainAt(x: number, z: number): TerrainType {
    if (x < 6 || x >= WORLD_WIDTH - 6 || z < 6 || z >= WORLD_DEPTH - 6) {
      return 'wall';
    }

    // Ashenford 4-sided Perimeter Walls + Open North Gate
    const onNorthWall =
      Math.abs(z - ASHENFORD_BOUNDS.minZ) <= 1.1 &&
      x >= ASHENFORD_BOUNDS.minX - 1 &&
      x <= ASHENFORD_BOUNDS.maxX + 1;
    if (onNorthWall) {
      return Math.abs(x - GATE_POS.x) <= 2.6 ? 'gate' : 'wall';
    }
    const onSouthWall =
      Math.abs(z - ASHENFORD_BOUNDS.maxZ) <= 1.1 &&
      x >= ASHENFORD_BOUNDS.minX - 1 &&
      x <= ASHENFORD_BOUNDS.maxX + 1;
    const onSideWalls =
      z >= ASHENFORD_BOUNDS.minZ - 1 &&
      z <= ASHENFORD_BOUNDS.maxZ + 1 &&
      (Math.abs(x - ASHENFORD_BOUNDS.minX) <= 1.1 || Math.abs(x - ASHENFORD_BOUNDS.maxX) <= 1.1);
    if (onSouthWall || onSideWalls) {
      return 'wall';
    }

    if (
      x > ASHENFORD_BOUNDS.minX &&
      x < ASHENFORD_BOUNDS.maxX &&
      z > ASHENFORD_BOUNDS.minZ &&
      z < ASHENFORD_BOUNDS.maxZ
    ) {
      return 'village';
    }

    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 5.5) return 'waystation';
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 5.5) return 'waystation';
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) <= 7.5) return 'crater';

    for (const poi of this.pois) {
      if (Math.hypot(x - poi.x, z - poi.z) <= 4.2) return 'poi';
    }

    if (this.bridgeAt(x, z)) return 'bridge';
    if (this.riverInfoAt(x, z).inRiver) return 'river';

    for (const s of this.salvageCaches) {
      if (!s.looted && Math.hypot(x - s.x, z - s.z) <= 2.4) return 'salvage';
    }

    if (this.getRoadBlend(x, z) >= 0.45) return 'road';

    const w = this.getBiomeWeights(x, z);
    if (w.mud >= 0.42) return 'mud';
    if (w.spore >= 0.42) return 'spore';

    const rootsNoise = this.noiseC(x * 0.085, z * 0.085);
    if (z < 168 && rootsNoise > 0.65 && this.getRoadBlend(x, z) < 0.25) {
      return 'roots';
    }
    return 'forest';
  }

  private buildNavCells(): void {
    for (let cz = 0; cz < WORLD_DEPTH; cz++) {
      for (let cx = 0; cx < WORLD_WIDTH; cx++) {
        const wx = cx + 0.5;
        const wz = cz + 0.5;
        const idx = cz * WORLD_WIDTH + cx;
        const t = this.terrainAt(wx, wz);
        this.terrainGrid[idx] = t;
        this.solidGrid[idx] = t === 'wall' || t === 'river' ? 1 : 0;
      }
    }

    // Mark Ashenford buildings solid
    for (const c of this.buildingColliders) {
      const x0 = clamp(Math.floor(c.minX), 0, WORLD_WIDTH - 1);
      const x1 = clamp(Math.floor(c.maxX), 0, WORLD_WIDTH - 1);
      const z0 = clamp(Math.floor(c.minZ), 0, WORLD_DEPTH - 1);
      const z1 = clamp(Math.floor(c.maxZ), 0, WORLD_DEPTH - 1);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          this.solidGrid[z * WORLD_WIDTH + x] = 1;
        }
      }
    }
  }

  private isNearClearingOrRoad(x: number, z: number): boolean {
    if (this.getRoadBlend(x, z) > 0.14) return true;
    if (
      x >= ASHENFORD_BOUNDS.minX - 4 &&
      x <= ASHENFORD_BOUNDS.maxX + 4 &&
      z >= ASHENFORD_BOUNDS.minZ - 5 &&
      z <= ASHENFORD_BOUNDS.maxZ + 4
    ) {
      return true;
    }
    if (this.riverInfoAt(x, z).bankDist < 2.2 || this.bridgeAt(x, z)) return true;
    if (Math.hypot(x - START_POS.x, z - START_POS.z) < 6) return true;
    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < 9) return true;
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < 9) return true;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) < 12) return true;
    for (const p of this.pois) {
      if (Math.hypot(x - p.x, z - p.z) < 7.5) return true;
    }
    for (const s of this.salvageCaches) {
      if (Math.hypot(x - s.x, z - s.z) < 4) return true;
    }
    return false;
  }

  private buildTreesAndProps(): void {
    const rng = createMulberry32(71042);

    // 1. Dense perimeter forest framing border [0..160, 0..220]
    for (let z = 3; z < WORLD_DEPTH - 2; z += 3.2) {
      for (let x = 3; x < WORLD_WIDTH - 2; x += 3.2) {
        const isBorder = x < 8 || x > WORLD_WIDTH - 8 || z < 8 || z > WORLD_DEPTH - 7;
        if (!isBorder) continue;
        const px = x + (rng() - 0.5) * 1.4;
        const pz = z + (rng() - 0.5) * 1.4;
        const zId = zoneForWorldZ(pz);
        const kind: TreeSpawnDef['kind'] =
          zId === 3 ? (rng() < 0.7 ? 'dead' : 'oakDark') : zId === 2 ? (rng() < 0.5 ? 'pineTall' : 'oakDark') : rng() < 0.55 ? 'pineTall' : 'forest';
        this.trees.push({
          x: px,
          y: this.getHeight(px, pz) - 0.08,
          z: pz,
          scale: 1.55 + rng() * 0.55,
          yaw: rng() * Math.PI * 2,
          kind,
        });
      }
    }

    // 2. Interior clustered diorama woods (~850-1050 trees across Z1/Z2/Z3)
    for (let z = 10; z < WORLD_DEPTH - 8; z += 3.1) {
      for (let x = 10; x < WORLD_WIDTH - 10; x += 3.1) {
        const px = x + (rng() - 0.5) * 1.9;
        const pz = z + (rng() - 0.5) * 1.9;
        if (this.isNearClearingOrRoad(px, pz)) continue;

        const w = this.getBiomeWeights(px, pz);
        if (w.mud > 0.36) continue;

        const density = this.noiseC(px * 0.055 + 5, pz * 0.055 - 4);
        if (density > -0.02) {
          let kind: TreeSpawnDef['kind'];
          if (w.z3 > 0.55) {
            kind = rng() < 0.72 ? 'dead' : 'oakDark';
          } else if (w.z2 > 0.5) {
            kind = rng() < 0.45 ? 'oakDark' : rng() < 0.8 ? 'pineRound' : 'dead';
          } else {
            const r = rng();
            kind = r < 0.34 ? 'pineTall' : r < 0.64 ? 'pineRound' : r < 0.86 ? 'forest' : 'oak';
          }
          const cx = clamp(Math.floor(px), 0, WORLD_WIDTH - 1);
          const cz = clamp(Math.floor(pz), 0, WORLD_DEPTH - 1);
          this.solidGrid[cz * WORLD_WIDTH + cx] = 1;
          this.trees.push({
            x: px,
            y: this.getHeight(px, pz) - 0.08,
            z: pz,
            scale: 1.35 + rng() * 0.65,
            yaw: rng() * Math.PI * 2,
            kind,
          });
        } else if (density > -0.34 && rng() < 0.42) {
          const pKind: PropSpawnDef['kind'] =
            w.z2 > 0.4 && rng() < 0.42
              ? 'mushroom'
              : rng() < 0.5
                ? 'bush'
                : rng() < 0.8
                  ? 'rock'
                  : 'stump';
          this.props.push({
            x: px,
            y: this.getHeight(px, pz) - 0.05,
            z: pz,
            scale: pKind === 'mushroom' ? 1.55 : 1.0 + rng() * 0.4,
            yaw: rng() * Math.PI * 2,
            kind: pKind,
          });
        }
      }
    }
  }

  private buildEntities(): void {
    const rawPatrols: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Zone 1 (4)
      { id: 'pat_z1_boar_1', name: 'Blighted Boar', kind: 'boar', isBoss: false, homeX: 69, homeZ: 168, patrolRadius: 5.5, speed: 2.2 },
      { id: 'pat_z1_boar_2', name: 'Blighted Boar', kind: 'boar', isBoss: false, homeX: 102, homeZ: 162, patrolRadius: 6.0, speed: 2.2 },
      { id: 'pat_z1_hound_1', name: 'Spore-Hound', kind: 'hound', isBoss: false, homeX: 54, homeZ: 138, patrolRadius: 6.5, speed: 2.9 },
      { id: 'pat_z1_hound_2', name: 'Spore-Hound', kind: 'hound', isBoss: false, homeX: 108, homeZ: 130, patrolRadius: 6.5, speed: 2.9 },
      // Zone 2 (5)
      { id: 'pat_z2_puff_1', name: 'Puffcap Brute', kind: 'puffcap', isBoss: false, homeX: 66, homeZ: 108, patrolRadius: 5.0, speed: 1.9 },
      { id: 'pat_z2_puff_2', name: 'Puffcap Brute', kind: 'puffcap', isBoss: false, homeX: 98, homeZ: 74, patrolRadius: 5.0, speed: 1.9 },
      { id: 'pat_z2_stalk_1', name: 'Tendril Stalker', kind: 'stalker', isBoss: false, homeX: 50, homeZ: 96, patrolRadius: 5.5, speed: 2.4 },
      { id: 'pat_z2_stalk_2', name: 'Tendril Stalker', kind: 'stalker', isBoss: false, homeX: 112, homeZ: 98, patrolRadius: 5.5, speed: 2.4 },
      { id: 'pat_z2_leech_1', name: 'Mire Leech', kind: 'leech', isBoss: false, homeX: 74, homeZ: 72, patrolRadius: 6.0, speed: 2.6 },
      // Zone 3 (4)
      { id: 'pat_z3_pike_1', name: 'Hollow Pikeman', kind: 'pikeman', isBoss: false, homeX: 62, homeZ: 46, patrolRadius: 5.5, speed: 2.1 },
      { id: 'pat_z3_pike_2', name: 'Hollow Pikeman', kind: 'pikeman', isBoss: false, homeX: 98, homeZ: 42, patrolRadius: 5.5, speed: 2.1 },
      { id: 'pat_z3_ash_1', name: 'Ash-Engine Hound', kind: 'ash_hound', isBoss: false, homeX: 58, homeZ: 32, patrolRadius: 6.5, speed: 3.1 },
      { id: 'pat_z3_ash_2', name: 'Ash-Engine Hound', kind: 'ash_hound', isBoss: false, homeX: 102, homeZ: 30, patrolRadius: 6.5, speed: 3.1 },
      // Boss
      { id: 'boss_colossus', name: 'The Leaking Colossus', kind: 'boss', isBoss: true, homeX: BOSS_CRATER_POS.x, homeZ: BOSS_CRATER_POS.z, patrolRadius: 2.2, speed: 1.4 },
    ];

    for (const d of rawPatrols) {
      let hx = d.homeX;
      let hz = d.homeZ;
      if (this.isSolidAt(hx, hz, 0.7)) {
        outer: for (let r = 1; r <= 4; r++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              if (!this.isSolidAt(d.homeX + dx, d.homeZ + dz, 0.7)) {
                hx = d.homeX + dx;
                hz = d.homeZ + dz;
                break outer;
              }
            }
          }
        }
      }
      this.patrols.push({ ...d, homeX: hx, homeZ: hz, zone: zoneForWorldZ(hz) });
    }

    // Peaceful Zone 1 Wildlife (Stag & Fox)
    this.wildlife.push(
      { id: 'wild_stag_1', kind: 'stag', homeX: 54, homeZ: 168, patrolRadius: 5.5, speed: 2.0 },
      { id: 'wild_stag_2', kind: 'stag', homeX: 112, homeZ: 166, patrolRadius: 5.5, speed: 2.0 },
      { id: 'wild_fox_1', kind: 'fox', homeX: 60, homeZ: 140, patrolRadius: 4.5, speed: 2.4 },
      { id: 'wild_fox_2', kind: 'fox', homeX: 104, homeZ: 142, patrolRadius: 4.5, speed: 2.4 }
    );
  }

  public isNavigableCell(cx: number, cz: number, transport: TransportTier): boolean {
    if (cx < 0 || cx >= WORLD_WIDTH || cz < 0 || cz >= WORLD_DEPTH) return false;
    const idx = cz * WORLD_WIDTH + cx;
    if (this.solidGrid[idx] === 1) return false;
    if (transport !== 'backpack' && this.terrainGrid[idx] === 'roots') return false;
    return true;
  }

  public isSolidAt(x: number, z: number, radius = 0.65): boolean {
    const checkPt = (px: number, pz: number): boolean => {
      if (px < 6 || px >= WORLD_WIDTH - 6 || pz < 6 || pz >= WORLD_DEPTH - 6) return true;
      const cx = Math.floor(px);
      const cz = Math.floor(pz);
      if (cx < 0 || cx >= WORLD_WIDTH || cz < 0 || cz >= WORLD_DEPTH) return true;
      if (this.solidGrid[cz * WORLD_WIDTH + cx] === 1) return true;

      // Exact continuous perimeter walls (closed 4-sided Ashenford except North Gate)
      if (
        pz >= ASHENFORD_BOUNDS.minZ - 0.8 &&
        pz <= ASHENFORD_BOUNDS.maxZ + 0.8 &&
        (Math.abs(px - ASHENFORD_BOUNDS.minX) <= 0.75 || Math.abs(px - ASHENFORD_BOUNDS.maxX) <= 0.75)
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.maxZ) <= 0.75 &&
        px >= ASHENFORD_BOUNDS.minX - 0.8 &&
        px <= ASHENFORD_BOUNDS.maxX + 0.8
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.minZ) <= 0.75 &&
        px >= ASHENFORD_BOUNDS.minX - 0.8 &&
        px <= ASHENFORD_BOUNDS.maxX + 0.8 &&
        Math.abs(px - GATE_POS.x) > 2.4
      ) {
        return true;
      }
      if (this.riverInfoAt(px, pz).inRiver && !this.bridgeAt(px, pz)) return true;
      return false;
    };

    if (radius <= 0) return checkPt(x, z);
    return (
      checkPt(x, z) ||
      checkPt(x - radius, z) ||
      checkPt(x + radius, z) ||
      checkPt(x, z - radius) ||
      checkPt(x, z + radius)
    );
  }

  public hasLineOfSight(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    transport: TransportTier,
    clearance = 0.65
  ): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const steps = Math.ceil(dist / 0.6);
    const nx = -dz / dist;
    const nz = dx / dist;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      if (this.isSolidAt(px, pz, clearance)) return false;
      if (transport !== 'backpack') {
        if (this.terrainAt(px, pz) === 'roots') return false;
        if (this.terrainAt(px + nx * clearance, pz + nz * clearance) === 'roots') return false;
        if (this.terrainAt(px - nx * clearance, pz - nz * clearance) === 'roots') return false;
      }
    }
    return true;
  }

  public canRefillWaterskinAt(x: number, z: number): boolean {
    if (this.bridgeAt(x, z)) return true;
    return this.riverInfoAt(x, z).bankDist <= 2.5;
  }
}
