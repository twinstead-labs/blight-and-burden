import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyIdempotentWeathering } from '../../scenes/InstancedHelper.ts';
import { StylizedWindGrass } from '../../scenes/StylizedWindGrass.ts';

const WORLD_DIR = path.resolve(process.cwd(), 'public', 'assets', 'world');

function assertValidWebp(relPath: string): void {
  const fullPath = path.join(WORLD_DIR, relPath);
  expect(fs.existsSync(fullPath), `Missing WebP asset: ${relPath}`).toBe(true);
  const buf = fs.readFileSync(fullPath);
  expect(buf.length, `Too small WebP asset: ${relPath}`).toBeGreaterThan(512);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(buf.subarray(8, 12).toString('ascii')).toBe('WEBP');
}

describe('Gate 5.1B — Wartales 3D World Remaster, DoubleSide Foliage & ACES Calibration', () => {
  it('contains all 14 PBR WebP terrain/Ashenford maps (including neutral grey stone) and clean sliced sprites without blight_fissure_glow', () => {
    const texStems = [
      'mossy_ground_albedo',
      'mossy_ground_nor',
      'dusty_road_albedo',
      'dusty_road_nor',
      'craggy_cliff_albedo',
      'craggy_cliff_nor',
      'mire_mud_albedo',
      'mire_mud_nor',
      'ashenford_plaster_albedo',
      'ashenford_plaster_nor',
      'ashenford_roof_albedo',
      'ashenford_roof_nor',
      'ashenford_stone_albedo',
      'ashenford_stone_nor',
    ];
    for (const s of texStems) {
      assertValidWebp(path.join('textures', `${s}.webp`));
    }

    const spriteStems = [
      'door_1',
      'door_2',
      'window_day',
      'window_night_glow',
      'village_door_window_atlas',
      'mist_wisp_soft',
      'cart_rut_decal',
    ];
    for (const s of spriteStems) {
      assertValidWebp(path.join('sprites', `${s}.webp`));
    }
    expect(fs.existsSync(path.join(WORLD_DIR, 'sprites', 'blight_fissure_glow.webp'))).toBe(false);
  });

  it('validates all 16 remaster GLBs + all 12 un-simplified biome_treegen GLBs, minY=0 grounding, and FogOfWar pure slate-mix shader', () => {
    const manifestPath = path.join(WORLD_DIR, 'remaster', 'remaster_manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(manifest.version).toBe('5.1D-2');
    expect(manifest.models).toHaveLength(16);
    expect(manifest.biome).toHaveLength(12);
    expect(fs.existsSync(path.join(WORLD_DIR, 'biome', 'lichen-reindeer.glb'))).toBe(false);

    for (const b of manifest.biome) {
      const fullPath = path.join(WORLD_DIR, b.path);
      expect(fs.existsSync(fullPath), `Missing biome GLB: ${b.path}`).toBe(true);
      expect(b.tris).toBe(b.rawTris);
      expect(b.bbox.min[1], `${b.file} should be grounded at minY=0`).toBeGreaterThanOrEqual(-0.02);
    }

    const fowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'scenes', 'FogOfWar.ts'), 'utf8');
    expect(fowSrc).toContain('mix(fowRevealed, slateMistColor, shroud)');
    expect(fowSrc).not.toContain('gl_FragColor.rgb * 0.08');

    const triCaps: Record<string, number> = {
      conifer_fir: 2600,
      conifer_pine: 2600,
      conifer_dead_1: 1200,
      conifer_dead_2: 700,
      oak_green: 3000,
      oak_autumn: 2400,
      cliff_craggy_a: 2200,
      cliff_craggy_b: 2200,
      cliff_craggy_c: 2200,
      stone_arch_bridge: 14000,
      ashenford_tower: 6000,
      ashenford_wall_segment: 3000,
      ruined_watchtower: 11000,
      sunken_outpost: 10000,
      overgrown_wagon: 9500,
      siege_cannon: 16000,
    };

    for (const m of manifest.models) {
      const fullPath = path.join(WORLD_DIR, m.path);
      expect(fs.existsSync(fullPath), `Missing remaster GLB: ${m.path}`).toBe(true);
      expect(m.bbox.min[1], `${m.id} should be grounded at minY=0`).toBeGreaterThanOrEqual(-0.01);
      expect(m.tris, `${m.id} exceeds triangle budget`).toBeLessThanOrEqual(triCaps[m.id]);

      const glbBuf = fs.readFileSync(fullPath);
      expect(glbBuf.subarray(0, 4).toString('ascii')).toBe('glTF');
      expect(glbBuf.includes('KHR_materials_pbrSpecularGlossiness')).toBe(false);
    }

    const bridge = manifest.models.find((m: { id: string }) => m.id === 'stone_arch_bridge');
    expect(bridge.deckYRatio).toBeGreaterThanOrEqual(0.75);
    expect(bridge.deckYRatio).toBeLessThanOrEqual(0.92);
  });

  it('configures StylizedWindGrass with DoubleSide, shadowless flags, and cutout alphaTest', () => {
    const grass = new StylizedWindGrass({
      heightFn: () => 0,
      acceptFn: () => ({ ok: true }),
      fogUniforms: {
        uFogTex: { value: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) as unknown as THREE.CanvasTexture },
        uWorldSize: { value: new THREE.Vector2(800, 1120) },
        uFogColor: { value: new THREE.Color(0x9bb4c4) },
        uPartyPos: { value: new THREE.Vector2(400, 968) },
        uVisionRadius: { value: 40 },
        uDayFactor: { value: 1 },
      },
    });

    const meshes: THREE.InstancedMesh[] = [];
    grass.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        meshes.push(obj as THREE.InstancedMesh);
      }
    });
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(false);
      expect(mesh.receiveShadow).toBe(false);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      expect(mat.side).toBe(THREE.DoubleSide);
      expect(mat.alphaTest).toBeGreaterThanOrEqual(0.4);
      expect(mat.transparent).toBe(false);
    }
    grass.dispose();
  });

  it('preserves post-ACES calibrated idempotent weathering without crushing to black', () => {
    for (const preset of ['mob_warzombie', 'guard_castle'] as const) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.9 });
      const root = new THREE.Group();
      root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));

      expect(applyIdempotentWeathering(root, preset)).toBe(1);
      const weathered = (root.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
      expect(weathered.color.r).toBeGreaterThanOrEqual(0.62);
      expect(weathered.color.r).toBeLessThan(0.85);
      expect(applyIdempotentWeathering(root, preset)).toBe(0);
    }
  });
});
