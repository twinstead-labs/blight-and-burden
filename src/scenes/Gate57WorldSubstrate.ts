import * as THREE from 'three';
import { WORLD_DEPTH, WORLD_WIDTH } from '../core/WorldMap.ts';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { applyWindSway, prepareMatteMaterials, type WindUniforms } from './InstancedHelper.ts';

export const GATE57_MODEL_KEYS = [
  'rock_face_01',
  'rock_face_02',
  'tree_stump_01',
  'dead_tree_trunk',
] as const;

export type Gate57ModelKey = (typeof GATE57_MODEL_KEYS)[number];

export const GATE57_NATURE_KEYS = [
  'pine_01',
  'pine_02',
  'pine_03',
  'pine_04',
  'dead_tree_01',
  'dead_tree_02',
  'dead_tree_03',
  'dead_tree_04',
  'common_tree_01',
  'common_tree_02',
  'twisted_tree_01',
  'twisted_tree_02',
  'bush_common',
  'fern_01',
  'grass_tall',
  'grass_wispy',
  'rock_med_01',
  'rock_med_02',
  'pebble_01',
  'fungus_shelf',
] as const;

export type Gate57NatureKey = (typeof GATE57_NATURE_KEYS)[number];

export type CliffRockVariant = 'z1_mossy' | 'z2_volcanic';

const NO_SHADOW_NATURE_KEYS = new Set<Gate57NatureKey>([
  'bush_common',
  'fern_01',
  'grass_tall',
  'grass_wispy',
  'rock_med_01',
  'rock_med_02',
  'pebble_01',
  'fungus_shelf',
]);

export function createCliffRockMaterial(
  cliffDiff: THREE.Texture,
  cliffNor: THREE.Texture,
  _cliffRough: THREE.Texture,
  fogUniforms: FogUniforms,
  variant: CliffRockVariant
): THREE.MeshStandardMaterial {
  // cliff_rock_{diff,nor} are 2:1 aspect (1024x512). Compensate UVs (repeat.x = 0.5 * repeat.y) so strata never stretch.
  for (const t of [cliffDiff, cliffNor]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.0, 2.0);
    t.needsUpdate = true;
  }
  cliffDiff.colorSpace = THREE.SRGBColorSpace;
  cliffNor.colorSpace = THREE.NoColorSpace;

  const isVolcanic = variant === 'z2_volcanic';
  // Matte mineral calibration: omit roughnessMap on dry cliff walls so specular never looks wet/plastic
  const mat = new THREE.MeshStandardMaterial({
    map: cliffDiff,
    normalMap: cliffNor,
    normalScale: new THREE.Vector2(isVolcanic ? 0.62 : 0.55, isVolcanic ? 0.62 : 0.55),
    color: isVolcanic ? 0x524c50 : 0x868a7a,
    roughness: isVolcanic ? 0.90 : 0.93,
    metalness: 0.0,
    envMapIntensity: isVolcanic ? 0.14 : 0.16,
  });
  return applyFogOfWar(mat, fogUniforms);
}

export interface CanyonCliffModuleSpec {
  dx: number;
  dz: number;
  model: 'rock_face_01' | 'rock_face_02';
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  buryY?: number;
  tiltX?: number;
  tiltZ?: number;
}

