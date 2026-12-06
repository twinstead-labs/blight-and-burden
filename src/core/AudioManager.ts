import type Phaser from 'phaser';
import type { TerrainType, TransportTier } from '../data/terrain.ts';
import { EventBus } from './EventBus.ts';
import { PALISADE_Y } from './WorldMap.ts';
import type { WorldProofState } from './WorldProofState.ts';

export class AudioManager {
  private readonly scene: Phaser.Scene;
  private readonly state: WorldProofState;

  private unlocked = false;
  private activeBgmKey: 'bgm_village' | 'bgm_forest' | null = null;
  private bgmInstances: Partial<Record<'bgm_village' | 'bgm_forest', Phaser.Sound.BaseSound>> = {};
  private loadingBgmKeys = new Set<string>();
  private stepAccumPx = 0;
  private creakCooldownMs = 0;
  private unsubMute?: () => void;
  private destroyed = false;

  private readonly onGesture = (): void => {
    if (this.destroyed || this.unlocked) return;
    this.unlocked = true;
    this.resumeAudioContextSafe();
    this.syncBgmForPosition(this.state.partyY);
  };

  private readonly onVisibilityChange = (): void => {
    if (this.destroyed) return;
    const ctx = this.getWebAudioContext();
    if (!ctx) return;
    if (document.hidden) {
      if (ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    } else if (this.unlocked && !this.state.muted) {
      ctx.resume().catch(() => {});
    }
  };

  constructor(scene: Phaser.Scene, state: WorldProofState) {
    this.scene = scene;
    this.state = state;

    window.addEventListener('pointerdown', this.onGesture, { passive: true });
    window.addEventListener('keydown', this.onGesture, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.unsubMute = EventBus.on('audio:mute-changed', (muted) => {
      this.applyMuteState(muted);
    });
  }

  private getWebAudioContext(): AudioContext | null {
    const mgr = this.scene.sound as unknown as { context?: AudioContext };
    return mgr?.context ?? null;
  }

  private resumeAudioContextSafe(): void {
    const ctx = this.getWebAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private applyMuteState(muted: boolean): void {
    this.scene.sound.mute = muted;
    if (!muted && this.unlocked) {
      this.resumeAudioContextSafe();
      this.syncBgmForPosition(this.state.partyY);
    }
  }

  public syncBgmForPosition(partyY: number): void {
    if (this.destroyed || !this.unlocked || this.state.muted) return;
    const target: 'bgm_village' | 'bgm_forest' = partyY > PALISADE_Y ? 'bgm_village' : 'bgm_forest';
    if (this.activeBgmKey === target) return;

    this.activeBgmKey = target;
    const other: 'bgm_village' | 'bgm_forest' = target === 'bgm_village' ? 'bgm_forest' : 'bgm_village';

    const prevSound = this.bgmInstances[other];
    if (prevSound && prevSound.isPlaying) {
      this.scene.tweens.add({
        targets: prevSound,
        volume: 0,
        duration: 450,
        onComplete: () => {
          if (this.activeBgmKey !== other) prevSound.pause();
        },
      });
    }

    let nextSound = this.bgmInstances[target];
    if (!nextSound && !this.scene.cache.audio.exists(target)) {
      if (!this.loadingBgmKeys.has(target)) {
        this.loadingBgmKeys.add(target);
        this.scene.load.audio(target, `./assets/audio/${target}.ogg`);
        this.scene.load.once(`filecomplete-audio-${target}`, () => {
          this.loadingBgmKeys.delete(target);
          if (!this.destroyed && !this.state.muted && this.activeBgmKey === target) {
            this.playAndFadeInBgm(target);
          }
        });
        this.scene.load.start();
      }
      return;
    }

    this.playAndFadeInBgm(target);
  }

  private playAndFadeInBgm(target: 'bgm_village' | 'bgm_forest'): void {
    if (this.destroyed || this.state.muted) return;
    let nextSound = this.bgmInstances[target];
    if (!nextSound && this.scene.cache.audio.exists(target)) {
      nextSound = this.scene.sound.add(target, { loop: true, volume: 0 });
      this.bgmInstances[target] = nextSound;
    }

    if (nextSound) {
      if (!nextSound.isPlaying) {
        if (nextSound.isPaused) nextSound.resume();
        else nextSound.play({ loop: true, volume: 0 });
      }
      this.scene.tweens.add({
        targets: nextSound,
        volume: 0.28,
        duration: 500,
      });
    }
  }

  public playUiClick(): void {
    if (this.destroyed || !this.unlocked || this.state.muted || document.hidden) return;
    if (this.scene.cache.audio.exists('ui_click')) {
      this.scene.sound.play('ui_click', { volume: 0.35 });
    }
  }

  public recordTravel(distancePx: number, dtMs: number, terrain: TerrainType, transport: TransportTier): void {
    if (this.destroyed) return;
    this.creakCooldownMs = Math.max(0, this.creakCooldownMs - dtMs);
    if (distancePx <= 0.1) return;

    this.syncBgmForPosition(this.state.partyY);
    this.stepAccumPx += distancePx;

    if (this.stepAccumPx >= 34) {
      this.stepAccumPx -= 34;
      if (this.unlocked && !this.state.muted && !document.hidden) {
        const key =
          terrain === 'mud' || terrain === 'spore'
            ? 'footstep_mud'
            : terrain === 'bridge' || terrain === 'village'
              ? 'footstep_wood'
              : 'footstep_grass';
        if (this.scene.cache.audio.exists(key)) {
          this.scene.sound.play(key, {
            volume: 0.16,
            rate: 0.92 + Math.random() * 0.16,
          });
        }
        if (transport === 'cart' && this.creakCooldownMs <= 0 && this.scene.cache.audio.exists('cart_creak')) {
          this.scene.sound.play('cart_creak', { volume: 0.14 });
          this.creakCooldownMs = 3400;
        }
      }
    }
  }

  public destroy(): void {
    this.destroyed = true;
    window.removeEventListener('pointerdown', this.onGesture);
    window.removeEventListener('keydown', this.onGesture);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.unsubMute?.();
    for (const s of Object.values(this.bgmInstances)) {
      s?.stop();
      s?.destroy();
    }
    this.bgmInstances = {};
  }
}
