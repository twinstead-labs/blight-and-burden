import { EventBus } from '../core/EventBus.ts';
import { RECRUIT_DEFS, RECRUIT_IDS } from '../core/RecruitmentSystem.ts';
import {
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CAPITAL_BARRICADE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  getMainRoadPolylines,
  WORLD_DEPTH,
  WORLD_WIDTH,
  ZONE_1_MIN_Z,
  ZONE_2_MIN_Z,
} from '../core/WorldMap.ts';
import {
  calculateFastTravelPreview,
  evaluateMapClick,
  executeFastTravel,
  getHavenById,
  HAVEN_DEFS,
  type HavenId,
} from '../core/WorldMapTravel.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { HOMEWARD_PURSUIT_SQUADS } from '../data/combatData.ts';
import { TERRAIN_CATALOG } from '../data/terrain.ts';
import type { DioramaScene } from '../scenes/DioramaScene.ts';

const MAP_W = 400; // 2m per px across 800m (exact 5:7 aspect)
const MAP_H = 560; // 2m per px across 1120m

export function mapClientPointToWorld(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): { wx: number; wz: number; relX: number; relY: number } {
  const u = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const v = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  return {
    wx: u * WORLD_WIDTH,
    wz: v * WORLD_DEPTH,
    relX: clientX - rect.left,
    relY: clientY - rect.top,
  };
}

interface MarkerHit {
  x: number;
  z: number;
  title: string;
  sub: string;
  havenId?: HavenId;
}

export class WorldMapModal {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly scene: DioramaScene;
  private readonly backdropEl: HTMLElement;
  private readonly modalEl: HTMLElement;

  private isOpen = false;
  private inCombat = false;
  private selectedHavenId: HavenId = 'ashenford';
  private hintText = 'Click any explored terrain to march · Click a discovered Haven to Fast-Travel';
  private hintTone: 'info' | 'warn' = 'info';

  private sketchCanvas: HTMLCanvasElement | null = null;
  private staticCanvas: HTMLCanvasElement | null = null;
  private prebakeSketchImg: ImageData | null = null;
  private prebakeColorImg: ImageData | null = null;
  private prebakeRowCursor = 0;
  private prebakeFinalized = false;
  private prebakeTimerId: number | undefined;
  private returnBeaconTimerId: number | undefined;
  private fogCanvas: HTMLCanvasElement | null = null;
  private revealBufferCanvas: HTMLCanvasElement | null = null;
  private displayCanvas: HTMLCanvasElement | null = null;
  private tooltipEl: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private fastTravelBtn: HTMLButtonElement | null = null;
  private fastTravelMetaEl: HTMLElement | null = null;

