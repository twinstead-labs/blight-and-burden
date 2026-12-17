import { EventBus, type FacilityBadgeScreenItem, type FpsPayload, type LoadingProgressPayload, type ToastPayload, type WorldHoverPayload } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { getXpToNextLevel } from '../data/combatData.ts';

const SUN_SVG =
  '<svg class="clock-ico sun" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3.2" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

const MOON_SVG =
  '<svg class="clock-ico moon" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M12.8 10.6A5.2 5.2 0 0 1 5.4 3.2a5.3 5.3 0 1 0 7.4 7.4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

const ICON_PACK =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="4" y="6" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M7 6V4.5a3 3 0 0 1 6 0V6M4 10h12" stroke="currentColor" stroke-width="1.4"/></svg>';

const ICON_CAMP =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.2c1.8 2.4 3.5 4.2 3.5 6.8a3.5 3.5 0 1 1-7 0c0-1.6.9-3.1 1.7-4.2.5.9 1.2 1.4 1.8 1.4 0-1.6 0-2.8 0-4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 16.5l10-1.8M5 14.7l10 1.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

const ICON_MAP =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 5.2 8 3.5l4 1.7 4.5-1.7v11.3L12 16.5l-4-1.7-4.5 1.7V5.2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 3.5v11.3M12 5.2v11.3" stroke="currentColor" stroke-width="1.3"/></svg>';

const ICON_TRANSPORT =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 12.5h11l1.8-4.5H5.2L3 12.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6.2" cy="15.2" r="1.8" stroke="currentColor" stroke-width="1.4"/><circle cx="13.2" cy="15.2" r="1.8" stroke="currentColor" stroke-width="1.4"/></svg>';

const ICON_GEAR =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>';

