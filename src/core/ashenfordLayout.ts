export const ASHENFORD_PLATEAU_Y = 0.8;

export const ASHENFORD_BOUNDS = {
  minX: 350,
  maxX: 450,
  minZ: 980,
  maxZ: 1048,
} as const;

export const GATE_POS = { x: 400, z: 980 } as const;
export const START_POS = { x: 400, z: 968 } as const;
export const WELL_POS = { x: 400, z: 1014 } as const;
export const BLACKSMITH_FORGE_POS = { x: 436.1, z: 1003.0 } as const;

export interface AshenfordHouseDef {
  cx: number;
  cz: number;
  wSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  dSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  rotY: number;
  roofTintHex: number;
  laneTarget: readonly [number, number];
}

const house = (
  cx: number,
  cz: number,
  wSegs: 2 | 3,
  dSegs: 2 | 3,
  tx: number,
  tz: number,
  roofTintHex: number
): AshenfordHouseDef => ({
  cx,
  cz,
  wSegs,
  dSegs,
  rotY: Math.atan2(tx - cx, tz - cz),
  roofTintHex,
  laneTarget: [tx, tz],
});

// 15 irregularly clustered full-roofed houses with doors facing inward toward lanes/plaza & subtle perimeter stagger
export const ASHENFORD_HOUSES: readonly AshenfordHouseDef[] = [
  // NW Barracks & Hall Cluster
  house(361.5, 989.0, 3, 2, 372.0, 1004.0, 0xffffff),
  house(374.5, 991.5, 2, 3, 381.0, 1008.0, 0xdfd4c6),
  house(386.5, 991.5, 2, 2, 399.0, 998.0, 0xcdd6c9),
  house(362.0, 1004.5, 2, 3, 378.0, 1013.0, 0xe5cec0),

  // NE Market & Quartermaster Cluster
  house(414.5, 990.5, 2, 3, 402.0, 996.0, 0xd8c5b8),
  house(426.0, 989.0, 3, 2, 421.0, 1007.0, 0xffffff),
  house(440.5, 991.0, 2, 2, 429.0, 1008.0, 0xcdd6c9),
  house(424.5, 1001.5, 2, 2, 407.0, 1013.0, 0xdfd4c6),

  // SW Garrison Cottage Cluster
  house(362.5, 1039.5, 3, 2, 374.0, 1026.0, 0xe5cec0),
  house(377.0, 1037.0, 2, 2, 389.0, 1023.0, 0xffffff),
  house(385.5, 1026.0, 2, 2, 397.0, 1016.0, 0xd8c5b8),
  house(388.5, 1040.5, 2, 2, 398.0, 1026.0, 0xdfd4c6),

  // SE Wainwright & Granary Cluster
  house(413.5, 1037.5, 2, 3, 403.0, 1024.0, 0xcdd6c9),
  house(427.5, 1040.5, 3, 2, 422.0, 1026.0, 0xffffff),
  house(441.0, 1036.5, 2, 2, 429.0, 1024.0, 0xe5cec0),
];

export function getHouseDoorPos(h: AshenfordHouseDef): readonly [number, number] {
  const step = h.dSegs + 0.6;
  return [h.cx + Math.sin(h.rotY) * step, h.cz + Math.cos(h.rotY) * step];
}

// Connected primary & branching footpaths from central plaza to house doorways, Market District, ruins & stables
export const ASHENFORD_FOOTPATHS: ReadonlyArray<readonly [number, number, number, number]> = [
  ...ASHENFORD_HOUSES.map((h) => {
    const [dx, dz] = getHouseDoorPos(h);
    return [dx, dz, h.laneTarget[0], h.laneTarget[1]] as const;
  }),
  [434.5, 1003.5, 419.0, 1012.0], // Blacksmith Ruin -> East plaza lane
  [419.0, 1012.0, 404.0, 1014.0], // East plaza lane -> Central Well Plaza
  [367.5, 1025.0, 381.0, 1016.0], // Apothecary Ruin -> West plaza lane
  [381.0, 1016.0, 396.0, 1014.0], // West plaza lane -> Central Well Plaza
  [424.5, 1024.0, 411.0, 1016.0], // Stables West entrance -> Plaza East spur
  [392.0, 1012.0, 390.0, 1003.0], // Central plaza -> NW Market District flank
];

