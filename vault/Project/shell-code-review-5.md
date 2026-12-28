# Code review #5 — still walls

**Your ask (again):** strip to the math alone; shell = **floor mesh extended**, not a wall product.

**Verdict: not approved. You are right. We failed the product model.**

---

## What you asked for

```
math only:
  free-form path placement
  easement 1m rise / 1m run / u^5

shell =
  floor surface continued as a shell
  (heightfield faces + skirts where the floor steps / meets void)

NOT =
  Tile.Wall cells extruded to WALL_HEIGHT
  weld columns / wall occluder / rim wall factory
```

## What the code still is

```ts
// shellBuild.ts — still two vertical DNA streams into one bucket
extrudeRimShells(dungeon, shellBucket);   // ← WALL product
extrudeDropShells(dungeon, shellBucket, vfCtx); // ← cliff product
// + separate buildContinuousFloor (inset, not extended into shell)
```

| Still wall DNA | Proof |
|----------------|--------|
| `extrudeRimShells` | outer-rim **Tile.Wall** edges |
| `buildWeldColumns` + `WALL_HEIGHT` | full-height wall columns |
| `wallColumnsFromWeld` | literally named wall |
| `userData.occluder = 'wall'` | camera still thinks walls |
| `shellPaths.ts` ~518 lines | old arenaWallLoops under a new name |

| Still not floor-as-shell | Proof |
|--------------------------|--------|
| `buildContinuousFloor` | separate mesh; **insets** hard drops |
| Shell does not grow from floor verts | free-plan + independent column Y |
| Floor and shell are two materials / two systems | floor buckets vs shellBucket |

Merged bucket ≠ floor extension. You got **two wall/cliff factories glued into one Mesh object**. Visually that still reads as walls + cliffs next to a punched floor.

---

## Structural failure (code judo missed)

**Correct model (hindsight):**

```
floor heightfield mesh
  → at every hard step / freefall / outer edge:
       extrude the floor lip down/out along free-plan
       + 1/1/u^5 easement into the walk surface
  → ONE shell geometry continuous with floor language
```

**What we built instead:**

```
floor (arenaFloorMesh, 796 lines)
shellPaths wall factory (518)  ──┐
shellVertical cliff factory (742)├→ one bucket → one mesh name
shellJoin wall weld scaffolding ─┘
shellExtrude, shellColumns, shellMesh, shellBuild…
```

~**4.8k lines** of `shell*` for a two-ingredient product. That’s not strip-down; that’s rebrand.

Renaming `arenaWallLoops` → `shellPaths` and packing rim+drop into one `BufferGeometry` does **not** remove walls. `WALL_HEIGHT` extrusion of solid tiles is still walls.

---

## Presumptive blockers (until these are true)

1. **No `WALL_HEIGHT` vertical product** in presentation  
   Outer boundary = floor heightfield freefall / void edge extended as shell, not Tile.Wall towers.

2. **Shell columns derive from floor surface**, not `buildWeldColumns`  
   Y rings from floor/support heights at the path, not wall base→top.

3. **One path language for all lips**  
   Hard drop + outer void edge → same free-plan → same extrudeShell.  
   Delete dual `extrudeRimShells` / `extrudeDropShells` factories.

4. **Floor not inset away from the shell**  
   Or inset = 0 and shell owns the lip so there’s no dual system fighting.

5. **Math modules only**  
   Keep: freePlanPath, join 1/1/u^5, extrudeShell, floor heightfield.  
   Kill: wall weld column stack, wall occluder identity, cliff/wall split APIs.

6. **Line count shrinks**, not multiplies  
   If shell* is still >~1.5k total for vertical presentation, we haven’t stripped.

---

## What is actually done (so we don’t gaslight)

- One mesh object named `arena-shell` (merge of two factories)  
- Floor rims pass removed from build  
- Easement knobs are 1/1/u^5 in shellJoin  
- freePlanPath exists  

That’s packaging and partial unify. **Not** “floor mesh extensions as shell.”

---

## Bottom line

> still walls when I said strip it down to the math alone and use the floor mesh extensions as a shell

**Correct.**  

`extrudeRimShells` + `WALL_HEIGHT` + weld columns = walls.  
Floor is still a punched continuous mesh, not the shell source.

**Do not approve.** Next implementation must **delete rim wall extrusion** and **grow vertical faces from the floor heightfield lip** (same free-plan + 1/1/u^5). One system. No wall factory DNA.

---

_Stop renaming. Start deleting wall section math._
