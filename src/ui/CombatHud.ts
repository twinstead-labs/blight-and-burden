import type { CombatEngine, CombatUnit } from '../core/CombatEngine.ts';
import { EventBus, type CombatController } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import {
  getXpToNextLevel,
  MILESTONE_LABELS,
  SPECIALIST_COMBAT_KITS,
  type SkillIconKey,
} from '../data/combatData.ts';
import { getItemDef, ITEM_CATALOG } from '../data/items.ts';
import { SPECIALISTS } from '../data/specialists.ts';
import { preloadAllUiAssets, resolveCachedAssetSrc, hydrateCachedImages } from './assetCache.ts';

export function skillSvg(key: SkillIconKey): string {
  switch (key) {
    case 'shield':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M12 3 5 6v6c0 4.6 3 7.8 7 9 4-1.2 7-4.4 7-9V6l-7-3Z"/></svg>';
    case 'bulwark':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 5h16v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V5Z"/><path d="M12 5v16M4 10h16"/></svg>';
    case 'cleave':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 18 16 6l3 3-9 9H4Z"/><path d="M14 4c3 1 5 3 6 6"/></svg>';
    case 'bow':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M6 4c7 3 10 10 12 16"/><path d="M6 4v16"/><path d="M4 12h15m-3-3 3 3-3 3"/></svg>';
    case 'snipe':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg>';
    case 'volley':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 16 14 6m-5 12L19 8M8 20l11-11"/><path d="M12 5h3v3m2 0h3v3"/></svg>';
    case 'dirks':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="m4 20 8-8m-1-3 8-5-5 8-3-3Z"/><path d="m14 20 6-6"/></svg>';
    case 'expose':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
    case 'shadow':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M5 17c4-1 7-4 8-10 2 3 4 5 7 6-3 3-8 6-15 4Z"/><path d="M4 7h6"/></svg>';
    case 'cleaver':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M5 19 11 13m0 0 6-9 3 3-6 9-3-3Z"/></svg>';
    case 'flare':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M12 3c2.5 3 5 5.5 5 9a5 5 0 1 1-10 0c0-2 1-4 2.5-5.5 0 1.5 1 2.2 2 2.2.3-2 .5-3.8.5-5.7Z"/></svg>';
    case 'rally':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M6 20V5l10 3-10 3"/><path d="M14 14l2 2 4-4"/></svg>';
    case 'wrench':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3Z"/></svg>';
    case 'trap':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="12" cy="12" r="7"/><path d="M8 9l4 4 4-4M8 15l4-4 4 4"/></svg>';
    case 'breach':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M12 3v4m0 10v4M4.5 7.5l3 2m9 5 3 2M19.5 7.5l-3 2m-9 5-3 2"/><circle cx="12" cy="12" r="3"/></svg>';
    case 'lancet':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 20 19 5M14 5h5v5"/></svg>';
    case 'triage':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="3"/></svg>';
    case 'mist':
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 10h14a3 3 0 1 0-3-3M3 15h16a2.5 2.5 0 1 1-2.5 2.5M6 19h8"/></svg>';
  }
}

const SVG_SUPPLY =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M9 6V4h6v2M12 10v6m-3-3h6"/></svg>';

const SVG_BAIT =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 15c0-4 3-7 7-7s5 2.5 5 5c0 3.5-3.5 6-7 6-3 0-5-1.5-5-4Z"/><path d="M16 7l3-3"/></svg>';

const SVG_ENEMY_SKULL =
  '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5a4.8 4.8 0 0 0-4.8 4.8c0 1.6.8 3 2 3.8V12h5.6v-1.9c1.2-.8 2-2.2 2-3.8A4.8 4.8 0 0 0 8 1.5ZM6.2 7.2a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm3.6 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>';

const SVG_SILVER_COIN =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#3a3f46" stroke="#c8d0d8" stroke-width="1.7"/><circle cx="12" cy="12" r="5.5" stroke="#9aa3ae" stroke-width="1.2"/><path d="M12 8.5v7M10 10.5h4" stroke="#e4ebf2" stroke-width="1.4" stroke-linecap="round"/></svg>';

