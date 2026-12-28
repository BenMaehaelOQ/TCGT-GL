# Expansion spec — Vertical dungeon dimensionality

**Status:** Spec only (not implemented)  
**Repo:** Card-Summoner  
**Audience:** implementers + code-review  
**Related:** `src/world/DungeonGenerator.ts`, `dungeonTypes.ts`, `walkable.ts`, `ArenaMesh.ts`, `PlayerController`, `FEEL`  
**Version context:** v0.5.0 (post-architecture / content hygiene)

---

## 1. Intent

Add **real vertical play** to seeded procedural maps:

1. **Multiple floor levels** (story heights), not only small per-cell noise.  
2. **Connections** between levels: **stairs** and/or **slopes**.  
3. **Drop ledges** — intentional places to **jump / fall down** without using the stairwell (one-way or two-way with cost).  

**Gameplay goal:** King of the Spire energy — reading height, cutting angles, dropping onto ritual circles, forcing path choices (safe stair vs risky drop).

**Not a goal:** Full 3D voxel stacks, elevators, multi-building exterior, or flying free-cam combat.

---

## 2. What exists today (baseline)

| Piece | Reality |
|-------|---------|
| Grid | Flat 52×41 cells, `CELL_SIZE = 2.4` |
| Heights | `floorHeights: Float32Array` per cell; `FLOOR_STEP = 1.0` exists |
| Walk | `sampleFloorHeight` / `slideMove` / player snaps to floor Y |
| Jump | `FEEL.jumpSpeed ≈ 13`, gravity 28 → apex roughly ~3m if unobstructed |
| Walls | Tile Wall/Pillar/Void block XZ; height is mostly visual |
| Rooms | 2D rects + MST halls; water/fire shrines; ritual tiles |
| Mesh | `ArenaMesh` builds floors/walls from tiles + heights |

**Code judo lever:** heights already exist. Vertical expansion should **own story levels + connectors** in generation, then **harden walk rules** — not invent a second height system.

---

## 3. Design principles

1. **One height field** — `floorHeights[gz*w+gx]` remains ground truth. No parallel “floor index only” that can desync.  
2. **Connectors are data** — stairs/slopes/drops are first-class structures, not “paint heights until it looks right.”  
3. **Walk rules are pure** — generation produces data; `walkable.ts` decides legal steps. Combat/AI only query.  
4. **Jump-downs are intentional** — every drop is marked (tile or connector), never accidental 1-cell cliffs everywhere.  
5. **Seed stable** — same `seed` → same floors and connectors.  
6. **Keep files under control** — split generator phases if `DungeonGenerator` would exceed ~400–500 lines of new logic.

---

## 4. Vocabulary

| Term | Meaning |
|------|---------|
| **Story** | Discrete floor index `0..S-1` (e.g. 2–3 stories). Base story = 0. |
| **Story height** | World Y delta between stories, e.g. `STORY_RISE = 3.0` (must be ≤ comfortable jump-down; stairs span this). |
| **Connector** | Link between cells/stories: `stair`, `slope`, or `drop`. |
| **Stair** | Stepped walkable path (N cells) that changes height gradually; always walkable up/down. |
| **Slope** | Continuous ramp (same walk rule as stair for gameplay; mesh differs). |
| **Drop / ledge** | Edge where horizontal neighbor is walkable **below** by ≥ drop threshold; walk blocked across edge; jump/fall allowed. |
| **Balcony** | Walkable cell overlooking lower story (drop edge present). |

**Recommended defaults (tunable in FEEL or dungeon constants):**

```
STORY_COUNT_MIN = 2
STORY_COUNT_MAX = 3
STORY_RISE = 3.0          // world units between stories
STAIR_CELLS = 4           // cells to climb one story
MAX_WALK_STEP_UP = 0.55   // max ΔY for slideMove to accept adjacent cell (current FLOOR_STEP feel)
DROP_MIN = 1.2            // min ΔY to count as intentional drop (not micro-step)
JUMP_DOWN_SAFE_MAX = 4.0  // beyond this: lethal / heavy damage / hard fall (v1: clamp to safe)
```

