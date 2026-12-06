import { EventBus, type FpsPayload, type ToastPayload, type WorldHoverPayload } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;

  private zoneEl!: HTMLElement;
  private gateEl!: HTMLElement;
  private dayEl!: HTMLElement;
  private creepEl!: HTMLElement;
  private silverEl!: HTMLElement;
  private provEl!: HTMLElement;
  private transportBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private fpsEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private partyStripEl!: HTMLElement;
  private hoverBadgeEl!: HTMLElement;

  private toastTimer?: number;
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
    this.showToast({ text: 'Click ground or hold WASD to explore North (Scroll to zoom)', tone: 'amber' });
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-pill">
          <span class="hud-title">Blight &amp; Burden</span>
          <span class="hud-divider"></span>
          <span class="hud-zone-meta" id="hud-zone"></span>
          <span class="hud-gate-dist" id="hud-gate-dist"></span>
        </div>
        <div class="hud-pill">
          <span class="hud-stat">Day <strong id="hud-day">1</strong></span>
          <span class="hud-divider"></span>
          <span class="hud-stat blight">Blight <strong id="hud-creep">0%</strong></span>
          <span class="hud-divider"></span>
          <span class="hud-stat amber"><strong id="hud-silver">15</strong> Silver</span>
          <span class="hud-divider"></span>
          <span class="hud-stat"><strong id="hud-prov">4</strong> Prov</span>
          <span class="hud-divider"></span>
          <button type="button" class="pill-btn" id="btn-transport"></button>
          <button type="button" class="pill-btn" id="btn-mute"></button>
          <span class="fps-chip" id="hud-fps">60 FPS</span>
        </div>
      </div>

      <div class="hud-bottom-area">
        <div class="hud-toast" id="hud-toast"></div>
        <div class="hud-bottom-row">
          <div class="party-strip" id="hud-party"></div>
          <div class="action-dock">
            <button type="button" class="dock-btn" data-stub="Pack UI unlocks in Day 2 Vertical Slice">[I] Pack</button>
            <button type="button" class="dock-btn" data-stub="Camp UI unlocks in Day 2 Vertical Slice">[C] Camp</button>
            <button type="button" class="dock-btn" data-stub="World Map unlocks in Day 2 Vertical Slice">[M] Map</button>
            <button type="button" class="dock-btn" data-stub="Tile actions unlock in Day 2 Vertical Slice">[Space] Act</button>
          </div>
        </div>
      </div>

      <div class="tile-hover-badge" id="tile-hover-badge"></div>
    `;

    this.zoneEl = this.root.querySelector('#hud-zone')!;
    this.gateEl = this.root.querySelector('#hud-gate-dist')!;
    this.dayEl = this.root.querySelector('#hud-day')!;
    this.creepEl = this.root.querySelector('#hud-creep')!;
    this.silverEl = this.root.querySelector('#hud-silver')!;
    this.provEl = this.root.querySelector('#hud-prov')!;
    this.transportBtn = this.root.querySelector('#btn-transport')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.partyStripEl = this.root.querySelector('#hud-party')!;
    this.hoverBadgeEl = this.root.querySelector('#tile-hover-badge')!;

    this.crewEls = [];
    this.partyStripEl.innerHTML = '';
    for (const member of this.state.party) {
      const card = document.createElement('div');
      card.className = 'crew-card';
      card.innerHTML = `
        <img class="crew-portrait" src="${member.portraitPath}" alt="${member.name}" />
        <div class="crew-meta">
          <div class="crew-head">
            <span class="crew-name">${member.name}</span>
            <span class="crew-lvl">Lv.${member.level}</span>
          </div>
          <div class="bar-row"><span class="bar-label">HP</span><div class="bar-track"><div class="bar-fill hp"></div></div></div>
          <div class="bar-row"><span class="bar-label">SUST</span><div class="bar-track"><div class="bar-fill sust"></div></div></div>
          <div class="bar-row"><span class="bar-label">STAM</span><div class="bar-track"><div class="bar-fill stam"></div></div></div>
        </div>
      `;
      this.partyStripEl.appendChild(card);
      this.crewEls.push({
        hp: card.querySelector('.bar-fill.hp')!,
        sust: card.querySelector('.bar-fill.sust')!,
        stam: card.querySelector('.bar-fill.stam')!,
        lvl: card.querySelector('.crew-lvl')!,
      });
    }

    this.transportBtn.addEventListener('click', () => {
      this.state.cycleTransport();
    });

    this.muteBtn.addEventListener('click', () => {
      this.state.toggleMute();
    });

    this.root.querySelectorAll<HTMLButtonElement>('.dock-btn').forEach((btn) => {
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
      if (k === 'i') this.showToast({ text: 'Pack UI unlocks in Day 2 Vertical Slice', tone: 'info' });
      else if (k === 'c') this.showToast({ text: 'Camp UI unlocks in Day 2 Vertical Slice', tone: 'info' });
      else if (k === 'm') this.showToast({ text: 'World Map unlocks in Day 2 Vertical Slice', tone: 'info' });
      else if (e.code === 'Space') {
        e.preventDefault();
        this.showToast({ text: 'Tile actions unlock in Day 2 Vertical Slice', tone: 'info' });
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
    const locText = this.state.getLocationPillText();
    if (this.zoneEl.textContent !== locText) this.zoneEl.textContent = locText;

    const meters = this.state.getDistanceToGateMeters();
    const gateText = this.state.isInsideAshenford()
      ? '· Safe Zone (0 Drain)'
      : meters <= 1
        ? '· At Gate'
        : `· ${meters}m to Gate`;
    if (this.gateEl.textContent !== gateText) this.gateEl.textContent = gateText;

    const dayText = String(this.state.day);
    if (this.dayEl.textContent !== dayText) this.dayEl.textContent = dayText;

    const creepText = `${this.state.blightCreep}%`;
    if (this.creepEl.textContent !== creepText) this.creepEl.textContent = creepText;

    const silverText = String(this.state.silver);
    if (this.silverEl.textContent !== silverText) this.silverEl.textContent = silverText;

    const provText = String(this.state.provisions);
    if (this.provEl.textContent !== provText) this.provEl.textContent = provText;

    const tLabel =
      this.state.transport === 'backpack'
        ? '[T] Pack 4x2'
        : this.state.transport === 'mule'
          ? `[T] Mule ${this.state.muleCalmness}%`
          : `[T] Cart ${this.state.wheelIntegrity}%`;
    if (this.transportBtn.textContent !== tLabel) this.transportBtn.textContent = tLabel;

    const muteLabel = this.state.muted ? '[V] Sound: OFF' : '[V] Sound: ON';
    if (this.muteBtn.textContent !== muteLabel) this.muteBtn.textContent = muteLabel;
    this.muteBtn.className = this.state.muted ? 'pill-btn muted' : 'pill-btn';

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
    }, 2200);
  }

  private showHoverBadge(payload: WorldHoverPayload): void {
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

    const left = Math.min(window.innerWidth - 330, Math.max(12, payload.screenX + 14));
    const top = Math.min(window.innerHeight - 108, Math.max(50, payload.screenY + 14));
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
