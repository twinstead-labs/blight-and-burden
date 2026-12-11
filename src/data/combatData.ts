import type { SpecialistId } from './specialists.ts';
import type { MonsterArchetype, ZoneId } from '../core/WorldMap.ts';

export const MAX_LEVEL = 8;

/**
 * EXP required to advance from level `L` (index `L - 1`) to `L + 1`.
 * Cumulative Lv.1 -> Lv.8 = 100 + 180 + 280 + 400 + 540 + 700 + 900 = 3,100 XP.
 */
export const XP_TO_NEXT_LEVEL: readonly number[] = [100, 180, 280, 400, 540, 700, 900];

export const ZONE_RECOMMENDED_LEVEL: Record<ZoneId, number> = {
  1: 3,
  2: 6,
  3: 8,
};

export const MILESTONE_LABELS: Record<number, { title: string; summary: string }> = {
  2: { title: 'Field Hardened', summary: '+5% Crit Chance & -15% personal Overworld Stamina burn' },
  3: { title: 'Skill Upgrade I', summary: 'Primary signature skill enhanced' },
  4: { title: 'Blight Veteran', summary: '+15% DMG vs Bosses/Night Stalkers & +10% Base Max HP' },
  5: { title: 'Skill Upgrade II', summary: 'Apex tactical/core skill enhanced' },
  6: { title: 'Tactical Edge', summary: 'Start combat with +1 VP (max 6) & +1 Move on Round 1' },
  7: { title: 'Iron Will', summary: 'Immune to Exhausted on Round 1 & +10% Base Max HP' },
  8: { title: 'Grand Mastery', summary: '+15% DMG & +10% Crit Chance on all skills' },
};

export type EnemyAiArchetype = 'bruiser' | 'flanker' | 'hexer' | 'commander';

export type SkillTargetKind = 'enemy' | 'ally' | 'tile' | 'self';

export type SkillIconKey =
  | 'shield'
  | 'bulwark'
  | 'cleave'
  | 'bow'
  | 'snipe'
  | 'volley'
  | 'dirks'
  | 'expose'
  | 'shadow'
  | 'cleaver'
  | 'flare'
  | 'rally'
  | 'wrench'
  | 'trap'
  | 'breach'
  | 'lancet'
  | 'triage'
  | 'mist';

export interface CombatSkillDef {
  id: string;
  name: string;
  vpCost: 0 | 1 | 2;
  minRange: number;
  maxRange: number;
  targetKind: SkillTargetKind;
  areaShape: 'single' | 'front_arc_3' | 'box_2x2' | 'box_3x3' | 'aura_r2' | 'area_3x2';
  iconKey: SkillIconKey;
  requiresLos?: boolean;
  summary: string;
  lv3Note?: string;
  lv5Note?: string;
}

export interface SpecialistCombatKit {
  id: SpecialistId;
  rigId: string;
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    move: number;
  };
  skills: [CombatSkillDef, CombatSkillDef, CombatSkillDef];
}

