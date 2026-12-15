import type { TerrainType } from '../data/terrain.ts';
import { EventBus, type CombatSfxKind } from './EventBus.ts';
import { BLACKSMITH_FORGE_POS } from './ashenfordLayout.ts';
import {
  BOSS_CRATER_POS,
  GATE_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  ZONE_1_MIN_Z,
  ZONE_2_MIN_Z,
} from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export type BgmKey = 'bgm_village' | 'bgm_explore_z1' | 'bgm_mire_z2' | 'bgm_ash_z3' | 'bgm_battle';
export type SfxKey = 'footstep_grass' | 'footstep_dirt' | 'footstep_wood' | 'footstep_mud' | 'ui_click';
export type AmbLoopKey =
  | 'amb_z1_day'
  | 'amb_z1_night'
  | 'amb_z2_mire'
  | 'amb_z3_ash'
  | 'amb_night_dread'
  | 'amb_ashenford'
  | 'amb_campfire';
export type WolfShotKey = 'amb_z1_night_wolf1' | 'amb_z1_night_wolf2';

const ALL_BGM_KEYS: readonly BgmKey[] = ['bgm_battle'];

const ALL_AMB_LOOP_KEYS: readonly AmbLoopKey[] = [
  'amb_z1_day',
  'amb_z1_night',
  'amb_z2_mire',
  'amb_z3_ash',
  'amb_night_dread',
  'amb_ashenford',
  'amb_campfire',
];

const WILDERNESS_LOOP_KEYS: readonly AmbLoopKey[] = [
  'amb_z1_day',
  'amb_z1_night',
  'amb_z2_mire',
  'amb_z3_ash',
  'amb_night_dread',
];

export type CombatSfxFileKey =
  | 'sfx_combat_start'
  | 'sfx_sword_hit'
  | 'sfx_bow_shoot'
  | 'sfx_shield_block'
  | 'sfx_magic_cast'
  | 'sfx_hit_flesh_monster'
  | 'sfx_hit_flesh_boss'
  | 'sfx_hit_flesh_player_men'
  | 'sfx_monster_roar'
  | 'sfx_monster_die'
  | 'sfx_monster_boss_die'
  | 'sfx_player_die'
  | 'sfx_heal_potion'
  | 'sfx_victory'
  | 'sfx_defeat';

const ALL_COMBAT_SFX_KEYS: readonly CombatSfxFileKey[] = [
  'sfx_combat_start',
  'sfx_sword_hit',
  'sfx_bow_shoot',
  'sfx_shield_block',
  'sfx_magic_cast',
  'sfx_hit_flesh_monster',
  'sfx_hit_flesh_boss',
  'sfx_hit_flesh_player_men',
  'sfx_monster_roar',
  'sfx_monster_die',
  'sfx_monster_boss_die',
  'sfx_player_die',
  'sfx_heal_potion',
  'sfx_victory',
  'sfx_defeat',
];

const COMBAT_SFX_KEY_TO_FILE: Partial<Record<CombatSfxKind, { file: CombatSfxFileKey; gain: number; jitter: boolean }>> = {
  combat_start: { file: 'sfx_combat_start', gain: 0.28, jitter: false },
  sword_hit: { file: 'sfx_sword_hit', gain: 0.27, jitter: true },
  bow_shoot: { file: 'sfx_bow_shoot', gain: 0.28, jitter: true },
  shield_block: { file: 'sfx_shield_block', gain: 0.27, jitter: true },
  magic_cast: { file: 'sfx_magic_cast', gain: 0.27, jitter: true },
  hit_flesh_monster: { file: 'sfx_hit_flesh_monster', gain: 0.26, jitter: true },
  hit_flesh_boss: { file: 'sfx_hit_flesh_boss', gain: 0.31, jitter: true },
  hit_flesh_player_men: { file: 'sfx_hit_flesh_player_men', gain: 0.28, jitter: true },
  monster_roar: { file: 'sfx_monster_roar', gain: 0.30, jitter: true },
  monster_die: { file: 'sfx_monster_die', gain: 0.28, jitter: true },
  monster_boss_die: { file: 'sfx_monster_boss_die', gain: 0.32, jitter: false },
  player_die: { file: 'sfx_player_die', gain: 0.29, jitter: true },
  heal_potion: { file: 'sfx_heal_potion', gain: 0.27, jitter: true },
  victory: { file: 'sfx_victory', gain: 0.31, jitter: false },
  defeat: { file: 'sfx_defeat', gain: 0.31, jitter: false },
};

export interface AudioEnvParams {
  isNight?: boolean;
  inAshenford?: boolean;
  riverDist?: number;
  fireDist?: number;
  campFireBoost?: boolean;
  zone?: 1 | 2 | 3;
  timeHours?: number;
}

export interface AudioManagerDeps {
  createContext?: () => AudioContext | null;
  createAudio?: (src: string) => HTMLAudioElement;
  fetchAudio?: (url: string) => Promise<ArrayBuffer | null>;
}

const AMBIENCE_BUS_NOMINAL = 0.62;
const FOOTSTEP_BUS_NOMINAL = 0.72;
export const COMBAT_MUSIC_BUS_NOMINAL = 0.92;
export const COMBAT_SFX_BUS_NOMINAL = 0.56;
export const HOMEWARD_TENSION_CUTOFF_M = 35;
const DEFERRED_COMBAT_SFX_KEYS: readonly CombatSfxFileKey[] = ALL_COMBAT_SFX_KEYS.filter(
  (k) => k !== 'sfx_combat_start' && k !== 'sfx_monster_roar'
);

interface AmbLoopRuntime {
  buffer: AudioBuffer | null;
  source: AudioBufferSourceNode | null;
  gain: GainNode | null;
  started: boolean;
  targetGain: number;
  currentGain: number;
  scheduledGain: number;
  targetRate: number;
  currentRate: number;
}

export class AudioManager {
  private readonly state: WorldProofState;
  private readonly deps: AudioManagerDeps;
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private combatSfxBuffers = new Map<CombatSfxFileKey, AudioBuffer>();
  private battleAmbBuffer: AudioBuffer | null = null;
  private battleAmbSource: AudioBufferSourceNode | null = null;
  private battleAmbGain: GainNode | null = null;
  private battleAmbFilter: BiquadFilterNode | null = null;
  private battleAmbActive = false;
  private campFireOverlayActive = false;
  private pendingCombatStartSfx = false;
  private prefetchedRaw = new Map<string, Promise<ArrayBuffer | null>>();
  private currentAudioZone: 'ashenford' | 1 | 2 | 3 = 'ashenford';
  private wolfBuffers = new Map<WolfShotKey, AudioBuffer>();
  private ambLoops = new Map<AmbLoopKey, AmbLoopRuntime>();
  private loadingOverworldBuffers = false;
  private loadingCombatBuffers = false;
  private firstInteractiveRendered = false;
  private unlocked = false;
  private paused = false;
  private destroyed = false;

  // Strict 3-Tier Audio Bus:
  // Tier 1 (per-track GainNode) -> Tier 2 (category buses -> dreadFilter) -> Tier 3 (masterBus -> masterLimiter)
  private masterBus: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private dreadFilter: BiquadFilterNode | null = null;
  private ambienceBus: GainNode | null = null;
  private footstepBus: GainNode | null = null;
  private combatMusicBus: GainNode | null = null;
  private combatSfxBus: GainNode | null = null;
  private voBus: GainNode | null = null;
  private heartbeatGain: GainNode | null = null;
  private cutsceneActive = false;
  private titleScreenActive = false;
  private activeVoSource: AudioBufferSourceNode | null = null;
  private activeVoGain: GainNode | null = null;
  private activeVoToken = 0;
  private voBufferCache = new Map<string, AudioBuffer>();
  private activeBarkSource: AudioBufferSourceNode | null = null;
  private activeBarkGain: GainNode | null = null;
  private activeBarkToken = 0;
  private barkDuckingActive = false;
  private barkBufferCache = new Map<string, AudioBuffer>();

