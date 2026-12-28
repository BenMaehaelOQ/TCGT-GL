# Architecture execution plan — sequenced tickets / PRs

**Plan rev:** 2 (redline 2026-07-12) · **v0.11.20** ships ARCH-018; plan tickets 001–018 closed  
**Source:** full-system audit (field dual-world, combat damage scatter, AI god-object, session wiring) + strict code-quality redline.  
**Goal:** delete structural debt without mixing feel/VFX polish into architecture PRs.  
**Hard rule:** one ordered CombatLoop owner stays; FieldWorld is last, not first.

**Success metrics (end of P2):**
- `GameSession` ≤ ~350 LOC (wire only)
- `VoidPortalSystem` core ≤ ~350 LOC (fuses extracted)
- Single continuous path for suction / black hole geometry (no CAS local ticks + no Cross private radius math)
- All HP damage + defeat fan-out go through one sink (documented exceptions = 0)
- Callback wire is one **caster/foe** factory on top of the sink (not player/enemy invert soup)
- Enemy brain pure function testable without GLB; engagement ranges from kit/`ENEMY_RANGE` only
- No field fuse file left near 1k without a split plan (`shockedDead` included)

### Redline principles (non-negotiable)

1. **Delete concepts, don’t just centralize them** — factory must not freeze invert soup.
2. **DamageService before callback factory** — avoid rewriting the factory twice.
3. **Continuous void ownership is decided** — snap refresh only; pure proximity helpers; CAS local suction/BH ticks deleted.
4. **AbilityCallbacks does not grow** without a sink/port home.
5. **>600 LOC field systems** get store/tick discipline in this plan, not only the famous three.

---

## Legend

| Field | Meaning |
|-------|---------|
| **Size** | S ≤½ day · M 1–2 days · L 3–5 days · XL week+ |
| **Risk** | L / M / H of breaking live combat |
| **Depends** | Must land first |
| **DoD** | Definition of done (merge bar) |

---

## Phase 0 — Freeze contracts (no behavior change)

### PR-0.1 — Document frame order + BodyLock priority + continuous-void debt
| | |
|--|--|
| **ID** | ARCH-001 |
| **Status** | **DONE** (v0.11.4) |
| **Size / Risk** | S / L |
| **Depends** | — |
| **Files** | Comment blocks: `CombatLoop.ts`, `BodyLock.ts`; debt tags on CAS + Cross continuous paths |
| **Scope** | Write the canonical tick phases and lock priority: `limb_crunch > void_loop > stun > none`. Document who owns TTL for void/BH (void re-apply vs body safety fuse). **Document known debt:** dual continuous suction/BH path (CAS `tickSuctionFromLocalSnap` / `tickBlackHoleFromLocalSnap` vs `CrossFieldInterplay` inline radius math). Name intended single owner from ARCH-004. |
| **Out** | No logic changes |
| **DoD** | Comment or markdown section reviewers can point at; continuous dual-path debt named; sentence that 004 deletes CAS local ticks and Cross private geometry; no new tests required |

### PR-0.2 — Spec sync for shipped crosses (SSOT honesty)
| | |
|--|--|
| **ID** | ARCH-002 |
| **Status** | **DONE** (v0.11.4) |
| **Size / Risk** | S / L |
| **Depends** | — |
| **Files** | `INTERPLAY_SPEC.md` (and balance comments only if needed) |
| **Scope** | Align SSOT to **shipped** feel: crow hunt (not 2HP/s aura), smoke mult, bog mult, Air+Void = suction gate, Death+Void = black hole (15 catch / 14 finish / limb_crunch). Kill or clearly mark dead reaction names (`pressure_seal` as plant-only). |
| **Out** | No gameplay retunes unless fixing a doc lie that would force wrong rebalance |
| **DoD** | Spec matrix matches code paths for all 15 pairs; no “SSOT” that contradicts `balance.ts` |

---

## Phase 1 — Combat truth first, then dual-wire / continuous path (P0 code)

> **Order change (redline):** DamageService lands **before** the callback factory. Continuous void ownership is **not** a waffle.

