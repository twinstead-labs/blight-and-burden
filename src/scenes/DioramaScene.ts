import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AudioManager } from '../core/AudioManager.ts';
import { EventBus } from '../core/EventBus.ts';
import { findWorldPath, type WorldPoint } from '../core/Pathfinder.ts';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  SKIRT_SIZE,
  START_POS,
  TERRAIN_DEPTH,
  TERRAIN_WIDTH,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  type MonsterSpawnDef,
  type PoiDef,
  type WildlifeSpawnDef,
} from '../core/WorldMap.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { BASE_MOVE_SPEED_MPS, computeTerrainRates, TERRAIN_CATALOG } from '../data/terrain.ts';
import { applyFogOfWar, FogOfWarController } from './FogOfWar.ts';
import { createInstancedAsset, extractVertexColoredGeometry, optimizeSkinnedTemplate, prepareMatteMaterials } from './InstancedHelper.ts';
import { buildAshenfordFortress } from './VillageBuilder.ts';
import { createBeerLambertWater, type RiverWaterObject } from './WaterShader.ts';

interface AnimatedUnit {
  root: THREE.Object3D;
  shadowIdx: number;
  shadowScale: number;
  mixer: THREE.AnimationMixer;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  activeMode: 'idle' | 'walk';
}

interface CullableEntry {
  root: THREE.Object3D;
  shadowIdx: number;
  shadowScale: number;
  mixer: THREE.AnimationMixer;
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

const BASE_FOG_DENSITY = 0.0072;

function computeViewportPixelRatio(): number {
  const w = window.innerWidth || 1280;
  return w >= 1440 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25);
}

function findClip(clips: readonly THREE.AnimationClip[], preferred: readonly string[]): THREE.AnimationClip | null {
  for (const name of preferred) {
    const exact = clips.find((c) => c.name === name);
    if (exact) return exact;
  }
  const lower = preferred.map((s) => s.toLowerCase());
  for (const name of lower) {
    const ci = clips.find((c) => c.name.toLowerCase() === name);
    if (ci) return ci;
  }
  for (const name of lower) {
    const sub = clips.find((c) => c.name.toLowerCase().includes(name));
    if (sub) return sub;
  }
  return clips[0] ?? null;
}

