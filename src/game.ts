import type { WorldProofState } from './core/WorldProofState.ts';
import { DioramaScene } from './scenes/DioramaScene.ts';

export function createDioramaGame(parent: HTMLElement, state: WorldProofState): DioramaScene {
  return new DioramaScene(parent, state);
}