function shortTurnLabel(u: CombatUnit): string {
  switch (u.monsterKind) {
    case 'boss_maw':
      return 'Maw Boss';
    case 'boss_warrok':
      return 'Warrok Boss';
    case 'boss_mutant':
      return 'Colossus';
    case 'romero':
      return 'Risen';
    case 'zombiegirl':
      return 'Thrall';
    case 'wolf':
      return 'Wolf';
    case 'parasite':
      return 'Host';
    case 'maynard':
      return 'Hulker';
    case 'brady':
      return 'Guard';
    case 'drake':
      return 'Stalker';
    case 'skeletonzombie':
      return 'Phalanx';
    case 'warzombie':
      return 'Brute';
    default:
      return u.name.split(' ')[0];
  }
}

export class CombatHud {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly containerEl: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly fpsEl: HTMLElement;

  private engine: CombatEngine | null = null;
  private controller: CombatController | null = null;
  private supplyMenuOpen = false;
  private selectedSkillIdx: 0 | 1 | 2 | null = null;
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState) {
    this.root = root;
    this.state = state;

    this.containerEl = document.createElement('div');
    this.containerEl.id = 'combat-hud';
    this.containerEl.className = 'combat-hud hidden';
    this.contentEl = document.createElement('div');
    this.contentEl.className = 'combat-hud-content';
    this.fpsEl = document.createElement('span');
    this.fpsEl.id = 'combat-fps';
    this.fpsEl.className = 'combat-fps-pill bb-badge';
    this.fpsEl.textContent = '60 FPS';
    this.containerEl.appendChild(this.contentEl);
    this.containerEl.appendChild(this.fpsEl);
    this.root.appendChild(this.containerEl);
    preloadAllUiAssets(this.contentEl);

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.engine || !this.controller || this.engine.outcome !== 'active' || this.controller.isAnimating()) return;
      if (e.key.toLowerCase() === 'q') {
        this.supplyMenuOpen = !this.supplyMenuOpen;
        this.render();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    this.unsubs.push(
      () => window.removeEventListener('keydown', onKeyDown),
      EventBus.on('combat:start', ({ engine, controller }) => {
        this.engine = engine;
        this.controller = controller;
        this.supplyMenuOpen = false;
        this.selectedSkillIdx = null;
        this.containerEl.classList.remove('hidden');
        this.render();
      }),
      EventBus.on('combat:ui-sync', () => {
        this.render();
      }),
      EventBus.on('perf:fps', (fps) => {
        if (!this.engine) return;
        const dc = fps.calls !== undefined ? ` · ${fps.calls}dc` : '';
        const tris = fps.triangles !== undefined ? ` · ${Math.round(fps.triangles / 1000)}k` : '';
        const label = `${fps.medianFps} FPS${dc}${tris}`;
        if (this.fpsEl.textContent !== label) this.fpsEl.textContent = label;
        this.fpsEl.className = fps.medianFps < 50 ? 'combat-fps-pill bb-badge warn' : 'combat-fps-pill bb-badge';
      }),
      EventBus.on('combat:ended', () => {
        this.engine = null;
        this.controller = null;
        this.supplyMenuOpen = false;
        this.containerEl.classList.add('hidden');
        this.contentEl.innerHTML = '';
      })
    );
  }

  private resolveAssetSrc(relPath: string): string {
    return resolveCachedAssetSrc(relPath);
  }

  public render(): void {
    const engine = this.engine;
    const ctrl = this.controller;
    if (!engine || !ctrl) return;

    const slot = engine.getCurrentTurnSlot();
    const isAnim = ctrl.isAnimating();
    const isEnemyTurn = slot?.team === 'enemy' || isAnim;
    const activeAlly =
      (engine.activeAllyId ? engine.getUnit(engine.activeAllyId) : null) ??
      engine.units.find((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);

    // Build ordered unacted allies (activeAlly first) so every ally slot in the top 1-row ribbon displays a real mini portrait
    const unactedAllies = engine.units.filter(
      (u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && !u.actedThisRound
    );
    const orderedAllies = activeAlly && !activeAlly.actedThisRound
      ? [activeAlly, ...unactedAllies.filter((a) => a.id !== activeAlly.id)]
      : unactedAllies;

    const upcoming = engine.turnSlots.slice(engine.turnCursor, engine.turnCursor + 12);
    let allyTokenCursor = 0;
    const ribbonTokensHtml = upcoming
      .map((s, idx) => {
        if (s.team === 'enemy') {
          const eu = engine.getUnit(s.enemyId ?? '');
          if (!eu || eu.hp <= 0) return '';
          return `<span class="ctr-token enemy${eu.isBoss ? ' boss' : ''}${idx === 0 ? ' active' : ''}">${SVG_ENEMY_SKULL}<span>${shortTurnLabel(eu)}</span></span>`;
        }
        const au = orderedAllies[allyTokenCursor++];
        if (!au) {
          return `<span class="ctr-token ally${idx === 0 ? ' active' : ''}"><span>Ally</span></span>`;
        }
        const sp = au.specialistId ? SPECIALISTS[au.specialistId] : undefined;
        const isCur = activeAlly?.id === au.id;
        const portraitHtml = sp
          ? `<img class="ctr-portrait" data-asset="${sp.portraitPath}" src="${this.resolveAssetSrc(sp.portraitPath)}" alt="${au.name}" />`
          : '';
        return `<button type="button" class="ctr-token ally${isCur ? ' selected' : ''}${idx === 0 ? ' active' : ''}" data-pick-ally="${au.id}" ${isEnemyTurn ? 'disabled' : ''} title="${au.name} · Lv.${au.level} (${au.hp}/${au.maxHp} HP) — Click to select">${portraitHtml}<span>${au.name.split(' ')[0]}</span></button>`;
      })
      .join('');

    // 1. Unified Top Encounter + Single-Row 12-Token Turn Ribbon
    const bannerHtml = `
      <div class="combat-top-stack">
        <div class="combat-top-banner bb-hud-strip">
          <span class="cb-title">${engine.encounterTitle}</span>
          <span class="cb-div"></span>
          <span class="cb-round">Round ${engine.round}</span>
          <span class="cb-div"></span>
          <span class="cb-turn-pill bb-badge ${isEnemyTurn ? 'enemy' : 'ally'}">${isEnemyTurn ? 'Enemy Turn…' : 'Your Turn · Free-Pick'}</span>
        </div>
        <div class="combat-turn-ribbon bb-hud-strip" aria-label="Turn Order">
          ${ribbonTokensHtml}
        </div>
      </div>
    `;
    const turnHtml = '';

    // 3. Bottom-Center Active Crew Action Bar
    let actionBarHtml = '';
    if (activeAlly && activeAlly.specialistId && engine.outcome === 'active') {
      const kit = SPECIALIST_COMBAT_KITS[activeAlly.specialistId];
      const sp = SPECIALISTS[activeAlly.specialistId];
      const xpReq = getXpToNextLevel(activeAlly.level);
      const xpPct = xpReq > 0 ? Math.min(100, Math.round((activeAlly.xp / xpReq) * 100)) : 100;
      const moveEff = engine.getEffectiveMove(activeAlly);

      const vpPips = Array.from({ length: engine.maxValorPoints }, (_, i) =>
        `<span class="vp-diamond${i < engine.valorPoints ? ' filled' : ''}"></span>`
      ).join('');

      const skillsHtml = kit.skills
        .map((sk, idx) => {
          const i = idx as 0 | 1 | 2;
          const canAfford = engine.valorPoints >= sk.vpCost;
          const spent = activeAlly.actedThisTurn || activeAlly.actedThisRound || isEnemyTurn;
          const sel = this.selectedSkillIdx === i ? ' selected' : '';
          const upgHint =
            activeAlly.level >= 5 && sk.lv5Note
              ? sk.lv5Note
              : activeAlly.level >= 3 && sk.lv3Note
                ? sk.lv3Note
                : '';
          return `
            <button type="button" class="combat-skill-card${sel}" data-skill-idx="${i}" ${!canAfford || spent ? 'disabled' : ''} title="${sk.summary}${upgHint ? ' ' + upgHint : ''}">
              <div class="csc-top">
                <span class="csc-key">[${i + 1}]</span>
                <span class="csc-vp">${sk.vpCost} VP</span>
              </div>
              <div class="csc-icon">${skillSvg(sk.iconKey)}</div>
              <div class="csc-name">${sk.name}</div>
            </button>
          `;
        })
        .join('');

      const bandCount = this.state.inventory.countItem('field_bandage');
      const antiCount = this.state.inventory.countItem('blight_antidote');
      const waterCount = this.state.inventory.countItem('waterskin');
      const provCount = this.state.inventory.countItem('provisions');
      const supplyUsed = engine.supplyUsedRound === engine.round;
      const canHoldVp = Boolean(
        !isEnemyTurn &&
          !activeAlly.movedThisTurn &&
          !activeAlly.actedThisTurn &&
          engine.valorPoints < engine.maxValorPoints
      );

      const bandDef = ITEM_CATALOG.field_bandage;
      const antiDef = ITEM_CATALOG.blight_antidote;
      const waterDef = ITEM_CATALOG.waterskin;
      const supplyPopover = this.supplyMenuOpen
        ? `
          <div class="combat-supply-pop bb-hud-strip">
            <button type="button" class="csp-btn bb-btn" data-supply="field_bandage" ${bandCount <= 0 || supplyUsed ? 'disabled' : ''}>
              <img class="csp-ico" data-asset="${bandDef.iconPath}" src="${this.resolveAssetSrc(bandDef.iconPath)}" alt="${bandDef.name}" />
              <span>Bandage +28 HP (${bandCount})</span>
            </button>
            <button type="button" class="csp-btn bb-btn" data-supply="blight_antidote" ${antiCount <= 0 || supplyUsed ? 'disabled' : ''}>
              <img class="csp-ico" data-asset="${antiDef.iconPath}" src="${this.resolveAssetSrc(antiDef.iconPath)}" alt="${antiDef.name}" />
              <span>Antidote Cure (${antiCount})</span>
            </button>
            <button type="button" class="csp-btn bb-btn" data-supply="waterskin" ${waterCount <= 0 || supplyUsed ? 'disabled' : ''}>
              <img class="csp-ico" data-asset="${waterDef.iconPath}" src="${this.resolveAssetSrc(waterDef.iconPath)}" alt="${waterDef.name}" />
              <span>Waterskin +1Mv (${waterCount})</span>
            </button>
          </div>
        `
        : '';

      const shownHp = Math.max(0, Math.round(ctrl.getDisplayedHp(activeAlly.id)));
      const hpPct = Math.max(0, Math.min(100, Math.round((shownHp / Math.max(1, activeAlly.maxHp)) * 100)));

      actionBarHtml = `
        <div class="combat-bottom-bar bb-hud-strip">
          <div class="cbb-unit-card">
            <img class="cbb-portrait" data-asset="${sp.portraitPath}" src="${this.resolveAssetSrc(sp.portraitPath)}" alt="${activeAlly.name}" />
            <div class="cbb-stats">
              <div class="cbb-name-row">
                <strong>${activeAlly.name}</strong>
                <span class="cbb-lv">Lv.${activeAlly.level}</span>
                <button type="button" class="cbb-tab-btn bb-btn" id="btn-combat-next-ally" ${unactedAllies.length <= 1 || isEnemyTurn ? 'disabled' : ''} title="Cycle Ready Specialist [Tab]">[Tab]</button>
              </div>
              <div class="cbb-hp-row">
                <div class="cbb-hp-track"><div class="cbb-hp-fill${hpPct <= 35 ? ' low' : ''}" style="width:${hpPct}%"></div></div>
                <span class="cbb-hp-num">${shownHp}/${activeAlly.maxHp}</span>
              </div>
              <div class="cbb-nums">
                <span>ATK ${Math.round(engine.getEffectiveAtk(activeAlly))}</span>
                <span>DEF ${Math.round(engine.getEffectiveDef(activeAlly))}</span>
                <span>MV ${moveEff}</span>
              </div>
              <div class="cbb-xp-track" title="XP ${activeAlly.xp}${xpReq > 0 ? '/' + xpReq : ' MAX'}"><div class="cbb-xp-fill" style="width:${xpPct}%"></div></div>
              ${activeAlly.exhausted ? '<div class="cbb-warn">Exhausted (-25% DMG, -1 MV)</div>' : ''}
            </div>
          </div>

          <div class="cbb-center-col">
            <div class="cbb-vp-row">
              <span class="cbb-vp-lbl">VALOR POINTS ${engine.valorPoints}/${engine.maxValorPoints}</span>
              <div class="cbb-vp-pips">${vpPips}</div>
            </div>
            <div class="cbb-skills-wrap">
              <div class="cbb-skills-row">${skillsHtml}</div>
              <div class="cbb-supply-wrap">
                ${supplyPopover}
                <button type="button" class="cbb-supply-btn bb-btn" id="btn-combat-supply" ${isEnemyTurn || supplyUsed ? 'disabled' : ''} title="Use Supply from Pack (1r cooldown)">
                  ${SVG_SUPPLY}<span>[Q] Supply</span>
                </button>
              </div>
            </div>
          </div>

          <div class="cbb-qm-col">
            <button type="button" class="cbb-qm-btn bb-btn" id="btn-combat-bait" ${isEnemyTurn || provCount <= 0 || (engine.isBossFight && engine.bossBaitUsed) ? 'disabled' : ''} title="${engine.isBossFight ? 'Consume 1 Provision to Stun Boss 1r (1/fight)' : 'Consume 1 Provision for 100% safe retreat'}">
              ${SVG_BAIT}<span>[B] Bait (${provCount})</span>
            </button>
            <button type="button" class="cbb-end-btn bb-btn-primary${canHoldVp ? ' hold-ready' : ''}" id="btn-combat-end-turn" ${isEnemyTurn ? 'disabled' : ''} title="${canHoldVp ? 'Hold without moving or attacking to gain +1 VP' : 'End current specialist turn'}">
              ${canHoldVp ? 'Hold (+1 VP) [Space]' : 'End Turn [Space]'}
            </button>
          </div>
        </div>
      `;
    }

    // 4. Diegetic Victory / Fled / Defeat Result Modal (4 horizontal crew cards + deduplicated milestones + PNG loot tray)
    let resultHtml = '';
    if (engine.outcome !== 'active' && engine.lastResult) {
      const r = engine.lastResult;
      const isVictory = r.outcome === 'victory';
      const isDefeat = r.outcome === 'defeat';

      const subtitleText = isVictory
        ? r.riskTier === 'lair'
          ? 'Blight Lair Cleared · 1.4× XP & Bonus Salvage'
          : r.riskTier === 'veteran'
            ? 'Off-Road Veteran · 1.25× XP'
            : r.riskTier === 'stalker'
              ? 'Night Stalker · 1.35× XP & 2× Silver'
              : r.gatekeeperId
                ? `${engine.encounterTitle} Defeated`
                : 'Road Skirmish · 1.0× XP'
        : isDefeat
          ? `Defeated by ${engine.encounterTitle}`
          : `Tactical Retreat · ${engine.encounterTitle}`;

      const unlockedSet = new Set<number>();
      const crewCards = r.crewOutcomes
        .map((co) => {
          if (isVictory) {
            co.unlockedMilestones.forEach((lv) => unlockedSet.add(lv));
          }
          const u = engine.units.find((x) => x.specialistId === co.id);
          const sp = SPECIALISTS[co.id];
          const req = getXpToNextLevel(co.newLevel);
          const curMember = u ? { level: co.newLevel, xp: u.xp } : { level: co.newLevel, xp: 0 };
          const xpBarPct =
            req > 0 ? Math.min(100, Math.round((((curMember.xp + co.xpAdded) % Math.max(1, req)) / req) * 100)) : 100;
          const lvBadge =
            isVictory && co.newLevel > co.oldLevel ? `Lv.${co.oldLevel} → Lv.${co.newLevel}` : `Lv.${co.newLevel}`;
          const hpLine = isDefeat
            ? '<div class="crm-card-hp fallen">Fallen · 0 HP</div>'
            : `<div class="crm-card-hp${co.revived ? ' revived' : ''}">${co.revived ? `Revived · ${co.hp} HP` : `HP ${co.hp}`}</div>`;
          const xpBlock = isVictory
            ? `<div class="crm-xp-bar"><div style="width:${xpBarPct}%"></div></div><div class="crm-card-xp">${co.xpAdded > 0 ? `+${co.xpAdded} XP` : 'No XP'}</div>`
            : '<div class="crm-card-xp muted">No XP</div>';

          return `
            <div class="crm-crew-card${isVictory && co.newLevel > co.oldLevel ? ' leveled' : ''}${isDefeat ? ' fallen' : ''}">
              <img class="crm-card-portrait" data-asset="${sp.portraitPath}" src="${this.resolveAssetSrc(sp.portraitPath)}" alt="${sp.primaryName}" />
              <div class="crm-card-name">${sp.primaryName}</div>
              <div class="crm-card-lv">${lvBadge}</div>
              ${xpBlock}
              ${hpLine}
            </div>
          `;
        })
        .join('');

      const uniqueMilestones = isVictory ? [...unlockedSet].sort((a, b) => a - b) : [];
      const milestoneStripHtml =
        isVictory && uniqueMilestones.length > 0
          ? `<div class="crm-milestone-strip">${uniqueMilestones
              .map((lv) => `<div class="crm-milestone-line">★ <strong>Lv.${lv} ${MILESTONE_LABELS[lv]?.title ?? ''}:</strong> ${MILESTONE_LABELS[lv]?.summary ?? ''}</div>`)
              .join('')}</div>`
          : '';

      const lootTilesHtml = isVictory
        ? `
          <div class="crm-loot-tray">
            <div class="crm-loot-tile">
              <div class="crm-loot-ico">${SVG_SILVER_COIN}</div>
              <div class="crm-loot-meta"><strong>+${r.silverReward}s</strong><span>Silver</span></div>
            </div>
            ${r.lootItems
              .map((it) => {
                const def = getItemDef(it.itemId);
                const icoPath = def?.iconPath ?? ITEM_CATALOG.war_salvage.iconPath;
                return `
                  <div class="crm-loot-tile">
                    <img class="crm-loot-ico-img" data-asset="${icoPath}" src="${this.resolveAssetSrc(icoPath)}" alt="${def?.name ?? it.itemId}" />
                    <div class="crm-loot-meta"><strong>${it.qty}×</strong><span>${def?.name ?? it.itemId}</span></div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

      const outcomeBannerHtml =
        isVictory && r.gatekeeperId
          ? '<div class="crm-creep-banner">Canyon Unsealed · -12% Village Blight Creep</div>'
          : isDefeat
            ? '<div class="crm-defeat-banner">Retreating to Ashenford Gate · Crew revived at 35% HP · -10% Silver · <span style="white-space: nowrap;">+4% Blight Creep</span></div>'
            : '';

      const buttonsHtml = isDefeat
        ? `
          <div class="crm-actions">
            <button type="button" class="scout-engage-btn bb-btn-danger" id="btn-combat-respawn">Respawn at Ashenford Gate</button>
            <button type="button" class="scout-fallback-btn bb-btn" id="btn-combat-load">Load Last Save</button>
          </div>
        `
        : `
          <div class="crm-actions">
            <button type="button" class="crm-continue-btn bb-btn-primary" id="btn-combat-continue">Return to Overworld</button>
          </div>
        `;

      resultHtml = `
        <div class="combat-result-backdrop">
          <div class="combat-result-modal bb-modal">
            <h2 class="crm-title ${r.outcome}">${
              isVictory
                ? r.gatekeeperId
                  ? 'GATEKEEPER SLAIN'
                  : 'VICTORY'
                : r.outcome === 'fled'
                  ? 'RETREATED SAFELY'
                  : 'EXPEDITION OVERWHELMED'
            }</h2>
            <div class="sb-divider bb-divider"></div>
            <div class="crm-badge">${subtitleText}${isVictory && r.antiFarmApplied ? ' · Anti-Low-Zone 0.5×' : ''}</div>
            ${outcomeBannerHtml}
            <div class="crm-crew-grid${r.crewOutcomes.length > 4 ? ' crm-grid-6' : ''}">${crewCards}</div>
            ${milestoneStripHtml}
            ${lootTilesHtml}
            ${buttonsHtml}
          </div>
        </div>
      `;
    }

    this.contentEl.innerHTML = `${bannerHtml}${turnHtml}${actionBarHtml}${resultHtml}`;
    hydrateCachedImages(this.contentEl);

    // Wire events cleanly
    this.contentEl.querySelector('#btn-combat-next-ally')?.addEventListener('click', () => {
      this.selectedSkillIdx = null;
      ctrl.cycleNextAlly();
    });
    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-pick-ally]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.pickAlly;
        if (id) {
          this.selectedSkillIdx = null;
          ctrl.selectAlly(id);
        }
      });
    });

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-skill-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.skillIdx) as 0 | 1 | 2;
        this.selectedSkillIdx = this.selectedSkillIdx === idx ? null : idx;
        ctrl.selectSkill(idx);
      });
    });

    this.contentEl.querySelector('#btn-combat-supply')?.addEventListener('click', () => {
      this.supplyMenuOpen = !this.supplyMenuOpen;
      this.render();
    });

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-supply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.supply as 'field_bandage' | 'blight_antidote' | 'waterskin';
        this.supplyMenuOpen = false;
        ctrl.triggerUseSupply(id, activeAlly?.id);
      });
    });

    this.contentEl.querySelector('#btn-combat-bait')?.addEventListener('click', () => {
      ctrl.triggerDropBait();
    });

    this.contentEl.querySelector('#btn-combat-end-turn')?.addEventListener('click', () => {
      this.selectedSkillIdx = null;
      ctrl.triggerEndTurn();
    });

    this.contentEl.querySelector('#btn-combat-continue')?.addEventListener('click', () => {
      ctrl.finalizeResult();
    });

    this.contentEl.querySelector('#btn-combat-respawn')?.addEventListener('click', () => {
      ctrl.finalizeResult('respawn');
    });

    this.contentEl.querySelector('#btn-combat-load')?.addEventListener('click', () => {
      ctrl.finalizeResult('load');
    });
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.containerEl.remove();
  }
}
