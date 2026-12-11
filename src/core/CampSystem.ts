import { computeHoursUntilDawn, projectTimeAfterHours, type ProjectedClock } from './TimeSystem.ts';
import { WAYSTATION_1_POS, WAYSTATION_2_POS, type ZoneId } from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export const OONA_TEND_BONUS_PCT = 20;
export const ASSIST_REST_BONUS_PCT = 10;

export type CampDurationMode = 'full_8h' | 'short_4h' | 'safe_dawn';
export type CampRationTier = 'none' | 'quick' | 'standard' | 'hearty';
export type CampRole = 'rest' | 'watch' | 'tend' | 'cook_tinker';

export interface CampBuffState {
  wellFed: boolean;
}

export interface CampNightPlan {
  durationMode?: CampDurationMode;
  rationTier: CampRationTier;
  burnTorch: boolean;
  roles: Record<string, CampRole>;
}

export interface PendingCampRecovery extends CampNightPlan {
  durationMode: CampDurationMode;
  remainingHours: number;
  isWaystation: boolean;
  zone: ZoneId;
}

export interface CrewCampPreview {
  id: string;
  hpBefore: number;
  hpAfter: number;
  maxHp: number;
  stamBefore: number;
  stamAfter: number;
  sustBefore: number;
  sustAfter: number;
  roleBand: 'rest' | 'task' | 'watch';
  starvedPenalty: boolean;
  exhaustedPenalty: boolean;
}

export interface CampPreview {
  isWaystation: boolean;
  zone: ZoneId;
  durationMode: CampDurationMode;
  totalHours: number;
  projectedClock: ProjectedClock;
  rationCost: number;
  torchCost: number;
  ambushRiskPct: number;
  watcherCount: number;
  availableProvisions: number;
  availableTorches: number;
  canAffordRations: boolean;
  canAffordTorch: boolean;
  crewPreviews: Record<string, CrewCampPreview>;
}

export interface CampBeginResult {
  ok: boolean;
  error?: string;
  ambushed: boolean;
  surprised: boolean;
  zone: ZoneId;
  firstHalfHours: number;
  remainingHours: number;
  summary?: string;
}

export function isAtWaystationCamp(x: number, z: number): boolean {
  return (
    Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 24.0 ||
    Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 24.0
  );
}

export function resolveDurationMode(state: WorldProofState, requested?: CampDurationMode): CampDurationMode {
  const isWaystation = isAtWaystationCamp(state.partyX, state.partyZ);
  if (requested === 'short_4h') return 'short_4h';
  if (isWaystation) return requested === 'full_8h' ? 'full_8h' : 'safe_dawn';
  return requested === 'safe_dawn' ? 'full_8h' : requested ?? 'full_8h';
}

export function normalizeRationForDuration(
  durationMode: CampDurationMode,
  rationTier: CampRationTier
): CampRationTier {
  if (durationMode === 'short_4h') {
    if (rationTier === 'none') return 'none';
    return 'quick';
  }
  if (rationTier === 'quick') return 'standard';
  return rationTier;
}

export function getCampTotalHours(state: WorldProofState, durationMode: CampDurationMode): number {
  if (durationMode === 'short_4h') return 4;
  if (durationMode === 'safe_dawn') return computeHoursUntilDawn(state.time.timeHours);
  return 8;
}

export function getCampRoleBand(role: CampRole | undefined): 'rest' | 'task' | 'watch' {
  if (role === 'watch') return 'watch';
  if (role === 'tend' || role === 'cook_tinker') return 'task';
  return 'rest';
}

export function createDefaultCampPlan(state: WorldProofState): CampNightPlan {
  const roles: Record<string, CampRole> = {};
  for (const m of state.party) {
    if (m.id === 'herbalist') roles[m.id] = 'tend';
    else if (m.id === 'cook') roles[m.id] = 'cook_tinker';
    else roles[m.id] = 'rest';
  }
  const prov = state.inventory.countItem('provisions');
  const durationMode = resolveDurationMode(state);
  const rationTier: CampRationTier = prov >= 2 ? 'standard' : 'none';
  return {
    durationMode,
    rationTier,
    burnTorch: false,
    roles,
  };
}