### PR-1.0 — DamageService (or `applyHp` sink)
| | |
|--|--|
| **ID** | ARCH-007 |
| **Status** | **DONE** (v0.11.5) — `src/combat/DamageService.ts` |
| **Size / Risk** | L / M–H |
| **Depends** | 0.1 optional |
| **Files** | New `src/combat/DamageService.ts` (or match/); migrate Melee, CombatLoop telegraphs/events, ability callbacks, burn, summons, void catch dmg, input/debug |
| **Scope** | Single entry: `applyHp(target, raw, tags)` with `{ respectsIFrames?, applyCurse?, source }`. Document defaults. **Owns defeat fan-out** (`isHpDefeated` → `match.on*HpZero`) so call sites stop re-encoding policy. Mana drain can be sibling or second method. |
| **Out** | No balance number retunes unless fixing double-apply bugs |
| **DoD** | - Grep: no free `damageHp` from combat sources except sink<br>- Grep: no scattered `isHpDefeated` + `on*HpZero` pairs outside sink/adapter<br>- Table tests: curse mult, iFrames tag, burn path<br>- Melee, telegraphs, burn, summons, BH 15+14, void catch, debug/input covered or listed exceptions = 0<br>- Smoke play: melee, lightning stun, BH, summon hit |

### PR-1.1 — Caster/foe callback factory (not side-invert soup)
| | |
|--|--|
| **ID** | ARCH-003 |
| **Status** | **DONE** (v0.11.6) — `buildCasterCallbacks.ts` |
| **Size / Risk** | M / M |
| **Depends** | **007 required**, 001 optional |
| **Files** | New e.g. `src/combat/buildCasterCallbacks.ts` (or `src/app/`); slim `GameSession.ts`, `PlayerCastController.ts`; `abilityTypes.ts` contract |
| **Scope** | **Reframe contract to caster/foe** (or absolute `Side` only at the wire). One factory maps world combatants → caster/foe handles. Damage/mana/execute call **DamageService only**. Delete deprecated `onStunEnemy` (all call sites). No flash/shake/defeat policy inside factory if sink owns it. |
| **Out** | No new callback surfaces beyond caster/foe rename; no invert soup under a `side` switch |
| **DoD** | - Session loses ~80–100 LOC of invert soup<br>- No player/enemy meaning “caster/foe” in the new API<br>- Unit tests: damage/status/lock/fling/execute target correct world sides<br>- Manual: player cast + rival void lock still work<br>- Grep clean for `onStunEnemy` |

### PR-1.1b — Freeze / split AbilityCallbacks surface
| | |
|--|--|
| **ID** | ARCH-020 |
| **Status** | **DONE** (v0.11.6) — freeze note on `abilityTypes.ts` |
| **Size / Risk** | S–M / L |
| **Depends** | 003, 007 |
| **Files** | `abilityTypes.ts` + short design note |
| **Scope** | Stop growing the god-port. Document intended split: damage/mana/execute → sink; motion (lock/fling/knock/place) → body ports; queries → read surface. Optional fields are not for incomplete wiring. |
| **Out** | Full port split may land later; freeze is mandatory |
| **DoD** | Written freeze: no new `AbilityCallbacks` field without sink/port home; reviewers can reject growth PRs against this note |

### PR-1.2 — Continuous suction / black hole: single geometry path
| | |
|--|--|
| **ID** | ARCH-004 |
| **Status** | **DONE** (v0.11.7) — `voidProximity` + `refreshContinuousVoidFromZones` |
| **Size / Risk** | M / M |
| **Depends** | — |
| **Files** | `detect.ts`, `CrossFieldInterplay.ts`, `ClassAbilitySystem.ts`, helper e.g. `interplay/voidProximity.ts` |
| **Scope** | **Decided owner:** continuous refresh always from a field snap (solo = single CAS snap; duel = merged). Extract pure helpers: `airNearVoid`, `deathNearVoid` (and `fireNearVoid` for blackbody family). Detect tags remain SSOT for one-shots; continuous arm/clear uses the same geometry helpers. **Delete** `tickSuctionFromLocalSnap` / `tickBlackHoleFromLocalSnap`. **Cross must not** keep private radius math. |
| **Out** | No BH VFX changes; no radius retunes |
| **DoD** | - Geometry only in `voidProximity` (+ detect using same helpers)<br>- CAS local continuous ticks gone<br>- Solo + duel suction/BH arm/clear behave as before<br>- Tests: helper ≡ detect tags for same snaps; mixer/detect green |

