import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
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
const RAW_BREAKTHROUGH = path.join(ROOT, 'raw_assets', 'gate56_breakthrough');
const RAW_MODELS = path.join(RAW_BREAKTHROUGH, 'models');
const RAW_TEX = path.join(RAW_BREAKTHROUGH, 'textures');
const RAW_NATURE = path.join(ROOT, 'raw_assets', '3D', 'Quaternius_Nature', 'glTF');

const OUT_GATE57 = path.join(ROOT, 'public', 'assets', 'world', 'gate57');
const OUT_NATURE = path.join(OUT_GATE57, 'nature');
const OUT_PBR57 = path.join(ROOT, 'public', 'assets', 'world', 'pbr_57');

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

function transformDocVertices(doc, { tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1 }) {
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
          pos.setElement(i, [v[0] * sx + tx, v[1] * sy + ty, v[2] * sz + tz]);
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
          const len = Math.hypot(nx, ny, nz) || 1;
          norm.setElement(i, [nx / len, ny / len, nz / len]);
        }
      }
    }
  }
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

function centerAndGroundDoc(doc, { groundY = 0, targetHeight = null, targetMaxXz = null } = {}) {
  const bb = measureDocBBox(doc);
  if (!Number.isFinite(bb.min[1])) return bb;
  const curH = Math.max(0.001, bb.max[1] - bb.min[1]);
  const curXz = Math.max(0.001, bb.max[0] - bb.min[0], bb.max[2] - bb.min[2]);
  const sBase = targetHeight ? targetHeight / curH : targetMaxXz ? targetMaxXz / curXz : 1;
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

async function decimateAndWriteGlb(
  doc,
  io,
  outPath,
  {
    texSize = 512,
    quality = 80,
    minTris = 0,
    maxTris = 999999,
    targetTris = null,
    weldTol = 0.004,
    error = 0.05,
  } = {}
) {
  const bufs = doc.getRoot().listBuffers();
  if (bufs.length > 1) {
    await doc.transform(unpartition());
    const mainBuf = doc.getRoot().listBuffers()[0];
    for (const acc of doc.getRoot().listAccessors()) acc.setBuffer(mainBuf);
  }
  await doc.transform(metalRough(), dedup(), prune());

  let curTris = countDocTris(doc);
  if (targetTris && curTris > targetTris * 1.05) {
    const ratio = Math.max(0.02, Math.min(0.95, targetTris / Math.max(1, curTris)));
    await doc.transform(
      weld({ tolerance: weldTol }),
      simplify({ simplifier: MeshoptSimplifier, ratio, error, lockBorder: false })
    );
    curTris = countDocTris(doc);
    if (curTris > maxTris) {
      const retryRatio = Math.max(0.02, (targetTris / Math.max(1, curTris)) * 0.85);
      await doc.transform(
        weld({ tolerance: Math.max(weldTol * 3, 0.02) }),
        simplify({ simplifier: MeshoptSimplifier, ratio: retryRatio, error: Math.max(error * 4, 0.35), lockBorder: false })
      );
      curTris = countDocTris(doc);
    }
    if (curTris < minTris) {
      throw new Error(`Decimated ${path.basename(outPath)} below minTris (${curTris} < ${minTris})`);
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

  const bin = await io.writeBinary(doc);
  fs.writeFileSync(outPath, bin);
  return {
    tris: countDocTris(doc),
    bbox: measureDocBBox(doc),
    bytes: bin.byteLength,
  };
}

async function buildHeroModels(io) {
  const specs = [
    {
      key: 'rock_face_01',
      src: path.join(RAW_MODELS, 'rock_face_01', 'rock_face_01_1k.gltf'),
      targetHeight: 8.5,
      targetTris: 4400,
      minTris: 3500,
      maxTris: 6000,
      texSize: 1024,
      weldTol: 0.008,
      error: 0.06,
      tint: [0.80, 0.80, 0.76, 1.0],
      roughness: 0.92,
    },
    {
      key: 'rock_face_02',
      src: path.join(RAW_MODELS, 'rock_face_02', 'rock_face_02_1k.gltf'),
      targetHeight: 9.2,
      targetTris: 5200,
      minTris: 4000,
      maxTris: 7000,
      texSize: 1024,
      weldTol: 0.008,
      error: 0.06,
      tint: [0.78, 0.78, 0.74, 1.0],
      roughness: 0.92,
    },
    {
      key: 'tree_stump_01',
      src: path.join(RAW_MODELS, 'tree_stump_01', 'tree_stump_01_1k.gltf'),
      targetMaxXz: 2.8,
      targetTris: 2450,
      minTris: 2000,
      maxTris: 3000,
      texSize: 1024,
      weldTol: 0.006,
      error: 0.14,
      tint: [0.64, 0.58, 0.50, 1.0],
      roughness: 0.94,
    },
    {
      key: 'dead_tree_trunk',
      src: path.join(RAW_MODELS, 'dead_tree_trunk', 'dead_tree_trunk_1k.gltf'),
      targetMaxXz: 5.4,
      targetTris: 3450,
      minTris: 3000,
      maxTris: 4000,
      texSize: 1024,
      weldTol: 0.006,
      error: 0.18,
      tint: [0.58, 0.52, 0.45, 1.0],
      roughness: 0.94,
    },
  ];

  const out = {};
  for (const s of specs) {
    if (!fs.existsSync(s.src)) throw new Error(`Missing Gate 5.7 hero model: ${s.src}`);
    const doc = await io.read(s.src);
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, {
      groundY: 0,
      targetHeight: s.targetHeight ?? null,
      targetMaxXz: s.targetMaxXz ?? null,
    });

    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor(s.tint);
      m.setMetallicFactor(0.0);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? s.roughness, s.roughness));
      m.setDoubleSided(false);
    }

    const outPath = path.join(OUT_GATE57, `${s.key}.glb`);
    const meta = await decimateAndWriteGlb(doc, io, outPath, {
      texSize: s.texSize,
      quality: 82,
      minTris: s.minTris,
      maxTris: s.maxTris,
      targetTris: s.targetTris,
      weldTol: s.weldTol,
      error: s.error,
    });
    out[s.key] = {
      file: `gate57/${s.key}.glb`,
      source: `gate56_breakthrough/models/${s.key}`,
      ...meta,
    };
  }
  return out;
}

