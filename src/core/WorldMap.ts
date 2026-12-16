import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';
import {
  ASHENFORD_BOUNDS,
  ASHENFORD_FACILITIES,
  ASHENFORD_FOOTPATHS,
  ASHENFORD_HOUSES,
  ASHENFORD_PLATEAU_Y,
  GATE_POS,
  START_POS,
  WELL_POS,
  isInsideAshenfordFootprint,
  isPointInsideHouse,
} from './ashenfordLayout.ts';

export { ASHENFORD_BOUNDS, ASHENFORD_PLATEAU_Y, GATE_POS, START_POS, WELL_POS };

export const WORLD_WIDTH = 800; // Playable x in [0, 800] meters
export const WORLD_DEPTH = 1120; // Playable z in [0, 1120] meters, North = -Z
export const SKIRT_SIZE = 80; // Endless Horizon Vista Skirt on all 4 sides
export const TERRAIN_WIDTH = WORLD_WIDTH + SKIRT_SIZE * 2; // 960m (-80..880)
export const TERRAIN_DEPTH = WORLD_DEPTH + SKIRT_SIZE * 2; // 1280m (-80..1200)

export const NAV_CELL_SIZE = 4; // 4m resolution -> 200x280 = 56,000 cells
export const NAV_COLS = WORLD_WIDTH / NAV_CELL_SIZE; // 200
export const NAV_ROWS = WORLD_DEPTH / NAV_CELL_SIZE; // 280

export const WATER_LEVEL = -0.35;
export const SWAMP_WATER_LEVEL = 0.34;
export const OUTPOST_POS = { x: 450, z: 555 } as const;
export const SWAMP_BASIN_CENTER = { x: 444.5, z: 556.5 } as const;

export const CAPITAL_SIGNPOST_POS = { x: 215, z: 936 } as const;
export const CAPITAL_BARRICADE_POS = { x: 148, z: 928 } as const;
export const BROKEN_BRIDGE_POS = { x: 510, z: 920 } as const;
export const WEST_BRIDGE_POS = { x: 190, z: 810 } as const;
export const WAYSTATION_1_POS = { x: 514, z: 732 } as const;
export const CHOKEPOINT_1_POS = { x: 670, z: 660 } as const;

export const Z2_BRIDGE_POS = { x: 485, z: 470 } as const;
export const WAYSTATION_2_POS = { x: 354, z: 413 } as const;
export const CHOKEPOINT_2_POS = { x: 140, z: 360 } as const;

export const BOSS_CRATER_POS = { x: 535, z: 105 } as const;
export const CHOKEPOINT_HALF_WIDTH = 6.5;

export const ZONE_1_MIN_Z = 660;
export const ZONE_2_MIN_Z = 360;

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
  yaw: number;
  broken?: boolean;
}

export interface BridgeEndpointInfo {
  tangent: { x: number; z: number };
  normal: { x: number; z: number };
  southEnd: { x: number; z: number };
  northEnd: { x: number; z: number };
  deckEndY: number;
}

export function evalBridgeDeckY(b: Pick<RiverBridgeDef, 'halfLength' | 'broken'>, along: number): number {
  const t = clamp(along / Math.max(0.001, b.halfLength), -1, 1);
  const crown = b.broken ? 0.52 : 0.78;
  return 0.58 + Math.cos(t * Math.PI * 0.5) * crown;
}

export function getBridgeEndpoints(b: RiverBridgeDef): BridgeEndpointInfo {
  const tx = Math.sin(b.yaw);
  const tz = Math.cos(b.yaw);
  const nx = Math.cos(b.yaw);
  const nz = -Math.sin(b.yaw);
  return {
    tangent: { x: tx, z: tz },
    normal: { x: nx, z: nz },
    southEnd: { x: b.x + tx * b.halfLength, z: b.z + tz * b.halfLength },
    northEnd: { x: b.x - tx * b.halfLength, z: b.z - tz * b.halfLength },
    deckEndY: evalBridgeDeckY(b, b.halfLength),
  };
}

export interface TreeSpawnDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  zone: ZoneId;
  kind: 'pine1' | 'pine2' | 'common1' | 'common2' | 'twisted1' | 'dead1' | 'dead2';
  tintVariant: number;
}

export interface PropSpawnDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  zone: ZoneId;
  kind:
    | 'bush'
    | 'rock1'
    | 'rock2'
    | 'rock3'
    | 'mushroom'
    | 'foliage_bush'
    | 'foliage_wildflowers'
    | 'mush_amethyst'
    | 'mush_conk'
    | 'mush_bolete'
    | 'mush_agaric'
    | 'mush_inky';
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
  zone: ZoneId;
  discovered: boolean;
  looted?: boolean;
  kind: 'watchtower' | 'convoy' | 'outpost' | 'battery';
}

export interface BlightLairDef {
  id: string;
  name: string;
  zone: ZoneId;
  x: number;
  z: number;
  members: MonsterArchetype[];
  silverReward: number;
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

function evalCatmullRomZ(x: number, pts: ReadonlyArray<readonly [number, number]>): number {
  if (x <= pts[0][0]) {
    const slope = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0]);
    return pts[0][1] + (x - pts[0][0]) * slope;
  }
  const last = pts.length - 1;
  if (x >= pts[last][0]) {
    const slope = (pts[last][1] - pts[last - 1][1]) / (pts[last][0] - pts[last - 1][0]);
    return pts[last][1] + (x - pts[last][0]) * slope;
  }
  let seg = 0;
  for (let i = 0; i < last; i++) {
    if (x >= pts[i][0] && x <= pts[i + 1][0]) {
      seg = i;
      break;
    }
  }
  const p0 = pts[Math.max(0, seg - 1)];
  const p1 = pts[seg];
  const p2 = pts[seg + 1];
  const p3 = pts[Math.min(last, seg + 2)];
  const t = (x - p1[0]) / Math.max(0.001, p2[0] - p1[0]);
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
  );
}

const RIVER1_PTS: ReadonlyArray<readonly [number, number]> = [
  [-80, 682],
  [0, 720],
  [190, 810],
  [510, 920],
  [700, 1120],
  [880, 1210],
];

const RIVER2_PTS: ReadonlyArray<readonly [number, number]> = [
  [-80, 632],
  [0, 610],
  [280, 540],
  [485, 470],
  [800, 380],
  [880, 357],
];

function evalCatmullRomSlope(x: number, pts: ReadonlyArray<readonly [number, number]>): number {
  return (evalCatmullRomZ(x + 1.5, pts) - evalCatmullRomZ(x - 1.5, pts)) / 3.0;
}

function bridgeTangentPin(
  center: { x: number; z: number },
  riverPts: ReadonlyArray<readonly [number, number]>,
  alongM: number
): readonly [number, number] {
  const yaw = Math.atan2(-evalCatmullRomSlope(center.x, riverPts), 1);
  return [
    Number((center.x + Math.sin(yaw) * alongM).toFixed(2)),
    Number((center.z + Math.cos(yaw) * alongM).toFixed(2)),
  ];
}

const BROKEN_HL = 10.2;
const WEST_HL = 10.5;
const Z2_HL = 10.5;

const BROKEN_SOUTH_APR = bridgeTangentPin(BROKEN_BRIDGE_POS, RIVER1_PTS, BROKEN_HL + 7.5);
const BROKEN_SOUTH_END = bridgeTangentPin(BROKEN_BRIDGE_POS, RIVER1_PTS, BROKEN_HL);
const BROKEN_NORTH_END = bridgeTangentPin(BROKEN_BRIDGE_POS, RIVER1_PTS, -BROKEN_HL);
const BROKEN_NORTH_APR = bridgeTangentPin(BROKEN_BRIDGE_POS, RIVER1_PTS, -(BROKEN_HL + 7.5));

const WEST_SOUTH_APR = bridgeTangentPin(WEST_BRIDGE_POS, RIVER1_PTS, WEST_HL + 8.0);
const WEST_SOUTH_END = bridgeTangentPin(WEST_BRIDGE_POS, RIVER1_PTS, WEST_HL);
const WEST_NORTH_END = bridgeTangentPin(WEST_BRIDGE_POS, RIVER1_PTS, -WEST_HL);
const WEST_NORTH_APR = bridgeTangentPin(WEST_BRIDGE_POS, RIVER1_PTS, -(WEST_HL + 8.0));

const Z2_SOUTH_APR = bridgeTangentPin(Z2_BRIDGE_POS, RIVER2_PTS, Z2_HL + 8.0);
const Z2_SOUTH_END = bridgeTangentPin(Z2_BRIDGE_POS, RIVER2_PTS, Z2_HL);
const Z2_NORTH_END = bridgeTangentPin(Z2_BRIDGE_POS, RIVER2_PTS, -Z2_HL);
const Z2_NORTH_APR = bridgeTangentPin(Z2_BRIDGE_POS, RIVER2_PTS, -(Z2_HL + 8.0));

type RoadPolyline = ReadonlyArray<readonly [number, number]>;

