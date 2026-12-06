import Phaser from 'phaser';
import { AudioManager } from '../core/AudioManager.ts';
import { EventBus } from '../core/EventBus.ts';
import { findWorldPath, type WorldPoint } from '../core/Pathfinder.ts';
import {
  GATE_HALF_WIDTH,
  GATE_POS,
  PALISADE_Y,
  START_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
  BOSS_CRATER_POS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type MonsterSpawnDef,
} from '../core/WorldMap.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import { computeTerrainRates, TERRAIN_CATALOG } from '../data/terrain.ts';
import { buildChunkedSplatmap } from './SplatmapBuilder.ts';

type FacingDir = 'down' | 'up' | 'left' | 'right';

interface FollowerActor {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  key: string;
  distPx: number;
  dir: FacingDir;
}

interface PatrolActor {
  def: MonsterSpawnDef;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  targetX: number;
  targetY: number;
  waitMs: number;
}

const BREADCRUMB_STEP_PX = 4;
const BREADCRUMB_COUNT = 88;
const FOG_SCALE = 0.25;

export class WorldScene extends Phaser.Scene {
  private proofState!: WorldProofState;
  private audioManager!: AudioManager;

  private hero!: Phaser.GameObjects.Sprite;
  private heroShadow!: Phaser.GameObjects.Ellipse;
  private heroDir: FacingDir = 'down';
  private heroMoving = false;

  private followers: FollowerActor[] = [];
  private muleSprite!: Phaser.GameObjects.Sprite;
  private muleShadow!: Phaser.GameObjects.Ellipse;
  private cartSprite!: Phaser.GameObjects.Image;
  private cartShadow!: Phaser.GameObjects.Ellipse;
  private cartTarp!: Phaser.GameObjects.Image;
  private harnessGfx!: Phaser.GameObjects.Graphics;

  private breadcrumbs: WorldPoint[] = [];
  private activeWaypoints: WorldPoint[] = [];
  private routeGfx!: Phaser.GameObjects.Graphics;
  private salvageSprites = new Map<string, Phaser.GameObjects.Image>();

  private cookGlow!: Phaser.GameObjects.Image;
  private tier2Shroud!: Phaser.GameObjects.Image;
  private fogRT!: Phaser.GameObjects.RenderTexture;
  private fogBrushStamp!: Phaser.GameObjects.Image;
  private lastFogRevealX = -9999;
  private lastFogRevealY = -9999;

  private patrolActors: PatrolActor[] = [];
  private encounterToastCooldownMs = 0;

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private lastPathTimeMs = 0;
  private lastHoverTimeMs = 0;

  // FPS sampling
  private frameTimes: number[] = [];
  private fpsEmitAccumMs = 0;
  private unsubEvents: Array<() => void> = [];

  constructor() {
    super({ key: 'WorldScene' });
  }

  public init(data?: { state?: WorldProofState }): void {
    const regState = this.registry.get('proofState') as WorldProofState | undefined;
    this.proofState = data?.state ?? regState!;
  }

