# Card Summoner

Clean-room rebuild of the Card Summon Game prototype.  
**No code copied** from `~/card-summon-game/` — behavior parity only. See `PORT_PLAN.md` (design north star + shipped inventory).

**Current:** **`v0.41.1`** · full notes in `CHANGELOG.md` · design north star in `PORT_PLAN.md`  
**Map ship:** **hy5 only** (Rapier trimesh; KO-out airborne) · mapGen offline · lab `npm run dev:hy5`  
**Agent memory:** Obsidian vault at `vault/` · knowledge graph at `graphify-out/` · rules in `AGENTS.md`

## Play

```bash
cd ~/Projects/Card-Summoner
npm install
./scripts/link-assets.sh   # once — fighters + summons
npm run dev
```

Open the Vite URL (often http://localhost:5173/ or :5174/).

### Controls (match live)

| Input | Action |
|-------|--------|
| WASD / Space / X | move (run is default) / jump / crouch · air fast-fall |
| Shift | dodge / roll / air-dodge |
| Double-tap WASD | ground roll / air dodge |
| Melee (default F) | melee · also cancels your ritual channel (refund) |
| P | pause menu (resume · soft reset · char select · rebinds) |
| 1–3 | ritual summon slots |
| Q / E | cast loadout abilities (chosen at character select) |
| **R** (hold) | channel ward — 0.5s = 1 HP absorb (max 10 / ~5s full, mana 1:1); auto-commits at full; works while running |
| Soft reset | pause menu only · Shift+R new match at match end |

**Character select (before enter):** you (WASD · fighter · Q/E · relic) + rival (arrows · same). Relic optional (Unequipped is fine). Locked for the match.

## Scripts

| Command | What |
|---------|------|
| `npm run dev` | Vite dev server |
| `npm run build` | typecheck + production build |
| `npm test` | vitest ship suite |
| `npm run test:legacy` | offline mapGen / leftover shell labs |
| `npm run test:all` | ship + legacy |
| `npm run typecheck` | tsc --noEmit |

## Phase status (summary)

| Band | Version | What landed |
|------|---------|-------------|
| A–G | `v0.1.0` | Playable baseline — loco, dungeon, match, hand/ritual/summons, rival, telegraphs |
| H–H+ | `v0.2`–`v0.3.1` | Char select, gear, ward, ecology, duel-table, minimap |
| I + shave | `v0.4`–`v0.5` | Demo summons, main.ts shave, ability systems, expandability |
| Vertical + AI | `v0.6`–`v0.9` | Multi-story dungeons, FighterBody, rival path/jump AI, summon polish, void |
| Field + architecture | `v0.10`–`v0.11.20` | Full element interplay + PunchyVfx, DamageService, FieldWorld |
| Minion scale | `v0.11.46`–`v0.12.0` | Shared minion brain/bus, spatial/stagger, content gate, board caps |
| Risen VFX + host | `v0.12.1`–`v0.12.18` | Shock/fire body VFX, phoenix ash, MinionRuntime single-host re-land |
| Cloak | `v0.12.19` | Dark mage cloak reweight + hem (restore point) |
| Docs inventory | `v0.13.0` | PORT_PLAN §14 north-star catch-up |
| Occlusion + VFX clean | `v0.13.1` | Cam LOS ghost walls; residual disc kill; detonate dual-impulse |
| Agent tooling floor | **`v0.13.2`** | Restore point before Graphify + Obsidian vault wiring |

Full history: `CHANGELOG.md`. Shipped map: `PORT_PLAN.md` §14.

### Graphify + vault (Grok Build)

No native Graphify `grok` platform — use Agent Skills:

```bash
uv tool install graphifyy
graphify install --project --platform agents
graphify agents install
graphify update .                         # code graph, free/local
graphify export obsidian --dir vault      # concept notes into vault/
```

- Vault: `vault/` (open in Obsidian)
- Query: `graphify query "..."`, `graphify path A B`, `graphify explain X`
- Skill: `.agents/skills/graphify/` (Grok discovers `.agents/skills/`)
