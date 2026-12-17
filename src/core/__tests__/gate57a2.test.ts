import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorldMap } from '../WorldMap.ts';
import { computeTimeLightingParams } from '../TimeSystem.ts';
import {
  BASE_FOG_D50_M,
  CARAVAN_FORWARD_LOOK_RATIO,
  computeFogDensityFromD50,
  computeOverworldPitchDeg,
  DEFAULT_CAMERA_PITCH_DEG,
  FOG_D50_CONST,
  GFX_PROFILES,
  MAX_CAMERA_PITCH_DEG,
  MAX_FOG_D50_M,
  MIN_CAMERA_PITCH_DEG,
  OVERWORLD_CAMERA_FAR,
  OVERWORLD_CAMERA_NEAR,
  OVERWORLD_FOV_DEG,
  SKY_DOME_RADIUS,
} from '../../scenes/GraphicsProfile.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.7A-2 — High/Low Tier Reset, 45° Camera, Sky/FogExp2, Matte Cliffs, Dense Ecology & Locks A/B', () => {
  it('enforces Creator Lock A on Gatekeeper 1 & 2 (100% natural geology only, zero artificial props)', () => {
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const startIdx = dioramaSrc.indexOf('CREATOR LOCK A (Gate 5.7A)');
    const endIdx = dioramaSrc.indexOf('// B04 & B05: Distinct Waystation Sanctuaries');
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);
    const gkBlock = dioramaSrc.slice(startIdx, endIdx);

    expect(gkBlock).toContain('placeCanyonCliffCluster');
    expect(gkBlock).toContain('overrideTalusMaterial: true');
    for (const forbidden of [
      'propBannerGltf',
      'vking_palisade',
      'mdStakesRowGltf',
      'palisadeStakesGltf',
      'palisadeChevalGltf',
      'palisadeBarricadeGltf',
      'propLanternGltf',
      'propWeaponRackGltf',
      'propShieldGltf',
      'propSpearGltf',
      'slateRoofMat',
      'wallBrickGltf',
      'ashenfordTowerGltf',
      'fern_01',
    ]) {
      expect(gkBlock).not.toContain(forbidden);
    }
  });

  it('enforces Creator Lock B globally: ruin_outpost_arch.glb absent and Sunken Outpost keeps strictly 1 ruin_outpost_tower', () => {
    expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', 'gate56b', 'ruin_outpost_arch.glb'))).toBe(false);
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    expect(dioramaSrc).not.toContain('ruin_outpost_arch');
    const towerMatches = dioramaSrc.match(/gate56b\.ruin_outpost_tower\.scene/g) ?? [];
    expect(towerMatches.length).toBeGreaterThanOrEqual(1);
    const outIdx = dioramaSrc.indexOf('CREATOR LOCK B (Gate 5.7A)');
    const outEnd = dioramaSrc.indexOf('B08 Siege Battery');
    const outpostBlock = dioramaSrc.slice(outIdx, outEnd);
    const outpostTowerRefs = outpostBlock.match(/ruin_outpost_tower/g) ?? [];
    expect(outpostTowerRefs.length).toBe(1);
    expect(outpostBlock).not.toContain('fern_01');
  });

  it('locks production 45deg Overworld camera, 40deg FOV, analytical terrain-only raycasting, and synced QA cycler', () => {
    expect(DEFAULT_CAMERA_PITCH_DEG).toBe(45);
    expect(MIN_CAMERA_PITCH_DEG).toBe(40);
    expect(MAX_CAMERA_PITCH_DEG).toBe(52);
    expect(OVERWORLD_FOV_DEG).toBe(40);
    expect(CARAVAN_FORWARD_LOOK_RATIO).toBeGreaterThanOrEqual(0.12);

    expect(computeOverworldPitchDeg(40)).toBe(45);
    expect(computeOverworldPitchDeg(35)).toBe(45);
    for (let z = 10; z <= 95; z += 5) {
      const deg = computeOverworldPitchDeg(z);
      expect(deg).toBeGreaterThanOrEqual(40);
      expect(deg).toBeLessThanOrEqual(52);
    }

    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('this.applyOverworldCamera(0)');
    expect(dioramaSrc).toContain('this.applyOverworldCamera(dt)');
    expect(dioramaSrc).toContain('getWorldDirection');
    const rayStart = dioramaSrc.indexOf('private raycastTerrainAnalytical');
    const rayEnd = dioramaSrc.indexOf('private emitHoverAtPointer');
    const rayFn = dioramaSrc.slice(rayStart, rayEnd);
    expect(rayFn).toContain('getWalkableHeight');
    expect(rayFn).not.toContain('intersectObjects');
    expect(dioramaSrc).not.toContain("add('fern_01'");
    expect(dioramaSrc).not.toContain("'fern_01', 1.");
  });

  it('enforces GFX_LOW / GFX_HIGH tier separation, <=14 terrain texture units, zero shadow PointLights, and D50/SkyDome/Far math lock', () => {
    expect(GFX_PROFILES.low.useEffectComposer).toBe(false);
    expect(GFX_PROFILES.low.bloomEnabled).toBe(false);
    expect(GFX_PROFILES.low.shadowMapSize).toBe(1024);
    expect(GFX_PROFILES.low.dprCap).toBe(1.0);
    expect(GFX_PROFILES.low.showSecondaryEcoLayer).toBe(false);
    expect(GFX_PROFILES.high.useEffectComposer).toBe(true);
    expect(GFX_PROFILES.high.shadowMapSize).toBe(2048);
    expect(GFX_PROFILES.high.dprCap).toBe(1.5);

    expect(SKY_DOME_RADIUS).toBeGreaterThanOrEqual(2.2 * MAX_FOG_D50_M - 0.01);
    expect(OVERWORLD_CAMERA_FAR).toBeGreaterThanOrEqual(1.2 * SKY_DOME_RADIUS);
    expect(OVERWORLD_CAMERA_NEAR).toBeGreaterThanOrEqual(1.0);
    expect(computeFogDensityFromD50(BASE_FOG_D50_M)).toBeCloseTo(FOG_D50_CONST / BASE_FOG_D50_M, 7);

    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('this.skyDomeMesh.position.copy(this.camera.position)');
    expect(dioramaSrc).toContain('renderOrder = -1000');
    expect(dioramaSrc).toContain('depthTest: false');
    expect(dioramaSrc).not.toContain('.castShadow = true; // party');
    expect(dioramaSrc).toContain('this.partyLight.castShadow = false;');
    expect(dioramaSrc).toContain('pl.castShadow = false;');
    expect(dioramaSrc).not.toContain('.shadow.radius');

    const fnStart = dioramaSrc.indexOf('private async buildTerrainChunksAsync');
    const fnEnd = dioramaSrc.indexOf('private buildStaticGroundContactAo');
    const terrainFn = dioramaSrc.slice(fnStart, fnEnd);
    expect((terrainFn.match(/uniform sampler2D\s+\w+/g) ?? []).length).toBeLessThanOrEqual(12);
    expect(terrainFn).toContain("blight_terrain_unified_56a_fow_v8");
  });

  it('enforces matte cliffs, <=0.12 Schlick Fresnel on Z2 sunken bog pool, world-space WaterShader viewDir, and sculpted key:fill lighting', () => {
    const subSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'Gate57WorldSubstrate.ts'), 'utf8');
    const cliffStart = subSrc.indexOf('export function createCliffRockMaterial');
    const cliffEnd = subSrc.indexOf('export interface CanyonCliffModuleSpec');
    const cliffFn = subSrc.slice(cliffStart, cliffEnd);
    expect(cliffFn).toContain('metalness: 0.0');
    expect(cliffFn).not.toContain('roughnessMap: cliffRough');

    const poolStart = subSrc.indexOf('export function createOrganicBlightSinkPool');
    const poolEnd = subSrc.indexOf('export function tintStaticRootClone');
    const poolFn = subSrc.slice(poolStart, poolEnd);
    expect(poolFn).toContain('cameraPosition - vWorldPos');
    expect(poolFn).toContain('clamp(fresnel * 0.24, 0.0, 0.12)');
    expect(poolFn).toContain('uFogDensity');

    const waterSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'WaterShader.ts'), 'utf8');
    const riverEnd = waterSrc.indexOf('export function createCombatRiverWater');
    const overworldWater = waterSrc.slice(0, riverEnd);
    expect(overworldWater).toContain('uSimpleWater');
    expect((overworldWater.match(/cameraPosition - vWorldPos/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(overworldWater).not.toContain('normalize(vViewPos)');

    for (const h of [8.5, 13.0, 18.75, 22.5]) {
      const lp = computeTimeLightingParams(h);
      const ratio = lp.hemiInt / lp.sunInt;
      expect(ratio).toBeGreaterThanOrEqual(0.34);
      expect(ratio).toBeLessThanOrEqual(0.46);
    }
  });

  it('keeps B08 Siege Battery registered in Zone 3 and preserves relative asset URLs', () => {
    const map = new WorldMap();
    const battery = map.pois.find((p) => p.kind === 'battery');
    expect(battery).toBeDefined();
    expect(battery!.zone).toBe(3);

    for (const rel of [
      'src/scenes/DioramaScene.ts',
      'src/scenes/Gate57WorldSubstrate.ts',
      'src/scenes/WetlandFoliage.ts',
      'src/scenes/WaterShader.ts',
      'src/scenes/GraphicsProfile.ts',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src).not.toMatch(/['"`]\/assets\//);
      expect(src).not.toMatch(/['"`]public\/assets\//);
    }
  });
});
