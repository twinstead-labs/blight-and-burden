# BLIGHT & BURDEN — Master Game Design Document (DESIGN FREEZE v3.3 — 3–4h Tactical Expedition Edition)

- **Title:** `Blight & Burden`
- **Target Jam:** OpenGame Game Jam #1 (`opengame.io/jam`) — Deadline: **18 Dec 2026 23:59 PT (19 Dec 14:59 WIB)**
- **Primary Genre Track:** `Strategy` (Cross-submit Chroma Awards: *Puzzle & Strategy*, deadline 7 Jan 2027)
- **Campaign Target:** **3–4 hours** (`~22–26` tactical fights across `14–20` in-game days)
- **Platform:** Desktop Browser (Mouse + Keyboard, responsive resize, 100% offline first-frame)
- **Engine:** Three.js + TypeScript + Vite (3D Low-Poly Diorama Overworld + `12 × 9` Tactical Grid Combat + Dark Strategy Core, `dist/` `40–90 MB` / `<= 150 MB` cap, 60 FPS)
- **In-Game Language:** English

---

## 1. Premise, World & Narrative

### 1.1 Setting & Timeline (7-Year Post-War Canon)
- **Era:** Classical Kingdom + Lost Alchemy War-Craft (swords, shields, bows/crossbows, armor, lanterns, wooden carts, alchemical siege engines — **strictly NO modern firearms**).
- **Timeline (7 Years Post-War):** Seven years ago, the great war ended in stalemate when the **Enemy Kingdom (beyond the Northern Frontier mountains)** unleashed a final alchemical blight weapon at the northern front (*Boss Crater*). Both kingdoms bankrupted themselves; the **Allied Capital of Valenhold (to the Southwest)** withdrew regular troops and severed the southwest supply highway (`Capital Road (Cut Off)`).
- **Ashenford Garrison-Town (`x: 350..450, z: 980..1048`):** A forgotten border military garrison-town guarding the northern military road between the Frontier and the Capital—explaining why the *Blacksmith*, *Apothecary*, and *Stables* fell into ruin and why the garrison intentionally demolished the *Broken Bridge* (`(510, 920)`) 7 years ago to halt the first blight surge. Now the blight is creeping south again toward the Capital with no relief coming.
- **Player Role:** **Quartermaster** (off-field commander managing crew, supplies, pack grid, routes, and watches — does not occupy a combat slot).
- **Win Condition:** Slay **The Leaking Colossus** (`Mutant`) at Boss Crater `(x:535, z:105)`, load the **`2×2` Blight Core** into the grid, and survive **The Homeward March** back to **Ashenford North Gate `(x:400, z:980)`**.
- **Defeat Condition:** Village **Blight Creep** reaches **100%**. *(Party wipe is NOT game over; see §7.4).*

### 1.2 Day 1 Starting State (Immediate 30-Second Onboarding)
- **Start Position:** Immediately outside Ashenford North Gate at world coordinates **`(x:400, z:968)`**.
- **Starter Party (4 Crew, Lv.1):** `Vanguard`, `Hunter`, `Field Cook`, `Herbalist`. *(`Scout` and `Tinker` are immediately available on the Ashenford Granary recruit board for `10 Provisions` each).*
- **Starter Pack (`Backpack 4×2`):** `1 Dry Rations`, `1 Clean Waterskin`, `1 Field Bandage`, `1 Pickaxe` *(4 empty slots open for loot)*.
- **Starter Currency:** `15 Silver`, `4 Provisions`.
- **Organic 3-Minute Flow:** Adjacent north trail leads toward *Broken Bridge* (`(510, 920)` — demolished 7 years ago) with *Ruined Watchtower* (`(505, 882)`) visible across the bluff, turning explorers west across *West Bridge* (`(190, 810)`).

