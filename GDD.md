# BLIGHT & BURDEN — Master Game Design Document (DESIGN FREEZE v2.1)

- **Title:** `Blight & Burden`
- **Target Jam:** OpenGame Game Jam #1 (`opengame.io/jam`) — Deadline: **18 Dec 2026 23:59 PT (19 Dec 14:59 WIB)**
- **Primary Genre Track:** `Strategy` (Cross-submit Chroma Awards: *Puzzle & Strategy*, deadline 7 Jan 2027)
- **Platform:** Desktop Browser (Mouse + Keyboard, responsive resize, 100% offline first-frame)
- **Engine:** Three.js + TypeScript + Vite (3D Miniature Diorama Overworld + Turn-Based Strategy Core, target `8–14 MB`, 60 FPS)
- **In-Game Language:** English

---

## 1. Premise, World & Narrative

### 1.1 Setting & Timeline
- **Era:** Classical Kingdom + Lost Alchemy War-Craft (swords, shields, bows/crossbows, armor, lanterns, wooden carts, alchemical siege engines — **strictly NO modern firearms**).
- **Timeline:** **18 years** after the Great War ended in a fragile truce. The crowns rebuilt grand cities and forgot border villages like **Ashenford**. Over 18 years, abandoned alchemical war-engines corroded and began leaking toxic blight into the forest, twisting wildlife and creeping toward Ashenford.
- **Player Role:** **Quartermaster** (off-field commander managing crew, supplies, pack grid, routes, and watches — does not occupy a combat slot).
- **Win Condition:** Slay **The Leaking Colossus** at Boss Crater `(x:130, z:32)`, load the **`2×2` Blight Core** into the grid, and survive **The Homeward March** back to **Ashenford North Gate `(x:130, z:322)`**.
- **Defeat Condition:** Village **Blight Creep** reaches **100%**. *(Party wipe is NOT game over; see §7.4).*

### 1.2 Day 1 Starting State (Immediate 30-Second Onboarding)
- **Start Position:** Immediately outside Ashenford North Gate at world coordinates **`(x:130, z:314)`**.
- **Starter Party (4 Crew, Lv.1):** `Vanguard`, `Hunter`, `Field Cook`, `Herbalist`. *(`Scout` and `Tinker` are immediately available on the Ashenford Granary recruit board for `10 Provisions` each).*
- **Starter Pack (`Backpack 4×2`):** `1 Dry Rations`, `1 Clean Waterskin`, `1 Field Bandage`, `1 Pickaxe` *(4 empty slots open for loot)*.
- **Starter Currency:** `15 Silver`, `4 Provisions`.
- **Organic 3-Minute Flow:** Adjacent north tile glows (`Click tile or WASD to march`); guaranteed 1 War Salvage/hunt tile and 1 light Zone 1 encounter within 2 steps.

### 1.3 Cinematic 4-Panel Prologue (Max 1 Sharp Sentence/Panel)
Click anywhere or press `Space` to advance; `[Skip]` always visible.
1. *"Eighteen years ago, the war ended—the crowns rebuilt their grand cities and left border villages to fend for themselves."*
2. *"Forgotten by the realm, Ashenford survived solely on the surrounding woodland."*
3. *"Now, rusted alchemy engines from the old battlefield bleed poison into the soil, twisting beast and root alike."*
4. *"Three expeditions marched in and never returned; tonight, Ashenford places its last ledger in your hands, Quartermaster."*

---

## 2. Crew System: 6 Specialists (Permanent Max 4 per Expedition)

- **Composition:** 100% free (duplicates allowed; permanent 4-slot party size).
- **3 Status Bars ONLY (No Morale):**
  1. **HP** (Red).
  2. **Sustenance** (Amber — `Max 100`). At `0`: `-10 HP` per map step/night & blocks natural Stamina recovery.
  3. **Stamina** (Green — `Max 100`; `110` Wall Lv.1; `115` Wall Lv.2). At `0`: applies `Exhausted` (`-30% ATK`, `-3 SPD`).
