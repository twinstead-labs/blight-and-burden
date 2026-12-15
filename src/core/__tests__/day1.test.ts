import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager.ts';
import { BLACKSMITH_FORGE_POS, WELL_POS } from '../ashenfordLayout.ts';
import { DAY_LENGTH_SECONDS, START_TIME_HOURS } from '../TimeSystem.ts';
import {
  ASHENFORD_BOUNDS,
  ASHENFORD_PLATEAU_Y,
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CAPITAL_SIGNPOST_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  GATE_POS,
  NAV_CELL_SIZE,
  NAV_COLS,
  NAV_ROWS,
  SKIRT_SIZE,
  START_POS,
  WATER_LEVEL,
  WAYSTATION_1_POS,
  WEST_BRIDGE_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  WorldMap,
  Z2_BRIDGE_POS,
} from '../WorldMap.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { pickUniqueRecruitName, RECRUIT_NAME_POOL, SPECIALISTS } from '../../data/specialists.ts';
import {
  BASE_MOVE_SPEED_MPS,
  BLIGHT_CORE_CONTAGION_M,
  computeTerrainRates,
  COST_UNIT_M,
  SPORE_ROLL_INTERVAL_M,
  SPRINT_SPEED_MULT,
  SPRINT_STAM_MULT,
  WATERSKIN_REFRESHED_M,
} from '../../data/terrain.ts';
import { VILLAGE_RUINS } from '../../data/village.ts';