export function placeCanyonCliffCluster(params: {
  targetGroup: THREE.Group;
  centerX: number;
  centerZ: number;
  rockFace01: THREE.Object3D;
  rockFace02: THREE.Object3D;
  talusModels: readonly THREE.Object3D[];
  cliffMat: THREE.Material;
  getHeight: (x: number, z: number) => number;
  modules: readonly CanyonCliffModuleSpec[];
  seedOffset?: number;
  overrideTalusMaterial?: boolean;
}): void {
  const {
    targetGroup,
    centerX,
    centerZ,
    rockFace01,
    rockFace02,
    talusModels,
    cliffMat,
    getHeight,
    modules,
    seedOffset = 0,
    overrideTalusMaterial = false,
  } = params;

  for (let i = 0; i < modules.length; i++) {
    const mod = modules[i];
    const src = mod.model === 'rock_face_01' ? rockFace01 : rockFace02;
    const cliff = src.clone();
    cliff.traverse((obj) => {
      const msh = obj as THREE.Mesh;
      if (!msh.isMesh) return;
      msh.material = cliffMat;
      msh.castShadow = true;
      msh.receiveShadow = true;
    });
    const wx = centerX + mod.dx;
    const wz = centerZ + mod.dz;
    const gy = getHeight(wx, wz);
    cliff.position.set(wx, gy - (mod.buryY ?? 1.1), wz);
    cliff.rotation.set(mod.tiltX ?? 0, mod.yaw, mod.tiltZ ?? 0);
    cliff.scale.set(mod.sx, mod.sy, mod.sz);
    targetGroup.add(cliff);

    // Seat 2 embedded talus / scree boulders firmly around cliff foot so rock walls grow out of valley floor
    if (talusModels.length > 0) {
      const sideSign = mod.dx >= 0 ? -1 : 1;
      for (let ti = 0; ti < 2; ti++) {
        const tm = talusModels[(i * 2 + ti + seedOffset) % talusModels.length].clone();
        const tx = wx + sideSign * (1.5 + ti * 1.1) + (ti === 0 ? 0.6 : -0.7);
        const tz = wz + (ti === 0 ? -1.4 : 1.5);
        const ty = getHeight(tx, tz) - 0.42;
        const tScale = 1.05 + ((i + ti) % 3) * 0.28;
        tm.position.set(tx, ty, tz);
        tm.rotation.set(0.08 * (ti === 0 ? 1 : -1), mod.yaw + ti * 1.7, 0.06);
        tm.scale.set(tScale * 1.18, tScale * 0.84, tScale * 1.08);
        tm.traverse((obj) => {
          const msh = obj as THREE.Mesh;
          if (!msh.isMesh) return;
          if (overrideTalusMaterial) msh.material = cliffMat;
          msh.castShadow = false;
          msh.receiveShadow = true;
        });
        targetGroup.add(tm);
      }
    }
  }
}

export interface SpatialEcoMeshEntry {
  mesh: THREE.InstancedMesh;
  fullCount: number;
  lowCount: number;
  lowVisible: boolean;
}

export class EcologicalInstanceCollector {
  private readonly buckets = new Map<Gate57NatureKey, THREE.Matrix4[]>();
  private readonly dummy = new THREE.Object3D();

  public add(
    key: Gate57NatureKey,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    sx = 1,
    sy = sx,
    sz = sx,
    tiltX = 0,
    tiltZ = 0
  ): void {
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(tiltX, yaw, tiltZ);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.updateMatrix();
    list.push(this.dummy.matrix.clone());
  }

