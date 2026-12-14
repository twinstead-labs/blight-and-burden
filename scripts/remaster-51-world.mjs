import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cloneDocument, dedup, metalRough, normals, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';

const ROOT = process.cwd();
const RAW_51 = path.join(ROOT, 'raw_assets', 'remaster_51');
const OUT_WORLD = path.join(ROOT, 'public', 'assets', 'world');
const OUT_TEXTURES = path.join(OUT_WORLD, 'textures');
const OUT_SPRITES = path.join(OUT_WORLD, 'sprites');
const OUT_REMASTER = path.join(OUT_WORLD, 'remaster');
const OUT_BIOME = path.join(OUT_WORLD, 'biome');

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
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
  };
}

function computeNodeWorldMatrix(node, cache = new Map()) {
  if (cache.has(node)) return cache.get(node);
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(...node.getTranslation()),
    new THREE.Quaternion(...node.getRotation()),
    new THREE.Vector3(...node.getScale())
  );
  const parent = node.getParentNode();
  const world = parent ? new THREE.Matrix4().multiplyMatrices(computeNodeWorldMatrix(parent, cache), local) : local;
  cache.set(node, world);
  return world;
}

function collectSubtreeNodes(rootNode) {
  const out = new Set();
  const visit = (n) => {
    out.add(n);
    for (const c of n.listChildren()) visit(c);
  };
  visit(rootNode);
  return out;
}

function cloneExtractedSubtree(srcDoc, groupNodeName) {
  const cloned = cloneDocument(srcDoc);
  const target = cloned.getRoot().listNodes().find((n) => n.getName() === groupNodeName);
  if (!target) {
    throw new Error(`Node "${groupNodeName}" not found in source GLB`);
  }
  const keepNodes = collectSubtreeNodes(target);
  const matrixCache = new Map();
  const scenes = cloned.getRoot().listScenes();
  const mainScene = scenes[0] || cloned.createScene('Scene');
  for (const s of scenes.slice(1)) s.dispose();

  const keptMeshNodes = [];
  for (const n of cloned.getRoot().listNodes()) {
    if (keepNodes.has(n) && n.getMesh()) {
      keptMeshNodes.push({ node: n, worldMat: computeNodeWorldMatrix(n, matrixCache).clone() });
    }
  }
  for (const n of [...cloned.getRoot().listNodes()]) {
    if (!keepNodes.has(n)) {
      n.dispose();
    }
  }

  for (const { node, worldMat } of keptMeshNodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const normMat = new THREE.Matrix3().getNormalMatrix(worldMat);
    const v = new THREE.Vector3();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (pos) {
        const tmp = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, tmp);
          v.set(tmp[0], tmp[1], tmp[2]).applyMatrix4(worldMat);
          pos.setElement(i, [v.x, v.y, v.z]);
        }
      }
      const norm = prim.getAttribute('NORMAL');
      if (norm) {
        const tmp = [0, 0, 0];
        for (let i = 0; i < norm.getCount(); i++) {
          norm.getElement(i, tmp);
          v.set(tmp[0], tmp[1], tmp[2]).applyMatrix3(normMat).normalize();
          norm.setElement(i, [v.x, v.y, v.z]);
        }
      }
    }
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
    mainScene.addChild(node);
  }

  // Dispose empty wrapper nodes in subtree
  for (const n of [...cloned.getRoot().listNodes()]) {
    if (!n.getMesh() && n.listChildren().length === 0) {
      n.dispose();
    }
  }
  return cloned;
}

