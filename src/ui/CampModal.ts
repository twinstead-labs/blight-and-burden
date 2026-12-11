import {
  ASSIST_REST_BONUS_PCT,
  beginCampNight,
  calculateCampPreview,
  createDefaultCampPlan,
  normalizeRationForDuration,
  OONA_TEND_BONUS_PCT,
  type CampBeginResult,
  type CampDurationMode,
  type CampNightPlan,
  type CampRationTier,
  type CampRole,
} from '../core/CampSystem.ts';
import { EventBus } from '../core/EventBus.ts';
import { formatClockHours, projectTimeAfterHours } from '../core/TimeSystem.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { ITEM_CATALOG } from '../data/items.ts';
import { cleanAssetKey, preloadAllUiAssets, resolveCachedAssetSrc } from './assetCache.ts';

const SVG_CAMPFIRE = `
  <svg class="cpo-fire-svg" width="84" height="84" viewBox="0 0 84 84" fill="none" aria-hidden="true">
    <ellipse cx="42" cy="68" rx="28" ry="8" fill="rgba(232, 155, 60, 0.22)"/>
    <path class="cpo-flame outer" d="M42 14c8 11 16 20 16 32a16 16 0 1 1-32 0c0-8 4.5-15 8.5-20.5 2 4 5.5 6.5 7.5 6.5 0-7 0-12.5 0-18Z" fill="#e87a24"/>
    <path class="cpo-flame inner" d="M42 28c5 7 9.5 13 9.5 20.5a9.5 9.5 0 1 1-19 0c0-4.8 2.6-9 5-12.2 1.2 2.4 3.2 3.8 4.5 3.8 0-4.2 0-7.8 0-12.1Z" fill="#ffd26a"/>
    <path d="M22 65l40-7M22 58l40 7" stroke="#5b3d22" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M22 65l40-7M22 58l40 7" stroke="#855b36" stroke-width="2" stroke-linecap="round"/>
  </svg>
`;

export class CampModal {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly backdropEl: HTMLElement;
  private readonly modalEl: HTMLElement;

  private isOpen = false;
  private inCombat = false;
  private overlayActive = false;
  private overlayTimers: number[] = [];
  private finishSafeOverlayFn: (() => void) | null = null;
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

  private clearOverlayTimers(): void {
    for (const id of this.overlayTimers) {
      window.clearTimeout(id);
    }
    this.overlayTimers = [];
    this.finishSafeOverlayFn = null;
  }

  private setOverlayActive(active: boolean): void {
    this.overlayActive = active;
    this.backdropEl.dataset.overlayActive = active ? '1' : '0';
    EventBus.emit('audio:campfire-overlay', active);
  }

  public open(): void {
    if (this.inCombat || this.overlayActive) return;
    if (this.state.isInsideAshenford()) {
      EventBus.emit('camp:close', undefined);
      EventBus.emit('village:open', 'blacksmith');
      return;
    }
    EventBus.emit('village:close', undefined);
    EventBus.emit('map:close', undefined);
    EventBus.emit('recruit:close', undefined);
    this.plan = createDefaultCampPlan(this.state);
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    // Keep Overworld ambience active (suspendAudio = false)
    this.state.setModalOpen(true, false);
    this.render();
  }

