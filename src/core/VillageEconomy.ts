import type { TransportTier } from '../data/terrain.ts';
import { getItemDef } from '../data/items.ts';
import { getCrewCombatStats } from '../data/combatData.ts';
import { EventBus } from './EventBus.ts';
import type { WorldProofState } from './WorldProofState.ts';

export type VillageFacilityId = 'blacksmith' | 'apothecary' | 'stables' | 'wall';

export interface VillageLevels {
  blacksmith: number;
  apothecary: number;
  stables: number;
  wall: number;
}

export interface VillageStatBonuses {
  atkBonus: number;
  defBonus: number;
  maxHpMult: number;
  medicalPriceMult: number;
  dailyBlightCreep: number;
  z1DayVisionBonusM: number;
}

export interface FacilityTierSpec {
  level: 1 | 2;
  silver: number;
  salvage: number;
  title: string;
  bonusText: string;
}

export interface FacilityConfig {
  id: VillageFacilityId;
  name: string;
  npcName: string;
  icon: string;
  description: string;
  tiers: [FacilityTierSpec, FacilityTierSpec];
}

export interface ShopItemSpec {
  itemId: 'provisions' | 'waterskin' | 'torch' | 'field_bandage' | 'blight_antidote';
  facility: 'stables' | 'blacksmith' | 'apothecary';
  minLevel: number;
  basePrice: number;
  isMedical: boolean;
}

export const SHOP_CATALOG: readonly ShopItemSpec[] = [
  { itemId: 'provisions', facility: 'stables', minLevel: 0, basePrice: 10, isMedical: false },
  { itemId: 'waterskin', facility: 'stables', minLevel: 0, basePrice: 8, isMedical: true },
  { itemId: 'torch', facility: 'blacksmith', minLevel: 1, basePrice: 6, isMedical: false },
  { itemId: 'field_bandage', facility: 'apothecary', minLevel: 1, basePrice: 12, isMedical: true },
  { itemId: 'blight_antidote', facility: 'apothecary', minLevel: 1, basePrice: 18, isMedical: true },
];

export const SELL_PRICES: Record<'war_salvage' | 'broken_relic' | 'broken_grand_relic', number> = {
  war_salvage: 12,
  broken_relic: 45,
  broken_grand_relic: 80,
};

export const LEAD_PARTITION_STANDARD_COST = { silver: 55, salvage: 3 } as const;
export const LEAD_PARTITION_SCHEMATIC_COST = { silver: 25, salvage: 1 } as const;

export interface LeadPartitionOffer {
  installed: boolean;
  prereqMet: boolean;
  schematicFound: boolean;
  silverCost: number;
  salvageCost: number;
  canInstall: boolean;
  reason?: string;
}

export function getLeadPartitionOffer(state: WorldProofState): LeadPartitionOffer {
  const installed = state.leadLinedPartitionInstalled;
  const prereqMet = state.villageLevels.blacksmith >= 1 && state.villageLevels.stables >= 1;
  const schematicFound = state.leadLiningSchematicFound;
  const cost = schematicFound ? LEAD_PARTITION_SCHEMATIC_COST : LEAD_PARTITION_STANDARD_COST;
  const salvageCount = state.inventory.countItem('war_salvage');

  let reason: string | undefined;
  if (installed) reason = 'Installed in Cargo Bay (2×2)';
  else if (!prereqMet) reason = 'Requires Blacksmith Lv.1+ & Stables Lv.1+ (Pack Mule or Cart)';
  else if (state.silver < cost.silver) reason = `Need ${cost.silver}s Silver`;
  else if (salvageCount < cost.salvage) reason = `Need ${cost.salvage}× War Salvage`;

  return {
    installed,
    prereqMet,
    schematicFound,
    silverCost: cost.silver,
    salvageCost: cost.salvage,
    canInstall: !installed && prereqMet && state.silver >= cost.silver && salvageCount >= cost.salvage,
    reason,
  };
}

