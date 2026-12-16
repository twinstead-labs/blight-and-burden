import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  cloneDocument,
  dedup,
  flatten,
  metalRough,
  prune,
  simplify,
  textureCompress,
  unpartition,
  weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';

const ROOT = process.cwd();
const RAW_GATE56 = path.join(ROOT, 'raw_assets', 'gate56_pack');
const RAW_3D = path.join(ROOT, 'raw_assets', '3D');

const ROCK_MOSS_GLTF = path.join(RAW_GATE56, 'models', 'rock_moss_set_01.gltf', 'rock_moss_set_01_1k.gltf');
const SINGLE_ROOT_GLTF = path.join(RAW_GATE56, 'models', 'Single Root.gltf', 'single_root_1k.gltf');
const RAW_RUINS = path.join(RAW_3D, 'Stuffin3D_Ruins');
const VKING_GLB_DIR = path.join(RAW_3D, 'Vking_Palisades', 'Wooden_Palisades', 'GLB');
const MURKY_GLB_DIR = path.join(RAW_3D, 'MurkyDev_SiegeCamp', 'MedievalSiegeCamp_Free_v1.0', 'GLB_Lite');
const QUAT_FANTASY_DIR = path.join(RAW_GATE56, 'Quaternius_FantasyProps', 'Exports', 'glTF');

const OUT_GATE56B = path.join(ROOT, 'public', 'assets', 'world', 'gate56b');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function countDocTris(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      tris += idx ? Math.floor(idx.getCount() / 3) : pos ? Math.floor(pos.getCount() / 3) : 0;
    }
  }
  return tris;
}

function measureDocBBox(doc) {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const p = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, p);
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[2] > maxZ) maxZ = p[2];
      }
    }
  }
  return {
    min: [Number(minX.toFixed(3)), Number(minY.toFixed(3)), Number(minZ.toFixed(3))],
    max: [Number(maxX.toFixed(3)), Number(maxY.toFixed(3)), Number(maxZ.toFixed(3))],
  };
}

function transformDocVertices(doc, { tx = 0, ty = 0, tz = 0, rotY = 0, sx = 1, sy = 1, sz = 1 }) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const visitedPos = new Set();
  const visitedNorm = new Set();

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (pos && !visitedPos.has(pos)) {
        visitedPos.add(pos);
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          const x0 = v[0] * sx;
          const y0 = v[1] * sy;
          const z0 = v[2] * sz;
          const xr = x0 * c + z0 * s + tx;
          const yr = y0 + ty;
          const zr = -x0 * s + z0 * c + tz;
          pos.setElement(i, [xr, yr, zr]);
        }
      }
      const norm = prim.getAttribute('NORMAL');
      if (norm && !visitedNorm.has(norm)) {
        visitedNorm.add(norm);
        const n = [0, 0, 0];
        for (let i = 0; i < norm.getCount(); i++) {
          norm.getElement(i, n);
          const nx = n[0] / sx;
          const ny = n[1] / sy;
          const nz = n[2] / sz;
          const rx = nx * c + nz * s;
          const rz = -nx * s + nz * c;
          const len = Math.hypot(rx, ny, rz) || 1;
          norm.setElement(i, [rx / len, ny / len, rz / len]);
        }
      }
    }
  }
}

function centerAndGroundDoc(doc, groundY = 0, targetHeight = null, targetMaxXz = null) {
  const bb = measureDocBBox(doc);
  if (!Number.isFinite(bb.min[1])) return bb;
  const curH = Math.max(0.001, bb.max[1] - bb.min[1]);
  const curXz = Math.max(0.001, bb.max[0] - bb.min[0], bb.max[2] - bb.min[2]);
  const sBase = targetMaxXz ? targetMaxXz / curXz : targetHeight ? targetHeight / curH : 1;
  const cx = (bb.min[0] + bb.max[0]) * 0.5;
  const cz = (bb.min[2] + bb.max[2]) * 0.5;
  transformDocVertices(doc, {
    tx: -cx * sBase,
    ty: -bb.min[1] * sBase + groundY,
    tz: -cz * sBase,
    sx: sBase,
    sy: sBase,
    sz: sBase,
  });
  return measureDocBBox(doc);
}