### 1.3 Cinematic 4-Panel Prologue (Max 1 Sharp Sentence/Panel)
Click anywhere or press `Space` to advance; `[Skip]` always visible.
1. *"Seven years ago, the Enemy Kingdom unleashed a final alchemical blight at the northern front, bankrupting both crowns."*
2. *"Valenhold, the Allied Capital, pulled back its legions and severed the southwest highway, leaving border garrison Ashenford to hold alone."*
3. *"The garrison blew the northern bridge to buy peace—now the sealed craters leak south again, twisting beast and root."*
4. *"Three expeditions marched past the gate and never returned; tonight, Ashenford places its last ledger in your hands, Quartermaster."*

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
| **Vanguard** *(Torin)* | `Paladin` | `115 / 11 / 9 / 4` | **Shield Bash:** `1.0×` + Engage *(Lv.5: `-20% ATK` 1r)*. | **Iron Bulwark:** Taunt `r=2`, `-45%` DMG (`-55%` Lv.3), `+1 VP` when hit Engaged. | **Sundering Cleave:** 3-tile front orange arc `1.2×` + push `1` + cancels Tell. | **Caravan Muscle:** Mud Cart Stam `11 → 8`; Mule panic immunity; Camp Fortify `-8%` Ambush. |
| **Hunter** *(Rowan)* | `Erika Archer` | `75 / 16 / 4 / 5` | **Bodkin Shot:** `r=2–5`, `1.0×` (`-25%` Engaged; Lv.3 `+15% Crit`). | **Heartseeker:** `r=2–6`, `1.4×`, `+40%` vs Marked/Engaged (`+65%` Lv.5); kill `+1 VP`. | **Pinning Volley:** `2×2` AoE `r=2–5`, `0.9×` + `-2 Move` 1r. | **Butcher's Eye:** `+1` Clean Meat / bonus Monster Part; Camp Set Snare. |
| **Scout** *(Pip)* | `Heraklios` | `75 / 13 / 4 / 6` | **Twin Dirks:** `1.0×` + free disengage *(Lv.5 `+1 VP` killing Marked)*. | **Mark Prey:** `r=1–2`, `0.85×` + `Marked 2r` + cancels Tell *(Lv.3 `-2 Move`)*. | **Shadowstep:** Dash `3` behind + `1.45×` auto-Flank. | **Pathfinder:** `+10m` sight radius, Roots `1.5 / 1.0`, Camp `-35%` Noise. |
| **Field Cook** *(Bramwell)* | `Brute` | `95 / 13 / 6 / 4` | **Cleaver Hew:** `1.0×` + Engage. | **Hearth Brew:** 3-tile scalding ember arc `r=1–2`, `0.9×` + `Burn 2r` *(Lv.3 `1.1×` + `Burn 3r`; Lv.5 `3×2` area)*. | **Bonebreaker:** Allies `r=2` `+15% Crit`, `+1 Move`, clear `Exhausted` 2r. | **Torchbearer & Hot Rations:** Cuts Spore Blight `25% → 6%`; instant Camp `+55 Sust, +18 HP` (`+28` Cart). |
| **Tinker** *(Tamsin)* | `Dreyar` | `85 / 12 / 7 / 4` | **Sapper's Maul:** `1.0×`, `-3 DEF 2r` *(Lv.5 `-5 DEF`)*. | **Iron Snare:** Spiked snare `r=1–2` `2r`, `1.4×` (`+40%` Lv.3) + `Stun 1r` + halts move. | **Powder Keg:** `r=1–2`, `1.35×` ignoring `50% DEF` + strips DEF buffs. | **Salvager & Field Repair:** `+1` Crystal/Timber; `50%` save Pickaxe; Camp `+35%` Wheel or `+2` Dur. |
| **Herbalist** *(Oona)* | `Arissa` | `68 / 8 / 4 / 5` | **Bitterthorn:** `r=1–4`, `0.9×`, extends `Burn`/`Blighted` `+1r` (max 3r). | **Field Poultice:** `r=1–3`, heal `+32 HP` (`+44 HP` Lv.3; Lv.5 `+14 HP` adj), cures `Blighted`/`Bleed`. | **Purging Censer:** `3×3` AoE `r=1–3`; allies `+18 HP` & `Blight Immune 2r`, enemies `Blighted 2r`. | **Forager & Brew:** `+1` Herbs, `50%` save Filter Kettle; Camp Brew Antidote/Tonic & halt `Blighted` tick. |

### 2.2 `Lv.1–8` Leveling Curve & Milestones (`3,100` Cumulative XP)
- **EXP Required per Level:** `Lv.1→2 (100)` · `Lv.2→3 (180)` · `Lv.3→4 (280)` · `Lv.4→5 (400)` · `Lv.5→6 (540)` · `Lv.6→7 (700)` · `Lv.7→8 (900)`.
- **Zone Progression:** Z1 `Lv.1→3` (**Gatekeeper 1 `Maw` Rec. Lv.3**) → Z2 `Lv.3→6` (**Gatekeeper 2 `Warrok` Rec. Lv.6**) → Z3 `Lv.6→8` (**Final Boss `Mutant` Rec. Lv.8**).
- **Stat Growth per Level (`2–8`):** `+10% Base Max HP`, `+1 ATK`, `+1 DEF` (healing the HP delta).
- **Milestones:** `Lv.2 Field Hardened` (`+5% Crit` & `-15%` personal Overworld Stam burn) · `Lv.3 Skill Upgrade I` · `Lv.4 Blight Veteran` (`+15% DMG` vs Bosses & Night Stalkers, extra `+10% Base Max HP`) · `Lv.5 Skill Upgrade II` · `Lv.6 Tactical Edge` (`+1 VP` capped at `6` & `+1 Move` Round 1) · `Lv.7 Iron Will` (immune to `Exhausted` Round 1, extra `+10% Base Max HP`) · `Lv.8 Grand Mastery` (`+15% DMG` & `+10% Crit` on all skills).
- **XP Split & Risk Tiers:** Living active crew earn `100%` Battle XP (`50%` downed). Off-Road Veteran (`4–5` mobs, `+15%` stats) = `1.25× XP + bonus Salvage`; Night Stalker (`+20%` stats) = `1.35× XP + 2× Silver`; Anti-Low-Zone (`avgLv >= zoneRec + 3`) = `0.5× XP`. POI looting grants `+25–40 XP`.