export const SPECIALIST_COMBAT_KITS: Record<SpecialistId, SpecialistCombatKit> = {
  vanguard: {
    id: 'vanguard',
    rigId: 'torin_paladin',
    baseStats: { hp: 115, atk: 11, def: 9, move: 4 },
    skills: [
      {
        id: 'torin_shield_strike',
        name: 'Shield Bash',
        vpCost: 0,
        minRange: 1,
        maxRange: 1,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'shield',
        summary: '1.0× Melee + Engage target.',
        lv5Note: 'Lv.5: Applies -20% ATK for 1r.',
      },
      {
        id: 'torin_bulwark',
        name: 'Iron Bulwark',
        vpCost: 1,
        minRange: 0,
        maxRange: 0,
        targetKind: 'self',
        areaShape: 'aura_r2',
        iconKey: 'bulwark',
        summary: 'Taunt r=2, -45% DMG taken 1r; +1 VP when hit while Engaged.',
        lv3Note: 'Lv.3: -55% DMG taken while Bulwark is active.',
      },
      {
        id: 'torin_ramming_cleave',
        name: 'Sundering Cleave',
        vpCost: 2,
        minRange: 1,
        maxRange: 1,
        targetKind: 'tile',
        areaShape: 'front_arc_3',
        iconKey: 'cleave',
        summary: '3-tile front orange arc: 1.2× DMG + push 1 + cancels Tell.',
      },
    ],
  },
  hunter: {
    id: 'hunter',
    rigId: 'rowan_erika',
    baseStats: { hp: 75, atk: 16, def: 4, move: 5 },
    skills: [
      {
        id: 'rowan_longbow_shot',
        name: 'Bodkin Shot',
        vpCost: 0,
        minRange: 2,
        maxRange: 5,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'bow',
        requiresLos: true,
        summary: '1.0× Ranged shot (2–5t; -25% DMG if Engaged).',
        lv3Note: 'Lv.3: +15% Crit Chance.',
      },
      {
        id: 'rowan_vital_snipe',
        name: 'Heartseeker',
        vpCost: 1,
        minRange: 2,
        maxRange: 6,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'snipe',
        requiresLos: true,
        summary: '1.4× Ranged (2–6t), +40% vs Marked/Engaged; kill grants +1 VP.',
        lv5Note: 'Lv.5: Bonus vs Marked/Engaged rises to +65%.',
      },
      {
        id: 'rowan_pinning_volley',
        name: 'Pinning Volley',
        vpCost: 2,
        minRange: 2,
        maxRange: 5,
        targetKind: 'tile',
        areaShape: 'box_2x2',
        iconKey: 'volley',
        requiresLos: true,
        summary: '2×2 AoE arrow rain: 0.9× DMG + Slow (-2 Move 1r).',
      },
    ],
  },
  scout: {
    id: 'scout',
    rigId: 'pip_heraklios',
    baseStats: { hp: 75, atk: 13, def: 4, move: 6 },
    skills: [
      {
        id: 'pip_quick_dirks',
        name: 'Twin Dirks',
        vpCost: 0,
        minRange: 1,
        maxRange: 1,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'dirks',
        summary: '1.0× Melee + grants free disengage step this turn.',
        lv5Note: 'Lv.5: +1 VP on killing a Marked foe.',
      },
      {
        id: 'pip_expose_weakness',
        name: 'Mark Prey',
        vpCost: 1,
        minRange: 1,
        maxRange: 2,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'expose',
        summary: '0.85× Strike (r=1–2) + Marked 2r (+35% DMG) + cancels Tell.',
        lv3Note: 'Lv.3: Also applies -2 Move (1r).',
      },
      {
        id: 'pip_shadow_flank',
        name: 'Shadowstep',
        vpCost: 2,
        minRange: 1,
        maxRange: 3,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'shadow',
        summary: 'Dash up to 3 tiles behind foe + 1.45× auto-Flank strike.',
      },
    ],
  },
  cook: {
    id: 'cook',
    rigId: 'bramwell_brute',
    baseStats: { hp: 95, atk: 13, def: 6, move: 4 },
    skills: [
      {
        id: 'bram_cleaver_sweep',
        name: 'Cleaver Hew',
        vpCost: 0,
        minRange: 1,
        maxRange: 1,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'cleaver',
        summary: '1.0× Heavy Cleaver + Engage target.',
      },
      {
        id: 'bram_pitch_oil_flare',
        name: 'Hearth Brew',
        vpCost: 1,
        minRange: 1,
        maxRange: 2,
        targetKind: 'tile',
        areaShape: 'front_arc_3',
        iconKey: 'flare',
        summary: '3-tile scalding ember arc (r=1–2): 0.9× DMG + Burn 2r.',
        lv3Note: 'Lv.3: Upgraded to 1.1× DMG & Burn 3r.',
        lv5Note: 'Lv.5: Expands to 3×2 flame area.',
      },
      {
        id: 'bram_hearty_rally',
        name: 'Bonebreaker',
        vpCost: 2,
        minRange: 0,
        maxRange: 0,
        targetKind: 'self',
        areaShape: 'aura_r2',
        iconKey: 'rally',
        summary: 'Allies r=2 gain +15% Crit, +1 Move & clear Exhausted 2r.',
      },
    ],
  },
  tinker: {
    id: 'tinker',
    rigId: 'tamsin_dreyar',
    baseStats: { hp: 85, atk: 12, def: 7, move: 4 },
    skills: [
      {
        id: 'tamsin_wrench_smash',
        name: "Sapper's Maul",
        vpCost: 0,
        minRange: 1,
        maxRange: 1,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'wrench',
        summary: '1.0× Siege Maul + -3 DEF Shred for 2r.',
        lv5Note: 'Lv.5: Armor Shred increases to -5 DEF.',
      },
      {
        id: 'tamsin_shrapnel_trap',
        name: 'Iron Snare',
        vpCost: 1,
        minRange: 1,
        maxRange: 2,
        targetKind: 'tile',
        areaShape: 'single',
        iconKey: 'trap',
        summary: 'Arm spiked snare (2r): triggers 1.4× DMG + Stun 1r + halts mover.',
        lv3Note: 'Lv.3: +40% snare damage multiplier (1.96×).',
      },
      {
        id: 'tamsin_breaching_charge',
        name: 'Powder Keg',
        vpCost: 2,
        minRange: 1,
        maxRange: 2,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'breach',
        summary: '1.35× Strike (r=1–2) ignoring 50% DEF + strips DEF buffs.',
      },
    ],
  },
  herbalist: {
    id: 'herbalist',
    rigId: 'oona_arissa',
    baseStats: { hp: 68, atk: 8, def: 4, move: 5 },
    skills: [
      {
        id: 'oona_blight_lancet',
        name: 'Bitterthorn',
        vpCost: 0,
        minRange: 1,
        maxRange: 4,
        targetKind: 'enemy',
        areaShape: 'single',
        iconKey: 'lancet',
        requiresLos: true,
        summary: '0.9× Thorny Staff (r=1–4); extends Burn & Blighted +1r (max 3r).',
      },
      {
        id: 'oona_field_triage',
        name: 'Field Poultice',
        vpCost: 1,
        minRange: 0,
        maxRange: 3,
        targetKind: 'ally',
        areaShape: 'single',
        iconKey: 'triage',
        summary: 'Bind ally +32 HP (r=0–3) & cure Blighted/Bleed.',
        lv3Note: 'Lv.3: Healing increases to +44 HP.',
        lv5Note: 'Lv.5: Also splashes +14 HP to adjacent allies.',
      },
      {
        id: 'oona_bitterleaf_mist',
        name: 'Purging Censer',
        vpCost: 2,
        minRange: 1,
        maxRange: 3,
        targetKind: 'tile',
        areaShape: 'box_3x3',
        iconKey: 'mist',
        summary: '3×3 Incense Mist (r=1–3): allies +18 HP & Blight Immune 2r; enemies Blighted 2r.',
      },
    ],
  },
};

