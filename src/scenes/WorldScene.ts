import Phaser from 'phaser';
import { EventBus } from '../core/EventBus.ts';
import {
  GATE_X,
  GATE_Y,
  MAP_COLS,
  MAP_ROWS,
  START_X,
  START_Y,
  type ZoneId,
} from '../core/MapGen.ts';
import { findPath, type GridPoint, type PathResult } from '../core/Pathfinder.ts';
import { WorldProofState } from '../core/WorldProofState.ts';
import { TERRAIN_CATALOG } from '../data/terrain.ts';

const SUB_SIZE = 32;
const SUB_PER_TILE = 2;
const TILE_PX = SUB_SIZE * SUB_PER_TILE; // 64px per logical tile
const BORDER_SUB = 6;
const BORDER_PX = BORDER_SUB * SUB_SIZE; // 192px forest & village frame
const TOTAL_SUB_COLS = MAP_COLS * SUB_PER_TILE + BORDER_SUB * 2; // 60
const TOTAL_SUB_ROWS = MAP_ROWS * SUB_PER_TILE + BORDER_SUB * 2; // 68
const WORLD_W = TOTAL_SUB_COLS * SUB_SIZE; // 1920px
const WORLD_H = TOTAL_SUB_ROWS * SUB_SIZE; // 2176px
const FOG_SCALE = 0.25;
const STEP_DURATION_MS = 235;

type FacingDir = 'down' | 'up' | 'side';

interface GlowHandle {
  sprite: Phaser.GameObjects.Image;
  baseAlpha: number;
  baseScale: number;
  phase: number;
  speed: number;
  tx: number;
  ty: number;
  alwaysVisible?: boolean;
}

interface AmbientParticle {
  sprite: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  phase: number;
  baseAlpha: number;
}

interface KeyControls {
  w: Phaser.Input.Keyboard.Key;
  a: Phaser.Input.Keyboard.Key;
  s: Phaser.Input.Keyboard.Key;
  d: Phaser.Input.Keyboard.Key;
  up: Phaser.Input.Keyboard.Key;
  left: Phaser.Input.Keyboard.Key;
  down: Phaser.Input.Keyboard.Key;
  right: Phaser.Input.Keyboard.Key;
}

export class WorldScene extends Phaser.Scene {
  private readonly state: WorldProofState;

  private groundRT!: Phaser.GameObjects.RenderTexture;
  private overlayRT!: Phaser.GameObjects.RenderTexture;
  private fogRT!: Phaser.GameObjects.RenderTexture;
  private fogBrush!: Phaser.GameObjects.Image;

  private propHandles: Array<{
    tx: number;
    ty: number;
    objects: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Ellipse>;
  }> = [];
  private glowHandles: GlowHandle[] = [];
  private particles: AmbientParticle[] = [];

  private partyAnchor!: Phaser.GameObjects.Zone;
  private crewSprites: Phaser.GameObjects.Sprite[] = [];
  private crewShadows: Phaser.GameObjects.Ellipse[] = [];
  private transportSprite!: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
  private transportShadow!: Phaser.GameObjects.Ellipse;
  private cartTarpSprite?: Phaser.GameObjects.Image;
  private partyLanternGlow!: Phaser.GameObjects.Image;
  private breadcrumb: GridPoint[] = [];

  private ambientOverlay!: Phaser.GameObjects.Rectangle;
  private hoverOutline!: Phaser.GameObjects.Rectangle;
  private northGuideOutline!: Phaser.GameObjects.Rectangle;
  private pathPreviewDots: Phaser.GameObjects.Arc[] = [];

  private isStepping = false;
  private isWalkingAnim = false;
  private facingDir: FacingDir = 'up';
  private facingRight = false;
  private queuedPath: GridPoint[] = [];
  private pendingNewGoal: GridPoint | null = null;
  private pendingCancel = false;
  private bufferedDir: GridPoint | null = null;
  private keys?: KeyControls;

  private hoveredTile: GridPoint | null = null;
  private lastHoverResult: PathResult | null = null;
  private lastZoneAlpha = -1;
  private lastTransport = '';
  private unsubs: Array<() => void> = [];

  private readonly frameSamples = new Float64Array(60);
  private frameSampleIdx = 0;
  private frameSampleCount = 0;
  private lastPerfEmit = 0;
  private lastMedianFps = -1;
  private lastLow1Fps = -1;