export function installLeadLinedPartition(state: WorldProofState): VillageTxResult {
  const offer = getLeadPartitionOffer(state);
  if (offer.installed) {
    return { ok: false, reason: 'max_level', message: 'Lead-Lined Partition (2×2) is already installed in Cargo.' };
  }
  if (!offer.prereqMet) {
    return { ok: false, reason: 'locked', message: offer.reason ?? 'Requires Blacksmith Lv.1+ & Stables Lv.1+.' };
  }
  if (state.silver < offer.silverCost) {
    return {
      ok: false,
      reason: 'insufficient_silver',
      message: `Need ${offer.silverCost}s Silver to forge Lead-Lined Partition.`,
    };
  }
  if (state.inventory.countItem('war_salvage') < offer.salvageCost) {
    return {
      ok: false,
      reason: 'insufficient_salvage',
      message: `Need ${offer.salvageCost}× War Salvage to forge Lead-Lined Partition.`,
    };
  }

  state.silver -= offer.silverCost;
  for (let i = 0; i < offer.salvageCost; i++) {
    state.inventory.consumeOneItem('war_salvage');
  }
  state.leadLinedPartitionInstalled = true;
  state.inventory.leadPartitionRect = { x: 0, y: 0, w: 2, h: 2 };
  state.syncInventoryChanges();
  EventBus.emit('save:request', 'Lead-Lined Partition Installed');

  return {
    ok: true,
    price: offer.silverCost,
    message: 'Lead-Lined Partition (2×2) installed in Caravan Cargo! Neutralizes Blight Core radiation.',
  };
}

export const FACILITY_CONFIGS: Record<VillageFacilityId, FacilityConfig> = {
  blacksmith: {
    id: 'blacksmith',
    name: 'Blacksmith Forge',
    npcName: 'Garrick',
    icon: '⚒',
    description: 'Tempers garrison blades, buys salvaged iron & war-relics, and supplies pitch torches.',
    tiers: [
      {
        level: 1,
        silver: 30,
        salvage: 2,
        title: 'Forged Smithy',
        bonusText: '+2 ATK / +1 DEF (Steel-Edged Arms) · Unlocks Pitch Torch (6s)',
      },
      {
        level: 2,
        silver: 65,
        salvage: 4,
        title: 'Masterwork Forge',
        bonusText: '+4 ATK / +3 DEF total (Masterwork Arms)',
      },
    ],
  },
  apothecary: {
    id: 'apothecary',
    name: 'Apothecary Lab',
    npcName: 'Maren',
    icon: '⚗',
    description: 'Brews wound dressings and purge draughts; upgrades Garrison Rest into full restoration.',
    tiers: [
      {
        level: 1,
        silver: 25,
        salvage: 2,
        title: 'Field Dispensary',
        bonusText: 'Unlocks Medical Shop · Garrison Rest heals 100% HP + Cures Blighted',
      },
      {
        level: 2,
        silver: 55,
        salvage: 3,
        title: 'Alchemical Lab',
        bonusText: '-20% Medical Shop prices · +10% Max HP (Bitterleaf Tonic)',
      },
    ],
  },
  stables: {
    id: 'stables',
    name: 'Stables & Provisioner',
    npcName: 'Alden',
    icon: '🐎',
    description: 'Supplies hardtack rations & spring waterskins, and outfits pack animals and cargo carts.',
    tiers: [
      {
        level: 1,
        silver: 40,
        salvage: 1,
        title: 'Pack Mule Outfit',
        bonusText: 'Unlocks & equips Pack Mule (5×3 Cargo · 48 kg)',
      },
      {
        level: 2,
        silver: 90,
        salvage: 3,
        title: 'Expedition Cart',
        bonusText: 'Unlocks & equips Expedition Cart (6×4 Cargo · 95 kg)',
      },
    ],
  },
  wall: {
    id: 'wall',
    name: 'Wall & Watch',
    npcName: 'Capt. Serra',
    icon: '🛡',
    description: 'Reinforces Ashenford perimeter palisades to slow the creeping northern blight.',
    tiers: [
      {
        level: 1,
        silver: 35,
        salvage: 2,
        title: 'Reinforced Palisade',
        bonusText: '-5% Blight Creep now · Daily Creep slowed 4.5% → 3.5%/day',
      },
      {
        level: 2,
        silver: 75,
        salvage: 4,
        title: 'Garrison Bastion',
        bonusText: '-10% Blight Creep now · Daily Creep slowed → 2.5%/day · +10m Z1 Day Vision',
      },
    ],
  },
};

