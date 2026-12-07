import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager.ts';
import { DAY_LENGTH_SECONDS, START_TIME_HOURS } from '../TimeSystem.ts';
import {
  ASHENFORD_BOUNDS,
  ASHENFORD_PLATEAU_Y,
  BOSS_CRATER_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  GATE_POS,
  NAV_CELL_SIZE,
  NAV_COLS,
  NAV_ROWS,
  SKIRT_SIZE,
  START_POS,
  WATER_LEVEL,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import {
  BASE_MOVE_SPEED_MPS,
  BLIGHT_CORE_CONTAGION_M,
  computeTerrainRates,
  COST_UNIT_M,
  WATERSKIN_REFRESHED_M,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Gate 3.0B GDD v3.0 420x640m World, Day/Night Clock, Single-Bind Dread Audio & Distance Pacing', () => {
  it('locks the 6 primary specialist names, recruit pool, Alden NPC, and v3.0 meter constants', () => {
    expect(SPECIALISTS.vanguard.primaryName).toBe('Torin');
    expect(SPECIALISTS.hunter.primaryName).toBe('Rowan');
    expect(SPECIALISTS.scout.primaryName).toBe('Pip');
    expect(SPECIALISTS.cook.primaryName).toBe('Bramwell');
    expect(SPECIALISTS.tinker.primaryName).toBe('Tamsin');
    expect(SPECIALISTS.herbalist.primaryName).toBe('Oona');
    expect(RECRUIT_NAME_POOL).toEqual(['Caleb', 'Fenna', 'Orin', 'Brynn', 'Hal', 'Mylo', 'Doren', 'Vesper']);
    expect(pickUniqueRecruitName('vanguard', ['Torin', 'Rowan'])).toBe('Caleb');
    expect(VILLAGE_RUINS.find((r) => r.id === 'stables')?.npcName).toBe('Alden');

    expect(COST_UNIT_M).toBe(20);
    expect(BLIGHT_CORE_CONTAGION_M).toBe(60);
    expect(WATERSKIN_REFRESHED_M).toBe(90);
    expect(BASE_MOVE_SPEED_MPS).toBe(5.0);
  });

  it('enforces GDD v3.0 distance costs per 20m', () => {
    const fort = computeTerrainRates('village', 'cart', ['vanguard']);
    expect(fort.stamPer20M).toBe(0);
    expect(fort.sustPer20M).toBe(0);

    const road = computeTerrainRates('road', 'backpack', ['vanguard']);
    expect(road.stamPer20M).toBe(2.5);
    expect(road.sustPer20M).toBe(1.2);
    expect(road.speedMult).toBe(1.12);

    const forest = computeTerrainRates('forest', 'backpack', ['vanguard']);
    expect(forest.stamPer20M).toBe(3.5);
    expect(forest.sustPer20M).toBe(1.8);

    expect(computeTerrainRates('roots', 'backpack', ['vanguard']).stamPer20M).toBe(3.0);
    expect(computeTerrainRates('roots', 'backpack', ['scout']).stamPer20M).toBe(1.8);
    expect(computeTerrainRates('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeTerrainRates('mud', 'cart', ['hunter']);
    expect(mudCart.stamPer20M).toBe(11.0);
    expect(mudCart.wheelPer20M).toBe(-4);
    expect(computeTerrainRates('mud', 'cart', ['vanguard']).stamPer20M).toBe(8.0);

    expect(computeTerrainRates('spore', 'backpack', ['hunter']).blightChancePer15M).toBe(25);
    expect(computeTerrainRates('spore', 'backpack', ['cook']).blightChancePer15M).toBe(6);

    expect(computeTerrainRates('river', 'backpack', ['vanguard']).allowed).toBe(false);
    expect(computeTerrainRates('bridge', 'cart', ['vanguard']).allowed).toBe(true);
  });

  it('builds 420x640m world + 80m vista skirt, 4m nav grid, 80x60m Ashenford, analytical normals & Night Stalkers', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(420);
    expect(WORLD_DEPTH).toBe(640);
    expect(SKIRT_SIZE).toBe(80);
    expect(NAV_CELL_SIZE).toBe(4);
    expect(NAV_COLS).toBe(105);
    expect(NAV_ROWS).toBe(160);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(state.valorPoints).toBe(6);
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBe('crater');

    // Closed 4-sided 80x60m Ashenford perimeter walls except North Gate (210, 548)
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.minZ, 0.4)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 16, ASHENFORD_BOUNDS.minZ, 0.2)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.maxZ, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.minX, 578, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.maxX, 578, 0.2)).toBe(true);
    expect(map.getHeight(210, 578)).toBeCloseTo(ASHENFORD_PLATEAU_Y, 1);

    // Analytical surface normals are unit length and consistent on chunk borders
    for (const [nx, nz] of [
      [0, 0],
      [80, 240],
      [210, 320],
      [320, 80],
    ]) {
      const n = map.getNormal(nx, nz);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 4);
      expect(n.y).toBeGreaterThan(0.5);
    }

    // Gatekeeper Barricades block Z1->Z2 (210, 370) and Z2->Z3 (210, 190) until unlocked
    expect(map.isBarricadeBlocking(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: true, z2: false })).toBe(false);

    expect(map.isBarricadeBlocking(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: true })).toBe(false);

    // Canyon walls flank chokepoints across x
    expect(map.isSolidAt(120, CHOKEPOINT_1_POS.z, 0.4, { z1: true, z2: true })).toBe(true);
    expect(map.isSolidAt(300, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: true })).toBe(true);

    // Debug Gatekeeper toggle flips z1 & z2 cleanly
    expect(state.gatekeepersDefeated).toEqual({ z1: false, z2: false });
    state.toggleGatekeepersDebug();
    expect(state.gatekeepersDefeated).toEqual({ z1: true, z2: true });

    // Smooth non-linear 24m biome transition check along Zone 1/2 frontier (z = 370)
    const z2Samples: number[] = [];
    for (let sx = 40; sx <= 380; sx += 30) {
      const w = map.getBiomeWeights(sx, 370);
      expect(w.z1 + w.z2 + w.z3).toBeCloseTo(1, 3);
      z2Samples.push(w.z2);
    }
    expect(Math.max(...z2Samples) - Math.min(...z2Samples)).toBeGreaterThan(0.05);

    // 6 Bridges span depressed riverbeds below WATER_LEVEL = -0.35
    expect(map.bridges.length).toBe(6);
    for (const b of map.bridges) {
      expect(map.isSolidAt(b.x, b.z, 0.4, { z1: true, z2: true })).toBe(false);
      expect(map.getHeight(b.x, b.z)).toBeLessThan(WATER_LEVEL);
      expect(map.getWalkHeight(b.x, b.z)).toBeGreaterThan(0.2);
      expect(map.canRefillWaterskinAt(b.x, b.z)).toBe(true);
    }

    // POIs, Salvages, Patrols, Night Stalkers & Wildlife
    expect(map.pois.length).toBe(4);
    expect(map.salvageCaches.length).toBeGreaterThanOrEqual(4);
    expect(map.patrols.length).toBe(27);
    expect(map.patrols.filter((p) => p.isGatekeeper).length).toBe(2);
    expect(map.patrols.filter((p) => p.isBoss && !p.isGatekeeper).length).toBe(1);
    expect(map.nightStalkers.length).toBe(3);
    expect(map.wildlife.length).toBe(8);
    for (const p of [...map.patrols, ...map.nightStalkers]) {
      expect(map.isSolidAt(p.homeX, p.homeZ, 0.4, { z1: true, z2: true })).toBe(false);
    }
  });

  it('guarantees zero drain inside expanded Ashenford Fortress and accurate distance drain outside', () => {
    const state = new WorldProofState();
    const startStam = state.party[0].stamina;
    const startSust = state.party[0].sustenance;

    // Walk inside expanded 80x60m Ashenford Fortress (170..250, 548..608)
    state.partyX = 210;
    state.partyZ = 578;
    for (let i = 1; i <= 25; i++) {
      state.advanceMovement(210 + (i % 2 === 0 ? 1 : -1), 578 + (i % 3) * 0.5);
    }
    expect(state.party[0].stamina).toBe(startStam);
    expect(state.party[0].sustenance).toBe(startSust);

    // March 20m outside Ashenford across open forest/road
    const wildState = new WorldProofState();
    wildState.partyX = 250;
    wildState.partyZ = 515;
    for (let i = 0; i < 40; i++) {
      wildState.advanceMovement(250 + (i + 1) * 0.5, 515);
    }
    expect(wildState.party[0].stamina).toBeLessThan(100);
    expect(wildState.party[0].sustenance).toBeLessThan(100);
  });

  it('runs Day/Night clock at 3.5m/day, pauses in Ashenford, shrinks night vision -35%, and cycles [N] phases', () => {
    const state = new WorldProofState();
    expect(DAY_LENGTH_SECONDS).toBe(210);
    expect(state.time.timeHours).toBe(START_TIME_HOURS);
    expect(state.time.getPhase()).toBe('morning');
    expect(state.time.getFormattedTime()).toBe('08:00');
    expect(state.getSightRadiusM()).toBe(32);

    // Move inside Ashenford safe zone: time must pause cleanly
    state.partyX = 210;
    state.partyZ = 578;
    state.updateTime(30);
    expect(state.time.timeHours).toBe(START_TIME_HOURS);

    // Move outdoors: 105s = 12 in-game hours (08:00 -> 20:00 Night)
    state.partyX = 210;
    state.partyZ = 520;
    state.updateTime(105);
    expect(state.time.timeHours).toBeCloseTo(20.0, 2);
    expect(state.time.isNight()).toBe(true);
    expect(state.getSightRadiusM()).toBe(21); // ~65% of 32m

    // Another 105s rolls cleanly into Day 2 at 08:00
    state.updateTime(105);
    expect(state.day).toBe(2);
    expect(state.time.timeHours).toBeCloseTo(8.0, 2);
    expect(state.time.isNight()).toBe(false);

    // Cycle [N] debug phases
    state.cycleTimeDebug();
    expect(state.time.getPhase()).toBe('day');
    state.cycleTimeDebug();
    expect(state.time.getPhase()).toBe('dusk');
    state.cycleTimeDebug();
    expect(state.time.getPhase()).toBe('night');
    state.cycleTimeDebug();
    expect(state.time.getPhase()).toBe('morning');
  });

  it('guarantees Single-Bind createMediaElementSource safety and dread lowpass + ambient ducking across zone switches', () => {
    const state = new WorldProofState();
    const seenElements = new Set<object>();
    const makeParam = (init: number) => ({
      value: init,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const makeNode = () => ({ connect: vi.fn(), gain: makeParam(1) });

    const createMediaElementSource = vi.fn((el: HTMLAudioElement) => {
      if (seenElements.has(el)) {
        throw new Error('InvalidStateError: HTMLMediaElement already connected to a MediaElementAudioSourceNode');
      }
      seenElements.add(el);
      return makeNode() as unknown as MediaElementAudioSourceNode;
    });

    const mockCtxState = {
      state: 'suspended' as AudioContextState,
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {
        mockCtxState.state = 'running';
      }),
      suspend: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createGain: vi.fn(() => makeNode()),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: makeParam(20000),
        Q: makeParam(1),
        connect: vi.fn(),
      })),
      createMediaElementSource,
      createBuffer: vi.fn((_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: makeParam(60),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      decodeAudioData: vi.fn(),
    };
    const mockCtx = mockCtxState as unknown as AudioContext;

    const createAudio = (src: string) =>
      ({
        src,
        loop: false,
        preload: '',
        volume: 1,
        muted: false,
        paused: true,
        play: vi.fn(async function (this: { paused: boolean }) {
          this.paused = false;
        }),
        pause: vi.fn(function (this: { paused: boolean }) {
          this.paused = true;
        }),
      }) as unknown as HTMLAudioElement;

    const audio = new AudioManager(state, {
      createContext: () => mockCtx,
      createAudio,
    });

    audio.unlockFromUserGesture();
    expect(audio.getBoundBgmCount()).toBe(5);
    expect(createMediaElementSource).toHaveBeenCalledTimes(5);

    // Repeatedly switch across Ashenford <-> Z1 <-> Z2 <-> Z3 <-> Battle: zero re-binding!
    state.partyX = 210;
    state.partyZ = 578;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_village');

    state.partyZ = 510;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_explore_z1');

    state.partyZ = 280;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_mire_z2');

    state.partyZ = 100;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_ash_z3');

    audio.playBattleMusic(true);
    expect(audio.getActiveBgmKey()).toBe('bgm_battle');

    audio.playBattleMusic(false);
    expect(audio.getActiveBgmKey()).toBe('bgm_ash_z3');
    expect(createMediaElementSource).toHaveBeenCalledTimes(5);

    // Dread bus sweeps lowpass down toward 650 Hz and ducks ambient soundscape
    audio.triggerDreadState(1.0);
    for (let i = 0; i < 20; i++) {
      audio.update(0.1, 0, 'forest', { isNight: true, riverDist: 10, fireDist: 20 });
    }
    expect(audio.getDreadFilterFrequency()).toBeLessThan(700);
    expect(audio.getAmbientBusGain()).toBeLessThan(0.15);

    audio.triggerDreadState(0);
    for (let i = 0; i < 20; i++) {
      audio.update(0.1, 0, 'forest', { isNight: false });
    }
    expect(audio.getDreadFilterFrequency()).toBeGreaterThan(19000);
    expect(audio.getAmbientBusGain()).toBeGreaterThan(0.95);

    audio.destroy();
  });
});
