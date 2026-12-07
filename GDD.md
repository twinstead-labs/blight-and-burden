# BLIGHT & BURDEN — Master Game Design Document (DESIGN FREEZE v3.1 — Wartales Edition)

- **Title:** `Blight & Burden`
- **Target Jam:** OpenGame Game Jam #1 (`opengame.io/jam`) — Deadline: **18 Dec 2026 23:59 PT (19 Dec 14:59 WIB)**
- **Primary Genre Track:** `Strategy` (Cross-submit Chroma Awards: *Puzzle & Strategy*, deadline 7 Jan 2027)
- **Platform:** Desktop Browser (Mouse + Keyboard, responsive resize, 100% offline first-frame)
- **Engine:** Three.js + TypeScript + Vite (3D Wartales-style Diorama Overworld + `12 × 9` Tactical Grid Combat + Dark Strategy Core, `dist/` `< 22 MB`, 60 FPS)
- **In-Game Language:** English

---

## 1. Premise, World & Narrative

### 1.1 Setting & Timeline
- **Era:** Classical Kingdom + Lost Alchemy War-Craft (swords, shields, bows/crossbows, armor, lanterns, wooden carts, alchemical siege engines — **strictly NO modern firearms**).
- **Timeline:** **18 years** after the Great War ended in a fragile truce. The crowns rebuilt grand cities and forgot border villages like **Ashenford**. Over 18 years, abandoned alchemical war-engines corroded and began leaking toxic blight into the forest, twisting wildlife and creeping toward Ashenford.
- **Player Role:** **Quartermaster** (off-field commander managing crew, supplies, pack grid, routes, and watches — does not occupy a combat slot).
- **Win Condition:** Slay **The Leaking Colossus** (`Mutant`) at Boss Crater `(x:320, z:64)`, load the **`2×2` Blight Core** into the grid, and survive **The Homeward March** back to **Ashenford North Gate `(x:320, z:840)`**.
- **Defeat Condition:** Village **Blight Creep** reaches **100%**. *(Party wipe is NOT game over; see §7.4).*

### 1.2 Day 1 Starting State (Immediate 30-Second Onboarding)
- **Start Position:** Immediately outside Ashenford North Gate at world coordinates **`(x:320, z:828)`**.
- **Starter Party (4 Crew, Lv.1):** `Vanguard`, `Hunter`, `Field Cook`, `Herbalist`. *(`Scout` and `Tinker` are immediately available on the Ashenford Granary recruit board for `10 Provisions` each).*
- **Starter Pack (`Backpack 4×2`):** `1 Dry Rations`, `1 Clean Waterskin`, `1 Field Bandage`, `1 Pickaxe` *(4 empty slots open for loot)*.
- **Starter Currency:** `15 Silver`, `4 Provisions`.
- **Organic 3-Minute Flow:** Adjacent north trail glows (`Click tile or WASD to march`); guaranteed War Salvage/hunt & light Zone 1 encounter along the first stretch.

### 1.3 Cinematic 4-Panel Prologue (Max 1 Sharp Sentence/Panel)
Click anywhere or press `Space` to advance; `[Skip]` always visible.
1. *"Eighteen years ago, the war ended—the crowns rebuilt their grand cities and left border villages to fend for themselves."*
2. *"Forgotten by the realm, Ashenford survived solely on the surrounding woodland."*
3. *"Now, rusted alchemy engines from the old battlefield bleed poison into the soil, twisting beast and root alike."*
4. *"Three expeditions marched in and never returned; tonight, Ashenford places its last ledger in your hands, Quartermaster."*

---

## 2. Crew System: 6 Specialists (Permanent Max 4 per Expedition)

- **Composition:** 100% free (duplicates allowed; permanent 4-slot party size).
- **Resource Separation (Overworld vs Combat):**
  1. **HP** (Red).
  2. **Sustenance** (Amber — `Max 100`). At `0`: `-10 HP` per map/night step & blocks natural Stamina recovery.
  3. **Stamina** (Green — `Max 100` — **Overworld ONLY**; `110` Wall Lv.1; `115` Wall Lv.2). At `0`, crew enters combat **`Exhausted`** (`-25% DMG, -1 Move`).
  4. **Valor Points (`Max 6` shared party pool — Combat ONLY):** Basic attacks cost `0 VP`; Signature skills cost `1 VP`; Tactical skills cost `2 VP`. Refills to `6/6` at Camp or Ashenford + `+1 VP` on specific skills/kills.
