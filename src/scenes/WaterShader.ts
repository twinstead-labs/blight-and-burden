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

export function createBeerLambertWater(
  map: WorldMap,
  fogUniforms: FogUniforms,
  fogDensity: number
): RiverWaterObject {
  const xMin = -76;
  const xMax = WORLD_WIDTH + 76;
  const xStep = 3.5;
  const zStep = 2.6;
  const ribbonHalfZ = 14.0;
  const xCount = Math.floor((xMax - xMin) / xStep) + 1;
  const zCount = Math.floor((ribbonHalfZ * 2) / zStep) + 1;

  const positions: number[] = [];
  const depths: number[] = [];
  const bridgeShades: number[] = [];
  const flowDirs: number[] = [];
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
        for (const b of map.bridges) {
          const loc = map.toBridgeLocal(x, z, b);
          if (b.broken) {
            // Broken 2-arch cutwater pier sits near bridge center in river channel
            const dPier = Math.hypot(loc.across / 2.9, loc.along / 3.4);
            if (dPier < 1.35) {
              bShade = Math.max(bShade, (1 - Math.min(1, dPier / 1.35)) * 0.92);
            }
          } else {
            const dx = Math.abs(loc.across) / (b.halfWidth * 1.15);
            const dz = Math.abs(loc.along) / (b.halfLength * 0.96);
            if (dx < 1 && dz < 1) {
              bShade = Math.max(bShade, (1 - dx * dx) * (1 - dz * dz));
            }
          }
        }

        const dirX = 1 / invH;
        const dirZ = slope / invH;

        positions.push(x, WATER_LEVEL, z);
        depths.push(depth);
        bridgeShades.push(bShade);
        flowDirs.push(dirX, dirZ);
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
    },
    vertexShader: `
      attribute float aDepth;
      attribute float aBridgeShade;
      attribute vec2 aFlowDir;
      varying float vDepth;
      varying float vBridgeShade;
      varying vec2 vFlowDir;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        vDepth = aDepth;
        vBridgeShade = aBridgeShade;
        vFlowDir = aFlowDir;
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

      varying float vDepth;
      varying float vBridgeShade;
      varying vec2 vFlowDir;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        if (vDepth <= 0.004) discard;
        float tb = clamp(uTimeBrightness, 0.16, 1.0);

        // Beer-Lambert dark-fantasy depth gradient: murky olive-brown shallows -> deep dark mid-channel
        float absorb = exp(-vDepth * 3.15);
        float mireMask = 1.0 - smoothstep(560.0, 690.0, vWorldPos.z);
        vec3 shallowCol = mix(vec3(0.078, 0.102, 0.068), vec3(0.068, 0.092, 0.054), mireMask) * tb;
        vec3 deepCol = mix(vec3(0.012, 0.040, 0.056), vec3(0.024, 0.048, 0.036), mireMask) * tb;
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        // Soft organic dual-layer non-collinear ripples (no synthetic diagonal bands)
        vec2 fDir = normalize(length(vFlowDir) > 0.1 ? vFlowDir : mix(vec2(0.95, -0.30), vec2(0.92, 0.39), smoothstep(620.0, 720.0, vWorldPos.z)));
        vec2 cDir = vec2(-fDir.y, fDir.x);
        float along = dot(vWorldPos.xz, fDir);
        float across = dot(vWorldPos.xz, cDir);

        vec2 uv1 = vec2(along * 0.24 - uTime * 0.38, across * 0.56) + vec2(sin(across * 0.42 + uTime * 0.28), cos(along * 0.19 - uTime * 0.21)) * 0.65;
        vec2 uv2 = vec2(along * 0.31 - uTime * 0.52 + 2.3, across * 0.78 - uTime * 0.16) + vec2(cos(uv1.y * 0.9), sin(uv1.x * 0.85)) * 0.55;

        float r1 = sin(uv1.x * 1.45 + cos(uv1.y * 1.65) * 1.25) * cos(uv1.y * 1.55 - uTime * 0.45);
        float r2 = sin(uv2.x * 1.85 - sin(uv2.y * 1.75) * 1.15) * cos(uv2.y * 1.95 + uTime * 0.52);
        float ripple = r1 * 0.55 + r2 * 0.45;

        vec3 n = normalize(vec3((r1 - r2) * 0.16, 1.0, ripple * 0.16));
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.3);
        vec3 skyRefl = mix(uSkyColor * 0.14, uSkyColor * 0.36, clamp(uDayFactor, 0.0, 1.0)) * tb;

        // Soft directional sun/moon glint & delicate ripple highlights
        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 32.0) * mix(0.24, 0.48, clamp(uDayFactor, 0.0, 1.0)) * tb;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.54, 0.0, 0.46));
        waterCol += vec3(0.42, 0.45, 0.41) * spec;
        waterCol += vec3(0.026, 0.046, 0.054) * smoothstep(0.32, 0.92, ripple) * tb;

        // Delicate shoreline & bridge cutwater pier foam
        float shoreWave = 0.72 + 0.28 * sin(along * 1.1 - uTime * 1.7 + across * 0.65);
        float bankFoam = (1.0 - smoothstep(0.0, 0.42, vDepth)) * 0.30 * shoreWave;
        float pierFoam = smoothstep(0.12, 0.76, vBridgeShade) * (0.32 + 0.18 * sin(along * 1.4 - uTime * 2.1));
        waterCol = mix(waterCol, vec3(0.56, 0.62, 0.59) * tb, clamp(bankFoam + pierFoam, 0.0, 0.58));
        waterCol *= mix(1.0, 0.46, clamp(vBridgeShade, 0.0, 1.0));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        ${FOW_SLATE_MIST_GLSL}

        float alpha = mix(0.95, 0.68, absorb);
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

      varying float vDepth;
      varying float vEdgeFade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        if (vDepth <= 0.008 || vEdgeFade <= 0.01) discard;
        float tb = clamp(uTimeBrightness, 0.16, 1.0);

        // Murky dark olive-peat mire water (zero pale sky-blue washout, darkens faithfully at Night/Dusk)
        float absorb = exp(-vDepth * 3.8);
        vec3 shallowPeat = vec3(0.088, 0.105, 0.048) * tb;
        vec3 deepPeat = vec3(0.024, 0.038, 0.020) * tb;
        vec3 baseCol = mix(deepPeat, shallowPeat, absorb);

        // Soft organic ripples
        float r1 = sin(vWorldPos.x * 0.92 + uTime * 0.42 + cos(vWorldPos.z * 0.78) * 1.35);
        float r2 = cos(vWorldPos.z * 1.08 - uTime * 0.34 + sin(vWorldPos.x * 0.88) * 1.15);
        float ripple = r1 * 0.55 + r2 * 0.45;
        vec3 n = normalize(vec3((r1 - r2) * 0.055, 1.0, ripple * 0.055));

        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.8);
        vec3 skyRefl = mix(uSkyColor * 0.10, uSkyColor * 0.22, clamp(uDayFactor, 0.0, 1.0)) * tb;

        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 34.0) * 0.15 * tb;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.22, 0.0, 0.20));
        waterCol += vec3(0.20, 0.24, 0.14) * spec;

        float scumLine = (1.0 - smoothstep(0.01, 0.18, vDepth)) * (0.24 + 0.08 * ripple);
        waterCol = mix(waterCol, vec3(0.14, 0.18, 0.09) * tb, clamp(scumLine, 0.0, 0.32));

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

      void main() {
        float depth = clamp(smoothstep(0.02, 0.35, vUv.x), 0.0, 1.0) * 1.4;
        float absorb = exp(-depth * 2.4);
        vec3 shallowCol = vec3(0.11, 0.14, 0.09);
        vec3 deepCol = vec3(0.022, 0.072, 0.092);
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        float w1 = sin(vWorldPos.z * 0.92 - uTime * 1.8 + cos(vWorldPos.x * 0.7) * 1.2);
        float w2 = cos(vWorldPos.z * 1.45 - uTime * 1.35 + vWorldPos.x * 0.9);
        float ripple = w1 * 0.55 + w2 * 0.45;
        vec3 n = normalize(vec3((w1 - w2) * 0.09, 1.0, ripple * 0.09));

        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.3);
        vec3 skyRefl = mix(uSkyColor * 0.24, uSkyColor * 0.45, clamp(uDayFactor, 0.0, 1.0));
        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 38.0) * 0.35;

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.62, 0.0, 0.54)) + vec3(0.38, 0.41, 0.38) * spec;
        float bankFoam = (1.0 - smoothstep(0.04, 0.24, vUv.x)) * (0.34 + 0.12 * sin(vWorldPos.z * 1.4 - uTime * 2.2));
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