- **3 Position Tags:** `Melee` (Front `100%` / Back `-40%` DMG), `Ranged/Support` (Back `100%` / Front `-25%` DMG), `Flexible` (`100%` both rows).
- **Locked Primary Specialist Names:** `Torin` (Vanguard), `Rowan` (Hunter), `Pip` (Scout), `Bramwell` (Field Cook), `Tamsin` (Tinker), `Oona` (Herbalist).
- **Duplicate/Replacement Recruit Name Pool:** `["Caleb", "Fenna", "Orin", "Brynn", "Hal", "Mylo", "Doren", "Vesper"]` *(guarantees two crew members never share the same name in the Night Roster or HUD)*.

### 2.1 Specialist Blueprint

| Specialist | Tag | Base Stats (HP/ATK/DEF/SPD) | Basic Attack (0 Stam, 1.0×) | Combat Skill (8–12 Stam) | Map & Logistics Passive | Camp Duty (1 Unique) |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| **Vanguard** *(Tier S)* | `Melee` | `110 / 10 / 9 / 5` | **Cleave:** Heavy single-target strike. | **Bulwark & Reins** (`10 Stam`): Taunt 2r (**redirects ALL enemy single-target attacks including `⚔️ Back` and `🐴/🛞 Transport` to Vanguard**), `-40%` DMG taken, `+35` Mule Calmness. | **Caravan Muscle:** Cart Mud cost `2× → 1.25×`; prevents Mule panic in Spore Fog. | **Fortify:** `-8%` Ambush chance + `+2 DEF` to Front Row if ambushed. |
| **Hunter** *(Tier A)* | `Ranged/Support` | `75 / 16 / 4 / 8` | **Piercing Shot:** Hits any enemy row. | **Vital Harvest** (`10 Stam`, `1.35×`): `+40%` DMG vs `Marked`; kill guarantees rare Monster Part drop. | **Butcher's Eye:** `+1` Clean Meat on hunt tiles & `+1` bonus Monster Part after combat. | **Set Snare:** `50%` chance to gain `1 Clean Meat` if night has no Ambush. |
| **Scout** *(Tier A)* | `Flexible` | `70 / 12 / 4 / 10` | **Quick Slash:** Optional free row-swap after attacking. | **Expose Weakness** (`8 Stam`, `0.8×`): Inflicts `Marked` (`+35%` DMG taken, 2r) & cancels `⚠️ Heavy Charge`. | **Pathfinder:** `+1` Fog-of-War radius, peeks adjacent danger icons, Narrow Roots `6 → 4 Stam`. | **Conceal Camp:** Cuts total camp `Noise` by `-35%` & party acts first on Ambush. |
| **Field Cook** *(Tier B)* | `Flexible` | `85 / 10 / 6 / 6` | **Iron Ladle / Ember Toss:** Strike front/mid foe. | **Pitch-Oil Flare** (`11 Stam`, `0.85×` to 2 foes): Inflicts `Burn` (2r, `+50%` vs spore), party `+15% Crit` (2r) + orange glow flash. | **Torchbearer:** Cuts Spore Fog `Blighted` proc chance `40% → 10%` for entire party. | **Hot Rations:** Consumes `1 Clean Meat` **immediately in Camp** to apply `+55 Sust, +18 HP` all (`+28 HP` w/ Cart, `+15% Noise`) — **does NOT add an item to grid**. |
| **Tinker** *(Tier B)* | `Melee` | `80 / 11 / 7 / 5` | **Wrench Bash:** `-3 DEF` (2r, non-stacking / refresh only). | **Shrapnel Trap** (`12 Stam`, `1.4×`): Active **2 rounds or until triggered**. Detonates **BEFORE** an enemy attack hits Back Row or Transport, **canceling that attack**, dealing `1.4×` DMG + `Stunned` 1r. | **Salvager & Miner:** `+1` yield on Crystal/Timber tiles & `50%` chance to save Pickaxe durability. *(All crews may mine w/ Pickaxe).* | **Field Repair:** Restores `+35%` Cart Wheel Integrity OR `+2` Durability to 1 tool. |
| **Herbalist** *(Tier C)* | `Ranged/Support` | `60 / 6 / 3 / 7` | **Blight Lancet:** If target has `Burn` or `Blighted`, extends duration `+1r` (cap 3r). | **Field Triage** (`10 Stam`): Heals `+30 HP` (1 ally), cures `Blighted`, clears 1 `Strain`. | **Forager & Purifier:** `+1` Wild Herbs on flora tiles & `50%` chance to save Filter Kettle durability. | **Brew & Tend:** Crafts `1 Wild Herbs` → `1 Antidote` or `1 Tonic` *(blocked if grid full & no stackable slot)* & halts overnight `Blighted` tick. |

