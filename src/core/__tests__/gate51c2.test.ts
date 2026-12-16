import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { applyFogOfWar, FogOfWarController, FOW_MOVE_THRESHOLD_M, FOW_UPLOAD_INTERVAL_MS } from '../../scenes/FogOfWar.ts';
import {
  createBeerLambertWater,
  createCombatRiverWater,
  createSwampWaterPool,
  OUTPOST_SWAMP_CENTER,
  SWAMP_WATER_LEVEL,
} from '../../scenes/WaterShader.ts';
import { BOSS_CRATER_POS, WorldMap } from '../WorldMap.ts';

function stubCanvasDocument(): void {
  const mock2d = {
    fillStyle: '#000000',
    fillRect: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  };
  vi.stubGlobal('document', {
    createElement: vi.fn(() => ({
      width: 0,
      height: 0,
      getContext: () => mock2d,
    })),
  });
}

describe('Gate 5.1C-2 — ACES/sRGB Water Shader, Anti-Z-Fight Swamp, 2x Crater Sync & Courtyard Lanes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('includes #include <tonemapping_fragment> and #include <colorspace_fragment> across river, anti-zfight swamp, and combat water shaders', () => {
    stubCanvasDocument();
    const map = new WorldMap();
    const fog = new FogOfWarController();

    const river = createBeerLambertWater(map, fog.uniforms, 0.004);
    const swamp = createSwampWaterPool(map, fog.uniforms, 0.004);
    const combat = createCombatRiverWater(26, 60, 0x222e27, 0.0125, false);

    for (const mat of [river.material, swamp.material, combat.material]) {
      expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
      expect(mat.fragmentShader).toContain('#include <colorspace_fragment>');
      expect(mat.uniforms.uSunDir).toBeDefined();
      expect(mat.uniforms.uSkyColor).toBeDefined();
      expect(mat.uniforms.uTime).toBeDefined();
    }
    for (const owMat of [river.material, swamp.material]) {
      expect(owMat.uniforms.uTimeBrightness).toBeDefined();
      expect(owMat.fragmentShader).toContain('uFogTex');
      expect(owMat.fragmentShader).toContain('uTimeBrightness');
    }

    // Swamp anti-Z-fighting guard
    expect(swamp.material.polygonOffset).toBe(true);
    expect(swamp.material.polygonOffsetFactor).toBeLessThanOrEqual(-1);
    expect(swamp.material.polygonOffsetUnits).toBeLessThanOrEqual(-1);
    expect(swamp.material.transparent).toBe(true);
    expect(swamp.material.depthWrite).toBe(false);
    expect(swamp.mesh.position.x).toBeCloseTo(OUTPOST_SWAMP_CENTER.x, 1);
    expect(swamp.mesh.position.y).toBeCloseTo(SWAMP_WATER_LEVEL, 2);
    expect(swamp.mesh.position.z).toBeCloseTo(OUTPOST_SWAMP_CENTER.z, 1);

    river.dispose();
    swamp.dispose();
    combat.dispose();
    fog.dispose();
  });

  it('syncs Sunken Outpost swamp basin, dry Tamsin/approach pads, 2x enlarged Boss Crater heightmap, and North Gate road cutoff', () => {
    const map = new WorldMap();

    // Sunken Alchemy Outpost 2x basin < -0.7m (submerged below SWAMP_WATER_LEVEL), while Tamsin (466.5, 538.5) & East road stay strictly dry
    expect(map.getHeight(OUTPOST_SWAMP_CENTER.x, OUTPOST_SWAMP_CENTER.z)).toBeLessThan(-0.7);
    expect(map.getHeight(466.5, 538.5)).toBeGreaterThan(SWAMP_WATER_LEVEL + 0.08);
    expect(map.getHeight(466.0, 550.0)).toBeGreaterThan(SWAMP_WATER_LEVEL + 0.08);
    expect(map.getWalkableHeight(466.5, 538.5)).toBeCloseTo(map.getHeight(466.5, 538.5), 4);

    // 2x enlarged Volcanic Boss Crater basin, elevated rim (~34.5m north/east), and synced getWalkableHeight
    const centerH = map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z);
    const floorEdgeH = map.getHeight(BOSS_CRATER_POS.x + 12, BOSS_CRATER_POS.z);
    const northRimH = map.getHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z - 34.5);
    expect(centerH).toBeLessThanOrEqual(-2.5);
    expect(floorEdgeH).toBeLessThan(-1.5);
    expect(northRimH).toBeGreaterThan(2.5);
    expect(map.getWalkableHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)).toBeCloseTo(centerH, 4);
    expect(map.getWalkableHeight(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z - 34.5)).toBeCloseTo(northRimH, 4);

    // North Gate extended cobblestone forecourt (Gate 5.6A) reaches z = 967..1016 and fades north of 966
    expect(map.getCobbleWeight(400, 976)).toBeGreaterThan(0.5);
    expect(map.getCobbleWeight(400, 965)).toBe(0);
    expect(map.getCobbleWeight(400, 995)).toBeGreaterThan(0.5);
    expect(map.getCourtyardDirtWeight(436, 1003)).toBeGreaterThan(0.5);
    expect(map.getCourtyardDirtWeight(367, 1025)).toBeGreaterThan(0.5);
  });

  it('preserves FogOfWar 160ms/1.5m upload throttle with soft slate-mist fow_v8 shader', () => {
    stubCanvasDocument();
    const fog = new FogOfWarController();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    fog.revealAt(415, 945, 42, true, 5000);
    const baseUploads = fog.uploadCount;

    fog.revealAt(415 + FOW_MOVE_THRESHOLD_M + 1, 945, 42, false, 5000 + FOW_UPLOAD_INTERVAL_MS - 30);
    expect(fog.uploadCount).toBe(baseUploads);

    fog.revealAt(415 + FOW_MOVE_THRESHOLD_M + 1, 945, 42, false, 5000 + FOW_UPLOAD_INTERVAL_MS + 20);
    expect(fog.uploadCount).toBe(baseUploads + 1);

    // Custom program cache key upgraded cleanly to fow_v8
    const fakeFog = new FogOfWarController();
    applyFogOfWar(mat, fakeFog.uniforms);
    expect(fakeFog.uniforms.uFogTex.value).toBe(fakeFog.texture);
    expect(mat.customProgramCacheKey()).toContain('fow_v8');
    mat.dispose();
    fog.dispose();
    fakeFog.dispose();
  });
});