  private prepareNatureParts(
    key: Gate57NatureKey,
    src: THREE.Object3D,
    fogUniforms: FogUniforms,
    windUniforms: WindUniforms | null,
    tintOverrideHex?: number
  ): Array<{
    geom: THREE.BufferGeometry;
    mat: THREE.Material | THREE.Material[];
    castShadow: boolean;
    receiveShadow: boolean;
  }> {
    const isGroundCover = NO_SHADOW_NATURE_KEYS.has(key);
    const isTinyCover =
      key.startsWith('grass_') || key === 'fern_01' || key === 'pebble_01' || key === 'fungus_shelf';
    const isCanopyFoliage =
      key.startsWith('pine_') ||
      key.startsWith('common_tree_') ||
      key.startsWith('twisted_tree_') ||
      key === 'bush_common' ||
      key === 'fern_01' ||
      key.startsWith('grass_');

    const parts: Array<{
      geom: THREE.BufferGeometry;
      mat: THREE.Material | THREE.Material[];
      castShadow: boolean;
      receiveShadow: boolean;
    }> = [];

    src.updateWorldMatrix(true, true);
    src.traverse((child) => {
      const srcMesh = child as THREE.Mesh;
      if (!srcMesh.isMesh || !srcMesh.geometry || !srcMesh.material) return;

      const geom = srcMesh.geometry.clone();
      geom.applyMatrix4(srcMesh.matrixWorld);
      const origMats = Array.isArray(srcMesh.material) ? srcMesh.material : [srcMesh.material];
      const clonedMats = origMats.map((om) => {
        const cloned = om.clone();
        const mName = (cloned.name || '').toLowerCase();
        if (cloned instanceof THREE.MeshStandardMaterial) {
          cloned.roughness = Math.max(cloned.roughness ?? 0.9, 0.9);
          cloned.metalness = 0.0;
          cloned.envMapIntensity = key === 'bush_common' ? 0.28 : isGroundCover ? 0.20 : 0.24;
          if (cloned.map) {
            cloned.transparent = false;
            cloned.depthWrite = true;
            if ((cloned.alphaTest ?? 0) > 0 || isCanopyFoliage) {
              cloned.alphaTest = Math.max(cloned.alphaTest ?? 0, 0.42);
            }
          }
          if (key.startsWith('common_tree_') && !mName.includes('bark') && !mName.includes('trunk')) {
            cloned.color.multiplyScalar(0.76);
            cloned.color.lerp(new THREE.Color(0x8e9870), 0.26);
          } else if (key === 'bush_common') {
            cloned.color.lerp(new THREE.Color(0x98a478), 0.36);
          }
          if (tintOverrideHex !== undefined) {
            cloned.color.lerp(new THREE.Color(tintOverrideHex), 0.38);
          }
        }
        applyFogOfWar(cloned, fogUniforms);
        if (windUniforms && (isCanopyFoliage || mName.includes('leaf') || mName.includes('fern'))) {
          applyWindSway(
            cloned,
            windUniforms,
            key.startsWith('grass_') || key === 'fern_01' ? 0.09 : 0.06,
            1.55
          );
        }
        return cloned;
      });
      parts.push({
        geom,
        mat: clonedMats.length === 1 ? clonedMats[0] : clonedMats,
        castShadow: !isGroundCover,
        receiveShadow: !isTinyCover,
      });
    });
    return parts;
  }

