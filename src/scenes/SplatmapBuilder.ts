import Phaser from 'phaser';
import { BOSS_CRATER_POS, PALISADE_Y, VILLAGE_TOP_Y, WorldMap, WORLD_HEIGHT, WORLD_WIDTH } from '../core/WorldMap.ts';

export const CHUNK_COLS = 4;
export const CHUNK_ROWS = 5;
export const CHUNK_W = WORLD_WIDTH / CHUNK_COLS; // 800
export const CHUNK_H = WORLD_HEIGHT / CHUNK_ROWS; // 768

function hashDither2x2(wx: number, wy: number): number {
  const h = (Math.imul(wx >> 1, 73856093) ^ Math.imul(wy >> 1, 19349663)) & 255;
  return h / 255;
}

function extractSwatchU32(scene: Phaser.Scene, key: string, tintRgb?: [number, number, number], tintAlpha = 0): Uint32Array {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const tex = scene.textures.get(key);
  const src = tex?.getSourceImage() as CanvasImageSource | undefined;
  if (src) {
    ctx.drawImage(src, 0, 0, 32, 32);
  }
  const img = ctx.getImageData(0, 0, 32, 32);
  if (tintRgb && tintAlpha > 0) {
    const d = img.data;
    const inv = 1 - tintAlpha;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.round(d[i] * inv + tintRgb[0] * tintAlpha);
      d[i + 1] = Math.round(d[i + 1] * inv + tintRgb[1] * tintAlpha);
      d[i + 2] = Math.round(d[i + 2] * inv + tintRgb[2] * tintAlpha);
    }
  }
  return new Uint32Array(img.data.buffer);
}

/**
 * Generates a 20-chunk ImageData Bayer-dithered terrain canvas atlas (3200x3840) in < 60ms.
 */
