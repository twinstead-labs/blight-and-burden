import type { MonsterArchetype } from '../core/WorldMap.ts';

export interface PortraitArtSlot {
  id: EnemyPortraitSlotId;
  expectedStem: string;
  activeUrl: string | null;
}

export type EpilogueBannerSlotId = 'dawn' | 'bastion' | 'ashes' | 'fallen';

export interface EpilogueBannerArtSlot {
  id: EpilogueBannerSlotId;
  expectedStem: string;
  activeUrl: string | null;
}

export interface SkillArtSlot {
  skillId: string;
  expectedStem: string;
  activeUrl: string | null;
}

export type EnemyPortraitSlotId =
  | 'wolf'
  | 'thrall'
  | 'risen_deserter'
  | 'spore_host'
  | 'mire_stalker'
  | 'ash_brute'
  | 'boss_maw'
  | 'boss_warrok'
  | 'boss_mutant';

/**
 * Zero-404 Art Slot Registry (populated with activeUrl values in Gate 5.1).
 * Stores expectedStem rather than unbacked image filenames while activeUrl is null
 * so zero HTTP 404s or packager missing-ref warnings are emitted.
 */
export const ENEMY_PORTRAIT_SLOTS: Record<EnemyPortraitSlotId, PortraitArtSlot> = {
  wolf: { id: 'wolf', expectedStem: 'wolf', activeUrl: null },
  thrall: { id: 'thrall', expectedStem: 'thrall', activeUrl: null },
  risen_deserter: { id: 'risen_deserter', expectedStem: 'risen_deserter', activeUrl: null },
  spore_host: { id: 'spore_host', expectedStem: 'spore_host', activeUrl: null },
  mire_stalker: { id: 'mire_stalker', expectedStem: 'mire_stalker', activeUrl: null },
  ash_brute: { id: 'ash_brute', expectedStem: 'ash_brute', activeUrl: null },
  boss_maw: { id: 'boss_maw', expectedStem: 'boss_maw', activeUrl: null },
  boss_warrok: { id: 'boss_warrok', expectedStem: 'boss_warrok', activeUrl: null },
  boss_mutant: { id: 'boss_mutant', expectedStem: 'boss_mutant', activeUrl: null },
};

export const MONSTER_KIND_TO_PORTRAIT_SLOT: Record<MonsterArchetype, EnemyPortraitSlotId> = {
  wolf: 'wolf',
  zombiegirl: 'thrall',
  romero: 'risen_deserter',
  parasite: 'spore_host',
  drake: 'mire_stalker',
  maynard: 'ash_brute',
  brady: 'ash_brute',
  skeletonzombie: 'ash_brute',
  warzombie: 'ash_brute',
  boss_maw: 'boss_maw',
  boss_warrok: 'boss_warrok',
  boss_mutant: 'boss_mutant',
};

export const SKILL_ICON_SLOTS: Record<string, SkillArtSlot> = {
  torin_shield_strike: { skillId: 'torin_shield_strike', expectedStem: 'torin_shield_strike', activeUrl: null },
  torin_bulwark: { skillId: 'torin_bulwark', expectedStem: 'torin_bulwark', activeUrl: null },
  torin_ramming_cleave: { skillId: 'torin_ramming_cleave', expectedStem: 'torin_ramming_cleave', activeUrl: null },
  rowan_longbow_shot: { skillId: 'rowan_longbow_shot', expectedStem: 'rowan_longbow_shot', activeUrl: null },
  rowan_vital_snipe: { skillId: 'rowan_vital_snipe', expectedStem: 'rowan_vital_snipe', activeUrl: null },
  rowan_pinning_volley: { skillId: 'rowan_pinning_volley', expectedStem: 'rowan_pinning_volley', activeUrl: null },
  pip_quick_dirks: { skillId: 'pip_quick_dirks', expectedStem: 'pip_quick_dirks', activeUrl: null },
  pip_expose_weakness: { skillId: 'pip_expose_weakness', expectedStem: 'pip_expose_weakness', activeUrl: null },
  pip_shadow_flank: { skillId: 'pip_shadow_flank', expectedStem: 'pip_shadow_flank', activeUrl: null },
  bram_cleaver_sweep: { skillId: 'bram_cleaver_sweep', expectedStem: 'bram_cleaver_sweep', activeUrl: null },
  bram_pitch_oil_flare: { skillId: 'bram_pitch_oil_flare', expectedStem: 'bram_pitch_oil_flare', activeUrl: null },
  bram_hearty_rally: { skillId: 'bram_hearty_rally', expectedStem: 'bram_hearty_rally', activeUrl: null },
  tamsin_wrench_smash: { skillId: 'tamsin_wrench_smash', expectedStem: 'tamsin_wrench_smash', activeUrl: null },
  tamsin_shrapnel_trap: { skillId: 'tamsin_shrapnel_trap', expectedStem: 'tamsin_shrapnel_trap', activeUrl: null },
  tamsin_breaching_charge: { skillId: 'tamsin_breaching_charge', expectedStem: 'tamsin_breaching_charge', activeUrl: null },
  oona_blight_lancet: { skillId: 'oona_blight_lancet', expectedStem: 'oona_blight_lancet', activeUrl: null },
  oona_field_triage: { skillId: 'oona_field_triage', expectedStem: 'oona_field_triage', activeUrl: null },
  oona_bitterleaf_mist: { skillId: 'oona_bitterleaf_mist', expectedStem: 'oona_bitterleaf_mist', activeUrl: null },
};

export function getEnemyPortraitUrl(kind?: MonsterArchetype): string | null {
  if (!kind) return null;
  const slotId = MONSTER_KIND_TO_PORTRAIT_SLOT[kind];
  return slotId ? ENEMY_PORTRAIT_SLOTS[slotId]?.activeUrl ?? null : null;
}

export function getSkillIconUrl(skillId: string): string | null {
  return SKILL_ICON_SLOTS[skillId]?.activeUrl ?? null;
}

export const EPILOGUE_BANNER_ART: Record<EpilogueBannerSlotId, EpilogueBannerArtSlot> = {
  dawn: { id: 'dawn', expectedStem: 'epilogue_dawn_over_ashenford', activeUrl: null },
  bastion: { id: 'bastion', expectedStem: 'epilogue_hard_won_bastion', activeUrl: null },
  ashes: { id: 'ashes', expectedStem: 'epilogue_ashes_at_the_gate', activeUrl: null },
  fallen: { id: 'fallen', expectedStem: 'epilogue_ashenford_fallen', activeUrl: null },
};

export const epilogueBannerArt = EPILOGUE_BANNER_ART;

export function getEpilogueBannerUrl(id: EpilogueBannerSlotId): string | null {
  return EPILOGUE_BANNER_ART[id]?.activeUrl ?? null;
}
