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
  fogColorHex: number,
  fogDensity: number
): RiverWaterObject {
  // River 1 (~z=272) & River 2 (~z=170) extending into 80m vista skirt at 1.0m resolution
  const bands: Array<[number, number]> = [
    [258, 286],
    [156, 184],
  ];
  const xMin = -65;
  const xMax = WORLD_WIDTH + 65;
  const step = 1.0;
  const xCount = Math.floor((xMax - xMin) / step) + 1;

  const positions: number[] = [];
  const depths: number[] = [];
  const bridgeShades: number[] = [];
  const indices: number[] = [];

  let vertOffset = 0;
  for (const [zMin, zMax] of bands) {
    const zCount = Math.floor((zMax - zMin) / step) + 1;
    for (let iz = 0; iz < zCount; iz++) {
      const z = zMin + iz * step;
      for (let ix = 0; ix < xCount; ix++) {
        const x = xMin + ix * step;
        const groundY = map.getHeight(x, z);
        const depth = Math.max(0, WATER_LEVEL - groundY);

        let bShade = 0;
        for (const b of map.bridges) {
          const dx = Math.abs(x - b.x) / (b.halfWidth * 1.15);
          const dz = Math.abs(z - b.z) / (b.halfLength * 0.96);
          if (dx < 1 && dz < 1) {
            const sx = 1 - dx * dx;
            const sz = 1 - dz * dz;
            bShade = Math.max(bShade, sx * sz);
          }
        }

        positions.push(x, WATER_LEVEL, z);
        depths.push(depth);
        bridgeShades.push(bShade);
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
  geometry.setIndex(indices);

  const fogColor = new THREE.Color(fogColorHex);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uFogTex: fogUniforms.uFogTex,
      uPartyPos: fogUniforms.uPartyPos,
      uVisionRadius: fogUniforms.uVisionRadius,
      uFogColor: { value: fogColor },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: `
      attribute float aDepth;
      attribute float aBridgeShade;
      varying float vDepth;
      varying float vBridgeShade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        vDepth = aDepth;
        vBridgeShade = aBridgeShade;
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
      uniform float uFogDensity;

      varying float vDepth;
      varying float vBridgeShade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        if (vDepth <= 0.004) discard;

        // Beer-Lambert optical absorption across shallow bank -> deep river channel
        float absorb = exp(-vDepth * 2.55);
        vec3 shallowCol = vec3(0.28, 0.35, 0.25);
        vec3 deepCol = vec3(0.06, 0.17, 0.23);
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        // Rotated dual-wave surface ripples + Fresnel sky reflection
        float u1 = vWorldPos.x * 0.86 + vWorldPos.z * 0.51;
        float u2 = -vWorldPos.x * 0.38 + vWorldPos.z * 0.92;
        float r1 = sin(u1 * 1.35 + uTime * 1.65 + sin(u2 * 0.75) * 0.6);
        float r2 = sin(u2 * 1.85 - uTime * 1.25 + cos(u1 * 0.65) * 0.5);
        float ripple = (r1 + r2) * 0.5;

        vec3 n = normalize(vec3(ripple * 0.05, 1.0, (r2 - r1) * 0.05));
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        vec3 skyRefl = vec3(0.36, 0.50, 0.70);

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.62, 0.0, 0.58));
        waterCol += vec3(0.045, 0.08, 0.10) * smoothstep(0.52, 0.94, ripple);

        float edgeFoam = (1.0 - smoothstep(0.0, 0.14, vDepth)) * 0.16;
        waterCol = mix(waterCol, vec3(0.55, 0.64, 0.66), edgeFoam);
        waterCol *= mix(1.0, 0.34, clamp(vBridgeShade, 0.0, 1.0));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Synchronized 260x380 Fog-of-War UV + 65m horizon fade
        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float fowExplored = texture2D(uFogTex, clamp(vWorldPos.xz / worldSize, 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.72, uVisionRadius * 1.08, distance(vWorldPos.xz, uPartyPos));
        vec3 fowUnexploredCol = vec3(0.027, 0.043, 0.078);
        vec3 fowExploredCol = vec3(0.085, 0.125, 0.205);
        vec3 fowMemory = mix(waterCol * 0.68, fowExploredCol, 0.22);
        vec3 fowRevealed = mix(fowMemory, waterCol, fowActive);
        vec3 fowShroud = mix(waterCol * 0.10, fowUnexploredCol, 0.72);
        vec3 finalCol = mix(fowShroud, fowRevealed, smoothstep(0.04, 0.88, fowExplored));

        float outDist = length(max(vec2(0.0), max(vec2(0.0) - vWorldPos.xz, vWorldPos.xz - worldSize)));
        float edgeFade = smoothstep(0.0, 65.0, outDist);
        finalCol = mix(finalCol, uFogColor, edgeFade);

        float alpha = mix(0.94, 0.62, absorb);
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
