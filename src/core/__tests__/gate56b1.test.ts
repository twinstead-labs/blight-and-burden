import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import {
  BROKEN_BRIDGE_POS,
  SWAMP_BASIN_CENTER,
  SWAMP_WATER_LEVEL,
  WEST_BRIDGE_POS,
  WorldMap,
  Z2_BRIDGE_POS,
  evalBridgeDeckY,
  getBridgeEndpoints,
  getMainRoadPolylines,
} from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.6B-1 — Authoritative Bridges, World-Space Water, Wetland Ecology & Three-Anchor Sunken Outpost', () => {
  it('exports all 28 manifest-only Gate 5.6B-1 assets with valid tris and bytes on disk', () => {
    const manifestPath = path.join(ROOT, 'public', 'assets', 'world', 'gate56b', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      assets: Record<string, { file: string; tris: number; bytes: number }>;
    };
    const requiredKeys = [
      'rock_moss_01',
      'rock_moss_02',
      'rock_moss_03',
      'rock_moss_04',
      'rock_moss_05',
      'rock_moss_06',
      'hero_single_root',
      'ruin_outpost_tower',
      'ruin_outpost_arch',
      'vking_palisade_braced',
      'vking_palisade_logs',
      'vking_palisade_stakes',
      'md_tent_dark',
      'md_campfire',
      'md_bedroll',
      'md_torch_stand',
      'fp_table_large',
      'fp_workbench_drawers',
      'fp_shelf_bottles',
      'fp_potion_1',
      'fp_potion_2',
      'fp_potion_4',
      'fp_small_bottles',
      'fp_bottle_1',
      'fp_book_stack',
      'fp_stool',
      'fp_chest_wood',
      'fp_pot_1',
    ];
    for (const k of requiredKeys) {
      const entry = manifest.assets[k];
      expect(entry).toBeDefined();
      expect(entry.tris).toBeGreaterThan(50);
      expect(entry.bytes).toBeGreaterThan(1000);
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', entry.file))).toBe(true);
    }
  });

  it('uses strictly relative asset URLs and limits hero_single_root to <= 2 placements', () => {
    const files = [
      'src/scenes/DioramaScene.ts',
      'src/scenes/WaterShader.ts',
      'src/scenes/WetlandFoliage.ts',
      'src/core/WorldMap.ts',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src).not.toMatch(/['"`]\/assets\//);
      expect(src).not.toMatch(/['"`]public\/assets\//);
    }
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const heroClones = dioramaSrc.match(/gate56b\.hero_single_root\.scene\.clone\(\)/g) ?? [];
    expect(heroClones.length).toBe(1); // Inside a 2-entry loop -> strictly 2 placements total
  });

  it('upgrades WaterShader to world-space dual asymmetric rotated layers with obstacle wake foam', () => {
    const waterSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'WaterShader.ts'), 'utf8');
    expect(waterSrc).toContain('sampleWorldWaterHeight');
    expect(waterSrc).toContain('aObstacle');
    expect(waterSrc).toContain('FOW_SLATE_MIST_GLSL');
    expect(waterSrc).toContain('uTimeBrightness');
    expect(waterSrc).toContain('#include <tonemapping_fragment>');
    expect(waterSrc).toContain('#include <colorspace_fragment>');
    expect(waterSrc).not.toMatch(/sin\(vWorldXZ/);
    expect(waterSrc).not.toMatch(/cos\(vWorldXZ/);
  });

  it('locks road splines and road-blend seamlessly to both Broken and Intact bridge endpoints along exact tangents', () => {
    const map = new WorldMap();
    const roads = getMainRoadPolylines();
    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;

    for (const b of map.bridges) {
      const ep = getBridgeEndpoints(b);
      let minSouthDist = Infinity;
      let minNorthDist = Infinity;
      for (const poly of roads) {
        for (const pt of poly) {
          minSouthDist = Math.min(minSouthDist, Math.hypot(pt[0] - ep.southEnd.x, pt[1] - ep.southEnd.z));
          minNorthDist = Math.min(minNorthDist, Math.hypot(pt[0] - ep.northEnd.x, pt[1] - ep.northEnd.z));
        }
      }
      expect(minSouthDist).toBeLessThan(0.2);
      expect(minNorthDist).toBeLessThan(0.2);

      // Both approaches carry high road blend right outside abutment lips
      const sAprX = ep.southEnd.x + ep.tangent.x * 2.5;
      const sAprZ = ep.southEnd.z + ep.tangent.z * 2.5;
      const nAprX = ep.northEnd.x - ep.tangent.x * 2.5;
      const nAprZ = ep.northEnd.z - ep.tangent.z * 2.5;
      expect(map.getRoadBlend(sAprX, sAprZ)).toBeGreaterThan(0.7);
      expect(map.getRoadBlend(nAprX, nAprZ)).toBeGreaterThan(0.7);

      // Walkable deck height matches evalBridgeDeckY
      expect(map.getWalkableHeight(b.x, b.z)).toBeCloseTo(evalBridgeDeckY(b, 0), 4);
      expect(map.getWalkableHeight(ep.southEnd.x, ep.southEnd.z)).toBeCloseTo(ep.deckEndY, 3);

      // A* crosses smoothly between south approach and north approach
      const route = findWorldPath(
        map,
        { x: ep.southEnd.x + ep.tangent.x * 6, z: ep.southEnd.z + ep.tangent.z * 6 },
        { x: ep.northEnd.x - ep.tangent.x * 6, z: ep.northEnd.z - ep.tangent.z * 6 },
        'cart',
        crew
      );
      expect(route.reachable).toBe(true);
    }

    // Broken & Intact bridges present cleanly
    expect(map.bridges.find((b) => b.id === 'broken_bridge')?.x).toBe(BROKEN_BRIDGE_POS.x);
    expect(map.bridges.find((b) => b.id === 'west_bridge')?.x).toBe(WEST_BRIDGE_POS.x);
    expect(map.bridges.find((b) => b.id === 'z2_bridge')?.x).toBe(Z2_BRIDGE_POS.x);
  });

  it('keeps Sunken Outpost basin submerged while Tamsin palisade compound & South gate stay dry and walkable', () => {
    const map = new WorldMap();
    expect(map.getHeight(SWAMP_BASIN_CENTER.x, SWAMP_BASIN_CENTER.z)).toBeLessThan(-0.7);
    expect(map.getHeight(466.5, 538.5)).toBeGreaterThan(SWAMP_WATER_LEVEL + 0.08);
    expect(map.getHeight(466.3, 544.3)).toBeGreaterThan(SWAMP_WATER_LEVEL + 0.08);
    expect(map.isSolidAt(466.3, 544.3, 0.35)).toBe(false);
    expect(map.isSolidAt(466.5, 538.5, 0.35)).toBe(false);
  });
});