Jump apex ≈ 3m → one story drop (`STORY_RISE = 3`) is **reachable** by jump from upper ledge if edge is clear. Two stories stacked drop (~6m) should be rare and marked dangerous (v1: avoid or soft-catch).

---

## 5. Data model

### 5.1 Extend tiles (minimal)

```ts
// dungeonTypes.ts — additive
Tile.Stair = 8   // walkable connector (or keep Room/Hall + flag)
Tile.Slope = 9   // optional mesh variant
// Drop is usually an *edge property*, not a tile fill
```

Prefer **not** overloading Void for open air over lower floors — use:

- Upper floor: walkable tile at high Y  
- Open air above lower floor: either empty void **with** lower floor cell still walkable at lower Y (single height field can’t store two floors in one cell)

### 5.2 Critical constraint: one height per cell

**Current model = 2.5D heightmap** (one Y per XZ cell). That **cannot** stack two walkable floors in the same grid column.

**Implications:**

| Approach | Pros | Cons |
|----------|------|------|
| **A. Heightmap stories (recommended v1)** | Fits existing `floorHeights`; small change | No true “room above room”; floors are **terraces** / split wings |
| **B. Multi-layer grids** | True stacked floors | Doubles tiles/heights, mesh, pathfinding; large rewrite |

**Spec decision for v1: Approach A — terrace stories.**

- West wing / water side may sit on story 0; east / fire on story 1; center arena on story 0 or 1.  
- Overlap in XZ is **forbidden** for two walkable stories (or upper must be non-walkable void).  
- Verticality comes from **side-by-side levels** linked by stairs/slopes and **ledges overlooking** lower terraces.

v2 can revisit multi-layer if product needs stacked dungeons.

### 5.2b Room story assignment

```ts
interface Room {
  // existing fields...
  story: number; // 0..S-1
}

interface VerticalConnector {
  kind: 'stair' | 'slope' | 'drop';
  // Grid endpoints (walkable cells)
  from: { gx: number; gz: number; story: number };
  to: { gx: number; gz: number; story: number };
  // Stair/slope: ordered cells from low → high
  path?: { gx: number; gz: number }[];
  // Drop: from upper cell facing neighbor lower cell
  dropEdge?: { fromGx: number; fromGz: number; toGx: number; toGz: number };
}

interface DungeonMap {
  // existing...
  storyCount: number;
  storyRise: number;
  connectors: VerticalConnector[];
}
```

Heights:

```
floorHeights[i] = room.story * storyRise   // for room floors
// stairs: lerp along path 0 → storyRise
```

### 5.3 Map display (overview)

Both the **character-select chart** and the **in-match mini-map** already share one paint path: `paintDungeonMap` (`src/ui/MapPreview.ts`) → CharSelect canvas + `MiniMap`. Vertical floors must extend that **single** path so the two charts cannot diverge.

Full UI rules: **§16 Map charts & F1…Fn floor indicators** (below).

---

## 6. Generation pipeline (PR-friendly phases)

Keep `generateDungeon(seed)` as orchestrator; extract pure helpers.

```
1. Place rooms in 2D (existing)
2. Assign stories (new)
3. Build MST / halls in 2D (existing), then lift halls to match endpoints
4. Carve connectors (stairs/slopes) between different-story neighbors
5. Mark drop ledges (balconies, overlooks)
6. Paint shrines / ritual / pillars (existing) — respect story heights
7. Spawns: player/opponent on different stories sometimes (config)
8. Validate connectivity + drop safety
9. Mesh build consumes heights + connector kinds
```

### 6.1 Story assignment (simple, good)

