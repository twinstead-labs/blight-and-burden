# BLIGHT & BURDEN — Asset Specification & Pipeline (3D Miniature Diorama)

## 1. Visual Direction & Perspective Lock
- **Engine & Style:** **Three.js + TypeScript + Vite** — Dark Fantasy 3D Miniature Diorama overworld (narrow-FOV tilted perspective `35°`, cool twilight fog vs. warm amber torchlights, matte `60/30/10` palette) paired with painterly dark UI portraits, item icons, and 4 narrative prologue panels.
- **Total Build Budget:** Keep `dist/` under **22 MB** (curated `.glb` models `< 7 MB`, `.ogg` audio `< 4 MB`, `2D` portraits/icons/prologue `< 2.5 MB`, bundled `.woff2` fonts `< 0.5 MB`).
- **Strict Cleanup Policy:** Only whitelist-curated `.glb` models and `.ogg` tracks are exported into `public/assets/`; zero unused models, `.fbx`, `.obj`, `.blend`, or `.wav` files ship.
- **Licensing Compliance (OpenGame Rule #7):** All 11 third-party 3D packs, both RPG music packs, Kenney SFX, Fontsource fonts, and AI UI atlases are logged in `CREDITS.md`.

## 2. Curated 3D Packs & Pipeline (`scripts/prepare-3d-assets.mjs` → `public/assets/models/`)
1. **Characters (`KayKit_Adventurers_2.0_FREE` + `KayKit_Character_Animations_1.1`, CC0):**
   - Models (`models/characters/`): `Knight.glb`, `Ranger.glb`, `Rogue_Hooded.glb`, `Barbarian.glb`, `Mage.glb` (`SkeletonUtils.clone()` per unit + cloned matte materials before color tinting).
   - Shared Animation Clips (`models/anims/`): Quantized & pruned `Rig_Medium_General.glb` and `Rig_Medium_MovementBasic.glb` (`Idle_A`, `Idle_B`, `Walking_A`, `Walking_B`, `Running_A`, `Interact`, `Hit_A`, `Death_A`).
2. **Enemies (`KayKit_Skeletons_1.1_FREE`, CC0):**
   - `models/enemies/`: `Skeleton_Minion.glb`, `Skeleton_Warrior.glb`, `Skeleton_Mage.glb` (cloned materials tinted per zone/Boss variant).
3. **Animals (`Quaternius_Animals/`, CC0):**
   - Filtered whitelist ONLY (`models/animals/`): `Donkey.glb`, `Wolf.glb`, `Bull.glb`, `Stag.glb`, `Fox.glb`, `Cow.glb`, `Horse.glb` (**EXCLUDES `Alpaca`, `Husky`, `Shiba Inu`**), optimized via `@gltf-transform` to remove duplicate animation tracks.
4. **Village (`kenney_fantasy-town-kit_2.0`, CC0) & Nature/Props (`kenney_nature-kit`, `KayKit_Forest_Nature`, `KayKit_HalloweenBits`, `KayKit_Dungeon`, `KayKit_ResourceBits`, `KayKit_RPGToolsBits`, CC0):**
   - Self-contained `.glb` conversions + `Textures/colormap.png` for Kenney Fantasy Town walls, towers, roofs, stalls, wells, fences, carts, bridges, instanced pine/oak/spooky trees, bushes, rocks, campfires, barrels, crates, chests, torches, and weapons/tools.

## 3. Preserved AI-Generated UI & Narrative Assets (`3×2` Atlas Pipeline — Untouched)
- **`public/assets/portraits/` (`256×256`):** `vanguard.png`, `hunter.png`, `scout.png`, `cook.png`, `tinker.png`, `herbalist.png`.
- **`public/assets/icons/` (`64×64`, `blight_core_2x2.png` `128×128`):** All 30 item, tool, supply, salvage, war relic, and forged gear icons (`sheet_2`–`sheet_6`).
- **`public/assets/prologue/` (`960×540` 16:9):** `panel_1.png` – `panel_4.png`.

## 4. Curated `.ogg` Audio & Local Fonts (`< 4 MB`)
- **BGM (`public/assets/audio/`, 4 `.ogg` loops transcoded cleanly — ZERO `.wav`):** `bgm_village.ogg` (TomMusic), `bgm_explore_z1.ogg`, `bgm_mire_z23.ogg`, and `bgm_battle.ogg` (AlkaKrab Vol. 2).
- **SFX (`public/assets/audio/`, Kenney RPG Audio CC0 `.ogg`):** `footstep_grass.ogg`, `footstep_dirt.ogg`, `footstep_wood.ogg`, `footstep_mud.ogg`, `ui_click.ogg` (**NO `cart_creak`**).
- **Fonts (`@fontsource/cinzel`, `@fontsource/inter`):** Bundled locally inside `dist/` (**ZERO CDN links**).
