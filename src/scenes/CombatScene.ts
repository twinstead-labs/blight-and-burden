import * as THREE from 'three';
import { type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  COMBAT_COLS,
  COMBAT_ROWS,
  COMBAT_TILE_SIZE_M,
  type CombatEngine,
  type CombatLogEvent,
  type CombatResult,
} from '../core/CombatEngine.ts';
import { EventBus } from '../core/EventBus.ts';
import { bindMixamoClips, resolveMixamoClip, type BoundMixamoRig } from '../core/WorldAssetLoader.ts';
import { SPECIALIST_COMBAT_KITS } from '../data/combatData.ts';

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
  };
  groundTextures: {
    z1: THREE.Texture;
    z2: THREE.Texture;
    z3: THREE.Texture;
  };
}

interface ArenaUnitVisual {
  unitId: string;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  idleAction: THREE.AnimationAction | null;
  activeAction: THREE.AnimationAction | null;
  posX: number;
  posZ: number;
  targetX: number;
  targetZ: number;
  deadPlayed: boolean;
  hitFlashTimerMs: number;
  barEl: HTMLElement;
  hpFillEl: HTMLElement;
  statusEl: HTMLElement;
}

interface FloatingPopup {
  el: HTMLElement;
  worldX: number;
  worldY: number;
  worldZ: number;
  ageMs: number;
  lifeMs: number;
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

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private readonly arenaCenterX = (COMBAT_COLS * COMBAT_TILE_SIZE_M) * 0.5;
  private readonly arenaCenterZ = (COMBAT_ROWS * COMBAT_TILE_SIZE_M) * 0.5;
  private cameraYaw = 0;
  private targetCameraYaw = 0;
  private cameraDist = 28;
  private targetCameraDist = 28;
  private isRightDragging = false;
  private rmbPrevX = 0;
  private keysDown = new Set<string>();

  private hitStopMs = 0;
  private shakeAmp = 0;
  private hoveredTile: { col: number; row: number } | null = null;
  public selectedSkillIndex: 0 | 1 | 2 | null = null;

  // Anti-softlock Enemy Turn runner
  private enemyStepState: 'idle' | 'executing' | 'cooldown' = 'idle';
  private enemyStepElapsedMs = 0;
  private processedLogCount = 0;

  // Dynamic Visuals & Disposable Pools
  private unitVisuals = new Map<string, ArenaUnitVisual>();
  private popups: FloatingPopup[] = [];
  private overlayLayerEl: HTMLElement;
  private bfsOutlineLine!: THREE.LineSegments;
  private pathLine!: THREE.Line;
  private aoeInst!: THREE.InstancedMesh;
  private tellInst!: THREE.InstancedMesh;
  private unitTileBordersGroup = new THREE.Group();
  private trapMarkersGroup = new THREE.Group();
  private shadowInst!: THREE.InstancedMesh;