- **Locked Primary Specialist Names & Mixamo Rigs:**
  - `Torin` (**Vanguard** — `torin_paladin.glb`, Frontline Tank)
  - `Rowan` (**Hunter** — `rowan_erika.glb`, Ranged Marksman)
  - `Pip` (**Scout** — `pip_heraklios.glb`, Skirmisher / Flanker)
  - `Bramwell` (**Field Cook** — `bramwell_brute.glb`, Fire Bruiser)
  - `Tamsin` (**Tinker** — `tamsin_dreyar.glb`, Trap / Debuff Bruiser)
  - `Oona` (**Herbalist** — `oona_arissa.glb`, Healer / Cleanser)
- **Duplicate/Replacement Recruit Name Pool:** `["Caleb", "Fenna", "Orin", "Brynn", "Hal", "Mylo", "Doren", "Vesper"]` *(guarantees two crew members never share the same name in the Night Roster or HUD)*.

### 2.1 Specialist Blueprint (3 Combat Skills Each + Overworld / Camp Passives)

| Specialist | Rig (`Mixamo`) | Base Stats (HP/ATK/DEF/Move) | `0 VP` Basic | `1 VP` Signature | `2 VP` Tactical | Map & Camp Passive |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| **Vanguard** *(Torin)* | `Paladin` | `115 / 12 / 9 / 4` | **Shield Cleave:** Strike + engage target. | **Bulwark & Reins:** Taunt nearby foes 2r, `-40%` DMG taken, `+1 VP` on block. | **Bastion Slam:** Line pushback + `Stunned` 1r on Engaged foe. | **Caravan Muscle:** Mud Cart Stam `11 → 8`; Mule panic immunity; Camp Fortify `-8%` Ambush. |
| **Hunter** *(Rowan)* | `Erika Archer` | `78 / 16 / 4 / 4` | **Piercing Shot:** Long-range `5`-tile shot. | **Vital Harvest:** `1.35×` shot (`+40%` vs `Marked`), kill `+1 VP` & rare drop. | **Pinning Volley:** `3×3` AoE arrow rain (`-2 Move` 1r). | **Butcher's Eye:** `+1` Clean Meat / bonus Monster Part; Camp Set Snare. |
| **Scout** *(Pip)* | `Heraklios` | `74 / 13 / 4 / 6` | **Quick Slash:** Strike + disengage step (`No AoO`). | **Expose Weakness:** `Marked` (`+35%` DMG taken, 2r) & cancels Orange `Enemy Tell`. | **Shadow Flank:** Leap behind foe (`Flank +30%` guaranteed) + `Bleed`. | **Pathfinder:** `+10m` sight radius, Roots `1.5 / 1.0`, Camp `-35%` Noise. |
| **Field Cook** *(Bramwell)* | `Brute` | `92 / 14 / 6 / 4` | **Heavy Cleaver:** Strike adjacent foe (`+1 VP` vs Burning). | **Pitch-Oil Toss:** Splash `Burn` 2r (`1.5×` vs spore) on `2×2` tiles. | **Boil-Over Charge:** High-impact knockback + party `+15% Crit` 2r. | **Torchbearer & Hot Rations:** Cuts Spore Blight `25% → 6%`; instant Camp `+55 Sust, +18 HP` (`+28` Cart). |
| **Tinker** *(Tamsin)* | `Dreyar` | `84 / 12 / 7 / 4` | **Wrench Bash:** `-3 DEF` 2r (refresh). | **Shrapnel Trap:** Arm `1`-tile mine (cancels mover + `Stunned` 1r). | **Alchemical Bomb:** `3×3` AoE armor shred (`-4 DEF`) + `Burn`. | **Salvager & Field Repair:** `+1` Crystal/Timber; `50%` save Pickaxe; Camp `+35%` Wheel or `+2` Dur. |
| **Herbalist** *(Oona)* | `Arissa` | `66 / 9 / 3 / 5` | **Blight Lancet:** Strike (`+1r` extends DoT). | **Field Triage:** Heal `+32 HP` (allied target, range 4), cures `Blighted`. | **Purifying Mist:** `3×3` allied heal `+22 HP`, cleanse all DoTs, `+1 VP`. | **Forager & Brew:** `+1` Herbs, `50%` save Filter Kettle; Camp Brew Antidote/Tonic & halt `Blighted` tick. |

