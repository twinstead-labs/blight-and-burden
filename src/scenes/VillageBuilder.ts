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
  wallArch: THREE.Object3D;
  roof4x6: THREE.Object3D;
  crate: THREE.Object3D;
  wagon: THREE.Object3D;
  fence: THREE.Object3D;
  cowGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
  horseGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
}

interface HousePlacement {
  slotId?: VillageFacilityId;
  cx: number;
  cz: number;
  wSegs: 2 | 3; // 2 -> 4m, 3 -> 6m
  dSegs: 3; // 3 -> 6m
  rotY: number;
  chimney?: boolean;
}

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

  // 1. Cobblestone Courtyard Cross-Walkways & Central Plaza with procedural paver texture (1 draw call)
  const cobCan = document.createElement('canvas');
  cobCan.width = 128;
  cobCan.height = 128;
  const cCtx = cobCan.getContext('2d')!;
  cCtx.fillStyle = '#47433e';
  cCtx.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 8; row++) {
    const off = (row % 2) * 8;
    for (let col = -1; col < 8; col++) {
      const shade = 78 + (((row * 7 + col * 13) & 7) * 5);
      cCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 9})`;
      cCtx.fillRect(col * 16 + off + 1, row * 16 + 1, 14, 14);
    }
  }
  const cobTex = new THREE.CanvasTexture(cobCan);
  cobTex.wrapS = THREE.RepeatWrapping;
  cobTex.wrapT = THREE.RepeatWrapping;
  cobTex.repeat.set(16, 16);
  cobTex.colorSpace = THREE.SRGBColorSpace;

  const cobbleMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ map: cobTex, color: 0xbcb6aa, roughness: 0.94, metalness: 0.04 }),
    fogUniforms
  );
  const nsWalkGeo = new THREE.BoxGeometry(10, 0.08, 56).translate(GATE_POS.x, plateauY + 0.02, 577);
  const ewWalkGeo = new THREE.BoxGeometry(68, 0.08, 8).translate(GATE_POS.x, plateauY + 0.02, 578);
  const plazaGeo = new THREE.CylinderGeometry(10.5, 10.5, 0.09, 16).translate(GATE_POS.x, plateauY + 0.025, 578);
  const cobbleMerged = mergeGeometries([nsWalkGeo, ewWalkGeo, plazaGeo], false);
  const cobbleMesh = new THREE.Mesh(cobbleMerged ?? nsWalkGeo, cobbleMat);
  cobbleMesh.receiveShadow = true;
  cobbleMesh.castShadow = false;
  group.add(cobbleMesh);

  // 2. Closed 4-Sided Stone/Brick Fortress Perimeter (80x60m, open 11m North Gate @ x=210, z=548)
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
    tintStrength: 0.28,
    castShadow: true,
    receiveShadow: true,
  })) {
    group.add(inst);
  }

  // Gate Arch spanning North Gate opening
  const gateArch = assets.wallArch.clone();
  prepareMatteMaterials(gateArch, fogUniforms, { tintHex: 0x5c402a, tintStrength: 0.3, castShadow: false, receiveShadow: false });
  gateArch.position.set(GATE_POS.x, plateauY + 0.5, ASHENFORD_BOUNDS.minZ);
  gateArch.scale.set(4.8, 1.35, 3.2);
  group.add(gateArch);

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push(gatePos);
  firePositions.push(gatePos);

  // 3. 4 Corner Watchtowers + 2 North Gatehouse Towers sharing lightweight merged timber/stone caps
  const towerStoneMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x615d57, roughness: 0.92, metalness: 0.06 }),
    fogUniforms
  );
  const towerCapMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x5c3b2e, roughness: 0.9, metalness: 0.06 }),
    fogUniforms
  );
  const towerPositions: Array<[number, number, number]> = [
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, 1.0],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, 1.0],
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, 1.0],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, 1.0],
    [GATE_POS.x - 5.2, ASHENFORD_BOUNDS.minZ, 0.85],
    [GATE_POS.x + 5.2, ASHENFORD_BOUNDS.minZ, 0.85],
  ];
  const towerBaseInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.8, 5.2, 3.8).translate(0, 2.6, 0), towerStoneMat, towerPositions.length);
  towerBaseInst.castShadow = true;
  towerBaseInst.receiveShadow = true;
  towerBaseInst.frustumCulled = true;

  const cornerCapGeo = mergeGeometries([
    new THREE.BoxGeometry(4.3, 0.7, 4.3).translate(0, 0.35, 0),
    new THREE.ConeGeometry(3.2, 2.6, 4).rotateY(Math.PI / 4).translate(0, 2.0, 0),
  ], false);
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

  // 4. 9 Varied Medieval Houses batched into shared Quaternius InstancedMesh pools (4x6 + 6x6)
  const placements: HousePlacement[] = [
    { cx: 181.5, cz: 562.5, wSegs: 3, dSegs: 3, rotY: Math.PI / 2, chimney: true }, // Ashenford Hall
    { cx: 192.0, cz: 560.5, wSegs: 3, dSegs: 3, rotY: 0 }, // Watch Barracks
    { cx: 192.5, cz: 593.5, wSegs: 3, dSegs: 3, rotY: Math.PI }, // Granary
    { cx: 181.0, cz: 576.0, wSegs: 2, dSegs: 3, rotY: Math.PI / 2 }, // West Guard Cottage
    { cx: 225.5, cz: 560.5, wSegs: 2, dSegs: 3, rotY: 0 }, // NE Chandler
    { cx: 225.5, cz: 593.5, wSegs: 2, dSegs: 3, rotY: Math.PI }, // SE Wainwright House
    { slotId: 'blacksmith', cx: 235.5, cz: 562.5, wSegs: 3, dSegs: 3, rotY: -Math.PI / 2, chimney: true },
    { slotId: 'apothecary', cx: 182.0, cz: 593.5, wSegs: 3, dSegs: 3, rotY: Math.PI / 2, chimney: true },
    { slotId: 'stables', cx: 236.5, cz: 593.5, wSegs: 3, dSegs: 3, rotY: -Math.PI / 2 },
  ];

  const straightMats: THREE.Matrix4[] = [];
  const doorMats: THREE.Matrix4[] = [];
  const roof4x6Mats: THREE.Matrix4[] = [];

  const slotRoofMeta = new Map<VillageFacilityId, { kind: '4x6'; idx: number; baseMatrix: THREE.Matrix4 }>();
  const parentObj = new THREE.Object3D();
  const childObj = new THREE.Object3D();
  const combined = new THREE.Matrix4();

  for (const h of placements) {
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
      if (ix === Math.floor(h.wSegs / 2)) doorMats.push(combined.clone());
      else straightMats.push(combined.clone());

      childObj.position.set(lx, 0, -depth * 0.5);
      childObj.rotation.set(0, Math.PI, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      straightMats.push(combined.clone());
    }

    for (let iz = 0; iz < h.dSegs; iz++) {
      const lz = -depth * 0.5 + 1.0 + iz * 2.0;

      childObj.position.set(-width * 0.5, 0, lz);
      childObj.rotation.set(0, -Math.PI / 2, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      straightMats.push(combined.clone());

      childObj.position.set(width * 0.5, 0, lz);
      childObj.rotation.set(0, Math.PI / 2, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      combined.multiplyMatrices(parentObj.matrix, childObj.matrix);
      straightMats.push(combined.clone());
    }

    childObj.position.set(0, 3.12, 0);
    childObj.rotation.set(0, 0, 0);
    childObj.scale.set(h.wSegs === 3 ? 1.45 : 1, 1, 1);
    childObj.updateMatrix();
    combined.multiplyMatrices(parentObj.matrix, childObj.matrix);

    const idx = roof4x6Mats.length;
    roof4x6Mats.push(combined.clone());
    if (h.slotId) slotRoofMeta.set(h.slotId, { kind: '4x6', idx, baseMatrix: combined.clone() });
  }

  for (const [src, mats] of [
    [assets.wallPlaster, straightMats],
    [assets.wallPlasterDoor, doorMats],
  ] as const) {
    for (const inst of createInstancedAsset(src, mats, fogUniforms, { castShadow: false, receiveShadow: true })) {
      group.add(inst);
    }
  }

  const roofInstByKind: Record<'4x6', THREE.InstancedMesh[]> = {
    '4x6': createInstancedAsset(assets.roof4x6, roof4x6Mats, fogUniforms, { tintHex: 0x5c3e32, tintStrength: 0.22, castShadow: false, receiveShadow: false }),
  };
  for (const list of Object.values(roofInstByKind)) {
    for (const inst of list) group.add(inst);
  }

  // Upgradeable VillageSlots API (Blacksmith, Apothecary, Stables, Wall)
  const ruinTilt = new THREE.Matrix4().makeRotationZ(0.08).multiply(new THREE.Matrix4().makeTranslation(0, -0.35, 0));
  const lv2Scale = new THREE.Matrix4().makeScale(1.04, 1.12, 1.04);
  const tmpMat = new THREE.Matrix4();

  const makeSlot = (id: VillageFacilityId): VillageSlotHandle => {
    const handle: VillageSlotHandle = {
      id,
      stage: 'ruin',
      setStage: (next) => {
        handle.stage = next;
        const meta = slotRoofMeta.get(id);
        if (!meta) return;
        const targetInsts = roofInstByKind[meta.kind];
        if (next === 'ruin') tmpMat.multiplyMatrices(meta.baseMatrix, ruinTilt);
        else if (next === 'lv1') tmpMat.copy(meta.baseMatrix);
        else tmpMat.multiplyMatrices(meta.baseMatrix, lv2Scale);
        for (const inst of targetInsts) {
          inst.setMatrixAt(meta.idx, tmpMat);
          inst.instanceMatrix.needsUpdate = true;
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

  // Forge Glow Light & Fire Anchor beside Blacksmith
  const forgePos = new THREE.Vector3(229.5, plateauY + 1.5, 563.0);
  lightAnchors.push(forgePos);
  firePositions.push(forgePos);

  // 5. Central Plaza Stone Well + Campfire Hearth
  const wellMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x625f5a, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const wellGeo = mergeGeometries(
    [
      new THREE.CylinderGeometry(1.55, 1.75, 1.15, 10).translate(GATE_POS.x, plateauY + 0.58, 578),
      new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(GATE_POS.x - 1.2, plateauY + 1.6, 578),
      new THREE.CylinderGeometry(0.16, 0.16, 2.2, 6).translate(GATE_POS.x + 1.2, plateauY + 1.6, 578),
      new THREE.ConeGeometry(1.9, 1.2, 4).rotateY(Math.PI / 4).translate(GATE_POS.x, plateauY + 3.1, 578),
    ],
    false
  );
  if (wellGeo) {
    const wellMesh = new THREE.Mesh(wellGeo, wellMat);
    wellMesh.castShadow = false;
    wellMesh.receiveShadow = true;
    group.add(wellMesh);
  }

  const hearthPos = new THREE.Vector3(GATE_POS.x, plateauY + 1.1, 567.5);
  const hearthRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.16, 5, 10).rotateX(Math.PI / 2),
    wellMat
  );
  hearthRing.position.set(hearthPos.x, plateauY + 0.12, hearthPos.z);
  group.add(hearthRing);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.92, 6),
    new THREE.MeshBasicMaterial({ color: 0xff9b33 })
  );
  flame.position.set(hearthPos.x, plateauY + 0.48, hearthPos.z);
  group.add(flame);
  flameMeshes.push(flame);
  lightAnchors.push(hearthPos);
  firePositions.push(hearthPos);

  // 6. Instanced Crates, Parked Supply Wagons & SE Livestock Pen
  const crateMats: THREE.Matrix4[] = [];
  for (const [x, z, ry, s] of [
    [198.5, 564.0, 0.25, 1.25],
    [220.5, 564.0, -0.4, 1.2],
    [199.5, 586.0, 0.5, 1.25],
    [220.0, 586.0, -0.2, 1.25],
    [203.0, 554.0, 0.1, 1.3],
    [217.0, 554.0, -0.35, 1.3],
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
    [219.5, 557.5, 0.45],
    [200.5, 597.5, -0.3],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(0.92);
    dummy.updateMatrix();
    wagonMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.wagon, wagonMats, fogUniforms, { castShadow: false, receiveShadow: true })) {
    group.add(inst);
  }

  // Fenced SE Livestock Pen (x: 226..244, z: 580..586)
  const fenceMats: THREE.Matrix4[] = [];
  const pen = { minX: 226, maxX: 244, minZ: 580, maxZ: 586 };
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
    [assets.cowGltf, 231.0, 583.0, 0.7, 0.38] as const,
    [assets.horseGltf, 238.5, 583.2, -0.85, 0.40] as const,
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