1. Sort rooms by `cx` (or cluster).  
2. Assign west third → story 0, middle → 0 or 1 (RNG), east third → story 1.  
3. Central arena: story 0 (main stage) with balconies from story 1 chambers overlooking it.  
4. Cap stories at 2 for first ship; optional 3 later.

### 6.2 Stairs / slopes

When MST edge links rooms with `|storyA - storyB| === 1`:

1. Pick door cells on each room.  
2. Route hall as today in XZ.  
3. Reserve a **stair run** of `STAIR_CELLS` near the higher room (or midpoint).  
4. Set heights along run: linear steps `k / STAIR_CELLS * STORY_RISE`.  
5. Tag cells `Tile.Stair` (or keep Hall + connector record).  
6. Slope: same heights, smoother mesh (one quad strip).

**Walk rule:** adjacent cells with `|ΔY| ≤ MAX_WALK_STEP_UP` are walkable (stairs meet this). Larger ΔY → not walkable horizontally (ledge).

### 6.3 Drop ledges (jump to lower floor)

After heights exist:

1. For each walkable cell, check 4-neighbors.  
2. If neighbor walkable and `height[me] - height[neighbor] ≥ DROP_MIN` and not part of a stair path → **drop edge**.  
3. Prefer drops that face open lower chambers (arena overlooks).  
4. Optionally clear a 1-cell “air” setback so drop is readable.

**Traversal:**

| Action | Rule |
|--------|------|
| Walk into drop | **Blocked** (`slideMove` treats high→low as wall if ΔY > MAX_WALK_STEP_UP) |
| Jump / fall over edge | Allowed: leave floor support → airborne; land on lower `sampleFloorHeight` |
| Climb up drop | **Blocked** unless stair/slope (no ledge grab in v1) |

This matches “jump to lower floors without stairwell” without free wall-climb.

### 6.4 Validation (fail-open regenerate or repair)

For seed `s`:

- [ ] All rooms reachable via walk graph treating stairs as edges (BFS on cells with step rule).  
- [ ] At least **one** stair/slope if `storyCount > 1`.  
- [ ] At least **N drop edges** (e.g. 3+) when multi-story, or flag `hasOverlook`.  
- [ ] No walkable cell with ΔY to neighbor between `MAX_WALK_STEP_UP` and `DROP_MIN` (ugly half-ledges) — snap or merge.  
- [ ] Spawns on walkable cells; path exists between player and opponent (may use stairs).  
- [ ] Drop height ≤ `JUMP_DOWN_SAFE_MAX`.

If invalid: bump repair (add stair) or re-roll story assignment once; keep seed deterministic (repair with same RNG stream).

---

## 7. Runtime systems impact

### 7.1 `walkable.ts` (canonical)

```ts
// Pseudo
function canStep(fromY, toY): boolean {
  return Math.abs(toY - fromY) <= MAX_WALK_STEP_UP;
}

// clearCircle / slideMove: for candidate cell, require walkable tile AND canStep(currentFloorY, cellY)
// When falling: sampleFloor under feet; if below, airborne until land
```

**Today** `slideMove` only checks walkable, not ΔY — **must change** or multi-story becomes walk-through-cliffs.

### 7.2 `PlayerController`

- Already samples floor and gravity.  
- Ensure: if next cell too high → blocked; if too low while grounded → either stop at edge or walk off into fall (prefer **stop at edge** when grounded and no jump; **walk-off** only if holding forward + past edge threshold OR jump).  

**Recommended feel:**

- Grounded + push toward drop → **edge stop** (like wall).  
- Jump toward drop → clear edge, fall.  
- Optional: short “mantle” none in v1.

### 7.3 Enemy AI

- `EnemyController` uses `slideMove` — inherits walk rules.  
- Prefer pathfinding later; v1: AI may get stuck on wrong story — **mitigation:** place enemy spawn same story as player for first ship, or simple “if stuck, teleport toward player via connector.”  
- Telegraphs / rituals: use full 3D positions (already have Y).

