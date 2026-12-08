import * as THREE from 'three';
import { WATER_LEVEL, WORLD_DEPTH, WORLD_WIDTH, WorldMap } from '../core/WorldMap.ts';
import type { FogUniforms } from './FogOfWar.ts';

export interface RiverWaterObject {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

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
          if (b.broken) continue;
          const loc = map.toBridgeLocal(x, z, b);
          const dx = Math.abs(loc.across) / (b.halfWidth * 1.15);
          const dz = Math.abs(loc.along) / (b.halfLength * 0.96);
          if (dx < 1 && dz < 1) {
            bShade = Math.max(bShade, (1 - dx * dx) * (1 - dz * dz));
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
      uFogDensity: { value: fogDensity },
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
      uniform float uFogDensity;

      varying float vDepth;
      varying float vBridgeShade;
      varying vec2 vFlowDir;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        if (vDepth <= 0.004) discard;

        // Deep dark slate-teal Beer-Lambert core (#0e2c36) -> murky Z2 olive-teal
        float absorb = exp(-vDepth * 2.65);
        float mireMask = 1.0 - smoothstep(560.0, 690.0, vWorldPos.z);
        vec3 shallowCol = mix(vec3(0.22, 0.31, 0.21), vec3(0.19, 0.25, 0.14), mireMask);
        vec3 deepCol = mix(vec3(0.045, 0.145, 0.185), vec3(0.095, 0.155, 0.105), mireMask);
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        // Seamless world-space flow projection (ZERO per-vertex slope seams across segments)
        vec2 fDir = normalize(mix(vec2(0.95, -0.30), vec2(0.92, 0.39), smoothstep(620.0, 720.0, vWorldPos.z)));
        vec2 cDir = vec2(-fDir.y, fDir.x);
        float along = dot(vWorldPos.xz, fDir);
        float across = dot(vWorldPos.xz, cDir);

        float w1 = sin(along * 0.68 - uTime * 2.1 + across * 0.24);
        float w2 = sin((along * 0.88 + across * 0.34) * 1.05 - uTime * 1.55 + cos(vWorldPos.x * 0.12 + vWorldPos.z * 0.08) * 1.1);
        float flow = w1 * 0.56 + w2 * 0.44;

        vec3 n = normalize(vec3((w1 - w2) * 0.052, 1.0, flow * 0.052));
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        vec3 skyRefl = mix(vec3(0.14, 0.22, 0.36), vec3(0.38, 0.54, 0.74), clamp(uDayFactor, 0.0, 1.0));

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.58, 0.0, 0.54));
        waterCol += vec3(0.055, 0.095, 0.115) * smoothstep(0.40, 0.94, flow);

        float bankFoam = (1.0 - smoothstep(0.0, 0.42, vDepth)) * (0.36 + 0.12 * sin(along * 0.9 - uTime * 2.4));
        float pierFoam = smoothstep(0.15, 0.75, vBridgeShade) * (0.14 + 0.08 * sin(along * 1.3 - uTime * 2.6));
        waterCol = mix(waterCol, vec3(0.70, 0.77, 0.76), clamp(bankFoam + pierFoam, 0.0, 0.48));
        waterCol *= mix(1.0, 0.36, clamp(vBridgeShade, 0.0, 1.0));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float dayT = clamp(uDayFactor, 0.0, 1.0);
        float fowExplored = texture2D(uFogTex, clamp(vWorldPos.xz / worldSize, 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.68, uVisionRadius * 1.15, distance(vWorldPos.xz, uPartyPos));

        vec3 fowCharcoal = vec3(0.055, 0.071, 0.094);
        vec3 fowShroud = mix(waterCol * 0.04, fowCharcoal, 0.96);

        float fowLum = dot(waterCol, vec3(0.299, 0.587, 0.114));
        vec3 fowDesat = mix(waterCol, vec3(fowLum), 0.35);
        vec3 fowMemory = fowDesat * mix(0.58, 0.67, dayT);
        vec3 fowRevealed = mix(fowMemory, waterCol, fowActive);

        vec3 finalCol = mix(fowShroud, fowRevealed, smoothstep(0.05, 0.86, fowExplored));

        float outDist = length(max(vec2(0.0), max(vec2(0.0) - vWorldPos.xz, vWorldPos.xz - worldSize)));
        float edgeFade = smoothstep(0.0, 65.0, outDist);
        finalCol = mix(finalCol, uFogColor, edgeFade);

        float alpha = mix(0.95, 0.62, absorb);
        gl_FragColor = vec4(finalCol, alpha);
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