### 2.2 Fast Leveling Curve (Max Lv.5)
- **XP Thresholds:** `Lv.2 (60 XP)` → `Lv.3 (140 XP)` → `Lv.4 (260 XP)` → `Lv.5 (420 XP)`.
- **Stat Growth per Level:** `+10% Max HP`, `+1 ATK`, `+1 DEF`.
- **Recruit Catch-Up:** New recruits join at `Math.max(1, highestRosterLevel - 1)`.
- **Lv.3 & Lv.5 Skill Upgrades:** Unlock enhanced multipliers, extra VP generation, wider AoE, and `-DEF`/`+Crit` bonuses on each specialist's 3 skills.

---

## 3. 3D Tactical Grid Combat (`12 × 9` Tiles, `2m × 2m` Each)

- **Battlefield:** `12 × 9` tactical arena (`24m × 18m`, procedural obstacles matching Z1–Z3 biome terrain).
- **Alternating Free-Pick Turn Order (`Ally ↔ Enemy`):** Player picks ANY ready crew member next (displayed on temporary Battle Turn Ribbon).
- **Engagement & Attack of Opportunity (`AoO`):** Moving adjacent to an enemy engages them; stepping away triggers a free `AoO` strike unless using `Disengage` or Scout passive.
- **Flank / Backstab (`+30% DMG`):** Attacking from an engaged enemy's flank or rear deals `+30% DMG`.
- **Orange `1-Turn Enemy Tell` Zones:** Heavy/AoE monster & boss skills project glowing orange ground telegraph tiles on Round `N` that detonate at start of Round `N+1` (counterable via step-out, pushback, stun, or Scout *Expose Weakness*).
- **Locked Damage Formula:** `Damage = Math.max(2, Math.round(ATK * SkillMult - DEF * 0.6))` *(+`30%` Flank/Backstab; `1.5×` Crit; `1.5×` Burn tick vs spore)*.
- **Quartermaster Commands:** `[Q] Use Supply` (1-round cooldown) & `[B] Drop Bait` (`100%` flee vs squads; `1`-turn stun/distract vs Bosses/Pursuers).
- **Status Effects (Capped 3 Rounds):** `Blighted` (`-6 HP/r, -40% heal`), `Burn` (`-6 HP/r, -9 vs spore`), `Marked` (`+35% DMG taken`), `Exhausted` (`-25% DMG, -1 Move`), `Stunned` / `Bleed` / `Panicked`.

---

## 4. Grid Inventory, Transport & Spatial Contagion

- **Grid Dimensions Locked as `Cols × Rows`:** **Backpack `4×2` (8)** | **Pack Mule `5×3` (15, `90 Silver`)** | **Expedition Cart `6×4` (24, `220 Silver`, supports `110 Silver` bottom-right `2×2` Lead-Lined Partition)**.
- **Spatial Contagion:**
  - **Raw Blight Crystal (`1×1`):** Spoils adjacent Food/Water every Camp Night.
  - **Blight Core (`2×2`):** Every **`90m`** traveled AND every **Camp Night**, spoils adjacent Food/Water & degrades adjacent Tools (`-1 Dur`). Insulated inside the Cart's `2×2` Lead-Lined Partition or buffered with non-food/non-tool items.
- **Waterskin Refreshed:** Lasts **`140m`** (`-35%` overworld Stamina cost, min `1`).
- **Equipment (4 Tiers) & 8 Curated Lost War-Relics:** Preserved identically from v2.1 (Worn / Iron / Blight-Forged + 4 Field Relics + 4 Grand Relics).

---

## 5. `640m × 960m` Wartales Overworld, Chunk Streaming & Roster

