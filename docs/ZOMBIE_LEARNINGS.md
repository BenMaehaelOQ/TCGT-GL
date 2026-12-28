# Zombie Implementation Learnings (hard reset)

**Date:** 2026-07-12  
**Action:** **NUKED** the post-`3e2d8fd` one-host / path / thrash stack.  
**Restored:** dual-host combat from `3e2d8fd` (last pre-unification baseline).  
**Kept assets:** `public/models/fighters/zombie/model.glb` + stripped `anims/*`.  
**Kept tooling:** anim strip pipeline, no mid-match model swap, undead hips re-anchor in `clipPrep`.

---

## What we burned and why

| Experiment | Result |
|------------|--------|
| One combat host + grave handoff | Stones/clouds leaked; rise async callbacks unreliable |
| Full-clip holds | Units froze for seconds — “too slow” |
| pathfindWalk / enemy resolveAim port | Facing thrash, dumber than beesline |
| Staged load + invuln + floors + scream | Undebuggable soup |
| Keep stone until mesh ready | **Stuck grave plates** when rise aborted |
| Lazy PunchyLoop after zone TTL | **Stuck miasma cloud** (orphan loop) |

## Assets (do not delete)

```
public/models/fighters/zombie/model.glb
public/models/fighters/zombie/anims/{arise,attack,dead,electrocution,idle,scream,walk}.glb
```

Strip fat packs: `npm run anims:strip -- --model=zombie`

## Restart contract (next time)

1. One vertical slice only: rise → feet on floor → walk → chip  
2. No path BFS until beesline is boring-good in real maps  
3. Short holds (≤0.55 attack, ≤1.0 arise)  
4. Dispose stone **before** async load; never depend on onComplete for cleanup  
5. Attach loop VFX only if zone still alive  
6. Playtest before the next “parity” essay  

## Baseline restored

`git checkout 3e2d8fd --` GraveSystem, SummonSystem, risenMinionCombat, createMatchSystems, related minion files.  
Plus: PunchyLoop attach race fix; undead hips re-anchor.

---

_If this baseline still feels bad, next step is disable grave *rise* entirely and ship stones-only until a greenfield v2._