### 7.4 Rituals / abilities / pool walls

- Snap to floor Y remains valid.  
- Water pool walls use floor Y as base — OK.  
- Fireball floor impact uses `floorY` — OK.  
- No change required for ability systems if heights are correct.

### 7.5 `ArenaMesh`

- Floor quads at `floorHeights`.  
- Stair meshes: stepped boxes or ramp.  
- Drop edges: optional railing gap / darker lip for readability.  
- Walls: height from floor to `floor + WALL_HEIGHT` (already pattern).

### 7.6 Mini-map / char-select chart

See **§16** — not optional afterthought; part of V3/V4 ship criteria.

---

## 8. FEEL / combat implications

| Concern | Spec stance |
|---------|-------------|
| Drop damage | v1: **none** (soft land). v1.1: chip if fall > story. |
| Drop i-frames | none |
| High ground advantage | Soft only (sightlines); no auto damage mult |
| Ritual on balcony | Allowed if walkable |
| Cover | Pillars still 2D footprint; height occludes later |

---

## 9. Non-goals (v1)

- Stacked floors in same cell (true 3D multi-layer)  
- Ladders / vaults / ledge grab  
- Destructible floors  
- Story-specific lighting volumes (nice later)  
- Full navmesh AI  

---

## 10. PR plan (reviewable slices)

| PR | Work | Risk | Exit criteria |
|----|------|------|----------------|
| **V0** | Spec + constants + tests for `canStep` / edge classification (pure) | Low | Unit tests only |
| **V1** | Story assignment + height paint + walk ΔY gate in `slideMove` | Med | Flat seeds still work; multi-story walk doesn’t cross cliffs |
| **V2** | Stair/slope connectors in generator + mesh | Med | Seed has ≥1 stair; walk path up/down |
| **V3** | Drop ledge marking + edge-stop grounded; jump-down works | Med | Can jump from balcony to arena; cannot walk off accidentally |
| **V4** | Chart floors: height/story paint + **F1/F2/Fn** chrome (char-select + in-game) | Med | Both maps show floors; Fn switches focus; current floor follows player in match |
| **V5** | Spawn story variety, AI stuck mitigation | Low | UX polish |
| **V6** | Optional fall chip / 3rd story | Low | Tuned |

Do **not** merge V2 without V1 walk rules — cliffs become free teleports.

---

## 11. Code-judo / architecture notes (for review)

1. **Don’t** fork `PlayerController` movement into “vertical mode.” Extend `slideMove` + floor sample.  
2. **Don’t** store story only on rooms without writing `floorHeights` — mesh and gameplay must share one field.  
3. **Do** extract `assignStories`, `carveStair`, `markDropEdges`, `validateVertical` as pure functions with unit tests.  
4. **Do** keep connector list for debug/minimap even if heights alone are sufficient for walk.  
5. **Avoid** growing `DungeonGenerator.ts` past ~500–600 lines — split `dungeonVertical.ts`.  
6. **Tests:**  
   - `canStep` table  
   - Stair path: BFS low→high  
   - Drop edge: walk blocked, freefall from jump lands lower  
   - Seed determinism  

---

## 12. Success metrics

| Metric | Pass |
|--------|------|
| Determinism | Same seed → same heights + connectors |
| Connectivity | Player can reach opponent without jumps (stairs sufficient) |
| Expressiveness | ≥1 stair and ≥3 drop edges on multi-story seeds |
| Feel | Edge stop when walking; jump-down clears one story |
| Perf | No meaningful frame cost (same grid size) |
| Regression | Existing FEEL move/jump/ritual still green in tests |

---

## 13. Open decisions (product)

Resolve before V2 implementation if possible:

1. **Story count default:** always 2, or RNG 1–2 (some flat maps)?  
   - Recommendation: **70% multi-story / 30% flat** for variety.  
