import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    const tiles: Record<string, string> = {
      base_z1: './assets/tiles/base_z1.png',
      base_z2: './assets/tiles/base_z2.png',
      base_z3: './assets/tiles/base_z3.png',
      tile_gate_cobble: './assets/tiles/tile_stone.png',
      tile_wall: './assets/tiles/tile_wall.png',
      tile_roots_overlay: './assets/tiles/tile_roots_overlay.png',
      tile_spore_overlay: './assets/tiles/tile_spore_overlay.png',
      scatter_grass_1: './assets/tiles/scatter_grass_1.png',
      scatter_grass_2: './assets/tiles/scatter_grass_2.png',
      scatter_flower: './assets/tiles/scatter_flower.png',
      scatter_pebbles: './assets/tiles/scatter_pebbles.png',
      scatter_twig: './assets/tiles/scatter_twig.png',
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

    for (const autoKey of ['autotile_trail', 'autotile_mud', 'autotile_river']) {
      this.load.spritesheet(autoKey, `./assets/tiles/${autoKey}.png`, {
        frameWidth: 16,
        frameHeight: 16,
      });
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
      this.load.spritesheet(`${key}_walk`, `./assets/sprites/${key}_walk.png`, {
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

    this.load.audio('sfx_click', './assets/audio/sfx_click.wav');
    this.load.audio('sfx_step', './assets/audio/sfx_step.wav');
  }

  create(): void {
    this.createRadialGlow('glow_amber', [255, 157, 59], 128);
    this.createRadialGlow('glow_violet', [155, 77, 202], 128);
    this.createRadialGlow('glow_teal', [56, 217, 192], 128);
    this.createFeatheredBrush('fog_brush', 128);
    this.createParticlePx('particle_px');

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

      const walkKey = `${key}_walk`;
      const total = this.textures.get(walkKey).frameTotal - 1;
      this.anims.create({
        key: walkKey,
        frames: this.anims.generateFrameNumbers(walkKey, { start: 0, end: Math.max(0, total - 1) }),
        frameRate: 9,
        repeat: -1,
      });
    }

    this.scene.start('WorldScene');
  }

  private createRadialGlow(key: string, rgb: [number, number, number], size: number): void {
    if (this.textures.exists(key)) return;
    const tex = this.textures.createCanvas(key, size, size);
    if (!tex) return;
    const ctx = tex.getContext();
    const img = ctx.createImageData(size, size);
    const half = size / 2;

    // Smooth quadratic falloff to 0% alpha at rim (zero hard square edge)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / half;
        const dy = (y + 0.5 - half) / half;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const t = Math.max(0, 1 - dist);
        const falloff = t * t;
        const idx = (y * size + x) * 4;
        img.data[idx] = rgb[0];
        img.data[idx + 1] = rgb[1];
        img.data[idx + 2] = rgb[2];
        img.data[idx + 3] = Math.round(falloff * 235);
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
  }

  private createFeatheredBrush(key: string, size: number): void {
    if (this.textures.exists(key)) return;
    const tex = this.textures.createCanvas(key, size, size);
    if (!tex) return;
    const ctx = tex.getContext();
    const img = ctx.createImageData(size, size);
    const half = size / 2;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / half;
        const dy = (y + 0.5 - half) / half;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Solid core inside 52%, feathered smoothstep out to 100%
        let alpha = 0;
        if (dist <= 0.52) {
          alpha = 1;
        } else if (dist < 1) {
          const k = 1 - (dist - 0.52) / 0.48;
          alpha = k * k * (3 - 2 * k);
        }
        const idx = (y * size + x) * 4;
        img.data[idx] = 255;
        img.data[idx + 1] = 255;
        img.data[idx + 2] = 255;
        img.data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
  }

  private createParticlePx(key: string): void {
    if (this.textures.exists(key)) return;
    const tex = this.textures.createCanvas(key, 2, 2);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 2, 2);
    tex.refresh();
  }
}
