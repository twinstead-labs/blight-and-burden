import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'raw_assets');
const PUBLIC_ASSETS = path.join(ROOT, 'public', 'assets');
const PC_DIR = path.join(RAW_DIR, 'Pixel Crawler - Free Pack');
const NA_DIR = path.join(RAW_DIR, 'Ninja Adventure - Asset Pack');

const PNG_8BIT = { palette: true, quality: 85, compressionLevel: 9 };
const CHARCOAL_BG = { r: 20, g: 24, b: 28, alpha: 1 };

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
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

function countFilesRecursive(dir, exts) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full, exts);
    else if (!exts || exts.some((e) => entry.name.toLowerCase().endsWith(e))) count++;
  }
  return count;
}

function logInventory() {
  console.log('=== RAW ASSET PACK INVENTORY ===');
  console.log(
    `Pixel Crawler: ${countFilesRecursive(PC_DIR, ['.png'])} PNGs (Tilesets, Trees, Vegetation, Rocks, Bonfire, Buildings, NPCs/Heroes, Mobs)`
  );
  console.log(
    `Ninja Adventure: ${countFilesRecursive(NA_DIR, ['.png'])} PNGs, ${countFilesRecursive(NA_DIR, ['.ogg'])} OGGs, ${countFilesRecursive(NA_DIR, ['.wav'])} WAVs, ${countFilesRecursive(NA_DIR, ['.ttf'])} TTF`
  );
  const sheets = fs.readdirSync(RAW_DIR).filter((f) => f.startsWith('sheet_'));
  console.log(`AI Sprite Sheets detected: ${sheets.join(', ')}`);
}

async function slice3x2Sheet(stem, outDir, outputs) {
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
    const cellW = right - left;
    const cellH = bottom - top;

    const { name, size } = outputs[idx];
    const outPath = path.join(outDir, name);

    // Keep uniform #14181c charcoal background 100% intact (NO flood-fill / chroma-key)
    await sharp(buf)
      .extract({ left, top, width: cellW, height: cellH })
      .resize(size, size, { fit: 'contain', background: CHARCOAL_BG })
      .png(PNG_8BIT)
      .toFile(outPath);
  }
  console.log(`Sliced ${path.basename(srcPath)} (${w}x${h}) -> ${outputs.length} PNGs in ${path.relative(ROOT, outDir)}`);
}

async function normalizeProloguePanels() {
  const dir = path.join(PUBLIC_ASSETS, 'prologue');
  ensureDir(dir);
  for (let i = 1; i <= 4; i++) {
    const stem = `panel_${i}`;
    const srcPath = findByStem(dir, stem);
    const buf = fs.readFileSync(srcPath);
    const outPath = path.join(dir, `${stem}.png`);

    await sharp(buf)
      .resize(960, 540, { fit: 'cover', position: 'centre' })
      .png(PNG_8BIT)
      .toFile(outPath);

    // Clean up non-png duplicates if original had .jpg/.jpeg/.webp
    if (path.resolve(srcPath) !== path.resolve(outPath)) {
      fs.unlinkSync(srcPath);
    }
  }
  console.log('Normalized prologue panels 1..4 to 960x540 8-bit PNG');
}

async function saveTile(srcPath, rect, outName, modulateOpts, outDir = path.join(PUBLIC_ASSETS, 'tiles')) {
  ensureDir(outDir);
  let pipeline = sharp(srcPath).extract(rect).ensureAlpha();
  if (modulateOpts) pipeline = pipeline.modulate(modulateOpts);
  await pipeline.png(PNG_8BIT).toFile(path.join(outDir, outName));
}

