import type { StepCostResult, TerrainType } from '../data/terrain.ts';

export interface TileHoverPayload {
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  terrain: TerrainType;
  adjacent: boolean;
  cost: StepCostResult;
}

export interface FpsPayload {
  medianFps: number;
  low1Fps: number;
}

export interface EventMap {
  'state:changed': undefined;
  'tile:hover': TileHoverPayload;
  'tile:leave': undefined;
  'perf:fps': FpsPayload;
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
