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

const OUT_WARTALES = path.join(ROOT, 'public', 'assets', 'wartales');
const BUDGET_BYTES = 9 * 1024 * 1024; // 9.0 MB strict max
const MIXAMO_CHARS_BUDGET_BYTES = Math.round(4.8 * 1024 * 1024);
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
  { id: 'torin_paladin', role: 'crew', targetH: 1.84, targetTris: 4200, maxTex: 512, simplifyError: 0.01 },
  { id: 'rowan_erika', role: 'crew', targetH: 1.76, targetTris: 4200, maxTex: 512, simplifyError: 0.01 },
  { id: 'pip_heraklios', role: 'crew', targetH: 1.78, targetTris: 4200, maxTex: 512, simplifyError: 0.01 },
  { id: 'bramwell_brute', role: 'crew', targetH: 1.92, targetTris: 4500, maxTex: 512, simplifyError: 0.018 },
  { id: 'tamsin_dreyar', role: 'crew', targetH: 1.80, targetTris: 4200, maxTex: 512, simplifyError: 0.01 },
  { id: 'oona_arissa', role: 'crew', targetH: 1.76, targetTris: 4200, maxTex: 512, simplifyError: 0.01 },
  { id: 'boss_maw', role: 'boss', targetH: 2.55, targetTris: 4500, maxTex: 512, simplifyError: 0.01 },
  { id: 'boss_warrok', role: 'boss', targetH: 2.65, targetTris: 4500, maxTex: 512, simplifyError: 0.01 },
  { id: 'boss_mutant', role: 'boss', targetH: 2.75, targetTris: 4500, maxTex: 512, simplifyError: 0.02 },
  { id: 'guard_castle', role: 'guard', targetH: 1.82, targetTris: 2800, maxTex: 256, simplifyError: 0.015 },
  { id: 'mob_brady', role: 'mob', targetH: 1.82, targetTris: 2800, maxTex: 256, simplifyError: 0.045, yAdjust: -0.06 },
  { id: 'mob_drake', role: 'mob', targetH: 1.84, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_maynard', role: 'mob', targetH: 1.80, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_parasite', role: 'mob', targetH: 1.82, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_romero', role: 'mob', targetH: 1.82, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_skeletonzombie', role: 'mob', targetH: 1.82, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_warzombie', role: 'mob', targetH: 1.85, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
  { id: 'mob_zombiegirl', role: 'mob', targetH: 1.74, targetTris: 2800, maxTex: 256, simplifyError: 0.025 },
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
  },
  {
    id: 'mud_road',
    albedo: 'brown_mud_leaves_01_1k/textures/brown_mud_leaves_01_diff_1k.jpg',
    roughness: 'brown_mud_leaves_01_1k/textures/brown_mud_leaves_01_disp_1k.png',
  },
  {
    id: 'rocky_cliff',
    albedo: 'rocks_ground_01_1k/textures/rocks_ground_01_diff_1k.jpg',
    roughness: 'rocks_ground_01_1k/textures/rocks_ground_01_rough_1k.jpg',
  },
  {
    id: 'burned_ash',
    albedo: 'burned_ground_01_1k/textures/burned_ground_01_diff_1k.jpg',
    roughness: 'burned_ground_01_1k/textures/burned_ground_01_rough_1k.jpg',
  },
  {
    id: 'aerial_grass_rock',
    albedo: 'aerial_grass_rock_1k/textures/aerial_grass_rock_diff_1k.jpg',
    roughness: null,
  },
  {
    id: 'coast_sand_rocks_02',
    albedo: 'coast_sand_rocks_02_1k/textures/coast_sand_rocks_02_diff_1k.jpg',
    roughness: null,
  },
  {
    id: 'cobblestone_floor_001',
    albedo: 'cobblestone_floor_001_1k/textures/cobblestone_floor_001_diff_1k.jpg',
    roughness: null,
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
  const rootNode = doc.createNode('WartalesRoot');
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

async function convertTexturesToWebp(doc, maxDim = 512, quality = 78, preserveAlpha = true) {
  const textures = doc.getRoot().listTextures();
  let converted = 0;
  for (const tex of textures) {
    const bytes = tex.getImage();
    if (!bytes || bytes.length === 0) continue;
    const meta = await sharp(Buffer.from(bytes)).metadata();
    let pipe = sharp(Buffer.from(bytes));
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
  const outDir = path.join(OUT_WARTALES, 'characters');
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
    enforceMattePbr(doc, spec.role === 'mob');
    await convertTexturesToWebp(doc, spec.maxTex, spec.maxTex >= 512 ? 78 : 75);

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

  // Auto-Budget Trim if 18 characters exceed 4.8 MB
  let charTotal = records.reduce((s, r) => s + r.bytes, 0);
  if (charTotal > MIXAMO_CHARS_BUDGET_BYTES) {
    console.log(`[Auto-Budget Trim] Mixamo characters ${(charTotal / 1048576).toFixed(2)} MB > 4.8 MB — trimming secondary maps...`);
    for (const r of records) {
      const doc = await io.read(r.dstGlb);
      for (const mat of doc.getRoot().listMaterials()) {
        mat.setNormalTexture(null);
        mat.setOcclusionTexture(null);
        mat.setMetallicRoughnessTexture(null);
        mat.setEmissiveTexture(null);
      }
      await convertTexturesToWebp(doc, r.spec.role === 'mob' ? 256 : 384, 72);
      await doc.transform(prune(), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
      await io.write(r.dstGlb, doc);
      r.bytes = fs.statSync(r.dstGlb).size;
    }
    charTotal = records.reduce((s, r) => s + r.bytes, 0);
  }

  return { records, totalBytes: charTotal };
}

function buildMasterClipsDoc(clipDocs, excludeSet = null) {
  const master = new Document();
  const scene = master.createScene('WartalesClips');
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

  // Build skeleton hierarchy from first clip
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

      // Anti-squash / anti-twist / anti-boss-sink cleanup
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
            outArr[k] = 0; // Zero X root-motion drift
            outArr[k + 2] = 0; // Zero Z root-motion drift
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
  const outDir = path.join(OUT_WARTALES, 'animations');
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
    maxTex = 256,
    preserveAlpha = true,
    keepAnimSet = null,
    simplifyRatio = 0,
    targetMaxTris = 0,
    getTargetMaxTris = null,
    simplifyError = 0.2,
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

    enforceMattePbr(doc, true);
    await convertTexturesToWebp(doc, maxTex, 74, preserveAlpha);

    const weldPosOnly = Boolean(weldPositionsOnlyFor && weldPositionsOnlyFor.has(file));
    if (weldPosOnly) {
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          prim.setAttribute('NORMAL', null);
          if (prim.getAttribute('COLOR_0')) prim.setAttribute('COLOR_0', null);
        }
      }
    }

    const xforms = [dedup(), prune(), weld(weldPosOnly ? { tolerance: 0.01 } : undefined)];
    if (keepAnimSet) xforms.push(resample({ tolerance: 0.002 }));
    await doc.transform(...xforms);

    const resolvedTargetMax = getTargetMaxTris ? getTargetMaxTris(file) : targetMaxTris;
    const curTris = countDocTris(doc);
    let ratioToUse = simplifyRatio;
    if (resolvedTargetMax > 0 && curTris > resolvedTargetMax) {
      ratioToUse = Math.max(0.02, resolvedTargetMax / curTris);
    }
    if (ratioToUse > 0 && ratioToUse < 1) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: ratioToUse, error: simplifyError, lockBorder: false }));
    }

    const postTris = countDocTris(doc);
    if (secondPassMaxTris > 0 && postTris > secondPassMaxTris) {
      const target2 = secondPassTargetTris > 0 ? secondPassTargetTris : Math.round(secondPassMaxTris * 0.8);
      const ratio2 = Math.max(0.02, target2 / postTris);
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: ratio2, error: Math.max(simplifyError, 4.0), lockBorder: false }));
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
  const outDir = path.join(OUT_WARTALES, 'npcs');
  cleanDir(outDir);
  const ualDoc = await io.read(RAW_UAL);
  const items = [];

  for (const file of CURATED_NPCS) {
    const outName = file.replace(/\.gltf$/i, '.glb');
    const doc = await io.read(path.join(RAW_NPC_OUTFITS, file));
    injectQuaterniusHeadIntoNpc(doc, ualDoc);
    enforceMattePbr(doc, true);
    await convertTexturesToWebp(doc, 256, 74, false);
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

  // Export shared Quaternius NPC animations cleanly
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

async function processPolyHavenTextures() {
  const outDir = path.join(OUT_WARTALES, 'textures');
  cleanDir(outDir);
  const sets = [];

  for (const s of POLYHAVEN_SETS) {
    const aSrc = path.join(RAW_POLYHAVEN, s.albedo);
    const aDst = path.join(outDir, `${s.id}_albedo.webp`);
    await sharp(aSrc).resize(512, 512, { fit: 'cover' }).webp({ quality: 78, effort: 4 }).toFile(aDst);

    let rRel = null;
    let totalBytes = fs.statSync(aDst).size;
    if (s.roughness) {
      const rSrc = path.join(RAW_POLYHAVEN, s.roughness);
      const rDst = path.join(outDir, `${s.id}_roughness.webp`);
      await sharp(rSrc).toColorspace('srgb').resize(512, 512, { fit: 'cover' }).webp({ quality: 70, effort: 4 }).toFile(rDst);
      rRel = `textures/${s.id}_roughness.webp`;
      totalBytes += fs.statSync(rDst).size;
    }

    sets.push({
      id: s.id,
      albedo: `textures/${s.id}_albedo.webp`,
      roughness: rRel,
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

function hasVerifiedMixamoOutputs() {
  const animsExist = fs.existsSync(path.join(OUT_WARTALES, 'animations', 'mixamo_clips.glb'));
  if (!animsExist) return false;
  return MIXAMO_CHAR_SPECS.every((s) => fs.existsSync(path.join(OUT_WARTALES, 'characters', `${s.id}.glb`)));
}

function hasExistingNpcsAndAnimals() {
  const npcsOk =
    fs.existsSync(path.join(OUT_WARTALES, 'npcs', 'quaternius_anims.glb')) &&
    CURATED_NPCS.every((f) => fs.existsSync(path.join(OUT_WARTALES, 'npcs', f.replace(/\.gltf$/i, '.glb'))));
  const animalsOk = CURATED_ANIMALS.every((a) => fs.existsSync(path.join(OUT_WARTALES, 'animals', a.file)));
  return npcsOk && animalsOk;
}

async function main() {
  const t0 = performance.now();
  const args = new Set(process.argv.slice(2));
  const deltaRequested = args.has('--delta-overworld');
  const forceMixamo = args.has('--force-mixamo');
  const mixamoExists = hasVerifiedMixamoOutputs();
  const skipMixamo = !forceMixamo && (deltaRequested || mixamoExists);
  const deltaMode = deltaRequested && mixamoExists;

  const manifestPath = path.join(OUT_WARTALES, 'manifest.json');
  const prevManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;

  const mixamoCharsCount = fs.readdirSync(RAW_MIXAMO_CHARS).filter((f) => /\.fbx$/i.test(f)).length;
  const mixamoAnimsCount = fs.readdirSync(RAW_MIXAMO_ANIMS).filter((f) => /\.fbx$/i.test(f)).length;
  console.log(`=== Gate 3.0C Asset Inventory (${deltaMode ? 'DELTA-OVERWORLD' : 'FULL'} | skipMixamo=${skipMixamo}) ===`);
  console.log(`Mixamo characters: ${mixamoCharsCount} | Mixamo animations: ${mixamoAnimsCount}`);
  console.log(`Curated Village: ${CURATED_VILLAGE.length} | Nature: ${CURATED_NATURE.length} | NPCs: ${CURATED_NPCS.length} | Animals: ${CURATED_ANIMALS.length} | Poly Haven sets: ${POLYHAVEN_SETS.length}`);
  console.log(`FBX Converter: ${skipMixamo ? 'SKIPPED (existing Mixamo rigs & clips preserved)' : 'FBX2glTF native Windows binary'}`);

  ensureDir(OUT_WARTALES);
  const io = await createIO();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wartales-prep-'));

  try {
    let charactersManifest;
    let animationsManifest;
    if (skipMixamo && mixamoExists && prevManifest?.characters && prevManifest?.animations) {
      charactersManifest = prevManifest.characters;
      animationsManifest = prevManifest.animations;
    } else if (skipMixamo && mixamoExists) {
      charactersManifest = MIXAMO_CHAR_SPECS.map((spec) => {
        const p = path.join(OUT_WARTALES, 'characters', `${spec.id}.glb`);
        return { id: spec.id, role: spec.role, path: `characters/${spec.id}.glb`, targetHeightM: spec.targetH, tris: spec.targetTris, bytes: fs.statSync(p).size };
      });
      const animPath = path.join(OUT_WARTALES, 'animations', 'mixamo_clips.glb');
      const animDoc = await io.read(animPath);
      animationsManifest = { path: 'animations/mixamo_clips.glb', bytes: fs.statSync(animPath).size, clips: animDoc.getRoot().listAnimations().map((a) => a.getName()) };
    } else {
      const charsRes = await processMixamoCharacters(io, tmpDir);
      const animsRes = await processMixamoAnimations(io, tmpDir);
      charactersManifest = charsRes.records.map((r) => ({
        id: r.spec.id,
        role: r.spec.role,
        path: `characters/${r.spec.id}.glb`,
        targetHeightM: r.spec.targetH,
        tris: r.tris,
        bytes: r.bytes,
      }));
      animationsManifest = {
        path: 'animations/mixamo_clips.glb',
        bytes: animsRes.bytes,
        clips: animsRes.clipNames,
      };
    }

    const villageItems = await processStaticGltfBatch(io, RAW_VILLAGE, path.join(OUT_WARTALES, 'village'), CURATED_VILLAGE, {
      maxTex: 256,
      preserveAlpha: false,
    });
    const natureItems = await processStaticGltfBatch(io, RAW_NATURE, path.join(OUT_WARTALES, 'nature'), CURATED_NATURE, {
      maxTex: 192,
      preserveAlpha: true,
      getTargetMaxTris: (f) => (TREE_FILE_SET.has(f) ? 600 : 340),
      simplifyError: 2.0,
      secondPassMaxTris: 720,
      secondPassTargetTris: 580,
      weldPositionsOnlyFor: TREE_FILE_SET,
    });

    let npcsManifest;
    let quaterniusAnimsManifest;
    let animalsManifest;
    if (deltaMode && hasExistingNpcsAndAnimals() && prevManifest?.npcs && prevManifest?.animals && prevManifest?.quaterniusAnims) {
      npcsManifest = prevManifest.npcs;
      quaterniusAnimsManifest = prevManifest.quaterniusAnims;
      animalsManifest = prevManifest.animals;
    } else {
      const npcRes = await processNpcs(io);
      npcsManifest = npcRes.npcs.map((i) => ({ ...i, path: `npcs/${i.file}` }));
      quaterniusAnimsManifest = npcRes.quaterniusAnims;

      const animalItems = [];
      cleanDir(path.join(OUT_WARTALES, 'animals'));
      for (const a of CURATED_ANIMALS) {
        const sub = await processStaticGltfBatch(io, RAW_ANIMALS, path.join(OUT_WARTALES, 'animals_tmp_' + a.file), [a.file], {
          maxTex: 256,
          keepAnimSet: a.anims,
          simplifyRatio: 0.45,
        });
        const srcTmp = path.join(OUT_WARTALES, 'animals_tmp_' + a.file, a.file);
        const dst = path.join(OUT_WARTALES, 'animals', a.file);
        fs.renameSync(srcTmp, dst);
        fs.rmSync(path.join(OUT_WARTALES, 'animals_tmp_' + a.file), { recursive: true, force: true });
        animalItems.push(sub[0]);
      }
      animalsManifest = animalItems.map((i) => ({ ...i, path: `animals/${i.file}` }));
    }

    const textureSets = await processPolyHavenTextures();

    const breakdown = {
      characters: summarizeFolderBytes(path.join(OUT_WARTALES, 'characters')),
      animations: summarizeFolderBytes(path.join(OUT_WARTALES, 'animations')),
      village: summarizeFolderBytes(path.join(OUT_WARTALES, 'village')),
      nature: summarizeFolderBytes(path.join(OUT_WARTALES, 'nature')),
      npcs: summarizeFolderBytes(path.join(OUT_WARTALES, 'npcs')),
      animals: summarizeFolderBytes(path.join(OUT_WARTALES, 'animals')),
      textures: summarizeFolderBytes(path.join(OUT_WARTALES, 'textures')),
    };

    const manifest = {
      version: '3.0C',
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
    };

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    const total = summarizeFolderBytes(OUT_WARTALES);
    manifest.totalBytes = total.total;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    console.log(`\n=== public/assets/wartales/ Size Breakdown ===`);
    for (const [k, v] of Object.entries(breakdown)) {
      console.log(`  ${k.padEnd(12)} ${(v.total / 1024).toFixed(1).padStart(8)} KB (${v.files} files)`);
    }
    console.log(`  TOTAL        ${(total.total / 1048576).toFixed(2)} MB (${total.files} files) in ${((performance.now() - t0) / 1000).toFixed(1)}s`);

    if (total.total > BUDGET_BYTES) {
      throw new Error(`public/assets/wartales/ exceeded ${(BUDGET_BYTES / 1048576).toFixed(1)} MB budget (${total.total} bytes)`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
