import type { TransportTier } from '../data/terrain.ts';
import { getItemDef, type ItemDef } from '../data/items.ts';

export type GridContainerId = 'cargo' | `crew_${string}`;

export interface CargoSpec {
  cols: number;
  rows: number;
  maxWeightKg: number;
}

export const CARGO_SPECS: Record<TransportTier, CargoSpec> = {
  backpack: { cols: 4, rows: 2, maxWeightKg: 22 },
  mule: { cols: 5, rows: 3, maxWeightKg: 48 },
  cart: { cols: 6, rows: 4, maxWeightKg: 95 },
};

export const CREW_POUCH_COLS = 2;
export const CREW_POUCH_ROWS = 2;

export interface LeadPartitionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedItem {
  uid: string;
  itemId: string;
  containerId: GridContainerId;
  x: number;
  y: number;
  rotated: boolean;
  qty: number;
}

export interface OverflowItem {
  uid: string;
  itemId: string;
  qty: number;
}

export interface WeightSummary {
  totalWeightKg: number;
  maxWeightKg: number;
  isOverencumbered: boolean;
}

export interface SerializedGridInventory {
  transportTier: TransportTier;
  crewIds: string[];
  leadPartitionRect: LeadPartitionRect | null;
  items: PlacedItem[];
  overflow: OverflowItem[];
  nextUidSeq: number;
}

export interface CrewConsumableTarget {
  name: string;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  sustenance: number;
  maxSustenance: number;
  blighted: boolean;
}

export function getEffectiveSize(def: ItemDef, rotated: boolean): { w: number; h: number } {
  if (!def.rotatable || !rotated) {
    return { w: def.w, h: def.h };
  }
  return { w: def.h, h: def.w };
}

export class GridInventory {
  public transportTier: TransportTier = 'backpack';
  public crewIds: string[] = [];
  public leadPartitionRect: LeadPartitionRect | null = null;
  public items: PlacedItem[] = [];
  public overflow: OverflowItem[] = [];
  private nextUidSeq = 1;

  constructor(crewIds: readonly string[], transportTier: TransportTier = 'backpack') {
    this.crewIds = [...crewIds];
    this.transportTier = transportTier;
  }

  private allocUid(): string {
    return `it_${this.nextUidSeq++}`;
  }

  public syncCrewContainers(crewIds: readonly string[]): void {
    this.crewIds = [...crewIds];
  }

  public getContainerDimensions(containerId: GridContainerId): { cols: number; rows: number } {
    if (containerId === 'cargo') {
      const spec = CARGO_SPECS[this.transportTier];
      return { cols: spec.cols, rows: spec.rows };
    }
    return { cols: CREW_POUCH_COLS, rows: CREW_POUCH_ROWS };
  }

  public getItemsInContainer(containerId: GridContainerId): PlacedItem[] {
    return this.items.filter((it) => it.containerId === containerId);
  }

  public findItem(uid: string): PlacedItem | undefined {
    return this.items.find((it) => it.uid === uid);
  }

  public canPlace(
    containerId: GridContainerId,
    itemId: string,
    x: number,
    y: number,
    rotated = false,
    ignoreUid?: string
  ): boolean {
    const def = getItemDef(itemId);
    if (!def) return false;
    if (containerId !== 'cargo') {
      const crewId = containerId.slice('crew_'.length);
      if (!this.crewIds.includes(crewId)) return false;
    }

    const { cols, rows } = this.getContainerDimensions(containerId);
    const { w, h } = getEffectiveSize(def, rotated);

    if (x < 0 || y < 0 || x + w > cols || y + h > rows) {
      return false;
    }

    for (const existing of this.items) {
      if (existing.containerId !== containerId || existing.uid === ignoreUid) continue;
      const exDef = getItemDef(existing.itemId);
      if (!exDef) continue;
      const exSize = getEffectiveSize(exDef, existing.rotated);
      const overlaps =
        x < existing.x + exSize.w &&
        x + w > existing.x &&
        y < existing.y + exSize.h &&
        y + h > existing.y;
      if (overlaps) return false;
    }
    return true;
  }

