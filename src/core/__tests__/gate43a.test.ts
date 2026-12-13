import { describe, expect, it, vi } from 'vitest';
import {
  ENEMY_PORTRAIT_SLOTS,
  getEnemyPortraitUrl,
  getSkillIconUrl,
  MONSTER_KIND_TO_PORTRAIT_SLOT,
  SKILL_ICON_SLOTS,
} from '../../data/combatArtSlots.ts';
import { SPECIALIST_COMBAT_KITS } from '../../data/combatData.ts';
import { AudioManager } from '../AudioManager.ts';
import {
  COMBAT_COLS,
  COMBAT_ROWS,
  CombatEngine,
  GRID_H,
  GRID_W,
  type CombatBiomeContext,
} from '../CombatEngine.ts';
import { WorldProofState } from '../WorldProofState.ts';

describe('Gate 4.3A — 15x11 Biome-Aware Arena, Audio Restoration & Zero-404 Art Slots', () => {
  it('enforces 15x11 tactical grid dimensions, preserves crew MV (4/5/6), and keeps opening gap 4-5 tiles', () => {
    expect(COMBAT_COLS).toBe(15);
    expect(COMBAT_ROWS).toBe(11);
    expect(GRID_W).toBe(15);
    expect(GRID_H).toBe(11);

    // Crew MV must stay strictly unchanged from canon stats
    expect(SPECIALIST_COMBAT_KITS.vanguard.baseStats.move).toBe(4);
    expect(SPECIALIST_COMBAT_KITS.hunter.baseStats.move).toBe(5);
    expect(SPECIALIST_COMBAT_KITS.scout.baseStats.move).toBe(6);
    expect(SPECIALIST_COMBAT_KITS.cook.baseStats.move).toBe(4);
    expect(SPECIALIST_COMBAT_KITS.tinker.baseStats.move).toBe(4);
    expect(SPECIALIST_COMBAT_KITS.herbalist.baseStats.move).toBe(5);

    const biomeContext: CombatBiomeContext = {
      zone: 2,
      nearRiver: true,
      onRoad: true,
      nearRuins: true,
      timeOfDay: 'dusk',
    };
    const engine = new CombatEngine({
      zone: 2,
      arenaType: 'mire_hollow',
      biomeContext,
      riskTier: 'final_boss',
      encounterTitle: 'The Hollowed Progenitor',
      isFinalBoss: true,
      enemies: ['boss_mutant', 'parasite', 'drake', 'warzombie', 'warzombie'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 5, xp: 0, hp: 160, maxHp: 160, stamina: 100, blighted: false },
        { id: 'hunter', name: 'Rowan', level: 5, xp: 0, hp: 110, maxHp: 110, stamina: 100, blighted: false },
        { id: 'cook', name: 'Bramwell', level: 5, xp: 0, hp: 140, maxHp: 140, stamina: 100, blighted: false },
        { id: 'herbalist', name: 'Oona', level: 5, xp: 0, hp: 100, maxHp: 100, stamina: 100, blighted: false },
      ],
      valorPoints: 6,
      transportTier: 'cart',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });

    expect(engine.obstacles.length).toBe(11);
    expect(engine.obstacles[0].length).toBe(15);
    expect(engine.biomeContext).toEqual(biomeContext);

    const allies = engine.units.filter((u) => u.team === 'ally' && !u.isTransport);
    const transport = engine.units.find((u) => u.isTransport)!;
    const enemies = engine.units.filter((u) => u.team === 'enemy');
    for (const a of allies) {
      expect(a.row === 7 || a.row === 8).toBe(true);
      expect(a.col).toBeGreaterThanOrEqual(4);
      expect(a.col).toBeLessThanOrEqual(10);
    }
    expect(transport.row).toBe(9);
    for (const e of enemies) {
      expect(e.row === 2 || e.row === 3).toBe(true);
    }

    // Center-to-center row distance is 4-5 tiles (Row 2-3 vs Row 7-8) -> Round 1-2 engagement
    const minRowGap = Math.min(...allies.map((a) => a.row)) - Math.max(...enemies.map((e) => e.row));
    expect(minRowGap).toBeGreaterThanOrEqual(4);
    expect(minRowGap).toBeLessThanOrEqual(5);
  });

  it('registers 9 enemy portrait slots & 18 skill icon slots with active URLs in Gate 5.1A', () => {
    expect(Object.keys(ENEMY_PORTRAIT_SLOTS)).toHaveLength(9);
    for (const [k, slot] of Object.entries(ENEMY_PORTRAIT_SLOTS)) {
      expect(slot.expectedStem).toBe(k);
      expect(slot.activeUrl).toBe(`./assets/portraits/enemies/${k}.png`);
    }
    for (const mk of Object.keys(MONSTER_KIND_TO_PORTRAIT_SLOT) as Array<keyof typeof MONSTER_KIND_TO_PORTRAIT_SLOT>) {
      expect(getEnemyPortraitUrl(mk)).toMatch(/^\.\/assets\/portraits\/enemies\/[a-z_]+\.png$/);
    }

    const allSkillIds = Object.values(SPECIALIST_COMBAT_KITS).flatMap((k) => k.skills.map((s) => s.id));
    expect(allSkillIds).toHaveLength(18);
    expect(Object.keys(SKILL_ICON_SLOTS)).toHaveLength(18);
    for (const sid of allSkillIds) {
      expect(SKILL_ICON_SLOTS[sid]).toBeDefined();
      expect(SKILL_ICON_SLOTS[sid].expectedStem).toBe(sid);
      expect(getSkillIconUrl(sid)).toBe(`./assets/icons/skills/${sid}.png`);
    }
  });

  it('restores AudioManager 3-tier bus on async resume and reports active loops via getAudioDebugState()', async () => {
    const state = new WorldProofState();
    const mockCtx = {
      state: 'suspended' as 'running' | 'suspended',
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {
        mockCtx.state = 'running';
      }),
      suspend: vi.fn(async () => {
        mockCtx.state = 'suspended';
      }),
      close: vi.fn().mockResolvedValue(undefined),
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
        Q: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
      decodeAudioData: vi.fn(async () => ({ duration: 1.0 } as unknown as AudioBuffer)),
    };

    const audio = new AudioManager(state, {
      createContext: () => mockCtx as unknown as AudioContext,
      createAudio: (src) =>
        ({
          src,
          loop: false,
          preload: 'auto',
          volume: 1,
          muted: false,
          paused: true,
          play: vi.fn().mockResolvedValue(undefined),
          pause: vi.fn(),
        }) as unknown as HTMLAudioElement,
      fetchAudio: async () => new ArrayBuffer(16),
    });

    // Simulate user click while context starts suspended
    audio.unlockFromUserGesture();
    // Wait for async preload & resume promise chain
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 20));

    // Set town environment & update
    audio.update(0.1, 0, 'village', { inAshenford: true, isNight: false, timeHours: 10 });
    const dbgOverworld = audio.getAudioDebugState();
    expect(dbgOverworld.state).toBe('running');
    expect(dbgOverworld.muted).toBe(false);
    expect(dbgOverworld.masterGain).toBeGreaterThan(0);
    expect(dbgOverworld.activeLoopCount).toBeGreaterThanOrEqual(1);
    expect(dbgOverworld.activeLoopKeys).toContain('amb_ashenford');

    // Pause then unpause restores loops cleanly
    audio.setPaused(true);
    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);
    audio.setPaused(false);
    await Promise.resolve();
    audio.update(0.1, 0, 'village', { inAshenford: true, isNight: false, timeHours: 10 });
    const dbgAfterResume = audio.getAudioDebugState();
    expect(dbgAfterResume.state).toBe('running');
    expect(dbgAfterResume.activeLoopCount).toBeGreaterThanOrEqual(1);

    audio.destroy();
  });
});
