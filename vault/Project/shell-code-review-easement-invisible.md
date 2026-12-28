# Shell review — invisible 1×1 u⁵ easements (2026-07-15)

**Verdict: do not approve.** Product contract failed. Architecture bloated. Tests green-washed the miss.

## Product failure

Maps do not present a readable **1 m rise × 1 m run × u⁵** wall/cliff easement. Geometry may exist as micro-tris; the *shape the player should read* does not.

Root causes (measured, not guessed):

### 1. Floor occludes most of the apron band (blocker)

- `JOIN_FILL_RUN ≈ 1.18 m` apron plan extent.
- Floor top inset: `min(0.28, FLOOR_SHELL_CLIP/CELL_SIZE) * CELL_SIZE ≈ **0.67 m**`.
- **~0.5 m of every apron sits under the floor top mesh.**
- Clip is **axis-aligned cell insets**, free-plan face is diagonal — misaligned lips bury even more of the freeform skirt.

Canonical product: floor stops at free-plan lip − clip; shell owns the full 1 m band. Current floor policy inverted the anti-skybox fix into “keep 28% pad” and forgot the apron must be *visible*, not just non-null in the buffer.

### 2. Tests never assert the product shape (blocker)

Suite checks:

- tri counts / UV collapse ratios / weld epsilons / mid-Y vert counts

Suite does **not** check:

- apron plan span ≈ `JOIN_RUN` free of floor occupancy
- mid-run height ≈ `floorY + JOIN_RISE · u⁵` along free-plan normals
- at least one visible freefall face with dual A peaks and both skirts

So densify/blend/unify can explode poly and still pass.

### 3. u⁵ is a sharp cove, not a readable 1×1 ramp

At `pow=5`, half-run height is **3 cm**. 70% of run is under 17 cm. Only the last ~20 cm of plan carries most of the rise. Combined with floor burial, what remains looks like a dirty edge, not a parabolic easement.

If the design intent is a *visible* 1×1 blend, either floor must clear the full run or the falloff needs a viewer-facing profile (not only unit-test pure u⁵). Spec and presentation currently disagree.

### 4. `sectionWeldOk` all-or-nothing kill switch

`extrudeShell` returns **empty for the entire path** if any column fails weld before snap recovery. One bad blend column → zero skirts on that free-plan chain. Silent product hole.

### 5. Pipeline stack buried the simple model

Presentation path is now:

`collect → freePlan → resolve (cliff/wall/mapEdge) → densify → blendCliffWallTransitions → unifyShellPathRingCount → extrudeShell (snap / dual buckets / mixed loft)`

Each layer was a patch for the previous layer’s seams. None restored the invariant:

> every wall/cliff lip emits one continuous 1×1 u⁵ apron the player can see.

`shellPaths.ts` is **1413 lines** (over 1k). `shellVertical.ts` (700) still duplicates cliff concepts. Dual material bucket + same-ref collapse is a hack. Blend morph re-encodes wall vs cliff ring topology mid-path.

---

## Structural review (strict)

### Blockers

| # | Finding | Remedy |
|---|---------|--------|
| B1 | Floor inset < apron run → easements invisible | Floor free-plan clip = full `FLOOR_SHELL_CLIP` (or ≥ `JOIN_RUN`); axis-only 0.28 pad is wrong at shell lips |
| B2 | No golden “visible easement” test | Integration: build mesh, cast along free-plan n, assert Y(u) and that floor tris do not occupy apron band |
| B3 | `shellPaths.ts` > 1k from stacked policies | Split: `shellPlacement`, `shellColumns`, `shellBlend` (or delete blend) — path file only chains |
| B4 | All-or-nothing `sectionWeldOk` pre-filter | Drop bad columns or re-pin; never abort whole path |
| B5 | Dual pipelines (`shellPaths` + `shellVertical`) | One presentation extrude; vertical module = heights only or delete |

### High

| # | Finding | Remedy |
|---|---------|--------|
| H1 | densify + blend multiplies columns → 100k–400k tris, micro-facets | Cap cliff densify; prefer one free-plan ribbon density, not morph stacks |
| H2 | `blendCliffWallTransitions` + `morphWallCliffColumn` + `unifyShellPathRingCount` | Code-judo: shared ringN from resolve; morph oY only; one loft; drop insert-storm |
| H3 | Dual bucket + same-ref special case | Always two real buckets from `shellBuild`; tests pass two; no identity dual |
| H4 | mapEdge never fires on bordered gen maps (`mapEdge: 0`) | Feature is dead on real content; either enforce border cells or delete |
| H5 | UV tests relaxed to hide densify collapse | Fix U on short segs or densify less; don’t paper over with maxDu |

### Medium

| # | Finding | Remedy |
|---|---------|--------|
| M1 | `maskHyperext: false` everywhere | Either trust run or mask consistently — flag means nothing now |
| M2 | Wall nx = into walk, cliff nx = toward low | One convention + apron sign; morph shouldn’t flip spaces |
| M3 | CHANGELOG/docs claim dual 1×1; player evidence contradicts | Stop claiming until golden test passes in-scene |

---

## Code-judo target (simpler architecture)

Collapse to **one** column type and **one** extrude:

```
column = { xz, n_into_walk, oYLow, oYHigh, section }
rings  = section freefall or wallHeight (fixed ring policy)
apron  = always A→B with JOIN_RUN/RISE/POW along ±n (low + high if span allows)
floor  = clip by free-plan lips at FLOOR_SHELL_CLIP
```

Delete or quarantine:

- multi-step cliff/wall insert blend (replace with oY lerp on existing densify samples)
- dual-bucket same-ref branch
- second extrude path in `shellVertical` for presentation
- axis floor inset that undercuts `JOIN_RUN`

Acceptance (must all pass):

1. Flat room wall: apron verts with plan ∈ [0.85, 1.25]·JOIN_RUN and Y(u) within 5 cm of `floor + rise·u⁵`.
2. Elevated pad freefall: dual skirts + face between A_lo and A_hi; high B on pad Y.
3. Floor sample along apron normal at 0.5·JOIN_RUN is **not** a floor-top tri (shell-owned band).
4. Seed set {1,7,42,99} each has ≥1 wall and ≥1 cliff path meeting (1)–(3).

---

## Approval bar

**Rejected.**

- Product contract (visible 1×1 u⁵) unmet.
- File-size and spaghetti growth in `shellPaths` unjustified.
- Tests do not guard the product shape.
- Floor vs shell ownership is inverted at the lip.

Next work is not more blend knobs — it is restore floor/shell ownership and a golden visibility test, then delete the patch stack that doesn’t serve that invariant.
