import Phaser from 'phaser';
import { EventBus } from '../core/EventBus.ts';
import { findPath, type GridPoint, type PathResult } from '../core/Pathfinder.ts';
import { MAP_COLS, MAP_ROWS, WorldProofState, type ZoneId } from '../core/WorldProofState.ts';
import { TERRAIN_CATALOG } from '../data/terrain.ts';

const SUB_SIZE = 16;
const SUB_PER_TILE = 3;
const TILE_PX = SUB_SIZE * SUB_PER_TILE; // 48px per logical tile
const BORDER_SUB = 8;
const BORDER_PX = BORDER_SUB * SUB_SIZE; // 128px decorative woodland frame
const TOTAL_SUB_COLS = MAP_COLS * SUB_PER_TILE + BORDER_SUB * 2; // 61
const TOTAL_SUB_ROWS = MAP_ROWS * SUB_PER_TILE + BORDER_SUB * 2; // 76
const WORLD_W = TOTAL_SUB_COLS * SUB_SIZE; // 976px
const WORLD_H = TOTAL_SUB_ROWS * SUB_SIZE; // 1216px
const STEP_DURATION_MS = 250;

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

  // Atomic march & input state
  private isStepping = false;
  private isWalkingAnim = false;
  private facingLeft = false;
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

  // Fixed ring buffer for zero-allocation frame timing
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
    this.buildPropsAndBorder();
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

    // Initial fog reveal around start (7, 18) and Ashenford Gate (7, 19)
    this.eraseFogAt(7, 19, 1.5);
    this.eraseFogAt(this.state.partyX, this.state.partyY, this.state.getSightRadius());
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
    const wave = Math.round(Math.sin(sy * 0.35));
    const ly = (sy - BORDER_SUB) / SUB_PER_TILE;
    if (ly + wave * 0.35 >= 13) return 1;
    if (ly + wave * 0.35 >= 6) return 2;
    return 3;
  }

  private buildGroundAndOverlay(): void {
    this.groundRT = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0, 0).setDepth(1);
    this.overlayRT = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0, 0).setDepth(2);

    const stamp = this.make.image({ key: 'base_z1', add: false }).setOrigin(0, 0);
    const scatterKeys = [
      'scatter_grass_1',
      'scatter_grass_2',
      'scatter_flower',
      'scatter_pebbles',
      'scatter_twig',
    ];

    this.groundRT.beginDraw();
    for (let sy = 0; sy < TOTAL_SUB_ROWS; sy++) {
      for (let sx = 0; sx < TOTAL_SUB_COLS; sx++) {
        const px = sx * SUB_SIZE;
        const py = sy * SUB_SIZE;

        const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
        const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
        const inPlayable = lx >= 0 && lx < MAP_COLS && ly >= 0 && ly < MAP_ROWS;
        const zone = inPlayable ? this.zoneForSubRow(sy + ((sx % 3) - 1)) : this.zoneForSubRow(sy);

        let baseKey = zone === 1 ? 'base_z1' : zone === 2 ? 'base_z2' : 'base_z3';
        if (inPlayable && ly === 19) {
          baseKey = lx === 7 ? 'tile_gate_cobble' : 'tile_wall';
        } else if (lx === 7 && sy >= BORDER_SUB + 19 * SUB_PER_TILE) {
          baseKey = 'tile_gate_cobble';
        }

        stamp.setTexture(baseKey).setPosition(px, py);
        this.groundRT.batchDraw(stamp);

        // Deterministic seeded scatter (~35% of open base sub-tiles)
        const h = this.hash2(sx + 17, sy + 31);
        const tileTerrain = inPlayable ? this.state.grid[ly][lx].terrain : 'forest';
        const allowScatter =
          (!inPlayable || (tileTerrain === 'forest' || tileTerrain === 'salvage' || tileTerrain === 'spore')) &&
          !(inPlayable && ly === 19);

        if (allowScatter && h < 350) {
          let sKey = scatterKeys[h % 5];
          if (zone === 3 && (sKey === 'scatter_flower' || sKey === 'scatter_grass_1')) {
            sKey = h % 2 === 0 ? 'scatter_pebbles' : 'scatter_twig';
          }
          stamp.setTexture(sKey).setPosition(px, py);
          this.groundRT.batchDraw(stamp);
        }
      }
    }
    this.groundRT.endDraw();
    stamp.destroy();

    this.drawOverlayRT();
  }

  private subOverlayKind(sx: number, sy: number): 'trail' | 'mud' | 'river' | null {
    const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
    const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);

    // Extend Ashenford Gate approach road smoothly south of (7, 19)
    if (lx === 7 && sy >= BORDER_SUB + 19 * SUB_PER_TILE && sy < BORDER_SUB + 21 * SUB_PER_TILE) {
      return 'trail';
    }
    if (lx < 0 || lx >= MAP_COLS || ly < 0 || ly >= MAP_ROWS) return null;

    const t = this.state.grid[ly][lx].terrain;
    if (t === 'trail' || t === 'waystation' || t === 'gate') return 'trail';
    if (t === 'mud') return 'mud';
    if (t === 'river') return 'river';
    return null;
  }

  private drawOverlayRT(): void {
    this.overlayRT.clear();
    const stamp = this.make.image({ key: 'autotile_trail', add: false }).setOrigin(0, 0);

    this.overlayRT.beginDraw();
    for (let sy = BORDER_SUB; sy < BORDER_SUB + MAP_ROWS * SUB_PER_TILE + 2; sy++) {
      for (let sx = BORDER_SUB; sx < BORDER_SUB + MAP_COLS * SUB_PER_TILE; sx++) {
        const kind = this.subOverlayKind(sx, sy);
        if (kind) {
          let mask = 0;
          if (this.subOverlayKind(sx, sy - 1) === kind) mask |= 1;
          if (this.subOverlayKind(sx + 1, sy) === kind) mask |= 2;
          if (this.subOverlayKind(sx, sy + 1) === kind) mask |= 4;
          if (this.subOverlayKind(sx - 1, sy) === kind) mask |= 8;

          const sheet =
            kind === 'trail' ? 'autotile_trail' : kind === 'mud' ? 'autotile_mud' : 'autotile_river';
          stamp.setTexture(sheet, mask).setPosition(sx * SUB_SIZE, sy * SUB_SIZE);
          this.overlayRT.batchDraw(stamp);
        }

        const lx = Math.floor((sx - BORDER_SUB) / SUB_PER_TILE);
        const ly = Math.floor((sy - BORDER_SUB) / SUB_PER_TILE);
        if (lx >= 0 && lx < MAP_COLS && ly >= 0 && ly < MAP_ROWS) {
          const tile = this.state.grid[ly][lx];
          const subX = (sx - BORDER_SUB) % SUB_PER_TILE;
          const subY = (sy - BORDER_SUB) % SUB_PER_TILE;
          if (tile.terrain === 'roots' && ((subX === 1 && subY === 1) || (subX === 0 && subY === 2) || (subX === 2 && subY === 0))) {
            stamp.setTexture('tile_roots_overlay').setPosition(sx * SUB_SIZE, sy * SUB_SIZE);
            this.overlayRT.batchDraw(stamp);
          } else if (tile.terrain === 'spore' && ((subX + subY) % 2 === 0)) {
            stamp.setTexture('tile_spore_overlay').setPosition(sx * SUB_SIZE, sy * SUB_SIZE);
            this.overlayRT.batchDraw(stamp);
          }
        }
      }
    }
    this.overlayRT.endDraw();
    stamp.destroy();
  }

  private addContactShadow(cx: number, cy: number, width: number, height: number, depth: number): Phaser.GameObjects.Ellipse {
    return this.add.ellipse(cx, cy, width, height, 0x000000, 0.35).setDepth(depth);
  }

  private buildPropsAndBorder(): void {
    this.propHandles = [];
    this.glowHandles = [];

    // 8-sub-tile woodland & cliff border around all 4 edges (never visible black void)
    for (let sy = 1; sy < TOTAL_SUB_ROWS - 1; sy += 2) {
      for (let sx = 1; sx < TOTAL_SUB_COLS - 1; sx += 2) {
        const inPlayable =
          sx >= BORDER_SUB &&
          sx < BORDER_SUB + MAP_COLS * SUB_PER_TILE &&
          sy >= BORDER_SUB &&
          sy < BORDER_SUB + MAP_ROWS * SUB_PER_TILE;
        if (inPlayable) continue;

        // Leave South Gate road clear
        if (sx >= BORDER_SUB + 7 * SUB_PER_TILE - 1 && sx <= BORDER_SUB + 7 * SUB_PER_TILE + 3 && sy >= BORDER_SUB + 19 * SUB_PER_TILE) {
          continue;
        }

        const h = this.hash2(sx, sy);
        if (h % 10 > 5) continue;

        const zone = this.zoneForSubRow(sy);
        const ox = (h % 7) - 3;
        const oy = ((h >> 3) % 7) - 3;
        const cx = sx * SUB_SIZE + 8 + ox;
        const baseY = sy * SUB_SIZE + 14 + oy;

        if (h % 5 === 0) {
          this.addContactShadow(cx, baseY, 18, 6, baseY - 0.5);
          this.add.image(cx, baseY, 'rock_boulder').setOrigin(0.5, 0.9).setScale(0.75).setDepth(baseY);
        } else if (h % 4 === 0) {
          this.addContactShadow(cx, baseY, 16, 5, baseY - 0.5);
          this.add.image(cx, baseY, 'bush_forest').setOrigin(0.5, 0.9).setScale(0.75).setDepth(baseY);
        } else {
          const tKey = zone === 1 ? 'tree_mossy' : zone === 2 ? 'tree_autumn' : 'tree_dead';
          this.addContactShadow(cx, baseY, 24, 8, baseY - 0.5);
          this.add.image(cx, baseY, tKey).setOrigin(0.5, 0.94).setScale(0.75).setDepth(baseY);
        }
      }
    }

    // Playable logical tile props with organic offsets & Contact Shadows
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const tile = this.state.grid[y][x];
        if (!tile.prop) continue;

        const h = this.hash2(x, y);
        const ox = (h % 7) - 3;
        const oy = ((h >> 3) % 7) - 3;
        const centerX = this.tileCenterX(x);
        const centerY = this.tileCenterY(y);
        const objs: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Ellipse> = [];

        if (tile.prop === 'tree_mossy' || tile.prop === 'tree_autumn' || tile.prop === 'tree_dead') {
          const px = centerX + (h % 2 === 0 ? -12 : 12) + ox;
          const py = centerY - 6 + oy;
          objs.push(this.addContactShadow(px, py, 22, 8, py - 0.5));
          objs.push(this.add.image(px, py, tile.prop).setOrigin(0.5, 0.94).setScale(0.72).setDepth(py));
        } else if (tile.prop === 'bush') {
          const px = centerX + (h % 2 === 0 ? 11 : -11) + ox;
          const py = centerY + 9 + oy;
          objs.push(this.addContactShadow(px, py, 16, 6, py - 0.5));
          objs.push(this.add.image(px, py, 'bush_forest').setOrigin(0.5, 0.9).setScale(0.75).setDepth(py));
        } else if (tile.prop === 'rock') {
          const px = centerX + (h % 2 === 0 ? 11 : -11) + ox;
          const py = centerY + 8 + oy;
          objs.push(this.addContactShadow(px, py, 16, 6, py - 0.5));
          objs.push(this.add.image(px, py, 'rock_boulder').setOrigin(0.5, 0.9).setScale(0.72).setDepth(py));
        } else if (tile.prop === 'crate') {
          const px = centerX + 10 + ox;
          const py = centerY + 6 + oy;
          objs.push(this.addContactShadow(px, py, 15, 5, py - 0.5));
          objs.push(this.add.image(px, py, 'salvage_crate').setOrigin(0.5, 0.9).setScale(1.0).setDepth(py));
        } else if (tile.prop === 'lantern') {
          const px = centerX;
          const py = centerY + 4;
          objs.push(this.addContactShadow(px, py, 14, 5, py - 0.5));
          objs.push(this.add.image(px, py, 'lantern_post').setOrigin(0.5, 0.92).setScale(1.15).setDepth(py));
          this.registerGlow(px + 3, py - 24, 'glow_amber', 0.45, 0.95, x * 0.7 + y, 0.0055, x, y, true);
        } else if (tile.prop === 'bonfire') {
          const px = centerX;
          const py = centerY + 6;
          objs.push(this.addContactShadow(px, py, 24, 8, py - 0.5));
          const fire = this.add.sprite(px, py, 'bonfire_sheet').setOrigin(0.5, 0.85).setScale(1.0).setDepth(py);
          fire.play('bonfire_burn');
          objs.push(fire);
          const flag = this.add.sprite(px + 16, py - 4, 'banner_flag').setOrigin(0.5, 0.95).setScale(1.25).setDepth(py).setTint(0xe89b3c);
          flag.play('flag_wave');
          objs.push(flag);
          this.registerGlow(px, py - 10, 'glow_amber', 0.58, 1.35, x + y, 0.0065, x, y);
        } else if (tile.prop === 'mushroom') {
          const px = centerX + ox * 2;
          const py = centerY + oy * 2;
          objs.push(this.addContactShadow(px, py, 12, 4, py - 0.5));
          objs.push(this.add.image(px, py, 'mushroom_glow').setOrigin(0.5, 0.9).setScale(1.0).setDepth(py));
          this.registerGlow(px, py - 6, 'glow_teal', 0.36, 0.75, x * 1.1 + y, 0.0032, x, y);
        } else if (tile.prop === 'crystal') {
          const isCrater = tile.terrain === 'crater';
          const px = centerX;
          const py = centerY + 6;
          objs.push(this.addContactShadow(px, py, isCrater ? 24 : 14, 6, py - 0.5));
          objs.push(
            this.add
              .image(px, py, 'crystal_blight')
              .setOrigin(0.5, 0.95)
              .setScale(isCrater ? 1.45 : 0.95)
              .setDepth(py)
          );
          this.registerGlow(px, py - 14, 'glow_violet', isCrater ? 0.65 : 0.40, isCrater ? 1.55 : 0.85, x + y * 0.8, 0.004, x, y);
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

    // Seed breadcrumb trail behind starting position toward Ashenford Gate
    this.breadcrumb = [];
    for (let i = 0; i < 16; i++) {
      this.breadcrumb.push({ x: startX, y: startY + i * 2 });
    }

    this.crewSprites = [];
    this.crewShadows = [];
    for (let i = 0; i < this.state.party.length; i++) {
      const member = this.state.party[i];
      const shadow = this.addContactShadow(startX, startY, 14, 5, startY);
      const sprite = this.add.sprite(startX, startY, member.spriteKey).setOrigin(0.5, 0.94).setScale(1.0);
      sprite.play(`${member.spriteKey}_idle`);
      this.crewShadows.push(shadow);
      this.crewSprites.push(sprite);
    }

    this.transportShadow = this.addContactShadow(startX, startY + 20, 18, 6, startY + 20);
    this.rebuildTransportVisual();

    this.partyLanternGlow = this.add
      .image(startX, startY - 6, 'glow_amber')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.52)
      .setScale(1.38)
      .setDepth(2010);
  }

  private rebuildTransportVisual(): void {
    this.transportSprite?.destroy();
    this.cartTarpSprite?.destroy();
    this.cartTarpSprite = undefined;

    if (this.state.transport === 'backpack') {
      this.transportSprite = this.add.image(0, 0, 'transport_backpack').setOrigin(0.5, 0.9).setScale(1.0);
      this.transportShadow.setSize(13, 5);
    } else if (this.state.transport === 'mule') {
      const mule = this.add.sprite(0, 0, 'transport_mule').setOrigin(0.5, 0.9).setScale(1.1);
      mule.play('mule_idle');
      this.transportSprite = mule;
      this.transportShadow.setSize(22, 6);
    } else {
      this.transportSprite = this.add.image(0, 0, 'transport_cart').setOrigin(0.5, 0.9).setScale(1.15);
      this.cartTarpSprite = this.add
        .image(0, 0, 'cart_tarp')
        .setOrigin(0.5, 0.9)
        .setScale(1.15)
        .setTint(0xc8934a);
      this.transportShadow.setSize(28, 8);
    }
  }

  private buildAmbientParticles(): void {
    this.particles = [];
    for (let i = 0; i < 20; i++) {
      const h = this.hash2(i * 19, i * 37);
      const wx = BORDER_PX + (h % (MAP_COLS * TILE_PX));
      const wy = BORDER_PX + ((h * 7) % (MAP_ROWS * TILE_PX));
      const zone = wy >= BORDER_PX + 13 * TILE_PX ? 1 : wy >= BORDER_PX + 6 * TILE_PX ? 2 : 3;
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
    // Twilight ambient layer (#161b33)
    this.ambientOverlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x161b33, 0.45)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2000);

    // Anti-Lag Single-Pass Fog-of-War RenderTexture
    this.fogRT = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0, 0).setDepth(2100);
    this.fogRT.fill(0x0c1018, 0.88);
    this.fogBrush = this.make.image({ key: 'fog_brush', add: false }).setOrigin(0.5, 0.5);
  }

  private eraseFogAt(lx: number, ly: number, radiusTiles: number): void {
    const wx = this.tileCenterX(lx);
    const wy = this.tileCenterY(ly);
    const diameter = radiusTiles * TILE_PX * 2.4;
    this.fogBrush.setDisplaySize(diameter, diameter);
    this.fogRT.erase(this.fogBrush, wx, wy);
  }

  private buildPathPreviewAndOutlines(): void {
    this.northGuideOutline = this.add
      .rectangle(this.tileCenterX(7), this.tileCenterY(17), TILE_PX - 4, TILE_PX - 4)
      .setStrokeStyle(2, 0xe89b3c, 0.95)
      .setFillStyle(0xe89b3c, 0.1)
      .setDepth(45);

    this.hoverOutline = this.add
      .rectangle(0, 0, TILE_PX - 4, TILE_PX - 4)
      .setStrokeStyle(2, 0xe5dcc8, 0.9)
      .setFillStyle(0xe89b3c, 0.06)
      .setVisible(false)
      .setDepth(46);

    // Pre-allocate 32 dotted path preview circles (zero per-frame allocations)
    this.pathPreviewDots = [];
    for (let i = 0; i < 32; i++) {
      const dot = this.add.circle(0, 0, 3, 0xe89b3c, 0.85).setVisible(false).setDepth(48);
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
        // Atomic step-lock: finish active ~250ms step before turning onto new goal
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
        .setRadius(isGoal ? 4 : 2.5)
        .setAlpha(isGoal ? 0.95 : 0.7)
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

  private setCrewWalkAnim(walking: boolean, dx: number): void {
    if (dx < 0) this.facingLeft = true;
    else if (dx > 0) this.facingLeft = false;

    for (let i = 0; i < this.crewSprites.length; i++) {
      const sprite = this.crewSprites[i];
      const member = this.state.party[i];
      sprite.setFlipX(this.facingLeft);
      if (this.isWalkingAnim !== walking) {
        const animKey = walking ? `${member.spriteKey}_walk` : `${member.spriteKey}_idle`;
        sprite.play(animKey, true);
      }
    }
    this.isWalkingAnim = walking;
  }

  private startNextStep(): void {
    if (this.isStepping || this.queuedPath.length === 0) {
      if (!this.isStepping) this.setCrewWalkAnim(false, 0);
      return;
    }

    const next = this.queuedPath.shift()!;
    const check = this.state.canEnter(next.x, next.y);
    if (!check.allowed) {
      this.queuedPath = [];
      this.setCrewWalkAnim(false, 0);
      EventBus.emit('toast:show', { text: `${check.reason ?? 'Blocked'} — switch Transport [T]`, tone: 'blight' });
      return;
    }

    const dx = next.x - this.state.partyX;
    this.isStepping = true;
    this.bufferedDir = null;
    this.setCrewWalkAnim(true, dx);

    if (!this.state.muted && this.sound.get('sfx_step')) {
      this.sound.play('sfx_step', { volume: 0.18 });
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
          this.setCrewWalkAnim(false, 0);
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
            this.setCrewWalkAnim(false, 0);
          }
        } else {
          this.setCrewWalkAnim(false, 0);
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
    const targetAlpha = zone === 1 ? 0.45 : zone === 2 ? 0.48 : 0.52;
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

    // Record breadcrumb when party moves >= 2px
    const head = this.breadcrumb[0];
    const distSq = (ax - head.x) * (ax - head.x) + (ay - head.y) * (ay - head.y);
    if (distSq >= 4) {
      this.breadcrumb.unshift({ x: ax, y: ay });
      if (this.breadcrumb.length > 20) this.breadcrumb.pop();
    }

    // Spaced staggered caravan formation (~14-16px separation inside 48x48 logical footprint)
    const offsets: Array<[number, number]> = [
      [11, -10],
      [-11, -8],
      [12, 8],
      [-11, 10],
    ];
    for (let i = 0; i < this.crewSprites.length; i++) {
      const [ox, oy] = offsets[i];
      const px = ax + ox;
      const py = ay + oy;
      this.crewSprites[i].setPosition(px, py).setDepth(py);
      this.crewShadows[i].setPosition(px, py).setDepth(py - 0.5);
    }

    // Transport smoothly trails ~1.5 sub-tiles (24px) behind along breadcrumb
    const trailPt = this.breadcrumb[Math.min(this.breadcrumb.length - 1, 11)];
    const tx = trailPt.x;
    const ty = trailPt.y + 4;
    this.transportSprite.setPosition(tx, ty).setDepth(ty + 0.1);
    this.transportShadow.setPosition(tx, ty).setDepth(ty - 0.4);
    if (this.cartTarpSprite) {
      this.cartTarpSprite.setPosition(tx - 1, ty - 11).setDepth(ty + 0.2);
    }
    if ('setFlipX' in this.transportSprite && typeof this.transportSprite.setFlipX === 'function') {
      this.transportSprite.setFlipX(this.facingLeft);
    }

    this.partyLanternGlow.setPosition(ax, ay - 6);
  }

  private applyCameraZoom(height: number): void {
    const zoom = Math.max(2, Math.round(height / 360));
    this.cameras.main.setZoom(zoom);
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.applyCameraZoom(gameSize.height);
    if (this.ambientOverlay) {
      this.ambientOverlay.setSize(gameSize.width, gameSize.height);
    }
  }

  update(time: number, delta: number): void {
    // Poll directional keys when idle to initiate smooth hold-to-walk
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

    // Flicker circular radial glows (zero allocations)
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
      const dim = tile.visible ? 1 : 0.52;
      g.sprite.setAlpha((g.baseAlpha + pulse * 0.08) * dim);
      g.sprite.setScale(g.baseScale + pulse * 0.05);
    }

    const partyPulse = Math.sin(time * 0.008);
    this.partyLanternGlow.setAlpha(0.50 + partyPulse * 0.07);
    this.partyLanternGlow.setScale(1.36 + partyPulse * 0.05);

    if (this.northGuideOutline.visible) {
      this.northGuideOutline.setAlpha(0.55 + Math.sin(time * 0.006) * 0.35);
    }

    // Drift 20 lightweight 2x2 ambient particles (fireflies / spores)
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

    // Record frame delta into fixed ring buffer and emit FPS twice per second on change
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
