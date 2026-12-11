import { EventBus } from '../core/EventBus.ts';
import { RECRUIT_DEFS, RECRUIT_IDS } from '../core/RecruitmentSystem.ts';
import {
  BOSS_CRATER_POS,
  BROKEN_BRIDGE_POS,
  CAPITAL_BARRICADE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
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
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdropEl.classList.add('hidden');
    if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
    if (!this.state.isAudioSuspended) {
      this.state.setModalOpen(false, false);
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

  private ensureParchmentAndColorCanvases(): { sketch: HTMLCanvasElement; color: HTMLCanvasElement } {
    if (this.sketchCanvas && this.staticCanvas) {
      return { sketch: this.sketchCanvas, color: this.staticCanvas };
    }

    const sketch = document.createElement('canvas');
    sketch.width = MAP_W;
    sketch.height = MAP_H;
    const sCtx = sketch.getContext('2d')!;
    const sImg = sCtx.createImageData(MAP_W, MAP_H);
    const sData = sImg.data;

    const color = document.createElement('canvas');
    color.width = MAP_W;
    color.height = MAP_H;
    const cCtx = color.getContext('2d')!;
    const cImg = cCtx.createImageData(MAP_W, MAP_H);
    const cData = cImg.data;

    const map = this.state.map;

    for (let py = 0; py < MAP_H; py++) {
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

        // Deterministic subtle parchment grain & aged radial vignette (#262119 -> #181410)
        const grain = (((Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1) + 1) % 1;
        const rad = Math.min(1, Math.hypot(uNorm - 0.5, vNorm - 0.5) * 1.35);
        const vig = 1 - rad * 0.32;
        let sr = (38 + grain * 8) * vig;
        let sg = (33 + grain * 7) * vig;
        let sb = (25 + grain * 5) * vig;

        // Topographic elevation contour rings (every 3.5m)
        const band = Math.floor(h / 3.5);
        const isContour = Math.floor(hEast / 3.5) !== band || Math.floor(hSouth / 3.5) !== band;
        if (isContour && h > 1.2) {
          sr += 14;
          sg += 11;
          sb += 6;
        }
        // Misty sepia ink silhouettes for ridges & major rivers in unexplored sketch
        if (ridge || h > 9.5) {
          const rt = ridge ? 0.35 : Math.min(0.28, (h - 9.5) / 24);
          sr = sr * (1 - rt) + 64 * rt;
          sg = sg * (1 - rt) + 54 * rt;
          sb = sb * (1 - rt) + 42 * rt;
        }
        if (rInfo.inRiver) {
          sr = sr * 0.65 + 48 * 0.35;
          sg = sg * 0.65 + 56 * 0.35;
          sb = sb * 0.65 + 62 * 0.35;
        }
        if (road > 0.35) {
          sr += 9;
          sg += 7;
          sb += 4;
        }

        const idx = (py * MAP_W + px) * 4;
        sData[idx] = Math.max(0, Math.min(255, Math.round(sr)));
        sData[idx + 1] = Math.max(0, Math.min(255, Math.round(sg)));
        sData[idx + 2] = Math.max(0, Math.min(255, Math.round(sb)));
        sData[idx + 3] = 255;

        // Vibrant revealed cartographic terrain colors
        let cr = 114 * bw.z1 + 78 * bw.z2 + 78 * bw.z3;
        let cg = 128 * bw.z1 + 104 * bw.z2 + 73 * bw.z3;
        let cb = 79 * bw.z1 + 92 * bw.z2 + 83 * bw.z3;

        if (bw.mud > 0.25) {
          const mt = Math.min(1, bw.mud) * 0.52;
          cr = cr * (1 - mt) + 74 * mt;
          cg = cg * (1 - mt) + 65 * mt;
          cb = cb * (1 - mt) + 52 * mt;
        }
        if (bw.spore > 0.25) {
          const st = Math.min(1, bw.spore) * 0.45;
          cr = cr * (1 - st) + 76 * st;
          cg = cg * (1 - st) + 68 * st;
          cb = cb * (1 - st) + 92 * st;
        }

        const shade = Math.max(-0.22, Math.min(0.24, (-n.x * 0.65 - n.z * 0.55) * 0.55));
        cr += shade * 64 + grain * 5;
        cg += shade * 58 + grain * 4;
        cb += shade * 50 + grain * 3;
        if (isContour && h > 1.2) {
          cr -= 16;
          cg -= 14;
          cb -= 12;
        }

        if (ridge || h > 9.5) {
          const rt = ridge ? 0.66 : Math.min(0.62, (h - 9.5) / 14);
          cr = cr * (1 - rt) + 50 * rt;
          cg = cg * (1 - rt) + 46 * rt;
          cb = cb * (1 - rt) + 44 * rt;
        }

        if (road > 0.22 || wsDirt > 0.25) {
          const p = Math.min(1, Math.max(road, wsDirt));
          cr = cr * (1 - p * 0.75) + 188 * (p * 0.75);
          cg = cg * (1 - p * 0.75) + 158 * (p * 0.75);
          cb = cb * (1 - p * 0.75) + 109 * (p * 0.75);
        }

        if (rInfo.inRiver) {
          const dt = 0.8 + rInfo.depthFactor * 0.16;
          cr = cr * (1 - dt) + 34 * dt;
          cg = cg * (1 - dt) + 79 * dt;
          cb = cb * (1 - dt) + 108 * dt;
        } else if (rInfo.bankDist < 2.2) {
          const bt = (1 - rInfo.bankDist / 2.2) * 0.35;
          cr = cr * (1 - bt) + 62 * bt;
          cg = cg * (1 - bt) + 84 * bt;
          cb = cb * (1 - bt) + 78 * bt;
        }

        cData[idx] = Math.max(0, Math.min(255, Math.round(cr)));
        cData[idx + 1] = Math.max(0, Math.min(255, Math.round(cg)));
        cData[idx + 2] = Math.max(0, Math.min(255, Math.round(cb)));
        cData[idx + 3] = 255;
      }
    }
    sCtx.putImageData(sImg, 0, 0);
    cCtx.putImageData(cImg, 0, 0);

    // Subtle zone contour borders & brass border ticks on BOTH layers
    for (const ctx of [sCtx, cCtx]) {
      ctx.save();
      ctx.strokeStyle = 'rgba(206, 174, 118, 0.26)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      for (const zLine of [ZONE_1_MIN_Z, ZONE_2_MIN_Z]) {
        const py = zLine / 2;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(MAP_W, py);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // Fine brass latitude/longitude border ticks
      ctx.strokeStyle = 'rgba(182, 149, 96, 0.42)';
      ctx.lineWidth = 1;
      ctx.strokeRect(3.5, 3.5, MAP_W - 7, MAP_H - 7);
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

    // Bridges & Ashenford walls on color canvas
    for (const br of map.bridges) {
      cCtx.save();
      cCtx.translate(br.x / 2, br.z / 2);
      cCtx.rotate(-br.yaw);
      if (br.broken) {
        cCtx.fillStyle = '#5f4832';
        cCtx.fillRect(-3, 2, 6, 4);
        cCtx.fillRect(-3, -6, 6, 4);
        cCtx.strokeStyle = '#d65a4f';
        cCtx.lineWidth = 1.6;
        cCtx.beginPath();
        cCtx.moveTo(-4, -3);
        cCtx.lineTo(4, 3);
        cCtx.moveTo(4, -3);
        cCtx.lineTo(-4, 3);
        cCtx.stroke();
      } else {
        cCtx.fillStyle = '#c49658';
        cCtx.strokeStyle = '#382716';
        cCtx.lineWidth = 1;
        cCtx.fillRect(-3.5, -5.5, 7, 11);
        cCtx.strokeRect(-3.5, -5.5, 7, 11);
      }
      cCtx.restore();
    }

    cCtx.strokeStyle = '#d7be92';
    cCtx.lineWidth = 1.6;
    cCtx.strokeRect(350 / 2, 980 / 2, 100 / 2, 68 / 2);

    // Serif zone calligraphy labels & Valenhold label on BOTH sketch & color canvases
    for (const [ctx, alpha] of [
      [sCtx, 0.42],
      [cCtx, 0.72],
    ] as const) {
      ctx.save();
      ctx.fillStyle = `rgba(229, 209, 173, ${alpha})`;
      ctx.font = '600 9px Georgia, serif';
      ctx.fillText('← Valenhold (Cut Off)', 18, CAPITAL_BARRICADE_POS.z / 2 + 12);
      ctx.font = '700 9.5px Georgia, serif';
      ctx.fillText('ZONE III · ASH SCAR', 12, 22);
      ctx.fillText('ZONE II · SPORE MIRE', 12, ZONE_2_MIN_Z / 2 + 16);
      ctx.fillText('ZONE I · MOSSY FRINGE', 12, ZONE_1_MIN_Z / 2 + 16);
      ctx.restore();
    }

    this.sketchCanvas = sketch;
    this.staticCanvas = color;
    return { sketch, color };
  }

  private drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(18, 15, 11, 0.78)';
    ctx.strokeStyle = 'rgba(196, 162, 103, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4-point brass star
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = i === 0 ? '#f0c66c' : '#b29158';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(3.2, 0);
      ctx.lineTo(0, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6f5834';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(-3.2, 0);
      ctx.lineTo(0, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#f3d99c';
    ctx.font = '700 7.5px Georgia, serif';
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
    rCtx.drawImage(this.fogCanvas, 0, 0);
    rCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.revealBufferCanvas, 0, 0);

    // 2. Dotted brass active waypoint route if marching
    const wps = this.scene.getActiveWaypoints();
    if (wps.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#f3c882';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(this.state.partyX / 2, this.state.partyZ / 2);
      for (const wp of wps) {
        ctx.lineTo(wp.x / 2, wp.z / 2);
      }
      ctx.stroke();
      const last = wps[wps.length - 1];
      ctx.setLineDash([]);
      ctx.fillStyle = '#f3c882';
      ctx.beginPath();
      ctx.arc(last.x / 2, last.z / 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.fillStyle = h.id === 'ashenford' ? '#e8b35a' : '#e88f3c';
      ctx.strokeStyle = isSelected ? '#ffffff' : '#1b150e';
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      if (h.id === 'ashenford') {
        ctx.fillRect(-5.5, -5.5, 11, 11);
        ctx.strokeRect(-5.5, -5.5, 11, 11);
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(5.5, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-5.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      const ft = calculateFastTravelPreview(this.state, h.id);
      markers.push({
        x: h.iconX,
        z: h.iconZ,
        title: h.name,
        sub: ft.canTravel ? `Fast-Travel Ready (~${ft.hours}h · -${ft.stamCost} Stam)` : ft.reason ?? 'Safe Haven',
        havenId: h.id,
      });
    }

    // Explored Broken Bridge
    if (exp(BROKEN_BRIDGE_POS.x, BROKEN_BRIDGE_POS.z)) {
      markers.push({
        x: BROKEN_BRIDGE_POS.x,
        z: BROKEN_BRIDGE_POS.z,
        title: 'Broken Bridge',
        sub: 'Demolished 7 years ago · Impassable crossing',
      });
    }

    // Explored POIs
    for (const poi of this.state.map.pois) {
      if (!exp(poi.x, poi.z) && !poi.discovered) continue;
      const mx = poi.x / 2;
      const my = poi.z / 2;
      ctx.save();
      ctx.fillStyle = poi.looted ? '#568d68' : '#d6aa63';
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (poi.looted) {
        ctx.strokeStyle = '#ecfff0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(mx - 2.2, my);
        ctx.lineTo(mx - 0.5, my + 2);
        ctx.lineTo(mx + 2.5, my - 2);
        ctx.stroke();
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
    if (exp(BOSS_CRATER_POS.x, BOSS_CRATER_POS.z)) {
      const mx = BOSS_CRATER_POS.x / 2;
      const my = BOSS_CRATER_POS.z / 2;
      ctx.save();
      ctx.strokeStyle = '#c470ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#3a145c';
      ctx.fill();
      ctx.restore();

      markers.push({
        x: BOSS_CRATER_POS.x,
        z: BOSS_CRATER_POS.z,
        title: 'The Boss Crater',
        sub: 'Zone 3 Source · The Leaking Colossus (Gate 4.3)',
      });
    }

    // 4. Caravan Marker + Facing Arrow
    const cx = this.state.partyX / 2;
    const cy = this.state.partyZ / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(248, 214, 122, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffdc82';
    ctx.strokeStyle = '#181209';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(5, 4);
    ctx.lineTo(0, 1.8);
    ctx.lineTo(-5, 4);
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
            </div>
          </div>

          <div class="wmm-card wmm-haven-card">
            <div class="wmm-card-title">Discovered Havens</div>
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
        if (evalRes.kind === 'unexplored' || evalRes.kind === 'impassable') {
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
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.backdropEl.remove();
  }
}
