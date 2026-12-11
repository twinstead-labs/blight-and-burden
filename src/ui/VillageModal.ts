import { EventBus } from '../core/EventBus.ts';
import {
  buyShopItem,
  FACILITY_CONFIGS,
  garrisonRest,
  getLeadPartitionOffer,
  getShopItemPrice,
  installLeadLinedPartition,
  isShopItemUnlocked,
  LEAD_PARTITION_STANDARD_COST,
  SELL_PRICES,
  sellSalvageOrRelic,
  SHOP_CATALOG,
  upgradeFacility,
  type VillageFacilityId,
} from '../core/VillageEconomy.ts';
import { CARGO_SPECS } from '../core/GridInventory.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { ITEM_CATALOG } from '../data/items.ts';
import { cleanAssetKey, preloadAllUiAssets, resolveCachedAssetSrc } from './assetCache.ts';

const FACILITY_ORDER: readonly VillageFacilityId[] = ['blacksmith', 'apothecary', 'stables', 'wall'];

const SVG_WALL_SHIELD =
  '<svg class="vm-wall-shield" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2 4 5.5v6.2c0 5 3.4 9.1 8 10.6 4.6-1.5 8-5.6 8-10.6V5.5L12 2.2Z" fill="#e6c88a" stroke="#6c522c" stroke-width="1.4"/><path d="M12 5.4v13.2M7.2 9.5h9.6" stroke="#2c2214" stroke-width="1.6" stroke-linecap="round"/></svg>';

const silverUnit = '<span class="bb-unit-s">s</span>';

function facilityIconHtml(id: VillageFacilityId, fallbackIcon: string): string {
  return id === 'wall' ? SVG_WALL_SHIELD : `<span>${fallbackIcon}</span>`;
}

export class VillageModal {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly backdropEl: HTMLElement;
  private readonly modalEl: HTMLElement;

