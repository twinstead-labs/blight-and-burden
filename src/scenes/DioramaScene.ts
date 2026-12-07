import * as THREE from 'three';
import { type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AudioManager } from '../core/AudioManager.ts';
import { EventBus } from '../core/EventBus.ts';
import { findWorldPath, type WorldPoint } from '../core/Pathfinder.ts';
import { bindMixamoClips, createWartalesGltfLoader, resolveMixamoClip } from '../core/WartalesAssetLoader.ts';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  SKIRT_SIZE,
  START_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  type MonsterArchetype,
  type MonsterSpawnDef,
  type PoiDef,
  type WildlifeSpawnDef,
} from '../core/WorldMap.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { BASE_MOVE_SPEED_MPS, computeTerrainRates, TERRAIN_CATALOG, type TerrainType } from '../data/terrain.ts';
import { applyFogOfWar, FogOfWarController } from './FogOfWar.ts';
import { optimizeSkinnedTemplate, prepareMatteMaterials } from './InstancedHelper.ts';
import { buildAshenfordFortress } from './VillageBuilder.ts';
import { createBeerLambertWater, type RiverWaterObject } from './WaterShader.ts';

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
  roarCooldownS?: number;
  roarActiveS?: number;
}

interface CullableEntry {
  root: THREE.Object3D;
  shadowIdx: number;
  shadowScale: number;
  mixer: THREE.AnimationMixer;
  visRadius: number;
  animRadius: number;
}

interface PatrolRuntime {
  def: MonsterSpawnDef;
  unit: AnimatedUnit;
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
}

interface ChunkBox {
  obj: THREE.Object3D;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface NaturePoolEntry {
  x: number;
  z: number;
  matrix: THREE.Matrix4;
  colorHex: number;
}

interface NaturePool {
  kind: string;
  isTree: boolean;
  entries: NaturePoolEntry[];
  meshes: Array<{ inst: THREE.InstancedMesh; localMatrix: THREE.Matrix4; tintable: boolean }>;
}

interface ArcBreadcrumb {
  x: number;
  z: number;
  arcLen: number;
}

const TERRAIN_CHUNK_SIZE = 80;
const CHUNK_ACTIVE_RADIUS = 125;
const BASE_FOG_DENSITY = 0.0040;

const DEFAULT_ZOOM_DIST = 44;
const MIN_ZOOM_DIST = 25;
const MAX_ZOOM_DIST = 85;
const CAMERA_PITCH_DEG = 46;

const DECAL_POOL_SIZE = 30;
const PARTICLE_COUNT = 120;
const MAX_GRASS_COUNT = 650;
const LOW_GRASS_COUNT = 320;
const GRASS_RADIUS_M = 55;
const GRASS_CELL_M = 3.2;

function computeViewportPixelRatio(gfx: 'high' | 'low'): number {
  if (gfx === 'low') return 1.0;
  const w = window.innerWidth || 1280;
  return w >= 1440 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25);
}

function distToAabb2D(px: number, pz: number, box: { minX: number; maxX: number; minZ: number; maxZ: number }): number {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dz = Math.max(box.minZ - pz, 0, pz - box.maxZ);
  return Math.hypot(dx, dz);
}