function bakeNodeTransformsToRoot(doc) {
  const scene = doc.getRoot().listScenes()[0];
  if (!scene) return;
  const tmpMat = new THREE.Matrix4();
  const attrHandled = new Set();

  const visitNode = (node, parentMat) => {
    const t = node.getTranslation();
    const r = node.getRotation();
    const sc = node.getScale();
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(t[0], t[1], t[2]),
      new THREE.Quaternion(r[0], r[1], r[2], r[3]),
      new THREE.Vector3(sc[0], sc[1], sc[2])
    );
    const world = new THREE.Matrix4().multiplyMatrices(parentMat, local);
    const normMat = new THREE.Matrix3().getNormalMatrix(world);

    const mesh = node.getMesh();
    if (mesh) {
      const vec = new THREE.Vector3();
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (pos && !attrHandled.has(pos)) {
          attrHandled.add(pos);
          const arr = [0, 0, 0];
          for (let i = 0; i < pos.getCount(); i++) {
            pos.getElement(i, arr);
            vec.set(arr[0], arr[1], arr[2]).applyMatrix4(world);
            pos.setElement(i, [vec.x, vec.y, vec.z]);
          }
        }
        const norm = prim.getAttribute('NORMAL');
        if (norm && !attrHandled.has(norm)) {
          attrHandled.add(norm);
          const arr = [0, 0, 0];
          for (let i = 0; i < norm.getCount(); i++) {
            norm.getElement(i, arr);
            vec.set(arr[0], arr[1], arr[2]).applyMatrix3(normMat).normalize();
            norm.setElement(i, [vec.x, vec.y, vec.z]);
          }
        }
      }
    }
    for (const ch of node.listChildren()) visitNode(ch, world);
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  };

  for (const rootNode of scene.listChildren()) {
    visitNode(rootNode, tmpMat.identity());
  }
}

async function optimizeAndWriteGlb(
  doc,
  outPath,
  { texSize = 512, targetRatio = null, targetTris = null, quality = 80, error = 0.04, weldTol = 0.002 } = {}
) {
  const bufs = doc.getRoot().listBuffers();
  if (bufs.length > 1) {
    await doc.transform(unpartition());
    const mainBuf = doc.getRoot().listBuffers()[0];
    for (const acc of doc.getRoot().listAccessors()) acc.setBuffer(mainBuf);
  }
  await doc.transform(metalRough(), dedup(), prune());

  let curTris = countDocTris(doc);
  const desiredRatio = targetTris ? Math.min(0.95, targetTris / Math.max(1, curTris)) : targetRatio;
  if (desiredRatio && curTris > 320 && desiredRatio < 0.99) {
    await doc.transform(
      weld({ tolerance: weldTol }),
      simplify({ simplifier: MeshoptSimplifier, ratio: desiredRatio, error })
    );
    curTris = countDocTris(doc);
    if (targetTris && curTris > targetTris * 1.25) {
      const retryRatio = Math.max(0.05, (targetTris / curTris) * 0.85);
      await doc.transform(
        weld({ tolerance: Math.max(weldTol * 4, 0.05) }),
        simplify({ simplifier: MeshoptSimplifier, ratio: retryRatio, error: 0.85, lockBorder: false })
      );
    }
  }

  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality })
  );

  const postBufs = doc.getRoot().listBuffers();
  if (postBufs.length > 1) {
    await doc.transform(unpartition());
    const mainBuf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
    for (const acc of doc.getRoot().listAccessors()) acc.setBuffer(mainBuf);
    await doc.transform(prune());
  }

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const bin = await io.writeBinary(doc);
  fs.writeFileSync(outPath, bin);
  return {
    tris: countDocTris(doc),
    bbox: measureDocBBox(doc),
    bytes: bin.byteLength,
  };
}

async function desaturateTentTextures(doc) {
  for (const tex of doc.getRoot().listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const processed = await sharp(Buffer.from(img))
      .modulate({ saturation: 0.22, brightness: 0.60 })
      .tint({ r: 108, g: 102, b: 84 })
      .png()
      .toBuffer();
    tex.setImage(new Uint8Array(processed));
    tex.setMimeType('image/png');
  }
}

