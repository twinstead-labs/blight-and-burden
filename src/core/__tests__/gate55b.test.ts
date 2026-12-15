import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import { BROKEN_BRIDGE_POS, GATE_POS, WorldMap } from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.5B — Wilderness PBR, Dense 8-Tris Ground Cover, Domain-Warped Water, Dark-Wood Debris & Combat Framing', () => {
  it('uses strictly relative asset URLs in modified scene and helper files', () => {
    const files = [
      'src/scenes/DioramaScene.ts',
      'src/scenes/CombatScene.ts',
      'src/scenes/WaterShader.ts',
      'src/scenes/InstancedHelper.ts',
      'src/core/WorldMap.ts',
    ];
    for (const rel of files) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(text).not.toMatch(/['"`]\/assets\//);
      expect(text).not.toMatch(/['"`]public\/assets\//);
    }
  });

  it('keeps terrain shader custom sampler2D count <= 12 while wiring grass/ash PBR & wet shoreline mask', () => {
    const sceneSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const fnStart = sceneSrc.indexOf('private async buildTerrainChunksAsync');
    const fnEnd = sceneSrc.indexOf('private buildStaticGroundContactAo');
    expect(fnStart).toBeGreaterThan(0);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const terrainFn = sceneSrc.slice(fnStart, fnEnd);

    const samplerMatches = terrainFn.match(/uniform sampler2D\s+\w+/g) ?? [];
    expect(samplerMatches.length).toBeLessThanOrEqual(12);
    expect(terrainFn).toContain('uAlbGrass');
    expect(terrainFn).toContain('uAlbAsh');
    expect(terrainFn).toContain('aWetMask');
    expect(terrainFn).toContain('blight_terrain_unified_55b_fow_v8');
  });

  it('replaces striped water sin/cos bands with domain-warped noise and retains FOW_SLATE_MIST_GLSL', () => {
    const waterSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'WaterShader.ts'), 'utf8');
    expect(waterSrc).toContain('wWarpedRipple');
    expect(waterSrc).toContain('wNoise');
    expect(waterSrc).toContain('FOW_SLATE_MIST_GLSL');
    // Ensure old sin(vWorldXZ) striped bands are gone
    expect(waterSrc).not.toMatch(/sin\(vWorldXZ/);
    expect(waterSrc).not.toMatch(/cos\(vWorldXZ/);
  });

  it('purges legacy Zone 2 red/amethyst mush_* props while preserving Overworld bridge A* connectivity', () => {
    const map = new WorldMap();
    const legacyMush = map.props.filter((p) => p.kind.startsWith('mush_'));
    expect(legacyMush.length).toBe(0);

    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;
    const pathToBridge = findWorldPath(
      map,
      { x: GATE_POS.x, z: GATE_POS.z - 6 },
      { x: BROKEN_BRIDGE_POS.x, z: BROKEN_BRIDGE_POS.z - 18 },
      'cart',
      crew
    );
    expect(pathToBridge.reachable).toBe(true);
    expect(pathToBridge.waypoints.length).toBeGreaterThan(0);
  });

  it('exports calibrateDarkWoodTemplate, clamps instanced roughness >= 0.88, and enforces Combat 44-46deg pitch + dark wood', () => {
    const helperSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'InstancedHelper.ts'), 'utf8');
    expect(helperSrc).toContain('export function calibrateDarkWoodTemplate');
    expect(helperSrc).toContain('Math.max(mat.roughness ?? 0.88, 0.88)');

    const combatSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'CombatScene.ts'), 'utf8');
    expect(combatSrc).toContain('const pitchRad = (45 * Math.PI) / 180');
    expect(combatSrc).toContain('bd.darkFungus ?? bd.mushBolete');
    expect(combatSrc).toContain('mat.vertexColors = false;');
    expect(combatSrc).not.toContain('addInstancedBackdrop(bd.mushAmethyst');
  });
});