function bakeAndNormalizeDoc(doc, { targetHeight = null, targetMaxHoriz = null, targetLengthZ = null, rotateYRad = 0 }) {
  const matCache = new Map();
  const rootNodes = doc.getRoot().listNodes();
  const bakedMeshes = new Set();

  // Bake any residual node transforms into vertices
  for (const node of rootNodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = computeNodeWorldMatrix(node, matCache);
    if (!wm.equals(new THREE.Matrix4())) {
      const nm = new THREE.Matrix3().getNormalMatrix(wm);
      const v = new THREE.Vector3();
      for (const prim of mesh.listPrimitives()) {
        if (bakedMeshes.has(prim)) continue;
        bakedMeshes.add(prim);
        const pos = prim.getAttribute('POSITION');
        if (pos) {
          const tmp = [0, 0, 0];
          for (let i = 0; i < pos.getCount(); i++) {
            pos.getElement(i, tmp);
            v.set(tmp[0], tmp[1], tmp[2]).applyMatrix4(wm);
            pos.setElement(i, [v.x, v.y, v.z]);
          }
        }
        const norm = prim.getAttribute('NORMAL');
        if (norm) {
          const tmp = [0, 0, 0];
          for (let i = 0; i < norm.getCount(); i++) {
            norm.getElement(i, tmp);
            v.set(tmp[0], tmp[1], tmp[2]).applyMatrix3(nm).normalize();
            norm.setElement(i, [v.x, v.y, v.z]);
          }
        }
      }
    }
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }

  if (Math.abs(rotateYRad) > 1e-5) {
    const rotMat = new THREE.Matrix4().makeRotationY(rotateYRad);
    const normRot = new THREE.Matrix3().getNormalMatrix(rotMat);
    const v = new THREE.Vector3();
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (pos) {
          const tmp = [0, 0, 0];
          for (let i = 0; i < pos.getCount(); i++) {
            pos.getElement(i, tmp);
            v.set(tmp[0], tmp[1], tmp[2]).applyMatrix4(rotMat);
            pos.setElement(i, [v.x, v.y, v.z]);
          }
        }
        const norm = prim.getAttribute('NORMAL');
        if (norm) {
          const tmp = [0, 0, 0];
          for (let i = 0; i < norm.getCount(); i++) {
            norm.getElement(i, tmp);
            v.set(tmp[0], tmp[1], tmp[2]).applyMatrix3(normRot).normalize();
            norm.setElement(i, [v.x, v.y, v.z]);
          }
        }
      }
    }
  }

  const bbox = measureDocBBox(doc);
  const cx = (bbox.min[0] + bbox.max[0]) * 0.5;
  const minY = bbox.min[1];
  const cz = (bbox.min[2] + bbox.max[2]) * 0.5;
  let scale = 1.0;
  if (targetHeight !== null && bbox.size[1] > 1e-5) {
    scale = targetHeight / bbox.size[1];
  } else if (targetMaxHoriz !== null) {
    const maxH = Math.max(bbox.size[0], bbox.size[2]);
    if (maxH > 1e-5) scale = targetMaxHoriz / maxH;
  } else if (targetLengthZ !== null && bbox.size[2] > 1e-5) {
    scale = targetLengthZ / bbox.size[2];
  }

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const tmp = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, tmp);
        pos.setElement(i, [
          (tmp[0] - cx) * scale,
          (tmp[1] - minY) * scale,
          (tmp[2] - cz) * scale,
        ]);
      }
    }
  }
}

function stripSpecGlossAndFixAlpha(doc, { forceMaskLeaves = false, opaqueMatte = false } = {}) {
  for (const mat of doc.getRoot().listMaterials()) {
    const ext = mat.getExtension('KHR_materials_pbrSpecularGlossiness');
    if (ext) ext.dispose();

    const name = (mat.getName() || '').toLowerCase();
    const isFoliageMat =
      name.includes('leaf') ||
      name.includes('leaves') ||
      name.startsWith('branchmat') ||
      mat.getAlphaMode() === 'BLEND';
    if (forceMaskLeaves && isFoliageMat) {
      mat.setAlphaMode('MASK');
      mat.setAlphaCutoff(0.42);
      mat.setDoubleSided(true);
      mat.setRoughnessFactor(Math.max(mat.getRoughnessFactor(), 0.85));
      mat.setMetallicFactor(0.0);
    } else if (opaqueMatte) {
      mat.setAlphaMode('OPAQUE');
      mat.setDoubleSided(false);
      mat.setRoughnessFactor(Math.max(mat.getRoughnessFactor(), 0.86));
      mat.setMetallicFactor(Math.min(mat.getMetallicFactor(), 0.14));
    } else {
      mat.setRoughnessFactor(Math.max(mat.getRoughnessFactor(), 0.82));
      mat.setMetallicFactor(Math.min(mat.getMetallicFactor(), 0.16));
    }
  }
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'KHR_materials_pbrSpecularGlossiness') {
      ext.dispose();
    }
  }
}

async function processTextures() {
  ensureDir(OUT_TEXTURES);
  const srcDir = path.join(RAW_51, 'textures');
  const pairs = [
    'mossy_ground_albedo',
    'mossy_ground_nor',
    'dusty_road_albedo',
    'dusty_road_nor',
    'craggy_cliff_albedo',
    'craggy_cliff_nor',
    'mire_mud_albedo',
    'mire_mud_nor',
    'ashenford_plaster_albedo',
    'ashenford_plaster_nor',
    'ashenford_roof_albedo',
    'ashenford_roof_nor',
  ];
  const outputs = [];
  for (const stem of pairs) {
    const src = path.join(srcDir, `${stem}.png`);
    const dst = path.join(OUT_TEXTURES, `${stem}.webp`);
    await sharp(src).resize(1024, 1024, { fit: 'fill' }).webp({ quality: 82 }).toFile(dst);
    const bytes = fs.statSync(dst).size;
    outputs.push({ id: stem, path: `textures/${stem}.webp`, width: 1024, height: 1024, bytes });
    console.log(`  [tex] ${stem.padEnd(26)} | 1024x1024 | ${(bytes / 1024).toFixed(1).padStart(6)} KB`);
  }

  // Weathered neutral grey stone for Ashenford fortress & 2-arch Broken Stone Bridge (zero brown mud cast)
  const stoneAlbDst = path.join(OUT_TEXTURES, 'ashenford_stone_albedo.webp');
  await sharp(path.join(srcDir, 'craggy_cliff_albedo.png'))
    .resize(1024, 1024, { fit: 'fill' })
    .modulate({ saturation: 0.16, brightness: 1.16 })
    .tint({ r: 214, g: 219, b: 226 })
    .webp({ quality: 82 })
    .toFile(stoneAlbDst);
  const stoneNorDst = path.join(OUT_TEXTURES, 'ashenford_stone_nor.webp');
  await sharp(path.join(srcDir, 'craggy_cliff_nor.png'))
    .resize(1024, 1024, { fit: 'fill' })
    .webp({ quality: 82 })
    .toFile(stoneNorDst);
  outputs.push({
    id: 'ashenford_stone_albedo',
    path: 'textures/ashenford_stone_albedo.webp',
    width: 1024,
    height: 1024,
    bytes: fs.statSync(stoneAlbDst).size,
  });
  outputs.push({
    id: 'ashenford_stone_nor',
    path: 'textures/ashenford_stone_nor.webp',
    width: 1024,
    height: 1024,
    bytes: fs.statSync(stoneNorDst).size,
  });
  console.log(`  [tex] ashenford_stone_albedo     | 1024x1024 | ${(fs.statSync(stoneAlbDst).size / 1024).toFixed(1).padStart(6)} KB`);
  console.log(`  [tex] ashenford_stone_nor        | 1024x1024 | ${(fs.statSync(stoneNorDst).size / 1024).toFixed(1).padStart(6)} KB`);
  return outputs;
}

