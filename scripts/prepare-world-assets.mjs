import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, normals, prune, quantize, resample, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const require = createRequire(import.meta.url);
const fbx2gltfConvert = require('fbx2gltf');

const ROOT = process.cwd();
const RAW_3D = path.join(ROOT, 'raw_assets', '3D');
const RAW_MIXAMO_CHARS = path.join(RAW_3D, 'Mixamo', 'characters');
const RAW_MIXAMO_ANIMS = path.join(RAW_3D, 'Mixamo', 'animations');
const RAW_VILLAGE = path.join(RAW_3D, 'Quaternius_Village', 'Medieval Village MegaKit[Standard]', 'glTF');
const RAW_NATURE = path.join(RAW_3D, 'Quaternius_Nature', 'glTF');
const RAW_NPC_OUTFITS = path.join(
  RAW_3D,
  'Quaternius_Modular_NPC',
  'Modular Character Outfits - Fantasy[Standard]',
  'Exports',
  'glTF (Godot-Unreal)',
  'Outfits'
);
const RAW_UAL = path.join(
  RAW_3D,
  'Quaternius_Anim_Lib',
  'Universal Animation Library[Standard]',
  'Unreal-Godot',
  'UAL1_Standard.glb'
);
const RAW_ANIMALS = path.join(RAW_3D, 'Quaternius_Animals');
const RAW_POLYHAVEN = path.join(ROOT, 'raw_assets', 'textures', 'polyhaven');

