import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AudioManager } from '../core/AudioManager.ts';
import {
  ASHENFORD_FACILITIES,
  ASHENFORD_HOUSES,
  ASHENFORD_PLATEAU_Y,
  getAshenfordHoverLabel,
  isInsideAshenfordFootprint,
  WELL_POS,
} from '../core/ashenfordLayout.ts';
import { BarkSystem, shouldTriggerLowSupplyBark } from '../core/BarkSystem.ts';
import { applyCampRecoveryAndDawn } from '../core/CampSystem.ts';
import { CombatEngine, type CombatArenaType, type CombatBiomeContext } from '../core/CombatEngine.ts';
import { isQaHotkeyAllowed } from '../core/EpilogueSystem.ts';
import { EventBus, type FacilityBadgeScreenItem } from '../core/EventBus.ts';
import {
  DEFAULT_PATROL_LEASH_M,
  isInsideWaystationSanctuary,
  PURSUIT_SQUAD_LEASH_M,
  shouldBreakPatrolPursuit,
  type ActivePatrolRecord,
} from '../core/MonsterSpawner.ts';
import { findWorldPath, type WorldPathResult, type WorldPoint } from '../core/Pathfinder.ts';
import { RECRUIT_DEFS, RECRUIT_IDS, type RecruitDefinition, type RecruitId } from '../core/RecruitmentSystem.ts';
import { bindMixamoClips, createWorldGltfLoader, getCrewIdleClipOrder, resolveMixamoClip } from '../core/WorldAssetLoader.ts';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CAPITAL_BARRICADE_POS,
  CAPITAL_SIGNPOST_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  evalBridgeDeckY,
  GATE_POS,
  getMainRoadPolylines,
  SKIRT_SIZE,
  START_POS,
  SWAMP_BASIN_CENTER,
  SWAMP_WATER_LEVEL,
  WATER_LEVEL,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WEST_BRIDGE_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  Z2_BRIDGE_POS,
  ZONE_1_MIN_Z,
  ZONE_2_MIN_Z,
  type BlightLairDef,
  type MonsterArchetype,
  type MonsterSpawnDef,
  type PoiDef,
  type WildlifeSpawnDef,
  type WorldMap,
} from '../core/WorldMap.ts';
import type { SavePayloadV1 } from '../core/SaveManager.ts';
import { computeTimeLightingParams } from '../core/TimeSystem.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { buildEnemySquadForEncounter, HOMEWARD_PURSUIT_SQUADS, MONSTER_PROFILES, type HomewardPursuitDef } from '../data/combatData.ts';
import { type BarkTrigger } from '../data/barks53Data.ts';
import { SPECIALISTS, type SpecialistId } from '../data/specialists.ts';
import { BASE_MOVE_SPEED_MPS, computeTerrainRates, SPRINT_SPEED_MULT, TERRAIN_CATALOG, type TerrainType } from '../data/terrain.ts';
import { CombatScene, disposeCombatCache, prewarmCombatCache, type CombatAssetPool } from './CombatScene.ts';
import {
  createCliffRockMaterial,
  createOrganicBlightSinkPool,
  createOrganicStainCluster,
  createOrganicStainTexture,
  EcologicalInstanceCollector,
  GATE57_MODEL_KEYS,
  GATE57_NATURE_KEYS,
  placeCanyonCliffCluster,
  tintStaticRootClone,
  type Gate57ModelKey,
  type Gate57NatureKey,
  type OrganicBlightSinkPool,
} from './Gate57WorldSubstrate.ts';
import { applyFogOfWar, FogOfWarController, FOW_HEIGHT, FOW_WIDTH } from './FogOfWar.ts';
import {
  applyIdempotentWeathering,
  applyWindSway,
  calibrateDarkWoodTemplate,
  createInstancedAsset,
  mergeStaticByMaterial,
  optimizeSkinnedTemplate,
  prepareMatteMaterials,
  type WindUniforms,
} from './InstancedHelper.ts';
import { buildAshenfordFortress, type FacilityAnchor, type VillageFacilityId, type VillageSlotHandle } from './VillageBuilder.ts';
import {
  createBeerLambertWater,
  createSwampWaterPool,
  type RiverWaterObject,
  type SwampWaterObject,
  type WaterObstaclePoint,
} from './WaterShader.ts';
import {
  buildSpatialFoliageCells,
  createCattailClumpGeometry,
  createRiverReedClusterGeometry,
  createWetlandFoliageMaterial,
  createWetlandGrassTuftGeometry,
  createWoodlandGrassClumpGeometry,
} from './WetlandFoliage.ts';
import {
  BASE_FOG_D50_M,
  CARAVAN_FORWARD_LOOK_RATIO,
  computeFogDensityFromD50,
  computeOverworldPitchDeg,
  DEFAULT_ZOOM_DIST,
  GFX_PROFILES,
  MAX_ZOOM_DIST,
  MIN_ZOOM_DIST,
  OVERWORLD_CAMERA_FAR,
  OVERWORLD_CAMERA_NEAR,
  OVERWORLD_FOV_DEG,
  SKY_DOME_RADIUS,
} from './GraphicsProfile.ts';

function computeRiverWaterObstacles(map: WorldMap): Array<WaterObstaclePoint & { variant: number; scale: number; yaw: number; bankRock: boolean }> {
  const out: Array<WaterObstaclePoint & { variant: number; scale: number; yaw: number; bankRock: boolean }> = [];
  let s = 56109;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const nearBridgeDeck = (x: number, z: number) => {
    for (const b of map.bridges) {
      const loc = map.toBridgeLocal(x, z, b);
      if (Math.abs(loc.across) < 5.2 && Math.abs(loc.along) < b.halfLength + 5.6) return true;
    }
    return false;
  };

  // Hero mid-channel & shallows mossy boulders near Broken Bridge & Intact Bridges
  const bridgeClusters: Array<[number, number, number, number]> = [
    // Broken Bridge upstream & downstream rocks visible in Target 01
    [BROKEN_BRIDGE_POS.x - 6.6, -2.2, 1.35, 0],
    [BROKEN_BRIDGE_POS.x + 7.2, 2.5, 1.48, 1],
    [BROKEN_BRIDGE_POS.x + 9.4, -3.4, 1.15, 2],
    [BROKEN_BRIDGE_POS.x - 8.8, 3.6, 1.25, 3],
    // West Intact Bridge shallow boulders
    [WEST_BRIDGE_POS.x - 7.8, 2.6, 1.32, 4],
    [WEST_BRIDGE_POS.x + 8.1, -2.9, 1.22, 5],
    // Z2 Intact Bridge shallow boulders
    [Z2_BRIDGE_POS.x - 7.5, -2.5, 1.30, 0],
    [Z2_BRIDGE_POS.x + 7.8, 2.8, 1.24, 2],
  ];
  for (const [rx, dOff, sc, v] of bridgeClusters) {
    const rFn = rx < 495 && dOff !== undefined && Math.abs(rx - Z2_BRIDGE_POS.x) < 18 ? (x: number) => map.river2CenterZ(x) : (x: number) => map.river1CenterZ(x);
    const rz = rFn(rx) + dOff;
    if (!nearBridgeDeck(rx, rz)) {
      out.push({ x: rx, z: rz, radius: sc * 0.9, variant: v, scale: sc, yaw: rnd() * Math.PI * 2, bankRock: false });
    }
  }

  for (let x = 92; x <= 710; x += 24) {
    const rc = map.river1CenterZ(x);
    for (const side of [-1, 1]) {
      if (rnd() > 0.68) continue;
      const rx = x + (rnd() - 0.5) * 8.0;
      const rz = rc + side * (2.6 + rnd() * 2.1);
      if (nearBridgeDeck(rx, rz)) continue;
      const sc = 0.72 + rnd() * 0.72;
      out.push({ x: rx, z: rz, radius: sc * 0.85, variant: Math.floor(rnd() * 6), scale: sc, yaw: rnd() * Math.PI * 2, bankRock: false });
    }
  }
  for (let x = 135; x <= 675; x += 28) {
    const rc = map.river2CenterZ(x);
    for (const side of [-1, 1]) {
      if (rnd() > 0.64) continue;
      const rx = x + (rnd() - 0.5) * 8.0;
      const rz = rc + side * (2.6 + rnd() * 2.1);
      if (nearBridgeDeck(rx, rz)) continue;
      const sc = 0.74 + rnd() * 0.68;
      out.push({ x: rx, z: rz, radius: sc * 0.85, variant: Math.floor(rnd() * 6), scale: sc, yaw: rnd() * Math.PI * 2, bankRock: false });
    }
  }
  return out;
}

const GATE56B_KEYS = [
  'rock_moss_01',
  'rock_moss_02',
  'rock_moss_03',
  'rock_moss_04',
  'rock_moss_05',
  'rock_moss_06',
  'hero_single_root',
  'ruin_outpost_tower',
  'vking_palisade_braced',
  'vking_palisade_logs',
  'vking_palisade_stakes',
  'md_tent_dark',
  'md_campfire',
  'md_bedroll',
  'md_torch_stand',
  'fp_table_large',
  'fp_workbench_drawers',
  'fp_shelf_bottles',
  'fp_potion_1',
  'fp_potion_2',
  'fp_potion_4',
  'fp_small_bottles',
  'fp_bottle_1',
  'fp_book_stack',
  'fp_stool',
  'fp_chest_wood',
  'fp_pot_1',
  'md_ballista',
  'md_ammo_pile',
] as const;

type Gate56bAssetKey = (typeof GATE56B_KEYS)[number];

export { isQaHotkeyAllowed };

interface AnimatedUnit {
  root: THREE.Object3D;
  shadowIdx: number;
  shadowScale: number;
  mixer: THREE.AnimationMixer;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  runAction?: THREE.AnimationAction | null;
  roarAction?: THREE.AnimationAction | null;
  activeMode: 'idle' | 'walk' | 'run';
  footOffsetY?: number;
  roarCooldownS?: number;
  roarActiveS?: number;
  eyeMeshes?: THREE.Mesh[];
}

interface CullableEntry {
  root: THREE.Object3D;
  shadowIdx: number;
  shadowScale: number;
  mixer: THREE.AnimationMixer;
  visRadius: number;
  animRadius: number;
  requireExplored?: boolean;
  hidden?: boolean;
  eyeMeshes?: THREE.Mesh[];
}

interface PatrolRuntime {
  def: MonsterSpawnDef;
  unit: AnimatedUnit;
  escorts: AnimatedUnit[];
  targetX: number;
  targetZ: number;
  waitMs: number;
}

interface WildlifeRuntime {
  def: WildlifeSpawnDef;
  unit: AnimatedUnit;
  targetX: number;
  targetZ: number;
  waitMs: number;
}

interface LightAnchor {
  pos: THREE.Vector3;
  color: number;
  intensity: number;
  distance: number;
  requireExplored?: boolean;
  nightOnly?: boolean;
}

interface ChunkBox {
  obj: THREE.Object3D;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface NatureMacroChunk {
  obj: THREE.Group;
  decorGroup: THREE.Group;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  treeCount: number;
  treePositions: Array<{ x: number; z: number }>;
}

interface ArcBreadcrumb {
  x: number;
  z: number;
  arcLen: number;
}

type TrackBucketKind = 'boots' | 'mule' | 'cart';

const TERRAIN_CHUNK_SIZE = 100;
const MACRO_CHUNK_SIZE = 100;
const BASE_FOG_DENSITY = computeFogDensityFromD50(BASE_FOG_D50_M);

const CAMERA_PITCH_DEG = 45; // Canonical 45deg default Overworld pitch (matches DEFAULT_CAMERA_PITCH_DEG, clamped 40..52deg)

const DECAL_POOL_SIZE = 30;
const PARTICLE_COUNT = 120;

const VignetteGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.13 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 d = vUv - vec2(0.5);
      float vig = 1.0 - dot(d, d) * uVignette * 2.4;
      gl_FragColor = vec4(base.rgb * clamp(vig, 0.72, 1.0), base.a);
    }
  `,
};

export function computeViewportPixelRatio(
  gfx: 'high' | 'low',
  width = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280,
  height = typeof window !== 'undefined' ? window.innerHeight || 720 : 720,
  dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
): number {
  const profile = GFX_PROFILES[gfx];
  const areaCap = Math.sqrt(profile.maxPixels / Math.max(1, width * height));
  return Math.max(0.75, Math.min(dpr, profile.dprCap, areaCap));
}

const yieldToFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

function attachPropToBone(unitRoot: THREE.Object3D, boneName: string, prop: THREE.Object3D, offset = new THREE.Vector3()): void {
  let slot: THREE.Object3D | null = null;
  unitRoot.traverse((o) => {
    if (!slot && (o.name === boneName || o.name.endsWith(boneName))) slot = o;
  });
  prop.position.copy(offset);
  if (slot) {
    (slot as THREE.Object3D).add(prop);
  } else {
    prop.position.set(-0.28, 1.05, 0.2);
    unitRoot.add(prop);
  }
}

function createTrackTexture(kind: TrackBucketKind): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  if (kind === 'cart') {
    ctx.fillStyle = 'rgba(26, 20, 16, 0.62)';
    ctx.fillRect(8, 2, 12, 60);
    ctx.fillRect(44, 2, 12, 60);
    ctx.fillStyle = 'rgba(14, 10, 8, 0.45)';
    ctx.fillRect(11, 2, 6, 60);
    ctx.fillRect(47, 2, 6, 60);
  } else if (kind === 'mule') {
    // Crew boot prints + donkey hoof U-prints trailing behind
    ctx.fillStyle = 'rgba(26, 20, 16, 0.68)';
    ctx.beginPath();
    ctx.ellipse(18, 18, 6, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(46, 28, 6, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(20, 15, 11, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(20, 48, 6, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(44, 52, 6, Math.PI, 0);
    ctx.stroke();
  } else {
    // Crisp alternating boot soles
    ctx.fillStyle = 'rgba(24, 18, 14, 0.72)';
    ctx.beginPath();
    ctx.ellipse(20, 22, 6.5, 12, -0.08, 0, Math.PI * 2);
    ctx.ellipse(44, 42, 6.5, 12, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createSoftContactAoTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(20, 17, 14, 0.54)');
  grad.addColorStop(0.55, 'rgba(20, 17, 14, 0.26)');
  grad.addColorStop(1, 'rgba(20, 17, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createCraterBasaltDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Gritty mottled dark charcoal fractured basalt pad feathering smoothly into ash earth
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 120);
  grad.addColorStop(0, 'rgba(13, 10, 12, 0.84)');
  grad.addColorStop(0.45, 'rgba(19, 15, 17, 0.62)');
  grad.addColorStop(0.75, 'rgba(24, 18, 20, 0.24)');
  grad.addColorStop(1, 'rgba(24, 18, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const rng = (seed: number) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  // Mottled fractured basalt slabs & grit blotches
  for (let i = 0; i < 65; i++) {
    const a = rng(i * 11 + 3) * Math.PI * 2;
    const dist = Math.sqrt(rng(i * 19 + 5)) * 96;
    const gx = 128 + Math.cos(a) * dist;
    const gy = 128 + Math.sin(a) * dist;
    const rad = 3 + rng(i * 23 + 7) * 11;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(9, 7, 9, 0.36)' : 'rgba(38, 30, 32, 0.24)';
    ctx.beginPath();
    ctx.ellipse(gx, gy, rad, rad * (0.55 + rng(i) * 0.45), rng(i * 5) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Short angular broken basalt fissures with faint ember/ash glow (no symmetric spider spokes)
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  for (let b = 0; b < 7; b++) {
    const startA = rng(b * 29 + 1) * Math.PI * 2;
    const startR = 14 + rng(b * 37 + 2) * 42;
    let cx = 128 + Math.cos(startA) * startR;
    let cy = 128 + Math.sin(startA) * startR;
    let ang = startA + (rng(b * 41) - 0.5) * 1.1;
    const pts: Array<[number, number]> = [[cx, cy]];
    const segs = 2 + (b % 3);
    for (let s = 1; s <= segs; s++) {
      ang += (rng(b * 17 + s * 7) > 0.5 ? 1 : -1) * (0.45 + rng(b * 13 + s) * 0.65);
      const step = 11 + rng(b * 31 + s) * 13;
      cx += Math.cos(ang) * step;
      cy += Math.sin(ang) * step;
      pts.push([cx, cy]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.strokeStyle = 'rgba(74, 36, 62, 0.24)';
    ctx.lineWidth = 4.0;
    ctx.stroke();

    ctx.strokeStyle = b % 2 === 0 ? 'rgba(102, 40, 28, 0.52)' : 'rgba(125, 58, 36, 0.45)';
    ctx.lineWidth = 1.45;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createLairSporeDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(68, 42, 86, 0.65)');
  grad.addColorStop(0.5, 'rgba(42, 32, 54, 0.35)');
  grad.addColorStop(1, 'rgba(30, 24, 38, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DioramaScene {
  private readonly parentEl: HTMLElement;
  private readonly state: WorldProofState;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneFog: THREE.FogExp2;
  private readonly fogCtrl: FogOfWarController;
  private readonly audio: AudioManager;

  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private partyLight!: THREE.PointLight;
  private pooledLights: THREE.PointLight[] = [];
  private lightAnchors: LightAnchor[] = [];
  private firePositions: THREE.Vector3[] = [];
  private skyDomeMesh?: THREE.Mesh;
  private skyDomeMat?: THREE.ShaderMaterial;
  private waterObj!: RiverWaterObject;
  private swampWaterObj?: SwampWaterObject;

  private terrainChunks: ChunkBox[] = [];
  private villageGroup: THREE.Group | null = null;
  private villageUpdateWindows: ((nightFactor: number) => void) | null = null;
  private villageUpdateSmoke: ((dt: number) => void) | null = null;
  private villageSetGfxQuality: ((gfx: 'high' | 'low') => void) | null = null;
  private readonly gpuMaxTextures: number;
  private readonly gpuRendererLabel: string;
  private terrainTextureUnitsUsed = 14;
  private organicSinkPools: OrganicBlightSinkPool[] = [];
  private organicStainTex?: THREE.CanvasTexture;
  private natureMacroChunks: NatureMacroChunk[] = [];
  private biomeGroups: { z1Town: THREE.Group; z1Wild: THREE.Group; z2: THREE.Group; z3: THREE.Group } | null = null;
  private biomeHeavyMeshes: Array<{ mesh: THREE.InstancedMesh; fullCount: number; lowCount: number; lowVisible?: boolean }> = [];
  private biomeGrassTotal = 0;
  private lastActiveTreeCount = 0;
  private highComposer: EffectComposer | null = null;
  private highRenderPass: RenderPass | null = null;
  private highBloomPass: UnrealBloomPass | null = null;
  private highOutputPass: OutputPass | null = null;
  private highGradePass: ShaderPass | null = null;
  private highPostEnabled = true;
  private highBloomEnabled = true;
  private highVignetteEnabled = true;
  private lastSceneCalls = 0;
  private lastSceneTriangles = 0;
  private lastComputedPitchDeg = CAMERA_PITCH_DEG;
  private ownedTextures: THREE.Texture[] = [];
  private terrainUniformShaders: Array<Record<string, { value: unknown }>> = [];
  private townUnitRoots = new Set<THREE.Object3D>();
  private frozenCorpseMixers: THREE.AnimationMixer[] = [];
  private craterEmberPoints: THREE.Points | null = null;
  private craterEmberOffsets = new Float32Array(40 * 3);
  private craterGroupRef: THREE.Group | null = null;
  private riverStonesInst: THREE.InstancedMesh | null = null;
  private mistInst: THREE.InstancedMesh | null = null;
  private mistTex: THREE.Texture | null = null;
  private mistAnchors: Array<{ x: number; y: number; z: number; sx: number; sz: number; yaw: number; phase: number; speed: number }> = [];
  private mistDummy = new THREE.Object3D();
  private signpostAnchors: Array<{ x: number; z: number; label: string }> = [];

  private cameraYaw = 0;
  private targetCameraYaw = 0;
  private isRightDragging = false;
  private rmbStartX = 0;
  private rmbStartY = 0;
  private rmbPrevX = 0;
  private rmbDragged = false;

  private activeCaravanMixers: THREE.AnimationMixer[] = [];
  private cullableUnits: CullableEntry[] = [];
  private heroUnit!: AnimatedUnit;
  private followers: Array<{ specialistId: SpecialistId; unit: AnimatedUnit; distM: number; currentSpeedMps: number; isWalking: boolean }> = [];
  private donkeyIsWalking = false;
  private donkeySmoothedSpeed = 0;
  private spawnFollowerUnitFn: ((specId: SpecialistId, x: number, z: number) => AnimatedUnit | null) | null = null;
  private recruitNpcs = new Map<
    RecruitId,
    {
      def: RecruitDefinition;
      unit: AnimatedUnit;
      campProp: THREE.Group;
      emberMesh?: THREE.Mesh;
      cullEntry: CullableEntry;
    }
  >();
  private pendingRecruitClick: RecruitId | null = null;
  private donkeyUnit!: AnimatedUnit;

  private readonly barkSystem: BarkSystem;
  private readonly _barkProj = new THREE.Vector3();
  private lastBarkProjKey = '';
  private barkEvalAccumS = 0;
  private barkWasInAshenford = true;
  private barkLastZone: 1 | 2 | 3 = 1;
  private barkLastPhase: 'morning' | 'day' | 'dusk' | 'night' = 'morning';
  private pendingGatekeeperBark = false;
  private pendingHomewardBark = false;
  private lastCarryCoreForBark = false;
  private openingGateBarkTimer: ReturnType<typeof setTimeout> | null = null;
  private cartRoot!: THREE.Group;
  private cartWheelsInst!: THREE.InstancedMesh;
  private cartWheelAngle = 0;
  private cartShadowIdx = -1;
  private cartShaftsInst!: THREE.InstancedMesh;

  private readonly contactShadowsInst: THREE.InstancedMesh;
  private shadowAllocCount = 0;
  private freeShadowIndices: number[] = [];
  private shadowDirty = false;
  private readonly _shadowDummy = new THREE.Object3D();
  private readonly _cartDummy = new THREE.Object3D();

  // Adaptive 30-Decal Slope-Aligned Track Ring Buffer (boots / mule / cart)
  private trackBuckets!: Record<TrackBucketKind, { inst: THREE.InstancedMesh; dirty: boolean; activeCount: number }>;
  private readonly trackRing: Array<{ bucket: TrackBucketKind; idx: number } | null> = new Array(DECAL_POOL_SIZE).fill(null);
  private readonly trackWriteCursor: Record<TrackBucketKind, number> = { boots: 0, mule: 0, cart: 0 };
  private trackRingCursor = 0;
  private decalDistAccumM = 0;
  private decalLeftSide = true;
  private readonly _decalDummy = new THREE.Object3D();
  private readonly _decalZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _decalQuat = new THREE.Quaternion();
  private readonly _decalYawQuat = new THREE.Quaternion();

  // Floating Spore / Ember Drift Particles (1 draw call)
  private particlesPoints!: THREE.Points;
  private particlesMat!: THREE.PointsMaterial;
  private particleOffsets = new Float32Array(PARTICLE_COUNT * 3);

  private blightedLairs: Array<{
    def: BlightLairDef;
    activeGroup: THREE.Group;
    smokePoints: THREE.Points;
    smokeOffsets: Float32Array;
    glowMat: THREE.MeshBasicMaterial;
    guardians: AnimatedUnit[];
  }> = [];

  // Dense 0.25m arc-length ring buffer
  private breadcrumbs: ArcBreadcrumb[] = [];
  private totalArcLen = 0;
  private activeWaypoints: WorldPoint[] = [];
  private routeLine!: THREE.Line;
  private routeTargetRing!: THREE.Mesh;

  private patrols: PatrolRuntime[] = [];
  private dynamicPatrols: Array<{
    rec: ActivePatrolRecord;
    unit: AnimatedUnit;
    targetX: number;
    targetZ: number;
    waitMs: number;
    pursuing: boolean;
  }> = [];
  private wildlife: WildlifeRuntime[] = [];
  private combatGroundTextures?: {
    z1: THREE.Texture;
    z2: THREE.Texture;
    z3: THREE.Texture;
    road: THREE.Texture;
    z1Nor?: THREE.Texture;
    roadNor?: THREE.Texture;
    cliffNor?: THREE.Texture;
  };
  private combatAssetPool: CombatAssetPool | null = null;
  private activeCombatScene: CombatScene | null = null;
  private pendingGatekeeperPatrol: PatrolRuntime | null = null;
  private spawnDynamicPatrolUnitFn: ((rec: ActivePatrolRecord) => AnimatedUnit) | null = null;
  private spawnPursuitUnitFn: ((def: HomewardPursuitDef) => { unit: AnimatedUnit; escorts: AnimatedUnit[] }) | null = null;
  private homewardPursuits: Array<{
    def: HomewardPursuitDef;
    unit: AnimatedUnit;
    escorts: AnimatedUnit[];
    targetX: number;
    targetZ: number;
    waitMs: number;
    pursuing: boolean;
  }> = [];
  private lastSpawnerSyncKey = '';
  private salvageMeshes = new Map<string, THREE.Object3D>();
  private cullableLandmarks: Array<{
    obj: THREE.Object3D;
    x: number;
    z: number;
    maxDistSq: number;
    requireExplored?: boolean;
    extraCheck?: () => boolean;
  }> = [];
  private waystationFlames: Array<{ mesh: THREE.Mesh; x: number; z: number }> = [];
  private poiMarkers: Array<{ poi: PoiDef; beacon: THREE.Object3D }> = [];
  private torchFlames: THREE.Mesh[] = [];
  private gateGuards: THREE.Object3D[] = [];
  private facilityAnchors: FacilityAnchor[] = [];
  private villageSlots?: Record<VillageFacilityId, VillageSlotHandle>;
  private facilityLightAnchors: LightAnchor[] = [];
  private isCampModalOpen = false;
  private lastBadgesInTown = false;
  private lastBadgesKey = '';
  private lastRouteSignature = '';
  private pmremRenderTarget: THREE.WebGLRenderTarget | null = null;
  private softContactAoTex!: THREE.CanvasTexture;
  private bramwellTorchGroup: THREE.Group | null = null;
  private windUniforms: WindUniforms = { uWindTime: { value: 0 } };
  private biomeParticlesPoints: THREE.Points | null = null;
  private biomeParticlesMat: THREE.ShaderMaterial | null = null;
  private biomeParticlesMaxCount = 220;
  private villageStoneTextures?: {
    stoneAlbedo: THREE.Texture;
    stoneNor: THREE.Texture;
    cobbleAlbedo: THREE.Texture;
    cobbleNor: THREE.Texture;
  };

  private zoomDist = DEFAULT_ZOOM_DIST;
  private targetZoomDist = DEFAULT_ZOOM_DIST;
  private encounterCooldownMs = 0;
  private heroMoving = false;
  private heroSprinting = false;
  private dreadFlickerPhase = 0;

  private keysDown = new Set<string>();
  private isPointerDown = false;
  private lastPathTimeMs = 0;
  private lastHoverTimeMs = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private rafId = 0;
  private prevTimeMs = 0;
  private destroyed = false;
  private worldReady = false;
  private assetsTotalCount = 0;
  private frameTimes: number[] = [];
  private fpsEmitAccumMs = 0;

  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();
  private readonly _vC = new THREE.Vector3();
  private readonly _vD = new THREE.Vector3();
  private readonly _camFwd = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _cA = new THREE.Color();
  private readonly _cB = new THREE.Color();
  private readonly _cC = new THREE.Color();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _qTarget = new THREE.Quaternion();

  private unsubs: Array<() => void> = [];

  constructor(parentEl: HTMLElement, state: WorldProofState) {
    this.parentEl = parentEl;
    this.state = state;

    const w = parentEl.clientWidth || window.innerWidth || 1280;
    const h = parentEl.clientHeight || window.innerHeight || 720;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.gpuMaxTextures = this.renderer.capabilities.maxTextures;
    this.gpuRendererLabel = (() => {
      try {
        const gl = this.renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const unmasked = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null;
        return String(unmasked || gl.getParameter(gl.RENDERER) || 'WebGL2');
      } catch {
        return 'WebGL2';
      }
    })();
    this.renderer.setPixelRatio(computeViewportPixelRatio(this.state.gfxQuality));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMappingExposure = 0.90;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    parentEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const initialFogHex = 0x90a4b4;
    this.scene.background = new THREE.Color('#0e1218');
    this.sceneFog = new THREE.FogExp2(initialFogHex, BASE_FOG_DENSITY);
    this.scene.fog = this.sceneFog;

    // Bake lightweight RoomEnvironment PMREM once at boot (0 extra draw calls) so metallic/leather PBR characters never crush to black silhouettes
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.pmremRenderTarget = pmrem.fromScene(envScene, 0.04);
    envScene.dispose();
    pmrem.dispose();
    this.scene.environment = this.pmremRenderTarget.texture;
    this.scene.environmentIntensity = 0.65;

    this.camera = new THREE.PerspectiveCamera(OVERWORLD_FOV_DEG, w / h, OVERWORLD_CAMERA_NEAR, OVERWORLD_CAMERA_FAR);
    this.fogCtrl = new FogOfWarController(initialFogHex);
    this.audio = new AudioManager(state);
    this.barkSystem = new BarkSystem(state.seenBarkIds);

    this.setupLighting();
    this.applyGfxQuality(this.state.gfxQuality, true);
    this.buildSkyDome(initialFogHex);

    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xe89b3c, transparent: true, opacity: 0.84, depthWrite: false })
    );
    this.routeLine.renderOrder = 5;
    this.scene.add(this.routeLine);

    this.routeTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.8, 24),
      new THREE.MeshBasicMaterial({ color: 0xe89b3c, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.routeTargetRing.rotation.x = -Math.PI / 2;
    this.routeTargetRing.visible = false;
    this.scene.add(this.routeTargetRing);

    const shadowGeo = new THREE.PlaneGeometry(1.65, 1.65);
    shadowGeo.rotateX(-Math.PI / 2);
    const softAoTex = createSoftContactAoTexture();
    this.softContactAoTex = softAoTex;
    this.ownedTextures.push(softAoTex);
    const shadowMat = applyFogOfWar(
      new THREE.MeshBasicMaterial({
        map: softAoTex,
        transparent: true,
        opacity: 0.78,
        blending: THREE.NormalBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      }),
      this.fogCtrl.uniforms
    );
    this.contactShadowsInst = new THREE.InstancedMesh(shadowGeo, shadowMat, 96);
    this.contactShadowsInst.count = 0;
    this.contactShadowsInst.renderOrder = 1;
    this.contactShadowsInst.frustumCulled = false;
    this.contactShadowsInst.castShadow = false;
    this.contactShadowsInst.receiveShadow = false;
    this.scene.add(this.contactShadowsInst);

    this.positionCameraImmediate();
    this.bindEvents();
    this.prevTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    void this.initWorldAsync(performance.now());
  }

  private async initWorldAsync(startTimeMs: number): Promise<void> {
    await yieldToFrame();
    if (this.destroyed) return;

    await this.buildTerrainChunksAsync();
    if (this.destroyed) return;

    const waterObstacles = computeRiverWaterObstacles(this.state.map);
    this.waterObj = createBeerLambertWater(this.state.map, this.fogCtrl.uniforms, BASE_FOG_DENSITY, waterObstacles);
    this.waterObj.material.uniforms.uSimpleWater.value = this.state.gfxQuality === 'low' ? 1.0 : 0.0;
    this.scene.add(this.waterObj.mesh);
    this.swampWaterObj = createSwampWaterPool(this.state.map, this.fogCtrl.uniforms, BASE_FOG_DENSITY);
    this.swampWaterObj.material.uniforms.uSimpleWater.value = this.state.gfxQuality === 'low' ? 1.0 : 0.0;
    this.scene.add(this.swampWaterObj.mesh);
    this.buildDecalRingBuffer();
    this.buildStaticGroundContactAo(this.softContactAoTex);
    this.buildAtmosphereParticles();
    this.buildInstancedMistWisps();

    await yieldToFrame();
    if (this.destroyed) return;

    await this.loadAllAssets(startTimeMs);
  }

  private clampFocusX(x: number): number {
    return Math.max(25, Math.min(WORLD_WIDTH - 25, x));
  }

  private clampFocusZ(z: number): number {
    return Math.max(20, Math.min(WORLD_DEPTH - 20, z));
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0x9ab0c8, 0x453e34, 0.86);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe2bc, 2.25);
    this.sunLight.castShadow = true;
    const initShadowSize = this.state.gfxQuality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 135;
    const halfFrustum = 38.0; // ±38m refit texel-snapped frustum matching 45° Overworld camera look-ahead
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.bias = -0.00012;
    this.sunLight.shadow.normalBias = 0.028;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 1 party torch + pooled unshadowed warm PointLights (castShadow = false strictly!)
    this.partyLight = new THREE.PointLight(0xffa447, 2.4, 28, 1.6);
    this.partyLight.castShadow = false;
    this.scene.add(this.partyLight);

    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xff9c3b, 0, 22, 1.4);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private disposeHighPostComposer(): void {
    this.highBloomPass?.dispose();
    this.highBloomPass = null;
    this.highOutputPass?.dispose();
    this.highOutputPass = null;
    this.highGradePass?.dispose();
    this.highGradePass = null;
    this.highRenderPass?.dispose();
    this.highRenderPass = null;
    this.highComposer?.dispose();
    this.highComposer = null;
  }

  private initHighPostComposer(): void {
    this.disposeHighPostComposer();
    if (this.state.gfxQuality !== 'high' || !this.highPostEnabled) return;
    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;
    const pr = this.renderer.getPixelRatio();

    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);

    const renderPass = new RenderPass(this.scene, this.camera);
    const origRender = renderPass.render.bind(renderPass);
    renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      origRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      this.lastSceneCalls = renderer.info.render.calls;
      this.lastSceneTriangles = renderer.info.render.triangles;
    };
    composer.addPass(renderPass);

    // Restrained high-threshold UnrealBloomPass targeting ONLY hot emissives (campfires, torches, spores, fissures)
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.22,
      0.32,
      1.08
    );
    bloomPass.enabled = this.highBloomEnabled;
    composer.addPass(bloomPass);

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    const gradePass = new ShaderPass(VignetteGradeShader);
    gradePass.enabled = this.highVignetteEnabled;
    composer.addPass(gradePass);

    this.highRenderPass = renderPass;
    this.highBloomPass = bloomPass;
    this.highOutputPass = outputPass;
    this.highGradePass = gradePass;
    this.highComposer = composer;
  }

  private renderOverworldFrame(): void {
    if (this.state.gfxQuality === 'high' && this.highPostEnabled && this.highComposer) {
      this.highComposer.render();
      return;
    }
    this.renderer.render(this.scene, this.camera);
    this.lastSceneCalls = this.renderer.info.render.calls;
    this.lastSceneTriangles = this.renderer.info.render.triangles;
  }

  private applyGfxQuality(gfx: 'high' | 'low', initial = false): void {
    const profile = GFX_PROFILES[gfx];
    const shadowSize = gfx === 'high' ? 2048 : 1024;
    const halfFrustum = 38.0;

    this.renderer.setPixelRatio(computeViewportPixelRatio(gfx));
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 135;
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    for (const s of this.terrainUniformShaders) {
      if (s.uUseNormalMap) s.uUseNormalMap.value = gfx === 'high' ? 1.0 : 0.0;
    }
    for (const bh of this.biomeHeavyMeshes) {
      const show = gfx === 'high' || bh.lowVisible !== false;
      bh.mesh.visible = show;
      bh.mesh.count = gfx === 'high' ? bh.fullCount : bh.lowCount;
    }
    if (this.waterObj?.material.uniforms.uSimpleWater) {
      this.waterObj.material.uniforms.uSimpleWater.value = profile.waterAnimatedNormals ? 0.0 : 1.0;
    }
    if (this.swampWaterObj?.material.uniforms.uSimpleWater) {
      this.swampWaterObj.material.uniforms.uSimpleWater.value = profile.waterAnimatedNormals ? 0.0 : 1.0;
    }
    this.villageSetGfxQuality?.(gfx);
    if (this.biomeParticlesPoints) {
      this.biomeParticlesPoints.geometry.setDrawRange(
        0,
        Math.max(1, Math.round(this.biomeParticlesMaxCount * profile.particleCountRatio))
      );
    }

    if (gfx === 'high' && this.highPostEnabled) {
      this.initHighPostComposer();
    } else {
      this.disposeHighPostComposer();
    }

    // Critical Three.js live shadow reallocation fix
    if (!initial) {
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.needsUpdate = true;
    }

    if (!initial) {
      const fx = this.clampFocusX(this.state.partyX);
      const fz = this.clampFocusZ(this.state.partyZ);
      this.updateChunkVisibility(fx, fz);
    }
  }

  private buildSkyDome(fogColorHex: number): void {
    const horizon = new THREE.Color(fogColorHex);
    const zenith = new THREE.Color(0x4b5e73);
    const ground = horizon.clone().multiplyScalar(0.55);
    this.skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: true,
      uniforms: {
        uZenithColor: { value: zenith },
        uHorizonColor: { value: horizon },
        uGroundColor: { value: ground },
      },
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        varying vec3 vLocalDir;
        void main() {
          float y = vLocalDir.y;
          vec3 skyCol = mix(uHorizonColor, uZenithColor, pow(clamp(y, 0.0, 1.0), 0.56));
          vec3 col = mix(uGroundColor, skyCol, smoothstep(-0.08, 0.03, y));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(SKY_DOME_RADIUS, 24, 14), this.skyDomeMat);
    skyDome.position.copy(this.camera.position);
    skyDome.renderOrder = -1000;
    skyDome.frustumCulled = false;
    skyDome.castShadow = false;
    this.skyDomeMesh = skyDome;
    this.scene.add(skyDome);
  }

  private async buildTerrainChunksAsync(): Promise<void> {
    const map = this.state.map;
    const texLoader = new THREE.TextureLoader();

    const loadTex = (assetPath: string, isAlbedo: boolean): THREE.Texture => {
      const t = texLoader.load(`./${assetPath}`);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      this.ownedTextures.push(t);
      return t;
    };

    // WebGL2 maxTextures-Safe Cap: 8 Albedos + 2 Normals + 1 Packed RGBA Roughness + uFogTex = 12 custom samplers (+ shadowMap + envMap = 14 <= maxTextures 16)
    const canBindExtraForestSampler = this.gpuMaxTextures >= 14 || this.gpuMaxTextures <= 0;
    this.terrainTextureUnitsUsed = 14;
    const uAlbGrass = loadTex('assets/world/pbr_55/grass_diff.webp', true);
    const uAlbForestFloor = canBindExtraForestSampler
      ? loadTex('assets/world/pbr_57/forest_ground_diff.webp', true)
      : uAlbGrass;
    const uAlbSoil = loadTex('assets/world/textures/dusty_road_albedo.webp', true);
    const uAlbMud = loadTex('assets/world/pbr_57/roots_ground_diff.webp', true);
    const uAlbWetMud = loadTex('assets/world/pbr_56/wet_mud_diff.webp', true);
    const uAlbAsh = loadTex('assets/world/pbr_55/ash_diff.webp', true);
    const uAlbCobble = loadTex('assets/world/pbr_55/cobble_diff.webp', true);
    const uAlbCliff = loadTex('assets/world/pbr_57/cliff_rock_diff.webp', true);

    const uNorCobble = loadTex('assets/world/pbr_55/cobble_nor.webp', false);
    const uNorCliff = loadTex('assets/world/pbr_57/cliff_rock_nor.webp', false);
    const uNorSoil = loadTex('assets/world/pbr_56/wet_mud_nor.webp', false);
    const uTerrainRough = loadTex('assets/world/pbr_56/terrain_rough_56_rgba.webp', false);
    const uAshenStone = loadTex('assets/world/textures/ashenford_stone_albedo.webp', true);
    const uAshenStoneNor = loadTex('assets/world/textures/ashenford_stone_nor.webp', false);
    this.combatGroundTextures = {
      z1: uAlbGrass,
      z2: uAlbMud,
      z3: uAlbAsh,
      road: uAlbSoil,
      z1Nor: uNorSoil,
      cliffNor: uNorCliff,
    };
    this.villageStoneTextures = {
      stoneAlbedo: uAshenStone,
      stoneNor: uAshenStoneNor,
      cobbleAlbedo: uAlbCobble,
      cobbleNor: uNorCobble,
    };

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.30,
    });
    terrainMat.customProgramCacheKey = () => 'blight_terrain_unified_56a_fow_v8';
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uAlbGrass = { value: uAlbGrass };
      shader.uniforms.uAlbForestFloor = { value: uAlbForestFloor };
      shader.uniforms.uAlbSoil = { value: uAlbSoil };
      shader.uniforms.uAlbMud = { value: uAlbMud };
      shader.uniforms.uAlbWetMud = { value: uAlbWetMud };
      shader.uniforms.uAlbAsh = { value: uAlbAsh };
      shader.uniforms.uAlbCobble = { value: uAlbCobble };
      shader.uniforms.uAlbCliff = { value: uAlbCliff };
      shader.uniforms.uNorCobble = { value: uNorCobble };
      shader.uniforms.uNorSoil = { value: uNorSoil };
      shader.uniforms.uTerrainRough = { value: uTerrainRough };
      shader.uniforms.uUseNormalMap = { value: this.state.gfxQuality === 'high' ? 1.0 : 0.0 };
      shader.uniforms.uFogTex = this.fogCtrl.uniforms.uFogTex;
      shader.uniforms.uPartyPos = this.fogCtrl.uniforms.uPartyPos;
      shader.uniforms.uVisionRadius = this.fogCtrl.uniforms.uVisionRadius;
      shader.uniforms.uFogColor = this.fogCtrl.uniforms.uFogColor;
      shader.uniforms.uDayFactor = this.fogCtrl.uniforms.uDayFactor;
      this.terrainUniformShaders.push(shader.uniforms as Record<string, { value: unknown }>);

      shader.vertexShader =
        `attribute vec4 aTerrainWeights;\nattribute float aCobbleWeight;\nattribute vec2 aWetRut;\n` +
        `varying vec4 vTerrainWeights;\nvarying float vCobbleWeight;\nvarying vec2 vWetRut;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\nvarying vec3 vFogWorldPos;\n` +
        shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainWeights = aTerrainWeights;
        vCobbleWeight = aCobbleWeight;
        vWetRut = aWetRut;
        vec4 tWp = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = tWp.xyz;
        vFogWorldPos = tWp.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * normal);`
      );

      shader.fragmentShader =
        `uniform sampler2D uAlbGrass;\nuniform sampler2D uAlbForestFloor;\nuniform sampler2D uAlbSoil;\nuniform sampler2D uAlbMud;\nuniform sampler2D uAlbWetMud;\nuniform sampler2D uAlbAsh;\n` +
        `uniform sampler2D uAlbCobble;\nuniform sampler2D uAlbCliff;\n` +
        `uniform sampler2D uNorCobble;\nuniform sampler2D uNorSoil;\nuniform sampler2D uTerrainRough;\nuniform float uUseNormalMap;\n` +
        `uniform sampler2D uFogTex;\nuniform vec2 uPartyPos;\nuniform float uVisionRadius;\nuniform vec3 uFogColor;\nuniform float uDayFactor;\n` +
        `varying vec4 vTerrainWeights;\nvarying float vCobbleWeight;\nvarying vec2 vWetRut;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\nvarying vec3 vFogWorldPos;\n` +
        shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Unified dual-scale rotated UVs + Z1 woodland forest_ground + Z2 roots_ground + 2:1 compensated cliff_rock (Ashenford >=955 untouched!)
        vec2 wp = vTerrainWorldPos.xz;
        vec2 uvWarp = vec2(sin(wp.y * 0.062 + cos(wp.x * 0.041) * 1.3), cos(wp.x * 0.058 - sin(wp.y * 0.047) * 1.2)) * 0.16;
        vec2 tUv = wp / 15.0 + uvWarp;
        vec2 rotUv = mat2(0.80, -0.60, 0.60, 0.80) * (wp / 21.5 + vec2(0.31, 0.73) - uvWarp * 0.6);
        float tileMix = 0.5 + 0.5 * sin(wp.x * 0.049 - wp.y * 0.043 + cos(wp.x * 0.021 + wp.y * 0.029) * 1.45);
        vec2 cUv = wp / 4.5;
        vec4 tw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);

        vec3 rawGrass = mix(texture2D(uAlbGrass, tUv).rgb, texture2D(uAlbGrass, rotUv).rgb, tileMix * 0.45);
        float gLum = dot(rawGrass, vec3(0.299, 0.587, 0.114));
        vec3 grassAlb = mix(rawGrass, mix(vec3(gLum), vec3(0.42, 0.39, 0.24), 0.38), 0.32);

        // Woodland leaf-litter/twig forest floor blended organically outside Ashenford (z < 955)
        float z1WoodMask = (1.0 - smoothstep(935.0, 955.0, wp.y)) * tw.x;
        if (z1WoodMask > 0.01) {
          vec3 ffAlb = mix(texture2D(uAlbForestFloor, tUv * 1.15).rgb, texture2D(uAlbForestFloor, rotUv * 1.15).rgb, tileMix * 0.45);
          float ffNoise = 0.5 + 0.5 * sin(wp.x * 0.055 + cos(wp.y * 0.048) * 1.7) * cos(wp.y * 0.061 - sin(wp.x * 0.043) * 1.5);
          float ffWeight = clamp(smoothstep(0.32, 0.78, ffNoise) * 0.68 + smoothstep(0.08, 0.35, tw.y) * 0.32, 0.0, 0.76);
          grassAlb = mix(grassAlb, ffAlb * 0.96, ffWeight * z1WoodMask);
        }

        vec3 soilAlb = mix(texture2D(uAlbSoil, tUv).rgb, texture2D(uAlbSoil, rotUv).rgb, tileMix * 0.65);
        vec3 mudAlb = mix(texture2D(uAlbMud, tUv * 1.1).rgb, texture2D(uAlbMud, rotUv * 1.1).rgb, tileMix * 0.38);
        vec3 wetMudAlb = texture2D(uAlbWetMud, tUv * 1.2).rgb;
        vec3 ashAlb = texture2D(uAlbAsh, tUv).rgb;
        vec3 baseAlb =
          grassAlb * tw.x +
          soilAlb * tw.y +
          mudAlb * tw.z +
          ashAlb * tw.w;

        // Subtle feathered road verge wear & clean leaf-free wet_mud ruts / shoulders
        float roadEdge = smoothstep(0.18, 0.48, tw.y) * (1.0 - smoothstep(0.55, 0.92, tw.y));
        baseAlb = mix(baseAlb, soilAlb * 0.92, roadEdge * 0.28);

        float cobW = clamp(vCobbleWeight, 0.0, 1.0);
        if (cobW > 0.01) {
          vec3 cobAlb = texture2D(uAlbCobble, cUv).rgb * 1.12;
          baseAlb = mix(baseAlb, cobAlb, cobW);
        }

        float rutM = clamp(vWetRut.y, 0.0, 1.0);
        if (rutM > 0.01) {
          baseAlb = mix(baseAlb, wetMudAlb * 1.06, rutM * (1.0 - cobW * 0.72));
        }

        vec3 wn = normalize(vTerrainWorldNormal);
        float cliffFactor = smoothstep(0.91, 0.78, wn.y);
        if (cliffFactor > 0.01) {
          vec3 blendW = abs(wn);
          blendW = pow(blendW, vec3(4.0));
          blendW /= max(0.0001, blendW.x + blendW.y + blendW.z);
          // 2:1 aspect ratio compensated cliff UVs (u=22m, v=11m -> strata never stretch!)
          vec3 triX = texture2D(uAlbCliff, vec2(vTerrainWorldPos.z / 22.0, vTerrainWorldPos.y / 11.0)).rgb;
          vec3 triY = texture2D(uAlbCliff, vec2(vTerrainWorldPos.x / 22.0, vTerrainWorldPos.z / 11.0)).rgb;
          vec3 triZ = texture2D(uAlbCliff, vec2(vTerrainWorldPos.x / 22.0, vTerrainWorldPos.y / 11.0)).rgb;
          vec3 cliffAlb = triX * blendW.x + triY * blendW.y + triZ * blendW.z;
          baseAlb = mix(baseAlb, cliffAlb * 1.04, cliffFactor * (1.0 - cobW * 0.9));
        }

        float wetM = clamp(vWetRut.x, 0.0, 1.0) * (1.0 - cobW);
        baseAlb = mix(baseAlb, vec3(0.033, 0.025, 0.015), wetM * 0.86);

        // Localized shallow rainwater puddles ONLY inside Gate Forecourt wagon wheel-rut hollows (NEVER white smears in dry Town Square!)
        float inGateRoad = (1.0 - smoothstep(4.5, 7.5, abs(wp.x - 400.0))) * smoothstep(963.0, 967.0, wp.y) * (1.0 - smoothstep(997.0, 1004.0, wp.y));
        float pudNoise = 0.5 + 0.5 * sin(wp.x * 0.52 + cos(wp.y * 0.44) * 1.8) * cos(wp.y * 0.48 - sin(wp.x * 0.37) * 1.6);
        float puddleMask = inGateRoad * smoothstep(0.64, 0.90, pudNoise) * smoothstep(0.42, 0.85, rutM) * (1.0 - cobW * 0.85);
        baseAlb = mix(baseAlb, vec3(0.09, 0.105, 0.12), puddleMask * 0.32);

        float macroWave = sin(wp.x * 0.037 + wp.y * 0.019) * cos(wp.y * 0.043 - wp.x * 0.023);
        float macroMod = 0.89 + 0.12 * macroWave;
        float fineMod = 0.96 + 0.05 * cos(wp.x * 0.17 - wp.y * 0.14);
        vec3 ochreShift = mix(vec3(1.0), vec3(0.98, 0.95, 0.87), smoothstep(0.0, 0.85, macroWave) * tw.x * 0.35);
        diffuseColor.rgb *= mix(vec3(1.0), baseAlb * ochreShift * 1.44 * macroMod * fineMod, 0.86);`
      );

      // CRITICAL NaN-Safe Tangent Frame & View-Space Transform
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (uUseNormalMap > 0.5) {
          vec3 wN = normalize(vTerrainWorldNormal);
          vec3 refAxis = abs(wN.z) < 0.98 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(refAxis, wN));
          vec3 B = normalize(cross(wN, T));

          vec2 nTUv = vTerrainWorldPos.xz / 15.0;
          vec2 nCUv = vTerrainWorldPos.xz / 4.5;
          vec4 nTw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
          vec3 soilTanN = texture2D(uNorSoil, nTUv).xyz * 2.0 - 1.0;
          vec3 activeTanN = mix(vec3(0.0, 0.0, 1.0), soilTanN, clamp(nTw.x * 0.45 + nTw.y * 0.85 + nTw.z * 0.55 + vWetRut.y * 0.5, 0.0, 1.0));

          float nCobW = clamp(vCobbleWeight, 0.0, 1.0);
          if (nCobW > 0.01) {
            vec3 cobTanN = texture2D(uNorCobble, nCUv).xyz * 2.0 - 1.0;
            activeTanN = mix(activeTanN, cobTanN, nCobW);
          }

          float nCliff = smoothstep(0.91, 0.78, wN.y);
          if (nCliff > 0.01) {
            vec3 cliffTanN = texture2D(uNorSoil, vec2(vTerrainWorldPos.x / 22.0, vTerrainWorldPos.z / 11.0)).xyz * 2.0 - 1.0;
            activeTanN = mix(activeTanN, cliffTanN, nCliff * (1.0 - nCobW * 0.9));
          }

          vec2 nPWp = vTerrainWorldPos.xz;
          float nGateRoad = (1.0 - smoothstep(4.5, 7.5, abs(nPWp.x - 400.0))) * smoothstep(963.0, 967.0, nPWp.y) * (1.0 - smoothstep(997.0, 1004.0, nPWp.y));
          float nPudNoise = 0.5 + 0.5 * sin(nPWp.x * 0.52 + cos(nPWp.y * 0.44) * 1.8) * cos(nPWp.y * 0.48 - sin(nPWp.x * 0.37) * 1.6);
          float nPuddle = nGateRoad * smoothstep(0.64, 0.90, nPudNoise) * smoothstep(0.42, 0.85, clamp(vWetRut.y, 0.0, 1.0)) * (1.0 - nCobW * 0.85);
          activeTanN.xy *= mix(0.75, 0.04, nPuddle);
          vec3 perturbedWorldN = normalize(T * activeTanN.x + B * activeTanN.y + wN * max(0.08, activeTanN.z));
          normal = normalize((viewMatrix * vec4(perturbedWorldN, 0.0)).xyz);
        }`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec4 rtw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
        vec2 rUv = vTerrainWorldPos.xz / 15.0;
        vec4 roughRgba = texture2D(uTerrainRough, rUv);
        float pbrRgh = roughRgba.b * rtw.x + mix(0.86, roughRgba.g, 0.45) * rtw.y + roughRgba.g * rtw.z + roughRgba.a * rtw.w;
        float rCobW = clamp(vCobbleWeight, 0.0, 1.0);
        if (rCobW > 0.01) {
          float cobRgh = clamp(mix(0.32, 0.60, texture2D(uTerrainRough, vTerrainWorldPos.xz / 4.5).r), 0.30, 0.60);
          pbrRgh = mix(pbrRgh, cobRgh, rCobW);
        }
        float dryRgh = clamp(mix(0.86, pbrRgh, 0.85), 0.86, 0.96);
        float mudRutRgh = clamp(mix(0.75, 0.45, roughRgba.g), 0.45, 0.75);
        float withRutRgh = mix(dryRgh, mudRutRgh, clamp(vWetRut.y, 0.0, 1.0) * (1.0 - rCobW * 0.7));
        vec2 rWp = vTerrainWorldPos.xz;
        float rGateRoad = (1.0 - smoothstep(4.5, 7.5, abs(rWp.x - 400.0))) * smoothstep(963.0, 967.0, rWp.y) * (1.0 - smoothstep(997.0, 1004.0, rWp.y));
        float rPudNoise = 0.5 + 0.5 * sin(rWp.x * 0.52 + cos(rWp.y * 0.44) * 1.8) * cos(rWp.y * 0.48 - sin(rWp.x * 0.37) * 1.6);
        float rPuddle = rGateRoad * smoothstep(0.64, 0.90, rPudNoise) * smoothstep(0.42, 0.85, clamp(vWetRut.y, 0.0, 1.0)) * (1.0 - rCobW * 0.85);
        float rWithPuddle = mix(withRutRgh, 0.16, rPuddle);
        roughnessFactor = mix(rWithPuddle, 0.42, clamp(vWetRut.x, 0.0, 1.0) * (1.0 - rCobW) * 0.85);`
      );

      // Strictly execute fow_v8 slate-mist mix() LAST so FoW is never overwritten by terrain tinting
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float dayT = clamp(uDayFactor, 0.0, 1.0);
        vec2 fowUv = clamp(vFogWorldPos.xz / worldSize, 0.0, 1.0);
        vec2 texStep = vec2(2.5 / ${FOW_WIDTH.toFixed(1)}, 2.5 / ${FOW_HEIGHT.toFixed(1)});
        float fowC = texture2D(uFogTex, fowUv).r;
        float fowN = texture2D(uFogTex, clamp(fowUv + vec2(0.0, texStep.y), 0.0, 1.0)).r;
        float fowS = texture2D(uFogTex, clamp(fowUv - vec2(0.0, texStep.y), 0.0, 1.0)).r;
        float fowE = texture2D(uFogTex, clamp(fowUv + vec2(texStep.x, 0.0), 0.0, 1.0)).r;
        float fowW = texture2D(uFogTex, clamp(fowUv - vec2(texStep.x, 0.0), 0.0, 1.0)).r;
        float fowExplored = fowC * 0.36 + (fowN + fowS + fowE + fowW) * 0.16;
        float mistN = (sin(vFogWorldPos.x * 0.13 + sin(vFogWorldPos.z * 0.09) * 1.4) * cos(vFogWorldPos.z * 0.11 - cos(vFogWorldPos.x * 0.08) * 1.2)) * 0.085;
        float fDist = distance(vFogWorldPos.xz, uPartyPos) + mistN * 10.0;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.62, uVisionRadius * 1.48, fDist);

        vec3 slateMistColor = mix(vec3(0.056, 0.076, 0.104), uFogColor * mix(0.42, 0.62, dayT), 0.50);

        float fowLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 fowDesat = mix(gl_FragColor.rgb, vec3(fowLum), 0.28);
        vec3 fowMemory = mix(fowDesat, slateMistColor, 0.34);
        vec3 fowRevealed = mix(fowMemory, gl_FragColor.rgb, fowActive);

        float exploredMask = smoothstep(0.02, 0.94, clamp(fowExplored + mistN, 0.0, 1.0));
        float shroud = mix(0.88, clamp((1.0 - fowActive) * 0.34, 0.0, 0.42), exploredMask);
        gl_FragColor.rgb = mix(fowRevealed, slateMistColor, shroud);
        float outDist = length(max(vec2(0.0), max(vec2(0.0) - vFogWorldPos.xz, vFogWorldPos.xz - worldSize)));
        float edgeFade = smoothstep(0.0, 65.0, outDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, edgeFade);`
      );
    };

    const cZ1 = new THREE.Color(0x94aa73);
    const cZ2 = new THREE.Color(0x7c8663);
    const cZ3 = new THREE.Color(0x736f79);
    const cRoad = new THREE.Color(0xb09d80);
    const cMud = new THREE.Color(0x706350);
    const cSpore = new THREE.Color(0x5d5b49);
    const cBank = new THREE.Color(0x8e8266);
    const cBed = new THREE.Color(0x4b453a);
    const cFort = new THREE.Color(0x98ac78);
    const cCobble = new THREE.Color(0xb8b2a6);
    const cRidge = new THREE.Color(0x7e7972);
    const cCraterSoot = new THREE.Color(0x342c2e);
    const cVista = new THREE.Color(0x6c7c69);
    const scratch = new THREE.Color();

    const startX = -SKIRT_SIZE;
    const endX = WORLD_WIDTH + SKIRT_SIZE; // -80..880 (960m)
    const startZ = -SKIRT_SIZE;
    const endZ = WORLD_DEPTH + SKIRT_SIZE; // -80..1200 (1280m)

    let builtCount = 0;
    for (let z0 = startZ; z0 < endZ; z0 += TERRAIN_CHUNK_SIZE) {
      const z1 = Math.min(endZ, z0 + TERRAIN_CHUNK_SIZE);
      const segZ = Math.max(1, Math.round((z1 - z0) / 2.5));
      for (let x0 = startX; x0 < endX; x0 += TERRAIN_CHUNK_SIZE) {
        const x1 = Math.min(endX, x0 + TERRAIN_CHUNK_SIZE);
        const segX = Math.max(1, Math.round((x1 - x0) / 2.5));
        const chunkW = x1 - x0;
        const chunkD = z1 - z0;

        const geom = new THREE.PlaneGeometry(chunkW, chunkD, segX, segZ);
        geom.rotateX(-Math.PI / 2);
        geom.translate((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5);

        const pos = geom.attributes.position as THREE.BufferAttribute;
        const norm = geom.attributes.normal as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const weights = new Float32Array(pos.count * 4);
        const cobbleWeights = new Float32Array(pos.count);
        const wetRuts = new Float32Array(pos.count * 2);

        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          const hHere = map.getHeight(x, z);
          pos.setY(i, hHere);

          const n = map.getNormal(x, z);
          norm.setXYZ(i, n.x, n.y, n.z);

          const w = map.getBiomeWeights(x, z);
          const road = map.getRoadBlend(x, z);
          const wsDirt = map.getWaystationDirtBlend(x, z);
          const cob = map.getCobbleWeight(x, z);
          const townDirt = map.getCourtyardDirtWeight(x, z);
          const rInfo = map.riverInfoAt(x, z);
          const isRidge = map.isChokepointRidgeAt(x, z);
          const inFort =
            x >= ASHENFORD_BOUNDS.minX &&
            x <= ASHENFORD_BOUNDS.maxX &&
            z >= ASHENFORD_BOUNDS.minZ &&
            z <= ASHENFORD_BOUNDS.maxZ;

          scratch.setRGB(
            cZ1.r * w.z1 + cZ2.r * w.z2 + cZ3.r * w.z3,
            cZ1.g * w.z1 + cZ2.g * w.z2 + cZ3.g * w.z3,
            cZ1.b * w.z1 + cZ2.b * w.z2 + cZ3.b * w.z3
          );

          const craterDist = Math.hypot(x - BOSS_CRATER_POS.x, z - BOSS_CRATER_POS.z);
          // Feather Northern dirt road smoothly into dark Boss Crater basin floor (no hard seam!)
          const roadCraterFade = Math.max(0, Math.min(1, (craterDist - 15.0) / 23.0));
          const effRoad = road * roadCraterFade;

          if (inFort) scratch.lerp(cFort, 0.55);
          if (townDirt > 0.02) scratch.lerp(cRoad, townDirt * 0.74);
          if (cob > 0.02) scratch.lerp(cCobble, cob * 0.85);
          if (isRidge) scratch.lerp(cRidge, 0.72);
          if (w.mud > 0.02) scratch.lerp(cMud, w.mud * 0.56);
          if (w.spore > 0.02) scratch.lerp(cSpore, w.spore * 0.42);
          if (wsDirt > 0.02) scratch.lerp(cRoad, wsDirt * 0.82);
          if (effRoad > 0.02) scratch.lerp(cRoad, effRoad * 0.8);
          if (rInfo.inRiver) {
            scratch.lerp(cBed, 0.82);
          } else if (rInfo.bankDist < 5.0) {
            const bt = 1 - rInfo.bankDist / 5.0;
            scratch.lerp(cBank, bt * bt * 0.68);
          }
          if (craterDist < 36.0) {
            const ct = Math.max(0, 1 - craterDist / 36.0);
            scratch.lerp(cCraterSoot, ct * ct * 0.72);
          }

          const outX = Math.max(0, -x, x - WORLD_WIDTH);
          const outZ = Math.max(0, -z, z - WORLD_DEPTH);
          const outDist = Math.hypot(outX, outZ);
          if (outDist > 0) scratch.lerp(cVista, Math.min(1, outDist / SKIRT_SIZE) * 0.45);

          colors[i * 3] = scratch.r;
          colors[i * 3 + 1] = scratch.g;
          colors[i * 3 + 2] = scratch.b;

          const slopeFactor = Math.max(0, Math.min(1, (1 - n.y) * 4.5));
          const wGrass = Math.max(0.05, w.z1 * 0.92 + w.z2 * 0.15 - effRoad * 0.7 - wsDirt * 0.75 - townDirt * 0.82 - w.mud * 0.5) * (1 - slopeFactor * 0.5);
          const wSoil = Math.max(0.02, effRoad * 0.98 + wsDirt * 0.88 + (inFort ? 0.0 : townDirt * 0.90) + w.z1 * 0.12);
          const wMud = Math.max(0.02, w.mud * 0.95 + w.z2 * 0.65 + (inFort ? townDirt * 0.92 : 0.0));
          const wAsh = Math.max(0.0, w.z3 * 0.96);

          const sumW = Math.max(0.0001, wGrass + wSoil + wMud + wAsh);
          weights[i * 4] = wGrass / sumW;
          weights[i * 4 + 1] = wSoil / sumW;
          weights[i * 4 + 2] = wMud / sumW;
          weights[i * 4 + 3] = wAsh / sumW;
          cobbleWeights[i] = cob;

          let wetMask = 0;
          if (rInfo.inRiver) {
            wetMask = 1;
          } else if (rInfo.bankDist < 5.2) {
            const bt = 1 - rInfo.bankDist / 5.2;
            wetMask = bt * bt * (3 - 2 * bt);
          }
          const dSwamp = Math.hypot(x - SWAMP_BASIN_CENTER.x, z - SWAMP_BASIN_CENTER.z);
          if (dSwamp < 28) {
            const hDelta = hHere - SWAMP_WATER_LEVEL;
            if (hDelta < 0.55) {
              const sWet = Math.max(0, Math.min(1, (0.55 - hDelta) / 0.68)) * Math.max(0, 1 - Math.max(0, dSwamp - 20) / 8);
              wetMask = Math.max(wetMask, sWet);
            }
          }

          // Forecourt & town-square wheel ruts, wet mud road shoulders & worn doorway aprons
          let rutMask = 0;
          if (x >= 352 && x <= 448 && z >= 960 && z <= 1044) {
            const roadCx = z < 980 ? 400 : 400 + Math.sin((z - 980) * 0.10) * 2.2;
            const dxRoad = Math.abs(x - roadCx);
            // Twin worn wagon wheel-track ruts flanking road crown + muddy cobble shoulders
            if (z >= 962 && z <= 1020) {
              const wheelTrackL = Math.exp(-Math.pow((dxRoad - 1.38) / 0.78, 2));
              const wheelTrackSh = cob > 0.03 && cob < 0.86 ? (1 - Math.abs(cob - 0.36) / 0.50) : 0;
              rutMask = Math.max(rutMask, wheelTrackL * 0.82, Math.max(0, wheelTrackSh) * 0.94);
            }
            // Mud shoulders flanking the central plaza & branching Market / Ruins / Stables feeders
            if (cob > 0.04 && cob < 0.82) {
              rutMask = Math.max(rutMask, 0.78 * (1 - Math.abs(cob - 0.38) / 0.44));
            }
            // Left Market & Right Armory yard floors + threshold wear
            if (z >= 983 && z <= 999 && ((x >= 384 && x <= 395) || (x >= 405 && x <= 417))) {
              rutMask = Math.max(rutMask, 0.78);
            }
            if (townDirt > 0.05) {
              rutMask = Math.max(rutMask, townDirt * 0.90);
            }
          }
          wetRuts[i * 2] = wetMask;
          wetRuts[i * 2 + 1] = Math.min(1, Math.max(0, rutMask));
        }

        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.setAttribute('aTerrainWeights', new THREE.BufferAttribute(weights, 4));
        geom.setAttribute('aCobbleWeight', new THREE.BufferAttribute(cobbleWeights, 1));
        geom.setAttribute('aWetRut', new THREE.BufferAttribute(wetRuts, 2));
        geom.computeBoundingBox();
        geom.computeBoundingSphere();

        const chunkMesh = new THREE.Mesh(geom, terrainMat);
        chunkMesh.receiveShadow = true;
        chunkMesh.castShadow = false;
        chunkMesh.frustumCulled = false;
        this.scene.add(chunkMesh);
        this.terrainChunks.push({ obj: chunkMesh, minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
        builtCount++;
        if (builtCount % 26 === 0) {
          await yieldToFrame();
          if (this.destroyed) return;
        }
      }
    }
  }

  private buildStaticGroundContactAo(aoTex: THREE.CanvasTexture): void {
    const map = this.state.map;
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    const nVec = new THREE.Vector3();
    const qSlope = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();

    const pushAo = (wx: number, wz: number, sx: number, sz: number, yaw = 0, flatY?: number) => {
      const wy = (flatY ?? map.getHeight(wx, wz)) + 0.035;
      if (flatY !== undefined) {
        qSlope.identity();
      } else {
        const n = map.getNormal(wx, wz);
        nVec.set(n.x, n.y, n.z);
        qSlope.setFromUnitVectors(up, nVec);
      }
      if (yaw !== 0) {
        qYaw.setFromAxisAngle(up, yaw);
        qSlope.multiply(qYaw);
      }
      dummy.position.set(wx, wy, wz);
      dummy.quaternion.copy(qSlope);
      dummy.scale.set(sx, 1, sz);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    };

    for (const h of ASHENFORD_HOUSES) {
      pushAo(h.cx, h.cz, h.wSegs * 2.55, h.dSegs * 2.55, h.rotY, ASHENFORD_PLATEAU_Y);
    }
    for (const f of ASHENFORD_FACILITIES) {
      pushAo(f.cx, f.cz, Math.max(4.5, f.halfW * 2.1), Math.max(4.5, f.halfD * 2.1), f.rotY, ASHENFORD_PLATEAU_Y);
    }
    pushAo(WELL_POS.x, WELL_POS.z, 6.2, 6.2, 0, ASHENFORD_PLATEAU_Y);
    // Extra NormalBlending Contact AO under forecourt towers, market stalls, carts, armory shelter, ruins & stables
    pushAo(GATE_POS.x - 7.0, ASHENFORD_BOUNDS.minZ, 6.2, 6.8, 0, ASHENFORD_PLATEAU_Y);
    pushAo(GATE_POS.x + 7.0, ASHENFORD_BOUNDS.minZ, 6.2, 6.8, 0, ASHENFORD_PLATEAU_Y);
    pushAo(390.8, 987.4, 3.2, 2.6, 0.18, ASHENFORD_PLATEAU_Y);
    pushAo(391.4, 991.6, 3.2, 2.4, 1.42, ASHENFORD_PLATEAU_Y);
    pushAo(388.4, 995.2, 3.0, 2.4, 0.56, ASHENFORD_PLATEAU_Y);
    pushAo(409.6, 988.2, 4.4, 4.0, 0, ASHENFORD_PLATEAU_Y);
    pushAo(439.0, 1020.75, 7.2, 4.0, 0, ASHENFORD_PLATEAU_Y);
    pushAo(388.4, 1007.8, 3.2, 2.6, 0.42, ASHENFORD_PLATEAU_Y);
    pushAo(391.8, 1013.6, 3.2, 2.4, 1.48, ASHENFORD_PLATEAU_Y);

    for (const b of map.bridges) {
      const cY = Math.cos(b.yaw);
      const sY = Math.sin(b.yaw);
      for (const sgn of [-1, 1]) {
        const ax = b.x + sgn * (b.halfLength + 1.2) * sY;
        const az = b.z + sgn * (b.halfLength + 1.2) * cY;
        pushAo(ax, az, 9.5, 4.6, b.yaw);
      }
    }
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      pushAo(ws.x - 3.1, ws.z - 2.3, 4.2, 4.2, 0.55);
      pushAo(ws.x + 3.6, ws.z + 1.8, 3.2, 2.4, -0.85);
    }
    for (const p of map.pois) {
      if (p.kind === 'outpost') continue;
      pushAo(p.x, p.z, p.kind === 'watchtower' ? 9.5 : 7.5, p.kind === 'watchtower' ? 9.5 : 7.5, 0.35);
    }
    for (const t of map.trees) {
      if (t.x < 12 || t.x > WORLD_WIDTH - 12 || t.z < 12 || t.z > WORLD_DEPTH - 12) continue;
      const rad = 2.6 * t.scale;
      pushAo(t.x, t.z, rad, rad, t.yaw);
    }
    for (const p of map.props) {
      if (!p.kind.startsWith('rock')) continue;
      const rad = 2.4 * p.scale;
      pushAo(p.x, p.z, rad, rad, p.yaw);
    }

    if (matrices.length === 0) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = applyFogOfWar(
      new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        opacity: 0.88,
        blending: THREE.NormalBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      }),
      this.fogCtrl.uniforms
    );
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
    inst.instanceMatrix.needsUpdate = true;
    inst.renderOrder = 1;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    this.scene.add(inst);
  }

  private buildInstancedMistWisps(): void {
    const mistTex = this.mistTex ?? (() => {
      const t = new THREE.TextureLoader().load('./assets/world/sprites/mist_wisp_soft.webp');
      t.colorSpace = THREE.SRGBColorSpace;
      this.mistTex = t;
      this.ownedTextures.push(t);
      return t;
    })();

    const map = this.state.map;
    const anchors: typeof this.mistAnchors = [];

    // River 1 low channel wisps
    for (let x = 140; x <= 680; x += 48) {
      const z = map.river1CenterZ(x);
      anchors.push({
        x,
        y: WATER_LEVEL + 0.52 + (x % 3) * 0.14,
        z,
        sx: 11.5,
        sz: 6.5,
        yaw: Math.atan2(1, map.river1Slope(x)) * 0.5,
        phase: x * 0.05,
        speed: 0.32,
      });
    }
    // River 2 low channel wisps
    for (let x = 180; x <= 640; x += 54) {
      const z = map.river2CenterZ(x);
      anchors.push({
        x,
        y: WATER_LEVEL + 0.56 + (x % 4) * 0.14,
        z,
        sx: 12.0,
        sz: 6.8,
        yaw: 0.2,
        phase: x * 0.07,
        speed: 0.28,
      });
    }
    // Expanded 2x Sunken Outpost Peat Swamp mist wisps
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rad = 3.5 + (i % 4) * 4.8;
      const mx = SWAMP_BASIN_CENTER.x + Math.cos(a) * rad;
      const mz = SWAMP_BASIN_CENTER.z + Math.sin(a) * rad;
      anchors.push({
        x: mx,
        y: SWAMP_WATER_LEVEL + 0.48 + (i % 3) * 0.24,
        z: mz,
        sx: 9.5 + (i % 3) * 1.6,
        sz: 7.5 + (i % 2) * 1.4,
        yaw: i * 0.85,
        phase: i * 0.65,
        speed: 0.24,
      });
    }
    // Zone 2 Spore Mire hollows mist wisps
    for (let i = 0; i < 16; i++) {
      const mx = 145 + ((i * 79) % 490);
      const mz = 395 + ((i * 67) % 255);
      anchors.push({
        x: mx,
        y: map.getHeight(mx, mz) + 0.72,
        z: mz,
        sx: 13.5,
        sz: 9.5,
        yaw: i * 1.1,
        phase: i * 0.9,
        speed: 0.22,
      });
    }

    this.mistAnchors = anchors;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = applyFogOfWar(
      new THREE.MeshBasicMaterial({
        map: mistTex,
        color: 0xc2d0c8,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      this.fogCtrl.uniforms
    );
    const inst = new THREE.InstancedMesh(geo, mat, anchors.length);
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      this.mistDummy.position.set(a.x, a.y, a.z);
      this.mistDummy.rotation.set(0.06, a.yaw, 0);
      this.mistDummy.scale.set(a.sx, 1, a.sz);
      this.mistDummy.updateMatrix();
      inst.setMatrixAt(i, this.mistDummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    inst.renderOrder = 3;
    this.scene.add(inst);
    this.mistInst = inst;
  }

  private buildDecalRingBuffer(): void {
    const geo = new THREE.PlaneGeometry(1.05, 1.45);
    geo.rotateX(-Math.PI / 2);
    const texLoader = new THREE.TextureLoader();

    const makeBucket = (kind: TrackBucketKind) => {
      const tex: THREE.Texture =
        kind === 'cart'
          ? (() => {
              const t = texLoader.load('./assets/world/sprites/cart_rut_decal.webp');
              t.colorSpace = THREE.SRGBColorSpace;
              t.wrapS = THREE.ClampToEdgeWrapping;
              t.wrapT = THREE.ClampToEdgeWrapping;
              return t;
            })()
          : createTrackTexture(kind);
      this.ownedTextures.push(tex);
      const mat = applyFogOfWar(
        new THREE.MeshBasicMaterial({
          map: tex,
          color: kind === 'cart' ? 0xd2c4b4 : 0x2c2218,
          transparent: true,
          opacity: kind === 'cart' ? 0.26 : 0.28,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
        this.fogCtrl.uniforms
      );
      const inst = new THREE.InstancedMesh(geo, mat, DECAL_POOL_SIZE);
      inst.count = DECAL_POOL_SIZE;
      inst.visible = false;
      inst.renderOrder = 1;
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = false;
      for (let i = 0; i < DECAL_POOL_SIZE; i++) {
        inst.setMatrixAt(i, this._decalZeroMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      return { inst, dirty: false, activeCount: 0 };
    };

    this.trackBuckets = {
      boots: makeBucket('boots'),
      mule: makeBucket('mule'),
      cart: makeBucket('cart'),
    };
  }

  private stampTrackDecal(x: number, z: number, moveDx: number, moveDz: number): void {
    const yaw = Math.atan2(moveDx, moveDz);
    const sideSign = this.decalLeftSide ? -1 : 1;
    this.decalLeftSide = !this.decalLeftSide;
    const len = Math.max(0.001, Math.hypot(moveDx, moveDz));
    const bucket: TrackBucketKind =
      this.state.transport === 'cart' ? 'cart' : this.state.transport === 'mule' ? 'mule' : 'boots';
    const spread = bucket === 'cart' ? 0 : 0.36 * sideSign;
    const sx = (-moveDz / len) * spread;
    const sz = (moveDx / len) * spread;

    const dx = x + sx;
    const dz = z + sz;
    const y = this.state.map.getHeight(dx, dz) + 0.04;
    const n = this.state.map.getNormal(dx, dz);

    this._vA.set(n.x, n.y, n.z);
    this._decalQuat.setFromUnitVectors(this._up, this._vA);
    this._decalYawQuat.setFromAxisAngle(this._up, yaw);
    this._decalQuat.multiply(this._decalYawQuat);

    this._decalDummy.position.set(dx, y, dz);
    this._decalDummy.quaternion.copy(this._decalQuat);
    this._decalDummy.scale.setScalar(bucket === 'cart' ? 0.85 : 0.65);
    this._decalDummy.updateMatrix();

    // Evict oldest slot if pool full (preserving older track types across [T] switches)
    const evicted = this.trackRing[this.trackRingCursor];
    if (evicted) {
      const evBucket = this.trackBuckets[evicted.bucket];
      evBucket.inst.setMatrixAt(evicted.idx, this._decalZeroMat);
      evBucket.activeCount = Math.max(0, evBucket.activeCount - 1);
      evBucket.inst.visible = evBucket.activeCount > 0;
      evBucket.dirty = true;
    }

    const writeIdx = this.trackWriteCursor[bucket];
    this.trackWriteCursor[bucket] = (writeIdx + 1) % DECAL_POOL_SIZE;
    this.trackRing[this.trackRingCursor] = { bucket, idx: writeIdx };
    this.trackRingCursor = (this.trackRingCursor + 1) % DECAL_POOL_SIZE;

    const tb = this.trackBuckets[bucket];
    tb.inst.setMatrixAt(writeIdx, this._decalDummy.matrix);
    tb.activeCount++;
    tb.inst.visible = true;
    tb.dirty = true;
  }

  private buildAtmosphereParticles(): void {
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particleOffsets[i * 3] = (Math.random() - 0.5) * 44;
      this.particleOffsets[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      this.particleOffsets[i * 3 + 2] = (Math.random() - 0.5) * 44;
      pos[i * 3] = this.state.partyX + this.particleOffsets[i * 3];
      pos[i * 3 + 1] = this.particleOffsets[i * 3 + 1];
      pos[i * 3 + 2] = this.state.partyZ + this.particleOffsets[i * 3 + 2];
    }
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const texLoader = new THREE.TextureLoader();
    const mistTex = texLoader.load('./assets/world/sprites/mist_wisp_soft.webp');
    mistTex.colorSpace = THREE.SRGBColorSpace;
    this.mistTex = mistTex;
    this.ownedTextures.push(mistTex);

    this.particlesMat = new THREE.PointsMaterial({
      map: mistTex,
      color: 0x9b82c8,
      size: 0.72,
      transparent: true,
      alphaTest: 0.01,
      opacity: 0,
      depthWrite: false,
    });
    this.particlesPoints = new THREE.Points(geom, this.particlesMat);
    this.particlesPoints.frustumCulled = false;
    this.scene.add(this.particlesPoints);
  }

  private updateAtmosphereParticles(dt: number, weights: { z2: number; z3: number }): void {
    const intensity = Math.max(weights.z2, weights.z3);
    if (intensity < 0.08) {
      this.particlesPoints.visible = false;
      return;
    }
    this.particlesPoints.visible = true;
    this.particlesMat.opacity = Math.min(0.65, intensity * 0.65);

    this._cA.setHex(0x9b66ff);
    this._cB.setHex(0xff8442);
    this.particlesMat.color.copy(this._cA).lerp(this._cB, weights.z3 / Math.max(0.01, weights.z2 + weights.z3));

    const pos = this.particlesPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const driftDir = weights.z3 >= weights.z2 ? 1.15 : 0.45;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particleOffsets[i * 3] += Math.sin(i + this.dreadFlickerPhase * 0.4) * dt * 0.55;
      this.particleOffsets[i * 3 + 1] += dt * driftDir;
      if (this.particleOffsets[i * 3 + 1] > 6.5) this.particleOffsets[i * 3 + 1] = 0.4;
      if (this.particleOffsets[i * 3] > 22) this.particleOffsets[i * 3] -= 44;
      if (this.particleOffsets[i * 3] < -22) this.particleOffsets[i * 3] += 44;

      arr[i * 3] = this.state.partyX + this.particleOffsets[i * 3];
      arr[i * 3 + 1] = this.state.map.getHeight(arr[i * 3], this.state.partyZ + this.particleOffsets[i * 3 + 2]) + this.particleOffsets[i * 3 + 1];
      arr[i * 3 + 2] = this.state.partyZ + this.particleOffsets[i * 3 + 2];
    }
    pos.needsUpdate = true;
  }

  private allocContactShadow(x: number, y: number, z: number, scale = 1.0, visible = true): number {
    const recycled = this.freeShadowIndices.pop();
    if (recycled !== undefined) {
      this.setContactShadow(recycled, x, y, z, scale, visible);
      return recycled;
    }
    const idx = this.shadowAllocCount++;
    if (idx < 96) {
      this.contactShadowsInst.count = this.shadowAllocCount;
      this.setContactShadow(idx, x, y, z, scale, visible);
    }
    return idx;
  }

  private setContactShadow(idx: number, x: number, y: number, z: number, scale = 1.0, visible = true): void {
    if (idx < 0 || idx >= 96) return;
    this._shadowDummy.position.set(x, y + 0.035, z);
    if (visible && scale > 0.01) {
      const n = this.state.map.getNormal(x, z);
      this._vA.set(n.x, n.y, n.z);
      this._shadowDummy.quaternion.setFromUnitVectors(this._up, this._vA);
    } else {
      this._shadowDummy.quaternion.identity();
    }
    this._shadowDummy.scale.setScalar(visible ? scale : 0);
    this._shadowDummy.updateMatrix();
    this.contactShadowsInst.setMatrixAt(idx, this._shadowDummy.matrix);
    this.shadowDirty = true;
  }

  private async loadAllAssets(startTimeMs: number): Promise<void> {
    const loader = createWorldGltfLoader();
    const assetPaths = [
      'assets/world/animations/mixamo_clips.glb',
      'assets/world/npcs/quaternius_anims.glb',
      'assets/world/characters/torin_paladin.glb',
      'assets/world/characters/rowan_erika.glb',
      'assets/world/characters/pip_heraklios.glb',
      'assets/world/characters/bramwell_brute.glb',
      'assets/world/characters/tamsin_dreyar.glb',
      'assets/world/characters/oona_arissa.glb',
      'assets/world/characters/guard_castle.glb',
      'assets/world/npcs/Female_Peasant.glb',
      'assets/world/npcs/Female_Ranger.glb',
      'assets/world/npcs/Male_Peasant.glb',
      'assets/world/npcs/Male_Ranger.glb',
      'assets/world/characters/mob_romero.glb',
      'assets/world/characters/mob_zombiegirl.glb',
      'assets/world/characters/mob_drake.glb',
      'assets/world/characters/mob_parasite.glb',
      'assets/world/characters/mob_maynard.glb',
      'assets/world/characters/mob_brady.glb',
      'assets/world/characters/mob_skeletonzombie.glb',
      'assets/world/characters/mob_warzombie.glb',
      'assets/world/characters/boss_maw.glb',
      'assets/world/characters/boss_warrok.glb',
      'assets/world/characters/boss_mutant.glb',
      'assets/world/animals/Donkey.glb',
      'assets/world/animals/Wolf.glb',
      'assets/world/animals/Stag.glb',
      'assets/world/animals/Fox.glb',
      'assets/world/animals/Horse.glb',
      'assets/world/village/Wall_UnevenBrick_Straight.glb',
      'assets/world/village/Wall_Plaster_Straight.glb',
      'assets/world/village/Wall_Plaster_Door_Round.glb',
      'assets/world/village/Wall_Plaster_Window_Wide_Flat.glb',
      'assets/world/village/Wall_Arch.glb',
      'assets/world/village/Roof_RoundTiles_4x6.glb',
      'assets/world/village/Overhang_Roof_Plaster.glb',
      'assets/world/village/Prop_Brick2.glb',
      'assets/world/village/Floor_UnevenBrick.glb',
      'assets/world/village/Roof_Log.glb',
      'assets/world/village/Prop_Crate.glb',
      'assets/world/village/Prop_Wagon.glb',
      'assets/world/village/Prop_WoodenFence_Single.glb',
      'assets/world/nature/CommonTree_1.glb',
      'assets/world/nature/Bush_Common.glb',
      'assets/world/props/ruin_castle.glb',
      'assets/world/props/ruin_forge.glb',
      'assets/world/props/ruin_well.glb',
      'assets/world/props/village_cart.glb',
      'assets/world/props/village_stall.glb',
      'assets/world/props/village_barrel.glb',
      'assets/world/props/prop_firewood.glb',
      'assets/world/props/prop_lantern.glb',
      'assets/world/props/prop_banner.glb',
      'assets/world/props/prop_anvil.glb',
      'assets/world/props/prop_grindstone.glb',
      'assets/world/props/prop_cauldron.glb',
      'assets/world/props/prop_potions.glb',
      'assets/world/props/prop_hay_bale.glb',
      'assets/world/props/prop_water_trough.glb',
      'assets/world/props/prop_weapon_rack.glb',
      'assets/world/props/prop_training_dummy.glb',
      'assets/world/props/prop_archery_target.glb',
      'assets/world/props/prop_signpost.glb',
      'assets/world/props/prop_shield.glb',
      'assets/world/props/prop_spear.glb',
      'assets/world/props/foliage_bush.glb',
      'assets/world/props/foliage_wildflowers.glb',
      'assets/world/props/siege_tent.glb',
      'assets/world/props/mush_amethyst.glb',
      'assets/world/props/mush_conk.glb',
      'assets/world/props/mush_bolete.glb',
      'assets/world/props/mush_inky.glb',
      'assets/world/props/palisade_cheval.glb',
      'assets/world/props/palisade_stakes.glb',
      'assets/world/props/palisade_barricade.glb',
      'assets/world/remaster/conifer_fir.glb',
      'assets/world/remaster/conifer_pine.glb',
      'assets/world/remaster/conifer_dead_1.glb',
      'assets/world/remaster/conifer_dead_2.glb',
      'assets/world/remaster/oak_green.glb',
      'assets/world/remaster/cliff_craggy_a.glb',
      'assets/world/remaster/cliff_craggy_b.glb',
      'assets/world/remaster/cliff_craggy_c.glb',
      'assets/world/remaster/ashenford_tower.glb',
      'assets/world/remaster/ashenford_wall_segment.glb',
      'assets/world/remaster/ruined_watchtower.glb',
      'assets/world/remaster/sunken_outpost.glb',
      'assets/world/remaster/overgrown_wagon.glb',
      'assets/world/remaster/siege_cannon.glb',
      'assets/world/biome/grass_marram.glb',
      'assets/world/biome/grass_cheat.glb',
      'assets/world/biome/grass_common.glb',
      'assets/world/biome/fern_deer.glb',
      'assets/world/biome/fungus_morel.glb',
      'assets/world/biome/fungus_bird.glb',
      'assets/world/biome/debris_mossy_fallen.glb',
      'assets/world/biome/debris_splintered_stump.glb',
      'assets/world/biome/debris_exposed_root_fan.glb',
      'assets/world/biome/debris_oak_leaf_litter.glb',
      'assets/world/biome/tree_english_oak.glb',
      'assets/world/biome/tree_english_oak_dead.glb',
      'assets/world/gate55/house_var_1.glb',
      'assets/world/gate55/house_var_2.glb',
      'assets/world/gate55/house_var_3.glb',
      'assets/world/gate55/house_var_4.glb',
      'assets/world/gate55/fence_split_rail.glb',
      'assets/world/gate55/cart_wood.glb',
      'assets/world/gate55/barrel_cluster.glb',
      'assets/world/gate55/crate_cluster.glb',
      'assets/world/gate55/sack_prop.glb',
      'assets/world/gate55/banner_gate.glb',
      'assets/world/gate55/weapon_rack.glb',
      'assets/world/gate55/palisade_log.glb',
      'assets/world/gate55/siege_tent.glb',
      'assets/world/gate56/house56_var_1.glb',
      'assets/world/gate56/house56_var_2.glb',
      'assets/world/gate56/house56_var_3.glb',
      'assets/world/gate56/house56_var_4.glb',
      'assets/world/gate56/qv_tower_roof.glb',
      'assets/world/gate56/qv_vine_1.glb',
      'assets/world/gate56/qv_vine_2.glb',
      'assets/world/gate56/qv_vine_3.glb',
      'assets/world/gate56/ruin_smithy_56.glb',
      'assets/world/gate56/ruin_apothecary_56.glb',
      'assets/world/gate56/md_stakes_row.glb',
      'assets/world/gate56/fp_stall.glb',
      'assets/world/gate56/fp_stall_cart.glb',
      'assets/world/gate56/fp_crate_apple.glb',
      'assets/world/gate56/fp_crate_carrot.glb',
      'assets/world/gate56/fp_barrel_apples.glb',
      'assets/world/gate56/fp_barrel.glb',
      'assets/world/gate56/fp_barrel_holder.glb',
      'assets/world/gate56/fp_crate_wood.glb',
      'assets/world/gate56/fp_bag.glb',
      'assets/world/gate56/fp_anvil_log.glb',
      'assets/world/gate56/fp_whetstone.glb',
      'assets/world/gate56/fp_workbench.glb',
      'assets/world/gate56/fp_cauldron.glb',
      'assets/world/gate56/fp_lantern_wall.glb',
      'assets/world/gate56/fp_weapon_stand.glb',
      'assets/world/gate56/fp_banner_wall.glb',
      'assets/world/gate56/fp_bench.glb',
      'assets/world/gate56/fp_bucket_wood.glb',
      'assets/world/gate56/fp_dummy.glb',
    ];

    let loadedCount = 0;
    const totalCount = assetPaths.length + GATE56B_KEYS.length + GATE57_MODEL_KEYS.length + GATE57_NATURE_KEYS.length;
    this.assetsTotalCount = totalCount;
    EventBus.emit('loading:progress', { loaded: 0, total: totalCount, done: false });

    const loadG = (assetPath: string): Promise<GLTF> =>
      loader.loadAsync(`./${assetPath}`).then((gltf) => {
        loadedCount++;
        EventBus.emit('loading:progress', { loaded: loadedCount, total: totalCount, done: false });
        return gltf;
      });

    const gate56bPromise = Promise.all(
      GATE56B_KEYS.map(async (k) => [k, await loadG(`assets/world/gate56b/${k}.glb`)] as const)
    ).then((entries) => Object.fromEntries(entries) as Record<Gate56bAssetKey, GLTF>);

    const gate57Promise = Promise.all(
      GATE57_MODEL_KEYS.map(async (k) => [k, await loadG(`assets/world/gate57/${k}.glb`)] as const)
    ).then((entries) => Object.fromEntries(entries) as Record<Gate57ModelKey, GLTF>);

    const gate57NaturePromise = Promise.all(
      GATE57_NATURE_KEYS.map(async (k) => [k, await loadG(`assets/world/gate57/nature/${k}.glb`)] as const)
    ).then((entries) => Object.fromEntries(entries) as Record<Gate57NatureKey, GLTF>);

    const [
      [
        mixamoClipsGltf,
        quaterniusAnimsGltf,
        torinGltf,
        rowanGltf,
        pipGltf,
        bramwellGltf,
        tamsinGltf,
        oonaGltf,
        guardGltf,
        femalePeasantGltf,
        femaleRangerGltf,
        malePeasantGltf,
        maleRangerGltf,
        romeroGltf,
        zombiegirlGltf,
        drakeGltf,
        parasiteGltf,
        maynardGltf,
        bradyGltf,
        skeletonzombieGltf,
        warzombieGltf,
        bossMawGltf,
        bossWarrokGltf,
        bossMutantGltf,
        donkeyGltf,
        wolfGltf,
        stagGltf,
        foxGltf,
        horseGltf,
        wallBrickGltf,
        wallPlasterGltf,
        wallPlasterDoorGltf,
        wallPlasterWinGltf,
        wallArchGltf,
        roof4x6Gltf,
        overhangPlasterGltf,
        propBrick2Gltf,
        floorBrickGltf,
        roofLogGltf,
        crateGltf,
        wagonGltf,
        fenceGltf,
        common1Gltf,
        bushGltf,
        _ruinCastleGltf,
        ruinForgeGltf,
        ruinWellGltf,
        villageCartGltf,
        villageStallGltf,
        villageBarrelGltf,
        propFirewoodGltf,
        propLanternGltf,
        propBannerGltf,
        propAnvilGltf,
        propGrindstoneGltf,
        propCauldronGltf,
        propPotionsGltf,
        propHayBaleGltf,
        propWaterTroughGltf,
        propWeaponRackGltf,
        propTrainingDummyGltf,
        propArcheryTargetGltf,
        propSignpostGltf,
        _propShieldGltf,
        _propSpearGltf,
        foliageBushGltf,
        foliageWildflowersGltf,
        _siegeTentGltf,
        mushAmethystGltf,
        _mushConkGltf,
        _mushBoleteGltf,
        _mushInkyGltf,
        palisadeChevalGltf,
        palisadeStakesGltf,
        palisadeBarricadeGltf,
        coniferFirGltf,
        coniferPineGltf,
        coniferDead1Gltf,
        _coniferDead2Gltf,
        oakGreenGltf,
        cliffCraggyAGltf,
        cliffCraggyBGltf,
        cliffCraggyCGltf,
        ashenfordTowerGltf,
        ashenfordWallSegGltf,
        ruinedWatchtowerGltf,
        _sunkenOutpostGltf,
        overgrownWagonGltf,
        siegeCannonGltf,
        bioGrassMarramGltf,
        bioGrassCheatGltf,
        bioGrassCommonGltf,
        bioFernDeerGltf,
        bioFungusMorelGltf,
        bioFungusBirdGltf,
        bioDebrisFallenGltf,
        bioDebrisStumpGltf,
        bioDebrisRootGltf,
        bioDebrisLeafGltf,
        bioOakGltf,
        bioOakDeadGltf,
        houseVar1Gltf,
        houseVar2Gltf,
        houseVar3Gltf,
        houseVar4Gltf,
        fenceSplitRailGltf,
        cartWoodGltf,
        barrelClusterGltf,
        crateClusterGltf,
        sackPropGltf,
        bannerGateGltf,
        weaponRack55Gltf,
        palisadeLog55Gltf,
        siegeTent55Gltf,
        house56Var1Gltf,
        house56Var2Gltf,
        house56Var3Gltf,
        house56Var4Gltf,
        qvTowerRoofGltf,
        qvVine1Gltf,
        qvVine2Gltf,
        qvVine3Gltf,
        ruinSmithy56Gltf,
        ruinApothecary56Gltf,
        mdStakesRowGltf,
        fpStallGltf,
        fpStallCartGltf,
        fpCrateAppleGltf,
        fpCrateCarrotGltf,
        fpBarrelApplesGltf,
        fpBarrelGltf,
        fpBarrelHolderGltf,
        fpCrateWoodGltf,
        fpBagGltf,
        fpAnvilLogGltf,
        fpWhetstoneGltf,
        fpWorkbenchGltf,
        fpCauldronGltf,
        fpLanternWallGltf,
        fpWeaponStandGltf,
        fpBannerWallGltf,
        fpBenchGltf,
        fpBucketWoodGltf,
        fpDummyGltf,
      ],
      gate56b,
      gate57,
      gate57Nature,
    ] = await Promise.all([Promise.all(assetPaths.map(loadG)), gate56bPromise, gate57Promise, gate57NaturePromise]);
    if (this.destroyed) return;
    await yieldToFrame();
    if (this.destroyed) return;

    calibrateDarkWoodTemplate(bioDebrisStumpGltf.scene, 0x44372b, 0.22);
    calibrateDarkWoodTemplate(bioDebrisRootGltf.scene, 0x3d342b, 0.22);
    calibrateDarkWoodTemplate(bioDebrisFallenGltf.scene, 0x463a2e, 0.22);
    calibrateDarkWoodTemplate(bioFungusMorelGltf.scene, 0x5a4c3d, 0.22);
    calibrateDarkWoodTemplate(bioFungusBirdGltf.scene, 0x50463a, 0.22);

    for (const animGltf of [
      torinGltf,
      rowanGltf,
      pipGltf,
      bramwellGltf,
      tamsinGltf,
      oonaGltf,
      guardGltf,
      femalePeasantGltf,
      femaleRangerGltf,
      malePeasantGltf,
      maleRangerGltf,
      romeroGltf,
      zombiegirlGltf,
      drakeGltf,
      parasiteGltf,
      maynardGltf,
      bradyGltf,
      skeletonzombieGltf,
      warzombieGltf,
      bossMawGltf,
      bossWarrokGltf,
      bossMutantGltf,
      donkeyGltf,
      wolfGltf,
      stagGltf,
      foxGltf,
      horseGltf,
    ]) {
      optimizeSkinnedTemplate(animGltf.scene);
    }

    applyIdempotentWeathering(warzombieGltf.scene, 'mob_warzombie');
    applyIdempotentWeathering(guardGltf.scene, 'guard_castle');

    const mixamoClips = mixamoClipsGltf.animations;
    const npcClips = quaterniusAnimsGltf.animations;

    const townTexLoader = new THREE.TextureLoader();
    const loadTownTex = (rel: string, isAlbedo: boolean): THREE.Texture => {
      const t = townTexLoader.load(`./${rel}`);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1.2, 1.2);
      t.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      this.ownedTextures.push(t);
      return t;
    };
    const plasterAlbedo = loadTownTex('assets/world/textures/ashenford_plaster_albedo.webp', true);
    const plasterNor = loadTownTex('assets/world/textures/ashenford_plaster_nor.webp', false);
    const roofAlbedo = loadTownTex('assets/world/textures/ashenford_roof_albedo.webp', true);
    const roofNor = loadTownTex('assets/world/textures/ashenford_roof_nor.webp', false);
    const woodAlbedo = loadTownTex('assets/world/pbr_55/wood_diff.webp', true);
    const woodNor = loadTownTex('assets/world/pbr_55/wood_nor.webp', false);
    const woodRough = loadTownTex('assets/world/pbr_55/wood_rough.webp', false);
    const castleWallDiff = loadTownTex('assets/world/pbr_56/castle_wall_diff.webp', true);
    const castleWallNor = loadTownTex('assets/world/pbr_56/castle_wall_nor.webp', false);
    const castleWallRough = loadTownTex('assets/world/pbr_56/castle_wall_rough.webp', false);
    const roofSlatesDiff = loadTownTex('assets/world/pbr_56/roof_slates_diff.webp', true);
    const roofSlatesNor = loadTownTex('assets/world/pbr_56/roof_slates_nor.webp', false);
    const roofSlatesRough = loadTownTex('assets/world/pbr_56/roof_slates_rough.webp', false);
    const mossyCobbleDiff = loadTownTex('assets/world/pbr_56/mossy_cobble_diff.webp', true);
    const mossyCobbleNor = loadTownTex('assets/world/pbr_56/mossy_cobble_nor.webp', false);
    const mossyCobbleRough = loadTownTex('assets/world/pbr_56/mossy_cobble_rough.webp', false);
    const cliffRockDiff = loadTownTex('assets/world/pbr_57/cliff_rock_diff.webp', true);
    const cliffRockNor = loadTownTex('assets/world/pbr_57/cliff_rock_nor.webp', false);
    const cliffRockRough = loadTownTex('assets/world/pbr_57/cliff_rock_rough.webp', false);
    const loadSpriteTex = (rel: string): THREE.Texture => {
      const t = townTexLoader.load(`./${rel}`);
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      this.ownedTextures.push(t);
      return t;
    };
    const door1Tex = loadSpriteTex('assets/world/sprites/door_1.webp');
    const door2Tex = loadSpriteTex('assets/world/sprites/door_2.webp');
    const windowDayTex = loadSpriteTex('assets/world/sprites/window_day.webp');
    const windowNightTex = loadSpriteTex('assets/world/sprites/window_night_glow.webp');

    // 1. Organic 100x68m Ashenford Garrison-Town
    const villageRes = buildAshenfordFortress(
      this.state.map,
      {
        wallBrick: wallBrickGltf.scene,
        wallPlaster: wallPlasterGltf.scene,
        wallPlasterDoor: wallPlasterDoorGltf.scene,
        wallPlasterWindow: wallPlasterWinGltf.scene,
        wallArch: wallArchGltf.scene,
        roof4x6: roof4x6Gltf.scene,
        overhangPlaster: overhangPlasterGltf.scene,
        propBrick2: propBrick2Gltf.scene,
        floorBrick: floorBrickGltf.scene,
        roofLog: roofLogGltf.scene,
        crate: crateGltf.scene,
        wagon: wagonGltf.scene,
        fence: fenceGltf.scene,
        shadeTree: oakGreenGltf.scene,
        donkeyGltf,
        horseGltf,
        ruinWell: ruinWellGltf.scene,
        ruinForge: ruinForgeGltf.scene,
        villageCart: villageCartGltf.scene,
        villageStall: villageStallGltf.scene,
        villageBarrel: villageBarrelGltf.scene,
        propAnvil: propAnvilGltf.scene,
        propGrindstone: propGrindstoneGltf.scene,
        propCauldron: propCauldronGltf.scene,
        propPotions: propPotionsGltf.scene,
        propHayBale: propHayBaleGltf.scene,
        propWaterTrough: propWaterTroughGltf.scene,
        propWeaponRack: propWeaponRackGltf.scene,
        propTrainingDummy: propTrainingDummyGltf.scene,
        propArcheryTarget: propArcheryTargetGltf.scene,
        foliageBush: foliageBushGltf.scene,
        foliageWildflowers: foliageWildflowersGltf.scene,
        remasterTower: ashenfordTowerGltf.scene,
        remasterWall: ashenfordWallSegGltf.scene,
        plasterAlbedo,
        plasterNor,
        roofAlbedo,
        roofNor,
        stoneAlbedo: this.villageStoneTextures?.stoneAlbedo,
        stoneNor: this.villageStoneTextures?.stoneNor,
        cobbleAlbedo: this.villageStoneTextures?.cobbleAlbedo,
        cobbleNor: this.villageStoneTextures?.cobbleNor,
        woodAlbedo,
        woodNor,
        woodRough,
        castleWallDiff,
        castleWallNor,
        castleWallRough,
        roofSlatesDiff,
        roofSlatesNor,
        roofSlatesRough,
        mossyCobbleDiff,
        mossyCobbleNor,
        mossyCobbleRough,
        houseVars: [houseVar1Gltf.scene, houseVar2Gltf.scene, houseVar3Gltf.scene, houseVar4Gltf.scene],
        house56Vars: [house56Var1Gltf.scene, house56Var2Gltf.scene, house56Var3Gltf.scene, house56Var4Gltf.scene],
        qvTowerRoof: qvTowerRoofGltf.scene,
        qvVines: [qvVine1Gltf.scene, qvVine2Gltf.scene, qvVine3Gltf.scene],
        ruinSmithy56: ruinSmithy56Gltf.scene,
        ruinApothecary56: ruinApothecary56Gltf.scene,
        mdStakesRow: mdStakesRowGltf.scene,
        fpStall: fpStallGltf.scene,
        fpStallCart: fpStallCartGltf.scene,
        fpCrateApple: fpCrateAppleGltf.scene,
        fpCrateCarrot: fpCrateCarrotGltf.scene,
        fpBarrelApples: fpBarrelApplesGltf.scene,
        fpBarrel: fpBarrelGltf.scene,
        fpBarrelHolder: fpBarrelHolderGltf.scene,
        fpCrateWood: fpCrateWoodGltf.scene,
        fpBag: fpBagGltf.scene,
        fpAnvilLog: fpAnvilLogGltf.scene,
        fpWhetstone: fpWhetstoneGltf.scene,
        fpWorkbench: fpWorkbenchGltf.scene,
        fpCauldron: fpCauldronGltf.scene,
        fpLanternWall: fpLanternWallGltf.scene,
        fpWeaponStand: fpWeaponStandGltf.scene,
        fpBannerWall: fpBannerWallGltf.scene,
        fpBench: fpBenchGltf.scene,
        fpBucketWood: fpBucketWoodGltf.scene,
        fpDummy: fpDummyGltf.scene,
        fenceSplitRail: fenceSplitRailGltf.scene,
        cartWood: cartWoodGltf.scene,
        barrelCluster: barrelClusterGltf.scene,
        crateCluster: crateClusterGltf.scene,
        sackProp: sackPropGltf.scene,
        bannerGate: bannerGateGltf.scene,
        weaponRack55: weaponRack55Gltf.scene,
        door1Tex,
        door2Tex,
        windowDayTex,
        windowNightTex,
      },
      this.fogCtrl.uniforms,
      (src) => SkeletonUtils.clone(src),
      this.windUniforms
    );
    this.scene.add(villageRes.group);
    this.villageGroup = villageRes.group;
    this.villageUpdateWindows = villageRes.updateWindowLighting;
    this.villageUpdateSmoke = villageRes.updateSmoke ?? null;
    this.villageSetGfxQuality = villageRes.setGfxQuality ?? null;
    this.villageSetGfxQuality?.(this.state.gfxQuality);
    this.torchFlames.push(...villageRes.flameMeshes);
    this.firePositions.push(...villageRes.firePositions);
    this.facilityAnchors = villageRes.facilityAnchors;
    this.villageSlots = villageRes.slots;
    for (const lu of villageRes.livestockUnits) {
      this.townUnitRoots.add(lu.root);
      this.cullableUnits.push({ root: lu.root, shadowIdx: -1, shadowScale: 1.0, mixer: lu.mixer, visRadius: 34, animRadius: 24 });
    }
    for (const anchorDef of villageRes.lightAnchors) {
      const anc: LightAnchor =
        anchorDef instanceof THREE.Vector3
          ? { pos: anchorDef, color: 0xff9b3b, intensity: 4.2, distance: 20 }
          : {
              pos: anchorDef.pos,
              color: anchorDef.color ?? 0xff9b3b,
              intensity: anchorDef.intensity ?? 4.2,
              distance: anchorDef.distance ?? 20,
              nightOnly: anchorDef.nightOnly,
            };
      this.lightAnchors.push(anc);
      this.facilityLightAnchors.push(anc);
    }
    this.syncVillageVisuals();

    // 2. Static 100x100m Nature Macro-Chunks (Zero oak_autumn confetti; Z3 uses burned oak from biome_treegen)
    const natureAssets: Record<string, { scene: THREE.Object3D; tint?: number; strength?: number; isTree: boolean }> = {
      pine2: { scene: coniferFirGltf.scene, tint: 0x5d724c, strength: 0.14, isTree: true },
      pine_alt: { scene: coniferPineGltf.scene, tint: 0x556c47, strength: 0.14, isTree: true },
      common1: { scene: oakGreenGltf.scene, tint: 0x6f844e, strength: 0.12, isTree: true },
      twisted1: { scene: coniferPineGltf.scene, tint: 0x4b5842, strength: 0.44, isTree: true },
      dead1: { scene: coniferFirGltf.scene, tint: 0x44423f, strength: 0.56, isTree: true },
      dead2: { scene: coniferDead1Gltf.scene, tint: 0x454042, strength: 0.25, isTree: true },
      rock1: { scene: cliffCraggyAGltf.scene, tint: 0x625f58, strength: 0.24, isTree: false },
      rock2: { scene: cliffCraggyBGltf.scene, tint: 0x4b4a45, strength: 0.42, isTree: false },
      rock3: { scene: cliffCraggyCGltf.scene, tint: 0x444043, strength: 0.42, isTree: false },
      bush: { scene: bushGltf.scene, tint: 0x9cb86e, strength: 0.25, isTree: false },
      foliage_bush: { scene: foliageBushGltf.scene, tint: 0x8ea85e, strength: 0.22, isTree: false },
      foliage_wildflowers: { scene: foliageWildflowersGltf.scene, isTree: false },
      mush_amethyst: { scene: bioFungusMorelGltf.scene, tint: 0x5a4c3d, strength: 0.35, isTree: false },
      mush_conk: { scene: bioFungusMorelGltf.scene, tint: 0x5a4c3d, strength: 0.35, isTree: false },
      mush_bolete: { scene: bioFungusMorelGltf.scene, tint: 0x5a4c3d, strength: 0.35, isTree: false },
      mush_inky: { scene: bioFungusMorelGltf.scene, tint: 0x5a4c3d, strength: 0.35, isTree: false },
    };

    const pickTreeColorHex = (zone: 1 | 2 | 3, kind: string, v: number): number => {
      if (zone === 3) return v < 0.5 ? 0x6b635e : 0x56504d;
      if (zone === 2) return v < 0.5 ? 0x6b7c56 : 0x777e5b;
      if (kind.startsWith('common')) {
        if (v < 0.32) return 0xd8c896;
        if (v < 0.62) return 0xcfd69d;
        return 0xc2d8a8;
      }
      if (v < 0.35) return 0xc5d6ae;
      if (v < 0.72) return 0xd2deb8;
      return 0xdcd29f;
    };

    // Extract mossy Leaves_NormalTree texture so Bush_Common uses vibrant Z1 green instead of dark reddish Leaves_TwistedTree
    let commonLeafTex: THREE.Texture | null = null;
    common1Gltf.scene.traverse((child) => {
      if (commonLeafTex) return;
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial && (m.name || '').toLowerCase().includes('leaves') && m.map) {
          commonLeafTex = m.map;
          break;
        }
      }
    });

    // Pre-clone & prepare static Nature geometries + fogged materials once per asset kind
    const preparedMeshesByKind = new Map<
      string,
      Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; localMatrix: THREE.Matrix4; tintable: boolean; isTree: boolean }>
    >();
    for (const [kind, info] of Object.entries(natureAssets)) {
      info.scene.updateMatrixWorld(true);
      const tintColor = info.tint !== undefined ? new THREE.Color(info.tint) : null;
      const list: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; localMatrix: THREE.Matrix4; tintable: boolean; isTree: boolean }> = [];
      info.scene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry || !mesh.material) return;
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const mat = srcMat.clone();
        const mName = (mat.name || '').toLowerCase();
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (kind === 'bush' && commonLeafTex) {
            mat.map = commonLeafTex;
            mat.needsUpdate = true;
          }
          if (mat.map && mat.vertexColors) mat.vertexColors = false;
          const isFoliageMat =
            mName.includes('leaf') || mName.includes('leaves') || mName.startsWith('branchmat') || mat.alphaTest > 0;
          if (info.isTree && isFoliageMat) {
            mat.side = THREE.DoubleSide;
            mat.transparent = false;
            if (mat.alphaTest <= 0) mat.alphaTest = 0.42;
          }
          mat.roughness = Math.max(mat.roughness ?? 0.85, 0.85);
          mat.metalness = Math.min(mat.metalness ?? 0.08, 0.22);
          if (tintColor && !mName.includes('bark') && !mName.includes('branch.')) {
            mat.color.lerp(tintColor, info.strength ?? 0.20);
          }
        }
        const isWindFoliage =
          (info.isTree && !mName.includes('bark') && !mName.includes('branches')) ||
          kind === 'bush' ||
          kind === 'foliage_bush' ||
          kind === 'foliage_wildflowers';
        if (isWindFoliage) {
          applyWindSway(mat, this.windUniforms, info.isTree ? 0.075 : 0.055, info.isTree ? 1.35 : 1.75);
        }
        applyFogOfWar(mat, this.fogCtrl.uniforms);
        const tintable =
          (info.isTree && !mName.includes('bark') && !mName.includes('branches')) || kind.startsWith('rock');
        list.push({ geometry: mesh.geometry, material: mat, localMatrix: mesh.matrixWorld.clone(), tintable, isTree: info.isTree });
      });
      if (list.length > 0) preparedMeshesByKind.set(kind, list);
    }

    interface MacroBucketEntry {
      kind: string;
      x: number;
      z: number;
      matrix: THREE.Matrix4;
      colorHex: number;
      isTree: boolean;
    }
    const cellMap = new Map<
      string,
      {
        cx: number;
        cz: number;
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
        byKind: Map<string, MacroBucketEntry[]>;
        treePositions: Array<{ x: number; z: number }>;
      }
    >();
    const addToMacroCell = (kind: string, x: number, z: number, matrix: THREE.Matrix4, colorHex: number, isTree: boolean) => {
      const cx = Math.floor(x / MACRO_CHUNK_SIZE);
      const cz = Math.floor(z / MACRO_CHUNK_SIZE);
      const key = `${cx}_${cz}`;
      let cell = cellMap.get(key);
      if (!cell) {
        cell = {
          cx,
          cz,
          minX: x - 6,
          maxX: x + 6,
          minZ: z - 6,
          maxZ: z + 6,
          byKind: new Map(),
          treePositions: [],
        };
        cellMap.set(key, cell);
      } else {
        if (x - 6 < cell.minX) cell.minX = x - 6;
        if (x + 6 > cell.maxX) cell.maxX = x + 6;
        if (z - 6 < cell.minZ) cell.minZ = z - 6;
        if (z + 6 > cell.maxZ) cell.maxZ = z + 6;
      }
      let arr = cell.byKind.get(kind);
      if (!arr) {
        arr = [];
        cell.byKind.set(kind, arr);
      }
      arr.push({ kind, x, z, matrix, colorHex, isTree });
      if (isTree) cell.treePositions.push({ x, z });
    };

    const dummy = new THREE.Object3D();
    const treeScaleMult = (kind: string): number => (kind === 'twisted1' ? 0.92 : kind.startsWith('dead') ? 0.95 : 1.0);
    for (const t of [...this.state.map.trees, ...this.state.map.vistaTrees, ...this.state.map.cliffPines]) {
      let resolvedKind: string = t.kind;
      const groveParity = (Math.floor(t.x / MACRO_CHUNK_SIZE) + Math.floor(t.z / MACRO_CHUNK_SIZE)) & 1;
      if (t.kind === 'pine2' && groveParity === 1) {
        resolvedKind = 'pine_alt';
      }
      // Inside playable Z3 Ash Scar, use branched fire-damaged English Oak instead of telephone-pole dead conifers
      const insidePlayable = t.x >= 8 && t.x <= WORLD_WIDTH - 8 && t.z >= 8 && t.z <= WORLD_DEPTH - 8;
      if (insidePlayable && t.zone === 3 && (t.kind === 'dead1' || t.kind === 'dead2')) continue;
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale * treeScaleMult(resolvedKind));
      dummy.updateMatrix();
      addToMacroCell(resolvedKind, t.x, t.z, dummy.matrix.clone(), pickTreeColorHex(t.zone, resolvedKind, t.tintVariant), true);
    }
    for (const p of [...this.state.map.props, ...this.state.map.cliffBoulders, ...this.state.map.riverProps]) {
      const baseSc = p.kind.startsWith('mush_')
        ? 1.25
        : p.kind === 'foliage_wildflowers'
          ? 1.05
          : p.kind.includes('bush')
            ? 0.95
            : 0.9;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale * baseSc);
      dummy.updateMatrix();
      const inAshZoneRock =
        p.kind.startsWith('rock') &&
        (p.z < ZONE_2_MIN_Z || Math.hypot(p.x - BOSS_CRATER_POS.x, p.z - BOSS_CRATER_POS.z) < 90);
      const inMireRock = p.kind.startsWith('rock') && !inAshZoneRock && p.zone === 2;
      const rockColor = inAshZoneRock ? 0x4a4345 : inMireRock ? 0x6e726b : 0xffffff;
      addToMacroCell(p.kind, p.x, p.z, dummy.matrix.clone(), rockColor, false);
    }

    const matCombined = new THREE.Matrix4();
    const colScratch = new THREE.Color();
    for (const cell of cellMap.values()) {
      const cellGroup = new THREE.Group();
      const decorGroup = new THREE.Group();
      cellGroup.add(decorGroup);
      for (const [kind, entries] of cell.byKind) {
        const meshes = preparedMeshesByKind.get(kind);
        if (!meshes || entries.length === 0) continue;
        for (const pm of meshes) {
          const inst = new THREE.InstancedMesh(pm.geometry, pm.material, entries.length);
          for (let i = 0; i < entries.length; i++) {
            matCombined.multiplyMatrices(entries[i].matrix, pm.localMatrix);
            inst.setMatrixAt(i, matCombined);
            if (pm.tintable) {
              colScratch.setHex(entries[i].colorHex);
              inst.setColorAt(i, colScratch);
            }
          }
          inst.instanceMatrix.needsUpdate = true;
          if (pm.tintable && inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.castShadow = false;
          inst.receiveShadow = false;
          inst.computeBoundingSphere();
          inst.frustumCulled = !pm.isTree;
          if (entries.length >= 4) {
            const lowCount = Math.max(2, Math.round(entries.length * (pm.isTree ? 0.28 : 0.22)));
            this.biomeHeavyMeshes.push({ mesh: inst, fullCount: entries.length, lowCount });
            if (this.state.gfxQuality === 'low') inst.count = lowCount;
          }
          if (pm.isTree) cellGroup.add(inst);
          else decorGroup.add(inst);
        }
      }
      this.scene.add(cellGroup);
      this.natureMacroChunks.push({
        obj: cellGroup,
        decorGroup,
        minX: cell.minX,
        maxX: cell.maxX,
        minZ: cell.minZ,
        maxZ: cell.maxZ,
        treeCount: cell.treePositions.length,
        treePositions: cell.treePositions,
      });
    }

    // 3. Authoritative Weathered Stone Masonry Bridges (Unified Kit across Broken & Intact Bridges)
    const bStoneMat = new THREE.MeshStandardMaterial({
      map: castleWallDiff,
      normalMap: castleWallNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: castleWallRough,
      color: 0xbcbab4,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.30,
    });
    const bTrimMat = new THREE.MeshStandardMaterial({
      map: castleWallDiff,
      normalMap: castleWallNor,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: castleWallRough,
      color: 0x9c9ea0,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });
    const bridgeMossStoneMat = new THREE.MeshStandardMaterial({
      map: castleWallDiff,
      normalMap: castleWallNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: 0x677058,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.26,
    });
    const bridgeDeckCobMat = new THREE.MeshStandardMaterial({
      map: mossyCobbleDiff,
      normalMap: mossyCobbleNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: mossyCobbleRough,
      color: 0xa6a89c,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });
    const bridgeRepairTimberMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodRough,
      color: 0xb2865a,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });
    const bridgeRepairOakLightMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodRough,
      color: 0xd0a676,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.34,
    });
    const bridgeRepairOakPaleMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodRough,
      color: 0xc2ab8e,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });
    const bridgeStringerTimberMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      roughnessMap: woodRough,
      color: 0x5c4128,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.24,
    });
    const bridgeMouthDirtMat = new THREE.MeshStandardMaterial({
      map: mossyCobbleDiff,
      normalMap: mossyCobbleNor,
      roughnessMap: mossyCobbleRough,
      color: 0x6b5c47,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.16,
    });
    const bridgeIronMat = new THREE.MeshStandardMaterial({
      color: 0x2b2d30,
      roughness: 0.56,
      metalness: 0.48,
      envMapIntensity: 0.32,
    });
    const bridgeLanternGlowMat = applyFogOfWar(new THREE.MeshBasicMaterial({ color: 0xffba5c }), this.fogCtrl.uniforms);
    const bridgeLanternStatic = new THREE.Group();

    const addBridgeBox = (
      parent: THREE.Group,
      mat: THREE.Material,
      sx: number,
      sy: number,
      sz: number,
      px: number,
      py: number,
      pz: number,
      rx = 0,
      ry = 0,
      rz = 0,
      uvScale = 0.28
    ) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      const norm = g.attributes.normal as THREE.BufferAttribute;
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) {
        const nx = Math.abs(norm.getX(k));
        const ny = Math.abs(norm.getY(k));
        const u = uv.getX(k);
        const v = uv.getY(k);
        if (nx > 0.5) uv.setXY(k, u * sz * uvScale, v * sy * uvScale);
        else if (ny > 0.5) uv.setXY(k, u * sx * uvScale, v * sz * uvScale);
        else uv.setXY(k, u * sx * uvScale, v * sy * uvScale);
      }
      const m = new THREE.Mesh(g, mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
    };

    for (const b of this.state.map.bridges) {
      const bStatic = new THREE.Group();
      const hl = b.halfLength;
      const deckW = 6.70;
      const wallLat = 3.64;

      // Central cutwater pier rooted deep below riverbed (-2.2m) + triangular upstream/downstream prows + damp waterline moss
      addBridgeBox(bStatic, bStoneMat, 7.9, 3.15, 2.15, 0, -0.62, 0, 0, 0, 0, 0.28);
      addBridgeBox(bStatic, bridgeMossStoneMat, 8.15, 0.58, 2.35, 0, -0.30, 0, 0, 0, 0, 0.28);
      addBridgeBox(bStatic, bTrimMat, 8.4, 0.24, 2.45, 0, 0.88, 0, 0, 0, 0, 0.30);
      for (const side of [-1, 1]) {
        addBridgeBox(bStatic, bStoneMat, 1.55, 2.95, 1.55, side * 4.05, -0.72, 0, 0, Math.PI * 0.25, 0, 0.28);
        addBridgeBox(bStatic, bridgeMossStoneMat, 1.66, 0.56, 1.66, side * 4.05, -0.32, 0, 0, Math.PI * 0.25, 0, 0.28);
        addBridgeBox(bStatic, bTrimMat, 1.68, 0.20, 1.68, side * 4.05, 0.72, 0, 0, Math.PI * 0.25, 0, 0.30);
      }

      // Embedded bank abutments + flush stepped masonry shoulders rooted deeply below bank mud (-1.6m) + sloped cobble approach aprons
      for (const endSign of [-1, 1]) {
        const zAbut = endSign * (hl - 0.15);
        addBridgeBox(bStatic, bStoneMat, 8.35, 2.95, 2.75, 0, -0.74, zAbut, 0, 0, 0, 0.28);
        addBridgeBox(bStatic, bridgeMossStoneMat, 8.50, 0.55, 2.88, 0, -0.34, zAbut, 0, 0, 0, 0.28);
        // Flush stone shoulder walls seated deeply into bank earth (zero floating protruding slabs)
        for (const side of [-1, 1]) {
          addBridgeBox(
            bStatic,
            bStoneMat,
            0.94,
            2.15,
            2.35,
            side * wallLat,
            -0.25,
            endSign * (hl + 0.95),
            0,
            0,
            0,
            0.28
          );
          addBridgeBox(
            bStatic,
            bTrimMat,
            1.02,
            0.18,
            2.42,
            side * wallLat,
            0.86,
            endSign * (hl + 0.95),
            0,
            0,
            0,
            0.30
          );
        }
        // Sloped worn cobble threshold apron + compacted-dirt wheel-curb approach taper into roadbed
        addBridgeBox(
          bStatic,
          bridgeDeckCobMat,
          deckW,
          0.32,
          2.65,
          0,
          0.38,
          endSign * (hl + 1.25),
          endSign * 0.055,
          0,
          0,
          0.42
        );
        addBridgeBox(
          bStatic,
          bridgeMouthDirtMat,
          deckW * 1.06,
          0.18,
          2.95,
          0,
          0.26,
          endSign * (hl + 3.15),
          endSign * 0.06,
          0,
          0,
          0.36
        );
        for (const side of [-1, 1]) {
          addBridgeBox(
            bStatic,
            bTrimMat,
            0.38,
            0.22,
            2.35,
            side * (deckW * 0.49),
            0.34,
            endSign * (hl + 2.65),
            endSign * 0.05,
            side * endSign * 0.08,
            0,
            0.28
          );
        }
      }

      // 2 Vaulted Stone Arches & Proud Voussoir Arch Rings framing upstream/downstream faces
      for (const baySign of [-1, 1]) {
        const bayCenterZ = baySign * (hl * 0.50);
        const bayHalfSpan = hl * 0.42;
        const vSteps = 9;
        for (let vi = 0; vi < vSteps; vi++) {
          const theta = 0.12 * Math.PI + (vi / (vSteps - 1)) * 0.76 * Math.PI;
          const vz = bayCenterZ + Math.cos(theta) * bayHalfSpan * baySign;
          const vy = -0.36 + Math.sin(theta) * 1.12;
          const pitch = (Math.PI * 0.5 - theta) * 0.48 * baySign;
          // Vault barrel under deck
          addBridgeBox(bStatic, bStoneMat, 7.65, 0.36, 1.05, 0, vy, vz, pitch, 0, 0, 0.28);
          // Proud upstream/downstream stone voussoir faces
          for (const side of [-1, 1]) {
            addBridgeBox(bStatic, bTrimMat, 0.44, 0.44, 0.96, side * 3.82, vy + 0.04, vz, pitch, 0, 0, 0.30);
          }
        }
      }

      // Segmented Arched Cobble Road Deck + Spandrel Walls matching evalBridgeDeckY(b, along) with smooth arch pitch
      const segs = 10;
      const segLen = (hl * 2) / segs;
      for (let si = 0; si < segs; si++) {
        const zMid = -hl + (si + 0.5) * segLen;
        const yPrev = evalBridgeDeckY(b, zMid - segLen * 0.5);
        const yNext = evalBridgeDeckY(b, zMid + segLen * 0.5);
        const deckY = evalBridgeDeckY(b, zMid);
        const deckPitch = -Math.atan2(yNext - yPrev, segLen);
        const isBreachBay = Boolean(b.broken) && Math.abs(zMid) < 3.05;
        if (!isBreachBay) {
          addBridgeBox(bStatic, bridgeDeckCobMat, deckW, 0.32, segLen + 0.14, 0, deckY - 0.16, zMid, deckPitch, 0, 0, 0.42);
          for (const side of [-1, 1]) {
            addBridgeBox(bStatic, bStoneMat, 0.88, Math.max(0.75, deckY + 0.35), segLen + 0.10, side * wallLat, (deckY - 0.35) * 0.5, zMid, 0, 0, 0, 0.28);
          }
        } else {
          // Recessed damaged stone saddle over central cutwater so timber stringers rest visibly in stone beam pockets
          for (const side of [-1, 1]) {
            addBridgeBox(bStatic, bStoneMat, 0.88, 0.55, segLen + 0.04, side * wallLat, 0.18, zMid, 0, 0, 0, 0.28);
          }
        }
      }

      if (b.broken) {
        // Structurally Supported Varied Weathered-Oak Repair Planks across Central Breach (clear gaps expose beams beneath)
        for (const bx of [-2.08, -0.70, 0.70, 2.08]) {
          addBridgeBox(bStatic, bridgeStringerTimberMat, 0.28, 0.30, 7.35, bx, evalBridgeDeckY(b, 0) - 0.25, 0, 0, 0, 0, 0.5);
        }
        const plankSpecs: ReadonlyArray<[number, number, number, number, 0 | 1 | 2]> = [
          // [zOff, widthZ, lengthX, jX, oakTone (0 dark, 1 warm oak, 2 sun-bleached pale oak)]
          [-3.04, 0.46, 5.45, -0.09, 0],
          [-2.38, 0.34, 4.88, 0.14, 1],
          [-1.76, 0.50, 5.68, -0.05, 2],
          [-1.10, 0.33, 4.78, 0.11, 1],
          [-0.48, 0.44, 5.52, -0.12, 0],
          [0.16, 0.39, 5.12, 0.08, 2],
          [0.78, 0.52, 5.74, -0.04, 1],
          [1.46, 0.35, 4.82, 0.15, 0],
          [2.08, 0.46, 5.48, -0.08, 2],
          [2.78, 0.40, 5.28, 0.06, 1],
        ];
        for (let pi = 0; pi < plankSpecs.length; pi++) {
          const [pz, pWidthZ, pLength, jX, oakTone] = plankSpecs[pi];
          const pyTop = evalBridgeDeckY(b, pz) + (((pi * 23) % 5) - 2) * 0.008;
          const jYaw = (((pi * 17) % 7) - 3) * 0.020;
          const tiltZ = ((pi % 3) - 1) * 0.008;
          const pMat =
            oakTone === 2
              ? bridgeRepairOakPaleMat
              : oakTone === 1
                ? bridgeRepairOakLightMat
                : bridgeRepairTimberMat;
          addBridgeBox(
            bStatic,
            pMat,
            pLength,
            0.14,
            pWidthZ,
            jX,
            pyTop - 0.07,
            pz,
            0,
            jYaw,
            tiltZ,
            0.55
          );
          // Iron strap plates & proud bolt heads fastening plank ends to outer longitudinal stringers
          for (const sSign of [-1, 1]) {
            const boltX = jX + sSign * Math.min(2.14, pLength * 0.42);
            addBridgeBox(bStatic, bridgeIronMat, 0.34, 0.032, 0.15, boltX, pyTop + 0.012, pz, 0, jYaw, tiltZ, 0.5);
            addBridgeBox(bStatic, bridgeIronMat, 0.08, 0.052, 0.08, boltX + sSign * 0.06, pyTop + 0.024, pz, 0, jYaw, tiltZ, 0.5);
          }
        }

        // Intact abutment pilasters + surviving notched parapet sections + fractured mid-span stubs
        for (const endSign of [-1, 1]) {
          const zPil = endSign * (hl - 0.45);
          const pBaseY = evalBridgeDeckY(b, zPil);
          for (const side of [-1, 1]) {
            // Heavy square entrance pilaster + bevel cap
            addBridgeBox(bStatic, bStoneMat, 0.90, 1.24, 0.90, side * wallLat, pBaseY + 0.58, zPil, 0, 0, 0, 0.28);
            addBridgeBox(bStatic, bTrimMat, 1.04, 0.18, 1.04, side * wallLat, pBaseY + 1.24, zPil, 0, 0, 0, 0.30);
            // Surviving parapet wall + coping over abutment bay (|along|: 5.4 .. hl-0.7)
            const zOuterMid = endSign * (hl * 0.72);
            const outerY = evalBridgeDeckY(b, zOuterMid);
            addBridgeBox(bStatic, bStoneMat, 0.58, 0.86, 3.8, side * wallLat, outerY + 0.41, zOuterMid, 0, 0, 0, 0.28);
            addBridgeBox(bStatic, bTrimMat, 0.70, 0.15, 3.85, side * wallLat, outerY + 0.89, zOuterMid, 0, 0, 0, 0.30);
            // Jagged fractured wall stub framing the breach edge
            const zStub = endSign * 4.45;
            const stubY = evalBridgeDeckY(b, zStub);
            const stubH = side === endSign ? 0.54 : 0.40;
            addBridgeBox(bStatic, bTrimMat, 0.56, stubH, 1.45, side * wallLat, stubY + stubH * 0.5, zStub, 0, 0, side * 0.04, 0.28);
          }
        }

        // Fallen carved masonry rubble blocks resting cleanly in eroded shallows/riverbank below breach
        for (const [rx, ry, rz, sx, sy, sz, rotY] of [
          [-2.3, WATER_LEVEL + 0.04, -1.7, 1.15, 0.65, 0.92, 0.45],
          [2.1, WATER_LEVEL + 0.02, 1.8, 1.05, 0.58, 0.88, -0.72],
          [-5.2, WATER_LEVEL + 0.10, 4.6, 0.95, 0.55, 0.82, 0.92],
          [5.0, WATER_LEVEL + 0.12, -4.4, 0.98, 0.56, 0.84, -0.38],
        ] as const) {
          addBridgeBox(bStatic, bTrimMat, sx, sy, sz, rx, ry, rz, 0.12, rotY, 0.08, 0.30);
        }
      } else {
        // Intact Bridge: Continuous dressed stone parapets, subtle coping stone height/moss variation & entrance/center pilasters
        for (const side of [-1, 1]) {
          for (let si = 0; si < segs; si++) {
            const zMid = -hl + (si + 0.5) * segLen;
            const yPrev = evalBridgeDeckY(b, zMid - segLen * 0.5);
            const yNext = evalBridgeDeckY(b, zMid + segLen * 0.5);
            const deckY = evalBridgeDeckY(b, zMid);
            const deckPitch = -Math.atan2(yNext - yPrev, segLen);
            const isDampEnd = si <= 1 || si >= segs - 2;
            const copH = 0.14 + ((si * 5 + (side > 0 ? 2 : 0)) % 3) * 0.024;
            const copW = 0.68 + ((si + (side > 0 ? 1 : 0)) % 2) * 0.04;
            addBridgeBox(bStatic, bStoneMat, 0.58, 0.88, segLen + 0.12, side * wallLat, deckY + 0.42, zMid, deckPitch, 0, 0, 0.28);
            addBridgeBox(
              bStatic,
              isDampEnd && (si + (side > 0 ? 1 : 0)) % 2 === 0 ? bridgeMossStoneMat : bTrimMat,
              copW,
              copH,
              segLen + 0.12,
              side * wallLat,
              deckY + 0.84 + copH * 0.5,
              zMid,
              deckPitch,
              0,
              0,
              0.30
            );
            if (isDampEnd) {
              addBridgeBox(bStatic, bridgeMossStoneMat, 0.64, 0.24, segLen * 0.68, side * wallLat, deckY + 0.12, zMid, deckPitch, 0, 0, 0.28);
            }
          }
          for (const zPil of [-hl + 0.45, 0, hl - 0.45]) {
            const pBaseY = evalBridgeDeckY(b, zPil);
            addBridgeBox(bStatic, bStoneMat, 0.90, 1.24, 0.90, side * wallLat, pBaseY + 0.58, zPil, 0, 0, 0, 0.28);
            addBridgeBox(bStatic, bTrimMat, 1.04, 0.18, 1.04, side * wallLat, pBaseY + 1.24, zPil, 0, 0, 0, 0.30);
          }
        }

        // Corner entrance lanterns seated atop abutment pilasters
        const cY = Math.cos(b.yaw);
        const sY = Math.sin(b.yaw);
        for (const [lxLocal, lzLocal] of [[-wallLat, -hl + 0.45], [wallLat, hl - 0.45]] as const) {
          const wx = b.x + lxLocal * cY + lzLocal * sY;
          const wz = b.z - lxLocal * sY + lzLocal * cY;
          const ly = evalBridgeDeckY(b, lzLocal) + 1.32;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, 0.18), bridgeRepairTimberMat);
          post.position.set(wx, ly + 0.50, wz);
          bridgeLanternStatic.add(post);

          const lantern = propLanternGltf.scene.clone();
          lantern.position.set(wx, ly + 1.04, wz);
          lantern.scale.setScalar(1.05);
          bridgeLanternStatic.add(lantern);

          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), bridgeLanternGlowMat);
          orb.position.set(wx, ly + 1.20, wz);
          this.scene.add(orb);
          this.torchFlames.push(orb);
          this.lightAnchors.push({ pos: new THREE.Vector3(wx, ly + 1.45, wz), color: 0xffa642, intensity: 4.0, distance: 18, requireExplored: true });
        }
      }

      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(b.x, 0, b.z);
      bridgeGroup.rotation.set(0, b.yaw, 0);
      bridgeGroup.add(mergeStaticByMaterial(bStatic, this.fogCtrl.uniforms, { castShadow: true, receiveShadow: true, frustumCulled: true }));
      this.scene.add(bridgeGroup);
      this.cullableLandmarks.push({ obj: bridgeGroup, x: b.x, z: b.z, maxDistSq: 165 * 165 });
    }

    // Shared trimmed bridge stone fallback material used by Waystation hearths below
    const bridgeStoneMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5e5c56, roughness: 0.92, metalness: 0.06 }), this.fogCtrl.uniforms);
    this.scene.add(mergeStaticByMaterial(bridgeLanternStatic, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false, frustumCulled: true }));

    // 4. SW Valenhold Road (Cut Off 4m off centerline) Rockslide + Signpost + Stakes + Wrecked Cart
    const capSignX = CAPITAL_SIGNPOST_POS.x - 4.0;
    const capSignZ = CAPITAL_SIGNPOST_POS.z;
    const capSignY = this.state.map.getHeight(capSignX, capSignZ);
    const capStatic = new THREE.Group();
    const placeStaticIn = (parent: THREE.Group, src: THREE.Object3D, x: number, y: number, z: number, ry: number, sc: number, rx = 0, rz = 0) => {
      const m = src.clone();
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.scale.setScalar(sc);
      parent.add(m);
      return m;
    };
    placeStaticIn(capStatic, propSignpostGltf.scene, capSignX, capSignY, capSignZ, 0.45, 1.35);
    this.signpostAnchors.push({ x: capSignX, z: capSignZ, label: '← Valenhold (Allied Capital) · 140 Leagues' });

    for (const [ox, oz, sc] of [[-2.5, 1.8, 3.0], [1.8, -1.6, 2.7], [0.2, 2.6, 2.4], [-1.8, -2.5, 2.5]]) {
      const rx = CAPITAL_BARRICADE_POS.x + ox;
      const rz = CAPITAL_BARRICADE_POS.z + oz;
      placeStaticIn(capStatic, cliffCraggyBGltf.scene, rx, this.state.map.getHeight(rx, rz) - 0.55, rz, ox, sc);
    }
    const stakeY1 = this.state.map.getHeight(CAPITAL_BARRICADE_POS.x - 3.0, CAPITAL_BARRICADE_POS.z - 2.8);
    const stakeY2 = this.state.map.getHeight(CAPITAL_BARRICADE_POS.x + 2.8, CAPITAL_BARRICADE_POS.z + 2.6);
    placeStaticIn(capStatic, palisadeStakesGltf.scene, CAPITAL_BARRICADE_POS.x - 3.0, stakeY1, CAPITAL_BARRICADE_POS.z - 2.8, 0.85, 1.0);
    placeStaticIn(capStatic, palisadeStakesGltf.scene, CAPITAL_BARRICADE_POS.x + 2.8, stakeY2, CAPITAL_BARRICADE_POS.z + 2.6, -2.2, 1.0);
    const wCartY = this.state.map.getHeight(CAPITAL_BARRICADE_POS.x + 3.4, CAPITAL_BARRICADE_POS.z - 2.4);
    placeStaticIn(capStatic, villageCartGltf.scene, CAPITAL_BARRICADE_POS.x + 3.4, wCartY - 0.08, CAPITAL_BARRICADE_POS.z - 2.4, 1.15, 0.95, 0.14, -0.32);

    const capGroup = mergeStaticByMaterial(capStatic, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true, frustumCulled: true });
    this.scene.add(capGroup);
    this.cullableLandmarks.push({ obj: capGroup, x: CAPITAL_BARRICADE_POS.x, z: CAPITAL_BARRICADE_POS.z, maxDistSq: 130 * 130 });

    // 3B. Exact 12 MIT biome_treegen Assets (lichen-reindeer removed; proportional caps, castShadow=false on groundcover)
    const wetGrassGeo = createWetlandGrassTuftGeometry();
    const riverReedGeo = createRiverReedClusterGeometry();
    const cattailGeo = createCattailClumpGeometry();
    const woodlandGrassGeo = createWoodlandGrassClumpGeometry();
    const addBiomeZoneGroups = () => {
      const map = this.state.map;
      const rng = (seed: number) => {
        let s = seed >>> 0;
        return () => {
          s = (Math.imul(1664525, s) + 1013904223) >>> 0;
          return s / 4294967296;
        };
      };
      const bioRand = rng(51842);
      const bioDummy = new THREE.Object3D();
      const z1TownGroup = new THREE.Group();
      const z1WildGroup = new THREE.Group();
      const z2Group = new THREE.Group();
      const z3Group = new THREE.Group();

      const mkMatrix = (x: number, y: number, z: number, yaw: number, sc: number): THREE.Matrix4 => {
        bioDummy.position.set(x, y, z);
        bioDummy.rotation.set(0, yaw, 0);
        bioDummy.scale.setScalar(sc);
        bioDummy.updateMatrix();
        return bioDummy.matrix.clone();
      };

      const isGoodGround = (x: number, z: number, allowRoadShoulder = false): boolean => {
        if (x < 16 || x > WORLD_WIDTH - 16 || z < 16 || z > WORLD_DEPTH - 16) return false;
        if (isInsideAshenfordFootprint(x, z, 2.0)) return false;
        if (x >= ASHENFORD_BOUNDS.minX + 2 && x <= ASHENFORD_BOUNDS.maxX - 2 && z >= ASHENFORD_BOUNDS.minZ + 2 && z <= ASHENFORD_BOUNDS.maxZ - 2) return false;
        if (map.riverInfoAt(x, z).inRiver || map.bridgeAt(x, z)) return false;
        const r = map.getRoadBlend(x, z);
        if (allowRoadShoulder ? r > 0.32 : r > 0.14) return false;
        if (map.getSlopeDeg(x, z) > 25) return false;
        return true;
      };

      const instInto = (
        targetGroup: THREE.Group,
        sceneObj: THREE.Object3D,
        mats: THREE.Matrix4[],
        opts: {
          castShadow: boolean;
          receiveShadow: boolean;
          heavyLowRatio?: number;
          doubleSideCutout?: boolean;
          tintHex?: number;
          tintStrength?: number;
          noCull?: boolean;
          wind?: boolean;
          instanceColors?: number[];
        }
      ) => {
        if (mats.length === 0) return;
        const cloned = sceneObj.clone();
        if (opts.doubleSideCutout) {
          cloned.traverse((o) => {
            const msh = o as THREE.Mesh;
            if (!msh.isMesh || !msh.material) return;
            const arr = Array.isArray(msh.material) ? msh.material : [msh.material];
            for (const mm of arr) {
              if (mm instanceof THREE.MeshStandardMaterial) {
                mm.side = THREE.DoubleSide;
                mm.alphaTest = 0.42;
                mm.transparent = false;
              }
            }
          });
        }
        for (const im of createInstancedAsset(cloned, mats, this.fogCtrl.uniforms, {
          castShadow: opts.castShadow,
          receiveShadow: opts.receiveShadow,
          tintHex: opts.tintHex,
          tintStrength: opts.tintStrength,
          frustumCulled: !opts.noCull,
          windUniforms: opts.wind ? this.windUniforms : undefined,
          windAmp: 0.14,
          windFreq: 1.75,
          instanceColors: opts.instanceColors,
        })) {
          if (!opts.noCull) {
            im.computeBoundingSphere();
          }
          if (opts.heavyLowRatio !== undefined && opts.heavyLowRatio < 1) {
            const lowCount = Math.max(1, Math.round(mats.length * opts.heavyLowRatio));
            this.biomeHeavyMeshes.push({ mesh: im, fullCount: mats.length, lowCount });
            if (this.state.gfxQuality === 'low') im.count = lowCount;
          }
          targetGroup.add(im);
        }
      };

      // Anchor high-density 8-tris clustered ground cover around trees, road verges, boulders & riverbanks
      const z1TownGrassMarram: THREE.Matrix4[] = [];
      const z1TownGrassCols: number[] = [];
      const z1TownFerns: THREE.Matrix4[] = [];
      const z1GrassMarram: THREE.Matrix4[] = [];
      const z1GrassCols: number[] = [];
      const z1Ferns: THREE.Matrix4[] = [];
      const z1FernCols: number[] = [];
      const z1CommonReeds: THREE.Matrix4[] = [];
      const z1ReedCols: number[] = [];
      const z1Fallen: THREE.Matrix4[] = [];
      const z1Stumps: THREE.Matrix4[] = [];
      const z1Roots: THREE.Matrix4[] = [];
      const z1Leaves: THREE.Matrix4[] = [];
      const z1DeadOaks: THREE.Matrix4[] = [];

      const z2Cheat: THREE.Matrix4[] = [];
      const z2CheatCols: number[] = [];
      const z2CommonReeds: THREE.Matrix4[] = [];
      const z2ReedCols: number[] = [];
      const z2Ferns: THREE.Matrix4[] = [];
      const z2FernCols: number[] = [];
      const z2Morel: THREE.Matrix4[] = [];
      const z2Bird: THREE.Matrix4[] = [];
      const z2Fallen: THREE.Matrix4[] = [];
      const z2Roots: THREE.Matrix4[] = [];
      const z2Leaves: THREE.Matrix4[] = [];
      const z2DeadOaks: THREE.Matrix4[] = [];

      const z3Cheat: THREE.Matrix4[] = [];
      const z3CheatCols: number[] = [];
      const z3Stumps: THREE.Matrix4[] = [];
      const z3BurnedOaks: THREE.Matrix4[] = [];

      const z1Palette = [0xc2c69c, 0xc9be96, 0xb2ba90, 0xbbb28c] as const;
      const z2Palette = [0xb4b88e, 0xa8aa84, 0x9aa27c, 0xbab48e] as const;
      const z3Palette = [0x9e9286, 0x8e847a, 0xa89a8c] as const;
      const pickPal = (pal: readonly number[]) => pal[Math.floor(bioRand() * pal.length)] ?? pal[0];

      for (let x = ASHENFORD_BOUNDS.minX + 4; x <= ASHENFORD_BOUNDS.maxX - 4; x += 2.6) {
        if (Math.abs(x - GATE_POS.x) < 10) continue;
        for (let k = 0; k < 2 && z1TownGrassMarram.length < 110; k++) {
          const fx = x + (bioRand() - 0.5) * 2.1;
          const fz = ASHENFORD_BOUNDS.minZ - 2.2 - bioRand() * 2.2;
          z1TownGrassMarram.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.03, fz, bioRand() * Math.PI * 2, 1.05 + bioRand() * 0.45));
          z1TownGrassCols.push(pickPal(z1Palette));
        }
        if (z1TownFerns.length < 32 && bioRand() < 0.65) {
          const fx = x + 1.1;
          const fz = ASHENFORD_BOUNDS.minZ - 2.6 - bioRand() * 1.1;
          z1TownFerns.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.02, fz, bioRand() * Math.PI * 2, 1.05 + bioRand() * 0.38));
        }
      }

      for (const t of map.trees) {
        if (t.x < 16 || t.x > WORLD_WIDTH - 16 || t.z < 16 || t.z > WORLD_DEPTH - 16) continue;
        if (t.zone === 1) {
          if (z1GrassMarram.length < 1180 && bioRand() < 0.44) {
            const clus = 3 + Math.floor(bioRand() * 3);
            const cx = t.x + (bioRand() - 0.5) * 2.8;
            const cz = t.z + (bioRand() - 0.5) * 2.8;
            for (let k = 0; k < clus && z1GrassMarram.length < 1180; k++) {
              const gx = cx + (bioRand() - 0.5) * 1.9;
              const gz = cz + (bioRand() - 0.5) * 1.9;
              if (isGoodGround(gx, gz, true)) {
                z1GrassMarram.push(mkMatrix(gx, map.getHeight(gx, gz) - 0.03, gz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.40));
                z1GrassCols.push(pickPal(z1Palette));
              }
            }
          }
          if (z1Ferns.length < 320 && bioRand() < 0.24) {
            const clus = 2 + Math.floor(bioRand() * 2);
            const cx = t.x + (bioRand() - 0.5) * 2.6;
            const cz = t.z + (bioRand() - 0.5) * 2.6;
            for (let k = 0; k < clus && z1Ferns.length < 320; k++) {
              const fx = cx + (bioRand() - 0.5) * 1.6;
              const fz = cz + (bioRand() - 0.5) * 1.6;
              if (isGoodGround(fx, fz, true)) {
                z1Ferns.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.02, fz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.35));
                z1FernCols.push(pickPal(z1Palette));
              }
            }
          }
          if (z1Leaves.length < 12 && bioRand() < 0.03) {
            const lx = t.x + (bioRand() - 0.5) * 2.5;
            const lz = t.z + (bioRand() - 0.5) * 2.5;
            if (isGoodGround(lx, lz, true)) {
              z1Leaves.push(mkMatrix(lx, map.getHeight(lx, lz) + 0.02, lz, bioRand() * Math.PI * 2, 1.85 + bioRand() * 0.55));
            }
          }
          if (z1Roots.length < 10 && bioRand() < 0.025) {
            const rx = t.x + 1.2;
            const rz = t.z + 1.1;
            if (isGoodGround(rx, rz, false)) {
              z1Roots.push(mkMatrix(rx, map.getHeight(rx, rz) - 0.06, rz, bioRand() * Math.PI * 2, 0.85 + bioRand() * 0.3));
            }
          }
          if (z1Fallen.length < 3 && bioRand() < 0.014) {
            const fx = t.x + 2.2;
            const fz = t.z + 1.5;
            if (isGoodGround(fx, fz, false)) {
              z1Fallen.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.05, fz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.3));
            }
          }
          if (z1Stumps.length < 10 && bioRand() < 0.025) {
            const sx = t.x - 1.8;
            const sz = t.z + 1.8;
            if (isGoodGround(sx, sz, true)) {
              z1Stumps.push(mkMatrix(sx, map.getHeight(sx, sz) - 0.04, sz, bioRand() * Math.PI * 2, 0.9 + bioRand() * 0.3));
            }
          }
        } else if (t.zone === 2) {
          if (z2Cheat.length < 680 && bioRand() < 0.45) {
            const clus = 3 + Math.floor(bioRand() * 3);
            const cx = t.x + (bioRand() - 0.5) * 2.8;
            const cz = t.z + (bioRand() - 0.5) * 2.8;
            for (let k = 0; k < clus && z2Cheat.length < 680; k++) {
              const gx = cx + (bioRand() - 0.5) * 2.0;
              const gz = cz + (bioRand() - 0.5) * 2.0;
              if (isGoodGround(gx, gz, true)) {
                z2Cheat.push(mkMatrix(gx, map.getHeight(gx, gz) - 0.03, gz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.40));
                z2CheatCols.push(pickPal(z2Palette));
              }
            }
          }
          if (z2Ferns.length < 220 && bioRand() < 0.24) {
            const clus = 2 + Math.floor(bioRand() * 2);
            const cx = t.x + (bioRand() - 0.5) * 2.5;
            const cz = t.z + (bioRand() - 0.5) * 2.5;
            for (let k = 0; k < clus && z2Ferns.length < 220; k++) {
              const fx = cx + (bioRand() - 0.5) * 1.6;
              const fz = cz + (bioRand() - 0.5) * 1.6;
              if (isGoodGround(fx, fz, true)) {
                z2Ferns.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.02, fz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.35));
                z2FernCols.push(pickPal(z2Palette));
              }
            }
          }
          if (z2Leaves.length < 8 && bioRand() < 0.03) {
            const lx = t.x + (bioRand() - 0.5) * 2.4;
            const lz = t.z + (bioRand() - 0.5) * 2.4;
            if (isGoodGround(lx, lz, true)) {
              z2Leaves.push(mkMatrix(lx, map.getHeight(lx, lz) + 0.02, lz, bioRand() * Math.PI * 2, 1.8 + bioRand() * 0.55));
            }
          }
          if (z2Fallen.length < 4 && bioRand() < 0.024) {
            const fx = t.x + 2.0;
            const fz = t.z - 1.6;
            if (isGoodGround(fx, fz, false)) {
              z2Fallen.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.05, fz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.3));
            }
          }
          if (z2Morel.length < 10 && bioRand() < 0.05) {
            const mx = t.x + (bioRand() - 0.5) * 2.6;
            const mz = t.z + (bioRand() - 0.5) * 2.6;
            if (isGoodGround(mx, mz, true)) {
              z2Morel.push(mkMatrix(mx, map.getHeight(mx, mz) - 0.02, mz, bioRand() * Math.PI * 2, 2.3 + bioRand() * 1.0));
            }
          }
          if (z2Bird.length < 4 && bioRand() < 0.025) {
            const bx = t.x + (bioRand() - 0.5) * 2.6;
            const bz = t.z + (bioRand() - 0.5) * 2.6;
            if (isGoodGround(bx, bz, false)) {
              z2Bird.push(mkMatrix(bx, map.getHeight(bx, bz) - 0.01, bz, bioRand() * Math.PI * 2, 4.2 + bioRand() * 1.2));
            }
          }
        } else if (t.zone === 3) {
          if (z3Cheat.length < 260 && bioRand() < 0.46) {
            const clus = 2 + Math.floor(bioRand() * 2);
            const cx = t.x + (bioRand() - 0.5) * 3.0;
            const cz = t.z + (bioRand() - 0.5) * 3.0;
            for (let k = 0; k < clus && z3Cheat.length < 260; k++) {
              const gx = cx + (bioRand() - 0.5) * 1.9;
              const gz = cz + (bioRand() - 0.5) * 1.9;
              if (isGoodGround(gx, gz, true)) {
                z3Cheat.push(mkMatrix(gx, map.getHeight(gx, gz) - 0.03, gz, bioRand() * Math.PI * 2, 1.05 + bioRand() * 0.40));
                z3CheatCols.push(pickPal(z3Palette));
              }
            }
          }
          if (z3Stumps.length < 10 && bioRand() < 0.05) {
            const sx = t.x + (bioRand() - 0.5) * 3.0;
            const sz = t.z + (bioRand() - 0.5) * 3.0;
            if (isGoodGround(sx, sz, true)) {
              z3Stumps.push(mkMatrix(sx, map.getHeight(sx, sz) - 0.04, sz, bioRand() * Math.PI * 2, 0.9 + bioRand() * 0.35));
            }
          }
        }
      }

      // Road shoulder grass clusters (Zone 1 & Zone 2) so dirt roads sit snugly inside overgrown verges
      for (const poly of getMainRoadPolylines()) {
        for (let pi = 0; pi < poly.length - 1; pi++) {
          const p0 = poly[pi];
          const p1 = poly[pi + 1];
          const dx = p1[0] - p0[0];
          const dz = p1[1] - p0[1];
          const len = Math.hypot(dx, dz);
          if (len < 1) continue;
          const nx = -dz / len;
          const nz = dx / len;
          const step = Math.max(1, Math.floor(len / 8));
          for (let s = 0; s < step; s++) {
            const t = (s + 0.5) / step;
            const rx = p0[0] + dx * t;
            const rz = p0[1] + dz * t;
            if (rz > ASHENFORD_BOUNDS.minZ - 3 || rz < ZONE_2_MIN_Z) continue;
            for (const side of [-1, 1]) {
              const off = 3.2 + bioRand() * 2.0;
              const gx = rx + nx * side * off;
              const gz = rz + nz * side * off;
              if (!isGoodGround(gx, gz, true)) continue;
              if (rz >= ZONE_1_MIN_Z && z1GrassMarram.length < 1350) {
                z1GrassMarram.push(mkMatrix(gx, map.getHeight(gx, gz) - 0.03, gz, bioRand() * Math.PI * 2, 0.92 + bioRand() * 0.36));
                z1GrassCols.push(pickPal(z1Palette));
              } else if (rz < ZONE_1_MIN_Z && z2Cheat.length < 720) {
                z2Cheat.push(mkMatrix(gx, map.getHeight(gx, gz) - 0.03, gz, bioRand() * Math.PI * 2, 0.92 + bioRand() * 0.36));
                z2CheatCols.push(pickPal(z2Palette));
              }
            }
          }
        }
      }

      // Contract B4: Mask-driven Ecological Riverbank & Wetland Dressing (Macro boulders/roots -> Meso reeds/cattails -> Micro tufts)
      const isClearOfBridgeOrRoad = (x: number, z: number, minRoadM = 6.2): boolean => {
        if (x < 16 || x > WORLD_WIDTH - 16 || z < 16 || z > WORLD_DEPTH - 16) return false;
        if (map.getRoadBlend(x, z) > 0.14 || map.getDistanceToRoadM(x, z) < minRoadM) return false;
        for (const b of map.bridges) {
          const loc = map.toBridgeLocal(x, z, b);
          if (Math.abs(loc.across) < 5.6 && Math.abs(loc.along) < b.halfLength + 6.5) return false;
        }
        // Keep Tamsin camp interior & east causeway gate clear
        if (Math.hypot(x - 467.2, z - 538.5) < 8.8) return false;
        if (Math.hypot(x - 466.2, z - 544.8) < 4.5) return false;
        return true;
      };

      const rockVariants = [
        gate56b.rock_moss_01.scene,
        gate56b.rock_moss_03.scene,
        gate56b.rock_moss_05.scene,
      ];
      const z1RockMats: THREE.Matrix4[][] = [[], [], []];
      const z2RockMats: THREE.Matrix4[][] = [[], [], []];
      const pushRock = (targetArr: THREE.Matrix4[][], variant: number, x: number, y: number, z: number, yaw: number, sc: number, pitch = 0, roll = 0) => {
        bioDummy.position.set(x, y, z);
        bioDummy.rotation.set(pitch, yaw, roll);
        bioDummy.scale.set(sc, sc * (0.82 + bioRand() * 0.25), sc);
        bioDummy.updateMatrix();
        targetArr[((variant % 3) + 3) % 3].push(bioDummy.matrix.clone());
      };

      // 1) Half-submerged channel & shallows mossy boulders synced with WaterShader obstacle wake positions
      for (const ob of computeRiverWaterObstacles(map)) {
        const tgt = ob.z >= ZONE_1_MIN_Z ? z1RockMats : z2RockMats;
        pushRock(tgt, ob.variant, ob.x, WATER_LEVEL - 0.28, ob.z, ob.yaw, ob.scale, (bioRand() - 0.5) * 0.18, (bioRand() - 0.5) * 0.18);
      }

      // 2) Eroded bank & bridge wing-wall mossy boulder clusters (nudged clear of South-bank road approach & seated firmly in mud shelf)
      for (const b of map.bridges) {
        const cY = Math.cos(b.yaw);
        const sY = Math.sin(b.yaw);
        const tgt = b.z >= ZONE_1_MIN_Z ? z1RockMats : z2RockMats;
        for (const endSign of [-1, 1]) {
          for (const side of [-1, 1]) {
            const cx = b.x + side * 8.1 * cY + endSign * (b.halfLength - 2.6) * sY;
            const cz = b.z - side * 8.1 * sY + endSign * (b.halfLength - 2.6) * cY;
            const clusterN = b.broken ? 4 : 3;
            for (let k = 0; k < clusterN; k++) {
              const rx = cx + (bioRand() - 0.5) * 3.0;
              const rz = cz + (bioRand() - 0.5) * 2.8;
              if (!isClearOfBridgeOrRoad(rx, rz, 6.2)) continue;
              const sc = 0.70 + bioRand() * 0.78;
              const gy = Math.max(WATER_LEVEL - 0.18, map.getHeight(rx, rz));
              pushRock(tgt, k + (side > 0 ? 1 : 0), rx, gy - 0.50, rz, bioRand() * Math.PI * 2, sc, (bioRand() - 0.5) * 0.20, (bioRand() - 0.5) * 0.20);
            }
          }
        }
      }

      // 3) Sunken Outpost waterline & ruin mossy boulders
      for (const [bx, bz, sc, varIdx] of [
        [456.8, 550.2, 1.35, 0],
        [449.2, 548.5, 1.15, 1],
        [444.2, 551.8, 1.25, 2],
        [442.5, 556.8, 1.05, 0],
        [434.8, 560.2, 1.40, 1],
        [439.2, 564.5, 1.10, 2],
        [449.5, 563.8, 1.20, 0],
        [458.5, 556.4, 1.15, 1],
      ] as const) {
        const gy = Math.max(SWAMP_WATER_LEVEL - 0.22, map.getHeight(bx, bz));
        pushRock(z2RockMats, varIdx, bx, gy - 0.20, bz, bx * 0.6, sc, 0.06, -0.05);
      }

      for (let vi = 0; vi < 3; vi++) {
        for (const im of createInstancedAsset(rockVariants[vi], z1RockMats[vi], this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true })) {
          im.computeBoundingBox();
          im.computeBoundingSphere();
          if (z1RockMats[vi].length >= 3) {
            const lowCount = Math.max(1, Math.round(z1RockMats[vi].length * 0.48));
            this.biomeHeavyMeshes.push({ mesh: im, fullCount: z1RockMats[vi].length, lowCount });
            if (this.state.gfxQuality === 'low') im.count = lowCount;
          }
          z1WildGroup.add(im);
        }
        for (const im of createInstancedAsset(rockVariants[vi], z2RockMats[vi], this.fogCtrl.uniforms, { tintHex: 0x606658, tintStrength: 0.22, castShadow: false, receiveShadow: true })) {
          im.computeBoundingBox();
          im.computeBoundingSphere();
          if (z2RockMats[vi].length >= 3) {
            const lowCount = Math.max(1, Math.round(z2RockMats[vi].length * 0.34));
            this.biomeHeavyMeshes.push({ mesh: im, fullCount: z2RockMats[vi].length, lowCount });
            if (this.state.gfxQuality === 'low') im.count = lowCount;
          }
          z2Group.add(im);
        }
      }

      // STRICTLY 2 hero_single_root placements total (1 Broken Bridge bank, 1 Sunken Outpost mire shore; NEVER mass-instanced!)
      for (const [hx, hz, hyaw, hscale, tgtGroup] of [
        [BROKEN_BRIDGE_POS.x - 9.8, BROKEN_BRIDGE_POS.z + 10.6, 0.58, 1.02, z1WildGroup],
        [SWAMP_BASIN_CENTER.x - 6.0, SWAMP_BASIN_CENTER.z + 7.2, 1.45, 1.12, z2Group],
      ] as const) {
        if (!map.riverInfoAt(hx, hz).inRiver) {
          const heroRoot = gate56b.hero_single_root.scene.clone();
          prepareMatteMaterials(heroRoot, this.fogCtrl.uniforms, { tintHex: 0x4b4236, tintStrength: 0.25, castShadow: false, receiveShadow: true });
          heroRoot.position.set(hx, Math.max(WATER_LEVEL + 0.02, map.getHeight(hx, hz)) - 0.12, hz);
          heroRoot.rotation.set(0.06, hyaw, -0.04);
          heroRoot.scale.setScalar(hscale);
          tgtGroup.add(heroRoot);
        }
      }

      // Mossy fallen logs half-submerged along Broken Bridge, Intact Bridges & Sunken Outpost shorelines
      for (const [lx, lz, lyaw] of [
        [BROKEN_BRIDGE_POS.x + 8.6, BROKEN_BRIDGE_POS.z + 7.2, 0.42],
        [BROKEN_BRIDGE_POS.x - 8.4, BROKEN_BRIDGE_POS.z - 8.8, -0.58],
        [WEST_BRIDGE_POS.x + 8.8, WEST_BRIDGE_POS.z + 6.4, 0.85],
      ] as const) {
        const ly = Math.max(WATER_LEVEL - 0.10, map.getHeight(lx, lz));
        z1Fallen.push(mkMatrix(lx, ly - 0.08, lz, lyaw, 1.08));
      }
      for (const [lx, lz, lyaw] of [
        [SWAMP_BASIN_CENTER.x - 8.8, SWAMP_BASIN_CENTER.z + 12.2, 0.72],
        [SWAMP_BASIN_CENTER.x + 7.4, SWAMP_BASIN_CENTER.z + 11.4, -0.84],
        [Z2_BRIDGE_POS.x - 8.4, Z2_BRIDGE_POS.z - 6.8, 0.35],
      ] as const) {
        const ly = Math.max(SWAMP_WATER_LEVEL - 0.14, map.getHeight(lx, lz));
        z2Fallen.push(mkMatrix(lx, ly - 0.08, lz, lyaw, 1.05));
      }

      // Mask-driven clustered wetland grass tufts, river reeds & tall cattails (WetlandFoliage.ts)
      const z1WetGrassMats: THREE.Matrix4[] = [];
      const z1WetReedMats: THREE.Matrix4[] = [];
      const z1CattailMats: THREE.Matrix4[] = [];
      const z2WetGrassMats: THREE.Matrix4[] = [];
      const z2WetReedMats: THREE.Matrix4[] = [];
      const z2CattailMats: THREE.Matrix4[] = [];

      const pushCluster = (
        arr: THREE.Matrix4[],
        cap: number,
        cx: number,
        cz: number,
        count: number,
        spreadR: number,
        scMin: number,
        scMax: number,
        allowShallowWater = false,
        waterSurfaceY = WATER_LEVEL
      ) => {
        for (let k = 0; k < count && arr.length < cap; k++) {
          const ang = bioRand() * Math.PI * 2;
          const dist = Math.sqrt(bioRand()) * spreadR;
          const px = cx + Math.cos(ang) * dist;
          const pz = cz + Math.sin(ang) * dist;
          if (!isClearOfBridgeOrRoad(px, pz, 5.4)) continue;
          if (map.getSlopeDeg(px, pz) > 28) continue;
          const h = map.getHeight(px, pz);
          if (!allowShallowWater && h < waterSurfaceY + 0.02) continue;
          if (allowShallowWater && h < waterSurfaceY - 0.24) continue;
          arr.push(mkMatrix(px, h - 0.04, pz, bioRand() * Math.PI * 2, scMin + bioRand() * (scMax - scMin)));
        }
      };

      // River 1 organic cluster centers along bends + framing Broken Bridge & West Bridge banks
      for (let x = 86; x <= 716; x += 14.5) {
        const jx = x + (bioRand() - 0.5) * 9.0;
        const rc = map.river1CenterZ(jx);
        for (const side of [-1, 1]) {
          if (bioRand() > 0.72 && Math.abs(jx - BROKEN_BRIDGE_POS.x) > 22 && Math.abs(jx - WEST_BRIDGE_POS.x) > 22) continue;
          const bankZ = rc + side * (4.4 + bioRand() * 2.1);
          pushCluster(z1CattailMats, 220, jx, bankZ, 2 + Math.floor(bioRand() * 3), 1.75, 0.88, 1.24, true, WATER_LEVEL);
          pushCluster(z1WetReedMats, 440, jx + (bioRand() - 0.5) * 2.5, rc + side * (5.2 + bioRand() * 2.3), 4 + Math.floor(bioRand() * 4), 2.35, 0.85, 1.28, true, WATER_LEVEL);
          pushCluster(z1WetGrassMats, 640, jx + (bioRand() - 0.5) * 3.0, rc + side * (6.2 + bioRand() * 3.2), 5 + Math.floor(bioRand() * 4), 2.8, 0.90, 1.32, false, WATER_LEVEL);
          if (bioRand() < 0.38 && z1Ferns.length < 360) {
            const fx = jx + (bioRand() - 0.5) * 3.0;
            const fz = rc + side * (6.8 + bioRand() * 2.8);
            if (isClearOfBridgeOrRoad(fx, fz, 5.8) && map.getHeight(fx, fz) > WATER_LEVEL + 0.08) {
              z1Ferns.push(mkMatrix(fx, map.getHeight(fx, fz) - 0.02, fz, bioRand() * Math.PI * 2, 0.95 + bioRand() * 0.35));
              z1FernCols.push(pickPal(z1Palette));
            }
          }
        }
      }

      // Extra hero cattail, reed & fern pockets framing Broken Bridge & West Bridge banks (outside roadbed & deck)
      for (const b of [map.bridges[0], map.bridges[1]]) {
        if (!b) continue;
        const cY = Math.cos(b.yaw);
        const sY = Math.sin(b.yaw);
        for (const endSign of [-1, 1]) {
          for (const side of [-1, 1]) {
            const cx = b.x + side * 6.2 * cY + endSign * (b.halfLength - 2.8) * sY;
            const cz = b.z - side * 6.2 * sY + endSign * (b.halfLength - 2.8) * cY;
            pushCluster(z1CattailMats, 260, cx, cz, 5, 2.05, 1.02, 1.36, true, WATER_LEVEL);
            pushCluster(z1WetReedMats, 480, cx + side * 1.1, cz, 6, 2.45, 1.00, 1.38, true, WATER_LEVEL);
            pushCluster(z1WetGrassMats, 680, cx + side * 1.7, cz + endSign * 1.4, 7, 2.8, 0.98, 1.40, false, WATER_LEVEL);
          }
        }
      }

      // River 2 organic cluster centers
      for (let x = 132; x <= 680; x += 16.0) {
        const jx = x + (bioRand() - 0.5) * 9.0;
        const rc = map.river2CenterZ(jx);
        for (const side of [-1, 1]) {
          if (bioRand() > 0.68 && Math.abs(jx - Z2_BRIDGE_POS.x) > 22) continue;
          pushCluster(z2CattailMats, 180, jx, rc + side * (4.5 + bioRand() * 2.1), 2 + Math.floor(bioRand() * 3), 1.8, 0.86, 1.20, true, WATER_LEVEL);
          pushCluster(z2WetReedMats, 420, jx + (bioRand() - 0.5) * 2.5, rc + side * (5.3 + bioRand() * 2.3), 4 + Math.floor(bioRand() * 4), 2.4, 0.85, 1.25, true, WATER_LEVEL);
          pushCluster(z2WetGrassMats, 560, jx + (bioRand() - 0.5) * 3.0, rc + side * (6.2 + bioRand() * 3.0), 4 + Math.floor(bioRand() * 4), 2.8, 0.90, 1.30, false, WATER_LEVEL);
        }
      }

      // Sunken Outpost swamp waterline clusters (preserving open dark peat/water center breathing zone!)
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2 + bioRand() * 0.22;
        const rad = 14.5 + bioRand() * 7.5;
        const sx = SWAMP_BASIN_CENTER.x + Math.cos(a) * rad;
        const sz = SWAMP_BASIN_CENTER.z + Math.sin(a) * rad;
        if (!isClearOfBridgeOrRoad(sx, sz, 5.0)) continue;
        // Leave clear line-of-sight on approach from East causeway & south gate
        if (sx > 457 && sz > 537 && sz < 553) continue;
        pushCluster(z2CattailMats, 240, sx, sz, 2 + Math.floor(bioRand() * 3), 1.65, 0.90, 1.25, true, SWAMP_WATER_LEVEL);
        pushCluster(z2WetReedMats, 480, sx, sz, 4 + Math.floor(bioRand() * 3), 2.25, 0.88, 1.28, true, SWAMP_WATER_LEVEL);
        pushCluster(z2WetGrassMats, 640, sx + Math.cos(a) * 1.8, sz + Math.sin(a) * 1.8, 4, 2.4, 0.92, 1.32, false, SWAMP_WATER_LEVEL);
        if (i % 3 === 0 && z2Roots.length < 8) {
          const rx = sx + 0.5;
          const h = map.getHeight(rx, sz);
          if (h > SWAMP_WATER_LEVEL - 0.15) z2Roots.push(mkMatrix(rx, h - 0.08, sz, a, 0.85 + bioRand() * 0.25));
        }
        if (i % 4 === 0 && z2Morel.length < 14) {
          const mx = sx - 0.6;
          const mz = sz + 0.4;
          const h = map.getHeight(mx, mz);
          if (h > SWAMP_WATER_LEVEL + 0.05) z2Morel.push(mkMatrix(mx, h - 0.02, mz, a, 2.2 + bioRand() * 0.8));
        }
      }

      // Dense clustered woodland grass understory across Z1 & Z2 (blue-noise jittered around tree collars, cliff bases & road shoulders)
      const z1WoodlandGrassMats: THREE.Matrix4[] = [];
      const z2WoodlandGrassMats: THREE.Matrix4[] = [];
      const pushWoodlandCollar = (
        arr: THREE.Matrix4[],
        cap: number,
        cx: number,
        cz: number,
        count: number,
        minR: number,
        maxR: number,
        scMin: number,
        scMax: number
      ) => {
        for (let k = 0; k < count && arr.length < cap; k++) {
          const ang = bioRand() * Math.PI * 2;
          const r = minR + Math.sqrt(bioRand()) * (maxR - minR);
          const gx = cx + Math.cos(ang) * r;
          const gz = cz + Math.sin(ang) * r;
          if (!isGoodGround(gx, gz, true)) continue;
          if (Math.hypot(gx - SWAMP_BASIN_CENTER.x, gz - SWAMP_BASIN_CENTER.z) < 24) continue;
          const gy = map.getHeight(gx, gz);
          if (gy < WATER_LEVEL + 0.08) continue;
          arr.push(mkMatrix(gx, gy - 0.04, gz, bioRand() * Math.PI * 2, scMin + bioRand() * (scMax - scMin)));
        }
      };

      for (const t of map.trees) {
        if (t.x < 24 || t.x > WORLD_WIDTH - 24 || t.z < 24 || t.z > WORLD_DEPTH - 24) continue;
        if (t.zone === 1 && z1WoodlandGrassMats.length < 4400 && bioRand() < 0.72) {
          pushWoodlandCollar(z1WoodlandGrassMats, 4400, t.x, t.z, 3 + Math.floor(bioRand() * 4), 0.7, 3.4, 0.92, 1.38);
        } else if (t.zone === 2 && z2WoodlandGrassMats.length < 2200 && bioRand() < 0.58) {
          pushWoodlandCollar(z2WoodlandGrassMats, 2200, t.x, t.z, 2 + Math.floor(bioRand() * 3), 0.8, 3.2, 0.86, 1.26);
        }
      }
      for (const poly of getMainRoadPolylines()) {
        for (let pi = 0; pi < poly.length - 1; pi++) {
          const p0 = poly[pi];
          const p1 = poly[pi + 1];
          const dx = p1[0] - p0[0];
          const dz = p1[1] - p0[1];
          const len = Math.hypot(dx, dz);
          if (len < 1) continue;
          const nx = -dz / len;
          const nz = dx / len;
          const step = Math.max(1, Math.floor(len / 4.5));
          for (let s = 0; s < step; s++) {
            const t = (s + bioRand() * 0.85) / step;
            const rx = p0[0] + dx * t;
            const rz = p0[1] + dz * t;
            if (rz > ASHENFORD_BOUNDS.minZ - 3 || rz < ZONE_2_MIN_Z) continue;
            for (const side of [-1, 1]) {
              const off = 3.0 + bioRand() * 2.6;
              const cx = rx + nx * side * off;
              const cz = rz + nz * side * off;
              if (rz >= ZONE_1_MIN_Z) {
                pushWoodlandCollar(z1WoodlandGrassMats, 5200, cx, cz, 2, 0.1, 1.2, 0.88, 1.28);
              } else {
                pushWoodlandCollar(z2WoodlandGrassMats, 2700, cx, cz, 2, 0.1, 1.2, 0.82, 1.20);
              }
            }
          }
        }
      }

      const addWetlandInst = (
        targetGroup: THREE.Group,
        geom: THREE.BufferGeometry,
        mats: readonly THREE.Matrix4[],
        windAmp: number,
        heavyLowRatio = 0.30,
        lowVisible = true
      ) => {
        if (mats.length === 0) return;
        const mat = createWetlandFoliageMaterial(this.fogCtrl.uniforms, this.windUniforms, windAmp, 1.42);
        const built = buildSpatialFoliageCells(geom, mat, mats, {
          cellSize: 48,
          lowKeepRatio: heavyLowRatio,
          lowVisible,
        });
        for (const entry of built.entries) {
          this.biomeHeavyMeshes.push(entry);
          if (this.state.gfxQuality === 'low') {
            entry.mesh.visible = entry.lowVisible;
            entry.mesh.count = entry.lowCount;
          }
        }
        targetGroup.add(built.group);
      };

      addWetlandInst(z1WildGroup, wetGrassGeo, z1WetGrassMats, 0.065, 0.30, true);
      addWetlandInst(z1WildGroup, riverReedGeo, z1WetReedMats, 0.095, 0.28, true);
      addWetlandInst(z1WildGroup, cattailGeo, z1CattailMats, 0.105, 0.28, true);
      addWetlandInst(z1WildGroup, woodlandGrassGeo, z1WoodlandGrassMats, 0.075, 0.18, false);
      addWetlandInst(z2Group, wetGrassGeo, z2WetGrassMats, 0.065, 0.28, true);
      addWetlandInst(z2Group, riverReedGeo, z2WetReedMats, 0.095, 0.26, true);
      addWetlandInst(z2Group, cattailGeo, z2CattailMats, 0.105, 0.26, true);
      addWetlandInst(z2Group, woodlandGrassGeo, z2WoodlandGrassMats, 0.070, 0.18, false);

      for (const [bx, bz, sc] of [
        [493, 932, 0.92],
        [492, 902, 0.90],
      ] as const) {
        if (!map.riverInfoAt(bx, bz).inRiver && map.riverInfoAt(bx, bz).bankDist >= 4.0 && map.getDistanceToRoadM(bx, bz) >= 7.0) {
          z1DeadOaks.push(mkMatrix(bx, map.getHeight(bx, bz) - 0.14, bz, bx * 0.4, sc));
        }
      }
      for (let i = 0; i < 16 && z2DeadOaks.length < 5; i++) {
        const dx = 135 + ((i * 89 + 41) % 520);
        const dz = 395 + ((i * 53 + 23) % 245);
        if (Math.hypot(dx - WAYSTATION_2_POS.x, dz - WAYSTATION_2_POS.z) < 20) continue;
        if (Math.hypot(dx - SWAMP_BASIN_CENTER.x, dz - SWAMP_BASIN_CENTER.z) < 26) continue;
        if (!isGoodGround(dx, dz, false)) continue;
        z2DeadOaks.push(mkMatrix(dx, map.getHeight(dx, dz) - 0.14, dz, dx * 0.7, 0.80 + bioRand() * 0.25));
      }

      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.35;
        const rad = 36 + (i % 3) * 6;
        const ox = BOSS_CRATER_POS.x + Math.cos(ang) * rad;
        const oz = BOSS_CRATER_POS.z + Math.sin(ang) * rad;
        if (isGoodGround(ox, oz, false)) {
          z3BurnedOaks.push(mkMatrix(ox, map.getHeight(ox, oz) - 0.15, oz, ang, 0.88 + bioRand() * 0.3));
        }
      }
      for (let i = 0; i < 32 && z3BurnedOaks.length < 12; i++) {
        const ox = 85 + ((i * 97 + 19) % 620);
        const oz = 55 + ((i * 61 + 29) % 270);
        if (Math.hypot(ox - BOSS_CRATER_POS.x, oz - BOSS_CRATER_POS.z) < 42) continue;
        if (!isGoodGround(ox, oz, false)) continue;
        z3BurnedOaks.push(mkMatrix(ox, map.getHeight(ox, oz) - 0.15, oz, ox * 0.5, 0.90 + bioRand() * 0.32));
      }

      instInto(z1TownGroup, bioGrassMarramGltf.scene, z1TownGrassMarram, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        noCull: true,
        heavyLowRatio: 0.35,
        wind: true,
        instanceColors: z1TownGrassCols,
      });
      instInto(z1TownGroup, bioFernDeerGltf.scene, z1TownFerns, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        noCull: true,
        heavyLowRatio: 0.35,
        wind: true,
      });

      instInto(z1WildGroup, bioGrassMarramGltf.scene, z1GrassMarram, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.46,
        wind: true,
        instanceColors: z1GrassCols,
      });
      instInto(z1WildGroup, bioGrassCommonGltf.scene, z1CommonReeds, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.46,
        wind: true,
        instanceColors: z1ReedCols,
      });
      instInto(z1WildGroup, bioFernDeerGltf.scene, z1Ferns, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.46,
        wind: true,
        instanceColors: z1FernCols,
      });
      instInto(z1WildGroup, bioDebrisFallenGltf.scene, z1Fallen, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35 });
      instInto(z1WildGroup, bioDebrisStumpGltf.scene, z1Stumps, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35 });
      instInto(z1WildGroup, bioDebrisRootGltf.scene, z1Roots, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35 });
      instInto(z1WildGroup, bioDebrisLeafGltf.scene, z1Leaves, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35 });
      instInto(z1WildGroup, bioOakDeadGltf.scene, z1DeadOaks, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35, tintHex: 0x5c534c, tintStrength: 0.22 });

      instInto(z2Group, bioGrassCheatGltf.scene, z2Cheat, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.32,
        wind: true,
        instanceColors: z2CheatCols,
      });
      instInto(z2Group, bioGrassCommonGltf.scene, z2CommonReeds, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.32,
        wind: true,
        instanceColors: z2ReedCols,
      });
      instInto(z2Group, bioFernDeerGltf.scene, z2Ferns, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.32,
        wind: true,
        instanceColors: z2FernCols,
      });
      instInto(z2Group, bioFungusMorelGltf.scene, z2Morel, { castShadow: false, receiveShadow: false, heavyLowRatio: 0.34 });
      instInto(z2Group, bioDebrisFallenGltf.scene, z2Fallen, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.30 });
      instInto(z2Group, bioDebrisRootGltf.scene, z2Roots, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.30 });
      instInto(z2Group, bioOakDeadGltf.scene, z2DeadOaks, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.30, tintHex: 0x4b4744, tintStrength: 0.28 });

      instInto(z3Group, bioGrassCheatGltf.scene, z3Cheat, {
        castShadow: false,
        receiveShadow: false,
        doubleSideCutout: true,
        heavyLowRatio: 0.46,
        tintHex: 0x625a52,
        tintStrength: 0.40,
        wind: true,
        instanceColors: z3CheatCols,
      });
      instInto(z3Group, bioDebrisStumpGltf.scene, z3Stumps, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35, tintHex: 0x453e3b, tintStrength: 0.38 });
      instInto(z3Group, bioOakGltf.scene, z3BurnedOaks, { castShadow: false, receiveShadow: true, heavyLowRatio: 0.35, tintHex: 0x3b3532, tintStrength: 0.42 });

      this.scene.add(z1TownGroup, z1WildGroup, z2Group, z3Group);
      this.biomeGroups = { z1Town: z1TownGroup, z1Wild: z1WildGroup, z2: z2Group, z3: z3Group };
      this.biomeGrassTotal =
        z1TownGrassMarram.length +
        z1TownFerns.length +
        z1GrassMarram.length +
        z1CommonReeds.length +
        z1Ferns.length +
        z2Cheat.length +
        z2CommonReeds.length +
        z2Ferns.length +
        z3Cheat.length;
    };
    addBiomeZoneGroups();
    this.buildBiomeAtmosphereParticles();

    // Shared dark timber, slate roof & charred-peat root materials across Gatekeepers, Waystations & all Z1/Z2 POIs (draw-call compact)
    const palWallMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodRough,
      color: 0x5c442f,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.24,
    });
    const slateRoofMat = new THREE.MeshStandardMaterial({
      map: roofSlatesDiff,
      normalMap: roofSlatesNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: roofSlatesRough,
      color: 0x6f7378,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.24,
    });
    const charredAshMat = new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.12,
    });
    const cliffZ1Mat = createCliffRockMaterial(cliffRockDiff, cliffRockNor, cliffRockRough, this.fogCtrl.uniforms, 'z1_mossy');
    const cliffZ2Mat = createCliffRockMaterial(cliffRockDiff, cliffRockNor, cliffRockRough, this.fogCtrl.uniforms, 'z2_volcanic');
    this.organicStainTex = createOrganicStainTexture();
    this.ownedTextures.push(this.organicStainTex);

    const natureSceneMap: Partial<Record<Gate57NatureKey, THREE.Object3D>> = Object.fromEntries(
      GATE57_NATURE_KEYS.map((k) => [k, gate57Nature[k].scene])
    );
    const talusRocksShared = [gate56b.rock_moss_01.scene, gate56b.rock_moss_03.scene, gate56b.rock_moss_05.scene] as const;

    const SECONDARY_ECO_KEYS = new Set<Gate57NatureKey>(['pebble_01', 'grass_tall', 'grass_wispy', 'bush_common']);
    const commitEcoRegion = (
      collector: EcologicalInstanceCollector,
      cx: number,
      cz: number,
      maxDistSq: number,
      requireExplored = false,
      extraMeshes: Array<{ geom: THREE.BufferGeometry; mats: THREE.Matrix4[]; tintHex?: number; wind?: boolean }> = []
    ) => {
      const built = collector.buildSpatialCells(natureSceneMap, this.fogCtrl.uniforms, this.windUniforms, {
        cellSize: 48,
        secondaryKeys: SECONDARY_ECO_KEYS,
        lowKeepRatio: 0.32,
      });
      for (const entry of built.entries) {
        this.biomeHeavyMeshes.push(entry);
        if (this.state.gfxQuality === 'low') {
          entry.mesh.visible = entry.lowVisible;
          entry.mesh.count = entry.lowCount;
        }
      }
      for (const em of extraMeshes) {
        if (em.mats.length === 0) continue;
        const m = createWetlandFoliageMaterial(this.fogCtrl.uniforms, this.windUniforms, 0.075, 1.48);
        const fBuilt = buildSpatialFoliageCells(em.geom, m, em.mats, { cellSize: 48, lowKeepRatio: 0.32, lowVisible: true });
        for (const entry of fBuilt.entries) {
          this.biomeHeavyMeshes.push(entry);
          if (this.state.gfxQuality === 'low') {
            entry.mesh.visible = entry.lowVisible;
            entry.mesh.count = entry.lowCount;
          }
        }
        built.group.add(fBuilt.group);
      }
      this.scene.add(built.group);
      this.cullableLandmarks.push({ obj: built.group, x: cx, z: cz, maxDistSq, requireExplored });
    };

    const fernHeroGeomTemplate = bioFernDeerGltf.scene;
    const addHeroFernsInto = (
      fernMats: readonly THREE.Matrix4[],
      cx: number,
      cz: number,
      maxDistSq: number,
      requireExplored = false
    ) => {
      if (fernMats.length === 0) return;
      const fGroup = new THREE.Group();
      const clonedFern = fernHeroGeomTemplate.clone();
      clonedFern.traverse((o) => {
        const msh = o as THREE.Mesh;
        if (!msh.isMesh || !msh.material) return;
        const arr = Array.isArray(msh.material) ? msh.material : [msh.material];
        for (const mm of arr) {
          if (mm instanceof THREE.MeshStandardMaterial) {
            mm.side = THREE.DoubleSide;
            mm.alphaTest = 0.42;
            mm.transparent = false;
            mm.roughness = 0.92;
            mm.metalness = 0.0;
          }
        }
      });
      for (const im of createInstancedAsset(clonedFern, [...fernMats], this.fogCtrl.uniforms, {
        castShadow: false,
        receiveShadow: false,
        windUniforms: this.windUniforms,
        windAmp: 0.08,
        windFreq: 1.55,
      })) {
        im.computeBoundingBox();
        im.computeBoundingSphere();
        const lowCount = Math.max(1, Math.round(fernMats.length * 0.35));
        this.biomeHeavyMeshes.push({ mesh: im, fullCount: fernMats.length, lowCount, lowVisible: true });
        if (this.state.gfxQuality === 'low') im.count = lowCount;
        fGroup.add(im);
      }
      this.scene.add(fGroup);
      this.cullableLandmarks.push({ obj: fGroup, x: cx, z: cz, maxDistSq, requireExplored });
    };

    const isClearEcoSpot = (x: number, z: number, minRoadDist = 6.2): boolean => {
      if (this.state.map.riverInfoAt(x, z).inRiver) return false;
      if (this.state.map.bridgeAt(x, z)) return false;
      if (this.state.map.getDistanceToRoadM(x, z) < minRoadDist) return false;
      return true;
    };

    // Gate 5.7A-2 Broken Bridge 3-layer ecological bank framing (zero black-star fern rosettes!)
    {
      const bb = BROKEN_BRIDGE_POS;
      const bbEco = new EcologicalInstanceCollector();
      const bbFerns: THREE.Matrix4[] = [];
      const bbDummy = new THREE.Object3D();
      const bbStatic = new THREE.Group();
      const cY = Math.cos(-this.state.map.river1Slope(bb.x));
      const sY = Math.sin(-this.state.map.river1Slope(bb.x));
      // South-west & North-east bank deadwood anchor
      const trunkX = bb.x - 10.6;
      const trunkZ = this.state.map.river1CenterZ(trunkX) + 6.4;
      const trunkObj = gate57.dead_tree_trunk.scene.clone();
      trunkObj.position.set(trunkX, Math.max(WATER_LEVEL + 0.02, this.state.map.getHeight(trunkX, trunkZ)) - 0.14, trunkZ);
      trunkObj.rotation.set(0.06, 0.72, -0.05);
      trunkObj.scale.setScalar(0.88);
      bbStatic.add(trunkObj);

      const stumpX = bb.x + 11.2;
      const stumpZ = this.state.map.river1CenterZ(stumpX) - 6.8;
      const stumpObj = gate57.tree_stump_01.scene.clone();
      stumpObj.position.set(stumpX, Math.max(WATER_LEVEL + 0.05, this.state.map.getHeight(stumpX, stumpZ)) - 0.14, stumpZ);
      stumpObj.rotation.set(0, -0.5, 0);
      stumpObj.scale.setScalar(0.95);
      bbStatic.add(stumpObj);

      const bbMerged = mergeStaticByMaterial(bbStatic, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true, frustumCulled: true });
      this.scene.add(bbMerged);
      this.cullableLandmarks.push({ obj: bbMerged, x: bb.x, z: bb.z, maxDistSq: 120 * 120 });

      const canopySpots: Array<[number, number, 'pine_01' | 'pine_02' | 'common_tree_01', number]> = [
        [-14.5, 9.5, 'pine_01', 1.05],
        [-16.2, -10.8, 'common_tree_01', 0.96],
        [15.4, 11.2, 'pine_02', 1.02],
        [14.8, -11.4, 'pine_01', 0.94],
      ];
      for (const [dx, dz, sp, sc] of canopySpots) {
        const px = bb.x + dx;
        const pz = bb.z + dz;
        if (!isClearEcoSpot(px, pz, 6.8)) continue;
        const py = this.state.map.getHeight(px, pz);
        if (py < WATER_LEVEL + 0.15) continue;
        bbEco.add(sp, px, py - 0.16, pz, px * 0.4, sc);
        bbEco.add('bush_common', px + (dx > 0 ? -1.4 : 1.4), py - 0.06, pz + 0.9, pz * 0.5, 0.94);
        bbDummy.position.set(px - (dx > 0 ? 1.1 : -1.1), py - 0.03, pz - 0.8);
        bbDummy.rotation.set(0, px * 0.9, 0);
        bbDummy.scale.setScalar(1.06);
        bbDummy.updateMatrix();
        bbFerns.push(bbDummy.matrix.clone());
      }
      for (let i = 0; i < 20; i++) {
        const sideX = i % 2 === 0 ? -1 : 1;
        const endZ = i % 4 < 2 ? -1 : 1;
        const rx = bb.x + sideX * (7.6 + (i % 3) * 2.4) * cY + endZ * (8.2 + (i % 5) * 2.2) * sY;
        const rz = bb.z - sideX * (7.6 + (i % 3) * 2.4) * sY + endZ * (8.2 + (i % 5) * 2.2) * cY;
        if (!isClearEcoSpot(rx, rz, 6.0)) continue;
        const ry = this.state.map.getHeight(rx, rz);
        if (ry < WATER_LEVEL + 0.04) continue;
        if (i % 3 === 0) {
          bbDummy.position.set(rx, ry - 0.03, rz);
          bbDummy.rotation.set(0, i * 1.1, 0);
          bbDummy.scale.setScalar(0.95 + (i % 3) * 0.14);
          bbDummy.updateMatrix();
          bbFerns.push(bbDummy.matrix.clone());
        } else {
          bbEco.add('grass_tall', rx, ry - 0.04, rz, i * 1.1, 0.98 + (i % 3) * 0.14);
        }
        if (i % 3 === 1) {
          bbEco.add('pebble_01', rx + 0.5, ry - 0.04, rz - 0.4, i * 0.7, 0.92);
        }
      }
      commitEcoRegion(bbEco, bb.x, bb.z, 120 * 120, false);
      addHeroFernsInto(bbFerns, bb.x, bb.z, 120 * 120, false);
    }

    const darkWetRootMat = new THREE.MeshStandardMaterial({
      map: woodAlbedo,
      normalMap: woodNor,
      roughnessMap: woodRough,
      color: 0x31251b,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.20,
    });
    const applyPalisadeTimberMat = (obj: THREE.Object3D, matOverride: THREE.Material = palWallMat) => {
      obj.traverse((child) => {
        const m = child as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const posAttr = m.geometry.getAttribute('position');
        if (posAttr) {
          const uvs = new Float32Array(posAttr.count * 2);
          for (let i = 0; i < posAttr.count; i++) {
            uvs[i * 2] = (posAttr.getX(i) + posAttr.getZ(i)) * 0.65;
            uvs[i * 2 + 1] = posAttr.getY(i) * 0.45;
          }
          m.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        }
        m.material = matOverride;
      });
    };

    // Helper: Grounded wetland duckboard section with 2 sunken longitudinal stringers, peat pilings & cross planks
    const addGroundedDuckboardRun = (
      parent: THREE.Group,
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      widthM: number,
      plankCount: number,
      yOffset = 0.03
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const runLen = Math.hypot(dx, dz);
      if (runLen < 0.4) return;
      const yaw = Math.atan2(dx, dz);
      const perpX = Math.cos(yaw);
      const perpZ = -Math.sin(yaw);
      const y0 = Math.max(SWAMP_WATER_LEVEL + 0.08, this.state.map.getHeight(x0, z0));
      const y1 = Math.max(SWAMP_WATER_LEVEL + 0.08, this.state.map.getHeight(x1, z1));
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const pitchSlope = -Math.atan2(y1 - y0, runLen);
      for (const sSign of [-1, 1]) {
        const strMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, runLen + 0.35), palWallMat);
        strMesh.position.set(midX + perpX * sSign * (widthM * 0.36), midY + yOffset - 0.02, midZ + perpZ * sSign * (widthM * 0.36));
        strMesh.rotation.order = 'YXZ';
        strMesh.rotation.y = yaw;
        strMesh.rotation.x = pitchSlope;
        parent.add(strMesh);
      }
      // Corner & mid-span vertical peat pilings seated below swamp waterline
      for (const pT of [0.05, 0.5, 0.95]) {
        const bx = x0 + dx * pT;
        const bz = z0 + dz * pT;
        const pyTop = y0 + (y1 - y0) * pT + yOffset;
        for (const sSign of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.95, 0.15), palWallMat);
          post.position.set(bx + perpX * sSign * (widthM * 0.44), pyTop - 0.36, bz + perpZ * sSign * (widthM * 0.44));
          parent.add(post);
        }
      }
      for (let pi = 0; pi < plankCount; pi++) {
        const t = plankCount === 1 ? 0.5 : pi / (plankCount - 1);
        const px = x0 + dx * t;
        const pz = z0 + dz * t;
        const py = Math.max(y0 + (y1 - y0) * t, this.state.map.getHeight(px, pz));
        const plank = new THREE.Mesh(new THREE.BoxGeometry(widthM + ((pi % 2) * 0.10 - 0.05), 0.09, 0.42), palWallMat);
        plank.position.set(px + perpX * (((pi % 3) - 1) * 0.04), py + yOffset + 0.04, pz + perpZ * (((pi % 3) - 1) * 0.04));
        plank.rotation.y = yaw + (((pi * 7) % 5) - 2) * 0.018;
        parent.add(plank);
      }
    };

    // CREATOR LOCK A (Gate 5.7A): 100% NATURAL Gatekeeper 1 & Gatekeeper 2 Canyon Passes (ZERO artificial banners, stakes, walls, watchposts, braziers or mini-castles!)
    for (const cp of [CHOKEPOINT_1_POS, CHOKEPOINT_2_POS]) {
      const isGk2 = cp === CHOKEPOINT_2_POS;
      const passGroup = new THREE.Group();
      const passStatic = new THREE.Group();
      const passEco = new EcologicalInstanceCollector();

      if (!isGk2) {
        // Gatekeeper 1 (Z1 -> Z2 Natural Woodland Canyon Pass): asymmetric mossy rock_face_01/02 cliffs + talus scree + fallen dead_tree_trunk + multi-layer transition
        placeCanyonCliffCluster({
          targetGroup: passGroup,
          centerX: cp.x,
          centerZ: cp.z,
          rockFace01: gate57.rock_face_01.scene,
          rockFace02: gate57.rock_face_02.scene,
          talusModels: talusRocksShared,
          cliffMat: cliffZ1Mat,
          getHeight: (x, z) => this.state.map.getHeight(x, z),
          modules: [
            { dx: -9.4, dz: 7.8, model: 'rock_face_02', yaw: 1.56, sx: 1.18, sy: 1.24, sz: 1.16, buryY: 1.5 },
            { dx: -10.8, dz: 0.2, model: 'rock_face_01', yaw: 1.32, sx: 1.36, sy: 1.58, sz: 1.26, buryY: 1.5 },
            { dx: -12.4, dz: -7.4, model: 'rock_face_02', yaw: 1.06, sx: 1.32, sy: 1.42, sz: 1.28, buryY: 1.6 },
            { dx: 10.6, dz: 5.9, model: 'rock_face_01', yaw: -1.42, sx: 1.26, sy: 1.38, sz: 1.22, buryY: 1.5 },
            { dx: 10.2, dz: -1.6, model: 'rock_face_02', yaw: -1.68, sx: 1.28, sy: 1.28, sz: 1.20, buryY: 1.5 },
            { dx: 12.2, dz: -8.2, model: 'rock_face_01', yaw: -1.18, sx: 1.34, sy: 1.54, sz: 1.24, buryY: 1.5 },
          ],
          seedOffset: 1,
        });

        // Hero fallen dead_tree_trunk grounded along SW canyon shoulder (clear of central pass throat |dx| < 6.5m)
        const trkX = cp.x - 8.4;
        const trkZ = cp.z + 9.2;
        const trkObj = gate57.dead_tree_trunk.scene.clone();
        trkObj.position.set(trkX, this.state.map.getHeight(trkX, trkZ) - 0.14, trkZ);
        trkObj.rotation.set(0.05, 0.72, -0.06);
        trkObj.scale.setScalar(0.96);
        passStatic.add(trkObj);

        // Dark wet roots & natural boulder framing along pass margins (outside road throat)
        for (const [rxo, rzo, rYaw, rSc] of [
          [-7.6, 5.2, 0.65, 1.15],
          [7.8, -5.8, -1.1, 1.20],
          [-7.9, -6.2, 2.2, 1.05],
          [7.6, 5.4, -2.4, 1.10],
        ] as const) {
          const rx = cp.x + rxo;
          const rz = cp.z + rzo;
          const rClone = bioDebrisRootGltf.scene.clone();
          applyPalisadeTimberMat(rClone, darkWetRootMat);
          rClone.position.set(rx, this.state.map.getHeight(rx, rz) - 0.10, rz);
          rClone.rotation.set(0.08, rYaw, 0.05);
          rClone.scale.setScalar(rSc);
          passStatic.add(rClone);
        }

        // 3-layer woodland -> damp mire vegetation transition (clear hero cliff silhouette, desaturated canopy, zero black-star fern rosettes!)
        for (const [dx, dz, sp, sc] of [
          [-16.4, 10.6, 'pine_01', 1.12],
          [17.8, 13.6, 'pine_02', 1.06],
          [20.2, 8.8, 'common_tree_01', 0.96],
          [-17.2, -12.8, 'dead_tree_01', 0.98],
          [16.8, -13.6, 'dead_tree_01', 0.95],
        ] as const) {
          const px = cp.x + dx;
          const pz = cp.z + dz;
          passEco.add(sp, px, this.state.map.getHeight(px, pz) - 0.25, pz, dx * 0.4, sc);
        }
        const gk1Ferns: THREE.Matrix4[] = [];
        const gk1Dummy = new THREE.Object3D();
        for (let i = 0; i < 14; i++) {
          const sideSign = i % 2 === 0 ? -1 : 1;
          const zOff = -9.5 + i * 1.65;
          const px = cp.x + sideSign * (6.9 + (i % 3) * 1.35);
          const pz = cp.z + zOff;
          if (Math.abs(px - cp.x) < 6.4) continue;
          const py = this.state.map.getHeight(px, pz);
          gk1Dummy.position.set(px, py - 0.04, pz);
          gk1Dummy.rotation.set(0, i * 1.1, 0);
          gk1Dummy.scale.setScalar(0.95 + (i % 2) * 0.16);
          gk1Dummy.updateMatrix();
          gk1Ferns.push(gk1Dummy.matrix.clone());
          if (i % 2 === 0) {
            passEco.add('grass_tall', px + sideSign * 0.7, py - 0.04, pz + 0.5, i * 0.8, 1.05);
          }
          if (i % 4 === 1) {
            passEco.add('bush_common', px + sideSign * 1.1, py - 0.08, pz - 0.4, i * 1.4, 0.85);
          }
        }
        commitEcoRegion(passEco, cp.x, cp.z, 125 * 125, false);
        addHeroFernsInto(gk1Ferns, cp.x, cp.z, 125 * 125, false);
      } else {
        // Gatekeeper 2 (Z2 -> Z3 Natural Volcanic Gorge Pass): matte dark basalt rock_face_01/02 + matched basalt talus + charred roots + HDR ember fissures
        placeCanyonCliffCluster({
          targetGroup: passGroup,
          centerX: cp.x,
          centerZ: cp.z,
          rockFace01: gate57.rock_face_01.scene,
          rockFace02: gate57.rock_face_02.scene,
          talusModels: [gate57Nature.rock_med_01.scene, gate57Nature.rock_med_02.scene],
          cliffMat: cliffZ2Mat,
          getHeight: (x, z) => this.state.map.getHeight(x, z),
          modules: [
            { dx: -9.8, dz: 7.4, model: 'rock_face_01', yaw: 1.50, sx: 1.26, sy: 1.38, sz: 1.22, buryY: 1.5 },
            { dx: -10.8, dz: 0.6, model: 'rock_face_02', yaw: 1.55, sx: 1.36, sy: 1.54, sz: 1.28, buryY: 1.5 },
            { dx: -12.0, dz: -7.0, model: 'rock_face_01', yaw: 1.22, sx: 1.32, sy: 1.48, sz: 1.24, buryY: 1.6 },
            { dx: 10.2, dz: 6.6, model: 'rock_face_02', yaw: -1.45, sx: 1.26, sy: 1.36, sz: 1.20, buryY: 1.5 },
            { dx: 10.8, dz: -0.8, model: 'rock_face_01', yaw: -1.48, sx: 1.34, sy: 1.50, sz: 1.26, buryY: 1.5 },
            { dx: 12.2, dz: -7.4, model: 'rock_face_02', yaw: -1.20, sx: 1.28, sy: 1.44, sz: 1.22, buryY: 1.5 },
          ],
          seedOffset: 2,
          overrideTalusMaterial: true,
        });

        // Grounded dark charred roots flattened into volcanic scree (NEVER glossy or pale!)
        for (const [rxo, rzo, rYaw, rSc] of [
          [-7.8, -2.4, 0.9, 1.26],
          [8.0, 2.6, -1.3, 1.20],
          [-8.4, 5.4, 1.85, 1.12],
          [8.2, -5.8, -2.1, 1.15],
        ] as const) {
          const rrx = cp.x + rxo;
          const rrz = cp.z + rzo;
          const rInst = bioDebrisRootGltf.scene.clone();
          applyPalisadeTimberMat(rInst, darkWetRootMat);
          rInst.position.set(rrx, this.state.map.getHeight(rrx, rrz) - 0.14, rrz);
          rInst.rotation.set(0.08, rYaw, (rxo > 0 ? 1 : -1) * 0.10);
          rInst.scale.setScalar(rSc);
          passStatic.add(rInst);
        }

        // Fallen charred dead trunk & irregular progressive ash ground stain leading North into Z3 (ZERO round circle!)
        const gk2Trunk = gate57.dead_tree_trunk.scene.clone();
        applyPalisadeTimberMat(gk2Trunk, darkWetRootMat);
        gk2Trunk.position.set(cp.x + 8.8, this.state.map.getHeight(cp.x + 8.8, cp.z - 4.4) - 0.18, cp.z - 4.4);
        gk2Trunk.rotation.set(0.10, -0.75, 0.08);
        gk2Trunk.scale.setScalar(0.92);
        passStatic.add(gk2Trunk);

        passGroup.add(
          createOrganicStainCluster({
            stainTex: this.organicStainTex,
            fogUniforms: this.fogCtrl.uniforms,
            x: cp.x,
            z: cp.z - 3.0,
            getHeight: (x, z) => this.state.map.getHeight(x, z),
            baseRadius: 8.6,
            colorHex: 0x1a1518,
            opacity: 0.72,
            seed: 4,
          })
        );

        // Natural glowing volcanic ember fissures tucked into cliff-base rock crevices (HDR tint catches High bloom!)
        const fissureMat = applyFogOfWar(
          new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.72, 0.22), transparent: true, opacity: 0.88 }),
          this.fogCtrl.uniforms
        );
        for (const side of [-1, 1]) {
          const fx = cp.x + side * 8.4;
          const fz = cp.z - side * 1.2;
          const fy = this.state.map.getHeight(fx, fz);
          const vein = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.10, 0.34), fissureMat);
          vein.position.set(fx, fy + 0.06, fz);
          vein.rotation.set(0.12, side * 0.65, -0.06);
          passGroup.add(vein);
          this.torchFlames.push(vein);
          this.lightAnchors.push({ pos: new THREE.Vector3(fx, fy + 1.6, fz), color: 0xe86c32, intensity: 4.4, distance: 18, requireExplored: true });
        }

        for (const [dx, dz, sp, sc] of [
          [-15.0, 9.2, 'dead_tree_01', 1.05],
          [15.4, 9.8, 'dead_tree_02', 1.02],
          [-14.6, -11.8, 'dead_tree_03', 0.98],
          [14.8, -11.4, 'dead_tree_04', 0.96],
        ] as const) {
          const px = cp.x + dx;
          const pz = cp.z + dz;
          passEco.add(sp, px, this.state.map.getHeight(px, pz) - 0.25, pz, dx * 0.5, sc);
        }
        for (let i = 0; i < 16; i++) {
          const sideSign = i % 2 === 0 ? -1 : 1;
          const px = cp.x + sideSign * (7.2 + (i % 3) * 1.4);
          const pz = cp.z - 9.5 + i * 1.45;
          if (Math.abs(px - cp.x) < 6.6) continue;
          const py = this.state.map.getHeight(px, pz);
          passEco.add(i % 2 === 0 ? 'rock_med_01' : 'grass_wispy', px, py - 0.08, pz, i * 1.3, 0.95);
          if (i % 3 === 0) passEco.add('pebble_01', px + sideSign * 0.6, py - 0.03, pz + 0.4, i * 0.6, 1.05);
        }
        commitEcoRegion(passEco, cp.x, cp.z, 125 * 125, false);
      }

      passGroup.add(
        mergeStaticByMaterial(passStatic, this.fogCtrl.uniforms, {
          tintHex: isGk2 ? 0x3b353c : 0x524c44,
          tintStrength: isGk2 ? 0.30 : 0.16,
          castShadow: false,
          receiveShadow: true,
          frustumCulled: true,
        })
      );
      this.scene.add(passGroup);
      this.cullableLandmarks.push({ obj: passGroup, x: cp.x, z: cp.z, maxDistSq: 95 * 95 });
    }

    // B04 & B05: Distinct Waystation Sanctuaries (Z1 Mossy Fringe roadside yard vs Z2 raised-piling wetland refuge)
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const isZ2Waystation = ws === WAYSTATION_2_POS;
      const wsGroup = new THREE.Group();
      const wsStatic = new THREE.Group();

      if (!isZ2Waystation) {
        // B04 Waystation 1 (Z1 Mossy Fringe): Maintained timber-and-slate roadside shelter + split-rail/timber fence + parked cart bay
        const shX = ws.x - 2.6;
        const shZ = ws.z - 2.7;
        const shY = this.state.map.getHeight(shX, shZ);
        // Timber posts + crossbeam + pitched slate roof + stone chimney stub
        for (const [pxo, pzo] of [[-2.0, -1.3], [2.0, -1.3], [-2.0, 1.3], [2.0, 1.3]] as const) {
          addBridgeBox(wsStatic, palWallMat, 0.24, 2.7, 0.24, shX + pxo, shY + 1.35, shZ + pzo, 0, 0.25, 0, 0.35);
        }
        addBridgeBox(wsStatic, palWallMat, 4.3, 1.35, 0.18, shX - 0.3, shY + 1.25, shZ - 1.35, 0, 0.25, 0, 0.35);
        addBridgeBox(wsStatic, slateRoofMat, 4.9, 0.20, 3.4, shX, shY + 2.72, shZ, 0.28, 0.25, 0, 0.32);
        addBridgeBox(wsStatic, bStoneMat, 0.95, 3.2, 0.95, shX - 1.85, shY + 1.55, shZ - 1.15, 0, 0.25, 0, 0.28);

        // Connected dark-wood split-rail / low perimeter fence framing W/N/E yard with South entry open
        const fenceRing: Array<[number, number, number]> = [
          [-6.4, 3.2, Math.PI * 0.48],
          [-6.6, -1.0, Math.PI * 0.50],
          [-5.6, -5.2, Math.PI * 0.24],
          [-1.8, -6.7, 0.05],
          [2.4, -6.6, -0.08],
          [5.8, -5.0, -Math.PI * 0.26],
          [6.7, -0.8, -Math.PI * 0.50],
          [6.3, 3.2, -Math.PI * 0.48],
        ];
        for (const [fxo, fzo, fyaw] of fenceRing) {
          const fx = ws.x + fxo;
          const fz = ws.z + fzo;
          const fInst = fenceSplitRailGltf.scene.clone();
          applyPalisadeTimberMat(fInst);
          fInst.position.set(fx, this.state.map.getHeight(fx, fz) - 0.05, fz);
          fInst.rotation.set(0, fyaw, 0);
          fInst.scale.set(1.25, 1.12, 1.12);
          wsStatic.add(fInst);
        }

        // Dry supply cluster + cooking cauldron + bench/stool + parked cart bay on East side + roadside signpost
        placeStaticIn(wsStatic, fpCrateWoodGltf.scene, ws.x - 1.9, shY, ws.z - 2.3, 0.25, 1.05);
        placeStaticIn(wsStatic, fpBarrelGltf.scene, ws.x - 3.6, shY, ws.z - 2.4, 0.4, 1.08);
        placeStaticIn(wsStatic, fpBarrelGltf.scene, ws.x + 2.4, this.state.map.getHeight(ws.x + 2.4, ws.z - 3.1), ws.z - 3.1, 0.0, 1.12);
        placeStaticIn(wsStatic, fpBagGltf.scene, ws.x - 1.1, shY, ws.z - 1.6, 0.9, 1.15);
        for (let fi = 0; fi < 4; fi++) {
          const lx = ws.x + 1.15 + (fi % 2) * 0.20;
          const lz = ws.z + 0.65;
          addBridgeBox(
            wsStatic,
            palWallMat,
            0.16,
            0.14,
            0.78,
            lx,
            this.state.map.getHeight(lx, lz) + 0.08 + Math.floor(fi / 2) * 0.13,
            lz,
            0,
            0.58 + fi * 0.06,
            0,
            0.35
          );
        }
        placeStaticIn(wsStatic, villageCartGltf.scene, ws.x + 4.1, this.state.map.getHeight(ws.x + 4.1, ws.z + 0.4), ws.z + 0.4, -0.75, 0.88);
        placeStaticIn(wsStatic, gate56b.fp_stool.scene, ws.x - 1.8, this.state.map.getHeight(ws.x - 1.8, ws.z + 0.5), ws.z + 0.5, 0.4, 1.05);
        placeStaticIn(wsStatic, fpCauldronGltf.scene, ws.x - 0.3, this.state.map.getHeight(ws.x - 0.3, ws.z + 0.3), ws.z + 0.3, 0.3, 1.05);
        placeStaticIn(wsStatic, gate56b.md_campfire.scene, ws.x - 0.3, this.state.map.getHeight(ws.x - 0.3, ws.z + 0.3) - 0.02, ws.z + 0.3, 0.2, 1.05);
        const spX = ws.x - 4.5;
        const spZ = ws.z + 5.8;
        const spY = this.state.map.getHeight(spX, spZ);
        addBridgeBox(wsStatic, palWallMat, 0.18, 2.25, 0.18, spX, spY + 1.08, spZ, 0, 0.55, 0, 0.35);
        addBridgeBox(wsStatic, palWallMat, 1.05, 0.24, 0.08, spX + 0.15, spY + 1.92, spZ + 0.08, 0, 0.48, 0.05, 0.35);
        addBridgeBox(wsStatic, palWallMat, 1.8, 0.14, 0.50, ws.x + 1.4, this.state.map.getHeight(ws.x + 1.4, ws.z - 1.1) + 0.42, ws.z - 1.1, 0, 0.45, 0, 0.35);
      } else {
        // B05 Waystation 2 (Z2 Spore Mire): Defensive wetland refuge BUILT RAISED ON TIMBER PILINGS & STONE FOOTINGS + Duckboards
        const deckX = ws.x - 1.1;
        const deckZ = ws.z - 2.1;
        const deckGroundY = this.state.map.getHeight(deckX, deckZ);
        const deckTopY = deckGroundY + 0.42;

        // Driven timber pilings + mossy stone pier footings under raised platform
        for (const [pxo, pzo] of [[-2.5, -1.9], [0, -1.9], [2.5, -1.9], [-2.5, 1.9], [0, 1.9], [2.5, 1.9]] as const) {
          addBridgeBox(wsStatic, bridgeMossStoneMat, 0.56, 0.52, 0.56, deckX + pxo, deckGroundY + 0.08, deckZ + pzo, 0, 0.2, 0, 0.28);
          addBridgeBox(wsStatic, palWallMat, 0.26, 0.72, 0.26, deckX + pxo, deckGroundY + 0.24, deckZ + pzo, 0, 0.2, 0, 0.35);
        }
        // Main elevated weathered timber platform & dry roofed shelter lean-to
        addBridgeBox(wsStatic, palWallMat, 5.8, 0.18, 4.4, deckX, deckTopY - 0.09, deckZ, 0, 0.12, 0, 0.38);
        placeStaticIn(wsStatic, gate56b.md_tent_dark.scene, deckX - 1.1, deckTopY, deckZ - 0.4, 0.38, 0.88);
        placeStaticIn(wsStatic, gate56b.fp_chest_wood.scene, deckX + 1.6, deckTopY, deckZ - 0.8, -0.5, 1.08);
        placeStaticIn(wsStatic, fpCrateWoodGltf.scene, deckX + 1.9, deckTopY, deckZ + 0.6, 0.35, 1.0);
        placeStaticIn(wsStatic, fpBarrelGltf.scene, deckX + 0.8, deckTopY, deckZ - 1.3, 0.2, 1.05);
        placeStaticIn(wsStatic, fpBagGltf.scene, deckX + 1.2, deckTopY, deckZ + 1.2, 0.8, 1.1);
        placeStaticIn(wsStatic, gate56b.fp_pot_1.scene, ws.x - 0.8, this.state.map.getHeight(ws.x - 0.8, ws.z + 0.6), ws.z + 0.6, 0.3, 1.05);
        placeStaticIn(wsStatic, fpCauldronGltf.scene, ws.x - 0.3, this.state.map.getHeight(ws.x - 0.3, ws.z + 0.3), ws.z + 0.3, -0.2, 1.08);
        placeStaticIn(wsStatic, gate56b.md_campfire.scene, ws.x - 0.3, this.state.map.getHeight(ws.x - 0.3, ws.z + 0.3) - 0.02, ws.z + 0.3, 0.5, 1.05);
        placeStaticIn(wsStatic, propFirewoodGltf.scene, ws.x + 1.3, this.state.map.getHeight(ws.x + 1.3, ws.z + 0.4), ws.z + 0.4, 0.7, 1.12);

        // Grounded timber duckboard walkway linking elevated deck South across mire entry toward dry approach road
        addGroundedDuckboardRun(wsStatic, deckX + 0.4, deckZ + 2.3, ws.x + 0.2, ws.z + 7.2, 2.35, 12, 0.04);

        // Exterior sharpened defensive stakes framing wet mire flanks (calibrated dark wood)
        for (const [sxo, szo, syaw] of [[-8.8, -2.5, -1.7], [-6.8, -7.2, -2.5], [0.5, -8.8, Math.PI], [7.2, -6.8, 2.4], [8.8, -1.8, 1.6]] as const) {
          const sx = ws.x + sxo;
          const sz = ws.z + szo;
          const st = mdStakesRowGltf.scene.clone();
          applyPalisadeTimberMat(st);
          st.position.set(sx, this.state.map.getHeight(sx, sz) - 0.14, sz);
          st.rotation.set(0, syaw, 0);
          st.scale.setScalar(1.1);
          wsStatic.add(st);
        }
        for (const [rxo, rzo, sc] of [[-9.2, 4.2, 1.15], [8.6, 4.8, 1.25], [-8.8, -5.8, 1.1]] as const) {
          const rx = ws.x + rxo;
          const rz = ws.z + rzo;
          placeStaticIn(wsStatic, gate56b.rock_moss_03.scene, rx, this.state.map.getHeight(rx, rz) - 0.2, rz, rxo, sc);
        }
      }

      for (const sx of [-1, 1]) {
        const lx = ws.x + sx * 3.85;
        const lz = ws.z + 5.95;
        const ly = this.state.map.getHeight(lx, lz);
        const lPost = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.25, 0.22), palWallMat);
        lPost.position.set(lx, ly + 1.12, lz);
        wsStatic.add(lPost);
        placeStaticIn(wsStatic, propLanternGltf.scene, lx, ly + 2.22, lz, 0, 1.2);
        const lOrb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 6), bridgeLanternGlowMat);
        lOrb.position.set(lx, ly + 2.4, lz);
        wsGroup.add(lOrb);
        this.torchFlames.push(lOrb);

        const bx = ws.x + sx * 4.95;
        const bz = ws.z + 5.2;
        placeStaticIn(wsStatic, propBannerGltf.scene, bx, this.state.map.getHeight(bx, bz), bz, sx * -0.25, 1.18);
      }
      const ringRadius = 7.4;
      const ringSteps = 14;
      for (let i = 0; i < ringSteps; i++) {
        const a = (i / ringSteps) * Math.PI * 2;
        const ox = Math.cos(a) * ringRadius;
        const oz = Math.sin(a) * ringRadius;
        if (Math.abs(ox) <= 3.6 && oz > 2.2) continue;
        const px = ws.x + ox;
        const pz = ws.z + oz;
        const py = this.state.map.getHeight(px, pz) - 0.08;
        const perimObj = (i % 2 === 0 ? palisadeStakesGltf.scene : palisadeBarricadeGltf.scene).clone();
        applyPalisadeTimberMat(perimObj, palWallMat);
        perimObj.position.set(px, py, pz);
        perimObj.rotation.set(0, Math.atan2(ox, oz), 0);
        perimObj.scale.set(1.05, 1.31, 1.05);
        wsStatic.add(perimObj);
      }

      wsGroup.add(mergeStaticByMaterial(wsStatic, this.fogCtrl.uniforms, { tintHex: 0x52463a, tintStrength: 0.34, castShadow: false, receiveShadow: true, frustumCulled: true }));

      const fireX = ws.x - 0.3;
      const fireZ = ws.z + 0.3;
      const fireY = this.state.map.getHeight(fireX, fireZ);
      const hearth = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.16, 5, 10).rotateX(Math.PI / 2), bridgeStoneMat);
      hearth.position.set(fireX, fireY + 0.10, fireZ);
      wsGroup.add(hearth);

      const emberOuter = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), new THREE.MeshBasicMaterial({ color: 0xc84b18 }));
      emberOuter.position.set(fireX, fireY + 0.34, fireZ);
      emberOuter.scale.set(1.0, 0.72, 1.0);
      wsGroup.add(emberOuter);

      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
      flame.position.set(fireX, fireY + 0.42, fireZ);
      wsGroup.add(flame);
      this.torchFlames.push(flame);
      this.waystationFlames.push({ mesh: flame, x: ws.x, z: ws.z });

      const fPos = new THREE.Vector3(fireX, fireY + 1.5, fireZ);
      this.firePositions.push(fPos);
      this.lightAnchors.push({ pos: fPos, color: 0xff9838, intensity: 4.8, distance: 22, requireExplored: true });

      wsGroup.visible = false;
      this.scene.add(wsGroup);
      this.cullableLandmarks.push({ obj: wsGroup, x: ws.x, z: ws.z, maxDistSq: 95 * 95, requireExplored: true });
    }

    const bossY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    const bossColsStatic = new THREE.Group();
    const swRoadAng = Math.atan2(148 - BOSS_CRATER_POS.z, 395 - BOSS_CRATER_POS.x);
    for (let ci = 0; ci < 12; ci++) {
      const ang = (ci / 12) * Math.PI * 2 + 0.18;
      let dAng = Math.abs(ang - swRoadAng);
      if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
      if (dAng < 0.48) continue; // Keep SW entrance road clear!
      const rad = 25.5 + (ci % 3) * 3.8;
      const rx = BOSS_CRATER_POS.x + Math.cos(ang) * rad;
      const rz = BOSS_CRATER_POS.z + Math.sin(ang) * rad;
      const scY = 2.4 + (ci % 4) * 0.55;
      const rock = placeStaticIn(
        bossColsStatic,
        cliffCraggyCGltf.scene,
        rx,
        this.state.map.getHeight(rx, rz) - 1.05,
        rz,
        ang * 1.4,
        1.0
      );
      rock.scale.set(1.85, scY, 1.85);
    }
    const bossColsGroup = new THREE.Group();
    bossColsGroup.add(
      mergeStaticByMaterial(bossColsStatic, this.fogCtrl.uniforms, {
        tintHex: 0x252124,
        tintStrength: 0.80,
        castShadow: false,
        receiveShadow: true,
      })
    );

    const scorchTex = createCraterBasaltDecalTexture();
    this.ownedTextures.push(scorchTex);
    const scorchDisc = new THREE.Mesh(
      new THREE.CircleGeometry(13.2, 28),
      applyFogOfWar(
        new THREE.MeshBasicMaterial({
          map: scorchTex,
          transparent: true,
          opacity: 0.76,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
        this.fogCtrl.uniforms
      )
    );
    scorchDisc.rotation.x = -Math.PI / 2;
    scorchDisc.position.set(BOSS_CRATER_POS.x, bossY + 0.06, BOSS_CRATER_POS.z);
    bossColsGroup.add(scorchDisc);

    const cEmberArr = new Float32Array(40 * 3);
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2 + (k % 3) * 0.4;
      const r = 2.0 + (k % 7) * 2.1;
      this.craterEmberOffsets[k * 3] = Math.cos(a) * r;
      this.craterEmberOffsets[k * 3 + 1] = 0.25 + (k % 7) * 0.48;
      this.craterEmberOffsets[k * 3 + 2] = Math.sin(a) * r;
      cEmberArr[k * 3] = BOSS_CRATER_POS.x + this.craterEmberOffsets[k * 3];
      cEmberArr[k * 3 + 1] = bossY + this.craterEmberOffsets[k * 3 + 1];
      cEmberArr[k * 3 + 2] = BOSS_CRATER_POS.z + this.craterEmberOffsets[k * 3 + 2];
    }
    const cEmberGeo = new THREE.BufferGeometry();
    cEmberGeo.setAttribute('position', new THREE.BufferAttribute(cEmberArr, 3));
    const cEmberPoints = new THREE.Points(
      cEmberGeo,
      new THREE.PointsMaterial({
        map: this.mistTex,
        color: 0xd97438,
        size: 0.48,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    cEmberPoints.frustumCulled = false;
    bossColsGroup.add(cEmberPoints);
    this.craterEmberPoints = cEmberPoints;
    this.craterGroupRef = bossColsGroup;

    this.scene.add(bossColsGroup);
    this.cullableLandmarks.push({ obj: bossColsGroup, x: BOSS_CRATER_POS.x, z: BOSS_CRATER_POS.z, maxDistSq: 135 * 135 });
    this.lightAnchors.push({ pos: new THREE.Vector3(BOSS_CRATER_POS.x, bossY + 2.4, BOSS_CRATER_POS.z), color: 0xc2542a, intensity: 4.4, distance: 26, requireExplored: true });

    const oliveTentScene = siegeTent55Gltf.scene.clone();
    oliveTentScene.traverse((obj) => {
      const msh = obj as THREE.Mesh;
      if (!msh.isMesh || !msh.material) return;
      const mats = Array.isArray(msh.material) ? msh.material : [msh.material];
      const next = mats.map((orig) => {
        if (orig instanceof THREE.MeshStandardMaterial) {
          const m = orig.clone();
          m.color.multiplyScalar(0.75).lerp(new THREE.Color(0x665e4c), 0.55);
          m.roughness = 0.94;
          m.metalness = 0.04;
          m.envMapIntensity = 0.25;
          return m;
        }
        return orig;
      });
      msh.material = Array.isArray(msh.material) ? next : next[0];
    });

    for (const poi of this.state.map.pois) {
      const poiGroup = new THREE.Group();
      const poiStatic = new THREE.Group();
      const py = this.state.map.getHeight(poi.x, poi.z);

      if (poi.kind === 'watchtower') {
        // B03 Ruined Watchtower (Z1, paired with Pip's Camp at 501.5, 874.0): elevated stone plinth + watchtower + projecting lookout beams + road spur
        addBridgeBox(poiStatic, bStoneMat, 5.2, 0.95, 5.2, poi.x, py + 0.12, poi.z, 0, 0.35, 0, 0.28);
        addBridgeBox(poiStatic, bTrimMat, 5.45, 0.18, 5.45, poi.x, py + 0.62, poi.z, 0, 0.35, 0, 0.30);
        placeStaticIn(poiStatic, ruinedWatchtowerGltf.scene, poi.x, py + 0.32, poi.z, 0.35, 1.24);
        // Projecting weathered timber lookout platform beams & partial roof framing on tower top
        addBridgeBox(poiStatic, palWallMat, 3.2, 0.18, 1.6, poi.x - 0.5, py + 5.85, poi.z + 0.6, 0, 0.35, 0.06, 0.35);
        addBridgeBox(poiStatic, slateRoofMat, 3.4, 0.14, 1.9, poi.x - 0.6, py + 7.15, poi.z + 0.5, 0.28, 0.35, 0.04, 0.35);
        // Collapsed masonry slabs & approach spur linking Watchtower -> Pip's camp & main road
        for (const [rxo, rzo, sx, sy, sz, ry] of [[2.8, 2.2, 1.25, 0.52, 0.95, 0.6], [-2.9, 1.4, 1.15, 0.48, 0.88, -0.9], [1.9, -3.1, 1.05, 0.44, 0.85, 1.2]] as const) {
          addBridgeBox(poiStatic, bTrimMat, sx, sy, sz, poi.x + rxo, this.state.map.getHeight(poi.x + rxo, poi.z + rzo) + 0.12, poi.z + rzo, 0.12, ry, -0.08, 0.28);
        }
        addBridgeBox(poiStatic, bridgeMouthDirtMat, 2.6, 0.12, 6.4, poi.x - 1.6, py + 0.02, poi.z - 4.0, 0, 0.42, 0, 0.35);
        placeStaticIn(poiStatic, propFirewoodGltf.scene, poi.x - 2.6, this.state.map.getHeight(poi.x - 2.6, poi.z + 3.4), poi.z + 3.4, 0.2, 1.1);
        placeStaticIn(poiStatic, propLanternGltf.scene, poi.x + 2.6, this.state.map.getHeight(poi.x + 2.6, poi.z + 2.2), poi.z + 2.2, 0, 1.15);
        placeStaticIn(poiStatic, propBannerGltf.scene, poi.x + 3.2, this.state.map.getHeight(poi.x + 3.2, poi.z - 2.0), poi.z - 2.0, -0.4, 1.22);
      } else if (poi.kind === 'convoy') {
        // B06 Overgrown Convoy (Z1): Linear ambush along track — overturned lead wagon, trailing tilted cart, detached wheels, spilled cargo & foliage reclamation
        placeStaticIn(poiStatic, overgrownWagonGltf.scene, poi.x, py - 0.14, poi.z, 0.65, 1.05, 0.09, 0.20);
        const c2x = poi.x + 4.4;
        const c2z = poi.z - 3.6;
        placeStaticIn(poiStatic, villageCartGltf.scene, c2x, this.state.map.getHeight(c2x, c2z) - 0.08, c2z, 0.72, 0.96, -0.14, 0.22);
        // 3 detached spoked wheels & splintered axle beams along track
        for (const [wxo, wzo, tiltX, yawW] of [[-1.9, 2.1, 1.32, 0.5], [2.4, -0.9, 1.22, -0.8], [5.8, -2.4, 1.38, 1.1]] as const) {
          const whX = poi.x + wxo;
          const whZ = poi.z + wzo;
          const whY = this.state.map.getHeight(whX, whZ) + 0.08;
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 14), palWallMat);
          rim.position.set(whX, whY, whZ);
          rim.rotation.set(tiltX, yawW, 0.2);
          poiStatic.add(rim);
          for (let sp = 0; sp < 2; sp++) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.68, 0.05), palWallMat);
            spoke.position.set(whX, whY, whZ);
            spoke.rotation.set(tiltX, yawW, (sp * Math.PI) / 2);
            poiStatic.add(spoke);
          }
        }
        addBridgeBox(poiStatic, palWallMat, 0.16, 0.16, 2.4, poi.x + 1.8, py + 0.12, poi.z - 1.5, 0.06, 0.95, 0.04, 0.35);
        // Clustered spilled cargo: crates, tipped barrels, burlap sacks & torn tarp
        placeStaticIn(poiStatic, fpCrateWoodGltf.scene, poi.x + 2.5, this.state.map.getHeight(poi.x + 2.5, poi.z + 1.7), poi.z + 1.7, 0.4, 1.1, 0.14);
        placeStaticIn(poiStatic, fpCrateWoodGltf.scene, poi.x + 1.6, this.state.map.getHeight(poi.x + 1.6, poi.z + 2.4), poi.z + 2.4, -0.5, 0.92, -0.1, 0.18);
        placeStaticIn(poiStatic, fpBarrelGltf.scene, poi.x - 2.3, this.state.map.getHeight(poi.x - 2.3, poi.z + 1.4), poi.z + 1.4, 0.2, 1.1, 1.25);
        placeStaticIn(poiStatic, fpBagGltf.scene, poi.x + 3.4, this.state.map.getHeight(poi.x + 3.4, poi.z + 0.6), poi.z + 0.6, 0.9, 1.2);
        placeStaticIn(poiStatic, propFirewoodGltf.scene, poi.x - 1.4, this.state.map.getHeight(poi.x - 1.4, poi.z - 2.4), poi.z - 2.4, 1.1, 1.0);
        // Reclaiming woodland shrubs & mossy rocks framing ambush wreck
        for (const [bxo, bzo, sc] of [[-3.8, 0.8, 1.1], [0.8, 3.6, 1.0], [5.4, -5.2, 1.15]] as const) {
          const rx = poi.x + bxo;
          const rz = poi.z + bzo;
          placeStaticIn(poiStatic, foliageBushGltf.scene, rx, this.state.map.getHeight(rx, rz) - 0.05, rz, bxo, sc);
          placeStaticIn(poiStatic, gate56b.rock_moss_01.scene, rx + 0.9, this.state.map.getHeight(rx + 0.9, rz - 0.5) - 0.18, rz - 0.5, bzo, 0.85);
        }

        const dClip = resolveMixamoClip(mixamoClips, 'death');
        for (const [gxOff, gzOff, rot] of [[-2.9, -2.0, 0.8], [3.3, -0.7, -1.3]] as const) {
          const deadGuard = SkeletonUtils.clone(guardGltf.scene);
          prepareMatteMaterials(deadGuard, this.fogCtrl.uniforms, { tintHex: 0x625a54, tintStrength: 0.32, castShadow: false, receiveShadow: false });
          const gx = poi.x + gxOff;
          const gz = poi.z + gzOff;
          deadGuard.position.set(gx, this.state.map.getHeight(gx, gz), gz);
          deadGuard.rotation.y = rot;
          poiGroup.add(deadGuard);
          if (dClip) {
            const dm = new THREE.AnimationMixer(deadGuard);
            const act = dm.clipAction(dClip);
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
            act.play();
            dm.update(Math.max(0.1, dClip.duration * 0.92));
            this.frozenCorpseMixers.push(dm);
          }
        }
      } else if (poi.kind === 'outpost') {
        // CREATOR LOCK B (Gate 5.7A): EXACTLY ONE commanding mossy tower ruin beside the swamp water (miniature 4-turret castle purged!)
        const towerY = SWAMP_WATER_LEVEL - 0.56;
        placeStaticIn(poiStatic, gate56b.ruin_outpost_tower.scene, SWAMP_BASIN_CENTER.x + 6.4, towerY, SWAMP_BASIN_CENTER.z - 6.8, 0.38, 1.22);

        // Grounded fallen masonry rubble, embedded mossy boulders, exposed dark roots & half-submerged dead trunk
        for (const [rx, ry, rz, sx, sy, sz, rotY, isMoss] of [
          [SWAMP_BASIN_CENTER.x + 3.2, SWAMP_WATER_LEVEL - 0.08, SWAMP_BASIN_CENTER.z - 3.6, 1.5, 0.68, 1.2, 0.5, false],
          [SWAMP_BASIN_CENTER.x + 10.6, SWAMP_WATER_LEVEL - 0.02, SWAMP_BASIN_CENTER.z - 4.8, 1.3, 0.60, 1.0, -0.8, true],
          [SWAMP_BASIN_CENTER.x + 1.8, SWAMP_WATER_LEVEL - 0.08, SWAMP_BASIN_CENTER.z - 1.4, 1.2, 0.52, 0.92, 1.15, true],
          [SWAMP_BASIN_CENTER.x + 7.4, SWAMP_WATER_LEVEL - 0.04, SWAMP_BASIN_CENTER.z - 5.2, 2.3, 0.46, 1.85, 0.42, true],
          [SWAMP_BASIN_CENTER.x + 4.4, SWAMP_WATER_LEVEL - 0.06, SWAMP_BASIN_CENTER.z - 9.8, 1.35, 0.58, 1.05, -0.35, true],
        ] as const) {
          addBridgeBox(poiStatic, isMoss ? bridgeMossStoneMat : bStoneMat, sx, sy, sz, rx, ry, rz, 0.08, rotY, -0.06, 0.28);
        }

        // Half-submerged fallen dead_tree_trunk + dark wet exposed roots anchoring ruin shoreline
        const subTrunk = gate57.dead_tree_trunk.scene.clone();
        subTrunk.position.set(SWAMP_BASIN_CENTER.x + 1.2, SWAMP_WATER_LEVEL - 0.16, SWAMP_BASIN_CENTER.z - 6.4);
        subTrunk.rotation.set(0.08, -0.95, 0.10);
        subTrunk.scale.setScalar(0.84);
        poiStatic.add(subTrunk);
        for (const [rx, rz, yaw, sc] of [
          [SWAMP_BASIN_CENTER.x + 8.6, SWAMP_BASIN_CENTER.z - 3.0, 0.8, 1.08],
          [SWAMP_BASIN_CENTER.x + 3.4, SWAMP_BASIN_CENTER.z - 8.2, -1.6, 1.02],
        ] as const) {
          const rClone = bioDebrisRootGltf.scene.clone();
          applyPalisadeTimberMat(rClone, darkWetRootMat);
          rClone.position.set(rx, SWAMP_WATER_LEVEL - 0.08, rz);
          rClone.rotation.set(0.10, yaw, -0.08);
          rClone.scale.setScalar(sc);
          poiStatic.add(rClone);
        }

        // Alchemical ruin storytelling cues: carved stone basin + tilted flasks near rubble steps
        const basinX = SWAMP_BASIN_CENTER.x + 4.6;
        const basinZ = SWAMP_BASIN_CENTER.z - 2.0;
        const basinY = Math.max(SWAMP_WATER_LEVEL + 0.04, this.state.map.getHeight(basinX, basinZ));
        addBridgeBox(poiStatic, bStoneMat, 0.85, 0.46, 0.85, basinX, basinY + 0.18, basinZ, 0, 0.4, 0, 0.28);
        placeStaticIn(poiStatic, gate56b.fp_potion_1.scene, basinX + 0.65, basinY + 0.02, basinZ + 0.45, 0.4, 1.05, 1.28);
        placeStaticIn(poiStatic, gate56b.fp_potion_1.scene, basinX - 0.62, basinY + 0.02, basinZ - 0.35, -0.8, 1.08, 1.18);
        placeStaticIn(poiStatic, gate56b.fp_small_bottles.scene, basinX + 0.12, basinY + 0.41, basinZ - 0.05, 0.3, 1.0);

        // Outpost exterior ecology outside Tamsin palisade yard (zero black-star fern rosettes!)
        const outEco = new EcologicalInstanceCollector();
        const outFerns: THREE.Matrix4[] = [];
        const outDummy = new THREE.Object3D();
        for (const [dx, dz, sc] of [[-19.5, -13.5, 1.0], [-21.0, 6.5, 0.95], [33.0, -14.5, 1.02]] as const) {
          const px = SWAMP_BASIN_CENTER.x + dx;
          const pz = SWAMP_BASIN_CENTER.z + dz;
          outEco.add('dead_tree_01', px, this.state.map.getHeight(px, pz) - 0.22, pz, dx * 0.4, sc);
        }
        for (const [dx, dz, sp, sc] of [
          [-21.0, -3.5, 'bush_common', 0.95],
          [-22.5, 8.5, 'bush_common', 1.02],
          [-10.0, 21.5, 'grass_wispy', 1.18],
          [7.5, 20.5, 'grass_wispy', 1.12],
          [11.8, -10.5, 'bush_common', 0.92],
        ] as const) {
          const px = SWAMP_BASIN_CENTER.x + dx;
          const pz = SWAMP_BASIN_CENTER.z + dz;
          outEco.add(sp, px, Math.max(SWAMP_WATER_LEVEL + 0.02, this.state.map.getHeight(px, pz)) - 0.06, pz, dx, sc);
        }
        for (const [fxo, fzo, fsc] of [[-21.4, -2.2, 1.05], [-21.8, 9.6, 1.12], [11.2, -9.2, 1.02], [17.4, 8.2, 1.04]] as const) {
          const px = SWAMP_BASIN_CENTER.x + fxo;
          const pz = SWAMP_BASIN_CENTER.z + fzo;
          outDummy.position.set(px, Math.max(SWAMP_WATER_LEVEL + 0.04, this.state.map.getHeight(px, pz)) - 0.04, pz);
          outDummy.rotation.set(0, fxo, 0);
          outDummy.scale.setScalar(fsc);
          outDummy.updateMatrix();
          outFerns.push(outDummy.matrix.clone());
        }
        commitEcoRegion(outEco, SWAMP_BASIN_CENTER.x, SWAMP_BASIN_CENTER.z, 125 * 125, false);
        addHeroFernsInto(outFerns, SWAMP_BASIN_CENTER.x, SWAMP_BASIN_CENTER.z, 125 * 125, false);

        // Restrained cool-moonlight architectural rim anchors illuminating single tower ruin & palisade silhouettes clearly at 22:30 Night
        this.lightAnchors.push({
          pos: new THREE.Vector3(SWAMP_BASIN_CENTER.x + 4.2, SWAMP_WATER_LEVEL + 7.2, SWAMP_BASIN_CENTER.z - 4.0),
          color: 0x89add8,
          intensity: 3.4,
          distance: 32,
          nightOnly: true,
          requireExplored: true,
        });
        this.lightAnchors.push({
          pos: new THREE.Vector3(SWAMP_BASIN_CENTER.x + 14.5, SWAMP_WATER_LEVEL + 6.2, SWAMP_BASIN_CENTER.z - 1.5),
          color: 0x89add8,
          intensity: 2.6,
          distance: 28,
          nightOnly: true,
          requireExplored: true,
        });
      } else {
        // B08 Siege Battery (registered at Z3 260, 200): Dominant Ballista + Twin Siege Cannons on Timber Deck, North Earthwork Parapet, Ammo Piles & Stakes (Zero Z3 Terrain Changes)
        addBridgeBox(poiStatic, palWallMat, 8.8, 0.26, 5.4, poi.x, py + 0.06, poi.z, 0, 0, 0, 0.35);
        // North timber-and-earthwork parapet facing Boss Crater (-Z)
        for (const segX of [-3.6, 0, 3.6]) {
          addBridgeBox(poiStatic, bTrimMat, 2.4, 1.05, 1.35, poi.x + segX, this.state.map.getHeight(poi.x + segX, poi.z - 3.6) + 0.42, poi.z - 3.6, 0, 0, 0, 0.28);
          addBridgeBox(poiStatic, palWallMat, 2.55, 0.24, 0.42, poi.x + segX, this.state.map.getHeight(poi.x + segX, poi.z - 3.0) + 0.56, poi.z - 3.0, 0, 0, 0, 0.35);
        }
        // Central hero Ballista + flanking twin Siege Cannons aimed North (-Z)
        const ballista = gate56b.md_ballista.scene.clone();
        applyPalisadeTimberMat(ballista);
        ballista.position.set(poi.x, py + 0.18, poi.z - 0.3);
        ballista.rotation.set(0, Math.PI, 0);
        ballista.scale.setScalar(1.32);
        poiStatic.add(ballista);
        placeStaticIn(poiStatic, siegeCannonGltf.scene, poi.x - 2.9, py + 0.16, poi.z + 0.2, Math.PI + 0.08, 0.94);
        placeStaticIn(poiStatic, siegeCannonGltf.scene, poi.x + 2.9, py + 0.16, poi.z + 0.2, Math.PI - 0.08, 0.94);
        // 3 Stacked stone boulder ammo piles (weathered dark granite matching parapet) + powder barrels/crates
        for (const [axo, azo, sc] of [[-4.8, -1.6, 1.05], [4.9, -1.3, 1.0], [1.4, 2.2, 0.88]] as const) {
          const ax = poi.x + axo;
          const az = poi.z + azo;
          const ammoObj = gate56b.md_ammo_pile.scene.clone();
          applyPalisadeTimberMat(ammoObj, bTrimMat);
          ammoObj.position.set(ax, this.state.map.getHeight(ax, az) - 0.04, az);
          ammoObj.rotation.set(0, axo, 0);
          ammoObj.scale.setScalar(sc);
          poiStatic.add(ammoObj);
        }
        placeStaticIn(poiStatic, fpBarrelGltf.scene, poi.x - 3.8, this.state.map.getHeight(poi.x - 3.8, poi.z + 2.1), poi.z + 2.1, 0.2, 1.15);
        placeStaticIn(poiStatic, fpCrateWoodGltf.scene, poi.x + 3.8, this.state.map.getHeight(poi.x + 3.8, poi.z + 2.0), poi.z + 2.0, -0.35, 1.05);
        // Forward angled defensive stakes & dark timber cheval-de-frise along North parapet apron
        for (const [sxo, szo, yaw] of [[-3.4, -5.0, Math.PI + 0.15], [0, -5.2, Math.PI], [3.4, -5.0, Math.PI - 0.15]] as const) {
          const st = mdStakesRowGltf.scene.clone();
          applyPalisadeTimberMat(st);
          st.position.set(poi.x + sxo, this.state.map.getHeight(poi.x + sxo, poi.z + szo) - 0.12, poi.z + szo);
          st.rotation.set(0, yaw, 0);
          st.scale.setScalar(1.08);
          poiStatic.add(st);
        }
        const chevObj = palisadeChevalGltf.scene.clone();
        applyPalisadeTimberMat(chevObj, palWallMat);
        chevObj.position.set(poi.x + 5.2, this.state.map.getHeight(poi.x + 5.2, poi.z - 4.0), poi.z - 4.0);
        chevObj.rotation.set(0, Math.PI - 0.35, 0);
        chevObj.scale.setScalar(1.05);
        poiStatic.add(chevObj);
        // Rear crew shelter & weapon rack (dark canvas & dark timber)
        placeStaticIn(poiStatic, gate56b.md_tent_dark.scene, poi.x - 5.2, this.state.map.getHeight(poi.x - 5.2, poi.z + 3.8) - 0.04, poi.z + 3.8, 0.45, 0.92);
        placeStaticIn(poiStatic, fpWeaponStandGltf.scene, poi.x + 4.9, this.state.map.getHeight(poi.x + 4.9, poi.z + 3.2), poi.z + 3.2, -0.6, 1.12);
      }

      const poiTint =
        poi.kind === 'watchtower' || poi.kind === 'convoy' || poi.kind === 'battery'
          ? { tintHex: 0x564c42, tintStrength: 0.32 }
          : {};
      poiGroup.add(mergeStaticByMaterial(poiStatic, this.fogCtrl.uniforms, { ...poiTint, castShadow: false, receiveShadow: true, frustumCulled: true }));

      // Subtle diegetic warm brass compass ring + soft warm lantern glow
      const beacon = new THREE.Group();
      const brassRing = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.16, 20),
        applyFogOfWar(
          new THREE.MeshBasicMaterial({ color: 0xc89a4a, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
          this.fogCtrl.uniforms
        )
      );
      brassRing.rotation.x = -Math.PI / 2;
      brassRing.position.set(poi.x, py + 0.14, poi.z);
      const lanternOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 8, 6),
        applyFogOfWar(new THREE.MeshBasicMaterial({ color: 0xe6ad56, transparent: true, opacity: 0.78 }), this.fogCtrl.uniforms)
      );
      lanternOrb.position.set(poi.x, py + 1.15, poi.z);
      beacon.add(brassRing, lanternOrb);
      beacon.visible = !poi.looted;
      poiGroup.add(beacon);
      this.scene.add(poiGroup);
      this.poiMarkers.push({ poi, beacon });
      this.cullableLandmarks.push({ obj: poiGroup, x: poi.x, z: poi.z, maxDistSq: 88 * 88 });
    }

    // B07 Lost Expedition (anchored at registered salvage cache sal_z2_b 'Mire Outrider Pack' 298, 424): Cold Extinguished Ash Pit, Collapsed Torn Tents, Cartography Table & Clue Trail
    {
      const lostExpPos = { x: 298, z: 424 };
      const lostStatic = new THREE.Group();
      const leY = this.state.map.getHeight(lostExpPos.x, lostExpPos.z);

      // Two collapsed / wind-torn crooked dark canvas tents sinking into mire peat
      placeStaticIn(lostStatic, gate56b.md_tent_dark.scene, lostExpPos.x - 3.6, this.state.map.getHeight(lostExpPos.x - 3.6, lostExpPos.z - 2.2) - 0.34, lostExpPos.z - 2.2, 0.75, 0.88, 0.20, -0.24);
      placeStaticIn(lostStatic, gate56b.md_tent_dark.scene, lostExpPos.x + 3.4, this.state.map.getHeight(lostExpPos.x + 3.4, lostExpPos.z - 2.8) - 0.38, lostExpPos.z - 2.8, -1.85, 0.76, -0.22, 0.20);

      // Cold Extinguished Ash Firepit at camp center (dark stone ring + blackened unlit crossed logs + charcoal ash mound — ZERO fire/glow!)
      const pitX = lostExpPos.x - 0.2;
      const pitZ = lostExpPos.z + 0.6;
      const pitY = this.state.map.getHeight(pitX, pitZ);
      const ashDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 0.14, 10), charredAshMat);
      ashDisc.position.set(pitX, pitY + 0.04, pitZ);
      lostStatic.add(ashDisc);
      for (let si = 0; si < 7; si++) {
        const ang = (si / 7) * Math.PI * 2;
        addBridgeBox(lostStatic, bStoneMat, 0.34, 0.22, 0.28, pitX + Math.cos(ang) * 0.82, pitY + 0.08, pitZ + Math.sin(ang) * 0.82, 0, ang, 0.1, 0.3);
      }
      for (const yaw of [0.45, -0.65, 1.35]) {
        addBridgeBox(lostStatic, charredAshMat, 0.11, 0.11, 0.92, pitX, pitY + 0.12, pitZ, 0.08, yaw, 0, 0.35);
      }

      // Abandoned Cartography / Survey Workbench + Scrolls/Books + Bottles + Toppled Stool
      const tblX = lostExpPos.x - 2.4;
      const tblZ = lostExpPos.z + 2.4;
      const tblY = this.state.map.getHeight(tblX, tblZ);
      placeStaticIn(lostStatic, gate56b.fp_table_large.scene, tblX, tblY - 0.02, tblZ, -0.45, 1.1);
      placeStaticIn(lostStatic, gate56b.fp_book_stack.scene, tblX - 0.2, tblY + 0.84, tblZ + 0.1, 0.4, 1.0);
      placeStaticIn(lostStatic, gate56b.fp_small_bottles.scene, tblX + 0.35, tblY + 0.84, tblZ - 0.2, -0.5, 1.0);
      placeStaticIn(lostStatic, gate56b.fp_potion_1.scene, tblX + 0.15, tblY + 0.84, tblZ + 0.35, 0.2, 1.0, 1.15);
      placeStaticIn(lostStatic, gate56b.fp_stool.scene, tblX + 1.15, this.state.map.getHeight(tblX + 1.15, tblZ + 0.7), tblZ + 0.7, 0.7, 1.05, 1.35, 0.25);

      // Scattered abandoned bedroll, tipped chest/crates & sideways cold lantern
      placeStaticIn(lostStatic, gate56b.md_bedroll.scene, lostExpPos.x + 2.2, this.state.map.getHeight(lostExpPos.x + 2.2, lostExpPos.z - 0.6), lostExpPos.z - 0.6, 0.9, 0.9, 0.08);
      placeStaticIn(lostStatic, gate56b.fp_chest_wood.scene, lostExpPos.x + 1.8, this.state.map.getHeight(lostExpPos.x + 1.8, lostExpPos.z + 2.6), lostExpPos.z + 2.6, -1.2, 1.05, 0.12);
      placeStaticIn(lostStatic, fpCrateWoodGltf.scene, lostExpPos.x - 4.4, this.state.map.getHeight(lostExpPos.x - 4.4, lostExpPos.z + 0.8), lostExpPos.z + 0.8, 0.6, 0.95, -0.22);
      placeStaticIn(lostStatic, propLanternGltf.scene, pitX + 1.2, pitY + 0.08, pitZ + 0.8, 0.5, 1.15, 1.42);
      // Clue trail of dropped pack & barrel receding NW into the mire
      placeStaticIn(lostStatic, fpBagGltf.scene, lostExpPos.x - 4.2, this.state.map.getHeight(lostExpPos.x - 4.2, lostExpPos.z - 5.2), lostExpPos.z - 5.2, 1.1, 1.15, 0.2);
      placeStaticIn(lostStatic, fpBarrelGltf.scene, lostExpPos.x - 6.8, this.state.map.getHeight(lostExpPos.x - 6.8, lostExpPos.z - 7.8), lostExpPos.z - 7.8, -0.5, 1.05, 1.28);
      // Mire framing boulders & dark roots
      for (const [rxo, rzo, sc] of [[-6.2, 3.2, 1.05], [5.8, -1.2, 1.15]] as const) {
        const rx = lostExpPos.x + rxo;
        const rz = lostExpPos.z + rzo;
        placeStaticIn(lostStatic, gate56b.rock_moss_05.scene, rx, this.state.map.getHeight(rx, rz) - 0.18, rz, rxo, sc);
      }
      void leY;

      const lostGroup = mergeStaticByMaterial(lostStatic, this.fogCtrl.uniforms, { tintHex: 0x4b473e, tintStrength: 0.24, castShadow: false, receiveShadow: true, frustumCulled: true });
      this.scene.add(lostGroup);
      this.cullableLandmarks.push({ obj: lostGroup, x: lostExpPos.x, z: lostExpPos.z, maxDistSq: 95 * 95, requireExplored: true });
    }

    for (const cache of this.state.map.salvageCaches) {
      if (cache.looted) continue;
      const cy = this.state.map.getHeight(cache.x, cache.z);
      const ch = crateGltf.scene.clone();
      prepareMatteMaterials(ch, this.fogCtrl.uniforms, { tintHex: 0x5c4732, tintStrength: 0.48, envMapIntensity: 0.32, castShadow: false, receiveShadow: false });
      ch.position.set(cache.x, cy, cache.z);
      ch.scale.setScalar(0.82);
      this.scene.add(ch);
      this.salvageMeshes.set(cache.id, ch);
      this.cullableLandmarks.push({
        obj: ch,
        x: cache.x,
        z: cache.z,
        maxDistSq: 105 * 105,
        extraCheck: () => !cache.looted,
      });
    }

    // 6. Mixamo Caravan + Donkey + Cart + Guards + Villagers + 27 Patrols + 3 Night Stalkers + 8 Wildlife
    const spawnMixamoUnit = (
      baseScene: THREE.Object3D,
      x: number,
      z: number,
      idlePreferred: readonly string[],
      scale = 1.0,
      cullable = true,
      visRadius = 60,
      animRadius = 46,
      shadowScale = 1.0,
      requireExplored = false,
      attachEyeGlow = false,
      targetHeightM?: number
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(root, this.fogCtrl.uniforms, { envMapIntensity: 1.85, castShadow: false, receiveShadow: false });
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
          obj.frustumCulled = false;
        }
      });
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkableHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const eyeMeshes: THREE.Mesh[] = [];
      if (attachEyeGlow) {
        const eyeParts = [
          new THREE.SphereGeometry(0.036, 5, 5).translate(-0.045, 0.08, 0.11),
          new THREE.SphereGeometry(0.036, 5, 5).translate(0.045, 0.08, 0.11),
        ];
        const eyePair = new THREE.Mesh(
          mergeGeometries(eyeParts, false) ?? eyeParts[0],
          new THREE.MeshBasicMaterial({ color: 0xb86bff })
        );
        eyeMeshes.push(eyePair);
        attachPropToBone(root, 'mixamorigHead', eyePair);
      }

      const shadowIdx = this.allocContactShadow(x, y, z, shadowScale, !requireExplored);
      const bound = bindMixamoClips(root, mixamoClips);
      if (cullable) {
        root.visible = !requireExplored;
        this.cullableUnits.push({ root, shadowIdx, shadowScale, mixer: bound.mixer, visRadius, animRadius, requireExplored, eyeMeshes });
      } else {
        this.activeCaravanMixers.push(bound.mixer);
      }

      let idleClip = null;
      for (const name of idlePreferred) {
        idleClip = resolveMixamoClip(mixamoClips, name);
        if (idleClip) break;
      }
      if (!idleClip) idleClip = resolveMixamoClip(mixamoClips, 'idle');

      const walkClip = resolveMixamoClip(mixamoClips, 'walk');
      const runClip = resolveMixamoClip(mixamoClips, 'run');
      const roarClip = resolveMixamoClip(mixamoClips, 'mob_roaring');

      const idleAction = idleClip ? bound.mixer.clipAction(idleClip) : null;
      const walkAction = walkClip ? bound.mixer.clipAction(walkClip) : null;
      const runAction = runClip ? bound.mixer.clipAction(runClip) : null;
      const roarAction = roarClip ? bound.mixer.clipAction(roarClip) : null;
      idleAction?.setLoop(THREE.LoopRepeat, Infinity);
      walkAction?.setLoop(THREE.LoopRepeat, Infinity);
      runAction?.setLoop(THREE.LoopRepeat, Infinity);
      if (roarAction) {
        roarAction.setLoop(THREE.LoopOnce, 1);
      }
      if (idleAction) {
        idleAction.enabled = true;
        idleAction.setEffectiveTimeScale(1);
        idleAction.setEffectiveWeight(1);
        idleAction.time = 0.2;
        idleAction.play();
      }
      bound.mixer.update(0.05);

      let footOffsetY = 0;
      if (targetHeightM && targetHeightM > 0) {
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const curH = box.max.y - box.min.y;
        if (Number.isFinite(curH) && curH > 0.25 && curH < 20) {
          root.scale.setScalar(root.scale.y * (targetHeightM / curH));
        } else {
          root.scale.setScalar(1.22);
        }
        root.updateMatrixWorld(true);
        const snapBox = new THREE.Box3().setFromObject(root);
        if (Number.isFinite(snapBox.min.y) && Math.abs(snapBox.min.y - y) < 2.2) {
          footOffsetY = y - snapBox.min.y;
          root.position.y = y + footOffsetY;
        }
      }

      return {
        root,
        shadowIdx,
        shadowScale,
        mixer: bound.mixer,
        idleAction,
        walkAction,
        runAction,
        roarAction,
        activeMode: 'idle',
        footOffsetY,
        roarCooldownS: visRadius >= 75 ? 4 + Math.random() * 5 : undefined,
        eyeMeshes,
      };
    };

    const spawnQuaterniusUnit = (
      baseScene: THREE.Object3D,
      clips: readonly THREE.AnimationClip[],
      x: number,
      z: number,
      scale: number,
      tintHex?: number,
      skipSkinTint = false,
      shadowScale = 0.95,
      visRadius = 34,
      animRadius = 28,
      requireExplored = false
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(root, this.fogCtrl.uniforms, {
        tintHex,
        tintStrength: tintHex !== undefined ? 0.48 : 0,
        envMapIntensity: 1.85,
        castShadow: false,
        receiveShadow: false,
        skipMaterialNames: skipSkinTint ? ['Skin', 'Regular'] : [],
      });
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkableHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const shadowIdx = this.allocContactShadow(x, y, z, shadowScale, !requireExplored);
      const mixer = new THREE.AnimationMixer(root);
      root.visible = !requireExplored;
      this.cullableUnits.push({ root, shadowIdx, shadowScale, mixer, visRadius, animRadius, requireExplored });

      const idleClip = clips.find((c) => /idle/i.test(c.name)) ?? clips[0] ?? null;
      const walkClip = clips.find((c) => /walk/i.test(c.name)) ?? clips[0] ?? null;
      const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
      const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
      idleAction?.play();
      mixer.update(0.05);

      return { root, shadowIdx, shadowScale, mixer, idleAction, walkAction, activeMode: 'idle' };
    };

    this.breadcrumbs = [];
    this.totalArcLen = 28;
    for (let d = 0; d <= 28; d += 0.25) {
      this.breadcrumbs.push({ x: START_POS.x, z: START_POS.z + (28 - d), arcLen: d });
    }

    this.heroUnit = spawnMixamoUnit(torinGltf.scene, START_POS.x, START_POS.z, getCrewIdleClipOrder('vanguard'), 1.0, false, 99, 99, 1.0);

    this.spawnFollowerUnitFn = (specId: SpecialistId, fx: number, fz: number): AnimatedUnit | null => {
      if (specId === 'hunter') {
        return spawnMixamoUnit(rowanGltf.scene, fx, fz, getCrewIdleClipOrder('hunter'), 1.0, false, 99, 99, 0.95);
      }
      if (specId === 'cook') {
        const bramUnit = spawnMixamoUnit(bramwellGltf.scene, fx, fz, getCrewIdleClipOrder('cook'), 1.0, false, 99, 99, 1.05);
        const torchGroup = new THREE.Group();
        const torchHandle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.035, 0.56, 6),
          new THREE.MeshStandardMaterial({ color: 0x4f3522, roughness: 0.9 })
        );
        torchHandle.position.y = 0.24;
        const torchEmber = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0xffaa44 })
        );
        torchEmber.position.y = 0.54;
        torchGroup.add(torchHandle, torchEmber);
        attachPropToBone(bramUnit.root, 'mixamorigLeftHand', torchGroup, new THREE.Vector3(0.02, 0.06, 0.03));
        const curHour = this.state.time.timeHours;
        torchGroup.visible = curHour >= 17 || curHour < 6;
        this.bramwellTorchGroup = torchGroup;
        return bramUnit;
      }
      if (specId === 'herbalist') {
        return spawnMixamoUnit(oonaGltf.scene, fx, fz, getCrewIdleClipOrder('herbalist'), 1.0, false, 99, 99, 0.92);
      }
      if (specId === 'scout') {
        return spawnMixamoUnit(pipGltf.scene, fx, fz, getCrewIdleClipOrder('scout'), 1.0, false, 99, 99, 0.95);
      }
      if (specId === 'tinker') {
        return spawnMixamoUnit(tamsinGltf.scene, fx, fz, getCrewIdleClipOrder('tinker'), 1.0, false, 99, 99, 0.96);
      }
      return null;
    };
    this.syncPartyFollowers();

    // Stationary Recruitable Specialists (Pip at Z1 Watchtower, Tamsin in Three-Anchor Sunken Outpost Compound)
    const recruitEmberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 0.72, 0.22) });
    const recruitFlameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.35, 1.38, 0.42) });
    const recruitSmokeMat = new THREE.MeshBasicMaterial({ color: 0x9aa0a2, transparent: true, opacity: 0.24, depthWrite: false });
    const palLogTemplate = palisadeLog55Gltf.scene.clone();
    calibrateDarkWoodTemplate(palLogTemplate, 0x3b2d21, 0.22);

    for (const rid of RECRUIT_IDS) {
      const def = RECRUIT_DEFS[rid];
      const srcScene = rid === 'pip' ? pipGltf.scene : tamsinGltf.scene;
      const specRole = rid === 'pip' ? 'scout' : 'tinker';
      const unit = spawnMixamoUnit(srcScene, def.worldX, def.worldZ, getCrewIdleClipOrder(specRole), 1.0, true, 64, 46, 0.96, true, false);
      unit.root.rotation.y = Math.PI;
      const cullEntry = this.cullableUnits[this.cullableUnits.length - 1];

      if (rid === 'pip') {
        // B03 Pip Scout Camp paired seamlessly beside Ruined Watchtower (keeping SW sightline open)
        const campStatic = new THREE.Group();
        const tentX = def.worldX - 3.3;
        const tentZ = def.worldZ + 0.9;
        placeStaticIn(campStatic, gate56b.md_tent_dark.scene, tentX, this.state.map.getHeight(tentX, tentZ) - 0.03, tentZ, 0.65, 0.84);
        const barrelX = tentX + 1.9;
        const barrelZ = tentZ + 1.4;
        placeStaticIn(campStatic, fpBarrelGltf.scene, barrelX, this.state.map.getHeight(barrelX, barrelZ), barrelZ, 0.3, 1.08);
        placeStaticIn(campStatic, fpCrateWoodGltf.scene, def.worldX - 1.5, this.state.map.getHeight(def.worldX - 1.5, def.worldZ - 2.1), def.worldZ - 2.1, 0.4, 1.0);
        placeStaticIn(campStatic, fpBagGltf.scene, def.worldX - 2.2, this.state.map.getHeight(def.worldX - 2.2, def.worldZ + 1.9), def.worldZ + 1.9, 0.9, 1.15);
        placeStaticIn(campStatic, gate56b.fp_stool.scene, def.worldX + 2.2, this.state.map.getHeight(def.worldX + 2.2, def.worldZ + 1.1), def.worldZ + 1.1, -0.4, 1.05);
        placeStaticIn(campStatic, propArcheryTargetGltf.scene, def.worldX + 3.4, this.state.map.getHeight(def.worldX + 3.4, def.worldZ - 0.8), def.worldZ - 0.8, -0.65, 1.1);
        placeStaticIn(campStatic, propWeaponRackGltf.scene, def.worldX - 0.6, this.state.map.getHeight(def.worldX - 0.6, def.worldZ - 2.4), def.worldZ - 2.4, 0.15, 1.05);
        const fwX = def.worldX + 1.4;
        const fwZ = def.worldZ + 0.9;
        placeStaticIn(campStatic, propFirewoodGltf.scene, fwX, this.state.map.getHeight(fwX, fwZ), fwZ, 0.7, 1.0);
        const fireX = def.worldX + 1.15;
        const fireZ = def.worldZ + 0.55;
        const fireY = this.state.map.getWalkableHeight(fireX, fireZ);
        placeStaticIn(campStatic, gate56b.md_campfire.scene, fireX, fireY - 0.03, fireZ, 0.3, 0.88);
        placeStaticIn(campStatic, gate56b.fp_pot_1.scene, fireX - 0.35, fireY + 0.02, fireZ + 0.25, 0.5, 0.95);
        const campLand = mergeStaticByMaterial(campStatic, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true, frustumCulled: true });
        this.scene.add(campLand);
        this.cullableLandmarks.push({ obj: campLand, x: def.worldX, z: def.worldZ, maxDistSq: 88 * 88, requireExplored: true });

        const palStatic = new THREE.Group();
        const centerAngle = -Math.PI * 0.72;
        for (const si of [-1.2, -0.4, 0.4]) {
          const ang = centerAngle + si * 0.72;
          const px = def.worldX + Math.cos(ang) * 5.2;
          const pz = def.worldZ + Math.sin(ang) * 5.2;
          const py = this.state.map.getHeight(px, pz) - 0.14;
          const segYaw = Math.atan2(px - def.worldX, pz - def.worldZ);
          const seg = palLogTemplate.clone();
          applyPalisadeTimberMat(seg);
          seg.position.set(px, py, pz);
          seg.rotation.set(0, segYaw, 0);
          seg.scale.setScalar(0.95);
          palStatic.add(seg);
        }
        const campPalisade = mergeStaticByMaterial(palStatic, this.fogCtrl.uniforms, {
          castShadow: true,
          receiveShadow: true,
          frustumCulled: true,
        });
        this.scene.add(campPalisade);
        this.cullableLandmarks.push({ obj: campPalisade, x: def.worldX, z: def.worldZ, maxDistSq: 88 * 88, requireExplored: true });

        const campProp = new THREE.Group();
        const emberCore = new THREE.Mesh(new THREE.SphereGeometry(0.15, 7, 5), recruitEmberMat);
        emberCore.scale.set(1.15, 0.65, 1.15);
        emberCore.position.y = 0.09;
        const emberFlame = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 6), recruitFlameMat);
        emberFlame.position.y = 0.22;
        campProp.add(emberCore, emberFlame);
        campProp.position.set(fireX, fireY, fireZ);
        campProp.visible = false;
        this.scene.add(campProp);

        const campFireLightPos = new THREE.Vector3(fireX, fireY + 1.35, fireZ);
        this.firePositions.push(campFireLightPos);
        this.lightAnchors.push({
          pos: campFireLightPos,
          color: 0xff8e2c,
          intensity: 5.4,
          distance: 26,
          requireExplored: true,
        });
        this.recruitNpcs.set(rid, { def, unit, campProp, emberMesh: emberFlame, cullEntry });
      } else {
        // Anchor 2 & Anchor 3 (B13/B14): Draw-Call-Compact Tall Reinforced Palisade Perimeter + Organized Alchemy Camp + Grounded Duckboards
        const campCenter = { x: 467.5, z: 537.6 };
        const palStatic = new THREE.Group();
        const campStatic = new THREE.Group();

        // Reinforced Polygonal Timber Palisade (~3.35m wall height = 1.85x character height) with framed South Gate at (466.2, 544.5)
        const palVerts: Array<[number, number, 'braced' | 'logs']> = [
          [463.7, 544.3, 'braced'],
          [460.3, 541.4, 'logs'],
          [459.7, 536.6, 'braced'],
          [462.1, 532.3, 'logs'],
          [466.8, 530.1, 'braced'],
          [471.6, 531.6, 'logs'],
          [474.7, 535.6, 'braced'],
          [474.3, 540.6, 'logs'],
          [468.9, 544.3, 'braced'],
        ];

        // Continuous wall runs with subtle organic height variation (skipping South gate opening between index 8 and index 0)
        for (let vi = 0; vi < palVerts.length - 1; vi++) {
          const [x1, z1] = palVerts[vi];
          const [x2, z2] = palVerts[vi + 1];
          const mx = (x1 + x2) * 0.5;
          const mz = (z1 + z2) * 0.5;
          const segLen = Math.hypot(x2 - x1, z2 - z1);
          const yaw = Math.atan2(x2 - x1, z2 - z1) - Math.PI * 0.5;
          const hJitter = 0.96 + ((vi * 5) % 4) * 0.025;
          const my = this.state.map.getHeight(mx, mz) - 0.34;
          const srcPal = palVerts[vi][2] === 'braced' ? gate56b.vking_palisade_braced.scene : gate56b.vking_palisade_logs.scene;
          const seg = srcPal.clone();
          applyPalisadeTimberMat(seg);
          seg.position.set(mx, my, mz);
          seg.rotation.set(0, yaw, 0);
          seg.scale.set(segLen / 4.6, hJitter, 1.0);
          palStatic.add(seg);

          // Double horizontal bracing crossbeams + interior angled strut at mid-span (sharing palWallMat)
          for (const beamH of [1.22, 2.34]) {
            const beam = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.15, 0.15, 0.17), palWallMat);
            beam.position.set(mx, my + beamH, mz);
            beam.rotation.y = yaw;
            palStatic.add(beam);
          }
          const inDirX = campCenter.x - mx;
          const inDirZ = campCenter.z - mz;
          const inLen = Math.hypot(inDirX, inDirZ) || 1;
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.32, 0.15), palWallMat);
          strut.position.set(mx + (inDirX / inLen) * 0.65, my + 1.05, mz + (inDirZ / inLen) * 0.65);
          strut.rotation.order = 'YXZ';
          strut.rotation.y = Math.atan2(inDirX, inDirZ);
          strut.rotation.x = 0.54;
          palStatic.add(strut);
        }

        // Prominent corner posts with slight organic stake-top height variation + slimmer overhead gatehouse lintel
        for (let vi = 0; vi < palVerts.length; vi++) {
          const [vx, vz] = palVerts[vi];
          const isGatePost = vi === 0 || vi === palVerts.length - 1;
          const vy = this.state.map.getHeight(vx, vz) - 0.30;
          const postW = isGatePost ? 0.34 : 0.28;
          const postH = (isGatePost ? 3.92 : 3.68) + ((vi * 7) % 3 - 1) * 0.14;
          const post = new THREE.Mesh(new THREE.BoxGeometry(postW, postH, postW), palWallMat);
          post.position.set(vx, vy + postH * 0.5, vz);
          post.rotation.y = (vx + vz) * 0.3;
          palStatic.add(post);
        }
        const gateY = this.state.map.getHeight(466.3, 544.3);
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.20, 0.24), palWallMat);
        lintel.position.set(466.3, gateY + 3.40, 544.3);
        palStatic.add(lintel);
        placeStaticIn(palStatic, fpLanternWallGltf.scene, 463.95, gateY + 2.45, 544.55, 0.3, 1.15);

        // Exterior sharpened defensive stakes along mire-facing West/North flank
        for (const [sx, sz, syaw] of [
          [458.6, 539.5, -1.75],
          [458.6, 534.5, -2.15],
          [461.4, 530.4, -2.75],
          [466.8, 528.7, Math.PI],
        ] as const) {
          const st = mdStakesRowGltf.scene.clone();
          applyPalisadeTimberMat(st);
          st.position.set(sx, this.state.map.getHeight(sx, sz) - 0.16, sz);
          st.rotation.set(0, syaw, 0);
          st.scale.setScalar(1.12);
          palStatic.add(st);
        }

        // ONE continuous multi-segment grounded boardwalk with sunken pilings linking South Gate directly to Collapsed Alchemical Tower Ruin foot
        addGroundedDuckboardRun(palStatic, 466.3, 542.4, 466.0, 545.2, 2.50, 7, 0.03);
        addGroundedDuckboardRun(palStatic, 466.0, 545.2, 461.5, 547.0, 1.95, 10, 0.03);
        addGroundedDuckboardRun(palStatic, 461.5, 547.0, 456.8, 547.9, 1.85, 10, 0.03);
        addGroundedDuckboardRun(palStatic, 456.8, 547.9, 452.8, 547.2, 1.75, 8, 0.03);
        for (const [rx, rz, rotY] of [[452.0, 547.4, 0.35], [450.8, 548.2, -0.25]] as const) {
          addBridgeBox(palStatic, bridgeMossStoneMat, 1.25, 0.24, 1.05, rx, Math.max(SWAMP_WATER_LEVEL + 0.02, this.state.map.getHeight(rx, rz)), rz, 0, rotY, 0, 0.28);
        }

        const campPalisade = mergeStaticByMaterial(palStatic, this.fogCtrl.uniforms, {
          castShadow: true,
          receiveShadow: true,
          frustumCulled: true,
        });
        this.scene.add(campPalisade);
        this.cullableLandmarks.push({ obj: campPalisade, x: campCenter.x, z: campCenter.z, maxDistSq: 135 * 135, requireExplored: true });

        // Anchor 3A — Work Zone (NW inside yard, sharing fp_potion_1 + fp_small_bottles buckets for <=118dc)
        const tblY = this.state.map.getHeight(463.3, 535.6);
        placeStaticIn(campStatic, gate56b.fp_table_large.scene, 463.3, tblY, 535.6, 0.48, 1.15);
        placeStaticIn(campStatic, gate56b.fp_potion_1.scene, 462.9, tblY + 0.88, 535.4, 0.2, 1.0);
        placeStaticIn(campStatic, gate56b.fp_potion_1.scene, 463.5, tblY + 0.88, 535.9, -0.4, 1.05);
        placeStaticIn(campStatic, gate56b.fp_potion_1.scene, 463.9, tblY + 0.88, 535.3, 0.7, 0.96);
        placeStaticIn(campStatic, gate56b.fp_small_bottles.scene, 462.6, tblY + 0.88, 536.0, 0.1, 1.0);
        placeStaticIn(campStatic, gate56b.fp_potion_1.scene, 463.7, tblY + 0.88, 535.6, -0.6, 0.94);

        const wbY = this.state.map.getHeight(462.0, 538.4);
        placeStaticIn(campStatic, gate56b.fp_workbench_drawers.scene, 462.0, wbY, 538.4, 1.45, 1.08);
        placeStaticIn(campStatic, gate56b.fp_small_bottles.scene, 461.9, wbY + 1.02, 538.3, 1.45, 1.05);
        placeStaticIn(campStatic, gate56b.fp_potion_1.scene, 462.3, wbY + 1.02, 538.7, 0.4, 1.0);

        const caulY = this.state.map.getHeight(464.7, 537.5);
        placeStaticIn(campStatic, fpCauldronGltf.scene, 464.7, caulY, 537.5, -0.35, 1.18);
        placeStaticIn(campStatic, gate56b.fp_pot_1.scene, 465.2, this.state.map.getHeight(465.2, 536.3), 536.3, 0.5, 1.05);
        placeStaticIn(campStatic, gate56b.fp_stool.scene, 464.5, this.state.map.getHeight(464.5, 535.9), 535.9, 0.8, 1.05);
        placeStaticIn(campStatic, gate56b.fp_pot_1.scene, 465.1, this.state.map.getHeight(465.1, 538.2), 538.2, 0.2, 1.02);

        // Anchor 3B — Sleep & Storage Zone (NE/E inside yard, reusing fpBarrelGltf & palWallMat logs)
        placeStaticIn(campStatic, gate56b.md_tent_dark.scene, 470.8, this.state.map.getHeight(470.8, 534.0) - 0.04, 534.0, -2.35, 0.82);
        placeStaticIn(campStatic, gate56b.md_tent_dark.scene, 471.7, this.state.map.getHeight(471.7, 538.5) - 0.04, 538.5, -1.65, 0.74);
        placeStaticIn(campStatic, gate56b.md_bedroll.scene, 469.2, this.state.map.getHeight(469.2, 535.4), 535.4, 0.85, 0.85);
        placeStaticIn(campStatic, gate56b.fp_chest_wood.scene, 469.4, this.state.map.getHeight(469.4, 536.9), 536.9, -1.1, 1.08);
        placeStaticIn(campStatic, fpCrateWoodGltf.scene, 469.9, this.state.map.getHeight(469.9, 540.6), 540.6, 0.35, 1.0);
        placeStaticIn(campStatic, fpBarrelGltf.scene, 467.5, this.state.map.getHeight(467.5, 533.1), 533.1, 0.15, 1.05);
        placeStaticIn(campStatic, fpBarrelGltf.scene, 466.1, this.state.map.getHeight(466.1, 533.0), 533.0, -0.4, 1.08);
        placeStaticIn(campStatic, fpCrateWoodGltf.scene, 468.9, this.state.map.getHeight(468.9, 541.1), 541.1, 0.9, 0.95);
        const fwY = this.state.map.getHeight(469.0, 539.7);
        for (let fi = 0; fi < 4; fi++) {
          addBridgeBox(campStatic, palWallMat, 0.16, 0.14, 0.76, 468.85 + (fi % 2) * 0.18, fwY + 0.08 + Math.floor(fi / 2) * 0.12, 539.7, 0, 0.55 + fi * 0.08, 0, 0.35);
        }

        // Anchor 3C — Campfire Hearth & Torch Stands
        const fireX = 467.6;
        const fireZ = 539.8;
        const fireY = this.state.map.getWalkableHeight(fireX, fireZ);
        placeStaticIn(campStatic, gate56b.md_campfire.scene, fireX, fireY - 0.03, fireZ, 0.4, 1.05);
        placeStaticIn(campStatic, gate56b.md_torch_stand.scene, 464.5, this.state.map.getHeight(464.5, 541.6), 541.6, 0.2, 0.95);
        placeStaticIn(campStatic, gate56b.md_torch_stand.scene, 470.4, this.state.map.getHeight(470.4, 541.8), 541.8, -0.4, 0.95);

        const campLand = mergeStaticByMaterial(campStatic, this.fogCtrl.uniforms, { tintHex: 0x564838, tintStrength: 0.22, castShadow: false, receiveShadow: true, frustumCulled: true });
        this.scene.add(campLand);
        this.cullableLandmarks.push({ obj: campLand, x: campCenter.x, z: campCenter.z, maxDistSq: 135 * 135, requireExplored: true });

        // Merged fire/ember/smoke effects (-4dc vs separate puff/torch/cauldron meshes)
        const campProp = new THREE.Group();
        const emberFlame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.48, 7), recruitFlameMat);
        emberFlame.position.y = 0.38;
        const emberGeoParts = [
          new THREE.SphereGeometry(0.24, 8, 6).scale(1.25, 0.65, 1.25).translate(0, 0.16, 0),
          new THREE.SphereGeometry(0.18, 6, 5).translate(464.7 - fireX, caulY - fireY + 0.14, 537.5 - fireZ),
        ];
        const emberCombined = new THREE.Mesh(mergeGeometries(emberGeoParts, false) ?? emberGeoParts[0], recruitEmberMat);
        const smokeParts = [
          new THREE.SphereGeometry(0.18, 6, 5).translate(0, 0.95, 0),
          new THREE.SphereGeometry(0.24, 6, 5).translate(0.09, 1.42, -0.06),
          new THREE.SphereGeometry(0.28, 6, 5).translate(-0.07, 1.92, 0.05),
        ];
        const smokeCombined = new THREE.Mesh(mergeGeometries(smokeParts, false) ?? smokeParts[0], recruitSmokeMat);
        const torchFlameParts = [
          new THREE.ConeGeometry(0.08, 0.22, 6).translate(464.5 - fireX, this.state.map.getHeight(464.5, 541.6) - fireY + 2.15, 541.6 - fireZ),
          new THREE.ConeGeometry(0.08, 0.22, 6).translate(470.4 - fireX, this.state.map.getHeight(470.4, 541.8) - fireY + 2.15, 541.8 - fireZ),
        ];
        const torchFlamesCombined = new THREE.Mesh(mergeGeometries(torchFlameParts, false) ?? torchFlameParts[0], recruitFlameMat);
        campProp.add(emberCombined, emberFlame, smokeCombined, torchFlamesCombined);
        campProp.position.set(fireX, fireY, fireZ);
        campProp.visible = false;
        this.scene.add(campProp);

        const campFireLightPos = new THREE.Vector3(fireX, fireY + 1.45, fireZ);
        this.firePositions.push(campFireLightPos);
        this.lightAnchors.push({
          pos: campFireLightPos,
          color: 0xff8c2e,
          intensity: 9.8,
          distance: 28,
          requireExplored: true,
        });
        this.lightAnchors.push({
          pos: new THREE.Vector3(464.0, gateY + 2.75, 544.4),
          color: 0xffad4a,
          intensity: 5.0,
          distance: 20,
          requireExplored: true,
        });

        this.recruitNpcs.set(rid, { def, unit, campProp, emberMesh: emberFlame, cullEntry });
      }
    }
    this.syncRecruitNpcs();

    // Donkey + Composite Cart
    const dPt = this.sampleBreadcrumbByDist(this.getMuleDist());
    const dRoot = SkeletonUtils.clone(donkeyGltf.scene);
    prepareMatteMaterials(dRoot, this.fogCtrl.uniforms, { envMapIntensity: 1.85, castShadow: false, receiveShadow: false });
    dRoot.scale.setScalar(0.40);
    const dy0 = this.state.map.getWalkableHeight(dPt.x, dPt.z);
    dRoot.position.set(dPt.x, dy0, dPt.z);
    this.scene.add(dRoot);
    const dShadowScale = 1.15;
    const dShadowIdx = this.allocContactShadow(dPt.x, dy0, dPt.z, dShadowScale, true);
    const dMixer = new THREE.AnimationMixer(dRoot);
    this.activeCaravanMixers.push(dMixer);
    const dIdle = donkeyGltf.animations.find((c) => /idle/i.test(c.name)) ?? donkeyGltf.animations[0];
    const dWalk = donkeyGltf.animations.find((c) => /walk/i.test(c.name)) ?? donkeyGltf.animations[0];
    const dIdleAct = dIdle ? dMixer.clipAction(dIdle) : null;
    const dWalkAct = dWalk ? dMixer.clipAction(dWalk) : null;
    dIdleAct?.play();
    dMixer.update(0.05);
    this.donkeyUnit = {
      root: dRoot,
      shadowIdx: dShadowIdx,
      shadowScale: dShadowScale,
      mixer: dMixer,
      idleAction: dIdleAct,
      walkAction: dWalkAct,
      activeMode: 'idle',
    };

    this.buildCompositeCart();

    // 2 Mixamo Castle Guards flanking North Gate outside stone masonry, facing north
    const gSerra = spawnMixamoUnit(guardGltf.scene, 395.8, 975.8, getCrewIdleClipOrder('vanguard'), 1.0, true, 34, 30, 0.95);
    const gCorvus = spawnMixamoUnit(guardGltf.scene, 404.2, 975.8, getCrewIdleClipOrder('vanguard'), 1.0, true, 34, 30, 0.95);
    gSerra.root.rotation.y = Math.PI;
    gCorvus.root.rotation.y = Math.PI;
    this.townUnitRoots.add(gSerra.root).add(gCorvus.root);
    this.gateGuards.push(gSerra.root, gCorvus.root);

    // 4 Quaternius Animated Townsfolk across Ashenford plazas
    const villagerBases = [femalePeasantGltf.scene, femaleRangerGltf.scene, malePeasantGltf.scene, maleRangerGltf.scene];
    const villagerTints = [0x8c4438, 0x3f6b4b, 0x455f85, 0x806a45];
    const villagerCoords: Array<[number, number, number]> = [
      [395.5, 996.0, 0.4],
      [405.0, 998.5, -0.3],
      [397.5, 1012.0, 0.8],
      [412.5, 1016.0, -1.2],
    ];
    villagerCoords.forEach(([vx, vz, vYaw], idx) => {
      const baseScene = villagerBases[idx % villagerBases.length];
      const tint = villagerTints[(idx % villagerTints.length + Math.floor(idx / villagerBases.length)) % villagerTints.length];
      const vUnit = spawnQuaterniusUnit(baseScene, npcClips, vx, vz, 1.0, tint, true, 0.9, 70, 48);
      vUnit.root.rotation.y = vYaw;
      this.townUnitRoots.add(vUnit.root);
    });

    // 27 Regular Patrols, Gatekeepers + 3 Night Stalkers (ALL gated by FoW explored >= 0.35)
    const mobGltfMap: Record<MonsterArchetype, GLTF> = {
      romero: romeroGltf,
      zombiegirl: zombiegirlGltf,
      wolf: wolfGltf,
      drake: drakeGltf,
      parasite: parasiteGltf,
      maynard: maynardGltf,
      brady: bradyGltf,
      skeletonzombie: skeletonzombieGltf,
      warzombie: warzombieGltf,
      boss_maw: bossMawGltf,
      boss_warrok: bossWarrokGltf,
      boss_mutant: bossMutantGltf,
    };

    this.combatAssetPool = {
      mixamoClips,
      characterScenes: {
        torin_paladin: torinGltf.scene,
        rowan_erika: rowanGltf.scene,
        pip_heraklios: pipGltf.scene,
        bramwell_brute: bramwellGltf.scene,
        tamsin_dreyar: tamsinGltf.scene,
        oona_arissa: oonaGltf.scene,
        mob_romero: romeroGltf.scene,
        mob_zombiegirl: zombiegirlGltf.scene,
        mob_drake: drakeGltf.scene,
        mob_parasite: parasiteGltf.scene,
        mob_maynard: maynardGltf.scene,
        mob_brady: bradyGltf.scene,
        mob_skeletonzombie: skeletonzombieGltf.scene,
        mob_warzombie: warzombieGltf.scene,
        boss_maw: bossMawGltf.scene,
        boss_warrok: bossWarrokGltf.scene,
        boss_mutant: bossMutantGltf.scene,
      },
      wolfGltf,
      donkeyGltf,
      cartPropScene: wagonGltf.scene,
      obstacleScenes: {
        tree: coniferFirGltf.scene,
        rock: cliffCraggyBGltf.scene,
        ruin: propBrick2Gltf.scene,
        stump: bioDebrisStumpGltf.scene,
      },
      backdropScenes: {
        pine: coniferFirGltf.scene,
        deadTree: coniferDead1Gltf.scene,
        twistedTree: coniferDead1Gltf.scene,
        rock2: cliffCraggyBGltf.scene,
        rock3: cliffCraggyCGltf.scene,
        bush: foliageBushGltf.scene,
        wildflowers: foliageWildflowersGltf.scene,
        mushAmethyst: mushAmethystGltf.scene,
        mushBolete: bioFungusMorelGltf.scene,
        darkFungus: bioFungusMorelGltf.scene,
        grassTuft: bioGrassMarramGltf.scene,
        fernTuft: bioFernDeerGltf.scene,
        palisadeStakes: palisadeStakesGltf.scene,
        ruin: propBrick2Gltf.scene,
      },
      groundTextures: this.combatGroundTextures ?? {
        z1: new THREE.Texture(),
        z2: new THREE.Texture(),
        z3: new THREE.Texture(),
        road: new THREE.Texture(),
      },
      envMap: this.pmremRenderTarget?.texture,
    };

    const spawnMonster = (def: MonsterSpawnDef, isStalker: boolean): PatrolRuntime => {
      const gltf = mobGltfMap[def.kind];
      const isBossOrGk = def.isBoss || Boolean(def.isGatekeeper);
      const visRad = isBossOrGk ? 85 : 58;
      const animRad = isBossOrGk ? 65 : 44;

      if (def.kind === 'wolf') {
        const wUnit = spawnQuaterniusUnit(gltf.scene, gltf.animations, def.homeX, def.homeZ, 0.42, undefined, false, 1.0, visRad, animRad, true);
        return { def, unit: wUnit, escorts: [], targetX: def.homeX, targetZ: def.homeZ, waitMs: 500 };
      }

      const scale = def.kind === 'boss_mutant' ? 1.22 : def.isBoss ? 1.25 : 1.0;
      const shadowSc = def.kind === 'boss_mutant' ? 1.85 : def.isBoss ? 1.45 : 1.0;
      const targetH = def.kind === 'boss_mutant' ? 3.35 : undefined;
      const unit = spawnMixamoUnit(gltf.scene, def.homeX, def.homeZ, ['idle', 'idle_ready'], scale, true, visRad, animRad, shadowSc, true, isStalker, targetH);
      const escorts: AnimatedUnit[] = [];

      for (const [eIdx, ek] of ([def.escortKind, def.secondaryEscortKind].filter(Boolean) as MonsterArchetype[]).entries()) {
        const ang = (eIdx === 0 ? -0.9 : 0.9) + Math.random() * 0.4;
        const ex = def.homeX + Math.sin(ang) * 2.2;
        const ez = def.homeZ + Math.cos(ang) * 2.2;
        if (ek === 'wolf') {
          escorts.push(spawnQuaterniusUnit(wolfGltf.scene, wolfGltf.animations, ex, ez, 0.40, undefined, false, 0.95, visRad, animRad, true));
        } else {
          escorts.push(spawnMixamoUnit(mobGltfMap[ek].scene, ex, ez, ['idle', 'idle_ready'], 0.96, true, visRad, animRad, 0.95, true));
        }
      }

      return { def, unit, escorts, targetX: def.homeX, targetZ: def.homeZ, waitMs: isStalker ? 0 : 400 + Math.random() * 900 };
    };

    this.spawnDynamicPatrolUnitFn = (rec: ActivePatrolRecord): AnimatedUnit => {
      const gltf = mobGltfMap[rec.kind];
      const isStalker = Boolean(rec.isNightStalker);
      const dynVisRad = isStalker ? 44 : 50;
      if (rec.kind === 'wolf') {
        return spawnQuaterniusUnit(gltf.scene, gltf.animations, rec.homeX, rec.homeZ, 0.42, undefined, false, 1.0, dynVisRad, 42, true);
      }
      return spawnMixamoUnit(gltf.scene, rec.homeX, rec.homeZ, ['idle', 'idle_ready'], 1.0, true, dynVisRad, 42, 1.0, true, isStalker);
    };

    this.spawnPursuitUnitFn = (def: HomewardPursuitDef): { unit: AnimatedUnit; escorts: AnimatedUnit[] } => {
      const snapped = this.state.map.snapToWalkable(def.x, def.z);
      const gltf = mobGltfMap[def.leadKind];
      const unit =
        def.leadKind === 'wolf'
          ? spawnQuaterniusUnit(gltf.scene, gltf.animations, snapped.x, snapped.z, 0.44, undefined, false, 1.05, 68, 48, true)
          : spawnMixamoUnit(gltf.scene, snapped.x, snapped.z, ['idle', 'idle_ready'], 1.08, true, 68, 48, 1.15, true, false);
      const ex = snapped.x + 2.1;
      const ez = snapped.z + 1.6;
      const eg = mobGltfMap[def.escortKind];
      const escort =
        def.escortKind === 'wolf'
          ? spawnQuaterniusUnit(eg.scene, eg.animations, ex, ez, 0.40, undefined, false, 0.95, 68, 48, true)
          : spawnMixamoUnit(eg.scene, ex, ez, ['idle', 'idle_ready'], 0.98, true, 68, 48, 1.0, true, false);
      return { unit, escorts: [escort] };
    };

    for (const p of this.state.map.patrols) {
      this.patrols.push(spawnMonster(p, false));
    }
    this.syncDynamicPatrolMeshes(true);
    this.syncHomewardPursuitMeshes();

    // Fixed Blight Lairs (Gate 5.7A): Organic Z1 Woodland Corruption Nest & Z2 Wetland Mire Sink (ZERO flat black circle plates!) vs Z3 untouched
    const lairSporeTex = createLairSporeDecalTexture();
    this.ownedTextures.push(lairSporeTex);
    const lairZ1PodMat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        color: 0x73843c,
        emissive: 0x5c7620,
        emissiveIntensity: 1.45,
        roughness: 0.56,
        metalness: 0.0,
      }),
      this.fogCtrl.uniforms
    );
    const lairZ2PodMat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        color: 0x6c3a67,
        emissive: 0x7e2d7b,
        emissiveIntensity: 1.55,
        roughness: 0.46,
        metalness: 0.0,
      }),
      this.fogCtrl.uniforms
    );
    const lairUmberRootMat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        map: woodAlbedo,
        normalMap: woodNor,
        roughnessMap: woodRough,
        color: 0x4b3b2c,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.22,
      }),
      this.fogCtrl.uniforms
    );
    for (const lair of this.state.map.blightLairs) {
      const ly = this.state.map.getHeight(lair.x, lair.z);
      const moundStatic = new THREE.Group();
      const activeGroup = new THREE.Group();

      if (lair.zone === 1) {
        // B11 Zone 1 Early Woodland Corruption Nest — active infection: enlarged core stump + thick grounded umber roots plunging into soil + stain & creeping root link to nearby dead tree (zero black-star fern rosettes!)
        activeGroup.add(
          createOrganicStainCluster({
            stainTex: this.organicStainTex,
            fogUniforms: this.fogCtrl.uniforms,
            x: lair.x,
            z: lair.z,
            getHeight: (x, z) => this.state.map.getHeight(x, z),
            baseRadius: 5.4,
            colorHex: 0x2a2319,
            opacity: 0.82,
            seed: lair.x * 0.1,
          })
        );
        // Soil infection lobe creeping north-west directly under nearby dead_tree_01
        activeGroup.add(
          createOrganicStainCluster({
            stainTex: this.organicStainTex,
            fogUniforms: this.fogCtrl.uniforms,
            x: lair.x - 3.6,
            z: lair.z - 2.9,
            getHeight: (x, z) => this.state.map.getHeight(x, z),
            baseRadius: 3.4,
            colorHex: 0x282117,
            opacity: 0.72,
            seed: lair.z * 0.2,
          })
        );

        const stumpObj = tintStaticRootClone(gate57.tree_stump_01.scene.clone(), this.fogCtrl.uniforms, 0x453729, 0.36);
        stumpObj.position.set(lair.x, ly - 0.16, lair.z);
        stumpObj.rotation.set(0, 0.4, 0);
        stumpObj.scale.setScalar(1.56);
        moundStatic.add(stumpObj);

        const fallenBranch = tintStaticRootClone(gate57.dead_tree_trunk.scene.clone(), this.fogCtrl.uniforms, 0x3b2f24, 0.44);
        fallenBranch.position.set(lair.x + 2.3, this.state.map.getHeight(lair.x + 2.3, lair.z + 1.5) - 0.16, lair.z + 1.5);
        fallenBranch.rotation.set(0.06, -0.75, -0.08);
        fallenBranch.scale.setScalar(0.66);
        moundStatic.add(fallenBranch);

        // Creeping surface roots linking core stump directly into adjacent dead_tree_01 at (-5.6, -4.4)
        for (const [cxo, czo, yaw, sc] of [[-2.4, -1.9, 0.68, 0.56], [-4.1, -3.3, 0.72, 0.48]] as const) {
          const creep = tintStaticRootClone(gate57.dead_tree_trunk.scene.clone(), this.fogCtrl.uniforms, 0x3c2e22, 0.48);
          creep.position.set(lair.x + cxo, this.state.map.getHeight(lair.x + cxo, lair.z + czo) - 0.22, lair.z + czo);
          creep.rotation.set(0.04, yaw, 0.03);
          creep.scale.setScalar(sc);
          moundStatic.add(creep);
        }

        for (const [ox, oz, sc, ry] of [[-1.9, -1.3, 1.08, 0.4], [1.9, -1.1, 0.98, -0.8], [-0.7, 1.8, 0.95, 1.6]] as const) {
          const rx = lair.x + ox;
          const rz = lair.z + oz;
          placeStaticIn(moundStatic, gate56b.rock_moss_01.scene, rx, this.state.map.getHeight(rx, rz) - 0.30, rz, ry, sc);
        }
        // Thick weathered umber roots buried low so ends plunge cleanly into soil (zero vertical spider spikes!)
        for (const [rxo, rzo, ry, sc] of [[-1.9, -0.6, 0.7, 1.10], [2.0, 0.8, -1.1, 1.05], [-0.8, -2.0, 2.3, 1.02], [1.1, 1.9, -2.5, 0.98]] as const) {
          const rx = lair.x + rxo;
          const rz = lair.z + rzo;
          const rt = bioDebrisRootGltf.scene.clone();
          applyPalisadeTimberMat(rt, lairUmberRootMat);
          rt.position.set(rx, this.state.map.getHeight(rx, rz) - 0.18, rz);
          rt.rotation.set(0.04, ry, -0.04);
          rt.scale.set(sc, sc * 0.72, sc);
          moundStatic.add(rt);
        }
        for (const [fx, fz, ry, sc] of [[-1.1, 1.1, 0.4, 1.25], [1.3, -1.2, -0.8, 1.20], [-0.5, -1.3, 1.9, 1.08]] as const) {
          placeStaticIn(moundStatic, gate57Nature.fungus_shelf.scene, lair.x + fx, this.state.map.getHeight(lair.x + fx, lair.z + fz) - 0.02, lair.z + fz, ry, sc);
        }

        // Tight uneven cluster of sickly pale-olive organic blight nodules recessed deep in root crevices
        for (const [pxo, pyo, pzo, rad] of [
          [0.36, 0.22, 0.56, 0.20],
          [-0.28, 0.19, 0.52, 0.17],
          [0.08, 0.28, 0.44, 0.15],
          [0.14, 0.24, -0.46, 0.18],
          [-0.58, 0.18, -0.14, 0.16],
          [0.62, 0.17, 0.10, 0.16],
        ] as const) {
          const pod = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), lairZ1PodMat);
          pod.position.set(lair.x + pxo, ly + pyo, lair.z + pzo);
          pod.rotation.set(pxo * 2.1, pzo * 3.0, pyo);
          pod.scale.set(1.22, 0.84, 1.08);
          moundStatic.add(pod);
        }

        const z1Eco = new EcologicalInstanceCollector();
        const z1Ferns: THREE.Matrix4[] = [];
        const z1Dummy = new THREE.Object3D();
        for (const [dx, dz, sp, sc] of [
          [-5.6, -4.4, 'dead_tree_01', 0.88],
          [6.2, -3.8, 'pine_02', 0.90],
          [-4.8, 4.9, 'bush_common', 0.94],
          [3.6, -4.6, 'bush_common', 0.88],
        ] as const) {
          const px = lair.x + dx;
          const pz = lair.z + dz;
          z1Eco.add(sp, px, this.state.map.getHeight(px, pz) - 0.12, pz, dx * 0.7, sc);
        }
        for (const [fxo, fzo, sc] of [[4.6, 4.5, 1.12], [-2.8, 4.2, 1.05], [3.2, 2.9, 1.0], [-4.2, -1.8, 0.98]] as const) {
          const px = lair.x + fxo;
          const pz = lair.z + fzo;
          z1Dummy.position.set(px, this.state.map.getHeight(px, pz) - 0.03, pz);
          z1Dummy.rotation.set(0, fxo, 0);
          z1Dummy.scale.setScalar(sc);
          z1Dummy.updateMatrix();
          z1Ferns.push(z1Dummy.matrix.clone());
        }
        const z1GrassClumps: THREE.Matrix4[] = [];
        for (let gi = 0; gi < 26; gi++) {
          const ang = gi * 2.39996;
          const r = 2.8 + (gi % 6) * 0.72;
          const gx = lair.x + Math.cos(ang) * r;
          const gz = lair.z + Math.sin(ang) * r;
          z1Dummy.position.set(gx, this.state.map.getHeight(gx, gz) - 0.04, gz);
          z1Dummy.rotation.set(0, gi * 1.1, 0);
          z1Dummy.scale.setScalar(0.95 + (gi % 3) * 0.15);
          z1Dummy.updateMatrix();
          z1GrassClumps.push(z1Dummy.matrix.clone());
        }
        commitEcoRegion(z1Eco, lair.x, lair.z, 105 * 105, true, [{ geom: woodlandGrassGeo, mats: z1GrassClumps }]);
        addHeroFernsInto(z1Ferns, lair.x, lair.z, 105 * 105, true);
      } else if (lair.zone === 2) {
        // B12 Zone 2 Wetland Mire Corruption Sink — recessed <=0.12 Fresnel dark bog pool, dominant central organism, asymmetric shoreline clusters (zero radial ring)
        const sinkPool = createOrganicBlightSinkPool({
          x: lair.x,
          z: lair.z,
          getHeight: (x, z) => this.state.map.getHeight(x, z),
          fogUniforms: this.fogCtrl.uniforms,
          fogDensity: BASE_FOG_DENSITY,
          seed: lair.x * 0.03 + lair.z * 0.02,
        });
        activeGroup.add(sinkPool.mesh);
        this.organicSinkPools.push(sinkPool);

        activeGroup.add(
          createOrganicStainCluster({
            stainTex: this.organicStainTex,
            fogUniforms: this.fogCtrl.uniforms,
            x: lair.x,
            z: lair.z,
            getHeight: (x, z) => this.state.map.getHeight(x, z),
            baseRadius: 5.8,
            colorHex: 0x20181b,
            opacity: 0.78,
            seed: lair.z * 0.08,
          })
        );

        const sinkStump = tintStaticRootClone(gate57.tree_stump_01.scene.clone(), this.fogCtrl.uniforms, 0x382a20, 0.48);
        sinkStump.position.set(lair.x, ly - 0.14, lair.z);
        sinkStump.rotation.set(0, 0.9, 0);
        sinkStump.scale.setScalar(1.92);
        moundStatic.add(sinkStump);

        const drownedLimb = tintStaticRootClone(gate57.dead_tree_trunk.scene.clone(), this.fogCtrl.uniforms, 0x33261d, 0.56);
        drownedLimb.position.set(lair.x - 2.9, this.state.map.getHeight(lair.x - 2.9, lair.z - 1.4) - 0.16, lair.z - 1.4);
        drownedLimb.rotation.set(0.10, 0.95, 0.12);
        drownedLimb.scale.setScalar(0.88);
        moundStatic.add(drownedLimb);

        for (const [ox, oz, sc, ry] of [[-1.5, -1.1, 1.32, 0.3], [1.6, -0.8, 1.18, -1.1], [0.4, 1.5, 1.14, 1.8]] as const) {
          const rx = lair.x + ox;
          const rz = lair.z + oz;
          placeStaticIn(moundStatic, gate56b.rock_moss_05.scene, rx, this.state.map.getHeight(rx, rz) - 0.28, rz, ry, sc);
        }

        // Asymmetric organic clusters of submerged/shoreline weathered roots (ZERO radial spider ring!)
        for (const [rxo, rzo, ry, sc] of [
          [-2.8, -1.8, 0.95, 1.18],
          [-4.1, 0.9, 0.35, 1.10],
          [3.6, -2.2, -1.85, 1.24],
          [1.8, 3.8, -0.55, 1.06],
        ] as const) {
          const rx = lair.x + rxo;
          const rz = lair.z + rzo;
          const rObj = bioDebrisRootGltf.scene.clone();
          applyPalisadeTimberMat(rObj, lairUmberRootMat);
          rObj.position.set(rx, this.state.map.getHeight(rx, rz) - 0.18, rz);
          rObj.rotation.set(0.06, ry, -0.05);
          rObj.scale.set(sc, sc * 0.72, sc);
          moundStatic.add(rObj);
        }
        // Dense muted violet-magenta organic blight pods nestled inside dominant central organism roots
        for (const [pxo, pyo, pzo, rad] of [
          [0.48, 0.30, 0.68, 0.26],
          [-0.42, 0.26, 0.62, 0.22],
          [0.14, 0.40, 0.56, 0.18],
          [0.24, 0.34, -0.54, 0.24],
          [-0.78, 0.24, -0.22, 0.20],
          [0.82, 0.22, 0.20, 0.22],
          [-0.10, 0.24, 0.92, 0.19],
          [-0.64, 0.28, 0.48, 0.18],
        ] as const) {
          const pod = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), lairZ2PodMat);
          pod.position.set(lair.x + pxo, ly + pyo, lair.z + pzo);
          pod.rotation.set(pxo * 2.4, pzo * 2.8, pyo);
          pod.scale.set(1.24, 0.84, 1.14);
          moundStatic.add(pod);
        }
        for (const [fxo, fzo, sc] of [[-2.4, 2.2, 1.40], [2.6, 1.8, 1.50], [2.1, -2.5, 1.32]] as const) {
          const fx = lair.x + fxo;
          const fz = lair.z + fzo;
          placeStaticIn(moundStatic, gate57Nature.fungus_shelf.scene, fx, this.state.map.getHeight(fx, fz) - 0.04, fz, fxo, sc);
        }
        // Asymmetric bankside mossy boulders on two edges only (never a 4-point compass ring)
        for (const [rxo, rzo, sc] of [[-5.1, 1.8, 1.20], [-4.2, 3.1, 0.95], [4.9, -1.6, 1.18]] as const) {
          const rx = lair.x + rxo;
          const rz = lair.z + rzo;
          placeStaticIn(moundStatic, gate56b.rock_moss_03.scene, rx, this.state.map.getHeight(rx, rz) - 0.30, rz, rxo, sc);
        }

        const z2Eco = new EcologicalInstanceCollector();
        for (const [dx, dz, sp, sc] of [
          [-6.8, -4.2, 'dead_tree_02', 0.92],
          [6.5, -4.8, 'twisted_tree_01', 0.86],
          [-5.6, 4.9, 'grass_wispy', 1.25],
          [5.4, 4.2, 'grass_wispy', 1.20],
          [-4.2, -5.8, 'rock_med_01', 1.05],
        ] as const) {
          const px = lair.x + dx;
          const pz = lair.z + dz;
          z2Eco.add(sp, px, this.state.map.getHeight(px, pz) - 0.14, pz, dx * 0.5, sc);
        }
        const z2ShoreReeds: THREE.Matrix4[] = [];
        const z2ShoreCattails: THREE.Matrix4[] = [];
        const z2ShoreDummy = new THREE.Object3D();
        for (const [cxo, czo, count] of [[-4.8, 2.2, 5], [4.6, -2.4, 4], [1.4, -5.2, 4]] as const) {
          for (let ci = 0; ci < count; ci++) {
            const px = lair.x + cxo + ((ci % 3) - 1) * 0.72;
            const pz = lair.z + czo + (Math.floor(ci / 2) - 0.5) * 0.68;
            z2ShoreDummy.position.set(px, this.state.map.getHeight(px, pz) - 0.04, pz);
            z2ShoreDummy.rotation.set(0, ci * 1.4, 0);
            z2ShoreDummy.scale.setScalar(0.92 + (ci % 3) * 0.14);
            z2ShoreDummy.updateMatrix();
            if (ci % 2 === 0) z2ShoreCattails.push(z2ShoreDummy.matrix.clone());
            else z2ShoreReeds.push(z2ShoreDummy.matrix.clone());
          }
        }
        commitEcoRegion(z2Eco, lair.x, lair.z, 105 * 105, true, [
          { geom: riverReedGeo, mats: z2ShoreReeds },
          { geom: cattailGeo, mats: z2ShoreCattails },
        ]);
      } else {
        // Zone 3 Blight Lairs — left intact for Gate 5.7C
        for (const [ox, oz, sc, ry] of [[-1.6, -1.2, 1.35, 0.4], [1.7, -0.9, 1.2, -0.8], [-0.4, 1.5, 1.1, 1.6]] as const) {
          const rx = lair.x + ox;
          const rz = lair.z + oz;
          placeStaticIn(moundStatic, cliffCraggyCGltf.scene, rx, this.state.map.getHeight(rx, rz) - 0.35, rz, ry, sc);
        }
        placeStaticIn(moundStatic, palisadeStakesGltf.scene, lair.x - 2.3, this.state.map.getHeight(lair.x - 2.3, lair.z + 0.6), lair.z + 0.6, 0.6, 0.85);
        placeStaticIn(moundStatic, palisadeStakesGltf.scene, lair.x + 2.2, this.state.map.getHeight(lair.x + 2.2, lair.z + 0.9), lair.z + 0.9, -0.7, 0.85);
      }

      const moundMesh = mergeStaticByMaterial(moundStatic, this.fogCtrl.uniforms, {
        tintHex: lair.zone === 2 ? 0x3b3438 : lair.zone === 1 ? 0x463d48 : 0x3b2c44,
        tintStrength: lair.zone === 3 ? 0.4 : 0.22,
        castShadow: false,
        receiveShadow: true,
        frustumCulled: true,
      });
      this.scene.add(moundMesh);
      this.cullableLandmarks.push({ obj: moundMesh, x: lair.x, z: lair.z, maxDistSq: 95 * 95, requireExplored: true });

      const glowMat = applyFogOfWar(
        new THREE.MeshBasicMaterial({
          map: lairSporeTex,
          color: lair.zone === 3 ? 0xc29ae6 : 0x5c426e,
          transparent: true,
          opacity: lair.zone === 3 ? 0.56 : 0.0,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
        this.fogCtrl.uniforms
      );
      if (lair.zone === 3) {
        const glowDisc = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), glowMat);
        glowDisc.rotation.x = -Math.PI / 2;
        glowDisc.position.set(lair.x, ly + 0.08, lair.z);
        activeGroup.add(glowDisc);
      }

      const smokeCount = lair.zone === 3 ? 14 : 12;
      const smokeOffsets = new Float32Array(smokeCount * 3);
      const smokePos = new Float32Array(smokeCount * 3);
      for (let i = 0; i < smokeCount; i++) {
        const a = (i / smokeCount) * Math.PI * 2;
        const r = 0.6 + (i % 3) * (lair.zone === 2 ? 1.25 : 0.9);
        smokeOffsets[i * 3] = Math.cos(a) * r;
        smokeOffsets[i * 3 + 1] = 0.75 + (i % 5) * 0.55;
        smokeOffsets[i * 3 + 2] = Math.sin(a) * r;
        smokePos[i * 3] = lair.x + smokeOffsets[i * 3];
        smokePos[i * 3 + 1] = ly + smokeOffsets[i * 3 + 1];
        smokePos[i * 3 + 2] = lair.z + smokeOffsets[i * 3 + 2];
      }
      const smokeGeo = new THREE.BufferGeometry();
      smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
      const smokeMat = new THREE.PointsMaterial({
        map: this.mistTex,
        color: lair.zone === 3 ? 0xa65be8 : lair.zone === 2 ? 0x7b5c8c : 0x768256,
        size: lair.zone === 3 ? 1.05 : lair.zone === 2 ? 0.44 : 0.38,
        transparent: true,
        alphaTest: 0.01,
        opacity: lair.zone === 3 ? 0.55 : 0.24,
        depthWrite: false,
      });
      const smokePoints = new THREE.Points(smokeGeo, smokeMat);
      smokePoints.frustumCulled = false;
      activeGroup.add(smokePoints);
      this.scene.add(activeGroup);

      const guardians: AnimatedUnit[] = [];
      const leadKind = lair.members[0];
      const flankKind = lair.members[1] ?? leadKind;
      for (const [idx, gk] of [leadKind, flankKind].entries()) {
        const gx = lair.x + (idx === 0 ? -1.4 : 1.5);
        const gz = lair.z + (idx === 0 ? 2.1 : 1.6);
        if (gk === 'wolf') {
          guardians.push(spawnQuaterniusUnit(wolfGltf.scene, wolfGltf.animations, gx, gz, 0.42, undefined, false, 0.95, 58, 44, true));
        } else {
          guardians.push(spawnMixamoUnit(mobGltfMap[gk].scene, gx, gz, ['idle', 'idle_ready'], 1.0, true, 58, 44, 1.0, true));
        }
      }
      this.blightedLairs.push({ def: lair, activeGroup, smokePoints, smokeOffsets, glowMat, guardians });
    }

    // 8 Peaceful Z1 Wildlife
    for (const w of this.state.map.wildlife) {
      const src = w.kind === 'stag' ? stagGltf : foxGltf;
      const sc = w.kind === 'stag' ? 0.38 : 0.28;
      const unit = spawnQuaterniusUnit(src.scene, src.animations, w.homeX, w.homeZ, sc, undefined, false, w.kind === 'stag' ? 1.0 : 0.65, 52, 42, true);
      this.wildlife.push({ def: w, unit, targetX: w.homeX, targetZ: w.homeZ, waitMs: 400 + Math.random() * 1400 });
    }

    this.worldReady = true;
    this.snapFormationImmediately();

    EventBus.emit('loading:progress', { loaded: this.assetsTotalCount || 90, total: this.assetsTotalCount || 90, done: true });
    console.log(`[Perf] 800x1120m 1K Diorama built in ${(performance.now() - startTimeMs).toFixed(0)} ms`);
    await yieldToFrame();
    if (!this.destroyed) {
      this.audio.markFirstInteractiveFrameRendered();
      const triggerPrewarm = () => {
        if (!this.destroyed && this.combatAssetPool) {
          prewarmCombatCache(this.renderer, this.combatAssetPool);
        }
      };
      const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void };
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(triggerPrewarm, { timeout: 900 });
      } else {
        window.setTimeout(triggerPrewarm, 350);
      }
    }
  }

  private buildCompositeCart(): void {
    this.cartRoot = new THREE.Group();
    this.cartWheelAngle = 0;

    const woodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x4d3422, roughness: 0.9, metalness: 0.06 }), this.fogCtrl.uniforms);
    const frameMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.12 }), this.fogCtrl.uniforms);

    const paintGeo = (geom: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
      const g = geom.index ? geom.toNonIndexed() : geom;
      const pos = g.getAttribute('position');
      const col = new THREE.Color(hex);
      const arr = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        arr[i * 3] = col.r;
        arr[i * 3 + 1] = col.g;
        arr[i * 3 + 2] = col.b;
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
      for (const k of Object.keys(g.attributes)) {
        if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
      }
      return g;
    };

    const hoodGeo = new THREE.CylinderGeometry(0.57, 0.57, 1.48, 12, 1, false, 0, Math.PI);
    hoodGeo.rotateZ(Math.PI / 2);
    hoodGeo.rotateY(Math.PI / 2);
    hoodGeo.translate(0, 0.88, -0.02);

    const frameParts: THREE.BufferGeometry[] = [
      paintGeo(new THREE.BoxGeometry(1.16, 0.14, 1.62).translate(0, 0.44, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.44, 1.62).translate(-0.54, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.44, 1.62).translate(0.54, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 6).rotateZ(Math.PI / 2).translate(0, 0.32, -0.48), 0x383d44),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 6).rotateZ(Math.PI / 2).translate(0, 0.32, 0.48), 0x383d44),
      paintGeo(hoodGeo, 0xc8bca6),
    ];
    const frameMesh = new THREE.Mesh(mergeGeometries(frameParts, false) ?? frameParts[0], frameMat);
    frameMesh.castShadow = false;
    this.cartRoot.add(frameMesh);

    const stripUv = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      const nonIdx = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(nonIdx.attributes)) {
        if (k !== 'position' && k !== 'normal') nonIdx.deleteAttribute(k);
      }
      return nonIdx;
    };
    const wheelParts: THREE.BufferGeometry[] = [
      stripUv(new THREE.TorusGeometry(0.30, 0.048, 6, 14).rotateY(Math.PI / 2)),
    ];
    for (let s = 0; s < 3; s++) {
      wheelParts.push(stripUv(new THREE.BoxGeometry(0.04, 0.58, 0.04).rotateX((s * Math.PI) / 3)));
    }
    const wheelGeo = mergeGeometries(wheelParts, false) ?? wheelParts[0];
    this.cartWheelsInst = new THREE.InstancedMesh(wheelGeo, woodMat, 4);
    this.cartWheelsInst.castShadow = false;
    this.cartWheelsInst.frustumCulled = false;
    this.updateCartWheelMatrices();
    this.cartRoot.add(this.cartWheelsInst);

    const cPt = this.sampleBreadcrumbByDist(this.getCartDist());
    const cy0 = this.state.map.getWalkableHeight(cPt.x, cPt.z);
    this.cartRoot.position.set(cPt.x, cy0, cPt.z);
    this.scene.add(this.cartRoot);
    this.cartShadowIdx = this.allocContactShadow(cPt.x, cy0, cPt.z, 1.65, true);

    const shaftGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 6);
    this.cartShaftsInst = new THREE.InstancedMesh(shaftGeo, woodMat, 2);
    this.cartShaftsInst.castShadow = false;
    this.cartShaftsInst.frustumCulled = false;
    this.scene.add(this.cartShaftsInst);
  }

  private updateCartWheelMatrices(): void {
    const coords: Array<[number, number]> = [
      [-0.68, -0.48],
      [0.68, -0.48],
      [-0.68, 0.48],
      [0.68, 0.48],
    ];
    for (let i = 0; i < 4; i++) {
      this._cartDummy.position.set(coords[i][0], 0.32, coords[i][1]);
      this._cartDummy.rotation.set(this.cartWheelAngle, 0, 0);
      this._cartDummy.scale.set(1, 1, 1);
      this._cartDummy.updateMatrix();
      this.cartWheelsInst.setMatrixAt(i, this._cartDummy.matrix);
    }
    this.cartWheelsInst.instanceMatrix.needsUpdate = true;
  }

  private sampleBreadcrumbByDist(followDistM: number): WorldPoint {
    if (this.breadcrumbs.length === 0) return { x: this.state.partyX, z: this.state.partyZ };
    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    const liveStep = Math.hypot(this.state.partyX - last.x, this.state.partyZ - last.z);
    const effectiveTotal = this.totalArcLen + liveStep;
    const targetArc = effectiveTotal - followDistM;
    if (targetArc <= this.breadcrumbs[0].arcLen) {
      return { x: this.breadcrumbs[0].x, z: this.breadcrumbs[0].z };
    }
    if (targetArc >= last.arcLen) {
      if (liveStep <= 0.0001) return { x: this.state.partyX, z: this.state.partyZ };
      const tTail = Math.max(0, Math.min(1, (targetArc - last.arcLen) / liveStep));
      return {
        x: last.x + (this.state.partyX - last.x) * tTail,
        z: last.z + (this.state.partyZ - last.z) * tTail,
      };
    }
    let lo = 0;
    let hi = this.breadcrumbs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.breadcrumbs[mid].arcLen <= targetArc) lo = mid;
      else hi = mid;
    }
    const a = this.breadcrumbs[lo];
    const b = this.breadcrumbs[hi];
    const span = Math.max(0.0001, b.arcLen - a.arcLen);
    const t = Math.max(0, Math.min(1, (targetArc - a.arcLen) / span));
    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
    };
  }

  private pushBreadcrumb(x: number, z: number): void {
    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    if (!last) {
      this.breadcrumbs.push({ x, z, arcLen: 0 });
      this.totalArcLen = 0;
      return;
    }
    const step = Math.hypot(x - last.x, z - last.z);
    if (step >= 0.25) {
      this.totalArcLen += step;
      this.breadcrumbs.push({ x, z, arcLen: this.totalArcLen });
      if (this.breadcrumbs.length > 260) this.breadcrumbs.shift();
    }
  }

  private setUnitMode(unit: AnimatedUnit, mode: 'idle' | 'walk' | 'run', immediate = false): void {
    const targetAction =
      mode === 'run'
        ? unit.runAction ?? unit.walkAction ?? unit.idleAction
        : mode === 'walk'
          ? unit.walkAction ?? unit.idleAction
          : unit.idleAction;
    if (!targetAction) return;

    if (!immediate && unit.activeMode === mode && targetAction.isRunning() && targetAction.getEffectiveWeight() > 0.9) {
      return;
    }

    const prevAction =
      unit.activeMode === 'run'
        ? unit.runAction ?? unit.walkAction
        : unit.activeMode === 'walk'
          ? unit.walkAction
          : unit.idleAction;
    unit.activeMode = mode;

    const allActions = [unit.idleAction, unit.walkAction, unit.runAction];
    if (immediate) {
      for (const act of allActions) {
        if (!act || act === targetAction) continue;
        act.stop();
      }
      targetAction.stopFading();
      targetAction.enabled = true;
      targetAction.paused = false;
      targetAction.setEffectiveTimeScale(1);
      targetAction.setEffectiveWeight(1);
      if (!targetAction.isRunning()) targetAction.play();
      unit.mixer.update(0.05);
      return;
    }

    targetAction.stopFading();
    targetAction.enabled = true;
    targetAction.paused = false;
    targetAction.setEffectiveTimeScale(1);
    targetAction.setEffectiveWeight(1);
    if (!targetAction.isRunning()) targetAction.play();

    if (prevAction && prevAction !== targetAction && prevAction.isRunning()) {
      prevAction.crossFadeTo(targetAction, 0.16, false);
    } else {
      for (const act of allActions) {
        if (act && act !== targetAction) act.stop();
      }
    }
  }

  private enforceValidPoseWeight(unit: AnimatedUnit): void {
    const acts = [unit.idleAction, unit.walkAction, unit.runAction];
    let weightSum = 0;
    for (const act of acts) {
      if (act && act.enabled && act.isRunning()) {
        weightSum += act.getEffectiveWeight();
      }
    }
    if (weightSum < 0.75) {
      const fallback =
        unit.activeMode === 'run'
          ? unit.runAction ?? unit.walkAction ?? unit.idleAction
          : unit.activeMode === 'walk'
            ? unit.walkAction ?? unit.idleAction
            : unit.idleAction;
      if (fallback) {
        for (const act of acts) {
          if (act && act !== fallback) act.stop();
        }
        fallback.stopFading();
        fallback.enabled = true;
        fallback.paused = false;
        fallback.setEffectiveTimeScale(1);
        fallback.setEffectiveWeight(1);
        fallback.play();
        unit.mixer.update(0.016);
      }
    }
  }

  private syncTransport(): void {
    if (this.donkeyUnit && this.cartRoot) {
      const showDonkey = this.state.transport === 'mule' || this.state.transport === 'cart';
      const showCart = this.state.transport === 'cart';
      this.donkeyUnit.root.visible = showDonkey;
      const dp = this.donkeyUnit.root.position;
      this.setContactShadow(this.donkeyUnit.shadowIdx, dp.x, dp.y, dp.z, this.donkeyUnit.shadowScale, showDonkey);
      this.cartRoot.visible = showCart;
      const cp = this.cartRoot.position;
      this.setContactShadow(this.cartShadowIdx, cp.x, cp.y, cp.z, 1.65, showCart);
      this.cartShaftsInst.visible = showCart;
    }
  }

  private bindEvents(): void {
    const onResize = () => {
      const w = this.parentEl.clientWidth || window.innerWidth || 1280;
      const h = this.parentEl.clientHeight || window.innerHeight || 720;
      const pr = computeViewportPixelRatio(this.state.gfxQuality, w, h);
      this.renderer.setPixelRatio(pr);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this.highComposer) {
        this.highComposer.setPixelRatio(pr);
        this.highComposer.setSize(w, h);
      }
      if (this.highBloomPass) {
        this.highBloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
      this.activeCombatScene?.onResize(w, h);
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onResize);

    const onKeyDown = (e: KeyboardEvent) => {
      if (this.activeCombatScene) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetEl.tagName)) return;
      if (this.state.isCutsceneActive || this.state.isModalOpen) return;

      const k = e.key.toLowerCase();
      this.keysDown.add(k);
      if (e.shiftKey) this.keysDown.add('shift');
      const qaAllowed = isQaHotkeyAllowed(false, e);
      if (k === 'z' || k === 'home') {
        const twoPi = Math.PI * 2;
        this.cameraYaw = ((((this.cameraYaw + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
        this.targetCameraYaw = 0;
        this.targetZoomDist = DEFAULT_ZOOM_DIST;
        EventBus.emit('camera:yaw', this.cameraYaw);
      } else if (k === 't') {
        this.state.cycleTransport(e.shiftKey);
      } else if (k === 'g') {
        this.state.toggleGatekeepersDebug();
        this.syncDefeatedGatekeepers();
      } else if (k === 'n') {
        this.state.cycleTimeDebug();
        this.updateAtmosphereAndLights(0);
      } else if (qaAllowed && k === 'f4') {
        e.preventDefault();
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        const warpX = WEST_BRIDGE_POS.x + 1.5;
        const warpZ = WEST_BRIDGE_POS.z + 10.5;
        this.state.partyX = warpX;
        this.state.partyZ = warpZ;
        this.fogCtrl.revealAt(WEST_BRIDGE_POS.x, WEST_BRIDGE_POS.z, Math.max(38, this.state.getSightRadiusM()), true);
        this.fogCtrl.revealAt(warpX, warpZ, Math.max(38, this.state.getSightRadiusM()), true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped to Zone 1 Intact Bridge overlook',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f5') {
        e.preventDefault();
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        this.state.partyX = START_POS.x;
        this.state.partyZ = START_POS.z;
        this.fogCtrl.revealAt(START_POS.x, START_POS.z, Math.max(28, this.state.getSightRadiusM()), true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped to Ashenford Gate',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f6') {
        e.preventDefault();
        const pipDef = RECRUIT_DEFS.pip;
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        this.state.partyX = pipDef.worldX;
        this.state.partyZ = pipDef.worldZ + 4.8;
        this.fogCtrl.revealAt(pipDef.worldX, pipDef.worldZ, Math.max(24, this.state.getSightRadiusM()), true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped beside Pip (Zone 1 Watchtower) — press [Space] or click Pip',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f7') {
        e.preventDefault();
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        const warpX = BROKEN_BRIDGE_POS.x;
        const warpZ = BROKEN_BRIDGE_POS.z + 8.5;
        this.state.partyX = warpX;
        this.state.partyZ = warpZ;
        this.fogCtrl.revealAt(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z, Math.max(40, this.state.getSightRadiusM()), true);
        this.fogCtrl.revealAt(warpX, warpZ, Math.max(40, this.state.getSightRadiusM()), true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped to Broken 2-Arch Bridge overlook (Zone 1)',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f8') {
        e.preventDefault();
        const tamsinDef = RECRUIT_DEFS.tamsin;
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        this.state.partyX = tamsinDef.worldX;
        this.state.partyZ = tamsinDef.worldZ + 4.8;
        this.fogCtrl.revealAt(tamsinDef.worldX, tamsinDef.worldZ, Math.max(46, this.state.getSightRadiusM()), true);
        this.fogCtrl.revealAt(SWAMP_BASIN_CENTER.x, SWAMP_BASIN_CENTER.z, Math.max(46, this.state.getSightRadiusM()), true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped beside Tamsin (Zone 2 Sunken Outpost) — press [Space] or click Tamsin',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f9') {
        e.preventDefault();
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        const warpX = BOSS_CRATER_POS.x - 24.0;
        const warpZ = BOSS_CRATER_POS.z + 21.0;
        const wy = this.state.map.getWalkableHeight(warpX, warpZ);
        this.state.partyX = warpX;
        this.state.partyZ = warpZ;
        this.heroUnit.root.position.set(warpX, wy, warpZ);
        this.setContactShadow(this.heroUnit.shadowIdx, warpX, wy, warpZ, this.heroUnit.shadowScale, true);
        this.encounterCooldownMs = 0;
        this.fogCtrl.revealAt(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z, 45, true);
        this.fogCtrl.revealAt(warpX, warpZ, 45, true);
        this.snapFormationImmediately();
        EventBus.emit('state:changed', undefined);
        EventBus.emit('toast:show', {
          text: 'QA: Warped beside North Boss Crater — step north-east to engage The Hollowed Progenitor',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f10') {
        e.preventDefault();
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        this.state.isDefeatRecovery = false;
        this.state.finalBossDefeated = true;
        this.state.carryingBlightCore = true;
        this.state.campaignCompleted = false;
        this.state.campaignFailed = false;
        this.state.endingTier = null;
        this.state.gatekeepersDefeated = { z1: true, z2: true };
        this.state.pursuitClearedIds.clear();
        if (this.state.inventory.countItem('blight_core') === 0) {
          this.state.inventory.addBlightCoreWithPriority(this.state.leadLinedPartitionInstalled);
        }
        const warpX = GATE_POS.x;
        const warpZ = GATE_POS.z - 32;
        const wy = this.state.map.getWalkableHeight(warpX, warpZ);
        this.state.partyX = warpX;
        this.state.partyZ = warpZ;
        this.heroUnit?.root.position.set(warpX, wy, warpZ);
        if (this.heroUnit) {
          this.setContactShadow(this.heroUnit.shadowIdx, warpX, wy, warpZ, this.heroUnit.shadowScale, true);
        }
        this.encounterCooldownMs = 0;
        this.fogCtrl.revealAt(warpX, warpZ, 55, true);
        this.fogCtrl.revealAt(GATE_POS.x, GATE_POS.z, 55, true);
        this.audio.enableHomewardPreviewUntilGate();
        this.snapFormationImmediately();
        this.state.syncInventoryChanges();
        EventBus.emit('toast:show', {
          text: 'QA: Homeward March active (32m north of Ashenford Gate) — march south to deliver Blight Core',
          tone: 'amber',
        });
      } else if (qaAllowed && k === 'f11') {
        e.preventDefault();
        this.state.cycleTimeDebug();
        this.fogCtrl.uniforms.uDayFactor.value = this.state.time.getDayFactor();
        this.fogCtrl.uniforms.uVisionRadius.value = this.state.getSightRadiusM();
        this.updateAtmosphereAndLights(0);
      } else if (
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        e.altKey &&
        k === 'p'
      ) {
        e.preventDefault();
        if (this.state.gfxQuality === 'high') {
          if (this.highPostEnabled && this.highBloomEnabled) {
            this.highBloomEnabled = false;
            this.highVignetteEnabled = false;
            if (this.highBloomPass) this.highBloomPass.enabled = false;
            if (this.highGradePass) this.highGradePass.enabled = false;
          } else if (this.highPostEnabled) {
            this.highPostEnabled = false;
            this.disposeHighPostComposer();
          } else {
            this.highPostEnabled = true;
            this.highBloomEnabled = true;
            this.highVignetteEnabled = true;
            this.initHighPostComposer();
          }
          this.renderOverworldFrame();
          this.fpsEmitAccumMs = 999;
          this.trackFps(16.6);
          const readout = document.getElementById('bb-qa-readout');
          if (readout) {
            readout.textContent = JSON.stringify({
              postMode: !this.highPostEnabled ? 'direct_render' : this.highBloomEnabled ? 'composer_bloom' : 'composer_clean_output',
              highPostEnabled: this.highPostEnabled,
              highBloomEnabled: this.highBloomEnabled,
              highVignetteEnabled: this.highVignetteEnabled,
              composerActive: Boolean(this.highComposer),
              drawCalls: this.lastSceneCalls || this.renderer.info.render.calls,
              triangles: this.lastSceneTriangles || this.renderer.info.render.triangles,
            });
          }
        }
      } else if (
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        (e.key === ']' || e.key === '[')
      ) {
        e.preventDefault();
        const presets = (window as unknown as Record<string, unknown>).__BB_QA_PRESETS__ as
          | Array<{ name: string; x: number; z: number; timeHours: number; yaw: number; zoom: number; gfx: 'high' | 'low' }>
          | undefined;
        const shotFn = (window as unknown as Record<string, unknown>).__BB_QA_SHOT__ as
          | ((x: number, z: number, opts?: Record<string, unknown>) => Record<string, unknown>)
          | undefined;
        if (presets && shotFn) {
          const curIdx = ((window as unknown as { __BB_QA_IDX__?: number }).__BB_QA_IDX__ ?? -1);
          const nextIdx = e.key === ']'
            ? (curIdx + 1) % presets.length
            : (curIdx - 1 + presets.length) % presets.length;
          (window as unknown as { __BB_QA_IDX__?: number }).__BB_QA_IDX__ = nextIdx;
          const p = presets[nextIdx];
          const tel = shotFn(p.x, p.z, { sceneId: p.name, timeHours: p.timeHours, yaw: p.yaw, zoom: p.zoom, gfx: p.gfx });
          const readout = document.getElementById('bb-qa-readout');
          if (readout) {
            readout.textContent = JSON.stringify({ shot: p.name, idx: nextIdx + 1, ...tel });
          }
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.key.toLowerCase());
      if (!e.shiftKey) this.keysDown.delete('shift');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const dom = this.renderer.domElement;
    const onWheel = (e: WheelEvent) => {
      if (this.activeCombatScene || this.state.isModalOpen) return;
      e.preventDefault();
      this.targetZoomDist = Math.max(MIN_ZOOM_DIST, Math.min(MAX_ZOOM_DIST, this.targetZoomDist + e.deltaY * 0.035));
    };
    dom.addEventListener('wheel', onWheel, { passive: false });

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    dom.addEventListener('contextmenu', onContextMenu);

    const onPointerMove = (e: PointerEvent) => {
      if (this.activeCombatScene || this.state.isModalOpen || this.isRightDragging) return;
      const now = performance.now();
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (now - this.lastHoverTimeMs >= 75 && !this.heroMoving && this.keysDown.size === 0) {
        this.lastHoverTimeMs = now;
        this.emitHoverAtPointer(e.clientX, e.clientY);
      }
      if (this.isPointerDown && now - this.lastPathTimeMs >= 150) {
        this.lastPathTimeMs = now;
        this.pathToPointer();
      }
    };
    const onWindowPointerMove = (e: PointerEvent) => {
      if (this.activeCombatScene || this.state.isModalOpen || !this.isRightDragging) return;
      if (!this.rmbDragged && Math.hypot(e.clientX - this.rmbStartX, e.clientY - this.rmbStartY) > 5) {
        this.rmbDragged = true;
      }
      if (this.rmbDragged) {
        const dx = e.clientX - this.rmbPrevX;
        this.targetCameraYaw -= dx * 0.0065;
      }
      this.rmbPrevX = e.clientX;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (this.activeCombatScene || this.state.isModalOpen) return;
      if (e.button === 2) {
        this.isRightDragging = true;
        this.rmbStartX = e.clientX;
        this.rmbStartY = e.clientY;
        this.rmbPrevX = e.clientX;
        this.rmbDragged = false;
        return;
      }
      if (e.button !== 0) return;
      this.isPointerDown = true;
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.lastPathTimeMs = performance.now();
      this.pathToPointer();
    };
    const releasePointer = () => {
      this.isPointerDown = false;
      this.isRightDragging = false;
      this.rmbDragged = false;
    };
    const onPointerLeave = () => {
      this.isPointerDown = false;
      EventBus.emit('world:leave', undefined);
    };

    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    window.addEventListener('blur', releasePointer);

    this.unsubs.push(
      () => window.removeEventListener('resize', onResize),
      () => document.removeEventListener('fullscreenchange', onResize),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => dom.removeEventListener('wheel', onWheel),
      () => dom.removeEventListener('contextmenu', onContextMenu),
      () => dom.removeEventListener('pointermove', onPointerMove),
      () => dom.removeEventListener('pointerdown', onPointerDown),
      () => dom.removeEventListener('pointerleave', onPointerLeave),
      () => window.removeEventListener('pointermove', onWindowPointerMove),
      () => window.removeEventListener('pointerup', releasePointer),
      () => window.removeEventListener('pointercancel', releasePointer),
      () => window.removeEventListener('blur', releasePointer),
      EventBus.on('state:changed', () => this.syncTransport()),
      EventBus.on('game:paused', (paused) => {
        if (paused) {
          this.keysDown.clear();
          this.isPointerDown = false;
          this.isRightDragging = false;
          this.rmbDragged = false;
        }
      }),
      EventBus.on('gfx:changed', (q) => this.applyGfxQuality(q, false)),
      EventBus.on('camera:reset-north', () => {
        const twoPi = Math.PI * 2;
        this.cameraYaw = ((((this.cameraYaw + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
        this.targetCameraYaw = 0;
        this.targetZoomDist = DEFAULT_ZOOM_DIST;
      }),
      EventBus.on('interact:trigger', () => {
        if (this.activeCombatScene) return;
        if (
          this.state.canTriggerCoreDelivery() &&
          (this.state.isInsideAshenford() ||
            Math.hypot(this.state.partyX - GATE_POS.x, this.state.partyZ - GATE_POS.z) <= 22)
        ) {
          this.triggerCampaignDelivery();
          return;
        }
        if (this.state.isInsideAshenford()) {
          let bestId: VillageFacilityId = 'blacksmith';
          let bestD = Infinity;
          for (const fac of ASHENFORD_FACILITIES) {
            const d = Math.hypot(this.state.partyX - fac.cx, this.state.partyZ - fac.cz);
            if (d < bestD) {
              bestD = d;
              bestId = fac.id;
            }
          }
          EventBus.emit('village:open', bestD <= 18 ? bestId : 'blacksmith');
          return;
        }
        for (const rid of RECRUIT_IDS) {
          if (this.state.isRecruited(rid)) continue;
          const def = RECRUIT_DEFS[rid];
          if (Math.hypot(this.state.partyX - def.worldX, this.state.partyZ - def.worldZ) <= 8.5) {
            this.activeWaypoints = [];
            this.pendingRecruitClick = null;
            EventBus.emit('recruit:open', { recruitId: rid });
            return;
          }
        }
        if (this.state.lootNearbyPoiOrSalvage()) {
          for (const pm of this.poiMarkers) pm.beacon.visible = !pm.poi.looted;
          for (const cache of this.state.map.salvageCaches) {
            if (cache.looted) {
              const m = this.salvageMeshes.get(cache.id);
              if (m) m.visible = false;
            }
          }
        }
      }),
      EventBus.on('camp:open', () => {
        this.isCampModalOpen = true;
      }),
      EventBus.on('camp:close', () => {
        this.isCampModalOpen = false;
        this.barkSystem.resetPerBarkCooldowns();
      }),
      EventBus.on('party:recruited', () => {
        this.syncPartyFollowers();
        this.syncRecruitNpcs();
        if (this.worldReady) {
          this.snapFormationImmediately();
        }
      }),
      EventBus.on('village:upgraded', () => {
        this.syncVillageVisuals();
        EventBus.emit('combat:sfx', 'vp_hold');
        EventBus.emit('save:request', 'Village Upgrade');
      }),
      EventBus.on('camp:ambush-start', ({ zone, surprised }) => {
        const squad = buildEnemySquadForEncounter(zone, 'stalker');
        this.encounterCooldownMs = 0;
        this.enterCombat({
          zone,
          riskTier: 'stalker',
          encounterTitle: `Night Camp Ambush (${squad.title})`,
          enemies: squad.members,
          surprised,
          isNight: true,
        });
      }),
      EventBus.on('combat:scout-decision', ({ engage }) => {
        this.state.setModalOpen(false, false);
        const gk = this.pendingGatekeeperPatrol;
        this.pendingGatekeeperPatrol = null;
        if (!gk) return;
        const isFinalBoss = gk.def.isBoss && !gk.def.isGatekeeper;
        if (!engage) {
          this.encounterCooldownMs = 3000;
          const pushX = isFinalBoss ? gk.def.homeX - 13.5 : gk.def.homeX;
          const pushZ = isFinalBoss ? gk.def.homeZ + 13.5 : gk.def.homeZ + 15.5;
          const py = this.state.map.getWalkableHeight(pushX, pushZ);
          this.state.partyX = pushX;
          this.state.partyZ = pushZ;
          this.heroUnit.root.position.set(pushX, py, pushZ);
          this.setContactShadow(this.heroUnit.shadowIdx, pushX, py, pushZ, this.heroUnit.shadowScale, true);
          this.snapFormationImmediately();
          EventBus.emit('toast:show', { text: `Fell back from ${gk.def.name} to regroup.`, tone: 'info' });
          return;
        }
        if (isFinalBoss) {
          const squad = buildEnemySquadForEncounter(3, 'final_boss');
          this.enterCombat({
            zone: 3,
            riskTier: 'final_boss',
            encounterTitle: squad.title,
            isFinalBoss: true,
            enemies: squad.members,
          });
          return;
        }
        const squad = buildEnemySquadForEncounter(gk.def.zone, 'gatekeeper', gk.def.isGatekeeper);
        this.enterCombat({
          zone: gk.def.zone,
          riskTier: 'gatekeeper',
          encounterTitle: squad.title,
          gatekeeperId: gk.def.isGatekeeper,
          enemies: squad.members,
        });
      }),
      EventBus.on('bark:clear', () => {
        this.audio.stopCharacterBark();
        this.barkSystem.clearActive(performance.now());
        this.lastBarkProjKey = '';
      }),
      EventBus.on('game:paused', (paused) => {
        if (!paused) return;
        this.barkSystem.setSuppressed(true, performance.now());
        this.audio.stopCharacterBark();
        this.lastBarkProjKey = '';
        EventBus.emit('bark:clear', undefined);
      }),
      EventBus.on('story:cutscene-state', (active) => {
        if (!active) return;
        this.barkSystem.setSuppressed(true, performance.now());
        this.audio.stopCharacterBark();
        this.lastBarkProjKey = '';
        EventBus.emit('bark:clear', undefined);
      })
    );

    if (
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ) {
      // Strictly bound to production 45deg Overworld camera presets (8 High + 4 Low comparison shots)
      const QA_SHOT_PRESETS = [
        { name: '57A2_01_broken_bridge_water', x: BROKEN_BRIDGE_POS.x, z: BROKEN_BRIDGE_POS.z + 4.5, timeHours: 10.5, yaw: 0.55, zoom: 29, gfx: 'high' as const },
        { name: '57A2_02_gatekeeper_1_natural', x: CHOKEPOINT_1_POS.x, z: CHOKEPOINT_1_POS.z + 5.0, timeHours: 10.5, yaw: 0.14, zoom: 35, gfx: 'high' as const },
        { name: '57A2_03_gatekeeper_2_natural', x: CHOKEPOINT_2_POS.x, z: CHOKEPOINT_2_POS.z + 5.0, timeHours: 10.5, yaw: -0.14, zoom: 35, gfx: 'high' as const },
        { name: '57A2_04_blight_lair_z1', x: 340, z: 820, timeHours: 10.5, yaw: 0.25, zoom: 28, gfx: 'high' as const },
        { name: '57A2_05_blight_lair_z2', x: 225, z: 525, timeHours: 10.5, yaw: 0.22, zoom: 29, gfx: 'high' as const },
        { name: '57A2_06_sunken_outpost_day', x: 461.5, z: 547.2, timeHours: 10.5, yaw: -0.32, zoom: 36, gfx: 'high' as const },
        { name: '57A2_07_sunken_outpost_night', x: 461.5, z: 547.2, timeHours: 22.5, yaw: -0.32, zoom: 36, gfx: 'high' as const },
        { name: '57A2_08_ashenford_gate_45deg_check', x: 400, z: 976, timeHours: 10.5, yaw: 0.0, zoom: 36, gfx: 'high' as const },
        { name: '57A2_LOW_01_broken_bridge', x: BROKEN_BRIDGE_POS.x, z: BROKEN_BRIDGE_POS.z + 4.5, timeHours: 10.5, yaw: 0.55, zoom: 29, gfx: 'low' as const },
        { name: '57A2_LOW_02_gatekeeper_1', x: CHOKEPOINT_1_POS.x, z: CHOKEPOINT_1_POS.z + 5.0, timeHours: 10.5, yaw: 0.14, zoom: 35, gfx: 'low' as const },
        { name: '57A2_LOW_05_blight_lair_z2', x: 225, z: 525, timeHours: 10.5, yaw: 0.22, zoom: 29, gfx: 'low' as const },
        { name: '57A2_LOW_07_sunken_outpost_night', x: 461.5, z: 547.2, timeHours: 22.5, yaw: -0.32, zoom: 36, gfx: 'low' as const },
      ];
      (window as unknown as Record<string, unknown>).__BB_QA_PRESETS__ = QA_SHOT_PRESETS;
      (window as unknown as Record<string, unknown>).__BB_QA_IDX__ = -1;

      const readoutEl = document.createElement('div');
      readoutEl.id = 'bb-qa-readout';
      readoutEl.style.cssText =
        'position:fixed;left:50%;bottom:74px;transform:translateX(-50%);z-index:9999;background:rgba(12,14,18,0.86);color:#e7d5a8;font:11px/1.35 monospace;padding:4px 9px;border:1px solid rgba(196,154,84,0.45);border-radius:4px;pointer-events:none;white-space:nowrap;';
      readoutEl.textContent = 'QA Cycler Ready: press ]';
      document.body.appendChild(readoutEl);

      const syncReadoutVis = () => {
        readoutEl.style.display = document.body.classList.contains('qa-no-hud') ? 'none' : 'block';
      };
      syncReadoutVis();
      const bodyObserver = new MutationObserver(syncReadoutVis);
      bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      this.unsubs.push(() => {
        bodyObserver.disconnect();
        readoutEl.remove();
        delete (window as unknown as Record<string, unknown>).__BB_QA_PRESETS__;
        delete (window as unknown as Record<string, unknown>).__BB_QA_IDX__;
        delete (window as unknown as Record<string, unknown>).__BB_POST_CTRL__;
      });

      (window as unknown as Record<string, unknown>).__BB_POST_CTRL__ = {
        setBloom: (enabled: boolean) => {
          this.highBloomEnabled = enabled;
          if (this.highBloomPass) this.highBloomPass.enabled = enabled;
          this.renderOverworldFrame();
        },
        setVignette: (enabled: boolean) => {
          this.highVignetteEnabled = enabled;
          if (this.highGradePass) this.highGradePass.enabled = enabled;
          this.renderOverworldFrame();
        },
        setPost: (enabled: boolean) => {
          this.highPostEnabled = enabled;
          if (enabled && this.state.gfxQuality === 'high') this.initHighPostComposer();
          else this.disposeHighPostComposer();
          this.renderOverworldFrame();
        },
      };

      (window as unknown as Record<string, unknown>).__BB_QA_SHOT__ = (
        x: number,
        z: number,
        opts?: { sceneId?: string; timeHours?: number; yaw?: number; zoom?: number; revealRadius?: number; gfx?: 'high' | 'low' }
      ) => {
        this.activeWaypoints = [];
        this.pendingRecruitClick = null;
        this.encounterCooldownMs = 60_000;
        if (opts?.gfx && opts.gfx !== this.state.gfxQuality) {
          this.state.gfxQuality = opts.gfx;
          this.applyGfxQuality(opts.gfx, false);
          EventBus.emit('gfx:changed', opts.gfx);
        }
        if (typeof opts?.timeHours === 'number') {
          this.state.time.timeHours = opts.timeHours;
        }
        if (typeof opts?.yaw === 'number') {
          this.cameraYaw = opts.yaw;
          this.targetCameraYaw = opts.yaw;
        }
        if (typeof opts?.zoom === 'number') {
          this.zoomDist = Math.max(MIN_ZOOM_DIST, Math.min(MAX_ZOOM_DIST, opts.zoom));
          this.targetZoomDist = this.zoomDist;
        }
        this.state.partyX = x;
        this.state.partyZ = z;
        this.fogCtrl.revealAt(x, z, opts?.revealRadius ?? 78, true);
        this.snapFormationImmediately();
        this.camera.updateMatrixWorld(true);
        this.camera.getWorldDirection(this._vD);
        this.lastComputedPitchDeg = Number((Math.asin(-this._vD.y) * (180 / Math.PI)).toFixed(2));
        this.renderOverworldFrame();
        this.fpsEmitAccumMs = 999;
        this.trackFps(16.6);
        const tel = {
          sceneId: opts?.sceneId ?? 'custom',
          worldX: Number(x.toFixed(1)),
          worldZ: Number(z.toFixed(1)),
          actualPitchDeg: this.lastComputedPitchDeg,
          fov: this.camera.fov,
          near: this.camera.near,
          far: this.camera.far,
          zoom: Number(this.zoomDist.toFixed(1)),
          dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
          composerActive: Boolean(this.highComposer),
          highPostEnabled: this.highPostEnabled,
          highBloomEnabled: this.highBloomEnabled,
          gpuRenderer: this.gpuRendererLabel,
          ...((window as unknown as Record<string, Record<string, unknown>>).__BB_QA_TELEMETRY__ ?? {}),
        };
        (window as unknown as Record<string, unknown>).__BB_QA_TELEMETRY__ = tel;
        return tel;
      };
    }
  }

  private raycastTerrainAnalytical(): WorldPoint | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    let prevT = 8;
    let prevDiff =
      origin.y +
      direction.y * prevT -
      this.state.map.getWalkableHeight(origin.x + direction.x * prevT, origin.z + direction.z * prevT);

    for (let t = 9.5; t <= 260; t += 1.6) {
      const px = origin.x + direction.x * t;
      const pz = origin.z + direction.z * t;
      if (px < 0 || px > WORLD_WIDTH || pz < 0 || pz > WORLD_DEPTH) {
        prevT = t;
        continue;
      }
      const py = origin.y + direction.y * t;
      const diff = py - this.state.map.getWalkableHeight(px, pz);
      if (diff <= 0 && prevDiff > 0) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = origin.x + direction.x * mid;
          const mz = origin.z + direction.z * mid;
          if (origin.y + direction.y * mid > this.state.map.getWalkableHeight(mx, mz)) lo = mid;
          else hi = mid;
        }
        const ft = (lo + hi) * 0.5;
        return {
          x: Math.max(1, Math.min(WORLD_WIDTH - 1, origin.x + direction.x * ft)),
          z: Math.max(1, Math.min(WORLD_DEPTH - 1, origin.z + direction.z * ft)),
        };
      }
      prevT = t;
      prevDiff = diff;
    }
    return null;
  }

  private emitHoverAtPointer(screenX: number, screenY: number): void {
    const hit = this.raycastTerrainAnalytical();
    if (!hit) {
      EventBus.emit('world:leave', undefined);
      return;
    }

    const map = this.state.map;
    const terrain = map.terrainAt(hit.x, hit.z);
    const meta = TERRAIN_CATALOG[terrain];

    let poiName: string | undefined;
    for (const [rid, npc] of this.recruitNpcs) {
      if (this.state.isRecruited(rid) || !npc.unit.root.visible) continue;
      if (Math.hypot(hit.x - npc.def.worldX, hit.z - npc.def.worldZ) <= 3.8) {
        poiName = npc.def.hoverLabel;
        break;
      }
    }
    if (!poiName) {
      for (const sp of this.signpostAnchors) {
        if (Math.hypot(hit.x - sp.x, hit.z - sp.z) <= 4.5) {
          poiName = sp.label;
          break;
        }
      }
    }
    if (!poiName && Math.hypot(hit.x - CAPITAL_BARRICADE_POS.x, hit.z - CAPITAL_BARRICADE_POS.z) <= 5.5) {
      poiName = '← Valenhold Road (Blocked by Rockslide)';
    } else if (!poiName && (map.bridgeAt(hit.x, hit.z)?.broken || Math.hypot(hit.x - BROKEN_BRIDGE_POS.x, hit.z - BROKEN_BRIDGE_POS.z) <= 10.5)) {
      poiName = 'Broken Bridge (Emergency Timber Crossing)';
    } else if (!poiName) {
      for (const p of map.pois) {
        if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 7.5) {
          poiName = p.looted ? `${p.name} (Scavenged)` : p.name;
          break;
        }
      }
      if (!poiName) {
        for (const g of this.gateGuards) {
          if (Math.hypot(hit.x - g.position.x, hit.z - g.position.z) <= 2.6) {
            poiName = "Garrison Watchman (Capt. Serra's Holdouts)";
            break;
          }
        }
      }
      if (!poiName) {
        poiName = getAshenfordHoverLabel(hit.x, hit.z);
      }
      if (!poiName && map.isMountainHover(hit.x, hit.z)) {
        poiName = 'Impassable Mountain / Cliff';
      }
    }

    let patrolLabel: string | undefined;
    for (const p of this.patrols) {
      if (!p.unit.root.visible) continue;
      if (Math.hypot(hit.x - p.unit.root.position.x, hit.z - p.unit.root.position.z) <= (p.def.isBoss ? 3.8 : 2.5)) {
        patrolLabel = p.def.displayLabel;
        break;
      }
    }
    if (!patrolLabel) {
      for (const bl of this.blightedLairs) {
        if (Math.hypot(hit.x - bl.def.x, hit.z - bl.def.z) <= 5.5) {
          patrolLabel = this.state.clearedLairIds.has(bl.def.id)
            ? `${bl.def.name} (Cleared)`
            : `Blight Lair · Tier ${bl.def.zone} · 1.4× XP & Bonus Salvage`;
          break;
        }
      }
    }
    if (!patrolLabel) {
      for (const dp of this.dynamicPatrols) {
        if (!dp.unit.root.visible) continue;
        if (Math.hypot(hit.x - dp.unit.root.position.x, hit.z - dp.unit.root.position.z) <= 2.6) {
          patrolLabel = dp.rec.displayLabel;
          break;
        }
      }
    }

    const rates = computeTerrainRates(terrain, this.state.transport, this.state.getPartyClasses());
    const pathResult =
      !rates.allowed || map.isSolidAt(hit.x, hit.z, 0.25, this.state.gatekeepersDefeated)
        ? { reachable: false, blockedReason: poiName && terrain === 'village' ? poiName : (rates.reason ?? 'Blocked'), waypoints: [], totalDistanceM: 0, estimatedStam: 0, estimatedSust: 0, estimatedWheelDelta: 0 }
        : findWorldPath(map, { x: this.state.partyX, z: this.state.partyZ }, hit, this.state.transport, this.state.getPartyClasses(), this.state.gatekeepersDefeated);

    const inAshScar =
      !poiName &&
      hit.z < ZONE_2_MIN_Z &&
      terrain !== 'river' &&
      terrain !== 'wall' &&
      terrain !== 'bridge' &&
      terrain !== 'crater';

    EventBus.emit('world:hover', {
      worldX: hit.x,
      worldZ: hit.z,
      screenX,
      screenY,
      terrain,
      terrainLabel: poiName ? poiName : inAshScar ? 'Ash Scar · Scorched Ground' : meta.label,
      poiName: poiName && poiName.includes('(') ? undefined : poiName,
      patrolLabel,
      pathResult,
    });
  }

  private pathToPointer(): void {
    const hit = this.raycastTerrainAnalytical();
    if (!hit) return;

    this.pendingRecruitClick = null;
    for (const [rid, npc] of this.recruitNpcs) {
      if (this.state.isRecruited(rid) || !npc.unit.root.visible) continue;
      if (Math.hypot(hit.x - npc.def.worldX, hit.z - npc.def.worldZ) <= 3.8) {
        if (Math.hypot(this.state.partyX - npc.def.worldX, this.state.partyZ - npc.def.worldZ) <= 8.5) {
          this.activeWaypoints = [];
          EventBus.emit('recruit:open', { recruitId: rid });
          return;
        }
        this.pendingRecruitClick = rid;
        break;
      }
    }

    const map = this.state.map;
    if (Math.hypot(hit.x - CAPITAL_SIGNPOST_POS.x, hit.z - CAPITAL_SIGNPOST_POS.z) <= 5.5) {
      EventBus.emit('toast:show', {
        text: '← To Allied Capital (Cut Off): Supply line severed seven years ago after the northern front collapsed.',
        tone: 'amber',
      });
    } else {
      for (const p of map.pois) {
        if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 7.5) {
          EventBus.emit('toast:show', { text: `${p.name} — ${p.loreText}`, tone: 'amber' });
          break;
        }
      }
    }

    const res = findWorldPath(
      map,
      { x: this.state.partyX, z: this.state.partyZ },
      hit,
      this.state.transport,
      this.state.getPartyClasses(),
      this.state.gatekeepersDefeated
    );
    if (res.reachable && res.waypoints.length > 0) {
      this.activeWaypoints = res.waypoints;
      if (res.redirectedByGatekeeper === 'z1') {
        EventBus.emit('toast:show', { text: 'Heading to Chokepoint 1 approach (Mire-Tusk Sovereign guards the canyon)', tone: 'amber' });
      } else if (res.redirectedByGatekeeper === 'z2') {
        EventBus.emit('toast:show', { text: 'Heading to Chokepoint 2 approach (Cinder-Bound Warlord guards the canyon)', tone: 'amber' });
      }
    } else if (res.blockedReason) {
      EventBus.emit('toast:show', { text: `${res.blockedReason} — reroute around obstacles`, tone: 'blight' });
    }
  }

  private updateChunkVisibility(focusX: number, focusZ: number): void {
    const isHigh = this.state.gfxQuality === 'high';
    this.camera.getWorldDirection(this._camFwd);
    this._camFwd.y = 0;
    if (this._camFwd.lengthSq() < 1e-6) this._camFwd.set(0, 0, -1);
    this._camFwd.normalize();
    this._camRight.set(-this._camFwd.z, 0, this._camFwd.x);

    // Expanded North Chunk & Foliage Culling for 45° High tier vs lean Low legacy-laptop tier
    const terrFwd = isHigh ? 130 : 78;
    const terrBack = isHigh ? 44 : 26;
    const terrRight = isHigh ? 92 : 58;
    const lmFwd = isHigh ? 105 : 62;
    const lmBack = isHigh ? 42 : 24;
    const lmRight = isHigh ? 80 : 46;

    const folFwd = isHigh ? 76 : 30;
    const folBack = isHigh ? 26 : 12;
    const folRight = isHigh ? 62 : 24;
    const macroRad = isHigh ? 86 : 40;
    const decorRad = isHigh ? 62 : 18;

    for (let i = 0; i < this.terrainChunks.length; i++) {
      const c = this.terrainChunks[i];
      const cx = (c.minX + c.maxX) * 0.5;
      const cz = (c.minZ + c.maxZ) * 0.5;
      const halfSize = (c.maxX - c.minX) * 0.5;
      const dx = cx - focusX;
      const dz = cz - focusZ;
      const localForward = dx * this._camFwd.x + dz * this._camFwd.z;
      const localRight = dx * this._camRight.x + dz * this._camRight.z;
      const vis =
        localForward <= terrFwd + halfSize &&
        localForward >= -(terrBack + halfSize) &&
        Math.abs(localRight) <= terrRight + halfSize;
      if (c.obj.visible !== vis) c.obj.visible = vis;
    }

    for (let i = 0; i < this.cullableLandmarks.length; i++) {
      const lm = this.cullableLandmarks[i];
      const dx = lm.x - focusX;
      const dz = lm.z - focusZ;
      const localForward = dx * this._camFwd.x + dz * this._camFwd.z;
      const localRight = dx * this._camRight.x + dz * this._camRight.z;
      const exploredOk = !lm.requireExplored || this.fogCtrl.getExplored(lm.x, lm.z) >= 0.35;
      const inBounds =
        localForward <= lmFwd + 12 &&
        localForward >= -(lmBack + 12) &&
        Math.abs(localRight) <= lmRight + 12;
      const vis = exploredOk && inBounds && (!lm.extraCheck || lm.extraCheck());
      if (lm.obj.visible !== vis) lm.obj.visible = vis;
    }

    const ashenDist = Math.hypot(focusX - 400, focusZ - 995);
    if (this.villageGroup) {
      this.villageGroup.visible = focusZ >= 905 && ashenDist < (isHigh ? 114 : 96);
    }
    if (this.waterObj) {
      this.waterObj.mesh.visible = focusZ < 972;
    }
    if (this.riverStonesInst) {
      this.riverStonesInst.visible = focusZ < 972;
    }
    if (this.swampWaterObj) {
      this.swampWaterObj.mesh.visible = focusZ >= 380 && focusZ <= 720;
    }
    const inTown = this.state.isInsideAshenford(focusX, focusZ);
    if (this.biomeGroups) {
      this.biomeGroups.z1Town.visible = focusZ >= 895 && ashenDist < 118;
      this.biomeGroups.z1Wild.visible = focusZ >= 620 && !inTown && focusZ < 960;
      this.biomeGroups.z2.visible = focusZ >= 260 && focusZ <= 740;
      this.biomeGroups.z3.visible = focusZ <= 440;
    }

    const hideExteriorForest = inTown || focusZ >= 984;
    let visibleTrees = 0;
    for (let i = 0; i < this.natureMacroChunks.length; i++) {
      const mc = this.natureMacroChunks[i];
      const cx = (mc.minX + mc.maxX) * 0.5;
      const cz = (mc.minZ + mc.maxZ) * 0.5;
      const halfSize = (mc.maxX - mc.minX) * 0.5;
      const dx = cx - focusX;
      const dz = cz - focusZ;
      const localForward = dx * this._camFwd.x + dz * this._camFwd.z;
      const localRight = dx * this._camRight.x + dz * this._camRight.z;
      const maxMacroSq = (macroRad + halfSize) * (macroRad + halfSize);
      const vis =
        (!inTown || mc.minZ < 1000) &&
        (!hideExteriorForest || mc.maxZ <= 916) &&
        dx * dx + dz * dz <= maxMacroSq &&
        localForward <= folFwd + halfSize &&
        localForward >= -(folBack + halfSize) &&
        Math.abs(localRight) <= folRight + halfSize;
      if (mc.obj.visible !== vis) mc.obj.visible = vis;
      if (vis) {
        const decorVis = dx * dx + dz * dz <= (decorRad + halfSize) * (decorRad + halfSize);
        if (mc.decorGroup.visible !== decorVis) mc.decorGroup.visible = decorVis;
        for (let k = 0; k < mc.treePositions.length; k++) {
          const tp = mc.treePositions[k];
          const tdx = tp.x - focusX;
          const tdz = tp.z - focusZ;
          const tf = tdx * this._camFwd.x + tdz * this._camFwd.z;
          const tr = tdx * this._camRight.x + tdz * this._camRight.z;
          if (tf <= 95 && tf >= -48 && Math.abs(tr) <= 78) {
            visibleTrees++;
          }
        }
      }
    }
    this.lastActiveTreeCount = visibleTrees;
  }

  private readonly loop = (nowMs: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDeltaMs = Math.max(0.5, nowMs - this.prevTimeMs);
    this.prevTimeMs = nowMs;
    const dt = Math.min(rawDeltaMs, 50) / 1000;

    if (this.activeCombatScene) {
      this.audio.update(dt, 0, 'road', {
        isNight: this.state.time.isNight(),
        timeHours: this.state.time.timeHours,
        inAshenford: false,
      });
      this.activeCombatScene.animateFrame(rawDeltaMs);
      if (!this.worldReady) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.trackFps(rawDeltaMs);
      return;
    }

    if (!this.worldReady) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.trackFps(rawDeltaMs);
    if (this.state.isModalOpen) {
      if (this.barkSystem.setSuppressed(true, nowMs)) {
        this.audio.stopCharacterBark();
        this.lastBarkProjKey = '';
        EventBus.emit('bark:clear', undefined);
      }
      if (!this.state.isAudioSuspended) {
        this.audio.update(dt, 0, this.state.map.terrainAt(this.state.partyX, this.state.partyZ), {
          isNight: this.state.time.isNight(),
          timeHours: this.state.time.timeHours,
          inAshenford: this.state.isInsideAshenford(),
          campFireBoost: this.isCampModalOpen,
        });
      }
      if (this.biomeParticlesPoints) {
        this.biomeParticlesPoints.visible = !this.state.isCutsceneActive;
      }
      this.renderOverworldFrame();
      return;
    }

    this.encounterCooldownMs = Math.max(0, this.encounterCooldownMs - rawDeltaMs);
    this.dreadFlickerPhase += dt * 19.0;
    this.windUniforms.uWindTime.value += dt;
    const tSec = nowMs * 0.001;
    if (this.biomeParticlesPoints && this.biomeParticlesMat) {
      const showParticles = !this.state.isCutsceneActive && !this.activeCombatScene;
      this.biomeParticlesPoints.visible = showParticles;
      if (showParticles) {
        const pxNow = this.state.partyX;
        const pzNow = this.state.partyZ;
        const pyNow = this.state.map.getWalkableHeight(pxNow, pzNow);
        const bw = this.state.map.getBiomeWeights(pxNow, pzNow);
        this.biomeParticlesMat.uniforms.uTime.value = tSec;
        this.biomeParticlesMat.uniforms.uCenter.value.set(pxNow, pyNow + 4.5, pzNow);
        this.biomeParticlesMat.uniforms.uBiomeWeights.value.set(bw.z1, bw.z2, bw.z3);
        this.biomeParticlesMat.uniforms.uDayFactor.value = this.state.time.getDayFactor();
      }
    }
    this.waterObj.material.uniforms.uTime.value = tSec;
    if (this.swampWaterObj) {
      this.swampWaterObj.material.uniforms.uTime.value = tSec;
    }
    for (const pool of this.organicSinkPools) {
      pool.material.uniforms.uTime.value = tSec;
    }
    if (this.mistInst && this.state.partyZ >= 330) {
      const showMist = this.state.partyZ <= 975;
      this.mistInst.visible = showMist;
      if (showMist) {
        for (let i = 0; i < this.mistAnchors.length; i++) {
          const a = this.mistAnchors[i];
          this.mistDummy.position.set(
            a.x + Math.sin(tSec * a.speed + a.phase) * 1.4,
            a.y + Math.sin(tSec * 0.45 + a.phase) * 0.12,
            a.z + Math.cos(tSec * a.speed * 0.8 + a.phase) * 1.1
          );
          this.mistDummy.rotation.set(0.06, a.yaw + Math.sin(tSec * 0.1 + a.phase) * 0.08, 0);
          this.mistDummy.scale.set(a.sx, 1, a.sz);
          this.mistDummy.updateMatrix();
          this.mistInst.setMatrixAt(i, this.mistDummy.matrix);
        }
        this.mistInst.instanceMatrix.needsUpdate = true;
      }
    }

    const hideQaBeacons = typeof document !== 'undefined' && document.body.classList.contains('qa-no-hud');
    for (let i = 0; i < this.poiMarkers.length; i++) {
      const pm = this.poiMarkers[i];
      pm.beacon.visible = !hideQaBeacons && !pm.poi.looted;
      if (pm.beacon.visible) {
        const orb = pm.beacon.children[1];
        if (orb) orb.scale.setScalar(0.92 + Math.sin(nowMs * 0.0045 + i) * 0.14);
      }
    }
    if (this.craterEmberPoints && this.craterGroupRef?.visible) {
      const pos = this.craterEmberPoints.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const baseY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
      for (let k = 0; k < this.craterEmberOffsets.length / 3; k++) {
        this.craterEmberOffsets[k * 3 + 1] += dt * 0.45;
        if (this.craterEmberOffsets[k * 3 + 1] > 3.8) this.craterEmberOffsets[k * 3 + 1] = 0.2;
        arr[k * 3] = BOSS_CRATER_POS.x + this.craterEmberOffsets[k * 3] + Math.sin(nowMs * 0.0014 + k) * 0.25;
        arr[k * 3 + 1] = baseY + this.craterEmberOffsets[k * 3 + 1];
        arr[k * 3 + 2] = BOSS_CRATER_POS.z + this.craterEmberOffsets[k * 3 + 2];
      }
      pos.needsUpdate = true;
    }
    for (let i = 0; i < this.torchFlames.length; i++) {
      const f = this.torchFlames[i];
      f.scale.y = 0.88 + Math.sin(nowMs * 0.012 + i) * 0.16;
    }
    this.villageUpdateSmoke?.(dt);

    let movedM = 0;
    let curTerrain = this.state.map.terrainAt(this.state.partyX, this.state.partyZ);

    if (this.heroUnit && !this.state.isModalOpen) {
      const step = this.updateHeroMovement(dt);
      movedM = step.movedM;
      curTerrain = step.curTerrain;
      this.state.updateTime(dt, movedM > 0.002);
      if (
        this.state.canTriggerCoreDelivery() &&
        (this.state.isInsideAshenford() ||
          Math.hypot(this.state.partyX - GATE_POS.x, this.state.partyZ - GATE_POS.z) <= 18)
      ) {
        this.triggerCampaignDelivery();
        return;
      }
      this.updateFollowersAndCart(dt);
      this.updatePatrolsStalkersAndWildlife(dt);
    } else {
      this.state.updateTime(dt, false);
    }

    for (let i = 0; i < this.activeCaravanMixers.length; i++) {
      this.activeCaravanMixers[i].update(dt);
    }
    if (this.heroUnit) {
      this.enforceValidPoseWeight(this.heroUnit);
    }
    for (let i = 0; i < this.followers.length; i++) {
      this.enforceValidPoseWeight(this.followers[i].unit);
    }

    const px = this.state.partyX;
    const pz = this.state.partyZ;
    const isLow = this.state.gfxQuality === 'low';
    const sightRad = this.state.getSightRadiusM();
    for (let i = 0; i < this.cullableUnits.length; i++) {
      const cu = this.cullableUnits[i];
      if (cu.hidden || cu.root.userData.defeated === true) {
        if (cu.root.visible) {
          cu.root.visible = false;
          this.setContactShadow(cu.shadowIdx, 0, 0, 0, 0, false);
        }
        continue;
      }
      const dx = cu.root.position.x - px;
      const dz = cu.root.position.z - pz;
      const distSq = dx * dx + dz * dz;
      const isTown = this.townUnitRoots.has(cu.root);
      const visRadius = isTown
        ? (isLow ? Math.min(55, cu.visRadius) : cu.visRadius)
        : Math.min(sightRad, isLow ? Math.min(55, cu.visRadius) : cu.visRadius);
      const animRadius = isLow ? Math.min(42, cu.animRadius) : cu.animRadius;
      const isNightStalkerHidden = cu.root.userData.nightOnly === true && !this.state.time.isNight();
      const exploredOk = !cu.requireExplored || this.fogCtrl.getExplored(cu.root.position.x, cu.root.position.z) >= 0.35;
      const visible = !isNightStalkerHidden && exploredOk && distSq <= visRadius * visRadius;
      if (cu.root.visible !== visible) {
        cu.root.visible = visible;
        const p = cu.root.position;
        this.setContactShadow(cu.shadowIdx, p.x, p.y, p.z, cu.shadowScale, visible);
        if (cu.eyeMeshes) {
          for (const em of cu.eyeMeshes) em.visible = visible;
        }
      }
      if (visible && distSq <= animRadius * animRadius) {
        cu.mixer.update(dt);
      }
    }

    for (const [rid, npc] of this.recruitNpcs) {
      const showCamp = !this.state.isRecruited(rid) && !npc.cullEntry.hidden && npc.unit.root.visible;
      if (npc.campProp.visible !== showCamp) npc.campProp.visible = showCamp;
      if (showCamp && npc.emberMesh) {
        npc.emberMesh.scale.y = 0.84 + Math.sin(nowMs * 0.013 + (rid === 'pip' ? 0 : 2.1)) * 0.22;
      }
    }

    for (const wf of this.waystationFlames) {
      wf.mesh.visible = this.fogCtrl.getExplored(wf.x, wf.z) >= 0.35;
    }

    for (const bl of this.blightedLairs) {
      const cleared = this.state.clearedLairIds.has(bl.def.id);
      const distSq = (bl.def.x - px) * (bl.def.x - px) + (bl.def.z - pz) * (bl.def.z - pz);
      const vis = !cleared && this.fogCtrl.getExplored(bl.def.x, bl.def.z) >= 0.35 && distSq <= 105 * 105;
      if (bl.activeGroup.visible !== vis) bl.activeGroup.visible = vis;
      if (vis) {
        bl.glowMat.opacity = 0.56 + Math.sin(nowMs * 0.0032) * 0.22;
        const pos = bl.smokePoints.geometry.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        const baseY = this.state.map.getHeight(bl.def.x, bl.def.z);
        for (let k = 0; k < bl.smokeOffsets.length / 3; k++) {
          bl.smokeOffsets[k * 3 + 1] += dt * 0.52;
          if (bl.smokeOffsets[k * 3 + 1] > 3.6) bl.smokeOffsets[k * 3 + 1] = 0.25;
          arr[k * 3] = bl.def.x + bl.smokeOffsets[k * 3] + Math.sin(nowMs * 0.0015 + k) * 0.28;
          arr[k * 3 + 1] = baseY + bl.smokeOffsets[k * 3 + 1];
          arr[k * 3 + 2] = bl.def.z + bl.smokeOffsets[k * 3 + 2];
        }
        pos.needsUpdate = true;
      }
    }

    if (this.shadowDirty) {
      this.contactShadowsInst.instanceMatrix.needsUpdate = true;
      this.shadowDirty = false;
    }

    for (const tb of Object.values(this.trackBuckets)) {
      if (tb.dirty) {
        tb.inst.instanceMatrix.needsUpdate = true;
        tb.dirty = false;
      }
    }

    const focusX = this.clampFocusX(this.state.partyX);
    const focusZ = this.clampFocusZ(this.state.partyZ);
    this.updateChunkVisibility(focusX, focusZ);
    const dreadIntensity = this.updateAtmosphereAndLights(dt);
    this.updateProjectedFacilityBadges();

    const rInfo = this.state.map.riverInfoAt(px, pz);
    let minFireDist = 99;
    for (let i = 0; i < this.firePositions.length; i++) {
      const fp = this.firePositions[i];
      if (this.fogCtrl.getExplored(fp.x, fp.z) < 0.35) continue;
      const d = Math.hypot(fp.x - px, fp.z - pz);
      if (d < minFireDist) minFireDist = d;
    }

    this.audio.triggerDreadState(dreadIntensity);
    this.audio.update(dt, movedM, curTerrain, {
      isNight: this.state.time.isNight(),
      timeHours: this.state.time.timeHours,
      inAshenford: this.state.isInsideAshenford(px, pz),
      riverDist: rInfo.inRiver ? 0 : rInfo.bankDist,
      fireDist: minFireDist,
    });

    this.updateRoutePreview();
    this.updateCharacterBarks(dt, nowMs);
    this.renderOverworldFrame();
  };

  private isBarkSuppressed(): boolean {
    return Boolean(
      this.activeCombatScene ||
        this.audio.isTitleScreenActive() ||
        this.state.isCutsceneActive ||
        this.state.isModalOpen ||
        this.state.isInventoryOpen ||
        this.state.campaignFailed ||
        !this.worldReady
    );
  }

  public cancelOpeningGateBark(): void {
    if (this.openingGateBarkTimer !== null) {
      clearTimeout(this.openingGateBarkTimer);
      this.openingGateBarkTimer = null;
    }
  }

  public scheduleOpeningGateBark(delayMs = 1500): void {
    this.cancelOpeningGateBark();
    if (this.destroyed) return;
    this.openingGateBarkTimer = setTimeout(() => {
      this.openingGateBarkTimer = null;
      if (this.destroyed || this.isBarkSuppressed()) return;
      this.tryFireBark('gate_exit', performance.now());
    }, Math.max(0, delayMs));
  }

  private resolveSpeakerWorldPosition(role: SpecialistId): THREE.Vector3 | null {
    if (role === 'vanguard') {
      return this.heroUnit?.root.position ?? null;
    }
    const follower = this.followers.find((f) => f.specialistId === role && f.unit.root.visible);
    if (follower) {
      return follower.unit.root.position;
    }
    return this.heroUnit?.root.position ?? null;
  }

  private updateBarkProjection(force = false): void {
    const active = this.barkSystem.getActiveBark();
    if (!active) return;
    const pos = this.resolveSpeakerWorldPosition(active.bark.role);
    if (!pos) {
      if (force || this.lastBarkProjKey !== 'off') {
        this.lastBarkProjKey = 'off';
        EventBus.emit('bark:position', { visible: false, screenX: -200, screenY: -200 });
      }
      return;
    }

    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;
    this._barkProj.set(pos.x, pos.y + 2.35, pos.z).project(this.camera);
    const visible = this._barkProj.z >= -1 && this._barkProj.z <= 1;
    const sx = Math.round((this._barkProj.x * 0.5 + 0.5) * w);
    const sy = Math.round((-this._barkProj.y * 0.5 + 0.5) * h);
    const key = `${visible ? 1 : 0}:${sx},${sy}`;
    if (!force && key === this.lastBarkProjKey) return;
    this.lastBarkProjKey = key;
    EventBus.emit('bark:position', { visible, screenX: sx, screenY: sy });
  }

  private tryFireBark(trigger: BarkTrigger, nowMs: number): boolean {
    if (this.isBarkSuppressed()) return false;
    const roles = new Set<SpecialistId>(this.state.party.map((m) => m.id));
    const chosen = this.barkSystem.tryTrigger(trigger, roles, nowMs);
    if (!chosen) return false;

    const spec = SPECIALISTS[chosen.role];
    EventBus.emit('bark:show', {
      id: chosen.id,
      role: chosen.role,
      speakerName: chosen.speakerName,
      portraitPath: spec.portraitPath,
      text: chosen.text,
      durationMs: 4000,
    });
    this.updateBarkProjection(true);
    this.audio.playCharacterBark(chosen.audioUrl, (durMs) => {
      this.barkSystem.extendActiveDuration(durMs, performance.now());
    });
    return true;
  }

  private updateCharacterBarks(dt: number, nowMs: number): void {
    const suppressed = this.isBarkSuppressed();
    if (this.barkSystem.setSuppressed(suppressed, nowMs)) {
      this.audio.stopCharacterBark();
      this.lastBarkProjKey = '';
      EventBus.emit('bark:clear', undefined);
    }
    if (suppressed) return;

    if (this.barkSystem.tick(nowMs)) {
      this.lastBarkProjKey = '';
      EventBus.emit('bark:clear', undefined);
    }

    if (this.barkSystem.getActiveBark()) {
      this.updateBarkProjection(false);
    }

    this.barkEvalAccumS += dt;
    if (this.barkEvalAccumS < 0.25) return;
    this.barkEvalAccumS = 0;

    const px = this.state.partyX;
    const pz = this.state.partyZ;
    const inAshenford = this.state.isInsideAshenford(px, pz);
    const curZone: 1 | 2 | 3 = pz >= ZONE_1_MIN_Z ? 1 : pz >= ZONE_2_MIN_Z ? 2 : 3;
    const curPhase = computeTimeLightingParams(this.state.time.timeHours).phase;

    const prevInTown = this.barkWasInAshenford;
    const prevZone = this.barkLastZone;
    const prevPhase = this.barkLastPhase;
    const prevCarry = this.lastCarryCoreForBark;

    this.barkWasInAshenford = inAshenford;
    this.barkLastZone = curZone;
    this.barkLastPhase = curPhase;
    this.lastCarryCoreForBark = this.state.carryingBlightCore;

    if (this.pendingHomewardBark || (!prevCarry && this.state.carryingBlightCore && !this.state.campaignCompleted)) {
      this.pendingHomewardBark = false;
      const trig: BarkTrigger = this.state.leadLinedPartitionInstalled ? 'homeward_shielded' : 'homeward_unshielded';
      if (this.tryFireBark(trig, nowMs)) return;
    }

    if (this.pendingGatekeeperBark) {
      this.pendingGatekeeperBark = false;
      if (this.tryFireBark('gatekeeper_defeated', nowMs)) return;
    }

    // 1. Exiting Ashenford Gate into the Frontier
    if (prevInTown && !inAshenford && pz < 976) {
      if (this.tryFireBark('gate_exit', nowMs)) return;
    }

    if (inAshenford) return;

    // 2. Zone transitions
    if (prevZone !== 2 && curZone === 2) {
      if (this.tryFireBark('enter_zone2', nowMs)) return;
    } else if (prevZone !== 3 && curZone === 3) {
      if (this.tryFireBark('enter_zone3', nowMs)) return;
    }

    // 3. Landmark / POI milestones
    if (Math.hypot(px - BOSS_CRATER_POS.x, pz - BOSS_CRATER_POS.z) <= 58) {
      if (this.tryFireBark('see_crater', nowMs)) return;
    }
    if (
      Math.hypot(px - WAYSTATION_1_POS.x, pz - WAYSTATION_1_POS.z) <= 28 ||
      Math.hypot(px - WAYSTATION_2_POS.x, pz - WAYSTATION_2_POS.z) <= 28
    ) {
      if (this.tryFireBark('see_waystation', nowMs)) return;
    }
    if (Math.hypot(px - BROKEN_BRIDGE_POS.x, pz - BROKEN_BRIDGE_POS.z) <= 24) {
      if (this.tryFireBark('see_broken_bridge', nowMs)) return;
    }
    for (const poi of this.state.map.pois) {
      if (Math.hypot(px - poi.x, pz - poi.z) <= 26) {
        if (this.tryFireBark('see_ruins', nowMs)) return;
      }
    }

    // 4. Ambient & situational cues (22-30s cooldown enforced in BarkSystem)
    if (this.barkSystem.getActiveBark()) return;

    let enemyNear = false;
    for (const p of this.patrols) {
      if (p.unit.root.userData.defeated || !p.unit.root.visible) continue;
      if (Math.hypot(px - p.unit.root.position.x, pz - p.unit.root.position.z) <= 28) {
        enemyNear = true;
        break;
      }
    }
    if (!enemyNear) {
      for (const dp of this.dynamicPatrols.values()) {
        if (!dp.unit.root.visible) continue;
        if (Math.hypot(px - dp.unit.root.position.x, pz - dp.unit.root.position.z) <= 28) {
          enemyNear = true;
          break;
        }
      }
    }
    if (!enemyNear) {
      for (const hp of this.homewardPursuits) {
        if (!hp.unit.root.visible) continue;
        if (Math.hypot(px - hp.unit.root.position.x, pz - hp.unit.root.position.z) <= 28) {
          enemyNear = true;
          break;
        }
      }
    }
    if (enemyNear && this.tryFireBark('enemy_spotted', nowMs)) return;

    const nearLoot = this.state.map.salvageCaches.some(
      (c) => !c.looted && Math.hypot(px - c.x, pz - c.z) <= 20
    );
    if (nearLoot && this.tryFireBark('near_loot_cache', nowMs)) return;

    if (curPhase === 'morning' && prevPhase === 'night' && this.tryFireBark('time_dawn', nowMs)) return;
    if (curPhase === 'dusk' && this.tryFireBark('time_dusk', nowMs)) return;
    if (curPhase === 'night' && this.tryFireBark('time_night', nowMs)) return;

    const wounded = this.state.party.some(
      (m) => m.hp > 0 && m.hp / Math.max(1, this.state.getEffectiveCrewMaxHp(m)) <= 0.48
    );
    if (wounded && this.tryFireBark('low_crew_hp', nowMs)) return;

    const minStaminaRatio = this.state.party.reduce((minR, m) => {
      const r = m.stamina / Math.max(1, m.maxStamina || 100);
      return r < minR ? r : minR;
    }, 1);
    if (
      shouldTriggerLowSupplyBark(this.state.day, curPhase, this.state.provisions, minStaminaRatio) &&
      this.tryFireBark('low_provisions_or_stamina', nowMs)
    ) {
      return;
    }
  }

  private syncVillageVisuals(): void {
    if (!this.villageSlots) return;
    const toStage = (lv: number) => (lv >= 2 ? 'lv2' : lv === 1 ? 'lv1' : 'ruin');
    this.villageSlots.blacksmith.setStage(toStage(this.state.villageLevels.blacksmith));
    this.villageSlots.apothecary.setStage(toStage(this.state.villageLevels.apothecary));
    this.villageSlots.stables.setStage(toStage(this.state.villageLevels.stables));
    this.villageSlots.wall.setStage(toStage(this.state.villageLevels.wall));

    const maxLv = Math.max(
      this.state.villageLevels.blacksmith,
      this.state.villageLevels.apothecary,
      this.state.villageLevels.wall
    );
    for (const anc of this.facilityLightAnchors) {
      anc.intensity = 4.2 + maxLv * 0.9;
    }
  }

  private getFacilityDynamicLabel(id: VillageFacilityId): string {
    const lv = this.state.villageLevels[id];
    switch (id) {
      case 'blacksmith':
        return lv === 0 ? '⚒ Blacksmith (Ruin)' : `⚒ Blacksmith (Lv.${lv})`;
      case 'apothecary':
        return lv === 0 ? '⚗ Apothecary (Ruin)' : `⚗ Apothecary (Lv.${lv})`;
      case 'stables':
        return `🐎 Stables (Lv.${lv})`;
      case 'wall':
        return `Wall & Watch (Lv.${lv})`;
    }
  }

  private updateProjectedFacilityBadges(): void {
    if (this.facilityAnchors.length === 0) return;
    const inTown = this.state.isInsideAshenford();
    if (!inTown && !this.lastBadgesInTown) return;
    this.lastBadgesInTown = inTown;

    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;

    let key = inTown ? '1:' : '0:';
    const out: FacilityBadgeScreenItem[] = this.facilityAnchors.map((anc) => {
      const label = this.getFacilityDynamicLabel(anc.id);
      if (!inTown) {
        key += `${anc.id}:${label}:0;`;
        return { id: anc.id, label, screenX: -200, screenY: -200, visible: false };
      }
      this._vC.copy(anc.pos).project(this.camera);
      const visible = this._vC.z >= -1 && this._vC.z <= 1;
      const sx = Math.round((this._vC.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._vC.y * 0.5 + 0.5) * h);
      key += `${anc.id}:${label}:${visible ? 1 : 0}:${sx},${sy};`;
      return {
        id: anc.id,
        label,
        screenX: sx,
        screenY: sy,
        visible,
      };
    });
    if (key === this.lastBadgesKey) return;
    this.lastBadgesKey = key;
    EventBus.emit('village:badges', out);
  }

  private canStandAt(x: number, z: number): boolean {
    if (this.state.map.isSolidAt(x, z, 0.65, this.state.gatekeepersDefeated)) return false;
    if (this.state.transport !== 'backpack' && this.state.map.terrainAt(x, z) === 'roots') return false;
    return true;
  }

  private updateHeroMovement(dt: number): { movedM: number; curTerrain: TerrainType } {
    let rawRight = 0;
    let rawFwd = 0;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) rawRight -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) rawRight += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) rawFwd += 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) rawFwd -= 1;

    let vx = 0;
    let vz = 0;
    if (rawRight !== 0 || rawFwd !== 0) {
      this.activeWaypoints = [];
      this.pendingRecruitClick = null;
      const len = Math.hypot(rawRight, rawFwd);
      rawRight /= len;
      rawFwd /= len;
      const cosY = Math.cos(this.cameraYaw);
      const sinY = Math.sin(this.cameraYaw);
      vx = rawRight * cosY - rawFwd * sinY;
      vz = -rawRight * sinY - rawFwd * cosY;
    } else if (this.activeWaypoints.length > 0) {
      const wp = this.activeWaypoints[0];
      const dx = wp.x - this.state.partyX;
      const dz = wp.z - this.state.partyZ;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.45) {
        this.activeWaypoints.shift();
      } else {
        vx = dx / dist;
        vz = dz / dist;
      }
    }

    let movedM = 0;
    let curTerrain = this.state.map.terrainAt(this.state.partyX, this.state.partyZ);
    const wantsSprint = this.keysDown.has('shift') && this.state.canSprint();
    this.heroSprinting = false;

    if (vx !== 0 || vz !== 0) {
      const rates = computeTerrainRates(curTerrain, this.state.transport, this.state.getPartyClasses());
      let speed = BASE_MOVE_SPEED_MPS * (rates.allowed ? rates.speedMult : 0.9);
      if (this.state.transport === 'cart' && this.state.wheelIntegrity < 50) speed *= 0.55;
      if (this.state.isOverencumbered()) speed *= 0.8;
      if (wantsSprint) {
        speed *= SPRINT_SPEED_MULT;
        this.heroSprinting = true;
      }

      const stepX = vx * speed * dt;
      const stepZ = vz * speed * dt;
      let nx = this.state.partyX;
      let nz = this.state.partyZ;

      if (this.canStandAt(nx + stepX, nz)) nx += stepX;
      if (this.canStandAt(nx, nz + stepZ)) nz += stepZ;
      const clampedBridge = this.state.map.clampBridgeLateral(nx, nz);
      nx = clampedBridge.x;
      nz = clampedBridge.z;

      movedM = Math.hypot(nx - this.state.partyX, nz - this.state.partyZ);
      if (movedM > 0.004) {
        const dx = nx - this.state.partyX;
        const dz = nz - this.state.partyZ;
        const y = this.state.map.getWalkableHeight(nx, nz);
        this.heroUnit.root.position.set(nx, y, nz);
        this._qTarget.setFromAxisAngle(this._up, Math.atan2(dx, dz));
        this.heroUnit.root.quaternion.slerp(this._qTarget, 1 - Math.exp(-14 * dt));
        this.setContactShadow(this.heroUnit.shadowIdx, nx, y, nz, this.heroUnit.shadowScale, true);
        this.pushBreadcrumb(nx, nz);

        const outcome = this.state.advanceMovement(nx, nz, this.heroSprinting);
        curTerrain = outcome.terrain;
        if (outcome.lootedSalvageId) {
          const m = this.salvageMeshes.get(outcome.lootedSalvageId);
          if (m) m.visible = false;
          this.salvageMeshes.delete(outcome.lootedSalvageId);
        }

        // Strict soft-surface filter for tracks (ZERO tracks inside Ashenford, cobblestone, or bridge decks)
        const softSurface =
          !this.state.isInsideAshenford(nx, nz) &&
          this.state.map.getCobbleWeight(nx, nz) <= 0.1 &&
          curTerrain !== 'bridge' &&
          curTerrain !== 'village' &&
          curTerrain !== 'gate' &&
          (this.state.map.getRoadBlend(nx, nz) >= 0.25 || curTerrain === 'mud' || curTerrain === 'spore' || this.state.getCurrentZone() === 3);

        if (softSurface) {
          this.decalDistAccumM += movedM;
          if (this.decalDistAccumM >= 1.4) {
            this.decalDistAccumM -= 1.4;
            this.stampTrackDecal(nx, nz, dx, dz);
          }
        }

        this.fogCtrl.revealAt(nx, nz, this.state.getSightRadiusM());
        this.heroMoving = true;

        if (this.pendingRecruitClick) {
          const rid = this.pendingRecruitClick;
          const def = RECRUIT_DEFS[rid];
          if (!this.state.isRecruited(rid) && Math.hypot(nx - def.worldX, nz - def.worldZ) <= 8.0) {
            this.pendingRecruitClick = null;
            this.activeWaypoints = [];
            this.heroMoving = false;
            this.heroSprinting = false;
            EventBus.emit('recruit:open', { recruitId: rid });
          }
        }
      } else {
        this.activeWaypoints = [];
        this.heroMoving = false;
        this.heroSprinting = false;
      }
    } else {
      this.heroMoving = false;
    }

    const mode = !this.heroMoving ? 'idle' : this.heroSprinting ? 'run' : 'walk';
    this.setUnitMode(this.heroUnit, mode);
    const activeAction = mode === 'run' ? (this.heroUnit.runAction ?? this.heroUnit.walkAction) : this.heroUnit.walkAction;
    if (activeAction && this.heroMoving) {
      const heroSpd = dt > 0 ? movedM / dt : 0;
      activeAction.timeScale = THREE.MathUtils.clamp(heroSpd / (mode === 'run' ? 5.2 : 3.4), 0.8, 1.75);
    }
    return { movedM, curTerrain };
  }

  private updateFollowersAndCart(dt: number): void {
    const posAlpha = dt > 0 ? 1 - Math.exp(-8.5 * dt) : 1;
    const rotAlpha = dt > 0 ? 1 - Math.exp(-9.5 * dt) : 1;
    const spdAlpha = dt > 0 ? 1 - Math.exp(-10 * dt) : 1;

    for (const f of this.followers) {
      const target = this.sampleBreadcrumbByDist(f.distM);
      const curPos = f.unit.root.position;
      const nx = curPos.x + (target.x - curPos.x) * posAlpha;
      const nz = curPos.z + (target.z - curPos.z) * posAlpha;
      const stepDist = Math.hypot(nx - curPos.x, nz - curPos.z);
      const speed = dt > 0.0001 ? stepDist / dt : 0;
      f.currentSpeedMps += (speed - f.currentSpeedMps) * spdAlpha;

      const y = this.state.map.getWalkableHeight(nx, nz);
      curPos.set(nx, y, nz);
      this.setContactShadow(f.unit.shadowIdx, nx, y, nz, f.unit.shadowScale, true);

      const dx = target.x - nx;
      const dz = target.z - nz;
      const leadDist = Math.hypot(dx, dz);
      if (leadDist > 0.03) {
        this._qTarget.setFromAxisAngle(this._up, Math.atan2(dx, dz));
        f.unit.root.quaternion.slerp(this._qTarget, rotAlpha);
      }

      if (!f.isWalking && f.currentSpeedMps > 0.35) {
        f.isWalking = true;
      } else if (f.isWalking && f.currentSpeedMps < 0.12 && !this.heroMoving) {
        f.isWalking = false;
      }
      const fMode = !f.isWalking ? 'idle' : f.currentSpeedMps > 7.5 || this.heroSprinting ? 'run' : 'walk';
      this.setUnitMode(f.unit, fMode);
      const fAct = fMode === 'run' ? (f.unit.runAction ?? f.unit.walkAction) : f.unit.walkAction;
      if (fAct && f.isWalking) {
        fAct.timeScale = THREE.MathUtils.clamp(f.currentSpeedMps / (fMode === 'run' ? 5.2 : 3.4), 0.65, 1.8);
      }
    }

    const muleDist = this.getMuleDist();
    const dTarget = this.sampleBreadcrumbByDist(muleDist);
    const dCur = this.donkeyUnit.root.position;
    const dnx = dCur.x + (dTarget.x - dCur.x) * posAlpha;
    const dnz = dCur.z + (dTarget.z - dCur.z) * posAlpha;
    const dStep = Math.hypot(dnx - dCur.x, dnz - dCur.z);
    const dSpeed = dt > 0.0001 ? dStep / dt : 0;
    this.donkeySmoothedSpeed += (dSpeed - this.donkeySmoothedSpeed) * spdAlpha;
    const dy = this.state.map.getWalkableHeight(dnx, dnz);
    dCur.set(dnx, dy, dnz);
    this.setContactShadow(this.donkeyUnit.shadowIdx, dnx, dy, dnz, this.donkeyUnit.shadowScale, this.donkeyUnit.root.visible);

    const ddx = dTarget.x - dnx;
    const ddz = dTarget.z - dnz;
    if (Math.hypot(ddx, ddz) > 0.03) {
      this._qTarget.setFromAxisAngle(this._up, Math.atan2(ddx, ddz));
      this.donkeyUnit.root.quaternion.slerp(this._qTarget, rotAlpha);
    }
    if (!this.donkeyIsWalking && this.donkeySmoothedSpeed > 0.35) {
      this.donkeyIsWalking = true;
    } else if (this.donkeyIsWalking && this.donkeySmoothedSpeed < 0.12 && !this.heroMoving) {
      this.donkeyIsWalking = false;
    }
    this.setUnitMode(this.donkeyUnit, this.donkeyIsWalking ? 'walk' : 'idle');
    if (this.donkeyUnit.walkAction && this.donkeyIsWalking) {
      this.donkeyUnit.walkAction.timeScale = THREE.MathUtils.clamp(this.donkeySmoothedSpeed / 3.4, 0.65, 1.8);
    }

    if (this.state.transport === 'cart') {
      const cTarget = this.sampleBreadcrumbByDist(this.getCartDist());
      const cnx = this.cartRoot.position.x + (cTarget.x - this.cartRoot.position.x) * posAlpha;
      const cnz = this.cartRoot.position.z + (cTarget.z - this.cartRoot.position.z) * posAlpha;
      const moved = Math.hypot(cnx - this.cartRoot.position.x, cnz - this.cartRoot.position.z);
      const cy = this.state.map.getWalkableHeight(cnx, cnz);
      this.cartRoot.position.set(cnx, cy, cnz);
      this.setContactShadow(this.cartShadowIdx, cnx, cy, cnz, 1.65, true);

      const cdx = dnx - cnx;
      const cdz = dnz - cnz;
      if (Math.hypot(cdx, cdz) > 0.05) {
        this._qTarget.setFromAxisAngle(this._up, Math.atan2(cdx, cdz));
        this.cartRoot.quaternion.slerp(this._qTarget, rotAlpha);
      }

      if (moved > 0.001) {
        this.cartWheelAngle += moved / 0.30;
        this.updateCartWheelMatrices();
      }

      const hitchLen = Math.max(0.01, Math.hypot(cdx, cdz));
      const nx = -cdz / hitchLen;
      const nz = cdx / hitchLen;

      const placeShaft = (idx: number, sideOffset: number) => {
        this._vA.set(cnx + (cdx / hitchLen) * 0.75 + nx * sideOffset, cy + 0.44, cnz + (cdz / hitchLen) * 0.75 + nz * sideOffset);
        this._vB.set(dnx + nx * sideOffset, dy + 0.56, dnz + nz * sideOffset);
        this._vC.addVectors(this._vA, this._vB).multiplyScalar(0.5);
        this._vD.subVectors(this._vB, this._vA);
        const len = Math.max(0.1, this._vD.length());
        this._cartDummy.position.copy(this._vC);
        this._cartDummy.scale.set(1, len, 1);
        this._cartDummy.quaternion.setFromUnitVectors(this._up, this._vD.normalize());
        this._cartDummy.updateMatrix();
        this.cartShaftsInst.setMatrixAt(idx, this._cartDummy.matrix);
      };
      placeShaft(0, 0.25);
      placeShaft(1, -0.25);
      this.cartShaftsInst.instanceMatrix.needsUpdate = true;
    }
  }

  private syncDynamicPatrolMeshes(forceRebuild = false): void {
    if (!this.spawnDynamicPatrolUnitFn) return;
    const key = this.state.spawner.activePatrols.map((p) => p.id).join(',');
    if (!forceRebuild && key === this.lastSpawnerSyncKey) return;
    this.lastSpawnerSyncKey = key;

    const wantIds = new Set(this.state.spawner.activePatrols.map((p) => p.id));
    for (let i = this.dynamicPatrols.length - 1; i >= 0; i--) {
      const dp = this.dynamicPatrols[i];
      if (!wantIds.has(dp.rec.id) || forceRebuild) {
        this.scene.remove(dp.unit.root);
        this.cullableUnits = this.cullableUnits.filter((c) => c.root !== dp.unit.root);
        if (dp.unit.shadowIdx >= 0) {
          this.setContactShadow(dp.unit.shadowIdx, 0, 0, 0, 0, false);
          this.freeShadowIndices.push(dp.unit.shadowIdx);
        }
        dp.unit.mixer.stopAllAction();
        this.dynamicPatrols.splice(i, 1);
      }
    }

    const existingIds = new Set(this.dynamicPatrols.map((dp) => dp.rec.id));
    for (const rec of this.state.spawner.activePatrols) {
      if (existingIds.has(rec.id)) continue;
      const unit = this.spawnDynamicPatrolUnitFn(rec);
      this.dynamicPatrols.push({
        rec,
        unit,
        targetX: rec.homeX,
        targetZ: rec.homeZ,
        waitMs: rec.isNightStalker ? 0 : 400 + Math.random() * 900,
        pursuing: false,
      });
    }
  }

  private syncHomewardPursuitMeshes(): void {
    if (!this.spawnPursuitUnitFn) return;
    const marchActive = this.state.carryingBlightCore && !this.state.campaignCompleted;

    for (let i = this.homewardPursuits.length - 1; i >= 0; i--) {
      const hp = this.homewardPursuits[i];
      if (!marchActive || this.state.pursuitClearedIds.has(hp.def.id)) {
        for (const u of [hp.unit, ...hp.escorts]) {
          this.scene.remove(u.root);
          this.cullableUnits = this.cullableUnits.filter((c) => c.root !== u.root);
          if (u.shadowIdx >= 0) {
            this.setContactShadow(u.shadowIdx, 0, 0, 0, 0, false);
            this.freeShadowIndices.push(u.shadowIdx);
          }
          u.mixer.stopAllAction();
        }
        this.homewardPursuits.splice(i, 1);
      }
    }

    if (!marchActive) return;
    const existing = new Set(this.homewardPursuits.map((hp) => hp.def.id));
    for (const def of HOMEWARD_PURSUIT_SQUADS) {
      if (this.state.pursuitClearedIds.has(def.id) || existing.has(def.id)) continue;
      const spawned = this.spawnPursuitUnitFn(def);
      this.homewardPursuits.push({
        def,
        unit: spawned.unit,
        escorts: spawned.escorts,
        targetX: spawned.unit.root.position.x,
        targetZ: spawned.unit.root.position.z,
        waitMs: 300,
        pursuing: false,
      });
    }
  }

  private triggerCampaignDelivery(): void {
    if (!this.state.canTriggerCoreDelivery()) return;
    this.activeWaypoints = [];
    this.keysDown.clear();
    this.isPointerDown = false;
    this.pendingRecruitClick = null;
    this.updateRoutePreview();
    const report = this.state.completeBlightCoreDelivery();
    this.syncHomewardPursuitMeshes();
    EventBus.emit('save:request', 'Campaign Victory');
    EventBus.emit('story:play-epilogue', report);
  }

  private syncDefeatedGatekeepers(): void {
    for (const p of this.patrols) {
      if (!p.def.isGatekeeper && !p.def.isBoss) continue;
      const defeated =
        (p.def.isGatekeeper === 'z1' && this.state.gatekeepersDefeated.z1) ||
        (p.def.isGatekeeper === 'z2' && this.state.gatekeepersDefeated.z2) ||
        (p.def.isBoss && !p.def.isGatekeeper && this.state.finalBossDefeated);
      const targets = [p.unit, ...p.escorts];
      for (const u of targets) {
        u.root.userData.defeated = defeated;
        u.root.visible = !defeated;
        this.setContactShadow(u.shadowIdx, u.root.position.x, u.root.position.y, u.root.position.z, u.shadowScale, !defeated);
        if (defeated) {
          u.mixer.stopAllAction();
        }
      }
    }
    this.syncClearedBlightLairs();
  }

  private syncClearedBlightLairs(): void {
    for (const bl of this.blightedLairs) {
      const cleared = this.state.clearedLairIds.has(bl.def.id);
      if (cleared) bl.activeGroup.visible = false;
      for (const g of bl.guardians) {
        g.root.userData.defeated = cleared;
        if (cleared) {
          g.root.visible = false;
          this.setContactShadow(g.shadowIdx, 0, 0, 0, 0, false);
          g.mixer.stopAllAction();
        }
      }
    }
  }

  private enterCombat(opts: {
    zone: 1 | 2 | 3;
    riskTier: 'road' | 'veteran' | 'stalker' | 'lair' | 'pursuit' | 'gatekeeper' | 'final_boss';
    encounterTitle: string;
    patrolId?: string;
    lairId?: string;
    pursuitId?: string;
    gatekeeperId?: 'z1' | 'z2';
    isFinalBoss?: boolean;
    enemies: MonsterArchetype[];
    surprised?: boolean;
    isNight?: boolean;
  }): void {
    if (this.activeCombatScene || !this.combatAssetPool) return;
    this.activeWaypoints = [];
    this.isPointerDown = false;
    this.isRightDragging = false;
    this.keysDown.clear();
    this.barkSystem.setSuppressed(true, performance.now());
    this.audio.stopCharacterBark();
    this.lastBarkProjKey = '';
    EventBus.emit('bark:clear', undefined);
    this.audio.playBattleMusic(true);

    const roadDist = this.state.map.getDistanceToRoadM(this.state.partyX, this.state.partyZ);
    const riverDist = this.state.map.riverInfoAt(this.state.partyX, this.state.partyZ).bankDist;
    const nearPoi = this.state.map.pois.some((p) => Math.hypot(this.state.partyX - p.x, this.state.partyZ - p.z) <= 32);
    const nearGk =
      Boolean(opts.gatekeeperId) ||
      Math.hypot(this.state.partyX - CHOKEPOINT_1_POS.x, this.state.partyZ - CHOKEPOINT_1_POS.z) <= 32 ||
      Math.hypot(this.state.partyX - CHOKEPOINT_2_POS.x, this.state.partyZ - CHOKEPOINT_2_POS.z) <= 32;
    const hr = this.state.time.timeHours;
    const timeOfDay: CombatBiomeContext['timeOfDay'] =
      hr >= 20 || hr < 6 ? 'night' : hr >= 18 || hr < 7 ? 'dusk' : 'day';
    const biomeContext: CombatBiomeContext = {
      zone: opts.zone,
      nearRiver: riverDist <= 26,
      onRoad: roadDist <= 14,
      nearRuins: nearPoi || nearGk,
      timeOfDay,
    };

    const arenaType: CombatArenaType = opts.isFinalBoss
      ? 'ash_crater'
      : opts.gatekeeperId
        ? 'canyon_pass'
        : biomeContext.onRoad
          ? 'road_ambush'
          : opts.zone === 1
            ? 'forest_clearing'
            : opts.zone === 2
              ? 'mire_hollow'
              : 'ash_crater';

    const engine = new CombatEngine({
      zone: opts.zone,
      arenaType,
      biomeContext,
      riskTier: opts.riskTier,
      encounterTitle: opts.encounterTitle,
      patrolId: opts.patrolId,
      lairId: opts.lairId,
      pursuitId: opts.pursuitId,
      gatekeeperId: opts.gatekeeperId,
      isFinalBoss: opts.isFinalBoss,
      enemies: opts.enemies,
      party: this.state.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: m.level,
        xp: m.xp,
        hp: m.hp,
        maxHp: m.maxHp,
        stamina: m.stamina,
        blighted: m.blighted,
      })),
      valorPoints: this.state.valorPoints,
      transportTier: this.state.transport,
      wheelIntegrity: this.state.wheelIntegrity,
      muleCalmness: this.state.muleCalmness,
      inventory: this.state.inventory,
      villageLevels: { ...this.state.villageLevels },
      campBuff: this.state.campBuff ? { ...this.state.campBuff } : null,
      isNight: opts.isNight ?? this.state.time.isNight(),
      surprised: opts.surprised,
      seed: Math.round(this.state.partyX * 13 + this.state.partyZ * 7 + this.state.day * 97),
    });

    const tEnterStart = performance.now();
    this.activeCombatScene = new CombatScene(
      this.renderer,
      this.parentEl,
      engine,
      this.combatAssetPool,
      this.state.gfxQuality,
      (result, recoveryAction) => {
        const tExitStart = performance.now();
        this.activeCombatScene?.dispose();
        this.activeCombatScene = null;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMappingExposure = 0.94;
        this.audio.playBattleMusic(false);

        this.state.applyCombatResult(result);

        if (result.outcome === 'defeat') {
          if (recoveryAction === 'load') {
            EventBus.emit('save:load', undefined);
          } else {
            this.state.recoverPartyAtAshenfordGate();
            this.snapFormationImmediately();
            this.positionCameraImmediate();
            const fx = this.clampFocusX(this.state.partyX);
            const fz = this.clampFocusZ(this.state.partyZ);
            this.updateChunkVisibility(fx, fz);
            EventBus.emit('save:request', 'Defeat Recovery');
          }
          this.encounterCooldownMs = 3000;
          const prevPerf = ((window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ as Record<string, number> | undefined) ?? {};
          const mergedPerf = {
            ...prevPerf,
            lastExitMs: Number((performance.now() - tExitStart).toFixed(1)),
          };
          (window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ = mergedPerf;
          document.getElementById('hud-root')?.setAttribute('data-combat-perf', JSON.stringify(mergedPerf));
          return;
        }

        if (result.outcome === 'fled') {
          this.encounterCooldownMs = 3500;
          const pushZ = Math.min(968, this.state.partyZ + 5.5);
          this.state.partyZ = pushZ;
          this.snapFormationImmediately();
          const prevPerf = ((window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ as Record<string, number> | undefined) ?? {};
          const mergedPerf = {
            ...prevPerf,
            lastExitMs: Number((performance.now() - tExitStart).toFixed(1)),
          };
          (window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ = mergedPerf;
          document.getElementById('hud-root')?.setAttribute('data-combat-perf', JSON.stringify(mergedPerf));
          return;
        }

        this.encounterCooldownMs = 2500;
        this.syncDynamicPatrolMeshes(false);
        this.syncDefeatedGatekeepers();
        this.syncHomewardPursuitMeshes();
        if (this.state.pendingCampRecovery) {
          const summary = applyCampRecoveryAndDawn(this.state, this.state.pendingCampRecovery);
          EventBus.emit('combat:sfx', 'heal_potion');
          EventBus.emit('toast:show', { text: summary, tone: 'amber' });
        } else if (result.pursuitId) {
          EventBus.emit('toast:show', {
            text: `Pursuit squad broken! Village Blight Creep reduced by 5%.`,
            tone: 'amber',
          });
        } else if (result.gatekeeperId) {
          this.pendingGatekeeperBark = true;
          EventBus.emit('toast:show', {
            text: `Gatekeeper Defeated! Northern canyon opened & Blight Creep reduced by 12%!`,
            tone: 'amber',
          });
        }
        if (result.isFinalBoss) {
          this.pendingHomewardBark = true;
        }
        EventBus.emit('save:request', `Victory: ${opts.encounterTitle}`);
        const prevPerf = ((window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ as Record<string, number> | undefined) ?? {};
        const mergedPerf = {
          ...prevPerf,
          lastExitMs: Number((performance.now() - tExitStart).toFixed(1)),
        };
        (window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ = mergedPerf;
        document.getElementById('hud-root')?.setAttribute('data-combat-perf', JSON.stringify(mergedPerf));
      },
      () => this.state.syncInventoryChanges()
    );
    const enterMs = Number((performance.now() - tEnterStart).toFixed(1));
    const prevPerf = ((window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ as Record<string, number> | undefined) ?? {};
    const mergedEnterPerf = {
      ...prevPerf,
      lastEnterMs: enterMs,
    };
    (window as unknown as Record<string, unknown>).__BB_COMBAT_PERF__ = mergedEnterPerf;
    document.getElementById('hud-root')?.setAttribute('data-combat-perf', JSON.stringify(mergedEnterPerf));
  }

  private updatePatrolsStalkersAndWildlife(dt: number): void {
    this.syncDynamicPatrolMeshes(false);

    const hx = this.state.partyX;
    const hz = this.state.partyZ;
    const isNight = this.state.time.isNight();
    const partyInFort = this.state.isInsideAshenford(hx, hz) || hz >= 940;
    const partyInWaystation = isInsideWaystationSanctuary(hx, hz);

    const stepWalker = (
      unit: AnimatedUnit,
      homeX: number,
      homeZ: number,
      radius: number,
      speed: number,
      target: { targetX: number; targetZ: number; waitMs: number },
      mode: 'walk' | 'run' = 'walk',
      respectSanctuary = true
    ) => {
      if (!unit.root.visible) return;
      if (unit.roarActiveS && unit.roarActiveS > 0) {
        unit.roarActiveS = Math.max(0, unit.roarActiveS - dt);
        return;
      }

      const dx = target.targetX - unit.root.position.x;
      const dz = target.targetZ - unit.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.35) {
        this.setUnitMode(unit, 'idle');
        target.waitMs -= dt * 1000;
        if (target.waitMs <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const r = (0.3 + Math.random() * 0.7) * radius;
          const nx = homeX + Math.cos(ang) * r;
          const nz = homeZ + Math.sin(ang) * r;
          if (
            !this.state.map.isSolidAt(nx, nz, 0.65, this.state.gatekeepersDefeated) &&
            (!respectSanctuary || (!isInsideWaystationSanctuary(nx, nz) && nz < 940))
          ) {
            target.targetX = nx;
            target.targetZ = nz;
          }
          target.waitMs = 900 + Math.random() * 1400;
        }
      } else {
        const move = Math.min(dist, speed * dt);
        const nx = unit.root.position.x + (dx / dist) * move;
        const nz = unit.root.position.z + (dz / dist) * move;
        if (
          !this.state.map.isSolidAt(nx, nz, 0.55, this.state.gatekeepersDefeated) &&
          (!respectSanctuary || (!isInsideWaystationSanctuary(nx, nz) && nz < 940))
        ) {
          const ny = this.state.map.getWalkableHeight(nx, nz);
          unit.root.position.set(nx, ny + (unit.footOffsetY ?? 0), nz);
          this.setContactShadow(unit.shadowIdx, nx, ny, nz, unit.shadowScale, true);
          unit.root.rotation.y = Math.atan2(dx, dz);
          this.setUnitMode(unit, mode);
        } else {
          target.targetX = homeX;
          target.targetZ = homeZ;
        }
      }
    };

    for (const p of this.patrols) {
      if (p.def.isGatekeeper === 'z1' && this.state.gatekeepersDefeated.z1) {
        p.unit.root.visible = false;
        this.setContactShadow(p.unit.shadowIdx, 0, 0, 0, 0, false);
        continue;
      }
      if (p.def.isGatekeeper === 'z2' && this.state.gatekeepersDefeated.z2) {
        p.unit.root.visible = false;
        this.setContactShadow(p.unit.shadowIdx, 0, 0, 0, 0, false);
        continue;
      }
      if (p.def.isBoss && !p.def.isGatekeeper && this.state.finalBossDefeated) {
        p.unit.root.visible = false;
        this.setContactShadow(p.unit.shadowIdx, 0, 0, 0, 0, false);
        continue;
      }

      if (p.unit.root.visible && (p.def.isGatekeeper || p.def.isBoss) && p.unit.roarAction && p.unit.roarCooldownS !== undefined) {
        p.unit.roarCooldownS -= dt;
        if (p.unit.roarCooldownS <= 0) {
          p.unit.roarCooldownS = 7 + Math.random() * 4;
          p.unit.roarActiveS = 1.6;
          p.unit.roarAction.reset().fadeIn(0.15).play();
        }
      }

      stepWalker(p.unit, p.def.homeX, p.def.homeZ, p.def.patrolRadius, p.def.speed, p, 'walk', true);

      // Gatekeeper 13m Canyon Auto-Engage -> Scout Warning Modal
      if (p.def.isGatekeeper) {
        const dGk = Math.hypot(hx - p.def.homeX, hz - p.def.homeZ);
        if (dGk <= 13.0 && this.encounterCooldownMs <= 0 && !this.state.isModalOpen) {
          this.activeWaypoints = [];
          this.isPointerDown = false;
          this.keysDown.clear();
          if (p.unit.roarAction) {
            p.unit.roarActiveS = 1.8;
            p.unit.roarAction.reset().fadeIn(0.1).play();
          }
          this.pendingGatekeeperPatrol = p;
          this.state.setModalOpen(true, false);
          const avgLv = Number(
            (this.state.party.reduce((s, m) => s + m.level, 0) / Math.max(1, this.state.party.length)).toFixed(1)
          );
          const recLv = MONSTER_PROFILES[p.def.kind].recommendedLevel ?? 3;
          EventBus.emit('combat:sfx', 'monster_roar');
          EventBus.emit('combat:scout-warning', {
            gatekeeperId: p.def.isGatekeeper,
            bossName: p.def.name,
            recommendedLevel: recLv,
            partyAvgLevel: avgLv,
            zone: p.def.zone,
          });
          return;
        }
      } else if (p.def.isBoss && !p.def.isGatekeeper && !this.state.finalBossDefeated) {
        const dBoss = Math.hypot(hx - p.def.homeX, hz - p.def.homeZ);
        if (dBoss <= 15.0 && this.encounterCooldownMs <= 0 && !this.state.isModalOpen) {
          this.activeWaypoints = [];
          this.isPointerDown = false;
          this.keysDown.clear();
          if (p.unit.roarAction) {
            p.unit.roarActiveS = 1.8;
            p.unit.roarAction.reset().fadeIn(0.1).play();
          }
          this.pendingGatekeeperPatrol = p;
          this.state.setModalOpen(true, false);
          const avgLv = Number(
            (this.state.party.reduce((s, m) => s + m.level, 0) / Math.max(1, this.state.party.length)).toFixed(1)
          );
          const recLv = MONSTER_PROFILES[p.def.kind].recommendedLevel ?? 7;
          EventBus.emit('combat:sfx', 'monster_roar');
          EventBus.emit('combat:scout-warning', {
            isFinalBoss: true,
            bossName: p.def.name,
            recommendedLevel: recLv,
            partyAvgLevel: avgLv,
            zone: 3,
            leadLinedReady: this.state.leadLinedPartitionInstalled,
          });
          return;
        }
      }
    }

    const aggroRad = isNight ? 20 : 15;
    for (const dp of this.dynamicPatrols) {
      if (dp.rec.isNightStalker && !isNight) {
        dp.unit.root.visible = false;
        this.setContactShadow(dp.unit.shadowIdx, 0, 0, 0, 0, false);
        continue;
      }

      const ux = dp.unit.root.position.x;
      const uz = dp.unit.root.position.z;
      const distToParty = Math.hypot(hx - ux, hz - uz);
      const distFromHome = Math.hypot(ux - dp.rec.homeX, uz - dp.rec.homeZ);

      // 24m Waystation Sanctuary Repel & 38m Leash: break pursuit and return to territory
      if (
        shouldBreakPatrolPursuit(
          distFromHome,
          distToParty,
          DEFAULT_PATROL_LEASH_M,
          partyInFort || partyInWaystation,
          isInsideWaystationSanctuary(ux, uz)
        )
      ) {
        if (dp.pursuing) {
          dp.pursuing = false;
          dp.targetX = dp.rec.homeX;
          dp.targetZ = dp.rec.homeZ;
        }
      } else if (distToParty <= aggroRad && distFromHome <= DEFAULT_PATROL_LEASH_M - 3) {
        dp.pursuing = true;
      }

      if (dp.pursuing) {
        dp.targetX = hx;
        dp.targetZ = hz;
        stepWalker(dp.unit, dp.rec.homeX, dp.rec.homeZ, dp.rec.patrolRadius, dp.rec.speed * 1.15, dp, 'run', true);
      } else {
        stepWalker(dp.unit, dp.rec.homeX, dp.rec.homeZ, dp.rec.patrolRadius, dp.rec.speed * 0.78, dp, 'walk', true);
      }

      if (this.encounterCooldownMs <= 0 && !partyInFort && !partyInWaystation && distToParty <= 2.8) {
        this.enterCombat({
          zone: dp.rec.zone,
          riskTier: dp.rec.riskTier,
          encounterTitle: dp.rec.name,
          patrolId: dp.rec.id,
          enemies: dp.rec.members,
        });
        return;
      }
    }

    for (const bl of this.blightedLairs) {
      if (this.state.clearedLairIds.has(bl.def.id)) continue;
      if (this.encounterCooldownMs <= 0 && !partyInFort && Math.hypot(hx - bl.def.x, hz - bl.def.z) <= 4.2) {
        this.enterCombat({
          zone: bl.def.zone,
          riskTier: 'lair',
          encounterTitle: bl.def.name,
          lairId: bl.def.id,
          enemies: bl.def.members,
        });
        return;
      }
    }

    for (const w of this.wildlife) {
      stepWalker(w.unit, w.def.homeX, w.def.homeZ, w.def.patrolRadius, w.def.speed, w, 'walk');
    }

    if (this.state.carryingBlightCore && !this.state.campaignCompleted) {
      for (const hp of this.homewardPursuits) {
        if (this.state.pursuitClearedIds.has(hp.def.id)) continue;
        const ux = hp.unit.root.position.x;
        const uz = hp.unit.root.position.z;
        const distToParty = Math.hypot(hx - ux, hz - uz);
        const distFromHome = Math.hypot(ux - hp.def.x, uz - hp.def.z);
        if (
          shouldBreakPatrolPursuit(
            distFromHome,
            distToParty,
            PURSUIT_SQUAD_LEASH_M,
            partyInFort || partyInWaystation,
            isInsideWaystationSanctuary(ux, uz)
          )
        ) {
          if (hp.pursuing) {
            hp.pursuing = false;
            hp.targetX = hp.def.x;
            hp.targetZ = hp.def.z;
          }
        } else if (distToParty <= 24 && distFromHome <= PURSUIT_SQUAD_LEASH_M - 4) {
          hp.pursuing = true;
        }
        if (hp.pursuing) {
          hp.targetX = hx;
          hp.targetZ = hz;
          stepWalker(hp.unit, hp.def.x, hp.def.z, 12, 3.6, hp, 'run', true);
        } else {
          stepWalker(hp.unit, hp.def.x, hp.def.z, 8, 2.2, hp, 'walk', true);
        }
        for (const [eIdx, esc] of hp.escorts.entries()) {
          const ex = hp.unit.root.position.x + (eIdx === 0 ? 1.9 : -1.9);
          const ez = hp.unit.root.position.z + 1.5;
          const ey = this.state.map.getWalkableHeight(ex, ez);
          esc.root.position.set(ex, ey + (esc.footOffsetY ?? 0), ez);
          esc.root.rotation.y = hp.unit.root.rotation.y;
          this.setContactShadow(esc.shadowIdx, ex, ey, ez, esc.shadowScale, hp.unit.root.visible);
        }
        if (this.encounterCooldownMs <= 0 && !partyInFort && !partyInWaystation && distToParty <= 3.2) {
          EventBus.emit('combat:sfx', 'monster_roar');
          this.enterCombat({
            zone: hp.def.zone,
            riskTier: 'pursuit',
            encounterTitle: hp.def.name,
            pursuitId: hp.def.id,
            enemies: hp.def.members,
          });
          return;
        }
      }
    }
  }

  private applyOverworldCamera(dt: number): { focusX: number; focusZ: number } {
    const focusX = this.clampFocusX(this.state.partyX);
    const focusZ = this.clampFocusZ(this.state.partyZ);
    const y = this.state.map.getWalkableHeight(focusX, focusZ);

    const pitchDeg = computeOverworldPitchDeg(this.zoomDist);
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const fwdOff = this.zoomDist * CARAVAN_FORWARD_LOOK_RATIO;
    const sinY = Math.sin(this.cameraYaw);
    const cosY = Math.cos(this.cameraYaw);

    this._vB.set(focusX - sinY * fwdOff, y + 0.9, focusZ - cosY * fwdOff);
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const horizDist = Math.cos(pitchRad) * this.zoomDist;
    this._vA.set(this._vB.x + sinY * horizDist, this._vB.y + offY, this._vB.z + cosY * horizDist);

    if (dt > 0) this.camera.position.lerp(this._vA, 1 - Math.exp(-8.5 * dt));
    else this.camera.position.copy(this._vA);
    this.camera.lookAt(this._vB);
    if (dt <= 0) {
      this.camera.updateMatrixWorld(true);
    }
    this.camera.getWorldDirection(this._vD);
    this.lastComputedPitchDeg = Number((Math.asin(-this._vD.y) * (180 / Math.PI)).toFixed(2));
    return { focusX, focusZ };
  }

  private positionCameraImmediate(): void {
    this.applyOverworldCamera(0);
  }

  private updateAtmosphereAndLights(dt: number): number {
    this.zoomDist += (this.targetZoomDist - this.zoomDist) * (dt > 0 ? 1 - Math.exp(-8 * dt) : 1);

    if (!this.state.isModalOpen) {
      if (this.keysDown.has('q')) this.targetCameraYaw += 1.75 * dt;
      if (this.keysDown.has('e')) this.targetCameraYaw -= 1.75 * dt;
    }
    const prevYaw = this.cameraYaw;
    this.cameraYaw += (this.targetCameraYaw - this.cameraYaw) * (dt > 0 ? 1 - Math.exp(-12 * dt) : 1);
    if (Math.abs(this.cameraYaw - prevYaw) > 0.002) {
      this.state.cameraYaw = this.cameraYaw;
      EventBus.emit('camera:yaw', this.cameraYaw);
    }

    this.applyOverworldCamera(dt);

    const shadowHalf = 38.0;
    const shadowSize = Math.max(256, this.sunLight.shadow.mapSize.x || 2048);
    const texelM = (shadowHalf * 2) / shadowSize;
    const snapX = Math.round(this._vB.x / texelM) * texelM;
    const snapZ = Math.round(this._vB.z / texelM) * texelM;
    this.sunLight.target.position.set(snapX, 0, snapZ);

    this.fogCtrl.uniforms.uDayFactor.value = this.state.time.getDayFactor();
    this.fogCtrl.uniforms.uVisionRadius.value = this.state.getSightRadiusM();

    const lp = computeTimeLightingParams(this.state.time.timeHours);
    const sunHex = lp.sunHex;
    const sunInt = lp.sunInt;
    const sunElev = lp.sunElevY;
    const sunAzim = lp.sunAzimX;
    const sunAzimZ = lp.sunAzimZ;
    const skyHex = lp.skyHex;
    const gndHex = lp.gndHex;
    const hemiInt = lp.hemiInt;
    const fogHex = lp.fogHex;
    const nightFactor = lp.nightFactor;

    this.scene.environmentIntensity = lp.environmentIntensity;

    const bw = this.state.map.getBiomeWeights(this.state.partyX, this.state.partyZ);
    this._cA.setHex(fogHex);
    this._cB.setHex(0x4b5c4d);
    this._cC.setHex(0x453b3d);
    this._cA.lerp(this._cB, bw.z2 * (0.42 + nightFactor * 0.18));
    this._cA.lerp(this._cC, bw.z3 * (0.50 + nightFactor * 0.18));

    this.sceneFog.color.copy(this._cA);
    this.fogCtrl.uniforms.uFogColor.value.copy(this._cA);
    if (this.skyDomeMesh && this.skyDomeMat) {
      // Full X/Y/Z camera-following dome (prevents hill elevation seams, world-up gradient invariant!)
      this.skyDomeMesh.position.copy(this.camera.position);
      this.skyDomeMat.uniforms.uHorizonColor.value.copy(this._cA);
      this.skyDomeMat.uniforms.uGroundColor.value.copy(this._cA).multiplyScalar(0.45);
      this._cB.setHex(skyHex).lerp(this._cC.setHex(0x090d16), nightFactor * 0.85);
      this.skyDomeMat.uniforms.uZenithColor.value.copy(this._cB);
    }

    const wSum = Math.max(0.0001, bw.z1 + bw.z2 + bw.z3);
    const biomeD50 = (160 * bw.z1 + 138 * bw.z2 + 126 * bw.z3) / wSum;
    const dynFog = computeFogDensityFromD50(biomeD50 / lp.fogDensityMult);
    this.sceneFog.density = dynFog;
    const waterBrightness = Math.max(0.18, 1.0 - nightFactor * 0.78);
    this.waterObj.material.uniforms.uFogDensity.value = dynFog;
    this.waterObj.material.uniforms.uSunDir.value.set(sunAzim, sunElev, sunAzimZ).normalize();
    this.waterObj.material.uniforms.uSkyColor.value.setHex(skyHex);
    if (this.waterObj.material.uniforms.uTimeBrightness) {
      this.waterObj.material.uniforms.uTimeBrightness.value = waterBrightness;
    }
    if (this.swampWaterObj) {
      this.swampWaterObj.material.uniforms.uFogDensity.value = dynFog;
      this.swampWaterObj.material.uniforms.uSunDir.value.set(sunAzim, sunElev, sunAzimZ).normalize();
      this.swampWaterObj.material.uniforms.uSkyColor.value.setHex(skyHex);
      if (this.swampWaterObj.material.uniforms.uTimeBrightness) {
        this.swampWaterObj.material.uniforms.uTimeBrightness.value = waterBrightness;
      }
    }
    for (const pool of this.organicSinkPools) {
      pool.material.uniforms.uFogDensity.value = dynFog;
      pool.material.uniforms.uTimeBrightness.value = waterBrightness;
    }

    this.sunLight.color.setHex(sunHex);
    this.sunLight.intensity = sunInt;
    this.sunLight.position.set(snapX + sunAzim, sunElev, snapZ + sunAzimZ);
    this.hemiLight.color.setHex(skyHex);
    this.hemiLight.groundColor.setHex(gndHex);
    this.hemiLight.intensity = hemiInt;

    this.updateAtmosphereParticles(dt, bw);

    let minThreatDist = Infinity;
    if (!this.state.isInsideAshenford()) {
      for (const p of this.patrols) {
        if (!p.def.isBoss && !p.def.isGatekeeper) continue;
        if (p.def.isGatekeeper === 'z1' && this.state.gatekeepersDefeated.z1) continue;
        if (p.def.isGatekeeper === 'z2' && this.state.gatekeepersDefeated.z2) continue;
        const d = Math.hypot(p.unit.root.position.x - this.state.partyX, p.unit.root.position.z - this.state.partyZ);
        if (d < minThreatDist) minThreatDist = d;
      }
      if (this.state.time.isNight()) {
        for (const dp of this.dynamicPatrols.values()) {
          if (!dp.rec.isNightStalker) continue;
          const d = Math.hypot(dp.unit.root.position.x - this.state.partyX, dp.unit.root.position.z - this.state.partyZ);
          if (d < minThreatDist) minThreatDist = d;
        }
      }
    }
    const dreadIntensity = minThreatDist < 25 ? Math.max(0, Math.min(1, 1 - minThreatDist / 25)) : 0;

    if (this.bramwellTorchGroup) {
      this.bramwellTorchGroup.visible = lp.torchOn;
    }
    this.villageUpdateWindows?.(nightFactor);

    const bramFollower = this.followers.find((f) => f.specialistId === 'cook');
    const torchOwner = bramFollower?.unit.root.position ?? this.heroUnit?.root.position;
    if (torchOwner) {
      this.partyLight.position.set(torchOwner.x, torchOwner.y + 2.1, torchOwner.z);
    }
    const flicker =
      dreadIntensity > 0.05
        ? Math.sin(this.dreadFlickerPhase) * 0.55 + Math.cos(this.dreadFlickerPhase * 1.7) * 0.45
        : Math.sin(this.dreadFlickerPhase * 0.25) * 0.10;
    this.partyLight.color.setHex(0xff9b3d);
    this.partyLight.decay = 1.3;
    this.partyLight.distance = nightFactor > 0.3 ? 34 : 26;
    this.partyLight.intensity = lp.torchOn
      ? Math.max(2.6, 3.8 + nightFactor * 4.4 + flicker * (0.55 + dreadIntensity * 2.4))
      : 0;

    const maxPracticals = GFX_PROFILES[this.state.gfxQuality].maxPracticalLights;
    if (this.lightAnchors.length > 0) {
      const px = this.state.partyX;
      const pz = this.state.partyZ;
      const ranked: Array<{ idx: number; distSq: number }> = [];
      for (let i = 0; i < this.lightAnchors.length; i++) {
        const a = this.lightAnchors[i];
        if (a.nightOnly && nightFactor < 0.08 && lp.phase !== 'dusk') continue;
        if (a.requireExplored && this.fogCtrl.getExplored(a.pos.x, a.pos.z) < 0.35) continue;
        const dx = a.pos.x - px;
        const dz = a.pos.z - pz;
        ranked.push({ idx: i, distSq: dx * dx + dz * dz });
      }
      ranked.sort((a, b) => a.distSq - b.distSq);
      for (let i = 0; i < this.pooledLights.length; i++) {
        const pl = this.pooledLights[i];
        const bIdx = i < maxPracticals ? (ranked[i]?.idx ?? -1) : -1;
        const anc = bIdx >= 0 ? this.lightAnchors[bIdx] : undefined;
        if (anc) {
          pl.position.copy(anc.pos);
          pl.color.setHex(anc.color);
          pl.intensity = anc.intensity * (0.85 + nightFactor * 0.45);
          pl.distance = anc.distance;
        } else {
          pl.intensity = 0;
        }
      }
    }

    return dreadIntensity;
  }

  private updateRoutePreview(): void {
    if (this.activeWaypoints.length === 0) {
      this.lastRouteSignature = '';
      this.routeLine.visible = false;
      this.routeTargetRing.visible = false;
      return;
    }
    const lastNode = this.activeWaypoints[this.activeWaypoints.length - 1];
    const sig = `${this.activeWaypoints.length}:${Math.round(this.state.partyX * 4)},${Math.round(this.state.partyZ * 4)}->${Math.round(lastNode.x * 2)},${Math.round(lastNode.z * 2)}`;
    if (sig === this.lastRouteSignature) {
      this.routeLine.visible = true;
      this.routeTargetRing.visible = true;
      return;
    }
    this.lastRouteSignature = sig;

    const rawNodes: WorldPoint[] = [{ x: this.state.partyX, z: this.state.partyZ }, ...this.activeWaypoints];
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < rawNodes.length - 1; i++) {
      const a = rawNodes[i];
      const b = rawNodes[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segLen / 1.5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        pts.push(new THREE.Vector3(sx, this.state.map.getWalkableHeight(sx, sz) + 0.35, sz));
      }
    }
    pts.push(new THREE.Vector3(lastNode.x, this.state.map.getWalkableHeight(lastNode.x, lastNode.z) + 0.35, lastNode.z));

    this.routeLine.geometry.dispose();
    this.routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.routeLine.visible = true;

    const last = pts[pts.length - 1];
    this.routeTargetRing.position.set(last.x, last.y + 0.05, last.z);
    this.routeTargetRing.visible = true;
  }

  private trackFps(deltaMs: number): void {
    this.frameTimes.push(deltaMs);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    this.fpsEmitAccumMs += deltaMs;
    if (this.fpsEmitAccumMs >= 450 && this.frameTimes.length >= 10) {
      this.fpsEmitAccumMs = 0;
      const sorted = [...this.frameTimes].sort((a, b) => a - b);
      const medDelta = sorted[Math.floor(sorted.length * 0.5)];
      const lowDelta = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      const medianFps = Math.min(60, Math.round(1000 / Math.max(1, medDelta)));
      const low1Fps = Math.min(60, Math.round(1000 / Math.max(1, lowDelta)));
      const calls = this.lastSceneCalls || this.renderer.info.render.calls;
      const triangles = this.lastSceneTriangles || this.renderer.info.render.triangles;
      const shadowMapSize = this.sunLight.shadow.mapSize.x;
      const activePointLights =
        (this.partyLight.intensity > 0 ? 1 : 0) +
        this.pooledLights.filter((pl) => pl.intensity > 0).length;
      const shadowCastingPointLights =
        (this.partyLight.castShadow ? 1 : 0) +
        this.pooledLights.filter((pl) => pl.castShadow).length;
      (window as unknown as Record<string, unknown>).__BB_QA_TELEMETRY__ = {
        maxTextures: this.gpuMaxTextures,
        terrainTextureUnits: this.terrainTextureUnitsUsed,
        shadowMapSize,
        activePointLights,
        shadowCastingPointLights,
        drawCalls: calls,
        triangles,
        gfxQuality: this.state.gfxQuality,
        actualPitchDeg: this.lastComputedPitchDeg,
        composerActive: Boolean(this.highComposer),
        dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
      };

      EventBus.emit('perf:fps', {
        medianFps,
        low1Fps,
        calls,
        triangles,
        gfxQuality: this.state.gfxQuality,
        shadowMapSize,
      });

      const perfObj = {
        fps: medianFps,
        low1Fps,
        calls,
        triangles,
        camDist: Math.round(this.zoomDist),
        partyX: Number(this.state.partyX.toFixed(1)),
        partyZ: Number(this.state.partyZ.toFixed(1)),
        zone: this.state.getLocationPillText(),
        day: this.state.day,
        time: this.state.time.getFormattedTime(),
        phase: this.state.time.getPhaseLabel(),
        dayFactor: Number(this.state.time.getDayFactor().toFixed(2)),
        envIntensity: Number((this.scene.environmentIntensity ?? 0.65).toFixed(2)),
        torchOn: Boolean(this.bramwellTorchGroup?.visible),
        gfxQuality: this.state.gfxQuality,
        shadowMapSize,
        activeTrees: this.lastActiveTreeCount,
        grassCount: this.biomeGrassTotal,
        cameraYaw: Number(this.cameraYaw.toFixed(2)),
        audioCtxState: this.audio.getContextState(),
        audio: this.audio.getAudioDebugState(),
        activeBgm: this.audio.getActiveBgmKey(),
        boundBgmCount: this.audio.getBoundBgmCount(),
        dread: Number(this.audio.getDreadIntensity().toFixed(2)),
        filterHz: Math.round(this.audio.getDreadFilterFrequency()),
        inCombat: Boolean(this.activeCombatScene),
      };
      (window as unknown as Record<string, unknown>).__BB_PERF__ = perfObj;
      document.getElementById('hud-fps')?.setAttribute('data-perf', JSON.stringify(perfObj));
    }
  }

  public getAudioDebugState() {
    return this.audio.getAudioDebugState();
  }

  public getAudioManager(): AudioManager {
    return this.audio;
  }

  public unlockAudioFromUserGesture(): void {
    this.audio.unlockFromUserGesture();
  }

  public getCameraYaw(): number {
    return this.cameraYaw;
  }

  public getFogEncoded(): string {
    return this.fogCtrl.exportRevealedState();
  }

  public getFogExplored(x: number, z: number): number {
    return this.fogCtrl.getExplored(x, z);
  }

  public getFogGridSnapshot(): { width: number; height: number; grid: Uint8Array } {
    return {
      width: this.fogCtrl.canvas.width,
      height: this.fogCtrl.canvas.height,
      grid: this.fogCtrl.exploredGrid,
    };
  }

  public getActiveWaypoints(): WorldPoint[] {
    return this.activeWaypoints.map((w) => ({ ...w }));
  }

  public setMapWaypoint(worldX: number, worldZ: number): WorldPathResult {
    const res = findWorldPath(
      this.state.map,
      { x: this.state.partyX, z: this.state.partyZ },
      { x: worldX, z: worldZ },
      this.state.transport,
      this.state.getPartyClasses(),
      this.state.gatekeepersDefeated
    );
    if (res.reachable && res.waypoints.length > 0) {
      this.keysDown.clear();
      this.pendingRecruitClick = null;
      this.activeWaypoints = res.waypoints;
      this.updateRoutePreview();
    }
    return res;
  }

  public snapAfterFastTravel(): void {
    this.activeWaypoints = [];
    this.fogCtrl.revealAt(this.state.partyX, this.state.partyZ, this.state.getSightRadiusM(), true);
    if (this.worldReady) {
      this.snapFormationImmediately();
    }
    this.updateRoutePreview();
    EventBus.emit('save:request', 'Fast Travel');
  }

  public restoreFromSave(save: SavePayloadV1): void {
    this.cancelOpeningGateBark();
    this.activeWaypoints = [];
    this.audio.stopCharacterBark();
    this.barkSystem.clearActive(performance.now());
    this.lastBarkProjKey = '';
    EventBus.emit('bark:clear', undefined);
    this.state.applySavedState(save);
    this.barkSystem.bindSeenSet(this.state.seenBarkIds);
    this.barkWasInAshenford = this.state.isInsideAshenford();
    this.barkLastZone = this.state.partyZ >= ZONE_1_MIN_Z ? 1 : this.state.partyZ >= ZONE_2_MIN_Z ? 2 : 3;
    this.barkLastPhase = computeTimeLightingParams(this.state.time.timeHours).phase;
    this.lastCarryCoreForBark = this.state.carryingBlightCore;
    this.pendingGatekeeperBark = false;
    this.pendingHomewardBark = false;
    this.fogCtrl.importRevealedState(save.fogRevealed);
    this.cameraYaw = save.cameraYaw ?? 0;
    this.targetCameraYaw = this.cameraYaw;
    EventBus.emit('camera:yaw', this.cameraYaw);
    if (this.worldReady) {
      this.snapFormationImmediately();
    }
  }

  public resetNewExpedition(): void {
    this.cancelOpeningGateBark();
    this.activeWaypoints = [];
    this.pendingGatekeeperPatrol = null;
    this.pendingRecruitClick = null;
    this.encounterCooldownMs = 0;
    this.audio.stopCharacterBark();
    this.barkSystem.reset();
    this.barkSystem.resetPerBarkCooldowns();
    this.lastBarkProjKey = '';
    EventBus.emit('bark:clear', undefined);
    this.state.resetToNewExpedition();
    this.barkSystem.bindSeenSet(this.state.seenBarkIds);
    this.barkWasInAshenford = true;
    this.barkLastZone = 1;
    this.barkLastPhase = computeTimeLightingParams(this.state.time.timeHours).phase;
    this.lastCarryCoreForBark = false;
    this.pendingGatekeeperBark = false;
    this.pendingHomewardBark = false;
    this.audio.resetForNewExpedition();
    this.fogCtrl.resetToInitial();
    this.cameraYaw = 0;
    this.targetCameraYaw = 0;
    EventBus.emit('camera:yaw', 0);
    if (this.worldReady) {
      this.snapFormationImmediately();
    }
  }

  private getMuleDist(): number {
    return Math.max(7.4, this.followers.length * 1.85 + 1.9);
  }

  private getCartDist(): number {
    return this.getMuleDist() + 2.4;
  }

  private syncPartyFollowers(): void {
    const desiredIds = this.state.party.slice(1).map((m) => m.id);
    const desiredSet = new Set(desiredIds);
    const existingById = new Map<SpecialistId, { specialistId: SpecialistId; unit: AnimatedUnit; distM: number; currentSpeedMps: number; isWalking: boolean }>();

    for (const f of this.followers) {
      if (!desiredSet.has(f.specialistId)) {
        this.scene.remove(f.unit.root);
        f.unit.mixer.stopAllAction();
        const mIdx = this.activeCaravanMixers.indexOf(f.unit.mixer);
        if (mIdx >= 0) this.activeCaravanMixers.splice(mIdx, 1);
        if (f.unit.shadowIdx >= 0) {
          this.setContactShadow(f.unit.shadowIdx, 0, -50, 0, 0, false);
          this.freeShadowIndices.push(f.unit.shadowIdx);
        }
      } else {
        existingById.set(f.specialistId, f);
      }
    }

    const nextFollowers: Array<{ specialistId: SpecialistId; unit: AnimatedUnit; distM: number; currentSpeedMps: number; isWalking: boolean }> = [];
    desiredIds.forEach((specId, idx) => {
      const distM = (idx + 1) * 1.85;
      const existing = existingById.get(specId);
      if (existing) {
        existing.distM = distM;
        nextFollowers.push(existing);
        return;
      }
      if (!this.spawnFollowerUnitFn) return;
      const pt = this.sampleBreadcrumbByDist(distM);
      const unit = this.spawnFollowerUnitFn(specId, pt.x, pt.z);
      if (unit) {
        nextFollowers.push({ specialistId: specId, unit, distM, currentSpeedMps: 0, isWalking: false });
      }
    });
    this.followers = nextFollowers;
  }

  private syncRecruitNpcs(): void {
    for (const [rid, npc] of this.recruitNpcs) {
      const recruited = this.state.isRecruited(rid);
      npc.cullEntry.hidden = recruited;
      if (recruited) {
        npc.unit.root.visible = false;
        npc.campProp.visible = false;
        this.setContactShadow(npc.unit.shadowIdx, 0, -50, 0, 0, false);
      } else {
        const explored = this.fogCtrl.getExplored(npc.def.worldX, npc.def.worldZ) >= 0.35;
        npc.campProp.visible = explored && npc.unit.root.visible;
      }
    }
  }

  private snapFormationImmediately(): void {
    this.syncPartyFollowers();
    this.syncRecruitNpcs();
    const px = this.state.partyX;
    const pz = this.state.partyZ;
    const pyaw = Math.PI;
    this.breadcrumbs = [];
    this.totalArcLen = 28;
    const backX = -Math.sin(pyaw);
    const backZ = -Math.cos(pyaw);
    for (let d = 0; d <= 28; d += 0.25) {
      const distBack = 28 - d;
      this.breadcrumbs.push({ x: px + backX * distBack, z: pz + backZ * distBack, arcLen: d });
    }
    if (this.heroUnit) {
      const y = this.state.map.getWalkableHeight(px, pz);
      this.heroUnit.root.position.set(px, y, pz);
      this.heroUnit.root.rotation.set(0, pyaw, 0);
      this.setContactShadow(this.heroUnit.shadowIdx, px, y, pz, this.heroUnit.shadowScale, true);
      this.setUnitMode(this.heroUnit, 'idle', true);
      this.enforceValidPoseWeight(this.heroUnit);
      this.heroUnit.mixer.update(0.016);
    }
    this.followers.forEach((f) => {
      const pt = this.sampleBreadcrumbByDist(f.distM);
      const fy = this.state.map.getWalkableHeight(pt.x, pt.z);
      f.unit.root.position.set(pt.x, fy, pt.z);
      f.unit.root.rotation.set(0, pyaw, 0);
      f.currentSpeedMps = 0;
      f.isWalking = false;
      this.setContactShadow(f.unit.shadowIdx, pt.x, fy, pt.z, f.unit.shadowScale, true);
      this.setUnitMode(f.unit, 'idle', true);
      this.enforceValidPoseWeight(f.unit);
      f.unit.mixer.update(0.016);
    });
    if (this.donkeyUnit) {
      const dPt = this.sampleBreadcrumbByDist(this.getMuleDist());
      const dy = this.state.map.getWalkableHeight(dPt.x, dPt.z);
      this.donkeyUnit.root.position.set(dPt.x, dy, dPt.z);
      this.donkeyUnit.root.rotation.set(0, pyaw, 0);
      this.donkeySmoothedSpeed = 0;
      this.donkeyIsWalking = false;
      this.setContactShadow(this.donkeyUnit.shadowIdx, dPt.x, dy, dPt.z, this.donkeyUnit.shadowScale, this.state.transport !== 'backpack');
      this.setUnitMode(this.donkeyUnit, 'idle', true);
      this.donkeyUnit.mixer.update(0.016);
    }
    if (this.cartRoot) {
      const cPt = this.sampleBreadcrumbByDist(this.getCartDist());
      const cy = this.state.map.getWalkableHeight(cPt.x, cPt.z);
      this.cartRoot.position.set(cPt.x, cy, cPt.z);
      this.cartRoot.rotation.set(0, pyaw, 0);
      this.setContactShadow(this.cartShadowIdx, cPt.x, cy, cPt.z, 1.65, this.state.transport === 'cart');
    }
    for (const pm of this.poiMarkers) {
      pm.beacon.visible = !pm.poi.looted;
    }
    for (const cache of this.state.map.salvageCaches) {
      const m = this.salvageMeshes.get(cache.id);
      if (m) m.visible = !cache.looted;
    }
    this.syncTransport();
    this.syncVillageVisuals();
    this.syncDynamicPatrolMeshes(true);
    this.syncDefeatedGatekeepers();
    this.syncHomewardPursuitMeshes();
    this.positionCameraImmediate();
    const fx = this.clampFocusX(px);
    const fz = this.clampFocusZ(pz);
    this.updateChunkVisibility(fx, fz);
    this.updateAtmosphereAndLights(0);
  }

  private buildBiomeAtmosphereParticles(): void {
    const count = this.biomeParticlesMaxCount;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const spanX = 56;
    const spanY = 14;
    const spanZ = 56;

    for (let i = 0; i < count; i++) {
      const h1 = (((Math.sin((i + 1) * 12.9898) * 43758.5453) % 1) + 1) % 1;
      const h2 = (((Math.sin((i + 1) * 78.233) * 43758.5453) % 1) + 1) % 1;
      const h3 = (((Math.sin((i + 1) * 39.425) * 43758.5453) % 1) + 1) % 1;
      positions[i * 3] = h1 * spanX;
      positions[i * 3 + 1] = h2 * spanY;
      positions[i * 3 + 2] = h3 * spanZ;
      phases[i] = h1 * 6.28318 + h2 * 4.1;
      sizes[i] = 1.4 + h3 * 1.65;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setDrawRange(0, this.state.gfxQuality === 'high' ? count : Math.round(count * 0.5));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3(START_POS.x, 5, START_POS.z) },
        uBiomeWeights: { value: new THREE.Vector3(1, 0, 0) },
        uDayFactor: { value: 1 },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uBiomeWeights;
        varying float vPhase;
        varying float vEdgeAlpha;
        void main() {
          vec3 span = vec3(56.0, 14.0, 56.0);
          vec3 halfSpan = span * 0.5;
          vec3 drift = vec3(
            uTime * mix(0.65, 1.35, uBiomeWeights.z) + sin(uTime * 0.72 + aPhase) * 1.15,
            mix(sin(uTime * 0.58 + aPhase) * 0.45 + uTime * 0.16, -uTime * 0.85, uBiomeWeights.z),
            uTime * 0.38 + cos(uTime * 0.64 + aPhase) * 0.95
          );
          vec3 boxOrigin = uCenter - halfSpan;
          vec3 wrapped = mod(position + drift - boxOrigin, span) + boxOrigin;
          vec3 rel = abs(wrapped - uCenter) / halfSpan;
          vEdgeAlpha = smoothstep(1.0, 0.72, max(max(rel.x, rel.y), rel.z));
          vPhase = aPhase;
          vec4 mvPosition = modelViewMatrix * vec4(wrapped, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(aSize * (165.0 / max(10.0, -mvPosition.z)), 1.0, 3.3);
        }
      `,
      fragmentShader: `
        uniform vec3 uBiomeWeights;
        uniform float uDayFactor;
        varying float vPhase;
        varying float vEdgeAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r2 = dot(d, d);
          if (r2 > 0.25) discard;
          float soft = exp(-r2 * 18.0) * smoothstep(0.25, 0.14, r2);

          vec3 z1Col = vec3(0.92, 0.86, 0.64);
          vec3 z2Col = vec3(0.62, 0.68, 0.52);
          float isEmber = step(0.84, fract(vPhase * 1.73));
          vec3 z3Col = mix(vec3(0.24, 0.22, 0.22), vec3(0.84, 0.42, 0.18), isEmber);
          vec3 col = z1Col * uBiomeWeights.x + z2Col * uBiomeWeights.y + z3Col * uBiomeWeights.z;

          float a1 = 0.24 * mix(0.22, 1.0, uDayFactor) * uBiomeWeights.x;
          float a2 = 0.30 * mix(0.65, 1.0, uDayFactor) * uBiomeWeights.y;
          float a3 = mix(0.26, 0.36, isEmber) * uBiomeWeights.z;
          float alpha = soft * vEdgeAlpha * (a1 + a2 + a3);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    this.scene.add(pts);
    this.biomeParticlesPoints = pts;
    this.biomeParticlesMat = mat;
  }

  public destroy(): void {
    this.destroyed = true;
    this.cancelOpeningGateBark();
    this.activeCombatScene?.dispose();
    this.activeCombatScene = null;
    if (this.combatAssetPool) {
      disposeCombatCache(this.combatAssetPool);
    }
    cancelAnimationFrame(this.rafId);
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.audio.destroy();
    this.disposeHighPostComposer();
    this.fogCtrl.dispose();
    this.waterObj?.dispose();
    this.swampWaterObj?.dispose();
    for (const pool of this.organicSinkPools) {
      pool.dispose();
    }
    this.organicSinkPools = [];
    if (this.biomeParticlesPoints) {
      this.biomeParticlesPoints.geometry.dispose();
      this.biomeParticlesPoints = null;
    }
    this.biomeParticlesMat?.dispose();
    this.biomeParticlesMat = null;
    if (this.skyDomeMesh) {
      this.skyDomeMesh.geometry.dispose();
      this.skyDomeMesh = undefined;
    }
    this.skyDomeMat?.dispose();
    this.skyDomeMat = undefined;
    this.pmremRenderTarget?.dispose();
    this.pmremRenderTarget = null;
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures = [];
    if (typeof window !== 'undefined') {
      delete (window as unknown as Record<string, unknown>).__BB_QA_SHOT__;
    }
    this.renderer.dispose();
  }
}
