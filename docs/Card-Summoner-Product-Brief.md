# Card Summoner — Product Brief

**Audience:** demo video production · investor diligence  
**Build:** v0.13.1 (2026-07-13)  
**Format:** browser 3D prototype (Vite · TypeScript · Three.js)  
**Status:** playable vertical slice with full field-combat systems; content pipeline open for scale  

---

## 1. One-sentence pitch

**Card Summoner is a third-person wizard duel where the primary skill is reading and rewriting the ground** — delayed rituals, telegraphed pressure, mana as posture, and class abilities that fuse into readable geometry combos.

Design north star (product language, not marketing):

> *King of the Spire — field geometry combat, delayed rituals, telegraphed pressure, mana-as-posture, reading the ground as the primary skill.*

---

## 2. What the player is actually doing

A match is a **first-to-3-rounds arena duel**. Two casters spawn on opposite sides of a seeded multi-story dungeon. Each round ends when **either side’s HP hits zero** — same rule for player and rival.

Mana is **not** a win condition. It is the cast / sustain resource: rituals, class abilities, wards, and summon tether drain all compete for it. Empty mana means you stop shaping the board, not that the round instantly ends. Space control, summon pressure, and interrupt timing still decide who chips HP first.

### Session flow (what to film)

1. **Boot** — lit table / flavor load into character select  
2. **Character select** — pick fighter model, **Q/E class loadout**, optional relic; **mirror-configure the rival** (arrows) so demo setups are deliberate  
3. **Enter arena** — third-person chase camera, pointer lock optional  
4. **Match** — hand, rituals, class fields, telegraphs, minions  
5. **Round end** → short pause → respawn → soft reset  
6. **Match end** → winner → new match or return to select  

### Core verbs (player)

| Input | Verb |
|-------|------|
| WASD · Sprint · Crouch · Jump · Fast-fall | Full 3D locomotion on multi-story geometry |
| Double-tap move | Ground roll / air dodge (i-frames vs telegraphs) |
| **1–3** | Channel a **ritual** from the hand → summon creature |
| **Q / E** | Cast loadout **class field abilities** (skill-shot / plant, not auto-homing) |
| **F** Melee | Siphon + knockback + interrupt enemy rituals; cancels your own channel (refund) |
| **R** (hold) | **Ward channel** — convert mana into absorb charges while moving |
| **P** | Pause · rebinds · soft reset · character select |

---

## 3. Product identity (why this is not “another arena shooter”)

Most browser / crypto-adjacent arena prototypes collapse to either:

- projectile spam with skins, or  
- card UIs glued onto flat combat that ignores the board.

Card Summoner is built around a different loop:

```
Place geometry → commit resources → read rival response → fuse or interrupt →
  recover posture (ward / mana) → escalate board (summons / zones) → finish
```

**Summons are delayed.** Rituals take channel time, can be interrupted, and create tether economy pressure after they land. That delay is the drama for camera.

**Class abilities reshape the floor.** Water bowls, fire patches, storm clouds, tornado pillars, gravestones, void shafts — and then **pairs of those fuse** (boil, detonate, bog, smoke, phoenix, black hole…). The skill is composition, not cooldowns alone.

**The rival is a full caster**, not a dummy: shared locomotion body, pathfinding with jumps, telegraphs, wards, rituals, and the same class ability set chosen at select.

---

## 4. Systems map (what is real today)

### 4.1 Movement & fighters

**Playable fighters:** pepe · mumu · dark_mage · water_wizard  

Full locomotion suite: walk / run / sprint, jump, roll, air dodge, crouch, fast-fall. Player and rival share one physics body (`FighterBody`) and the same FEEL tuning table — rival AI is not a second, weaker movement dialect.

Recent presentation polish (camera + character):

> *v0.13.1 — Camera occlusion: ghost walls/pillars on camera→player-model LOS (presentation only; chase cam unmoved).*

