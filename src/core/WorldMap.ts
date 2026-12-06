import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';

export const WORLD_WIDTH = 260; // Playable x in [0, 260] meters
export const WORLD_DEPTH = 380; // Playable z in [0, 380] meters, North = -Z
export const SKIRT_SIZE = 80; // Endless Horizon Vista Skirt on all 4 sides
export const TERRAIN_WIDTH = WORLD_WIDTH + SKIRT_SIZE * 2; // 420m (-80..340)
export const TERRAIN_DEPTH = WORLD_DEPTH + SKIRT_SIZE * 2; // 540m (-80..460)

export const NAV_CELL_SIZE = 2; // 2m resolution -> 130x190 = 24,700 cells
export const NAV_COLS = WORLD_WIDTH / NAV_CELL_SIZE; // 130
export const NAV_ROWS = WORLD_DEPTH / NAV_CELL_SIZE; // 190

export const WATER_LEVEL = -0.35;

export const ASHENFORD_BOUNDS = {
  minX: 102,
  maxX: 158,
  minZ: 322,
  maxZ: 364,
} as const;

export const GATE_POS = { x: 130, z: 322 } as const;
export const START_POS = { x: 130, z: 314 } as const;
export const WAYSTATION_1_POS = { x: 130, z: 236 } as const;
export const CHOKEPOINT_1_POS = { x: 130, z: 222 } as const;
export const WAYSTATION_2_POS = { x: 130, z: 132 } as const;
export const CHOKEPOINT_2_POS = { x: 130, z: 118 } as const;
export const BOSS_CRATER_POS = { x: 130, z: 32 } as const;
export const CHOKEPOINT_HALF_WIDTH = 5;

export const ZONE_1_MIN_Z = 222;
export const ZONE_2_MIN_Z = 118;

export type ZoneId = 1 | 2 | 3;