export function calculateAmbushChance(
  state: WorldProofState,
  plan: CampNightPlan,
  isWaystation: boolean,
  durationMode: CampDurationMode
): { ambushRiskPct: number; watcherCount: number } {
  let watchReduction = 0;
  let watcherCount = 0;
  for (const m of state.party) {
    if (plan.roles[m.id] === 'watch') {
      watcherCount++;
      watchReduction += m.id === 'hunter' || m.id === 'scout' ? 40 : 30;
    }
  }

  if (isWaystation) {
    return { ambushRiskPct: 0, watcherCount };
  }

  const zone = state.getCurrentZone();
  const baseZoneRisk = zone === 1 ? 55 : zone === 2 ? 65 : 75;
  const shortRestMod = durationMode === 'short_4h' ? -15 : 0;
  const torchReduction = plan.burnTorch ? 20 : 0;
  const raw = baseZoneRisk + shortRestMod - torchReduction - watchReduction;
  return {
    ambushRiskPct: Math.max(0, Math.min(85, raw)),
    watcherCount,
  };
}

export function computeCrewCampPreviews(
  state: WorldProofState,
  plan: CampNightPlan,
  isWaystation = isAtWaystationCamp(state.partyX, state.partyZ)
): Record<string, CrewCampPreview> {
  const durationMode = resolveDurationMode(state, plan.durationMode);
  const rationTier = normalizeRationForDuration(durationMode, plan.rationTier);
  const oonaTending = state.party.some((m) => m.id === 'herbalist') && plan.roles.herbalist === 'tend';
  const assistMembers = new Set(
    state.party
      .filter((m) => m.id !== 'herbalist' && plan.roles[m.id] === 'tend')
      .map((m) => m.id)
  );

  const out: Record<string, CrewCampPreview> = {};
  for (const m of state.party) {
    const effMaxHp = state.getEffectiveCrewMaxHp(m);
    const roleBand = getCampRoleBand(plan.roles[m.id]);

    const oonaBonus = oonaTending && m.id !== 'herbalist' ? OONA_TEND_BONUS_PCT / 100 : 0;
    let assistCount = 0;
    for (const aId of assistMembers) {
      if (aId !== m.id) assistCount++;
    }
    const assistBonus = Math.min(0.2, assistCount * (ASSIST_REST_BONUS_PCT / 100));
    const tendBonus = oonaBonus + assistBonus;

    let hpAfter = m.hp;
    let stamAfter = m.stamina;
    let sustAfter = m.sustenance;
    let starvedPenalty = false;
    let exhaustedPenalty = false;

    if (durationMode === 'short_4h') {
      const baseShortPct = rationTier === 'none' ? 0.12 : 0.24;
      const fullShortPct = baseShortPct + tendBonus * 0.5;
      const appliedPct = roleBand === 'watch' ? fullShortPct * 0.5 : fullShortPct;
      const hpGain = Math.round(effMaxHp * appliedPct);
      hpAfter = Math.min(effMaxHp, Math.max(1, m.hp) + hpGain);

      const stamGain = roleBand === 'rest' ? 45 : roleBand === 'task' ? 30 : 15;
      stamAfter = Math.min(m.maxStamina, m.stamina + stamGain);
      sustAfter = rationTier === 'quick' ? Math.min(m.maxSustenance, m.sustenance + 50) : m.sustenance;
    } else if (rationTier === 'none') {
      hpAfter = Math.max(1, m.hp - Math.round(effMaxHp * 0.10));
      sustAfter = Math.min(m.sustenance, 20);
      stamAfter = 0;
      starvedPenalty = true;
      exhaustedPenalty = true;
    } else {
      const baseHealPct = rationTier === 'hearty' ? 1.0 : isWaystation ? 0.65 : 0.45;
      const mealPct = baseHealPct + tendBonus;
      const roleMult = roleBand === 'watch' ? 0.5 : 1.0;
      const hpGain = Math.round(effMaxHp * mealPct * roleMult);
      hpAfter = Math.min(effMaxHp, Math.max(1, m.hp) + hpGain);

      if (roleBand === 'rest') {
        stamAfter = m.maxStamina;
      } else if (roleBand === 'task') {
        stamAfter = Math.max(m.stamina, 80);
      } else {
        stamAfter = Math.max(m.stamina, 55);
      }
      sustAfter = m.maxSustenance;
    }

    out[m.id] = {
      id: m.id,
      hpBefore: m.hp,
      hpAfter,
      maxHp: effMaxHp,
      stamBefore: m.stamina,
      stamAfter,
      sustBefore: m.sustenance,
      sustAfter,
      roleBand,
      starvedPenalty,
      exhaustedPenalty,
    };
  }
  return out;
}

