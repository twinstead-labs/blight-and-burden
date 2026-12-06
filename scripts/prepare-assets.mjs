import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'raw_assets');
const PUBLIC_ASSETS = path.join(ROOT, 'public', 'assets');
const CAINOS_TEX = path.join(RAW_DIR, 'Pixel Art Top Down - Basic v1.2.3', 'Texture');
const SZADI_HOUSES = path.join(RAW_DIR, 'FL_Houses_Demo_v1.0');
const SZADI_NPCS = path.join(RAW_DIR, 'NPC_Characters_v1.0');
const PC_DIR = path.join(RAW_DIR, 'Pixel Crawler - Free Pack');
const NA_DIR = path.join(RAW_DIR, 'Ninja Adventure - Asset Pack');
const KENNEY_AUDIO = path.join(RAW_DIR, 'kenney_rpg_audio', 'Audio');

const PNG_8BIT = { palette: true, quality: 85, compressionLevel: 9 };
const CHARCOAL_BG = { r: 20, g: 24, b: 28, alpha: 1 };
const FORCE_SHEETS = process.argv.includes('--all');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function removeIfExists(filePath) {
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

function findByStem(dir, stem) {
  const entries = fs.readdirSync(dir);
  const exts = ['.png', '.webp', '.jpg', '.jpeg'];
  for (const ext of exts) {
    const match = entries.find((f) => f.toLowerCase() === `${stem.toLowerCase()}${ext}`);
    if (match) return path.join(dir, match);
  }
  throw new Error(`Missing raw asset for stem "${stem}" in ${dir}`);
}

async function slice3x2Sheet(stem, outDir, outputs) {
  const allExist = outputs.every((o) => fs.existsSync(path.join(outDir, o.name)));
  if (allExist && !FORCE_SHEETS) return;

  const srcPath = findByStem(RAW_DIR, stem);
  const buf = fs.readFileSync(srcPath);
  const meta = await sharp(buf).metadata();
  const w = meta.width;
  const h = meta.height;
  if (!w || !h) throw new Error(`Could not read dimensions for ${srcPath}`);

  ensureDir(outDir);
  for (let idx = 0; idx < 6; idx++) {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const left = Math.round((col * w) / 3);
    const top = Math.round((row * h) / 2);
    const right = Math.round(((col + 1) * w) / 3);
    const bottom = Math.round(((row + 1) * h) / 2);

    const { name, size } = outputs[idx];
    await sharp(buf)
      .extract({ left, top, width: right - left, height: bottom - top })
      .resize(size, size, { fit: 'contain', background: CHARCOAL_BG })
      .png(PNG_8BIT)
      .toFile(path.join(outDir, name));
  }
  console.log(`Sliced ${path.basename(srcPath)} -> ${outputs.length} PNGs`);
}

async function saveCrop(srcPath, rect, outPath, modulateOpts) {
  let pipe = sharp(srcPath).extract(rect).ensureAlpha();
  if (modulateOpts) pipe = pipe.modulate(modulateOpts);
  await pipe.png(PNG_8BIT).toFile(outPath);
}

/**
 * Generates a 512x32 16-state 4-bit auto-tile strip (16 tiles of 32x32, mask = N(1)|E(2)|S(4)|W(8))
 * using real RGB pixel fills and soft organic edges.
 */
async function buildAutotile32(fill32Raw, outPath, rimColor, highlightColor, inset = 4, isWater = false) {
  const width = 512;
  const height = 32;
  const out = Buffer.alloc(width * height * 4, 0);

  for (let mask = 0; mask < 16; mask++) {
    const hasN = (mask & 1) !== 0;
    const hasE = (mask & 2) !== 0;
    const hasS = (mask & 4) !== 0;
    const hasW = (mask & 8) !== 0;

    const minX = hasW ? 0 : inset;
    const maxX = hasE ? 31 : 31 - inset;
    const minY = hasN ? 0 : inset;
    const maxY = hasS ? 31 : 31 - inset;

    const inside = new Uint8Array(32 * 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        // Organic edge waviness along disconnected sides
        const wob = ((x * 7 + y * 11 + mask * 5) % 5 === 0) ? 1 : 0;
        let ok =
          x >= (hasW ? 0 : minX + wob) &&
          x <= (hasE ? 31 : maxX - wob) &&
          y >= (hasN ? 0 : minY + wob) &&
          y <= (hasS ? 31 : maxY - wob);

        if (ok && !hasN && !hasW && x - minX + (y - minY) < 4) ok = false;
        if (ok && !hasN && !hasE && maxX - x + (y - minY) < 4) ok = false;
        if (ok && !hasS && !hasW && x - minX + (maxY - y) < 4) ok = false;
        if (ok && !hasS && !hasE && maxX - x + (maxY - y) < 4) ok = false;

        inside[y * 32 + x] = ok ? 1 : 0;
      }
    }

    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (!inside[y * 32 + x]) continue;
        const isEdge =
          (y > 0 && !inside[(y - 1) * 32 + x]) ||
          (y < 31 && !inside[(y + 1) * 32 + x]) ||
          (x > 0 && !inside[y * 32 + (x - 1)]) ||
          (x < 31 && !inside[y * 32 + (x + 1)]);

        const isInnerRim =
          !isEdge &&
          ((y > 1 && !inside[(y - 2) * 32 + x]) ||
            (y < 30 && !inside[(y + 2) * 32 + x]) ||
            (x > 1 && !inside[y * 32 + (x - 2)]) ||
            (x < 30 && !inside[y * 32 + (x + 2)]));

        const dstIdx = (y * width + (mask * 32 + x)) * 4;
        if (isEdge) {
          out[dstIdx] = rimColor[0];
          out[dstIdx + 1] = rimColor[1];
          out[dstIdx + 2] = rimColor[2];
          out[dstIdx + 3] = 245;
        } else if (isWater) {
          // Deep slate-teal water with horizontal ripple glints & shoreline shadow
          const ripple = (y % 6 === 2 && ((x + y * 3 + mask) % 11 < 3));
          const darkWave = (y % 8 === 5 && ((x + mask * 2) % 7 < 2));
          if (isInnerRim) {
            out[dstIdx] = Math.max(0, fill32Raw[0] - 12);
            out[dstIdx + 1] = Math.max(0, fill32Raw[1] - 14);
            out[dstIdx + 2] = Math.max(0, fill32Raw[2] - 10);
          } else if (ripple) {
            out[dstIdx] = highlightColor[0];
            out[dstIdx + 1] = highlightColor[1];
            out[dstIdx + 2] = highlightColor[2];
          } else if (darkWave) {
            out[dstIdx] = Math.max(0, fill32Raw[0] - 8);
            out[dstIdx + 1] = Math.max(0, fill32Raw[1] - 10);
            out[dstIdx + 2] = Math.max(0, fill32Raw[2] - 8);
          } else {
            out[dstIdx] = fill32Raw[0];
            out[dstIdx + 1] = fill32Raw[1];
            out[dstIdx + 2] = fill32Raw[2];
          }
          out[dstIdx + 3] = 255;
        } else {
          const srcIdx = (y * 32 + x) * 4;
          const speck = highlightColor && ((x * 17 + y * 31 + mask * 5) % 29 === 0);
          const toneShift = isInnerRim ? -10 : 0;
          out[dstIdx] = Math.max(0, Math.min(255, (speck ? highlightColor[0] : fill32Raw[srcIdx]) + toneShift));
          out[dstIdx + 1] = Math.max(0, Math.min(255, (speck ? highlightColor[1] : fill32Raw[srcIdx + 1]) + toneShift));
          out[dstIdx + 2] = Math.max(0, Math.min(255, (speck ? highlightColor[2] : fill32Raw[srcIdx + 2]) + toneShift));
          out[dstIdx + 3] = 255;
        }
      }
    }
  }

  await sharp(out, { raw: { width, height, channels: 4 } }).png(PNG_8BIT).toFile(outPath);
}