> *v0.12.19 — Cloak separation restore point — dark mage verified good… Optional hips-local hem sim… wind from travel velocity.*

**Demo note:** dark mage cloak and wall-fade camera are safe “looks expensive” shots without claiming physics middleware.

### 4.2 World / arena

- Seeded procedural dungeon (`?seed=` for reproducible demo takes)  
- Multi-story terraces, stairs, pillars, water/fire shrines, ritual tiles  
- Walkable height sampling + wall slide  
- Minimap with multi-story charting  
- Soft reset returns both casters to spawns cleanly  

### 4.3 Economy: HP wins · mana postures

| | Player | Rival |
|--|-------:|------:|
| Round ends when | **HP → 0** | **HP → 0** |
| Mana role | Cast resource (rituals, Q/E, ward, tether) | Same — AI spends from its pool |
| Primary HP pressure | Summons, field chips, melee, telegraphs, execute lines | Mirror tools on the player |

**Mana-as-posture** (design language) still holds: spend aggressively and you cannot answer the board; hold forever and you never plant. It is tempo economics, not a second HP bar.

**Ward (R):** hold to convert mana into absorb charges (≈1 charge / 0.5s, cap 10). Works while sprinting — defensive spend without standing still for the camera.

Melee is not filler: it siphons mana, knocks, interrupts channels, and is shared geometry for both sides.

### 4.4 Hand · ritual · minions

**Hand:** 3 slots, auto-draw cadence, spend/refund on interrupt.

**Ritual loop:**

1. Affordable card + free channel + board space  
2. Spend mana, card flies to feet  
3. Ground circle channels (~2.1s base, range-modified)  
4. Complete → model loads → summon manifests  
5. Interrupt → **full refund** + shatter  

**Catalog vs playable content:**

| Layer | Count | Role |
|-------|------:|------|
| Full card catalog (`cardData.json`) | **292** | Art + stats + future models |
| Shipped 3D summon packs today | **4** | acolyte · imp · air_elemental · **zombie** |
| Board soft / hard cap per side | **16 / 40** | Product scale path already engineered |

Content is **gated by models**, not by rewriting systems:

> *v0.12.0 — Playable summons = rows in `summonModels.json` (incremental meshy pipeline). Board soft **16** / hard **40** per side; concurrent loads **3**.*

Drop a finished GLB + manifest row → the card becomes playable. That is the scale thesis for the 292-card library.

**Minion architecture (production path):**

- One combat host: `MinionRuntime`  
- Deck rituals and death-class risen share the same unit type and brain  
- Pure decision function (`decideMinion`) + roles (zombie / swarm / …)  
- Spatial queries, far-unit decision stagger, path-aware chase  
- Progressive load suites so mass spawns don’t hitch the frame  

> *v0.12.18 — `MinionRuntime` sole combat storage — `MinionUnit[]` with `source: ritual | grave`. SummonSystem / GraveSystem façades… no second unit AI list.*

**Two player-facing summon entry points (same species on camera):**

| Path | How | Feel |
|------|-----|------|
| **Ritual / deck** | Hand 1–3 | Channel → crawl-out / spawn hold → chase |
| **Death class** | Gravestone Q/E | Stone → rise → pack pressure; fire path → **phoenix ash re-rise** |

Phoenix (demo gold):

> *v0.12.14 — Phoenix re-rise: `fromAsh` — no tombstone or dirt mound. Ash pile is body-shaped… ash clods plop while climbing out.*

> *v0.12.12 — Fire-risen: fal flame flipbook cloak… rising ember flecks… soft coal body emissive.*

### 4.5 Class abilities (six schools)

Chosen at character select as a **Q/E dual loadout**. Each class has a verb, not a damage skin:

