import * as THREE from 'three';
import {
  ASHENFORD_BOUNDS,
  GATE_POS,
  START_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../core/WorldMap.ts';

export const FOW_PIXELS_PER_METER = 0.5; // 320x480 texture (2m/px across 640x960m)
export const FOW_WIDTH = Math.round(WORLD_WIDTH * FOW_PIXELS_PER_METER); // 320
export const FOW_HEIGHT = Math.round(WORLD_DEPTH * FOW_PIXELS_PER_METER); // 480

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

  private lastStampX = -9999;
  private lastStampZ = -9999;

  constructor(fogColorHex = 0x99b3c4) {
    // 320x480 canvas (2m/px covering playable [0..640, 0..960])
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
      uVisionRadius: { value: 32 },
      uFogColor: { value: new THREE.Color(fogColorHex) },
      uDayFactor: { value: 1.0 },
    };

    this.preRevealAshenford();
    this.revealAt(START_POS.x, START_POS.z, 32, true);
    this.revealAt(GATE_POS.x, GATE_POS.z, 26, true);
  }

  private preRevealAshenford(): void {
    const s = FOW_PIXELS_PER_METER;
    const cx = ((ASHENFORD_BOUNDS.minX + ASHENFORD_BOUNDS.maxX) * 0.5) * s;
    const cz = ((ASHENFORD_BOUNDS.minZ + ASHENFORD_BOUNDS.maxZ) * 0.5) * s;
    const grad = this.ctx.createRadialGradient(cx, cz, 22, cx, cz, 42);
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
  material.customProgramCacheKey = () => (prevCacheKey ? `${prevCacheKey()}_fow_v3` : 'fow_v3');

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
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.72, uVisionRadius * 1.12, distance(vFogWorldPos.xz, uPartyPos));

        // 3-Tier Day-Aware FoW: kills daytime black flashlight ring while keeping eerie moonlight Night
        vec3 fowUnexploredDay = mix(vec3(0.32, 0.39, 0.44), uFogColor * 0.82, 0.55);
        vec3 fowUnexploredNight = mix(vec3(0.027, 0.043, 0.078), uFogColor * 0.40, 0.42);
        vec3 fowUnexploredCol = mix(fowUnexploredNight, fowUnexploredDay, dayT);
        vec3 fowShroud = mix(gl_FragColor.rgb * mix(0.16, 0.68, dayT), fowUnexploredCol, mix(0.92, 0.46, dayT));

        float memoryFade = mix(0.52, 0.10, dayT);
        vec3 fowExploredCol = mix(vec3(0.06, 0.10, 0.18), uFogColor * 0.90, dayT);
        vec3 fowMemory = mix(gl_FragColor.rgb * (1.0 - memoryFade), fowExploredCol, mix(0.28, 0.06, dayT));
        vec3 fowRevealed = mix(fowMemory, gl_FragColor.rgb, fowActive);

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