function sampleCatmullRomPolyline(pts: RoadPolyline, subdivisions = 5): Array<readonly [number, number]> {
  if (pts.length <= 2) return [...pts];
  const out: Array<readonly [number, number]> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const z =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, z]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const RAW_ROAD_POLYLINES: readonly RoadPolyline[] = [
  // Ashenford Gate -> Start -> Organic Forecourt Curve
  [
    [GATE_POS.x, GATE_POS.z + 2],
    [START_POS.x, START_POS.z],
    [393, 954],
  ],
  // Organic NE Branch -> Authoritative Broken Bridge (510, 920) -> Curves cleanly South/East of Ruined Watchtower -> North Highway
  [
    [404, 956],
    [448, 944],
    [486, 938],
    BROKEN_SOUTH_APR,
    BROKEN_SOUTH_END,
    [BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z],
    BROKEN_NORTH_END,
    BROKEN_NORTH_APR,
    [522.0, 888.0],
    [520.5, 842.0],
    [516.5, 792.0],
    [522.0, 748.0],
  ],
  // Organic SW Story Trail: Curves organically west toward Valenhold Capital Cutoff
  [
    [362, 938],
    [324, 946],
    [276, 942],
    [CAPITAL_SIGNPOST_POS.x, CAPITAL_SIGNPOST_POS.z],
    [CAPITAL_BARRICADE_POS.x, CAPITAL_BARRICADE_POS.z],
    [42, 920],
  ],
  // Organic NW Z1 Highway: Forecourt -> Curved Valley Road -> Authoritative West Bridge (190, 810) -> Roadside Pocket -> Chokepoint 1
  [
    [393, 954],
    [362, 938],
    [308, 908],
    [232, 858],
    WEST_SOUTH_APR,
    WEST_SOUTH_END,
    [WEST_BRIDGE_POS.x, WEST_BRIDGE_POS.z],
    WEST_NORTH_END,
    WEST_NORTH_APR,
    [182, 766],
    [268, 756],
    [404, 772],
    [522, 748],
    [614, 714],
    [666, 680],
    [CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z],
  ],
  // Short entrance driveway spur -> Waystation 1 (South entrance)
  [
    [522, 748],
    [WAYSTATION_1_POS.x, WAYSTATION_1_POS.z + 6],
    [WAYSTATION_1_POS.x, WAYSTATION_1_POS.z],
  ],
  // Z1 Spur -> Overgrown Supply Convoy
  [
    [182, 766],
    [182, 728],
    [195, 700],
  ],
  // Z2 Reverse Diagonal Highway: Chokepoint 1 -> Authoritative Z2 Bridge (485, 470) -> Roadside Pocket -> Chokepoint 2
  [
    [CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z],
    [626, 594],
    [544, 524],
    [504, 498],
    Z2_SOUTH_APR,
    Z2_SOUTH_END,
    [Z2_BRIDGE_POS.x, Z2_BRIDGE_POS.z],
    Z2_NORTH_END,
    Z2_NORTH_APR,
    [442, 444],
    [348, 430],
    [238, 412],
    [146, 378],
    [CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z],
  ],
  // Short entrance driveway spur -> Waystation 2 (South entrance)
  [
    [348, 430],
    [WAYSTATION_2_POS.x, WAYSTATION_2_POS.z + 6],
    [WAYSTATION_2_POS.x, WAYSTATION_2_POS.z],
  ],
  // Z2 Spur -> Dry Sunken Alchemy Outpost East Causeway (stops cleanly on dry bank outside swamp basin)
  [
    [544, 524],
    [498, 541],
    [466, 546],
  ],
  // Z3 Ash Scar Highway: Chokepoint 2 -> Shattered Siege Battery -> Boss Crater SW Breach
  [
    [CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z],
    [174, 290],
    [256, 204],
    [388, 152],
    [BOSS_CRATER_POS.x, BOSS_CRATER_POS.z],
  ],
];

const SMOOTH_ROAD_POLYLINES: readonly RoadPolyline[] = RAW_ROAD_POLYLINES.map((p) =>
  sampleCatmullRomPolyline(p, 8)
);

export function getMainRoadPolylines(): ReadonlyArray<ReadonlyArray<readonly [number, number]>> {
  return SMOOTH_ROAD_POLYLINES;
}

export class WorldMap {
  public readonly solidGrid = new Uint8Array(NAV_COLS * NAV_ROWS);
  public readonly terrainGrid: TerrainType[] = new Array(NAV_COLS * NAV_ROWS);
  public readonly bridges: RiverBridgeDef[] = [];
  public readonly pois: PoiDef[] = [];
  public readonly blightLairs: BlightLairDef[] = [];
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
  private readonly grassBoostGrid = new Uint8Array(100 * 140);

  constructor(seed = 20261206) {
    this.noiseH = createNoise2D(createMulberry32(seed));
    this.noiseB = createNoise2D(createMulberry32(seed + 1337));
    this.noiseC = createNoise2D(createMulberry32(seed + 7919));

    this.buildPois();
    this.buildBridges();
    this.buildVillageColliders();
    this.buildSalvageCaches();
    this.buildNavCells();
    this.buildBlightLairs();
    this.buildTreesAndProps();
    this.buildEntities();
  }

  public river1CenterZ(x: number): number {
    const base = evalCatmullRomZ(x, RIVER1_PTS);
    const bridgePin =
      1 -
      Math.exp(-Math.pow((x - WEST_BRIDGE_POS.x) / 28, 2)) -
      Math.exp(-Math.pow((x - BROKEN_BRIDGE_POS.x) / 28, 2));
    return base + this.noiseB(x * 0.008, 1.4) * 3.5 * clamp(bridgePin, 0, 1);
  }

  public river1Slope(x: number): number {
    return (this.river1CenterZ(x + 1.5) - this.river1CenterZ(x - 1.5)) / 3.0;
  }

  public river2CenterZ(x: number): number {
    const base = evalCatmullRomZ(x, RIVER2_PTS);
    const bridgePin = 1 - Math.exp(-Math.pow((x - Z2_BRIDGE_POS.x) / 28, 2));
    return base + this.noiseB(x * 0.008, 6.2) * 3.2 * clamp(bridgePin, 0, 1);
  }

  public river2Slope(x: number): number {
    return (this.river2CenterZ(x + 1.5) - this.river2CenterZ(x - 1.5)) / 3.0;
  }

  /**
   * Organic sinuous Z1->Z2 mountain spine passing through Chokepoint 1 (670, 660).
   */
  public ridge1CenterZ(x: number): number {
    const passPull = Math.exp(-Math.pow((x - CHOKEPOINT_1_POS.x) / 42, 2));
    const westClear = smoothstep(320, 120, x) * 18.0; // Stay well north of Overgrown Convoy (195, 700)
    const meander =
      Math.sin(x * 0.0115) * 15.0 +
      Math.sin(x * 0.027 + 0.8) * 6.5 +
      this.noiseB(x * 0.007, 3.2) * 7.0 -
      westClear;
    return ZONE_1_MIN_Z + meander * (1 - passPull);
  }

  /**
   * Organic sinuous Z2->Z3 mountain spine passing through Chokepoint 2 (140, 360).
   */
  public ridge2CenterZ(x: number): number {
    const passPull = Math.exp(-Math.pow((x - CHOKEPOINT_2_POS.x) / 42, 2));
    const meander =
      Math.cos(x * 0.011 + 0.5) * 15.5 +
      Math.sin(x * 0.026 - 0.6) * 6.5 +
      this.noiseB(x * 0.007, 7.9) * 7.0;
    return ZONE_2_MIN_Z + meander * (1 - passPull);
  }

  public isChokepointRidgeAt(x: number, z: number): boolean {
    if (Math.abs(x - CHOKEPOINT_1_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge1CenterZ(x)) <= 9.0) {
      return true;
    }
    if (Math.abs(x - CHOKEPOINT_2_POS.x) > CHOKEPOINT_HALF_WIDTH && Math.abs(z - this.ridge2CenterZ(x)) <= 9.0) {
      return true;
    }
    // Northern Frontier enemy kingdom mountains (z < 26)
    if (z < 26 + this.noiseB(x * 0.012, 11.4) * 5.0) {
      return true;
    }
    return false;
  }

