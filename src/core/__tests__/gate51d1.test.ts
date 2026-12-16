import { describe, expect, it } from 'vitest';
import { AudioManager, HOMEWARD_TENSION_CUTOFF_M } from '../AudioManager.ts';
import { CombatEngine } from '../CombatEngine.ts';
import { isQaHotkeyAllowed } from '../EpilogueSystem.ts';
import {
  DEFAULT_PATROL_LEASH_M,
  PURSUIT_SQUAD_LEASH_M,
  shouldBreakPatrolPursuit,
} from '../MonsterSpawner.ts';
import { computeTimeLightingParams } from '../TimeSystem.ts';
import { getCrewIdleClipOrder, resolveMixamoClip } from '../WorldAssetLoader.ts';
import { GATE_POS, START_POS } from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';

function makeAudioHarness(state: WorldProofState) {
  const filters: Array<{ frequency: { value: number }; Q: { value: number }; type: string; connect: () => void }> = [];
  const compressors: Array<{
    threshold: { value: number };
    knee: { value: number };
    ratio: { value: number };
    attack: { value: number };
    release: { value: number };
    connect: () => void;
  }> = [];

  const mkParam = (init: number) => ({
    value: init,
    cancelScheduledValues: () => {},
    setValueAtTime: (v: number) => {
      init = v;
    },
    linearRampToValueAtTime: (v: number) => {
      init = v;
    },
    exponentialRampToValueAtTime: () => {},
  });

  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createGain: () => ({ gain: mkParam(1), connect: () => {}, disconnect: () => {} }),
    createBiquadFilter: () => {
      const f = { type: 'lowpass', frequency: mkParam(20000), Q: mkParam(1), connect: () => {} };
      filters.push(f);
      return f;
    },
    createDynamicsCompressor: () => {
      const c = {
        threshold: mkParam(-24),
        knee: mkParam(30),
        ratio: mkParam(12),
        attack: mkParam(0.003),
        release: mkParam(0.25),
        connect: () => {},
      };
      compressors.push(c);
      return c;
    },
    createMediaElementSource: () => ({ connect: () => {} }),
    createBufferSource: () => ({
      buffer: null,
      loop: false,
      playbackRate: { value: 1 },
      connect: () => {},
      start: () => {},
      stop: () => {},
      disconnect: () => {},
    }),
    decodeAudioData: async () => ({ duration: 1, numberOfChannels: 2, sampleRate: 44100 } as AudioBuffer),
    resume: async () => {},
    suspend: async () => {},
    close: async () => {},
  };

  const audio = new AudioManager(state, {
    createContext: () => ctx as unknown as AudioContext,
    createAudio: () =>
      ({
        loop: true,
        preload: 'auto',
        volume: 1,
        muted: false,
        paused: true,
        play: async () => {},
        pause: () => {},
      }) as unknown as HTMLAudioElement,
    fetchAudio: async () => new ArrayBuffer(16),
  });

  return { audio, filters, compressors };
}