  constructor(state: WorldProofState) {
    super({ key: 'WorldScene' });
    this.state = state;
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0c1018');
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    this.applyCameraZoom(this.scale.height);
    this.scale.on('resize', this.handleResize, this);

    this.buildGroundAndOverlay();
    this.buildPalisadeAndAshenfordVillage();
    this.buildForestPropsAndBorder();
    this.buildPartyAndTransport();
    this.buildAmbientParticles();
    this.buildLightingAndFog();
    this.buildPathPreviewAndOutlines();
    this.bindInput();

    this.cameras.main.centerOn(this.partyAnchor.x, this.partyAnchor.y);
    this.cameras.main.startFollow(this.partyAnchor, true, 0.08, 0.08);

    this.unsubs.push(
      EventBus.on('state:changed', () => {
        this.syncFromState();
      })
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const unsub of this.unsubs) unsub();
      this.unsubs = [];
      this.scale.off('resize', this.handleResize, this);
    });

    // Reveal Gate, village backdrop preview, and starting position
    this.eraseFogAt(GATE_X, GATE_Y, 2.6);
    this.eraseFogAt(GATE_X - 3, GATE_Y + 1, 2.2);
    this.eraseFogAt(GATE_X + 3, GATE_Y + 1, 2.2);
    this.eraseFogAt(START_X, START_Y, this.state.getSightRadius());
    this.syncFromState();
  }

  private tileCenterX(lx: number): number {
    return BORDER_PX + lx * TILE_PX + TILE_PX * 0.5;
  }

  private tileCenterY(ly: number): number {
    return BORDER_PX + ly * TILE_PX + TILE_PX * 0.5;
  }

  private hash2(x: number, y: number): number {
    return Math.abs(((x * 374761393 + y * 668265263) ^ (x * y * 1274126177)) % 1000);
  }

  private zoneForSubRow(sy: number): ZoneId {
    const wave = Math.round(Math.sin(sy * 0.4));
    const ly = (sy - BORDER_SUB) / SUB_PER_TILE;
    if (ly + wave * 0.3 >= 18) return 1;
    if (ly + wave * 0.3 >= 9) return 2;
    return 3;
  }

  private buildGroundAndOverlay(): void {
    this.groundRT = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0, 0).setDepth(1);
    this.overlayRT = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0, 0).setDepth(2);

    const stamp = this.make.image({ key: 'cainos_grass_0', add: false }).setOrigin(0, 0);

    this.groundRT.beginDraw();
    for (let sy = 0; sy < TOTAL_SUB_ROWS; sy++) {
      for (let sx = 0; sx < TOTAL_SUB_COLS; sx++) {
        const px = sx * SUB_SIZE;
        const py = sy * SUB_SIZE;
        const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
        const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
        const inPlayable = lx >= 0 && lx < MAP_COLS && ly >= 0 && ly < MAP_ROWS;
        const zone = inPlayable ? this.zoneForSubRow(sy + ((sx % 2) - 0.5)) : this.zoneForSubRow(sy);
        const h = this.hash2(sx + 13, sy + 29);

        let baseKey: string;
        if (ly > GATE_Y || (inPlayable && ly === GATE_Y && lx === GATE_X)) {
          // Ashenford village stone courtyard behind Row 27 palisade
          baseKey = h % 6 === 0 && ly > GATE_Y ? 'cainos_grass_0' : 'cainos_stone';
        } else if (zone === 1) {
          if (h < 80) baseKey = `cainos_flower_${h % 2}`;
          else baseKey = `cainos_grass_${h % 4}`;
        } else if (zone === 2) {
          baseKey = `z2_grass_${h % 4}`;
        } else {
          baseKey = `z3_ash_${h % 3}`;
        }

        stamp.setTexture(baseKey).setPosition(px, py);
        this.groundRT.batchDraw(stamp);
      }
    }
    this.groundRT.endDraw();
    stamp.destroy();

    this.drawOverlayRT();
  }

  private subWater(sx: number, sy: number): boolean {
    const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
    const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
    const clampedX = Math.max(0, Math.min(MAP_COLS - 1, lx));
    if (ly < 0 || ly >= MAP_ROWS) return false;
    const t = this.state.grid[ly][clampedX].terrain;
    // Continuous river water runs underneath every river_bridge and seamlessly across east/west borders
    return t === 'river' || t === 'river_bridge';
  }

  private subOverlayKind(sx: number, sy: number): 'trail' | 'mud' | null {
    const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
    const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
    if (lx === GATE_X && sy >= BORDER_SUB + GATE_Y * SUB_PER_TILE && sy < TOTAL_SUB_ROWS) {
      return 'trail';
    }
    if (lx < 0 || lx >= MAP_COLS || ly < 0 || ly >= MAP_ROWS) return null;
    const t = this.state.grid[ly][lx].terrain;
    if (t === 'trail' || t === 'waystation' || t === 'gate') return 'trail';
    if (t === 'mud') return 'mud';
    return null;
  }

  private drawOverlayRT(): void {
    this.overlayRT.clear();
    const stamp = this.make.image({ key: 'autotile_river_32', add: false }).setOrigin(0, 0);

    this.overlayRT.beginDraw();
    for (let sy = 0; sy < TOTAL_SUB_ROWS; sy++) {
      for (let sx = 0; sx < TOTAL_SUB_COLS; sx++) {
        const px = sx * SUB_SIZE;
        const py = sy * SUB_SIZE;

        // 1. Continuous 4-bit River Water (including under bridges & through borders)
        if (this.subWater(sx, sy)) {
          let wMask = 0;
          if (this.subWater(sx, sy - 1)) wMask |= 1;
          if (this.subWater(sx + 1, sy)) wMask |= 2;
          if (this.subWater(sx, sy + 1)) wMask |= 4;
          if (this.subWater(sx - 1, sy)) wMask |= 8;
          stamp.setTexture('autotile_river_32', wMask).setPosition(px, py);
          this.overlayRT.batchDraw(stamp);
        }

        // 2. Trail / Mud 4-bit Auto-Tiles
        const kind = this.subOverlayKind(sx, sy);
        if (kind) {
          let mask = 0;
          if (this.subOverlayKind(sx, sy - 1) === kind) mask |= 1;
          if (this.subOverlayKind(sx + 1, sy) === kind) mask |= 2;
          if (this.subOverlayKind(sx, sy + 1) === kind) mask |= 4;
          if (this.subOverlayKind(sx - 1, sy) === kind) mask |= 8;
          const sheet = kind === 'trail' ? 'autotile_trail_32' : 'autotile_mud_32';
          stamp.setTexture(sheet, mask).setPosition(px, py);
          this.overlayRT.batchDraw(stamp);
        }

        const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
        const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
        if (lx >= 0 && lx < MAP_COLS && ly >= 0 && ly < MAP_ROWS) {
          const tile = this.state.grid[ly][lx];
          // 3. Wooden Bridges spanning continuous water
          if (tile.terrain === 'river_bridge') {
            stamp.setTexture('bridge_v').setPosition(px, py);
            this.overlayRT.batchDraw(stamp);
          } else if (tile.terrain === 'roots') {
            stamp.setTexture('roots_overlay_32').setPosition(px, py);
            this.overlayRT.batchDraw(stamp);
          } else if (tile.terrain === 'spore' && ((sx + sy) % 2 === 0)) {
            stamp.setTexture('spore_overlay_32').setPosition(px, py);
            this.overlayRT.batchDraw(stamp);
          }
        }
      }
    }
    this.overlayRT.endDraw();
    stamp.destroy();
  }

  private buildPalisadeAndAshenfordVillage(): void {
    // 100% continuous Wooden Palisade Wall along Row 27 (cols 0..23 + borders), open at Gate (12, 27)
    const wallY = this.tileCenterY(GATE_Y) + 18;
    const gateSubStart = BORDER_SUB + GATE_X * SUB_PER_TILE;
    const gateSubEnd = gateSubStart + 1;

    for (let sx = 0; sx < TOTAL_SUB_COLS; sx++) {
      if (sx === gateSubStart || sx === gateSubEnd) continue;
      const wx = sx * SUB_SIZE + 16;
      this.add.image(wx, wallY, 'palisade_wall').setOrigin(0.5, 0.85).setDepth(wallY);
    }

    // Gate posts & warm amber gate torches flanking (12, 27)
    const gateCx = this.tileCenterX(GATE_X);
    const leftPostX = gateCx - 28;
    const rightPostX = gateCx + 28;
    this.add.image(leftPostX, wallY + 2, 'gate_post').setOrigin(0.5, 0.9).setDepth(wallY + 2);
    this.add.image(rightPostX, wallY + 2, 'gate_post').setOrigin(0.5, 0.9).setDepth(wallY + 2);
    this.registerGlow(leftPostX, wallY - 26, 'glow_amber', 0.48, 1.15, 0.4, 0.006, GATE_X, GATE_Y, true);
    this.registerGlow(rightPostX, wallY - 26, 'glow_amber', 0.48, 1.15, 1.9, 0.006, GATE_X, GATE_Y, true);

    // Living Ashenford Village behind Row 27 palisade (y = 1995..2168)
    const villageY = wallY + 148;
    const buildings: Array<{ key: string; x: number; y: number; scale: number; forgeGlow?: boolean }> = [
      { key: 'house_apothecary', x: this.tileCenterX(6), y: villageY, scale: 0.68 },
      { key: 'house_granary', x: this.tileCenterX(9), y: villageY, scale: 0.68 },
      { key: 'house_blacksmith', x: this.tileCenterX(15), y: villageY, scale: 0.68, forgeGlow: true },
      { key: 'house_stables', x: this.tileCenterX(18), y: villageY - 8, scale: 0.82 },
    ];
    for (const b of buildings) {
      this.add.image(b.x, b.y, b.key).setOrigin(0.5, 0.96).setScale(b.scale).setDepth(b.y);
      if (b.forgeGlow) {
        this.registerGlow(b.x - 12, b.y - 24, 'glow_amber', 0.42, 1.1, 1.1, 0.007, GATE_X, GATE_Y, true);
      }
    }

    // Village well & supply crates
    this.add.image(this.tileCenterX(11), villageY - 10, 'village_well').setOrigin(0.5, 0.9).setScale(0.75).setDepth(villageY - 10);
    this.add.image(this.tileCenterX(13) + 20, villageY - 14, 'prop_crate').setOrigin(0.5, 0.9).setScale(0.78).setDepth(villageY - 14);
    this.add.image(this.tileCenterX(13) + 38, villageY - 6, 'prop_barrel').setOrigin(0.5, 0.9).setScale(0.78).setDepth(villageY - 6);

    // 4 Living Ashenford NPCs outside their workshops
    const npcs: Array<{ key: string; x: number; y: number }> = [
      { key: 'npc_maren', x: this.tileCenterX(6) + 22, y: villageY + 12 },
      { key: 'npc_serra', x: gateCx - 16, y: wallY + 28 },
      { key: 'npc_garrick', x: this.tileCenterX(15) - 22, y: villageY + 12 },
      { key: 'npc_alden', x: this.tileCenterX(18) - 18, y: villageY + 10 },
    ];
    for (const n of npcs) {
      const spr = this.add.sprite(n.x, n.y, n.key).setOrigin(0.5, 0.92).setScale(0.88).setDepth(n.y);
      spr.play(`${n.key}_idle_down`);
    }
  }

  private buildForestPropsAndBorder(): void {
    this.propHandles = [];

    // Decorative 6-sub-tile forest border (north, west, east; south stops above village roofs)
    for (let sy = 1; sy < TOTAL_SUB_ROWS - 2; sy++) {
      for (let sx = 1; sx < TOTAL_SUB_COLS - 1; sx++) {
        const inPlayable =
          sx >= BORDER_SUB &&
          sx < BORDER_SUB + MAP_COLS * SUB_PER_TILE &&
          sy >= BORDER_SUB &&
          sy < BORDER_SUB + MAP_ROWS * SUB_PER_TILE;
        if (inPlayable) continue;
        if (sy >= BORDER_SUB + GATE_Y * SUB_PER_TILE - 1) continue; // Keep south palisade & village buildings unobstructed
        if (this.subWater(sx, sy)) continue;

        const h = this.hash2(sx * 3, sy * 5);
        if (h % 10 > 2) continue;

        const zone = this.zoneForSubRow(sy);
        const ox = (h % 9) - 4;
        const oy = ((h >> 3) % 9) - 4;
        const cx = sx * SUB_SIZE + 16 + ox;
        const baseY = sy * SUB_SIZE + 26 + oy;

        if (h % 5 === 0) {
          this.add.image(cx, baseY, 'prop_boulder').setOrigin(0.5, 0.88).setScale(0.85).setDepth(baseY);
        } else if (h % 4 === 0) {
          this.add.image(cx, baseY, `bush_${h % 3}`).setOrigin(0.5, 0.88).setScale(0.95).setDepth(baseY);
        } else {
          const tKey = zone === 1 ? `tree_z1_${h % 3}` : zone === 2 ? `tree_z2_${h % 2}` : `tree_z3_${h % 2}`;
          this.add.image(cx, baseY, tKey).setOrigin(0.5, 0.9).setScale(0.85).setDepth(baseY);
        }
      }
    }

    // Playable logical tile props (Cainos trees/bushes/props with baked shadows)
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const tile = this.state.grid[y][x];
        if (!tile.prop) continue;

        const h = this.hash2(x, y);
        const ox = (h % 9) - 4;
        const oy = ((h >> 3) % 9) - 4;
        const centerX = this.tileCenterX(x);
        const centerY = this.tileCenterY(y);
        const objs: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Ellipse> = [];

        if (tile.prop === 'tree') {
          const tKey = tile.zone === 1 ? `tree_z1_${h % 3}` : tile.zone === 2 ? `tree_z2_${h % 2}` : `tree_z3_${h % 2}`;
          const px = centerX + (h % 2 === 0 ? -10 : 10) + ox;
          const py = centerY + 6 + oy;
          objs.push(this.add.image(px, py, tKey).setOrigin(0.5, 0.9).setScale(0.74).setDepth(py));
        } else if (tile.prop === 'bush') {
          const px = centerX + (h % 2 === 0 ? 12 : -12) + ox;
          const py = centerY + 12 + oy;
          objs.push(this.add.image(px, py, `bush_${h % 3}`).setOrigin(0.5, 0.88).setScale(0.9).setDepth(py));
        } else if (tile.prop === 'boulder') {
          const px = centerX + (h % 2 === 0 ? 10 : -10) + ox;
          const py = centerY + 10 + oy;
          objs.push(this.add.image(px, py, 'prop_boulder').setOrigin(0.5, 0.88).setScale(0.8).setDepth(py));
        } else if (tile.prop === 'chest' || tile.prop === 'crate' || tile.prop === 'pillar') {
          const key = tile.prop === 'chest' ? 'prop_chest' : tile.prop === 'crate' ? 'prop_crate' : 'prop_pillar';
          const px = centerX + 10 + ox;
          const py = centerY + 10 + oy;
          objs.push(this.add.image(px, py, key).setOrigin(0.5, 0.9).setScale(tile.prop === 'pillar' ? 0.72 : 0.88).setDepth(py));
        } else if (tile.prop === 'bonfire') {
          const px = centerX;
          const py = centerY + 8;
          objs.push(this.add.ellipse(px, py, 28, 10, 0x000000, 0.35).setDepth(py - 0.5));
          const fire = this.add.sprite(px, py, 'bonfire_sheet').setOrigin(0.5, 0.85).setScale(1.25).setDepth(py);
          fire.play('bonfire_burn');
          objs.push(fire);
          const flag = this.add.sprite(px + 20, py - 4, 'banner_flag').setOrigin(0.5, 0.95).setScale(1.5).setDepth(py).setTint(0xe89b3c);
          flag.play('flag_wave');
          objs.push(flag);
          this.registerGlow(px, py - 12, 'glow_amber', 0.58, 1.75, x + y, 0.0065, x, y);
        } else if (tile.prop === 'mushroom') {
          const px = centerX + ox * 2;
          const py = centerY + oy * 2;
          objs.push(this.add.ellipse(px, py, 14, 5, 0x000000, 0.35).setDepth(py - 0.5));
          objs.push(this.add.image(px, py, 'mushroom_glow').setOrigin(0.5, 0.9).setScale(1.3).setDepth(py));
          this.registerGlow(px, py - 8, 'glow_teal', 0.38, 1.0, x * 1.1 + y, 0.0032, x, y);
        } else if (tile.prop === 'crystal') {
          const px = centerX + ox;
          const py = centerY + 8 + oy;
          objs.push(this.add.ellipse(px, py, 16, 6, 0x000000, 0.35).setDepth(py - 0.5));
          objs.push(this.add.image(px, py, 'crystal_blight').setOrigin(0.5, 0.95).setScale(1.25).setDepth(py));
          this.registerGlow(px, py - 14, 'glow_violet', 0.42, 1.15, x + y * 0.8, 0.004, x, y);
        } else if (tile.prop === 'altar') {
          const px = centerX;
          const py = centerY + 12;
          objs.push(this.add.image(px, py, 'prop_altar').setOrigin(0.5, 0.88).setScale(0.9).setDepth(py - 1));
          objs.push(this.add.image(px, py - 18, 'crystal_blight').setOrigin(0.5, 0.95).setScale(1.6).setDepth(py));
          this.registerGlow(px, py - 24, 'glow_violet', 0.68, 2.0, 0.5, 0.004, x, y);
        }

        this.propHandles.push({ tx: x, ty: y, objects: objs });
      }
    }
  }

  private registerGlow(
    wx: number,
    wy: number,
    key: string,
    baseAlpha: number,
    baseScale: number,
    phase: number,
    speed: number,
    tx: number,
    ty: number,
    alwaysVisible = false
  ): void {
    const sprite = this.add
      .image(wx, wy, key)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(baseAlpha)
      .setScale(baseScale)
      .setDepth(2010);
    this.glowHandles.push({ sprite, baseAlpha, baseScale, phase, speed, tx, ty, alwaysVisible });
  }

  private buildPartyAndTransport(): void {
    const startX = this.tileCenterX(this.state.partyX);
    const startY = this.tileCenterY(this.state.partyY);
    this.partyAnchor = this.add.zone(startX, startY, 4, 4);

    this.breadcrumb = [];
    for (let i = 0; i < 18; i++) {
      this.breadcrumb.push({ x: startX, y: startY + i * 2 });
    }

    this.crewSprites = [];
    this.crewShadows = [];
    for (let i = 0; i < this.state.party.length; i++) {
      const member = this.state.party[i];
      const shadow = this.add.ellipse(startX, startY, 18, 6, 0x000000, 0.35).setDepth(startY);
      const sprite = this.add.sprite(startX, startY, member.spriteKey).setOrigin(0.5, 0.92).setScale(0.92);
      sprite.play(`${member.spriteKey}_idle_down`);
      this.crewShadows.push(shadow);
      this.crewSprites.push(sprite);
    }

    this.transportShadow = this.add.ellipse(startX, startY + 28, 22, 7, 0x000000, 0.35).setDepth(startY + 28);
    this.rebuildTransportVisual();

    this.partyLanternGlow = this.add
      .image(startX, startY - 8, 'glow_amber')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.52)
      .setScale(1.85)
      .setDepth(2010);
  }

  private rebuildTransportVisual(): void {
    this.transportSprite?.destroy();
    this.cartTarpSprite?.destroy();
    this.cartTarpSprite = undefined;

    if (this.state.transport === 'backpack') {
      this.transportSprite = this.add.image(0, 0, 'transport_backpack').setOrigin(0.5, 0.9).setScale(0.95);
      this.transportShadow.setSize(16, 6);
    } else if (this.state.transport === 'mule') {
      const mule = this.add.sprite(0, 0, 'transport_mule').setOrigin(0.5, 0.9).setScale(1.0);
      mule.play('mule_idle');
      this.transportSprite = mule;
      this.transportShadow.setSize(26, 8);
    } else {
      this.transportSprite = this.add.image(0, 0, 'transport_cart').setOrigin(0.5, 0.9).setScale(1.0);
      this.cartTarpSprite = this.add
        .image(0, 0, 'cart_tarp')
        .setOrigin(0.5, 0.9)
        .setScale(1.0)
        .setTint(0xc8934a);
      this.transportShadow.setSize(36, 10);
    }
  }

  private buildAmbientParticles(): void {
    this.particles = [];
    for (let i = 0; i < 24; i++) {
      const h = this.hash2(i * 19, i * 37);
      const wx = BORDER_PX + (h % (MAP_COLS * TILE_PX));
      const wy = BORDER_PX + ((h * 7) % (MAP_ROWS * TILE_PX));
      const zone = wy >= BORDER_PX + 18 * TILE_PX ? 1 : wy >= BORDER_PX + 9 * TILE_PX ? 2 : 3;
      const tint = zone === 1 ? 0xffc66d : i % 2 === 0 ? 0x9b4dca : 0x38d9c0;
      const sprite = this.add
        .image(wx, wy, 'particle_px')
        .setTint(tint)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(2015);
      this.particles.push({
        sprite,
        vx: ((h % 9) - 4) * 1.4,
        vy: -4 - (h % 6),
        phase: h * 0.02,
        baseAlpha: 0.4 + (h % 4) * 0.1,
      });
    }
  }

  private buildLightingAndFog(): void {
    this.ambientOverlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x161b33, 0.42)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2000);

    // 0.25x Resolution Fog-of-War RenderTexture with explicit LINEAR filter for silky smooth edges
    const fogW = Math.round(WORLD_W * FOG_SCALE);
    const fogH = Math.round(WORLD_H * FOG_SCALE);
    this.fogRT = this.add
      .renderTexture(0, 0, fogW, fogH)
      .setOrigin(0, 0)
      .setScale(1 / FOG_SCALE)
      .setDepth(2100);
    this.fogRT.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.fogRT.fill(0x0c1018, 0.88);
    this.fogBrush = this.make.image({ key: 'fog_brush', add: false }).setOrigin(0.5, 0.5);
  }

  private eraseFogAt(lx: number, ly: number, radiusTiles: number): void {
    const wx = this.tileCenterX(lx) * FOG_SCALE;
    const wy = this.tileCenterY(ly) * FOG_SCALE;
    const diameter = radiusTiles * TILE_PX * 2.5 * FOG_SCALE;
    this.fogBrush.setDisplaySize(diameter, diameter);
    this.fogRT.erase(this.fogBrush, wx, wy);
  }

  private buildPathPreviewAndOutlines(): void {
    this.northGuideOutline = this.add
      .rectangle(this.tileCenterX(START_X), this.tileCenterY(START_Y - 1), TILE_PX - 6, TILE_PX - 6)
      .setStrokeStyle(2, 0xe89b3c, 0.95)
      .setFillStyle(0xe89b3c, 0.1)
      .setDepth(45);

    this.hoverOutline = this.add
      .rectangle(0, 0, TILE_PX - 6, TILE_PX - 6)
      .setStrokeStyle(2, 0xe5dcc8, 0.9)
      .setFillStyle(0xe89b3c, 0.06)
      .setVisible(false)
      .setDepth(46);

    this.pathPreviewDots = [];
    for (let i = 0; i < 40; i++) {
      const dot = this.add.circle(0, 0, 3.5, 0xe89b3c, 0.85).setVisible(false).setDepth(48);
      this.pathPreviewDots.push(dot);
    }
  }

  private bindInput(): void {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.state.isModalOpen) {
        this.clearHover();
        return;
      }
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const tx = Math.floor((worldPt.x - BORDER_PX) / TILE_PX);
      const ty = Math.floor((worldPt.y - BORDER_PX) / TILE_PX);
      if (tx < 0 || tx >= MAP_COLS || ty < 0 || ty >= MAP_ROWS) {
        this.clearHover();
        return;
      }

      const tile = this.state.grid[ty][tx];
      const adjacentToExplored =
        tile.explored ||
        [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ].some(([dx, dy]) => {
          const nx = tx + dx;
          const ny = ty + dy;
          return nx >= 0 && nx < MAP_COLS && ny >= 0 && ny < MAP_ROWS && this.state.grid[ny][nx].explored;
        });

      if (!adjacentToExplored) {
        this.clearHover();
        return;
      }

      const changedTile = !this.hoveredTile || this.hoveredTile.x !== tx || this.hoveredTile.y !== ty;
      this.hoveredTile = { x: tx, y: ty };

      if (changedTile || !this.lastHoverResult) {
        this.lastHoverResult = findPath(
          this.state.grid,
          { x: this.state.partyX, y: this.state.partyY },
          { x: tx, y: ty },
          this.state.transport,
          this.state.getPartyClasses()
        );
        this.renderPathPreview(this.lastHoverResult);
      }

      const res = this.lastHoverResult;
      this.hoverOutline
        .setPosition(this.tileCenterX(tx), this.tileCenterY(ty))
        .setStrokeStyle(2, res.reachable ? 0xe89b3c : 0x9b4dca, 0.92)
        .setVisible(true);

      EventBus.emit('tile:hover', {
        x: tx,
        y: ty,
        screenX: pointer.x,
        screenY: pointer.y,
        terrain: tile.terrain,
        terrainLabel: TERRAIN_CATALOG[tile.terrain].label,
        pathResult: res,
      });
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.state.isModalOpen || pointer.button !== 0) return;
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const tx = Math.floor((worldPt.x - BORDER_PX) / TILE_PX);
      const ty = Math.floor((worldPt.y - BORDER_PX) / TILE_PX);
      if (tx < 0 || tx >= MAP_COLS || ty < 0 || ty >= MAP_ROWS) return;

      if (this.isStepping) {
        this.pendingNewGoal = { x: tx, y: ty };
        this.pendingCancel = false;
        return;
      }

      const res = findPath(
        this.state.grid,
        { x: this.state.partyX, y: this.state.partyY },
        { x: tx, y: ty },
        this.state.transport,
        this.state.getPartyClasses()
      );
      if (!res.reachable) {
        EventBus.emit('toast:show', { text: res.blockedReason ?? 'Route blocked', tone: 'blight' });
        return;
      }
      if (res.path.length > 0) {
        this.queuedPath = res.path.slice();
        this.startNextStep();
      }
    });

    const kb = this.input.keyboard;
    if (kb) {
      this.keys = {
        w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
        a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
        s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
        d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
        up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
        left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
        down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
        right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
      };

      kb.on('keydown-T', () => {
        if (!this.state.isModalOpen) this.state.cycleTransport();
      });
      kb.on('keydown-ESC', () => this.requestStopMarch());
      kb.on('keydown-SPACE', () => this.requestStopMarch());
    }
  }

  private requestStopMarch(): void {
    if (this.isStepping) {
      this.pendingCancel = true;
      this.pendingNewGoal = null;
      this.bufferedDir = null;
    } else {
      this.queuedPath = [];
    }
  }

  private readHeldDirection(): GridPoint | null {
    if (!this.keys || this.state.isModalOpen) return null;
    if (this.keys.w.isDown || this.keys.up.isDown) return { x: 0, y: -1 };
    if (this.keys.s.isDown || this.keys.down.isDown) return { x: 0, y: 1 };
    if (this.keys.a.isDown || this.keys.left.isDown) return { x: -1, y: 0 };
    if (this.keys.d.isDown || this.keys.right.isDown) return { x: 1, y: 0 };
    return null;
  }

  private renderPathPreview(res: PathResult): void {
    for (let i = 0; i < this.pathPreviewDots.length; i++) {
      const dot = this.pathPreviewDots[i];
      if (!res.reachable || i >= res.path.length) {
        dot.setVisible(false);
        continue;
      }
      const p = res.path[i];
      const isGoal = i === res.path.length - 1;
      dot
        .setPosition(this.tileCenterX(p.x), this.tileCenterY(p.y))
        .setRadius(isGoal ? 4.5 : 3)
        .setAlpha(isGoal ? 0.95 : 0.72)
        .setVisible(true);
    }
  }

  private clearHover(): void {
    if (!this.hoveredTile) return;
    this.hoveredTile = null;
    this.lastHoverResult = null;
    this.hoverOutline.setVisible(false);
    for (const dot of this.pathPreviewDots) dot.setVisible(false);
    EventBus.emit('tile:leave', undefined);
  }

  private setCrewAnim(walking: boolean, dx: number, dy: number): void {
    let dir = this.facingDir;
    if (walking) {
      if (dx < 0) {
        dir = 'side';
        this.facingRight = false;
      } else if (dx > 0) {
        dir = 'side';
        this.facingRight = true;
      } else if (dy < 0) {
        dir = 'up';
      } else if (dy > 0) {
        dir = 'down';
      }
    }

    const dirChanged = dir !== this.facingDir;
    const stateChanged = walking !== this.isWalkingAnim;
    this.facingDir = dir;
    this.isWalkingAnim = walking;

    for (let i = 0; i < this.crewSprites.length; i++) {
      const sprite = this.crewSprites[i];
      const member = this.state.party[i];
      sprite.setFlipX(dir === 'side' && this.facingRight);
      if (dirChanged || stateChanged) {
        const animKey = `${member.spriteKey}_${walking ? 'walk' : 'idle'}_${dir}`;
        sprite.play(animKey, true);
      }
    }
  }

  private startNextStep(): void {
    if (this.isStepping || this.queuedPath.length === 0) {
      if (!this.isStepping) this.setCrewAnim(false, 0, 0);
      return;
    }

    const next = this.queuedPath.shift()!;
    const check = this.state.canEnter(next.x, next.y);
    if (!check.allowed) {
      this.queuedPath = [];
      this.setCrewAnim(false, 0, 0);
      EventBus.emit('toast:show', { text: `${check.reason ?? 'Blocked'} — reroute or switch Transport [T]`, tone: 'blight' });
      return;
    }

    const dx = next.x - this.state.partyX;
    const dy = next.y - this.state.partyY;
    this.isStepping = true;
    this.bufferedDir = null;
    this.setCrewAnim(true, dx, dy);

    if (!this.state.muted) {
      const sfxKey = this.state.transport === 'cart' ? 'sfx_cart' : 'sfx_step';
      if (this.sound.get(sfxKey)) {
        this.sound.play(sfxKey, { volume: 0.16 });
      }
    }

    const targetX = this.tileCenterX(next.x);
    const targetY = this.tileCenterY(next.y);

    this.tweens.add({
      targets: this.partyAnchor,
      x: targetX,
      y: targetY,
      duration: STEP_DURATION_MS,
      ease: 'Linear',
      onUpdate: (tween) => {
        if (tween.progress >= 0.75 && this.queuedPath.length === 0 && !this.pendingNewGoal && !this.pendingCancel) {
          const dir = this.readHeldDirection();
          if (dir) this.bufferedDir = dir;
        }
      },
      onComplete: () => {
        const outcome = this.state.applyAtomicStep(next.x, next.y);
        this.isStepping = false;

        if (outcome.moved) {
          this.eraseFogAt(next.x, next.y, this.state.getSightRadius());
          if (outcome.convertedToTrail) {
            this.drawOverlayRT();
          }
        }

        if (this.pendingCancel) {
          this.queuedPath = [];
          this.pendingNewGoal = null;
          this.pendingCancel = false;
          this.bufferedDir = null;
          this.setCrewAnim(false, 0, 0);
          return;
        }

        if (this.pendingNewGoal) {
          const goal = this.pendingNewGoal;
          this.pendingNewGoal = null;
          const replan = findPath(
            this.state.grid,
            { x: this.state.partyX, y: this.state.partyY },
            goal,
            this.state.transport,
            this.state.getPartyClasses()
          );
          this.queuedPath = replan.reachable ? replan.path.slice() : [];
        } else if (outcome.interrupted) {
          this.queuedPath = [];
          this.bufferedDir = null;
        }

        if (this.queuedPath.length > 0) {
          this.startNextStep();
        } else if (this.bufferedDir) {
          const bx = this.state.partyX + this.bufferedDir.x;
          const by = this.state.partyY + this.bufferedDir.y;
          this.bufferedDir = null;
          if (bx >= 0 && bx < MAP_COLS && by >= 0 && by < MAP_ROWS && this.state.canEnter(bx, by).allowed) {
            this.queuedPath = [{ x: bx, y: by }];
            this.startNextStep();
          } else {
            this.setCrewAnim(false, 0, 0);
          }
        } else {
          this.setCrewAnim(false, 0, 0);
        }
      },
    });
  }

  private syncFromState(): void {
    if (this.lastTransport !== this.state.transport) {
      this.lastTransport = this.state.transport;
      this.rebuildTransportVisual();
    }

    for (const h of this.propHandles) {
      const tile = this.state.grid[h.ty][h.tx];
      const show = Boolean(tile.prop);
      for (const obj of h.objects) {
        obj.setVisible(show);
      }
    }

    this.northGuideOutline.setVisible(this.state.stepsTaken === 0);

    const zone = this.state.getCurrentZone();
    const targetAlpha = zone === 1 ? 0.40 : zone === 2 ? 0.45 : 0.50;
    if (targetAlpha !== this.lastZoneAlpha) {
      this.lastZoneAlpha = targetAlpha;
      this.ambientOverlay.setFillStyle(0x161b33, targetAlpha);
    }

    if (this.hoveredTile) {
      const { x, y } = this.hoveredTile;
      this.lastHoverResult = findPath(
        this.state.grid,
        { x: this.state.partyX, y: this.state.partyY },
        { x, y },
        this.state.transport,
        this.state.getPartyClasses()
      );
      this.renderPathPreview(this.lastHoverResult);
      const pointer = this.input.activePointer;
      const terrain = this.state.grid[y][x].terrain;
      EventBus.emit('tile:hover', {
        x,
        y,
        screenX: pointer.x,
        screenY: pointer.y,
        terrain,
        terrainLabel: TERRAIN_CATALOG[terrain].label,
        pathResult: this.lastHoverResult,
      });
    }
  }

  private updateCaravanPositions(): void {
    const ax = this.partyAnchor.x;
    const ay = this.partyAnchor.y;

    const head = this.breadcrumb[0];
    const distSq = (ax - head.x) * (ax - head.x) + (ay - head.y) * (ay - head.y);
    if (distSq >= 4) {
      this.breadcrumb.unshift({ x: ax, y: ay });
      if (this.breadcrumb.length > 22) this.breadcrumb.pop();
    }

    // Spacious staggered diamond inside 64x64 footprint (~18-22px separation)
    const offsets: Array<[number, number]> = [
      [14, -12],
      [-14, -10],
      [15, 11],
      [-14, 13],
    ];
    for (let i = 0; i < this.crewSprites.length; i++) {
      const [ox, oy] = offsets[i];
      const px = ax + ox;
      const py = ay + oy;
      this.crewSprites[i].setPosition(px, py).setDepth(py);
      this.crewShadows[i].setPosition(px, py).setDepth(py - 0.5);
    }

    // Trailing Transport (~30px behind along breadcrumb)
    const trailPt = this.breadcrumb[Math.min(this.breadcrumb.length - 1, 14)];
    const tx = trailPt.x;
    const ty = trailPt.y + 6;
    this.transportSprite.setPosition(tx, ty).setDepth(ty + 0.1);
    this.transportShadow.setPosition(tx, ty).setDepth(ty - 0.4);
    if (this.cartTarpSprite) {
      this.cartTarpSprite.setPosition(tx - 2, ty - 14).setDepth(ty + 0.2);
    }
    if ('setFlipX' in this.transportSprite && typeof this.transportSprite.setFlipX === 'function') {
      this.transportSprite.setFlipX(this.facingRight);
    }

    this.partyLanternGlow.setPosition(ax, ay - 8);
  }

  private applyCameraZoom(height: number): void {
    const zoom = Math.max(1, Math.min(3, Math.round(height / 480)));
    this.cameras.main.setZoom(zoom);
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.applyCameraZoom(gameSize.height);
    if (this.ambientOverlay) {
      this.ambientOverlay.setSize(gameSize.width, gameSize.height);
    }
  }

  update(time: number, delta: number): void {
    if (!this.isStepping && this.queuedPath.length === 0) {
      const dir = this.readHeldDirection();
      if (dir) {
        const nx = this.state.partyX + dir.x;
        const ny = this.state.partyY + dir.y;
        if (nx >= 0 && nx < MAP_COLS && ny >= 0 && ny < MAP_ROWS && this.state.canEnter(nx, ny).allowed) {
          this.queuedPath = [{ x: nx, y: ny }];
          this.startNextStep();
        }
      }
    }

    this.updateCaravanPositions();

    for (let i = 0; i < this.glowHandles.length; i++) {
      const g = this.glowHandles[i];
      const tile = this.state.grid[g.ty][g.tx];
      const visible = g.alwaysVisible || tile.explored;
      if (!visible) {
        if (g.sprite.visible) g.sprite.setVisible(false);
        continue;
      }
      if (!g.sprite.visible) g.sprite.setVisible(true);
      const pulse = Math.sin(time * g.speed + g.phase);
      const dim = tile.visible ? 1 : 0.54;
      g.sprite.setAlpha((g.baseAlpha + pulse * 0.08) * dim);
      g.sprite.setScale(g.baseScale + pulse * 0.05);
    }

    const partyPulse = Math.sin(time * 0.008);
    this.partyLanternGlow.setAlpha(0.50 + partyPulse * 0.07);
    this.partyLanternGlow.setScale(1.82 + partyPulse * 0.06);

    if (this.northGuideOutline.visible) {
      this.northGuideOutline.setAlpha(0.55 + Math.sin(time * 0.006) * 0.35);
    }

    const dt = Math.min(delta, 50) * 0.001;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.sprite.x += (p.vx + Math.sin(time * 0.002 + p.phase) * 3.5) * dt;
      p.sprite.y += p.vy * dt;
      if (p.sprite.y < BORDER_PX) p.sprite.y = BORDER_PX + MAP_ROWS * TILE_PX - 4;
      if (p.sprite.x < BORDER_PX) p.sprite.x = BORDER_PX + MAP_COLS * TILE_PX - 4;
      if (p.sprite.x > BORDER_PX + MAP_COLS * TILE_PX) p.sprite.x = BORDER_PX + 4;
      p.sprite.setAlpha(p.baseAlpha + Math.sin(time * 0.004 + p.phase) * 0.2);
    }

    if (delta > 0 && delta < 250) {
      this.frameSamples[this.frameSampleIdx] = delta;
      this.frameSampleIdx = (this.frameSampleIdx + 1) % this.frameSamples.length;
      if (this.frameSampleCount < this.frameSamples.length) this.frameSampleCount++;
    }

    if (time - this.lastPerfEmit >= 500 && this.frameSampleCount >= 10) {
      this.lastPerfEmit = time;
      const sorted = Array.from(this.frameSamples.subarray(0, this.frameSampleCount)).sort((a, b) => a - b);
      const medianMs = sorted[Math.floor(sorted.length * 0.5)];
      const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      const medianFps = Math.min(120, Math.round(1000 / medianMs));
      const low1Fps = Math.min(120, Math.round(1000 / p99Ms));
      if (medianFps !== this.lastMedianFps || low1Fps !== this.lastLow1Fps) {
        this.lastMedianFps = medianFps;
        this.lastLow1Fps = low1Fps;
        EventBus.emit('perf:fps', { medianFps, low1Fps });
      }
    }
  }
}
