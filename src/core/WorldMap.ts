import { createNoise2D } from 'simplex-noise';
import type { TerrainType, TransportTier } from '../data/terrain.ts';

export const WORLD_WIDTH = 3200;
export const WORLD_HEIGHT = 3840;
export const CELL_SIZE = 32;
export const NAV_COLS = WORLD_WIDTH / CELL_SIZE; // 100
export const NAV_ROWS = WORLD_HEIGHT / CELL_SIZE; // 120

export const BORDER_PX = 160; // 5 cells thick on W/E/N
export const VILLAGE_TOP_Y = 3488;
export const PALISADE_Y = 3456;
export const GATE_HALF_WIDTH = 64;

export const GATE_POS = { x: 1600, y: 3456 } as const;
export const START_POS = { x: 1600, y: 3360 } as const;
export const WAYSTATION_1_POS = { x: 1600, y: 2368 } as const;
export const WAYSTATION_2_POS = { x: 1600, y: 1216 } as const;
export const BOSS_CRATER_POS = { x: 1600, y: 448 } as const;

export const ZONE_1_MIN_Y = 2304;
export const ZONE_2_MIN_Y = 1152;

export type ZoneId = 1 | 2 | 3;

export function zoneForWorldY(y: number): ZoneId {
  if (y >= ZONE_1_MIN_Y) return 1;
  if (y >= ZONE_2_MIN_Y) return 2;
  return 3;
}

export interface RiverBridgeDef {
  id: string;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

export interface TreePropDef {
  x: number;
  y: number;
  textureKey: string;
  scale: number;
  trunkRadius: number;
}

export interface GroundPropDef {
  x: number;
  y: number;
  textureKey: string;
  solidRadius: number;
}

export interface SalvageCacheDef {
  id: string;
  x: number;
  y: number;
  zone: ZoneId;
  looted: boolean;
  label: string;
}

export interface VillageBuildingDef {
  id: string;
  name: string;
  npcName: string;
  x: number; // Bottom-center ground contact x
  y: number; // Bottom-center ground contact y
  textureKey: string;
  scale: number;
  collider: { x: number; y: number; w: number; h: number };
}

export interface MonsterSpawnDef {
  id: string;
  name: string;
  zone: ZoneId;
  spriteKey: string;
  isBoss: boolean;
  homeX: number;
  homeY: number;
  patrolRadius: number;
  speed: number;
}

export interface SplatWeights {
  grass: number;
  road: number;
  mud: number;
  spore: number;
  river: number;
  ash: number;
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

export class WorldMap {
  public readonly solidGrid = new Uint8Array(NAV_COLS * NAV_ROWS);
  public readonly terrainGrid: TerrainType[] = new Array(NAV_COLS * NAV_ROWS);
  public readonly bridges: RiverBridgeDef[] = [];
  public readonly trees: TreePropDef[] = [];
  public readonly props: GroundPropDef[] = [];
  public readonly salvageCaches: SalvageCacheDef[] = [];
  public readonly buildings: VillageBuildingDef[] = [];
  public readonly patrols: MonsterSpawnDef[] = [];

  private readonly noiseA: (x: number, y: number) => number;
  private readonly noiseB: (x: number, y: number) => number;
  private readonly noiseC: (x: number, y: number) => number;

  constructor(seed = 18042026) {
    this.noiseA = createNoise2D(createMulberry32(seed));
    this.noiseB = createNoise2D(createMulberry32(seed + 1337));
    this.noiseC = createNoise2D(createMulberry32(seed + 7919));

    this.buildBridges();
    this.buildVillageBuildings();
    this.buildSalvageCaches();
    this.buildCells();
    this.buildTreesAndProps();
    this.buildMonsterPatrols();
  }