const SVG_WALL_SHIELD =
  '<svg class="vm-wall-shield" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2 4 5.5v6.2c0 5 3.4 9.1 8 10.6 4.6-1.5 8-5.6 8-10.6V5.5L12 2.2Z" fill="#e6c88a" stroke="#6c522c" stroke-width="1.4"/><path d="M12 5.4v13.2M7.2 9.5h9.6" stroke="#2c2214" stroke-width="1.6" stroke-linecap="round"/></svg>';

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;

  private clockIconEl!: HTMLElement;
  private clockTextEl!: HTMLElement;
  private zoneEl!: HTMLElement;
  private gateEl!: HTMLElement;
  private creepEl!: HTMLElement;
  private silverEl!: HTMLElement;
  private provEl!: HTMLElement;
  private vpEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private topBandEl!: HTMLElement;
  private bottomBandEl!: HTMLElement;
  private facilityLayerEl!: HTMLElement;
  private facilityBadgeEls = new Map<string, HTMLElement>();

  private drawerEl!: HTMLElement;
  private drawerToggleBtn!: HTMLButtonElement;
  private partyListEl!: HTMLElement;
  private stripListEl!: HTMLElement;
  private companionsCollapsed = true;

  private transportBtn!: HTMLButtonElement;
  private invBtn!: HTMLButtonElement;
  private campBtn!: HTMLButtonElement;
  private mapBtn!: HTMLButtonElement;
  private settingsBtn!: HTMLButtonElement;
  private savedChipEl!: HTMLElement;
  private pauseBackdropEl!: HTMLElement;
  private pauseSaveStatusEl!: HTMLElement;
  private pauseNewBtn!: HTMLButtonElement;
  private pauseMuteBtn!: HTMLButtonElement;
  private pauseVolumeInput!: HTMLInputElement;
  private pauseVolumeValEl!: HTMLElement;
  private pauseGfxBtn!: HTMLButtonElement;
  private hudHiddenForQa = false;
  private scoutBackdropEl!: HTMLElement;
  private scoutTitleEl!: HTMLElement;
  private scoutBodyEl!: HTMLElement;
  private coreBadgeEl!: HTMLElement;
  private pendingScoutGatekeeper: 'z1' | 'z2' | null = null;
  private pendingScoutFinalBoss = false;
  private inCombat = false;
  private saveNewArmed = false;
  private savedChipTimer?: number;
  private toastEl!: HTMLElement;
  private hoverBadgeEl!: HTMLElement;

  private toastTimer?: number;
  private lastHoverPaintMs = 0;
  private lastHoverLeft = '';
  private lastHoverTop = '';
  private lastFpsLabel = '';
  private lastFpsClass = '';
  private renderedPartySig = '';
  private crewEls: Array<{
    hp: HTMLElement;
    sust: HTMLElement;
    stam: HTMLElement;
    xp: HTMLElement;
    miniHp: HTMLElement;
    miniStam: HTMLElement;
    lvl: HTMLElement;
    lastHpPct?: string;
    lastSustPct?: string;
    lastStamPct?: string;
    lastXpPct?: string;
  }> = [];

  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;
    this.renderShell();
    this.bindEvents();
    this.sync();
    this.showToast({ text: 'Click ground or hold WASD (+Shift Sprint) · [Z] Reset Camera · [P/Esc] Pause & Settings', tone: 'amber' });
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="facility-badges-layer" id="facility-badges-layer"></div>

      <div class="hud-loading" id="hud-loading">Loading Expedition… 0%</div>

      <div class="hud-top-band">
        <div class="hud-companions bb-hud-strip collapsed" id="hud-companions">
          <div class="companions-bar">
            <div class="party-mini-strip" id="hud-party-strip"></div>
            <button type="button" class="drawer-header bb-btn" id="btn-companions-toggle" title="Expand / Collapse Companions">
              <span class="drawer-title">Crew</span>
              <span class="drawer-arrow" id="companions-arrow">▸</span>
            </button>
          </div>
          <div class="party-list" id="hud-party"></div>
        </div>

        <div class="hud-pill hud-center-pill bb-hud-strip" id="hud-ribbon">
          <span class="clock-chip">
            <span id="hud-clock-icon">${SUN_SVG}</span>
            <strong id="hud-clock-text">Day 1 · 08:30 · Morning</strong>
          </span>
          <span class="hud-div"></span>
          <span class="hud-zone" id="hud-zone"></span>
          <span class="hud-gate" id="hud-gate-dist"></span>
        </div>

        <div class="hud-pill hud-stats-pill bb-hud-strip" id="hud-stats-pill">
          <span class="hud-stat blight">Blight <strong id="hud-creep">0%</strong></span>
          <span class="hud-div"></span>
          <span class="hud-stat amber"><strong id="hud-silver">15</strong>s</span>
          <span class="hud-div"></span>
          <span class="hud-stat"><strong id="hud-prov">4</strong>p</span>
          <span class="hud-div"></span>
          <span class="hud-stat vp">VP <strong id="hud-vp">6/6</strong></span>
          <span class="saved-chip bb-badge hidden" id="hud-core-badge"></span>
          <span class="hud-div"></span>
          <span class="saved-chip bb-badge hidden" id="hud-saved-chip">Saved ✓</span>
          <button type="button" class="settings-gear-btn bb-btn" id="btn-settings" title="Pause &amp; Settings [Esc]">${ICON_GEAR}</button>
        </div>
      </div>

      <div class="hud-bottom-band">
        <span class="perf-pill bb-badge" id="hud-fps">60 FPS</span>
        <div class="hud-toast bb-hud-strip" id="hud-toast"></div>
        <div class="dock-cluster">
          <div class="action-dock bb-hud-strip">
            <button type="button" class="icon-btn bb-btn accent" id="btn-inventory" title="Grid Inventory [I]">
              ${ICON_PACK}<span class="key-tag">I</span>
            </button>
            <button type="button" class="icon-btn bb-btn accent" id="btn-camp" title="Make Camp / Town Economy [C]">
              ${ICON_CAMP}<span class="key-tag">C</span>
            </button>
            <button type="button" class="icon-btn bb-btn accent" id="btn-map" title="Tactical World Map [M]">
              ${ICON_MAP}<span class="key-tag">M</span>
            </button>
            <button type="button" class="icon-btn bb-btn accent" id="btn-transport" title="Cycle Transport [T] ([Shift+T] QA)">
              ${ICON_TRANSPORT}<span class="key-tag">T</span>
            </button>
          </div>
        </div>
      </div>

      <div class="pause-modal-backdrop hidden" id="pause-modal-backdrop" role="presentation">
        <div class="pause-modal bb-modal" id="pause-modal" role="dialog" aria-modal="true" aria-labelledby="pause-modal-title">
          <div class="pause-modal-head">
            <h2 class="pause-modal-title" id="pause-modal-title">Expedition Paused</h2>
            <button type="button" class="pause-close-btn bb-btn" id="btn-pause-close" title="Resume [Esc]">×</button>
          </div>

          <div class="pause-actions-col">
            <button type="button" class="pause-btn bb-btn-primary primary" id="btn-pause-resume">Resume Expedition</button>
            <button type="button" class="pause-btn bb-btn" id="btn-pause-save">Save Game</button>
            <button type="button" class="pause-btn bb-btn" id="btn-pause-load">Load Save</button>
            <button type="button" class="pause-btn bb-btn-danger danger" id="btn-pause-new">New Expedition</button>
            <button type="button" class="pause-btn bb-btn" id="btn-pause-prologue">Replay Prologue</button>
            <span class="pause-save-status" id="pause-save-status"></span>
          </div>

          <div class="bb-divider"></div>

          <div class="pause-settings-box">
            <div class="pause-audio-group">
              <div class="pause-setting-row">
                <span class="pause-setting-lbl">Audio</span>
                <button type="button" class="pause-toggle-btn bb-btn" id="btn-pause-mute">On</button>
              </div>
              <div class="pause-vol-row">
                <input type="range" class="pause-vol-slider" id="input-pause-volume" min="0" max="100" step="5" value="100" aria-label="Master Volume" />
                <span class="pause-vol-val" id="pause-volume-val">100%</span>
              </div>
            </div>
            <div class="pause-setting-row">
              <span class="pause-setting-lbl">Graphic</span>
              <button type="button" class="pause-toggle-btn bb-btn" id="btn-pause-gfx">High</button>
            </div>
          </div>

          <div class="pause-controls-footer">
            <div>Q/E or RMB: Orbit · Z: Reset Camera</div>
            <div>I/C/M/T: Menus · P/Esc: Pause</div>
          </div>
        </div>
      </div>

      <div class="scout-warning-backdrop hidden" id="scout-warning-backdrop" role="presentation">
        <div class="scout-warning-modal bb-modal" role="dialog" aria-modal="true" aria-labelledby="scout-warning-title">
          <button type="button" class="pause-close-btn bb-btn sb-close-btn" id="btn-scout-close" title="Fall Back [Esc]">×</button>
          <div class="sb-crest">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true">
              <path d="M5 19 19 5M5 5l14 14" stroke-opacity="0.65"/>
              <path d="M12 3a6 6 0 0 0-6 6c0 2.1 1.1 3.7 2.2 4.6V16h7.6v-2.4C16.9 12.7 18 11.1 18 9a6 6 0 0 0-6-6Z" fill="#1e1518"/>
              <circle cx="9.8" cy="9.2" r="1" fill="currentColor"/><circle cx="14.2" cy="9.2" r="1" fill="currentColor"/>
            </svg>
            <span class="sb-eyebrow" id="scout-eyebrow">SCOUT BRIEFING · GATEKEEPER AHEAD</span>
          </div>
          <h2 class="scout-warning-title" id="scout-warning-title">The Mire-Tusk Sovereign</h2>
          <div class="sb-divider bb-divider"></div>
          <div class="sb-threat-card" id="scout-threat-card">
            <div class="sb-threat-row">
              <span>Boss Threat</span>
              <strong id="scout-boss-lv">Lv.3</strong>
            </div>
            <div class="sb-threat-track"><div class="sb-threat-fill" id="scout-threat-fill"></div></div>
            <div class="sb-threat-row sub">
              <span>Party Avg Level</span>
              <strong id="scout-party-lv">Lv.1.0</strong>
            </div>
          </div>
          <div class="sb-containment-banner hidden" id="scout-containment-banner"></div>
          <div class="sb-underlevel-warn hidden" id="scout-underlevel-warn"></div>
          <p class="scout-warning-body" id="scout-warning-body"></p>
          <div class="scout-warning-actions">
            <button type="button" class="scout-engage-btn bb-btn-danger" id="btn-scout-engage">Engage Boss</button>
            <button type="button" class="scout-fallback-btn bb-btn" id="btn-scout-fallback">Fall Back</button>
          </div>
        </div>
      </div>

      <div class="tile-hover-badge bb-tooltip" id="tile-hover-badge"></div>
    `;

    this.clockIconEl = this.root.querySelector('#hud-clock-icon')!;
    this.clockTextEl = this.root.querySelector('#hud-clock-text')!;
    this.zoneEl = this.root.querySelector('#hud-zone')!;
    this.gateEl = this.root.querySelector('#hud-gate-dist')!;
    this.creepEl = this.root.querySelector('#hud-creep')!;
    this.silverEl = this.root.querySelector('#hud-silver')!;
    this.provEl = this.root.querySelector('#hud-prov')!;
    this.vpEl = this.root.querySelector('#hud-vp')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.loadingEl = this.root.querySelector('#hud-loading')!;
    this.topBandEl = this.root.querySelector('.hud-top-band')!;
    this.bottomBandEl = this.root.querySelector('.hud-bottom-band')!;
    this.facilityLayerEl = this.root.querySelector('#facility-badges-layer')!;

    this.drawerEl = this.root.querySelector('#hud-companions')!;
    this.drawerToggleBtn = this.root.querySelector('#btn-companions-toggle')!;
    this.partyListEl = this.root.querySelector('#hud-party')!;
    this.stripListEl = this.root.querySelector('#hud-party-strip')!;
    this.transportBtn = this.root.querySelector('#btn-transport')!;
    this.invBtn = this.root.querySelector('#btn-inventory')!;
    this.campBtn = this.root.querySelector('#btn-camp')!;
    this.mapBtn = this.root.querySelector('#btn-map')!;
    this.settingsBtn = this.root.querySelector('#btn-settings')!;
    this.coreBadgeEl = this.root.querySelector('#hud-core-badge')!;
    this.savedChipEl = this.root.querySelector('#hud-saved-chip')!;
    this.pauseBackdropEl = this.root.querySelector('#pause-modal-backdrop')!;
    this.pauseSaveStatusEl = this.root.querySelector('#pause-save-status')!;
    this.pauseNewBtn = this.root.querySelector('#btn-pause-new')!;
    this.pauseMuteBtn = this.root.querySelector('#btn-pause-mute')!;
    this.pauseVolumeInput = this.root.querySelector('#input-pause-volume')!;
    this.pauseVolumeValEl = this.root.querySelector('#pause-volume-val')!;
    this.pauseGfxBtn = this.root.querySelector('#btn-pause-gfx')!;
    this.scoutBackdropEl = this.root.querySelector('#scout-warning-backdrop')!;
    this.scoutTitleEl = this.root.querySelector('#scout-warning-title')!;
    this.scoutBodyEl = this.root.querySelector('#scout-warning-body')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.hoverBadgeEl = this.root.querySelector('#tile-hover-badge')!;

    this.rebuildPartyDom();

    this.drawerToggleBtn.addEventListener('click', () => {
      this.companionsCollapsed = !this.companionsCollapsed;
      this.drawerEl.classList.toggle('collapsed', this.companionsCollapsed);
      const arrow = this.drawerToggleBtn.querySelector('#companions-arrow');
      if (arrow) arrow.textContent = this.companionsCollapsed ? '▸' : '▾';
    });

    this.transportBtn.addEventListener('click', (e) => {
      this.state.cycleTransport(e.shiftKey);
    });

    this.invBtn.addEventListener('click', () => {
      EventBus.emit('inventory:toggle', undefined);
    });

    this.campBtn.addEventListener('click', () => {
      EventBus.emit('camp:open', undefined);
    });

    this.mapBtn.addEventListener('click', () => {
      EventBus.emit('map:toggle', undefined);
    });

    this.settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pauseOpen = !this.pauseBackdropEl.classList.contains('hidden');
      this.setPauseModalOpen(!pauseOpen);
    });

    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.pauseBackdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }

    this.pauseBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.pauseBackdropEl) {
        this.setPauseModalOpen(false);
      }
    });

    this.root.querySelector('#btn-pause-close')?.addEventListener('click', () => {
      this.setPauseModalOpen(false);
    });

    this.root.querySelector('#btn-pause-resume')?.addEventListener('click', () => {
      this.setPauseModalOpen(false);
    });

    this.root.querySelector('#btn-pause-save')?.addEventListener('click', () => {
      EventBus.emit('save:request', 'Manual Save');
      this.pauseSaveStatusEl.textContent = 'Saved ✓';
    });

    this.root.querySelector('#btn-pause-load')?.addEventListener('click', () => {
      this.setPauseModalOpen(false);
      EventBus.emit('save:load', undefined);
    });

    this.pauseNewBtn.addEventListener('click', () => {
      if (!this.saveNewArmed) {
        this.saveNewArmed = true;
        this.pauseNewBtn.textContent = 'Confirm Reset?';
        return;
      }
      this.saveNewArmed = false;
      this.pauseNewBtn.textContent = 'New Expedition';
      this.setPauseModalOpen(false);
      EventBus.emit('save:new', undefined);
    });

    this.root.querySelector('#btn-pause-prologue')?.addEventListener('click', () => {
      this.setPauseModalOpen(false);
      EventBus.emit('story:play-prologue', undefined);
    });

    this.pauseMuteBtn.addEventListener('click', () => {
      this.state.toggleMute();
    });

    this.pauseVolumeInput.addEventListener('input', () => {
      const pct = Number(this.pauseVolumeInput.value);
      this.state.setMasterVolume(pct / 100);
    });

    this.pauseGfxBtn.addEventListener('click', () => {
      this.state.toggleGfxQuality();
    });

    this.root.querySelectorAll<HTMLButtonElement>('.icon-btn[data-stub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = btn.dataset.stub;
        if (msg) this.showToast({ text: msg, tone: 'info' });
      });
    });

    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.scoutBackdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }

    const closeScoutFallback = () => {
      const gk = this.pendingScoutGatekeeper;
      const isFinal = this.pendingScoutFinalBoss;
      this.pendingScoutGatekeeper = null;
      this.pendingScoutFinalBoss = false;
      this.scoutBackdropEl.classList.add('hidden');
      this.state.setModalOpen(false, false);
      if (gk || isFinal) EventBus.emit('combat:scout-decision', { engage: false, gatekeeperId: gk ?? undefined, isFinalBoss: isFinal });
    };

    this.scoutBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.scoutBackdropEl) closeScoutFallback();
    });

    this.root.querySelector('#btn-scout-close')?.addEventListener('click', closeScoutFallback);

    this.root.querySelector('#btn-scout-engage')?.addEventListener('click', () => {
      const gk = this.pendingScoutGatekeeper;
      const isFinal = this.pendingScoutFinalBoss;
      this.pendingScoutGatekeeper = null;
      this.pendingScoutFinalBoss = false;
      this.scoutBackdropEl.classList.add('hidden');
      this.state.setModalOpen(false, false);
      if (gk || isFinal) EventBus.emit('combat:scout-decision', { engage: true, gatekeeperId: gk ?? undefined, isFinalBoss: isFinal });
    });

    this.root.querySelector('#btn-scout-fallback')?.addEventListener('click', closeScoutFallback);
  }

  private setPauseModalOpen(open: boolean): void {
    this.saveNewArmed = false;
    this.pauseNewBtn.textContent = 'New Expedition';
    this.pauseSaveStatusEl.textContent = '';
    if (open) {
      EventBus.emit('camp:close', undefined);
      EventBus.emit('village:close', undefined);
      EventBus.emit('map:close', undefined);
      EventBus.emit('recruit:close', undefined);
      const invEl = this.root.querySelector('#inventory-drawer');
      if (invEl && !invEl.classList.contains('hidden')) {
        EventBus.emit('inventory:toggle', undefined);
      }
    }
    this.pauseBackdropEl.classList.toggle('hidden', !open);
    this.state.setModalOpen(open, true);
    if (open) {
      this.hideHoverBadge();
      this.syncPauseModalControls();
    }
  }

  private syncPauseModalControls(): void {
    const muted = this.state.muted;
    this.pauseMuteBtn.textContent = muted ? 'Muted' : 'On';
    this.pauseMuteBtn.className = muted ? 'pause-toggle-btn bb-btn off' : 'pause-toggle-btn bb-btn';

    const volPct = Math.round(this.state.masterVolume * 100);
    if (this.pauseVolumeInput.value !== String(volPct)) {
      this.pauseVolumeInput.value = String(volPct);
    }
    this.pauseVolumeValEl.textContent = `${volPct}%`;

    const isHigh = this.state.gfxQuality === 'high';
    this.pauseGfxBtn.textContent = isHigh ? 'High' : 'Low';
    this.pauseGfxBtn.className = isHigh ? 'pause-toggle-btn bb-btn' : 'pause-toggle-btn bb-btn low';
  }

  private bindEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (this.inCombat || this.state.isCutsceneActive || this.state.wasCutsceneEscapeJustConsumed()) return;
      const k = e.key.toLowerCase();
      const targetEl = e.target as HTMLElement | null;
      const typing = Boolean(targetEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetEl.tagName));
      const campEl = this.root.querySelector<HTMLElement>('#camp-modal-backdrop');
      const epilogueEl = this.root.querySelector<HTMLElement>('#epilogue-modal-backdrop');
      const epilogueOpen = Boolean(epilogueEl && !epilogueEl.classList.contains('hidden'));
      const campOverlayActive = campEl?.dataset.overlayActive === '1';

      if (epilogueOpen) return;

      if (k === 'escape') {
        e.preventDefault();
        if (campOverlayActive) return;
        if (!this.pauseBackdropEl.classList.contains('hidden')) {
          this.setPauseModalOpen(false);
          return;
        }
        const mapEl = this.root.querySelector('#world-map-backdrop');
        if (mapEl && !mapEl.classList.contains('hidden')) {
          EventBus.emit('map:close', undefined);
          return;
        }
        if (campEl && !campEl.classList.contains('hidden')) {
          EventBus.emit('camp:close', undefined);
          return;
        }
        const villageEl = this.root.querySelector('#village-modal-backdrop');
        if (villageEl && !villageEl.classList.contains('hidden')) {
          EventBus.emit('village:close', undefined);
          return;
        }
        const invEl = this.root.querySelector('#inventory-drawer');
        if (invEl && !invEl.classList.contains('hidden')) {
          EventBus.emit('inventory:toggle', undefined);
          return;
        }
        const recruitEl = this.root.querySelector('#recruit-modal-backdrop');
        if (recruitEl && !recruitEl.classList.contains('hidden')) {
          EventBus.emit('recruit:close', undefined);
          return;
        }
        if (!this.scoutBackdropEl.classList.contains('hidden')) {
          this.root.querySelector<HTMLButtonElement>('#btn-scout-fallback')?.click();
          return;
        }
        this.setPauseModalOpen(true);
        return;
      }

      if (typing) return;
      if (campOverlayActive) return;

      if (e.altKey && k === 'h') {
        e.preventDefault();
        this.hudHiddenForQa = !this.hudHiddenForQa;
        document.body.classList.toggle('qa-no-hud', this.hudHiddenForQa);
        this.topBandEl.classList.toggle('hidden', this.hudHiddenForQa);
        this.bottomBandEl.classList.toggle('hidden', this.hudHiddenForQa);
        this.facilityLayerEl.classList.toggle('hidden', this.hudHiddenForQa);
        this.fpsEl.classList.toggle('hidden', this.hudHiddenForQa);
        this.toastEl.classList.toggle('hidden', this.hudHiddenForQa);
        this.savedChipEl.classList.toggle('hidden', this.hudHiddenForQa);
        if (this.hudHiddenForQa) this.hideHoverBadge();
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && k === 'p') {
        if (!this.pauseBackdropEl.classList.contains('hidden')) {
          this.setPauseModalOpen(false);
          return;
        }
        if (!this.state.isModalOpen && this.scoutBackdropEl.classList.contains('hidden')) {
          this.setPauseModalOpen(true);
        }
        return;
      }

      if (k === 'm') {
        const mapEl = this.root.querySelector('#world-map-backdrop');
        if (mapEl && !mapEl.classList.contains('hidden')) {
          EventBus.emit('map:close', undefined);
          return;
        }
      }
      if (k === 'c' && campEl && !campEl.classList.contains('hidden')) {
        EventBus.emit('camp:close', undefined);
        return;
      }
      if (k === 'i') {
        const invEl = this.root.querySelector('#inventory-drawer');
        if (invEl && !invEl.classList.contains('hidden')) {
          EventBus.emit('inventory:toggle', undefined);
          return;
        }
      }

      if (this.state.isModalOpen) return;

      if (k === 'i') EventBus.emit('inventory:toggle', undefined);
      else if (k === 'c') EventBus.emit('camp:open', undefined);
      else if (k === 'm') EventBus.emit('map:toggle', undefined);
      else if (e.code === 'Space') {
        e.preventDefault();
        EventBus.emit('interact:trigger', undefined);
      } else if (k === 'v') this.state.toggleMute();
    };
    window.addEventListener('keydown', onKeyDown);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      EventBus.on('state:changed', () => this.sync()),
      EventBus.on('save:indicator', (reason) => {
        this.savedChipEl.textContent = reason === 'Manual Save' ? 'Saved ✓' : 'Auto-Saved';
        this.savedChipEl.classList.remove('hidden');
        if (this.savedChipTimer !== undefined) window.clearTimeout(this.savedChipTimer);
        this.savedChipTimer = window.setTimeout(() => this.savedChipEl.classList.add('hidden'), 1900);
      }),
      EventBus.on('world:hover', (payload) => this.showHoverBadge(payload)),
      EventBus.on('world:leave', () => this.hideHoverBadge()),
      EventBus.on('perf:fps', (fps) => this.updateFps(fps)),
      EventBus.on('loading:progress', (p) => this.updateLoading(p)),
      EventBus.on('village:badges', (badges) => this.updateFacilityBadges(badges)),
      EventBus.on('toast:show', (toast) => this.showToast(toast)),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        if (this.state.isModalOpen) this.setPauseModalOpen(false);
        this.scoutBackdropEl.classList.add('hidden');
        this.hideHoverBadge();
        this.topBandEl.classList.add('hidden');
        this.bottomBandEl.classList.add('hidden');
        this.facilityLayerEl.classList.add('hidden');
      }),
      EventBus.on('combat:ended', () => {
        this.inCombat = false;
        this.topBandEl.classList.remove('hidden');
        this.bottomBandEl.classList.remove('hidden');
        this.facilityLayerEl.classList.remove('hidden');
        this.sync();
      }),
      EventBus.on('combat:scout-warning', (payload) => {
        this.pendingScoutGatekeeper = payload.gatekeeperId ?? null;
        this.pendingScoutFinalBoss = Boolean(payload.isFinalBoss);
        this.scoutTitleEl.textContent = payload.bossName.toUpperCase();
        const eyebrowEl = this.root.querySelector('#scout-eyebrow');
        if (eyebrowEl) {
          eyebrowEl.textContent = payload.isFinalBoss
            ? 'SCOUT BRIEFING · NORTH BOSS CRATER'
            : 'SCOUT BRIEFING · GATEKEEPER AHEAD';
        }
        const bossLvEl = this.root.querySelector('#scout-boss-lv');
        const partyLvEl = this.root.querySelector('#scout-party-lv');
        const fillEl = this.root.querySelector<HTMLElement>('#scout-threat-fill');
        const cardEl = this.root.querySelector<HTMLElement>('#scout-threat-card');
        if (bossLvEl) bossLvEl.textContent = `Recommended Lv.${payload.recommendedLevel}`;
        if (partyLvEl) partyLvEl.textContent = `Lv.${payload.partyAvgLevel.toFixed(1)}`;
        const ratio = Math.min(100, Math.max(12, Math.round((payload.partyAvgLevel / Math.max(1, payload.recommendedLevel)) * 100)));
        const tierCls =
          payload.partyAvgLevel + 0.9 < payload.recommendedLevel
            ? 'danger'
            : payload.partyAvgLevel < payload.recommendedLevel
              ? 'caution'
              : 'ready';
        if (fillEl) {
          fillEl.style.width = `${ratio}%`;
          fillEl.className = `sb-threat-fill ${tierCls}`;
        }
        if (cardEl) cardEl.className = `sb-threat-card ${tierCls}`;
        const containEl = this.root.querySelector<HTMLElement>('#scout-containment-banner');
        if (containEl) {
          if (payload.isFinalBoss) {
            containEl.textContent = payload.leadLinedReady
              ? '✓ Lead-Lined Containment Bay Ready — Blight Core Will Be Shielded'
              : '⚠ No Lead-Lined Partition — Extracting the Blight Core Will Radiate Your Caravan';
            containEl.className = `sb-containment-banner ${payload.leadLinedReady ? 'ready' : 'warn'}`;
          } else {
            containEl.textContent = '';
            containEl.className = 'sb-containment-banner hidden';
          }
        }
        const nextZone = payload.zone + 1;
        this.scoutBodyEl.textContent = payload.isFinalBoss
          ? 'The Hollowed Progenitor guards the leaking crater heart. Slaying it secures the 2×2 Sealed Blight Core and reduces Village Blight Creep by 15%.'
          : `Seals the northern canyon choke into Zone ${nextZone}. Slaying this guardian unseals the road north and reduces Village Blight Creep by 12%.`;
        const warnEl = this.root.querySelector<HTMLElement>('#scout-underlevel-warn');
        if (warnEl) {
          const gap = payload.recommendedLevel - payload.partyAvgLevel;
          if (gap >= 1.5) {
            warnEl.textContent = '⚠ UNDER-LEVELED PENALTY: -35% DMG Dealt · +30% DMG Taken (Clear Blight Lairs & Patrols first)';
            warnEl.classList.remove('hidden');
          } else {
            warnEl.textContent = '';
            warnEl.classList.add('hidden');
          }
        }
        this.scoutBackdropEl.classList.remove('hidden');
        this.hideHoverBadge();
        this.state.setModalOpen(true, false);
      })
    );
  }

  private updateLoading(p: LoadingProgressPayload): void {
    const bootStatus = document.getElementById('boot-status');
    const bootFill = document.getElementById('boot-progress-fill');
    if (p.done) {
      this.loadingEl.classList.add('done');
      if (bootStatus) bootStatus.textContent = 'Expedition Ready · 100%';
      if (bootFill) bootFill.style.width = '100%';
      return;
    }
    const pct = p.total > 0 ? Math.min(99, Math.round((p.loaded / p.total) * 100)) : 0;
    this.loadingEl.textContent = `Loading Expedition… ${pct}%`;
    if (bootStatus) bootStatus.textContent = `Preparing Expedition… ${pct}%`;
    if (bootFill) bootFill.style.width = `${pct}%`;
  }

  private updateFacilityBadges(badges: FacilityBadgeScreenItem[]): void {
    if (this.hudHiddenForQa) {
      if (!this.facilityLayerEl.classList.contains('hidden')) {
        this.facilityLayerEl.classList.add('hidden');
      }
      for (const el of this.facilityBadgeEls.values()) {
        if (el.style.display !== 'none') el.style.display = 'none';
      }
      return;
    }
    for (const b of badges) {
      let el = this.facilityBadgeEls.get(b.id);
      if (!el) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'facility-badge';
        btn.dataset.facilityId = b.id;
        btn.title = `Open ${b.label}`;
        btn.addEventListener('pointerdown', (e) => e.stopPropagation());
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          EventBus.emit('village:open', b.id);
        });
        this.facilityLayerEl.appendChild(btn);
        this.facilityBadgeEls.set(b.id, btn);
        el = btn;
      }
      if (!b.visible) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.dataset.lastLabel !== b.label) {
        el.dataset.lastLabel = b.label;
        if (b.id === 'wall') {
          el.innerHTML = `${SVG_WALL_SHIELD}<span>${b.label.replace(/^🛡\s*/, '')}</span>`;
        } else {
          el.textContent = b.label;
        }
      }
      const nextDisplay = b.id === 'wall' ? 'inline-flex' : 'block';
      if (el.style.display !== nextDisplay) el.style.display = nextDisplay;
      const nextLeft = `${Math.round(b.screenX)}px`;
      const nextTop = `${Math.round(b.screenY)}px`;
      if (el.style.left !== nextLeft) el.style.left = nextLeft;
      if (el.style.top !== nextTop) el.style.top = nextTop;
    }
  }

  private rebuildPartyDom(): void {
    this.renderedPartySig = this.state.party.map((m) => m.id).join(',');
    this.crewEls = [];
    this.partyListEl.innerHTML = '';
    this.stripListEl.innerHTML = '';
    for (const member of this.state.party) {
      const mini = document.createElement('div');
      mini.className = 'mini-crew-chip';
      mini.title = `${member.name} · ${member.title}`;
      mini.innerHTML = `
        <img class="mini-portrait" src="${member.portraitPath}" alt="${member.name}" />
        <div class="mini-bars">
          <div class="mini-track"><div class="mini-fill hp"></div></div>
          <div class="mini-track"><div class="mini-fill stam"></div></div>
        </div>
      `;
      this.stripListEl.appendChild(mini);

      const row = document.createElement('div');
      row.className = 'crew-row';
      row.innerHTML = `
        <img class="crew-portrait" src="${member.portraitPath}" alt="${member.name}" />
        <div class="crew-meta">
          <div class="crew-head">
            <span class="crew-name">${member.name}</span>
            <span class="crew-lvl">Lv.${member.level}</span>
          </div>
          <div class="bar-row"><span class="bar-lbl">HP</span><div class="bar-track"><div class="bar-fill hp"></div></div></div>
          <div class="bar-row"><span class="bar-lbl">SU</span><div class="bar-track"><div class="bar-fill sust"></div></div></div>
          <div class="bar-row"><span class="bar-lbl">ST</span><div class="bar-track"><div class="bar-fill stam"></div></div></div>
          <div class="bar-row"><span class="bar-lbl">XP</span><div class="bar-track"><div class="bar-fill xp"></div></div></div>
        </div>
      `;
      this.partyListEl.appendChild(row);
      this.crewEls.push({
        hp: row.querySelector('.bar-fill.hp')!,
        sust: row.querySelector('.bar-fill.sust')!,
        stam: row.querySelector('.bar-fill.stam')!,
        xp: row.querySelector('.bar-fill.xp')!,
        miniHp: mini.querySelector('.mini-fill.hp')!,
        miniStam: mini.querySelector('.mini-fill.stam')!,
        lvl: row.querySelector('.crew-lvl')!,
      });
    }
  }

  private sync(): void {
    const partySig = this.state.party.map((m) => m.id).join(',');
    if (partySig !== this.renderedPartySig) {
      this.rebuildPartyDom();
    }
    const isNight = this.state.time.isNight();
    const targetSvg = isNight ? MOON_SVG : SUN_SVG;
    if (this.clockIconEl.dataset.night !== String(isNight)) {
      this.clockIconEl.dataset.night = String(isNight);
      this.clockIconEl.innerHTML = targetSvg;
    }

    const clockText = `Day ${this.state.day} · ${this.state.time.getFormattedTime()} · ${this.state.time.getPhaseLabel()}`;
    if (this.clockTextEl.textContent !== clockText) this.clockTextEl.textContent = clockText;

    const locText = this.state.getLocationPillText();
    if (this.zoneEl.textContent !== locText) this.zoneEl.textContent = locText;

    const meters = this.state.getDistanceToGateMeters();
    const ribbonEl = this.root.querySelector('#hud-ribbon');
    if (this.state.carryingBlightCore && !this.state.campaignCompleted) {
      const gateText = `· HOMEWARD MARCH · Deliver Core to Ashenford (${meters <= 1 ? 'At Gate' : `${meters}m`})`;
      if (this.gateEl.textContent !== gateText) this.gateEl.textContent = gateText;
      const cls = this.state.leadLinedPartitionInstalled
        ? 'hud-gate homeward-urgent'
        : 'hud-gate homeward-urgent unshielded-pulse';
      if (this.gateEl.className !== cls) this.gateEl.className = cls;
      ribbonEl?.classList.add('homeward-active');
    } else {
      const gateText = this.state.isInsideAshenford()
        ? '· Safe Zone'
        : meters <= 1
          ? '· At Gate'
          : `· ${meters}m to Gate`;
      if (this.gateEl.textContent !== gateText) this.gateEl.textContent = gateText;
      if (this.gateEl.className !== 'hud-gate') this.gateEl.className = 'hud-gate';
      if (ribbonEl?.classList.contains('homeward-active')) ribbonEl.classList.remove('homeward-active');
    }

    const creepText = `${this.state.blightCreep}%`;
    if (this.creepEl.textContent !== creepText) this.creepEl.textContent = creepText;

    const silverText = String(this.state.silver);
    if (this.silverEl.textContent !== silverText) this.silverEl.textContent = silverText;

    const provText = String(this.state.provisions);
    if (this.provEl.textContent !== provText) this.provEl.textContent = provText;

    const vpText = `${this.state.valorPoints}/${this.state.maxValorPoints}`;
    if (this.vpEl.textContent !== vpText) this.vpEl.textContent = vpText;

    if (this.state.carryingBlightCore) {
      const shielded = this.state.leadLinedPartitionInstalled;
      const coreText = shielded ? 'RETURN TO ASHENFORD' : '⚠ UNSHIELDED CORE';
      const coreCls = `saved-chip bb-badge ${shielded ? 'core-return' : 'core-hazard'}`;
      if (this.coreBadgeEl.textContent !== coreText) this.coreBadgeEl.textContent = coreText;
      if (this.coreBadgeEl.className !== coreCls) this.coreBadgeEl.className = coreCls;
    } else if (!this.coreBadgeEl.classList.contains('hidden')) {
      this.coreBadgeEl.className = 'saved-chip bb-badge hidden';
    }

    const tTitle =
      this.state.transport === 'backpack'
        ? 'Transport: Backpack 4×2 [T]'
        : this.state.transport === 'mule'
          ? `Transport: Pack Mule (${this.state.muleCalmness}% Calm) [T]`
          : `Transport: Cart (${this.state.wheelIntegrity}% Wheel) [T]`;
    if (this.transportBtn.title !== tTitle) this.transportBtn.title = tTitle;

    if (!this.pauseBackdropEl.classList.contains('hidden')) {
      this.syncPauseModalControls();
    }

    for (let i = 0; i < this.state.party.length; i++) {
      const m = this.state.party[i];
      const els = this.crewEls[i];
      const effMaxHp = this.state.getEffectiveCrewMaxHp(m);
      const hpPct = `${Math.min(100, Math.round((m.hp / Math.max(1, effMaxHp)) * 100))}%`;
      const sustPct = `${Math.round((m.sustenance / m.maxSustenance) * 100)}%`;
      const stamPct = `${Math.round((m.stamina / m.maxStamina) * 100)}%`;
      const reqXp = getXpToNextLevel(m.level);
      const xpPct = `${reqXp > 0 ? Math.min(100, Math.round((m.xp / reqXp) * 100)) : 100}%`;
      if (els.lastHpPct !== hpPct) {
        els.lastHpPct = hpPct;
        els.hp.style.width = hpPct;
        els.miniHp.style.width = hpPct;
      }
      if (els.lastSustPct !== sustPct) {
        els.lastSustPct = sustPct;
        els.sust.style.width = sustPct;
      }
      if (els.lastStamPct !== stamPct) {
        els.lastStamPct = stamPct;
        els.stam.style.width = stamPct;
        els.miniStam.style.width = stamPct;
      }
      if (els.lastXpPct !== xpPct) {
        els.lastXpPct = xpPct;
        els.xp.style.width = xpPct;
      }
      const lvlText = `Lv.${m.level}`;
      if (els.lvl.textContent !== lvlText) els.lvl.textContent = lvlText;
    }
  }

  private showToast(payload: ToastPayload): void {
    if (this.hudHiddenForQa) return;
    const el = this.toastEl;
    el.textContent = payload.text;
    el.className = `hud-toast bb-hud-strip visible ${payload.tone ?? 'info'}`;
    if (this.toastTimer !== undefined) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      el.classList.remove('visible');
    }, 2400);
  }

  private showHoverBadge(payload: WorldHoverPayload): void {
    if (this.hudHiddenForQa) {
      this.hideHoverBadge();
      return;
    }
    const now = performance.now();
    if (now - this.lastHoverPaintMs < 50) return;
    this.lastHoverPaintMs = now;

    const badge = this.hoverBadgeEl;
    const pr = payload.pathResult;
    const prefix = payload.patrolLabel
      ? payload.patrolLabel
      : payload.poiName
        ? `${payload.poiName} (POI)`
        : payload.terrainLabel;
    let text: string;
    let cls: string;

    if (!pr.reachable) {
      text = `${prefix} · ${pr.blockedReason ?? 'Blocked'}`;
      cls = 'tile-hover-badge bb-tooltip blocked';
    } else if (pr.totalDistanceM < 0.8) {
      text = `${prefix} · Current Position`;
      cls = 'tile-hover-badge bb-tooltip info';
    } else {
      const meters = Math.max(1, Math.round(pr.totalDistanceM));
      const stam = pr.estimatedStam.toFixed(1).replace(/\.0$/, '');
      const sust = pr.estimatedSust.toFixed(1).replace(/\.0$/, '');
      const wheel = Math.round(pr.estimatedWheelDelta);
      const extra = wheel < 0 ? ` / ${wheel} Wheel` : '';
      text = `${prefix} · ${meters}m: ~${stam} Stam / ${sust} Sust${extra}`;
      cls = 'tile-hover-badge bb-tooltip';
    }

    if (badge.textContent !== text) badge.textContent = text;
    if (badge.className !== cls) badge.className = cls;
    if (badge.style.display !== 'block') badge.style.display = 'block';

    const left = `${Math.min(window.innerWidth - 340, Math.max(12, payload.screenX + 14))}px`;
    const top = `${Math.min(window.innerHeight - 96, Math.max(40, payload.screenY + 14))}px`;
    if (this.lastHoverLeft !== left) {
      this.lastHoverLeft = left;
      badge.style.left = left;
    }
    if (this.lastHoverTop !== top) {
      this.lastHoverTop = top;
      badge.style.top = top;
    }
  }

  private hideHoverBadge(): void {
    if (this.hoverBadgeEl.style.display !== 'none') this.hoverBadgeEl.style.display = 'none';
  }

  private updateFps(fps: FpsPayload): void {
    const dc = fps.calls !== undefined ? ` · ${fps.calls}dc` : '';
    const tris = fps.triangles !== undefined ? ` · ${Math.round(fps.triangles / 1000)}k` : '';
    const sh = fps.shadowMapSize !== undefined ? ` · ${fps.shadowMapSize}px` : '';
    const label = `${fps.medianFps} FPS${dc}${tris}${sh}`;
    if (this.lastFpsLabel !== label) {
      this.lastFpsLabel = label;
      this.fpsEl.textContent = label;
    }
    const nextCls = fps.medianFps < 50 ? 'perf-pill bb-badge warn' : 'perf-pill bb-badge';
    if (this.lastFpsClass !== nextCls) {
      this.lastFpsClass = nextCls;
      this.fpsEl.className = nextCls;
    }
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
  }
}
