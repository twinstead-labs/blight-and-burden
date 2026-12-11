import { getCrewCombatStats } from '../data/combatData.ts';
import { SPECIALISTS, type SpecialistId } from '../data/specialists.ts';
import type { ZoneId } from './WorldMap.ts';
import type { CrewMember, WorldProofState } from './WorldProofState.ts';

export type RecruitId = 'pip' | 'tamsin';

export interface RecruitDefinition {
  id: RecruitId;
  specialistId: SpecialistId;
  name: string;
  title: string;
  zoneId: ZoneId;
  zoneLabel: string;
  rigId: 'pip_heraklios' | 'tamsin_dreyar';
  glbPath: string;
  portraitPath: string;
  worldX: number;
  worldZ: number;
  poiId: string;
  poiName: string;
  hoverLabel: string;
  minJoinLevel: number;
  baseSilver: number;
  baseProvisions: number;
  baseWarSalvage: number;
  discountedSilver: number;
  discountedProvisions: number;
  discountedWarSalvage: number;
  campPerk: string;
  dialogue: string;
  discountHint: string;
  discountedHint: string;
}

export const RECRUIT_DEFS: Record<RecruitId, RecruitDefinition> = {
  pip: {
    id: 'pip',
    specialistId: 'scout',
    name: 'Pip',
    title: 'Frontier Scout',
    zoneId: 1,
    zoneLabel: 'Zone 1 · The Mossy Fringe',
    rigId: 'pip_heraklios',
    glbPath: './assets/world/characters/pip_heraklios.glb',
    portraitPath: './assets/portraits/scout.png',
    worldX: 501.5,
    worldZ: 874.0,
    poiId: 'poi_watchtower',
    poiName: 'Ruined Watchtower',
    hoverLabel: 'Pip · Frontier Scout (Recruitable)',
    minJoinLevel: 1,
    baseSilver: 15,
    baseProvisions: 1,
    baseWarSalvage: 0,
    discountedSilver: 0,
    discountedProvisions: 0,
    discountedWarSalvage: 0,
    campPerk: 'Lookout (-40% Ambush Risk)',
    dialogue:
      "Seven years back I ran dispatch between the Watchtower and Ashenford before the northern ridge went dark. My old post's crawling with things that shouldn't walk. Spare 1× Provisions and 15 silver — or clear the Ruined Watchtower beside me so I can grab my trail kit — and I'll scout ahead for your company.",
    discountHint: 'Clear Ruined Watchtower to recruit Pip for free!',
    discountedHint: 'Ruined Watchtower cleared — Pip joins free of charge!',
  },
  tamsin: {
    id: 'tamsin',
    specialistId: 'tinker',
    name: 'Tamsin',
    title: 'Siege Sapper',
    zoneId: 2,
    zoneLabel: 'Zone 2 · The Spore Mire',
    rigId: 'tamsin_dreyar',
    glbPath: './assets/world/characters/tamsin_dreyar.glb',
    portraitPath: './assets/portraits/tinker.png',
    worldX: 444.0,
    worldZ: 546.5,
    poiId: 'poi_outpost',
    poiName: 'Sunken Alchemy Outpost',
    hoverLabel: 'Tamsin · Siege Sapper (Recruitable)',
    minJoinLevel: 3,
    baseSilver: 25,
    baseProvisions: 0,
    baseWarSalvage: 2,
    discountedSilver: 0,
    discountedProvisions: 0,
    discountedWarSalvage: 1,
    campPerk: 'Tinker (+35% Wheel / 1 Salvage → Bandage)',
    dialogue:
      "I rigged the demolition charges on the Broken Bridge seven years ago to buy Ashenford time. Been scavenging brass valves out of the Sunken Outpost ever since. Give me 2× War Salvage and 25 silver for black-powder fittings — or salvage the Outpost first so I only need 1× War Salvage — and I'll keep your axles whole and pin the blighters down.",
    discountHint: 'Loot Sunken Alchemy Outpost to reduce cost to 1× War Salvage (0s)!',
    discountedHint: 'Sunken Outpost salvaged — Tamsin joins for 1× War Salvage (0s)!',
  },
};

export const RECRUIT_IDS: readonly RecruitId[] = ['pip', 'tamsin'];

export const SPECIALIST_TO_RECRUIT_KEY: Partial<Record<SpecialistId, RecruitId>> = {
  scout: 'pip',
  tinker: 'tamsin',
};

export interface RecruitmentCost {
  silver: number;
  provisions: number;
  warSalvage: number;
  discounted: boolean;
  discountReason: string;
}

export interface RecruitmentEvaluation {
  def: RecruitDefinition;
  alreadyRecruited: boolean;
  canRecruit: boolean;
  cost: RecruitmentCost;
  joinLevel: number;
  haveSilver: number;
  haveProvisions: number;
  haveWarSalvage: number;
  missingReasons: string[];
}