  /**
   * Organic Main Dirt Road spline from Ashenford Plaza -> Gate -> WS1 -> WS2 -> Boss Crater.
   */
  public roadCenterX(wy: number): number {
    if (wy >= PALISADE_Y) {
      return 1600;
    }
    const anchorPull =
      Math.exp(-Math.pow((wy - START_POS.y) / 140, 2)) +
      Math.exp(-Math.pow((wy - WAYSTATION_1_POS.y) / 160, 2)) +
      Math.exp(-Math.pow((wy - WAYSTATION_2_POS.y) / 160, 2)) +
      Math.exp(-Math.pow((wy - BOSS_CRATER_POS.y) / 160, 2));
    const pull = clamp(1 - anchorPull * 0.92, 0.04, 1);
    const wave =
      Math.sin((3456 - wy) * 0.0024) * 210 +
      Math.sin((3456 - wy) * 0.0055 + 1.1) * 95 +
      this.noiseA(0.4, wy * 0.0009) * 140;
    return clamp(1600 + wave * pull, 560, 2640);
  }

  public river1CenterY(wx: number): number {
    return 2880 + Math.sin(wx * 0.0032) * 52 + this.noiseB(wx * 0.0012, 2.5) * 34;
  }

  public river2CenterY(wx: number): number {
    return 1728 + Math.cos(wx * 0.0029 + 0.6) * 58 + this.noiseB(wx * 0.0011, 8.1) * 38;
  }

  public riverInfoAt(wx: number, wy: number): { inRiver: boolean; bankDist: number; riverIdx: 0 | 1 | 2 } {
    const d1 = Math.abs(wy - this.river1CenterY(wx));
    const halfW1 = 42;
    if (d1 < halfW1) return { inRiver: true, bankDist: 0, riverIdx: 1 };

    const d2 = Math.abs(wy - this.river2CenterY(wx));
    const halfW2 = 44;
    if (d2 < halfW2) return { inRiver: true, bankDist: 0, riverIdx: 2 };

    const bankDist = Math.min(d1 - halfW1, d2 - halfW2);
    return { inRiver: false, bankDist, riverIdx: 0 };
  }

  public bridgeAt(wx: number, wy: number): RiverBridgeDef | null {
    for (const b of this.bridges) {
      if (Math.abs(wx - b.x) <= b.halfWidth && Math.abs(wy - b.y) <= b.halfHeight) {
        return b;
      }
    }
    return null;
  }

  private buildBridges(): void {
    const r1X = [768, Math.round(this.roadCenterX(2880)), 2432];
    const r2X = [704, Math.round(this.roadCenterX(1728)), 2496];

    r1X.forEach((bx, idx) => {
      const by = Math.round(this.river1CenterY(bx));
      this.bridges.push({ id: `r1_b${idx}`, x: bx, y: by, halfWidth: 48, halfHeight: 62 });
    });
    r2X.forEach((bx, idx) => {
      const by = Math.round(this.river2CenterY(bx));
      this.bridges.push({ id: `r2_b${idx}`, x: bx, y: by, halfWidth: 48, halfHeight: 64 });
    });
  }

  private buildVillageBuildings(): void {
    this.buildings.push(
      {
        id: 'hall',
        name: 'Ashenford Hall',
        npcName: 'Elder Garrick',
        x: 1296,
        y: 3632,
        textureKey: 'house_hall',
        scale: 0.72,
        collider: { x: 1220, y: 3532, w: 152, h: 102 },
      },
      {
        id: 'granary',
        name: 'Ashenford Granary',
        npcName: 'Pip / Tamsin Board',
        x: 1920,
        y: 3632,
        textureKey: 'house_granary',
        scale: 0.72,
        collider: { x: 1848, y: 3542, w: 144, h: 92 },
      },
      {
        id: 'apothecary',
        name: 'Oona Apothecary',
        npcName: 'Herbalist Serra',
        x: 1230,
        y: 3772,
        textureKey: 'house_apothecary',
        scale: 0.72,
        collider: { x: 1172, y: 3684, w: 116, h: 88 },
      },
      {
        id: 'forge',
        name: 'Ashenford Forge',
        npcName: 'Artisan Forge',
        x: 1984,
        y: 3772,
        textureKey: 'house_blacksmith',
        scale: 0.72,
        collider: { x: 1922, y: 3684, w: 124, h: 88 },
      },
      {
        id: 'stables',
        name: "Alden's Stables",
        npcName: 'Wainwright Alden',
        x: 960,
        y: 3696,
        textureKey: 'house_stables',
        scale: 0.85,
        collider: { x: 904, y: 3622, w: 112, h: 74 },
      }
    );
  }