function despillMagentaRgba(data, width, height) {
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    let r = data[o];
    let g = data[o + 1];
    let b = data[o + 2];
    const maxRB = Math.max(r, b);
    const minRB = Math.min(r, b);
    const magentaExcess = minRB - g;
    if (r > 135 && b > 135 && magentaExcess > 26) {
      data[o + 3] = 0;
    } else if (magentaExcess > 4) {
      const alpha = Math.max(0, Math.min(255, Math.round(255 * (1 - (magentaExcess - 4) / 24))));
      data[o + 3] = Math.min(data[o + 3], alpha);
      // Despill green-leaf silhouette edges cleanly
      r = Math.min(r, g + 14);
      b = Math.min(b, g + 10);
      data[o] = r;
      data[o + 2] = b;
    } else if (maxRB - g > 12 && r > 90 && b > 90) {
      data[o] = Math.min(r, g + 12);
      data[o + 2] = Math.min(b, g + 8);
    }
  }
}

function findOpaqueBounds(data, width, height, alphaMin = 24) {
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= alphaMin) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX >= minX ? { minX, minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null;
}

async function processSprites() {
  ensureDir(OUT_SPRITES);
  const srcDir = path.join(RAW_51, 'sprites_2d');
  const results = [];

  // 1. grass_tuft_sheet.jpg -> chroma-key 3 tufts -> grass_tuft_{0,1,2}.webp (256x256) & grass_tuft_atlas.webp (768x256)
  const grassRaw = await sharp(path.join(srcDir, 'grass_tuft_sheet.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  despillMagentaRgba(grassRaw.data, grassRaw.info.width, grassRaw.info.height);
  const gw = grassRaw.info.width;
  const gh = grassRaw.info.height;
  const cellW = Math.floor(gw / 3);

  const cellBuffers = [];
  for (let k = 0; k < 3; k++) {
    const left = k * cellW;
    const extractW = k === 2 ? gw - left : cellW;
    const cellImg = sharp(grassRaw.data, { raw: { width: gw, height: gh, channels: 4 } }).extract({
      left,
      top: 0,
      width: extractW,
      height: gh,
    });
    const cellRaw = await cellImg.raw().toBuffer({ resolveWithObject: true });
    const bounds = findOpaqueBounds(cellRaw.data, cellRaw.info.width, cellRaw.info.height, 24);
    if (!bounds) throw new Error(`Empty grass tuft column ${k}`);

    const croppedBuf = await sharp(cellRaw.data, { raw: { width: cellRaw.info.width, height: cellRaw.info.height, channels: 4 } })
      .extract({ left: bounds.minX, top: bounds.minY, width: bounds.w, height: bounds.h })
      .resize(242, 238, { fit: 'inside' })
      .png()
      .toBuffer({ resolveWithObject: true });

    const padLeft = Math.floor((256 - croppedBuf.info.width) / 2);
    const padTop = 256 - croppedBuf.info.height; // flush at bottom edge!
    const tilePng = await sharp({
      create: { width: 256, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([{ input: croppedBuf.data, left: padLeft, top: padTop }])
      .png()
      .toBuffer();

    const singleDst = path.join(OUT_SPRITES, `grass_tuft_${k}.webp`);
    await sharp(tilePng).webp({ quality: 86, alphaQuality: 90 }).toFile(singleDst);
    cellBuffers.push({ input: tilePng, left: k * 256, top: 0 });
    results.push({ id: `grass_tuft_${k}`, path: `sprites/grass_tuft_${k}.webp`, bytes: fs.statSync(singleDst).size });
  }

  const atlasDst = path.join(OUT_SPRITES, 'grass_tuft_atlas.webp');
  await sharp({
    create: { width: 768, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(cellBuffers)
    .webp({ quality: 86, alphaQuality: 92 })
    .toFile(atlasDst);
  results.push({ id: 'grass_tuft_atlas', path: 'sprites/grass_tuft_atlas.webp', bytes: fs.statSync(atlasDst).size });

  // 2. village_door_window_atlas.jpg -> chroma-key 2x2 slice -> door_1, door_2, window_night_glow, window_day (256x256 WebP)
  const doorRaw = await sharp(path.join(srcDir, 'village_door_window_atlas.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  despillMagentaRgba(doorRaw.data, doorRaw.info.width, doorRaw.info.height);
  const dw = doorRaw.info.width;
  const dh = doorRaw.info.height;
  const halfW = Math.floor(dw / 2);
  const halfH = Math.floor(dh / 2);

  const sliceAtlasQuad = async (col, row, outId, makeDayWindow = false) => {
    const left = col * halfW;
    const top = row * halfH;
    const width = col === 1 ? dw - left : halfW;
    const height = row === 1 ? dh - top : halfH;
    const qRaw = await sharp(doorRaw.data, { raw: { width: dw, height: dh, channels: 4 } })
      .extract({ left, top, width, height })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const bounds = findOpaqueBounds(qRaw.data, qRaw.info.width, qRaw.info.height, 24);
    if (!bounds) throw new Error(`Empty village_door_window_atlas quadrant ${outId}`);

    if (makeDayWindow) {
      const px = qRaw.data;
      const qw = qRaw.info.width;
      const qh = qRaw.info.height;
      const gx0 = bounds.minX + bounds.w * 0.275;
      const gx1 = bounds.minX + bounds.w * 0.725;
      const gy0 = bounds.minY + bounds.h * 0.115;
      const gy1 = bounds.minY + bounds.h * 0.885;
      for (let py = 0; py < qh; py++) {
        for (let pxIdx = 0; pxIdx < qw; pxIdx++) {
          const i = (py * qw + pxIdx) * 4;
          const a = px[i + 3];
          if (a < 32) continue;
          if (pxIdx < gx0 || pxIdx > gx1 || py < gy0 || py > gy1) continue;
          const r = px[i];
          const g = px[i + 1];
          const b = px[i + 2];
          // Inside window pane area: convert both warm candlelit glass AND upper-corner glare to cool dark slate glass,
          // preserving dark timber diamond mullions (which have low brightness or balanced wood tones below ~90)
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const isGlass =
            (r > 105 && r - b > 20) ||
            (lum > 118 && Math.abs(r - g) < 40);
          if (isGlass) {
            px[i] = Math.round(r * 0.16 + 10);
            px[i + 1] = Math.round(g * 0.20 + 15);
            px[i + 2] = Math.round(Math.min(255, b * 0.30 + 25));
          }
        }
      }
    }

    const dst = path.join(OUT_SPRITES, `${outId}.webp`);
    await sharp(qRaw.data, { raw: { width: qRaw.info.width, height: qRaw.info.height, channels: 4 } })
      .extract({ left: bounds.minX, top: bounds.minY, width: bounds.w, height: bounds.h })
      .resize(256, 256, { fit: 'fill' })
      .webp({ quality: 86, alphaQuality: 92 })
      .toFile(dst);
    results.push({ id: outId, path: `sprites/${outId}.webp`, bytes: fs.statSync(dst).size });
  };

  await sliceAtlasQuad(0, 0, 'door_1', false);
  await sliceAtlasQuad(1, 0, 'door_2', false);
  await sliceAtlasQuad(1, 1, 'window_night_glow', false);
  await sliceAtlasQuad(1, 1, 'window_day', true);

  // Also keep 512x512 atlas clean if needed, and strictly purge excluded blight_fissure_glow.webp
  const doorDst = path.join(OUT_SPRITES, 'village_door_window_atlas.webp');
  await sharp(doorRaw.data, { raw: { width: dw, height: dh, channels: 4 } })
    .resize(512, 512, { fit: 'fill' })
    .webp({ quality: 85, alphaQuality: 90 })
    .toFile(doorDst);
  results.push({ id: 'village_door_window_atlas', path: 'sprites/village_door_window_atlas.webp', bytes: fs.statSync(doorDst).size });

  const oldFissureDst = path.join(OUT_SPRITES, 'blight_fissure_glow.webp');
  if (fs.existsSync(oldFissureDst)) fs.unlinkSync(oldFissureDst);

  // 3. mist_wisp_soft.jpg -> luminance alpha -> 256x256 WebP
  const mistRaw = await sharp(path.join(srcDir, 'mist_wisp_soft.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mw = mistRaw.info.width, mh = mistRaw.info.height;
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const o = (y * mw + x) * 4;
      const lum = Math.max(mistRaw.data[o], mistRaw.data[o + 1], mistRaw.data[o + 2]);
      const nx = (x / (mw - 1)) * 2 - 1;
      const ny = (y / (mh - 1)) * 2 - 1;
      const radial = Math.max(0, 1 - Math.hypot(nx, ny));
      const a = Math.max(0, Math.min(255, Math.round(lum * Math.pow(radial, 0.55) * 1.15)));
      mistRaw.data[o] = 240;
      mistRaw.data[o + 1] = 244;
      mistRaw.data[o + 2] = 248;
      mistRaw.data[o + 3] = a;
    }
  }
  const mistDst = path.join(OUT_SPRITES, 'mist_wisp_soft.webp');
  await sharp(mistRaw.data, { raw: { width: mw, height: mh, channels: 4 } })
    .resize(256, 256, { fit: 'fill' })
    .webp({ quality: 84, alphaQuality: 90 })
    .toFile(mistDst);
  results.push({ id: 'mist_wisp_soft', path: 'sprites/mist_wisp_soft.webp', bytes: fs.statSync(mistDst).size });

  // 5. cart_rut_decal.jpg -> white inverted to alpha + vertical feather -> 256x512 WebP
  const rutRaw = await sharp(path.join(srcDir, 'cart_rut_decal.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rw = rutRaw.info.width, rh = rutRaw.info.height;
  for (let y = 0; y < rh; y++) {
    const vNorm = y / (rh - 1);
    const vFade = Math.min(1, Math.min(vNorm / 0.08, (1 - vNorm) / 0.08));
    for (let x = 0; x < rw; x++) {
      const o = (y * rw + x) * 4;
      const lum = 0.299 * rutRaw.data[o] + 0.587 * rutRaw.data[o + 1] + 0.114 * rutRaw.data[o + 2];
      const darkness = Math.max(0, 245 - lum);
      const t = Math.max(0, Math.min(1, (darkness - 14) / 145));
      rutRaw.data[o] = 74;
      rutRaw.data[o + 1] = 56;
      rutRaw.data[o + 2] = 40;
      rutRaw.data[o + 3] = Math.round(t * vFade * 230);
    }
  }
  const rutDst = path.join(OUT_SPRITES, 'cart_rut_decal.webp');
  await sharp(rutRaw.data, { raw: { width: rw, height: rh, channels: 4 } })
    .resize(256, 512, { fit: 'fill' })
    .webp({ quality: 84, alphaQuality: 90 })
    .toFile(rutDst);
  results.push({ id: 'cart_rut_decal', path: 'sprites/cart_rut_decal.webp', bytes: fs.statSync(rutDst).size });

  for (const r of results) {
    console.log(`  [spr] ${r.id.padEnd(26)} | ${(r.bytes / 1024).toFixed(1).padStart(6)} KB`);
  }
  return results;
}

function measureBridgeDeckRatio(doc) {
  const bbox = measureDocBBox(doc);
  const lenZ = bbox.size[2];
  const widX = bbox.size[0];
  const hY = bbox.size[1] || 1;
  const deckYs = [];
  const tmp = [0, 0, 0];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, tmp);
        if (Math.abs(tmp[0]) < widX * 0.16 && Math.abs(tmp[2]) < lenZ * 0.12 && tmp[1] > hY * 0.62 && tmp[1] < hY * 0.90) {
          deckYs.push(tmp[1]);
        }
      }
    }
  }
  const avgDeck = deckYs.length ? deckYs.reduce((a, b) => a + b, 0) / deckYs.length : hY * 0.84;
  return Number((avgDeck / hY).toFixed(4));
}

async function processModels(io) {
  ensureDir(OUT_REMASTER);
  const models = [];

  const HERO_RUIN_RAW_CAP = 15500;
  const INSTANCED_ROCK_RAW_CAP = 2500;

  const runJob = async ({
    id,
    srcRel,
    extractGroup = null,
    targetHeight = null,
    targetMaxHoriz = null,
    targetLengthZ = null,
    rotateYRad = 0,
    targetTris,
    rawCap = null,
    texSize,
    lockUvSeam = true,
    stripNormalsBeforeWeld = false,
    simplifyError = 0.02,
    forceMaskLeaves = false,
    opaqueMatte = false,
    isBridge = false,
  }) => {
    const srcPath = path.join(RAW_51, srcRel);
    const loadedDoc = await io.read(srcPath);
    const rawTotalTris = countDocTris(loadedDoc);
    const doc = extractGroup ? cloneExtractedSubtree(loadedDoc, extractGroup) : loadedDoc;
    await doc.transform(prune());
    const rawTris = countDocTris(doc);

    const hasSpecGloss = doc
      .getRoot()
      .listExtensionsUsed()
      .some((e) => e.extensionName === 'KHR_materials_pbrSpecularGlossiness');
    if (hasSpecGloss) {
      await doc.transform(metalRough());
    }

    bakeAndNormalizeDoc(doc, { targetHeight, targetMaxHoriz, targetLengthZ, rotateYRad });

    const withinRawCap = rawCap !== null && rawTris <= rawCap;
    if (!withinRawCap) {
      if (stripNormalsBeforeWeld) {
        // Preserve UV island boundaries cleanly while welding redundant split normals/tangents/extra UVs on foliage trees
        const bbox = measureDocBBox(doc);
        const snapScale = 240.0 / (Math.hypot(...bbox.size) || 1.0);
        for (const mesh of doc.getRoot().listMeshes()) {
          for (const prim of mesh.listPrimitives()) {
            const posAcc = prim.getAttribute('POSITION');
            if (!posAcc) continue;
            const uvAcc = prim.getAttribute('TEXCOORD_0');
            const idxAcc = prim.getIndices();
            const srcCount = idxAcc ? idxAcc.getCount() : posAcc.getCount();
            const srcTris = Math.floor(srcCount / 3);
            if (srcTris > targetTris * 1.08) {
              const mapV = new Map();
              const wPos = [];
              const wUv = [];
              const wIdx = new Uint32Array(srcTris * 3);
              let nextV = 0;
              const tmpP = [0, 0, 0];
              const tmpUv = [0, 0];
              for (let k = 0; k < srcTris * 3; k++) {
                const ov = idxAcc ? idxAcc.getScalar(k) : k;
                posAcc.getElement(ov, tmpP);
                if (uvAcc) uvAcc.getElement(ov, tmpUv);
                const key = `${Math.round(tmpP[0] * snapScale)}_${Math.round(tmpP[1] * snapScale)}_${Math.round(tmpP[2] * snapScale)}`;
                let nv = mapV.get(key);
                if (nv === undefined) {
                  nv = nextV++;
                  mapV.set(key, nv);
                  wPos.push(tmpP[0], tmpP[1], tmpP[2]);
                  if (uvAcc) wUv.push(tmpUv[0], tmpUv[1]);
                }
                wIdx[k] = nv;
              }
              const posF = new Float32Array(wPos);
              const [simpIdx] = MeshoptSimplifier.simplify(wIdx, posF, 3, targetTris * 3, simplifyError);
              if (simpIdx.length >= 24 && simpIdx.length < srcTris * 3) {
                const cMap = new Map();
                const oPos = [];
                const oUv = [];
                const oIdx = new Uint32Array(simpIdx.length);
                let oc = 0;
                for (let k = 0; k < simpIdx.length; k++) {
                  const ov = simpIdx[k];
                  let ci = cMap.get(ov);
                  if (ci === undefined) {
                    ci = oc++;
                    cMap.set(ov, ci);
                    oPos.push(posF[ov * 3], posF[ov * 3 + 1], posF[ov * 3 + 2]);
                    if (uvAcc) oUv.push(wUv[ov * 2], wUv[ov * 2 + 1]);
                  }
                  oIdx[k] = ci;
                }
                const buf = posAcc.getBuffer();
                prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(oPos)).setBuffer(buf));
                if (uvAcc) {
                  prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(oUv)).setBuffer(buf));
                }
                for (const sem of prim.listSemantics()) {
                  if (sem !== 'POSITION' && sem !== 'TEXCOORD_0') prim.setAttribute(sem, null);
                }
                prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(oIdx).setBuffer(buf));
              }
            }
          }
        }
        await doc.transform(dedup(), prune(), normals({ overwrite: true }));
      } else {
        if (lockUvSeam) {
          await doc.transform(weld({ tolerance: 0.0001 }));
        } else {
          await doc.transform(weld({ tolerance: 0.0005 }));
        }
        const curTris = countDocTris(doc);
        if (curTris > targetTris * 1.08) {
          const ratio = Math.max(0.05, targetTris / curTris);
          await doc.transform(
            simplify({
              simplifier: MeshoptSimplifier,
              ratio,
              error: simplifyError,
              lockBorder: lockUvSeam,
            })
          );
        }
      }
    }

    // Re-center & re-ground minY=0 to exact target scale after simplification
    bakeAndNormalizeDoc(doc, { targetHeight, targetMaxHoriz, targetLengthZ, rotateYRad: 0 });

    stripSpecGlossAndFixAlpha(doc, { forceMaskLeaves, opaqueMatte });

    await doc.transform(
      dedup(),
      prune(),
      normals({ overwrite: false }),
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        resize: [texSize, texSize],
        quality: 80,
      })
    );

    const outPath = path.join(OUT_REMASTER, `${id}.glb`);
    await io.write(outPath, doc);

    const optTris = countDocTris(doc);
    const bytes = fs.statSync(outPath).size;
    const bbox = measureDocBBox(doc);
    const rec = {
      id,
      path: `remaster/${id}.glb`,
      rawSourceTris: rawTotalTris,
      rawSubmeshTris: rawTris,
      tris: optTris,
      bytes,
      bbox: {
        min: bbox.min.map((v) => Number(v.toFixed(3))),
        max: bbox.max.map((v) => Number(v.toFixed(3))),
        size: bbox.size.map((v) => Number(v.toFixed(3))),
      },
      alphaModes: [...new Set(doc.getRoot().listMaterials().map((m) => m.getAlphaMode()))],
    };
    if (isBridge) {
      rec.deckYRatio = measureBridgeDeckRatio(doc);
    }
    models.push(rec);
    console.log(
      `  [glb] ${id.padEnd(23)} | Raw:${String(rawTris).padStart(6)} -> Opt:${String(optTris).padStart(5)} | ${(bytes / 1024).toFixed(1).padStart(6)} KB | size:[${rec.bbox.size.join(',')}]`
    );
  };

  // Trees
  await runJob({
    id: 'conifer_fir',
    srcRel: 'trees/pack_conifer_trees.glb',
    extractGroup: 'FirTree_0',
    targetHeight: 9.5,
    targetTris: 1100,
    texSize: 512,
    lockUvSeam: false,
    simplifyError: 0.08,
    forceMaskLeaves: true,
  });
  await runJob({
    id: 'conifer_pine',
    srcRel: 'trees/pack_conifer_trees.glb',
    extractGroup: 'PineTree_1',
    targetHeight: 9.0,
    targetTris: 1150,
    texSize: 512,
    lockUvSeam: false,
    simplifyError: 0.08,
    forceMaskLeaves: true,
  });
  await runJob({
    id: 'conifer_dead_1',
    srcRel: 'trees/pack_conifer_trees.glb',
    extractGroup: 'Coniferous Dead Tree_6',
    targetHeight: 7.5,
    targetTris: 850,
    texSize: 512,
    lockUvSeam: false,
    simplifyError: 0.08,
    opaqueMatte: true,
  });
  await runJob({
    id: 'conifer_dead_2',
    srcRel: 'trees/pack_conifer_trees.glb',
    extractGroup: 'Coniferous Dead Tree 2_7',
    targetHeight: 6.8,
    targetTris: 580,
    texSize: 512,
    lockUvSeam: false,
    simplifyError: 0.08,
    opaqueMatte: true,
  });
  await runJob({
    id: 'oak_green',
    srcRel: 'trees/pack_oak_trees.glb',
    extractGroup: 'Tree EZTree0.Medium011',
    targetHeight: 8.4,
    targetTris: 1450,
    texSize: 512,
    lockUvSeam: false,
    simplifyError: 0.08,
    forceMaskLeaves: true,
  });
  await runJob({
    id: 'oak_autumn',
    srcRel: 'trees/tree_oak_autumn.glb',
    targetHeight: 8.2,
    targetTris: 1650,
    texSize: 512,
    lockUvSeam: true,
    stripNormalsBeforeWeld: true,
    simplifyError: 0.35,
    opaqueMatte: true,
  });

  // Rocks (UV/normal-safe guard: skip simplify if <= 2.5k raw, otherwise lockBorder UV-safe decimation)
  await runJob({
    id: 'cliff_craggy_a',
    srcRel: 'rocks/cliff_craggy_a.glb',
    targetMaxHoriz: 2.4,
    targetTris: 1500,
    rawCap: INSTANCED_ROCK_RAW_CAP,
    texSize: 512,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });
  await runJob({
    id: 'cliff_craggy_b',
    srcRel: 'rocks/cliff_craggy_b.glb',
    targetMaxHoriz: 2.4,
    targetTris: 1500,
    rawCap: INSTANCED_ROCK_RAW_CAP,
    texSize: 512,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });
  await runJob({
    id: 'cliff_craggy_c',
    srcRel: 'rocks/cliff_craggy_c.glb',
    targetMaxHoriz: 2.5,
    targetTris: 1500,
    rawCap: INSTANCED_ROCK_RAW_CAP,
    texSize: 512,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });

  // Bridge & Hero Landmarks (UV/normal-safe guard: skip simplify if <= 15.5k raw, else lockBorder:true)
  await runJob({
    id: 'stone_arch_bridge',
    srcRel: 'bridge/stone_arch_bridge.glb',
    targetLengthZ: 1.0,
    targetTris: 6000,
    rawCap: HERO_RUIN_RAW_CAP,
    texSize: 1024,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
    isBridge: true,
  });
  await runJob({
    id: 'ashenford_tower',
    srcRel: 'buildings/ashenford_tower.glb',
    targetHeight: 8.4,
    targetTris: 2500,
    texSize: 512,
    lockUvSeam: true,
    simplifyError: 0.025,
    opaqueMatte: true,
  });
  await runJob({
    id: 'ashenford_wall_segment',
    srcRel: 'buildings/ashenford_wall_segment.glb',
    rotateYRad: Math.PI / 2,
    targetMaxHoriz: 8.0,
    targetTris: 1200,
    texSize: 512,
    lockUvSeam: true,
    simplifyError: 0.025,
    opaqueMatte: true,
  });
  await runJob({
    id: 'ruined_watchtower',
    srcRel: 'buildings/ruined_watchtower.glb',
    targetHeight: 11.2,
    targetTris: 9500,
    rawCap: HERO_RUIN_RAW_CAP,
    texSize: 1024,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });
  await runJob({
    id: 'sunken_outpost',
    srcRel: 'buildings/sunken_outpost.glb',
    targetMaxHoriz: 11.5,
    targetTris: 8500,
    rawCap: HERO_RUIN_RAW_CAP,
    texSize: 1024,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });
  await runJob({
    id: 'overgrown_wagon',
    srcRel: 'buildings/overgrown_wagon.glb',
    targetMaxHoriz: 5.8,
    targetTris: 8000,
    rawCap: HERO_RUIN_RAW_CAP,
    texSize: 1024,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });
  await runJob({
    id: 'siege_cannon',
    srcRel: 'buildings/siege_cannon.glb',
    targetMaxHoriz: 5.4,
    targetTris: 15157,
    rawCap: HERO_RUIN_RAW_CAP,
    texSize: 1024,
    lockUvSeam: true,
    simplifyError: 0.02,
    opaqueMatte: true,
  });

  return models;
}

async function processBiomeTreegen(io) {
  ensureDir(OUT_BIOME);
  const srcDir = path.join(RAW_51, 'biome_treegen');
  const specs = [
    { file: 'grass_marram.glb', texSize: 256, cutoutCard: true },
    { file: 'grass_cheat.glb', texSize: 256, cutoutCard: true },
    { file: 'grass_common.glb', texSize: 256, cutoutCard: true },
    { file: 'fern_deer.glb', texSize: 256, cutoutCard: true },
    { file: 'fungus_morel.glb', texSize: 256, cutoutCard: false },
    { file: 'fungus_bird.glb', texSize: 256, cutoutCard: false },
    { file: 'lichen-reindeer.glb', texSize: 256, cutoutCard: false },
    { file: 'debris_mossy_fallen.glb', texSize: 256, cutoutCard: false },
    { file: 'debris_splintered_stump.glb', texSize: 256, cutoutCard: false },
    { file: 'debris_exposed_root_fan.glb', texSize: 256, cutoutCard: false },
    { file: 'debris_oak_leaf_litter.glb', texSize: 256, cutoutCard: false },
    { file: 'tree_english_oak.glb', texSize: 512, cutoutCard: false },
    { file: 'tree_english_oak_dead.glb', texSize: 512, cutoutCard: false },
  ];

  const outputs = [];
  console.log('\n--- Exporting 13 biome_treegen GLBs (NO simplify, texture compression + minY=0 snap) ---');
  for (const spec of specs) {
    const srcPath = path.join(srcDir, spec.file);
    const doc = await io.read(srcPath);
    const rawTris = countDocTris(doc);

    // Center X/Z & snap minY = 0 at natural 1.0x world scale (ZERO simplify or vertex welding)
    bakeAndNormalizeDoc(doc, { targetHeight: null, targetMaxHoriz: null, targetLengthZ: null, rotateYRad: 0 });
    stripSpecGlossAndFixAlpha(doc, { forceMaskLeaves: spec.cutoutCard, opaqueMatte: !spec.cutoutCard });

    await doc.transform(
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        resize: [spec.texSize, spec.texSize],
        quality: 78,
      })
    );

    const outPath = path.join(OUT_BIOME, spec.file);
    await io.write(outPath, doc);

    const optTris = countDocTris(doc);
    const bbox = measureDocBBox(doc);
    const bytes = fs.statSync(outPath).size;
    const id = spec.file.replace(/\.glb$/, '');
    const rec = {
      id,
      file: spec.file,
      path: `biome/${spec.file}`,
      rawTris,
      tris: optTris,
      bytes,
      bbox: {
        min: bbox.min.map((v) => Number(v.toFixed(3))),
        max: bbox.max.map((v) => Number(v.toFixed(3))),
        size: bbox.size.map((v) => Number(v.toFixed(3))),
      },
    };
    outputs.push(rec);
    console.log(
      `  [bio] ${spec.file.padEnd(28)} | Tris:${String(optTris).padStart(6)} | ${(bytes / 1024).toFixed(1).padStart(6)} KB | size:[${rec.bbox.size.join(',')}]`
    );
  }
  return outputs;
}