---

## 3. 3D Tactical Grid Combat (`12 × 9` Tiles, `2m × 2m` Each)

- **Battlefield:** `12 × 9` tactical arena (`24m × 18m`, procedural obstacles matching Z1–Z3 biome terrain).
- **Alternating Free-Pick Turn Order (`Ally ↔ Enemy`):** Player picks ANY ready crew member next (displayed on temporary Battle Turn Ribbon).
- **Engagement & Attack of Opportunity (`AoO`):** Moving adjacent to an enemy engages them; stepping away triggers a free `AoO` strike unless using `Disengage` or Scout passive.
- **Flank / Backstab (`+30% DMG`):** Attacking from an engaged enemy's flank or rear deals `+30% DMG`.
- **Orange `1-Turn Enemy Tell` Zones:** Heavy/AoE monster & boss skills project glowing orange ground telegraph tiles on Round `N` that detonate at start of Round `N+1` (counterable via step-out, pushback, stun, or Scout *Mark Prey*).
- **Locked Damage Formula:** `Damage = Math.max(2, Math.round(ATK * SkillMult - DEF * 0.6))` *(+`30%` Flank/Backstab; `1.5×` Crit; `1.5×` Burn tick vs spore)*.
- **Quartermaster Commands:** `[Q] Use Supply` (1-round cooldown) & `[B] Drop Bait` (`100%` flee vs squads; `1`-turn stun/distract vs Bosses/Pursuers).
- **Status Effects (Capped 3 Rounds):** `Blighted` (`-6 HP/r, -40% heal`), `Burn` (`-6 HP/r, -9 vs spore`), `Marked` (`+35% DMG taken`), `Exhausted` (`-25% DMG, -1 Move`), `Stunned` / `Bleed` / `Panicked`.

---

## 4. Grid Inventory, Transport & Spatial Contagion

- **Grid Dimensions Locked as `Cols × Rows`:** **Backpack `4×2` (8)** | **Pack Mule `5×3` (15, `90 Silver`)** | **Expedition Cart `6×4` (24, `220 Silver`, supports `110 Silver` bottom-right `2×2` Lead-Lined Partition)**.
- **Spatial Contagion:**
  - **Raw Blight Crystal (`1×1`):** Spoils adjacent Food/Water every Camp Night.
  - **Blight Core (`2×2`):** Every **`110m`** traveled AND every **Camp Night**, spoils adjacent Food/Water & degrades adjacent Tools (`-1 Dur`). Insulated inside the Cart's `2×2` Lead-Lined Partition or buffered with non-food/non-tool items.
- **Waterskin Refreshed:** Lasts **`180m`** (`-35%` overworld Stamina cost, min `1`).
- **Equipment (4 Tiers) & 8 Curated Lost War-Relics:** Preserved identically from v2.1 (Worn / Iron / Blight-Forged + 4 Field Relics + 4 Grand Relics).

---

## 5. `800m × 1120m` Diorama Overworld, Macro-Chunks & Blueprint Topology