function makePixelBuffer(width, height, drawFn) {
  const data = Buffer.alloc(width * height * 4, 0);
  const px = (x, y, hex, alpha = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
    const i = (iy * width + ix) * 4;
    data[i] = (hex >> 16) & 0xff;
    data[i + 1] = (hex >> 8) & 0xff;
    data[i + 2] = hex & 0xff;
    data[i + 3] = alpha;
  };
  const rect = (x, y, w, h, hex, alpha = 255) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) px(x + dx, y + dy, hex, alpha);
    }
  };
  drawFn({ px, rect });
  return sharp(data, { raw: { width, height, channels: 4 } }).png(PNG_8BIT);
}

async function buildTerrainAndProps() {
  const tilesDir = path.join(PUBLIC_ASSETS, 'tiles');
  ensureDir(tilesDir);

  // Remove old T-stump & 16px checkpoint 1.5 artifacts
  for (const obsolete of ['tile_roots_overlay.png', 'scatter_twig.png', 'autotile_trail.png', 'autotile_mud.png', 'autotile_river.png']) {
    removeIfExists(path.join(tilesDir, obsolete));
  }

  const grassTex = path.join(CAINOS_TEX, 'TX Tileset Grass.png');
  const stoneTex = path.join(CAINOS_TEX, 'TX Tileset Stone Ground.png');
  const plantTex = path.join(CAINOS_TEX, 'Extra', 'TX Plant with Shadow.png');
  const propsTex = path.join(CAINOS_TEX, 'Extra', 'TX Props with Shadow.png');

  // Cainos 32x32 grass variants (Z1)
  const grassRects = [
    { left: 0, top: 0, width: 32, height: 32 },
    { left: 32, top: 0, width: 32, height: 32 },
    { left: 64, top: 0, width: 32, height: 32 },
    { left: 96, top: 0, width: 32, height: 32 },
  ];
  for (let i = 0; i < grassRects.length; i++) {
    await saveCrop(grassTex, grassRects[i], path.join(tilesDir, `cainos_grass_${i}.png`), { brightness: 0.88, saturation: 0.90 });
    await saveCrop(grassTex, grassRects[i], path.join(tilesDir, `z2_grass_${i}.png`), { brightness: 0.68, saturation: 0.45, hue: 24 });
  }
  await saveCrop(grassTex, { left: 160, top: 32, width: 32, height: 32 }, path.join(tilesDir, 'cainos_flower_0.png'), { brightness: 0.88, saturation: 0.90 });
  await saveCrop(grassTex, { left: 192, top: 64, width: 32, height: 32 }, path.join(tilesDir, 'cainos_flower_1.png'), { brightness: 0.88, saturation: 0.90 });

  // Medieval cobblestones (from Szadi Exterior floor_and_deoratives center 32x32) & Z3 Ash Scar
  const decPath = path.join(SZADI_HOUSES, 'Exterrior', 'floor_and_deoratives.png');
  await saveCrop(decPath, { left: 128, top: 32, width: 32, height: 32 }, path.join(tilesDir, 'cainos_stone.png'), { brightness: 0.92, saturation: 0.88 });
  await saveCrop(stoneTex, { left: 0, top: 0, width: 32, height: 32 }, path.join(tilesDir, 'z3_ash_0.png'), { brightness: 0.42, saturation: 0.18 });
  await saveCrop(stoneTex, { left: 32, top: 0, width: 32, height: 32 }, path.join(tilesDir, 'z3_ash_1.png'), { brightness: 0.42, saturation: 0.18 });
  await saveCrop(grassTex, { left: 0, top: 0, width: 32, height: 32 }, path.join(tilesDir, 'z3_ash_2.png'), { brightness: 0.42, saturation: 0.18 });

  // Cainos trees (3 lush Z1, 2 damp Z2, 2 scorched Z3) + bushes
  const treeBoxes = [
    { left: 24, top: 14, width: 113, height: 139 },
    { left: 161, top: 17, width: 95, height: 136 },
    { left: 295, top: 31, width: 83, height: 120 },
  ];
  for (let i = 0; i < treeBoxes.length; i++) {
    await saveCrop(plantTex, treeBoxes[i], path.join(tilesDir, `tree_z1_${i}.png`), { brightness: 0.90, saturation: 0.90 });
    if (i < 2) {
      await saveCrop(plantTex, treeBoxes[i], path.join(tilesDir, `tree_z2_${i}.png`), { brightness: 0.68, saturation: 0.48, hue: 22 });
      await saveCrop(plantTex, treeBoxes[i], path.join(tilesDir, `tree_z3_${i}.png`), { brightness: 0.44, saturation: 0.22, hue: -18 });
    }
  }
  const bushBoxes = [
    { left: 156, top: 190, width: 41, height: 33 },
    { left: 216, top: 185, width: 50, height: 44 },
    { left: 346, top: 190, width: 43, height: 37 },
  ];
  for (let i = 0; i < bushBoxes.length; i++) {
    await saveCrop(plantTex, bushBoxes[i], path.join(tilesDir, `bush_${i}.png`), { brightness: 0.90, saturation: 0.90 });
  }

  // Cainos props with baked shadows
  await saveCrop(propsTex, { left: 160, top: 18, width: 39, height: 46 }, path.join(tilesDir, 'prop_crate.png'));
  await saveCrop(propsTex, { left: 96, top: 30, width: 37, height: 31 }, path.join(tilesDir, 'prop_chest.png'));
  await saveCrop(propsTex, { left: 162, top: 153, width: 31, height: 36 }, path.join(tilesDir, 'prop_barrel.png'));
  await saveCrop(propsTex, { left: 352, top: 174, width: 44, height: 77 }, path.join(tilesDir, 'prop_pillar.png'));
  await saveCrop(propsTex, { left: 348, top: 268, width: 112, height: 84 }, path.join(tilesDir, 'prop_altar.png'));
  await saveCrop(propsTex, { left: 3, top: 430, width: 60, height: 42 }, path.join(tilesDir, 'prop_boulder.png'));

  // Organic 32x32 Roots vine tangle & Spore cluster overlays (replacing T-stumps)
  await makePixelBuffer(32, 32, ({ px, rect }) => {
    const VINE_DK = 0x3b2819;
    const VINE_MD = 0x5d4129;
    const MOSS = 0x456332;
    for (let t = 0; t < 28; t++) {
      const x1 = 2 + t;
      const y1 = 10 + Math.round(Math.sin(t * 0.35) * 4);
      const y2 = 21 + Math.round(Math.cos(t * 0.3) * 4);
      rect(x1, y1, 2, 2, VINE_DK);
      px(x1, y1, VINE_MD);
      rect(x1, y2, 2, 2, VINE_DK);
      px(x1, y2, t % 4 === 0 ? MOSS : VINE_MD);
    }
    for (let t = 0; t < 24; t++) {
      const y = 4 + t;
      const x = 15 + Math.round(Math.sin(t * 0.4) * 5);
      rect(x, y, 2, 2, VINE_DK);
      px(x, y, VINE_MD);
    }
  }).toFile(path.join(tilesDir, 'roots_overlay_32.png'));

  await makePixelBuffer(32, 32, ({ px, rect }) => {
    const spots = [
      [5, 7], [12, 4], [24, 9], [8, 17], [18, 14], [26, 21], [6, 26], [16, 25], [22, 27],
    ];
    for (const [sx, sy] of spots) {
      rect(sx, sy, 2, 2, 0x72379c, 150);
      px(sx, sy, 0xb56fe8, 200);
    }
  }).toFile(path.join(tilesDir, 'spore_overlay_32.png'));

  // Seamless 32x32 splatmap swatches for ImageData compositing + keep bridge tiles
  const buildSwatch = async (outName, fillFn) => {
    const buf = Buffer.alloc(32 * 32 * 4);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const i = (y * 32 + x) * 4;
        const [r, g, b] = fillFn(x, y);
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
        buf[i + 3] = 255;
      }
    }
    await sharp(buf, { raw: { width: 32, height: 32, channels: 4 } }).png(PNG_8BIT).toFile(path.join(tilesDir, outName));
  };

  // Packed dirt expedition road swatch (warm #66513a with wheel-rut grain & tiny pebbles)
  await buildSwatch('swatch_road.png', (x, y) => {
    const n = ((x * 13 + y * 29 + (x ^ y) * 7) % 9) - 4;
    const pebble = (x * 19 + y * 37) % 41 === 0 ? 10 : 0;
    return [
      Math.max(0, Math.min(255, 102 + n * 2 + pebble)),
      Math.max(0, Math.min(255, 81 + n * 2 + pebble)),
      Math.max(0, Math.min(255, 58 + n + Math.round(pebble * 0.7))),
    ];
  });

  // Boggy Mire / Mud swatch (dark matte #383327 with damp puddle sheen)
  await buildSwatch('swatch_mud.png', (x, y) => {
    const puddle = ((x - 16) * (x - 16) + (y - 16) * (y - 16)) < 48;
    const n = ((x * 17 + y * 23) % 7) - 3;
    return [
      (puddle ? 44 : 56) + n,
      (puddle ? 48 : 50) + n,
      (puddle ? 45 : 37) + n,
    ];
  });

  // Deep slate-teal River water swatch (35, 72, 92) with crisp horizontal wave glints
  await buildSwatch('swatch_river.png', (x, y) => {
    const ripple = y % 6 === 2 && (x + y * 3) % 11 < 3;
    const darkWave = y % 8 === 5 && (x + y * 2) % 7 < 2;
    if (ripple) return [74, 124, 144];
    if (darkWave) return [26, 58, 76];
    return [35, 72, 92];
  });

  // Damp mossy riverbank / transition swatch
  await buildSwatch('swatch_river_bank.png', (x, y) => {
    const n = ((x * 11 + y * 19) % 7) - 3;
    return [62 + n, 68 + n, 44 + n];
  });

  await buildAutotile32([35, 72, 92], path.join(tilesDir, 'autotile_river_32.png'), [36, 48, 32], [79, 131, 153], 4, true);

  // Create packed-earth dirt 32x32 fill buffer cleanly
  const earthBuf = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      const n = ((x * 13 + y * 29) % 7) - 3;
      earthBuf[i] = 104 + n * 2;
      earthBuf[i + 1] = 82 + n * 2;
      earthBuf[i + 2] = 58 + n;
      earthBuf[i + 3] = 255;
    }
  }
  await buildAutotile32(earthBuf, path.join(tilesDir, 'autotile_trail_32.png'), [62, 49, 34], [128, 102, 74], 4, false);

  const mudBuf = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      const puddle = ((x - 16) * (x - 16) + (y - 16) * (y - 16)) < 36;
      const n = ((x * 19 + y * 17) % 5) - 2;
      mudBuf[i] = (puddle ? 48 : 58) + n;
      mudBuf[i + 1] = (puddle ? 52 : 52) + n;
      mudBuf[i + 2] = (puddle ? 50 : 39) + n;
      mudBuf[i + 3] = 255;
    }
  }
  await buildAutotile32(mudBuf, path.join(tilesDir, 'autotile_mud_32.png'), [35, 31, 24], [84, 96, 90], 4, false);

  // Szadi Art Village Houses, Stall, Logs, Fence, Well & Palisade
  const housesPath = path.join(SZADI_HOUSES, 'Exterrior', 'ready_to_use_houses.png');
  await saveCrop(housesPath, { left: 12, top: 0, width: 211, height: 241 }, path.join(tilesDir, 'house_granary.png'));
  await saveCrop(housesPath, { left: 230, top: 0, width: 160, height: 247 }, path.join(tilesDir, 'house_apothecary.png'));
  await saveCrop(housesPath, { left: 417, top: 0, width: 223, height: 312 }, path.join(tilesDir, 'house_hall.png'));
  await saveCrop(housesPath, { left: 1273, top: 0, width: 169, height: 252 }, path.join(tilesDir, 'house_blacksmith.png'));
  await saveCrop(housesPath, { left: 1692, top: 64, width: 132, height: 161 }, path.join(tilesDir, 'house_stables.png'));

  const wallsPath = path.join(SZADI_HOUSES, 'Exterrior', 'walls_roofs_and_other.png');
  await sharp(wallsPath)
    .extract({ left: 382, top: 61, width: 97, height: 87 })
    .ensureAlpha()
    .png(PNG_8BIT)
    .toFile(path.join(tilesDir, 'village_stall.png'));

  await saveCrop(decPath, { left: 384, top: 6, width: 64, height: 62 }, path.join(tilesDir, 'village_well.png'));
  await saveCrop(decPath, { left: 358, top: 15, width: 22, height: 34 }, path.join(tilesDir, 'village_logs.png'));
  await saveCrop(decPath, { left: 368, top: 66, width: 18, height: 55 }, path.join(tilesDir, 'gate_post.png'));

  // Low horizontal wooden village fence (64x24) matching Szadi dark oak
  await makePixelBuffer(64, 24, ({ rect }) => {
    const OUT = 0x181310;
    const SHAD = 0x000000;
    const WOOD_DK = 0x3b281c;
    const WOOD_MD = 0x573b29;
    const WOOD_LT = 0x735038;
    rect(0, 19, 64, 4, SHAD, 70);
    // Horizontal rails
    rect(0, 8, 64, 4, OUT);
    rect(0, 9, 64, 2, WOOD_MD);
    rect(0, 14, 64, 4, OUT);
    rect(0, 15, 64, 2, WOOD_DK);
    // Vertical posts
    for (const pxPos of [4, 29, 54]) {
      rect(pxPos, 3, 6, 18, OUT);
      rect(pxPos + 1, 4, 4, 16, WOOD_MD);
      rect(pxPos + 1, 4, 1, 16, WOOD_LT);
    }
  }).toFile(path.join(tilesDir, 'village_fence.png'));

  // Seamless 32x48 Wooden Palisade Wall segment matching Szadi's dark oak palette
  await makePixelBuffer(32, 48, ({ px, rect }) => {
    const OUT = 0x181310;
    const SHAD = 0x000000;
    const WOOD_DK = 0x3b281c;
    const WOOD_MD = 0x573b29;
    const WOOD_LT = 0x735038;
    const IRON = 0x454c54;

    // Ground drop shadow
    rect(0, 40, 32, 7, SHAD, 95);
    // Solid recessed inner backing behind logs so palisade blocks sightlines
    rect(0, 8, 32, 34, 0x221710);
    // 4 vertical sharpened logs (8px wide each)
    for (let log = 0; log < 4; log++) {
      const lx = log * 8;
      const tipH = (log % 2 === 0) ? 2 : 4;
      rect(lx + 1, tipH, 6, 42 - tipH, OUT);
      rect(lx + 2, tipH + 1, 4, 40 - tipH, WOOD_MD);
      rect(lx + 2, tipH + 2, 1, 38 - tipH, WOOD_LT);
      rect(lx + 5, tipH + 2, 1, 38 - tipH, WOOD_DK);
      px(lx + 3, tipH, WOOD_LT);
      px(lx + 4, tipH, WOOD_LT);
    }
    // Horizontal cross-beam & iron rivets
    rect(0, 16, 32, 5, OUT);
    rect(0, 17, 32, 3, WOOD_DK);
    rect(0, 17, 32, 1, WOOD_LT);
    rect(0, 32, 32, 5, OUT);
    rect(0, 33, 32, 3, WOOD_DK);
    rect(0, 33, 32, 1, WOOD_LT);
    for (const rx of [3, 11, 19, 27]) {
      px(rx, 18, IRON);
      px(rx, 34, IRON);
    }
  }).toFile(path.join(tilesDir, 'palisade_wall.png'));

  // 32x32 Wooden Bridge tiles (vertical crossing over east-west river, sampling Szadi plank palette)
  const plankRaw = await sharp(path.join(SZADI_HOUSES, 'Interrior', 'Floors_furnitures.png'))
    .extract({ left: 16, top: 16, width: 32, height: 32 })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const buildBridge = async (vertical, outName) => {
    const out = Buffer.from(plankRaw);
    const setPx = (x, y, hex) => {
      const i = (y * 32 + x) * 4;
      out[i] = (hex >> 16) & 0xff;
      out[i + 1] = (hex >> 8) & 0xff;
      out[i + 2] = hex & 0xff;
      out[i + 3] = 255;
    };
    const drawRail = (pos, horiz) => {
      for (let t = 0; t < 32; t++) {
        if (horiz) {
          setPx(t, pos, 0x1a1410);
          setPx(t, pos + 1, 0x735038);
          setPx(t, pos + 2, 0x4c3424);
          setPx(t, pos + 3, 0x1a1410);
        } else {
          setPx(pos, t, 0x1a1410);
          setPx(pos + 1, t, 0x735038);
          setPx(pos + 2, t, 0x4c3424);
          setPx(pos + 3, t, 0x1a1410);
        }
      }
    };
    if (vertical) {
      drawRail(0, false);
      drawRail(28, false);
      // Plank seams every 6px
      for (let y = 0; y < 32; y += 6) {
        for (let x = 4; x < 28; x++) setPx(x, y, 0x2a1d15);
      }
    } else {
      drawRail(0, true);
      drawRail(28, true);
      for (let x = 0; x < 32; x += 6) {
        for (let y = 4; y < 28; y++) setPx(x, y, 0x2a1d15);
      }
    }
    await sharp(out, { raw: { width: 32, height: 32, channels: 4 } }).png(PNG_8BIT).toFile(path.join(tilesDir, outName));
  };
  await buildBridge(true, 'bridge_v.png');
  await buildBridge(false, 'bridge_h.png');

  // Keep bonfire_sheet & lantern_post upscaled 1.5x/2x cleanly for Waystations & Gate torches
  const bonfire = path.join(PC_DIR, 'Environment', 'Structures', 'Stations', 'Bonfire', 'Bonfire_01-Sheet.png');
  const fire = path.join(PC_DIR, 'Environment', 'Structures', 'Stations', 'Bonfire', 'Fire_01-Sheet.png');
  const fireFrames = [];
  for (let i = 0; i < 4; i++) {
    const f = await sharp(fire).extract({ left: i * 32, top: 16, width: 32, height: 32 }).ensureAlpha().toBuffer();
    fireFrames.push({ input: f, left: i * 32, top: 0 });
  }
  await sharp(bonfire).ensureAlpha().composite(fireFrames).png(PNG_8BIT).toFile(path.join(tilesDir, 'bonfire_sheet.png'));

  console.log('Built 32x32 Cainos terrain/trees/props, Szadi village/palisade/bridges & continuous River auto-tiles.');
}

