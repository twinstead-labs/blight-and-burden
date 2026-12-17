export type GraphicsTier = 'high' | 'low';

export interface GraphicsProfileConfig {
  readonly tier: GraphicsTier;
  readonly shadowMapSize: 1024 | 2048;
  readonly dprCap: number;
  readonly maxPixels: number;
  readonly useEffectComposer: boolean;
  readonly bloomEnabled: boolean;
  readonly vignetteEnabled: boolean;
  readonly maxPracticalLights: number;
  readonly ecologyDensityScale: number;
  readonly showSecondaryEcoLayer: boolean;
  readonly waterAnimatedNormals: boolean;
  readonly particleCountRatio: number;
  readonly targetDrawCalls: readonly [number, number];
  readonly targetTriangles: readonly [number, number];
}

export const GFX_PROFILES: Readonly<Record<GraphicsTier, GraphicsProfileConfig>> = {
  low: {
    tier: 'low',
    shadowMapSize: 1024,
    dprCap: 1.0,
    maxPixels: 1_250_000,
    useEffectComposer: false,
    bloomEnabled: false,
    vignetteEnabled: false,
    maxPracticalLights: 2,
    ecologyDensityScale: 0.30,
    showSecondaryEcoLayer: false,
    waterAnimatedNormals: false,
    particleCountRatio: 0.35,
    targetDrawCalls: [100, 120],
    targetTriangles: [300_000, 350_000],
  },
  high: {
    tier: 'high',
    shadowMapSize: 2048,
    dprCap: 1.5,
    maxPixels: 2_100_000,
    useEffectComposer: true,
    bloomEnabled: true,
    vignetteEnabled: true,
    maxPracticalLights: 4,
    ecologyDensityScale: 1.0,
    showSecondaryEcoLayer: true,
    waterAnimatedNormals: true,
    particleCountRatio: 1.0,
    targetDrawCalls: [160, 220],
    targetTriangles: [600_000, 1_000_000],
  },
};

export const OVERWORLD_FOV_DEG = 40;
export const DEFAULT_CAMERA_PITCH_DEG = 45;
export const MIN_CAMERA_PITCH_DEG = 40;
export const MAX_CAMERA_PITCH_DEG = 52;
export const DEFAULT_ZOOM_DIST = 40;
export const MIN_ZOOM_DIST = 14;
export const MAX_ZOOM_DIST = 85;
export const CARAVAN_FORWARD_LOOK_RATIO = 0.155;

export function computeOverworldPitchDeg(zoomDist: number): number {
  const z = Math.max(MIN_ZOOM_DIST, Math.min(MAX_ZOOM_DIST, zoomDist));
  let pitch = DEFAULT_CAMERA_PITCH_DEG;
  if (z < 26) {
    const t = (z - MIN_ZOOM_DIST) / (26 - MIN_ZOOM_DIST);
    pitch = MIN_CAMERA_PITCH_DEG + t * (DEFAULT_CAMERA_PITCH_DEG - MIN_CAMERA_PITCH_DEG);
  } else if (z > 46) {
    const t = (z - 46) / (MAX_ZOOM_DIST - 46);
    pitch = DEFAULT_CAMERA_PITCH_DEG + t * (MAX_CAMERA_PITCH_DEG - DEFAULT_CAMERA_PITCH_DEG);
  }
  return Math.max(MIN_CAMERA_PITCH_DEG, Math.min(MAX_CAMERA_PITCH_DEG, pitch));
}

export const FOG_D50_CONST = 0.8325546;
export const BASE_FOG_D50_M = 155;
export const MAX_FOG_D50_M = 165;
export const SKY_DOME_RADIUS = 363; // 2.20 * 165m max D50
export const OVERWORLD_CAMERA_NEAR = 1.0;
export const OVERWORLD_CAMERA_FAR = 480; // >= 1.20 * 363m = 435.6m

export function computeFogDensityFromD50(d50Meters: number): number {
  return FOG_D50_CONST / Math.max(40, d50Meters);
}