async function buildMossRocks(io) {
  if (!fs.existsSync(ROCK_MOSS_GLTF)) throw new Error(`Missing rock_moss_set_01: ${ROCK_MOSS_GLTF}`);
  const master = await io.read(ROCK_MOSS_GLTF);
  const masterNodes = master.getRoot().listNodes().filter((n) => /rock_moss_set_01_rock0\d/i.test(n.getName()));
  if (masterNodes.length !== 6) {
    throw new Error(`Expected 6 rock nodes in rock_moss_set_01, found ${masterNodes.length}`);
  }

  const out = {};
  for (let i = 1; i <= 6; i++) {
    const key = `rock_moss_0${i}`;
    const nodeName = `rock_moss_set_01_rock0${i}`;
    const doc = cloneDocument(master);
    await doc.transform(flatten());
    for (const node of doc.getRoot().listNodes()) {
      if (node.getName() !== nodeName) {
        node.dispose();
      } else {
        node.setTranslation([0, 0, 0]);
        node.setRotation([0, 0, 0, 1]);
        node.setScale([1, 1, 1]);
      }
    }
    await doc.transform(prune());
    centerAndGroundDoc(doc, 0, null, 1.35 + (i % 3) * 0.22);

    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.84, 0.85, 0.80, 1.0]);
      m.setMetallicFactor(0.0);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.92, 0.92));
      m.setDoubleSided(false);
    }

    const outPath = path.join(OUT_GATE56B, `${key}.glb`);
    const meta = await optimizeAndWriteGlb(doc, outPath, {
      texSize: 512,
      targetTris: 280,
      quality: 80,
      error: 0.14,
      weldTol: 0.008,
    });
    out[key] = {
      file: `gate56b/${key}.glb`,
      source: 'rock_moss_set_01.gltf',
      node: nodeName,
      ...meta,
    };
  }
  return out;
}

async function buildSingleHeroRoot(io) {
  if (!fs.existsSync(SINGLE_ROOT_GLTF)) throw new Error(`Missing Single Root: ${SINGLE_ROOT_GLTF}`);
  const doc = await io.read(SINGLE_ROOT_GLTF);
  bakeNodeTransformsToRoot(doc);
  centerAndGroundDoc(doc, 0, null, 3.4);

  for (const m of doc.getRoot().listMaterials()) {
    m.setBaseColorFactor([0.78, 0.75, 0.70, 1.0]);
    m.setMetallicFactor(0.0);
    m.setRoughnessFactor(0.94);
    m.setDoubleSided(false);
  }

  const outPath = path.join(OUT_GATE56B, 'hero_single_root.glb');
  const meta = await optimizeAndWriteGlb(doc, outPath, {
    texSize: 1024,
    targetTris: 4200,
    quality: 82,
    error: 0.12,
    weldTol: 0.008,
  });
  return {
    hero_single_root: {
      file: 'gate56b/hero_single_root.glb',
      source: 'Single Root.gltf',
      ...meta,
    },
  };
}

