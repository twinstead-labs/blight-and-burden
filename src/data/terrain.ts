import type { SpecialistId } from './specialists.ts';

export type TransportTier = 'backpack' | 'mule' | 'cart';

export const PIXELS_PER_METER = 32;
export const COST_UNIT_PX = 640; // 20m standard march unit
export const BLIGHT_CORE_CONTAGION_PX = 640; // Every 20m
export const WATERSKIN_REFRESHED_PX = 1280; // 40m
export const SPORE_ROLL_INTERVAL_PX = 320; // 10m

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
  | 'crater';

export interface TerrainMeta {
  type: TerrainType;
  label: string;
  stamPer640Px: number;
  sustPer640Px: number;
  speedMult: number;
  passable: boolean;
}

export const TERRAIN_CATALOG: Record<TerrainType, TerrainMeta> = {
  village: { type: 'village', label: 'Ashenford Village', stamPer640Px: 0, sustPer640Px: 0, speedMult: 1.06, passable: true },
  gate: { type: 'gate', label: 'Ashenford Gate', stamPer640Px: 0, sustPer640Px: 0, speedMult: 1.05, passable: true },
  wall: { type: 'wall', label: 'Palisade Wall', stamPer640Px: 0, sustPer640Px: 0, speedMult: 0, passable: false },
  road: { type: 'road', label: 'Main Dirt Road', stamPer640Px: 5.0, sustPer640Px: 2.5, speedMult: 1.12, passable: true },
  forest: { type: 'forest', label: 'Woodland', stamPer640Px: 7.5, sustPer640Px: 5.0, speedMult: 1.0, passable: true },
  roots: { type: 'roots', label: 'Narrow Roots', stamPer640Px: 5.0, sustPer640Px: 2.5, speedMult: 0.9, passable: true },
  mud: { type: 'mud', label: 'Mire / Mud', stamPer640Px: 12.5, sustPer640Px: 7.5, speedMult: 0.72, passable: true },
  spore: { type: 'spore', label: 'Spore Fog', stamPer640Px: 10.0, sustPer640Px: 5.0, speedMult: 0.9, passable: true },
  river: { type: 'river', label: 'River', stamPer640Px: 0, sustPer640Px: 0, speedMult: 0, passable: false },
  bridge: { type: 'bridge', label: 'Wooden Bridge', stamPer640Px: 7.5, sustPer640Px: 5.0, speedMult: 1.0, passable: true },
  salvage: { type: 'salvage', label: 'War Salvage', stamPer640Px: 7.5, sustPer640Px: 5.0, speedMult: 1.0, passable: true },
  waystation: { type: 'waystation', label: 'Waystation Sanctuary', stamPer640Px: 0, sustPer640Px: 0, speedMult: 1.04, passable: true },
  crater: { type: 'crater', label: 'Boss Crater', stamPer640Px: 10.0, sustPer640Px: 5.0, speedMult: 0.9, passable: true },
};

export interface TerrainRateResult {
  allowed: boolean;
  reason?: string;
  stamPer640Px: number;
  sustPer640Px: number;
  wheelPer640Px: number;
  calmPer320Px: number;
  blightChancePer320Px: number;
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
      reason: terrain === 'river' ? 'Impassable River' : 'Palisade Wall',
      stamPer640Px: 0,
      sustPer640Px: 0,
      wheelPer640Px: 0,
      calmPer320Px: 0,
      blightChancePer320Px: 0,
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
      stamPer640Px: 0,
      sustPer640Px: 0,
      wheelPer640Px: 0,
      calmPer320Px: 0,
      blightChancePer320Px: 0,
      speedMult: 0,
      badgeText: `${meta.label}: Blocked (${tLabel})`,
      isDanger: true,
    };
  }

  let stamPer640Px = meta.stamPer640Px;
  const sustPer640Px = meta.sustPer640Px;
  let wheelPer640Px = 0;
  let calmPer320Px = 0;
  let blightChancePer320Px = 0;
  let speedMult = meta.speedMult;

  if (terrain === 'roots' && hasScout) {
    stamPer640Px = 2.5;
    speedMult = 1.0;
  } else if (terrain === 'mud' && transport === 'cart') {
    stamPer640Px = hasVanguard ? 15.0 : 22.5;
    wheelPer640Px = -10;
    speedMult = hasVanguard ? 0.72 : 0.6;
  } else if (terrain === 'spore') {
    blightChancePer320Px = hasCook ? 10 : 40;
    if (transport === 'mule' && !hasVanguard) {
      calmPer320Px = -15;
    }
  }

  const costParts =
    stamPer640Px === 0 && sustPer640Px === 0
      ? ['Safe Zone']
      : [`-${stamPer640Px.toFixed(1).replace(/\.0$/, '')} Stam`, `-${sustPer640Px.toFixed(1).replace(/\.0$/, '')} Sust / 20m`];
  if (wheelPer640Px < 0) costParts.push(`${wheelPer640Px} Wheel`);
  if (calmPer320Px < 0) costParts.push(`${calmPer320Px} Calm`);
  if (blightChancePer320Px > 0) costParts.push(`${blightChancePer320Px}% Blight`);

  return {
    allowed: true,
    stamPer640Px,
    sustPer640Px,
    wheelPer640Px,
    calmPer320Px,
    blightChancePer320Px,
    speedMult,
    badgeText: `${meta.label} · ${costParts.join(' / ')}`,
    isDanger: wheelPer640Px < 0 || blightChancePer320Px > 0,
  };
}
