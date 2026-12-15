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
  houseVars?: THREE.Object3D[];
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

  // 1 & 2. Seamless Modular Weathered Grey Stone Fortress Perimeter, 4 Corner Towers & North Gatehouse + Raised Portcullis
  const fortStoneMat = new THREE.MeshStandardMaterial({
    map: assets.stoneAlbedo ?? null,
    normalMap: assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.78, 0.78),
    color: 0xd0d4da,
    roughness: 0.90,
    metalness: 0.05,
    envMapIntensity: 0.28,
  });
  const fortTrimStoneMat = fortStoneMat;
  const fortCobbleMat = fortStoneMat;
  const housePlasterMat = new THREE.MeshStandardMaterial({
    map: assets.plasterAlbedo ?? null,
    normalMap: assets.plasterNor ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xebe3d5,
    roughness: 0.91,
    metalness: 0.04,
    envMapIntensity: 0.32,
  });
  const fortWoodMat = new THREE.MeshStandardMaterial({
    map: assets.woodAlbedo ?? null,
    normalMap: assets.woodNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: assets.woodRough ?? null,
    color: assets.woodAlbedo ? 0x7a6550 : 0x4b3421,
    roughness: 0.90,
    metalness: 0.04,
    envMapIntensity: 0.28,
  });
  const fortRoofMat = new THREE.MeshStandardMaterial({
    map: assets.roofAlbedo ?? null,
    normalMap: assets.roofNor ?? null,
    color: 0x454b52,
    roughness: 0.89,
    metalness: 0.05,
    envMapIntensity: 0.28,
    side: THREE.DoubleSide,
  });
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
  const catwalkY = plateauY + 3.42;

  const buildCurtainWall = (cx: number, cz: number, len: number, alongZ: boolean, innerSign: number) => {
    const sx = alongZ ? wallT : len;
    const sz = alongZ ? len : wallT;
    addBox(fortStoneMat, sx, wallH, sz, cx, wallCenterY, cz);
    // Stone coping ledge + parapet merlons along outer rim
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
    // Inner timber wall-walk plank shelf
    const walkOff = (wallT * 0.5 + 0.45) * innerSign;
    addBox(
      fortWoodMat,
      alongZ ? 1.15 : len - 1.5,
      0.22,
      alongZ ? len - 1.5 : 1.15,
      alongZ ? cx + walkOff : cx,
      catwalkY,
      alongZ ? cz : cz + walkOff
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

  const buildStoneTower = (tx: number, tz: number, width: number, depth: number, height: number, lanternFaceSignZ: number) => {
    const baseCenterY = plateauY - 0.35 + height * 0.5;
    // Plinth skirt
    addBox(fortTrimStoneMat, width + 0.75, 1.35, depth + 0.75, tx, plateauY - 0.35 + 0.65, tz);
    // Main shaft
    addBox(fortStoneMat, width, height, depth, tx, baseCenterY, tz);
    // Corbelled parapet crown
    const crownY = plateauY - 0.35 + height + 0.45;
    addBox(fortTrimStoneMat, width + 0.85, 0.92, depth + 0.85, tx, crownY, tz);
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

  // 4 Corner Towers (overlapping curtain walls cleanly — ZERO gaps)
  buildStoneTower(ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, 5.8, 5.8, 7.8, -1);
  buildStoneTower(ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, 5.8, 5.8, 7.8, -1);
  buildStoneTower(ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, 5.8, 5.8, 7.8, 1);
  buildStoneTower(ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, 5.8, 5.8, 7.8, 1);

  // 2 Flanking North Gate Towers (leaving 9.8m wide corridor: x = 395.1 .. 404.9)
  buildStoneTower(GATE_POS.x - 7.0, ASHENFORD_BOUNDS.minZ, 4.2, 4.8, 8.2, -1);
  buildStoneTower(GATE_POS.x + 7.0, ASHENFORD_BOUNDS.minZ, 4.2, 4.8, 8.2, -1);

  // Arched Stone Gatehouse Span + Raised Iron Portcullis (clear opening >= 4.75m underneath!)
  addBox(fortStoneMat, 10.6, 1.85, 3.4, GATE_POS.x, plateauY + 5.75, ASHENFORD_BOUNDS.minZ);
  addBox(fortTrimStoneMat, 11.0, 0.35, 3.8, GATE_POS.x, plateauY + 6.75, ASHENFORD_BOUNDS.minZ);
  addBox(fortWoodMat, 10.2, 0.34, 3.7, GATE_POS.x, plateauY + 4.78, ASHENFORD_BOUNDS.minZ);
  for (const gx of [-4.4, -3.3, -2.2, -1.1, 0, 1.1, 2.2, 3.3, 4.4]) {
    addBox(fortIronMat, 0.13, 1.35, 0.13, GATE_POS.x + gx, plateauY + 4.22, ASHENFORD_BOUNDS.minZ - 0.9);
  }
  addBox(fortIronMat, 9.6, 0.15, 0.18, GATE_POS.x, plateauY + 3.85, ASHENFORD_BOUNDS.minZ - 0.9);
  addBox(fortIronMat, 9.6, 0.15, 0.18, GATE_POS.x, plateauY + 4.55, ASHENFORD_BOUNDS.minZ - 0.9);

  // Modular PBR Center Stone Well at WELL_POS (replaces open broken ruin well)
  addCyl(fortCobbleMat, 2.55, 2.75, 0.18, 16, WELL_POS.x, plateauY + 0.06, WELL_POS.z, 0.42);
  addCyl(fortStoneMat, 1.38, 1.46, 1.05, 14, WELL_POS.x, plateauY + 0.56, WELL_POS.z, 0.48);
  addCyl(fortTrimStoneMat, 1.50, 1.48, 0.20, 14, WELL_POS.x, plateauY + 1.08, WELL_POS.z, 0.48);
  addCyl(wellWaterMat, 1.14, 1.14, 0.10, 14, WELL_POS.x, plateauY + 0.96, WELL_POS.z, 0.35);
  addBox(fortWoodMat, 0.20, 1.95, 0.20, WELL_POS.x - 1.24, plateauY + 1.98, WELL_POS.z);
  addBox(fortWoodMat, 0.20, 1.95, 0.20, WELL_POS.x + 1.24, plateauY + 1.98, WELL_POS.z);
  addBox(fortWoodMat, 2.75, 0.18, 0.22, WELL_POS.x, plateauY + 2.86, WELL_POS.z);
  addBox(fortIronMat, 1.45, 0.16, 0.16, WELL_POS.x, plateauY + 2.18, WELL_POS.z);
  addBox(fortRoofMat, 3.15, 0.14, 1.62, WELL_POS.x, plateauY + 3.22, WELL_POS.z + 0.62, 0, 0.58, 0, 0.35);
  addBox(fortRoofMat, 3.15, 0.14, 1.62, WELL_POS.x, plateauY + 3.22, WELL_POS.z - 0.62, 0, -0.58, 0, 0.35);

  // Cosmetic Horse Paddock & Gatehouse stone brazier; paddock & stables fences use instanced split-rail logs when loaded
  addBox(fortWoodMat, 1.65, 0.42, 0.65, 420.5, plateauY - 0.30, 973.2, 0.2);
  addCyl(fortTrimStoneMat, 0.45, 0.32, 0.55, 7, GATE_POS.x + 5.6, plateauY + 0.28, ASHENFORD_BOUNDS.minZ + 2.8, 0.35);

  const pen = { minX: 426, maxX: 442, minZ: 1020, maxZ: 1028 };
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

  // 6 Iron Courtyard Brazier Posts (pole + tripod + iron fire bowl; night flames & max-4 pooled PointLights)
  const brazierCoords: Array<[number, number]> = [
    [GATE_POS.x - 4.6, ASHENFORD_BOUNDS.minZ + 1.6],
    [GATE_POS.x + 4.6, ASHENFORD_BOUNDS.minZ + 1.6],
    [WELL_POS.x - 6.2, WELL_POS.z - 5.2],
    [WELL_POS.x + 6.4, WELL_POS.z + 5.0],
    [374.5, 1020.5],
    [424.5, 1018.5],
  ];
  const brazierFlames: THREE.Mesh[] = [];
  brazierCoords.forEach(([bx, bz], idx) => {
    addCyl(fortIronMat, 0.07, 0.11, 2.2, 7, bx, plateauY + 1.1, bz);
    addCyl(fortIronMat, 0.34, 0.16, 0.30, 8, bx, plateauY + 2.28, bz);
    addCyl(fortSlitMat, 0.22, 0.14, 0.14, 7, bx, plateauY + 2.40, bz);
    const bFlamePos = new THREE.Vector3(bx, plateauY + 2.55, bz);
    firePositions.push(bFlamePos);
    lightAnchors.push({ pos: bFlamePos, color: 0xff9b3b, intensity: 4.4, distance: 19, nightOnly: true });
    if (idx < 2) {
      const bFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.48, 6),
        new THREE.MeshBasicMaterial({ color: 0xff9436 })
      );
      bFlame.position.set(bx, plateauY + 2.52, bz);
      bFlame.visible = false;
      group.add(bFlame);
      flameMeshes.push(bFlame);
      brazierFlames.push(bFlame);
    }
  });
  // Merged glowing ember coal bed at Blacksmith Forge (0 extra draw calls)
  addCyl(fortSlitMat, 0.42, 0.48, 0.14, 8, BLACKSMITH_FORGE_POS.x, plateauY + 0.42, BLACKSMITH_FORGE_POS.z);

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

  const hasHouseVars = Boolean(assets.houseVars && assets.houseVars.length >= 4);
  if (hasHouseVars && assets.houseVars) {
    // Map roofs -> fortRoofMat (charcoal-slate) & timber -> fortWoodMat (Poly Haven wood PBR) and merge with fortStatic (<80dc)
    const canonicalMatMap = new Map<string, THREE.Material>();
    assets.houseVars[0].traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of list) {
        const key = (mat.name || mat.uuid).toLowerCase().trim();
        if (!canonicalMatMap.has(key)) {
          if (key.includes('roundtiles') || key.includes('roof')) {
            canonicalMatMap.set(key, fortRoofMat);
          } else if (key.includes('woodtrim')) {
            canonicalMatMap.set(key, fortWoodMat);
          } else {
            canonicalMatMap.set(key, mat);
          }
        }
      }
    });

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

      const houseClone = assets.houseVars![vIdx].clone();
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

      // Align night-glowing window quads onto Quaternius ground & 2nd-story window panes (rot+pos unscaled base matrix)
      hDummy.position.set(h.cx, plateauY, h.cz);
      hDummy.rotation.set(0, h.rotY, 0);
      hDummy.scale.set(1, 1, 1);
      hDummy.updateMatrix();
      const baseM = hDummy.matrix;
      const frontDoorLeft = vIdx % 2 === 1;
      const frontWinX = (frontDoorLeft ? 1.0 : -1.0) * sx;
      pushWin(baseM, frontWinX, 1.56 * sy, 2.08 * sz, 0, 0.92 * sx, 0.90 * sy);
      pushWin(baseM, -1.0 * sx, 4.18 * sy, 2.12 * sz, 0, 0.92 * sx, 0.86 * sy);
      pushWin(baseM, 1.0 * sx, 1.56 * sy, -2.08 * sz, Math.PI, 0.92 * sx, 0.90 * sy);
      pushWin(baseM, 1.0 * sx, 4.18 * sy, -2.12 * sz, Math.PI, 0.92 * sx, 0.86 * sy);
      pushWin(baseM, -2.08 * sx, 1.56 * sy, -1.0 * sz, -Math.PI / 2, 0.92 * sz, 0.90 * sy);
      pushWin(baseM, -2.12 * sx, 4.18 * sy, 1.0 * sz, -Math.PI / 2, 0.92 * sz, 0.86 * sy);
      pushWin(baseM, 2.08 * sx, 1.56 * sy, 1.0 * sz, Math.PI / 2, 0.92 * sz, 0.90 * sy);
      pushWin(baseM, 2.12 * sx, 4.18 * sy, -1.0 * sz, Math.PI / 2, 0.92 * sz, 0.86 * sy);
    });
  } else {
    ASHENFORD_HOUSES.forEach((h, idx) => {
      appendHouseMerged(fortStatic, h, idx, door1Mats, door2Mats, windowMatsList, roof4x6Mats, gableMats, roofTints);
    });
  }

  // Split-rail timber fences around NE paddock, SE Stables pen & garrison house yards (+1 instanced draw call)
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
    };
    // Exterior NE Paddock
    pushFenceSpan(padMinX, padMinZ, padMaxX, padMinZ, plateauY - 0.10);
    pushFenceSpan(padMinX, padMaxZ, padMaxX, padMaxZ, plateauY - 0.10);
    pushFenceSpan(padMinX, padMinZ, padMinX, padMaxZ, plateauY - 0.10);
    pushFenceSpan(padMaxX, padMinZ, padMaxX, padMaxZ, plateauY - 0.10);
    // SE Stables Pen (West entry left open toward lane)
    pushFenceSpan(pen.minX, pen.minZ, pen.maxX, pen.minZ);
    pushFenceSpan(pen.minX, pen.maxZ, pen.maxX, pen.maxZ);
    pushFenceSpan(pen.maxX, pen.minZ, pen.maxX, pen.maxZ);
    // Garrison courtyard yard enclosures tucked behind house compounds (zero corridor blocking)
    pushFenceSpan(356.5, 995.5, 368.5, 995.5);
    pushFenceSpan(419.5, 995.0, 431.5, 995.0);
    pushFenceSpan(356.5, 1033.2, 369.0, 1033.2);
    pushFenceSpan(421.5, 1034.2, 433.5, 1034.2);

    for (const inst of createInstancedAsset(assets.fenceSplitRail, fenceMats, fogUniforms, {
      envMapIntensity: 0.28,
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
      if (h < 0.16) {
        // ~16% dark/unlit windows for natural lived-in variation
        winColor.setRGB(0.05, 0.05, 0.05);
      } else {
        const lum = 0.56 + h * 0.58; // 0.56..1.14 varied candle/hearth glow
        const warmShift = 0.85 + ((h * 7.3) % 1) * 0.25;
        winColor.setRGB(lum * warmShift, lum * 0.92, lum * 0.68);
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
    windowSharedMat.emissiveIntensity = isNightWin ? 0.68 + Math.min(1, (nightFactor - 0.32) / 0.68) * 1.45 : 0.0;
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
  const stablesFac = ASHENFORD_FACILITIES.find((f) => f.id === 'stables')!;
  const wingSpecs = [smithyFac, apothFac];

  const wingRuinGroups = new Map<VillageFacilityId, THREE.Group>();
  const builtGroups = new Map<VillageFacilityId, THREE.Group>();

  for (const w of wingSpecs) {
    const rStatic = new THREE.Group();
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
      rStatic.add(m);
    };
    addRBox(fortCobbleMat, 4.6, 0.16, 4.2, 0, 0.08, 0);
    for (const [bx, by, bz, sx, sy, sz, rx, ry, rz] of [
      [-1.75, 0.52, -1.35, 1.25, 0.92, 0.85, 0.08, 0.35, -0.06],
      [1.65, 0.46, 1.05, 1.15, 0.82, 0.80, -0.09, -0.62, 0.05],
      [-1.05, 0.36, 1.45, 0.95, 0.62, 0.75, 0.06, 0.95, -0.08],
      [1.70, 0.58, -1.40, 1.05, 1.02, 0.72, -0.08, 0.22, 0.10],
    ] as const) {
      addRBox(fortTrimStoneMat, sx, sy, sz, bx, by, bz, rx, ry, rz);
    }
    for (const [lx, ly, lz, rx, ry, rz] of [
      [-0.55, 0.42, 0.15, 0.18, 0.55, 0.34],
      [0.85, 0.36, -0.35, -0.22, -0.68, -0.26],
      [0.05, 0.24, -0.95, 0.08, 1.32, 0.12],
    ] as const) {
      addRBox(fortWoodMat, 2.35, 0.18, 0.20, lx, ly, lz, rx, ry, rz);
    }
    const ruinMerged = mergeStaticByMaterial(rStatic, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true });
    group.add(ruinMerged);
    wingRuinGroups.set(w.id, ruinMerged);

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

  // 5. Consolidated Courtyard Props (stalls, banners, carts, clusters merged cleanly for <75dc)
  const clutterPropsGroup = new THREE.Group();
  const placeClutterProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry = 0, sc = 1) => {
    const c = src.clone();
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    clutterPropsGroup.add(c);
  };
  const placeMatteClusterProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry: number, sc: number, hex: number) => {
    const c = src.clone();
    const sharedMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.90, metalness: 0.08 });
    c.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = sharedMat;
    });
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    clutterPropsGroup.add(c);
  };
  const sharedCanopyColor = 0x847660;
  const placeStallDarkened = (px: number, py: number, pz: number, ry: number, sc: number) => {
    const c = assets.villageStall.clone();
    c.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const mapped = mats.map((orig) => {
        if (!(orig instanceof THREE.MeshStandardMaterial)) return orig;
        const mn = (orig.name || '').toLowerCase();
        const isBrightCanopy =
          mn.includes('cloth') ||
          mn.includes('fabric') ||
          mn.includes('tent') ||
          mn.includes('canopy') ||
          (orig.color.r > 0.62 && orig.color.g > 0.62 && orig.color.b > 0.58);
        if (!isBrightCanopy) return orig;
        const cloned = orig.clone();
        cloned.color.setHex(sharedCanopyColor);
        cloned.roughness = 0.94;
        cloned.metalness = 0.02;
        cloned.envMapIntensity = 0.25;
        cloned.needsUpdate = true;
        return cloned;
      });
      m.material = Array.isArray(m.material) ? mapped : mapped[0];
    });
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    clutterPropsGroup.add(c);
  };

  // North Gate banners & market stalls / carts (banners & carts merged into ground clutter to keep <80dc)
  if (assets.bannerGate) {
    placeClutterProp(assets.bannerGate, GATE_POS.x - 5.2, plateauY, ASHENFORD_BOUNDS.minZ - 1.6, 0.12, 1.12);
    placeClutterProp(assets.bannerGate, GATE_POS.x + 5.2, plateauY, ASHENFORD_BOUNDS.minZ - 1.6, -0.12, 1.12);
    placeClutterProp(assets.bannerGate, GATE_POS.x - 4.8, plateauY, ASHENFORD_BOUNDS.minZ + 3.2, 0.35, 1.04);
    placeClutterProp(assets.bannerGate, GATE_POS.x + 4.8, plateauY, ASHENFORD_BOUNDS.minZ + 3.2, -0.35, 1.04);
  }
  for (const [mx, mz, ry, sc] of [
    [389.6, 1007.2, 0.36, 1.03],
    [410.8, 1009.4, -0.42, 0.96],
    [392.4, 1021.8, -0.14, 0.98],
    [408.2, 1018.8, 0.58, 1.04],
  ] as const) {
    placeStallDarkened(mx, plateauY, mz, ry, sc);
  }
  const barrelClusterSrc = assets.barrelCluster ?? assets.villageBarrel;
  const crateClusterSrc = assets.crateCluster ?? assets.crate;
  const cartSrc = assets.cartWood ?? assets.wagon;
  const sackSrc = assets.sackProp ?? assets.crate;
  placeClutterProp(cartSrc, 414.2, plateauY, 1005.8, 0.72, 0.92);
  placeClutterProp(cartSrc, 387.8, plateauY, 1032.4, -0.58, 0.88);

  // Ground Clutter Clusters (small props batched into 1 nomap_vcol bucket via placeMatteClusterProp)
  const rackSrc = assets.weaponRack55 ?? assets.propWeaponRack;
  placeMatteClusterProp(rackSrc, GATE_POS.x - 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.5, 0.28, 1.08, 0x4d3c2b);
  placeMatteClusterProp(rackSrc, GATE_POS.x + 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.6, -0.25, 1.05, 0x4d3c2b);

  // NW Market Stall Cluster
  placeClutterProp(crateClusterSrc, 388.2, plateauY, 1005.8, 0.42, 1.05);
  placeMatteClusterProp(sackSrc, 389.0, plateauY, 1008.7, 0.75, 1.15, 0x8c7a5b);
  placeMatteClusterProp(sackSrc, 389.6, plateauY, 1009.1, -0.45, 1.05, 0x8c7a5b);

  // NE Market Stall Cluster
  placeClutterProp(barrelClusterSrc, 412.6, plateauY, 1007.6, -0.35, 0.68);
  placeClutterProp(crateClusterSrc, 411.8, plateauY, 1010.8, -0.55, 1.0);
  placeMatteClusterProp(sackSrc, 409.6, plateauY, 1008.1, 0.22, 1.1, 0x8c7a5b);

  // SW Market Stall Cluster
  placeClutterProp(crateClusterSrc, 390.6, plateauY, 1023.4, 0.72, 1.08);
  placeClutterProp(barrelClusterSrc, 394.4, plateauY, 1020.4, -0.4, 0.60);
  placeMatteClusterProp(sackSrc, 391.5, plateauY, 1020.6, 0.95, 1.12, 0x8c7a5b);

  // SE Market Stall Cluster
  placeClutterProp(crateClusterSrc, 407.4, plateauY, 1020.4, -0.22, 0.98);
  placeMatteClusterProp(sackSrc, 409.0, plateauY, 1020.8, 0.65, 1.08, 0x8c7a5b);

  // Cluster 2: Blacksmith Forge Compound (Forge + Anvil + Barrel + Crate Cluster)
  placeClutterProp(assets.ruinForge, forgePos.x, plateauY, forgePos.z, -Math.PI / 2, 1.0);
  placeMatteClusterProp(assets.propAnvil, smithyFac.cx - 1.1, plateauY, smithyFac.cz + 1.8, 0.6, 1.1, 0x2e3238);
  placeClutterProp(barrelClusterSrc, 435.5, plateauY, 1004.5, -0.6, 0.60);
  placeClutterProp(crateClusterSrc, 434.2, plateauY, 1001.2, 0.32, 0.95);

  // Cluster 3: Apothecary Wing (Cauldron + Crate Cluster + Sacks)
  placeMatteClusterProp(assets.propCauldron, apothFac.cx + 1.9, plateauY, apothFac.cz - 0.5, 0.2, 1.15, 0x25282e);
  placeClutterProp(crateClusterSrc, apothFac.cx + 2.2, plateauY, apothFac.cz - 1.6, 0.48, 0.96);
  placeMatteClusterProp(sackSrc, apothFac.cx + 1.1, plateauY, apothFac.cz + 1.4, 0.6, 1.1, 0x8c7a5b);

  // Cluster 4: Stables Pen & South Wainwright Yard (Hay Bales + Trough + Sacks + Crate + Paddock Supply)
  placeMatteClusterProp(assets.propHayBale, stablesFac.cx - 4.8, plateauY, stablesFac.cz - 1.2, 0.4, 1.15, 0x9c8652);
  placeMatteClusterProp(assets.propHayBale, stablesFac.cx - 3.6, plateauY, stablesFac.cz - 1.5, -0.3, 1.05, 0x9c8652);
  placeMatteClusterProp(assets.propWaterTrough, stablesFac.cx + 2.8, plateauY, stablesFac.cz + 1.5, 0.15, 1.2, 0x5b4632);
  placeMatteClusterProp(sackSrc, stablesFac.cx - 5.6, plateauY, stablesFac.cz - 0.6, 0.2, 1.15, 0x8c7a5b);
  placeClutterProp(crateClusterSrc, 389.6, plateauY, 1031.2, 0.24, 0.96);
  placeMatteClusterProp(assets.propHayBale, 418.2, plateauY - 0.10, 974.4, 0.4, 1.05, 0x9c8652);
  placeMatteClusterProp(assets.propWaterTrough, 423.4, plateauY - 0.10, 972.8, 0.0, 1.15, 0x5b4632);

  // Cluster 5: North Gate Courtyard Supply Piles
  placeClutterProp(barrelClusterSrc, 394.4, plateauY, 987.2, 0.35, 0.66);
  placeClutterProp(crateClusterSrc, 406.8, plateauY, 986.2, -0.46, 1.0);
  placeMatteClusterProp(sackSrc, 405.8, plateauY, 987.4, 0.5, 1.12, 0x8c7a5b);

  const courtyardWoodGeo = new THREE.Group();
  const addCourtyardWood = (sx: number, sy: number, sz: number, px: number, py: number, pz: number, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), fortWoodMat);
    m.position.set(px, py, pz);
    m.rotation.y = ry;
    courtyardWoodGeo.add(m);
  };
  addCourtyardWood(1.85, 0.14, 0.52, 395.4, plateauY + 0.44, 1013.4, 1.38);
  addCourtyardWood(1.85, 0.14, 0.52, 404.2, plateauY + 0.44, 1016.8, -0.35);
  addCourtyardWood(1.45, 0.44, 0.72, 391.6, plateauY + 0.22, 991.2, 0.24);
  addCourtyardWood(1.65, 0.28, 0.68, 409.4, plateauY + 0.14, 993.6, -0.62);
  clutterPropsGroup.add(courtyardWoodGeo);

  group.add(mergeStaticByMaterial(clutterPropsGroup, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true }));

  // 7. 7 Garrison Courtyard Shade Trees (asymmetric sizes & varied mossy/olive tints)
  const shadeTreeMats: THREE.Matrix4[] = [];
  const shadeTreeColors = [0x688446, 0x5b783c, 0x728c4b, 0x546e38, 0x6c8642, 0x5e7c44, 0x768e50];
  for (const [tx, tz, sc, ry, yOff] of [
    [355.4, 994.8, 0.92, 0.3, -0.10],
    [391.8, 997.4, 0.72, 1.45, -0.06],
    [409.8, 999.2, 0.84, 2.35, -0.12],
    [444.2, 996.4, 0.96, 0.85, -0.14],
    [357.8, 1033.4, 0.80, 1.95, -0.08],
    [405.6, 1028.4, 0.76, 2.95, -0.10],
    [443.1, 1031.8, 0.88, 0.42, -0.12],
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
  };
}
