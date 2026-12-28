# NO BASEMENTS

**Basements are dead product language.** Same category as tunnels.

- Underground rooms = **caves** (`CAVE_STORY`, `caveFloorY`)
- Multi-level = **open stacked rooms** with open halls, no roofs
- Never design or ship “basement stamp / B1 dig / dual-floor under mass” as product
- Code may still have `hasBasement` / `BASEMENT_STORY` as **legacy aliases** for chart/UI — prefer `hasBasement → cave layer`, `BASEMENT_STORY → CAVE_STORY`
- Do not expand basement systems; route new work through caves + open halls

If you catch yourself writing “basement,” stop and say cave / under-deck / stack.
