import * as THREE from 'three';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';

function buildCrossedCardGeometry(width: number, height: number, cellWidthU: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  // Two crossed quads (0 deg & 90 deg) with slight top flare for rich oblique readability
  const flare = 0.04;
  const pos = new Float32Array([
    // Card A (along X)
    -hw, 0, 0,
    hw, 0, 0,
    hw + flare, height, flare * 0.5,
    -hw - flare, height, flare * 0.5,
    // Card B (along Z)
    0, 0, -hw,
    0, 0, hw,
    -flare * 0.5, height, hw + flare,
    -flare * 0.5, height, -hw - flare,
  ]);

  const norm = new Float32Array([
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
  ]);

  const u0 = 0.004;
  const u1 = Math.max(u0 + 0.05, cellWidthU - 0.004);
  const uv = new Float32Array([
    u0, 0, u1, 0, u1, 1, u0, 1,
    u0, 0, u1, 0, u1, 1, u0, 1,
  ]);

  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
  ]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  return g;
}

export interface StylizedWindGrassOptions {
  heightFn: (x: number, z: number) => number;
  acceptFn: (x: number, z: number) => { ok: boolean; tintHex?: number; scaleMult?: number };
  fogUniforms: FogUniforms;
  grassAtlasTex?: THREE.Texture;
  radius?: number;
  cellSize?: number;
}

interface GrassLayerRuntime {
  mesh: THREE.InstancedMesh;
  uvAttr: THREE.InstancedBufferAttribute;
  uvOffsets: Float32Array;
  perCell: number;
  maxInstances: number;
  layerIndex: number;
  count: number;
}

/**
 * Adapted 2-layer world-snapped instanced wind grass:
 * Double-sided shadowless crossed alpha-cutout cards using the painted Wartales tuft atlas,
 * deterministic world cell coordinates (zero popping), GPU wind sway, and radial boundary scale fade.
 */
export class StylizedWindGrass extends THREE.Group {
  private readonly heightFn: (x: number, z: number) => number;
  private readonly acceptFn: (x: number, z: number) => { ok: boolean; tintHex?: number; scaleMult?: number };
  private readonly radius: number;
  private readonly cellSize: number;
  private readonly hasAtlasTex: boolean;

  private readonly uWindTime = { value: 0 };
  private readonly uWindStrength = { value: 1.0 };
  private readonly uGrassCenter = { value: new THREE.Vector2(400, 968) };
  private readonly uOuterRadius = { value: 52.0 };