### 5.1 Contoured Valley Layout (`1m = 1 Three.js Unit`, `80m` Vista Skirt)
- **Playable Bounds & Vista Skirt:** `800m × 1120m` playable (`x ∈ [0, 800]`, `z ∈ [0, 1120]`), surrounded seamlessly by an **`80m`** Endless Horizon Vista Skirt (`960m × 1280m` total mesh) fading smoothly into zone atmospheric mist.
- **Macro-Chunk Streaming & 1K Optimization:** Terrain partitioned into **`100m × 100m`** chunks + static **`200m × 200m`** nature macro-chunks (`frustumCulled = false`, zero popping); `4m` A* navigation grid (`200 × 280`); `400 × 560` Day-Aware Fog-of-War texture (`96%` unexplored opacity); `55m` camera-following 3D Grass pool (`1` draw call); diorama zoom **`25m–85m`**; `baseSpeed = 6.8 m/s` (`1.18×` road = `8.0 m/s`), **`[Shift]` Forced March Sprint** (`1.35×` speed at `1.5×` Stamina burn).
- **March-Driven Day/Night Clock (`1 day = 8 real minutes`):** Time advances **ONLY while the party is moving outside Ashenford** (auto-pauses when stationary, inside Ashenford, or in modals); Day 1 begins at **`08:30` (Morning)**. **Night (`20:00–05:59`)** spawns aggressive **Night Stalker** ambush packs (`Maynard` / `Drake` / `Wolf`) with readable silver-blue moonlight and a `~16m` warm lantern pool.
- **Ashenford Garrison-Town (`x: 350..450, z: 980..1048`, `100m × 68m`):** Closed 4-sided fortified military garrison (`y = 0.8m`) with `15` clustered full-roofed houses (bright-neutral roof tints) on winding normal-mapped `cobblestone_floor_001` lanes, 4 thematic facility areas (*Blacksmith*, *Apothecary*, *Wainwright & Stables*, *Wall & Watch*) with zero-draw-call projected DOM badges in town, `Horse`/`Donkey` livestock pen, animated villagers & guards, and `0/0` drain. North Gate `(400, 980)`; Day 1 Start `(400, 968)`.
- **Southwest Story Trail — `Capital Road (Cut Off)`:** Weathered road branching SW toward `(42, 920)` ending at a rockslide + stakes barricade, wrecked cart, and roadside signpost (*"← Valenhold · 140 Leagues (Cut Off)"* near `(215, 936)`).
- **Zone Progression & Off-Center Mountain Passes:**
  - **Zone 1 — *The Mossy Fringe* (`z: 660..980`):** Open `30–40m` firing clearance around Ashenford into dense `130–160`-tree pines/autumn broadleaf woodland; **Diagonal River 1** (`(0,720) → (190,810) → (510,920) → (700,1120)`); **Broken Bridge** (`(510, 920)`, demolished 7 years ago); **Ruined Watchtower** (`(505, 882)` peeking into `42m` daylight vision across the north bluff); **West Bridge** (`(190, 810)`, `10m`-wide intact diagonal crossing); **Overgrown Supply Convoy** (`(195, 700)`); **Waystation 1** (`(520, 750)`).
  - **Chokepoint 1 (`(670, 660)`):** Narrow rocky mountain canyon pass in the East-Right sector (zero artificial barricades/arches); guarded by **The Mire-Tusk Sovereign** (`boss_maw.glb`, `380 HP / 25 ATK / 9 DEF`, `13m` auto-engage radius, drops Field Relic + `-12%` Creep).
  - **Zone 2 — *The Spore Mire* (`z: 360..660`):** Muddy mire (`mud_road`), twisted trees, spore vents; **Diagonal River 2** (`(800,380) → (485,470) → (280,540) → (0,610)`); dry **Sunken Alchemy Outpost** (`(450, 555)`); **Z2 Intact Bridge** (`(485, 470)`); **Waystation 2** (`(350, 430)`).
  - **Chokepoint 2 (`(140, 360)`):** Narrow western mountain pass; guarded by **The Cinder-Bound Warlord** (`boss_warrok.glb`, `680 HP / 35 ATK / 14 DEF`, `13m` auto-engage radius, drops Grand Relic + Crystal + `-12%` Creep).
  - **Zone 3 — *The Ash Scar* (`z: 30..360`):** Scorched ash (`burned_ash`), dead trees, **Shattered Siege Battery** (`(260, 200)`), and **Boss Crater** at **`(535, 105)`** beneath the Northern Frontier mountains guarded by **The Leaking Colossus** (`boss_mutant.glb`, `420 HP`, drops `2×2 Blight Core` + Grand Relic).
- **12+ Branching POIs:** `4` Major Lore/Expedition Trails, `2` Waystations (`(520, 750)`, `(350, 430)`), `7` War Salvage Caches, and Wild Groves.

| Terrain Region | Continuous Cost (`Stam / Sust` per `20m`, base `6.8 m/s`) | Rules & Interactions |
| :--- | :---: | :--- |
| **Ashenford Garrison-Town** | `0 / 0` | Pre-revealed `100m × 68m` fortified garrison (`x: 350..450, z: 980..1048`). Zero drain; full Upgrade slots. |
| **Main Dirt Road** | `1.6 / 0.8` (`1.18×` speed = `8.0 m/s`) | Winding highway & POI spurs linking North Gate, Capital Road, Bridges, Waystations, Chokepoints, and Boss Crater. |
| **Forest / Bridge / Salvage** | `2.4 / 1.2` (`1.0×` speed = `6.8 m/s`) | 1K Poly Haven normal-mapped terrain + lush 3D grass ring, `10m`-wide diagonal bridges, Salvage caches, Wild Groves. |
| **Narrow Roots** | `2.0 / 1.0` (`0.9×` speed) | **Backpack ONLY.** With Scout: `1.2 / 0.8` per `20m`. |
| **Mire / Mud** | `5.0 / 2.3` (`0.70×` speed = `4.8 m/s`) | Boggy hollows. Cart pays `8.0 Stam` (`5.8` w/ Vanguard) & `-3.0 Wheel Integrity / 20m`. |
| **Spore Fog** | `3.8 / 1.7` (`0.9×` speed) | Every `25m`: `25%` `Blighted` roll (`6%` w/ Cook) & Mule `-15 Calmness` (`0` w/ Vanguard). |
| **River (Non-Bridge)** | **Impassable** | Carved riverbed below `WATER_LEVEL = -0.35m` (`Beer-Lambert` `#0e2c36` flowing water). Filter Kettle refills at banks/bridges. |