  public placeItem(
    containerId: GridContainerId,
    itemId: string,
    x: number,
    y: number,
    rotated = false,
    qty = 1
  ): PlacedItem | null {
    const def = getItemDef(itemId);
    if (!def || qty <= 0) return null;
    const effectiveRot = def.rotatable ? rotated : false;
    if (!this.canPlace(containerId, itemId, x, y, effectiveRot)) return null;

    const placed: PlacedItem = {
      uid: this.allocUid(),
      itemId,
      containerId,
      x,
      y,
      rotated: effectiveRot,
      qty: Math.min(def.maxStack, qty),
    };
    this.items.push(placed);
    return placed;
  }

  public removeItem(uid: string): PlacedItem | OverflowItem | null {
    const idx = this.items.findIndex((it) => it.uid === uid);
    if (idx >= 0) {
      return this.items.splice(idx, 1)[0];
    }
    const oIdx = this.overflow.findIndex((it) => it.uid === uid);
    if (oIdx >= 0) {
      return this.overflow.splice(oIdx, 1)[0];
    }
    return null;
  }

  public moveItem(
    uid: string,
    targetContainer: GridContainerId,
    targetX: number,
    targetY: number,
    rotated?: boolean
  ): boolean {
    const fromOverflowIdx = this.overflow.findIndex((o) => o.uid === uid);
    const moving = fromOverflowIdx >= 0 ? this.overflow[fromOverflowIdx] : this.findItem(uid);
    if (!moving) return false;

    const def = getItemDef(moving.itemId);
    if (!def) return false;
    const nextRot: boolean = def.rotatable
      ? Boolean(rotated !== undefined ? rotated : 'rotated' in moving ? moving.rotated : false)
      : false;

    // Check if target cell is occupied by a mergeable partial stack of same itemId
    const occupier = this.getItemAtCell(targetContainer, targetX, targetY, uid);
    if (occupier && occupier.itemId === moving.itemId && occupier.qty < def.maxStack) {
      const space = def.maxStack - occupier.qty;
      const moveAmt = Math.min(space, moving.qty);
      occupier.qty += moveAmt;
      moving.qty -= moveAmt;
      if (moving.qty <= 0) {
        this.removeItem(uid);
      }
      return true;
    }

    if (!this.canPlace(targetContainer, moving.itemId, targetX, targetY, nextRot, uid)) {
      return false;
    }

    if (fromOverflowIdx >= 0) {
      this.overflow.splice(fromOverflowIdx, 1);
      this.items.push({
        uid: moving.uid,
        itemId: moving.itemId,
        containerId: targetContainer,
        x: targetX,
        y: targetY,
        rotated: nextRot,
        qty: moving.qty,
      });
    } else {
      const placed = moving as PlacedItem;
      placed.containerId = targetContainer;
      placed.x = targetX;
      placed.y = targetY;
      placed.rotated = nextRot;
    }
    return true;
  }

  public getItemAtCell(
    containerId: GridContainerId,
    cellX: number,
    cellY: number,
    ignoreUid?: string
  ): PlacedItem | undefined {
    for (const it of this.items) {
      if (it.containerId !== containerId || it.uid === ignoreUid) continue;
      const def = getItemDef(it.itemId);
      if (!def) continue;
      const { w, h } = getEffectiveSize(def, it.rotated);
      if (cellX >= it.x && cellX < it.x + w && cellY >= it.y && cellY < it.y + h) {
        return it;
      }
    }
    return undefined;
  }

  private findFirstFit(containerId: GridContainerId, itemId: string): { x: number; y: number; rotated: boolean } | null {
    const def = getItemDef(itemId);
    if (!def) return null;
    const { cols, rows } = this.getContainerDimensions(containerId);
    const rotations = def.rotatable ? [false, true] : [false];

    for (const rot of rotations) {
      const { w, h } = getEffectiveSize(def, rot);
      for (let y = 0; y <= rows - h; y++) {
        for (let x = 0; x <= cols - w; x++) {
          if (this.canPlace(containerId, itemId, x, y, rot)) {
            return { x, y, rotated: rot };
          }
        }
      }
    }
    return null;
  }