2. **Spawn stories:** always opposite wings vs sometimes same.  
   - Recommendation: opposite when multi-story.  
3. **Drop damage:** none vs light chip.  
   - Recommendation: **none** until combat pass.  
4. **Slope vs stair ratio:**  
   - Recommendation: stairs default; slopes for shrine approaches.

---

## 14. One-paragraph pitch (for PR description)

> Multi-story terraces on the existing heightmap: rooms assigned to story levels, stairs/slopes for walkable ascent, and marked drop ledges for jump-downs into lower arenas. Walk rules gain a max step-up so cliffs aren’t walkable; grounded movement edge-stops at drops while jumps still clear. No stacked floors in one cell (v1); pure generator helpers + `walkable` tests before mesh polish.

---

## 15. Suggested first implementation ticket

```
Title: V0–V1 vertical foundation
- Add MAX_WALK_STEP_UP + canStep / classifyEdge pure helpers + tests
- slideMove refuses step-up/down beyond threshold
- Optional: story field on rooms (default 0) without changing layout yet
```

---

## 16. Map charts & F1…Fn floor indicators

### 16.1 Shared paint path (code judo)

| Surface | Today | Vertical change |
|---------|--------|-----------------|
| Char select | `CharSelect` → `paintDungeonMap(canvas, dungeon)` on seed/chart | Same call; richer opts |
| In-game | `MiniMap.update` → `paintDungeonMap` + markers | Same + floor focus + chrome |
| Paint owner | `MapPreview.paintDungeonMap` | Extend opts; **do not** fork a second painter |

```ts
// MapPreview.ts — additive opts
export interface PaintDungeonMapOpts {
  maxPx?: number;
  markers?: MapMarker[];
  /** Focus story for F1/F2/Fn. null/undefined = composite “all floors” view. */
  focusStory?: number | null;
  /** When true (default for multi-story), tint by story/height. */
  showStoryTint?: boolean;
  /** Draw stair/slope/drop glyphs from dungeon.connectors. */
  showConnectors?: boolean;
}
```

Canonical story from height (when story not stored per-cell):

```ts
storyOfCell(d, gx, gz) = clamp(
  round(floorHeights[i] / d.storyRise),
  0,
  d.storyCount - 1
)
```

Prefer storing `story` on rooms + connector paths so stairs mid-height map cleanly to both stories for UI.

---

### 16.2 Visual language (both charts)

**Terrain base (keep brass chart):** existing tile FILL colors.

**Story readout (additive, not replacement):**

| Story | Chart treatment |
|-------|-----------------|
| F1 (story 0) | Coolest / deepest — slight blue-slate lift of base tile |
| F2 (story 1) | Warmer / higher — brass-leaning lift |
| F3+ | Continue ramp (parchment → soft gold); max 3 for v1 palette |

Implementation options (pick one, keep pure):

1. **Height ramp** — multiply or lerp base tile color by normalized `floorHeights / ((storyCount-1)*storyRise)`.  
2. **Story band** — discrete overlay alpha per `focusStory` / cell story.

**Recommendation:** discrete story band for readability at 2–3 floors; height ramp only as secondary contour (1px edge darken when neighbor lower).

**Connectors (always useful on charts):**

| Kind | Glyph |
|------|--------|
| Stair | Small chevron / step bars along path cells |
| Slope | Diagonal hatch |
| Drop edge | Tick marks on upper cell edge facing lower |

Water / fire / ritual colors stay dominant; story tint is subtle so shrines still read.

**Composite vs focused view:**

| Mode | When | Paint |
|------|------|--------|
| **All floors** | Char select default; optional “All” in match | Full grid; every walkable cell tinted by its story; connectors drawn |
| **Focus Fn** | Match after F-key / player floor; char select after click | Cells on focus story full opacity; other stories **dimmed** (e.g. 0.22–0.35 alpha) or ghosted outline only |

