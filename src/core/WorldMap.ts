import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';

export const WORLD_WIDTH = 420; // Playable x in [0, 420] meters
export const WORLD_DEPTH = 640; // Playable z in [0, 640] meters, North = -Z
export const SKIRT_SIZE = 80; // Endless Horizon Vista Skirt on all 4 sides
export const TERRAIN_WIDTH = WORLD_WIDTH + SKIRT_SIZE * 2; // 580m (-80..500)
export const TERRAIN_DEPTH = WORLD_DEPTH + SKIRT_SIZE * 2; // 800m (-80..720)

export const NAV_CELL_SIZE = 4; // 4m resolution -> 105x160 = 16,800 cells
export const NAV_COLS = WORLD_WIDTH / NAV_CELL_SIZE; // 105
export const NAV_ROWS = WORLD_DEPTH / NAV_CELL_SIZE; // 160

export const WATER_LEVEL = -0.35;
export const ASHENFORD_PLATEAU_Y = 0.8;

export const ASHENFORD_BOUNDS = {
  minX: 170,
  maxX: 250,
  minZ: 548,
  maxZ: 608,
} as const;

export const GATE_POS = { x: 210, z: 548 } as const;
export const START_POS = { x: 210, z: 538 } as const;
export const WAYSTATION_1_POS = { x: 210, z: 392 } as const;
export const CHOKEPOINT_1_POS = { x: 210, z: 370 } as const;
export const WAYSTATION_2_POS = { x: 210, z: 212 } as const;
export const CHOKEPOINT_2_POS = { x: 210, z: 190 } as const;
export const BOSS_CRATER_POS = { x: 210, z: 48 } as const;
export const CHOKEPOINT_HALF_WIDTH = 6;

export const ZONE_1_MIN_Z = 370;
export const ZONE_2_MIN_Z = 190;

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
  zone: ZoneId;
  kind: 'pine1' | 'pine2' | 'common1' | 'twisted1' | 'dead1' | 'dead2';
}

export interface PropSpawnDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  zone: ZoneId;
  kind: 'bush' | 'rock1' | 'rock2' | 'rock3' | 'mushroom';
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

export type MonsterArchetype =
  | 'romero'
  | 'zombiegirl'
  | 'wolf'
  | 'drake'
  | 'parasite'
  | 'maynard'
  | 'brady'
  | 'skeletonzombie'
  | 'warzombie'
  | 'boss_maw'
  | 'boss_warrok'
  | 'boss_mutant';

