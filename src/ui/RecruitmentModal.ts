import { EventBus } from '../core/EventBus.ts';
import {
  evaluateRecruitment,
  recruitSpecialist,
  type RecruitId,
} from '../core/RecruitmentSystem.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { SPECIALIST_COMBAT_KITS } from '../data/combatData.ts';
import { ITEM_CATALOG } from '../data/items.ts';
import { hydrateCachedImages, preloadAllUiAssets, resolveCachedAssetSrc } from './assetCache.ts';
import { skillSvg } from './CombatHud.ts';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Diegetic specialist recruitment dialog for Pip (Z1) and Tamsin (Z2).
 */
export class RecruitmentModal {
  private readonly backdropEl: HTMLDivElement;
  private readonly modalEl: HTMLDivElement;
  private readonly unsubs: Array<() => void> = [];
  private activeRecruitId: RecruitId | null = null;
  private inCombat = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly state: WorldProofState
  ) {
    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'recruit-modal-backdrop';
    this.backdropEl.className = 'pause-modal-backdrop hidden';
    this.backdropEl.setAttribute('role', 'presentation');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'recruit-modal';
    this.modalEl.className = 'recruit-modal bb-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-labelledby', 'recruit-modal-title');
    this.backdropEl.appendChild(this.modalEl);
    this.root.appendChild(this.backdropEl);
    preloadAllUiAssets(this.modalEl);

    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.backdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    this.modalEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest('[data-recruit-close]')) {
        this.close();
        return;
      }

      if (target.closest('[data-recruit-confirm]')) {
        this.confirmRecruit();
      }
    });

    this.unsubs.push(
      EventBus.on('recruit:open', ({ recruitId }) => this.open(recruitId)),
      EventBus.on('recruit:close', () => this.close()),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        if (this.activeRecruitId !== null) {
          this.close();
        }
      }),
      EventBus.on('combat:ended', () => {
        this.inCombat = false;
      }),
      EventBus.on('inventory:changed', () => {
        if (this.activeRecruitId !== null) this.render();
      }),
      EventBus.on('state:changed', () => {
        if (this.activeRecruitId !== null) this.render();
      })
    );
  }

  public isOpen(): boolean {
    return this.activeRecruitId !== null;
  }

  public open(recruitId: RecruitId): void {
    if (this.inCombat) return;
    if (this.state.isRecruited(recruitId)) {
      EventBus.emit('toast:show', {
        text: `${recruitId === 'pip' ? 'Pip' : 'Tamsin'} has already joined your company.`,
        tone: 'info',
      });
      return;
    }

    EventBus.emit('camp:close', undefined);
    EventBus.emit('village:close', undefined);
    EventBus.emit('map:close', undefined);
    const invEl = this.root.querySelector('#inventory-drawer');
    if (invEl && !invEl.classList.contains('hidden')) {
      EventBus.emit('inventory:toggle', undefined);
    }

    this.activeRecruitId = recruitId;
    this.backdropEl.classList.remove('hidden');
    // Keep Overworld ambience running while speaking with frontier specialists
    this.state.setModalOpen(true, false);
    this.render();
  }

  public close(): void {
    if (this.activeRecruitId === null) return;
    this.activeRecruitId = null;
    this.backdropEl.classList.add('hidden');
    if (!this.state.isAudioSuspended) {
      this.state.setModalOpen(false, false);
    }
  }

  private confirmRecruit(): void {
    if (!this.activeRecruitId) return;
    const recruitId = this.activeRecruitId;
    const result = recruitSpecialist(recruitId, this.state);
    if (!result.ok || !result.member) {
      EventBus.emit('toast:show', {
        text: result.reason ?? 'Cannot recruit specialist right now.',
        tone: 'blight',
      });
      this.render();
      return;
    }

    this.close();
    EventBus.emit('toast:show', {
      text: `${result.member.name} joined at Lv.${result.member.level}! Personal 2×2 pouch unlocked.`,
      tone: 'amber',
    });
    EventBus.emit('save:request', `${result.member.name} Recruited`);
  }

  private render(): void {
    if (!this.activeRecruitId) return;
    const evaluation = evaluateRecruitment(this.activeRecruitId, this.state);
    const { def, cost, joinLevel, canRecruit, alreadyRecruited, missingReasons } = evaluation;
    const kit = SPECIALIST_COMBAT_KITS[def.specialistId];

    const skillsHtml = kit.skills
      .map(
        (sk) => `
          <div class="recruit-skill-card">
            <div class="recruit-skill-head">
              <span class="recruit-skill-icon">${skillSvg(sk.iconKey)}</span>
              <span class="recruit-skill-name">${escapeHtml(sk.name)}</span>
              <span class="recruit-vp-tag${sk.vpCost === 0 ? ' free' : ''}">${sk.vpCost} VP</span>
            </div>
            <div class="recruit-skill-desc">${escapeHtml(sk.summary)}</div>
          </div>
        `
      )
      .join('');

    const costChips: string[] = [];
    if (cost.silver === 0 && cost.provisions === 0 && cost.warSalvage === 0) {
      costChips.push(`<span class="recruit-cost-chip free"><span>FREE (0<span class="bb-unit-s">s</span> · 0p)</span></span>`);
    } else {
      if (cost.silver > 0) {
        const ok = evaluation.haveSilver >= cost.silver;
        costChips.push(
          `<span class="recruit-cost-chip${ok ? '' : ' short'}"><span>${cost.silver}<span class="bb-unit-s">s</span> (Have ${evaluation.haveSilver}<span class="bb-unit-s">s</span>)</span></span>`
        );
      }
      if (cost.provisions > 0) {
        const ok = evaluation.haveProvisions >= cost.provisions;
        const pIco = ITEM_CATALOG.provisions.iconPath;
        costChips.push(
          `<span class="recruit-cost-chip${ok ? '' : ' short'}"><img data-asset="${pIco}" src="${resolveCachedAssetSrc(pIco)}" alt="" /><span>${cost.provisions}× Provisions (Have ${evaluation.haveProvisions})</span></span>`
        );
      }
      if (cost.warSalvage > 0) {
        const ok = evaluation.haveWarSalvage >= cost.warSalvage;
        const wsIco = ITEM_CATALOG.war_salvage.iconPath;
        costChips.push(
          `<span class="recruit-cost-chip${ok ? '' : ' short'}"><img data-asset="${wsIco}" src="${resolveCachedAssetSrc(wsIco)}" alt="" /><span>${cost.warSalvage}× War Salvage (Have ${evaluation.haveWarSalvage})</span></span>`
        );
      }
    }

    const discountBanner = `<div class="recruit-discount-banner${cost.discounted ? ' active' : ''}">${escapeHtml(
      cost.discountReason
    )}</div>`;

    const missingHtml =
      !canRecruit && missingReasons.length > 0
        ? `<div class="recruit-missing-warn">${missingReasons.map(escapeHtml).join(' · ')}</div>`
        : '';

    this.modalEl.innerHTML = `
      <div class="recruit-head">
        <div class="recruit-head-identity">
          <img class="recruit-portrait" data-asset="${def.portraitPath}" src="${resolveCachedAssetSrc(def.portraitPath)}" alt="${escapeHtml(def.name)}" />
          <div class="recruit-title-block">
            <div class="recruit-zone-tag">${escapeHtml(def.zoneLabel)}</div>
            <h2 class="bb-modal-title" id="recruit-modal-title">${escapeHtml(def.name)} · ${escapeHtml(def.title)}</h2>
            <div class="recruit-meta-row">
              <span class="recruit-lv-badge">Joins at Lv.${joinLevel}</span>
              <span class="recruit-perk-badge">Camp: ${escapeHtml(def.campPerk)}</span>
            </div>
          </div>
        </div>
        <button type="button" class="pause-close-btn bb-btn" data-recruit-close="true" title="Close [Esc]">×</button>
      </div>

      <blockquote class="recruit-dialogue">“${escapeHtml(def.dialogue)}”</blockquote>

      <div class="recruit-section-label">Tactical Skill Kit</div>
      <div class="recruit-skills-grid">${skillsHtml}</div>

      <div class="recruit-offer-box">
        <div class="recruit-offer-row">
          <span class="recruit-offer-label">Contract Terms</span>
          <div class="recruit-cost-chips">${costChips.join('')}</div>
        </div>
        ${discountBanner}
        ${missingHtml}
      </div>

      <div class="recruit-footer">
        <button type="button" class="bb-btn subtle" data-recruit-close="true">Leave for Now</button>
        <button type="button" class="bb-btn-primary primary" data-recruit-confirm="true" ${
          canRecruit && !alreadyRecruited ? '' : 'disabled'
        } title="${escapeHtml(missingReasons.join(' · ') || `Recruit ${def.name}`)}">
          Recruit ${escapeHtml(def.name)} · Lv.${joinLevel}
        </button>
      </div>
    `;
    hydrateCachedImages(this.modalEl);
  }

  public dispose(): void {
    this.unsubs.forEach((fn) => fn());
    this.backdropEl.remove();
  }
}
