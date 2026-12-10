import { WAYSTATION_1_POS, WAYSTATION_2_POS, type ZoneId } from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export const OONA_TEND_BONUS_PCT = 20;
export const ASSIST_REST_BONUS_PCT = 10;

export type CampRationTier = 'none' | 'standard' | 'hearty';
export type CampRole = 'rest' | 'watch' | 'tend' | 'cook_tinker';

export interface CampBuffState {
  wellFed: boolean;
}

export interface CampNightPlan {
  rationTier: CampRationTier;
  burnTorch: boolean;
  roles: Record<string, CampRole>;
}

export interface PendingCampRecovery extends CampNightPlan {
  isWaystation: boolean;
  zone: ZoneId;
}

export interface CampPreview {
  isWaystation: boolean;
  zone: ZoneId;
  rationCost: number;
  torchCost: number;
  ambushRiskPct: number;
  watcherCount: number;
  availableProvisions: number;
  availableTorches: number;
  canAffordRations: boolean;
  canAffordTorch: boolean;
}

export interface CampBeginResult {
  ok: boolean;
  error?: string;
  ambushed: boolean;
  surprised: boolean;
  zone: ZoneId;
  summary?: string;
}

export function isAtWaystationCamp(x: number, z: number): boolean {
  return (
    Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 24.0 ||
    Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 24.0
  );
}

export function createDefaultCampPlan(state: WorldProofState): CampNightPlan {
  const roles: Record<string, CampRole> = {};
  for (const m of state.party) {
    if (m.id === 'herbalist') roles[m.id] = 'tend';
    else if (m.id === 'cook') roles[m.id] = 'cook_tinker';
    else roles[m.id] = 'rest';
  }
  const prov = state.inventory.countItem('provisions');
  const rationTier: CampRationTier = prov >= 2 ? 'standard' : 'none';
  return {
    rationTier,
    burnTorch: false,
    roles,
  };
}

export function calculateCampPreview(state: WorldProofState, plan: CampNightPlan): CampPreview {
  const isWaystation = isAtWaystationCamp(state.partyX, state.partyZ);
  const zone = state.getCurrentZone();

  const bramwellCooking = state.party.some((m) => m.id === 'cook') && plan.roles.cook === 'cook_tinker';
  const baseRationCost = plan.rationTier === 'hearty' ? 4 : plan.rationTier === 'standard' ? 2 : 0;
  const rationCost =
    baseRationCost === 0 ? 0 : bramwellCooking ? Math.max(1, baseRationCost - 1) : baseRationCost;
  const torchCost = !isWaystation && plan.burnTorch ? 1 : 0;

  let watchReduction = 0;
  let watcherCount = 0;
  for (const m of state.party) {
    if (plan.roles[m.id] === 'watch') {
      watcherCount++;
      watchReduction += m.id === 'hunter' || m.id === 'scout' ? 25 : 20;
    }
  }

  const baseZoneRisk = zone === 1 ? 35 : zone === 2 ? 45 : 55;
  const ambushRiskPct = isWaystation
    ? 0
    : Math.max(0, Math.min(80, baseZoneRisk - (torchCost > 0 ? 15 : 0) - watchReduction));

  const availableProvisions = state.inventory.countItem('provisions');
  const availableTorches = state.inventory.countItem('torch');

  return {
    isWaystation,
    zone,
    rationCost,
    torchCost,
    ambushRiskPct,
    watcherCount,
    availableProvisions,
    availableTorches,
    canAffordRations: availableProvisions >= rationCost,
    canAffordTorch: availableTorches >= torchCost,
  };
}

