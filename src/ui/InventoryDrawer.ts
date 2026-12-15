import { EventBus } from '../core/EventBus.ts';
import {
  getEffectiveSize,
  type GridContainerId,
  type OverflowItem,
  type PlacedItem,
} from '../core/GridInventory.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { getItemDef, type ItemDef } from '../data/items.ts';
import { cleanAssetKey, preloadAllUiAssets, resolveCachedAssetSrc } from './assetCache.ts';

const CELL_PX = 36;

export class InventoryDrawer {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly drawerEl: HTMLElement;

  private isOpen = false;
  private inCombat = false;
  private dirty = false;

  private heldUid: string | null = null;
  private heldRotated = false;
  private hoverContainer: GridContainerId | null = null;
  private hoverX = -1;
  private hoverY = -1;
  private inspectedItemId: string | null = null;
  private lastRenderSignature = '';

  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;

    this.drawerEl = document.createElement('aside');
    this.drawerEl.id = 'inventory-drawer';
    this.drawerEl.className = 'inventory-drawer bb-modal hidden';
    this.drawerEl.setAttribute('aria-label', 'Grid Inventory');
    this.root.appendChild(this.drawerEl);

    preloadAllUiAssets(this.drawerEl);
    this.bindEvents();
    this.render();
  }

  private resolveCachedAssetSrc(relPath: string): string {
    return resolveCachedAssetSrc(relPath);
  }

  private computeRenderSignature(): string {
    const inv = this.state.inventory;
    const summary = inv.getWeightSummary();
    const partySig = this.state.party.map((m) => `${m.id}:${m.name}:${m.portraitPath}`).join('|');
    const itemsSig = inv.items
      .map((i) => `${i.uid}@${i.containerId}:${i.x},${i.y},${i.rotated ? 1 : 0}:${i.itemId}:${i.qty}`)
      .join('|');
    const overflowSig = inv.overflow.map((o) => `${o.uid}:${o.itemId}:${o.qty}`).join('|');
    return [
      inv.transportTier,
      inv.leadPartitionRect ? 'lp1' : 'lp0',
      summary.totalWeightKg.toFixed(2),
      summary.maxWeightKg,
      this.heldUid ?? '',
      this.heldRotated ? '1' : '0',
      this.inspectedItemId ?? '',
      partySig,
      itemsSig,
      overflowSig,
    ].join('#');
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public toggle(force?: boolean): void {
    const next = force !== undefined ? force : !this.isOpen;
    if (this.inCombat && next) return;
    if (next === this.isOpen) return;
    this.isOpen = next;
    this.state.isInventoryOpen = next;
    this.drawerEl.classList.toggle('hidden', !next);

    if (!next) {
      this.clearSelection();
      if (this.dirty) {
        this.dirty = false;
        EventBus.emit('save:request', 'Inventory Adjusted');
      }
    } else {
      EventBus.emit('bark:clear', undefined);
      EventBus.emit('camp:close', undefined);
      EventBus.emit('village:close', undefined);
      EventBus.emit('map:close', undefined);
      EventBus.emit('recruit:close', undefined);
      this.render();
    }
  }

  private clearSelection(): void {
    this.heldUid = null;
    this.heldRotated = false;
    this.hoverContainer = null;
    this.hoverX = -1;
    this.hoverY = -1;
  }

  private markMutated(syncImmediately = true): void {
    this.dirty = true;
    if (syncImmediately) {
      this.state.syncInventoryChanges();
    }
    this.render();
  }

  private findHeldEntry(): PlacedItem | OverflowItem | undefined {
    if (!this.heldUid) return undefined;
    return (
      this.state.inventory.findItem(this.heldUid) ??
      this.state.inventory.overflow.find((o) => o.uid === this.heldUid)
    );
  }

  private rotateActiveOrHovered(): void {
    const uid = this.heldUid;
    if (!uid) return;
    const entry = this.findHeldEntry();
    if (!entry) return;
    const def = getItemDef(entry.itemId);
    if (!def?.rotatable) {
      EventBus.emit('toast:show', { text: `${def?.name ?? 'Item'} does not rotate.`, tone: 'info' });
      return;
    }

    this.heldRotated = !this.heldRotated;
    // If clicking rotate while item isn't actively dragged over a new container, try in-place rotation
    if ('containerId' in entry && (!this.hoverContainer || this.hoverContainer === entry.containerId)) {
      const ok = this.state.inventory.moveItem(entry.uid, entry.containerId, entry.x, entry.y, this.heldRotated);
      if (ok) {
        this.markMutated();
        return;
      }
    }
    this.render();
  }

  private pickBestCrewTarget(def: ItemDef, preferredCrewId?: string) {
    if (preferredCrewId) {
      const exact = this.state.party.find((m) => m.id === preferredCrewId);
      if (exact) return exact;
    }
    const party = [...this.state.party];
    const eff = def.useEffect;
    if (eff?.cureBlight) {
      const blighted = party.find((m) => m.blighted);
      if (blighted) return blighted;
    }
    if (eff?.hp) {
      party.sort(
        (a, b) => a.hp / this.state.getEffectiveCrewMaxHp(a) - b.hp / this.state.getEffectiveCrewMaxHp(b)
      );
      return party[0];
    }
    if (eff?.sustenance) {
      party.sort((a, b) => a.sustenance - b.sustenance);
      return party[0];
    }
    if (eff?.stamina) {
      party.sort((a, b) => a.stamina - b.stamina);
      return party[0];
    }
    return party[0];
  }

  private consumeItem(uid: string, preferredCrewId?: string): void {
    const placed = this.state.inventory.findItem(uid);
    const ov = placed ? undefined : this.state.inventory.overflow.find((o) => o.uid === uid);
    const entry = placed ?? ov;
    if (!entry) return;
    const def = getItemDef(entry.itemId);
    if (!def?.useEffect) {
      EventBus.emit('toast:show', { text: `${def?.name ?? 'Item'}: ${def?.description ?? ''}`, tone: 'info' });
      return;
    }

    const target = this.pickBestCrewTarget(def, preferredCrewId);
    if (!target) return;

    const res = this.state.inventory.useConsumable(uid, target);
    if (res.used) {
      if (def.useEffect.refreshed) {
        this.state.activateWaterskinBuff(140);
      }
      if (this.heldUid === uid && !this.findHeldEntry()) {
        this.clearSelection();
      }
      EventBus.emit('toast:show', { text: res.summary, tone: 'amber' });
      this.dirty = false;
      this.state.syncInventoryChanges();
      EventBus.emit('save:request', 'Used Consumable');
      this.render();
    }
  }

  private handleCellAction(containerId: GridContainerId, cx: number, cy: number, shiftKey: boolean): void {
    const occupier = this.state.inventory.getItemAtCell(containerId, cx, cy);

    if (shiftKey && occupier) {
      if (this.state.inventory.quickTransfer(occupier.uid)) {
        this.clearSelection();
        this.markMutated();
      } else {
        EventBus.emit('toast:show', { text: 'No space available in target grid.', tone: 'info' });
      }
      return;
    }

    if (this.heldUid) {
      if (occupier && occupier.uid === this.heldUid) {
        // Clicking the currently held item clears selection
        this.clearSelection();
        this.render();
        return;
      }
      const moved = this.state.inventory.moveItem(this.heldUid, containerId, cx, cy, this.heldRotated);
      if (moved) {
        this.clearSelection();
        this.markMutated();
        return;
      }
      if (occupier) {
        this.heldUid = occupier.uid;
        this.heldRotated = occupier.rotated;
        this.inspectedItemId = occupier.itemId;
        this.render();
        return;
      }
      EventBus.emit('toast:show', { text: 'Cannot place item there.', tone: 'info' });
      return;
    }

    if (occupier) {
      this.heldUid = occupier.uid;
      this.heldRotated = occupier.rotated;
      this.inspectedItemId = occupier.itemId;
      this.render();
    }
  }

  private bindEvents(): void {
    const stopAll = (e: Event) => {
      e.stopPropagation();
    };
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.drawerEl.addEventListener(ev, stopAll);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      const k = e.key.toLowerCase();
      if (k === 'r') {
        e.preventDefault();
        this.rotateActiveOrHovered();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onOutsidePointerDown = (e: PointerEvent) => {
      if (!this.isOpen) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (this.drawerEl.contains(target) || target.closest('#btn-inventory')) return;
      this.toggle(false);
    };
    document.addEventListener('pointerdown', onOutsidePointerDown);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => document.removeEventListener('pointerdown', onOutsidePointerDown),
      EventBus.on('inventory:toggle', () => this.toggle()),
      EventBus.on('camp:open', () => {
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('recruit:open', () => {
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('party:recruited', () => {
        if (this.isOpen) this.render();
      }),
      EventBus.on('village:open', () => {
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('map:open', () => {
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('map:toggle', () => {
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        if (this.isOpen) this.toggle(false);
      }),
      EventBus.on('combat:ended', () => {
        this.inCombat = false;
      }),
      EventBus.on('inventory:changed', () => {
        if (this.isOpen) this.render();
      }),
      EventBus.on('state:changed', () => {
        if (this.isOpen) this.render();
      })
    );
  }

  public render(force = false): void {
    const sig = this.computeRenderSignature();
    if (!force && sig === this.lastRenderSignature && this.drawerEl.childElementCount > 0) {
      return;
    }
    this.lastRenderSignature = sig;
    const inv = this.state.inventory;
    const summary = inv.getWeightSummary();
    const cargoDim = inv.getContainerDimensions('cargo');
    const tierName =
      inv.transportTier === 'cart'
        ? 'Cart 6×4'
        : inv.transportTier === 'mule'
          ? 'Mule 5×3'
          : 'Backpack 4×2';

    const weightPct = Math.min(100, Math.round((summary.totalWeightKg / Math.max(1, summary.maxWeightKg)) * 100));
    const heldEntry = this.findHeldEntry();
    const heldDef = heldEntry ? getItemDef(heldEntry.itemId) : undefined;

    const crewHtml = this.state.party
      .map((m) => {
        const cid: GridContainerId = `crew_${m.id}`;
        const items = inv.items.filter((i) => i.containerId === cid);
        return `
          <div class="inv-pouch-card">
            <div class="inv-pouch-title">
              <div class="inv-pouch-crew">
                <img class="inv-crew-portrait" data-asset-key="${cleanAssetKey(m.portraitPath)}" src="${this.resolveCachedAssetSrc(m.portraitPath)}" alt="${m.name}" decoding="sync" />
                <span class="inv-crew-name">${m.name.split(' ')[0]}</span>
              </div>
              <span class="inv-pouch-dim">2×2</span>
            </div>
            ${this.renderGridHtml(cid, 2, 2, items)}
          </div>
        `;
      })
      .join('');

    const cargoItems = inv.items.filter((i) => i.containerId === 'cargo');
    const overflowHtml =
      inv.overflow.length > 0
        ? `
          <div class="inv-overflow">
            <div class="inv-section-lbl">Overflow (${inv.overflow.length}) · Click / Shift+Click to reclaim</div>
            <div class="inv-overflow-list">
              ${inv.overflow
                .map((ov) => {
                  const def = getItemDef(ov.itemId);
                  if (!def) return '';
                  const sel = this.heldUid === ov.uid ? ' selected' : '';
                  return `
                    <button type="button" class="inv-ov-chip${sel}" data-ov-uid="${ov.uid}" title="${def.name} (${def.w}×${def.h})">
                      <img data-asset-key="${cleanAssetKey(def.iconPath)}" src="${this.resolveCachedAssetSrc(def.iconPath)}" alt="${def.name}" decoding="sync" />
                      <span>${def.name}</span>
                      <strong>×${ov.qty}</strong>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const activeInspect = heldDef ?? (this.inspectedItemId ? getItemDef(this.inspectedItemId) : undefined);
    const tipHtml = activeInspect
      ? `<strong>${activeInspect.name}</strong> (${activeInspect.w}×${activeInspect.h}, ${activeInspect.weightKg}kg) — ${activeInspect.description}${activeInspect.contagious ? ' [CONTAGIOUS]' : ''}`
      : 'Click item to move · [R] Rotate · Shift+Click Quick Transfer · Right-Click Use Consumable';

    this.drawerEl.innerHTML = `
      <div class="inv-header">
        <div class="inv-title-wrap">
          <span class="inv-title">Field Pack &amp; Cargo</span>
          <span class="inv-tier-chip bb-badge">${tierName}</span>
        </div>
        <div class="inv-actions">
          <button type="button" class="inv-btn bb-btn" id="btn-inv-rotate" title="Rotate Selected [R]">Rotate [R]</button>
          <button type="button" class="inv-btn bb-btn" id="btn-inv-autosort" title="Auto-Sort Cargo">Auto-Sort</button>
          <button type="button" class="inv-close bb-btn" id="btn-inv-close" title="Close [I]">×</button>
        </div>
      </div>

      <div class="bb-divider"></div>

      <div class="inv-weight-row ${summary.isOverencumbered ? 'over' : ''}">
        <span class="inv-weight-text">Load: <strong>${summary.totalWeightKg.toFixed(1)}</strong> / ${summary.maxWeightKg} kg</span>
        <div class="inv-weight-bar"><div class="inv-weight-fill" style="width:${weightPct}%"></div></div>
        ${summary.isOverencumbered ? '<span class="inv-over-badge">Overencumbered</span>' : ''}
        ${
          this.state.carryingBlightCore
            ? this.state.leadLinedPartitionInstalled
              ? '<span class="inv-core-status contained">✓ CORE CONTAINED</span>'
              : '<span class="inv-core-status unshielded">⚠ UNSHIELDED CORE: +2%/hr Creep &amp; Crew Decay</span>'
            : ''
        }
      </div>

      <div class="inv-crew-row${this.state.party.length > 4 ? ' crew-grid-6' : ''}">${crewHtml}</div>

      <div class="inv-cargo-section">
        <div class="inv-section-lbl">Cargo Hold (${cargoDim.cols}×${cargoDim.rows})${heldDef ? ` · Placing: ${heldDef.name}` : ''}</div>
        ${this.renderGridHtml('cargo', cargoDim.cols, cargoDim.rows, cargoItems)}
      </div>

      ${overflowHtml}

      <div class="inv-tooltip-bar" id="inv-tooltip">${tipHtml}</div>
    `;

    this.wireRenderedDom();
  }

  private renderGridHtml(containerId: GridContainerId, cols: number, rows: number, items: PlacedItem[]): string {
    const heldEntry = this.findHeldEntry();
    const previewSize =
      heldEntry && this.hoverContainer === containerId && this.hoverX >= 0 && this.hoverY >= 0
        ? (() => {
            const d = getItemDef(heldEntry.itemId);
            if (!d) return null;
            const sz = getEffectiveSize(d, this.heldRotated);
            const ok = this.state.inventory.canPlace(
              containerId,
              heldEntry.itemId,
              this.hoverX,
              this.hoverY,
              this.heldRotated,
              heldEntry.uid
            );
            return { x: this.hoverX, y: this.hoverY, w: sz.w, h: sz.h, ok };
          })()
        : null;

    const lp = containerId === 'cargo' ? this.state.inventory.leadPartitionRect : null;

    const cells: string[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let cls = 'inv-cell';
        if (lp && x >= lp.x && x < lp.x + lp.w && y >= lp.y && y < lp.y + lp.h) {
          cls += ' lead-bay';
        }
        if (
          previewSize &&
          x >= previewSize.x &&
          x < previewSize.x + previewSize.w &&
          y >= previewSize.y &&
          y < previewSize.y + previewSize.h
        ) {
          cls += previewSize.ok ? ' preview-ok' : ' preview-bad';
        }
        const cellTitle = lp && x >= lp.x && x < lp.x + lp.w && y >= lp.y && y < lp.y + lp.h
          ? ' title="Lead-Lined Containment Bay — Neutralizes Blight Core radiation"'
          : '';
        cells.push(`<div class="${cls}" data-cid="${containerId}" data-cx="${x}" data-cy="${y}"${cellTitle}></div>`);
      }
    }

    const leadBayOverlay = lp
      ? `<div class="inv-lead-bay-frame" style="left:${lp.x * CELL_PX}px;top:${lp.y * CELL_PX}px;width:${lp.w * CELL_PX}px;height:${lp.h * CELL_PX}px;" title="Lead-Lined Containment Bay — Neutralizes Blight Core radiation"><span class="inv-lead-bay-tag">LEAD 2×2</span></div>`
      : '';

    const itemsHtml = items
      .map((it) => {
        const def = getItemDef(it.itemId);
        if (!def) return '';
        const { w, h } = getEffectiveSize(def, it.rotated);
        const left = it.x * CELL_PX;
        const top = it.y * CELL_PX;
        const width = w * CELL_PX - 2;
        const height = h * CELL_PX - 2;
        const sel = this.heldUid === it.uid ? ' selected' : '';
        const rot = it.rotated ? ' rotated' : '';
        const bad = def.contagious ? ' contagious' : '';
        return `
          <div class="inv-item${sel}${rot}${bad}"
               draggable="true"
               data-uid="${it.uid}"
               data-cid="${containerId}"
               data-cx="${it.x}"
               data-cy="${it.y}"
               data-item-id="${it.itemId}"
               style="left:${left + 1}px;top:${top + 1}px;width:${width}px;height:${height}px;">
            <img data-asset-key="${cleanAssetKey(def.iconPath)}" src="${this.resolveCachedAssetSrc(def.iconPath)}" alt="${def.name}" decoding="sync" draggable="false" />
            ${it.qty > 1 ? `<span class="inv-qty">${it.qty}</span>` : ''}
          </div>
        `;
      })
      .join('');

    return `
      <div class="inv-grid" data-grid="${containerId}" style="width:${cols * CELL_PX}px;height:${rows * CELL_PX}px;grid-template-columns:repeat(${cols},${CELL_PX}px);grid-template-rows:repeat(${rows},${CELL_PX}px);">
        ${cells.join('')}
        ${leadBayOverlay}
        ${itemsHtml}
      </div>
    `;
  }

  private wireRenderedDom(): void {
    this.drawerEl.querySelector('#btn-inv-close')?.addEventListener('click', () => this.toggle(false));
    this.drawerEl.querySelector('#btn-inv-rotate')?.addEventListener('click', () => this.rotateActiveOrHovered());
    this.drawerEl.querySelector('#btn-inv-autosort')?.addEventListener('click', () => {
      this.state.inventory.autoSort('cargo');
      this.clearSelection();
      this.markMutated();
      EventBus.emit('toast:show', { text: 'Cargo hold sorted by footprint & weight.', tone: 'info' });
    });

    this.drawerEl.querySelectorAll<HTMLElement>('.inv-cell').forEach((cell) => {
      const cid = cell.dataset.cid as GridContainerId;
      const cx = Number(cell.dataset.cx);
      const cy = Number(cell.dataset.cy);

      cell.addEventListener('click', (e) => {
        this.handleCellAction(cid, cx, cy, (e as MouseEvent).shiftKey);
      });
      cell.addEventListener('mouseenter', () => {
        if (!this.heldUid) return;
        this.hoverContainer = cid;
        this.hoverX = cx;
        this.hoverY = cy;
        this.paintHoverPreview();
      });
      cell.addEventListener('mouseleave', () => {
        if (!this.heldUid) return;
        this.paintHoverPreview(true);
      });
      cell.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (this.hoverContainer !== cid || this.hoverX !== cx || this.hoverY !== cy) {
          this.hoverContainer = cid;
          this.hoverX = cx;
          this.hoverY = cy;
          this.paintHoverPreview();
        }
      });
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        const uid = e.dataTransfer?.getData('text/plain') || this.heldUid;
        if (!uid) return;
        this.heldUid = uid;
        if (this.state.inventory.moveItem(uid, cid, cx, cy, this.heldRotated)) {
          this.clearSelection();
          this.markMutated();
        }
      });
    });

    this.drawerEl.querySelectorAll<HTMLElement>('.inv-item').forEach((el) => {
      const uid = el.dataset.uid!;
      const cid = el.dataset.cid as GridContainerId;
      const cx = Number(el.dataset.cx);
      const cy = Number(el.dataset.cy);
      const itemId = el.dataset.itemId!;
      const crewId = cid.startsWith('crew_') ? cid.slice(5) : undefined;

      el.addEventListener('mouseenter', () => {
        this.inspectedItemId = itemId;
        const tip = this.drawerEl.querySelector('#inv-tooltip');
        const def = getItemDef(itemId);
        if (tip && def) {
          tip.innerHTML = `<strong>${def.name}</strong> (${def.w}×${def.h}, ${def.weightKg}kg) — ${def.description}${def.contagious ? ' [CONTAGIOUS]' : ''}`;
        }
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handleCellAction(cid, cx, cy, (e as MouseEvent).shiftKey);
      });
      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.consumeItem(uid, crewId);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.consumeItem(uid, crewId);
      });
      el.addEventListener('dragstart', (e) => {
        const it = this.state.inventory.findItem(uid);
        this.heldUid = uid;
        this.heldRotated = it?.rotated ?? false;
        e.dataTransfer?.setData('text/plain', uid);
      });
    });

    this.drawerEl.querySelectorAll<HTMLButtonElement>('.inv-ov-chip').forEach((btn) => {
      const uid = btn.dataset.ovUid!;
      btn.addEventListener('click', (e) => {
        if (e.shiftKey) {
          if (this.state.inventory.quickTransfer(uid)) {
            this.clearSelection();
            this.markMutated();
          } else {
            EventBus.emit('toast:show', { text: 'No space in Cargo or Crew pouches.', tone: 'info' });
          }
          return;
        }
        const ov = this.state.inventory.overflow.find((o) => o.uid === uid);
        this.heldUid = uid;
        this.heldRotated = false;
        this.inspectedItemId = ov?.itemId ?? null;
        this.render();
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.consumeItem(uid);
      });
    });
  }

  private paintHoverPreview(clearOnly = false): void {
    this.drawerEl.querySelectorAll('.inv-cell').forEach((c) => {
      c.classList.remove('preview-ok', 'preview-bad');
    });
    if (clearOnly || !this.hoverContainer || this.hoverX < 0 || this.hoverY < 0) return;
    const heldEntry = this.findHeldEntry();
    if (!heldEntry) return;
    const def = getItemDef(heldEntry.itemId);
    if (!def) return;
    const sz = getEffectiveSize(def, this.heldRotated);
    const ok = this.state.inventory.canPlace(
      this.hoverContainer,
      heldEntry.itemId,
      this.hoverX,
      this.hoverY,
      this.heldRotated,
      heldEntry.uid
    );
    const grid = this.drawerEl.querySelector(`.inv-grid[data-grid="${this.hoverContainer}"]`);
    if (!grid) return;
    grid.querySelectorAll<HTMLElement>('.inv-cell').forEach((cell) => {
      const x = Number(cell.dataset.cx);
      const y = Number(cell.dataset.cy);
      if (x >= this.hoverX && x < this.hoverX + sz.w && y >= this.hoverY && y < this.hoverY + sz.h) {
        cell.classList.add(ok ? 'preview-ok' : 'preview-bad');
      }
    });
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.drawerEl.remove();
  }
}