export function calculateCampPreview(state: WorldProofState, plan: CampNightPlan): CampPreview {
  const isWaystation = isAtWaystationCamp(state.partyX, state.partyZ);
  const zone = state.getCurrentZone();
  const durationMode = resolveDurationMode(state, plan.durationMode);
  const rationTier = normalizeRationForDuration(durationMode, plan.rationTier);

  const bramwellCooking = state.party.some((m) => m.id === 'cook') && plan.roles.cook === 'cook_tinker';
  const baseRationCost =
    rationTier === 'hearty' ? 4 : rationTier === 'standard' ? 2 : rationTier === 'quick' ? 1 : 0;
  // Bramwell Field Cook reduces ration cost by 1p, strictly floored at >= 1p for any non-none ration
  const rationCost =
    baseRationCost === 0 ? 0 : bramwellCooking ? Math.max(1, baseRationCost - 1) : baseRationCost;
  const torchCost = !isWaystation && plan.burnTorch ? 1 : 0;

  const { ambushRiskPct, watcherCount } = calculateAmbushChance(state, plan, isWaystation, durationMode);
  const totalHours = getCampTotalHours(state, durationMode);
  const projectedClock = projectTimeAfterHours(state.time.day, state.time.timeHours, totalHours);
  const crewPreviews = computeCrewCampPreviews(state, { ...plan, durationMode, rationTier }, isWaystation);

  const availableProvisions = state.inventory.countItem('provisions');
  const availableTorches = state.inventory.countItem('torch');

  return {
    isWaystation,
    zone,
    durationMode,
    totalHours,
    projectedClock,
    rationCost,
    torchCost,
    ambushRiskPct,
    watcherCount,
    availableProvisions,
    availableTorches,
    canAffordRations: availableProvisions >= rationCost,
    canAffordTorch: availableTorches >= torchCost,
    crewPreviews,
  };
}

export function beginCampNight(
  state: WorldProofState,
  plan: CampNightPlan,
  rng: () => number = Math.random
): CampBeginResult {
  const preview = calculateCampPreview(state, plan);
  const effectiveRation = normalizeRationForDuration(preview.durationMode, plan.rationTier);

  if (!preview.canAffordRations) {
    return {
      ok: false,
      error: `Need ${preview.rationCost}× Provisions for selected rations.`,
      ambushed: false,
      surprised: false,
      zone: preview.zone,
      firstHalfHours: 0,
      remainingHours: 0,
    };
  }
  if (!preview.canAffordTorch) {
    return {
      ok: false,
      error: 'No Pitch Torch available to burn.',
      ambushed: false,
      surprised: false,
      zone: preview.zone,
      firstHalfHours: 0,
      remainingHours: 0,
    };
  }

  // Deduct supplies ONCE before rolling ambush (zero double-deduct!)
  for (let i = 0; i < preview.rationCost; i++) {
    state.inventory.consumeOneItem('provisions');
  }
  for (let i = 0; i < preview.torchCost; i++) {
    state.inventory.consumeOneItem('torch');
  }
  state.syncInventoryChanges();

  const ambushed = preview.ambushRiskPct > 0 && rng() * 100 < preview.ambushRiskPct;
  if (ambushed) {
    const firstHalfHours = preview.totalHours * 0.5;
    const remainingHours = preview.totalHours - firstHalfHours;
    state.advanceByHours(firstHalfHours);
    state.pendingCampRecovery = {
      durationMode: preview.durationMode,
      remainingHours,
      rationTier: effectiveRation,
      burnTorch: plan.burnTorch,
      roles: { ...plan.roles },
      isWaystation: preview.isWaystation,
      zone: preview.zone,
    };
    return {
      ok: true,
      ambushed: true,
      surprised: preview.watcherCount === 0,
      zone: preview.zone,
      firstHalfHours,
      remainingHours,
    };
  }

  const summary = applyCampRecoveryAndDawn(state, {
    durationMode: preview.durationMode,
    remainingHours: preview.totalHours,
    rationTier: effectiveRation,
    burnTorch: plan.burnTorch,
    roles: { ...plan.roles },
    isWaystation: preview.isWaystation,
    zone: preview.zone,
  });

  return {
    ok: true,
    ambushed: false,
    surprised: false,
    zone: preview.zone,
    firstHalfHours: preview.totalHours,
    remainingHours: 0,
    summary,
  };
}

