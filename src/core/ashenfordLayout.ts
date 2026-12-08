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

export interface AshenfordHouseDef {
  cx: number;
  cz: number;
  wSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  dSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  rotY: number;
  roofTintHex: number;
}

// 15 irregularly clustered full-roofed houses inside the 100x68m Ashenford Garrison-Town
export const ASHENFORD_HOUSES: readonly AshenfordHouseDef[] = [
  // NW Barracks & Hall Cluster
  { cx: 362.0, cz: 989.5, wSegs: 3, dSegs: 2, rotY: 0.24, roofTintHex: 0xffffff },
  { cx: 373.5, cz: 988.5, wSegs: 2, dSegs: 3, rotY: -0.18, roofTintHex: 0xdfd4c6 },
  { cx: 386.5, cz: 991.5, wSegs: 2, dSegs: 2, rotY: 0.35, roofTintHex: 0xcdd6c9 },
  { cx: 363.5, cz: 1001.5, wSegs: 2, dSegs: 3, rotY: Math.PI / 2 - 0.22, roofTintHex: 0xe5cec0 },

  // NE Market & Quartermaster Cluster
  { cx: 414.5, cz: 990.5, wSegs: 2, dSegs: 3, rotY: -0.28, roofTintHex: 0xd8c5b8 },
  { cx: 426.5, cz: 989.0, wSegs: 3, dSegs: 2, rotY: 0.16, roofTintHex: 0xffffff },
  { cx: 440.0, cz: 991.5, wSegs: 2, dSegs: 2, rotY: -0.36, roofTintHex: 0xcdd6c9 },
  { cx: 424.5, cz: 1000.0, wSegs: 2, dSegs: 2, rotY: 0.28, roofTintHex: 0xdfd4c6 },

  // SW Garrison Cottage Cluster
  { cx: 362.5, cz: 1039.0, wSegs: 3, dSegs: 2, rotY: Math.PI - 0.25, roofTintHex: 0xe5cec0 },
  { cx: 376.0, cz: 1038.5, wSegs: 2, dSegs: 2, rotY: Math.PI + 0.32, roofTintHex: 0xffffff },
  { cx: 387.5, cz: 1026.5, wSegs: 2, dSegs: 2, rotY: Math.PI - 0.15, roofTintHex: 0xd8c5b8 },
  { cx: 386.5, cz: 1040.0, wSegs: 2, dSegs: 2, rotY: Math.PI + 0.20, roofTintHex: 0xdfd4c6 },

  // SE Wainwright & Granary Cluster
  { cx: 414.5, cz: 1039.0, wSegs: 2, dSegs: 3, rotY: Math.PI + 0.22, roofTintHex: 0xcdd6c9 },
  { cx: 427.5, cz: 1040.0, wSegs: 3, dSegs: 2, rotY: Math.PI - 0.30, roofTintHex: 0xffffff },
  { cx: 440.5, cz: 1037.5, wSegs: 2, dSegs: 2, rotY: Math.PI + 0.38, roofTintHex: 0xe5cec0 },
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
    badgeText: '🛡 Wall & Watch (Lv.0)',
    hoverLabel: 'North Gate & Watch (Capt. Serra)',
    cx: 400.0,
    cz: 981.5,
    badgeYOffset: 5.2,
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