### 2.2 Fast Leveling Curve (Max Lv.5 — No Extra Action Buttons)
- **XP Thresholds:** `Lv.2 (60 XP)` → `Lv.3 (140 XP)` → `Lv.4 (260 XP)` → `Lv.5 (420 XP)`. *(Combat: `25–50 XP`; Landmark/Harvest: `10–15 XP`).*
- **Stat Growth per Level:** `+10% Max HP`, `+1 ATK`, `+1 DEF`.
- **Recruit Catch-Up:** New recruits join at `Math.max(1, highestRosterLevel - 1)`.
- **12 Passive/Skill Upgrades (Lv.3 & Lv.5):**
  - **Vanguard:** Lv.3 Bulwark DMG cut `40% → 55%` | Lv.5 Cleave inflicts `-20% ATK` (1r).
  - **Hunter:** Lv.3 Piercing Shot `+15% Crit` | Lv.5 Vital Harvest Marked bonus `40% → 65%`.
  - **Scout:** Lv.3 Expose Weakness also applies `-2 SPD` | Lv.5 Quick Slash `+30% DMG` vs `Marked` & restores `+5 Stamina` on hit.
  - **Field Cook:** Lv.3 Hot Rations grants extra `+10 HP` | Lv.5 Pitch-Oil Flare hits **all enemies**.
  - **Tinker:** Lv.3 Shrapnel Trap `+40% DMG` | Lv.5 Wrench Bash `-5 DEF` (non-stacking).
  - **Herbalist:** Lv.3 Field Triage heals `+42 HP` | Lv.5 Field Triage also heals `+15 HP` to all other allies.

---

## 3. Tactical 2-Row Combat System (30–60s/Battle)

- **Formation:** Front Row (`1–4`), Back Row (`1–4`), Transport Slot behind Back Row.
  - **Exposed Line:** Empty Front Row strips melee protection from Back Row and exposes Transport directly to melee foes.
  - **Row Swap:** Costs 1 turn (`[3] Swap Row`), except Scout's free post-attack swap.
- **Locked Damage Formula:** `Damage = Math.max(2, Math.round(ATK * SkillMult - DEF * 0.6))` *(Crit: `1.5×`; Spore weakness to Burn: `1.5×` DoT tick)*.
- **Turn Order:** Sorted by `SPD`.
- **Enemy Intent Icons:** `⚔️ Front` | `⚔️ Back` | `🐴/🛞 Target Transport` | `🔀 Drag/Shove` | `⚠️ Heavy Charge` (cancelable by Scout).
- **Quartermaster Commands (2 Separate HUD Buttons):**
  - **`[Q] Use Supply` (1-Round Cooldown — usable R1, R3, R5…):** Use 1 Medicine/Tonic from grid without spending a crew turn.
  - **`[B] Drop Bait` (Always Active):** Discard 1 Food item from grid. Guarantees `100%` safe flee vs regular enemies; vs **Boss / Homeward March pursuers**, distracts them for 1 full turn (no free flee).
- **Battle Fatigue:** Normal Combat **Round 4+** (`-5 Stam`/crew/round); Boss & Homeward March Pursuers **Round 6+** (`-5 Stam`/crew/round).
- **5 Status Effects (DoT Duration Capped at 3 Rounds):** `Blighted` (`-6 HP/r`, `-40%` heal), `Burn` (`-6 HP/r`, `-9 HP` vs spore), `Marked` (`+35%` DMG taken, 2r), `Exhausted` (`0 Stam`: `-30% ATK, -3 SPD`), `Stunned` / `Panicked` (Mule at `0 Calmness` drops 1 random item; recoverable only if battle won).