### 5.2 Rescaled Mixed-Squad Enemy Roster (`3–5` Foes), Gatekeepers & Random Spawner
- **8 Rescaled Monsters (4 AI Archetypes — `Bruiser / Flanker / Hexer / Commander`):**
  - *Tier 1 (Z1 + Night, `45–65 XP` base):* `Wolf` (`34/10/2/6`, `14 XP`), `Zombiegirl` (`36/12/2/6`, `16 XP`), `Romero` (`52/11/4/3`, `18 XP`).
  - *Tier 2 (Z2, `90–125 XP` base):* `Parasite` (`64/15/4/4`, `24 XP`), `Maynard` (`58/17/4/6`, `26 XP`), `Brady` (`56/16/4/4`, `28 XP`), `Drake` (`105/19/7/3`, `34 XP`).
  - *Tier 3 (Z3, `150–195 XP` base):* `Skeletonzombie` (`92/22/7/5`, `42 XP`), `Warzombie` (`125/24/11/4`, `52 XP`).
- **3 Named Bosses (Accompanied by 5-Foe Squads, Passives, Enrage & Level-Gap Suppression):**
  1. **The Mire-Tusk Sovereign** (`boss_maw.glb`, `380/25/9/4`, `Rec. Lv.3`, `180 XP`) + `2× Romero` + `2× Wolf` (`5` foes) — Chokepoint 1 `(670, 660)`. Passives: **Thick Hide** (`-20%` incoming DMG unless `Flank` or `Marked`) & **Enrage `< 50% HP`** (`+15% ATK`). Drops `Broken Field Relic` + `2 War Salvage` + `45s` + `-12%` Creep.
  2. **The Cinder-Bound Warlord** (`boss_warrok.glb`, `680/35/14/4`, `Rec. Lv.6`, `320 XP`) + `2× Warzombie` + `Brady` + `Drake` (`5` foes) — Chokepoint 2 `(140, 360)`. Passives: **Iron Wall** (`-20%` incoming DMG unless `Marked`) & **Enrage `< 50% HP`** (`+15% ATK`). Drops `Broken Grand Relic` + `Raw Blight Crystal` + `75s` + `-12%` Creep.
  3. **The Leaking Colossus** (`boss_mutant.glb`, `Rec. Lv.8`) — Boss Crater `(535, 105)` (unlocked in Gate 4.3).
  - **Level-Gap Suppression:** Allies fighting a Gatekeeper Boss while `bossRecommendedLevel - unit.level >= 2` deal `-35% DMG` (`GLANCING!`) and take `+30% DMG`.
- **Fixed Blight Lairs (`2–3` per Zone) & Random Spawner (`MonsterSpawner`):** `7` fixed off-road Blight Lairs (`1.4× XP`, `+20–35 Silver`, `2× War Salvage`, persisted via `clearedLairIds[]`), strictly outside `38m` Waystations, Ashenford `z < 940`, `>= 18m` off Main Dirt Road, and `22m` off bridges/canyons/POIs. Roaming squads preserve `>= 48m` spacing, Dawn `06:00` slot refills, and `20:00` Night Stalker spawns.

### 5.3 The Homeward March (Climax Rules)
- Triggered upon loading `2×2 Blight Core` at Boss Crater: banner `THE HOMEWARD MARCH — THE BLIGHT PURSUES!`.
- Waystation fast-travel disabled (`0%` Ambush safety remains), `2` guaranteed Ash-Scar pursuer squads intercepting Z3→Z2 & Z2→Z1 borders, anti-rage-quit persistence intact.

---

## 6. Single-Screen Camp System (`[C]`, Gate 3.3)
- **Context Routing:** Pressing `[C]` inside Ashenford opens `VillageModal`; in Wilderness or within `24m` of a Waystation opens `CampModal`.
- **Ambush Risk %:** `0%` inside Waystation Sanctuaries (`Free Warmth`); Wilderness starts at `35%` (Z1) / `45%` (Z2) / `55%` (Z3), cut by `-15%` with `Pitch Torch` and `-20%` per Watcher (`-25%` for `Rowan`/`Pip`), clamped `0%..80%`.
- **Ration Tiers (Canonical `provisions`):**
  - `No Rations (0p)`: `-10% HP`, `Sustenance` drops to `20%`, `Stamina = 0` (`Exhausted` next battle).
  - `Standard Rations (2p, or 1p w/ Bramwell)`: `100%` Sustenance, `+45%` HP (`+65%` Waystation), `100%` Stamina, `VP → 6/6`.
  - `Hearty Meal (4p, or 3p w/ Bramwell)`: `100%` Sustenance/HP/Stamina, `VP → 6/6`, grants single-battle **`Well-Fed`** (`+10% Max HP & +1 Move` for next combat; cleared immediately when combat ends).