export interface AshenfordFacilityDef {
  id: 'blacksmith' | 'apothecary' | 'stables' | 'wall';
  badgeText: string;
  hoverLabel: string;
  cx: number;
  cz: number;
  badgeYOffset: number;
  rotY: number;
  halfW: number;
  halfD: number;
}

export const ASHENFORD_FACILITIES: readonly AshenfordFacilityDef[] = [
  {
    id: 'blacksmith',
    badgeText: '⚒ Blacksmith (Ruin)',
    hoverLabel: 'Garrison Smithy Ruins (Garrick)',
    cx: 438.5,
    cz: 1002.5,
    badgeYOffset: 3.1,
    rotY: -Math.PI / 2 + 0.12,
    halfW: 3.6,
    halfD: 4.0,
  },
  {
    id: 'apothecary',
    badgeText: '⚗ Apothecary (Ruin)',
    hoverLabel: 'Alchemical Dispensary Ruins (Maren)',
    cx: 363.5,
    cz: 1026.0,
    badgeYOffset: 3.1,
    rotY: Math.PI / 2 - 0.14,
    halfW: 3.6,
    halfD: 4.0,
  },
  {
    id: 'stables',
    badgeText: '🐎 Stables (Lv.0)',
    hoverLabel: 'Wainwright & Stables Pen (Alden)',
    cx: 433.5,
    cz: 1024.0,
    badgeYOffset: 3.2,
    rotY: 0,
    halfW: 8.5,
    halfD: 4.2,
  },
  {
    id: 'wall',
    badgeText: 'Wall & Watch (Lv.0)',
    hoverLabel: 'North Gate & Watch (Capt. Serra)',
    cx: 400.0,
    cz: 981.5,
    badgeYOffset: 11.4,
    rotY: 0,
    halfW: 6.2,
    halfD: 3.0,
  },
];

export function isPointInsideHouse(x: number, z: number, h: AshenfordHouseDef, margin = 0): boolean {
  const dx = x - h.cx;
  const dz = z - h.cz;
  const c = Math.cos(-h.rotY);
  const s = Math.sin(-h.rotY);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= h.wSegs + margin && Math.abs(lz) <= h.dSegs + margin;
}

export function isInsideAshenfordFootprint(x: number, z: number, margin = 0): boolean {
  if (
    x < ASHENFORD_BOUNDS.minX - margin ||
    x > ASHENFORD_BOUNDS.maxX + margin ||
    z < ASHENFORD_BOUNDS.minZ - margin ||
    z > ASHENFORD_BOUNDS.maxZ + margin
  ) {
    return false;
  }
  if (Math.hypot(x - WELL_POS.x, z - WELL_POS.z) <= 2.6 + margin) return true;
  for (const h of ASHENFORD_HOUSES) {
    if (isPointInsideHouse(x, z, h, margin + 0.35)) return true;
  }
  for (const f of ASHENFORD_FACILITIES) {
    if (f.id === 'wall') continue;
    if (Math.abs(x - f.cx) <= f.halfW + margin && Math.abs(z - f.cz) <= f.halfD + margin) return true;
  }
  return false;
}

export function getAshenfordHoverLabel(x: number, z: number): string | undefined {
  if (
    x < ASHENFORD_BOUNDS.minX - 2.2 ||
    x > ASHENFORD_BOUNDS.maxX + 2.2 ||
    z < ASHENFORD_BOUNDS.minZ - 2.2 ||
    z > ASHENFORD_BOUNDS.maxZ + 2.2
  ) {
    return undefined;
  }
  for (const f of ASHENFORD_FACILITIES) {
    if (Math.abs(x - f.cx) <= f.halfW + 0.8 && Math.abs(z - f.cz) <= f.halfD + 0.8) {
      return f.hoverLabel;
    }
  }
  for (const h of ASHENFORD_HOUSES) {
    if (isPointInsideHouse(x, z, h, 0.7)) {
      return 'Garrison Quarter-House';
    }
  }
  if (Math.hypot(x - WELL_POS.x, z - WELL_POS.z) <= 3.0) {
    return 'Ashenford Garrison Well';
  }
  return undefined;
}
