import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './ui/styles.css';
import { EventBus } from './core/EventBus.ts';
import { clearStorage, hasSavedGame, loadFromStorage, saveToStorage } from './core/SaveManager.ts';
import { WorldProofState } from './core/WorldProofState.ts';
import { createDioramaGame } from './game.ts';
import { CampModal } from './ui/CampModal.ts';
import { BarkBubbleOverlay } from './ui/BarkBubbleOverlay.ts';
import { CombatHud } from './ui/CombatHud.ts';
import { EpilogueModal } from './ui/EpilogueModal.ts';
import { HudOverlay } from './ui/HudOverlay.ts';
import { InventoryDrawer } from './ui/InventoryDrawer.ts';
import { RecruitmentModal } from './ui/RecruitmentModal.ts';
import { StoryCutscenePlayer } from './ui/StoryCutscenePlayer.ts';
import { VillageModal } from './ui/VillageModal.ts';
import { WorldMapModal } from './ui/WorldMapModal.ts';
import { preloadAllUiAssets } from './ui/assetCache.ts';

const gameRoot = document.getElementById('game-root');
const hudRoot = document.getElementById('hud-root');

if (!gameRoot || !hudRoot) {
  throw new Error('Missing #game-root or #hud-root mount element');
}

const state = new WorldProofState();
const scene = createDioramaGame(gameRoot, state);
const audio = scene.getAudioManager();
preloadAllUiAssets(hudRoot);
new HudOverlay(hudRoot, state);
new InventoryDrawer(hudRoot, state);
new CampModal(hudRoot, state);
new VillageModal(hudRoot, state);
new WorldMapModal(hudRoot, state, scene);
new RecruitmentModal(hudRoot, state);
new EpilogueModal(hudRoot, state, audio);
new CombatHud(hudRoot, state);
new BarkBubbleOverlay(hudRoot);
const storyPlayer = new StoryCutscenePlayer(hudRoot, state, audio);

(window as unknown as Record<string, unknown>).__blightStory = {
  isCutsceneActive: () => storyPlayer.isCutsceneActive(),
};

const bootSplashEl = document.getElementById('boot-splash');
const bootLoadingWrapEl = document.getElementById('boot-loading-wrap');
const bootActionsEl = document.getElementById('boot-actions');
const btnTitleContinue = document.getElementById('btn-title-continue') as HTMLButtonElement | null;
const btnTitleNew = document.getElementById('btn-title-new') as HTMLButtonElement | null;
const btnTitlePrologue = document.getElementById('btn-title-prologue') as HTMLButtonElement | null;

let titleScreenVisible = Boolean(bootSplashEl);
if (titleScreenVisible) {
  state.setModalOpen(true, false);
}

const hideBootSplash = () => {
  titleScreenVisible = false;
  if (!bootSplashEl) return;
  bootSplashEl.classList.add('hidden');
  state.setModalOpen(false, false);
};

const saved = loadFromStorage();
if (saved) {
  scene.restoreFromSave(saved);
}

EventBus.on('loading:progress', (p) => {
  if (!p.done || !bootSplashEl) return;
  bootLoadingWrapEl?.classList.add('hidden');
  bootActionsEl?.classList.remove('hidden');

  const canContinue = hasSavedGame() && Boolean(saved);
  if (btnTitleContinue) {
    btnTitleContinue.classList.toggle('hidden', !canContinue);
  }
  if (btnTitleNew) {
    btnTitleNew.className = canContinue ? 'bb-btn boot-btn' : 'bb-btn-primary boot-btn';
  }
});

btnTitleContinue?.addEventListener('click', () => {
  scene.unlockAudioFromUserGesture();
  hideBootSplash();
  if (saved) {
    EventBus.emit('toast:show', {
      text: `Resumed Day ${saved.day} · ${(saved.timeOfDayMinutes / 60).toFixed(0).padStart(2, '0')}h Expedition`,
      tone: 'amber',
    });
  }
});

btnTitleNew?.addEventListener('click', () => {
  scene.unlockAudioFromUserGesture();
  hideBootSplash();
  clearStorage();
  scene.resetNewExpedition();
  storyPlayer.playPrologue(() => {
    EventBus.emit('toast:show', { text: 'Started fresh expedition at Ashenford Gate.', tone: 'amber' });
  });
});

btnTitlePrologue?.addEventListener('click', () => {
  scene.unlockAudioFromUserGesture();
  hideBootSplash();
  storyPlayer.playPrologue();
});

EventBus.on('story:play-prologue', () => {
  scene.unlockAudioFromUserGesture();
  if (titleScreenVisible) hideBootSplash();
  storyPlayer.playPrologue();
});

EventBus.on('story:play-epilogue', (report) => {
  scene.unlockAudioFromUserGesture();
  if (titleScreenVisible) hideBootSplash();
  storyPlayer.playEpilogueWithCredits(report, (r) => {
    EventBus.emit('epilogue:open', r);
  });
});

EventBus.on('save:request', (reason) => {
  const payload = state.buildSavePayload(scene.getFogEncoded());
  if (saveToStorage(payload)) {
    EventBus.emit('save:indicator', reason || 'Saved');
    if (reason === 'Manual Save') {
      EventBus.emit('toast:show', { text: 'Expedition saved to local storage.', tone: 'amber' });
    }
  }
});

EventBus.on('save:load', () => {
  const loaded = loadFromStorage();
  if (!loaded) {
    EventBus.emit('toast:show', { text: 'No saved expedition found.', tone: 'info' });
    return;
  }
  scene.restoreFromSave(loaded);
  EventBus.emit('toast:show', { text: `Loaded Day ${loaded.day} save.`, tone: 'amber' });
});

EventBus.on('save:new', () => {
  scene.unlockAudioFromUserGesture();
  if (titleScreenVisible) hideBootSplash();
  clearStorage();
  scene.resetNewExpedition();
  storyPlayer.playPrologue(() => {
    EventBus.emit('toast:show', { text: 'Started fresh expedition at Ashenford Gate.', tone: 'amber' });
  });
});

window.addEventListener('beforeunload', () => {
  if (!state.campaignFailed && (state.totalDistanceM > 0.5 || hasSavedGame())) {
    saveToStorage(state.buildSavePayload(scene.getFogEncoded()));
  }
});