  private isOpen = false;
  private inCombat = false;
  private activeTab: VillageFacilityId = 'blacksmith';
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'village-modal-backdrop';
    this.backdropEl.className = 'pause-modal-backdrop hidden';
    this.backdropEl.setAttribute('role', 'presentation');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'village-modal';
    this.modalEl.className = 'village-modal bb-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-labelledby', 'village-modal-title');
    this.backdropEl.appendChild(this.modalEl);
    this.root.appendChild(this.backdropEl);

    preloadAllUiAssets(this.backdropEl);
    this.bindEvents();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public open(facility?: VillageFacilityId): void {
    if (this.inCombat) return;
    if (facility) {
      this.activeTab = facility;
    }
    EventBus.emit('camp:close', undefined);
    EventBus.emit('map:close', undefined);
    EventBus.emit('recruit:close', undefined);
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    // Keep Overworld ambience (amb_ashenford.mp3) running cleanly
    this.state.setModalOpen(true, false);
    this.render();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdropEl.classList.add('hidden');
    if (!this.state.isAudioSuspended) {
      this.state.setModalOpen(false, false);
    }
  }

  private bindEvents(): void {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.backdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }
    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        EventBus.emit('village:close', undefined);
      }
    });

    this.unsubs.push(
      EventBus.on('village:open', (fac) => this.open(fac)),
      EventBus.on('village:close', () => this.close()),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        if (this.isOpen) {
          this.isOpen = false;
          this.backdropEl.classList.add('hidden');
        }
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

  private itemImgHtml(itemId: string, cls = 'vm-item-ico'): string {
    const def = ITEM_CATALOG[itemId];
    if (!def) return '';
    const key = cleanAssetKey(def.iconPath);
    return `<img class="${cls}" data-asset-key="${key}" src="${resolveCachedAssetSrc(def.iconPath)}" alt="${def.name}" />`;
  }

  private renderFacilityPanel(facId: VillageFacilityId): string {
    const cfg = FACILITY_CONFIGS[facId];
    const lv = this.state.villageLevels[facId];
    const salvageCount = this.state.inventory.countItem('war_salvage');
    const dailyCreep = this.state.getDailyBlightCreepRate();

    const activeEffects: string[] = [];
    if (facId === 'blacksmith') {
      if (lv === 0) activeEffects.push('Forge lies in ruin. Rebuild Lv.1 for +2 ATK / +1 DEF and Pitch Torches.');
      if (lv >= 1) activeEffects.push(`Active: +${lv >= 2 ? 4 : 2} ATK / +${lv >= 2 ? 3 : 1} DEF to all crew · Pitch Torch unlocked`);
    } else if (facId === 'apothecary') {
      if (lv === 0) activeEffects.push('Dispensary ruined. Rebuild Lv.1 to unlock bandages/antidotes & Full Garrison Rest healing.');
      if (lv >= 1) activeEffects.push('Active: Garrison Rest restores 100% HP & cures Blighted · Medical Shop open');
      if (lv >= 2) activeEffects.push('Active: -20% Medical Shop prices · +10% Max HP to all crew');
    } else if (facId === 'stables') {
      const cargo = CARGO_SPECS[this.state.transport];
      activeEffects.push(
        `Current Pack: ${this.state.transport === 'cart' ? 'Expedition Cart' : this.state.transport === 'mule' ? 'Pack Mule' : 'Backpack'} (${cargo.cols}×${cargo.rows} Cargo · ${cargo.maxWeightKg} kg)`
      );
    } else {
      activeEffects.push(`Daily Blight Creep: +${dailyCreep}%/day · Current Creep: ${this.state.blightCreep}%`);
      if (lv >= 2) activeEffects.push('Active: +10m Zone 1 daytime Fog-of-War vision');
    }

    const nextSpec = lv < 2 ? cfg.tiers[lv] : null;
    const canAffordUpgrade =
      nextSpec !== null && this.state.silver >= nextSpec.silver && salvageCount >= nextSpec.salvage;
    const upgradeHtml = nextSpec
      ? `
        <div class="vm-upgrade-box">
          <div class="vm-upg-info">
            <div class="vm-upg-title">Upgrade to Lv.${nextSpec.level}: ${nextSpec.title}</div>
            <div class="vm-upg-bonus">${nextSpec.bonusText}</div>
          </div>
          <div class="vm-upg-actions">
            <span class="vm-upg-cost">
              <strong>${nextSpec.silver}${silverUnit}</strong> +
              ${this.itemImgHtml('war_salvage', 'vm-cost-ico')}
              <strong>${nextSpec.salvage}×</strong>
            </span>
            <button type="button" class="bb-btn-primary vm-upg-btn" id="btn-village-upgrade" data-upgrade="${facId}" ${!canAffordUpgrade ? 'disabled' : ''}>
              ${lv === 0 ? 'Rebuild Lv.1' : 'Upgrade Lv.2'}
            </button>
          </div>
        </div>
      `
      : '<div class="vm-upgrade-box maxed"><strong>Max Level (Lv.2)</strong> — Garrison facility fully restored.</div>';

    let contextualHtml = '';
    if (facId === 'blacksmith') {
      const torchSpec = SHOP_CATALOG.find((s) => s.itemId === 'torch')!;
      const torchUnlocked = isShopItemUnlocked(torchSpec, this.state.villageLevels);
      const torchPrice = getShopItemPrice(torchSpec, this.state.villageLevels);
      const torchDef = ITEM_CATALOG.torch;

      const sellKeys = ['war_salvage', 'broken_relic', 'broken_grand_relic'] as const;
      const sellRows = sellKeys
        .map((id) => {
          const def = ITEM_CATALOG[id];
          const count = this.state.inventory.countItem(id);
          const price = SELL_PRICES[id];
          return `
            <div class="vm-trade-row">
              <div class="vm-trade-item">
                ${this.itemImgHtml(id)}
                <div>
                  <div class="vm-ti-name">${def.name} <span class="vm-ti-owned">(Owned: ${count})</span></div>
                  <div class="vm-ti-desc">Sell for garrison silver coin</div>
                </div>
              </div>
              <button type="button" class="bb-btn vm-action-btn" data-sell="${id}" ${count <= 0 ? 'disabled' : ''}>Sell +${price}${silverUnit}</button>
            </div>
          `;
        })
        .join('');

      const lpOffer = getLeadPartitionOffer(this.state);
      const lpTitle = lpOffer.installed
        ? 'Installed ✓ · Cargo Bay (2×2)'
        : lpOffer.schematicFound
          ? '-55% Schematic Discount'
          : 'Requires Blacksmith Lv.1+ & Stables Lv.1+';
      const lpCostLabel = lpOffer.installed
        ? 'Installed ✓'
        : `${lpOffer.silverCost}${silverUnit} + ${lpOffer.salvageCost}× Salvage`;
      const lpBtnText = lpOffer.installed
        ? 'Installed ✓'
        : !lpOffer.prereqMet
          ? 'Locked (Smith Lv.1 + Stables Lv.1)'
          : `Forge ${lpCostLabel}`;

      contextualHtml = `
        <div class="vm-section-title">Forge Outfitting &amp; Blight Containment</div>
        <div class="vm-trade-row${!torchUnlocked ? ' locked' : ''}">
          <div class="vm-trade-item">
            ${this.itemImgHtml('torch')}
            <div>
              <div class="vm-ti-name">${torchDef.name} <span class="vm-ti-owned">(Owned: ${this.state.inventory.countItem('torch')})</span></div>
              <div class="vm-ti-desc">${torchUnlocked ? 'Cuts Camp Ambush Risk -15%' : 'Requires Blacksmith Lv.1'}</div>
            </div>
          </div>
          <button type="button" class="bb-btn-primary vm-action-btn" data-buy="torch" ${!torchUnlocked || this.state.silver < torchPrice ? 'disabled' : ''}>
            ${torchUnlocked ? `Buy ${torchPrice}${silverUnit}` : 'Locked (Lv.1)'}
          </button>
        </div>
        <div class="vm-trade-row${!lpOffer.prereqMet && !lpOffer.installed ? ' locked' : ''}${lpOffer.installed ? ' installed' : ''}" style="margin-top:6px;">
          <div class="vm-trade-item">
            ${this.itemImgHtml('blight_core')}
            <div>
              <div class="vm-ti-name">Lead-Lined Partition (2×2) <span class="vm-ti-owned">(${lpTitle})</span></div>
              <div class="vm-ti-desc">Shielded Cargo Containment Bay — neutralizes 2×2 Blight Core radiation.${lpOffer.schematicFound && !lpOffer.installed ? ` <em>(${LEAD_PARTITION_STANDARD_COST.silver}${silverUnit}+${LEAD_PARTITION_STANDARD_COST.salvage} halved via Outpost Schematic!)</em>` : ''}</div>
            </div>
          </div>
          <button type="button" class="${lpOffer.installed ? 'bb-btn' : 'bb-btn-primary'} vm-action-btn" id="btn-install-lead-bay" ${!lpOffer.canInstall ? 'disabled' : ''} title="${lpOffer.reason ?? 'Install 2×2 Containment Bay in Cargo'}">
            ${lpBtnText}
          </button>
        </div>
        <div class="vm-section-title">Salvage & Relic Buyer</div>
        <div class="vm-trade-list">${sellRows}</div>
      `;
    } else if (facId === 'apothecary') {
      const medItems = SHOP_CATALOG.filter((s) => s.facility === 'apothecary');
      const rows = medItems
        .map((spec) => {
          const def = ITEM_CATALOG[spec.itemId];
          const unlocked = isShopItemUnlocked(spec, this.state.villageLevels);
          const price = getShopItemPrice(spec, this.state.villageLevels);
          const owned = this.state.inventory.countItem(spec.itemId);
          return `
            <div class="vm-trade-row${!unlocked ? ' locked' : ''}">
              <div class="vm-trade-item">
                ${this.itemImgHtml(spec.itemId)}
                <div>
                  <div class="vm-ti-name">${def.name} <span class="vm-ti-owned">(Owned: ${owned})</span></div>
                  <div class="vm-ti-desc">${def.description}</div>
                </div>
              </div>
              <button type="button" class="bb-btn-primary vm-action-btn" data-buy="${spec.itemId}" ${!unlocked || this.state.silver < price ? 'disabled' : ''}>
                ${unlocked ? `Buy ${price}${silverUnit}` : 'Locked (Lv.1)'}
              </button>
            </div>
          `;
        })
        .join('');
      contextualHtml = `<div class="vm-section-title">Apothecary Shop</div><div class="vm-trade-list">${rows}</div>`;
    } else if (facId === 'stables') {
      const provItems = SHOP_CATALOG.filter((s) => s.facility === 'stables');
      const rows = provItems
        .map((spec) => {
          const def = ITEM_CATALOG[spec.itemId];
          const price = getShopItemPrice(spec, this.state.villageLevels);
          const owned = this.state.inventory.countItem(spec.itemId);
          return `
            <div class="vm-trade-row">
              <div class="vm-trade-item">
                ${this.itemImgHtml(spec.itemId)}
                <div>
                  <div class="vm-ti-name">${def.name} <span class="vm-ti-owned">(Owned: ${owned})</span></div>
                  <div class="vm-ti-desc">${def.description}</div>
                </div>
              </div>
              <button type="button" class="bb-btn-primary vm-action-btn" data-buy="${spec.itemId}" ${this.state.silver < price ? 'disabled' : ''}>
                Buy ${price}${silverUnit}
              </button>
            </div>
          `;
        })
        .join('');
      contextualHtml = `<div class="vm-section-title">Quartermaster Provisioner (Always Open Lv.0+)</div><div class="vm-trade-list">${rows}</div>`;
    } else {
      contextualHtml = `
        <div class="vm-section-title">Perimeter Defense Ledger</div>
        <div class="vm-wall-ledger">
          <div>Current Blight Creep: <strong>${this.state.blightCreep}% / 100%</strong></div>
          <div>Daily Creep Rate: <strong>+${dailyCreep}% per Dawn</strong></div>
          <div>Defeated Gatekeepers grant an immediate <strong>-12%</strong> Creep pushback.</div>
        </div>
      `;
    }

    return `
      <div class="vm-fac-header">
        <div>
          <h3 class="vm-fac-name">${facilityIconHtml(facId, cfg.icon)} ${cfg.name} · <span class="vm-npc">${cfg.npcName}</span></h3>
          <p class="vm-fac-desc">${cfg.description}</p>
        </div>
        <span class="vm-fac-lv bb-badge">${lv === 0 && (facId === 'blacksmith' || facId === 'apothecary') ? 'Ruin (Lv.0)' : `Level ${lv}/2`}</span>
      </div>
      <div class="vm-active-bonuses">${activeEffects.map((line) => `<div>• ${line}</div>`).join('')}</div>
      ${upgradeHtml}
      ${contextualHtml}
    `;
  }

  private render(): void {
    if (!this.isOpen) return;
    const salvageCount = this.state.inventory.countItem('war_salvage');
    const provCount = this.state.inventory.countItem('provisions');
    const apLv = this.state.villageLevels.apothecary;
    const dailyCreep = this.state.getDailyBlightCreepRate();

    const tabsHtml = FACILITY_ORDER.map((id) => {
      const cfg = FACILITY_CONFIGS[id];
      const lv = this.state.villageLevels[id];
      const lvLabel = lv === 0 && (id === 'blacksmith' || id === 'apothecary') ? 'Ruin' : `Lv.${lv}`;
      return `
        <button type="button" class="vm-tab bb-btn${this.activeTab === id ? ' active' : ''}" data-fac-tab="${id}">
          <span class="vm-tab-lbl">${facilityIconHtml(id, cfg.icon)} ${cfg.name.split(' ')[0]}</span>
          <span class="vm-tab-lv">${lvLabel}</span>
        </button>
      `;
    }).join('');

    this.modalEl.innerHTML = `
      <div class="bb-modal-head">
        <div>
          <h2 class="bb-modal-title" id="village-modal-title">Ashenford Garrison-Town</h2>
          <div class="vm-subtitle">Frontier Bastion · Safe Zone · Day ${this.state.day}</div>
        </div>
        <button type="button" class="pause-close-btn bb-btn" id="btn-village-close" title="Close [Esc]">×</button>
      </div>
      <div class="bb-divider"></div>

      <div class="vm-treasury-bar">
        <div class="vm-treasury-stats">
          <span class="vm-stat">Silver: <strong>${this.state.silver}${silverUnit}</strong></span>
          <span class="vm-stat">
            ${this.itemImgHtml('war_salvage', 'vm-mini-ico')}
            Salvage: <strong>${salvageCount}</strong>
          </span>
          <span class="vm-stat">
            ${this.itemImgHtml('provisions', 'vm-mini-ico')}
            Rations: <strong>${provCount}p</strong>
          </span>
          <span class="vm-stat blight">Creep: <strong>${this.state.blightCreep}%</strong> (+${dailyCreep}%/day)</span>
        </div>
        <button type="button" class="bb-btn-primary vm-rest-btn" id="btn-village-rest" title="${apLv >= 1 ? 'Restore 100% HP, cure Blighted, 100% Stam/Sust, 6/6 VP' : 'Restore +50% HP, 100% Stam/Sust, 6/6 VP'}">
          Garrison Rest (Free · Dawn 06:00)
        </button>
      </div>

      <div class="vm-tabs-row">${tabsHtml}</div>

      <div class="vm-panel-body">
        ${this.renderFacilityPanel(this.activeTab)}
      </div>
    `;

    this.modalEl.querySelector('#btn-village-close')?.addEventListener('click', () => {
      EventBus.emit('village:close', undefined);
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-fac-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.facTab as VillageFacilityId;
        if (id) {
          this.activeTab = id;
          this.render();
        }
      });
    });

    this.modalEl.querySelector('#btn-village-rest')?.addEventListener('click', () => {
      const res = garrisonRest(this.state);
      EventBus.emit('combat:sfx', 'heal_potion');
      EventBus.emit('toast:show', { text: res.message, tone: 'amber' });
      EventBus.emit('save:request', 'Garrison Rest');
      this.render();
    });

    this.modalEl.querySelector('#btn-village-upgrade')?.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLButtonElement).dataset.upgrade as VillageFacilityId;
      if (!id) return;
      const res = upgradeFacility(this.state, id);
      if (res.ok) {
        EventBus.emit('toast:show', { text: res.message, tone: 'amber' });
        this.render();
      } else {
        EventBus.emit('toast:show', { text: res.message, tone: 'blight' });
      }
    });

    this.modalEl.querySelector('#btn-install-lead-bay')?.addEventListener('click', () => {
      const res = installLeadLinedPartition(this.state);
      if (res.ok) {
        EventBus.emit('combat:sfx', 'vp_hold');
        EventBus.emit('toast:show', { text: res.message, tone: 'amber' });
        this.render();
      } else {
        EventBus.emit('toast:show', { text: res.message, tone: 'blight' });
      }
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.dataset.buy as (typeof SHOP_CATALOG)[number]['itemId'];
        const res = buyShopItem(this.state, itemId);
        if (res.ok) {
          EventBus.emit('combat:sfx', 'vp_hold');
          EventBus.emit('toast:show', { text: res.message, tone: 'amber' });
          EventBus.emit('save:request', 'Village Purchase');
          this.render();
        } else {
          EventBus.emit('toast:show', {
            text: res.message,
            tone: res.reason === 'inventory_full' ? 'blight' : 'info',
          });
        }
      });
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.dataset.sell as 'war_salvage' | 'broken_relic' | 'broken_grand_relic';
        const res = sellSalvageOrRelic(this.state, itemId);
        if (res.ok) {
          EventBus.emit('combat:sfx', 'vp_hold');
          EventBus.emit('toast:show', { text: res.message, tone: 'amber' });
          EventBus.emit('save:request', 'Village Sale');
          this.render();
        } else {
          EventBus.emit('toast:show', { text: res.message, tone: 'info' });
        }
      });
    });
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