export function applyCampRecoveryAndDawn(
  state: WorldProofState,
  recovery: PendingCampRecovery
): string {
  const durationMode = recovery.durationMode ?? (recovery.isWaystation ? 'safe_dawn' : 'full_8h');
  const rationTier = normalizeRationForDuration(durationMode, recovery.rationTier);
  const contagion =
    durationMode !== 'short_4h' ? state.inventory.applyBlightContagion() : { spoiledStacks: 0 };
  const oonaTending = state.party.some((m) => m.id === 'herbalist') && recovery.roles.herbalist === 'tend';
  const tamsinTinkering = state.party.some((m) => m.id === 'tinker') && recovery.roles.tinker === 'cook_tinker';

  let tinkerNote = '';
  if (tamsinTinkering && durationMode !== 'short_4h') {
    if (state.transport === 'cart' && state.wheelIntegrity < 100) {
      state.wheelIntegrity = Math.min(100, state.wheelIntegrity + 35);
      tinkerNote = ' · Wheel +35%';
    } else if (state.inventory.countItem('war_salvage') >= 1) {
      state.inventory.consumeOneItem('war_salvage');
      state.inventory.addItem('field_bandage', 1);
      tinkerNote = ' · Salvage → Bandage';
    }
  }

  const previews = computeCrewCampPreviews(
    state,
    {
      durationMode,
      rationTier,
      burnTorch: recovery.burnTorch,
      roles: recovery.roles,
    },
    recovery.isWaystation
  );

  for (const m of state.party) {
    const prev = previews[m.id];
    if (prev) {
      m.hp = prev.hpAfter;
      m.stamina = prev.stamAfter;
      m.sustenance = prev.sustAfter;
    }
    if (oonaTending) {
      m.blighted = false;
    }
  }

  if (durationMode === 'short_4h') {
    state.valorPoints = Math.min(state.maxValorPoints, state.valorPoints + 3);
    state.campBuff = null;
  } else {
    if (rationTier !== 'none') {
      state.valorPoints = state.maxValorPoints;
    }
    state.campBuff = rationTier === 'hearty' ? { wellFed: true } : null;
  }

  const hoursToAdvance =
    typeof recovery.remainingHours === 'number' && recovery.remainingHours > 0
      ? recovery.remainingHours
      : durationMode === 'short_4h'
        ? 4
        : durationMode === 'safe_dawn'
          ? computeHoursUntilDawn(state.time.timeHours)
          : 8;

  const adv = state.advanceByHours(hoursToAdvance);
  state.pendingCampRecovery = null;
  state.syncInventoryChanges();

  const spoilNote = contagion.spoiledStacks > 0 ? ` · ${contagion.spoiledStacks} ration spoiled!` : '';
  const wellFedNote = state.campBuff?.wellFed ? ' · Well-Fed (+10% Max HP & +1 Move next battle)' : '';
  const creepNote = adv.dawnsCrossed > 0 ? ` · +${adv.creepDelta}% Daily Creep` : '';
  if (durationMode === 'short_4h') {
    const vpNote = ` · VP ${state.valorPoints}/${state.maxValorPoints}`;
    return `Short Rest (+4h · ${state.time.getFormattedTime()})${vpNote}${creepNote}`;
  }
  const starveNote = rationTier === 'none' ? ' · Hungry (-10% HP, Exhausted)' : ' · VP 6/6';
  return `Camp Ended (Day ${state.day} · ${state.time.getFormattedTime()})${starveNote}${wellFedNote}${tinkerNote}${creepNote}${spoilNote}`;
}