- **Crew Roles:** `Rest`, `Keep Watch`, `Tend Wounds` (`Oona` grants `+20%` bonus HP healing to other crew & cures `Blighted`/`Bleed`), `Field Cook / Tinker` (`Bramwell` cuts ration cost `-1p`, min `1p`; `Tamsin` repairs `+35%` Cart Wheel or converts `1× War Salvage → 1× Field Bandage`).
- **Wilderness Ambush Resolution Order:** Supplies deduct ONCE on clicking `Rest Until Dawn (06:00)`; ambush combat (`surprised: watcherCount === 0`) resolves recovery & Dawn `06:00` ONLY on Victory (Defeat or `[B] Bait` retreat clears `pendingCampRecovery`).

---

## 7. Ashenford Village Economy, Ruins & Anti-Softlock (Gate 3.3)
- **Blight Creep (`0% → 100%`):** Base **`+4.5%/day`** → Wall Lv.1 **`+3.5%/day`** (`-5%` immediate) → Wall Lv.2 **`+2.5%/day`** (`-10%` immediate, `+10m` Z1 Day vision); `-12%` immediately per Gatekeeper defeated.
- **4 Upgradeable Facilities & Living NPCs (`villageLevels` persisted dynamically):**
  - **Blacksmith (*Garrick*):** Lv.1 (`30s + 2 War Salvage` → `+2 ATK / +1 DEF`, unlocks `Torch 6s`); Lv.2 (`65s + 4 War Salvage` → `+4 ATK / +3 DEF`). Always buys `War Salvage (+12s)`, `Broken Field Relic (+45s)`, `Broken Grand Relic (+80s)`.
  - **Apothecary (*Maren*):** Lv.1 (`25s + 2 War Salvage` → Medical Shop `Bandage 12s`, `Antidote 18s` & `Garrison Rest` heals `100% HP + Cures Blighted`); Lv.2 (`55s + 3 War Salvage` → `-20%` Medical Shop prices, `+10% Max HP`).
  - **Stables & Provisioner (*Alden*):** Provisioner always open at Lv.0 (`Provisions 10s`, `Clean Waterskin 8s`); Lv.1 (`40s + 1 War Salvage` → Pack Mule `5×3`, `48 kg`); Lv.2 (`90s + 3 War Salvage` → Expedition Cart `6×4`, `95 kg`).
  - **Wall & Watch (*Capt. Serra*):** Lv.1 (`35s + 2 War Salvage`); Lv.2 (`75s + 4 War Salvage`).
- **Anti-Lost-Silver Rule:** Shop purchases check active `GridInventory` capacity strictly before deducting Silver; full grids abort safely without overflowing or losing Silver.
- **§7.4 Party Wipe & Anti-Softlock:** Clicking `Respawn at Ashenford Gate` revives crew at `35% HP`, deducts `-10% Silver`, adds `+4%` Blight Creep (clamped `0..100%`), clears `pendingCampRecovery`, and returns Torin cleanly to Ashenford North Gate.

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

---

## 9. Gate 4.1A Systems Sync (Camp Overhaul, `[M]` World Map & 3-Tier Audio Bus)
- **Strict 3-Tier Web Audio Bus:** Tier 1 per-track relative mix gains -> Tier 2 category buses (`ambienceBus 1.05`, `footstepBus 1.05`, `combatMusicBus`, `combatSfxBus` -> `dreadFilter`) -> Tier 3 single `masterBus`. Single-instance loop source cleanup (`stop()`/`disconnect()`), ramp-safe `cancelScheduledValues` + `setValueAtTime` + `linearRampToValueAtTime`, and combat SFX decoding deferred until after the first interactive frame renders.
- **Overworld Camp (`+8h` / `+4h`, Honest Shifts & Half-Time Ambush):**
  - Wilderness supports `Full Camp (+8h)` (`0p` starvation penalty, `2p` Standard, `4p` Hearty) and `Short Rest (+4h)` (`0p` partial rest with zero HP/Exhausted penalty, `1p` Quick Rations `+50%` Sust, `+3 VP`, `-15%` ambush, half HP recovery). Bramwell Field Cook reduces costs `-1p` floored at `>= 1p`.
  - Daily Blight Creep (`+4.5%/day` base) and Dawn `MonsterSpawner` refill fire **only when the rest window crosses `06:00` Dawn**.
  - Wilderness Ambush (`55% / 65% / 75%` base, `-30%` standard Watch, `-40%` Rowan/Pip Watch, `-20%` Pitch Torch, `-15%` Short Rest, clamped `0..85%`) runs a `2.2s` Campfire Progress Overlay, advances half duration pre-combat, and advances the remaining half + recovery **only on Victory**.
- **Interactive `[M]` Tactical World Map & Haven Fast-Travel:** Parchment/iron command-table `<canvas>` (`800×1120m`) synced live with Fog-of-War (`discoveredHavens[]` initialized to `['ashenford']`, auto-discovering Waystations within `30m`), click-to-march waypoint projection on explored terrain, unexplored/impassable click guard, and discovered Haven Fast-Travel (Gatekeeper-enforced, proportional time with Dawn-crossing check, `75%` road Stam/Sust cost).

