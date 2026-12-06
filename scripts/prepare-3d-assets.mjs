import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune, quantize, resample, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = process.cwd();
const RAW_3D = path.join(ROOT, 'raw_assets', '3D');
const RAW_MUSIC = path.join(ROOT, 'raw_assets', 'rpg_music');
const KENNEY_AUDIO = path.join(ROOT, 'raw_assets', 'kenney_rpg_audio', 'Audio');
const PUBLIC_MODELS = path.join(ROOT, 'public', 'assets', 'models');
const PUBLIC_AUDIO = path.join(ROOT, 'public', 'assets', 'audio');

const io = new NodeIO();

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ensureDir(dir);
}

async function capDocTextures(doc, maxDim = 256) {
  for (const tex of doc.getRoot().listTextures()) {
    const imgBytes = tex.getImage();
    if (!imgBytes || imgBytes.length === 0) continue;
    try {
      const meta = await sharp(Buffer.from(imgBytes)).metadata();
      const needsResize = (meta.width || 0) > maxDim || (meta.height || 0) > maxDim;
      if (needsResize || imgBytes.length > 24 * 1024) {
        let pipe = sharp(Buffer.from(imgBytes));
        if (needsResize) pipe = pipe.resize(maxDim, maxDim, { fit: 'inside' });
        const compressed = await pipe.png({ palette: true, quality: 85, compressionLevel: 9 }).toBuffer();
        if (compressed.length < imgBytes.length) {
          tex.setImage(new Uint8Array(compressed));
          tex.setMimeType('image/png');
        }
      }
    } catch {
      // Non-raster or unsupported image buffer — leave untouched
    }
  }
}

async function packAndOptimizeGlb(srcPath, dstPath, opts = {}) {
  const {
    keepAnims = null,
    stripMeshes = false,
    maxTexDim = 256,
    useQuantize = true,
    useResample = false,
    simplifyRatio = 0,
  } = opts;

  ensureDir(path.dirname(dstPath));
  const doc = await io.read(srcPath);

  if (stripMeshes) {
    for (const node of doc.getRoot().listNodes()) {
      node.setMesh(null);
      node.setSkin(null);
    }
    for (const skin of doc.getRoot().listSkins()) {
      skin.dispose();
    }
  }

  if (keepAnims) {
    for (const anim of doc.getRoot().listAnimations()) {
      if (!keepAnims.has(anim.getName())) {
        for (const ch of anim.listChannels()) ch.dispose();
        for (const sm of anim.listSamplers()) sm.dispose();
        anim.dispose();
      }
    }
  }

  await capDocTextures(doc, maxTexDim);

  const transforms = [dedup(), prune({ keepLeaves: stripMeshes })];
  if (useResample) transforms.push(resample());
  if (!stripMeshes) transforms.push(weld());
  if (simplifyRatio > 0 && simplifyRatio < 1) {
    await MeshoptSimplifier.ready;
    transforms.push(simplify({ simplifier: MeshoptSimplifier, ratio: simplifyRatio, error: 0.025 }));
  }
  if (useQuantize) {
    transforms.push(quantize());
  }
  await doc.transform(...transforms);
  await io.write(dstPath, doc);
}

function resolveFfmpeg() {
  try {
    const out = execFileSync('where.exe', ['ffmpeg'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
    if (out && fs.existsSync(out)) return out;
  } catch {
    // Fallback check below
  }
  const wingetBase = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetBase)) {
    const stack = [wingetBase];
    while (stack.length) {
      const cur = stack.pop();
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.name.toLowerCase() === 'ffmpeg.exe') return p;
      }
    }
  }
  throw new Error('ffmpeg.exe not found on PATH or WinGet packages');
}

function walkBytes(dir) {
  let total = 0;
  let files = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const sub = walkBytes(p);
      total += sub.total;
      files += sub.files;
    } else {
      total += fs.statSync(p).size;
      files++;
    }
  }
  return { total, files };
}

