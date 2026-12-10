import * as THREE from 'three';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildClumpGeometry(height: number, blades: number, rootHex: string, tipHex: string, seed: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];

  const cRoot = new THREE.Color(rootHex);
  const cMid = new THREE.Color(rootHex).lerp(new THREE.Color(tipHex), 0.58);
  const cTip = new THREE.Color(tipHex);
  const rand = mulberry32(seed);

  const pushTri = (
    ax: number, ay: number, az: number, ca: THREE.Color,
    bx: number, by: number, bz: number, cb: THREE.Color,
    cx: number, cy: number, cz: number, cc: THREE.Color
  ) => {
    // Front winding + back winding both keep upward normal (0, 1, 0) with FrontSide -> zero black backfaces
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    pos.push(ax, ay, az, cx, cy, cz, bx, by, bz);
    for (let k = 0; k < 6; k++) norm.push(0, 1, 0);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
    col.push(ca.r, ca.g, ca.b, cc.r, cc.g, cc.b, cb.r, cb.g, cb.b);
  };

  for (let i = 0; i < blades; i++) {
    const a = rand() * Math.PI;
    const ox = (rand() - 0.5) * 0.48;
    const oz = (rand() - 0.5) * 0.48;
    const hh = height * (0.62 + rand() * 0.62);
    const w = 0.052 + rand() * 0.024;
    const la = rand() * Math.PI * 2;
    const lean = 0.12 + rand() * 0.28;
    const dx = Math.cos(a) * w;
    const dz = Math.sin(a) * w;
    const mx = ox + Math.cos(la) * lean * 0.35;
    const mz = oz + Math.sin(la) * lean * 0.35;
    const my = hh * 0.55;
    const tx = ox + Math.cos(la) * lean;
    const tz = oz + Math.sin(la) * lean;

    pushTri(ox - dx, 0, oz - dz, cRoot, ox + dx, 0, oz + dz, cRoot, mx + dx * 0.68, my, mz + dz * 0.68, cMid);
    pushTri(ox - dx, 0, oz - dz, cRoot, mx + dx * 0.68, my, mz + dz * 0.68, cMid, mx - dx * 0.68, my, mz - dz * 0.68, cMid);
    pushTri(mx - dx * 0.68, my, mz - dz * 0.68, cMid, mx + dx * 0.68, my, mz + dz * 0.68, cMid, tx, hh, tz, cTip);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export interface StylizedWindGrassOptions {
  heightFn: (x: number, z: number) => number;
  acceptFn: (x: number, z: number) => { ok: boolean; tintHex?: number; scaleMult?: number };
  fogUniforms: FogUniforms;
  radius?: number;
  cellSize?: number;
}

interface GrassLayerRuntime {
  mesh: THREE.InstancedMesh;
  perCell: number;
  maxInstances: number;
  layerIndex: number;
  count: number;
}

/**
 * Adapted 2-layer world-snapped instanced wind grass (MIT, AgentOnAir_Grass):
 * deterministic world cell coordinates (zero popping), wind vertex sway, and radial boundary scale fade.
 */
export class StylizedWindGrass extends THREE.Group {
  private readonly heightFn: (x: number, z: number) => number;
  private readonly acceptFn: (x: number, z: number) => { ok: boolean; tintHex?: number; scaleMult?: number };
  private readonly radius: number;
  private readonly cellSize: number;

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

    const specs = [
      { height: 0.56, blades: 4, root: '#384522', tip: '#8db04e', perCell: 26 },
      { height: 0.90, blades: 3, root: '#384522', tip: '#a6ba58', perCell: 8 },
    ];

    specs.forEach((spec, k) => {
      const geom = buildClumpGeometry(spec.height, spec.blades, spec.root, spec.tip, 1234 + k * 99);
      this.geometries.push(geom);

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.FrontSide,
      });
      mat.customProgramCacheKey = () => `wind_grass_l${k}`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = this.uWindTime;
        shader.uniforms.uWindStrength = this.uWindStrength;
        shader.uniforms.uGrassCenter = this.uGrassCenter;
        shader.uniforms.uOuterRadius = this.uOuterRadius;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform vec2 uGrassCenter;\nuniform float uOuterRadius;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec4 grassWp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float radialFade = 1.0 - smoothstep(uOuterRadius - 10.0, uOuterRadius, distance(grassWp.xz, uGrassCenter));
            transformed *= radialFade;
            float sway = (sin(uWindTime * 1.7 + grassWp.x * 0.35 + grassWp.z * 0.27) * 0.14 + sin(uWindTime * 3.1 + grassWp.x * 0.9) * 0.04) * uWindStrength;
            transformed.x += sway * position.y;
            transformed.z += sway * 0.6 * position.y;`
          );
      };
      applyFogOfWar(mat, opts.fogUniforms);
      this.materials.push(mat);

      const maxInstances = Math.ceil(Math.PI * Math.pow(this.radius / this.cellSize + 1.5, 2) * spec.perCell * 1.35);
      const mesh = new THREE.InstancedMesh(geom, mat, maxInstances);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.count = 0;
      this.add(mesh);

      this.grassLayers.push({
        mesh,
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
            this._pos.set(wx, wy - 0.05, wz);
            this._quat.setFromAxisAngle(this._up, f3 * Math.PI * 2);
            const sc = (0.78 + f3 * 0.44) * (verdict.scaleMult ?? 1.0);
            this._scale.set(sc, sc * (0.86 + f2 * 0.28), sc);
            this._mat.compose(this._pos, this._quat, this._scale);
            layer.mesh.setMatrixAt(writeIdx, this._mat);

            this._col.setHex(verdict.tintHex ?? 0xffffff);
            layer.mesh.setColorAt(writeIdx, this._col);
            writeIdx++;
          }
        }
      }

      layer.count = writeIdx;
      layer.mesh.count = writeIdx;
      layer.mesh.visible = writeIdx > 0;
      if (writeIdx > 0) {
        layer.mesh.instanceMatrix.needsUpdate = true;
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
