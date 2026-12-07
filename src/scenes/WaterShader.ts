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
  // River 1 (~z=700) & River 2 (~z=420) extending into 80m vista skirt
  const bands: Array<[number, number]> = [
    [676, 724],
    [396, 444],
  ];
  const xMin = -76;
  const xMax = WORLD_WIDTH + 76;
  const step = 3.0;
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
      uniform float uDayFactor;
      uniform float uFogDensity;

      varying float vDepth;
      varying float vBridgeShade;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;

      void main() {
        if (vDepth <= 0.004) discard;

        // Beer-Lambert optical absorption across shallow bank -> deep river channel
        float absorb = exp(-vDepth * 2.55);
        vec3 shallowCol = vec3(0.28, 0.36, 0.25);
        vec3 deepCol = vec3(0.06, 0.18, 0.24);
        vec3 baseCol = mix(deepCol, shallowCol, absorb);

        // Two rotated downstream directional scrolling wave layers (zero polka-dot pattern)
        float ds1 = vWorldPos.x * 0.94 + vWorldPos.z * 0.34;
        float ds2 = vWorldPos.x * 0.87 - vWorldPos.z * 0.49;
        float w1 = sin(ds1 * 0.68 - uTime * 2.1 + vWorldPos.z * 0.16);
        float w2 = sin(ds2 * 1.08 - uTime * 1.55 + cos(ds1 * 0.24) * 1.3);
        float flow = w1 * 0.56 + w2 * 0.44;

        vec3 n = normalize(vec3((w1 - w2) * 0.045, 1.0, flow * 0.045));
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        vec3 skyRefl = mix(vec3(0.16, 0.24, 0.38), vec3(0.42, 0.58, 0.78), clamp(uDayFactor, 0.0, 1.0));

        vec3 waterCol = mix(baseCol, skyRefl, clamp(fresnel * 0.62, 0.0, 0.58));
        waterCol += vec3(0.055, 0.09, 0.11) * smoothstep(0.42, 0.95, flow);

        // Crisp shallow-bank foam + shoreline ripple
        float edgeFoam = (1.0 - smoothstep(0.0, 0.35, vDepth)) * 0.32;
        waterCol = mix(waterCol, vec3(0.66, 0.74, 0.74), edgeFoam);
        waterCol *= mix(1.0, 0.34, clamp(vBridgeShade, 0.0, 1.0));

        float fogDist = length(vViewPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Synchronized 640x960 Day-Aware 3-Tier FoW
        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float dayT = clamp(uDayFactor, 0.0, 1.0);
        float fowExplored = texture2D(uFogTex, clamp(vWorldPos.xz / worldSize, 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.72, uVisionRadius * 1.12, distance(vWorldPos.xz, uPartyPos));

        vec3 fowUnexploredDay = mix(vec3(0.106, 0.145, 0.188), uFogColor * 0.56, 0.45);
        vec3 fowUnexploredNight = mix(vec3(0.027, 0.043, 0.078), uFogColor * 0.40, 0.42);
        vec3 fowUnexploredCol = mix(fowUnexploredNight, fowUnexploredDay, dayT);
        vec3 fowShroud = mix(waterCol * mix(0.16, 0.34, dayT), fowUnexploredCol, mix(0.92, 0.80, dayT));

        float memoryFade = mix(0.52, 0.13, dayT);
        vec3 fowExploredCol = mix(vec3(0.06, 0.10, 0.18), uFogColor * 0.85, dayT);
        vec3 fowMemory = mix(waterCol * (1.0 - memoryFade), fowExploredCol, mix(0.28, 0.08, dayT));
        vec3 fowRevealed = mix(fowMemory, waterCol, fowActive);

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
