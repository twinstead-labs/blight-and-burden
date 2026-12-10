import { describe, expect, it } from 'vitest';
import { CombatEngine } from '../CombatEngine.ts';
import { encodeFogGrid, loadFromStorage, saveToStorage, type SavePayloadV1, type StorageLike } from '../SaveManager.ts';
import {
  buyShopItem,
  garrisonRest,
  getShopItemPrice,
  getVillageStatBonuses,
  sellSalvageOrRelic,
  SHOP_CATALOG,
  upgradeFacility,
} from '../VillageEconomy.ts';
import { WorldProofState } from '../WorldProofState.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

describe('Gate 3.3 Ashenford Village Economy & Anti-Lost-Silver Shop', () => {
  it('upgrades all 4 facilities, applies dynamic stats (anti-double-apply), and slows daily Blight Creep', () => {
    const state = new WorldProofState();
    state.silver = 600;
    state.blightCreep = 20;
    state.inventory.addItem('war_salvage', 21);

    // Blacksmith Lv.1 (+2 ATK/+1 DEF) -> Lv.2 (+4 ATK/+3 DEF)
    expect(upgradeFacility(state, 'blacksmith').ok).toBe(true);
    expect(state.villageLevels.blacksmith).toBe(1);
    expect(upgradeFacility(state, 'blacksmith').ok).toBe(true);
    expect(state.villageLevels.blacksmith).toBe(2);

    // Apothecary Lv.1 -> Lv.2 (+10% Max HP & -20% medical prices)
    expect(upgradeFacility(state, 'apothecary').ok).toBe(true);
    expect(upgradeFacility(state, 'apothecary').ok).toBe(true);
    expect(state.villageLevels.apothecary).toBe(2);
    const bandageSpec = SHOP_CATALOG.find((s) => s.itemId === 'field_bandage')!;
    expect(getShopItemPrice(bandageSpec, state.villageLevels)).toBe(10); // 12 * 0.8 = 9.6 -> 10
    expect(state.getEffectiveCrewMaxHp(state.party[0])).toBe(Math.round(115 * 1.1));

    // Stables Lv.1 -> Mule (5x3), Lv.2 -> Cart (6x4)
    expect(upgradeFacility(state, 'stables').ok).toBe(true);
    expect(state.transport).toBe('mule');
    expect(state.unlockedTransportTier).toBe('mule');
    expect(state.inventory.getContainerDimensions('cargo')).toEqual({ cols: 5, rows: 3 });

    expect(upgradeFacility(state, 'stables').ok).toBe(true);
    expect(state.transport).toBe('cart');
    expect(state.unlockedTransportTier).toBe('cart');
    expect(state.inventory.getContainerDimensions('cargo')).toEqual({ cols: 6, rows: 4 });

    // Wall & Watch Lv.1 (-5% creep, daily 3.5%) -> Lv.2 (-10% creep, daily 2.5%, +10m Z1 vision)
    expect(upgradeFacility(state, 'wall').ok).toBe(true);
    expect(state.blightCreep).toBe(15);
    expect(state.getDailyBlightCreepRate()).toBe(3.5);
    expect(upgradeFacility(state, 'wall').ok).toBe(true);
    expect(state.blightCreep).toBe(5);
    expect(state.getDailyBlightCreepRate()).toBe(2.5);
    expect(state.getSightRadiusM()).toBe(52); // 42 base + 10 Wall Lv.2

    // Save -> Reload MUST NOT double-apply Apothecary +10% Max HP or Blacksmith +ATK/+DEF
    const storage = makeMemoryStorage();
    saveToStorage(state.buildSavePayload(encodeFogGrid(new Uint8Array(400 * 560))), storage);
    const reloaded = new WorldProofState();
    reloaded.applySavedState(loadFromStorage(storage)!);

    expect(reloaded.getEffectiveCrewMaxHp(reloaded.party[0])).toBe(Math.round(115 * 1.1));
    expect(getVillageStatBonuses(reloaded.villageLevels)).toMatchObject({
      atkBonus: 4,
      defBonus: 3,
      maxHpMult: 1.1,
      dailyBlightCreep: 2.5,
    });

    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Village Bonus Check',
      enemies: ['wolf'],
      party: reloaded.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: m.level,
        xp: m.xp,
        hp: m.hp,
        maxHp: m.maxHp,
        stamina: m.stamina,
        blighted: m.blighted,
      })),
      valorPoints: reloaded.valorPoints,
      transportTier: reloaded.transport,
      wheelIntegrity: reloaded.wheelIntegrity,
      muleCalmness: reloaded.muleCalmness,
      villageLevels: reloaded.villageLevels,
    });
    const torin = engine.units.find((u) => u.specialistId === 'vanguard')!;
    expect(torin.atk).toBe(11 + 4);
    expect(torin.def).toBe(9 + 3);
    expect(torin.maxHp).toBe(Math.round(115 * 1.1));
  });

  it('enforces Anti-Lost-Silver full-grid abort & supports selling broken_grand_relic + Garrison Rest', () => {
    const state = new WorldProofState();
    state.silver = 100;

    // Empty all starter items, then pack Backpack (4x2) + all 4 Crew Pouches (4x2x2) 100% full with 2x2 relics & full 1x1 repair/bandage stacks
    state.inventory.items = [];
    state.inventory.overflow = [];
    state.inventory.placeItem('cargo', 'broken_relic', 0, 0, false, 1);
    state.inventory.placeItem('cargo', 'broken_grand_relic', 2, 0, false, 1);
    for (const cid of state.inventory.crewIds) {
      state.inventory.placeItem(`crew_${cid}`, 'blight_core', 0, 0, false, 1);
    }

    // Buying Torch or Provisions when zero free slots / stacks exist MUST abort cleanly & deduct 0 Silver
    const failBuy = buyShopItem(state, 'provisions');
    expect(failBuy.ok).toBe(false);
    expect(failBuy.reason).toBe('inventory_full');
    expect(failBuy.message).toBe('Inventory full — upgrade Stables or sell Salvage first');
    expect(state.silver).toBe(100);
    expect(state.inventory.overflow.length).toBe(0);

    // Sell broken_grand_relic (+80s) and broken_relic (+45s) at Blacksmith
    const sellGrand = sellSalvageOrRelic(state, 'broken_grand_relic');
    expect(sellGrand.ok).toBe(true);
    expect(state.silver).toBe(180);

    // Now Cargo has free space -> Provisioner purchase succeeds cleanly
    const okBuy = buyShopItem(state, 'provisions');
    expect(okBuy.ok).toBe(true);
    expect(state.silver).toBe(170);
    expect(state.inventory.countItem('provisions')).toBe(1);

    // Garrison Rest advances Dawn cleanly with Apothecary Lv.1 full cure vs Lv.0 +50%
    state.party[0].hp = 10;
    state.party[0].blighted = true;
    const rest0 = garrisonRest(state);
    expect(rest0.day).toBe(2);
    expect(state.party[0].hp).toBe(10 + Math.round(115 * 0.5));
    expect(state.party[0].blighted).toBe(true);

    state.silver = 100;
    state.inventory.addItem('war_salvage', 2);
    expect(upgradeFacility(state, 'apothecary').ok).toBe(true);
    garrisonRest(state);
    expect(state.party[0].hp).toBe(115);
    expect(state.party[0].blighted).toBe(false);
  });

  it('maintains backward-compatible SaveManager load for older Gate 3.1/3.2 payloads', () => {
    const base = new WorldProofState();
    const fullSave = base.buildSavePayload(encodeFogGrid(new Uint8Array(400 * 560)));
    // Strip Gate 3.3 optional fields to simulate an older save
    const legacySave = { ...fullSave } as Partial<SavePayloadV1>;
    delete legacySave.villageLevels;
    delete legacySave.unlockedTransportTier;
    delete legacySave.campBuff;

    const loaded = new WorldProofState();
    loaded.villageLevels.blacksmith = 2; // dirty state before load
    loaded.applySavedState(legacySave as SavePayloadV1);

    expect(loaded.villageLevels).toEqual({ blacksmith: 0, apothecary: 0, stables: 0, wall: 0 });
    expect(loaded.unlockedTransportTier).toBe('backpack');
    expect(loaded.campBuff).toBeNull();
  });
});
