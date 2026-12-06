import type { TerrainType } from '../data/terrain.ts';
import { EventBus } from './EventBus.ts';
import type { WorldProofState } from './WorldProofState.ts';

type BgmKey = 'bgm_village' | 'bgm_explore_z1' | 'bgm_mire_z23' | 'bgm_battle';
type SfxKey = 'footstep_grass' | 'footstep_dirt' | 'footstep_wood' | 'footstep_mud' | 'ui_click';

export class AudioManager {
  private readonly state: WorldProofState;
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private loadingSfx = false;
  private unlocked = false;
  private destroyed = false;

  private activeBgmKey: BgmKey | null = null;
  private bgmEls = new Map<BgmKey, HTMLAudioElement>();
  private bgmTargets = new Map<BgmKey, number>();
  private stepAccumM = 0;
  private inBattleMode = false;
  private unsubs: Array<() => void> = [];

  private readonly onGesture = (): void => {
    if (this.destroyed || this.unlocked) return;
    this.unlocked = true;
    this.ensureAudioContext();
    this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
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

  constructor(state: WorldProofState) {
    this.state = state;
    window.addEventListener('pointerdown', this.onGesture, { passive: true });
    window.addEventListener('keydown', this.onGesture, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);

    this.unsubs.push(
      EventBus.on('audio:mute-changed', (muted) => this.applyMuteState(muted)),
      EventBus.on('toast:show', () => this.playUiClick())
    );
  }

  private ensureAudioContext(): void {
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loadingSfx && this.ctx) {
      this.loadingSfx = true;
      void this.preloadSfxBuffers();
    }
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
          // Safe fallback if offline decode fails
        }
      })
    );
  }

  private applyMuteState(muted: boolean): void {
    for (const [k, a] of this.bgmEls) {
      a.muted = muted;
      if (muted) a.pause();
      else if (this.unlocked && k === this.activeBgmKey) a.play().catch(() => {});
    }
    if (!muted && this.unlocked) {
      this.activeBgmKey = null;
      this.ensureAudioContext();
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
    }
  }

  public playBattleMusic(enabled = true): void {
    this.inBattleMode = enabled;
    if (enabled) this.switchBgm('bgm_battle');
    else this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
  }

  public syncBgmForPosition(x: number, z: number): void {
    if (this.destroyed || !this.unlocked || this.inBattleMode) return;
    let next: BgmKey;
    if (this.state.isInsideAshenford(x, z)) next = 'bgm_village';
    else if (z >= 120) next = 'bgm_explore_z1';
    else next = 'bgm_mire_z23';

    this.switchBgm(next);
  }

  private switchBgm(target: BgmKey): void {
    if (this.activeBgmKey === target) return;
    this.activeBgmKey = target;

    for (const [k] of this.bgmEls) {
      this.bgmTargets.set(k, k === target && !this.state.muted ? 0.24 : 0);
    }

    if (this.state.muted) return;

    let el = this.bgmEls.get(target);
    if (!el && typeof Audio !== 'undefined') {
      el = new Audio(`./assets/audio/${target}.ogg`);
      el.loop = true;
      el.volume = 0;
      el.muted = this.state.muted;
      this.bgmEls.set(target, el);
    }
    this.bgmTargets.set(target, 0.24);
    if (el && this.unlocked && !this.state.muted && !document.hidden) {
      el.play().catch(() => {});
    }
  }

  public playUiClick(): void {
    if (this.destroyed || !this.unlocked || this.state.muted || document.hidden) return;
    this.playBuffer('ui_click', 0.28, 1.0);
  }

  private playBuffer(key: SfxKey, volume: number, rate: number): void {
    const buf = this.sfxBuffers.get(key);
    if (!buf || !this.ctx || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
  }

  public update(dt: number, movedM: number, terrain: TerrainType): void {
    if (this.destroyed) return;

    // Smooth crossfade volumes every frame
    for (const [k, el] of this.bgmEls) {
      const targetVol = this.state.muted ? 0 : (this.bgmTargets.get(k) ?? 0);
      if (Math.abs(el.volume - targetVol) > 0.005) {
        el.volume = Math.max(0, Math.min(1, el.volume + (targetVol - el.volume) * Math.min(1, dt * 2.8)));
      } else {
        el.volume = targetVol;
        if (targetVol === 0 && !el.paused) el.pause();
      }
    }

    if (movedM > 0.001) {
      this.syncBgmForPosition(this.state.partyX, this.state.partyZ);
      this.stepAccumM += movedM;
      if (this.stepAccumM >= 1.35) {
        this.stepAccumM -= 1.35;
        if (this.unlocked && !this.state.muted && !document.hidden) {
          const sfxKey: SfxKey =
            terrain === 'mud' || terrain === 'spore'
              ? 'footstep_mud'
              : terrain === 'bridge' || terrain === 'village' || terrain === 'gate'
                ? 'footstep_wood'
                : terrain === 'road' || terrain === 'poi'
                  ? 'footstep_dirt'
                  : 'footstep_grass';
          this.playBuffer(sfxKey, 0.16, 0.92 + Math.random() * 0.16);
        }
      }
    }
  }

  public destroy(): void {
    this.destroyed = true;
    window.removeEventListener('pointerdown', this.onGesture);
    window.removeEventListener('keydown', this.onGesture);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    for (const el of this.bgmEls.values()) {
      el.pause();
      el.src = '';
    }
    this.bgmEls.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
