# Changelog

## Unreleased

- **Plant:** `sampleFloorHeight` without `bodyY` no longer rejects decks more than 14m below a synthesized body Y.
- **Y store:** grounded walk steps inside `MESH_STEP_BUDGET` stay grounded and seat; tight stick remains for continuous contact.
- **Typecheck:** ship `tsc` is green (hy4 toy THREE surface, unused locals, test fixtures).
- **Tests:** leftover mapGen shell labs (`shellFloorPads`, `shellFrames`, `shellPaths`) move to `npm run test:legacy`; ship seed sweep gets a 60s timeout; crow orbit Y clamps at 1.7m.
- **Docs / CI:** README + HUD hints match live binds; map ship path note is hy5; GitHub Actions runs typecheck + ship tests; `.env.example` for fal/Meshy keys; `@types/node` so CI typecheck sees `node:fs`.

## v0.41.1 — LOS floors, endcaps, ritual plant, spawn clear

- **LOS:** walkable floor slabs are primary occluders (cam under multi-story
  decks enables shell dither tube).
- **Walls:** height-mismatch endcaps — tall hang next to short parapet gets
  end face + solid plug (plan degree alone left upper sides open).
- **Ritual 1–3:** mesh plant without bodyY used fromY=40 + maxDrop=14 and
  missed ground decks; maxDrop reaches lowestFloorY; ritual start passes
  feet bodyY.
- **Spawn:** after Rapier build, nudge player/opponent off wall keep-out
  (`ensureDungeonSpawnsClear`).

## v0.41.0 — jump reliability + vertical mesh solid

- **Jump input:** `jumpPressed` edge (like dodge) via InputMap queue; Space
  preventDefault; no held-edge smuggle. Buffer + coyote in FEEL; body arms
  buffer from press only (`jumpHeld` removed).
- **Vertical solid:** `meshVertical.resolveFeetAndHead` — ceiling/underside
  clamp + feet-disk plant; FighterBody applies once after Y integrate.
- **Plant / slide:** feet disk (center+4); slide plant-gate requires support
  within step of bodyY (floor+wall crowns), not floorOnly/any-floor-in-14m.
- **No rising re-plant:** air land only when `vy ≤ 0` (high-Hz jump cancel).
- **Housekeeping:** THREE.Timer (Clock deprecated); drop DRACO setDecoderConfig;
  favicon.svg.

## v0.40.1 — LOS shell opaque dither

- **LOS shell ghost:** opaque dither discard (no full-mesh transparent). Tube
  only when `findPrimaryOccluders` hits cam→player — not distance. Fixes far
  walls past the player vanishing while a near wall is see-through.

## v0.40.0 — Rapier mesh collision + present restore + FPS stack

- **Physics: cannon-es → Rapier** (`@dimforge/rapier3d-compat`). Same mesh
  plant / occupy / slide contract; floor+wall group filters preserved.
  `initMeshCollision()` before arena build (WASM). `meshCollision.ts` is the
  home; `cannonCollision` re-exports deprecated aliases.
- **Camera:** minimal — mouse only mutates yaw/pitch; one orbit place +
  lookAt per frame. No OrbitControls.
- **FPS (60 target):** no shadows / ACES; hy5 shell frustum cull; HUD dirty;
  minimap 15 Hz; `?perf=1` phase split. **Bodies/combat:** robe cloth 30 Hz;
  enemy repath 0.55s; fireball lean; submarks bodyP / enemyAI / statusAir.
- **Present restore:** split hy5 floor/wall visuals — floor grass/dirt
  (`createFloorShellMaterial`) + wall rock (`createCliffMaterial`); wall UVs
  run×height. Flora + structure props back (no prop shadow cast). Skybox via
  map palette. Basic fighter shadows (512). Async albedo bind via
  `notifyTextureReady`.

## v0.39.0 — grounded FPS stack + free-end plugs + joint clip

- **FPS occupy:** grounded capsule = 2 Y slices (feet+torso); airborne keeps
  full 5-slice so parapet jump-through stays blocked. Cardinals first per
  slice (early reject skips diags on face hits). `cannonSlideMove` threads
  `grounded` into `cannonCanOccupy`.
- **FPS plant:** grounded short chain; skip wall-group cast when floor wins
  for sure; slide plant-gate is floor-only. FighterBody passes `grounded`.
- **FPS AI:** EnemyLocomotion jump/chase floor samples → heightfield (mesh
  plant stays on FighterBody feet only). Matches minion policy.
- **FPS present:** overhead fade caches mesh list (hy5 empty = free);
  DPR cap 1.0 (was 1.25).
- **Free-end plugs restored:** solid collision plugs on free ends again
  (paper end faces were walk-through under Trimesh keep-out). Plug free
  depth capped at 0.22m so doorway jambs stay passable.
- **Joint mask/clip:** each multi-wall vertex builds an XZ **cross-section**
  of the four vertical edges (walk/void × each segment). Clip only geometry
  that extrudes past that prism into walk (project onto walk faces). Inside
  the four-edge connection is left alone.

## v0.38.0 — hy5 upright walls + plant crowns + jump clear

- **hy5 walls:** remove 5u floor-facing joins; upright shells only. Interior
  mask clips wall mass entering walkable space. Free ends get **flat faces**
  (no semicylinders)
- **Parapet plant:** wide wall crowns in the floor collision group so jump
  landings on wall tops stick; lateral stays rim slabs
- **Jump apex:** wall height (`WALL_DEFAULT_H` 3.75m) + 0.25m → 4.0m clear
- **FPS slide:** single-axis move = 1 occupy max (no full+axis duplicate)
- **FPS wall collision:** upright box slabs only (visual profile separate);
  free-end plugs retired from cannon
- **FPS present:** no random flora / structures; shadows off on map key

## v0.36.0 — wider plan + solid endcaps / plant tops

- **Plan +50% width:** `HY5_XZ_SCALE = 1.875` (floors/corridors/pads);
  heights stay at `HY5_Y_SCALE = 1.25` (story rise, doors, parapet)
- **All-face lateral:** steep rays hit floor **and** wall groups (void walls,
  walk walls, floor rims) — not walk-side-only
- **Plant body gate:** skip surfaces >~1.15m above feet (no story teleport)
- **Plant on floor tops:** floor prism winding was inverted so cannon hit the
  underside first — plant now takes highest support face (|ny|); tops face +Y
- **Semi endcaps include full join:** free-end revolve uses lip + 5u cove +
  upright (was upright-only → walk-through at joint band)
- **Solid free-end plugs:** collision walls add box plugs filling hollow semi
  volume; diagonal lateral rays; ENDCAP_SEMI_SEGMENTS 5→10

## v0.35.1 — FPS stack (exact collision kept)

- DPR cap 1.25, no AA, BasicShadowMap 512, arena FrontSide
- Slide plant 1+1 rays (was ~6+3); lateral exterior-first pass
- FighterBody same-XZ plant cache

## v0.35.0 — hy5 collision = visual shell + wall coverage

- **Void walls:** exterior-only bury + path.hw corridor hits (no mid-on-rim fat
  bury). Restores walls on pad lobes cut off by corridor tails
- **Collision = exact visual floors/walls** (cloned merges). No box-slab twin /
  half-segment densify. Cannon plant = floor group, lateral = wall group
- **Plant medium ground:** floors win under feet; wall tops landable when body
  is within ~1.15m of the crown (no apex→hallway teleport)
- Collision meshes off scene graph; seed 42 live walls frozen at **657**
  (`selectLiveWalls` single path)

## v0.34.0 — reset hy5 map gen to v0.33.10 topology

- **Start over:** restore `src/dungeonHy5/` from `34eac93` (presentation weld only;
  pure void-neighbor walls; no freeRim past / hang / coplanar judo stack from 0.33.11–15)
- Drop post-0.33.10 freeRim tests and free-run pad-graze void exceptions
- Keep **deep-clone** of gradeStations (s² scale bug) — scale still 1.25; not a void rewrite
- Ship / cannon / mesh-only path unchanged outside hy5 gen

## v0.33.15 — restore wall coverage (freeRim pad graze)

- **Root cause:** freeRim center past pad but L/R rails still on pad → void buried free-run walls at freeRim (huge rim gaps / black holes)
- **Void policy:** corridor **free-run** edges no longer bury for open-pad coplanar graze; **tails** still bury over pads (no pillars)
- freeRim past baseline 0.75m + push until rails clear (control points); tiny hang fragments seal fully (no door-only cliffs)
- Integrity: free-run void ratio ≥ 88% across seeds

## v0.33.14 — void-neighbor walls / cliffs match hy5 ruleset

- **Corridor sample:** stop treating meter constants as `hwSlack` (`path.hw × 1.35` fat bury). Void/height use `hwSlack=1` + small inflate so freeRim rails keep walls
- **Coplanar join:** restore `COPLANAR_JOIN_M = 0.22 × scale` (was hard 0.45 — over-buried void-neighbor edges)
- **Hang / cliffs:** remove freeRim-tail hang mask — tails share pad Y and were turning room-over-room cliffs into short parapets. Intermediate free-run/slope still wins `nearestForeignFloor` (no punch-through)
- Tests: hangs reach lower pad (bottom within 0.25m); multi-story hang count floor

## v0.33.13 — freeRim code-judo: pad lip + scale lock

- **Judo 1:** hy5 freeRim past pad exit is `HY5_FREE_RIM_PAST_M = 0.25` (unit densify), hard-capped so landings sit on the lip not 5–8m out
- **Judo 2:** g0/g1 still re-lock to freeRim after free-run reshape (spine verts unmoved); **fixed** shallow `gradeStations` clone sharing `c/L/R` with `stations` so `applyHy5WorldScale` no longer multiplies grade verts by s²
- **Judo 3:** no densify/void/wall-density retune — integrity test asserts freeRim edge dist & grade lock stay near pads after scale
- That s² drift was the real “corridors don’t meet floors” after scale (lab/ship same topology)

## v0.33.12 — freeRim stays near pad (corridor↔floor connect)

- Lab and ship already share the same hy5 IR/mesh; ship looked “disconnected”
  because freeRim could sit far past the pad after over-push / grade drift
- Cap freeRim to ~pastM past pad exit (no 5–8m flyaway)
- Re-lock g0/g1 to freeRim after free-run reshape (spine verts unchanged)
- Ship visual smoothness still differs only in materials/lights (not topology)

## v0.33.11 — ramp freeRim exterior (tails into rooms)

- freeRim snap **guarantees** exterior of pad mesh (concave re-entry + cell round-trip)
- Flat tails s≤g0 / s≥g1 stay at pad Y so slopes connect rooms
- No densify/void reshape — integrity tests for tail meters + pad landings

## v0.33.10 — presentation weld only (restore map integrity)

- **Stop reshaping for lighting.** Reverted mouth inject, loft clip, openRim wall
  rebuild, coplanar retunes, and floor↔wall weld that broke wall density/collision
- **Weld rule:** within floors / within walls only; 1 mm eps; no densify/void changes
- **Integrity tests:** void edges → walls ratio, full corridor stations, wall T constant
- Collision mesh again matches the same un-mutated shell topology

## v0.33.9 — void walls + shared rims + floor–wall 5u join

- **Shared open rims:** densify once; floors inject mouth joints; walls rebuild edges from same rims (walls no longer float off floor mesh)
- **Mouth inject:** insert on nearest edge (stop relocating far verts — that stole wall edge length / “width”)
- **Void policy:** tighter coplanar join (0.22m) so freeRim rails keep walls; short parapets extrude from 0.08m
- **Floor–wall 5u join:** full-shell weld + **creased normals** (48°) so lip/rim lighting is continuous without 45° uprights

## v0.33.8 — continuous floor joint lighting (mouth weld)

- Floor weld was a no-op at pad↔corridor mouths (loft/pad verts never coincided)
- Clip coplanar loft samples **inside** pads (pad owns that floor — no dual skin)
- Snap mouth loft L/R onto pad rim and inject exact verts into pad densify ring
- Floor merge weld eps 2mm so shared mouth verts average normals like wall segs

## v0.33.7 — continuous shell lighting (weld wall/floor verts)

- Wall segments were concat-merged without welding → each plank lit as its own
  object under directional light (`computeVertexNormals` only averages shared *indices*)
- **Weld within floors** and **within walls**, then join buckets without weld
  (keeps hard floor/wall edge)
- Map reads as one continuous shell, not 600 independent wall cards

## v0.33.6 — FPS plant/shadow + segment densify parity