function cellHash01(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function attachPropToBone(unitRoot: THREE.Object3D, boneName: string, prop: THREE.Object3D, offset = new THREE.Vector3()): void {
  let slot: THREE.Object3D | null = null;
  unitRoot.traverse((o) => {
    if (!slot && o.name === boneName) slot = o;
  });
  prop.position.copy(offset);
  if (slot) {
    (slot as THREE.Object3D).add(prop);
  } else {
    prop.position.set(0.32, 1.05, 0.2);
    unitRoot.add(prop);
  }
}

function createDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  ctx.fillStyle = 'rgba(28, 22, 18, 0.55)';
  ctx.fillRect(10, 6, 16, 52);
  ctx.fillRect(38, 6, 16, 52);
  ctx.fillStyle = 'rgba(18, 14, 11, 0.72)';
  for (let y = 10; y <= 50; y += 12) {
    ctx.fillRect(12, y, 12, 5);
    ctx.fillRect(40, y + 4, 12, 5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createGrassTuftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  // Paint crisp dark-base -> sun-kissed olive grass blades + subtle wildflowers
  const blades: Array<[number, number, number, string]> = [
    [12, 34, 4, '#4c6533'],
    [18, 46, 5, '#5b763c'],
    [25, 52, 5, '#728c48'],
    [32, 58, 6, '#627c3e'],
    [39, 50, 5, '#7e974f'],
    [46, 42, 4, '#567038'],
    [52, 30, 4, '#486030'],
    [29, 36, 4, '#889c52'],
  ];
  for (const [bx, h, w, col] of blades) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, 64);
    ctx.quadraticCurveTo(bx - w * 0.25, 64 - h * 0.65, bx + (bx > 32 ? 4 : -4), 64 - h);
    ctx.quadraticCurveTo(bx + w * 0.35, 64 - h * 0.5, bx + w * 0.5, 64);
    ctx.closePath();
    ctx.fill();
  }
  // Tiny subtle wildflower tips
  ctx.fillStyle = '#d9c67a';
  ctx.fillRect(21, 20, 3, 3);
  ctx.fillRect(42, 16, 3, 3);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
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
  private horizonPlaneMat!: THREE.MeshBasicMaterial;
  private waterObj!: RiverWaterObject;

  private terrainChunks: ChunkBox[] = [];
  private naturePools: NaturePool[] = [];
  private lastCompactX = -9999;
  private lastCompactZ = -9999;
  private lastCompactZoom = -9999;
  private lastActiveTreeCount = 0;
  private readonly _compactMat = new THREE.Matrix4();
  private readonly _compactColor = new THREE.Color();
  private ownedTextures: THREE.Texture[] = [];

  // 1-Draw-Call Camera-Following 3D Grass Pool
  private grassInst!: THREE.InstancedMesh;
  private grassCountActive = 0;
  private lastGrassX = -9999;
  private lastGrassZ = -9999;
  private readonly _grassDummy = new THREE.Object3D();
  private readonly _grassColor = new THREE.Color();

  private activeCaravanMixers: THREE.AnimationMixer[] = [];
  private cullableUnits: CullableEntry[] = [];
  private heroUnit!: AnimatedUnit;
  private followers: Array<{ unit: AnimatedUnit; distM: number; currentSpeedMps: number }> = [];
  private donkeyUnit!: AnimatedUnit;
  private cartRoot!: THREE.Group;
  private cartWheelsInst!: THREE.InstancedMesh;
  private cartWheelAngle = 0;
  private cartShadowIdx = -1;
  private cartShaftsInst!: THREE.InstancedMesh;

  private readonly contactShadowsInst: THREE.InstancedMesh;
  private shadowAllocCount = 0;
  private shadowDirty = false;
  private readonly _shadowDummy = new THREE.Object3D();
  private readonly _cartDummy = new THREE.Object3D();

  // 30-Decal Slope-Aligned Track Ring Buffer (1 draw call)
  private trackDecalsInst!: THREE.InstancedMesh;
  private trackDecalIdx = 0;
  private decalDistAccumM = 0;
  private decalLeftSide = true;
  private readonly _decalDummy = new THREE.Object3D();
  private readonly _decalQuat = new THREE.Quaternion();
  private readonly _decalYawQuat = new THREE.Quaternion();

  // Floating Spore / Ember Drift Particles (1 draw call)
  private particlesPoints!: THREE.Points;
  private particlesMat!: THREE.PointsMaterial;
  private particleOffsets = new Float32Array(PARTICLE_COUNT * 3);

  private barricadeZ1?: THREE.Group;
  private barricadeZ2?: THREE.Group;

  // Dense 0.25m arc-length ring buffer for silky-smooth followers
  private breadcrumbs: ArcBreadcrumb[] = [];
  private totalArcLen = 0;
  private activeWaypoints: WorldPoint[] = [];
  private routeLine!: THREE.Line;
  private routeTargetRing!: THREE.Mesh;

  private patrols: PatrolRuntime[] = [];
  private nightStalkers: PatrolRuntime[] = [];
  private wildlife: WildlifeRuntime[] = [];
  private salvageMeshes = new Map<string, THREE.Object3D>();
  private cullableLandmarks: Array<{ obj: THREE.Object3D; x: number; z: number; maxDistSq: number; extraCheck?: () => boolean }> = [];
  private poiMarkers: Array<{ poi: PoiDef; beacon: THREE.Mesh }> = [];
  private torchFlames: THREE.Mesh[] = [];

  private zoomDist = DEFAULT_ZOOM_DIST;
  private targetZoomDist = DEFAULT_ZOOM_DIST;
  private encounterCooldownMs = 0;
  private heroMoving = false;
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
  private frameTimes: number[] = [];
  private fpsEmitAccumMs = 0;

  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();
  private readonly _vC = new THREE.Vector3();
  private readonly _vD = new THREE.Vector3();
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
    this.renderer.setPixelRatio(computeViewportPixelRatio(this.state.gfxQuality));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    parentEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const initialFogHex = 0x9bb7c8;
    this.scene.background = new THREE.Color(initialFogHex);
    this.sceneFog = new THREE.FogExp2(initialFogHex, BASE_FOG_DENSITY);
    this.scene.fog = this.sceneFog;

    this.camera = new THREE.PerspectiveCamera(35, w / h, 0.5, 480);
    this.fogCtrl = new FogOfWarController(initialFogHex);
    this.audio = new AudioManager(state);

    this.setupLighting();
    this.applyGfxQuality(this.state.gfxQuality, true);
    this.buildTerrainChunks();
    this.buildInfiniteHorizonPlane(initialFogHex);
    this.waterObj = createBeerLambertWater(this.state.map, this.fogCtrl.uniforms, BASE_FOG_DENSITY);
    this.scene.add(this.waterObj.mesh);
    this.buildGrassPool();
    this.buildDecalRingBuffer();
    this.buildAtmosphereParticles();

    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xe89b3c, transparent: true, opacity: 0.82 })
    );
    this.scene.add(this.routeLine);

    this.routeTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.8, 24),
      new THREE.MeshBasicMaterial({ color: 0xe89b3c, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.routeTargetRing.rotation.x = -Math.PI / 2;
    this.routeTargetRing.visible = false;
    this.scene.add(this.routeTargetRing);

    const shadowGeo = new THREE.CircleGeometry(0.68, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x070a0d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.contactShadowsInst = new THREE.InstancedMesh(shadowGeo, shadowMat, 96);
    this.contactShadowsInst.count = 0;
    this.contactShadowsInst.renderOrder = 1;
    this.contactShadowsInst.frustumCulled = false;
    this.contactShadowsInst.castShadow = false;
    this.contactShadowsInst.receiveShadow = false;
    this.scene.add(this.contactShadowsInst);

    this.positionCameraImmediate();
    const fx = this.clampFocusX(this.state.partyX);
    const fz = this.clampFocusZ(this.state.partyZ);
    this.updateChunkVisibility(fx, fz);
    this.updateGrassPool(fx, fz, true);
    this.updateAtmosphereAndLights(0);
    this.bindEvents();

    this.prevTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    void this.loadAllAssets(performance.now());
  }

  private clampFocusX(x: number): number {
    return Math.max(24, Math.min(WORLD_WIDTH - 24, x));
  }

  private clampFocusZ(z: number): number {
    return Math.max(24, Math.min(WORLD_DEPTH - 24, z));
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0xb8d2f0, 0x5c5848, 1.08);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffebd2, 1.75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 130;
    const halfFrustum = 28.0;
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.bias = -0.0007;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Strict 4-PointLight Cap (1 party lantern + 3 nearest pooled anchors, ALL castShadow=false)
    this.partyLight = new THREE.PointLight(0xff9c3b, 2.2, 22, 1.4);
    this.scene.add(this.partyLight);

    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xff9c3b, 0, 22, 1.4);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private applyGfxQuality(gfx: 'high' | 'low', initial = false): void {
    const shadowSize = gfx === 'high' ? 1024 : 512;
    const halfFrustum = gfx === 'high' ? 28.0 : 24.0;

    this.renderer.setPixelRatio(computeViewportPixelRatio(gfx));
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    // Critical Three.js live shadow reallocation fix
    if (!initial && this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }

    if (!initial) {
      const fx = this.clampFocusX(this.state.partyX);
      const fz = this.clampFocusZ(this.state.partyZ);
      this.updateGrassPool(fx, fz, true);
      if (this.naturePools.length > 0) {
        this.updateNaturePools(fx, fz, this.camera.position.z);
      }
    }
  }

  private buildInfiniteHorizonPlane(fogColorHex: number): void {
    this.horizonPlaneMat = new THREE.MeshBasicMaterial({ color: fogColorHex, fog: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), this.horizonPlaneMat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(WORLD_WIDTH * 0.5, -4.5, WORLD_DEPTH * 0.5);
    this.scene.add(plane);
  }

  private buildTerrainChunks(): void {
    const map = this.state.map;
    const texLoader = new THREE.TextureLoader();

    const loadTex = (assetPath: string, isAlbedo: boolean): THREE.Texture => {
      const t = texLoader.load(`./${assetPath}`);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      if (isAlbedo) t.colorSpace = THREE.SRGBColorSpace;
      this.ownedTextures.push(t);
      return t;
    };

    // Strictly 6 512px WebP albedo textures (+ uFogTex + shadowMap = <= 8 samplers total)
    const uAlbGrass = loadTex('assets/wartales/textures/aerial_grass_rock_albedo.webp', true);
    const uAlbSoil = loadTex('assets/wartales/textures/forest_soil_albedo.webp', true);
    const uAlbMud = loadTex('assets/wartales/textures/mud_road_albedo.webp', true);
    const uAlbAsh = loadTex('assets/wartales/textures/burned_ash_albedo.webp', true);
    const uAlbCobble = loadTex('assets/wartales/textures/cobblestone_floor_001_albedo.webp', true);
    const uAlbCliff = loadTex('assets/wartales/textures/coast_sand_rocks_02_albedo.webp', true);

    const baseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
    });
    baseMat.customProgramCacheKey = () => 'wartales_terrain_v2';
    baseMat.onBeforeCompile = (shader) => {
      shader.uniforms.uAlbGrass = { value: uAlbGrass };
      shader.uniforms.uAlbSoil = { value: uAlbSoil };
      shader.uniforms.uAlbMud = { value: uAlbMud };
      shader.uniforms.uAlbAsh = { value: uAlbAsh };
      shader.uniforms.uAlbCobble = { value: uAlbCobble };
      shader.uniforms.uAlbCliff = { value: uAlbCliff };

      shader.vertexShader =
        `attribute vec4 aTerrainWeights;\nattribute float aCobbleWeight;\n` +
        `varying vec4 vTerrainWeights;\nvarying float vCobbleWeight;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\n` +
        shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainWeights = aTerrainWeights;
        vCobbleWeight = aCobbleWeight;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * normal);`
      );

      shader.fragmentShader =
        `uniform sampler2D uAlbGrass;\nuniform sampler2D uAlbSoil;\nuniform sampler2D uAlbMud;\nuniform sampler2D uAlbAsh;\n` +
        `uniform sampler2D uAlbCobble;\nuniform sampler2D uAlbCliff;\n` +
        `varying vec4 vTerrainWeights;\nvarying float vCobbleWeight;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\n` +
        shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 tUv = vTerrainWorldPos.xz / 15.0;
        vec2 cUv = vTerrainWorldPos.xz / 4.5;
        vec4 tw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
        vec3 baseAlb =
          texture2D(uAlbGrass, tUv).rgb * tw.x +
          texture2D(uAlbSoil, tUv).rgb * tw.y +
          texture2D(uAlbMud, tUv).rgb * tw.z +
          texture2D(uAlbAsh, tUv).rgb * tw.w;

        float cobW = clamp(vCobbleWeight, 0.0, 1.0);
        if (cobW > 0.01) {
          vec3 cobAlb = texture2D(uAlbCobble, cUv).rgb * 1.15;
          baseAlb = mix(baseAlb, cobAlb, cobW);
        }

        // Conditional triplanar strictly for steep mountain cliffs (>24 deg): zero extra bandwidth on flat ground
        vec3 wn = normalize(vTerrainWorldNormal);
        float cliffFactor = smoothstep(0.91, 0.78, wn.y);
        if (cliffFactor > 0.01) {
          vec3 blendW = abs(wn);
          blendW = pow(blendW, vec3(4.0));
          blendW /= max(0.0001, blendW.x + blendW.y + blendW.z);
          vec3 triX = texture2D(uAlbCliff, vTerrainWorldPos.zy / 11.0).rgb;
          vec3 triY = texture2D(uAlbCliff, vTerrainWorldPos.xz / 11.0).rgb;
          vec3 triZ = texture2D(uAlbCliff, vTerrainWorldPos.xy / 11.0).rgb;
          vec3 cliffAlb = triX * blendW.x + triY * blendW.y + triZ * blendW.z;
          baseAlb = mix(baseAlb, cliffAlb * 1.16, cliffFactor * (1.0 - cobW * 0.9));
        }

        diffuseColor.rgb *= mix(vec3(1.0), baseAlb * 1.50, 0.84);`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec4 rtw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
        float analRgh = clamp(dot(rtw, vec4(0.89, 0.91, 0.84, 0.94)), 0.84, 0.94);
        roughnessFactor = max(roughnessFactor, analRgh);`
      );
    };

    const terrainMat = applyFogOfWar(baseMat, this.fogCtrl.uniforms);

    const cZ1 = new THREE.Color(0x9ab377);
    const cZ2 = new THREE.Color(0x7c8663);
    const cZ3 = new THREE.Color(0x736f79);
    const cRoad = new THREE.Color(0xb29f82);
    const cMud = new THREE.Color(0x71614c);
    const cSpore = new THREE.Color(0x8e6fa3);
    const cBank = new THREE.Color(0x928567);
    const cBed = new THREE.Color(0x4b453a);
    const cFort = new THREE.Color(0x9cb17c);
    const cCobble = new THREE.Color(0xbab4a8);
    const cRidge = new THREE.Color(0x7e7972);
    const cVista = new THREE.Color(0x6c7c69);
    const scratch = new THREE.Color();

    const startX = -SKIRT_SIZE;
    const endX = WORLD_WIDTH + SKIRT_SIZE; // -80..720 (800m)
    const startZ = -SKIRT_SIZE;
    const endZ = WORLD_DEPTH + SKIRT_SIZE; // -80..1040 (1120m)

    for (let z0 = startZ; z0 < endZ; z0 += TERRAIN_CHUNK_SIZE) {
      const z1 = Math.min(endZ, z0 + TERRAIN_CHUNK_SIZE);
      const segZ = Math.max(1, Math.round((z1 - z0) / 4));
      for (let x0 = startX; x0 < endX; x0 += TERRAIN_CHUNK_SIZE) {
        const x1 = Math.min(endX, x0 + TERRAIN_CHUNK_SIZE);
        const segX = Math.max(1, Math.round((x1 - x0) / 4));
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

        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          pos.setY(i, map.getHeight(x, z));

          // Analytical surface normal guarantees 100% seamless shading across chunk seams
          const n = map.getNormal(x, z);
          norm.setXYZ(i, n.x, n.y, n.z);

          const w = map.getBiomeWeights(x, z);
          const road = map.getRoadBlend(x, z);
          const cob = map.getCobbleWeight(x, z);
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

          if (inFort) scratch.lerp(cFort, 0.55);
          if (cob > 0.02) scratch.lerp(cCobble, cob * 0.85);
          if (isRidge) scratch.lerp(cRidge, 0.72);
          if (w.mud > 0.02) scratch.lerp(cMud, w.mud * 0.72);
          if (w.spore > 0.02) scratch.lerp(cSpore, w.spore * 0.65);
          if (road > 0.02) scratch.lerp(cRoad, road * 0.8);
          if (rInfo.inRiver) scratch.lerp(cBed, 0.82);
          else if (rInfo.bankDist < 3.5) scratch.lerp(cBank, (1 - rInfo.bankDist / 3.5) * 0.72);

          const outX = Math.max(0, -x, x - WORLD_WIDTH);
          const outZ = Math.max(0, -z, z - WORLD_DEPTH);
          const outDist = Math.hypot(outX, outZ);
          if (outDist > 0) scratch.lerp(cVista, Math.min(1, outDist / SKIRT_SIZE) * 0.45);

          colors[i * 3] = scratch.r;
          colors[i * 3 + 1] = scratch.g;
          colors[i * 3 + 2] = scratch.b;

          // 4 base albedo weights: (aerial_grass_rock, forest_soil, mud_road, burned_ash)
          const slopeFactor = Math.max(0, Math.min(1, (1 - n.y) * 4.5));
          const wGrass = Math.max(0.05, w.z1 * 0.85 + w.z2 * 0.25 - road * 0.5 - w.mud * 0.4) * (1 - slopeFactor * 0.5);
          const wSoil = Math.max(0.02, w.z1 * 0.25 + w.z2 * 0.45);
          const wMud = Math.max(road * 0.95, w.mud * 0.92, w.z2 * 0.35);
          const wAsh = w.z3 * 0.95;

          const sumW = Math.max(0.0001, wGrass + wSoil + wMud + wAsh);
          weights[i * 4] = wGrass / sumW;
          weights[i * 4 + 1] = wSoil / sumW;
          weights[i * 4 + 2] = wMud / sumW;
          weights[i * 4 + 3] = wAsh / sumW;
          cobbleWeights[i] = cob;
        }

        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.setAttribute('aTerrainWeights', new THREE.BufferAttribute(weights, 4));
        geom.setAttribute('aCobbleWeight', new THREE.BufferAttribute(cobbleWeights, 1));
        geom.computeBoundingBox();
        geom.computeBoundingSphere();

        const chunkMesh = new THREE.Mesh(geom, terrainMat);
        chunkMesh.receiveShadow = true;
        chunkMesh.castShadow = false;
        chunkMesh.frustumCulled = true;
        this.scene.add(chunkMesh);
        this.terrainChunks.push({ obj: chunkMesh, minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
      }
    }
  }

  private buildGrassPool(): void {
    // 1-draw-call Cross-Quad (4 tris/tuft) camera-following 3D Grass Ring
    const p1 = new THREE.PlaneGeometry(1.38, 0.88).translate(0, 0.40, 0);
    const p2 = new THREE.PlaneGeometry(1.38, 0.88).rotateY(Math.PI / 3).translate(0, 0.40, 0);
    const crossGeo = mergeGeometries([p1, p2], false) ?? p1;

    const grassTex = createGrassTuftTexture();
    this.ownedTextures.push(grassTex);

    const mat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        map: grassTex,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.9,
        metalness: 0.02,
      }),
      this.fogCtrl.uniforms
    );

    this.grassInst = new THREE.InstancedMesh(crossGeo, mat, MAX_GRASS_COUNT);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_GRASS_COUNT; i++) {
      this._grassDummy.position.set(0, -80, 0);
      this._grassDummy.scale.setScalar(0);
      this._grassDummy.updateMatrix();
      this.grassInst.setMatrixAt(i, this._grassDummy.matrix);
      this.grassInst.setColorAt(i, white);
    }
    this.grassInst.instanceMatrix.needsUpdate = true;
    if (this.grassInst.instanceColor) this.grassInst.instanceColor.needsUpdate = true;
    this.grassInst.count = 0;
    this.grassInst.castShadow = false;
    this.grassInst.receiveShadow = false;
    this.grassInst.frustumCulled = false;
    this.scene.add(this.grassInst);
  }

  private updateGrassPool(focusX: number, focusZ: number, force = false): void {
    if (!force && Math.hypot(focusX - this.lastGrassX, focusZ - this.lastGrassZ) < 3.0) {
      return;
    }
    this.lastGrassX = focusX;
    this.lastGrassZ = focusZ;

    const map = this.state.map;
    const limit = this.state.gfxQuality === 'high' ? MAX_GRASS_COUNT : LOW_GRASS_COUNT;
    const snapX = Math.floor(focusX / GRASS_CELL_M) * GRASS_CELL_M;
    const snapZ = Math.floor(focusZ / GRASS_CELL_M) * GRASS_CELL_M;
    const radSq = GRASS_RADIUS_M * GRASS_RADIUS_M;

    let writeIdx = 0;
    for (let dz = -GRASS_RADIUS_M; dz <= GRASS_RADIUS_M && writeIdx < limit; dz += GRASS_CELL_M) {
      for (let dx = -GRASS_RADIUS_M; dx <= GRASS_RADIUS_M && writeIdx < limit; dx += GRASS_CELL_M) {
        if (dx * dx + dz * dz > radSq) continue;
        const cellX = snapX + dx;
        const cellZ = snapZ + dz;
        const ix = Math.round(cellX / GRASS_CELL_M);
        const iz = Math.round(cellZ / GRASS_CELL_M);

        const h0 = cellHash01(ix, iz, 17);
        const h1 = cellHash01(ix, iz, 53);
        const gx = cellX + (h0 - 0.5) * (GRASS_CELL_M * 0.85);
        const gz = cellZ + (h1 - 0.5) * (GRASS_CELL_M * 0.85);
        if (gx < 8 || gx > WORLD_WIDTH - 8 || gz < 8 || gz > WORLD_DEPTH - 8) continue;

        if (map.getRoadBlend(gx, gz) > 0.25) continue;
        if (map.riverInfoAt(gx, gz).bankDist < 1.2) continue;
        if (map.getCobbleWeight(gx, gz) > 0.2) continue;

        const w = map.getBiomeWeights(gx, gz);
        if (w.z3 > 0.4) continue;

        const n = map.getNormal(gx, gz);
        if (n.y < 0.927) continue; // > 22 deg steep slope -> zero grass
        if (map.isSolidAt(gx, gz, 0.25, this.state.gatekeepersDefeated)) continue;

        const h2 = cellHash01(ix, iz, 91);
        const y = map.getHeight(gx, gz);
        const sc = (0.78 + h2 * 0.45) * (1.0 - w.z2 * 0.15);

        this._grassDummy.position.set(gx, y - 0.04, gz);
        this._grassDummy.rotation.set(0, h0 * Math.PI * 2, 0);
        this._grassDummy.scale.set(sc, sc * (0.85 + h1 * 0.35), sc);
        this._grassDummy.updateMatrix();
        this.grassInst.setMatrixAt(writeIdx, this._grassDummy.matrix);

        if (w.z2 > 0.45) {
          this._grassColor.setHex(0x889968);
        } else if (h2 > 0.72) {
          this._grassColor.setHex(0xd4be78); // warm meadow tip
        } else {
          this._grassColor.setHex(0xffffff);
        }
        this.grassInst.setColorAt(writeIdx, this._grassColor);
        writeIdx++;
      }
    }

    this.grassCountActive = writeIdx;
    this.grassInst.count = writeIdx;
    this.grassInst.visible = writeIdx > 0;
    if (writeIdx > 0) {
      this.grassInst.instanceMatrix.needsUpdate = true;
      if (this.grassInst.instanceColor) this.grassInst.instanceColor.needsUpdate = true;
    }
  }

  private buildDecalRingBuffer(): void {
    const geo = new THREE.PlaneGeometry(0.95, 1.45);
    geo.rotateX(-Math.PI / 2);
    const tex = createDecalTexture();
    this.ownedTextures.push(tex);
    const mat = applyFogOfWar(
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      this.fogCtrl.uniforms
    );
    this.trackDecalsInst = new THREE.InstancedMesh(geo, mat, DECAL_POOL_SIZE);
    this.trackDecalsInst.count = DECAL_POOL_SIZE;
    this.trackDecalsInst.renderOrder = 1;
    this.trackDecalsInst.frustumCulled = false;
    this.trackDecalsInst.castShadow = false;
    this.trackDecalsInst.receiveShadow = false;

    this._decalDummy.position.set(0, -50, 0);
    this._decalDummy.scale.setScalar(0);
    this._decalDummy.updateMatrix();
    for (let i = 0; i < DECAL_POOL_SIZE; i++) {
      this.trackDecalsInst.setMatrixAt(i, this._decalDummy.matrix);
    }
    this.trackDecalsInst.instanceMatrix.needsUpdate = true;
    this.scene.add(this.trackDecalsInst);
  }

  private stampTrackDecal(x: number, z: number, moveDx: number, moveDz: number): void {
    const yaw = Math.atan2(moveDx, moveDz);
    const sideSign = this.decalLeftSide ? -1 : 1;
    this.decalLeftSide = !this.decalLeftSide;
    const len = Math.max(0.001, Math.hypot(moveDx, moveDz));
    const sx = (-moveDz / len) * 0.42 * sideSign;
    const sz = (moveDx / len) * 0.42 * sideSign;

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
    this._decalDummy.scale.setScalar(this.state.transport === 'cart' ? 1.15 : 0.85);
    this._decalDummy.updateMatrix();

    this.trackDecalsInst.setMatrixAt(this.trackDecalIdx, this._decalDummy.matrix);
    this.trackDecalIdx = (this.trackDecalIdx + 1) % DECAL_POOL_SIZE;
    this.trackDecalsInst.instanceMatrix.needsUpdate = true;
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
    this.particlesMat = new THREE.PointsMaterial({
      color: 0xa46eff,
      size: 0.24,
      transparent: true,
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
    const idx = this.shadowAllocCount++;
    if (idx < 96) {
      this.contactShadowsInst.count = this.shadowAllocCount;
      this.setContactShadow(idx, x, y, z, scale, visible);
    }
    return idx;
  }

  private setContactShadow(idx: number, x: number, y: number, z: number, scale = 1.0, visible = true): void {
    if (idx < 0 || idx >= 96) return;
    this._shadowDummy.position.set(x, y + 0.03, z);
    this._shadowDummy.rotation.set(0, 0, 0);
    this._shadowDummy.scale.setScalar(visible ? scale : 0);
    this._shadowDummy.updateMatrix();
    this.contactShadowsInst.setMatrixAt(idx, this._shadowDummy.matrix);
    this.shadowDirty = true;
  }

  private async loadAllAssets(startTimeMs: number): Promise<void> {
    const loader = createWartalesGltfLoader();
    const loadG = (assetPath: string): Promise<GLTF> => loader.loadAsync(`./${assetPath}`);

    const [
      mixamoClipsGltf,
      quaterniusAnimsGltf,
      torinGltf,
      rowanGltf,
      bramwellGltf,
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
      cowGltf,
      horseGltf,
      wallBrickGltf,
      wallPlasterGltf,
      wallPlasterDoorGltf,
      wallPlasterWinGltf,
      wallArchGltf,
      roof4x6Gltf,
      overhangPlasterGltf,
      propSupportGltf,
      propBrick2Gltf,
      propBrick3Gltf,
      floorBrickGltf,
      roofLogGltf,
      crateGltf,
      wagonGltf,
      fenceGltf,
      metalFenceGltf,
      pine1Gltf,
      pine2Gltf,
      common1Gltf,
      common2Gltf,
      twisted1Gltf,
      dead1Gltf,
      dead2Gltf,
      rock1Gltf,
      rock2Gltf,
      rock3Gltf,
      bushGltf,
      mushroomGltf,
    ] = await Promise.all([
      loadG('assets/wartales/animations/mixamo_clips.glb'),
      loadG('assets/wartales/npcs/quaternius_anims.glb'),
      loadG('assets/wartales/characters/torin_paladin.glb'),
      loadG('assets/wartales/characters/rowan_erika.glb'),
      loadG('assets/wartales/characters/bramwell_brute.glb'),
      loadG('assets/wartales/characters/oona_arissa.glb'),
      loadG('assets/wartales/characters/guard_castle.glb'),
      loadG('assets/wartales/npcs/Female_Peasant.glb'),
      loadG('assets/wartales/npcs/Female_Ranger.glb'),
      loadG('assets/wartales/npcs/Male_Peasant.glb'),
      loadG('assets/wartales/npcs/Male_Ranger.glb'),
      loadG('assets/wartales/characters/mob_romero.glb'),
      loadG('assets/wartales/characters/mob_zombiegirl.glb'),
      loadG('assets/wartales/characters/mob_drake.glb'),
      loadG('assets/wartales/characters/mob_parasite.glb'),
      loadG('assets/wartales/characters/mob_maynard.glb'),
      loadG('assets/wartales/characters/mob_brady.glb'),
      loadG('assets/wartales/characters/mob_skeletonzombie.glb'),
      loadG('assets/wartales/characters/mob_warzombie.glb'),
      loadG('assets/wartales/characters/boss_maw.glb'),
      loadG('assets/wartales/characters/boss_warrok.glb'),
      loadG('assets/wartales/characters/boss_mutant.glb'),
      loadG('assets/wartales/animals/Donkey.glb'),
      loadG('assets/wartales/animals/Wolf.glb'),
      loadG('assets/wartales/animals/Stag.glb'),
      loadG('assets/wartales/animals/Fox.glb'),
      loadG('assets/wartales/animals/Cow.glb'),
      loadG('assets/wartales/animals/Horse.glb'),
      loadG('assets/wartales/village/Wall_UnevenBrick_Straight.glb'),
      loadG('assets/wartales/village/Wall_Plaster_Straight.glb'),
      loadG('assets/wartales/village/Wall_Plaster_Door_Round.glb'),
      loadG('assets/wartales/village/Wall_Plaster_Window_Wide_Flat.glb'),
      loadG('assets/wartales/village/Wall_Arch.glb'),
      loadG('assets/wartales/village/Roof_RoundTiles_4x6.glb'),
      loadG('assets/wartales/village/Overhang_Roof_Plaster.glb'),
      loadG('assets/wartales/village/Prop_Support.glb'),
      loadG('assets/wartales/village/Prop_Brick2.glb'),
      loadG('assets/wartales/village/Prop_Brick3.glb'),
      loadG('assets/wartales/village/Floor_UnevenBrick.glb'),
      loadG('assets/wartales/village/Roof_Log.glb'),
      loadG('assets/wartales/village/Prop_Crate.glb'),
      loadG('assets/wartales/village/Prop_Wagon.glb'),
      loadG('assets/wartales/village/Prop_WoodenFence_Single.glb'),
      loadG('assets/wartales/village/Prop_MetalFence_Simple.glb'),
      loadG('assets/wartales/nature/Pine_1.glb'),
      loadG('assets/wartales/nature/Pine_2.glb'),
      loadG('assets/wartales/nature/CommonTree_1.glb'),
      loadG('assets/wartales/nature/CommonTree_2.glb'),
      loadG('assets/wartales/nature/TwistedTree_1.glb'),
      loadG('assets/wartales/nature/DeadTree_1.glb'),
      loadG('assets/wartales/nature/DeadTree_2.glb'),
      loadG('assets/wartales/nature/Rock_Medium_1.glb'),
      loadG('assets/wartales/nature/Rock_Medium_2.glb'),
      loadG('assets/wartales/nature/Rock_Medium_3.glb'),
      loadG('assets/wartales/nature/Bush_Common.glb'),
      loadG('assets/wartales/nature/Mushroom_Common.glb'),
    ]);

    if (this.destroyed) return;

    for (const animGltf of [
      torinGltf,
      rowanGltf,
      bramwellGltf,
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
      cowGltf,
      horseGltf,
    ]) {
      optimizeSkinnedTemplate(animGltf.scene);
    }

    const mixamoClips = mixamoClipsGltf.animations;
    const npcClips = quaterniusAnimsGltf.animations;

    // 1. Reworked 90x64m Ashenford Fortress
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
        cowGltf,
        horseGltf,
      },
      this.fogCtrl.uniforms,
      (src) => SkeletonUtils.clone(src)
    );
    this.scene.add(villageRes.group);
    this.torchFlames.push(...villageRes.flameMeshes);
    this.firePositions.push(...villageRes.firePositions);
    for (const lu of villageRes.livestockUnits) {
      this.cullableUnits.push({ root: lu.root, shadowIdx: -1, shadowScale: 1.0, mixer: lu.mixer, visRadius: 24, animRadius: 20 });
    }
    for (const p of villageRes.lightAnchors) {
      this.lightAnchors.push({ pos: p, color: 0xff9b3b, intensity: 4.2, distance: 20 });
    }

    // 2. Dynamic View-Window Instanced Nature Pools (~600-tri trees, 70-110 active with Z1 autumn tints + cliff boulders + river props)
    const natureAssets: Record<string, { scene: THREE.Object3D; tint?: number; strength?: number; isTree: boolean }> = {
      pine1: { scene: pine1Gltf.scene, tint: 0x3b5830, strength: 0.22, isTree: true },
      pine2: { scene: pine2Gltf.scene, tint: 0x3f5d32, strength: 0.22, isTree: true },
      common1: { scene: common1Gltf.scene, tint: 0x56713b, strength: 0.22, isTree: true },
      common2: { scene: common2Gltf.scene, tint: 0x5c753d, strength: 0.22, isTree: true },
      twisted1: { scene: twisted1Gltf.scene, tint: 0x4b4840, strength: 0.3, isTree: true },
      dead1: { scene: dead1Gltf.scene, tint: 0x423d3e, strength: 0.25, isTree: true },
      dead2: { scene: dead2Gltf.scene, tint: 0x3d3839, strength: 0.25, isTree: true },
      rock1: { scene: rock1Gltf.scene, tint: 0x625e57, strength: 0.25, isTree: false },
      rock2: { scene: rock2Gltf.scene, tint: 0x595551, strength: 0.25, isTree: false },
      rock3: { scene: rock3Gltf.scene, tint: 0x4d4a4e, strength: 0.28, isTree: false },
      bush: { scene: bushGltf.scene, tint: 0x456838, strength: 0.85, isTree: false },
      mushroom: { scene: mushroomGltf.scene, tint: 0x7c4a9c, strength: 0.35, isTree: false },
    };

    const pickTreeColorHex = (zone: 1 | 2 | 3, kind: string, v: number): number => {
      if (zone === 3) return v < 0.5 ? 0xb4afa8 : 0x99938f;
      if (zone === 2) return v < 0.5 ? 0x8ea17b : 0xa39f85;
      if (kind.startsWith('common')) {
        if (v < 0.32) return 0xc99c4a; // warm autumn ochre
        if (v < 0.62) return 0xb8ad58; // olive gold
        return 0xa0ba75;
      }
      if (v < 0.25) return 0x9ab56e;
      if (v < 0.75) return 0xadc27c;
      return 0xbcb162;
    };

    const dummy = new THREE.Object3D();
    const entriesByKind = new Map<string, NaturePoolEntry[]>();
    const addNatureEntry = (kind: string, x: number, z: number, matrix: THREE.Matrix4, colorHex = 0xffffff) => {
      let arr = entriesByKind.get(kind);
      if (!arr) {
        arr = [];
        entriesByKind.set(kind, arr);
      }
      arr.push({ x, z, matrix, colorHex });
    };

    const treeScaleMult = (kind: string): number => (kind === 'twisted1' ? 0.55 : kind.startsWith('dead') ? 0.8 : 1.0);
    for (const t of [...this.state.map.trees, ...this.state.map.vistaTrees, ...this.state.map.cliffPines]) {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale * treeScaleMult(t.kind));
      dummy.updateMatrix();
      addNatureEntry(t.kind, t.x, t.z, dummy.matrix.clone(), pickTreeColorHex(t.zone, t.kind, t.tintVariant));
    }
    for (const p of [...this.state.map.props, ...this.state.map.cliffBoulders, ...this.state.map.riverProps]) {
      const baseSc = p.kind === 'mushroom' ? 1.45 : p.kind === 'bush' ? 0.95 : 0.9;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale * baseSc);
      dummy.updateMatrix();
      addNatureEntry(p.kind, p.x, p.z, dummy.matrix.clone(), 0xffffff);
    }

    const whiteCol = new THREE.Color(0xffffff);
    for (const [kind, entries] of entriesByKind) {
      const info = natureAssets[kind];
      if (!info || entries.length === 0) continue;
      info.scene.updateMatrixWorld(true);
      const tintColor = info.tint !== undefined ? new THREE.Color(info.tint) : null;
      const poolMeshes: NaturePool['meshes'] = [];

      info.scene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry || !mesh.material) return;
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const mat = srcMat.clone();
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map && mat.vertexColors) mat.vertexColors = false;
          mat.roughness = Math.max(mat.roughness ?? 0.85, 0.85);
          mat.metalness = Math.min(mat.metalness ?? 0.08, 0.22);
          if (tintColor) mat.color.lerp(tintColor, info.strength ?? 0.22);
        }
        applyFogOfWar(mat, this.fogCtrl.uniforms);

        const inst = new THREE.InstancedMesh(mesh.geometry, mat, entries.length);
        // Pre-allocate instanceColor so Three compiles USE_INSTANCING_COLOR cleanly on frame 1
        for (let i = 0; i < entries.length; i++) {
          inst.setColorAt(i, whiteCol);
        }
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.count = 0;
        inst.visible = false;
        inst.castShadow = false;
        inst.receiveShadow = false;
        inst.frustumCulled = false;
        this.scene.add(inst);

        const mName = (mat.name || '').toLowerCase();
        const tintable = info.isTree && !mName.includes('bark');
        poolMeshes.push({ inst, localMatrix: mesh.matrixWorld.clone(), tintable });
      });

      if (poolMeshes.length > 0) {
        this.naturePools.push({ kind, isTree: info.isTree, entries, meshes: poolMeshes });
      }
    }

    // 3. Instanced Arched Wooden Bridges (3 draw calls covering all 6 bridges)
    const plankMats: THREE.Matrix4[] = [];
    const postMats: THREE.Matrix4[] = [];
    const pierMats: THREE.Matrix4[] = [];
    for (const b of this.state.map.bridges) {
      const span = b.halfLength * 2;
      const width = b.halfWidth * 1.4;
      const plankCount = 16;
      for (let i = 0; i < plankCount; i++) {
        const u = (i + 0.5) / plankCount;
        const zOff = (u - 0.5) * span;
        const t = Math.max(0, 1 - Math.abs(zOff) / b.halfLength);
        const deckY = 0.28 + Math.sin(t * Math.PI * 0.5) * 0.72;
        const slope = Math.cos(t * Math.PI * 0.5) * (zOff >= 0 ? -0.15 : 0.15);

        dummy.position.set(b.x, deckY - 0.06, b.z + zOff);
        dummy.rotation.set(slope, 0, 0);
        dummy.scale.set(width, 0.2, span / plankCount - 0.06);
        dummy.updateMatrix();
        plankMats.push(dummy.matrix.clone());

        if (i % 3 === 0 || i === plankCount - 1) {
          for (const sx of [-width * 0.48, width * 0.48]) {
            dummy.position.set(b.x + sx, deckY + 0.4, b.z + zOff);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.26, 0.9, 0.26);
            dummy.updateMatrix();
            postMats.push(dummy.matrix.clone());
          }
        }
      }
      for (const sx of [-width * 0.48, width * 0.48]) {
        dummy.position.set(b.x + sx, 1.08, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.18, 0.16, span);
        dummy.updateMatrix();
        postMats.push(dummy.matrix.clone());
      }
      for (const sz of [-b.halfLength + 0.4, b.halfLength - 0.4]) {
        dummy.position.set(b.x, -0.22, b.z + sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(width + 0.6, 1.4, 1.1);
        dummy.updateMatrix();
        pierMats.push(dummy.matrix.clone());
      }
    }
    const bridgeWoodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.9, metalness: 0.05 }), this.fogCtrl.uniforms);
    const bridgeTrimMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3c2718, roughness: 0.92, metalness: 0.05 }), this.fogCtrl.uniforms);
    const bridgeStoneMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5e5c56, roughness: 0.92, metalness: 0.06 }), this.fogCtrl.uniforms);
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const addInstancedBox = (mats: THREE.Matrix4[], mat: THREE.Material, cast: boolean, recv: boolean, groupTarget?: THREE.Group) => {
      const im = new THREE.InstancedMesh(unitBoxGeo, mat, mats.length);
      mats.forEach((m, idx) => im.setMatrixAt(idx, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = cast;
      im.receiveShadow = recv;
      im.frustumCulled = true;
      (groupTarget ?? this.scene).add(im);
    };
    addInstancedBox(plankMats, bridgeWoodMat, true, true);
    addInstancedBox(postMats, bridgeTrimMat, false, false);
    addInstancedBox(pierMats, bridgeStoneMat, false, true);

    // 4. Sculpted Chokepoint Archways & Barricades (Bridge of Thorns @ z=560 & Ash-Gate Crossing @ z=280)
    this.buildChokepointCrossings(
      bridgeWoodMat,
      bridgeTrimMat,
      wallArchGltf.scene,
      metalFenceGltf.scene,
      rock2Gltf.scene,
      rock3Gltf.scene,
      floorBrickGltf.scene
    );

    // 5. Rich Hand-Crafted Waystation Sanctuaries, Watchtower/POI Dioramas, Salvage & Boss Crater
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const wsGroup = new THREE.Group();
      const y = this.state.map.getHeight(ws.x, ws.z);

      const wagon = wagonGltf.scene.clone();
      prepareMatteMaterials(wagon, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      wagon.position.set(ws.x + 3.8, y, ws.z - 1.2);
      wagon.scale.setScalar(0.95);
      wagon.rotation.y = -0.55;
      wsGroup.add(wagon);

      const canopy = overhangPlasterGltf.scene.clone();
      prepareMatteMaterials(canopy, this.fogCtrl.uniforms, { tintHex: 0x735238, tintStrength: 0.35, castShadow: false, receiveShadow: true });
      canopy.position.set(ws.x - 3.6, y + 2.4, ws.z + 1.0);
      canopy.rotation.y = 0.4;
      canopy.scale.set(1.4, 1.0, 1.4);
      wsGroup.add(canopy);

      const sup = propSupportGltf.scene.clone();
      prepareMatteMaterials(sup, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      sup.position.set(ws.x - 3.6, y, ws.z + 1.0);
      sup.rotation.y = 0.4;
      sup.scale.set(1.3, 1.2, 1.3);
      wsGroup.add(sup);

      const crates = crateGltf.scene.clone();
      prepareMatteMaterials(crates, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      crates.position.set(ws.x - 2.6, y, ws.z - 1.6);
      crates.scale.setScalar(1.3);
      wsGroup.add(crates);

      const hearth = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.17, 5, 10).rotateX(Math.PI / 2), bridgeStoneMat);
      hearth.position.set(ws.x - 1.3, y + 0.12, ws.z - 0.4);
      wsGroup.add(hearth);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.96, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
      flame.position.set(ws.x - 1.3, y + 0.5, ws.z - 0.4);
      wsGroup.add(flame);
      this.torchFlames.push(flame);

      const fPos = new THREE.Vector3(ws.x - 1.3, y + 1.5, ws.z - 0.4);
      this.firePositions.push(fPos);
      this.lightAnchors.push({ pos: fPos, color: 0xff9838, intensity: 4.6, distance: 22 });

      this.scene.add(wsGroup);
      this.cullableLandmarks.push({ obj: wsGroup, x: ws.x, z: ws.z, maxDistSq: 120 * 120 });
    }

    const bossY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    const bossColsGroup = new THREE.Group();
    for (const [ox, oz] of [[-8.5, -6.5], [8.5, -6.5], [-9.0, 6.5], [8.5, 6.5]]) {
      const rock = rock3Gltf.scene.clone();
      prepareMatteMaterials(rock, this.fogCtrl.uniforms, { tintHex: 0x3e3748, tintStrength: 0.45, castShadow: false, receiveShadow: false });
      rock.position.set(BOSS_CRATER_POS.x + ox, this.state.map.getHeight(BOSS_CRATER_POS.x + ox, BOSS_CRATER_POS.z + oz) - 0.2, BOSS_CRATER_POS.z + oz);
      rock.scale.set(1.6, 2.8, 1.6);
      bossColsGroup.add(rock);
    }
    this.scene.add(bossColsGroup);
    this.cullableLandmarks.push({ obj: bossColsGroup, x: BOSS_CRATER_POS.x, z: BOSS_CRATER_POS.z, maxDistSq: 125 * 125 });
    this.lightAnchors.push({ pos: new THREE.Vector3(BOSS_CRATER_POS.x, bossY + 2.4, BOSS_CRATER_POS.z), color: 0x9b4dca, intensity: 5.2, distance: 24 });

    for (const poi of this.state.map.pois) {
      const poiGroup = new THREE.Group();
      const py = this.state.map.getHeight(poi.x, poi.z);

      if (poi.kind === 'watchtower') {
        const towerBase = new THREE.Mesh(new THREE.BoxGeometry(3.6, 4.8, 3.6).translate(0, 2.4, 0), bridgeStoneMat);
        towerBase.position.set(poi.x, py, poi.z);
        poiGroup.add(towerBase);

        for (const [rx, rz, sc, src] of [
          [-2.8, 1.4, 1.5, propBrick2Gltf.scene],
          [2.4, -1.8, 1.4, propBrick3Gltf.scene],
        ] as const) {
          const rub = src.clone();
          prepareMatteMaterials(rub, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
          rub.position.set(poi.x + rx, py, poi.z + rz);
          rub.scale.setScalar(sc);
          poiGroup.add(rub);
        }

        const boulder = rock1Gltf.scene.clone();
        prepareMatteMaterials(boulder, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
        boulder.position.set(poi.x - 3.6, py, poi.z - 2.2);
        boulder.scale.setScalar(2.4);
        poiGroup.add(boulder);

        const pine = pine2Gltf.scene.clone();
        prepareMatteMaterials(pine, this.fogCtrl.uniforms, { tintHex: 0x455e36, tintStrength: 0.25, castShadow: false, receiveShadow: false });
        pine.position.set(poi.x + 3.4, py, poi.z + 2.4);
        pine.rotation.set(0.12, 0.8, 0.08);
        poiGroup.add(pine);
      } else {
        const landmarkProp = (poi.kind === 'convoy' ? wagonGltf.scene : rock3Gltf.scene).clone();
        prepareMatteMaterials(landmarkProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
        landmarkProp.position.set(poi.x, py, poi.z);
        landmarkProp.scale.setScalar(poi.kind === 'convoy' ? 1.1 : 2.1);
        poiGroup.add(landmarkProp);
      }

      const crateProp = crateGltf.scene.clone();
      prepareMatteMaterials(crateProp, this.fogCtrl.uniforms, { tintHex: 0x8f6b43, tintStrength: 0.28, castShadow: false, receiveShadow: true });
      crateProp.position.set(poi.x + 2.2, py, poi.z + 1.4);
      crateProp.scale.setScalar(1.35);
      poiGroup.add(crateProp);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36, 0),
        new THREE.MeshBasicMaterial({ color: poi.zone === 1 ? 0xe89b3c : 0x9b4dca })
      );
      beacon.position.set(poi.x, py + 3.4, poi.z);
      poiGroup.add(beacon);
      this.scene.add(poiGroup);
      this.poiMarkers.push({ poi, beacon });
      this.cullableLandmarks.push({ obj: poiGroup, x: poi.x, z: poi.z, maxDistSq: 120 * 120 });
    }

    for (const cache of this.state.map.salvageCaches) {
      if (cache.looted) continue;
      const cy = this.state.map.getHeight(cache.x, cache.z);
      const ch = crateGltf.scene.clone();
      prepareMatteMaterials(ch, this.fogCtrl.uniforms, { tintHex: 0x8f6b43, tintStrength: 0.25, castShadow: false, receiveShadow: false });
      ch.position.set(cache.x, cy, cache.z);
      ch.scale.setScalar(1.15);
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

    // 6. Mixamo Caravan + Donkey + Cart + Guards + Villagers + 27 Patrols (plus Gatekeeper Escorts) + 3 Night Stalkers + 8 Wildlife
    const spawnMixamoUnit = (
      baseScene: THREE.Object3D,
      x: number,
      z: number,
      idlePreferred: readonly string[],
      scale = 1.0,
      cullable = true,
      visRadius = 60,
      animRadius = 46,
      shadowScale = 1.0
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(root, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const shadowIdx = this.allocContactShadow(x, y, z, shadowScale, true);
      const bound = bindMixamoClips(root, mixamoClips);
      if (cullable) this.cullableUnits.push({ root, shadowIdx, shadowScale, mixer: bound.mixer, visRadius, animRadius });
      else this.activeCaravanMixers.push(bound.mixer);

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
      if (roarAction) {
        roarAction.setLoop(THREE.LoopOnce, 1);
      }
      idleAction?.play();
      bound.mixer.update(0.05);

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
        roarCooldownS: visRadius >= 75 ? 4 + Math.random() * 5 : undefined,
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
      visRadius = 60,
      animRadius = 46
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(root, this.fogCtrl.uniforms, {
        tintHex,
        tintStrength: tintHex !== undefined ? 0.48 : 0,
        castShadow: false,
        receiveShadow: false,
        skipMaterialNames: skipSkinTint ? ['Skin', 'Regular'] : [],
      });
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const shadowIdx = this.allocContactShadow(x, y, z, shadowScale, true);
      const mixer = new THREE.AnimationMixer(root);
      this.cullableUnits.push({ root, shadowIdx, shadowScale, mixer, visRadius, animRadius });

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

    this.heroUnit = spawnMixamoUnit(torinGltf.scene, START_POS.x, START_POS.z, ['idle_warior', 'idle'], 1.0, false, 99, 99, 1.0);

    const rowanPt = this.sampleBreadcrumbByDist(1.9);
    const rowanUnit = spawnMixamoUnit(rowanGltf.scene, rowanPt.x, rowanPt.z, ['idle'], 1.0, false, 99, 99, 0.95);
    this.followers.push({ unit: rowanUnit, distM: 1.9, currentSpeedMps: 0 });

    const bramPt = this.sampleBreadcrumbByDist(3.8);
    const bramUnit = spawnMixamoUnit(bramwellGltf.scene, bramPt.x, bramPt.z, ['idle_ready', 'idle'], 1.0, false, 99, 99, 1.05);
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
    attachPropToBone(bramUnit.root, 'mixamorigRightHand', torchGroup, new THREE.Vector3(-0.02, 0.08, 0.04));
    this.followers.push({ unit: bramUnit, distM: 3.8, currentSpeedMps: 0 });

    const oonaPt = this.sampleBreadcrumbByDist(5.7);
    const oonaUnit = spawnMixamoUnit(oonaGltf.scene, oonaPt.x, oonaPt.z, ['idle'], 1.0, false, 99, 99, 0.92);
    this.followers.push({ unit: oonaUnit, distM: 5.7, currentSpeedMps: 0 });

    // Donkey + Composite Rotating-Wheel Cart
    const dPt = this.sampleBreadcrumbByDist(7.6);
    const dRoot = SkeletonUtils.clone(donkeyGltf.scene);
    prepareMatteMaterials(dRoot, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    dRoot.scale.setScalar(0.40);
    const dy0 = this.state.map.getWalkHeight(dPt.x, dPt.z);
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

    // 2 Mixamo Castle Guards flanking North Gate (320, 840)
    spawnMixamoUnit(guardGltf.scene, 314.8, 842.5, ['idle', 'idle_ready'], 1.0, true, 26, 22, 0.95);
    spawnMixamoUnit(guardGltf.scene, 325.2, 842.5, ['idle', 'idle_ready'], 1.0, true, 26, 22, 0.95);

    // 3 Quaternius Animated Villagers across the central cobblestone market plaza
    const villagerBases = [femalePeasantGltf.scene, femaleRangerGltf.scene, malePeasantGltf.scene, maleRangerGltf.scene];
    const villagerTints = [0x8c4438, 0x3f6b4b, 0x455f85];
    const villagerCoords: Array<[number, number, number]> = [
      [314.5, 856.0, 0.4],
      [325.5, 858.0, -0.3],
      [316.0, 872.0, 0.8],
    ];
    villagerCoords.forEach(([vx, vz, vYaw], idx) => {
      const baseScene = villagerBases[idx % villagerBases.length];
      const tint = villagerTints[Math.floor(idx / villagerBases.length) % villagerTints.length];
      const vUnit = spawnQuaterniusUnit(baseScene, npcClips, vx, vz, 1.0, tint, true, 0.9, 24, 20);
      vUnit.root.rotation.y = vYaw;
    });

    // 27 Regular Patrols, Gatekeepers (+ Gatekeeper Escorts) & Final Boss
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

    const spawnMonster = (p: MonsterSpawnDef, isStalker = false): PatrolRuntime => {
      let unit: AnimatedUnit;
      const vRad = p.isBoss ? 80 : 54;
      const aRad = p.isBoss ? 64 : 42;
      if (p.kind === 'wolf') {
        unit = spawnQuaterniusUnit(wolfGltf.scene, wolfGltf.animations, p.homeX, p.homeZ, 0.42, isStalker ? 0x2c2038 : undefined, false, 0.9, vRad, aRad);
      } else {
        const gltf = mobGltfMap[p.kind];
        const idlePrefs = p.isBoss ? ['idle_warior', 'idle'] : ['idle_examine', 'idle'];
        const shadowScale = p.isBoss ? 2.1 : 0.95;
        unit = spawnMixamoUnit(gltf.scene, p.homeX, p.homeZ, idlePrefs, 1.0, true, vRad, aRad, shadowScale);

        if (isStalker) {
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd06bff });
          const eyeGeo = new THREE.SphereGeometry(0.042, 6, 6);
          const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
          const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
          eyeL.position.set(0.04, 0.06, 0.11);
          eyeR.position.set(-0.04, 0.06, 0.11);
          let headBone: THREE.Object3D | null = null;
          unit.root.traverse((o) => {
            if (!headBone && o.name === 'mixamorigHead') headBone = o;
          });
          if (headBone) {
            (headBone as THREE.Object3D).add(eyeL, eyeR);
          } else {
            eyeL.position.set(0.05, 1.58, 0.14);
            eyeR.position.set(-0.05, 1.58, 0.14);
            unit.root.add(eyeL, eyeR);
          }
          unit.root.visible = this.state.time.isNight();
        }
      }

      // Flanking Gatekeeper escorts (Romero + Wolf at Bridge of Thorns; Warzombie + Brady at Ash-Gate Crossing)
      if (p.isGatekeeper) {
        if (p.escortKind && mobGltfMap[p.escortKind]) {
          spawnMixamoUnit(mobGltfMap[p.escortKind].scene, p.homeX - 2.6, p.homeZ + 1.2, ['idle_examine', 'idle'], 1.0, true, 64, 48, 0.95);
        }
        if (p.secondaryEscortKind) {
          if (p.secondaryEscortKind === 'wolf') {
            spawnQuaterniusUnit(wolfGltf.scene, wolfGltf.animations, p.homeX + 2.6, p.homeZ + 1.4, 0.42, undefined, false, 0.9, 64, 48);
          } else if (mobGltfMap[p.secondaryEscortKind]) {
            spawnMixamoUnit(mobGltfMap[p.secondaryEscortKind].scene, p.homeX + 2.6, p.homeZ + 1.4, ['idle_examine', 'idle'], 1.0, true, 64, 48, 0.95);
          }
        }
      }

      return { def: p, unit, targetX: p.homeX, targetZ: p.homeZ, waitMs: 500 + Math.random() * 1200 };
    };

    for (const p of this.state.map.patrols) {
      this.patrols.push(spawnMonster(p, false));
    }
    for (const ns of this.state.map.nightStalkers) {
      this.nightStalkers.push(spawnMonster(ns, true));
    }

    // 8 Peaceful Z1 Wildlife (Stag / Fox)
    for (const w of this.state.map.wildlife) {
      const src = w.kind === 'stag' ? stagGltf : foxGltf;
      const sc = w.kind === 'stag' ? 0.38 : 0.28;
      const unit = spawnQuaterniusUnit(src.scene, src.animations, w.homeX, w.homeZ, sc, undefined, false, w.kind === 'stag' ? 1.0 : 0.65, 52, 42);
      this.wildlife.push({ def: w, unit, targetX: w.homeX, targetZ: w.homeZ, waitMs: 400 + Math.random() * 1400 });
    }

    this.syncTransportAndBarricades();
    const fx = this.clampFocusX(this.state.partyX);
    const fz = this.clampFocusZ(this.state.partyZ);
    this.updateNaturePools(fx, fz, this.camera.position.z);
    this.updateGrassPool(fx, fz, true);
    console.log(`[Perf] Wartales 640x960m Diorama built in ${(performance.now() - startTimeMs).toFixed(0)} ms`);
  }

  private buildChokepointCrossings(
    woodMat: THREE.Material,
    darkWoodMat: THREE.Material,
    archScene: THREE.Object3D,
    metalFenceScene: THREE.Object3D,
    rock2Scene: THREE.Object3D,
    rock3Scene: THREE.Object3D,
    floorBrickScene: THREE.Object3D
  ): void {
    const stoneMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5c5852, roughness: 0.92, metalness: 0.08 }), this.fogCtrl.uniforms);

    // Z1->Z2: Bridge of Thorns (stone arch + flanking boulders + timber barricade)
    const arch1 = archScene.clone();
    prepareMatteMaterials(arch1, this.fogCtrl.uniforms, { tintHex: 0x595348, tintStrength: 0.35, castShadow: false, receiveShadow: true });
    const y1 = this.state.map.getHeight(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z);
    arch1.position.set(CHOKEPOINT_1_POS.x, y1 - 0.1, CHOKEPOINT_1_POS.z);
    arch1.scale.set(5.4, 1.6, 3.6);
    this.scene.add(arch1);

    const floor1 = floorBrickScene.clone();
    prepareMatteMaterials(floor1, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
    floor1.position.set(CHOKEPOINT_1_POS.x, y1 + 0.02, CHOKEPOINT_1_POS.z);
    floor1.scale.set(3.2, 0.5, 4.5);
    this.scene.add(floor1);

    for (const side of [-1, 1]) {
      const rock = rock2Scene.clone();
      prepareMatteMaterials(rock, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      rock.position.set(CHOKEPOINT_1_POS.x + side * 8.2, this.state.map.getHeight(CHOKEPOINT_1_POS.x + side * 8.2, CHOKEPOINT_1_POS.z), CHOKEPOINT_1_POS.z);
      rock.scale.setScalar(2.6);
      this.scene.add(rock);
    }

    this.barricadeZ1 = new THREE.Group();
    const barDummy = new THREE.Object3D();
    const count = 8;
    const beamInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.55, 1.6, 0.55), woodMat, count);
    const spikeInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.2, 1.35, 5), darkWoodMat, count);
    beamInst.castShadow = true;
    spikeInst.castShadow = false;
    for (let i = 0; i < count; i++) {
      const dx = -5.25 + i * 1.5;
      barDummy.position.set(CHOKEPOINT_1_POS.x + dx, y1 + 0.8, CHOKEPOINT_1_POS.z);
      barDummy.rotation.set(0, 0, 0);
      barDummy.updateMatrix();
      beamInst.setMatrixAt(i, barDummy.matrix);

      barDummy.position.set(CHOKEPOINT_1_POS.x + dx, y1 + 1.35, CHOKEPOINT_1_POS.z + 0.55);
      barDummy.rotation.set(Math.PI / 5, 0, 0);
      barDummy.updateMatrix();
      spikeInst.setMatrixAt(i, barDummy.matrix);
    }
    beamInst.instanceMatrix.needsUpdate = true;
    spikeInst.instanceMatrix.needsUpdate = true;
    beamInst.computeBoundingSphere();
    spikeInst.computeBoundingSphere();
    this.barricadeZ1.add(beamInst, spikeInst);
    this.scene.add(this.barricadeZ1);

    // Z2->Z3: Ash-Gate Crossing (twin dark stone towers + stone arch + iron war gate + glowing violet braziers)
    const y2 = this.state.map.getHeight(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z);
    const gatePassGroup = new THREE.Group();
    const arch2 = archScene.clone();
    prepareMatteMaterials(arch2, this.fogCtrl.uniforms, { tintHex: 0x3b383f, tintStrength: 0.45, castShadow: false, receiveShadow: true });
    arch2.position.set(CHOKEPOINT_2_POS.x, y2 - 0.1, CHOKEPOINT_2_POS.z);
    arch2.scale.set(5.4, 1.65, 3.8);
    gatePassGroup.add(arch2);

    const towerGeo = new THREE.BoxGeometry(3.2, 6.2, 3.2);
    for (const side of [-1, 1]) {
      const tMesh = new THREE.Mesh(towerGeo, stoneMat);
      tMesh.position.set(CHOKEPOINT_2_POS.x + side * 6.8, y2 + 3.0, CHOKEPOINT_2_POS.z);
      gatePassGroup.add(tMesh);

      const cliffR = rock3Scene.clone();
      prepareMatteMaterials(cliffR, this.fogCtrl.uniforms, { tintHex: 0x3b3545, tintStrength: 0.4, castShadow: false, receiveShadow: true });
      cliffR.position.set(CHOKEPOINT_2_POS.x + side * 10.5, y2, CHOKEPOINT_2_POS.z);
      cliffR.scale.setScalar(2.8);
      gatePassGroup.add(cliffR);
    }
    this.scene.add(gatePassGroup);

    this.barricadeZ2 = new THREE.Group();
    const ironBarMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.85, metalness: 0.25 }), this.fogCtrl.uniforms);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.4, 0.8), ironBarMat);
    beam2.position.set(CHOKEPOINT_2_POS.x, y2 + 1.2, CHOKEPOINT_2_POS.z);
    beam2.castShadow = true;
    this.barricadeZ2.add(beam2);

    for (const sx of [-3.2, 3.2]) {
      const ironGate = metalFenceScene.clone();
      prepareMatteMaterials(ironGate, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      ironGate.position.set(CHOKEPOINT_2_POS.x + sx, y2 + 0.1, CHOKEPOINT_2_POS.z + 0.55);
      ironGate.scale.set(1.6, 1.5, 1.0);
      this.barricadeZ2.add(ironGate);
    }

    const crystalInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: 0xb65cff }),
      2
    );
    barDummy.rotation.set(0, 0, 0);
    [-6.8, 6.8].forEach((sx, idx) => {
      barDummy.position.set(CHOKEPOINT_2_POS.x + sx, y2 + 6.4, CHOKEPOINT_2_POS.z + 0.35);
      barDummy.updateMatrix();
      crystalInst.setMatrixAt(idx, barDummy.matrix);
    });
    crystalInst.instanceMatrix.needsUpdate = true;
    crystalInst.computeBoundingSphere();
    this.barricadeZ2.add(crystalInst);
    this.lightAnchors.push({ pos: new THREE.Vector3(CHOKEPOINT_2_POS.x, y2 + 2.8, CHOKEPOINT_2_POS.z + 2.0), color: 0x9b4dca, intensity: 4.5, distance: 20 });
    this.scene.add(this.barricadeZ2);
  }

  private buildCompositeCart(): void {
    this.cartRoot = new THREE.Group();
    this.cartWheelAngle = 0;

    const woodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x4d3422, roughness: 0.9, metalness: 0.06 }), this.fogCtrl.uniforms);
    const frameMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.12 }), this.fogCtrl.uniforms);
    const canvasMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xc8bca6, roughness: 0.92, metalness: 0.02 }), this.fogCtrl.uniforms);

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

    const frameParts: THREE.BufferGeometry[] = [
      paintGeo(new THREE.BoxGeometry(1.16, 0.14, 1.62).translate(0, 0.44, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.44, 1.62).translate(-0.54, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.44, 1.62).translate(0.54, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 6).rotateZ(Math.PI / 2).translate(0, 0.32, -0.48), 0x383d44),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 6).rotateZ(Math.PI / 2).translate(0, 0.32, 0.48), 0x383d44),
    ];
    const frameMesh = new THREE.Mesh(mergeGeometries(frameParts, false) ?? frameParts[0], frameMat);
    frameMesh.castShadow = true;
    this.cartRoot.add(frameMesh);

    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.57, 1.48, 12, 1, false, 0, Math.PI), canvasMat);
    hood.rotation.z = Math.PI / 2;
    hood.rotation.y = Math.PI / 2;
    hood.position.set(0, 0.88, -0.02);
    hood.castShadow = true;
    this.cartRoot.add(hood);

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

    const cPt = this.sampleBreadcrumbByDist(10.0);
    const cy0 = this.state.map.getWalkHeight(cPt.x, cPt.z);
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
    const targetArc = this.totalArcLen - followDistM;
    if (targetArc <= this.breadcrumbs[0].arcLen) {
      return { x: this.breadcrumbs[0].x, z: this.breadcrumbs[0].z };
    }
    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    if (targetArc >= last.arcLen) {
      return { x: last.x, z: last.z };
    }
    // Binary search along monotonic ascending arcLen buffer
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
      if (this.breadcrumbs.length > 220) this.breadcrumbs.shift();
    }
  }

  private setUnitMode(unit: AnimatedUnit, mode: 'idle' | 'walk' | 'run'): void {
    if (unit.activeMode === mode) return;
    const prevAction =
      unit.activeMode === 'run' ? unit.runAction ?? unit.walkAction : unit.activeMode === 'walk' ? unit.walkAction : unit.idleAction;
    unit.activeMode = mode;
    const nextAction =
      mode === 'run' ? unit.runAction ?? unit.walkAction : mode === 'walk' ? unit.walkAction : unit.idleAction;
    if (nextAction && nextAction !== prevAction) {
      nextAction.reset().fadeIn(0.16).play();
      prevAction?.fadeOut(0.16);
    }
  }

  private syncTransportAndBarricades(): void {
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
    if (this.barricadeZ1) this.barricadeZ1.visible = !this.state.gatekeepersDefeated.z1;
    if (this.barricadeZ2) this.barricadeZ2.visible = !this.state.gatekeepersDefeated.z2;
  }

  private bindEvents(): void {
    const onResize = () => {
      const w = this.parentEl.clientWidth || window.innerWidth || 1280;
      const h = this.parentEl.clientHeight || window.innerHeight || 720;
      this.renderer.setPixelRatio(computeViewportPixelRatio(this.state.gfxQuality));
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      this.keysDown.add(k);
      if (!this.state.isModalOpen && k === 't') {
        this.state.cycleTransport();
      } else if (!this.state.isModalOpen && k === 'g') {
        this.state.toggleGatekeepersDebug();
      } else if (!this.state.isModalOpen && k === 'n') {
        this.state.cycleTimeDebug();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const dom = this.renderer.domElement;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.targetZoomDist = Math.max(MIN_ZOOM_DIST, Math.min(MAX_ZOOM_DIST, this.targetZoomDist + e.deltaY * 0.035));
    };
    dom.addEventListener('wheel', onWheel, { passive: false });

    const onPointerMove = (e: PointerEvent) => {
      if (this.state.isModalOpen) return;
      const now = performance.now();
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (now - this.lastHoverTimeMs >= 60) {
        this.lastHoverTimeMs = now;
        this.emitHoverAtPointer(e.clientX, e.clientY);
      }
      if (this.isPointerDown && now - this.lastPathTimeMs >= 150) {
        this.lastPathTimeMs = now;
        this.pathToPointer();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || this.state.isModalOpen) return;
      this.isPointerDown = true;
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.lastPathTimeMs = performance.now();
      this.pathToPointer();
    };
    const onPointerUp = () => {
      this.isPointerDown = false;
    };
    const onPointerLeave = () => {
      this.isPointerDown = false;
      EventBus.emit('world:leave', undefined);
    };

    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointerleave', onPointerLeave);

    this.unsubs.push(
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => dom.removeEventListener('wheel', onWheel),
      () => dom.removeEventListener('pointermove', onPointerMove),
      () => dom.removeEventListener('pointerdown', onPointerDown),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => dom.removeEventListener('pointerleave', onPointerLeave),
      EventBus.on('state:changed', () => this.syncTransportAndBarricades()),
      EventBus.on('gfx:changed', (q) => this.applyGfxQuality(q, false))
    );
  }

  private raycastTerrainAnalytical(): WorldPoint | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    let prevT = 8;
    let prevDiff =
      origin.y +
      direction.y * prevT -
      this.state.map.getWalkHeight(origin.x + direction.x * prevT, origin.z + direction.z * prevT);

    for (let t = 9.5; t <= 240; t += 1.6) {
      const px = origin.x + direction.x * t;
      const pz = origin.z + direction.z * t;
      if (px < 0 || px > WORLD_WIDTH || pz < 0 || pz > WORLD_DEPTH) {
        prevT = t;
        continue;
      }
      const py = origin.y + direction.y * t;
      const diff = py - this.state.map.getWalkHeight(px, pz);
      if (diff <= 0 && prevDiff > 0) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = origin.x + direction.x * mid;
          const mz = origin.z + direction.z * mid;
          if (origin.y + direction.y * mid > this.state.map.getWalkHeight(mx, mz)) lo = mid;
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
    for (const p of map.pois) {
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 7.0) {
        poiName = p.name;
        break;
      }
    }

    let patrolLabel: string | undefined;
    const checkPatrolList = this.state.time.isNight() ? [...this.nightStalkers, ...this.patrols] : this.patrols;
    for (const p of checkPatrolList) {
      if (!p.unit.root.visible) continue;
      if (Math.hypot(hit.x - p.unit.root.position.x, hit.z - p.unit.root.position.z) <= (p.def.isBoss ? 3.8 : 2.5)) {
        patrolLabel = p.def.displayLabel;
        break;
      }
    }

    const rates = computeTerrainRates(terrain, this.state.transport, this.state.getPartyClasses());
    const pathResult =
      !rates.allowed || map.isSolidAt(hit.x, hit.z, 0.25, this.state.gatekeepersDefeated)
        ? { reachable: false, blockedReason: rates.reason ?? 'Blocked', waypoints: [], totalDistanceM: 0, estimatedStam: 0, estimatedSust: 0, estimatedWheelDelta: 0 }
        : findWorldPath(map, { x: this.state.partyX, z: this.state.partyZ }, hit, this.state.transport, this.state.getPartyClasses(), this.state.gatekeepersDefeated);

    EventBus.emit('world:hover', {
      worldX: hit.x,
      worldZ: hit.z,
      screenX,
      screenY,
      terrain,
      terrainLabel: meta.label,
      poiName,
      patrolLabel,
      pathResult,
    });
  }

  private pathToPointer(): void {
    const hit = this.raycastTerrainAnalytical();
    if (!hit) return;

    const map = this.state.map;
    for (const p of map.pois) {
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 7.0) {
        EventBus.emit('toast:show', { text: `${p.name} — ${p.loreText}`, tone: 'amber' });
        break;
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
        EventBus.emit('toast:show', { text: 'Heading to Bridge of Thorns barricade (Z1 Gatekeeper locks Zone 2)', tone: 'amber' });
      } else if (res.redirectedByGatekeeper === 'z2') {
        EventBus.emit('toast:show', { text: 'Heading to Ash-Gate Crossing barricade (Z2 Gatekeeper locks Zone 3)', tone: 'amber' });
      }
    } else if (res.blockedReason) {
      EventBus.emit('toast:show', { text: `${res.blockedReason} — reroute around obstacles`, tone: 'blight' });
    }
  }

  private updateChunkVisibility(focusX: number, focusZ: number): void {
    for (let i = 0; i < this.terrainChunks.length; i++) {
      const c = this.terrainChunks[i];
      const vis = distToAabb2D(focusX, focusZ, c) <= CHUNK_ACTIVE_RADIUS;
      if (c.obj.visible !== vis) c.obj.visible = vis;
    }

    if (
      this.naturePools.length > 0 &&
      (Math.hypot(focusX - this.lastCompactX, focusZ - this.lastCompactZ) >= 2.5 ||
        Math.abs(this.zoomDist - this.lastCompactZoom) >= 2.5)
    ) {
      this.updateNaturePools(focusX, focusZ, this.camera.position.z);
    }
  }

  private updateNaturePools(focusX: number, focusZ: number, _camZ: number): void {
    this.lastCompactX = focusX;
    this.lastCompactZ = focusZ;
    this.lastCompactZoom = this.zoomDist;

    const isHigh = this.state.gfxQuality === 'high';
    const viewRad = Math.min(92, this.zoomDist * 1.15 + 24);
    const halfW = Math.min(96, this.zoomDist * 0.95 + 28);
    const minZ = focusZ - viewRad;
    const maxZ = focusZ + (this.zoomDist >= 60 ? 36 : 26);

    // Total active tree budget across ALL tree pools strictly targeting 70-110 on High (~55-75 on Low)
    const totalTreeTarget = isHigh ? 96 : 64;
    const treeCandidates: number[][] = new Array(this.naturePools.length);
    let totalCandCount = 0;

    for (let pIdx = 0; pIdx < this.naturePools.length; pIdx++) {
      const pool = this.naturePools[pIdx];
      if (!pool.isTree) continue;
      const list: number[] = [];
      const entries = pool.entries;
      for (let eIdx = 0; eIdx < entries.length; eIdx++) {
        const e = entries[eIdx];
        if (Math.abs(e.x - focusX) <= halfW && e.z >= minZ && e.z <= maxZ) {
          list.push(eIdx);
        }
      }
      treeCandidates[pIdx] = list;
      totalCandCount += list.length;
    }

    let activeTrees = 0;
    const propCap = isHigh ? 24 : 16;

    for (let pIdx = 0; pIdx < this.naturePools.length; pIdx++) {
      const pool = this.naturePools[pIdx];
      const entries = pool.entries;
      let writeIdx = 0;

      if (pool.isTree) {
        const cands = treeCandidates[pIdx] ?? [];
        const quota =
          totalCandCount <= totalTreeTarget
            ? cands.length
            : Math.min(cands.length, Math.max(2, Math.round((cands.length / totalCandCount) * totalTreeTarget)));
        const stride = quota > 0 && cands.length > quota ? cands.length / quota : 1;

        for (let k = 0; k < quota && activeTrees < totalTreeTarget; k++) {
          const cIdx = Math.min(cands.length - 1, Math.floor(k * stride));
          const e = entries[cands[cIdx]];
          this._compactColor.setHex(e.colorHex);
          for (let mIdx = 0; mIdx < pool.meshes.length; mIdx++) {
            const pm = pool.meshes[mIdx];
            this._compactMat.multiplyMatrices(e.matrix, pm.localMatrix);
            pm.inst.setMatrixAt(writeIdx, this._compactMat);
            if (pm.tintable) pm.inst.setColorAt(writeIdx, this._compactColor);
          }
          writeIdx++;
          activeTrees++;
        }
      } else {
        for (let eIdx = 0; eIdx < entries.length && writeIdx < propCap; eIdx++) {
          const e = entries[eIdx];
          if (Math.abs(e.x - focusX) <= halfW && e.z >= minZ && e.z <= maxZ) {
            for (let mIdx = 0; mIdx < pool.meshes.length; mIdx++) {
              const pm = pool.meshes[mIdx];
              this._compactMat.multiplyMatrices(e.matrix, pm.localMatrix);
              pm.inst.setMatrixAt(writeIdx, this._compactMat);
            }
            writeIdx++;
          }
        }
      }

      for (let mIdx = 0; mIdx < pool.meshes.length; mIdx++) {
        const pm = pool.meshes[mIdx];
        pm.inst.count = writeIdx;
        pm.inst.visible = writeIdx > 0;
        if (writeIdx > 0) {
          pm.inst.instanceMatrix.needsUpdate = true;
          if (pm.tintable && pm.inst.instanceColor) pm.inst.instanceColor.needsUpdate = true;
        }
      }
    }

    this.lastActiveTreeCount = activeTrees;
  }

  private readonly loop = (nowMs: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDeltaMs = Math.max(0.5, nowMs - this.prevTimeMs);
    this.prevTimeMs = nowMs;
    const dt = Math.min(rawDeltaMs, 50) / 1000;

    this.trackFps(rawDeltaMs);
    this.encounterCooldownMs = Math.max(0, this.encounterCooldownMs - rawDeltaMs);
    this.dreadFlickerPhase += dt * 19.0;
    this.waterObj.material.uniforms.uTime.value = nowMs * 0.001;

    for (let i = 0; i < this.poiMarkers.length; i++) {
      this.poiMarkers[i].beacon.rotation.y += dt * 1.3;
    }
    for (let i = 0; i < this.torchFlames.length; i++) {
      const f = this.torchFlames[i];
      f.scale.y = 0.88 + Math.sin(nowMs * 0.012 + i) * 0.16;
    }

    let movedM = 0;
    let curTerrain = this.state.map.terrainAt(this.state.partyX, this.state.partyZ);

    if (this.heroUnit && !this.state.isModalOpen) {
      const step = this.updateHeroMovement(dt);
      movedM = step.movedM;
      curTerrain = step.curTerrain;
      this.state.updateTime(dt, movedM > 0.002);
      this.updateFollowersAndCart(dt);
      this.updatePatrolsStalkersAndWildlife(dt);
    } else {
      this.state.updateTime(dt, false);
    }

    for (let i = 0; i < this.activeCaravanMixers.length; i++) {
      this.activeCaravanMixers[i].update(dt);
    }

    const px = this.state.partyX;
    const pz = this.state.partyZ;
    const isLow = this.state.gfxQuality === 'low';
    for (let i = 0; i < this.cullableUnits.length; i++) {
      const cu = this.cullableUnits[i];
      const dx = cu.root.position.x - px;
      const dz = cu.root.position.z - pz;
      const distSq = dx * dx + dz * dz;
      const visRadius = isLow ? Math.min(55, cu.visRadius) : cu.visRadius;
      const animRadius = isLow ? Math.min(42, cu.animRadius) : cu.animRadius;
      const isNightStalkerHidden = cu.root.userData.nightOnly === true && !this.state.time.isNight();
      const visible = !isNightStalkerHidden && distSq <= visRadius * visRadius;
      if (cu.root.visible !== visible) {
        cu.root.visible = visible;
        const p = cu.root.position;
        this.setContactShadow(cu.shadowIdx, p.x, p.y, p.z, cu.shadowScale, visible);
      }
      if (visible && distSq <= animRadius * animRadius) {
        cu.mixer.update(dt);
      }
    }

    for (let i = 0; i < this.cullableLandmarks.length; i++) {
      const lm = this.cullableLandmarks[i];
      const dx = lm.x - px;
      const dz = lm.z - pz;
      const visible = dx * dx + dz * dz <= lm.maxDistSq && (!lm.extraCheck || lm.extraCheck());
      if (lm.obj.visible !== visible) lm.obj.visible = visible;
    }

    if (this.barricadeZ1) {
      const dx1 = CHOKEPOINT_1_POS.x - px;
      const dz1 = CHOKEPOINT_1_POS.z - pz;
      const vis1 = !this.state.gatekeepersDefeated.z1 && dx1 * dx1 + dz1 * dz1 <= 115 * 115;
      if (this.barricadeZ1.visible !== vis1) this.barricadeZ1.visible = vis1;
    }
    if (this.barricadeZ2) {
      const dx2 = CHOKEPOINT_2_POS.x - px;
      const dz2 = CHOKEPOINT_2_POS.z - pz;
      const vis2 = !this.state.gatekeepersDefeated.z2 && dx2 * dx2 + dz2 * dz2 <= 115 * 115;
      if (this.barricadeZ2.visible !== vis2) this.barricadeZ2.visible = vis2;
    }

    if (this.shadowDirty) {
      this.contactShadowsInst.instanceMatrix.needsUpdate = true;
      this.shadowDirty = false;
    }

    const focusX = this.clampFocusX(this.state.partyX);
    const focusZ = this.clampFocusZ(this.state.partyZ);
    this.updateChunkVisibility(focusX, focusZ);
    this.updateGrassPool(focusX, focusZ, false);
    const dreadIntensity = this.updateAtmosphereAndLights(dt);

    const rInfo = this.state.map.riverInfoAt(px, pz);
    let minFireDist = 99;
    for (let i = 0; i < this.firePositions.length; i++) {
      const fp = this.firePositions[i];
      const d = Math.hypot(fp.x - px, fp.z - pz);
      if (d < minFireDist) minFireDist = d;
    }

    this.audio.triggerDreadState(dreadIntensity);
    this.audio.update(dt, movedM, curTerrain, {
      isNight: this.state.time.isNight(),
      riverDist: rInfo.inRiver ? 0 : rInfo.bankDist,
      fireDist: minFireDist,
    });

    this.updateRoutePreview();
    this.renderer.render(this.scene, this.camera);
  };

  private canStandAt(x: number, z: number): boolean {
    if (this.state.map.isSolidAt(x, z, 0.65, this.state.gatekeepersDefeated)) return false;
    if (this.state.transport !== 'backpack' && this.state.map.terrainAt(x, z) === 'roots') return false;
    return true;
  }

  private updateHeroMovement(dt: number): { movedM: number; curTerrain: TerrainType } {
    let vx = 0;
    let vz = 0;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) vx -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) vx += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) vz -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) vz += 1;

    if (vx !== 0 || vz !== 0) {
      this.activeWaypoints = [];
      const len = Math.hypot(vx, vz);
      vx /= len;
      vz /= len;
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

    if (vx !== 0 || vz !== 0) {
      const rates = computeTerrainRates(curTerrain, this.state.transport, this.state.getPartyClasses());
      let speed = BASE_MOVE_SPEED_MPS * (rates.allowed ? rates.speedMult : 0.9);
      if (this.state.transport === 'cart' && this.state.wheelIntegrity < 50) speed *= 0.55;

      const stepX = vx * speed * dt;
      const stepZ = vz * speed * dt;
      let nx = this.state.partyX;
      let nz = this.state.partyZ;

      if (this.canStandAt(nx + stepX, nz)) nx += stepX;
      if (this.canStandAt(nx, nz + stepZ)) nz += stepZ;

      movedM = Math.hypot(nx - this.state.partyX, nz - this.state.partyZ);
      if (movedM > 0.004) {
        const dx = nx - this.state.partyX;
        const dz = nz - this.state.partyZ;
        const y = this.state.map.getWalkHeight(nx, nz);
        this.heroUnit.root.position.set(nx, y, nz);
        this._qTarget.setFromAxisAngle(this._up, Math.atan2(dx, dz));
        this.heroUnit.root.quaternion.slerp(this._qTarget, 1 - Math.exp(-14 * dt));
        this.setContactShadow(this.heroUnit.shadowIdx, nx, y, nz, this.heroUnit.shadowScale, true);
        this.pushBreadcrumb(nx, nz);

        const outcome = this.state.advanceMovement(nx, nz);
        curTerrain = outcome.terrain;
        if (outcome.lootedSalvageId) {
          const m = this.salvageMeshes.get(outcome.lootedSalvageId);
          if (m) m.visible = false;
          this.salvageMeshes.delete(outcome.lootedSalvageId);
        }

        if (curTerrain === 'mud' || curTerrain === 'spore' || this.state.getCurrentZone() === 3) {
          this.decalDistAccumM += movedM;
          if (this.decalDistAccumM >= 1.3) {
            this.decalDistAccumM -= 1.3;
            this.stampTrackDecal(nx, nz, dx, dz);
          }
        }

        this.fogCtrl.revealAt(nx, nz, this.state.getSightRadiusM());
        this.heroMoving = true;
      } else {
        this.activeWaypoints = [];
        this.heroMoving = false;
      }
    } else {
      this.heroMoving = false;
    }

    this.setUnitMode(this.heroUnit, this.heroMoving ? 'walk' : 'idle');
    if (this.heroUnit.walkAction) {
      const heroSpd = dt > 0 ? movedM / dt : 0;
      this.heroUnit.walkAction.timeScale = THREE.MathUtils.clamp(heroSpd / 2.2, 0.75, 1.55);
    }
    return { movedM, curTerrain };
  }

  private updateFollowersAndCart(dt: number): void {
    const posAlpha = 1 - Math.exp(-12 * dt);
    const rotAlpha = 1 - Math.exp(-10 * dt);

    for (const f of this.followers) {
      const target = this.sampleBreadcrumbByDist(f.distM);
      const curPos = f.unit.root.position;
      const nx = curPos.x + (target.x - curPos.x) * posAlpha;
      const nz = curPos.z + (target.z - curPos.z) * posAlpha;
      const stepDist = Math.hypot(nx - curPos.x, nz - curPos.z);
      const speed = dt > 0.0001 ? stepDist / dt : 0;
      f.currentSpeedMps += (speed - f.currentSpeedMps) * Math.min(1, dt * 10);

      const y = this.state.map.getWalkHeight(nx, nz);
      curPos.set(nx, y, nz);
      this.setContactShadow(f.unit.shadowIdx, nx, y, nz, f.unit.shadowScale, true);

      const dx = target.x - nx;
      const dz = target.z - nz;
      const leadDist = Math.hypot(dx, dz);
      if (leadDist > 0.03) {
        this._qTarget.setFromAxisAngle(this._up, Math.atan2(dx, dz));
        f.unit.root.quaternion.slerp(this._qTarget, rotAlpha);
      }

      const moving = f.currentSpeedMps > 0.18 || (this.heroMoving && leadDist > 0.05);
      this.setUnitMode(f.unit, moving ? 'walk' : 'idle');
      if (f.unit.walkAction && moving) {
        f.unit.walkAction.timeScale = THREE.MathUtils.clamp(f.currentSpeedMps / 2.2, 0.5, 1.6);
      }
    }

    const muleDist = this.state.transport === 'cart' ? 7.4 : 7.6;
    const dTarget = this.sampleBreadcrumbByDist(muleDist);
    const dCur = this.donkeyUnit.root.position;
    const dnx = dCur.x + (dTarget.x - dCur.x) * posAlpha;
    const dnz = dCur.z + (dTarget.z - dCur.z) * posAlpha;
    const dStep = Math.hypot(dnx - dCur.x, dnz - dCur.z);
    const dSpeed = dt > 0.0001 ? dStep / dt : 0;
    const dy = this.state.map.getWalkHeight(dnx, dnz);
    dCur.set(dnx, dy, dnz);
    this.setContactShadow(this.donkeyUnit.shadowIdx, dnx, dy, dnz, this.donkeyUnit.shadowScale, this.donkeyUnit.root.visible);

    const ddx = dTarget.x - dnx;
    const ddz = dTarget.z - dnz;
    if (Math.hypot(ddx, ddz) > 0.03) {
      this._qTarget.setFromAxisAngle(this._up, Math.atan2(ddx, ddz));
      this.donkeyUnit.root.quaternion.slerp(this._qTarget, rotAlpha);
    }
    const donkeyMoving = dSpeed > 0.18 || (this.heroMoving && Math.hypot(ddx, ddz) > 0.05);
    this.setUnitMode(this.donkeyUnit, donkeyMoving ? 'walk' : 'idle');
    if (this.donkeyUnit.walkAction && donkeyMoving) {
      this.donkeyUnit.walkAction.timeScale = THREE.MathUtils.clamp(dSpeed / 2.2, 0.5, 1.6);
    }

    if (this.state.transport === 'cart') {
      const cTarget = this.sampleBreadcrumbByDist(10.0);
      const cnx = this.cartRoot.position.x + (cTarget.x - this.cartRoot.position.x) * posAlpha;
      const cnz = this.cartRoot.position.z + (cTarget.z - this.cartRoot.position.z) * posAlpha;
      const moved = Math.hypot(cnx - this.cartRoot.position.x, cnz - this.cartRoot.position.z);
      const cy = this.state.map.getWalkHeight(cnx, cnz);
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

  private updatePatrolsStalkersAndWildlife(dt: number): void {
    const hx = this.state.partyX;
    const hz = this.state.partyZ;
    const isNight = this.state.time.isNight();
    const partyInFort = this.state.isInsideAshenford(hx, hz);

    const stepWalker = (
      unit: AnimatedUnit,
      homeX: number,
      homeZ: number,
      radius: number,
      speed: number,
      target: { targetX: number; targetZ: number; waitMs: number },
      mode: 'walk' | 'run' = 'walk'
    ) => {
      if (!unit.root.visible) return;
      if (unit.roarActiveS && unit.roarActiveS > 0) {
        unit.roarActiveS = Math.max(0, unit.roarActiveS - dt);
        return;
      }

      const dx = target.targetX - unit.root.position.x;
      const dz = target.targetZ - unit.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.3) {
        this.setUnitMode(unit, 'idle');
        target.waitMs -= dt * 1000;
        if (target.waitMs <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const r = (0.3 + Math.random() * 0.7) * radius;
          const nx = homeX + Math.cos(ang) * r;
          const nz = homeZ + Math.sin(ang) * r;
          if (!this.state.map.isSolidAt(nx, nz, 0.65, this.state.gatekeepersDefeated)) {
            target.targetX = nx;
            target.targetZ = nz;
          }
          target.waitMs = 900 + Math.random() * 1400;
        }
      } else {
        const move = Math.min(dist, speed * dt);
        const nx = unit.root.position.x + (dx / dist) * move;
        const nz = unit.root.position.z + (dz / dist) * move;
        if (!this.state.map.isSolidAt(nx, nz, 0.55, this.state.gatekeepersDefeated)) {
          const ny = this.state.map.getWalkHeight(nx, nz);
          unit.root.position.set(nx, ny, nz);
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

      if (p.unit.root.visible && p.def.isGatekeeper && p.unit.roarAction && p.unit.roarCooldownS !== undefined) {
        p.unit.roarCooldownS -= dt;
        if (p.unit.roarCooldownS <= 0) {
          p.unit.roarCooldownS = 7 + Math.random() * 4;
          p.unit.roarActiveS = 1.6;
          p.unit.roarAction.reset().fadeIn(0.15).play();
        }
      }

      stepWalker(p.unit, p.def.homeX, p.def.homeZ, p.def.patrolRadius, p.def.speed, p, 'walk');
      const triggerR = p.def.isGatekeeper ? 4.5 : p.def.isBoss ? 3.8 : 2.5;
      if (this.encounterCooldownMs <= 0 && Math.hypot(hx - p.unit.root.position.x, hz - p.unit.root.position.z) <= triggerR) {
        this.encounterCooldownMs = 3000;
        const msg = p.def.isGatekeeper
          ? `Blocked by ${p.def.name} (Z${p.def.tier} Gatekeeper) — Combat unlocks in Gate 3.2 [Press G to preview]`
          : `12×9 Battle UI unlocks in Gate 3.2 — Spotted ${p.def.displayLabel}`;
        EventBus.emit('toast:show', { text: msg, tone: 'blight' });
      }
    }

    for (const ns of this.nightStalkers) {
      ns.unit.root.userData.nightOnly = true;
      if (!isNight) {
        ns.unit.root.position.set(ns.def.homeX, this.state.map.getWalkHeight(ns.def.homeX, ns.def.homeZ), ns.def.homeZ);
        ns.targetX = ns.def.homeX;
        ns.targetZ = ns.def.homeZ;
        if (ns.unit.root.visible) {
          ns.unit.root.visible = false;
          this.setContactShadow(ns.unit.shadowIdx, 0, 0, 0, 0, false);
        }
        continue;
      }

      const distToParty = Math.hypot(hx - ns.unit.root.position.x, hz - ns.unit.root.position.z);
      const distHome = Math.hypot(ns.def.homeX - hx, ns.def.homeZ - hz);
      const pursuing = !partyInFort && distToParty < 24 && distHome < 44;
      if (pursuing) {
        ns.targetX = hx;
        ns.targetZ = hz;
        stepWalker(ns.unit, ns.def.homeX, ns.def.homeZ, ns.def.patrolRadius, ns.def.speed * 1.12, ns, 'run');
      } else {
        if (partyInFort) {
          ns.targetX = ns.def.homeX;
          ns.targetZ = ns.def.homeZ;
        }
        stepWalker(ns.unit, ns.def.homeX, ns.def.homeZ, ns.def.patrolRadius, ns.def.speed * 0.72, ns, 'walk');
      }

      if (this.encounterCooldownMs <= 0 && !partyInFort && distToParty <= 2.7) {
        this.encounterCooldownMs = 3000;
        EventBus.emit('toast:show', {
          text: `AMBUSHED BY NIGHT STALKER! — ${ns.def.displayLabel} (12×9 Combat unlocks in Gate 3.2)`,
          tone: 'blight',
        });
      }
    }

    for (const w of this.wildlife) {
      stepWalker(w.unit, w.def.homeX, w.def.homeZ, w.def.patrolRadius, w.def.speed, w, 'walk');
    }
  }

  private positionCameraImmediate(): void {
    const focusX = this.clampFocusX(this.state.partyX);
    const focusZ = this.clampFocusZ(this.state.partyZ);
    const y = this.state.map.getWalkHeight(focusX, focusZ);
    const pitchRad = (CAMERA_PITCH_DEG * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;
    this.camera.position.set(focusX, y + offY, focusZ + offZ);
    this.camera.lookAt(focusX, y + 0.9, focusZ - 1.2);
  }

  private updateAtmosphereAndLights(dt: number): number {
    this.zoomDist += (this.targetZoomDist - this.zoomDist) * Math.min(1, dt * 8);

    const focusX = this.clampFocusX(this.state.partyX);
    const focusZ = this.clampFocusZ(this.state.partyZ);
    const y = this.state.map.getWalkHeight(focusX, focusZ);

    const pitchRad = (CAMERA_PITCH_DEG * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;

    this._vA.set(focusX, y + offY, focusZ + offZ);
    if (dt > 0) this.camera.position.lerp(this._vA, Math.min(1, dt * 7.5));
    else this.camera.position.copy(this._vA);
    this._vB.set(focusX, y + 0.9, focusZ - 1.2);
    this.camera.lookAt(this._vB);

    const snapX = Math.round(this.state.partyX * 2) * 0.5;
    const snapZ = Math.round(this.state.partyZ * 2) * 0.5;
    this.sunLight.target.position.set(snapX, 0, snapZ);

    // Push live DayFactor into FoW & Water shaders
    this.fogCtrl.uniforms.uDayFactor.value = this.state.time.getDayFactor();

    // Bright Wartales Daytime Atmosphere + Dramatic Dusk/Night Contrast
    const h = this.state.time.timeHours;
    let sunHex = 0xffebd2;
    let sunInt = 1.72;
    let sunElev = 32;
    let sunAzim = 28;
    let skyHex = 0xb8d2f0;
    let gndHex = 0x5c5848;
    let hemiInt = 1.05;
    let fogHex = 0xa8c2d2;
    let nightFactor = 0;

    if (h >= 6 && h < 12) {
      // Crisp warm sunlit Morning (low long shadows, zero crushed black silhouettes)
      const t = (h - 6) / 6;
      sunHex = t < 0.3 ? 0xffdfb8 : 0xffebd2;
      sunInt = 1.65 + t * 0.15;
      sunElev = 28 + t * 8;
      sunAzim = 32 - t * 6;
      skyHex = 0xb8d2f0;
      gndHex = 0x5c5848;
      hemiInt = 1.05;
      fogHex = 0xa5bfd0;
    } else if (h >= 12 && h < 17) {
      // Bright Afternoon
      sunHex = 0xfff2dc;
      sunInt = 1.82;
      sunElev = 38;
      sunAzim = 22;
      skyHex = 0xc0daf4;
      gndHex = 0x625e4d;
      hemiInt = 1.12;
      fogHex = 0xb2cad8;
    } else if (h >= 17 && h < 20) {
      // Dusk: warm amber-crimson -> twilight purple
      const t = (h - 17) / 3;
      sunHex = this._cA.setHex(0xff9254).lerp(this._cB.setHex(0x6c6ca8), t).getHex();
      sunInt = 1.65 - t * 0.72;
      sunElev = 28 - t * 6;
      sunAzim = 30;
      skyHex = this._cA.setHex(0x98748a).lerp(this._cB.setHex(0x283658), t).getHex();
      gndHex = this._cA.setHex(0x4b4140).lerp(this._cB.setHex(0x1e2534), t).getHex();
      hemiInt = 1.0 - t * 0.25;
      fogHex = this._cA.setHex(0x826576).lerp(this._cB.setHex(0x182438), t).getHex();
      nightFactor = t * 0.85;
    } else {
      // Night: crisp pale moonlight + warm party & brazier pools
      nightFactor = 1;
      sunHex = 0x6c8cc8;
      sunInt = 0.92;
      sunElev = 34;
      sunAzim = -20;
      skyHex = 0x203050;
      gndHex = 0x18202e;
      hemiInt = 0.82;
      fogHex = 0x111b2b;
    }

    const bw = this.state.map.getBiomeWeights(this.state.partyX, this.state.partyZ);
    this._cA.setHex(fogHex);
    this._cB.setHex(0x3a4e42);
    this._cC.setHex(0x42383a);
    this._cA.lerp(this._cB, bw.z2 * (0.35 + nightFactor * 0.2));
    this._cA.lerp(this._cC, bw.z3 * (0.45 + nightFactor * 0.2));

    (this.scene.background as THREE.Color).copy(this._cA);
    this.sceneFog.color.copy(this._cA);
    this.fogCtrl.uniforms.uFogColor.value.copy(this._cA);
    this.horizonPlaneMat.color.copy(this._cA);

    const baseFogDens = BASE_FOG_DENSITY * (1 + bw.z2 * 0.22 + bw.z3 * 0.32 + nightFactor * 0.24);
    const dynFog = baseFogDens * (DEFAULT_ZOOM_DIST / Math.max(DEFAULT_ZOOM_DIST, this.zoomDist));
    this.sceneFog.density = dynFog;
    this.waterObj.material.uniforms.uFogDensity.value = dynFog;

    this.sunLight.color.setHex(sunHex);
    this.sunLight.intensity = sunInt;
    this.sunLight.position.set(snapX + sunAzim, sunElev, snapZ + 22);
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
        for (const ns of this.nightStalkers) {
          const d = Math.hypot(ns.unit.root.position.x - this.state.partyX, ns.unit.root.position.z - this.state.partyZ);
          if (d < minThreatDist) minThreatDist = d;
        }
      }
    }
    const dreadIntensity = minThreatDist < 25 ? Math.max(0, Math.min(1, 1 - minThreatDist / 25)) : 0;

    const torchOwner = this.followers[1]?.unit.root.position ?? this.heroUnit?.root.position;
    if (torchOwner) {
      this.partyLight.position.set(torchOwner.x, torchOwner.y + 1.9, torchOwner.z);
    }
    const flicker =
      dreadIntensity > 0.05
        ? Math.sin(this.dreadFlickerPhase) * 0.55 + Math.cos(this.dreadFlickerPhase * 1.7) * 0.45
        : Math.sin(this.dreadFlickerPhase * 0.25) * 0.12;
    this.partyLight.intensity = Math.max(0.6, 2.0 + nightFactor * 2.8 + flicker * (0.4 + dreadIntensity * 2.4));

    if (this.lightAnchors.length > 0) {
      const px = this.state.partyX;
      const pz = this.state.partyZ;
      const sorted = [...this.lightAnchors].sort(
        (a, b) =>
          (a.pos.x - px) * (a.pos.x - px) + (a.pos.z - pz) * (a.pos.z - pz) -
          ((b.pos.x - px) * (b.pos.x - px) + (b.pos.z - pz) * (b.pos.z - pz))
      );
      for (let i = 0; i < this.pooledLights.length; i++) {
        const pl = this.pooledLights[i];
        const anc = sorted[i];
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
      this.routeLine.visible = false;
      this.routeTargetRing.visible = false;
      return;
    }
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(this.state.partyX, this.state.map.getWalkHeight(this.state.partyX, this.state.partyZ) + 0.15, this.state.partyZ),
    ];
    for (const wp of this.activeWaypoints) {
      pts.push(new THREE.Vector3(wp.x, this.state.map.getWalkHeight(wp.x, wp.z) + 0.15, wp.z));
    }
    this.routeLine.geometry.dispose();
    this.routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.routeLine.visible = true;

    const last = pts[pts.length - 1];
    this.routeTargetRing.position.set(last.x, last.y + 0.04, last.z);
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
      const calls = this.renderer.info.render.calls;
      const triangles = this.renderer.info.render.triangles;
      const shadowMapSize = this.sunLight.shadow.mapSize.x;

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
        gfxQuality: this.state.gfxQuality,
        shadowMapSize,
        activeTrees: this.lastActiveTreeCount,
        grassCount: this.grassCountActive,
        audioCtxState: this.audio.getContextState(),
        activeBgm: this.audio.getActiveBgmKey(),
        boundBgmCount: this.audio.getBoundBgmCount(),
        dread: Number(this.audio.getDreadIntensity().toFixed(2)),
        filterHz: Math.round(this.audio.getDreadFilterFrequency()),
      };
      (window as unknown as Record<string, unknown>).__BB_PERF__ = perfObj;
      document.getElementById('hud-fps')?.setAttribute('data-perf', JSON.stringify(perfObj));
    }
  }

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.audio.destroy();
    this.fogCtrl.dispose();
    this.waterObj.dispose();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures = [];
    this.renderer.dispose();
  }
}