export interface VillageTxResult {
  ok: boolean;
  reason?: 'max_level' | 'locked' | 'insufficient_silver' | 'insufficient_salvage' | 'inventory_full' | 'none_to_sell';
  message: string;
  newLevel?: number;
  price?: number;
}

export function DEFAULT_VILLAGE_LEVELS(): VillageLevels {
  return { blacksmith: 0, apothecary: 0, stables: 0, wall: 0 };
}

export function normalizeVillageLevels(raw?: Partial<VillageLevels> | null): VillageLevels {
  return {
    blacksmith: clampLevel(raw?.blacksmith),
    apothecary: clampLevel(raw?.apothecary),
    stables: clampLevel(raw?.stables),
    wall: clampLevel(raw?.wall),
  };
}

function clampLevel(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(2, Math.floor(val)));
}

export function getVillageStatBonuses(levels: VillageLevels): VillageStatBonuses {
  const bs = clampLevel(levels.blacksmith);
  const ap = clampLevel(levels.apothecary);
  const wl = clampLevel(levels.wall);

  return {
    atkBonus: bs >= 2 ? 4 : bs === 1 ? 2 : 0,
    defBonus: bs >= 2 ? 3 : bs === 1 ? 1 : 0,
    maxHpMult: ap >= 2 ? 1.10 : 1.0,
    medicalPriceMult: ap >= 2 ? 0.80 : 1.0,
    dailyBlightCreep: wl >= 2 ? 2.5 : wl === 1 ? 3.5 : 4.5,
    z1DayVisionBonusM: wl >= 2 ? 10 : 0,
  };
}

export function getUnlockedTransportFromStables(stablesLevel: number): TransportTier {
  if (stablesLevel >= 2) return 'cart';
  if (stablesLevel >= 1) return 'mule';
  return 'backpack';
}

export function isShopItemUnlocked(spec: ShopItemSpec, levels: VillageLevels): boolean {
  return levels[spec.facility] >= spec.minLevel;
}

export function getShopItemPrice(spec: ShopItemSpec, levels: VillageLevels): number {
  const bonuses = getVillageStatBonuses(levels);
  return spec.isMedical ? Math.max(1, Math.round(spec.basePrice * bonuses.medicalPriceMult)) : spec.basePrice;
}

export function upgradeFacility(state: WorldProofState, facilityId: VillageFacilityId): VillageTxResult {
  const currentLv = state.villageLevels[facilityId];
  if (currentLv >= 2) {
    return { ok: false, reason: 'max_level', message: `${FACILITY_CONFIGS[facilityId].name} is already at Max Level (Lv.2).` };
  }

  const tierSpec = FACILITY_CONFIGS[facilityId].tiers[currentLv];
  const salvageCount = state.inventory.countItem('war_salvage');
  if (state.silver < tierSpec.silver) {
    return {
      ok: false,
      reason: 'insufficient_silver',
      message: `Need ${tierSpec.silver}s Silver to build ${tierSpec.title}.`,
    };
  }
  if (salvageCount < tierSpec.salvage) {
    return {
      ok: false,
      reason: 'insufficient_salvage',
      message: `Need ${tierSpec.salvage}× War Salvage to build ${tierSpec.title}.`,
    };
  }

  state.silver -= tierSpec.silver;
  for (let i = 0; i < tierSpec.salvage; i++) {
    state.inventory.consumeOneItem('war_salvage');
  }

  const nextLv = currentLv + 1;
  state.villageLevels[facilityId] = nextLv;

  if (facilityId === 'stables') {
    const newTier: TransportTier = nextLv >= 2 ? 'cart' : 'mule';
    state.unlockedTransportTier = newTier;
    state.transport = newTier;
    state.inventory.setTransportTier(newTier);
  } else if (facilityId === 'wall') {
    const pushback = nextLv === 1 ? 5 : 10;
    state.blightCreep = Math.max(0, Math.min(100, Number((state.blightCreep - pushback).toFixed(1))));
  } else if (facilityId === 'apothecary' && nextLv === 2) {
    for (const m of state.party) {
      if (m.hp > 0) {
        const baseMax = getCrewCombatStats(m.id, m.level).maxHp;
        const nextMax = state.getEffectiveCrewMaxHp(m);
        const delta = Math.max(0, nextMax - baseMax);
        m.hp = Math.min(nextMax, m.hp + delta);
      }
    }
  }

  state.syncInventoryChanges();
  EventBus.emit('village:upgraded', { facilityId, level: nextLv });
  return {
    ok: true,
    newLevel: nextLv,
    message: `${tierSpec.title} (Lv.${nextLv}) completed! ${tierSpec.bonusText}`,
  };
}