  public close(): void {
    if (!this.isOpen || this.overlayActive) return;
    this.clearOverlayTimers();
    this.setOverlayActive(false);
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
      if (this.overlayActive) {
        this.finishSafeOverlayFn?.();
        return;
      }
      if (e.target === this.backdropEl) {
        EventBus.emit('camp:close', undefined);
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.overlayActive || !this.finishSafeOverlayFn) return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        this.finishSafeOverlayFn();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      EventBus.on('camp:open', () => this.open()),
      EventBus.on('camp:close', () => this.close()),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        this.clearOverlayTimers();
        this.setOverlayActive(false);
        if (this.isOpen) {
          this.isOpen = false;
          this.backdropEl.classList.add('hidden');
        }
      }),
      EventBus.on('combat:ended', () => {
        this.inCombat = false;
      }),
      EventBus.on('inventory:changed', () => {
        if (this.isOpen && !this.overlayActive) this.render();
      }),
      EventBus.on('recruit:open', () => {
        if (this.isOpen && !this.overlayActive) this.close();
      }),
      EventBus.on('party:recruited', () => {
        if (this.isOpen && !this.overlayActive) this.render();
      })
    );
  }

  private runCampfireTransitionOverlay(
    res: CampBeginResult,
    startDay: number,
    startTimeHours: number,
    totalHours: number,
    durationMode: CampDurationMode
  ): void {
    this.clearOverlayTimers();
    this.setOverlayActive(true);

    const t0 = formatClockHours(startTimeHours);
    const tMid = projectTimeAfterHours(startDay, startTimeHours, totalHours * 0.5).formattedTime;
    const tEnd = projectTimeAfterHours(startDay, startTimeHours, totalHours).formattedTime;
    const modeLabel = durationMode === 'short_4h' ? 'Short Rest (+4h)' : 'Field Camp';

    const line1 = `${t0} — Setting camp perimeter & kindling the embers...`;
    const line2 =
      res.ambushed
        ? `${tMid} — Patrol shouts from the treeline!`
        : durationMode === 'short_4h'
          ? `${tMid} — Catching breath & tending gear around low coals...`
          : `${tMid} — Rationing meal & tending wounds by firelight...`;
    const line3 = `${tEnd} — Camp broken. Expedition ready to march.`;

    this.modalEl.innerHTML = `
      <div class="camp-progress-overlay" id="camp-progress-overlay">
        <div class="cpo-fire-wrap">${SVG_CAMPFIRE}</div>
        <h3 class="cpo-title">${modeLabel}</h3>
        <div class="cpo-logs" id="cpo-logs">
          <div class="cpo-log active" id="cpo-log-1">${line1}</div>
          <div class="cpo-log hidden" id="cpo-log-2">${line2}</div>
          <div class="cpo-log hidden" id="cpo-log-3">${line3}</div>
        </div>
        <div class="cpo-alert hidden" id="cpo-ambush-alert">MOVEMENT IN THE DARK! AMBUSH!</div>
        <div class="cpo-hint" id="cpo-hint">${res.ambushed ? 'Keeping watch…' : 'Click anywhere or press [Space] to skip'}</div>
      </div>
    `;

    const log2El = this.modalEl.querySelector<HTMLElement>('#cpo-log-2');
    const log3El = this.modalEl.querySelector<HTMLElement>('#cpo-log-3');
    const alertEl = this.modalEl.querySelector<HTMLElement>('#cpo-ambush-alert');
    const hintEl = this.modalEl.querySelector<HTMLElement>('#cpo-hint');

    if (res.ambushed) {
      this.finishSafeOverlayFn = null;
      this.overlayTimers.push(
        window.setTimeout(() => {
          log2El?.classList.remove('hidden');
          log2El?.classList.add('active');
        }, 480),
        window.setTimeout(() => {
          alertEl?.classList.remove('hidden');
          if (hintEl) hintEl.textContent = res.surprised ? 'No watcher posted — Surprised!' : 'Watchers raise the alarm!';
          EventBus.emit('combat:sfx', 'monster_roar');
        }, 900),
        window.setTimeout(() => {
          this.clearOverlayTimers();
          this.setOverlayActive(false);
          this.isOpen = false;
          this.backdropEl.classList.add('hidden');
          if (!this.state.isAudioSuspended) {
            this.state.setModalOpen(false, false);
          }
          EventBus.emit('toast:show', {
            text: res.surprised
              ? 'Ambush in the dark! No watch posted — enemies strike first!'
              : 'Night Ambush! Watchers sound the alarm!',
            tone: 'blight',
          });
          EventBus.emit('camp:ambush-start', { zone: res.zone, surprised: res.surprised });
        }, 1620)
      );
      return;
    }

    const completeSafe = () => {
      this.clearOverlayTimers();
      this.setOverlayActive(false);
      this.isOpen = false;
      this.backdropEl.classList.add('hidden');
      if (!this.state.isAudioSuspended) {
        this.state.setModalOpen(false, false);
      }
      EventBus.emit('combat:sfx', 'heal_potion');
      EventBus.emit('toast:show', { text: res.summary ?? 'Crew rested.', tone: 'amber' });
      EventBus.emit('save:request', durationMode === 'short_4h' ? 'Short Rest' : 'Camp Rest');
    };

    this.finishSafeOverlayFn = completeSafe;
    this.modalEl.querySelector('#camp-progress-overlay')?.addEventListener('click', () => {
      this.finishSafeOverlayFn?.();
    });

    this.overlayTimers.push(
      window.setTimeout(() => {
        log2El?.classList.remove('hidden');
        log2El?.classList.add('active');
      }, 740),
      window.setTimeout(() => {
        log3El?.classList.remove('hidden');
        log3El?.classList.add('active');
      }, 1480),
      window.setTimeout(() => {
        completeSafe();
      }, 2200)
    );
  }

  private render(): void {
    if (!this.isOpen || this.overlayActive) return;
    this.modalEl.classList.toggle('six-crew', this.state.party.length > 4);
    const preview = calculateCampPreview(this.state, this.plan);
    const provDef = ITEM_CATALOG.provisions;
    const torchDef = ITEM_CATALOG.torch;
    const effectiveRation = normalizeRationForDuration(preview.durationMode, this.plan.rationTier);

    const bramwellActive =
      this.state.party.some((m) => m.id === 'cook') && this.plan.roles.cook === 'cook_tinker';
    const stdCost = bramwellActive ? 1 : 2;
    const heartyCost = bramwellActive ? 3 : 4;
    const quickCost = 1; // Floor >= 1p even with Bramwell

    const siteBadgeHtml = preview.isWaystation
      ? '<span class="camp-site-badge sanctuary">Waystation Sanctuary · 0% Ambush Risk · Free Warmth</span>'
      : `<span class="camp-site-badge ${preview.ambushRiskPct <= 15 ? 'safe' : preview.ambushRiskPct <= 35 ? 'caution' : 'danger'}">Wilderness Zone ${preview.zone} · Ambush Risk ${preview.ambushRiskPct}%</span>`;

    const primaryDurationMode: CampDurationMode = preview.isWaystation ? 'safe_dawn' : 'full_8h';
    const primaryDurationLabel = preview.isWaystation ? 'Rest Until Dawn (06:00)' : 'Full Camp (+8h)';
    const primaryDurationHint = preview.isWaystation ? 'Safe rest until 06:00 Dawn · VP 6/6' : '+8h · Full meal HP & ST · VP 6/6';

    const durationToggleHtml = `
      <div class="camp-duration-row">
        <button type="button" class="camp-dur-btn bb-btn${preview.durationMode === primaryDurationMode ? ' active' : ''}" data-duration="${primaryDurationMode}">
          <strong>${primaryDurationLabel}</strong>
          <span>${primaryDurationHint}</span>
        </button>
        <button type="button" class="camp-dur-btn bb-btn${preview.durationMode === 'short_4h' ? ' active' : ''}" data-duration="short_4h">
          <strong>Short Rest (+4h)</strong>
          <span>+4h · -15% Ambush · +3 VP · Partial HP/ST</span>
        </button>
      </div>
    `;

    const rationButtons: Array<{ tier: CampRationTier; label: string; cost: number; desc: string }> =
      preview.durationMode === 'short_4h'
        ? [
            {
              tier: 'none',
              label: 'No Rations',
              cost: 0,
              desc: 'No HP penalty & no Exhausted · 0% Sust gain · +12% HP & +45/30/15% ST',
            },
            {
              tier: 'quick',
              label: 'Quick Rations',
              cost: quickCost,
              desc: '+50% Sust (cap 100%) · +24% HP & +45/30/15% ST · +3 VP (No Well-Fed)',
            },
          ]
        : [
            {
              tier: 'none',
              label: 'No Rations',
              cost: 0,
              desc: '-10% HP · Hungry (20% Sust) · Exhausted (0% ST)',
            },
            {
              tier: 'standard',
              label: 'Standard Rations',
              cost: stdCost,
              desc: `100% Sust · ${preview.isWaystation ? '+65%' : '+45%'} HP · 100/80/55% ST · VP 6/6`,
            },
            {
              tier: 'hearty',
              label: 'Hearty Meal',
              cost: heartyCost,
              desc: '100% HP & Sust · 100/80/55% ST · Well-Fed (+10% HP & +1 Move)',
            },
          ];

    const rationRowHtml = rationButtons
      .map((rb) => {
        const affordable = preview.availableProvisions >= rb.cost;
        const active = effectiveRation === rb.tier;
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
            <strong>Burn Pitch Torch (-20% Ambush)</strong>
            <div class="crc-desc">Available: ${preview.availableTorches} in Pack</div>
          </div>
          <span class="ct-pill ${torchPillCls}">${torchPillText}</span>
        </button>
      `;

    const crewCardsHtml = this.state.party
      .map((m) => {
        const curRole = this.plan.roles[m.id] ?? 'rest';
        const watchBonus = m.id === 'hunter' || m.id === 'scout' ? '-40%' : '-30%';
        const cp = preview.crewPreviews[m.id];

        const roleBtn = (role: CampRole, title: string, hint: string, highlight = false) => `
          <button type="button" class="camp-role-btn bb-btn${curRole === role ? ' active' : ''}${highlight ? ' specialty' : ''}" data-crew="${m.id}" data-role="${role}" title="${hint}">
            ${title}
          </button>
        `;

        const thirdButtonHtml =
          m.id === 'herbalist'
            ? roleBtn(
                'tend',
                `Tend (+${OONA_TEND_BONUS_PCT}% & Cure)`,
                `Oona cures Blighted & boosts rest HP +${OONA_TEND_BONUS_PCT}% (Task Shift ST)`,
                true
              )
            : m.id === 'cook'
              ? roleBtn('cook_tinker', 'Field Cook (-1p)', 'Bramwell reduces Standard/Hearty ration cost by 1p (min 1p)', true)
              : m.id === 'tinker'
                ? roleBtn(
                    'cook_tinker',
                    'Tinker (+35% Wheel)',
                    'Tamsin repairs +35% Wheel or crafts 1 Field Bandage from Salvage',
                    true
                  )
                : roleBtn(
                    'tend',
                    `Assist (+${ASSIST_REST_BONUS_PCT}% All HP)`,
                    `Assists camp, granting +${ASSIST_REST_BONUS_PCT}% bonus HP healing to others`,
                    false
                  );

        const prevCls = cp.starvedPenalty
          ? 'danger'
          : cp.roleBand === 'watch'
            ? 'caution'
            : 'gain';

        return `
          <div class="camp-crew-card">
            <div class="ccc-top">
              <img class="ccc-portrait" data-asset-key="${cleanAssetKey(m.portraitPath)}" src="${resolveCachedAssetSrc(m.portraitPath)}" alt="${m.name}" />
              <div class="ccc-info">
                <div class="ccc-name-row"><strong>${m.name}</strong><span>Lv.${m.level}</span></div>
                <div class="ccc-bars ${prevCls}">HP ${cp.hpBefore}→${cp.hpAfter} · ST ${Math.round(cp.stamBefore)}%→${Math.round(cp.stamAfter)}%</div>
                ${m.blighted ? '<span class="ccc-blight">Blighted</span>' : `<span class="ccc-title">${m.title}</span>`}
              </div>
            </div>
            <div class="ccc-roles">
              ${roleBtn('rest', preview.durationMode === 'short_4h' ? 'Rest (+45% ST)' : 'Rest (100% ST)', 'Maximum rest HP & Stamina recovery')}
              ${roleBtn('watch', `Watch (${watchBonus} Ambush)`, `Reduces Ambush Risk by ${watchBonus}; Watch shift ST & 50% HP`, m.id === 'hunter' || m.id === 'scout')}
              ${thirdButtonHtml}
            </div>
          </div>
        `;
      })
      .join('');

    const cannotProceed = !preview.canAffordRations || !preview.canAffordTorch;
    const dailyCreepStr = `+${this.state.getDailyBlightCreepRate().toFixed(1)}%`;
    const pc = preview.projectedClock;
    const wakeupLabel = `Day ${this.state.day} · ${this.state.time.getFormattedTime()} → Day ${pc.day} · ${pc.formattedTime}${pc.dawnsCrossed > 0 ? ' (+Daily Creep)' : ' (No Dawn Creep)'}`;

    const footerWarn =
      preview.ambushRiskPct > 0
        ? `Night watches cut Ambush Risk (0 watchers = Surprised). Daily Creep (${dailyCreepStr}) triggers only if crossing 06:00 Dawn.`
        : `Safe Waystation rest. Daily Creep (${dailyCreepStr}) triggers only if crossing 06:00 Dawn.`;

    const restBtnLabel =
      preview.durationMode === 'safe_dawn'
        ? 'Rest Until Dawn (06:00)'
        : preview.durationMode === 'short_4h'
          ? 'Make Short Rest (+4h)'
          : 'Make Full Camp (+8h)';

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
          <span>Provisions: <strong>${preview.availableProvisions}p</strong></span>
        </div>
        <div class="camp-inv-pill">
          <img class="crc-ico" data-asset-key="${cleanAssetKey(torchDef.iconPath)}" src="${resolveCachedAssetSrc(torchDef.iconPath)}" alt="${torchDef.name}" />
          <span>Torches: <strong>${preview.availableTorches}</strong></span>
        </div>
        <div class="camp-inv-pill camp-wakeup-pill${pc.dawnsCrossed > 0 ? ' dawn' : ''}">
          <span>${wakeupLabel}</span>
        </div>
      </div>

      ${durationToggleHtml}
      <div class="camp-rations-grid${preview.durationMode === 'short_4h' ? ' two-col' : ''}">${rationRowHtml}</div>
      ${torchToggleHtml}

      <div class="camp-crew-grid${this.state.party.length > 4 ? ' camp-grid-6' : ''}">${crewCardsHtml}</div>

      <div class="bb-divider"></div>
      <div class="camp-footer">
        <span class="camp-footer-note">${footerWarn}</span>
        <div class="camp-footer-actions">
          <button type="button" class="bb-btn" id="btn-camp-cancel">Break Camp</button>
          <button type="button" class="bb-btn-primary camp-rest-btn" id="btn-camp-rest" ${cannotProceed ? 'disabled' : ''}>
            ${restBtnLabel}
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

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-duration]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.duration as CampDurationMode;
        this.plan.durationMode = nextMode;
        if (nextMode === 'short_4h') {
          this.plan.rationTier = preview.availableProvisions >= 1 ? 'quick' : 'none';
        } else if (this.plan.rationTier === 'quick') {
          this.plan.rationTier = preview.availableProvisions >= 2 ? 'standard' : 'none';
        }
        this.render();
      });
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
      const preSnap = calculateCampPreview(this.state, this.plan);
      const startDay = this.state.day;
      const startHours = this.state.time.timeHours;
      const res = beginCampNight(this.state, this.plan);
      if (!res.ok) {
        EventBus.emit('toast:show', { text: res.error ?? 'Cannot camp right now.', tone: 'blight' });
        return;
      }
      this.runCampfireTransitionOverlay(res, startDay, startHours, preSnap.totalHours, preSnap.durationMode);
    });
  }

  public destroy(): void {
    this.clearOverlayTimers();
    this.setOverlayActive(false);
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