  /**
   * Final Boss extraction priority:
   * 1) Place 2x2 Blight Core inside Lead-Lined Containment Bay (relocating occupying Cargo items first if installed)
   * 2) Place into any open 2x2 Cargo space
   * 3) Safe Overflow
   */
  public addBlightCoreWithPriority(leadLinedInstalled: boolean): {
    container: 'lead_bay' | 'cargo' | 'overflow';
    displacedCount: number;
  } {
    const def = getItemDef('blight_core');
    if (!def) {
      return { container: 'overflow', displacedCount: 0 };
    }

    if (leadLinedInstalled) {
      if (!this.leadPartitionRect) {
        this.leadPartitionRect = { x: 0, y: 0, w: 2, h: 2 };
      }
      const lp = this.leadPartitionRect;
      const spec = CARGO_SPECS[this.transportTier];
      if (lp.x + 2 <= spec.cols && lp.y + 2 <= spec.rows) {
        const overlapping = this.items.filter((it) => {
          if (it.containerId !== 'cargo') return false;
          const exDef = getItemDef(it.itemId);
          if (!exDef) return false;
          const exSize = getEffectiveSize(exDef, it.rotated);
          return (
            lp.x < it.x + exSize.w &&
            lp.x + 2 > it.x &&
            lp.y < it.y + exSize.h &&
            lp.y + 2 > it.y
          );
        });
        for (const ov of overlapping) {
          this.removeItem(ov.uid);
        }
        this.placeItem('cargo', 'blight_core', lp.x, lp.y, false, 1);
        for (const rel of overlapping) {
          this.addItem(rel.itemId, rel.qty);
        }
        return { container: 'lead_bay', displacedCount: overlapping.length };
      }
    }

    const cargoFit = this.findFirstFit('cargo', 'blight_core');
    if (cargoFit) {
      this.placeItem('cargo', 'blight_core', cargoFit.x, cargoFit.y, false, 1);
      return { container: 'cargo', displacedCount: 0 };
    }

    this.overflow.push({ uid: this.allocUid(), itemId: 'blight_core', qty: 1 });
    return { container: 'overflow', displacedCount: 0 };
  }

