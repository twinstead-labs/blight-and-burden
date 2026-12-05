# BLIGHT & BURDEN — Antigravity (AGY) Engineering Handoff

You are the **Lead Engineer & Executor** for **`Blight & Burden`** (OpenGame Game Jam #1, Track: **Strategy**). All numbers in `GDD.md` are **FROZEN** — do not invent new stats, currencies, or systems.

## 1. Non-Negotiable OpenGame Compliance Rules
1. **100% Fresh Isolated Repo:** Clean incremental Git commits showing full jam history. Zero reused gameplay code or pre-made game templates.
2. **Static Offline First-Frame:** Vite builds static `dist/` with uncompressed `index.html` at root (`base: './'`). **ZERO external network requests** (no CDNs, no Google Fonts, no telemetry, no login/payments/crypto/API keys). Playable first frame MUST render 100% offline.
3. **Desktop Mouse + Keyboard & Resize:** Full mouse + keyboard support (`WASD/Arrows`, `1–5`, `I`, `C`, `M`, `Q`, `B`, `Space`, `Esc`, `V`). Responsive from `1280×720` to `2560×1440`.
4. **Performance:** Solid **60 FPS** on ordinary non-GPU laptops, `< 2s` load, build size `10–22 MB`.
5. **CLI & Skills:** Use `@opengamehq/cli`, install `opengame-performance` skill, run `opengame setup`, and follow `[https://opengame.io/for-agents.md](https://opengame.io/for-agents.md)` and `[https://docs.opengame.io/llms.txt](https://docs.opengame.io/llms.txt)`.

## 2. Mandatory Technical Guardrails (Phaser 3 + DOM Overlay)
1. **Fake 2D Glow Layer + Contact Shadows (NO Phaser `Light2D`):**
   - **NEVER use Phaser's `Light2D` WebGL pipeline** (needs normal maps & hurts non-GPU FPS). Use `pixelArt: true` + `roundPixels: true`, 1 semi-transparent dark ambient tint overlay (`#0d1824`, alpha `0.35–0.65`) + vignette, and radial glow sprites with **`Phaser.BlendModes.ADD`** for flickering amber torches/campfires and teal/violet mushrooms/Blight Core.
   - **Contact Shadows:** Render a subtle dark ground ellipse (**`#000000`, `alpha: 0.35`**, width `~75%` of footprint) beneath the feet/base of every crew member, enemy, Boss, Pack Mule, Expedition Cart, and village building so sprites sit grounded rather than floating.
2. **Single Source of Truth (`src/core/` + `EventBus`):** All rules/state live in headless TypeScript inside `src/core/` (`GameState`, `MapGen`, `GridInventory`, `CombatEngine`, `CampResolver`, `VillageEconomy`, `SaveManager`). `src/scenes/` and `src/ui/` are dumb renderers subscribed to 1 typed `EventBus`. Write Node unit tests (`npm test`) for `GridInventory` (`4×2`/`5×3`/`6×4` + `2×2` Blight Core + bottom-right `2×2` Lead-Lined Partition), `CombatEngine`, and `CampResolver`.
3. **Click-to-Pick & Click-to-Place Grid + Input Lock:** NEVER use HTML5 Drag-and-Drop API. Use Click-to-Pick → Click-to-Place/Swap with pulsing violet contagion warnings. Maintain global `isModalOpen` flag so DOM modal clicks NEVER bleed through to Phaser map clicks.
4. **Responsive Dual-Layer Scaling:** Phaser uses `Phaser.Scale.RESIZE` with integer camera zoom (`3×`/`4×` for `16×16` tiles, showing ~`7×5` to `9×6` tiles). DOM overlay uses `flexbox`, `clamp()`, `vw/vh`.
5. **Tactical Ledger UI Palette (`60/30/10` Rule & Physical Materials in `src/ui/`):**
   - **60% Base:** Stone charcoal & weathered wood (`#14181c` to `#1f2428` matte backgrounds, `1px–2px` dark iron borders `#2e343a`).
   - **30% Mid-Tone Material:** Aged ledger parchment, tarnished iron, worn leather (`#3b352c` / `#2b2620` panels, `#e5dcc8` primary text, `#c8bca6` secondary text, `#6e6250` leather/brass trim).
   - **10% Functional Accents ONLY:** Warm lantern amber (`#e89b3c`) for primary actions & active selections; toxic spore violet (`#9b4dca`) **STRICTLY** reserved for Blight Creep, `Blighted` status, and Spatial Contagion borders.
   - **HARD BAN:** Strictly **NO** modern blue-violet neon gradients, **NO** sci-fi glassmorphism (`backdrop-filter: blur`), and **NO** glossy plastic web buttons.

## 3. Five Mandatory UX & Game-Feel Details
1. **Tile Cost Hover Preview:** Floating badge near hovered adjacent tile (`Mud: -24 Stam / -6 Sust / -8 Wheel` or `Blocked: Cart`).
2. **Floating Combat Numbers + 2-Line Combat Ticker:** Popups (`-18`, `MARKED!`, `BURN +1r!`, `SHOVED!`) + 2-line ticker above combat buttons.
3. **Right-Click Quick Use + Hunger Pulse:** Right-click Rations/Waterskin to use immediately; `[I] Pack` pulses if any crew `< 30%` Sustenance.
4. **Silent Autosave (`localStorage`):** Auto-save after every map step, combat, camp, and village transaction (`Continue` + `New Expedition` on Title Screen).
5. **Cheap High-Impact Juice:** `50ms` hit-stop on `Marked` hits, orange `BLEND_MODES.ADD` flash on `Pitch-Oil Flare`, micro camera shake when Transport takes damage, golden `LEVEL UP!` burst.

## 4. 12-Day Execution Schedule (7 – 18 Dec 2026)
- **Day 1 (7 Dec):** Vite+TS+Phaser 3+OpenGame CLI setup, auto-slice `raw_assets/sheet_*.png` into 8-bit PNGs + normalize `16×16` tiles/sprites, **2-Hour Visual Proof** (orthogonal 3/4 + Fake 2D Glow + Contact Shadows + Fog-of-War at 60 FPS).
- **Day 2–3 (8–9 Dec):** Core Loop Vertical Slice (`src/core/` + unit tests, `15×20` map + Hover Preview, `4×2` Click-to-Place grid, 2-Row Combat + Intent, Single-Screen Camp, basic Ashenford).
- **Day 4 (10 Dec):** **SHIP EARLY (Upload #1)** to OpenGame; verify offline first-frame & automated review.
- **Day 5–7 (11–13 Dec):** Full content (6 Specialists + Lv.5, Mule & Cart + `2×2` Lead-Lined Partition, 8 War-Relics, 4 Visual Ruins + 4 NPCs, 3 Expedition Trails, 7 Monsters + Boss `320 HP`, **The Homeward March**).
- **Day 8–9 (14–15 Dec):** 30s Onboarding, 4-Panel Prologue, AI Portraits + Icons, Audio + `[V]` Mute, Juice, Tier-2 Polish (`Expedition Heraldry` `.setTint()`).
- **Day 10–12 (16–18 Dec):** 1-hour playthrough balancing, 60 FPS audit, resize & keyboard pass, `CREDITS.md` check, **Final Upload before 18 Dec 23:59 PT**, demo video.

## 5. Emergency Cut-List (Activate ONLY if Behind on 14 Dec)
1. **Cut #1:** `Expedition Heraldry` (6×6 tint picker) — keep default warm-amber banner.
2. **Cut #2:** Compress 4-Panel Prologue into 1 atmospheric opening card with 3 lines.
3. **Cut #3:** Trim 8 War-Relics → 4 (2 Field + 2 Grand) & 1 static bark per NPC.
- **NEVER CUT:** `15×20` Persistent Fog-of-War Map, 3 Transports + `2×2` Contagious Blight Core, 2-Row Combat + Enemy Intent, Single-Screen Camp + Night Roster, and **The Homeward March**.
