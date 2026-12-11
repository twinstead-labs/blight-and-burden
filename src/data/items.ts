export type ItemCategory = 'consumable' | 'gear' | 'relic' | 'material' | 'quest';

export interface ConsumableEffect {
  hp?: number;
  stamina?: number;
  sustenance?: number;
  cureBlight?: boolean;
  refreshed?: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  w: number;
  h: number;
  weightKg: number;
  maxStack: number;
  rotatable: boolean;
  contagious?: boolean;
  perishable?: boolean;
  iconPath: string;
  description: string;
  useEffect?: ConsumableEffect;
}

export const ITEM_CATALOG: Record<string, ItemDef> = {
  provisions: {
    id: 'provisions',
    name: 'Provisions',
    category: 'consumable',
    w: 1,
    h: 1,
    weightKg: 0.8,
    maxStack: 6,
    rotatable: false,
    perishable: true,
    iconPath: './assets/icons/items/provisions.png',
    description: 'Salted hardtack & dried meat. Consuming restores +25 Sustenance.',
    useEffect: { sustenance: 25 },
  },
  waterskin: {
    id: 'waterskin',
    name: 'Clean Waterskin',
    category: 'consumable',
    w: 1,
    h: 1,
    weightKg: 1.0,
    maxStack: 4,
    rotatable: false,
    iconPath: './assets/icons/items/waterskin.png',
    description: 'Boiled spring water. Restores +25 Stamina & grants Refreshed.',
    useEffect: { stamina: 25, refreshed: true },
  },
  field_bandage: {
    id: 'field_bandage',
    name: 'Field Bandage',
    category: 'consumable',
    w: 1,
    h: 1,
    weightKg: 0.3,
    maxStack: 6,
    rotatable: false,
    iconPath: './assets/icons/items/field_bandage.png',
    description: 'Linen dressing soaked in yarrow oil. Restores +25 HP.',
    useEffect: { hp: 25 },
  },
  blight_antidote: {
    id: 'blight_antidote',
    name: 'Blight Antidote',
    category: 'consumable',
    w: 1,
    h: 1,
    weightKg: 0.4,
    maxStack: 4,
    rotatable: false,
    iconPath: './assets/icons/items/blight_antidote.png',
    description: 'Alchemical purge draught. Cures Blighted and restores +8 HP.',
    useEffect: { cureBlight: true, hp: 8 },
  },
  torch: {
    id: 'torch',
    name: 'Pitch Torch',
    category: 'gear',
    w: 1,
    h: 2,
    weightKg: 0.7,
    maxStack: 4,
    rotatable: true,
    iconPath: './assets/icons/items/torch.png',
    description: 'Pitch-soaked expedition brand for pushing back darkness & spore damp.',
  },
  repair_kit: {
    id: 'repair_kit',
    name: 'Cartwright Kit',
    category: 'gear',
    w: 2,
    h: 1,
    weightKg: 2.2,
    maxStack: 2,
    rotatable: true,
    iconPath: './assets/icons/items/repair_kit.png',
    description: 'Iron bands, axle pins, & mallet for reinforcing field gear and cart wheels.',
  },
  war_salvage: {
    id: 'war_salvage',
    name: 'War Salvage',
    category: 'material',
    w: 2,
    h: 1,
    weightKg: 3.0,
    maxStack: 4,
    rotatable: true,
    iconPath: './assets/icons/items/war_salvage.png',
    description: 'Seasoned garrison timber & iron fittings recovered from frontier ruins.',
  },
  wild_herbs: {
    id: 'wild_herbs',
    name: 'Wild Bitterleaf',
    category: 'material',
    w: 1,
    h: 1,
    weightKg: 0.2,
    maxStack: 6,
    rotatable: false,
    perishable: true,
    iconPath: './assets/icons/items/wild_herbs.png',
    description: 'Bitter borderland flora prized for poultices and blight antidotes.',
  },
  broken_relic: {
    id: 'broken_relic',
    name: 'Ashen Censer',
    category: 'relic',
    w: 2,
    h: 2,
    weightKg: 4.5,
    maxStack: 1,
    rotatable: false,
    iconPath: './assets/icons/items/broken_relic.png',
    description: 'Cracked garrison war-relic stamped with seven-year-old Ashenford seals.',
  },
  broken_grand_relic: {
    id: 'broken_grand_relic',
    name: 'Sovereign Standard',
    category: 'relic',
    w: 2,
    h: 2,
    weightKg: 5.0,
    maxStack: 1,
    rotatable: false,
    iconPath: './assets/icons/items/broken_relic.png',
    description: 'Iron-bound frontier war-relic recovered from the Cinder-Bound Warlord.',
  },
  raw_blight_crystal: {
    id: 'raw_blight_crystal',
    name: 'Raw Blight Crystal',
    category: 'material',
    w: 1,
    h: 1,
    weightKg: 1.2,
    maxStack: 4,
    rotatable: false,
    contagious: true,
    iconPath: './assets/icons/items/blight_core.png',
    description: 'Volatile crystalline shard harvested from northern warlords. Spoils adjacent rations on Camp Night.',
  },
  blight_core: {
    id: 'blight_core',
    name: 'Sealed Blight Core',
    category: 'quest',
    w: 2,
    h: 2,
    weightKg: 14.0,
    maxStack: 1,
    rotatable: false,
    contagious: true,
    iconPath: './assets/icons/items/blight_core.png',
    description: 'Volatile 2×2 alchemical core from Boss Crater. Spoils unsealed adjacent food & herbs unless housed in a Lead-Lined Partition.',
  },
  spoiled_ration: {
    id: 'spoiled_ration',
    name: 'Spoiled Ration',
    category: 'material',
    w: 1,
    h: 1,
    weightKg: 0.8,
    maxStack: 6,
    rotatable: false,
    iconPath: './assets/icons/items/spoiled_ration.png',
    description: 'Tainted by proximity to an uninsulated Blight Core. Discard or burn.',
  },
};

export function getItemDef(itemId: string): ItemDef | undefined {
  return ITEM_CATALOG[itemId];
}
