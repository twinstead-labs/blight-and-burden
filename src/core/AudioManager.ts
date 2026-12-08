import type { TerrainType } from '../data/terrain.ts';
import { EventBus } from './EventBus.ts';
import { ZONE_1_MIN_Z, ZONE_2_MIN_Z } from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export type BgmKey = 'bgm_village' | 'bgm_explore_z1' | 'bgm_mire_z2' | 'bgm_ash_z3' | 'bgm_battle';
export type SfxKey = 'footstep_grass' | 'footstep_dirt' | 'footstep_wood' | 'footstep_mud' | 'ui_click';

const ALL_BGM_KEYS: readonly BgmKey[] = [
  'bgm_village',
  'bgm_explore_z1',
  'bgm_mire_z2',
  'bgm_ash_z3',
  'bgm_battle',
];

export interface AudioEnvParams {
  isNight?: boolean;
  inAshenford?: boolean;
  riverDist?: number;
  fireDist?: number;
  zone?: 1 | 2 | 3;
}

export interface AudioManagerDeps {
  createContext?: () => AudioContext | null;
  createAudio?: (src: string) => HTMLAudioElement;
}

export class AudioManager {
  private readonly state: WorldProofState;
  private readonly deps: AudioManagerDeps;
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private loadingSfx = false;
  private unlocked = false;
  private destroyed = false;

  // Shared Master Dread Bus
  private masterGain: GainNode | null = null;
  private dreadFilter: BiquadFilterNode | null = null;
  private bgmBusGain: GainNode | null = null;
  private ambientBusGain: GainNode | null = null;
  private sfxBusGain: GainNode | null = null;
  private heartbeatGain: GainNode | null = null;

  // Single-Bind HTMLAudioElement Tracking
  private activeBgmKey: BgmKey | null = null;
  private bgmEls = new Map<BgmKey, HTMLAudioElement>();
  private bgmGains = new Map<BgmKey, GainNode>();
  private bgmTargets = new Map<BgmKey, number>();
  private readonly boundElements = new WeakSet<HTMLAudioElement>();
  private boundBgmCount = 0;

  // Procedural Ambient Nodes (0 KB Zone-Distinct Web Audio)
  private ambientStarted = false;
  private dayWindGain: GainNode | null = null;
  private nightWindGain: GainNode | null = null;
  private zone2MireGain: GainNode | null = null;
  private zone3RumbleGain: GainNode | null = null;
  private riverGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private ambientSources: Array<{ stop: () => void }> = [];

  // Cadence & Dread Modulation State
  private strideTimerS = 0.25;
  private inBattleMode = false;
  private targetDread = 0;
  private currentDread = 0;
  private lastFilterHz = 20000;
  private lastAmbientScalar = 1;
  private heartbeatTimerS = 0.2;
  private owlTimerS = 8.5;
  private dripTimerS = 3.2;
  private unsubs: Array<() => void> = [];

  private readonly onGesture = (): void => {
    this.unlockFromUserGesture();
  };