  // Single-Bind HTMLAudioElement Tracking
  private activeBgmKey: BgmKey | null = null;
  private bgmEls = new Map<BgmKey, HTMLAudioElement>();
  private bgmGains = new Map<BgmKey, GainNode>();
  private bgmTargets = new Map<BgmKey, number>();
  private readonly boundElements = new WeakSet<HTMLAudioElement>();
  private boundBgmCount = 0;

  // Cadence & Dread Modulation State
  private strideTimerS = 0.25;
  private inBattleMode = false;
  private homewardTensionActive = false;
  private homewardPreviewUntilGate = false;
  private homewardReliefPlayed = false;
  private targetDread = 0;
  private currentDread = 0;
  private lastFilterHz = 20000;
  private lastAmbienceBusScalar = AMBIENCE_BUS_NOMINAL;
  private lastScheduledMasterGain = -1;
  private heartbeatTimerS = 0.2;
  private wolfTimerS = 22 + Math.random() * 23;
  private unsubs: Array<() => void> = [];

  private readonly onGesture = (): void => {
    this.unlockFromUserGesture();
  };

  private readonly onVisibility = (): void => {
    if (this.destroyed) return;
    if (document.hidden || this.paused) {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
      for (const a of this.bgmEls.values()) a.pause();
    } else if (this.unlocked && !this.state.muted) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx
          .resume()
          .then(() => {
            if (!this.destroyed && !this.paused) this.syncMasterGain(true);
          })
          .catch(() => {});
      }
      this.syncMasterGain(true);
      if (this.activeBgmKey) {
        const el = this.bgmEls.get(this.activeBgmKey);
        el?.play().catch(() => {});
      }
    }
  };

  constructor(state: WorldProofState, deps: AudioManagerDeps = {}) {
    this.state = state;
    this.deps = deps;

    for (const key of ALL_AMB_LOOP_KEYS) {
      this.ambLoops.set(key, {
        buffer: null,
        source: null,
        gain: null,
        started: false,
        targetGain: 0,
        currentGain: 0,
        scheduledGain: 0,
        targetRate: 1.0,
        currentRate: 1.0,
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGesture, { capture: true, passive: true });
      window.addEventListener('keydown', this.onGesture, { capture: true, passive: true });
      window.addEventListener('click', this.onGesture, { capture: true, passive: true });
      window.addEventListener('touchstart', this.onGesture, { capture: true, passive: true });
      if (typeof fetch !== 'undefined' && !deps.fetchAudio) {
        const startUrl = './assets/audio/sfx_combat_start.mp3';
        this.prefetchedRaw.set(startUrl, this.fetchArrayBuffer(startUrl));
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }

    this.unsubs.push(
      EventBus.on('audio:mute-changed', (muted) => this.applyMuteState(muted)),
      EventBus.on('audio:volume-changed', (vol) => this.applyMasterVolume(vol)),
      EventBus.on('audio:suspended', (paused) => this.setPaused(paused)),
      EventBus.on('toast:show', () => this.playUiClick()),
      EventBus.on('combat:sfx', (kind) => this.playCombatSfx(kind)),
      EventBus.on('combat:battle-ambience', (active) => this.setCombatAmbienceActive(active)),
      EventBus.on('audio:campfire-overlay', (active) => {
        this.campFireOverlayActive = active;
      })
    );
  }

  private rampGainSafe(param: AudioParam | undefined, target: number, durationS: number): void {
    if (!param || !this.ctx) return;
    const clamped = Number.isFinite(target) ? Math.max(0, Math.min(2, target)) : 0;
    const rawNow = this.ctx.currentTime;
    const now = Number.isFinite(rawNow) ? Math.max(0, rawNow) : 0;
    const rawCur = param.value;
    const cur = Number.isFinite(rawCur) ? Math.max(0, Math.min(2, rawCur)) : clamped;
    if (
      typeof param.cancelScheduledValues === 'function' &&
      typeof param.setValueAtTime === 'function' &&
      typeof param.linearRampToValueAtTime === 'function'
    ) {
      param.cancelScheduledValues(now);
      if (durationS <= 0.005 || this.ctx.state !== 'running') {
        param.setValueAtTime(clamped, now);
        param.value = clamped;
      } else {
        param.setValueAtTime(cur, now);
        param.linearRampToValueAtTime(clamped, now + durationS);
      }
    } else {
      param.value = clamped;
    }
  }

  private syncMasterGain(immediate = false): void {
    const vol = Number.isFinite(this.state.masterVolume) ? this.state.masterVolume : 1.0;
    const target = this.state.muted || this.titleScreenActive ? 0 : Math.max(0, Math.min(1, vol));
    if (!this.masterBus) return;
    if (!immediate && Math.abs(target - this.lastScheduledMasterGain) <= 0.001) return;
    this.lastScheduledMasterGain = target;
    if (immediate || this.ctx?.state !== 'running') {
      this.rampGainSafe(this.masterBus.gain, target, 0);
      if (typeof this.masterBus.gain.cancelScheduledValues !== 'function' || this.ctx?.state !== 'running') {
        this.masterBus.gain.value = target;
      }
    } else {
      this.rampGainSafe(this.masterBus.gain, target, 0.04);
    }
  }

  public setTitleScreenActive(active: boolean): void {
    if (this.destroyed) return;
    this.titleScreenActive = active;
    if (active) {
      this.stopCharacterBark();
      this.stopStoryVoiceover();
      this.homewardTensionActive = false;
      this.activeBgmKey = null;
      for (const k of ALL_BGM_KEYS) {
        this.bgmTargets.set(k, 0);
        const gNode = this.bgmGains.get(k);
        if (gNode) this.rampGainSafe(gNode.gain, 0, 0);
      }
      for (const a of this.bgmEls.values()) {
        if (!a.paused) a.pause();
      }
      for (const entry of this.ambLoops.values()) {
        entry.targetGain = 0;
        entry.currentGain = 0;
        if (entry.gain) this.rampGainSafe(entry.gain.gain, 0, 0);
      }
    }
    this.syncMasterGain(true);
    this.syncAudioDebugAttrs();
  }

  public isTitleScreenActive(): boolean {
    return this.titleScreenActive;
  }

  private forceResumeAudioPipeline(): void {
    if (this.destroyed || this.paused) return;
    this.ensureAudioContext();
    if (!this.ctx) return;
    this.syncMasterGain(true);
    if (this.dreadFilter) {
      this.dreadFilter.frequency.value = Number.isFinite(this.lastFilterHz)
        ? Math.max(650, Math.min(20000, this.lastFilterHz))
        : 20000;
    }
    if (this.ambienceBus) {
      this.ambienceBus.gain.value = Number.isFinite(this.lastAmbienceBusScalar)
        ? Math.max(0.06, Math.min(2, this.lastAmbienceBusScalar))
        : AMBIENCE_BUS_NOMINAL;
    }
    if (this.footstepBus) this.footstepBus.gain.value = FOOTSTEP_BUS_NOMINAL;
    if (this.combatMusicBus) this.combatMusicBus.gain.value = COMBAT_MUSIC_BUS_NOMINAL;
    if (this.combatSfxBus) this.combatSfxBus.gain.value = COMBAT_SFX_BUS_NOMINAL;

    for (const entry of this.ambLoops.values()) {
      entry.scheduledGain = -1;
    }
    this.startAllReadyAmbienceLoops();
    if (this.battleAmbActive) {
      this.tryStartBattleAmbience();
    }
    if (this.pendingCombatStartSfx) {
      this.pendingCombatStartSfx = false;
      this.playCombatSfx('combat_start');
    }
    if (!this.state.muted) {
      if (this.inBattleMode) {
        this.switchBgm('bgm_battle', true);
      } else {
        this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
      }
    }
    if (this.firstInteractiveRendered) {
      this.scheduleDeferredCombatAudioPreload();
    }
    this.syncAudioDebugAttrs();
  }

  public setPaused(paused: boolean): void {
    if (this.destroyed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.stopCharacterBark();
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
      for (const a of this.bgmEls.values()) a.pause();
      this.syncAudioDebugAttrs();
      return;
    }

    const hidden = typeof document !== 'undefined' && document.hidden;
    if (!hidden && this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx
          .resume()
          .then(() => {
            this.forceResumeAudioPipeline();
          })
          .catch(() => {});
      }
      // Preserve Tier-1 track gains; resume pipeline & confirm Tier-3 masterBus
      this.forceResumeAudioPipeline();
      if (!this.state.muted && this.activeBgmKey) {
        const el = this.bgmEls.get(this.activeBgmKey);
        if (el) {
          el.muted = false;
          el.play().catch(() => {});
        }
      }
    }
    this.syncAudioDebugAttrs();
  }

  public unlockFromUserGesture(): void {
    if (this.destroyed) return;
    const firstUnlock = !this.unlocked;
    this.unlocked = true;
    this.ensureAudioContext();

    if (this.paused) {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
      this.syncAudioDebugAttrs();
      return;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          this.forceResumeAudioPipeline();
        })
        .catch(() => {});
    } else {
      this.forceResumeAudioPipeline();
    }

    if (firstUnlock || !this.activeBgmKey) {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
    } else if (!this.state.muted) {
      const activeEl = this.bgmEls.get(this.activeBgmKey);
      if (activeEl && activeEl.paused) {
        activeEl.play().catch(() => {});
      }
    }
    this.syncAudioDebugAttrs();
  }

  public markFirstInteractiveFrameRendered(): void {
    this.firstInteractiveRendered = true;
    if (this.unlocked) {
      this.scheduleDeferredCombatAudioPreload();
    }
  }

  public scheduleDeferredCombatAudioPreload(): void {
    if (this.destroyed || this.loadingCombatBuffers || !this.ctx) return;
    if (typeof fetch === 'undefined' && !this.deps.fetchAudio) return;
    const trigger = () => {
      if (!this.destroyed) void this.preloadCombatAudioBuffers();
    };
    const w = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }) : undefined;
    if (w && typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(trigger, { timeout: 1200 });
    } else if (typeof setTimeout !== 'undefined') {
      setTimeout(trigger, 650);
    } else {
      trigger();
    }
  }

  public getBoundBgmCount(): number {
    return this.boundBgmCount;
  }

  public getActiveBgmKey(): BgmKey | null {
    return this.activeBgmKey;
  }

  public getDreadIntensity(): number {
    return this.currentDread;
  }

  public getDreadFilterFrequency(): number {
    return this.lastFilterHz;
  }

  public getAmbientBusGain(): number {
    return this.lastAmbienceBusScalar;
  }

  public getFootstepBusGain(): number {
    return this.footstepBus?.gain.value ?? FOOTSTEP_BUS_NOMINAL;
  }

  public isHomewardTensionActive(): boolean {
    return this.homewardTensionActive;
  }

  public enableHomewardPreviewUntilGate(): void {
    this.homewardPreviewUntilGate = true;
    this.homewardReliefPlayed = false;
  }

  public resetForNewExpedition(): void {
    this.inBattleMode = false;
    this.battleAmbActive = false;
    this.homewardTensionActive = false;
    this.homewardPreviewUntilGate = false;
    this.homewardReliefPlayed = false;
    this.pendingCombatStartSfx = false;
    this.stopCharacterBark();
    this.targetDread = 0;
    this.currentDread = 0;
    this.lastFilterHz = 20000;
    this.lastAmbienceBusScalar = AMBIENCE_BUS_NOMINAL;
    this.stopBattleAmbience();
    if (this.dreadFilter) {
      this.dreadFilter.frequency.value = 20000;
      this.dreadFilter.Q.value = 0.707;
    }
    this.activeBgmKey = null;
    for (const k of ALL_BGM_KEYS) {
      this.bgmTargets.set(k, 0);
      const gNode = this.bgmGains.get(k);
      if (gNode) this.rampGainSafe(gNode.gain, 0, 0.15);
    }
    for (const a of this.bgmEls.values()) {
      if (!a.paused) a.pause();
    }
    this.syncAudioDebugAttrs();
  }

  public getBusStructureSnapshot(): {
    hasMasterBus: boolean;
    hasMasterLimiter: boolean;
    hasAmbienceBus: boolean;
    hasFootstepBus: boolean;
    hasCombatMusicBus: boolean;
    hasCombatSfxBus: boolean;
    masterGain: number;
    ambienceNominal: number;
    footstepNominal: number;
    combatMusicNominal: number;
    combatSfxNominal: number;
  } {
    return {
      hasMasterBus: Boolean(this.masterBus),
      hasMasterLimiter: Boolean(this.masterLimiter),
      hasAmbienceBus: Boolean(this.ambienceBus),
      hasFootstepBus: Boolean(this.footstepBus),
      hasCombatMusicBus: Boolean(this.combatMusicBus),
      hasCombatSfxBus: Boolean(this.combatSfxBus),
      masterGain: this.masterBus?.gain.value ?? (this.state.muted ? 0 : this.state.masterVolume),
      ambienceNominal: AMBIENCE_BUS_NOMINAL,
      footstepNominal: FOOTSTEP_BUS_NOMINAL,
      combatMusicNominal: COMBAT_MUSIC_BUS_NOMINAL,
      combatSfxNominal: COMBAT_SFX_BUS_NOMINAL,
    };
  }

  public hasCombatSfxBuffered(fileKey: CombatSfxFileKey): boolean {
    return this.combatSfxBuffers.has(fileKey);
  }

  public getContextState(): string {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  public getAmbienceGain(key: AmbLoopKey): number {
    return this.ambLoops.get(key)?.currentGain ?? 0;
  }

  public getAmbienceRate(key: AmbLoopKey): number {
    return this.ambLoops.get(key)?.currentRate ?? 1.0;
  }

  public isAmbienceLoopStarted(key: AmbLoopKey): boolean {
    return Boolean(this.ambLoops.get(key)?.started);
  }

  public getActiveAmbienceSourceCount(): number {
    let count = 0;
    for (const entry of this.ambLoops.values()) {
      if (entry.source || entry.started) count++;
    }
    return count;
  }

  public getAudioDebugState(): {
    state: string;
    masterGain: number;
    muted: boolean;
    activeLoopCount: number;
    activeLoopKeys: string[];
    homewardTension: boolean;
  } {
    const activeLoopKeys: string[] = [];
    for (const [k, entry] of this.ambLoops) {
      if (entry.started && entry.source && (entry.targetGain > 0.005 || entry.currentGain > 0.005)) {
        activeLoopKeys.push(k);
      }
    }
    if ((this.inBattleMode || this.homewardTensionActive) && this.activeBgmKey && (this.bgmTargets.get(this.activeBgmKey) ?? 0) > 0.005) {
      activeLoopKeys.push(this.activeBgmKey);
    }
    if (this.battleAmbActive && this.battleAmbSource) {
      activeLoopKeys.push('sfx_fighting_scene');
    }
    const rawMaster = this.masterBus?.gain.value;
    const masterGain = Number.isFinite(rawMaster)
      ? rawMaster!
      : this.state.muted || this.titleScreenActive
        ? 0
        : this.state.masterVolume;
    return {
      state: this.getContextState(),
      masterGain: Number(masterGain.toFixed(3)),
      muted: this.state.muted,
      activeLoopCount: activeLoopKeys.length,
      activeLoopKeys,
      homewardTension: this.homewardTensionActive,
    };
  }

  private syncAudioDebugAttrs(): void {
    if (typeof document === 'undefined' || !document.body) return;
    const dbg = this.getAudioDebugState();
    document.body.dataset.audioState = dbg.state;
    document.body.dataset.audioMaster = String(dbg.masterGain);
    document.body.dataset.audioMuted = dbg.muted ? '1' : '0';
    document.body.dataset.audioLoops = String(dbg.activeLoopCount);
    document.body.dataset.audioKeys = dbg.activeLoopKeys.join(',');
  }

  private stopAmbienceLoop(key: AmbLoopKey): void {
    const entry = this.ambLoops.get(key);
    if (!entry) return;
    if (entry.source) {
      try {
        entry.source.stop();
        entry.source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      entry.source = null;
    }
    if (entry.gain) {
      try {
        entry.gain.disconnect();
      } catch {
        // Ignore
      }
      entry.gain = null;
    }
    entry.started = false;
  }

  private createAudioContext(): AudioContext | null {
    if (this.deps.createContext) return this.deps.createContext();
    if (typeof AudioContext !== 'undefined') return new AudioContext();
    return null;
  }

  private createAudioElement(src: string): HTMLAudioElement | null {
    if (this.deps.createAudio) return this.deps.createAudio(src);
    if (typeof Audio !== 'undefined') return new Audio(src);
    return null;
  }

  private async fetchArrayBuffer(url: string): Promise<ArrayBuffer | null> {
    if (this.deps.fetchAudio) return this.deps.fetchAudio(url);
    const cached = this.prefetchedRaw.get(url);
    if (cached) {
      this.prefetchedRaw.delete(url);
      return cached;
    }
    if (typeof fetch === 'undefined') return null;
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      return await resp.arrayBuffer();
    } catch {
      return null;
    }
  }

  private ensureAudioContext(): void {
    if (!this.ctx) {
      this.ctx = this.createAudioContext();
      if (this.ctx) {
        this.initSharedDreadGraph(this.ctx);
        this.initSingleBindBgmElements(this.ctx);
      }
    }

    if (!this.loadingOverworldBuffers && this.ctx && (typeof fetch !== 'undefined' || Boolean(this.deps.fetchAudio))) {
      this.loadingOverworldBuffers = true;
      void this.preloadOverworldAudioBuffers();
    }
  }

  private initSharedDreadGraph(ctx: AudioContext): void {
    // Tier 3: Single Master Bus -> Vitest-safe Master Limiter
    this.masterBus = ctx.createGain();
    const initialMaster = this.state.muted ? 0 : Math.max(0, Math.min(1, this.state.masterVolume));
    this.masterBus.gain.value = initialMaster;
    this.lastScheduledMasterGain = initialMaster;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -4;
      limiter.knee.value = 10;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      this.masterBus.connect(limiter);
      limiter.connect(ctx.destination);
      this.masterLimiter = limiter;
    } else {
      this.masterLimiter = null;
      this.masterBus.connect(ctx.destination);
    }

    this.dreadFilter = ctx.createBiquadFilter();
    this.dreadFilter.type = 'lowpass';
    this.dreadFilter.frequency.value = 20000;
    this.dreadFilter.Q.value = 0.707;
    this.dreadFilter.connect(this.masterBus);

    // Tier 2: Category Buses
    this.ambienceBus = ctx.createGain();
    this.ambienceBus.gain.value = AMBIENCE_BUS_NOMINAL;
    this.ambienceBus.connect(this.dreadFilter);

    this.footstepBus = ctx.createGain();
    this.footstepBus.gain.value = FOOTSTEP_BUS_NOMINAL;
    this.footstepBus.connect(this.masterBus);

    this.combatMusicBus = ctx.createGain();
    this.combatMusicBus.gain.value = COMBAT_MUSIC_BUS_NOMINAL;
    this.combatMusicBus.connect(this.dreadFilter);

    this.combatSfxBus = ctx.createGain();
    this.combatSfxBus.gain.value = COMBAT_SFX_BUS_NOMINAL;
    this.combatSfxBus.connect(this.dreadFilter);

    // Voiceover bypasses dread lowpass filter so narration stays clear while obeying masterBus/limiter
    this.voBus = ctx.createGain();
    this.voBus.gain.value = 0.85;
    this.voBus.connect(this.masterBus);

    // Heartbeat bypasses lowpass muffle so it remains chest-heavy while obeying masterBus
    this.heartbeatGain = ctx.createGain();
    this.heartbeatGain.gain.value = 1;
    this.heartbeatGain.connect(this.masterBus);
  }

  /**
   * Binds each of the 5 <audio> BGM tracks via createMediaElementSource() STRICTLY ONCE.
   * Guarded by WeakSet so zone switches never call createMediaElementSource() a second time.
   */
  private initSingleBindBgmElements(ctx: AudioContext): void {
    if (!this.combatMusicBus) return;
    for (const key of ALL_BGM_KEYS) {
      if (this.bgmEls.has(key)) continue;
      const el = this.createAudioElement(`./assets/audio/${key}.ogg`);
      if (!el) continue;

      el.loop = true;
      el.preload = 'auto';
      el.volume = 1;
      el.muted = this.state.muted;

      const gainNode = ctx.createGain();
      gainNode.gain.value = 0;
      gainNode.connect(this.combatMusicBus);

      if (!this.boundElements.has(el)) {
        const src = ctx.createMediaElementSource(el);
        src.connect(gainNode);
        this.boundElements.add(el);
        this.boundBgmCount++;
      }

      this.bgmEls.set(key, el);
      this.bgmGains.set(key, gainNode);
      this.bgmTargets.set(key, 0);
    }
  }

  /**
   * Idempotent single-instance starter for a looping .mp3 ambience track.
   * Always stops & disconnects any stray existing source/gain before creating a new node.
   */
  public tryStartAmbienceLoop(key: AmbLoopKey, forceRestart = false): void {
    if (!this.unlocked || this.destroyed || !this.ctx || !this.ambienceBus) return;
    if (this.ctx.state === 'suspended') return;
    const entry = this.ambLoops.get(key);
    if (!entry || !entry.buffer) return;
    if (entry.started && entry.source && !forceRestart) return;
    if (typeof this.ctx.createBufferSource !== 'function') return;

    // Single-instance guard: stop & disconnect any prior source before starting
    this.stopAmbienceLoop(key);

    entry.started = true;
    const src = this.ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.loop = true;
    if (src.playbackRate) {
      src.playbackRate.value = Number.isFinite(entry.currentRate) ? entry.currentRate : 1.0;
    }

    const initGain = Math.max(
      0,
      Math.min(1, entry.targetGain > 0 ? Math.max(entry.currentGain, entry.targetGain) : entry.currentGain)
    );
    const gain = this.ctx.createGain();
    gain.gain.value = initGain;
    entry.currentGain = initGain;
    entry.scheduledGain = initGain;
    src.connect(gain);
    gain.connect(this.ambienceBus);

    src.start();
    entry.source = src;
    entry.gain = gain;
  }

  private startAllReadyAmbienceLoops(): void {
    for (const key of ALL_AMB_LOOP_KEYS) {
      this.tryStartAmbienceLoop(key);
    }
  }

  private async decodeAudioSafe(url: string): Promise<AudioBuffer | null> {
    try {
      const raw = await this.fetchArrayBuffer(url);
      if (!raw || !this.ctx || this.destroyed) return null;
      return await this.ctx.decodeAudioData(raw);
    } catch {
      return null;
    }
  }

  private async preloadOverworldAudioBuffers(): Promise<void> {
    const sfxKeys: SfxKey[] = ['footstep_grass', 'footstep_dirt', 'footstep_wood', 'footstep_mud', 'ui_click'];
    const wolfKeys: WolfShotKey[] = ['amb_z1_night_wolf1', 'amb_z1_night_wolf2'];

    const sfxJobs = sfxKeys.map(async (k) => {
      const decoded = await this.decodeAudioSafe(`./assets/audio/${k}.ogg`);
      if (decoded && !this.destroyed) {
        this.sfxBuffers.set(k, decoded);
      }
    });

    const ambJobs = ALL_AMB_LOOP_KEYS.map(async (k) => {
      const decoded = await this.decodeAudioSafe(`./assets/audio/${k}.mp3`);
      if (!decoded || this.destroyed) return;
      const entry = this.ambLoops.get(k);
      if (entry) {
        entry.buffer = decoded;
        this.tryStartAmbienceLoop(k);
      }
    });

    const wolfJobs = wolfKeys.map(async (k) => {
      const decoded = await this.decodeAudioSafe(`./assets/audio/${k}.mp3`);
      if (decoded && !this.destroyed) {
        this.wolfBuffers.set(k, decoded);
      }
    });

    const essentialCombatKeys: CombatSfxFileKey[] = ['sfx_combat_start', 'sfx_monster_roar'];
    const essentialJobs = essentialCombatKeys.map(async (k) => {
      const decoded = await this.decodeAudioSafe(`./assets/audio/${k}.mp3`);
      if (decoded && !this.destroyed) {
        this.combatSfxBuffers.set(k, decoded);
        if (k === 'sfx_combat_start' && this.pendingCombatStartSfx) {
          this.pendingCombatStartSfx = false;
          this.playCombatSfx('combat_start');
        }
      }
    });

    await Promise.all([...essentialJobs, ...sfxJobs, ...ambJobs, ...wolfJobs]);
    if (this.firstInteractiveRendered) {
      this.scheduleDeferredCombatAudioPreload();
    }
  }

  private async preloadCombatAudioBuffers(): Promise<void> {
    if (this.loadingCombatBuffers || this.destroyed || !this.ctx) return;
    this.loadingCombatBuffers = true;

    const combatSfxJobs = DEFERRED_COMBAT_SFX_KEYS.map(async (k) => {
      if (this.combatSfxBuffers.has(k)) return;
      const decoded = await this.decodeAudioSafe(`./assets/audio/${k}.mp3`);
      if (decoded && !this.destroyed) {
        this.combatSfxBuffers.set(k, decoded);
      }
    });

    const battleAmbJob = this.battleAmbBuffer
      ? Promise.resolve()
      : this.decodeAudioSafe('./assets/audio/sfx_fighting_scene.mp3').then((decoded) => {
          if (decoded && !this.destroyed) {
            this.battleAmbBuffer = decoded;
            if (this.battleAmbActive) {
              this.tryStartBattleAmbience();
            }
          }
        });

    await Promise.all([...combatSfxJobs, battleAmbJob]);
  }

  private applyMasterVolume(_volume: number): void {
    this.syncMasterGain(true);
  }

  private applyMuteState(muted: boolean): void {
    this.syncMasterGain(true);
    const hidden = typeof document !== 'undefined' && document.hidden;
    for (const [k, a] of this.bgmEls) {
      a.muted = muted;
      if (muted || this.paused) a.pause();
      else if (this.unlocked && !hidden && k === this.activeBgmKey) a.play().catch(() => {});
    }
    if (!muted && !this.paused && this.unlocked) {
      this.ensureAudioContext();
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
    }
  }

  public setCombatAmbienceActive(active: boolean): void {
    this.battleAmbActive = active;
    if (!active) {
      this.stopBattleAmbience();
      return;
    }
    if (!this.loadingCombatBuffers) {
      void this.preloadCombatAudioBuffers();
    }
    this.tryStartBattleAmbience();
  }

  private tryStartBattleAmbience(): void {
    if (!this.battleAmbActive || !this.unlocked || this.paused || this.destroyed || !this.ctx || !this.battleAmbBuffer) {
      return;
    }
    if (typeof this.ctx.createBufferSource !== 'function') return;

    // Single-instance guard
    this.stopBattleAmbience();

    const src = this.ctx.createBufferSource();
    src.buffer = this.battleAmbBuffer;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.032;
    const dest = this.combatSfxBus ?? this.ctx.destination;
    if (typeof this.ctx.createBiquadFilter === 'function') {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;
      lp.Q.value = 0.7;
      src.connect(gain);
      gain.connect(lp);
      lp.connect(dest);
      this.battleAmbFilter = lp;
    } else {
      src.connect(gain);
      gain.connect(dest);
    }
    src.start();
    this.battleAmbSource = src;
    this.battleAmbGain = gain;
  }

  private stopBattleAmbience(): void {
    if (this.battleAmbSource) {
      try {
        this.battleAmbSource.stop();
        this.battleAmbSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.battleAmbSource = null;
    }
    if (this.battleAmbGain) {
      try {
        this.battleAmbGain.disconnect();
      } catch {
        // Ignore
      }
      this.battleAmbGain = null;
    }
    if (this.battleAmbFilter) {
      try {
        this.battleAmbFilter.disconnect();
      } catch {
        // Ignore
      }
      this.battleAmbFilter = null;
    }
  }

  public playBattleMusic(enabled = true): void {
    this.inBattleMode = enabled;
    if (enabled && !this.loadingCombatBuffers) {
      void this.preloadCombatAudioBuffers();
    }
    if (!enabled) {
      this.pendingCombatStartSfx = false;
      this.setCombatAmbienceActive(false);
    }
    if (enabled) {
      this.stopCharacterBark();
      this.homewardTensionActive = false;
      this.switchBgm('bgm_battle', true, 0.21);
    } else {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
    }
  }

  public syncBgmForPosition(_x: number, _z: number, _forcePlay = false): void {
    if (this.destroyed || !this.unlocked || this.inBattleMode || this.homewardTensionActive) return;
    // Pure-Ambience Overworld: zero BGM outside combat & Homeward March tension
    this.activeBgmKey = null;
    for (const k of ALL_BGM_KEYS) {
      this.bgmTargets.set(k, 0);
    }
    for (const a of this.bgmEls.values()) {
      if (!a.paused) a.pause();
    }
  }

  private switchBgm(target: BgmKey, forcePlay = false, gainOverride?: number): void {
    const desiredVol = target === 'bgm_battle' ? (gainOverride ?? 0.21) : 0;
    const prevTarget = this.bgmTargets.get(target) ?? 0;
    if (this.activeBgmKey === target && !forcePlay && Math.abs(prevTarget - desiredVol) < 0.002) return;
    this.activeBgmKey = target;

    for (const k of ALL_BGM_KEYS) {
      // Tier 1 gain depends solely on track role, never masterVolume
      const vol = k === 'bgm_battle' ? desiredVol : 0;
      const gTarget = k === target ? vol : 0;
      this.bgmTargets.set(k, gTarget);
      const gNode = this.bgmGains.get(k);
      if (gNode) {
        this.rampGainSafe(gNode.gain, gTarget, 0.25);
      }
    }

    if (this.state.muted) return;

    const el = this.bgmEls.get(target);
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (el && this.unlocked && !hidden && !this.paused) {
      el.muted = false;
      el.play().catch(() => {});
    }
  }

  public triggerDreadState(intensity: number): void {
    this.targetDread = Math.max(0, Math.min(1, intensity));
  }

  public playUiClick(): void {
    if (this.destroyed || !this.unlocked || this.state.muted || this.paused) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.playBuffer('ui_click', 0.24, 1.0, false, this.combatSfxBus);
  }

  public playCombatSfx(kind: CombatSfxKind): void {
    if (this.destroyed || !this.unlocked || this.state.muted || this.paused) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    if (!this.loadingCombatBuffers && kind !== 'combat_start' && kind !== 'monster_roar') {
      void this.preloadCombatAudioBuffers();
    }

    if (kind === 'vp_hold') {
      this.playBuffer('ui_click', 0.18, 1.24, false, this.combatSfxBus);
      return;
    }

    const spec = COMBAT_SFX_KEY_TO_FILE[kind];
    if (!spec) return;
    const buf = this.combatSfxBuffers.get(spec.file);
    if (!buf || typeof this.ctx.createBufferSource !== 'function') {
      if (kind === 'combat_start') this.pendingCombatStartSfx = true;
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      src.playbackRate.value = spec.jitter ? 0.94 + Math.random() * 0.12 : 1.0;
    }
    const gain = this.ctx.createGain();
    gain.gain.value = spec.gain;
    src.connect(gain);
    gain.connect(this.combatSfxBus ?? this.ctx.destination);
    src.start();
  }

  private playBuffer(
    key: SfxKey,
    volume: number,
    rate: number,
    softLowpass: boolean,
    bus: GainNode | null
  ): void {
    const buf = this.sfxBuffers.get(key);
    if (!buf || !this.ctx || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    if (typeof gain.gain.setValueAtTime === 'function' && typeof gain.gain.linearRampToValueAtTime === 'function') {
      const t0 = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, volume), t0 + 0.005);
    } else {
      gain.gain.value = volume;
    }

    const dest: AudioNode = bus ?? this.dreadFilter ?? this.ctx.destination;
    if (softLowpass) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;
      src.connect(lp);
      lp.connect(gain);
    } else {
      src.connect(gain);
    }
    gain.connect(dest);
    src.start();
  }

  private triggerHeartbeatPulse(): void {
    if (!this.ctx || !this.heartbeatGain || this.ctx.state !== 'running' || this.state.muted) return;
    if (typeof this.ctx.createOscillator !== 'function') return;

    const pulseAt = (delayS: number, peakGain: number) => {
      if (!this.ctx || !this.heartbeatGain) return;
      const t0 = this.ctx.currentTime + delayS;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(64, t0);
      osc.frequency.exponentialRampToValueAtTime(38, t0 + 0.14);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peakGain, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);

      osc.connect(g);
      g.connect(this.heartbeatGain);
      osc.start(t0);
      osc.stop(t0 + 0.18);
    };

    const strength = 0.08 + this.currentDread * 0.14;
    pulseAt(0, strength);
    pulseAt(0.19, strength * 0.65);
  }

  public triggerWolfHowl(panOverride?: number): boolean {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running' || this.state.muted) return false;
    const keys: WolfShotKey[] = [];
    if (this.wolfBuffers.has('amb_z1_night_wolf1')) keys.push('amb_z1_night_wolf1');
    if (this.wolfBuffers.has('amb_z1_night_wolf2')) keys.push('amb_z1_night_wolf2');
    if (keys.length === 0) return false;

    const pick = keys[Math.floor(Math.random() * keys.length)];
    const buf = this.wolfBuffers.get(pick);
    if (!buf) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = false;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.075 + Math.random() * 0.045;
    const dest: AudioNode = this.ambienceBus ?? this.dreadFilter ?? this.ctx.destination;

    src.connect(gain);
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = panOverride ?? -0.65 + Math.random() * 1.3;
      gain.connect(panner);
      panner.connect(dest);
    } else {
      gain.connect(dest);
    }

    src.start();
    return true;
  }

  private computeDynamicFireDist(): number {
    const px = this.state.partyX;
    const pz = this.state.partyZ;
    return Math.min(
      Math.hypot(px - BLACKSMITH_FORGE_POS.x, pz - BLACKSMITH_FORGE_POS.z),
      Math.hypot(px - WAYSTATION_1_POS.x, pz - WAYSTATION_1_POS.z),
      Math.hypot(px - WAYSTATION_2_POS.x, pz - WAYSTATION_2_POS.z)
    );
  }

  public update(dt: number, movedM: number, terrain: TerrainType, env: AudioEnvParams = {}): void {
    if (this.destroyed || this.paused) return;
    const clampedDt = Math.max(0, Math.min(0.1, dt));

    // Smoothly interpolate Dread State -> lowpass muffle, ambienceBus attenuation, heartbeat
    const rate = this.targetDread === 0 ? 8.0 : 4.0;
    const dreadStep = Math.min(1, clampedDt * rate);
    this.currentDread += (this.targetDread - this.currentDread) * dreadStep;
    if (this.currentDread < 0.005 && this.targetDread === 0) this.currentDread = 0;

    // Explicit guard: when dreadLevel === 0, lowpass stays wide open (>= 18000 Hz)
    const rawHz = this.currentDread <= 0.001 ? 20000 : 20000 * Math.pow(650 / 20000, this.currentDread);
    this.lastFilterHz = Number.isFinite(rawHz) ? Math.max(650, Math.min(20000, rawHz)) : 20000;
    const barkDuck = this.barkDuckingActive ? 0.75 : 1.0;
    const rawAmbScalar =
      this.cutsceneActive || this.titleScreenActive
        ? 0
        : AMBIENCE_BUS_NOMINAL * Math.max(0.06, 1 - this.currentDread * 0.92) * barkDuck;
    this.lastAmbienceBusScalar = Number.isFinite(rawAmbScalar)
      ? rawAmbScalar
      : this.cutsceneActive || this.titleScreenActive
        ? 0
        : AMBIENCE_BUS_NOMINAL * barkDuck;

    if (this.dreadFilter) {
      this.dreadFilter.frequency.value = this.lastFilterHz;
    }
    if (this.ambienceBus) {
      this.ambienceBus.gain.value = this.lastAmbienceBusScalar;
    }

    const hourRaw = env.timeHours ?? this.state.time.timeHours;
    const hour = ((hourRaw % 24) + 24) % 24;
    let nightBlend = 0;
    if (hour >= 20 || hour < 6) {
      nightBlend = 1;
    } else if (hour >= 18 && hour < 20) {
      nightBlend = (hour - 18) / 2;
    } else if (env.isNight) {
      nightBlend = 1;
    }

    const pz = this.state.partyZ;
    if (env.inAshenford === true || pz >= 978) {
      this.currentAudioZone = 'ashenford';
    } else if (env.zone !== undefined) {
      this.currentAudioZone = env.zone;
    } else {
      // 10m (+/-5m) hysteresis band across Ashenford <-> Z1 <-> Z2 <-> Z3 borders
      if (this.currentAudioZone === 'ashenford') {
        if (pz < 973) this.currentAudioZone = pz >= ZONE_1_MIN_Z ? 1 : pz >= ZONE_2_MIN_Z ? 2 : 3;
      } else if (this.currentAudioZone === 1) {
        if (pz >= 978) this.currentAudioZone = 'ashenford';
        else if (pz < ZONE_1_MIN_Z - 5) this.currentAudioZone = pz < ZONE_2_MIN_Z - 5 ? 3 : 2;
      } else if (this.currentAudioZone === 2) {
        if (pz >= ZONE_1_MIN_Z + 5) this.currentAudioZone = 1;
        else if (pz < ZONE_2_MIN_Z - 5) this.currentAudioZone = 3;
      } else {
        if (pz >= ZONE_2_MIN_Z + 5) this.currentAudioZone = pz >= ZONE_1_MIN_Z + 5 ? 1 : 2;
      }
    }

    const inTownOrGate = this.currentAudioZone === 'ashenford';
    const zone: 1 | 2 | 3 = this.currentAudioZone === 'ashenford' ? 1 : this.currentAudioZone;
    const fireDist = env.fireDist ?? this.computeDynamicFireDist();

    if (!this.state.carryingBlightCore || this.state.campaignCompleted) {
      this.homewardPreviewUntilGate = false;
      this.homewardReliefPlayed = false;
    }

    const distToGate = Math.hypot(this.state.partyX - GATE_POS.x, this.state.partyZ - GATE_POS.z);
    if (distToGate <= 22 || inTownOrGate) {
      this.homewardPreviewUntilGate = false;
    }

    const prevTension = this.homewardTensionActive;
    const shouldTension =
      !this.titleScreenActive &&
      !this.cutsceneActive &&
      !this.inBattleMode &&
      this.state.carryingBlightCore &&
      !this.state.campaignCompleted &&
      !inTownOrGate &&
      (distToGate > HOMEWARD_TENSION_CUTOFF_M || this.homewardPreviewUntilGate);
    this.homewardTensionActive = shouldTension;

    if (shouldTension) {
      // Duck wilderness ambience & route muffled tension bgm_battle through dreadFilter
      if (this.dreadFilter) {
        this.lastFilterHz = Math.min(this.lastFilterHz, 2400);
        this.dreadFilter.frequency.value = this.lastFilterHz;
      }
      if (this.unlocked && !this.state.muted) {
        this.switchBgm('bgm_battle', !prevTension, 0.14);
      }
    } else if (prevTension && !this.inBattleMode) {
      // Crossfade smoothly out of Homeward March tension into calm relief ambience
      this.activeBgmKey = null;
      for (const k of ALL_BGM_KEYS) {
        this.bgmTargets.set(k, 0);
        const gNode = this.bgmGains.get(k);
        if (gNode) this.rampGainSafe(gNode.gain, 0, 0.45);
      }
      if (this.state.carryingBlightCore && !this.state.campaignCompleted && !this.homewardReliefPlayed) {
        this.homewardReliefPlayed = true;
        this.playBuffer('ui_click', 0.16, 1.12, false, this.combatSfxBus);
      }
    }

    const craterDist = Math.hypot(this.state.partyX - BOSS_CRATER_POS.x, this.state.partyZ - BOSS_CRATER_POS.z);
    const craterProx = Math.max(0, Math.min(1, 1 - craterDist / 160));

    // Set Tier-1 target gains & playbackRates (per-track headroom normalized against crackle)
    const setTarget = (key: AmbLoopKey, gain: number, playbackRate = 1.0) => {
      const entry = this.ambLoops.get(key);
      if (!entry) return;
      entry.targetGain = gain;
      entry.targetRate = playbackRate;
    };

    if (this.inBattleMode || inTownOrGate || this.homewardTensionActive || this.titleScreenActive || this.cutsceneActive) {
      for (const k of WILDERNESS_LOOP_KEYS) setTarget(k, 0, 1.0);
      setTarget(
        'amb_ashenford',
        !this.inBattleMode && inTownOrGate && !this.titleScreenActive && !this.cutsceneActive ? 0.34 : 0,
        1.0
      );
    } else {
      setTarget('amb_ashenford', 0, 1.0);
      setTarget('amb_z1_day', zone === 1 ? 0.42 * (1 - nightBlend) : 0, 1.0);
      setTarget('amb_z1_night', zone === 1 ? 0.36 * nightBlend : 0, 1.0);
      setTarget('amb_z2_mire', zone === 2 ? 0.095 * (1 - 0.35 * nightBlend) : 0, 1.0 - 0.08 * nightBlend);
      setTarget('amb_z3_ash', zone === 3 ? 0.18 * (1 - 0.35 * nightBlend) : 0, 1.0 - 0.10 * nightBlend);

      const nightDreadTarget =
        zone === 1 ? 0.06 : zone === 2 ? 0.085 : 0.14 + 0.05 * craterProx;
      setTarget('amb_night_dread', nightBlend * nightDreadTarget, 1.0);
    }

    const linFire =
      !this.inBattleMode && !this.titleScreenActive && !this.cutsceneActive && fireDist < 13
        ? Math.max(0, 1 - fireDist / 13)
        : 0;
    const campFireFloor =
      !this.inBattleMode &&
      !this.titleScreenActive &&
      !this.cutsceneActive &&
      (this.campFireOverlayActive || (!inTownOrGate && env.campFireBoost))
        ? this.campFireOverlayActive
          ? 0.22
          : 0.18
        : 0;
    setTarget('amb_campfire', Math.max(linFire * linFire * 0.22, campFireFloor), 1.0);

    // Ramp-safe Tier-1 crossfades (cancelScheduledValues + setValueAtTime + linearRampToValueAtTime)
    const maxSwellStep = (this.inBattleMode ? 0.9 : 0.135) * clampedDt;
    for (const key of ALL_AMB_LOOP_KEYS) {
      const entry = this.ambLoops.get(key)!;
      if (key === 'amb_campfire') {
        entry.currentGain += (entry.targetGain - entry.currentGain) * Math.min(1, clampedDt * 5.5);
      } else {
        const diff = entry.targetGain - entry.currentGain;
        if (Math.abs(diff) <= maxSwellStep) {
          entry.currentGain = entry.targetGain;
        } else {
          entry.currentGain += Math.sign(diff) * maxSwellStep;
        }
      }
      if (Math.abs(entry.targetGain - entry.currentGain) < 0.001) {
        entry.currentGain = entry.targetGain;
      }
      entry.currentRate += (entry.targetRate - entry.currentRate) * Math.min(1, clampedDt * 2.5);

      if (entry.gain && Math.abs(entry.targetGain - entry.scheduledGain) > 0.004) {
        const rampSec =
          key === 'amb_campfire'
            ? 0.25
            : this.inBattleMode
              ? 0.25
              : inTownOrGate && key !== 'amb_ashenford'
                ? 0.4
                : 1.2;
        this.rampGainSafe(entry.gain.gain, entry.targetGain, rampSec);
        entry.scheduledGain = entry.targetGain;
      }
      if (entry.source && entry.source.playbackRate) {
        entry.source.playbackRate.value = entry.currentRate;
      }
    }

    this.syncAudioDebugAttrs();

    // Heartbeat pulse when Dread active OR random Z1 Night Wolf one-shots (22-45s)
    if (this.unlocked && !this.state.muted && !inTownOrGate) {
      if (this.currentDread > 0.12) {
        this.heartbeatTimerS -= clampedDt;
        if (this.heartbeatTimerS <= 0) {
          this.heartbeatTimerS = 0.85 - this.currentDread * 0.22;
          this.triggerHeartbeatPulse();
        }
      } else if (!this.inBattleMode && zone === 1 && (hour >= 20 || hour < 6 || Boolean(env.isNight))) {
        this.wolfTimerS -= clampedDt;
        if (this.wolfTimerS <= 0) {
          this.wolfTimerS = 22 + Math.random() * 23;
          this.triggerWolfHowl();
        }
      }
    }

    // Pause BGM element once faded out
    for (const [k, el] of this.bgmEls) {
      const targetVol = this.bgmTargets.get(k) ?? 0;
      if (targetVol === 0 && !el.paused) el.pause();
    }

    // Natural soft footsteps on footstepBus (+5% over Gate 3.3B) synced to ~0.42s stride cadence
    if (movedM > 0.005) {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
      this.strideTimerS -= clampedDt;
      if (this.strideTimerS <= 0) {
        this.strideTimerS = 0.42;
        if (this.unlocked && !this.state.muted) {
          const key: SfxKey =
            terrain === 'bridge' || terrain === 'village' || terrain === 'gate'
              ? 'footstep_wood'
              : terrain === 'road' || terrain === 'crater'
                ? 'footstep_dirt'
                : terrain === 'mud' || terrain === 'spore'
                  ? 'footstep_mud'
                  : 'footstep_grass';
          const rateJitter = 0.94 + Math.random() * 0.12;
          const vol = terrain === 'mud' || terrain === 'spore' ? 0.0074 : terrain === 'village' ? 0.0068 : 0.0076;
          this.playBuffer(key, vol, rateJitter, true, this.footstepBus);
        }
      }
    } else {
      this.strideTimerS = Math.min(this.strideTimerS, 0.12);
    }
  }

  public setCutsceneActive(active: boolean): void {
    this.cutsceneActive = active;
    if (active) {
      this.stopCharacterBark();
    }
    if (this.ambienceBus) {
      const barkDuck = this.barkDuckingActive ? 0.75 : 1.0;
      const base = Number.isFinite(AMBIENCE_BUS_NOMINAL) ? AMBIENCE_BUS_NOMINAL : 0.62;
      this.lastAmbienceBusScalar =
        active || this.titleScreenActive
          ? 0
          : Math.max(0.04, base * Math.max(0.06, 1 - this.currentDread * 0.92) * barkDuck);
      this.rampGainSafe(this.ambienceBus.gain, this.lastAmbienceBusScalar, active ? 0.18 : 0.28);
    }
    if (active) {
      for (const entry of this.ambLoops.values()) {
        entry.targetGain = 0;
      }
      this.homewardTensionActive = false;
      this.activeBgmKey = null;
      for (const k of ALL_BGM_KEYS) {
        this.bgmTargets.set(k, 0);
        const gNode = this.bgmGains.get(k);
        if (gNode) this.rampGainSafe(gNode.gain, 0, 0.25);
      }
      for (const a of this.bgmEls.values()) {
        if (!a.paused) a.pause();
      }
    }
  }

  public isCutsceneActive(): boolean {
    return this.cutsceneActive;
  }

  public stopStoryVoiceover(): void {
    this.activeVoToken++;
    const src = this.activeVoSource;
    const gain = this.activeVoGain;
    this.activeVoSource = null;
    this.activeVoGain = null;
    if (!src && !gain) return;

    if (
      src &&
      gain &&
      this.ctx?.state === 'running' &&
      typeof gain.gain?.linearRampToValueAtTime === 'function'
    ) {
      try {
        src.onended = null;
        this.rampGainSafe(gain.gain, 0.0001, 0.02);
        const dispose = () => {
          try {
            src.stop();
            src.disconnect();
          } catch {
            // Ignore already-stopped nodes
          }
          try {
            gain.disconnect();
          } catch {
            // Ignore
          }
        };
        if (typeof setTimeout !== 'undefined') {
          setTimeout(dispose, 28);
        } else {
          dispose();
        }
        return;
      } catch {
        // Fall through to synchronous cleanup
      }
    }

    if (src) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  public playStoryVoiceover(audioUrl: string, onEnded?: () => void, onUnavailable?: () => void): void {
    this.stopStoryVoiceover();
    const token = this.activeVoToken;
    if (this.destroyed || this.state.muted) {
      onUnavailable?.();
      return;
    }

    this.ensureAudioContext();
    if (!this.ctx || typeof this.ctx.createBufferSource !== 'function') {
      onUnavailable?.();
      return;
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      void this.ctx.resume().catch(() => {});
    }

    const startFromBuffer = (buf: AudioBuffer) => {
      if (this.destroyed || this.state.muted || token !== this.activeVoToken || !this.ctx) {
        return;
      }
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(g);
        g.connect(this.voBus ?? this.masterBus ?? this.ctx.destination);
        this.rampGainSafe(g.gain, 0.86, 0.02);
        src.onended = () => {
          if (token === this.activeVoToken) {
            this.activeVoSource = null;
            onEnded?.();
          }
        };
        this.activeVoSource = src;
        this.activeVoGain = g;
        src.start(0);
      } catch {
        if (token === this.activeVoToken) {
          this.activeVoSource = null;
          onUnavailable?.();
        }
      }
    };

    const cached = this.voBufferCache.get(audioUrl);
    if (cached) {
      startFromBuffer(cached);
      return;
    }

    void this.decodeAudioSafe(audioUrl).then((decoded) => {
      if (token !== this.activeVoToken || this.destroyed) return;
      if (!decoded || this.state.muted) {
        onUnavailable?.();
        return;
      }
      this.voBufferCache.set(audioUrl, decoded);
      startFromBuffer(decoded);
    });
  }

  public playStoryCue(cue: 'none' | 'rupture' | 'tremor' | 'second_core'): void {
    if (cue === 'none' || this.destroyed || this.state.muted || this.paused || !this.ctx) return;
    if (this.ctx.state === 'suspended' || typeof this.ctx.createOscillator !== 'function') return;
    try {
      const t0 = this.ctx.currentTime ?? 0;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(cue === 'second_core' ? 74 : 58, t0);
      osc.frequency.exponentialRampToValueAtTime(26, t0 + (cue === 'tremor' ? 1.35 : 1.55));

      const peak = cue === 'second_core' ? 0.22 : 0.16;
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.6);

      osc.connect(g);
      g.connect(this.dreadFilter ?? this.masterBus ?? this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 1.65);

      if (cue === 'second_core') {
        const roarBuf = this.combatSfxBuffers.get('sfx_monster_roar');
        if (roarBuf && typeof this.ctx.createBufferSource === 'function') {
          const rSrc = this.ctx.createBufferSource();
          rSrc.buffer = roarBuf;
          const rGain = this.ctx.createGain();
          rGain.gain.value = 0.16;
          rSrc.connect(rGain);
          rGain.connect(this.combatSfxBus ?? this.masterBus ?? this.ctx.destination);
          rSrc.start(t0 + 0.28);
        }
      }
    } catch {
      // Ignore Web Audio cue errors cleanly
    }
  }

  public isBarkDuckingActive(): boolean {
    return this.barkDuckingActive;
  }

  public stopCharacterBark(): void {
    this.activeBarkToken++;
    if (this.activeBarkSource) {
      try {
        this.activeBarkSource.onended = null;
        this.activeBarkSource.stop();
        this.activeBarkSource.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.activeBarkSource = null;
    }
    if (this.activeBarkGain) {
      try {
        this.activeBarkGain.disconnect();
      } catch {
        // Ignore
      }
      this.activeBarkGain = null;
    }
    if (this.barkDuckingActive) {
      this.barkDuckingActive = false;
      if (this.ambienceBus && !this.destroyed && !this.paused) {
        const base = Number.isFinite(AMBIENCE_BUS_NOMINAL) ? AMBIENCE_BUS_NOMINAL : 0.62;
        this.lastAmbienceBusScalar =
          this.cutsceneActive || this.titleScreenActive
            ? 0
            : Math.max(0.04, base * Math.max(0.06, 1 - this.currentDread * 0.92));
        this.rampGainSafe(this.ambienceBus.gain, this.lastAmbienceBusScalar, 0.30);
      }
    }
  }

  public playCharacterBark(
    audioUrl: string,
    onDurationMs?: (ms: number) => void,
    onEnded?: () => void
  ): void {
    this.stopCharacterBark();
    const token = this.activeBarkToken;
    if (
      this.destroyed ||
      this.paused ||
      this.titleScreenActive ||
      this.cutsceneActive ||
      this.inBattleMode ||
      this.state.muted
    ) {
      return;
    }

    this.ensureAudioContext();
    if (!this.ctx || typeof this.ctx.createBufferSource !== 'function') {
      return;
    }
    if (this.ctx.state === 'suspended') {
      // If browser hasn't unlocked Web Audio yet, stay silently in text-only bubble mode cleanly
      return;
    }

    const startFromBuffer = (buf: AudioBuffer) => {
      if (
        this.destroyed ||
        this.paused ||
        this.titleScreenActive ||
        this.cutsceneActive ||
        this.inBattleMode ||
        this.state.muted ||
        token !== this.activeBarkToken ||
        !this.ctx ||
        this.ctx.state !== 'running'
      ) {
        return;
      }
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(g);
        g.connect(this.voBus ?? this.masterBus ?? this.ctx.destination);
        this.rampGainSafe(g.gain, 0.74, 0.015);

        this.barkDuckingActive = true;
        if (this.ambienceBus) {
          const base = Number.isFinite(AMBIENCE_BUS_NOMINAL) ? AMBIENCE_BUS_NOMINAL : 0.62;
          this.lastAmbienceBusScalar =
            this.cutsceneActive || this.titleScreenActive
              ? 0
              : Math.max(0.04, base * Math.max(0.06, 1 - this.currentDread * 0.92) * 0.75);
          this.rampGainSafe(this.ambienceBus.gain, this.lastAmbienceBusScalar, 0.18);
        }

        src.onended = () => {
          if (token === this.activeBarkToken) {
            this.activeBarkSource = null;
            this.activeBarkGain = null;
            this.barkDuckingActive = false;
            if (this.ambienceBus && !this.destroyed && !this.paused) {
              const base = Number.isFinite(AMBIENCE_BUS_NOMINAL) ? AMBIENCE_BUS_NOMINAL : 0.62;
              this.lastAmbienceBusScalar =
                this.cutsceneActive || this.titleScreenActive
                  ? 0
                  : Math.max(0.04, base * Math.max(0.06, 1 - this.currentDread * 0.92));
              this.rampGainSafe(this.ambienceBus.gain, this.lastAmbienceBusScalar, 0.35);
            }
            onEnded?.();
          }
        };

        this.activeBarkSource = src;
        this.activeBarkGain = g;
        if (Number.isFinite(buf.duration) && buf.duration > 0) {
          onDurationMs?.(buf.duration * 1000);
        }
        src.start(0);
      } catch {
        if (token === this.activeBarkToken) {
          this.stopCharacterBark();
        }
      }
    };

    const cached = this.barkBufferCache.get(audioUrl);
    if (cached) {
      startFromBuffer(cached);
      return;
    }

    void this.decodeAudioSafe(audioUrl)
      .then((decoded) => {
        if (!decoded || token !== this.activeBarkToken || this.destroyed) return;
        this.barkBufferCache.set(audioUrl, decoded);
        startFromBuffer(decoded);
      })
      .catch(() => {});
  }

  public destroy(): void {
    this.destroyed = true;
    this.battleAmbActive = false;
    this.stopStoryVoiceover();
    this.stopCharacterBark();
    this.voBufferCache.clear();
    this.barkBufferCache.clear();
    this.stopBattleAmbience();
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];

    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture, { capture: true });
      window.removeEventListener('keydown', this.onGesture, { capture: true });
      window.removeEventListener('click', this.onGesture, { capture: true });
      window.removeEventListener('touchstart', this.onGesture, { capture: true });
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }

    for (const entry of this.ambLoops.values()) {
      try {
        entry.source?.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      entry.source = null;
      entry.gain = null;
      entry.started = false;
    }

    for (const el of this.bgmEls.values()) {
      try {
        el.pause();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.bgmEls.clear();

    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
  }
}
