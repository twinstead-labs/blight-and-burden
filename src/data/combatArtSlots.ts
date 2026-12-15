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
 * Painted Wartales-grade UI Art Slot Registry (activated in Gate 5.1A; Epilogue banners activate in Gate 5.2).
 */
export const ENEMY_PORTRAIT_SLOTS: Record<EnemyPortraitSlotId, PortraitArtSlot> = {
  wolf: { id: 'wolf', expectedStem: 'wolf', activeUrl: './assets/portraits/enemies/wolf.png' },
  thrall: { id: 'thrall', expectedStem: 'thrall', activeUrl: './assets/portraits/enemies/thrall.png' },
  risen_deserter: { id: 'risen_deserter', expectedStem: 'risen_deserter', activeUrl: './assets/portraits/enemies/risen_deserter.png' },
  spore_host: { id: 'spore_host', expectedStem: 'spore_host', activeUrl: './assets/portraits/enemies/spore_host.png' },
  mire_stalker: { id: 'mire_stalker', expectedStem: 'mire_stalker', activeUrl: './assets/portraits/enemies/mire_stalker.png' },
  ash_brute: { id: 'ash_brute', expectedStem: 'ash_brute', activeUrl: './assets/portraits/enemies/ash_brute.png' },
  boss_maw: { id: 'boss_maw', expectedStem: 'boss_maw', activeUrl: './assets/portraits/enemies/boss_maw.png' },
  boss_warrok: { id: 'boss_warrok', expectedStem: 'boss_warrok', activeUrl: './assets/portraits/enemies/boss_warrok.png' },
  boss_mutant: { id: 'boss_mutant', expectedStem: 'boss_mutant', activeUrl: './assets/portraits/enemies/boss_mutant.png' },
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
  torin_shield_strike: { skillId: 'torin_shield_strike', expectedStem: 'torin_shield_strike', activeUrl: './assets/icons/skills/torin_shield_strike.png' },
  torin_bulwark: { skillId: 'torin_bulwark', expectedStem: 'torin_bulwark', activeUrl: './assets/icons/skills/torin_bulwark.png' },
  torin_ramming_cleave: { skillId: 'torin_ramming_cleave', expectedStem: 'torin_ramming_cleave', activeUrl: './assets/icons/skills/torin_ramming_cleave.png' },
  rowan_longbow_shot: { skillId: 'rowan_longbow_shot', expectedStem: 'rowan_longbow_shot', activeUrl: './assets/icons/skills/rowan_longbow_shot.png' },
  rowan_vital_snipe: { skillId: 'rowan_vital_snipe', expectedStem: 'rowan_vital_snipe', activeUrl: './assets/icons/skills/rowan_vital_snipe.png' },
  rowan_pinning_volley: { skillId: 'rowan_pinning_volley', expectedStem: 'rowan_pinning_volley', activeUrl: './assets/icons/skills/rowan_pinning_volley.png' },
  pip_quick_dirks: { skillId: 'pip_quick_dirks', expectedStem: 'pip_quick_dirks', activeUrl: './assets/icons/skills/pip_quick_dirks.png' },
  pip_expose_weakness: { skillId: 'pip_expose_weakness', expectedStem: 'pip_expose_weakness', activeUrl: './assets/icons/skills/pip_expose_weakness.png' },
  pip_shadow_flank: { skillId: 'pip_shadow_flank', expectedStem: 'pip_shadow_flank', activeUrl: './assets/icons/skills/pip_shadow_flank.png' },
  bram_cleaver_sweep: { skillId: 'bram_cleaver_sweep', expectedStem: 'bram_cleaver_sweep', activeUrl: './assets/icons/skills/bram_cleaver_sweep.png' },
  bram_pitch_oil_flare: { skillId: 'bram_pitch_oil_flare', expectedStem: 'bram_pitch_oil_flare', activeUrl: './assets/icons/skills/bram_pitch_oil_flare.png' },
  bram_hearty_rally: { skillId: 'bram_hearty_rally', expectedStem: 'bram_hearty_rally', activeUrl: './assets/icons/skills/bram_hearty_rally.png' },
  tamsin_wrench_smash: { skillId: 'tamsin_wrench_smash', expectedStem: 'tamsin_wrench_smash', activeUrl: './assets/icons/skills/tamsin_wrench_smash.png' },
  tamsin_shrapnel_trap: { skillId: 'tamsin_shrapnel_trap', expectedStem: 'tamsin_shrapnel_trap', activeUrl: './assets/icons/skills/tamsin_shrapnel_trap.png' },
  tamsin_breaching_charge: { skillId: 'tamsin_breaching_charge', expectedStem: 'tamsin_breaching_charge', activeUrl: './assets/icons/skills/tamsin_breaching_charge.png' },
  oona_blight_lancet: { skillId: 'oona_blight_lancet', expectedStem: 'oona_blight_lancet', activeUrl: './assets/icons/skills/oona_blight_lancet.png' },
  oona_field_triage: { skillId: 'oona_field_triage', expectedStem: 'oona_field_triage', activeUrl: './assets/icons/skills/oona_field_triage.png' },
  oona_bitterleaf_mist: { skillId: 'oona_bitterleaf_mist', expectedStem: 'oona_bitterleaf_mist', activeUrl: './assets/icons/skills/oona_bitterleaf_mist.png' },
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
  dawn: { id: 'dawn', expectedStem: 'epilogue_dawn_over_ashenford', activeUrl: 'assets/story/epilogue_04.webp' },
  bastion: { id: 'bastion', expectedStem: 'epilogue_hard_won_bastion', activeUrl: 'assets/story/epilogue_01.webp' },
  ashes: { id: 'ashes', expectedStem: 'epilogue_ashes_at_the_gate', activeUrl: 'assets/story/epilogue_08.webp' },
  fallen: { id: 'fallen', expectedStem: 'epilogue_ashenford_fallen', activeUrl: 'assets/story/epilogue_fallen.webp' },
};

export const epilogueBannerArt = EPILOGUE_BANNER_ART;

export function getEpilogueBannerUrl(id: EpilogueBannerSlotId): string | null {
  return EPILOGUE_BANNER_ART[id]?.activeUrl ?? null;
}
