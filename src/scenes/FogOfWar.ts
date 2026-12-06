import * as THREE from 'three';
import { ASHENFORD_BOUNDS, START_POS, WORLD_DEPTH, WORLD_WIDTH } from '../core/WorldMap.ts';

export interface FogUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uFogTex: THREE.IUniform<THREE.CanvasTexture>;
  uPartyPos: THREE.IUniform<THREE.Vector2>;
  uVisionRadius: THREE.IUniform<number>;
}

export class FogOfWarController {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  public readonly uniforms: FogUniforms;

  private lastStampX = -9999;
  private lastStampZ = -9999;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = WORLD_WIDTH;
    this.canvas.height = WORLD_DEPTH;
    this.ctx = this.canvas.getContext('2d')!;

    // Black = unexplored (0)
    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_DEPTH);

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
      uVisionRadius: { value: 24 },
    };

    this.preRevealAshenford();
    this.revealAt(START_POS.x, START_POS.z, 24, true);
  }

  private preRevealAshenford(): void {
    // Feather-reveal the entire 4-sided Ashenford Fortress + North Gate approach on Frame 1
    const grad = this.ctx.createRadialGradient(
      80,
      197,
      18,
      80,
      197,
      30
    );
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(
      ASHENFORD_BOUNDS.minX - 16,
      ASHENFORD_BOUNDS.minZ - 16,
      ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 32,
      ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 32
    );

    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(
      ASHENFORD_BOUNDS.minX - 4,
      ASHENFORD_BOUNDS.minZ - 4,
      ASHENFORD_BOUNDS.maxX - ASHENFORD_BOUNDS.minX + 8,
      ASHENFORD_BOUNDS.maxZ - ASHENFORD_BOUNDS.minZ + 8
    );
    this.texture.needsUpdate = true;
  }

  public revealAt(x: number, z: number, radiusM: number, force = false): void {
    this.uniforms.uPartyPos.value.set(x, z);
    this.uniforms.uVisionRadius.value = radiusM;

    if (!force && Math.hypot(x - this.lastStampX, z - this.lastStampZ) < 1.5) {
      return;
    }
    this.lastStampX = x;
    this.lastStampZ = z;

    const grad = this.ctx.createRadialGradient(x, z, radiusM * 0.42, x, z, radiusM);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = grad;
    this.ctx.beginPath();
    this.ctx.arc(x, z, radiusM, 0, Math.PI * 2);
    this.ctx.fill();
    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

export function applyFogOfWar<T extends THREE.Material>(material: T, fogUniforms: FogUniforms): T {
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevCacheKey ? `${prevCacheKey()}_fow_v1` : 'fow_v1');

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);

    shader.uniforms.uFogTex = fogUniforms.uFogTex;
    shader.uniforms.uPartyPos = fogUniforms.uPartyPos;
    shader.uniforms.uVisionRadius = fogUniforms.uVisionRadius;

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
        `uniform sampler2D uFogTex;\nuniform vec2 uPartyPos;\nuniform float uVisionRadius;\nvarying vec3 vFogWorldPos;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        float fowExplored = texture2D(uFogTex, clamp(vFogWorldPos.xz / vec2(${WORLD_WIDTH.toFixed(1)}, ${WORLD_DEPTH.toFixed(1)}), 0.0, 1.0)).r;
        float fowActive = 1.0 - smoothstep(uVisionRadius * 0.72, uVisionRadius * 1.08, distance(vFogWorldPos.xz, uPartyPos));
        vec3 fowUnexploredCol = vec3(0.027, 0.043, 0.078);
        vec3 fowExploredCol = vec3(0.085, 0.125, 0.205);
        vec3 fowMemory = mix(gl_FragColor.rgb * 0.68, fowExploredCol, 0.22);
        vec3 fowRevealed = mix(fowMemory, gl_FragColor.rgb, fowActive);
        vec3 fowShroud = mix(gl_FragColor.rgb * 0.10, fowUnexploredCol, 0.72);
        gl_FragColor.rgb = mix(fowShroud, fowRevealed, smoothstep(0.04, 0.88, fowExplored));`
      );
    }
  };

  material.needsUpdate = true;
  return material;
}
