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
  SPORE_ROLL_INTERVAL_M,
  WATERSKIN_REFRESHED_M,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Gate 3.0C GDD v3.1 640x960m World, Sinuous 14-28m Ridges, March-Driven Clock & Audio Rebalance', () => {
  it('locks the 6 primary specialist names, recruit pool, Alden NPC, and v3.1 meter constants', () => {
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
    expect(BLIGHT_CORE_CONTAGION_M).toBe(90);
    expect(WATERSKIN_REFRESHED_M).toBe(140);
    expect(SPORE_ROLL_INTERVAL_M).toBe(25);
    expect(BASE_MOVE_SPEED_MPS).toBe(3.5);
  });

  it('enforces GDD v3.1 recalibrated distance costs per 20m', () => {
    const fort = computeTerrainRates('village', 'cart', ['vanguard']);
    expect(fort.stamPer20M).toBe(0);
    expect(fort.sustPer20M).toBe(0);

    const road = computeTerrainRates('road', 'backpack', ['vanguard']);
    expect(road.stamPer20M).toBe(2.0);
    expect(road.sustPer20M).toBe(1.0);
    expect(road.speedMult).toBe(1.15);

    const forest = computeTerrainRates('forest', 'backpack', ['vanguard']);
    expect(forest.stamPer20M).toBe(3.0);
    expect(forest.sustPer20M).toBe(1.5);

    expect(computeTerrainRates('roots', 'backpack', ['vanguard']).stamPer20M).toBe(2.4);
    expect(computeTerrainRates('roots', 'backpack', ['scout']).stamPer20M).toBe(1.5);
    expect(computeTerrainRates('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeTerrainRates('mud', 'cart', ['hunter']);
    expect(mudCart.stamPer20M).toBe(9.5);
    expect(mudCart.wheelPer20M).toBe(-3.5);
    expect(computeTerrainRates('mud', 'cart', ['vanguard']).stamPer20M).toBe(7.0);

    expect(computeTerrainRates('spore', 'backpack', ['hunter']).blightChancePer15M).toBe(25);
    expect(computeTerrainRates('spore', 'backpack', ['cook']).blightChancePer15M).toBe(6);

    expect(computeTerrainRates('river', 'backpack', ['vanguard']).allowed).toBe(false);
    expect(computeTerrainRates('bridge', 'cart', ['vanguard']).allowed).toBe(true);
  });

  it('builds 640x960m world + 80m vista skirt, 160x240 nav grid, 90x64m Ashenford, sinuous 14-28m ridges & cobble mask', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(640);
    expect(WORLD_DEPTH).toBe(960);
    expect(SKIRT_SIZE).toBe(80);
    expect(NAV_CELL_SIZE).toBe(4);
    expect(NAV_COLS).toBe(160);
    expect(NAV_ROWS).toBe(240);
    expect(state.partyX).toBe(START_POS.x);
    expect(state.partyZ).toBe(START_POS.z);
    expect(state.silver).toBe(15);
    expect(state.provisions).toBe(4);
    expect(state.valorPoints).toBe(6);
    expect(state.gfxQuality).toBe('high');
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBe('crater');

    // Closed 4-sided 90x64m Ashenford perimeter walls except North Gate (320, 840)
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.minZ, 0.4)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 16, ASHENFORD_BOUNDS.minZ, 0.2)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.maxZ, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.minX, 874, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.maxX, 874, 0.2)).toBe(true);
    expect(map.getHeight(320, 874)).toBeCloseTo(ASHENFORD_PLATEAU_Y, 1);
    expect(map.getCobbleWeight(320, 874)).toBeGreaterThan(0.8);

    // Analytical surface normals are unit length and consistent on chunk borders
    for (const [nx, nz] of [
      [0, 0],
      [80, 240],
      [320, 480],
      [480, 160],
    ]) {
      const n = map.getNormal(nx, nz);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 4);
      expect(n.y).toBeGreaterThan(0.4);
    }

    // Sinuous multi-peak mountain ridges are non-linear in z and reach 14-28m height
    const ridge1Zs: number[] = [];
    const ridge1Heights: number[] = [];
    for (let sx = 60; sx <= 580; sx += 40) {
      const rz = map.ridge1CenterZ(sx);
      ridge1Zs.push(rz);
      if (Math.abs(sx - CHOKEPOINT_1_POS.x) > 20) {
        ridge1Heights.push(map.getHeight(sx, rz));
        expect(map.isSolidAt(sx, rz, 0.4, { z1: true, z2: true })).toBe(true);
      }
    }
    expect(Math.max(...ridge1Zs) - Math.min(...ridge1Zs)).toBeGreaterThan(18);
    expect(Math.max(...ridge1Heights)).toBeGreaterThanOrEqual(14);
    expect(Math.max(...ridge1Heights)).toBeLessThanOrEqual(32);

    // Gatekeeper Barricades block Z1->Z2 (320, 560) and Z2->Z3 (320, 280) until unlocked
    expect(map.isBarricadeBlocking(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: false, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z, 0.4, { z1: true, z2: false })).toBe(false);

    expect(map.isBarricadeBlocking(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: false })).toBe(true);
    expect(map.isSolidAt(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z, 0.4, { z1: true, z2: true })).toBe(false);

    // GFX toggle flips cleanly between high and low
    state.toggleGfxQuality();
    expect(state.gfxQuality).toBe('low');
    state.toggleGfxQuality();
    expect(state.gfxQuality).toBe('high');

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
    expect(map.trees.length).toBeGreaterThan(400);
    expect(map.cliffBoulders.length).toBeGreaterThan(40);
    for (const p of [...map.patrols, ...map.nightStalkers]) {
      expect(map.isSolidAt(p.homeX, p.homeZ, 0.4, { z1: true, z2: true })).toBe(false);
    }
  });

  it('guarantees zero drain inside expanded Ashenford Fortress and accurate distance drain outside', () => {
    const state = new WorldProofState();
    const startStam = state.party[0].stamina;
    const startSust = state.party[0].sustenance;

    // Walk inside expanded 90x64m Ashenford Fortress (275..365, 840..904)
    state.partyX = 320;
    state.partyZ = 874;
    for (let i = 1; i <= 25; i++) {
      state.advanceMovement(320 + (i % 2 === 0 ? 1 : -1), 874 + (i % 3) * 0.5);
    }
    expect(state.party[0].stamina).toBe(startStam);
    expect(state.party[0].sustenance).toBe(startSust);

    // March 20m outside Ashenford across open forest/road
    const wildState = new WorldProofState();
    wildState.partyX = 380;
    wildState.partyZ = 790;
    for (let i = 0; i < 40; i++) {
      wildState.advanceMovement(380 + (i + 1) * 0.5, 790);
    }
    expect(wildState.party[0].stamina).toBeLessThan(100);
    expect(wildState.party[0].sustenance).toBeLessThan(100);
  });

  it('runs March-Driven 8-min clock pausing when stationary or inside Ashenford', () => {
    const state = new WorldProofState();
    expect(DAY_LENGTH_SECONDS).toBe(480);
    expect(state.time.timeHours).toBe(START_TIME_HOURS);
    expect(state.time.getPhase()).toBe('morning');
    expect(state.time.getFormattedTime()).toBe('08:30');
    expect(state.time.getDayFactor()).toBe(1.0);
    expect(state.getSightRadiusM()).toBe(32);

    // Inside Ashenford even if moving: clock stays paused
    state.partyX = 320;
    state.partyZ = 874;
    state.updateTime(60, true);
    expect(state.time.timeHours).toBe(START_TIME_HOURS);

    // Outdoors while stationary: March-Driven clock stays paused!
    state.partyX = 320;
    state.partyZ = 800;
    state.updateTime(60, false);
    expect(state.time.timeHours).toBe(START_TIME_HOURS);

    // Outdoors while marching: 240s = 12 in-game hours (08:30 -> 20:30 Night)
    state.updateTime(240, true);
    expect(state.time.timeHours).toBeCloseTo(20.5, 2);
    expect(state.time.isNight()).toBe(true);
    expect(state.time.getDayFactor()).toBe(0.0);
    expect(state.getSightRadiusM()).toBe(21);

    // Another 240s rolls cleanly into Day 2 at 08:30
    state.updateTime(240, true);
    expect(state.day).toBe(2);
    expect(state.time.timeHours).toBeCloseTo(8.5, 2);
    expect(state.time.isNight()).toBe(false);
    expect(state.time.getDayFactor()).toBe(1.0);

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

  it('guarantees Single-Bind createMediaElementSource safety and dread lowpass across 640x960m zone switches', () => {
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

    state.partyX = 320;
    state.partyZ = 874;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_village');

    state.partyZ = 760;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_explore_z1');

    state.partyZ = 420;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_mire_z2');

    state.partyZ = 150;
    audio.syncBgmForPosition(state.partyX, state.partyZ);
    expect(audio.getActiveBgmKey()).toBe('bgm_ash_z3');

    audio.playBattleMusic(true);
    expect(audio.getActiveBgmKey()).toBe('bgm_battle');

    audio.playBattleMusic(false);
    expect(audio.getActiveBgmKey()).toBe('bgm_ash_z3');
    expect(createMediaElementSource).toHaveBeenCalledTimes(5);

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