export interface MonsterStatProfile {
  kind: MonsterArchetype;
  name: string;
  rigId: string;
  ai: EnemyAiArchetype;
  maxHp: number;
  atk: number;
  def: number;
  move: number;
  baseXp: number;
  isBoss: boolean;
  sporeVulnerable?: boolean;
  recommendedLevel?: number;
}

export const MONSTER_PROFILES: Record<MonsterArchetype, MonsterStatProfile> = {
  wolf: {
    kind: 'wolf',
    name: 'Spore-Wolf',
    rigId: 'wolf',
    ai: 'flanker',
    maxHp: 34,
    atk: 10,
    def: 2,
    move: 6,
    baseXp: 14,
    isBoss: false,
    sporeVulnerable: true,
  },
  zombiegirl: {
    kind: 'zombiegirl',
    name: 'Blighted Thrall',
    rigId: 'mob_zombiegirl',
    ai: 'flanker',
    maxHp: 36,
    atk: 12,
    def: 2,
    move: 6,
    baseXp: 16,
    isBoss: false,
  },
  romero: {
    kind: 'romero',
    name: 'Risen Deserter',
    rigId: 'mob_romero',
    ai: 'bruiser',
    maxHp: 52,
    atk: 11,
    def: 4,
    move: 3,
    baseXp: 18,
    isBoss: false,
  },
  parasite: {
    kind: 'parasite',
    name: 'Spore-Host',
    rigId: 'mob_parasite',
    ai: 'bruiser',
    maxHp: 64,
    atk: 15,
    def: 4,
    move: 4,
    baseXp: 24,
    isBoss: false,
    sporeVulnerable: true,
  },
  maynard: {
    kind: 'maynard',
    name: 'Bog Hulker',
    rigId: 'mob_maynard',
    ai: 'flanker',
    maxHp: 58,
    atk: 17,
    def: 4,
    move: 6,
    baseXp: 26,
    isBoss: false,
  },
  brady: {
    kind: 'brady',
    name: 'Rot-Mail Guard',
    rigId: 'mob_brady',
    ai: 'hexer',
    maxHp: 56,
    atk: 16,
    def: 4,
    move: 4,
    baseXp: 28,
    isBoss: false,
  },
  drake: {
    kind: 'drake',
    name: 'Mire Stalker',
    rigId: 'mob_drake',
    ai: 'bruiser',
    maxHp: 105,
    atk: 19,
    def: 7,
    move: 3,
    baseXp: 34,
    isBoss: false,
    sporeVulnerable: true,
  },
  skeletonzombie: {
    kind: 'skeletonzombie',
    name: 'Bone Phalanx',
    rigId: 'mob_skeletonzombie',
    ai: 'flanker',
    maxHp: 92,
    atk: 22,
    def: 7,
    move: 5,
    baseXp: 42,
    isBoss: false,
  },
  warzombie: {
    kind: 'warzombie',
    name: 'Ash-Engine Brute',
    rigId: 'mob_warzombie',
    ai: 'commander',
    maxHp: 125,
    atk: 24,
    def: 11,
    move: 4,
    baseXp: 52,
    isBoss: false,
  },
  boss_maw: {
    kind: 'boss_maw',
    name: 'The Mire-Tusk Sovereign',
    rigId: 'boss_maw',
    ai: 'bruiser',
    maxHp: 380,
    atk: 25,
    def: 9,
    move: 4,
    baseXp: 180,
    isBoss: true,
    sporeVulnerable: true,
    recommendedLevel: 3,
  },
  boss_warrok: {
    kind: 'boss_warrok',
    name: 'The Cinder-Bound Warlord',
    rigId: 'boss_warrok',
    ai: 'commander',
    maxHp: 680,
    atk: 35,
    def: 14,
    move: 4,
    baseXp: 320,
    isBoss: true,
    recommendedLevel: 6,
  },
  boss_mutant: {
    kind: 'boss_mutant',
    name: 'The Hollowed Progenitor',
    rigId: 'boss_mutant',
    ai: 'commander',
    maxHp: 920,
    atk: 38,
    def: 14,
    move: 4,
    baseXp: 520,
    isBoss: true,
    sporeVulnerable: true,
    recommendedLevel: 7,
  },
};