function hexToRgb(hex) {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

/**
 * Extracts a 256x144 (8 cols x 3 rows of 32x48: Side/Down/Up) Szadi NPC sheet,
 * remaps exact garment colors to match sheet_1_portraits, and draws subtle 4-8px gear accents.
 */
async function buildPortraitMatchedHero({ srcFile, variantIdx, outName, colorMap, accentDraw }) {
  const srcPath = path.join(SZADI_NPCS, srcFile);
  const { data, info } = await sharp(srcPath)
    .extract({ left: 0, top: variantIdx * 144, width: 256, height: 144 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgbMap = new Map();
  for (const [fromHex, toHex] of Object.entries(colorMap)) {
    rgbMap.set(fromHex.toLowerCase(), hexToRgb(toHex));
  }

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const hex = ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]).toString(16).padStart(6, '0');
    const mapped = rgbMap.get(hex);
    if (mapped) {
      data[i] = mapped[0];
      data[i + 1] = mapped[1];
      data[i + 2] = mapped[2];
    }
  }

  const px = (fx, fy, row, col, hex, alpha = 255) => {
    const gx = col * 32 + fx;
    const gy = row * 48 + fy;
    if (fx < 0 || fx >= 32 || fy < 0 || fy >= 48) return;
    const idx = (gy * info.width + gx) * 4;
    data[idx] = (hex >> 16) & 0xff;
    data[idx + 1] = (hex >> 8) & 0xff;
    data[idx + 2] = hex & 0xff;
    data[idx + 3] = alpha;
  };
  const rect = (fx, fy, w, h, row, col, hex) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) px(fx + dx, fy + dy, row, col, hex);
  };

  if (accentDraw) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 8; col++) {
        const bob = (col === 1 || col === 3 || col === 5 || col === 7) ? 1 : 0;
        accentDraw({ row, col, bob, px: (x, y, hex) => px(x, y, row, col, hex), rect: (x, y, w, h, hex) => rect(x, y, w, h, row, col, hex) });
      }
    }
  }

  await sharp(data, { raw: { width: 256, height: 144, channels: 4 } })
    .png(PNG_8BIT)
    .toFile(path.join(PUBLIC_ASSETS, 'sprites', outName));
}

