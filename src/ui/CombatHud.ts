import { describeCombatStatus, type CombatEngine, type CombatUnit } from '../core/CombatEngine.ts';
import { EventBus, type CombatController } from '../core/EventBus.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { getEnemyPortraitUrl, getSkillIconUrl } from '../data/combatArtSlots.ts';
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
    case 'shield': // Shield Bash: kite shield + impact shockwave
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3 4.5 5.8v5.8c0 4.6 2.8 7.7 6.5 9.2 3.7-1.5 6.5-4.6 6.5-9.2V5.8L11 3Z"/><path d="M18.5 8.5c1.5 1.3 2.2 2.4 2.2 3.5s-.7 2.2-2.2 3.5M19.8 6l1.7-1.2M19.8 18l1.7 1.2"/></svg>';
    case 'bulwark': // Iron Bulwark: heavy reinforced tower shield + rivets
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v7.5c0 4.7-3 8-7 9.5-4-1.5-7-4.8-7-9.5V4Z"/><path d="M12 4v17M5 9.5h14"/><circle cx="8.5" cy="7" r="0.8" fill="currentColor"/><circle cx="15.5" cy="7" r="0.8" fill="currentColor"/></svg>';
    case 'cleave': // Sundering Cleave: wide curved greatsword slash arc
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18.5C9.5 17 15.5 12 19 4.5"/><path d="M4.5 19 10 13.5m-3.5 3.5-2.5 2.5m4-4 2 2"/><path d="M7 9.5C11.5 5 16.5 3.5 20.5 4.2c-.8 4.2-3 9.2-8.2 12.8"/></svg>';
    case 'bow': // Bodkin Shot: drawn warbow with nocked arrow
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5c6 2.8 8.5 6 8.5 8.5S13 17.7 7 20.5"/><path d="M7 3.5 4.5 12 7 20.5"/><path d="M4.5 12h16m-3.2-2.6L20.5 12l-3.2 2.6"/></svg>';
    case 'snipe': // Heartseeker: piercing bodkin arrowhead + target reticle
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.5"/><path d="M12 2.5v3m0 13v3M2.5 12h3m13 0h3"/><path d="m12 7 2.4 6-2.4-1.3L9.6 13 12 7Z" fill="currentColor" stroke="none"/></svg>';
    case 'volley': // Pinning Volley: 3 arrows plunging downward into the ground
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4v14m-2-2.5L6.5 18l2-2.5"/><path d="M12 3v15m-2-2.5L12 18l2-2.5"/><path d="M17.5 4v14m-2-2.5L17.5 18l2-2.5"/><path d="M3.5 20h17"/></svg>';
    case 'dirks': // Twin Dirks: crossed twin daggers with motion trail
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m5 19 13-13-1 4-9 9H5Z"/><path d="m19 19-13-13 4 1 9 9v3Z"/><path d="M4 14.5 7.5 18m12.5-3.5L16.5 18"/></svg>';
    case 'expose': // Mark Prey: cracked shield / sharp predator eye
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6Z"/><path d="M12 8.5 13.4 12 12 15.5 10.6 12 12 8.5Z" fill="currentColor" stroke="none"/><path d="m4 4 4 3m12-3-4 3"/></svg>';
    case 'shadow': // Shadowstep: hooded rogue silhouette + curved blade
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18c0-3.5 1.8-6 5-6s5 2.5 5 6"/><path d="M8.5 11.5C8.5 7 10 4.5 12 4c2 .5 3.5 3 3.5 7.5"/><path d="M15.5 16.5c2.2-.8 4-2.5 5-5l-3.5 1.2"/><path d="M3.5 9h3.5M4.5 12.5h2.5"/></svg>';
    case 'cleaver': // Cleaver Hew: heavy broad butcher cleaver
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 19.5 5.2-5.2"/><path d="M8.5 13.2 16 4l4 4.2-7.5 9-4-4Z"/><circle cx="16.5" cy="7.5" r="0.9" fill="currentColor" stroke="none"/></svg>';
    case 'flare': // Hearth Brew: steaming iron camp pot / tankard
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 10.5h9.5v6a3 3 0 0 1-3 3H9.5a3 3 0 0 1-3-3v-6Z"/><path d="M16 12h2a2 2 0 0 1 0 4h-2"/><path d="M9 7.5c0-1.2 1-1.8 1-3M12.5 7.5c0-1.2 1-1.8 1-3"/></svg>';
    case 'rally': // Bonebreaker: heavy iron maul strike
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m5 19 8.5-8.5"/><path d="m11 5.5 7.5 7.5-3 3-7.5-7.5 3-3Z"/><path d="M17.5 4.5 20 7M4 15.5l1.5 1.5"/></svg>';
    case 'wrench': // Sapper's Maul: heavy iron siege hammer
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9.5V20"/><path d="M5.5 4.5h13l-1.5 5H7l-1.5-5Z"/><path d="M10 20h4"/></svg>';
    case 'trap': // Iron Snare: jagged iron bear-trap jaws
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 14.5C5.2 9.5 8.5 7 12 7s6.8 2.5 8.5 7.5"/><path d="M5.5 14.5 7 10.5l2 3 3-4 3 4 2-3 1.5 4"/><circle cx="12" cy="17.5" r="2.5"/><path d="M4 17.5h5.5m5 0H20"/></svg>';
    case 'breach': // Powder Keg: banded wooden barrel with lit fuse spark
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7h8c1.3 2.5 1.3 9.5 0 12H8c-1.3-2.5-1.3-9.5 0-12Z"/><path d="M7.3 11h9.4M7.3 15h9.4"/><path d="M12 7c.2-1.8 1.4-3 3-3.2"/><path d="M16.5 3.5 18 2m-.8 3.2L19 5.5M15 2l-.4 1.2"/></svg>';
    case 'lancet': // Bitterthorn: gnarled thorny branch / staff
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19.5c3-5.2 7.2-10 13.5-14.5"/><path d="m9.5 14-3-1.2m5.5-2.8-1-3.2m3.8.5 3.2.5M14.5 10l2.2 2.2"/></svg>';
    case 'triage': // Field Poultice: herbal leaves + apothecary vial (NO medical cross)
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 6.5h4v2l2.5 4.2V19a1.8 1.8 0 0 1-1.8 1.8H7.8A1.8 1.8 0 0 1 6 19v-6.3l2.5-4.2v-2Z"/><path d="M7.8 4.5h5.4"/><path d="M14.5 14c2.8-.2 5-2.5 5-5.5-2.8.2-5 2.5-5 5.5Z"/></svg>';
    case 'mist': // Purging Censer: swinging medieval censer with incense wisps
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v5m-3.2 2.5h6.4l1.2 4.5a4.5 4.5 0 0 1-8.8 0l1.2-4.5Z"/><path d="M5.5 7.5c-.8-1.2.4-2.5 1.5-3.2M18.5 7.5c.8-1.2-.4-2.5-1.5-3.2M12 19.5v2"/></svg>';
  }
}