### 5.1 Contoured Valley Layout (`1m = 1 Three.js Unit`, `80m` Vista Skirt)
- **Playable Bounds & Vista Skirt:** `640m × 960m` playable (`x ∈ [0, 640]`, `z ∈ [0, 960]`), surrounded seamlessly by an **`80m`** Endless Horizon Vista Skirt (`800m × 1120m` total mesh) fading smoothly into zone atmospheric mist.
- **Chunk Streaming & Optimization:** Terrain partitioned into **`80m × 80m`** chunks streamed active within **`175m`** of camera; `4m` A* navigation grid (`160 × 240`); `320 × 480` Day-Aware 3-Tier Fog-of-War texture; camera-following `55m` 3D Grass pool (`1` draw call); diorama camera zoom **`25m–85m`**; `baseSpeed = 3.5 m/s` (`1.15×` road = `4.0 m/s`).
- **March-Driven Day/Night Clock (`1 day = 8 real minutes`):** Time advances **ONLY while the party is moving outside Ashenford** (auto-pauses when stationary, inside Ashenford, or in modals); Day 1 begins at **`08:30` (Morning)**. **Night (`20:00–05:59`)** spawns aggressive **Night Stalker** ambush packs (`Maynard` / `Drake` / `Wolf`) with cold moonlit contrast.
- **Reworked Ashenford Fortress (`x: 275..365, z: 840..904`, `90m × 64m`):** Closed 4-sided fortified bastion (`y = 0.8m`) with `14–16` full-roofed houses on an organic `cobblestone_floor_001` plaza, realistic collapsed Upgrade Slots, livestock pen (`Cow`/`Horse`), animated villagers & guards, and `0/0` drain. North Gate `(320, 840)`; Day 1 Start `(320, 828)`.
- **Zone Progression & Sinuous `14–28m` Mountain Ridges (`z ≈ 560` & `z ≈ 280`):**
  - **Zone 1 — *The Mossy Fringe* (`z: 560..840`):** Clumped pines/autumn groves & `aerial_grass_rock`, River 1 (`z ≈ 700`, `3` arched bridges).
  - **Chokepoint 1 (`z ≈ 560`, *Bridge of Thorns*):** Only pass carved through sinuous Z1/Z2 mountain spine; guarded by **The Mire-Tusk Sovereign** (`boss_maw.glb`, `220 HP`, drops Field Relic + `-12%` Creep).
  - **Zone 2 — *The Spore Mire* (`z: 280..560`):** Muddy mire (`mud_road`), twisted trees, spore vents, River 2 (`z ≈ 420`, `3` arched bridges).
  - **Chokepoint 2 (`z ≈ 280`, *Ash-Gate Crossing*):** Twin-tower iron-alchemical mountain pass; guarded by **The Cinder-Bound Warlord** (`boss_warrok.glb`, `300 HP`, drops Grand Relic + Crystal + `-12%` Creep).
  - **Zone 3 — *The Ash Scar* (`z: 24..280`):** Scorched ash (`burned_ash`), dead trees, **Boss Crater** at **`(320, 64)`** guarded by **The Leaking Colossus** (`boss_mutant.glb`, `420 HP`, drops `2×2 Blight Core` + Grand Relic).
- **12+ Branching POIs:** `4` Major Lore/Expedition Trails, `2` Waystations (`z ≈ 610`, `z ≈ 330`), `7` War Salvage Caches, and Wild Groves.

| Terrain Region | Continuous Cost (`Stam / Sust` per `20m`, base `3.5 m/s`) | Rules & Interactions |
| :--- | :---: | :--- |
| **Ashenford Fortress** | `0 / 0` | Pre-revealed `90m × 64m` fortified bastion (`x: 275..365, z: 840..904`). Zero drain; full Village Upgrade slots. |
| **Main Dirt Road** | `2.0 / 1.0` (`1.15×` speed = `4.0 m/s`) | Winding `~350m` S-curve highway & POI spurs linking North Gate, Waystations, POIs, Chokepoints, and Boss Crater. |
| **Forest / Bridge / Salvage** | `3.0 / 1.5` (`1.0×` speed) | Clumped Poly Haven terrain + `3D` grass ring, wooden bridges, Salvage caches, Wild Groves. |
| **Narrow Roots** | `2.4 / 1.2` (`0.9×` speed) | **Backpack ONLY.** With Scout: `1.5 / 1.0` per `20m`. |
| **Mire / Mud** | `6.0 / 2.8` (`0.70×` speed) | Boggy hollows. Cart pays `9.5 Stam` (`7.0` w/ Vanguard) & `-3.5 Wheel Integrity / 20m`. |
| **Spore Fog** | `4.5 / 2.0` (`0.9×` speed) | Every `25m`: `25%` `Blighted` roll (`6%` w/ Cook) & Mule `-15 Calmness` (`0` w/ Vanguard). |
| **River (Non-Bridge)** | **Impassable** | Carved riverbed below `WATER_LEVEL = -0.35m` (`Beer-Lambert` flowing water). Filter Kettle refills at banks/bridges. |