  private buildSalvageCaches(): void {
    const rawCaches: Array<[string, number, number, string]> = [
      ['sal_z1_a', 1760, 3168, 'Wrecked Supply Wagon'],
      ['sal_z1_b', 1024, 3040, 'Abandoned Watch Crate'],
      ['sal_z1_c', 2272, 2656, 'Mossy Munition Chest'],
      ['sal_z2_a', 928, 2048, 'Sunken Alchemy Crate'],
      ['sal_z2_b', 2208, 1984, 'Mire Outrider Pack'],
      ['sal_z2_c', 1120, 1440, 'Rusted War-Chest'],
      ['sal_z3_a', 1056, 896, 'Ash-Scarred Lockbox'],
      ['sal_z3_b', 2176, 736, 'Siege Caisson Salvage'],
    ];

    for (const [id, x, y, label] of rawCaches) {
      this.salvageCaches.push({
        id,
        x,
        y,
        zone: zoneForWorldY(y),
        looted: false,
        label,
      });
    }
  }

  /**
   * Samples continuous bilinear-ready weights for the splatmap renderer AND movement rates.
   */
  public sampleSplatWeights(wx: number, wy: number): SplatWeights {
    const bridge = this.bridgeAt(wx, wy);
    const riverInfo = this.riverInfoAt(wx, wy);
    if (riverInfo.inRiver && !bridge) {
      return { grass: 0, road: 0, mud: 0, spore: 0, river: 1, ash: 0 };
    }

    let road = 0;
    // Village cobblestone/dirt plaza & east-west lane
    if (wy >= VILLAGE_TOP_Y) {
      const plazaDist = Math.hypot((wx - 1600) * 0.72, wy - 3640);
      road = Math.max(road, 1 - smoothstep(140, 290, plazaDist));
      const laneDist = Math.abs(wy - 3656);
      if (wx >= 880 && wx <= 2140) {
        road = Math.max(road, 1 - smoothstep(28, 70, laneDist));
      }
    }

    // Winding Main Dirt Road
    if (wy >= BOSS_CRATER_POS.y - 36 && wy <= 3720) {
      const roadDist = Math.abs(wx - this.roadCenterX(wy));
      road = Math.max(road, 1 - smoothstep(26, 62, roadDist));
    }

    // Short spur to first Z1 salvage cache & bridges on River 1/2
    const bSpurDist = Math.min(
      ...this.bridges.map((b) => Math.hypot(wx - b.x, (wy - b.y) * 0.6))
    );
    road = Math.max(road, (1 - smoothstep(32, 74, bSpurDist)) * 0.75);

    const nMud = this.noiseA(wx * 0.0028 + 10, wy * 0.0028);
    const nSpore = this.noiseB(wx * 0.0031 + 24, wy * 0.0031);
    const zoneFactor2 = smoothstep(2450, 2120, wy);
    const zoneFactor3 = smoothstep(1260, 960, wy);

    let mud = wy < PALISADE_Y - 110 ? smoothstep(0.36, 0.54, nMud + (wy < ZONE_1_MIN_Y && wy >= ZONE_2_MIN_Y ? 0.12 : -0.08)) : 0;
    let spore = wy < 2600 ? smoothstep(0.34, 0.60, nSpore + zoneFactor2 * 0.14) : 0;

    // Keep landmarks cleanly readable
    const landmarkMask = Math.max(
      1 - smoothstep(90, 180, Math.hypot(wx - START_POS.x, wy - START_POS.y)),
      1 - smoothstep(90, 170, Math.hypot(wx - WAYSTATION_1_POS.x, wy - WAYSTATION_1_POS.y)),
      1 - smoothstep(90, 170, Math.hypot(wx - WAYSTATION_2_POS.x, wy - WAYSTATION_2_POS.y)),
      1 - smoothstep(110, 210, Math.hypot(wx - BOSS_CRATER_POS.x, wy - BOSS_CRATER_POS.y))
    );
    mud *= 1 - road * 0.92;
    mud *= 1 - landmarkMask;
    spore *= 1 - road * 0.85;
    spore *= 1 - landmarkMask * 0.9;

    const ash = zoneFactor3 * (1 - Math.min(1, road * 0.7));
    const grass = Math.max(0.05, 1 - Math.min(1, road + mud + spore + ash));

    const sum = grass + road + mud + spore + ash;
    return {
      grass: grass / sum,
      road: road / sum,
      mud: mud / sum,
      spore: spore / sum,
      river: 0,
      ash: ash / sum,
    };
  }