  private markers: MarkerHit[] = [];
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement, state: WorldProofState, scene: DioramaScene) {
    this.root = root;
    this.state = state;
    this.scene = scene;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'world-map-backdrop';
    this.backdropEl.className = 'pause-modal-backdrop hidden';
    this.backdropEl.setAttribute('role', 'presentation');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'world-map-modal';
    this.modalEl.className = 'world-map-modal bb-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-labelledby', 'world-map-title');
    this.backdropEl.appendChild(this.modalEl);
    this.root.appendChild(this.backdropEl);

    this.bindEvents();
    this.scheduleBackgroundPrebake();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public toggle(force?: boolean): void {
    const next = force !== undefined ? force : !this.isOpen;
    if (next) this.open();
    else this.close();
  }

  public open(): void {
    if (this.inCombat) return;
    EventBus.emit('camp:close', undefined);
    EventBus.emit('village:close', undefined);
    EventBus.emit('recruit:close', undefined);

    this.isOpen = true;
    this.hintTone = 'info';
    this.hintText = 'Click explored terrain to set waypoint · Select a discovered Haven to Fast-Travel';
    this.pickDefaultSelectedHaven();
    this.backdropEl.classList.remove('hidden');
    // Keep Overworld ambience running (suspendAudio = false)
    this.state.setModalOpen(true, false);
    this.render();
    this.startReturnBeaconPulseIfNeeded();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.stopReturnBeaconPulse();
    this.backdropEl.classList.add('hidden');
    if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
    if (!this.state.isAudioSuspended) {
      this.state.setModalOpen(false, false);
    }
  }

  private startReturnBeaconPulseIfNeeded(): void {
    this.stopReturnBeaconPulse();
    if (!this.isOpen || !this.state.carryingBlightCore || typeof window === 'undefined') return;
    this.returnBeaconTimerId = window.setInterval(() => {
      if (!this.isOpen || !this.state.carryingBlightCore) {
        this.stopReturnBeaconPulse();
        return;
      }
      this.redrawCanvasComposite();
    }, 180);
  }

  private stopReturnBeaconPulse(): void {
    if (this.returnBeaconTimerId !== undefined && typeof window !== 'undefined') {
      window.clearInterval(this.returnBeaconTimerId);
      this.returnBeaconTimerId = undefined;
    }
  }

  private pickDefaultSelectedHaven(): void {
    const discovered = HAVEN_DEFS.filter((h) => this.state.discoveredHavens.has(h.id));
    const reachableOther = discovered.find((h) => calculateFastTravelPreview(this.state, h.id).canTravel);
    this.selectedHavenId = (reachableOther ?? discovered[0] ?? HAVEN_DEFS[0]).id;
  }

  private bindEvents(): void {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.backdropEl.addEventListener(ev, (e) => e.stopPropagation());
    }
    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        EventBus.emit('map:close', undefined);
      }
    });

    this.unsubs.push(
      EventBus.on('map:toggle', () => this.toggle()),
      EventBus.on('map:open', () => this.open()),
      EventBus.on('map:close', () => this.close()),
      EventBus.on('combat:start', () => {
        this.inCombat = true;
        if (this.isOpen) {
          this.isOpen = false;
          this.stopReturnBeaconPulse();
          this.backdropEl.classList.add('hidden');
        }
      }),
      EventBus.on('combat:ended', () => {
        this.inCombat = false;
      }),
      EventBus.on('recruit:open', () => {
        if (this.isOpen) this.close();
      }),
      EventBus.on('party:recruited', () => {
        if (this.isOpen) this.render();
      })
    );
  }

  private initPrebakeBuffers(): void {
    if (this.sketchCanvas && this.staticCanvas && this.prebakeSketchImg && this.prebakeColorImg) return;
    const sketch = document.createElement('canvas');
    sketch.width = MAP_W;
    sketch.height = MAP_H;
    const sCtx = sketch.getContext('2d')!;
    const sImg = sCtx.createImageData(MAP_W, MAP_H);

    const color = document.createElement('canvas');
    color.width = MAP_W;
    color.height = MAP_H;
    const cCtx = color.getContext('2d')!;
    const cImg = cCtx.createImageData(MAP_W, MAP_H);

    this.sketchCanvas = sketch;
    this.staticCanvas = color;
    this.prebakeSketchImg = sImg;
    this.prebakeColorImg = cImg;
    this.prebakeRowCursor = 0;
    this.prebakeFinalized = false;
  }

  private renderPrebakeRows(startRow: number, endRow: number): void {
    if (!this.prebakeSketchImg || !this.prebakeColorImg) return;
    const sData = this.prebakeSketchImg.data;
    const cData = this.prebakeColorImg.data;
    const map = this.state.map;

    for (let py = startRow; py < endRow; py++) {
      const wz = (py + 0.5) * 2;
      const vNorm = py / MAP_H;
      for (let px = 0; px < MAP_W; px++) {
        const wx = (px + 0.5) * 2;
        const uNorm = px / MAP_W;
        const bw = map.getBiomeWeights(wx, wz);
        const rInfo = map.riverInfoAt(wx, wz);
        const road = map.getRoadBlend(wx, wz);
        const wsDirt = map.getWaystationDirtBlend(wx, wz);
        const ridge = map.isChokepointRidgeAt(wx, wz);
        const h = map.getHeight(wx, wz);
        const hEast = px + 1 < MAP_W ? map.getHeight(wx + 2, wz) : h;
        const hSouth = py + 1 < MAP_H ? map.getHeight(wx, wz + 2) : h;
        const n = map.getNormal(wx, wz);

        // Layer 1 (Fog of War Shroud): Shaded sepia-charcoal cloud shroud (#5a4c3c -> #403528)
        const grain = (((Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1) + 1) % 1;
        const nCloud =
          0.5 +
          0.28 * Math.sin(px * 0.045 + py * 0.025) +
          0.22 * Math.cos(px * 0.021 - py * 0.052);
        const rad = Math.min(1, Math.hypot(uNorm - 0.5, vNorm - 0.5) * 1.24);
        let sr = 90 * (1 - rad) + 64 * rad + grain * 6 + (nCloud - 0.5) * 14;
        let sg = 76 * (1 - rad) + 53 * rad + grain * 5 + (nCloud - 0.5) * 11;
        let sb = 60 * (1 - rad) + 40 * rad + grain * 4 + (nCloud - 0.5) * 9;

        const band = Math.floor(h / 3.5);
        const isContour = Math.floor(hEast / 3.5) !== band || Math.floor(hSouth / 3.5) !== band;
        if (isContour && h > 1.2) {
          sr -= 6;
          sg -= 5;
          sb -= 4;
        }
        if (ridge || h > 10.5) {
          const rt = ridge ? 0.24 : Math.min(0.18, (h - 10.5) / 22);
          sr = sr * (1 - rt) + 46 * rt;
          sg = sg * (1 - rt) + 37 * rt;
          sb = sb * (1 - rt) + 29 * rt;
        }
        if (rInfo.inRiver) {
          sr = sr * 0.78 + 46 * 0.22;
          sg = sg * 0.78 + 56 * 0.22;
          sb = sb * 0.78 + 58 * 0.22;
        }

        const idx = (py * MAP_W + px) * 4;
        sData[idx] = Math.max(0, Math.min(255, Math.round(sr)));
        sData[idx + 1] = Math.max(0, Math.min(255, Math.round(sg)));
        sData[idx + 2] = Math.max(0, Math.min(255, Math.round(sb)));
        sData[idx + 3] = 255;

        // Layer 2 (Revealed Chart): 15th-Century Warm Aged Parchment (#d6c4a1 center -> #c5b089 edges)
        const vellumR = 216 * (1 - rad) + 196 * rad + (grain - 0.5) * 9;
        const vellumG = 198 * (1 - rad) + 174 * rad + (grain - 0.5) * 8;
        const vellumB = 162 * (1 - rad) + 135 * rad + (grain - 0.5) * 6;

        const zTintR = 178 * bw.z1 + 158 * bw.z2 + 168 * bw.z3;
        const zTintG = 182 * bw.z1 + 162 * bw.z2 + 148 * bw.z3;
        const zTintB = 132 * bw.z1 + 142 * bw.z2 + 128 * bw.z3;
        let cr = vellumR * 0.70 + zTintR * 0.30;
        let cg = vellumG * 0.70 + zTintG * 0.30;
        let cb = vellumB * 0.70 + zTintB * 0.30;

        if (bw.mud > 0.25) {
          const mt = Math.min(1, bw.mud) * 0.34;
          cr = cr * (1 - mt) + 148 * mt;
          cg = cg * (1 - mt) + 128 * mt;
          cb = cb * (1 - mt) + 100 * mt;
        }
        if (bw.spore > 0.25) {
          const st = Math.min(1, bw.spore) * 0.30;
          cr = cr * (1 - st) + 152 * st;
          cg = cg * (1 - st) + 136 * st;
          cb = cb * (1 - st) + 146 * st;
        }

        // Subtle cartographic relief shading + sepia iso-elevation lines
        const shade = Math.max(-0.2, Math.min(0.2, (-n.x * 0.65 - n.z * 0.55) * 0.45));
        cr += shade * 28;
        cg += shade * 24;
        cb += shade * 18;
        if (isContour && h > 1.4) {
          cr -= 14;
          cg -= 12;
          cb -= 10;
        }

        if (ridge || h > 9.5) {
          const hatch = (px + py) % 4 === 0 || (px * 2 - py + 800) % 7 === 0;
          const rt = ridge ? 0.38 : Math.min(0.32, (h - 9.5) / 18);
          if (hatch) {
            cr = cr * (1 - rt) + 92 * rt;
            cg = cg * (1 - rt) + 72 * rt;
            cb = cb * (1 - rt) + 52 * rt;
          } else {
            cr = cr * (1 - rt) + 168 * rt;
            cg = cg * (1 - rt) + 144 * rt;
            cb = cb * (1 - rt) + 112 * rt;
          }
        }

        if (road > 0.22 || wsDirt > 0.25) {
          const p = Math.min(1, Math.max(road, wsDirt));
          cr = cr * (1 - p * 0.48) + 232 * (p * 0.48);
          cg = cg * (1 - p * 0.48) + 218 * (p * 0.48);
          cb = cb * (1 - p * 0.48) + 184 * (p * 0.48);
        }

        // Ink-outlined muted slate-teal watercolor rivers
        if (rInfo.inRiver) {
          const dt = 0.78 + rInfo.depthFactor * 0.16;
          cr = cr * (1 - dt) + 106 * dt;
          cg = cg * (1 - dt) + 138 * dt;
          cb = cb * (1 - dt) + 148 * dt;
        } else if (rInfo.bankDist < 2.2) {
          const bt = (1 - rInfo.bankDist / 2.2) * 0.62;
          cr = cr * (1 - bt) + 64 * bt;
          cg = cg * (1 - bt) + 46 * bt;
          cb = cb * (1 - bt) + 32 * bt;
        }

        cData[idx] = Math.max(0, Math.min(255, Math.round(cr)));
        cData[idx + 1] = Math.max(0, Math.min(255, Math.round(cg)));
        cData[idx + 2] = Math.max(0, Math.min(255, Math.round(cb)));
        cData[idx + 3] = 255;
      }
    }
  }

  private finalizePrebakedCanvases(): void {
    if (this.prebakeFinalized || !this.sketchCanvas || !this.staticCanvas || !this.prebakeSketchImg || !this.prebakeColorImg) {
      return;
    }
    this.prebakeFinalized = true;
    const sketch = this.sketchCanvas;
    const color = this.staticCanvas;
    const sCtx = sketch.getContext('2d')!;
    const cCtx = color.getContext('2d')!;
    sCtx.putImageData(this.prebakeSketchImg, 0, 0);
    cCtx.putImageData(this.prebakeColorImg, 0, 0);
    const map = this.state.map;

    // Double-ruled dark-sepia cartography border frame + metric ticks on BOTH layers
    for (const [ctx, strokeClr] of [
      [sCtx, 'rgba(34, 24, 15, 0.75)'],
      [cCtx, '#2b1e14'],
    ] as const) {
      ctx.save();
      ctx.strokeStyle = strokeClr;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(3.5, 3.5, MAP_W - 7, MAP_H - 7);
      ctx.lineWidth = 0.75;
      ctx.strokeRect(6.5, 6.5, MAP_W - 13, MAP_H - 13);
      for (let x = 20; x < MAP_W; x += 20) {
        ctx.beginPath();
        ctx.moveTo(x, 3.5);
        ctx.lineTo(x, 7.5);
        ctx.moveTo(x, MAP_H - 7.5);
        ctx.lineTo(x, MAP_H - 3.5);
        ctx.stroke();
      }
      for (let y = 20; y < MAP_H; y += 20) {
        ctx.beginPath();
        ctx.moveTo(3.5, y);
        ctx.lineTo(7.5, y);
        ctx.moveTo(MAP_W - 7.5, y);
        ctx.lineTo(MAP_W - 3.5, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hand-inked mountain ridges along ZONE_1_MIN_Z and ZONE_2_MIN_Z chokepoint ranges (passes left open)
    const drawMountainPeak = (ctx: CanvasRenderingContext2D, mx: number, my: number, scale: number, isFoW: boolean) => {
      const h = 7.5 * scale;
      const w = 6.2 * scale;
      ctx.save();
      ctx.translate(mx, my);
      ctx.beginPath();
      ctx.moveTo(-w, 2);
      ctx.lineTo(0, -h);
      ctx.lineTo(w, 2);
      ctx.closePath();
      ctx.fillStyle = isFoW ? 'rgba(66, 54, 42, 0.45)' : 'rgba(176, 150, 114, 0.78)';
      ctx.fill();
      // Right-slope ink shadow hatching
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(w, 2);
      ctx.lineTo(1.2, 2);
      ctx.closePath();
      ctx.fillStyle = isFoW ? 'rgba(32, 25, 19, 0.48)' : 'rgba(68, 50, 34, 0.42)';
      ctx.fill();
      ctx.strokeStyle = isFoW ? 'rgba(28, 21, 15, 0.46)' : '#2b1e14';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-w, 2);
      ctx.lineTo(0, -h);
      ctx.lineTo(w, 2);
      ctx.moveTo(0, -h);
      ctx.lineTo(0.8, 2);
      ctx.stroke();
      ctx.restore();
    };

    const ridgeDefs: Array<{ zWorld: number; passX: number }> = [
      { zWorld: ZONE_1_MIN_Z, passX: CHOKEPOINT_1_POS.x },
      { zWorld: ZONE_2_MIN_Z, passX: CHOKEPOINT_2_POS.x },
    ];
    for (const r of ridgeDefs) {
      for (let wx = 24; wx <= WORLD_WIDTH - 24; wx += 22) {
        if (Math.abs(wx - r.passX) < 18) continue;
        const jx = Math.sin(wx * 0.13 + r.zWorld * 0.05) * 4;
        const jz = Math.cos(wx * 0.09 + r.zWorld * 0.03) * 6;
        const sc = 0.88 + ((wx * 17) % 5) * 0.07;
        drawMountainPeak(cCtx, (wx + jx) / 2, (r.zWorld + jz) / 2, sc, false);
        drawMountainPeak(sCtx, (wx + jx) / 2, (r.zWorld + jz) / 2, sc, true);
      }
    }

    // Painterly ink-and-watercolor miniature forest tufts synced to live map.trees
    cCtx.save();
    for (let i = 0; i < map.trees.length; i += 7) {
      const t = map.trees[i];
      if (map.riverInfoAt(t.x, t.z).bankDist < 3) continue;
      const mx = t.x / 2;
      const my = t.z / 2;
      cCtx.fillStyle =
        t.zone === 1
          ? 'rgba(116, 134, 86, 0.68)'
          : t.zone === 2
            ? 'rgba(98, 114, 88, 0.65)'
            : 'rgba(112, 100, 86, 0.56)';
      cCtx.strokeStyle = 'rgba(43, 30, 20, 0.68)';
      cCtx.lineWidth = 0.75;
      cCtx.beginPath();
      cCtx.arc(mx, my - 1.2, 2.2, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.stroke();
      cCtx.beginPath();
      cCtx.moveTo(mx, my + 1.0);
      cCtx.lineTo(mx, my + 2.3);
      cCtx.stroke();
    }
    cCtx.restore();

    // Warm cream dashed cartographic trails synced 100% from getMainRoadPolylines()
    const roads = getMainRoadPolylines();
    cCtx.save();
    cCtx.lineCap = 'round';
    cCtx.lineJoin = 'round';
    for (const poly of roads) {
      if (poly.length < 2) continue;
      cCtx.beginPath();
      for (let i = 0; i < poly.length; i++) {
        const rx = poly[i][0] / 2;
        const ry = poly[i][1] / 2;
        if (i === 0) cCtx.moveTo(rx, ry);
        else cCtx.lineTo(rx, ry);
      }
      cCtx.strokeStyle = 'rgba(72, 50, 31, 0.65)';
      cCtx.lineWidth = 3.2;
      cCtx.setLineDash([]);
      cCtx.stroke();

      cCtx.strokeStyle = '#efe3c8';
      cCtx.lineWidth = 1.6;
      cCtx.setLineDash([4, 3]);
      cCtx.stroke();
    }
    cCtx.setLineDash([]);
    cCtx.restore();

    // Bridges & Ashenford keep walls on color canvas
    for (const br of map.bridges) {
      cCtx.save();
      cCtx.translate(br.x / 2, br.z / 2);
      cCtx.rotate(-br.yaw);
      if (br.broken) {
        cCtx.fillStyle = '#8b6a48';
        cCtx.strokeStyle = '#2b1e14';
        cCtx.lineWidth = 0.9;
        cCtx.fillRect(-3.5, 2, 7, 4);
        cCtx.strokeRect(-3.5, 2, 7, 4);
        cCtx.fillRect(-3.5, -6, 7, 4);
        cCtx.strokeRect(-3.5, -6, 7, 4);
        cCtx.strokeStyle = '#b3342c';
        cCtx.lineWidth = 1.6;
        cCtx.beginPath();
        cCtx.moveTo(-4, -3);
        cCtx.lineTo(4, 3);
        cCtx.moveTo(4, -3);
        cCtx.lineTo(-4, 3);
        cCtx.stroke();
      } else {
        cCtx.fillStyle = '#d4b37d';
        cCtx.strokeStyle = '#2b1e14';
        cCtx.lineWidth = 1.05;
        cCtx.fillRect(-3.5, -5.5, 7, 11);
        cCtx.strokeRect(-3.5, -5.5, 7, 11);
      }
      cCtx.restore();
    }

    // Weathered sepia ink & warm sandstone wash around Ashenford
    cCtx.save();
    cCtx.fillStyle = 'rgba(148, 122, 86, 0.48)';
    cCtx.strokeStyle = '#2b1e14';
    cCtx.lineWidth = 1.5;
    cCtx.fillRect(350 / 2, 980 / 2, 100 / 2, 68 / 2);
    cCtx.strokeRect(350 / 2, 980 / 2, 100 / 2, 68 / 2);
    cCtx.restore();

    // Dark-sepia (#2b1e14) antique calligraphic labels with subtle light-parchment halo
    const drawSepiaLabel = (
      ctx: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
      font: string,
      isFoW: boolean
    ) => {
      ctx.save();
      ctx.font = font;
      if (isFoW) {
        ctx.fillStyle = 'rgba(214, 196, 161, 0.42)';
        ctx.fillText(text, x, y);
      } else {
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(234, 217, 183, 0.88)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = '#2b1e14';
        ctx.fillText(text, x, y);
      }
      ctx.restore();
    };

    for (const [ctx, isFoW] of [
      [sCtx, true],
      [cCtx, false],
    ] as const) {
      drawSepiaLabel(ctx, '← Valenhold', 14, CAPITAL_BARRICADE_POS.z / 2 + 14, 'italic 700 10.5px Georgia, serif', isFoW);
      drawSepiaLabel(ctx, 'ASH SCAR', 14, 24, '700 11px Georgia, serif', isFoW);
      drawSepiaLabel(ctx, 'SPORE MIRE', 14, ZONE_2_MIN_Z / 2 + 24, '700 11px Georgia, serif', isFoW);
      drawSepiaLabel(ctx, 'MOSSY FRINGE', 14, ZONE_1_MIN_Z / 2 + 24, '700 11px Georgia, serif', isFoW);
      drawSepiaLabel(ctx, 'Ashenford', 362 / 2, 1066 / 2, 'italic 700 10px Georgia, serif', isFoW);
    }
  }

  private scheduleBackgroundPrebake(): void {
    if (typeof window === 'undefined') return;
    this.prebakeTimerId = window.setTimeout(() => {
      this.initPrebakeBuffers();
      const stepSlice = () => {
        if (this.prebakeFinalized) return;
        const nextRow = Math.min(MAP_H, this.prebakeRowCursor + 28);
        this.renderPrebakeRows(this.prebakeRowCursor, nextRow);
        this.prebakeRowCursor = nextRow;
        if (this.prebakeRowCursor >= MAP_H) {
          this.finalizePrebakedCanvases();
          this.prebakeTimerId = undefined;
        } else {
          this.prebakeTimerId = window.setTimeout(stepSlice, 10);
        }
      };
      stepSlice();
    }, 320);
  }

  private ensureParchmentAndColorCanvases(): { sketch: HTMLCanvasElement; color: HTMLCanvasElement } {
    this.initPrebakeBuffers();
    if (!this.prebakeFinalized) {
      if (this.prebakeTimerId !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(this.prebakeTimerId);
        this.prebakeTimerId = undefined;
      }
      if (this.prebakeRowCursor < MAP_H) {
        this.renderPrebakeRows(this.prebakeRowCursor, MAP_H);
        this.prebakeRowCursor = MAP_H;
      }
      this.finalizePrebakedCanvases();
    }
    return { sketch: this.sketchCanvas!, color: this.staticCanvas! };
  }

  private drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(229, 212, 178, 0.90)';
    ctx.strokeStyle = '#2b1e14';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 17.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(43, 30, 20, 0.55)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0, 0, 14.2, 0, Math.PI * 2);
    ctx.stroke();

    // 4-point antique ink & gold compass star
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = i === 0 ? '#b67d2d' : '#735739';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(3.2, 0);
      ctx.lineTo(0, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2b1e14';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(-3.2, 0);
      ctx.lineTo(0, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#2b1e14';
    ctx.font = '700 8px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -20.5);
    ctx.restore();
  }

  private computeZoneExplorationStats(grid: Uint8Array): { z1Pct: number; z2Pct: number; z3Pct: number } {
    const z1MinRow = Math.floor(ZONE_1_MIN_Z / 2);
    const z2MinRow = Math.floor(ZONE_2_MIN_Z / 2);
    let c1 = 0, t1 = 0, c2 = 0, t2 = 0, c3 = 0, t3 = 0;

    for (let row = 0; row < MAP_H; row += 2) {
      for (let col = 0; col < MAP_W; col += 2) {
        const exp = grid[row * MAP_W + col] >= 46;
        if (row >= z1MinRow) {
          t1++;
          if (exp) c1++;
        } else if (row >= z2MinRow) {
          t2++;
          if (exp) c2++;
        } else {
          t3++;
          if (exp) c3++;
        }
      }
    }
    return {
      z1Pct: t1 > 0 ? Math.round((c1 / t1) * 100) : 0,
      z2Pct: t2 > 0 ? Math.round((c2 / t2) * 100) : 0,
      z3Pct: t3 > 0 ? Math.round((c3 / t3) * 100) : 0,
    };
  }

  private redrawCanvasComposite(): void {
    const canvas = this.displayCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const { sketch, color } = this.ensureParchmentAndColorCanvases();
    ctx.clearRect(0, 0, MAP_W, MAP_H);

    // Layer 1: Weathered misty parchment ink-sketch across the whole frontier
    ctx.drawImage(sketch, 0, 0);

    // Layer 2: Composite vibrant discovered terrain masked softly by FogOfWar exploration
    const snap = this.scene.getFogGridSnapshot();
    if (!this.fogCanvas) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = MAP_W;
      this.fogCanvas.height = MAP_H;
    }
    if (!this.revealBufferCanvas) {
      this.revealBufferCanvas = document.createElement('canvas');
      this.revealBufferCanvas.width = MAP_W;
      this.revealBufferCanvas.height = MAP_H;
    }
    const fCtx = this.fogCanvas.getContext('2d')!;
    const fImg = fCtx.createImageData(MAP_W, MAP_H);
    const fData = fImg.data;
    const grid = snap.grid;
    const len = Math.min(grid.length, MAP_W * MAP_H);
    for (let i = 0; i < len; i++) {
      const val = grid[i];
      const revealAlpha = val >= 190 ? 255 : val <= 45 ? 0 : Math.round(((val - 45) / 145) * 255);
      const o = i * 4;
      fData[o] = 255;
      fData[o + 1] = 255;
      fData[o + 2] = 255;
      fData[o + 3] = revealAlpha;
    }
    fCtx.putImageData(fImg, 0, 0);

    const rCtx = this.revealBufferCanvas.getContext('2d')!;
    rCtx.clearRect(0, 0, MAP_W, MAP_H);
    rCtx.globalCompositeOperation = 'source-over';
    rCtx.drawImage(color, 0, 0);
    rCtx.globalCompositeOperation = 'destination-in';
    rCtx.filter = 'blur(4.5px)';
    rCtx.drawImage(this.fogCanvas, 0, 0);
    rCtx.filter = 'none';
    rCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.revealBufferCanvas, 0, 0);

    // 2. Crisp sepia-rimmed waypoint path when marching
    const wps = this.scene.getActiveWaypoints();
    if (wps.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#2b1e14';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(this.state.partyX / 2, this.state.partyZ / 2);
      for (const wp of wps) {
        ctx.lineTo(wp.x / 2, wp.z / 2);
      }
      ctx.stroke();
      ctx.strokeStyle = '#ffe29c';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const last = wps[wps.length - 1];
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffe29c';
      ctx.strokeStyle = '#2b1e14';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(last.x / 2, last.z / 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3. Collect interactive markers (only Ashenford or Fog-explored landmarks)
    const markers: MarkerHit[] = [];
    const exp = (x: number, z: number) => this.scene.getFogExplored(x, z) >= 0.18;

    // Havens
    for (const h of HAVEN_DEFS) {
      const mx = h.iconX / 2;
      const my = h.iconZ / 2;
      if (h.id !== 'ashenford' && !this.state.discoveredHavens.has(h.id) && !exp(h.iconX, h.iconZ)) {
        continue;
      }
      const isSelected = this.selectedHavenId === h.id;
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = h.id === 'ashenford' ? '#c99b52' : '#d89b4e';
      ctx.strokeStyle = isSelected ? '#fff2d2' : '#24180d';
      ctx.lineWidth = isSelected ? 2.0 : 1.4;
      if (h.id === 'ashenford') {
        if (this.state.carryingBlightCore) {
          const pulse = 0.5 + 0.5 * Math.sin((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.006);
          ctx.save();
          ctx.strokeStyle = `rgba(243, 200, 114, ${(0.55 + pulse * 0.4).toFixed(2)})`;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(0, 0, 9.5 + pulse * 4.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255, 226, 152, 0.72)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(0, 0, 14.5 + pulse * 3.0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        // Weathered sepia & warm brass crenellated keep silhouette
        ctx.beginPath();
        ctx.moveTo(-6, 5);
        ctx.lineTo(-6, -4);
        ctx.lineTo(-3.5, -4);
        ctx.lineTo(-3.5, -2);
        ctx.lineTo(-1.5, -2);
        ctx.lineTo(-1.5, -5.5);
        ctx.lineTo(1.5, -5.5);
        ctx.lineTo(1.5, -2);
        ctx.lineTo(3.5, -2);
        ctx.lineTo(3.5, -4);
        ctx.lineTo(6, -4);
        ctx.lineTo(6, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#24180d';
        ctx.fillRect(-1.5, 1, 3, 4);
      } else {
        // Waystation sanctuary pitched tent + campfire diamond stamp
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(5.8, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-5.8, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#2b1e14';
        ctx.beginPath();
        ctx.moveTo(0, -3.2);
        ctx.lineTo(2.4, 2.2);
        ctx.lineTo(-2.4, 2.2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      const ft = calculateFastTravelPreview(this.state, h.id);
      markers.push({
        x: h.iconX,
        z: h.iconZ,
        title:
          h.id === 'ashenford' && this.state.carryingBlightCore
            ? 'RETURN OBJECTIVE · Ashenford Garrison-Town'
            : h.name,
        sub:
          h.id === 'ashenford' && this.state.carryingBlightCore
            ? 'Bring the Blight Core home to Ashenford'
            : ft.canTravel
              ? `Fast-Travel Ready (~${ft.hours}h · -${ft.stamCost} Stam)`
              : ft.reason ?? 'Safe Haven',
        havenId: h.id,
      });
    }

    // Explored Broken Bridge
    if (exp(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z)) {
      const mx = BROKEN_BRIDGE_POS.x / 2;
      const my = BROKEN_BRIDGE_POS.z / 2;
      ctx.save();
      ctx.fillStyle = '#d4b37d';
      ctx.strokeStyle = '#2b1e14';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.rect(mx - 4.5, my - 3.5, 9, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      markers.push({
        x: BROKEN_BRIDGE_POS.x,
        z: BROKEN_BRIDGE_POS.z,
        title: 'Broken Bridge (Emergency Timber Crossing)',
        sub: 'Blasted stone span · Walkable over heavy timber planks',
      });
    }

    // Explored POIs (Miniature Ruin Pillar Banner Stamp)
    for (const poi of this.state.map.pois) {
      if (!exp(poi.x, poi.z) && !poi.discovered) continue;
      const mx = poi.x / 2;
      const my = poi.z / 2;
      ctx.save();
      ctx.fillStyle = poi.looted ? '#4e855f' : '#c99742';
      ctx.strokeStyle = '#2b1e14';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (poi.looted) {
        ctx.strokeStyle = '#f6f2e2';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(mx - 2.2, my);
        ctx.lineTo(mx - 0.5, my + 2);
        ctx.lineTo(mx + 2.5, my - 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#2b1e14';
        ctx.fillRect(mx - 1.3, my - 2.2, 2.6, 4.4);
      }
      ctx.restore();

      markers.push({
        x: poi.x,
        z: poi.z,
        title: poi.name,
        sub: poi.looted ? `Zone ${poi.zone} · Scavenged ✓` : `Zone ${poi.zone} · Unlooted Lore Site`,
      });
    }

    // Explored Blight Lairs
    for (const lair of this.state.map.blightLairs) {
      if (!exp(lair.x, lair.z)) continue;
      const cleared = this.state.clearedLairIds.has(lair.id);
      const mx = lair.x / 2;
      const my = lair.z / 2;
      ctx.save();
      ctx.fillStyle = cleared ? 'rgba(110, 96, 128, 0.58)' : '#a855e8';
      ctx.strokeStyle = cleared ? '#3c3445' : '#2c0f45';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx, my, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (cleared) {
        ctx.strokeStyle = '#dfd8ea';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(mx - 2, my - 2);
        ctx.lineTo(mx + 2, my + 2);
        ctx.moveTo(mx + 2, my - 2);
        ctx.lineTo(mx - 2, my + 2);
        ctx.stroke();
      }
      ctx.restore();

      markers.push({
        x: lair.x,
        z: lair.z,
        title: lair.name,
        sub: cleared ? `Zone ${lair.zone} · Cleared ✓` : `Zone ${lair.zone} · Active Blight Lair (1.4× XP)`,
      });
    }

    // Recruitable Frontier Specialists (Pip in Z1, Tamsin in Z2) once explored and unrecruited
    for (const rid of RECRUIT_IDS) {
      if (this.state.isRecruited(rid)) continue;
      const def = RECRUIT_DEFS[rid];
      if (!exp(def.worldX, def.worldZ)) continue;
      const mx = def.worldX / 2;
      const my = def.worldZ / 2;
      ctx.save();
      ctx.fillStyle = '#e7b85e';
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? 5.8 : 2.6;
        const px = mx + Math.cos(ang) * rad;
        const py = my + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      markers.push({
        x: def.worldX,
        z: def.worldZ,
        title: `${def.name} · ${def.title}`,
        sub: `Recruitable Specialist · ${def.zoneLabel}`,
      });
    }

    // Gatekeepers 1 & 2
    const gks: Array<{ pos: { x: number; z: number }; id: 'z1' | 'z2'; title: string; recLv: number }> = [
      { pos: CHOKEPOINT_1_POS, id: 'z1', title: 'Bridge of Thorns Gatekeeper', recLv: 3 },
      { pos: CHOKEPOINT_2_POS, id: 'z2', title: 'Ash-Gate Crossing Warlord', recLv: 6 },
    ];
    for (const gk of gks) {
      if (!exp(gk.pos.x, gk.pos.z)) continue;
      const defeated = this.state.gatekeepersDefeated[gk.id];
      const mx = gk.pos.x / 2;
      const my = gk.pos.z / 2;
      ctx.save();
      ctx.fillStyle = defeated ? '#4e9e68' : '#d64545';
      ctx.strokeStyle = '#140b0b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(mx, my - 5.5);
      ctx.lineTo(mx + 5.2, my + 4);
      ctx.lineTo(mx - 5.2, my + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      markers.push({
        x: gk.pos.x,
        z: gk.pos.z,
        title: gk.title,
        sub: defeated ? 'Canyon Pass Unsealed ✓' : `Sealed · Recommended Lv.${gk.recLv}`,
      });
    }

    // Boss Crater
    if (exp(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z) || this.state.finalBossDefeated) {
      const mx = BOSS_CRATER_POS.x / 2;
      const my = BOSS_CRATER_POS.z / 2;
      const cleared = this.state.finalBossDefeated;
      ctx.save();
      if (cleared) {
        ctx.fillStyle = '#4e9e68';
        ctx.strokeStyle = '#142619';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(mx, my, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ecfff0';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(mx - 2.6, my);
        ctx.lineTo(mx - 0.6, my + 2.3);
        ctx.lineTo(mx + 3.0, my - 2.2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#c470ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#3a145c';
        ctx.fill();
      }
      ctx.restore();

      markers.push({
        x: BOSS_CRATER_POS.x,
        z: BOSS_CRATER_POS.z,
        title: 'The Boss Crater',
        sub: cleared
          ? 'Crater Cleared ✓ · Blight Core Extracted'
          : 'Zone 3 Source · The Hollowed Progenitor (Rec. Lv.7)',
      });
    }

    // Active Homeward March Blight Pursuit Intercepts
    if (this.state.carryingBlightCore && !this.state.campaignCompleted) {
      const pulse = 0.5 + 0.5 * Math.sin((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.008);
      for (const sq of HOMEWARD_PURSUIT_SQUADS) {
        if (this.state.pursuitClearedIds.has(sq.id)) continue;
        const snapped = this.state.map.snapToWalkable(sq.x, sq.z);
        const mx = snapped.x / 2;
        const my = snapped.z / 2;
        ctx.save();
        ctx.strokeStyle = `rgba(232, 72, 72, ${(0.45 + pulse * 0.45).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(mx, my, 7.2 + pulse * 2.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#e04848';
        ctx.strokeStyle = '#1d0909';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(mx, my - 5.5);
        ctx.lineTo(mx + 5.2, my);
        ctx.lineTo(mx, my + 5.5);
        ctx.lineTo(mx - 5.2, my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        markers.push({
          x: snapped.x,
          z: snapped.z,
          title: `BLIGHT PURSUIT · ${sq.name}`,
          sub: `Homeward March Intercept · Rec. Lv.${sq.recommendedLevel} (-5% Creep)`,
        });
      }
    }

    // 4. Caravan Marker + Ink-Rimmed Brass Facing Arrow
    const cx = this.state.partyX / 2;
    const cy = this.state.partyZ / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255, 240, 198, 0.52)';
    ctx.strokeStyle = '#2b1e14';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e6aa38';
    ctx.strokeStyle = '#2b1e14';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6.2);
    ctx.lineTo(5.2, 4.2);
    ctx.lineTo(0, 1.8);
    ctx.lineTo(-5.2, 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 5. Decorative Brass Compass Rose (Bottom-Right Corner)
    this.drawCompassRose(ctx, MAP_W - 30, MAP_H - 30);

    this.markers = markers;
  }

  private setInlineHint(text: string, tone: 'info' | 'warn'): void {
    this.hintText = text;
    this.hintTone = tone;
    if (this.hintEl) {
      this.hintEl.textContent = text;
      this.hintEl.className = `wmm-hint-bar ${tone}`;
    }
  }

  private syncFastTravelBar(): void {
    const haven = getHavenById(this.selectedHavenId) ?? HAVEN_DEFS[0];
    const ft = calculateFastTravelPreview(this.state, haven.id);

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-haven-select]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.havenSelect === haven.id);
    });

    if (this.fastTravelMetaEl) {
      if (ft.canTravel) {
        const creepStr = ft.projectedClock.dawnsCrossed > 0 ? ' (+Daily Creep)' : '';
        this.fastTravelMetaEl.textContent = `${haven.shortName} · ${ft.distM}m · ~${ft.hours}h (→ Day ${ft.projectedClock.day} ${ft.projectedClock.formattedTime}${creepStr}) · -${ft.stamCost} Stam · -${ft.sustCost} Sust`;
      } else {
        this.fastTravelMetaEl.textContent = `${haven.shortName} · ${ft.reason ?? 'Unavailable'}`;
      }
    }

    if (this.fastTravelBtn) {
      this.fastTravelBtn.disabled = !ft.canTravel;
      this.fastTravelBtn.textContent = ft.canTravel
        ? `Fast-Travel (~${ft.hours}h · -${ft.stamCost} ST)`
        : 'Fast-Travel Unavailable';
    }
  }

  private render(): void {
    if (!this.isOpen) return;
    const snap = this.scene.getFogGridSnapshot();
    const zonePct = this.computeZoneExplorationStats(snap.grid);
    const totalLairs = this.state.map.blightLairs.length;
    const clearedLairs = this.state.clearedLairIds.size;
    const gkCount = (this.state.gatekeepersDefeated.z1 ? 1 : 0) + (this.state.gatekeepersDefeated.z2 ? 1 : 0);

    const havenPillsHtml = HAVEN_DEFS.map((h) => {
      const discovered = this.state.discoveredHavens.has(h.id);
      const active = this.selectedHavenId === h.id;
      return `
        <button type="button" class="wmm-haven-pill bb-btn${active ? ' active' : ''}" data-haven-select="${h.id}" ${!discovered ? 'disabled' : ''}>
          ${discovered ? h.shortName : `??? (Z${h.zone})`}
        </button>
      `;
    }).join('');

    this.modalEl.innerHTML = `
      <div class="bb-modal-head">
        <div>
          <h2 class="bb-modal-title" id="world-map-title">Northern Frontier Cartography</h2>
          <div class="wmm-subtitle">Day ${this.state.day} · ${this.state.time.getFormattedTime()} · ${this.state.getLocationPillText()}</div>
        </div>
        <button type="button" class="pause-close-btn bb-btn" id="btn-map-close" title="Close [M / Esc]">×</button>
      </div>
      <div class="bb-divider"></div>

      <div class="wmm-body">
        <div class="wmm-canvas-frame">
          <canvas id="wmm-canvas" width="${MAP_W}" height="${MAP_H}"></canvas>
          <div class="wmm-tooltip bb-tooltip hidden" id="wmm-tooltip"></div>
        </div>

        <div class="wmm-side-col">
          <div class="wmm-card">
            <div class="wmm-card-title">Zone Progress</div>
            <div class="wmm-prog-row"><span>Z1 · Mossy Fringe</span><strong>${zonePct.z1Pct}%</strong></div>
            <div class="wmm-prog-row"><span>Z2 · Spore Mire</span><strong>${zonePct.z2Pct}%</strong></div>
            <div class="wmm-prog-row"><span>Z3 · Ash Scar</span><strong>${zonePct.z3Pct}%</strong></div>
            <div class="wmm-prog-row"><span>Gatekeepers</span><strong>${gkCount}/2</strong></div>
            <div class="wmm-prog-row"><span>Blight Lairs</span><strong>${clearedLairs}/${totalLairs}</strong></div>
            <div class="wmm-prog-row"><span>Lore POIs</span><strong>${this.state.lootedPois.size}/${this.state.map.pois.length}</strong></div>
          </div>

          <div class="wmm-card">
            <div class="wmm-card-title">Map Legend</div>
            <div class="wmm-legend-list">
              <div><span class="leg-dot caravan"></span> Caravan Position</div>
              <div><span class="leg-dot haven"></span> Haven (Click to Fast-Travel)</div>
              <div><span class="leg-dot poi"></span> Lore POI / Scavenged ✓</div>
              <div><span class="leg-dot recruit"></span> Recruitable Specialist</div>
              <div><span class="leg-dot lair"></span> Blight Lair (1.4× XP)</div>
              <div><span class="leg-dot gk"></span> Gatekeeper / Open Pass</div>
              <div><span class="leg-dot crater"></span> Boss Crater (Northern Source)</div>
              ${
                this.state.carryingBlightCore && !this.state.campaignCompleted
                  ? '<div><span class="leg-dot pursuit"></span> Blight Pursuit Intercept</div>'
                  : ''
              }
            </div>
          </div>

          <div class="wmm-card wmm-haven-card">
            <div class="wmm-card-title">Discovered Havens</div>
            ${
              this.state.carryingBlightCore && !this.state.campaignCompleted
                ? '<div class="wmm-sealed-banner" id="wmm-sealed-banner">Carrying the Blight Core — Fast-Travel sealed! March south to Ashenford.</div>'
                : ''
            }
            <div class="wmm-haven-pills">${havenPillsHtml}</div>
            <div class="wmm-ft-meta" id="wmm-ft-meta"></div>
            <button type="button" class="bb-btn-primary wmm-ft-btn" id="btn-map-fast-travel">Fast-Travel</button>
          </div>
        </div>
      </div>

      <div class="wmm-hint-bar ${this.hintTone}" id="wmm-hint-bar">${this.hintText}</div>
    `;

    this.displayCanvas = this.modalEl.querySelector<HTMLCanvasElement>('#wmm-canvas');
    this.tooltipEl = this.modalEl.querySelector<HTMLElement>('#wmm-tooltip');
    this.hintEl = this.modalEl.querySelector<HTMLElement>('#wmm-hint-bar');
    this.fastTravelBtn = this.modalEl.querySelector<HTMLButtonElement>('#btn-map-fast-travel');
    this.fastTravelMetaEl = this.modalEl.querySelector<HTMLElement>('#wmm-ft-meta');

    this.redrawCanvasComposite();
    this.syncFastTravelBar();

    this.modalEl.querySelector('#btn-map-close')?.addEventListener('click', () => {
      EventBus.emit('map:close', undefined);
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-haven-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.havenSelect as HavenId;
        if (hid) {
          this.selectedHavenId = hid;
          this.redrawCanvasComposite();
          this.syncFastTravelBar();
        }
      });
    });

    this.fastTravelBtn?.addEventListener('click', () => {
      const res = executeFastTravel(this.state, this.selectedHavenId);
      if (!res.ok) {
        this.setInlineHint(res.summary, 'warn');
        return;
      }
      this.scene.snapAfterFastTravel();
      EventBus.emit('combat:sfx', 'vp_hold');
      EventBus.emit('map:close', undefined);
      EventBus.emit('toast:show', { text: res.summary, tone: 'amber' });
    });

    const canvas = this.displayCanvas;
    if (canvas) {
      const toWorldCoords = (ev: MouseEvent): { wx: number; wz: number; relX: number; relY: number } =>
        mapClientPointToWorld(ev.clientX, ev.clientY, canvas.getBoundingClientRect());

      canvas.addEventListener('mousemove', (ev) => {
        const { wx, wz, relX, relY } = toWorldCoords(ev);
        if (!this.tooltipEl) return;

        let nearest: MarkerHit | null = null;
        let bestD = 18;
        for (const m of this.markers) {
          const d = Math.hypot(wx - m.x, wz - m.z);
          if (d < bestD) {
            bestD = d;
            nearest = m;
          }
        }

        if (nearest) {
          this.tooltipEl.innerHTML = `<strong>${nearest.title}</strong><span>${nearest.sub}</span>`;
        } else if (this.scene.getFogExplored(wx, wz) < 0.18) {
          this.tooltipEl.innerHTML = '<strong>Unexplored Fog</strong><span>Scout nearer first</span>';
        } else {
          const terrain = this.state.map.terrainAt(wx, wz);
          const solid = this.state.map.isSolidAt(wx, wz, 0.8, this.state.gatekeepersDefeated);
          const label = TERRAIN_CATALOG[terrain].label;
          this.tooltipEl.innerHTML = `<strong>${label}</strong><span>${solid ? 'Impassable · Clickable route blocked' : 'Click to march here'}</span>`;
        }

        this.tooltipEl.classList.remove('hidden');
        const tipLeft = Math.min(canvas.clientWidth - 190, Math.max(8, relX + 12));
        const tipTop = Math.min(canvas.clientHeight - 48, Math.max(8, relY - 12));
        this.tooltipEl.style.left = `${tipLeft}px`;
        this.tooltipEl.style.top = `${tipTop}px`;
      });

      canvas.addEventListener('mouseleave', () => {
        this.tooltipEl?.classList.add('hidden');
      });

      canvas.addEventListener('click', (ev) => {
        const { wx, wz } = toWorldCoords(ev);
        const evalRes = evaluateMapClick(this.state, (x, z) => this.scene.getFogExplored(x, z), wx, wz);
        if (evalRes.kind === 'unexplored' || evalRes.kind === 'impassable' || evalRes.kind === 'blocked_gatekeeper') {
          this.setInlineHint(evalRes.hint, 'warn');
          return;
        }
        if (evalRes.kind === 'haven') {
          this.selectedHavenId = evalRes.haven.id;
          this.redrawCanvasComposite();
          this.syncFastTravelBar();
          this.setInlineHint(`Selected ${evalRes.haven.shortName} — click Fast-Travel to depart.`, 'info');
          return;
        }
        const pathRes = this.scene.setMapWaypoint(evalRes.x, evalRes.z);
        if (!pathRes.reachable || pathRes.waypoints.length === 0) {
          this.setInlineHint(pathRes.blockedReason ?? 'No walkable route to waypoint', 'warn');
          return;
        }
        EventBus.emit('map:close', undefined);
        EventBus.emit('toast:show', {
          text:
            pathRes.redirectedByGatekeeper === 'z1'
              ? 'Marching to Chokepoint 1 approach (Mire-Tusk Sovereign guards the canyon)'
              : pathRes.redirectedByGatekeeper === 'z2'
                ? 'Marching to Chokepoint 2 approach (Cinder-Bound Warlord guards the canyon)'
                : `Marching toward waypoint (~${Math.round(pathRes.totalDistanceM)}m)...`,
          tone: 'amber',
        });
      });
    }
  }

  public destroy(): void {
    if (this.prebakeTimerId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(this.prebakeTimerId);
      this.prebakeTimerId = undefined;
    }
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