export function buildChunkedSplatmap(scene: Phaser.Scene, map: WorldMap): Phaser.GameObjects.Image[] {
  const t0 = performance.now();

  const swGrassZ1 = extractSwatchU32(scene, 'cainos_grass_0');
  const swGrassZ1Alt = extractSwatchU32(scene, 'cainos_grass_2');
  const swGrassZ2 = extractSwatchU32(scene, 'z2_grass_0');
  const swSpore = extractSwatchU32(scene, 'z2_grass_1', [118, 60, 152], 0.24);
  const swAsh = extractSwatchU32(scene, 'z3_ash_0');
  const swStone = extractSwatchU32(scene, 'cainos_stone');
  const swRoad = extractSwatchU32(scene, 'swatch_road');
  const swMud = extractSwatchU32(scene, 'swatch_mud');
  const swRiver = extractSwatchU32(scene, 'swatch_river');
  const swBank = extractSwatchU32(scene, 'swatch_river_bank');

  // Precompute continuous river & road splines once (~0.3ms)
  const roadX = new Float32Array(WORLD_HEIGHT);
  for (let y = 0; y < WORLD_HEIGHT; y++) {
    roadX[y] = map.roadCenterX(y);
  }
  const river1Y = new Float32Array(WORLD_WIDTH);
  const river2Y = new Float32Array(WORLD_WIDTH);
  for (let x = 0; x < WORLD_WIDTH; x++) {
    river1Y[x] = map.river1CenterY(x);
    river2Y[x] = map.river2CenterY(x);
  }

  // Coarse weight lattice at 8px step (401 x 481)
  const STEP = 8;
  const latW = WORLD_WIDTH / STEP + 1;
  const latH = WORLD_HEIGHT / STEP + 1;
  const latRoad = new Float32Array(latW * latH);
  const latMud = new Float32Array(latW * latH);
  const latSpore = new Float32Array(latW * latH);
  const latAsh = new Float32Array(latW * latH);

  for (let ly = 0; ly < latH; ly++) {
    const wy = Math.min(WORLD_HEIGHT - 1, ly * STEP);
    for (let lx = 0; lx < latW; lx++) {
      const wx = Math.min(WORLD_WIDTH - 1, lx * STEP);
      const w = map.sampleSplatWeights(wx, wy);
      const idx = ly * latW + lx;
      latRoad[idx] = w.road;
      latMud[idx] = w.mud;
      latSpore[idx] = w.spore;
      latAsh[idx] = w.ash;
    }
  }

  const chunkImages: Phaser.GameObjects.Image[] = [];
  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = CHUNK_W;
  scratchCanvas.height = CHUNK_H;
  const scratchCtx = scratchCanvas.getContext('2d')!;
  const imgData = scratchCtx.createImageData(CHUNK_W, CHUNK_H);
  const u32 = new Uint32Array(imgData.data.buffer);

  for (let cy = 0; cy < CHUNK_ROWS; cy++) {
    const baseY = cy * CHUNK_H;
    for (let cx = 0; cx < CHUNK_COLS; cx++) {
      const baseX = cx * CHUNK_W;
      const texKey = `terrain_chunk_${cx}_${cy}`;
      if (scene.textures.exists(texKey)) {
        scene.textures.remove(texKey);
      }

      for (let py = 0; py < CHUNK_H; py += 2) {
        const wy = baseY + py;
        const lfy = wy / STEP;
        const ly0 = Math.min(latH - 2, lfy | 0);
        const ty = lfy - ly0;
        const itY = 1 - ty;
        const rowLat0 = ly0 * latW;
        const rowLat1 = rowLat0 + latW;

        const rX = roadX[wy];
        const inVillage = wy >= VILLAGE_TOP_Y;
        const isZ2 = wy < 2304 && wy >= 1152;
        const isZ3 = wy < 1152;

        const outRow0 = py * CHUNK_W;
        const outRow1 = outRow0 + CHUNK_W;
        const swY0 = (wy & 31) * 32;
        const swY1 = ((wy + 1) & 31) * 32;

        for (let px = 0; px < CHUNK_W; px += 2) {
          const wx = baseX + px;
          const lfx = wx / STEP;
          const lx0 = Math.min(latW - 2, lfx | 0);
          const tx = lfx - lx0;
          const itX = 1 - tx;

          const i00 = rowLat0 + lx0;
          const i10 = i00 + 1;
          const i01 = rowLat1 + lx0;
          const i11 = i01 + 1;

          const w00 = itX * itY;
          const w10 = tx * itY;
          const w01 = itX * ty;
          const w11 = tx * ty;

          const wMud = latMud[i00] * w00 + latMud[i10] * w10 + latMud[i01] * w01 + latMud[i11] * w11;
          const wSpore = latSpore[i00] * w00 + latSpore[i10] * w10 + latSpore[i01] * w01 + latSpore[i11] * w11;
          const wAsh = latAsh[i00] * w00 + latAsh[i10] * w10 + latAsh[i01] * w01 + latAsh[i11] * w11;
          let wRoad = latRoad[i00] * w00 + latRoad[i10] * w10 + latRoad[i01] * w01 + latRoad[i11] * w11;

          // Keep exact high-resolution smoothness along the main dirt trail
          if (wy >= BOSS_CRATER_POS.y - 36 && wy <= 3720) {
            const dRoad = Math.abs(wx - rX);
            if (dRoad < 54) {
              const directRoad = dRoad < 24 ? 1 : 1 - (dRoad - 24) / 30;
              if (directRoad > wRoad) wRoad = directRoad;
            }
          }

          // Continuous high-resolution river & damp shoreline band
          const d1 = Math.abs(wy - river1Y[wx]) - 42;
          const d2 = Math.abs(wy - river2Y[wx]) - 44;
          const bankDist = d1 < d2 ? d1 : d2;

          const d = hashDither2x2(wx, wy);

          let sw: Uint32Array;
          if (bankDist < 0) {
            sw = swRiver;
          } else if (bankDist < 10 && 1 - bankDist / 10 > d * 0.7) {
            sw = swBank;
          } else if (inVillage && wRoad > 0.34 + d * 0.3) {
            // Ashenford Plaza gets warm cobble center & packed dirt skirts
            const dPlaza = Math.hypot((wx - 1600) * 0.72, wy - 3640);
            sw = dPlaza < 220 && wRoad > 0.45 + d * 0.15 ? swStone : swRoad;
          } else if (wRoad > 0.34 + d * 0.3 && Math.abs(wy - PALISADE_Y) > 6) {
            sw = swRoad;
          } else if (wMud > 0.35 + d * 0.28) {
            sw = swMud;
          } else if (wSpore > 0.35 + d * 0.28) {
            sw = swSpore;
          } else if (isZ3 || wAsh > 0.45 + d * 0.3) {
            sw = swAsh;
          } else if (isZ2 && (wy < 2304 - 64 || (2304 - wy) / 64 > 0.25 + d * 0.5)) {
            sw = swGrassZ2;
          } else {
            sw = ((wx * 13 + wy * 7) & 31) === 0 ? swGrassZ1Alt : swGrassZ1;
          }

          const sx0 = wx & 31;
          const sx1 = (wx + 1) & 31;
          u32[outRow0 + px] = sw[swY0 + sx0];
          u32[outRow0 + px + 1] = sw[swY0 + sx1];
          u32[outRow1 + px] = sw[swY1 + sx0];
          u32[outRow1 + px + 1] = sw[swY1 + sx1];
        }
      }

      const canvasTex = scene.textures.createCanvas(texKey, CHUNK_W, CHUNK_H);
      if (canvasTex) {
        const ctx = canvasTex.getContext();
        ctx.putImageData(imgData, 0, 0);
        canvasTex.refresh();
        canvasTex.setFilter(Phaser.Textures.FilterMode.NEAREST);
      }

      const img = scene.add.image(baseX, baseY, texKey).setOrigin(0, 0).setDepth(0);
      chunkImages.push(img);
    }
  }

  const elapsedMs = (performance.now() - t0).toFixed(1);
  console.log(`[Perf] Splatmap generated in ${elapsedMs} ms (${CHUNK_COLS * CHUNK_ROWS} chunks of ${CHUNK_W}x${CHUNK_H})`);
  return chunkImages;
}
