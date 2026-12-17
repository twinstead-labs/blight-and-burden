import * as THREE from 'three';
import {
  SWAMP_BASIN_CENTER,
  SWAMP_WATER_LEVEL,
  WATER_LEVEL,
  WORLD_DEPTH,
  WORLD_WIDTH,
  type WorldMap,
} from '../core/WorldMap.ts';
import type { FogUniforms } from './FogOfWar.ts';

export { SWAMP_WATER_LEVEL };
export const OUTPOST_SWAMP_CENTER = SWAMP_BASIN_CENTER;

export interface RiverWaterObject {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

export interface SwampWaterObject {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

export interface CombatWaterObject {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

const W_NOISE_GLSL = `
  float wHash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = wHash21(i);
    float b = wHash21(i + vec2(1.0, 0.0));
    float c = wHash21(i + vec2(0.0, 1.0));
    float d = wHash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float wWarpedRipple(vec2 p, float t) {
    vec2 warp = vec2(
      wNoise(p * 0.95 + vec2(0.0, t * 0.14)),
      wNoise(p * 0.95 + vec2(5.2, 1.3 - t * 0.11))
    );
    float n1 = wNoise(p * 1.85 + warp * 0.65);
    float n2 = wNoise(p * 3.70 - warp * 0.55 + vec2(-t * 0.24, 3.7));
    return n1 * 0.62 + n2 * 0.38;
  }
`;

const FOW_SLATE_MIST_GLSL = `
  vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
  float dayT = clamp(uDayFactor, 0.0, 1.0);
  vec2 fowUv = clamp(vWorldPos.xz / worldSize, 0.0, 1.0);
  vec2 fowStep = vec2(2.5 / 400.0, 2.5 / 560.0);
  float fowExplored =
    texture2D(uFogTex, fowUv).r * 0.36 +
    texture2D(uFogTex, clamp(fowUv + vec2(0.0, fowStep.y), 0.0, 1.0)).r * 0.16 +
    texture2D(uFogTex, clamp(fowUv - vec2(0.0, fowStep.y), 0.0, 1.0)).r * 0.16 +
    texture2D(uFogTex, clamp(fowUv + vec2(fowStep.x, 0.0), 0.0, 1.0)).r * 0.16 +
    texture2D(uFogTex, clamp(fowUv - vec2(fowStep.x, 0.0), 0.0, 1.0)).r * 0.16;
  float mistN = (sin(vWorldPos.x * 0.13 + sin(vWorldPos.z * 0.09) * 1.4) * cos(vWorldPos.z * 0.11 - cos(vWorldPos.x * 0.08) * 1.2)) * 0.085;
  float fDist = distance(vWorldPos.xz, uPartyPos) + mistN * 10.0;
  float fowActive = 1.0 - smoothstep(uVisionRadius * 0.62, uVisionRadius * 1.48, fDist);

  // Calibrated dark atmospheric slate mist (pure mix(), never multiply-to-black!)
  vec3 slateMistColor = mix(vec3(0.056, 0.076, 0.104), uFogColor * mix(0.42, 0.62, dayT), 0.50);

  float fowLum = dot(waterCol, vec3(0.299, 0.587, 0.114));
  vec3 fowDesat = mix(waterCol, vec3(fowLum), 0.28);
  vec3 fowMemory = mix(fowDesat, slateMistColor, 0.38);
  vec3 fowRevealed = mix(fowMemory, waterCol, fowActive);

  float exploredMask = smoothstep(0.02, 0.94, clamp(fowExplored + mistN, 0.0, 1.0));
  float shroud = mix(0.96, clamp((1.0 - fowActive) * 0.36, 0.0, 0.44), exploredMask);
  vec3 finalCol = mix(fowRevealed, slateMistColor, shroud);

  float outDist = length(max(vec2(0.0), max(vec2(0.0) - vWorldPos.xz, vWorldPos.xz - worldSize)));
  float edgeFade = smoothstep(0.0, 65.0, outDist);
  finalCol = mix(finalCol, uFogColor, edgeFade);
`;

export interface WaterObstaclePoint {
  x: number;
  z: number;
  radius: number;
}

export function createBeerLambertWater(
  map: WorldMap,
  fogUniforms: FogUniforms,
  fogDensity: number,
  obstaclePoints: readonly WaterObstaclePoint[] = []
): RiverWaterObject {
  const xMin = -76;
  const xMax = WORLD_WIDTH + 76;
  const xStep = 2.4;
  const zStep = 1.9;
  const ribbonHalfZ = 14.0;
  const xCount = Math.floor((xMax - xMin) / xStep) + 1;
  const zCount = Math.floor((ribbonHalfZ * 2) / zStep) + 1;

  const positions: number[] = [];
  const depths: number[] = [];
  const bridgeShades: number[] = [];
  const flowDirs: number[] = [];
  const obstacles: number[] = [];
  const indices: number[] = [];

  const rivers: Array<{
    centerFn: (x: number) => number;
    slopeFn: (x: number) => number;
  }> = [
    { centerFn: (x) => map.river1CenterZ(x), slopeFn: (x) => map.river1Slope(x) },
    { centerFn: (x) => map.river2CenterZ(x), slopeFn: (x) => map.river2Slope(x) },
  ];

  let vertOffset = 0;
  for (const r of rivers) {
    for (let iz = 0; iz < zCount; iz++) {
      const zOff = -ribbonHalfZ + iz * zStep;
      for (let ix = 0; ix < xCount; ix++) {
        const x = xMin + ix * xStep;
        const slope = r.slopeFn(x);
        const invH = Math.hypot(1, slope);
        const z = r.centerFn(x) + zOff * invH;
        const groundY = map.getHeight(x, z);
        const depth = Math.max(0, WATER_LEVEL - groundY);

        let bShade = 0;
        let obsFactor = 0;
        for (const b of map.bridges) {
          const loc = map.toBridgeLocal(x, z, b);
          const dPier = Math.hypot(loc.across / 2.6, loc.along / 2.2);
          if (dPier < 1.25) {
            obsFactor = Math.max(obsFactor, Math.pow(1 - Math.min(1, dPier / 1.25), 1.6));
          }
          if (b.broken) {
            // Broken 2-arch cutwater pier + span arch shade
            const dBrokenShade = Math.hypot(loc.across / 3.4, loc.along / 5.2);
            if (dBrokenShade < 1.35) {
              bShade = Math.max(bShade, (1 - Math.min(1, dBrokenShade / 1.35)) * 0.85);
            }
          } else {
            const dx = Math.abs(loc.across) / (b.halfWidth * 1.15);
            const dz = Math.abs(loc.along) / (b.halfLength * 0.96);
            if (dx < 1 && dz < 1) {
              bShade = Math.max(bShade, (1 - dx * dx) * (1 - dz * dz));
            }
          }
        }
        for (const ob of obstaclePoints) {
          const od = Math.hypot(x - ob.x, z - ob.z);
          if (od < ob.radius + 1.15) {
            const wake = Math.max(0, 1 - Math.max(0, od - ob.radius * 0.35) / (ob.radius * 0.65 + 1.15));
            obsFactor = Math.max(obsFactor, wake * wake);
          }
        }

        const dirX = 1 / invH;
        const dirZ = slope / invH;

        positions.push(x, WATER_LEVEL, z);
        depths.push(depth);
        bridgeShades.push(bShade);
        flowDirs.push(dirX, dirZ);
        obstacles.push(obsFactor);
      }
    }

    for (let iz = 0; iz < zCount - 1; iz++) {
      for (let ix = 0; ix < xCount - 1; ix++) {
        const a = vertOffset + iz * xCount + ix;
        const b = a + 1;
        const c = a + xCount;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
    vertOffset += zCount * xCount;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geometry.setAttribute('aBridgeShade', new THREE.Float32BufferAttribute(bridgeShades, 1));
  geometry.setAttribute('aFlowDir', new THREE.Float32BufferAttribute(flowDirs, 2));
  geometry.setAttribute('aObstacle', new THREE.Float32BufferAttribute(obstacles, 1));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uFogTex: fogUniforms.uFogTex,
      uPartyPos: fogUniforms.uPartyPos,
      uVisionRadius: fogUniforms.uVisionRadius,
      uFogColor: fogUniforms.uFogColor,
      uDayFactor: fogUniforms.uDayFactor,
      uTimeBrightness: { value: 1.0 },
      uFogDensity: { value: fogDensity },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uSkyColor: { value: new THREE.Color(0xb4cde8) },
      uSimpleWater: { value: 0.0 },
    },
    vertexShader: `
      attribute float aDepth;
      attribute float aBridgeShade;
      attribute vec2 aFlowDir;
      attribute float aObstacle;
      varying float vDepth;
      varying float vBridgeShade;
      varying vec2 vFlowDir;
      varying float vObstacle;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        vDepth = aDepth;
        vBridgeShade = aBridgeShade;
        vFlowDir = aFlowDir;
        vObstacle = aObstacle;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uFogTex;
      uniform vec2 uPartyPos;
      uniform float uVisionRadius;
      uniform vec3 uFogColor;
      uniform float uDayFactor;
      uniform float uTimeBrightness;
      uniform float uFogDensity;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform float uSimpleWater;

      varying float vDepth;
      varying float vBridgeShade;
      varying vec2 vFlowDir;
      varying float vObstacle;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      ${W_NOISE_GLSL}

      // World-space triple asymmetric rotated normal height sample (+28deg, -41deg, +63deg — eliminates parallel UV bands)
      float sampleWorldWaterHeight(vec2 wpXZ, vec2 flowDir, float t) {
        mat2 rotA = mat2(0.8829, -0.4695, 0.4695, 0.8829);
        mat2 rotB = mat2(0.7547, 0.6561, -0.6561, 0.7547);
        mat2 rotC = mat2(0.4540, -0.8910, 0.8910, 0.4540);
        vec2 crossDir = vec2(-flowDir.y, flowDir.x);
        vec2 pA = rotA * (wpXZ * 0.24 - flowDir * (t * 0.24));
        vec2 pB = rotB * (wpXZ * 0.44 - (flowDir * 0.75 + crossDir * 0.25) * (t * 0.17));
        vec2 pC = rotC * (wpXZ * 0.33 - (flowDir * 0.55 - crossDir * 0.45) * (t * 0.14));
        float hA = wWarpedRipple(pA, t * 0.72);
        float hB = wWarpedRipple(pB + vec2(11.4, 3.8), t * 0.54);
        float hC = wNoise(pC + vec2(4.7, 9.2) + vec2(t * 0.08, -t * 0.06));
        return hA * 0.48 + hB * 0.30 + hC * 0.22;
      }

      void main() {
        if (vDepth <= 0.004) discard;
        float tb = clamp(uTimeBrightness, 0.16, 1.0);
        float riverDayT = clamp(uDayFactor, 0.0, 1.0);

        // Shallow olive-amber gravel shoreline -> deep northern slate-teal mid-channel
        float absorb = exp(-vDepth * 2.75);
        float mireMask = 1.0 - smoothstep(560.0, 690.0, vWorldPos.z);
        vec3 shallowCol = mix(vec3(0.115, 0.094, 0.048), vec3(0.068, 0.064, 0.032), mireMask) * tb;
        vec3 deepCol = mix(vec3(0.012, 0.042, 0.056), vec3(0.015, 0.034, 0.026), mireMask) * tb;
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        vec2 fDir = normalize(length(vFlowDir) > 0.1 ? vFlowDir : mix(vec2(0.95, -0.30), vec2(0.92, 0.39), smoothstep(620.0, 720.0, vWorldPos.z)));
        vec2 wxz = vWorldPos.xz;
        vec3 n = vec3(0.0, 1.0, 0.0);
        if (uSimpleWater < 0.5) {
          float rC = sampleWorldWaterHeight(wxz, fDir, uTime);
          float rX = sampleWorldWaterHeight(wxz + vec2(0.28, 0.0), fDir, uTime);
          float rZ = sampleWorldWaterHeight(wxz + vec2(0.0, 0.28), fDir, uTime);
          float normalGain = 1.65 + vObstacle * 0.65;
          n = normalize(vec3((rC - rX) * normalGain, 1.0, (rC - rZ) * normalGain));
        } else {
          float rn = wNoise(wxz * 0.32 - fDir * (uTime * 0.20));
          n = normalize(vec3((rn - 0.5) * 0.18, 1.0, (rn - 0.5) * 0.14));
        }

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(viewDir, n), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 skyRefl = mix(uSkyColor * 0.14, uSkyColor * 0.32, riverDayT) * tb;

        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 54.0) * mix(0.14, 0.30, riverDayT) * tb;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.52, 0.0, 0.34));
        waterCol += vec3(0.42, 0.46, 0.42) * spec;

        // Crisp localized foam strictly around bridge piers, boulders, and irregular shoreline shelves (ZERO global stripes!)
        float foamBreakup = wNoise(wxz * 0.68 - fDir * (uTime * 0.22)) * 0.62 + wNoise(wxz * 1.55 + vec2(uTime * 0.12, -uTime * 0.10)) * 0.38;
        float shoreEdge = (1.0 - smoothstep(0.02, 0.28, vDepth)) * smoothstep(0.48, 0.78, foamBreakup);
        float wakeRipple = wWarpedRipple(wxz * 0.88 - fDir * (uTime * 0.40), uTime);
        float pierRockFoam = smoothstep(0.26, 0.76, vObstacle) * smoothstep(0.40, 0.76, foamBreakup * 0.55 + wakeRipple * 0.45);
        float foamAmt = clamp(shoreEdge * 0.46 + pierRockFoam * 0.58, 0.0, 0.58);
        waterCol = mix(waterCol, vec3(0.50, 0.54, 0.51) * tb, foamAmt);
        waterCol *= mix(1.0, 0.48, clamp(vBridgeShade, 0.0, 1.0));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        ${FOW_SLATE_MIST_GLSL}

        float alpha = mix(0.96, 0.70, absorb);
        gl_FragColor = vec4(finalCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 2;

  return {
    mesh,
    material,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createSwampWaterPool(
  map: WorldMap,
  fogUniforms: FogUniforms,
  fogDensity: number
): SwampWaterObject {
  const poolSize = 54.0;
  const segs = 44;
  const geom = new THREE.PlaneGeometry(poolSize, poolSize, segs, segs);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const depths = new Float32Array(posAttr.count);
  const edgeFades = new Float32Array(posAttr.count);

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const wx = OUTPOST_SWAMP_CENTER.x + lx;
    const wz = OUTPOST_SWAMP_CENTER.z + lz;
    const groundY = map.getHeight(wx, wz);
    const d = Math.max(0, SWAMP_WATER_LEVEL - groundY);
    depths[i] = d;
    const r = Math.hypot(lx, lz);
    const radFade = 1 - Math.max(0, Math.min(1, (r - 19.5) / 7.2));
    edgeFades[i] = radFade;
  }

  geom.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
  geom.setAttribute('aEdgeFade', new THREE.BufferAttribute(edgeFades, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime: { value: 0 },
      uFogTex: fogUniforms.uFogTex,
      uPartyPos: fogUniforms.uPartyPos,
      uVisionRadius: fogUniforms.uVisionRadius,
      uFogColor: fogUniforms.uFogColor,
      uDayFactor: fogUniforms.uDayFactor,
      uTimeBrightness: { value: 1.0 },
      uFogDensity: { value: fogDensity },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uSkyColor: { value: new THREE.Color(0x9cb3aa) },
      uSimpleWater: { value: 0.0 },
    },
    vertexShader: `
      attribute float aDepth;
      attribute float aEdgeFade;
      varying float vDepth;
      varying float vEdgeFade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        vDepth = aDepth;
        vEdgeFade = aEdgeFade;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uFogTex;
      uniform vec2 uPartyPos;
      uniform float uVisionRadius;
      uniform vec3 uFogColor;
      uniform float uDayFactor;
      uniform float uTimeBrightness;
      uniform float uFogDensity;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform float uSimpleWater;

      varying float vDepth;
      varying float vEdgeFade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      ${W_NOISE_GLSL}

      void main() {
        if (vDepth <= 0.008 || vEdgeFade <= 0.01) discard;
        float tb = clamp(uTimeBrightness, 0.16, 1.0);

        // Murky dark olive-peat mire water (zero pale sky-blue washout, darkens faithfully at Night/Dusk)
        float absorb = exp(-vDepth * 3.8);
        vec3 shallowPeat = vec3(0.042, 0.044, 0.022) * tb;
        vec3 deepPeat = vec3(0.018, 0.028, 0.016) * tb;
        vec3 baseCol = mix(deepPeat, shallowPeat, absorb);

        vec2 wxz = vWorldPos.xz;
        vec3 n = vec3(0.0, 1.0, 0.0);
        if (uSimpleWater < 0.5) {
          // Dual asymmetric rotated world-space mire ripples (+28deg & -41deg, zero diagonal stripes)
          mat2 rotA = mat2(0.8829, -0.4695, 0.4695, 0.8829);
          mat2 rotB = mat2(0.7547, 0.6561, -0.6561, 0.7547);
          float sA = wWarpedRipple(rotA * (wxz * 0.28 + vec2(uTime * 0.06, -uTime * 0.04)), uTime * 0.38);
          float sB = wWarpedRipple(rotB * (wxz * 0.46 + vec2(-uTime * 0.03, uTime * 0.05)) + vec2(7.1, 2.9), uTime * 0.28);
          float sC = sA * 0.58 + sB * 0.42;
          float sAx = wWarpedRipple(rotA * ((wxz + vec2(0.24, 0.0)) * 0.28 + vec2(uTime * 0.06, -uTime * 0.04)), uTime * 0.38);
          float sBx = wWarpedRipple(rotB * ((wxz + vec2(0.24, 0.0)) * 0.46 + vec2(-uTime * 0.03, uTime * 0.05)) + vec2(7.1, 2.9), uTime * 0.28);
          float sX = sAx * 0.58 + sBx * 0.42;
          float sAz = wWarpedRipple(rotA * ((wxz + vec2(0.0, 0.24)) * 0.28 + vec2(uTime * 0.06, -uTime * 0.04)), uTime * 0.38);
          float sBz = wWarpedRipple(rotB * ((wxz + vec2(0.0, 0.24)) * 0.46 + vec2(-uTime * 0.03, uTime * 0.05)) + vec2(7.1, 2.9), uTime * 0.28);
          float sZ = sAz * 0.58 + sBz * 0.42;
          n = normalize(vec3((sC - sX) * 0.68, 1.0, (sC - sZ) * 0.68));
        }

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(viewDir, n), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 skyRefl = mix(uSkyColor * 0.08, uSkyColor * 0.16, clamp(uDayFactor, 0.0, 1.0)) * tb;

        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 38.0) * 0.12 * tb;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.32, 0.0, 0.16));
        waterCol += vec3(0.20, 0.24, 0.14) * spec;

        float edgeScumN = wNoise(wxz * 0.65) * 0.6 + wNoise(wxz * 1.45) * 0.4;
        float scumLine = (1.0 - smoothstep(0.01, 0.20, vDepth)) * smoothstep(0.42, 0.80, edgeScumN);
        waterCol = mix(waterCol, vec3(0.12, 0.16, 0.08) * tb, clamp(scumLine * 0.48, 0.0, 0.28));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        ${FOW_SLATE_MIST_GLSL}

        float shoreAlpha = smoothstep(0.01, 0.13, vDepth) * vEdgeFade;
        float alpha = clamp(mix(0.88, 0.52, absorb) * shoreAlpha, 0.0, 0.90);
        if (alpha <= 0.01) discard;
        gl_FragColor = vec4(finalCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.position.set(OUTPOST_SWAMP_CENTER.x, SWAMP_WATER_LEVEL, OUTPOST_SWAMP_CENTER.z);
  mesh.renderOrder = 2;

  return {
    mesh,
    material,
    dispose: () => {
      geom.dispose();
      material.dispose();
    },
  };
}

export function createCombatRiverWater(
  width: number,
  length: number,
  fogColorHex: number,
  fogDensity: number,
  isNight: boolean
): CombatWaterObject {
  const geom = new THREE.PlaneGeometry(width, length, 24, 24);
  geom.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(fogColorHex) },
      uFogDensity: { value: fogDensity },
      uDayFactor: { value: isNight ? 0.15 : 0.92 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uSkyColor: { value: new THREE.Color(isNight ? 0x5c7aa6 : 0xb4cde8) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uDayFactor;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      ${W_NOISE_GLSL}

      void main() {
        float depth = clamp(smoothstep(0.02, 0.35, vUv.x), 0.0, 1.0) * 1.4;
        float absorb = exp(-depth * 2.4);
        vec3 shallowCol = vec3(0.045, 0.038, 0.026);
        vec3 deepCol = vec3(0.014, 0.036, 0.044);
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        vec2 pCombat = vec2(vWorldPos.z * 0.32 - uTime * 0.34, vWorldPos.x * 0.34);
        float cC = wWarpedRipple(pCombat, uTime);
        float cX = wWarpedRipple(pCombat + vec2(0.14, 0.0), uTime);
        float cZ = wWarpedRipple(pCombat + vec2(0.0, 0.14), uTime);
        vec3 n = normalize(vec3((cC - cX) * 0.9, 1.0, (cC - cZ) * 0.9));

        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.3);
        vec3 skyRefl = mix(uSkyColor * 0.22, uSkyColor * 0.40, clamp(uDayFactor, 0.0, 1.0));
        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 38.0) * 0.32;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.56, 0.0, 0.48)) + vec3(0.38, 0.41, 0.38) * spec;
        float shoreN = wNoise(vec2(vWorldPos.z * 0.7 - uTime * 0.5, vWorldPos.x * 0.8));
        float bankFoam = (1.0 - smoothstep(0.04, 0.24, vUv.x)) * (0.20 + 0.22 * shoreN);
        waterCol = mix(waterCol, vec3(0.38, 0.42, 0.39), clamp(bankFoam, 0.0, 0.48));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = smoothstep(0.0, 0.08, vUv.x) * mix(0.92, 0.72, absorb);
        gl_FragColor = vec4(waterCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.renderOrder = 2;

  return {
    mesh,
    material,
    dispose: () => {
      geom.dispose();
      material.dispose();
    },
  };
}