---

## 10. Gate 4.1B Systems Sync (Specialist Recruitment & 5–6 Crew Scaling)
- **Pip (*Frontier Scout*, Zone 1 — `(501.5, 874.0)` beside *Ruined Watchtower*):** `pip_heraklios.glb` + `./assets/portraits/scout.png`. Costs **`1× Provisions` + `15s`** — or **free (`0s`, `0p`)** if `poi_watchtower` is in `lootedPois`. Joins at `Math.max(1, Math.floor(partyAvgLevel))` with `Lookout (-40% Ambush Risk)` Camp role and a `2×2` personal pouch.
- **Tamsin (*Siege Sapper*, Zone 2 — `(444.0, 546.5)` beside *Sunken Alchemy Outpost*):** `tamsin_dreyar.glb` + `./assets/portraits/tinker.png`. Costs **`2× War Salvage` + `25s`** — or **`1× War Salvage` (`0s`)** if `poi_outpost` is in `lootedPois`. Joins at `Math.max(3, Math.floor(partyAvgLevel))` with `Tinker (+35% Wheel / 1× War Salvage → Field Bandage)` Camp role and a `2×2` personal pouch.
- **Full 5–6 Crew Scaling (`1280×720` Safe):**
  - Overworld breadcrumb caravan scales dynamically (`4`, `5`, or `6` Mixamo followers + dynamic donkey/cart spacing).
  - HUD `CREW` strip, `InventoryDrawer` (`3×2` pouch row), `CampModal` (`3×2` compact `720p`-safe grid with flat `2p/4p` Full & `1p` Short ration costs unchanged), `WorldMapModal` (brass star markers until recruited), `CombatEngine` (`Rows 6–7` unobstructed deployment), `CombatHud` (`3×2` Victory/Defeat cards), and `SaveManager` (`recruitedIds[]` backward-compatible persistence) all scale seamlessly.

---

## 11. Gate 4.1C Systems Sync (Combat Feel Overhaul & `5:7` Parchment Map)
- **Tactical Melee Positioning (`BACKSTAB / PINCER / SURROUNDED`) — Zero Ranged Flank:** Ranged shots NEVER receive melee flanking; melee strikes evaluate rear **`BACKSTAB (+25%)`**, opposite-side **`PINCER (+25%)`**, and adjacent **`SURROUNDED (+15% / +30%)`** (combined cap **`+40%`**), negating Boss `Thick Hide`.
- **1/Round `FREE STRIKE!` & `OVERWATCH`:** Replaces `"AoO!"`; moving away from an adjacent non-Stunned enemy provokes a Free Strike only while `hasReaction || isOverwatching` (and not using `Twin Dirks` / `Shadowstep`), immediately consuming both flags (`1` Free Strike max per enemy per round). Enemies holding position without attacking enter `OVERWATCH`.
- **1-Row 12-Token Combat HUD, Pure-Engine Async Hit-Sync & Universal Hit-React:** Top single-row horizontal Turn-Order ribbon (`12` tokens with clickable mini portraits), streamlined bottom dock, `displayedHp` impact-frame hold during enemy animation playback, universal procedural hit-react (`0.25m` recoil, `120ms` emissive flash, shake, particles), low interior cover props (`<= 1.2m`), free `W/A/S/D` + RMB camera (`[Q]` strictly Supply, `[Z]` recenter, `[Tab]` cycle), and rebalanced combat audio (`+12%` music, `-20%` SFX).
- **`5:7` Weathered Parchment `[M]` World Map & Production QA Guard:** Tight `5:7` aspect cartography with misty ink-sketch Fog-of-War, feathered color terrain, brass Compass Rose, calibrated click projection, lowercase `Inter` `.bb-unit-s`, and `Ctrl+Shift+Alt+F6/F7/F8/F9` production hotkey guard.

---

## 12. Gate 4.2B Systems Sync (North Boss Crater Final Boss & Blight Core Extraction)
- **The Hollowed Progenitor (`boss_mutant.glb`, North Boss Crater `(535, 105)`):**
  - Recommended Lv.7 (`920 HP / 38 ATK / 14 DEF / 4 MOVE`, `baseXp: 520`), escorted by `1× Spore Parasite`, `1× Mire Drake`, `2× Ash-Forged Guard`.
  - **2-Phase AI (`< 50% HP` Phase Shift):** Phase I (`100%–50% HP`) alternates heavy cleave (`1.15×` + adjacent `0.75×`) and `Miasma Rupture` (`3×3` Orange Tell, `1.55×`, `Blighted` 2r); Phase II (`< 50% HP`) fires once on weapon impact with `+20% ATK`, `Core Vulnerable` (`+15%` incoming Crit chance), empowered cleave (`1.25×`), and `Cataclysmic Pulse` (Cross-pattern AoE radius 2, `1.75×`, `Blighted` 2r, push `1`).
  - **Tell Interruption:** `Mark Prey` or `Iron Snare` cancelling a Boss Tell applies `Marked` (2r) and emits `TELL INTERRUPTED!`.
