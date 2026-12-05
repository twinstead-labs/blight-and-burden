import './ui/styles.css';
import { WorldProofState } from './core/WorldProofState.ts';
import { createPhaserGame } from './game.ts';
import { HudOverlay } from './ui/HudOverlay.ts';

const gameRoot = document.getElementById('game-root');
const hudRoot = document.getElementById('hud-root');

if (!gameRoot || !hudRoot) {
  throw new Error('Missing #game-root or #hud-root mount element');
}

const state = new WorldProofState();
createPhaserGame(gameRoot, state);
new HudOverlay(hudRoot, state);