Dimmed lower/upper floors still show layout for orientation without implying walkable cross-stack (terrace model).

---

### 16.3 Character select mini-map preview

**Where:** existing center chart canvas (`CharSelect` seed / map panel), already regenerated when seed changes.

**Jobs of the chart:**

1. Show that this seed is **flat vs multi-story** at a glance.  
2. Show **where** high ground sits relative to water/fire spawns.  
3. Let the player **preview floors** before enter (read the arena).

**Default paint:** composite all-floors + story tint + connectors + spawn pips (you/rival).

**Floor UI chrome (char select):**

```
┌─────────────────────────────┐
│  Arena chart · seed 12345   │
│  [All] [F1] [F2]            │  ← storyCount buttons
│  ┌─────────────────────┐    │
│  │   paintDungeonMap   │    │
│  └─────────────────────┘    │
│  F2 terrace · stairs west   │  ← one-line status
└─────────────────────────────┘
```

| Control | Behavior |
|---------|----------|
| **All** | `focusStory = null` composite view |
| **F1…Fn** | `focusStory = n-1`; dim other stories |
| Status line | e.g. `2 floors · stairs · overlooks` derived from `dungeon.storyCount` + connectors |

- Buttons only render when `storyCount > 1`. Flat seeds: no floor strip (current look).  
- Clicking F-key **does not** change seed; only preview filter.  
- Spawns always drawn; if spawn story ≠ focus, draw spawn as **hollow ring** so player sees “rival is on F2” while viewing F1.

**Accessibility:** buttons `aria-pressed`; keyboard optional (1–n on chart focus later).

**Implementation touchpoints:**

- `CharSelect` state: `chartFocusStory: number | null`  
- On seed rebuild: reset focus to `null` (All)  
- Pass opts into `paintDungeonMap`  
- CSS: small F-chip row matching dive-table brass/foam chips (reuse char-select chip language)

---

### 16.4 In-game mini-map — F1 / F2 / F(n) indicators

**Where:** existing top-left `MiniMap` chrome (`mini-map-head` / legend).

**Jobs:**

1. Show **which floor you are on** without opening a menu.  
2. Let players **switch chart focus** to plan stairs / drops.  
3. Keep rival fog rules unchanged (fog still applies to enemy pip, not floor paint).

**Chrome layout:**

```
┌ Chart ──────── Fogged/Contact ┐
│  F1  F2  [F3]                 │  ← floor tabs; active = solid foam/brass
│  ┌────────────────────────┐   │
│  │  map + you/rival/sum   │   │
│  └────────────────────────┘   │
│  You · Rival · Summon         │
│  Viewing F2 · You on F1       │  ← if focus ≠ player story
└───────────────────────────────┘
```

**Labels:** always **F1…Fn** (1-based human labels). Internal story index stays 0-based.

| Indicator | Rules |
|-----------|--------|
| **Tab count** | `n = dungeon.storyCount` (1 → hide strip; 2 → F1 F2; 3 → F1 F2 F3) |
| **Active tab** | Focus story for paint (see below) |
| **You-on badge** | Optional small pip on the tab matching **player’s current story** (even if viewing another floor) |
| **Rival-on badge** | Only if rival revealed **and** known story; muted ember dot on that tab |

**Focus behavior:**

| Mode | How selected | Paint focus |
|------|----------------|-------------|
| **Follow you** (default) | On enter / soft reset / round start | `focusStory = storyOf(player)` auto-updates as you climb/drop |
| **Pinned Fn** | Player presses **F1 / F2 / … Fn** (or clicks tab) | Focus fixed until **F** same again or “follow” toggle |

**Keyboard (in-match):**

| Key | Action |
|-----|--------|
| **F1** | Focus story 0 (label F1) |
| **F2** | Focus story 1 |
| **Fn** | Focus story n-1 (only if `n ≤ storyCount`) |
| **F** alone or **F0** | Optional: return to **follow you** (document one; recommend **double-tap F1** is bad — use **Home** or click “You” tab). **Recommendation:** third control **“You”** chip resets follow mode; F1–Fn always pin. |