describe('Gate 3.0D Canon 800x1120m Blueprint, 6.8 m/s Sprint, GDD v3.2 Costs & Rebalanced Audio', () => {
  it('locks primary specialist names, recruit pool, Alden NPC, and GDD v3.2 constants', () => {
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
    expect(BLIGHT_CORE_CONTAGION_M).toBe(110);
    expect(WATERSKIN_REFRESHED_M).toBe(180);
    expect(SPORE_ROLL_INTERVAL_M).toBe(25);
    expect(BASE_MOVE_SPEED_MPS).toBe(6.8);
    expect(SPRINT_SPEED_MULT).toBe(1.35);
    expect(SPRINT_STAM_MULT).toBe(1.5);
  });

  it('enforces GDD v3.2 distance costs per 20m & 1.5x sprint burn', () => {
    const fort = computeTerrainRates('village', 'cart', ['vanguard']);
    expect(fort.stamPer20M).toBe(0);
    expect(fort.sustPer20M).toBe(0);

    const road = computeTerrainRates('road', 'backpack', ['vanguard']);
    expect(road.stamPer20M).toBe(1.6);
    expect(road.sustPer20M).toBe(0.8);
    expect(road.speedMult).toBe(1.18);

    const forest = computeTerrainRates('forest', 'backpack', ['vanguard']);
    expect(forest.stamPer20M).toBe(2.4);
    expect(forest.sustPer20M).toBe(1.2);

    expect(computeTerrainRates('roots', 'backpack', ['vanguard']).stamPer20M).toBe(2.0);
    expect(computeTerrainRates('roots', 'backpack', ['scout']).stamPer20M).toBe(1.2);
    expect(computeTerrainRates('roots', 'cart', ['vanguard']).allowed).toBe(false);

    const mudCart = computeTerrainRates('mud', 'cart', ['hunter']);
    expect(mudCart.stamPer20M).toBe(8.0);
    expect(mudCart.wheelPer20M).toBe(-3.0);
    expect(computeTerrainRates('mud', 'cart', ['vanguard']).stamPer20M).toBe(5.8);

    expect(computeTerrainRates('spore', 'backpack', ['hunter']).blightChancePer15M).toBe(25);
    expect(computeTerrainRates('spore', 'backpack', ['cook']).blightChancePer15M).toBe(6);

    const walkState = new WorldProofState();
    const sprintState = new WorldProofState();
    walkState.partyX = 320;
    walkState.partyZ = 880;
    sprintState.partyX = 320;
    sprintState.partyZ = 880;
    for (let i = 1; i <= 40; i++) {
      walkState.advanceMovement(320 + i * 0.5, 880, false);
      sprintState.advanceMovement(320 + i * 0.5, 880, true);
    }
    expect(sprintState.party[0].stamina).toBeLessThan(walkState.party[0].stamina);
  });

  it('builds 800x1120m blueprint world, diagonal rivers, 100x68m Ashenford, SW Capital Road, & off-center passes', () => {
    const state = new WorldProofState();
    const map = state.map;

    expect(WORLD_WIDTH).toBe(800);
    expect(WORLD_DEPTH).toBe(1120);
    expect(SKIRT_SIZE).toBe(80);
    expect(NAV_CELL_SIZE).toBe(4);
    expect(NAV_COLS).toBe(200);
    expect(NAV_ROWS).toBe(280);
    expect(START_POS).toEqual({ x: 400, z: 968 });
    expect(GATE_POS).toEqual({ x: 400, z: 980 });
    expect(BOSS_CRATER_POS).toEqual({ x: 535, z: 105 });
    expect(CHOKEPOINT_1_POS).toEqual({ x: 670, z: 660 });
    expect(CHOKEPOINT_2_POS).toEqual({ x: 140, z: 360 });
    expect(map.terrainAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBe('crater');
    expect(map.getRoadBlend(CAPITAL_SIGNPOST_POS.x, CAPITAL_SIGNPOST_POS.z)).toBeGreaterThan(0.5);

    // Diagonal River 1 & River 2 anchors
    expect(map.river1CenterZ(190)).toBeCloseTo(810, 0);
    expect(map.river1CenterZ(510)).toBeCloseTo(920, 0);
    expect(map.river2CenterZ(485)).toBeCloseTo(470, 0);

    // Closed 100x68m Ashenford perimeter walls except North Gate (400, 980)
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.minZ, 0.4)).toBe(false);
    expect(map.isSolidAt(GATE_POS.x - 18, ASHENFORD_BOUNDS.minZ, 0.2)).toBe(true);
    expect(map.isSolidAt(GATE_POS.x, ASHENFORD_BOUNDS.maxZ, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.minX, 1014, 0.2)).toBe(true);
    expect(map.isSolidAt(ASHENFORD_BOUNDS.maxX, 1014, 0.2)).toBe(true);
    expect(map.getHeight(400, 1014)).toBeCloseTo(ASHENFORD_PLATEAU_Y, 1);
    expect(map.getCobbleWeight(400, 1014)).toBeGreaterThan(0.75);

    // 30-40m firing clearance around Ashenford -> dense Z1 forest outside
    const insideClearance = map.trees.filter(
      (t) => t.x >= 325 && t.x <= 475 && t.z >= 952 && t.z <= 1075
    );
    expect(insideClearance.length).toBe(0);
    const z1Trees = map.trees.filter((t) => t.zone === 1);
    expect(z1Trees.length).toBeGreaterThan(450);

    // 2 intact diagonal bridges + 1 Broken Bridge
    expect(map.bridges.length).toBe(3);
    const wb = map.bridges.find((b) => b.id === 'west_bridge')!;
    const bb = map.bridges.find((b) => b.id === 'broken_bridge')!;
    const zb = map.bridges.find((b) => b.id === 'z2_bridge')!;
    expect(wb.x).toBe(WEST_BRIDGE_POS.x);
    expect(zb.x).toBe(Z2_BRIDGE_POS.x);
    expect(bb.broken).toBe(true);
    expect(map.isSolidAt(wb.x, wb.z, 0.4)).toBe(false);
    expect(map.isSolidAt(zb.x, zb.z, 0.4)).toBe(false);
    expect(map.isSolidAt(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z, 0.2)).toBe(false);
    expect(map.getHeight(wb.x, wb.z)).toBeLessThan(WATER_LEVEL);
    expect(map.getWalkHeight(wb.x, wb.z)).toBeGreaterThan(0.2);
    expect(map.getWalkHeight(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z)).toBeGreaterThan(0.35);

    // POIs & Bosses / Spawner
    expect(map.pois.length).toBe(4);
    expect(map.patrols.length).toBe(3); // Gatekeeper 1, Gatekeeper 2, Boss Crater
    expect(map.wildlife.length).toBe(8);

    const stateCheck = new WorldProofState();
    expect(stateCheck.spawner.activePatrols.length).toBe(17); // 5 Z1 + 6 Z2 + 6 Z3

    // Daily rollover adds +4.5% Blight Creep
    stateCheck.partyX = START_POS.x;
    stateCheck.partyZ = START_POS.z;
    stateCheck.time.timeHours = 23.95;
    const prevCreep = stateCheck.blightCreep;
    stateCheck.updateTime(10, true);
    expect(stateCheck.day).toBe(2);
    expect(stateCheck.blightCreep).toBeCloseTo(prevCreep + 4.5, 2);

    // Canyon & cliff boulders must stay >= 6.5m clear of Main Dirt Road
    for (const cb of map.cliffBoulders) {
      expect(map.getDistanceToRoadM(cb.x, cb.z)).toBeGreaterThanOrEqual(6.5);
    }

    // VP refills to 6/6 upon entering Ashenford or stepping onto Waystation sanctuary
    stateCheck.valorPoints = 2;
    stateCheck.partyX = START_POS.x;
    stateCheck.partyZ = START_POS.z;
    stateCheck.advanceMovement(400, 1005, false); // enters Ashenford safe zone
    expect(stateCheck.valorPoints).toBe(6);

    stateCheck.valorPoints = 1;
    stateCheck.partyX = WAYSTATION_1_POS.x + 8;
    stateCheck.partyZ = WAYSTATION_1_POS.z;
    stateCheck.advanceMovement(WAYSTATION_1_POS.x, WAYSTATION_1_POS.z, false);
    expect(stateCheck.valorPoints).toBe(6);
  });

  it('runs March-Driven 8-min clock pausing when stationary or inside Ashenford', () => {
    const state = new WorldProofState();
    expect(DAY_LENGTH_SECONDS).toBe(480);
    expect(START_TIME_HOURS).toBe(8.5);
    expect(state.time.getFormattedTime()).toBe('08:30');
    expect(state.getSightRadiusM()).toBe(42);

    state.updateTime(30, false);
    expect(state.time.getFormattedTime()).toBe('08:30');

    state.partyX = 400;
    state.partyZ = 1014;
    state.updateTime(60, true);
    expect(state.time.getFormattedTime()).toBe('08:30');

    state.partyX = START_POS.x;
    state.partyZ = START_POS.z;
    state.updateTime(20, true);
    expect(state.time.getFormattedTime()).toBe('09:30');
  });

  it('runs pure-ambience Overworld (0 BGM outside combat, battle BGM only) & Single-Bind Web Audio safety', () => {
    const state = new WorldProofState();
    let createMediaCalls = 0;

    const makeGain = () => ({ gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() });
    const makeFilter = () => ({ type: 'lowpass', frequency: { value: 20000 }, Q: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
    const makeSource = () => ({
      buffer: null,
      loop: false,
      playbackRate: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });

    const mockCtx = {
      state: 'running',
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      suspend: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createGain: vi.fn(makeGain),
      createBiquadFilter: vi.fn(makeFilter),
      createDynamicsCompressor: vi.fn(() => ({
        threshold: { value: -2 },
        knee: { value: 6 },
        ratio: { value: 12 },
        attack: { value: 0.003 },
        release: { value: 0.12 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createStereoPanner: vi.fn(() => ({ pan: { value: 0 }, connect: vi.fn() })),
      decodeAudioData: vi.fn(async () => ({ duration: 2 } as unknown as AudioBuffer)),
      createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(44100) })),
      createBufferSource: vi.fn(makeSource),
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      createMediaElementSource: vi.fn(() => {
        createMediaCalls++;
        return { connect: vi.fn() };
      }),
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
    });

    audio.unlockFromUserGesture();
    expect(createMediaCalls).toBe(1);

    state.partyX = 400;
    state.partyZ = 1014;
    audio.update(0.1, 0.2, 'village', { isNight: false, inAshenford: true, riverDist: 99, fireDist: 20 });
    expect(audio.getActiveBgmKey()).toBeNull();

    state.partyX = START_POS.x;
    state.partyZ = START_POS.z;
    audio.update(0.1, 0.5, 'road', { isNight: false, inAshenford: false, riverDist: 99, fireDist: 99 });
    expect(audio.getActiveBgmKey()).toBeNull();

    audio.playBattleMusic(true);
    expect(audio.getActiveBgmKey()).toBe('bgm_battle');
    audio.playBattleMusic(false);
    expect(audio.getActiveBgmKey()).toBeNull();
    expect(createMediaCalls).toBe(1);
    audio.destroy();
  });

  it('computes smooth +/-4m bridge approach ramps and flush +0.30m raised deck top in WorldMap.getWalkableHeight', () => {
    const map = new WorldMap();
    const wb = map.bridges.find((b) => b.id === 'west_bridge')!;
    const z2b = map.bridges.find((b) => b.id === 'z2_bridge')!;

    for (const b of [wb, z2b]) {
      const centerY = map.getWalkableHeight(b.x, b.z);
      expect(centerY).toBeCloseTo(1.36, 2);

      // Walk along local bridge axis (yaw rotates +Z forward vector: (sin(yaw), cos(yaw)))
      const fwdX = Math.sin(b.yaw);
      const fwdZ = Math.cos(b.yaw);
      const endY = map.getWalkableHeight(b.x + fwdX * b.halfLength, b.z + fwdZ * b.halfLength);
      const midRampDist = b.halfLength + 2.0;
      const midRampY = map.getWalkableHeight(b.x + fwdX * midRampDist, b.z + fwdZ * midRampDist);
      const midRampGroundY = map.getHeight(b.x + fwdX * midRampDist, b.z + fwdZ * midRampDist);
      const farDist = b.halfLength + 4.5;
      const farX = b.x + fwdX * farDist;
      const farZ = b.z + fwdZ * farDist;
      expect(endY).toBeCloseTo(0.58, 2);
      expect(midRampY).toBeGreaterThanOrEqual(Math.min(0.58, midRampGroundY) - 0.01);
      expect(midRampY).toBeLessThanOrEqual(Math.max(0.58, midRampGroundY) + 0.01);
      expect(Math.abs(midRampY - midRampGroundY)).toBeLessThanOrEqual(0.45);
      expect(map.getWalkableHeight(farX, farZ)).toBeCloseTo(map.getHeight(farX, farZ), 4);
    }

    // Canonical 2-arch Broken Bridge now supports walkable emergency timber planks across the central breach
    const bb = map.bridges.find((b) => b.broken)!;
    expect(map.getWalkableHeight(bb.x, bb.z)).toBeGreaterThanOrEqual(0.58);
  });

  it('idempotently starts .mp3 ambience loops once, preloads sfx_combat_start, mixes Day/Dusk/Night 3.8s swells, campfire <13m & wolf one-shots', async () => {
    const state = new WorldProofState();
    const sources: Array<{ buffer: AudioBuffer | null; loop: boolean; startCount: number; stopCount: number; disconnectCount: number; playbackRate: { value: number } }> = [];
    const panNodes: Array<{ pan: { value: number } }> = [];
    const cancelSpy = vi.fn();
    const setValueSpy = vi.fn();
    const rampSpy = vi.fn();

    const mockCtx = {
      state: 'running',
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      suspend: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createGain: vi.fn(() => {
        const g = {
          gain: {
            value: 0,
            cancelScheduledValues: (t: number) => cancelSpy(t),
            setValueAtTime: (v: number, t: number) => {
              g.gain.value = v;
              setValueSpy(v, t);
            },
            linearRampToValueAtTime: (v: number, t: number) => rampSpy(v, t),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        return g;
      }),
      createBiquadFilter: vi.fn(() => ({ type: 'lowpass', frequency: { value: 20000 }, Q: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() })),
      createDynamicsCompressor: vi.fn(() => ({
        threshold: { value: -2 },
        knee: { value: 6 },
        ratio: { value: 12 },
        attack: { value: 0.003 },
        release: { value: 0.12 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createStereoPanner: vi.fn(() => {
        const p = { pan: { value: 0 }, connect: vi.fn() };
        panNodes.push(p);
        return p;
      }),
      decodeAudioData: vi.fn(async () => ({ duration: 4 } as unknown as AudioBuffer)),
      createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(44100) })),
      createBufferSource: vi.fn(() => {
        const s = {
          buffer: null as AudioBuffer | null,
          loop: false,
          playbackRate: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(() => {
            s.disconnectCount++;
          }),
          startCount: 0,
          stopCount: 0,
          disconnectCount: 0,
          start: vi.fn(() => {
            s.startCount++;
          }),
          stop: vi.fn(() => {
            s.stopCount++;
          }),
        };
        sources.push(s);
        return s;
      }),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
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

    // Trigger unlock & allow async fetch + decodeAudioData microtasks to complete
    audio.unlockFromUserGesture();
    await new Promise((r) => setTimeout(r, 10));
    // Re-unlock multiple times: must never start any loop twice
    audio.unlockFromUserGesture();
    audio.unlockFromUserGesture();

    expect(audio.isAmbienceLoopStarted('amb_z1_day')).toBe(true);
    expect(audio.isAmbienceLoopStarted('amb_campfire')).toBe(true);
    expect(audio.hasCombatSfxBuffered('sfx_combat_start')).toBe(true);
    // Non-essential combat SFX are deferred until after first interactive frame renders
    expect(audio.hasCombatSfxBuffered('sfx_sword_hit')).toBe(false);
    expect(sources.every((s) => s.startCount <= 1)).toBe(true);
    const loopSourcesAtStart = sources.length;
    expect(loopSourcesAtStart).toBe(7);

    // 3-Tier Bus +5% Overworld micro-balance
    const busSnap = audio.getBusStructureSnapshot();
    expect(busSnap.hasMasterBus).toBe(true);
    expect(busSnap.hasAmbienceBus).toBe(true);
    expect(busSnap.hasFootstepBus).toBe(true);
    expect(busSnap.hasCombatMusicBus).toBe(true);
    expect(busSnap.hasCombatSfxBus).toBe(true);
    expect(busSnap.hasMasterLimiter).toBe(true);
    expect(busSnap.ambienceNominal).toBeCloseTo(0.62, 2);
    expect(busSnap.footstepNominal).toBeCloseTo(0.72, 2);
    expect(audio.getAmbientBusGain()).toBeCloseTo(0.62, 2);
    expect(audio.getFootstepBusGain()).toBeCloseTo(0.72, 2);

    // Triggering combat preload loads deferred combat SFX cleanly
    audio.playBattleMusic(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(audio.hasCombatSfxBuffered('sfx_sword_hit')).toBe(true);
    audio.playBattleMusic(false);

    // Zero dread must keep dreadFilter wide open (>= 18000 Hz) & raise amb_z1_day cleanly (0.42)
    state.partyX = START_POS.x;
    state.partyZ = START_POS.z;
    for (let i = 0; i < 42; i++) {
      audio.update(0.1, 0, 'road', { isNight: false, timeHours: 10, inAshenford: false, riverDist: 99, fireDist: 99 });
    }
    expect(audio.getDreadFilterFrequency()).toBeGreaterThanOrEqual(18000);
    expect(audio.getAmbienceGain('amb_z1_day')).toBeCloseTo(0.42, 2);
    expect(audio.getAmbienceGain('amb_night_dread')).toBeLessThan(0.02);

    // Night in Zone 2 drops amb_z2_mire playbackRate to 0.92, attenuates mire gain (~0.062) to avoid crackle, and raises night_dread (~0.085)
    state.partyZ = 450;
    for (let i = 0; i < 42; i++) {
      audio.update(0.1, 0, 'mud', { isNight: true, timeHours: 22.5, inAshenford: false, riverDist: 99, fireDist: 99 });
    }
    expect(audio.getAmbienceRate('amb_z2_mire')).toBeCloseTo(0.92, 2);
    expect(audio.getAmbienceGain('amb_z2_mire')).toBeCloseTo(0.062, 2);
    expect(audio.getAmbienceGain('amb_night_dread')).toBeGreaterThan(0.07);

    // Night in Zone 3 near Boss Crater drops amb_z3_ash rate to 0.90, attenuates ash gain (~0.117), and escalates dread (~0.19)
    state.partyX = BOSS_CRATER_POS.x;
    state.partyZ = BOSS_CRATER_POS.z + 5;
    for (let i = 0; i < 42; i++) {
      audio.update(0.1, 0, 'crater', { isNight: true, timeHours: 23, inAshenford: false, riverDist: 99, fireDist: 99 });
    }
    expect(audio.getAmbienceRate('amb_z3_ash')).toBeCloseTo(0.90, 2);
    expect(audio.getAmbienceGain('amb_z3_ash')).toBeCloseTo(0.117, 2);
    expect(audio.getAmbienceGain('amb_night_dread')).toBeGreaterThan(0.16);

    // Campfire audible within < 13m of WAYSTATION_1_POS
    state.partyX = WAYSTATION_1_POS.x + 2;
    state.partyZ = WAYSTATION_1_POS.z + 2;
    for (let i = 0; i < 42; i++) {
      audio.update(0.1, 0, 'forest', { isNight: false, timeHours: 14, inAshenford: false, riverDist: 99 });
    }
    expect(audio.getAmbienceGain('amb_campfire')).toBeGreaterThan(0.12);

    // Inside Ashenford (z >= 978) mutes all wilderness loops, fades in amb_ashenford (0.34), and keeps plaza road clear of campfire
    state.partyX = WELL_POS.x;
    state.partyZ = WELL_POS.z - 8.5;
    for (let i = 0; i < 42; i++) {
      audio.update(0.1, 0, 'village', { isNight: false, timeHours: 14, inAshenford: true, riverDist: 99 });
    }
    expect(audio.getAmbienceGain('amb_z1_day')).toBe(0);
    expect(audio.getAmbienceGain('amb_z1_night')).toBe(0);
    expect(audio.getAmbienceGain('amb_ashenford')).toBeCloseTo(0.34, 2);
    expect(audio.getAmbienceGain('amb_campfire')).toBeLessThan(0.01);

    // Blacksmith Forge hearth triggers amb_campfire within < 13m
    state.partyX = BLACKSMITH_FORGE_POS.x + 1;
    state.partyZ = BLACKSMITH_FORGE_POS.z + 1;
    for (let i = 0; i < 40; i++) {
      audio.update(0.1, 0, 'village', { isNight: false, timeHours: 14, inAshenford: true, riverDist: 99 });
    }
    expect(audio.getAmbienceGain('amb_campfire')).toBeGreaterThan(0.14);

    // Guard: GFX High <-> Low toggles & Pause/Resume MUST NEVER duplicate ambient sources or reset masterGain to 1.0
    state.setMasterVolume(0.65);
    for (let cycle = 0; cycle < 5; cycle++) {
      state.toggleGfxQuality();
      state.setModalOpen(true, true);
      state.setModalOpen(false, false);
      audio.unlockFromUserGesture();
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(audio.getActiveAmbienceSourceCount()).toBe(7);
    expect(sources.filter((s) => s.loop).length).toBe(loopSourcesAtStart);
    expect(sources.slice(0, loopSourcesAtStart).every((s) => s.startCount === 1)).toBe(true);
    expect(audio.getAmbienceGain('amb_ashenford')).toBeCloseTo(0.34, 2);
    // Ramp-safe guard invoked during crossfades
    expect(cancelSpy).toHaveBeenCalled();
    expect(setValueSpy).toHaveBeenCalled();
    expect(rampSpy).toHaveBeenCalled();

    // Force-restarting an active loop MUST stop & disconnect previous source before creating a new one
    const prevZ1Src = sources[0];
    audio.tryStartAmbienceLoop('amb_z1_day', true);
    expect(prevZ1Src.stopCount).toBe(1);
    expect(prevZ1Src.disconnectCount).toBe(1);
    expect(audio.getActiveAmbienceSourceCount()).toBe(7);

    // Wolf howl triggers a non-looping StereoPannerNode one-shot
    const sourcesBeforeWolf = sources.length;
    const fired = audio.triggerWolfHowl(0.45);
    expect(fired).toBe(true);
    expect(sources.length).toBe(sourcesBeforeWolf + 1);
    const wolfSrc = sources[sources.length - 1];
    expect(wolfSrc.loop).toBe(false);
    expect(panNodes[panNodes.length - 1]?.pan.value).toBeCloseTo(0.45, 2);

    audio.destroy();
  });

  it('suspends AudioContext & pauses BGM on game:paused and scales masterGain on setMasterVolume', () => {
    const state = new WorldProofState();
    const gains: Array<{ gain: { value: number } }> = [];
    const bgmMockEls: Array<{ src: string; pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn>; muted: boolean; paused: boolean }> = [];

    const mockCtx = {
      state: 'running' as 'running' | 'suspended',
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
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        gains.push(g);
        return g;
      }),
      createBiquadFilter: vi.fn(() => ({ type: 'lowpass', frequency: { value: 20000 }, Q: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() })),
      createBufferSource: vi.fn(() => ({ buffer: null, loop: false, playbackRate: { value: 1 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() })),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
    };

    const audio = new AudioManager(state, {
      createContext: () => mockCtx as unknown as AudioContext,
      createAudio: (src) => {
        const el = {
          src,
          loop: false,
          preload: 'auto',
          volume: 1,
          muted: false,
          paused: true,
          play: vi.fn().mockResolvedValue(undefined),
          pause: vi.fn(),
        };
        bgmMockEls.push(el);
        return el as unknown as HTMLAudioElement;
      },
    });

    audio.unlockFromUserGesture();
    audio.playBattleMusic(true);
    state.setMasterVolume(0.5);
    expect(state.masterVolume).toBe(0.5);
    expect(gains[0].gain.value).toBeCloseTo(0.5, 2);

    const playCallsBeforePause = bgmMockEls.reduce((s, e) => s + e.play.mock.calls.length, 0);
    // Camp / Village modal (suspendAudio = false) keeps AudioContext running while pausing Overworld world movement
    state.setModalOpen(true, false);
    expect(state.isModalOpen).toBe(true);
    expect(state.isAudioSuspended).toBe(false);
    expect(mockCtx.suspend).toHaveBeenCalledTimes(0);
    state.setModalOpen(false, false);

    // Pause / Settings modal (suspendAudio = true) suspends AudioContext & pauses BGM
    state.setModalOpen(true, true);
    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);
    expect(bgmMockEls.every((e) => e.pause.mock.calls.length >= 1)).toBe(true);

    // Unpause when unmuted resumes context and active BGM
    state.setModalOpen(false);
    expect(mockCtx.resume).toHaveBeenCalled();
    const playCallsAfterResume = bgmMockEls.reduce((s, e) => s + e.play.mock.calls.length, 0);
    expect(playCallsAfterResume).toBeGreaterThan(playCallsBeforePause);

    // Muted stays silent across pause/resume
    state.toggleMute();
    const playCallsWhenMuted = bgmMockEls.reduce((s, e) => s + e.play.mock.calls.length, 0);
    state.setModalOpen(true);
    state.setModalOpen(false);
    expect(bgmMockEls.reduce((s, e) => s + e.play.mock.calls.length, 0)).toBe(playCallsWhenMuted);

    audio.destroy();
  });
});
