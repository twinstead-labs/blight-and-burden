import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  cloneDocument,
  dedup,
  flatten,
  join,
  mergeDocuments,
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
const RAW_GATE55 = path.join(ROOT, 'raw_assets', 'gate55_pack');
const RAW_3D = path.join(ROOT, 'raw_assets', '3D');
const QUAT_GLTF_DIR = path.join(RAW_3D, 'Quaternius_Village', 'Medieval Village MegaKit[Standard]', 'glTF');
const AOA_GLB_DIR = path.join(RAW_3D, 'AgentOnAir_Props', 'Medieval_50', 'glb');
const MURKY_GLB_DIR = path.join(RAW_3D, 'MurkyDev_SiegeCamp', 'MedievalSiegeCamp_Free_v1.0', 'GLB_Lite');
const VKING_GLB_DIR = path.join(RAW_3D, 'Vking_Palisades', 'Wooden_Palisades', 'GLB');

const OUT_PBR55 = path.join(ROOT, 'public', 'assets', 'world', 'pbr_55');
const OUT_GATE55 = path.join(ROOT, 'public', 'assets', 'world', 'gate55');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function scanPackFormats() {
  const report = {};
  if (!fs.existsSync(RAW_3D)) return report;
  for (const entry of fs.readdirSync(RAW_3D, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const exts = {};
    const walk = (dir) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) walk(full);
        else {
          const ext = path.extname(d.name).toLowerCase();
          if (['.gltf', '.glb', '.fbx', '.obj', '.png', '.jpg', '.webp'].includes(ext)) {
            exts[ext] = (exts[ext] || 0) + 1;
          }
        }
      }
    };
    walk(path.join(RAW_3D, entry.name));
    report[entry.name] = exts;
  }
  return report;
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
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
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

function centerAndGroundDoc(doc, groundY = 0, targetMaxHeight = null) {
  const bb = measureDocBBox(doc);
  if (!Number.isFinite(bb.min[1])) return bb;
  const curH = Math.max(0.001, bb.max[1] - bb.min[1]);
  const scale = targetMaxHeight ? targetMaxHeight / curH : 1;
  const cx = (bb.min[0] + bb.max[0]) * 0.5;
  const cz = (bb.min[2] + bb.max[2]) * 0.5;
  transformDocVertices(doc, {
    tx: -cx * scale,
    ty: -bb.min[1] * scale + groundY,
    tz: -cz * scale,
    sx: scale,
    sy: scale,
    sz: scale,
  });
  return measureDocBBox(doc);
}

