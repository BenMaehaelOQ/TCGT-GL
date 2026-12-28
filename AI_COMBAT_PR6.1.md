# AI Combat PR6.1 — Structural cleanup

**Date:** 2026-07-11  
**Scope:** Address code-review findings on PR0–PR6b  
**Status:** **Implemented**

---

## Findings closed

| # | Finding | Fix |
|---|---------|-----|
| 1 | Rival anim forked from player | `EnemyController.tickVisual` → `resolveLocoClip` (windup only special case) |
| 2 | `tick` kitchen sink | Numbered spine + `composeEnemyMoveIntent` |
| 3 | Range literal copy-pasta | `enemyRanges.ts` / `ENEMY_RANGE` shared by dodge + gait + jump path lens |
| 4 | Deprecated dodge wrappers | Removed `decideGroundRoll` / aliases |
| 5 | Optional `statusMoveMult` | Required on `LocoCombatContext`; base mult → `FEEL.enemyMoveMult` |
| 6 | Stuck teleport silence | Documented as failsafe debt on `tickStuck` |
| 7 | Rising-edge anim latches | Deleted (graph owns one-shots) |
| 8 | No composition tests | `enemyIntent.test.ts` |

---

## Layout

```
enemyRanges.ts     shared bands
enemyDodge.ts      decideDodge
enemyGait.ts       decideGait
enemyIntent.ts     composeEnemyMoveIntent
jumpReach.ts       height / fast-fall pure
EnemyLocomotion    path + pulses + spine
EnemyController    combat + resolveLocoClip visual
```

---

## Explicit remaining debt

- Jump commit (`decideJumpPulse`) still samples the dungeon/body in loco (not pure numbers-only like `canJumpUp`). Fine — needs world probes.
- Windup frozen Attack is enemy-only (no player telegraph windup anim).

**Removed:** stuck teleport recovery (was a warp failsafe, not FEEL intent).

---

_Canonical path: `AI_COMBAT_PR6.1.md` at repo root._