| Class | Ability | Verb | Camera read |
|-------|---------|------|-------------|
| **Water** | Water Pool | Board rules | Basin + rim wall; converts with fire/electric/death |
| **Fire** | Fireball + patch | Commitment + residue | Aimed hit leaves ground memory |
| **Electric** | Raincloud | Discrete beat | Storm plume at aim; prepaid skill-shot strikes (no auto-homing) |
| **Air** | Tornado | Displace + tempo | Pull / fling / haste pillar |
| **Death** | Gravestone | Army + tax | Stones → risen; curse as warrant |
| **Void** | Void Portal | Positional delete | Planted shaft; freefall lock, suction, black-hole fuses |

**Non-negotiable design rule (skill-shot field):**

> Placement tools do **not** auto-chase the foe. Raincloud strikes and void shafts plant at aim; units may chase — geometry tools stay honest.

From the interplay spec identity table:

| Class | How you win | Failure mode |
|-------|-------------|--------------|
| Water | Dictate legal ground | Passive if unconverted |
| Fire | Force “don’t stand there” | Whiff = no board |
| Electric | Choose *when* the board resolves | Miss = empty |
| Air | Break spacing | Low solo kill threat |
| Death | Connect time for army | Slow without cover |
| Void | Prison geometry | Whiffed plant = nothing |

### 4.6 Element interplay (the “wow” layer)

Shipped as **typed pair contracts**, not ad-hoc `if` soup inside every spell:

> *v0.10.0 — `INTERPLAY_SPEC.md` implemented: all 15 pair contracts. Skill-shot raincloud / planted void (no auto-chase)… Pure detect → apply… cross-owner fuse.*

**Cross-owner:** your water can fuse with their fire. The arena is shared; ownership still matters for credit and self-damage.

**Representative reactions (demo menu):**

| Pair | Reaction | What the audience sees |
|------|----------|------------------------|
| Water + Fire | **Boil** | Steam eruptions, hot pool, pressure |
| Water + Electric | **Chain splash** | Ground crackle crawls the pool; arcs to conductors |
| Fire + Electric | **Detonate** | Volumetric blast; loft + knock shove |
| Fire + Air | **Smoke dome** | Dense FOW cloud — soft cover / disrupt read |
| Water + Air | **Waterspout** | Lift + pull column |
| Water + Death | **Bog** | Slow field tax |
| Fire + Death | **Smolder / phoenix path** | Graves ignite; risen burn; ash re-rise |
| Electric + Death | **Shocked dead** | Crackle dress on risen; charged stones |
| Air + Death | **Crow storm** | Hunt flock (not a passive aura) |
| Fire + Void | **Blackbody** | Drain / charge on the shaft |
| Air + Void | **Suction gate** | Column trap vs caster loft escape |
| Death + Void | **Black hole** | Singularity; execute line at low HP |
| Electric + Void | **Discharge** | Armed void → exit flash + arcs |
| Death + low HP | **Cursed execute** | Finish ownership (Death+Void family) |
| Water + Void | **Pressure seal** | Waterfall / sealed shaft read |

Lightning visual language was deliberately unified (risen body crackle = pool charge = storm strikes):

> *v0.11.21 — Lightning language unify — risen crackle everywhere electric hits.*  
> *v0.11.22 — Water+electric = charged ground crackle (risen body language). Kill air-arc bolt spam… paths re-crawl the pool disc.*

Detonate readability (recent feel pass):

> *v0.13.1 — Dual impulse restored: fling loft + knock XZ shove… Raincloud skips dry stun when strike overlaps fire (detonate owns the hit).*

### 4.7 Rival AI (demo needs a real opponent)

Not a turret. The rival:

- Shares player locomotion (jump ledges, roll, air dodge, gait)  
- Pathfinds multi-story walk + jump edges  
- Runs telegraphs (circle / donut / cone) with clean-dodge mana rewards  
- Uses the **same class loadout** from character select  
- Melee, ward, ritual, and ability priority from a pure, testable brain  

