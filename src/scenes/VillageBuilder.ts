import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ASHENFORD_BOUNDS,
  ASHENFORD_FACILITIES,
  ASHENFORD_HOUSES,
  ASHENFORD_PLATEAU_Y,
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
  donkeyGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
  horseGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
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

  // 1. 4-Sided Stone/Brick Garrison Perimeter (100x68m, open 11m North Gate @ x=400, z=980)
  const fortressWallMats: THREE.Matrix4[] = [];
  for (let x = ASHENFORD_BOUNDS.minX + 2.0; x <= ASHENFORD_BOUNDS.maxX - 2.0; x += 4.0) {
    if (Math.abs(x - GATE_POS.x) >= 5.5) {
      dummy.position.set(x, plateauY, ASHENFORD_BOUNDS.minZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(2.0, 1.38, 1.45);
      dummy.updateMatrix();
      fortressWallMats.push(dummy.matrix.clone());
    }
    dummy.position.set(x, plateauY, ASHENFORD_BOUNDS.maxZ);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.scale.set(2.0, 1.38, 1.45);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());
  }
  for (let z = ASHENFORD_BOUNDS.minZ + 2.0; z <= ASHENFORD_BOUNDS.maxZ - 2.0; z += 4.0) {
    dummy.position.set(ASHENFORD_BOUNDS.minX, plateauY, z);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(2.0, 1.38, 1.45);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());

    dummy.position.set(ASHENFORD_BOUNDS.maxX, plateauY, z);
    dummy.rotation.set(0, -Math.PI / 2, 0);
    dummy.scale.set(2.0, 1.38, 1.45);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.wallBrick, fortressWallMats, fogUniforms, {
    tintHex: 0x8d8478,
    tintStrength: 0.22,
    castShadow: false,
    receiveShadow: true,
  })) {
    group.add(inst);
  }

  // Gate Arch spanning North Gate opening
  const gateArch = assets.wallArch.clone();
  prepareMatteMaterials(gateArch, fogUniforms, { tintHex: 0x6b4d34, tintStrength: 0.25, castShadow: false, receiveShadow: false });
  gateArch.position.set(GATE_POS.x, plateauY + 0.5, ASHENFORD_BOUNDS.minZ);
  gateArch.scale.set(4.9, 1.38, 3.2);
  group.add(gateArch);

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push(gatePos);
  firePositions.push(gatePos);

  // 2. 6 Watchtowers (4 corners + 2 North Gate towers)
  const towerStoneMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x6a655e, roughness: 0.92, metalness: 0.06 }),
    fogUniforms
  );
  const towerCapMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x6f4a37, roughness: 0.9, metalness: 0.06 }),
    fogUniforms
  );
  const towerPositions: Array<[number, number, number]> = [
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, 1.0],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, 1.0],
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, 1.0],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, 1.0],
    [GATE_POS.x - 5.4, ASHENFORD_BOUNDS.minZ, 0.88],
    [GATE_POS.x + 5.4, ASHENFORD_BOUNDS.minZ, 0.88],
  ];
  const towerBaseInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.8, 5.2, 3.8).translate(0, 2.6, 0), towerStoneMat, towerPositions.length);
  towerBaseInst.castShadow = false;
  towerBaseInst.receiveShadow = true;
  towerBaseInst.frustumCulled = false;

  const cornerCapGeo = mergeGeometries(
    [
      new THREE.BoxGeometry(4.3, 0.7, 4.3).translate(0, 0.35, 0),
      new THREE.ConeGeometry(3.2, 2.6, 4).rotateY(Math.PI / 4).translate(0, 2.0, 0),
    ],
    false
  );
  const cornerCapInst = new THREE.InstancedMesh(cornerCapGeo ?? new THREE.ConeGeometry(3.2, 2.6, 4), towerCapMat, towerPositions.length);
  cornerCapInst.castShadow = false;
  cornerCapInst.receiveShadow = false;
  cornerCapInst.frustumCulled = false;

  towerPositions.forEach(([tx, tz, sc], idx) => {
    dummy.position.set(tx, plateauY, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    towerBaseInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, plateauY + 5.2 * sc, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    cornerCapInst.setMatrixAt(idx, dummy.matrix);
  });
  towerBaseInst.instanceMatrix.needsUpdate = true;
  cornerCapInst.instanceMatrix.needsUpdate = true;
  group.add(towerBaseInst, cornerCapInst);

  // 3. 15 Irregularly Clustered Houses with Bright-Neutral Roof Tints
  const straightMats: THREE.Matrix4[] = [];
  const doorMats: THREE.Matrix4[] = [];
  const windowMats: THREE.Matrix4[] = [];
  const roof4x6Mats: THREE.Matrix4[] = [];
  const roofTints: number[] = [];

  const appendHouseToPools = (
    h: AshenfordHouseDef,
    targetStraight: THREE.Matrix4[],
    targetDoor: THREE.Matrix4[],
    targetWindow: THREE.Matrix4[],
    targetRoof4x6: THREE.Matrix4[],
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
  };

  for (const h of ASHENFORD_HOUSES) {
    appendHouseToPools(h, straightMats, doorMats, windowMats, roof4x6Mats, roofTints);
  }

  for (const [src, mats] of [
    [assets.wallPlaster, straightMats],
    [assets.wallPlasterDoor, doorMats],
    [assets.wallPlasterWindow, windowMats],
  ] as const) {
    for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
      group.add(inst);
    }
  }

  for (const inst of createInstancedAsset(assets.roof4x6, roof4x6Mats, fogUniforms, {
    instanceColors: roofTints,
    castShadow: false,
    receiveShadow: false,
  })) {
    group.add(inst);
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

    for (const [bx, bz, ry, sc] of [
      [-1.4, -1.1, 0.4, 1.5],
      [1.3, 0.9, -0.7, 1.4],
      [-0.8, 1.4, 1.1, 1.3],
      [1.5, -1.2, 0.2, 1.2],
    ]) {
      wChild.position.set(bx, 0.08, bz);
      wChild.rotation.set(0.08, ry, -0.05);
      wChild.scale.setScalar(sc);
      wChild.updateMatrix();
      wMat.multiplyMatrices(wParent.matrix, wChild.matrix);
      refs.push({ kind: 'brick2', idx: ruinBrick2Mats.length, baseMatrix: wMat.clone() });
      ruinBrick2Mats.push(wMat.clone());
    }

    for (const [lx, ly, lz, rx, ry, rz] of [
      [-0.5, 0.42, 0.0, 0.14, 0.55, 0.28],
      [0.8, 0.38, -0.3, -0.18, -0.65, -0.22],
    ]) {
      wChild.position.set(lx, ly, lz);
      wChild.rotation.set(rx, ry, rz);
      wChild.scale.set(1.25, 1.0, 1.0);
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
    const bTints: number[] = [];
    appendHouseToPools(
      { cx: w.cx, cz: w.cz, wSegs: 2, dSegs: 3, rotY: w.rotY, roofTintHex: 0xdfd4c6, laneTarget: [400, 1020] },
      bS,
      bD,
      bW,
      bR6,
      bTints
    );
    for (const [src, mats] of [
      [assets.wallPlaster, bS],
      [assets.wallPlasterDoor, bD],
      [assets.wallPlasterWindow, bW],
    ] as const) {
      for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
        builtGroup.add(inst);
      }
    }
    for (const inst of createInstancedAsset(assets.roof4x6, bR6, fogUniforms, {
      instanceColors: bTints,
      castShadow: false,
      receiveShadow: false,
    })) {
      builtGroup.add(inst);
    }
    builtGroup.visible = false;
    group.add(builtGroup);
    builtGroups.set(w.id, builtGroup);
  }

  const ruinInstPools: Record<RuinKind, THREE.InstancedMesh[]> = {
    floor: createInstancedAsset(assets.floorBrick, ruinFloorMats, fogUniforms, { tintHex: 0x6b635a, tintStrength: 0.35, castShadow: false, receiveShadow: true, frustumCulled: true }),
    brick2: createInstancedAsset(assets.propBrick2, ruinBrick2Mats, fogUniforms, { tintHex: 0x625a52, tintStrength: 0.3, castShadow: false, receiveShadow: true, frustumCulled: true }),
    log: createInstancedAsset(assets.roofLog, ruinLogMats, fogUniforms, { tintHex: 0x4c3726, tintStrength: 0.35, castShadow: false, receiveShadow: true, frustumCulled: true }),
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
  const forgePos = new THREE.Vector3(smithyFac.cx - 2.4, plateauY + 1.2, smithyFac.cz + 0.5);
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
  // Central Mossy Stone Well (Stuffin3D_Ruins)
  placeProp(assets.ruinWell, WELL_POS.x, plateauY, WELL_POS.z, 0.35, 1.05);
  // Blacksmith (Stuffin3D_Ruins Forge + AgentOnAir_Props Anvil & Grindstone)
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

  // Hearth stone ring & brazier bowl (1 draw call)
  const hearthPos = new THREE.Vector3(WELL_POS.x, plateauY + 1.1, WELL_POS.z - 8.5);
  const wellMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x524c48, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const hearthGeo = mergeGeometries(
    [
      new THREE.TorusGeometry(0.68, 0.17, 5, 10).rotateX(Math.PI / 2).translate(hearthPos.x, plateauY + 0.12, hearthPos.z),
      new THREE.CylinderGeometry(0.45, 0.32, 0.55, 7).translate(GATE_POS.x + 5.6, plateauY + 0.28, ASHENFORD_BOUNDS.minZ + 2.8),
    ],
    false
  );
  if (hearthGeo) {
    const hMesh = new THREE.Mesh(hearthGeo, wellMat);
    hMesh.castShadow = false;
    hMesh.receiveShadow = true;
    group.add(hMesh);
  }

  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.95, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
  flame.position.set(hearthPos.x, plateauY + 0.48, hearthPos.z);
  group.add(flame);
  flameMeshes.push(flame);
  lightAnchors.push(hearthPos);
  firePositions.push(hearthPos);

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

  // Stables Livestock Pen: 2 Horses + 1 Donkey (Cow removed)
  for (const [aniGltf, ax, az, ry, sc] of [
    [assets.horseGltf, 430.5, 1024.0, 0.65, 0.40] as const,
    [assets.horseGltf, 438.5, 1024.5, -0.85, 0.38] as const,
    [assets.donkeyGltf, 434.5, 1022.2, 2.25, 0.36] as const,
  ]) {
    const model = cloneSkinned(aniGltf.scene);
    prepareMatteMaterials(model, fogUniforms, { castShadow: false, receiveShadow: false });
    model.position.set(ax, plateauY, az);
    model.rotation.y = ry;
    model.scale.setScalar(sc);
    group.add(model);
    const clip = aniGltf.animations.find((c) => c.name === 'Idle') ?? aniGltf.animations[0];
    if (clip) {
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      livestockUnits.push({ root: model, mixer });
    }
  }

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