export interface GatekeeperFlags {
  z1: boolean;
  z2: boolean;
}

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
  displayLabel: string;
  zone: ZoneId;
  tier: 1 | 2 | 3;
  isGatekeeper?: 'z1' | 'z2';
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
  public readonly solidGrid = new Uint8Array(NAV_COLS * NAV_ROWS);
  public readonly terrainGrid: TerrainType[] = new Array(NAV_COLS * NAV_ROWS);
  public readonly bridges: RiverBridgeDef[] = [];
  public readonly pois: PoiDef[] = [];
  public readonly trees: TreeSpawnDef[] = [];
  public readonly vistaTrees: TreeSpawnDef[] = [];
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
    if (z >= ASHENFORD_BOUNDS.minZ - 4) return 130;
    const anchorPull =
      Math.exp(-Math.pow((z - START_POS.z) / 10, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_1_POS.z) / 11, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_1_POS.z) / 9, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_2_POS.z) / 11, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_2_POS.z) / 9, 2)) +
      Math.exp(-Math.pow((z - BOSS_CRATER_POS.z) / 12, 2));
    const pull = clamp(1 - anchorPull * 0.94, 0.04, 1);
    const wave =
      Math.sin((322 - z) * 0.036) * 22 +
      Math.sin((322 - z) * 0.078 + 1.1) * 9 +
      this.noiseH(0.5, z * 0.018) * 9;
    return clamp(130 + wave * pull, 58, 202);
  }

  public river1CenterZ(x: number): number {
    return 272 + Math.sin(x * 0.038) * 5.2 + this.noiseB(x * 0.02, 1.4) * 3.0;
  }

  public river2CenterZ(x: number): number {
    return 170 + Math.cos(x * 0.035 + 0.7) * 5.6 + this.noiseB(x * 0.018, 6.2) * 3.2;
  }

  public ridge1CenterZ(x: number): number {
    return ZONE_1_MIN_Z + Math.sin(x * 0.045) * 2.2;
  }

  public ridge2CenterZ(x: number): number {
    return ZONE_2_MIN_Z + Math.cos(x * 0.042 + 0.5) * 2.2;
  }

  public isChokepointRidgeAt(x: number, z: number): boolean {
    if (Math.abs(x - CHOKEPOINT_1_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge1CenterZ(x)) <= 3.2) {
      return true;
    }
    if (Math.abs(x - CHOKEPOINT_2_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge2CenterZ(x)) <= 3.2) {
      return true;
    }
    return false;
  }

  public riverInfoAt(x: number, z: number): { inRiver: boolean; bankDist: number; depthFactor: number } {
    const r1Z = this.river1CenterZ(x);
    const d1 = Math.abs(z - r1Z);
    const half1 = 3.5;
    if (d1 < half1) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d1 / half1, 0, 1) };
    }

    const r2Z = this.river2CenterZ(x);
    const d2 = Math.abs(z - r2Z);
    const half2 = 3.7;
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
    if (x < 4 || x > WORLD_WIDTH - 4 || z < 4 || z > WORLD_DEPTH - 4) return 0;
    let blend = 0;
    if (z >= BOSS_CRATER_POS.z - 3 && z <= 354) {
      const dMain = Math.abs(x - this.roadCenterX(z));
      blend = Math.max(blend, 1 - smoothstep(2.1, 4.4, dMain));
    }

    for (const poi of this.pois) {
      const joinX = this.roadCenterX(poi.spurJoinZ);
      const dSq = distToSegmentSq(x, z, joinX, poi.spurJoinZ, poi.x, poi.z);
      const d = Math.sqrt(dSq);
      blend = Math.max(blend, (1 - smoothstep(1.4, 3.0, d)) * 0.92);
    }

    for (const b of this.bridges) {
      const dB = Math.hypot(x - b.x, (z - b.z) * 0.45);
      blend = Math.max(blend, (1 - smoothstep(2.2, 4.8, dB)) * 0.85);
    }
    return blend;
  }

  public getBiomeWeights(x: number, z: number): BiomeWeights {
    const warp = this.noiseB(x * 0.018, z * 0.018) * 10.0;
    const wz = z + warp;

    const toZ2 = smoothstep(ZONE_1_MIN_Z + 10, ZONE_1_MIN_Z - 10, wz);
    const toZ3 = smoothstep(ZONE_2_MIN_Z + 10, ZONE_2_MIN_Z - 10, wz);

    const z1 = clamp(1 - toZ2, 0, 1);
    const z3 = clamp(toZ3, 0, 1);
    const z2 = clamp(1 - z1 - z3, 0, 1);

    const road = this.getRoadBlend(x, z);
    const insideFort =
      x >= ASHENFORD_BOUNDS.minX - 4 &&
      x <= ASHENFORD_BOUNDS.maxX + 4 &&
      z >= ASHENFORD_BOUNDS.minZ - 4 &&
      z <= ASHENFORD_BOUNDS.maxZ + 4;
    const landmarkMask = Math.max(
      insideFort ? 1 : 0,
      1 - smoothstep(6, 12, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(6, 12, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(8, 16, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z))
    );

    const rawMud = smoothstep(0.35, 0.62, this.noiseH(x * 0.036 + 14, z * 0.036) + z2 * 0.14);
    const rawSpore = z < 260 ? smoothstep(0.38, 0.64, this.noiseC(x * 0.04 + 31, z * 0.04) + z2 * 0.16) : 0;

    return {
      z1,
      z2,
      z3,
      mud: rawMud * (1 - road * 0.92) * (1 - landmarkMask),
      spore: rawSpore * (1 - road * 0.85) * (1 - landmarkMask),
    };
  }

  /**
   * Seamless 420x540 terrain heightfield: Ashenford plateau (0.6m), contoured valley hills,
   * steep canyon dividers at z≈222 & z≈118, depressed riverbeds, and 80m Endless Vista Skirt.
   */
  public getHeight(x: number, z: number): number {
    const rInfo = this.riverInfoAt(x, z);
    const r1Z = this.river1CenterZ(x);
    const r2Z = this.river2CenterZ(x);
    const bankDist = Math.min(Math.abs(z - r1Z) - 3.5, Math.abs(z - r2Z) - 3.7);

    if (rInfo.inRiver) {
      return WATER_LEVEL - 0.18 - rInfo.depthFactor * 1.15;
    }

    // Playable plateau & hills
    const fxDist = Math.max(ASHENFORD_BOUNDS.minX - x, x - ASHENFORD_BOUNDS.maxX, 0);
    const fzDist = Math.max(ASHENFORD_BOUNDS.minZ - z, z - ASHENFORD_BOUNDS.maxZ, 0);
    const fortDist = Math.hypot(fxDist, fzDist);
    const fortMask = 1 - smoothstep(0.5, 9.0, fortDist);

    const valleyWall = Math.pow(clamp(Math.abs(x - 130) / 118, 0, 1), 1.65) * 4.0;
    const ridgeNoise =
      this.noiseH(x * 0.017, z * 0.017) * 1.35 +
      this.noiseC(x * 0.042 + 8, z * 0.042) * 0.4;
    let hill = 0.55 + valleyWall + Math.max(-0.2, ridgeNoise);

    // Canyon ridges separating Zone 1/2 (z≈222) and Zone 2/3 (z≈118) outside central 10m pass
    const passDist1 = Math.abs(x - CHOKEPOINT_1_POS.x);
    const passOpen1 = smoothstep(CHOKEPOINT_HALF_WIDTH - 1, CHOKEPOINT_HALF_WIDTH + 3.5, passDist1);
    const rd1 = Math.abs(z - this.ridge1CenterZ(x));
    const ridgeLift1 = (1 - smoothstep(2.2, 6.8, rd1)) * passOpen1 * (5.2 + this.noiseC(x * 0.09, 1.1) * 1.3);

    const passDist2 = Math.abs(x - CHOKEPOINT_2_POS.x);
    const passOpen2 = smoothstep(CHOKEPOINT_HALF_WIDTH - 1, CHOKEPOINT_HALF_WIDTH + 3.5, passDist2);
    const rd2 = Math.abs(z - this.ridge2CenterZ(x));
    const ridgeLift2 = (1 - smoothstep(2.2, 6.8, rd2)) * passOpen2 * (5.4 + this.noiseC(x * 0.09, 4.7) * 1.4);

    hill += ridgeLift1 + ridgeLift2;

    // 80m Endless Horizon Vista Skirt exterior hills & cliffs (y: 3..11m)
    const outX = Math.max(0, -x, x - WORLD_WIDTH);
    const outZ = Math.max(0, -z, z - WORLD_DEPTH);
    const outDist = Math.hypot(outX, outZ);
    if (outDist > 0) {
      const ramp = smoothstep(0, 58, outDist);
      const mountain = 3.2 + Math.max(0, this.noiseH(x * 0.025, z * 0.025) * 4.5 + 3.2);
      hill = hill * (1 - ramp) + mountain * ramp;
    }

    const roadMask = this.getRoadBlend(x, z);
    const clearingMask = Math.max(
      roadMask * 0.85,
      1 - smoothstep(5, 11, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(5, 11, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(4, 9, Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z)),
      1 - smoothstep(4, 9, Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z)),
      1 - smoothstep(7, 15, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => (1 - smoothstep(3.5, 8, Math.hypot(x - p.x, z - p.z))) * 0.88)
    );
    hill = hill * (1 - clearingMask * 0.72) + 0.42 * (clearingMask * 0.72);
    hill -= roadMask * 0.14;

    if (bankDist < 5.0) {
      const shoreT = smoothstep(0, 5.0, bankDist);
      hill = (WATER_LEVEL + 0.25) * (1 - shoreT) + hill * shoreT;
    }

    return 0.6 * fortMask + hill * (1 - fortMask);
  }

  public getWalkHeight(x: number, z: number): number {
    const b = this.bridgeAt(x, z);
    if (b) {
      const t = clamp(1 - Math.abs(z - b.z) / b.halfLength, 0, 1);
      return 0.28 + Math.sin(t * Math.PI * 0.5) * 0.58;
    }
    return this.getHeight(x, z);
  }

  private buildPois(): void {
    this.pois.push(
      {
        id: 'poi_watchtower',
        name: 'Ruined Watchtower',
        loreText: 'Logbook fragment: Signal fires along the western ridge failed eighteen winters ago.',
        x: 62,
        z: 294,
        spurJoinZ: 296,
        zone: 1,
        discovered: false,
        kind: 'watchtower',
      },
      {
        id: 'poi_convoy',
        name: 'Overgrown Supply Convoy',
        loreText: 'Shattered royal wagons—their alchemical salt crates burst long before the moss took hold.',
        x: 198,
        z: 254,
        spurJoinZ: 254,
        zone: 1,
        discovered: false,
        kind: 'convoy',
      },
      {
        id: 'poi_outpost',
        name: 'Sunken Alchemy Outpost',
        loreText: 'Cracked alembic vats still hum with violet residue seeping north into the mire.',
        x: 66,
        z: 152,
        spurJoinZ: 150,
        zone: 2,
        discovered: false,
        kind: 'outpost',
      },
      {
        id: 'poi_battery',
        name: 'Shattered Siege Battery',
        loreText: 'Twin siege-boiler hulls split open toward the Ash Scar—their core marched into the crater.',
        x: 192,
        z: 62,
        spurJoinZ: 64,
        zone: 3,
        discovered: false,
        kind: 'battery',
      }
    );
  }

  private buildBridges(): void {
    const r1X = [68, Math.round(this.roadCenterX(272)), 192];
    const r2X = [64, Math.round(this.roadCenterX(170)), 196];

    r1X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r1_b${idx}`,
        x: bx,
        z: this.river1CenterZ(bx),
        halfWidth: 2.8,
        halfLength: 5.8,
      });
    });
    r2X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r2_b${idx}`,
        x: bx,
        z: this.river2CenterZ(bx),
        halfWidth: 2.8,
        halfLength: 6.0,
      });
    });
  }

  private buildVillageColliders(): void {
    // 56m x 42m Ashenford [102..158, 322..364] leaving broad cobblestone wings & North Gate (130, 322) clear
    this.buildingColliders.push(
      { minX: 106, maxX: 118, minZ: 328, maxZ: 338 }, // NW Hall & Barracks
      { minX: 142, maxX: 154, minZ: 328, maxZ: 338 }, // NE Blacksmith Wing
      { minX: 106, maxX: 118, minZ: 348, maxZ: 358 }, // SW Apothecary Wing
      { minX: 142, maxX: 154, minZ: 348, maxZ: 358 }, // SE Stables & Livestock Pen
      { minX: 127.6, maxX: 132.4, minZ: 341.6, maxZ: 346.4 } // Central Well Monument
    );
  }

  private buildSalvageCaches(): void {
    const items: Array<[string, number, number, string]> = [
      ['sal_z1_a', 142, 304, 'Wrecked Supply Wagon'],
      ['sal_z1_b', 74, 290, 'Scout Drop Satchel'],
      ['sal_z1_c', 184, 246, 'Overturned Escort Chest'],
      ['sal_z2_a', 74, 200, 'Sunken Alchemy Crate'],
      ['sal_z2_b', 188, 196, 'Mire Outrider Pack'],
      ['sal_z2_c', 78, 146, 'Rusted War-Chest'],
      ['sal_z3_a', 82, 92, 'Ash-Scarred Lockbox'],
      ['sal_z3_b', 180, 56, 'Siege Caisson Salvage'],
    ];
    for (const [id, x, z, label] of items) {
      this.salvageCaches.push({ id, x, z, zone: zoneForWorldZ(z), looted: false, label });
    }
  }

  public terrainAt(x: number, z: number): TerrainType {
    if (x < 6 || x >= WORLD_WIDTH - 6 || z < 6 || z >= WORLD_DEPTH - 6) {
      return 'wall';
    }

    // Ashenford 4-sided Perimeter Walls + Open North Gate (127..133)
    const onNorthWall =
      Math.abs(z - ASHENFORD_BOUNDS.minZ) <= 1.2 &&
      x >= ASHENFORD_BOUNDS.minX - 1 &&
      x <= ASHENFORD_BOUNDS.maxX + 1;
    if (onNorthWall) {
      return Math.abs(x - GATE_POS.x) <= 3.0 ? 'gate' : 'wall';
    }
    const onSouthWall =
      Math.abs(z - ASHENFORD_BOUNDS.maxZ) <= 1.2 &&
      x >= ASHENFORD_BOUNDS.minX - 1 &&
      x <= ASHENFORD_BOUNDS.maxX + 1;
    const onSideWalls =
      z >= ASHENFORD_BOUNDS.minZ - 1 &&
      z <= ASHENFORD_BOUNDS.maxZ + 1 &&
      (Math.abs(x - ASHENFORD_BOUNDS.minX) <= 1.2 || Math.abs(x - ASHENFORD_BOUNDS.maxX) <= 1.2);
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

    if (this.isChokepointRidgeAt(x, z)) return 'wall';

    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 6.0) return 'waystation';
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 6.0) return 'waystation';
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) <= 8.5) return 'crater';

    for (const poi of this.pois) {
      if (Math.hypot(x - poi.x, z - poi.z) <= 4.5) return 'poi';
    }

    if (this.bridgeAt(x, z)) return 'bridge';
    if (this.riverInfoAt(x, z).inRiver) return 'river';

    for (const s of this.salvageCaches) {
      if (!s.looted && Math.hypot(x - s.x, z - s.z) <= 2.6) return 'salvage';
    }

    if (this.getRoadBlend(x, z) >= 0.45) return 'road';

    const w = this.getBiomeWeights(x, z);
    if (w.mud >= 0.42) return 'mud';
    if (w.spore >= 0.42) return 'spore';

    const rootsNoise = this.noiseC(x * 0.075, z * 0.075);
    if (z < 300 && rootsNoise > 0.65 && this.getRoadBlend(x, z) < 0.25) {
      return 'roots';
    }
    return 'forest';
  }

  private buildNavCells(): void {
    for (let cz = 0; cz < NAV_ROWS; cz++) {
      for (let cx = 0; cx < NAV_COLS; cx++) {
        const wx = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        const wz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        const idx = cz * NAV_COLS + cx;
        const t = this.terrainAt(wx, wz);
        this.terrainGrid[idx] = t;
        this.solidGrid[idx] = t === 'wall' || t === 'river' ? 1 : 0;
      }
    }

    for (const c of this.buildingColliders) {
      const x0 = clamp(Math.floor(c.minX / NAV_CELL_SIZE), 0, NAV_COLS - 1);
      const x1 = clamp(Math.floor(c.maxX / NAV_CELL_SIZE), 0, NAV_COLS - 1);
      const z0 = clamp(Math.floor(c.minZ / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
      const z1 = clamp(Math.floor(c.maxZ / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          this.solidGrid[cz * NAV_COLS + cx] = 1;
        }
      }
    }
  }

  private isNearClearingOrRoad(x: number, z: number): boolean {
    if (this.getRoadBlend(x, z) > 0.14) return true;
    if (
      x >= ASHENFORD_BOUNDS.minX - 5 &&
      x <= ASHENFORD_BOUNDS.maxX + 5 &&
      z >= ASHENFORD_BOUNDS.minZ - 6 &&
      z <= ASHENFORD_BOUNDS.maxZ + 5
    ) {
      return true;
    }
    if (this.riverInfoAt(x, z).bankDist < 2.6 || this.bridgeAt(x, z)) return true;
    if (Math.abs(z - this.ridge1CenterZ(x)) < 5.5 || Math.abs(z - this.ridge2CenterZ(x)) < 5.5) return true;
    if (Math.hypot(x - START_POS.x, z - START_POS.z) < 7) return true;
    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < 10) return true;
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < 10) return true;
    if (Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) < 9) return true;
    if (Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) < 9) return true;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) < 14) return true;
    for (const p of this.pois) {
      if (Math.hypot(x - p.x, z - p.z) < 8.5) return true;
    }
    for (const s of this.salvageCaches) {
      if (Math.hypot(x - s.x, z - s.z) < 4.5) return true;
    }
    return false;
  }

  private buildTreesAndProps(): void {
    const rng = createMulberry32(99042);

    // 1. Exterior 80m Endless Horizon Vista Skirt trees (castShadow = false, receiveShadow = false)
    for (let z = -66; z <= WORLD_DEPTH + 66; z += 11.0) {
      for (let x = -66; x <= WORLD_WIDTH + 66; x += 11.0) {
        const insidePlayable = x >= 4 && x <= WORLD_WIDTH - 4 && z >= 4 && z <= WORLD_DEPTH - 4;
        if (insidePlayable) continue;
        const px = x + (rng() - 0.5) * 4.5;
        const pz = z + (rng() - 0.5) * 4.5;
        if (this.riverInfoAt(px, pz).inRiver) continue;
        const zId = zoneForWorldZ(clamp(pz, 0, WORLD_DEPTH));
        const kind: TreeSpawnDef['kind'] =
          zId === 3 ? (rng() < 0.65 ? 'dead' : 'oakDark') : 'pineTall';
        this.vistaTrees.push({
          x: px,
          y: this.getHeight(px, pz) - 0.1,
          z: pz,
          scale: 1.7 + rng() * 0.7,
          yaw: rng() * Math.PI * 2,
          kind,
        });
      }
    }

    // 2. Dense playable forest perimeter + interior clustered groves
    for (let z = 6; z < WORLD_DEPTH - 6; z += 5.4) {
      for (let x = 6; x < WORLD_WIDTH - 6; x += 5.4) {
        const px = x + (rng() - 0.5) * 2.5;
        const pz = z + (rng() - 0.5) * 2.5;
        const isBorder = px < 12 || px > WORLD_WIDTH - 12 || pz < 12 || pz > WORLD_DEPTH - 10;

        if (!isBorder && this.isNearClearingOrRoad(px, pz)) continue;
        if (this.riverInfoAt(px, pz).inRiver) continue;

        const w = this.getBiomeWeights(px, pz);
        if (!isBorder && w.mud > 0.36) continue;

        const density = this.noiseC(px * 0.042 + 5, pz * 0.042 - 4);
        if (isBorder || density > -0.02) {
          let kind: TreeSpawnDef['kind'];
          if (w.z3 > 0.55) {
            kind = rng() < 0.72 ? 'dead' : 'oakDark';
          } else if (w.z2 > 0.5) {
            kind = rng() < 0.45 ? 'oakDark' : rng() < 0.8 ? 'pineRound' : 'dead';
          } else {
            const r = rng();
            kind = r < 0.34 ? 'pineTall' : r < 0.64 ? 'pineRound' : r < 0.86 ? 'forest' : 'oak';
          }
          const cx = clamp(Math.floor(px / NAV_CELL_SIZE), 0, NAV_COLS - 1);
          const cz = clamp(Math.floor(pz / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
          this.solidGrid[cz * NAV_COLS + cx] = 1;
          this.trees.push({
            x: px,
            y: this.getHeight(px, pz) - 0.08,
            z: pz,
            scale: 1.45 + rng() * 0.65,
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
            scale: pKind === 'mushroom' ? 1.65 : 1.05 + rng() * 0.4,
            yaw: rng() * Math.PI * 2,
            kind: pKind,
          });
        }
      }
    }
  }

  private buildEntities(): void {
    const raw: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Zone 1: 9 Tier 1 Packs (including 2 POI elites)
      { id: 'pat_z1_1', name: 'Blighted Boar Pack', displayLabel: 'Blighted Boar Pack · Tier 1', tier: 1, kind: 'boar', isBoss: false, homeX: 112, homeZ: 300, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z1_2', name: 'Blighted Boar Pack', displayLabel: 'Blighted Boar Pack · Tier 1', tier: 1, kind: 'boar', isBoss: false, homeX: 158, homeZ: 294, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z1_3', name: 'Spore-Hound Pack', displayLabel: 'Spore-Hound Pack · Tier 1', tier: 1, kind: 'hound', isBoss: false, homeX: 90, homeZ: 282, patrolRadius: 7, speed: 2.9 },
      { id: 'pat_z1_4', name: 'Spore-Hound Pack', displayLabel: 'Spore-Hound Pack · Tier 1', tier: 1, kind: 'hound', isBoss: false, homeX: 172, homeZ: 260, patrolRadius: 7, speed: 2.9 },
      { id: 'pat_z1_5', name: 'Blighted Boar Pack', displayLabel: 'Blighted Boar Pack · Tier 1', tier: 1, kind: 'boar', isBoss: false, homeX: 100, homeZ: 248, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z1_6', name: 'Spore-Hound Pack', displayLabel: 'Spore-Hound Pack · Tier 1', tier: 1, kind: 'hound', isBoss: false, homeX: 162, homeZ: 240, patrolRadius: 6.5, speed: 2.9 },
      { id: 'pat_z1_7', name: 'Feral Timber-Boar', displayLabel: 'Feral Timber-Boar · Tier 1', tier: 1, kind: 'boar', isBoss: false, homeX: 120, homeZ: 256, patrolRadius: 5.5, speed: 2.2 },
      { id: 'poi_z1_guard_a', name: 'Watchtower Mauler', displayLabel: 'Watchtower Mauler · Elite Tier 1', tier: 1, kind: 'boar', isBoss: false, homeX: 66, homeZ: 292, patrolRadius: 4.5, speed: 2.3 },
      { id: 'poi_z1_guard_b', name: 'Convoy Pack-Stalker', displayLabel: 'Convoy Pack-Stalker · Elite Tier 1', tier: 1, kind: 'hound', isBoss: false, homeX: 194, homeZ: 254, patrolRadius: 4.5, speed: 3.0 },

      // Chokepoint 1 Gatekeeper (z ≈ 222)
      { id: 'gk_z1_matriarch', name: 'The Mire-Tusk Matriarch', displayLabel: 'The Mire-Tusk Matriarch · Z1 Gatekeeper', tier: 1, isGatekeeper: 'z1', kind: 'boar', isBoss: true, homeX: 130, homeZ: 225, patrolRadius: 1.5, speed: 1.4 },

      // Zone 2: 8 Tier 2 Packs (including POI elite)
      { id: 'pat_z2_1', name: 'Puffcap Brute Pack', displayLabel: 'Puffcap Brute Pack · Tier 2', tier: 2, kind: 'puffcap', isBoss: false, homeX: 106, homeZ: 204, patrolRadius: 6, speed: 2.0 },
      { id: 'pat_z2_2', name: 'Tendril Stalker Pack', displayLabel: 'Tendril Stalker Pack · Tier 2', tier: 2, kind: 'stalker', isBoss: false, homeX: 158, homeZ: 198, patrolRadius: 6, speed: 2.5 },
      { id: 'pat_z2_3', name: 'Mire Leech Swarm', displayLabel: 'Mire Leech Swarm · Tier 2', tier: 2, kind: 'leech', isBoss: false, homeX: 84, homeZ: 184, patrolRadius: 6.5, speed: 2.7 },
      { id: 'pat_z2_4', name: 'Tendril Stalker Pack', displayLabel: 'Tendril Stalker Pack · Tier 2', tier: 2, kind: 'stalker', isBoss: false, homeX: 178, homeZ: 182, patrolRadius: 6, speed: 2.5 },
      { id: 'pat_z2_5', name: 'Puffcap Brute Pack', displayLabel: 'Puffcap Brute Pack · Tier 2', tier: 2, kind: 'puffcap', isBoss: false, homeX: 104, homeZ: 156, patrolRadius: 5.5, speed: 2.0 },
      { id: 'pat_z2_6', name: 'Mire Leech Swarm', displayLabel: 'Mire Leech Swarm · Tier 2', tier: 2, kind: 'leech', isBoss: false, homeX: 160, homeZ: 148, patrolRadius: 6, speed: 2.7 },
      { id: 'pat_z2_7', name: 'Blighted Bog-Hound', displayLabel: 'Blighted Bog-Hound · Tier 2', tier: 2, kind: 'hound', isBoss: false, homeX: 118, homeZ: 140, patrolRadius: 6, speed: 3.0 },
      { id: 'poi_z2_guard', name: 'Outpost Alchem-Guard', displayLabel: 'Outpost Alchem-Guard · Elite Tier 2', tier: 2, kind: 'puffcap', isBoss: false, homeX: 70, homeZ: 152, patrolRadius: 4.5, speed: 2.1 },

      // Chokepoint 2 Gatekeeper (z ≈ 118)
      { id: 'gk_z2_warden', name: 'The Cinder-Bound Warden', displayLabel: 'The Cinder-Bound Warden · Z2 Gatekeeper', tier: 2, isGatekeeper: 'z2', kind: 'pikeman', isBoss: true, homeX: 130, homeZ: 121, patrolRadius: 1.5, speed: 1.5 },

      // Zone 3: 8 Tier 3 Packs (including POI elite) + Boss
      { id: 'pat_z3_1', name: 'Hollow Pikeman Squad', displayLabel: 'Hollow Pikeman Squad · Tier 3', tier: 3, kind: 'pikeman', isBoss: false, homeX: 108, homeZ: 100, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z3_2', name: 'Ash-Engine Hound Pack', displayLabel: 'Ash-Engine Hound Pack · Tier 3', tier: 3, kind: 'ash_hound', isBoss: false, homeX: 158, homeZ: 96, patrolRadius: 6.5, speed: 3.1 },
      { id: 'pat_z3_3', name: 'Hollow Pikeman Squad', displayLabel: 'Hollow Pikeman Squad · Tier 3', tier: 3, kind: 'pikeman', isBoss: false, homeX: 86, homeZ: 82, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z3_4', name: 'Ash-Engine Hound Pack', displayLabel: 'Ash-Engine Hound Pack · Tier 3', tier: 3, kind: 'ash_hound', isBoss: false, homeX: 172, homeZ: 78, patrolRadius: 6.5, speed: 3.1 },
      { id: 'pat_z3_5', name: 'Hollow Pikeman Squad', displayLabel: 'Hollow Pikeman Squad · Tier 3', tier: 3, kind: 'pikeman', isBoss: false, homeX: 102, homeZ: 60, patrolRadius: 6, speed: 2.2 },
      { id: 'pat_z3_6', name: 'Ash-Engine Hound Pack', displayLabel: 'Ash-Engine Hound Pack · Tier 3', tier: 3, kind: 'ash_hound', isBoss: false, homeX: 158, homeZ: 54, patrolRadius: 6.5, speed: 3.1 },
      { id: 'pat_z3_7', name: 'Crater Vanguard Guard', displayLabel: 'Crater Vanguard Guard · Tier 3', tier: 3, kind: 'pikeman', isBoss: false, homeX: 112, homeZ: 44, patrolRadius: 5.5, speed: 2.2 },
      { id: 'poi_z3_guard', name: 'Siege-Battery Sentinel', displayLabel: 'Siege-Battery Sentinel · Elite Tier 3', tier: 3, kind: 'pikeman', isBoss: false, homeX: 188, homeZ: 62, patrolRadius: 4.5, speed: 2.3 },
      { id: 'boss_colossus', name: 'The Leaking Colossus', displayLabel: 'The Leaking Colossus · Final Boss', tier: 3, kind: 'boss', isBoss: true, homeX: BOSS_CRATER_POS.x, homeZ: BOSS_CRATER_POS.z, patrolRadius: 2.5, speed: 1.4 },
    ];

    for (const d of raw) {
      let hx = d.homeX;
      let hz = d.homeZ;
      if (!d.isGatekeeper && this.isSolidAt(hx, hz, 0.7)) {
        outer: for (let r = 1; r <= 4; r++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              if (!this.isSolidAt(d.homeX + dx * 2, d.homeZ + dz * 2, 0.7)) {
                hx = d.homeX + dx * 2;
                hz = d.homeZ + dz * 2;
                break outer;
              }
            }
          }
        }
      }
      this.patrols.push({ ...d, homeX: hx, homeZ: hz, zone: zoneForWorldZ(hz) });
    }

    // 7 Peaceful Z1 Wildlife
    this.wildlife.push(
      { id: 'wild_stag_1', kind: 'stag', homeX: 82, homeZ: 304, patrolRadius: 6, speed: 2.0 },
      { id: 'wild_stag_2', kind: 'stag', homeX: 174, homeZ: 298, patrolRadius: 6, speed: 2.0 },
      { id: 'wild_stag_3', kind: 'stag', homeX: 76, homeZ: 254, patrolRadius: 5.5, speed: 2.0 },
      { id: 'wild_fox_1', kind: 'fox', homeX: 94, homeZ: 288, patrolRadius: 5, speed: 2.4 },
      { id: 'wild_fox_2', kind: 'fox', homeX: 162, homeZ: 278, patrolRadius: 5, speed: 2.4 },
      { id: 'wild_fox_3', kind: 'fox', homeX: 180, homeZ: 238, patrolRadius: 5, speed: 2.4 },
      { id: 'wild_fox_4', kind: 'fox', homeX: 88, homeZ: 238, patrolRadius: 5, speed: 2.4 }
    );
  }

  public isBarricadeBlocking(x: number, z: number, gatekeepers: GatekeeperFlags): boolean {
    if (!gatekeepers.z1 && Math.abs(x - CHOKEPOINT_1_POS.x) <= CHOKEPOINT_HALF_WIDTH + 1 && Math.abs(z - CHOKEPOINT_1_POS.z) <= 2.2) {
      return true;
    }
    if (!gatekeepers.z2 && Math.abs(x - CHOKEPOINT_2_POS.x) <= CHOKEPOINT_HALF_WIDTH + 1 && Math.abs(z - CHOKEPOINT_2_POS.z) <= 2.2) {
      return true;
    }
    return false;
  }

  public isNavigableCell(
    cx: number,
    cz: number,
    transport: TransportTier,
    gatekeepers: GatekeeperFlags = { z1: false, z2: false }
  ): boolean {
    if (cx < 0 || cx >= NAV_COLS || cz < 0 || cz >= NAV_ROWS) return false;
    const idx = cz * NAV_COLS + cx;
    if (this.solidGrid[idx] === 1) return false;
    if (transport !== 'backpack' && this.terrainGrid[idx] === 'roots') return false;
    const wx = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
    const wz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
    if (this.isBarricadeBlocking(wx, wz, gatekeepers)) return false;
    return true;
  }

  public isSolidAt(
    x: number,
    z: number,
    radius = 0.65,
    gatekeepers: GatekeeperFlags = { z1: false, z2: false }
  ): boolean {
    const checkPt = (px: number, pz: number): boolean => {
      if (px < 6 || px >= WORLD_WIDTH - 6 || pz < 6 || pz >= WORLD_DEPTH - 6) return true;
      const cx = Math.floor(px / NAV_CELL_SIZE);
      const cz = Math.floor(pz / NAV_CELL_SIZE);
      if (cx < 0 || cx >= NAV_COLS || cz < 0 || cz >= NAV_ROWS) return true;
      if (this.solidGrid[cz * NAV_COLS + cx] === 1) return true;

      if (this.isChokepointRidgeAt(px, pz)) return true;
      if (this.isBarricadeBlocking(px, pz, gatekeepers)) return true;

      if (
        pz >= ASHENFORD_BOUNDS.minZ - 0.8 &&
        pz <= ASHENFORD_BOUNDS.maxZ + 0.8 &&
        (Math.abs(px - ASHENFORD_BOUNDS.minX) <= 0.8 || Math.abs(px - ASHENFORD_BOUNDS.maxX) <= 0.8)
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.maxZ) <= 0.8 &&
        px >= ASHENFORD_BOUNDS.minX - 0.8 &&
        px <= ASHENFORD_BOUNDS.maxX + 0.8
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.minZ) <= 0.8 &&
        px >= ASHENFORD_BOUNDS.minX - 0.8 &&
        px <= ASHENFORD_BOUNDS.maxX + 0.8 &&
        Math.abs(px - GATE_POS.x) > 2.8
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
    clearance = 0.65,
    gatekeepers: GatekeeperFlags = { z1: false, z2: false }
  ): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const steps = Math.ceil(dist / 0.8);
    const nx = -dz / dist;
    const nz = dx / dist;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      if (this.isSolidAt(px, pz, clearance, gatekeepers)) return false;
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