async function buildTiles() {
  const tilesDir = path.join(PUBLIC_ASSETS, 'tiles');
  ensureDir(tilesDir);

  const floors = path.join(PC_DIR, 'Environment', 'Tilesets', 'Floors_Tiles.png');
  const water = path.join(PC_DIR, 'Environment', 'Tilesets', 'Water_tiles.png');
  const trees = path.join(PC_DIR, 'Environment', 'Props', 'Static', 'Trees', 'Model_01', 'Size_03.png');
  const veg = path.join(PC_DIR, 'Environment', 'Props', 'Static', 'Vegetation.png');
  const rocks = path.join(PC_DIR, 'Environment', 'Props', 'Static', 'Rocks.png');
  const bonfire = path.join(PC_DIR, 'Environment', 'Structures', 'Stations', 'Bonfire', 'Bonfire_01-Sheet.png');
  const fire = path.join(PC_DIR, 'Environment', 'Structures', 'Stations', 'Bonfire', 'Fire_01-Sheet.png');
  const naCamp = path.join(NA_DIR, 'Backgrounds', 'Tilesets', 'tileset_camp.png');

  // Core Pixel Crawler 16x16 orthogonal tiles (strictly no isometric diamonds)
  await saveTile(floors, { left: 32, top: 160, width: 16, height: 16 }, 'tile_forest.png', { brightness: 0.86, saturation: 0.88 });
  await saveTile(floors, { left: 192, top: 160, width: 16, height: 16 }, 'tile_trail.png', { brightness: 0.90, saturation: 0.86 });
  await saveTile(floors, { left: 112, top: 160, width: 16, height: 16 }, 'tile_stone.png', { brightness: 0.86, saturation: 0.90 });
  await saveTile(floors, { left: 272, top: 32, width: 16, height: 16 }, 'tile_wall.png', { brightness: 0.82, saturation: 0.85 });
  await saveTile(floors, { left: 192, top: 176, width: 16, height: 16 }, 'tile_mire.png', { brightness: 0.62, saturation: 0.65, hue: 22 });
  await saveTile(floors, { left: 48, top: 160, width: 16, height: 16 }, 'tile_spore.png', { brightness: 0.60, saturation: 0.50, hue: 40 });
  await saveTile(floors, { left: 128, top: 160, width: 16, height: 16 }, 'tile_ash.png', { brightness: 0.45, saturation: 0.25 });
  await saveTile(water, { left: 32, top: 128, width: 16, height: 16 }, 'tile_river.png', { brightness: 0.78, saturation: 0.75 });

  // Narrow Roots: forest base + knotted wooden root strands from Vegetation.png
  const rootBase = await sharp(floors)
    .extract({ left: 16, top: 160, width: 16, height: 16 })
    .modulate({ brightness: 0.74, saturation: 0.78 })
    .ensureAlpha()
    .toBuffer();
  const rootOverlay = await sharp(veg)
    .extract({ left: 176, top: 320, width: 16, height: 16 })
    .modulate({ brightness: 0.90, saturation: 0.85 })
    .ensureAlpha()
    .toBuffer();
  await sharp(rootBase)
    .composite([{ input: rootOverlay, left: 0, top: 0 }])
    .png(PNG_8BIT)
    .toFile(path.join(tilesDir, 'tile_roots.png'));

  // Props (Pixel Crawler primary)
  await saveTile(trees, { left: 0, top: 0, width: 48, height: 96 }, 'tree_mossy.png', { brightness: 0.86, saturation: 0.88 });
  await saveTile(trees, { left: 48, top: 0, width: 48, height: 96 }, 'tree_autumn.png', { brightness: 0.82, saturation: 0.82 });
  await saveTile(trees, { left: 96, top: 0, width: 48, height: 96 }, 'tree_dead.png', { brightness: 0.80, saturation: 0.75 });
  await saveTile(veg, { left: 0, top: 0, width: 32, height: 32 }, 'bush_forest.png', { brightness: 0.86, saturation: 0.85 });
  await saveTile(rocks, { left: 128, top: 16, width: 32, height: 32 }, 'rock_boulder.png', { brightness: 0.86, saturation: 0.88 });
  await saveTile(rocks, { left: 144, top: 272, width: 16, height: 32 }, 'crystal_blight.png', { brightness: 0.95, saturation: 1.0, hue: 75 });
  await saveTile(veg, { left: 16, top: 352, width: 16, height: 16 }, 'mushroom_glow.png', { brightness: 1.05, saturation: 0.95 });

  // Bonfire 4-frame 128x32 sheet (composite Pixel Crawler pit + flames)
  const fireFrames = [];
  for (let i = 0; i < 4; i++) {
    const f = await sharp(fire)
      .extract({ left: i * 32, top: 16, width: 32, height: 32 })
      .ensureAlpha()
      .toBuffer();
    fireFrames.push({ input: f, left: i * 32, top: 0 });
  }
  await sharp(bonfire).ensureAlpha().composite(fireFrames).png(PNG_8BIT).toFile(path.join(tilesDir, 'bonfire_sheet.png'));

  // Gap fills from Ninja Adventure (desaturated & darkened ~18% for Pixel Crawler palette harmony)
  await saveTile(naCamp, { left: 96, top: 80, width: 16, height: 32 }, 'lantern_post.png', { brightness: 0.82, saturation: 0.82 });
  await saveTile(naCamp, { left: 64, top: 80, width: 16, height: 16 }, 'salvage_crate.png', { brightness: 0.82, saturation: 0.82 });

  console.log('Extracted & normalized 16x16 orthogonal tiles & props into public/assets/tiles/');
}

