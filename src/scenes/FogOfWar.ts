import * as THREE from 'three';
import {
  ASHENFORD_BOUNDS,
  GATE_POS,
  START_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../core/WorldMap.ts';

export const FOW_PIXELS_PER_METER = 0.5; // 400x560 texture (2m/px across 800x1120m)
export const FOW_WIDTH = Math.round(WORLD_WIDTH * FOW_PIXELS_PER_METER); // 400
export const FOW_HEIGHT = Math.round(WORLD_DEPTH * FOW_PIXELS_PER_METER); // 560

export interface FogUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uFogTex: THREE.IUniform<THREE.CanvasTexture>;
  uPartyPos: THREE.IUniform<THREE.Vector2>;
  uVisionRadius: THREE.IUniform<number>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uDayFactor: THREE.IUniform<number>;
}

export class FogOfWarController {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  public readonly uniforms: FogUniforms;
  public readonly exploredGrid = new Uint8Array(FOW_WIDTH * FOW_HEIGHT);

  private lastStampX = -9999;
  private lastStampZ = -9999;

  constructor(fogColorHex = 0x99b3c4) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = FOW_WIDTH;
    this.canvas.height = FOW_HEIGHT;
    this.ctx = this.canvas.getContext('2d')!;

    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, FOW_WIDTH, FOW_HEIGHT);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;

    this.uniforms = {
      uFogTex: { value: this.texture },
      uPartyPos: { value: new THREE.Vector2(START_POS.x, START_POS.z) },
      uVisionRadius: { value: 42 },
      uFogColor: { value: new THREE.Color(fogColorHex) },
      uDayFactor: { value: 1.0 },
    };

    this.preRevealAshenford();
    this.revealAt(START_POS.x, START_POS.z, 42, true);
    this.revealAt(GATE_POS.x, GATE_POS.z, 34, true);
  }

  private paintCpuCircle(px: number, pz: number, pr: number): void {
    const x0 = Math.max(0, Math.floor(px - pr));
    const x1 = Math.min(FOW_WIDTH - 1, Math.ceil(px + pr));
    const z0 = Math.max(0, Math.floor(pz - pr));
    const z1 = Math.min(FOW_HEIGHT - 1, Math.ceil(pz + pr));
    const invR = 1 / Math.max(0.001, pr);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - px, z - pz) * invR;
        if (d >= 1) continue;
        const val = d <= 0.45 ? 255 : Math.round((1 - (d - 0.45) / 0.55) * 255);
        const idx = z * FOW_WIDTH + x;
        if (val > this.exploredGrid[idx]) this.exploredGrid[idx] = val;
      }
    }
  }

  public getExplored(x: number, z: number): number {
    const px = Math.max(0, Math.min(FOW_WIDTH - 1, Math.round(x * FOW_PIXELS_PER_METER)));
    const pz = Math.max(0, Math.min(FOW_HEIGHT - 1, Math.round(z * FOW_PIXELS_PER_METER)));
    return this.exploredGrid[pz * FOW_WIDTH + px] / 255;
  }

  private preRevealAshenford(): void {
    const s = FOW_PIXELS_PER_METER;
    const cx = ((ASHENFORD_BOUNDS.minX + ASHENFORD_BOUNDS.maxX) * 0.5) * s;
    const cz = ((ASHENFORD_BOUNDS.minZ + ASHENFORD_BOUNDS.maxZ) * 0.5) * s;
    const grad = this.ctx.createRadialGradient(cx, cz, 26, cx, cz, 48);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(
      (ASHENFORD_BOUNDS.minX - 28) * s,
      (ASHENFORD_BOUNDS.minZ - 28) * s,
      (ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 56) * s,
      (ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 56) * s
    );

    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(
      (ASHENFORD_BOUNDS.minX - 6) * s,
      (ASHENFORD_BOUNDS.minZ - 6) * s,
      (ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 12) * s,
      (ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 12) * s
    );

    const x0 = Math.max(0, Math.floor((ASHENFORD_BOUNDS.minX - 10) * s));
    const x1 = Math.min(FOW_WIDTH - 1, Math.ceil((ASHENFORD_BOUNDS.maxX + 10) * s));
    const z0 = Math.max(0, Math.floor((ASHENFORD_BOUNDS.minZ - 10) * s));
    const z1 = Math.min(FOW_HEIGHT - 1, Math.ceil((ASHENFORD_BOUNDS.maxZ + 10) * s));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        this.exploredGrid[z * FOW_WIDTH + x] = 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  public revealAt(x: number, z: number, radiusM: number, force = false): void {
    this.uniforms.uPartyPos.value.set(x, z);
    this.uniforms.uVisionRadius.value = radiusM;

    if (!force && Math.hypot(x - this.lastStampX, z - this.lastStampZ) < 1.8) {
      return;
    }
    this.lastStampX = x;
    this.lastStampZ = z;

    const s = FOW_PIXELS_PER_METER;
    const px = x * s;
    const pz = z * s;
    const pr = radiusM * s;

    this.paintCpuCircle(px, pz, pr);

    const grad = this.ctx.createRadialGradient(px, pz, pr * 0.45, px, pz, pr);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = grad;
    this.ctx.beginPath();
    this.ctx.arc(px, pz, pr, 0, Math.PI * 2);
    this.ctx.fill();
    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

export function applyFogOfWar<T extends THREE.Material>(material: T, fogUniforms: FogUniforms): T {
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevCacheKey ? `${prevCacheKey()}_fow_v4` : 'fow_v4');

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);

    shader.uniforms.uFogTex = fogUniforms.uFogTex;
    shader.uniforms.uPartyPos = fogUniforms.uPartyPos;
    shader.uniforms.uVisionRadius = fogUniforms.uVisionRadius;
    shader.uniforms.uFogColor = fogUniforms.uFogColor;
    shader.uniforms.uDayFactor = fogUniforms.uDayFactor;

    if (!shader.vertexShader.includes('varying vec3 vFogWorldPos;')) {
      shader.vertexShader = `varying vec3 vFogWorldPos;\n${shader.vertexShader}`;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 fogWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fogWp = instanceMatrix * fogWp;
        #endif
        fogWp = modelMatrix * fogWp;
        vFogWorldPos = fogWp.xyz;`
      );
    }

    if (!shader.fragmentShader.includes('varying vec3 vFogWorldPos;')) {
      shader.fragmentShader =
        `uniform sampler2D uFogTex;\nuniform vec2 uPartyPos;\nuniform float uVisionRadius;\nuniform vec3 uFogColor;\nuniform float uDayFactor;\nvarying vec3 vFogWorldPos;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float dayT = clamp(uDayFactor, 0.0, 1.0);
        float fowExplored = texture2D(uFogTex, clamp(vFogWorldPos.xz / worldSize, 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.68, uVisionRadius * 1.15, distance(vFogWorldPos.xz, uPartyPos));

        // 96% opaque Fog-of-War shroud hiding unexplored waystations/terrain + readable explored moonlight memory
        vec3 fowShroud = mix(gl_FragColor.rgb * mix(0.08, 0.14, dayT), uFogColor, 0.96);

        float memoryFade = mix(0.42, 0.10, dayT);
        vec3 fowExploredCol = mix(vec3(0.08, 0.12, 0.20), uFogColor * 0.88, dayT);
        vec3 fowMemory = mix(gl_FragColor.rgb * (1.0 - memoryFade), fowExploredCol, mix(0.24, 0.06, dayT));
        vec3 fowRevealed = mix(fowMemory, gl_FragColor.rgb, fowActive);

        gl_FragColor.rgb = mix(fowShroud, fowRevealed, smoothstep(0.05, 0.86, fowExplored));
        float outDist = length(max(vec2(0.0), max(vec2(0.0) - vFogWorldPos.xz, vFogWorldPos.xz - worldSize)));
        float edgeFade = smoothstep(0.0, 65.0, outDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, edgeFade);`
      );
    }
  };

  material.needsUpdate = true;
  return material;
}
