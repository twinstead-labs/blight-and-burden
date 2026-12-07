import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';

export const WORLD_WIDTH = 640; // Playable x in [0, 640] meters
export const WORLD_DEPTH = 960; // Playable z in [0, 960] meters, North = -Z
export const SKIRT_SIZE = 80; // Endless Horizon Vista Skirt on all 4 sides
export const TERRAIN_WIDTH = WORLD_WIDTH + SKIRT_SIZE * 2; // 800m (-80..720)
export const TERRAIN_DEPTH = WORLD_DEPTH + SKIRT_SIZE * 2; // 1120m (-80..1040)

export const NAV_CELL_SIZE = 4; // 4m resolution -> 160x240 = 38,400 cells
export const NAV_COLS = WORLD_WIDTH / NAV_CELL_SIZE; // 160
export const NAV_ROWS = WORLD_DEPTH / NAV_CELL_SIZE; // 240

export const WATER_LEVEL = -0.35;
export const ASHENFORD_PLATEAU_Y = 0.8;

export const ASHENFORD_BOUNDS = {
  minX: 275,
  maxX: 365,
  minZ: 840,
  maxZ: 904,
} as const;

export const GATE_POS = { x: 320, z: 840 } as const;
export const START_POS = { x: 320, z: 828 } as const;
export const WAYSTATION_1_POS = { x: 320, z: 610 } as const;
export const CHOKEPOINT_1_POS = { x: 320, z: 560 } as const;
export const WAYSTATION_2_POS = { x: 320, z: 330 } as const;
export const CHOKEPOINT_2_POS = { x: 320, z: 280 } as const;
export const BOSS_CRATER_POS = { x: 320, z: 64 } as const;
export const CHOKEPOINT_HALF_WIDTH = 6;