export function beginCampNight(
  state: WorldProofState,
  plan: CampNightPlan,
  rng: () => number = Math.random
): CampBeginResult {
  const preview = calculateCampPreview(state, plan);
  if (!preview.canAffordRations) {
    return {
      ok: false,
      error: `Need ${preview.rationCost}× Provisions for selected rations.`,
      ambushed: false,
      surprised: false,
      zone: preview.zone,
    };
  }
  if (!preview.canAffordTorch) {
    return {
      ok: false,
      error: 'No Pitch Torch available to burn.',
      ambushed: false,
      surprised: false,
      zone: preview.zone,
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
    state.pendingCampRecovery = {
      rationTier: plan.rationTier,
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
    };
  }

  const summary = applyCampRecoveryAndDawn(state, {
    rationTier: plan.rationTier,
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
    summary,
  };
}

export function applyCampRecoveryAndDawn(
  state: WorldProofState,
  recovery: PendingCampRecovery
): string {
  const contagion = state.inventory.applyBlightContagion();
  const oonaTending = state.party.some((m) => m.id === 'herbalist') && recovery.roles.herbalist === 'tend';
  const assistMembers = new Set(
    state.party
      .filter((m) => m.id !== 'herbalist' && recovery.roles[m.id] === 'tend')
      .map((m) => m.id)
  );
  const tamsinTinkering = state.party.some((m) => m.id === 'tinker') && recovery.roles.tinker === 'cook_tinker';

  let tinkerNote = '';
  if (tamsinTinkering) {
    if (state.transport === 'cart' && state.wheelIntegrity < 100) {
      state.wheelIntegrity = Math.min(100, state.wheelIntegrity + 35);
      tinkerNote = ' · Wheel +35%';
    } else if (state.inventory.countItem('war_salvage') >= 1) {
      state.inventory.consumeOneItem('war_salvage');
      state.inventory.addItem('field_bandage', 1);
      tinkerNote = ' · Salvage → Bandage';
    }
  }

  for (const m of state.party) {
    const effMaxHp = state.getEffectiveCrewMaxHp(m);
    const role = recovery.roles[m.id] ?? 'rest';

    if (recovery.rationTier === 'none') {
      m.hp = Math.max(1, m.hp - Math.round(effMaxHp * 0.10));
      m.sustenance = Math.min(m.sustenance, 20);
      m.stamina = 0;
    } else {
      m.sustenance = m.maxSustenance;
      const oonaBonus = oonaTending && m.id !== 'herbalist' ? OONA_TEND_BONUS_PCT / 100 : 0;
      let assistCount = 0;
      for (const aId of assistMembers) {
        if (aId !== m.id) assistCount++;
      }
      const assistBonus = Math.min(0.20, assistCount * (ASSIST_REST_BONUS_PCT / 100));
      const tendBonus = oonaBonus + assistBonus;
      if (role === 'watch') {
        const hpGain = Math.round(effMaxHp * (0.20 + tendBonus));
        m.hp = Math.min(effMaxHp, Math.max(1, m.hp) + hpGain);
        m.stamina = Math.min(m.maxStamina, m.stamina + Math.round(m.maxStamina * 0.50));
      } else {
        const baseHealPct =
          recovery.rationTier === 'hearty' ? 1.0 : recovery.isWaystation ? 0.65 : 0.45;
        const hpGain = Math.round(effMaxHp * (baseHealPct + tendBonus));
        m.hp = Math.min(effMaxHp, Math.max(1, m.hp) + hpGain);
        m.stamina = m.maxStamina;
      }
    }

    if (oonaTending) {
      m.blighted = false;
    }
  }

  if (recovery.rationTier !== 'none') {
    state.valorPoints = state.maxValorPoints;
  }
  state.campBuff = recovery.rationTier === 'hearty' ? { wellFed: true } : null;
  const dawn = state.advanceToDawn();
  state.pendingCampRecovery = null;
  state.syncInventoryChanges();

  const spoilNote = contagion.spoiledStacks > 0 ? ` · ${contagion.spoiledStacks} ration spoiled!` : '';
  const wellFedNote = state.campBuff?.wellFed ? ' · Well-Fed (+10% Max HP & +1 Move next battle)' : '';
  const starveNote = recovery.rationTier === 'none' ? ' · Hungry (-10% HP, Exhausted)' : ' · VP 6/6';
  return `Camp Dawn (Day ${dawn.day} · 06:00)${starveNote}${wellFedNote}${tinkerNote}${spoilNote}`;
}
