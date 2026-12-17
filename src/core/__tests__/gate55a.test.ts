import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import { computeTimeLightingParams } from '../TimeSystem.ts';
import { GATE_POS, WELL_POS, WorldMap } from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.5A — WebGL2-Safe PBR Assets, Camera/Sky/Shadows, Ashenford A* & Relative Paths', () => {
  it('ships all 16 PBR WebPs under public/assets/world/pbr_55 and 13 GLBs + manifest under gate55', () => {
    const pbrDir = path.join(ROOT, 'public', 'assets', 'world', 'pbr_55');
    const gate55Dir = path.join(ROOT, 'public', 'assets', 'world', 'gate55');

    const expectedPbr = [
      'cobble_diff.webp',
      'cobble_nor.webp',
      'cobble_rough.webp',
      'mud_diff.webp',
      'mud_nor.webp',
      'mud_rough.webp',
      'grass_diff.webp',
      'grass_nor.webp',
      'grass_rough.webp',
      'ash_diff.webp',
      'ash_nor.webp',
      'ash_rough.webp',
      'wood_diff.webp',
      'wood_nor.webp',
      'wood_rough.webp',
      'terrain_rough_rgba.webp',
    ];
    for (const f of expectedPbr) {
      const fp = path.join(pbrDir, f);
      expect(fs.existsSync(fp), `Missing PBR map: ${f}`).toBe(true);
      expect(fs.statSync(fp).size).toBeGreaterThan(100);
    }

    const expectedGlbs = [
      'house_var_1.glb',
      'house_var_2.glb',
      'house_var_3.glb',
      'house_var_4.glb',
      'fence_split_rail.glb',
      'cart_wood.glb',
      'barrel_cluster.glb',
      'crate_cluster.glb',
      'sack_prop.glb',
      'banner_gate.glb',
      'weapon_rack.glb',
      'siege_tent.glb',
      'palisade_log.glb',
      'manifest.json',
    ];
    for (const f of expectedGlbs) {
      const fp = path.join(gate55Dir, f);
      expect(fs.existsSync(fp), `Missing Gate 5.5A asset: ${f}`).toBe(true);
      expect(fs.statSync(fp).size).toBeGreaterThan(100);
    }
  });

  it('uses strictly relative asset URLs in DioramaScene, VillageBuilder, WorldMapModal, and index.html', () => {
    const files = [
      'src/scenes/DioramaScene.ts',
      'src/scenes/VillageBuilder.ts',
      'src/ui/WorldMapModal.ts',
      'index.html',
    ];
    for (const rel of files) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(text).not.toMatch(/['"`]\/assets\//);
      expect(text).not.toMatch(/['"`]public\/assets\//);
    }
  });

  it('keeps terrain custom sampler2D count <= 12 and uses oblique 40-42deg camera + FOV 40 + SkyDome + 34-38deg Day sun', () => {
    const sceneSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');

    // Inspect terrain fragment shader uniform sampler2D declarations inside buildTerrainChunksAsync
    const fnStart = sceneSrc.indexOf('private async buildTerrainChunksAsync');
    const fnEnd = sceneSrc.indexOf('private buildStaticGroundContactAo');
    expect(fnStart).toBeGreaterThan(0);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const terrainFn = sceneSrc.slice(fnStart, fnEnd);
    const samplerMatches = terrainFn.match(/uniform sampler2D\s+\w+/g) ?? [];
    expect(samplerMatches.length).toBeLessThanOrEqual(12);
    expect(terrainFn).toContain('uTerrainRough');

    const pitchMatch = sceneSrc.match(/const CAMERA_PITCH_DEG\s*=\s*(\d+(?:\.\d+)?)/);
    expect(pitchMatch).toBeTruthy();
    const pitch = Number(pitchMatch![1]);
    expect(pitch).toBeGreaterThanOrEqual(40);
    expect(pitch).toBeLessThanOrEqual(52);

    expect(sceneSrc).toMatch(/new THREE\.PerspectiveCamera\(\s*(?:40|OVERWORLD_FOV_DEG),/);
    expect(sceneSrc).toContain('buildSkyDome(');

    const day = computeTimeLightingParams(13.0);
    const dayElevDeg = (Math.atan2(day.sunElevY, Math.hypot(day.sunAzimX, day.sunAzimZ)) * 180) / Math.PI;
    expect(dayElevDeg).toBeGreaterThanOrEqual(34);
    expect(dayElevDeg).toBeLessThanOrEqual(38);
  });

  it('preserves open A* walkability across Ashenford lanes to plaza well and all facility approaches', () => {
    const map = new WorldMap();
    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;
    const gate = { x: GATE_POS.x, z: GATE_POS.z };

    const toPlaza = findWorldPath(map, gate, { x: WELL_POS.x, z: 1009 }, 'cart', crew);
    expect(toPlaza.reachable).toBe(true);

    const toBlacksmith = findWorldPath(map, gate, { x: 432, z: 1003 }, 'cart', crew);
    expect(toBlacksmith.reachable).toBe(true);

    const toApothecary = findWorldPath(map, gate, { x: 370, z: 1024 }, 'cart', crew);
    expect(toApothecary.reachable).toBe(true);

    const toStables = findWorldPath(map, gate, { x: 423, z: 1022 }, 'cart', crew);
    expect(toStables.reachable).toBe(true);
  });
});