### PR-1.3 — Locked player always drives visual
| | |
|--|--|
| **ID** | ARCH-005 |
| **Status** | **DONE** (v0.11.7) — `PlayerController.tickVisual` under lock |
| **Size / Risk** | S / L |
| **Depends** | 0.1 / 001 |
| **Files** | `CombatLoop.ts`, possibly shared `driveLocoVisual` stub |
| **Scope** | Under `lockBlocksControl`, still run the same anim/visual tick as unlocked (or extract minimal shared drive). Enemy already `tickVisual`s. Do not invent a framework for locked anim. |
| **Out** | No lock physics change |
| **DoD** | Void freefall / limb_crunch: player mesh holds air/crunch pose; smoke outline path unchanged |

### PR-1.4 — BodyLock rename + scale on visual child (optional same PR as 1.3 if small)
| | |
|--|--|
| **ID** | ARCH-006 |
| **Status** | **DONE** (v0.11.8) |
| **Size / Risk** | M / M |
| **Depends** | 1.3 / 005 |
| **Files** | `BodyLock.ts`, `FighterBody.ts`, `PlayerController`, `EnemyController` |
| **Scope** | Rename `lockSuppressesAi` → `lockBlocksControl`; prefer `BodyLockRequest` over `EnemyBodyLockRequest` (alias OK). Apply `visualScale` to a **visual child** (rig root under combat root), not combat root that holds rings/props if those exist on same node. |
| **Out** | No new lock kinds |
| **DoD** | Crunch still peeks head; gear/shadows don’t squash with body if hierarchy allows; tests for pure `limbCrunchScale` still pass |

### PR-1.5 — Kill stun path + knock dialect inventory (fold into 003/012 if small)
| | |
|--|--|
| **ID** | ARCH-021 |
| **Status** | **DONE** (stun via 003; knock dialects via 012) |
| **Size / Risk** | S / L |
| **Depends** | 003 (stun); 012 closes knock dialects |
| **Scope** | Grep-clean `onStunEnemy`. Inventory fling / raw velocity poke / `applyKnockback` / place XZ → closed by ARCH-012 body API. |
| **DoD** | No deprecated stun API; knock dialect list written into 012 DoD |

---

## Phase 2 — Session thin + field fuses + AI (P1)

### PR-2.1 — Session soft-reset / enemy / loadout extract
| | |
|--|--|
| **ID** | ARCH-008 |
| **Status** | **DONE** (v0.11.9) — MatchReset + MatchRival + sessionChrome; GameSession ~425 wire |
| **Size / Risk** | M / M |
| **Depends** | 003 (thin factory landed) |
| **Files** | New `session/MatchReset.ts` or expand `MatchLifecycle.ts`; slim `GameSession` |
| **Scope** | Move `softReset`, `ensureEnemy`, loadout apply fan-out out of session body. **One atomic** `MatchReset.run()` with a **single epoch bump** — not partial clears that leave field/AI/pools half-applied. Session becomes wire + frame. |
| **Out** | No enter/pause behavior change |
| **DoD** | Session ≤ ~350 LOC wire-only; soft reset clears field + AI + pools + locks in one path |

### PR-2.2 — VoidPortalSystem: core vs fuse modules
| | |
|--|--|
| **ID** | ARCH-009 |
| **Status** | **DONE** (v0.11.10) — core ~351; fuses in `src/field/void/` |
| **Size / Risk** | L / M |
| **Depends** | 004 |
| **Files** | `VoidPortalSystem.ts` → keep plant/TTL/catch/clear; extract e.g. `void/suctionField.ts`, `void/blackHoleField.ts`, `void/blackbodyDrain.ts` (or under `field/voidFuses/`) |
| **Scope** | Core owns plant/TTL/catch/clear **and lock TTL ownership** (who re-applies void_loop vs limb_crunch). Fuses are steppers: inputs (snap, dt, active void) → effects (dmg requests, pull, arm flags) — not three mini-god classes. BH VFX stays in `blackHoleVfx.ts` (do not re-absorb). |
| **Out** | No radius/dmg retunes |
| **DoD** | Void core ≤ ~350 LOC; all void-adjacent crosses still pass; no file crosses 1k |

### PR-2.3 — FieldZoneSystem: store vs presence tick
| | |
|--|--|
| **ID** | ARCH-010 |
| **Status** | **DONE** (v0.11.11) — `zonePresenceTick.ts` + crow scheduling docs |
| **Size / Risk** | M / M |
| **Depends** | 007 preferred (presence uses sink) |
| **Files** | `FieldZoneSystem.ts`, maybe `zonePresenceTick.ts` |
| **Scope** | Split CRUD/TTL/dispose from “bodies in volumes → damage/status requests”. After 007, presence goes through sink (or callbacks that only call sink). Crow scheduling ownership documented. |
| **Out** | No DoT number changes |
| **DoD** | Zone store readable; presence tick unit-testable with fake zones; no direct pool HP from presence after 007 |

