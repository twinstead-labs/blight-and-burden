# BLIGHT & BURDEN — Asset Specification & Pipeline (Path A Hybrid)

## 1. Visual Direction & Strict Perspective Lock
- **Style:** Top-down 3/4 crisp pixel art (**`32×32` orthogonal base tiles**, `1 logical tile = 2×2 sub-tiles = 64×64 world px`) paired with dark painterly UI portraits/icons and modern 2D glow atmosphere.
- **PERSPECTIVE LOCK:** Strictly **Orthogonal Top-Down 3/4 (square grid tiles)**. **DO NOT use isometric diamond tiles.**
- **Total Build Budget:** Keep `dist/` under **22 MB** (Audio `< 3 MB`, Textures/Sprites `< 15 MB`, Local Fonts `< 1 MB`).
- **Licensing Compliance (OpenGame Rule #7):** All third-party packs are logged in `CREDITS.md` with exact URLs and commercial/web license terms.

## 2. Primary Pixel Art Packs (`32×32` Primary + `2×` Upscaled Legacy — Stored in `raw_assets/`)
1. **Pixel Art Top Down - Basic v1.2.3 (Cainos):** Primary `32×32` environment grass, stone ground, trees, bushes, shadows, crates, pillars, and ritual ruins.
2. **Fantasy Lands — Houses Demo v1.0 (`FL_Houses_Demo_v1.0` — Szadi Art):** Dark medieval village houses, wooden palisade walls, gate posts, well, barrels/crates, and wooden bridge planks.
3. **NPC Characters v1.0 (`NPC_Characters_v1.0` — Szadi Art):** `32×48` 3-direction (`Side`, `Down`, `Up`) character sprites for the 6 specialist crew (portrait-matched recolors + pixel gear accents) and 4 village NPCs.
4. **Pixel Crawler (`16×16` — Anokolisa) & Ninja Adventure (`16×16` — pixel-boy, CC0):** Monsters/animals upscaled `2×` nearest-neighbor to match `32×32` scale (with ~18% desaturation on `Ninja Adventure` sprites), campfires/flags, and BGM loops.
5. **Kenney RPG Audio (CC0):** Crisp `.ogg` footsteps, wood creaks, and UI click SFX.

## 3. AI-Generated UI & Narrative Assets (`3×2` Sprite Atlas Pipeline)
- **Atlas Geometry Rule:** All portraits and item icons are generated as **`3×2` sprite sheets on a `3:2` canvas** (`x = 1/3, 2/3; y = 1/2` clean slice lines, `12%` inner cell margin, uniform `#14181c` solid charcoal background, **ZERO gutters, borders, frames, text, or numbers**).
- **Readability Rule:** *"Material volume and broad lit edges must read clearly shrunk to 54px."*
- **AGY Auto-Slice & Compress (Day 1):** Run a Node/Sharp script (`scripts/prepare-assets.mjs`) to slice `raw_assets/sheet_*.png` along exact `1/3` and `1/2` grid coordinates, keeping the uniform `#14181c` dark charcoal background **100% intact** (NO flood-fill or chroma-key removal), resize to target px, and quantize to **8-bit PNG** (`< 15 KB` per icon) into `public/assets/`.

### 3.1 Master Sheet Manifest (6 Sheets = 36 Assets)
- **`raw_assets/sheet_1_portraits.png` → `public/assets/portraits/` (`256×256`):**
  `[1]` `vanguard.png` | `[2]` `hunter.png` | `[3]` `scout.png` | `[4]` `cook.png` | `[5]` `tinker.png` | `[6]` `herbalist.png`
- **`raw_assets/sheet_2_supplies.png` → `public/assets/icons/` (`64×64`):**
  `[1]` `dry_rations.png` | `[2]` `clean_meat.png` | `[3]` `hot_stew.png` *(Camp Duty icon)* | `[4]` `clean_waterskin.png` | `[5]` `mule_fodder.png` | `[6]` `spoiled_ration.png`
- **`raw_assets/sheet_3_meds_tools.png` → `public/assets/icons/` (`64×64`):**
  `[1]` `field_bandage.png` | `[2]` `herbal_antidote.png` | `[3]` `bitterleaf_tonic.png` | `[4]` `wild_herbs.png` | `[5]` `pickaxe_hatchet.png` | `[6]` `filter_kettle.png`
- **`raw_assets/sheet_4_loot_core.png` → `public/assets/icons/` (`64×64`, Core `128×128`):**
  `[1]` `repair_kit.png` | `[2]` `monster_parts_z1.png` | `[3]` `monster_parts_z23.png` | `[4]` `clean_timber.png` | `[5]` `raw_blight_crystal.png` | `[6]` `blight_core_2x2.png`
- **`raw_assets/sheet_5_war_relics.*` → `public/assets/icons/` (`64×64` — reused with desaturated/cracked CSS filter for `[Broken]`):**
  `[1]` `relic_breaching_maul.png` | `[2]` `relic_borderland_crossbow.png` | `[3]` `relic_alchemist_censer.png` | `[4]` `relic_outrider_brigandine.png` | `[5]` `relic_sunfire_halberd.png` | `[6]` `relic_siege_plate.png`
- **`raw_assets/sheet_6_relics_gear.*` → `public/assets/icons/` (`64×64`):**
  `[1]` `relic_lead_coat.png` | `[2]` `relic_bandolier.png` | `[3]` `gear_iron_weapon.png` | `[4]` `gear_iron_armor.png` | `[5]` `gear_blight_weapon.png` | `[6]` `gear_blight_armor.png`
- **Prologue Panels (`public/assets/prologue/panel_{1,2,3,4}.png`, `960×540` 16:9):** 4 dark painterly post-war narrative panels.

## 4. Neutral Tint-Ready Assets (For Tier-2 Polish: Expedition Heraldry)
Neutral white/light-grey sprites for `.setTint()`: `banner_flag.png`, `cart_tarp.png`, `camp_tent.png`, `portrait_ribbon.png`.

## 5. Audio & Local Fonts (`< 3.5 MB` Total)
- Bundle local `.woff2` fonts in `public/assets/fonts/` (**ZERO Google Fonts CDN links**).
- Extract & compress 2 BGM loops (`bgm_village.mp3`, `bgm_forest.mp3`) + crisp SFX from `Ninja Adventure` into `public/assets/audio/`.
