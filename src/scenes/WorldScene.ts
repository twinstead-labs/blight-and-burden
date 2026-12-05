import Phaser from 'phaser';
import { EventBus } from '../core/EventBus.ts';
import { MAP_COLS, MAP_ROWS, WorldProofState, type MapTile } from '../core/WorldProofState.ts';
import type { TerrainType } from '../data/terrain.ts';

const TILE_SIZE = 16;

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

export class WorldScene extends Phaser.Scene {
  private readonly state: WorldProofState;
  private tileSprites: Phaser.GameObjects.Image[][] = [];
  private fogSprites: Phaser.GameObjects.Image[][] = [];
  private propHandles: Array<{ tx: number; ty: number; objects: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Ellipse> }> = [];
  private glowHandles: GlowHandle[] = [];

  private crewSprites: Phaser.GameObjects.Sprite[] = [];
  private crewShadows: Phaser.GameObjects.Ellipse[] = [];
  private transportSprite!: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
  private transportShadow!: Phaser.GameObjects.Ellipse;
  private cartTarpSprite?: Phaser.GameObjects.Image;
  private partyLanternGlow!: Phaser.GameObjects.Image;

  private ambientOverlay!: Phaser.GameObjects.Rectangle;
  private hoverOutline!: Phaser.GameObjects.Rectangle;
  private northGuideOutline!: Phaser.GameObjects.Rectangle;

  private hoveredTile: { x: number; y: number } | null = null;
  private lastZoneAlpha = -1;
  private unsubscribeState?: () => void;

  // Fixed ring buffer for zero-allocation frame timing (1% low + median FPS)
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
    this.cameras.main.setBackgroundColor('#0b0e12');
    this.applyCameraZoom(this.scale.width);
    this.scale.on('resize', this.handleResize, this);

    this.buildTerrainLayer();
    this.buildPropsAndGlows();
    this.buildPartyAndTransport();
    this.buildAmbientAndFog();
    this.buildSelectionOutlines();
    this.bindInput();

    this.unsubscribeState = EventBus.on('state:changed', () => {
      this.syncFromState();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribeState?.();
      this.scale.off('resize', this.handleResize, this);
    });

