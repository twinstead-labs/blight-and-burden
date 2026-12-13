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
import { createInstancedAsset, mergeStaticByMaterial, prepareMatteMaterials } from './InstancedHelper.ts';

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

export interface VillageBuildResult {
  group: THREE.Group;
  slots: Record<VillageFacilityId, VillageSlotHandle>;
  lightAnchors: THREE.Vector3[];
  firePositions: THREE.Vector3[];
  flameMeshes: THREE.Mesh[];
  livestockUnits: LivestockAnimUnit[];
  facilityAnchors: FacilityAnchor[];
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
  cloneSkinned: (src: THREE.Object3D) => THREE.Object3D
): VillageBuildResult {
  const group = new THREE.Group();
  const lightAnchors: THREE.Vector3[] = [];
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
  const remasteredWallPlaster = applyHousePbrClone(assets.wallPlaster, 'plaster');
  const remasteredWallDoor = applyHousePbrClone(assets.wallPlasterDoor, 'plaster');
  const remasteredWallWindow = applyHousePbrClone(assets.wallPlasterWindow, 'plaster');
  const remasteredRoof4x6 = applyHousePbrClone(assets.roof4x6, 'roof');

  // 1 & 2. Seamless Modular PBR Stone Fortress Perimeter, 4 Corner Towers & North Gatehouse + Raised Portcullis
  const fortStoneMat = new THREE.MeshStandardMaterial({
    map: assets.stoneAlbedo ?? null,
    normalMap: assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    color: 0xa69d91,
    roughness: 0.90,
    metalness: 0.05,
  });
  const fortTrimStoneMat = new THREE.MeshStandardMaterial({
    map: assets.stoneAlbedo ?? null,
    normalMap: assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: 0x827b73,
    roughness: 0.92,
    metalness: 0.05,
  });
  const fortCobbleMat = new THREE.MeshStandardMaterial({
    map: assets.cobbleAlbedo ?? assets.stoneAlbedo ?? null,
    normalMap: assets.cobbleNor ?? assets.stoneNor ?? null,
    normalScale: new THREE.Vector2(0.7, 0.7),
    color: 0x9f968b,
    roughness: 0.89,
    metalness: 0.04,
  });
  const fortWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b3421, roughness: 0.91, metalness: 0.04 });
  const fortRoofMat = new THREE.MeshStandardMaterial({
    map: assets.roofAlbedo ?? null,
    normalMap: assets.roofNor ?? null,
    color: 0x7b6355,
    roughness: 0.88,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const fortIronMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.56, metalness: 0.72 });
  const fortSlitMat = new THREE.MeshBasicMaterial({ color: 0xe6ad52 });
  const wellWaterMat = new THREE.MeshStandardMaterial({ color: 0x26434d, roughness: 0.25, metalness: 0.22 });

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

  group.add(
    mergeStaticByMaterial(fortStatic, fogUniforms, {
      castShadow: false,
      receiveShadow: true,
      frustumCulled: false,
    })
  );

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push(gatePos);

  // 3. 15 Irregularly Clustered Houses with Bright-Neutral Roof Tints + Sealed Plaster Gables
  const straightMats: THREE.Matrix4[] = [];
  const doorMats: THREE.Matrix4[] = [];
  const windowMats: THREE.Matrix4[] = [];
  const roof4x6Mats: THREE.Matrix4[] = [];
  const gableMats: THREE.Matrix4[] = [];
  const roofTints: number[] = [];

  const gablePlasterMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({
      map: assets.plasterAlbedo ?? null,
      normalMap: assets.plasterNor ?? null,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xe2d8c8,
      roughness: 0.91,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    fogUniforms
  );
  const gableGeo = createGablePrismGeometry();

  const appendHouseToPools = (
    h: AshenfordHouseDef,
    targetStraight: THREE.Matrix4[],
    targetDoor: THREE.Matrix4[],
    targetWindow: THREE.Matrix4[],
    targetRoof4x6: THREE.Matrix4[],
    targetGables: THREE.Matrix4[],
    targetRoofTints: number[]
  ) => {
    const parentObj = new THREE.Object3D();
    const childObj = new THREE.Object3D();
    const combined = new THREE.Matrix4();

    parentObj.position.set(h.cx, plateauY, h.cz);
    parentObj.rotation.set(0, h.rotY, 0);
    parentObj.scale.set(1, 1, 1);
    parentObj.updateMatrix();

    const width = h.wSegs * 2.0;
    const depth = h.dSegs * 2.0;

    for (let ix = 0; ix < h.wSegs; ix++) {
      const lx = -width * 0.5 + 1.0 + ix * 2.0;
      childObj.position.set(lx, 0, depth * 0.5);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      if (ix === Math.floor(h.wSegs / 2)) targetDoor.push(combined.clone());
      else targetWindow.push(combined.clone());

      childObj.position.set(lx, 0, -depth * 0.5);
      childObj.rotation.set(0, Math.PI, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      targetStraight.push(combined.clone());
    }

    for (let iz = 0; iz < h.dSegs; iz++) {
      const lz = -depth * 0.5 + 1.0 + iz * 2.0;
      childObj.position.set(-width * 0.5, 0, lz);
      childObj.rotation.set(0, -Math.PI / 2, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      (iz % 2 === 1 ? targetWindow : targetStraight).push(combined.clone());

      childObj.position.set(width * 0.5, 0, lz);
      childObj.rotation.set(0, Math.PI / 2, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      (iz % 2 === 1 ? targetWindow : targetStraight).push(combined.clone());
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

  for (const h of ASHENFORD_HOUSES) {
    appendHouseToPools(h, straightMats, doorMats, windowMats, roof4x6Mats, gableMats, roofTints);
  }

  for (const [src, mats] of [
    [remasteredWallPlaster, straightMats],
    [remasteredWallDoor, doorMats],
    [remasteredWallWindow, windowMats],
  ] as const) {
    for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
      group.add(inst);
    }
  }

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

  // 4. Thematic Ruin & Upgrade Facilities (Blacksmith, Apothecary, Stables, Wall & Watch)
  const smithyFac = ASHENFORD_FACILITIES.find((f) => f.id === 'blacksmith')!;
  const apothFac = ASHENFORD_FACILITIES.find((f) => f.id === 'apothecary')!;
  const stablesFac = ASHENFORD_FACILITIES.find((f) => f.id === 'stables')!;
  const wingSpecs = [smithyFac, apothFac];

  const ruinFloorMats: THREE.Matrix4[] = [];
  const ruinBrick2Mats: THREE.Matrix4[] = [];
  const ruinLogMats: THREE.Matrix4[] = [];

  type RuinKind = 'floor' | 'brick2' | 'log';
  const wingRuinRefs = new Map<VillageFacilityId, Array<{ kind: RuinKind; idx: number; baseMatrix: THREE.Matrix4 }>>();
  const builtGroups = new Map<VillageFacilityId, THREE.Group>();

  const wParent = new THREE.Object3D();
  const wChild = new THREE.Object3D();
  const wMat = new THREE.Matrix4();

  for (const w of wingSpecs) {
    wParent.position.set(w.cx, plateauY, w.cz);
    wParent.rotation.set(0, w.rotY, 0);
    wParent.scale.set(1, 1, 1);
    wParent.updateMatrix();

    const refs: Array<{ kind: RuinKind; idx: number; baseMatrix: THREE.Matrix4 }> = [];

    wChild.position.set(0, 0, 0);
    wChild.rotation.set(0, 0, 0);
    wChild.scale.set(2.4, 0.65, 2.2);
    wChild.updateMatrix();
    wMat.multiplyMatrices(wParent.matrix, wChild.matrix);
    refs.push({ kind: 'floor', idx: ruinFloorMats.length, baseMatrix: wMat.clone() });
    ruinFloorMats.push(wMat.clone());

    for (const [bx, by, bz, rx, ry, rz, sx, sy, sz] of [
      [-1.55, 0.14, -1.25, 0.12, 0.45, -0.09, 1.65, 1.35, 1.4],
      [1.45, 0.16, 0.95, -0.14, -0.78, 0.08, 1.55, 1.25, 1.35],
      [-0.95, 0.08, 1.45, 0.08, 1.22, -0.11, 1.3, 0.95, 1.2],
      [1.6, 0.20, -1.35, -0.10, 0.25, 0.14, 1.35, 1.45, 1.15],
      [-0.1, 0.04, -1.55, 0.05, 0.95, 0.04, 1.15, 0.72, 1.1],
      [0.35, 0.06, 1.65, -0.06, -1.15, -0.05, 1.1, 0.68, 1.0],
    ] as const) {
      wChild.position.set(bx, by, bz);
      wChild.rotation.set(rx, ry, rz);
      wChild.scale.set(sx, sy, sz);
      wChild.updateMatrix();
      wMat.multiplyMatrices(wParent.matrix, wChild.matrix);
      refs.push({ kind: 'brick2', idx: ruinBrick2Mats.length, baseMatrix: wMat.clone() });
      ruinBrick2Mats.push(wMat.clone());
    }

    for (const [lx, ly, lz, rx, ry, rz, sx] of [
      [-0.55, 0.46, 0.15, 0.18, 0.55, 0.34, 1.45],
      [0.85, 0.40, -0.35, -0.22, -0.68, -0.26, 1.38],
      [0.05, 0.28, -0.95, 0.08, 1.32, 0.12, 1.25],
    ] as const) {
      wChild.position.set(lx, ly, lz);
      wChild.rotation.set(rx, ry, rz);
      wChild.scale.set(sx, 1.0, 1.0);
      wChild.updateMatrix();
      wMat.multiplyMatrices(wParent.matrix, wChild.matrix);
      refs.push({ kind: 'log', idx: ruinLogMats.length, baseMatrix: wMat.clone() });
      ruinLogMats.push(wMat.clone());
    }
    wingRuinRefs.set(w.id, refs);

    const builtGroup = new THREE.Group();
    const bS: THREE.Matrix4[] = [];
    const bD: THREE.Matrix4[] = [];
    const bW: THREE.Matrix4[] = [];
    const bR6: THREE.Matrix4[] = [];
    const bGables: THREE.Matrix4[] = [];
    const bTints: number[] = [];
    appendHouseToPools(
      { cx: w.cx, cz: w.cz, wSegs: 2, dSegs: 3, rotY: w.rotY, roofTintHex: 0xdfd4c6, laneTarget: [400, 1020] },
      bS,
      bD,
      bW,
      bR6,
      bGables,
      bTints
    );
    for (const [src, mats] of [
      [remasteredWallPlaster, bS],
      [remasteredWallDoor, bD],
      [remasteredWallWindow, bW],
    ] as const) {
      for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
        builtGroup.add(inst);
      }
    }
    for (const inst of createInstancedAsset(remasteredRoof4x6, bR6, fogUniforms, {
      instanceColors: bTints,
      castShadow: false,
      receiveShadow: false,
    })) {
      builtGroup.add(inst);
    }
    if (bGables.length > 0) {
      const bgInst = new THREE.InstancedMesh(gableGeo, gablePlasterMat, bGables.length);
      for (let i = 0; i < bGables.length; i++) bgInst.setMatrixAt(i, bGables[i]);
      bgInst.instanceMatrix.needsUpdate = true;
      bgInst.castShadow = false;
      bgInst.receiveShadow = true;
      builtGroup.add(bgInst);
    }
    builtGroup.visible = false;
    group.add(builtGroup);
    builtGroups.set(w.id, builtGroup);
  }

  const ruinInstPools: Record<RuinKind, THREE.InstancedMesh[]> = {
    floor: createInstancedAsset(assets.floorBrick, ruinFloorMats, fogUniforms, { tintHex: 0x574e44, tintStrength: 0.48, castShadow: false, receiveShadow: true, frustumCulled: true }),
    brick2: createInstancedAsset(assets.propBrick2, ruinBrick2Mats, fogUniforms, { tintHex: 0x4b433b, tintStrength: 0.56, castShadow: false, receiveShadow: true, frustumCulled: true }),
    log: createInstancedAsset(assets.roofLog, ruinLogMats, fogUniforms, { tintHex: 0x3b2a1c, tintStrength: 0.52, castShadow: false, receiveShadow: true, frustumCulled: true }),
  };
  for (const list of Object.values(ruinInstPools)) {
    for (const inst of list) group.add(inst);
  }
  const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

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
        const refs = wingRuinRefs.get(id);
        if (refs) {
          for (const r of refs) {
            const matToSet = built ? hiddenMat : r.baseMatrix;
            for (const inst of ruinInstPools[r.kind]) {
              inst.setMatrixAt(r.idx, matToSet);
              inst.instanceMatrix.needsUpdate = true;
            }
          }
        }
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

  // Blacksmith Forge Ruin, Anvil, Grindstone & Hearth
  const forgePos = new THREE.Vector3(BLACKSMITH_FORGE_POS.x, plateauY + 1.2, BLACKSMITH_FORGE_POS.z);
  lightAnchors.push(forgePos);
  firePositions.push(forgePos);
  const smithyEmber = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.72, 6), new THREE.MeshBasicMaterial({ color: 0xff7b29 }));
  smithyEmber.position.set(forgePos.x, plateauY + 0.55, forgePos.z);
  group.add(smithyEmber);
  flameMeshes.push(smithyEmber);

  // Apothecary Amber Vial Glow + Hearth Anchor
  const apothPos = new THREE.Vector3(apothFac.cx + 2.2, plateauY + 1.2, apothFac.cz - 0.6);
  lightAnchors.push(apothPos);
  const apothGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: 0xf4a83b }));
  apothGlow.position.set(apothPos.x, plateauY + 0.78, apothPos.z);
  group.add(apothGlow);

  // 5. Merged Facility & Plaza Diorama Props (Blacksmith, Apothecary, Stables, Wall & Watch, Central Mossy Well)
  const stationPropsGroup = new THREE.Group();
  const placeProp = (src: THREE.Object3D, px: number, py: number, pz: number, ry = 0, sc = 1) => {
    const c = src.clone();
    c.position.set(px, py, pz);
    c.rotation.set(0, ry, 0);
    c.scale.setScalar(sc);
    stationPropsGroup.add(c);
  };
  // Blacksmith (Stuffin3D_Ruins Forge + AgentOnAir_Props Anvil & Grindstone; Central Stone Well built in fortStatic above)
  placeProp(assets.ruinForge, forgePos.x, plateauY, forgePos.z, -Math.PI / 2, 1.0);
  placeProp(assets.propAnvil, smithyFac.cx - 1.1, plateauY, smithyFac.cz + 1.8, 0.6, 1.1);
  placeProp(assets.propGrindstone, smithyFac.cx - 2.6, plateauY, smithyFac.cz - 1.4, -0.5, 1.05);
  // Apothecary (AgentOnAir_Props Cauldron + Potions)
  placeProp(assets.propCauldron, apothFac.cx + 1.9, plateauY, apothFac.cz - 0.5, 0.2, 1.15);
  placeProp(assets.propPotions, apothFac.cx + 2.6, plateauY + 0.02, apothFac.cz + 0.9, -0.4, 1.25);
  // Stables (AgentOnAir_Props Hay Bales + Water Trough)
  placeProp(assets.propHayBale, stablesFac.cx - 4.8, plateauY, stablesFac.cz - 1.2, 0.4, 1.15);
  placeProp(assets.propHayBale, stablesFac.cx - 3.6, plateauY, stablesFac.cz - 1.5, -0.3, 1.05);
  placeProp(assets.propWaterTrough, stablesFac.cx + 2.8, plateauY, stablesFac.cz + 1.5, 0.15, 1.2);
  // Wall & Watch (AgentOnAir_Props Weapon Rack + Training Dummy + Archery Target)
  placeProp(assets.propWeaponRack, GATE_POS.x - 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.5, 0.25, 1.05);
  placeProp(assets.propTrainingDummy, GATE_POS.x + 4.4, plateauY, ASHENFORD_BOUNDS.minZ + 3.6, -0.4, 1.0);
  placeProp(assets.propArcheryTarget, GATE_POS.x + 7.2, plateauY, ASHENFORD_BOUNDS.minZ + 4.2, -0.65, 1.0);

  // Market Stalls, Barrels, Crates, Parked Supply Wagons & Courtyard Greenery merged in stationPropsGroup to stay < 100 calls
  for (const [mx, mz, ry] of [
    [390.5, 1007.5, 0.28],
    [409.5, 1008.0, -0.24],
    [391.0, 1020.5, -0.20],
  ] as const) {
    placeProp(assets.villageStall, mx, plateauY, mz, ry, 1.0);
  }
  for (const [x, z, ry, s] of [
    [390.5, 1007.5, 0.25, 1.25],
    [409.5, 1008.0, -0.4, 1.2],
    [391.0, 1020.5, 0.5, 1.25],
    [apothFac.cx + 2.0, apothFac.cz - 0.5, 0.3, 1.2],
    [394.5, 986.5, 0.1, 1.3],
    [406.0, 986.5, -0.35, 1.3],
  ] as const) {
    placeProp(assets.crate, x, plateauY, z, ry, s);
  }
  for (const [x, z, ry] of [
    [416.0, 1006.5, 0.55],
    [388.5, 1033.5, -0.4],
  ] as const) {
    placeProp(assets.wagon, x, plateauY, z, ry, 0.95);
  }
  for (const [bx, bz, ry] of [
    [392.0, 1009.5, 0.4],
    [411.2, 1006.2, -0.3],
    [396.5, 987.2, 0.9],
    [435.5, 1004.5, -0.6],
    [366.8, 1024.5, 0.2],
  ] as const) {
    placeProp(assets.villageBarrel, bx, plateauY, bz, ry, 0.92);
  }
  for (const [gx, gz, sc] of [
    [358.0, 998.0, 0.85],
    [442.0, 996.0, 0.85],
    [382.0, 1011.0, 0.72],
    [418.0, 1018.0, 0.75],
    [372.0, 1031.0, 0.8],
  ] as const) {
    placeProp(assets.foliageBush, gx, plateauY, gz, gx * 0.4, sc);
  }
  for (const [fx, fz] of [
    [396.5, 1018.5],
    [403.5, 1017.5],
    [388.5, 999.0],
    [412.5, 1000.0],
  ] as const) {
    placeProp(assets.foliageWildflowers, fx, plateauY, fz, fz * 0.3, 0.9);
  }

  group.add(mergeStaticByMaterial(stationPropsGroup, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true }));

  // Gatehouse brazier bowl (plaza road north of well kept clear)
  const wellMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x524c48, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const brazierMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.32, 0.55, 7), wellMat);
  brazierMesh.position.set(GATE_POS.x + 5.6, plateauY + 0.28, ASHENFORD_BOUNDS.minZ + 2.8);
  brazierMesh.castShadow = false;
  brazierMesh.receiveShadow = true;
  group.add(brazierMesh);

  // 7. 7 Garrison Courtyard Shade Trees & SE Livestock Pen
  const shadeTreeMats: THREE.Matrix4[] = [];
  for (const [tx, tz, sc, ry] of [
    [356.0, 995.5, 0.85, 0.3],
    [393.0, 998.0, 0.78, 1.2],
    [408.5, 997.5, 0.80, 2.1],
    [443.5, 998.0, 0.88, 0.9],
    [356.5, 1032.5, 0.84, 1.7],
    [407.0, 1029.5, 0.78, 2.8],
    [444.0, 1031.0, 0.85, 0.5],
  ]) {
    dummy.position.set(tx, plateauY - 0.1, tz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    shadeTreeMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.shadeTree, shadeTreeMats, fogUniforms, {
    tintHex: 0x628040,
    tintStrength: 0.25,
    castShadow: false,
    receiveShadow: false,
  })) {
    group.add(inst);
  }

  // Fenced SE Livestock Pen (Stables)
  const fenceMats: THREE.Matrix4[] = [];
  const pen = { minX: 426, maxX: 442, minZ: 1020, maxZ: 1028 };
  for (let x = pen.minX + 1.0; x <= pen.maxX - 1.0; x += 2.0) {
    for (const z of [pen.minZ, pen.maxZ]) {
      dummy.position.set(x, plateauY, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.0, 1.1, 1.0);
      dummy.updateMatrix();
      fenceMats.push(dummy.matrix.clone());
    }
  }
  for (let z = pen.minZ + 1.0; z <= pen.maxZ - 1.0; z += 2.0) {
    dummy.position.set(pen.minX, plateauY, z);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(1.0, 1.1, 1.0);
    dummy.updateMatrix();
    fenceMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.fence, fenceMats, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true })) {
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
  };
}