### PR-2.4 — `shockedDead` fuse split / size discipline
| | |
|--|--|
| **ID** | ARCH-019 |
| **Status** | **DONE** (v0.11.12) — barrel + `src/field/shock/*` (all &lt;500) |
| **Size / Risk** | M / M |
| **Depends** | — (parallel 009 / 010) |
| **Files** | `shockedDead.ts` barrel; `shock/fuseBurst`, `gravestone`, `fieldCloud`, `risenCrackle` |
| **Scope** | Same store/tick discipline as void/zones. Split presentation vs strike/tag logic, or clear submodules. Do not leave a near-1k fuse file while chasing 350-line targets elsewhere. |
| **Out** | No VFX feel retune |
| **DoD** | File &lt; ~500 or explicit submodules under that bar; behavior parity; tests green |

### PR-2.5 — Enemy brain vs presentation
| | |
|--|--|
| **ID** | ARCH-011 |
| **Status** | **DONE** (v0.11.13) — `enemyBrain` + ranges; presentation still on controller |
| **Size / Risk** | L / M |
| **Depends** | 007 optional but better after damage sink |
| **Files** | `EnemyController.ts` → `EnemyPresentation` + pure `EnemyBrain` (or `enemyBrain.ts`); compose `enemyIntent` / `enemyGait` / `enemyRanges` |
| **Scope** | Brain: inputs → `{ locoTarget, actions[] }` under priority `finish_channel > melee > telegraph > ability_begin > ritual > move` (CC-aware). Presentation: mesh/rig/opacity/sync. **Migrate existing** magic engagement distances (`2.9`, `4.5`, `3.5`, `18`, …) into `ENEMY_RANGE` / kit — not only “no new literals.” |
| **Out** | No new AI “smartness” / cheat |
| **DoD** | Pure brain tests with injected RNG/CDs; EnemyController thin shell; no magic combat ranges outside kit/`ENEMY_RANGE` |

### PR-2.6 — Shared `driveLocoVisual` + knock on FighterBody
| | |
|--|--|
| **ID** | ARCH-012 |
| **Status** | **DONE** (v0.11.14) — driveLocoVisual + body knock/place |
| **Size / Risk** | M / M |
| **Depends** | 005, 011 partial; closes 021 knock inventory |
| **Files** | New helper; `PlayerController`, `EnemyController`; knock → body impulse |
| **Scope** | Delete clone of anim drive. **One body-level** knock/fling/place API; delete raw velocity-poke dialect and controller-specific knock paths. |
| **DoD** | One visual drive; player fling + enemy knock + callback place/knock all body-level |

---

## Phase 3 — Orchestration clarity + UI size (P2)

### PR-3.1 — CombatLoop phase functions
| | |
|--|--|
| **ID** | ARCH-013 |
| **Status** | **DONE** (v0.11.15) — phase table + present owns smoke |
| **Size / Risk** | M / M |
| **Depends** | 007 recommended |
| **Files** | `CombatLoop.ts` |
| **Scope** | **First (or with phases):** side-symmetric helpers (burn / air / pool walls) delete doubled player/enemy branches. Named phases: preMove → bodies → field → combatResolve → pools → present. Still one class/owner. **Present must own** smoke opacity/outline (not optional mid-sim presentation). |
| **Out** | No reorder of sim without tests |
| **DoD** | tickLive is a phase table; order doc matches code; no presentation mid-sim |

### PR-3.2 — Input phase owner
| | |
|--|--|
| **ID** | ARCH-014 |
| **Status** | **DONE** (v0.11.16) — InputPhase + lifecycle owner |
| **Size / Risk** | M / M |
| **Depends** | — |
| **Files** | `MatchLifecycle`, `GameplayInputRouter`, CharSelect, Pause, MiniMap |
| **Scope** | Single phase: `select \| playing \| paused \| rebind`. Subsystems don’t fight capture; MiniMap keys gated. |
| **DoD** | No stuck WASD across select↔play; pause still cancels cast; rebind isolated |

