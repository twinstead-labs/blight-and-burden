import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';

export function ensureFloat32Attr(geom: THREE.BufferGeometry, name: string): void {
  const attr = geom.getAttribute(name);
  if (!attr) return;
  if (!attr.normalized && attr instanceof THREE.BufferAttribute && attr.array instanceof Float32Array) {
    return;
  }
  const itemSize = attr.itemSize;
  const out = new Float32Array(attr.count * itemSize);
  for (let i = 0; i < attr.count; i++) {
    out[i * itemSize] = attr.getX(i);
    if (itemSize >= 2) out[i * itemSize + 1] = attr.getY(i);
    if (itemSize >= 3) out[i * itemSize + 2] = attr.getZ(i);
    if (itemSize >= 4) out[i * itemSize + 3] = attr.getW(i);
  }
  geom.setAttribute(name, new THREE.Float32BufferAttribute(out, itemSize));
}

function ensureUint16Attr(geom: THREE.BufferGeometry, name: string): void {
  const attr = geom.getAttribute(name);
  if (!attr) return;
  if (!attr.normalized && attr instanceof THREE.BufferAttribute && attr.array instanceof Uint16Array) {
    return;
  }
  const itemSize = attr.itemSize;
  const out = new Uint16Array(attr.count * itemSize);
  for (let i = 0; i < attr.count; i++) {
    out[i * itemSize] = Math.round(attr.getX(i));
    if (itemSize >= 2) out[i * itemSize + 1] = Math.round(attr.getY(i));
    if (itemSize >= 3) out[i * itemSize + 2] = Math.round(attr.getZ(i));
    if (itemSize >= 4) out[i * itemSize + 3] = Math.round(attr.getW(i));
  }
  geom.setAttribute(name, new THREE.Uint16BufferAttribute(out, itemSize));
}

export function prepareMatteMaterials(
  root: THREE.Object3D,
  fogUniforms: FogUniforms,
  options: {
    tintHex?: number;
    tintStrength?: number;
    keepMetallic?: boolean;
    castShadow?: boolean;
    receiveShadow?: boolean;
    skipMaterialNames?: readonly string[];
    envMapIntensity?: number;
  } = {}
): void {
  const {
    tintHex,
    tintStrength = 0.4,
    keepMetallic = false,
    castShadow = true,
    receiveShadow = true,
    skipMaterialNames = [],
    envMapIntensity = 0.33,
  } = options;
  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedList = list.map((orig) => {
      const m = orig.clone();
      const mName = (m.name || '').toLowerCase();
      const skipTint = skipMaterialNames.some((s) => mName.includes(s.toLowerCase()));
      if (m instanceof THREE.MeshStandardMaterial) {
        if (m.map && m.vertexColors) {
          m.vertexColors = false;
        }
        m.roughness = Math.max(m.roughness ?? 0.85, 0.85);
        m.envMapIntensity = envMapIntensity;
        if (!keepMetallic) {
          m.metalness = Math.min(m.metalness ?? 0.08, 0.22);
        }
        if (tintColor && !skipTint) {
          m.color.lerp(tintColor, tintStrength);
        }
      }
      applyFogOfWar(m, fogUniforms);
      return m;
    });

    mesh.material = Array.isArray(mesh.material) ? clonedList : clonedList[0];
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
  });
}

export type WeatheringPreset = 'mob_warzombie' | 'guard_castle';

const WARZOMBIE_GRIME = new THREE.Color(0x6b6058);
const GUARD_SLATE = new THREE.Color(0x52575e);

/**
 * Applies dark-fantasy albedo grime & matte roughness weathering strictly once per material
 * via `userData.weatheredApplied` so clones & repeated combat spawns never darken cumulatively.
 */