async function buildSpritesAndMonsters() {
  const spritesDir = path.join(PUBLIC_ASSETS, 'sprites');
  ensureDir(spritesDir);

  // 1. Torin (Vanguard): Bearded Male1 v1 -> Iron plate (#5a636d) + Iron-rimmed Shield
  await buildPortraitMatchedHero({
    srcFile: 'Male1.png',
    variantIdx: 1,
    outName: 'hero_vanguard.png',
    colorMap: {
      '1f3942': 0x383f47,
      '2c5772': 0x4b545e,
      '3e939b': 0x67727e,
      '7ad785': 0x8d99a6,
      '2b4b4b': 0x3b424a,
    },
    accentDraw: ({ row, bob, rect }) => {
      const OUT = 0x14191d;
      const IRON = 0x76828f;
      const WOOD = 0x5c422c;
      if (row === 1) {
        // Down: kite shield on left arm
        rect(6, 25 + bob, 6, 8, OUT);
        rect(7, 26 + bob, 4, 6, WOOD);
        rect(7, 26 + bob, 4, 1, IRON);
        rect(8, 28 + bob, 2, 2, IRON);
      } else if (row === 0) {
        // Side (facing left): shield held forward
        rect(7, 25 + bob, 5, 8, OUT);
        rect(8, 26 + bob, 3, 6, IRON);
        rect(9, 27 + bob, 1, 4, WOOD);
      }
    },
  });

  // 2. Rowan (Hunter): Female2 v1 -> Moss-olive cloak (#4a5838) + Quiver & Bow
  await buildPortraitMatchedHero({
    srcFile: 'Female2.png',
    variantIdx: 1,
    outName: 'hero_hunter.png',
    colorMap: {
      '23371e': 0x2b331f,
      '315928': 0x3d492d,
      '277630': 0x4a5838,
      '2ea93d': 0x617349,
    },
    accentDraw: ({ row, bob, px, rect }) => {
      const OUT = 0x14191d;
      const BOW = 0x6f4b2c;
      const FLETCH = 0xc8bca6;
      if (row === 1) {
        // Quiver tip peeking behind right shoulder + bow edge
        rect(20, 17 + bob, 3, 5, OUT);
        px(21, 18 + bob, FLETCH);
        px(21, 20 + bob, BOW);
      } else if (row === 2) {
        // Up: visible quiver across back
        rect(14, 21 + bob, 5, 7, OUT);
        rect(15, 22 + bob, 3, 5, BOW);
        px(16, 20 + bob, FLETCH);
        px(18, 20 + bob, FLETCH);
      } else if (row === 0) {
        // Side: recurve bow arc on back
        rect(20, 21 + bob, 2, 9, BOW);
        px(19, 20 + bob, BOW);
        px(19, 30 + bob, BOW);
      }
    },
  });

  // 3. Pip (Scout): Male4 v3 -> Charcoal cloak (#3c4147) + Amber Brass Lantern
  await buildPortraitMatchedHero({
    srcFile: 'Male4.png',
    variantIdx: 3,
    outName: 'hero_scout.png',
    colorMap: {
      '393e35': 0x292d33,
      '4e5549': 0x3c4147,
      '757e6e': 0x525861,
      'a0a59c': 0x6a717c,
      '7c7e7b': 0x4d535c,
    },
    accentDraw: ({ row, bob, px, rect }) => {
      const OUT = 0x14191d;
      const BRASS = 0x9b7433;
      const GLOW = 0xffc04d;
      if (row === 1) {
        rect(7, 29 + bob, 4, 5, OUT);
        rect(8, 30 + bob, 2, 3, BRASS);
        px(8, 31 + bob, GLOW);
        px(9, 31 + bob, GLOW);
      } else if (row === 0) {
        rect(8, 28 + bob, 4, 5, OUT);
        rect(9, 29 + bob, 2, 3, BRASS);
        px(9, 30 + bob, GLOW);
      }
    },
  });

  // 4. Bramwell (Field Cook): Sturdy bearded Male1 v2 -> Soot-stained leather apron + Pitch Torch
  await buildPortraitMatchedHero({
    srcFile: 'Male1.png',
    variantIdx: 2,
    outName: 'hero_cook.png',
    colorMap: {
      'a67147': 0x6b4b34,
      '804c31': 0x523726,
      '582e21': 0x3b261c,
    },
    accentDraw: ({ row, bob, px, rect }) => {
      const OUT = 0x14191d;
      const STAFF = 0x5c3c24;
      const FLAME = 0xff8b2b;
      const CORE = 0xffe066;
      if (row === 1 || row === 0) {
        const tx = row === 1 ? 23 : 9;
        rect(tx, 21 + bob, 2, 11, OUT);
        rect(tx, 22 + bob, 2, 9, STAFF);
        rect(tx - 1, 17 + bob, 4, 5, FLAME);
        px(tx, 18 + bob, CORE);
        px(tx + 1, 19 + bob, CORE);
      }
    },
  });

  // 5. Tamsin (Tinker): Rugged Male1 v3 (with goggles) -> Oiled workshop vest (#6a5238) + Wrench
  await buildPortraitMatchedHero({
    srcFile: 'Male1.png',
    variantIdx: 3,
    outName: 'hero_tinker.png',
    colorMap: {
      '5e686e': 0x6a5238,
      '42494f': 0x4f3d29,
      '262f35': 0x382b1d,
    },
    accentDraw: ({ row, bob, rect }) => {
      const IRON = 0x8794a1;
      if (row === 1) {
        rect(22, 26 + bob, 2, 7, IRON);
        rect(21, 25 + bob, 4, 2, IRON);
      } else if (row === 0) {
        rect(9, 27 + bob, 2, 6, IRON);
      }
    },
  });

  // 6. Oona (Herbalist): Adult Female2 v2 -> Dark sage-grey hooded shawl (#545d4e) + Amber Vial
  await buildPortraitMatchedHero({
    srcFile: 'Female2.png',
    variantIdx: 2,
    outName: 'hero_herbalist.png',
    colorMap: {
      'cc9bb0': 0x5f6958,
      '9c6f7e': 0x4e5748,
      '6e515b': 0x3c4338,
      '3f6a66': 0x485242,
      '31514e': 0x394235,
      '1d3230': 0x272e24,
    },
    accentDraw: ({ row, bob, px, rect }) => {
      const GLASS = 0xd99b3c;
      const GLOW = 0xffcf6b;
      if (row === 1) {
        rect(8, 28 + bob, 3, 4, GLASS);
        px(9, 29 + bob, GLOW);
      } else if (row === 0) {
        rect(9, 28 + bob, 3, 4, GLASS);
        px(10, 29 + bob, GLOW);
      }
    },
  });

  // 4 Village NPCs (raw 32x48 blocks, 256x144 sheets)
  const npcs = [
    ['Male3.png', 0, 'npc_garrick.png'],
    ['Female2.png', 3, 'npc_maren.png'],
    ['Male2.png', 0, 'npc_alden.png'],
    ['Female1.png', 1, 'npc_serra.png'],
  ];
  for (const [file, vIdx, outName] of npcs) {
    await saveCrop(
      path.join(SZADI_NPCS, file),
      { left: 0, top: vIdx * 144, width: 256, height: 144 },
      path.join(spritesDir, outName)
    );
  }

  // Upgrade Pack Mule (2x nearest-neighbor from Ninja Adventure Donkey -> 64x32 = 2x 32x32)
  const donkeyPath = path.join(NA_DIR, 'Actor', 'Animal', 'Donkey', 'SpriteSheeGreySide.png');
  const d0 = await sharp(donkeyPath)
    .extract({ left: 0, top: 0, width: 23, height: 16 })
    .resize(32, 32, { kernel: sharp.kernel.nearest, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .modulate({ brightness: 0.82, saturation: 0.82 })
    .toBuffer();
  const d1 = await sharp(donkeyPath)
    .extract({ left: 23, top: 0, width: 23, height: 16 })
    .resize(32, 32, { kernel: sharp.kernel.nearest, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .modulate({ brightness: 0.82, saturation: 0.82 })
    .toBuffer();
  await sharp({
    create: { width: 64, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: d0, left: 0, top: 0 },
      { input: d1, left: 32, top: 0 },
    ])
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'transport_mule.png'));

  // Detailed 48x32 Medieval Wooden Cart matching Szadi's dark oak palette
  await makePixelBuffer(48, 32, ({ px, rect }) => {
    const OUT = 0x161210;
    const WOOD_DK = 0x3b271b;
    const WOOD_MD = 0x573b29;
    const WOOD_LT = 0x735038;
    const IRON = 0x454e57;
    const IRON_LT = 0x6f7c8a;
    const LANTERN = 0xe89b3c;

    // Cart body
    rect(7, 7, 31, 14, OUT);
    rect(8, 8, 29, 12, WOOD_MD);
    rect(8, 8, 29, 3, WOOD_LT);
    rect(8, 17, 29, 3, WOOD_DK);
    for (const rx of [14, 21, 28, 34]) rect(rx, 8, 2, 12, WOOD_DK);
    rect(8, 8, 3, 3, IRON);
    rect(34, 8, 3, 3, IRON);
    // Hitch shafts
    rect(37, 15, 9, 3, OUT);
    rect(37, 16, 8, 1, WOOD_LT);
    // Front lantern bracket
    rect(37, 6, 4, 6, OUT);
    rect(38, 7, 2, 4, LANTERN);
    px(38, 8, 0xffdf80);
    // Spoked wheels
    for (const wx of [11, 27]) {
      rect(wx, 19, 9, 9, OUT);
      rect(wx + 1, 20, 7, 7, IRON);
      rect(wx + 2, 21, 5, 5, WOOD_DK);
      rect(wx + 3, 22, 3, 3, WOOD_LT);
      px(wx + 4, 23, IRON_LT);
      px(wx + 1, 23, IRON_LT);
      px(wx + 7, 23, IRON_LT);
    }
  }).toFile(path.join(spritesDir, 'transport_cart.png'));

  await makePixelBuffer(36, 16, ({ rect }) => {
    const OUT = 0x32373d;
    const BASE = 0xd8dce0;
    const HIGH = 0xf4f6f8;
    const SHAD = 0xb4bac2;
    rect(1, 1, 34, 14, OUT);
    rect(2, 2, 32, 12, BASE);
    rect(3, 2, 30, 4, HIGH);
    rect(2, 11, 32, 3, SHAD);
    rect(10, 2, 2, 12, SHAD);
    rect(22, 2, 2, 12, SHAD);
  }).toFile(path.join(spritesDir, 'cart_tarp.png'));

  await makePixelBuffer(24, 24, ({ rect }) => {
    const OUT = 0x161210;
    const BEDROLL = 0x8b7e6a;
    const LEATHER = 0x5c3b24;
    const LEATHER_LT = 0x7c5132;
    const BRASS = 0xe89b3c;
    rect(4, 3, 16, 5, OUT);
    rect(5, 4, 14, 3, BEDROLL);
    rect(4, 8, 16, 13, OUT);
    rect(5, 9, 14, 11, LEATHER);
    rect(5, 9, 14, 4, LEATHER_LT);
    rect(7, 14, 10, 4, LEATHER_LT);
    rect(8, 12, 2, 2, BRASS);
    rect(14, 12, 2, 2, BRASS);
  }).toFile(path.join(spritesDir, 'transport_backpack.png'));

  // 7 Regular Monsters + 1 Boss: uniform 4-frame horizontal strips, 2x nearest-neighbor upscaled & matte-desaturated
  const build4x4ColStrip = async (relPath, outName, colIdx = 0, modulateOpts = { brightness: 0.82, saturation: 0.82 }) => {
    const src = path.join(NA_DIR, relPath);
    const frames = [];
    for (let row = 0; row < 4; row++) {
      const f = await sharp(src)
        .extract({ left: colIdx * 16, top: row * 16, width: 16, height: 16 })
        .resize(32, 32, { kernel: sharp.kernel.nearest })
        .modulate(modulateOpts)
        .ensureAlpha()
        .toBuffer();
      frames.push({ input: f, left: row * 32, top: 0 });
    }
    await sharp({
      create: { width: 128, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(frames)
      .png(PNG_8BIT)
      .toFile(path.join(spritesDir, outName));
  };

  const build2FrameAnimalStrip = async (relPath, frameW, frameH, outName, modulateOpts) => {
    const src = path.join(NA_DIR, relPath);
    const f0 = await sharp(src)
      .extract({ left: 0, top: 0, width: frameW, height: frameH })
      .resize(frameW * 2, frameH * 2, { kernel: sharp.kernel.nearest })
      .modulate(modulateOpts)
      .ensureAlpha()
      .toBuffer();
    const f1 = await sharp(src)
      .extract({ left: frameW, top: 0, width: frameW, height: frameH })
      .resize(frameW * 2, frameH * 2, { kernel: sharp.kernel.nearest })
      .modulate(modulateOpts)
      .ensureAlpha()
      .toBuffer();
    const fw = frameW * 2;
    const fh = frameH * 2;
    const padX = Math.max(0, Math.floor((32 - fw) / 2));
    const padY = Math.max(0, Math.floor((32 - fh) / 2));
    const clampW = Math.min(32, fw);
    const clampH = Math.min(32, fh);
    const c0 = await sharp(f0).extract({ left: Math.max(0, Math.floor((fw - clampW) / 2)), top: Math.max(0, Math.floor((fh - clampH) / 2)), width: clampW, height: clampH }).toBuffer();
    const c1 = await sharp(f1).extract({ left: Math.max(0, Math.floor((fw - clampW) / 2)), top: Math.max(0, Math.floor((fh - clampH) / 2)), width: clampW, height: clampH }).toBuffer();
    await sharp({
      create: { width: 128, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        { input: c0, left: padX, top: padY },
        { input: c1, left: 32 + padX, top: padY },
        { input: c0, left: 64 + padX, top: padY },
        { input: c1, left: 96 + padX, top: Math.max(0, padY - 1) },
      ])
      .png(PNG_8BIT)
      .toFile(path.join(spritesDir, outName));
  };

  // Z1: Blighted Boar & Spore-Hound
  await build2FrameAnimalStrip('Actor/Animal/WildBoar/SpriteSheet.png', 17, 16, 'mob_boar.png', { brightness: 0.78, saturation: 0.76 });
  await build2FrameAnimalStrip('Actor/Animal/Hyena/SpriteSheet.png', 14, 13, 'mob_hound.png', { brightness: 0.80, saturation: 0.78, hue: 14 });
  // Z2: Puffcap Brute, Tendril Stalker, Mire Leech
  await build4x4ColStrip('Actor/Monster/Mushroom/mushroom.png', 'mob_puffcap.png', 0, { brightness: 0.80, saturation: 0.78 });
  await build4x4ColStrip('Actor/Monster/Bamboo/SpriteSheet.png', 'mob_stalker.png', 0, { brightness: 0.76, saturation: 0.72 });
  await build4x4ColStrip('Actor/Monster/Larva/Larva.png', 'mob_leech.png', 0, { brightness: 0.78, saturation: 0.74, hue: 12 });
  // Z3: Hollow Pikeman (Pixel Crawler 256x64 4-frame) & Ash-Engine Hound
  const skelPath = path.join(PC_DIR, 'Entities', 'Mobs', 'Skeleton Crew', 'Skeleton - Warrior', 'Idle', 'Idle-Sheet.png');
  if (fs.existsSync(skelPath)) {
    const m = await sharp(skelPath).metadata();
    await sharp(skelPath)
      .resize((m.width || 128) * 2, (m.height || 32) * 2, { kernel: sharp.kernel.nearest })
      .png(PNG_8BIT)
      .toFile(path.join(spritesDir, 'mob_pikeman.png'));
  }
  await build2FrameAnimalStrip('Actor/Animal/Hyena/SpriteSheetBrown.png', 14, 13, 'mob_ash_hound.png', { brightness: 0.64, saturation: 0.45 });

  // Boss: The Leaking Colossus (50x50 4 frames centered on 64x64, 2x upscaled -> 512x128)
  const bossSrc = path.join(NA_DIR, 'Actor', 'Boss', 'DemonCyclop', 'Idle.png');
  const bossFrames = [];
  for (let i = 0; i < 4; i++) {
    const f = await sharp(bossSrc)
      .extract({ left: i * 50, top: 0, width: 50, height: 50 })
      .resize(100, 100, { kernel: sharp.kernel.nearest })
      .modulate({ brightness: 0.76, saturation: 0.78, hue: -8 })
      .ensureAlpha()
      .toBuffer();
    bossFrames.push({ input: f, left: i * 128 + 14, top: 14 });
  }
  await sharp({
    create: { width: 512, height: 128, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(bossFrames)
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'mob_boss.png'));

  console.log('Generated 6 portrait-matched Szadi crew sheets, 4 NPCs, 32px transports, and 7+1 monsters.');
}

function copyAudioAssets() {
  const audioDir = path.join(PUBLIC_ASSETS, 'audio');
  ensureDir(audioDir);

  // Remove obsolete .wav and legacy SFX names so dist/ only ships compressed OGG audio (< 2.5 MB)
  for (const obsolete of ['sfx_click.wav', 'sfx_step.wav', 'sfx_step.ogg', 'sfx_cart.ogg', 'sfx_click.ogg']) {
    removeIfExists(path.join(audioDir, obsolete));
  }

  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Musics', '26 - Lost Village.ogg'), path.join(audioDir, 'bgm_village.ogg'));
  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Musics', '14 - Curse.ogg'), path.join(audioDir, 'bgm_forest.ogg'));

  if (!fs.existsSync(KENNEY_AUDIO)) {
    throw new Error(`Missing Kenney RPG Audio directory at ${KENNEY_AUDIO}`);
  }
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep00.ogg'), path.join(audioDir, 'footstep_grass.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep02.ogg'), path.join(audioDir, 'footstep_wood.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep05.ogg'), path.join(audioDir, 'footstep_mud.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'creak1.ogg'), path.join(audioDir, 'cart_creak.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'bookFlip1.ogg'), path.join(audioDir, 'ui_click.ogg'));

  let totalBytes = 0;
  for (const f of fs.readdirSync(audioDir)) {
    if (f.endsWith('.ogg')) totalBytes += fs.statSync(path.join(audioDir, f)).size;
  }
  console.log(`Exported OGG-only audio to public/assets/audio/ (total ${(totalBytes / 1024).toFixed(0)} KB).`);
}

async function main() {
  await slice3x2Sheet('sheet_1_portraits', path.join(PUBLIC_ASSETS, 'portraits'), [
    { name: 'vanguard.png', size: 256 },
    { name: 'hunter.png', size: 256 },
    { name: 'scout.png', size: 256 },
    { name: 'cook.png', size: 256 },
    { name: 'tinker.png', size: 256 },
    { name: 'herbalist.png', size: 256 },
  ]);

  const iconsDir = path.join(PUBLIC_ASSETS, 'icons');
  await slice3x2Sheet('sheet_2_supplies', iconsDir, [
    { name: 'dry_rations.png', size: 64 },
    { name: 'clean_meat.png', size: 64 },
    { name: 'hot_stew.png', size: 64 },
    { name: 'clean_waterskin.png', size: 64 },
    { name: 'mule_fodder.png', size: 64 },
    { name: 'spoiled_ration.png', size: 64 },
  ]);
  await slice3x2Sheet('sheet_3_meds_tools', iconsDir, [
    { name: 'field_bandage.png', size: 64 },
    { name: 'herbal_antidote.png', size: 64 },
    { name: 'bitterleaf_tonic.png', size: 64 },
    { name: 'wild_herbs.png', size: 64 },
    { name: 'pickaxe_hatchet.png', size: 64 },
    { name: 'filter_kettle.png', size: 64 },
  ]);
  await slice3x2Sheet('sheet_4_loot_core', iconsDir, [
    { name: 'repair_kit.png', size: 64 },
    { name: 'monster_parts_z1.png', size: 64 },
    { name: 'monster_parts_z23.png', size: 64 },
    { name: 'clean_timber.png', size: 64 },
    { name: 'raw_blight_crystal.png', size: 64 },
    { name: 'blight_core_2x2.png', size: 128 },
  ]);
  await slice3x2Sheet('sheet_5_war_relics', iconsDir, [
    { name: 'relic_breaching_maul.png', size: 64 },
    { name: 'relic_borderland_crossbow.png', size: 64 },
    { name: 'relic_alchemist_censer.png', size: 64 },
    { name: 'relic_outrider_brigandine.png', size: 64 },
    { name: 'relic_sunfire_halberd.png', size: 64 },
    { name: 'relic_siege_plate.png', size: 64 },
  ]);
  await slice3x2Sheet('sheet_6_relics_gear', iconsDir, [
    { name: 'relic_lead_coat.png', size: 64 },
    { name: 'relic_bandolier.png', size: 64 },
    { name: 'gear_iron_weapon.png', size: 64 },
    { name: 'gear_iron_armor.png', size: 64 },
    { name: 'gear_blight_weapon.png', size: 64 },
    { name: 'gear_blight_armor.png', size: 64 },
  ]);

  await buildTerrainAndProps();
  await buildSpritesAndMonsters();
  copyAudioAssets();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