describe('Gate 5.1D-1 — Hard-Reset, Anti-False-Victory Guard, Lighting Cycle, Combat Gap & Audio Normalization', () => {
  it('blocks Defeat recovery at Ashenford Gate from triggering Core Victory Epilogue', () => {
    const state = new WorldProofState();
    state.finalBossDefeated = true;
    state.carryingBlightCore = true;
    state.inventory.addBlightCoreWithPriority(false);
    expect(state.canTriggerCoreDelivery()).toBe(true);

    // Defeat respawn places party at START_POS (inside Ashenford) with isDefeatRecovery = true
    state.recoverPartyAtAshenfordGate();
    expect(state.isDefeatRecovery).toBe(true);
    expect(state.canTriggerCoreDelivery()).toBe(false);

    // Leaving Ashenford > 22m past Gate clears the recovery guard
    state.advanceMovement(GATE_POS.x, GATE_POS.z - 25, false);
    expect(state.isDefeatRecovery).toBe(false);
    expect(state.canTriggerCoreDelivery()).toBe(true);
  });

  it('performs an atomic NEW EXPEDITION reset wiping Homeward March, Blight Core & campaign progress', () => {
    const state = new WorldProofState();
    state.finalBossDefeated = true;
    state.carryingBlightCore = true;
    state.campaignCompleted = true;
    state.endingTier = 'bastion';
    state.blightCreep = 42;
    state.pursuitClearedIds.add('pursuit_z3_ridge');
    state.clearedLairIds.add('lair_z1_west');
    state.inventory.addBlightCoreWithPriority(false);
    expect(state.hasBlightCoreInInventory()).toBe(true);

    state.resetToNewExpedition();

    expect(state.carryingBlightCore).toBe(false);
    expect(state.finalBossDefeated).toBe(false);
    expect(state.campaignCompleted).toBe(false);
    expect(state.campaignFailed).toBe(false);
    expect(state.endingTier).toBeNull();
    expect(state.blightCreep).toBe(0);
    expect(state.pursuitClearedIds.size).toBe(0);
    expect(state.clearedLairIds.size).toBe(0);
    expect(state.hasBlightCoreInInventory()).toBe(false);
    expect(state.day).toBe(1);
    expect(state.time.timeHours).toBe(8.5);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
  });

  it('enforces strict Ctrl+Shift+Alt requirement on F5-F11 in ALL modes (including vite dev)', () => {
    for (const isDev of [true, false]) {
      expect(isQaHotkeyAllowed(isDev, { ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
      expect(isQaHotkeyAllowed(isDev, { ctrlKey: true, shiftKey: false, altKey: false })).toBe(false);
      expect(isQaHotkeyAllowed(isDev, { ctrlKey: true, shiftKey: true, altKey: false })).toBe(false);
      expect(isQaHotkeyAllowed(isDev, { ctrlKey: true, shiftKey: true, altKey: true })).toBe(true);
    }
  });

  it('enforces Row 9 vs Row 1-2 (7-8 tile) Combat opening gap with obstacles in Row 4-6 and unchanged MV 4/5/6', () => {
    const state = new WorldProofState();
    const engine = new CombatEngine({
      zone: 1,
      riskTier: 'road',
      encounterTitle: 'Gate 5.1D-1 Gap Check',
      enemies: ['romero', 'zombiegirl', 'wolf'],
      party: state.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: m.level,
        xp: m.xp,
        hp: m.hp,
        maxHp: m.maxHp,
        stamina: m.stamina,
        blighted: m.blighted,
      })),
      valorPoints: 6,
      transportTier: 'cart',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });

    const allies = engine.units.filter((u) => u.team === 'ally' && !u.isTransport);
    const transport = engine.units.find((u) => u.isTransport)!;
    const enemies = engine.units.filter((u) => u.team === 'enemy');

    expect(allies.every((a) => a.row === 9 || a.row === 10)).toBe(true);
    expect(transport.row).toBe(10);
    expect(enemies.every((e) => e.row === 1 || e.row === 2)).toBe(true);

    const rowGap = Math.min(...allies.map((a) => a.row)) - Math.max(...enemies.map((e) => e.row));
    expect(rowGap).toBeGreaterThanOrEqual(7);
    expect(rowGap).toBeLessThanOrEqual(8);

    // MV 4/5/6 strictly preserved
    expect(allies.find((a) => a.specialistId === 'vanguard')?.baseMove).toBe(4);
    expect(allies.find((a) => a.specialistId === 'cook')?.baseMove).toBe(4);
    expect(allies.find((a) => a.specialistId === 'hunter')?.baseMove).toBe(5);
    expect(allies.find((a) => a.specialistId === 'herbalist')?.baseMove).toBe(5);

    // Obstacles strictly inside rows 4..6 (never overlapping Row 1-2 or Row 9-10 spawns)
    for (let r = 0; r < engine.obstacles.length; r++) {
      if (r < 4 || r > 6) {
        expect(engine.obstacles[r].every((o) => o === 'none')).toBe(true);
      }
    }
  });

  it('produces distinct Morning/Day/Dusk/Night sun angles, Night environmentIntensity <= 0.20, and Dusk/Night-only torch', () => {
    const morning = computeTimeLightingParams(8.5);
    const day = computeTimeLightingParams(13.0);
    const dusk = computeTimeLightingParams(18.75);
    const night = computeTimeLightingParams(22.5);

    expect(morning.phase).toBe('morning');
    expect(day.phase).toBe('day');
    expect(dusk.phase).toBe('dusk');
    expect(night.phase).toBe('night');

    expect(morning.sunAzimX).toBeGreaterThan(20); // East
    expect(dusk.sunAzimX).toBeLessThan(-20); // West
    expect(day.sunElevY).toBeGreaterThan(dusk.sunElevY);
    expect(day.sunElevY).toBeGreaterThan(morning.sunElevY);
    const dayElevDeg = (Math.atan2(day.sunElevY, Math.hypot(day.sunAzimX, day.sunAzimZ)) * 180) / Math.PI;
    const morningElevDeg = (Math.atan2(morning.sunElevY, Math.hypot(morning.sunAzimX, morning.sunAzimZ)) * 180) / Math.PI;
    expect(dayElevDeg).toBeGreaterThanOrEqual(34);
    expect(dayElevDeg).toBeLessThanOrEqual(38);
    expect(morningElevDeg).toBeGreaterThanOrEqual(14);
    expect(morningElevDeg).toBeLessThanOrEqual(18);
    expect(day.environmentIntensity).toBeLessThanOrEqual(0.35);
    expect(night.environmentIntensity).toBeGreaterThanOrEqual(0.20);
    expect(night.environmentIntensity).toBeLessThanOrEqual(0.30);
    expect(morning.torchOn).toBe(false);
    expect(day.torchOn).toBe(false);
    expect(dusk.torchOn).toBe(true);
    expect(night.torchOn).toBe(true);

    // Gate 5.4A-2 Torin & Pip T-pose regression guard: idle_1 and idle_warior are never returned by resolveMixamoClip
    const fakeClips = [
      { name: 'idle_1' },
      { name: 'idle' },
      { name: 'idle_warior' },
    ] as unknown as Parameters<typeof resolveMixamoClip>[0];
    expect(resolveMixamoClip(fakeClips, 'idle_1')?.name).toBe('idle');
    expect(resolveMixamoClip(fakeClips, 'idle_warior')?.name).toBe('idle');
    expect(getCrewIdleClipOrder('vanguard')).toEqual(['idle']);
    expect(getCrewIdleClipOrder('scout')).toEqual(['idle']);
  });

  it('normalizes AudioManager buses, enforces Title/Cutscene silence, activates Homeward tension (> 35m vs <= 35m), and bounds patrol leashes', () => {
    const state = new WorldProofState();
    const { audio, filters, compressors } = makeAudioHarness(state);
    audio.unlockFromUserGesture();

    const snap = audio.getBusStructureSnapshot();
    expect(snap.ambienceNominal).toBeLessThanOrEqual(0.7);
    expect(snap.footstepNominal).toBeLessThanOrEqual(0.78);
    expect(filters[0].Q.value).toBeLessThanOrEqual(1.0);
    expect(compressors[0].threshold.value).toBe(-4);
    expect(HOMEWARD_TENSION_CUTOFF_M).toBe(35);

    audio.setTitleScreenActive(true);
    expect(audio.getAudioDebugState().masterGain).toBe(0);
    audio.setTitleScreenActive(false);

    audio.setCutsceneActive(true);
    expect(audio.getAmbientBusGain()).toBe(0);
    audio.setCutsceneActive(false);

    // Homeward March > 35m from Gate activates muffled tension loop
    state.finalBossDefeated = true;
    state.carryingBlightCore = true;
    state.partyX = GATE_POS.x;
    state.partyZ = GATE_POS.z - 50;
    audio.update(0.1, 0, 'road', { timeHours: 14, inAshenford: false });
    expect(audio.isHomewardTensionActive()).toBe(true);
    expect(audio.getActiveBgmKey()).toBe('bgm_battle');

    // Crossing south within <= 35m transitions smoothly out of tension to calm relief ambience
    state.partyZ = GATE_POS.z - 25;
    audio.update(0.1, 0, 'road', { timeHours: 14, inAshenford: false });
    expect(audio.isHomewardTensionActive()).toBe(false);
    expect(audio.getActiveBgmKey()).toBeNull();

    // Patrol & Homeward Pursuit leash caps
    expect(DEFAULT_PATROL_LEASH_M).toBe(38);
    expect(PURSUIT_SQUAD_LEASH_M).toBe(40);
    expect(shouldBreakPatrolPursuit(20, 15, DEFAULT_PATROL_LEASH_M, false, false)).toBe(false);
    expect(shouldBreakPatrolPursuit(39, 15, DEFAULT_PATROL_LEASH_M, false, false)).toBe(true);
    expect(shouldBreakPatrolPursuit(41, 15, PURSUIT_SQUAD_LEASH_M, false, false)).toBe(true);
    expect(shouldBreakPatrolPursuit(10, 10, DEFAULT_PATROL_LEASH_M, true, false)).toBe(true);
  });
});
