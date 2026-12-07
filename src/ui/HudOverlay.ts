import { EventBus, type FpsPayload, type ToastPayload, type WorldHoverPayload } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';

const SUN_SVG =
  '<svg class="clock-ico sun" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3.2" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

const MOON_SVG =
  '<svg class="clock-ico moon" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M12.8 10.6A5.2 5.2 0 0 1 5.4 3.2a5.3 5.3 0 1 0 7.4 7.4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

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

  private drawerEl!: HTMLElement;
  private drawerToggleBtn!: HTMLButtonElement;
  private partyListEl!: HTMLElement;
  private companionsCollapsed = false;

  private transportBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private toastEl!: HTMLElement;
  private hoverBadgeEl!: HTMLElement;

  private toastTimer?: number;
  private lastHoverPaintMs = 0;
  private crewEls: Array<{
    hp: HTMLElement;
    sust: HTMLElement;
    stam: HTMLElement;
    lvl: HTMLElement;
  }> = [];

  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;
    this.renderShell();
    this.bindEvents();
    this.sync();
    this.showToast({ text: 'Click ground or hold WASD to explore North · [N] Time · [T] Cart · [V] Audio', tone: 'amber' });
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="hud-top-band">
        <div class="hud-companions" id="hud-companions">
          <button type="button" class="drawer-header" id="btn-companions-toggle">
            <span class="drawer-title">Companions</span>
            <span class="drawer-arrow" id="companions-arrow">▾</span>
          </button>
          <div class="party-list" id="hud-party"></div>
        </div>

        <div class="hud-ribbon" id="hud-ribbon">
          <span class="clock-chip">
            <span id="hud-clock-icon">${SUN_SVG}</span>
            <strong id="hud-clock-text">Day 1 · 08:00 · Morning</strong>
          </span>
          <span class="hud-div"></span>
          <span class="hud-zone" id="hud-zone"></span>
          <span class="hud-gate" id="hud-gate-dist"></span>
          <span class="hud-div"></span>
          <span class="hud-stat blight">Blight <strong id="hud-creep">0%</strong></span>
          <span class="hud-div"></span>
          <span class="hud-stat amber"><strong id="hud-silver">15</strong> Silver</span>
          <span class="hud-div"></span>
          <span class="hud-stat"><strong id="hud-prov">4</strong> Prov</span>
          <span class="hud-div"></span>
          <span class="hud-stat vp">VP <strong id="hud-vp">6/6</strong></span>
          <span class="hud-div"></span>
          <span class="fps-chip" id="hud-fps">60 FPS</span>
        </div>
      </div>

      <div class="hud-bottom-band">
        <div class="hud-toast" id="hud-toast"></div>
        <div class="action-dock">
          <button type="button" class="dock-btn" data-stub="2×2 Grid Pack unlocks in Gate 3.1">[I] Pack</button>
          <button type="button" class="dock-btn" data-stub="Camp Roster unlocks in Gate 3.3">[C] Camp</button>
          <button type="button" class="dock-btn" data-stub="World Map unlocks in Gate 3.3">[M] Map</button>
          <button type="button" class="dock-btn accent" id="btn-transport">[T] Pack</button>
          <button type="button" class="dock-btn" id="btn-mute">[V] Sound</button>
          <button type="button" class="dock-btn" data-stub="POI &amp; Tile interactions unlock in Gate 3.1">[Space] Act</button>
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

    this.drawerEl = this.root.querySelector('#hud-companions')!;
    this.drawerToggleBtn = this.root.querySelector('#btn-companions-toggle')!;
    this.partyListEl = this.root.querySelector('#hud-party')!;
    this.transportBtn = this.root.querySelector('#btn-transport')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.hoverBadgeEl = this.root.querySelector('#tile-hover-badge')!;

    this.crewEls = [];
    this.partyListEl.innerHTML = '';
    for (const member of this.state.party) {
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

    this.root.querySelectorAll<HTMLButtonElement>('.dock-btn[data-stub]').forEach((btn) => {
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
      if (k === 'i') this.showToast({ text: '2×2 Grid Pack unlocks in Gate 3.1', tone: 'info' });
      else if (k === 'c') this.showToast({ text: 'Camp Roster unlocks in Gate 3.3', tone: 'info' });
      else if (k === 'm') this.showToast({ text: 'World Map unlocks in Gate 3.3', tone: 'info' });
      else if (e.code === 'Space') {
        e.preventDefault();
        this.showToast({ text: 'POI & Tile interactions unlock in Gate 3.1', tone: 'info' });
      } else if (k === 'v') this.state.toggleMute();
    };
    window.addEventListener('keydown', onKeyDown);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      EventBus.on('state:changed', () => this.sync()),
      EventBus.on('world:hover', (payload) => this.showHoverBadge(payload)),
      EventBus.on('world:leave', () => this.hideHoverBadge()),
      EventBus.on('perf:fps', (fps) => this.updateFps(fps)),
      EventBus.on('toast:show', (toast) => this.showToast(toast))
    );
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

    const tLabel =
      this.state.transport === 'backpack'
        ? '[T] Pack 4×2'
        : this.state.transport === 'mule'
          ? `[T] Mule ${this.state.muleCalmness}%`
          : `[T] Cart ${this.state.wheelIntegrity}%`;
    if (this.transportBtn.textContent !== tLabel) this.transportBtn.textContent = tLabel;

    const muteLabel = this.state.muted ? '[V] Sound: OFF' : '[V] Sound: ON';
    if (this.muteBtn.textContent !== muteLabel) this.muteBtn.textContent = muteLabel;
    this.muteBtn.className = this.state.muted ? 'dock-btn muted' : 'dock-btn';

    for (let i = 0; i < this.state.party.length; i++) {
      const m = this.state.party[i];
      const els = this.crewEls[i];
      els.hp.style.width = `${Math.round((m.hp / m.maxHp) * 100)}%`;
      els.sust.style.width = `${Math.round((m.sustenance / m.maxSustenance) * 100)}%`;
      els.stam.style.width = `${Math.round((m.stamina / m.maxStamina) * 100)}%`;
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
    const top = Math.min(window.innerHeight - 96, Math.max(48, payload.screenY + 14));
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
    this.fpsEl.className = fps.medianFps < 50 ? 'fps-chip warn' : 'fps-chip';
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
  }
}
