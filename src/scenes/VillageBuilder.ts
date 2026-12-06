import * as THREE from 'three';
import { ASHENFORD_BOUNDS, GATE_POS, WorldMap } from '../core/WorldMap.ts';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { createInstancedAsset, prepareMatteMaterials } from './InstancedHelper.ts';

export type VillageFacilityId = 'blacksmith' | 'apothecary' | 'stables' | 'wall';
export type UpgradeStage = 'ruin' | 'lv1' | 'lv2';

export interface VillageSlotHandle {
  id: VillageFacilityId;
  stage: UpgradeStage;
  setStage: (next: UpgradeStage) => void;
}

export interface VillageBuildResult {
  group: THREE.Group;
  slots: Record<VillageFacilityId, VillageSlotHandle>;
  lightAnchors: THREE.Vector3[];
  animMixers: THREE.AnimationMixer[];
}

export interface VillageAssetBank {
  wallWood: THREE.Object3D;
  wallStone: THREE.Object3D;
  wallDoor: THREE.Object3D;
  wallWindow: THREE.Object3D;
  wallBroken: THREE.Object3D;
  roofGable: THREE.Object3D;
  roofHigh: THREE.Object3D;
  chimney: THREE.Object3D;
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

function measureUnitMatrix(obj: THREE.Object3D): { offsetX: number; offsetZ: number; minY: number; sizeX: number; sizeY: number; sizeZ: number } {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  return {
    offsetX: -center.x,
    offsetZ: -center.z,
    minY: box.min.y,
    sizeX: Math.max(0.05, size.x),
    sizeY: Math.max(0.05, size.y),
    sizeZ: Math.max(0.05, size.z),
  };
}

export function buildAshenfordFortress(
  _map: WorldMap,
  assets: VillageAssetBank,
  fogUniforms: FogUniforms,
  cloneSkinned: (src: THREE.Object3D) => THREE.Object3D
): VillageBuildResult {
  const group = new THREE.Group();
  const lightAnchors: THREE.Vector3[] = [];
  const animMixers: THREE.AnimationMixer[] = [];
  const plateauY = 0.6;

  // Cobblestone plaza pavers inside Ashenford
  const plazaMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x4b4a46, roughness: 0.94, metalness: 0.05 }),
    fogUniforms
  );
  const plazaSlab = new THREE.Mesh(new THREE.BoxGeometry(24, 0.08, 22), plazaMat);
  plazaSlab.position.set(80, plateauY + 0.02, 197);
  plazaSlab.receiveShadow = true;
  group.add(plazaSlab);

  // 1. Closed 4-Sided Palisade Perimeter (x: 62..98, z: 184..210) with open North Gate (x ~ 80, z = 184)
  const wallBox = measureUnitMatrix(assets.wallWood);
  const segMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // Horizontal North & South walls
  for (let x = ASHENFORD_BOUNDS.minX + 1.0; x <= ASHENFORD_BOUNDS.maxX - 1.0; x += 1.6) {
    if (Math.abs(x - GATE_POS.x) > 2.6) {
      dummy.position.set(x, plateauY - wallBox.minY, ASHENFORD_BOUNDS.minZ);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(2.4, 2.8, 1.7);
      dummy.updateMatrix();
      segMatrices.push(dummy.matrix.clone());
    }
    dummy.position.set(x, plateauY - wallBox.minY, ASHENFORD_BOUNDS.maxZ);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(2.4, 2.8, 1.7);
    dummy.updateMatrix();
    segMatrices.push(dummy.matrix.clone());
  }

  // Vertical West & East walls
  for (let z = ASHENFORD_BOUNDS.minZ + 1.0; z <= ASHENFORD_BOUNDS.maxZ - 1.0; z += 1.6) {
    for (const x of [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxX]) {
      dummy.position.set(x, plateauY - wallBox.minY, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(2.4, 2.8, 1.7);
      dummy.updateMatrix();
      segMatrices.push(dummy.matrix.clone());
    }
  }
  for (const inst of createInstancedAsset(assets.wallWood, segMatrices, fogUniforms)) {
    group.add(inst);
  }

  // 2. 4 Corner Watchtowers + Twin Gatehouse Towers (Stone base + Timber upper + Roof)
  const towerMatStone = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x5c5b57, roughness: 0.9, metalness: 0.08 }), fogUniforms);
  const towerMatWood = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x563d28, roughness: 0.9, metalness: 0.05 }), fogUniforms);
  const towerRoofMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x452b20, roughness: 0.9, metalness: 0.06 }), fogUniforms);

  const cornerCoords: Array<[number, number, boolean]> = [
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, false],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, false],
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, false],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, false],
    [GATE_POS.x - 3.1, ASHENFORD_BOUNDS.minZ, true],
    [GATE_POS.x + 3.1, ASHENFORD_BOUNDS.minZ, true],
  ];

  for (const [tx, tz, isGate] of cornerCoords) {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, plateauY, tz);

    const w = isGate ? 1.9 : 2.5;
    const hBase = isGate ? 3.4 : 4.2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, hBase, w), towerMatStone);
    base.position.y = hBase * 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    tGroup.add(base);

    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 1.2, w + 0.35), towerMatWood);
    top.position.y = hBase + 0.6;
    top.castShadow = true;
    top.receiveShadow = true;
    tGroup.add(top);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.9, 1.8, 4), towerRoofMat);
    roof.position.y = hBase + 2.05;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tGroup.add(roof);

    if (isGate) {
      const brazier = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffaa44 })
      );
      brazier.position.set(tx < GATE_POS.x ? 1.15 : -1.15, 2.35, -0.95);
      tGroup.add(brazier);
      lightAnchors.push(new THREE.Vector3(tx + (tx < GATE_POS.x ? 1.15 : -1.15), plateauY + 2.5, tz - 1.0));
    }
    group.add(tGroup);
  }

  // Overhead Gatehouse Timber Crossbeam + Banner
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.7, 1.1), towerMatWood);
  lintel.position.set(GATE_POS.x, plateauY + 3.45, ASHENFORD_BOUNDS.minZ);
  lintel.castShadow = true;
  group.add(lintel);

  const banner = assets.banner.clone();
  prepareMatteMaterials(banner, fogUniforms, { tintHex: 0xc26e29, tintStrength: 0.35 });
  banner.position.set(GATE_POS.x, plateauY + 2.9, ASHENFORD_BOUNDS.minZ - 0.6);
  banner.scale.setScalar(1.8);
  group.add(banner);

  // 3. Helper to assemble sturdy multi-block Kenney/Procedural buildings cleanly
  const buildHouse = (
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    wallCol: number,
    roofCol: number,
    yaw = 0,
    damaged = false
  ): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, plateauY, z);
    g.rotation.y = yaw;

    const wMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: wallCol, roughness: 0.9, metalness: 0.05 }), fogUniforms);
    const trimMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.9, metalness: 0.05 }), fogUniforms);
    const rMat = applyFogOfWar(new THREE.MeshStandardMaterial({ color: roofCol, roughness: 0.88, metalness: 0.06 }), fogUniforms);

    const body = new THREE.Mesh(new THREE.BoxGeometry(width, damaged ? height * 0.72 : height, depth), wMat);
    body.position.y = (damaged ? height * 0.72 : height) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Timber beams
    const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.22, depth + 0.14), trimMat);
    beam.position.y = (damaged ? height * 0.7 : height) - 0.12;
    g.add(beam);

    // Gable / Pitched Roof (shifted/tilted slightly when 'ruin')
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.78, height * 0.72, 4), rMat);
    roof.position.y = (damaged ? height * 0.7 : height) + height * 0.34;
    roof.rotation.y = Math.PI / 4;
    if (damaged) {
      roof.scale.set(0.86, 0.68, 0.86);
      roof.rotation.z = 0.09;
    }
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);

    // Warm window glow strip facing plaza
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.8),
      new THREE.MeshBasicMaterial({ color: damaged ? 0x6b4b2a : 0xffb357 })
    );
    win.position.set(0, height * 0.42, depth * 0.5 + 0.03);
    g.add(win);

    return g;
  };

  // Fixed Ashenford Landmarks (NW Hall, N Granary, Storehouses)
  group.add(buildHouse(68.5, 192.5, 6.2, 5.2, 3.2, 0xb8ad97, 0x5c3629, Math.PI * 0.15, false)); // Ashenford Hall
  group.add(buildHouse(75.5, 204.2, 4.4, 3.8, 2.7, 0x9b8e78, 0x4f3b2b, 0, false)); // Granary Quarters
  group.add(buildHouse(85.2, 205.5, 4.2, 3.6, 2.6, 0x8f836f, 0x473628, 0, false)); // Guardhouse

  // Central Village Well (Kenney fountain) & Market Stalls
  const well = assets.fountain.clone();
  prepareMatteMaterials(well, fogUniforms);
  well.position.set(80, plateauY, 198);
  well.scale.setScalar(1.35);
  group.add(well);

  const stall1 = assets.stallRed.clone();
  prepareMatteMaterials(stall1, fogUniforms);
  stall1.position.set(84.2, plateauY, 195.6);
  stall1.scale.setScalar(2.1);
  stall1.rotation.y = -Math.PI / 3;
  group.add(stall1);

  const stall2 = assets.stallGreen.clone();
  prepareMatteMaterials(stall2, fogUniforms);
  stall2.position.set(75.8, plateauY, 195.8);
  stall2.scale.setScalar(2.1);
  stall2.rotation.y = Math.PI / 3;
  group.add(stall2);

  // Supply crates, barrels, campfire, parked town cart & lanterns
  const campfire = assets.campfire.clone();
  prepareMatteMaterials(campfire, fogUniforms);
  campfire.position.set(80, plateauY, 192.5);
  campfire.scale.setScalar(2.1);
  group.add(campfire);
  const campFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.72, 6),
    new THREE.MeshBasicMaterial({ color: 0xff9b33 })
  );
  campFlame.position.set(80, plateauY + 0.48, 192.5);
  group.add(campFlame);
  lightAnchors.push(new THREE.Vector3(80, plateauY + 1.4, 192.5));

  for (const [cx, cz, s] of [[73.5, 194.2, 1.4], [85.6, 198.2, 1.3], [78.4, 201.5, 1.2]]) {
    const cr = assets.crates.clone();
    prepareMatteMaterials(cr, fogUniforms);
    cr.position.set(cx, plateauY, cz);
    cr.scale.setScalar(s);
    group.add(cr);
  }
  const parkedCart = assets.cart.clone();
  prepareMatteMaterials(parkedCart, fogUniforms);
  parkedCart.position.set(85.2, plateauY, 191.5);
  parkedCart.scale.setScalar(1.9);
  parkedCart.rotation.y = 0.6;
  group.add(parkedCart);

  // 4. 4 Future-Proof Upgradeable Village Facility Slots (Day 1 starts on 'ruin')
  const makeSlot = (
    id: VillageFacilityId,
    x: number,
    z: number,
    rotY: number,
    w: number,
    d: number
  ): VillageSlotHandle => {
    const slotGroup = new THREE.Group();
    const ruinMesh = buildHouse(x, z, w, d, 2.8, 0x736b5f, 0x3b2d24, rotY, true);
    const lv1Mesh = buildHouse(x, z, w, d, 3.0, 0x9c8e78, 0x5c3629, rotY, false);
    const lv2Mesh = buildHouse(x, z, w + 0.6, d + 0.6, 3.5, 0xc2b296, 0x7a422b, rotY, false);
    slotGroup.add(ruinMesh, lv1Mesh, lv2Mesh);
    group.add(slotGroup);

    const handle: VillageSlotHandle = {
      id,
      stage: 'ruin',
      setStage: (next) => {
        handle.stage = next;
        ruinMesh.visible = next === 'ruin';
        lv1Mesh.visible = next === 'lv1';
        lv2Mesh.visible = next === 'lv2';
      },
    };
    handle.setStage('ruin');
    return handle;
  };

  const blacksmithSlot = makeSlot('blacksmith', 91.0, 192.2, -Math.PI * 0.15, 5.4, 4.6);
  const apothecarySlot = makeSlot('apothecary', 68.5, 203.2, Math.PI * 0.2, 5.0, 4.4);
  const stablesSlot = makeSlot('stables', 91.5, 203.8, -Math.PI * 0.25, 5.4, 4.4);
  const wallSlot: VillageSlotHandle = {
    id: 'wall',
    stage: 'ruin',
    setStage: (next) => {
      wallSlot.stage = next;
    },
  };
  lightAnchors.push(new THREE.Vector3(88.8, plateauY + 1.6, 192.8)); // Blacksmith forge glow

  // 5. Fenced Livestock Pen (SE inside fortress) with animated Cow & Horse
  const fenceMats: THREE.Matrix4[] = [];
  const penBox = { minX: 87.5, maxX: 95.5, minZ: 196.8, maxZ: 201.6 };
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
  for (const inst of createInstancedAsset(assets.fence, fenceMats, fogUniforms)) {
    group.add(inst);
  }

  for (const [aniGltf, ax, az, ry, sc] of [
    [assets.cowGltf, 90.0, 199.0, 0.7, 0.42] as const,
    [assets.horseGltf, 93.4, 199.4, -0.9, 0.44] as const,
  ]) {
    const model = cloneSkinned(aniGltf.scene);
    prepareMatteMaterials(model, fogUniforms);
    model.position.set(ax, plateauY, az);
    model.rotation.y = ry;
    model.scale.setScalar(sc);
    group.add(model);
    const clip = aniGltf.animations.find((c) => c.name === 'Idle') ?? aniGltf.animations[0];
    if (clip) {
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      animMixers.push(mixer);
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
    animMixers,
  };
}