const SVG_SUPPLY =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M9 6V4h6v2M12 10v6m-3-3h6"/></svg>';

const SVG_BAIT =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 15c0-4 3-7 7-7s5 2.5 5 5c0 3.5-3.5 6-7 6-3 0-5-1.5-5-4Z"/><path d="M16 7l3-3"/></svg>';

const SVG_ENEMY_BOSS =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2.5 5 5 2.5 8 5l3-2.5L13.5 5v1.5h-11V5Zm1 2.8a4.5 4.5 0 0 0 9 0V6.8h-9v1Zm2.3 1.4a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Zm4.4 0a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8ZM5.5 13.8v-1.6h5v1.6h-5Z"/></svg>';

const SVG_ENEMY_BEAST =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2.5 3.5 5.2 6.2c.9-.5 1.8-.7 2.8-.7s1.9.2 2.8.7l2.7-2.7-.4 4.2c.6.8.9 1.7.9 2.7 0 2.3-2.6 4.1-6 4.1s-6-1.8-6-4.1c0-1 .3-1.9.9-2.7l-.4-4.2ZM5.8 9.2a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8Zm4.4 0a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8ZM6.2 12.6l.8-1.3.9 1.1 1-1.1.9 1.3h-3.6Z"/></svg>';

const SVG_ENEMY_RAIDER =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5a4.8 4.8 0 0 0-4.8 4.8c0 1.6.8 3 2 3.8V12h5.6v-1.9c1.2-.8 2-2.2 2-3.8A4.8 4.8 0 0 0 8 1.5ZM6.2 7.2a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm3.6 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>';

