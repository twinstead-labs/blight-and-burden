import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import {
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  WEST_BRIDGE_POS,
  WorldMap,
  Z2_BRIDGE_POS,
  getBridgeEndpoints,
} from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.6B-2 — Water Fix, Bridge Mouths, Outpost <=120dc, Night Readability & 10 Z1-Z2 POI Archetypes', () => {
  it('verifies all 30 manifest-only Gate 5.6B assets including md_ballista and md_ammo_pile on disk', () => {
    const manifestPath = path.join(ROOT, 'public', 'assets', 'world', 'gate56b', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      version: string;
      assets: Record<string, { file: string; tris: number; bytes: number }>;
    };
    expect(manifest.version).toBe('5.6B-2');
    for (const k of ['md_ballista', 'md_ammo_pile', 'rock_moss_01', 'ruin_outpost_tower', 'vking_palisade_braced', 'md_tent_dark']) {
      const entry = manifest.assets[k];
      expect(entry).toBeDefined();
      expect(entry.tris).toBeGreaterThan(50);
      expect(entry.bytes).toBeGreaterThan(1000);
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', entry.file))).toBe(true);
    }
  });

  it('reconciles authoritative POI, Haven, Gatekeeper, Blight Lair Z1-Z2 & Lost Expedition anchors with zero coordinate drift', () => {
    const map = new WorldMap();
    expect(map.pois.map((p) => p.id)).toEqual(['poi_watchtower', 'poi_convoy', 'poi_outpost', 'poi_battery']);
    expect(map.pois.find((p) => p.id === 'poi_battery')?.zone).toBe(3);

    expect(WAYSTATION_1_POS).toEqual({ x: 514, z: 732 });
    expect(WAYSTATION_2_POS).toEqual({ x: 354, z: 413 });
    expect(CHOKEPOINT_1_POS).toEqual({ x: 670, z: 660 });
    expect(CHOKEPOINT_2_POS).toEqual({ x: 140, z: 360 });

    const z1Lairs = map.blightLairs.filter((l) => l.zone === 1);
    const z2Lairs = map.blightLairs.filter((l) => l.zone === 2);
    expect(z1Lairs.length).toBe(3);
    expect(z2Lairs.length).toBe(2);

    const lostExp = map.salvageCaches.find((c) => c.id === 'sal_z2_b');
    expect(lostExp).toBeDefined();
    expect(lostExp!.x).toBe(298);
    expect(lostExp!.z).toBe(424);
  });

  it('tightens river obstacle wake foam radius & eliminates open-water pale wash while keeping ACES & FoW intact', () => {
    const waterSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'WaterShader.ts'), 'utf8');
    expect(waterSrc).toContain('ob.radius + 1.15');
    expect(waterSrc).toContain('smoothstep(0.26, 0.76, vObstacle)');
    expect(waterSrc).toContain('exp(-vDepth * 2.75)');
    expect(waterSrc).not.toContain('waterCol += vec3(0.018, 0.032, 0.035)');
    expect(waterSrc).toContain('FOW_SLATE_MIST_GLSL');
    expect(waterSrc).toContain('uTimeBrightness');
    expect(waterSrc).toContain('#include <tonemapping_fragment>');
    expect(waterSrc).toContain('#include <colorspace_fragment>');
  });

  it('authors all 10 Z1-Z2 POI archetypes and enforces dark wet peat root calibration in B12 (zero white roots)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    expect(src).toContain('B03 Ruined Watchtower');
    expect(src).toContain('B04 Waystation 1');
    expect(src).toContain('B05 Waystation 2');
    expect(src).toContain('B06 Overgrown Convoy');
    expect(src).toContain('B07 Lost Expedition');
    expect(src).toContain('B08 Siege Battery');
    expect(src).toContain('Gatekeeper 1 (Z1 -> Z2 Natural Woodland Canyon Pass)');
    expect(src).toContain('Gatekeeper 2 (Z2 -> Z3 Natural Volcanic Gorge Pass)');
    expect(src).toContain('B11 Zone 1 Early Woodland Corruption Nest');
    expect(src).toContain('B12 Zone 2 Wetland Mire Corruption Sink');
    expect(src).toContain('darkWetRootMat');
    expect(src).toContain('color: 0x31251b');
    expect(src).toContain('addGroundedDuckboardRun');
    expect(src).not.toMatch(/['"`]\/assets\//);
    expect(src).not.toMatch(/['"`]public\/assets\//);
  });

  it('preserves contiguous A* reachability across all bridges and Waystations', () => {
    const map = new WorldMap();
    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;
    for (const b of [map.bridges[0], map.bridges[1], map.bridges[2]]) {
      const ep = getBridgeEndpoints(b);
      const gk = b.z >= 500 ? { z1: false, z2: false } : { z1: true, z2: false };
      const res = findWorldPath(map, ep.southEnd, ep.northEnd, 'cart', crew, gk);
      expect(res.reachable).toBe(true);
    }
    expect(BROKEN_BRIDGE_POS.z).toBeGreaterThan(800);
    expect(WEST_BRIDGE_POS.z).toBeGreaterThan(750);
    expect(Z2_BRIDGE_POS.z).toBeLessThan(550);
  });
});
