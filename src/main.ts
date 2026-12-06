import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './ui/styles.css';
import { WorldProofState } from './core/WorldProofState.ts';
import { createDioramaGame } from './game.ts';
import { HudOverlay } from './ui/HudOverlay.ts';

const gameRoot = document.getElementById('game-root');
const hudRoot = document.getElementById('hud-root');

if (!gameRoot || !hudRoot) {
  throw new Error('Missing #game-root or #hud-root mount element');
}

const state = new WorldProofState();
createDioramaGame(gameRoot, state);
new HudOverlay(hudRoot, state);