### PR-3.3 — CharSelect split
| | |
|--|--|
| **ID** | ARCH-015 |
| **Status** | **DONE** (v0.11.17) — `ui/select/*` + unified state |
| **Size / Risk** | M / L |
| **Depends** | Unify `CharSelectState` types first (tiny PR) |
| **Files** | `CharSelect.ts` → shell / nav / chart / previews under `ui/select/` |
| **DoD** | No file ≥ 500 in select package; behavior parity |

### PR-3.4 — Package hygiene (mechanical)
| | |
|--|--|
| **ID** | ARCH-016 |
| **Status** | **DONE** (v0.11.18) — ability/ + boundaries test + deck types |
| **Size / Risk** | M / L |
| **Depends** | 2.x mostly done (008–010) |
| **Files** | paths only |
| **Scope** | `ability/` (catalog, loadout, façade, spellTypes); keep `field/interplay`. Break `data/deck` → UI import (types only). |
| **DoD** | Import rule **enforced** (lint or path test): `field` / `ability` must not import `app` / `ui` — not README-only |

---

## Phase 4 — FieldWorld (P3 — architecture PR)

### PR-4.1 — Design spike (doc only)
| | |
|--|--|
| **ID** | ARCH-017 |
| **Status** | **DONE** (v0.11.19) — `FIELDWORLD_DESIGN.md` |
| **Size / Risk** | S–M / L |
| **Depends** | Phase 1–2 |
| **Scope** | Spec: zone/void/risen lists + `owner`, one detect/apply. Where DamageService + body ports live after dual CAS dies. Caster callback map. Migration from dual apply. Explicit kill list: partner, skipLocal, foreign*, mergePartner. |
| **DoD** | Written design reviewed; no code |

### PR-4.2 — FieldWorld implementation
| | |
|--|--|
| **ID** | ARCH-018 |
| **Status** | **DONE** (v0.11.20) — FieldWorld + kill list; casters still plant |
| **Size / Risk** | XL / H |
| **Depends** | 017, 004, 009 |
| **Spec** | `FIELDWORLD_DESIGN.md` (slices A–E, kill list §8) |
| **Scope** | One world; delete partner, skipLocal, foreign*, dual apply, mergePartner. CAS becomes loadout + cast dispatch only. |
| **Out** | No VFX feel work in this PR |
| **DoD** | - All pair isolation + TTL tests green<br>- Solo + duel playtest checklist (all 6 classes cast, major crosses)<br>- Grep: no `setSkipLocalInterplay`, no `partner.` on field systems |
| **Note** | Slice D full system absorb (one zone store) deferred — dual plant systems remain; orchestration is single-world. |

---

## Parallelism (what can run side-by-side)

```
001 ──┬── 002
      │
007 ──┼── 003 ──┬── 008
      │         └── 020 (freeze ports)
      │
004 ──┼── 009 ── 018
      │    │
      │    └── 019 (parallel shockedDead)
      │
010 ──┘ (after 007 preferred; parallel 009)
      │
005 ──┼── 006 ── 012
      │
011 ── (after 007 optional) ── 012 partial
      │
013 ── after 007 (+ side helpers)
021 ── fold into 003 / 012

014, 015 can parallel with 2.x once input/session stable enough
016 after 008–010
017 after Phase 1–2 ── 018
```

---

## Ticket backlog (copy-paste IDs)