async function buildOutpostAndCampAssets(io) {
  const specs = [
    // Sunken Outpost collapsed ruins (Anchor 1)
    {
      key: 'ruin_outpost_tower',
      src: path.join(RAW_RUINS, 'medieval-castle-ruin.glb'),
      source: 'Stuffin3D_Ruins',
      h: 8.2,
      targetTris: 5200,
      texSize: 1024,
      error: 0.65,
      weldTol: 0.04,
      mode: 'ruin',
    },
    {
      key: 'ruin_outpost_arch',
      src: path.join(RAW_RUINS, 'medieval-castle-roman.glb'),
      source: 'Stuffin3D_Ruins',
      h: 4.8,
      targetTris: 3400,
      texSize: 512,
      error: 0.65,
      weldTol: 0.04,
      mode: 'ruin',
    },
    // Tall reinforced log palisade (Anchor 2 - Vking_Palisades)
    {
      key: 'vking_palisade_braced',
      src: path.join(VKING_GLB_DIR, 'SM_palisade_braced.glb'),
      source: 'Vking_Palisades',
      h: 3.35,
      targetTris: 1400,
      texSize: 512,
      error: 0.25,
      weldTol: 0.025,
      mode: 'palisade',
    },
    {
      key: 'vking_palisade_logs',
      src: path.join(VKING_GLB_DIR, 'SM_palisade_logs.glb'),
      source: 'Vking_Palisades',
      h: 3.35,
      targetTris: 1200,
      texSize: 512,
      error: 0.25,
      weldTol: 0.025,
      mode: 'palisade',
    },
    {
      key: 'vking_palisade_stakes',
      src: path.join(VKING_GLB_DIR, 'SM_palisade_stakes.glb'),
      source: 'Vking_Palisades',
      h: 1.55,
      targetTris: 900,
      texSize: 512,
      error: 0.25,
      weldTol: 0.025,
      mode: 'palisade',
    },
    // MurkyDev dark weathered tent & camp kit (Anchor 3)
    {
      key: 'md_tent_dark',
      src: path.join(MURKY_GLB_DIR, 'Tents', 'SM_Tent_A_Red_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      h: 2.55,
      ratio: 0.9,
      texSize: 512,
      mode: 'tent_dark',
    },
    {
      key: 'md_campfire',
      src: path.join(MURKY_GLB_DIR, 'Camp', 'SM_Campfire_01_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      maxXz: 1.7,
      ratio: 0.9,
      texSize: 512,
      mode: 'wood_prop',
    },
    {
      key: 'md_bedroll',
      src: path.join(MURKY_GLB_DIR, 'Camp', 'SM_Bedroll_01_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      maxXz: 1.85,
      ratio: 0.9,
      texSize: 512,
      mode: 'tent_dark',
    },
    {
      key: 'md_torch_stand',
      src: path.join(MURKY_GLB_DIR, 'Props', 'SM_TorchStand_01_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      h: 2.25,
      ratio: 0.9,
      texSize: 512,
      mode: 'wood_prop',
    },
    // Manifest-only Quaternius_FantasyProps Alchemy Kit
    { key: 'fp_table_large', src: path.join(QUAT_FANTASY_DIR, 'Table_Large.gltf'), source: 'Quaternius_FantasyProps', h: 0.92, ratio: 0.85, mode: 'wood_prop' },
    { key: 'fp_workbench_drawers', src: path.join(QUAT_FANTASY_DIR, 'Workbench_Drawers.gltf'), source: 'Quaternius_FantasyProps', h: 1.05, ratio: 0.80, mode: 'wood_prop' },
    { key: 'fp_shelf_bottles', src: path.join(QUAT_FANTASY_DIR, 'Shelf_Small_Bottles.gltf'), source: 'Quaternius_FantasyProps', h: 0.56, targetTris: 1400, error: 0.15, weldTol: 0.01, mode: 'alchemy_glass' },
    { key: 'fp_potion_1', src: path.join(QUAT_FANTASY_DIR, 'Potion_1.gltf'), source: 'Quaternius_FantasyProps', h: 0.34, ratio: 0.85, mode: 'alchemy_glass' },
    { key: 'fp_potion_2', src: path.join(QUAT_FANTASY_DIR, 'Potion_2.gltf'), source: 'Quaternius_FantasyProps', h: 0.34, ratio: 0.85, mode: 'alchemy_glass' },
    { key: 'fp_potion_4', src: path.join(QUAT_FANTASY_DIR, 'Potion_4.gltf'), source: 'Quaternius_FantasyProps', h: 0.36, ratio: 0.85, mode: 'alchemy_glass' },
    { key: 'fp_small_bottles', src: path.join(QUAT_FANTASY_DIR, 'SmallBottles_1.gltf'), source: 'Quaternius_FantasyProps', h: 0.32, ratio: 0.85, mode: 'alchemy_glass' },
    { key: 'fp_bottle_1', src: path.join(QUAT_FANTASY_DIR, 'Bottle_1.gltf'), source: 'Quaternius_FantasyProps', h: 0.36, ratio: 0.85, mode: 'alchemy_glass' },
    { key: 'fp_book_stack', src: path.join(QUAT_FANTASY_DIR, 'Book_Stack_1.gltf'), source: 'Quaternius_FantasyProps', h: 0.24, ratio: 0.85, mode: 'wood_prop' },
    { key: 'fp_stool', src: path.join(QUAT_FANTASY_DIR, 'Stool.gltf'), source: 'Quaternius_FantasyProps', h: 0.52, ratio: 0.85, mode: 'wood_prop' },
    { key: 'fp_chest_wood', src: path.join(QUAT_FANTASY_DIR, 'Chest_Wood.gltf'), source: 'Quaternius_FantasyProps', h: 0.68, ratio: 0.80, mode: 'wood_prop' },
    { key: 'fp_pot_1', src: path.join(QUAT_FANTASY_DIR, 'Pot_1.gltf'), source: 'Quaternius_FantasyProps', h: 0.44, ratio: 0.85, mode: 'metal_dark' },
    // Gate 5.6B-2 Siege Battery kit (MurkyDev_SiegeCamp GLB_Lite)
    {
      key: 'md_ballista',
      src: path.join(MURKY_GLB_DIR, 'Siege', 'SM_Ballista_01_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      h: 2.35,
      targetTris: 1400,
      texSize: 512,
      mode: 'palisade',
    },
    {
      key: 'md_ammo_pile',
      src: path.join(MURKY_GLB_DIR, 'Siege', 'SM_Stone_Ammo_Pile_01_Lite.glb'),
      source: 'MurkyDev_SiegeCamp',
      maxXz: 1.95,
      targetTris: 800,
      texSize: 512,
      mode: 'ruin',
    },
  ];

  const out = {};
  for (const spec of specs) {
    if (!fs.existsSync(spec.src)) throw new Error(`Missing source asset: ${spec.src}`);
    const doc = await io.read(spec.src);
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, 0, spec.h ?? null, spec.maxXz ?? null);

    if (spec.mode === 'tent_dark') {
      await desaturateTentTextures(doc);
    }

    for (const m of doc.getRoot().listMaterials()) {
      const mn = (m.getName() || '').toLowerCase();
      m.setDoubleSided(true);
      if (spec.mode === 'ruin') {
        m.setBaseColorFactor([0.68, 0.70, 0.64, 1.0]);
        m.setRoughnessFactor(0.94);
        m.setMetallicFactor(0.0);
      } else if (spec.mode === 'palisade') {
        m.setBaseColorFactor([0.56, 0.48, 0.40, 1.0]);
        m.setRoughnessFactor(0.94);
        m.setMetallicFactor(0.0);
      } else if (spec.mode === 'tent_dark') {
        m.setBaseColorFactor([0.62, 0.58, 0.48, 1.0]);
        m.setRoughnessFactor(0.95);
        m.setMetallicFactor(0.0);
      } else if (spec.mode === 'alchemy_glass') {
        m.setBaseColorFactor([0.84, 0.86, 0.84, 1.0]);
        m.setRoughnessFactor(mn.includes('glass') ? 0.32 : 0.88);
        m.setMetallicFactor(0.05);
      } else if (spec.mode === 'metal_dark' || mn.includes('metal') || mn.includes('iron')) {
        m.setBaseColorFactor([0.52, 0.52, 0.54, 1.0]);
        m.setRoughnessFactor(0.58);
        m.setMetallicFactor(0.55);
      } else {
        m.setBaseColorFactor([0.78, 0.72, 0.64, 1.0]);
        m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.90, 0.88));
        m.setMetallicFactor(0.0);
      }
    }

    const outPath = path.join(OUT_GATE56B, `${spec.key}.glb`);
    const meta = await optimizeAndWriteGlb(doc, outPath, {
      texSize: spec.texSize ?? 512,
      targetRatio: spec.ratio ?? null,
      targetTris: spec.targetTris ?? null,
      quality: 80,
      error: spec.error ?? 0.04,
      weldTol: spec.weldTol ?? 0.002,
    });
    out[spec.key] = {
      file: `gate56b/${spec.key}.glb`,
      source: spec.source,
      ...meta,
    };
  }
  return out;
}

async function run() {
  ensureDir(OUT_GATE56B);
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  console.log('1. Exporting 6 rock_moss_01..06 variants -> public/assets/world/gate56b/...');
  const rocks = await buildMossRocks(io);

  console.log('2. Exporting 1 hero Single Root -> public/assets/world/gate56b/hero_single_root.glb...');
  const heroRoot = await buildSingleHeroRoot(io);

  console.log('3. Exporting Sunken Outpost Ruins, Vking Palisades, MurkyDev Dark Tent & Alchemy Props...');
  const outpostAndCamp = await buildOutpostAndCampAssets(io);

  const manifest = {
    version: '5.6B-2',
    generatedAt: new Date().toISOString(),
    notes: 'Gate 5.6B-2 manifest-only export from read-only raw_assets/.',
    assets: {
      ...rocks,
      ...heroRoot,
      ...outpostAndCamp,
    },
  };

  fs.writeFileSync(path.join(OUT_GATE56B, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('Done! Manifest written -> public/assets/world/gate56b/manifest.json');
  for (const [k, v] of Object.entries(manifest.assets)) {
    console.log(`  - ${k}: ${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
