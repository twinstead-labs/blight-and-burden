import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const OUT_DIR = path.resolve('public/assets/icons/items');
const ARTIFACT_DIR = 'C:/Users/Icmal_Secure/.gemini/antigravity/brain/64b3629f-68bc-48df-b2f1-b51e8418cacb';

async function findLatestArtifact(prefix) {
  const files = await fs.readdir(ARTIFACT_DIR);
  const hit = files.find((f) => f.startsWith(prefix) && /\.(png|jpe?g|webp)$/i.test(f));
  if (!hit) throw new Error(`Missing artifact starting with ${prefix}`);
  return path.join(ARTIFACT_DIR, hit);
}

/**
 * Flood-fill removes uniform corner background from edges only, keeping interior details intact,
 * applies soft edge alpha feathering to eliminate halo fringes, then fits into 128x128 RGBA PNG.
 */
async function normalizeToTransparent128(rawPngBuffer, outPath, { bgTol, featherTol }) {
  const { data, info } = await sharp(rawPngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const px = new Uint8Array(data);

  // Average the 4 corner 3x3 patches to get true background color
  let br = 0, bg = 0, bb = 0, bc = 0;
  for (const [cx, cy] of [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]]) {
    const idx = (cy * w + cx) * 4;
    br += px[idx];
    bg += px[idx + 1];
    bb += px[idx + 2];
    bc++;
  }
  br /= bc;
  bg /= bc;
  bb /= bc;

  const distAt = (i) => {
    const dr = px[i * 4] - br;
    const dg = px[i * 4 + 1] - bg;
    const db = px[i * 4 + 2] - bb;
    return Math.hypot(dr, dg, db);
  };

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const pushIfBg = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    if (distAt(p) <= bgTol) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(0, y);
    pushIfBg(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    px[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) pushIfBg(x - 1, y);
    if (x + 1 < w) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y + 1 < h) pushIfBg(x, y + 1);
  }

  // Soft feathering on pixels adjacent to removed background (removes dark/white fringes)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (visited[p]) continue;
      const nearBg = visited[p - 1] || visited[p + 1] || visited[p - w] || visited[p + w];
      if (!nearBg) continue;
      const d = distAt(p);
      if (d < featherTol) {
        const a = Math.max(0, Math.min(255, Math.round(((d - bgTol * 0.6) / (featherTol - bgTol * 0.6)) * 255)));
        px[p * 4 + 3] = Math.min(px[p * 4 + 3], a);
      }
    }
  }

  // Tight crop bounds on alpha > 10
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    throw new Error(`Empty alpha crop for ${outPath}`);
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  const cropped = await sharp(Buffer.from(px), { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .resize(112, 112, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({ top: 8, bottom: 8, left: 8, right: 8, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();

  if (cropped.byteLength <= 25600) {
    await fs.writeFile(outPath, cropped);
  } else {
    const quantized = await sharp(cropped).png({ compressionLevel: 9, palette: true, quality: 92 }).toBuffer();
    await fs.writeFile(outPath, quantized);
  }
}

async function extractSheetCell(sheetName, col, row) {
  const sheetPath = path.resolve('raw_assets', sheetName);
  const meta = await sharp(sheetPath).metadata();
  const cw = Math.floor(meta.width / 3);
  const ch = Math.floor(meta.height / 2);
  // Inset 6px inside each cell to avoid neighbor border spill
  return sharp(sheetPath)
    .extract({ left: col * cw + 6, top: row * ch + 6, width: cw - 12, height: ch - 12 })
    .png()
    .toBuffer();
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const jobs = [
    { id: 'provisions', src: async () => fs.readFile(await findLatestArtifact('provisions_')), bgTol: 26, featherTol: 48 },
    { id: 'waterskin', src: async () => fs.readFile(await findLatestArtifact('waterskin_')), bgTol: 26, featherTol: 48 },
    { id: 'torch', src: async () => fs.readFile(await findLatestArtifact('torch_')), bgTol: 22, featherTol: 46 },
    { id: 'field_bandage', src: () => extractSheetCell('sheet_3_meds_tools.png', 0, 0), bgTol: 26, featherTol: 46 },
    { id: 'blight_antidote', src: () => extractSheetCell('sheet_3_meds_tools.png', 1, 0), bgTol: 26, featherTol: 46 },
    { id: 'wild_herbs', src: () => extractSheetCell('sheet_3_meds_tools.png', 0, 1), bgTol: 26, featherTol: 46 },
    { id: 'repair_kit', src: () => extractSheetCell('sheet_4_loot_core.png', 0, 0), bgTol: 26, featherTol: 46 },
    { id: 'war_salvage', src: () => extractSheetCell('sheet_4_loot_core.png', 0, 1), bgTol: 26, featherTol: 46 },
    { id: 'blight_core', src: () => extractSheetCell('sheet_4_loot_core.png', 2, 1), bgTol: 24, featherTol: 46 },
    { id: 'broken_relic', src: () => extractSheetCell('sheet_5_war_relics.png', 2, 0), bgTol: 26, featherTol: 46 },
    { id: 'spoiled_ration', src: () => extractSheetCell('sheet_2_supplies.png', 2, 1), bgTol: 24, featherTol: 46 },
  ];

  for (const job of jobs) {
    const rawBuf = await job.src();
    const outPath = path.join(OUT_DIR, `${job.id}.png`);
    await normalizeToTransparent128(rawBuf, outPath, { bgTol: job.bgTol, featherTol: job.featherTol });
    const stat = await fs.stat(outPath);
    const meta = await sharp(outPath).metadata();
    if (meta.width !== 128 || meta.height !== 128 || !meta.hasAlpha || stat.size > 25600) {
      throw new Error(`Icon validation failed for ${job.id}: ${meta.width}x${meta.height}, alpha=${meta.hasAlpha}, bytes=${stat.size}`);
    }
    console.log(`[Icon OK] ${job.id}.png -> ${meta.width}x${meta.height}, alpha=${meta.hasAlpha}, ${(stat.size / 1024).toFixed(1)} KB`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
