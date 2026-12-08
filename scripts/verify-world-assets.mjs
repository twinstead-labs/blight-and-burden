import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder as GltfMeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder as ThreeMeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const ROOT = process.cwd();
const WORLD_DIR = path.join(ROOT, 'public', 'assets', 'world');
const BUDGET_BYTES = 110 * 1024 * 1024;

if (typeof globalThis.self === 'undefined') {
  globalThis.self = globalThis;
}
if (typeof globalThis.createImageBitmap === 'undefined') {
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
}

function normalizeMixamoBoneName(raw) {
  const leaf = raw.includes('|') ? raw.slice(raw.lastIndexOf('|') + 1) : raw;
  const trimmed = leaf.trim();
  const m = /^mixamorig\d*[:_.\-]?(.+)$/i.exec(trimmed);
  return m ? `mixamorig${m[1]}` : trimmed;
}

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

async function loadThreeGlb(loader, filePath) {
  const buf = fs.readFileSync(filePath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return loader.parseAsync(ab, '');
}

function measureSkinnedBounds(root) {
  root.updateMatrixWorld(true);
  let minY = Infinity;
  let maxY = -Infinity;
  let hasNaN = false;
  let vertCount = 0;

  const v = new THREE.Vector3();
  root.traverse((obj) => {
    const m = obj;
    if (!m.isMesh || !m.geometry) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;

    if (m.isSkinnedMesh && m.skeleton) {
      m.skeleton.update();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        m.applyBoneTransform(i, v);
        v.applyMatrix4(m.matrixWorld);
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
          hasNaN = true;
          continue;
        }
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
        vertCount++;
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
          hasNaN = true;
          continue;
        }
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
        vertCount++;
      }
    }
  });

  return { minY, maxY, height: maxY - minY, hasNaN, vertCount };
}

function computeClipMatchRatio(root, clip) {
  const nodeNames = new Set();
  root.traverse((o) => {
    if (o.name) nodeNames.add(o.name);
  });
  let totalCore = 0;
  let matchedCore = 0;
  let matchedAll = 0;
  for (const t of clip.tracks) {
    const dot = t.name.indexOf('.');
    const bone = dot >= 0 ? t.name.slice(0, dot) : t.name;
    const isFinger = /Hand(Thumb|Index|Middle|Ring|Pinky)\d+$/i.test(bone);
    const has = nodeNames.has(bone);
    if (has) matchedAll++;
    if (!isFinger) {
      totalCore++;
      if (has) matchedCore++;
    }
  }
  return {
    coreRatio: totalCore > 0 ? matchedCore / totalCore : 1,
    allRatio: clip.tracks.length > 0 ? matchedAll / clip.tracks.length : 1,
  };
}

