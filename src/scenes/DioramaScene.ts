import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AudioManager } from '../core/AudioManager.ts';
import { EventBus } from '../core/EventBus.ts';
import { findWorldPath, type WorldPoint } from '../core/Pathfinder.ts';
import {
  ASHENFORD_BOUNDS,
  BOSS_CRATER_POS,
  START_POS,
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
import { createInstancedAsset, prepareMatteMaterials } from './InstancedHelper.ts';
import { buildAshenfordFortress } from './VillageBuilder.ts';
import { createBeerLambertWater, type RiverWaterObject } from './WaterShader.ts';

interface AnimatedUnit {
  root: THREE.Object3D;
  shadow: THREE.Mesh;
  mixer: THREE.AnimationMixer;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  activeMode: 'idle' | 'walk';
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
  private readonly fogCtrl: FogOfWarController;
  private readonly audio: AudioManager;

  private sunLight!: THREE.DirectionalLight;
  private partyLight!: THREE.PointLight;
  private pooledLights: THREE.PointLight[] = [];
  private lightAnchors: LightAnchor[] = [];
  private waterObj!: RiverWaterObject;

  private allMixers: THREE.AnimationMixer[] = [];
  private heroUnit!: AnimatedUnit;
  private followers: Array<{ unit: AnimatedUnit; distM: number }> = [];
  private donkeyUnit!: AnimatedUnit;
  private cartRoot!: THREE.Group;
  private cartWheels: THREE.Object3D[] = [];
  private cartShadow!: THREE.Mesh;
  private shaftL!: THREE.Mesh;
  private shaftR!: THREE.Mesh;

  private breadcrumbs: WorldPoint[] = [];
  private activeWaypoints: WorldPoint[] = [];
  private routeLine!: THREE.Line;
  private routeTargetRing!: THREE.Mesh;

  private patrols: PatrolRuntime[] = [];
  private wildlife: WildlifeRuntime[] = [];
  private salvageMeshes = new Map<string, THREE.Object3D>();
  private poiMarkers: Array<{ poi: PoiDef; beacon: THREE.Mesh }> = [];
  private torchFlames: THREE.Mesh[] = [];

  private zoomDist = 33;
  private targetZoomDist = 33;
  private encounterCooldownMs = 0;
  private heroMoving = false;

  // Input state
  private keysDown = new Set<string>();
  private isPointerDown = false;
  private lastPathTimeMs = 0;
  private lastHoverTimeMs = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  // Loop & FPS tracking
  private rafId = 0;
  private prevTimeMs = 0;
  private destroyed = false;
  private frameTimes: number[] = [];
  private fpsEmitAccumMs = 0;

  // Scratch vectors to prevent GC stalls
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    parentEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const bgColor = 0x0c1320;
    const fogColor = 0x101928;
    const fogDensity = 0.0075;
    this.scene.background = new THREE.Color(bgColor);
    this.scene.fog = new THREE.FogExp2(fogColor, fogDensity);

    this.camera = new THREE.PerspectiveCamera(35, w / h, 0.5, 220);
    this.fogCtrl = new FogOfWarController();
    this.audio = new AudioManager(state);

    this.setupLighting();
    this.buildTerrain();
    this.waterObj = createBeerLambertWater(this.state.map, this.fogCtrl.uniforms, fogColor, fogDensity);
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

    this.positionCameraImmediate();
    this.bindEvents();

    // Render Frame 0 immediately (< 0.1s) while curated GLBs finish streaming asynchronously
    this.prevTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    void this.loadAllAssets(performance.now());
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0x7898c8, 0x2d382d, 1.25);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xaac6f2, 1.55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 95;
    const halfFrustum = 22.5; // 45m x 45m snapped to 0.5m increments
    this.sunLight.shadow.camera.left = -halfFrustum;
    this.sunLight.shadow.camera.right = halfFrustum;
    this.sunLight.shadow.camera.top = halfFrustum;
    this.sunLight.shadow.camera.bottom = -halfFrustum;
    this.sunLight.shadow.bias = -0.0007;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Strictly max 6 PointLights active (1 party lantern + 5 nearest warm/blight anchors)
    this.partyLight = new THREE.PointLight(0xff9c3b, 3.6, 18, 1.4);
    this.scene.add(this.partyLight);

    for (let i = 0; i < 5; i++) {
      const pl = new THREE.PointLight(0xff9c3b, 0, 18, 1.4);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private buildTerrain(): void {
    const map = this.state.map;
    const geom = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, WORLD_WIDTH, WORLD_DEPTH);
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

      if (w.mud > 0.02) scratch.lerp(cMud, w.mud * 0.85);
      if (w.spore > 0.02) scratch.lerp(cSpore, w.spore * 0.7);
      if (road > 0.02) scratch.lerp(cRoad, road * 0.88);

      if (rInfo.inRiver) {
        scratch.lerp(cBed, 0.85);
      } else if (rInfo.bankDist < 2.1) {
        scratch.lerp(cBank, (1 - rInfo.bankDist / 2.1) * 0.78);
      }

      colors[i * 3] = scratch.r;
      colors[i * 3 + 1] = scratch.g;
      colors[i * 3 + 2] = scratch.b;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();

    // Procedural tactile micro-grain CanvasTexture (256x256, RepeatWrapping, matte)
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
    grainTex.repeat.set(40, 55);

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
    this.scene.add(mesh);
  }

  private createContactShadow(radius = 0.65): THREE.Mesh {
    const geom = new THREE.CircleGeometry(radius, 16);
    geom.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x070a0d,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geom, mat);
    m.renderOrder = 1;
    return m;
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
      wallStone,
      wallDoor,
      wallWindow,
      wallBroken,
      roofGable,
      roofHigh,
      chimneyGltf,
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

    const humanoidClips = [...rigGeneral.animations, ...rigMove.animations];

    // 1. Ashenford 4-Sided Fortress + Livestock Pen + Upgradeable Slots
    const villageRes = buildAshenfordFortress(
      this.state.map,
      {
        wallWood: wallWood.scene,
        wallStone: wallStone.scene,
        wallDoor: wallDoor.scene,
        wallWindow: wallWindow.scene,
        wallBroken: wallBroken.scene,
        roofGable: roofGable.scene,
        roofHigh: roofHigh.scene,
        chimney: chimneyGltf.scene,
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
    this.allMixers.push(...villageRes.animMixers);
    for (const p of villageRes.lightAnchors) {
      this.lightAnchors.push({ pos: p, color: 0xff9b3b, intensity: 3.4, distance: 16 });
    }

    // 2. Instanced Forest Groves & Props (1,000+ objects, multi-mesh safe)
    const treeBuckets: Record<string, THREE.Matrix4[]> = {
      pineTall: [],
      pineRound: [],
      oak: [],
      oakDark: [],
      dead: [],
      forest: [],
    };
    const dummy = new THREE.Object3D();
    for (const t of this.state.map.trees) {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      // Normalize Kenney Nature (~1m base) vs KayKit Nature (~4m base) tree heights cleanly
      const specMult = t.kind === 'forest' || t.kind === 'dead' ? 0.85 : 2.35;
      dummy.scale.setScalar(t.scale * specMult);
      dummy.updateMatrix();
      treeBuckets[t.kind].push(dummy.matrix.clone());
    }
    const treeModels: Array<[string, THREE.Object3D, number, number]> = [
      ['pineTall', treePineTall.scene, 0x2f4d2d, 0.72],
      ['pineRound', treePineRound.scene, 0x345230, 0.72],
      ['oak', treeOak.scene, 0x3b5932, 0.68],
      ['oakDark', treeOakDark.scene, 0x313d2e, 0.65],
      ['dead', treeDead.scene, 0x453d3b, 0.45],
      ['forest', treeForest.scene, 0x3c5433, 0.35],
    ];
    for (const [k, sceneObj, tint, strength] of treeModels) {
      for (const inst of createInstancedAsset(sceneObj, treeBuckets[k], this.fogCtrl.uniforms, { tintHex: tint, tintStrength: strength })) {
        this.scene.add(inst);
      }
    }

    const propBuckets: Record<string, THREE.Matrix4[]> = { bush: [], rock: [], mushroom: [], stump: [], logs: [] };
    for (const p of this.state.map.props) {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.kind === 'stump' ? p.scale * 1.8 : p.scale);
      dummy.updateMatrix();
      propBuckets[p.kind].push(dummy.matrix.clone());
    }
    const propModels: Array<[string, THREE.Object3D]> = [
      ['bush', bushA.scene],
      ['rock', rockA.scene],
      ['mushroom', mushroomRed.scene],
      ['stump', stumpOld.scene],
    ];
    for (const [k, sceneObj] of propModels) {
      for (const inst of createInstancedAsset(sceneObj, propBuckets[k], this.fogCtrl.uniforms)) {
        this.scene.add(inst);
      }
    }

    // 3. 6 Arched Wooden Bridges with Plank Ribs, Railings & Stone Abutments
    const bridgeWoodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.9, metalness: 0.05 }), this.fogCtrl.uniforms);
    const bridgeTrimMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3c2718, roughness: 0.92, metalness: 0.05 }), this.fogCtrl.uniforms);
    const bridgeStoneMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x595751, roughness: 0.92, metalness: 0.06 }), this.fogCtrl.uniforms);

    for (const b of this.state.map.bridges) {
      const bGroup = new THREE.Group();
      const span = b.halfLength * 2;
      const width = b.halfWidth * 1.85;
      const plankCount = 14;
      for (let i = 0; i < plankCount; i++) {
        const u = (i + 0.5) / plankCount;
        const zOff = (u - 0.5) * span;
        const t = Math.max(0, 1 - Math.abs(zOff) / b.halfLength);
        const deckY = 0.28 + Math.sin(t * Math.PI * 0.5) * 0.55;
        const slope = Math.cos(t * Math.PI * 0.5) * (zOff >= 0 ? -0.14 : 0.14);

        const plank = new THREE.Mesh(new THREE.BoxGeometry(width, 0.18, span / plankCount - 0.06), i % 2 === 0 ? bridgeWoodMat : bridgeTrimMat);
        plank.position.set(b.x, deckY - 0.06, b.z + zOff);
        plank.rotation.x = slope;
        plank.castShadow = true;
        plank.receiveShadow = true;
        bGroup.add(plank);

        if (i % 3 === 0 || i === plankCount - 1) {
          for (const sx of [-width * 0.48, width * 0.48]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.85, 0.24), bridgeTrimMat);
            post.position.set(b.x + sx, deckY + 0.36, b.z + zOff);
            post.castShadow = true;
            bGroup.add(post);
          }
        }
      }
      for (const sx of [-width * 0.48, width * 0.48]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, span), bridgeWoodMat);
        rail.position.set(b.x + sx, 0.95, b.z);
        rail.castShadow = true;
        bGroup.add(rail);
      }
      for (const sz of [-b.halfLength + 0.3, b.halfLength - 0.3]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 1.3, 0.9), bridgeStoneMat);
        pier.position.set(b.x, -0.22, b.z + sz);
        pier.receiveShadow = true;
        bGroup.add(pier);
      }
      this.scene.add(bGroup);
    }

    // 4. Waystations (Campfires, Tents, Crates) & Boss Crater Altar
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      const y = this.state.map.getHeight(ws.x, ws.z);
      const camp = campfireStones.scene.clone();
      prepareMatteMaterials(camp, this.fogCtrl.uniforms);
      camp.position.set(ws.x - 1.6, y, ws.z);
      camp.scale.setScalar(2.2);
      this.scene.add(camp);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
      flame.position.set(ws.x - 1.6, y + 0.5, ws.z);
      this.scene.add(flame);
      this.torchFlames.push(flame);
      this.lightAnchors.push({ pos: new THREE.Vector3(ws.x - 1.6, y + 1.4, ws.z), color: 0xff9838, intensity: 3.8, distance: 18 });

      const tent = tentOpen.scene.clone();
      prepareMatteMaterials(tent, this.fogCtrl.uniforms, { tintHex: 0xa6947a, tintStrength: 0.3 });
      tent.position.set(ws.x + 2.2, y, ws.z - 0.6);
      tent.scale.setScalar(2.1);
      tent.rotation.y = -0.6;
      this.scene.add(tent);
    }

    // Boss Crater Violet Core Altar + Shattered Pillars
    const bossY = this.state.map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    for (const [ox, oz] of [[-4.2, -3.4], [4.4, -3.0], [-4.8, 3.2], [4.2, 3.5]]) {
      const col = columnGltf.scene.clone();
      prepareMatteMaterials(col, this.fogCtrl.uniforms, { tintHex: 0x3b3842, tintStrength: 0.45 });
      col.position.set(BOSS_CRATER_POS.x + ox, this.state.map.getHeight(BOSS_CRATER_POS.x + ox, BOSS_CRATER_POS.z + oz), BOSS_CRATER_POS.z + oz);
      col.scale.setScalar(1.3);
      this.scene.add(col);
    }
    this.lightAnchors.push({ pos: new THREE.Vector3(BOSS_CRATER_POS.x, bossY + 2.2, BOSS_CRATER_POS.z), color: 0x9b4dca, intensity: 4.4, distance: 20 });

    // 5. 4 Branching POIs & 8 War Salvage Chests
    for (const poi of this.state.map.pois) {
      const py = this.state.map.getHeight(poi.x, poi.z);
      const col = columnGltf.scene.clone();
      prepareMatteMaterials(col, this.fogCtrl.uniforms);
      col.position.set(poi.x, py, poi.z);
      col.scale.setScalar(poi.kind === 'watchtower' ? 1.5 : 1.1);
      this.scene.add(col);

      const prop = (poi.kind === 'convoy' ? townCart.scene : poi.kind === 'outpost' ? barrelGltf.scene : cratesGltf.scene).clone();
      prepareMatteMaterials(prop, this.fogCtrl.uniforms);
      prop.position.set(poi.x + 1.8, py, poi.z + 1.0);
      prop.scale.setScalar(poi.kind === 'convoy' ? 1.9 : 1.4);
      this.scene.add(prop);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshBasicMaterial({ color: poi.zone === 1 ? 0xe89b3c : 0x9b4dca })
      );
      beacon.position.set(poi.x, py + 2.8, poi.z);
      this.scene.add(beacon);
      this.poiMarkers.push({ poi, beacon });
    }

    for (const cache of this.state.map.salvageCaches) {
      if (cache.looted) continue;
      const cy = this.state.map.getHeight(cache.x, cache.z);
      const ch = chestGltf.scene.clone();
      prepareMatteMaterials(ch, this.fogCtrl.uniforms);
      ch.position.set(cache.x, cy, cache.z);
      ch.scale.setScalar(1.1);
      this.scene.add(ch);
      this.salvageMeshes.set(cache.id, ch);
    }

    // 6. Hero + Caravan Crew + NPCs + Donkey + Composite Rotating-Wheel Cart
    const spawnHumanoid = (
      baseScene: THREE.Object3D,
      clips: THREE.AnimationClip[],
      x: number,
      z: number,
      tintHex?: number,
      scale = 0.72
    ): AnimatedUnit => {
      const root = SkeletonUtils.clone(baseScene);
      prepareMatteMaterials(root, this.fogCtrl.uniforms, tintHex !== undefined ? { tintHex, tintStrength: 0.38 } : {});
      root.scale.setScalar(scale);
      const y = this.state.map.getWalkHeight(x, z);
      root.position.set(x, y, z);
      this.scene.add(root);

      const shadow = this.createContactShadow(0.62);
      shadow.position.set(x, y + 0.03, z);
      this.scene.add(shadow);

      const mixer = new THREE.AnimationMixer(root);
      this.allMixers.push(mixer);
      const idleClip = findClip(clips, ['Idle_A', 'Idle_B', 'Idle']);
      const walkClip = findClip(clips, ['Walking_A', 'Walking_B', 'Running_A', 'Walk']);
      const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
      const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
      idleAction?.play();

      return { root, shadow, mixer, idleAction, walkAction, activeMode: 'idle' };
    };

    // Pre-populate breadcrumbs trailing south through Ashenford North Gate
    this.breadcrumbs = [];
    for (let i = 0; i < 90; i++) {
      this.breadcrumbs.push({ x: START_POS.x, z: START_POS.z + i * 0.14 });
    }

    // Leader: Torin (Knight + Shield)
    this.heroUnit = spawnHumanoid(knightGltf.scene, humanoidClips, START_POS.x, START_POS.z, 0x5a636d, 0.75);
    const shieldProp = shieldRound.scene.clone();
    prepareMatteMaterials(shieldProp, this.fogCtrl.uniforms);
    attachPropToBone(this.heroUnit.root, 'handslot.l', shieldProp, 0.9);

    // Followers: Rowan (Ranger + Bow), Bramwell (Barbarian + Torch), Oona (Mage + Staff)
    const rowanPt = this.sampleBreadcrumbAt(1.8);
    const rowanUnit = spawnHumanoid(rangerGltf.scene, humanoidClips, rowanPt.x, rowanPt.z, 0x4a5838, 0.72);
    const bowProp = bowGltf.scene.clone();
    prepareMatteMaterials(bowProp, this.fogCtrl.uniforms);
    attachPropToBone(rowanUnit.root, 'handslot.l', bowProp, 0.9);
    this.followers.push({ unit: rowanUnit, distM: 1.8 });

    const bramPt = this.sampleBreadcrumbAt(3.6);
    const bramUnit = spawnHumanoid(barbarianGltf.scene, humanoidClips, bramPt.x, bramPt.z, 0x6b4b34, 0.74);
    const torchProp = handTorch.scene.clone();
    prepareMatteMaterials(torchProp, this.fogCtrl.uniforms);
    const torchGlow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffaa44 }));
    torchGlow.position.y = 0.65;
    torchProp.add(torchGlow);
    attachPropToBone(bramUnit.root, 'handslot.r', torchProp, 1.0);
    this.followers.push({ unit: bramUnit, distM: 3.6 });

    const oonaPt = this.sampleBreadcrumbAt(5.4);
    const oonaUnit = spawnHumanoid(mageGltf.scene, humanoidClips, oonaPt.x, oonaPt.z, 0x545d4e, 0.71);
    const staffProp = staffGltf.scene.clone();
    prepareMatteMaterials(staffProp, this.fogCtrl.uniforms);
    attachPropToBone(oonaUnit.root, 'handslot.r', staffProp, 0.95);
    this.followers.push({ unit: oonaUnit, distM: 5.4 });

    // Donkey + Composite Rotating-Wheel Cart + Harness Shafts
    const dPt = this.sampleBreadcrumbAt(7.2);
    const dRoot = SkeletonUtils.clone(donkeyGltf.scene);
    prepareMatteMaterials(dRoot, this.fogCtrl.uniforms);
    dRoot.scale.setScalar(0.38);
    dRoot.position.set(dPt.x, this.state.map.getWalkHeight(dPt.x, dPt.z), dPt.z);
    this.scene.add(dRoot);
    const dShadow = this.createContactShadow(0.75);
    this.scene.add(dShadow);
    const dMixer = new THREE.AnimationMixer(dRoot);
    this.allMixers.push(dMixer);
    const dIdle = findClip(donkeyGltf.animations, ['Idle']);
    const dWalk = findClip(donkeyGltf.animations, ['Walk']);
    const dIdleAct = dIdle ? dMixer.clipAction(dIdle) : null;
    const dWalkAct = dWalk ? dMixer.clipAction(dWalk) : null;
    dIdleAct?.play();
    this.donkeyUnit = { root: dRoot, shadow: dShadow, mixer: dMixer, idleAction: dIdleAct, walkAction: dWalkAct, activeMode: 'idle' };

    this.buildCompositeCart();

    // Ashenford Villagers & Fortress Guards
    spawnHumanoid(barbarianGltf.scene, humanoidClips, 88.0, 193.5, 0x705844, 0.72); // Garrick (Forge)
    spawnHumanoid(mageGltf.scene, humanoidClips, 71.5, 202.2, 0x62735d, 0.70); // Maren (Apothecary)
    spawnHumanoid(rangerGltf.scene, humanoidClips, 88.2, 202.4, 0x7c6244, 0.72); // Alden (Stables)
    spawnHumanoid(rogueGltf.scene, humanoidClips, 77.6, 186.2, 0x646f7d, 0.72); // Captain Serra (North Gate)
    spawnHumanoid(knightGltf.scene, humanoidClips, 82.4, 186.2, 0x5c6670, 0.71); // Gate Guard

    // 7. Monsters (13 Patrols + The Leaking Colossus Boss) & Peaceful Z1 Wildlife
    for (const p of this.state.map.patrols) {
      let unit: AnimatedUnit;
      if (p.kind === 'boar') {
        unit = spawnHumanoid(bullGltf.scene, bullGltf.animations, p.homeX, p.homeZ, 0x4b2f24, 0.36);
      } else if (p.kind === 'hound' || p.kind === 'ash_hound') {
        const tint = p.kind === 'ash_hound' ? 0x26262a : 0x54455d;
        unit = spawnHumanoid(wolfGltf.scene, wolfGltf.animations, p.homeX, p.homeZ, tint, 0.42);
      } else if (p.kind === 'boss') {
        unit = spawnHumanoid(skelWarriorGltf.scene, humanoidClips, p.homeX, p.homeZ, 0x452c52, 1.55);
        const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0xb75cff }));
        coreGem.position.set(0, 1.25, 0.25);
        unit.root.add(coreGem);
        unit.shadow.scale.setScalar(2.4);
      } else {
        const skelSrc = p.kind === 'puffcap' || p.kind === 'pikeman' ? skelWarriorGltf : p.kind === 'leech' ? skelMageGltf : skelMinionGltf;
        const tint = p.kind === 'puffcap' ? 0x6e3a85 : p.kind === 'leech' ? 0x3b6147 : p.kind === 'pikeman' ? 0x7a8594 : 0x4f6b47;
        unit = spawnHumanoid(skelSrc.scene, humanoidClips, p.homeX, p.homeZ, tint, p.kind === 'pikeman' ? 0.78 : 0.70);
      }
      this.patrols.push({ def: p, unit, targetX: p.homeX, targetZ: p.homeZ, waitMs: 500 + Math.random() * 1400 });
    }

    for (const w of this.state.map.wildlife) {
      const src = w.kind === 'stag' ? stagGltf : foxGltf;
      const sc = w.kind === 'stag' ? 0.42 : 0.35;
      const unit = spawnHumanoid(src.scene, src.animations, w.homeX, w.homeZ, undefined, sc);
      this.wildlife.push({ def: w, unit, targetX: w.homeX, targetZ: w.homeZ, waitMs: 400 + Math.random() * 1400 });
    }

    this.syncTransportVisibility();
    const elapsed = (performance.now() - startTimeMs).toFixed(0);
    console.log(`[Perf] 3D Diorama loaded & built in ${elapsed} ms`);
  }

  private buildCompositeCart(): void {
    this.cartRoot = new THREE.Group();
    this.cartWheels = [];

    const woodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x4d3422, roughness: 0.9, metalness: 0.06 }), this.fogCtrl.uniforms);
    const ironMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x383d44, roughness: 0.85, metalness: 0.25 }), this.fogCtrl.uniforms);
    const canvasMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xc8bca6, roughness: 0.92, metalness: 0.02 }), this.fogCtrl.uniforms);

    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 1.56), woodMat);
    bed.position.y = 0.44;
    bed.castShadow = true;
    bed.receiveShadow = true;
    this.cartRoot.add(bed);

    for (const sx of [-0.52, 0.52]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 1.56), woodMat);
      rail.position.set(sx, 0.72, 0);
      rail.castShadow = true;
      this.cartRoot.add(rail);
    }

    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.44, 12, 1, false, 0, Math.PI), canvasMat);
    hood.rotation.z = Math.PI / 2;
    hood.rotation.y = Math.PI / 2;
    hood.position.set(0, 0.88, -0.02);
    hood.castShadow = true;
    this.cartRoot.add(hood);

    const rimGeo = new THREE.TorusGeometry(0.28, 0.045, 6, 14);
    const spokeGeo = new THREE.BoxGeometry(0.04, 0.54, 0.04);
    const axleGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.32, 6);
    axleGeo.rotateZ(Math.PI / 2);

    for (const az of [-0.46, 0.46]) {
      const axle = new THREE.Mesh(axleGeo, ironMat);
      axle.position.set(0, 0.32, az);
      this.cartRoot.add(axle);

      for (const wx of [-0.66, 0.66]) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, 0.32, az);

        const rim = new THREE.Mesh(rimGeo, woodMat);
        rim.rotation.y = Math.PI / 2;
        rim.castShadow = true;
        wGroup.add(rim);

        for (let s = 0; s < 3; s++) {
          const sp = new THREE.Mesh(spokeGeo, woodMat);
          sp.rotation.x = (s * Math.PI) / 3;
          wGroup.add(sp);
        }
        this.cartRoot.add(wGroup);
        this.cartWheels.push(wGroup);
      }
    }

    const cPt = this.sampleBreadcrumbAt(9.8);
    this.cartRoot.position.set(cPt.x, this.state.map.getWalkHeight(cPt.x, cPt.z), cPt.z);
    this.scene.add(this.cartRoot);
    this.cartShadow = this.createContactShadow(1.05);
    this.scene.add(this.cartShadow);

    const shaftGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 6);
    this.shaftL = new THREE.Mesh(shaftGeo, woodMat);
    this.shaftR = new THREE.Mesh(shaftGeo, woodMat);
    this.shaftL.castShadow = true;
    this.shaftR.castShadow = true;
    this.scene.add(this.shaftL, this.shaftR);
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

  private syncTransportVisibility(): void {
    if (!this.donkeyUnit || !this.cartRoot) return;
    const showDonkey = this.state.transport === 'mule' || this.state.transport === 'cart';
    const showCart = this.state.transport === 'cart';
    this.donkeyUnit.root.visible = showDonkey;
    this.donkeyUnit.shadow.visible = showDonkey;
    this.cartRoot.visible = showCart;
    this.cartShadow.visible = showCart;
    this.shaftL.visible = showCart;
    this.shaftR.visible = showCart;
  }

  private bindEvents(): void {
    const onResize = () => {
      const w = this.parentEl.clientWidth || window.innerWidth || 1280;
      const h = this.parentEl.clientHeight || window.innerHeight || 720;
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
      this.targetZoomDist = Math.max(22, Math.min(52, this.targetZoomDist + e.deltaY * 0.025));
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
      EventBus.on('state:changed', () => this.syncTransportVisibility())
    );
  }

  /**
   * Fast analytical heightfield raycast (~0.04ms): avoids raycasting 70k terrain triangles on mousemove.
   */
  private raycastTerrainAnalytical(): WorldPoint | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    let prevT = 8;
    let prevDiff = origin.y + direction.y * prevT - this.state.map.getWalkHeight(origin.x + direction.x * prevT, origin.z + direction.z * prevT);

    for (let t = 9.5; t <= 115; t += 1.5) {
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
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 4.5) {
        poiName = p.name;
        break;
      }
    }

    let patrolName: string | undefined;
    for (const p of this.patrols) {
      if (Math.hypot(hit.x - p.unit.root.position.x, hit.z - p.unit.root.position.z) <= (p.def.isBoss ? 3.2 : 1.8)) {
        patrolName = p.def.name;
        break;
      }
    }

    const rates = computeTerrainRates(terrain, this.state.transport, this.state.getPartyClasses());
    const pathResult =
      !rates.allowed || map.isSolidAt(hit.x, hit.z, 0.25)
        ? { reachable: false, blockedReason: rates.reason ?? 'Blocked', waypoints: [], totalDistanceM: 0, estimatedStam: 0, estimatedSust: 0, estimatedWheelDelta: 0 }
        : findWorldPath(map, { x: this.state.partyX, z: this.state.partyZ }, hit, this.state.transport, this.state.getPartyClasses());

    EventBus.emit('world:hover', {
      worldX: hit.x,
      worldZ: hit.z,
      screenX,
      screenY,
      terrain,
      terrainLabel: meta.label,
      poiName,
      patrolName,
      pathResult,
    });
  }

  private pathToPointer(): void {
    const hit = this.raycastTerrainAnalytical();
    if (!hit) return;

    const map = this.state.map;
    for (const p of map.pois) {
      if (Math.hypot(hit.x - p.x, hit.z - p.z) <= 4.5) {
        EventBus.emit('toast:show', { text: `${p.name} — ${p.loreText}`, tone: 'amber' });
        break;
      }
    }

    const res = findWorldPath(map, { x: this.state.partyX, z: this.state.partyZ }, hit, this.state.transport, this.state.getPartyClasses());
    if (res.reachable && res.waypoints.length > 0) {
      this.activeWaypoints = res.waypoints;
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

    // Gentle beacon & torch shimmer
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

    for (let i = 0; i < this.allMixers.length; i++) {
      this.allMixers[i].update(dt);
    }

    this.updateCameraAndLights(dt);
    this.updateRoutePreview();
    this.renderer.render(this.scene, this.camera);
  };

  private canStandAt(x: number, z: number): boolean {
    if (this.state.map.isSolidAt(x, z, 0.65)) return false;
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
      if (dist <= 0.35) {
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
      if (this.state.transport === 'cart' && this.state.wheelIntegrity < 50) {
        speed *= 0.55;
      }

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
        this.heroUnit.shadow.position.set(nx, y + 0.03, nz);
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
      f.unit.shadow.position.set(pt.x, y + 0.03, pt.z);
      if (d > 0.015) {
        f.unit.root.rotation.y = Math.atan2(dx, dz);
      }
      this.setUnitMode(f.unit, d > 0.015 && this.heroMoving ? 'walk' : 'idle');
    }

    const muleDist = this.state.transport === 'cart' ? 7.0 : 7.3;
    const dPt = this.sampleBreadcrumbAt(muleDist);
    const ddx = dPt.x - this.donkeyUnit.root.position.x;
    const ddz = dPt.z - this.donkeyUnit.root.position.z;
    const dd = Math.hypot(ddx, ddz);
    const dy = this.state.map.getWalkHeight(dPt.x, dPt.z);
    this.donkeyUnit.root.position.set(dPt.x, dy, dPt.z);
    this.donkeyUnit.shadow.position.set(dPt.x, dy + 0.03, dPt.z);
    if (dd > 0.015) this.donkeyUnit.root.rotation.y = Math.atan2(ddx, ddz);
    this.setUnitMode(this.donkeyUnit, dd > 0.015 && this.heroMoving ? 'walk' : 'idle');

    if (this.state.transport === 'cart') {
      const cPt = this.sampleBreadcrumbAt(9.6);
      const cdx = dPt.x - cPt.x;
      const cdz = dPt.z - cPt.z;
      const moved = Math.hypot(cPt.x - this.cartRoot.position.x, cPt.z - this.cartRoot.position.z);
      const cy = this.state.map.getWalkHeight(cPt.x, cPt.z);
      this.cartRoot.position.set(cPt.x, cy, cPt.z);
      this.cartShadow.position.set(cPt.x, cy + 0.04, cPt.z);
      if (Math.hypot(cdx, cdz) > 0.05) {
        this.cartRoot.rotation.y = Math.atan2(cdx, cdz);
      }

      if (moved > 0.001) {
        const wheelAngleDelta = moved / 0.3;
        for (let i = 0; i < this.cartWheels.length; i++) {
          this.cartWheels[i].rotation.x += wheelAngleDelta;
        }
      }

      // Dynamic 3D Wooden Harness Shafts between Donkey chest & Cart front hitch
      const hitchLen = Math.max(0.01, Math.hypot(cdx, cdz));
      const nx = -cdz / hitchLen;
      const nz = cdx / hitchLen;

      const placeShaft = (mesh: THREE.Mesh, sideOffset: number) => {
        this._vA.set(cPt.x + (cdx / hitchLen) * 0.72 + nx * sideOffset, cy + 0.44, cPt.z + (cdz / hitchLen) * 0.72 + nz * sideOffset);
        this._vB.set(dPt.x + nx * sideOffset, dy + 0.56, dPt.z + nz * sideOffset);
        this._vC.addVectors(this._vA, this._vB).multiplyScalar(0.5);
        this._vD.subVectors(this._vB, this._vA);
        const len = Math.max(0.1, this._vD.length());
        mesh.position.copy(this._vC);
        mesh.scale.set(1, len, 1);
        mesh.quaternion.setFromUnitVectors(this._up, this._vD.normalize());
      };
      placeShaft(this.shaftL, 0.24);
      placeShaft(this.shaftR, -0.24);
    }
  }

  private updatePatrolsAndWildlife(dt: number): void {
    const hx = this.state.partyX;
    const hz = this.state.partyZ;

    const stepWalker = (unit: AnimatedUnit, homeX: number, homeZ: number, radius: number, speed: number, target: { targetX: number; targetZ: number; waitMs: number }) => {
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
          if (!this.state.map.isSolidAt(nx, nz, 0.65)) {
            target.targetX = nx;
            target.targetZ = nz;
          }
          target.waitMs = 900 + Math.random() * 1400;
        }
      } else {
        const move = Math.min(dist, speed * dt);
        const nx = unit.root.position.x + (dx / dist) * move;
        const nz = unit.root.position.z + (dz / dist) * move;
        if (!this.state.map.isSolidAt(nx, nz, 0.55)) {
          const ny = this.state.map.getWalkHeight(nx, nz);
          unit.root.position.set(nx, ny, nz);
          unit.shadow.position.set(nx, ny + 0.03, nz);
          unit.root.rotation.y = Math.atan2(dx, dz);
          this.setUnitMode(unit, 'walk');
        } else {
          target.targetX = homeX;
          target.targetZ = homeZ;
        }
      }
    };

    for (const p of this.patrols) {
      stepWalker(p.unit, p.def.homeX, p.def.homeZ, p.def.patrolRadius, p.def.speed, p);
      const triggerR = p.def.isBoss ? 3.2 : 2.2;
      if (this.encounterCooldownMs <= 0 && Math.hypot(hx - p.unit.root.position.x, hz - p.unit.root.position.z) <= triggerR) {
        this.encounterCooldownMs = 3000;
        EventBus.emit('toast:show', {
          text: `Battle UI unlocks in Day 2 Vertical Slice — Spotted ${p.def.name}`,
          tone: 'blight',
        });
      }
    }

    for (const w of this.wildlife) {
      stepWalker(w.unit, w.def.homeX, w.def.homeZ, w.def.patrolRadius, w.def.speed, w);
    }
  }

  private positionCameraImmediate(): void {
    const x = this.state.partyX;
    const z = this.state.partyZ;
    const y = this.state.map.getWalkHeight(x, z);
    const pitchRad = (47 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;
    this.camera.position.set(x, y + offY, z + offZ);
    this.camera.lookAt(x, y + 0.8, z - 1.2);
  }

  private updateCameraAndLights(dt: number): void {
    this.zoomDist += (this.targetZoomDist - this.zoomDist) * Math.min(1, dt * 8);
    const x = this.state.partyX;
    const z = this.state.partyZ;
    const y = this.state.map.getWalkHeight(x, z);

    const pitchRad = (47 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.zoomDist;
    const offZ = Math.cos(pitchRad) * this.zoomDist;

    this._vA.set(x, y + offY, z + offZ);
    this.camera.position.lerp(this._vA, Math.min(1, dt * 7.5));
    this._vB.set(x, y + 0.8, z - 1.2);
    this.camera.lookAt(this._vB);

    // Anti-Shadow-Swim: snap shadow frustum target to 0.5m texel increments
    const snapX = Math.round(x * 2) * 0.5;
    const snapZ = Math.round(z * 2) * 0.5;
    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.sunLight.position.set(snapX + 18, 36, snapZ + 14);

    // Party lantern PointLight anchored slightly above Bramwell/party
    const torchOwner = this.followers[1]?.unit.root.position ?? this.heroUnit?.root.position;
    if (torchOwner) {
      this.partyLight.position.set(torchOwner.x, torchOwner.y + 1.8, torchOwner.z);
    }

    // Rebind 5 pooled PointLights to nearest world anchors each frame
    if (this.lightAnchors.length > 0) {
      const sorted = [...this.lightAnchors].sort(
        (a, b) =>
          (a.pos.x - x) * (a.pos.x - x) + (a.pos.z - z) * (a.pos.z - z) -
          ((b.pos.x - x) * (b.pos.x - x) + (b.pos.z - z) * (b.pos.z - z))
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
      EventBus.emit('perf:fps', {
        medianFps: Math.min(60, Math.round(1000 / Math.max(1, medDelta))),
        low1Fps: Math.min(60, Math.round(1000 / Math.max(1, lowDelta))),
      });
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