const DELTA_30E_PROPS = [
  // Stuffin3D_Ruins (CC0)
  { id: 'ruin_castle', src: 'Stuffin3D_Ruins/medieval-castle-ruin.glb', targetH: 7.5, targetTris: 2200, maxTex: 1024 },
  { id: 'ruin_stone_house', src: 'Stuffin3D_Ruins/medieval-stone-house-ruin.glb', targetH: 4.5, targetTris: 1800, maxTex: 1024 },
  { id: 'ruin_forge', src: 'Stuffin3D_Ruins/forge-medieval.glb', targetH: 3.2, targetTris: 1800, maxTex: 1024 },
  { id: 'ruin_well', src: 'Stuffin3D_Ruins/chateau-well.glb', targetH: 3.0, targetTris: 1400, maxTex: 1024 },

  // Stuffin3D_Village (CC0)
  { id: 'village_cart', src: 'Stuffin3D_Village/medieval-covered-wagon.glb', targetH: 2.4, targetTris: 1800, maxTex: 1024 },
  { id: 'village_stall', src: 'Stuffin3D_Village/medieval-market-stall.glb', targetH: 2.9, targetTris: 1400, maxTex: 1024 },
  { id: 'village_barrel', src: 'Stuffin3D_Village/rustic-hemp-barrel.glb', targetH: 1.0, targetTris: 450, maxTex: 512 },
  { id: 'village_crate', src: 'Stuffin3D_Village/medieval-wooden-crate.glb', targetH: 0.95, targetTris: 350, maxTex: 512 },

  // AgentOnAir_Props (CC0)
  { id: 'prop_firewood', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_33_Firewood.glb', targetH: 0.55, targetTris: 450, maxTex: 512 },
  { id: 'prop_lantern', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_28_Lantern.glb', targetH: 0.55, targetTris: 450, maxTex: 512 },
  { id: 'prop_banner', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_12_Banner.glb', targetH: 2.6, targetTris: 500, maxTex: 512 },
  { id: 'prop_barrel_tap', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_50_BarrelTap.glb', targetH: 1.0, targetTris: 500, maxTex: 512 },
  { id: 'prop_anvil', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_20_Anvil.glb', targetH: 0.95, targetTris: 450, maxTex: 512 },
  { id: 'prop_grindstone', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_21_Grindstone.glb', targetH: 1.1, targetTris: 500, maxTex: 512 },
  { id: 'prop_cauldron', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_32_Cauldron.glb', targetH: 0.95, targetTris: 500, maxTex: 512 },
  { id: 'prop_potions', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_40_Potions.glb', targetH: 0.45, targetTris: 450, maxTex: 512 },
  { id: 'prop_hay_bale', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_25_HayBale.glb', targetH: 0.9, targetTris: 450, maxTex: 512 },
  { id: 'prop_water_trough', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_26_WaterTrough.glb', targetH: 0.75, targetTris: 450, maxTex: 512 },
  { id: 'prop_weapon_rack', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_11_WeaponRack.glb', targetH: 1.75, targetTris: 550, maxTex: 512 },
  { id: 'prop_training_dummy', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_45_TrainingDummy.glb', targetH: 1.85, targetTris: 550, maxTex: 512 },
  { id: 'prop_archery_target', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_46_ArcheryTarget.glb', targetH: 1.75, targetTris: 500, maxTex: 512 },
  { id: 'prop_signpost', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_42_Signpost.glb', targetH: 2.3, targetTris: 450, maxTex: 512 },
  { id: 'prop_shield', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_02_ShieldHeater.glb', targetH: 0.95, targetTris: 400, maxTex: 512 },
  { id: 'prop_spear', src: 'AgentOnAir_Props/Medieval_50/glb/Medieval_06_Spear.glb', targetH: 2.3, targetTris: 400, maxTex: 512 },

  // Stuffin3D_Foliage (CC0)
  { id: 'foliage_bush', src: 'Stuffin3D_Foliage/mediterranean-compact-bush.glb', targetH: 1.15, targetTris: 550, maxTex: 512 },
  { id: 'foliage_wildflowers', src: 'Stuffin3D_Foliage/field-flowers-varied.glb', targetH: 0.65, targetTris: 550, maxTex: 512 },

  // MurkyDev_SiegeCamp (Free Commercial)
  { id: 'siege_ballista', src: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Siege/SM_Ballista_01_Lite.fbx', targetH: 2.2, targetTris: 2000, maxTex: 1024, fallbackTex: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Siege/T_SiegeCamp_Palette.png' },
  { id: 'siege_tent', src: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Tents/SM_Tent_A_Red_Lite.fbx', targetH: 2.8, targetTris: 1400, maxTex: 1024, fallbackTex: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Tents/T_SiegeCamp_Palette.png' },
  { id: 'siege_barricade', src: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Fortification/SM_Palisade_Wall_01_Lite.fbx', targetH: 2.1, targetTris: 900, maxTex: 512, fallbackTex: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Fortification/T_SiegeCamp_Palette.png' },
  { id: 'siege_weapon_rack', src: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Weapons/SM_WeaponRack_01_Lite.fbx', targetH: 1.75, targetTris: 600, maxTex: 512, fallbackTex: 'MurkyDev_SiegeCamp/MedievalSiegeCamp_Free_v1.0/FBX_Lite/Weapons/T_SiegeCamp_Palette.png' },

  // AssetQuest_Mushrooms (CC0)
  { id: 'mush_amethyst', src: 'AssetQuest_Mushrooms/Meshes/Amethyst_Deceiver_Group_1.fbx', targetH: 0.85, targetTris: 550, maxTex: 512, fallbackTex: 'AssetQuest_Mushrooms/Textures/Mushrooms_C.png' },
  { id: 'mush_conk', src: 'AssetQuest_Mushrooms/Meshes/Artists_Conk_Group_1.fbx', targetH: 0.75, targetTris: 550, maxTex: 512, fallbackTex: 'AssetQuest_Mushrooms/Textures/Mushrooms_C.png' },
  { id: 'mush_bolete', src: 'AssetQuest_Mushrooms/Meshes/Bay_Bolete_Group_1.fbx', targetH: 0.80, targetTris: 550, maxTex: 512, fallbackTex: 'AssetQuest_Mushrooms/Textures/Mushrooms_C.png' },
  { id: 'mush_agaric', src: 'AssetQuest_Mushrooms/Meshes/Fly_Agaric_Group_1.fbx', targetH: 0.85, targetTris: 550, maxTex: 512, fallbackTex: 'AssetQuest_Mushrooms/Textures/Mushrooms_C.png' },
  { id: 'mush_inky', src: 'AssetQuest_Mushrooms/Meshes/Inky_Cap_Group_1.fbx', targetH: 0.75, targetTris: 550, maxTex: 512, fallbackTex: 'AssetQuest_Mushrooms/Textures/Mushrooms_C.png' },

  // Vking_Palisades (Free Commercial)
  { id: 'palisade_cheval', src: 'Vking_Palisades/Wooden_Palisades/GLB/SM_cheval_de_frise.glb', targetH: 1.55, targetTris: 750, maxTex: 512 },
  { id: 'palisade_stakes', src: 'Vking_Palisades/Wooden_Palisades/GLB/SM_stakes_angled.glb', targetH: 1.45, targetTris: 650, maxTex: 512 },
  { id: 'palisade_barricade', src: 'Vking_Palisades/Wooden_Palisades/GLB/SM_stake_barricade.glb', targetH: 1.65, targetTris: 750, maxTex: 512 },
];

const OUT_WORLD = path.join(ROOT, 'public', 'assets', 'world');
const BUDGET_BYTES = 110 * 1024 * 1024; // 110 MB world asset cap (dist <= 150 MB)
const MIXAMO_CLIPS_BUDGET_BYTES = Math.round(1.5 * 1024 * 1024);

const TREE_FILE_SET = new Set([
  'Pine_1.gltf',
  'Pine_2.gltf',
  'CommonTree_1.gltf',
  'CommonTree_2.gltf',
  'TwistedTree_1.gltf',
  'TwistedTree_2.gltf',
  'DeadTree_1.gltf',
  'DeadTree_2.gltf',
]);

const MIXAMO_CHAR_SPECS = [
  { id: 'torin_paladin', role: 'crew', targetH: 1.84, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'rowan_erika', role: 'crew', targetH: 1.76, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'pip_heraklios', role: 'crew', targetH: 1.78, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'bramwell_brute', role: 'crew', targetH: 1.92, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'tamsin_dreyar', role: 'crew', targetH: 1.80, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'oona_arissa', role: 'crew', targetH: 1.76, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'boss_maw', role: 'boss', targetH: 2.55, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'boss_warrok', role: 'boss', targetH: 2.65, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'boss_mutant', role: 'boss', targetH: 2.75, targetTris: 6500, maxTex: 1024, texQuality: 82, simplifyError: 0.01 },
  { id: 'guard_castle', role: 'guard', targetH: 1.82, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.015 },
  { id: 'mob_brady', role: 'mob', targetH: 1.82, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.035, yAdjust: -0.06 },
  { id: 'mob_drake', role: 'mob', targetH: 1.84, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_maynard', role: 'mob', targetH: 1.80, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_parasite', role: 'mob', targetH: 1.82, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_romero', role: 'mob', targetH: 1.82, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_skeletonzombie', role: 'mob', targetH: 1.82, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_warzombie', role: 'mob', targetH: 1.85, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
  { id: 'mob_zombiegirl', role: 'mob', targetH: 1.74, targetTris: 3500, maxTex: 512, texQuality: 80, simplifyError: 0.02 },
];

const CURATED_VILLAGE = [
  'Wall_Plaster_Straight.gltf',
  'Wall_Plaster_Door_Round.gltf',
  'Wall_Plaster_Window_Wide_Flat.gltf',
  'Wall_Plaster_WoodGrid.gltf',
  'Wall_UnevenBrick_Straight.gltf',
  'Wall_UnevenBrick_Door_Round.gltf',
  'Wall_UnevenBrick_Window_Wide_Round.gltf',
  'Wall_Arch.gltf',
  'Corner_Exterior_Brick.gltf',
  'Corner_Exterior_Wood.gltf',
  'Roof_RoundTiles_4x4.gltf',
  'Roof_RoundTiles_4x6.gltf',
  'Roof_RoundTiles_6x6.gltf',
  'Roof_RoundTiles_6x8.gltf',
  'Roof_Tower_RoundTiles.gltf',
  'Roof_Front_Brick4.gltf',
  'Roof_Log.gltf',
  'Overhang_Roof_Plaster.gltf',
  'Overhang_Roof_UnevenBricks.gltf',
  'Floor_UnevenBrick.gltf',
  'Stairs_Exterior_Straight.gltf',
  'Prop_Chimney.gltf',
  'Prop_Crate.gltf',
  'Prop_Wagon.gltf',
  'Prop_WoodenFence_Single.gltf',
  'Prop_MetalFence_Simple.gltf',
  'Prop_Support.gltf',
  'Prop_Brick1.gltf',
  'Prop_Brick2.gltf',
  'Prop_Brick3.gltf',
  'Prop_Brick4.gltf',
];

const CURATED_NATURE = [
  'Pine_1.gltf',
  'Pine_2.gltf',
  'CommonTree_1.gltf',
  'CommonTree_2.gltf',
  'TwistedTree_1.gltf',
  'TwistedTree_2.gltf',
  'DeadTree_1.gltf',
  'DeadTree_2.gltf',
  'Rock_Medium_1.gltf',
  'Rock_Medium_2.gltf',
  'Rock_Medium_3.gltf',
  'Bush_Common.gltf',
  'Mushroom_Common.gltf',
  'Grass_Common_Tall.gltf',
];

const CURATED_NPCS = ['Female_Peasant.gltf', 'Female_Ranger.gltf', 'Male_Peasant.gltf', 'Male_Ranger.gltf'];

const CURATED_ANIMALS = [
  { file: 'Donkey.glb', anims: new Set(['Idle', 'Walk']) },
  { file: 'Wolf.glb', anims: new Set(['Idle', 'Walk']) },
  { file: 'Stag.glb', anims: new Set(['Idle', 'Walk']) },
  { file: 'Fox.glb', anims: new Set(['Idle', 'Walk']) },
  { file: 'Cow.glb', anims: new Set(['Idle']) },
  { file: 'Horse.glb', anims: new Set(['Idle']) },
];

const POLYHAVEN_SETS = [
  {
    id: 'forest_soil',
    albedo: 'forrest_ground_01_1k/textures/forrest_ground_01_diff_1k.jpg',
    roughness: 'forrest_ground_01_1k/textures/forrest_ground_01_rough_1k.jpg',
    normalExr: 'forrest_ground_01_1k/textures/forrest_ground_01_nor_gl_1k.exr',
  },
  {
    id: 'mud_road',
    albedo: 'brown_mud_leaves_01_1k/textures/brown_mud_leaves_01_diff_1k.jpg',
    roughness: 'brown_mud_leaves_01_1k/textures/brown_mud_leaves_01_disp_1k.png',
    normalExr: null,
  },
  {
    id: 'rocky_cliff',
    albedo: 'rocks_ground_01_1k/textures/rocks_ground_01_diff_1k.jpg',
    roughness: 'rocks_ground_01_1k/textures/rocks_ground_01_rough_1k.jpg',
    normalExr: null,
  },
  {
    id: 'burned_ash',
    albedo: 'burned_ground_01_1k/textures/burned_ground_01_diff_1k.jpg',
    roughness: 'burned_ground_01_1k/textures/burned_ground_01_rough_1k.jpg',
    normalExr: null,
  },
  {
    id: 'aerial_grass_rock',
    albedo: 'aerial_grass_rock_1k/textures/aerial_grass_rock_diff_1k.jpg',
    roughness: null,
    normalExr: null,
  },
  {
    id: 'coast_sand_rocks_02',
    albedo: 'coast_sand_rocks_02_1k/textures/coast_sand_rocks_02_diff_1k.jpg',
    roughness: null,
    normalExr: 'coast_sand_rocks_02_1k/textures/coast_sand_rocks_02_nor_gl_1k.exr',
  },
  {
    id: 'cobblestone_floor_001',
    albedo: 'cobblestone_floor_001_1k/textures/cobblestone_floor_001_diff_1k.jpg',
    roughness: null,
    normalExr: 'cobblestone_floor_001_1k/textures/cobblestone_floor_001_nor_gl_1k.exr',
  },
];

const REDUNDANT_HIT_REACTS = new Set([
  'hit_react_large_form_back',
  'hit_react_large_form_left',
  'hit_react_large_form_right',
  'hit_react_small_form_right',
]);

function normalizeMixamoBoneName(raw) {
  const leaf = raw.includes('|') ? raw.slice(raw.lastIndexOf('|') + 1) : raw;
  const trimmed = leaf.trim();
  const m = /^mixamorig\d*[:_.\-]?(.+)$/i.exec(trimmed);
  return m ? `mixamorig${m[1]}` : trimmed;
}

function normalizeClipName(raw) {
  return raw
    .replace(/\.fbx$/i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ensureDir(dir);
}

function countDocTris(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (idx) tris += idx.getCount() / 3;
      else {
        const pos = prim.getAttribute('POSITION');
        if (pos) tris += pos.getCount() / 3;
      }
    }
  }
  return Math.round(tris);
}

function computeDocRestBoundsY(doc) {
  let minY = Infinity;
  let maxY = -Infinity;
  const mat = new THREE.Matrix4();
  const vec = new THREE.Vector3();

  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    mat.fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        vec.fromArray(pos.getElement(i, [0, 0, 0])).applyMatrix4(mat);
        if (vec.y < minY) minY = vec.y;
        if (vec.y > maxY) maxY = vec.y;
      }
    }
  }
  return { minY, maxY, height: maxY - minY };
}

function normalizeCharacterHeightAndPivot(doc, targetHeight, yAdjust = 0) {
  const { minY, height } = computeDocRestBoundsY(doc);
  if (!Number.isFinite(height) || height <= 0.01) return;
  const scale = targetHeight / height;
  const offsetY = -minY * scale + yAdjust;

  const scene = doc.getRoot().listScenes()[0] ?? doc.getRoot().getDefaultScene();
  if (!scene) return;
  const topNodes = [...scene.listChildren()];
  const rootNode = doc.createNode('CharacterRoot');
  rootNode.setScale([scale, scale, scale]);
  rootNode.setTranslation([0, offsetY, 0]);
  for (const child of topNodes) {
    scene.removeChild(child);
    rootNode.addChild(child);
  }
  scene.addChild(rootNode);
}

function enforceMattePbr(doc, stripSecondary = false) {
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setRoughnessFactor(Math.max(mat.getRoughnessFactor(), 0.84));
    mat.setMetallicFactor(Math.min(mat.getMetallicFactor(), 0.18));
    if (stripSecondary) {
      mat.setNormalTexture(null);
      mat.setOcclusionTexture(null);
      mat.setMetallicRoughnessTexture(null);
      mat.setEmissiveTexture(null);
      mat.setRoughnessFactor(0.88);
      mat.setMetallicFactor(0.08);
    }
  }
}

async function convertTexturesToWebp(doc, maxDim = 1024, quality = 82, preserveAlpha = true, fallbackImgPath = null) {
  const textures = doc.getRoot().listTextures();
  let converted = 0;
  for (const tex of textures) {
    const bytes = tex.getImage();
    if (!bytes || bytes.length === 0) continue;
    let srcBuf = Buffer.from(bytes);
    let meta;
    try {
      meta = await sharp(srcBuf).metadata();
    } catch {
      if (fallbackImgPath && fs.existsSync(fallbackImgPath)) {
        srcBuf = fs.readFileSync(fallbackImgPath);
        meta = await sharp(srcBuf).metadata();
      } else {
        throw new Error(`Unsupported texture format (${tex.getMimeType()}) without fallback image`);
      }
    }
    let pipe = sharp(srcBuf);
    if (meta.depth === 'ushort' || meta.space === 'grey16') {
      pipe = pipe.toColorspace('srgb');
    }
    if ((meta.width || 0) > maxDim || (meta.height || 0) > maxDim) {
      pipe = pipe.resize(maxDim, maxDim, { fit: 'inside' });
    }
    const webpBuf = await pipe
      .webp({ quality, alphaQuality: preserveAlpha ? 88 : 75, effort: 4 })
      .toBuffer();
    if (webpBuf.length > 0) {
      tex.setImage(new Uint8Array(webpBuf));
      tex.setMimeType('image/webp');
      converted++;
    }
  }
  if (converted > 0) {
    doc.createExtension(EXTTextureWebP).setRequired(false);
  }
}

function normalizeDocMixamoBones(doc) {
  const renamed = [];
  for (const node of doc.getRoot().listNodes()) {
    const oldName = node.getName();
    if (!oldName) continue;
    const next = normalizeMixamoBoneName(oldName);
    if (next !== oldName) {
      node.setName(next);
      renamed.push(`${oldName}->${next}`);
    }
  }
  return renamed;
}

function stripAllAnimations(doc) {
  for (const anim of [...doc.getRoot().listAnimations()]) {
    for (const ch of [...anim.listChannels()]) ch.dispose();
    for (const sm of [...anim.listSamplers()]) sm.dispose();
    anim.dispose();
  }
}

async function createIO() {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });
}

async function processMixamoCharacters(io, tmpDir) {
  const outDir = path.join(OUT_WORLD, 'characters');
  cleanDir(outDir);
  const records = [];

  for (const spec of MIXAMO_CHAR_SPECS) {
    const srcFbx = path.join(RAW_MIXAMO_CHARS, `${spec.id}.fbx`);
    const tmpGlb = path.join(tmpDir, `${spec.id}.raw.glb`);
    const dstGlb = path.join(outDir, `${spec.id}.glb`);

    await fbx2gltfConvert(srcFbx, tmpGlb, ['--pbr-metallic-roughness']);
    const doc = await io.read(tmpGlb);

    normalizeDocMixamoBones(doc);
    stripAllAnimations(doc);
    normalizeCharacterHeightAndPivot(doc, spec.targetH, spec.yAdjust ?? 0);
    enforceMattePbr(doc, false);
    await convertTexturesToWebp(doc, spec.maxTex, spec.texQuality);

    await doc.transform(dedup(), prune(), weld());
    const preTris = countDocTris(doc);
    if (preTris > spec.targetTris) {
      const ratio = Math.max(0.04, spec.targetTris / preTris);
      await doc.transform(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio,
          error: spec.simplifyError,
          lockBorder: spec.role !== 'mob',
        })
      );
    }

    await doc.transform(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await io.write(dstGlb, doc);

    records.push({
      spec,
      dstGlb,
      tris: countDocTris(doc),
      bytes: fs.statSync(dstGlb).size,
    });
    fs.rmSync(tmpGlb, { force: true });
  }

  const charTotal = records.reduce((s, r) => s + r.bytes, 0);
  return { records, totalBytes: charTotal };
}

function buildMasterClipsDoc(clipDocs, excludeSet = null) {
  const master = new Document();
  const scene = master.createScene('MixamoClips');
  const masterBuf = master.createBuffer('clips');

  const nodeMap = new Map();
  const getOrCreateBone = (name, srcNode) => {
    let n = nodeMap.get(name);
    if (!n) {
      n = master.createNode(name);
      if (srcNode) {
        n.setTranslation(srcNode.getTranslation());
        n.setRotation(srcNode.getRotation());
        n.setScale(srcNode.getScale());
      }
      nodeMap.set(name, n);
    }
    return n;
  };

  if (clipDocs.length > 0) {
    const srcRoot = clipDocs[0].doc.getRoot().listScenes()[0];
    const cloneTree = (srcNode) => {
      const n = getOrCreateBone(srcNode.getName(), srcNode);
      for (const ch of srcNode.listChildren()) {
        const cn = cloneTree(ch);
        if (cn.getParentNode() === null && cn !== n) {
          n.addChild(cn);
        }
      }
      return n;
    };
    if (srcRoot) {
      for (const top of srcRoot.listChildren()) {
        scene.addChild(cloneTree(top));
      }
    }
  }

  const clipNames = [];
  for (const { name: clipName, doc } of clipDocs) {
    if (excludeSet && excludeSet.has(clipName)) continue;
    const isDeath = clipName.startsWith('death') || clipName === 'mob_death';
    const srcAnim = doc.getRoot().listAnimations()[0];
    if (!srcAnim) continue;

    const anim = master.createAnimation(clipName);
    clipNames.push(clipName);

    const samplerCache = new Map();
    for (const srcCh of srcAnim.listChannels()) {
      const targetPath = srcCh.getTargetPath();
      const targetNode = srcCh.getTargetNode();
      if (!targetNode) continue;
      const bName = targetNode.getName();

      if (targetPath === 'scale') continue;
      if (targetPath === 'translation') {
        if (!isDeath || bName !== 'mixamorigHips') continue;
      }

      const dstNode = getOrCreateBone(bName, targetNode);
      if (dstNode.getParentNode() === null && !scene.listChildren().includes(dstNode)) {
        scene.addChild(dstNode);
      }

      const srcSampler = srcCh.getSampler();
      if (!srcSampler) continue;
      let dstSampler = samplerCache.get(srcSampler);
      if (!dstSampler) {
        const srcIn = srcSampler.getInput();
        const srcOut = srcSampler.getOutput();
        if (!srcIn || !srcOut) continue;

        const outArr = new Float32Array(srcOut.getArray());
        if (targetPath === 'translation' && isDeath && bName === 'mixamorigHips') {
          for (let k = 0; k < outArr.length; k += 3) {
            outArr[k] = 0;
            outArr[k + 2] = 0;
          }
        }

        const dstIn = master
          .createAccessor()
          .setType(srcIn.getType())
          .setArray(new Float32Array(srcIn.getArray()))
          .setBuffer(masterBuf);
        const dstOut = master
          .createAccessor()
          .setType(srcOut.getType())
          .setArray(outArr)
          .setBuffer(masterBuf);

        dstSampler = master
          .createAnimationSampler()
          .setInput(dstIn)
          .setOutput(dstOut)
          .setInterpolation(srcSampler.getInterpolation());
        anim.addSampler(dstSampler);
        samplerCache.set(srcSampler, dstSampler);
      }

      const dstCh = master
        .createAnimationChannel()
        .setTargetNode(dstNode)
        .setTargetPath(targetPath)
        .setSampler(dstSampler);
      anim.addChannel(dstCh);
    }
  }

  return { master, clipNames };
}

async function processMixamoAnimations(io, tmpDir) {
  const outDir = path.join(OUT_WORLD, 'animations');
  cleanDir(outDir);
  const dstGlb = path.join(outDir, 'mixamo_clips.glb');

  const fbxFiles = fs.readdirSync(RAW_MIXAMO_ANIMS).filter((f) => /\.fbx$/i.test(f)).sort();
  const clipDocs = [];
  for (const fbx of fbxFiles) {
    const clipName = normalizeClipName(fbx);
    const srcFbx = path.join(RAW_MIXAMO_ANIMS, fbx);
    const tmpGlb = path.join(tmpDir, `anim_${clipName}.raw.glb`);
    await fbx2gltfConvert(srcFbx, tmpGlb, []);
    const doc = await io.read(tmpGlb);
    normalizeDocMixamoBones(doc);
    clipDocs.push({ name: clipName, doc });
    fs.rmSync(tmpGlb, { force: true });
  }

  let { master, clipNames } = buildMasterClipsDoc(clipDocs);
  await master.transform(
    dedup(),
    prune({ keepLeaves: true }),
    resample({ tolerance: 0.002 }),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  await io.write(dstGlb, master);

  if (fs.statSync(dstGlb).size > MIXAMO_CLIPS_BUDGET_BYTES) {
    console.log('[Auto-Budget Trim] mixamo_clips.glb > 1.5 MB — trimming redundant directional hit_react variants...');
    ({ master, clipNames } = buildMasterClipsDoc(clipDocs, REDUNDANT_HIT_REACTS));
    await master.transform(
      dedup(),
      prune({ keepLeaves: true }),
      resample({ tolerance: 0.002 }),
      quantize(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' })
    );
    await io.write(dstGlb, master);
  }

  return { dstGlb, bytes: fs.statSync(dstGlb).size, clipNames };
}

async function processStaticGltfBatch(io, srcDir, dstDir, files, opts = {}) {
  cleanDir(dstDir);
  const {
    maxTex = 1024,
    texQuality = 82,
    preserveAlpha = true,
    keepAnimSet = null,
    simplifyRatio = 0,
    targetMaxTris = 0,
    getTargetMaxTris = null,
    simplifyError = 0.015,
    secondPassMaxTris = 0,
    secondPassTargetTris = 0,
    weldPositionsOnlyFor = null,
  } = opts;
  const items = [];

  for (const file of files) {
    const srcPath = path.join(srcDir, file);
    const outName = file.replace(/\.gltf$/i, '.glb');
    const dstPath = path.join(dstDir, outName);
    const doc = await io.read(srcPath);

    if (keepAnimSet) {
      for (const anim of [...doc.getRoot().listAnimations()]) {
        if (!keepAnimSet.has(anim.getName())) {
          for (const ch of [...anim.listChannels()]) ch.dispose();
          for (const sm of [...anim.listSamplers()]) sm.dispose();
          anim.dispose();
        } else {
          for (const ch of [...anim.listChannels()]) {
            if (ch.getTargetPath() === 'scale') ch.dispose();
          }
        }
      }
    }

    enforceMattePbr(doc, false);
    await convertTexturesToWebp(doc, maxTex, texQuality, preserveAlpha);

    const weldPosOnly = Boolean(weldPositionsOnlyFor && weldPositionsOnlyFor.has(file));
    if (weldPosOnly) {
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          prim.setAttribute('NORMAL', null);
          if (prim.getAttribute('COLOR_0')) prim.setAttribute('COLOR_0', null);
        }
      }
    }

    const xforms = [dedup(), prune(), weld(weldPosOnly ? { tolerance: 0.005 } : undefined)];
    if (keepAnimSet) xforms.push(resample({ tolerance: 0.002 }));
    await doc.transform(...xforms);

    const resolvedTargetMax = getTargetMaxTris ? getTargetMaxTris(file) : targetMaxTris;
    const curTris = countDocTris(doc);
    let ratioToUse = simplifyRatio;
    if (resolvedTargetMax > 0 && curTris > resolvedTargetMax) {
      ratioToUse = Math.max(0.05, resolvedTargetMax / curTris);
    }
    if (ratioToUse > 0 && ratioToUse < 1) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: ratioToUse, error: simplifyError, lockBorder: false }));
    }

    const postTris = countDocTris(doc);
    if (secondPassMaxTris > 0 && postTris > secondPassMaxTris) {
      const target2 = secondPassTargetTris > 0 ? secondPassTargetTris : Math.round(secondPassMaxTris * 0.85);
      const ratio2 = Math.max(0.05, target2 / postTris);
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: ratio2, error: Math.max(simplifyError, 0.25), lockBorder: false }));
    }

    if (weldPosOnly) {
      await doc.transform(normals({ overwrite: true }));
    }

    await doc.transform(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await io.write(dstPath, doc);

    items.push({ file: outName, tris: countDocTris(doc), bytes: fs.statSync(dstPath).size });
  }
  return items;
}

function injectQuaterniusHeadIntoNpc(npcDoc, ualDoc) {
  const ualMesh = ualDoc.getRoot().listMeshes()[0];
  const ualSkin = ualDoc.getRoot().listSkins()[0];
  const npcSkin = npcDoc.getRoot().listSkins()[0];
  const npcMesh = npcDoc.getRoot().listMeshes()[0];
  if (!ualMesh || !ualSkin || !npcSkin || !npcMesh) {
    throw new Error('Missing mesh or skin when injecting Quaternius head');
  }

  const ualJointNames = ualSkin.listJoints().map((j) => j.getName());
  const npcJointIndexByName = new Map(npcSkin.listJoints().map((j, idx) => [j.getName(), idx]));

  const headJointIndices = new Set();
  ualJointNames.forEach((n, i) => {
    if (n === 'Head' || n === 'neck_01') headJointIndices.add(i);
  });

  const posOut = [];
  const normOut = [];
  const jointsOut = [];
  const weightsOut = [];
  const v = [0, 0, 0];
  const nm = [0, 0, 0];
  const jn = [0, 0, 0, 0];
  const wt = [0, 0, 0, 0];

  for (const prim of ualMesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const norm = prim.getAttribute('NORMAL');
    const joints = prim.getAttribute('JOINTS_0');
    const weights = prim.getAttribute('WEIGHTS_0');
    const idxAcc = prim.getIndices();
    if (!pos || !norm || !joints || !weights) continue;

    const triCount = idxAcc ? idxAcc.getCount() / 3 : pos.getCount() / 3;
    for (let t = 0; t < triCount; t++) {
      const i0 = idxAcc ? idxAcc.getScalar(t * 3) : t * 3;
      const i1 = idxAcc ? idxAcc.getScalar(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAcc ? idxAcc.getScalar(t * 3 + 2) : t * 3 + 2;

      const triVerts = [i0, i1, i2];
      const keep = triVerts.every((vi) => {
        joints.getElement(vi, jn);
        weights.getElement(vi, wt);
        let headW = 0;
        for (let k = 0; k < 4; k++) {
          if (headJointIndices.has(jn[k])) headW += wt[k];
        }
        return headW >= 0.35;
      });
      if (!keep) continue;

      for (const vi of triVerts) {
        pos.getElement(vi, v);
        norm.getElement(vi, nm);
        joints.getElement(vi, jn);
        weights.getElement(vi, wt);

        posOut.push(v[0], v[1], v[2]);
        normOut.push(nm[0], nm[1], nm[2]);
        for (let k = 0; k < 4; k++) {
          const jName = ualJointNames[jn[k]] ?? 'Head';
          jointsOut.push(npcJointIndexByName.get(jName) ?? npcJointIndexByName.get('Head') ?? 0);
        }
        weightsOut.push(wt[0], wt[1], wt[2], wt[3]);
      }
    }
  }

  if (posOut.length === 0) {
    throw new Error('Extracted 0 head vertices from UAL1_Standard.glb');
  }

  const buf = npcDoc.getRoot().listBuffers()[0] ?? npcDoc.createBuffer('head');
  const headMat = npcDoc
    .createMaterial('NPC_Skin')
    .setBaseColorFactor([0.824, 0.651, 0.518, 1])
    .setRoughnessFactor(0.86)
    .setMetallicFactor(0.04);

  const headPrim = npcDoc
    .createPrimitive()
    .setMaterial(headMat)
    .setAttribute('POSITION', npcDoc.createAccessor().setType('VEC3').setArray(new Float32Array(posOut)).setBuffer(buf))
    .setAttribute('NORMAL', npcDoc.createAccessor().setType('VEC3').setArray(new Float32Array(normOut)).setBuffer(buf))
    .setAttribute('JOINTS_0', npcDoc.createAccessor().setType('VEC4').setArray(new Uint16Array(jointsOut)).setBuffer(buf))
    .setAttribute('WEIGHTS_0', npcDoc.createAccessor().setType('VEC4').setArray(new Float32Array(weightsOut)).setBuffer(buf));

  npcMesh.addPrimitive(headPrim);
}

async function processNpcs(io) {
  const outDir = path.join(OUT_WORLD, 'npcs');
  cleanDir(outDir);
  const ualDoc = await io.read(RAW_UAL);
  const items = [];

  for (const file of CURATED_NPCS) {
    const outName = file.replace(/\.gltf$/i, '.glb');
    const doc = await io.read(path.join(RAW_NPC_OUTFITS, file));
    injectQuaterniusHeadIntoNpc(doc, ualDoc);
    enforceMattePbr(doc, false);
    await convertTexturesToWebp(doc, 512, 80, false);
    await doc.transform(dedup(), prune(), weld());
    const curTris = countDocTris(doc);
    if (curTris > 4200) {
      await doc.transform(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: Math.max(0.18, 4200 / curTris),
          error: 0.04,
          lockBorder: false,
        })
      );
    }
    await doc.transform(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    const dstPath = path.join(outDir, outName);
    await io.write(dstPath, doc);
    items.push({ file: outName, tris: countDocTris(doc), bytes: fs.statSync(dstPath).size });
  }

  const animDoc = await io.read(RAW_UAL);
  for (const node of animDoc.getRoot().listNodes()) {
    node.setMesh(null);
    node.setSkin(null);
  }
  for (const skin of [...animDoc.getRoot().listSkins()]) skin.dispose();
  const keepQAnims = new Set(['Idle_Loop', 'Walk_Loop', 'Idle_Talking_Loop', 'Interact']);
  const qClipNames = [];
  for (const anim of [...animDoc.getRoot().listAnimations()]) {
    if (!keepQAnims.has(anim.getName())) {
      for (const ch of [...anim.listChannels()]) ch.dispose();
      for (const sm of [...anim.listSamplers()]) sm.dispose();
      anim.dispose();
    } else {
      qClipNames.push(anim.getName());
      for (const ch of [...anim.listChannels()]) {
        const tn = ch.getTargetNode()?.getName() ?? '';
        if (ch.getTargetPath() === 'scale' || (ch.getTargetPath() === 'translation' && tn !== 'pelvis')) {
          ch.dispose();
        }
      }
    }
  }
  await animDoc.transform(
    dedup(),
    prune({ keepLeaves: true }),
    resample({ tolerance: 0.002 }),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  const qAnimDst = path.join(outDir, 'quaternius_anims.glb');
  await io.write(qAnimDst, animDoc);

  return {
    npcs: items,
    quaterniusAnims: { file: 'quaternius_anims.glb', bytes: fs.statSync(qAnimDst).size, clipNames: qClipNames },
  };
}

async function decodeExrNormalToWebp(exrSrc, dstPath) {
  const loader = new EXRLoader();
  loader.setDataType(THREE.FloatType);
  const buf = fs.readFileSync(exrSrc);
  const exr = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const { width, height, data } = exr;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = Math.max(0, Math.min(255, Math.round(data[i] * 255)));
    rgb[j + 1] = Math.max(0, Math.min(255, Math.round(data[i + 1] * 255)));
    rgb[j + 2] = Math.max(0, Math.min(255, Math.round(data[i + 2] * 255)));
  }
  await sharp(rgb, { raw: { width, height, channels: 3 } })
    .flip()
    .resize(1024, 1024, { fit: 'cover' })
    .webp({ quality: 82, effort: 4 })
    .toFile(dstPath);
}

async function processPolyHavenTextures() {
  const outDir = path.join(OUT_WORLD, 'textures');
  cleanDir(outDir);
  const sets = [];

  for (const s of POLYHAVEN_SETS) {
    const aSrc = path.join(RAW_POLYHAVEN, s.albedo);
    const aDst = path.join(outDir, `${s.id}_albedo.webp`);
    await sharp(aSrc).resize(1024, 1024, { fit: 'cover' }).webp({ quality: 82, effort: 4 }).toFile(aDst);

    let rRel = null;
    let nRel = null;
    let totalBytes = fs.statSync(aDst).size;

    if (s.roughness) {
      const rSrc = path.join(RAW_POLYHAVEN, s.roughness);
      const rDst = path.join(outDir, `${s.id}_roughness.webp`);
      await sharp(rSrc).toColorspace('srgb').resize(512, 512, { fit: 'cover' }).webp({ quality: 75, effort: 4 }).toFile(rDst);
      rRel = `textures/${s.id}_roughness.webp`;
      totalBytes += fs.statSync(rDst).size;
    }

    if (s.normalExr) {
      const nSrc = path.join(RAW_POLYHAVEN, s.normalExr);
      const nDst = path.join(outDir, `${s.id}_nor.webp`);
      await decodeExrNormalToWebp(nSrc, nDst);
      nRel = `textures/${s.id}_nor.webp`;
      totalBytes += fs.statSync(nDst).size;
    }

    sets.push({
      id: s.id,
      albedo: `textures/${s.id}_albedo.webp`,
      roughness: rRel,
      normal: nRel,
      bytes: totalBytes,
    });
  }
  return sets;
}

function summarizeFolderBytes(dir) {
  let total = 0;
  let files = 0;
  if (!fs.existsSync(dir)) return { total, files };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const sub = summarizeFolderBytes(p);
      total += sub.total;
      files += sub.files;
    } else {
      total += fs.statSync(p).size;
      files++;
      if (/\.(fbx|wav|exr|jpg|jpeg|blend|obj|mtl)$/i.test(e.name)) {
        throw new Error(`Disallowed raw file inside output dir: ${p}`);
      }
    }
  }
  return { total, files };
}

function computeDocWorldBounds(doc) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const mat = new THREE.Matrix4();
  const vec = new THREE.Vector3();

  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    mat.fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        vec.fromArray(pos.getElement(i, [0, 0, 0])).applyMatrix4(mat);
        if (vec.x < minX) minX = vec.x;
        if (vec.x > maxX) maxX = vec.x;
        if (vec.y < minY) minY = vec.y;
        if (vec.y > maxY) maxY = vec.y;
        if (vec.z < minZ) minZ = vec.z;
        if (vec.z > maxZ) maxZ = vec.z;
      }
    }
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, height: maxY - minY };
}