> *v0.11.46 — Rival AI combat parity… Shared melee… channel hold… ward begin/release… aim by SpellSystemId.*  
> *v0.9.0 — Rival multi-tool pathing… walk + jump edges… stuck repath.*  
> *v0.6.0 — Multi-story terrace dungeons… FighterBody + MoveIntent — player and rival share FEEL…*

### 4.8 Presentation & VFX pipeline

- **fal-generated particle plates** + code-driven motion (not flat full-screen PNGs as “effects”)  
- Shared punchy burst / loop kit for ability energy  
- Residual flat “indicator discs” intentionally removed so geometry reads as real props, not UI stamps  

> *v0.13.1 — Drop flat footprints: water pool disc, death miasma disc, tornado ground ring… Pool / tornado / void / death loops plant plume-only unless intentionally plated.*  
> *v0.11.0 — Full punchy ability + cross VFX pass… fal particle sprites: spark, miasma, void_swirl, wind_ribbon, smoke_puff, ember, curse_mote.*

---

## 5. Engineering maturity (why investors should care)

This is not a single `main.ts` demo. The clean-room rebuild enforced:

| Principle | What shipped |
|-----------|----------------|
| **Clean-room code** | No source copied from the prior prototype; assets/data values may transfer |
| **Composition shell** | `main.ts` ≈ **81 lines** — session + tick only |
| **Single damage sink** | All HP damage / execute fan-out through `DamageService` |
| **Single field world** | `FieldWorld` owns detect/apply for both casters (no dual-partner glue) |
| **Pure AI / minion policy** | Brains testable without GLBs |
| **Import boundaries** | Enforced tests: field/ability/data must not import app/ui |
| **Regression suite** | Vitest green on pure combat, interplay, pathing, minions, occlusion |

> *v0.11.5 — DamageService (single HP sink)… production `damageHp` only from sink.*  
> *v0.11.20 — FieldWorld: binds player+rival CAS; single zone-pair detect + composite apply host… Kill list: partner, setSkipLocalInterplay, mergePartner…*  
> *v0.5.0 — Milestone… architecture slice complete + content expandability + UI polish.*

**Implication for diligence:** systems scale by **data + content** (cards, models, FEEL tables), not by forking combat hosts per card. The minion content gate is the proof.

---

## 6. Trajectory — how we got here (condensed)

Roughly **one intensive development week** from empty scaffold to field-complete duel (dates on changelog: 2026-07-10 → 2026-07-13). Speed without throwing away structure.

| Band | Versions | What landed |
|------|----------|-------------|
| **Playable baseline** | v0.1 | Loco, dungeon, match, hand/ritual/summons, rival, telegraphs |
| **Session product** | v0.2–v0.3 | Char select, gear, ward, ecology, minimap, rebinds |
| **Architecture shave** | v0.4–v0.5 | Extract god-file; ability systems; expandability |
| **Vertical world + AI** | v0.6–v0.9 | Multi-story dungeons; shared body; rival path/jump AI; void class |
| **Field ecology** | v0.10–v0.11 | Full interplay + punchy VFX; architecture tickets through FieldWorld |
| **Minion scale** | v0.11.46–v0.12 | Shared brain/bus; board caps; content gate; progressive loads |
| **Creature cinema** | v0.12.x | Shock/fire risen VFX; phoenix ash; cloak; pure anim pipeline |
| **Presentation finish** | v0.13.1 | Camera occlusion; residual disc kill; detonate feel |

**Honest engineering discipline example:** after a minion “one-host thrash” that made units dumber (full-clip freezes, path thrash, stuck props), combat was hard-reset and the **good architecture re-landed without the thrash policies** (v0.12.18). Investors should read that as quality control, not churn.

---

## 7. Content & production pipeline

| Pipeline | Role |
|----------|------|
| **Meshy fighter ship suite** | Re-rig + full playable clip download; fidelity mesh at runtime |
| **Anim strip CLI** | Meshless pure tracks for runtime skinning |
| **Card art catalog** | Full arts for 292 WavesTCG-derived cards |
| **fal VFX plates** | Particle / cross ingredients under `public/vfx/` |
| **Content gate** | `summonModels.json` decides what the hand can actually spawn |

