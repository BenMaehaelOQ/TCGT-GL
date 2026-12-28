# Code review #4 — golden shell (your words)

> every face of extrudeShell is visible  
> we don't need any piece of the old walls visually  
> free-form placement path + easement **1m rise / 1m run / u^5**  
> apply those to extrudeShell; every tri/quad visible = golden

**Verdict: approve the model. Reject the current implementation as still carrying the old wall world.**

---

## The golden model (inevitable in hindsight)

Two ingredients only:

| Ingredient | Canonical home | Numbers |
|------------|----------------|---------|
| **Free-form plan path** | `freePlanPath.ts` | spine → curve → min turn R → short panels |
| **Easement apron** | `wallFloorJoin` math | `JOIN_RUN=1`, `JOIN_RISE=1`, `JOIN_POW=5` → height = floor + rise·u^5 |

One consumer:

```
path panels → columns (x,z,n, y rings) → extrudeShell → every face FrontSide-visible
```

Section profiles (what rings mean):

- **Vertical shell** (outer / solid edge): face rings full height, **one** apron into walk (A = O+1m, B = 1m into floor)
- **Terrace / cliff shell** (height drop): same apron at low, **same math mirrored or inverted** at high into pad — still 1/1/u^5, not a second geometry language

No:

- separate “wall mesh product”
- convex gap wedges as a second system
- padFillet quarter-pipe as a different curve family
- DoubleSide as a bandage for bad winding
- `preferNy` flip games to hide backfaces
- 745-line cliff factory + 568-line wall factory fighting for identity

---

## Where the branch fails that model

### 1. Arena still paints **old walls** as a visual layer

`ArenaMesh`:

```
floor → rims → cliffs → buildWallLoopMesh  // full legacy vertical product
```

That’s a second extruded world with its own weld columns, gap wedges, foundation dig, `WALL_HEIGHT` tops. You said you don’t need it **visually**. Keep collision if needed; **presentation** should be extrudeShell only (or walls are just another free-plan path into the same extruder with a tall vertical section + one apron).

**Code judo:** one presentation pass. Outer rim edges → free-plan → extrudeShell. Delete visual path through `buildWallLoopMesh` (or make it a thin alias that only calls extrudeShell).

### 2. Three extruders still exist

| File | Lines | vs golden |
|------|------:|-----------|
| `shellExtrude` | 288 | **the one** |
| `arenaWallLoops` | 568 | old wall product |
| `arenaCliffs` | 745 | cliff product + sampling spaghetti |
| `floorRimMesh` | 396 | horizontal third language |
| `wallFloorJoin` | 578 | correct apron math + wall weld scaffolding + high pad fillet fork |

Golden keeps: freePlanPath + join apron math + extrudeShell.  
Everything else is optional packaging or delete.

### 3. Easement is correct numbers, wrong ownership

The only easement that matters is already written:

```
JOIN_RISE = 1
JOIN_RUN  = 1
JOIN_POW  = 5
y = floorY + rise * u^5   // u=1 at face → 0 at B
```

Then the branch added:

- `appendHighPadFillet` (circular quarter-pipe — **different math**)
- dual join modes, kind discriminants, tautological weld asserts
- wall-only convex fans

**Your rule:** high lip and low lip both use **the same 1/1/u^5 apron**, oriented by normal (into low floor / into high pad). Not a second curve family.

### 4. “Every face visible” is not a material flag

Today:

- cliffs: `DoubleSide`
- walls: `DoubleSide`
- `shellPushTri` flips winding toward `preferNx/Ny/Nz` so “dark backfaces” go away

That’s fighting orientation instead of owning it.

Golden:

- **Consistent outward normal** along free-plan (walk / low side)
- Fixed winding for face strips (outward)
- Fixed winding for apron (up / into walk)
- `FrontSide` only
- Zero-area tris rejected; no silent whole-path drop

If a tri is invisible, the normal/winding is wrong — fix path orientation, don’t DoubleSide the whole shell.

### 5. Complexity that doesn’t serve the two ingredients

Presumptive delete / collapse list:

| Drop / fold | Why |
|-------------|-----|
| Visual `buildWallLoopMesh` product | not needed visually |
| Convex gap wedge post-pass | path min-turn R + shared A should cover; if not, fix path not fan |
| `appendHighPadFillet` as separate geometry | replace with 1/1/u^5 into pad |
| `shellColumns.ts` (35-line theater) | fold into one resolver next to extrude |
| `CLIFF_JOIN_*` aliases | use `JOIN_*` |
| Dual `kind: wall \| cliff` optional soup | section rings + join sides only |
| Silent `return empty` on path | path split or fix samples — never air |

---

## Target architecture (small)

```
freePlanPath          // placement only
joinEasement          // 1m/1m/u^5 only (rename wallFloorJoin when you touch it)
shellExtrude          // loft path + section + aprons; FrontSide; all faces visible
shellPaths            // collect outer-rim edges + drop edges → free-plan (one module)
ArenaMesh             // floor + extrudeShell(s)  [walls = same extruder, not a product]
```

Approx size if ruthless: freePlan ~500 (ok), join ~200 (trim), extrude ~250, paths ~300.  
**Not** 3500 lines of parallel wall/cliff/rim.

---

## Approval bar for *this* vision

Approve only when:

1. **No separate wall visual mesh** (or wall visual is 100% extrudeShell with same apron math)
2. **Aprons are only 1/1/u^5** — low and high; no quarter-pipe fork
3. **Free-plan is the only plan language** for vertical shells
4. **Every extruded tri/quad is FrontSide-visible** (winding owned; no DoubleSide crutch on shell)
5. **Drop edges + outer rim** both feed the same extruder (section height differs, not the system)
6. File graph is smaller, not larger — delete factories, don’t rename them

---

## Bottom line

You’re right. The product was never “walls vs cliffs vs rims.” It was:

> free-form path + 1m×1m u^5 easement, extruded so every face shows.

Current branch still runs the old wall cathedral next to a half-born ShellSpec. That’s why it feels like “uhhh.”

**Code judo:** stop porting wall features into extrudeShell. **Demote walls to a path source.** Keep join math. Keep free-plan. Make extrudeShell the only vertical presentation. FrontSide. Every face.

Ship when that sentence is true in `ArenaMesh`, not when more kinds are added to `ShellColumn`.
