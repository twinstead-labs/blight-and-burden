import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASHENFORD_BOUNDS, GATE_POS, WorldMap } from '../core/WorldMap.ts';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { createInstancedAsset, ensureFloat32Attr, prepareMatteMaterials } from './InstancedHelper.ts';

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
  livestockUnits: LivestockAnimUnit[];
}

export interface VillageAssetBank {
  wallWood: THREE.Object3D;
  stallRed: THREE.Object3D;
  stallGreen: THREE.Object3D;
  fountain: THREE.Object3D;
  fence: THREE.Object3D;
  cart: THREE.Object3D;
  lantern: THREE.Object3D;
  banner: THREE.Object3D;
  crates: THREE.Object3D;
  barrel: THREE.Object3D;
  logs: THREE.Object3D;
  campfire: THREE.Object3D;
  cowGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
  horseGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] };
}

function measureUnitMinY(obj: THREE.Object3D): number {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  return box.min.y;
}

export function buildAshenfordFortress(
  _map: WorldMap,
  assets: VillageAssetBank,
  fogUniforms: FogUniforms,
  cloneSkinned: (src: THREE.Object3D) => THREE.Object3D
): VillageBuildResult {
  const group = new THREE.Group();
  const lightAnchors: THREE.Vector3[] = [];
  const livestockUnits: LivestockAnimUnit[] = [];
  const plateauY = 0.6;
  const dummy = new THREE.Object3D();

  // 1. Cobblestone Courtyard Cross-Walkways merged into 1 single draw call
  const cobbleMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x52504c, roughness: 0.94, metalness: 0.05 }),
    fogUniforms
  );
  const nsWalkGeo = new THREE.BoxGeometry(8, 0.07, 38).translate(130, plateauY + 0.02, 343);
  const ewWalkGeo = new THREE.BoxGeometry(44, 0.07, 7).translate(130, plateauY + 0.02, 344);
  const plazaGeo = new THREE.CylinderGeometry(7.2, 7.2, 0.08, 12).translate(130, plateauY + 0.025, 344);
  const cobbleMerged = mergeGeometries([nsWalkGeo, ewWalkGeo, plazaGeo], false);
  const cobbleMesh = new THREE.Mesh(cobbleMerged ?? nsWalkGeo, cobbleMat);
  cobbleMesh.receiveShadow = true;
  cobbleMesh.castShadow = false;
  group.add(cobbleMesh);

  // 2. Expanded Closed 4-Sided Palisade Perimeter (x: 102..158, z: 322..364) via InstancedMesh
  const wallMinY = measureUnitMinY(assets.wallWood);
  const segMatrices: THREE.Matrix4[] = [];

  for (let x = ASHENFORD_BOUNDS.minX + 1.0; x <= ASHENFORD_BOUNDS.maxX - 1.0; x += 1.6) {
    if (Math.abs(x - GATE_POS.x) > 3.2) {
      dummy.position.set(x, plateauY - wallMinY, ASHENFORD_BOUNDS.minZ);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(2.4, 2.9, 1.7);
      dummy.updateMatrix();
      segMatrices.push(dummy.matrix.clone());
    }
    dummy.position.set(x, plateauY - wallMinY, ASHENFORD_BOUNDS.maxZ);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(2.4, 2.9, 1.7);
    dummy.updateMatrix();
    segMatrices.push(dummy.matrix.clone());
  }

  for (let z = ASHENFORD_BOUNDS.minZ + 1.0; z <= ASHENFORD_BOUNDS.maxZ - 1.0; z += 1.6) {
    for (const x of [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxX]) {
      dummy.position.set(x, plateauY - wallMinY, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(2.4, 2.9, 1.7);
      dummy.updateMatrix();
      segMatrices.push(dummy.matrix.clone());
    }
  }
  for (const inst of createInstancedAsset(assets.wallWood, segMatrices, fogUniforms, { castShadow: true, receiveShadow: false })) {
    group.add(inst);
  }

  // 3. 4 Corner Watchtowers + Twin Gatehouse Towers (1 single vertex-colored InstancedMesh)
  const towerMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.08 }),
    fogUniforms
  );
  const towerWoodMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5d422c, roughness: 0.9, metalness: 0.05 }), fogUniforms);

  const cornerCoords: Array<[number, number, boolean]> = [
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, false],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, false],
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, false],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, false],
    [GATE_POS.x - 3.6, ASHENFORD_BOUNDS.minZ, true],
    [GATE_POS.x + 3.6, ASHENFORD_BOUNDS.minZ, true],
  ];

  const paintPart = (geom: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
    const g = geom.index ? geom.toNonIndexed() : geom;
    g.clearGroups();
    const pos = g.getAttribute('position');
    const c = new THREE.Color(hex);
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    }
    return g;
  };

  const baseGeo = paintPart(new THREE.BoxGeometry(2.6, 4.2, 2.6).translate(0, 2.1, 0), 0x62605b);
  const topGeo = paintPart(new THREE.BoxGeometry(3.0, 1.3, 3.0).translate(0, 4.85, 0), 0x5d422c);
  const roofGeo = paintPart(new THREE.ConeGeometry(2.3, 1.9, 4).rotateY(Math.PI / 4).translate(0, 6.4, 0), 0x4d3024);
  const mergedTowerGeo = mergeGeometries([baseGeo, topGeo, roofGeo], false) ?? baseGeo;

  const instTowers = new THREE.InstancedMesh(mergedTowerGeo, towerMat, cornerCoords.length);
  instTowers.castShadow = true;
  instTowers.receiveShadow = true;

  cornerCoords.forEach(([tx, tz, isGate], idx) => {
    const sXZ = isGate ? 0.8 : 1.0;
    const sY = isGate ? 0.86 : 1.0;
    dummy.position.set(tx, plateauY, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sXZ, sY, sXZ);
    dummy.updateMatrix();
    instTowers.setMatrixAt(idx, dummy.matrix);
  });
  instTowers.instanceMatrix.needsUpdate = true;
  instTowers.computeBoundingSphere();
  instTowers.frustumCulled = true;
  group.add(instTowers);

  // Gatehouse Lintel & Banner + Single North Gate Torch Light Anchor
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.75, 1.2), towerWoodMat);
  lintel.position.set(GATE_POS.x, plateauY + 3.55, ASHENFORD_BOUNDS.minZ);
  lintel.castShadow = false;
  group.add(lintel);
  lightAnchors.push(new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.2));

  const gateBanner = assets.banner.clone();
  prepareMatteMaterials(gateBanner, fogUniforms, { tintHex: 0xc26e29, tintStrength: 0.35, castShadow: false, receiveShadow: false });
  gateBanner.position.set(GATE_POS.x, plateauY + 2.9, ASHENFORD_BOUNDS.minZ - 0.7);
  gateBanner.scale.setScalar(1.9);
  group.add(gateBanner);

  // 4. All 8 Medieval Buildings & Upgradeable Wing Slots batched into 3 InstancedMeshes (walls, roofs, windows)
  const houseWallMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.05 }), fogUniforms);
  const houseRoofMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.06 }), fogUniforms);
  const houseWinMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const totalBuildings = 8;
  const houseWalls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), houseWallMat, totalBuildings);
  const houseRoofs = new THREE.InstancedMesh(new THREE.ConeGeometry(0.78, 1, 4).rotateY(Math.PI / 4), houseRoofMat, totalBuildings);
  const houseWindows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), houseWinMat, totalBuildings);
  houseWalls.castShadow = true;
  houseWalls.receiveShadow = true;
  houseRoofs.castShadow = true;
  houseRoofs.receiveShadow = true;
  houseWindows.castShadow = false;
  houseWindows.receiveShadow = false;

  const colScratch = new THREE.Color();
  const baseObj = new THREE.Object3D();
  const subObj = new THREE.Object3D();
  const combinedMat = new THREE.Matrix4();

  const setBuildingInstance = (
    idx: number,
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    wallCol: number,
    roofCol: number,
    yaw: number,
    damaged: boolean
  ) => {
    baseObj.position.set(x, plateauY, z);
    baseObj.rotation.set(0, yaw, 0);
    baseObj.scale.set(1, 1, 1);
    baseObj.updateMatrix();

    const h = damaged ? height * 0.72 : height;
    subObj.position.set(0, h * 0.5, 0);
    subObj.rotation.set(0, 0, 0);
    subObj.scale.set(width, h, depth);
    subObj.updateMatrix();
    combinedMat.multiplyMatrices(baseObj.matrix, subObj.matrix);
    houseWalls.setMatrixAt(idx, combinedMat);
    houseWalls.setColorAt(idx, colScratch.setHex(wallCol));

    const span = Math.max(width, depth);
    subObj.position.set(0, h + height * 0.32, 0);
    subObj.rotation.set(0, 0, damaged ? 0.09 : 0);
    subObj.scale.set(span * (damaged ? 0.86 : 1), height * 0.72 * (damaged ? 0.68 : 1), span * (damaged ? 0.86 : 1));
    subObj.updateMatrix();
    combinedMat.multiplyMatrices(baseObj.matrix, subObj.matrix);
    houseRoofs.setMatrixAt(idx, combinedMat);
    houseRoofs.setColorAt(idx, colScratch.setHex(roofCol));

    subObj.position.set(0, height * 0.4, depth * 0.5 + 0.04);
    subObj.rotation.set(0, 0, 0);
    subObj.scale.set(1.1, 0.85, 1);
    subObj.updateMatrix();
    combinedMat.multiplyMatrices(baseObj.matrix, subObj.matrix);
    houseWindows.setMatrixAt(idx, combinedMat);
    houseWindows.setColorAt(idx, colScratch.setHex(damaged ? 0x6b4b2a : 0xffb357));
  };

  const syncBuildingMeshes = () => {
    houseWalls.instanceMatrix.needsUpdate = true;
    houseRoofs.instanceMatrix.needsUpdate = true;
    houseWindows.instanceMatrix.needsUpdate = true;
    if (houseWalls.instanceColor) houseWalls.instanceColor.needsUpdate = true;
    if (houseRoofs.instanceColor) houseRoofs.instanceColor.needsUpdate = true;
    if (houseWindows.instanceColor) houseWindows.instanceColor.needsUpdate = true;
    houseWalls.computeBoundingSphere();
    houseRoofs.computeBoundingSphere();
    houseWindows.computeBoundingSphere();
  };

  setBuildingInstance(0, 110.5, 333.0, 7.0, 5.6, 3.4, 0xc2b69f, 0x61392b, Math.PI * 0.14, false); // Ashenford Hall
  setBuildingInstance(1, 121.0, 329.5, 5.0, 4.4, 2.9, 0x9e917b, 0x523c2c, 0, false); // North Watch Barracks
  setBuildingInstance(2, 122.0, 357.5, 5.2, 4.2, 2.8, 0xa89b84, 0x4d3a2c, Math.PI, false); // South Granary
  setBuildingInstance(3, 139.0, 357.5, 4.6, 4.0, 2.7, 0x968973, 0x573b2c, Math.PI, false); // Cottage East
  setBuildingInstance(4, 108.5, 344.0, 4.4, 3.8, 2.6, 0x8f836f, 0x473628, Math.PI / 2, false); // Cottage West

  const makeSlot = (
    id: VillageFacilityId,
    slotIdx: number,
    x: number,
    z: number,
    rotY: number,
    w: number,
    d: number
  ): VillageSlotHandle => {
    const handle: VillageSlotHandle = {
      id,
      stage: 'ruin',
      setStage: (next) => {
        handle.stage = next;
        if (next === 'ruin') setBuildingInstance(slotIdx, x, z, w, d, 3.0, 0x736b5f, 0x3b2d24, rotY, true);
        else if (next === 'lv1') setBuildingInstance(slotIdx, x, z, w, d, 3.2, 0x9c8e78, 0x5c3629, rotY, false);
        else setBuildingInstance(slotIdx, x, z, w + 0.8, d + 0.8, 3.7, 0xc2b296, 0x7a422b, rotY, false);
        syncBuildingMeshes();
      },
    };
    handle.setStage('ruin');
    return handle;
  };

  const blacksmithSlot = makeSlot('blacksmith', 5, 148.0, 333.0, -Math.PI * 0.16, 6.2, 5.2);
  const apothecarySlot = makeSlot('apothecary', 6, 112.0, 353.0, Math.PI * 0.2, 5.8, 4.8);
  const stablesSlot = makeSlot('stables', 7, 148.5, 355.0, -Math.PI * 0.24, 6.4, 5.0);
  const wallSlot: VillageSlotHandle = {
    id: 'wall',
    stage: 'ruin',
    setStage: (next) => {
      wallSlot.stage = next;
    },
  };
  group.add(houseWalls, houseRoofs, houseWindows);
  lightAnchors.push(new THREE.Vector3(145.5, plateauY + 1.8, 334.0)); // Blacksmith forge glow

  // Central Plaza Well + Campfire Hearth (decorative small props -> castShadow=false)
  const well = assets.fountain.clone();
  prepareMatteMaterials(well, fogUniforms, { castShadow: false, receiveShadow: false });
  well.position.set(130, plateauY, 344);
  well.scale.setScalar(1.45);
  group.add(well);

  const campfire = assets.campfire.clone();
  prepareMatteMaterials(campfire, fogUniforms, { castShadow: false, receiveShadow: false });
  campfire.position.set(130, plateauY, 337.5);
  campfire.scale.setScalar(2.2);
  group.add(campfire);
  const campFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.85, 6),
    new THREE.MeshBasicMaterial({ color: 0xff9b33 })
  );
  campFlame.position.set(130, plateauY + 0.52, 337.5);
  group.add(campFlame);
  lightAnchors.push(new THREE.Vector3(130, plateauY + 1.8, 337.5));

  // 5. Instanced Village Props (Market Stalls, Lantern Posts, Crates, Log Stacks)
  const stallRedMats: THREE.Matrix4[] = [];
  const stallGreenMats: THREE.Matrix4[] = [];
  for (const [x, z, ry] of [[136.5, 340.5, -Math.PI / 3], [136.5, 347.5, -Math.PI * 0.6]]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(2.1);
    dummy.updateMatrix();
    stallRedMats.push(dummy.matrix.clone());
  }
  for (const [x, z, ry] of [[123.5, 340.5, Math.PI / 3], [123.5, 347.5, Math.PI * 0.6]]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(2.1);
    dummy.updateMatrix();
    stallGreenMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.stallRed, stallRedMats, fogUniforms, { castShadow: false, receiveShadow: false })) group.add(inst);
  for (const inst of createInstancedAsset(assets.stallGreen, stallGreenMats, fogUniforms, { castShadow: false, receiveShadow: false })) group.add(inst);

  const crateMats: THREE.Matrix4[] = [];
  for (const [x, z, ry, s] of [
    [117.0, 336.5, 0.3, 1.4],
    [138.0, 336.0, -0.4, 1.3],
    [125.0, 351.0, 0.2, 1.3],
    [141.5, 335.5, 0.8, 1.4],
    [119.5, 353.5, -0.5, 1.3],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    crateMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.crates, crateMats, fogUniforms, { castShadow: false, receiveShadow: false })) group.add(inst);

  const lanternMats: THREE.Matrix4[] = [];
  for (const [x, z] of [
    [126.2, 331.0],
    [133.8, 331.0],
    [124.2, 344.0],
    [135.8, 344.0],
    [126.2, 354.0],
    [133.8, 354.0],
  ]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(2.2);
    dummy.updateMatrix();
    lanternMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.lantern, lanternMats, fogUniforms, { castShadow: false, receiveShadow: false })) group.add(inst);

  const logMats: THREE.Matrix4[] = [];
  for (const [x, z, ry] of [[143.0, 338.5, 0.2], [116.0, 350.0, 1.1]]) {
    dummy.position.set(x, plateauY, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(1.4);
    dummy.updateMatrix();
    logMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.logs, logMats, fogUniforms, { castShadow: false, receiveShadow: false })) group.add(inst);

  assets.cart.updateMatrixWorld(true);
  const cartGeoms: THREE.BufferGeometry[] = [];
  let cartMat: THREE.Material | null = null;
  assets.cart.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.geometry || !m.material) return;
    if (!cartMat) {
      const orig = Array.isArray(m.material) ? m.material[0] : m.material;
      cartMat = orig.clone();
      if (cartMat instanceof THREE.MeshStandardMaterial) {
        cartMat.roughness = Math.max(cartMat.roughness ?? 0.85, 0.85);
        cartMat.metalness = Math.min(cartMat.metalness ?? 0.1, 0.25);
      }
      applyFogOfWar(cartMat, fogUniforms);
    }
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.clearGroups();
    ensureFloat32Attr(g, 'position');
    ensureFloat32Attr(g, 'normal');
    ensureFloat32Attr(g, 'uv');
    g.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    cartGeoms.push(g);
  });
  const mergedCartGeom = cartGeoms.length > 0 ? mergeGeometries(cartGeoms, false) : null;
  if (mergedCartGeom && cartMat) {
    const parkedCart = new THREE.Mesh(mergedCartGeom, cartMat);
    parkedCart.castShadow = false;
    parkedCart.receiveShadow = false;
    parkedCart.position.set(136.5, plateauY, 333.5);
    parkedCart.scale.setScalar(2.0);
    parkedCart.rotation.y = 0.55;
    group.add(parkedCart);
  } else {
    const parkedCart = assets.cart.clone();
    prepareMatteMaterials(parkedCart, fogUniforms, { castShadow: false, receiveShadow: false });
    parkedCart.position.set(136.5, plateauY, 333.5);
    parkedCart.scale.setScalar(2.0);
    parkedCart.rotation.y = 0.55;
    group.add(parkedCart);
  }

  // 6. Fenced SE Livestock Pen (castShadow = false on low fences & animals)
  const fenceMats: THREE.Matrix4[] = [];
  const penBox = { minX: 141.0, maxX: 155.0, minZ: 344.5, maxZ: 350.5 };
  for (let x = penBox.minX + 0.8; x <= penBox.maxX - 0.8; x += 1.6) {
    for (const z of [penBox.minZ, penBox.maxZ]) {
      dummy.position.set(x, plateauY, z);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(1.6, 1.5, 1.5);
      dummy.updateMatrix();
      fenceMats.push(dummy.matrix.clone());
    }
  }
  for (let z = penBox.minZ + 0.8; z <= penBox.maxZ - 0.8; z += 1.6) {
    dummy.position.set(penBox.minX, plateauY, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1.6, 1.5, 1.5);
    dummy.updateMatrix();
    fenceMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.fence, fenceMats, fogUniforms, { castShadow: false, receiveShadow: false })) {
    group.add(inst);
  }

  for (const [aniGltf, ax, az, ry, sc] of [
    [assets.cowGltf, 145.0, 347.5, 0.7, 0.44] as const,
    [assets.horseGltf, 150.5, 347.8, -0.9, 0.46] as const,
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
    livestockUnits,
  };
}
