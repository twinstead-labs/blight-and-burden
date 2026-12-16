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
const RAW_GATE56 = path.join(ROOT, 'raw_assets', 'gate56_pack');
const RAW_GATE55 = path.join(ROOT, 'raw_assets', 'gate55_pack');
const RAW_3D = path.join(ROOT, 'raw_assets', '3D');

const QUAT_VILLAGE_DIR = path.join(RAW_3D, 'Quaternius_Village', 'Medieval Village MegaKit[Standard]', 'glTF');
const QUAT_FANTASY_DIR = path.join(RAW_GATE56, 'Quaternius_FantasyProps', 'Exports', 'glTF');
const MURKY_GLB_DIR = path.join(RAW_3D, 'MurkyDev_SiegeCamp', 'MedievalSiegeCamp_Free_v1.0', 'GLB_Lite');

const OUT_PBR56 = path.join(ROOT, 'public', 'assets', 'world', 'pbr_56');
const OUT_GATE56 = path.join(ROOT, 'public', 'assets', 'world', 'gate56');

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

function centerAndGroundDoc(doc, groundY = 0, targetHeight = null, nonUniformScale = null) {
  const bb = measureDocBBox(doc);
  if (!Number.isFinite(bb.min[1])) return bb;
  const curH = Math.max(0.001, bb.max[1] - bb.min[1]);
  const sBase = targetHeight ? targetHeight / curH : 1;
  const sx = nonUniformScale ? nonUniformScale[0] : sBase;
  const sy = nonUniformScale ? nonUniformScale[1] : sBase;
  const sz = nonUniformScale ? nonUniformScale[2] : sBase;
  const cx = (bb.min[0] + bb.max[0]) * 0.5;
  const cz = (bb.min[2] + bb.max[2]) * 0.5;
  transformDocVertices(doc, {
    tx: -cx * sx,
    ty: -bb.min[1] * sy + groundY,
    tz: -cz * sz,
    sx,
    sy,
    sz,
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

function collapseToSingleSceneAndJoin(docs) {
  const combined = new Document();
  for (const p of docs) {
    mergeDocuments(combined, p);
  }
  const scenes = combined.getRoot().listScenes();
  const mainScene = scenes[0];
  for (let sIdx = 1; sIdx < scenes.length; sIdx++) {
    const sc = scenes[sIdx];
    for (const ch of sc.listChildren()) mainScene.addChild(ch);
    sc.dispose();
  }
  return combined;
}

async function optimizeAndWriteGlb(doc, outPath, { texSize = 512, targetRatio = null, quality = 82, error = 0.025 } = {}) {
  const bufs = doc.getRoot().listBuffers();
  if (bufs.length > 1) {
    await doc.transform(unpartition());
    const mainBuf = doc.getRoot().listBuffers()[0];
    for (const acc of doc.getRoot().listAccessors()) acc.setBuffer(mainBuf);
  }
  await doc.transform(metalRough(), dedup(), prune());
  const curTris = countDocTris(doc);
  if (targetRatio && curTris > 500 && targetRatio < 1) {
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

async function exportPbr56Textures() {
  ensureDir(OUT_PBR56);
  const src56 = path.join(RAW_GATE56, 'textures');
  const src55 = path.join(RAW_GATE55, 'textures');
  const outputs = {};

  // Strictly SKIP weathered_planks_* (shared with pbr_55/wood_*)
  const specs = [
    { stem: 'castle_wall_diff', size: 2048, isDiff: true, q: 86 },
    { stem: 'castle_wall_nor', size: 2048, isDiff: false, q: 85 },
    { stem: 'castle_wall_rough', size: 1024, isDiff: false, q: 85 },

    { stem: 'roof_slates_diff', size: 1536, isDiff: true, q: 86 },
    { stem: 'roof_slates_nor', size: 1536, isDiff: false, q: 85 },
    { stem: 'roof_slates_rough', size: 1024, isDiff: false, q: 85 },

    { stem: 'mossy_cobble_diff', size: 1024, isDiff: true, q: 85, desatMoss: true },
    { stem: 'mossy_cobble_nor', size: 1024, isDiff: false, q: 85 },
    { stem: 'mossy_cobble_rough', size: 1024, isDiff: false, q: 85 },

    { stem: 'wet_mud_diff', size: 1024, isDiff: true, q: 85 },
    { stem: 'wet_mud_nor', size: 1024, isDiff: false, q: 85 },
    { stem: 'wet_mud_rough', size: 1024, isDiff: false, q: 85 },

    { stem: 'burned_ground_diff', size: 1024, isDiff: true, q: 85 },
    { stem: 'burned_ground_nor', size: 1024, isDiff: false, q: 85 },
    { stem: 'burned_ground_rough', size: 1024, isDiff: false, q: 85 },
  ];

  for (const s of specs) {
    const src = path.join(src56, `${s.stem}.jpg`);
    if (!fs.existsSync(src)) throw new Error(`Missing Gate 5.6 texture: ${src}`);
    const out = path.join(OUT_PBR56, `${s.stem}.webp`);
    let pipeline = sharp(src).resize(s.size, s.size, { fit: 'cover' });
    if (s.desatMoss) {
      pipeline = pipeline.modulate({ saturation: 0.62, brightness: 0.92 });
    }
    await pipeline.webp({ quality: s.q }).toFile(out);
    outputs[s.stem] = {
      path: `pbr_56/${s.stem}.webp`,
      size: s.size,
      colorSpace: s.isDiff ? 'srgb' : 'linear',
      bytes: fs.statSync(out).size,
    };
  }

  // Packed linear 512x512 RGBA roughness atlas: R=cobble, G=wet_mud, B=grass, A=ash (keeps WebGL2 sampler count safe!)
  const extractGray512 = async (srcPath) => {
    const { data } = await sharp(srcPath).resize(512, 512, { fit: 'cover' }).grayscale().raw().toBuffer({ resolveWithObject: true });
    return data;
  };
  const [rCob, gWetMud, bGrass, aAsh] = await Promise.all([
    extractGray512(path.join(src55, 'cobble_rough.jpg')),
    extractGray512(path.join(src56, 'wet_mud_rough.jpg')),
    extractGray512(path.join(src55, 'grass_rough.jpg')),
    extractGray512(path.join(src55, 'ash_rough.jpg')),
  ]);
  const rgba = Buffer.alloc(512 * 512 * 4);
  for (let i = 0; i < 512 * 512; i++) {
    rgba[i * 4] = rCob[i];
    rgba[i * 4 + 1] = gWetMud[i];
    rgba[i * 4 + 2] = bGrass[i];
    rgba[i * 4 + 3] = aAsh[i];
  }
  const atlasOut = path.join(OUT_PBR56, 'terrain_rough_56_rgba.webp');
  await sharp(rgba, { raw: { width: 512, height: 512, channels: 4 } }).webp({ lossless: true }).toFile(atlasOut);
  outputs.terrain_rough_56_rgba = {
    path: 'pbr_56/terrain_rough_56_rgba.webp',
    size: 512,
    colorSpace: 'linear',
    channels: { r: 'cobble', g: 'wet_mud', b: 'grass', a: 'ash' },
    bytes: fs.statSync(atlasOut).size,
  };

  return outputs;
}

function buildStonePlinthDoc(width = 4.24, depth = 4.24, height = 0.42, bottomY = -0.28) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('Plinth');
  const mat = doc.createMaterial('MI_UnevenBrick')
    .setBaseColorFactor([0.74, 0.72, 0.69, 1.0])
    .setRoughnessFactor(0.93)
    .setMetallicFactor(0.02);

  const geo = new THREE.BoxGeometry(width, height, depth);
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  nonIdx.translate(0, bottomY + height * 0.5, 0);
  const pos = nonIdx.getAttribute('position').array;
  const norm = nonIdx.getAttribute('normal').array;
  const uv = nonIdx.getAttribute('uv').array;
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(norm)).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf))
    .setMaterial(mat);
  scene.addChild(doc.createNode('Plinth').setMesh(doc.createMesh('Plinth').addPrimitive(prim)));
  return doc;
}

async function buildHouses56(io) {
  const cache = new Map();
  const loadQ = async (file) => {
    if (!cache.has(file)) {
      const full = path.join(QUAT_VILLAGE_DIR, file);
      if (!fs.existsSync(full)) throw new Error(`Missing Quaternius Village module: ${full}`);
      const d = await io.read(full);
      bakeNodeTransformsToRoot(d);
      if (file === 'Corner_Exterior_Brick.gltf') {
        await d.transform(weld({ tolerance: 0.0005 }), simplify({ simplifier: MeshoptSimplifier, ratio: 0.16, error: 0.07 }));
      }
      cache.set(file, d);
    }
    return cloneDocument(cache.get(file));
  };

  const variants = [
    {
      id: 'house56_var_1',
      roofMatName: 'RoofSlateA',
      doorWall: 'Wall_UnevenBrick_Door_Round.gltf',
      doorFrame: 'DoorFrame_Round_WoodDark.gltf',
      doorSlab: 'Door_1_Round.gltf',
      doorLeft: false,
      winGroundWall: 'Wall_UnevenBrick_Window_Wide_Flat.gltf',
      winGroundGlass: 'Window_Wide_Flat1.gltf',
      winShutters: 'WindowShutters_Wide_Flat_Open.gltf',
      upperWinWall: 'Wall_Plaster_Window_Wide_Flat.gltf',
      upperWinGlass: 'Window_Wide_Flat1.gltf',
      feature: 'awning',
      chimney: 'Prop_Chimney.gltf',
      chimneyPos: [1.42, 5.12, -0.55],
      dormer: false,
    },
    {
      id: 'house56_var_2',
      roofMatName: 'RoofSlateB',
      doorWall: 'Wall_UnevenBrick_Door_Flat.gltf',
      doorFrame: 'DoorFrame_Flat_WoodDark.gltf',
      doorSlab: 'Door_4_Flat.gltf',
      doorLeft: true,
      winGroundWall: 'Wall_UnevenBrick_Window_Wide_Round.gltf',
      winGroundGlass: 'Window_Wide_Round1.gltf',
      winShutters: 'WindowShutters_Wide_Round_Open.gltf',
      upperWinWall: 'Wall_Plaster_Window_Wide_Round.gltf',
      upperWinGlass: 'Window_Wide_Round1.gltf',
      feature: 'balcony',
      chimney: 'Prop_Chimney2.gltf',
      chimneyPos: [-1.42, 5.12, 0.45],
      dormer: false,
    },
    {
      id: 'house56_var_3',
      roofMatName: 'RoofTimberA',
      doorWall: 'Wall_UnevenBrick_Door_Round.gltf',
      doorFrame: 'DoorFrame_Round_WoodDark.gltf',
      doorSlab: 'Door_2_Round.gltf',
      doorLeft: false,
      winGroundWall: 'Wall_UnevenBrick_Window_Wide_Flat.gltf',
      winGroundGlass: 'Window_Wide_Flat1.gltf',
      winShutters: 'WindowShutters_Wide_Flat_Closed.gltf',
      upperWinWall: 'Wall_Plaster_Window_Wide_Flat2.gltf',
      upperWinGlass: 'Window_Wide_Flat1.gltf',
      feature: 'overhang',
      chimney: 'Prop_Chimney.gltf',
      chimneyPos: [1.35, 5.12, 0.72],
      dormer: false,
    },
    {
      id: 'house56_var_4',
      roofMatName: 'RoofTimberB',
      doorWall: 'Wall_UnevenBrick_Door_Flat.gltf',
      doorFrame: 'DoorFrame_Flat_WoodDark.gltf',
      doorSlab: 'Door_4_Flat.gltf',
      doorLeft: true,
      winGroundWall: 'Wall_UnevenBrick_Window_Wide_Round.gltf',
      winGroundGlass: 'Window_Wide_Round1.gltf',
      winShutters: 'WindowShutters_Wide_Round_Open.gltf',
      upperWinWall: 'Wall_Plaster_Window_Wide_Flat.gltf',
      upperWinGlass: 'Window_Wide_Flat1.gltf',
      feature: 'balcony2',
      chimney: 'Prop_Chimney2.gltf',
      chimneyPos: [-1.35, 5.12, -0.62],
      dormer: false,
    },
  ];

  const results = {};
  for (const v of variants) {
    const parts = [];
    const addP = async (file, xf) => {
      const p = await loadQ(file);
      transformDocVertices(p, xf);
      parts.push(p);
    };

    // Ground stone foundation skirt (-0.28..0.14) so ZERO corners float on terrain slope
    parts.push(buildStonePlinthDoc(4.24, 4.24, 0.42, -0.28));

    // FRONT FACADE (+Z ONLY): 1 single door + frame + recessed slab + exterior stairs + 1 flanked window + shutters
    const doorX = v.doorLeft ? -1.0 : 1.0;
    const winX = v.doorLeft ? 1.0 : -1.0;
    await addP(v.doorWall, { tx: doorX, ty: 0, tz: 2.0, rotY: 0 });
    await addP(v.doorFrame, { tx: doorX, ty: 0, tz: 2.0, rotY: 0 });
    await addP(v.doorSlab, { tx: doorX - 0.51, ty: 0, tz: 1.92, rotY: 0 });
    await addP('Stairs_Exterior_Straight.gltf', {
      tx: doorX,
      ty: 0.02,
      tz: 2.38,
      rotY: Math.PI,
      sx: 0.74,
      sy: 0.40,
      sz: 0.54,
    });

    await addP(v.winGroundWall, { tx: winX, ty: 0, tz: 2.0, rotY: 0 });
    await addP(v.winGroundGlass, { tx: winX, ty: 0, tz: 2.0, rotY: 0 });
    await addP(v.winShutters, { tx: winX, ty: 0, tz: 2.0, rotY: 0 });

    // BACK (-Z), LEFT (-X), RIGHT (+X): SOLID WALLS + GLAZED WINDOWS ONLY (NEVER doors on 4 sides!)
    await addP('Wall_UnevenBrick_Straight.gltf', { tx: -1.0, ty: 0, tz: -2.0, rotY: Math.PI });
    await addP(v.winGroundWall, { tx: 1.0, ty: 0, tz: -2.0, rotY: Math.PI });
    await addP(v.winGroundGlass, { tx: 1.0, ty: 0, tz: -2.0, rotY: Math.PI });

    await addP(v.winGroundWall, { tx: -2.0, ty: 0, tz: -1.0, rotY: -Math.PI / 2 });
    await addP(v.winGroundGlass, { tx: -2.0, ty: 0, tz: -1.0, rotY: -Math.PI / 2 });
    await addP('Wall_UnevenBrick_Straight.gltf', { tx: -2.0, ty: 0, tz: 1.0, rotY: -Math.PI / 2 });

    await addP('Wall_UnevenBrick_Straight.gltf', { tx: 2.0, ty: 0, tz: -1.0, rotY: Math.PI / 2 });
    await addP(v.winGroundWall, { tx: 2.0, ty: 0, tz: 1.0, rotY: Math.PI / 2 });
    await addP(v.winGroundGlass, { tx: 2.0, ty: 0, tz: 1.0, rotY: Math.PI / 2 });

    for (const [cx, cz, ry] of [[-2.0, 2.0, 0], [2.0, 2.0, Math.PI / 2], [2.0, -2.0, Math.PI], [-2.0, -2.0, -Math.PI / 2]]) {
      await addP('Corner_Exterior_Brick.gltf', { tx: cx, ty: 0, tz: cz, rotY: ry });
    }

    // UPPER HALF-TIMBERED STORY (y = 2.95..5.85m) + real 3D window panes
    await addP(v.upperWinWall, { tx: -1.0, ty: 2.95, tz: 2.04, rotY: 0, sy: 0.94 });
    await addP(v.upperWinGlass, { tx: -1.0, ty: 2.95, tz: 2.04, rotY: 0, sy: 0.94 });
    await addP('Wall_Plaster_WoodGrid.gltf', { tx: 1.0, ty: 2.95, tz: 2.04, rotY: 0, sy: 0.94 });

    await addP('Wall_Plaster_WoodGrid.gltf', { tx: -1.0, ty: 2.95, tz: -2.04, rotY: Math.PI, sy: 0.94 });
    await addP(v.upperWinWall, { tx: 1.0, ty: 2.95, tz: -2.04, rotY: Math.PI, sy: 0.94 });
    await addP(v.upperWinGlass, { tx: 1.0, ty: 2.95, tz: -2.04, rotY: Math.PI, sy: 0.94 });

    await addP('Wall_Plaster_WoodGrid.gltf', { tx: -2.04, ty: 2.95, tz: -1.0, rotY: -Math.PI / 2, sy: 0.94 });
    await addP(v.upperWinWall, { tx: -2.04, ty: 2.95, tz: 1.0, rotY: -Math.PI / 2, sy: 0.94 });
    await addP(v.upperWinGlass, { tx: -2.04, ty: 2.95, tz: 1.0, rotY: -Math.PI / 2, sy: 0.94 });

    await addP(v.upperWinWall, { tx: 2.04, ty: 2.95, tz: -1.0, rotY: Math.PI / 2, sy: 0.94 });
    await addP(v.upperWinGlass, { tx: 2.04, ty: 2.95, tz: -1.0, rotY: Math.PI / 2, sy: 0.94 });
    await addP('Wall_Plaster_WoodGrid.gltf', { tx: 2.04, ty: 2.95, tz: 1.0, rotY: Math.PI / 2, sy: 0.94 });

    // VARIED ARCHITECTURAL ACCENTS (Front Awning / Balcony / Timber Porch)
    if (v.feature === 'awning') {
      await addP('Roof_Wooden_2x1_Center.gltf', { tx: doorX, ty: 2.42, tz: 1.98, rotY: 0, sx: 0.85, sy: 0.85, sz: 0.72 });
      await addP('Prop_Support.gltf', { tx: doorX - 0.75, ty: 0.0, tz: 2.95, rotY: 0, sx: 0.8, sy: 0.85, sz: 0.8 });
      await addP('Prop_Support.gltf', { tx: doorX + 0.75, ty: 0.0, tz: 2.95, rotY: 0, sx: 0.8, sy: 0.85, sz: 0.8 });
    } else if (v.feature === 'overhang') {
      await addP('Roof_Wooden_2x1_Center.gltf', { tx: winX, ty: 2.52, tz: 1.98, rotY: 0, sx: 0.85, sy: 0.80, sz: 0.68 });
    } else {
      const balFile = v.feature === 'balcony' ? 'Balcony_Cross_Straight.gltf' : 'Balcony_Simple_Straight.gltf';
      await addP('Overhang_Roof_Plaster.gltf', { tx: 0.0, ty: 2.95, tz: 2.52, rotY: 0, sx: 1.0, sy: 0.9, sz: 0.45 });
      await addP(balFile, { tx: 0.0, ty: 2.92, tz: 1.95, rotY: 0, sx: 1.0, sy: 0.95, sz: 0.95 });
    }

    // PITCHED ROOF + GABLE INSERTS + CHIMNEY + DORMER
    await addP('Roof_RoundTiles_4x4.gltf', { tx: 0, ty: 5.82, tz: 0, rotY: 0, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addP('Roof_Front_Brick4.gltf', { tx: 0, ty: 5.82, tz: 2.0, rotY: 0, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addP('Roof_Front_Brick4.gltf', { tx: 0, ty: 5.82, tz: -2.0, rotY: Math.PI, sx: 0.96, sy: 0.88, sz: 0.96 });
    await addP(v.chimney, {
      tx: v.chimneyPos[0],
      ty: v.chimneyPos[1],
      tz: v.chimneyPos[2],
      rotY: 0,
      sx: 0.85,
      sy: 1.08,
      sz: 0.85,
    });
    if (v.dormer) {
      await addP('Roof_Dormer_RoundTile.gltf', { tx: 0.25, ty: 6.38, tz: 1.15, rotY: 0, sx: 0.78, sy: 0.78, sz: 0.78 });
    }

    const combined = collapseToSingleSceneAndJoin(parts);

    // Rename roof material uniquely (RoofSlateA/B or RoofTimberA/B) & keep un-crushed [1,1,1,1] albedo so VillageBuilder PBR binds cleanly
    const mats = combined.getRoot().listMaterials();
    const unevenBrickMat = mats.find((m) => /unevenbrick/i.test(m.getName()));
    const woodTrimMat = mats.find((m) => /woodtrim/i.test(m.getName()));
    const roofMat = mats.find((m) => /roundtiles|roof/i.test(m.getName()));
    if (roofMat) {
      roofMat.setName(v.roofMatName);
      roofMat.setBaseColorFactor([1.0, 1.0, 1.0, 1.0]);
      roofMat.setRoughnessFactor(0.92);
      roofMat.setMetallicFactor(0.0);
    }

    for (const mesh of combined.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const m = prim.getMaterial();
        if (!m) continue;
        const mn = m.getName().trim();
        if (unevenBrickMat && (/^mi_brick$/i.test(mn) || /^mi_rocktrim$/i.test(mn))) {
          prim.setMaterial(unevenBrickMat);
        } else if (roofMat && (/roundtiles|roof/i.test(mn) || /^mi_tile/i.test(mn))) {
          prim.setMaterial(roofMat);
        } else if (woodTrimMat && /^mi_woodlight$/i.test(mn)) {
          prim.setMaterial(woodTrimMat);
        }
      }
    }

    await combined.transform(flatten(), dedup(), prune(), join({ keepNamed: true }));

    for (const m of combined.getRoot().listMaterials()) {
      const mn = (m.getName() || '').toLowerCase();
      m.setDoubleSided(true);
      if (mn.includes('roof')) {
        m.setBaseColorFactor([1.0, 1.0, 1.0, 1.0]);
        m.setRoughnessFactor(0.95);
        m.setMetallicFactor(0.0);
      } else if (mn.includes('plaster')) {
        m.setBaseColorFactor([0.84, 0.80, 0.74, 1.0]);
        m.setRoughnessFactor(0.92);
        m.setMetallicFactor(0.0);
      } else if (mn.includes('wood')) {
        m.setBaseColorFactor([0.78, 0.72, 0.66, 1.0]);
        m.setRoughnessFactor(0.90);
        m.setMetallicFactor(0.0);
      } else if (mn.includes('glass')) {
        m.setBaseColorFactor([0.22, 0.25, 0.28, 1.0]);
        m.setRoughnessFactor(0.35);
        m.setMetallicFactor(0.15);
      } else {
        m.setBaseColorFactor([0.86, 0.84, 0.82, 1.0]);
        m.setRoughnessFactor(0.92);
        m.setMetallicFactor(0.0);
      }
    }

    // Center X/Z only so -0.28m plinth skirt remains below y=0 for terrain grounding!
    const bb = measureDocBBox(combined);
    transformDocVertices(combined, {
      tx: -(bb.min[0] + bb.max[0]) * 0.5,
      ty: 0,
      tz: -(bb.min[2] + bb.max[2]) * 0.5,
    });

    const outPath = path.join(OUT_GATE56, `${v.id}.glb`);
    const meta = await optimizeAndWriteGlb(combined, outPath, { texSize: 512, targetRatio: 0.30, quality: 82, error: 0.045 });
    results[v.id] = { file: `gate56/${v.id}.glb`, source: 'Quaternius_Village', ...meta };
  }
  return results;
}

async function run() {
  ensureDir(OUT_PBR56);
  ensureDir(OUT_GATE56);

  console.log('1. Exporting 2K Poly Haven PBR maps -> public/assets/world/pbr_56/...');
  const pbr56 = await exportPbr56Textures();

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  console.log('2. Building 4 authored single-front-facade Quaternius houses...');
  const houses = await buildHouses56(io);

  console.log('3. Manifest-only export of 19 Quaternius_FantasyProps + Quaternius_Village tower roof/vines/awning + MurkyDev stakes...');
  const propManifestSpecs = [
    // 19 manifested Quaternius_FantasyProps
    { key: 'fp_stall', src: path.join(QUAT_FANTASY_DIR, 'Stall_Empty.gltf'), pack: 'Quaternius_FantasyProps', h: 2.55, ratio: 0.72 },
    { key: 'fp_stall_cart', src: path.join(QUAT_FANTASY_DIR, 'Stall_Cart_Empty.gltf'), pack: 'Quaternius_FantasyProps', h: 2.35, ratio: 0.48 },
    { key: 'fp_crate_apple', src: path.join(QUAT_FANTASY_DIR, 'FarmCrate_Apple.gltf'), pack: 'Quaternius_FantasyProps', h: 0.48, ratio: 0.38 },
    { key: 'fp_crate_carrot', src: path.join(QUAT_FANTASY_DIR, 'FarmCrate_Carrot.gltf'), pack: 'Quaternius_FantasyProps', h: 0.48, ratio: 0.36 },
    { key: 'fp_barrel_apples', src: path.join(QUAT_FANTASY_DIR, 'Barrel_Apples.gltf'), pack: 'Quaternius_FantasyProps', h: 0.92, ratio: 0.45 },
    { key: 'fp_barrel', src: path.join(QUAT_FANTASY_DIR, 'Barrel.gltf'), pack: 'Quaternius_FantasyProps', h: 0.88, ratio: 0.78 },
    { key: 'fp_barrel_holder', src: path.join(QUAT_FANTASY_DIR, 'Barrel_Holder.gltf'), pack: 'Quaternius_FantasyProps', h: 0.95, ratio: 0.72 },
    { key: 'fp_crate_wood', src: path.join(QUAT_FANTASY_DIR, 'Crate_Wooden.gltf'), pack: 'Quaternius_FantasyProps', h: 0.76, ratio: 0.85 },
    { key: 'fp_bag', src: path.join(QUAT_FANTASY_DIR, 'Bag.gltf'), pack: 'Quaternius_FantasyProps', h: 0.68, ratio: 0.78 },
    { key: 'fp_anvil_log', src: path.join(QUAT_FANTASY_DIR, 'Anvil_Log.gltf'), pack: 'Quaternius_FantasyProps', h: 0.92, ratio: 0.72 },
    { key: 'fp_whetstone', src: path.join(QUAT_FANTASY_DIR, 'Whetstone.gltf'), pack: 'Quaternius_FantasyProps', h: 0.92, ratio: 0.72 },
    { key: 'fp_workbench', src: path.join(QUAT_FANTASY_DIR, 'Workbench.gltf'), pack: 'Quaternius_FantasyProps', h: 0.95, ratio: 0.72 },
    { key: 'fp_cauldron', src: path.join(QUAT_FANTASY_DIR, 'Cauldron.gltf'), pack: 'Quaternius_FantasyProps', h: 0.75, ratio: 0.72 },
    { key: 'fp_lantern_wall', src: path.join(QUAT_FANTASY_DIR, 'Lantern_Wall.gltf'), pack: 'Quaternius_FantasyProps', h: 0.58, ratio: 0.80 },
    { key: 'fp_weapon_stand', src: path.join(QUAT_FANTASY_DIR, 'WeaponStand.gltf'), pack: 'Quaternius_FantasyProps', h: 1.48, ratio: 0.75 },
    { key: 'fp_banner_wall', src: path.join(QUAT_FANTASY_DIR, 'Banner_1.gltf'), pack: 'Quaternius_FantasyProps', h: 2.15, ratio: 0.78 },
    { key: 'fp_bench', src: path.join(QUAT_FANTASY_DIR, 'Bench.gltf'), pack: 'Quaternius_FantasyProps', h: 0.55, ratio: 0.85 },
    { key: 'fp_bucket_wood', src: path.join(QUAT_FANTASY_DIR, 'Bucket_Wooden_1.gltf'), pack: 'Quaternius_FantasyProps', h: 0.42, ratio: 0.80 },
    { key: 'fp_dummy', src: path.join(QUAT_FANTASY_DIR, 'Dummy.gltf'), pack: 'Quaternius_FantasyProps', h: 1.65, ratio: 0.50 },

    // Standalone Quaternius_Village architectural pieces
    { key: 'qv_tower_roof', src: path.join(QUAT_VILLAGE_DIR, 'Roof_Tower_RoundTiles.gltf'), pack: 'Quaternius_Village', scaleVec: [0.88, 0.58, 0.88], ratio: 0.45, roofMat: 'TowerRoofSlate' },
    { key: 'qv_vine_1', src: path.join(QUAT_VILLAGE_DIR, 'Prop_Vine1.gltf'), pack: 'Quaternius_Village', h: 2.8, ratio: 0.80, vine: true },
    { key: 'qv_vine_2', src: path.join(QUAT_VILLAGE_DIR, 'Prop_Vine4.gltf'), pack: 'Quaternius_Village', h: 2.6, ratio: 0.80, vine: true },
    { key: 'qv_vine_3', src: path.join(QUAT_VILLAGE_DIR, 'Prop_Vine6.gltf'), pack: 'Quaternius_Village', h: 2.4, ratio: 0.80, vine: true },

    // MurkyDev garrison fortification
    { key: 'md_stakes_row', src: path.join(MURKY_GLB_DIR, 'Fortification', 'SM_Stakes_Row_01_Lite.glb'), pack: 'MurkyDev_SiegeCamp', h: 1.25, ratio: 0.78 },
  ];

  const props = {};
  for (const spec of propManifestSpecs) {
    if (!fs.existsSync(spec.src)) throw new Error(`Missing manifested asset: ${spec.src}`);
    const doc = await io.read(spec.src);
    bakeNodeTransformsToRoot(doc);
    if (spec.scaleVec) {
      centerAndGroundDoc(doc, 0, null, spec.scaleVec);
    } else {
      centerAndGroundDoc(doc, 0, spec.h);
    }

    for (const m of doc.getRoot().listMaterials()) {
      const mn = (m.getName() || '').toLowerCase();
      m.setDoubleSided(true);
      if (spec.roofMat) {
        m.setName(spec.roofMat);
        m.setBaseColorFactor([1.0, 1.0, 1.0, 1.0]);
        m.setRoughnessFactor(0.95);
        m.setMetallicFactor(0.0);
      } else if (spec.vine) {
        m.setBaseColorFactor([0.48, 0.56, 0.36, 1.0]);
        m.setRoughnessFactor(0.90);
        m.setMetallicFactor(0.0);
      } else if (mn.includes('metal') || mn.includes('iron')) {
        m.setBaseColorFactor([0.84, 0.84, 0.86, 1.0]);
        m.setRoughnessFactor(0.48);
        m.setMetallicFactor(0.68);
      } else {
        m.setBaseColorFactor([0.92, 0.90, 0.88, 1.0]);
        m.setRoughnessFactor(Math.max(m.getRoughnessFactor() ?? 0.88, 0.86));
        m.setMetallicFactor(0.0);
      }
    }

    const outPath = path.join(OUT_GATE56, `${spec.key}.glb`);
    const meta = await optimizeAndWriteGlb(doc, outPath, { texSize: 512, targetRatio: spec.ratio, quality: 82 });
    props[spec.key] = { file: `gate56/${spec.key}.glb`, source: spec.pack, ...meta };
  }

  // Combined qv_awning_wood.glb (timber lean-to canopy + corner posts)
  {
    const canopy = await io.read(path.join(QUAT_VILLAGE_DIR, 'Roof_Wooden_2x1_Center.gltf'));
    const p1 = await io.read(path.join(QUAT_VILLAGE_DIR, 'Prop_Support.gltf'));
    const p2 = await io.read(path.join(QUAT_VILLAGE_DIR, 'Prop_Support.gltf'));
    bakeNodeTransformsToRoot(canopy);
    bakeNodeTransformsToRoot(p1);
    bakeNodeTransformsToRoot(p2);
    transformDocVertices(canopy, { tx: 0, ty: 2.38, tz: 0, sx: 1.8, sy: 0.95, sz: 1.5 });
    transformDocVertices(p1, { tx: -1.45, ty: 0, tz: 1.8, sx: 0.9, sy: 0.92, sz: 0.9 });
    transformDocVertices(p2, { tx: 1.45, ty: 0, tz: 1.8, sx: 0.9, sy: 0.92, sz: 0.9 });
    const awningDoc = collapseToSingleSceneAndJoin([canopy, p1, p2]);
    await awningDoc.transform(flatten(), dedup(), prune(), join({ keepNamed: false }));
    centerAndGroundDoc(awningDoc, 0, 2.75);
    for (const m of awningDoc.getRoot().listMaterials()) {
      m.setBaseColorFactor([0.82, 0.76, 0.70, 1.0]);
      m.setRoughnessFactor(0.92);
      m.setMetallicFactor(0.0);
      m.setDoubleSided(true);
    }
    const meta = await optimizeAndWriteGlb(awningDoc, path.join(OUT_GATE56, 'qv_awning_wood.glb'), { texSize: 512, targetRatio: 0.8 });
    props.qv_awning_wood = { file: 'gate56/qv_awning_wood.glb', source: 'Quaternius_Village', ...meta };
  }

  const manifest = {
    version: '5.6A',
    generatedAt: new Date().toISOString(),
    notes: 'Manifest-only export from read-only raw_assets. Skipped duplicate weathered_planks_* (shares pbr_55/wood_*).',
    pbr56,
    houses,
    props,
  };
  fs.writeFileSync(path.join(OUT_GATE56, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log('Done! Gate 5.6A manifest written -> public/assets/world/gate56/manifest.json');
  console.log('Houses:', Object.fromEntries(Object.entries(houses).map(([k, v]) => [k, `${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`])));
  console.log('Manifested Props (' + Object.keys(props).length + '):', Object.fromEntries(Object.entries(props).map(([k, v]) => [k, `${v.tris} tris, ${(v.bytes / 1024).toFixed(1)} KB`])));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
