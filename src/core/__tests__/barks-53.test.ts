import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager.ts';
import {
  AMBIENT_COOLDOWN_MAX_MS,
  AMBIENT_COOLDOWN_MIN_MS,
  BarkSystem,
  DEFAULT_BARK_DURATION_MS,
  MIN_POST_BARK_GAP_MS,
  PER_BARK_COOLDOWN_MS,
  shouldTriggerLowSupplyBark,
} from '../BarkSystem.ts';
import { loadFromStorage, saveToStorage, type StorageLike } from '../SaveManager.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { BARKS_53 } from '../../data/barks53Data.ts';
import type { SpecialistId } from '../../data/specialists.ts';

const ROOT = process.cwd();

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Gate 5.3 — 28 Voiced Character Barks, Core Fallbacks, Cooldowns & Persistence', () => {
  it('stores all 28/28 bark MP3 files on disk with strictly relative assets/audio/barks/ URLs', () => {
    expect(BARKS_53.length).toBe(28);

    const counts: Record<SpecialistId, number> = {
      vanguard: 0,
      hunter: 0,
      cook: 0,
      herbalist: 0,
      scout: 0,
      tinker: 0,
    };

    const seenAudio = new Set<string>();
    for (const b of BARKS_53) {
      counts[b.role]++;
      expect(b.audioUrl.startsWith('assets/audio/barks/')).toBe(true);
      expect(b.audioUrl.endsWith('.mp3')).toBe(true);
      expect(b.audioUrl.startsWith('/')).toBe(false);
      expect(b.audioUrl.startsWith('public/')).toBe(false);
      expect(seenAudio.has(b.audioUrl)).toBe(false);
      seenAudio.add(b.audioUrl);

      const diskPath = path.join(ROOT, 'public', b.audioUrl);
      expect(existsSync(diskPath)).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(0);
    }

    expect(counts).toEqual({
      vanguard: 5,
      hunter: 5,
      cook: 5,
      herbalist: 5,
      scout: 4,
      tinker: 4,
    });
  });

  it('strictly gates Pip/Tamsin behind recruitment and falls back milestones cleanly to core crew', () => {
    const coreOnly = new Set<SpecialistId>(['vanguard', 'hunter', 'cook', 'herbalist']);

    // Broken Bridge without Tamsin -> falls back to Rowan (bark_hunter_poi)
    const sysBridge = new BarkSystem(new Set(), () => 0);
    const bridgeBark = sysBridge.tryTrigger('see_broken_bridge', coreOnly, 10_000);
    expect(bridgeBark?.id).toBe('bark_hunter_poi');
    expect(bridgeBark?.role).toBe('hunter');
    expect(bridgeBark?.text).toBe('Old stone ahead. Keep low and scan the roofline.');

    // Ruins without Pip (and Rowan POI fallback already spent) -> never leaks Pip
    sysBridge.clearActive(14_000);
    expect(sysBridge.tryTrigger('see_ruins', coreOnly, 18_000)).toBeNull();

    // Ruins fresh without Pip -> falls back to Rowan
    const sysRuins = new BarkSystem(new Set(), () => 0);
    const ruinsBark = sysRuins.tryTrigger('see_ruins', coreOnly, 10_000);
    expect(ruinsBark?.id).toBe('bark_hunter_poi');

    // Zone 3 & Gatekeeper without Tamsin -> fall back to Torin
    sysRuins.clearActive(14_000);
    expect(sysRuins.tryTrigger('enter_zone3', coreOnly, 18_000)?.id).toBe('bark_vanguard_zone3');
    sysRuins.clearActive(22_000);
    expect(sysRuins.tryTrigger('gatekeeper_defeated', coreOnly, 26_000)?.id).toBe('bark_vanguard_gatekeeper');

    // Dawn without Pip -> Torin; near_loot_cache without Pip -> null
    sysRuins.clearActive(30_000);
    expect(sysRuins.tryTrigger('time_dawn', coreOnly, 34_000)?.id).toBe('bark_vanguard_dawn');
    sysRuins.clearActive(38_000);
    expect(sysRuins.tryTrigger('near_loot_cache', coreOnly, 70_000)).toBeNull();

    // With Pip & Tamsin recruited -> their milestones & ambient barks fire cleanly
    const fullParty = new Set<SpecialistId>(['vanguard', 'hunter', 'cook', 'herbalist', 'scout', 'tinker']);
    const sysFull = new BarkSystem(new Set(), () => 0.1);
    expect(sysFull.tryTrigger('see_ruins', fullParty, 10_000)?.id).toBe('bark_scout_ruins');
    sysFull.clearActive(14_000);
    expect(sysFull.tryTrigger('see_broken_bridge', fullParty, 18_000)?.id).toBe('bark_tinker_bridge');
    sysFull.clearActive(22_000);
    expect(sysFull.tryTrigger('near_loot_cache', fullParty, 26_000)?.id).toBe('bark_scout_loot');
  });

  it('enforces max-1 active bark, 22-30s ambient cooldown, milestone preemption, and instant suppression', () => {
    const core = new Set<SpecialistId>(['vanguard', 'hunter', 'cook', 'herbalist']);
    const sys = new BarkSystem(new Set(), () => 0.5); // 26,000 ms ambient cooldown

    const first = sys.tryTrigger('enemy_spotted', core, 10_000);
    expect(first).not.toBeNull();

    // Max-1 active bark guard blocks overlapping milestone or ambient triggers
    expect(sys.tryTrigger('gate_exit', core, 11_000)).toBeNull();
    expect(sys.tryTrigger('time_dusk', core, 11_500)).toBeNull();

    // Tick at expiry clears active bark cleanly
    expect(sys.tick(10_000 + DEFAULT_BARK_DURATION_MS - 1)).toBe(false);
    expect(sys.tick(10_000 + DEFAULT_BARK_DURATION_MS)).toBe(true);
    expect(sys.getActiveBark()).toBeNull();

    // Immediately inside MIN_POST_BARK_GAP_MS -> blocked; after 3s gap -> one-time milestone preempts ambient cooldown
    const endT = 10_000 + DEFAULT_BARK_DURATION_MS;
    expect(sys.tryTrigger('gate_exit', core, endT + MIN_POST_BARK_GAP_MS - 1)).toBeNull();
    const milestone = sys.tryTrigger('gate_exit', core, endT + MIN_POST_BARK_GAP_MS);
    expect(milestone?.trigger).toBe('gate_exit');

    // Finish milestone; ambient trigger still blocked until ~26s after first ambient bark
    sys.clearActive(endT + 7_000);
    expect(sys.tryTrigger('time_dusk', core, 35_999)).toBeNull();
    expect(sys.getNextAmbientAllowedAtMs()).toBeGreaterThanOrEqual(10_000 + AMBIENT_COOLDOWN_MIN_MS);
    expect(sys.getNextAmbientAllowedAtMs()).toBeLessThanOrEqual(10_000 + AMBIENT_COOLDOWN_MAX_MS);
    expect(sys.tryTrigger('time_dusk', core, 36_000)).not.toBeNull();

    // Suppression immediately clears active bark & returns true
    expect(sys.setSuppressed(true, 36_500)).toBe(true);
    expect(sys.getActiveBark()).toBeNull();
    expect(sys.tryTrigger('enter_zone2', core, 45_000)).toBeNull();
    expect(sys.setSuppressed(false, 46_000)).toBe(false);
  });

  it('ducks Overworld ambience during character barks and recovers cleanly on end or clear', async () => {
    const state = new WorldProofState();
    const sources: Array<{
      loop: boolean;
      stopCount: number;
      onended: (() => void) | null;
    }> = [];

    const mockCtx = {
      state: 'running' as 'running' | 'suspended',
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      suspend: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      decodeAudioData: vi.fn(async () => ({ duration: 2.8 } as AudioBuffer)),
      createGain: vi.fn(() => {
        const g = {
          gain: {
            value: 0,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn((v: number) => {
              g.gain.value = v;
            }),
            linearRampToValueAtTime: vi.fn((v: number) => {
              g.gain.value = v;
            }),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        return g;
      }),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: { value: 20000 },
        Q: { value: 0.707 },
        connect: vi.fn(),
      })),
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null as AudioBuffer | null,
          loop: false,
          playbackRate: { value: 1 },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(() => {
            src.stopCount++;
          }),
          stopCount: 0,
        };
        sources.push(src);
        return src;
      }),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
    };

    const audio = new AudioManager(state, {
      createContext: () => mockCtx as unknown as AudioContext,
      createAudio: () =>
        ({
          loop: true,
          preload: 'auto',
          volume: 1,
          muted: false,
          paused: true,
          pause: vi.fn(),
          play: vi.fn().mockResolvedValue(undefined),
        }) as unknown as HTMLAudioElement,
      fetchAudio: vi.fn(async () => new ArrayBuffer(16)),
    });

    audio.unlockFromUserGesture();
    const onDur = vi.fn();
    audio.playCharacterBark('assets/audio/barks/bark_vanguard_gate.mp3', onDur);
    await new Promise((r) => setTimeout(r, 15));

    expect(audio.isBarkDuckingActive()).toBe(true);
    expect(onDur).toHaveBeenCalledWith(2800);

    // Trigger natural completion -> ambience ducking releases cleanly
    const barkSrc = sources.filter((s) => !s.loop)[0];
    expect(barkSrc).toBeDefined();
    barkSrc.onended?.();
    expect(audio.isBarkDuckingActive()).toBe(false);

    // Muted mode degrades cleanly without spawning audio or throwing
    state.toggleMute();
    audio.playCharacterBark('assets/audio/barks/bark_cook_gate.mp3');
    expect(sources.filter((s) => !s.loop).length).toBe(1);
    expect(audio.isBarkDuckingActive()).toBe(false);

    audio.destroy();
  });

  it('round-trips seenBarkIds cleanly in SaveManager with backward compatibility and NEW EXPEDITION reset', () => {
    const storage = makeMemoryStorage();
    const state = new WorldProofState();
    state.seenBarkIds.add('milestone:gate_exit');
    state.seenBarkIds.add('bark_vanguard_gate');

    saveToStorage(state.buildSavePayload(''), storage);
    const loaded = loadFromStorage(storage)!;
    expect(loaded.seenBarkIds).toEqual(['milestone:gate_exit', 'bark_vanguard_gate']);

    // Legacy save lacking seenBarkIds loads cleanly with empty seenBarkIds
    const legacy = { ...loaded };
    delete legacy.seenBarkIds;
    saveToStorage(legacy, storage);
    const loadedLegacy = loadFromStorage(storage)!;
    const restored = new WorldProofState();
    restored.seenBarkIds.add('stale');
    restored.applySavedState(loadedLegacy);
    expect(restored.seenBarkIds.size).toBe(0);

    // NEW EXPEDITION resets seenBarkIds atomically
    state.resetToNewExpedition();
    expect(state.seenBarkIds.size).toBe(0);
  });

  it('enforces 210s per-bark cooldown with camp reset and suppresses low-supply barks on Day 1 morning', () => {
    expect(PER_BARK_COOLDOWN_MS).toBe(210_000);
    expect(shouldTriggerLowSupplyBark(1, 'morning', 1, 0.1)).toBe(false);
    expect(shouldTriggerLowSupplyBark(1, 'day', 4, 0.9)).toBe(false);
    expect(shouldTriggerLowSupplyBark(1, 'day', 2, 0.9)).toBe(true);
    expect(shouldTriggerLowSupplyBark(2, 'morning', 5, 0.25)).toBe(true);

    const core = new Set<SpecialistId>(['vanguard', 'hunter', 'cook', 'herbalist']);
    const sys = new BarkSystem(new Set(), () => 0);
    const first = sys.tryTrigger('time_dusk', core, 10_000);
    expect(first).not.toBeNull();
    sys.clearActive(14_000);

    // Second eligible time_dusk variant plays after global ambient cooldown, then BOTH are locked for 210s
    const second = sys.tryTrigger('time_dusk', core, 45_000);
    expect(second).not.toBeNull();
    expect(second?.id).not.toBe(first?.id);
    sys.clearActive(49_000);
    expect(sys.tryTrigger('time_dusk', core, 80_000)).toBeNull();

    // After 210s elapses or after camping (resetPerBarkCooldowns), it can trigger again
    expect(sys.tryTrigger('time_dusk', core, 10_000 + PER_BARK_COOLDOWN_MS + 1)).not.toBeNull();
    sys.clearActive(10_000 + PER_BARK_COOLDOWN_MS + 5000);
    sys.resetPerBarkCooldowns();
    expect(sys.tryTrigger('time_dusk', core, 10_000 + PER_BARK_COOLDOWN_MS + 40_000)).not.toBeNull();
  });
});
