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

  // 1. 4-Sided Remastered Stone Fortress Perimeter (100x68m, open 11m+ North Gate @ x=400, z=980)
  const fortressWallMats: THREE.Matrix4[] = [];
  for (let x = ASHENFORD_BOUNDS.minX + 4.0; x <= ASHENFORD_BOUNDS.maxX - 4.0; x += 7.6) {
    if (Math.abs(x - GATE_POS.x) >= 7.2) {
      dummy.position.set(x, plateauY - 0.15, ASHENFORD_BOUNDS.minZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.98, 0.96, 0.92);
      dummy.updateMatrix();
      fortressWallMats.push(dummy.matrix.clone());
    }
    dummy.position.set(x, plateauY - 0.15, ASHENFORD_BOUNDS.maxZ);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.scale.set(0.98, 0.96, 0.92);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());
  }
  for (let z = ASHENFORD_BOUNDS.minZ + 4.0; z <= ASHENFORD_BOUNDS.maxZ - 4.0; z += 7.6) {
    dummy.position.set(ASHENFORD_BOUNDS.minX, plateauY - 0.15, z);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(0.98, 0.96, 0.92);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());

    dummy.position.set(ASHENFORD_BOUNDS.maxX, plateauY - 0.15, z);
    dummy.rotation.set(0, -Math.PI / 2, 0);
    dummy.scale.set(0.98, 0.96, 0.92);
    dummy.updateMatrix();
    fortressWallMats.push(dummy.matrix.clone());
  }
  for (const inst of createInstancedAsset(assets.remasterWall, fortressWallMats, fogUniforms, {
    castShadow: false,
    receiveShadow: true,
    frustumCulled: false,
  })) {
    const mats = Array.isArray(inst.material) ? inst.material : [inst.material];
    for (const m of mats) {
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (m as THREE.MeshStandardMaterial).color.setRGB(1.42, 1.38, 1.30);
      }
    }
    group.add(inst);
  }

  // Sturdy Stone & Timber Overhead North Gate Lintel spanning between flanking watchtowers (100% open underneath)
  const gateLintStoneMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x625a50, roughness: 0.92, metalness: 0.05 }),
    fogUniforms
  );
  const gateLintTimberMat = applyFogOfWar(
    new THREE.MeshStandardMaterial({ color: 0x4b3320, roughness: 0.9, metalness: 0.04 }),
    fogUniforms
  );
  const gateLintBeam = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.15, 2.2), gateLintStoneMat);
  gateLintBeam.position.set(GATE_POS.x, plateauY + 4.35, ASHENFORD_BOUNDS.minZ);
  const gateLintTrim = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.34, 2.55), gateLintTimberMat);
  gateLintTrim.position.set(GATE_POS.x, plateauY + 3.72, ASHENFORD_BOUNDS.minZ);
  group.add(gateLintBeam, gateLintTrim);

  const gatePos = new THREE.Vector3(GATE_POS.x, plateauY + 2.8, ASHENFORD_BOUNDS.minZ - 1.5);
  lightAnchors.push(gatePos);

  // 2. 6 Remastered Stone Watchtowers (4 corners + 2 flanking North Gate towers leaving wide ~8.6m corridor)
  const towerPositions: Array<[number, number, number, number]> = [
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.minZ, 1.02, 0],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.minZ, 1.02, Math.PI * 0.5],
    [ASHENFORD_BOUNDS.minX, ASHENFORD_BOUNDS.maxZ, 1.02, -Math.PI * 0.5],
    [ASHENFORD_BOUNDS.maxX, ASHENFORD_BOUNDS.maxZ, 1.02, Math.PI],
    [GATE_POS.x - 7.4, ASHENFORD_BOUNDS.minZ, 0.88, 0],
    [GATE_POS.x + 7.4, ASHENFORD_BOUNDS.minZ, 0.88, 0],
  ];
  const towerMats: THREE.Matrix4[] = towerPositions.map(([tx, tz, sc, ry]) => {
    dummy.position.set(tx, plateauY - 0.15, tz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  });
  for (const inst of createInstancedAsset(assets.remasterTower, towerMats, fogUniforms, {
    castShadow: false,
    receiveShadow: true,
    frustumCulled: false,
  })) {
    const mats = Array.isArray(inst.material) ? inst.material : [inst.material];
    for (const m of mats) {
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (m as THREE.MeshStandardMaterial).color.setRGB(1.42, 1.38, 1.30);
      }
    }
    group.add(inst);
  }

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