  public addItem(
    itemId: string,
    qty = 1,
    preferredContainer?: GridContainerId
  ): { added: number; overflowed: number } {
    const def = getItemDef(itemId);
    if (!def || qty <= 0) return { added: 0, overflowed: 0 };

    let rem = qty;

    // 1. Stack onto existing stacks (preferred container first, then others)
    const sortedStacks = [...this.items].sort((a, b) => {
      if (a.containerId === preferredContainer && b.containerId !== preferredContainer) return -1;
      if (b.containerId === preferredContainer && a.containerId !== preferredContainer) return 1;
      return 0;
    });
    for (const it of sortedStacks) {
      if (rem <= 0) break;
      if (it.itemId !== itemId || it.qty >= def.maxStack) continue;
      const give = Math.min(rem, def.maxStack - it.qty);
      it.qty += give;
      rem -= give;
    }

    // 2. Place remaining into free slots
    const order: GridContainerId[] = [];
    if (preferredContainer) order.push(preferredContainer);
    if (!order.includes('cargo')) order.push('cargo');
    for (const cid of this.crewIds) {
      const id: GridContainerId = `crew_${cid}`;
      if (!order.includes(id)) order.push(id);
    }

    while (rem > 0) {
      const chunk = Math.min(rem, def.maxStack);
      let placed = false;
      for (const targetId of order) {
        const fit = this.findFirstFit(targetId, itemId);
        if (fit) {
          this.placeItem(targetId, itemId, fit.x, fit.y, fit.rotated, chunk);
          rem -= chunk;
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }

    // 3. Put unplaced remainder in overflow (never lost)
    let overflowed = 0;
    while (rem > 0) {
      const existingOv = this.overflow.find((o) => o.itemId === itemId && o.qty < def.maxStack);
      if (existingOv) {
        const give = Math.min(rem, def.maxStack - existingOv.qty);
        existingOv.qty += give;
        rem -= give;
        overflowed += give;
      } else {
        const chunk = Math.min(rem, def.maxStack);
        this.overflow.push({ uid: this.allocUid(), itemId, qty: chunk });
        rem -= chunk;
        overflowed += chunk;
      }
    }

    return { added: qty - overflowed, overflowed };
  }

  /**
   * Attempts to add `qty` strictly into active grids (`cargo` + `crew_*`), NEVER into `overflow`.
   * If any unit would overflow, mutates nothing and returns `false`.
   */
  public tryAddItemStrict(
    itemId: string,
    qty = 1,
    preferredContainer?: GridContainerId
  ): boolean {
    const def = getItemDef(itemId);
    if (!def || qty <= 0) return false;

    const snapshot = this.serialize();
    const sim = new GridInventory(this.crewIds, this.transportTier);
    sim.deserialize(snapshot);
    const res = sim.addItem(itemId, qty, preferredContainer);
    if (res.overflowed > 0) {
      return false;
    }

    this.addItem(itemId, qty, preferredContainer);
    return true;
  }

  public setTransportTier(nextTier: TransportTier): { movedToOverflow: number } {
    this.transportTier = nextTier;
    const spec = CARGO_SPECS[nextTier];

    const displaced: PlacedItem[] = [];
    for (const it of this.items) {
      if (it.containerId !== 'cargo') continue;
      const def = getItemDef(it.itemId);
      if (!def) continue;
      const { w, h } = getEffectiveSize(def, it.rotated);
      if (it.x + w > spec.cols || it.y + h > spec.rows) {
        displaced.push(it);
      }
    }

    for (const it of displaced) {
      this.removeItem(it.uid);
      this.overflow.push({ uid: it.uid, itemId: it.itemId, qty: it.qty });
    }
    return { movedToOverflow: displaced.length };
  }

  public getWeightSummary(): WeightSummary {
    let total = 0;
    for (const it of this.items) {
      const def = getItemDef(it.itemId);
      if (def) total += def.weightKg * it.qty;
    }
    for (const ov of this.overflow) {
      const def = getItemDef(ov.itemId);
      if (def) total += def.weightKg * ov.qty;
    }
    total = Math.round(total * 10) / 10;
    const maxWeightKg = CARGO_SPECS[this.transportTier].maxWeightKg;
    return {
      totalWeightKg: total,
      maxWeightKg,
      isOverencumbered: total > maxWeightKg,
    };
  }

  public autoSort(containerId: GridContainerId): void {
    const raw = this.items.filter((it) => it.containerId === containerId);
    if (raw.length === 0) return;

    this.items = this.items.filter((it) => it.containerId !== containerId);

    // Consolidate stacks per itemId
    const totals = new Map<string, number>();
    for (const it of raw) {
      totals.set(it.itemId, (totals.get(it.itemId) ?? 0) + it.qty);
    }

    const stacks: Array<{ itemId: string; qty: number; area: number; weight: number }> = [];
    for (const [itemId, totalQty] of totals) {
      const def = getItemDef(itemId);
      if (!def) continue;
      let rem = totalQty;
      while (rem > 0) {
        const q = Math.min(rem, def.maxStack);
        stacks.push({ itemId, qty: q, area: def.w * def.h, weight: def.weightKg });
        rem -= q;
      }
    }

    stacks.sort((a, b) => b.area - a.area || b.weight - a.weight || a.itemId.localeCompare(b.itemId));

    for (const st of stacks) {
      const fit = this.findFirstFit(containerId, st.itemId);
      if (fit) {
        this.placeItem(containerId, st.itemId, fit.x, fit.y, fit.rotated, st.qty);
      } else {
        this.overflow.push({ uid: this.allocUid(), itemId: st.itemId, qty: st.qty });
      }
    }
  }

  public quickTransfer(uid: string): boolean {
    const ovIdx = this.overflow.findIndex((o) => o.uid === uid);
    if (ovIdx >= 0) {
      const ov = this.overflow[ovIdx];
      const fitCargo = this.findFirstFit('cargo', ov.itemId);
      if (fitCargo) return this.moveItem(uid, 'cargo', fitCargo.x, fitCargo.y, fitCargo.rotated);
      for (const cid of this.crewIds) {
        const target: GridContainerId = `crew_${cid}`;
        const fitCrew = this.findFirstFit(target, ov.itemId);
        if (fitCrew) return this.moveItem(uid, target, fitCrew.x, fitCrew.y, fitCrew.rotated);
      }
      return false;
    }

    const item = this.findItem(uid);
    if (!item) return false;
    const def = getItemDef(item.itemId);
    if (!def) return false;

    const candidates: GridContainerId[] =
      item.containerId === 'cargo'
        ? this.crewIds.map((c) => `crew_${c}` as GridContainerId)
        : ['cargo'];

    // Try stacking first in candidates
    for (const cid of candidates) {
      for (const existing of this.items) {
        if (existing.containerId === cid && existing.itemId === item.itemId && existing.qty < def.maxStack) {
          return this.moveItem(uid, cid, existing.x, existing.y, existing.rotated);
        }
      }
    }

    // Try empty slot
    for (const cid of candidates) {
      const fit = this.findFirstFit(cid, item.itemId);
      if (fit) {
        return this.moveItem(uid, cid, fit.x, fit.y, fit.rotated);
      }
    }
    return false;
  }

  public useConsumable(uid: string, target: CrewConsumableTarget): { used: boolean; summary: string } {
    const placed = this.findItem(uid);
    const ov = placed ? undefined : this.overflow.find((o) => o.uid === uid);
    const entry = placed ?? ov;
    if (!entry) return { used: false, summary: 'Item not found' };

    const def = getItemDef(entry.itemId);
    if (!def?.useEffect) return { used: false, summary: `${def?.name ?? 'Item'} cannot be consumed` };

    const eff = def.useEffect;
    const parts: string[] = [];
    if (eff.hp) {
      target.hp = Math.min(target.maxHp, target.hp + eff.hp);
      parts.push(`+${eff.hp} HP`);
    }
    if (eff.stamina) {
      target.stamina = Math.min(target.maxStamina, target.stamina + eff.stamina);
      parts.push(`+${eff.stamina} Stam`);
    }
    if (eff.sustenance) {
      target.sustenance = Math.min(target.maxSustenance, target.sustenance + eff.sustenance);
      parts.push(`+${eff.sustenance} Sust`);
    }
    if (eff.cureBlight && target.blighted) {
      target.blighted = false;
      parts.push('Cured Blighted');
    }
    if (eff.refreshed) {
      parts.push('Refreshed');
    }

    entry.qty -= 1;
    if (entry.qty <= 0) {
      this.removeItem(uid);
    }

    return { used: true, summary: `${target.name} used ${def.name} (${parts.join(', ')})` };
  }

  private isInsideLeadPartition(item: PlacedItem): boolean {
    if (item.containerId !== 'cargo' || !this.leadPartitionRect) return false;
    const def = getItemDef(item.itemId);
    if (!def) return false;
    const { w, h } = getEffectiveSize(def, item.rotated);
    const lp = this.leadPartitionRect;
    return item.x >= lp.x && item.y >= lp.y && item.x + w <= lp.x + lp.w && item.y + h <= lp.y + lp.h;
  }

  /**
   * Unsealed 2x2 contagious items (Blight Core) spoil orthogonally adjacent perishable food/herbs.
   */
  public applyBlightContagion(): { spoiledStacks: number } {
    let spoiledStacks = 0;
    const contagiousItems = this.items.filter((it) => {
      const def = getItemDef(it.itemId);
      return Boolean(def?.contagious) && !this.isInsideLeadPartition(it);
    });

    for (const src of contagiousItems) {
      const srcDef = getItemDef(src.itemId)!;
      const srcSize = getEffectiveSize(srcDef, src.rotated);

      for (const cand of this.items) {
        if (cand.uid === src.uid || cand.containerId !== src.containerId) continue;
        if (this.isInsideLeadPartition(cand)) continue;
        const cDef = getItemDef(cand.itemId);
        if (!cDef?.perishable) continue;
        const cSize = getEffectiveSize(cDef, cand.rotated);

        let adjacent = false;
        for (let sy = src.y; sy < src.y + srcSize.h && !adjacent; sy++) {
          for (let sx = src.x; sx < src.x + srcSize.w && !adjacent; sx++) {
            for (let cy = cand.y; cy < cand.y + cSize.h && !adjacent; cy++) {
              for (let cx = cand.x; cx < cand.x + cSize.w && !adjacent; cx++) {
                if (Math.abs(sx - cx) + Math.abs(sy - cy) === 1) {
                  adjacent = true;
                }
              }
            }
          }
        }

        if (adjacent) {
          cand.itemId = 'spoiled_ration';
          spoiledStacks++;
        }
      }
    }

    return { spoiledStacks };
  }

  public getItemCount(itemId: string): number {
    let sum = 0;
    for (const it of this.items) {
      if (it.itemId === itemId) sum += it.qty;
    }
    for (const ov of this.overflow) {
      if (ov.itemId === itemId) sum += ov.qty;
    }
    return sum;
  }

  public countItem(itemId: string): number {
    return this.getItemCount(itemId);
  }

  public getProvisionCount(): number {
    return this.countItem('provisions');
  }

  public consumeOneItem(itemId: string): boolean {
    const candidates = this.items
      .filter((it) => it.itemId === itemId && it.qty > 0)
      .sort((a, b) => a.qty - b.qty);
    if (candidates.length > 0) {
      const target = candidates[0];
      target.qty -= 1;
      if (target.qty <= 0) {
        this.removeItem(target.uid);
      }
      return true;
    }
    const ovIdx = this.overflow.findIndex((o) => o.itemId === itemId && o.qty > 0);
    if (ovIdx >= 0) {
      this.overflow[ovIdx].qty -= 1;
      if (this.overflow[ovIdx].qty <= 0) {
        this.overflow.splice(ovIdx, 1);
      }
      return true;
    }
    return false;
  }

  public removeAllByItemId(itemId: string): number {
    let removed = 0;
    this.items = this.items.filter((it) => {
      if (it.itemId === itemId) {
        removed += it.qty;
        return false;
      }
      return true;
    });
    this.overflow = this.overflow.filter((ov) => {
      if (ov.itemId === itemId) {
        removed += ov.qty;
        return false;
      }
      return true;
    });
    return removed;
  }

  public populateStarterLoadout(): void {
    this.items = [];
    this.overflow = [];
    this.nextUidSeq = 1;
    // Shared 4x2 Backpack holds rations & field tools with 3 cells free; personal 2x2 pouches carry quick consumables
    this.placeItem('cargo', 'provisions', 0, 0, false, 4);
    this.placeItem('cargo', 'torch', 1, 0, false, 2);
    this.placeItem('cargo', 'repair_kit', 2, 0, false, 1);

    if (this.crewIds[0]) this.placeItem(`crew_${this.crewIds[0]}`, 'waterskin', 0, 0, false, 2);
    if (this.crewIds[1]) this.placeItem(`crew_${this.crewIds[1]}`, 'field_bandage', 0, 0, false, 2);
    if (this.crewIds[2]) this.placeItem(`crew_${this.crewIds[2]}`, 'blight_antidote', 0, 0, false, 1);
  }

  public serialize(): SerializedGridInventory {
    return {
      transportTier: this.transportTier,
      crewIds: [...this.crewIds],
      leadPartitionRect: this.leadPartitionRect ? { ...this.leadPartitionRect } : null,
      items: this.items.map((it) => ({ ...it })),
      overflow: this.overflow.map((ov) => ({ ...ov })),
      nextUidSeq: this.nextUidSeq,
    };
  }

  public deserialize(raw: SerializedGridInventory): void {
    this.transportTier = raw.transportTier ?? 'backpack';
    this.crewIds = Array.isArray(raw.crewIds) ? [...raw.crewIds] : [...this.crewIds];
    this.leadPartitionRect = raw.leadPartitionRect ? { ...raw.leadPartitionRect } : null;
    this.items = Array.isArray(raw.items) ? raw.items.map((it) => ({ ...it })) : [];
    this.overflow = Array.isArray(raw.overflow) ? raw.overflow.map((ov) => ({ ...ov })) : [];
    this.nextUidSeq = typeof raw.nextUidSeq === 'number' && raw.nextUidSeq > 0 ? raw.nextUidSeq : this.items.length + 10;
  }
}