async function prepareModels() {
  cleanDir(PUBLIC_MODELS);

  // 1. Characters (KayKit Adventurers 2.0)
  const charSrc = path.join(RAW_3D, 'KayKit_Adventurers_2.0_FREE', 'KayKit_Adventurers_2.0_FREE', 'Characters', 'gltf');
  const charDst = path.join(PUBLIC_MODELS, 'characters');
  for (const name of ['Knight.glb', 'Ranger.glb', 'Rogue_Hooded.glb', 'Barbarian.glb', 'Mage.glb']) {
    await packAndOptimizeGlb(path.join(charSrc, name), path.join(charDst, name), { maxTexDim: 512 });
  }

  // 2. Shared KayKit Rig Animations (Rig_Medium_General + Rig_Medium_MovementBasic)
  const animSrc = path.join(RAW_3D, 'KayKit_Character_Animations_1.1', 'KayKit_Character_Animations_1.1', 'Animations', 'gltf', 'Rig_Medium');
  const animDst = path.join(PUBLIC_MODELS, 'anims');
  await packAndOptimizeGlb(path.join(animSrc, 'Rig_Medium_General.glb'), path.join(animDst, 'Rig_General.glb'), {
    keepAnims: new Set(['Idle_A', 'Idle_B', 'Interact', 'Hit_A', 'Death_A']),
    stripMeshes: true,
    useQuantize: false,
  });
  await packAndOptimizeGlb(path.join(animSrc, 'Rig_Medium_MovementBasic.glb'), path.join(animDst, 'Rig_Movement.glb'), {
    keepAnims: new Set(['Walking_A', 'Walking_B', 'Running_A']),
    stripMeshes: true,
    useQuantize: false,
  });

  // 3. Enemies (KayKit Skeletons 1.1)
  const skelSrc = path.join(RAW_3D, 'KayKit_Skeletons_1.1_FREE', 'KayKit_Skeletons_1.1_FREE', 'characters', 'gltf');
  const skelDst = path.join(PUBLIC_MODELS, 'enemies');
  for (const name of ['Skeleton_Minion.glb', 'Skeleton_Warrior.glb', 'Skeleton_Mage.glb']) {
    await packAndOptimizeGlb(path.join(skelSrc, name), path.join(skelDst, name), { maxTexDim: 512 });
  }

  // 4. Animals (Quaternius Animals — STRICT WHITELIST: skip Alpaca, Husky, Shiba Inu)
  const animalSrc = path.join(RAW_3D, 'Quaternius_Animals');
  const animalDst = path.join(PUBLIC_MODELS, 'animals');
  for (const name of ['Donkey.glb', 'Wolf.glb', 'Bull.glb', 'Stag.glb', 'Fox.glb', 'Cow.glb', 'Horse.glb']) {
    const keep = name === 'Cow.glb' || name === 'Horse.glb' ? new Set(['Idle']) : new Set(['Idle', 'Walk']);
    await packAndOptimizeGlb(path.join(animalSrc, name), path.join(animalDst, name), {
      keepAnims: keep,
      maxTexDim: 256,
      useResample: true,
      simplifyRatio: 0.35,
    });
  }

  // 5. Curated Nature & Props (packed cleanly as self-contained GLBs)
  const propsDst = path.join(PUBLIC_MODELS, 'props');
  ensureDir(propsDst);

  // Kenney Nature Kit GLBs
  const knSrc = path.join(RAW_3D, 'kenney_nature-kit', 'Models', 'GLTF format');
  for (const name of [
    'tree_pineTallA.glb',
    'tree_pineRoundA.glb',
    'tree_oak.glb',
    'tree_oak_dark.glb',
    'bridge_wood.glb',
    'campfire_stones.glb',
    'tent_detailedOpen.glb',
    'log_stack.glb',
    'mushroom_redGroup.glb',
    'stump_old.glb',
  ]) {
    await packAndOptimizeGlb(path.join(knSrc, name), path.join(propsDst, name), { maxTexDim: 512 });
  }

  // KayKit GLTF props -> packed into self-contained GLBs
  const kaykitGltfMap = [
    [path.join(RAW_3D, 'KayKit_Forest_Nature_Pack_1.0_FREE', 'KayKit_Forest_Nature_Pack_1.0_FREE', 'Assets', 'gltf', 'Tree_1_A_Color1.gltf'), 'tree_forest.glb'],
    [path.join(RAW_3D, 'KayKit_Forest_Nature_Pack_1.0_FREE', 'KayKit_Forest_Nature_Pack_1.0_FREE', 'Assets', 'gltf', 'Bush_1_A_Color1.gltf'), 'bush_a.glb'],
    [path.join(RAW_3D, 'KayKit_Forest_Nature_Pack_1.0_FREE', 'KayKit_Forest_Nature_Pack_1.0_FREE', 'Assets', 'gltf', 'Rock_1_A_Color1.gltf'), 'rock_a.glb'],
    [path.join(RAW_3D, 'KayKit_HalloweenBits_1.0_FREE', 'KayKit_HalloweenBits_1.0_FREE', 'Assets', 'gltf', 'tree_dead_large.gltf'), 'tree_dead.glb'],
    [path.join(RAW_3D, 'KayKit_HalloweenBits_1.0_FREE', 'KayKit_HalloweenBits_1.0_FREE', 'Assets', 'gltf', 'lantern_standing.gltf'), 'lantern_standing.glb'],
    [path.join(RAW_3D, 'KayKit_Dungeon_Pack_1.1_FREE', 'KayKit_Dungeon_Pack_1.1_FREE', 'Assets', 'gltf', 'chest.gltf'), 'chest.glb'],
    [path.join(RAW_3D, 'KayKit_Dungeon_Pack_1.1_FREE', 'KayKit_Dungeon_Pack_1.1_FREE', 'Assets', 'gltf', 'crates_stacked.gltf'), 'crates_stacked.glb'],
    [path.join(RAW_3D, 'KayKit_Dungeon_Pack_1.1_FREE', 'KayKit_Dungeon_Pack_1.1_FREE', 'Assets', 'gltf', 'barrel_large.gltf'), 'barrel_large.glb'],
    [path.join(RAW_3D, 'KayKit_Dungeon_Pack_1.1_FREE', 'KayKit_Dungeon_Pack_1.1_FREE', 'Assets', 'gltf', 'column.gltf'), 'ruin_column.glb'],
    [path.join(RAW_3D, 'KayKit_ResourceBits_1.0_FREE', 'KayKit_ResourceBits_1.0_FREE', 'Assets', 'gltf', 'Wood_Log_Stack.gltf'), 'wood_log_stack.glb'],
    [path.join(RAW_3D, 'KayKit_RPGToolsBits_1.0_FREE', 'KayKit_RPGToolsBits_1.0_FREE', 'Assets', 'gltf', 'torch.gltf'), 'hand_torch.glb'],
    [path.join(RAW_3D, 'KayKit_RPGToolsBits_1.0_FREE', 'KayKit_RPGToolsBits_1.0_FREE', 'Assets', 'gltf', 'lantern.gltf'), 'hand_lantern.glb'],
    [path.join(RAW_3D, 'KayKit_RPGToolsBits_1.0_FREE', 'KayKit_RPGToolsBits_1.0_FREE', 'Assets', 'gltf', 'pickaxe.gltf'), 'pickaxe.glb'],
    [path.join(RAW_3D, 'KayKit_Adventurers_2.0_FREE', 'KayKit_Adventurers_2.0_FREE', 'Assets', 'gltf', 'shield_round.gltf'), 'shield_round.glb'],
    [path.join(RAW_3D, 'KayKit_Adventurers_2.0_FREE', 'KayKit_Adventurers_2.0_FREE', 'Assets', 'gltf', 'bow_withString.gltf'), 'bow_withString.glb'],
    [path.join(RAW_3D, 'KayKit_Adventurers_2.0_FREE', 'KayKit_Adventurers_2.0_FREE', 'Assets', 'gltf', 'staff.gltf'), 'staff.glb'],
  ];
  for (const [src, dstName] of kaykitGltfMap) {
    await packAndOptimizeGlb(src, path.join(propsDst, dstName), { maxTexDim: 256 });
  }

  // 6. Kenney Fantasy Town Kit (copy single shared Textures/colormap.png + modular GLBs)
  const townSrc = path.join(RAW_3D, 'kenney_fantasy-town-kit_2.0', 'Models', 'GLB format');
  const townDst = path.join(PUBLIC_MODELS, 'town');
  ensureDir(path.join(townDst, 'Textures'));
  const colormapCandidateA = path.join(townSrc, 'Textures', 'colormap.png');
  const colormapCandidateB = path.join(RAW_3D, 'kenney_fantasy-town-kit_2.0', 'Models', 'Textures', 'colormap.png');
  const colormapSrc = fs.existsSync(colormapCandidateA) ? colormapCandidateA : colormapCandidateB;
  fs.copyFileSync(colormapSrc, path.join(townDst, 'Textures', 'colormap.png'));

  const townModels = [
    'wall.glb',
    'wall-wood.glb',
    'wall-door.glb',
    'wall-window-shutters.glb',
    'wall-window-glass.glb',
    'wall-broken.glb',
    'wall-wood-broken.glb',
    'wall-arch.glb',
    'wall-arch-top.glb',
    'roof.glb',
    'roof-gable.glb',
    'roof-high-point.glb',
    'roof-corner.glb',
    'roof-flat.glb',
    'chimney.glb',
    'stall-red.glb',
    'stall-green.glb',
    'fountain-round-detail.glb',
    'fence.glb',
    'fence-broken.glb',
    'cart.glb',
    'lantern.glb',
    'banner-red.glb',
    'pillar-wood.glb',
    'balcony-wall-fence.glb',
    'planks.glb',
  ];
  for (const name of townModels) {
    fs.copyFileSync(path.join(townSrc, name), path.join(townDst, name));
  }

  const { total, files } = walkBytes(PUBLIC_MODELS);
  const mb = total / 1048576;
  console.log(`Prepared ${files} curated 3D model/texture files (${mb.toFixed(2)} MB).`);
  if (mb > 7.0) {
    throw new Error(`3D models folder exceeded 7.0 MB strict budget (${mb.toFixed(2)} MB)!`);
  }
}

