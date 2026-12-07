import * as THREE from 'three';
import {
  ASHENFORD_BOUNDS,
  START_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../core/WorldMap.ts';

export const FOW_PIXELS_PER_METER = 0.5; // 210x320 texture (2m/px across 420x640m)
export const FOW_WIDTH = Math.round(WORLD_WIDTH * FOW_PIXELS_PER_METER); // 210
export const FOW_HEIGHT = Math.round(WORLD_DEPTH * FOW_PIXELS_PER_METER); // 320

export interface FogUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uFogTex: THREE.IUniform<THREE.CanvasTexture>;
  uPartyPos: THREE.IUniform<THREE.Vector2>;
  uVisionRadius: THREE.IUniform<number>;
  uFogColor: THREE.IUniform<THREE.Color>;
}

export class FogOfWarController {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  public readonly uniforms: FogUniforms;

  private lastStampX = -9999;
  private lastStampZ = -9999;

  constructor(fogColorHex = 0x99b3c4) {
    // 210x320 canvas (2m/px covering playable [0..420, 0..640])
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
      uVisionRadius: { value: 26 },
      uFogColor: { value: new THREE.Color(fogColorHex) },
    };

    this.preRevealAshenford();
    this.revealAt(START_POS.x, START_POS.z, 26, true);
  }

  private preRevealAshenford(): void {
    const s = FOW_PIXELS_PER_METER;
    const cx = ((ASHENFORD_BOUNDS.minX + ASHENFORD_BOUNDS.maxX) * 0.5) * s;
    const cz = ((ASHENFORD_BOUNDS.minZ + ASHENFORD_BOUNDS.maxZ) * 0.5) * s;
    const grad = this.ctx.createRadialGradient(cx, cz, 20, cx, cz, 36);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(
      (ASHENFORD_BOUNDS.minX - 24) * s,
      (ASHENFORD_BOUNDS.minZ - 24) * s,
      (ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 48) * s,
      (ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 48) * s
    );

    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(
      (ASHENFORD_BOUNDS.minX - 5) * s,
      (ASHENFORD_BOUNDS.minZ - 5) * s,
      (ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 10) * s,
      (ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 10) * s
    );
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

    const grad = this.ctx.createRadialGradient(px, pz, pr * 0.42, px, pz, pr);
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
  material.customProgramCacheKey = () => (prevCacheKey ? `${prevCacheKey()}_fow_v2` : 'fow_v2');

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);

    shader.uniforms.uFogTex = fogUniforms.uFogTex;
    shader.uniforms.uPartyPos = fogUniforms.uPartyPos;
    shader.uniforms.uVisionRadius = fogUniforms.uVisionRadius;
    shader.uniforms.uFogColor = fogUniforms.uFogColor;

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
        `uniform sampler2D uFogTex;\nuniform vec2 uPartyPos;\nuniform float uVisionRadius;\nuniform vec3 uFogColor;\nvarying vec3 vFogWorldPos;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        vec2 worldSize = vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)});
        float fowExplored = texture2D(uFogTex, clamp(vFogWorldPos.xz / worldSize, 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.72, uVisionRadius * 1.08, distance(vFogWorldPos.xz, uPartyPos));
        vec3 fowUnexploredCol = mix(vec3(0.027, 0.043, 0.078), uFogColor * 0.48, 0.62);
        vec3 fowExploredCol = mix(vec3(0.085, 0.125, 0.205), uFogColor * 0.78, 0.68);
        vec3 fowMemory = mix(gl_FragColor.rgb * 0.72, fowExploredCol, 0.24);
        vec3 fowRevealed = mix(fowMemory, gl_FragColor.rgb, fowActive);
        vec3 fowShroud = mix(gl_FragColor.rgb * 0.22, fowUnexploredCol, 0.68);
        gl_FragColor.rgb = mix(fowShroud, fowRevealed, smoothstep(0.04, 0.88, fowExplored));
        float outDist = length(max(vec2(0.0), max(vec2(0.0) - vFogWorldPos.xz, vFogWorldPos.xz - worldSize)));
        float edgeFade = smoothstep(0.0, 65.0, outDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, edgeFade);`
      );
    }
  };

  material.needsUpdate = true;
  return material;
}
