import {
  ASSIST_REST_BONUS_PCT,
  beginCampNight,
  calculateCampPreview,
  createDefaultCampPlan,
  OONA_TEND_BONUS_PCT,
  type CampNightPlan,
  type CampRationTier,
  type CampRole,
} from '../core/CampSystem.ts';
import { EventBus } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { ITEM_CATALOG } from '../data/items.ts';
import { cleanAssetKey, preloadAllUiAssets, resolveCachedAssetSrc } from './assetCache.ts';

export class CampModal {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly backdropEl: HTMLElement;
  private readonly modalEl: HTMLElement;

  private isOpen = false;
  private inCombat = false;
  private plan: CampNightPlan;
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;
    this.plan = createDefaultCampPlan(state);

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'camp-modal-backdrop';
    this.backdropEl.className = 'pause-modal-backdrop hidden';
    this.backdropEl.setAttribute('role', 'presentation');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'camp-modal';
    this.modalEl.className = 'camp-modal bb-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-labelledby', 'camp-modal-title');
    this.backdropEl.appendChild(this.modalEl);
    this.root.appendChild(this.backdropEl);

    preloadAllUiAssets(this.backdropEl);
    this.bindEvents();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public open(): void {
    if (this.inCombat) return;
    if (this.state.isInsideAshenford()) {
      EventBus.emit('camp:close', undefined);
      EventBus.emit('village:open', 'blacksmith');
      return;
    }
    EventBus.emit('village:close', undefined);
    this.plan = createDefaultCampPlan(this.state);
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    // Keep Overworld ambience active (suspendAudio = false)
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
        EventBus.emit('camp:close', undefined);
      }
    });

    this.unsubs.push(
      EventBus.on('camp:open', () => this.open()),
      EventBus.on('camp:close', () => this.close()),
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
      })
    );
  }

  private render(): void {
    if (!this.isOpen) return;
    const preview = calculateCampPreview(this.state, this.plan);
    const provDef = ITEM_CATALOG.provisions;
    const torchDef = ITEM_CATALOG.torch;

    const bramwellActive =
      this.state.party.some((m) => m.id === 'cook') && this.plan.roles.cook === 'cook_tinker';
    const stdCost = bramwellActive ? 1 : 2;
    const heartyCost = bramwellActive ? 3 : 4;

    const siteBadgeHtml = preview.isWaystation
      ? '<span class="camp-site-badge sanctuary">Waystation Sanctuary · 0% Ambush Risk · Free Warmth</span>'
      : `<span class="camp-site-badge ${preview.ambushRiskPct <= 15 ? 'safe' : preview.ambushRiskPct <= 35 ? 'caution' : 'danger'}">Wilderness Zone ${preview.zone} · Ambush Risk ${preview.ambushRiskPct}%</span>`;

    const rationButtons: Array<{ tier: CampRationTier; label: string; cost: number; desc: string }> = [
      {
        tier: 'none',
        label: 'No Rations',
        cost: 0,
        desc: '-10% HP · Hungry (20% Sust) · Start next fight Exhausted',
      },
      {
        tier: 'standard',
        label: 'Standard Rations',
        cost: stdCost,
        desc: `100% Sust · ${preview.isWaystation ? '+65%' : '+45%'} HP · 100% Stam · VP 6/6`,
      },
      {
        tier: 'hearty',
        label: 'Hearty Meal',
        cost: heartyCost,
        desc: '100% HP/Stam/Sust · VP 6/6 · Well-Fed (+10% Max HP & +1 Move next fight)',
      },
    ];

    const rationRowHtml = rationButtons
      .map((rb) => {
        const affordable = preview.availableProvisions >= rb.cost;
        const active = this.plan.rationTier === rb.tier;
        return `
          <button type="button" class="camp-ration-card bb-btn${active ? ' active' : ''}" data-ration="${rb.tier}" ${!affordable ? 'disabled' : ''}>
            <div class="crc-head">
              <strong>${rb.label}</strong>
              <span class="crc-cost">
                <img class="crc-ico" data-asset-key="${cleanAssetKey(provDef.iconPath)}" src="${resolveCachedAssetSrc(provDef.iconPath)}" alt="${provDef.name}" />
                ${rb.cost}p
              </span>
            </div>
            <div class="crc-desc">${rb.desc}</div>
          </button>
        `;
      })
      .join('');

    const torchPillText =
      preview.availableTorches <= 0 && !this.plan.burnTorch
        ? '[ NONE ]'
        : this.plan.burnTorch
          ? '[ ON · ACTIVE ]'
          : '[ OFF ]';
    const torchPillCls =
      preview.availableTorches <= 0 && !this.plan.burnTorch
        ? 'none'
        : this.plan.burnTorch
          ? 'on'
          : 'off';

    const torchToggleHtml = preview.isWaystation
      ? `
        <div class="camp-torch-box sanctuary">
          <img class="crc-ico" data-asset-key="${cleanAssetKey(torchDef.iconPath)}" src="${resolveCachedAssetSrc(torchDef.iconPath)}" alt="${torchDef.name}" />
          <div>
            <strong>Waystation Braziers Lit</strong>
            <div class="crc-desc">Fortified hearth fires guard the camp for free.</div>
          </div>
          <span class="ct-pill on">[ FREE HEARTH ]</span>
        </div>
      `
      : `
        <button type="button" class="camp-torch-toggle bb-btn${this.plan.burnTorch ? ' active' : ''}" id="btn-camp-torch" ${preview.availableTorches <= 0 && !this.plan.burnTorch ? 'disabled' : ''}>
          <img class="crc-ico" data-asset-key="${cleanAssetKey(torchDef.iconPath)}" src="${resolveCachedAssetSrc(torchDef.iconPath)}" alt="${torchDef.name}" />
          <div class="ct-meta">
            <strong>Burn Pitch Torch (-15% Ambush)</strong>
            <div class="crc-desc">Available: ${preview.availableTorches} in Pack</div>
          </div>
          <span class="ct-pill ${torchPillCls}">${torchPillText}</span>
        </button>
      `;

    const crewCardsHtml = this.state.party
      .map((m) => {
        const effMaxHp = this.state.getEffectiveCrewMaxHp(m);
        const curRole = this.plan.roles[m.id] ?? 'rest';
        const watchBonus = m.id === 'hunter' || m.id === 'scout' ? '-25%' : '-20%';

        const roleBtn = (role: CampRole, title: string, hint: string, highlight = false) => `
          <button type="button" class="camp-role-btn bb-btn${curRole === role ? ' active' : ''}${highlight ? ' specialty' : ''}" data-crew="${m.id}" data-role="${role}" title="${hint}">
            ${title}
          </button>
        `;

        // Strictly 3 role buttons per card so all 4 crew cards align flush at identical height
        const thirdButtonHtml =
          m.id === 'herbalist'
            ? roleBtn(
                'tend',
                `Tend (+${OONA_TEND_BONUS_PCT}% & Cure)`,
                `Oona cures Blighted & heals all other crew +${OONA_TEND_BONUS_PCT}% HP`,
                true
              )
            : m.id === 'cook'
              ? roleBtn('cook_tinker', 'Field Cook (-1p)', 'Bramwell reduces Standard/Hearty ration cost by 1p', true)
              : m.id === 'tinker'
                ? roleBtn(
                    'cook_tinker',
                    'Tinker (+35% Wheel)',
                    'Tamsin repairs +35% Wheel or crafts 1 Field Bandage from Salvage',
                    true
                  )
                : roleBtn(
                    'tend',
                    `Assist Rest (+${ASSIST_REST_BONUS_PCT}% All HP)`,
                    `Assists the camp, granting +${ASSIST_REST_BONUS_PCT}% bonus HP healing to all other crew`,
                    false
                  );

        return `
          <div class="camp-crew-card">
            <div class="ccc-top">
              <img class="ccc-portrait" data-asset-key="${cleanAssetKey(m.portraitPath)}" src="${resolveCachedAssetSrc(m.portraitPath)}" alt="${m.name}" />
              <div class="ccc-info">
                <div class="ccc-name-row"><strong>${m.name}</strong><span>Lv.${m.level}</span></div>
                <div class="ccc-bars">HP ${m.hp}/${effMaxHp} · ST ${m.stamina}%</div>
                ${m.blighted ? '<span class="ccc-blight">Blighted</span>' : `<span class="ccc-title">${m.title}</span>`}
              </div>
            </div>
            <div class="ccc-roles">
              ${roleBtn('rest', 'Rest (+HP/Stam)', 'Full selected-ration HP & Stamina recovery')}
              ${roleBtn('watch', `Watch (${watchBonus} Ambush)`, `Reduces Ambush Risk by ${watchBonus}; 50% Stam, +20% HP`, m.id === 'hunter' || m.id === 'scout')}
              ${thirdButtonHtml}
            </div>
          </div>
        `;
      })
      .join('');

    const cannotProceed = !preview.canAffordRations || !preview.canAffordTorch;
    const dailyCreepStr = `+${this.state.getDailyBlightCreepRate().toFixed(1)}%`;
    const footerWarn =
      preview.ambushRiskPct > 0
        ? `Night watches cut Ambush Risk (0 watchers = Surprised). Daily Blight Creep (${dailyCreepStr}) applies at Dawn.`
        : `Safe camp until 06:00 Dawn (${dailyCreepStr} Daily Blight Creep at Dawn).`;

    this.modalEl.innerHTML = `
      <div class="bb-modal-head">
        <div class="camp-head-left">
          <h2 class="bb-modal-title" id="camp-modal-title">${preview.isWaystation ? 'Waystation Sanctuary Camp' : 'Wilderness Field Camp'}</h2>
          ${siteBadgeHtml}
        </div>
        <button type="button" class="pause-close-btn bb-btn" id="btn-camp-close" title="Close [Esc]">×</button>
      </div>
      <div class="bb-divider"></div>

      <div class="camp-supply-strip">
        <div class="camp-inv-pill">
          <img class="crc-ico" data-asset-key="${cleanAssetKey(provDef.iconPath)}" src="${resolveCachedAssetSrc(provDef.iconPath)}" alt="${provDef.name}" />
          <span>Provisions in Pack: <strong>${preview.availableProvisions}p</strong></span>
        </div>
        <div class="camp-inv-pill">
          <img class="crc-ico" data-asset-key="${cleanAssetKey(torchDef.iconPath)}" src="${resolveCachedAssetSrc(torchDef.iconPath)}" alt="${torchDef.name}" />
          <span>Torches: <strong>${preview.availableTorches}</strong></span>
        </div>
        <div class="camp-inv-pill">
          <span>Day ${this.state.day} → Dawn ${this.state.day + 1} (06:00)</span>
        </div>
      </div>

      <div class="camp-rations-grid">${rationRowHtml}</div>
      ${torchToggleHtml}

      <div class="camp-crew-grid">${crewCardsHtml}</div>

      <div class="bb-divider"></div>
      <div class="camp-footer">
        <span class="camp-footer-note">${footerWarn}</span>
        <div class="camp-footer-actions">
          <button type="button" class="bb-btn" id="btn-camp-cancel">Break Camp</button>
          <button type="button" class="bb-btn-primary camp-rest-btn" id="btn-camp-rest" ${cannotProceed ? 'disabled' : ''}>
            Rest Until Dawn (06:00)
          </button>
        </div>
      </div>
    `;

    this.modalEl.querySelector('#btn-camp-close')?.addEventListener('click', () => {
      EventBus.emit('camp:close', undefined);
    });
    this.modalEl.querySelector('#btn-camp-cancel')?.addEventListener('click', () => {
      EventBus.emit('camp:close', undefined);
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-ration]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.plan.rationTier = btn.dataset.ration as CampRationTier;
        this.render();
      });
    });

    this.modalEl.querySelector('#btn-camp-torch')?.addEventListener('click', () => {
      this.plan.burnTorch = !this.plan.burnTorch;
      this.render();
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const crewId = btn.dataset.crew;
        const role = btn.dataset.role as CampRole;
        if (crewId && role) {
          this.plan.roles[crewId] = role;
          this.render();
        }
      });
    });

    this.modalEl.querySelector('#btn-camp-rest')?.addEventListener('click', () => {
      const res = beginCampNight(this.state, this.plan);
      if (!res.ok) {
        EventBus.emit('toast:show', { text: res.error ?? 'Cannot camp right now.', tone: 'blight' });
        return;
      }
      if (res.ambushed) {
        EventBus.emit('camp:close', undefined);
        EventBus.emit('toast:show', {
          text: res.surprised
            ? 'Ambush in the dark! No watch posted — enemies strike first!'
            : 'Night Ambush! Watchers sound the alarm!',
          tone: 'blight',
        });
        EventBus.emit('camp:ambush-start', { zone: res.zone, surprised: res.surprised });
        return;
      }

      EventBus.emit('combat:sfx', 'heal_potion');
      EventBus.emit('camp:close', undefined);
      EventBus.emit('toast:show', { text: res.summary ?? 'Rested until Dawn (06:00).', tone: 'amber' });
      EventBus.emit('save:request', 'Camp Rest');
    });
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
