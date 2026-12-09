import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ITEM_CATALOG } from '../../data/items.ts';
import { SPECIALISTS } from '../../data/specialists.ts';
import { GridInventory } from '../GridInventory.ts';

describe('GridInventory (Gate 3.1)', () => {
  it('supports starter loadout and synced provision count', () => {
    const inv = new GridInventory(['torin', 'rowan', 'bram', 'oona'], 'backpack');
    inv.populateStarterLoadout();
    expect(inv.getProvisionCount()).toBe(4);
    expect(inv.getContainerDimensions('cargo')).toEqual({ cols: 4, rows: 2 });
    expect(inv.getContainerDimensions('crew_torin')).toEqual({ cols: 2, rows: 2 });
  });

  it('enforces rectangular bounds, overlaps, and [R] 90-deg rotation', () => {
    const inv = new GridInventory(['torin'], 'mule');
    // repair_kit is 2x1 natively
    const placed = inv.placeItem('crew_torin', 'repair_kit', 0, 0, false, 1);
    expect(placed).not.toBeNull();
    // Overlapping at (1,0) must fail
    expect(inv.canPlace('crew_torin', 'provisions', 1, 0, false)).toBe(false);
    // Out-of-bounds horizontal at (1,1) on 2x2 must fail, rotated (1x2) at (1,0) on empty grid works
    expect(inv.canPlace('crew_torin', 'repair_kit', 1, 1, false)).toBe(false);
    inv.removeItem(placed!.uid);
    const rotated = inv.placeItem('crew_torin', 'repair_kit', 1, 0, true, 1);
    expect(rotated).not.toBeNull();
    expect(rotated?.rotated).toBe(true);
  });

  it('merges partial stacks cleanly up to maxStack', () => {
    const inv = new GridInventory(['torin'], 'backpack');
    const a = inv.placeItem('cargo', 'provisions', 0, 0, false, 3)!;
    const b = inv.placeItem('cargo', 'provisions', 1, 0, false, 2)!;
    const ok = inv.moveItem(b.uid, 'cargo', 0, 0);
    expect(ok).toBe(true);
    expect(a.qty).toBe(5);
    expect(inv.findItem(b.uid)).toBeUndefined();
  });

  it('tracks weight and flags Overencumbered when exceeding tier maxWeightKg', () => {
    const inv = new GridInventory(['torin'], 'backpack'); // max 25 kg
    inv.addItem('war_salvage', 4); // 4 * 3.0 = 12 kg
    inv.addItem('broken_relic', 3); // 3 * 4.5 = 13.5 kg -> 25.5 kg
    const summary = inv.getWeightSummary();
    expect(summary.totalWeightKg).toBe(25.5);
    expect(summary.maxWeightKg).toBe(22);
    expect(summary.isOverencumbered).toBe(true);
  });

  it('autoSorts cargo by size and weight and consolidates stacks', () => {
    const inv = new GridInventory(['torin'], 'cart');
    inv.placeItem('cargo', 'provisions', 5, 3, false, 2);
    inv.placeItem('cargo', 'provisions', 4, 3, false, 2);
    inv.placeItem('cargo', 'broken_relic', 2, 1, false, 1); // 2x2 heaviest
    inv.autoSort('cargo');
    expect(inv.items.length).toBe(2);
    const relic = inv.items.find((i) => i.itemId === 'broken_relic')!;
    const prov = inv.items.find((i) => i.itemId === 'provisions')!;
    expect(relic.x).toBe(0);
    expect(relic.y).toBe(0);
    expect(prov.qty).toBe(4);
  });

  it('quick-transfers between crew pouches and cargo and moves displaced items to Overflow on downgrade', () => {
    const inv = new GridInventory(['torin', 'rowan'], 'cart');
    const big = inv.placeItem('cargo', 'broken_relic', 4, 2, false, 1)!;
    const stackable = inv.placeItem('cargo', 'field_bandage', 0, 0, false, 2)!;
    expect(inv.quickTransfer(stackable.uid)).toBe(true);
    expect(inv.findItem(stackable.uid)?.containerId).toBe('crew_torin');

    const res = inv.setTransportTier('backpack');
    expect(res.movedToOverflow).toBe(1);
    expect(inv.overflow.some((o) => o.uid === big.uid)).toBe(true);
  });

  it('applies consumable effects and removes empty stack', () => {
    const inv = new GridInventory(['torin'], 'backpack');
    const kit = inv.placeItem('crew_torin', 'blight_antidote', 0, 0, false, 1)!;
    const crewMember = {
      name: 'Torin Vance',
      hp: 40,
      maxHp: 60,
      stamina: 50,
      maxStamina: 100,
      sustenance: 50,
      maxSustenance: 100,
      blighted: true,
    };
    const out = inv.useConsumable(kit.uid, crewMember);
    expect(out.used).toBe(true);
    expect(crewMember.blighted).toBe(false);
    expect(crewMember.hp).toBe(48);
    expect(inv.findItem(kit.uid)).toBeUndefined();
  });

  it('spoils uninsulated adjacent perishable items near 2x2 Blight Core and spares Lead Partition', () => {
    const inv = new GridInventory(['torin'], 'cart');
    inv.placeItem('cargo', 'blight_core', 0, 0, false, 1); // covers (0..1, 0..1)
    const adjFood = inv.placeItem('cargo', 'provisions', 2, 0, false, 2)!; // orthogonally adjacent
    const safeHerbs = inv.placeItem('cargo', 'wild_herbs', 4, 0, false, 1)!; // distant
    const res1 = inv.applyBlightContagion();
    expect(res1.spoiledStacks).toBe(1);
    expect(adjFood.itemId).toBe('spoiled_ration');
    expect(safeHerbs.itemId).toBe('wild_herbs');

    // Now place sealed inside leadPartitionRect (2x2 at 3,2) next to unpartitioned rations at (5,2)
    inv.items = [];
    inv.leadPartitionRect = { x: 3, y: 2, w: 2, h: 2 };
    inv.placeItem('cargo', 'blight_core', 3, 2, false, 1);
    const outsideFood = inv.placeItem('cargo', 'provisions', 5, 2, false, 2)!;
    const res2 = inv.applyBlightContagion();
    expect(res2.spoiledStacks).toBe(0);
    expect(outsideFood.itemId).toBe('provisions');
  });

  it('verifies every item icon and specialist portrait resolves to a valid PNG file in public/', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const def of Object.values(ITEM_CATALOG)) {
      const rel = def.iconPath.replace(/^\.\//, '');
      const fullPath = path.join(publicDir, rel);
      expect(fs.existsSync(fullPath), `Missing icon ${fullPath}`).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf[0]).toBe(0x89);
      expect(buf[1]).toBe(0x50);
      expect(buf[2]).toBe(0x4e);
      expect(buf[3]).toBe(0x47);
    }
    for (const sp of Object.values(SPECIALISTS)) {
      const rel = sp.portraitPath.replace(/^\.\//, '');
      const fullPath = path.join(publicDir, rel);
      expect(fs.existsSync(fullPath), `Missing portrait ${fullPath}`).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf[0]).toBe(0x89);
      expect(buf[1]).toBe(0x50);
      expect(buf[2]).toBe(0x4e);
      expect(buf[3]).toBe(0x47);
    }
  });
});
