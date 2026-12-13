import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { computeViewportPixelRatio } from '../../scenes/DioramaScene.ts';
import { FOW_MOVE_THRESHOLD_M, FOW_UPLOAD_INTERVAL_MS, FogOfWarController } from '../../scenes/FogOfWar.ts';

function makeAudioMockCtx(withCompressor: boolean) {
  const makeGain = () => ({
    gain: {
      value: 0,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const base: Record<string, unknown> = {
    state: 'running',
    sampleRate: 44100,
    currentTime: 0,
    destination: { isDest: true },
    resume: vi.fn().mockResolvedValue(undefined),
    suspend: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createGain: vi.fn(makeGain),
    createBiquadFilter: vi.fn(() => ({ type: 'lowpass', frequency: { value: 20000 }, Q: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() })),
    createStereoPanner: vi.fn(() => ({ pan: { value: 0 }, connect: vi.fn() })),
    decodeAudioData: vi.fn(async () => ({ duration: 2 } as unknown as AudioBuffer)),
    createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(44100) })),
    createBufferSource: vi.fn(() => ({ buffer: null, loop: false, playbackRate: { value: 1 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() })),
    createOscillator: vi.fn(() => ({ type: 'sine', frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() })),
    createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
  };
  if (withCompressor) {
    base.createDynamicsCompressor = vi.fn(() => ({
      threshold: { value: -2 },
      knee: { value: 6 },
      ratio: { value: 12 },
      attack: { value: 0.003 },
      release: { value: 0.12 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
  }
  return base;
}

describe('Gate 5.1C-1 — Audio Master Limiter, Pixel Ratio Caps & FoW GPU Throttle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps Tier-2 bus nominals below 0.95, enables DynamicsCompressor limiter when available, and falls back safely when missing', () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });

    const amWithLimiter = new AudioManager(new WorldProofState(), {
      createContext: () => makeAudioMockCtx(true) as unknown as AudioContext,
      createAudio: (src) => ({ src, loop: false, preload: 'auto', volume: 1, muted: false, crossOrigin: null, currentTime: 0, pause: vi.fn(), play: vi.fn().mockResolvedValue(undefined) } as unknown as HTMLAudioElement),
      fetchAudio: async () => new ArrayBuffer(8),
    });
    amWithLimiter.unlockFromUserGesture();
    const snapWith = amWithLimiter.getBusStructureSnapshot();
    expect(snapWith.hasMasterBus).toBe(true);
    expect(snapWith.hasMasterLimiter).toBe(true);
    expect(snapWith.ambienceNominal).toBeLessThan(0.95);
    expect(snapWith.footstepNominal).toBeLessThan(0.95);
    expect(snapWith.combatMusicNominal).toBeLessThan(0.95);
    expect(snapWith.combatSfxNominal).toBeLessThan(0.95);
    amWithLimiter.destroy();

    const amFallback = new AudioManager(new WorldProofState(), {
      createContext: () => makeAudioMockCtx(false) as unknown as AudioContext,
      createAudio: (src) => ({ src, loop: false, preload: 'auto', volume: 1, muted: false, crossOrigin: null, currentTime: 0, pause: vi.fn(), play: vi.fn().mockResolvedValue(undefined) } as unknown as HTMLAudioElement),
      fetchAudio: async () => new ArrayBuffer(8),
    });
    expect(() => amFallback.unlockFromUserGesture()).not.toThrow();
    const snapFallback = amFallback.getBusStructureSnapshot();
    expect(snapFallback.hasMasterBus).toBe(true);
    expect(snapFallback.hasMasterLimiter).toBe(false);
    amFallback.destroy();
  });

  it('caps viewport pixel ratio dynamically by maxRenderPixels across 720p, 1080p, and 1440p', () => {
    const pr720High = computeViewportPixelRatio('high', 1280, 720, 2);
    const pr720Low = computeViewportPixelRatio('low', 1280, 720, 2);
    expect(pr720High).toBeCloseTo(1.5, 2);
    expect(pr720Low).toBeCloseTo(1.0, 2);

    const pr1080High = computeViewportPixelRatio('high', 1920, 1080, 2);
    const pr1080Low = computeViewportPixelRatio('low', 1920, 1080, 2);
    expect(1920 * 1080 * pr1080High * pr1080High).toBeLessThanOrEqual(2_100_500);
    expect(1920 * 1080 * pr1080Low * pr1080Low).toBeLessThanOrEqual(1_250_500);

    const pr1440High = computeViewportPixelRatio('high', 2560, 1440, 2);
    expect(pr1440High).toBeGreaterThanOrEqual(0.75);
    expect(2560 * 1440 * pr1440High * pr1440High).toBeLessThanOrEqual(2_100_500);
  });

  it('throttles FogOfWar GPU texture uploads by 160ms interval and 1.5m movement delta, allowing force bypass', () => {
    const mock2d = {
      fillStyle: '#000000',
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
    };
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => mock2d,
      })),
    });

    const fog = new FogOfWarController();
    expect(fog.uploadCount).toBe(3);

    const t0 = 1000;
    fog.revealAt(410, 950, 42, true, t0);
    expect(fog.uploadCount).toBe(4);

    // Within < 1.5m even after interval -> skipped
    fog.revealAt(410 + FOW_MOVE_THRESHOLD_M * 0.5, 950, 42, false, t0 + FOW_UPLOAD_INTERVAL_MS + 100);
    expect(fog.uploadCount).toBe(4);

    // Moved >= 1.5m but within < 160ms -> skipped
    fog.revealAt(416, 950, 42, false, t0 + FOW_UPLOAD_INTERVAL_MS - 40);
    expect(fog.uploadCount).toBe(4);

    // Moved >= 1.5m AND >= 160ms -> uploads once
    fog.revealAt(416, 950, 42, false, t0 + FOW_UPLOAD_INTERVAL_MS + 10);
    expect(fog.uploadCount).toBe(5);

    // Forced reveal uploads immediately
    fog.revealAt(416.2, 950, 42, true, t0 + FOW_UPLOAD_INTERVAL_MS + 12);
    expect(fog.uploadCount).toBe(6);

    fog.dispose();
  });
});