### 5.2 Mixed-Squad Enemy Roster (`3–5` Foes per Encounter) & 3 Bosses
- **8 Mixed-Squad Monsters + Wildlife:**
  - *Tier 1 (Z1 + Night):* `Wolf` (`Animals/Wolf.glb`), **Risen Deserter** (`mob_romero.glb`), **Blighted Thrall** (`mob_zombiegirl.glb`), plus `mob_drake.glb` (**Mire Stalker**).
  - *Tier 2 (Z2):* **Spore-Host** (`mob_parasite.glb`), **Bog Hulker** (`mob_maynard.glb`), **Rot-Mail Guard** (`mob_brady.glb`).
  - *Tier 3 (Z3 + Pursuers):* **Bone Phalanx** (`mob_skeletonzombie.glb`), **Ash-Engine Brute** (`mob_warzombie.glb`).
- **3 Named Bosses (Each Accompanied by `1–2` Squad Escorts):**
  1. **The Mire-Tusk Sovereign** (`boss_maw.glb`) — Chokepoint 1 (`z ≈ 560`).
  2. **The Cinder-Bound Warlord** (`boss_warrok.glb`) — Chokepoint 2 (`z ≈ 280`).
  3. **The Leaking Colossus** (`boss_mutant.glb`) — Boss Crater (`(320, 64)`).

### 5.3 The Homeward March (Climax Rules)
- Triggered upon loading `2×2 Blight Core` at Boss Crater: banner `THE HOMEWARD MARCH — THE BLIGHT PURSUES!`.
- Waystation fast-travel disabled (`0%` Ambush safety remains), `2` guaranteed Ash-Scar pursuer squads intercepting Z3→Z2 & Z2→Z1 borders, anti-rage-quit persistence intact.

---

## 6. Single-Screen Camp System (Strict Resolution Order)
Unchanged from v2.1 (`Max 2 Camp Duties`, `4h/8h/12h` Night Roster watches, `Balanced / High Alert / Full Sleep` presets, Waystations `0%` Ambush, strict 4-step `CampResolver`).

---

## 7. Ashenford Village Economy, Ruins & Anti-Softlock
- **Blight Creep (`0% → 100%`):** Base **`+2.0%/day`** → **`+1.2%/day`** (Wall Lv.1) → **`+0.6%/day`** & `-20%` pushback (Wall Lv.2); `-12%` immediately per Gatekeeper defeated.
- **4 Upgradeable Facilities & Living NPCs (`Quaternius_Modular_NPC`):** Blacksmith (*Garrick*), Apothecary (*Maren*), Wainwright & Stables (*Alden*), Ashenford Wall (*Captain Serra*).
- **§7.4 Party Wipe & Anti-Softlock:** Equipped Gear & War-Relics auto-recovered, permanent facility/boss state, free Lv.1 volunteers below 4 crew, emergency rations if Prov < 2.

---

## 8. Narrative, Horror & Atmosphere Addendum (Gate 3.x Targets)
- **3 Seeded Lost Expeditions:** Visual vignettes across Z1–Z3 (abandoned wagon, scorched camp, cracked core rig) staffed by frozen `death`-posed Mixamo guards (`guard_castle.glb`) and reactive crew dialogue clues.
- **Biome Atmospheric Identity:** Distinct horizon fog colors, floating ash/spore particle drifts, and per-zone music (`bgm_village`, `bgm_explore_z1`, `bgm_mire_z23`, `bgm_ash_z3`, `bgm_battle`).
- **Crew Personality Matrix & Banter (`Proximity Clues` at `25–35m`):** 2-line reactive call-and-response exchanges when nearing Bosses, Lost Expeditions, or Chokepoints.
- **Diegetic Dread:** Torchlight flicker near threat, ambient sound drop (`< 25m`), Web Audio heartbeat + low-pass filter muffle, instanced wheel/bootprint decals on damp mud/ash.
- **6–8 Grimdark Moral Dilemma Cards & 3-Slide Epilogue:** Choice events on the road + bittersweet post-victory Epilogue with Journey Stats and Sequel Hook.

---

## 9. Mini HUD & Viewport Discipline (`>90%` Playable Canvas)
- **Collapsible Companions Strip (Top-Left):** Compact crew cards using existing `sheet_1` portraits (`36×36px`) + crisp HP/Sust/Stam bars.
- **Slim Status Pill (Top-Center):** Zone / Clock (`Day/Night`) / Day Counter / Blight Creep / Silver / Prov / Mute / Transport (`[T]`).
- **Compact Action Dock (Bottom-Right):** `[I]` Pack, `[C]` Camp, `[M]` Map, `[Space]` Act.
- **Contextual Battle UI:** Alternating Turn Order ribbon, Valor Point (`0–6`) pips, and 3-skill bar appear **ONLY** during `12 × 9` Battle Mode.