export function buyShopItem(
  state: WorldProofState,
  itemId: ShopItemSpec['itemId']
): VillageTxResult {
  const spec = SHOP_CATALOG.find((s) => s.itemId === itemId);
  if (!spec) {
    return { ok: false, reason: 'locked', message: 'Item not sold here.' };
  }
  if (!isShopItemUnlocked(spec, state.villageLevels)) {
    return {
      ok: false,
      reason: 'locked',
      message: `Rebuild ${FACILITY_CONFIGS[spec.facility].name} to Lv.${spec.minLevel} first.`,
    };
  }

  const price = getShopItemPrice(spec, state.villageLevels);
  if (state.silver < price) {
    return {
      ok: false,
      reason: 'insufficient_silver',
      message: `Need ${price}s Silver to buy ${getItemDef(itemId)?.name ?? itemId}.`,
    };
  }

  // CRITICAL Anti-Lost-Silver Rule: strictly reject if item would overflow GridInventory
  const placed = state.inventory.tryAddItemStrict(itemId, 1);
  if (!placed) {
    return {
      ok: false,
      reason: 'inventory_full',
      message: 'Inventory full — upgrade Stables or sell Salvage first',
    };
  }

  state.silver -= price;
  state.syncInventoryChanges();
  const def = getItemDef(itemId);
  return {
    ok: true,
    price,
    message: `Purchased ${def?.name ?? itemId} (-${price}s).`,
  };
}

export function sellSalvageOrRelic(
  state: WorldProofState,
  itemId: 'war_salvage' | 'broken_relic' | 'broken_grand_relic'
): VillageTxResult {
  if (state.inventory.countItem(itemId) <= 0) {
    return {
      ok: false,
      reason: 'none_to_sell',
      message: `No ${getItemDef(itemId)?.name ?? itemId} in pack.`,
    };
  }
  const price = SELL_PRICES[itemId];
  state.inventory.consumeOneItem(itemId);
  state.silver += price;
  state.syncInventoryChanges();
  return {
    ok: true,
    price,
    message: `Sold ${getItemDef(itemId)?.name ?? itemId} (+${price}s).`,
  };
}

export function garrisonRest(state: WorldProofState): { day: number; blightCreep: number; message: string } {
  const contagion = state.inventory.applyBlightContagion();
  const apLv = state.villageLevels.apothecary;
  const fullCure = apLv >= 1;

  for (const m of state.party) {
    const effMaxHp = state.getEffectiveCrewMaxHp(m);
    const healAmt = fullCure ? effMaxHp : Math.round(effMaxHp * 0.5);
    m.hp = Math.min(effMaxHp, Math.max(1, m.hp) + healAmt);
    m.stamina = m.maxStamina;
    m.sustenance = m.maxSustenance;
    if (fullCure) {
      m.blighted = false;
    }
  }

  state.valorPoints = state.maxValorPoints;
  const dawn = state.advanceToDawn();
  state.syncInventoryChanges();

  const spoilNote = contagion.spoiledStacks > 0 ? ` · ${contagion.spoiledStacks} ration stack spoiled!` : '';
  const cureNote = fullCure ? 'Full HP & Cured Blighted' : '+50% HP';
  return {
    day: dawn.day,
    blightCreep: dawn.blightCreep,
    message: `Garrison Rest until Dawn (Day ${dawn.day} · 06:00): ${cureNote}, 100% Stam/Sust, 6/6 VP${spoilNote}.`,
  };
}