async function buildPbr57Textures() {
  const specs = [
    // Strictly preserve 2:1 aspect ratio on cliff_rock_* (2048x1024 -> 1024x512)
    { key: 'cliff_rock_diff', src: 'cliff_rock_diff.jpg', w: 1024, h: 512, q: 82 },
    { key: 'cliff_rock_nor', src: 'cliff_rock_nor.jpg', w: 1024, h: 512, q: 88 },
    { key: 'cliff_rock_rough', src: 'cliff_rock_rough.jpg', w: 1024, h: 512, q: 88 },
    // Poly Haven 1:1 ground substrates (2048x2048 -> 1024x1024)
    { key: 'forest_ground_diff', src: 'forest_ground_diff.jpg', w: 1024, h: 1024, q: 82 },
    { key: 'forest_ground_nor', src: 'forest_ground_nor.jpg', w: 1024, h: 1024, q: 88 },
    { key: 'forest_ground_rough', src: 'forest_ground_rough.jpg', w: 1024, h: 1024, q: 88 },
    { key: 'roots_ground_diff', src: 'roots_ground_diff.jpg', w: 1024, h: 1024, q: 82 },
    { key: 'roots_ground_nor', src: 'roots_ground_nor.jpg', w: 1024, h: 1024, q: 88 },
    { key: 'roots_ground_rough', src: 'roots_ground_rough.jpg', w: 1024, h: 1024, q: 88 },
  ];

  const out = {};
  for (const sp of specs) {
    const srcPath = path.join(RAW_TEX, sp.src);
    if (!fs.existsSync(srcPath)) throw new Error(`Missing PBR 5.7 texture: ${srcPath}`);
    const outPath = path.join(OUT_PBR57, `${sp.key}.webp`);
    const info = await sharp(srcPath)
      .resize(sp.w, sp.h, { fit: 'fill' })
      .webp({ quality: sp.q, effort: 4 })
      .toFile(outPath);
    out[sp.key] = {
      file: `pbr_57/${sp.key}.webp`,
      width: info.width,
      height: info.height,
      bytes: info.size,
      aspectRatio: Number((info.width / info.height).toFixed(2)),
    };
  }
  return out;
}