const SVG_BOSS_CROWN =
  '<svg class="ctr-boss-crown" width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2 12.5h12v1.8H2v-1.8Zm0-1L1 5l4 3 3-4.5L11 8l4-3-1 6.5H2Z"/></svg>';

function enemyEmblemSvg(u: CombatUnit): string {
  if (u.isBoss) return SVG_ENEMY_BOSS;
  if (u.monsterKind === 'wolf' || u.monsterKind === 'drake') return SVG_ENEMY_BEAST;
  return SVG_ENEMY_RAIDER;
}

const SVG_SILVER_COIN =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#3a3f46" stroke="#c8d0d8" stroke-width="1.7"/><circle cx="12" cy="12" r="5.5" stroke="#9aa3ae" stroke-width="1.2"/><path d="M12 8.5v7M10 10.5h4" stroke="#e4ebf2" stroke-width="1.4" stroke-linecap="round"/></svg>';

function shortTurnLabel(u: CombatUnit): string {
  switch (u.monsterKind) {
    case 'boss_maw':
      return 'Maw';
    case 'boss_warrok':
      return 'Warrok';
    case 'boss_mutant':
      return 'Progenitor';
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
      if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        e.stopPropagation();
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

    // Build full round turn-order list (up to 12 living units on 1 single row; acted units stay visible & dimmed)
    const livingAllies = engine.units.filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);
    const actedAllies = livingAllies.filter((u) => u.actedThisRound);
    const unactedAllies = livingAllies.filter((u) => !u.actedThisRound);
    const orderedUnactedAllies =
      activeAlly && !activeAlly.actedThisRound
        ? [activeAlly, ...unactedAllies.filter((a) => a.id !== activeAlly.id)]
        : unactedAllies;

    const allSlots = engine.turnSlots.slice(0, 12);
    let actedAllyCursor = 0;
    let readyAllyCursor = 0;
    const ribbonTokensHtml = allSlots
      .map((s, idx) => {
        const isCurrentSlot = idx === engine.turnCursor;
        const isPastSlot = idx < engine.turnCursor;

        if (s.team === 'enemy') {
          const eu = engine.getUnit(s.enemyId ?? '');
          if (!eu || eu.hp <= 0) return '';
          const spent = isPastSlot || eu.actedThisRound;
          const enemyArt = getEnemyPortraitUrl(eu.monsterKind);
          const enemyAvatar = enemyArt
            ? `<img class="ctr-portrait" data-asset="${enemyArt}" src="${this.resolveAssetSrc(enemyArt)}" alt="${eu.name}" />`
            : `<span class="ctr-enemy-emblem">${enemyEmblemSvg(eu)}</span>`;
          const crown = eu.isBoss ? SVG_BOSS_CROWN : '';
          const spentMark = spent ? '<span class="ctr-spent-dot" title="Acted this round">✓</span>' : '';
          return `<span class="ctr-token enemy${eu.isBoss ? ' boss' : ''}${isCurrentSlot ? ' active' : ''}${spent ? ' spent' : ''}" title="${eu.name} (${eu.hp}/${eu.maxHp} HP)">${enemyAvatar}${crown}<span class="ctr-lbl">${shortTurnLabel(eu)}</span>${spentMark}</span>`;
        }

        const au = isPastSlot
          ? actedAllies[actedAllyCursor++] ?? orderedUnactedAllies[readyAllyCursor++]
          : orderedUnactedAllies[readyAllyCursor++] ?? actedAllies[actedAllyCursor++];
        if (!au) return '';
        const sp = au.specialistId ? SPECIALISTS[au.specialistId] : undefined;
        const spent = au.actedThisRound || isPastSlot;
        const isCur = !spent && activeAlly?.id === au.id;
        const portraitHtml = sp
          ? `<img class="ctr-portrait" data-asset="${sp.portraitPath}" src="${this.resolveAssetSrc(sp.portraitPath)}" alt="${au.name}" />`
          : '';
        const spentMark = spent ? '<span class="ctr-spent-dot" title="Acted this round">✓</span>' : '';
        return `<button type="button" class="ctr-token ally${isCur ? ' selected' : ''}${isCurrentSlot ? ' active' : ''}${spent ? ' spent' : ''}" data-pick-ally="${au.id}" ${isEnemyTurn || spent ? 'disabled' : ''} title="${au.name} · Lv.${au.level} (${au.hp}/${au.maxHp} HP)">${portraitHtml}<span class="ctr-lbl">${au.name.split(' ')[0]}</span>${spentMark}</button>`;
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
          const artUrl = getSkillIconUrl(sk.id);
          const iconInner = artUrl
            ? `<img class="csc-art-img" data-asset="${artUrl}" src="${this.resolveAssetSrc(artUrl)}" alt="${sk.name}" />`
            : skillSvg(sk.iconKey);
          const tipNote = upgHint ? `<div class="csc-tip-note">${upgHint}</div>` : '';
          return `
            <div class="combat-skill-wrap">
              <button type="button" class="combat-skill-card${sel}" data-skill-idx="${i}" ${!canAfford || spent ? 'disabled' : ''} aria-label="${sk.name}: ${sk.summary}">
                <div class="csc-meta-head">
                  <span class="csc-key">[${i + 1}]</span>
                  <span class="csc-vp">${sk.vpCost}VP</span>
                </div>
                <div class="csc-icon-slot">
                  <div class="csc-icon${artUrl ? ' has-art' : ''}">${iconInner}</div>
                </div>
                <div class="csc-name">${sk.name}</div>
              </button>
              <div class="csc-tooltip bb-tooltip" role="tooltip">
                <div class="csc-tip-head"><strong>${sk.name}</strong><span>${sk.vpCost} VP · r=${sk.minRange}–${sk.maxRange}</span></div>
                <div class="csc-tip-body">${sk.summary}</div>
                ${tipNote}
              </div>
            </div>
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
      const statusBadges = activeAlly.statuses
        .filter((st) => st.rounds > 0)
        .map((st) => {
          const d = describeCombatStatus(st, activeAlly);
          const safeTip = d.tooltip.replace(/"/g, '&quot;');
          const safeTitle = `${d.label} (${d.turns}t${d.stacks > 1 ? ` · ×${d.stacks}` : ''})`;
          return `
            <span class="cbb-status-badge ${d.tone}" tabindex="0" aria-label="${safeTip}">
              <span class="csb-dot"></span>
              <span>${d.badgeText}</span>
              <div class="cbb-status-tip bb-tooltip" role="tooltip">
                <strong>${safeTitle}</strong>
                <div>${d.tooltip}</div>
              </div>
            </span>
          `;
        })
        .join('');
      const statusRowHtml = statusBadges
        ? `<div class="cbb-status-row" aria-label="Active Status Effects">${statusBadges}</div>`
        : '';

      actionBarHtml = `
        <div class="combat-bottom-bar bb-hud-strip">
          <div class="cbb-unit-card">
            <div class="cbb-unit-top">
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
            ${statusRowHtml}
          </div>

          <div class="cbb-center-col">
            <div class="cbb-vp-row">
              <span class="cbb-vp-lbl">VALOR POINTS ${engine.valorPoints}/${engine.maxValorPoints}</span>
              <div class="cbb-vp-pips">${vpPips}</div>
            </div>
            <div class="cbb-skills-row">${skillsHtml}</div>
          </div>

          <div class="cbb-qm-col">
            <div class="cbb-qm-top">
              <div class="cbb-supply-wrap">
                ${supplyPopover}
                <button type="button" class="cbb-supply-btn bb-btn" id="btn-combat-supply" ${isEnemyTurn || supplyUsed ? 'disabled' : ''} title="Use Supply from Pack [I] (1r cooldown)">
                  ${SVG_SUPPLY}<span>[I] Supply</span>
                </button>
              </div>
              <button type="button" class="cbb-qm-btn bb-btn" id="btn-combat-bait" ${isEnemyTurn || provCount <= 0 || (engine.isBossFight && engine.bossBaitUsed) ? 'disabled' : ''} title="${engine.isBossFight ? 'Consume 1 Provision to Stun Boss 1r (1/fight)' : 'Consume 1 Provision for 100% safe retreat'}">
                ${SVG_BAIT}<span>[B] Bait (${provCount})</span>
              </button>
            </div>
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
              : r.isFinalBoss
                ? 'Zone 3 Boss Crater · Core Extracted · -15% Blight Creep'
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
        isVictory && r.isFinalBoss
          ? '<div class="crm-creep-banner">Return to Ashenford Garrison-Town with the Blight Core! · -15% Village Blight Creep</div>'
          : isVictory && r.gatekeeperId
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
                ? r.isFinalBoss
                  ? 'PROGENITOR SLAIN · BLIGHT CORE SECURED'
                  : r.gatekeeperId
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