async function extract4FrameCentered(srcPath, destPath, modulateOpts) {
  const frames = [];
  for (let i = 0; i < 4; i++) {
    let f = sharp(srcPath).extract({ left: i * 64 + 16, top: 17, width: 32, height: 32 }).ensureAlpha();
    if (modulateOpts) f = f.modulate(modulateOpts);
    frames.push({ input: await f.toBuffer(), left: i * 32, top: 0 });
  }
  await sharp({
    create: { width: 128, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(frames)
    .png(PNG_8BIT)
    .toFile(destPath);
}

function makePixelBuffer(width, height, drawFn) {
  const data = Buffer.alloc(width * height * 4, 0);
  const px = (x, y, hex, alpha = 255) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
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

async function buildSprites() {
  const spritesDir = path.join(PUBLIC_ASSETS, 'sprites');
  ensureDir(spritesDir);

  const npcsDir = path.join(PC_DIR, 'Entities', "Npc's");
  await sharp(path.join(npcsDir, 'Knight', 'Idle', 'Idle-Sheet.png'))
    .modulate({ brightness: 0.92, saturation: 0.88 })
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'hero_vanguard.png'));

  await sharp(path.join(npcsDir, 'Rogue', 'Idle', 'Idle-Sheet.png'))
    .modulate({ brightness: 0.92, saturation: 0.92 })
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'hero_hunter.png'));

  await sharp(path.join(npcsDir, 'Rogue', 'Idle', 'Idle-Sheet.png'))
    .modulate({ brightness: 0.80, saturation: 0.35 })
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'hero_scout.png'));

  await extract4FrameCentered(
    path.join(npcsDir, 'Citizen_F', 'Tavern_A', 'Idle', 'Idle_Side-Sheet.png'),
    path.join(spritesDir, 'hero_cook.png'),
    { brightness: 0.94, saturation: 0.90 }
  );

  await extract4FrameCentered(
    path.join(npcsDir, 'Citizen_F', 'Peasant_A', 'Idle', 'Idle-Sheet.png'),
    path.join(spritesDir, 'hero_tinker.png'),
    { brightness: 0.94, saturation: 0.90 }
  );

  await sharp(path.join(npcsDir, 'Wizzard', 'Idle', 'Idle-Sheet.png'))
    .modulate({ brightness: 0.88, saturation: 0.65, hue: -115 })
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'hero_herbalist.png'));

  // Pack Mule from Ninja Adventure Donkey (desaturated/darkened ~18%, normalized into 2x 24x16 frames)
  const donkeyPath = path.join(NA_DIR, 'Actor', 'Animal', 'Donkey', 'SpriteSheeGreySide.png');
  const d0 = await sharp(donkeyPath).extract({ left: 0, top: 0, width: 23, height: 16 }).modulate({ brightness: 0.82, saturation: 0.82 }).toBuffer();
  const d1 = await sharp(donkeyPath).extract({ left: 23, top: 0, width: 23, height: 16 }).modulate({ brightness: 0.82, saturation: 0.82 }).toBuffer();
  await sharp({
    create: { width: 48, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: d0, left: 0, top: 0 },
      { input: d1, left: 24, top: 0 },
    ])
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'transport_mule.png'));

  // Procedural palette-matched Wooden Expedition Cart (32x20)
  await makePixelBuffer(32, 20, ({ px, rect }) => {
    const OUT = 0x14181c;
    const WOOD_DK = 0x4b3322;
    const WOOD_MD = 0x6f4a2e;
    const WOOD_LT = 0x91633d;
    const IRON = 0x4b545c;
    const IRON_LT = 0x76828d;
    const LANTERN = 0xe89b3c;

    // Cart bed & slats
    rect(5, 4, 21, 10, OUT);
    rect(6, 5, 19, 8, WOOD_MD);
    rect(6, 5, 19, 2, WOOD_LT);
    rect(6, 11, 19, 2, WOOD_DK);
    // Vertical plank ribs
    for (const rx of [10, 15, 20]) {
      rect(rx, 5, 1, 8, WOOD_DK);
    }
    // Iron corner brackets
    rect(6, 5, 2, 2, IRON);
    rect(23, 5, 2, 2, IRON);
    // Pull shafts (right side)
    rect(25, 10, 6, 2, OUT);
    rect(25, 10, 5, 1, WOOD_LT);
    // Front lantern bracket
    rect(25, 4, 3, 4, OUT);
    px(26, 5, LANTERN);
    px(26, 6, LANTERN);
    // Two spoked wooden/iron wheels
    for (const wx of [8, 19]) {
      rect(wx, 12, 6, 6, OUT);
      rect(wx + 1, 13, 4, 4, IRON);
      rect(wx + 2, 14, 2, 2, WOOD_LT);
      px(wx + 1, 13, IRON_LT);
      px(wx + 4, 13, IRON_LT);
    }
  }).toFile(path.join(spritesDir, 'transport_cart.png'));

  // Procedural palette-matched Backpack (16x16)
  await makePixelBuffer(16, 16, ({ px, rect }) => {
    const OUT = 0x14181c;
    const BEDROLL = 0x8b7e6a;
    const LEATHER = 0x6b472b;
    const LEATHER_LT = 0x8c5e3a;
    const BRASS = 0xd99b3c;
    rect(3, 2, 10, 3, OUT);
    rect(4, 3, 8, 1, BEDROLL);
    rect(3, 5, 10, 9, OUT);
    rect(4, 6, 8, 7, LEATHER);
    rect(4, 6, 8, 3, LEATHER_LT);
    rect(5, 10, 6, 3, LEATHER_LT);
    px(6, 9, BRASS);
    px(9, 9, BRASS);
  }).toFile(path.join(spritesDir, 'transport_backpack.png'));

  // Neutral Tint-Ready Assets (.setTint())
  await sharp(path.join(NA_DIR, 'Backgrounds', 'Animated', 'Flag', 'FlagWhite16x16.png'))
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'banner_flag.png'));

  await makePixelBuffer(24, 12, ({ rect }) => {
    const OUT = 0x3b4046;
    const BASE = 0xd8dce0;
    const HIGH = 0xf4f6f8;
    const SHAD = 0xb6bcc2;
    rect(1, 1, 22, 10, OUT);
    rect(2, 2, 20, 8, BASE);
    rect(3, 2, 18, 3, HIGH);
    rect(2, 8, 20, 2, SHAD);
    rect(7, 2, 1, 8, SHAD);
    rect(15, 2, 1, 8, SHAD);
  }).toFile(path.join(spritesDir, 'cart_tarp.png'));

  await sharp(path.join(NA_DIR, 'Backgrounds', 'Tilesets', 'tileset_camp.png'))
    .extract({ left: 64, top: 0, width: 48, height: 48 })
    .resize(32, 32, { kernel: sharp.kernel.nearest })
    .greyscale()
    .linear(1.25, 25)
    .png(PNG_8BIT)
    .toFile(path.join(spritesDir, 'camp_tent.png'));

  console.log('Normalized hero sheets, Mule, procedural Cart/Backpack & tint-ready sprites into public/assets/sprites/');
}

function copyFontsAndAudio() {
  const fontsDir = path.join(PUBLIC_ASSETS, 'fonts');
  const audioDir = path.join(PUBLIC_ASSETS, 'audio');
  ensureDir(fontsDir);
  ensureDir(audioDir);

  fs.copyFileSync(path.join(NA_DIR, 'Ui', 'Font', 'NormalFont.ttf'), path.join(fontsDir, 'NormalFont.ttf'));
  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Musics', '26 - Lost Village.ogg'), path.join(audioDir, 'bgm_village.ogg'));
  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Musics', '14 - Curse.ogg'), path.join(audioDir, 'bgm_forest.ogg'));
  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Sounds', 'Menu', 'Accept4.wav'), path.join(audioDir, 'sfx_click.wav'));
  fs.copyFileSync(path.join(NA_DIR, 'Audio', 'Sounds', 'Hit & Impact', 'Hit9.wav'), path.join(audioDir, 'sfx_step.wav'));

  console.log('Copied local font and compressed OGG/WAV audio into public/assets/fonts & public/assets/audio');
}

async function main() {
  logInventory();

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

  await normalizeProloguePanels();
  await buildTiles();
  await buildSprites();
  copyFontsAndAudio();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
