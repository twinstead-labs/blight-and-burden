import { EventBus, type FpsPayload, type TileHoverPayload } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;

  private zoneEl!: HTMLElement;
  private dayEl!: HTMLElement;
  private creepEl!: HTMLElement;
  private silverEl!: HTMLElement;
  private provEl!: HTMLElement;
  private transportBtn!: HTMLButtonElement;
  private fpsEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private partyStripEl!: HTMLElement;
  private hoverBadgeEl!: HTMLElement;

  private crewEls: Array<{
    hp: HTMLElement;
    sust: HTMLElement;
    stam: HTMLElement;
  }> = [];

  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;
    this.renderShell();
    this.bindEvents();
    this.sync();
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div>
        <div class="hud-topbar">
          <div class="hud-brand">
            <span class="hud-title">Blight &amp; Burden</span>
            <span class="hud-zone" id="hud-zone"></span>
          </div>
          <div class="hud-metrics">
            <span class="metric-chip">Day <strong id="hud-day">1</strong></span>
            <span class="metric-chip blight">Creep <strong id="hud-creep">0%</strong></span>
            <span class="metric-chip">Silver <strong id="hud-silver">15</strong></span>
            <span class="metric-chip">Prov <strong id="hud-prov">4</strong></span>
            <button type="button" class="hud-btn" id="btn-transport"></button>
            <span class="fps-badge" id="hud-fps">60 FPS</span>
          </div>
        </div>
        <div class="status-banner" id="hud-status"></div>
      </div>
      <div class="hud-bottom">
        <div class="party-strip" id="hud-party"></div>
        <div class="controls-legend">
          <div><strong>[WASD / Arrows / Click]</strong> March</div>
          <div><strong>[T]</strong> Cycle Transport Proof</div>
          <div><strong>Hover</strong> adjacent tile for Stam/Sust cost</div>
        </div>
      </div>
      <div class="tile-hover-badge" id="tile-hover-badge"></div>
    `;

    this.zoneEl = this.root.querySelector('#hud-zone')!;
    this.dayEl = this.root.querySelector('#hud-day')!;
    this.creepEl = this.root.querySelector('#hud-creep')!;
    this.silverEl = this.root.querySelector('#hud-silver')!;
    this.provEl = this.root.querySelector('#hud-prov')!;
    this.transportBtn = this.root.querySelector('#btn-transport')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.statusEl = this.root.querySelector('#hud-status')!;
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
            <span class="crew-role">${member.title}</span>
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
      });
    }

    this.transportBtn.addEventListener('click', () => {
      this.state.cycleTransport();
    });
  }

  private bindEvents(): void {
    this.unsubs.push(
      EventBus.on('state:changed', () => this.sync()),
      EventBus.on('tile:hover', (payload) => this.showHoverBadge(payload)),
      EventBus.on('tile:leave', () => this.hideHoverBadge()),
      EventBus.on('perf:fps', (fps) => this.updateFps(fps))
    );
  }

  private sync(): void {
    const zoneText = this.state.getZoneTitle();
    if (this.zoneEl.textContent !== zoneText) this.zoneEl.textContent = zoneText;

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
        ? '[T] Backpack (4x2)'
        : this.state.transport === 'mule'
          ? `[T] Pack Mule (${this.state.muleCalmness} Calm)`
          : `[T] Cart (${this.state.wheelIntegrity}% Wheel)`;
    if (this.transportBtn.textContent !== tLabel) this.transportBtn.textContent = tLabel;

    if (this.statusEl.textContent !== this.state.statusMessage) {
      this.statusEl.textContent = this.state.statusMessage;
    }

    for (let i = 0; i < this.state.party.length; i++) {
      const m = this.state.party[i];
      const els = this.crewEls[i];
      els.hp.style.width = `${Math.round((m.hp / m.maxHp) * 100)}%`;
      els.sust.style.width = `${Math.round((m.sustenance / m.maxSustenance) * 100)}%`;
      els.stam.style.width = `${Math.round((m.stamina / m.maxStamina) * 100)}%`;
    }
  }

  private showHoverBadge(payload: TileHoverPayload): void {
    const badge = this.hoverBadgeEl;
    const text = payload.adjacent ? payload.cost.badgeText : `${payload.cost.badgeText} (Move adjacent)`;
    if (badge.textContent !== text) badge.textContent = text;
    badge.className = `tile-hover-badge ${!payload.cost.allowed ? 'blocked' : payload.adjacent ? '' : 'info'}`;
    badge.style.display = 'block';
    const left = Math.min(window.innerWidth - 260, payload.screenX + 16);
    const top = Math.max(56, payload.screenY - 28);
    badge.style.left = `${left}px`;
    badge.style.top = `${top}px`;
  }

  private hideHoverBadge(): void {
    this.hoverBadgeEl.style.display = 'none';
  }

  private updateFps(fps: FpsPayload): void {
    const label = `${fps.medianFps} FPS (1% ${fps.low1Fps})`;
    if (this.fpsEl.textContent !== label) this.fpsEl.textContent = label;
    this.fpsEl.className = fps.low1Fps >= 55 ? 'fps-badge' : 'fps-badge warn';
  }

  public destroy(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs = [];
  }
}