export interface RecruitExecutionResult {
  ok: boolean;
  reason?: string;
  member?: CrewMember;
  cost?: RecruitmentCost;
}

/**
 * Computes recruitment cost, applying POI discount when the companion landmark has been looted.
 */
export function getRecruitmentCost(recruitId: RecruitId, lootedPois: ReadonlySet<string>): RecruitmentCost {
  const def = RECRUIT_DEFS[recruitId];
  const discounted = lootedPois.has(def.poiId);
  return {
    silver: discounted ? def.discountedSilver : def.baseSilver,
    provisions: discounted ? def.discountedProvisions : def.baseProvisions,
    warSalvage: discounted ? def.discountedWarSalvage : def.baseWarSalvage,
    discounted,
    discountReason: discounted ? def.discountedHint : def.discountHint,
  };
}

/**
 * Joins at floor(party average level), floored at the recruit's zone minimum level.
 */
export function getRecruitmentJoinLevel(
  recruitId: RecruitId,
  party: ReadonlyArray<{ level: number }>
): number {
  const def = RECRUIT_DEFS[recruitId];
  const avg =
    party.length > 0
      ? party.reduce((sum, member) => sum + Math.max(1, member.level), 0) / party.length
      : 1;
  return Math.max(def.minJoinLevel, Math.floor(avg));
}

/**
 * Evaluates whether the active expedition can currently recruit a specialist.
 */
export function evaluateRecruitment(
  recruitId: RecruitId,
  state: WorldProofState
): RecruitmentEvaluation {
  const def = RECRUIT_DEFS[recruitId];
  const alreadyRecruited =
    state.isRecruited(recruitId) || state.party.some((m) => m.id === def.specialistId);
  const cost = getRecruitmentCost(recruitId, state.lootedPois);
  const joinLevel = getRecruitmentJoinLevel(recruitId, state.party);
  const haveSilver = state.silver;
  const haveProvisions = state.inventory.countItem('provisions');
  const haveWarSalvage = state.inventory.countItem('war_salvage');

  const missingReasons: string[] = [];
  if (alreadyRecruited) {
    missingReasons.push(`${def.name} has already joined the company.`);
  }
  if (haveSilver < cost.silver) {
    missingReasons.push(`Need ${cost.silver}s (have ${haveSilver}s)`);
  }
  if (haveProvisions < cost.provisions) {
    missingReasons.push(`Need ${cost.provisions}× Provisions (have ${haveProvisions})`);
  }
  if (haveWarSalvage < cost.warSalvage) {
    missingReasons.push(`Need ${cost.warSalvage}× War Salvage (have ${haveWarSalvage})`);
  }

  return {
    def,
    alreadyRecruited,
    canRecruit: !alreadyRecruited && missingReasons.length === 0,
    cost,
    joinLevel,
    haveSilver,
    haveProvisions,
    haveWarSalvage,
    missingReasons,
  };
}

/**
 * Deducts recruitment cost and appends the newly recruited specialist to the active party.
 */
export function recruitSpecialist(
  recruitId: RecruitId,
  state: WorldProofState
): RecruitExecutionResult {
  const evaluation = evaluateRecruitment(recruitId, state);
  if (!evaluation.canRecruit) {
    return {
      ok: false,
      reason: evaluation.missingReasons[0] ?? 'Recruitment requirements not met.',
    };
  }

  const { def, cost, joinLevel } = evaluation;
  const spec = SPECIALISTS[def.specialistId];

  state.silver = Math.max(0, state.silver - cost.silver);
  for (let i = 0; i < cost.provisions; i++) {
    state.inventory.consumeOneItem('provisions');
  }
  for (let i = 0; i < cost.warSalvage; i++) {
    state.inventory.consumeOneItem('war_salvage');
  }

  const baseStats = getCrewCombatStats(spec.id, joinLevel);
  const newMember: CrewMember = {
    id: spec.id,
    name: spec.primaryName,
    title: spec.title,
    tag: spec.tag,
    portraitPath: spec.portraitPath,
    spriteKey: spec.spriteKey,
    level: joinLevel,
    xp: 0,
    hp: baseStats.maxHp,
    maxHp: baseStats.maxHp,
    sustenance: 100,
    maxSustenance: 100,
    stamina: 100,
    maxStamina: 100,
    blighted: false,
  };

  // Scale HP proportionally if Ashenford Apothecary already boosts max HP
  const effMaxHp = state.getEffectiveCrewMaxHp(newMember);
  newMember.hp = effMaxHp;

  state.addRecruitedMember(recruitId, newMember);

  return {
    ok: true,
    member: newMember,
    cost,
  };
}
