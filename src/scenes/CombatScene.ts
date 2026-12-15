import * as THREE from 'three';
import { type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  COMBAT_COLS,
  COMBAT_ROWS,
  COMBAT_TILE_SIZE_M,
  describeCombatStatus,
  type CombatEngine,
  type CombatLogEvent,
  type CombatResult,
  type StatusInstance,
} from '../core/CombatEngine.ts';
import { EventBus } from '../core/EventBus.ts';
import {
  bindMixamoClips,
  createWorldGltfLoader,
  getCrewIdleClipOrder,
  resolveMixamoClip,
  type BoundMixamoRig,
} from '../core/WorldAssetLoader.ts';
import type { MonsterArchetype } from '../core/WorldMap.ts';
import { SPECIALIST_COMBAT_KITS } from '../data/combatData.ts';
import type { SpecialistId } from '../data/specialists.ts';
import { applyIdempotentWeathering } from './InstancedHelper.ts';
import { createCombatRiverWater, type CombatWaterObject } from './WaterShader.ts';

export interface PooledCombatRig {
  rigId: string;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  idleAction: THREE.AnimationAction | null;
  hasDeathClip: boolean;
  hasHitClip: boolean;
  emissiveMats: THREE.MeshStandardMaterial[];
  baseScale: THREE.Vector3;
  baseFootY: number;
  inUse: boolean;
}

export interface CombatRuntimeCache {
  rigPool: Map<string, PooledCombatRig[]>;
  floorGeo: THREE.PlaneGeometry;
  floorMats: Map<string, THREE.MeshStandardMaterial>;
  backdropMats: Map<string, THREE.Material>;
  prewarmed: boolean;
}

export interface CombatAssetPool {
  mixamoClips: THREE.AnimationClip[];
  characterScenes: Record<string, THREE.Object3D>;
  wolfGltf: GLTF;
  donkeyGltf: GLTF;
  cartPropScene: THREE.Object3D;
  obstacleScenes: {
    tree: THREE.Object3D;
    rock: THREE.Object3D;
    ruin: THREE.Object3D;
    stump?: THREE.Object3D;
  };
  backdropScenes?: {
    pine: THREE.Object3D;
    deadTree: THREE.Object3D;
    twistedTree: THREE.Object3D;
    rock2: THREE.Object3D;
    rock3: THREE.Object3D;
    bush: THREE.Object3D;
    wildflowers: THREE.Object3D;
    mushAmethyst: THREE.Object3D;
    mushBolete: THREE.Object3D;
    darkFungus?: THREE.Object3D;
    grassTuft?: THREE.Object3D;
    fernTuft?: THREE.Object3D;
    palisadeStakes: THREE.Object3D;
    ruin: THREE.Object3D;
  };
  groundTextures: {
    z1: THREE.Texture;
    z2: THREE.Texture;
    z3: THREE.Texture;
    road?: THREE.Texture;
    z1Nor?: THREE.Texture;
    roadNor?: THREE.Texture;
    cliffNor?: THREE.Texture;
  };
  envMap?: THREE.Texture;
  cache?: CombatRuntimeCache;
}

function createFloorMaterial(
  baseTex: THREE.Texture,
  floorNor?: THREE.Texture
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: baseTex,
    normalMap: floorNor ?? null,
    normalScale: new THREE.Vector2(0.34, 0.34),
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.03,
    envMapIntensity: 0.25,
  });
  mat.customProgramCacheKey = () => 'combat_floor_anti_zebra_v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vCombatWorldXZ;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vCombatWorldXZ = position.xz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vCombatWorldXZ;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
           vec2 rotUv = mat2(0.68, -0.73, 0.73, 0.68) * (vMapUv * 0.57) + vec2(0.37, 0.71);
           vec4 texel1 = texture2D( map, vMapUv );
           vec4 texel2 = texture2D( map, rotUv );
           vec4 sampledDiffuseColor = mix( texel1, texel2, 0.46 );
           float organicBreakup = 0.96 + 0.06 * sin(vCombatWorldXZ.x * 0.23 + vCombatWorldXZ.y * 0.19) * cos(vCombatWorldXZ.x * 0.14 - vCombatWorldXZ.y * 0.27);
           sampledDiffuseColor.rgb *= organicBreakup;
           diffuseColor *= sampledDiffuseColor;
         #endif`
      );
  };
  return mat;
}

function buildPooledRig(assets: CombatAssetPool, rigId: string, isBoss = false): PooledCombatRig {
  let root: THREE.Object3D;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  let idleAction: THREE.AnimationAction | null = null;
  let hasHitClip = false;

  if (rigId === 'cart') {
    root = assets.cartPropScene.clone();
    root.scale.setScalar(0.85);
  } else if (rigId === 'donkey') {
    root = SkeletonUtils.clone(assets.donkeyGltf.scene);
    root.scale.setScalar(0.42);
    mixer = new THREE.AnimationMixer(root);
    const clip = assets.donkeyGltf.animations.find((c) => /idle/i.test(c.name)) ?? assets.donkeyGltf.animations[0];
    if (clip) {
      idleAction = mixer.clipAction(clip);
      actions.set('idle', idleAction);
      idleAction.play();
    }
  } else if (rigId === 'wolf') {
    root = SkeletonUtils.clone(assets.wolfGltf.scene);
    root.scale.setScalar(0.45);
    mixer = new THREE.AnimationMixer(root);
    const idleClip = assets.wolfGltf.animations.find((c) => /idle/i.test(c.name)) ?? assets.wolfGltf.animations[0];
    const walkClip = assets.wolfGltf.animations.find((c) => /run|walk|gallop/i.test(c.name));
    const atkClip = assets.wolfGltf.animations.find((c) => /attack|bite/i.test(c.name));
    const hitClip = assets.wolfGltf.animations.find((c) => /hit|hurt/i.test(c.name));
    const deathClip = assets.wolfGltf.animations.find((c) => /death|die/i.test(c.name));
    if (idleClip) {
      idleAction = mixer.clipAction(idleClip);
      actions.set('idle', idleAction);
      idleAction.play();
    }
    if (walkClip) actions.set('walk', mixer.clipAction(walkClip));
    if (atkClip) actions.set('attack', mixer.clipAction(atkClip));
    if (hitClip) {
      actions.set('hit_react_small_form_front', mixer.clipAction(hitClip));
      hasHitClip = true;
    }
    if (deathClip) actions.set('death', mixer.clipAction(deathClip));
  } else {
    const tmpl = assets.characterScenes[rigId] ?? assets.characterScenes['mob_romero'];
    root = SkeletonUtils.clone(tmpl);
    root.scale.setScalar(rigId === 'boss_mutant' ? 1.22 : isBoss ? 1.25 : 1.0);
    const bound: BoundMixamoRig = bindMixamoClips(root, assets.mixamoClips);
    mixer = bound.mixer;
    for (const [k, a] of bound.actions) actions.set(k, a);
    const hitClip = resolveMixamoClip(assets.mixamoClips, 'hit_react');
    hasHitClip = Boolean(hitClip && (bound.matchedTrackRatio[hitClip.name] ?? 0) >= 0.3);
    const isEnemyRig = rigId.startsWith('mob_') || rigId.startsWith('boss_');
    const idleOrder = isEnemyRig ? ['idle', 'idle_ready'] : getCrewIdleClipOrder(rigId);
    let idleClip = null;
    for (const nm of idleOrder) {
      idleClip = resolveMixamoClip(assets.mixamoClips, nm);
      if (idleClip) break;
    }
    if (!idleClip) idleClip = resolveMixamoClip(assets.mixamoClips, 'idle');
    if (idleClip) {
      idleAction = bound.actions.get(idleClip.name) ?? null;
      if (idleAction) {
        idleAction.setLoop(THREE.LoopRepeat, Infinity);
        idleAction.play();
        bound.mixer.update(0.05);
      }
    }
  }

  const emissiveMats: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => {
          if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const c = mat.clone() as THREE.MeshStandardMaterial;
            c.envMapIntensity = 1.65;
            emissiveMats.push(c);
            return c;
          }
          return mat;
        });
      } else if (m.material && (m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const c = m.material.clone() as THREE.MeshStandardMaterial;
        c.envMapIntensity = 1.65;
        emissiveMats.push(c);
        m.material = c;
      }
    }
  });
  if (rigId === 'mob_warzombie') {
    applyIdempotentWeathering(root, 'mob_warzombie');
  }

  let baseFootY = 0;
  if (rigId === 'boss_mutant') {
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const curH = box.max.y - box.min.y;
    if (Number.isFinite(curH) && curH > 0.25 && curH < 20) {
      root.scale.setScalar(root.scale.y * (3.35 / curH));
    }
    root.updateMatrixWorld(true);
    const snapBox = new THREE.Box3().setFromObject(root);
    if (Number.isFinite(snapBox.min.y) && Math.abs(snapBox.min.y) < 2.2) {
      baseFootY = -snapBox.min.y;
    }
  }

  const hasDeathClip = Boolean(actions.get('mob_death') || actions.get('death') || actions.get('death_dying'));
  return {
    rigId,
    root,
    mixer,
    actions,
    idleAction,
    hasDeathClip,
    hasHitClip,
    emissiveMats,
    baseScale: root.scale.clone(),
    baseFootY,
    inUse: false,
  };
}

function ensureCombatRuntimeCache(assets: CombatAssetPool): CombatRuntimeCache {
  if (!assets.cache) {
    const floorGeo = new THREE.PlaneGeometry(124, 124, 48, 48);
    floorGeo.rotateX(-Math.PI / 2);
    assets.cache = {
      rigPool: new Map(),
      floorGeo,
      floorMats: new Map(),
      backdropMats: new Map(),
      prewarmed: false,
    };
  }
  return assets.cache;
}

export function prewarmCombatCache(renderer: THREE.WebGLRenderer, assets: CombatAssetPool): void {
  const cache = ensureCombatRuntimeCache(assets);
  if (cache.prewarmed) return;
  cache.prewarmed = true;

  const warmScene = new THREE.Scene();
  if (assets.envMap) {
    warmScene.environment = assets.envMap;
    warmScene.environmentIntensity = 0.65;
  }
  const hemi = new THREE.HemisphereLight(0xd8e6f6, 0x504a3d, 1.24);
  const sun = new THREE.DirectionalLight(0xffedd0, 2.04);
  const rim = new THREE.DirectionalLight(0x9bc4f2, 0.78);
  warmScene.add(hemi, sun, rim);

  const floorConfigs: Array<[string, THREE.Texture, THREE.Texture | undefined]> = [
    ['z1', assets.groundTextures.z1, assets.groundTextures.z1Nor],
    ['z2', assets.groundTextures.z2, assets.groundTextures.z1Nor],
    ['z3', assets.groundTextures.z3, assets.groundTextures.cliffNor],
    ['road', assets.groundTextures.road ?? assets.groundTextures.z1, assets.groundTextures.roadNor ?? assets.groundTextures.z1Nor],
  ];
  for (const [k, tex, nor] of floorConfigs) {
    if (!cache.floorMats.has(k)) {
      cache.floorMats.set(k, createFloorMaterial(tex, nor));
    }
  }
  const warmFloor = new THREE.Mesh(cache.floorGeo, cache.floorMats.get('z1')!);
  warmScene.add(warmFloor);

  const warmRigs: Array<[string, number]> = [
    ['torin_paladin', 1],
    ['rowan_erika', 1],
    ['bramwell_brute', 1],
    ['oona_arissa', 1],
    ['mob_romero', 2],
    ['wolf', 2],
  ];
  for (const [rigId, count] of warmRigs) {
    const list = cache.rigPool.get(rigId) ?? [];
    while (list.length < count) {
      const entry = buildPooledRig(assets, rigId, false);
      list.push(entry);
      warmScene.add(entry.root);
    }
    cache.rigPool.set(rigId, list);
  }

  const warmCam = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 160);
  warmCam.position.set(15, 29, 41);
  warmCam.lookAt(15, 0.8, 11);
  renderer.compile(warmScene, warmCam);
  for (const list of cache.rigPool.values()) {
    for (const entry of list) {
      warmScene.remove(entry.root);
    }
  }
  warmScene.remove(warmFloor);
}

export function disposeCombatCache(assets: CombatAssetPool): void {
  const cache = assets.cache;
  if (!cache) return;
  for (const list of cache.rigPool.values()) {
    for (const entry of list) {
      entry.mixer?.stopAllAction();
      for (const m of entry.emissiveMats) m.dispose();
    }
  }
  cache.rigPool.clear();
  cache.floorGeo.dispose();
  for (const fm of cache.floorMats.values()) fm.dispose();
  cache.floorMats.clear();
  for (const bm of cache.backdropMats.values()) bm.dispose();
  cache.backdropMats.clear();
  assets.cache = undefined;
}

export interface AttackImpactTiming {
  impactRatio: number;
  impactDelayMs: number;
  isRanged: boolean;
}

const RANGED_SKILLS = new Set<string>([
  'rowan_pinning_shot',
  'rowan_blight_mark',
  'rowan_deadeye_volley',
  'bram_pitch_flare',
  'oona_blight_lancet',
  'oona_field_triage',
  'oona_bitterleaf_mist',
  'tamsin_iron_snare',
  'tamsin_breaching_charge',
  'tamsin_flash_powder',
]);

export function getAttackImpactTiming(opts: {
  skillId?: string;
  specialistId?: SpecialistId;
  isEnemy: boolean;
  monsterKind?: MonsterArchetype;
  clipDurationS?: number;
  distanceM?: number;
}): AttackImpactTiming {
  const isRanged =
    (opts.skillId ? RANGED_SKILLS.has(opts.skillId) : false) ||
    (!opts.isEnemy && (opts.specialistId === 'hunter' || opts.specialistId === 'herbalist')) ||
    (opts.isEnemy && opts.monsterKind === 'drake');
  if (isRanged) {
    const impactRatio = 0.45;
    const rawMs = Math.round(190 + (opts.distanceM ?? 4) * 22);
    return {
      impactRatio,
      impactDelayMs: Math.max(240, Math.min(520, rawMs)),
      isRanged: true,
    };
  }
  const impactRatio = opts.isEnemy
    ? opts.monsterKind === 'wolf'
      ? 0.42
      : opts.monsterKind?.startsWith('boss_')
        ? 0.48
        : 0.44
    : opts.specialistId === 'cook'
      ? 0.48
      : opts.specialistId === 'scout'
        ? 0.42
        : 0.45;
  const clipDur = opts.clipDurationS && opts.clipDurationS > 0.15 ? Math.min(opts.clipDurationS, 1.05) : 0.72;
  const rawMs = Math.round(clipDur * impactRatio * 1000);
  return {
    impactRatio,
    impactDelayMs: Math.max(200, Math.min(460, rawMs)),
    isRanged: false,
  };
}