async function desaturateQuaterniusTextures(doc, kind) {
  for (const tex of doc.getRoot().listTextures()) {
    const uri = (tex.getURI() || tex.getName() || '').toLowerCase();
    const img = tex.getImage();
    if (!img) continue;
    // NEVER re-tint tangent-space normal maps
    if (uri.includes('normal')) continue;

    let sat = 0.45;
    let bri = 0.66;
    let tint = { r: 78, g: 82, b: 60 }; // muted mossy olive

    if (uri.includes('leaf_pine')) {
      sat = 0.42;
      bri = 0.62;
      tint = { r: 54, g: 68, b: 48 }; // dark pine #2e3d2b family
    } else if (uri.includes('leaves') || uri.includes('grass')) {
      sat = kind === 'understorey' ? 0.48 : 0.44;
      bri = kind === 'ground' ? 0.68 : 0.64;
      tint = kind === 'ground' ? { r: 92, g: 82, b: 56 } : { r: 70, g: 76, b: 50 };
    } else if (uri.includes('bark')) {
      sat = 0.36;
      bri = kind === 'dead_tree' ? 0.56 : 0.64;
      tint = kind === 'dead_tree' ? { r: 58, g: 50, b: 42 } : { r: 74, g: 62, b: 48 };
    } else if (uri.includes('rock')) {
      sat = 0.34;
      bri = 0.62;
      tint = { r: 86, g: 84, b: 78 };
    } else if (uri.includes('mushroom')) {
      sat = 0.38;
      bri = 0.66;
      tint = { r: 96, g: 86, b: 64 };
    }

    const buf = await sharp(Buffer.from(img))
      .ensureAlpha()
      .modulate({ saturation: sat, brightness: bri })
      .tint(tint)
      .png()
      .toBuffer();
    tex.setImage(new Uint8Array(buf));
    tex.setMimeType('image/png');
  }
}

