import * as THREE from 'three';
import {
  ASHENFORD_BOUNDS,
  ASHENFORD_FACILITIES,
  ASHENFORD_HOUSES,
  ASHENFORD_PLATEAU_Y,
  BLACKSMITH_FORGE_POS,
  GATE_POS,
  WELL_POS,
  type AshenfordHouseDef,
} from '../core/ashenfordLayout.ts';
import type { WorldMap } from '../core/WorldMap.ts';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { createInstancedAsset, mergeStaticByMaterial, prepareMatteMaterials, type WindUniforms } from './InstancedHelper.ts';

export type VillageFacilityId = 'blacksmith' | 'apothecary' | 'stables' | 'wall';
export type UpgradeStage = 'ruin' | 'lv1' | 'lv2';

export interface VillageSlotHandle {
  id: VillageFacilityId;
  stage: UpgradeStage;
  setStage: (next: UpgradeStage) => void;
}

export interface LivestockAnimUnit {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
}

export interface FacilityAnchor {
  id: VillageFacilityId;
  badgeText: string;
  pos: THREE.Vector3;
}

export type VillageLightAnchorDef =
  | THREE.Vector3
  | {
      pos: THREE.Vector3;
      color?: number;
      intensity?: number;
      distance?: number;
      nightOnly?: boolean;
    };

export interface VillageBuildResult {
  group: THREE.Group;
  slots: Record<VillageFacilityId, VillageSlotHandle>;
  lightAnchors: VillageLightAnchorDef[];
  firePositions: THREE.Vector3[];
  flameMeshes: THREE.Mesh[];
  livestockUnits: LivestockAnimUnit[];
  facilityAnchors: FacilityAnchor[];
  updateWindowLighting: (nightFactor: number) => void;
  updateSmoke?: (dt: number) => void;
  setGfxQuality?: (gfx: 'high' | 'low') => void;
}

export interface VillageAssetBank {
  wallBrick: THREE.Object3D;
  wallPlaster: THREE.Object3D;
  wallPlasterDoor: THREE.Object3D;
  wallPlasterWindow: THREE.Object3D;
  wallArch: THREE.Object3D;
  roof4x6: THREE.Object3D;
  overhangPlaster: THREE.Object3D;
  propBrick2: THREE.Object3D;
  floorBrick: THREE.Object3D;
  roofLog: THREE.Object3D;
  crate: THREE.Object3D;
  wagon: THREE.Object3D;
  fence: THREE.Object3D;
  shadeTree: THREE.Object3D;
  ruinWell: THREE.Object3D;
  ruinForge: THREE.Object3D;
  villageCart: THREE.Object3D;
  villageStall: THREE.Object3D;
  villageBarrel: THREE.Object3D;
  propAnvil: THREE.Object3D;
  propGrindstone: THREE.Object3D;
  propCauldron: THREE.Object3D;
  propPotions: THREE.Object3D;
  propHayBale: THREE.Object3D;
  propWaterTrough: THREE.Object3D;
  propWeaponRack: THREE.Object3D;
  propTrainingDummy: THREE.Object3D;
  propArcheryTarget: THREE.Object3D;
  foliageBush: THREE.Object3D;
  foliageWildflowers: THREE.Object3D;
  remasterTower: THREE.Object3D;
  remasterWall: THREE.Object3D;
  plasterAlbedo?: THREE.Texture;
  plasterNor?: THREE.Texture;
  roofAlbedo?: THREE.Texture;
  roofNor?: THREE.Texture;
  stoneAlbedo?: THREE.Texture;
  stoneNor?: THREE.Texture;
  cobbleAlbedo?: THREE.Texture;
  cobbleNor?: THREE.Texture;
  woodAlbedo?: THREE.Texture;
  woodNor?: THREE.Texture;
  woodRough?: THREE.Texture;
  castleWallDiff?: THREE.Texture;
  castleWallNor?: THREE.Texture;
  castleWallRough?: THREE.Texture;
  roofSlatesDiff?: THREE.Texture;
  roofSlatesNor?: THREE.Texture;
  roofSlatesRough?: THREE.Texture;
  mossyCobbleDiff?: THREE.Texture;
  mossyCobbleNor?: THREE.Texture;
  mossyCobbleRough?: THREE.Texture;
  houseVars?: THREE.Object3D[];
  house56Vars?: THREE.Object3D[];
  qvTowerRoof?: THREE.Object3D;
  qvVines?: THREE.Object3D[];
  ruinSmithy56?: THREE.Object3D;
  ruinApothecary56?: THREE.Object3D;
  mdStakesRow?: THREE.Object3D;
  fpStall?: THREE.Object3D;
  fpStallCart?: THREE.Object3D;
  fpCrateApple?: THREE.Object3D;
  fpCrateCarrot?: THREE.Object3D;
  fpBarrelApples?: THREE.Object3D;
  fpBarrel?: THREE.Object3D;
  fpBarrelHolder?: THREE.Object3D;
  fpCrateWood?: THREE.Object3D;
  fpBag?: THREE.Object3D;
  fpAnvilLog?: THREE.Object3D;
  fpWhetstone?: THREE.Object3D;
  fpWorkbench?: THREE.Object3D;
  fpCauldron?: THREE.Object3D;
  fpLanternWall?: THREE.Object3D;
  fpWeaponStand?: THREE.Object3D;
  fpBannerWall?: THREE.Object3D;
  fpBench?: THREE.Object3D;
  fpBucketWood?: THREE.Object3D;
  fpDummy?: THREE.Object3D;
  fenceSplitRail?: THREE.Object3D;
  cartWood?: THREE.Object3D;
  barrelCluster?: THREE.Object3D;
  crateCluster?: THREE.Object3D;
  sackProp?: THREE.Object3D;
  bannerGate?: THREE.Object3D;
  weaponRack55?: THREE.Object3D;
  door1Tex?: THREE.Texture;
  door2Tex?: THREE.Texture;
  windowDayTex?: THREE.Texture;
  windowNightTex?: THREE.Texture;
  donkeyGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
  horseGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
}

function scaleBoxUVs(geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, tileScale = 0.28): void {
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  if (!norm || !uv) return;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (nx > 0.5) {
      uv.setXY(i, u * sz * tileScale, v * sy * tileScale);
    } else if (ny > 0.5) {
      uv.setXY(i, u * sx * tileScale, v * sz * tileScale);
    } else {
      uv.setXY(i, u * sx * tileScale, v * sy * tileScale);
    }
  }
  uv.needsUpdate = true;
}

function scaleCylinderUVs(geo: THREE.BufferGeometry, r: number, h: number, tileScale = 0.34): void {
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  if (!norm || !uv) return;
  const circ = Math.PI * 2 * r;
  for (let i = 0; i < uv.count; i++) {
    const ny = Math.abs(norm.getY(i));
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (ny > 0.5) {
      uv.setXY(i, (u - 0.5) * r * 2 * tileScale, (v - 0.5) * r * 2 * tileScale);
    } else {
      uv.setXY(i, u * circ * tileScale, v * h * tileScale);
    }
  }
  uv.needsUpdate = true;
}