export interface ComputedCrewCombatStats {
  maxHp: number;
  atk: number;
  def: number;
  move: number;
  baseCritBonus: number;
  allSkillDmgMult: number;
  bossDmgMult: number;
  personalStamMult: number;
  r1MoveBonus: number;
  r1StartVpBonus: number;
  r1ExhaustImmune: boolean;
}

/**
 * Computes Lv.1-8 combat stats and milestones cleanly without double-stacking across party members.
 */
export function getCrewCombatStats(id: SpecialistId, level: number): ComputedCrewCombatStats {
  const clampedLv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  const kit = SPECIALIST_COMBAT_KITS[id];
  const levelsGained = clampedLv - 1;
  // Every level 2-8 adds +10% Base Max HP; Lv.4 and Lv.7 each grant an extra +10% Base Max HP
  const extraHpTier = (clampedLv >= 4 ? 1 : 0) + (clampedLv >= 7 ? 1 : 0);
  const maxHp = Math.round(kit.baseStats.hp * (1 + (levelsGained + extraHpTier) * 0.1));
  const atk = kit.baseStats.atk + levelsGained;
  const def = kit.baseStats.def + levelsGained;

  let baseCritBonus = clampedLv >= 2 ? 0.05 : 0;
  if (clampedLv >= 8) baseCritBonus += 0.10;

  return {
    maxHp,
    atk,
    def,
    move: kit.baseStats.move,
    baseCritBonus,
    allSkillDmgMult: clampedLv >= 8 ? 1.15 : 1.0,
    bossDmgMult: clampedLv >= 4 ? 1.15 : 1.0,
    personalStamMult: clampedLv >= 2 ? 0.85 : 1.0,
    r1MoveBonus: clampedLv >= 6 ? 1 : 0,
    r1StartVpBonus: clampedLv >= 6 ? 1 : 0,
    r1ExhaustImmune: clampedLv >= 7,
  };
}

