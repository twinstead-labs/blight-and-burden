import type { SpecialistId } from '../data/specialists.ts';
import type { TerrainType } from '../data/terrain.ts';
import type { CombatEngine, CombatResult } from './CombatEngine.ts';
import type { EpilogueReport } from './EpilogueSystem.ts';
import type { WorldPathResult } from './Pathfinder.ts';
import type { RecruitId } from './RecruitmentSystem.ts';
import type { ZoneId } from './WorldMap.ts';

export interface WorldHoverPayload {
  worldX: number;
  worldZ: number;
  screenX: number;
  screenY: number;
  terrain: TerrainType;
  terrainLabel: string;
  poiName?: string;
  patrolLabel?: string;
  pathResult: WorldPathResult;
}

export interface FpsPayload {
  medianFps: number;
  low1Fps: number;
  calls?: number;
  triangles?: number;
  gfxQuality?: 'high' | 'low';
  shadowMapSize?: number;
}

export interface LoadingProgressPayload {
  loaded: number;
  total: number;
  done: boolean;
}

export interface FacilityBadgeScreenItem {
  id: 'blacksmith' | 'apothecary' | 'stables' | 'wall';
  label: string;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export interface ToastPayload {
  text: string;
  tone?: 'info' | 'amber' | 'blight';
}

export interface CombatController {
  selectSkill: (idx: 0 | 1 | 2 | null) => void;
  selectAlly: (unitId: string) => void;
  cycleNextAlly: () => void;
  triggerEndTurn: () => void;
  triggerDropBait: () => void;
  triggerUseSupply: (itemId: 'field_bandage' | 'blight_antidote' | 'waterskin', targetAllyId?: string) => void;
  finalizeResult: (recoveryAction?: 'respawn' | 'load') => void;
  isAnimating: () => boolean;
  getDisplayedHp: (unitId: string) => number;
}

export type CombatSfxKind =
  | 'combat_start'
  | 'sword_hit'
  | 'bow_shoot'
  | 'shield_block'
  | 'magic_cast'
  | 'hit_flesh_monster'
  | 'hit_flesh_boss'
  | 'hit_flesh_player_men'
  | 'monster_roar'
  | 'monster_die'
  | 'monster_boss_die'
  | 'player_die'
  | 'heal_potion'
  | 'victory'
  | 'defeat'
  | 'vp_hold';

export interface BarkShowPayload {
  id: string;
  role: SpecialistId;
  speakerName: string;
  portraitPath: string;
  text: string;
  durationMs: number;
}

export interface BarkPosPayload {
  visible: boolean;
  screenX: number;
  screenY: number;
}

export interface EventMap {
  'state:changed': undefined;
  'world:hover': WorldHoverPayload;
  'world:leave': undefined;
  'perf:fps': FpsPayload;
  'loading:progress': LoadingProgressPayload;
  'village:badges': FacilityBadgeScreenItem[];
  'toast:show': ToastPayload;
  'audio:mute-changed': boolean;
  'audio:volume-changed': number;
  'audio:suspended': boolean;
  'audio:campfire-overlay': boolean;
  'game:paused': boolean;
  'gfx:changed': 'high' | 'low';
  'camera:yaw': number;
  'camera:reset-north': undefined;
  'inventory:toggle': undefined;
  'inventory:changed': undefined;
  'interact:trigger': undefined;
  'camp:open': undefined;
  'camp:close': undefined;
  'camp:ambush-start': { zone: ZoneId; surprised: boolean };
  'map:toggle': undefined;
  'map:open': undefined;
  'map:close': undefined;
  'village:open': 'blacksmith' | 'apothecary' | 'stables' | 'wall' | undefined;
  'village:close': undefined;
  'recruit:open': { recruitId: RecruitId };
  'recruit:close': undefined;
  'party:recruited': { recruitId: RecruitId; specialistId: SpecialistId; name: string };
  'village:upgraded': { facilityId: 'blacksmith' | 'apothecary' | 'stables' | 'wall'; level: number };
  'save:request': string;
  'save:load': undefined;
  'save:new': undefined;
  'save:indicator': string;
  'combat:start': { engine: CombatEngine; controller: CombatController };
  'combat:ui-sync': undefined;
  'combat:ended': { result: CombatResult; recoveryAction?: 'respawn' | 'load' };
  'combat:sfx': CombatSfxKind;
  'combat:battle-ambience': boolean;
  'combat:scout-warning': {
    gatekeeperId?: 'z1' | 'z2';
    isFinalBoss?: boolean;
    leadLinedReady?: boolean;
    bossName: string;
    recommendedLevel: number;
    partyAvgLevel: number;
    zone: ZoneId;
  };
  'combat:scout-decision': { engage: boolean; gatekeeperId?: 'z1' | 'z2'; isFinalBoss?: boolean };
  'epilogue:open': EpilogueReport;
  'epilogue:close': undefined;
  'campaign:failed': undefined;
  'story:play-prologue': undefined;
  'story:play-epilogue': EpilogueReport;
  'story:cutscene-state': boolean;
  'bark:show': BarkShowPayload;
  'bark:position': BarkPosPayload;
  'bark:clear': undefined;
}

type Listener<T> = (payload: T) => void;

class TypedEventBus {
  private listeners = new Map<keyof EventMap, Set<Listener<unknown>>>();

  on<K extends keyof EventMap>(event: K, fn: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => set!.delete(fn as Listener<unknown>);
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<EventMap[K]>)(payload);
    }
  }
}

export const EventBus = new TypedEventBus();