**Conflict with browser F-keys:** F1 often help.  

- Prefer **in-chart click targets** as primary.  
- Keyboard: use **Digit row with modifier** if F-keys fight the browser — e.g. **Alt+1 / Alt+2** for floors, labels still **F1/F2** on the UI.  
- Spec UI copy stays **F1/F2/Fn**; binding table:

```ts
// Proposed (document in bindings later)
floorFocus1 → 'Digit1' + alt  OR  'F1' if preventDefault works in pointer-lock
```

**Product call (open):**  
- **A)** F1–Fn keys with `preventDefault` while match live + pointer lock  
- **B)** Alt+1…n only; on-screen labels still F1…Fn  

**Recommendation:** **B** for fewer browser fights; chrome always shows F1/F2/Fn.

**Markers vs focus:**

- You / rival / summons: always plotted if data allows; if entity story ≠ focus, draw **hollow** pip + small story tag (optional).  
- Fog of war: still omit rival when fogged; floor tabs do not reveal rival.

**Status line examples:**

- `F1 · Follow`  
- `View F2 · You F1`  
- `F2 · Contact` (combine with enemy reveal)

---

### 16.5 Data needed on `DungeonMap` for charts

Already proposed: `storyCount`, `storyRise`, `connectors`.

Additionally for cheap UI:

```ts
// Optional cache filled at generate time
storyOfCell: Uint8Array; // length width*height, 0xff = non-walkable
// OR derive each paint from floorHeights / storyRise
```

v1: derive; if paint cost shows up, cache in generator.

---

### 16.6 Implementation touchpoints

| Module | Change |
|--------|--------|
| `MapPreview.paintDungeonMap` | Story tint, focus dim, connector glyphs |
| `MiniMap` | Floor tab row, focus state, follow-you, status text; pass opts |
| `CharSelect` | Floor chips under chart; `chartFocusStory` state |
| `MatchHudPresenter` / `GameplayInputRouter` | Floor focus keys (if keyboard); pass player story into MiniMap frame |
| `MiniMapFrame` | `playerStory?: number`; `focusStory?: number \| null`; `followPlayerFloor?: boolean` |
| CSS | `.mini-map-floors`, `.mm-floor`, `.mm-floor.is-active`, `.mm-floor.has-you` |

**Pure helpers (testable):**

```ts
// mapStory.ts
export function storyFromHeight(y: number, storyRise: number, storyCount: number): number
export function labelForStory(storyIndex: number): string  // "F1", "F2", ...
export function shouldDimCell(cellStory: number, focus: number | null): boolean
```

---

### 16.7 Acceptance criteria (charts)

| # | Criterion |
|---|-----------|
| C1 | Flat seed (`storyCount === 1`): charts look as today; no F-strip |
| C2 | Multi-story char select: All/F1…Fn chips; All shows full tinted map; Fn dims others |
| C3 | Spawns visible on All; hollow if off-focus |
| C4 | In-game: F-tabs count matches `storyCount`; follow-you updates when climbing stairs / landing drop |
| C5 | Pin Fn keeps view when player moves to another floor; status shows mismatch |
| C6 | Stair/drop glyphs visible in both charts when `showConnectors` |
| C7 | No second paint implementation; one `paintDungeonMap` |
| C8 | Fog rules unchanged |

---

### 16.8 PR mapping

| Spec | PR |
|------|-----|
| `storyFromHeight` + paint tint/dim + connectors | **V4a** (can start after V1 heights exist) |
| Char select floor chips | **V4b** |
| In-game F-tabs + follow/pin + frame fields | **V4c** |
| Keyboard Alt+1…n | **V4d** optional |

---

_Canonical path: `VERTICAL_DUNGEON_SPEC.md` at repo root._
