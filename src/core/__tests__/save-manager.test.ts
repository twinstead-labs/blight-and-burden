import { describe, expect, it } from 'vitest';
import {
  clearStorage,
  decodeFogGrid,
  encodeFogGrid,
  hasSavedGame,
  loadFromStorage,
  SAVE_STORAGE_KEY,
  saveToStorage,
  type StorageLike,
} from '../SaveManager.ts';
import { WorldProofState } from '../WorldProofState.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('SaveManager (Gate 3.1)', () => {
  it('compresses and restores a 400x560 FoW grid well under 40 KB', () => {
    const grid = new Uint8Array(400 * 560);
    for (let z = 300; z < 520; z++) {
      for (let x = 140; x < 260; x++) {
        grid[z * 400 + x] = (x + z) % 2 === 0 ? 255 : 0;
      }
    }
    const encoded = encodeFogGrid(grid);
    expect(encoded.length).toBeLessThan(40000);

    const decoded = decodeFogGrid(encoded, grid.length);
    expect(decoded).not.toBeNull();
    expect(decoded![300 * 400 + 140]).toBe(255);
    expect(decoded![10 * 400 + 10]).toBe(0);
  });

  it('round-trips full WorldProofState via SaveManager storage', () => {
    const storage = createMemoryStorage();
    const stateA = new WorldProofState();
    stateA.partyX = 312.5;
    stateA.partyZ = 744.25;
    stateA.cameraYaw = 1.25;
    stateA.silver = 42;
    stateA.cycleTransport(true); // mule
    stateA.inventory.addItem('broken_relic', 1);
    stateA.clearedLairIds.add('lair_z1_west');
    stateA.syncInventoryChanges();

    const payload = stateA.buildSavePayload(encodeFogGrid(new Uint8Array(400 * 560)));
    expect(payload.clearedLairIds).toEqual(['lair_z1_west']);
    expect(saveToStorage(payload, storage)).toBe(true);
    expect(hasSavedGame(storage)).toBe(true);

    const rawLen = storage.store.get(SAVE_STORAGE_KEY)?.length ?? 999999;
    expect(rawLen).toBeLessThan(40000);

    const loaded = loadFromStorage(storage);
    expect(loaded).not.toBeNull();

    const stateB = new WorldProofState();
    stateB.applySavedState(loaded!);
    expect(stateB.partyX).toBeCloseTo(312.5, 4);
    expect(stateB.partyZ).toBeCloseTo(744.25, 4);
    expect(stateB.cameraYaw).toBeCloseTo(1.25, 4);
    expect(stateB.silver).toBe(42);
    expect(stateB.transport).toBe('mule');
    expect(stateB.inventory.getItemCount('broken_relic')).toBe(1);
    expect(stateB.provisions).toBe(stateA.provisions);
    expect(stateB.clearedLairIds.has('lair_z1_west')).toBe(true);

    clearStorage(storage);
    expect(hasSavedGame(storage)).toBe(false);
  });

  it('recovers gracefully from corrupt JSON or mismatched version', () => {
    const storage = createMemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, '{not-valid-json');
    expect(loadFromStorage(storage)).toBeNull();

    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify({ version: 99, partyX: 0 }));
    expect(loadFromStorage(storage)).toBeNull();
    expect(decodeFogGrid('!!!bad-base64!!!', 100)).toBeNull();
  });
});
