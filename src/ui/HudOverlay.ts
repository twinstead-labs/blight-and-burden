import { EventBus, type FacilityBadgeScreenItem, type FpsPayload, type LoadingProgressPayload, type ToastPayload, type WorldHoverPayload } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';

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

const ICON_SOUND_ON =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 8h3.2L11 4.5v11L6.7 12H3.5V8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M13.5 7.2a4 4 0 0 1 0 5.6M15.8 5.2a7 7 0 0 1 0 9.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

const ICON_SOUND_OFF =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 8h3.2L11 4.5v11L6.7 12H3.5V8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="m14 7.5 3.5 5M17.5 7.5 14 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

const ICON_ACT =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.2v4.6M10 12.2v4.6M3.2 10h4.6M12.2 10h4.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="10" r="2.2" stroke="currentColor" stroke-width="1.4"/></svg>';

const ICON_COMPASS =
  '<svg id="hud-compass-svg" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.3"/><path d="M10 3.2 12.2 10H7.8L10 3.2Z" fill="#e89b3c"/><path d="M10 16.8 7.8 10h4.4L10 16.8Z" fill="#707884"/><circle cx="10" cy="10" r="1.2" fill="#e5dfd3"/></svg>';

const ICON_SAVE =
  '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 3.5h9.5l3 3V16.5H4V3.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7 3.5v4h5.5v-4M7 16.5v-5h6v5" stroke="currentColor" stroke-width="1.3"/></svg>';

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
  private facilityLayerEl!: HTMLElement;
  private facilityBadgeEls = new Map<string, HTMLElement>();

  private drawerEl!: HTMLElement;
  private drawerToggleBtn!: HTMLButtonElement;
  private partyListEl!: HTMLElement;
  private stripListEl!: HTMLElement;
  private companionsCollapsed = true;

  private transportBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private muteIconEl!: HTMLElement;
  private gfxBtn!: HTMLButtonElement;
  private compassBtn!: HTMLButtonElement;
  private compassSvgEl!: HTMLElement;
  private invBtn!: HTMLButtonElement;
  private interactBtn!: HTMLButtonElement;
  private saveMenuBtn!: HTMLButtonElement;
  private savePopoverEl!: HTMLElement;
  private savedChipEl!: HTMLElement;
  private saveNewBtn!: HTMLButtonElement;
  private saveNewArmed = false;
  private savedChipTimer?: number;
  private toastEl!: HTMLElement;
  private hoverBadgeEl!: HTMLElement;

  private toastTimer?: number;
  private lastHoverPaintMs = 0;
  private crewEls: Array<{
    hp: HTMLElement;
    sust: HTMLElement;
    stam: HTMLElement;
    miniHp: HTMLElement;
    miniStam: HTMLElement;
    lvl: HTMLElement;
  }> = [];

  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;
    this.renderShell();
    this.bindEvents();
    this.sync();
    this.showToast({ text: 'Click ground or hold WASD (+Shift Sprint) to explore · [N] Time · [T] Cart · [V] Audio', tone: 'amber' });
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="facility-badges-layer" id="facility-badges-layer"></div>

      <div class="hud-loading" id="hud-loading">Loading Expedition… 0%</div>

      <div class="hud-top-band">
        <div class="hud-companions collapsed" id="hud-companions">
          <div class="companions-bar">
            <div class="party-mini-strip" id="hud-party-strip"></div>
            <button type="button" class="drawer-header" id="btn-companions-toggle" title="Expand / Collapse Companions">
              <span class="drawer-title">Crew</span>
              <span class="drawer-arrow" id="companions-arrow">▸</span>
            </button>
          </div>
          <div class="party-list" id="hud-party"></div>
        </div>

        <div class="hud-pill hud-center-pill" id="hud-ribbon">
          <button type="button" class="compass-btn" id="btn-compass" title="Camera Compass · Click or [Home] to Reset North">
            ${ICON_COMPASS}
          </button>
          <span class="hud-div"></span>
          <span class="clock-chip">
            <span id="hud-clock-icon">${SUN_SVG}</span>
            <strong id="hud-clock-text">Day 1 · 08:30 · Morning</strong>
          </span>
          <span class="hud-div"></span>
          <span class="hud-zone" id="hud-zone"></span>
          <span class="hud-gate" id="hud-gate-dist"></span>
        </div>

        <div class="hud-pill hud-stats-pill" id="hud-stats-pill">
          <span class="hud-stat blight">Blight <strong id="hud-creep">0%</strong></span>
          <span class="hud-div"></span>
          <span class="hud-stat amber"><strong id="hud-silver">15</strong>s</span>
          <span class="hud-div"></span>
          <span class="hud-stat"><strong id="hud-prov">4</strong>p</span>
          <span class="hud-div"></span>
          <span class="hud-stat vp">VP <strong id="hud-vp">6/6</strong></span>
          <span class="hud-div"></span>
          <span class="saved-chip hidden" id="hud-saved-chip">Saved ✓</span>
          <div class="save-menu-wrap">
            <button type="button" class="save-menu-btn" id="btn-save-menu" title="Save / Load / New Expedition">${ICON_SAVE}</button>
            <div class="save-popover hidden" id="save-popover">
              <button type="button" class="save-pop-btn" id="btn-save-now">Save Now</button>
              <button type="button" class="save-pop-btn" id="btn-save-load">Load Save</button>
              <button type="button" class="save-pop-btn danger" id="btn-save-new">New Expedition</button>
            </div>
          </div>
        </div>
      </div>

      <div class="hud-bottom-band">
        <span class="perf-pill" id="hud-fps">60 FPS</span>
        <div class="hud-toast" id="hud-toast"></div>
        <div class="dock-cluster">
          <button type="button" class="gfx-pill" id="btn-gfx" title="Toggle Graphics Preset (High / Low)">GFX: High</button>
          <div class="action-dock">
            <button type="button" class="icon-btn accent" id="btn-inventory" title="Grid Inventory [I]">
              ${ICON_PACK}<span class="key-tag">I</span>
            </button>
            <button type="button" class="icon-btn" data-stub="Camp Roster unlocks in Gate 3.3" title="Make Camp [C]">
              ${ICON_CAMP}<span class="key-tag">C</span>
            </button>
            <button type="button" class="icon-btn" data-stub="World Map unlocks in Gate 3.3" title="World Map [M]">
              ${ICON_MAP}<span class="key-tag">M</span>
            </button>
            <button type="button" class="icon-btn accent" id="btn-transport" title="Cycle Transport [T]">
              ${ICON_TRANSPORT}<span class="key-tag">T</span>
            </button>
            <button type="button" class="icon-btn" id="btn-mute" title="Toggle Audio [V]">
              <span id="mute-icon">${ICON_SOUND_ON}</span><span class="key-tag">V</span>
            </button>
            <button type="button" class="icon-btn accent" id="btn-interact" title="Inspect / Scavenge [Space]">
              ${ICON_ACT}<span class="key-tag">␣</span>
            </button>
          </div>
        </div>
      </div>

      <div class="tile-hover-badge" id="tile-hover-badge"></div>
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
    this.facilityLayerEl = this.root.querySelector('#facility-badges-layer')!;

    this.drawerEl = this.root.querySelector('#hud-companions')!;
    this.drawerToggleBtn = this.root.querySelector('#btn-companions-toggle')!;
    this.partyListEl = this.root.querySelector('#hud-party')!;
    this.stripListEl = this.root.querySelector('#hud-party-strip')!;
    this.transportBtn = this.root.querySelector('#btn-transport')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.muteIconEl = this.root.querySelector('#mute-icon')!;
    this.gfxBtn = this.root.querySelector('#btn-gfx')!;
    this.compassBtn = this.root.querySelector('#btn-compass')!;
    this.compassSvgEl = this.root.querySelector('#hud-compass-svg')!;
    this.invBtn = this.root.querySelector('#btn-inventory')!;
    this.interactBtn = this.root.querySelector('#btn-interact')!;
    this.saveMenuBtn = this.root.querySelector('#btn-save-menu')!;
    this.savePopoverEl = this.root.querySelector('#save-popover')!;
    this.savedChipEl = this.root.querySelector('#hud-saved-chip')!;
    this.saveNewBtn = this.root.querySelector('#btn-save-new')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.hoverBadgeEl = this.root.querySelector('#tile-hover-badge')!;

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
        </div>
      `;
      this.partyListEl.appendChild(row);
      this.crewEls.push({
        hp: row.querySelector('.bar-fill.hp')!,
        sust: row.querySelector('.bar-fill.sust')!,
        stam: row.querySelector('.bar-fill.stam')!,
        miniHp: mini.querySelector('.mini-fill.hp')!,
        miniStam: mini.querySelector('.mini-fill.stam')!,
        lvl: row.querySelector('.crew-lvl')!,
      });
    }

    this.drawerToggleBtn.addEventListener('click', () => {
      this.companionsCollapsed = !this.companionsCollapsed;
      this.drawerEl.classList.toggle('collapsed', this.companionsCollapsed);
      const arrow = this.drawerToggleBtn.querySelector('#companions-arrow');
      if (arrow) arrow.textContent = this.companionsCollapsed ? '▸' : '▾';
    });

    this.transportBtn.addEventListener('click', () => {
      this.state.cycleTransport();
    });

    this.muteBtn.addEventListener('click', () => {
      this.state.toggleMute();
    });

    this.gfxBtn.addEventListener('click', () => {
      this.state.toggleGfxQuality();
    });

    this.compassBtn.addEventListener('click', () => {
      EventBus.emit('camera:reset-north', undefined);
    });

    this.invBtn.addEventListener('click', () => {
      EventBus.emit('inventory:toggle', undefined);
    });

    this.interactBtn.addEventListener('click', () => {
      EventBus.emit('interact:trigger', undefined);
    });

    this.saveMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.saveNewArmed = false;
      this.saveNewBtn.textContent = 'New Expedition';
      this.savePopoverEl.classList.toggle('hidden');
    });

    this.root.querySelector('#btn-save-now')?.addEventListener('click', () => {
      this.savePopoverEl.classList.add('hidden');
      EventBus.emit('save:request', 'Manual Save');
    });

    this.root.querySelector('#btn-save-load')?.addEventListener('click', () => {
      this.savePopoverEl.classList.add('hidden');
      EventBus.emit('save:load', undefined);
    });

    this.saveNewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.saveNewArmed) {
        this.saveNewArmed = true;
        this.saveNewBtn.textContent = 'Confirm Reset?';
        return;
      }
      this.saveNewArmed = false;
      this.saveNewBtn.textContent = 'New Expedition';
      this.savePopoverEl.classList.add('hidden');
      EventBus.emit('save:new', undefined);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.icon-btn[data-stub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = btn.dataset.stub;
        if (msg) this.showToast({ text: msg, tone: 'info' });
      });
    });
  }

  private bindEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (this.state.isModalOpen) return;
      const k = e.key.toLowerCase();
      if (k === 'i') EventBus.emit('inventory:toggle', undefined);
      else if (k === 'c') this.showToast({ text: 'Camp Roster unlocks in Gate 3.3', tone: 'info' });
      else if (k === 'm') this.showToast({ text: 'World Map unlocks in Gate 3.3', tone: 'info' });
      else if (e.code === 'Space') {
        e.preventDefault();
        EventBus.emit('interact:trigger', undefined);
      } else if (k === 'v') this.state.toggleMute();
    };
    const onDocClick = () => {
      if (!this.savePopoverEl.classList.contains('hidden')) {
        this.savePopoverEl.classList.add('hidden');
        this.saveNewArmed = false;
        this.saveNewBtn.textContent = 'New Expedition';
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onDocClick);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('click', onDocClick),
      EventBus.on('state:changed', () => this.sync()),
      EventBus.on('camera:yaw', (yawRad) => {
        const deg = (yawRad * 180) / Math.PI;
        this.compassSvgEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }),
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
      EventBus.on('toast:show', (toast) => this.showToast(toast))
    );
  }

  private updateLoading(p: LoadingProgressPayload): void {
    if (p.done) {
      this.loadingEl.classList.add('done');
      return;
    }
    const pct = p.total > 0 ? Math.min(99, Math.round((p.loaded / p.total) * 100)) : 0;
    this.loadingEl.textContent = `Loading Expedition… ${pct}%`;
  }

  private updateFacilityBadges(badges: FacilityBadgeScreenItem[]): void {
    for (const b of badges) {
      let el = this.facilityBadgeEls.get(b.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'facility-badge';
        el.dataset.facilityId = b.id;
        this.facilityLayerEl.appendChild(el);
        this.facilityBadgeEls.set(b.id, el);
      }
      if (!b.visible) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.textContent !== b.label) el.textContent = b.label;
      el.style.display = 'block';
      el.style.left = `${Math.round(b.screenX)}px`;
      el.style.top = `${Math.round(b.screenY)}px`;
    }
  }

  private sync(): void {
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
    const gateText = this.state.isInsideAshenford()
      ? '· Safe Zone'
      : meters <= 1
        ? '· At Gate'
        : `· ${meters}m to Gate`;
    if (this.gateEl.textContent !== gateText) this.gateEl.textContent = gateText;

    const creepText = `${this.state.blightCreep}%`;
    if (this.creepEl.textContent !== creepText) this.creepEl.textContent = creepText;

    const silverText = String(this.state.silver);
    if (this.silverEl.textContent !== silverText) this.silverEl.textContent = silverText;

    const provText = String(this.state.provisions);
    if (this.provEl.textContent !== provText) this.provEl.textContent = provText;

    const vpText = `${this.state.valorPoints}/${this.state.maxValorPoints}`;
    if (this.vpEl.textContent !== vpText) this.vpEl.textContent = vpText;

    const tTitle =
      this.state.transport === 'backpack'
        ? 'Transport: Backpack 4×2 [T]'
        : this.state.transport === 'mule'
          ? `Transport: Pack Mule (${this.state.muleCalmness}% Calm) [T]`
          : `Transport: Cart (${this.state.wheelIntegrity}% Wheel) [T]`;
    if (this.transportBtn.title !== tTitle) this.transportBtn.title = tTitle;

    const nextMuteSvg = this.state.muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    if (this.muteIconEl.dataset.muted !== String(this.state.muted)) {
      this.muteIconEl.dataset.muted = String(this.state.muted);
      this.muteIconEl.innerHTML = nextMuteSvg;
    }
    this.muteBtn.className = this.state.muted ? 'icon-btn muted' : 'icon-btn';
    this.muteBtn.title = this.state.muted ? 'Audio: OFF [V]' : 'Audio: ON [V]';

    const gfxText = this.state.gfxQuality === 'high' ? 'GFX: High' : 'GFX: Low';
    if (this.gfxBtn.textContent !== gfxText) this.gfxBtn.textContent = gfxText;
    this.gfxBtn.className = this.state.gfxQuality === 'high' ? 'gfx-pill' : 'gfx-pill low';

    for (let i = 0; i < this.state.party.length; i++) {
      const m = this.state.party[i];
      const els = this.crewEls[i];
      const hpPct = `${Math.round((m.hp / m.maxHp) * 100)}%`;
      const stamPct = `${Math.round((m.stamina / m.maxStamina) * 100)}%`;
      els.hp.style.width = hpPct;
      els.sust.style.width = `${Math.round((m.sustenance / m.maxSustenance) * 100)}%`;
      els.stam.style.width = stamPct;
      els.miniHp.style.width = hpPct;
      els.miniStam.style.width = stamPct;
      const lvlText = `Lv.${m.level}`;
      if (els.lvl.textContent !== lvlText) els.lvl.textContent = lvlText;
    }
  }

  private showToast(payload: ToastPayload): void {
    const el = this.toastEl;
    el.textContent = payload.text;
    el.className = `hud-toast visible ${payload.tone ?? 'info'}`;
    if (this.toastTimer !== undefined) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      el.classList.remove('visible');
    }, 2400);
  }

  private showHoverBadge(payload: WorldHoverPayload): void {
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
      cls = 'tile-hover-badge blocked';
    } else if (pr.totalDistanceM < 0.8) {
      text = `${prefix} · Current Position`;
      cls = 'tile-hover-badge info';
    } else {
      const meters = Math.max(1, Math.round(pr.totalDistanceM));
      const stam = pr.estimatedStam.toFixed(1).replace(/\.0$/, '');
      const sust = pr.estimatedSust.toFixed(1).replace(/\.0$/, '');
      const wheel = Math.round(pr.estimatedWheelDelta);
      const extra = wheel < 0 ? ` / ${wheel} Wheel` : '';
      text = `${prefix} · ${meters}m: ~${stam} Stam / ${sust} Sust${extra}`;
      cls = 'tile-hover-badge';
    }

    if (badge.textContent !== text) badge.textContent = text;
    if (badge.className !== cls) badge.className = cls;
    badge.style.display = 'block';

    const left = Math.min(window.innerWidth - 340, Math.max(12, payload.screenX + 14));
    const top = Math.min(window.innerHeight - 96, Math.max(40, payload.screenY + 14));
    badge.style.left = `${left}px`;
    badge.style.top = `${top}px`;
  }

  private hideHoverBadge(): void {
    this.hoverBadgeEl.style.display = 'none';
  }

  private updateFps(fps: FpsPayload): void {
    const dc = fps.calls !== undefined ? ` · ${fps.calls}dc` : '';
    const tris = fps.triangles !== undefined ? ` · ${Math.round(fps.triangles / 1000)}k` : '';
    const label = `${fps.medianFps} FPS${dc}${tris}`;
    if (this.fpsEl.textContent !== label) this.fpsEl.textContent = label;
    this.fpsEl.className = fps.medianFps < 50 ? 'perf-pill warn' : 'perf-pill';
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
  }
}