export function getXpToNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return XP_TO_NEXT_LEVEL[Math.max(0, Math.min(XP_TO_NEXT_LEVEL.length - 1, level - 1))];
}

export function getCumulativeXpForLevel(level: number): number {
  let sum = 0;
  for (let l = 1; l < Math.min(MAX_LEVEL, Math.max(1, level)); l++) {
    sum += XP_TO_NEXT_LEVEL[l - 1];
  }
  return sum;
}

export interface CrewXpGainResult {
  oldLevel: number;
  newLevel: number;
  xpAdded: number;
  unlockedMilestones: number[];
}

export function applyCrewXpToState(
  member: { id: SpecialistId; level: number; xp: number; hp: number; maxHp: number },
  rawXp: number
): CrewXpGainResult {
  const oldLevel = Math.max(1, Math.min(MAX_LEVEL, member.level));
  const unlockedMilestones: number[] = [];
  if (rawXp <= 0 || oldLevel >= MAX_LEVEL) {
    return { oldLevel, newLevel: oldLevel, xpAdded: 0, unlockedMilestones };
  }

  let curLevel = oldLevel;
  let curXp = Math.max(0, member.xp) + Math.round(rawXp);

  while (curLevel < MAX_LEVEL) {
    const req = XP_TO_NEXT_LEVEL[curLevel - 1];
    if (curXp < req) break;
    curXp -= req;
    curLevel++;
    unlockedMilestones.push(curLevel);
  }
  if (curLevel >= MAX_LEVEL) {
    curLevel = MAX_LEVEL;
    curXp = 0;
  }

  const prevMaxHp = member.maxHp;
  const newMaxHp = getCrewCombatStats(member.id, curLevel).maxHp;
  const hpDelta = Math.max(0, newMaxHp - prevMaxHp);

  member.level = curLevel;
  member.xp = curXp;
  member.maxHp = newMaxHp;
  if (member.hp > 0) {
    member.hp = Math.min(newMaxHp, member.hp + hpDelta);
  } else {
    member.hp = 0;
  }

  return { oldLevel, newLevel: curLevel, xpAdded: Math.round(rawXp), unlockedMilestones };
}

export type EncounterRiskTier = 'road' | 'veteran' | 'stalker' | 'lair' | 'pursuit' | 'gatekeeper' | 'final_boss';

export interface HomewardPursuitDef {
  id: string;
  name: string;
  zone: ZoneId;
  recommendedLevel: number;
  x: number;
  z: number;
  leadKind: MonsterArchetype;
  escortKind: MonsterArchetype;
  members: MonsterArchetype[];
}

export const HOMEWARD_PURSUIT_SQUADS: readonly HomewardPursuitDef[] = [
  {
    id: 'pursuit_z3_ridge',
    name: 'Ash-Ridge Pursuit Pack',
    zone: 3,
    recommendedLevel: 6,
    x: 178,
    z: 285,
    leadKind: 'drake',
    escortKind: 'warzombie',
    members: ['drake', 'warzombie', 'warzombie', 'parasite'],
  },
  {
    id: 'pursuit_z2_mire',
    name: 'Spore-Mire Intercept Pack',
    zone: 2,
    recommendedLevel: 6,
    x: 540,
    z: 520,
    leadKind: 'parasite',
    escortKind: 'drake',
    members: ['parasite', 'parasite', 'drake', 'wolf'],
  },
  {
    id: 'pursuit_z1_approach',
    name: 'Gate-Road Ambush Pack',
    zone: 1,
    recommendedLevel: 5,
    x: 308,
    z: 914,
    leadKind: 'wolf',
    escortKind: 'warzombie',
    members: ['wolf', 'wolf', 'romero', 'warzombie'],
  },
];

