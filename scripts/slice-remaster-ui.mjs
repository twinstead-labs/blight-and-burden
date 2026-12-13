import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'raw_assets', 'remaster_51', 'ui_icons');
const PORTRAITS_DIR = path.join(ROOT, 'public', 'assets', 'portraits');
const ENEMY_PORTRAITS_DIR = path.join(PORTRAITS_DIR, 'enemies');
const SKILL_ICONS_DIR = path.join(ROOT, 'public', 'assets', 'icons', 'skills');

function detectBands(lengths, count, minRunPx = 80, mergeGapPx = 6) {
  const rawSpans = [];
  let start = -1;
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i]) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      rawSpans.push([start, i - 1]);
      start = -1;
    }
  }
  if (start !== -1) rawSpans.push([start, lengths.length - 1]);

  const merged = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    if (prev && span[0] - prev[1] <= mergeGapPx) {
      prev[1] = span[1];
    } else {
      merged.push([...span]);
    }
  }

  const filtered = merged
    .filter(([a, b]) => b - a + 1 >= minRunPx)
    .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
    .slice(0, count)
    .sort((a, b) => a[0] - b[0]);

  if (filtered.length !== count) {
    throw new Error(`Expected ${count} bands, found ${filtered.length}: ${JSON.stringify(filtered)}`);
  }
  return filtered;
}

async function detectGridCells(srcPath, rows, cols, brightThreshold = 22, shavePx = 3) {
  const { data, info } = await sharp(srcPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const ch = info.channels;

  const rowActive = new Array(h).fill(false);
  for (let y = 0; y < h; y++) {
    let bright = 0;
    const rowOff = y * w * ch;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x * ch;
      if (data[idx] >= brightThreshold || data[idx + 1] >= brightThreshold || data[idx + 2] >= brightThreshold) {
        bright++;
      }
    }
    rowActive[y] = bright / w >= 0.04;
  }

  const colActive = new Array(w).fill(false);
  for (let x = 0; x < w; x++) {
    let bright = 0;
    for (let y = 0; y < h; y++) {
      const idx = (y * w + x) * ch;
      if (data[idx] >= brightThreshold || data[idx + 1] >= brightThreshold || data[idx + 2] >= brightThreshold) {
        bright++;
      }
    }
    colActive[x] = bright / h >= 0.04;
  }

  const yBands = detectBands(rowActive, rows);
  const xBands = detectBands(colActive, cols);

  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [y0, y1] = yBands[r];
      const [x0, x1] = xBands[c];
      let left = x0 + shavePx;
      let top = y0 + shavePx;
      let width = x1 - x0 + 1 - shavePx * 2;
      let height = y1 - y0 + 1 - shavePx * 2;
      const side = Math.min(width, height);
      left += Math.floor((width - side) / 2);
      top += Math.floor((height - side) / 2);
      width = side;
      height = side;
      cells.push({ row: r, col: c, extract: { left, top, width, height } });
    }
  }
  return { width: w, height: h, cells };
}

async function sliceSheet(config) {
  const srcPath = path.join(SRC_DIR, config.filename);
  const { width, height, cells } = await detectGridCells(srcPath, config.rows, config.cols);
  console.log(`[slice-remaster-ui] ${config.filename} (${width}x${height}) -> ${config.targets.length} cells`);

  for (const target of config.targets) {
    const cell = cells.find((c) => c.row === target.row && c.col === target.col);
    if (!cell) {
      throw new Error(`Missing cell (${target.row}, ${target.col}) in ${config.filename}`);
    }
    await fs.mkdir(path.dirname(target.outPath), { recursive: true });
    await sharp(srcPath)
      .extract(cell.extract)
      .resize(config.outSize, config.outSize, { kernel: sharp.kernel.lanczos3 })
      .png({ compressionLevel: 9 })
      .toFile(target.outPath);

    console.log(
      `  (${target.row},${target.col}) crop=${cell.extract.left},${cell.extract.top} ${cell.extract.width}x${cell.extract.height} -> ${path.relative(ROOT, target.outPath)}`
    );
  }
}