  private readonly grassLayers: GrassLayerRuntime[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  private densityScale = 1.0;
  private maxTotalClumps: number | null = null;
  private lastCellX = Number.NaN;
  private lastCellZ = Number.NaN;

  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat = new THREE.Matrix4();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _col = new THREE.Color();

  constructor(opts: StylizedWindGrassOptions) {
    super();
    this.heightFn = opts.heightFn;
    this.acceptFn = opts.acceptFn;
    this.radius = opts.radius ?? 52;
    this.cellSize = opts.cellSize ?? 6;
    this.uOuterRadius.value = this.radius;
    this.hasAtlasTex = Boolean(opts.grassAtlasTex);

    const specs = [
      { width: 1.08, height: 0.90, perCell: 18 },
      { width: 1.36, height: 1.14, perCell: 6 },
    ];

    const cellU = this.hasAtlasTex ? 1 / 3 : 1.0;

    specs.forEach((spec, k) => {
      const geom = buildCrossedCardGeometry(spec.width, spec.height, cellU);
      const maxInstances = Math.ceil(Math.PI * Math.pow(this.radius / this.cellSize + 1.5, 2) * spec.perCell * 1.35);
      const uvOffsets = new Float32Array(maxInstances);
      const uvAttr = new THREE.InstancedBufferAttribute(uvOffsets, 1);
      geom.setAttribute('aUvOffset', uvAttr);
      this.geometries.push(geom);

      const mat = new THREE.MeshStandardMaterial({
        map: opts.grassAtlasTex ?? null,
        color: this.hasAtlasTex ? 0xffffff : 0x8da952,
        vertexColors: false,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      mat.customProgramCacheKey = () => `wind_grass_cards_${this.hasAtlasTex ? 'tex' : 'flat'}_l${k}`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = this.uWindTime;
        shader.uniforms.uWindStrength = this.uWindStrength;
        shader.uniforms.uGrassCenter = this.uGrassCenter;
        shader.uniforms.uOuterRadius = this.uOuterRadius;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute float aUvOffset;
            varying float vGrassHeightFrac;
            uniform float uWindTime;
            uniform float uWindStrength;
            uniform vec2 uGrassCenter;
            uniform float uOuterRadius;`
          )
          .replace(
            '#include <uv_vertex>',
            `#include <uv_vertex>
            #ifdef USE_MAP
              vMapUv.x += aUvOffset;
            #endif
            vGrassHeightFrac = clamp(uv.y, 0.0, 1.0);`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec4 grassWp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float radialFade = 1.0 - smoothstep(uOuterRadius - 10.0, uOuterRadius, distance(grassWp.xz, uGrassCenter));
            transformed *= radialFade;
            float tipWeight = smoothstep(0.10, 1.0, uv.y);
            float sway = (sin(uWindTime * 1.7 + grassWp.x * 0.35 + grassWp.z * 0.27) * 0.14 + sin(uWindTime * 3.1 + grassWp.x * 0.9) * 0.04) * uWindStrength;
            transformed.x += sway * tipWeight;
            transformed.z += sway * 0.6 * tipWeight;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying float vGrassHeightFrac;`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 baseGroundTint = diffuseColor.rgb * 0.50 + vec3(0.16, 0.22, 0.11);
            diffuseColor.rgb = mix(baseGroundTint, diffuseColor.rgb * 1.18, smoothstep(0.0, 0.68, vGrassHeightFrac));`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            totalEmissiveRadiance += diffuseColor.rgb * 0.16;`
          );
      };
      applyFogOfWar(mat, opts.fogUniforms);
      this.materials.push(mat);

      const mesh = new THREE.InstancedMesh(geom, mat, maxInstances);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.count = 0;
      this.add(mesh);

      this.grassLayers.push({
        mesh,
        uvAttr,
        uvOffsets,
        perCell: spec.perCell,
        maxInstances,
        layerIndex: k,
        count: 0,
      });
    });
  }

  public setDensity(scale: number, forceRebuild = false): void {
    const next = Math.max(0.15, Math.min(1.5, scale));
    if (Math.abs(next - this.densityScale) < 0.01 && !forceRebuild) return;
    this.densityScale = next;
    this.lastCellX = Number.NaN;
    this.lastCellZ = Number.NaN;
  }

  public setMaxTotalClumps(cap: number | null): void {
    if (this.maxTotalClumps === cap) return;
    this.maxTotalClumps = cap;
    this.lastCellX = Number.NaN;
    this.lastCellZ = Number.NaN;
  }

  public getActiveCount(): number {
    let sum = 0;
    for (const l of this.grassLayers) sum += l.count;
    return sum;
  }

  public rebuild(centerX: number, centerZ: number): void {
    const C = this.cellSize;
    const R = this.radius;
    const rSq = R * R;
    const gx = Math.floor(centerX / C);
    const gz = Math.floor(centerZ / C);
    const cr = Math.ceil(R / C);

    for (const layer of this.grassLayers) {
      let writeIdx = 0;
      const perCell = Math.max(2, Math.round(layer.perCell * this.densityScale));
      const layerCap =
        this.maxTotalClumps !== null
          ? Math.max(10, Math.round(this.maxTotalClumps * (layer.layerIndex === 0 ? 0.76 : 0.24)))
          : layer.maxInstances;
      const effectiveCap = Math.min(layer.maxInstances, layerCap);

      for (let ix = gx - cr; ix <= gx + cr && writeIdx < effectiveCap; ix++) {
        for (let iz = gz - cr; iz <= gz + cr && writeIdx < effectiveCap; iz++) {
          const cellMidDx = (ix + 0.5) * C - centerX;
          const cellMidDz = (iz + 0.5) * C - centerZ;
          if (cellMidDx * cellMidDx + cellMidDz * cellMidDz > rSq) continue;

          for (let t = 0; t < perCell && writeIdx < effectiveCap; t++) {
            // Strictly world-snapped deterministic hash keyed on (ix, iz, t, k) -> zero popping
            const hRaw = Math.sin(ix * 127.1 + iz * 311.7 + t * 74.7 + layer.layerIndex * 19.19) * 43758.5453;
            const f1 = Math.abs(hRaw) % 1;
            const f2 = Math.abs(hRaw * 7.13) % 1;
            const f3 = Math.abs(hRaw * 3.17) % 1;

            const wx = (ix + f1) * C;
            const wz = (iz + f2) * C;
            if ((wx - centerX) * (wx - centerX) + (wz - centerZ) * (wz - centerZ) > rSq) continue;

            const verdict = this.acceptFn(wx, wz);
            if (!verdict.ok) continue;

            const wy = this.heightFn(wx, wz);
            this._pos.set(wx, wy - 0.04, wz);
            this._quat.setFromAxisAngle(this._up, f3 * Math.PI * 2);
            const sc = (0.82 + f3 * 0.42) * (verdict.scaleMult ?? 1.0);
            this._scale.set(sc, sc * (0.86 + f2 * 0.28), sc);
            this._mat.compose(this._pos, this._quat, this._scale);
            layer.mesh.setMatrixAt(writeIdx, this._mat);

            this._col.setHex(verdict.tintHex ?? 0xffffff);
            layer.mesh.setColorAt(writeIdx, this._col);

            if (this.hasAtlasTex) {
              const variantIdx = Math.floor(f1 * 3) % 3;
              layer.uvOffsets[writeIdx] = variantIdx / 3;
            } else {
              layer.uvOffsets[writeIdx] = 0;
            }
            writeIdx++;
          }
        }
      }

      layer.count = writeIdx;
      layer.mesh.count = writeIdx;
      layer.mesh.visible = writeIdx > 0;
      if (writeIdx > 0) {
        layer.mesh.instanceMatrix.needsUpdate = true;
        layer.uvAttr.needsUpdate = true;
        if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public updateWindAndCenter(dt: number, centerX: number, centerZ: number, force = false): void {
    this.uWindTime.value += dt;
    this.uGrassCenter.value.set(centerX, centerZ);

    const gx = Math.floor(centerX / this.cellSize);
    const gz = Math.floor(centerZ / this.cellSize);
    if (force || gx !== this.lastCellX || gz !== this.lastCellZ) {
      this.lastCellX = gx;
      this.lastCellZ = gz;
      this.rebuild(centerX, centerZ);
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