export function applyIdempotentWeathering(root: THREE.Object3D, preset: WeatheringPreset): number {
  let modifiedCount = 0;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((!mesh.isMesh && !(obj as THREE.SkinnedMesh).isSkinnedMesh) || !mesh.material) return;

    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let anyChanged = false;
    const nextList = list.map((orig) => {
      if (!orig) return orig;
      if (orig.userData?.weatheredApplied === true) {
        return orig;
      }
      const m = orig.clone() as THREE.MeshStandardMaterial;
      m.userData = { ...(m.userData ?? {}), weatheredApplied: true };
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as { color?: THREE.Color }).color) {
        if (preset === 'mob_warzombie') {
          m.color.multiplyScalar(0.82);
          m.color.lerp(WARZOMBIE_GRIME, 0.14);
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.78);
          if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.15);
        } else {
          m.color.multiplyScalar(0.84);
          m.color.lerp(GUARD_SLATE, 0.20);
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.72);
          if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.25);
        }
        m.needsUpdate = true;
      }
      anyChanged = true;
      modifiedCount++;
      return m;
    });

    if (anyChanged) {
      mesh.material = Array.isArray(mesh.material) ? nextList : nextList[0];
    }
  });

  return modifiedCount;
}

/**
 * Forces dark weathered wet-wood / peat-bark PBR calibration on template scenes
 * (`debris_*`, `fungus_*`) so bleached glTF bark textures or bright vertex colors never
 * render as bone-white spikes in Overworld or Combat.
 */
export function calibrateDarkWoodTemplate(root: THREE.Object3D, hex = 0x4a3d30, envMapIntensity = 0.22): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const calibrated = list.map((orig) => {
      if (!(orig instanceof THREE.MeshStandardMaterial)) return orig;
      const m = orig.clone();
      m.vertexColors = false;
      m.color.setHex(hex);
      m.roughness = 0.94;
      m.metalness = 0.0;
      m.envMapIntensity = envMapIntensity;
      m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
      m.needsUpdate = true;
      return m;
    });
    mesh.material = Array.isArray(mesh.material) ? calibrated : calibrated[0];
  });
}

function computeSkinnedMergeTransform(ref: THREE.SkinnedMesh, cand: THREE.SkinnedMesh): THREE.Matrix4 | null {
  if (!ref.skeleton || !cand.skeleton) return null;
  if (ref.skeleton.bones.length !== cand.skeleton.bones.length) return null;
  for (let i = 0; i < ref.skeleton.bones.length; i++) {
    if (ref.skeleton.bones[i] !== cand.skeleton.bones[i]) return null;
  }
  const len = ref.skeleton.boneInverses.length;
  if (len === 0 || len !== cand.skeleton.boneInverses.length) return null;

  const T = ref.skeleton.boneInverses[0].clone().invert().multiply(cand.skeleton.boneInverses[0]);
  const prod = new THREE.Matrix4();
  for (let k = 0; k < len; k++) {
    prod.multiplyMatrices(ref.skeleton.boneInverses[k], T);
    const pe = prod.elements;
    const ce = cand.skeleton.boneInverses[k].elements;
    for (let j = 0; j < 16; j++) {
      if (Math.abs(pe[j] - ce[j]) > 1e-2) return null;
    }
  }
  return ref.bindMatrix.clone().invert().multiply(T).multiply(cand.bindMatrix);
}

function collapseMultiMaterialUntexturedMesh(mesh: THREE.Mesh): boolean {
  if (!Array.isArray(mesh.material) || mesh.material.length < 2) return false;
  const mats = mesh.material;
  const allUntextured = mats.every((m) => m instanceof THREE.MeshStandardMaterial && !m.map);
  if (!allUntextured || mesh.geometry.groups.length === 0) return false;

  const srcGroups = mesh.geometry.groups.map((g) => ({ ...g }));
  const nonIndexed = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  ensureFloat32Attr(nonIndexed, 'position');
  ensureFloat32Attr(nonIndexed, 'normal');
  const posAttr = nonIndexed.getAttribute('position');
  if (!posAttr) return false;

  const colors = new Float32Array(posAttr.count * 3);
  colors.fill(1);
  for (const grp of srcGroups) {
    const mat = mats[grp.materialIndex ?? 0] as THREE.MeshStandardMaterial | undefined;
    const c = mat?.color ?? new THREE.Color(0xffffff);
    const end = Math.min(posAttr.count, grp.start + grp.count);
    for (let v = grp.start; v < end; v++) {
      colors[v * 3] = c.r;
      colors[v * 3 + 1] = c.g;
      colors[v * 3 + 2] = c.b;
    }
  }

  nonIndexed.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  nonIndexed.clearGroups();
  mesh.geometry = nonIndexed;
  mesh.material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.08,
  });
  return true;
}