---

## 4. Grid Inventory, Transport & Spatial Contagion

- **Grid Dimensions Locked as `Cols × Rows` (Landscape Orientation):**
  - **Backpack:** **`4×2`** (`8` slots)
  - **Pack Mule:** **`5×3`** (`15` slots)
  - **Expedition Cart:** **`6×4`** (`24` slots)
- **Interaction:** Click-to-Pick & Click-to-Place swap (NO Tetris rotation; Right-Click Quick Use for Rations/Waterskin). All regular items = `1×1`; **Blight Core = `2×2`**.

### 4.1 Transport Tiers

| Transport | Grid (`Cols×Rows`) | Cost | Movement & Terrain | Noise & Combat Risk | Special Trait |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **Backpack** | `4×2` (8) | Free | `1×` Stam. **Only transport allowed on Narrow Roots.** | `0%` Noise. **Untargetable** in combat. | Zero upkeep. |
| **Pack Mule** | `5×3` (15) | `90 Silver` *(Stables Lv.1)* | `1×` Stam (no Narrow Roots). | `+10%` Noise. **Calmness (0–100)**: `0` = Panicked (drops 1 item). | Needs `1 Mule Fodder`/Camp (`-35 Calmness` if unfed). |
| **Expedition Cart** | `6×4` (24) | `220 Silver` *(Stables Lv.2)* | Mud `2×` (`1.25×` w/ Vanguard). | `+25%` Noise. **Wheel Integrity (0–100)**: `<50%` = 2× move cost; `0%` = immobilized until repaired or **Dump Load** *(permanently discard 2 non-Core item slots from Cart → emergency `+25% Wheel Integrity`)*. | Built-in Field Stove (`+10 HP` on Hot Rations); supports **Lead-Lined Partition** (`110 Silver` → **bottom-right `2×2` zone on Cart is immune & blocks contagion**, fitting `2×2 Blight Core` directly for 100% isolation or shielding 4 items). |

### 4.2 Spatial Contagion (4 Orthogonal Neighbors: Up/Down/Left/Right)
- **Raw Blight Crystal (`1×1`, stack 1):** Every Camp Night, adjacent Food/Water becomes `Spoiled` (`0 HP` + `Blighted` if eaten).
- **Blight Core (`2×2`, stack 1):** Every **40m** traveled AND every **Camp Night**, adjacent Food/Water becomes `Spoiled` and adjacent Tools lose `-1 Durability`.
- **Counterplay:** Buffer with non-food/non-tool items (`Monster Parts`, `Timber`, `Bandages`, `[Broken] War-Relics`, empty slots) OR place inside the Cart's bottom-right **`2×2` Lead-Lined Partition**.

### 4.3 Item & Tool Catalog