function createGablePrismGeometry(): THREE.BufferGeometry {
  // Unit triangular prism: x in [-0.5, 0.5], y in [0, 1], z in [-0.5, 0.5]
  const positions = new Float32Array([
    // Front (+Z)
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5,
    // Back (-Z)
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
    // Left slope
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5,
    -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
    // Right slope
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5,
  ]);
  const uvs = new Float32Array([
    0, 0, 1.4, 0, 0.7, 0.65,
    0, 0, 1.4, 0, 0.7, 0.65,
    0, 0, 1.4, 0, 1.4, 0.65,
    0, 0, 1.4, 0.65, 0, 0.65,
    0, 0, 1.4, 0, 1.4, 0.65,
    0, 0, 1.4, 0.65, 0, 0.65,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ashenford 100x68m Garrison-Town [350..450, 980..1048]:
 * - Winding 4.5-6m normal-mapped cobblestone lanes radiating from central garrison well (400, 1014)
 * - 15 irregularly clustered full-roofed houses with bright-neutral roof tints (#ffffff, #dfd4c6, #cdd6c9, #e5cec0, #d8c5b8)
 * - 4 distinct thematic facilities (Blacksmith anvil/forge, Apothecary vials/herbs, Stables hay/trough/pen, North Gate weapon rack)
 * - 7 shade trees, yard fences, wagons, crates, and merged well + hearth + canopy posts for low draw calls
 */
export function buildAshenfordFortress(
  _map: WorldMap,
  assets: VillageAssetBank,
  fogUniforms: FogUniforms,
  cloneSkinned: (src: THREE.Object3D) => THREE.Object3D,
  windUniforms?: WindUniforms
): VillageBuildResult {
  const group = new THREE.Group();
  const lightAnchors: VillageLightAnchorDef[] = [];
  const firePositions: THREE.Vector3[] = [];
  const flameMeshes: THREE.Mesh[] = [];
  const livestockUnits: LivestockAnimUnit[] = [];
  const plateauY = ASHENFORD_PLATEAU_Y;
  const dummy = new THREE.Object3D();

  // Apply remastered Poly Haven plaster & roof tile PBR maps on house sub-materials while preserving dark oak MI_WoodTrim
  const applyHousePbrClone = (src: THREE.Object3D, mode: 'plaster' | 'roof'): THREE.Object3D => {
    const cloned = src.clone();
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = mats.map((orig) => {
        const mName = (orig.name || '').toLowerCase();
        if (orig instanceof THREE.MeshStandardMaterial) {
          if (mode === 'plaster' && mName.includes('plaster') && assets.plasterAlbedo) {
            const m = orig.clone();
            m.map = assets.plasterAlbedo;
            if (assets.plasterNor) {
              m.normalMap = assets.plasterNor;
              m.normalScale = new THREE.Vector2(0.55, 0.55);
            }
            m.roughness = 0.91;
            m.metalness = 0.04;
            m.envMapIntensity = 0.32;
            m.color.setHex(0xe8dfd0);
            m.needsUpdate = true;
            return m;
          }
          if (mode === 'roof' && (mName.includes('tile') || mName.includes('roof')) && assets.roofAlbedo) {
            const m = orig.clone();
            m.map = assets.roofAlbedo;
            if (assets.roofNor) {
              m.normalMap = assets.roofNor;
              m.normalScale = new THREE.Vector2(0.65, 0.65);
            }
            m.roughness = 0.87;
            m.metalness = 0.06;
            m.envMapIntensity = 0.32;
            m.side = THREE.DoubleSide;
            m.color.setHex(0xffffff);
            m.needsUpdate = true;
            return m;
          }
        }
        return orig;
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0];
    });
    return cloned;
  };
  const remasteredRoof4x6 = applyHousePbrClone(assets.roof4x6, 'roof');

  // 1 & 2. Seamless Modular Weathered Castle-Stone Fortress Perimeter, 4 Corner Towers & Authored Deep Gatehouse
  const fortStoneMat = new THREE.MeshStandardMaterial({
    map: assets.castleWallDiff ?? assets.stoneAlbedo ?? null,
    normalMap: assets.castleWallNor ?? assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: assets.castleWallRough ?? null,
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const fortTrimStoneMat = fortStoneMat;
  const fortCobbleMat = fortStoneMat;
  const mossyFootingMat = new THREE.MeshStandardMaterial({
    map: assets.mossyCobbleDiff ?? assets.cobbleAlbedo ?? null,
    normalMap: assets.mossyCobbleNor ?? assets.cobbleNor ?? null,
    normalScale: new THREE.Vector2(0.70, 0.70),
    roughnessMap: assets.mossyCobbleRough ?? null,
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });
  const housePlasterMat = new THREE.MeshStandardMaterial({
    map: assets.plasterAlbedo ?? null,
    normalMap: assets.plasterNor ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xcabfa8,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const houseStoneMat = new THREE.MeshStandardMaterial({
    map: assets.castleWallDiff ?? assets.stoneAlbedo ?? null,
    normalMap: assets.castleWallNor ?? assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.castleWallRough ?? null,
    color: 0xd0c9be,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const houseGlassMat = new THREE.MeshStandardMaterial({
    color: 0x3b4854,
    roughness: 0.26,
    metalness: 0.22,
    envMapIntensity: 0.58,
  });
  let cachedVineLeafMat: THREE.Material | null = null;
  const resolveVineLeafMat = (sampleObj: THREE.Object3D): THREE.Material => {
    if (cachedVineLeafMat) return cachedVineLeafMat;
    sampleObj.traverse((child) => {
      if (cachedVineLeafMat) return;
      const m = child as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const orig = Array.isArray(m.material) ? m.material[0] : m.material;
      const cloned = orig.clone();
      if (cloned instanceof THREE.MeshStandardMaterial) {
        cloned.color.setHex(0x6f924b);
        cloned.alphaTest = 0.45;
        cloned.transparent = false;
        cloned.roughness = 0.88;
        cloned.metalness = 0.0;
        cloned.envMapIntensity = 0.24;
        cloned.side = THREE.DoubleSide;
      }
      cachedVineLeafMat = cloned;
    });
    return (
      cachedVineLeafMat ??
      new THREE.MeshStandardMaterial({
        color: 0x3c5829,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.24,
        side: THREE.DoubleSide,
      })
    );
  };
  const fortWoodMat = new THREE.MeshStandardMaterial({
    map: assets.woodAlbedo ?? null,
    normalMap: assets.woodNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.woodRough ?? null,
    color: 0xc4aa8e,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const fortSlateRoofMat = new THREE.MeshStandardMaterial({
    map: assets.roofSlatesDiff ?? assets.roofAlbedo ?? null,
    normalMap: assets.roofSlatesNor ?? assets.roofNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.roofSlatesRough ?? null,
    color: 0xe4dfd6,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.30,
    side: THREE.DoubleSide,
  });
  const fortSlateRoofMatB = new THREE.MeshStandardMaterial({
    map: assets.roofSlatesDiff ?? assets.roofAlbedo ?? null,
    normalMap: assets.roofSlatesNor ?? assets.roofNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.roofSlatesRough ?? null,
    color: 0xc2ccd6,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.30,
    side: THREE.DoubleSide,
  });
  const fortTimberRoofMat = new THREE.MeshStandardMaterial({
    map: assets.roofSlatesDiff ?? assets.roofAlbedo ?? null,
    normalMap: assets.roofSlatesNor ?? assets.roofNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.roofSlatesRough ?? null,
    color: 0xcab096,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
    side: THREE.DoubleSide,
  });
  const fortTimberRoofMatB = new THREE.MeshStandardMaterial({
    map: assets.roofSlatesDiff ?? assets.roofAlbedo ?? null,
    normalMap: assets.roofSlatesNor ?? assets.roofNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.roofSlatesRough ?? null,
    color: 0xb2a490,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
    side: THREE.DoubleSide,
  });
  const fortRoofMat = fortSlateRoofMat;
  const fortIronMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.56, metalness: 0.72, envMapIntensity: 0.45 });
  const fortSlitMat = new THREE.MeshBasicMaterial({ color: 0xe6ad52 });
  const wellWaterMat = new THREE.MeshStandardMaterial({ color: 0x26434d, roughness: 0.25, metalness: 0.22, envMapIntensity: 0.35 });

  const fortStatic = new THREE.Group();
  const addBox = (
    mat: THREE.Material,
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    ry = 0,
    rx = 0,
    rz = 0,
    tileScale = 0.28
  ) => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    scaleBoxUVs(geo, sx, sy, sz, tileScale);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, rz);
    fortStatic.add(mesh);
  };
  const addCyl = (
    mat: THREE.Material,
    rt: number,
    rb: number,
    h: number,
    segs: number,
    px: number,
    py: number,
    pz: number,
    tileScale = 0.34
  ) => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
    scaleCylinderUVs(geo, Math.max(rt, rb), h, tileScale);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    fortStatic.add(mesh);
  };

  const wallH = 4.6;
  const wallT = 2.4;
  const wallCenterY = plateauY - 0.35 + wallH * 0.5;
  const merlonY = plateauY - 0.35 + wallH + 0.42;

  const buildCurtainWall = (cx: number, cz: number, len: number, alongZ: boolean, innerSign: number) => {
    const sx = alongZ ? wallT : len;
    const sz = alongZ ? len : wallT;
    addBox(fortStoneMat, sx, wallH, sz, cx, wallCenterY, cz);
    // Solid stone coping ledge + parapet merlons along outer rim (no dark horizontal curtain-wall plank strip)
    const outerOff = (wallT * 0.5 - 0.34) * -innerSign;
    addBox(
      fortTrimStoneMat,
      alongZ ? wallT + 0.28 : len,
      0.24,
      alongZ ? len : wallT + 0.28,
      cx,
      plateauY - 0.35 + wallH + 0.08,
      cz
    );
    // Solid buttresses every ~8m + crenellations every ~2.6m
    const buttCount = Math.max(2, Math.floor(len / 8.2));
    for (let i = 1; i < buttCount; i++) {
      const t = (i / buttCount - 0.5) * len;
      addBox(
        fortTrimStoneMat,
        alongZ ? wallT + 0.72 : 0.9,
        wallH - 0.35,
        alongZ ? 0.9 : wallT + 0.72,
        alongZ ? cx : cx + t,
        wallCenterY - 0.15,
        alongZ ? cz + t : cz
      );
    }
    const merlonStep = 2.65;
    const mCount = Math.floor((len - 2.0) / merlonStep);
    for (let i = 0; i <= mCount; i++) {
      const t = (i - mCount * 0.5) * merlonStep;
      addBox(
        fortTrimStoneMat,
        alongZ ? 0.72 : 1.35,
        0.78,
        alongZ ? 1.35 : 0.72,
        alongZ ? cx + outerOff : cx + t,
        merlonY,
        alongZ ? cz + t : cz + outerOff
      );
    }
  };

  // North-West, North-East (leaving wide open 11m corridor centered at GATE_POS.x=400), South, West, East curtain walls
  buildCurtainWall(371.75, ASHENFORD_BOUNDS.minZ, 39.5, false, 1);
  buildCurtainWall(428.25, ASHENFORD_BOUNDS.minZ, 39.5, false, 1);
  buildCurtainWall(400.0, ASHENFORD_BOUNDS.maxZ, 96.0, false, -1);
  buildCurtainWall(ASHENFORD_BOUNDS.minX, 1014.0, 64.0, true, 1);
  buildCurtainWall(ASHENFORD_BOUNDS.maxX, 1014.0, 64.0, true, -1);

  const buildStoneTower = (
    tx: number,
    tz: number,
    width: number,
    depth: number,
    height: number,
    lanternFaceSignZ: number,
    withRoof = false
  ) => {
    const baseCenterY = plateauY - 0.35 + height * 0.5;
    // Plinth skirt anchored below plateauY
    addBox(fortTrimStoneMat, width + 0.85, 1.45, depth + 0.85, tx, plateauY - 0.35 + 0.65, tz);
    // Main masonry shaft
    addBox(fortStoneMat, width, height, depth, tx, baseCenterY, tz);
    // Corbelled parapet crown
    const crownY = plateauY - 0.35 + height + 0.45;
    addBox(fortTrimStoneMat, width + 0.92, 0.92, depth + 0.92, tx, crownY, tz);
    const roofBaseY = crownY + 0.46;
    // 12 solid perimeter merlons around tower top
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 0, 1]) {
        if (sx === 0 && sz === 0) continue;
        addBox(
          fortTrimStoneMat,
          sx === 0 ? 1.35 : 1.05,
          0.76,
          sz === 0 ? 1.35 : 1.05,
          tx + sx * (width * 0.5 - 0.2),
          roofBaseY + 0.38,
          tz + sz * (depth * 0.5 - 0.2)
        );
      }
    }
    // Timber support posts + pyramid slate roof (never pitch-black, supported firmly on tower deck)
    if (withRoof && assets.qvTowerRoof) {
      const postH = 1.65;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(fortWoodMat, 0.24, postH, 0.24, tx + sx * (width * 0.36), roofBaseY + postH * 0.5 - 0.05, tz + sz * (depth * 0.36));
        }
      }
      const tr = assets.qvTowerRoof.clone();
      tr.traverse((o) => {
        const msh = o as THREE.Mesh;
        if (!msh.isMesh) return;
        msh.material = fortSlateRoofMat;
      });
      tr.position.set(tx, roofBaseY + postH - 0.18, tz);
      tr.scale.set(width / 4.85, 0.85, depth / 4.75);
      fortStatic.add(tr);
    }
    // Recessed arrow-slit glowing ember windows
    addBox(
      fortSlitMat,
      0.26,
      0.88,
      0.16,
      tx,
      plateauY + height * 0.64,
      tz + lanternFaceSignZ * (depth * 0.5 + 0.04)
    );
  };

  // 4 Corner Towers (NW & NE crowned with supported pyramid slate roofs)
  buildStoneTower(ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, 5.8, 5.8, 7.8, -1, true);
  buildStoneTower(ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, 5.8, 5.8, 7.8, -1, true);
  buildStoneTower(ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, 5.8, 5.8, 7.8, 1, false);
  buildStoneTower(ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, 5.8, 5.8, 7.8, 1, false);

  // 2 Flanking North Gate Towers (supported pyramid slate roofs + battered buttresses)
  buildStoneTower(GATE_POS.x - 7.0, ASHENFORD_BOUNDS.minZ, 4.4, 5.2, 8.2, -1, true);
  buildStoneTower(GATE_POS.x + 7.0, ASHENFORD_BOUNDS.minZ, 4.4, 5.2, 8.2, -1, true);
  for (const bx of [GATE_POS.x - 9.4, GATE_POS.x + 9.4]) {
    addBox(fortTrimStoneMat, 1.35, 3.8, 3.6, bx, plateauY + 1.55, ASHENFORD_BOUNDS.minZ - 0.4);
    addBox(fortTrimStoneMat, 1.45, 1.9, 4.2, bx, plateauY + 0.62, ASHENFORD_BOUNDS.minZ - 0.5);
  }

  // Deep Authored Gatehouse Tunnel (depth 5.2m), Voussoir Arch Ring + Keystone, Clearly Legible Raised Iron Portcullis
  addBox(fortStoneMat, 10.6, 2.25, 5.2, GATE_POS.x, plateauY + 5.95, ASHENFORD_BOUNDS.minZ);
  addBox(fortTrimStoneMat, 11.1, 0.38, 5.6, GATE_POS.x, plateauY + 7.15, ASHENFORD_BOUNDS.minZ);
  // Machicolated parapet merlons over gate span
  for (const mx of [-4.2, -2.1, 0, 2.1, 4.2]) {
    addBox(fortTrimStoneMat, 1.25, 0.78, 0.65, GATE_POS.x + mx, plateauY + 7.68, ASHENFORD_BOUNDS.minZ - 2.35);
    addBox(fortTrimStoneMat, 1.25, 0.78, 0.65, GATE_POS.x + mx, plateauY + 7.68, ASHENFORD_BOUNDS.minZ + 2.35);
  }
  // Curved stone voussoirs + proud keystone on both North & South arch faces
  for (const faceZ of [ASHENFORD_BOUNDS.minZ - 2.68, ASHENFORD_BOUNDS.minZ + 2.68]) {
    const vN = 11;
    for (let vi = 0; vi < vN; vi++) {
      const ang = (vi / (vN - 1) - 0.5) * Math.PI * 0.80;
      const vx = GATE_POS.x + Math.sin(ang) * 4.55;
      const vy = plateauY + 3.45 + Math.cos(ang) * 1.45;
      const isKey = vi === 5;
      addBox(fortTrimStoneMat, isKey ? 0.90 : 0.68, isKey ? 1.12 : 0.82, 0.55, vx, vy, faceZ, 0, 0, -ang * 0.65);
    }
    // Heavy chamfered gate jamb pilasters flanking tunnel opening
    for (const sideX of [-4.65, 4.65]) {
      addBox(fortTrimStoneMat, 0.78, 4.1, 0.68, GATE_POS.x + sideX, plateauY + 1.85, faceZ);
    }
  }
  // Clearly legible Raised Iron Portcullis with bottom iron spike teeth + lattice crossbars + vertical guide tracks (clear headroom ~2.75m)
  const portZ = ASHENFORD_BOUNDS.minZ + 1.85;
  for (let gx = -4.0; gx <= 4.01; gx += 0.8) {
    addBox(fortIronMat, 0.12, 1.85, 0.12, GATE_POS.x + gx, plateauY + 3.72, portZ);
    addBox(fortIronMat, 0.08, 0.24, 0.08, GATE_POS.x + gx, plateauY + 2.68, portZ);
  }
  for (const py of [3.02, 3.64, 4.26]) {
    addBox(fortIronMat, 8.9, 0.12, 0.15, GATE_POS.x, plateauY + py, portZ);
  }
  for (const guideX of [-4.45, 4.45]) {
    addBox(fortIronMat, 0.22, 4.7, 0.26, GATE_POS.x + guideX, plateauY + 2.35, portZ);
    addBox(fortIronMat, 0.09, 2.2, 0.09, GATE_POS.x + guideX * 0.72, plateauY + 5.65, portZ - 0.35);
  }
  // Flush stone threshold sill across gateway road (dark floor bar removed!)
  addBox(fortTrimStoneMat, 8.8, 0.06, 1.15, GATE_POS.x, plateauY + 0.01, ASHENFORD_BOUNDS.minZ);

  // Selective mossy stone footing/drainage verges ONLY along curtain wall bases & tower flanks
  for (const [fx, fz, sx, sz] of [
    [372.5, ASHENFORD_BOUNDS.minZ - 1.65, 34.0, 1.35],
    [427.5, ASHENFORD_BOUNDS.minZ - 1.65, 34.0, 1.35],
    [376.5, ASHENFORD_BOUNDS.minZ + 1.55, 24.0, 1.15],
    [423.5, ASHENFORD_BOUNDS.minZ + 1.55, 24.0, 1.15],
    [GATE_POS.x - 7.0, ASHENFORD_BOUNDS.minZ - 3.15, 5.2, 1.1],
    [GATE_POS.x + 7.0, ASHENFORD_BOUNDS.minZ - 3.15, 5.2, 1.1],
  ] as const) {
    addBox(mossyFootingMat, sx, 0.10, sz, fx, plateauY - 0.01, fz, 0, 0, 0, 0.35);
  }

  // Selective, rich alpha-tested ivy-leaf vines pinned flush onto gate towers & wall corners
  if (assets.qvVines && assets.qvVines.length > 0) {
    const placeFlushVine = (idx: number, vx: number, vy: number, vz: number, ry: number, sc = 1.0) => {
      const src = assets.qvVines![idx % assets.qvVines!.length];
      const vMat = resolveVineLeafMat(src);
      const v = src.clone();
      v.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.isMesh) m.material = vMat;
      });
      v.position.set(vx, vy, vz);
      v.rotation.set(0, ry, 0);
      v.scale.setScalar(sc);
      fortStatic.add(v);
    };
    placeFlushVine(0, GATE_POS.x - 7.2, plateauY + 0.5, ASHENFORD_BOUNDS.minZ - 2.66, Math.PI, 1.24);
    placeFlushVine(1, GATE_POS.x + 7.3, plateauY + 1.6, ASHENFORD_BOUNDS.minZ - 2.66, Math.PI, 1.18);
    placeFlushVine(0, GATE_POS.x - 6.8, plateauY + 0.6, ASHENFORD_BOUNDS.minZ + 2.66, 0, 1.25);
    placeFlushVine(1, GATE_POS.x + 6.9, plateauY + 1.4, ASHENFORD_BOUNDS.minZ + 2.66, 0, 1.18);
    placeFlushVine(2, 383.2, plateauY + 0.35, ASHENFORD_BOUNDS.minZ + 1.26, 0, 1.12);
    placeFlushVine(1, 417.8, plateauY + 0.45, ASHENFORD_BOUNDS.minZ + 1.26, 0, 1.15);
    placeFlushVine(0, 360.5, plateauY + 0.45, ASHENFORD_BOUNDS.minZ - 1.26, Math.PI, 1.08);
    placeFlushVine(2, 439.5, plateauY + 0.45, ASHENFORD_BOUNDS.minZ - 1.26, Math.PI, 1.05);
  }

  // Layered Civic Stone Well Dais at WELL_POS (r=3.55m & 2.65m rings + well stone + oak windlass)
  addCyl(fortCobbleMat, 3.55, 3.72, 0.14, 18, WELL_POS.x, plateauY + 0.04, WELL_POS.z, 0.42);
  addCyl(fortTrimStoneMat, 2.55, 2.68, 0.16, 16, WELL_POS.x, plateauY + 0.12, WELL_POS.z, 0.44);
  addCyl(fortStoneMat, 1.38, 1.46, 1.08, 14, WELL_POS.x, plateauY + 0.64, WELL_POS.z, 0.48);
  addCyl(fortTrimStoneMat, 1.50, 1.48, 0.20, 14, WELL_POS.x, plateauY + 1.18, WELL_POS.z, 0.48);
  addCyl(wellWaterMat, 1.14, 1.14, 0.10, 14, WELL_POS.x, plateauY + 1.06, WELL_POS.z, 0.35);
  addBox(fortWoodMat, 0.20, 1.95, 0.20, WELL_POS.x - 1.24, plateauY + 2.08, WELL_POS.z);
  addBox(fortWoodMat, 0.20, 1.95, 0.20, WELL_POS.x + 1.24, plateauY + 2.08, WELL_POS.z);
  addBox(fortWoodMat, 2.75, 0.18, 0.22, WELL_POS.x, plateauY + 2.96, WELL_POS.z);
  addBox(fortIronMat, 1.45, 0.16, 0.16, WELL_POS.x, plateauY + 2.28, WELL_POS.z);
  addBox(fortRoofMat, 3.15, 0.14, 1.62, WELL_POS.x, plateauY + 3.32, WELL_POS.z + 0.62, 0, 0.58, 0, 0.35);
  addBox(fortRoofMat, 3.15, 0.14, 1.62, WELL_POS.x, plateauY + 3.32, WELL_POS.z - 0.62, 0, -0.58, 0, 0.35);

  // Stables Lv.0 Wooden Lean-To Shelter inside SE Stables Pen NE Corner (x: 435.5..442.5, z: 1019.0..1022.4)
  const pen = { minX: 424.5, maxX: 443.5, minZ: 1018.5, maxZ: 1029.5 };
  for (const sx of [435.6, 442.4]) {
    for (const sz of [1019.1, 1022.4]) {
      addBox(fortWoodMat, 0.18, 2.55, 0.18, sx, plateauY + 1.275, sz);
    }
  }
  addBox(fortWoodMat, 7.0, 0.18, 0.18, 439.0, plateauY + 2.52, 1019.1);
  addBox(fortWoodMat, 7.0, 0.18, 0.18, 439.0, plateauY + 2.52, 1022.4);
  addBox(fortWoodMat, 0.18, 0.18, 3.45, 435.6, plateauY + 2.52, 1020.75);
  addBox(fortWoodMat, 0.18, 0.18, 3.45, 442.4, plateauY + 2.52, 1020.75);
  addBox(fortTimberRoofMat, 7.4, 0.16, 3.85, 439.0, plateauY + 2.72, 1020.75, 0, 0.22, 0, 0.34);

  const padMinX = 415.0;
  const padMaxX = 426.0;
  const padMinZ = 970.5;
  const padMaxZ = 976.5;
  if (!assets.fenceSplitRail) {
    for (const px of [padMinX, 418.7, 422.3, padMaxX]) {
      addBox(fortWoodMat, 0.16, 1.05, 0.16, px, plateauY - 0.12, padMinZ);
      addBox(fortWoodMat, 0.16, 1.05, 0.16, px, plateauY - 0.12, padMaxZ);
    }
    addBox(fortWoodMat, 0.16, 1.05, 0.16, padMinX, plateauY - 0.12, 973.5);
    addBox(fortWoodMat, 0.16, 1.05, 0.16, padMaxX, plateauY - 0.12, 973.5);
    for (const ry of [plateauY + 0.05, plateauY - 0.28]) {
      addBox(fortWoodMat, padMaxX - padMinX, 0.10, 0.09, (padMinX + padMaxX) * 0.5, ry, padMinZ);
      addBox(fortWoodMat, 0.09, 0.10, padMaxZ - padMinZ, padMinX, ry, (padMinZ + padMaxZ) * 0.5);
      addBox(fortWoodMat, 0.09, 0.10, padMaxZ - padMinZ, padMaxX, ry, (padMinZ + padMaxZ) * 0.5);
    }
    for (let x = pen.minX; x <= pen.maxX; x += 2.66) {
      addBox(fortWoodMat, 0.16, 1.15, 0.16, x, plateauY + 0.57, pen.minZ);
      addBox(fortWoodMat, 0.16, 1.15, 0.16, x, plateauY + 0.57, pen.maxZ);
    }
    for (let z = pen.minZ + 2.66; z <= pen.maxZ - 1.5; z += 2.66) {
      addBox(fortWoodMat, 0.16, 1.15, 0.16, pen.minX, plateauY + 0.57, z);
    }
    for (const ry of [plateauY + 0.85, plateauY + 0.46]) {
      addBox(fortWoodMat, pen.maxX - pen.minX, 0.10, 0.08, (pen.minX + pen.maxX) * 0.5, ry, pen.minZ);
      addBox(fortWoodMat, pen.maxX - pen.minX, 0.10, 0.08, (pen.minX + pen.maxX) * 0.5, ry, pen.maxZ);
      addBox(fortWoodMat, 0.08, 0.10, pen.maxZ - pen.minZ, pen.minX, ry, (pen.minZ + pen.maxZ) * 0.5);
    }
  }

  // Stone Plinths + Iron Braziers Flanking Gate Archway & Plaza (warm Night light pools)
  const brazierCoords: Array<[number, number, boolean]> = [
    [GATE_POS.x - 4.7, ASHENFORD_BOUNDS.minZ - 3.0, true],
    [GATE_POS.x + 4.7, ASHENFORD_BOUNDS.minZ - 3.0, true],
    [GATE_POS.x - 4.6, ASHENFORD_BOUNDS.minZ + 3.0, false],
    [GATE_POS.x + 4.6, ASHENFORD_BOUNDS.minZ + 3.0, false],
    [WELL_POS.x - 6.2, WELL_POS.z - 5.2, false],
    [WELL_POS.x + 6.4, WELL_POS.z + 5.0, false],
  ];
  const brazierFlames: THREE.Mesh[] = [];
  brazierCoords.forEach(([bx, bz, hasPlinth], idx) => {
    if (hasPlinth) {
      addBox(fortTrimStoneMat, 0.95, 0.65, 0.95, bx, plateauY + 0.25, bz);
    }
    const baseY = hasPlinth ? plateauY + 0.55 : plateauY;
    addCyl(fortIronMat, 0.08, 0.12, 2.05, 7, bx, baseY + 1.02, bz);
    addCyl(fortIronMat, 0.36, 0.17, 0.30, 8, bx, baseY + 2.12, bz);
    addCyl(fortSlitMat, 0.24, 0.15, 0.14, 7, bx, baseY + 2.24, bz);
    const bFlamePos = new THREE.Vector3(bx, baseY + 2.40, bz);
    firePositions.push(bFlamePos);
    lightAnchors.push({ pos: bFlamePos, color: 0xff9b3b, intensity: hasPlinth ? 5.6 : 4.4, distance: 21, nightOnly: true });
    if (idx < 4) {
      const bFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.48, 6),
        new THREE.MeshBasicMaterial({ color: 0xff9436 })
      );
      bFlame.position.set(bx, baseY + 2.38, bz);
      bFlame.visible = false;
      group.add(bFlame);
      flameMeshes.push(bFlame);
      brazierFlames.push(bFlame);
    }
  });
  // Stone Blacksmith Forge Hearth + Tapered Stone Chimney at BLACKSMITH_FORGE_POS
  addBox(fortTrimStoneMat, 2.4, 1.35, 2.1, BLACKSMITH_FORGE_POS.x + 0.5, plateauY + 0.65, BLACKSMITH_FORGE_POS.z);
  addBox(fortStoneMat, 1.15, 3.25, 1.15, BLACKSMITH_FORGE_POS.x + 0.85, plateauY + 2.85, BLACKSMITH_FORGE_POS.z);
  addBox(fortTrimStoneMat, 1.35, 0.24, 1.35, BLACKSMITH_FORGE_POS.x + 0.85, plateauY + 4.55, BLACKSMITH_FORGE_POS.z);
  addCyl(fortSlitMat, 0.42, 0.48, 0.14, 8, BLACKSMITH_FORGE_POS.x - 0.1, plateauY + 0.72, BLACKSMITH_FORGE_POS.z);

  // Grounded 4-Post Timber Armorer Shelter in Zone C (strictly clear of House #4 at 414.5, 990.5) + Armorer Forge Hearth & Firewood Stack
  for (const sx of [408.1, 411.1]) {
    for (const sz of [986.9, 989.5]) {
      addBox(fortWoodMat, 0.18, 2.55, 0.18, sx, plateauY + 1.275, sz);
    }
  }
  addBox(fortWoodMat, 3.18, 0.18, 0.18, 409.6, plateauY + 2.52, 986.9);
  addBox(fortWoodMat, 3.18, 0.18, 0.18, 409.6, plateauY + 2.52, 989.5);
  addBox(fortWoodMat, 0.18, 0.18, 2.78, 408.1, plateauY + 2.52, 988.2);
  addBox(fortWoodMat, 0.18, 0.18, 2.78, 411.1, plateauY + 2.52, 988.2);
  addBox(fortSlateRoofMat, 3.55, 0.16, 3.15, 409.6, plateauY + 2.68, 988.2, 0, 0.22, 0, 0.34);
  // Armorer glowing stone hearth + stacked firewood logs under shelter
  addBox(fortTrimStoneMat, 1.12, 0.62, 0.94, 409.3, plateauY + 0.31, 987.4);
  addCyl(fortSlitMat, 0.32, 0.38, 0.12, 7, 409.3, plateauY + 0.64, 987.4);
  for (let li = 0; li < 4; li++) {
    addCyl(fortWoodMat, 0.11, 0.11, 1.05, 6, 410.7 + (li % 2) * 0.20, plateauY + 0.11 + Math.floor(li / 2) * 0.18, 986.7, 0.35);
  }
  const armoryForgePos = new THREE.Vector3(409.3, plateauY + 0.95, 987.4);
  lightAnchors.push({ pos: armoryForgePos, color: 0xff8c38, intensity: 4.8, distance: 18, nightOnly: false });
  firePositions.push(armoryForgePos);
  const armoryFlame = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.48, 6), new THREE.MeshBasicMaterial({ color: 0xff9238 }));
  armoryFlame.position.set(409.3, plateauY + 0.72, 987.4);
  group.add(armoryFlame);
  flameMeshes.push(armoryFlame);

  // 3. 15 Half-Timbered Houses Merged into fortStatic + Instanced Sprites Doors & 1 Shared Night-Glowing Window Material
  const door1Mats: THREE.Matrix4[] = [];
  const door2Mats: THREE.Matrix4[] = [];
  const windowMatsList: THREE.Matrix4[] = [];
  const roof4x6Mats: THREE.Matrix4[] = [];
  const gableMats: THREE.Matrix4[] = [];
  const roofTints: number[] = [];

  const gablePlasterMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({
      map: assets.plasterAlbedo ?? null,
      normalMap: assets.plasterNor ?? null,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xe6ddce,
      roughness: 0.91,
      metalness: 0.04,
      envMapIntensity: 0.32,
      side: THREE.DoubleSide,
    }),
    fogUniforms
  );
  const gableGeo = createGablePrismGeometry();

  const appendHouseMerged = (
    targetGroup: THREE.Group,
    h: AshenfordHouseDef,
    houseIdx: number,
    targetDoor1: THREE.Matrix4[],
    targetDoor2: THREE.Matrix4[],
    targetWindows: THREE.Matrix4[],
    targetRoof4x6: THREE.Matrix4[],
    targetGables: THREE.Matrix4[],
    targetRoofTints: number[]
  ) => {
    const parentObj = new THREE.Object3D();
    const childObj = new THREE.Object3D();
    parentObj.position.set(h.cx, plateauY, h.cz);
    parentObj.rotation.set(0, h.rotY, 0);
    parentObj.scale.set(1, 1, 1);
    parentObj.updateMatrix();

    const width = h.wSegs * 2.0;
    const depth = h.dSegs * 2.0;

    const addLocalBox = (mat: THREE.Material, sx: number, sy: number, sz: number, lx: number, ly: number, lz: number, tileScale = 0.28) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      scaleBoxUVs(geo, sx, sy, sz, tileScale);
      childObj.position.set(lx, ly, lz);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.applyMatrix4(new THREE.Matrix4().multiplyMatrices(parentObj.matrix, childObj.matrix));
      targetGroup.add(mesh);
    };

    // Stone plinth, solid plaster shell, and dark oak timber framing (all merged into fortStatic at 0 extra dc!)
    addLocalBox(fortTrimStoneMat, width + 0.14, 0.42, depth + 0.14, 0, 0.21, 0, 0.34);
    addLocalBox(housePlasterMat, width - 0.04, 2.24, depth - 0.04, 0, 1.50, 0, 0.26);

    // 4 vertical corner timber beams + eave header belts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addLocalBox(fortWoodMat, 0.20, 2.54, 0.20, sx * (width * 0.5 - 0.02), 1.29, sz * (depth * 0.5 - 0.02));
      }
    }
    addLocalBox(fortWoodMat, width + 0.08, 0.18, 0.16, 0, 2.54, depth * 0.5 - 0.01);
    addLocalBox(fortWoodMat, width + 0.08, 0.18, 0.16, 0, 2.54, -(depth * 0.5 - 0.01));
    addLocalBox(fortWoodMat, 0.16, 0.18, depth + 0.08, -(width * 0.5 - 0.01), 2.54, 0);
    addLocalBox(fortWoodMat, 0.16, 0.18, depth + 0.08, width * 0.5 - 0.01, 2.54, 0);
    // Mid vertical facade timber stud on wider spans
    if (h.wSegs === 3) {
      addLocalBox(fortWoodMat, 0.14, 2.24, 0.10, -1.0, 1.50, -(depth * 0.5));
      addLocalBox(fortWoodMat, 0.14, 2.24, 0.10, 1.0, 1.50, -(depth * 0.5));
    }

    const pushSpriteMat = (out: THREE.Matrix4[], lx: number, ly: number, lz: number, ry: number) => {
      childObj.position.set(lx, ly, lz);
      childObj.rotation.set(0, ry, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      out.push(new THREE.Matrix4().multiplyMatrices(parentObj.matrix, childObj.matrix));
    };

    // Front (+Z) Door facing courtyard/lane + front flanking windows
    const doorPool = (h.wSegs === 3 || houseIdx % 3 === 1) ? targetDoor2 : targetDoor1;
    if (h.wSegs === 3) {
      pushSpriteMat(doorPool, 0, 1.08, depth * 0.5 + 0.06, 0);
      pushSpriteMat(targetWindows, -1.85, 1.55, depth * 0.5 + 0.06, 0);
      pushSpriteMat(targetWindows, 1.85, 1.55, depth * 0.5 + 0.06, 0);
    } else {
      pushSpriteMat(doorPool, -0.78, 1.08, depth * 0.5 + 0.06, 0);
      pushSpriteMat(targetWindows, 0.88, 1.55, depth * 0.5 + 0.06, 0);
    }

    // Back (-Z) Symmetric Windows so southern row facing south camera never shows blank walls
    if (h.wSegs === 3) {
      pushSpriteMat(targetWindows, -1.55, 1.55, -(depth * 0.5 + 0.06), Math.PI);
      pushSpriteMat(targetWindows, 1.55, 1.55, -(depth * 0.5 + 0.06), Math.PI);
    } else {
      pushSpriteMat(targetWindows, -0.82, 1.55, -(depth * 0.5 + 0.06), Math.PI);
      pushSpriteMat(targetWindows, 0.82, 1.55, -(depth * 0.5 + 0.06), Math.PI);
    }

    // Left (-X) & Right (+X) Windows
    if (h.dSegs === 3) {
      pushSpriteMat(targetWindows, -(width * 0.5 + 0.06), 1.55, -1.25, -Math.PI / 2);
      pushSpriteMat(targetWindows, -(width * 0.5 + 0.06), 1.55, 1.25, -Math.PI / 2);
      pushSpriteMat(targetWindows, width * 0.5 + 0.06, 1.55, -1.25, Math.PI / 2);
      pushSpriteMat(targetWindows, width * 0.5 + 0.06, 1.55, 1.25, Math.PI / 2);
    } else {
      pushSpriteMat(targetWindows, -(width * 0.5 + 0.06), 1.55, 0, -Math.PI / 2);
      pushSpriteMat(targetWindows, width * 0.5 + 0.06, 1.55, 0, Math.PI / 2);
    }

    childObj.position.set(0, 3.12, 0);
    childObj.rotation.set(0, 0, 0);
    childObj.scale.set(h.wSegs === 3 ? 1.45 : 1.0, 1.0, h.dSegs === 3 ? 1.0 : 0.68);
    childObj.updateMatrix();
    targetRoof4x6.push(new THREE.Matrix4().multiplyMatrices(parentObj.matrix, childObj.matrix));
    targetRoofTints.push(h.roofTintHex);

    childObj.position.set(0, 2.55, 0);
    childObj.rotation.set(0, 0, 0);
    childObj.scale.set(width - 0.10, 1.08, depth - 0.12);
    childObj.updateMatrix();
    targetGables.push(new THREE.Matrix4().multiplyMatrices(parentObj.matrix, childObj.matrix));
  };

  const activeHouseVars = assets.house56Vars && assets.house56Vars.length >= 4 ? assets.house56Vars : assets.houseVars;
  const hasHouseVars = Boolean(activeHouseVars && activeHouseVars.length >= 4);
  if (hasHouseVars && activeHouseVars) {
    // Bind varied Slate/Timber PBR roofs & Wood PBR trim across the 4 authored single-door houses
    const canonicalMatMap = new Map<string, THREE.Material>();
    for (const hv of activeHouseVars) {
      hv.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const list = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of list) {
          const key = (mat.name || mat.uuid).toLowerCase().trim();
          if (canonicalMatMap.has(key)) continue;
          if (key.includes('roofslatea')) canonicalMatMap.set(key, fortSlateRoofMat);
          else if (key.includes('roofslateb')) canonicalMatMap.set(key, fortSlateRoofMatB);
          else if (key.includes('rooftimbera')) canonicalMatMap.set(key, fortTimberRoofMat);
          else if (key.includes('rooftimberb')) canonicalMatMap.set(key, fortTimberRoofMatB);
          else if (key.includes('roundtiles') || key.includes('roof')) canonicalMatMap.set(key, fortSlateRoofMat);
          else if (key.includes('plaster')) canonicalMatMap.set(key, housePlasterMat);
          else if (key.includes('unevenbrick') || key.includes('brick') || key.includes('rock') || key.includes('stone')) canonicalMatMap.set(key, houseStoneMat);
          else if (key.includes('wood')) canonicalMatMap.set(key, fortWoodMat);
          else if (key.includes('glass') || key.includes('window')) canonicalMatMap.set(key, houseGlassMat);
          else canonicalMatMap.set(key, mat);
        }
      });
    }

    const hDummy = new THREE.Object3D();
    const wDummy = new THREE.Object3D();
    const pushWin = (pMat: THREE.Matrix4, lx: number, ly: number, lz: number, ry: number, ws: number, hs: number) => {
      wDummy.position.set(lx, ly, lz);
      wDummy.rotation.set(0, ry, 0);
      wDummy.scale.set(ws, hs, 1);
      wDummy.updateMatrix();
      windowMatsList.push(new THREE.Matrix4().multiplyMatrices(pMat, wDummy.matrix));
    };

    ASHENFORD_HOUSES.forEach((h, idx) => {
      const vIdx = idx % 4;
      const sx = h.wSegs === 3 ? 1.24 : 1.02;
      const sy = 1.02 + (idx % 3) * 0.04;
      const sz = h.dSegs === 3 ? 1.20 : 1.00;

      const houseClone = activeHouseVars[vIdx].clone();
      houseClone.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const list = Array.isArray(m.material) ? m.material : [m.material];
        const mapped = list.map((orig) => canonicalMatMap.get((orig.name || orig.uuid).toLowerCase().trim()) ?? orig);
        m.material = Array.isArray(m.material) ? mapped : mapped[0];
      });
      houseClone.position.set(h.cx, plateauY, h.cz);
      houseClone.rotation.set(0, h.rotY, 0);
      houseClone.scale.set(sx, sy, sz);
      fortStatic.add(houseClone);

      // Align night-glowing window quads onto ground & 2nd-story window panes (rot+pos unscaled base matrix)
      hDummy.position.set(h.cx, plateauY, h.cz);
      hDummy.rotation.set(0, h.rotY, 0);
      hDummy.scale.set(1, 1, 1);
      hDummy.updateMatrix();
      const baseM = hDummy.matrix;
      const frontDoorLeft = vIdx % 2 === 1;
      const frontWinX = (frontDoorLeft ? 1.0 : -1.0) * sx;
      pushWin(baseM, frontWinX, 1.56 * sy, 2.08 * sz, 0, 0.86 * sx, 0.84 * sy);
      pushWin(baseM, -1.0 * sx, 4.18 * sy, 2.12 * sz, 0, 0.86 * sx, 0.82 * sy);
      pushWin(baseM, 1.0 * sx, 1.56 * sy, -2.08 * sz, Math.PI, 0.86 * sx, 0.84 * sy);
      pushWin(baseM, 1.0 * sx, 4.18 * sy, -2.12 * sz, Math.PI, 0.86 * sx, 0.82 * sy);
      pushWin(baseM, -2.08 * sx, 1.56 * sy, -1.0 * sz, -Math.PI / 2, 0.86 * sz, 0.84 * sy);
      pushWin(baseM, -2.12 * sx, 4.18 * sy, 1.0 * sz, -Math.PI / 2, 0.86 * sz, 0.82 * sy);
      pushWin(baseM, 2.08 * sx, 1.56 * sy, 1.0 * sz, Math.PI / 2, 0.86 * sz, 0.84 * sy);
      pushWin(baseM, 2.12 * sx, 4.18 * sy, -1.0 * sz, Math.PI / 2, 0.86 * sz, 0.82 * sy);
    });
  } else {
    ASHENFORD_HOUSES.forEach((h, idx) => {
      appendHouseMerged(fortStatic, h, idx, door1Mats, door2Mats, windowMatsList, roof4x6Mats, gableMats, roofTints);
    });
  }

  // Connected dark-timber yard fences with corner posts around NE paddock, SE Stables pen, Forecourt Yards & residential pockets
  if (assets.fenceSplitRail) {
    const fenceMats: THREE.Matrix4[] = [];
    const fDummy = new THREE.Object3D();
    const pushFence = (fx: number, fz: number, ry: number, sx = 1.0, fy = plateauY) => {
      fDummy.position.set(fx, fy, fz);
      fDummy.rotation.set(0, ry, 0);
      fDummy.scale.set(sx, 1.0, 1.0);
      fDummy.updateMatrix();
      fenceMats.push(fDummy.matrix.clone());
    };
    const pushFenceSpan = (x0: number, z0: number, x1: number, z1: number, fy = plateauY) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(1, Math.round(len / 2.3));
      const ry = Math.atan2(-(z1 - z0), x1 - x0);
      const segScale = (len / count) / 2.318;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        pushFence(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, ry, segScale, fy);
      }
      // Corner timber junction posts at endpoints for tight visual continuity
      addBox(fortWoodMat, 0.18, 1.18, 0.18, x0, fy + 0.56, z0);
      addBox(fortWoodMat, 0.18, 1.18, 0.18, x1, fy + 0.56, z1);
    };
    // Exterior NE Paddock (closed rectangle)
    pushFenceSpan(padMinX, padMinZ, padMaxX, padMinZ, plateauY - 0.10);
    pushFenceSpan(padMinX, padMaxZ, padMaxX, padMaxZ, plateauY - 0.10);
    pushFenceSpan(padMinX, padMinZ, padMinX, padMaxZ, plateauY - 0.10);
    pushFenceSpan(padMaxX, padMinZ, padMaxX, padMaxZ, plateauY - 0.10);
    // SE Stables Pen (Full fenced enclosure with wide west gated gap z=1022.5..1026.5)
    pushFenceSpan(pen.minX, pen.minZ, pen.maxX, pen.minZ);
    pushFenceSpan(pen.minX, pen.maxZ, pen.maxX, pen.maxZ);
    pushFenceSpan(pen.maxX, pen.minZ, pen.maxX, pen.maxZ);
    pushFenceSpan(pen.minX, pen.minZ, pen.minX, 1022.5);
    pushFenceSpan(pen.minX, 1026.5, pen.minX, pen.maxZ);
    // Residential yard perimeter enclosures connected to walls/houses (zero floating disconnected bits!)
    pushFenceSpan(353.0, 995.5, 369.5, 995.5);
    pushFenceSpan(421.0, 995.0, 444.0, 995.0);
    pushFenceSpan(355.0, 1033.2, 372.5, 1033.2);
    pushFenceSpan(419.5, 1033.8, 439.5, 1033.8);
    // Zone B (Left Forecourt Supply Yard L-enclosure anchored cleanly from gate tower wall out to road)
    pushFenceSpan(389.0, 984.4, 394.6, 984.4);
    pushFenceSpan(386.6, 997.4, 393.8, 997.4);
    pushFenceSpan(394.6, 984.4, 394.6, 987.2);
    // Zone C (Right Forecourt Armorer Yard L-enclosure anchored cleanly)
    pushFenceSpan(405.4, 984.4, 412.2, 984.4);
    pushFenceSpan(406.4, 997.4, 413.4, 997.4);
    pushFenceSpan(405.4, 984.4, 405.4, 987.2);

    for (const inst of createInstancedAsset(assets.fenceSplitRail, fenceMats, fogUniforms, {
      tintHex: 0x3f2d1f,
      tintStrength: 0.62,
      envMapIntensity: 0.24,
      castShadow: false,
      receiveShadow: true,
    })) {
      group.add(inst);
    }
  }

  // Apothecary Amber Vial Glow + Hearth Anchor (merged into fortStatic for -1dc)
  const apothFacRef = ASHENFORD_FACILITIES.find((f) => f.id === 'apothecary')!;
  const apothPos = new THREE.Vector3(apothFacRef.cx + 2.2, plateauY + 1.2, apothFacRef.cz - 0.6);
  lightAnchors.push({ pos: apothPos, color: 0xf4a83b, intensity: 4.0, distance: 17, nightOnly: true });
  const apothGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), fortSlitMat);
  apothGlow.position.set(apothPos.x, plateauY + 0.78, apothPos.z);
  fortStatic.add(apothGlow);

  group.add(
    mergeStaticByMaterial(fortStatic, fogUniforms, {
      castShadow: true,
      receiveShadow: true,
      frustumCulled: false,
    })
  );

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push({ pos: gatePos, color: 0xff9b3b, intensity: 4.6, distance: 20, nightOnly: true });

  // Mount ALL house doors (2 instanced draw calls) + ALL house windows (1 draw call, 1 shared Material swapping Day/Night maps)
  const doorGeo = new THREE.PlaneGeometry(1.22, 2.04);
  const makeDoorInst = (tex: THREE.Texture | undefined, mats: THREE.Matrix4[]) => {
    if (!tex || mats.length === 0) return;
    const mat = applyFogOfWar(
      new THREE.MeshStandardMaterial({
        map: tex,
        alphaTest: 0.45,
        transparent: false,
        roughness: 0.86,
        metalness: 0.08,
        envMapIntensity: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      fogUniforms
    );
    const inst = new THREE.InstancedMesh(doorGeo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) inst.setMatrixAt(i, mats[i]);
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    group.add(inst);
  };
  makeDoorInst(assets.door1Tex, door1Mats);
  makeDoorInst(assets.door2Tex, door2Mats);

  const windowGeo = new THREE.PlaneGeometry(1.06, 1.14);
  const windowMatRaw = new THREE.MeshStandardMaterial({
    map: assets.windowDayTex ?? null,
    emissiveMap: null,
    emissive: new THREE.Color(0xffb454),
    emissiveIntensity: 0.0,
    alphaTest: 0.45,
    transparent: false,
    roughness: 0.74,
    metalness: 0.08,
    envMapIntensity: 0.32,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  windowMatRaw.customProgramCacheKey = () => 'ashenford_win_emissive_v1';
  windowMatRaw.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '// instance color reserved for emissive variation')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_INSTANCING_COLOR
          totalEmissiveRadiance *= vColor;
        #endif`
      );
  };
  const windowSharedMat = applyFogOfWar(windowMatRaw, fogUniforms);

  const assignWindowEmissiveColors = (inst: THREE.InstancedMesh, count: number, seedOffset: number): void => {
    const winColor = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const h = ((Math.sin((i + 1 + seedOffset) * 78.233) * 43758.5453) % 1 + 1) % 1;
      if (h < 0.26) {
        // ~26% dark/unlit windows for natural lived-in variation
        winColor.setRGB(0.05, 0.05, 0.05);
      } else {
        const lum = 0.55 + h * 0.55; // 0.55..1.10 varied candle/hearth glow
        const warmShift = 0.85 + ((h * 7.3) % 1) * 0.24;
        winColor.setRGB(lum * warmShift, lum * 0.90, lum * 0.64);
      }
      inst.setColorAt(i, winColor);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  };

  let winInstRef: THREE.InstancedMesh | null = null;
  if (windowMatsList.length > 0 && assets.windowDayTex) {
    const winInst = new THREE.InstancedMesh(windowGeo, windowSharedMat, windowMatsList.length);
    for (let i = 0; i < windowMatsList.length; i++) winInst.setMatrixAt(i, windowMatsList[i]);
    winInst.instanceMatrix.needsUpdate = true;
    assignWindowEmissiveColors(winInst, windowMatsList.length, 17);
    winInst.castShadow = false;
    winInst.receiveShadow = false;
    winInst.frustumCulled = false;
    winInst.visible = !hasHouseVars;
    winInstRef = winInst;
    group.add(winInst);
  }

  let currentNightMode = false;
  const updateWindowLighting = (nightFactor: number): void => {
    const isNightWin = nightFactor >= 0.32 && Boolean(assets.windowNightTex);
    if (isNightWin !== currentNightMode) {
      currentNightMode = isNightWin;
      windowSharedMat.map = isNightWin ? (assets.windowNightTex ?? null) : (assets.windowDayTex ?? null);
      windowSharedMat.emissiveMap = isNightWin ? (assets.windowNightTex ?? null) : null;
      windowSharedMat.needsUpdate = true;
    }
    if (winInstRef && hasHouseVars) {
      winInstRef.visible = isNightWin;
    }
    for (const bf of brazierFlames) {
      bf.visible = isNightWin || nightFactor > 0.15;
    }
    windowSharedMat.emissiveIntensity = isNightWin ? 0.55 + Math.min(1, (nightFactor - 0.32) / 0.68) * 0.75 : 0.0;
  };

  for (const inst of createInstancedAsset(remasteredRoof4x6, roof4x6Mats, fogUniforms, {
    instanceColors: roofTints,
    castShadow: false,
    receiveShadow: false,
  })) {
    group.add(inst);
  }

  if (gableMats.length > 0) {
    const gableInst = new THREE.InstancedMesh(gableGeo, gablePlasterMat, gableMats.length);
    for (let i = 0; i < gableMats.length; i++) gableInst.setMatrixAt(i, gableMats[i]);
    gableInst.instanceMatrix.needsUpdate = true;
    gableInst.castShadow = false;
    gableInst.receiveShadow = true;
    gableInst.frustumCulled = false;
    group.add(gableInst);
  }

  // 4. Thematic Ruin & Upgrade Facilities (Blacksmith, Apothecary, Stables, Wall & Watch — shared stone/wood merge for <80dc!)
  const smithyFac = ASHENFORD_FACILITIES.find((f) => f.id === 'blacksmith')!;
  const apothFac = ASHENFORD_FACILITIES.find((f) => f.id === 'apothecary')!;
  const wingSpecs = [smithyFac, apothFac];

  const wingRuinGroups = new Map<VillageFacilityId, THREE.Group>();
  const builtGroups = new Map<VillageFacilityId, THREE.Group>();

  for (const w of wingSpecs) {
    const ruinWrapper = new THREE.Group();
    const ruinStatic = new THREE.Group();
    const rParent = new THREE.Object3D();
    rParent.position.set(w.cx, plateauY, w.cz);
    rParent.rotation.set(0, w.rotY, 0);
    rParent.updateMatrix();
    const addRBox = (mat: THREE.Material, sx: number, sy: number, sz: number, lx: number, ly: number, lz: number, rx = 0, ry = 0, rz = 0) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      scaleBoxUVs(geo, sx, sy, sz, 0.32);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(lx, ly, lz);
      m.rotation.set(rx, ry, rz);
      m.applyMatrix4(rParent.matrix);
      ruinStatic.add(m);
    };
    addRBox(mossyFootingMat, 5.6, 0.08, 5.0, 0, 0.01, 0);
    for (const [bx, by, bz, sx, sy, sz, rx, ry, rz] of [
      [-2.15, 0.45, -1.65, 1.35, 0.85, 0.90, 0.08, 0.35, -0.06],
      [2.05, 0.42, 1.35, 1.25, 0.78, 0.85, -0.09, -0.62, 0.05],
      [-1.35, 0.36, 1.85, 1.05, 0.62, 0.75, 0.06, 0.95, -0.08],
    ] as const) {
      addRBox(fortTrimStoneMat, sx, sy, sz, bx, by, bz, rx, ry, rz);
    }
    if (w.id === 'apothecary') {
      // Fallen weathered shelf boards & broken timber framing on Apothecary ruin
      addRBox(fortWoodMat, 2.35, 0.16, 0.22, -0.45, 0.38, 0.25, 0.18, 0.55, 0.32);
      addRBox(fortWoodMat, 2.15, 0.16, 0.20, 0.95, 0.32, -0.45, -0.22, -0.68, -0.26);
    }
    const ruinModelSrc = w.id === 'blacksmith' ? assets.ruinSmithy56 : assets.ruinApothecary56;
    if (ruinModelSrc) {
      const rm = ruinModelSrc.clone();
      prepareMatteMaterials(rm, fogUniforms, { tintHex: 0xbeb6ab, tintStrength: 0.28, envMapIntensity: 0.28, castShadow: false, receiveShadow: true });
      rm.position.set(w.cx, plateauY + 0.02, w.cz);
      rm.rotation.set(0, w.rotY + (w.id === 'blacksmith' ? 0.35 : -0.25), 0);
      rm.scale.setScalar(w.id === 'blacksmith' ? 1.22 : 1.18);
      ruinWrapper.add(rm);
    } else {
      addRBox(fortStoneMat, 1.6, 2.1, 0.75, -1.5, 1.05, -1.5, 0, 0.2, 0);
      addRBox(fortStoneMat, 0.75, 1.8, 1.9, 1.5, 0.9, -1.1, 0, -0.1, 0);
    }
    ruinWrapper.add(mergeStaticByMaterial(ruinStatic, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true }));
    group.add(ruinWrapper);
    wingRuinGroups.set(w.id, ruinWrapper);

    const builtGroup = new THREE.Group();
    if (hasHouseVars && assets.houseVars) {
      const srcVar = assets.houseVars[w.id === 'blacksmith' ? 0 : 2];
      const wingCopy = srcVar.clone();
      prepareMatteMaterials(wingCopy, fogUniforms, { envMapIntensity: 0.30, castShadow: true, receiveShadow: true });
      wingCopy.position.set(w.cx, plateauY, w.cz);
      wingCopy.rotation.set(0, w.rotY, 0);
      wingCopy.scale.set(1.04, 1.06, 1.24);
      builtGroup.add(wingCopy);
    } else {
      const builtStatic = new THREE.Group();
      const bD1: THREE.Matrix4[] = [];
      const bD2: THREE.Matrix4[] = [];
      const bWin: THREE.Matrix4[] = [];
      const bR6: THREE.Matrix4[] = [];
      const bGables: THREE.Matrix4[] = [];
      const bTints: number[] = [];
      appendHouseMerged(
        builtStatic,
        { cx: w.cx, cz: w.cz, wSegs: 2, dSegs: 3, rotY: w.rotY, roofTintHex: 0xdfd4c6, laneTarget: [400, 1020] },
        0,
        bD1,
        bD2,
        bWin,
        bR6,
        bGables,
        bTints
      );
      builtGroup.add(mergeStaticByMaterial(builtStatic, fogUniforms, { castShadow: true, receiveShadow: true, frustumCulled: true }));
      if (bD1.length > 0 && assets.door1Tex) {
        const bd1Mat = applyFogOfWar(
          new THREE.MeshStandardMaterial({ map: assets.door1Tex, alphaTest: 0.45, roughness: 0.86, metalness: 0.08, envMapIntensity: 0.32, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
          fogUniforms
        );
        const bd1Inst = new THREE.InstancedMesh(doorGeo, bd1Mat, bD1.length);
        for (let i = 0; i < bD1.length; i++) bd1Inst.setMatrixAt(i, bD1[i]);
        bd1Inst.instanceMatrix.needsUpdate = true;
        builtGroup.add(bd1Inst);
      }
      if (bD2.length > 0 && assets.door2Tex) {
        const bd2Mat = applyFogOfWar(
          new THREE.MeshStandardMaterial({ map: assets.door2Tex, alphaTest: 0.45, roughness: 0.86, metalness: 0.08, envMapIntensity: 0.32, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
          fogUniforms
        );
        const bd2Inst = new THREE.InstancedMesh(doorGeo, bd2Mat, bD2.length);
        for (let i = 0; i < bD2.length; i++) bd2Inst.setMatrixAt(i, bD2[i]);
        bd2Inst.instanceMatrix.needsUpdate = true;
        builtGroup.add(bd2Inst);
      }
      if (bWin.length > 0 && assets.windowDayTex) {
        const bwInst = new THREE.InstancedMesh(windowGeo, windowSharedMat, bWin.length);
        for (let i = 0; i < bWin.length; i++) bwInst.setMatrixAt(i, bWin[i]);
        bwInst.instanceMatrix.needsUpdate = true;
        assignWindowEmissiveColors(bwInst, bWin.length, w.cx * 0.3);
        builtGroup.add(bwInst);
      }
      for (const inst of createInstancedAsset(remasteredRoof4x6, bR6, fogUniforms, {
        instanceColors: bTints,
        castShadow: true,
        receiveShadow: true,
      })) {
        builtGroup.add(inst);
      }
      if (bGables.length > 0) {
        const bgInst = new THREE.InstancedMesh(gableGeo, gablePlasterMat, bGables.length);
        for (let i = 0; i < bGables.length; i++) bgInst.setMatrixAt(i, bGables[i]);
        bgInst.instanceMatrix.needsUpdate = true;
        bgInst.castShadow = true;
        bgInst.receiveShadow = true;
        builtGroup.add(bgInst);
      }
    }
    builtGroup.visible = false;
    group.add(builtGroup);
    builtGroups.set(w.id, builtGroup);
  }

  const makeSlot = (id: VillageFacilityId): VillageSlotHandle => {
    const handle: VillageSlotHandle = {
      id,
      stage: 'ruin',
      setStage: (next) => {
        handle.stage = next;
        const built = next !== 'ruin';
        const bg = builtGroups.get(id);
        if (bg) {
          bg.visible = built;
          bg.scale.setScalar(next === 'lv2' ? 1.06 : 1.0);
        }
        const rg = wingRuinGroups.get(id);
        if (rg) rg.visible = !built;
      },
    };
    handle.setStage('ruin');
    return handle;
  };

  const blacksmithSlot = makeSlot('blacksmith');
  const apothecarySlot = makeSlot('apothecary');
  const stablesSlot: VillageSlotHandle = {
    id: 'stables',
    stage: 'ruin',
    setStage: (next) => {
      stablesSlot.stage = next;
    },
  };
  const wallSlot: VillageSlotHandle = {
    id: 'wall',
    stage: 'ruin',
    setStage: (next) => {
      wallSlot.stage = next;
    },
  };

  // Blacksmith Forge Ruin & Glowing Hearth Ember (active day & night)
  const forgePos = new THREE.Vector3(BLACKSMITH_FORGE_POS.x, plateauY + 1.25, BLACKSMITH_FORGE_POS.z);
  lightAnchors.push({ pos: forgePos, color: 0xff7b28, intensity: 4.8, distance: 18, nightOnly: false });
  firePositions.push(forgePos);
  const smithyEmber = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.78, 6), new THREE.MeshBasicMaterial({ color: 0xff822e }));
  smithyEmber.position.set(forgePos.x, plateauY + 0.62, forgePos.z);
  group.add(smithyEmber);
  flameMeshes.push(smithyEmber);

  // Apothecary Hearth Anchor (glow mesh merged into fortStatic above)

  // 5. Authored 4-Zone Forecourt, Cohesive Plaza Market District & Ruin/Stable Yards (Weathered Canvas + Trim-Sheet Merging)
  const heroClutterGroup = new THREE.Group();
  const smallClutterGroup = new THREE.Group();
  const crimsonBannerMat = new THREE.MeshStandardMaterial({
    color: 0x7c2620,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.28,
    side: THREE.DoubleSide,
  });
  const sharedClutterMatCache = new Map<string, THREE.Material>();
  const weatheredCanvasMat = new THREE.MeshStandardMaterial({
    color: 0x9b8c74,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  let cachedDarkOakRackMat: THREE.Material | null = null;
  const canonicalizeClutterMaterials = (obj: THREE.Object3D, mode: 'default' | 'banner' | 'stall' | 'rack' = 'default'): void => {
    obj.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const remapOne = (orig: THREE.Material): THREE.Material => {
        const key = (orig.name || orig.uuid).toLowerCase().trim();
        if (mode === 'banner' && !key.includes('metal') && !key.includes('iron') && !key.includes('wood') && !key.includes('furniture')) {
          return crimsonBannerMat;
        }
        if (mode === 'stall' && (key.includes('banner') || key.includes('fabric') || key.includes('cloth') || key.includes('canvas'))) {
          return weatheredCanvasMat;
        }
        if (mode === 'rack' && (key.includes('furniture') || key.includes('wood') || key.includes('props'))) {
          if (!cachedDarkOakRackMat) {
            const rMat = orig.clone();
            if (rMat instanceof THREE.MeshStandardMaterial) {
              rMat.color.setHex(0x8a745c);
              rMat.roughness = 0.92;
              rMat.metalness = 0.0;
              rMat.envMapIntensity = 0.24;
            }
            cachedDarkOakRackMat = rMat;
          }
          return cachedDarkOakRackMat;
        }
        const existing = sharedClutterMatCache.get(key);
        if (existing) return existing;
        sharedClutterMatCache.set(key, orig);
        return orig;
      };
      m.material = Array.isArray(m.material) ? m.material.map(remapOne) : remapOne(m.material);
    });
  };
  const placeHeroProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry = 0, sc = 1, mode: 'default' | 'stall' | 'rack' = 'default') => {
    const c = src.clone();
    canonicalizeClutterMaterials(c, mode);
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    heroClutterGroup.add(c);
  };
  const placeSmallProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry = 0, sc = 1, mode: 'default' | 'banner' = 'default') => {
    const c = src.clone();
    canonicalizeClutterMaterials(c, mode);
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    smallClutterGroup.add(c);
  };
  const placeMatteClusterProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry: number, sc: number, hex: number) => {
    const c = src.clone();
    const sharedMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.90, metalness: 0.04 });
    c.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = sharedMat;
    });
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    smallClutterGroup.add(c);
  };

  // Zone A: Gatehouse Crimson Heraldic Banners mounted flush on Flanking Gate Towers, Outer Stake Defenses, & Wall Lanterns
  const gateBannerSrc = assets.fpBannerWall ?? assets.bannerGate;
  if (gateBannerSrc) {
    placeSmallProp(gateBannerSrc, GATE_POS.x - 7.0, plateauY + 4.1, ASHENFORD_BOUNDS.minZ - 2.68, Math.PI, 1.0, 'banner');
    placeSmallProp(gateBannerSrc, GATE_POS.x + 7.0, plateauY + 4.1, ASHENFORD_BOUNDS.minZ - 2.68, Math.PI, 1.0, 'banner');
    placeSmallProp(gateBannerSrc, GATE_POS.x - 7.0, plateauY + 4.1, ASHENFORD_BOUNDS.minZ + 2.68, 0, 1.0, 'banner');
    placeSmallProp(gateBannerSrc, GATE_POS.x + 7.0, plateauY + 4.1, ASHENFORD_BOUNDS.minZ + 2.68, 0, 1.0, 'banner');
  }
  if (assets.mdStakesRow) {
    for (const sx of [383.5, 386.8, 390.0, 410.0, 413.2, 416.5]) {
      placeHeroProp(assets.mdStakesRow, sx, plateauY - 0.14, ASHENFORD_BOUNDS.minZ - 3.35, Math.PI, 1.05);
    }
  }
  if (assets.fpLanternWall) {
    placeSmallProp(assets.fpLanternWall, GATE_POS.x - 4.75, plateauY + 2.55, ASHENFORD_BOUNDS.minZ + 2.55, 0, 1.0);
    placeSmallProp(assets.fpLanternWall, GATE_POS.x + 4.75, plateauY + 2.55, ASHENFORD_BOUNDS.minZ + 2.55, 0, 1.0);
  }

  // Zone B & C Shared Asset Refs
  const stallSrc = assets.fpStall ?? assets.villageStall;
  const stallCartSrc = assets.fpStallCart ?? assets.villageStall;
  const barrelSrc = assets.fpBarrel ?? assets.barrelCluster ?? assets.villageBarrel;
  const barrelHolderSrc = assets.fpBarrelHolder ?? barrelSrc;
  const crateSrc = assets.fpCrateWood ?? assets.crateCluster ?? assets.crate;
  const bagSrc = assets.fpBag ?? assets.sackProp ?? assets.crate;
  const cartSrc = assets.cartWood ?? assets.wagon;
  const rackSrc = assets.fpWeaponStand ?? assets.weaponRack55 ?? assets.propWeaponRack;

  // Zone B: Asymmetric Left Forecourt Supply & Market Yard (weathered beige-brown canvas + tight barrel/crate/sack cluster, door clear!)
  placeHeroProp(stallSrc, 390.8, plateauY, 987.4, 0.18, 1.0, 'stall');
  placeHeroProp(stallCartSrc, 391.4, plateauY, 991.6, 1.42, 1.0, 'stall');
  placeHeroProp(cartSrc, 388.4, plateauY, 995.2, 0.56, 0.94);
  if (assets.fpCrateApple) placeSmallProp(assets.fpCrateApple, 390.7, plateauY + 0.72, 987.5, 0.18, 1.0);
  if (assets.fpCrateCarrot) placeSmallProp(assets.fpCrateCarrot, 391.6, plateauY, 989.1, 0.45, 1.08);
  if (assets.fpBarrelApples) placeSmallProp(assets.fpBarrelApples, 392.8, plateauY, 988.4, -0.3, 1.0);
  placeSmallProp(barrelHolderSrc, 389.6, plateauY, 993.6, 0.25, 1.0);
  placeSmallProp(barrelSrc, 391.2, plateauY, 994.8, 0.1, 1.0);
  placeSmallProp(crateSrc, 391.9, plateauY, 995.8, 0.35, 1.0);
  placeSmallProp(crateSrc, 392.7, plateauY, 995.0, -0.22, 0.88);
  placeSmallProp(bagSrc, 390.4, plateauY, 996.0, 0.4, 1.05);
  placeSmallProp(bagSrc, 389.7, plateauY, 996.4, -0.6, 1.0);
  if (assets.fpBucketWood) placeSmallProp(assets.fpBucketWood, 392.6, plateauY, 990.5, 0.4, 1.0);
  placeHeroProp(rackSrc, GATE_POS.x - 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.6, 0.28, 1.0, 'rack');
  const marketLanternPos = new THREE.Vector3(391.4, plateauY + 2.35, 989.8);
  lightAnchors.push({ pos: marketLanternPos, color: 0xffa64a, intensity: 4.8, distance: 19, nightOnly: true });
  lightAnchors.push({ pos: new THREE.Vector3(388.2, plateauY + 2.1, 992.8), color: 0xffa042, intensity: 3.8, distance: 16, nightOnly: true });
  if (assets.fpLanternWall) {
    placeSmallProp(assets.fpLanternWall, 390.8, plateauY + 1.95, 987.8, 0, 1.0);
  }

  // Zone C: Asymmetric Right Forecourt Garrison Armory & Forge Work Area (under 4-post timber shelter: anvil, hearth, racks, crates, dummy)
  const anvilSrc = assets.fpAnvilLog ?? assets.propAnvil;
  const whetSrc = assets.fpWhetstone ?? assets.propGrindstone;
  const benchSrc = assets.fpWorkbench ?? assets.crate;
  placeSmallProp(anvilSrc, 409.5, plateauY, 988.7, 0.42, 1.0);
  placeSmallProp(whetSrc, 410.8, plateauY, 990.4, -0.38, 1.0);
  placeSmallProp(benchSrc, 412.2, plateauY, 987.8, -1.52, 1.0);
  placeHeroProp(rackSrc, 406.8, plateauY, 991.4, -Math.PI * 0.46, 1.0, 'rack');
  placeHeroProp(rackSrc, 407.1, plateauY, 993.8, -Math.PI * 0.48, 1.0, 'rack');
  placeHeroProp(rackSrc, GATE_POS.x + 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.6, -0.25, 1.0, 'rack');
  if (assets.fpDummy) {
    placeSmallProp(assets.fpDummy, 409.0, plateauY, 995.3, -0.5, 1.0);
  }
  placeSmallProp(barrelSrc, 412.6, plateauY, 992.4, 0.2, 1.0);
  placeSmallProp(crateSrc, 411.9, plateauY, 994.3, 0.65, 1.0);
  placeSmallProp(crateSrc, 411.1, plateauY, 995.1, -0.2, 0.90);
  if (assets.fpBucketWood) placeSmallProp(assets.fpBucketWood, 408.7, plateauY, 988.3, -0.3, 1.0);
  if (assets.fpLanternWall) {
    placeSmallProp(assets.fpLanternWall, 410.5, plateauY + 1.95, 987.9, -Math.PI * 0.5, 1.0);
  }

  // Cohesive Plaza Market District (consolidated NW/W & N plaza flanks with weathered canvas + supply clusters)
  for (const [mx, mz, ry, sc] of [
    [388.4, 1007.8, 0.42, 1.0],
    [392.2, 1009.4, -0.28, 0.98],
    [389.8, 1017.6, -1.35, 0.98],
    [409.2, 1007.6, -0.52, 0.98],
  ] as const) {
    placeHeroProp(stallSrc, mx, plateauY, mz, ry, sc, 'stall');
  }
  placeHeroProp(stallCartSrc, 391.8, plateauY, 1013.6, 1.48, 0.96, 'stall');
  placeHeroProp(cartSrc, 410.2, plateauY, 1011.2, 0.72, 0.94);
  placeHeroProp(cartSrc, 391.4, plateauY, 1022.4, -0.58, 0.90);
  if (assets.fpCrateApple) placeSmallProp(assets.fpCrateApple, 389.6, plateauY, 1008.4, 0.35, 1.0);
  if (assets.fpBarrelApples) placeSmallProp(assets.fpBarrelApples, 408.6, plateauY, 1008.6, -0.2, 1.0);
  if (assets.fpCrateCarrot) placeSmallProp(assets.fpCrateCarrot, 392.4, plateauY, 1010.8, 0.6, 1.0);
  if (assets.fpBench) {
    placeSmallProp(assets.fpBench, WELL_POS.x - 3.6, plateauY, WELL_POS.z - 0.6, Math.PI * 0.5, 1.0);
    placeSmallProp(assets.fpBench, WELL_POS.x + 3.6, plateauY, WELL_POS.z + 0.8, Math.PI * 0.5, 1.0);
  }
  if (assets.fpBucketWood) {
    placeSmallProp(assets.fpBucketWood, WELL_POS.x - 1.8, plateauY + 0.14, WELL_POS.z + 1.4, 0.2, 1.0);
  }
  placeSmallProp(barrelHolderSrc, 390.6, plateauY, 1019.6, 0.25, 0.96);
  placeSmallProp(crateSrc, 389.2, plateauY, 1019.0, 0.72, 1.0);
  placeSmallProp(barrelSrc, 391.6, plateauY, 1016.2, -0.4, 0.96);
  placeSmallProp(bagSrc, 390.2, plateauY, 1016.4, 0.95, 1.05);
  placeSmallProp(crateSrc, 410.8, plateauY, 1008.8, -0.55, 1.0);
  placeSmallProp(bagSrc, 408.9, plateauY, 1009.4, 0.22, 1.05);
  placeSmallProp(crateSrc, 409.4, plateauY, 1018.8, -0.22, 0.98);
  placeSmallProp(bagSrc, 410.4, plateauY, 1018.1, 0.65, 1.02);
  lightAnchors.push({ pos: new THREE.Vector3(391.2, plateauY + 2.2, 1010.8), color: 0xffa64a, intensity: 4.4, distance: 18, nightOnly: true });

  // Blacksmith Ruin Foreground Debris & Tools (436, 1003)
  placeSmallProp(anvilSrc, smithyFac.cx - 1.8, plateauY, smithyFac.cz + 1.9, 0.6, 1.0);
  placeSmallProp(whetSrc, smithyFac.cx - 2.6, plateauY, smithyFac.cz - 0.5, 0.35, 1.0);
  placeSmallProp(benchSrc, smithyFac.cx - 2.2, plateauY, smithyFac.cz - 2.4, 0.2, 1.0);
  placeSmallProp(barrelSrc, 434.8, plateauY, 1005.2, -0.6, 0.95);
  if (assets.fpBucketWood) placeSmallProp(assets.fpBucketWood, 435.8, plateauY, 1001.2, 0.2, 1.0);

  // Apothecary Ruin Debris & Alchemy Props
  const cauldronSrc = assets.fpCauldron ?? assets.propCauldron;
  placeSmallProp(cauldronSrc, apothFac.cx + 2.0, plateauY, apothFac.cz - 0.5, 0.2, 1.05);
  placeSmallProp(crateSrc, apothFac.cx + 2.3, plateauY, apothFac.cz - 1.8, 0.48, 0.96);
  placeSmallProp(bagSrc, apothFac.cx + 1.3, plateauY, apothFac.cz + 1.7, 0.6, 1.02);
  placeSmallProp(barrelSrc, apothFac.cx + 2.6, plateauY, apothFac.cz + 0.9, -0.3, 0.95);

  // Full Functioning SE Stables Yard (5 hay bales, 2 troughs, barrels/sacks under shelter) & NE Exterior Paddock
  placeMatteClusterProp(assets.propHayBale, 436.8, plateauY, 1020.4, 0.35, 1.15, 0x9c8652);
  placeMatteClusterProp(assets.propHayBale, 438.2, plateauY, 1020.6, -0.25, 1.08, 0x9c8652);
  placeMatteClusterProp(assets.propHayBale, 440.6, plateauY, 1020.2, 0.15, 1.12, 0x9c8652);
  placeMatteClusterProp(assets.propHayBale, 426.4, plateauY, 1020.2, 0.5, 1.08, 0x9c8652);
  placeMatteClusterProp(assets.propHayBale, 427.6, plateauY, 1027.8, -0.4, 1.10, 0x9c8652);
  placeMatteClusterProp(assets.propWaterTrough, 431.2, plateauY, 1027.8, 0.08, 1.22, 0x5b4632);
  placeMatteClusterProp(assets.propWaterTrough, 428.0, plateauY, 1020.2, -0.1, 1.15, 0x5b4632);
  placeSmallProp(bagSrc, 434.8, plateauY, 1020.3, 0.2, 1.05);
  placeSmallProp(barrelSrc, 426.2, plateauY, 1027.4, 0.3, 0.96);
  placeSmallProp(crateSrc, 389.6, plateauY, 1031.2, 0.24, 0.96);
  placeMatteClusterProp(assets.propHayBale, 418.2, plateauY - 0.10, 974.4, 0.4, 1.05, 0x9c8652);
  placeMatteClusterProp(assets.propWaterTrough, 423.4, plateauY - 0.10, 972.8, 0.0, 1.15, 0x5b4632);

  const heroClutterMerged = mergeStaticByMaterial(heroClutterGroup, fogUniforms, { castShadow: true, receiveShadow: true, frustumCulled: true });
  const smallClutterMerged = mergeStaticByMaterial(smallClutterGroup, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true });
  group.add(heroClutterMerged);
  group.add(smallClutterMerged);

  // Rising Blacksmith Chimney Smoke Wisps (+1 draw call, subtle soft grey smoke)
  const smokeCount = 24;
  const smokeOffsets = new Float32Array(smokeCount * 3);
  const smokePhases = new Float32Array(smokeCount);
  for (let i = 0; i < smokeCount; i++) {
    const h = i / smokeCount;
    smokeOffsets[i * 3] = (Math.sin(i * 3.7) * 0.22);
    smokeOffsets[i * 3 + 1] = h * 5.2;
    smokeOffsets[i * 3 + 2] = (Math.cos(i * 2.9) * 0.22);
    smokePhases[i] = h;
  }
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokeOffsets, 3));
  smokeGeo.setAttribute('aPhase', new THREE.BufferAttribute(smokePhases, 1));
  const smokeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector3(BLACKSMITH_FORGE_POS.x + 0.85, plateauY + 4.7, BLACKSMITH_FORGE_POS.z) },
    },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      uniform vec3 uOrigin;
      varying float vAlpha;
      void main() {
        float life = fract(aPhase + uTime * 0.18);
        vec3 p = uOrigin + vec3(
          position.x + sin(life * 5.0 + aPhase * 6.28) * 0.35 + life * 0.6,
          life * 5.4,
          position.z + cos(life * 4.2 + aPhase * 6.28) * 0.28 - life * 0.35
        );
        vAlpha = sin(life * 3.14159) * 0.36;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((7.0 + life * 13.0) * (140.0 / max(10.0, -mv.z)), 2.5, 22.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 12.0) * smoothstep(0.25, 0.12, r2);
        gl_FragColor = vec4(0.52, 0.54, 0.58, soft * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const smokePts = new THREE.Points(smokeGeo, smokeMat);
  smokePts.frustumCulled = false;
  group.add(smokePts);
  const updateSmoke = (dt: number): void => {
    smokeMat.uniforms.uTime.value += dt;
  };
  const setGfxQuality = (gfx: 'high' | 'low'): void => {
    const isHigh = gfx === 'high';
    heroClutterMerged.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) m.castShadow = isHigh;
    });
    smallClutterMerged.visible = isHigh;
    smokePts.visible = isHigh;
  };

  // 7. 7 Garrison Courtyard Shade Trees (asymmetric sizes & varied mossy/olive tints)
  const shadeTreeMats: THREE.Matrix4[] = [];
  const shadeTreeColors = [0x688446, 0x5b783c, 0x728c4b, 0x546e38, 0x6c8642, 0x5e7c44, 0x768e50];
  for (const [tx, tz, sc, ry, yOff] of [
    [355.4, 994.8, 0.92, 0.3, -0.10],
    [380.2, 998.5, 0.74, 1.45, -0.06],
    [417.0, 1001.5, 0.82, 2.35, -0.12],
    [444.2, 996.4, 0.96, 0.85, -0.14],
    [357.8, 1033.4, 0.80, 1.95, -0.08],
    [405.6, 1028.4, 0.76, 2.95, -0.10],
    [443.1, 1031.8, 0.88, 0.42, -0.12],
    [373.5, 1018.8, 0.76, 1.15, -0.08],
    [423.2, 1011.2, 0.72, 2.55, -0.08],
    [397.5, 1032.8, 0.74, 0.65, -0.08],
  ]) {
    dummy.position.set(tx, plateauY + yOff, tz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    shadeTreeMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.shadeTree, shadeTreeMats, fogUniforms, {
    instanceColors: shadeTreeColors,
    tintStrength: 0.28,
    windUniforms,
    windAmp: 0.06,
    windFreq: 1.35,
    castShadow: false,
    receiveShadow: false,
  })) {
    group.add(inst);
  }

  // Stables Livestock Pen: 3 distinct animated Horses (Bay, Chestnut, Dark Brown)
  const horseVariants = [
    { x: 431.4, z: 1025.6, ry: 0.55, sc: 0.41, tintHex: 0x8c5634, tintStrength: 0.28 },
    { x: 435.0, z: 1022.4, ry: -2.25, sc: 0.39, tintHex: 0xa6643a, tintStrength: 0.25 },
    { x: 439.2, z: 1023.4, ry: -1.15, sc: 0.40, tintHex: 0x4d3528, tintStrength: 0.32 },
  ] as const;
  horseVariants.forEach((hv, idx) => {
    const model = cloneSkinned(assets.horseGltf.scene);
    prepareMatteMaterials(model, fogUniforms, {
      tintHex: hv.tintHex,
      tintStrength: hv.tintStrength,
      envMapIntensity: 1.85,
      castShadow: false,
      receiveShadow: false,
    });
    model.position.set(hv.x, plateauY, hv.z);
    model.rotation.y = hv.ry;
    model.scale.setScalar(hv.sc);
    group.add(model);
    const clip = assets.horseGltf.animations.find((c) => c.name === 'Idle') ?? assets.horseGltf.animations[0];
    if (clip) {
      const mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(clip);
      action.time = idx * 0.9;
      action.play();
      livestockUnits.push({ root: model, mixer });
    }
  });

  const facilityAnchors: FacilityAnchor[] = ASHENFORD_FACILITIES.map((f) => ({
    id: f.id,
    badgeText: f.badgeText,
    pos: new THREE.Vector3(f.cx, plateauY + f.badgeYOffset, f.cz),
  }));

  return {
    group,
    slots: {
      blacksmith: blacksmithSlot,
      apothecary: apothecarySlot,
      stables: stablesSlot,
      wall: wallSlot,
    },
    lightAnchors,
    firePositions,
    flameMeshes,
    livestockUnits,
    facilityAnchors,
    updateWindowLighting,
    updateSmoke,
    setGfxQuality,
  };
}
