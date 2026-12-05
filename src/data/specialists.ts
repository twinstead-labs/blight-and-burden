export type SpecialistId = 'vanguard' | 'hunter' | 'scout' | 'cook' | 'tinker' | 'herbalist';
export type PositionTag = 'Melee' | 'Ranged/Support' | 'Flexible';

export interface SpecialistBlueprint {
  id: SpecialistId;
  primaryName: string;
  title: string;
  tag: PositionTag;
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    spd: number;
  };
  portraitPath: string;
  spriteKey: string;
  passiveName: string;
  passiveSummary: string;
}

export const SPECIALISTS: Record<SpecialistId, SpecialistBlueprint> = {
  vanguard: {
    id: 'vanguard',
    primaryName: 'Torin',
    title: 'Vanguard',
    tag: 'Melee',
    baseStats: { hp: 110, atk: 10, def: 9, spd: 5 },
    portraitPath: './assets/portraits/vanguard.png',
    spriteKey: 'hero_vanguard',
    passiveName: 'Caravan Muscle',
    passiveSummary: 'Cart Mud cost 2x -> 1.25x; prevents Mule panic in Spore Fog.',
  },
  hunter: {
    id: 'hunter',
    primaryName: 'Rowan',
    title: 'Hunter',
    tag: 'Ranged/Support',
    baseStats: { hp: 75, atk: 16, def: 4, spd: 8 },
    portraitPath: './assets/portraits/hunter.png',
    spriteKey: 'hero_hunter',
    passiveName: "Butcher's Eye",
    passiveSummary: '+1 Clean Meat on hunt tiles & +1 bonus Monster Part after combat.',
  },
  scout: {
    id: 'scout',
    primaryName: 'Pip',
    title: 'Scout',
    tag: 'Flexible',
    baseStats: { hp: 70, atk: 12, def: 4, spd: 10 },
    portraitPath: './assets/portraits/scout.png',
    spriteKey: 'hero_scout',
    passiveName: 'Pathfinder',
    passiveSummary: '+1 Fog-of-War radius, peeks adjacent danger, Narrow Roots 6 -> 4 Stam.',
  },
  cook: {
    id: 'cook',
    primaryName: 'Bramwell',
    title: 'Field Cook',
    tag: 'Flexible',
    baseStats: { hp: 85, atk: 10, def: 6, spd: 6 },
    portraitPath: './assets/portraits/cook.png',
    spriteKey: 'hero_cook',
    passiveName: 'Torchbearer',
    passiveSummary: 'Cuts Spore Fog Blighted proc chance 40% -> 10% for entire party.',
  },
  tinker: {
    id: 'tinker',
    primaryName: 'Tamsin',
    title: 'Tinker',
    tag: 'Melee',
    baseStats: { hp: 80, atk: 11, def: 7, spd: 5 },
    portraitPath: './assets/portraits/tinker.png',
    spriteKey: 'hero_tinker',
    passiveName: 'Salvager & Miner',
    passiveSummary: '+1 yield on Crystal/Timber tiles & 50% chance to save Pickaxe durability.',
  },
  herbalist: {
    id: 'herbalist',
    primaryName: 'Oona',
    title: 'Herbalist',
    tag: 'Ranged/Support',
    baseStats: { hp: 60, atk: 6, def: 3, spd: 7 },
    portraitPath: './assets/portraits/herbalist.png',
    spriteKey: 'hero_herbalist',
    passiveName: 'Forager & Purifier',
    passiveSummary: '+1 Wild Herbs on flora tiles & 50% chance to save Filter Kettle durability.',
  },
};

export const STARTER_PARTY_IDS: SpecialistId[] = ['vanguard', 'hunter', 'cook', 'herbalist'];

export const RECRUIT_NAME_POOL: readonly string[] = [
  'Caleb',
  'Fenna',
  'Orin',
  'Brynn',
  'Hal',
  'Mylo',
  'Doren',
  'Vesper',
];

export function pickUniqueRecruitName(id: SpecialistId, usedNames: readonly string[]): string {
  const used = new Set(usedNames);
  const primary = SPECIALISTS[id].primaryName;
  if (!used.has(primary)) return primary;
  const fallback = RECRUIT_NAME_POOL.find((n) => !used.has(n));
  if (fallback) return fallback;
  return `${primary} II`;
}