| Category | Item | Stack | Cost (Buy/Sell) | Effect |
| :--- | :--- | :---: | :---: | :--- |
| **Food (Party)** | Dry Rations | 2 | `2 Prov` / — | `+30 Sust, +5 HP` all crew. `0%` Noise. |
| **Food (Party)** | Clean Meat / Greens | 2 | — / `+4 Prov` | Raw: `+20 Sust`. Camp Cook *Hot Rations*: instant `+55 Sust, +18 HP` (`+28` Cart), `+15% Noise`. |
| **Water (Party)** | Clean Waterskin | 2 | `12 Silver` *(24 at ≥50% Creep)* | Map/Camp only: `+25 Sust` all crew + **`Refreshed`** (`-35%` map Stamina cost, min `1`, for next `60m`). |
| **Fodder** | Mule Fodder | 3 | `8 Silver` / `3` | Feeds Pack Mule for 1 Camp Night. |
| **Medicine (1 Crew)** | Field Bandage | 2 | `18 Silver` / `7` | `+28 HP`. *(+25% w/ Apothecary Lv.2).* |
| **Medicine (1 Crew)** | Herbal Antidote | 2 | `22 Silver` / `9` | Cures `Blighted` + `+10 HP`. |
| **Medicine (1 Crew)** | Bitterleaf Tonic | 2 | `25 Silver` / `10` | `+45 Stamina` + `Strain`. 2nd use before sleep = **`Tonic Sickness`** (`-15 HP`, `-25%` accuracy). |
| **Material** | Wild Herbs | 3 | — / `8 Silver` | Herbalist Camp *Brew & Tend* → `1 Antidote` or `1 Tonic`. |
| **Tool** | Pickaxe / Hatchet | 1 (4 Dur) | `25 Silver` | Harvests `Clean Timber` & `Raw Blight Crystal`. |
| **Tool** | Filter Kettle | 1 (4 Dur) | `30 Silver` | Refills `1 Clean Waterskin` free at River tiles (1×/tile/day). |
| **Tool** | Repair Kit | 1 (2 Dur) | `30 Silver` | Restores `+40 Wheel Integrity` OR `+2 Durability` to 1 tool. |
| **Loot** | Monster Parts (Z1/Z2/Z3) | 2 | — / `20 / 35 / 55 Silver` | Sold to Village Trader. Contagion-safe buffer. |
| **Loot** | Clean Timber | 2 | — / `12 Silver` | Village Ruins upgrades & Waystations. Contagion-safe buffer. |
| **Loot** | Raw Blight Crystal | 1 | — / `75 Silver` | Tier 2 Gear, Grand Relic restore, Waystation 2. **Spreads contagion.** |
| **Loot** | `[Broken]` Field Relic | 1 | — / **`35 Silver`** | Unusable in field; restore at Blacksmith Lv.1 (`45 Silver`). Contagion-safe buffer. |
| **Loot** | `[Broken]` Grand Relic | 1 | — / **`60 Silver`** | Unusable in field; restore at Blacksmith Lv.2 (`75 Silver + 1 Crystal`). Contagion-safe buffer. |

### 4.4 Equipment (4 Tiers) & 8 Curated Lost War-Relics
2 slots per crew (**Weapon**, **Armor**):
- **Tier 0 — Worn:** Starting gear.
- **Tier 1 — Iron (`Blacksmith Lv.1`, `45 Silver`):** Weapon `+3 ATK` | Armor `+18 Max HP, +2 DEF`.
- **Tier 2 — Blight-Forged (`Blacksmith Lv.2`, `90 Silver + 1 Crystal`):** Weapon `+6 ATK` | Armor `+35 Max HP, +4 DEF, 30%` Blight resist.
- **Tier Relic — 8 Uncraftable Lost War-Relics:**
  - *4 Field Relics (Z1–Z2 drops, Restore at Blacksmith Lv.1 for `45 Silver`):*
    1. **Sapper's Breaching Maul** *(Weapon — `Melee`)*: `+4 ATK`, ignores `30%` enemy DEF.
    2. **Borderland Crossbow** *(Weapon — `Ranged/Support`)*: `+4 ATK`, `+10% Crit`, ignores Front-Row `-25%` penalty.
    3. **Alchemist's Censer** *(Weapon — `Flexible`)*: `+4 ATK`, `30%` chance on Basic Attack to inflict `Burn` (2r).
    4. **Outrider's Brigandine** *(Armor — Universal)*: `+22 Max HP, +2 DEF, +2 SPD`.
  - *4 Grand Relics (Z2–Z3/Boss drops, Restore at Blacksmith Lv.2 for `75 Silver + 1 Crystal`):*
    5. **Sunfire Halberd** *(Weapon — Universal)*: `+7 ATK`, `+25% DMG` vs `Burn` or `Blighted` foes.
    6. **Vanguard's Siege Plate** *(Armor — Universal)*: `+45 Max HP, +5 DEF`, **immune to `Drag/Shove`**.
    7. **Warden's Lead-Lined Coat** *(Armor — Universal)*: `+35 Max HP, +4 DEF`, **immune to `Blighted`**.
    8. **Quartermaster's Bandolier** *(Armor — Universal)*: `+30 Max HP, +3 DEF`, wearer's Skill costs `-3 Stamina`.

