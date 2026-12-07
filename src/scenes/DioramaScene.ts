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
}

interface NaturePool {
  isTree: boolean;
  entries: NaturePoolEntry[];
  meshes: Array<{ inst: THREE.InstancedMesh; localMatrix: THREE.Matrix4 }>;
}

const TERRAIN_CHUNK_SIZE = 80;
const CHUNK_ACTIVE_RADIUS = 155;
const BASE_FOG_DENSITY = 0.0048;

const DEFAULT_ZOOM_DIST = 44;
const MIN_ZOOM_DIST = 25;
const MAX_ZOOM_DIST = 85;
const CAMERA_PITCH_DEG = 46;

const DECAL_POOL_SIZE = 30;
const PARTICLE_COUNT = 120;

function computeViewportPixelRatio(): number {
  const w = window.innerWidth || 1280;
  return w >= 1440 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25);
}

function distToAabb2D(px: number, pz: number, box: { minX: number; maxX: number; minZ: number; maxZ: number }): number {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dz = Math.max(box.minZ - pz, 0, pz - box.maxZ);
  return Math.hypot(dx, dz);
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

  // Muddy wheel / heavy bootprint dual-tread impression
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
  private readonly _compactMat = new THREE.Matrix4();
  private ownedTextures: THREE.Texture[] = [];

  private activeCaravanMixers: THREE.AnimationMixer[] = [];
  private cullableUnits: CullableEntry[] = [];
  private heroUnit!: AnimatedUnit;
  private followers: Array<{ unit: AnimatedUnit; distM: number }> = [];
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

  private breadcrumbs: WorldPoint[] = [];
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

  private unsubs: Array<() => void> = [];

  constructor(parentEl: HTMLElement, state: WorldProofState) {
    this.parentEl = parentEl;
    this.state = state;

    const w = parentEl.clientWidth || window.innerWidth || 1280;
    const h = parentEl.clientHeight || window.innerHeight || 720;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(computeViewportPixelRatio());
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    parentEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const initialFogHex = 0x8ea9ba;
    this.scene.background = new THREE.Color(initialFogHex);
    this.sceneFog = new THREE.FogExp2(initialFogHex, BASE_FOG_DENSITY);
    this.scene.fog = this.sceneFog;

    this.camera = new THREE.PerspectiveCamera(35, w / h, 0.5, 440);
    this.fogCtrl = new FogOfWarController(initialFogHex);
    this.audio = new AudioManager(state);

    this.setupLighting();
    this.buildTerrainChunks();
    this.buildInfiniteHorizonPlane(initialFogHex);
    this.waterObj = createBeerLambertWater(this.state.map, this.fogCtrl.uniforms, BASE_FOG_DENSITY);
    this.scene.add(this.waterObj.mesh);
    this.buildDecalRingBuffer();
    this.buildAtmosphereParticles();

    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xe89b3c, transparent: true, opacity: 0.78 })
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
    this.updateChunkVisibility(this.state.partyX, this.state.partyZ);
    this.updateAtmosphereAndLights(0);
    this.bindEvents();

    this.prevTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    void this.loadAllAssets(performance.now());
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0xaad0f5, 0x3f4c36, 1.35);
    this.scene.add(this.hemiLight);

    // Lightweight 512x512 PCFShadowMap + 48m frustum snapped to 0.5m increments
    this.sunLight = new THREE.DirectionalLight(0xffe6c2, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(512, 512);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    const halfFrustum = 24.0;
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.bias = -0.0008;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Strict 4-PointLight Cap (1 party lantern + 3 nearest pooled anchors, ALL castShadow=false)
    this.partyLight = new THREE.PointLight(0xff9c3b, 2.4, 20, 1.4);
    this.scene.add(this.partyLight);

    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xff9c3b, 0, 20, 1.4);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private buildInfiniteHorizonPlane(fogColorHex: number): void {
    this.horizonPlaneMat = new THREE.MeshBasicMaterial({ color: fogColorHex, fog: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), this.horizonPlaneMat);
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

    const uAlb0 = loadTex('assets/wartales/textures/forest_soil_albedo.webp', true);
    const uAlb1 = loadTex('assets/wartales/textures/mud_road_albedo.webp', true);
    const uAlb2 = loadTex('assets/wartales/textures/rocky_cliff_albedo.webp', true);
    const uAlb3 = loadTex('assets/wartales/textures/burned_ash_albedo.webp', true);
    const uRgh0 = loadTex('assets/wartales/textures/forest_soil_roughness.webp', false);
    const uRgh1 = loadTex('assets/wartales/textures/mud_road_roughness.webp', false);
    const uRgh2 = loadTex('assets/wartales/textures/rocky_cliff_roughness.webp', false);
    const uRgh3 = loadTex('assets/wartales/textures/burned_ash_roughness.webp', false);

    const baseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    baseMat.customProgramCacheKey = () => 'wartales_terrain_v1';
    baseMat.onBeforeCompile = (shader) => {
      shader.uniforms.uAlb0 = { value: uAlb0 };
      shader.uniforms.uAlb1 = { value: uAlb1 };
      shader.uniforms.uAlb2 = { value: uAlb2 };
      shader.uniforms.uAlb3 = { value: uAlb3 };
      shader.uniforms.uRgh0 = { value: uRgh0 };
      shader.uniforms.uRgh1 = { value: uRgh1 };
      shader.uniforms.uRgh2 = { value: uRgh2 };
      shader.uniforms.uRgh3 = { value: uRgh3 };

      shader.vertexShader =
        `attribute vec4 aTerrainWeights;\nvarying vec4 vTerrainWeights;\nvarying vec3 vTerrainWorldPos;\n` +
        shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainWeights = aTerrainWeights;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

      shader.fragmentShader =
        `uniform sampler2D uAlb0;\nuniform sampler2D uAlb1;\nuniform sampler2D uAlb2;\nuniform sampler2D uAlb3;\n` +
        `uniform sampler2D uRgh0;\nuniform sampler2D uRgh1;\nuniform sampler2D uRgh2;\nuniform sampler2D uRgh3;\n` +
        `varying vec4 vTerrainWeights;\nvarying vec3 vTerrainWorldPos;\n` +
        shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 tUv = vTerrainWorldPos.xz * 0.14;
        vec4 tw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
        vec3 splatAlb =
          texture2D(uAlb0, tUv).rgb * tw.x +
          texture2D(uAlb1, tUv).rgb * tw.y +
          texture2D(uAlb2, tUv).rgb * tw.z +
          texture2D(uAlb3, tUv).rgb * tw.w;
        diffuseColor.rgb *= mix(vec3(1.0), splatAlb * 1.45, 0.82);`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 rUv = vTerrainWorldPos.xz * 0.14;
        vec4 rtw = vTerrainWeights / max(0.0001, vTerrainWeights.x + vTerrainWeights.y + vTerrainWeights.z + vTerrainWeights.w);
        float splatRgh =
          texture2D(uRgh0, rUv).r * rtw.x +
          texture2D(uRgh1, rUv).r * rtw.y +
          texture2D(uRgh2, rUv).r * rtw.z +
          texture2D(uRgh3, rUv).r * rtw.w;
        roughnessFactor *= clamp(0.68 + splatRgh * 0.42, 0.58, 1.0);`
      );
    };

    const terrainMat = applyFogOfWar(baseMat, this.fogCtrl.uniforms);

    const cZ1 = new THREE.Color(0x88a16b);
    const cZ2 = new THREE.Color(0x737d5e);
    const cZ3 = new THREE.Color(0x6e6a74);
    const cRoad = new THREE.Color(0xa69478);
    const cMud = new THREE.Color(0x695a46);
    const cSpore = new THREE.Color(0x87679c);
    const cBank = new THREE.Color(0x8a7d60);
    const cBed = new THREE.Color(0x474238);
    const cFort = new THREE.Color(0x8fa370);
    const cRidge = new THREE.Color(0x78736d);
    const cVista = new THREE.Color(0x637360);
    const scratch = new THREE.Color();

    const startX = -SKIRT_SIZE;
    const endX = WORLD_WIDTH + SKIRT_SIZE; // -80..500 (580m)
    const startZ = -SKIRT_SIZE;
    const endZ = WORLD_DEPTH + SKIRT_SIZE; // -80..720 (800m)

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

        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          pos.setY(i, map.getHeight(x, z));

          // Analytical surface normal guarantees 100% seamless shading across chunk seams
          const n = map.getNormal(x, z);
          norm.setXYZ(i, n.x, n.y, n.z);

          const w = map.getBiomeWeights(x, z);
          const road = map.getRoadBlend(x, z);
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
          if (isRidge) scratch.lerp(cRidge, 0.8);
          if (w.mud > 0.02) scratch.lerp(cMud, w.mud * 0.72);
          if (w.spore > 0.02) scratch.lerp(cSpore, w.spore * 0.65);
          if (road > 0.02) scratch.lerp(cRoad, road * 0.8);
          if (rInfo.inRiver) scratch.lerp(cBed, 0.82);
          else if (rInfo.bankDist < 3.0) scratch.lerp(cBank, (1 - rInfo.bankDist / 3.0) * 0.72);

          const outX = Math.max(0, -x, x - WORLD_WIDTH);
          const outZ = Math.max(0, -z, z - WORLD_DEPTH);
          const outDist = Math.hypot(outX, outZ);
          if (outDist > 0) scratch.lerp(cVista, Math.min(1, outDist / SKIRT_SIZE) * 0.45);

          colors[i * 3] = scratch.r;
          colors[i * 3 + 1] = scratch.g;
          colors[i * 3 + 2] = scratch.b;

          // Splat weights (x=forest_soil, y=mud_road, z=rocky_cliff, w=burned_ash)
          const slopeFactor = Math.max(0, Math.min(1, (1 - n.y) * 5.2));
          let wSoil = w.z1 * 0.92 + w.z2 * 0.38;
          let wMud = Math.max(road * 0.95, w.mud * 0.92, w.z2 * 0.48);
          let wRock = Math.max(isRidge ? 0.95 : 0, slopeFactor * 0.85, rInfo.inRiver ? 0.65 : 0);
          let wAsh = w.z3 * 0.95;

          const sumW = Math.max(0.0001, wSoil + wMud + wRock + wAsh);
          weights[i * 4] = wSoil / sumW;
          weights[i * 4 + 1] = wMud / sumW;
          weights[i * 4 + 2] = wRock / sumW;
          weights[i * 4 + 3] = wAsh / sumW;
        }

        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.setAttribute('aTerrainWeights', new THREE.BufferAttribute(weights, 4));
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

    this._cA.setHex(0x9b66ff); // Z2 spore mist
    this._cB.setHex(0xff8442); // Z3 ash ember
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
      wallArchGltf,
      roof4x6Gltf,
      crateGltf,
      wagonGltf,
      fenceGltf,
      pine2Gltf,
      common1Gltf,
      twisted1Gltf,
      dead1Gltf,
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
      loadG('assets/wartales/village/Wall_Arch.glb'),
      loadG('assets/wartales/village/Roof_RoundTiles_4x6.glb'),
      loadG('assets/wartales/village/Prop_Crate.glb'),
      loadG('assets/wartales/village/Prop_Wagon.glb'),
      loadG('assets/wartales/village/Prop_WoodenFence_Single.glb'),
      loadG('assets/wartales/nature/Pine_2.glb'),
      loadG('assets/wartales/nature/CommonTree_1.glb'),
      loadG('assets/wartales/nature/TwistedTree_1.glb'),
      loadG('assets/wartales/nature/DeadTree_1.glb'),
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

    // 1. Expanded 80x60m Ashenford Fortress (< 25 draw calls via InstancedMesh)
    const villageRes = buildAshenfordFortress(
      this.state.map,
      {
        wallBrick: wallBrickGltf.scene,
        wallPlaster: wallPlasterGltf.scene,
        wallPlasterDoor: wallPlasterDoorGltf.scene,
        wallArch: wallArchGltf.scene,
        roof4x6: roof4x6Gltf.scene,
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
      this.cullableUnits.push({ root: lu.root, shadowIdx: -1, shadowScale: 1.0, mixer: lu.mixer, visRadius: 28, animRadius: 24 });
    }
    for (const p of villageRes.lightAnchors) {
      this.lightAnchors.push({ pos: p, color: 0xff9b3b, intensity: 4.2, distance: 20 });
    }

    // 2. Dynamic View-Window Instanced Nature Pools (all world trees + props in 1 pool per variant -> ~6-10 draw calls!)
    const natureAssets: Record<string, { scene: THREE.Object3D; tint?: number; strength?: number; isTree: boolean }> = {
      pine2: { scene: pine2Gltf.scene, tint: 0x35522d, strength: 0.25, isTree: true },
      common1: { scene: common1Gltf.scene, tint: 0x456337, strength: 0.25, isTree: true },
      twisted1: { scene: twisted1Gltf.scene, tint: 0x47453e, strength: 0.3, isTree: true },
      dead1: { scene: dead1Gltf.scene, tint: 0x3e393a, strength: 0.25, isTree: true },
      rock1: { scene: rock1Gltf.scene, tint: 0x5c5852, strength: 0.25, isTree: false },
      rock2: { scene: rock2Gltf.scene, tint: 0x54514e, strength: 0.25, isTree: false },
      rock3: { scene: rock3Gltf.scene, tint: 0x49464a, strength: 0.28, isTree: false },
      bush: { scene: bushGltf.scene, tint: 0x446138, strength: 0.25, isTree: false },
      mushroom: { scene: mushroomGltf.scene, tint: 0x7c4a9c, strength: 0.35, isTree: false },
    };

    const dummy = new THREE.Object3D();
    const entriesByKind = new Map<string, NaturePoolEntry[]>();
    const addNatureEntry = (kind: string, x: number, z: number, matrix: THREE.Matrix4) => {
      let arr = entriesByKind.get(kind);
      if (!arr) {
        arr = [];
        entriesByKind.set(kind, arr);
      }
      arr.push({ x, z, matrix });
    };

    const treeScaleMult = (kind: string): number => (kind === 'twisted1' ? 0.52 : kind.startsWith('dead') ? 0.78 : 1.0);
    for (const t of this.state.map.trees) {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale * treeScaleMult(t.kind));
      dummy.updateMatrix();
      addNatureEntry(t.kind, t.x, t.z, dummy.matrix.clone());
    }
    for (const vt of this.state.map.vistaTrees) {
      dummy.position.set(vt.x, vt.y, vt.z);
      dummy.rotation.set(0, vt.yaw, 0);
      dummy.scale.setScalar(vt.scale * treeScaleMult(vt.kind));
      dummy.updateMatrix();
      addNatureEntry(vt.kind, vt.x, vt.z, dummy.matrix.clone());
    }
    for (const p of this.state.map.props) {
      const baseSc = p.kind === 'mushroom' ? 1.45 : p.kind === 'bush' ? 0.92 : 0.85;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale * baseSc);
      dummy.updateMatrix();
      addNatureEntry(p.kind, p.x, p.z, dummy.matrix.clone());
    }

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
          if (tintColor) mat.color.lerp(tintColor, info.strength ?? 0.25);
        }
        applyFogOfWar(mat, this.fogCtrl.uniforms);

        const inst = new THREE.InstancedMesh(mesh.geometry, mat, entries.length);
        inst.count = 0;
        inst.visible = false;
        inst.castShadow = false;
        inst.receiveShadow = false;
        inst.frustumCulled = false;
        this.scene.add(inst);
        poolMeshes.push({ inst, localMatrix: mesh.matrixWorld.clone() });
      });

      if (poolMeshes.length > 0) {
        this.naturePools.push({ isTree: info.isTree, entries, meshes: poolMeshes });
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
    const bridgeStoneMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x595751, roughness: 0.92, metalness: 0.06 }), this.fogCtrl.uniforms);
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

    // 4. Chokepoint Barricades (z=370, z=190)
    this.buildBarricades(bridgeWoodMat, bridgeTrimMat);

    // 5. Waystations, 4 Major POIs, Salvage Caches & Boss Crater
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const wsGroup = new THREE.Group();
      const y = this.state.map.getHeight(ws.x, ws.z);

      const wagon = wagonGltf.scene.clone();
      prepareMatteMaterials(wagon, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      wagon.position.set(ws.x + 3.2, y, ws.z - 0.8);
      wagon.scale.setScalar(0.95);
      wagon.rotation.y = -0.55;
      wsGroup.add(wagon);

      const crates = crateGltf.scene.clone();
      prepareMatteMaterials(crates, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      crates.position.set(ws.x - 2.6, y, ws.z + 1.2);
      crates.scale.setScalar(1.3);
      wsGroup.add(crates);

      const hearth = new THREE.Mesh(
        new THREE.TorusGeometry(0.65, 0.16, 5, 10).rotateX(Math.PI / 2),
        bridgeStoneMat
      );
      hearth.position.set(ws.x - 1.6, y + 0.12, ws.z - 0.5);
      wsGroup.add(hearth);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.88, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
      flame.position.set(ws.x - 1.6, y + 0.48, ws.z - 0.5);
      wsGroup.add(flame);
      this.torchFlames.push(flame);

      const fPos = new THREE.Vector3(ws.x - 1.6, y + 1.4, ws.z - 0.5);
      this.firePositions.push(fPos);
      this.lightAnchors.push({ pos: fPos, color: 0xff9838, intensity: 4.4, distance: 20 });

      this.scene.add(wsGroup);
      this.cullableLandmarks.push({ obj: wsGroup, x: ws.x, z: ws.z, maxDistSq: 110 * 110 });
    }

    const bossY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    const bossColsGroup = new THREE.Group();
    for (const [ox, oz] of [[-7.0, -5.5], [7.0, -5.5], [-7.5, 5.5], [7.0, 5.5]]) {
      const rock = rock3Gltf.scene.clone();
      prepareMatteMaterials(rock, this.fogCtrl.uniforms, { tintHex: 0x3b3545, tintStrength: 0.45, castShadow: false, receiveShadow: false });
      rock.position.set(BOSS_CRATER_POS.x + ox, this.state.map.getHeight(BOSS_CRATER_POS.x + ox, BOSS_CRATER_POS.z + oz) - 0.2, BOSS_CRATER_POS.z + oz);
      rock.scale.set(1.4, 2.4, 1.4);
      bossColsGroup.add(rock);
    }
    this.scene.add(bossColsGroup);
    this.cullableLandmarks.push({ obj: bossColsGroup, x: BOSS_CRATER_POS.x, z: BOSS_CRATER_POS.z, maxDistSq: 110 * 110 });
    this.lightAnchors.push({ pos: new THREE.Vector3(BOSS_CRATER_POS.x, bossY + 2.4, BOSS_CRATER_POS.z), color: 0x9b4dca, intensity: 5.0, distance: 22 });

    for (const poi of this.state.map.pois) {
      const poiGroup = new THREE.Group();
      const py = this.state.map.getHeight(poi.x, poi.z);

      const landmarkProp = (poi.kind === 'convoy' ? wagonGltf.scene : poi.kind === 'watchtower' ? wallBrickGltf.scene : rock3Gltf.scene).clone();
      prepareMatteMaterials(landmarkProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      landmarkProp.position.set(poi.x, py, poi.z);
      landmarkProp.scale.setScalar(poi.kind === 'watchtower' ? 1.5 : 1.0);
      poiGroup.add(landmarkProp);

      const prop2 = crateGltf.scene.clone();
      prepareMatteMaterials(prop2, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: true });
      prop2.position.set(poi.x + 2.2, py, poi.z + 1.4);
      prop2.scale.setScalar(1.3);
      poiGroup.add(prop2);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36, 0),
        new THREE.MeshBasicMaterial({ color: poi.zone === 1 ? 0xe89b3c : 0x9b4dca })
      );
      beacon.position.set(poi.x, py + 3.2, poi.z);
      poiGroup.add(beacon);
      this.scene.add(poiGroup);
      this.poiMarkers.push({ poi, beacon });
      this.cullableLandmarks.push({ obj: poiGroup, x: poi.x, z: poi.z, maxDistSq: 110 * 110 });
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
        maxDistSq: 100 * 100,
        extraCheck: () => !cache.looted,
      });
    }

    // 6. Mixamo Caravan + Donkey + Cart + 12 Quaternius Villagers + 3 Guards + 27 Patrols + 3 Night Stalkers + 8 Wildlife
    const spawnMixamoUnit = (
      baseScene: THREE.Object3D,
      x: number,
      z: number,
      idlePreferred: readonly string[],
      scale = 1.0,
      cullable = true,
      visRadius = 62,
      animRadius = 48,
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
        roarCooldownS: visRadius >= 90 ? 4 + Math.random() * 5 : undefined,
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
      visRadius = 62,
      animRadius = 48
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
    for (let i = 0; i < 110; i++) {
      this.breadcrumbs.push({ x: START_POS.x, z: START_POS.z + i * 0.14 });
    }

    this.heroUnit = spawnMixamoUnit(torinGltf.scene, START_POS.x, START_POS.z, ['idle_warior', 'idle'], 1.0, false, 99, 99, 1.0);

    const rowanPt = this.sampleBreadcrumbAt(1.9);
    const rowanUnit = spawnMixamoUnit(rowanGltf.scene, rowanPt.x, rowanPt.z, ['idle'], 1.0, false, 99, 99, 0.95);
    this.followers.push({ unit: rowanUnit, distM: 1.9 });

    const bramPt = this.sampleBreadcrumbAt(3.8);
    const bramUnit = spawnMixamoUnit(bramwellGltf.scene, bramPt.x, bramPt.z, ['idle_ready', 'idle'], 1.0, false, 99, 99, 1.05);
    // Attach warm procedural torch cleanly to Bramwell's normalized mixamorigRightHand bone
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
    this.followers.push({ unit: bramUnit, distM: 3.8 });

    const oonaPt = this.sampleBreadcrumbAt(5.7);
    const oonaUnit = spawnMixamoUnit(oonaGltf.scene, oonaPt.x, oonaPt.z, ['idle'], 1.0, false, 99, 99, 0.92);
    this.followers.push({ unit: oonaUnit, distM: 5.7 });

    // Donkey + Composite Rotating-Wheel Cart
    const dPt = this.sampleBreadcrumbAt(7.6);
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

    // 3 Mixamo Castle Guards flanking North Gate & Plaza (use natural 'idle' guard stance)
    spawnMixamoUnit(guardGltf.scene, 205.8, 550.5, ['idle', 'idle_ready'], 1.0, true, 34, 28, 0.95);
    spawnMixamoUnit(guardGltf.scene, 214.2, 550.5, ['idle', 'idle_ready'], 1.0, true, 34, 28, 0.95);
    spawnMixamoUnit(guardGltf.scene, 205.5, 576.0, ['idle', 'idle_ready'], 1.0, true, 34, 28, 0.95);

    // 12 Quaternius Villagers spread across 80x60m courtyard (tight 28m vis / 24m anim culling)
    const villagerBases = [femalePeasantGltf.scene, femaleRangerGltf.scene, malePeasantGltf.scene, maleRangerGltf.scene];
    const villagerTints = [0x8c4438, 0x3f6b4b, 0x455f85];
    const villagerCoords: Array<[number, number, number]> = [
      [204.5, 559.0, 0.4],
      [215.5, 560.0, -0.3],
      [226.5, 569.0, -1.2],
      [194.5, 569.0, 1.1],
      [177.5, 573.5, 0.9],
      [242.0, 574.0, -0.9],
      [204.0, 583.0, 0.8],
      [216.0, 583.5, -0.9],
      [178.0, 586.5, 1.4],
      [240.0, 591.5, -1.1],
      [205.5, 598.0, 0.1],
      [214.5, 601.0, -0.4],
    ];
    villagerCoords.forEach(([vx, vz, vYaw], idx) => {
      const baseScene = villagerBases[idx % villagerBases.length];
      const tint = villagerTints[Math.floor(idx / villagerBases.length) % villagerTints.length];
      const vUnit = spawnQuaterniusUnit(baseScene, npcClips, vx, vz, 1.0, tint, true, 0.9, 28, 24);
      vUnit.root.rotation.y = vYaw;
    });

    // 27 Regular Patrols, Gatekeepers & Final Boss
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
      const vRad = p.isBoss ? 80 : 50;
      const aRad = p.isBoss ? 64 : 40;
      if (p.kind === 'wolf') {
        unit = spawnQuaterniusUnit(wolfGltf.scene, wolfGltf.animations, p.homeX, p.homeZ, 0.42, isStalker ? 0x2c2038 : undefined, false, 0.9, vRad, aRad);
      } else {
        const gltf = mobGltfMap[p.kind];
        const idlePrefs = p.isBoss ? ['idle_warior', 'idle'] : ['idle_examine', 'idle'];
        const shadowScale = p.isBoss ? 2.1 : 0.95;
        unit = spawnMixamoUnit(gltf.scene, p.homeX, p.homeZ, idlePrefs, 1.0, true, vRad, aRad, shadowScale);

        if (isStalker) {
          // Twin glowing violet eye billboards on head for terrifying Night visibility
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
      const unit = spawnQuaterniusUnit(src.scene, src.animations, w.homeX, w.homeZ, sc, undefined, false, w.kind === 'stag' ? 1.0 : 0.65, 50, 40);
      this.wildlife.push({ def: w, unit, targetX: w.homeX, targetZ: w.homeZ, waitMs: 400 + Math.random() * 1400 });
    }

    this.syncTransportAndBarricades();
    this.updateNaturePools(Math.max(20, Math.min(400, this.state.partyX)), Math.max(20, Math.min(620, this.state.partyZ)), this.camera.position.z);
    console.log(`[Perf] Wartales 420x640m Diorama built in ${(performance.now() - startTimeMs).toFixed(0)} ms`);
  }

  private buildBarricades(woodMat: THREE.Material, darkWoodMat: THREE.Material): void {
    this.barricadeZ1 = new THREE.Group();
    const y1 = this.state.map.getHeight(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z);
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

    this.barricadeZ2 = new THREE.Group();
    const y2 = this.state.map.getHeight(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z);
    const ironBarMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.85, metalness: 0.25 }), this.fogCtrl.uniforms);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.4, 0.8), ironBarMat);
    beam2.position.set(CHOKEPOINT_2_POS.x, y2 + 1.2, CHOKEPOINT_2_POS.z);
    beam2.castShadow = true;
    this.barricadeZ2.add(beam2);

    const crystalInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xa64dff }),
      2
    );
    barDummy.rotation.set(0, 0, 0);
    [-4.8, 4.8].forEach((sx, idx) => {
      barDummy.position.set(CHOKEPOINT_2_POS.x + sx, y2 + 2.7, CHOKEPOINT_2_POS.z + 0.35);
      barDummy.updateMatrix();
      crystalInst.setMatrixAt(idx, barDummy.matrix);
    });
    crystalInst.instanceMatrix.needsUpdate = true;
    crystalInst.computeBoundingSphere();
    this.barricadeZ2.add(crystalInst);
    this.lightAnchors.push({ pos: new THREE.Vector3(CHOKEPOINT_2_POS.x, y2 + 2.6, CHOKEPOINT_2_POS.z + 1.8), color: 0x9b4dca, intensity: 4.2, distance: 18 });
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

    const cPt = this.sampleBreadcrumbAt(10.0);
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

  private sampleBreadcrumbAt(distM: number): WorldPoint {
    let rem = distM;
    for (let i = 0; i < this.breadcrumbs.length - 1; i++) {
      const a = this.breadcrumbs[i];
      const b = this.breadcrumbs[i + 1];
      const seg = Math.hypot(b.x - a.x, b.z - a.z);
      if (seg <= 0.001) continue;
      if (rem <= seg) {
        const t = rem / seg;
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      }
      rem -= seg;
    }
    return this.breadcrumbs[this.breadcrumbs.length - 1] ?? { x: this.state.partyX, z: this.state.partyZ };
  }

  private pushBreadcrumb(x: number, z: number): void {
    const head = this.breadcrumbs[0];
    if (!head || Math.hypot(x - head.x, z - head.z) >= 0.14) {
      this.breadcrumbs.unshift({ x, z });
      if (this.breadcrumbs.length > 120) this.breadcrumbs.pop();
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
      this.renderer.setPixelRatio(computeViewportPixelRatio());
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
      EventBus.on('state:changed', () => this.syncTransportAndBarricades())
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

    for (let t = 9.5; t <= 220; t += 1.6) {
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
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 6.5) {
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
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 6.5) {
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

    const viewRad = Math.min(78, this.zoomDist * 0.85 + 14);
    const halfW = this.zoomDist * 0.56 + 12;
    const minZ = focusZ - viewRad;
    const maxZ = focusZ + 22;
    const maxPerTreePool = this.zoomDist >= 65 ? 2 : 4;
    const maxPerPropPool = this.zoomDist >= 65 ? 4 : 14;

    for (let pIdx = 0; pIdx < this.naturePools.length; pIdx++) {
      const pool = this.naturePools[pIdx];
      const entries = pool.entries;
      const maxCount = pool.isTree ? maxPerTreePool : maxPerPropPool;
      let writeIdx = 0;

      for (let eIdx = 0; eIdx < entries.length && writeIdx < maxCount; eIdx++) {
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

      for (let mIdx = 0; mIdx < pool.meshes.length; mIdx++) {
        const pm = pool.meshes[mIdx];
        pm.inst.count = writeIdx;
        pm.inst.visible = writeIdx > 0;
        if (writeIdx > 0) pm.inst.instanceMatrix.needsUpdate = true;
      }
    }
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

    this.state.updateTime(dt);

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
      this.updateFollowersAndCart();
      this.updatePatrolsStalkersAndWildlife(dt);
    }

    for (let i = 0; i < this.activeCaravanMixers.length; i++) {
      this.activeCaravanMixers[i].update(dt);
    }

    // Distance Culling for Animated Units: non-boss mix/vis 55m/75m; boss 75m/95m
    const px = this.state.partyX;
    const pz = this.state.partyZ;
    for (let i = 0; i < this.cullableUnits.length; i++) {
      const cu = this.cullableUnits[i];
      const dx = cu.root.position.x - px;
      const dz = cu.root.position.z - pz;
      const distSq = dx * dx + dz * dz;
      const visRadius = cu.visRadius;
      const animRadius = cu.animRadius;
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
      const vis1 = !this.state.gatekeepersDefeated.z1 && dx1 * dx1 + dz1 * dz1 <= 110 * 110;
      if (this.barricadeZ1.visible !== vis1) this.barricadeZ1.visible = vis1;
    }
    if (this.barricadeZ2) {
      const dx2 = CHOKEPOINT_2_POS.x - px;
      const dz2 = CHOKEPOINT_2_POS.z - pz;
      const vis2 = !this.state.gatekeepersDefeated.z2 && dx2 * dx2 + dz2 * dz2 <= 110 * 110;
      if (this.barricadeZ2.visible !== vis2) this.barricadeZ2.visible = vis2;
    }

    if (this.shadowDirty) {
      this.contactShadowsInst.instanceMatrix.needsUpdate = true;
      this.shadowDirty = false;
    }

    const focusX = Math.max(20, Math.min(400, this.state.partyX));
    const focusZ = Math.max(20, Math.min(620, this.state.partyZ));
    this.updateChunkVisibility(focusX, focusZ);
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
      if (movedM > 0.005) {
        const dx = nx - this.state.partyX;
        const dz = nz - this.state.partyZ;
        const y = this.state.map.getWalkHeight(nx, nz);
        this.heroUnit.root.position.set(nx, y, nz);
        this.heroUnit.root.rotation.y = Math.atan2(dx, dz);
        this.setContactShadow(this.heroUnit.shadowIdx, nx, y, nz, this.heroUnit.shadowScale, true);
        this.pushBreadcrumb(nx, nz);

        const outcome = this.state.advanceMovement(nx, nz);
        curTerrain = outcome.terrain;
        if (outcome.lootedSalvageId) {
          const m = this.salvageMeshes.get(outcome.lootedSalvageId);
          if (m) m.visible = false;
          this.salvageMeshes.delete(outcome.lootedSalvageId);
        }

        // Stamp mud/ash wheel & boot track decals over damp mud/spore or Zone 3 ash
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
    return { movedM, curTerrain };
  }

  private updateFollowersAndCart(): void {
    for (const f of this.followers) {
      const pt = this.sampleBreadcrumbAt(f.distM);
      const dx = pt.x - f.unit.root.position.x;
      const dz = pt.z - f.unit.root.position.z;
      const d = Math.hypot(dx, dz);
      const y = this.state.map.getWalkHeight(pt.x, pt.z);
      f.unit.root.position.set(pt.x, y, pt.z);
      this.setContactShadow(f.unit.shadowIdx, pt.x, y, pt.z, f.unit.shadowScale, true);
      if (d > 0.015) f.unit.root.rotation.y = Math.atan2(dx, dz);
      this.setUnitMode(f.unit, d > 0.015 && this.heroMoving ? 'walk' : 'idle');
    }

    const muleDist = this.state.transport === 'cart' ? 7.4 : 7.6;
    const dPt = this.sampleBreadcrumbAt(muleDist);
    const ddx = dPt.x - this.donkeyUnit.root.position.x;
    const ddz = dPt.z - this.donkeyUnit.root.position.z;
    const dd = Math.hypot(ddx, ddz);
    const dy = this.state.map.getWalkHeight(dPt.x, dPt.z);
    this.donkeyUnit.root.position.set(dPt.x, dy, dPt.z);
    this.setContactShadow(
      this.donkeyUnit.shadowIdx,
      dPt.x,
      dy,
      dPt.z,
      this.donkeyUnit.shadowScale,
      this.donkeyUnit.root.visible
    );
    if (dd > 0.015) this.donkeyUnit.root.rotation.y = Math.atan2(ddx, ddz);
    this.setUnitMode(this.donkeyUnit, dd > 0.015 && this.heroMoving ? 'walk' : 'idle');

    if (this.state.transport === 'cart') {
      const cPt = this.sampleBreadcrumbAt(10.0);
      const cdx = dPt.x - cPt.x;
      const cdz = dPt.z - cPt.z;
      const moved = Math.hypot(cPt.x - this.cartRoot.position.x, cPt.z - this.cartRoot.position.z);
      const cy = this.state.map.getWalkHeight(cPt.x, cPt.z);
      this.cartRoot.position.set(cPt.x, cy, cPt.z);
      this.setContactShadow(this.cartShadowIdx, cPt.x, cy, cPt.z, 1.65, true);
      if (Math.hypot(cdx, cdz) > 0.05) this.cartRoot.rotation.y = Math.atan2(cdx, cdz);

      if (moved > 0.001) {
        this.cartWheelAngle += moved / 0.30;
        this.updateCartWheelMatrices();
      }

      const hitchLen = Math.max(0.01, Math.hypot(cdx, cdz));
      const nx = -cdz / hitchLen;
      const nz = cdx / hitchLen;

      const placeShaft = (idx: number, sideOffset: number) => {
        this._vA.set(cPt.x + (cdx / hitchLen) * 0.75 + nx * sideOffset, cy + 0.44, cPt.z + (cdz / hitchLen) * 0.75 + nz * sideOffset);
        this._vB.set(dPt.x + nx * sideOffset, dy + 0.56, dPt.z + nz * sideOffset);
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

    // Night Stalker Packs: visible and prowling ONLY at Night (20:00–05:59)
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
      const pursuing = !partyInFort && distToParty < 22 && distHome < 42;
      if (pursuing) {
        ns.targetX = hx;
        ns.targetZ = hz;
        stepWalker(ns.unit, ns.def.homeX, ns.def.homeZ, ns.def.patrolRadius, ns.def.speed * 1.15, ns, 'run');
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
    const focusX = Math.max(20, Math.min(400, this.state.partyX));
    const focusZ = Math.max(20, Math.min(620, this.state.partyZ));
    const y = this.state.map.getWalkHeight(focusX, focusZ);
    const pitchRad = (CAMERA_PITCH_DEG * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;
    this.camera.position.set(focusX, y + offY, focusZ + offZ);
    this.camera.lookAt(focusX, y + 0.9, focusZ - 1.2);
  }

  private updateAtmosphereAndLights(dt: number): number {
    this.zoomDist += (this.targetZoomDist - this.zoomDist) * Math.min(1, dt * 8);

    const focusX = Math.max(20, Math.min(400, this.state.partyX));
    const focusZ = Math.max(20, Math.min(620, this.state.partyZ));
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

    // Day/Night Atmosphere + Zone Blend
    const h = this.state.time.timeHours;
    let sunHex = 0xffe8c4;
    let sunInt = 2.2;
    let sunElev = 42;
    let sunAzim = 20;
    let skyHex = 0x8db8e2;
    let gndHex = 0x3f4c36;
    let fogHex = 0x9ab3c2;
    let nightFactor = 0;

    if (h >= 6 && h < 12) {
      // Morning -> crisp sunlit warmth
      const t = (h - 6) / 6;
      sunHex = t < 0.3 ? 0xffd5a6 : 0xffe8c4;
      sunInt = 1.95 + t * 0.4;
      sunElev = 36 + t * 10;
      sunAzim = 24 - t * 8;
      skyHex = 0x8ebae3;
      gndHex = 0x414e38;
      fogHex = 0x9ab3c2;
    } else if (h >= 12 && h < 17) {
      // Bright Day
      sunHex = 0xfff0d4;
      sunInt = 2.35;
      sunElev = 46;
      sunAzim = 14;
      skyHex = 0x9cc7eb;
      gndHex = 0x45523b;
      fogHex = 0xa9c0cd;
    } else if (h >= 17 && h < 20) {
      // Dusk: golden-amber -> twilight purple-indigo
      const t = (h - 17) / 3;
      sunHex = this._cA.setHex(0xff9254).lerp(this._cB.setHex(0x6c6ca8), t).getHex();
      sunInt = 1.85 - t * 0.85;
      sunElev = 32 - t * 8;
      sunAzim = 28;
      skyHex = this._cA.setHex(0x88647c).lerp(this._cB.setHex(0x23304f), t).getHex();
      gndHex = this._cA.setHex(0x3a3234).lerp(this._cB.setHex(0x1b2230), t).getHex();
      fogHex = this._cA.setHex(0x74586a).lerp(this._cB.setHex(0x162236), t).getHex();
      nightFactor = t * 0.85;
    } else {
      // Night: pale cold moonlight + dramatic lanterns
      nightFactor = 1;
      sunHex = 0x5c7cb8;
      sunInt = 0.96;
      sunElev = 38;
      sunAzim = -18;
      skyHex = 0x1b2944;
      gndHex = 0x151c28;
      fogHex = 0x101928;
    }

    const bw = this.state.map.getBiomeWeights(this.state.partyX, this.state.partyZ);
    this._cA.setHex(fogHex);
    this._cB.setHex(0x33473c); // Z2 spore haze
    this._cC.setHex(0x3b3335); // Z3 ash haze
    this._cA.lerp(this._cB, bw.z2 * (0.35 + nightFactor * 0.2));
    this._cA.lerp(this._cC, bw.z3 * (0.45 + nightFactor * 0.2));

    (this.scene.background as THREE.Color).copy(this._cA);
    this.sceneFog.color.copy(this._cA);
    this.fogCtrl.uniforms.uFogColor.value.copy(this._cA);
    this.horizonPlaneMat.color.copy(this._cA);

    const baseFogDens = BASE_FOG_DENSITY * (1 + bw.z2 * 0.24 + bw.z3 * 0.34 + nightFactor * 0.25);
    const dynFog = baseFogDens * (DEFAULT_ZOOM_DIST / Math.max(DEFAULT_ZOOM_DIST, this.zoomDist));
    this.sceneFog.density = dynFog;
    this.waterObj.material.uniforms.uFogDensity.value = dynFog;

    this.sunLight.color.setHex(sunHex);
    this.sunLight.intensity = sunInt;
    this.sunLight.position.set(snapX + sunAzim, sunElev, snapZ + 18);
    this.hemiLight.color.setHex(skyHex);
    this.hemiLight.groundColor.setHex(gndHex);
    this.hemiLight.intensity = 1.32 - nightFactor * 0.42;

    this.updateAtmosphereParticles(dt, bw);

    // Compute Nearest Threat for Diegetic Dread (< 25m outside Ashenford)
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

    // Party Lantern: brightens at night and flickers unsteadily during Dread
    const torchOwner = this.followers[1]?.unit.root.position ?? this.heroUnit?.root.position;
    if (torchOwner) {
      this.partyLight.position.set(torchOwner.x, torchOwner.y + 1.9, torchOwner.z);
    }
    const flicker =
      dreadIntensity > 0.05
        ? Math.sin(this.dreadFlickerPhase) * 0.55 + Math.cos(this.dreadFlickerPhase * 1.7) * 0.45
        : Math.sin(this.dreadFlickerPhase * 0.25) * 0.12;
    this.partyLight.intensity = Math.max(0.6, 2.2 + nightFactor * 2.8 + flicker * (0.4 + dreadIntensity * 2.4));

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
      EventBus.emit('perf:fps', { medianFps, low1Fps, calls, triangles });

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
