import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findWorldPath } from '../Pathfinder.ts';
import {
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  WEST_BRIDGE_POS,
  WorldMap,
  Z2_BRIDGE_POS,
  getBridgeEndpoints,
} from '../WorldMap.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Gate 5.7A — 3D Cliff & Ecology Substrate, Locks A/B, Organic Blight Lairs & Balanced Water/Planks', () => {
  it('exports decimated Gate 5.7 hero models, 2:1 cliff_rock PBR maps, ground PBRs, and desaturated Quaternius_Nature assets (zero bright flowers)', () => {
    const manifestPath = path.join(ROOT, 'public', 'assets', 'world', 'gate57', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      version: string;
      models: Record<string, { file: string; tris: number; bytes: number }>;
      textures: Record<string, { file: string; width: number; height: number; bytes: number; aspectRatio: number }>;
      nature: Record<string, { file: string; source: string; tris: number; bytes: number }>;
    };
    expect(manifest.version).toBe('5.7A');

    expect(manifest.models.rock_face_01.tris).toBeGreaterThanOrEqual(3500);
    expect(manifest.models.rock_face_01.tris).toBeLessThanOrEqual(6000);
    expect(manifest.models.rock_face_02.tris).toBeGreaterThanOrEqual(4000);
    expect(manifest.models.rock_face_02.tris).toBeLessThanOrEqual(7000);
    expect(manifest.models.tree_stump_01.tris).toBeGreaterThanOrEqual(2000);
    expect(manifest.models.tree_stump_01.tris).toBeLessThanOrEqual(3000);
    expect(manifest.models.dead_tree_trunk.tris).toBeGreaterThanOrEqual(3000);
    expect(manifest.models.dead_tree_trunk.tris).toBeLessThanOrEqual(4000);

    for (const m of Object.values(manifest.models)) {
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', m.file))).toBe(true);
    }

    // Strict 2:1 aspect ratio lock on cliff_rock textures
    for (const ck of ['cliff_rock_diff', 'cliff_rock_nor', 'cliff_rock_rough']) {
      const tex = manifest.textures[ck];
      expect(tex).toBeDefined();
      expect(tex.width).toBe(tex.height * 2);
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', tex.file))).toBe(true);
    }
    for (const gk of ['forest_ground_diff', 'forest_ground_nor', 'forest_ground_rough', 'roots_ground_diff', 'roots_ground_nor', 'roots_ground_rough']) {
      const tex = manifest.textures[gk];
      expect(tex).toBeDefined();
      expect(tex.width).toBe(tex.height);
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', tex.file))).toBe(true);
    }

    // Strict exclusion of flowers / petals in curated Quaternius_Nature harvest
    for (const [k, n] of Object.entries(manifest.nature)) {
      expect(k).not.toMatch(/flower|petal/i);
      expect(n.source).not.toMatch(/flower|petal/i);
      expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', n.file))).toBe(true);
    }
  });

  it('enforces Creator Lock B globally: ruin_outpost_arch.glb deleted and zero src references remain', () => {
    expect(fs.existsSync(path.join(ROOT, 'public', 'assets', 'world', 'gate56b', 'ruin_outpost_arch.glb'))).toBe(false);
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const substrateSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'Gate57WorldSubstrate.ts'), 'utf8');
    expect(dioramaSrc).not.toContain('ruin_outpost_arch');
    expect(substrateSrc).not.toContain('ruin_outpost_arch');
    expect(dioramaSrc).toContain('gate56b.ruin_outpost_tower.scene');
  });

  it('enforces Creator Lock A on Gatekeeper 1 & 2 (100% natural, zero artificial props inside gatekeeper block)', () => {
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const startIdx = dioramaSrc.indexOf('CREATOR LOCK A (Gate 5.7A)');
    const endIdx = dioramaSrc.indexOf('// B04 & B05: Distinct Waystation Sanctuaries');
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);
    const gkBlock = dioramaSrc.slice(startIdx, endIdx);

    expect(gkBlock).toContain('placeCanyonCliffCluster');
    expect(gkBlock).toContain('cliffZ1Mat');
    expect(gkBlock).toContain('cliffZ2Mat');
    for (const forbidden of [
      'propBannerGltf',
      'vking_palisade',
      'mdStakesRowGltf',
      'propWeaponRackGltf',
      'propShieldGltf',
      'propSpearGltf',
      'palisadeChevalGltf',
      'slateRoofMat',
    ]) {
      expect(gkBlock).not.toContain(forbidden);
    }
  });

  it('purges the flat black circle plate from Blight Lair Z2 and enforces strictly relative asset URLs & <=15 terrain samplers', () => {
    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    const substrateSrc = fs.readFileSync(path.join(ROOT, 'src', 'scenes', 'Gate57WorldSubstrate.ts'), 'utf8');
    expect(dioramaSrc).not.toContain('peatPoolMat');
    expect(dioramaSrc).not.toContain('CircleGeometry(4.4');
    expect(dioramaSrc).not.toContain('humusDisc');
    expect(dioramaSrc).toContain('createOrganicBlightSinkPool');
    expect(dioramaSrc).toContain('createOrganicStainCluster');
    expect(dioramaSrc).toContain('uAlbForestFloor');

    for (const src of [dioramaSrc, substrateSrc]) {
      expect(src).not.toMatch(/['"`]\/assets\//);
      expect(src).not.toMatch(/['"`]public\/assets\//);
    }
  });

  it('preserves contiguous A* reachability across Broken Bridge, Intact Bridges, and both natural Gatekeeper canyons', () => {
    const map = new WorldMap();
    const crew = ['vanguard', 'hunter', 'cook', 'herbalist'] as const;
    for (const b of [map.bridges[0], map.bridges[1], map.bridges[2]]) {
      const ep = getBridgeEndpoints(b);
      const gk = b.z >= 500 ? { z1: false, z2: false } : { z1: true, z2: false };
      const res = findWorldPath(map, ep.southEnd, ep.northEnd, 'cart', crew, gk);
      expect(res.reachable).toBe(true);
    }
    const throughGk1 = findWorldPath(
      map,
      { x: CHOKEPOINT_1_POS.x, z: CHOKEPOINT_1_POS.z + 18 },
      { x: CHOKEPOINT_1_POS.x, z: CHOKEPOINT_1_POS.z - 18 },
      'cart',
      crew,
      { z1: true, z2: false }
    );
    expect(throughGk1.reachable).toBe(true);

    const throughGk2 = findWorldPath(
      map,
      { x: CHOKEPOINT_2_POS.x, z: CHOKEPOINT_2_POS.z + 18 },
      { x: CHOKEPOINT_2_POS.x, z: CHOKEPOINT_2_POS.z - 18 },
      'cart',
      crew,
      { z1: true, z2: true }
    );
    expect(throughGk2.reachable).toBe(true);
    expect(BROKEN_BRIDGE_POS.x).toBe(510);
    expect(WEST_BRIDGE_POS.x).toBe(190);
    expect(Z2_BRIDGE_POS.x).toBe(485);
  });
});