---

## 5. 3D Miniature Diorama Overworld (`260m × 380m`) & The Homeward March

### 5.1 Contoured Valley Layout (`1m = 1 Three.js Unit`, `80m` Endless Vista Skirt)
- **Playable Bounds & Vista Skirt:** `260m × 380m` (`x ∈ [0, 260]`, `z ∈ [0, 380]`), surrounded seamlessly by an **`80m`** non-playable Endless Horizon Vista Skirt (`420m × 540m` total mesh) dissolving into twilight mist.
- **Expanded Ashenford Fortress (`x: 102..158, z: 322..364`, `56m × 42m`):** Closed 4-sided walled plateau (`y = 0.6m`) with 4 corner towers, cobblestone courtyard wings, livestock pen, and zero drain. Open North Gate at **`(x:130, z:322)`**; Day 1 starts at **`(x:130, z:314)`** (`15 Silver, 4 Prov`).
- **Zone Progression & Mandatory Chokepoint Gatekeepers (`z ≈ 222` & `z ≈ 118`):** Steep impassable canyon ridges divide zones, leaving ONLY 1 fortified chokepoint pass (`~10m` wide) per border sealed by a barricade until its Gatekeeper falls:
  - **Zone 1 — *The Mossy Fringe* (`z: 222..322`):** Tier 1 packs (Lv.1–2), **River 1** (`~z = 272`, `3` Arched Bridges), **Waystation 1** near `(130, 234)`, `2` Z1 POIs (*Ruined Watchtower* & *Overgrown Supply Convoy*).
  - **Chokepoint 1 (`z ≈ 222`, *The Bridge of Thorns*):** Thorny barricade guarded by **The Mire-Tusk Matriarch** (`165 HP`, drops Field Relic + `-12%` Creep).
  - **Zone 2 — *The Spore Mire* (`z: 118..222`):** Tier 2 packs (Lv.3–4), **River 2** (`~z = 170`, `3` Arched Bridges), **Waystation 2** near `(130, 130)`, Z2 POI (*Sunken Alchemy Outpost*).
  - **Chokepoint 2 (`z ≈ 118`, *The Ash-Gate Crossing*):** Iron barricade guarded by **The Cinder-Bound Warden** (`240 HP`, drops Grand Relic + Crystal + `-12%` Creep).
  - **Zone 3 — *The Ash Scar* (`z: 18..118`):** Tier 3 packs (Lv.4–5), Z3 POI (*Shattered Siege Battery*), **Boss Crater** at **`(x:130, z:32)`**.

| Terrain Region | Continuous Cost (`Stam / Sust` per `20m`, base `6.5 m/s`) | Rules & Interactions |
| :--- | :---: | :--- |
| **Ashenford Fortress** | `0 / 0` | Pre-revealed closed 4-sided safe hub (`x: 62..98, z: 184..210`). Zero drain; Hall/Blacksmith/Apothecary/Stables slots. |
| **Main Dirt Road** | `3.5 / 1.8` (`1.12×` speed) | S-curve valley road & POI footpaths linking Gate, Waystations, POIs, and Boss Crater. |
| **Forest / Bridge / Salvage** | `5.0 / 2.5` (`1.0×` speed) | Contoured woodland, arched wooden bridges (`2–3` per river), and one-time War Salvage caches. |
| **Narrow Roots** | `4.0 / 2.0` (`0.9×` speed) | **Backpack ONLY.** With Scout: `2.5 / 1.5` per `20m`. |
| **Mire / Mud** | `9.0 / 4.0` (`0.70×` speed) | Boggy hollows. Cart pays `14.0 Stam` (`10.0` w/ Vanguard) & `-5 Wheel Integrity / 20m`. |
| **Spore Fog** | `7.0 / 3.2` (`0.9×` speed) | Every `15m`: `25%` `Blighted` roll (`6%` w/ Cook) & Mule `-15 Calmness` (`0` w/ Vanguard). |
| **River (Non-Bridge)** | **Impassable** | Carved riverbed below `WATER_LEVEL = -0.35m` (`Beer-Lambert` shader). Filter Kettle refills within `2.5m` of river/bridge (`1×/spot/day`). |

