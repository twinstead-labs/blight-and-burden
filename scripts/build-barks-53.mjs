import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_BARKS = path.join(ROOT, 'raw_assets', 'remaster_51', 'barks_53', 'audio');
const OUT_BARKS = path.join(ROOT, 'public', 'assets', 'audio', 'barks');

const EXPECTED_BARK_FILES = [
  'bark_cook_dusk.mp3',
  'bark_cook_enemy.mp3',
  'bark_cook_gate.mp3',
  'bark_cook_hungry.mp3',
  'bark_cook_waystation.mp3',
  'bark_herbalist_crater.mp3',
  'bark_herbalist_dusk.mp3',
  'bark_herbalist_homeward.mp3',
  'bark_herbalist_wounded.mp3',
  'bark_herbalist_zone2.mp3',
  'bark_hunter_crater.mp3',
  'bark_hunter_enemy.mp3',
  'bark_hunter_night.mp3',
  'bark_hunter_poi.mp3',
  'bark_hunter_zone2.mp3',
  'bark_scout_dawn.mp3',
  'bark_scout_enemy.mp3',
  'bark_scout_loot.mp3',
  'bark_scout_ruins.mp3',
  'bark_tinker_bridge.mp3',
  'bark_tinker_enemy.mp3',
  'bark_tinker_gatekeeper.mp3',
  'bark_tinker_zone3.mp3',
  'bark_vanguard_dawn.mp3',
  'bark_vanguard_gate.mp3',
  'bark_vanguard_gatekeeper.mp3',
  'bark_vanguard_homeward.mp3',
  'bark_vanguard_zone3.mp3',
];

async function run() {
  await mkdir(OUT_BARKS, { recursive: true });
  const entries = (await readdir(SRC_BARKS)).filter((f) => f.toLowerCase().endsWith('.mp3'));
  console.log(`Source bark files: ${entries.length}`);

  let totalBytes = 0;
  for (const filename of EXPECTED_BARK_FILES) {
    const inPath = path.join(SRC_BARKS, filename);
    const outPath = path.join(OUT_BARKS, filename);
    await copyFile(inPath, outPath);
    const info = await stat(outPath);
    if (info.size <= 0) {
      throw new Error(`Empty bark MP3 output: ${outPath}`);
    }
    totalBytes += info.size;
  }

  console.log(
    `Copied ${EXPECTED_BARK_FILES.length} bark MP3s (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) -> public/assets/audio/barks/`
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