export interface MonsterSpawnDef {
  id: string;
  name: string;
  displayLabel: string;
  zone: ZoneId;
  tier: 1 | 2 | 3;
  isGatekeeper?: 'z1' | 'z2';
  kind: MonsterArchetype;
  escortKind?: MonsterArchetype;
  isBoss: boolean;
  isNightStalker?: boolean;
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

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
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
  public readonly nightStalkers: MonsterSpawnDef[] = [];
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
    if (z >= ASHENFORD_BOUNDS.minZ - 6) return 210;
    const anchorPull =
      Math.exp(-Math.pow((z - START_POS.z) / 14, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_1_POS.z) / 14, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_1_POS.z) / 12, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_2_POS.z) / 14, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_2_POS.z) / 12, 2)) +
      Math.exp(-Math.pow((z - BOSS_CRATER_POS.z) / 16, 2));
    const pull = clamp(1 - anchorPull * 0.94, 0.04, 1);
    const wave =
      Math.sin((548 - z) * 0.022) * 34 +
      Math.sin((548 - z) * 0.052 + 1.1) * 14 +
      this.noiseH(0.5, z * 0.012) * 14;
    return clamp(210 + wave * pull, 92, 328);
  }

  public river1CenterZ(x: number): number {
    return 460 + Math.sin(x * 0.024) * 6.5 + this.noiseB(x * 0.014, 1.4) * 3.8;
  }

  public river2CenterZ(x: number): number {
    return 280 + Math.cos(x * 0.022 + 0.7) * 7.0 + this.noiseB(x * 0.012, 6.2) * 4.0;
  }

  public ridge1CenterZ(x: number): number {
    return ZONE_1_MIN_Z + Math.sin(x * 0.03) * 3.0;
  }

  public ridge2CenterZ(x: number): number {
    return ZONE_2_MIN_Z + Math.cos(x * 0.028 + 0.5) * 3.0;
  }

  public isChokepointRidgeAt(x: number, z: number): boolean {
    if (Math.abs(x - CHOKEPOINT_1_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge1CenterZ(x)) <= 4.2) {
      return true;
    }
    if (Math.abs(x - CHOKEPOINT_2_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge2CenterZ(x)) <= 4.2) {
      return true;
    }
    return false;
  }

  public riverInfoAt(x: number, z: number): { inRiver: boolean; bankDist: number; depthFactor: number } {
    const r1Z = this.river1CenterZ(x);
    const d1 = Math.abs(z - r1Z);
    const half1 = 4.6;
    if (d1 < half1) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d1 / half1, 0, 1) };
    }

    const r2Z = this.river2CenterZ(x);
    const d2 = Math.abs(z - r2Z);
    const half2 = 4.8;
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
    if (x < 6 || x > WORLD_WIDTH - 6 || z < 6 || z > WORLD_DEPTH - 6) return 0;
    let blend = 0;
    if (z >= BOSS_CRATER_POS.z - 4 && z <= 594) {
      const dMain = Math.abs(x - this.roadCenterX(z));
      blend = Math.max(blend, 1 - smoothstep(2.6, 5.6, dMain));
    }

    for (const poi of this.pois) {
      const joinX = this.roadCenterX(poi.spurJoinZ);
      const dSq = distToSegmentSq(x, z, joinX, poi.spurJoinZ, poi.x, poi.z);
      const d = Math.sqrt(dSq);
      blend = Math.max(blend, (1 - smoothstep(1.8, 3.8, d)) * 0.92);
    }

    for (const b of this.bridges) {
      const dB = Math.hypot(x - b.x, (z - b.z) * 0.45);
      blend = Math.max(blend, (1 - smoothstep(3.0, 6.2, dB)) * 0.85);
    }
    return blend;
  }

  public getBiomeWeights(x: number, z: number): BiomeWeights {
    const warp = this.noiseB(x * 0.012, z * 0.012) * 14.0;
    const wz = z + warp;

    // 24m smooth transition bands around Z1->Z2 (370) and Z2->Z3 (190)
    const toZ2 = smoothstep(ZONE_1_MIN_Z + 12, ZONE_1_MIN_Z - 12, wz);
    const toZ3 = smoothstep(ZONE_2_MIN_Z + 12, ZONE_2_MIN_Z - 12, wz);

    const z1 = clamp(1 - toZ2, 0, 1);
    const z3 = clamp(toZ3, 0, 1);
    const z2 = clamp(1 - z1 - z3, 0, 1);

    const road = this.getRoadBlend(x, z);
    const insideFort =
      x >= ASHENFORD_BOUNDS.minX - 6 &&
      x <= ASHENFORD_BOUNDS.maxX + 6 &&
      z >= ASHENFORD_BOUNDS.minZ - 6 &&
      z <= ASHENFORD_BOUNDS.maxZ + 6;
    const landmarkMask = Math.max(
      insideFort ? 1 : 0,
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(10, 20, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z))
    );

    const rawMud = smoothstep(0.32, 0.60, this.noiseH(x * 0.024 + 14, z * 0.024) + z2 * 0.16);
    const rawSpore = z < 430 ? smoothstep(0.36, 0.62, this.noiseC(x * 0.026 + 31, z * 0.026) + z2 * 0.18) : 0;

    return {
      z1,
      z2,
      z3,
      mud: rawMud * (1 - road * 0.92) * (1 - landmarkMask),
      spore: rawSpore * (1 - road * 0.85) * (1 - landmarkMask),
    };
  }

  /**
   * Seamless 580x800 terrain heightfield: Ashenford plateau (0.8m), contoured valley hills,
   * steep canyon dividers at z≈370 & z≈190, depressed riverbeds, and 80m Endless Vista Skirt.
   */
  public getHeight(x: number, z: number): number {
    const rInfo = this.riverInfoAt(x, z);
    const r1Z = this.river1CenterZ(x);
    const r2Z = this.river2CenterZ(x);
    const bankDist = Math.min(Math.abs(z - r1Z) - 4.6, Math.abs(z - r2Z) - 4.8);

    if (rInfo.inRiver) {
      return WATER_LEVEL - 0.22 - rInfo.depthFactor * 1.25;
    }

    const fxDist = Math.max(ASHENFORD_BOUNDS.minX - x, x - ASHENFORD_BOUNDS.maxX, 0);
    const fzDist = Math.max(ASHENFORD_BOUNDS.minZ - z, z - ASHENFORD_BOUNDS.maxZ, 0);
    const fortDist = Math.hypot(fxDist, fzDist);
    const fortMask = 1 - smoothstep(0.5, 11.0, fortDist);

    const valleyWall = Math.pow(clamp(Math.abs(x - 210) / 190, 0, 1), 1.65) * 5.2;
    const ridgeNoise =
      this.noiseH(x * 0.011, z * 0.011) * 1.65 +
      this.noiseC(x * 0.028 + 8, z * 0.028) * 0.45;
    let hill = 0.65 + valleyWall + Math.max(-0.25, ridgeNoise);

    // Canyon ridges separating Zone 1/2 (z≈370) and Zone 2/3 (z≈190)
    const passDist1 = Math.abs(x - CHOKEPOINT_1_POS.x);
    const passOpen1 = smoothstep(CHOKEPOINT_HALF_WIDTH - 1, CHOKEPOINT_HALF_WIDTH + 4.5, passDist1);
    const rd1 = Math.abs(z - this.ridge1CenterZ(x));
    const ridgeLift1 = (1 - smoothstep(2.8, 8.5, rd1)) * passOpen1 * (6.2 + this.noiseC(x * 0.06, 1.1) * 1.5);

    const passDist2 = Math.abs(x - CHOKEPOINT_2_POS.x);
    const passOpen2 = smoothstep(CHOKEPOINT_HALF_WIDTH - 1, CHOKEPOINT_HALF_WIDTH + 4.5, passDist2);
    const rd2 = Math.abs(z - this.ridge2CenterZ(x));
    const ridgeLift2 = (1 - smoothstep(2.8, 8.5, rd2)) * passOpen2 * (6.4 + this.noiseC(x * 0.06, 4.7) * 1.6);

    hill += ridgeLift1 + ridgeLift2;

    // 80m Endless Horizon Vista Skirt exterior hills & cliffs
    const outX = Math.max(0, -x, x - WORLD_WIDTH);
    const outZ = Math.max(0, -z, z - WORLD_DEPTH);
    const outDist = Math.hypot(outX, outZ);
    if (outDist > 0) {
      const ramp = smoothstep(0, 60, outDist);
      const mountain = 3.8 + Math.max(0, this.noiseH(x * 0.018, z * 0.018) * 5.2 + 3.6);
      hill = hill * (1 - ramp) + mountain * ramp;
    }

    const roadMask = this.getRoadBlend(x, z);
    const clearingMask = Math.max(
      roadMask * 0.85,
      1 - smoothstep(7, 14, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(7, 14, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(6, 12, Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z)),
      1 - smoothstep(6, 12, Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z)),
      1 - smoothstep(10, 20, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => (1 - smoothstep(5, 11, Math.hypot(x - p.x, z - p.z))) * 0.88)
    );
    hill = hill * (1 - clearingMask * 0.72) + 0.52 * (clearingMask * 0.72);
    hill -= roadMask * 0.16;

    if (bankDist < 6.0) {
      const shoreT = smoothstep(0, 6.0, bankDist);
      hill = (WATER_LEVEL + 0.28) * (1 - shoreT) + hill * shoreT;
    }

    return ASHENFORD_PLATEAU_Y * fortMask + hill * (1 - fortMask);
  }

  /**
   * Analytical central-difference terrain normal so 80x80m chunks shade 100% seamlessly
   * across borders and slope-aligned decals match geometry slopes cleanly.
   */
  public getNormal(x: number, z: number): Vec3Like {
    const eps = 0.5;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);

    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const invLen = 1 / Math.hypot(nx, ny, nz);
    return {
      x: nx * invLen,
      y: ny * invLen,
      z: nz * invLen,
    };
  }

  public getWalkHeight(x: number, z: number): number {
    const b = this.bridgeAt(x, z);
    if (b) {
      const t = clamp(1 - Math.abs(z - b.z) / b.halfLength, 0, 1);
      return 0.28 + Math.sin(t * Math.PI * 0.5) * 0.72;
    }
    return this.getHeight(x, z);
  }

  private buildPois(): void {
    this.pois.push(
      {
        id: 'poi_watchtower',
        name: 'Ruined Watchtower',
        loreText: 'Logbook fragment: Signal fires along the western ridge failed eighteen winters ago.',
        x: 98,
        z: 500,
        spurJoinZ: 502,
        zone: 1,
        discovered: false,
        kind: 'watchtower',
      },
      {
        id: 'poi_convoy',
        name: 'Overgrown Supply Convoy',
        loreText: 'Shattered royal wagons—their alchemical salt crates burst long before the moss took hold.',
        x: 322,
        z: 424,
        spurJoinZ: 424,
        zone: 1,
        discovered: false,
        kind: 'convoy',
      },
      {
        id: 'poi_outpost',
        name: 'Sunken Alchemy Outpost',
        loreText: 'Cracked alembic vats still hum with violet residue seeping north into the mire.',
        x: 104,
        z: 248,
        spurJoinZ: 246,
        zone: 2,
        discovered: false,
        kind: 'outpost',
      },
      {
        id: 'poi_battery',
        name: 'Shattered Siege Battery',
        loreText: 'Twin siege-boiler hulls split open toward the Ash Scar—their core marched into the crater.',
        x: 316,
        z: 108,
        spurJoinZ: 110,
        zone: 3,
        discovered: false,
        kind: 'battery',
      }
    );
  }

  private buildBridges(): void {
    const r1X = [104, Math.round(this.roadCenterX(460)), 316];
    const r2X = [100, Math.round(this.roadCenterX(280)), 320];

    r1X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r1_b${idx}`,
        x: bx,
        z: this.river1CenterZ(bx),
        halfWidth: 4.6,
        halfLength: 7.4,
      });
    });
    r2X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r2_b${idx}`,
        x: bx,
        z: this.river2CenterZ(bx),
        halfWidth: 4.6,
        halfLength: 7.6,
      });
    });
  }

  private buildVillageColliders(): void {
    // 80m x 60m Ashenford [170..250, 548..608] leaving broad cross-plaza & North Gate (210, 548) clear
    this.buildingColliders.push(
      { minX: 176, maxX: 196, minZ: 556, maxZ: 570 }, // NW Ashenford Hall
      { minX: 224, maxX: 244, minZ: 556, maxZ: 570 }, // NE Blacksmith Wing
      { minX: 176, maxX: 196, minZ: 586, maxZ: 600 }, // SW Apothecary Wing
      { minX: 224, maxX: 244, minZ: 586, maxZ: 600 }, // SE Stables & Livestock Pen
      { minX: 207, maxX: 213, minZ: 575, maxZ: 581 }  // Central Well Monument
    );
  }

  private buildSalvageCaches(): void {
    const items: Array<[string, number, number, string]> = [
      ['sal_z1_a', 236, 514, 'Wrecked Supply Wagon'],
      ['sal_z1_b', 114, 492, 'Scout Drop Satchel'],
      ['sal_z1_c', 300, 412, 'Overturned Escort Chest'],
      ['sal_z2_a', 118, 336, 'Sunken Alchemy Crate'],
      ['sal_z2_b', 302, 240, 'Mire Outrider Pack'],
      ['sal_z3_a', 132, 134, 'Ash-Scarred Lockbox'],
      ['sal_z3_b', 298, 92, 'Siege Caisson Salvage'],
    ];
    for (const [id, x, z, label] of items) {
      this.salvageCaches.push({ id, x, z, zone: zoneForWorldZ(z), looted: false, label });
    }
  }

  public terrainAt(x: number, z: number): TerrainType {
    if (x < 8 || x >= WORLD_WIDTH - 8 || z < 8 || z >= WORLD_DEPTH - 8) {
      return 'wall';
    }

    // Ashenford 4-sided Stone Perimeter Walls + Open North Gate (205..215)
    const onNorthWall =
      Math.abs(z - ASHENFORD_BOUNDS.minZ) <= 2.4 &&
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2;
    if (onNorthWall) {
      return Math.abs(x - GATE_POS.x) <= 5.0 ? 'gate' : 'wall';
    }
    const onSouthWall =
      Math.abs(z - ASHENFORD_BOUNDS.maxZ) <= 2.4 &&
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2;
    const onSideWalls =
      z >= ASHENFORD_BOUNDS.minZ - 2 &&
      z <= ASHENFORD_BOUNDS.maxZ + 2 &&
      (Math.abs(x - ASHENFORD_BOUNDS.minX) <= 2.4 || Math.abs(x - ASHENFORD_BOUNDS.maxX) <= 2.4);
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

    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 8.0) return 'waystation';
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 8.0) return 'waystation';
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) <= 12.0) return 'crater';

    for (const poi of this.pois) {
      if (Math.hypot(x - poi.x, z - poi.z) <= 6.5) return 'poi';
    }

    if (this.bridgeAt(x, z)) return 'bridge';
    if (this.riverInfoAt(x, z).inRiver) return 'river';

    for (const s of this.salvageCaches) {
      if (!s.looted && Math.hypot(x - s.x, z - s.z) <= 3.6) return 'salvage';
    }

    if (this.getRoadBlend(x, z) >= 0.45) return 'road';

    const w = this.getBiomeWeights(x, z);
    if (w.mud >= 0.42) return 'mud';
    if (w.spore >= 0.42) return 'spore';

    const rootsNoise = this.noiseC(x * 0.055, z * 0.055);
    if (z < 500 && rootsNoise > 0.65 && this.getRoadBlend(x, z) < 0.25) {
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
    if (this.getRoadBlend(x, z) > 0.12) return true;
    if (
      x >= ASHENFORD_BOUNDS.minX - 8 &&
      x <= ASHENFORD_BOUNDS.maxX + 8 &&
      z >= ASHENFORD_BOUNDS.minZ - 10 &&
      z <= ASHENFORD_BOUNDS.maxZ + 8
    ) {
      return true;
    }
    if (this.riverInfoAt(x, z).bankDist < 4.5 || this.bridgeAt(x, z)) return true;
    if (Math.abs(z - this.ridge1CenterZ(x)) < 7.5 || Math.abs(z - this.ridge2CenterZ(x)) < 7.5) return true;
    if (Math.hypot(x - START_POS.x, z - START_POS.z) < 10) return true;
    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < 14) return true;
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < 14) return true;
    if (Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) < 12) return true;
    if (Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) < 12) return true;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) < 20) return true;
    for (const p of this.pois) {
      if (Math.hypot(x - p.x, z - p.z) < 12) return true;
    }
    for (const s of this.salvageCaches) {
      if (Math.hypot(x - s.x, z - s.z) < 7) return true;
    }
    return false;
  }

  private buildTreesAndProps(): void {
    const rng = createMulberry32(99042);

    // 1. Exterior 80m Endless Horizon Vista Skirt trees (~34m spacing; dynamically compacted per frame)
    for (let z = -64; z <= WORLD_DEPTH + 64; z += 34.0) {
      for (let x = -64; x <= WORLD_WIDTH + 64; x += 34.0) {
        const insidePlayable = x >= 4 && x <= WORLD_WIDTH - 4 && z >= 4 && z <= WORLD_DEPTH - 4;
        if (insidePlayable) continue;
        const px = x + (rng() - 0.5) * 9.0;
        const pz = z + (rng() - 0.5) * 9.0;
        if (this.riverInfoAt(px, pz).inRiver) continue;
        const zId = zoneForWorldZ(clamp(pz, 0, WORLD_DEPTH));
        const kind: TreeSpawnDef['kind'] = zId === 3 ? 'dead1' : 'pine2';
        this.vistaTrees.push({
          x: px,
          y: this.getHeight(px, pz) - 0.12,
          z: pz,
          scale: 1.15 + rng() * 0.3,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind,
        });
      }
    }

    // 2. Lush Playable forest (20m spacing) & ground scatter (18m); dynamically compacted per view window
    for (let z = 12; z < WORLD_DEPTH - 12; z += 20.0) {
      for (let x = 12; x < WORLD_WIDTH - 12; x += 20.0) {
        const px = x + (rng() - 0.5) * 8.0;
        const pz = z + (rng() - 0.5) * 8.0;
        const isBorder = px < 22 || px > WORLD_WIDTH - 22 || pz < 22 || pz > WORLD_DEPTH - 20;

        if (!isBorder && this.isNearClearingOrRoad(px, pz)) continue;
        if (this.riverInfoAt(px, pz).inRiver) continue;

        const w = this.getBiomeWeights(px, pz);
        if (!isBorder && w.mud > 0.44) continue;

        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;
        const density = this.noiseC(px * 0.028 + 5, pz * 0.028 - 4);
        if (isBorder || density > -0.05) {
          let kind: TreeSpawnDef['kind'];
          if (zId === 3) {
            kind = 'dead1';
          } else if (zId === 2) {
            kind = rng() < 0.35 ? 'twisted1' : rng() < 0.72 ? 'dead1' : 'pine2';
          } else {
            kind = rng() < 0.62 ? 'pine2' : 'common1';
          }
          this.trees.push({
            x: px,
            y: this.getHeight(px, pz) - 0.1,
            z: pz,
            scale: 1.05 + rng() * 0.3,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind,
          });
        }
      }
    }

    for (let z = 14; z < WORLD_DEPTH - 14; z += 20.0) {
      for (let x = 14; x < WORLD_WIDTH - 14; x += 20.0) {
        const px = x + (rng() - 0.5) * 7.5;
        const pz = z + (rng() - 0.5) * 7.5;
        if (this.isNearClearingOrRoad(px, pz) || this.riverInfoAt(px, pz).inRiver) continue;
        const w = this.getBiomeWeights(px, pz);
        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;
        if (rng() > 0.55) continue;
        const pKind: PropSpawnDef['kind'] =
          zId === 3
            ? 'rock3'
            : zId === 2
              ? rng() < 0.45
                ? 'mushroom'
                : 'rock2'
              : rng() < 0.62
                ? 'bush'
                : 'rock1';
        this.props.push({
          x: px,
          y: this.getHeight(px, pz) - 0.05,
          z: pz,
          scale: 0.9 + rng() * 0.35,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind: pKind,
        });
      }
    }
  }

  private snapToWalkable(rawX: number, rawZ: number): { x: number; z: number } {
    let hx = rawX;
    let hz = rawZ;
    if (!this.isSolidAt(hx, hz, 0.8, { z1: true, z2: true })) return { x: hx, z: hz };
    for (let r = 1; r <= 6; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const cx = rawX + dx * 4;
          const cz = rawZ + dz * 4;
          if (!this.isSolidAt(cx, cz, 0.8, { z1: true, z2: true })) {
            return { x: cx, z: cz };
          }
        }
      }
    }
    return { x: hx, z: hz };
  }

  private buildEntities(): void {
    const raw: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Zone 1: 8 Tier 1 Mixed Packs
      { id: 'pat_z1_1', name: 'Risen Deserter Squad', displayLabel: 'Risen Deserter Squad · Tier 1', tier: 1, kind: 'romero', escortKind: 'zombiegirl', isBoss: false, homeX: 184, homeZ: 510, patrolRadius: 7, speed: 2.2 },
      { id: 'pat_z1_2', name: 'Blighted Thrall Pack', displayLabel: 'Blighted Thrall Pack · Tier 1', tier: 1, kind: 'zombiegirl', escortKind: 'romero', isBoss: false, homeX: 252, homeZ: 500, patrolRadius: 7, speed: 2.2 },
      { id: 'pat_z1_3', name: 'Spore-Wolf Pack', displayLabel: 'Spore-Wolf Pack · Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 138, homeZ: 478, patrolRadius: 8, speed: 2.8 },
      { id: 'pat_z1_4', name: 'Spore-Wolf Pack', displayLabel: 'Spore-Wolf Pack · Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 282, homeZ: 444, patrolRadius: 8, speed: 2.8 },
      { id: 'pat_z1_5', name: 'Risen Deserter Squad', displayLabel: 'Risen Deserter Squad · Tier 1', tier: 1, kind: 'romero', escortKind: 'wolf', isBoss: false, homeX: 158, homeZ: 420, patrolRadius: 7, speed: 2.2 },
      { id: 'pat_z1_6', name: 'Mire-Edge Stalkers', displayLabel: 'Mire-Edge Stalkers · Tier 1', tier: 1, kind: 'zombiegirl', escortKind: 'wolf', isBoss: false, homeX: 264, homeZ: 404, patrolRadius: 7, speed: 2.4 },
      { id: 'poi_z1_guard_a', name: 'Watchtower Deserters', displayLabel: 'Watchtower Deserters · Elite Tier 1', tier: 1, kind: 'romero', isBoss: false, homeX: 106, homeZ: 498, patrolRadius: 5, speed: 2.2 },
      { id: 'poi_z1_guard_b', name: 'Convoy Ravagers', displayLabel: 'Convoy Ravagers · Elite Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 314, homeZ: 424, patrolRadius: 5, speed: 2.8 },

      // Chokepoint 1 Gatekeeper (z ≈ 370)
      { id: 'gk_z1_sovereign', name: 'The Mire-Tusk Sovereign', displayLabel: 'The Mire-Tusk Sovereign · Z1 Gatekeeper', tier: 1, isGatekeeper: 'z1', kind: 'boss_maw', escortKind: 'romero', isBoss: true, homeX: 210, homeZ: 376, patrolRadius: 1.8, speed: 1.4 },

      // Zone 2: 8 Tier 2 Mixed Packs
      { id: 'pat_z2_1', name: 'Mire Stalker Pack', displayLabel: 'Mire Stalker Pack · Tier 2', tier: 2, kind: 'drake', isBoss: false, homeX: 170, homeZ: 344, patrolRadius: 7, speed: 2.5 },
      { id: 'pat_z2_2', name: 'Spore-Host Swarm', displayLabel: 'Spore-Host Swarm · Tier 2', tier: 2, kind: 'parasite', isBoss: false, homeX: 254, homeZ: 334, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z2_3', name: 'Bog Hulker Pack', displayLabel: 'Bog Hulker Pack · Tier 2', tier: 2, kind: 'maynard', isBoss: false, homeX: 138, homeZ: 306, patrolRadius: 7, speed: 2.1 },
      { id: 'pat_z2_4', name: 'Rot-Mail Guard', displayLabel: 'Rot-Mail Guard · Tier 2', tier: 2, kind: 'brady', isBoss: false, homeX: 288, homeZ: 300, patrolRadius: 7, speed: 2.2 },
      { id: 'pat_z2_5', name: 'Mire Stalker Pack', displayLabel: 'Mire Stalker Pack · Tier 2', tier: 2, kind: 'drake', isBoss: false, homeX: 162, homeZ: 258, patrolRadius: 7, speed: 2.5 },
      { id: 'pat_z2_6', name: 'Spore-Host Swarm', displayLabel: 'Spore-Host Swarm · Tier 2', tier: 2, kind: 'parasite', isBoss: false, homeX: 256, homeZ: 242, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z2_7', name: 'Bog Hulker Pack', displayLabel: 'Bog Hulker Pack · Tier 2', tier: 2, kind: 'maynard', isBoss: false, homeX: 190, homeZ: 226, patrolRadius: 6, speed: 2.1 },
      { id: 'poi_z2_guard', name: 'Outpost Alchem-Guard', displayLabel: 'Outpost Alchem-Guard · Elite Tier 2', tier: 2, kind: 'brady', isBoss: false, homeX: 112, homeZ: 248, patrolRadius: 5, speed: 2.2 },

      // Chokepoint 2 Gatekeeper (z ≈ 190)
      { id: 'gk_z2_warlord', name: 'The Cinder-Bound Warlord', displayLabel: 'The Cinder-Bound Warlord · Z2 Gatekeeper', tier: 2, isGatekeeper: 'z2', kind: 'boss_warrok', escortKind: 'warzombie', isBoss: true, homeX: 210, homeZ: 196, patrolRadius: 1.8, speed: 1.5 },

      // Zone 3: 8 Tier 3 Mixed Packs + Final Boss
      { id: 'pat_z3_1', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 174, homeZ: 164, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z3_2', name: 'Ash-Engine Brute', displayLabel: 'Ash-Engine Brute · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 252, homeZ: 156, patrolRadius: 7, speed: 2.4 },
      { id: 'pat_z3_3', name: 'Rot-Mail Cohort', displayLabel: 'Rot-Mail Cohort · Tier 3', tier: 3, kind: 'brady', isBoss: false, homeX: 142, homeZ: 132, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z3_4', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 280, homeZ: 126, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z3_5', name: 'Ash-Engine Brute', displayLabel: 'Ash-Engine Brute · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 162, homeZ: 96, patrolRadius: 7, speed: 2.4 },
      { id: 'pat_z3_6', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 258, homeZ: 88, patrolRadius: 7, speed: 2.3 },
      { id: 'pat_z3_7', name: 'Crater Honor Guard', displayLabel: 'Crater Honor Guard · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 184, homeZ: 68, patrolRadius: 6, speed: 2.4 },
      { id: 'poi_z3_guard', name: 'Battery Siege-Sentinel', displayLabel: 'Battery Siege-Sentinel · Elite Tier 3', tier: 3, kind: 'brady', isBoss: false, homeX: 308, homeZ: 108, patrolRadius: 5, speed: 2.3 },
      { id: 'boss_colossus', name: 'The Leaking Colossus', displayLabel: 'The Leaking Colossus · Final Boss', tier: 3, kind: 'boss_mutant', isBoss: true, homeX: BOSS_CRATER_POS.x, homeZ: BOSS_CRATER_POS.z, patrolRadius: 3.0, speed: 1.5 },
    ];

    for (const d of raw) {
      const snapped = d.isGatekeeper ? { x: d.homeX, z: d.homeZ } : this.snapToWalkable(d.homeX, d.homeZ);
      this.patrols.push({ ...d, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 3 Aggressive Night Stalker Packs (active 20:00–05:59)
    const rawStalkers: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      { id: 'stalker_1', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 1, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 188, homeZ: 518, patrolRadius: 10, speed: 4.1 },
      { id: 'stalker_2', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 2, kind: 'drake', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 238, homeZ: 492, patrolRadius: 11, speed: 4.1 },
      { id: 'stalker_3', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 2, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 182, homeZ: 332, patrolRadius: 12, speed: 4.2 },
    ];
    for (const s of rawStalkers) {
      const snapped = this.snapToWalkable(s.homeX, s.homeZ);
      this.nightStalkers.push({ ...s, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 8 Peaceful Z1 Wildlife (Stags & Foxes in Wild Groves)
    this.wildlife.push(
      { id: 'wild_stag_1', kind: 'stag', homeX: 140, homeZ: 516, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_2', kind: 'stag', homeX: 280, homeZ: 510, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_3', kind: 'stag', homeX: 126, homeZ: 422, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_stag_4', kind: 'stag', homeX: 292, homeZ: 432, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_fox_1', kind: 'fox', homeX: 158, homeZ: 488, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_2', kind: 'fox', homeX: 266, homeZ: 482, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_3', kind: 'fox', homeX: 288, homeZ: 396, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_4', kind: 'fox', homeX: 138, homeZ: 396, patrolRadius: 6, speed: 2.6 }
    );
  }

  public isBarricadeBlocking(x: number, z: number, gatekeepers: GatekeeperFlags): boolean {
    if (!gatekeepers.z1 && Math.abs(x - CHOKEPOINT_1_POS.x) <= CHOKEPOINT_HALF_WIDTH + 1 && Math.abs(z - CHOKEPOINT_1_POS.z) <= 3.5) {
      return true;
    }
    if (!gatekeepers.z2 && Math.abs(x - CHOKEPOINT_2_POS.x) <= CHOKEPOINT_HALF_WIDTH + 1 && Math.abs(z - CHOKEPOINT_2_POS.z) <= 3.5) {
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
      if (px < 8 || px >= WORLD_WIDTH - 8 || pz < 8 || pz >= WORLD_DEPTH - 8) return true;
      const cx = Math.floor(px / NAV_CELL_SIZE);
      const cz = Math.floor(pz / NAV_CELL_SIZE);
      if (cx < 0 || cx >= NAV_COLS || cz < 0 || cz >= NAV_ROWS) return true;
      if (this.solidGrid[cz * NAV_COLS + cx] === 1) return true;

      if (this.isChokepointRidgeAt(px, pz)) return true;
      if (this.isBarricadeBlocking(px, pz, gatekeepers)) return true;

      if (
        pz >= ASHENFORD_BOUNDS.minZ - 1.2 &&
        pz <= ASHENFORD_BOUNDS.maxZ + 1.2 &&
        (Math.abs(px - ASHENFORD_BOUNDS.minX) <= 1.2 || Math.abs(px - ASHENFORD_BOUNDS.maxX) <= 1.2)
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.maxZ) <= 1.2 &&
        px >= ASHENFORD_BOUNDS.minX - 1.2 &&
        px <= ASHENFORD_BOUNDS.maxX + 1.2
      ) {
        return true;
      }
      if (
        Math.abs(pz - ASHENFORD_BOUNDS.minZ) <= 1.2 &&
        px >= ASHENFORD_BOUNDS.minX - 1.2 &&
        px <= ASHENFORD_BOUNDS.maxX + 1.2 &&
        Math.abs(px - GATE_POS.x) > 4.8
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
    const steps = Math.ceil(dist / 1.2);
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
    return this.riverInfoAt(x, z).bankDist <= 3.5;
  }
}