### 5.2 Enemy Roster (7 Regular + 1 Boss)
*(Standard encounters: 2–3 enemies by zone; Boss spawns with `1 Ash-Engine Hound`).*

| Zone | Enemy | Stats (HP/ATK/DEF/SPD) | Intent Pattern & Notes | Primary Drops |
| :--- | :--- | :---: | :--- | :--- |
| Z1 | **Blighted Boar** | `42 / 11 / 3 / 6` | `⚔️ Front` / `⚠️ Gore Charge` (`1.6×`, cancelable). | Clean Meat, Z1 Parts |
| Z1 | **Spore-Hound** | `30 / 9 / 2 / 9` | `🐴/🛞 Transport` (`-30 Calm` / `-15 Wheel`) / `⚔️ Front`. | Z1 Parts |
| Z2 | **Puffcap Brute** | `68 / 14 / 5 / 4` | **Weak to `Burn` (`1.5×`)**. `⚠️ Spore Burst` (`Blighted` ×2, cancelable) / `⚔️ Front`. | Z2 Parts |
| Z2 | **Tendril Stalker** | `48 / 12 / 3 / 8` | `🔀 Drag` (Back → Front) / `⚔️ Front`. | Z2 Parts, Field Relic chance |
| Z2 | **Mire Leech** | `38 / 10 / 2 / 10` | `🐴/🛞 Transport` + `Blighted` / `⚔️ Back`. | Z2 Parts |
| Z3 | **Hollow Pikeman** | `82 / 17 / 9 / 6` | High DEF (countered by Tinker). `⚔️ Front` / `🔀 Shove` (Front → Back). | Z3 Parts, Grand Relic chance |
| Z3 | **Ash-Engine Hound** | `58 / 16 / 4 / 11` | **Homeward March Pursuer.** `🐴/🛞 Transport` / `⚔️ Back` + `Blighted`. | Z3 Parts, Crystal chance |
| **Boss** | **The Leaking Colossus** | `320 / 24 / 8 / 6` | Fixed cycle: **R1** `⚔️ Cleave Front` (`1.0×`) → **R2** `🔀 Shockwave Shove` (`0.9×` + swap + `-15 Wheel/-25 Calm`) → **R3** `⚠️ Alchemical Vent` (`1.25×` AoE + `Blighted`, cancelable!). **Weak to `Burn` & DEF shred.** | **Guaranteed: `2×2 Blight Core` + 1 `[Broken] Grand Relic`** |

### 5.3 The Homeward March (Climax Rules)
- Triggered upon loading `2×2 Blight Core`: banner `THE HOMEWARD MARCH — THE BLIGHT PURSUES!`.
- **Waystation fast-travel DISABLED** (Waystations remain `0% Ambush` rest stops).
- **2 Guaranteed Pursuer Ambushes** (`2 Ash-Engine Hounds`) crossing Z3→Z2 and Z2→Z1 borders.
- **Anti-Rage-Quit:** If party wipes during march, **Boss stays permanently dead** and `Blight Core` returns to Row 1 guarded only by `2 Ash-Engine Hounds`.

---

## 6. Single-Screen Camp System (Strict Resolution Order)

- **Top Panel — *Camp Duties*:** Select **Max 2 Duties per night** (or `[Skip Duties]`).
- **Bottom Panel — *Night Roster*:**
  - 3 Fixed Durations (all advance **+1 Day**):
    - **Brief Rest (`4h` / 1 Watch):** `1 Rest = +35 Stam`, `-10 Sust`, Ambush `-10%`.
    - **Standard Watch (`8h` / 2 Watches):** `1 Rest = +35`, **`2 consecutive = +85 Stam` (Deep Sleep)**, `-20 Sust`, Ambush `0%`.
    - **Full Rest (`12h` / 3 Watches):** **`3 consecutive = 100% Stam` + clears `Strain`/`Exhausted`**, `-30 Sust`, Ambush `+10%`.
  - **3 One-Click `Standing Orders` Presets:**
    1. **Balanced:** 1 rotating Guard per Watch (prioritizing highest Guard value).
    2. **High Alert:** 2 Guards per Watch (max safety, lower recovery).
    3. **Full Sleep:** 0 Guards across all Watches (max recovery; `Surprised!` risk outside Waystations).
