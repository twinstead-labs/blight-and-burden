import type { SpecialistId } from '../data/specialists.ts';
import type { TransportTier } from '../data/terrain.ts';
import type { CampBuffState } from './CampSystem.ts';
import type { EndingTierId } from './EpilogueSystem.ts';
import type { SerializedGridInventory } from './GridInventory.ts';
import type { ActivePatrolRecord } from './MonsterSpawner.ts';
import type { VillageLevels } from './VillageEconomy.ts';
import type { GatekeeperFlags } from './WorldMap.ts';

export const SAVE_STORAGE_KEY = 'blight_burden_save_v1';
export const SAVE_VERSION = 1;

export interface SavedCrewMember {
  id: SpecialistId;
  name: string;
  level: number;
  xp?: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  sustenance: number;
  maxSustenance: number;
  blighted: boolean;
}

export interface CampaignTelemetry {
  monstersSlain: number;
  expeditionsFound: number;
  fallenCrew: number;
  dilemmasResolved: number;
}

export interface SavePayloadV1 {
  version: 1;
  savedAt: string;
  partyX: number;
  partyZ: number;
  cameraYaw: number;
  inAshenford: boolean;
  fogRevealed: string;
  day: number;
  timeOfDayMinutes: number;
  blightCreep: number;
  silver: number;
  valorPoints: number;
  transportTier: TransportTier;
  wheelIntegrity: number;
  muleCalmness: number;
  party: SavedCrewMember[];
  inventory: SerializedGridInventory;
  lootedPois: string[];
  discoveredPois: string[];
  lootedSalvageIds: string[];
  visitedWaystations: string[];
  discoveredHavens?: string[];
  gatekeepersDefeated: GatekeeperFlags;
  telemetry: CampaignTelemetry;
  activePatrols?: ActivePatrolRecord[];
  defeatedPatrolIds?: string[];
  clearedLairIds?: string[];
  recruitedIds?: string[];
  villageLevels?: VillageLevels;
  unlockedTransportTier?: TransportTier;
  campBuff?: CampBuffState | null;
  leadLinedPartitionInstalled?: boolean;
  leadLiningSchematicFound?: boolean;
  waterskinBuffDistRemainingM?: number;
  finalBossDefeated?: boolean;
  carryingBlightCore?: boolean;
  pursuitClearedIds?: string[];
  campaignCompleted?: boolean;
  endingTier?: EndingTierId | null;
  seenBarkIds?: string[];
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Compresses the 400x560 FogOfWar explored byte array into a 1-bit RLE + Base64 string (<< 35 KB).
 */
export function encodeFogGrid(grid: Uint8Array): string {
  const tokens: number[] = [];
  let i = 0;
  while (i < grid.length) {
    const bit = grid[i] >= 64 ? 1 : 0;
    let run = 1;
    while (i + run < grid.length && run < 127 && (grid[i + run] >= 64 ? 1 : 0) === bit) {
      run++;
    }
    tokens.push((bit << 7) | run);
    i += run;
  }
  return bytesToBase64(new Uint8Array(tokens));
}

export function decodeFogGrid(encoded: string, expectedLen: number): Uint8Array | null {
  if (!encoded || typeof encoded !== 'string') return null;
  try {
    const bytes = base64ToBytes(encoded);
    const out = new Uint8Array(expectedLen);
    let cursor = 0;
    for (let i = 0; i < bytes.length; i++) {
      const token = bytes[i];
      const bit = (token & 0x80) !== 0 ? 255 : 0;
      const run = token & 0x7f;
      if (run === 0 || cursor + run > expectedLen) {
        return null;
      }
      if (bit > 0) {
        out.fill(255, cursor, cursor + run);
      }
      cursor += run;
    }
    return cursor === expectedLen ? out : null;
  } catch {
    return null;
  }
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

export function isValidSavePayload(val: unknown): val is SavePayloadV1 {
  if (!val || typeof val !== 'object') return false;
  const o = val as Partial<SavePayloadV1>;
  return (
    o.version === SAVE_VERSION &&
    typeof o.partyX === 'number' &&
    Number.isFinite(o.partyX) &&
    typeof o.partyZ === 'number' &&
    Number.isFinite(o.partyZ) &&
    typeof o.day === 'number' &&
    typeof o.timeOfDayMinutes === 'number' &&
    Array.isArray(o.party) &&
    o.party.length > 0 &&
    Boolean(o.inventory && Array.isArray(o.inventory.items)) &&
    typeof o.fogRevealed === 'string'
  );
}

export function saveToStorage(payload: SavePayloadV1, storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadFromStorage(storage: StorageLike | null = getDefaultStorage()): SavePayloadV1 | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidSavePayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearStorage(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function hasSavedGame(storage: StorageLike | null = getDefaultStorage()): boolean {
  return loadFromStorage(storage) !== null;
}
