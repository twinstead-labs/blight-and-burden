import Phaser from 'phaser';
import type { WorldProofState } from './core/WorldProofState.ts';
import { BootScene } from './scenes/BootScene.ts';
import { WorldScene } from './scenes/WorldScene.ts';

export function createPhaserGame(parent: HTMLElement, state: WorldProofState): Phaser.Game {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent,
    width: parent.clientWidth || 1280,
    height: parent.clientHeight || 720,
    backgroundColor: '#0b0e12',
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    callbacks: {
      preBoot: (game) => {
        game.registry.set('proofState', state);
      },
    },
    scene: [BootScene, WorldScene],
  };

  return new Phaser.Game(config);
}