  public build(
    speciesMap: Partial<Record<Gate57NatureKey, THREE.Object3D>>,
    fogUniforms: FogUniforms,
    windUniforms: WindUniforms | null,
    gfxQuality: 'high' | 'low'
  ): {
    group: THREE.Group;
    meshes: THREE.InstancedMesh[];
    materials: THREE.Material[];
    geometries: THREE.BufferGeometry[];
  } {
    const group = new THREE.Group();
    const meshes: THREE.InstancedMesh[] = [];
    const materials: THREE.Material[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const keepRatio = gfxQuality === 'low' ? 0.36 : 1.0;

    for (const [key, rawMatrices] of this.buckets.entries()) {
      const src = speciesMap[key];
      if (!src || rawMatrices.length === 0) continue;

      const filtered =
        keepRatio >= 0.99
          ? rawMatrices
          : rawMatrices.filter((_, idx) => idx === 0 || (idx * 73) % 100 < Math.round(keepRatio * 100));
      if (filtered.length === 0) continue;

      const parts = this.prepareNatureParts(key, src, fogUniforms, windUniforms);
      for (const p of parts) {
        geometries.push(p.geom);
        if (Array.isArray(p.mat)) materials.push(...p.mat);
        else materials.push(p.mat);

        const inst = new THREE.InstancedMesh(p.geom, p.mat, filtered.length);
        for (let i = 0; i < filtered.length; i++) {
          inst.setMatrixAt(i, filtered[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingBox();
        inst.computeBoundingSphere();
        inst.castShadow = p.castShadow;
        inst.receiveShadow = p.receiveShadow;
        inst.frustumCulled = true;
        group.add(inst);
        meshes.push(inst);
      }
    }

    return { group, meshes, materials, geometries };
  }

  public buildSpatialCells(
    speciesMap: Partial<Record<Gate57NatureKey, THREE.Object3D>>,
    fogUniforms: FogUniforms,
    windUniforms: WindUniforms | null,
    opts: {
      cellSize?: number;
      secondaryKeys?: ReadonlySet<Gate57NatureKey>;
      lowKeepRatio?: number;
      tintOverrides?: Partial<Record<Gate57NatureKey, number>>;
    } = {}
  ): {
    group: THREE.Group;
    entries: SpatialEcoMeshEntry[];
  } {
    const cellSize = opts.cellSize ?? 48;
    const lowKeepRatio = opts.lowKeepRatio ?? 0.30;
    const group = new THREE.Group();
    const entries: SpatialEcoMeshEntry[] = [];

    for (const [key, rawMatrices] of this.buckets.entries()) {
      const src = speciesMap[key];
      if (!src || rawMatrices.length === 0) continue;

      const parts = this.prepareNatureParts(key, src, fogUniforms, windUniforms, opts.tintOverrides?.[key]);
      if (parts.length === 0) continue;

      const cells = new Map<string, THREE.Matrix4[]>();
      for (const mat4 of rawMatrices) {
        const cx = Math.floor(mat4.elements[12] / cellSize);
        const cz = Math.floor(mat4.elements[14] / cellSize);
        const cid = `${cx},${cz}`;
        let list = cells.get(cid);
        if (!list) {
          list = [];
          cells.set(cid, list);
        }
        list.push(mat4);
      }

      const lowVisible = !(opts.secondaryKeys?.has(key) ?? false);
      for (const cellMats of cells.values()) {
        if (cellMats.length === 0) continue;
        const lowCount = lowVisible ? Math.max(1, Math.round(cellMats.length * lowKeepRatio)) : 0;
        for (const p of parts) {
          const inst = new THREE.InstancedMesh(p.geom, p.mat, cellMats.length);
          for (let i = 0; i < cellMats.length; i++) {
            inst.setMatrixAt(i, cellMats[i]);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();
          inst.castShadow = p.castShadow;
          inst.receiveShadow = p.receiveShadow;
          inst.frustumCulled = true;
          group.add(inst);
          entries.push({ mesh: inst, fullCount: cellMats.length, lowCount, lowVisible });
        }
      }
    }

    return { group, entries };
  }
}

export function createOrganicStainTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      // Multi-harmonic irregular organic boundary (never a round disk!)
      const lobe =
        0.72 +
        0.16 * Math.sin(ang * 3 + 0.6) +
        0.11 * Math.cos(ang * 5 - 1.2) +
        0.07 * Math.sin(ang * 7 + 2.1);
      const d = r / Math.max(0.28, lobe);
      const mottle =
        0.78 +
        0.22 *
          Math.sin(x * 0.14 + Math.cos(y * 0.11) * 1.9) *
          Math.cos(y * 0.13 - Math.sin(x * 0.09) * 1.7);
      const falloff = Math.max(0, Math.min(1, 1 - Math.max(0, d - 0.18) / 0.82));
      const a = Math.round(Math.pow(falloff, 1.85) * mottle * 235);
      const shade = Math.round(18 + 26 * mottle);
      const idx = (y * size + x) * 4;
      img.data[idx] = shade + 6;
      img.data[idx + 1] = shade;
      img.data[idx + 2] = shade + 4;
      img.data[idx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createOrganicStainCluster(params: {
  stainTex: THREE.Texture;
  fogUniforms: FogUniforms;
  x: number;
  z: number;
  getHeight: (x: number, z: number) => number;
  baseRadius: number;
  colorHex: number;
  opacity: number;
  seed?: number;
}): THREE.Group {
  const { stainTex, fogUniforms, x, z, getHeight, baseRadius, colorHex, opacity, seed = 1 } = params;
  const group = new THREE.Group();
  const lobes: Array<[number, number, number, number, number]> = [
    [0, 0, 1.0, 0.82, 0.35 + seed * 0.7],
    [-baseRadius * 0.44, baseRadius * 0.28, 0.64, 0.48, 1.25 + seed * 0.4],
    [baseRadius * 0.48, -baseRadius * 0.22, 0.60, 0.44, -0.9 + seed * 0.5],
    [baseRadius * 0.12, baseRadius * 0.46, 0.52, 0.40, 2.05 + seed * 0.3],
  ];
  for (let i = 0; i < lobes.length; i++) {
    const [dx, dz, sx, sz, rot] = lobes[i];
    const px = x + dx;
    const pz = z + dz;
    const py = getHeight(px, pz) + 0.035;
    const mat = applyFogOfWar(
      new THREE.MeshBasicMaterial({
        map: stainTex,
        color: colorHex,
        transparent: true,
        opacity: opacity * (i === 0 ? 1.0 : 0.78),
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      fogUniforms
    );
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(baseRadius * 2.1 * sx, baseRadius * 2.1 * sz),
      mat
    );
    quad.rotation.order = 'YXZ';
    quad.rotation.y = rot;
    quad.rotation.x = -Math.PI / 2;
    quad.position.set(px, py, pz);
    group.add(quad);
  }
  return group;
}

export interface OrganicBlightSinkPool {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

export function createOrganicBlightSinkPool(params: {
  x: number;
  z: number;
  getHeight: (x: number, z: number) => number;
  fogUniforms: FogUniforms;
  fogDensity: number;
  seed?: number;
}): OrganicBlightSinkPool {
  const { x, z, getHeight, fogUniforms, fogDensity, seed = 0.7 } = params;
  const centerY = getHeight(x, z);
  const segs = 36;
  const halfSpan = 9.2;
  const geom = new THREE.PlaneGeometry(halfSpan * 2, halfSpan * 2, segs, segs);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const edgeFade = new Float32Array(posAttr.count);
  const depths = new Float32Array(posAttr.count);

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const ax = lx * 0.92 + lz * 0.24;
    const az = lz * 1.18 - lx * 0.18;
    const r = Math.hypot(ax, az);
    const ang = Math.atan2(az, ax);
    // Asymmetric multi-lobe recessed peat-bog contour (strictly non-circular!)
    const boundaryR =
      4.85 +
      1.65 * Math.sin(ang * 2 + seed * 1.7) +
      1.15 * Math.cos(ang * 3 - seed * 2.4) +
      0.72 * Math.sin(ang * 5 + seed * 3.1) +
      0.42 * Math.cos(ang * 7 - seed * 0.9);
    const normR = r / Math.max(2.2, boundaryR);
    const fade = Math.max(0, Math.min(1, 1 - Math.max(0, normR - 0.50) / 0.50));
    edgeFade[i] = fade;
    depths[i] = Math.max(0, (1 - Math.min(1, normR)) * 0.92);
    // Recessed shallow peat sink water hugging basin contour cleanly without bright floating edge
    const groundY = getHeight(x + lx, z + lz);
    const waterY = Math.max(centerY + 0.08, groundY + (fade > 0.12 ? 0.08 : -0.04));
    posAttr.setY(i, waterY);
    posAttr.setX(i, x + lx);
    posAttr.setZ(i, z + lz);
  }
  geom.setAttribute('aEdgeFade', new THREE.BufferAttribute(edgeFade, 1));
  geom.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uFogTex: fogUniforms.uFogTex,
      uPartyPos: fogUniforms.uPartyPos,
      uVisionRadius: fogUniforms.uVisionRadius,
      uFogColor: fogUniforms.uFogColor,
      uDayFactor: fogUniforms.uDayFactor,
      uTimeBrightness: { value: 1.0 },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: `
      attribute float aEdgeFade;
      attribute float aDepth;
      varying float vEdgeFade;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        vEdgeFade = aEdgeFade;
        vDepth = aDepth;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uFogTex;
      uniform vec2 uPartyPos;
      uniform float uVisionRadius;
      uniform vec3 uFogColor;
      uniform float uDayFactor;
      uniform float uTimeBrightness;
      uniform float uFogDensity;

      varying float vEdgeFade;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec2 wxz = vWorldPos.xz;
        float n = vnoise(wxz * 0.90 + vec2(uTime * 0.05, -uTime * 0.04)) * 0.65 +
                  vnoise(wxz * 2.05 - vec2(uTime * 0.04, uTime * 0.06)) * 0.35;
        float nx = vnoise((wxz + vec2(0.24, 0.0)) * 0.90 + vec2(uTime * 0.05, -uTime * 0.04));
        float nz = vnoise((wxz + vec2(0.0, 0.24)) * 0.90 + vec2(uTime * 0.05, -uTime * 0.04));
        float organicEdge = smoothstep(0.14, 0.78, vEdgeFade + (n - 0.5) * 0.34);
        if (organicEdge <= 0.02) discard;

        float tb = clamp(uTimeBrightness, 0.16, 1.0);
        float coreDepth = smoothstep(0.06, 0.62, vDepth);
        vec3 mudRimCol = vec3(0.036, 0.032, 0.020) * tb;
        vec3 peatPoolCol = vec3(0.012, 0.020, 0.018) * tb;
        vec3 blightSheen = vec3(0.062, 0.034, 0.072) * tb;
        vec3 waterCol = mix(mudRimCol, peatPoolCol, coreDepth);
        waterCol = mix(waterCol, blightSheen, coreDepth * smoothstep(0.46, 0.88, n) * 0.40);

        // World-space dielectric Fresnel strictly clamped <= 0.12 + dark swamp reflection tint (ZERO bright disk!)
        vec3 ripN = normalize(vec3((n - nx) * 0.72, 1.0, (n - nz) * 0.72));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(viewDir, ripN), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 swampReflTint = mix(vec3(0.032, 0.044, 0.040), vec3(0.068, 0.084, 0.074), clamp(uDayFactor, 0.0, 1.0)) * tb;
        float reflWeight = clamp(fresnel * 0.24, 0.0, 0.12);
        waterCol = mix(waterCol, swampReflTint, reflWeight);
        vec3 halfV = normalize(normalize(vec3(0.45, 0.72, 0.52)) + viewDir);
        float spec = pow(max(dot(ripN, halfV), 0.0), 48.0) * 0.09 * tb;
        waterCol += vec3(0.26, 0.28, 0.24) * spec;

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float dayT = clamp(uDayFactor, 0.0, 1.0);
        vec2 fowUv = clamp(vWorldPos.xz / worldSize, 0.0, 1.0);
        float fowExplored = texture2D(uFogTex, fowUv).r;
        float mistN = (sin(vWorldPos.x * 0.13 + sin(vWorldPos.z * 0.09) * 1.4) * cos(vWorldPos.z * 0.11 - cos(vWorldPos.x * 0.08) * 1.2)) * 0.085;
        float fDist = distance(vWorldPos.xz, uPartyPos) + mistN * 10.0;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.62, uVisionRadius * 1.48, fDist);
        vec3 slateMistColor = mix(vec3(0.056, 0.076, 0.104), uFogColor * mix(0.42, 0.62, dayT), 0.50);
        float fowLum = dot(waterCol, vec3(0.299, 0.587, 0.114));
        vec3 fowDesat = mix(waterCol, vec3(fowLum), 0.28);
        vec3 fowMemory = mix(fowDesat, slateMistColor, 0.38);
        vec3 fowRevealed = mix(fowMemory, waterCol, fowActive);
        float exploredMask = smoothstep(0.02, 0.94, clamp(fowExplored + mistN, 0.0, 1.0));
        float shroud = mix(0.96, clamp((1.0 - fowActive) * 0.36, 0.0, 0.44), exploredMask);
        vec3 finalCol = mix(fowRevealed, slateMistColor, shroud);

        gl_FragColor = vec4(finalCol, organicEdge * mix(0.76, 0.95, coreDepth));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.renderOrder = 4;
  return {
    mesh,
    material,
    dispose: () => {
      geom.dispose();
      material.dispose();
    },
  };
}

export function tintStaticRootClone(
  root: THREE.Object3D,
  fogUniforms: FogUniforms,
  tintHex = 0x31251b,
  tintStrength = 0.72
): THREE.Object3D {
  prepareMatteMaterials(root, fogUniforms, {
    tintHex,
    tintStrength,
    castShadow: false,
    receiveShadow: true,
    envMapIntensity: 0.22,
  });
  return root;
}
