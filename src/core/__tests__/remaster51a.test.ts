import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ENEMY_PORTRAIT_SLOTS, SKILL_ICON_SLOTS } from '../../data/combatArtSlots.ts';
import { SPECIALISTS } from '../../data/specialists.ts';
import { applyIdempotentWeathering } from '../../scenes/InstancedHelper.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function assertValidPngOnDisk(relUrl: string): void {
  const cleaned = relUrl.replace(/^\.\//, '');
  const fullPath = path.join(PUBLIC_DIR, cleaned);
  expect(fs.existsSync(fullPath), `Missing PNG asset: ${cleaned}`).toBe(true);
  const buf = fs.readFileSync(fullPath);
  expect(buf.length, `Empty PNG asset: ${cleaned}`).toBeGreaterThan(256);
  expect(buf.subarray(0, 4).equals(PNG_MAGIC), `Invalid PNG signature: ${cleaned}`).toBe(true);
}

describe('Gate 5.1A — Remaster UI Art, Idempotent Weathering & Orphan Hygiene', () => {
  it('resolves all 6 crew portraits, 9 enemy portraits, and 18 skill icons to valid non-empty PNGs on disk', () => {
    const crewIds = Object.keys(SPECIALISTS);
    expect(crewIds).toHaveLength(6);
    for (const id of crewIds) {
      assertValidPngOnDisk(SPECIALISTS[id as keyof typeof SPECIALISTS].portraitPath);
    }

    const enemySlots = Object.values(ENEMY_PORTRAIT_SLOTS);
    expect(enemySlots).toHaveLength(9);
    for (const slot of enemySlots) {
      expect(slot.activeUrl).toBeTruthy();
      assertValidPngOnDisk(slot.activeUrl!);
    }

    const skillSlots = Object.values(SKILL_ICON_SLOTS);
    expect(skillSlots).toHaveLength(18);
    for (const slot of skillSlots) {
      expect(slot.activeUrl).toBeTruthy();
      assertValidPngOnDisk(slot.activeUrl!);
    }
  });

  it('applies mob_warzombie & guard_castle weathering strictly once without cumulative darkening across clones', () => {
    for (const [preset, minRough] of [
      ['mob_warzombie', 0.78],
      ['guard_castle', 0.72],
    ] as const) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const origMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.8 });
      const mesh = new THREE.Mesh(geo, origMat);
      const root = new THREE.Group();
      root.add(mesh);

      const firstCount = applyIdempotentWeathering(root, preset);
      expect(firstCount).toBe(1);

      const weatheredMat = mesh.material as THREE.MeshStandardMaterial;
      expect(weatheredMat).not.toBe(origMat);
      expect(origMat.userData.weatheredApplied).toBeUndefined();
      expect(weatheredMat.userData.weatheredApplied).toBe(true);
      expect(weatheredMat.roughness).toBeGreaterThanOrEqual(minRough);
      expect(weatheredMat.color.r).toBeLessThan(0.9);

      const snapR = weatheredMat.color.r;
      const snapG = weatheredMat.color.g;
      const snapB = weatheredMat.color.b;

      // Repeated call on same root is a strict no-op
      expect(applyIdempotentWeathering(root, preset)).toBe(0);
      expect(weatheredMat.color.r).toBe(snapR);
      expect(weatheredMat.color.g).toBe(snapG);
      expect(weatheredMat.color.b).toBe(snapB);

      // Material clone (as in CombatScene emissive setup) preserves weatheredApplied and stays unmutated
      const clonedMat = weatheredMat.clone();
      const clonedRoot = new THREE.Group();
      clonedRoot.add(new THREE.Mesh(geo, clonedMat));
      expect(applyIdempotentWeathering(clonedRoot, preset)).toBe(0);
      expect(clonedMat.color.r).toBe(snapR);
      expect(clonedMat.color.g).toBe(snapG);
      expect(clonedMat.color.b).toBe(snapB);
    }
  });

  it('removes 4 legacy Overworld BGM files while preserving active bgm_battle.ogg and active item icons', () => {
    for (const removedBgm of ['bgm_explore_z1.ogg', 'bgm_mire_z2.ogg', 'bgm_ash_z3.ogg', 'bgm_village.ogg']) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'audio', removedBgm))).toBe(false);
    }
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'audio', 'bgm_battle.ogg'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'icons', 'items', 'blight_core.png'))).toBe(true);
  });
});
