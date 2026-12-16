import * as THREE from 'three';
import { applyFogOfWar, type FogUniforms } from './FogOfWar.ts';
import { applyWindSway, type WindUniforms } from './InstancedHelper.ts';

function buildBladeClusterGeometry(
  blades: ReadonlyArray<{
    x0: number;
    z0: number;
    yaw: number;
    width: number;
    height: number;
    lean: number;
    cBase: [number, number, number];
    cMid: [number, number, number];
    cTip: [number, number, number];
  }>,
  seedHeads: ReadonlyArray<{
    x: number;
    z: number;
    yaw: number;
    yBot: number;
    yTop: number;
    radius: number;
    cHead: [number, number, number];
  }> = []
): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, ca: [number, number, number], uva: [number, number],
    bx: number, by: number, bz: number, cb: [number, number, number], uvb: [number, number],
    cx: number, cy: number, cz: number, cc: [number, number, number], uvc: [number, number],
    nx: number, ny: number, nz: number
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  };

  for (const b of blades) {
    const cy = Math.cos(b.yaw);
    const sy = Math.sin(b.yaw);
    const hw0 = b.width * 0.5;
    const hw1 = b.width * 0.36;
    const leanMid = b.lean * 0.35;
    const leanTip = b.lean;

    const toW = (lx: number, lz: number): [number, number] => [
      b.x0 + lx * cy + lz * sy,
      b.z0 - lx * sy + lz * cy,
    ];

    const [bLx, bLz] = toW(-hw0, 0);
    const [bRx, bRz] = toW(hw0, 0);
    const [mLx, mLz] = toW(-hw1, leanMid);
    const [mRx, mRz] = toW(hw1, leanMid);
    const [tPx, tPz] = toW(0, leanTip);

    const nx = sy * 0.85;
    const ny = 0.52;
    const nz = cy * 0.85;

    // 3 tris per blade
    pushTri(bLx, 0, bLz, b.cBase, [0, 0], bRx, 0, bRz, b.cBase, [1, 0], mRx, b.height * 0.52, mRz, b.cMid, [1, 0.5], nx, ny, nz);
    pushTri(bLx, 0, bLz, b.cBase, [0, 0], mRx, b.height * 0.52, mRz, b.cMid, [1, 0.5], mLx, b.height * 0.52, mLz, b.cMid, [0, 0.5], nx, ny, nz);
    pushTri(mLx, b.height * 0.52, mLz, b.cMid, [0, 0.5], mRx, b.height * 0.52, mRz, b.cMid, [1, 0.5], tPx, b.height, tPz, b.cTip, [0.5, 1], nx, ny, nz);
  }

  for (const h of seedHeads) {
    const r = h.radius;
    const ca = Math.cos(h.yaw);
    const sa = Math.sin(h.yaw);
    const x1 = h.x - r * ca;
    const z1 = h.z + r * sa;
    const x2 = h.x + r * ca;
    const z2 = h.z - r * sa;
    const cDark: [number, number, number] = [h.cHead[0] * 0.82, h.cHead[1] * 0.82, h.cHead[2] * 0.82];
    pushTri(x1, h.yBot, z1, cDark, [0, 0], x2, h.yBot, z2, cDark, [1, 0], x2, h.yTop, z2, h.cHead, [1, 1], sa, 0.25, ca);
    pushTri(x1, h.yBot, z1, cDark, [0, 0], x2, h.yTop, z2, h.cHead, [1, 1], x1, h.yTop, z1, h.cHead, [0, 1], sa, 0.25, ca);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Short clustered wetland grass tuft (12 tris): lush olive-sage blades readable at 40m tactical zoom.
 */
export function createWetlandGrassTuftGeometry(): THREE.BufferGeometry {
  return buildBladeClusterGeometry([
    { x0: -0.09, z0: 0.05, yaw: 0.2, width: 0.14, height: 0.44, lean: 0.18, cBase: [0.16, 0.19, 0.10], cMid: [0.27, 0.30, 0.16], cTip: [0.40, 0.39, 0.22] },
    { x0: 0.09, z0: 0.04, yaw: 1.5, width: 0.14, height: 0.50, lean: 0.20, cBase: [0.15, 0.18, 0.09], cMid: [0.25, 0.28, 0.15], cTip: [0.38, 0.37, 0.20] },
    { x0: 0.01, z0: -0.09, yaw: 2.8, width: 0.13, height: 0.55, lean: 0.18, cBase: [0.17, 0.20, 0.10], cMid: [0.28, 0.31, 0.16], cTip: [0.43, 0.40, 0.22] },
    { x0: -0.08, z0: -0.06, yaw: 4.3, width: 0.13, height: 0.42, lean: 0.16, cBase: [0.15, 0.18, 0.10], cMid: [0.24, 0.28, 0.15], cTip: [0.35, 0.35, 0.19] },
  ]);
}

/**
 * Medium riverbank & mire reed cluster (12 tris): tall arching olive-sage blades & dried straw tips.
 */
export function createRiverReedClusterGeometry(): THREE.BufferGeometry {
  return buildBladeClusterGeometry([
    { x0: -0.12, z0: 0.06, yaw: 0.35, width: 0.12, height: 1.12, lean: 0.30, cBase: [0.14, 0.18, 0.09], cMid: [0.25, 0.29, 0.15], cTip: [0.44, 0.41, 0.23] },
    { x0: 0.12, z0: 0.05, yaw: 1.65, width: 0.12, height: 1.32, lean: 0.32, cBase: [0.13, 0.17, 0.09], cMid: [0.23, 0.27, 0.14], cTip: [0.41, 0.39, 0.22] },
    { x0: 0.04, z0: -0.12, yaw: 2.85, width: 0.11, height: 1.44, lean: 0.32, cBase: [0.14, 0.18, 0.10], cMid: [0.26, 0.29, 0.15], cTip: [0.45, 0.41, 0.23] },
    { x0: -0.09, z0: -0.09, yaw: 4.35, width: 0.11, height: 1.22, lean: 0.26, cBase: [0.14, 0.17, 0.09], cMid: [0.24, 0.28, 0.14], cTip: [0.39, 0.37, 0.21] },
  ]);
}

/**
 * Tall cattail clump (16 tris): 4 broad reed leaves + 2 upright stalks with dark-umber seed heads.
 */
export function createCattailClumpGeometry(): THREE.BufferGeometry {
  return buildBladeClusterGeometry(
    [
      { x0: -0.11, z0: 0.06, yaw: 0.3, width: 0.12, height: 1.18, lean: 0.28, cBase: [0.14, 0.18, 0.10], cMid: [0.24, 0.28, 0.15], cTip: [0.36, 0.36, 0.20] },
      { x0: 0.11, z0: -0.05, yaw: 2.2, width: 0.12, height: 1.30, lean: 0.30, cBase: [0.13, 0.17, 0.09], cMid: [0.23, 0.27, 0.14], cTip: [0.37, 0.37, 0.21] },
      // Tall cattail stalks
      { x0: -0.04, z0: 0.03, yaw: 0.8, width: 0.07, height: 1.72, lean: 0.08, cBase: [0.15, 0.18, 0.10], cMid: [0.23, 0.26, 0.13], cTip: [0.33, 0.30, 0.17] },
      { x0: 0.07, z0: -0.04, yaw: 2.8, width: 0.07, height: 1.56, lean: 0.07, cBase: [0.15, 0.18, 0.10], cMid: [0.23, 0.26, 0.13], cTip: [0.33, 0.30, 0.17] },
    ],
    [
      { x: -0.03, z: 0.08, yaw: 0.5, yBot: 1.28, yTop: 1.58, radius: 0.075, cHead: [0.24, 0.14, 0.07] },
      { x: 0.07, z: -0.08, yaw: 1.2, yBot: 1.18, yTop: 1.46, radius: 0.070, cHead: [0.22, 0.13, 0.06] },
    ]
  );
}

export function createWetlandFoliageMaterial(
  fogUniforms: FogUniforms,
  windUniforms: WindUniforms,
  windAmp = 0.085,
  windFreq = 1.45
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.34,
  });
  applyWindSway(mat, windUniforms, windAmp, windFreq);
  applyFogOfWar(mat, fogUniforms);
  return mat;
}