interface ArenaUnitVisual {
  unitId: string;
  poolEntry: PooledCombatRig | null;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  idleAction: THREE.AnimationAction | null;
  activeAction: THREE.AnimationAction | null;
  posX: number;
  posZ: number;
  targetX: number;
  targetZ: number;
  pathQueue: Array<{ x: number; z: number }>;
  displayedHp: number;
  deadPlayed: boolean;
  hasDeathClip: boolean;
  hasHitClip: boolean;
  deathAgeMs: number;
  hitStopMs: number;
  hitFlashTimerMs: number;
  recoilTimerMs: number;
  recoilDirX: number;
  recoilDirZ: number;
  shakeTimerMs: number;
  lungeTimerMs: number;
  lungeDirX: number;
  lungeDirZ: number;
  emissiveMats: THREE.MeshStandardMaterial[];
  barEl: HTMLElement;
  hpFillEl: HTMLElement;
  statusEl: HTMLElement;
  reactionEl: HTMLElement;
}

function renderStatusBadgeHtml(st: StatusInstance): string {
  const d = describeCombatStatus(st);
  const escTip = d.tooltip.replace(/"/g, '&quot;');
  switch (st.kind) {
    case 'burn':
      return `<span class="cub-st burn" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1c2 2.5 4 4.8 4 7.5a4 4 0 1 1-8 0c0-1.6.7-3 1.8-4.2.3 1.1.9 1.7 1.7 1.7.2-1.8.5-3.4.5-5Z"/></svg><sup>${d.turns}</sup></span>`;
    case 'blighted':
      return `<span class="cub-st blight" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5C5.6 5 4 7.3 4 9.5a4 4 0 0 0 8 0c0-2.2-1.6-4.5-4-8Z"/></svg><sup>${d.turns}</sup></span>`;
    case 'bleed':
      return `<span class="cub-st bleed" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c2 3.4 3.5 5.4 3.5 7.5a3.5 3.5 0 1 1-7 0C4.5 7.4 6 5.4 8 2Z"/></svg><sup>${d.turns}</sup></span>`;
    case 'slow':
      return `<span class="cub-st slow" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 2v10m-4-4 4 4 4-4"/></svg><sup>${d.turns}</sup></span>`;
    case 'marked':
      return `<span class="cub-st mark" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="1.5"/></svg><sup>${d.turns}</sup></span>`;
    case 'stunned':
      return `<span class="cub-st stun" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor"><path d="M9 1 3 9h4l-1 6 7-8H9l0-6Z"/></svg><sup>${d.turns}</sup></span>`;
    case 'taunt':
      return `<span class="cub-st taunt" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 2v8m0 3v1"/></svg><sup>${d.turns}</sup></span>`;
    case 'bulwark':
    case 'iron_rally':
      return `<span class="cub-st guard" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5 2.5 4v4c0 3.3 2.2 5.6 5.5 6.5 3.3-.9 5.5-3.2 5.5-6.5V4L8 1.5Z"/></svg><sup>${d.turns}</sup></span>`;
    case 'def_shred':
      return `<span class="cub-st shred" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3l10 10M8 2l-5 2v4c0 3 2 5 5 6"/></svg><sup>${d.turns}</sup></span>`;
    case 'rally_buff':
    case 'blight_immune':
    case 'atk_debuff':
    case 'free_disengage':
      return `<span class="cub-st ${d.tone === 'buff' ? 'buff' : 'shred'}" title="${escTip}"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 13V3m-4 4 4-4 4 4"/></svg><sup>${d.turns}</sup></span>`;
    default:
      return '';
  }
}

interface FloatingPopup {
  el: HTMLElement;
  worldX: number;
  worldY: number;
  worldZ: number;
  ageMs: number;
  lifeMs: number;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function tileToWorldX(col: number): number {
  return (col + 0.5) * COMBAT_TILE_SIZE_M;
}

function tileToWorldZ(row: number): number {
  return (row + 0.5) * COMBAT_TILE_SIZE_M;
}

export class CombatScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly parentEl: HTMLElement;
  public readonly engine: CombatEngine;
  private readonly assets: CombatAssetPool;
  private readonly onComplete: (result: CombatResult, recoveryAction?: 'respawn' | 'load') => void;
  private readonly onInventoryMutated?: () => void;

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private readonly arenaCenterX = (COMBAT_COLS * COMBAT_TILE_SIZE_M) * 0.5;
  private readonly arenaCenterZ = (COMBAT_ROWS * COMBAT_TILE_SIZE_M) * 0.5;
  private camFocusX = (COMBAT_COLS * COMBAT_TILE_SIZE_M) * 0.5;
  private camFocusZ = (COMBAT_ROWS * COMBAT_TILE_SIZE_M) * 0.5 + 0.6;
  private targetCamFocusX = (COMBAT_COLS * COMBAT_TILE_SIZE_M) * 0.5;
  private targetCamFocusZ = (COMBAT_ROWS * COMBAT_TILE_SIZE_M) * 0.5 + 0.6;
  private cameraYaw = 0;
  private targetCameraYaw = 0;
  private cameraDist = 41.5;
  private targetCameraDist = 41.5;
  private isRightDragging = false;
  private rmbPrevX = 0;
  private keysDown = new Set<string>();

  private cameraAutoNudge: { x: number; z: number } | null = null;
  private lastTurnNudgeKey = '';
  private activeProjectile: {
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    ageMs: number;
    durMs: number;
  } | null = null;
  private projectileMesh!: THREE.Mesh;
  private shakeAmp = 0;
  private hoveredTile: { col: number; row: number } | null = null;
  public selectedSkillIndex: 0 | 1 | 2 | null = null;

  // Sequential Async Enemy Turn Runner (keeps CombatEngine pure & synchronous)
  private isAnimatingAction = false;
  private processedLogCount = 0;
  private movingUnitIds = new Set<string>();

  // Single-Draw-Call Hit Impact Particle Burst Pool
  private impactPoints!: THREE.Points;
  private impactPosAttr!: THREE.BufferAttribute;
  private impactVel = new Float32Array(24 * 3);
  private impactAgeMs = 9999;

  // Dynamic Visuals & Disposable Pools
  private unitVisuals = new Map<string, ArenaUnitVisual>();
  private popups: FloatingPopup[] = [];
  private overlayLayerEl: HTMLElement;
  private bfsOutlineLine!: THREE.LineSegments;
  private pathLine!: THREE.Line;
  private hoverTileLine!: THREE.LineSegments;
  private targetArcRed!: THREE.Mesh;
  private targetArcGold!: THREE.Mesh;
  private targetArcGray!: THREE.LineSegments;
  private targetRingInst!: THREE.InstancedMesh;
  private targetRingMat!: THREE.MeshBasicMaterial;
  private targetRingCoords: Array<{ x: number; z: number; colorHex: number }> = [];
  private previewBadges: Array<{ el: HTMLElement; worldX: number; worldY: number; worldZ: number }> = [];
  private aoeInst!: THREE.InstancedMesh;
  private tellInst!: THREE.InstancedMesh;
  private unitTileBordersGroup = new THREE.Group();
  private trapMarkersGroup = new THREE.Group();
  private shadowInst!: THREE.InstancedMesh;
  private outcomeAudioDispatched = false;

  private localGeometries: THREE.BufferGeometry[] = [];
  private localMaterials: THREE.Material[] = [];
  private localTextures: THREE.Texture[] = [];
  private combatWaterObj: CombatWaterObject | null = null;
  private unsubs: Array<() => void> = [];
  private destroyed = false;
  private resultDispatched = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    parentEl: HTMLElement,
    engine: CombatEngine,
    assets: CombatAssetPool,
    gfxQuality: 'high' | 'low',
    onComplete: (result: CombatResult, recoveryAction?: 'respawn' | 'load') => void,
    onInventoryMutated?: () => void
  ) {
    this.renderer = renderer;
    this.parentEl = parentEl;
    this.engine = engine;
    this.assets = assets;
    this.onComplete = onComplete;
    this.onInventoryMutated = onInventoryMutated;

    const w = parentEl.clientWidth || window.innerWidth || 1280;
    const h = parentEl.clientHeight || window.innerHeight || 720;
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 160);

    const fogHex =
      engine.arenaType === 'canyon_pass'
        ? 0x242b31
        : engine.arenaType === 'road_ambush'
          ? 0x28312b
          : engine.arenaType === 'forest_clearing'
            ? 0x222e27
            : engine.arenaType === 'mire_hollow'
              ? 0x1d2928
              : 0x2c2225;
    const fogDensity = engine.arenaType === 'mire_hollow' || engine.arenaType === 'ash_crater' ? 0.0155 : 0.0125;
    this.scene.background = new THREE.Color(fogHex);
    this.scene.fog = new THREE.FogExp2(fogHex, fogDensity);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMappingExposure = 1.04;
    if (assets.envMap) {
      this.scene.environment = assets.envMap;
      this.scene.environmentIntensity = 0.65;
    }

    this.overlayLayerEl = document.createElement('div');
    this.overlayLayerEl.className = 'combat-world-overlay';
    document.body.appendChild(this.overlayLayerEl);

    this.setupLighting(gfxQuality);
    this.buildArenaGroundAndObstacles();
    this.buildTacticalTileOverlays();
    this.spawnAllUnits();
    this.rebuildTacticalIndicators();
    this.bindInputs();
    this.updateCamera(0);

    EventBus.emit('combat:sfx', 'combat_start');
    EventBus.emit('combat:battle-ambience', true);

    EventBus.emit('combat:start', {
      engine: this.engine,
      controller: {
        selectSkill: (idx) => this.selectSkill(idx),
        selectAlly: (unitId) => {
          if (!this.isAnimatingAction && this.engine.selectAlly(unitId)) {
            this.selectedSkillIndex = null;
            this.rebuildTacticalIndicators();
            EventBus.emit('combat:ui-sync', undefined);
          }
        },
        cycleNextAlly: () => this.cycleNextAlly(),
        triggerEndTurn: () => this.triggerEndTurn(),
        triggerDropBait: () => this.triggerDropBait(),
        triggerUseSupply: (itemId, targetId) => this.triggerUseSupply(itemId, targetId),
        finalizeResult: (action) => this.finalizeResult(action),
        isAnimating: () => this.isAnimatingAction,
        getDisplayedHp: (unitId) => this.unitVisuals.get(unitId)?.displayedHp ?? this.engine.getUnit(unitId)?.hp ?? 0,
      },
    });
    EventBus.emit('combat:ui-sync', undefined);
  }

  private setupLighting(gfx: 'high' | 'low'): void {
    const tod = this.engine.biomeContext.timeOfDay;
    const isNight = this.engine.isNight || tod === 'night';
    const isDusk = !isNight && tod === 'dusk';
    const isAsh = this.engine.arenaType === 'ash_crater' || this.engine.zone === 3;
    const hemiSky = isNight ? 0x7e9cd8 : isDusk ? 0xc8a088 : isAsh ? 0xd9cabd : 0xd8e6f6;
    const hemiGround = isNight ? 0x2c3446 : isAsh ? 0x56463f : 0x504a3d;
    const hemiInt = isNight ? (isAsh ? 1.12 : 0.96) : isAsh ? 1.42 : 1.24;
    const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, hemiInt);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(isNight ? 0x98bdef : isDusk ? 0xf5ab69 : 0xffedd0, isNight ? 1.10 : 2.04);
    sun.position.set(this.arenaCenterX + 26, 22, this.arenaCenterZ + 14);
    sun.target.position.set(this.arenaCenterX, 0, this.arenaCenterZ);
    sun.castShadow = gfx === 'high';
    if (sun.castShadow) {
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -22;
      sun.shadow.camera.right = 22;
      sun.shadow.camera.top = 22;
      sun.shadow.camera.bottom = -22;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.04;
    }
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.scene.environmentIntensity = isNight ? 0.22 : 0.35;

    const rimColor = isAsh ? 0xffa252 : 0x9bc4f2;
    const rim = new THREE.DirectionalLight(rimColor, isAsh ? 1.18 : isNight ? 0.6 : 0.78);
    rim.position.set(this.arenaCenterX - 18, isAsh ? 8.5 : 12, this.arenaCenterZ - 16);
    rim.target.position.set(this.arenaCenterX, 0.7, this.arenaCenterZ);
    this.scene.add(rim);
    this.scene.add(rim.target);

    if (isNight) {
      const campTorch = new THREE.PointLight(0xff9b42, 3.8, 34);
      campTorch.position.set(this.arenaCenterX, 4.2, this.arenaCenterZ + 1.5);
      this.scene.add(campTorch);
    }

    if (this.engine.isBossFight) {
      const bossGlow = new THREE.PointLight(
        this.engine.isFinalBoss ? 0xff8b3d : this.engine.gatekeeperId === 'z2' ? 0x9b4dca : 0xff9138,
        3.6,
        32
      );
      bossGlow.position.set(this.arenaCenterX, 4.8, 3.5);
      this.scene.add(bossGlow);
    }
  }

  private addInstancedBackdrop(
    srcScene: THREE.Object3D,
    matrices: THREE.Matrix4[],
    tintHex?: number,
    tintStrength = 0.25
  ): void {
    if (matrices.length === 0) return;
    const cache = ensureCombatRuntimeCache(this.assets);
    srcScene.updateMatrixWorld(true);
    let meshIdx = 0;
    srcScene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      const baseMat = Array.isArray(m.material) ? m.material[0] : m.material;
      const matKey = `${srcScene.uuid}:${meshIdx++}:${this.engine.arenaType}:${tintHex ?? 'none'}:${tintStrength}`;
      let mat = cache.backdropMats.get(matKey);
      if (!mat) {
        if (baseMat && (baseMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const cloned = (baseMat as THREE.MeshStandardMaterial).clone();
          const mName = (cloned.name || '').toLowerCase();
          const isFoliage = mName.includes('leaf') || mName.includes('leaves') || mName.startsWith('branchmat') || cloned.alphaTest > 0;
          if (isFoliage) {
            cloned.side = THREE.DoubleSide;
            cloned.transparent = false;
            if (cloned.alphaTest <= 0) cloned.alphaTest = 0.42;
            cloned.envMapIntensity = 0.24;
          } else {
            cloned.envMapIntensity = 0.25;
          }
          if (tintHex !== undefined && !mName.includes('bark')) {
            if (this.engine.arenaType === 'ash_crater' || this.engine.zone === 3) {
              cloned.color.multiplyScalar(0.34).lerp(new THREE.Color(tintHex), tintStrength);
            } else {
              cloned.color.lerp(new THREE.Color(tintHex), tintStrength);
            }
          }
          cloned.roughness = 0.92;
          cloned.metalness = 0.04;
          mat = cloned;
        } else {
          mat = new THREE.MeshStandardMaterial({ color: tintHex ?? 0x666666, roughness: 0.9 });
        }
        cache.backdropMats.set(matKey, mat);
      }
      const im = new THREE.InstancedMesh(m.geometry, mat, matrices.length);
      im.castShadow = false;
      im.receiveShadow = false;
      im.frustumCulled = false;
      for (let i = 0; i < matrices.length; i++) {
        im.setMatrixAt(i, matrices[i]);
      }
      im.instanceMatrix.needsUpdate = true;
      this.scene.add(im);
    });
  }

  private buildArenaGroundAndObstacles(): void {
    const arenaType = this.engine.arenaType;
    const cache = ensureCombatRuntimeCache(this.assets);
    const floorTexKey =
      arenaType === 'road_ambush' && this.assets.groundTextures.road
        ? 'road'
        : this.engine.zone === 1
          ? 'z1'
          : this.engine.zone === 2
            ? 'z2'
            : 'z3';
    const baseTex =
      floorTexKey === 'road' && this.assets.groundTextures.road
        ? this.assets.groundTextures.road
        : floorTexKey === 'z1'
          ? this.assets.groundTextures.z1
          : floorTexKey === 'z2'
            ? this.assets.groundTextures.z2
            : this.assets.groundTextures.z3;

    const wM = COMBAT_COLS * COMBAT_TILE_SIZE_M; // 30m
    const dM = COMBAT_ROWS * COMBAT_TILE_SIZE_M; // 22m
    const bio = this.engine.biomeContext;

    // 124m x 124m Context-Aware Biome Diorama (cached PlaneGeometry + cached anti-zebra Material)
    const backdropSize = 124;
    const terrainGeo = cache.floorGeo;
    const posAttr = terrainGeo.getAttribute('position');
    const uvAttr = terrainGeo.getAttribute('uv');
    const existingColorAttr = terrainGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    const colors = existingColorAttr ? (existingColorAttr.array as Float32Array) : new Float32Array(posAttr.count * 3);
    const cBase = new THREE.Color(
      arenaType === 'canyon_pass'
        ? 0x726d68
        : arenaType === 'road_ambush'
          ? 0x898b6c
          : arenaType === 'forest_clearing'
            ? 0x8aa172
            : arenaType === 'mire_hollow'
              ? 0x67705e
              : 0x7c716a
    );
    const cRim = new THREE.Color(
      arenaType === 'canyon_pass'
        ? 0x4b4846
        : arenaType === 'road_ambush'
          ? 0x65744f
          : arenaType === 'forest_clearing'
            ? 0x5c7249
            : arenaType === 'mire_hollow'
              ? 0x454f44
              : 0x4f4542
    );
    const cRoad = new THREE.Color(0x9a896e);
    const cMudBank = new THREE.Color(0x3a4745);
    const tmpCol = new THREE.Color();

    const samplePerimeterY = (wx: number, wz: number): number => {
      const lx = wx - this.arenaCenterX;
      const lz = wz - this.arenaCenterZ;
      const dxPlay = Math.max(0, Math.abs(lx) - (wM * 0.5 + 1.2));
      const dzPlay = Math.max(0, Math.abs(lz) - (dM * 0.5 + 1.2));
      const outDist = Math.hypot(dxPlay, dzPlay);
      if (bio.nearRiver && lx > wM * 0.5 + 2.2 && lz < dM * 0.5 + 6.0) {
        const bankFactor = smoothstep01(wM * 0.5 + 2.2, wM * 0.5 + 8.5, lx);
        return -1.45 * bankFactor;
      }
      if (outDist <= 0.05) return 0;
      const wave = Math.sin(wx * 0.14) * Math.cos(wz * 0.13) * 0.9 + Math.sin(wx * 0.07 + wz * 0.09) * 1.1;
      if (arenaType === 'canyon_pass') {
        const southOpen = 1 - smoothstep01(8.5, 14.5, lz);
        const sideDist = Math.max(0, Math.abs(lx) - (wM * 0.5 + 1.0));
        const sideWall = sideDist > 0 ? Math.min(14.0, Math.pow(sideDist / 10.5, 0.82) * 13.2) : 0;
        const northDist = Math.max(0, -dM * 0.5 - 1.5 - lz);
        const northWall = northDist > 0 ? Math.min(13.0, northDist * 0.62) : 0;
        return Math.max(sideWall, northWall) * southOpen + Math.abs(wave) * (sideDist > 1 || northDist > 1 ? 1.15 : 0.45) * southOpen;
      }
      if (arenaType === 'ash_crater') {
        const southOpen = 1 - smoothstep01(8.0, 14.5, lz);
        const rim = Math.min(12.5, Math.pow(outDist / 13.0, 0.85) * 11.5);
        return (rim + wave * 0.72) * southOpen;
      }
      if (arenaType === 'mire_hollow') return Math.min(4.2, outDist * 0.09) + wave * 0.55;
      return Math.min(6.2, outDist * 0.14) + wave * 0.7;
    };

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const wx = lx + this.arenaCenterX;
      const wz = lz + this.arenaCenterZ;
      uvAttr.setXY(i, (wx / backdropSize) * 16, (wz / backdropSize) * 16);

      const dxPlay = Math.max(0, Math.abs(lx) - (wM * 0.5 + 1.2));
      const dzPlay = Math.max(0, Math.abs(lz) - (dM * 0.5 + 1.2));
      const outDist = Math.hypot(dxPlay, dzPlay);
      const rimFactor = Math.min(1, outDist / 18);

      const elev = samplePerimeterY(wx, wz);
      posAttr.setY(i, elev);

      tmpCol.copy(cBase).lerp(cRim, rimFactor * 0.85);
      if (arenaType === 'canyon_pass' && Math.abs(lx) < 5.5) {
        tmpCol.lerp(cRoad, 0.55);
      } else if ((arenaType === 'road_ambush' || bio.onRoad) && Math.abs(lz - Math.sin(lx * 0.06) * 4.5) < 5.2) {
        tmpCol.lerp(cRoad, 0.62);
      }
      if (bio.nearRiver && lx > wM * 0.5 + 1.5 && lz < dM * 0.5 + 6.0) {
        tmpCol.lerp(cMudBank, smoothstep01(wM * 0.5 + 1.5, wM * 0.5 + 6.0, lx) * 0.78);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    if (existingColorAttr) {
      existingColorAttr.needsUpdate = true;
    } else {
      terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    terrainGeo.computeVertexNormals();

    const floorNor =
      arenaType === 'canyon_pass' || arenaType === 'ash_crater'
        ? this.assets.groundTextures.cliffNor
        : arenaType === 'road_ambush'
          ? this.assets.groundTextures.roadNor ?? this.assets.groundTextures.z1Nor
          : this.assets.groundTextures.z1Nor;
    const matCacheKey = `${floorTexKey}:${floorNor?.uuid ?? 'nonor'}`;
    let floorMat = cache.floorMats.get(matCacheKey);
    if (!floorMat) {
      floorMat = createFloorMaterial(baseTex, floorNor);
      cache.floorMats.set(matCacheKey, floorMat);
    }
    const floorMesh = new THREE.Mesh(terrainGeo, floorMat);
    floorMesh.position.set(this.arenaCenterX, 0, this.arenaCenterZ);
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    // ACES/sRGB-synced animated riverbank water strip outside East perimeter when nearRiver
    if (bio.nearRiver) {
      const tod = this.engine.biomeContext.timeOfDay;
      const isNightRiver = this.engine.isNight || tod === 'night';
      const fogColorHex =
        arenaType === 'canyon_pass'
          ? 0x242b31
          : arenaType === 'road_ambush'
            ? 0x28312b
            : arenaType === 'forest_clearing'
              ? 0x222e27
              : arenaType === 'mire_hollow'
                ? 0x1d2928
                : 0x2c2225;
      const fogDens = arenaType === 'mire_hollow' || arenaType === 'ash_crater' ? 0.0155 : 0.0125;
      const cw = createCombatRiverWater(26, dM + 38, fogColorHex, fogDens, isNightRiver);
      cw.mesh.position.set(this.arenaCenterX + wM * 0.5 + 15.5, -0.44, this.arenaCenterZ - 4);
      this.scene.add(cw.mesh);
      this.combatWaterObj = cw;
    }

    // Build instanced perimeter diorama props outside the playable 15x11 interior (zero chessboard lines!)
    if (this.assets.backdropScenes) {
      const bd = this.assets.backdropScenes;
      const d = new THREE.Object3D();
      const pineMats: THREE.Matrix4[] = [];
      const rockMats: THREE.Matrix4[] = [];
      const bushMats: THREE.Matrix4[] = [];
      const mushMats: THREE.Matrix4[] = [];
      const stakeMats: THREE.Matrix4[] = [];
      const ruinMats: THREE.Matrix4[] = [];

      const pushMat = (arr: THREE.Matrix4[], x: number, y: number, z: number, sc: number, yaw: number) => {
        d.position.set(x, y, z);
        d.rotation.set(0, yaw, 0);
        d.scale.setScalar(sc);
        d.updateMatrix();
        arr.push(d.matrix.clone());
      };

      for (let i = 0; i < 46; i++) {
        const ang = (i / 46) * Math.PI * 2 + (i % 3) * 0.04;
        const rad = 21.5 + (i % 5) * 4.8;
        const wx = this.arenaCenterX + Math.cos(ang) * (rad * 1.18);
        const wz = this.arenaCenterZ + Math.sin(ang) * rad;
        if (wx > -1.5 && wx < wM + 1.5 && wz > -1.5 && wz < dM + 1.5) continue;
        if (arenaType === 'canyon_pass' && Math.abs(wx - this.arenaCenterX) < 5.5) continue;
        if (arenaType === 'ash_crater' && wz - this.arenaCenterZ > 8.5) continue;
        if (bio.nearRiver && wx - this.arenaCenterX > wM * 0.5 + 5.5) continue;
        const wy = samplePerimeterY(wx, wz);

        if (i % 3 === 0) {
          pushMat(rockMats, wx, wy - 0.35, wz, 1.4 + (i % 4) * 0.4, ang * 1.7);
        } else if (arenaType === 'mire_hollow' && i % 4 === 1) {
          pushMat(mushMats, wx, wy - 0.04, wz, 1.15 + (i % 3) * 0.25, ang * 2.1);
        } else if (arenaType === 'ash_crater') {
          if (i % 2 === 0) {
            pushMat(rockMats, wx, wy - 0.45, wz, 1.65 + (i % 3) * 0.45, ang * 1.9);
          } else {
            pushMat(pineMats, wx, wy - 0.14, wz, 0.92 + (i % 3) * 0.22, ang * 1.3);
          }
        } else if (bio.nearRuins && i % 5 === 2 && wz < this.arenaCenterZ + 6.0) {
          pushMat(ruinMats, wx, wy - 0.05, wz, 0.72, ang * 1.4);
        } else {
          pushMat(pineMats, wx, wy - 0.12, wz, 0.9 + (i % 3) * 0.22, ang * 1.3);
        }

        if (i % 2 === 0 && (arenaType === 'forest_clearing' || arenaType === 'road_ambush' || bio.nearRiver)) {
          const bx = wx + Math.cos(ang + 0.5) * 2.4;
          const bz = wz + Math.sin(ang + 0.5) * 2.4;
          if (!(bx > -1 && bx < wM + 1 && bz > -1 && bz < dM + 1) && !(bio.nearRiver && bx - this.arenaCenterX > wM * 0.5 + 5.0)) {
            pushMat(bushMats, bx, samplePerimeterY(bx, bz) - 0.05, bz, 0.95, ang * 2.3);
          }
        }
      }

      if (bio.nearRiver) {
        for (let rIdx = -4; rIdx <= 3; rIdx++) {
          const bx = this.arenaCenterX + wM * 0.5 + 3.0 + (Math.abs(rIdx) % 2) * 1.1;
          const bz = this.arenaCenterZ + rIdx * 4.1;
          if (bz - this.arenaCenterZ > 8.5) continue;
          pushMat(rockMats, bx, samplePerimeterY(bx, bz) - 0.35, bz, 1.15 + (Math.abs(rIdx) % 2) * 0.35, rIdx * 0.7);
        }
      }

      if (arenaType === 'canyon_pass') {
        for (const side of [-1, 1]) {
          for (let rIdx = -3; rIdx <= 1; rIdx++) {
            const bx = this.arenaCenterX + side * (wM * 0.5 + 3.6 + (Math.abs(rIdx) % 2) * 2.2);
            const bz = this.arenaCenterZ + rIdx * 4.4;
            if (bz - this.arenaCenterZ >= 8.0) continue;
            pushMat(rockMats, bx, samplePerimeterY(bx, bz) - 0.65, bz, 2.3 + (Math.abs(rIdx) % 2) * 0.6, rIdx * 0.8);
          }
        }
      }

      const treeSrc = arenaType === 'ash_crater' ? bd.deadTree : arenaType === 'mire_hollow' ? bd.twistedTree : bd.pine;
      this.addInstancedBackdrop(treeSrc, pineMats, arenaType === 'ash_crater' ? 0x3b353c : undefined, 0.35);
      this.addInstancedBackdrop(
        bd.rock3,
        rockMats,
        arenaType === 'ash_crater'
          ? 0x2c2726
          : arenaType === 'mire_hollow'
            ? 0x3b4036
            : arenaType === 'canyon_pass'
              ? 0x4b4846
              : undefined,
        arenaType === 'ash_crater' ? 0.78 : arenaType === 'mire_hollow' ? 0.76 : 0.3
      );
      this.addInstancedBackdrop(bd.bush, bushMats);
      this.addInstancedBackdrop(bd.darkFungus ?? bd.mushBolete, mushMats, 0x524538, 0.45);
      this.addInstancedBackdrop(bd.palisadeStakes, stakeMats);
      this.addInstancedBackdrop(bd.ruin, ruinMats, 0x5c5752, 0.25);

      if (arenaType === 'forest_clearing' || arenaType === 'road_ambush' || arenaType === 'mire_hollow') {
        const grassMats: THREE.Matrix4[] = [];
        const fernMats: THREE.Matrix4[] = [];
        const tuftTint = arenaType === 'mire_hollow' ? 0x7a7d5e : 0x8ea06e;
        for (let gi = 0; gi < 92; gi++) {
          const ang = (gi / 92) * Math.PI * 2 + (gi % 5) * 0.08;
          const rad = 18.2 + (gi % 6) * 2.4;
          const gx = this.arenaCenterX + Math.cos(ang) * (rad * 1.15);
          const gz = this.arenaCenterZ + Math.sin(ang) * rad;
          if (gx > -1.4 && gx < wM + 1.4 && gz > -1.4 && gz < dM + 1.4) continue;
          if (bio.nearRiver && gx - this.arenaCenterX > wM * 0.5 + 3.2) continue;
          const gy = samplePerimeterY(gx, gz) - 0.03;
          if (gi % 3 === 0) {
            pushMat(fernMats, gx, gy, gz, 0.78 + (gi % 3) * 0.14, ang * 2.1);
          } else {
            pushMat(grassMats, gx, gy, gz, 0.72 + (gi % 4) * 0.12, ang * 1.7);
          }
        }
        if (bd.grassTuft && grassMats.length > 0) this.addInstancedBackdrop(bd.grassTuft, grassMats, tuftTint, 0.35);
        if (bd.fernTuft && fernMats.length > 0) this.addInstancedBackdrop(bd.fernTuft, fernMats, tuftTint, 0.35);
      }
    }

    // Low Tactical Cover Obstacles inside 15x11 grid (height <= 1.2m; relative debris_splintered_stump.glb cover)
    const isAshOrScorched = this.engine.arenaType === 'ash_crater' || this.engine.zone === 3;
    const isMireArena = this.engine.arenaType === 'mire_hollow' || this.engine.zone === 2;
    const stumpDummy = new THREE.Object3D();
    const treeStumpMats: THREE.Matrix4[] = [];
    for (let r = 0; r < COMBAT_ROWS; r++) {
      for (let c = 0; c < COMBAT_COLS; c++) {
        const obs = this.engine.obstacles[r][c];
        if (obs === 'none') continue;
        const yaw = ((c * 7 + r * 13) % 6) * 0.9;
        if (obs === 'tree' && !isAshOrScorched) {
          stumpDummy.position.set(tileToWorldX(c), -0.02, tileToWorldZ(r));
          stumpDummy.rotation.set(0, yaw, 0);
          stumpDummy.scale.setScalar(0.92 + ((c + r) % 3) * 0.08);
          stumpDummy.updateMatrix();
          treeStumpMats.push(stumpDummy.matrix.clone());
          continue;
        }
        const useRuin = obs === 'ruin';
        const src = useRuin ? this.assets.obstacleScenes.ruin : this.assets.obstacleScenes.rock;
        const prop = src.clone();
        prop.position.set(tileToWorldX(c), obs === 'rock' || isAshOrScorched ? -0.06 : 0, tileToWorldZ(r));
        prop.rotation.y = yaw;
        if (obs === 'ruin') {
          prop.scale.set(0.42, 0.34, 0.42);
        } else {
          prop.scale.setScalar(0.62);
        }
        prop.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = false;
            m.receiveShadow = false;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const cloned = mat.clone() as THREE.MeshStandardMaterial;
                cloned.roughness = 0.92;
                cloned.metalness = 0.04;
                if (!useRuin && isAshOrScorched) {
                  cloned.color.multiplyScalar(0.32).lerp(new THREE.Color(0x2e2927), 0.72);
                  cloned.roughness = 0.94;
                } else if (!useRuin && isMireArena) {
                  cloned.color.multiplyScalar(0.56).lerp(new THREE.Color(0x3a4036), 0.56);
                  cloned.roughness = 0.94;
                }
                m.material = cloned;
                this.localMaterials.push(cloned);
              }
            }
          }
        });
        this.scene.add(prop);
      }
    }

    if (treeStumpMats.length > 0) {
      const mountStumps = (stumpSrc: THREE.Object3D) => {
        if (this.destroyed) return;
        stumpSrc.updateMatrixWorld(true);
        const combined = new THREE.Matrix4();
        stumpSrc.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.geometry || !m.material) return;
          const srcMat = Array.isArray(m.material) ? m.material[0] : m.material;
          const mat = srcMat.clone();
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.vertexColors = false;
            mat.color.setHex(isMireArena ? 0x3d342b : 0x4a3d30);
            mat.roughness = 0.94;
            mat.metalness = 0.0;
            mat.envMapIntensity = 0.22;
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
          }
          this.localMaterials.push(mat);
          const inst = new THREE.InstancedMesh(m.geometry, mat, treeStumpMats.length);
          for (let i = 0; i < treeStumpMats.length; i++) {
            combined.multiplyMatrices(treeStumpMats[i], m.matrixWorld);
            inst.setMatrixAt(i, combined);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.castShadow = false;
          inst.receiveShadow = true;
          this.scene.add(inst);
        });
      };
      if (this.assets.obstacleScenes.stump) {
        mountStumps(this.assets.obstacleScenes.stump);
      } else {
        void createWorldGltfLoader()
          .loadAsync('assets/world/biome/debris_splintered_stump.glb')
          .then((gltf) => mountStumps(gltf.scene))
          .catch(() => {});
      }
    }
  }

  private buildTacticalTileOverlays(): void {
    const bfsGeo = new THREE.BufferGeometry();
    const bfsMat = new THREE.LineBasicMaterial({ color: 0xdcc79f, transparent: true, opacity: 0.72 });
    this.bfsOutlineLine = new THREE.LineSegments(bfsGeo, bfsMat);
    this.bfsOutlineLine.position.y = 0.05;
    this.scene.add(this.bfsOutlineLine);
    this.localGeometries.push(bfsGeo);
    this.localMaterials.push(bfsMat);

    const pathGeo = new THREE.BufferGeometry();
    const pathMat = new THREE.LineBasicMaterial({ color: 0xf0a848, transparent: true, opacity: 0.95 });
    this.pathLine = new THREE.Line(pathGeo, pathMat);
    this.pathLine.position.y = 0.08;
    this.scene.add(this.pathLine);
    this.localGeometries.push(pathGeo);
    this.localMaterials.push(pathMat);

    const hoverGeo = new THREE.BufferGeometry();
    const hoverMat = new THREE.LineBasicMaterial({ color: 0xf6d88c, transparent: true, opacity: 0.85 });
    this.hoverTileLine = new THREE.LineSegments(hoverGeo, hoverMat);
    this.hoverTileLine.position.y = 0.06;
    this.scene.add(this.hoverTileLine);
    this.localGeometries.push(hoverGeo);
    this.localMaterials.push(hoverMat);

    const arcRedGeo = new THREE.BufferGeometry();
    const arcRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false });
    this.targetArcRed = new THREE.Mesh(arcRedGeo, arcRedMat);
    this.targetArcRed.renderOrder = 6;
    this.scene.add(this.targetArcRed);
    this.localGeometries.push(arcRedGeo);
    this.localMaterials.push(arcRedMat);

    const arcGoldGeo = new THREE.BufferGeometry();
    const arcGoldMat = new THREE.MeshBasicMaterial({ color: 0xf5be41, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });

    const projGeo = new THREE.SphereGeometry(0.14, 6, 5);
    const projMat = new THREE.MeshBasicMaterial({ color: 0xf4c87a });
    this.projectileMesh = new THREE.Mesh(projGeo, projMat);
    this.projectileMesh.visible = false;
    this.scene.add(this.projectileMesh);
    this.localGeometries.push(projGeo);
    this.localMaterials.push(projMat);

    this.targetArcGold = new THREE.Mesh(arcGoldGeo, arcGoldMat);
    this.targetArcGold.renderOrder = 6;
    this.scene.add(this.targetArcGold);
    this.localGeometries.push(arcGoldGeo);
    this.localMaterials.push(arcGoldMat);

    const arcGrayGeo = new THREE.BufferGeometry();
    const arcGrayMat = new THREE.LineDashedMaterial({ color: 0x7a828c, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.82 });
    this.targetArcGray = new THREE.LineSegments(arcGrayGeo, arcGrayMat);
    this.scene.add(this.targetArcGray);
    this.localGeometries.push(arcGrayGeo);
    this.localMaterials.push(arcGrayMat);

    const ringGeo = new THREE.RingGeometry(0.72, 0.96, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.targetRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false });
    this.targetRingInst = new THREE.InstancedMesh(ringGeo, this.targetRingMat, 8);
    this.targetRingInst.count = 0;
    this.targetRingInst.frustumCulled = false;
    const initColor = new THREE.Color(0xef4444);
    for (let i = 0; i < 8; i++) this.targetRingInst.setColorAt(i, initColor);
    if (this.targetRingInst.instanceColor) this.targetRingInst.instanceColor.needsUpdate = true;
    this.scene.add(this.targetRingInst);
    this.localGeometries.push(ringGeo);
    this.localMaterials.push(this.targetRingMat);

    const quadGeo = new THREE.PlaneGeometry(COMBAT_TILE_SIZE_M * 0.88, COMBAT_TILE_SIZE_M * 0.88);
    quadGeo.rotateX(-Math.PI / 2);
    const aoeMat = new THREE.MeshBasicMaterial({ color: 0xff8c33, transparent: true, opacity: 0.42, depthWrite: false });
    this.aoeInst = new THREE.InstancedMesh(quadGeo, aoeMat, 24);
    this.aoeInst.count = 0;
    this.aoeInst.frustumCulled = false;
    this.scene.add(this.aoeInst);

    const tellMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.56, depthWrite: false });
    this.tellInst = new THREE.InstancedMesh(quadGeo, tellMat, 48);
    this.tellInst.count = 0;
    this.tellInst.frustumCulled = false;
    this.scene.add(this.tellInst);

    const shadowGeo = new THREE.CircleGeometry(0.68, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x070a0d, transparent: true, opacity: 0.36, depthWrite: false });
    this.shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, 20);
    this.shadowInst.count = 0;
    this.shadowInst.frustumCulled = false;
    this.scene.add(this.shadowInst);

    this.scene.add(this.unitTileBordersGroup);
    this.scene.add(this.trapMarkersGroup);
    this.localGeometries.push(quadGeo, shadowGeo);
    this.localMaterials.push(aoeMat, tellMat, shadowMat);

    // Single-draw-call impact particle burst pool
    const pGeo = new THREE.BufferGeometry();
    const pArr = new Float32Array(24 * 3);
    pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    const pMat = new THREE.PointsMaterial({ color: 0xe3554f, size: 0.22, transparent: true, opacity: 0.0, depthWrite: false });
    this.impactPoints = new THREE.Points(pGeo, pMat);
    this.impactPoints.frustumCulled = false;
    this.impactPosAttr = pGeo.getAttribute('position') as THREE.BufferAttribute;
    this.scene.add(this.impactPoints);
    this.localGeometries.push(pGeo);
    this.localMaterials.push(pMat);
  }

  private spawnAllUnits(): void {
    const cache = ensureCombatRuntimeCache(this.assets);
    for (const u of this.engine.units) {
      const poolKey = u.isTransport ? (u.rigId === 'cart' ? 'cart' : 'donkey') : u.rigId;
      let poolList = cache.rigPool.get(poolKey);
      if (!poolList) {
        poolList = [];
        cache.rigPool.set(poolKey, poolList);
      }
      let entry = poolList.find((r) => !r.inUse);
      if (!entry) {
        entry = buildPooledRig(this.assets, poolKey, u.isBoss);
        poolList.push(entry);
      }
      entry.inUse = true;

      const root = entry.root;
      root.visible = true;
      root.scale.copy(entry.baseScale);
      if (!u.isBoss && u.isBoss !== undefined && poolKey !== 'boss_mutant' && poolKey !== 'cart' && poolKey !== 'donkey' && poolKey !== 'wolf') {
        root.scale.setScalar(u.isBoss ? 1.25 : 1.0);
      }
      for (const em of entry.emissiveMats) {
        em.emissive.setHex(0x000000);
        em.emissiveIntensity = 0;
      }

      if (entry.mixer) {
        entry.mixer.stopAllAction();
        if (entry.idleAction) {
          entry.idleAction.setLoop(THREE.LoopRepeat, Infinity);
          entry.idleAction.stopFading();
          entry.idleAction.enabled = true;
          entry.idleAction.paused = false;
          entry.idleAction.setEffectiveTimeScale(1);
          entry.idleAction.setEffectiveWeight(1);
          entry.idleAction.reset().play();
          entry.mixer.update(0.05);
        }
      }

      const wx = tileToWorldX(u.col);
      const wz = tileToWorldZ(u.row);
      root.position.set(wx, entry.baseFootY, wz);
      root.rotation.set(0, u.facingYaw, 0);
      this.scene.add(root);

      const canReact = u.team === 'enemy' && this.engine.canUnitFreeStrike(u);
      const barEl = document.createElement('div');
      barEl.className = `combat-unit-bar ${u.team}${u.isBoss ? ' boss' : ''}${u.isTransport ? ' transport' : ''}`;
      barEl.innerHTML = `
        <div class="cub-top-row">
          <span class="cub-name">${u.name}</span>
          <span class="cub-reaction-pip${canReact ? '' : ' hidden'}" title="Reaction Ready (Free Strike)">⚔</span>
        </div>
        <div class="cub-track"><div class="cub-fill" style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></div></div>
        <div class="cub-statuses"></div>
      `;
      this.overlayLayerEl.appendChild(barEl);

      this.unitVisuals.set(u.id, {
        unitId: u.id,
        poolEntry: entry,
        root,
        mixer: entry.mixer,
        actions: entry.actions,
        idleAction: entry.idleAction,
        activeAction: entry.idleAction,
        posX: wx,
        posZ: wz,
        targetX: wx,
        targetZ: wz,
        pathQueue: [],
        displayedHp: u.hp,
        deadPlayed: false,
        hasDeathClip: entry.hasDeathClip,
        hasHitClip: entry.hasHitClip,
        deathAgeMs: 0,
        hitStopMs: 0,
        hitFlashTimerMs: 0,
        recoilTimerMs: 0,
        recoilDirX: 0,
        recoilDirZ: 0,
        shakeTimerMs: 0,
        lungeTimerMs: 0,
        lungeDirX: 0,
        lungeDirZ: 0,
        emissiveMats: entry.emissiveMats,
        barEl,
        hpFillEl: barEl.querySelector('.cub-fill')!,
        statusEl: barEl.querySelector('.cub-statuses')!,
        reactionEl: barEl.querySelector('.cub-reaction-pip')!,
      });
    }
  }

  private playOneShot(vis: ArenaUnitVisual, clipNames: string[], durationHint = 0.45): number {
    if (!vis.mixer) return durationHint;
    let next: THREE.AnimationAction | undefined;
    for (const n of clipNames) {
      next = vis.actions.get(n);
      if (next) break;
    }
    if (!next) return durationHint;

    const clipDur = next.getClip().duration || durationHint;
    const holdMs = Math.max(Math.round(durationHint * 1000), Math.round(Math.min(clipDur, 0.95) * 1000));
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = false;
    if (vis.activeAction && vis.activeAction !== next) {
      vis.activeAction.crossFadeTo(next, 0.08, false);
    }
    next.play();
    vis.activeAction = next;

    window.setTimeout(() => {
      if (this.destroyed || vis.deadPlayed) return;
      if (vis.idleAction && vis.activeAction === next) {
        vis.idleAction.reset().crossFadeFrom(next, 0.12, false).play();
        vis.activeAction = vis.idleAction;
      }
    }, holdMs);
    return clipDur;
  }

  private setCameraAutoNudgeToward(worldX: number, worldZ: number, strength = 0.30): void {
    const nx = this.targetCamFocusX + (worldX - this.targetCamFocusX) * strength;
    const nz = this.targetCamFocusZ + (worldZ - this.targetCamFocusZ) * strength;
    this.cameraAutoNudge = {
      x: Math.max(2, Math.min(COMBAT_COLS * COMBAT_TILE_SIZE_M - 2, nx)),
      z: Math.max(1, Math.min(COMBAT_ROWS * COMBAT_TILE_SIZE_M - 1, nz)),
    };
  }

  public selectSkill(idx: 0 | 1 | 2 | null): void {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    this.selectedSkillIndex = this.selectedSkillIndex === idx ? null : idx;
    this.rebuildTacticalIndicators();
    this.rebuildHoverOverlay();
    EventBus.emit('combat:ui-sync', undefined);
  }

  public cycleNextAlly(): void {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    const slot = this.engine.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return;
    const readyAllies = this.engine.units.filter(
      (u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && !u.actedThisRound
    );
    if (readyAllies.length <= 1) return;
    const curIdx = readyAllies.findIndex((u) => u.id === this.engine.activeAllyId);
    const next = readyAllies[(curIdx + 1) % readyAllies.length];
    if (next && this.engine.selectAlly(next.id)) {
      this.selectedSkillIndex = null;
      this.rebuildTacticalIndicators();
      EventBus.emit('combat:ui-sync', undefined);
    }
  }

  public triggerEndTurn(): void {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    const slot = this.engine.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return;
    this.selectedSkillIndex = null;
    this.engine.endAllyTurn();
    this.syncAfterEngineMutation();
  }

  public triggerDropBait(): void {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    const res = this.engine.dropQuartermasterBait();
    if (!res.ok) {
      EventBus.emit('toast:show', { text: res.reason ?? 'Cannot drop bait', tone: 'info' });
      return;
    }
    this.selectedSkillIndex = null;
    this.onInventoryMutated?.();
    this.syncAfterEngineMutation();
  }

  public triggerUseSupply(itemId: 'field_bandage' | 'blight_antidote' | 'waterskin', targetAllyId?: string): void {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    const res = this.engine.useQuartermasterSupply(itemId, targetAllyId);
    if (!res.ok) {
      EventBus.emit('toast:show', { text: res.reason ?? 'Cannot use supply', tone: 'info' });
      return;
    }
    this.onInventoryMutated?.();
    this.syncAfterEngineMutation();
  }

  public finalizeResult(recoveryAction?: 'respawn' | 'load'): void {
    if (this.resultDispatched || !this.engine.lastResult) return;
    this.resultDispatched = true;
    EventBus.emit('combat:battle-ambience', false);
    const res = this.engine.lastResult;
    EventBus.emit('combat:ended', { result: res, recoveryAction });
    this.onComplete(res, recoveryAction);
  }

  private bindInputs(): void {
    const dom = this.renderer.domElement;

    const raycastTile = (clientX: number, clientY: number): { col: number; row: number } | null => {
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hitPt = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(this.groundPlane, hitPt)) return null;
      const col = Math.floor(hitPt.x / COMBAT_TILE_SIZE_M);
      const row = Math.floor(hitPt.z / COMBAT_TILE_SIZE_M);
      if (col < 0 || col >= COMBAT_COLS || row < 0 || row >= COMBAT_ROWS) return null;
      return { col, row };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.destroyed) return;
      if (this.isRightDragging) {
        this.cameraAutoNudge = null;
        const dx = e.clientX - this.rmbPrevX;
        this.targetCameraYaw -= dx * 0.0065;
        this.rmbPrevX = e.clientX;
        return;
      }
      const next = raycastTile(e.clientX, e.clientY);
      if (next?.col !== this.hoveredTile?.col || next?.row !== this.hoveredTile?.row) {
        this.hoveredTile = next;
        this.rebuildHoverOverlay();
      }
    };

    const onPointerLeave = () => {
      if (this.hoveredTile) {
        this.hoveredTile = null;
        this.rebuildHoverOverlay();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (this.destroyed) return;
      if (e.button === 2) {
        this.cameraAutoNudge = null;
        this.isRightDragging = true;
        this.rmbPrevX = e.clientX;
        return;
      }
      if (e.button !== 0 || this.isAnimatingAction || this.engine.outcome !== 'active') return;
      const slot = this.engine.getCurrentTurnSlot();
      if (!slot || slot.team !== 'ally') return;

      const tile = raycastTile(e.clientX, e.clientY);
      if (!tile) return;

      const activeId = this.engine.activeAllyId;
      const clickedUnit = this.engine.getUnitAt(tile.col, tile.row);

      if (this.selectedSkillIndex !== null && activeId) {
        void this.runPlayerSkillSequence(activeId, this.selectedSkillIndex, tile.col, tile.row);
        return;
      }

      if (clickedUnit && clickedUnit.team === 'ally' && !clickedUnit.isTransport && !clickedUnit.actedThisRound) {
        if (this.engine.selectAlly(clickedUnit.id)) {
          this.rebuildTacticalIndicators();
          EventBus.emit('combat:ui-sync', undefined);
          return;
        }
      }

      if (activeId) {
        const mv = this.engine.moveUnit(activeId, tile.col, tile.row);
        if (mv.moved) {
          this.movingUnitIds.add(activeId);
          this.syncAfterEngineMutation();
        }
      }
    };

    const onPointerUp = () => {
      this.isRightDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.targetCameraDist = Math.max(20, Math.min(50, this.targetCameraDist + e.deltaY * 0.025));
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      if (this.destroyed) return;
      const k = e.key.toLowerCase();
      this.keysDown.add(k);
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.cameraAutoNudge = null;
      }
      if (k === 'z' || k === 'home') {
        this.cameraAutoNudge = null;
        const sel = this.engine.activeAllyId ? this.engine.getUnit(this.engine.activeAllyId) : null;
        this.targetCamFocusX = sel ? tileToWorldX(sel.col) : this.arenaCenterX;
        this.targetCamFocusZ = sel ? tileToWorldZ(sel.row) + 0.6 : this.arenaCenterZ + 0.6;
        this.targetCameraYaw = 0;
        this.targetCameraDist = 41.5;
      }
      if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
      if (k === '1') this.selectSkill(0);
      else if (k === '2') this.selectSkill(1);
      else if (k === '3') this.selectSkill(2);
      else if (k === 'tab') {
        e.preventDefault();
        this.cycleNextAlly();
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.triggerEndTurn();
      } else if (k === 'b') {
        this.triggerDropBait();
      } else if (k === 'escape' && this.selectedSkillIndex !== null) {
        this.selectSkill(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.key.toLowerCase());
    };

    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.unsubs.push(
      () => dom.removeEventListener('pointermove', onPointerMove),
      () => dom.removeEventListener('pointerleave', onPointerLeave),
      () => dom.removeEventListener('pointerdown', onPointerDown),
      () => dom.removeEventListener('wheel', onWheel),
      () => dom.removeEventListener('contextmenu', onContextMenu),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp)
    );
  }

  private syncUnitVisualsAndDeaths(releaseHp: boolean): void {
    this.overlayLayerEl.style.display = this.engine.outcome === 'active' ? '' : 'none';
    if (releaseHp && this.engine.outcome !== 'active' && !this.outcomeAudioDispatched) {
      this.outcomeAudioDispatched = true;
      EventBus.emit('combat:battle-ambience', false);
      if (this.engine.outcome === 'victory') EventBus.emit('combat:sfx', 'victory');
      else if (this.engine.outcome === 'defeat') EventBus.emit('combat:sfx', 'defeat');
    }

    for (const u of this.engine.units) {
      const vis = this.unitVisuals.get(u.id);
      if (!vis) continue;
      vis.targetX = tileToWorldX(u.col);
      vis.targetZ = tileToWorldZ(u.row);
      vis.root.rotation.y = u.facingYaw;

      if (releaseHp) {
        vis.displayedHp = u.hp;
      }
      const shownHp = vis.displayedHp;
      vis.hpFillEl.style.width = `${Math.max(0, Math.round((shownHp / u.maxHp) * 100))}%`;

      if (releaseHp && u.hp <= 0 && !vis.deadPlayed) {
        vis.deadPlayed = true;
        vis.deathAgeMs = 0;
        vis.barEl.classList.add('dead');
        const deathPref = u.team === 'enemy' ? ['mob_death', 'death'] : ['death', 'death_dying'];
        if (vis.mixer) {
          let dc: THREE.AnimationAction | undefined;
          for (const k of deathPref) {
            dc = vis.actions.get(k);
            if (dc) break;
          }
          if (dc) {
            dc.reset().setLoop(THREE.LoopOnce, 1);
            dc.clampWhenFinished = true;
            vis.activeAction?.crossFadeTo(dc, 0.08, false);
            dc.play();
            vis.activeAction = dc;
          } else {
            vis.hasDeathClip = false;
            vis.mixer.stopAllAction();
          }
        }
      }

      const badgesHtml = u.statuses.map(renderStatusBadgeHtml).join('');
      if (vis.statusEl.innerHTML !== badgesHtml) vis.statusEl.innerHTML = badgesHtml;
      const showReact = u.team === 'enemy' && this.engine.canUnitFreeStrike(u);
      vis.reactionEl.classList.toggle('hidden', !showReact);
    }
  }

  private async runPlayerSkillSequence(
    actorId: string,
    skillIndex: 0 | 1 | 2,
    targetCol: number,
    targetRow: number
  ): Promise<void> {
    if (this.isAnimatingAction || this.engine.outcome !== 'active') return;
    const prevOutcome = this.engine.outcome;
    const res = this.engine.executeSkill(actorId, skillIndex, targetCol, targetRow);
    if (!res.ok) {
      EventBus.emit('toast:show', { text: res.reason ?? 'Invalid target', tone: 'info' });
      return;
    }

    this.selectedSkillIndex = null;
    this.isAnimatingAction = true;
    try {
      const logsNow = this.engine.logs.slice(this.processedLogCount);
      const hasCombatImpact = logsNow.some(
        (l) =>
          l.type === 'damage' ||
          l.type === 'aoo' ||
          l.type === 'heal' ||
          l.type === 'phase_shift' ||
          l.type === 'enrage' ||
          l.type === 'death' ||
          l.type === 'tell_cancel'
      );

      const casterVis = this.unitVisuals.get(actorId);
      const u = this.engine.getUnit(actorId);
      const skill = u?.specialistId ? SPECIALIST_COMBAT_KITS[u.specialistId].skills[skillIndex] : undefined;
      let clipDurS = 0.72;
      const tx = tileToWorldX(targetCol);
      const tz = tileToWorldZ(targetRow);
      const distM = casterVis ? Math.hypot(tx - casterVis.posX, tz - casterVis.posZ) : 4;
      if (casterVis && u) {
        const dx = tx - casterVis.posX;
        const dz = tz - casterVis.posZ;
        if (distM > 0.05) {
          casterVis.root.rotation.y = Math.atan2(dx, dz);
          if (skill && skill.maxRange <= 1 && skill.targetKind !== 'self') {
            casterVis.lungeTimerMs = 260;
            casterVis.lungeDirX = dx / distM;
            casterVis.lungeDirZ = dz / distM;
          }
        }
        const clipPref =
          u.specialistId === 'hunter'
            ? ['attack_bow', 'cast_skill']
            : u.specialistId === 'herbalist' || u.specialistId === 'tinker'
              ? ['cast_skill_spell', 'cast_skill', 'attack_melee']
              : u.specialistId === 'cook'
                ? skill?.id === 'bram_cleaver_sweep'
                  ? ['attack_melee', 'attack_melee_inward_slash', 'attack_melee_combo']
                  : ['cast_skill', 'cast_skill_spell', 'attack_melee']
                : ['attack_melee_combo', 'attack_melee'];
        clipDurS = this.playOneShot(casterVis, clipPref, 0.56);
      }

      if (hasCombatImpact) {
        const timing = getAttackImpactTiming({
          skillId: skill?.id,
          specialistId: u?.specialistId,
          isEnemy: false,
          clipDurationS: clipDurS,
          distanceM: distM,
        });
        // Emit launch SFX only before impactRatio; flesh/metal hit SFX + hit-react + displayedHp wait for impactRatio
        if (skill?.id.startsWith('rowan_')) EventBus.emit('combat:sfx', 'bow_shoot');
        else if (
          skill?.id === 'bram_pitch_flare' ||
          skill?.id.startsWith('oona_') ||
          skill?.id === 'tamsin_flash_powder'
        ) {
          EventBus.emit('combat:sfx', 'magic_cast');
        } else if (skill?.id === 'torin_bulwark') {
          EventBus.emit('combat:sfx', 'shield_block');
        }
        if (timing.isRanged && casterVis && distM > 1.2) {
          (this.projectileMesh.material as THREE.MeshBasicMaterial).color.setHex(
            u?.specialistId === 'herbalist' ? 0x8ad88a : u?.specialistId === 'tinker' ? 0xf2a649 : 0xe9d399
          );
          this.activeProjectile = {
            startX: casterVis.posX,
            startZ: casterVis.posZ,
            endX: tx,
            endZ: tz,
            ageMs: 0,
            durMs: timing.impactDelayMs,
          };
        }
        this.syncUnitVisualsAndDeaths(false);
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
        await this.delayMs(timing.impactDelayMs);
        this.activeProjectile = null;
        this.projectileMesh.visible = false;
        if (this.destroyed) return;
      }

      this.syncAfterEngineMutation();
      if (prevOutcome === 'active' && this.engine.outcome !== 'active') {
        await this.delayMs(140);
      }
    } finally {
      if (!this.destroyed) {
        this.isAnimatingAction = false;
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
        EventBus.emit('combat:ui-sync', undefined);
      }
    }
  }

  private syncAfterEngineMutation(): void {
    this.syncUnitVisualsAndDeaths(true);

    while (this.processedLogCount < this.engine.logs.length) {
      const log = this.engine.logs[this.processedLogCount++];
      this.handleCombatLogFeedback(log);
    }

    this.rebuildTacticalIndicators();
    this.rebuildHoverOverlay();
    EventBus.emit('combat:ui-sync', undefined);
  }

  private spawnImpactParticles(x: number, y: number, z: number): void {
    const arr = this.impactPosAttr.array as Float32Array;
    for (let i = 0; i < 24; i++) {
      arr[i * 3] = x + (Math.random() - 0.5) * 0.25;
      arr[i * 3 + 1] = y + (Math.random() - 0.5) * 0.25;
      arr[i * 3 + 2] = z + (Math.random() - 0.5) * 0.25;
      const ang = (i / 24) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 2.4;
      this.impactVel[i * 3] = Math.cos(ang) * spd;
      this.impactVel[i * 3 + 1] = 1.2 + Math.random() * 2.2;
      this.impactVel[i * 3 + 2] = Math.sin(ang) * spd;
    }
    this.impactPosAttr.needsUpdate = true;
    this.impactAgeMs = 0;
    (this.impactPoints.material as THREE.PointsMaterial).opacity = 0.95;
  }

  private triggerTargetHitReact(vis: ArenaUnitVisual, attackerPos?: { x: number; z: number }, alive = true): void {
    vis.hitFlashTimerMs = 120;
    this.spawnImpactParticles(vis.posX, 1.05, vis.posZ);

    const dx = attackerPos ? vis.posX - attackerPos.x : 0;
    const dz = attackerPos ? vis.posZ - attackerPos.z : 1;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    vis.recoilDirX = dx / len;
    vis.recoilDirZ = dz / len;

    if (alive && vis.hasHitClip) {
      this.playOneShot(vis, ['hit_react_small_form_front', 'hit_react_large_form_front'], 0.35);
    } else if (alive) {
      vis.recoilTimerMs = 180;
      vis.shakeTimerMs = 180;
    }
  }

  private handleCombatLogFeedback(log: CombatLogEvent): void {
    if (log.type === 'move' && log.unitId && log.movePath && log.movePath.length > 0) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) {
        vis.pathQueue.push(...log.movePath.map((s) => ({ x: tileToWorldX(s.col), z: tileToWorldZ(s.row) })));
      }
      return;
    }

    if (log.type === 'enrage' && log.unitId) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) this.spawnFloatingPopup(vis.posX, 2.7, vis.posZ, 'ENRAGED! +15% ATK', 'crit');
      EventBus.emit('combat:sfx', 'monster_roar');
      return;
    }

    if (log.type === 'phase_shift' && log.unitId) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) {
        this.playOneShot(vis, ['mob_roaring'], 0.65);
        vis.hitStopMs = 68;
        this.spawnFloatingPopup(vis.posX, 2.85, vis.posZ, 'PHASE II: CORE EXPOSED! (+20% ATK)', 'crit');
        this.setCameraAutoNudgeToward(vis.posX, vis.posZ, 0.32);
      }
      this.shakeAmp = 0.06;
      EventBus.emit('combat:sfx', 'monster_roar');
      EventBus.emit('toast:show', { text: 'PHASE II: CORE EXPOSED! (+20% ATK · Core Vulnerable +15% Crit)', tone: 'blight' });
      return;
    }

    if (log.type === 'skill' && log.skillId) {
      // Launch SFX already fired at skill start; play sword_hit cleanly at weapon impact frame
      if (
        !log.skillId.startsWith('rowan_') &&
        log.skillId !== 'torin_bulwark' &&
        log.skillId !== 'bram_pitch_flare' &&
        !log.skillId.startsWith('oona_') &&
        log.skillId !== 'tamsin_flash_powder' &&
        !log.skillId.includes('hexer')
      ) {
        EventBus.emit('combat:sfx', 'sword_hit');
      }
      return;
    }

    if ((log.type === 'damage' || log.type === 'aoo' || log.type === 'heal') && log.targetId && log.amount) {
      const target = this.engine.getUnit(log.targetId);
      const attacker = log.unitId ? this.engine.getUnit(log.unitId) : undefined;
      const vis = this.unitVisuals.get(log.targetId);
      if (target && vis) {
        if (log.dotKind) {
          const dotText =
            log.dotKind === 'blighted'
              ? `-${log.amount} BLIGHT`
              : log.dotKind === 'bleed'
                ? `-${log.amount} BLEED`
                : log.dotKind === 'burn'
                  ? `-${log.amount} BURN`
                  : `-${log.amount} SPORE`;
          const dotTone =
            log.dotKind === 'bleed' ? 'dot-bleed' : log.dotKind === 'burn' ? 'dot-burn' : 'dot-blight';
          this.spawnFloatingPopup(vis.posX, 2.1, vis.posZ, dotText, dotTone);
          return;
        }
        if (log.type !== 'heal') {
          const atkVis = log.unitId ? this.unitVisuals.get(log.unitId) : undefined;
          this.triggerTargetHitReact(vis, atkVis ? { x: atkVis.posX, z: atkVis.posZ } : undefined, target.hp > 0);
          if (target.team === 'ally') {
            EventBus.emit('combat:sfx', log.mitigated ? 'shield_block' : 'hit_flesh_player_men');
          } else if (target.isBoss || attacker?.isBoss) {
            EventBus.emit('combat:sfx', 'hit_flesh_boss');
          } else {
            EventBus.emit('combat:sfx', 'hit_flesh_monster');
          }
          const isHeavyHit = Boolean(log.crit || target.isBoss || log.amount >= target.maxHp * 0.25 || target.hp <= 0);
          if (isHeavyHit) {
            const stopMs = log.crit || target.hp <= 0 ? 66 : 55;
            vis.hitStopMs = stopMs;
            if (atkVis) atkVis.hitStopMs = stopMs - 4;
            this.shakeAmp = log.crit ? 0.05 : 0.03;
          }
        } else {
          EventBus.emit('combat:sfx', 'heal_potion');
        }
        const posSuffix = log.positionLabel ? ` ${log.positionLabel}` : '';
        const freeSuffix = log.type === 'aoo' ? ' FREE STRIKE!' : '';
        const label =
          log.type === 'heal'
            ? `+${log.amount} HEAL`
            : log.glancing
              ? `-${log.amount} GLANCING!`
              : `-${log.amount}${freeSuffix}${log.crit ? ' CRIT!' : ''}${posSuffix}`;
        this.spawnFloatingPopup(
          vis.posX,
          2.05,
          vis.posZ,
          label,
          log.type === 'heal'
            ? 'heal'
            : log.glancing
              ? 'glancing'
              : log.crit
                ? 'crit'
                : log.flank
                  ? 'flank'
                  : 'dmg'
        );
      }
    } else if (log.type === 'death' && log.unitId) {
      const dead = this.engine.getUnit(log.unitId);
      if (dead) {
        const deadVis = this.unitVisuals.get(dead.id);
        if (deadVis) {
          deadVis.hitStopMs = 68;
          this.setCameraAutoNudgeToward(deadVis.posX, deadVis.posZ, 0.25);
        }
        EventBus.emit(
          'combat:sfx',
          dead.team === 'ally' ? 'player_die' : dead.isBoss ? 'monster_boss_die' : 'monster_die'
        );
      }
    } else if (log.type === 'vp_hold' && log.unitId) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) this.spawnFloatingPopup(vis.posX, 2.15, vis.posZ, '+1 VP (Hold)', 'heal');
      EventBus.emit('combat:sfx', 'vp_hold');
    } else if (log.type === 'supply') {
      EventBus.emit('combat:sfx', 'heal_potion');
    } else if (log.type === 'bait') {
      EventBus.emit('combat:sfx', 'magic_cast');
    } else if (log.type === 'tell_set' && log.unitId) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) this.playOneShot(vis, ['mob_roaring'], 0.5);
      EventBus.emit('combat:sfx', log.skillId?.includes('hexer') ? 'magic_cast' : 'monster_roar');
    } else if (log.type === 'tell_cancel' && log.targetId) {
      const vis = this.unitVisuals.get(log.targetId);
      if (vis) this.spawnFloatingPopup(vis.posX, 2.3, vis.posZ, 'TELL INTERRUPTED!', 'flank');
    } else if (log.type === 'trap_trigger' && log.col !== undefined && log.row !== undefined) {
      this.spawnFloatingPopup(tileToWorldX(log.col), 1.8, tileToWorldZ(log.row), 'SNARED + STUNNED!', 'crit');
    }
  }

  private spawnFloatingPopup(x: number, y: number, z: number, text: string, tone: string): void {
    const el = document.createElement('div');
    el.className = `combat-float-pop ${tone}`;
    el.textContent = text;
    this.overlayLayerEl.appendChild(el);
    this.popups.push({ el, worldX: x, worldY: y, worldZ: z, ageMs: 0, lifeMs: 1150 });
  }

  private rebuildTacticalIndicators(): void {
    // 1. White BFS Movement Perimeter Outline around reachable tiles
    const slot = this.engine.getCurrentTurnSlot();
    const active = slot?.team === 'ally' && this.engine.activeAllyId ? this.engine.getUnit(this.engine.activeAllyId) : null;
    const bfsPts: number[] = [];

    if (active && !active.movedThisTurn && !this.movingUnitIds.has(active.id) && this.selectedSkillIndex === null && this.engine.outcome === 'active') {
      const reach = this.engine.getReachableTiles(active.id);
      const reachSet = new Set(reach.map((t) => t.row * COMBAT_COLS + t.col));
      reachSet.add(active.row * COMBAT_COLS + active.col);
      const S = COMBAT_TILE_SIZE_M;

      for (const key of reachSet) {
        const c = key % COMBAT_COLS;
        const r = Math.floor(key / COMBAT_COLS);
        const x0 = c * S;
        const x1 = (c + 1) * S;
        const z0 = r * S;
        const z1 = (r + 1) * S;
        if (r === 0 || !reachSet.has((r - 1) * COMBAT_COLS + c)) bfsPts.push(x0, 0, z0, x1, 0, z0);
        if (r === COMBAT_ROWS - 1 || !reachSet.has((r + 1) * COMBAT_COLS + c)) bfsPts.push(x0, 0, z1, x1, 0, z1);
        if (c === 0 || !reachSet.has(r * COMBAT_COLS + (c - 1))) bfsPts.push(x0, 0, z0, x0, 0, z1);
        if (c === COMBAT_COLS - 1 || !reachSet.has(r * COMBAT_COLS + (c + 1))) bfsPts.push(x1, 0, z0, x1, 0, z1);
      }
    }
    this.bfsOutlineLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(bfsPts, 3));
    this.bfsOutlineLine.geometry.computeBoundingSphere();

    // 2. Glowing Orange 1-Turn Enemy Tell Tiles
    const dummy = new THREE.Object3D();
    let tellCount = 0;
    for (const u of this.engine.units) {
      if (u.hp <= 0 || !u.pendingTell) continue;
      for (const t of u.pendingTell.tiles) {
        if (tellCount >= 48) break;
        dummy.position.set(tileToWorldX(t.col), 0.04, tileToWorldZ(t.row));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.tellInst.setMatrixAt(tellCount++, dummy.matrix);
      }
    }
    this.tellInst.count = tellCount;
    this.tellInst.instanceMatrix.needsUpdate = true;

    // 3. White Hatched Ally / Crimson Enemy Tile Borders + Active Gold Border
    while (this.unitTileBordersGroup.children.length > 0) {
      const ch = this.unitTileBordersGroup.children.pop()!;
      if ((ch as THREE.LineSegments).geometry) (ch as THREE.LineSegments).geometry.dispose();
    }
    const allyPts: number[] = [];
    const enemyPts: number[] = [];
    const activePts: number[] = [];
    const S = COMBAT_TILE_SIZE_M;
    const pad = 0.09;

    const addBoxPts = (arr: number[], c: number, r: number, hatch: boolean) => {
      const x0 = c * S + pad;
      const x1 = (c + 1) * S - pad;
      const z0 = r * S + pad;
      const z1 = (r + 1) * S - pad;
      arr.push(x0, 0.03, z0, x1, 0.03, z0, x1, 0.03, z0, x1, 0.03, z1, x1, 0.03, z1, x0, 0.03, z1, x0, 0.03, z1, x0, 0.03, z0);
      if (hatch) {
        arr.push(x0, 0.03, z0 + 0.35, x0 + 0.35, 0.03, z0);
        arr.push(x1 - 0.35, 0.03, z1, x1, 0.03, z1 - 0.35);
      }
    };

    for (const u of this.engine.units) {
      if (u.hp <= 0 || this.movingUnitIds.has(u.id)) continue;
      if (active && u.id === active.id) addBoxPts(activePts, u.col, u.row, true);
      else if (u.team === 'ally') addBoxPts(allyPts, u.col, u.row, true);
      else addBoxPts(enemyPts, u.col, u.row, false);
    }

    const pushLineSeg = (pts: number[], hex: number) => {
      if (pts.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const m = new THREE.LineBasicMaterial({ color: hex });
      this.localMaterials.push(m);
      this.unitTileBordersGroup.add(new THREE.LineSegments(g, m));
    };
    pushLineSeg(allyPts, 0xd8ccb4);
    pushLineSeg(enemyPts, 0xd94343);
    pushLineSeg(activePts, 0xf2b144);

    // 4. Shrapnel Trap & Mire Spittle Hazard Discs
    while (this.trapMarkersGroup.children.length > 0) {
      const ch = this.trapMarkersGroup.children.pop()!;
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
    }
    for (const t of this.engine.traps) {
      const ring = new THREE.RingGeometry(0.45, 0.65, 16);
      ring.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xf0a848, side: THREE.DoubleSide });
      this.localMaterials.push(mat);
      const m = new THREE.Mesh(ring, mat);
      m.position.set(tileToWorldX(t.col), 0.04, tileToWorldZ(t.row));
      this.trapMarkersGroup.add(m);
    }
    for (const h of this.engine.hazards) {
      const disc = new THREE.CircleGeometry(0.75, 14);
      disc.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0x8642b8, transparent: true, opacity: 0.48 });
      this.localMaterials.push(mat);
      const m = new THREE.Mesh(disc, mat);
      m.position.set(tileToWorldX(h.col), 0.035, tileToWorldZ(h.row));
      this.trapMarkersGroup.add(m);
    }
  }

  private clearPreviewBadges(): void {
    for (const b of this.previewBadges) b.el.remove();
    this.previewBadges = [];
  }

  private pushHoverBadgeAtWorld(x: number, y: number, z: number, text: string, cls: string): void {
    const el = document.createElement('div');
    el.className = `combat-preview-badge ${cls}`;
    el.textContent = text;
    this.overlayLayerEl.appendChild(el);
    this.previewBadges.push({ el, worldX: x, worldY: y, worldZ: z });
    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    el.style.left = `${Math.round((v.x * 0.5 + 0.5) * w)}px`;
    el.style.top = `${Math.round((-v.y * 0.5 + 0.5) * h)}px`;
  }

  private rebuildHoverOverlay(): void {
    this.clearPreviewBadges();
    const slot = this.engine.getCurrentTurnSlot();
    const active = slot?.team === 'ally' && this.engine.activeAllyId ? this.engine.getUnit(this.engine.activeAllyId) : null;
    const h = this.hoveredTile;

    const pathPts: number[] = [];
    const hoverPts: number[] = [];
    const redTris: number[] = [];
    const goldTris: number[] = [];
    const grayPts: number[] = [];
    let aoeCount = 0;
    this.targetRingCoords = [];
    const ringDummy = new THREE.Object3D();
    const colScratch = new THREE.Color();

    const addDashedArc = (arr: number[], x0: number, z0: number, x1: number, z1: number, peakH = 0.9) => {
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        arr.push(
          x0 + (x1 - x0) * t0,
          0.35 + Math.sin(t0 * Math.PI) * peakH,
          z0 + (z1 - z0) * t0,
          x0 + (x1 - x0) * t1,
          0.35 + Math.sin(t1 * Math.PI) * peakH,
          z0 + (z1 - z0) * t1
        );
      }
    };

    const appendCurvedRibbon = (
      verts: number[],
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      peakH = 1.25,
      halfWidth = 0.095
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const nx = (-dz / len) * halfWidth;
      const nz = (dx / len) * halfWidth;
      const segs = 12;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const ax = x0 + dx * t0;
        const ay = 0.35 + Math.sin(t0 * Math.PI) * peakH;
        const az = z0 + dz * t0;
        const bx = x0 + dx * t1;
        const by = 0.35 + Math.sin(t1 * Math.PI) * peakH;
        const bz = z0 + dz * t1;

        verts.push(
          ax - nx, ay, az - nz,
          ax + nx, ay, az + nz,
          bx + nx, by, bz + nz,
          ax - nx, ay, az - nz,
          bx + nx, by, bz + nz,
          bx - nx, by, bz - nz
        );
      }
    };

    const emitPreviewFromTile = (fromCol: number, fromRow: number, skillIdx: 0 | 1 | 2) => {
      const fx = tileToWorldX(fromCol);
      const fz = tileToWorldZ(fromRow);
      const entries = this.engine.evaluateTargetPreviewFrom(active!.id, fromCol, fromRow, skillIdx);
      for (const ent of entries) {
        const tx = tileToWorldX(ent.col);
        const tz = tileToWorldZ(ent.row);
        const targetEnemy = this.engine.getUnit(ent.enemyId);
        if (ent.status === 'flank') {
          appendCurvedRibbon(goldTris, fx, fz, tx, tz, 1.35, 0.105);
          this.pushHoverBadgeAtWorld(
            tx,
            targetEnemy?.isBoss ? 3.85 : 3.25,
            tz,
            ent.positionLabel ?? 'BACKSTAB +25%',
            'flank'
          );
        } else if (ent.status === 'in_range') {
          appendCurvedRibbon(redTris, fx, fz, tx, tz, 1.15, 0.095);
        } else {
          addDashedArc(grayPts, fx, fz, tx, tz, 0.9);
        }
        if ((ent.status === 'flank' || ent.status === 'in_range') && this.targetRingCoords.length < 8) {
          const hex = ent.status === 'flank' ? 0xf5be41 : 0xef4444;
          const idx = this.targetRingCoords.length;
          this.targetRingCoords.push({ x: tx, z: tz, colorHex: hex });
          ringDummy.position.set(tx, 0.06, tz);
          ringDummy.scale.setScalar(1);
          ringDummy.updateMatrix();
          this.targetRingInst.setMatrixAt(idx, ringDummy.matrix);
          colScratch.setHex(hex);
          this.targetRingInst.setColorAt(idx, colScratch);
        }
      }
    };

    if (active && h && this.engine.outcome === 'active' && slot?.team === 'ally') {
      const S = COMBAT_TILE_SIZE_M;
      const hx0 = h.col * S + 0.06;
      const hx1 = (h.col + 1) * S - 0.06;
      const hz0 = h.row * S + 0.06;
      const hz1 = (h.row + 1) * S - 0.06;
      hoverPts.push(hx0, 0, hz0, hx1, 0, hz0, hx1, 0, hz0, hx1, 0, hz1, hx1, 0, hz1, hx0, 0, hz1, hx0, 0, hz1, hx0, 0, hz0);

      if (this.selectedSkillIndex !== null) {
        const chk = this.engine.canUseSkillOn(active.id, this.selectedSkillIndex, h.col, h.row);
        if (chk.ok && active.specialistId) {
          const skill = SPECIALIST_COMBAT_KITS[active.specialistId].skills[this.selectedSkillIndex];
          const tiles = this.engine.getSkillAoETiles(active, skill, h.col, h.row);
          const dummy = new THREE.Object3D();
          for (const t of tiles) {
            if (aoeCount >= 24) break;
            dummy.position.set(tileToWorldX(t.col), 0.045, tileToWorldZ(t.row));
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            this.aoeInst.setMatrixAt(aoeCount++, dummy.matrix);
          }
        }
        emitPreviewFromTile(active.col, active.row, this.selectedSkillIndex);
      } else if (!active.movedThisTurn && !this.movingUnitIds.has(active.id)) {
        // Micro-Guardrail #2: preview arcs ONLY when hovering an unoccupied reachable tile
        const occ = this.engine.getUnitAt(h.col, h.row);
        if (!occ) {
          const mp = this.engine.getMovePath(active.id, h.col, h.row);
          if (mp && mp.path.length > 0) {
            pathPts.push(tileToWorldX(active.col), 0, tileToWorldZ(active.row));
            for (const step of mp.path) {
              pathPts.push(tileToWorldX(step.col), 0, tileToWorldZ(step.row));
            }
            (this.pathLine.material as THREE.LineBasicMaterial).color.setHex(mp.triggersAoO ? 0xeb4b4b : 0xf0a848);
            if (mp.triggersAoO) {
              this.pushHoverBadgeAtWorld(tileToWorldX(h.col), 1.65, tileToWorldZ(h.row), 'FREE STRIKE!', 'aoo');
            }
            emitPreviewFromTile(h.col, h.row, 0);
          }
        }
      }
    }

    this.hoverTileLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(hoverPts, 3));
    this.hoverTileLine.geometry.computeBoundingSphere();

    this.pathLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pathPts, 3));
    this.pathLine.geometry.computeBoundingSphere();

    this.targetArcRed.geometry.setAttribute('position', new THREE.Float32BufferAttribute(redTris, 3));
    this.targetArcRed.geometry.computeBoundingSphere();

    this.targetArcGold.geometry.setAttribute('position', new THREE.Float32BufferAttribute(goldTris, 3));
    this.targetArcGold.geometry.computeBoundingSphere();

    this.targetArcGray.geometry.setAttribute('position', new THREE.Float32BufferAttribute(grayPts, 3));
    this.targetArcGray.geometry.computeBoundingSphere();
    if (grayPts.length > 0) this.targetArcGray.computeLineDistances();

    this.targetRingInst.count = this.targetRingCoords.length;
    this.targetRingInst.instanceMatrix.needsUpdate = true;
    if (this.targetRingInst.instanceColor) this.targetRingInst.instanceColor.needsUpdate = true;

    this.aoeInst.count = aoeCount;
    this.aoeInst.instanceMatrix.needsUpdate = true;
  }

  public animateFrame(rawDeltaMs: number): void {
    if (this.destroyed) return;
    const dt = Math.min(rawDeltaMs, 50) / 1000;
    if (this.combatWaterObj) {
      this.combatWaterObj.material.uniforms.uTime.value += dt;
    }

    if (this.activeProjectile) {
      this.activeProjectile.ageMs += rawDeltaMs;
      const p = Math.max(0, Math.min(1, this.activeProjectile.ageMs / Math.max(1, this.activeProjectile.durMs)));
      const px = this.activeProjectile.startX + (this.activeProjectile.endX - this.activeProjectile.startX) * p;
      const pz = this.activeProjectile.startZ + (this.activeProjectile.endZ - this.activeProjectile.startZ) * p;
      const arcY = 1.15 + Math.sin(p * Math.PI) * 0.85;
      this.projectileMesh.position.set(px, arcY, pz);
      this.projectileMesh.visible = true;
    } else if (this.projectileMesh.visible) {
      this.projectileMesh.visible = false;
    }

    // Advance unit interpolations, wolf/fallback topple, and mixers (hitStop pauses ONLY attacker/target mixers!)
    {
      let sIdx = 0;
      let arrivalCleared = false;
      const dummy = new THREE.Object3D();
      for (const u of this.engine.units) {
        const vis = this.unitVisuals.get(u.id);
        if (!vis) continue;
        const unitPaused = vis.hitStopMs > 0;
        if (unitPaused) {
          vis.hitStopMs = Math.max(0, vis.hitStopMs - rawDeltaMs);
        }
        const wp = vis.pathQueue[0] ?? { x: vis.targetX, z: vis.targetZ };
        const dx = wp.x - vis.posX;
        const dz = wp.z - vis.posZ;
        const dist = Math.hypot(dx, dz);
        let yPos = 0;
        if (dist > 0.04) {
          const step = Math.min(dist, dt * 8.5);
          vis.posX += (dx / dist) * step;
          vis.posZ += (dz / dist) * step;
          vis.root.rotation.y = Math.atan2(dx, dz);
        } else {
          vis.posX = wp.x;
          vis.posZ = wp.z;
          if (vis.pathQueue.length > 0) vis.pathQueue.shift();
          if (vis.pathQueue.length === 0 && this.movingUnitIds.has(u.id) && !this.isAnimatingAction) {
            this.movingUnitIds.delete(u.id);
            arrivalCleared = true;
          }
        }

        if (u.hp <= 0) {
          vis.deathAgeMs += rawDeltaMs;
          if (!vis.hasDeathClip) {
            const toppleT = Math.min(1, vis.deathAgeMs / 450);
            vis.root.rotation.z = toppleT * (Math.PI / 2);
            if (vis.deathAgeMs > 1500) {
              const sinkT = Math.min(1, (vis.deathAgeMs - 1500) / 700);
              yPos = -sinkT * 0.85;
              if (sinkT >= 1) vis.root.visible = false;
            }
          } else if (u.rigId === 'wolf' && vis.deathAgeMs > 1800) {
            const sinkT = Math.min(1, (vis.deathAgeMs - 1800) / 700);
            yPos = -sinkT * 0.65;
            if (sinkT >= 1) vis.root.visible = false;
          }
        }
        const baseFootY = vis.poolEntry?.baseFootY ?? 0;
        vis.root.position.set(vis.posX, yPos + baseFootY, vis.posZ);
        if (vis.lungeTimerMs > 0) {
          vis.lungeTimerMs = Math.max(0, vis.lungeTimerMs - rawDeltaMs);
          const lp = 1 - vis.lungeTimerMs / 260;
          const lungeAmt = Math.sin(lp * Math.PI) * 0.38;
          vis.root.position.x += vis.lungeDirX * lungeAmt;
          vis.root.position.z += vis.lungeDirZ * lungeAmt;
        }
        if (vis.recoilTimerMs > 0) {
          vis.recoilTimerMs = Math.max(0, vis.recoilTimerMs - rawDeltaMs);
          const p = vis.recoilTimerMs / 180;
          const rec = Math.sin(p * Math.PI) * 0.25;
          const sh = vis.shakeTimerMs > 0 ? Math.sin(vis.shakeTimerMs * 0.12) * 0.08 * p : 0;
          vis.shakeTimerMs = Math.max(0, vis.shakeTimerMs - rawDeltaMs);
          vis.root.position.x += vis.recoilDirX * rec - vis.recoilDirZ * sh;
          vis.root.position.z += vis.recoilDirZ * rec + vis.recoilDirX * sh;
        }
        if (vis.hitFlashTimerMs > 0) {
          vis.hitFlashTimerMs = Math.max(0, vis.hitFlashTimerMs - rawDeltaMs);
          const flash = vis.hitFlashTimerMs > 0 ? (vis.hitFlashTimerMs / 120) * 0.85 : 0;
          for (const em of vis.emissiveMats) {
            em.emissive.setHex(0xff3b2f);
            em.emissiveIntensity = flash;
          }
        }

        vis.mixer?.update(unitPaused ? 0 : dt);
        if (u.hp > 0 && vis.idleAction && (!vis.activeAction || !vis.activeAction.isRunning() || vis.activeAction.getEffectiveWeight() < 0.25)) {
          vis.idleAction.setLoop(THREE.LoopRepeat, Infinity);
          vis.idleAction.stopFading();
          vis.idleAction.enabled = true;
          vis.idleAction.paused = false;
          vis.idleAction.setEffectiveTimeScale(1);
          vis.idleAction.setEffectiveWeight(1);
          vis.idleAction.play();
          vis.activeAction = vis.idleAction;
          vis.mixer?.update(0.016);
        }

        if (u.hp > 0 && sIdx < 20) {
          dummy.position.set(vis.posX, 0.02, vis.posZ);
          dummy.scale.setScalar(u.isBoss ? 1.55 : u.isTransport ? 1.45 : 1.0);
          dummy.updateMatrix();
          this.shadowInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
      if (arrivalCleared) {
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
      }
      this.shadowInst.count = sIdx;
      this.shadowInst.instanceMatrix.needsUpdate = true;

      if (this.targetRingCoords.length > 0) {
        const pulse = 0.94 + Math.sin(performance.now() * 0.009) * 0.09;
        this.targetRingMat.opacity = 0.72 + Math.sin(performance.now() * 0.009) * 0.24;
        for (let i = 0; i < this.targetRingCoords.length; i++) {
          const rc = this.targetRingCoords[i];
          dummy.position.set(rc.x, 0.06, rc.z);
          dummy.scale.setScalar(pulse);
          dummy.updateMatrix();
          this.targetRingInst.setMatrixAt(i, dummy.matrix);
        }
        this.targetRingInst.instanceMatrix.needsUpdate = true;
      }

      // Impact particle burst step
      if (this.impactAgeMs < 360) {
        this.impactAgeMs += rawDeltaMs;
        const arr = this.impactPosAttr.array as Float32Array;
        for (let i = 0; i < 24; i++) {
          arr[i * 3] += this.impactVel[i * 3] * dt;
          arr[i * 3 + 1] += this.impactVel[i * 3 + 1] * dt;
          arr[i * 3 + 2] += this.impactVel[i * 3 + 2] * dt;
          this.impactVel[i * 3 + 1] -= 7.5 * dt;
        }
        this.impactPosAttr.needsUpdate = true;
        (this.impactPoints.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - this.impactAgeMs / 360);
      }

      // Subtle turn-change camera nudge (yields cleanly on player input)
      const slot = this.engine.getCurrentTurnSlot();
      const focusKey =
        slot?.team === 'enemy'
          ? `e:${slot.enemyId}`
          : slot?.team === 'ally'
            ? `a:${this.engine.activeAllyId ?? ''}:${this.engine.round}`
            : '';
      if (focusKey && focusKey !== this.lastTurnNudgeKey) {
        this.lastTurnNudgeKey = focusKey;
        const focusUnitId = slot?.team === 'enemy' ? slot.enemyId : this.engine.activeAllyId;
        const focusUnit = focusUnitId ? this.engine.getUnit(focusUnitId) : undefined;
        if (focusUnit && focusUnit.hp > 0) {
          this.setCameraAutoNudgeToward(tileToWorldX(focusUnit.col), tileToWorldZ(focusUnit.row), 0.28);
        }
      }

      // Pure-Engine Async Enemy Turn Runner (Hold displayedHp until impact frame)
      if (this.engine.outcome === 'active' && slot && slot.team === 'enemy' && !this.isAnimatingAction) {
        void this.runEnemyTurnSequence(slot.enemyId ?? '');
      }
    }

    this.updateCamera(dt);
    this.projectUnitOverlay(rawDeltaMs);
    this.renderer.render(this.scene, this.camera);
  }

  private delayMs(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  private waitForPathArrival(vis: ArenaUnitVisual, maxWaitMs: number): Promise<void> {
    return new Promise((resolve) => {
      const start = performance.now();
      const check = () => {
        if (this.destroyed) {
          resolve();
          return;
        }
        const atTarget =
          vis.pathQueue.length === 0 && Math.hypot(vis.targetX - vis.posX, vis.targetZ - vis.posZ) < 0.08;
        if (atTarget || performance.now() - start >= maxWaitMs) {
          resolve();
          return;
        }
        window.setTimeout(check, 24);
      };
      check();
    });
  }

  private async runEnemyTurnSequence(enemyId: string): Promise<void> {
    this.isAnimatingAction = true;
    EventBus.emit('combat:ui-sync', undefined);
    try {
      const enemy = this.engine.getUnit(enemyId);
      const enemyVis = enemy ? this.unitVisuals.get(enemy.id) : undefined;
      const logStart = this.engine.logs.length;

      this.engine.executeEnemyTurn(enemyId);
      const newLogs = this.engine.logs.slice(logStart);
      this.processedLogCount = this.engine.logs.length;

      // Sync statuses/overwatch & path targets WITHOUT dropping pre-attack displayedHp yet
      this.syncUnitVisualsAndDeaths(false);

      const moveLogs = newLogs.filter((l) => l.type === 'move');
      const combatLogs = newLogs.filter((l) => l.type !== 'move');

      // Step 1: Animate movement to adjacent tile and await arrival
      for (const ml of moveLogs) {
        this.handleCombatLogFeedback(ml);
      }
      if (enemyVis && moveLogs.length > 0 && enemy && enemy.hp > 0) {
        this.movingUnitIds.add(enemy.id);
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
        const walkAct = enemyVis.actions.get('walk') ?? enemyVis.actions.get('run');
        if (walkAct && enemyVis.activeAction !== walkAct) {
          walkAct.reset().setLoop(THREE.LoopRepeat, Infinity);
          enemyVis.activeAction?.crossFadeTo(walkAct, 0.08, false);
          walkAct.play();
          enemyVis.activeAction = walkAct;
        }
        await this.waitForPathArrival(enemyVis, 1500);
        if (this.destroyed) return;
        this.movingUnitIds.delete(enemy.id);
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
        if (enemyVis.idleAction && enemyVis.activeAction !== enemyVis.idleAction) {
          enemyVis.idleAction.reset().crossFadeFrom(enemyVis.activeAction ?? enemyVis.idleAction, 0.1, false).play();
          enemyVis.activeAction = enemyVis.idleAction;
        }
      }

      // Step 2: Face target & start attack swing, wait for exact impactRatio frame
      const hitLog = combatLogs.find((l) => l.type === 'damage' || l.type === 'aoo' || l.type === 'tell_detonate');
      if (enemyVis && enemy && enemy.hp > 0 && hitLog) {
        const tgtVis = hitLog.targetId ? this.unitVisuals.get(hitLog.targetId) : undefined;
        const distM = tgtVis ? Math.hypot(tgtVis.posX - enemyVis.posX, tgtVis.posZ - enemyVis.posZ) : 2.5;
        if (tgtVis) {
          enemyVis.root.rotation.y = Math.atan2(tgtVis.posX - enemyVis.posX, tgtVis.posZ - enemyVis.posZ);
        }
        const clipDurS = this.playOneShot(enemyVis, ['mob_swiping_attack', 'mob_punch', 'attack', 'mob_roaring'], 0.56);
        const enemyTiming = getAttackImpactTiming({
          isEnemy: true,
          monsterKind: enemy.monsterKind,
          clipDurationS: clipDurS,
          distanceM: distM,
        });
        await this.delayMs(enemyTiming.impactDelayMs);
        if (this.destroyed) return;
      }

      // Step 3: Impact frame resolves — release displayedHp, popups, SFX & recoil
      this.syncUnitVisualsAndDeaths(true);
      for (const cl of combatLogs) {
        if (cl.type === 'status' && cl.text.includes('OVERWATCH') && cl.unitId) {
          const ov = this.unitVisuals.get(cl.unitId);
          if (ov) this.spawnFloatingPopup(ov.posX, 2.35, ov.posZ, 'OVERWATCH', 'flank');
          continue;
        }
        this.handleCombatLogFeedback(cl);
      }
      EventBus.emit('combat:ui-sync', undefined);

      await this.delayMs(240);
    } finally {
      if (!this.destroyed) {
        this.syncUnitVisualsAndDeaths(true);
        this.isAnimatingAction = false;
        this.rebuildTacticalIndicators();
        this.rebuildHoverOverlay();
        EventBus.emit('combat:ui-sync', undefined);
      }
    }
  }

  private updateCamera(dt: number): void {
    // Free W/A/S/D panning + Q/E orbit + RMB drag orbit ([I] is Supply!)
    let rawRight = 0;
    let rawFwd = 0;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) rawRight -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) rawRight += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) rawFwd += 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) rawFwd -= 1;
    if (this.keysDown.has('q')) this.targetCameraYaw -= 1.85 * dt;
    if (this.keysDown.has('e')) this.targetCameraYaw += 1.85 * dt;

    if (rawRight !== 0 || rawFwd !== 0) {
      this.cameraAutoNudge = null;
      const len = Math.hypot(rawRight, rawFwd);
      rawRight /= len;
      rawFwd /= len;
      const cosY = Math.cos(this.cameraYaw);
      const sinY = Math.sin(this.cameraYaw);
      const panSpd = 14.0 * dt;
      this.targetCamFocusX = Math.max(
        2,
        Math.min(COMBAT_COLS * COMBAT_TILE_SIZE_M - 2, this.targetCamFocusX + (rawRight * cosY - rawFwd * sinY) * panSpd)
      );
      this.targetCamFocusZ = Math.max(
        1,
        Math.min(COMBAT_ROWS * COMBAT_TILE_SIZE_M - 1, this.targetCamFocusZ + (-rawRight * sinY - rawFwd * cosY) * panSpd)
      );
    } else if (this.cameraAutoNudge && !this.isRightDragging && !this.keysDown.has('q') && !this.keysDown.has('e')) {
      const nudgeA = Math.min(1, dt * 3.5);
      this.targetCamFocusX += (this.cameraAutoNudge.x - this.targetCamFocusX) * nudgeA;
      this.targetCamFocusZ += (this.cameraAutoNudge.z - this.targetCamFocusZ) * nudgeA;
      if (
        Math.hypot(this.cameraAutoNudge.x - this.targetCamFocusX, this.cameraAutoNudge.z - this.targetCamFocusZ) < 0.15
      ) {
        this.cameraAutoNudge = null;
      }
    }

    const lerpA = Math.min(1, Math.max(0.25, dt * 10));
    this.camFocusX += (this.targetCamFocusX - this.camFocusX) * lerpA;
    this.camFocusZ += (this.targetCamFocusZ - this.camFocusZ) * lerpA;
    this.cameraYaw += (this.targetCameraYaw - this.cameraYaw) * lerpA;
    this.cameraDist += (this.targetCameraDist - this.cameraDist) * lerpA;

    const pitchRad = (45 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.cameraDist;
    const horiz = Math.cos(pitchRad) * this.cameraDist;
    const shakeX = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp : 0;
    const shakeZ = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp : 0;
    this.shakeAmp *= Math.max(0, 1 - dt * 12);

    this.camera.position.set(
      this.camFocusX + Math.sin(this.cameraYaw) * horiz + shakeX,
      offY,
      this.camFocusZ + Math.cos(this.cameraYaw) * horiz + shakeZ
    );
    this.camera.lookAt(this.camFocusX, 0.8, this.camFocusZ);
  }

  private projectUnitOverlay(rawDeltaMs: number): void {
    if (this.engine.outcome !== 'active') {
      if (this.overlayLayerEl.style.display !== 'none') this.overlayLayerEl.style.display = 'none';
      return;
    }
    if (this.overlayLayerEl.style.display !== '') this.overlayLayerEl.style.display = '';

    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;
    const v = new THREE.Vector3();

    const placed: Array<{ barEl: HTMLElement; sx: number; sy: number }> = [];
    for (const u of this.engine.units) {
      const vis = this.unitVisuals.get(u.id);
      if (!vis) continue;
      if (u.hp <= 0) {
        vis.barEl.style.display = 'none';
        continue;
      }
      v.set(vis.posX, u.monsterKind === 'boss_mutant' ? 3.55 : u.isBoss ? 2.85 : 2.1, vis.posZ).project(this.camera);
      if (v.z > 1) {
        vis.barEl.style.display = 'none';
        continue;
      }
      const sx = Math.round((v.x * 0.5 + 0.5) * w);
      const sy = Math.max(118, Math.round((-v.y * 0.5 + 0.5) * h));
      placed.push({ barEl: vis.barEl, sx, sy });
    }

    // Overlap nudge pass: push colliding horizontal labels apart vertically while staying safely below top HUD
    placed.sort((a, b) => a.sy - b.sy);
    for (let i = 0; i < placed.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(placed[i].sx - placed[j].sx) < 92 && Math.abs(placed[i].sy - placed[j].sy) < 22) {
          placed[i].sy = placed[j].sy - 22 >= 118 ? placed[j].sy - 22 : placed[j].sy + 22;
        }
      }
      placed[i].barEl.style.display = 'flex';
      placed[i].barEl.style.left = `${placed[i].sx}px`;
      placed[i].barEl.style.top = `${placed[i].sy}px`;
    }

    for (const pb of this.previewBadges) {
      v.set(pb.worldX, pb.worldY, pb.worldZ).project(this.camera);
      pb.el.style.left = `${Math.round((v.x * 0.5 + 0.5) * w)}px`;
      pb.el.style.top = `${Math.round((-v.y * 0.5 + 0.5) * h)}px`;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.ageMs += rawDeltaMs;
      if (p.ageMs >= p.lifeMs) {
        p.el.remove();
        this.popups.splice(i, 1);
        continue;
      }
      const prog = p.ageMs / p.lifeMs;
      v.set(p.worldX, p.worldY + prog * 1.4, p.worldZ).project(this.camera);
      p.el.style.left = `${Math.round((v.x * 0.5 + 0.5) * w)}px`;
      p.el.style.top = `${Math.round((-v.y * 0.5 + 0.5) * h)}px`;
      p.el.style.opacity = String(Math.max(0, 1 - Math.max(0, prog - 0.55) / 0.45));
    }
  }

  public onResize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    EventBus.emit('combat:battle-ambience', false);
    this.clearPreviewBadges();
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];

    for (const vis of this.unitVisuals.values()) {
      vis.mixer?.stopAllAction();
      this.scene.remove(vis.root);
      if (vis.poolEntry) {
        for (const em of vis.emissiveMats) {
          em.emissive.setHex(0x000000);
          em.emissiveIntensity = 0;
        }
        vis.root.visible = false;
        vis.root.rotation.set(0, 0, 0);
        vis.poolEntry.inUse = false;
      }
      vis.barEl.remove();
    }
    this.unitVisuals.clear();

    for (const p of this.popups) p.el.remove();
    this.popups = [];
    this.overlayLayerEl.remove();

    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry && this.localGeometries.includes(m.geometry)) {
        m.geometry.dispose();
      }
    });
    for (const g of this.localGeometries) g.dispose();
    for (const m of this.localMaterials) m.dispose();
    for (const t of this.localTextures) t.dispose();
    this.combatWaterObj?.dispose();
    this.combatWaterObj = null;
    this.localGeometries = [];
    this.localMaterials = [];
    this.localTextures = [];
  }
}
