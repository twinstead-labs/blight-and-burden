import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const MIXAMO_CLIP_ALIASES: Record<string, string> = {
  hit_react: 'hit_react_small_form_front',
  hit_react_heavy: 'hit_react_large_form_front',
  idle_warrior: 'idle',
  attack: 'attack_melee',
  cast: 'cast_skill',
};

export const BLOCKED_MIXAMO_CLIPS = new Set<string>(['idle_1', 'idle_warior', 'idle_warrior']);

export function getCrewIdleClipOrder(roleOrRigId: string): readonly string[] {
  switch (roleOrRigId) {
    case 'cook':
    case 'bramwell_brute':
      return ['idle_ready', 'idle'];
    case 'vanguard':
    case 'torin_paladin':
    case 'scout':
    case 'pip_heraklios':
    case 'hunter':
    case 'rowan_erika':
    case 'herbalist':
    case 'oona_arissa':
    case 'tinker':
    case 'tamsin_dreyar':
      return ['idle'];
    default:
      return ['idle', 'idle_ready'];
  }
}

export function normalizeMixamoBoneName(raw: string): string {
  const leaf = raw.includes('|') ? raw.slice(raw.lastIndexOf('|') + 1) : raw;
  const trimmed = leaf.trim();
  const m = /^mixamorig\d*[:_.\-]?(.+)$/i.exec(trimmed);
  if (m) {
    return `mixamorig${m[1]}`;
  }
  return trimmed;
}

export function normalizeMixamoClipName(raw: string): string {
  return raw
    .replace(/\.fbx$/i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function createWorldGltfLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

export function resolveMixamoClip(
  clips: readonly THREE.AnimationClip[],
  requestedName: string
): THREE.AnimationClip | null {
  const rawKey = normalizeMixamoClipName(requestedName);
  const key = BLOCKED_MIXAMO_CLIPS.has(rawKey) ? 'idle' : rawKey;
  const direct = clips.find((c) => c.name === key || normalizeMixamoClipName(c.name) === key);
  if (direct) return direct;
  const aliased = MIXAMO_CLIP_ALIASES[key];
  if (aliased) {
    return clips.find((c) => c.name === aliased || normalizeMixamoClipName(c.name) === aliased) ?? null;
  }
  return null;
}

export interface BoundMixamoRig {
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  matchedTrackRatio: Record<string, number>;
  boneNames: string[];
}

export function bindMixamoClips(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]): BoundMixamoRig {
  const nodeNames = new Set<string>();
  const boneNames: string[] = [];

  root.traverse((obj) => {
    const normalized = normalizeMixamoBoneName(obj.name);
    if (normalized && normalized !== obj.name) {
      obj.name = normalized;
    }
    if (normalized) nodeNames.add(normalized);
    if ((obj as THREE.Bone).isBone) {
      boneNames.push(obj.name);
    }
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      for (const bone of sm.skeleton.bones) {
        const bn = normalizeMixamoBoneName(bone.name);
        if (bn && bn !== bone.name) bone.name = bn;
        if (bn) nodeNames.add(bn);
      }
    }
  });

  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  const matchedTrackRatio: Record<string, number> = {};

  for (const clip of clips) {
    let matched = 0;
    for (const track of clip.tracks) {
      const dotIdx = track.name.indexOf('.');
      const targetNode = dotIdx >= 0 ? track.name.slice(0, dotIdx) : track.name;
      if (nodeNames.has(normalizeMixamoBoneName(targetNode))) {
        matched++;
      }
    }
    matchedTrackRatio[clip.name] = clip.tracks.length > 0 ? matched / clip.tracks.length : 1;
    actions.set(clip.name, mixer.clipAction(clip));
  }

  return { mixer, actions, matchedTrackRatio, boneNames };
}
