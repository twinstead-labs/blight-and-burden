import type { SpecialistId } from './specialists.ts';

export type TransportTier = 'backpack' | 'mule' | 'cart';

export const COST_UNIT_M = 20;
export const BLIGHT_CORE_CONTAGION_M = 90;
export const WATERSKIN_REFRESHED_M = 140;
export const SPORE_ROLL_INTERVAL_M = 25;
export const BASE_MOVE_SPEED_MPS = 3.5;

export type TerrainType =
  | 'village'
  | 'gate'
  | 'wall'
  | 'road'
  | 'forest'
  | 'roots'
  | 'mud'
  | 'spore'
  | 'river'
  | 'bridge'
  | 'salvage'
  | 'waystation'
  | 'poi'
  | 'crater';

export interface TerrainMeta {
  type: TerrainType;
  label: string;
  stamPer20M: number;
  sustPer20M: number;
  speedMult: number;
  passable: boolean;
}

export const TERRAIN_CATALOG: Record<TerrainType, TerrainMeta> = {
  village: { type: 'village', label: 'Ashenford Fortress', stamPer20M: 0, sustPer20M: 0, speedMult: 1.06, passable: true },
  gate: { type: 'gate', label: 'Ashenford North Gate', stamPer20M: 0, sustPer20M: 0, speedMult: 1.05, passable: true },
  wall: { type: 'wall', label: 'Mountain / Palisade', stamPer20M: 0, sustPer20M: 0, speedMult: 0, passable: false },
  road: { type: 'road', label: 'Main Dirt Road', stamPer20M: 2.0, sustPer20M: 1.0, speedMult: 1.15, passable: true },
  forest: { type: 'forest', label: 'Woodland', stamPer20M: 3.0, sustPer20M: 1.5, speedMult: 1.0, passable: true },
  roots: { type: 'roots', label: 'Narrow Roots', stamPer20M: 2.4, sustPer20M: 1.2, speedMult: 0.9, passable: true },
  mud: { type: 'mud', label: 'Mire / Mud', stamPer20M: 6.0, sustPer20M: 2.8, speedMult: 0.70, passable: true },
  spore: { type: 'spore', label: 'Spore Fog', stamPer20M: 4.5, sustPer20M: 2.0, speedMult: 0.9, passable: true },
  river: { type: 'river', label: 'River', stamPer20M: 0, sustPer20M: 0, speedMult: 0, passable: false },
  bridge: { type: 'bridge', label: 'Arched Bridge', stamPer20M: 3.0, sustPer20M: 1.5, speedMult: 1.0, passable: true },
  salvage: { type: 'salvage', label: 'War Salvage', stamPer20M: 3.0, sustPer20M: 1.5, speedMult: 1.0, passable: true },
  waystation: { type: 'waystation', label: 'Waystation Sanctuary', stamPer20M: 0, sustPer20M: 0, speedMult: 1.04, passable: true },
  poi: { type: 'poi', label: 'Landmark', stamPer20M: 2.0, sustPer20M: 1.0, speedMult: 1.0, passable: true },
  crater: { type: 'crater', label: 'Boss Crater', stamPer20M: 4.5, sustPer20M: 2.0, speedMult: 0.9, passable: true },
};

export interface TerrainRateResult {
  allowed: boolean;
  reason?: string;
  stamPer20M: number;
  sustPer20M: number;
  wheelPer20M: number;
  calmPer15M: number;
  blightChancePer15M: number;
  speedMult: number;
  badgeText: string;
  isDanger: boolean;
}

export function computeTerrainRates(
  terrain: TerrainType,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[]
): TerrainRateResult {
  const meta = TERRAIN_CATALOG[terrain];
  if (!meta.passable) {
    return {
      allowed: false,
      reason: terrain === 'river' ? 'Impassable River' : 'Fortress Wall',
      stamPer20M: 0,
      sustPer20M: 0,
      wheelPer20M: 0,
      calmPer15M: 0,
      blightChancePer15M: 0,
      speedMult: 0,
      badgeText: `${meta.label}: Impassable`,
      isDanger: true,
    };
  }

  const hasVanguard = partyClasses.includes('vanguard');
  const hasScout = partyClasses.includes('scout');
  const hasCook = partyClasses.includes('cook');

  if (terrain === 'roots' && transport !== 'backpack') {
    const tLabel = transport === 'cart' ? 'Cart' : 'Mule';
    return {
      allowed: false,
      reason: `Blocked: ${tLabel}`,
      stamPer20M: 0,
      sustPer20M: 0,
      wheelPer20M: 0,
      calmPer15M: 0,
      blightChancePer15M: 0,
      speedMult: 0,
      badgeText: `${meta.label}: Blocked (${tLabel})`,
      isDanger: true,
    };
  }

  let stamPer20M = meta.stamPer20M;
  let sustPer20M = meta.sustPer20M;
  let wheelPer20M = 0;
  let calmPer15M = 0;
  let blightChancePer15M = 0;
  let speedMult = meta.speedMult;

  if (terrain === 'roots' && hasScout) {
    stamPer20M = 1.5;
    sustPer20M = 1.0;
    speedMult = 1.0;
  } else if (terrain === 'mud' && transport === 'cart') {
    stamPer20M = hasVanguard ? 7.0 : 9.5;
    wheelPer20M = -3.5;
    speedMult = hasVanguard ? 0.72 : 0.62;
  } else if (terrain === 'spore') {
    blightChancePer15M = hasCook ? 6 : 25;
    if (transport === 'mule' && !hasVanguard) {
      calmPer15M = -15;
    }
  }

  const fmt = (n: number) => n.toFixed(1).replace(/\.0$/, '');
  const parts =
    stamPer20M === 0 && sustPer20M === 0
      ? ['Safe Zone']
      : [`~${fmt(stamPer20M)} Stam / 20m`, `${fmt(sustPer20M)} Sust`];
  if (wheelPer20M < 0) parts.push(`${wheelPer20M} Wheel`);
  if (calmPer15M < 0) parts.push(`${calmPer15M} Calm`);
  if (blightChancePer15M > 0) parts.push(`${blightChancePer15M}% Blight`);

  return {
    allowed: true,
    stamPer20M,
    sustPer20M,
    wheelPer20M,
    calmPer15M,
    blightChancePer15M,
    speedMult,
    badgeText: `${meta.label} · ${parts.join(' / ')}`,
    isDanger: wheelPer20M < 0 || blightChancePer15M > 0,
  };
}