async function verifyAll() {
  const manifestPath = path.join(WORLD_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json at ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // 1. Verify disk files, extensions, and <= 110 MB world asset budget
  const allFiles = walkFiles(WORLD_DIR);
  let totalBytes = 0;
  for (const f of allFiles) {
    if (/\.(fbx|wav|exr|jpg|jpeg|blend|obj|mtl)$/i.test(f)) {
      throw new Error(`Disallowed raw file found in public/assets/world/: ${f}`);
    }
    totalBytes += fs.statSync(f).size;
  }
  if (totalBytes > BUDGET_BYTES) {
    throw new Error(`Budget exceeded: ${totalBytes} bytes > ${BUDGET_BYTES} bytes`);
  }

  // 2. Validate textures and normalized bone names across all GLBs
  await GltfMeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': GltfMeshoptDecoder,
  });

  const glbFiles = allFiles.filter((f) => f.endsWith('.glb'));
  let checkedTextures = 0;
  for (const glb of glbFiles) {
    const doc = await io.read(glb);
    for (const node of doc.getRoot().listNodes()) {
      const n = node.getName();
      if (/^mixamorig\d+/i.test(n) || /^mixamorig[:_.\-]/i.test(n)) {
        throw new Error(`Unnormalized Mixamo bone "${n}" in ${path.relative(WORLD_DIR, glb)}`);
      }
      if (normalizeMixamoBoneName(n) !== n && /mixamorig/i.test(n)) {
        throw new Error(`Bone mismatch "${n}" in ${path.relative(WORLD_DIR, glb)}`);
      }
    }
    for (const tex of doc.getRoot().listTextures()) {
      const img = tex.getImage();
      if (!img || img.length === 0) {
        throw new Error(`Empty texture buffer in ${path.relative(WORLD_DIR, glb)}`);
      }
      const meta = await sharp(Buffer.from(img)).metadata();
      if (!meta.width || !meta.height) {
        throw new Error(`Corrupt texture in ${path.relative(WORLD_DIR, glb)}`);
      }
      checkedTextures++;
    }
  }

  // Verify Poly Haven WebP files (1024px albedos & 1024px normal maps)
  let checkedNormals = 0;
  for (const tSet of manifest.textures) {
    for (const rel of [tSet.albedo, tSet.roughness, tSet.normal].filter(Boolean)) {
      const meta = await sharp(path.join(WORLD_DIR, rel)).metadata();
      if (!meta.width || !meta.height || meta.format !== 'webp') {
        throw new Error(`Invalid Poly Haven WebP texture: ${rel}`);
      }
      if (rel === tSet.albedo && (meta.width !== 1024 || meta.height !== 1024)) {
        throw new Error(`Expected 1024x1024 albedo texture: ${rel} (got ${meta.width}x${meta.height})`);
      }
      if (rel === tSet.normal) {
        if (meta.width !== 1024 || meta.height !== 1024) {
          throw new Error(`Expected 1024x1024 normal texture: ${rel} (got ${meta.width}x${meta.height})`);
        }
        checkedNormals++;
      }
      checkedTextures++;
    }
  }
  if (checkedNormals < 3) {
    throw new Error(`Expected at least 3 Poly Haven 1K normal maps, found ${checkedNormals}`);
  }

  // 3. Three.js Runtime Verification: 18 Mixamo Characters + Shared Clips
  await ThreeMeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(ThreeMeshoptDecoder);

  const clipsGltf = await loadThreeGlb(loader, path.join(WORLD_DIR, manifest.animations.path));
  const clips = clipsGltf.animations;
  const idleClip = clips.find((c) => c.name === 'idle');
  const walkClip = clips.find((c) => c.name === 'walk');
  const combatCrewClip = clips.find((c) => c.name === 'attack_melee');
  const combatMobClip = clips.find((c) => c.name === 'mob_punch');
  if (!idleClip || !walkClip || !combatCrewClip || !combatMobClip) {
    throw new Error('Missing core Mixamo clips (idle, walk, attack_melee, or mob_punch)');
  }

  console.log('\n=== Mixamo 18-Character Rig & Animated Bounds Verification ===');
  console.log('ID                   | Role  | Tris |    KB | Idle% | Walk% | Cbt% | MinY(I/W)     | Height(I/W)');
  console.log('---------------------+-------+------+-------+-------+-------+------+---------------+-------------');

  for (const ch of manifest.characters) {
    const gltf = await loadThreeGlb(loader, path.join(WORLD_DIR, ch.path));
    const root = gltf.scene;
    const combatClip = ch.role === 'mob' ? combatMobClip : combatCrewClip;

    const idleMatch = computeClipMatchRatio(root, idleClip);
    const walkMatch = computeClipMatchRatio(root, walkClip);
    const combatMatch = computeClipMatchRatio(root, combatClip);

    if (idleMatch.coreRatio < 0.9 || walkMatch.coreRatio < 0.9 || combatMatch.coreRatio < 0.9) {
      throw new Error(
        `${ch.id} core humanoid bone match below 90%: idle=${(idleMatch.coreRatio * 100).toFixed(1)}%, walk=${(walkMatch.coreRatio * 100).toFixed(1)}%, combat=${(combatMatch.coreRatio * 100).toFixed(1)}%`
      );
    }

    const mixerIdle = new THREE.AnimationMixer(root);
    mixerIdle.clipAction(idleClip).play();
    mixerIdle.update(0.5);
    const bIdle = measureSkinnedBounds(root);
    mixerIdle.stopAllAction();

    const mixerWalk = new THREE.AnimationMixer(root);
    mixerWalk.clipAction(walkClip).play();
    mixerWalk.update(0.5);
    const bWalk = measureSkinnedBounds(root);
    mixerWalk.stopAllAction();

    if (bIdle.hasNaN || bWalk.hasNaN) {
      throw new Error(`${ch.id} produced NaN transformed vertices after animation`);
    }
    if (bIdle.minY < -0.15 || bIdle.minY > 0.15 || bWalk.minY < -0.15 || bWalk.minY > 0.15) {
      throw new Error(`${ch.id} feet ungrounded: idle minY=${bIdle.minY.toFixed(3)}, walk minY=${bWalk.minY.toFixed(3)}`);
    }

    const isBoss = ch.role === 'boss';
    if (isBoss) {
      if (bIdle.height < 2.2 || bWalk.height < 2.2) {
        throw new Error(`${ch.id} boss height sank below 2.20m: idle=${bIdle.height.toFixed(2)}m, walk=${bWalk.height.toFixed(2)}m`);
      }
    } else if (bIdle.height < 1.55 || bIdle.height > 2.15 || bWalk.height < 1.55 || bWalk.height > 2.15) {
      throw new Error(`${ch.id} human height out of range [1.55..2.15]: idle=${bIdle.height.toFixed(2)}m, walk=${bWalk.height.toFixed(2)}m`);
    }

    console.log(
      `${ch.id.padEnd(20)} | ${ch.role.padEnd(5)} | ${String(ch.tris).padStart(4)} | ${(ch.bytes / 1024).toFixed(1).padStart(5)} | ${(idleMatch.coreRatio * 100).toFixed(0).padStart(4)}% | ${(walkMatch.coreRatio * 100).toFixed(0).padStart(4)}% | ${(combatMatch.coreRatio * 100).toFixed(0).padStart(3)}% | ${bIdle.minY.toFixed(2)} / ${bWalk.minY.toFixed(2)} | ${bIdle.height.toFixed(2)}m / ${bWalk.height.toFixed(2)}m`
    );
  }

  // 4. Three.js Runtime Verification: 4 Quaternius Modular NPCs + Quaternius Idle_Loop & Walk_Loop
  const qAnimsGltf = await loadThreeGlb(loader, path.join(WORLD_DIR, 'npcs', manifest.quaterniusAnims.file));
  const qIdle = qAnimsGltf.animations.find((c) => c.name === 'Idle_Loop');
  const qWalk = qAnimsGltf.animations.find((c) => c.name === 'Walk_Loop');
  if (!qIdle || !qWalk) {
    throw new Error('Missing Idle_Loop or Walk_Loop in quaternius_anims.glb');
  }

  console.log('\n=== Quaternius 4-NPC Head Injection & Animation Verification ===');
  for (const npc of manifest.npcs) {
    const gltf = await loadThreeGlb(loader, path.join(WORLD_DIR, npc.path));
    const root = gltf.scene;
    let hasHeadBone = false;
    let hasSkinMat = false;
    root.traverse((o) => {
      if (o.name === 'Head') hasHeadBone = true;
      if (o.isMesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some((m) => m.name === 'NPC_Skin')) hasSkinMat = true;
      }
    });
    if (!hasHeadBone || !hasSkinMat) {
      throw new Error(`${npc.file} missing injected Head geometry or Head bone`);
    }

    const idleMatch = computeClipMatchRatio(root, qIdle);
    const walkMatch = computeClipMatchRatio(root, qWalk);
    if (idleMatch.allRatio < 0.9 || walkMatch.allRatio < 0.9) {
      throw new Error(`${npc.file} Quaternius track match < 90% (${(idleMatch.allRatio * 100).toFixed(1)}% / ${(walkMatch.allRatio * 100).toFixed(1)}%)`);
    }

    const mIdle = new THREE.AnimationMixer(root);
    mIdle.clipAction(qIdle).play();
    mIdle.update(0.5);
    const bIdle = measureSkinnedBounds(root);
    mIdle.stopAllAction();

    const mWalk = new THREE.AnimationMixer(root);
    mWalk.clipAction(qWalk).play();
    mWalk.update(0.5);
    const bWalk = measureSkinnedBounds(root);
    mWalk.stopAllAction();

    if (bIdle.hasNaN || bWalk.hasNaN || bIdle.maxY < 1.55 || bIdle.minY < -0.15 || bIdle.minY > 0.15) {
      throw new Error(`${npc.file} invalid bounds after animation: minY=${bIdle.minY.toFixed(2)}, maxY=${bIdle.maxY.toFixed(2)}`);
    }

    console.log(
      `${npc.file.padEnd(20)} | Tris:${String(npc.tris).padStart(4)} | ${(npc.bytes / 1024).toFixed(1)} KB | Idle:${(idleMatch.allRatio * 100).toFixed(0)}% Walk:${(walkMatch.allRatio * 100).toFixed(0)}% | Head MaxY: ${bIdle.maxY.toFixed(2)}m | PASS`
    );
  }

  console.log(`\nALL VERIFICATION CHECKS PASSED:`);
  console.log(`  Mixamo Characters: ${manifest.characters.length}/18 PASS`);
  console.log(`  Mixamo Clips:      ${manifest.animations.clips.length} (${(manifest.animations.bytes / 1024).toFixed(1)} KB)`);
  console.log(`  Quaternius NPCs:   ${manifest.npcs.length}/4 PASS`);
  console.log(`  Verified Textures: ${checkedTextures} (incl. ${checkedNormals} 1K normal maps)`);
  console.log(`  Total Bundle Size: ${(totalBytes / 1048576).toFixed(2)} MB / 110.00 MB limit`);
}

verifyAll().catch((err) => {
  console.error('Verification FAILED:', err);
  process.exit(1);
});