    this.syncFromState();
    this.centerCameraImmediate();
  }

  private textureForTile(tile: MapTile): string {
    const map: Record<TerrainType, string> = {
      gate: 'tile_stone',
      wall: 'tile_wall',
      forest: tile.zone === 3 ? 'tile_ash' : 'tile_forest',
      trail: 'tile_trail',
      roots: 'tile_roots',
      mud: 'tile_mire',
      spore: 'tile_spore',
      river: 'tile_river',
      salvage: tile.zone === 3 ? 'tile_ash' : 'tile_forest',
      waystation: 'tile_trail',
      crater: 'tile_ash',
    };
    return map[tile.terrain];
  }

  private buildTerrainLayer(): void {
    this.tileSprites = [];
    for (let y = 0; y < MAP_ROWS; y++) {
      const row: Phaser.GameObjects.Image[] = [];
      for (let x = 0; x < MAP_COLS; x++) {
        const tile = this.state.grid[y][x];
        const img = this.add
          .image(x * TILE_SIZE + 8, y * TILE_SIZE + 8, this.textureForTile(tile))
          .setOrigin(0.5, 0.5)
          .setDepth(1);
        if (tile.zone === 2 && tile.terrain === 'forest') {
          img.setTint(0xc8c0a8);
        }
        row.push(img);
      }
      this.tileSprites.push(row);
    }
  }

  private addContactShadow(cx: number, cy: number, width: number, height: number, depth: number): Phaser.GameObjects.Ellipse {
    return this.add.ellipse(cx, cy, width, height, 0x000000, 0.35).setDepth(depth);
  }

  private buildPropsAndGlows(): void {
    this.propHandles = [];
    this.glowHandles = [];

    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const tile = this.state.grid[y][x];
        if (!tile.prop) continue;

        const cx = x * TILE_SIZE + 8;
        const baseY = (y + 1) * TILE_SIZE - 1;
        const objs: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Ellipse> = [];

        if (tile.prop === 'tree_mossy' || tile.prop === 'tree_autumn' || tile.prop === 'tree_dead') {
          objs.push(this.addContactShadow(cx, baseY, 16, 6, baseY - 0.5));
          const tree = this.add
            .image(cx, baseY, tile.prop)
            .setOrigin(0.5, 0.94)
            .setScale(0.5)
            .setDepth(baseY);
          objs.push(tree);
        } else if (tile.prop === 'bush') {
          objs.push(this.addContactShadow(cx, baseY, 12, 4, baseY - 0.5));
          objs.push(this.add.image(cx, baseY, 'bush_forest').setOrigin(0.5, 0.9).setScale(0.55).setDepth(baseY));
        } else if (tile.prop === 'rock') {
          objs.push(this.addContactShadow(cx, baseY, 13, 5, baseY - 0.5));
          objs.push(this.add.image(cx, baseY, 'rock_boulder').setOrigin(0.5, 0.9).setScale(0.55).setDepth(baseY));
        } else if (tile.prop === 'crate') {
          objs.push(this.addContactShadow(cx, baseY - 1, 12, 4, baseY - 0.5));
          objs.push(this.add.image(cx, baseY - 1, 'salvage_crate').setOrigin(0.5, 0.9).setDepth(baseY));
        } else if (tile.prop === 'lantern') {
          objs.push(this.addContactShadow(cx, baseY, 10, 4, baseY - 0.5));
          objs.push(this.add.image(cx, baseY, 'lantern_post').setOrigin(0.5, 0.92).setDepth(baseY));
          this.registerGlow(cx + 3, baseY - 18, 'glow_amber', 0.42, 0.48, x * 0.7 + y, 0.0055, x, y, true);
        } else if (tile.prop === 'bonfire') {
          objs.push(this.addContactShadow(cx, baseY, 18, 6, baseY - 0.5));
          const fire = this.add.sprite(cx, baseY, 'bonfire_sheet').setOrigin(0.5, 0.85).setScale(0.75).setDepth(baseY);
          fire.play('bonfire_burn');
          objs.push(fire);
          const flag = this.add.sprite(cx + 10, baseY - 2, 'banner_flag').setOrigin(0.5, 0.95).setDepth(baseY).setTint(0xe89b3c);
          flag.play('flag_wave');
          objs.push(flag);
          this.registerGlow(cx, baseY - 8, 'glow_amber', 0.58, 0.75, x + y, 0.0065, x, y);
        } else if (tile.prop === 'mushroom') {
          objs.push(this.addContactShadow(cx, baseY - 1, 9, 3, baseY - 0.5));
          objs.push(this.add.image(cx, baseY - 1, 'mushroom_glow').setOrigin(0.5, 0.9).setDepth(baseY));
          this.registerGlow(cx, baseY - 6, 'glow_teal', 0.34, 0.40, x * 1.1 + y, 0.0032, x, y);
        } else if (tile.prop === 'crystal') {
          const isCrater = tile.terrain === 'crater';
          objs.push(this.addContactShadow(cx, baseY, isCrater ? 18 : 11, 5, baseY - 0.5));
          objs.push(
            this.add
              .image(cx, baseY, 'crystal_blight')
              .setOrigin(0.5, 0.95)
              .setScale(isCrater ? 1.1 : 0.7)
              .setDepth(baseY)
          );
          this.registerGlow(cx, baseY - 10, 'glow_violet', isCrater ? 0.65 : 0.38, isCrater ? 0.88 : 0.45, x + y * 0.8, 0.004, x, y);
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
      .setDepth(510);
    this.glowHandles.push({ sprite, baseAlpha, baseScale, phase, speed, tx, ty, alwaysVisible });
  }

  private buildPartyAndTransport(): void {
    this.crewSprites = [];
    this.crewShadows = [];

    for (let i = 0; i < this.state.party.length; i++) {
      const member = this.state.party[i];
      const shadow = this.addContactShadow(0, 0, 10, 4, 1);
      const sprite = this.add.sprite(0, 0, member.spriteKey).setOrigin(0.5, 0.94).setScale(0.55);
      sprite.play(`${member.spriteKey}_idle`);
      this.crewShadows.push(shadow);
      this.crewSprites.push(sprite);
    }

    this.transportShadow = this.addContactShadow(0, 0, 14, 5, 1);
    this.rebuildTransportVisual();

    this.partyLanternGlow = this.add
      .image(0, 0, 'glow_amber')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.52)
      .setScale(0.78)
      .setDepth(510);
  }

  private rebuildTransportVisual(): void {
    this.transportSprite?.destroy();
    this.cartTarpSprite?.destroy();
    this.cartTarpSprite = undefined;

    if (this.state.transport === 'backpack') {
      this.transportSprite = this.add.image(0, 0, 'transport_backpack').setOrigin(0.5, 0.9).setScale(0.7);
      this.transportShadow.setSize(10, 4);
    } else if (this.state.transport === 'mule') {
      const mule = this.add.sprite(0, 0, 'transport_mule').setOrigin(0.5, 0.9).setScale(0.78);
      mule.play('mule_idle');
      this.transportSprite = mule;
      this.transportShadow.setSize(15, 5);
    } else {
      this.transportSprite = this.add.image(0, 0, 'transport_cart').setOrigin(0.5, 0.9).setScale(0.75);
      this.cartTarpSprite = this.add
        .image(0, 0, 'cart_tarp')
        .setOrigin(0.5, 0.9)
        .setScale(0.75)
        .setTint(0xc8934a);
      this.transportShadow.setSize(20, 6);
    }
  }

  private buildAmbientAndFog(): void {
    // Fake 2D ambient overlay fixed to screen (NO Light2D)
    this.ambientOverlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x0d1824, 0.38)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(500);

    this.fogSprites = [];
    for (let y = 0; y < MAP_ROWS; y++) {
      const row: Phaser.GameObjects.Image[] = [];
      for (let x = 0; x < MAP_COLS; x++) {
        const fog = this.add
          .image(x * TILE_SIZE + 8, y * TILE_SIZE + 8, 'fog_tile')
          .setOrigin(0.5, 0.5)
          .setDepth(520);
        row.push(fog);
      }
      this.fogSprites.push(row);
    }
  }

  private buildSelectionOutlines(): void {
    this.northGuideOutline = this.add
      .rectangle(7 * TILE_SIZE + 8, 17 * TILE_SIZE + 8, TILE_SIZE - 1, TILE_SIZE - 1)
      .setStrokeStyle(1.5, 0xe89b3c, 0.95)
      .setFillStyle(0xe89b3c, 0.14)
      .setDepth(530);

    this.hoverOutline = this.add
      .rectangle(0, 0, TILE_SIZE - 1, TILE_SIZE - 1)
      .setStrokeStyle(1.5, 0xe5dcc8, 0.9)
      .setFillStyle(0xe89b3c, 0.08)
      .setVisible(false)
      .setDepth(535);
  }

  private bindInput(): void {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.state.isModalOpen) {
        this.clearHover();
        return;
      }
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const tx = Math.floor(worldPt.x / TILE_SIZE);
      const ty = Math.floor(worldPt.y / TILE_SIZE);
      if (tx < 0 || tx >= MAP_COLS || ty < 0 || ty >= MAP_ROWS) {
        this.clearHover();
        return;
      }
      const tile = this.state.grid[ty][tx];
      if (!tile.explored) {
        this.clearHover();
        return;
      }
      this.hoveredTile = { x: tx, y: ty };
      const cost = this.state.getStepCostAt(tx, ty);
      if (!cost) return;

      const adjacent = this.state.isAdjacent(tx, ty);
      this.hoverOutline
        .setPosition(tx * TILE_SIZE + 8, ty * TILE_SIZE + 8)
        .setStrokeStyle(1.5, adjacent ? (cost.allowed ? 0xe89b3c : 0x9b4dca) : 0xc8bca6, adjacent ? 0.95 : 0.55)
        .setVisible(true);

      EventBus.emit('tile:hover', {
        x: tx,
        y: ty,
        screenX: pointer.x,
        screenY: pointer.y,
        terrain: tile.terrain,
        adjacent,
        cost,
      });
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.state.isModalOpen || pointer.button !== 0) return;
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const tx = Math.floor(worldPt.x / TILE_SIZE);
      const ty = Math.floor(worldPt.y / TILE_SIZE);
      if (this.state.isAdjacent(tx, ty)) {
        this.state.moveTo(tx, ty);
      }
    });

    const kb = this.input.keyboard;
    if (kb) {
      kb.on('keydown-W', () => this.state.moveBy(0, -1));
      kb.on('keydown-UP', () => this.state.moveBy(0, -1));
      kb.on('keydown-S', () => this.state.moveBy(0, 1));
      kb.on('keydown-DOWN', () => this.state.moveBy(0, 1));
      kb.on('keydown-A', () => this.state.moveBy(-1, 0));
      kb.on('keydown-LEFT', () => this.state.moveBy(-1, 0));
      kb.on('keydown-D', () => this.state.moveBy(1, 0));
      kb.on('keydown-RIGHT', () => this.state.moveBy(1, 0));
      kb.on('keydown-T', () => {
        if (!this.state.isModalOpen) this.state.cycleTransport();
      });
    }
  }

  private clearHover(): void {
    if (!this.hoveredTile) return;
    this.hoveredTile = null;
    this.hoverOutline.setVisible(false);
    EventBus.emit('tile:leave', undefined);
  }

  private lastTransport = '';

  private syncFromState(): void {
    if (this.lastTransport !== this.state.transport) {
      this.lastTransport = this.state.transport;
      this.rebuildTransportVisual();
    }

    // Sync terrain & fog-of-war only on change
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const tile = this.state.grid[y][x];
        const tileImg = this.tileSprites[y][x];
        const expectedKey = this.textureForTile(tile);
        if (tileImg.texture.key !== expectedKey) {
          tileImg.setTexture(expectedKey);
        }
        const fog = this.fogSprites[y][x];
        if (tile.visible) fog.setAlpha(0);
        else if (tile.explored) fog.setAlpha(0.5);
        else fog.setAlpha(0.94);
      }
    }

    for (const h of this.propHandles) {
      const tile = this.state.grid[h.ty][h.tx];
      const show = tile.explored && Boolean(tile.prop);
      for (const obj of h.objects) {
        obj.setVisible(show);
      }
    }

    // Position 4 crew + Transport in tight caravan cluster around party tile
    const cx = this.state.partyX * TILE_SIZE + 8;
    const cy = this.state.partyY * TILE_SIZE + 10;
    const offsets: Array<[number, number]> = [
      [5, -4],
      [-5, -4],
      [-6, 3],
      [6, 3],
    ];

    for (let i = 0; i < this.crewSprites.length; i++) {
      const [ox, oy] = offsets[i];
      const px = cx + ox;
      const py = cy + oy;
      this.crewSprites[i].setPosition(px, py).setDepth(py);
      this.crewShadows[i].setPosition(px, py).setDepth(py - 0.5);
    }

    const tx = cx;
    const ty = cy + 4;
    this.transportSprite.setPosition(tx, ty).setDepth(ty + 0.2);
    this.transportShadow.setPosition(tx, ty).setDepth(ty - 0.3);
    if (this.cartTarpSprite) {
      this.cartTarpSprite.setPosition(tx - 1, ty - 7).setDepth(ty + 0.3);
    }

    this.partyLanternGlow.setPosition(cx, cy - 4);
    this.northGuideOutline.setVisible(this.state.stepsTaken === 0);

    // Zone ambient darkness
    const zone = this.state.getCurrentZone();
    const targetAlpha = zone === 1 ? 0.36 : zone === 2 ? 0.47 : 0.56;
    if (targetAlpha !== this.lastZoneAlpha) {
      this.lastZoneAlpha = targetAlpha;
      this.ambientOverlay.setFillStyle(0x0d1824, targetAlpha);
    }

    // Refresh hovered tile cost if cursor stays on a tile while moving/toggling transport
    if (this.hoveredTile) {
      const { x, y } = this.hoveredTile;
      const cost = this.state.getStepCostAt(x, y);
      if (cost) {
        const pointer = this.input.activePointer;
        EventBus.emit('tile:hover', {
          x,
          y,
          screenX: pointer.x,
          screenY: pointer.y,
          terrain: this.state.grid[y][x].terrain,
          adjacent: this.state.isAdjacent(x, y),
          cost,
        });
      }
    }
  }

  private centerCameraImmediate(): void {
    const cam = this.cameras.main;
    cam.centerOn(this.state.partyX * TILE_SIZE + 8, this.state.partyY * TILE_SIZE + 8);
  }

  private applyCameraZoom(width: number): void {
    const zoom = width >= 1800 ? 5 : width >= 960 ? 4 : 3;
    this.cameras.main.setZoom(zoom);
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.applyCameraZoom(gameSize.width);
    if (this.ambientOverlay) {
      this.ambientOverlay.setSize(gameSize.width, gameSize.height);
    }
  }

  update(time: number, delta: number): void {
    // Smooth camera follow (integer pixel snapped via roundPixels: true)
    const cam = this.cameras.main;
    const targetX = this.state.partyX * TILE_SIZE + 8 - cam.width * 0.5;
    const targetY = this.state.partyY * TILE_SIZE + 8 - cam.height * 0.5;
    cam.scrollX += (targetX - cam.scrollX) * 0.16;
    cam.scrollY += (targetY - cam.scrollY) * 0.16;

    // Flicker Fake 2D Glow Layer (zero allocations)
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
      const dim = tile.visible ? 1 : 0.45;
      g.sprite.setAlpha((g.baseAlpha + pulse * 0.08) * dim);
      g.sprite.setScale(g.baseScale + pulse * 0.04);
    }

    const partyPulse = Math.sin(time * 0.008);
    this.partyLanternGlow.setAlpha(0.50 + partyPulse * 0.07);
    this.partyLanternGlow.setScale(0.76 + partyPulse * 0.04);

    if (this.northGuideOutline.visible) {
      this.northGuideOutline.setAlpha(0.6 + Math.sin(time * 0.006) * 0.35);
    }

    // Record frame delta into ring buffer and emit FPS stats every 500ms on change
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
