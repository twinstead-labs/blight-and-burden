import * as THREE from 'three';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';

export function prepareMatteMaterials(
  root: THREE.Object3D,
  fogUniforms: FogUniforms,
  options: { tintHex?: number; tintStrength?: number; keepMetallic?: boolean } = {}
): void {
  const { tintHex, tintStrength = 0.4, keepMetallic = false } = options;
  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedList = list.map((orig) => {
      const m = orig.clone();
      if (m instanceof THREE.MeshStandardMaterial) {
        m.roughness = Math.max(m.roughness ?? 0.85, 0.85);
        if (!keepMetallic) {
          m.metalness = Math.min(m.metalness ?? 0.1, 0.25);
        }
        if (tintColor) {
          m.color.lerp(tintColor, tintStrength);
        }
      }
      applyFogOfWar(m, fogUniforms);
      return m;
    });

    mesh.material = Array.isArray(mesh.material) ? clonedList : clonedList[0];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

export interface InstancedAssetOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  tintHex?: number;
  tintStrength?: number;
}

/**
 * Multi-mesh safe instancing helper: guarantees trees retain both trunks and foliage canopies,
 * and buildings retain walls + roofs when instanced.
 */
export function createInstancedAsset(
  gltfScene: THREE.Object3D,
  worldMatrices: readonly THREE.Matrix4[],
  fogUniforms: FogUniforms,
  options: InstancedAssetOptions = {}
): THREE.InstancedMesh[] {
  if (worldMatrices.length === 0) return [];

  const { castShadow = true, receiveShadow = true, tintHex, tintStrength = 0.35 } = options;
  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;

  gltfScene.updateMatrixWorld(true);
  const result: THREE.InstancedMesh[] = [];
  const combined = new THREE.Matrix4();

  gltfScene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !mesh.material) return;

    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const mat = srcMat.clone();
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.roughness = Math.max(mat.roughness ?? 0.85, 0.85);
      mat.metalness = Math.min(mat.metalness ?? 0.08, 0.22);
      if (tintColor) {
        mat.color.lerp(tintColor, tintStrength);
      }
    }
    applyFogOfWar(mat, fogUniforms);

    const inst = new THREE.InstancedMesh(mesh.geometry, mat, worldMatrices.length);
    for (let i = 0; i < worldMatrices.length; i++) {
      combined.multiplyMatrices(worldMatrices[i], mesh.matrixWorld);
      inst.setMatrixAt(i, combined);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    // Prevent premature culling across 160x220 world chunks
    inst.frustumCulled = false;
    result.push(inst);
  });

  return result;
}