interface SkinnedEntry {
  mesh: THREE.SkinnedMesh;
  bakeMatrix: THREE.Matrix4;
}

function mergeSkinnedGroup(
  parent: THREE.Object3D,
  entries: SkinnedEntry[],
  bakeVertexColors: boolean
): void {
  if (entries.length < 2) return;
  const first = entries[0].mesh;

  const baseAttrs = ['position', 'normal', 'skinIndex', 'skinWeight'];
  const useUv = !bakeVertexColors && entries.every((e) => Boolean(e.mesh.geometry.getAttribute('uv')));
  const keepAttrs = new Set<string>(useUv ? [...baseAttrs, 'uv'] : bakeVertexColors ? [...baseAttrs, 'color'] : baseAttrs);

  const geoms: THREE.BufferGeometry[] = [];
  for (const entry of entries) {
    const m = entry.mesh;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.clearGroups();
    ensureFloat32Attr(g, 'position');
    ensureFloat32Attr(g, 'normal');
    ensureFloat32Attr(g, 'uv');
    ensureFloat32Attr(g, 'skinWeight');
    ensureUint16Attr(g, 'skinIndex');
    g.applyMatrix4(entry.bakeMatrix);
    if (bakeVertexColors) {
      const pos = g.getAttribute('position');
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      const c = mat?.color ?? new THREE.Color(0xffffff);
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    for (const attrName of Object.keys(g.attributes)) {
      if (!keepAttrs.has(attrName)) g.deleteAttribute(attrName);
    }
    geoms.push(g);
  }

  const mergedGeom = mergeGeometries(geoms, false);
  if (!mergedGeom) return;

  let outMat: THREE.Material | THREE.Material[];
  if (bakeVertexColors) {
    outMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.08,
    });
  } else {
    const srcMat = Array.isArray(first.material) ? first.material[0] : first.material;
    const cloned = srcMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial && cloned.map && cloned.vertexColors) {
      cloned.vertexColors = false;
    }
    outMat = cloned;
  }

  const merged = new THREE.SkinnedMesh(mergedGeom, outMat);
  merged.name = first.name;
  merged.bind(first.skeleton, first.bindMatrix.clone());
  parent.add(merged);
  for (const entry of entries) {
    entry.mesh.removeFromParent();
  }
}

/**
 * Merges multi-part GLB SkinnedMeshes (KayKit 7-10 part humanoids -> 1 draw call via rigid skin-space transform G;
 * Quaternius multi-material untextured animals -> 1 draw call via vertex colors) prior to SkeletonUtils.clone().
 */
export function optimizeSkinnedTemplate(root: THREE.Object3D): void {
  const byParent = new Map<THREE.Object3D, THREE.SkinnedMesh[]>();
  root.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.parent) {
      collapseMultiMaterialUntexturedMesh(sm);
      let list = byParent.get(sm.parent);
      if (!list) {
        list = [];
        byParent.set(sm.parent, list);
      }
      list.push(sm);
    }
  });

  for (const [parent, list] of byParent) {
    if (list.length < 2) continue;

    // Partition into mutually skeleton-compatible clusters storing exact bind-space transforms
    const clusters: SkinnedEntry[][] = [];
    for (const sm of list) {
      let matched = false;
      for (const c of clusters) {
        const gMat = computeSkinnedMergeTransform(c[0].mesh, sm);
        if (gMat) {
          c.push({ mesh: sm, bakeMatrix: gMat });
          matched = true;
          break;
        }
      }
      if (!matched) {
        clusters.push([{ mesh: sm, bakeMatrix: new THREE.Matrix4() }]);
      }
    }

    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      // Group textured meshes by texture uuid; group all untextured StandardMaterials together
      const texturedByTex = new Map<string, SkinnedEntry[]>();
      const untextured: SkinnedEntry[] = [];
      for (const entry of cluster) {
        const mat = Array.isArray(entry.mesh.material) ? entry.mesh.material[0] : entry.mesh.material;
        const std = mat as THREE.MeshStandardMaterial | undefined;
        if (std?.map) {
          const key = std.map.uuid;
          const bucket = texturedByTex.get(key) ?? [];
          bucket.push(entry);
          texturedByTex.set(key, bucket);
        } else if (mat instanceof THREE.MeshStandardMaterial) {
          untextured.push(entry);
        }
      }

      for (const bucket of texturedByTex.values()) {
        mergeSkinnedGroup(parent, bucket, false);
      }
      if (untextured.length >= 2) {
        mergeSkinnedGroup(parent, untextured, true);
      }
    }
  }
}