function bakeNodeTransformsToRoot(doc) {
  // Flatten hierarchical glTF scene transforms (used in wooden_barrels_01 / Poly Haven GLTFs) into vertex attributes
  const scene = doc.getRoot().listScenes()[0];
  if (!scene) return;
  const tmpMat = new THREE.Matrix4();
  const posAttrHandled = new Map();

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
        if (pos && !posAttrHandled.has(pos)) {
          posAttrHandled.set(pos, true);
          const arr = [0, 0, 0];
          for (let i = 0; i < pos.getCount(); i++) {
            pos.getElement(i, arr);
            vec.set(arr[0], arr[1], arr[2]).applyMatrix4(world);
            pos.setElement(i, [vec.x, vec.y, vec.z]);
          }
        }
        const norm = prim.getAttribute('NORMAL');
        if (norm && !posAttrHandled.has(norm)) {
          posAttrHandled.set(norm, true);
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

async function exportPbr55Textures() {
  ensureDir(OUT_PBR55);
  const srcDir = path.join(RAW_GATE55, 'textures');
  const names = [
    'cobble_diff', 'cobble_nor', 'cobble_rough',
    'mud_diff', 'mud_nor', 'mud_rough',
    'grass_diff', 'grass_nor', 'grass_rough',
    'ash_diff', 'ash_nor', 'ash_rough',
    'wood_diff', 'wood_nor', 'wood_rough',
  ];

  const outputs = {};
  for (const stem of names) {
    const src = path.join(srcDir, `${stem}.jpg`);
    if (!fs.existsSync(src)) throw new Error(`Missing PBR texture: ${src}`);
    const out = path.join(OUT_PBR55, `${stem}.webp`);
    const isDiff = stem.endsWith('_diff');
    await sharp(src)
      .resize(1024, 1024, { fit: 'cover' })
      .webp({ quality: isDiff ? 80 : 84 })
      .toFile(out);
    outputs[stem] = {
      path: `pbr_55/${stem}.webp`,
      colorSpace: isDiff ? 'srgb' : 'linear',
      bytes: fs.statSync(out).size,
    };
  }

  // Pack all 4 terrain roughness maps into 1 linear 512x512 RGBA WebP (R=cobble, G=mud, B=grass, A=ash)
  // so WebGL2 terrain fragment shader uses only +1 sampler for all 4 terrain roughnesses!
  const extractGray512 = async (stem) => {
    const { data } = await sharp(path.join(srcDir, `${stem}.jpg`))
      .resize(512, 512, { fit: 'cover' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return data;
  };
  const [rCob, gMud, bGrs, aAsh] = await Promise.all([
    extractGray512('cobble_rough'),
    extractGray512('mud_rough'),
    extractGray512('grass_rough'),
    extractGray512('ash_rough'),
  ]);
  const rgba = Buffer.alloc(512 * 512 * 4);
  for (let i = 0; i < 512 * 512; i++) {
    rgba[i * 4] = rCob[i];
    rgba[i * 4 + 1] = gMud[i];
    rgba[i * 4 + 2] = bGrs[i];
    rgba[i * 4 + 3] = aAsh[i];
  }
  const roughAtlasOut = path.join(OUT_PBR55, 'terrain_rough_rgba.webp');
  await sharp(rgba, { raw: { width: 512, height: 512, channels: 4 } })
    .webp({ lossless: true })
    .toFile(roughAtlasOut);

  outputs.terrain_rough_rgba = {
    path: 'pbr_55/terrain_rough_rgba.webp',
    colorSpace: 'linear',
    channels: { r: 'cobble', g: 'mud', b: 'grass', a: 'ash' },
    bytes: fs.statSync(roughAtlasOut).size,
  };
  return outputs;
}

function grimdarkQuaterniusMaterials(doc, roofBaseColor, plasterTint = [0.80, 0.76, 0.69, 1.0]) {
  for (const mat of doc.getRoot().listMaterials()) {
    const n = (mat.getName() || '').toLowerCase();
    mat.setDoubleSided(true);
    mat.setMetallicFactor(0.04);
    if (n.includes('roundtiles') || n.includes('roof') || n.includes('tile')) {
      mat.setBaseColorFactor(roofBaseColor);
      mat.setRoughnessFactor(0.92);
    } else if (n.includes('wood')) {
      mat.setBaseColorFactor([0.70, 0.64, 0.58, 1.0]);
      mat.setRoughnessFactor(0.92);
    } else if (n.includes('plaster')) {
      mat.setBaseColorFactor(plasterTint);
      mat.setRoughnessFactor(0.92);
    } else if (n.includes('brick') || n.includes('rock')) {
      mat.setBaseColorFactor([0.82, 0.80, 0.78, 1.0]);
      mat.setRoughnessFactor(0.93);
    } else if (n.includes('metal')) {
      mat.setMetallicFactor(0.65);
      mat.setRoughnessFactor(0.55);
    } else {
      mat.setRoughnessFactor(0.91);
    }
  }
}

async function optimizeAndWriteGlb(doc, outPath, { texSize = 512, targetRatio = null, quality = 78, error = 0.018 } = {}) {
  const bufs = doc.getRoot().listBuffers();
  if (bufs.length > 1) {
    await doc.transform(unpartition());
    const mainBuf = doc.getRoot().listBuffers()[0];
    for (const acc of doc.getRoot().listAccessors()) {
      acc.setBuffer(mainBuf);
    }
  }
  await doc.transform(metalRough(), dedup(), prune());
  const curTris = countDocTris(doc);
  if (targetRatio && curTris > 450 && targetRatio < 1) {
    await doc.transform(
      weld({ tolerance: 0.0005 }),
      simplify({ simplifier: MeshoptSimplifier, ratio: targetRatio, error })
    );
  }
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality })
  );
  // Guarantee single buffer for strict GLB spec compliance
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

async function buildQuaterniusHouses(io) {
  const pieceCache = new Map();
  const loadPiece = async (file) => {
    if (!pieceCache.has(file)) {
      const full = path.join(QUAT_GLTF_DIR, file);
      if (!fs.existsSync(full)) throw new Error(`Missing Quaternius piece: ${full}`);
      const d = await io.read(full);
      bakeNodeTransformsToRoot(d);
      if (file === 'Corner_Exterior_Brick.gltf') {
        await d.transform(
          weld({ tolerance: 0.0005 }),
          simplify({ simplifier: MeshoptSimplifier, ratio: 0.14, error: 0.08 })
        );
      }
      pieceCache.set(file, d);
    }
    return cloneDocument(pieceCache.get(file));
  };

  // Variants differ in slate-roof tint, upper-floor window/woodGrid arrangement, overhang & chimney placement
  const variants = [
    {
      name: 'house_var_1',
      roofTint: [0.24, 0.24, 0.26, 1.0], // weathered charcoal slate
      plasterTint: [0.80, 0.76, 0.69, 1.0],
      chimneyPos: [1.45, 5.15, -0.55],
      frontDoorLeft: false,
      dormerFront: true,
    },
    {
      name: 'house_var_2',
      roofTint: [0.22, 0.25, 0.28, 1.0], // cool frontier slate grey
      plasterTint: [0.76, 0.73, 0.68, 1.0],
      chimneyPos: [-1.45, 5.15, 0.45],
      frontDoorLeft: true,
      dormerFront: false,
    },
    {
      name: 'house_var_3',
      roofTint: [0.27, 0.24, 0.23, 1.0], // dark smoked timber shingle
      plasterTint: [0.82, 0.77, 0.69, 1.0],
      chimneyPos: [1.35, 5.15, 0.75],
      frontDoorLeft: false,
      dormerFront: true,
    },
    {
      name: 'house_var_4',
      roofTint: [0.23, 0.26, 0.24, 1.0], // moss-darkened slate
      plasterTint: [0.78, 0.74, 0.67, 1.0],
      chimneyPos: [-1.35, 5.15, -0.65],
      frontDoorLeft: true,
      dormerFront: false,
    },
  ];

  const results = {};
  for (const v of variants) {
    const parts = [];
    const addPart = async (file, xf) => {
      const p = await loadPiece(file);
      transformDocVertices(p, xf);
      parts.push(p);
    };

    // Footprint: 4m wide (x in -2..2) x 4m deep (z in -2..2), exterior faces point outward
    // Ground Story (y = 0..3.05m): Stone brick walls + door + windows + 4 corner brick piers + front steps
    await addPart(v.frontDoorLeft ? 'Wall_UnevenBrick_Door_Round.gltf' : 'Wall_UnevenBrick_Window_Wide_Flat.gltf', {
      tx: -1.0, ty: 0, tz: 2.0, rotY: 0,
    });
    await addPart(v.frontDoorLeft ? 'Wall_UnevenBrick_Window_Wide_Flat.gltf' : 'Wall_UnevenBrick_Door_Round.gltf', {
      tx: 1.0, ty: 0, tz: 2.0, rotY: 0,
    });
    // Back (-Z) brick walls
    await addPart('Wall_UnevenBrick_Straight.gltf', { tx: -1.0, ty: 0, tz: -2.0, rotY: Math.PI });
    await addPart('Wall_UnevenBrick_Window_Wide_Flat.gltf', { tx: 1.0, ty: 0, tz: -2.0, rotY: Math.PI });
    // Left (-X) & Right (+X) brick walls
    await addPart('Wall_UnevenBrick_Window_Wide_Flat.gltf', { tx: -2.0, ty: 0, tz: -1.0, rotY: -Math.PI / 2 });
    await addPart('Wall_UnevenBrick_Straight.gltf', { tx: -2.0, ty: 0, tz: 1.0, rotY: -Math.PI / 2 });
    await addPart('Wall_UnevenBrick_Straight.gltf', { tx: 2.0, ty: 0, tz: -1.0, rotY: Math.PI / 2 });
    await addPart('Wall_UnevenBrick_Window_Wide_Flat.gltf', { tx: 2.0, ty: 0, tz: 1.0, rotY: Math.PI / 2 });

    // Corner piers & front entrance stone step
    for (const [cx, cz, ry] of [[-2.0, 2.0, 0], [2.0, 2.0, Math.PI / 2], [2.0, -2.0, Math.PI], [-2.0, -2.0, -Math.PI / 2]]) {
      await addPart('Corner_Exterior_Brick.gltf', { tx: cx, ty: 0, tz: cz, rotY: ry });
    }
    await addPart('Stairs_Exterior_Straight.gltf', {
      tx: v.frontDoorLeft ? -1.0 : 1.0,
      ty: 0,
      tz: 2.35,
      rotY: Math.PI,
      sx: 0.72,
      sy: 0.42,
      sz: 0.52,
    });

    // Upper Half-Timbered Story (y = 2.95..5.85m, slight Tudor overhang feel)
    await addPart('Wall_Plaster_Window_Wide_Flat.gltf', { tx: -1.0, ty: 2.95, tz: 2.04, rotY: 0, sy: 0.94 });
    await addPart('Wall_Plaster_WoodGrid.gltf', { tx: 1.0, ty: 2.95, tz: 2.04, rotY: 0, sy: 0.94 });
    await addPart('Wall_Plaster_WoodGrid.gltf', { tx: -1.0, ty: 2.95, tz: -2.04, rotY: Math.PI, sy: 0.94 });
    await addPart('Wall_Plaster_Window_Wide_Flat.gltf', { tx: 1.0, ty: 2.95, tz: -2.04, rotY: Math.PI, sy: 0.94 });

    await addPart('Wall_Plaster_WoodGrid.gltf', { tx: -2.04, ty: 2.95, tz: -1.0, rotY: -Math.PI / 2, sy: 0.94 });
    await addPart('Wall_Plaster_Window_Wide_Flat.gltf', { tx: -2.04, ty: 2.95, tz: 1.0, rotY: -Math.PI / 2, sy: 0.94 });
    await addPart('Wall_Plaster_Window_Wide_Flat.gltf', { tx: 2.04, ty: 2.95, tz: -1.0, rotY: Math.PI / 2, sy: 0.94 });
    await addPart('Wall_Plaster_WoodGrid.gltf', { tx: 2.04, ty: 2.95, tz: 1.0, rotY: Math.PI / 2, sy: 0.94 });

    // Pitched Roof + Front/Back Gable Inserts + Chimney + Optional Dormer
    await addPart('Roof_RoundTiles_4x4.gltf', { tx: 0, ty: 5.85, tz: 0, rotY: 0, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addPart('Roof_Front_Brick4.gltf', { tx: 0, ty: 5.85, tz: 2.0, rotY: 0, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addPart('Roof_Front_Brick4.gltf', { tx: 0, ty: 5.85, tz: -2.0, rotY: Math.PI, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addPart('Prop_Chimney.gltf', {
      tx: v.chimneyPos[0],
      ty: v.chimneyPos[1],
      tz: v.chimneyPos[2],
      rotY: 0,
      sx: 0.85,
      sy: 1.05,
      sz: 0.85,
    });
    if (v.dormerFront) {
      await addPart('Roof_Dormer_RoundTile.gltf', { tx: 0.25, ty: 6.4, tz: 1.15, rotY: 0, sx: 0.78, sy: 0.78, sz: 0.78 });
    }

    const combined = new Document();
    for (const p of parts) {
      mergeDocuments(combined, p);
    }
    // Collapse all merged scenes into scenes[0] so GLTFLoader receives all 26 house parts
    const scenes = combined.getRoot().listScenes();
    const mainScene = scenes[0];
    for (let sIdx = 1; sIdx < scenes.length; sIdx++) {
      const sc = scenes[sIdx];
      for (const ch of sc.listChildren()) {
        mainScene.addChild(ch);
      }
      sc.dispose();
    }
    // Collapse MI_Brick & MI_RockTrim -> MI_UnevenBrick, and MI_WindowGlass -> MI_WoodTrim so join() merges houses into 4 materials
    const allHouseMats = combined.getRoot().listMaterials();
    const unevenBrickMat = allHouseMats.find((m) => /unevenbrick/i.test(m.getName()));
    const woodTrimMat = allHouseMats.find((m) => /woodtrim/i.test(m.getName()));
    for (const mesh of combined.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const m = prim.getMaterial();
        if (!m) continue;
        const mName = m.getName().trim();
        if (unevenBrickMat && (/^mi_brick$/i.test(mName) || /^mi_rocktrim$/i.test(mName))) {
          prim.setMaterial(unevenBrickMat);
        } else if (woodTrimMat && /^mi_windowglass$/i.test(mName)) {
          prim.setMaterial(woodTrimMat);
        }
      }
    }
    // Flatten scene hierarchy & join primitives by shared material into one lean multi-primitive house mesh
    await combined.transform(flatten(), dedup(), prune(), join({ keepNamed: false }));
    grimdarkQuaterniusMaterials(combined, v.roofTint, v.plasterTint);
    centerAndGroundDoc(combined, 0);

    const outPath = path.join(OUT_GATE55, `${v.name}.glb`);
    const meta = await optimizeAndWriteGlb(combined, outPath, { texSize: 512, quality: 78, targetRatio: 0.26, error: 0.055 });
    results[v.name] = { file: `gate55/${v.name}.glb`, ...meta };
  }
  return results;
}

function buildProceduralSiegeTentGlb() {
  // Clean weathered canvas A-frame pavilion tent (~180 tris) fallback when MurkyDev_SiegeCamp is FBX-only
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('SiegeTent');

  const mkMat = (name, rgba, rough = 0.94) =>
    doc.createMaterial(name).setBaseColorFactor(rgba).setRoughnessFactor(rough).setMetallicFactor(0.04).setDoubleSided(true);
  const canvasMat = mkMat('TentCanvas', [0.52, 0.45, 0.36, 1.0], 0.95);
  const woodMat = mkMat('TentTimber', [0.30, 0.22, 0.16, 1.0], 0.92);

  const mkMeshFromBox = (name, sx, sy, sz, px, py, pz, rz = 0, ry = 0, mat = woodMat) => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const m4 = new THREE.Matrix4().compose(
      new THREE.Vector3(px, py, pz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz)),
      new THREE.Vector3(1, 1, 1)
    );
    nonIdx.applyMatrix4(m4);
    const pos = nonIdx.getAttribute('position').array;
    const norm = nonIdx.getAttribute('normal').array;
    const uv = nonIdx.getAttribute('uv').array;
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(norm)).setBuffer(buf))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf))
      .setMaterial(mat);
    return doc.createMesh(name).addPrimitive(prim);
  };

  // A-frame slopes + ridge pole + corner stakes
  const root = doc.createNode('SiegeTentRoot');
  scene.addChild(root);
  const meshes = [
    mkMeshFromBox('LeftSlope', 0.08, 2.35, 3.6, -0.78, 0.92, 0, -0.62, 0, canvasMat),
    mkMeshFromBox('RightSlope', 0.08, 2.35, 3.6, 0.78, 0.92, 0, 0.62, 0, canvasMat),
    mkMeshFromBox('BackCurtain', 2.4, 1.75, 0.08, 0, 0.88, -1.72, 0, 0, canvasMat),
    mkMeshFromBox('RidgePole', 0.12, 0.12, 3.9, 0, 1.88, 0, 0, 0, woodMat),
    mkMeshFromBox('FrontPost', 0.12, 1.95, 0.12, 0, 0.97, 1.78, 0, 0, woodMat),
    mkMeshFromBox('RearPost', 0.12, 1.95, 0.12, 0, 0.97, -1.78, 0, 0, woodMat),
  ];
  for (const m of meshes) {
    root.addChild(doc.createNode().setMesh(m));
  }
  return doc;
}

async function run() {
  ensureDir(OUT_PBR55);
  ensureDir(OUT_GATE55);

  console.log('1. Scanning raw_assets/3D formats...');
  const formatReport = scanPackFormats();
  for (const [pack, exts] of Object.entries(formatReport)) {
    console.log(`   - ${pack}:`, JSON.stringify(exts));
  }

  console.log('2. Converting 15 CC0 Poly Haven PBR maps -> public/assets/world/pbr_55/...');
  const pbrOutputs = await exportPbr55Textures();

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  console.log('3. Building 4 Quaternius Stone-and-Timber Medieval House variants...');
  const houseResults = await buildQuaterniusHouses(io);

  const propResults = {};

  // Split-rail timber fence (~2.0m wide x 0.85m high)
  {
    const doc = await io.read(path.join(QUAT_GLTF_DIR, 'Prop_WoodenFence_Extension1.gltf'));
    bakeNodeTransformsToRoot(doc);
    grimdarkQuaterniusMaterials(doc, [0.34, 0.31, 0.29, 1.0]);
    centerAndGroundDoc(doc, 0, 0.95);
    propResults.fence_split_rail = {
      file: 'gate55/fence_split_rail.glb',
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, 'fence_split_rail.glb'), { texSize: 512 })),
    };
  }

  // Decimated Poly Haven Wooden Barrels Cluster (33k -> ~650 tris)
  {
    const doc = await io.read(path.join(RAW_GATE55, 'models', 'wooden_barrels_01.gltf', 'wooden_barrels_01_1k.gltf'));
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, 0, 0.95);
    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.78, 0.75, 0.72, 1.0]);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.9, 0.88));
    }
    propResults.barrel_cluster = {
      file: 'gate55/barrel_cluster.glb',
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, 'barrel_cluster.glb'), { texSize: 512, targetRatio: 0.015, error: 0.14 })),
    };
  }

  // Decimated Poly Haven Wooden Crate Cluster (6.5k -> ~480 tris)
  {
    const doc = await io.read(path.join(RAW_GATE55, 'models', 'wooden_crate_01.gltf', 'wooden_crate_01_1k.gltf'));
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, 0, 0.65);
    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.78, 0.75, 0.70, 1.0]);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.9, 0.88));
    }
    propResults.crate_cluster = {
      file: 'gate55/crate_cluster.glb',
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, 'crate_cluster.glb'), { texSize: 512, targetRatio: 0.08 })),
    };
  }

  // Cart from AgentOnAir_Props + Crimson Banner, Weapon Rack, Sack, Tent from MurkyDev_SiegeCamp GLB_Lite (with safe fallback)
  {
    const doc = await io.read(path.join(AOA_GLB_DIR, 'Medieval_23_Cart.glb'));
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, 0, 1.25);
    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.76, 0.72, 0.68, 1.0]);
      m.setRoughnessFactor(0.90);
      m.setMetallicFactor(0.08);
    }
    propResults.cart_wood = {
      file: 'gate55/cart_wood.glb',
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, 'cart_wood.glb'), { texSize: 512, targetRatio: 0.25 })),
    };
  }

  const murkyOrFallback = [
    {
      key: 'banner_gate',
      murkyRel: 'Camp/SM_Banner_Pole_Red_Lite.glb',
      aoaRel: 'Medieval_12_Banner.glb',
      height: 3.2,
      tint: [0.88, 0.72, 0.68, 1.0],
    },
    {
      key: 'weapon_rack',
      murkyRel: 'Weapons/SM_WeaponRack_01_Lite.glb',
      aoaRel: 'Medieval_11_WeaponRack.glb',
      height: 1.55,
      tint: [0.84, 0.80, 0.76, 1.0],
    },
    {
      key: 'sack_prop',
      murkyRel: 'Props/SM_Sack_01_Lite.glb',
      aoaRel: 'Medieval_34_Sack.glb',
      height: 0.62,
      tint: [0.80, 0.76, 0.70, 1.0],
    },
    {
      key: 'siege_tent',
      murkyRel: 'Tents/SM_Tent_A_Red_Lite.glb',
      aoaRel: null,
      height: 2.1,
      tint: [0.76, 0.72, 0.66, 1.0],
    },
  ];
  for (const s of murkyOrFallback) {
    const murkyPath = path.join(MURKY_GLB_DIR, s.murkyRel);
    let doc;
    let sourceTag = 'murkydev_glb_lite';
    if (fs.existsSync(murkyPath)) {
      doc = await io.read(murkyPath);
      bakeNodeTransformsToRoot(doc);
    } else if (s.aoaRel && fs.existsSync(path.join(AOA_GLB_DIR, s.aoaRel))) {
      sourceTag = 'agentonair_fallback';
      doc = await io.read(path.join(AOA_GLB_DIR, s.aoaRel));
      bakeNodeTransformsToRoot(doc);
    } else {
      sourceTag = 'procedural_fallback';
      doc = buildProceduralSiegeTentGlb();
    }
    centerAndGroundDoc(doc, 0, s.height);
    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor(s.tint);
      m.setRoughnessFactor(0.90);
      m.setMetallicFactor(0.08);
      m.setDoubleSided(true);
    }
    propResults[s.key] = {
      file: `gate55/${s.key}.glb`,
      source: sourceTag,
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, `${s.key}.glb`), { texSize: 512, targetRatio: 0.75 })),
    };
  }

  // Thick Log Palisade (Vking_Palisades GLB verified)
  {
    const doc = await io.read(path.join(VKING_GLB_DIR, 'SM_palisade_logs.glb'));
    bakeNodeTransformsToRoot(doc);
    centerAndGroundDoc(doc, 0, 2.5);
    for (const m of doc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.74, 0.70, 0.64, 1.0]);
      m.setRoughnessFactor(0.92);
      m.setDoubleSided(true);
    }
    propResults.palisade_log = {
      file: 'gate55/palisade_log.glb',
      ...(await optimizeAndWriteGlb(doc, path.join(OUT_GATE55, 'palisade_log.glb'), { texSize: 512, targetRatio: 0.20 })),
    };
  }

  const manifest = {
    version: '5.5A',
    generatedAt: new Date().toISOString(),
    formatScan: formatReport,
    pbr55: pbrOutputs,
    houses: houseResults,
    props: propResults,
  };
  fs.writeFileSync(path.join(OUT_GATE55, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('Done! Gate 5.5A manifest written -> public/assets/world/gate55/manifest.json');
  console.log('House variants:', Object.fromEntries(Object.entries(houseResults).map(([k, v]) => [k, `${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`])));
  console.log('Props:', Object.fromEntries(Object.entries(propResults).map(([k, v]) => [k, `${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`])));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
