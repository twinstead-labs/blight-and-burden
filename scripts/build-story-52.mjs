import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SRC_IMAGES = path.join(ROOT, 'raw_assets', 'remaster_51', 'story_52', 'images');
const SRC_AUDIO = path.join(ROOT, 'raw_assets', 'remaster_51', 'story_52', 'audio');
const OUT_IMAGES = path.join(ROOT, 'public', 'assets', 'story');
const OUT_AUDIO = path.join(ROOT, 'public', 'assets', 'audio', 'story');

const EXPECTED_IMAGE_STEMS = [
  'prologue_01',
  'prologue_02',
  'prologue_03',
  'prologue_04',
  'prologue_05',
  'prologue_06',
  'prologue_07',
  'prologue_08',
  'prologue_09',
  'epilogue_01',
  'epilogue_02',
  'epilogue_03',
  'epilogue_04',
  'epilogue_05',
  'epilogue_06',
  'epilogue_07',
  'epilogue_08',
  'epilogue_fallen',
];

const EXPECTED_AUDIO_FILES = [
  'vo_pro_01.mp3',
  'vo_pro_02.mp3',
  'vo_pro_03.mp3',
  'vo_pro_04.mp3',
  'vo_pro_05.mp3',
  'vo_pro_06.mp3',
  'vo_pro_07.mp3',
  'vo_pro_08.mp3',
  'vo_pro_09.mp3',
  'vo_epi_01.mp3',
  'vo_epi_02.mp3',
  'vo_epi_03.mp3',
  'vo_epi_04.mp3',
  'vo_epi_05.mp3',
  'vo_epi_06.mp3',
  'vo_epi_07.mp3',
  'vo_epi_08.mp3',
  'vo_epi_fallen.mp3',
];

async function run() {
  await mkdir(OUT_IMAGES, { recursive: true });
  await mkdir(OUT_AUDIO, { recursive: true });

  const srcImgEntries = await readdir(SRC_IMAGES);
  const srcAudioEntries = await readdir(SRC_AUDIO);
  console.log(`Source files: ${srcImgEntries.length} images, ${srcAudioEntries.length} audio clips`);

  let imageTotalBytes = 0;
  for (const stem of EXPECTED_IMAGE_STEMS) {
    const inPath = path.join(SRC_IMAGES, `${stem}.png`);
    const outPath = path.join(OUT_IMAGES, `${stem}.webp`);
    await sharp(inPath)
      .resize(1280, 720, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(outPath);
    const info = await stat(outPath);
    if (info.size <= 0) {
      throw new Error(`Empty WebP output: ${outPath}`);
    }
    imageTotalBytes += info.size;
  }

  let audioTotalBytes = 0;
  for (const filename of EXPECTED_AUDIO_FILES) {
    const inPath = path.join(SRC_AUDIO, filename);
    const outPath = path.join(OUT_AUDIO, filename);
    await copyFile(inPath, outPath);
    const info = await stat(outPath);
    if (info.size <= 0) {
      throw new Error(`Empty MP3 output: ${outPath}`);
    }
    audioTotalBytes += info.size;
  }

  const imgMb = (imageTotalBytes / (1024 * 1024)).toFixed(2);
  const audMb = (audioTotalBytes / (1024 * 1024)).toFixed(2);
  console.log(`Exported ${EXPECTED_IMAGE_STEMS.length} WebP images (${imgMb} MB) -> public/assets/story/`);
  console.log(`Copied ${EXPECTED_AUDIO_FILES.length} MP3 clips (${audMb} MB) -> public/assets/audio/story/`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