async function main() {
  const jobs = [
    {
      filename: 'player_portraits_sheet.png',
      rows: 2,
      cols: 3,
      outSize: 256,
      targets: [
        { row: 0, col: 0, outPath: path.join(PORTRAITS_DIR, 'vanguard.png') },
        { row: 0, col: 1, outPath: path.join(PORTRAITS_DIR, 'hunter.png') },
        { row: 0, col: 2, outPath: path.join(PORTRAITS_DIR, 'scout.png') },
        { row: 1, col: 0, outPath: path.join(PORTRAITS_DIR, 'cook.png') },
        { row: 1, col: 1, outPath: path.join(PORTRAITS_DIR, 'herbalist.png') },
        { row: 1, col: 2, outPath: path.join(PORTRAITS_DIR, 'tinker.png') },
      ],
    },
    {
      filename: 'enemy_portraits_sheet.png',
      rows: 3,
      cols: 3,
      outSize: 256,
      targets: [
        { row: 0, col: 0, outPath: path.join(ENEMY_PORTRAITS_DIR, 'wolf.png') },
        { row: 0, col: 1, outPath: path.join(ENEMY_PORTRAITS_DIR, 'thrall.png') },
        { row: 0, col: 2, outPath: path.join(ENEMY_PORTRAITS_DIR, 'risen_deserter.png') },
        { row: 1, col: 0, outPath: path.join(ENEMY_PORTRAITS_DIR, 'spore_host.png') },
        { row: 1, col: 1, outPath: path.join(ENEMY_PORTRAITS_DIR, 'mire_stalker.png') },
        { row: 1, col: 2, outPath: path.join(ENEMY_PORTRAITS_DIR, 'ash_brute.png') },
        { row: 2, col: 0, outPath: path.join(ENEMY_PORTRAITS_DIR, 'boss_maw.png') },
        { row: 2, col: 1, outPath: path.join(ENEMY_PORTRAITS_DIR, 'boss_warrok.png') },
        { row: 2, col: 2, outPath: path.join(ENEMY_PORTRAITS_DIR, 'boss_mutant.png') },
      ],
    },
    {
      filename: 'skill_icons_sheet_1.png',
      rows: 3,
      cols: 3,
      outSize: 128,
      targets: [
        { row: 0, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'torin_shield_strike.png') },
        { row: 0, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'torin_bulwark.png') },
        { row: 0, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'torin_ramming_cleave.png') },
        { row: 1, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'rowan_longbow_shot.png') },
        { row: 1, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'rowan_vital_snipe.png') },
        { row: 1, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'rowan_pinning_volley.png') },
        { row: 2, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'bram_cleaver_sweep.png') },
        { row: 2, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'bram_pitch_oil_flare.png') },
        { row: 2, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'bram_hearty_rally.png') },
      ],
    },
    {
      filename: 'skill_icons_sheet_2.png',
      rows: 3,
      cols: 3,
      outSize: 128,
      targets: [
        { row: 0, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'oona_blight_lancet.png') },
        { row: 0, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'oona_field_triage.png') },
        { row: 0, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'oona_bitterleaf_mist.png') },
        { row: 1, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'pip_quick_dirks.png') },
        { row: 1, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'pip_expose_weakness.png') },
        { row: 1, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'pip_shadow_flank.png') },
        { row: 2, col: 0, outPath: path.join(SKILL_ICONS_DIR, 'tamsin_wrench_smash.png') },
        { row: 2, col: 1, outPath: path.join(SKILL_ICONS_DIR, 'tamsin_shrapnel_trap.png') },
        { row: 2, col: 2, outPath: path.join(SKILL_ICONS_DIR, 'tamsin_breaching_charge.png') },
      ],
    },
  ];

  for (const job of jobs) {
    await sliceSheet(job);
  }
  console.log('[slice-remaster-ui] All 33 assets sliced cleanly.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