  public terrainAt(wx: number, wy: number): TerrainType {
    if (wx < BORDER_PX || wx >= WORLD_WIDTH - BORDER_PX || wy < BORDER_PX || wy >= WORLD_HEIGHT - 64) {
      return 'wall';
    }
    // Palisade row band (~y: 3440..3472)
    if (Math.abs(wy - PALISADE_Y) <= 16) {
      return Math.abs(wx - GATE_POS.x) <= GATE_HALF_WIDTH ? 'gate' : 'wall';
    }
    if (wy >= VILLAGE_TOP_Y) {
      return 'village';
    }
    if (Math.hypot(wx - WAYSTATION_1_POS.x, wy - WAYSTATION_1_POS.y) <= 84) return 'waystation';
    if (Math.hypot(wx - WAYSTATION_2_POS.x, wy - WAYSTATION_2_POS.y) <= 84) return 'waystation';
    if (Math.hypot(wx - BOSS_CRATER_POS.x, wy - BOSS_CRATER_POS.y) <= 112) return 'crater';

    if (this.bridgeAt(wx, wy)) return 'bridge';
    if (this.riverInfoAt(wx, wy).inRiver) return 'river';

    for (const cache of this.salvageCaches) {
      if (!cache.looted && Math.hypot(wx - cache.x, wy - cache.y) <= 36) {
        return 'salvage';
      }
    }

    const w = this.sampleSplatWeights(wx, wy);
    if (w.road >= 0.45) return 'road';
    if (w.mud >= 0.42) return 'mud';
    if (w.spore >= 0.42) return 'spore';

    // Narrow Roots shortcut strips near river edges away from bridges
    const rootNoise = this.noiseC(wx * 0.0045, wy * 0.0045);
    if (wy < PALISADE_Y - 180 && rootNoise > 0.64 && w.road < 0.25) {
      return 'roots';
    }
    return 'forest';
  }

  private buildCells(): void {
    for (let cy = 0; cy < NAV_ROWS; cy++) {
      for (let cx = 0; cx < NAV_COLS; cx++) {
        const idx = cy * NAV_COLS + cx;
        const wx = cx * CELL_SIZE + CELL_SIZE * 0.5;
        const wy = cy * CELL_SIZE + CELL_SIZE * 0.5;
        const t = this.terrainAt(wx, wy);
        this.terrainGrid[idx] = t;
        this.solidGrid[idx] = t === 'wall' || t === 'river' ? 1 : 0;
      }
    }

    // Mark Ashenford buildings solid
    for (const b of this.buildings) {
      const c0 = clamp(Math.floor(b.collider.x / CELL_SIZE), 0, NAV_COLS - 1);
      const c1 = clamp(Math.floor((b.collider.x + b.collider.w) / CELL_SIZE), 0, NAV_COLS - 1);
      const r0 = clamp(Math.floor(b.collider.y / CELL_SIZE), 0, NAV_ROWS - 1);
      const r1 = clamp(Math.floor((b.collider.y + b.collider.h) / CELL_SIZE), 0, NAV_ROWS - 1);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          this.solidGrid[r * NAV_COLS + c] = 1;
        }
      }
    }
  }

