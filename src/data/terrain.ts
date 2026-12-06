import type { SpecialistId } from './specialists.ts';

export type TransportTier = 'backpack' | 'mule' | 'cart';

export const BLIGHT_CORE_CONTAGION_STEPS = 6;
export const WATERSKIN_REFRESHED_STEPS = 6;

export type TerrainType =
  | 'gate'
  | 'wall'
  | 'forest'
  | 'trail'
  | 'roots'
  | 'mud'
  | 'spore'
  | 'river'
  | 'river_bridge'
  | 'salvage'
  | 'waystation'
  | 'crater';

export interface TerrainMeta {
  type: TerrainType;
  label: string;
  baseStam: number;
  baseSust: number;
  passable: boolean;
}

export const TERRAIN_CATALOG: Record<TerrainType, TerrainMeta> = {
  gate: { type: 'gate', label: 'Ashenford Gate', baseStam: 0, baseSust: 0, passable: true },
  wall: { type: 'wall', label: 'Palisade Wall', baseStam: 0, baseSust: 0, passable: false },
  forest: { type: 'forest', label: 'Forest', baseStam: 3, baseSust: 2, passable: true },
  trail: { type: 'trail', label: 'Worn Trail', baseStam: 2, baseSust: 1, passable: true },
  roots: { type: 'roots', label: 'Narrow Roots', baseStam: 2, baseSust: 1, passable: true },
  mud: { type: 'mud', label: 'Mire / Mud', baseStam: 5, baseSust: 3, passable: true },
  spore: { type: 'spore', label: 'Spore Fog', baseStam: 4, baseSust: 2, passable: true },
  river: { type: 'river', label: 'River', baseStam: 0, baseSust: 0, passable: false },
  river_bridge: { type: 'river_bridge', label: 'River Bridge', baseStam: 3, baseSust: 2, passable: true },
  salvage: { type: 'salvage', label: 'War Salvage', baseStam: 3, baseSust: 2, passable: true },
  waystation: { type: 'waystation', label: 'Waystation', baseStam: 2, baseSust: 1, passable: true },
  crater: { type: 'crater', label: 'Boss Crater', baseStam: 4, baseSust: 2, passable: true },
};

export interface StepCostResult {
  allowed: boolean;
  reason?: string;
  stamCost: number;
  sustCost: number;
  wheelDelta: number;
  calmDelta: number;
  blightChance: number;
  badgeText: string;
  isDanger: boolean;
}

export function computeStepCost(
  terrain: TerrainType,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[]
): StepCostResult {
  const meta = TERRAIN_CATALOG[terrain];
  if (!meta.passable) {
    return {
      allowed: false,
      reason: terrain === 'river' ? 'Impassable River' : 'Palisade Wall',
      stamCost: 0,
      sustCost: 0,
      wheelDelta: 0,
      calmDelta: 0,
      blightChance: 0,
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
      stamCost: 0,
      sustCost: 0,
      wheelDelta: 0,
      calmDelta: 0,
      blightChance: 0,
      badgeText: `${meta.label}: Blocked (${tLabel})`,
      isDanger: true,
    };
  }

  let stamCost = meta.baseStam;
  const sustCost = meta.baseSust;
  let wheelDelta = 0;
  let calmDelta = 0;
  let blightChance = 0;

  if (terrain === 'roots' && hasScout) {
    stamCost = 1;
  } else if (terrain === 'mud' && transport === 'cart') {
    stamCost = hasVanguard ? 6 : 9;
    wheelDelta = -4;
  } else if (terrain === 'spore') {
    blightChance = hasCook ? 10 : 40;
    if (transport === 'mule' && !hasVanguard) {
      calmDelta = -15;
    }
  }

  const parts = [`-${stamCost} Stam`, `-${sustCost} Sust`];
  if (wheelDelta < 0) parts.push(`${wheelDelta} Wheel`);
  if (calmDelta < 0) parts.push(`${calmDelta} Calm`);
  if (blightChance > 0) parts.push(`${blightChance}% Blight`);

  return {
    allowed: true,
    stamCost,
    sustCost,
    wheelDelta,
    calmDelta,
    blightChance,
    badgeText: `${meta.label}: ${parts.join(' / ')}`,
    isDanger: wheelDelta < 0 || blightChance > 0,
  };
}

export function canRefillWaterskinAt(
  grid: readonly (readonly { terrain: TerrainType }[])[],
  x: number,
  y: number
): boolean {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;
  if (x < 0 || x >= cols || y < 0 || y >= rows) return false;
  if (grid[y][x].terrain === 'river_bridge') return true;
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  return dirs.some(([dx, dy]) => {
    const nx = x + dx;
    const ny = y + dy;
    return nx >= 0 && nx < cols && ny >= 0 && ny < rows && grid[ny][nx].terrain === 'river';
  });
}
