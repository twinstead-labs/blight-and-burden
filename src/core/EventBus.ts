import type { TerrainType } from '../data/terrain.ts';
import type { WorldPathResult } from './Pathfinder.ts';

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
  'game:paused': boolean;
  'gfx:changed': 'high' | 'low';
  'camera:yaw': number;
  'camera:reset-north': undefined;
  'inventory:toggle': undefined;
  'inventory:changed': undefined;
  'interact:trigger': undefined;
  'save:request': string;
  'save:load': undefined;
  'save:new': undefined;
  'save:indicator': string;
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