  private isNearImportantSpot(wx: number, wy: number): boolean {
    if (Math.abs(wx - this.roadCenterX(wy)) < 88 && wy >= BOSS_CRATER_POS.y - 80) return true;
    if (Math.abs(wy - PALISADE_Y) < 92) return true;
    if (wy >= VILLAGE_TOP_Y - 24) return true;
    if (this.riverInfoAt(wx, wy).bankDist < 36 || this.bridgeAt(wx, wy)) return true;
    if (Math.hypot(wx - START_POS.x, wy - START_POS.y) < 120) return true;
    if (Math.hypot(wx - WAYSTATION_1_POS.x, wy - WAYSTATION_1_POS.y) < 140) return true;
    if (Math.hypot(wx - WAYSTATION_2_POS.x, wy - WAYSTATION_2_POS.y) < 140) return true;
    if (Math.hypot(wx - BOSS_CRATER_POS.x, wy - BOSS_CRATER_POS.y) < 180) return true;
    for (const cache of this.salvageCaches) {
      if (Math.hypot(wx - cache.x, wy - cache.y) < 76) return true;
    }
    return false;
  }

  private buildTreesAndProps(): void {
    const rng = createMulberry32(99173);

    // Dense decorative impassable border canopy around W/E/N perimeter
    for (let wy = 48; wy < WORLD_HEIGHT - 120; wy += 62) {
      for (let wx = 42; wx < WORLD_WIDTH - 42; wx += 64) {
        const inBorder = wx < BORDER_PX - 12 || wx > WORLD_WIDTH - BORDER_PX + 12 || wy < BORDER_PX - 12;
        if (!inBorder) continue;
        const jx = wx + (rng() - 0.5) * 26;
        const jy = wy + (rng() - 0.5) * 22;
        const z = zoneForWorldY(jy);
        const tex =
          z === 1 ? `tree_z1_${Math.floor(rng() * 3)}` : z === 2 ? `tree_z2_${Math.floor(rng() * 2)}` : `tree_z3_${Math.floor(rng() * 2)}`;
        this.trees.push({ x: jx, y: jy, textureKey: tex, scale: 0.72 + rng() * 0.14, trunkRadius: 16 });
      }
    }

    // Interior clustered groves using Poisson-grid jitter + simplex density
    for (let wy = BORDER_PX + 48; wy < PALISADE_Y - 56; wy += 96) {
      for (let wx = BORDER_PX + 48; wx < WORLD_WIDTH - BORDER_PX - 48; wx += 96) {
        const jx = wx + (rng() - 0.5) * 52;
        const jy = wy + (rng() - 0.5) * 52;
        if (this.isNearImportantSpot(jx, jy)) continue;

        const w = this.sampleSplatWeights(jx, jy);
        if (w.mud > 0.35 || w.road > 0.2) continue;

        const density = this.noiseC(jx * 0.0036 + 4, jy * 0.0036 - 7);
        if (density > 0.08) {
          const z = zoneForWorldY(jy);
          const tex =
            z === 1 ? `tree_z1_${Math.floor(rng() * 3)}` : z === 2 ? `tree_z2_${Math.floor(rng() * 2)}` : `tree_z3_${Math.floor(rng() * 2)}`;
          const cx = clamp(Math.floor(jx / CELL_SIZE), 0, NAV_COLS - 1);
          const cy = clamp(Math.floor(jy / CELL_SIZE), 0, NAV_ROWS - 1);
          this.solidGrid[cy * NAV_COLS + cx] = 1;
          this.trees.push({ x: jx, y: jy, textureKey: tex, scale: 0.66 + rng() * 0.14, trunkRadius: 16 });
        } else if (density > -0.22 && rng() < 0.38) {
          this.props.push({
            x: jx,
            y: jy,
            textureKey: `bush_${Math.floor(rng() * 3)}`,
            scale: undefined as unknown as number,
            solidRadius: 0,
          } as unknown as GroundPropDef);
        }
      }
    }
    // Strip unused property cast cleanly and add Village plaza well + stall + logs + boulders near ruins
    for (let i = 0; i < this.props.length; i++) {
      delete (this.props[i] as unknown as Record<string, unknown>).scale;
    }

    this.props.push(
      { x: 1600, y: 3636, textureKey: 'village_well', solidRadius: 20 },
      { x: 1756, y: 3630, textureKey: 'village_stall', solidRadius: 24 },
      { x: 1440, y: 3660, textureKey: 'village_logs', solidRadius: 12 },
      { x: 1120, y: 3630, textureKey: 'village_logs', solidRadius: 12 },
      { x: 1412, y: 3748, textureKey: 'village_fence', solidRadius: 14 },
      { x: 1788, y: 3748, textureKey: 'village_fence', solidRadius: 14 },
      { x: 1510, y: 420, textureKey: 'prop_boulder', solidRadius: 18 },
      { x: 1700, y: 492, textureKey: 'prop_pillar', solidRadius: 16 },
      { x: 1480, y: 500, textureKey: 'prop_pillar', solidRadius: 16 }
    );

    for (const p of this.props) {
      if (p.solidRadius > 0) {
        const cx = clamp(Math.floor(p.x / CELL_SIZE), 0, NAV_COLS - 1);
        const cy = clamp(Math.floor(p.y / CELL_SIZE), 0, NAV_ROWS - 1);
        this.solidGrid[cy * NAV_COLS + cx] = 1;
      }
    }
  }