export const ZONE_1_MIN_Z = 560;
export const ZONE_2_MIN_Z = 280;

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
  kind: 'pine1' | 'pine2' | 'common1' | 'common2' | 'twisted1' | 'dead1' | 'dead2';
  tintVariant: number; // 0..1 seasonal olive/autumn-ochre blend in Z1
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
  secondaryEscortKind?: MonsterArchetype;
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
  public readonly cliffPines: TreeSpawnDef[] = [];
  public readonly props: PropSpawnDef[] = [];
  public readonly cliffBoulders: PropSpawnDef[] = [];
  public readonly riverProps: PropSpawnDef[] = [];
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
    if (z >= ASHENFORD_BOUNDS.minZ - 6) return 320;
    const anchorPull =
      Math.exp(-Math.pow((z - START_POS.z) / 28, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_1_POS.z) / 26, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_1_POS.z) / 36, 2)) +
      Math.exp(-Math.pow((z - WAYSTATION_2_POS.z) / 26, 2)) +
      Math.exp(-Math.pow((z - CHOKEPOINT_2_POS.z) / 36, 2)) +
      Math.exp(-Math.pow((z - BOSS_CRATER_POS.z) / 30, 2));
    const pull = clamp(1 - anchorPull * 0.96, 0.02, 1);
    const wave =
      Math.sin((840 - z) * 0.0155) * 62 +
      Math.sin((840 - z) * 0.036 + 0.9) * 24 +
      this.noiseH(0.5, z * 0.0085) * 18;
    return clamp(320 + wave * pull, 138, 502);
  }

  public river1CenterZ(x: number): number {
    return 700 + Math.sin(x * 0.016) * 8.5 + this.noiseB(x * 0.010, 1.4) * 5.0;
  }

  public river2CenterZ(x: number): number {
    return 420 + Math.cos(x * 0.015 + 0.7) * 9.0 + this.noiseB(x * 0.009, 6.2) * 5.0;
  }

  /**
   * Organic sinuous Z1->Z2 mountain spine (curves +-22..28m across x, anchored into Bridge of Thorns at x=320).
   */
  public ridge1CenterZ(x: number): number {
    const passPull = Math.exp(-Math.pow((x - CHOKEPOINT_1_POS.x) / 38, 2));
    const meander =
      Math.sin(x * 0.0135) * 18.0 +
      Math.sin(x * 0.032 + 0.8) * 7.5 +
      this.noiseB(x * 0.008, 3.2) * 8.0;
    return ZONE_1_MIN_Z + meander * (1 - passPull);
  }

  /**
   * Organic sinuous Z2->Z3 mountain spine (curves +-22..28m across x, anchored into Ash-Gate Crossing at x=320).
   */
  public ridge2CenterZ(x: number): number {
    const passPull = Math.exp(-Math.pow((x - CHOKEPOINT_2_POS.x) / 38, 2));
    const meander =
      Math.cos(x * 0.0125 + 0.5) * 19.0 +
      Math.sin(x * 0.029 - 0.6) * 7.5 +
      this.noiseB(x * 0.008, 7.9) * 8.0;
    return ZONE_2_MIN_Z + meander * (1 - passPull);
  }

  public isChokepointRidgeAt(x: number, z: number): boolean {
    if (Math.abs(x - CHOKEPOINT_1_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge1CenterZ(x)) <= 8.5) {
      return true;
    }
    if (Math.abs(x - CHOKEPOINT_2_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge2CenterZ(x)) <= 8.5) {
      return true;
    }
    return false;
  }

  public riverInfoAt(x: number, z: number): { inRiver: boolean; bankDist: number; depthFactor: number } {
    const r1Z = this.river1CenterZ(x);
    const d1 = Math.abs(z - r1Z);
    const half1 = 4.9;
    if (d1 < half1) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d1 / half1, 0, 1) };
    }

    const r2Z = this.river2CenterZ(x);
    const d2 = Math.abs(z - r2Z);
    const half2 = 5.1;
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
    if (z >= BOSS_CRATER_POS.z - 4 && z <= 846) {
      const dMain = Math.abs(x - this.roadCenterX(z));
      blend = Math.max(blend, 1 - smoothstep(2.8, 5.8, dMain));
    }

    for (const poi of this.pois) {
      const joinX = this.roadCenterX(poi.spurJoinZ);
      const dSq = distToSegmentSq(x, z, joinX, poi.spurJoinZ, poi.x, poi.z);
      const d = Math.sqrt(dSq);
      blend = Math.max(blend, (1 - smoothstep(1.9, 4.0, d)) * 0.92);
    }

    for (const b of this.bridges) {
      const dB = Math.hypot(x - b.x, (z - b.z) * 0.45);
      blend = Math.max(blend, (1 - smoothstep(3.0, 6.2, dB)) * 0.85);
    }
    return blend;
  }

  /**
   * Organic cobblestone mask for Ashenford central market plaza and curving lanes
   * (zero rigid + cross).
   */
  public getCobbleWeight(x: number, z: number): number {
    if (
      x < ASHENFORD_BOUNDS.minX + 1.5 ||
      x > ASHENFORD_BOUNDS.maxX - 1.5 ||
      z < ASHENFORD_BOUNDS.minZ - 2.0 ||
      z > ASHENFORD_BOUNDS.maxZ - 1.5
    ) {
      return 0;
    }

    const warp = this.noiseC(x * 0.09, z * 0.09) * 2.2;
    const plazaD = Math.hypot(x - 320, (z - 874) * 1.15) + warp;
    let cob = 1 - smoothstep(11.0, 16.5, plazaD);

    // North Gate approach lane curving slightly organically into the market plaza
    if (z >= 838 && z <= 876) {
      const laneCx = 320 + Math.sin((z - 840) * 0.09) * 1.8;
      const dGate = Math.abs(x - laneCx) + warp * 0.45;
      cob = Math.max(cob, 1 - smoothstep(3.6, 5.8, dGate));
    }

    // Gently curving East-West courtyard lane linking craft districts & livestock pen
    if (x >= 282 && x <= 358) {
      const ewCz = 874 + Math.sin((x - 320) * 0.085) * 2.8;
      const dEw = Math.abs(z - ewCz) + warp * 0.4;
      cob = Math.max(cob, (1 - smoothstep(3.2, 5.4, dEw)) * 0.92);
    }

    // South Barracks courtyard pocket
    if (z >= 874 && z <= 896) {
      const southD = Math.abs(x - (320 - Math.sin((z - 874) * 0.1) * 2.2)) + warp * 0.4;
      cob = Math.max(cob, (1 - smoothstep(2.8, 5.0, southD)) * 0.82);
    }

    return clamp(cob, 0, 1);
  }

  public getBiomeWeights(x: number, z: number): BiomeWeights {
    const warp = this.noiseB(x * 0.009, z * 0.009) * 18.0;
    const wz = z + warp;

    const toZ2 = smoothstep(ZONE_1_MIN_Z + 14, ZONE_1_MIN_Z - 14, wz);
    const toZ3 = smoothstep(ZONE_2_MIN_Z + 14, ZONE_2_MIN_Z - 14, wz);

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
      1 - smoothstep(9, 18, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(9, 18, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(12, 24, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z))
    );

    const rawMud = smoothstep(0.32, 0.60, this.noiseH(x * 0.020 + 14, z * 0.020) + z2 * 0.16);
    const rawSpore = z < 650 ? smoothstep(0.36, 0.62, this.noiseC(x * 0.022 + 31, z * 0.022) + z2 * 0.18) : 0;

    return {
      z1,
      z2,
      z3,
      mud: rawMud * (1 - road * 0.92) * (1 - landmarkMask),
      spore: rawSpore * (1 - road * 0.85) * (1 - landmarkMask),
    };
  }

  /**
   * Seamless 800x1120 terrain heightfield: Ashenford plateau (0.8m), contoured valley hills,
   * organic sinuous 14-28m multi-peak mountain ridges at z≈560 & z≈280, depressed riverbeds,
   * and 80m Endless Vista Skirt.
   */
  public getHeight(x: number, z: number): number {
    const rInfo = this.riverInfoAt(x, z);
    const r1Z = this.river1CenterZ(x);
    const r2Z = this.river2CenterZ(x);
    const bankDist = Math.min(Math.abs(z - r1Z) - 4.9, Math.abs(z - r2Z) - 5.1);

    if (rInfo.inRiver) {
      return WATER_LEVEL - 0.22 - rInfo.depthFactor * 1.25;
    }

    const fxDist = Math.max(ASHENFORD_BOUNDS.minX - x, x - ASHENFORD_BOUNDS.maxX, 0);
    const fzDist = Math.max(ASHENFORD_BOUNDS.minZ - z, z - ASHENFORD_BOUNDS.maxZ, 0);
    const fortDist = Math.hypot(fxDist, fzDist);
    const fortMask = 1 - smoothstep(0.5, 12.0, fortDist);

    const valleyWall = Math.pow(clamp(Math.abs(x - 320) / 295, 0, 1), 1.7) * 8.5;
    const ridgeNoise =
      this.noiseH(x * 0.0085, z * 0.0085) * 2.1 +
      this.noiseC(x * 0.024 + 8, z * 0.024) * 0.55;
    let hill = 0.65 + valleyWall + Math.max(-0.3, ridgeNoise);

    // Organic sinuous multi-peak mountain ranges (14-28m tall) with branching foothill spurs
    const passDist1 = Math.abs(x - CHOKEPOINT_1_POS.x);
    const passOpen1 = smoothstep(CHOKEPOINT_HALF_WIDTH - 0.5, CHOKEPOINT_HALF_WIDTH + 9.5, passDist1);
    const spur1 = Math.sin(x * 0.055) * 6.5 + this.noiseC(x * 0.022, 2.3) * 7.0;
    const rd1 = Math.abs(z - (this.ridge1CenterZ(x) + spur1 * 0.45));
    const core1 = 1 - smoothstep(3.5, 22.0, rd1);
    const foot1 = (1 - smoothstep(14.0, 38.0, rd1)) * 0.34;
    const peakShape1 = 14.5 + Math.abs(this.noiseH(x * 0.036, z * 0.036 + 1.2)) * 13.5;
    const ridgeLift1 = Math.max(core1, foot1) * passOpen1 * peakShape1;

    const passDist2 = Math.abs(x - CHOKEPOINT_2_POS.x);
    const passOpen2 = smoothstep(CHOKEPOINT_HALF_WIDTH - 0.5, CHOKEPOINT_HALF_WIDTH + 9.5, passDist2);
    const spur2 = Math.cos(x * 0.052 + 0.4) * 6.5 + this.noiseC(x * 0.022, 6.1) * 7.0;
    const rd2 = Math.abs(z - (this.ridge2CenterZ(x) + spur2 * 0.45));
    const core2 = 1 - smoothstep(3.5, 22.0, rd2);
    const foot2 = (1 - smoothstep(14.0, 38.0, rd2)) * 0.34;
    const peakShape2 = 15.0 + Math.abs(this.noiseH(x * 0.036 + 4.0, z * 0.036)) * 13.5;
    const ridgeLift2 = Math.max(core2, foot2) * passOpen2 * peakShape2;

    hill += ridgeLift1 + ridgeLift2;

    // 80m Endless Horizon Vista Skirt exterior hills & cliffs
    const outX = Math.max(0, -x, x - WORLD_WIDTH);
    const outZ = Math.max(0, -z, z - WORLD_DEPTH);
    const outDist = Math.hypot(outX, outZ);
    if (outDist > 0) {
      const ramp = smoothstep(0, 62, outDist);
      const mountain = 5.5 + Math.max(0, this.noiseH(x * 0.015, z * 0.015) * 9.0 + 6.5);
      hill = hill * (1 - ramp) + mountain * ramp;
    }

    const roadMask = this.getRoadBlend(x, z);
    const clearingMask = Math.max(
      roadMask * 0.85,
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(7, 13, Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z)),
      1 - smoothstep(7, 13, Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z)),
      1 - smoothstep(12, 24, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => (1 - smoothstep(6, 13, Math.hypot(x - p.x, z - p.z))) * 0.88)
    );
    hill = hill * (1 - clearingMask * 0.72) + 0.52 * (clearingMask * 0.72);
    hill -= roadMask * 0.16;

    if (bankDist < 6.5) {
      const shoreT = smoothstep(0, 6.5, bankDist);
      hill = (WATER_LEVEL + 0.28) * (1 - shoreT) + hill * shoreT;
    }

    return ASHENFORD_PLATEAU_Y * fortMask + hill * (1 - fortMask);
  }

  /**
   * Analytical central-difference terrain normal so 80x80m chunks shade 100% seamlessly
   * across borders and cliff slope triplanar (>24 deg) aligns cleanly.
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
        x: 146,
        z: 756,
        spurJoinZ: 760,
        zone: 1,
        discovered: false,
        kind: 'watchtower',
      },
      {
        id: 'poi_convoy',
        name: 'Overgrown Supply Convoy',
        loreText: 'Shattered royal wagons—their alchemical salt crates burst long before the moss took hold.',
        x: 492,
        z: 642,
        spurJoinZ: 644,
        zone: 1,
        discovered: false,
        kind: 'convoy',
      },
      {
        id: 'poi_outpost',
        name: 'Sunken Alchemy Outpost',
        loreText: 'Cracked alembic vats still hum with violet residue seeping north into the mire.',
        x: 152,
        z: 368,
        spurJoinZ: 366,
        zone: 2,
        discovered: false,
        kind: 'outpost',
      },
      {
        id: 'poi_battery',
        name: 'Shattered Siege Battery',
        loreText: 'Twin siege-boiler hulls split open toward the Ash Scar—their core marched into the crater.',
        x: 478,
        z: 162,
        spurJoinZ: 164,
        zone: 3,
        discovered: false,
        kind: 'battery',
      }
    );
  }

  private buildBridges(): void {
    const r1X = [156, Math.round(this.roadCenterX(700)), 484];
    const r2X = [152, Math.round(this.roadCenterX(420)), 488];

    r1X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r1_b${idx}`,
        x: bx,
        z: this.river1CenterZ(bx),
        halfWidth: 4.8,
        halfLength: 7.6,
      });
    });
    r2X.forEach((bx, idx) => {
      this.bridges.push({
        id: `r2_b${idx}`,
        x: bx,
        z: this.river2CenterZ(bx),
        halfWidth: 4.8,
        halfLength: 7.8,
      });
    });
  }

  private buildVillageColliders(): void {
    // 90m x 64m Ashenford [275..365, 840..904]: 4 corner districts + well clear of North Gate (320,840) & curving courtyard lanes
    this.buildingColliders.push(
      { minX: 280, maxX: 309, minZ: 846, maxZ: 866 }, // NW Hall & Keep District
      { minX: 331, maxX: 360, minZ: 846, maxZ: 866 }, // NE Blacksmith & Market District
      { minX: 280, maxX: 309, minZ: 882, maxZ: 899 }, // SW Apothecary & Cottage District
      { minX: 331, maxX: 360, minZ: 882, maxZ: 899 }, // SE Stables & Livestock District
      { minX: 317, maxX: 323, minZ: 871, maxZ: 877 }  // Central Well Monument
    );
  }

  private buildSalvageCaches(): void {
    const items: Array<[string, number, number, string]> = [
      ['sal_z1_a', 364, 784, 'Wrecked Supply Wagon'],
      ['sal_z1_b', 172, 744, 'Scout Drop Satchel'],
      ['sal_z1_c', 456, 628, 'Overturned Escort Chest'],
      ['sal_z2_a', 178, 502, 'Sunken Alchemy Crate'],
      ['sal_z2_b', 452, 356, 'Mire Outrider Pack'],
      ['sal_z3_a', 194, 200, 'Ash-Scarred Lockbox'],
      ['sal_z3_b', 446, 136, 'Siege Caisson Salvage'],
    ];
    for (const [id, x, z, label] of items) {
      this.salvageCaches.push({ id, x, z, zone: zoneForWorldZ(z), looted: false, label });
    }
  }

  public terrainAt(x: number, z: number): TerrainType {
    if (x < 8 || x >= WORLD_WIDTH - 8 || z < 8 || z >= WORLD_DEPTH - 8) {
      return 'wall';
    }

    const onNorthWall =
      Math.abs(z - ASHENFORD_BOUNDS.minZ) <= 2.4 &&
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2;
    if (onNorthWall) {
      return Math.abs(x - GATE_POS.x) <= 5.5 ? 'gate' : 'wall';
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

    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 8.5) return 'waystation';
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 8.5) return 'waystation';
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) <= 13.0) return 'crater';

    for (const poi of this.pois) {
      if (Math.hypot(x - poi.x, z - poi.z) <= 7.0) return 'poi';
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

    const nearPass =
      Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) <= 18 ||
      Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) <= 18;
    const rootsNoise = this.noiseC(x * 0.045, z * 0.045);
    if (!nearPass && z < 750 && rootsNoise > 0.66 && this.getRoadBlend(x, z) < 0.25) {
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
      x >= ASHENFORD_BOUNDS.minX - 10 &&
      x <= ASHENFORD_BOUNDS.maxX + 10 &&
      z >= ASHENFORD_BOUNDS.minZ - 12 &&
      z <= ASHENFORD_BOUNDS.maxZ + 10
    ) {
      return true;
    }
    if (this.riverInfoAt(x, z).bankDist < 5.0 || this.bridgeAt(x, z)) return true;
    if (Math.abs(z - this.ridge1CenterZ(x)) < 14.0 || Math.abs(z - this.ridge2CenterZ(x)) < 14.0) return true;
    if (Math.hypot(x - START_POS.x, z - START_POS.z) < 12) return true;
    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < 15) return true;
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < 15) return true;
    if (Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) < 14) return true;
    if (Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) < 14) return true;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) < 22) return true;
    for (const p of this.pois) {
      if (Math.hypot(x - p.x, z - p.z) < 13) return true;
    }
    for (const s of this.salvageCaches) {
      if (Math.hypot(x - s.x, z - s.z) < 8) return true;
    }
    return false;
  }

  private buildTreesAndProps(): void {
    const rng = createMulberry32(99042);

    // 1. Exterior 80m Endless Horizon Vista Skirt trees (~28m spacing)
    for (let z = -64; z <= WORLD_DEPTH + 64; z += 28.0) {
      for (let x = -64; x <= WORLD_WIDTH + 64; x += 28.0) {
        const insidePlayable = x >= 4 && x <= WORLD_WIDTH - 4 && z >= 4 && z <= WORLD_DEPTH - 4;
        if (insidePlayable) continue;
        const px = x + (rng() - 0.5) * 9.0;
        const pz = z + (rng() - 0.5) * 9.0;
        if (this.riverInfoAt(px, pz).inRiver) continue;
        const zId = zoneForWorldZ(clamp(pz, 0, WORLD_DEPTH));
        const kind: TreeSpawnDef['kind'] = zId === 3 ? 'dead1' : 'pine2';
        this.vistaTrees.push({
          x: px,
          y: this.getHeight(px, pz) - 0.15,
          z: pz,
          scale: 1.2 + rng() * 0.35,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind,
          tintVariant: rng(),
        });
      }
    }

    // 2. Dense Clumped Forest Groves (~9.5m grid inside organic cluster bands leaving open sunlit clearings)
    for (let z = 14; z < WORLD_DEPTH - 14; z += 9.5) {
      for (let x = 14; x < WORLD_WIDTH - 14; x += 9.5) {
        const px = x + (rng() - 0.5) * 4.5;
        const pz = z + (rng() - 0.5) * 4.5;
        const isBorder = px < 28 || px > WORLD_WIDTH - 28 || pz < 24 || pz > WORLD_DEPTH - 24;

        if (!isBorder && this.isNearClearingOrRoad(px, pz)) continue;
        if (this.riverInfoAt(px, pz).inRiver) continue;

        const w = this.getBiomeWeights(px, pz);
        if (!isBorder && w.mud > 0.45) continue;

        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;
        const groveCluster = this.noiseC(px * 0.024 + 5, pz * 0.024 - 4);
        if (isBorder || groveCluster > -0.18) {
          let kind: TreeSpawnDef['kind'];
          if (zId === 3) {
            kind = rng() < 0.55 ? 'dead1' : 'dead2';
          } else if (zId === 2) {
            kind = rng() < 0.38 ? 'twisted1' : rng() < 0.72 ? 'dead1' : 'pine2';
          } else {
            const roll = rng();
            kind = roll < 0.44 ? 'pine2' : roll < 0.68 ? 'pine1' : roll < 0.86 ? 'common1' : 'common2';
          }
          this.trees.push({
            x: px,
            y: this.getHeight(px, pz) - 0.12,
            z: pz,
            scale: 1.0 + rng() * 0.38,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind,
            tintVariant: rng(),
          });
        }
      }
    }

    // 3. Cliff Boulders (3x-6x scale) & Perched Pines framing both sinuous 14-28m Mountain Ranges
    for (const [borderIdx, ridgeFn] of [
      [1, (rx: number) => this.ridge1CenterZ(rx)] as const,
      [2, (rx: number) => this.ridge2CenterZ(rx)] as const,
    ]) {
      const zId: ZoneId = borderIdx === 1 ? 1 : 2;
      for (let x = -40; x <= WORLD_WIDTH + 40; x += 14.0) {
        if (Math.abs(x - 320) <= CHOKEPOINT_HALF_WIDTH + 2) continue;
        const rz = ridgeFn(x) + (rng() - 0.5) * 14.0;
        const h = this.getHeight(x, rz);
        const rKind: PropSpawnDef['kind'] = borderIdx === 1 ? (rng() < 0.5 ? 'rock1' : 'rock2') : 'rock3';
        this.cliffBoulders.push({
          x,
          y: h - 0.8,
          z: rz,
          scale: 3.0 + rng() * 2.8,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind: rKind,
        });
        if (rng() < 0.55) {
          const px = x + (rng() - 0.5) * 8;
          const pz = ridgeFn(x) + (rng() > 0.5 ? 11.5 : -11.5);
          this.cliffPines.push({
            x: px,
            y: this.getHeight(px, pz) - 0.15,
            z: pz,
            scale: 0.95 + rng() * 0.3,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind: borderIdx === 1 ? 'pine2' : 'dead1',
            tintVariant: rng(),
          });
        }
      }
    }

    // 4. Riverbank Stones & Shrubs along River 1 & River 2
    for (const [rId, riverFn] of [
      [1, (rx: number) => this.river1CenterZ(rx)] as const,
      [2, (rx: number) => this.river2CenterZ(rx)] as const,
    ]) {
      const zId: ZoneId = rId === 1 ? 1 : 2;
      for (let x = 16; x <= WORLD_WIDTH - 16; x += 16.0) {
        for (const side of [-1, 1]) {
          const px = x + (rng() - 0.5) * 7.0;
          const pz = riverFn(px) + side * (5.6 + rng() * 2.8);
          if (this.bridgeAt(px, pz) || this.getRoadBlend(px, pz) > 0.3) continue;
          const isBush = rId === 1 && rng() < 0.55;
          this.riverProps.push({
            x: px,
            y: this.getHeight(px, pz) - 0.06,
            z: pz,
            scale: isBush ? 0.95 + rng() * 0.3 : 1.0 + rng() * 0.6,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind: isBush ? 'bush' : rng() < 0.5 ? 'rock1' : 'rock2',
          });
        }
      }
    }

    // 5. General Wilderness Ground Scatter (Rocks, Berry Bushes, Spores)
    for (let z = 18; z < WORLD_DEPTH - 18; z += 18.0) {
      for (let x = 18; x < WORLD_WIDTH - 18; x += 18.0) {
        const px = x + (rng() - 0.5) * 7.5;
        const pz = z + (rng() - 0.5) * 7.5;
        if (this.isNearClearingOrRoad(px, pz) || this.riverInfoAt(px, pz).inRiver) continue;
        const w = this.getBiomeWeights(px, pz);
        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;
        if (rng() > 0.52) continue;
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
    if (!this.isSolidAt(rawX, rawZ, 0.8, { z1: true, z2: true })) return { x: rawX, z: rawZ };
    for (let r = 1; r <= 7; r++) {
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
    return { x: rawX, z: rawZ };
  }

  private buildEntities(): void {
    const raw: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Zone 1: 8 Tier 1 Mixed Packs
      { id: 'pat_z1_1', name: 'Risen Deserter Squad', displayLabel: 'Risen Deserter Squad · Tier 1', tier: 1, kind: 'romero', escortKind: 'zombiegirl', isBoss: false, homeX: 282, homeZ: 780, patrolRadius: 8, speed: 2.2 },
      { id: 'pat_z1_2', name: 'Blighted Thrall Pack', displayLabel: 'Blighted Thrall Pack · Tier 1', tier: 1, kind: 'zombiegirl', escortKind: 'romero', isBoss: false, homeX: 382, homeZ: 752, patrolRadius: 8, speed: 2.2 },
      { id: 'pat_z1_3', name: 'Spore-Wolf Pack', displayLabel: 'Spore-Wolf Pack · Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 214, homeZ: 724, patrolRadius: 9, speed: 2.8 },
      { id: 'pat_z1_4', name: 'Spore-Wolf Pack', displayLabel: 'Spore-Wolf Pack · Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 432, homeZ: 676, patrolRadius: 9, speed: 2.8 },
      { id: 'pat_z1_5', name: 'Risen Deserter Squad', displayLabel: 'Risen Deserter Squad · Tier 1', tier: 1, kind: 'romero', escortKind: 'wolf', isBoss: false, homeX: 244, homeZ: 636, patrolRadius: 8, speed: 2.2 },
      { id: 'pat_z1_6', name: 'Mire-Edge Stalkers', displayLabel: 'Mire-Edge Stalkers · Tier 1', tier: 1, kind: 'zombiegirl', escortKind: 'wolf', isBoss: false, homeX: 398, homeZ: 616, patrolRadius: 8, speed: 2.4 },
      { id: 'poi_z1_guard_a', name: 'Watchtower Deserters', displayLabel: 'Watchtower Deserters · Elite Tier 1', tier: 1, kind: 'romero', isBoss: false, homeX: 156, homeZ: 752, patrolRadius: 5, speed: 2.2 },
      { id: 'poi_z1_guard_b', name: 'Convoy Ravagers', displayLabel: 'Convoy Ravagers · Elite Tier 1', tier: 1, kind: 'wolf', isBoss: false, homeX: 482, homeZ: 642, patrolRadius: 5, speed: 2.8 },

      // Chokepoint 1 Gatekeeper (Bridge of Thorns, z=560) — Maw + Romero + Wolf
      { id: 'gk_z1_sovereign', name: 'The Mire-Tusk Sovereign', displayLabel: 'The Mire-Tusk Sovereign · Z1 Gatekeeper', tier: 1, isGatekeeper: 'z1', kind: 'boss_maw', escortKind: 'romero', secondaryEscortKind: 'wolf', isBoss: true, homeX: 320, homeZ: 568, patrolRadius: 1.8, speed: 1.4 },

      // Zone 2: 8 Tier 2 Mixed Packs
      { id: 'pat_z2_1', name: 'Mire Stalker Pack', displayLabel: 'Mire Stalker Pack · Tier 2', tier: 2, kind: 'drake', isBoss: false, homeX: 256, homeZ: 522, patrolRadius: 8, speed: 2.5 },
      { id: 'pat_z2_2', name: 'Spore-Host Swarm', displayLabel: 'Spore-Host Swarm · Tier 2', tier: 2, kind: 'parasite', isBoss: false, homeX: 390, homeZ: 506, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z2_3', name: 'Bog Hulker Pack', displayLabel: 'Bog Hulker Pack · Tier 2', tier: 2, kind: 'maynard', isBoss: false, homeX: 212, homeZ: 462, patrolRadius: 8, speed: 2.1 },
      { id: 'pat_z2_4', name: 'Rot-Mail Guard', displayLabel: 'Rot-Mail Guard · Tier 2', tier: 2, kind: 'brady', isBoss: false, homeX: 436, homeZ: 452, patrolRadius: 8, speed: 2.2 },
      { id: 'pat_z2_5', name: 'Mire Stalker Pack', displayLabel: 'Mire Stalker Pack · Tier 2', tier: 2, kind: 'drake', isBoss: false, homeX: 248, homeZ: 386, patrolRadius: 8, speed: 2.5 },
      { id: 'pat_z2_6', name: 'Spore-Host Swarm', displayLabel: 'Spore-Host Swarm · Tier 2', tier: 2, kind: 'parasite', isBoss: false, homeX: 388, homeZ: 362, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z2_7', name: 'Bog Hulker Pack', displayLabel: 'Bog Hulker Pack · Tier 2', tier: 2, kind: 'maynard', isBoss: false, homeX: 290, homeZ: 338, patrolRadius: 7, speed: 2.1 },
      { id: 'poi_z2_guard', name: 'Outpost Alchem-Guard', displayLabel: 'Outpost Alchem-Guard · Elite Tier 2', tier: 2, kind: 'brady', isBoss: false, homeX: 162, homeZ: 368, patrolRadius: 5, speed: 2.2 },

      // Chokepoint 2 Gatekeeper (Ash-Gate Crossing, z=280) — Warrok + Warzombie + Brady
      { id: 'gk_z2_warlord', name: 'The Cinder-Bound Warlord', displayLabel: 'The Cinder-Bound Warlord · Z2 Gatekeeper', tier: 2, isGatekeeper: 'z2', kind: 'boss_warrok', escortKind: 'warzombie', secondaryEscortKind: 'brady', isBoss: true, homeX: 320, homeZ: 288, patrolRadius: 1.8, speed: 1.5 },

      // Zone 3: 8 Tier 3 Mixed Packs + Final Boss
      { id: 'pat_z3_1', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 266, homeZ: 244, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z3_2', name: 'Ash-Engine Brute', displayLabel: 'Ash-Engine Brute · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 386, homeZ: 230, patrolRadius: 8, speed: 2.4 },
      { id: 'pat_z3_3', name: 'Rot-Mail Cohort', displayLabel: 'Rot-Mail Cohort · Tier 3', tier: 3, kind: 'brady', isBoss: false, homeX: 214, homeZ: 196, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z3_4', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 422, homeZ: 186, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z3_5', name: 'Ash-Engine Brute', displayLabel: 'Ash-Engine Brute · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 246, homeZ: 142, patrolRadius: 8, speed: 2.4 },
      { id: 'pat_z3_6', name: 'Bone Phalanx Squad', displayLabel: 'Bone Phalanx Squad · Tier 3', tier: 3, kind: 'skeletonzombie', isBoss: false, homeX: 392, homeZ: 130, patrolRadius: 8, speed: 2.3 },
      { id: 'pat_z3_7', name: 'Crater Honor Guard', displayLabel: 'Crater Honor Guard · Tier 3', tier: 3, kind: 'warzombie', isBoss: false, homeX: 280, homeZ: 96, patrolRadius: 7, speed: 2.4 },
      { id: 'poi_z3_guard', name: 'Battery Siege-Sentinel', displayLabel: 'Battery Siege-Sentinel · Elite Tier 3', tier: 3, kind: 'brady', isBoss: false, homeX: 468, homeZ: 162, patrolRadius: 5, speed: 2.3 },
      { id: 'boss_colossus', name: 'The Leaking Colossus', displayLabel: 'The Leaking Colossus · Final Boss', tier: 3, kind: 'boss_mutant', isBoss: true, homeX: BOSS_CRATER_POS.x, homeZ: BOSS_CRATER_POS.z, patrolRadius: 3.0, speed: 1.5 },
    ];

    for (const d of raw) {
      const snapped = d.isGatekeeper ? { x: d.homeX, z: d.homeZ } : this.snapToWalkable(d.homeX, d.homeZ);
      this.patrols.push({ ...d, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 3 Aggressive Night Stalker Packs (active 20:00-05:59)
    const rawStalkers: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      { id: 'stalker_1', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 1, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 288, homeZ: 790, patrolRadius: 12, speed: 4.0 },
      { id: 'stalker_2', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 2, kind: 'drake', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 356, homeZ: 742, patrolRadius: 12, speed: 4.0 },
      { id: 'stalker_3', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 2, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 280, homeZ: 502, patrolRadius: 14, speed: 4.1 },
    ];
    for (const s of rawStalkers) {
      const snapped = this.snapToWalkable(s.homeX, s.homeZ);
      this.nightStalkers.push({ ...s, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 8 Peaceful Z1 Wildlife (Stags & Foxes in Wild Groves)
    this.wildlife.push(
      { id: 'wild_stag_1', kind: 'stag', homeX: 220, homeZ: 788, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_2', kind: 'stag', homeX: 418, homeZ: 778, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_3', kind: 'stag', homeX: 196, homeZ: 644, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_stag_4', kind: 'stag', homeX: 438, homeZ: 652, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_fox_1', kind: 'fox', homeX: 244, homeZ: 744, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_2', kind: 'fox', homeX: 404, homeZ: 736, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_3', kind: 'fox', homeX: 432, homeZ: 604, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_4', kind: 'fox', homeX: 214, homeZ: 604, patrolRadius: 6, speed: 2.6 }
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
        Math.abs(px - GATE_POS.x) > 5.0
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
    return this.riverInfoAt(x, z).bankDist <= 3.8;
  }
}