  public create(): void {
    this.audioManager = new AudioManager(this, this.proofState);

    // Layer 0: Chunked Bayer-dithered ImageData terrain atlas (< 60ms)
    buildChunkedSplatmap(this, this.proofState.map);

    // Layer 10: Bridges, Gate details, Salvage, Waystations, Route preview
    this.buildSurfaceDetails();
    this.routeGfx = this.add.graphics().setDepth(15);

    // Layer 100+y: Buildings, Trees, Palisade, Props, NPCs
    this.buildStaticWorldObjects();

    // Party + Breadcrumb Caravan (pre-populated south through Ashenford Gate)
    this.buildCaravanActors();

    // Wandering Monster Patrols + Leaking Colossus Boss
    this.buildPatrolActors();

    // Layer 5000..6200: Ambient particles, Tier-2 smooth shroud, tamed glows, Tier-1 0.25x fogRT
    this.buildAtmosphereAndFog();

    // Camera + responsive integer zoom
    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    cam.startFollow(this.hero, true, 0.14, 0.14);
    this.applyResponsiveZoom(this.scale.width, this.scale.height);
    this.scale.on('resize', (size: Phaser.Structs.Size) => {
      this.applyResponsiveZoom(size.width, size.height);
    });

    // Keyboard & mouse wiring
    this.setupInputs();

    this.unsubEvents.push(
      EventBus.on('state:changed', () => this.syncTransportVisibility()),
      EventBus.on('toast:show', () => this.audioManager.playUiClick())
    );
    this.syncTransportVisibility();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.audioManager.destroy();
      this.unsubEvents.forEach((fn) => fn());
      this.unsubEvents = [];
      this.fogBrushStamp?.destroy();
    });
  }

  private applyResponsiveZoom(_w: number, h: number): void {
    const zoom = Math.max(2, Math.round(h / 540));
    this.cameras.main.setZoom(zoom);
  }

  private buildSurfaceDetails(): void {
    const map = this.proofState.map;

    // 6 Wooden Bridges over continuous East-West Rivers
    for (const b of map.bridges) {
      for (let dy = -48; dy <= 48; dy += 32) {
        for (let dx = -32; dx <= 32; dx += 32) {
          this.add.image(b.x + dx, b.y + dy, 'bridge_v').setDepth(10);
        }
      }
    }

    // Subtle Narrow Roots & Spore scatter decals sampled deterministically
    for (let cy = 6; cy < 107; cy += 2) {
      for (let cx = 6; cx < 94; cx += 2) {
        const wx = cx * 32 + 16;
        const wy = cy * 32 + 16;
        const t = map.terrainGrid[cy * 100 + cx];
        if (t === 'roots' && ((cx * 7 + cy * 13) % 3 === 0)) {
          this.add.image(wx, wy, 'roots_overlay_32').setDepth(10).setAlpha(0.85);
        } else if (t === 'spore' && ((cx * 11 + cy * 5) % 4 === 0)) {
          this.add.image(wx, wy, 'spore_overlay_32').setDepth(10).setAlpha(0.75);
        }
      }
    }

    // Boss Crater Altar & Crystals
    this.add.image(BOSS_CRATER_POS.x, BOSS_CRATER_POS.y, 'prop_altar').setDepth(10);
    this.add.image(BOSS_CRATER_POS.x - 74, BOSS_CRATER_POS.y - 34, 'crystal_blight').setDepth(100 + BOSS_CRATER_POS.y - 34);
    this.add.image(BOSS_CRATER_POS.x + 76, BOSS_CRATER_POS.y - 26, 'crystal_blight').setDepth(100 + BOSS_CRATER_POS.y - 26);

    // Waystation 1 & 2 Camps + Bonfires
    for (const ws of [WAYSTATION_1_POS, WAYSTATION_2_POS]) {
      this.add.image(ws.x, ws.y, 'cainos_stone').setDepth(10).setScale(2.5).setAlpha(0.55);
      this.add.sprite(ws.x - 44, ws.y - 8, 'bonfire_sheet').setDepth(100 + ws.y - 8).play('bonfire_burn');
      this.add.image(ws.x + 42, ws.y - 14, 'prop_crate').setDepth(100 + ws.y - 14);
      this.add.sprite(ws.x + 56, ws.y - 42, 'banner_flag').setDepth(100 + ws.y).play('flag_wave');
    }

    // Ashenford Northern Gate Torches & Banners
    this.add.sprite(GATE_POS.x - 56, PALISADE_Y + 6, 'bonfire_sheet').setDepth(100 + PALISADE_Y + 6).play('bonfire_burn');
    this.add.sprite(GATE_POS.x + 56, PALISADE_Y + 6, 'bonfire_sheet').setDepth(100 + PALISADE_Y + 6).play('bonfire_burn');
    this.add.sprite(GATE_POS.x - 68, PALISADE_Y - 12, 'banner_flag').setDepth(100 + PALISADE_Y).play('flag_wave');
    this.add.sprite(GATE_POS.x + 68, PALISADE_Y - 12, 'banner_flag').setDepth(100 + PALISADE_Y).play('flag_wave');

    // War Salvage Caches
    for (const cache of map.salvageCaches) {
      if (cache.looted) continue;
      const img = this.add.image(cache.x, cache.y, 'prop_chest').setDepth(100 + cache.y);
      this.salvageSprites.set(cache.id, img);
    }
  }

  private buildStaticWorldObjects(): void {
    const map = this.proofState.map;

    // Continuous Palisade Wall across y = PALISADE_Y (open across Northern Gate)
    for (let x = 160; x <= WORLD_WIDTH - 160; x += 32) {
      if (Math.abs(x - GATE_POS.x) < GATE_HALF_WIDTH) continue;
      this.add.image(x, PALISADE_Y, 'palisade_wall').setOrigin(0.5, 0.85).setDepth(100 + PALISADE_Y);
    }
    this.add.image(GATE_POS.x - GATE_HALF_WIDTH + 6, PALISADE_Y, 'gate_post').setOrigin(0.5, 0.9).setDepth(100 + PALISADE_Y);
    this.add.image(GATE_POS.x + GATE_HALF_WIDTH - 6, PALISADE_Y, 'gate_post').setOrigin(0.5, 0.9).setDepth(100 + PALISADE_Y);

    // Ashenford Buildings
    for (const b of map.buildings) {
      this.add
        .image(b.x, b.y, b.textureKey)
        .setOrigin(0.5, 1)
        .setScale(b.scale)
        .setDepth(100 + b.y);
    }

    // Trees
    for (const t of map.trees) {
      this.add
        .image(t.x, t.y, t.textureKey)
        .setOrigin(0.5, 0.9)
        .setScale(t.scale)
        .setDepth(100 + t.y);
    }

    // Ground Props & Bushes
    for (const p of map.props) {
      this.add
        .image(p.x, p.y, p.textureKey)
        .setOrigin(0.5, 0.88)
        .setDepth(100 + p.y);
    }

    // 4 Village NPCs matching VILLAGE_RUINS (Garrick Forge, Maren Apothecary, Alden Stables, Captain Serra Gate)
    const npcs: Array<{ key: string; x: number; y: number }> = [
      { key: 'npc_garrick', x: 1916, y: 3774 },
      { key: 'npc_maren', x: 1296, y: 3772 },
      { key: 'npc_alden', x: 1028, y: 3706 },
      { key: 'npc_serra', x: 1528, y: 3504 },
    ];
    for (const n of npcs) {
      this.add.ellipse(n.x, n.y - 2, 16, 7, 0x0b0e11, 0.35).setDepth(20);
      this.add
        .sprite(n.x, n.y, n.key)
        .setOrigin(0.5, 0.88)
        .setDepth(100 + n.y)
        .play(`${n.key}_idle_down`);
    }
  }

  private buildCaravanActors(): void {
    // Pre-populate breadcrumbs extending straight south from Start (1600, 3360) through Ashenford Gate
    this.breadcrumbs = [];
    for (let i = 0; i < BREADCRUMB_COUNT; i++) {
      this.breadcrumbs.push({
        x: START_POS.x,
        y: START_POS.y + i * BREADCRUMB_STEP_PX,
      });
    }

    const leader = this.proofState.party[0];
    this.heroShadow = this.add.ellipse(START_POS.x, START_POS.y + 1, 18, 8, 0x0b0e11, 0.38).setDepth(20);
    this.hero = this.add
      .sprite(START_POS.x, START_POS.y, leader.spriteKey)
      .setOrigin(0.5, 0.86)
      .setDepth(100 + START_POS.y)
      .play(`${leader.spriteKey}_idle_down`);

    // 3 Followers: Rowan (28px), Bramwell (56px), Oona (84px)
    const offsets = [28, 56, 84];
    this.followers = [];
    for (let i = 1; i < this.proofState.party.length; i++) {
      const m = this.proofState.party[i];
      const distPx = offsets[i - 1] ?? i * 28;
      const pt = this.sampleBreadcrumbAt(distPx);
      const shadow = this.add.ellipse(pt.x, pt.y + 1, 16, 7, 0x0b0e11, 0.34).setDepth(20);
      const sprite = this.add
        .sprite(pt.x, pt.y, m.spriteKey)
        .setOrigin(0.5, 0.86)
        .setDepth(100 + pt.y)
        .play(`${m.spriteKey}_idle_up`);
      this.followers.push({ sprite, shadow, key: m.spriteKey, distPx, dir: 'up' });
    }

    // Mule + Wooden Cart + Dynamic Harness Shafts
    const mulePt = this.sampleBreadcrumbAt(112);
    const cartPt = this.sampleBreadcrumbAt(146);
    this.muleShadow = this.add.ellipse(mulePt.x, mulePt.y + 2, 22, 8, 0x0b0e11, 0.34).setDepth(20);
    this.muleSprite = this.add
      .sprite(mulePt.x, mulePt.y, 'transport_mule')
      .setOrigin(0.5, 0.85)
      .setDepth(100 + mulePt.y)
      .play('mule_idle');

    this.cartShadow = this.add.ellipse(cartPt.x, cartPt.y + 3, 36, 12, 0x0b0e11, 0.36).setDepth(20);
    this.cartSprite = this.add.image(cartPt.x, cartPt.y, 'transport_cart').setOrigin(0.5, 0.82).setDepth(100 + cartPt.y);
    this.cartTarp = this.add
      .image(cartPt.x, cartPt.y - 10, 'cart_tarp')
      .setOrigin(0.5, 0.82)
      .setTint(0xc8bca6)
      .setDepth(101 + cartPt.y);
    this.harnessGfx = this.add.graphics().setDepth(99 + mulePt.y);
  }

  private buildPatrolActors(): void {
    this.patrolActors = [];
    for (const def of this.proofState.map.patrols) {
      const shadow = this.add
        .ellipse(def.homeX, def.homeY + 2, def.isBoss ? 44 : 18, def.isBoss ? 14 : 7, 0x0b0e11, 0.42)
        .setDepth(20);
      const sprite = this.add
        .sprite(def.homeX, def.homeY, def.spriteKey)
        .setOrigin(0.5, 0.85)
        .setDepth(100 + def.homeY)
        .play(`${def.spriteKey}_idle`);

      if (def.spriteKey === 'mob_pikeman') {
        sprite.setScale(0.66);
      } else if (def.isBoss) {
        sprite.setScale(0.92);
      }

      this.patrolActors.push({
        def,
        sprite,
        shadow,
        targetX: def.homeX,
        targetY: def.homeY,
        waitMs: 400 + Math.random() * 1400,
      });
    }
  }

  private buildAtmosphereAndFog(): void {
    // Layer 5000: Subtle spore/ash particles
    this.add.particles(0, 0, 'particle_px', {
      x: { min: 160, max: WORLD_WIDTH - 160 },
      y: { min: 160, max: PALISADE_Y - 120 },
      lifespan: 4200,
      speedY: { min: -10, max: -22 },
      speedX: { min: -8, max: 8 },
      scale: { start: 1.5, end: 0.5 },
      alpha: { start: 0.32, end: 0 },
      tint: [0xb086d6, 0x9aa2a8],
      quantity: 1,
      frequency: 260,
      maxParticles: 16,
    }).setDepth(5000);

    // Layer 6000: Tier-2 smooth atmospheric shroud (zero sharp edge rings)
    this.tier2Shroud = this.add
      .image(this.hero.x, this.hero.y, 'tier2_shroud')
      .setOrigin(0.5, 0.5)
      .setDisplaySize(2600, 2600)
      .setDepth(6000);

    // Layer 6100: Tamed ambient glows (alpha 0.22..0.32)
    this.cookGlow = this.add
      .image(this.hero.x, this.hero.y, 'glow_amber')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(2.1)
      .setAlpha(0.24)
      .setDepth(6100);

    for (const pt of [
      { x: GATE_POS.x - 56, y: PALISADE_Y, tex: 'glow_amber', scale: 1.45, alpha: 0.24 },
      { x: GATE_POS.x + 56, y: PALISADE_Y, tex: 'glow_amber', scale: 1.45, alpha: 0.24 },
      { x: WAYSTATION_1_POS.x - 44, y: WAYSTATION_1_POS.y - 8, tex: 'glow_amber', scale: 1.6, alpha: 0.26 },
      { x: WAYSTATION_2_POS.x - 44, y: WAYSTATION_2_POS.y - 8, tex: 'glow_amber', scale: 1.6, alpha: 0.26 },
      { x: BOSS_CRATER_POS.x, y: BOSS_CRATER_POS.y - 12, tex: 'glow_violet', scale: 2.3, alpha: 0.30 },
    ]) {
      this.add
        .image(pt.x, pt.y, pt.tex)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScale(pt.scale)
        .setAlpha(pt.alpha)
        .setDepth(6100);
    }

    // Layer 6200: Tier-1 Unexplored Fog RenderTexture at 0.25x scale (800x960) with LINEAR filtering
    const fogW = Math.round(WORLD_WIDTH * FOG_SCALE);
    const fogH = Math.round(WORLD_HEIGHT * FOG_SCALE);
    this.fogRT = this.add.renderTexture(0, 0, fogW, fogH).setOrigin(0, 0).setScale(1 / FOG_SCALE).setDepth(6200);
    this.fogRT.fill(0x111519, 0.94);
    this.fogRT.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.fogBrushStamp = this.make.image({ key: 'fog_brush', add: false });

    // Pre-reveal Ashenford Village interior & Gate approach on Frame 1
    for (let vx = 880; vx <= 2220; vx += 180) {
      this.eraseFogAt(vx, 3600, 300);
      this.eraseFogAt(vx, 3760, 260);
    }
    this.eraseFogAt(GATE_POS.x, GATE_POS.y, 260);
    this.revealFogAroundHero(true);
  }

  private eraseFogAt(wx: number, wy: number, radiusPx: number): void {
    const diameterInRt = radiusPx * 2 * FOG_SCALE;
    const scale = diameterInRt / 128;
    this.fogBrushStamp.setScale(scale);
    this.fogRT.erase(this.fogBrushStamp, wx * FOG_SCALE, wy * FOG_SCALE);
  }

  private revealFogAroundHero(force = false): void {
    const moved = Math.hypot(this.hero.x - this.lastFogRevealX, this.hero.y - this.lastFogRevealY);
    if (!force && moved < 24) return;
    this.lastFogRevealX = this.hero.x;
    this.lastFogRevealY = this.hero.y;
    this.eraseFogAt(this.hero.x, this.hero.y, this.proofState.getSightRadiusPx());
  }

  private setupInputs(): void {
    const kb = this.input.keyboard;
    if (kb) {
      this.cursors = kb.createCursorKeys();
      this.wasd = kb.addKeys('W,A,S,D') as Record<'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
      kb.on('keydown-T', () => {
        if (!this.proofState.isModalOpen) this.proofState.cycleTransport();
      });
    }

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.proofState.isModalOpen) return;
      const now = this.time.now;
      if (now - this.lastHoverTimeMs >= 90) {
        this.lastHoverTimeMs = now;
        this.emitHoverAtPointer(pointer);
      }
      if (pointer.isDown && pointer.leftButtonDown() && now - this.lastPathTimeMs >= 150) {
        this.lastPathTimeMs = now;
        this.pathToPointer(pointer);
      }
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.proofState.isModalOpen || !pointer.leftButtonDown()) return;
      this.lastPathTimeMs = this.time.now;
      this.pathToPointer(pointer);
    });

    this.input.on('gameout', () => {
      EventBus.emit('world:leave', undefined);
    });
  }

  private emitHoverAtPointer(pointer: Phaser.Input.Pointer): void {
    const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const terrain = this.proofState.map.terrainAt(wp.x, wp.y);
    const meta = TERRAIN_CATALOG[terrain];

    let patrolName: string | undefined;
    for (const p of this.patrolActors) {
      if (Math.hypot(wp.x - p.sprite.x, wp.y - p.sprite.y) <= (p.def.isBoss ? 48 : 24)) {
        patrolName = p.def.name;
        break;
      }
    }

    const rates = computeTerrainRates(terrain, this.proofState.transport, this.proofState.getPartyClasses());
    let pathResult;
    if (!rates.allowed || this.proofState.map.isSolidAt(wp.x, wp.y, 4)) {
      pathResult = {
        reachable: false,
        blockedReason: rates.reason ?? 'Obstacle',
        waypoints: [],
        totalDistancePx: 0,
        estimatedStam: 0,
        estimatedSust: 0,
        estimatedWheelDelta: 0,
      };
    } else {
      pathResult = findWorldPath(
        this.proofState.map,
        { x: this.hero.x, y: this.hero.y },
        { x: wp.x, y: wp.y },
        this.proofState.transport,
        this.proofState.getPartyClasses()
      );
    }

    EventBus.emit('world:hover', {
      worldX: wp.x,
      worldY: wp.y,
      screenX: pointer.x,
      screenY: pointer.y,
      terrain,
      terrainLabel: meta.label,
      patrolName,
      pathResult,
    });
  }

  private pathToPointer(pointer: Phaser.Input.Pointer): void {
    const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const res = findWorldPath(
      this.proofState.map,
      { x: this.hero.x, y: this.hero.y },
      { x: wp.x, y: wp.y },
      this.proofState.transport,
      this.proofState.getPartyClasses()
    );
    if (res.reachable && res.waypoints.length > 0) {
      this.activeWaypoints = res.waypoints;
    } else if (res.blockedReason) {
      EventBus.emit('toast:show', {
        text: `${res.blockedReason} — reroute around obstacles`,
        tone: 'blight',
      });
    }
  }

  private syncTransportVisibility(): void {
    const showMule = this.proofState.transport === 'mule' || this.proofState.transport === 'cart';
    const showCart = this.proofState.transport === 'cart';
    this.muleSprite.setVisible(showMule);
    this.muleShadow.setVisible(showMule);
    this.cartSprite.setVisible(showCart);
    this.cartShadow.setVisible(showCart);
    this.cartTarp.setVisible(showCart);
    this.harnessGfx.setVisible(showCart);
  }

  private sampleBreadcrumbAt(distPx: number): WorldPoint {
    let remaining = distPx;
    for (let i = 0; i < this.breadcrumbs.length - 1; i++) {
      const a = this.breadcrumbs[i];
      const b = this.breadcrumbs[i + 1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (seg <= 0.001) continue;
      if (remaining <= seg) {
        const t = remaining / seg;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      remaining -= seg;
    }
    return this.breadcrumbs[this.breadcrumbs.length - 1] ?? { x: this.hero.x, y: this.hero.y };
  }

  private pushBreadcrumb(x: number, y: number): void {
    const head = this.breadcrumbs[0];
    if (!head || Math.hypot(x - head.x, y - head.y) >= BREADCRUMB_STEP_PX) {
      this.breadcrumbs.unshift({ x, y });
      if (this.breadcrumbs.length > BREADCRUMB_COUNT) {
        this.breadcrumbs.pop();
      }
    }
  }

  private pickFacing(dx: number, dy: number, prev: FacingDir): FacingDir {
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return prev;
    if (Math.abs(dx) > Math.abs(dy) * 1.15) return dx < 0 ? 'left' : 'right';
    return dy < 0 ? 'up' : 'down';
  }

  private playDirectionalAnim(sprite: Phaser.GameObjects.Sprite, key: string, dir: FacingDir, moving: boolean): void {
    const mode = moving ? 'walk' : 'idle';
    const animDir = dir === 'left' || dir === 'right' ? 'side' : dir;
    sprite.setFlipX(dir === 'right');
    const animKey = `${key}_${mode}_${animDir}`;
    if (sprite.anims.currentAnim?.key !== animKey) {
      sprite.play(animKey, true);
    }
  }

  public update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.trackFps(delta);
    this.encounterToastCooldownMs = Math.max(0, this.encounterToastCooldownMs - delta);

    if (!this.proofState.isModalOpen) {
      this.updateHeroMovement(dt, delta);
    }
    this.updateFollowersAndCart();
    this.updatePatrols(dt);
    this.updateVisualFollowers();
    this.drawRoutePreview();
  }

  private updateHeroMovement(dt: number, rawDeltaMs: number): void {
    let vx = 0;
    let vy = 0;

    if (this.cursors) {
      if (this.cursors.left.isDown || this.wasd?.A.isDown) vx -= 1;
      if (this.cursors.right.isDown || this.wasd?.D.isDown) vx += 1;
      if (this.cursors.up.isDown || this.wasd?.W.isDown) vy -= 1;
      if (this.cursors.down.isDown || this.wasd?.S.isDown) vy += 1;
    }

    if (vx !== 0 || vy !== 0) {
      this.activeWaypoints = [];
      const len = Math.hypot(vx, vy);
      vx /= len;
      vy /= len;
    } else if (this.activeWaypoints.length > 0) {
      const wp = this.activeWaypoints[0];
      const dx = wp.x - this.hero.x;
      const dy = wp.y - this.hero.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 6) {
        this.activeWaypoints.shift();
      } else {
        vx = dx / dist;
        vy = dy / dist;
      }
    }

    if (vx !== 0 || vy !== 0) {
      const terrain = this.proofState.map.terrainAt(this.hero.x, this.hero.y);
      const rates = computeTerrainRates(terrain, this.proofState.transport, this.proofState.getPartyClasses());
      let speed = 114 * (rates.allowed ? rates.speedMult : 0.9);
      if (this.proofState.transport === 'cart' && this.proofState.wheelIntegrity < 50) {
        speed *= 0.55;
      }

      const stepX = vx * speed * dt;
      const stepY = vy * speed * dt;
      let nextX = this.hero.x;
      let nextY = this.hero.y;

      if (this.canStandAt(nextX + stepX, nextY)) {
        nextX += stepX;
      }
      if (this.canStandAt(nextX, nextY + stepY)) {
        nextY += stepY;
      }

      const movedDist = Math.hypot(nextX - this.hero.x, nextY - this.hero.y);
      if (movedDist > 0.05) {
        this.hero.setPosition(nextX, nextY);
        this.heroShadow.setPosition(nextX, nextY + 1);
        this.hero.setDepth(100 + nextY);
        this.pushBreadcrumb(nextX, nextY);

        this.heroDir = this.pickFacing(nextX - this.proofState.partyX, nextY - this.proofState.partyY, this.heroDir);
        this.heroMoving = true;

        const outcome = this.proofState.advanceMovement(nextX, nextY);
        this.audioManager.recordTravel(outcome.distancePx, rawDeltaMs, outcome.terrain, this.proofState.transport);
        if (outcome.lootedSalvageId) {
          const sprite = this.salvageSprites.get(outcome.lootedSalvageId);
          sprite?.destroy();
          this.salvageSprites.delete(outcome.lootedSalvageId);
        }
        this.revealFogAroundHero();
      } else {
        this.activeWaypoints = [];
        this.heroMoving = false;
      }
    } else {
      this.heroMoving = false;
    }

    const leaderKey = this.proofState.party[0].spriteKey;
    this.playDirectionalAnim(this.hero, leaderKey, this.heroDir, this.heroMoving);
  }

  private canStandAt(wx: number, wy: number): boolean {
    if (this.proofState.map.isSolidAt(wx, wy, 10)) return false;
    if (this.proofState.transport !== 'backpack' && this.proofState.map.terrainAt(wx, wy) === 'roots') {
      return false;
    }
    return true;
  }

  private updateFollowersAndCart(): void {
    for (const f of this.followers) {
      const target = this.sampleBreadcrumbAt(f.distPx);
      const dx = target.x - f.sprite.x;
      const dy = target.y - f.sprite.y;
      const d = Math.hypot(dx, dy);
      const isMoving = d > 0.3 && this.heroMoving;
      if (d > 0.05) {
        f.sprite.setPosition(target.x, target.y);
        f.shadow.setPosition(target.x, target.y + 1);
        f.sprite.setDepth(100 + target.y);
        f.dir = this.pickFacing(dx, dy, f.dir);
      }
      this.playDirectionalAnim(f.sprite, f.key, f.dir, isMoving);
    }

    const muleDist = this.proofState.transport === 'cart' ? 112 : 114;
    const mTarget = this.sampleBreadcrumbAt(muleDist);
    const mdx = mTarget.x - this.muleSprite.x;
    this.muleSprite.setPosition(mTarget.x, mTarget.y);
    this.muleShadow.setPosition(mTarget.x, mTarget.y + 2);
    this.muleSprite.setDepth(100 + mTarget.y);
    if (Math.abs(mdx) > 0.2) this.muleSprite.setFlipX(mdx > 0);

    if (this.proofState.transport === 'cart') {
      const cTarget = this.sampleBreadcrumbAt(146);
      const cdx = mTarget.x - cTarget.x;
      this.cartSprite.setPosition(cTarget.x, cTarget.y);
      this.cartShadow.setPosition(cTarget.x, cTarget.y + 3);
      this.cartSprite.setDepth(100 + cTarget.y);
      this.cartTarp.setPosition(cTarget.x, cTarget.y - 10);
      this.cartTarp.setDepth(101 + cTarget.y);
      if (Math.abs(cdx) > 0.4) {
        this.cartSprite.setFlipX(cdx < 0);
        this.cartTarp.setFlipX(cdx < 0);
      }

      // Dynamic wooden harness shafts linking Mule collar to Cart hitch
      this.harnessGfx.clear();
      this.harnessGfx.setDepth(99 + Math.min(mTarget.y, cTarget.y));
      this.harnessGfx.lineStyle(2, 0x573b29, 0.95);
      const hx = mTarget.x - cTarget.x;
      const hy = mTarget.y - cTarget.y;
      const len = Math.max(1, Math.hypot(hx, hy));
      const px = (-hy / len) * 3;
      const py = (hx / len) * 3;
      this.harnessGfx.lineBetween(cTarget.x + px, cTarget.y - 6 + py, mTarget.x + px, mTarget.y - 6 + py);
      this.harnessGfx.lineBetween(cTarget.x - px, cTarget.y - 6 - py, mTarget.x - px, mTarget.y - 6 - py);
    }
  }

  private updatePatrols(dt: number): void {
    const heroX = this.hero.x;
    const heroY = this.hero.y;

    for (const p of this.patrolActors) {
      const dx = p.targetX - p.sprite.x;
      const dy = p.targetY - p.sprite.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= 4) {
        p.waitMs -= dt * 1000;
        if (p.waitMs <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const rad = (0.35 + Math.random() * 0.65) * p.def.patrolRadius;
          const nx = p.def.homeX + Math.cos(ang) * rad;
          const ny = p.def.homeY + Math.sin(ang) * rad;
          if (!this.proofState.map.isSolidAt(nx, ny, 12)) {
            p.targetX = nx;
            p.targetY = ny;
          }
          p.waitMs = 900 + Math.random() * 1400;
        }
      } else {
        const move = Math.min(dist, p.def.speed * dt);
        const nx = p.sprite.x + (dx / dist) * move;
        const ny = p.sprite.y + (dy / dist) * move;
        if (!this.proofState.map.isSolidAt(nx, ny, 10)) {
          p.sprite.setPosition(nx, ny);
          p.shadow.setPosition(nx, ny + 2);
          p.sprite.setDepth(100 + ny);
          if (Math.abs(dx) > 0.25) p.sprite.setFlipX(dx < 0);
        } else {
          p.targetX = p.def.homeX;
          p.targetY = p.def.homeY;
        }
      }

      const aggroRadius = p.def.isBoss ? 50 : 30;
      if (this.encounterToastCooldownMs <= 0 && Math.hypot(heroX - p.sprite.x, heroY - p.sprite.y) <= aggroRadius) {
        this.encounterToastCooldownMs = 3000;
        EventBus.emit('toast:show', {
          text: `Battle UI unlocks in Day 2 Vertical Slice — Spotted ${p.def.name}`,
          tone: 'blight',
        });
      }
    }
  }

  private updateVisualFollowers(): void {
    this.tier2Shroud.setPosition(this.hero.x, this.hero.y);
    const torchOwner = this.followers[1]?.sprite ?? this.hero;
    this.cookGlow.setPosition(torchOwner.x, torchOwner.y - 12);
  }

  private drawRoutePreview(): void {
    this.routeGfx.clear();
    if (this.activeWaypoints.length === 0) return;

    this.routeGfx.lineStyle(2, 0xe89b3c, 0.55);
    let px = this.hero.x;
    let py = this.hero.y;
    for (const wp of this.activeWaypoints) {
      this.routeGfx.lineBetween(px, py, wp.x, wp.y);
      px = wp.x;
      py = wp.y;
    }
    this.routeGfx.fillStyle(0xe89b3c, 0.85);
    this.routeGfx.fillCircle(px, py, 3.5);
  }

  private trackFps(delta: number): void {
    if (delta <= 0) return;
    this.frameTimes.push(delta);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    this.fpsEmitAccumMs += delta;
    if (this.fpsEmitAccumMs >= 500 && this.frameTimes.length >= 10) {
      this.fpsEmitAccumMs = 0;
      const sorted = [...this.frameTimes].sort((a, b) => a - b);
      const medDelta = sorted[Math.floor(sorted.length * 0.5)];
      const lowDelta = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      EventBus.emit('perf:fps', {
        medianFps: Math.min(60, Math.round(1000 / Math.max(1, medDelta))),
        low1Fps: Math.min(60, Math.round(1000 / Math.max(1, lowDelta))),
      });
    }
  }
}