export interface SquadTemplateEntry {
  name: string;
  leadKind: MonsterArchetype;
  members: MonsterArchetype[];
}

export const ZONE_ENCOUNTER_TABLES: Record<ZoneId, readonly SquadTemplateEntry[]> = {
  1: [
    { name: 'Risen Deserter Squad', leadKind: 'romero', members: ['romero', 'zombiegirl', 'wolf'] },
    { name: 'Spore-Wolf Pack', leadKind: 'wolf', members: ['wolf', 'wolf', 'zombiegirl'] },
    { name: 'Blighted Thrall Band', leadKind: 'zombiegirl', members: ['zombiegirl', 'romero', 'romero'] },
  ],
  2: [
    { name: 'Spore-Host Swarm', leadKind: 'parasite', members: ['parasite', 'maynard', 'brady'] },
    { name: 'Mire Stalker Pack', leadKind: 'drake', members: ['drake', 'maynard', 'parasite'] },
    { name: 'Rot-Mail Patrol', leadKind: 'brady', members: ['brady', 'parasite', 'maynard'] },
  ],
  3: [
    { name: 'Bone Phalanx Squad', leadKind: 'skeletonzombie', members: ['skeletonzombie', 'skeletonzombie', 'warzombie'] },
    { name: 'Ash-Engine Cohort', leadKind: 'warzombie', members: ['warzombie', 'skeletonzombie', 'brady'] },
    { name: 'Crater Vanguard', leadKind: 'warzombie', members: ['warzombie', 'skeletonzombie', 'skeletonzombie'] },
  ],
};

export function buildEnemySquadForEncounter(
  zone: ZoneId,
  riskTier: EncounterRiskTier,
  gatekeeperId?: 'z1' | 'z2',
  seed = 1337
): { title: string; members: MonsterArchetype[]; isBossFight: boolean } {
  if (gatekeeperId === 'z1') {
    return {
      title: 'The Mire-Tusk Sovereign',
      members: ['boss_maw', 'romero', 'romero', 'wolf', 'wolf'],
      isBossFight: true,
    };
  }
  if (gatekeeperId === 'z2') {
    return {
      title: 'The Cinder-Bound Warlord',
      members: ['boss_warrok', 'warzombie', 'warzombie', 'brady', 'drake'],
      isBossFight: true,
    };
  }
  if (riskTier === 'final_boss') {
    return {
      title: 'The Hollowed Progenitor',
      members: ['boss_mutant', 'parasite', 'drake', 'warzombie', 'warzombie'],
      isBossFight: true,
    };
  }

  const table = ZONE_ENCOUNTER_TABLES[zone];
  const pick = table[Math.abs(seed) % table.length];
  const members = [...pick.members];
  if (riskTier === 'veteran') {
    // Deep off-road veteran squads hold 4-5 enemies
    members.push(zone === 1 ? 'romero' : zone === 2 ? 'maynard' : 'skeletonzombie');
    if (Math.abs(seed) % 2 === 1) {
      members.push(zone === 1 ? 'wolf' : zone === 2 ? 'parasite' : 'brady');
    }
    return { title: `${pick.name} (Veteran)`, members, isBossFight: false };
  }
  if (riskTier === 'stalker') {
    const stalkerMembers: MonsterArchetype[] =
      zone === 1 ? ['maynard', 'wolf', 'wolf'] : zone === 2 ? ['drake', 'maynard', 'wolf'] : ['warzombie', 'maynard', 'wolf'];
    return { title: 'Night Stalker Pack', members: stalkerMembers, isBossFight: false };
  }
  return { title: pick.name, members, isBossFight: false };
}