export interface InstancedAssetOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  tintHex?: number;
  tintStrength?: number;
  frustumCulled?: boolean;
  instanceColors?: readonly number[];
  envMapIntensity?: number;
  windUniforms?: WindUniforms;
  windAmp?: number;
  windFreq?: number;
}

export interface WindUniforms {
  uWindTime: { value: number };
}

/**
 * Root-locked vertex-shader wind sway (0 CPU cost).
 * Must be applied BEFORE applyFogOfWar() so FoW samples displaced world coordinates cleanly.
 */
export function applyWindSway<T extends THREE.Material>(
  material: T,
  windUniforms: WindUniforms,
  amp = 0.075,
  freq = 1.45
): T {
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevCacheKey ? `${prevCacheKey()}_wind_v1` : 'wind_v1');

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    if (!shader.vertexShader.includes('uniform float uWindTime;')) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uWindTime;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float windRootMask = smoothstep(0.15, 1.5, position.y);
          #ifdef USE_INSTANCING
            vec2 windAnchor = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          #else
            vec2 windAnchor = vec2(modelMatrix[3][0], modelMatrix[3][2]);
          #endif
          float windPhase = windAnchor.x * 0.37 + windAnchor.y * 0.29;
          float windGust = sin(uWindTime * ${freq.toFixed(3)} + windPhase + position.y * 0.45);
          float windCross = cos(uWindTime * ${(freq * 0.73).toFixed(3)} + windPhase * 1.3);
          transformed.x += windGust * ${amp.toFixed(4)} * windRootMask;
          transformed.z += windCross * ${(amp * 0.65).toFixed(4)} * windRootMask;`
        );
    }
  };
  return material;
}

export function extractVertexColoredGeometry(
  gltfScene: THREE.Object3D,
  tintHex?: number,
  tintStrength = 0.35
): THREE.BufferGeometry | null {
  gltfScene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  gltfScene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && mesh.material) {
      meshes.push(mesh);
    }
  });
  if (meshes.length === 0) return null;

  const allUntexturedStd = meshes.every((mesh) => {
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return srcMat instanceof THREE.MeshStandardMaterial && !srcMat.map;
  });
  if (!allUntexturedStd) return null;

  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;
  const geoms: THREE.BufferGeometry[] = [];
  for (const mesh of meshes) {
    const srcMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.clearGroups();
    ensureFloat32Attr(g, 'position');
    ensureFloat32Attr(g, 'normal');
    g.applyMatrix4(mesh.matrixWorld);
    const c = srcMat.color.clone();
    if (tintColor) c.lerp(tintColor, tintStrength);
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'color') g.deleteAttribute(attrName);
    }
    geoms.push(g);
  }
  return mergeGeometries(geoms, false);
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

  const {
    castShadow = true,
    receiveShadow = true,
    tintHex,
    tintStrength = 0.35,
    frustumCulled = false,
    instanceColors,
    envMapIntensity = 0.32,
    windUniforms,
    windAmp = 0.075,
    windFreq = 1.45,
  } = options;
  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;

  gltfScene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  gltfScene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && mesh.material) {
      meshes.push(mesh);
    }
  });
  if (meshes.length === 0) return [];

  if (meshes.length >= 2) {
    const mergedGeom = extractVertexColoredGeometry(gltfScene, tintHex, tintStrength);
    if (mergedGeom) {
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.08,
        envMapIntensity,
      });
      if (windUniforms && windAmp > 0) {
        applyWindSway(baseMat, windUniforms, windAmp, windFreq);
      }
      const mat = applyFogOfWar(baseMat, fogUniforms);
      const inst = new THREE.InstancedMesh(mergedGeom, mat, worldMatrices.length);
      for (let i = 0; i < worldMatrices.length; i++) {
        inst.setMatrixAt(i, worldMatrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingBox();
      inst.computeBoundingSphere();
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      inst.frustumCulled = frustumCulled;
      return [inst];
    }
  }

  const result: THREE.InstancedMesh[] = [];
  const combined = new THREE.Matrix4();

  for (const mesh of meshes) {
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const mat = srcMat.clone();
    if (mat instanceof THREE.MeshStandardMaterial) {
      if (mat.map && mat.vertexColors) {
        mat.vertexColors = false;
      }
      mat.roughness = Math.max(mat.roughness ?? 0.88, 0.88);
      mat.metalness = Math.min(mat.metalness ?? 0.08, 0.22);
      mat.envMapIntensity = envMapIntensity;
      if (tintColor) {
        mat.color.lerp(tintColor, tintStrength);
      }
    }
    if (windUniforms && windAmp > 0) {
      applyWindSway(mat, windUniforms, windAmp, windFreq);
    }
    applyFogOfWar(mat, fogUniforms);

    const inst = new THREE.InstancedMesh(mesh.geometry, mat, worldMatrices.length);
    const colScratch = new THREE.Color(0xffffff);
    for (let i = 0; i < worldMatrices.length; i++) {
      combined.multiplyMatrices(worldMatrices[i], mesh.matrixWorld);
      inst.setMatrixAt(i, combined);
      if (instanceColors) {
        colScratch.setHex(instanceColors[i] ?? 0xffffff);
        inst.setColorAt(i, colScratch);
      }
    }
    if (instanceColors && inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    inst.frustumCulled = frustumCulled;
    result.push(inst);
  }

  return result;
}

/**
 * Merges static multi-mesh / multi-material props by material into 1-2 draw calls
 * while preserving textures, vertex colors, and FogOfWar shader hooks.
 */
export function mergeStaticByMaterial(
  root: THREE.Object3D,
  fogUniforms: FogUniforms,
  options: {
    tintHex?: number;
    tintStrength?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    frustumCulled?: boolean;
    envMapIntensity?: number;
  } = {}
): THREE.Group {
  const {
    tintHex,
    tintStrength = 0.25,
    castShadow = false,
    receiveShadow = true,
    frustumCulled = true,
    envMapIntensity = 0.32,
  } = options;
  const group = new THREE.Group();
  const tintColor = tintHex !== undefined ? new THREE.Color(tintHex) : null;
  root.updateMatrixWorld(true);

  const buckets = new Map<string, { mat: THREE.Material; geoms: THREE.BufferGeometry[] }>();

  const pushSlice = (rawGeo: THREE.BufferGeometry, start: number, count: number, worldMat: THREE.Matrix4, srcMat: THREE.Material) => {
    const nonIdx = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    const posAttr = nonIdx.getAttribute('position');
    if (!posAttr) return;

    const end = Math.min(posAttr.count, start + count);
    const sliceLen = end - start;
    if (sliceLen < 3) return;

    const sliceGeo = new THREE.BufferGeometry();
    const srcPos = nonIdx.getAttribute('position');
    const outPos = new Float32Array(sliceLen * 3);
    for (let i = 0; i < sliceLen; i++) {
      outPos[i * 3] = srcPos.getX(start + i);
      outPos[i * 3 + 1] = srcPos.getY(start + i);
      outPos[i * 3 + 2] = srcPos.getZ(start + i);
    }
    sliceGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));

    const srcNorm = nonIdx.getAttribute('normal');
    if (srcNorm) {
      const outNorm = new Float32Array(sliceLen * 3);
      for (let i = 0; i < sliceLen; i++) {
        outNorm[i * 3] = srcNorm.getX(start + i);
        outNorm[i * 3 + 1] = srcNorm.getY(start + i);
        outNorm[i * 3 + 2] = srcNorm.getZ(start + i);
      }
      sliceGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
    } else {
      sliceGeo.computeVertexNormals();
    }

    const std = srcMat instanceof THREE.MeshStandardMaterial ? srcMat : null;
    const hasMap = Boolean(std?.map);
    const isOpaqueUntextured = Boolean(std && !hasMap && !std.transparent && (std.alphaTest ?? 0) === 0);

    const srcUv = nonIdx.getAttribute('uv');
    sliceGeo.applyMatrix4(worldMat);

    if (hasMap) {
      const outUv = new Float32Array(sliceLen * 2);
      if (srcUv) {
        for (let i = 0; i < sliceLen; i++) {
          outUv[i * 2] = srcUv.getX(start + i);
          outUv[i * 2 + 1] = srcUv.getY(start + i);
        }
      } else {
        const wPos = sliceGeo.getAttribute('position');
        const wNorm = sliceGeo.getAttribute('normal');
        for (let i = 0; i < sliceLen; i++) {
          const nx = Math.abs(wNorm.getX(i));
          const ny = Math.abs(wNorm.getY(i));
          const x = wPos.getX(i);
          const y = wPos.getY(i);
          const z = wPos.getZ(i);
          if (nx > 0.5) {
            outUv[i * 2] = z * 0.25;
            outUv[i * 2 + 1] = y * 0.25;
          } else if (ny > 0.5) {
            outUv[i * 2] = x * 0.25;
            outUv[i * 2 + 1] = z * 0.25;
          } else {
            outUv[i * 2] = x * 0.25;
            outUv[i * 2 + 1] = y * 0.25;
          }
        }
      }
      sliceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    }

    if (isOpaqueUntextured && std) {
      const col = std.color.clone();
      if (tintColor) col.lerp(tintColor, tintStrength);
      const srcCol = nonIdx.getAttribute('color');
      const outCol = new Float32Array(sliceLen * 3);
      for (let i = 0; i < sliceLen; i++) {
        if (srcCol && std.vertexColors) {
          outCol[i * 3] = srcCol.getX(start + i) * col.r;
          outCol[i * 3 + 1] = srcCol.getY(start + i) * col.g;
          outCol[i * 3 + 2] = srcCol.getZ(start + i) * col.b;
        } else {
          outCol[i * 3] = col.r;
          outCol[i * 3 + 1] = col.g;
          outCol[i * 3 + 2] = col.b;
        }
      }
      sliceGeo.setAttribute('color', new THREE.Float32BufferAttribute(outCol, 3));
    }

    const texKey = hasMap && std?.map ? std.map.uuid : 'nomap';
    const sideSuffix = srcMat.side === THREE.DoubleSide ? '_2s' : '';
    const key = isOpaqueUntextured
      ? `nomap_vcol${sideSuffix}`
      : `${texKey}_${std ? std.color.getHexString() : 'ffffff'}_${std?.alphaTest ?? 0}_${std?.transparent ? 1 : 0}${sideSuffix}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      const mat = isOpaqueUntextured
        ? new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: 0.88,
            metalness: 0.1,
            envMapIntensity,
            side: srcMat.side,
          })
        : srcMat.clone();
      if (!isOpaqueUntextured && mat instanceof THREE.MeshStandardMaterial) {
        if (mat.map && mat.vertexColors) mat.vertexColors = false;
        mat.roughness = Math.max(mat.roughness ?? 0.85, 0.86);
        mat.metalness = Math.min(mat.metalness ?? 0.08, 0.2);
        mat.envMapIntensity = envMapIntensity;
        if (tintColor) mat.color.lerp(tintColor, tintStrength);
      }
      applyFogOfWar(mat, fogUniforms);
      bucket = { mat, geoms: [] };
      buckets.set(key, bucket);
    }
    bucket.geoms.push(sliceGeo);
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = mesh.geometry.groups;
    const totalVerts = mesh.geometry.index ? mesh.geometry.index.count : (mesh.geometry.getAttribute('position')?.count ?? 0);
    if (mats.length > 1 && groups.length > 0) {
      for (const grp of groups) {
        const mat = mats[grp.materialIndex ?? 0] ?? mats[0];
        pushSlice(mesh.geometry, grp.start, grp.count, mesh.matrixWorld, mat);
      }
    } else if (totalVerts >= 3) {
      pushSlice(mesh.geometry, 0, totalVerts, mesh.matrixWorld, mats[0]);
    }
  });

  for (const b of buckets.values()) {
    const merged = b.geoms.length === 1 ? b.geoms[0] : mergeGeometries(b.geoms, false);
    if (merged) {
      const m = new THREE.Mesh(merged, b.mat);
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      m.frustumCulled = frustumCulled;
      group.add(m);
    } else {
      for (const g of b.geoms) {
        const m = new THREE.Mesh(g, b.mat);
        m.castShadow = castShadow;
        m.receiveShadow = receiveShadow;
        m.frustumCulled = frustumCulled;
        group.add(m);
      }
    }
  }

  return group;
}