function attachPropToBone(unitRoot: THREE.Object3D, boneName: string, prop: THREE.Object3D, scale = 1.0): void {
  let slot: THREE.Object3D | null = null;
  unitRoot.traverse((o) => {
    if (!slot && o.name === boneName) slot = o;
  });
  prop.scale.setScalar(scale);
  if (slot) {
    (slot as THREE.Object3D).add(prop);
  } else {
    prop.position.set(0.35, 0.9, 0.25);
    unitRoot.add(prop);
  }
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

  private sunLight!: THREE.DirectionalLight;
  private partyLight!: THREE.PointLight;
  private pooledLights: THREE.PointLight[] = [];
  private lightAnchors: LightAnchor[] = [];
  private waterObj!: RiverWaterObject;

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

  private barricadeZ1?: THREE.Group;
  private barricadeZ2?: THREE.Group;

  private breadcrumbs: WorldPoint[] = [];
  private activeWaypoints: WorldPoint[] = [];
  private routeLine!: THREE.Line;
  private routeTargetRing!: THREE.Mesh;

  private patrols: PatrolRuntime[] = [];
  private wildlife: WildlifeRuntime[] = [];
  private salvageMeshes = new Map<string, THREE.Object3D>();
  private cullableLandmarks: Array<{ obj: THREE.Object3D; x: number; z: number; maxDistSq: number; extraCheck?: () => boolean }> = [];
  private poiMarkers: Array<{ poi: PoiDef; beacon: THREE.Mesh }> = [];
  private torchFlames: THREE.Mesh[] = [];

  private zoomDist = 40;
  private targetZoomDist = 40;
  private encounterCooldownMs = 0;
  private heroMoving = false;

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
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    parentEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const bgColor = 0x0c1320;
    const fogColor = 0x101928;
    this.scene.background = new THREE.Color(bgColor);
    this.sceneFog = new THREE.FogExp2(fogColor, BASE_FOG_DENSITY);
    this.scene.fog = this.sceneFog;

    this.camera = new THREE.PerspectiveCamera(35, w / h, 0.5, 360);
    this.fogCtrl = new FogOfWarController(fogColor);
    this.audio = new AudioManager(state);

    this.setupLighting();
    this.buildTerrain();
    this.buildInfiniteHorizonPlane(fogColor);
    this.waterObj = createBeerLambertWater(this.state.map, this.fogCtrl.uniforms, fogColor, BASE_FOG_DENSITY);
    this.scene.add(this.waterObj.mesh);

    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xe89b3c, transparent: true, opacity: 0.72 })
    );
    this.scene.add(this.routeLine);

    this.routeTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.65, 24),
      new THREE.MeshBasicMaterial({ color: 0xe89b3c, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.routeTargetRing.rotation.x = -Math.PI / 2;
    this.routeTargetRing.visible = false;
    this.scene.add(this.routeTargetRing);

    const shadowGeo = new THREE.CircleGeometry(0.65, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x070a0d,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.contactShadowsInst = new THREE.InstancedMesh(shadowGeo, shadowMat, 72);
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

    void this.loadAllAssets(performance.now());
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0x7898c8, 0x2d382d, 1.25);
    this.scene.add(hemi);

    // Lightweight 512x512 PCFShadowMap + 44m frustum snapped to 0.5m increments
    this.sunLight = new THREE.DirectionalLight(0xaac6f2, 1.55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(512, 512);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 95;
    const halfFrustum = 22.0;
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.bias = -0.0008;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Strict 4-Light Cap (1 party lantern + 3 nearest light anchors, ALL castShadow=false)
    this.partyLight = new THREE.PointLight(0xff9c3b, 3.6, 18, 1.4);
    this.scene.add(this.partyLight);

    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xff9c3b, 0, 18, 1.4);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private buildInfiniteHorizonPlane(fogColorHex: number): void {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.MeshBasicMaterial({ color: fogColorHex, fog: false })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(WORLD_WIDTH * 0.5, -3.5, WORLD_DEPTH * 0.5);
    this.scene.add(plane);
  }

  private buildTerrain(): void {
    const map = this.state.map;
    // Coarse 3.5m spacing across 420x540m seamless world + 80m vista skirt (120x154 = ~37k tris)
    const geom = new THREE.PlaneGeometry(TERRAIN_WIDTH, TERRAIN_DEPTH, 120, 154);
    geom.rotateX(-Math.PI / 2);
    geom.translate(WORLD_WIDTH * 0.5, 0, WORLD_DEPTH * 0.5);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const cZ1 = new THREE.Color(0x476136);
    const cZ2 = new THREE.Color(0x434b34);
    const cZ3 = new THREE.Color(0x38363d);
    const cRoad = new THREE.Color(0x8c6f4f);
    const cMud = new THREE.Color(0x332b20);
    const cSpore = new THREE.Color(0x573a69);
    const cBank = new THREE.Color(0x6b5d42);
    const cBed = new THREE.Color(0x2b2721);
    const cFort = new THREE.Color(0x5a6342);
    const cRidge = new THREE.Color(0x4a4643);
    const cVista = new THREE.Color(0x2b362b);
    const scratch = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = map.getHeight(x, z);
      pos.setY(i, h);

      const w = map.getBiomeWeights(x, z);
      const road = map.getRoadBlend(x, z);
      const rInfo = map.riverInfoAt(x, z);

      scratch.setRGB(
        cZ1.r * w.z1 + cZ2.r * w.z2 + cZ3.r * w.z3,
        cZ1.g * w.z1 + cZ2.g * w.z2 + cZ3.g * w.z3,
        cZ1.b * w.z1 + cZ2.b * w.z2 + cZ3.b * w.z3
      );

      if (
        x >= ASHENFORD_BOUNDS.minX &&
        x <= ASHENFORD_BOUNDS.maxX &&
        z >= ASHENFORD_BOUNDS.minZ &&
        z <= ASHENFORD_BOUNDS.maxZ
      ) {
        scratch.lerp(cFort, 0.72);
      }

      if (map.isChokepointRidgeAt(x, z)) {
        scratch.lerp(cRidge, 0.85);
      }

      if (w.mud > 0.02) scratch.lerp(cMud, w.mud * 0.85);
      if (w.spore > 0.02) scratch.lerp(cSpore, w.spore * 0.7);
      if (road > 0.02) scratch.lerp(cRoad, road * 0.88);

      if (rInfo.inRiver) {
        scratch.lerp(cBed, 0.85);
      } else if (rInfo.bankDist < 2.2) {
        scratch.lerp(cBank, (1 - rInfo.bankDist / 2.2) * 0.78);
      }

      const outX = Math.max(0, -x, x - WORLD_WIDTH);
      const outZ = Math.max(0, -z, z - WORLD_DEPTH);
      const outDist = Math.hypot(outX, outZ);
      if (outDist > 0) {
        scratch.lerp(cVista, Math.min(1, outDist / SKIRT_SIZE) * 0.65);
      }

      colors[i * 3] = scratch.r;
      colors[i * 3 + 1] = scratch.g;
      colors[i * 3 + 2] = scratch.b;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();

    const grainCanvas = document.createElement('canvas');
    grainCanvas.width = 256;
    grainCanvas.height = 256;
    const gctx = grainCanvas.getContext('2d')!;
    const gImg = gctx.createImageData(256, 256);
    for (let i = 0; i < gImg.data.length; i += 4) {
      const px = (i / 4) % 256;
      const py = Math.floor(i / 4 / 256);
      const n = ((Math.imul(px, 374761393) ^ Math.imul(py, 668265263)) >>> 0) % 44;
      const v = 210 + n;
      gImg.data[i] = v;
      gImg.data[i + 1] = v;
      gImg.data[i + 2] = Math.max(195, v - 4);
      gImg.data[i + 3] = 255;
    }
    gctx.putImageData(gImg, 0, 0);
    const grainTex = new THREE.CanvasTexture(grainCanvas);
    grainTex.wrapS = THREE.RepeatWrapping;
    grainTex.wrapT = THREE.RepeatWrapping;
    grainTex.repeat.set(95, 120);

    const terrainMat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: grainTex,
        roughness: 0.92,
        metalness: 0.04,
      }),
      this.fogCtrl.uniforms
    );

    const mesh = new THREE.Mesh(geom, terrainMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.scene.add(mesh);
  }

  private allocContactShadow(x: number, y: number, z: number, scale = 1.0, visible = true): number {
    const idx = this.shadowAllocCount++;
    if (idx < 72) {
      this.contactShadowsInst.count = this.shadowAllocCount;
      this.setContactShadow(idx, x, y, z, scale, visible);
    }
    return idx;
  }

  private setContactShadow(idx: number, x: number, y: number, z: number, scale = 1.0, visible = true): void {
    if (idx < 0 || idx >= 72) return;
    this._shadowDummy.position.set(x, y + 0.03, z);
    this._shadowDummy.rotation.set(0, 0, 0);
    const s = visible ? scale : 0;
    this._shadowDummy.scale.setScalar(s);
    this._shadowDummy.updateMatrix();
    this.contactShadowsInst.setMatrixAt(idx, this._shadowDummy.matrix);
    this.shadowDirty = true;
  }

  private async loadAllAssets(startTimeMs: number): Promise<void> {
    const loader = new GLTFLoader();
    const loadG = (assetPath: string): Promise<GLTF> => loader.loadAsync(`./${assetPath}`);

    const [
      rigGeneral,
      rigMove,
      knightGltf,
      rangerGltf,
      barbarianGltf,
      mageGltf,
      rogueGltf,
      skelMinionGltf,
      skelWarriorGltf,
      skelMageGltf,
      donkeyGltf,
      wolfGltf,
      bullGltf,
      stagGltf,
      foxGltf,
      cowGltf,
      horseGltf,
      treePineTall,
      treePineRound,
      treeOak,
      treeOakDark,
      treeDead,
      treeForest,
      bushA,
      rockA,
      mushroomRed,
      stumpOld,
      _bridgeWood,
      campfireStones,
      tentOpen,
      chestGltf,
      cratesGltf,
      barrelGltf,
      columnGltf,
      logStackGltf,
      handTorch,
      shieldRound,
      bowGltf,
      staffGltf,
      wallWood,
      _wallStone,
      _wallDoor,
      _wallWindow,
      _wallBroken,
      _roofGable,
      _roofHigh,
      _chimneyGltf,
      stallRed,
      stallGreen,
      fountainGltf,
      fenceGltf,
      townCart,
      lanternGltf,
      bannerRed,
    ] = await Promise.all([
      loadG('assets/models/anims/Rig_General.glb'),
      loadG('assets/models/anims/Rig_Movement.glb'),
      loadG('assets/models/characters/Knight.glb'),
      loadG('assets/models/characters/Ranger.glb'),
      loadG('assets/models/characters/Barbarian.glb'),
      loadG('assets/models/characters/Mage.glb'),
      loadG('assets/models/characters/Rogue_Hooded.glb'),
      loadG('assets/models/enemies/Skeleton_Minion.glb'),
      loadG('assets/models/enemies/Skeleton_Warrior.glb'),
      loadG('assets/models/enemies/Skeleton_Mage.glb'),
      loadG('assets/models/animals/Donkey.glb'),
      loadG('assets/models/animals/Wolf.glb'),
      loadG('assets/models/animals/Bull.glb'),
      loadG('assets/models/animals/Stag.glb'),
      loadG('assets/models/animals/Fox.glb'),
      loadG('assets/models/animals/Cow.glb'),
      loadG('assets/models/animals/Horse.glb'),
      loadG('assets/models/props/tree_pineTallA.glb'),
      loadG('assets/models/props/tree_pineRoundA.glb'),
      loadG('assets/models/props/tree_oak.glb'),
      loadG('assets/models/props/tree_oak_dark.glb'),
      loadG('assets/models/props/tree_dead.glb'),
      loadG('assets/models/props/tree_forest.glb'),
      loadG('assets/models/props/bush_a.glb'),
      loadG('assets/models/props/rock_a.glb'),
      loadG('assets/models/props/mushroom_redGroup.glb'),
      loadG('assets/models/props/stump_old.glb'),
      loadG('assets/models/props/bridge_wood.glb'),
      loadG('assets/models/props/campfire_stones.glb'),
      loadG('assets/models/props/tent_detailedOpen.glb'),
      loadG('assets/models/props/chest.glb'),
      loadG('assets/models/props/crates_stacked.glb'),
      loadG('assets/models/props/barrel_large.glb'),
      loadG('assets/models/props/ruin_column.glb'),
      loadG('assets/models/props/wood_log_stack.glb'),
      loadG('assets/models/props/hand_torch.glb'),
      loadG('assets/models/props/shield_round.glb'),
      loadG('assets/models/props/bow_withString.glb'),
      loadG('assets/models/props/staff.glb'),
      loadG('assets/models/town/wall-wood.glb'),
      loadG('assets/models/town/wall.glb'),
      loadG('assets/models/town/wall-door.glb'),
      loadG('assets/models/town/wall-window-shutters.glb'),
      loadG('assets/models/town/wall-broken.glb'),
      loadG('assets/models/town/roof-gable.glb'),
      loadG('assets/models/town/roof-high-point.glb'),
      loadG('assets/models/town/chimney.glb'),
      loadG('assets/models/town/stall-red.glb'),
      loadG('assets/models/town/stall-green.glb'),
      loadG('assets/models/town/fountain-round-detail.glb'),
      loadG('assets/models/town/fence.glb'),
      loadG('assets/models/town/cart.glb'),
      loadG('assets/models/town/lantern.glb'),
      loadG('assets/models/town/banner-red.glb'),
    ]);

    if (this.destroyed) return;

    for (const animGltf of [
      knightGltf,
      rangerGltf,
      barbarianGltf,
      mageGltf,
      rogueGltf,
      skelMinionGltf,
      skelWarriorGltf,
      skelMageGltf,
      donkeyGltf,
      wolfGltf,
      bullGltf,
      stagGltf,
      foxGltf,
      cowGltf,
      horseGltf,
    ]) {
      optimizeSkinnedTemplate(animGltf.scene);
    }

    const humanoidClips = [...rigGeneral.animations, ...rigMove.animations];

    // 1. Expanded 56x42m Ashenford Fortress (< 80 draw calls via InstancedMesh)
    const villageRes = buildAshenfordFortress(
      this.state.map,
      {
        wallWood: wallWood.scene,
        stallRed: stallRed.scene,
        stallGreen: stallGreen.scene,
        fountain: fountainGltf.scene,
        fence: fenceGltf.scene,
        cart: townCart.scene,
        lantern: lanternGltf.scene,
        banner: bannerRed.scene,
        crates: cratesGltf.scene,
        barrel: barrelGltf.scene,
        logs: logStackGltf.scene,
        campfire: campfireStones.scene,
        cowGltf,
        horseGltf,
      },
      this.fogCtrl.uniforms,
      (src) => SkeletonUtils.clone(src)
    );
    this.scene.add(villageRes.group);
    for (const lu of villageRes.livestockUnits) {
      this.cullableUnits.push({ root: lu.root, shadowIdx: -1, shadowScale: 1.0, mixer: lu.mixer });
    }
    for (const p of villageRes.lightAnchors) {
      this.lightAnchors.push({ pos: p, color: 0xff9b3b, intensity: 3.4, distance: 16 });
    }

    // 2. Merged Untextured Foliage Chunks & Instanced Textured Trees
    const sharedVcMat = applyFogOfWar(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.08 }),
      this.fogCtrl.uniforms
    );
    const vcTreeGeos = new Map<string, THREE.BufferGeometry>();
    for (const [k, sceneObj, tint, strength] of [
      ['pineTall', treePineTall.scene, 0x2f4d2d, 0.72],
      ['pineRound', treePineRound.scene, 0x345230, 0.72],
      ['oak', treeOak.scene, 0x3b5932, 0.68],
      ['oakDark', treeOakDark.scene, 0x313d2e, 0.65],
    ] as const) {
      const base = extractVertexColoredGeometry(sceneObj, tint, strength);
      if (base) vcTreeGeos.set(k, base);
    }

    const texturedTreeModels: Array<[string, THREE.Object3D, number, number]> = [
      ['dead', treeDead.scene, 0x453d3b, 0.45],
      ['forest', treeForest.scene, 0x3c5433, 0.35],
    ];
    const dummy = new THREE.Object3D();

    const buildTreeLayer = (list: typeof this.state.map.trees, castShadow: boolean, vcChunkSize: number) => {
      const mergedChunks = new Map<string, THREE.BufferGeometry[]>();
      const instChunks = new Map<string, THREE.Matrix4[]>();

      for (const t of list) {
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.yaw, 0);
        const specMult = t.kind === 'forest' || t.kind === 'dead' ? 0.85 : 2.35;
        dummy.scale.setScalar(t.scale * specMult);
        dummy.updateMatrix();

        const vcBase = vcTreeGeos.get(t.kind);
        if (vcBase) {
          const cx = Math.floor((t.x + SKIRT_SIZE) / vcChunkSize);
          const cz = Math.floor((t.z + SKIRT_SIZE) / vcChunkSize);
          const key = `${cx}:${cz}`;
          let arr = mergedChunks.get(key);
          if (!arr) {
            arr = [];
            mergedChunks.set(key, arr);
          }
          const cloned = vcBase.clone();
          cloned.applyMatrix4(dummy.matrix);
          arr.push(cloned);
        } else {
          const cx = Math.floor((t.x + SKIRT_SIZE) / 140);
          const cz = Math.floor((t.z + SKIRT_SIZE) / 140);
          const key = `${t.kind}:${cx}:${cz}`;
          let bucket = instChunks.get(key);
          if (!bucket) {
            bucket = [];
            instChunks.set(key, bucket);
          }
          bucket.push(dummy.matrix.clone());
        }
      }

      for (const arr of mergedChunks.values()) {
        const merged = mergeGeometries(arr, false);
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, sharedVcMat);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = false;
        mesh.frustumCulled = true;
        this.scene.add(mesh);
      }

      for (const [k, sceneObj, tint, strength] of texturedTreeModels) {
        const prefix = `${k}:`;
        for (const [key, mats] of instChunks) {
          if (!key.startsWith(prefix)) continue;
          for (const inst of createInstancedAsset(sceneObj, mats, this.fogCtrl.uniforms, {
            tintHex: tint,
            tintStrength: strength,
            castShadow,
            receiveShadow: false,
            frustumCulled: true,
          })) {
            this.scene.add(inst);
          }
        }
      }
    };

    buildTreeLayer(this.state.map.trees, true, 100);
    buildTreeLayer(this.state.map.vistaTrees, false, 120);

    // Scatter bushes/rocks (textured instanced per 160m) & stumps/mushrooms (merged vertex-colored per 140m)
    const vcPropGeos = new Map<string, THREE.BufferGeometry>();
    for (const [k, sceneObj] of [
      ['stump', stumpOld.scene],
      ['mushroom', mushroomRed.scene],
    ] as const) {
      const base = extractVertexColoredGeometry(sceneObj);
      if (base) vcPropGeos.set(k, base);
    }

    const vcPropChunks = new Map<string, THREE.BufferGeometry[]>();
    const texPropChunks = new Map<string, THREE.Matrix4[]>();
    for (const p of this.state.map.props) {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.kind === 'stump' ? p.scale * 1.8 : p.scale);
      dummy.updateMatrix();

      const vcBase = vcPropGeos.get(p.kind);
      if (vcBase) {
        const cx = Math.floor((p.x + SKIRT_SIZE) / 140);
        const cz = Math.floor((p.z + SKIRT_SIZE) / 140);
        const key = `${cx}:${cz}`;
        let arr = vcPropChunks.get(key);
        if (!arr) {
          arr = [];
          vcPropChunks.set(key, arr);
        }
        const cloned = vcBase.clone();
        cloned.applyMatrix4(dummy.matrix);
        arr.push(cloned);
      } else {
        const cx = Math.floor((p.x + SKIRT_SIZE) / 160);
        const cz = Math.floor((p.z + SKIRT_SIZE) / 160);
        const key = `${p.kind}:${cx}:${cz}`;
        let bucket = texPropChunks.get(key);
        if (!bucket) {
          bucket = [];
          texPropChunks.set(key, bucket);
        }
        bucket.push(dummy.matrix.clone());
      }
    }
    for (const arr of vcPropChunks.values()) {
      const merged = mergeGeometries(arr, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, sharedVcMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      this.scene.add(mesh);
    }
    for (const [k, sceneObj] of [
      ['bush', bushA.scene],
      ['rock', rockA.scene],
    ] as const) {
      const prefix = `${k}:`;
      for (const [key, mats] of texPropChunks) {
        if (!key.startsWith(prefix)) continue;
        for (const inst of createInstancedAsset(sceneObj, mats, this.fogCtrl.uniforms, {
          castShadow: false,
          receiveShadow: false,
          frustumCulled: true,
        })) {
          this.scene.add(inst);
        }
      }
    }

    // 3. Instanced Arched Wooden Bridges (3 InstancedMeshes covering all 6 bridges = 3 draw calls total)
    const plankMats: THREE.Matrix4[] = [];
    const postMats: THREE.Matrix4[] = [];
    const pierMats: THREE.Matrix4[] = [];
    for (const b of this.state.map.bridges) {
      const span = b.halfLength * 2;
      const width = b.halfWidth * 1.85;
      const plankCount = 14;
      for (let i = 0; i < plankCount; i++) {
        const u = (i + 0.5) / plankCount;
        const zOff = (u - 0.5) * span;
        const t = Math.max(0, 1 - Math.abs(zOff) / b.halfLength);
        const deckY = 0.28 + Math.sin(t * Math.PI * 0.5) * 0.58;
        const slope = Math.cos(t * Math.PI * 0.5) * (zOff >= 0 ? -0.14 : 0.14);

        dummy.position.set(b.x, deckY - 0.06, b.z + zOff);
        dummy.rotation.set(slope, 0, 0);
        dummy.scale.set(width, 0.18, span / plankCount - 0.06);
        dummy.updateMatrix();
        plankMats.push(dummy.matrix.clone());

        if (i % 3 === 0 || i === plankCount - 1) {
          for (const sx of [-width * 0.48, width * 0.48]) {
            dummy.position.set(b.x + sx, deckY + 0.36, b.z + zOff);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.24, 0.85, 0.24);
            dummy.updateMatrix();
            postMats.push(dummy.matrix.clone());
          }
        }
      }
      for (const sx of [-width * 0.48, width * 0.48]) {
        dummy.position.set(b.x + sx, 0.98, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.16, 0.14, span);
        dummy.updateMatrix();
        postMats.push(dummy.matrix.clone());
      }
      for (const sz of [-b.halfLength + 0.3, b.halfLength - 0.3]) {
        dummy.position.set(b.x, -0.22, b.z + sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(width + 0.5, 1.3, 0.9);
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
    addInstancedBox(postMats, bridgeTrimMat, true, false);
    addInstancedBox(pierMats, bridgeStoneMat, false, true);

    // 4. Chokepoint Barricades (Z1 Bridge of Thorns @ z=222, Z2 Ash-Gate Crossing @ z=118)
    this.buildBarricades(bridgeWoodMat, bridgeTrimMat, bridgeStoneMat);

    // 5. Waystations & Boss Crater (distance culled outside 95m)
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const wsGroup = new THREE.Group();
      const y = this.state.map.getHeight(ws.x, ws.z);
      const camp = campfireStones.scene.clone();
      prepareMatteMaterials(camp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      camp.position.set(ws.x - 1.8, y, ws.z);
      camp.scale.setScalar(2.2);
      wsGroup.add(camp);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.78, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
      flame.position.set(ws.x - 1.8, y + 0.5, ws.z);
      wsGroup.add(flame);
      this.torchFlames.push(flame);
      this.lightAnchors.push({ pos: new THREE.Vector3(ws.x - 1.8, y + 1.4, ws.z), color: 0xff9838, intensity: 3.8, distance: 18 });

      const tent = tentOpen.scene.clone();
      prepareMatteMaterials(tent, this.fogCtrl.uniforms, { tintHex: 0xa6947a, tintStrength: 0.3, castShadow: false, receiveShadow: false });
      tent.position.set(ws.x + 2.4, y, ws.z - 0.6);
      tent.scale.setScalar(2.1);
      tent.rotation.y = -0.6;
      wsGroup.add(tent);
      this.scene.add(wsGroup);
      this.cullableLandmarks.push({ obj: wsGroup, x: ws.x, z: ws.z, maxDistSq: 95 * 95 });
    }

    const bossY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    const bossColsGroup = new THREE.Group();
    for (const [ox, oz] of [[-4.5, -3.5], [4.5, -3.5], [-4.8, 3.5], [4.5, 3.5]]) {
      const col = columnGltf.scene.clone();
      prepareMatteMaterials(col, this.fogCtrl.uniforms, { tintHex: 0x3b3842, tintStrength: 0.45, castShadow: false, receiveShadow: false });
      col.position.set(BOSS_CRATER_POS.x + ox, this.state.map.getHeight(BOSS_CRATER_POS.x + ox, BOSS_CRATER_POS.z + oz), BOSS_CRATER_POS.z + oz);
      col.scale.setScalar(1.3);
      bossColsGroup.add(col);
    }
    this.scene.add(bossColsGroup);
    this.cullableLandmarks.push({ obj: bossColsGroup, x: BOSS_CRATER_POS.x, z: BOSS_CRATER_POS.z, maxDistSq: 95 * 95 });
    this.lightAnchors.push({ pos: new THREE.Vector3(BOSS_CRATER_POS.x, bossY + 2.2, BOSS_CRATER_POS.z), color: 0x9b4dca, intensity: 4.4, distance: 20 });

    // 6. 4 Branching POIs & 8 War Salvage Chests (distance culled outside 95m)
    for (const poi of this.state.map.pois) {
      const poiGroup = new THREE.Group();
      const py = this.state.map.getHeight(poi.x, poi.z);
      const col = columnGltf.scene.clone();
      prepareMatteMaterials(col, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      col.position.set(poi.x, py, poi.z);
      col.scale.setScalar(poi.kind === 'watchtower' ? 1.5 : 1.1);
      poiGroup.add(col);

      const prop = (poi.kind === 'convoy' ? townCart.scene : poi.kind === 'outpost' ? barrelGltf.scene : cratesGltf.scene).clone();
      prepareMatteMaterials(prop, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      prop.position.set(poi.x + 1.8, py, poi.z + 1.0);
      prop.scale.setScalar(poi.kind === 'convoy' ? 1.9 : 1.4);
      poiGroup.add(prop);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshBasicMaterial({ color: poi.zone === 1 ? 0xe89b3c : 0x9b4dca })
      );
      beacon.position.set(poi.x, py + 2.8, poi.z);
      poiGroup.add(beacon);
      this.scene.add(poiGroup);
      this.poiMarkers.push({ poi, beacon });
      this.cullableLandmarks.push({ obj: poiGroup, x: poi.x, z: poi.z, maxDistSq: 95 * 95 });
    }

    for (const cache of this.state.map.salvageCaches) {
      if (cache.looted) continue;
      const cy = this.state.map.getHeight(cache.x, cache.z);
      const ch = chestGltf.scene.clone();
      prepareMatteMaterials(ch, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
      ch.position.set(cache.x, cy, cache.z);
      ch.scale.setScalar(1.1);
      this.scene.add(ch);
      this.salvageMeshes.set(cache.id, ch);
      this.cullableLandmarks.push({
        obj: ch,
        x: cache.x,
        z: cache.z,
        maxDistSq: 95 * 95,
        extraCheck: () => !cache.looted,
      });
    }

    // 7. Hero + Caravan Crew + Villagers + Monsters + Wildlife
    const spawnHumanoid = (
      baseScene: THREE.Object3D,
      clips: THREE.AnimationClip[],
      x: number,
      z: number,
      tintHex?: number,
      scale = 0.72,
      cullable = true,
      shadowScale = 0.95
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(
        root,
        this.fogCtrl.uniforms,
        tintHex !== undefined
          ? { tintHex, tintStrength: 0.38, castShadow: false, receiveShadow: false }
          : { castShadow: false, receiveShadow: false }
      );
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const shadowIdx = this.allocContactShadow(x, y, z, shadowScale, true);

      const mixer = new THREE.AnimationMixer(root);
      if (cullable) this.cullableUnits.push({ root, shadowIdx, shadowScale, mixer });
      else this.activeCaravanMixers.push(mixer);

      const idleClip = findClip(clips, ['Idle_A', 'Idle_B', 'Idle']);
      const walkClip = findClip(clips, ['Walking_A', 'Walking_B', 'Running_A', 'Walk']);
      const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
      const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
      idleAction?.play();

      return { root, shadowIdx, shadowScale, mixer, idleAction, walkAction, activeMode: 'idle' };
    };

    this.breadcrumbs = [];
    for (let i = 0; i < 90; i++) {
      this.breadcrumbs.push({ x: START_POS.x, z: START_POS.z + i * 0.14 });
    }

    this.heroUnit = spawnHumanoid(knightGltf.scene, humanoidClips, START_POS.x, START_POS.z, 0x5a636d, 0.75, false);
    const shieldProp = shieldRound.scene.clone();
    prepareMatteMaterials(shieldProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    attachPropToBone(this.heroUnit.root, 'handslot.l', shieldProp, 0.9);

    const rowanPt = this.sampleBreadcrumbAt(1.8);
    const rowanUnit = spawnHumanoid(rangerGltf.scene, humanoidClips, rowanPt.x, rowanPt.z, 0x4a5838, 0.72, false);
    const bowProp = bowGltf.scene.clone();
    prepareMatteMaterials(bowProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    attachPropToBone(rowanUnit.root, 'handslot.l', bowProp, 0.9);
    this.followers.push({ unit: rowanUnit, distM: 1.8 });

    const bramPt = this.sampleBreadcrumbAt(3.6);
    const bramUnit = spawnHumanoid(barbarianGltf.scene, humanoidClips, bramPt.x, bramPt.z, 0x6b4b34, 0.74, false);
    const torchProp = handTorch.scene.clone();
    prepareMatteMaterials(torchProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    const torchGlow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffaa44 }));
    torchGlow.position.y = 0.65;
    torchProp.add(torchGlow);
    attachPropToBone(bramUnit.root, 'handslot.r', torchProp, 1.0);
    this.followers.push({ unit: bramUnit, distM: 3.6 });

    const oonaPt = this.sampleBreadcrumbAt(5.4);
    const oonaUnit = spawnHumanoid(mageGltf.scene, humanoidClips, oonaPt.x, oonaPt.z, 0x545d4e, 0.71, false);
    const staffProp = staffGltf.scene.clone();
    prepareMatteMaterials(staffProp, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    attachPropToBone(oonaUnit.root, 'handslot.r', staffProp, 0.95);
    this.followers.push({ unit: oonaUnit, distM: 5.4 });

    const dPt = this.sampleBreadcrumbAt(7.2);
    const dRoot = SkeletonUtils.clone(donkeyGltf.scene);
    prepareMatteMaterials(dRoot, this.fogCtrl.uniforms, { castShadow: false, receiveShadow: false });
    dRoot.scale.setScalar(0.38);
    const dy0 = this.state.map.getWalkHeight(dPt.x, dPt.z);
    dRoot.position.set(dPt.x, dy0, dPt.z);
    this.scene.add(dRoot);
    const dShadowScale = 1.15;
    const dShadowIdx = this.allocContactShadow(dPt.x, dy0, dPt.z, dShadowScale, true);
    const dMixer = new THREE.AnimationMixer(dRoot);
    this.activeCaravanMixers.push(dMixer);
    const dIdle = findClip(donkeyGltf.animations, ['Idle']);
    const dWalk = findClip(donkeyGltf.animations, ['Walk']);
    const dIdleAct = dIdle ? dMixer.clipAction(dIdle) : null;
    const dWalkAct = dWalk ? dMixer.clipAction(dWalk) : null;
    dIdleAct?.play();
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

    // 7 Animated Villagers & Guards inside Expanded Ashenford (distance culled when out of town)
    spawnHumanoid(barbarianGltf.scene, humanoidClips, 143.5, 334.5, 0x705844, 0.72, true); // Garrick
    spawnHumanoid(mageGltf.scene, humanoidClips, 117.5, 352.0, 0x62735d, 0.70, true); // Maren
    spawnHumanoid(rangerGltf.scene, humanoidClips, 143.0, 353.5, 0x7c6244, 0.72, true); // Alden
    spawnHumanoid(rogueGltf.scene, humanoidClips, 126.5, 325.0, 0x646f7d, 0.72, true); // Captain Serra
    spawnHumanoid(knightGltf.scene, humanoidClips, 133.5, 325.0, 0x5c6670, 0.71, true); // North Gate Guard
    spawnHumanoid(knightGltf.scene, humanoidClips, 126.0, 344.5, 0x5f666e, 0.70, true); // Plaza Watchman
    spawnHumanoid(rangerGltf.scene, humanoidClips, 134.2, 348.0, 0x6d6152, 0.70, true); // Town Scout

    // 25 Regular Packs + 2 Gatekeepers + Final Boss (distance culled!)
    for (const p of this.state.map.patrols) {
      let unit: AnimatedUnit;
      if (p.isGatekeeper === 'z1') {
        // The Mire-Tusk Matriarch (1.7x corrupted dark Bull)
        unit = spawnHumanoid(bullGltf.scene, bullGltf.animations, p.homeX, p.homeZ, 0x3b1e2d, 0.62, true, 1.9);
      } else if (p.isGatekeeper === 'z2') {
        // The Cinder-Bound Warden (1.8x armored Skeleton Warrior)
        unit = spawnHumanoid(skelWarriorGltf.scene, humanoidClips, p.homeX, p.homeZ, 0x57336e, 1.25, true, 1.9);
      } else if (p.kind === 'boar') {
        unit = spawnHumanoid(bullGltf.scene, bullGltf.animations, p.homeX, p.homeZ, 0x4b2f24, 0.36, true);
      } else if (p.kind === 'hound' || p.kind === 'ash_hound') {
        const tint = p.kind === 'ash_hound' ? 0x26262a : 0x54455d;
        unit = spawnHumanoid(wolfGltf.scene, wolfGltf.animations, p.homeX, p.homeZ, tint, 0.42, true);
      } else if (p.kind === 'boss') {
        unit = spawnHumanoid(skelWarriorGltf.scene, humanoidClips, p.homeX, p.homeZ, 0x452c52, 1.55, true, 2.4);
        const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0xb75cff }));
        coreGem.position.set(0, 1.25, 0.25);
        unit.root.add(coreGem);
      } else {
        const skelSrc = p.kind === 'puffcap' || p.kind === 'pikeman' ? skelWarriorGltf : p.kind === 'leech' ? skelMageGltf : skelMinionGltf;
        const tint = p.kind === 'puffcap' ? 0x6e3a85 : p.kind === 'leech' ? 0x3b6147 : p.kind === 'pikeman' ? 0x7a8594 : 0x4f6b47;
        unit = spawnHumanoid(skelSrc.scene, humanoidClips, p.homeX, p.homeZ, tint, p.kind === 'pikeman' ? 0.78 : 0.70, true);
      }
      this.patrols.push({ def: p, unit, targetX: p.homeX, targetZ: p.homeZ, waitMs: 500 + Math.random() * 1400 });
    }

    for (const w of this.state.map.wildlife) {
      const src = w.kind === 'stag' ? stagGltf : foxGltf;
      const sc = w.kind === 'stag' ? 0.42 : 0.35;
      const unit = spawnHumanoid(src.scene, src.animations, w.homeX, w.homeZ, undefined, sc, true);
      this.wildlife.push({ def: w, unit, targetX: w.homeX, targetZ: w.homeZ, waitMs: 400 + Math.random() * 1400 });
    }

    this.syncTransportAndBarricades();
    console.log(`[Perf] 260x380m Diorama built in ${(performance.now() - startTimeMs).toFixed(0)} ms`);
  }

  private buildBarricades(woodMat: THREE.Material, darkWoodMat: THREE.Material, _stoneMat: THREE.Material): void {
    // Chokepoint 1 Barricade: 2 InstancedMeshes (beams + spikes) across (130, 222)
    this.barricadeZ1 = new THREE.Group();
    const y1 = this.state.map.getHeight(CHOKEPOINT_1_POS.x, CHOKEPOINT_1_POS.z);
    const barDummy = new THREE.Object3D();
    const count = 7;
    const beamInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.45, 1.4, 0.45), woodMat, count);
    const spikeInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.18, 1.2, 5), darkWoodMat, count);
    beamInst.castShadow = true;
    spikeInst.castShadow = false;
    for (let i = 0; i < count; i++) {
      const dx = -4.5 + i * 1.5;
      barDummy.position.set(CHOKEPOINT_1_POS.x + dx, y1 + 0.7, CHOKEPOINT_1_POS.z);
      barDummy.rotation.set(0, 0, 0);
      barDummy.updateMatrix();
      beamInst.setMatrixAt(i, barDummy.matrix);

      barDummy.position.set(CHOKEPOINT_1_POS.x + dx, y1 + 1.2, CHOKEPOINT_1_POS.z + 0.5);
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

    // Chokepoint 2 Barricade: 1 iron beam + 1 instanced crystal pair across (130, 118)
    this.barricadeZ2 = new THREE.Group();
    const y2 = this.state.map.getHeight(CHOKEPOINT_2_POS.x, CHOKEPOINT_2_POS.z);
    const ironBarMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.85, metalness: 0.25 }), this.fogCtrl.uniforms);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.2, 0.7), ironBarMat);
    beam2.position.set(CHOKEPOINT_2_POS.x, y2 + 1.1, CHOKEPOINT_2_POS.z);
    beam2.castShadow = true;
    this.barricadeZ2.add(beam2);

    const crystalInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xa64dff }),
      2
    );
    barDummy.rotation.set(0, 0, 0);
    [-4.2, 4.2].forEach((sx, idx) => {
      barDummy.position.set(CHOKEPOINT_2_POS.x + sx, y2 + 2.5, CHOKEPOINT_2_POS.z + 0.3);
      barDummy.updateMatrix();
      crystalInst.setMatrixAt(idx, barDummy.matrix);
    });
    crystalInst.instanceMatrix.needsUpdate = true;
    crystalInst.computeBoundingSphere();
    this.barricadeZ2.add(crystalInst);
    this.lightAnchors.push({ pos: new THREE.Vector3(CHOKEPOINT_2_POS.x, y2 + 2.5, CHOKEPOINT_2_POS.z + 1.5), color: 0x9b4dca, intensity: 3.8, distance: 16 });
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
      paintGeo(new THREE.BoxGeometry(1.12, 0.14, 1.56).translate(0, 0.44, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.42, 1.56).translate(-0.52, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.BoxGeometry(0.08, 0.42, 1.56).translate(0.52, 0.72, 0), 0x4d3422),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.32, 6).rotateZ(Math.PI / 2).translate(0, 0.32, -0.46), 0x383d44),
      paintGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.32, 6).rotateZ(Math.PI / 2).translate(0, 0.32, 0.46), 0x383d44),
    ];
    const frameMesh = new THREE.Mesh(mergeGeometries(frameParts, false) ?? frameParts[0], frameMat);
    frameMesh.castShadow = true;
    this.cartRoot.add(frameMesh);

    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.44, 12, 1, false, 0, Math.PI), canvasMat);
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
      stripUv(new THREE.TorusGeometry(0.28, 0.045, 6, 14).rotateY(Math.PI / 2)),
    ];
    for (let s = 0; s < 3; s++) {
      wheelParts.push(stripUv(new THREE.BoxGeometry(0.04, 0.54, 0.04).rotateX((s * Math.PI) / 3)));
    }
    const wheelGeo = mergeGeometries(wheelParts, false) ?? wheelParts[0];
    this.cartWheelsInst = new THREE.InstancedMesh(wheelGeo, woodMat, 4);
    this.cartWheelsInst.castShadow = false;
    this.cartWheelsInst.frustumCulled = false;
    this.updateCartWheelMatrices();
    this.cartRoot.add(this.cartWheelsInst);

    const cPt = this.sampleBreadcrumbAt(9.8);
    const cy0 = this.state.map.getWalkHeight(cPt.x, cPt.z);
    this.cartRoot.position.set(cPt.x, cy0, cPt.z);
    this.scene.add(this.cartRoot);
    this.cartShadowIdx = this.allocContactShadow(cPt.x, cy0, cPt.z, 1.615, true);

    const shaftGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 6);
    this.cartShaftsInst = new THREE.InstancedMesh(shaftGeo, woodMat, 2);
    this.cartShaftsInst.castShadow = false;
    this.cartShaftsInst.frustumCulled = false;
    this.scene.add(this.cartShaftsInst);
  }

  private updateCartWheelMatrices(): void {
    const coords: Array<[number, number]> = [
      [-0.66, -0.46],
      [0.66, -0.46],
      [-0.66, 0.46],
      [0.66, 0.46],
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
      if (this.breadcrumbs.length > 96) this.breadcrumbs.pop();
    }
  }

  private setUnitMode(unit: AnimatedUnit, mode: 'idle' | 'walk'): void {
    if (unit.activeMode === mode) return;
    unit.activeMode = mode;
    const next = mode === 'walk' ? unit.walkAction : unit.idleAction;
    const prev = mode === 'walk' ? unit.idleAction : unit.walkAction;
    if (next && next !== prev) {
      next.reset().fadeIn(0.16).play();
      prev?.fadeOut(0.16);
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
      this.setContactShadow(this.cartShadowIdx, cp.x, cp.y, cp.z, 1.615, showCart);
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
      this.targetZoomDist = Math.max(22, Math.min(78, this.targetZoomDist + e.deltaY * 0.03));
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

    for (let t = 9.5; t <= 165; t += 1.6) {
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
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 5.0) {
        poiName = p.name;
        break;
      }
    }

    let patrolLabel: string | undefined;
    for (const p of this.patrols) {
      if (Math.hypot(hit.x - p.unit.root.position.x, hit.z - p.unit.root.position.z) <= (p.def.isBoss ? 3.5 : 2.2)) {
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
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 5.0) {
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

  private readonly loop = (nowMs: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDeltaMs = Math.max(0.5, nowMs - this.prevTimeMs);
    this.prevTimeMs = nowMs;
    const dt = Math.min(rawDeltaMs, 50) / 1000;

    this.trackFps(rawDeltaMs);
    this.encounterCooldownMs = Math.max(0, this.encounterCooldownMs - rawDeltaMs);
    this.waterObj.material.uniforms.uTime.value = nowMs * 0.001;

    for (let i = 0; i < this.poiMarkers.length; i++) {
      this.poiMarkers[i].beacon.rotation.y += dt * 1.3;
    }
    for (let i = 0; i < this.torchFlames.length; i++) {
      const f = this.torchFlames[i];
      f.scale.y = 0.88 + Math.sin(nowMs * 0.012 + i) * 0.16;
    }

    if (this.heroUnit && !this.state.isModalOpen) {
      this.updateHeroMovement(dt);
      this.updateFollowersAndCart();
      this.updatePatrolsAndWildlife(dt);
    }

    for (let i = 0; i < this.activeCaravanMixers.length; i++) {
      this.activeCaravanMixers[i].update(dt);
    }

    // Distance Culling for Villagers, Livestock, Wildlife, Monster Patrols, Landmarks & Barricades
    const px = this.state.partyX;
    const pz = this.state.partyZ;
    for (let i = 0; i < this.cullableUnits.length; i++) {
      const cu = this.cullableUnits[i];
      const dx = cu.root.position.x - px;
      const dz = cu.root.position.z - pz;
      const distSq = dx * dx + dz * dz;
      const visible = distSq <= 58 * 58;
      if (cu.root.visible !== visible) {
        cu.root.visible = visible;
        const p = cu.root.position;
        this.setContactShadow(cu.shadowIdx, p.x, p.y, p.z, cu.shadowScale, visible);
      }
      if (distSq <= 45 * 45) {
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
      const vis1 = !this.state.gatekeepersDefeated.z1 && dx1 * dx1 + dz1 * dz1 <= 100 * 100;
      if (this.barricadeZ1.visible !== vis1) this.barricadeZ1.visible = vis1;
    }
    if (this.barricadeZ2) {
      const dx2 = CHOKEPOINT_2_POS.x - px;
      const dz2 = CHOKEPOINT_2_POS.z - pz;
      const vis2 = !this.state.gatekeepersDefeated.z2 && dx2 * dx2 + dz2 * dz2 <= 100 * 100;
      if (this.barricadeZ2.visible !== vis2) this.barricadeZ2.visible = vis2;
    }

    if (this.shadowDirty) {
      this.contactShadowsInst.instanceMatrix.needsUpdate = true;
      this.shadowDirty = false;
    }

    this.updateCameraAndLights(dt);
    this.updateRoutePreview();
    this.renderer.render(this.scene, this.camera);
  };

  private canStandAt(x: number, z: number): boolean {
    if (this.state.map.isSolidAt(x, z, 0.65, this.state.gatekeepersDefeated)) return false;
    if (this.state.transport !== 'backpack' && this.state.map.terrainAt(x, z) === 'roots') return false;
    return true;
  }

  private updateHeroMovement(dt: number): void {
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
      if (dist <= 0.4) {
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
    this.audio.update(dt, movedM, curTerrain);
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

    const muleDist = this.state.transport === 'cart' ? 7.0 : 7.3;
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
      const cPt = this.sampleBreadcrumbAt(9.6);
      const cdx = dPt.x - cPt.x;
      const cdz = dPt.z - cPt.z;
      const moved = Math.hypot(cPt.x - this.cartRoot.position.x, cPt.z - this.cartRoot.position.z);
      const cy = this.state.map.getWalkHeight(cPt.x, cPt.z);
      this.cartRoot.position.set(cPt.x, cy, cPt.z);
      this.setContactShadow(this.cartShadowIdx, cPt.x, cy, cPt.z, 1.615, true);
      if (Math.hypot(cdx, cdz) > 0.05) this.cartRoot.rotation.y = Math.atan2(cdx, cdz);

      if (moved > 0.001) {
        this.cartWheelAngle += moved / 0.3;
        this.updateCartWheelMatrices();
      }

      const hitchLen = Math.max(0.01, Math.hypot(cdx, cdz));
      const nx = -cdz / hitchLen;
      const nz = cdx / hitchLen;

      const placeShaft = (idx: number, sideOffset: number) => {
        this._vA.set(cPt.x + (cdx / hitchLen) * 0.72 + nx * sideOffset, cy + 0.44, cPt.z + (cdz / hitchLen) * 0.72 + nz * sideOffset);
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
      placeShaft(0, 0.24);
      placeShaft(1, -0.24);
      this.cartShaftsInst.instanceMatrix.needsUpdate = true;
    }
  }

  private updatePatrolsAndWildlife(dt: number): void {
    const hx = this.state.partyX;
    const hz = this.state.partyZ;

    const stepWalker = (unit: AnimatedUnit, homeX: number, homeZ: number, radius: number, speed: number, target: { targetX: number; targetZ: number; waitMs: number }) => {
      if (!unit.root.visible) return;
      const dx = target.targetX - unit.root.position.x;
      const dz = target.targetZ - unit.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.25) {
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
          this.setUnitMode(unit, 'walk');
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

      stepWalker(p.unit, p.def.homeX, p.def.homeZ, p.def.patrolRadius, p.def.speed, p);
      const triggerR = p.def.isGatekeeper ? 4.2 : p.def.isBoss ? 3.5 : 2.3;
      if (this.encounterCooldownMs <= 0 && Math.hypot(hx - p.unit.root.position.x, hz - p.unit.root.position.z) <= triggerR) {
        this.encounterCooldownMs = 3000;
        const msg = p.def.isGatekeeper
          ? `Blocked by ${p.def.name} (Z${p.def.tier} Gatekeeper) — Combat unlocks in Gate 3.2 [Press G to preview]`
          : `Battle UI unlocks in Gate 3.2 — Spotted ${p.def.displayLabel}`;
        EventBus.emit('toast:show', { text: msg, tone: 'blight' });
      }
    }

    for (const w of this.wildlife) {
      stepWalker(w.unit, w.def.homeX, w.def.homeZ, w.def.patrolRadius, w.def.speed, w);
    }
  }

  private positionCameraImmediate(): void {
    const focusX = Math.max(16, Math.min(244, this.state.partyX));
    const focusZ = Math.max(16, Math.min(364, this.state.partyZ));
    const y = this.state.map.getWalkHeight(focusX, focusZ);
    const pitchRad = (47 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;
    this.camera.position.set(focusX, y + offY, focusZ + offZ);
    this.camera.lookAt(focusX, y + 0.8, focusZ - 1.2);
  }

  private updateCameraAndLights(dt: number): void {
    this.zoomDist += (this.targetZoomDist - this.zoomDist) * Math.min(1, dt * 8);

    // Relax twilight fog cleanly when zooming out to 78m panoramic overview
    const dynFog = BASE_FOG_DENSITY * (38 / Math.max(38, this.zoomDist));
    this.sceneFog.density = dynFog;
    this.waterObj.material.uniforms.uFogDensity.value = dynFog;

    // Layer 2 Camera Focus Clamping [16..244, 16..364] keeps frustum inside 80m Vista Skirt even at 78m zoom
    const focusX = Math.max(16, Math.min(244, this.state.partyX));
    const focusZ = Math.max(16, Math.min(364, this.state.partyZ));
    const y = this.state.map.getWalkHeight(focusX, focusZ);

    const pitchRad = (47 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;

    this._vA.set(focusX, y + offY, focusZ + offZ);
    this.camera.position.lerp(this._vA, Math.min(1, dt * 7.5));
    this._vB.set(focusX, y + 0.8, focusZ - 1.2);
    this.camera.lookAt(this._vB);

    const snapX = Math.round(this.state.partyX * 2) * 0.5;
    const snapZ = Math.round(this.state.partyZ * 2) * 0.5;
    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.sunLight.position.set(snapX + 18, 36, snapZ + 14);

    const torchOwner = this.followers[1]?.unit.root.position ?? this.heroUnit?.root.position;
    if (torchOwner) {
      this.partyLight.position.set(torchOwner.x, torchOwner.y + 1.8, torchOwner.z);
    }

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
          pl.intensity = anc.intensity;
          pl.distance = anc.distance;
        } else {
          pl.intensity = 0;
        }
      }
    }
  }

  private updateRoutePreview(): void {
    if (this.activeWaypoints.length === 0) {
      this.routeLine.visible = false;
      this.routeTargetRing.visible = false;
      return;
    }
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(this.state.partyX, this.state.map.getWalkHeight(this.state.partyX, this.state.partyZ) + 0.14, this.state.partyZ),
    ];
    for (const wp of this.activeWaypoints) {
      pts.push(new THREE.Vector3(wp.x, this.state.map.getWalkHeight(wp.x, wp.z) + 0.14, wp.z));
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
    if (this.fpsEmitAccumMs >= 500 && this.frameTimes.length >= 10) {
      this.fpsEmitAccumMs = 0;
      const sorted = [...this.frameTimes].sort((a, b) => a - b);
      const medDelta = sorted[Math.floor(sorted.length * 0.5)];
      const lowDelta = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      const medianFps = Math.min(60, Math.round(1000 / Math.max(1, medDelta)));
      const low1Fps = Math.min(60, Math.round(1000 / Math.max(1, lowDelta)));
      const calls = this.renderer.info.render.calls;
      const triangles = this.renderer.info.render.triangles;
      EventBus.emit('perf:fps', { medianFps, low1Fps, calls, triangles });

      (window as unknown as Record<string, unknown>).__BB_PERF__ = {
        fps: medianFps,
        low1Fps,
        calls,
        triangles,
        camDist: Math.round(this.zoomDist),
        partyX: Number(this.state.partyX.toFixed(1)),
        partyZ: Number(this.state.partyZ.toFixed(1)),
        zone: this.state.getLocationPillText(),
      };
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
    this.renderer.dispose();
  }
}