  public riverInfoAt(x: number, z: number): { inRiver: boolean; bankDist: number; depthFactor: number } {
    const r1Z = this.river1CenterZ(x);
    const s1 = this.river1Slope(x);
    const d1 = Math.abs(z - r1Z) / Math.hypot(1, s1);
    const half1 = 5.2;
    if (d1 < half1) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d1 / half1, 0, 1) };
    }

    const r2Z = this.river2CenterZ(x);
    const s2 = this.river2Slope(x);
    const d2 = Math.abs(z - r2Z) / Math.hypot(1, s2);
    const half2 = 5.2;
    if (d2 < half2) {
      return { inRiver: true, bankDist: 0, depthFactor: clamp(1 - d2 / half2, 0, 1) };
    }

    return { inRiver: false, bankDist: Math.min(d1 - half1, d2 - half2), depthFactor: 0 };
  }

  public toBridgeLocal(x: number, z: number, b: RiverBridgeDef): { across: number; along: number } {
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    return {
      across: dx * c - dz * s,
      along: dx * s + dz * c,
    };
  }

  public bridgeAt(x: number, z: number): RiverBridgeDef | null {
    for (const b of this.bridges) {
      const loc = this.toBridgeLocal(x, z, b);
      if (Math.abs(loc.across) <= b.halfWidth && Math.abs(loc.along) <= b.halfLength) {
        return b;
      }
    }
    return null;
  }

  public clampBridgeLateral(x: number, z: number): { x: number; z: number } {
    const b = this.bridgeAt(x, z);
    if (!b) return { x, z };
    const loc = this.toBridgeLocal(x, z, b);
    const maxLat = b.broken ? 2.6 : 3.0;
    if (Math.abs(loc.along) > b.halfLength - 0.8 || Math.abs(loc.across) <= maxLat) {
      return { x, z };
    }
    const clampedAcross = clamp(loc.across, -maxLat, maxLat);
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    return {
      x: b.x + clampedAcross * c + loc.along * s,
      z: b.z - clampedAcross * s + loc.along * c,
    };
  }

  private minDistToSmoothRoads(x: number, z: number): number {
    let bestSq = Infinity;
    for (const poly of SMOOTH_ROAD_POLYLINES) {
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i];
        const b = poly[i + 1];
        const dSq = distToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
        if (dSq < bestSq) bestSq = dSq;
      }
    }
    return Math.sqrt(bestSq);
  }

  public getDistanceToRoadM(x: number, z: number): number {
    return this.minDistToSmoothRoads(x, z);
  }

  public getWaystationDirtBlend(x: number, z: number): number {
    const d1 = Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z);
    const d2 = Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z);
    return 1 - smoothstep(7.2, 12.0, Math.min(d1, d2));
  }

  public getRoadShoulderBlend(x: number, z: number): number {
    if (x < 4 || x > WORLD_WIDTH - 4 || z < 4 || z > WORLD_DEPTH - 4) return 0;
    const d = this.minDistToSmoothRoads(x, z);
    let blend = 1 - smoothstep(2.6, 12.0, d);
    for (const b of this.bridges) {
      const loc = this.toBridgeLocal(x, z, b);
      const absAlong = Math.abs(loc.along);
      if (absAlong >= b.halfLength - 1.5 && absAlong <= b.halfLength + 10.5) {
        const acrossW = 1 - smoothstep(3.2, 8.8, Math.abs(loc.across));
        const alongW = 1 - smoothstep(b.halfLength + 3.0, b.halfLength + 10.5, absAlong);
        blend = Math.max(blend, acrossW * alongW * 0.92);
      }
    }
    return blend;
  }

  public getRoadBlend(x: number, z: number): number {
    if (x < 6 || x > WORLD_WIDTH - 6 || z < 6 || z > WORLD_DEPTH - 6) return 0;
    const d = this.minDistToSmoothRoads(x, z);
    let blend = 1 - smoothstep(2.4, 5.2, d);

    for (const b of this.bridges) {
      const loc = this.toBridgeLocal(x, z, b);
      const absAlong = Math.abs(loc.along);
      if (absAlong >= b.halfLength - 1.5 && absAlong <= b.halfLength + 8.5) {
        const acrossW = 1 - smoothstep(2.6, 4.9, Math.abs(loc.across));
        const alongW = 1 - smoothstep(b.halfLength + 2.5, b.halfLength + 8.5, absAlong);
        blend = Math.max(blend, acrossW * alongW * 0.94);
      }
    }
    return blend;
  }

  /**
   * Organic narrow cobblestone lanes + 2.5m connecting footpaths to house doors & facilities.
   */
  public getCobbleWeight(x: number, z: number): number {
    if (
      x < ASHENFORD_BOUNDS.minX + 1.5 ||
      x > ASHENFORD_BOUNDS.maxX - 1.5 ||
      z < ASHENFORD_BOUNDS.minZ - 14.0 ||
      z > ASHENFORD_BOUNDS.maxZ - 1.5
    ) {
      return 0;
    }

    // Extend cobble road smoothly through North Gate threshold (z = 968..982) + organic multi-lobed central plaza
    const gateApproachFade = smoothstep(967.0, 974.5, z);
    const warp = this.noiseC(x * 0.11, z * 0.11) * 1.95;
    const warpFine = this.noiseC(x * 0.24, z * 0.24) * 0.85;
    // Irregular multi-lobed central plaza surrounding WELL_POS (400, 1014): wider W/NW Market flank + SE spur, NOT a stiff box
    const dxPlaza = x - WELL_POS.x;
    const dzPlaza = (z - WELL_POS.z) * 1.12;
    const plazaD = Math.hypot(dxPlaza, dzPlaza) + warp + warpFine;
    let cob = 1 - smoothstep(10.6, 15.2, plazaD);
    // NW Market District cobble apron flanking central plaza (x: 386..399, z: 1003..1020)
    const mktDist = Math.hypot((x - 391.5) * 0.88, (z - 1011.0) * 1.05) + warp * 0.65;
    cob = Math.max(cob, (1 - smoothstep(5.4, 8.8, mktDist)) * 0.92);

    // Forecourt & North Gate -> Market Well cobbled avenue (~6-8m wide inside forecourt, tapering to 5.4m north of gate)
    if (z >= 967 && z <= 1018) {
      const cx = z < 980 ? 400 : 400 + Math.sin((z - 980) * 0.10) * 2.2;
      const inForecourt = smoothstep(979.0, 983.0, z) * (1 - smoothstep(997.0, 1004.0, z));
      const dGate = Math.abs(x - cx) + warp * 0.34;
      const innerHalf = 2.6 + inForecourt * 1.7;
      const outerHalf = 4.2 + inForecourt * 2.2;
      cob = Math.max(cob, 1 - smoothstep(innerHalf, outerHalf, dGate));
    }

    // Branching worn cobble feeders toward West Apothecary lane, East Blacksmith/Stables lane & South Residential row
    if (x >= 364 && x <= 402 && z >= 1004 && z <= 1030) {
      const cz = 1014 + Math.sin((400 - x) * 0.085) * 4.2;
      const dW = Math.abs(z - cz) + warp * 0.32;
      cob = Math.max(cob, (1 - smoothstep(2.1, 3.8, dW)) * 0.86);
    }
    if (x >= 398 && x <= 438 && z >= 999 && z <= 1028) {
      const cz = 1014 - Math.sin((x - 400) * 0.082) * 3.4;
      const dE = Math.abs(z - cz) + warp * 0.32;
      cob = Math.max(cob, (1 - smoothstep(2.1, 3.8, dE)) * 0.86);
    }
    if (z >= 1012 && z <= 1041 && x >= 386 && x <= 415) {
      const cx = 400 - Math.sin((z - 1014) * 0.12) * 2.5;
      const dS = Math.abs(x - cx) + warp * 0.35;
      cob = Math.max(cob, (1 - smoothstep(1.7, 3.2, dS)) * 0.78);
    }

    return clamp(cob * gateApproachFade, 0, 1);
  }

  /**
   * Worn packed-dirt lanes inside Ashenford connecting plaza & main road to houses, Blacksmith, Apothecary, and Stables.
   */
  public getCourtyardDirtWeight(x: number, z: number): number {
    // Exterior NE North Gate Paddock earth patch so fence posts sit firmly in mud/earth
    if (x >= 415.0 && x <= 426.5 && z >= 969.5 && z <= 979.2) {
      const dx = Math.abs(x - 420.5) / 5.5;
      const dz = Math.abs(z - 974.2) / 4.4;
      const padDist = Math.hypot(dx, dz);
      return clamp((1 - smoothstep(0.55, 1.05, padDist)) * 0.85, 0, 1);
    }
    if (
      x < ASHENFORD_BOUNDS.minX + 1.5 ||
      x > ASHENFORD_BOUNDS.maxX - 1.5 ||
      z < ASHENFORD_BOUNDS.minZ + 1.0 ||
      z > ASHENFORD_BOUNDS.maxZ - 1.5
    ) {
      return 0;
    }

    const warp = this.noiseC(x * 0.13, z * 0.13) * 0.85;
    let dirt = 0;

    if (x >= 360 && x <= 402 && z >= 1004 && z <= 1032) {
      const cz = 1014 + Math.sin((400 - x) * 0.09) * 4.2;
      const dW = Math.abs(z - cz) + warp * 0.35;
      dirt = Math.max(dirt, (1 - smoothstep(1.7, 3.2, dW)) * 0.92);
    }
    if (x >= 398 && x <= 444 && z >= 998 && z <= 1030) {
      const cz = 1014 - Math.sin((x - 400) * 0.085) * 3.1;
      const dE = Math.abs(z - cz) + warp * 0.35;
      dirt = Math.max(dirt, (1 - smoothstep(1.7, 3.2, dE)) * 0.92);
    }
    if (z >= 1012 && z <= 1042 && x >= 384 && x <= 416) {
      const cx = 400 - Math.sin((z - 1014) * 0.12) * 2.7;
      const dS = Math.abs(x - cx) + warp * 0.35;
      dirt = Math.max(dirt, (1 - smoothstep(1.6, 3.0, dS)) * 0.88);
    }

    for (const [x0, z0, x1, z1] of ASHENFORD_FOOTPATHS) {
      const dPath = Math.sqrt(distToSegmentSq(x, z, x0, z0, x1, z1)) + warp * 0.2;
      dirt = Math.max(dirt, (1 - smoothstep(1.25, 2.35, dPath)) * 0.92);
    }

    for (const f of ASHENFORD_FACILITIES) {
      const df = Math.hypot(x - f.cx, z - f.cz) + warp * 0.28;
      dirt = Math.max(dirt, (1 - smoothstep(3.2, 7.6, df)) * 0.94);
    }

    // Packed damp courtyard earth around Ashenford yards/houses (grass reserved strictly along wall footings & shade-tree plots)
    const wallMarginX = Math.min(x - ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxX - x);
    const wallMarginZ = Math.min(z - ASHENFORD_BOUNDS.minZ, ASHENFORD_BOUNDS.maxZ - z);
    const wallClear = Math.min(wallMarginX, wallMarginZ) + warp * 0.6;
    const courtyardMask = smoothstep(2.6, 7.2, wallClear);
    const organicPatch = clamp(0.68 + this.noiseC(x * 0.085, z * 0.085) * 0.24, 0.45, 0.92);
    dirt = Math.max(dirt, courtyardMask * organicPatch);

    return clamp(dirt, 0, 1);
  }

  public getBiomeWeights(x: number, z: number): BiomeWeights {
    const warp = this.noiseB(x * 0.0085, z * 0.0085) * 20.0;
    const wz = z + warp;

    const toZ2 = smoothstep(ZONE_1_MIN_Z + 16, ZONE_1_MIN_Z - 16, wz);
    const toZ3 = smoothstep(ZONE_2_MIN_Z + 16, ZONE_2_MIN_Z - 16, wz);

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
      1 - smoothstep(22, 44, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => 1 - smoothstep(7, 15, Math.hypot(x - p.x, z - p.z)))
    );

    const rawMud = smoothstep(0.32, 0.60, this.noiseH(x * 0.018 + 14, z * 0.018) + z2 * 0.16);
    const rawSpore = z < 690 ? smoothstep(0.36, 0.62, this.noiseC(x * 0.020 + 31, z * 0.020) + z2 * 0.18) : 0;

    return {
      z1,
      z2,
      z3,
      mud: rawMud * (1 - road * 0.92) * (1 - landmarkMask),
      spore: rawSpore * (1 - road * 0.85) * (1 - landmarkMask),
    };
  }

  public getHeight(x: number, z: number): number {
    const rInfo = this.riverInfoAt(x, z);
    if (rInfo.inRiver) {
      return WATER_LEVEL - 0.25 - rInfo.depthFactor * 1.35;
    }

    const r1Z = this.river1CenterZ(x);
    const r2Z = this.river2CenterZ(x);
    const d1 = Math.abs(z - r1Z) / Math.hypot(1, this.river1Slope(x)) - 5.2;
    const d2 = Math.abs(z - r2Z) / Math.hypot(1, this.river2Slope(x)) - 5.2;
    const bankDist = Math.min(d1, d2);

    const fxDist = Math.max(ASHENFORD_BOUNDS.minX - x, x - ASHENFORD_BOUNDS.maxX, 0);
    const fzDist = Math.max(ASHENFORD_BOUNDS.minZ - z, z - ASHENFORD_BOUNDS.maxZ, 0);
    const fortDist = Math.hypot(fxDist, fzDist);
    const fortMask = 1 - smoothstep(0.5, 12.0, fortDist);

    const valleyWall = Math.pow(clamp(Math.abs(x - 400) / 365, 0, 1), 1.8) * 9.0;
    const ridgeNoise =
      this.noiseH(x * 0.008, z * 0.008) * 2.2 +
      this.noiseC(x * 0.022 + 8, z * 0.022) * 0.55;
    let hill = 0.65 + valleyWall + Math.max(-0.3, ridgeNoise);

    // Off-center Sinuous Z1->Z2 & Z2->Z3 Mountain Ranges (14-28m tall)
    const passDist1 = Math.abs(x - CHOKEPOINT_1_POS.x);
    const passOpen1 = smoothstep(CHOKEPOINT_HALF_WIDTH - 0.5, CHOKEPOINT_HALF_WIDTH + 10.5, passDist1);
    const spur1 = Math.sin(x * 0.05) * 5.5 + this.noiseC(x * 0.02, 2.3) * 6.0;
    const rd1 = Math.abs(z - (this.ridge1CenterZ(x) + spur1 * 0.42));
    const core1 = 1 - smoothstep(3.5, 22.0, rd1);
    const foot1 = (1 - smoothstep(14.0, 36.0, rd1)) * 0.34;
    const peakShape1 = 15.0 + Math.abs(this.noiseH(x * 0.034, z * 0.034 + 1.2)) * 13.0;
    const ridgeLift1 = Math.max(core1, foot1) * passOpen1 * peakShape1;

    const passDist2 = Math.abs(x - CHOKEPOINT_2_POS.x);
    const passOpen2 = smoothstep(CHOKEPOINT_HALF_WIDTH - 0.5, CHOKEPOINT_HALF_WIDTH + 10.5, passDist2);
    const spur2 = Math.cos(x * 0.048 + 0.4) * 5.5 + this.noiseC(x * 0.02, 6.1) * 6.0;
    const rd2 = Math.abs(z - (this.ridge2CenterZ(x) + spur2 * 0.42));
    const core2 = 1 - smoothstep(3.5, 22.0, rd2);
    const foot2 = (1 - smoothstep(14.0, 36.0, rd2)) * 0.34;
    const peakShape2 = 15.5 + Math.abs(this.noiseH(x * 0.034 + 4.0, z * 0.034)) * 13.0;
    const ridgeLift2 = Math.max(core2, foot2) * passOpen2 * peakShape2;

    // Northern Frontier mountains framing Enemy Kingdom north of z=36
    const northRamp = smoothstep(42, -10, z) * (12.0 + Math.abs(this.noiseH(x * 0.03, z * 0.03)) * 10.0);

    hill += ridgeLift1 + ridgeLift2 + northRamp;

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
    const roadShoulder = this.getRoadShoulderBlend(x, z);
    const clearingMask = Math.max(
      roadShoulder * 0.88,
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z)),
      1 - smoothstep(8, 16, Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z)),
      1 - smoothstep(7, 13, Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z)),
      1 - smoothstep(7, 13, Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z)),
      1 - smoothstep(28, 48, Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z)),
      ...this.pois.map((p) => (1 - smoothstep(7, 14, Math.hypot(x - p.x, z - p.z))) * 0.9)
    );
    hill = hill * (1 - clearingMask * 0.72) + 0.52 * (clearingMask * 0.72);
    hill -= roadMask * 0.04;

    if (bankDist < 6.5) {
      const shoreT = smoothstep(0, 6.5, bankDist);
      hill = (WATER_LEVEL + 0.28) * (1 - shoreT) + hill * shoreT;
    }

    for (const b of this.bridges) {
      const loc = this.toBridgeLocal(x, z, b);
      const absAcross = Math.abs(loc.across);
      const absAlong = Math.abs(loc.along);
      if (absAcross <= 8.2 && absAlong >= b.halfLength - 1.2 && absAlong <= b.halfLength + 9.0) {
        const acrossW = 1 - smoothstep(3.8, 8.2, absAcross);
        const alongW = 1 - smoothstep(b.halfLength + 1.2, b.halfLength + 9.0, absAlong);
        const approachW = acrossW * alongW;
        hill = hill * (1 - approachW) + 0.54 * approachW;
      }
      if (absAcross <= 5.8 && absAlong <= b.halfLength - 1.4) {
        const acrossCarve = 1 - smoothstep(3.8, 5.8, absAcross);
        const alongCarve = 1 - smoothstep(b.halfLength - 3.0, b.halfLength - 1.4, absAlong);
        const targetBed = Math.min(hill - 0.35, WATER_LEVEL - 0.98);
        hill = hill * (1 - acrossCarve * alongCarve) + targetBed * (acrossCarve * alongCarve);
      }
    }

    // 2x Enlarged Volcanic Boss Crater (535, 105): -4.2m sunken walkable basin ringed by +4.4m jagged basalt rim with SW road breach
    const bcDx = x - BOSS_CRATER_POS.x;
    const bcDz = z - BOSS_CRATER_POS.z;
    const bcD = Math.hypot(bcDx, bcDz);
    if (bcD < 52.0) {
      const ang = Math.atan2(bcDz, bcDx);
      const swRoadAng = Math.atan2(148 - BOSS_CRATER_POS.z, 395 - BOSS_CRATER_POS.x);
      let dAng = Math.abs(ang - swRoadAng);
      if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
      const breachMask = 1 - smoothstep(0.20, 0.56, dAng);
      const bowl = -4.2 * (1 - smoothstep(14.0, 29.0, bcD));
      const jag = 0.72 + 0.28 * Math.sin(ang * 7.0 + this.noiseC(x * 0.12, z * 0.12) * 3.0);
      const rim = (1 - smoothstep(0, 12.5, Math.abs(bcD - 34.5))) * 4.4 * jag * (1 - breachMask * 0.94);
      hill += bowl + rim;
    }

    // 2x Expanded Sunken Alchemy Outpost sculpted mud basin (y ~ -1.15m floor -> distinct 1.7-1.9m sunken bowl beneath 0.34m water, while Tamsin camp (466.5, 538.5) & East road stay dry)
    const swDx = x - SWAMP_BASIN_CENTER.x;
    const swDz = z - SWAMP_BASIN_CENTER.z;
    const swD = Math.hypot(swDx, swDz);
    if (swD < 28.0) {
      const basinMask = 1 - smoothstep(11.5, 27.0, swD);
      const tamsinDryPad = 1 - smoothstep(7.2, 12.2, Math.hypot(x - 466.5, z - 538.5));
      const eastRoadPad = smoothstep(459.5, 466.0, x) * (1 - smoothstep(4.5, 9.0, Math.abs(z - 550.0)));
      const effectiveSink = basinMask * Math.max(0, 1 - Math.max(tamsinDryPad, eastRoadPad));
      hill = hill * (1 - effectiveSink * 0.96) - 1.15 * (effectiveSink * 0.96);
    }

    // Ruined Watchtower sits proudly on a raised bluff overlook (y ~ 1.65m)
    const wtD = Math.hypot(x - 505, z - 882);
    if (wtD < 14) {
      hill = Math.max(hill, 1.55 * (1 - smoothstep(6, 14, wtD)));
    }

    return ASHENFORD_PLATEAU_Y * fortMask + hill * (1 - fortMask);
  }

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

  public getSlopeDeg(x: number, z: number): number {
    const n = this.getNormal(x, z);
    return Math.acos(clamp(n.y, -1, 1)) * (180 / Math.PI);
  }

  public isMountainHover(x: number, z: number): boolean {
    const inTownBox =
      x >= ASHENFORD_BOUNDS.minX - 2.5 &&
      x <= ASHENFORD_BOUNDS.maxX + 2.5 &&
      z >= ASHENFORD_BOUNDS.minZ - 2.5 &&
      z <= ASHENFORD_BOUNDS.maxZ + 2.5;
    if (inTownBox) return false;
    if (Math.hypot(x - CAPITAL_BARRICADE_POS.x, z - CAPITAL_BARRICADE_POS.z) <= 9.0) return false;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) <= 48.0) return false;
    return this.isChokepointRidgeAt(x, z) || this.getSlopeDeg(x, z) > 24 || this.getHeight(x, z) > 7.5;
  }

  public isWaystationPalisadeAt(x: number, z: number): boolean {
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const dx = x - ws.x;
      const dz = z - ws.z;
      const r = Math.hypot(dx, dz);
      if (r >= 6.6 && r <= 8.2) {
        // Leave a 7.2m wide walkable South entrance facing the main road
        if (dz > 2.2 && Math.abs(dx) <= 3.6) continue;
        return true;
      }
    }
    return false;
  }

  public getWalkableHeight(x: number, z: number): number {
    for (const b of this.bridges) {
      const loc = this.toBridgeLocal(x, z, b);
      const halfWalkW = b.broken ? b.halfWidth : 4.2;
      if (Math.abs(loc.across) <= halfWalkW) {
        const absU = Math.abs(loc.along);
        if (absU <= b.halfLength) {
          return evalBridgeDeckY(b, loc.along);
        }
        if (absU <= b.halfLength + 4.5) {
          const blend = smoothstep(0, 4.5, absU - b.halfLength);
          const groundH = this.getHeight(x, z);
          return 0.58 * (1 - blend) + groundH * blend;
        }
      }
    }
    return this.getHeight(x, z);
  }

  public getWalkHeight(x: number, z: number): number {
    return this.getWalkableHeight(x, z);
  }

  public getGrassClumpInfo(x: number, z: number): { density: number; scaleMult: number } {
    const clumpN = this.noiseC(x * 0.045, z * 0.045) * 0.5 + 0.5;
    const roadShoulder = this.getRoadShoulderBlend(x, z);
    const roadCenter = this.getRoadBlend(x, z);
    const vergeBoost = roadShoulder > 0.22 && roadCenter <= 0.30 ? 0.58 : 0;
    const riverBankDist = this.riverInfoAt(x, z).bankDist;
    const bankBoost = riverBankDist > 0.4 && riverBankDist < 7.5 ? (1 - smoothstep(3.5, 7.5, riverBankDist)) * 0.54 : 0;

    const gx = clamp(Math.floor(x / 8), 0, 99);
    const gz = clamp(Math.floor(z / 8), 0, 139);
    const propBoost = (this.grassBoostGrid[gz * 100 + gx] / 255) * 0.68;
    const boost = Math.min(1, vergeBoost + bankBoost + propBoost);

    return {
      density: clamp(0.14 + clumpN * 0.44 + boost * 0.68, 0.08, 1.0),
      scaleMult: 0.78 + clumpN * 0.26 + boost * 0.36,
    };
  }

  private buildPois(): void {
    this.pois.push(
      {
        id: 'poi_watchtower',
        name: 'Ruined Watchtower',
        loreText: 'Logbook fragment: Ashenford garrison blew the Broken Bridge seven years ago to halt the first northern surge.',
        x: 505,
        z: 882,
        zone: 1,
        discovered: false,
        kind: 'watchtower',
      },
      {
        id: 'poi_convoy',
        name: 'Overgrown Supply Convoy',
        loreText: 'Last Allied Capital wagons—abandoned seven winters back when regular legions pulled behind the western pass.',
        x: 195,
        z: 700,
        zone: 1,
        discovered: false,
        kind: 'convoy',
      },
      {
        id: 'poi_outpost',
        name: 'Sunken Alchemy Outpost',
        loreText: 'Shattered allied containment vats hum on the south mire bank, leaking violet condensate from the north war-front.',
        x: 450,
        z: 555,
        zone: 2,
        discovered: false,
        kind: 'outpost',
      },
      {
        id: 'poi_battery',
        name: 'Shattered Siege Battery',
        loreText: 'Twin siege cannons still aimed NORTH toward the Enemy Kingdom crater where the final blight weapon ruptured.',
        x: 260,
        z: 200,
        zone: 3,
        discovered: false,
        kind: 'battery',
      }
    );
  }

  private buildBridges(): void {
    // Only intact Z1 crossing — West Bridge (190, 810), 10.4m wide perpendicular to Diagonal River 1
    this.bridges.push({
      id: 'west_bridge',
      x: WEST_BRIDGE_POS.x,
      z: WEST_BRIDGE_POS.z,
      halfWidth: 5.2,
      halfLength: WEST_HL,
      yaw: Math.atan2(-this.river1Slope(WEST_BRIDGE_POS.x), 1),
      broken: false,
    });

    // Broken Bridge (510, 920) — Demolished 7 years ago with emergency timber span over central breach
    this.bridges.push({
      id: 'broken_bridge',
      x: BROKEN_BRIDGE_POS.x,
      z: BROKEN_BRIDGE_POS.z,
      halfWidth: 4.8,
      halfLength: BROKEN_HL,
      yaw: Math.atan2(-this.river1Slope(BROKEN_BRIDGE_POS.x), 1),
      broken: true,
    });

    // Z2 Intact Bridge (485, 470) — 10.4m wide perpendicular to Reverse Diagonal River 2
    this.bridges.push({
      id: 'z2_bridge',
      x: Z2_BRIDGE_POS.x,
      z: Z2_BRIDGE_POS.z,
      halfWidth: 5.2,
      halfLength: Z2_HL,
      yaw: Math.atan2(-this.river2Slope(Z2_BRIDGE_POS.x), 1),
      broken: false,
    });
  }

  private buildVillageColliders(): void {
    // Central garrison well collider (actual houses/facilities checked individually so curved lanes stay open)
    this.buildingColliders.push({
      minX: WELL_POS.x - 2.4,
      maxX: WELL_POS.x + 2.4,
      minZ: WELL_POS.z - 2.4,
      maxZ: WELL_POS.z + 2.4,
    });
  }

  private buildSalvageCaches(): void {
    const items: Array<[string, number, number, string]> = [
      ['sal_z1_a', 316, 916, 'Abandoned Quartermaster Crate'],
      ['sal_z1_b', 176, 742, 'Scout Drop Satchel'],
      ['sal_z1_c', 510.5, 878.5, 'Watchtower War-Chest'],
      ['sal_z1_d', 558, 728, 'Waystation Reserve Box'],
      ['sal_z2_a', 469.5, 542.5, 'Outpost Containment Case'],
      ['sal_z2_b', 298, 424, 'Mire Outrider Pack'],
      ['sal_z3_a', 274, 194, 'Siege Caisson Salvage'],
    ];
    for (const [id, x, z, label] of items) {
      this.salvageCaches.push({ id, x, z, zone: zoneForWorldZ(z), looted: false, label });
    }
  }

  public terrainAt(x: number, z: number): TerrainType {
    if (x < 8 || x >= WORLD_WIDTH - 8 || z < 8 || z >= WORLD_DEPTH - 8) {
      return 'wall';
    }

    // Capital Road Cut-Off rockslide barricade at SW border (x <= 156, z near 928)
    if (Math.hypot(x - CAPITAL_BARRICADE_POS.x, z - CAPITAL_BARRICADE_POS.z) <= 8.5) {
      return 'wall';
    }

    // Tight Ashenford perimeter walls (never leaking into interior houses)
    const onNorthWall =
      Math.abs(z - ASHENFORD_BOUNDS.minZ) <= 2.0 &&
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2;
    if (onNorthWall) {
      return Math.abs(x - GATE_POS.x) <= 5.5 ? 'gate' : 'wall';
    }
    const onSouthWall =
      Math.abs(z - ASHENFORD_BOUNDS.maxZ) <= 2.0 &&
      x >= ASHENFORD_BOUNDS.minX - 2 &&
      x <= ASHENFORD_BOUNDS.maxX + 2;
    const onSideWalls =
      z >= ASHENFORD_BOUNDS.minZ - 2 &&
      z <= ASHENFORD_BOUNDS.maxZ + 2 &&
      (Math.abs(x - ASHENFORD_BOUNDS.minX) <= 2.0 || Math.abs(x - ASHENFORD_BOUNDS.maxX) <= 2.0);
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

    if (this.getRoadBlend(x, z) >= 0.42) return 'road';

    const w = this.getBiomeWeights(x, z);
    if (w.mud >= 0.42) return 'mud';
    if (w.spore >= 0.42) return 'spore';

    const nearPass =
      Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) <= 22 ||
      Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) <= 22;
    const rootsNoise = this.noiseC(x * 0.045, z * 0.045);
    if (!nearPass && z < 850 && rootsNoise > 0.68 && this.getRoadBlend(x, z) < 0.25) {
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

    // Contiguous navigable corridors across all bridges (including full Broken Bridge emergency timber approach)
    for (const b of this.bridges) {
      const maxAlongOpen = b.broken ? b.halfLength + 4.5 : b.halfLength + 2.5;
      const maxAcrossOpen = b.broken ? b.halfWidth + 1.8 : 3.25;
      const minCx = clamp(Math.floor((b.x - 18) / NAV_CELL_SIZE), 0, NAV_COLS - 1);
      const maxCx = clamp(Math.ceil((b.x + 18) / NAV_CELL_SIZE), 0, NAV_COLS - 1);
      const minCz = clamp(Math.floor((b.z - 18) / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
      const maxCz = clamp(Math.ceil((b.z + 18) / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const wx = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
          const wz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
          const loc = this.toBridgeLocal(wx, wz, b);
          if (Math.abs(loc.across) <= maxAcrossOpen && Math.abs(loc.along) <= maxAlongOpen) {
            const idx = cz * NAV_COLS + cx;
            this.terrainGrid[idx] = 'bridge';
            this.solidGrid[idx] = 0;
          }
        }
      }
    }

    // Stamp dry walkable ground around East Outpost causeway & Tamsin camp (466.5, 538.5)
    const outCx0 = clamp(Math.floor((458 - 10) / NAV_CELL_SIZE), 0, NAV_COLS - 1);
    const outCx1 = clamp(Math.ceil((472 + 8) / NAV_CELL_SIZE), 0, NAV_COLS - 1);
    const outCz0 = clamp(Math.floor((534 - 8) / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
    const outCz1 = clamp(Math.ceil((562 + 8) / NAV_CELL_SIZE), 0, NAV_ROWS - 1);
    for (let cz = outCz0; cz <= outCz1; cz++) {
      for (let cx = outCx0; cx <= outCx1; cx++) {
        const wx = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        const wz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        if (Math.hypot(wx - 466.5, wz - 538.5) <= 8.5 || (wx >= 450 && Math.hypot(wx - 455, wz - 555) <= 8.5)) {
          const idx = cz * NAV_COLS + cx;
          this.terrainGrid[idx] = 'poi';
          this.solidGrid[idx] = 0;
        }
      }
    }

    // House, Facility & Well colliders inside Ashenford
    for (let cz = Math.floor(ASHENFORD_BOUNDS.minZ / NAV_CELL_SIZE); cz <= Math.ceil(ASHENFORD_BOUNDS.maxZ / NAV_CELL_SIZE); cz++) {
      for (let cx = Math.floor(ASHENFORD_BOUNDS.minX / NAV_CELL_SIZE); cx <= Math.ceil(ASHENFORD_BOUNDS.maxX / NAV_CELL_SIZE); cx++) {
        if (cx < 0 || cx >= NAV_COLS || cz < 0 || cz >= NAV_ROWS) continue;
        const wx = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        const wz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
        if (isInsideAshenfordFootprint(wx, wz, 0.25) || this.isWaystationPalisadeAt(wx, wz)) {
          this.solidGrid[cz * NAV_COLS + cx] = 1;
        }
      }
    }
  }

  private isNearClearingOrRoad(x: number, z: number): boolean {
    if (this.getRoadBlend(x, z) > 0.08 || this.getDistanceToRoadM(x, z) < 7.0) return true;
    // Open 30-40m military firing clearance around Ashenford's outer walls (315..485, 942..1085)
    if (
      x >= ASHENFORD_BOUNDS.minX - 35 &&
      x <= ASHENFORD_BOUNDS.maxX + 35 &&
      z >= ASHENFORD_BOUNDS.minZ - 38 &&
      z <= ASHENFORD_BOUNDS.maxZ + 36
    ) {
      return true;
    }
    if (this.riverInfoAt(x, z).bankDist < 5.0 || this.bridgeAt(x, z)) return true;
    if (Math.hypot(x - BROKEN_BRIDGE_POS.x, z - BROKEN_BRIDGE_POS.z) < 20) return true;
    if (Math.abs(z - this.ridge1CenterZ(x)) < 14.0 || Math.abs(z - this.ridge2CenterZ(x)) < 14.0) return true;
    if (Math.hypot(x - START_POS.x, z - START_POS.z) < 12) return true;
    if (Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) < 14) return true;
    if (Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) < 14) return true;
    if (Math.hypot(x - CHOKEPOINT_1_POS.x, z - CHOKEPOINT_1_POS.z) < 14) return true;
    if (Math.hypot(x - CHOKEPOINT_2_POS.x, z - CHOKEPOINT_2_POS.z) < 14) return true;
    if (Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z) < 38) return true;
    if (Math.hypot(x - CAPITAL_SIGNPOST_POS.x, z - CAPITAL_SIGNPOST_POS.z) < 9) return true;
    if (Math.hypot(x - CAPITAL_BARRICADE_POS.x, z - CAPITAL_BARRICADE_POS.z) < 11) return true;
    for (const p of this.pois) {
      if (Math.hypot(x - p.x, z - p.z) < 12) return true;
    }
    for (const l of this.blightLairs) {
      if (Math.hypot(x - l.x, z - l.z) < 10) return true;
    }
    for (const s of this.salvageCaches) {
      if (Math.hypot(x - s.x, z - s.z) < 7) return true;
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
        if (this.riverInfoAt(px, pz).bankDist < 4.5 || this.getDistanceToRoadM(px, pz) < 7.0) continue;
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

    // 2. Dense Z1 Wilderness (65-70% canopy cover beyond firing clearance) + Z2/Z3 trees
    for (let z = 24; z < WORLD_DEPTH - 16; z += 11.2) {
      for (let x = 16; x < WORLD_WIDTH - 16; x += 11.2) {
        const px = x + (rng() - 0.5) * 4.8;
        const pz = z + (rng() - 0.5) * 4.8;
        const isBorder = px < 28 || px > WORLD_WIDTH - 28 || pz > WORLD_DEPTH - 24;

        if (!isBorder && this.isNearClearingOrRoad(px, pz)) continue;
        if (this.riverInfoAt(px, pz).bankDist < 4.8) continue;
        if (!isBorder && (this.getDistanceToRoadM(px, pz) < 7.2 || Math.hypot(px - BROKEN_BRIDGE_POS.x, pz - BROKEN_BRIDGE_POS.z) < 20)) {
          continue;
        }

        const w = this.getBiomeWeights(px, pz);
        if (!isBorder && w.mud > 0.45) continue;

        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;
        const groveCluster = this.noiseC(px * 0.022 + 5, pz * 0.022 - 4);
        const densityThresh = zId === 1 ? -0.22 : -0.05;
        if (isBorder || groveCluster > densityThresh) {
          let kind: TreeSpawnDef['kind'];
          if (zId === 3) {
            kind = rng() < 0.65 ? 'dead1' : 'dead2';
          } else if (zId === 2) {
            kind = rng() < 0.52 ? 'twisted1' : 'dead1';
          } else {
            kind = rng() < 0.60 ? 'pine2' : 'common1';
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

    // 3. Embedded Cliff Boulders (trimmed outside main passes so gate approach <= 450k tris) & Mountain Pines
    for (const [borderIdx, ridgeFn, cpX] of [
      [1, (rx: number) => this.ridge1CenterZ(rx), CHOKEPOINT_1_POS.x] as const,
      [2, (rx: number) => this.ridge2CenterZ(rx), CHOKEPOINT_2_POS.x] as const,
    ]) {
      const zId: ZoneId = borderIdx === 1 ? 1 : 2;
      for (let x = -40; x <= WORLD_WIDTH + 40; x += 22.0) {
        if (Math.abs(x - cpX) <= CHOKEPOINT_HALF_WIDTH + 2.5) continue;
        if (Math.abs(x - cpX) > 95) continue;
        // Place along lower/mid canyon flanks so boulders never sit ungrounded on peak crests or block the road
        const flankSide = rng() > 0.5 ? 1 : -1;
        const rz = ridgeFn(x) + flankSide * (6.5 + rng() * 7.5);
        if (this.getDistanceToRoadM(x, rz) < 6.5) continue;
        const h = this.getHeight(x, rz);
        const sc = 2.6 + rng() * 2.0;
        const rKind: PropSpawnDef['kind'] = borderIdx === 1 ? (rng() < 0.5 ? 'rock1' : 'rock2') : 'rock3';
        this.cliffBoulders.push({
          x,
          y: h - sc * 0.42,
          z: rz,
          scale: sc,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind: rKind,
        });
        if (rng() < 0.38) {
          const px = x + (rng() - 0.5) * 8;
          const pz = ridgeFn(x) + (rng() > 0.5 ? 12.5 : -12.5);
          if (this.getDistanceToRoadM(px, pz) < 6.5) continue;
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

    // 4. Riverbank Stones & Shrubs along Diagonal River 1 & River 2
    for (const [rId, riverFn, slopeFn] of [
      [1, (rx: number) => this.river1CenterZ(rx), (rx: number) => this.river1Slope(rx)] as const,
      [2, (rx: number) => this.river2CenterZ(rx), (rx: number) => this.river2Slope(rx)] as const,
    ]) {
      const zId: ZoneId = rId === 1 ? 1 : 2;
      for (let x = 16; x <= WORLD_WIDTH - 16; x += 16.0) {
        const slope = slopeFn(x);
        const invHyp = Math.hypot(1, slope);
        for (const side of [-1, 1]) {
          const px = x + (rng() - 0.5) * 6.0;
          const pz = riverFn(px) + side * (5.8 + rng() * 2.6) * invHyp;
          if (px < 8 || px > WORLD_WIDTH - 8 || pz < 8 || pz > WORLD_DEPTH - 8) continue;
          if (this.bridgeAt(px, pz) || this.getRoadBlend(px, pz) > 0.25 || this.getDistanceToRoadM(px, pz) < 6.8) continue;
          if (Math.hypot(px - BROKEN_BRIDGE_POS.x, pz - BROKEN_BRIDGE_POS.z) < 15) continue;
          const isBush = rId === 1 && rng() < 0.55;
          if (!isBush) continue; // Gate 5.6B-1: riverbank rocks handled by rock_moss_01..06
          this.riverProps.push({
            x: px,
            y: this.getHeight(px, pz) - 0.06,
            z: pz,
            scale: 0.95 + rng() * 0.3,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind: 'bush',
          });
        }
      }
    }

    // 5. General Wilderness Ground Scatter (Rocks, Mossy Bushes, Z1 Roadside Flora; Z2 uses dark biome fungus only)
    for (let z = 30; z < WORLD_DEPTH - 20; z += 17.0) {
      for (let x = 18; x < WORLD_WIDTH - 18; x += 17.0) {
        const px = x + (rng() - 0.5) * 7.5;
        const pz = z + (rng() - 0.5) * 7.5;
        if (this.riverInfoAt(px, pz).inRiver) continue;
        const roadW = this.getRoadBlend(px, pz);
        const w = this.getBiomeWeights(px, pz);
        const zId: ZoneId = w.z3 > 0.5 ? 3 : w.z2 > 0.45 ? 2 : 1;

        // Roadside & Waystation greenery from Stuffin3D_Foliage (disciplined instance count)
        const nearWs = Math.hypot(px - WAYSTATION_1_POS.x, pz - WAYSTATION_1_POS.z) < 16 || Math.hypot(px - WAYSTATION_2_POS.x, pz - WAYSTATION_2_POS.z) < 16;
        if ((zId === 1 && roadW > 0.08 && roadW < 0.34 && rng() < 0.24) || (nearWs && roadW < 0.25 && rng() < 0.35)) {
          this.props.push({
            x: px,
            y: this.getHeight(px, pz) - 0.04,
            z: pz,
            scale: 0.85 + rng() * 0.3,
            yaw: rng() * Math.PI * 2,
            zone: zId,
            kind: rng() < 0.52 ? 'foliage_wildflowers' : 'foliage_bush',
          });
          continue;
        }

        if (this.isNearClearingOrRoad(px, pz) || this.getDistanceToRoadM(px, pz) < 7.0) continue;
        if (rng() > 0.58) continue;
        const pKind: PropSpawnDef['kind'] =
          zId === 3
            ? 'rock3'
            : zId === 2
              ? 'rock2'
              : rng() < 0.62
                ? 'bush'
                : 'rock1';
        let propX = px;
        let propZ = pz;
        if (pKind === 'bush' && this.trees.length > 0) {
          // Cluster isolated Z1 green bushes naturally against nearby Z1 tree trunks instead of open empty lawn
          let anchorTree: TreeSpawnDef | null = null;
          let bestDistSq = 12 * 12;
          for (let ti = 0; ti < this.trees.length; ti += 3) {
            const tr = this.trees[ti];
            if (tr.zone !== 1) continue;
            const dSq = (tr.x - px) * (tr.x - px) + (tr.z - pz) * (tr.z - pz);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              anchorTree = tr;
            }
          }
          if (!anchorTree) continue;
          const a = rng() * Math.PI * 2;
          const rOff = 1.9 + rng() * 1.4;
          propX = anchorTree.x + Math.cos(a) * rOff;
          propZ = anchorTree.z + Math.sin(a) * rOff;
          if (this.getDistanceToRoadM(propX, propZ) < 6.5 || this.riverInfoAt(propX, propZ).bankDist < 3.5) continue;
        }
        this.props.push({
          x: propX,
          y: this.getHeight(propX, propZ) - 0.05,
          z: propZ,
          scale: pKind.startsWith('mush_') ? 1.05 + rng() * 0.45 : 0.9 + rng() * 0.35,
          yaw: rng() * Math.PI * 2,
          zone: zId,
          kind: pKind,
        });
      }
    }

    // 6. Populate 8m Grass Boost Grid around tree bases (<=8m) & boulders (<=4m)
    const stampBoost = (wx: number, wz: number, radM: number, val: number) => {
      const gx0 = Math.max(0, Math.floor((wx - radM) / 8));
      const gx1 = Math.min(99, Math.floor((wx + radM) / 8));
      const gz0 = Math.max(0, Math.floor((wz - radM) / 8));
      const gz1 = Math.min(139, Math.floor((wz + radM) / 8));
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const cx = gx * 8 + 4;
          const cz = gz * 8 + 4;
          const d = Math.hypot(cx - wx, cz - wz);
          if (d <= radM) {
            const v = Math.round(val * (1 - (d / radM) * 0.45));
            const idx = gz * 100 + gx;
            if (v > this.grassBoostGrid[idx]) this.grassBoostGrid[idx] = v;
          }
        }
      }
    };
    for (const t of this.trees) {
      stampBoost(t.x, t.z, 7.5, 255);
    }
    for (const p of this.props) {
      if (p.kind.startsWith('rock')) stampBoost(p.x, p.z, 4.5, 225);
    }
  }

  private buildBlightLairs(): void {
    const candidates: Array<Omit<BlightLairDef, 'silverReward'>> = [
      { id: 'lair_z1_west', name: 'Thorn-Hollow Wolf Den', zone: 1, x: 112, z: 868, members: ['wolf', 'wolf', 'zombiegirl', 'romero'] },
      { id: 'lair_z1_mid', name: 'Moss-Crypt Deserter Nest', zone: 1, x: 340, z: 815, members: ['romero', 'romero', 'zombiegirl', 'wolf'] },
      { id: 'lair_z1_east', name: 'Blighted Timber Den', zone: 1, x: 645, z: 815, members: ['zombiegirl', 'romero', 'wolf', 'wolf'] },
      { id: 'lair_z2_west', name: 'Sunken Spore Brood', zone: 2, x: 225, z: 520, members: ['parasite', 'maynard', 'brady', 'parasite'] },
      { id: 'lair_z2_east', name: 'Rot-Fen Stalker Nest', zone: 2, x: 655, z: 455, members: ['drake', 'maynard', 'brady', 'parasite'] },
      { id: 'lair_z3_west', name: 'Charred Bone Fissure', zone: 3, x: 118, z: 175, members: ['skeletonzombie', 'skeletonzombie', 'warzombie', 'brady'] },
      { id: 'lair_z3_east', name: 'Ash-Vent Warband Lair', zone: 3, x: 635, z: 225, members: ['warzombie', 'skeletonzombie', 'warzombie', 'drake'] },
    ];

    const exclusions = [
      WEST_BRIDGE_POS,
      Z2_BRIDGE_POS,
      BROKEN_BRIDGE_POS,
      CHOKEPOINT_1_POS,
      CHOKEPOINT_2_POS,
      BOSS_CRATER_POS,
      ...this.pois,
    ];

    const isValidLairPoint = (px: number, pz: number, zone: ZoneId): boolean => {
      if (px < 36 || px > WORLD_WIDTH - 36 || pz < 44 || pz >= 936) return false;
      if (zoneForWorldZ(pz) !== zone) return false;
      if (Math.hypot(px - WAYSTATION_1_POS.x, pz - WAYSTATION_1_POS.z) < 38) return false;
      if (Math.hypot(px - WAYSTATION_2_POS.x, pz - WAYSTATION_2_POS.z) < 38) return false;
      if (this.getDistanceToRoadM(px, pz) < 18) return false;
      if (this.riverInfoAt(px, pz).bankDist < 4.0) return false;
      if (this.isSolidAt(px, pz, 1.2, { z1: true, z2: true }) || this.isMountainHover(px, pz)) return false;
      for (const e of exclusions) {
        if (Math.hypot(px - e.x, pz - e.z) < 22) return false;
      }
      for (const placed of this.blightLairs) {
        if (Math.hypot(px - placed.x, pz - placed.z) < 48) return false;
      }
      return true;
    };

    for (const c of candidates) {
      let chosen: { x: number; z: number } | null = isValidLairPoint(c.x, c.z, c.zone) ? { x: c.x, z: c.z } : null;
      if (!chosen) {
        outer: for (let r = 4; r <= 72; r += 4) {
          for (let a = 0; a < 16; a++) {
            const ang = (a / 16) * Math.PI * 2;
            const px = Math.round(c.x + Math.cos(ang) * r);
            const pz = Math.round(c.z + Math.sin(ang) * r);
            if (isValidLairPoint(px, pz, c.zone)) {
              chosen = { x: px, z: pz };
              break outer;
            }
          }
        }
      }
      if (chosen) {
        this.blightLairs.push({
          ...c,
          x: chosen.x,
          z: chosen.z,
          silverReward: 20 + c.zone * 5,
        });
      }
    }
  }

  public snapToWalkable(rawX: number, rawZ: number): { x: number; z: number } {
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
    // Fixed Bosses / Gatekeepers only; non-boss squads & Night Stalkers are managed by MonsterSpawner
    const raw: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Chokepoint 1 Gatekeeper (670, 660) — Boss Maw + Romero + 2 Wolf
      { id: 'gk_z1_sovereign', name: 'The Mire-Tusk Sovereign', displayLabel: 'The Mire-Tusk Sovereign · Z1 Gatekeeper (Rec. Lv.3)', tier: 1, isGatekeeper: 'z1', kind: 'boss_maw', escortKind: 'romero', secondaryEscortKind: 'wolf', isBoss: true, homeX: CHOKEPOINT_1_POS.x, homeZ: CHOKEPOINT_1_POS.z, patrolRadius: 1.4, speed: 1.4 },

      // Chokepoint 2 Gatekeeper (140, 360) — Warrok + Warzombie + Brady
      { id: 'gk_z2_warlord', name: 'The Cinder-Bound Warlord', displayLabel: 'The Cinder-Bound Warlord · Z2 Gatekeeper (Rec. Lv.6)', tier: 2, isGatekeeper: 'z2', kind: 'boss_warrok', escortKind: 'warzombie', secondaryEscortKind: 'brady', isBoss: true, homeX: CHOKEPOINT_2_POS.x, homeZ: CHOKEPOINT_2_POS.z, patrolRadius: 1.4, speed: 1.5 },

      // Zone 3 Final Boss — The Hollowed Progenitor in North Boss Crater
      { id: 'boss_colossus', name: 'The Hollowed Progenitor', displayLabel: 'The Hollowed Progenitor · Final Boss (Rec. Lv.7)', tier: 3, kind: 'boss_mutant', isBoss: true, homeX: BOSS_CRATER_POS.x, homeZ: BOSS_CRATER_POS.z, patrolRadius: 2.2, speed: 1.4 },
    ];

    for (const d of raw) {
      const snapped = d.isGatekeeper ? { x: d.homeX, z: d.homeZ } : this.snapToWalkable(d.homeX, d.homeZ);
      this.patrols.push({ ...d, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 3 Aggressive Night Stalker Packs (active 20:00-05:59)
    const rawStalkers: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      { id: 'stalker_1', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 1, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 332, homeZ: 910, patrolRadius: 12, speed: 4.4 },
      { id: 'stalker_2', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 1, kind: 'drake', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 465, homeZ: 765, patrolRadius: 12, speed: 4.4 },
      { id: 'stalker_3', name: 'Night Stalker Pack', displayLabel: 'Night Stalker Pack · Nocturnal', tier: 2, kind: 'maynard', escortKind: 'wolf', isBoss: false, isNightStalker: true, homeX: 375, homeZ: 455, patrolRadius: 14, speed: 4.5 },
    ];
    for (const s of rawStalkers) {
      const snapped = this.snapToWalkable(s.homeX, s.homeZ);
      this.nightStalkers.push({ ...s, homeX: snapped.x, homeZ: snapped.z, zone: zoneForWorldZ(snapped.z) });
    }

    // 8 Peaceful Z1 Wildlife (Stags & Foxes near Convoy & West Bridge groves)
    this.wildlife.push(
      { id: 'wild_stag_1', kind: 'stag', homeX: 222, homeZ: 722, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_2', kind: 'stag', homeX: 142, homeZ: 688, patrolRadius: 8, speed: 2.2 },
      { id: 'wild_stag_3', kind: 'stag', homeX: 308, homeZ: 792, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_stag_4', kind: 'stag', homeX: 482, homeZ: 785, patrolRadius: 7, speed: 2.2 },
      { id: 'wild_fox_1', kind: 'fox', homeX: 272, homeZ: 880, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_2', kind: 'fox', homeX: 162, homeZ: 792, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_3', kind: 'fox', homeX: 545, homeZ: 822, patrolRadius: 6, speed: 2.6 },
      { id: 'wild_fox_4', kind: 'fox', homeX: 604, homeZ: 745, patrolRadius: 6, speed: 2.6 }
    );
  }

  public isBarricadeBlocking(x: number, z: number, gatekeepers: GatekeeperFlags): boolean {
    if (!gatekeepers.z1 && Math.abs(x - CHOKEPOINT_1_POS.x) <= CHOKEPOINT_HALF_WIDTH + 6 && z <= CHOKEPOINT_1_POS.z + 2.5 && z >= CHOKEPOINT_1_POS.z - 12.0) {
      return true;
    }
    if (!gatekeepers.z2 && Math.abs(x - CHOKEPOINT_2_POS.x) <= CHOKEPOINT_HALF_WIDTH + 6 && z <= CHOKEPOINT_2_POS.z + 2.5 && z >= CHOKEPOINT_2_POS.z - 12.0) {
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

      const bridgeHere = this.bridgeAt(px, pz);
      if (bridgeHere && !bridgeHere.broken) {
        const loc = this.toBridgeLocal(px, pz, bridgeHere);
        // Solid stone bridge parapet side rails: force crossing along open bridge deck only
        if (Math.abs(loc.along) <= bridgeHere.halfLength - 0.8 && Math.abs(loc.across) >= 3.35) {
          return true;
        }
      }
      if (!bridgeHere && this.solidGrid[cz * NAV_COLS + cx] === 1) return true;

      if (Math.hypot(px - CAPITAL_BARRICADE_POS.x, pz - CAPITAL_BARRICADE_POS.z) <= 7.8) return true;
      if (this.isChokepointRidgeAt(px, pz)) return true;
      if (this.isBarricadeBlocking(px, pz, gatekeepers)) return true;

      if (isInsideAshenfordFootprint(px, pz, 0.25)) return true;
      if (this.isWaystationPalisadeAt(px, pz)) return true;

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
      if (this.riverInfoAt(px, pz).inRiver && !bridgeHere) return true;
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

  public isPointInHouse(x: number, z: number, margin = 0): boolean {
    return ASHENFORD_HOUSES.some((h) => isPointInsideHouse(x, z, h, margin));
  }

  public getFacilities(): typeof ASHENFORD_FACILITIES {
    return ASHENFORD_FACILITIES;
  }
}