- **Ambush % Formula (Live per Watch):**
  `Raw = BaseZone (Z1:15 / Z2:30 / Z3:45) + Noise (Pack:0 / Mule:10 / Cart:25 / HotRations:15; ×0.65 if Scout Conceal) + DurationMod (-10/0/+10) - GuardSum (Vanguard:18, Scout:15, Hunter/Tinker/Cook:10, Herbalist:6) - Fortify (8)`
  - **Hard Floor outside Waystations:** `Z1 min 5%`, `Z2 min 10%`, `Z3 min 15%`. **Waystation:** always `0%`.
  - **Ambush:** Only `Guard` crew act Round 1 (Front Row); `Rest` crew join Round 2. `0` Guards → **`Surprised!`** (enemies get 1 free round + Mule `-40 Calmness`).
- **Strict `CampResolver` Execution Sequence:**
  1. Execute chosen Camp Duties *(block `Brew & Tend` if grid full & no stackable slot; apply `Hot Rations` immediately)*.
  2. Roll & resolve Ambush per Watch (with Mule Fodder check).
  3. Deduct overnight Sustenance & apply Stamina/Deep Sleep recovery.
  4. Advance **`+1 Day`**, increase Blight Creep, and trigger overnight **Spatial Contagion**.

---

## 7. Ashenford Village Economy, Ruins & Anti-Softlock

- **2 HUD Currencies:** **Provisions** (`1 Meat = +4 Prov`; `1 Dry Ration = 2 Prov`; `Recruit Crew = 10 Prov`, max roster 8) and **Silver**.
- **Strict "1 Day" Rule:** `+1 Day` triggers on every Camp Night AND **every return to Ashenford** (even after 2 steps).
- **Blight Creep (`0% → 100%`):** Base **`+2.5%/day`** → **`+1.5%/day`** (Wall Lv.1) → **`+0.75%/day`** & `-20%` pushback (Wall Lv.2); each defeated Gatekeeper immediately reduces Blight Creep by **`-12%`**. At `≥50%`, village Clean Waterskin costs double (`12 → 24 Silver`).
- **4 Visual Ruins (1-Click Restore Panels + 4 Living NPCs with Reactive 1-Line Barks):**
  1. **Blacksmith (*Garrick*):** Lv.1 (`50 Silver + 2 Timber` → Tools, Repair Kit, Tier 1 Gear, Field Relic restore) | Lv.2 (`120 Silver + 2 Timber + 1 Crystal` → Tier 2 Gear, Grand Relic restore).
  2. **Apothecary (*Maren*):** Lv.1 (`40 Silver + 1 Timber` → Bandage, Antidote, Tonic) | Lv.2 (`100 Silver + 2 Timber` → `-25%` cost & `+25%` potency).
  3. **Wainwright & Stables (*Alden*):** Lv.1 (`60 Silver + 2 Timber` → Pack Mule & Fodder) | Lv.2 (`140 Silver + 3 Timber + 1 Crystal` → Expedition Cart & `2×2` Lead-Lined Partition).
  4. **Ashenford Wall (*Captain Serra*):** Lv.1 (`55 Silver + 3 Timber` → Creep `1.5%/day`, `110 Max Stam`) | Lv.2 (`130 Silver + 4 Timber + 1 Crystal` → Creep `0.75%/day`, `-20%` pushback, `115 Max Stam`).
- **§7.4 Party Wipe & Anti-Softlock:**
  - On party wipe: pack loot is lost, **but all equipped Weapons, Armor, and War-Relics are automatically recovered to the Ashenford chest**.
  - Village upgrades, Waystations, and defeated Boss status persist permanently.
  - Ashenford always offers free Lv.1 volunteers until roster ≥ 4, a free spare Backpack, and `1` emergency Dry Ration if Provisions < 2.