  private readonly onVisibility = (): void => {
    if (this.destroyed) return;
    if (document.hidden) {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
      for (const a of this.bgmEls.values()) a.pause();
    } else if (this.unlocked && !this.state.muted) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.activeBgmKey) {
        const el = this.bgmEls.get(this.activeBgmKey);
        el?.play().catch(() => {});
      }
    }
  };

  constructor(state: WorldProofState, deps: AudioManagerDeps = {}) {
    this.state = state;
    this.deps = deps;

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGesture, { passive: true });
      window.addEventListener('keydown', this.onGesture, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }

    this.unsubs.push(
      EventBus.on('audio:mute-changed', (muted) => this.applyMuteState(muted)),
      EventBus.on('toast:show', () => this.playUiClick())
    );
  }

  public unlockFromUserGesture(): void {
    if (this.destroyed) return;
    const firstUnlock = !this.unlocked;
    this.unlocked = true;
    this.ensureAudioContext();

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (!this.destroyed && !this.state.muted) {
            this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
          }
        })
        .catch(() => {});
    }

    if (firstUnlock || !this.activeBgmKey) {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
    } else if (!this.state.muted) {
      const activeEl = this.bgmEls.get(this.activeBgmKey);
      if (activeEl && activeEl.paused) {
        activeEl.play().catch(() => {});
      }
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
    return this.lastAmbientScalar;
  }

  public getContextState(): string {
    return this.ctx ? this.ctx.state : 'uninitialized';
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

  private ensureAudioContext(): void {
    if (!this.ctx) {
      this.ctx = this.createAudioContext();
      if (this.ctx) {
        this.initSharedDreadGraph(this.ctx);
        this.initSingleBindBgmElements(this.ctx);
        this.startProceduralAmbient(this.ctx);
      }
    }

    if (!this.loadingSfx && this.ctx && typeof fetch !== 'undefined') {
      this.loadingSfx = true;
      void this.preloadSfxBuffers();
    }
  }

  private initSharedDreadGraph(ctx: AudioContext): void {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.state.muted ? 0 : 1;
    this.masterGain.connect(ctx.destination);

    this.dreadFilter = ctx.createBiquadFilter();
    this.dreadFilter.type = 'lowpass';
    this.dreadFilter.frequency.value = 20000;
    this.dreadFilter.Q.value = 0.85;
    this.dreadFilter.connect(this.masterGain);

    this.bgmBusGain = ctx.createGain();
    this.bgmBusGain.gain.value = 1;
    this.bgmBusGain.connect(this.dreadFilter);

    this.ambientBusGain = ctx.createGain();
    this.ambientBusGain.gain.value = 1;
    this.ambientBusGain.connect(this.dreadFilter);

    this.sfxBusGain = ctx.createGain();
    this.sfxBusGain.gain.value = 1;
    this.sfxBusGain.connect(this.dreadFilter);

    // Heartbeat bypasses lowpass muffle so it remains chest-heavy
    this.heartbeatGain = ctx.createGain();
    this.heartbeatGain.gain.value = 1;
    this.heartbeatGain.connect(this.masterGain);
  }

  /**
   * Binds each of the 5 <audio> BGM tracks via createMediaElementSource() STRICTLY ONCE.
   * Guarded by WeakSet so zone switches never call createMediaElementSource() a second time.
   */
  private initSingleBindBgmElements(ctx: AudioContext): void {
    if (!this.bgmBusGain) return;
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
      gainNode.connect(this.bgmBusGain);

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

  private startProceduralAmbient(ctx: AudioContext): void {
    if (this.ambientStarted || !this.ambientBusGain) return;
    if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') return;
    this.ambientStarted = true;

    const sampleRate = ctx.sampleRate || 44100;
    const len = sampleRate * 3;
    const noiseBuf = ctx.createBuffer(1, len, sampleRate);
    const data = noiseBuf.getChannelData(0);

    // Smooth pink noise buffer (0 KB)
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.35;
    }

    const makeNoiseLayer = (
      type: BiquadFilterType,
      freq: number,
      q: number,
      initGain: number
    ): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = initGain;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambientBusGain!);
      src.start();
      this.ambientSources.push(src);
      return gain;
    };

    // 1. Z1 Leafy Wind (fades cleanly to 0 in Ashenford)
    this.dayWindGain = makeNoiseLayer('bandpass', 410, 0.75, 0.0);
    // 2. Z1 Night Breeze (subtle calm air, zero loud electronic whine)
    this.nightWindGain = makeNoiseLayer('bandpass', 240, 1.0, 0.0);
    // 3. Z2 Hollow Wet Mire Drone
    this.zone2MireGain = makeNoiseLayer('bandpass', 165, 1.8, 0.0);
    // 4. Z3 Subterranean Rumble (45-85 Hz) + Dry Ash Draft
    this.zone3RumbleGain = makeNoiseLayer('lowpass', 85, 0.9, 0.0);
    if (typeof ctx.createOscillator === 'function') {
      const ashSub = ctx.createOscillator();
      ashSub.type = 'sine';
      ashSub.frequency.value = 58;
      const ashSubGain = ctx.createGain();
      ashSubGain.gain.value = 0.22;
      ashSub.connect(ashSubGain);
      ashSubGain.connect(this.zone3RumbleGain);
      ashSub.start();
      this.ambientSources.push(ashSub);
    }
    const ashDraft = ctx.createBufferSource();
    ashDraft.buffer = noiseBuf;
    ashDraft.loop = true;
    const ashFilter = ctx.createBiquadFilter();
    ashFilter.type = 'bandpass';
    ashFilter.frequency.value = 520;
    ashFilter.Q.value = 0.9;
    const ashDraftGain = ctx.createGain();
    ashDraftGain.gain.value = 0.28;
    ashDraft.connect(ashFilter);
    ashFilter.connect(ashDraftGain);
    ashDraftGain.connect(this.zone3RumbleGain);
    ashDraft.start();
    this.ambientSources.push(ashDraft);

    // 5. River babble
    this.riverGain = makeNoiseLayer('bandpass', 950, 1.4, 0.0);
    // 6. Hearth / forge crackle
    this.fireGain = makeNoiseLayer('highpass', 1650, 0.8, 0.0);
  }

  private async preloadSfxBuffers(): Promise<void> {
    const keys: SfxKey[] = ['footstep_grass', 'footstep_dirt', 'footstep_wood', 'footstep_mud', 'ui_click'];
    await Promise.all(
      keys.map(async (k) => {
        try {
          const resp = await fetch(`./assets/audio/${k}.ogg`);
          if (!resp.ok || !this.ctx || this.destroyed) return;
          const buf = await resp.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(buf);
          if (!this.destroyed) this.sfxBuffers.set(k, decoded);
        } catch {
          // Safe fallback if decode unavailable
        }
      })
    );
  }

  private applyMuteState(muted: boolean): void {
    if (this.masterGain) {
      this.masterGain.gain.value = muted ? 0 : 1;
    }
    for (const [k, a] of this.bgmEls) {
      a.muted = muted;
      if (muted) a.pause();
      else if (this.unlocked && k === this.activeBgmKey) a.play().catch(() => {});
    }
    if (!muted && this.unlocked) {
      this.ensureAudioContext();
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
    }
  }

  public playBattleMusic(enabled = true): void {
    this.inBattleMode = enabled;
    if (enabled) this.switchBgm('bgm_battle', true);
    else this.syncBgmForPosition(this.state.partyX, this.state.partyZ, true);
  }

  public syncBgmForPosition(x: number, z: number, forcePlay = false): void {
    if (this.destroyed || !this.unlocked || this.inBattleMode) return;
    let next: BgmKey;
    if (this.state.isInsideAshenford(x, z)) next = 'bgm_village';
    else if (z >= ZONE_1_MIN_Z) next = 'bgm_explore_z1';
    else if (z >= ZONE_2_MIN_Z) next = 'bgm_mire_z2';
    else next = 'bgm_ash_z3';

    this.switchBgm(next, forcePlay);
  }

  private switchBgm(target: BgmKey, forcePlay = false): void {
    if (this.activeBgmKey === target && !forcePlay) return;
    this.activeBgmKey = target;

    for (const k of ALL_BGM_KEYS) {
      const vol = k === 'bgm_village' ? 0.28 : 0.42;
      this.bgmTargets.set(k, k === target && !this.state.muted ? vol : 0);
    }

    if (this.state.muted) return;

    const el = this.bgmEls.get(target);
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (el && this.unlocked && !hidden) {
      el.muted = false;
      el.play().catch(() => {});
    }
  }

  public triggerDreadState(intensity: number): void {
    this.targetDread = Math.max(0, Math.min(1, intensity));
  }

  public playUiClick(): void {
    if (this.destroyed || !this.unlocked || this.state.muted) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.playBuffer('ui_click', 0.24, 1.0, false);
  }

  private playBuffer(key: SfxKey, volume: number, rate: number, softLowpass: boolean): void {
    const buf = this.sfxBuffers.get(key);
    if (!buf || !this.ctx || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    const dest: AudioNode = this.sfxBusGain ?? this.ctx.destination;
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

  private triggerDistantOwl(): void {
    if (!this.ctx || !this.ambientBusGain || this.ctx.state !== 'running' || this.state.muted) return;
    if (typeof this.ctx.createOscillator !== 'function') return;

    const noteAt = (offsetS: number, freqHz: number, durS: number) => {
      if (!this.ctx || !this.ambientBusGain) return;
      const g = this.ctx.createGain();
      if (typeof g.gain?.setValueAtTime !== 'function' || typeof g.gain?.exponentialRampToValueAtTime !== 'function') return;
      const t0 = this.ctx.currentTime + offsetS;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, t0);
      osc.frequency.exponentialRampToValueAtTime(freqHz * 0.84, t0 + durS);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.018, t0 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + durS);
      osc.connect(g);
      g.connect(this.ambientBusGain);
      osc.start(t0);
      osc.stop(t0 + durS + 0.03);
    };

    noteAt(0, 385, 0.24);
    noteAt(0.32, 340, 0.44);
  }

  private triggerMireDrip(): void {
    if (!this.ctx || !this.ambientBusGain || this.ctx.state !== 'running' || this.state.muted) return;
    if (typeof this.ctx.createOscillator !== 'function') return;
    const g = this.ctx.createGain();
    if (typeof g.gain?.setValueAtTime !== 'function' || typeof g.gain?.exponentialRampToValueAtTime !== 'function') return;

    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseHz = 560 + Math.random() * 240;
    osc.frequency.setValueAtTime(baseHz, t0);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 1.55, t0 + 0.075);

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.016, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);

    osc.connect(g);
    g.connect(this.ambientBusGain);
    osc.start(t0);
    osc.stop(t0 + 0.11);
  }

  public update(dt: number, movedM: number, terrain: TerrainType, env: AudioEnvParams = {}): void {
    if (this.destroyed) return;
    const clampedDt = Math.max(0, Math.min(0.1, dt));

    // Smoothly interpolate Dread State -> lowpass muffle, ambient silence, heartbeat
    const rate = this.targetDread === 0 ? 8.0 : 4.0;
    const dreadStep = Math.min(1, clampedDt * rate);
    this.currentDread += (this.targetDread - this.currentDread) * dreadStep;
    if (this.currentDread < 0.005 && this.targetDread === 0) this.currentDread = 0;

    this.lastFilterHz = 20000 * Math.pow(650 / 20000, this.currentDread);
    this.lastAmbientScalar = Math.max(0.06, 1 - this.currentDread * 0.92);

    if (this.dreadFilter) {
      this.dreadFilter.frequency.value = this.lastFilterHz;
    }
    if (this.ambientBusGain) {
      this.ambientBusGain.gain.value = this.lastAmbientScalar;
    }

    // Update procedural zone-distinct ambient layers; mute wilderness ambience inside Ashenford (<=0.4s at z>=978)
    const isNight = Boolean(env.isNight);
    const inTownOrGate = Boolean(env.inAshenford) || this.state.partyZ >= 978;
    const zone: 1 | 2 | 3 =
      env.zone ?? (this.state.partyZ >= ZONE_1_MIN_Z ? 1 : this.state.partyZ >= ZONE_2_MIN_Z ? 2 : 3);
    const riverDist = env.riverDist ?? 99;
    const fireDist = env.fireDist ?? 99;
    const fadeRate = inTownOrGate ? 10.0 : 2.8;

    if (this.dayWindGain) {
      const targetDay = inTownOrGate ? 0 : zone === 1 ? (isNight ? 0.025 : 0.11) : 0.02;
      this.dayWindGain.gain.value += (targetDay - this.dayWindGain.gain.value) * Math.min(1, clampedDt * fadeRate);
    }
    if (this.nightWindGain) {
      const targetNight = inTownOrGate || !isNight || zone !== 1 ? 0 : 0.075;
      this.nightWindGain.gain.value += (targetNight - this.nightWindGain.gain.value) * Math.min(1, clampedDt * fadeRate);
    }
    if (this.zone2MireGain) {
      const targetMire = inTownOrGate || zone !== 2 ? 0 : 0.11;
      this.zone2MireGain.gain.value += (targetMire - this.zone2MireGain.gain.value) * Math.min(1, clampedDt * fadeRate);
    }
    if (this.zone3RumbleGain) {
      const targetAsh = inTownOrGate || zone !== 3 ? 0 : 0.13;
      this.zone3RumbleGain.gain.value += (targetAsh - this.zone3RumbleGain.gain.value) * Math.min(1, clampedDt * fadeRate);
    }
    if (this.riverGain) {
      const riverFactor = Math.max(0, 1 - riverDist / 28);
      const targetRiver = inTownOrGate ? 0 : riverFactor * 0.22;
      this.riverGain.gain.value += (targetRiver - this.riverGain.gain.value) * Math.min(1, clampedDt * 6.0);
    }
    if (this.fireGain) {
      const linFire = Math.max(0, 1 - fireDist / 11);
      const fireFactor = linFire * linFire;
      const crackleJitter = fireFactor > 0 ? 0.75 + Math.random() * 0.5 : 0;
      const targetFire = fireFactor * 0.12 * crackleJitter;
      this.fireGain.gain.value += (targetFire - this.fireGain.gain.value) * Math.min(1, clampedDt * 8.0);
    }

    if (this.unlocked && !this.state.muted && !inTownOrGate) {
      if (this.currentDread > 0.12) {
        this.heartbeatTimerS -= clampedDt;
        if (this.heartbeatTimerS <= 0) {
          this.heartbeatTimerS = 0.85 - this.currentDread * 0.22;
          this.triggerHeartbeatPulse();
        }
      } else if (zone === 1 && isNight) {
        this.owlTimerS -= clampedDt;
        if (this.owlTimerS <= 0) {
          this.owlTimerS = 9.0 + Math.random() * 11.0;
          this.triggerDistantOwl();
        }
      } else if (zone === 2) {
        this.dripTimerS -= clampedDt;
        if (this.dripTimerS <= 0) {
          this.dripTimerS = 2.6 + Math.random() * 4.2;
          this.triggerMireDrip();
        }
      }
    }

    // Smooth crossfade BGM GainNodes (never calling createMediaElementSource again)
    for (const [k, el] of this.bgmEls) {
      const gainNode = this.bgmGains.get(k);
      const targetVol = this.state.muted ? 0 : (this.bgmTargets.get(k) ?? 0);
      if (gainNode) {
        const cur = gainNode.gain.value;
        if (Math.abs(cur - targetVol) > 0.004) {
          gainNode.gain.value = Math.max(0, Math.min(1, cur + (targetVol - cur) * Math.min(1, clampedDt * 2.8)));
        } else {
          gainNode.gain.value = targetVol;
          if (targetVol === 0 && !el.paused) el.pause();
        }
      }
    }

    // Natural soft footsteps synced to ~0.42s stride cadence (0.025-0.035 range)
    if (movedM > 0.005) {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
      this.strideTimerS -= clampedDt;
      if (this.strideTimerS <= 0) {
        this.strideTimerS = 0.42;
        if (this.unlocked && !this.state.muted && (typeof document === 'undefined' || !document.hidden)) {
          const sfxKey: SfxKey =
            terrain === 'mud' || terrain === 'spore'
              ? 'footstep_mud'
              : terrain === 'bridge' || terrain === 'village' || terrain === 'gate'
                ? 'footstep_wood'
                : terrain === 'road' || terrain === 'poi'
                  ? 'footstep_dirt'
                  : 'footstep_grass';
          const pitch = 0.88 + Math.random() * 0.24;
          const vol = 0.025 + Math.random() * 0.01;
          this.playBuffer(sfxKey, vol, pitch, true);
        }
      }
    } else {
      this.strideTimerS = Math.min(this.strideTimerS, 0.12);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture);
      window.removeEventListener('keydown', this.onGesture);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    for (const s of this.ambientSources) {
      try {
        s.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    this.ambientSources = [];
    for (const el of this.bgmEls.values()) {
      el.pause();
      el.src = '';
    }
    this.bgmEls.clear();
    this.bgmGains.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
