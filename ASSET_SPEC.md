# BLIGHT & BURDEN — Asset Specification & Pipeline (Wartales Edition)

## 1. Visual Direction & Budget Targets
- **Engine & Style:** **Three.js + TypeScript + Vite** — Dark-fantasy Wartales diorama overworld (`420m × 640m`, `35°` camera, Poly Haven terrain splats, dynamic Day/Night lighting) + `12 × 9` tactical grid combat, paired with painterly UI portraits, icons, and 4 prologue panels.
- **Total Build Budget:** Keep `dist/` under **22 MB** and the new Wartales 3D/texture bank (`public/assets/wartales/`) strictly **`<= 8.0 MB`**.
- **Strict Cleanup Policy:** Only whitelist-curated `.glb` models, `.webp` PBR textures, and `.ogg` tracks ship inside `public/assets/`; zero raw `.fbx`, `.blend`, `.obj`, `.wav`, or 1K/2K uncompressed `.jpg`/`.exr` files inside `public/`.
- **Offline First-Frame Guarantee:** All `EXT_meshopt_compression` `.glb` assets decode via Three.js's local bundled `MeshoptDecoder` (`three/examples/jsm/libs/meshopt_decoder.module.js`) — **zero external CDN or WASM network fetches**.

## 2. Wartales 3D & PBR Pipeline (`scripts/prepare-wartales-assets.mjs` → `public/assets/wartales/`, `<= 8.0 MB`)
*(Note: Legacy `public/assets/models/` remains temporarily alongside `wartales/` during Gate 3.0A so existing `DioramaScene.ts` keeps compiling until Gate 3.0B switches to `wartales/`.)*

1. **Mixamo Rigged Characters (`public/assets/wartales/characters/` — 18 `.glb`s, `<= 4.8 MB`):**
   - **6 Specialists (`512×512` WebP, `~3,500–5,500` tris):** `torin_paladin.glb`, `rowan_erika.glb`, `pip_heraklios.glb`, `bramwell_brute.glb`, `tamsin_dreyar.glb`, `oona_arissa.glb`.
   - **3 Bosses (`512×512` WebP, `~3,500–5,500` tris):** `boss_maw.glb` (`2.55m`), `boss_warrok.glb` (`2.65m`), `boss_mutant.glb` (`2.75m`).
   - **1 Castle Guard + 8 Mobs (`256×256` WebP, `~2,200–3,500` tris):** `guard_castle.glb`, `mob_brady.glb`, `mob_drake.glb`, `mob_maynard.glb`, `mob_parasite.glb`, `mob_romero.glb`, `mob_skeletonzombie.glb`, `mob_warzombie.glb`, `mob_zombiegirl.glb`.
   - Normalized canonical bones (`mixamorigHips`, `mixamorigSpine`, etc. — zero `mixamorig1:` / `:` prefixes), grounded pivot `y = 0`, facing `+Z`, compressed with `meshoptimizer` simplification (`error <= 0.01`), `quantize()`, and `meshopt()`.
2. **Shared Mixamo Animation Bundle (`public/assets/wartales/animations/mixamo_clips.glb`, `<= 1.5 MB`):**
   - Lowercase `snake_case` clips (`idle`, `idle_1`, `idle_ready`, `idle_warior`, `idle_examine`, `walk`, `run`, `attack_melee`, `attack_melee_combo`, `attack_melee_inward_slash`, `attack_bow`, `disarm_bow`, `cast_skill`, `cast_skill_spell`, `death`, `death_dying`, `death_left`, `death_right`, `mob_death`, `mob_punch`, `mob_roaring`, `mob_swiping_attack`, and `hit_react_*`).
   - Non-Hips `.position` tracks stripped & `mixamorigHips.position` X/Z drift removed so shared clips never squash human rigs or sink taller Boss rigs.
3. **Curated Quaternius Village, Nature, Modular NPCs & Animals:**
   - **`wartales/village/` (~22 `.glb`s from `Medieval Village MegaKit [Standard]`):** Walls, doors, windows, corners, roofs, tower roofs, arch, stone floor, stairs, chimney, crates, wagon, wooden fence (baseColor `256px` WebP + `meshopt()`).
   - **`wartales/nature/` (`14` `.glb`s from `Stylized Nature MegaKit [Standard]`):** Pines, common trees, twisted/dead trees, boulders, bush, mushroom, tall grass (`256px` WebP + alpha preservation).
   - **`wartales/npcs/` (`4` rigged NPCs + `quaternius_anims.glb`):** `Female_Peasant.glb`, `Female_Ranger.glb`, `Male_Peasant.glb`, `Male_Ranger.glb` with skinned `Mannequin` head+neck geometry injected directly onto `Head`/`neck_01`, bound to shared `Idle_Loop`, `Walk_Loop`, `Idle_Talking_Loop`, `Interact`.
   - **`wartales/animals/` (`6` `.glb`s from `Quaternius_Animals`):** `Donkey.glb`, `Wolf.glb`, `Stag.glb`, `Fox.glb`, `Cow.glb`, `Horse.glb` (`Idle`/`Walk`, quantized & meshopt compressed).
4. **Poly Haven 4 Terrain PBR Sets (`public/assets/wartales/textures/` — `<= 1.0 MB`):**
   - `512×512` WebP albedo + roughness pairs for `forest_soil`, `mud_road`, `rocky_cliff`, and `burned_ash`.

## 3. Preserved AI-Generated UI, Audio & Fonts (Untouched in Gate 3.0A)
- **`public/assets/portraits/` (`256×256`):** `vanguard.png`, `hunter.png`, `scout.png`, `cook.png`, `tinker.png`, `herbalist.png`.
- **`public/assets/icons/` (`64×64`, `blight_core_2x2.png` `128×128`):** All 30 item, tool, supply, salvage, war relic, and forged gear icons (`sheet_2`–`sheet_6`).
- **`public/assets/prologue/` (`960×540`):** `panel_1.png` – `panel_4.png`.
- **`public/assets/audio/` & Fonts:** `4` `.ogg` BGM loops + `5` Kenney `.ogg` SFX; bundled `@fontsource/cinzel` & `@fontsource/inter` `.woff2`.
