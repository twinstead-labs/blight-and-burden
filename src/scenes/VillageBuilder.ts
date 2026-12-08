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
  cowGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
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
      { cx: w.cx, cz: w.cz, wSegs: 2, dSegs: 3, rotY: w.rotY, roofTintHex: 0xdfd4c6 },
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

  // Blacksmith Anvil, Forge Hearth & Smoldering Ember
  const forgePos = new THREE.Vector3(smithyFac.cx - 2.4, plateauY + 1.2, smithyFac.cz + 0.5);
  lightAnchors.push(forgePos);
  firePositions.push(forgePos);
  const smithyEmber = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.72, 6), new THREE.MeshBasicMaterial({ color: 0xff7b29 }));
  smithyEmber.position.set(forgePos.x, plateauY + 0.45, forgePos.z);
  group.add(smithyEmber);
  flameMeshes.push(smithyEmber);

  // Apothecary Amber Vial Glow + Hearth Anchor
  const apothPos = new THREE.Vector3(apothFac.cx + 2.2, plateauY + 1.2, apothFac.cz - 0.6);
  lightAnchors.push(apothPos);
  const apothGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: 0xf4a83b }));
  apothGlow.position.set(apothPos.x, plateauY + 0.78, apothPos.z);
  group.add(apothGlow);

  // 5. Market Canopies framing the central cobblestone well plaza
  const canopySpecs: Array<[number, number, number]> = [
    [390.5, 1007.5, 0.28],
    [409.5, 1008.0, -0.24],
    [391.0, 1020.5, -0.20],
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
  for (const inst of createInstancedAsset(assets.overhangPlaster, canopyMats, fogUniforms, { tintHex: 0x8b4c39, tintStrength: 0.35, castShadow: false, receiveShadow: false, frustumCulled: true })) {
    group.add(inst);
  }

  // 6. Merged Garrison Prop Geometry (Well + Hearth Ring + Canopy Posts + Blacksmith Anvil + Stables Hay/Trough + Gate Weapon Rack -> 1 draw call!)
  const hearthPos = new THREE.Vector3(WELL_POS.x, plateauY + 1.1, WELL_POS.z - 8.5);
  const wellMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const paintPart = (rawGeo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    const pos = g.getAttribute('position');
    const c = new THREE.Color(hex);
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    }
    return g;
  };
  const wellGeo = mergeGeometries(
    [
      // Central Stone Well
      paintPart(new THREE.CylinderGeometry(1.55, 1.75, 1.15, 10).translate(WELL_POS.x, plateauY + 0.58, WELL_POS.z), 0x67645e),
      paintPart(new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(WELL_POS.x - 1.2, plateauY + 1.6, WELL_POS.z), 0x5c3e26),
      paintPart(new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(WELL_POS.x + 1.2, plateauY + 1.6, WELL_POS.z), 0x5c3e26),
      paintPart(new THREE.ConeGeometry(1.9, 1.2, 4).rotateY(Math.PI / 4).translate(WELL_POS.x, plateauY + 3.1, WELL_POS.z), 0x6f4a37),
      // Hearth ring
      paintPart(new THREE.TorusGeometry(0.65, 0.16, 5, 10).rotateX(Math.PI / 2).translate(hearthPos.x, plateauY + 0.12, hearthPos.z), 0x5a554f),
      // Market canopy timber legs
      ...canopyPostGeos.map((cg) => paintPart(cg, 0x563924)),
      // Blacksmith stone hearth base + iron anvil
      paintPart(new THREE.BoxGeometry(1.3, 0.65, 1.1).translate(forgePos.x, plateauY + 0.32, forgePos.z), 0x524c48),
      paintPart(new THREE.BoxGeometry(0.75, 0.55, 0.42).translate(smithyFac.cx - 1.2, plateauY + 0.55, smithyFac.cz + 1.6), 0x3b4048),
      // Stables golden hay bales & wooden trough
      paintPart(new THREE.CylinderGeometry(0.52, 0.52, 0.95, 7).rotateZ(Math.PI / 2).translate(stablesFac.cx - 4.8, plateauY + 0.48, stablesFac.cz - 1.2), 0xc9a84c),
      paintPart(new THREE.CylinderGeometry(0.48, 0.48, 0.9, 7).rotateZ(Math.PI / 2).translate(stablesFac.cx - 3.6, plateauY + 0.45, stablesFac.cz - 1.4), 0xc29e44),
      paintPart(new THREE.BoxGeometry(1.9, 0.42, 0.65).translate(stablesFac.cx + 2.8, plateauY + 0.21, stablesFac.cz + 1.5), 0x5c3e26),
      // North Gate guard brazier bowl + timber weapon rack
      paintPart(new THREE.BoxGeometry(1.6, 1.3, 0.35).translate(GATE_POS.x - 4.4, plateauY + 0.65, ASHENFORD_BOUNDS.minZ + 3.5), 0x583c26),
      paintPart(new THREE.CylinderGeometry(0.45, 0.32, 0.55, 7).translate(GATE_POS.x + 4.4, plateauY + 0.28, ASHENFORD_BOUNDS.minZ + 2.8), 0x3c4048),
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

  // 7. Instanced Crates, Parked Supply Wagons, 7 Village Shade Trees & SE Livestock Pen
  const crateMats: THREE.Matrix4[] = [];
  for (const [x, z, ry, s] of [
    [390.5, 1007.5, 0.25, 1.25],
    [409.5, 1008.0, -0.4, 1.2],
    [391.0, 1020.5, 0.5, 1.25],
    [apothFac.cx + 2.0, apothFac.cz - 0.5, 0.3, 1.2],
    [394.5, 986.5, 0.1, 1.3],
    [406.0, 986.5, -0.35, 1.3],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    crateMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.crate, crateMats, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true })) {
    group.add(inst);
  }

  const wagonMats: THREE.Matrix4[] = [];
  for (const [x, z, ry] of [
    [416.0, 1006.5, 0.55],
    [388.5, 1033.5, -0.4],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(0.95);
    dummy.updateMatrix();
    wagonMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.wagon, wagonMats, fogUniforms, { castShadow: false, receiveShadow: true, frustumCulled: true })) {
    group.add(inst);
  }

  // 7 Garrison Courtyard Shade Trees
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

  for (const [aniGltf, ax, az, ry, sc] of [
    [assets.cowGltf, 431.0, 1024.0, 0.7, 0.38] as const,
    [assets.horseGltf, 438.0, 1024.5, -0.85, 0.40] as const,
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