function prepareAudio() {
  ensureDir(PUBLIC_AUDIO);

  // Remove any legacy WAV or cart_creak files strictly
  for (const entry of fs.readdirSync(PUBLIC_AUDIO)) {
    if (entry === '.gitkeep') continue;
    fs.unlinkSync(path.join(PUBLIC_AUDIO, entry));
  }

  const ffmpeg = resolveFfmpeg();

  // 4 Curated .ogg BGM tracks transcoded cleanly at 64k libvorbis stereo -> ~2.0-2.6 MB total
  const musicJobs = [
    [
      path.join(RAW_MUSIC, 'Free Fantasy Music Pack By TomMusic', 'OGG files', 'Loops', '5 A Safe Space LOOP TomMusic.ogg'),
      path.join(PUBLIC_AUDIO, 'bgm_village.ogg'),
    ],
    [
      path.join(RAW_MUSIC, 'Fantasy RPG Music Vol. 2', 'ogg', 'Light Ambient 1 (Loop).ogg'),
      path.join(PUBLIC_AUDIO, 'bgm_explore_z1.ogg'),
    ],
    [
      path.join(RAW_MUSIC, 'Fantasy RPG Music Vol. 2', 'ogg', 'Night Ambient 2 (Loop).ogg'),
      path.join(PUBLIC_AUDIO, 'bgm_mire_z23.ogg'),
    ],
    [
      path.join(RAW_MUSIC, 'Fantasy RPG Music Vol. 2', 'ogg', 'Action 3 (Loop).ogg'),
      path.join(PUBLIC_AUDIO, 'bgm_battle.ogg'),
    ],
  ];

  for (const [src, dst] of musicJobs) {
    if (!fs.existsSync(src)) throw new Error(`Missing BGM source: ${src}`);
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-vn', '-c:a', 'libvorbis', '-b:a', '64k', '-ac', '2', dst]);
  }

  // Kenney RPG Audio SFX (zero cart_creak!)
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep00.ogg'), path.join(PUBLIC_AUDIO, 'footstep_grass.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep01.ogg'), path.join(PUBLIC_AUDIO, 'footstep_dirt.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep02.ogg'), path.join(PUBLIC_AUDIO, 'footstep_wood.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'footstep05.ogg'), path.join(PUBLIC_AUDIO, 'footstep_mud.ogg'));
  fs.copyFileSync(path.join(KENNEY_AUDIO, 'bookFlip1.ogg'), path.join(PUBLIC_AUDIO, 'ui_click.ogg'));

  const { total, files } = walkBytes(PUBLIC_AUDIO);
  const mb = total / 1048576;
  console.log(`Prepared ${files} curated OGG audio files (${mb.toFixed(2)} MB).`);
  if (mb > 4.0) {
    throw new Error(`Audio folder exceeded 4.0 MB budget (${mb.toFixed(2)} MB)!`);
  }
}

async function main() {
  await prepareModels();
  prepareAudio();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
