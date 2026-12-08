# BLIGHT & BURDEN — Asset Specification & Pipeline (World 1K Edition)

## 1. Visual Direction & Budget Targets
- **Engine & Style:** **Three.js + TypeScript + Vite** — Dark-fantasy frontier diorama overworld (`800m × 1120m`, `35°` camera, 1K Poly Haven normal-mapped terrain splats, dynamic Day/Night lighting) + `12 × 9` tactical grid combat, paired with painterly UI portraits, icons, and 4 prologue panels.
- **Total Build Budget:** Keep `dist/` within **`40–90 MB` target (`<= 150 MB` hard cap)** and `public/assets/world/` strictly **`<= 110 MB`** (`<= 12` WebGL texture samplers active on terrain shader).
- **Strict Cleanup Policy:** Only whitelist-curated `.glb` models, `.webp` PBR textures, and `.ogg` tracks ship inside `public/assets/`; zero raw `.fbx`, `.blend`, `.obj`, `.wav`, `.jpg`, or `.exr` files inside `public/`.
- **Offline First-Frame Guarantee:** All `EXT_meshopt_compression` `.glb` assets decode via Three.js's local bundled `MeshoptDecoder` (`three/examples/jsm/libs/meshopt_decoder.module.js`) — **zero external CDN or WASM network fetches**.

## 2. World 3D & 1K PBR Pipeline (`scripts/prepare-world-assets.mjs` → `public/assets/world/`, `<= 110 MB`)

1. **Mixamo Rigged Characters (`public/assets/world/characters/` — 18 `.glb`s):**
   - **6 Specialists (`1024×1024` WebP, `~4,500–6,500` tris):** `torin_paladin.glb`, `rowan_erika.glb`, `pip_heraklios.glb`, `bramwell_brute.glb`, `tamsin_dreyar.glb`, `oona_arissa.glb`.
   - **3 Bosses (`1024×1024` WebP, `~4,500–6,500` tris):** `boss_maw.glb` (`2.55m`), `boss_warrok.glb` (`2.65m`), `boss_mutant.glb` (`2.75m`).
   - **1 Castle Guard + 8 Mobs (`512×512` WebP, `~2,500–3,500` tris):** `guard_castle.glb`, `mob_brady.glb`, `mob_drake.glb`, `mob_maynard.glb`, `mob_parasite.glb`, `mob_romero.glb`, `mob_skeletonzombie.glb`, `mob_warzombie.glb`, `mob_zombiegirl.glb`.
   - Normalized canonical bones (`mixamorigHips`, `mixamorigSpine`, etc. — zero `mixamorig1:` / `:` prefixes), grounded pivot `y = 0` (preserving `mob_brady` `yAdjust: -0.06`), facing `+Z`, compressed with `meshoptimizer` (`error <= 0.01` for Crew/Bosses), `quantize()`, and `meshopt()`.
2. **Shared Mixamo Animation Bundle (`public/assets/world/animations/mixamo_clips.glb`, `<= 1.5 MB`):**
   - Lowercase `snake_case` clips (`idle`, `idle_1`, `idle_ready`, `idle_warior`, `idle_examine`, `walk`, `run`, `attack_melee`, `attack_melee_combo`, `attack_melee_inward_slash`, `attack_bow`, `disarm_bow`, `cast_skill`, `cast_skill_spell`, `death`, `death_dying`, `death_left`, `death_right`, `mob_death`, `mob_punch`, `mob_roaring`, `mob_swiping_attack`, and `hit_react_*`).
   - Non-Hips `.position` tracks stripped & `mixamorigHips.position` X/Z drift removed so shared clips never squash human rigs or sink taller Boss rigs.
3. **Curated Quaternius Village, Nature, Modular NPCs & Animals:**
   - **`world/village/` (`31` `.glb`s from `Medieval Village MegaKit [Standard]`):** Walls, doors, windows, corners, roofs, tower roofs, arch, stone floor, stairs, chimney, crates, wagon, fences, brick/timber ruin props (`1024×1024` WebP + `meshopt()`).
   - **`world/nature/` (`14` `.glb`s from `Stylized Nature MegaKit [Standard]`):** Pines, common trees, twisted/dead trees (`~1,200–1,800` tris at `error <= 0.015`), boulders, bush, mushroom, tall grass (`1024×1024` WebP + alpha preservation).
   - **`world/npcs/` (`4` rigged NPCs + `quaternius_anims.glb`):** `Female_Peasant.glb`, `Female_Ranger.glb`, `Male_Peasant.glb`, `Male_Ranger.glb` (`512×512` WebP) with skinned `Mannequin` head+neck geometry injected directly onto `Head`/`neck_01`, bound to shared `Idle_Loop`, `Walk_Loop`, `Idle_Talking_Loop`, `Interact`.
   - **`world/animals/` (`6` `.glb`s from `Quaternius_Animals`):** `Donkey.glb`, `Wolf.glb`, `Stag.glb`, `Fox.glb`, `Cow.glb`, `Horse.glb` (`512×512` WebP, `Idle`/`Walk`, quantized & meshopt compressed).
4. **Poly Haven 7 Terrain 1K PBR Sets (`public/assets/world/textures/`):**
   - `1024×1024` WebP albedos (`quality: 82`) for `aerial_grass_rock`, `forest_soil`, `mud_road`, `coast_sand_rocks_02`, `burned_ash`, `cobblestone_floor_001`, and `rocky_cliff`.
   - `1024×1024` WebP tangent-space Normal Maps (`quality: 82`, `THREE.NoColorSpace`) decoded from Poly Haven `.exr` normal maps (`cobblestone_floor_001_nor.webp`, `coast_sand_rocks_02_nor.webp`, `forest_soil_nor.webp`).

## 3. Preserved UI Portraits, Icons, Audio & Fonts (Untouched in Gate 3.0D)
- **`public/assets/portraits/` (`256×256`):** `vanguard.png`, `hunter.png`, `scout.png`, `cook.png`, `tinker.png`, `herbalist.png`.
- **`public/assets/icons/` (`64×64`, `blight_core_2x2.png` `128×128`):** All 30 item, tool, supply, salvage, war relic, and forged gear icons (`sheet_2`–`sheet_6`).
- **`public/assets/prologue/` (`960×540`):** `panel_1.png` – `panel_4.png`.
- **`public/assets/audio/` & Fonts:** `5` `.ogg` BGM loops + `5` Kenney `.ogg` SFX; bundled `@fontsource/cinzel` & `@fontsource/inter` `.woff2`.