- **Plant:** mesh-authoritative uses 1 sample (no smooth×5 cannon spam)
- **Minions/AI:** heightfield plant + tile slide (`meshCollision: false`)
- **Shadows:** hy5 arena `castShadow=false`; key map 1024
- **Lateral:** 4 cardinal dirs × 2 iters (was 8×3)
- **`SEGMENT_WORLD_M`:** post-scale deck/floor densify matches path station step
- Tail length regression test on freeRim head/tail spans

## v0.33.5 — wall lateral: no suck-into-shell

- Lateral depenetration **ignores face winding** (DoubleSide normals pointed into solid)
- Exterior: place body on probe-origin side of hit (`hit − dir · radius`)
- Interior sandwich: opposite faces within shell span → eject through nearer face
- Regression test: outside both sides of a slab; slide cannot enter solid

## v0.33.4 — scale fix + KO collision + FPS plant

- **One meter space after scale:** doors, parapet, void probe, miter eps, seal arc, corridor Y half-width all ×`HY5_WORLD_SCALE`
- Densify uses `d.cellSize` (unit IR), not live scaled `CELL_SIZE`
- **Ship collision:** `buildMeshAuthoritativeCollision` only — no free-plan bake/soup/panels
- **Knock OOB:** airborne `cannonSlideMove` skips plant gate (leave mesh → void)
- **FPS:** plant is chained `raycastClosest` only (no `raycastAll`); 8-dir lateral; scratch Vec3 reuse

## v0.33.3 — map scale +25%

- **`HY5_WORLD_SCALE = 1.25`** — ship arena 25% larger than unit hy4 lab
- Bake densify in unit space, then `applyHy5WorldScale` on plan/Y/paths
- Live `CELL_SIZE` / `STORY_RISE` / wall thickness / join lip track scale

## v0.33.2 — mesh-only traversible (cannon sole solid)

- **Philosophy:** anything on the continuous mesh above lowest floor is traversible
- **No** walkable-tile / heightfield ghost floors on ship plant or slide
- Cannon Trimesh only solid — wall panel ghosts removed
- `cannonSlideMove` for mesh-only XZ; plant via bodyY ray
- Void freefall when mesh plant is null

## v0.33.1 — joint walls / shadow / gravity / FPS

- Wall panels: only real uprights (≥1m tall) — stop floor-slab lips as invisible walls
- Lateral: filtered panels, not full Trimesh ray spam
- Plant: prefer upward faces on cannon raycastAll
- Shadow: polygonOffset + stronger bias/normalBias
- Gravity: 28 → 38 (less floaty)

## v0.33.0 — hy5 sole ship + cannon Trimesh (every face)

- **mapGen off ship:** `generateDungeon` → `generateHy5ShipDungeon` only
- **Present:** pure continuous hy5 mesh (`hy5Arena`) — no free-plan shell on ship
- **Collision:** `cannon-es` static Trimesh from full shell — every triangle is solid
- Plant + lateral probes raycast the cannon body; void when no hit
- mapGen kept under `world/mapGen/` for offline tests only

## v0.28.3 — hy5 thick shells + free-end semicylinders

- **`HY5_WALL_T` = 1m** void-side shell (hy4 stays 0.35); **`SEGMENT_M` = 1m**; **`MIN_EDGE_M` = 0**
- Free ends only (degree &lt; 2): **5-seg semicylinder** endcaps — revolve upright shell about mid-thickness, free half out; wall-body connection unbeveled
- No residual seals, endcap slopes, drop joints, or cliff tails

## v0.28.2 — hy5 hang above rooms + up-to-ceiling + doorways

- **Hang down** only from **open room** rims when the **first** floor below is a **room pad** (intermediate corridors cancel hang — no punch-through; no min drop length)
- **Up** and **down** both stop at nearest foreign floor of any kind (open / flat / slope)
- **Doorways** on hang rims: **2.5m tall × 2.5m wide**; ≥1 per hang component, every ~12m of seal
- Hang profile −Y; up walls still +Y
- **Void fix:** drop free-run pad “rim graze keep” that left interior π-fins; corridor ribbon bury tightened

## v0.28.1 — hy5 wall joints, mouths, nearest ceiling

- **Miter** shared into at wall vertices (tapered joins, not dead-stop butts); exterior >180° gets longer miter
- Void: free-run keeps shallow pad graze (no mid-curve slots); deep free-run still buries; open mouths also void when rim mid is on coplanar corridor ribbon
- No blind short-rail merge (that built bulkhead chords at ramp freeRim)
- Wall height: **nearest** deck above border (not highest story) so lowest-story walls stop at intermediate slopes; into-walkable samples only; open rims also probe exterior for adjacent ramps

## v0.28.0 — hy5 architecture campaign

Structural cleanup from full hy5 code review (void-neighbor + pad Y lock held):

- **P0** freeRim sacred (no grade expansion into pad); `d.paths` baked once
- **P1** `path/` split (spine/grade/freeRim/build); path owns `corridorFloorYAt`; `union` → `experiments/`
- **P2** uniform `HY5_FLOOR_WALL_JOIN` 0.6m (no corner graph); simpler wall height via `corridorFloorYAt`
- **P3** `geom2.pointInPoly`; deck no longer imports mesh
- README matches void-neighbor + full loft; graphify rebuild for minor

## v0.27.9 — pure void-neighbor walls + ramp pad Y lock

- Wall extrude gate is **only** void-neighbor: mid/exterior coplanar foreign floor → no wall (no door bands, freeRim hacks, pad-depth heuristics)
- Floor–wall join **widens** at exterior corners >180° (no inset rim samples to round them)
- Ramp endpoints snap to **linked open pad Y** exactly; landings `s≤g0` / `s≥g1` pinned so mouths stay coplanar under strict void
- Tests: pad Y lock on slopes; 15 hy5 cases green

## v0.27.8 — story walls to neighbor floors

- Wall height: **base = border Y**, **top = highest neighbor floor Y**, else **3m**
- Slopes count via path ribbon/rails (not thinPoly only)
- Void joins **coplanar only** — overhead ramps no longer strip near rails
- Wall tops tuck into floor slab above (`−FLOOR_H + 0.04`)

## v0.27.7 — curved flat-Y corridor tails

- `tailsLinear` densify: **Hermite** center→freeRim tails G1-match free-run
  (no hard straight kinks at freeRim); Y still flat via gradeT0/T1
- Stronger free-run turn flatten so inner-rail pitch stays ≤45° with curved tails
- Slope / flat / room mouths blend in plan instead of broken linear stubs

## v0.27.6 — hy5 loft pitch + wall mouths + pad floors

- Free-run **inner-rail ≤45°**: min turn radius for grade + heading flatten
- Corridor walls on **full ribbon**; void drops through pads (no freeRim wall gap)
- Open mouths: exterior void + centerline±hw door band (no fat-outline chew)
- Pad floors: smooth full prism (dropped grid CSG — holes/jagged walls)
- freeRim snap past open mesh +1m; freeRim→freeRim grade with minRun budget
- Tests: edge pitch ≤45°, door void, hy5 path/deck

## v0.27.5 — hy5 freeRim mouths + 45° loft max

- FreeRim snapped to open **mesh** exit + 1m (blob outlines, not bare ellipse)
- Free-run grade = freeRim→freeRim with hard **≤45°** pitch (`minRunMeters`)
- One loft for all corridors; walls free-run only (inset off freeRim joints)
- Void mask: denser polys, into-own-floor cull, rising mid-over-pad burial
- Path: center → freeRim → wind free run → freeRim → center; Y = y(s) only
- Tests: pitch ≤45° on seeds 42 / 72637823 / 7

## v0.27.4 — real slope wind + no mouth bulkheads

- **Why 0.27.3 failed:** short spans forced `lobes=1`; maxArc force-straight; hy5 L↔R endcaps walled free-rim doors
- `windingWaypoints({ preferWind })` — softer amp R, amp step-down before straight, 2-lobe on short grades
- Free-rim score prefers longer chords for XZ room
- Removed slope mouth endcaps (doorways open via shell join)
- Tests: seed 42 must wind; ≥50% of slopes across seeds show lateral amp

## v0.27.3 — slope grades wind like flat halls

- Grade body uses `windingWaypoints` (same spine builder as flats)
- Path: center → freeRim → **wind grade** → freeRim → center
- Straight rim→rim shot removed; self-clear on grade body only
- Hy5 densifies the new IR automatically

## v0.27.1 — hy5 single-deck walls (real one-pass)

- **One `buildFloorDeck`**: all opens + flats + slopes from the same path geometry
- Walls: single edge list → void against whole deck (Y look-up) → height clamp under decks above
- Fixes: stacked ramp gaps, flat walls punching ramp floors, separate room/corridor/ramp wall passes
- Lab only

## v0.27.0 — hy5 lab: union floors + single-path corridors

- **New** `dev:hy5` / `hybrid5.html` — mesh policy rewrite on hy4 IR
- **(1) Single path:** all corridors linear-densify waypoints; outline = rails = floor
- **(2) Per-story union:** open + flat corridors → occupancy grid; walls only on exterior boundary (room↔corridor joins open by construction)
- **(3) Slope ribbons:** loft floor + L/R rails; mouths into pads / story unions; ramp overhead drops lower walls that would punch
- Hy4 unchanged at `dev:hy4` for A/B
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.22 — void look-up hard ceiling (restore walls under upper story)

- Root cause: Y column ceiling had +0.02 eps → colHi=5.01 included pure y=STORY_RISE pads
- Upper-story footprints then masked every lower rim under them → missing walls
- Hard ceiling at edgeY+STORY_RISE−0.01 (no upward eps); ramps spanning the column still mask
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.21 — void wall mask looks up to story above − 0.01m

- Wall void test Y column is now `[edgeY, edgeY + STORY_RISE − 0.01]`
- Ramp/deck footprint above a rim masks the edge so walls don't punch through ramp starts
- Pure next-story pads at exactly +STORY_RISE still do not mask lower walls
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.20 — restore free-rim joins; fix self-clear false positives

- **Bug:** `pathXzClearsMeters` used skip==clear → every smooth bend failed (chord < arc)
- That nuked flat winds and forced collinear slopes → free-rim mouth joins died
- Non-local skip is now 2× clear (hairpins still fail; gentle wind + free-rim elbows pass)
- Free-rim void mouths restored; prefer void+self-clear when available, never collinear-kill joins
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.19 — hy4 corridor ribbon self-clear at gen

- Min internal turn radius already scales with full ribbon width; wind rejects self-touch
- Free-rim slopes (`center→rim→rim→center`) now gate on `pathXzClearsMeters` (≥ full width)
- Kinked free-rim polylines fall back to collinear A↔B mouths (monotonic, always self-clears)
- Test: all corridor spines stay ≥ full ribbon width apart in plan
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.18 — hy4 self-cross suppress tightened (corridor walls restored)

- Self-cross wall drop only when rail mid is **inside** another arm (d ≲ hw), large Δs, similar Y
- Prior 2·hw radius wiped all corridor walls on compact winding maps
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.17 — hy4 corridor self-cross wall suppress (no orphans)

- Suppress corridor walls near **non-local** centerline (figure‑8 / overlap zone)
- Clears orphan stubs that still saw a false void pocket between arms
- Own-poly exterior check kept; spine proximity is the reliable cross detector
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.16 — hy4 void test counts own floor on exterior (self-cross)

- Exterior sample checks **own** surface poly too (mid still ignores own)
- Stops wall extrudes through corridor self-intersections (figure‑8 / overlapping ribbon)
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.15 — hy4 pure void-neighbor walls (no mouth logic)

- **Only rule:** wall iff mid exterior touches void at edge Y (Y-slab foreign floors)
- **Removed** mouth wedges / disks — connections open when exterior hits corridor/neighbor floor
- **No edge-split** — whole densified edge keep/drop (kills random tooth gaps)
- Continuous corridor rails; no meet-clip
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.14 — hy4 wall-if-void (Y-slab) + thin mouth wedges

- **Primary rule:** wall every densified segment whose exterior **touches void**
- **Y-slab:** foreign floors only mask when edge Y overlaps their slab
- **Fine-tune:** open rims mask vs other opens only; thin free-rim mouth wedges for doors
- Corridor rails continuous; mask vs all floors (flat-tail burial)
- Open rim coverage ~0.97; tests 29/29
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.13 — hy4 shell-minus-mouth (no void-probe shred)

- **Invert wall model:** open rooms extrude full densified rims; cut only mouth **wedges**
- **Corridor rails continuous** (no station stride); suppress only when buried in linked open pads
- Drop void-probe primary gate + fat mouth disks (gap factory)
- Test: open rim coverage ≥ 0.9 after door cuts
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.12 — hy4 continuous shells + connector mouths