  private localGeometries: THREE.BufferGeometry[] = [];
  private localMaterials: THREE.Material[] = [];
  private localTextures: THREE.Texture[] = [];
  private unsubs: Array<() => void> = [];
  private destroyed = false;
  private resultDispatched = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    parentEl: HTMLElement,
    engine: CombatEngine,
    assets: CombatAssetPool,
    gfxQuality: 'high' | 'low',
    onComplete: (result: CombatResult, recoveryAction?: 'respawn' | 'load') => void
  ) {
    this.renderer = renderer;
    this.parentEl = parentEl;
    this.engine = engine;
    this.assets = assets;
    this.onComplete = onComplete;

    const w = parentEl.clientWidth || window.innerWidth || 1280;
    const h = parentEl.clientHeight || window.innerHeight || 720;
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 160);

    const bgHex = engine.zone === 1 ? 0x101820 : engine.zone === 2 ? 0x12191c : 0x181316;
    this.scene.background = new THREE.Color('#0e1218');
    this.scene.fog = new THREE.FogExp2(bgHex, 0.011);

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

    EventBus.emit('combat:start', {
      engine: this.engine,
      controller: {
        selectSkill: (idx) => this.selectSkill(idx),
        selectAlly: (unitId) => {
          if (this.enemyStepState === 'idle' && this.engine.selectAlly(unitId)) {
            this.selectedSkillIndex = null;
            this.rebuildTacticalIndicators();
            EventBus.emit('combat:ui-sync', undefined);
          }
        },
        triggerEndTurn: () => this.triggerEndTurn(),
        triggerDropBait: () => this.triggerDropBait(),
        triggerUseSupply: (itemId, targetId) => this.triggerUseSupply(itemId, targetId),
        finalizeResult: (action) => this.finalizeResult(action),
      },
    });
    EventBus.emit('combat:ui-sync', undefined);
  }

  private setupLighting(gfx: 'high' | 'low'): void {
    const hemi = new THREE.HemisphereLight(0xbcd0e8, 0x3b352c, 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe8c8, 1.55);
    sun.position.set(this.arenaCenterX + 14, 24, this.arenaCenterZ + 12);
    sun.target.position.set(this.arenaCenterX, 0, this.arenaCenterZ);
    sun.castShadow = gfx === 'high';
    if (sun.castShadow) {
      sun.shadow.mapSize.set(512, 512);
      sun.shadow.camera.left = -18;
      sun.shadow.camera.right = 18;
      sun.shadow.camera.top = 18;
      sun.shadow.camera.bottom = -18;
      sun.shadow.bias = -0.001;
    }
    this.scene.add(sun);
    this.scene.add(sun.target);

    if (this.engine.isBossFight) {
      const bossGlow = new THREE.PointLight(this.engine.gatekeeperId === 'z2' ? 0x9b4dca : 0xff9138, 3.2, 26);
      bossGlow.position.set(this.arenaCenterX, 4.5, 3);
      this.scene.add(bossGlow);
    }
  }

  private buildArenaGroundAndObstacles(): void {
    const groundTex =
      this.engine.zone === 1
        ? this.assets.groundTextures.z1
        : this.engine.zone === 2
          ? this.assets.groundTextures.z2
          : this.assets.groundTextures.z3;

    const wM = COMBAT_COLS * COMBAT_TILE_SIZE_M;
    const dM = COMBAT_ROWS * COMBAT_TILE_SIZE_M;
    const floorGeo = new THREE.PlaneGeometry(wM + 4, dM + 4);
    floorGeo.rotateX(-Math.PI / 2);
    const uvAttr = floorGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 4.5, uvAttr.getY(i) * 3.5);
    }
    const floorMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      color: this.engine.zone === 1 ? 0x94a382 : this.engine.zone === 2 ? 0x7c8678 : 0x807270,
      roughness: 0.94,
      metalness: 0.03,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(this.arenaCenterX, 0, this.arenaCenterZ);
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);
    this.localGeometries.push(floorGeo);
    this.localMaterials.push(floorMat);

    // Subtle 12x9 grid lines
    const linePts: number[] = [];
    for (let c = 0; c <= COMBAT_COLS; c++) {
      const x = c * COMBAT_TILE_SIZE_M;
      linePts.push(x, 0.02, 0, x, 0.02, dM);
    }
    for (let r = 0; r <= COMBAT_ROWS; r++) {
      const z = r * COMBAT_TILE_SIZE_M;
      linePts.push(0, 0.02, z, wM, 0.02, z);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
    const gridMat = new THREE.LineBasicMaterial({ color: 0x5c646d, transparent: true, opacity: 0.34 });
    const gridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.scene.add(gridLines);
    this.localGeometries.push(gridGeo);
    this.localMaterials.push(gridMat);

    // Nature Obstacles (Rocks, Trees, Ruins)
    for (let r = 0; r < COMBAT_ROWS; r++) {
      for (let c = 0; c < COMBAT_COLS; c++) {
        const obs = this.engine.obstacles[r][c];
        if (obs === 'none') continue;
        const src =
          obs === 'tree'
            ? this.assets.obstacleScenes.tree
            : obs === 'ruin'
              ? this.assets.obstacleScenes.ruin
              : this.assets.obstacleScenes.rock;
        const prop = src.clone();
        const sc = obs === 'tree' ? 0.62 : obs === 'ruin' ? 0.55 : 0.78;
        prop.position.set(tileToWorldX(c), 0, tileToWorldZ(r));
        prop.rotation.y = ((c * 7 + r * 13) % 6) * 0.9;
        prop.scale.setScalar(sc);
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
                m.material = cloned;
                this.localMaterials.push(cloned);
              }
            }
          }
        });
        this.scene.add(prop);
      }
    }
  }

  private buildTacticalTileOverlays(): void {
    const bfsGeo = new THREE.BufferGeometry();
    const bfsMat = new THREE.LineBasicMaterial({ color: 0xf4f7fa, transparent: true, opacity: 0.92 });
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
  }

  private spawnAllUnits(): void {
    for (const u of this.engine.units) {
      let root: THREE.Object3D;
      let mixer: THREE.AnimationMixer | null = null;
      const actions = new Map<string, THREE.AnimationAction>();
      let idleAction: THREE.AnimationAction | null = null;

      if (u.isTransport && u.rigId === 'cart') {
        root = this.assets.cartPropScene.clone();
        root.scale.setScalar(0.85);
      } else if (u.isTransport && u.rigId === 'donkey') {
        root = SkeletonUtils.clone(this.assets.donkeyGltf.scene);
        root.scale.setScalar(0.42);
        mixer = new THREE.AnimationMixer(root);
        const clip = this.assets.donkeyGltf.animations.find((c) => /idle/i.test(c.name)) ?? this.assets.donkeyGltf.animations[0];
        if (clip) {
          idleAction = mixer.clipAction(clip);
          idleAction.play();
        }
      } else if (u.rigId === 'wolf') {
        root = SkeletonUtils.clone(this.assets.wolfGltf.scene);
        root.scale.setScalar(0.45);
        mixer = new THREE.AnimationMixer(root);
        const idleClip = this.assets.wolfGltf.animations.find((c) => /idle/i.test(c.name)) ?? this.assets.wolfGltf.animations[0];
        const walkClip = this.assets.wolfGltf.animations.find((c) => /run|walk|gallop/i.test(c.name));
        const atkClip = this.assets.wolfGltf.animations.find((c) => /attack|bite/i.test(c.name));
        if (idleClip) {
          idleAction = mixer.clipAction(idleClip);
          actions.set('idle', idleAction);
          idleAction.play();
        }
        if (walkClip) actions.set('walk', mixer.clipAction(walkClip));
        if (atkClip) actions.set('attack', mixer.clipAction(atkClip));
      } else {
        const tmpl = this.assets.characterScenes[u.rigId] ?? this.assets.characterScenes['mob_romero'];
        root = SkeletonUtils.clone(tmpl);
        root.scale.setScalar(u.isBoss ? 1.25 : 1.0);
        const bound: BoundMixamoRig = bindMixamoClips(root, this.assets.mixamoClips);
        mixer = bound.mixer;
        for (const [k, a] of bound.actions) actions.set(k, a);
        const idlePref = u.team === 'ally' ? 'idle_warior' : 'idle_1';
        const idleClip = resolveMixamoClip(this.assets.mixamoClips, idlePref) ?? resolveMixamoClip(this.assets.mixamoClips, 'idle');
        if (idleClip) {
          idleAction = bound.actions.get(idleClip.name) ?? null;
          idleAction?.play();
        }
      }

      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = false;
          m.receiveShadow = false;
        }
      });

      const wx = tileToWorldX(u.col);
      const wz = tileToWorldZ(u.row);
      root.position.set(wx, 0, wz);
      root.rotation.y = u.facingYaw;
      this.scene.add(root);

      const barEl = document.createElement('div');
      barEl.className = `combat-unit-bar ${u.team}${u.isBoss ? ' boss' : ''}${u.isTransport ? ' transport' : ''}`;
      barEl.innerHTML = `
        <div class="cub-name">${u.name}</div>
        <div class="cub-track"><div class="cub-fill" style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></div></div>
        <div class="cub-statuses"></div>
      `;
      this.overlayLayerEl.appendChild(barEl);

      this.unitVisuals.set(u.id, {
        unitId: u.id,
        root,
        mixer,
        actions,
        idleAction,
        activeAction: idleAction,
        posX: wx,
        posZ: wz,
        targetX: wx,
        targetZ: wz,
        deadPlayed: false,
        hitFlashTimerMs: 0,
        barEl,
        hpFillEl: barEl.querySelector('.cub-fill')!,
        statusEl: barEl.querySelector('.cub-statuses')!,
      });
    }
  }

  private playOneShot(vis: ArenaUnitVisual, clipNames: string[], durationHint = 0.45): void {
    if (!vis.mixer) return;
    let next: THREE.AnimationAction | undefined;
    for (const n of clipNames) {
      next = vis.actions.get(n);
      if (next) break;
    }
    if (!next) return;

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
    }, Math.round(durationHint * 1000));
  }

  public selectSkill(idx: 0 | 1 | 2 | null): void {
    if (this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
    this.selectedSkillIndex = this.selectedSkillIndex === idx ? null : idx;
    this.rebuildTacticalIndicators();
    EventBus.emit('combat:ui-sync', undefined);
  }

  public triggerEndTurn(): void {
    if (this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
    const slot = this.engine.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return;
    this.selectedSkillIndex = null;
    this.engine.endAllyTurn();
    this.syncAfterEngineMutation();
  }

  public triggerDropBait(): void {
    if (this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
    const res = this.engine.dropQuartermasterBait();
    if (!res.ok) {
      EventBus.emit('toast:show', { text: res.reason ?? 'Cannot drop bait', tone: 'info' });
      return;
    }
    this.selectedSkillIndex = null;
    this.syncAfterEngineMutation();
  }

  public triggerUseSupply(itemId: 'field_bandage' | 'blight_antidote' | 'waterskin', targetAllyId?: string): void {
    if (this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
    const res = this.engine.useQuartermasterSupply(itemId, targetAllyId);
    if (!res.ok) {
      EventBus.emit('toast:show', { text: res.reason ?? 'Cannot use supply', tone: 'info' });
      return;
    }
    this.syncAfterEngineMutation();
  }

  public finalizeResult(recoveryAction?: 'respawn' | 'load'): void {
    if (this.resultDispatched || !this.engine.lastResult) return;
    this.resultDispatched = true;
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

    const onPointerDown = (e: PointerEvent) => {
      if (this.destroyed) return;
      if (e.button === 2) {
        this.isRightDragging = true;
        this.rmbPrevX = e.clientX;
        return;
      }
      if (e.button !== 0 || this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
      const slot = this.engine.getCurrentTurnSlot();
      if (!slot || slot.team !== 'ally') return;

      const tile = raycastTile(e.clientX, e.clientY);
      if (!tile) return;

      const activeId = this.engine.activeAllyId;
      const clickedUnit = this.engine.getUnitAt(tile.col, tile.row);

      if (this.selectedSkillIndex !== null && activeId) {
        const res = this.engine.executeSkill(activeId, this.selectedSkillIndex, tile.col, tile.row);
        if (res.ok) {
          const casterVis = this.unitVisuals.get(activeId);
          const u = this.engine.getUnit(activeId);
          if (casterVis && u) {
            const clipPref =
              u.specialistId === 'hunter'
                ? ['attack_bow', 'cast_skill']
                : u.specialistId === 'herbalist' || u.specialistId === 'tinker'
                  ? ['cast_skill_spell', 'cast_skill', 'attack_melee']
                  : ['attack_melee_combo', 'attack_melee'];
            this.playOneShot(casterVis, clipPref, 0.5);
          }
          this.selectedSkillIndex = null;
          this.syncAfterEngineMutation();
          return;
        }
        EventBus.emit('toast:show', { text: res.reason ?? 'Invalid target', tone: 'info' });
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
          this.syncAfterEngineMutation();
        }
      }
    };

    const onPointerUp = () => {
      this.isRightDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.targetCameraDist = Math.max(18, Math.min(44, this.targetCameraDist + e.deltaY * 0.025));
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      if (this.destroyed) return;
      const k = e.key.toLowerCase();
      this.keysDown.add(k);
      if (this.enemyStepState !== 'idle' || this.engine.outcome !== 'active') return;
      if (k === '1') this.selectSkill(0);
      else if (k === '2') this.selectSkill(1);
      else if (k === '3') this.selectSkill(2);
      else if (e.code === 'Space') {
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
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.unsubs.push(
      () => dom.removeEventListener('pointermove', onPointerMove),
      () => dom.removeEventListener('pointerdown', onPointerDown),
      () => dom.removeEventListener('wheel', onWheel),
      () => dom.removeEventListener('contextmenu', onContextMenu),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp)
    );
  }

  private syncAfterEngineMutation(): void {
    for (const u of this.engine.units) {
      const vis = this.unitVisuals.get(u.id);
      if (!vis) continue;
      vis.targetX = tileToWorldX(u.col);
      vis.targetZ = tileToWorldZ(u.row);
      vis.root.rotation.y = u.facingYaw;
      vis.hpFillEl.style.width = `${Math.max(0, Math.round((u.hp / u.maxHp) * 100))}%`;

      if (u.hp <= 0 && !vis.deadPlayed) {
        vis.deadPlayed = true;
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
          }
        }
      }

      const badges = u.statuses.map((s) => `${s.kind}(${s.rounds})`).join(' ');
      if (vis.statusEl.textContent !== badges) vis.statusEl.textContent = badges;
    }

    while (this.processedLogCount < this.engine.logs.length) {
      const log = this.engine.logs[this.processedLogCount++];
      this.handleCombatLogFeedback(log);
    }

    this.rebuildTacticalIndicators();
    this.rebuildHoverOverlay();
    EventBus.emit('combat:ui-sync', undefined);
  }

  private handleCombatLogFeedback(log: CombatLogEvent): void {
    if ((log.type === 'damage' || log.type === 'aoo' || log.type === 'heal') && log.targetId && log.amount) {
      const target = this.engine.getUnit(log.targetId);
      const vis = this.unitVisuals.get(log.targetId);
      if (target && vis) {
        if (log.type !== 'heal') {
          if (target.hp > 0) this.playOneShot(vis, ['hit_react_small_form_front', 'hit_react_large_form_front'], 0.35);
          EventBus.emit('combat:sfx', log.crit ? 'crit' : 'hit');
          if (log.crit || target.isBoss) {
            this.hitStopMs = 60;
            this.shakeAmp = log.crit ? 0.35 : 0.22;
          }
        } else {
          EventBus.emit('combat:sfx', 'heal');
        }
        const label =
          log.type === 'heal'
            ? `+${log.amount}`
            : `-${log.amount}${log.crit ? ' CRIT!' : log.flank ? ' FLANK!' : ''}`;
        this.spawnFloatingPopup(
          vis.posX,
          2.0,
          vis.posZ,
          label,
          log.type === 'heal' ? 'heal' : log.crit ? 'crit' : log.flank ? 'flank' : 'dmg'
        );
      }
    } else if (log.type === 'bait') {
      EventBus.emit('combat:sfx', 'bait');
    } else if (log.type === 'tell_set' && log.unitId) {
      const vis = this.unitVisuals.get(log.unitId);
      if (vis) this.playOneShot(vis, ['mob_roaring'], 0.5);
      EventBus.emit('combat:sfx', 'roar');
    } else if (log.type === 'tell_cancel' && log.targetId) {
      const vis = this.unitVisuals.get(log.targetId);
      if (vis) this.spawnFloatingPopup(vis.posX, 2.3, vis.posZ, 'TELL CANCELLED!', 'flank');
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

    if (active && !active.movedThisTurn && this.selectedSkillIndex === null && this.engine.outcome === 'active') {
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
      if (u.hp <= 0) continue;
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
    pushLineSeg(allyPts, 0xe8edf2);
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

  private rebuildHoverOverlay(): void {
    const slot = this.engine.getCurrentTurnSlot();
    const active = slot?.team === 'ally' && this.engine.activeAllyId ? this.engine.getUnit(this.engine.activeAllyId) : null;
    const h = this.hoveredTile;

    const pathPts: number[] = [];
    let aoeCount = 0;

    if (active && h && this.engine.outcome === 'active') {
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
      } else if (!active.movedThisTurn) {
        const mp = this.engine.getMovePath(active.id, h.col, h.row);
        if (mp && mp.path.length > 0) {
          pathPts.push(tileToWorldX(active.col), 0, tileToWorldZ(active.row));
          for (const step of mp.path) {
            pathPts.push(tileToWorldX(step.col), 0, tileToWorldZ(step.row));
          }
          (this.pathLine.material as THREE.LineBasicMaterial).color.setHex(mp.triggersAoO ? 0xeb4b4b : 0xf0a848);
        }
      }
    }

    this.pathLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pathPts, 3));
    this.pathLine.geometry.computeBoundingSphere();
    this.aoeInst.count = aoeCount;
    this.aoeInst.instanceMatrix.needsUpdate = true;
  }

  public animateFrame(rawDeltaMs: number): void {
    if (this.destroyed) return;
    const dt = Math.min(rawDeltaMs, 50) / 1000;

    if (this.hitStopMs > 0) {
      this.hitStopMs = Math.max(0, this.hitStopMs - rawDeltaMs);
    } else {
      // Advance unit interpolations and mixers
      let sIdx = 0;
      const dummy = new THREE.Object3D();
      for (const u of this.engine.units) {
        const vis = this.unitVisuals.get(u.id);
        if (!vis) continue;
        const dx = vis.targetX - vis.posX;
        const dz = vis.targetZ - vis.posZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.04) {
          const step = Math.min(dist, dt * 8.5);
          vis.posX += (dx / dist) * step;
          vis.posZ += (dz / dist) * step;
          vis.root.position.set(vis.posX, 0, vis.posZ);
          vis.root.rotation.y = Math.atan2(dx, dz);
        } else {
          vis.posX = vis.targetX;
          vis.posZ = vis.targetZ;
          vis.root.position.set(vis.posX, 0, vis.posZ);
        }

        vis.mixer?.update(dt);

        if (u.hp > 0 && sIdx < 20) {
          dummy.position.set(vis.posX, 0.02, vis.posZ);
          dummy.scale.setScalar(u.isBoss ? 1.55 : u.isTransport ? 1.45 : 1.0);
          dummy.updateMatrix();
          this.shadowInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
      this.shadowInst.count = sIdx;
      this.shadowInst.instanceMatrix.needsUpdate = true;

      // Anti-Softlock Sequential Enemy Turn Runner (550ms max fallback per step)
      const slot = this.engine.getCurrentTurnSlot();
      if (this.engine.outcome === 'active' && slot && slot.team === 'enemy') {
        if (this.enemyStepState === 'idle') {
          this.enemyStepState = 'executing';
          this.enemyStepElapsedMs = 0;
          const enemy = slot.enemyId ? this.engine.getUnit(slot.enemyId) : undefined;
          const ev = enemy ? this.unitVisuals.get(enemy.id) : undefined;
          this.engine.executeEnemyTurn(slot.enemyId);
          if (ev && enemy && enemy.hp > 0) {
            this.playOneShot(ev, ['mob_swiping_attack', 'mob_punch', 'attack', 'mob_roaring'], 0.45);
          }
          this.syncAfterEngineMutation();
          this.enemyStepState = 'cooldown';
        } else {
          this.enemyStepElapsedMs += rawDeltaMs;
          if (this.enemyStepElapsedMs >= 520) {
            this.enemyStepState = 'idle';
            this.enemyStepElapsedMs = 0;
            this.rebuildTacticalIndicators();
            EventBus.emit('combat:ui-sync', undefined);
          }
        }
      } else {
        this.enemyStepState = 'idle';
        this.enemyStepElapsedMs = 0;
      }
    }

    this.updateCamera(dt);
    this.projectUnitOverlay(rawDeltaMs);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number): void {
    if (this.keysDown.has('q')) this.targetCameraYaw += 1.5 * dt;
    if (this.keysDown.has('e')) this.targetCameraYaw -= 1.5 * dt;
    this.cameraYaw += (this.targetCameraYaw - this.cameraYaw) * Math.min(1, Math.max(0.25, dt * 10));
    this.cameraDist += (this.targetCameraDist - this.cameraDist) * Math.min(1, dt * 10);

    const pitchRad = (46 * Math.PI) / 180;
    const offY = Math.sin(pitchRad) * this.cameraDist;
    const horiz = Math.cos(pitchRad) * this.cameraDist;
    const shakeX = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp : 0;
    const shakeZ = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp : 0;
    this.shakeAmp *= Math.max(0, 1 - dt * 12);

    this.camera.position.set(
      this.arenaCenterX + Math.sin(this.cameraYaw) * horiz + shakeX,
      offY,
      this.arenaCenterZ + Math.cos(this.cameraYaw) * horiz + shakeZ
    );
    this.camera.lookAt(this.arenaCenterX, 0.8, this.arenaCenterZ);
  }

  private projectUnitOverlay(rawDeltaMs: number): void {
    const w = this.parentEl.clientWidth || window.innerWidth || 1280;
    const h = this.parentEl.clientHeight || window.innerHeight || 720;
    const v = new THREE.Vector3();

    for (const u of this.engine.units) {
      const vis = this.unitVisuals.get(u.id);
      if (!vis) continue;
      if (u.hp <= 0) {
        vis.barEl.style.display = 'none';
        continue;
      }
      v.set(vis.posX, u.isBoss ? 2.85 : 2.1, vis.posZ).project(this.camera);
      if (v.z > 1) {
        vis.barEl.style.display = 'none';
        continue;
      }
      vis.barEl.style.display = 'flex';
      vis.barEl.style.left = `${Math.round((v.x * 0.5 + 0.5) * w)}px`;
      vis.barEl.style.top = `${Math.round((-v.y * 0.5 + 0.5) * h)}px`;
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
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];

    for (const vis of this.unitVisuals.values()) {
      vis.mixer?.stopAllAction();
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
    this.localGeometries = [];
    this.localMaterials = [];
    this.localTextures = [];
  }
}
