import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    const images: Record<string, string> = {
      cainos_grass_0: './assets/tiles/cainos_grass_0.png',
      cainos_grass_1: './assets/tiles/cainos_grass_1.png',
      cainos_grass_2: './assets/tiles/cainos_grass_2.png',
      cainos_grass_3: './assets/tiles/cainos_grass_3.png',
      cainos_flower_0: './assets/tiles/cainos_flower_0.png',
      cainos_flower_1: './assets/tiles/cainos_flower_1.png',
      z2_grass_0: './assets/tiles/z2_grass_0.png',
      z2_grass_1: './assets/tiles/z2_grass_1.png',
      z3_ash_0: './assets/tiles/z3_ash_0.png',
      z3_ash_1: './assets/tiles/z3_ash_1.png',
      cainos_stone: './assets/tiles/cainos_stone.png',
      swatch_road: './assets/tiles/swatch_road.png',
      swatch_mud: './assets/tiles/swatch_mud.png',
      swatch_river: './assets/tiles/swatch_river.png',
      swatch_river_bank: './assets/tiles/swatch_river_bank.png',
      roots_overlay_32: './assets/tiles/roots_overlay_32.png',
      spore_overlay_32: './assets/tiles/spore_overlay_32.png',
      bridge_v: './assets/tiles/bridge_v.png',
      bridge_h: './assets/tiles/bridge_h.png',
      palisade_wall: './assets/tiles/palisade_wall.png',
      gate_post: './assets/tiles/gate_post.png',
      village_well: './assets/tiles/village_well.png',
      village_stall: './assets/tiles/village_stall.png',
      village_logs: './assets/tiles/village_logs.png',
      village_fence: './assets/tiles/village_fence.png',
      house_hall: './assets/tiles/house_hall.png',
      house_granary: './assets/tiles/house_granary.png',
      house_blacksmith: './assets/tiles/house_blacksmith.png',
      house_apothecary: './assets/tiles/house_apothecary.png',
      house_stables: './assets/tiles/house_stables.png',
      tree_z1_0: './assets/tiles/tree_z1_0.png',
      tree_z1_1: './assets/tiles/tree_z1_1.png',
      tree_z1_2: './assets/tiles/tree_z1_2.png',
      tree_z2_0: './assets/tiles/tree_z2_0.png',
      tree_z2_1: './assets/tiles/tree_z2_1.png',
      tree_z3_0: './assets/tiles/tree_z3_0.png',
      tree_z3_1: './assets/tiles/tree_z3_1.png',
      bush_0: './assets/tiles/bush_0.png',
      bush_1: './assets/tiles/bush_1.png',
      bush_2: './assets/tiles/bush_2.png',
      prop_crate: './assets/tiles/prop_crate.png',
      prop_chest: './assets/tiles/prop_chest.png',
      prop_barrel: './assets/tiles/prop_barrel.png',
      prop_pillar: './assets/tiles/prop_pillar.png',
      prop_altar: './assets/tiles/prop_altar.png',
      prop_boulder: './assets/tiles/prop_boulder.png',
      crystal_blight: './assets/tiles/crystal_blight.png',
      mushroom_glow: './assets/tiles/mushroom_glow.png',
    };

    for (const [key, url] of Object.entries(images)) {
      this.load.image(key, url);
    }

    this.load.spritesheet('bonfire_sheet', './assets/tiles/bonfire_sheet.png', {
      frameWidth: 32,
      frameHeight: 32,
    });

    const charKeys = [
      'hero_vanguard',
      'hero_hunter',
      'hero_scout',
      'hero_cook',
      'hero_tinker',
      'hero_herbalist',
      'npc_garrick',
      'npc_maren',
      'npc_alden',
      'npc_serra',
    ];
    for (const key of charKeys) {
      this.load.spritesheet(key, `./assets/sprites/${key}.png`, {
        frameWidth: 32,
        frameHeight: 48,
      });
    }

    this.load.spritesheet('transport_mule', './assets/sprites/transport_mule.png', {
      frameWidth: 32,
      frameHeight: 32,
    });
    this.load.image('transport_cart', './assets/sprites/transport_cart.png');
    this.load.image('transport_backpack', './assets/sprites/transport_backpack.png');
    this.load.image('cart_tarp', './assets/sprites/cart_tarp.png');
    this.load.spritesheet('banner_flag', './assets/sprites/banner_flag.png', {
      frameWidth: 16,
      frameHeight: 16,
    });

    // 7 regular monsters + Boss
    for (const key of ['mob_boar', 'mob_hound', 'mob_puffcap', 'mob_stalker', 'mob_leech', 'mob_ash_hound']) {
      this.load.spritesheet(key, `./assets/sprites/${key}.png`, {
        frameWidth: 32,
        frameHeight: 32,
      });
    }
    this.load.spritesheet('mob_pikeman', './assets/sprites/mob_pikeman.png', {
      frameWidth: 64,
      frameHeight: 64,
    });
    this.load.spritesheet('mob_boss', './assets/sprites/mob_boss.png', {
      frameWidth: 128,
      frameHeight: 128,
    });

    // OGG-only SFX (BGM loops lazy-loaded after first user gesture for sub-second first frame)
    this.load.audio('footstep_grass', './assets/audio/footstep_grass.ogg');
    this.load.audio('footstep_wood', './assets/audio/footstep_wood.ogg');
    this.load.audio('footstep_mud', './assets/audio/footstep_mud.ogg');
    this.load.audio('cart_creak', './assets/audio/cart_creak.ogg');
    this.load.audio('ui_click', './assets/audio/ui_click.ogg');
  }

  create(): void {
    this.createRadialGlow('glow_amber', [255, 157, 59], 128);
    this.createRadialGlow('glow_violet', [155, 77, 202], 128);
    this.createRadialGlow('glow_teal', [56, 217, 192], 128);
    this.createFeatheredBrush('fog_brush', 128);
    this.createTier2Shroud('tier2_shroud', 512);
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

    for (const mobKey of [
      'mob_boar',
      'mob_hound',
      'mob_puffcap',
      'mob_stalker',
      'mob_leech',
      'mob_pikeman',
      'mob_ash_hound',
      'mob_boss',
    ]) {
      this.anims.create({
        key: `${mobKey}_idle`,
        frames: this.anims.generateFrameNumbers(mobKey, { start: 0, end: 3 }),
        frameRate: mobKey === 'mob_boss' ? 4 : 5.5,
        repeat: -1,
      });
    }

    for (const key of [
      'hero_vanguard',
      'hero_hunter',
      'hero_scout',
      'hero_cook',
      'hero_tinker',
      'hero_herbalist',
      'npc_garrick',
      'npc_maren',
      'npc_alden',
      'npc_serra',
    ]) {
      this.anims.create({
        key: `${key}_idle_side`,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
        frameRate: 4,
        repeat: -1,
      });
      this.anims.create({
        key: `${key}_walk_side`,
        frames: this.anims.generateFrameNumbers(key, { start: 4, end: 7 }),
        frameRate: 8,
        repeat: -1,
      });
      this.anims.create({
        key: `${key}_idle_down`,
        frames: this.anims.generateFrameNumbers(key, { start: 8, end: 11 }),
        frameRate: 4,
        repeat: -1,
      });
      this.anims.create({
        key: `${key}_walk_down`,
        frames: this.anims.generateFrameNumbers(key, { start: 12, end: 15 }),
        frameRate: 8,
        repeat: -1,
      });
      this.anims.create({
        key: `${key}_idle_up`,
        frames: this.anims.generateFrameNumbers(key, { start: 16, end: 19 }),
        frameRate: 4,
        repeat: -1,
      });
      this.anims.create({
        key: `${key}_walk_up`,
        frames: this.anims.generateFrameNumbers(key, { start: 20, end: 23 }),
        frameRate: 8,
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
        let alpha = 0;
        if (dist <= 0.45) {
          alpha = 1;
        } else if (dist < 1) {
          const k = 1 - (dist - 0.45) / 0.55;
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

  private createTier2Shroud(key: string, size: number): void {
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
        let alpha = 0;
        if (dist > 0.24) {
          const k = Math.min(1, (dist - 0.24) / 0.54);
          const smooth = k * k * (3 - 2 * k);
          alpha = smooth * 0.54;
        }
        const idx = (y * size + x) * 4;
        img.data[idx] = 14;
        img.data[idx + 1] = 18;
        img.data[idx + 2] = 22;
        img.data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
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