- **No meet-clip** — parallel slope/room walls no longer delete each other (gap source)
- **Connector mouth apertures** from free rims open doors for open + corridor owners
- Keep **Y-slab void** + edge-split; corridor slabs still span y→yEnd
- Ready path for cliffs/caves: same aperture + Y-slab model
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.11 — hy4 wall Y-slab void + edge split

- **Occupancy:** floors are Y-slabs (`yLo…yHi`); slopes span `y→yEnd` so upper mouths see the ribbon
- **Edge-split:** void sampled along each edge; only void-facing runs extrude (fixes door gaps)
- Stacked flat pads no longer strip walls above (Y-slab, not all-XZ)
- Spatial meet-clip + thinned occupancy polys for speed
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.10 — hy4 wall void-neighbor mask (same-story)

- **Wall policy:** extrude only where exterior has XZ void neighbor; mask/clip otherwise
- **Same-story only:** stacked story-0 pads no longer strip walls on story 1/−1
- **Full corridor rails** (incl. flat tails); slope segments tag story from floor Y
- Meet-clip keeps higher priority of co-located survivors
- Lab only — ship mapGen / hybrid / hy3 unchanged

## v0.26.9 — hy4 corridor-first (void slopes + mouths)

- **Hy4 lab** (`dev:hy4` / `hybrid4.html`): junctions → open rooms → flat MST + adjacent-story slopes
- **Slopes:** free outer-rim mouths; flat tails `center → rim → grade → rim → center`; straight void grade body
- **3m walkable void:** if |pathY − roomY| < 3m, plan stays ≥ 3m outside that pad (no cut-through)
- **Walls:** grade-body rail extrudes only; meet-clip + mouth mask open corridor↔pad joins (flat/slope parity)
- Extrude / 5u cove / bevel same mesh language as hy3
- Ship mapGen / hybrid / hy3 unchanged

## v0.26.8 — hy3 ribbon slopes (meander + min width/turn)

- **Hy3 inter-story slopes** use ribbon math: `P(s,w)=C+n·w`, `Y=y(s)` only, level L/R
- **XZ meander** on slopes with constant centerline grade; edge path lengths need not match
- **Min full width 3m**; min centerline turn radius scales with width (`R ≥ hw/0.32`)
- Denser loft + path smooth so bends don’t read as flat outer / cliff inner segments
- Lab only (`dev:hy3` / `hybrid3.html`) — ship mapGen/hybrid unchanged

## v0.26.7 — hybrid nearest winding corridors (any story)

- **Nearest graph across any story:** MST + absolute nearest + short chords (not same-story-only + far ramps)
- **Winding spines:** cubic S-curve waypoints (`spine.waypoints`) instead of single chord bulge
- **Cross-story rise:** `y→yEnd` can span one or more story bands; floor/walls track continuous grade
- Rim Y continuity bias so winding folds don’t stair-step wall seats
- **Ship path** unchanged

## v0.26.6 — hybrid flat/slope corridor mouth mask+clip parity

- **Mask + meet clip** on wall extrudes now open mouths for sloped corridors the same as flat
- Cross-story: corridor↔`linkA`/`linkB` pads interact (same-story still always; unlinked stacks left alone)
- Prior gate was same-story only — inter-story endcaps never stopped and walls punched through mouths
- **Test:** `slopedCorridorMouthMaskCount` parity across seeds

## v0.26.5 — hybrid corridor rooms connect floors (sloped Y)

- **Vertical links are corridor rooms:** `makeCorridorRoom` sets `yEnd` when pads differ in Y (`FORCE_STORY_RAMP` per story pair)
- **Floor loft:** wall→wall strips along spine (`buildCorridorRails`) — not closed-rim triangulation bands
- **Level L/R:** continuous spine arc-length Y (same t left/right); grade only along the run
- **Walls follow grade:** plan-path ExtrudeGeometry + bevels, then Y-shear so lip/cove/wall track floorTopA→B (upright, no stair jumps)
- **One room type:** no cliffs / no parallel pathway mesh; `corridors[]` empty
- **Tests:** multi-level slopes, continuous rim Y, wall-to-wall loft

## v0.26.4 — hybrid force blob rooms (no circle/box collapse)

- **All open pads** use `shape: 'blob'` (no ellipse/circle/diamond rolls)
- **Stronger blob rim** harmonics so footprints read irregular, not soft ovals
- **Eccentric rx/rz** + random plan rotation so pads vary in XZ silhouette
- **Ship path** unchanged

## v0.26.3 — hybrid no mid-room pillar plateaus

- **No mid-room pillars:** open pads stay flat — pillar pockets no longer place or extrude tall floor prisms in room centers
- Placement off (`PILLAR_POCKET_CHANCE = 0`); mesh/wall paths skip pillar shells
- **Ship path** unchanged

## v0.26.2 — hybrid walls stop extrude after two walls meet

- **Meet stop:** when two wall edges from different pads fully co-locate (both ends), keep higher-priority only (open room > corridor)
- **Past-meet stop:** edge mid inside another same-story pad floor → no extrude
- Floors stay full rims; beveled floor-facing joints unchanged
- **Ship path** unchanged

## v0.26.1 — hybrid floor-edge walls: full rim + bevel joints

- **Every densified floor rim segment** gets an ExtrudeGeometry wall (closed rims; door cuts no longer skip edges)
- **`bevelEnabled: true`** on every wall segment (endcaps joint to neighbors; forced min bevel when short)
- **Floor-facing joints only:** 5u cove on walk/+X; void face hard flat; into orientation never flips cove to void
- **Ship path** unchanged

## v0.26.0 — hybrid arena lab (everything is a room)

- **Lab:** `src/dungeonHybrid/` + `hybrid.html` (`npm run dev:hybrid`) — ship path unchanged
- **One room model:** open pads, caves, pillars, and corridors all share wall-rate densified rims (`RIM_SAMPLE_STEP`)
- **One corridor/walkway spec:** `clearings` with `kind: 'corridor'` (curved Bezier tube outline); `corridors[]` empty
- **Floor prism** from exact densified verts (same segment length as edge shells)
- **Wall = ExtrudeGeometry from each floor edge:** continuous floor lip + 5u interior cove + wall (no separate wall/join seating)
- **Door cuts** open mouths between rooms and corridor-rooms
- **Tests:** `src/dungeonHybrid/*.test.ts` (densify rate, simple corridor polys, seating, determinism)

## v0.25.1 — hybrid dungeon lab (superseded)

- **Hybrid lab:** `src/dungeonHybrid/` + `hybrid.html` (`npm run dev:hybrid`)
- **mapgen world creator** + **aframe extrude build** (clearings, curved/S-ramp halls, free-plan walls, 5u melds)

## v0.25.0 — aframe multi-level dungeon lab (extrude walls)

- **New lab:** `src/aframeDungeon/` + `dungeon.html` (`npm run dev:dungeon`)
- **Socket-growth** floors stacked 2–3 stories (`STORY_RISE` = 4m)
- **Wall extrudes** reach only the floor above; top story uses parapet height
- **Floor over floor:** any story with walkable cell beneath emits no walls
- **Void climb:** walls rise through every empty story until a floor (or top parapet)
- **Stacked facade:** lower exterior under upper exterior owns continuous multi-story extrude
- **Tests:** wall height, no-wall-over-floor (all layers), void climb, stacked facade

## v0.24.0 — total mesh integrity: zero lifted lips on slopes

Graphify rebuild.

- **Single corner authority:** `meshCornerY` — slope-connected component mean for walk/under-wall corners
- **Pads ≡ heightfield:** `cellTopSurface` + `cellPadYs` share `meshCornerY`
- **Apron full ribbon:** no mid-sample nulls (face-plane Y band punched black slits on ramps); B sticks to continuous slope floor (`SLOPE_STEP_MAX`, not `rise*0.45`)
- **Lip Y-pin:** pad verts in the skirt band pin onto the lip surface; tight B XYZ snap only
- **Tests:** continuous ramp pad ≡ heightfield; pad dual-Y next to B is zero

## v0.23.0 — exact neighbor floor pad corner Y (no slope T-junctions)

Graphify rebuild.