- **Blight Core Extraction & Radiation Hazard:**
  - Defeating `The Hollowed Progenitor` awards `120s`, `-15%` Village Blight Creep (clamped `0..100%`), `Broken Grand Relic` (`Sovereign Standard`), and `2×2 Sealed Blight Core` placed by priority: (1) `Lead-Lined Containment Bay` (relocating Cargo items if needed) → (2) open `2×2` Cargo → (3) safe Overflow.
  - Carrying the core outside Ashenford without `Lead-Lined Partition` inflicts `+2%/hr` Village Blight Creep & `-2 HP/hr` crew radiation damage (floored at `1 HP`); sets HUD return indicator & pulses Ashenford's Return Objective Beacon on `[M]`.

---

## 13. Gate 4.3A Systems Sync (`15×11` Biome-Aware Arena, Audio Bus Restoration, `boss_mutant` Fix & Slim Combat Dock)
- **Tactical Arena Expansion (`15×11` Grid — Unchanged Crew `MV`):** Expanded tactical combat grid (`COMBAT_COLS = 15, COMBAT_ROWS = 11`) while preserving all crew `MV` stats (`4/5/6`); deploys allies across `Row 7–8`, Transport on `Row 9`, enemies across `Row 2–3` (`4–5` tile opening gap), and low cover obstacles inside `Row 4–6`, with initial camera pulled back to `dist = 39` (`W/A/S/D` & `20–50m` zoom).
- **Biome-Aware Combat Staging:** `DioramaScene.enterCombat()` passes live `CombatBiomeContext` (`zone`, `nearRiver`, `onRoad`, `nearRuins`, `timeOfDay`) driving riverbank water strips, dirt roads, broken ruins, Zone 3 dark-ash rock tinting, and brighter volcanic lighting.
- **Full 12-Token `TURN ORDER`, Slim `~78–84px` Dock & Zero-404 Art Slots:** Displays all living units (`<= 12`) in 1 single horizontal row (dimming acted units to `0.45` with `✓`, crimson-gold crowned Boss frame), `src/data/combatArtSlots.ts` (9 enemy + 18 skill slots, initially `null` for 0 HTTP 404s), compact `~78–84px` dock with hover tooltips & bottom-left FPS counter, dark-brass scrollbars, and `AudioManager.getAudioDebugState()` capture-phase unlock & resume restoration.

---

## 14. Gate 4.3B Finale Systems Sync (`Homeward March`, `100%` Creep Loss & Dynamic Epilogue)
- **`Homeward March` Return Pursuit (`carryingBlightCore && !campaignCompleted`):**
  - `[M]` Haven Fast-Travel is strictly sealed (`"Carrying the Blight Core — Fast-Travel sealed! March south to Ashenford."`); click-to-march waypoint routing on explored terrain remains enabled.
  - Top-center HUD shifts to `HOMEWARD MARCH · Deliver Core to Ashenford (Xm)` (amber-crimson pulse when unshielded).
  - Spawns 3 southward Blight Pursuit intercept squads (`pursuit_z3_ridge`, `pursuit_z2_mire`, `pursuit_z1_approach`), marked on `[M]` Cartography; breaking each squad awards `-5%` Village Blight Creep (clamped `0..100%`), `2× War Salvage`, and `Silver`.
- **`100%` Blight Creep Campaign Loss (`ASHENFORD HAS FALLEN`):**
  - Reaching `blightCreep >= 100` prior to Core delivery opens the Campaign Loss modal (`sfx_defeat.mp3`) with expedition stats and an anti-loop `canLoadSafeCheckpoint()` guard disabling `LOAD LAST SAVE` unless a valid checkpoint exists below `100%` Creep.
- **Dynamic Multi-Tier Epilogue (`EpilogueSystem.ts`, `EpilogueModal.ts`, `combatArtSlots.ts`):**
  - Delivering the `2×2 Blight Core` at Ashenford Gate removes `blight_core`, sets `campaignCompleted = true` (halting daily Blight Creep for post-victory `CONTINUE ROAMING`), plays `sfx_victory.mp3`, saves cleanly, and opens the `1280×720`-safe Dynamic Epilogue:
    - **`DAWN OVER ASHENFORD` (Golden Ending):** `blightCreep < 40`, `Lead-Lined Partition` installed, `>= 2` village facilities rebuilt, and `>= 5` crew recruited.
    - **`THE HARD-WON BASTION` (Standard Victory):** `blightCreep < 75`.
    - **`ASHES AT THE GATE` (Pyrrhic Victory):** `blightCreep >= 75`.
  - Includes dynamic 3-paragraph story chronicle (Containment, Crew Legacy w/ Pip & Tamsin, Ashenford Facility Levels) and zero-404 `epilogueBannerArt` registry hooks (`dawn`, `bastion`, `ashes`, `fallen`, `activeUrl: null`) for Gate 5.2 banner illustrations.