async function main() {
  const t0 = performance.now();
  const spritesOnly = process.argv.includes('--sprites-only');
  if (spritesOnly) {
    console.log('=== Gate 5.1D-2 Sprites Quick Refresh ===');
    await processSprites();
    console.log(`  Done in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    return;
  }
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  console.log('=== Gate 5.1D-2 World Remaster Asset Pipeline ===');
  const textures = await processTextures();
  const sprites = await processSprites();
  const models = await processModels(io);
  const biome = await processBiomeTreegen(io);

  const remasterManifest = {
    version: '5.1D-2',
    generatedAt: new Date().toISOString(),
    textures,
    sprites,
    models,
    biome,
  };
  fs.writeFileSync(path.join(OUT_REMASTER, 'remaster_manifest.json'), JSON.stringify(remasterManifest, null, 2));

  const totalTexBytes = textures.reduce((s, x) => s + x.bytes, 0);
  const totalSpriteBytes = sprites.reduce((s, x) => s + x.bytes, 0);
  const totalModelBytes = models.reduce((s, x) => s + x.bytes, 0);
  const totalBiomeBytes = biome.reduce((s, x) => s + x.bytes, 0);
  console.log('\n=== Gate 5.1D-2 Summary ===');
  console.log(`  Textures (${textures.length}): ${(totalTexBytes / 1048576).toFixed(2)} MB`);
  console.log(`  Sprites  (${sprites.length}): ${(totalSpriteBytes / 1048576).toFixed(2)} MB`);
  console.log(`  GLBs     (${models.length}): ${(totalModelBytes / 1048576).toFixed(2)} MB`);
  console.log(`  Biome    (${biome.length}): ${(totalBiomeBytes / 1048576).toFixed(2)} MB`);
  console.log(`  Done in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