| ID | Title | Phase | Size | Depends | Status |
|----|-------|-------|------|---------|--------|
| **ARCH-001** | Document frame order + BodyLock priority + continuous-void debt | 0 | S | — | **DONE** v0.11.4 |
| **ARCH-002** | Spec sync shipped crosses | 0 | S | — | **DONE** v0.11.4 |
| **ARCH-007** | DamageService / applyHp sink (+ defeat fan-out) | 1 | L | 001 optional | **DONE** v0.11.5 |
| **ARCH-003** | Caster/foe callback factory (not invert soup) | 1 | M | **007**, 001 optional | **DONE** v0.11.6 |
| **ARCH-020** | Freeze / split AbilityCallbacks surface | 1–2 | S–M | 003, 007 | **DONE** v0.11.6 |
| **ARCH-004** | Single continuous suction/BH path (snap owner only) | 1 | M | — | **DONE** v0.11.7 |
| **ARCH-005** | Locked player drives visual | 1 | S | 001 | **DONE** v0.11.7 |
| **ARCH-006** | BodyLock rename + visual-child scale | 1 | M | 005 | **DONE** v0.11.8 |
| **ARCH-021** | Kill `onStunEnemy` + knock dialect inventory | 1 | S | 003 / 012 | **DONE** (stun 003; knock 012) |
| **ARCH-008** | Atomic MatchReset / enemy / loadout extract | 2 | M | 003 | **DONE** v0.11.9 |
| **ARCH-009** | Void core vs fuse modules | 2 | L | 004 | **DONE** v0.11.10 |
| **ARCH-010** | FieldZone store vs presence tick | 2 | M | 007 preferred | **DONE** v0.11.11 |
| **ARCH-019** | shockedDead fuse split / size discipline | 2 | M | — (∥ 009/010) | **DONE** v0.11.12 |
| **ARCH-011** | EnemyBrain vs EnemyPresentation (migrate magic ranges) | 2 | L | 007 optional | **DONE** v0.11.13 |
| **ARCH-012** | Shared driveLocoVisual + body knock API | 2 | M | 005, 011 partial | **DONE** v0.11.14 |
| **ARCH-013** | CombatLoop phases + side-symmetric helpers | 3 | M | 007 | **DONE** v0.11.15 |
| **ARCH-014** | Input phase owner | 3 | M | — | **DONE** v0.11.16 |
| **ARCH-015** | CharSelect split + state unify | 3 | M | state unify first | **DONE** v0.11.17 |
| **ARCH-016** | Package move ability/ + enforced import rules | 3 | M | 008–010 | **DONE** v0.11.18 |
| **ARCH-017** | FieldWorld design spike (ports + kill list) | 4 | S–M | Phase 1–2 | **DONE** v0.11.19 |
| **ARCH-018** | FieldWorld implementation | 4 | XL | 017, 004, 009 | **DONE** v0.11.20 |

---

## Per-PR checklist (every architecture PR)

- [ ] Behavior parity: no intentional balance retunes (unless ticket says so)
- [ ] Tests green: `npm test` / vitest field + combat affected suites
- [ ] No file pushed **past 1000 LOC** without a split in the same PR
- [ ] Flag any file **>600 LOC** touched without a split plan in the same PR
- [ ] **Deletes a concept/branch/owner** when possible (not just moves `let`s)
- [ ] No new `AbilityCallbacks` field without sink/port home (ARCH-020)
- [ ] No dual continuous geometry after ARCH-004
- [ ] Damage/defeat not reintroduced at call sites after ARCH-007
- [ ] No new magic combat range outside `ENEMY_RANGE` / kit (ARCH-011 migrates existing)
- [ ] Manual smoke: player cast Q/E, rival field, one void fuse, one melee each side

---

## Explicitly out of this plan

- Black hole / shock / crow **VFX polish**
- Balance retunes for fun
- New classes or crosses
- Full ECS rewrite
- Demo reel / capture harness (separate product ask)

**Not deferred:** `shockedDead` size (ARCH-019) — hygiene hole, not intentional scope cut.

---

## Recommended first week (if grinding structure)

1. **ARCH-001 + 002** (same day) — freeze + SSOT; document continuous dual path  
2. **ARCH-007** (damage sink + defeat)  
3. **ARCH-003 + 020** (caster/foe factory on sink; freeze callback surface)  
4. **ARCH-004 + 005** (single continuous void path + lock visual)  
5. Start **ARCH-006** or **ARCH-008**  

Then **009 / 019 / 010** before any FieldWorld talk. **Not** factory-before-sink; **not** 018 early.

---

## Redline changelog (plan rev 1 → 2)

| Change | Why |
|--------|-----|
| 007 before 003 | Avoid factory rewrite when sink lands |
| 003 = caster/foe reframe | Centralizing invert soup is not a fix |
| 004 ownership decided | Snap continuous refresh; delete CAS local ticks + Cross private math |
| 008 atomic MatchReset | Partial reset is ghost-summon / stale-lock fuel |
| 011 migrate magic ranges | “No new literals” was too weak |
| 013 side helpers + present owns smoke | Phases alone move soup; presentation mid-sim is a boundary leak |
| 016 enforced import rule | README-only rules rot |
| 017 ports + kill list | FieldWorld must not freeze the god-port |
| **NEW** 019 shockedDead | ~984 LOC ignored while other files get hygiene |
| **NEW** 020 callback freeze | Stop growing AbilityCallbacks |
| **NEW** 021 stun/knock cleanup | Deprecated API + multi knock dialects |
