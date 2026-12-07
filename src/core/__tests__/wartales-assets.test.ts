import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  bindMixamoClips,
  MIXAMO_CLIP_ALIASES,
  normalizeMixamoBoneName,
  normalizeMixamoClipName,
  resolveMixamoClip,
} from '../WartalesAssetLoader.ts';

describe('Gate 3.0A WartalesAssetLoader & Manifest Verification', () => {
  it('normalizes inconsistent Mixamo bone prefixes and clip names uniformly', () => {
    expect(normalizeMixamoBoneName('mixamorig:Hips')).toBe('mixamorigHips');
    expect(normalizeMixamoBoneName('mixamorig1:Spine1')).toBe('mixamorigSpine1');
    expect(normalizeMixamoBoneName('mixamorig5:LeftUpLeg')).toBe('mixamorigLeftUpLeg');
    expect(normalizeMixamoBoneName('Armature|mixamorig9:Head')).toBe('mixamorigHead');
    expect(normalizeMixamoBoneName('mixamorigRightHand')).toBe('mixamorigRightHand');

    expect(normalizeMixamoClipName('Idle 1.fbx')).toBe('idle_1');
    expect(normalizeMixamoClipName('idle_warior.fbx')).toBe('idle_warior');
    expect(normalizeMixamoClipName('attack_melee_inward_slash.fbx')).toBe('attack_melee_inward_slash');
  });

  it('resolves canonical clip aliases cleanly', () => {
    const clips = [
      new THREE.AnimationClip('idle', 1, []),
      new THREE.AnimationClip('hit_react_small_form_front', 1, []),
      new THREE.AnimationClip('hit_react_large_form_front', 1, []),
      new THREE.AnimationClip('idle_warior', 1, []),
    ];
    expect(MIXAMO_CLIP_ALIASES.hit_react).toBe('hit_react_small_form_front');
    expect(resolveMixamoClip(clips, 'hit_react')?.name).toBe('hit_react_small_form_front');
    expect(resolveMixamoClip(clips, 'hit_react_heavy')?.name).toBe('hit_react_large_form_front');
    expect(resolveMixamoClip(clips, 'idle_warrior')?.name).toBe('idle_warior');

    const rig = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'mixamorig5:Hips';
    rig.add(bone);
    const clipWithTrack = new THREE.AnimationClip('idle', 1, [
      new THREE.QuaternionKeyframeTrack('mixamorigHips.quaternion', [0], [0, 0, 0, 1]),
    ]);
    const bound = bindMixamoClips(rig, [clipWithTrack]);
    expect(bone.name).toBe('mixamorigHips');
    expect(bound.matchedTrackRatio.idle).toBe(1);
  });

  it('validates generated public/assets/wartales/manifest.json budget and inventory', () => {
    const manifestPath = path.join(process.cwd(), 'public', 'assets', 'wartales', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(manifest.bonePrefix).toBe('mixamorig');
    expect(manifest.totalBytes).toBeLessThanOrEqual(9 * 1024 * 1024);
    expect(manifest.characters.length).toBe(18);
    expect(manifest.npcs.length).toBe(4);
    expect(manifest.animals.length).toBe(6);
    expect(manifest.textures.length).toBe(7);
    expect(manifest.textures.map((t: { id: string }) => t.id)).toEqual(
      expect.arrayContaining(['aerial_grass_rock', 'coast_sand_rocks_02', 'cobblestone_floor_001'])
    );
    const treeFiles = manifest.nature.filter((n: { file: string }) => /Pine_|CommonTree_|TwistedTree_|DeadTree_/.test(n.file));
    expect(treeFiles.length).toBe(8);
    for (const tr of treeFiles) {
      expect(tr.tris).toBeLessThanOrEqual(750);
    }
    expect(manifest.animations.bytes).toBeLessThanOrEqual(1.5 * 1024 * 1024);
    expect(manifest.animations.clips).toContain('idle');
    expect(manifest.animations.clips).toContain('walk');
    expect(manifest.animations.clips).toContain('death');
  });
});
