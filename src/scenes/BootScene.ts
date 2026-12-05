import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    const tiles: Record<string, string> = {
      tile_forest: './assets/tiles/tile_forest.png',
      tile_trail: './assets/tiles/tile_trail.png',
      tile_stone: './assets/tiles/tile_stone.png',
      tile_wall: './assets/tiles/tile_wall.png',
      tile_mire: './assets/tiles/tile_mire.png',
      tile_spore: './assets/tiles/tile_spore.png',
      tile_ash: './assets/tiles/tile_ash.png',
      tile_river: './assets/tiles/tile_river.png',
      tile_roots: './assets/tiles/tile_roots.png',
      tree_mossy: './assets/tiles/tree_mossy.png',
      tree_autumn: './assets/tiles/tree_autumn.png',
      tree_dead: './assets/tiles/tree_dead.png',
      bush_forest: './assets/tiles/bush_forest.png',
      rock_boulder: './assets/tiles/rock_boulder.png',
      crystal_blight: './assets/tiles/crystal_blight.png',
      mushroom_glow: './assets/tiles/mushroom_glow.png',
      lantern_post: './assets/tiles/lantern_post.png',
      salvage_crate: './assets/tiles/salvage_crate.png',
    };

    for (const [key, url] of Object.entries(tiles)) {
      this.load.image(key, url);
    }

    this.load.spritesheet('bonfire_sheet', './assets/tiles/bonfire_sheet.png', {
      frameWidth: 32,
      frameHeight: 32,
    });

    const heroKeys = [
      'hero_vanguard',
      'hero_hunter',
      'hero_scout',
      'hero_cook',
      'hero_tinker',
      'hero_herbalist',
    ];
    for (const key of heroKeys) {
      this.load.spritesheet(key, `./assets/sprites/${key}.png`, {
        frameWidth: 32,
        frameHeight: 32,
      });
    }

    this.load.spritesheet('transport_mule', './assets/sprites/transport_mule.png', {
      frameWidth: 24,
      frameHeight: 16,
    });
    this.load.image('transport_cart', './assets/sprites/transport_cart.png');
    this.load.image('transport_backpack', './assets/sprites/transport_backpack.png');
    this.load.image('cart_tarp', './assets/sprites/cart_tarp.png');
    this.load.spritesheet('banner_flag', './assets/sprites/banner_flag.png', {
      frameWidth: 16,
      frameHeight: 16,
    });
  }

  create(): void {
    this.createRadialGlow('glow_amber', 'rgba(232, 155, 60, 0.72)', 'rgba(232, 155, 60, 0.16)', 128);
    this.createRadialGlow('glow_teal', 'rgba(64, 210, 180, 0.62)', 'rgba(64, 210, 180, 0.12)', 96);
    this.createRadialGlow('glow_violet', 'rgba(155, 77, 202, 0.72)', 'rgba(155, 77, 202, 0.16)', 112);
    this.createSolidTileTexture('fog_tile', '#080b0f', 16);

    this.anims.create({
      key: 'bonfire_burn',
      frames: this.anims.generateFrameNumbers('bonfire_sheet', { start: 0, end: 3 }),
      frameRate: 7,
      repeat: -1,
    });

    this.anims.create({
      key: 'mule_idle',
      frames: this.anims.generateFrameNumbers('transport_mule', { start: 0, end: 1 }),
      frameRate: 2.5,
      repeat: -1,
    });

    this.anims.create({
      key: 'flag_wave',
      frames: this.anims.generateFrameNumbers('banner_flag', { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });

    for (const key of [
      'hero_vanguard',
      'hero_hunter',
      'hero_scout',
      'hero_cook',
      'hero_tinker',
      'hero_herbalist',
    ]) {
      this.anims.create({
        key: `${key}_idle`,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
        frameRate: 4.5,
        repeat: -1,
      });
    }

    this.scene.start('WorldScene');
  }

  private createRadialGlow(key: string, innerColor: string, midColor: string, size: number): void {
    if (this.textures.exists(key)) return;
    const tex = this.textures.createCanvas(key, size, size);
    if (!tex) return;
    const ctx = tex.getContext();
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.42, midColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.refresh();
  }

  private createSolidTileTexture(key: string, fill: string, size: number): void {
    if (this.textures.exists(key)) return;
    const tex = this.textures.createCanvas(key, size, size);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, size, size);
    tex.refresh();
  }
}