async function buildCuratedNatureAssets(io) {
  const specs = [
    // Pines (4)
    { key: 'pine_01', src: 'Pine_1.gltf', kind: 'pine', h: 9.8, targetTris: 2100 },
    { key: 'pine_02', src: 'Pine_2.gltf', kind: 'pine', h: 10.6, targetTris: 2100 },
    { key: 'pine_03', src: 'Pine_3.gltf', kind: 'pine', h: 9.2, targetTris: 2200 },
    { key: 'pine_04', src: 'Pine_4.gltf', kind: 'pine', h: 11.0, targetTris: 2100 },
    // Dead branched trees (4)
    { key: 'dead_tree_01', src: 'DeadTree_1.gltf', kind: 'dead_tree', h: 7.4, targetTris: 2400 },
    { key: 'dead_tree_02', src: 'DeadTree_2.gltf', kind: 'dead_tree', h: 8.2, targetTris: 2400 },
    { key: 'dead_tree_03', src: 'DeadTree_3.gltf', kind: 'dead_tree', h: 7.0, targetTris: 2300 },
    { key: 'dead_tree_04', src: 'DeadTree_4.gltf', kind: 'dead_tree', h: 8.6, targetTris: 2400 },
    // Woodland & twisted canopy trees (4)
    { key: 'common_tree_01', src: 'CommonTree_1.gltf', kind: 'woodland', h: 8.2, targetTris: 2400 },
    { key: 'common_tree_02', src: 'CommonTree_2.gltf', kind: 'woodland', h: 8.8, targetTris: 2400 },
    { key: 'twisted_tree_01', src: 'TwistedTree_1.gltf', kind: 'twisted', h: 7.8, targetTris: 2500 },
    { key: 'twisted_tree_02', src: 'TwistedTree_2.gltf', kind: 'twisted', h: 8.4, targetTris: 2500 },
    // Understorey & ground (8) — STRICTLY ZERO bright flowers or petals
    { key: 'bush_common', src: 'Bush_Common.gltf', kind: 'understorey', h: 1.45, targetTris: 900 },
    { key: 'fern_01', src: 'Fern_1.gltf', kind: 'understorey', h: 0.72, targetTris: 240 },
    { key: 'grass_tall', src: 'Grass_Common_Tall.gltf', kind: 'ground', h: 0.68, targetTris: 240 },
    { key: 'grass_wispy', src: 'Grass_Wispy_Short.gltf', kind: 'ground', h: 0.42, targetTris: 220 },
    { key: 'rock_med_01', src: 'Rock_Medium_1.gltf', kind: 'rock', maxXz: 1.65, targetTris: 220 },
    { key: 'rock_med_02', src: 'Rock_Medium_2.gltf', kind: 'rock', maxXz: 1.50, targetTris: 200 },
    { key: 'pebble_01', src: 'Pebble_Round_1.gltf', kind: 'rock', maxXz: 0.42, targetTris: 120 },
    { key: 'fungus_shelf', src: 'Mushroom_Laetiporus.gltf', kind: 'fungus', maxXz: 0.85, targetTris: 360 },
  ];

  const out = {};
  for (const s of specs) {
    const srcPath = path.join(RAW_NATURE, s.src);
    if (!fs.existsSync(srcPath)) throw new Error(`Missing Quaternius_Nature asset: ${srcPath}`);
    const doc = await io.read(srcPath);
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, {
      groundY: 0,
      targetHeight: s.h ?? null,
      targetMaxXz: s.maxXz ?? null,
    });

    await desaturateQuaterniusTextures(doc, s.kind);

    for (const m of doc.getRoot().listMaterials()) {
      const mn = (m.getName() || '').toLowerCase();
      m.setMetallicFactor(0.0);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.90, 0.90));
      const isFoliageCard = mn.includes('leaf') || mn.includes('leaves') || mn.includes('fern');
      if (isFoliageCard || m.getAlphaMode() === 'MASK' && !mn.includes('bark')) {
        m.setAlphaMode('MASK');
        m.setAlphaCutoff(0.45);
        m.setDoubleSided(true);
      } else {
        m.setAlphaMode('OPAQUE');
        m.setDoubleSided(mn.includes('grass') || s.kind === 'ground');
      }
      if (mn.includes('bark') || s.kind === 'dead_tree') {
        m.setBaseColorFactor([0.86, 0.80, 0.72, 1.0]);
      } else if (s.kind === 'rock') {
        m.setBaseColorFactor([0.84, 0.84, 0.80, 1.0]);
      } else if (s.kind === 'fungus') {
        m.setBaseColorFactor([0.88, 0.84, 0.70, 1.0]);
      } else {
        m.setBaseColorFactor([0.92, 0.94, 0.86, 1.0]);
      }
    }

    const outPath = path.join(OUT_NATURE, `${s.key}.glb`);
    const meta = await decimateAndWriteGlb(doc, io, outPath, {
      texSize: 512,
      quality: 78,
      targetTris: s.targetTris,
      minTris: 40,
      maxTris: Math.round(s.targetTris * 1.25),
      weldTol: s.kind === 'ground' || s.kind === 'rock' ? 0.008 : 0.025,
      error: s.kind === 'ground' || s.kind === 'rock' ? 0.14 : 0.55,
    });
    out[s.key] = {
      file: `gate57/nature/${s.key}.glb`,
      source: `Quaternius_Nature/${s.src}`,
      kind: s.kind,
      ...meta,
    };
  }
  return out;
}

async function run() {
  ensureDir(OUT_GATE57);
  ensureDir(OUT_NATURE);
  ensureDir(OUT_PBR57);

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  console.log('1. Exporting decimated hero models (rock_face_01/02, tree_stump_01, dead_tree_trunk)...');
  const models = await buildHeroModels(io);

  console.log('2. Exporting 9 PBR textures (2:1 cliff_rock + 1:1 forest_ground & roots_ground)...');
  const textures = await buildPbr57Textures();

  console.log('3. Exporting curated desaturated Quaternius_Nature dark-fantasy harvest...');
  const nature = await buildCuratedNatureAssets(io);

  const manifest = {
    version: '5.7A',
    generatedAt: new Date().toISOString(),
    notes: 'Gate 5.7A curated breakthrough models, 2:1 cliff PBR, ground PBR & desaturated Quaternius_Nature harvest.',
    models,
    textures,
    nature,
  };

  fs.writeFileSync(path.join(OUT_GATE57, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('Done! Manifest -> public/assets/world/gate57/manifest.json');
  for (const section of ['models', 'textures', 'nature']) {
    console.log(`\n[${section.toUpperCase()}]`);
    for (const [k, v] of Object.entries(manifest[section])) {
      if (v.tris !== undefined) {
        console.log(`  - ${k}: ${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`);
      } else {
        console.log(`  - ${k}: ${v.width}x${v.height}, ${(v.bytes / 1024).toFixed(1)} KB`);
      }
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