- **Pad corners:** `padMeshCornerY` — slope-connected component mean at each grid corner so continuous neighbor panels share exact Y
- **Freefall:** story drops stay in separate components (cliff tops don't dig)
- **Tests:** continuous slope neighbors match on gen seeds; freefall high pad still holds story height

## v0.22.0 — faceted free-plan walls + single shell bake (review #8)

Product model: hard wall facets, one bake for mesh/collision/lips, Bishop frames, module split under 1k. Graphify rebuild.

- **Faceted stations:** `freePlanFacetPanels` (RDP spine + edge subdivide); Chaikin/minR demoted to legacy
- **Single bake:** `bakeShellWallColumns` → `WallPanel[]` + bRings; collision + lips + walk-expand consume bake
- **Split:** `shellLayout` / `shellResolve` / `shellMorph` / `shellFloorLips` / `shellColumn` / `wallPanels` / thin `shellPaths` + `shellExtrude`
- **Frames:** Bishop parallel transport + gravity-aware upright into-walk; `extrudePlanSolid` ExtrudeGeometry+bevel helper
- **Contract:** `shell-contract-v0.22.md` (supersedes v0.21 free-plan minR as live wall policy)

## v0.21.0 — seamless skirt↔floor weld (reset point)

Checkpoint after free-plan floor/skirt continuity work. Graphify rebuild.

- **Walk under lips:** `ensureWalkableUnderShellLips` — paint free-plan interior + skirt B cells walkable so pads exist under the lip
- **Skirt-first floor:** `shellFloorPads` emits tris off exact `skirtBSegs` B0→B1 first, then cell quads with corners snapped to B
- **Zero-tol join:** floor/apron share exact B XYZ; wall face O samples face height only; stick/plan slop at weld eps
- **Heightfield:** pad corners use `cellTopSurface` (+ freefall dig guard) so floor Y matches apron `sampleHeightField`
- **Catalog:** `skirtB` + ordered `skirtBSegs` from welded apron strips
- **Modules:** `shellFloorPads` / `shellWalkExpand` / `shellMesh.recordSkirtBSeg` / `shellBuild` pad path

## v0.20.0 — free-plan dual-easement shell (walls + freefall cliffs)

Ship point for free-plan presentation: **1m × 1m × u⁵** skirts, freefall cliffs, solid walk floors. Graphify rebuild.

- **Plan:** `collectWallRawEdges` + pathway drops → `freePlanPath` → shell columns
- **Wall marks:** 1×1 u⁵ into walk + `WALL_HEIGHT` panels from peak A
- **Freefall cliffs:** dual 1×1 (low floor + high pad) + dual-ended sheer face; section `cliff` / freefall; span ≥ dual-easement min
- **Knobs:** `JOIN_RISE` / `JOIN_RUN` / `JOIN_POW` = 1 / 1 / 5; fill overshoot `JOIN_FILL_RUN`; dense dual-end apron samples
- **Column normals:** free-plan per-column B (no panel-average + fan stack)
- **Curves:** densify convex+concave free-plan bends; soften cliff ends toward neighboring walls
- **Meshes:** `arena-shell-wall` + `arena-shell-cliff` (rock); floor tops continuous
- **Floor ownership:** axis lip insets only (~shell band); **no free-plan vert projection** (that hollowed pads / jagged exterior layers); ≥28% center pad always
- **Map edge:** OOB lips are walls only — never freefall cliffs
- **Collision:** all arena surfaces collidable; free-plan wall/cliff slabs in `surfaceCollision`
- **Paint:** `bindMapOrGrey` / `ensureVisibleMeshes` — no black unloaded maps
- **Golden tests:** `shellEasement.golden.test.ts` — apron shape, freefall dual skirts, solid walk floors, gen seeds
- **Modules:** `shellPaths` / `shellExtrude` / `shellJoin` / `shellBuild` / `shellFloorClip` / `freePlanPath`

## v0.19.0 — solid wavy cliff faces (wall curve + floor density)

**Definition:** jump-peak vertical floor on a sub-chunk transition; **not** block walls or stretched low→high tris. Graphify rebuild.

- **Wavy lip:** `freePlanCurvePanels` at wall `PLAN_PANEL_LEN` (Chaikin short panels)
- **Solid face:** continuous column profiles lofted with floor-like `CLIFF_FACE_STEP` tessellation
- **Ease-in-out fillets:** inverted complementary quarter-pipes top/bottom over `CLIFF_EASE_RUN` (< 1 chunk)
- **Detect:** rise ≥ `jumpApexHeight()` only
- **Shared path:** `planEdges` / `shellMesh` / wall join primitives; gen wrap-ramps deleted

## v0.18.1 — continuous under-wall floors for non-cliff skirts

Walk tops and wall-border floors share corner Y so wall-skirt samples land on connected faces.

- **Heightfield:** `cellSurfaceHeight` welds walk + wall floors (same band only); `cornerHeight` / soft pads use it
- **Mesh:** wall under-floors use `cellTopSurface` + side stitch like walk (no private wall blender)
- **Cliffs:** (superseded) disc pads + rock skirts owned true drops before vertical-floor rewrite


## v0.18.0 — wall–floor join skirts (welded A-ring)

Continuous cove between curved vertical walls and floor mesh. Graphify rebuild.

- **Join:** Point A = floor-mesh ∩ wall + 1m rise; Point B = 1m into walk on heightfield; profile `height = floorY + rise·u^5` (18 cross samples)
- **Weld:** wall split base/A/top; apron shares A verts so normals blend across the attach ring
- **Joints:** local convex gap wedges when edge lips diverge into walk (no re-chain / cliff reclass)
- **Module:** `src/world/wallFloorJoin.ts` + wired from `buildWallLoopMesh`

## v0.17.0 — curved short-panel walls, pure vertical

Free-angle wall spines densified into short mesh panels so diagonals read as curves; pure vertical extrude (no lean lips); pillars removed. Graphify rebuild.

- **Walls:** RDP free spine (`PLAN_RDP_EPS=0.75c`) → Chaikin curve → resample @ `PLAN_PANEL_LEN` (~0.28 cell) under wall tri budget; each span = one panel
- **Vertical only:** top and base share plan XZ (no embankment lean / corner lips)
- **Pillars:** mapGen + legacy layout no longer stamp `Tile.Pillar`; cylinder pillar mesh removed
- **Graphify:** `graphify update` + Obsidian vault export with this minor

## v0.16.0 — free plan diagonals + solid terrain restore point

Closest wall language yet: free plan diagonals A→B (any angle/span), not axis stairs and not 45°+45° square chamfers. Solid under-mass, sunken caves, overhead fade. Graphify rebuild for this restore point.

- **Walls:** chain solid↔walk edges on exact grid corners → Douglas–Peucker (`PLAN_RDP_EPS`) → free diagonal segments extruded vertical; base embankment lean; openings stay gaps
- **mapGen:** support heights / solid shell under elevated pads; cave entrances; curved path halls; stamp/connect rewrite (dropped floating Bezier scrap path)
- **Floor:** welded shared corners on continuous ramps; height field + overhead fade for underground/cave readability
- **Graphify:** `graphify update` + Obsidian vault export with this minor

## v0.15.0 — graph rebuild for reference freshness

- Minor bump after 0.14.x arena/wall/cliff stack so Graphify re-indexes the tree (`graphify update` + Obsidian vault export).

## v0.14.6 — straight walls + angled short cliffs

- **Corridors:** `digCorridor` is axis-straight or single L — no stair-step two-angle zigzags
- **Wall mesh:** organic edges collapse to a straight chord when minor wave or period-2 angle alternation
- **Cliffs:** faces shorter than one `CELL_SIZE` chunk angle into the lower side (embankment); tall story cliffs stay vertical

## v0.14.5 — cliff/wall watertight + thematic props + FAL albedos

- **Cliffs:** dedicated `arena-cliff` mat (`cliff_*` / wall chunks), height-space UVs; residual seams always stitched (bevel vs rock by gap)
- **Walls:** base follows `sampleHeightField` along edge; contact skirts when floor rises above `yBot` on slopes
- **Lighting:** readability clamps (hemi/key/fill floors + fog lift) so dark sky packs stay legible
- **Theme:** flora only lush; structures filtered by `surfaceBias`
- **FAL props:** `scripts/generate-prop-albedos-fal.mjs` (`FAI_API_KEY`) → `prop-albedos/{pack}/`; applied on GLB load

## v0.14.4 — run default, Shift dodge, blend floors, big sparse trees

- **Move:** run is default grounded speed (`sprintMult` always when upright); Shift = single-tap dodge/air-dodge (double-tap WASD still works); double jump clears air-dodge CD
- **Trees:** larger scale, much sparser scatter
- **Floor blends:** Imagine `blend_*` gradients per biome (4 packs × 4) wired into splat mapB/mapC

## v0.14.3 — Meshy props + slope fade + plateau caves

- **Props:** Meshy Text-to-3D lowpoly trees/rocks/shrine/crates via `scripts/meshy-arena-props.mjs` (community marketplace has no public GLB API); optional remesh ~4k; flora/structure wiring
- **Slope fade:** `softEdgeTargets` pin continuous↔pad corners within walk step (kills ~¼-character jags); micro-skirts skipped; real cliffs still stitch
- **Plateau caves:** underside ceiling quads under raised flat pads when neighbors drop past slope budget
- **Stairs/walls:** (prior) ramp repair after outliers; organic wall subdiv

## v0.14.2 — slope continuity + organic walls

- **Stairs:** reject too-short ramps; soft lead apron; protect stairs from half-ledge snap; `repairStairGradients` after outliers (overlap-safe + relax)
- **Walls:** finer sub-chunks (`WALL_SUBDIV=3`, floor cell size unchanged) + seeded bow/wobble angles + soft corners

## v0.14.1 — arena presentation (2× fighter load)

- **Budget:** `presentationBudget.ts` — shell ≤20k tris (2× 10K fighter class), clutter ≤24k, ≤32 biome albedo chunks
- **Floor density:** 2×2–4×4 subdiv on continuous slopes; multi-band cliff skirts; feet still `cellTopSurface`
- **Unique surfaces:** 3-chunk world-XZ splat blend + vertex macro tint (`biomeBlendMaterial`) — composition uniqueness, not wallpaper tiles
- **Imagine packs (4 biomes × 20 chunks + sky + pack.json):** abyss_tide, brass_foundry, coral_shoal, obsidian_rift under `public/images/map-palettes/*/chunks/`
- **Clutter:** denser flora instances + more structure placements within clutter budget

## v0.14.0 — rival combat capability parity

- **Rival kit:** Q/E only (same `ClassAbilitySystem` + catalog costs/damage as player). Ground telegraph kit removed (`EnemyAttackKit` / `TelegraphSystem` deleted).
- **Brain priority:** `finish/cancel channel > ward > melee > ability_begin > ritual > move` (no telegraph verb).
- **Melee / mana / ritual:** shared `MELEE.hpChip` + CD; equal mana regen; ritual channel time matches player. Global ability CD tax removed (catalog slot CDs only).
- **Dead paths:** `enemy_bolt` events and FEEL bolt/telegraph mults gone. Pathing/loco stays AI-owned.

## v0.13.2 — 2026-07-13

**Restore point before Graphify + Obsidian vault wiring (Grok Build).**

- Floor for agent-memory experiment: knowledge graph (`graphify`) + project vault path
- No gameplay change — version marker only so we can roll back if the wiring is dogshit

## v0.13.1 — 2026-07-13

**Camera occlusion + residual disc kill + detonate dual-impulse.**

### Camera occlusion (live)
- `CameraOcclusionSystem` — ghost walls/pillars on camera→player-model LOS (presentation only; chase cam unmoved)
- Pure `cameraOcclusionQuery` + tests; per-instance opacity on arena InstancedMesh walls/pillars
- `DungeonSession.arenaRoot` + bind on dungeon rebuild; tick after combat chase in `GameSession`

### Residual indicator discs (field VFX)
- Default off for punchy floor rings / flash discs / ground plates (`ring`/`flash`/`groundPlates`/`eruptRing` opt-in)
- Drop flat footprints: water pool disc, death miasma disc, tornado ground ring, shock-field floor rim, vortex cone disc
- Pool / tornado / void / death loops plant plume-only unless intentionally plated

### Detonate feel
- Dual impulse restored: fling loft + knock XZ shove (knock composes with air-dodge, no knockT stomp)
- Fling/knock clear stun so raincloud stun does not eat blast loft next frame
- Raincloud skips dry stun when strike overlaps fire (detonate owns the hit)

## v0.13.0 — 2026-07-13

**Docs north star catch-up + minor bump.**

- `PORT_PLAN.md` §14 — full shipped inventory at current stack (session, minions, FieldWorld, interplay, content gate)
- `CHANGELOG` v0.12.18 — document MinionRuntime single-host re-land (was buried under loco/VFX)
- `README` phase table → banded summary through 0.12.19
- `docs/ZOMBIE_HANDOFF.md` — dual-host claim fixed; single-host is live as of 0.12.18+

No gameplay code in this minor — version floor for docs truth.

## v0.12.19 — 2026-07-13

**Cloak separation restore point — dark mage verified good.**

- Safe cloak path: reweight off legs via BufferAttribute get/set (UNSIGNED_BYTE joints); no triangle strip
- Optional hips-local hem sim (spring + hard max displace ~6cm); wind from travel velocity
- Modules under `src/vfx/cloak/` + unit test for reweight
- Dark mage playtest: looks correct — freeze this as restore before water_wizard shoulder-pin work

## v0.12.18 — 2026-07-13

**Playable loco + char-select polish; pepe-proven run default; fire/phoenix VFX; MinionRuntime single-host re-land.**

### Architecture (undocumented in first write-up — critical)

Interim thrash after v0.12.0: path/hold/one-host experiments, then hard reset combat to dual-host baseline (`c0ef55f` → `3e2d8fd` combat, keep mesh+anims). **This release re-lands the good architecture** without the thrash policies:

- **`MinionRuntime` sole combat storage** — `MinionUnit[]` with `source: ritual | grave`
- **`SummonSystem` / `GraveSystem` façades** — ritual orchestrate + stone/phoenix/shock field tags only; no second unit AI list
- **`minionPathChase`** — shared path-aware chase (deck + grave) via `dungeonPath` primitives
- **`minionPresence`** — shared mound/stone plant for card + spell; dispose on plant/abort
- **`createMatchSystems.wireMinionBoard`** — damage bus + board caps on one runtime
- **Do not revive** full-clip anim holds, repath-every-frame BFS thrash, or stone-until-mesh stuck plates (see `docs/ZOMBIE_HANDOFF.md` failure catalog / `docs/ZOMBIE_MASTER.md`)

### Playable / VFX

- **Loco:** walk band prefers `Walking`; never promote Meshy action-2 Alert as run. `run` := `runFast` (action 16) for dark_mage/water_wizard (pepe rule). Ship suite + ACTION_IDS default `run: 16`, alias copy 0 credits.
- **Character select:** player preview matches rival facing yaw; camera Z=4; remove foot disk/ring.
- **DM/WW:** re-rig suite assets, pure strip anims, fidelity mesh runtime; `model_fidelity` / `model_rig` kept.
- **Zombie:** A-pose re-rig + pure suite (jump/run) retained from 0.12.16 path.
- **Field VFX:** fire risen flame flipbook cloak + updraft (not electric palette-swap); phoenix ash pile → hold → fromAsh re-rise; arena lighting readability.
- Scripts: `meshy-fighter-ship-suite.mjs`, strip pure path, TIL docs.

## v0.12.17 — 2026-07-13

**Dark mage + water wizard A-pose re-rig + full playable suite redownload.**

- New `scripts/meshy-fighter-ship-suite.mjs` (mesh-only re-rig input; skinned GLBs fail pose estimate)
- Force re-rig + 17 pepe-suite clips each (idle/walk/run/runFast/…/spellCast)
- Bind-sync IBM from originals/walk; strip shows **bind≈** (no packRest rewrite)
- Meshy API: **no separate smart-rig endpoint** — only `POST /rigging` + optional `basic_animations` walk/run

## v0.12.16 — 2026-07-13

**Zombie A-pose re-rig + full anim redownload (artist mesh).**

- Install Moonlit Gravedigger Character_output (A-pose) as `model.glb`
- Force Meshy re-rig → `model_rig.glb` only; runtime mesh stays fidelity
- Redownload suite: idle/walk/attack/arise/dead/scream/electrocution + **jump** (460) + **run** (119 Slow Orc jog)
- Sync joint rest + IBM from originals/walk onto model.glb (pack rest = model rest 0°)
- Pure strip only (no pack-rest remap — that made knees worse)

## v0.12.15 — 2026-07-12

**Zombie anim bind fix (knock-knee / hyperextend).**

- Diagnosis: pack rest ~87° off model rest on Hips/UpLegs; pure strip shipped verbatim
- Re-strip zombie anims with bind≠ policy: idle f0-anchor + plant; combat pack-rest remap
- Strip default: zombie no longer forced pure (use `--pure` to override)
- **Superseded by 0.12.16 re-rig**

## v0.12.14 — 2026-07-12

**Thicker fire + body ash + phoenix no tombstone.**

- Flames denser/chunkier (14 tongues, thicker scale, stronger underlay)
- Phoenix re-rise: `fromAsh` — no tombstone or dirt mound
- Ash pile is body-shaped (torso/head/limbs); ash clods plop while climbing out; pile clears after arise

## v0.12.13 — 2026-07-12

**Fire cloak wind + phoenix death sequence button-up.**

- Flames: shorter/wider, torso-only anchors (no arm-swing tilt), travel-speed flicker fan lean
- Phoenix: Dead anim full → corpse dispose → ash pile → hold (`phoenixAshHoldSec`) → rise
- No more corpse + ash + rising zombie stacked; dirt/ash clod burst on phoenix climb-out

## v0.12.12 — 2026-07-12

**Fire-risen: fal flame flipbook cloak (Tier C + A/B stack).**

- New fal assets: `flame_f0`–`f3` soft vertical tongue flipbook (alpha-keyed)
- Per tongue: heat_glow underlay + flipbook core, independent mats, wind rotation
- Life cycle climb/fade/re-slot; rising ember flecks; soft smoke volume
- Soft coal body emissive; mat clone still prevents green death flash

## v0.12.11 — 2026-07-12

**Fire-risen: real ember sprites, no trail, no green death.**

- Body cloak = billboard `ember` sprites (not red plane cards)
- Soft coal body emissive (two steps down); clone mats so GLB cache isn't mutated
- Delete heat shimmer trail (no combat value)
- Fixes phoenix/final death flashing undead-green via shared-material restore

## v0.12.10 — 2026-07-12

**Fire-risen polish + phoenix keeps the burn.**

- Updraft: more/larger sheets (20) + smoke_puff volume sheets (~30%)
- Trail: heat_glow + smoke_puff motes on move
- Phoenix ash re-rise: `pendingBurn` stored on pending queue (`PHOENIX_RISE_PENDING_BURN`)
- Grave death callback passes owner + burnedDressed so phoenix routes correctly and wasBurning sticks

## v0.12.9 — 2026-07-12

**Fire-risen: updraft sheets + heat shimmer trail (not orange lightning).**

- Kill crackle stroke cloak for burn — fire is not electric with a palette swap
- Body: vertical flame sheets (`burnUpdraft`) flutter/re-slot on posed shell or capsule
- World: heat trail sprites (`burnHeatTrail`) spawn on move, rise + fade
- `tickBurnedRisen` takes motion from minion position; trail parents to scene FX root
- Electric crackle engine untouched

## v0.12.8 — 2026-07-12

**Fire cloak: one graph engine, zero belt.**

- Extract `bodySurfaceCrackle` — electric + fire share the same rebuild (chains → forks → bridges)
- Fire `beltChance: 0` — no waist-ring path; that hot/thick belt was the whole look
- Brighter fire palette so chains read full-body; height-span test

## v0.12.7 — 2026-07-12

**Burn VFX debt burn-down (post pendingBurn fix).**

- Delete force-empty torso belt that turned fire into a waist ring
- Fire cloak = shock graph + orange palette only (no thick-stroke / climb panic)
- Softer emissive; radii match electric CRACKLE_R / FLASH_R / FORK_R

## v0.12.6 — 2026-07-12

**Fire-risen body cloak actually wires on spawn.**

- Root cause: `dressBurnedRisen` only ran via `applyTag('burn')`, but FIRE+DEATH never applied burn on **rise** — only scorched the tombstone + `igniteRisenInDeath` for already-living units
- Parity with electric: `pendingBurn` when `stoneIsOnFire` at rise (and phoenix); `spawnGrave` applies burn after mesh loads

## v0.12.5 — 2026-07-12

**Load policy cleanup + fire body cloak live.**

- `CharacterRig.load({ suite: 'idle'|'minion'|'full' })` (idleOnly/minionSpawn deprecated aliases)
- Delete `setTimeout` anim upgrade + warm delay; rare clips via `ensureClip`
- `summonWarm` uses shared `MINION_SPAWN_ANIM_KEYS`
- FIRE+DEATH: burn surface crawl parity with shock + guaranteed segs test

## v0.12.4 — 2026-07-12

**Burn cloak visibility + load hitch rollback.**

- Fire body VFX: same surface crawl as electric (was zero-length climb-only segs)
- Summon warm: zombie model + spawn anims only, delayed after fighter load
- Minion `loadRemainingAnims` delayed ~0.4–0.75s after spawn (not same-frame)

## v0.12.3 — 2026-07-12

**Zombie texture LOD + fire body cloak.**

- Zombie `model.glb` skin texture 2048→1024 (7.4MB→3.3MB; GPU ~22MB→~5.6MB)
- FIRE+DEATH risen: surface fire licks (`risenBurn`) on posed mesh shell, until death — same contract as electric crackle

## v0.12.2 — 2026-07-12

**Minion load path: progressive suite (not full fighter boot).**

- `CharacterRig.load({ minionSpawn: true })` — arise/idle/walk/attack only; shadows off
- `loadRemainingAnims` deferred after mesh is on stage (dead/scream/electrocution)
- Match enter warms summon GLBs via `summonWarm` (cache only, no clone)
- Drop zombie `*.bak` from public/

## v0.12.1 — 2026-07-12

**Shocked body crackle: cost hygiene after mesh shell shipped.**

- Delete dead `shockBoneCaps` experiment
- Shell bake throttled (~0.25–0.35s); graph flicker stays ~12 Hz on cached shell
- Risen crackle uses `strokeCore` shared geo + 2 shared materials; dispose materials only
- Fuse burst only on first dress (re-shock no particle spam)

## v0.12.0 — 2026-07-12

**Milestone: minion scale stack + content-gated deck.**

Marks the playable foundation for multi-card decks and mass model drops (spatial/stagger, MinionRuntime, shared board/damage, pack tactics, load queue, GLB content gate). Includes 0.11.46–0.11.49 work under one minor bump.

### Highlights
- Pure minion brain + roles; deck + grave risen same path
- Cross-host damage bus; FrameSit / spatial / stagger
- Playable summons = rows in `summonModels.json` (incremental meshy pipeline)
- Board soft **16** / hard **40** per side; concurrent loads **3**
- Rival AI parity + shared melee/ward (0.11.46+)

### Prior patch notes (rolled into this minor)
See v0.11.46–v0.11.49 entries below for incremental detail.

## v0.11.49 — 2026-07-12

**Scale path: D3 spatial/stagger, MinionRuntime, content gate, higher caps.**

- **Content gate:** playable deck = cards with GLB in `summonModels.json` (roster seed + any catalog card with `_modelSlug`); drop model → appears for incremental testing
- **D3:** `minionSpatial` grid query + `minionStagger` far-unit redecide (period 3, far 14m)
- **D4-lite:** `MinionRuntime` — shared frame, last intents, spatial rebuild; CombatLoop `beginFrame` once; both deck + graves use `runtime.decide`
- **Caps:** soft **16**/side, hard **40**; concurrent loads **3**
- Tests: spatial, stagger, deck content-gate append/skip; 443 green

## v0.11.48 — 2026-07-12

**Minion D5/D6: pack tactics + load queue.**

- **Anti-clump** target scoring (allies near foe penalized) for zombie/swarm/generic
- **Scream** once-per-life on first engage (`canScream` role; deck + risen)
- **Manifest load queue** `FEEL.maxConcurrentSummonLoads` (2) — multi-ritual GLB decode throttle
- Tests: scream, anti-clump, existing brain cases

## v0.11.47 — 2026-07-12

**Minion D0–D2: cross-host combat + shared execute + FrameSit once.**

- **Damage bus** `MinionDamageBus` — deck + both graves register; unit hits never fall through to fighter
- **IDs** `summon_*` / `risen_*` contract (`minionIds`)
- **FrameSit** `buildMinionFrameSit` — foe lists once per tick (deck + risen both sides)
- **Execute** `minionExecute` + `risenMinionCombat` — shared chase/attack hold math; GraveSystem under 1k
- Wire: `createMatchSystems.wireMinionBoard` owns bus + risenUnitRefs snapshot
- Fix: deck→risen / risen→deck / risen→risen HP chips; silent whiff and fighter mis-hit removed
- Tests: damage bus, frame sit, execute, cross-combat; 436 green

## v0.11.46 — 2026-07-12

**Rival AI combat parity slice (shared verbs + smarter brain).**

- **Shared melee:** `meleeResolve` geometry; `MeleeSystem.applyRivalStrike` — siphon, knock, ritual interrupt, summon hits (same path family as player)
- **Brain:** `finish_channel` / `cancel_channel` priority; channel hold blocks other commits; slot pick (not hard alternate Q/E); ward begin/release
- **Aim:** pure `enemyAim.pickEnemyAim` by `SpellSystemId` (lead + water cutoff + grave→ritual)
- **Ward dual:** `enemyWardChannel` ticks on enemy pool; absorb via existing DamageService
- **Cast pose:** rival `body.setCasting` from ability / windup / ritual / ward; `driveLocoVisual` reads it
- **Notes for summon AI:** `AI_BRAIN_NOTES.md` (pattern, file map, pitfalls, zombie starting points)
- Tests: brain channel/ward/slot, aim, meleeResolve; CombatLoop melee routes through applyRivalStrike

## v0.11.45 — 2026-07-12

**Test suite cleanup + four high-ROI guards.**

- Rename stale “partner” / “façade” test titles to current architecture language
- **Discharge:** markElectricNear + locked clear → damage + stun
- **BH:** `stepBlackHoleField` horizon latch + XZ clamp
- **Air+Void:** suctionFeed bodySide fling/lift (titles + existing asserts)
- **Apply host:** multi-slice smolder/blackbody consume across stores
- Drop ceremonial FieldOwner type test; assert `buildApplyHost([])` null

## v0.11.44 — 2026-07-12

**High-ROI packaging cleanup (no 1k hard rule).**

- **CharSelect:** one public door `ui/CharSelect.ts`; deleted `ui/select/index` barrel
- **zoneEcology:** honest product-mutator rationale (not “1k cliff”); store still delegates
- **shockedDead:** product API only — stroke helpers from `lightningStroke`, not re-exported here

## v0.11.43 — 2026-07-12

**Undo 1k-LOC over-split (maintenance-first packaging).**

- Lightning: **3 seams** — `strokeCore` / `crackleCharge` (ground+shell) / `crackleBolts` (polyline+arc+hex); one public entry `lightningStroke`
- Apply host: **only** `applyHost.ts` (`buildApplyHost` + solo `makeApplyHost`); deleted makeApplyHost/worldApplyHost wrappers
- Deleted `CrossFieldInterplay` shim; `CasterSlice` is the only slice name
- Principle: split by lifetime/owner, not line-count theater

## v0.11.42 — 2026-07-12

**Deferred structural cleanup (façades / host / lightning).**

- **Deleted** `src/field/*` ability façades; all imports → `src/ability/*`
- **Single apply host builder** `interplay/applyHost.ts` (solo + FieldWorld); thin `makeApplyHost` / `worldApplyHost`
- **InterplayApplyHost** composed of typed ports (zone / unit / void / combat)
- **lightningStroke** barrel only; impl in `strokeCore`, `cracklePolyline`, `arcCrackle`, `groundCrackle`, `shellCrackle`

## v0.11.41 — 2026-07-12

**Structural cross cleanup (code-review pass).**

- Shared **eventHorizon** clamp; void **`pullMode`**: `none | suction | blackHole`
- **setSuctionArmed** splits continuous state vs rising-edge present
- Air policy by **zone.owner vs bodySide** (no AirSubject ternary tree in CombatLoop)
- FieldWorld remains sole match detect/apply; CAS unbound path test-only
- **shellCrackle** split from lightningStroke (under 1k); **burstPrims** dedups detonate/discharge flashes
- Zone `owner` stamped on plant; derail `as never` cast removed

## v0.11.40 — 2026-07-12

**Air+Void: caster loft escape, foe suction trap (+ event horizon).**

- Role-relative air queries: **caster** keeps full fling/pillar loft on suction-feed
- **Foe** only: no fling, mild lift, stronger column pull into void
- Suction reuses **blackHoleEventHorizonFrac** of catch R — once foe enters, XZ clamp until gate drops
- Differentiates from BH: freefall void_loop catch, no limb_crunch/execute; caster free to loft away

## v0.11.39 — 2026-07-12

**Air+Void suction: tornado no longer yeets you out of the trap.**

- Root: feeder tornado still ran full **fling + pillar loft** while void soft-pulled
- While suction armed, air near shaft tagged `suctionFeed`:
  - **no one-shot fling**
  - mild `suctionFeedLift` (1.6) instead of full pillar loft
  - stronger center pull to hold the column
- Void `suctionPull` 3.2 → 7.5 so shaft wins XZ

## v0.11.38 — 2026-07-12

**Electric+Void discharge finally has real VFX.**

- Was: silent arm + one weak floor `punchyBurst` on clear (apply never owned it)
- **Arm** (`markElectricNear` rising edge): shell + ground crackle on shaft, flash, toast “Void charged!”, sustained spark/void `PunchyLoop`
- **Exit** (`spawnDischargeExit`): void+electric flash spheres, shell crackle, radial ground charge at foe feet, arcs shaft→torso, dual punchy bursts
- `interplayVfx` floor stamp skipped — lifecycle owns the read

## v0.11.37 — 2026-07-12

**Smoke dome: layered generative smoke_puffs (less tacky).**

- 3 layers on the shell: **skin** (tight) / **peel** (motion) / **haze** (outer soft)
- Per-puff generative transforms: spin, non-uniform stretch, breath, cool-grey tint
- Stacked spawn on shared shell cells; fixed 54-sprite pool
- Mottled FOW shells: same plate, cloned UV scroll + slow spin for bulk mass

## v0.11.36 — 2026-07-12

**Smoke puffs back on the dome shell (surface peel).**

- Volume sampling made puffs float inside — read sparse / disconnected
- Birth on hemisphere shell (even golden-angle preseed) + peel along normal
- 14 blobs + 28 puffs tiled to dome radius; fade as they leave the shell
- Steady respawn keeps the skin populated without thrash

## v0.11.35 — 2026-07-12

**Smoke screen: dense cloud without particle thrash.**

- Density from **size × overlap**, not 56 flecks on a 15m dome
- Fixed pool **28** sprites: 10 large slow blobs + 18 mid puffs, scaled to FOW radius
- Volume sample (not surface-only peel) + instant pre-seed fill on texture load
- Longer life / low spawn churn; soft outer haze shells for cheap mesh mass
- Fuse burst: fewer plumes, no floor ring/flash

## v0.11.34 — 2026-07-12

**Smoke screen plumes: kill black JPEG boxes.**

- `smoke_puff.png` was a fal JPEG-on-black with **no alpha** (file lied as .png)
- Soft luminance alpha-key → real RGBA; transparent exterior, dense charcoal body
- `vfx_alpha_key.py --soft` path for smoke/steam-style plumes (not crow solid-body)
- Surface billow keeps NormalBlending + alphaTest (additive would erase dark smoke)

## v0.11.33 — 2026-07-12

**Detonate: actually kill the flat disk (interplay stamp was the culprit).**

- `interplayVfx` detonate_patch no longer stamps CircleGeometry + RingGeometry on the floor
- Volumetric spheres use DoubleSide so high-cam doesn't read them as discs
- Blast visual = fireball spheres + shell crackle only

## v0.11.32 — 2026-07-12

**Detonate blast is volumetric — kill flat discs.**

- No floor rings / ground crackle disc / punchy floor flash
- Expanding **sphere shells** + stacked fireball cores lifted off the floor
- Lightning crawls a **hemisphere shell** (`spawnShellCrackleCharge`) — forked 3D paths, rebuild flicker
- 3D radial spokes; particles with ring/flash off

## v0.11.31 — 2026-07-12

**Detonate = fireball boom + surface lightning crawl.**

- Bigger sync fireball cores + four expanding rings
- `spawnGroundCrackleCharge` across the blast disc (risen forked surface language)
- Second ground-charge wave at +90ms so voltage races outward with the shockwave
- Heavier ember/heat/spark particle layers

## v0.11.30 — 2026-07-12

**Detonate explosion VFX — match the fling power.**

- `spawnDetonateExplosion`: sync white/orange core flashes + triple expanding rings (no texture wait)
- Layered fire/heat/electric punchy bursts + residual shockwaves
- Radial crackle spokes for electric bite at the boom

## v0.11.29 — 2026-07-12

**Detonate blast owns the body — cancel melee, fling air, AirDodge anim.**

- Root: Attack anim beat air; fling+knock stomped loft; melee latch not cleared
- Loco: **air before melee** so fling AirDodge wins over attack pose
- Detonate: **fling only** (no follow-up knockLinear that cancels air-dodge)
- Enemy/player `interruptCombat` + `applyBlastFling` clear attack/channel before loft
- Enemy AI skipped while knocking **or** air-dodging (fling window)

## v0.11.28 — 2026-07-12

**Fire+Electric detonate — intense blast knock.**

- Knock/fling **away from patch center** (not strike rim)
- Range-gated to blast radius (`radius × detonateBlastMult`)
- `onFlingFoe` loft + high-speed `onKnockFoe` (speed 36, fling 15)
- `knockLinear` now arms sustained `knockT` so the shove isn't a 1-frame poke

## v0.11.27 — 2026-07-12

**Air arcs ground → target after hex landings.**

- After cloud→ground streams + floor crackle, crackle arcs leap from nearest hex landing up through the air into foe/summon torso
- Water splash path gets the same arcs so stun/kill payoff is readable

## v0.11.26 — 2026-07-12

**Raincloud FOE width + 7 hex streams → ground crawl.**

- Cloud footprint = water×electric FOE when over a pool (`radius × chainSplashRadiusMult`), else strike radius
- Resizes live if aim sits over / leaves water
- Each strike: **7 crackle streams** (center + hex) cloud→ground, then surface charge crawls toward targets
- Water splash: raincloud drops streams; chain_splash owns full ground crawl to conductors

## v0.11.25 — 2026-07-12

**Raincloud = dark storm plume (kill lightning totem).**

- `createStormCloud` extracted from shocked-field; shared with Raincloud
- Electric cast spawns thick dark cloud at aim (no totem GLB / glow ball)
- Catalog + DEFAULT_SPELL_PROPS: raincloud prop is procedural null
- Strikes still crackle from cloud belly → floor

## v0.11.24 — 2026-07-12

**Kill cartoon S-bolts — fal shock_arc + broken mid-fork splices.**

- Root cause: `shock_arc.png` fal plumes (S silhouettes) on raincloud fuse + shock field
- Root cause: mid-arc forks were spliced into the polyline → sharp S detours
- Arcs now short-hop resample along a clean guide; forks are dead-end branches
- Fuse/field plumes use spark flecks only; raincloud drop fuseBurst entirely

## v0.11.23 — 2026-07-12

**Water+electric: ground charge + air arcs, both crackle language.**

- Keep pool surface charge (risen forked network)
- Restore semi-circle air arcs pool → hops
- Arcs use thin crackle segs + tip/mid forks — same stroke kit as floor, not fal rods

## v0.11.22 — 2026-07-12

**Water+electric = charged ground crackle (risen body language).**

- Kill air-arc bolt spam on chain splash
- `spawnGroundCrackleCharge`: same graph as zombie (walks → tip forks → bridges → rim belt)
- Rebuilds ~15×/sec while live so paths re-crawl the pool disc
- Ground crawls also reach conductor feet (foe/summon) — still on the floor, not sky rods

## v0.11.21 — 2026-07-12

**Lightning language unify — risen crackle everywhere electric hits.**

- `shock/lightningStroke.ts`: shared thin crackle segs + tip forks + semi-arc polylines
- Water+electric chain splash: arcs **up and out** of the pool (not straight rods)
- Pool indicator: **rim crackle + violet shimmer** — no green floor disc, no charged-plate field
- Raincloud strikes + shocked-stone sky pulses use the same crackle arcs / fuse pop
- Interplay bus skips chain_splash floor stamp (apply owns the read)

## v0.11.20 — 2026-07-12

**ARCH-018 — FieldWorld (one detect/apply, kill dual-CAS cross glue).**

- `FieldWorld`: binds player+rival CAS; single zone-pair detect + composite apply host
- Continuous void refresh + strikes go through world (no dual apply / mergePartner)
- Kill list: partner, setSkipLocalInterplay, mergePartnerIntoSnap, foreign* wires
- Systems use `wireWorldZones` / `wireWorldWalls` / `setWorldDeathSnaps` from FieldWorld
- CombatLoop / MatchReset / createMatchSystems use `fieldWorld` (CrossField re-export shim)
- Casters still own plant systems + presence; cast dispatch stays on CAS (slice D partial)

## v0.11.19 — 2026-07-12

**ARCH-017 — FieldWorld design spike (doc only).**

- `FIELDWORLD_DESIGN.md`: one world + owner tags; single detect/apply
- Ports: DamageService + BodyMotionPorts stay outside field; per-owner caster map
- Kill list: partner, skipLocal, foreign*, mergePartner, dual apply, CrossFieldInterplay
- Migration slices A–E for ARCH-018; no production code in this ticket

## v0.11.18 — 2026-07-12

**ARCH-016 — package hygiene + enforced import rules.**

- `src/ability/`: catalog, loadout, runtime, types, visuals, spellTypes, ClassAbilitySystem façade
- `src/field/*` re-export shims keep stable import paths (app/combat/actor unchanged)
- Break `data/deck` → `ui`: `wavesCardTypes` holds types + parsers; deck imports data only
- `importBoundaries.test.ts`: field/ability/data must not import app/ui (enforced, not README)

## v0.11.17 — 2026-07-12

**ARCH-015 — CharSelect split + state unify.**

- Single `CharSelectState` in `ui/select/types` (matchEnter re-exports; no dual defs / casts)
- Package under `ui/select/`: shell, nav, chart, sync, helpers + thin `CharSelect` shell
- Facade `ui/CharSelect.ts` keeps app import path; no file ≥ 500 in select package
- Behavior parity: listening, silent seed, gear rows, dual loadout nav, previews

## v0.11.16 — 2026-07-12

**ARCH-014 — single input phase owner.**

- `InputPhase`: select | playing | paused | rebind (`resolveInputPhase` pure)
- MatchLifecycle.getInputPhase(); PauseMenu.isRebinding
- GameplayInputRouter combat/keyup gated to playing; pause toggle playing|paused
- MiniMap Alt+floor keys only when playing; CharSelect owns select via listening
- Rebind isolated (capture path on PauseMenu)

## v0.11.15 — 2026-07-12

**ARCH-013 — CombatLoop phase table.**

- `tickLive` = preMove → bodies → field → combatResolve → pools → present
- Side-symmetric burn helper; smoke FOW + enemy visual moved to **present** phase
- Order doc on CombatLoop matches code (no mid-sim presentation)

## v0.11.14 — 2026-07-12

**ARCH-012 — shared driveLocoVisual + body knock API.**

- `driveLocoVisual.ts`: one resolveLocoClip path for player + rival (windup hold optional)
- FighterBody: `knockLinear`, `placeXZ`, `knockAwayFrom` / `isKnocking` (melee push)
- Callbacks use body APIs — no raw velocity poke; enemy knock state owned by body
- ARCH-021 knock dialect inventory closed for combat paths

## v0.11.13 — 2026-07-12

**ARCH-011 — EnemyBrain pure combat decisions.**

- `enemyBrain.ts`: chase + priority `melee > telegraph > ability > ritual > move`
- Magic engagement ranges → `ENEMY_RANGE` / `ENEMY_CADENCE` (no literals in controller combat)
- Pure tests with injected RNG / telegraph picker; EnemyController executes brain output
- Presentation (mesh/rig/tickVisual) still on controller; loco composes existing modules

## v0.11.12 — 2026-07-12

**ARCH-019 — shockedDead size split.**

- `shockedDead.ts` barrel only (~23 LOC); impl under `src/field/shock/`
- Modules: fuseBurst, gravestone, fieldCloud, risenCrackle (+ port notes md)
- No file ≥500; GraveSystem imports unchanged

## v0.11.11 — 2026-07-12

**ARCH-010 — FieldZone store vs presence tick.**

- `zonePresenceTick.ts`: bodies-in-volumes → damage/status/mana (testable, fake zones)
- FieldZoneSystem keeps store (CRUD/TTL/visual); presence via callbacks (DamageService sink)
- Crow scheduling documented on FieldZoneSystem (setForeignDeath → tick → tickCrowStorm)

## v0.11.10 — 2026-07-12

**ARCH-009 — Void core vs fuse modules.**

- Core `VoidPortalSystem` ~882 → ~351 LOC (plant/TTL/catch/clear + lock refresh)
- Fuses under `src/field/void/`: suctionField, blackHoleField, blackbodyDrain, plantVoid, voidCatch, visuals
- BH VFX remains in `blackHoleVfx.ts`; no radius/dmg retunes

## v0.11.9 — 2026-07-12

**ARCH-008 — atomic MatchReset + session thin.**

- `MatchReset.ts`: single epoch bump + full clear (pools, field, locks, AI CDs)
- `MatchRival.ts`: ensureEnemy, loadout, gear visuals, rival callbacks
- `sessionChrome.ts`: pause / input / table boot attach
- `GameSession` ~611 → ~425 LOC wire (reset/rival/chrome extracted)

## v0.11.8 — 2026-07-12

**ARCH-006 — BodyLock rename + visual-child scale.**

- `lockBlocksControl` (was `lockSuppressesAi`); `BodyLockRequest` preferred (`EnemyBodyLockRequest` alias)
- Limb-crunch scale on skeleton/mesh child via `CharacterRig.setVisualScale` — combat root / rings / gear stay unscaled
- Enemy: root position only; capsule placeholder scales until GLB loads

## v0.11.7 — 2026-07-12

**ARCH-004 + ARCH-005 — continuous void path + lock visual.**

- `voidProximity.ts`: sole suction/BH/blackbody geometry; detect + continuous refresh share it
- Delete CAS local continuous ticks + Cross private radius math → `refreshContinuousVoidFromZones`
- Locked player still `tickVisual`s (void freefall / limb_crunch pose) — parity with enemy

## v0.11.6 — 2026-07-12

**ARCH-003 + ARCH-020 — caster/foe callback factory.**

- `AbilityCallbacks` renames player/enemy caster-frame → **caster/foe** (no invert soup)
- `buildCasterCallbacks(side)` one factory; player + rival wire through it
- Damage/execute via DamageService; deleted `onStunEnemy` (use `onFoeBodyLock` stun)
- Factory tests: side flip for damage/status/lock/execute/mana
- ARCH-020 freeze note on abilityTypes (no new fields without sink/port home)

## v0.11.5 — 2026-07-12

**ARCH-007 — DamageService (single HP sink).**

- `src/combat/DamageService.ts`: `applyHp` / `execute` with curse mult, optional i-frames, defeat fan-out
- Wired: CombatLoop (burn/summon/telegraph), MeleeSystem, player + rival ability callbacks, debug input
- Grep: production `damageHp` only from sink (+ Combatant unit tests)
- Table tests: curse, i-frames block, burn path, execute, defeat notify

## v0.11.4 — 2026-07-12

**ARCH-001 + ARCH-002 — Phase 0 contract freeze.** Doc / comments only — no gameplay change.

- CombatLoop: canonical live tick phase order + continuous suction/BH dual-path debt (ARCH-004 owner named)
- BodyLock: kind priority `limb_crunch > void_loop > stun > none`; void/BH TTL ownership; lock gate rename note
- CAS + Cross: ARCH-004 debt tags on continuous suction/BH paths
- INTERPLAY_SPEC: crow hunt (not aura), smoke ×3.9, bog 2.5× / 7.5s TTL, pressure_seal plant-only, BH 15+14/limb_crunch; numbers align to `balance.ts`

## v0.11.3 — 2026-07-12

**Architecture execution plan redline (plan rev 2).** Doc only — no gameplay change.

- DamageService before callback factory; caster/foe contract (not invert soup)
- Continuous void: snap owner only; delete dual CAS/Cross geometry path
- New tickets: shockedDead size (019), AbilityCallbacks freeze (020), stun/knock cleanup (021)
- Atomic MatchReset, migrate AI magic ranges, enforced import rules, FieldWorld kill list

## v0.11.2 — 2026-07-11

**Dual-cast debug removed.** Q/E hold-to-channel restored; `DEBUG.dualCast` / instant path gone.

## v0.11.1 — 2026-07-11

**Cross feel + dual-cast debug.**

- Waterspout: lift+pull on player **and** enemy; full markWaterspout path
- Bog: 3.25× spread, ~55% slow; enemy bog slow wired
- Smoke: 3.6× dome, thicker shell, FOW dims rival mesh
- Detonate: larger dual-boom; tornado/storm = coned vortex mesh
- Phoenix: risen take fire DoT; broader fire detect; ash counts
- Shocked dead: larger lightning tag radius
- Blackbody: fire near shaft (not only under feet) + burn refresh
- **TEMP** `DEBUG.dualCast` — Q/E full-power instant, no channel mutex (`src/debug/flags.ts`)

## v0.11.0 — 2026-07-11

**Full punchy ability + cross VFX pass.**

- Shared `PunchyVfx` kit (bursts + looping zone emitters) boil-class energy
- fal particle sprites: spark, miasma, void_swirl, wind_ribbon, smoke_puff, ember, curse_mote
- Base: water cast, fireball impact + fire patch loop, lightning strike, tornado, grave miasma/rise, void shaft
- Crosses: chain splash, detonate, waterspout, bog, smoke, storm derail, phoenix, shocked dead, discharge, suction, crow, blackbody pulses, cursed execute, pressure-seal waterfall

## v0.10.4 — 2026-07-11

**Boil VFX perf middle ground.**

- ~half sprite caps, slower simmer spawn, slightly rarer eruptions
- Dropped PointLight (tint + underglow carry heat cheaply)
- Kept: eruptions, shock rings, water hot tint, big steam scale

## v0.10.3 — 2026-07-11

**Boil VFX juice pass.**

- Dense camera-facing steam/bubble/heat sprites (fal maps), not tiny Points
- Rhythmic **eruptions** + expanding heat shock rings
- Point light flicker, surface churn disc, water mesh hot tint while boiling

## v0.10.2 — 2026-07-11

**Real boil VFX (particles + fal sprite ingredients).**

- fal particle plates: `steam_puff`, `bubble`, `heat_glow` under `public/vfx/particles/`
- `BoilVfx` — rising steam, surface bubbles, warm underglow (code motion)
- Water+fire no longer uses flat full-scene PNG as the effect

## v0.10.1 — 2026-07-11

**Boiling pool fal VFX plate + grave aim fix.**

- Gravestones plant at cast reticle (not enemy lerp)
- `public/vfx/cross/boil_pool/boil_pool.png` — first fal-generated ability cross plate
- Boil reaction applies textured disc over water zone + interplay pulse

## v0.10.0 — 2026-07-11

**Element interplay + skill-shot field + cross-owner fuse.**

- `INTERPLAY_SPEC.md` implemented: all 15 pair contracts
- Skill-shot raincloud / planted void (no auto-chase); stationary wisps
- Pure `src/field/interplay/*` detect → apply; `CrossFieldInterplay` merges player+rival zones
- Semi-transparent placeholder VFX per reaction (`InterplayVfx`) for in-game confirmation
- Bog / boil / detonate / smoke / phoenix / storm derail / blackbody / pressure seal / etc.
- Rival uses char-select class abilities (bolts removed earlier)

## v0.9.0 — 2026-07-11

**Rival multi-tool pathing.**

- `pathfindSeek` — single flood: walk + jump edges, or jump-aware approach when goal unreachable
- `hasWalkPath` for jump policy (full path to goal, not adjacent-only) — short stairs preferred over free hops
- Local ledge jumps only on no-path / true long detour; far-target local edges still work
- Wall-face fixes: adjacent-only `canDirectStep`, no vertical beesline override, stuck repath
- `world/heightJump` for path graph without actor import; shared `chaseXZ` wish/step
- Jump / path unit tests expanded

## v0.8.0 — 2026-07-11

**Summon combat polish.**

- Pure `summonPolicy` — target pick, ranges, raw damage (tested)
- FEEL: `summonMoveSpeed` / `summonStopRadius` / `summonAttackRange` / `summonAttackCd` / `summonEngageRadius` / attack scale
- Chase still via shared `chaseXZ`; prefer nearest **foe summon** in engage band, else rival body
- Summon-vs-summon damage applies on strike; fighter hits via pending → `collectAttackDamage` (no more `attackCd > 2.15` hack)
- Spawn faces rival (ritual handoff / grave / enemy manifest)
- XZ range checks for area and engage

## v0.7.0 — 2026-07-11

**Void class — portal fall-loop CC.**

- New mage class `void` / spell `void_portal` (instant): tracking upper+lower portal pair locks the rival in a non-euclidean fall loop (Y-wrap, XZ track)
- First-class `BodyLock` on `FighterBody` (`stun` | `void_loop`) — stun timer removed from GameSession
- `VoidPortalSystem` owns visuals + duration; body owns wrap/integrate
- Ability façade: table-driven busy gates + void dispatch
- See-through portal rendering deferred (lock + wrap first)

## v0.6.1 — 2026-07-11

**Rival ledge chase.** Jump commit follows player up/off terraces (hold-close no longer freezes across stories; vertical gap jumps without long-path requirement).

---

## v0.6.0 — 2026-07-11

**Vertical dungeons + player-like rival AI.**

### World
- Multi-story terrace dungeons (`STORY_RISE`, stairs/drops, pathfind walk)
- Generator re-roll until multi + spawn-connected; height policy in walkable/slide
- MiniMap / MapPreview story-aware charts

### Shared locomotion
- `FighterBody` + `MoveIntent` — player and rival share FEEL jump/roll/air-dodge/sprint/crouch
- Player drives intent from input; rival from policy

### Rival AI (PR0–PR6.1)
- Path chase + jump up/down (world probes) + fast-fall + ground roll + air-dodge
- Gait: sprint / walk / crouch (`enemyGait`, `FEEL.enemyMoveMult`) — dual speed ladder removed
- Pure policy modules: `jumpReach`, `enemyDodge`, `enemyGait`, `enemyIntent`, `enemyRanges`
- Shared `resolveLocoClip` anim path; stuck teleport failsafe removed
- Docs: `AI_COMBAT_1-4.md`, `AI_COMBAT_PR6.md`, `AI_COMBAT_PR6.1.md`

Tests: actor policy suite + vertical generator green.

---

## v0.5.0 — 2026-07-11

**Milestone release** — architecture slice complete + content expandability + UI polish.

- Main shave / GameSession / CombatLoop / ability field systems (v0.4.x stack)
- Event-native enemy AI · FEEL ownership · pay-on-success casts · atomic deck apply
- Typed spells · cast/system dispatch · fighters.json · gear mods + unlocks
- Rival bolts from catalog · GearVisual `modelUrl` · catalog-driven `FighterSlug`
- Pause menu dive-table plate (brass / foam / abyss language)

See prior 0.4.x notes for incremental detail. Playtest recommended.

---

## v0.4.14 — 2026-07-11

**Content expandability follow-through.**

- **Rival bolts from catalog** — `rivalBolt` on class JSON; `rivalBoltForClass`; EnemyController switch deleted  
- **Relic meshes** — `GearVisual` attaches `modelUrl` to player/rival; all four gear items have props  
- **FighterSlug = string** — catalog-driven roster; `getFighterDef` / `fighterLabel` fail-soft  

Tests: green.

---

## v0.4.13 — 2026-07-11

**Content expandability hygiene** — fighters / spells / relics.

1. **Typed spell schemas** — `spellTypes.ts` + parse at `loadClassAbilities`; no more `as number` bags  
2. **Dispatch by cast/system** — façade routes `instant | channel | hold_charge | auto_channel` → `water_pool | tornado | fireball | raincloud | grave`  
3. **Prop URLs in data** — `classAbilities.json` `propUrl` + `resolveSpellPropUrl` defaults  
4. **Fighter catalog JSON** — `public/data/fighters.json` + `loadFighterCatalog()` at boot (defaults fail-open)  
5. **Gear extensible mods** — `mods` bag + `unlocks[]` + `GEAR_UNLOCK` registry; legacy scalar fields still parse  

Tests: 104 green.

---

## v0.4.12 — 2026-07-11

**Review follow-up** — bugs + FEEL ownership + honest tests.

- **Atomic deck apply** — `applyDemoDeck` sets demoDeck + hand pool + enemy deck; TableBoot applies even after watchdog unlock; session re-applies on `run().then`
- **Pay-on-success casts** — death gates `grave.busy` before spend + refunds on spawn fail; channel release refunds mana if spawn fails; water HP cost only after success
- **FEEL ownership** — events carry raw damage; `scaleEnemyBoltHp` / `scaleEnemyMeleeHp` are sole HP translators in `applyCombatEvents`
- **Honest tests** — scale helpers unit-tested; `CombatLoop.events` asserts FEEL scaling through apply path

---

## v0.4.11 — 2026-07-11

**SESSION_AND_ABILITY_SLICE complete** — PR 8–9 + purity cleanup.

- **Enemy AI event-native** — `EnemyController.update` returns `CombatEvent[]`; `eventsFromEnemyAi` adapter deleted
- **FEEL damage mults** — bolt / telegraph / summon / melee / cleave scales live in `feel.ts`; CombatLoop uses them
- **Immutable loadout** — `AbilityLoadout.loadout` returns a snapshot, not a live mutable array
- **Input map tests** — `GameplayInputRouter.mapKeyDown` + dispatch
- **Session thin** — `createTableBootHost` · GameSession ~512 → ~475 lines

Tests: 98 green.

---

## v0.4.10 — 2026-07-11

**Track A — GameSession slice.**

- `createMatchSystems` — combat systems factory + dungeon bind + gear sync
- `MatchUiBundle` — char select, HUD, minimap, hand, pause, presenter
- `MatchLifecycle` — entered / paused / tutorial / overlay / map fog flags
- `GameSession` **~667 → ~512 lines** (thin shell: wire + frame + enemy/boot)

Tests: 86 green.

---

## v0.4.9 — 2026-07-11

**Spawn helpers into systems** — ability façade is dispatch-only.

- `FieldZoneSystem.spawnWaterPool` / `spawnTornado`
- `FireballSystem.spawn`
- `ClassAbilitySystem` **~449 → ~233 lines** (mana gate + channel + route)
- All mesh spawn lives in zone / fireball / raincloud / grave systems

Tests: 86 green.

---

## v0.4.8 — 2026-07-11

**Step 9 complete** — ability field subsystems out of the god façade.

### Extracted systems
- `AbilityRuntime` — root, callbacks, dungeon, prop cache, snapFloor
- `FieldZoneSystem` — zones, wisps, ecology tick, dispel
- `FireballSystem` — projectile tick, impact patches → zones
- `RaincloudSystem` — electric cloud spawn + strike tick
- `GraveSystem` — death stone + risen ally
- `ClassAbilitySystem` façade **~1370 → ~449 lines** (begin/release dispatch + water/air/fire mesh spawn)

Tests: 86 green.

---

## v0.4.7 — 2026-07-11

**MAIN_SHAVE Steps 9–10.**

### Step 9 — Ability split (partial)
- `AbilityCatalog` — JSON load + fail-open `getClassDef`
- `AbilityLoadout` — Q/E channel + CD state machine
- `abilityTypes` / `abilityVisuals` / `fieldZoneQueries`
- `ClassAbilitySystem` remains façade for zones/fireballs/cloud/grave ticks
- Mana gates restored on all ability spends (`trySpendPlayerMana`)

### Step 10 — Depth
- `GameIntent` typed intents; router map → dispatch
- `CombatEvents` + CombatLoop applies structured enemy AI outcomes
- `matchEnter.ts` — char-select confirm / dual readiness (table + catalog)
- Tests: 86 green

---

## v0.4.6 — 2026-07-11

**MAIN_SHAVE_PLAN executed** — `main.ts` god-object decomposed.

### Architecture
- `main.ts` **~1390 → 76 lines** (bootstrap + rAF only)
- `GameSession` — lifecycle composition root
- `CombatLoop` — live combat frame
- `PlayerCastController` — Q/E + ritual + handoff wiring
- `GameplayInputRouter` — key → controller intents
- `MatchHudPresenter` — HUD / minimap / hand paint
- `MeleeSystem` — melee + channel cancel (owns CD)
- `DungeonSession` — map + arena rebuild fan-out
- `MatchFeedback` — toast / status / hurt flash

See `MAIN_SHAVE_PLAN.md` (full plan + status). Tests: 76 green.

---

## v0.4.5 — 2026-07-11

**Audit fix batches A–C–D** + structure cleanup. Full `AUDIT_REPORT.md` execution.

### Batch A — Combat integrity
- Mana-gated class abilities at begin + release
- Pause / pause-menu blocks cast, ritual, release, melee
- Ability ↔ ritual mutual exclusion
- `setPaused` / `forceUnpause` own pause UI (soft-reset clears overlay)

### Batch B — Ritual economy
- Commit hand only after manifest success; refund always restores card
- Soft-reset epoch aborts late manifests (no ghost summons)
- Auto-draw skips pending-refund slot; summon cap reserved before load

### Batch C — Boot / enter
- Confirm load: dual 8s timeout + `finally` clears `enteringMatch`
- TableBoot skips host mutations after unlock
- FighterLoader keeps old rig until swap succeeds; suite upgrade under lock
- `getClassDef` fail-open fallbacks

### Batch D — Polish
- Overlay `display:none`; match HUD insets; boot copy matches seal UX
- Melee rebind-only (no hard-coded F); pause in round_end/respawn
- Enemy knockback uses strength; rival status move mult
- Hand channel UI through handoff; PauseMenu delegated clicks
- FighterPreview RO remount; HMR dispose; `setDeck`; `clearStuck` on char select
- Removed vestigial `defeatImmune` / mana-zero win aliases
- Electric + existing cloud → short CD + toast

### Structure
- `MatchEpoch`, `CastGate`, `ritualHandoff` extracted from `main`
- `summons.count` = live; `canManifest` owns reservations
- `Combatant.tryDrainMana` + `trySpendPlayerMana`
- FighterLoader single job runner
- Tests: 76 green

---

## v0.4.4 — 2026-07-11

**Audit report export.**

- Added `AUDIT_REPORT.md` — full-repo blocker/major/minor audit + fix batches A–D for approval

---

## v0.4.3 — 2026-07-11

**Post-I hygiene + mini-map + boot extract.**

### Architecture
- `TableBoot` — data boot / seal unlock / watchdog out of `main.ts`
- `FighterLoader` — suite-aware idle→full fighter load
- `MatchChrome` — single select/playing phase for hand + minimap + match HUD

### Mini-map
- Top-left corner (was under full-height right hand rail)
- z-index above hand; hide via class; paint with player even without rival
- Status/hints moved bottom-left

### Loco (from 0.4.2)
- Explicit `suiteLevel`; `loadRemainingAnims` in place

---

## v0.4.2 — 2026-07-11

**Loco suite fix after idle-first enter.**

- Track explicit `suiteLevel` (`idle` | `full`) on `CharacterRig` — never infer full suite from `hasClip('Walking'|'Jump')`
- Idle path binds **Idle only** (no embedded Walking that short-circuited pepe walk/run packs)
- `loadRemainingAnims` upgrades idle → full loco/combat **in place** (no mesh tear)
- Enter still idle-first for speed; full walk/run/runFast packs bind after match start for real

---

## v0.4.0 — 2026-07-11

**Phase I demo summons + char-select/boot hard fixes.** Builds on v0.3.x without reopening hip surgery or inventing WW as a card.

### Phase I — Demo deck productization
- Locked **3-card** roster: Acolyte, Imp, Air Elemental (`DEMO_ROSTER`)
- **water_wizard is playable only** — never a hand card
- `summonModels.json` + aliases: zombie / risen / undead → imp stand-in
- Death grave uses `resolveSummonSlug`; steam fusion stays mesh wisp
- Boot reports missing summon meshes; deck load fails hard if a roster card is absent
- Pure tests: `deck.test.ts`, `summonManifest.test.ts` (70 total)

### Boot / enter (unblock “Gathering the table…”)
- **TDZ fix:** systems constructed before char-select callbacks; silent seed no longer fires `onChange` (was aborting the module before `boot()`)
- Seal unlocks on data boot (not full anim GLB suite); idle-first enter, full clips after match
- Gear/deck soft-fail; fetch timeouts + watchdog; dual-side table still optional (Unequipped OK)

### Char select UX
- WASD (you) / arrows (rival) field nav; no per-option hotkeys
- Incremental UI sync — no full-frame `innerHTML` thrash on every pick
- Seed field doesn’t steal menu nav keys

### In-match
- Mini chart (same paint path as select); rival pip only on class cast/channel (linger) or active summons

---

## v0.3.1 — 2026-07-11

**Char-select polish + Gathering hang (first pass) + in-match chart.** Superseded/extended by v0.4.0 boot TDZ fix and Phase I.

### Gathering the table (boot)
- Seal no longer waits on full fighter/anim GLB suite (background load only)
- Gear / deck / summon manifest failures are non-fatal (Unequipped is always valid)
- Fetch timeouts (6s) + 8s watchdog force-unlock so the seal cannot stick forever
- `setReady` DOM recovery if a re-render throws mid-paint
- Enter joins an in-flight same-model load instead of canceling it

### Char select
- WASD (you) / arrows (rival) field nav; per-option hotkeys removed
- Seed field no longer eats menu nav keys

### In-match
- Mini chart (same paint path as select); rival pip only on class cast/channel (linger) or active summons

---

## v0.3.0 — 2026-07-11

**Loadout lock-in, field ecology, duel-table select, pause rebinds.** Builds on v0.2.0 without reopening global hip surgery.

### Combat feel (tornado / field)
- Tornado: AirDodge + loft along travel dir (no reverse fling); continuous air lift; soft-land without auto-roll unless fast-fall
- Water basin scale uses multiply (matches indicator radius); tornado prop uniform diameter ≈ zone
- HP win condition polish, water channel radius scale, fireball lob

### Gear + status
- Gear + class loadout **only on character select** (no mid-match rebind)
- You + rival: dual Q/E, gear (Anchor Boots / Lingering Chalice / Storm Loom / Rune Tablet / none)
- Mods: ritual radius, water duration, tornado radius, arcane+fire → Rune Ember ally
- Status bag: haste (air/tornado), burn (fire patches), curse (gravestone pulse)

### CPU mirror
- Rival fighter + dual Q/E + gear; bolts alternate Q/E class profiles

### Pause + rebinds
- **P**: resume · soft reset · character select · cookie rebinds (`cs_bindings_v1`)

### Field ecology + tests
- Death miasma; death+water bog; electric+fire summon fizzle
- Pure tests: range-band ritual mult, fireball curve, element pairs, cookie binds
- 61+ vitest tests

### WW jump + cloth + char-select UI
- Jump track retarget / quat-only packs; water_wizard robe cloth
- Duel-table select (Tide / Ember), 1:1 live previews, space-between left/right columns

### Explicit non-goals (still)
- Global clipPrep hips policy rewrites
- Full shared player loco graph on rival
- Invented deck cards outside `cardData.json`

---

## v0.2.0 — 2026-07-11

**Phase H polish + cast pack swap + combat feel.** Builds on the v0.1.0 baseline without reopening global hip surgery.

### Cast packs (asset swap)
- Removed foreign pepe `mage_soell_cast_3/6/8` and mislabeled Double_Combo (action 92) as spellCast
- Per-rig Meshy **Charged_Spell_Cast** (125) + **Charged_Spell_Cast_1** (126) for pepe, mumu, dark_mage, water_wizard
- Registry: `spellCast` → SpellCast6, `spellCastAlt` → SpellCast3

### Character & boot
- Char select: fighter 1–4, Q/E class chips, Space/Enter enter
- Boot progress on overlay; `loadFighter` race-safe (no double body at spawn)

### Combat & field
- Melee 2× Attack anim; F cancels own ritual channel (refund)
- Melee cleaves/kills opposing summons (card HP)
- Crouch (**X**) grants ward + light-blue front shield VFX (not on melee)
- Rival **mumu** mesh: Attack one-shot, face-in-brawl, Running/Idle, windup pose, bolts
- Ability props: water basin, tornado, lightning totem, gravestone
- Water extinguishes fire; electric+water conduct bonus
- Element interactions module + tests
- Camera shake on hits; Q/E loadout HUD; first-match tutorial toasts
- **P** pause

### Anim feel
- Jump plays forward (no freeze-scrub); Jump→Fall / Jump→AirDodge blends
- Roll→loco handoff without null pose

### Tests
- 46 vitest tests, typecheck clean

### Explicit non-goals (still)
- Global `clipPrep` hips policy rewrites / Meshy re-export spiral
- Full shared player loco graph on rival (basic attack/loco only)
- Cloth WW, full char-select mirror for CPU

---

## v0.1.0 — 2026-07-10

**Line freeze.** Clean-room Card Summoner playable snapshot.

### In
- Vite + TypeScript + Three.js clean-room (no code copy from `card-summon-game`)
- Playables: pepe / mumu / dark_mage / water_wizard
- Demo summons: Acolyte, Imp, Air Elemental
- Ritual slots 1–3, Q/E dual class loadout
- Match first-to-3, rival AI, telegraphs, tether, hand UI
- 39 unit tests at tag time
