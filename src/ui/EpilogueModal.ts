import type { AudioManager } from '../core/AudioManager.ts';
import {
  canLoadSafeCheckpoint,
  evaluateFallenReport,
  type EpilogueReport,
  type FallenReport,
} from '../core/EpilogueSystem.ts';
import { EventBus } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { getEpilogueBannerUrl } from '../data/combatArtSlots.ts';
import { FALLEN_SLIDE } from '../data/story52Data.ts';

export class EpilogueModal {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly audio?: AudioManager;
  private readonly backdropEl: HTMLElement;
  private readonly modalEl: HTMLElement;

  private isOpen = false;
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState, audio?: AudioManager) {
    this.root = root;
    this.state = state;
    this.audio = audio;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'epilogue-modal-backdrop';
    this.backdropEl.className = 'pause-modal-backdrop hidden';
    this.backdropEl.setAttribute('role', 'presentation');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'epilogue-modal';
    this.modalEl.className = 'epilogue-modal bb-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-labelledby', 'epilogue-modal-title');
    this.backdropEl.appendChild(this.modalEl);
    this.root.appendChild(this.backdropEl);

    this.bindEvents();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  private bindEvents(): void {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.backdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }

    this.unsubs.push(
      EventBus.on('epilogue:open', (report) => this.openVictory(report)),
      EventBus.on('epilogue:close', () => this.close()),
      EventBus.on('campaign:failed', () => this.openFallen(evaluateFallenReport(this.state))),
      EventBus.on('save:load', () => {
        if (this.isOpen) this.close();
      }),
      EventBus.on('save:new', () => {
        if (this.isOpen) this.close();
      })
    );
  }

  private openCommon(): void {
    EventBus.emit('camp:close', undefined);
    EventBus.emit('village:close', undefined);
    EventBus.emit('map:close', undefined);
    EventBus.emit('recruit:close', undefined);
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    this.state.setModalOpen(true, false);
  }

  public close(): void {
    this.audio?.stopStoryVoiceover();
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdropEl.classList.add('hidden');
    this.state.setModalOpen(false, false);
  }

  public openVictory(report: EpilogueReport): void {
    this.openCommon();
    EventBus.emit('combat:sfx', 'victory');
    this.modalEl.className = `epilogue-modal bb-modal ep-tier-${report.tier}`;

    const bannerUrl = getEpilogueBannerUrl(report.bannerSlot);
    const bannerHtml = bannerUrl
      ? `<div class="ep-banner-frame"><img src="${bannerUrl}" alt="${report.title}" /></div>`
      : '';

    const chronicleHtml = report.chronicle.map((p) => `<p class="ep-para">${p}</p>`).join('');
    const crewHtml = report.crew
      .map(
        (m) => `
          <div class="ep-crew-card">
            <img class="ep-crew-portrait" src="${m.portraitPath}" alt="${m.name}" />
            <div class="ep-crew-info">
              <div class="ep-crew-name">${m.name}</div>
              <div class="ep-crew-sub">${m.title} · Lv.${m.level}</div>
            </div>
          </div>
        `
      )
      .join('');

    const containText = report.ledger.leadLinedShielded ? 'Lead-Lined Vault' : 'Emergency Quarantine';

    this.modalEl.innerHTML = `
      ${bannerHtml}
      <div class="ep-head">
        <div class="ep-eyebrow">${report.eyebrow}</div>
        <h2 class="ep-title bb-modal-title" id="epilogue-modal-title">${report.title}</h2>
        <div class="ep-subtitle">${report.subtitle}</div>
      </div>
      <div class="bb-divider"></div>

      <div class="ep-chronicle">${chronicleHtml}</div>

      <div class="ep-ledger-grid">
        <div class="ep-stat"><span class="ep-stat-lbl">Days Elapsed</span><strong>Day ${report.ledger.daysElapsed}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Final Blight Creep</span><strong>${report.ledger.finalBlightCreep}%</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Blight Lairs</span><strong>${report.ledger.lairsCleared}/${report.ledger.lairsTotal}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Crew Roster</span><strong>${report.ledger.specialistsRecruited}/${report.ledger.specialistsTotal}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Ashenford Rebuilt</span><strong>${report.ledger.facilitiesRebuilt}/${report.ledger.facilitiesTotal}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Core Containment</span><strong>${containText}</strong></div>
      </div>

      <div class="ep-crew-grid">${crewHtml}</div>

      <div class="ep-footer">
        <button type="button" class="bb-btn-primary ep-btn" id="btn-epilogue-continue">CONTINUE ROAMING</button>
        <button type="button" class="bb-btn ep-btn" id="btn-epilogue-new">NEW EXPEDITION</button>
      </div>
    `;

    this.modalEl.querySelector('#btn-epilogue-continue')?.addEventListener('click', () => {
      this.close();
      EventBus.emit('toast:show', {
        text: 'Ashenford stands secure — Daily Blight Creep halted. Roam freely or start a New Expedition anytime.',
        tone: 'amber',
      });
    });

    this.modalEl.querySelector('#btn-epilogue-new')?.addEventListener('click', () => {
      this.close();
      EventBus.emit('save:new', undefined);
    });
  }

  public openFallen(report: FallenReport): void {
    this.openCommon();
    EventBus.emit('combat:sfx', 'defeat');
    this.audio?.playStoryVoiceover(FALLEN_SLIDE.audioUrl);
    this.modalEl.className = 'epilogue-modal bb-modal ep-fallen-theme';

    const bannerUrl = getEpilogueBannerUrl(report.bannerSlot);
    const bannerHtml = bannerUrl
      ? `<div class="ep-banner-frame ep-banner-fallen"><img src="${bannerUrl}" alt="${report.title}" /></div>`
      : '';

    const checkpoint = canLoadSafeCheckpoint();
    const crewHtml = report.crew
      .map(
        (m) => `
          <div class="ep-crew-card fallen">
            <img class="ep-crew-portrait" src="${m.portraitPath}" alt="${m.name}" />
            <div class="ep-crew-info">
              <div class="ep-crew-name">${m.name}</div>
              <div class="ep-crew-sub">${m.title} · Lv.${m.level}</div>
            </div>
          </div>
        `
      )
      .join('');

    this.modalEl.innerHTML = `
      ${bannerHtml}
      <div class="ep-head">
        <div class="ep-eyebrow fallen">${report.eyebrow}</div>
        <h2 class="ep-title bb-modal-title fallen" id="epilogue-modal-title">${report.title}</h2>
        <div class="ep-subtitle">${report.subtitle}</div>
      </div>
      <div class="bb-divider"></div>

      <div class="ep-chronicle">
        <p class="ep-fallen-quote">${FALLEN_SLIDE.subtitle}</p>
        <p class="ep-para">${report.summary}</p>
      </div>

      <div class="ep-ledger-grid four-col">
        <div class="ep-stat"><span class="ep-stat-lbl">Days Survived</span><strong>Day ${report.daysSurvived}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Zones Reached</span><strong>Zone ${report.zonesReached}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Lairs Cleared</span><strong>${report.lairsCleared}/${report.lairsTotal}</strong></div>
        <div class="ep-stat"><span class="ep-stat-lbl">Final Creep</span><strong class="fallen-val">100%</strong></div>
      </div>

      <div class="ep-crew-grid">${crewHtml}</div>

      ${
        checkpoint.canLoad
          ? ''
          : `<div class="ep-safe-note" id="ep-safe-note">${checkpoint.reason ?? 'No safe checkpoint below 100% Creep'}</div>`
      }

      <div class="ep-footer">
        <button
          type="button"
          class="bb-btn ep-btn"
          id="btn-fallen-load"
          ${checkpoint.canLoad ? '' : `disabled title="${checkpoint.reason ?? 'No safe checkpoint below 100% Creep'}"`}
        >LOAD LAST SAVE</button>
        <button type="button" class="bb-btn-danger ep-btn" id="btn-fallen-new">NEW EXPEDITION</button>
      </div>
    `;

    this.modalEl.querySelector('#btn-fallen-load')?.addEventListener('click', () => {
      const check = canLoadSafeCheckpoint();
      if (!check.canLoad) return;
      this.close();
      EventBus.emit('save:load', undefined);
    });

    this.modalEl.querySelector('#btn-fallen-new')?.addEventListener('click', () => {
      this.close();
      EventBus.emit('save:new', undefined);
    });
  }

  public destroy(): void {
    this.audio?.stopStoryVoiceover();
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
