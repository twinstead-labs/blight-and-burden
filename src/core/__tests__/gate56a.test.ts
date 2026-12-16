import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASHENFORD_FACILITIES, GATE_POS, WELL_POS } from '../ashenfordLayout.ts';
import { findWorldPath } from '../Pathfinder.ts';
import { computeTimeLightingParams } from '../TimeSystem.ts';
import { WorldMap } from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.6A — Authored Ashenford Forecourt, Selective Props, 2K PBR, 2048px Shadows & Balanced Night', () => {
  it('exports 2K Poly Haven pbr_56 WebPs without duplicating weathered_planks', () => {
    const pbrDir = path.join(ROOT, 'public', 'assets', 'world', 'pbr_56');
    const expected = [
      'castle_wall_diff.webp',
      'castle_wall_nor.webp',
      'castle_wall_rough.webp',
      'roof_slates_diff.webp',
      'roof_slates_nor.webp',
      'roof_slates_rough.webp',
      'mossy_cobble_diff.webp',
      'mossy_cobble_nor.webp',
      'mossy_cobble_rough.webp',
      'wet_mud_diff.webp',
      'wet_mud_nor.webp',
      'wet_mud_rough.webp',
      'burned_ground_diff.webp',
      'burned_ground_nor.webp',
      'burned_ground_rough.webp',
      'terrain_rough_56_rgba.webp',
    ];
    for (const f of expected) {
      const fp = path.join(pbrDir, f);
      expect(fs.existsSync(fp), `Missing pbr_56 file: ${f}`).toBe(true);
      expect(fs.statSync(fp).size).toBeGreaterThan(100);
    }
    const files = fs.readdirSync(pbrDir);
    expect(files.some((f) => f.includes('weathered_planks'))).toBe(false);
  });

  it('ships manifest-only Gate 5.6A GLBs (strictly <= 30 manifested exports, NOT 94) with strictly relative URLs', () => {
    const gate56Dir = path.join(ROOT, 'public', 'assets', 'world', 'gate56');
    const manifestPath = path.join(gate56Dir, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    const allGlbs = { ...manifest.houses, ...manifest.props };
    expect(Object.keys(allGlbs).length).toBeLessThanOrEqual(30);
    for (const [k, entry] of Object.entries<any>(allGlbs)) {
      const fp = path.join(ROOT, 'public', 'assets', 'world', entry.file);
      expect(fs.existsSync(fp), `Missing manifested GLB ${k}: ${entry.file}`).toBe(true);
      expect(fs.statSync(fp).size).toBeGreaterThan(100);
    }

    for (const rel of ['src/scenes/VillageBuilder.ts', 'src/scenes/DioramaScene.ts', 'src/ui/HudOverlay.ts']) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(txt).not.toMatch(/['"`]\/assets\//);
      expect(txt).not.toMatch(/['"`]public\/assets\//);
    }
  });

  it('keeps terrain custom sampler2D count <= 12, configures 2048px High shadows without shadow.radius, and zero shadow PointLights', () => {
    const sceneSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const fnStart = sceneSrc.indexOf('private async buildTerrainChunksAsync');
    const fnEnd = sceneSrc.indexOf('private buildStaticGroundContactAo');
    const terrainFn = sceneSrc.slice(fnStart, fnEnd);
    const samplerMatches = terrainFn.match(/uniform sampler2D\s+\w+/g) ?? [];
    expect(samplerMatches.length).toBeLessThanOrEqual(12);

    expect(sceneSrc).toContain("gfx === 'high' ? 2048 : 1024");
    expect(sceneSrc).not.toContain('.shadow.radius');
    expect(sceneSrc).toContain('this.partyLight.castShadow = false;');
    expect(sceneSrc).toContain('pl.castShadow = false;');

    const stateSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'WorldProofState.ts'), 'utf8');
    expect(stateSrc).toContain('2048px Shadows');
  });

  it('calibrates Morning (14-18deg), Day (34-38deg), Dusk (9-14deg), and cool #5b7394 Moonlight Night + unblocked Wall badge', () => {
    const elevDeg = (h: number) => {
      const lp = computeTimeLightingParams(h);
      return (Math.atan2(lp.sunElevY, Math.hypot(lp.sunAzimX, lp.sunAzimZ)) * 180) / Math.PI;
    };
    const mDeg = elevDeg(8.5);
    const dDeg = elevDeg(13.0);
    const duDeg = elevDeg(18.75);
    expect(mDeg).toBeGreaterThanOrEqual(14);
    expect(mDeg).toBeLessThanOrEqual(18);
    expect(dDeg).toBeGreaterThanOrEqual(34);
    expect(dDeg).toBeLessThanOrEqual(38);
    expect(duDeg).toBeGreaterThanOrEqual(9);
    expect(duDeg).toBeLessThanOrEqual(14);

    const night = computeTimeLightingParams(22.5);
    expect(night.sunHex).toBe(0x5b7394);
    expect(night.hemiInt).toBeGreaterThanOrEqual(0.42);

    const wall = ASHENFORD_FACILITIES.find((f) => f.id === 'wall')!;
    expect(wall.badgeYOffset).toBeGreaterThanOrEqual(10);
  });

  it('preserves open A* walkability across the authored Ashenford forecourt & extended cobble gate corridor', () => {
    const map = new WorldMap();
    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;
    const exterior = { x: GATE_POS.x, z: GATE_POS.z - 12 };

    expect(findWorldPath(map, exterior, { x: WELL_POS.x, z: 1009 }, 'cart', crew).reachable).toBe(true);
    expect(findWorldPath(map, exterior, { x: 432, z: 1003 }, 'cart', crew).reachable).toBe(true);
    expect(findWorldPath(map, exterior, { x: 370, z: 1024 }, 'cart', crew).reachable).toBe(true);
    expect(findWorldPath(map, exterior, { x: 423, z: 1022 }, 'cart', crew).reachable).toBe(true);
    expect(map.getCobbleWeight(GATE_POS.x, GATE_POS.z - 4)).toBeGreaterThan(0.5);
  });
});
