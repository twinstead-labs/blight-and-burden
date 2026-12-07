import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASHENFORD_BOUNDS, ASHENFORD_PLATEAU_Y, GATE_POS, WorldMap } from '../core/WorldMap.ts';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { createInstancedAsset, prepareMatteMaterials } from './InstancedHelper.ts';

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

export interface VillageBuildResult {
  group: THREE.Group;
  slots: Record<VillageFacilityId, VillageSlotHandle>;
  lightAnchors: THREE.Vector3[];
  firePositions: THREE.Vector3[];
  flameMeshes: THREE.Mesh[];
  livestockUnits: LivestockAnimUnit[];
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
  cowGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
  horseGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
}

interface HousePlacement {
  cx: number;
  cz: number;
  wSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  dSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  rotY: number;
}

interface UpgradeWingSpec {
  id: 'blacksmith' | 'apothecary' | 'stables';
  cx: number;
  cz: number;
  rotY: number;
}

/**
 * Ashenford 90x64m Bastion [275..365, 840..904]:
 * - Organic cobblestone market plaza & curving lanes painted seamlessly on terrain via aCobbleWeight
 * - 12 permanent full-roofed medieval houses + 3 upgradeable craft slots (Stage-0 realistic stone/timber ruins, ZERO roofless boxes)
 * - Market canopies, parked wagons, well, brazier hearths, perimeter towers, livestock pen, and courtyard pines
 * - Strictly instanced for < 30 draw calls inside Ashenford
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

  // 1. 4-Sided Stone/Brick Fortress Perimeter (90x64m, open 11m North Gate @ x=320, z=840)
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
    tintHex: 0x877e74,
    tintStrength: 0.25,
    castShadow: true,
    receiveShadow: true,
  })) {
    group.add(inst);
  }

  // Gate Arch spanning North Gate opening
  const gateArch = assets.wallArch.clone();
  prepareMatteMaterials(gateArch, fogUniforms, { tintHex: 0x62462f, tintStrength: 0.28, castShadow: false, receiveShadow: false });
  gateArch.position.set(GATE_POS.x, plateauY + 0.5, ASHENFORD_BOUNDS.minZ);
  gateArch.scale.set(4.9, 1.38, 3.2);
  group.add(gateArch);

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push(gatePos);
  firePositions.push(gatePos);

  // 2. 6 Watchtowers (4 corners + 2 North Gate towers)
  const towerStoneMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x67625b, roughness: 0.92, metalness: 0.06 }),
    fogUniforms
  );
  const towerCapMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x634232, roughness: 0.9, metalness: 0.06 }),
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
  towerBaseInst.castShadow = true;
  towerBaseInst.receiveShadow = true;
  towerBaseInst.frustumCulled = true;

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
  cornerCapInst.frustumCulled = true;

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
  towerBaseInst.computeBoundingBox();
  towerBaseInst.computeBoundingSphere();
  cornerCapInst.instanceMatrix.needsUpdate = true;
  cornerCapInst.computeBoundingBox();
  cornerCapInst.computeBoundingSphere();
  group.add(towerBaseInst, cornerCapInst);

  // 3. 12 Permanent Full-Roofed Medieval Houses arranged at natural angles (+-14 deg) across the 90x64m bastion
  const permanentHouses: HousePlacement[] = [
    // NW Hall & Watch District (280..309, 846..866)
    { cx: 285.5, cz: 851.5, wSegs: 3, dSegs: 3, rotY: Math.PI / 2 + 0.14 },
    { cx: 295.0, cz: 851.0, wSegs: 3, dSegs: 2, rotY: 0.08 },
    { cx: 304.5, cz: 854.0, wSegs: 2, dSegs: 3, rotY: -0.18 },
    { cx: 287.5, cz: 861.5, wSegs: 2, dSegs: 2, rotY: Math.PI / 2 - 0.12 },

    // NE Craft & Market District (331..360, 846..866)
    { cx: 335.5, cz: 852.0, wSegs: 2, dSegs: 3, rotY: 0.16 },
    { cx: 346.0, cz: 851.0, wSegs: 3, dSegs: 2, rotY: -0.1 },
    { cx: 356.0, cz: 861.0, wSegs: 2, dSegs: 2, rotY: -Math.PI / 2 + 0.15 },

    // SW Cottage & Granary District (280..309, 882..899)
    { cx: 285.5, cz: 893.5, wSegs: 3, dSegs: 2, rotY: Math.PI - 0.12 },
    { cx: 296.5, cz: 894.0, wSegs: 2, dSegs: 3, rotY: Math.PI + 0.18 },
    { cx: 305.0, cz: 889.0, wSegs: 2, dSegs: 2, rotY: Math.PI - 0.08 },

    // SE Stables Yard & Wainwright Houses (331..360, 882..899)
    { cx: 335.5, cz: 894.0, wSegs: 2, dSegs: 2, rotY: Math.PI - 0.14 },
    { cx: 345.0, cz: 894.5, wSegs: 3, dSegs: 2, rotY: Math.PI + 0.10 },
  ];

  const straightMats: THREE.Matrix4[] = [];
  const doorMats: THREE.Matrix4[] = [];
  const windowMats: THREE.Matrix4[] = [];
  const roof4x6Mats: THREE.Matrix4[] = [];

  const appendHouseToPools = (
    h: HousePlacement,
    targetStraight: THREE.Matrix4[],
    targetDoor: THREE.Matrix4[],
    targetWindow: THREE.Matrix4[],
    targetRoof4x6: THREE.Matrix4[]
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
  };

  for (const h of permanentHouses) {
    appendHouseToPools(h, straightMats, doorMats, windowMats, roof4x6Mats);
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

  for (const inst of createInstancedAsset(assets.roof4x6, roof4x6Mats, fogUniforms, { tintHex: 0x624032, tintStrength: 0.24, castShadow: false, receiveShadow: false })) {
    group.add(inst);
  }

  // 4. Realistic Stage-0 Upgrade Ruins batched into 3 shared InstancedMesh pools (floorBrick, propBrick2, roofLog)
  const wingSpecs: UpgradeWingSpec[] = [
    { id: 'blacksmith', cx: 356.5, cz: 852.0, rotY: -Math.PI / 2 + 0.1 },
    { id: 'apothecary', cx: 285.0, cz: 884.5, rotY: Math.PI / 2 - 0.1 },
    { id: 'stables', cx: 355.5, cz: 892.5, rotY: -Math.PI / 2 - 0.08 },
  ];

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
    appendHouseToPools({ cx: w.cx, cz: w.cz, wSegs: 2, dSegs: 3, rotY: w.rotY }, bS, bD, bW, bR6);
    for (const [src, mats] of [
      [assets.wallPlaster, bS],
      [assets.wallPlasterDoor, bD],
      [assets.wallPlasterWindow, bW],
    ] as const) {
      for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
        builtGroup.add(inst);
      }
    }
    for (const inst of createInstancedAsset(assets.roof4x6, bR6, fogUniforms, { tintHex: 0x624032, tintStrength: 0.24, castShadow: false, receiveShadow: false })) {
      builtGroup.add(inst);
    }
    builtGroup.visible = false;
    group.add(builtGroup);
    builtGroups.set(w.id, builtGroup);
  }

  const ruinInstPools: Record<RuinKind, THREE.InstancedMesh[]> = {
    floor: createInstancedAsset(assets.floorBrick, ruinFloorMats, fogUniforms, { tintHex: 0x6b635a, tintStrength: 0.35, castShadow: false, receiveShadow: true }),
    brick2: createInstancedAsset(assets.propBrick2, ruinBrick2Mats, fogUniforms, { tintHex: 0x625a52, tintStrength: 0.3, castShadow: false, receiveShadow: true }),
    log: createInstancedAsset(assets.roofLog, ruinLogMats, fogUniforms, { tintHex: 0x4c3726, tintStrength: 0.35, castShadow: false, receiveShadow: true }),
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
  const stablesSlot = makeSlot('stables');
  const wallSlot: VillageSlotHandle = {
    id: 'wall',
    stage: 'ruin',
    setStage: (next) => {
      wallSlot.stage = next;
    },
  };

  // Forge Glow Light & Fire Anchor beside Blacksmith ruins
  const forgePos = new THREE.Vector3(350.5, plateauY + 1.4, 853.0);
  lightAnchors.push(forgePos);
  firePositions.push(forgePos);

  // 5. Market Canopies framing the central cobblestone market plaza (Overhang_Roof_Plaster + merged timber posts)
  const canopySpecs: Array<[number, number, number]> = [
    [308.5, 868.5, 0.22],
    [331.5, 868.5, -0.22],
    [308.5, 880.0, -0.18],
  ];
  const canopyMats: THREE.Matrix4[] = [];
  const canopyPostGeos: THREE.BufferGeometry[] = [];
  for (const [mx, mz, ry] of canopySpecs) {
    dummy.position.set(mx, plateauY + 2.35, mz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1.25, 1.0, 1.25);
    dummy.updateMatrix();
    canopyMats.push(dummy.matrix.clone());

    const cosR = Math.cos(ry);
    const sinR = Math.sin(ry);
    for (const lx of [-1.05, 1.05]) {
      const px = mx + lx * cosR;
      const pz = mz - lx * sinR;
      canopyPostGeos.push(new THREE.CylinderGeometry(0.12, 0.13, 2.35, 5).translate(px, plateauY + 1.175, pz));
    }
  }
  for (const inst of createInstancedAsset(assets.overhangPlaster, canopyMats, fogUniforms, { tintHex: 0x8b4c39, tintStrength: 0.35, castShadow: false, receiveShadow: false })) {
    group.add(inst);
  }

  // 6. Central Plaza Stone Well + Warm Hearth Fire (merged hearth stone ring + canopy timber posts)
  const hearthPos = new THREE.Vector3(GATE_POS.x, plateauY + 1.1, 862.5);
  const wellMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x67645e, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const wellGeo = mergeGeometries(
    [
      new THREE.CylinderGeometry(1.55, 1.75, 1.15, 10).translate(GATE_POS.x, plateauY + 0.58, 874),
      new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(GATE_POS.x - 1.2, plateauY + 1.6, 874),
      new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(GATE_POS.x + 1.2, plateauY + 1.6, 874),
      new THREE.ConeGeometry(1.9, 1.2, 4).rotateY(Math.PI / 4).translate(GATE_POS.x, plateauY + 3.1, 874),
      new THREE.TorusGeometry(0.65, 0.16, 5, 10).rotateX(Math.PI / 2).translate(hearthPos.x, plateauY + 0.12, hearthPos.z),
      ...canopyPostGeos,
    ],
    false
  );
  if (wellGeo) {
    const wellMesh = new THREE.Mesh(wellGeo, wellMat);
    wellMesh.castShadow = false;
    wellMesh.receiveShadow = true;
    group.add(wellMesh);
  }

  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.95, 6), new THREE.MeshBasicMaterial({ color: 0xff9b33 }));
  flame.position.set(hearthPos.x, plateauY + 0.48, hearthPos.z);
  group.add(flame);
  flameMeshes.push(flame);
  lightAnchors.push(hearthPos);
  firePositions.push(hearthPos);

  // 7. Instanced Crates, Parked Supply Wagons, Corner Courtyard Trees & SE Livestock Pen
  const crateMats: THREE.Matrix4[] = [];
  for (const [x, z, ry, s] of [
    [308.5, 868.5, 0.25, 1.25],
    [331.5, 868.5, -0.4, 1.2],
    [308.5, 880.0, 0.5, 1.25],
    [330.0, 882.0, -0.2, 1.25],
    [313.5, 846.5, 0.1, 1.3],
    [326.5, 846.5, -0.35, 1.3],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    crateMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.crate, crateMats, fogUniforms, { castShadow: false, receiveShadow: true })) {
    group.add(inst);
  }

  const wagonMats: THREE.Matrix4[] = [];
  for (const [x, z, ry] of [
    [331.5, 849.5, 0.45],
    [310.5, 892.0, -0.3],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(0.95);
    dummy.updateMatrix();
    wagonMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.wagon, wagonMats, fogUniforms, { castShadow: false, receiveShadow: true })) {
    group.add(inst);
  }

  // Fenced SE Livestock Pen (x: 332..352, z: 878..885)
  const fenceMats: THREE.Matrix4[] = [];
  const pen = { minX: 333, maxX: 351, minZ: 878, maxZ: 884 };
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
  for (const inst of createInstancedAsset(assets.fence, fenceMats, fogUniforms, { castShadow: false, receiveShadow: true })) {
    group.add(inst);
  }

  for (const [aniGltf, ax, az, ry, sc] of [
    [assets.cowGltf, 338.0, 881.0, 0.7, 0.38] as const,
    [assets.horseGltf, 345.5, 881.2, -0.85, 0.40] as const,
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
  };
}