**What is deliberately not claimed yet:**

- Full 292 creatures modeled in 3D (pipeline ready; four packs shipped)  
- Multiplayer / networking (Colyseus called out of scope for v1)  
- On-chain runtime dependency (local static assets only at play time)  
- Console-grade AAA art direction across every school (some abilities are procedural + particle-forward; others use authored GLBs)

Crypto / collectible alignment (when relevant to the conversation): the **card catalog and art already exist as a collectible surface**; the game is the **programmable arena** those assets enter. The playable gate is model completion, not smart-contract ceremony.

---

## 8. What to shoot (demo video checklist)

Prioritize **readable ground fights** over menu tourism.

### A. Cold open (15–20s)
- Multi-story dungeon + wall occlusion fade as camera tracks the fighter  
- Dark mage cloak in motion (wind on sprint)  
- Rival visible across a terrace gap  

### B. Ritual drama (20–30s)
- Hand card → channel circle → interrupt attempt or complete  
- Zombie **arise** crawl + pack chase  
- Optional: death gravestones rising in parallel  

### C. Field composition (45–60s) — **core product**
Film at least three combos with clear “plant A → resolve with B”:

1. **Water → Fire → Boil** (steam / heat)  
2. **Water → Electric → Chain splash** (ground crackle language)  
3. **Fire → Electric → Detonate** (blast loft — leave room on the body)  
4. Bonus: **Death + Fire phoenix** (ash pile → climb-out)  
5. Bonus: **Void plant** (suction or black hole if setup allows)  

### D. Rival agency (15–20s)
- Telegraph dodge (roll i-frames)  
- Rival jumps a ledge / uses a class ability from the dual loadout  
- Melee interrupt on a player ritual  

### E. Close (10s)
- Round banner / score to 3  
- Character select dual loadout (shows depth without multiplayer)  

### Shot hygiene
- Prefer `?seed=` locks for reshoots  
- Avoid dual-cast debug fantasy — holds and channels are the real product  
- Do not over-promise 292 live 3D units; show the **four** shipped packs and the catalog UI if card art is part of the story  

---

## 9. Open work (honest, short)

| Stream | Status |
|--------|--------|
| Expand 3D summon roster toward catalog | Incremental (gate works today) |
| Manual side-by-side feel parity checklist vs original prototype | Open |
| Further grave presentation cleanup (tags vs combat already split) | Partial |
| Networked multiplayer / physics middleware | Intentionally later |

Nothing in the open list blocks a **truthful vertical-slice demo**. The field, rival, and summon systems are the product.

---

## 10. Diligence snapshot

| Metric | Value (v0.13.1) |
|--------|------------------|
| Client stack | Vite · TypeScript · Three.js · Draco · Vitest |
| Entry composition | `main.ts` ~81 LOC |
| Classes | 6 (water / fire / electric / air / death / void) |
| Interplay pair contracts | 15+ continuous VFX lines |
| Card catalog | 292 |
| Playable summon GLBs | 4 (+ death risen path on zombie) |
| Playable fighter GLBs | 4 |
| Board caps | soft 16 / hard 40 per side |
| Runtime net / chain | None (local static) |
| Source provenance | Clean-room rewrite; no old game source pasted |

---

## 11. Closing

Card Summoner is a **geometry-first wizard duel** with a **card-summon economy** and a **combinatorial field layer** that already plays in the browser. The trajectory is not “prototype menu → rewrite later.” The trajectory is: **ship the skill surface, then open the content floodgates through a model gate that already exists.**

For the demo shoot: film the ground. If the audience can read *why* a boil or detonate happened, they understand the game.

---

*Document prepared from live build inventory (`PORT_PLAN` §14), product README, and `CHANGELOG` through v0.13.1. Numbers and systems reflect code state on 2026-07-13.*