  private buildMonsterPatrols(): void {
    const defs: Array<Omit<MonsterSpawnDef, 'zone'>> = [
      // Zone 1 (4 patrols)
      { id: 'pat_z1_boar_1', name: 'Blighted Boar', spriteKey: 'mob_boar', isBoss: false, homeX: 1380, homeY: 3060, patrolRadius: 96, speed: 34 },
      { id: 'pat_z1_boar_2', name: 'Blighted Boar', spriteKey: 'mob_boar', isBoss: false, homeX: 2140, homeY: 3140, patrolRadius: 100, speed: 34 },
      { id: 'pat_z1_hound_1', name: 'Spore-Hound', spriteKey: 'mob_hound', isBoss: false, homeX: 980, homeY: 2620, patrolRadius: 112, speed: 46 },
      { id: 'pat_z1_hound_2', name: 'Spore-Hound', spriteKey: 'mob_hound', isBoss: false, homeX: 2240, homeY: 2540, patrolRadius: 112, speed: 46 },
      // Zone 2 (5 patrols)
      { id: 'pat_z2_puff_1', name: 'Puffcap Brute', spriteKey: 'mob_puffcap', isBoss: false, homeX: 1340, homeY: 2040, patrolRadius: 88, speed: 28 },
      { id: 'pat_z2_puff_2', name: 'Puffcap Brute', spriteKey: 'mob_puffcap', isBoss: false, homeX: 1960, homeY: 1480, patrolRadius: 88, speed: 28 },
      { id: 'pat_z2_stalk_1', name: 'Tendril Stalker', spriteKey: 'mob_stalker', isBoss: false, homeX: 920, homeY: 1920, patrolRadius: 96, speed: 38 },
      { id: 'pat_z2_stalk_2', name: 'Tendril Stalker', spriteKey: 'mob_stalker', isBoss: false, homeX: 2320, homeY: 2040, patrolRadius: 96, speed: 38 },
      { id: 'pat_z2_leech_1', name: 'Mire Leech', spriteKey: 'mob_leech', isBoss: false, homeX: 1520, homeY: 1460, patrolRadius: 104, speed: 44 },
      // Zone 3 (4 patrols)
      { id: 'pat_z3_pike_1', name: 'Hollow Pikeman', spriteKey: 'mob_pikeman', isBoss: false, homeX: 1220, homeY: 960, patrolRadius: 92, speed: 34 },
      { id: 'pat_z3_pike_2', name: 'Hollow Pikeman', spriteKey: 'mob_pikeman', isBoss: false, homeX: 2020, homeY: 880, patrolRadius: 92, speed: 34 },
      { id: 'pat_z3_ash_1', name: 'Ash-Engine Hound', spriteKey: 'mob_ash_hound', isBoss: false, homeX: 1100, homeY: 680, patrolRadius: 120, speed: 52 },
      { id: 'pat_z3_ash_2', name: 'Ash-Engine Hound', spriteKey: 'mob_ash_hound', isBoss: false, homeX: 2080, homeY: 640, patrolRadius: 120, speed: 52 },
      // Boss
      { id: 'boss_colossus', name: 'The Leaking Colossus', spriteKey: 'mob_boss', isBoss: true, homeX: BOSS_CRATER_POS.x, homeY: BOSS_CRATER_POS.y, patrolRadius: 48, speed: 22 },
    ];

    for (const d of defs) {
      // Snap home position onto nearest non-solid cell so patrols never spawn inside trees/water
      let hx = d.homeX;
      let hy = d.homeY;
      if (this.isSolidAt(hx, hy, 12)) {
        outer: for (let r = 1; r <= 4; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const cx = d.homeX + dx * CELL_SIZE;
              const cy = d.homeY + dy * CELL_SIZE;
              if (!this.isSolidAt(cx, cy, 12)) {
                hx = cx;
                hy = cy;
                break outer;
              }
            }
          }
        }
      }
      this.patrols.push({ ...d, homeX: hx, homeY: hy, zone: zoneForWorldY(hy) });
    }
  }

  public isNavigableCell(cx: number, cy: number, transport: TransportTier): boolean {
    if (cx < 0 || cx >= NAV_COLS || cy < 0 || cy >= NAV_ROWS) return false;
    const idx = cy * NAV_COLS + cx;
    if (this.solidGrid[idx] === 1) return false;
    if (transport !== 'backpack' && this.terrainGrid[idx] === 'roots') return false;
    return true;
  }

  public isSolidAt(wx: number, wy: number, radius = 0): boolean {
    const checkPt = (px: number, py: number): boolean => {
      if (px < BORDER_PX || px >= WORLD_WIDTH - BORDER_PX || py < BORDER_PX || py >= WORLD_HEIGHT - 64) {
        return true;
      }
      const cx = Math.floor(px / CELL_SIZE);
      const cy = Math.floor(py / CELL_SIZE);
      if (cx < 0 || cx >= NAV_COLS || cy < 0 || cy >= NAV_ROWS) return true;
      if (this.solidGrid[cy * NAV_COLS + cx] === 1) return true;
      // Smooth continuous river & palisade check
      if (Math.abs(py - PALISADE_Y) <= 12 && Math.abs(px - GATE_POS.x) > GATE_HALF_WIDTH) return true;
      if (this.riverInfoAt(px, py).inRiver && !this.bridgeAt(px, py)) return true;
      return false;
    };

    if (radius <= 0) return checkPt(wx, wy);
    return (
      checkPt(wx, wy) ||
      checkPt(wx - radius, wy) ||
      checkPt(wx + radius, wy) ||
      checkPt(wx, wy - radius) ||
      checkPt(wx, wy + radius)
    );
  }

  public hasLineOfSight(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    transport: TransportTier,
    clearance = 10
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return true;
    const steps = Math.ceil(dist / 10);
    const nx = -dy / dist;
    const ny = dx / dist;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (this.isSolidAt(px, py, clearance)) return false;
      if (transport !== 'backpack') {
        if (this.terrainAt(px, py) === 'roots') return false;
        if (this.terrainAt(px + nx * clearance, py + ny * clearance) === 'roots') return false;
        if (this.terrainAt(px - nx * clearance, py - ny * clearance) === 'roots') return false;
      }
    }
    return true;
  }

  public canRefillWaterskinAt(wx: number, wy: number): boolean {
    if (this.bridgeAt(wx, wy)) return true;
    return this.riverInfoAt(wx, wy).bankDist <= 48;
  }
}