function normalizePropBoundsAndPivot(doc, targetHeight) {
  const b = computeDocWorldBounds(doc);
  if (!Number.isFinite(b.height) || b.height <= 0.0001) return;
  const scale = targetHeight / b.height;
  const offsetX = -((b.minX + b.maxX) * 0.5) * scale;
  const offsetY = -b.minY * scale;
  const offsetZ = -((b.minZ + b.maxZ) * 0.5) * scale;

  const scene = doc.getRoot().listScenes()[0] ?? doc.getRoot().getDefaultScene();
  if (!scene) return;
  const topNodes = [...scene.listChildren()];
  const rootNode = doc.createNode('PropRoot');
  rootNode.setScale([scale, scale, scale]);
  rootNode.setTranslation([offsetX, offsetY, offsetZ]);
  for (const child of topNodes) {
    scene.removeChild(child);
    rootNode.addChild(child);
  }
  scene.addChild(rootNode);
}

async function processDelta30eProps(io, tmpDir) {
  const outDir = path.join(OUT_WORLD, 'props');
  cleanDir(outDir);
  const items = [];

  for (const spec of DELTA_30E_PROPS) {
    const srcPath = path.join(RAW_3D, spec.src);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing 3.0E source prop: ${srcPath}`);
    }
    const isFbx = /\.fbx$/i.test(srcPath);
    const tmpGlb = isFbx ? path.join(tmpDir, `${spec.id}.raw.glb`) : null;
    if (isFbx) {
      await fbx2gltfConvert(srcPath, tmpGlb, ['--pbr-metallic-roughness']);
    }

    const doc = await io.read(isFbx ? tmpGlb : srcPath);
    stripAllAnimations(doc);

    if (doc.getRoot().listTextures().length === 0 && spec.fallbackTex) {
      const fallbackPath = path.join(RAW_3D, spec.fallbackTex);
      if (fs.existsSync(fallbackPath)) {
        const webpBuf = await sharp(fallbackPath)
          .resize(spec.maxTex, spec.maxTex, { fit: 'inside' })
          .webp({ quality: 82, effort: 4 })
          .toBuffer();
        const tex = doc.createTexture(`${spec.id}_albedo`).setMimeType('image/webp').setImage(new Uint8Array(webpBuf));
        doc.createExtension(EXTTextureWebP).setRequired(false);
        for (const mat of doc.getRoot().listMaterials()) {
          mat.setBaseColorTexture(tex);
          mat.setBaseColorFactor([1, 1, 1, 1]);
        }
      }
    }

    normalizePropBoundsAndPivot(doc, spec.targetH);
    enforceMattePbr(doc, true);
    const fallbackFull = spec.fallbackTex ? path.join(RAW_3D, spec.fallbackTex) : null;
    await convertTexturesToWebp(doc, spec.maxTex, 80, true, fallbackFull);
    await doc.transform(dedup(), prune(), weld({ tolerance: 0.002 }));

    const preTris = countDocTris(doc);
    if (preTris > spec.targetTris) {
      const ratio = Math.max(0.03, spec.targetTris / preTris);
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.035, lockBorder: false }));
    }

    let postTris = countDocTris(doc);
    if (postTris > Math.round(spec.targetTris * 1.35)) {
      const globalRatio = Math.max(0.02, spec.targetTris / postTris);
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const uvAcc = prim.getAttribute('TEXCOORD_0');
          const idxAcc = prim.getIndices();
          const srcIdxCount = idxAcc ? idxAcc.getCount() : posAcc.getCount();
          const srcTris = Math.floor(srcIdxCount / 3);
          if (srcTris < 60) continue;

          // Weld spatial corners (4mm grid) so triangle-soup meshes simplify cleanly across UV splits
          const vertMap = new Map();
          const weldedPos = [];
          const weldedUv = [];
          const weldedIndices = new Uint32Array(srcTris * 3);
          let nextVert = 0;

          for (let k = 0; k < srcTris * 3; k++) {
            const origV = idxAcc ? idxAcc.getScalar(k) : k;
            const px = posAcc.getScalar ? 0 : 0; // use getElement
            const p = posAcc.getElement(origV, [0, 0, 0]);
            const key = `${Math.round(p[0] * 250)}_${Math.round(p[1] * 250)}_${Math.round(p[2] * 250)}`;
            let wi = vertMap.get(key);
            if (wi === undefined) {
              wi = nextVert++;
              vertMap.set(key, wi);
              weldedPos.push(p[0], p[1], p[2]);
              if (uvAcc) {
                const uv = uvAcc.getElement(origV, [0, 0]);
                weldedUv.push(uv[0], uv[1]);
              }
            }
            weldedIndices[k] = wi;
          }

          const targetIdxCount = Math.max(36, Math.floor((srcTris * globalRatio) / 1) * 3);
          const posF32 = new Float32Array(weldedPos);
          const [simpIndices] = MeshoptSimplifier.simplify(weldedIndices, posF32, 3, targetIdxCount, 0.5);
          if (simpIndices.length >= 12 && simpIndices.length < srcTris * 3) {
            const compactMap = new Map();
            const outPos = [];
            const outUv = [];
            const outIndices = new Uint32Array(simpIndices.length);
            let outCount = 0;
            for (let k = 0; k < simpIndices.length; k++) {
              const oldV = simpIndices[k];
              let nv = compactMap.get(oldV);
              if (nv === undefined) {
                nv = outCount++;
                compactMap.set(oldV, nv);
                outPos.push(posF32[oldV * 3], posF32[oldV * 3 + 1], posF32[oldV * 3 + 2]);
                if (uvAcc) outUv.push(weldedUv[oldV * 2], weldedUv[oldV * 2 + 1]);
              }
              outIndices[k] = nv;
            }
            const buf = posAcc.getBuffer();
            prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outPos)).setBuffer(buf));
            if (uvAcc) {
              prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(outUv)).setBuffer(buf));
            }
            prim.setAttribute('NORMAL', null);
            prim.setAttribute('COLOR_0', null);
            prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(outIndices).setBuffer(buf));
          }
        }
      }
      await doc.transform(dedup(), prune(), normals({ overwrite: true }));
    }

    await doc.transform(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    const dstPath = path.join(outDir, `${spec.id}.glb`);
    await io.write(dstPath, doc);

    if (tmpGlb) fs.rmSync(tmpGlb, { force: true });
    const stats = fs.statSync(dstPath);
    const finalTris = countDocTris(doc);
    items.push({ id: spec.id, file: `${spec.id}.glb`, path: `props/${spec.id}.glb`, tris: finalTris, bytes: stats.size });
    console.log(`  [prop] ${spec.id.padEnd(20)} | Tris:${String(finalTris).padStart(5)} | ${(stats.size / 1024).toFixed(1).padStart(6)} KB`);
  }

  return items;
}

function hasVerifiedMixamoClips() {
  return fs.existsSync(path.join(OUT_WORLD, 'animations', 'mixamo_clips.glb'));
}

async function main() {
  const t0 = performance.now();
  const args = new Set(process.argv.slice(2));
  const delta30eOnly = args.has('--delta-30e');
  const forceClips = args.has('--force-clips');
  const skipClips = !forceClips && hasVerifiedMixamoClips();

  const manifestPath = path.join(OUT_WORLD, 'manifest.json');
  const prevManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;

  ensureDir(OUT_WORLD);
  const io = await createIO();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-prep-'));

  try {
    if (delta30eOnly) {
      if (!prevManifest) {
        throw new Error('--delta-30e requires an existing public/assets/world/manifest.json');
      }
      console.log(`=== Gate 3.0E Delta Asset Pipeline (${DELTA_30E_PROPS.length} props) ===`);
      const propsManifest = await processDelta30eProps(io, tmpDir);
      const propsSummary = summarizeFolderBytes(path.join(OUT_WORLD, 'props'));
      const total = summarizeFolderBytes(OUT_WORLD);

      const updatedManifest = {
        ...prevManifest,
        version: '3.0E',
        generatedAt: new Date().toISOString(),
        budgetBytes: BUDGET_BYTES,
        breakdownBytes: {
          ...(prevManifest.breakdownBytes || {}),
          props: propsSummary.total,
        },
        props: propsManifest,
        totalBytes: total.total,
      };
      fs.writeFileSync(manifestPath, JSON.stringify(updatedManifest, null, 2));

      console.log(`\n=== Delta 3.0E Props Complete ===`);
      console.log(`  props        ${(propsSummary.total / 1048576).toFixed(2).padStart(7)} MB (${propsSummary.files} files)`);
      console.log(`  WORLD TOTAL  ${(total.total / 1048576).toFixed(2)} MB (${total.files} files) in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
      if (total.total > BUDGET_BYTES) {
        throw new Error(`public/assets/world/ exceeded ${(BUDGET_BYTES / 1048576).toFixed(1)} MB budget (${total.total} bytes)`);
      }
      return;
    }

    const mixamoCharsCount = fs.readdirSync(RAW_MIXAMO_CHARS).filter((f) => /\.fbx$/i.test(f)).length;
    const mixamoAnimsCount = fs.readdirSync(RAW_MIXAMO_ANIMS).filter((f) => /\.fbx$/i.test(f)).length;
    console.log(`=== Gate 3.0E World 1K Asset Pipeline (skipClips=${skipClips}) ===`);
    console.log(`Mixamo characters: ${mixamoCharsCount} | Mixamo animations: ${mixamoAnimsCount}`);
    console.log(`Curated Village: ${CURATED_VILLAGE.length} | Nature: ${CURATED_NATURE.length} | NPCs: ${CURATED_NPCS.length} | Animals: ${CURATED_ANIMALS.length} | Poly Haven sets: ${POLYHAVEN_SETS.length} | Props: ${DELTA_30E_PROPS.length}`);
    const charsRes = await processMixamoCharacters(io, tmpDir);
    const charactersManifest = charsRes.records.map((r) => ({
      id: r.spec.id,
      role: r.spec.role,
      path: `characters/${r.spec.id}.glb`,
      targetHeightM: r.spec.targetH,
      tris: r.tris,
      bytes: r.bytes,
    }));

    let animationsManifest;
    if (skipClips && prevManifest?.animations) {
      animationsManifest = prevManifest.animations;
    } else if (skipClips) {
      const animPath = path.join(OUT_WORLD, 'animations', 'mixamo_clips.glb');
      const animDoc = await io.read(animPath);
      animationsManifest = {
        path: 'animations/mixamo_clips.glb',
        bytes: fs.statSync(animPath).size,
        clips: animDoc.getRoot().listAnimations().map((a) => a.getName()),
      };
    } else {
      const animsRes = await processMixamoAnimations(io, tmpDir);
      animationsManifest = {
        path: 'animations/mixamo_clips.glb',
        bytes: animsRes.bytes,
        clips: animsRes.clipNames,
      };
    }

    const villageItems = await processStaticGltfBatch(io, RAW_VILLAGE, path.join(OUT_WORLD, 'village'), CURATED_VILLAGE, {
      maxTex: 1024,
      texQuality: 82,
      preserveAlpha: false,
      targetMaxTris: 4000,
      simplifyError: 0.015,
    });

    const natureItems = await processStaticGltfBatch(io, RAW_NATURE, path.join(OUT_WORLD, 'nature'), CURATED_NATURE, {
      maxTex: 1024,
      texQuality: 82,
      preserveAlpha: true,
      getTargetMaxTris: (f) => (TREE_FILE_SET.has(f) ? 1550 : 650),
      simplifyError: 0.015,
      secondPassMaxTris: 1850,
      secondPassTargetTris: 1500,
      weldPositionsOnlyFor: TREE_FILE_SET,
    });

    const npcRes = await processNpcs(io);
    const npcsManifest = npcRes.npcs.map((i) => ({ ...i, path: `npcs/${i.file}` }));
    const quaterniusAnimsManifest = npcRes.quaterniusAnims;

    const animalItems = [];
    cleanDir(path.join(OUT_WORLD, 'animals'));
    for (const a of CURATED_ANIMALS) {
      const sub = await processStaticGltfBatch(io, RAW_ANIMALS, path.join(OUT_WORLD, 'animals_tmp_' + a.file), [a.file], {
        maxTex: 512,
        texQuality: 80,
        keepAnimSet: a.anims,
        simplifyRatio: 0.55,
        simplifyError: 0.015,
      });
      const srcTmp = path.join(OUT_WORLD, 'animals_tmp_' + a.file, a.file);
      const dst = path.join(OUT_WORLD, 'animals', a.file);
      fs.renameSync(srcTmp, dst);
      fs.rmSync(path.join(OUT_WORLD, 'animals_tmp_' + a.file), { recursive: true, force: true });
      animalItems.push(sub[0]);
    }
    const animalsManifest = animalItems.map((i) => ({ ...i, path: `animals/${i.file}` }));

    const textureSets = await processPolyHavenTextures();
    const propsManifest = await processDelta30eProps(io, tmpDir);

    const breakdown = {
      characters: summarizeFolderBytes(path.join(OUT_WORLD, 'characters')),
      animations: summarizeFolderBytes(path.join(OUT_WORLD, 'animations')),
      village: summarizeFolderBytes(path.join(OUT_WORLD, 'village')),
      nature: summarizeFolderBytes(path.join(OUT_WORLD, 'nature')),
      npcs: summarizeFolderBytes(path.join(OUT_WORLD, 'npcs')),
      animals: summarizeFolderBytes(path.join(OUT_WORLD, 'animals')),
      textures: summarizeFolderBytes(path.join(OUT_WORLD, 'textures')),
      props: summarizeFolderBytes(path.join(OUT_WORLD, 'props')),
    };

    const manifest = {
      version: '3.0E',
      converter: 'FBX2glTF',
      bonePrefix: 'mixamorig',
      generatedAt: new Date().toISOString(),
      budgetBytes: BUDGET_BYTES,
      breakdownBytes: Object.fromEntries(Object.entries(breakdown).map(([k, v]) => [k, v.total])),
      characters: charactersManifest,
      animations: animationsManifest,
      village: villageItems.map((i) => ({ ...i, path: `village/${i.file}` })),
      nature: natureItems.map((i) => ({ ...i, path: `nature/${i.file}` })),
      npcs: npcsManifest,
      quaterniusAnims: quaterniusAnimsManifest,
      animals: animalsManifest,
      textures: textureSets,
      props: propsManifest,
    };

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    const total = summarizeFolderBytes(OUT_WORLD);
    manifest.totalBytes = total.total;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    console.log(`\n=== public/assets/world/ Size Breakdown ===`);
    for (const [k, v] of Object.entries(breakdown)) {
      console.log(`  ${k.padEnd(12)} ${(v.total / 1048576).toFixed(2).padStart(7)} MB (${v.files} files)`);
    }
    console.log(`  TOTAL        ${(total.total / 1048576).toFixed(2)} MB (${total.files} files) in ${((performance.now() - t0) / 1000).toFixed(1)}s`);

    if (total.total > BUDGET_BYTES) {
      throw new Error(`public/assets/world/ exceeded ${(BUDGET_BYTES / 1048576).toFixed(1)} MB budget (${total.total} bytes)`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
